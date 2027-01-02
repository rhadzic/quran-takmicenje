import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { get } from "node:http";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "./server.js";
import {
  EID, RAMADAN, addDays, clock, lastDay, months, period,
} from "./competition.js";
import { texts } from "./public/i18n.js";
import { OPERATOR, legalLanguages, legalPage, legalText } from "./legal.js";
import { googleKeys, googleSignIn } from "./google.js";

const at = (s) => clock(new Date(s + "Z"));

test("the competition starts at Vienna midnight on 1 January 2027", () => {
  const before = at("2026-12-31T22:59:59");
  assert.equal(before.phase, "before");
  assert.equal(before.today, "2026-12-31");
  assert.equal(before.month, "2027-01");
  assert.equal(before.start, Date.parse("2026-12-31T23:00:00Z"));
  const first = at("2026-12-31T23:00");
  assert.deepEqual(
    [first.phase, first.today, first.month],
    ["active", "2027-01-01", "2027-01"],
  );
});

test("days and months roll over on Vienna time, also in summer", () => {
  assert.equal(at("2027-01-31T22:59:59").month, "2027-01");
  assert.equal(at("2027-01-31T23:00").today, "2027-02-01");
  assert.equal(at("2027-06-30T21:59:59").today, "2027-06-30");
  assert.equal(at("2027-06-30T22:00").today, "2027-07-01");
  assert.equal(lastDay("2027-02"), 28);
  assert.equal(lastDay("2028-02"), 29);
  assert.deepEqual(months(at("2027-03-10T12:00")), ["2027-01", "2027-02", "2027-03"]);
  assert.equal(months(at("2028-02-01T12:00")).length, 14);
  assert.deepEqual(months(at("2026-12-31T12:00")), ["2027-01"]);
});

test("periods cover one month, everything since the start, or the archive", () => {
  const time = at("2027-03-10T12:00");
  assert.deepEqual(period("2027-02", time), {
    id: "2027-02",
    kind: "month",
    from: "2027-02-01",
    to: "2027-02-28",
    closed: true,
  });
  assert.equal(period("2027-03", time).closed, false);
  assert.deepEqual(period("all", time), {
    id: "all",
    kind: "all",
    from: "2027-01-01",
    to: "2027-03-10",
    closed: false,
  });
  assert.deepEqual(period("2026-12", time), {
    id: "2026-12",
    kind: "archive",
    from: "2026-12-15",
    to: "2026-12-29",
    closed: true,
  });
  for (const id of ["2027-04", "2026-11", "2027-13", "2027-1", "", "x"])
    assert.equal(period(id, time), null, id);
});

const password = randomBytes(16).toString("hex");
const hash = (token) => createHash("sha256").update(token).digest("hex");
const email = (name) => name + "@example.com";

async function start(
  t,
  { db = new PGlite(), now = () => new Date("2027-01-01T12:00Z"), google } = {},
) {
  const app = await createApp(db, now, { google });
  const server = app.listen(0);
  const origin = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    server.close();
    if (!db.closed) await db.close();
  });
  client.port = server.address().port;
  return client;
  function client(token) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    async function request(method, path, body, status = 200) {
      const r = await fetch(origin + path, {
        method,
        headers,
        body: JSON.stringify(body),
      });
      assert.equal(r.status, status, method + " " + path);
      assert.equal(r.headers.get("cache-control"), "no-store");
      const text = await r.text();
      assert.ok(!/"(password_hash|secret|token_hash|username_key)"\s*:/.test(text));
      const data = JSON.parse(text);
      // Svaka poruka o grešci mora postojati na oba jezika.
      if (data.error)
        for (const lang of ["bs", "de"])
          assert.ok(texts[lang]["error_" + data.error], lang + " " + data.error);
      return data;
    }
    return {
      asset: (path, headers) => fetch(origin + path, { headers, cache: "no-cache" }),
      get: (path, status) => request("GET", path, undefined, status),
      post: (path, body, status) => request("POST", path, body, status),
      delete: (path, body, status) => request("DELETE", path, body, status),
    };
  }
}

// Registruje učesnike i vraća klijenta za svakog.
async function people(client, names) {
  const guest = client();
  const result = {};
  for (const name of names)
    result[name] = client(
      (await guest.post("/api/join", { email: email(name), password, consent: true })).token,
    );
  return result;
}

test("pages and scripts revalidate, fonts are cached, all under a self-only CSP", async (t) => {
  const guest = (await start(t))();
  for (const path of ["/", "/style.css", "/app.js", "/i18n.js", "/favicon.svg"]) {
    const response = await guest.asset(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("cache-control"), "no-cache");
    assert.match(
      response.headers.get("content-security-policy"),
      /^default-src 'self';/,
    );
    const etag = response.headers.get("etag");
    assert.ok(etag);
    await response.arrayBuffer();
    const cached = await guest.asset(path, { "If-None-Match": etag });
    assert.equal(cached.status, 304);
  }
  const css = await readFile(new URL("./public/style.css", import.meta.url), "utf8");
  const fonts = [...css.matchAll(/url\("?(fonts\/[^")]+)"?\)/g)].map((m) => m[1]);
  assert.ok(fonts.length >= 5);
  for (const font of fonts) {
    const response = await guest.asset("/" + font);
    assert.equal(response.status, 200, font);
    assert.match(response.headers.get("cache-control"), /immutable/);
    await response.arrayBuffer();
  }
});

test("both languages have the same texts and cover every label in the page", async () => {
  const keys = Object.keys(texts.bs).sort();
  assert.deepEqual(Object.keys(texts.de).sort(), keys);
  for (const lang of ["bs", "de"])
    for (const key of keys) {
      const a = texts.bs[key], b = texts[lang][key];
      assert.equal(typeof b, typeof a, lang + " " + key);
      if (Array.isArray(a)) assert.equal(b.length, a.length, lang + " " + key);
      else if (typeof a === "string") {
        assert.ok(b.trim(), lang + " " + key);
        // Isti umetci ({n}, {date}…) u oba jezika.
        const slots = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        assert.deepEqual(slots(b), slots(a), lang + " " + key);
      }
    }
  const html = await readFile(new URL("./public/index.html", import.meta.url), "utf8");
  const used = [...html.matchAll(/data-i18n(?:-[a-z]+)?="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(used.length > 30);
  for (const key of used) assert.ok(key in texts.bs, "missing text: " + key);
  const script = await readFile(new URL("./public/app.js", import.meta.url), "utf8");
  for (const [, key] of script.matchAll(/\bt\("([A-Za-z_]+)"/g))
    assert.ok(key in texts.bs, "missing text: " + key);
  // Stara zajednička brojka više ne postoji, a hatma je samo u pravilu da nije obavezna.
  assert.ok(!/zajedni[čc]k\w* hatm/i.test(html + script + JSON.stringify(texts)));
  assert.ok(!/hatm|rose|džuz|dschuz/i.test(html + script));
  // Broj 604 se nigdje ne ispisuje: ni u stranici ni u tekstovima.
  assert.ok(!html.replace(/<symbol[^]*?<\/symbol>/g, "").includes("604"));
  assert.ok(!JSON.stringify(texts).includes("604"));
  for (const lang of ["bs", "de"]) {
    const mentions = Object.entries(texts[lang]).filter(([, text]) => /hatm/i.test(JSON.stringify(text)));
    assert.deepEqual(mentions.map(([key]) => key), ["rulesPages"], lang);
  }
});

test("the link preview names the Ramadan preparation in the language of the link", async (t) => {
  const client = await start(t);
  const guest = client();
  const page = async (path) => (await guest.asset(path)).text();
  const meta = (html, name) =>
    html.match(new RegExp('<meta property="og:' + name + '" content="([^"]*)"'))?.[1];
  const plain = await page("/");
  assert.ok(!plain.includes("{{"));
  assert.match(
    plain,
    /<html lang="bs" data-ramadan="2027-02-08" data-eid="2027-03-09" data-google="">/,
  );
  assert.equal(meta(plain, "title"), texts.bs.title);
  // Bez odabranog jezika opis je na oba.
  assert.ok(meta(plain, "description").includes("Ramadan"));
  assert.ok(meta(plain, "description").includes("ramazana"));
  assert.match(meta(plain, "image"), /^http:\/\/127\.0\.0\.1:\d+\/og\.png$/);
  const german = await page("/?lang=de");
  assert.match(german, /<html lang="de"/);
  assert.match(german, /<title>Vorbereitung auf den Ramadan 2027<\/title>/);
  assert.equal(meta(german, "description"), texts.de.ogDescription);
  assert.equal(await page("/?lang=xx"), plain);
  assert.equal(await page("/index.html"), plain);
  const image = await guest.asset("/og.png");
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.ok((await image.arrayBuffer()).byteLength > 10000);
  // Adresa slike prati ime hosta iz zahtjeva, ali ono ne smije otvoriti put u stranicu.
  const as = (host) =>
    new Promise((resolve) =>
      get({ host: "127.0.0.1", port: client.port, path: "/", headers: { Host: host } }, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk)).on("end", () => resolve(body));
      }),
    );
  assert.equal(meta(await as("ramazan.example"), "image"), "http://ramazan.example/og.png");
  const forged = await as('x"><script>');
  assert.equal(meta(forged, "image"), "/og.png");
  assert.ok(!forged.includes('"><script>'));
});

test("the path to Ramadan: days read before the first fast, and the streak of days", async (t) => {
  assert.equal(addDays("2027-01-31", 1), "2027-02-01");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
  assert.equal(addDays(RAMADAN, 29), EID);
  let now = "2027-01-03T12:00Z";
  const client = await start(t, { now: () => new Date(now) });
  const { ana } = await people(client, ["ana"]);
  const guestState = await client().get("/api/state");
  assert.deepEqual(guestState.prep, { from: "2027-01-01", ramadan: RAMADAN, eid: EID });
  assert.equal((await ana.get("/api/state")).me.streak, 0);
  await ana.post("/api/entries", { pages: 4 });
  now = "2027-01-04T12:00Z";
  await ana.post("/api/entries", { pages: 2 });
  await ana.post("/api/entries", { pages: 3 });
  let me = (await ana.get("/api/state")).me;
  assert.equal(me.streak, 2);
  assert.deepEqual(me.prep, { "2027-01-03": 4, "2027-01-04": 5 });
  // Sutradan niz još traje dok se dan ne završi bez unosa.
  now = "2027-01-05T08:00Z";
  assert.equal((await ana.get("/api/state")).me.streak, 2);
  now = "2027-01-06T08:00Z";
  assert.equal((await ana.get("/api/state")).me.streak, 0);
  // Put završava dan prije ramazana; niz ide dalje.
  now = "2027-02-07T12:00Z";
  await ana.post("/api/entries", { pages: 1 });
  now = "2027-02-08T12:00Z";
  await ana.post("/api/entries", { pages: 6 });
  me = (await ana.get("/api/state?period=2027-01")).me;
  assert.equal(me.streak, 2);
  assert.deepEqual(me.prep, { "2027-01-03": 4, "2027-01-04": 5, "2027-02-07": 1 });
});

test("registration and login use an email and a password, without activation", async (t) => {
  const db = new PGlite();
  const client = await start(t, { db });
  const guest = client();
  const join = (body, status) => guest.post("/api/join", body, status);
  for (const bad of [undefined, 123, "", "ana", "ana@", "@example.com", "ana@example", "a b@example.com", "a".repeat(250) + "@example.com"])
    assert.equal((await join({ email: bad, password }, 400)).error, "email_invalid");
  for (const bad of [undefined, 12345678, "1234567", "a".repeat(129)])
    assert.equal((await join({ email: email("ana"), password: bad }, 400)).error, "password_length");
  assert.equal(
    (await join({ email: email("ana"), password: " ANA@example.com " }, 400)).error,
    "password_same",
  );
  // Bez izričitog pristanka nema naloga.
  for (const consent of [undefined, false, "on", 1])
    assert.equal(
      (await join({ email: email("ana"), password, consent }, 400)).error,
      "consent_required",
    );
  const joined = await join({ email: " Ana.Anic@Example.COM ", password, consent: true });
  assert.deepEqual(Object.keys(joined), ["token"]);
  assert.equal(
    (await join({ email: "ana.anic@example.com", password, consent: true }, 409)).error,
    "email_taken",
  );
  // Nalog radi odmah, bez potvrde emaila, i na drugom uređaju.
  const first = client(joined.token);
  const { me } = await first.get("/api/state");
  assert.equal(me.login, "ana.anic@example.com");
  assert.equal(me.hasLogin, true);
  for (const wrong of [
    { email: "ana.anic@example.com", password: password + "x" },
    { email: "nobody@example.com", password },
    { email: 5, password },
    {},
  ])
    assert.deepEqual(await guest.post("/api/login", wrong, 401), { error: "login_failed" });
  const second = await guest.post("/api/login", { email: " ANA.anic@example.com ", password });
  const third = await guest.post("/api/login", { email: "ana.anic@example.com", password });
  assert.equal(new Set([joined.token, second.token, third.token]).size, 3);
  await first.post("/api/entries", { pages: 7 });
  for (const device of [second, third]) {
    const shared = await client(device.token).get("/api/state");
    assert.equal(shared.me.login, me.login);
    assert.equal(shared.me.today, 7);
    assert.ok(shared.me.last);
  }
  // Odjava vrijedi samo za jedan uređaj.
  assert.deepEqual(await first.post("/api/logout"), { ok: true });
  await first.get("/api/state", 401);
  assert.equal((await client(second.token).get("/api/state")).me.today, 7);
  const { rows: [stored] } = await db.query(
    `SELECT p.name, p.secret, p.password_hash, s.token_hash
     FROM qt_people p JOIN qt_sessions s ON s.person=p.id ORDER BY s.id LIMIT 1`,
  );
  assert.equal(stored.name, null);
  assert.match(stored.password_hash, /^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.equal(stored.token_hash, hash(second.token));
  assert.notEqual(stored.secret, stored.token_hash);
});

test("only failed logins count towards the limit", async (t) => {
  const client = await start(t);
  const guest = client();
  const account = { email: email("limit"), password };
  await guest.post("/api/join", { ...account, consent: true });
  for (let i = 0; i < 20; i++) await guest.post("/api/login", account);
  for (let i = 0; i < 15; i++)
    await guest.post("/api/login", { ...account, password: "wrong-" + i }, 401);
  assert.equal((await guest.post("/api/login", account, 429)).error, "too_many_logins");
  await guest.post("/api/join", { email: email("other"), password, consent: true });
});

test("the ranking shows numbers only: no names, emails or ids of others", async (t) => {
  const client = await start(t);
  const { ana, ben, cem } = await people(client, ["ana", "ben", "cem"]);
  await ana.post("/api/entries", { pages: 30 });
  await ben.post("/api/entries", { pages: 50 });
  const check = (state, mine) => {
    assert.deepEqual(state.rows.slice(0, 2), [[50, 50, 0, 0], [30, 30, 0, 0]]);
    assert.equal(state.mine, mine);
    const others = JSON.stringify({ ...state, me: null, period: null });
    assert.ok(!/example\.com|"(id|name|login|person|email)"/.test(others), others);
  };
  check(await client().get("/api/state"), -1);
  check(await ana.get("/api/state"), 1);
  check(await ben.get("/api/state"), 0);
  // Ko još nema stranica, vidi sebe na dnu.
  const empty = await cem.get("/api/state");
  check(empty, 2);
  assert.deepEqual(empty.rows[2], [0, 0, 0, 0]);
  assert.deepEqual(
    [empty.me.rank, empty.me.of, empty.me.above, empty.me.todayTop],
    [null, 3, 30, 50],
  );
  const mine = (await ana.get("/api/state")).me;
  assert.deepEqual(
    [mine.login, mine.rank, mine.of, mine.above, mine.today, mine.month],
    [email("ana"), 2, 3, 50, 30, 30],
  );
  assert.equal(JSON.stringify(await client().get("/api/state")).includes('"me":null'), true);
});

test("entries open on 1 January, a quiet daily cap, undo only for today", async (t) => {
  let date = new Date("2026-12-31T20:00Z");
  const client = await start(t, { now: () => date });
  const guest = client();
  await guest.get("/health");
  const { ana, ben } = await people(client, ["ana", "ben"]);
  const entry = (pages, status) => ana.post("/api/entries", { pages }, status);
  const state = () => ana.get("/api/state");
  assert.equal((await guest.post("/api/entries", { pages: 5 }, 401)).error, "login_required");
  assert.equal((await entry(5, 403)).error, "not_open");
  const waiting = await state();
  assert.deepEqual(
    [waiting.phase, waiting.month, waiting.period.id, waiting.rows.length, waiting.mine],
    ["before", "2027-01", "2027-01", 1, 0],
  );
  date = new Date("2026-12-31T23:00Z");
  for (const n of [0, -3, 2.1, "5", null])
    assert.equal((await entry(n, 400)).error, "pages_invalid");
  for (const n of [605, 1e9, 1e12]) assert.equal((await entry(n, 400)).error, "day_limit");
  await entry(5);
  await entry(3);
  assert.equal((await state()).me.today, 8);
  const id = (await state()).me.last;
  await ben.delete("/api/entries", { id }, 409);
  await ana.delete("/api/entries", { id: "x" }, 400);
  await ana.delete("/api/entries", { id });
  assert.equal((await state()).me.today, 5);
  await entry(599);
  assert.equal((await entry(1, 400)).error, "day_limit");
  assert.equal((await state()).me.today, 604);
  const previous = (await state()).me.last;
  date = new Date("2027-01-01T23:00Z");
  assert.equal((await ana.delete("/api/entries", { id: previous }, 409)).error, "entry_changed");
  await entry(604);
  const next = await state();
  assert.deepEqual([next.me.today, next.me.month, next.me.total, next.me.wins], [604, 1208, 1208, 1]);
  assert.deepEqual(next.me.days, { "2027-01-01": 604, "2027-01-02": 604 });
  assert.deepEqual(next.me.won, ["2027-01-01"]);
});

test("daily wins after midnight, monthly wins after the month, ties shared", async (t) => {
  let date;
  const on = (day) => (date = new Date(day + "T12:00Z"));
  const client = await start(t, { now: () => date });
  on("2027-01-10");
  const { ana, ben, cem } = await people(client, ["ana", "ben", "cem"]);
  const read = (who, pages) => who.post("/api/entries", { pages });
  await read(ana, 10);
  await read(ben, 10);
  let state = await ana.get("/api/state");
  // Današnji dan još ne nosi pobjedu.
  assert.deepEqual(state.rows, [[10, 10, 0, 0], [10, 10, 0, 0], ]);
  on("2027-01-11");
  await read(cem, 4);
  state = await cem.get("/api/state");
  // Jučer izjednačeni dijele pobjedu, dan bez unosa je nema.
  assert.deepEqual(state.rows, [[10, 0, 1, 0], [10, 0, 1, 0], [4, 4, 0, 0]]);
  assert.deepEqual([state.me.rank, state.me.of, state.me.above], [3, 3, 10]);
  assert.deepEqual(state.record, { pages: 10, date: "2027-01-10", holders: 2, mine: false });
  assert.deepEqual(state.champions, []);
  on("2027-01-31");
  await read(cem, 6);
  await read(cem, 1);
  on("2027-02-01");
  state = await cem.get("/api/state");
  assert.deepEqual([state.month, state.period.id, state.rows.length], ["2027-02", "2027-02", 1]);
  assert.deepEqual(state.months, ["2027-01", "2027-02"]);
  assert.deepEqual(state.champions, [{ month: "2027-01", pages: 11, winners: 1, mine: true }]);
  assert.deepEqual([state.me.months, state.me.month, state.me.total, state.me.rank], [1, 0, 11, null]);
  // Završeni mjesec ostaje vidljiv s konačnim brojevima.
  const january = await ana.get("/api/state?period=2027-01");
  assert.equal(january.period.closed, true);
  assert.deepEqual(january.rows, [[11, 0, 2, 1], [10, 0, 1, 0], [10, 0, 1, 0]]);
  assert.equal(january.mine, 1);
  assert.deepEqual(january.me.days, { "2027-01-10": 10 });
  assert.deepEqual(january.me.won, ["2027-01-10"]);
  assert.equal(january.champions[0].mine, false);
  await read(ana, 20);
  await read(ben, 20);
  on("2027-03-05");
  await read(ana, 1);
  const all = await ben.get("/api/state?period=all");
  assert.equal(all.period.kind, "all");
  assert.deepEqual(all.rows, [[31, 1, 2, 1], [30, 0, 2, 1], [11, 0, 2, 1]]);
  assert.deepEqual(all.champions.map((c) => [c.month, c.pages, c.winners, c.mine]), [
    ["2027-02", 20, 2, true],
    ["2027-01", 11, 1, false],
  ]);
  assert.deepEqual(all.me.days, { "2027-01": 10, "2027-02": 20 });
  assert.deepEqual(all.me.won, ["2027-02"]);
  // Nepoznat ili budući prikaz vraća tekući mjesec.
  for (const id of ["2027-04", "2026-12", "nope", "all&period=x"])
    assert.equal((await ben.get("/api/state?period=" + id)).period.id, "2027-03", id);
});

test("200 participants write at once and each sees their own place", async (t) => {
  const db = new PGlite();
  const client = await start(t, { db });
  const tokens = Array.from({ length: 200 }, () => randomBytes(32).toString("hex"));
  await db.query(
    `WITH joined AS (
       INSERT INTO qt_people(secret,username_key,consent_at)
       SELECT 'secret' || i, 'u' || i || '@example.com', now() FROM generate_series(1,200) i
       RETURNING id
     )
     INSERT INTO qt_sessions(person,token_hash) SELECT id, ($1::text[])[id] FROM joined`,
    [tokens.map(hash)],
  );
  const clients = tokens.map(client);
  await Promise.all(clients.map((user, i) => user.post("/api/entries", { pages: i + 1 })));
  const seen = await Promise.all(
    clients.map(async (user, i) => {
      const { rows, mine, me } = await user.get("/api/state");
      assert.equal(rows.length, 200);
      assert.deepEqual(rows[mine], [i + 1, i + 1, 0, 0]);
      assert.deepEqual([me.rank, me.of, me.today], [200 - i, 200, i + 1]);
      return me.last;
    }),
  );
  assert.equal(new Set(seen).size, 200);
});

test("the old competition is archived: kept, hidden from the new ranking", async (t) => {
  const db = new PGlite();
  const token = randomBytes(32).toString("hex");
  // Shema žive verzije od decembra 2026.
  await db.exec(`
    CREATE TABLE qt_people(
      id serial primary key, name text not null, name_key text unique not null,
      child boolean not null, secret text unique not null,
      username_key text unique, password_hash text);
    CREATE TABLE qt_sessions(
      id serial primary key, person integer not null references qt_people on delete cascade,
      token_hash text unique not null, created_at timestamptz not null default now());
    CREATE TABLE qt_entries(
      id serial primary key, person integer not null references qt_people,
      day integer not null check(day between 0 and 14),
      pages integer not null check(pages between 1 and 604));
    CREATE INDEX qt_entries_person_day_idx ON qt_entries(person, day);
  `);
  await db.query(
    `INSERT INTO qt_people(name,name_key,child,secret) VALUES
     ('Stari','stari',false,$1), ('Drugi','drugi',true,'x')`,
    [hash(token)],
  );
  await db.query(
    `INSERT INTO qt_entries(person,day,pages) VALUES (1,0,20),(2,0,16),(1,11,67),(2,11,75),(1,14,57)`,
  );
  let date = new Date("2027-01-02T12:00Z");
  const client = await start(t, { db, now: () => date });
  // Pokretanje je ponovljivo.
  await createApp(db, () => date);
  const { rows: entries } = await db.query(
    "SELECT person, day, date::text AS date, pages FROM qt_entries ORDER BY id",
  );
  assert.deepEqual(entries.map((e) => e.date), [
    "2026-12-15", "2026-12-15", "2026-12-26", "2026-12-26", "2026-12-29",
  ]);
  assert.deepEqual(entries.map((e) => e.day), [0, 0, 11, 11, 14]);
  const { rows: indexes } = await db.query(
    "SELECT indexname FROM pg_indexes WHERE tablename = 'qt_entries'",
  );
  for (const name of ["qt_entries_person_date_idx", "qt_entries_date_idx"])
    assert.ok(indexes.some((index) => index.indexname === name), name);

  // Novo takmičenje kreće od nule, i za stare učesnike.
  const legacy = client(token);
  const fresh = await legacy.get("/api/state");
  assert.deepEqual(fresh.rows, [[0, 0, 0, 0]]);
  assert.deepEqual(
    [fresh.me.name, fresh.me.child, fresh.me.hasLogin, fresh.me.login, fresh.me.total, fresh.me.rank],
    ["Stari", false, false, null, 0, null],
  );
  assert.deepEqual(fresh.months, ["2026-12", "2027-01"]);
  assert.deepEqual((await legacy.get("/api/state?period=all")).rows, [[0, 0, 0, 0]]);
  // Arhivu vide samo njeni učesnici, i dalje bez imena.
  const archive = await legacy.get("/api/state?period=2026-12");
  assert.equal(archive.period.kind, "archive");
  assert.deepEqual(archive.rows, [[144, 0, 2, 0], [91, 0, 1, 0]]);
  assert.equal(archive.people, 2);
  assert.equal(archive.mine, 0);
  assert.deepEqual(archive.record, { pages: 75, date: "2026-12-26", holders: 1, mine: false });
  assert.deepEqual(archive.me.won, ["2026-12-15", "2026-12-29"]);
  assert.deepEqual(archive.champions, []);
  const guest = client();
  const newcomer = client((await guest.post("/api/join", { email: email("new"), password, consent: true })).token);
  for (const viewer of [guest, newcomer]) {
    const state = await viewer.get("/api/state?period=2026-12");
    assert.equal(state.period.id, "2027-01");
    assert.deepEqual(state.months, ["2027-01"]);
    assert.ok(!JSON.stringify(state).includes("Stari"));
  }
  // Stari profil iz preglednika dobija email i lozinku i nastavlja u novom takmičenju.
  const account = { email: email("stari"), password };
  await guest.post("/api/credentials", account, 401);
  assert.equal((await legacy.post("/api/credentials", { ...account, email: "stari" }, 400)).error, "email_invalid");
  assert.equal((await legacy.post("/api/credentials", { ...account, email: email("new") }, 409)).error, "email_taken");
  assert.deepEqual(await legacy.post("/api/credentials", account), { ok: true });
  assert.equal((await legacy.post("/api/credentials", account, 409)).error, "already_set");
  const device = client((await guest.post("/api/login", account)).token);
  // Raniji nalog prije prvog novog upisa daje pristanak, jednom.
  assert.equal((await device.get("/api/state")).me.consent, false);
  assert.equal((await device.post("/api/entries", { pages: 9 }, 403)).error, "consent_required");
  await guest.post("/api/consent", undefined, 401);
  assert.deepEqual(await device.post("/api/consent"), { ok: true });
  assert.equal((await legacy.get("/api/state")).me.consent, true);
  await device.post("/api/entries", { pages: 9 });
  const after = await legacy.get("/api/state");
  assert.deepEqual([after.me.login, after.me.today, after.me.total, after.me.rank], [account.email, 9, 9, 1]);
  date = new Date("2027-02-01T12:00Z");
  // Stara pobjeda ne ulazi u mjesečne pobjede.
  assert.deepEqual((await legacy.get("/api/state")).champions, [
    { month: "2027-01", pages: 9, winners: 1, mine: true },
  ]);
});

test("an earlier account with a username instead of an email can still log in", async (t) => {
  const db = new PGlite();
  const client = await start(t, { db });
  const guest = client();
  const joined = await guest.post("/api/join", { email: email("old"), password, consent: true });
  await db.query("UPDATE qt_people SET username_key='stari.nalog', name='Stari'");
  const login = await guest.post("/api/login", { email: " Stari.Nalog ", password });
  const { me } = await client(login.token).get("/api/state");
  assert.deepEqual([me.login, me.name], ["stari.nalog", "Stari"]);
  assert.ok(joined.token);
});

test("the list holds real people only: invented readers of an earlier version are deleted", async (t) => {
  const db = new PGlite();
  let date = new Date("2027-01-02T12:00Z");
  const client = await start(t, { db, now: () => date });
  const ana = client(
    (await client().post("/api/join", { email: email("ana"), password, consent: true })).token,
  );
  await ana.post("/api/entries", { pages: 3 });
  // Baza kakvu je ostavila ranija verzija: oznaka na ljudima, njihovi unosi i sjeme rasporeda.
  await db.exec(`
    ALTER TABLE qt_people ADD COLUMN simulated boolean not null default false;
    CREATE TABLE qt_settings(key text primary key, value text not null);
    INSERT INTO qt_settings VALUES ('seed', 'x');
    INSERT INTO qt_people(secret, simulated) VALUES ('a', true), ('b', true);
    INSERT INTO qt_entries(person, date, pages)
      SELECT id, DATE '2027-01-01', 20 FROM qt_people WHERE simulated;
    INSERT INTO qt_entries(person, date, pages)
      SELECT id, DATE '2027-01-02', 9 FROM qt_people WHERE simulated;
  `);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM qt_people")).rows[0].n, 3);

  // Novo pokretanje ih briše s unosima; pravi učesnik i njegov unos ostaju.
  date = new Date("2027-01-02T12:01Z");
  const again = await start(t, { db, now: () => date });
  const state = await again(
    (await again().post("/api/login", { email: email("ana"), password })).token,
  ).get("/api/state");
  assert.deepEqual(state.rows, [[3, 3, 0, 0]]);
  assert.equal(state.mine, 0);
  assert.equal((await again().get("/api/state")).rows.length, 1);
  const count = async (table) =>
    (await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
  assert.deepEqual([await count("qt_people"), await count("qt_entries")], [1, 1]);
  const left = await db.query(
    `SELECT 1 FROM information_schema.columns WHERE column_name = 'simulated'
     UNION ALL SELECT 1 FROM information_schema.tables WHERE table_name = 'qt_settings'`,
  );
  assert.equal(left.rows.length, 0);
  // Server ih spominje samo tamo gdje ih briše; stranica ih ne spominje nigdje.
  const source = (file) => readFile(new URL(file, import.meta.url), "utf8");
  assert.ok(!/simulate\(|SIMULATED_READERS|INSERT INTO qt_people\([^)]*simulated/.test(await source("server.js")));
  for (const file of ["competition.js", "public/app.js", "public/i18n.js", "public/index.html"])
    assert.ok(!/simulat/i.test(await source(file)), file);
  await assert.rejects(source("simulated.js"), { code: "ENOENT" });
});

test("participants are everyone registered, also before their first entry", async (t) => {
  let date = new Date("2027-01-05T12:00Z");
  const client = await start(t, { now: () => date });
  const join = async (name) =>
    client((await client().post("/api/join", { email: email(name), password, consent: true })).token);
  assert.equal((await client().get("/api/state")).people, 0);

  // Registracija se vidi odmah, i gostu, iako još niko ništa nije upisao.
  const ana = await join("ana");
  let guest = await client().get("/api/state");
  assert.deepEqual([guest.people, guest.rows], [1, []]);
  let state = await ana.get("/api/state");
  assert.deepEqual([state.people, state.rows, state.me.rank], [1, [[0, 0, 0, 0]], null]);

  // Lista i dalje pokazuje samo one s upisom; mjesto se računa među svima.
  const ben = await join("ben");
  await join("cem");
  await ben.post("/api/entries", { pages: 4 });
  guest = await client().get("/api/state");
  assert.deepEqual([guest.people, guest.rows], [3, [[4, 4, 0, 0]]]);
  state = await ben.get("/api/state?period=all");
  assert.deepEqual([state.people, state.me.rank, state.me.of], [3, 1, 3]);

  // Novi mjesec: svi registrovani su i dalje učesnici, a završeni mjesec broji one koji su upisivali.
  date = new Date("2027-02-03T12:00Z");
  guest = await client().get("/api/state");
  assert.deepEqual([guest.people, guest.rows], [3, []]);
  assert.equal((await client().get("/api/state?period=2027-01")).people, 1);
});

test("the year closes on 1 January: the title of the year goes to the most pages", async (t) => {
  let date = new Date("2027-01-01T12:00Z");
  const client = await start(t, { now: () => date });
  const at = (iso) => (date = new Date(iso + "Z"));
  const join = async (name) =>
    client((await client().post("/api/join", { email: email(name), password, consent: true })).token);
  const ana = await join("ana");
  const ben = await join("ben");
  await ana.post("/api/entries", { pages: 3 });
  at("2027-06-10T12:00");
  await ben.post("/api/entries", { pages: 2 });
  let state = await ana.get("/api/state?period=all");
  assert.deepEqual(state.years, []);
  assert.deepEqual(state.lead, { pages: 3, holders: 1, mine: true });

  at("2028-01-01T12:00");
  state = await ana.get("/api/state?period=all");
  assert.deepEqual(state.years, [{ year: "2027", pages: 3, winners: 1, mine: true }]);
  assert.deepEqual(
    state.champions.map((entry) => [entry.month, entry.mine]),
    [["2027-06", false], ["2027-01", true]],
  );
  assert.equal((await ben.get("/api/state?period=all")).years[0].mine, false);
  assert.equal((await client().get("/api/state")).years[0].mine, false);
});

test("the imprint and the privacy statement name the owner, in both languages", async (t) => {
  // Bez ovih podataka Impressum ne vrijedi, pa se bez njih ne pušta.
  assert.ok(OPERATOR.name.trim().includes(" "), "name");
  assert.ok(OPERATOR.place.trim().length > 1, "place");
  assert.match(OPERATOR.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/);

  const client = await start(t);
  const page = async (path) => {
    const res = await client().asset(path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get("content-type"), /^text\/html/);
    assert.equal(res.headers.get("cache-control"), "no-cache");
    assert.match(res.headers.get("content-security-policy"), /default-src 'self'/);
    return res.text();
  };
  const mail = `href="mailto:${OPERATOR.email}"`;
  for (const [path, lang, title, words] of [
    ["/impressum", "de", "Impressum", ["§ 25 Mediengesetz", "Medieninhaber"]],
    ["/impressum?lang=bs", "bs", "Impressum", ["Vlasnik i izdavač stranice"]],
    ["/datenschutz?lang=de", "de", "Datenschutzerklärung", ["Art. 9 DSGVO", "Datenschutzbehörde", "Railway", "Konto löschen"]],
    ["/datenschutz?lang=bs", "bs", "Izjava o privatnosti", ["član 9. GDPR-a", "Datenschutzbehörde", "Railway", "Obriši nalog"]],
    ["/privatnost?lang=bs", "bs", "Izjava o privatnosti", []],
    ["/datenschutz?lang=xx", "de", "Datenschutzerklärung", []],
  ]) {
    const html = await page(path);
    assert.ok(html.includes(`<html lang="${lang}">`), path);
    assert.ok(html.includes(`<h1>${title}</h1>`), path);
    for (const text of [OPERATOR.name, OPERATOR.place, mail, ...words])
      assert.ok(html.includes(text), path + " " + text);
    assert.ok(!/<script|\{\{|undefined/.test(html), path);
  }
  // Oba jezika imaju isti sadržaj, dio po dio, i ništa ne izlazi neočišćeno.
  const shape = (lang) =>
    ["imprint", "privacy"].map((kind) =>
      legalText(lang)[kind].blocks.map(([tag, value]) => tag + (tag === "ul" ? value.length : "")),
    );
  assert.deepEqual(legalLanguages, ["bs", "de"]);
  assert.deepEqual(shape("bs"), shape("de"));
  const odd = legalPage("imprint", "de", { name: "A <b>&", place: '"Wien"', email: "a@example.com" });
  assert.ok(odd.includes("A &lt;b&gt;&amp;, &quot;Wien&quot;, Österreich"));
  // Na stranici su linkovi prije i poslije izbora jezika, a tekst pristanka vodi na izjavu.
  const html = await readFile(new URL("./public/index.html", import.meta.url), "utf8");
  const gate = html.slice(html.indexOf('id="gate"'), html.indexOf('id="app"'));
  for (const part of [gate, html.slice(html.indexOf('id="app"'))])
    for (const path of ["/impressum", "/datenschutz"])
      assert.ok(part.includes(`href="${path}"`), path);
  const join = html.slice(html.indexOf('<form id="join"'), html.indexOf('<form id="login"'));
  assert.match(join, /<input required type="checkbox" name="consent"/);
  assert.ok(join.includes('href="/datenschutz"'));
});

test("an account can be deleted for good, with its entries and logins", async (t) => {
  const db = new PGlite();
  const client = await start(t, { db });
  const { ana, ben } = await people(client, ["ana", "ben"]);
  await ana.post("/api/entries", { pages: 12 });
  await ben.post("/api/entries", { pages: 5 });
  const elsewhere = client(
    (await client().post("/api/login", { email: email("ana"), password })).token,
  );
  assert.equal((await client().delete("/api/account", { password }, 401)).error, "login_required");
  // Pogrešna lozinka ne briše ništa i ne odjavljuje.
  for (const wrong of [undefined, "", password + "x"])
    assert.equal(
      (await ana.delete("/api/account", { password: wrong }, 403)).error,
      "password_wrong",
    );
  assert.equal((await ana.get("/api/state")).me.today, 12);

  assert.deepEqual(await ana.delete("/api/account", { password }), { ok: true });
  for (const gone of [ana, elsewhere]) await gone.get("/api/state", 401);
  assert.equal(
    (await client().post("/api/login", { email: email("ana"), password }, 401)).error,
    "login_failed",
  );
  const state = await ben.get("/api/state");
  assert.deepEqual([state.people, state.rows, state.mine], [1, [[5, 5, 0, 0]], 0]);
  const count = async (table) =>
    (await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
  assert.deepEqual(
    [await count("qt_people"), await count("qt_entries"), await count("qt_sessions")],
    [1, 1, 1],
  );
  // Isti email može ponovo otvoriti nalog, od nule.
  const again = client(
    (await client().post("/api/join", { email: email("ana"), password, consent: true })).token,
  );
  assert.deepEqual((await again.get("/api/state")).me.total, 0);

  // Raniji profil bez lozinke briše se samo svojim ključem.
  const secret = randomBytes(32).toString("hex");
  await db.query("INSERT INTO qt_people(name,secret) VALUES('Stari',$1)", [hash(secret)]);
  assert.deepEqual(await client(secret).delete("/api/account"), { ok: true });
  assert.equal(await count("qt_people"), 2);
});

test("the page can be added to the home screen as an app, in the language of the page", async (t) => {
  const client = await start(t);
  const guest = client();
  for (const [query, lang, name, short] of [
    ["?lang=de", "de", "Vorbereitung auf den Ramadan 2027", "Ramadan 2027"],
    ["?lang=bs", "bs", "Priprema za ramazan 2027", "Ramazan 2027"],
    ["", "bs", "Priprema za ramazan 2027", "Ramazan 2027"],
    ["?lang=constructor", "bs", "Priprema za ramazan 2027", "Ramazan 2027"],
  ]) {
    const res = await guest.asset("/manifest.webmanifest" + query);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /^application\/manifest\+json/);
    assert.equal(res.headers.get("cache-control"), "no-cache");
    const manifest = await res.json();
    assert.deepEqual(
      [manifest.name, manifest.short_name, manifest.lang, manifest.start_url],
      [name, short, lang, "/?lang=" + lang],
    );
    assert.deepEqual([manifest.display, manifest.scope, manifest.id], ["standalone", "/", "/"]);
    // Android traži ikone od 192 i 512 tačaka i jednu koju smije rezati u krug.
    assert.deepEqual(
      manifest.icons.map((icon) => icon.sizes + (icon.purpose ?? "")),
      ["192x192", "512x512", "512x512maskable"],
    );
    for (const icon of manifest.icons) {
      const image = await guest.asset(icon.src);
      assert.equal(image.status, 200, icon.src);
      assert.equal(image.headers.get("content-type"), "image/png");
    }
  }
  const html = await (await guest.asset("/?lang=de")).text();
  assert.ok(html.includes('rel="manifest" href="manifest.webmanifest?lang=de"'));
  assert.ok(html.includes('name="apple-mobile-web-app-title" content="Ramadan 2027"'));
  assert.ok(html.includes('rel="apple-touch-icon" href="apple-touch-icon.png"'));
  const touch = await guest.asset("/apple-touch-icon.png");
  assert.deepEqual([touch.status, touch.headers.get("content-type")], [200, "image/png"]);
  // Radnik koji stranicu otvara i bez mreže: stiže svjež i nikad ne čuva podatke.
  const worker = await guest.asset("/sw.js");
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get("content-type"), /javascript/);
  assert.equal(worker.headers.get("cache-control"), "no-cache");
  assert.ok((await worker.text()).includes('url.pathname.startsWith("/api/")'));
});

// Googleova potvrda prijave, potpisana ključem iz testa umjesto Googleovim.
const CLIENT = "test-client.apps.googleusercontent.com";
const NONCE = "0123456789abcdef0123456789abcdef";
const googleTime = Date.parse("2027-01-01T12:00:00Z");
const googleKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
const googleJwk = { ...googleKey.publicKey.export({ format: "jwk" }), kid: "test-key" };
const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function googleToken(claims = {}, { key = googleKey.privateKey, header = {} } = {}) {
  const data =
    part({ alg: "RS256", kid: "test-key", typ: "JWT", ...header }) +
    "." +
    part({
      iss: "https://accounts.google.com",
      aud: CLIENT,
      sub: "1234567890",
      email: email("google"),
      email_verified: true,
      nonce: NONCE,
      iat: googleTime / 1000 - 5,
      exp: googleTime / 1000 + 3600,
      ...claims,
    });
  return data + "." + sign("RSA-SHA256", Buffer.from(data), key).toString("base64url");
}
const testGoogle = () =>
  googleSignIn({
    clientId: CLIENT,
    keys: async (kid) => (kid === "test-key" ? googleJwk : undefined),
    clock: () => googleTime,
  });

test("Google sign-in: a confirmed email opens an account only with consent, then logs in without a password", async (t) => {
  const client = await start(t, { google: testGoogle() });
  const guest = client();
  const proof = (claims) => ({ credential: googleToken(claims), nonce: NONCE });
  assert.ok((await (await guest.asset("/")).text()).includes(`data-google="${CLIENT}"`));
  const { alma } = await people(client, ["alma"]);
  await alma.post("/api/entries", { pages: 7 });

  // Novi email: bez pristanka se ne otvara nalog, i to nije neuspjela prijava.
  const first = proof({ jti: "a" });
  assert.deepEqual(await guest.post("/api/google", first), { consent: "required" });
  assert.deepEqual(await guest.post("/api/google", { ...first, consent: "yes" }), {
    consent: "required",
  });
  assert.equal((await guest.get("/api/state")).people, 1);
  const { token } = await guest.post("/api/google", { ...first, consent: true });
  const me = (await client(token).get("/api/state")).me;
  assert.deepEqual(
    [me.login, me.hasLogin, me.consent, me.total],
    [email("google"), false, true, 0],
  );
  assert.equal((await guest.get("/api/state")).people, 2);
  // Ista potvrda ne otvara drugu prijavu.
  assert.equal((await guest.post("/api/google", { ...first, consent: true }, 401)).error, "google_failed");

  // Sljedeći put ulazi u isti nalog, bez pitanja o pristanku i bez lozinke.
  await client(token).post("/api/entries", { pages: 3 });
  const again = await guest.post("/api/google", proof({ jti: "b", email: "Google@Example.com" }));
  assert.equal((await client(again.token).get("/api/state")).me.total, 3);
  assert.equal((await guest.get("/api/state")).people, 2);
  await guest.post("/api/login", { email: email("google"), password: "" }, 401);
  await guest.post("/api/login", { email: email("google"), password }, 401);
  // Takav nalog ne može sebi zadati drugi email; briše se bez lozinke.
  const other = { email: email("other"), password };
  assert.equal((await client(token).post("/api/credentials", other, 409)).error, "already_set");
  assert.deepEqual(await client(token).delete("/api/account", {}), { ok: true });
  await client(again.token).get("/api/state", 401);
  assert.equal((await guest.get("/api/state")).people, 1);

  // Nalog otvoren lozinkom: isti email preko Googlea ulazi u njega.
  const linked = await guest.post("/api/google", proof({ jti: "c", email: email("alma") }));
  const same = (await client(linked.token).get("/api/state")).me;
  assert.deepEqual([same.login, same.hasLogin, same.total], [email("alma"), true, 7]);
  assert.equal((await guest.get("/api/state")).people, 1);
});

test("Google sign-in is off without a client id, and says so when Google cannot be reached", async (t) => {
  const off = (await start(t))();
  assert.ok((await (await off.asset("/")).text()).includes('data-google=""'));
  await off.post("/api/google", { credential: googleToken(), nonce: NONCE, consent: true }, 404);
  assert.equal((await off.get("/api/state")).people, 0);

  const down = googleSignIn({
    clientId: CLIENT,
    keys: googleKeys({ fetcher: async () => ({ ok: false, status: 500 }), clock: () => googleTime }),
    clock: () => googleTime,
  });
  const guest = (await start(t, { google: down }))();
  const body = { credential: googleToken(), nonce: NONCE, consent: true };
  assert.equal((await guest.post("/api/google", body, 503)).error, "unavailable");
  assert.equal((await guest.get("/api/state")).people, 0);
});

test("a Google proof counts only if Google signed it for this site and this attempt, and it has not expired", async () => {
  const { verify } = testGoogle();
  const good = await verify(googleToken({ email: " Google@Example.COM " }), NONCE);
  assert.equal(good.email, email("google"));
  // Potrošena potvrda više ne vrijedi; nepotrošena vrijedi dok ne istekne.
  const once = googleToken({ jti: "once" });
  assert.equal((await verify(once, NONCE)).spend(), true);
  await assert.rejects(verify(once, NONCE), /google token/);
  assert.equal((await verify(googleToken({ iss: "accounts.google.com" }), NONCE)).email, email("google"));

  const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  const [head, body, signature] = googleToken().split(".");
  const refused = {
    "signed by someone else": googleToken({}, { key: stranger }),
    "another key id": googleToken({}, { header: { kid: "other" } }),
    "no key id": googleToken({}, { header: { kid: undefined } }),
    "unsigned": part({ alg: "none", kid: "test-key" }) + "." + body + ".",
    "another algorithm": googleToken({}, { header: { alg: "HS256" } }),
    "changed after signing": head + "." + part({ aud: CLIENT, email: email("x") }) + "." + signature,
    "issued to another site": googleToken({ aud: "other.apps.googleusercontent.com" }),
    "issued to several sites": googleToken({ aud: [CLIENT, "other"] }),
    "issued by someone else": googleToken({ iss: "https://accounts.example.com" }),
    "expired": googleToken({ exp: googleTime / 1000 }),
    "no expiry": googleToken({ exp: undefined }),
    "from the future": googleToken({ iat: googleTime / 1000 + 600 }),
    "another attempt": googleToken({ nonce: "f".repeat(32) }),
    "no attempt mark": googleToken({ nonce: undefined }),
    "email not confirmed": googleToken({ email_verified: false }),
    "email confirmation as text": googleToken({ email_verified: "true" }),
    "no email": googleToken({ email: undefined }),
    "not an email": googleToken({ email: "google" }),
    "not a token": "abc",
    "two parts": head + "." + body,
    "too long": googleToken({ pad: "x".repeat(4000) }),
  };
  for (const [why, token] of Object.entries(refused))
    await assert.rejects(verify(token, NONCE), /google token/, why);
  for (const nonce of [undefined, "", "short", 5, NONCE.slice(1)])
    await assert.rejects(verify(googleToken(), nonce), /google token/, String(nonce));
  await assert.rejects(verify(undefined, NONCE), /google token/);
});

test("Google's keys are fetched rarely: kept as long as Google says, reloaded for a new key at most once a minute", async () => {
  let time = 1_000_000;
  let calls = 0;
  let answer = { keys: [googleJwk], age: 100 };
  const keys = googleKeys({
    clock: () => time,
    fetcher: async (url) => {
      calls++;
      assert.equal(url, "https://www.googleapis.com/oauth2/v3/certs");
      if (!answer) throw new Error("offline");
      return {
        ok: true,
        headers: new Headers({ "cache-control": `public, max-age=${answer.age}` }),
        json: async () => ({ keys: answer.keys }),
      };
    },
  });
  assert.equal((await keys("test-key")).kid, "test-key");
  assert.equal((await keys("test-key")).kid, "test-key");
  assert.equal(calls, 1);
  // Nepoznat ključ ne pokreće novo učitavanje prije isteka minute.
  assert.equal(await keys("new-key"), undefined);
  assert.equal(calls, 1);
  time += 60_000;
  answer = { keys: [googleJwk, { ...googleJwk, kid: "new-key" }], age: 100 };
  assert.equal((await keys("new-key")).kid, "new-key");
  assert.equal(calls, 2);
  // Nakon isteka roka lista se učita ponovo; bez mreže vrijede stari ključevi.
  time += 100_000;
  answer = null;
  assert.equal((await keys("test-key")).kid, "test-key");
  assert.equal(calls, 3);
  assert.equal((await keys("test-key")).kid, "test-key");
  assert.equal(calls, 3);
  // Bez ijednog ključa prijava nije moguća, i to se kaže.
  const none = googleKeys({ clock: () => time, fetcher: async () => ({ ok: false, status: 503 }) });
  await assert.rejects(none("test-key"), (error) => error.unavailable === true);
});
