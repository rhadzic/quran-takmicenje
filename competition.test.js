import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "./server.js";
import { clock, standings } from "./competition.js";
const at = (s) => clock(new Date("2026-12-" + s + "Z"));
test("Vienna midnight boundaries", () => {
  assert.equal(at("14T22:59:59").phase, "before");
  assert.equal(at("14T23:00").day, 0);
  assert.equal(at("15T23:00").day, 1);
  assert.equal(at("29T22:59:59").day, 14);
  assert.equal(at("29T23:00").phase, "after");
});
test("TEST_MODE=1 activates day zero only before the Vienna start", (t) => {
  const previous = process.env.TEST_MODE;
  t.after(() => {
    if (previous === undefined) delete process.env.TEST_MODE;
    else process.env.TEST_MODE = previous;
  });
  process.env.TEST_MODE = "0";
  const before = at("14T22:59:59");
  assert.equal(before.phase, "before");
  assert.equal(before.day, -1);

  process.env.TEST_MODE = "1";
  assert.deepEqual(at("14T22:59:59"), { ...before, phase: "active", day: 0 });
  assert.equal(at("15T23:00").day, 1);
  assert.equal(at("29T23:00").phase, "after");
});
const rows = [
  { id: 1, name: "A", day: 0, pages: 5 },
  { id: 1, name: "A", day: 0, pages: 3 },
  { id: 2, name: "B", day: 0, pages: 8 },
  { id: 2, name: "B", day: 14, pages: 12 },
];
test("ties count only after midnight and empty days never count", () => {
  const first = standings(rows.slice(0, 3), at("15T22:59"));
  assert.deepEqual(first.today, ["A", "B"]);
  assert.equal(first.titles[0].length, 0);
  assert.equal(first.records.length, 2);
  const last = standings(rows, at("29T12:00"));
  assert.deepEqual(
    last.players.map((p) => p.wins),
    [1, 1],
  );
  assert.deepEqual(last.today, ["B"]);
});
test("final results include the last day", () => {
  const final = standings(rows, at("29T23:00"));
  assert.deepEqual(
    final.players.map((p) => p.wins),
    [2, 1],
  );
  assert.equal(final.records[0].day, 14);
  assert.equal(final.titles[1][0].value, 20);
});

const password = randomBytes(16).toString("hex");
const hash = (token) => createHash("sha256").update(token).digest("hex");
const active = () => new Date("2026-12-15T12:00Z");

async function start(t, { db = new PGlite(), now = active } = {}) {
  const app = await createApp(db, now);
  const server = app.listen(0);
  const origin = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    server.close();
    await db.close();
  });
  return function client(token) {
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
      assert.ok(!/"(password_hash|secret|token_hash)"\s*:/.test(text));
      return JSON.parse(text);
    }
    return {
      asset: (path, headers) =>
        fetch(origin + path, { headers, cache: "no-cache" }),
      get: (path, status) => request("GET", path, undefined, status),
      post: (path, body, status) => request("POST", path, body, status),
      delete: (path, body, status) => request("DELETE", path, body, status),
    };
  };
}

test("public assets revalidate with ETags under a self-only CSP", async (t) => {
  const guest = (await start(t))();
  for (const path of ["/", "/style.css", "/app.js", "/night.svg"]) {
    const response = await guest.asset(path);
    assert.equal(response.status, 200);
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
});

test("100 concurrent participants keep separate entries and share standings", async (t) => {
  const db = new PGlite();
  const client = await start(t, { db });
  const tokens = Array.from({ length: 100 }, () =>
    randomBytes(32).toString("hex"),
  );
  await db.query(
    `WITH people AS (
       INSERT INTO qt_people(name,name_key,child,secret)
       SELECT 'U' || i, 'u' || i, false, 'secret' || i FROM generate_series(1,100) i
       RETURNING id
     )
     INSERT INTO qt_sessions(person,token_hash) SELECT id, ($1::text[])[id] FROM people`,
    [tokens.map(hash)],
  );
  const clients = tokens.map(client);
  await Promise.all(
    clients.map((user, i) => user.post("/api/entries", { pages: i + 1 })),
  );
  const lastIds = await Promise.all(
    clients.map(async (user, i) => {
      const { players, me, last } = await user.get("/api/state");
      assert.equal(players.length, 100);
      assert.equal(me.id, i + 1);
      assert.equal(players.find((p) => p.id === me.id).today, i + 1);
      assert.ok(last);
      return last;
    }),
  );
  assert.equal(new Set(lastIds).size, clients.length);
});

test("HTTP with embedded Postgres", async (t) => {
  let date = new Date("2026-12-14T20:00Z");
  const client = await start(t, { now: () => date });
  const guest = client();
  await guest.get("/health");
  const join = (name, username, status) =>
    guest.post("/api/join", { name, child: true, username, password }, status);
  const a = client((await join("Šejla", "test.a")).token);
  const duplicate = await join(" šEJLA ", "test.b", 409);
  assert.match(duplicate.error, /^Ime je zauzeto/);
  const b = client((await join("B", "test.b")).token);
  const entry = (pages, status) => a.post("/api/entries", { pages }, status);
  const state = () => a.get("/api/state");
  await entry(5, 403);
  date = new Date("2026-12-15T12:00Z");
  for (const n of [0, 605, 2.1, "5"]) await entry(n, 400);
  await entry(5);
  await entry(3);
  assert.equal((await state()).players[0].today, 8);
  const id = (await state()).last;
  await b.delete("/api/entries", { id }, 409);
  await a.delete("/api/entries", { id });
  assert.equal((await state()).players[0].today, 5);
  const previous = (await state()).last;
  date = new Date("2026-12-15T23:00Z");
  await a.delete("/api/entries", { id: previous }, 409);
  assert.equal((await state()).players[0].wins, 1);
  date = new Date("2026-12-29T23:00Z");
  await entry(1, 403);
  await join("C", "test.c", 403);
  const login = await guest.post("/api/login", { username: "test.a", password });
  const final = await client(login.token).get("/api/state");
  assert.equal(final.phase, "after");
  assert.equal(final.me.id, (await state()).me.id);
  assert.equal(final.players[0].total, 5);
});

test("registration validates credentials and reserves normalized usernames", async (t) => {
  const client = await start(t);
  const guest = client();
  const profile = { name: "A", child: false, username: "test.user", password };
  for (const username of [undefined, 123, "ab", "_abc", "a b", "a".repeat(33)])
    await guest.post("/api/join", { ...profile, username }, 400);
  const invalid = [undefined, 12345678, "1234567", "a".repeat(129), " TEST.User "];
  for (const password of invalid)
    await guest.post("/api/join", { ...profile, password }, 400);
  await guest.post("/api/join", profile);
  const duplicate = await guest.post(
    "/api/join",
    { ...profile, name: "B", username: " Test.USER " },
    409,
  );
  assert.equal(duplicate.error, "Korisničko ime je zauzeto.");
});

test("login limits attempts by IP independently of registration", async (t) => {
  const guest = (await start(t))();
  for (let i = 0; i < 15; i++)
    await guest.post("/api/login", { username: "test." + i, password }, 401);
  const account = { username: "test.limit", password };
  const limited = await guest.post("/api/login", account, 429);
  assert.match(limited.error, /Previše pokušaja/);
  await guest.post("/api/join", { name: "A", child: false, ...account });
});

test("devices share entries but logout revokes only one session", async (t) => {
  const db = new PGlite();
  const client = await start(t, { db });
  const guest = client();
  const account = { username: "test.device", password };
  const joined = await guest.post("/api/join", {
    name: "A",
    child: true,
    username: " Test.DEVICE ",
    password,
  });
  assert.deepEqual(Object.keys(joined), ["token"]);
  assert.ok(joined.token);
  const anonymous = await guest.get("/api/state");
  assert.ok(!JSON.stringify(anonymous).includes(account.username));
  const first = client(joined.token);
  const { me } = await first.get("/api/state");
  assert.deepEqual(me, {
    id: 1,
    name: "A",
    child: true,
    hasLogin: true,
    username: account.username,
  });
  const {
    rows: [stored],
  } = await db.query(
    `SELECT p.secret, p.password_hash, s.token_hash
     FROM qt_people p JOIN qt_sessions s ON s.person=p.id WHERE p.id=$1`,
    [me.id],
  );
  assert.ok(/^scrypt:[a-f0-9]{32}:[a-f0-9]+$/i.test(stored.password_hash));
  assert.ok(stored.token_hash === hash(joined.token));
  assert.ok(stored.secret !== stored.token_hash);

  for (const invalid of [
    { ...account, password: password + "x" },
    { ...account, username: "unknown" },
  ]) {
    const failure = await guest.post("/api/login", invalid, 401);
    assert.deepEqual(failure, {
      error: "Pogrešno korisničko ime ili lozinka.",
    });
  }
  const second = await guest.post("/api/login", {
    username: " TEST.Device ",
    password,
  });
  const third = await guest.post("/api/login", account);
  assert.equal(new Set([joined.token, second.token, third.token]).size, 3);
  await first.post("/api/entries", { pages: 7 });
  const state = await first.get("/api/state");
  for (const device of [second, third]) {
    const shared = await client(device.token).get("/api/state");
    assert.deepEqual(shared.me, me);
    assert.equal(shared.last, state.last);
    assert.equal(shared.players[0].today, 7);
  }
  assert.deepEqual(await first.post("/api/logout"), { ok: true });
  await first.get("/api/state", 401);
  assert.deepEqual((await client(second.token).get("/api/state")).me, me);
});

test("migration and linking preserve a legacy browser and its entries", async (t) => {
  const db = new PGlite();
  const token = randomBytes(32).toString("hex");
  await db.exec(`
    CREATE TABLE qt_people (
      id serial primary key, name text not null, name_key text unique not null,
      child boolean not null, secret text unique not null);
    CREATE TABLE qt_entries (
      id serial primary key, person integer not null references qt_people,
      day integer not null, pages integer not null);
  `);
  await db.query(
    "INSERT INTO qt_people(name,name_key,child,secret) VALUES('A','a',false,$1)",
    [hash(token)],
  );
  await db.query("INSERT INTO qt_entries(person,day,pages) VALUES(1,0,9)");
  const client = await start(t, { db });
  const legacy = client(token);
  const before = await legacy.get("/api/state");
  assert.deepEqual(before.me, {
    id: 1,
    name: "A",
    child: false,
    hasLogin: false,
    username: null,
  });
  assert.equal(before.last, 1);
  assert.equal(before.players[0].total, 9);
  const guest = client();
  const account = { username: "test.legacy", password };
  await guest.post("/api/credentials", account, 401);
  await legacy.post("/api/credentials", { ...account, password: "short" }, 400);
  await guest.post("/api/join", {
    name: "B",
    child: true,
    username: "test.b",
    password,
  });
  const link = (username, status) =>
    legacy.post("/api/credentials", { username, password }, status);
  await link("ab", 400);
  assert.equal(
    (await link("TEST.B", 409)).error,
    "Korisničko ime je zauzeto.",
  );
  assert.deepEqual(await link(" TEST.Legacy "), {
    ok: true,
    hasLogin: true,
    username: account.username,
  });
  assert.equal(
    (await link("test.c", 409)).error,
    "Prijava je već postavljena.",
  );
  await createApp(db, active);
  const { rows: indexes } = await db.query(`
    SELECT indexdef FROM pg_indexes WHERE schemaname = 'public'
    AND tablename IN ('qt_entries', 'qt_sessions')
  `);
  const hasIndex = (table, columns) =>
    indexes.some(({ indexdef }) =>
      indexdef.endsWith(`${table} USING btree (${columns})`),
    );
  assert.ok(hasIndex("qt_entries", "person, day"));
  assert.ok(hasIndex("qt_sessions", "person"));
  const linked = await legacy.get("/api/state");
  assert.deepEqual(linked.me, {
    ...before.me,
    hasLogin: true,
    username: account.username,
  });
  const login = await guest.post("/api/login", account);
  const second = await client(login.token).get("/api/state");
  assert.deepEqual(second.me, linked.me);
  assert.equal(second.last, before.last);
  assert.deepEqual(second.players[0], before.players[0]);
});
