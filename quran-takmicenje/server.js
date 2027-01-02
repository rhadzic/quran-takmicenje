import express from "express";
import { rateLimit } from "express-rate-limit";
import pg from "pg";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import {
  ARCHIVE, EID, PAGES, RAMADAN, START, addDays, clock, months, period,
} from "./competition.js";
import { texts } from "./public/i18n.js";
import { legalPage } from "./legal.js";
import { GOOGLE_CLIENT_ID, googleSignIn } from "./google.js";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("hex");
const derive = promisify(scrypt);

// Email je ujedno i korisničko ime. Ne potvrđuje se.
function credentials(body) {
  const email =
    typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  let error;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    error = "email_invalid";
  else if (password.length < 8 || password.length > 128)
    error = "password_length";
  else if (password.trim().toLowerCase() === email) error = "password_same";
  return { email, password, error };
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 64);
  return `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const parts = /^scrypt:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(stored);
  // I za nepoznat email uradi isti scrypt i poređenje.
  const salt = parts ? Buffer.from(parts[1], "hex") : Buffer.alloc(16);
  const expected = parts ? Buffer.from(parts[2], "hex") : Buffer.alloc(64);
  const key = await derive(password, salt, expected.length);
  return timingSafeEqual(key, expected) && !!parts;
}

// Tabele se kreiraju ili dopunjuju bez brisanja. Stari unosi (kolona day,
// 0–14 od 15.12.2026.) dobijaju datum i ostaju u bazi kao arhiva.
async function migrate(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS qt_people(
    id serial primary key, name text, name_key text unique,
    child boolean not null default false, secret text unique not null,
    username_key text unique, password_hash text)`);
  await db.query(`ALTER TABLE qt_people
    ADD COLUMN IF NOT EXISTS username_key text unique,
    ADD COLUMN IF NOT EXISTS password_hash text,
    ADD COLUMN IF NOT EXISTS consent_at timestamptz`);
  // Na listi su samo stvarni ljudi. Izmišljeni čitači iz ranije verzije brišu
  // se zajedno sa svojim unosima, a s njima i sve što im je služilo.
  await db.query(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'qt_people' AND column_name = 'simulated') THEN
      DELETE FROM qt_entries WHERE person IN (SELECT id FROM qt_people WHERE simulated);
      DELETE FROM qt_people WHERE simulated;
      ALTER TABLE qt_people DROP COLUMN simulated;
    END IF;
  END $$`);
  await db.query(`DROP TABLE IF EXISTS qt_settings`);
  await db.query(`ALTER TABLE qt_people
    ALTER COLUMN name DROP NOT NULL,
    ALTER COLUMN name_key DROP NOT NULL,
    ALTER COLUMN child SET DEFAULT false`);
  await db.query(`CREATE TABLE IF NOT EXISTS qt_sessions(
    id serial primary key, person integer not null references qt_people on delete cascade,
    token_hash text unique not null, created_at timestamptz not null default now())`);
  await db.query(`CREATE TABLE IF NOT EXISTS qt_entries(
    id serial primary key, person integer not null references qt_people,
    date date not null, pages integer not null check(pages between 1 and 604))`);
  await db.query(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'qt_entries' AND column_name = 'day') THEN
      ALTER TABLE qt_entries ADD COLUMN IF NOT EXISTS date date;
      UPDATE qt_entries SET date = DATE '${ARCHIVE.from}' + day WHERE date IS NULL;
      ALTER TABLE qt_entries ALTER COLUMN date SET NOT NULL;
      ALTER TABLE qt_entries ALTER COLUMN day DROP NOT NULL;
      ALTER TABLE qt_entries DROP CONSTRAINT IF EXISTS qt_entries_day_check;
    END IF;
  END $$`);
  await db.query(`CREATE INDEX IF NOT EXISTS qt_entries_person_date_idx
    ON qt_entries(person, date)`);
  await db.query(`CREATE INDEX IF NOT EXISTS qt_entries_date_idx
    ON qt_entries(date, person)`);
  await db.query(`CREATE INDEX IF NOT EXISTS qt_sessions_person_idx
    ON qt_sessions(person)`);
}

export async function createApp(
  db,
  now = () => new Date(),
  { cacheMs = 5000, google = null } = {},
) {
  await migrate(db);

  // Rang-lista je ista za sve, pa se kratko pamti i obnavlja nakon svakog unosa.
  const cache = new Map();
  let version = 0;
  function cached(key, build) {
    const hit = cache.get(key);
    if (hit && hit.version === version && Date.now() - hit.at < cacheMs)
      return hit.value;
    if (cache.size > 200) cache.clear();
    const value = build();
    cache.set(key, { version, at: Date.now(), value });
    value.catch(() => cache.delete(key));
    return value;
  }

  // Zbir po osobi i danu. Dnevnu pobjedu nosi najveći zbir završenog dana.
  const board = (range, today) =>
    cached(`board ${range.from} ${range.to} ${today}`, async () => {
      const span = [range.from, range.to];
      const people = await db.query(
        `WITH d AS (
           SELECT person, date, sum(pages)::int AS pages FROM qt_entries
           WHERE date BETWEEN $1::date AND $2::date GROUP BY person, date
         ), r AS (
           SELECT d.*, max(pages) OVER (PARTITION BY date) AS top FROM d
         )
         SELECT person, sum(pages)::int AS total,
           coalesce(sum(pages) FILTER (WHERE date = $3::date), 0)::int AS today,
           count(*) FILTER (WHERE pages = top AND date < $3::date)::int AS wins,
           max(pages)::int AS best,
           (array_agg(to_char(date, 'YYYY-MM-DD') ORDER BY pages DESC, date))[1] AS best_date
         FROM r GROUP BY person ORDER BY total DESC, person`,
        [...span, today],
      );
      const days = await db.query(
        `SELECT to_char(date, 'YYYY-MM-DD') AS date, max(pages)::int AS top FROM (
           SELECT date, sum(pages) AS pages FROM qt_entries
           WHERE date BETWEEN $1::date AND $2::date GROUP BY person, date
         ) d GROUP BY date`,
        span,
      );
      const list = people.rows;
      let rank = 0;
      return {
        list,
        place: new Map(list.map((row, i) => [row.person, i])),
        ranks: list.map(
          (row, i) => (rank = i && row.total === list[i - 1].total ? rank : i + 1),
        ),
        tops: new Map(days.rows.map((day) => [day.date, day.top])),
      };
    });

  // Pobjedu nosi najveći zbir završenog mjeseca ili godine. Izjednačeni je dijele.
  async function winners(format, before) {
    const { rows } = await db.query(
      `WITH m AS (
         SELECT person, to_char(date, '${format}') AS span, sum(pages)::int AS pages
         FROM qt_entries WHERE date >= $1::date AND date < $2::date
         GROUP BY 1, 2
       ), r AS (
         SELECT m.*, max(pages) OVER (PARTITION BY span) AS top FROM m
       )
       SELECT span, person, pages FROM r WHERE pages = top
       ORDER BY span DESC, person`,
      [START, before],
    );
    const list = [];
    const wins = new Map();
    for (const row of rows) {
      if (list.at(-1)?.span !== row.span)
        list.push({ span: row.span, pages: row.pages, persons: [] });
      list.at(-1).persons.push(row.person);
      wins.set(row.person, (wins.get(row.person) ?? 0) + 1);
    }
    return { list, wins };
  }
  const champions = (time) =>
    cached(`champions ${time.month}`, async () => {
      const [monthly, yearly] = await Promise.all([
        winners("YYYY-MM", time.month + "-01"),
        winners("YYYY", time.month.slice(0, 4) + "-01-01"),
      ]);
      return { ...monthly, years: yearly.list };
    });

  const app = express();
  if (process.env.RAILWAY_PUBLIC_DOMAIN) app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    );
    res.set("Cache-Control", "no-store");
    next();
  });
  // Stranica nosi naslov, opis i sliku za pregled linka u porukama. Link s
  // ?lang=de daje njemački pregled.
  const page = await readFile(new URL("./public/index.html", import.meta.url), "utf8");
  const escape = (text) =>
    text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  // Impressum i izjava o privatnosti: gotove stranice, njemački ako jezik nije zadan.
  app.get(["/impressum", "/datenschutz", "/privatnost"], (req, res) => {
    const kind = req.path.startsWith("/impressum") ? "imprint" : "privacy";
    res
      .set("Cache-Control", "no-cache")
      .type("html")
      .send(legalPage(kind, req.query.lang === "bs" ? "bs" : "de"));
  });
  // Opis aplikacije za početni ekran telefona, na jeziku stranice.
  app.get("/manifest.webmanifest", (req, res) => {
    const lang = Object.hasOwn(texts, String(req.query.lang)) ? req.query.lang : "bs";
    res
      .set("Cache-Control", "no-cache")
      .type("application/manifest+json")
      .send(
        JSON.stringify({
          id: "/",
          name: texts[lang].title,
          short_name: texts[lang].brand,
          description: texts[lang].ogDescription,
          lang,
          start_url: "/?lang=" + lang,
          scope: "/",
          display: "standalone",
          background_color: "#faf8f1",
          theme_color: "#163f39",
          icons: [
            { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
            {
              src: "/icons/icon-maskable-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        }),
      );
  });
  app.get(["/", "/index.html"], (req, res) => {
    const asked = typeof req.query.lang === "string" && Object.hasOwn(texts, req.query.lang);
    const lang = asked ? req.query.lang : "bs";
    const host = req.get("host") ?? "";
    const values = {
      lang,
      title: texts[lang].title,
      brand: texts[lang].brand,
      google: google?.clientId ?? "",
      description: asked
        ? texts[lang].ogDescription
        : texts.bs.ogDescription + " " + texts.de.ogDescription,
      origin: /^[a-z0-9.:-]+$/i.test(host) ? req.protocol + "://" + host : "",
      ramadan: RAMADAN,
      eid: EID,
    };
    res
      .set("Cache-Control", "no-cache")
      .type("html")
      .send(page.replace(/\{\{(\w+)\}\}/g, (_, key) => escape(values[key] ?? "")));
  });
  app.use(
    express.static(new URL("./public/", import.meta.url).pathname, {
      setHeaders: (res, path) =>
        res.set(
          "Cache-Control",
          path.endsWith(".woff2") ? "public, max-age=31536000, immutable" : "no-cache",
        ),
    }),
    express.json({ limit: "4kb" }),
  );
  app.get("/health", async (req, res) => {
    await db.query("SELECT 1");
    res.json({ ok: true });
  });

  const limit = { windowMs: 60000, limit: 60, message: { error: "too_many" } };
  // Broje se samo neuspjeli pokušaji, pa grupa na istoj mreži ne smeta jedna drugoj.
  const loginLimit = {
    windowMs: 15 * 60 * 1000,
    limit: 15,
    skipSuccessfulRequests: true,
    message: { error: "too_many_logins" },
  };

  app.post("/api/join", rateLimit(limit), async (req, res) => {
    const { email, password, error } = credentials(req.body);
    if (error) return res.status(400).json({ error });
    // Nalog pokazuje da neko uči Kur'an, pa se otvara samo uz izričit pristanak.
    if (req.body.consent !== true)
      return res.status(400).json({ error: "consent_required" });
    const token = newToken();
    await db.query(
      `WITH joined AS (
         INSERT INTO qt_people(secret,username_key,password_hash,consent_at)
         VALUES($1,$2,$3,now()) RETURNING id
       )
       INSERT INTO qt_sessions(person,token_hash) SELECT id,$4 FROM joined`,
      [hash(newToken()), email, await hashPassword(password), hash(token)],
    );
    // Novi učesnik se odmah vidi u broju učesnika.
    version++;
    res.json({ token });
  });
  app.post("/api/login", rateLimit(loginLimit), async (req, res) => {
    // Raniji nalozi imaju korisničko ime bez znaka @, pa se ovdje ne provjerava oblik.
    const email =
      typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const { rows } = await db.query(
      "SELECT id,password_hash FROM qt_people WHERE username_key=$1",
      [email && email.length <= 254 ? email : null],
    );
    const person = rows[0];
    if (!(await verifyPassword(password.slice(0, 128), person?.password_hash)))
      return res.status(401).json({ error: "login_failed" });
    const token = newToken();
    await db.query("INSERT INTO qt_sessions(person,token_hash) VALUES($1,$2)", [
      person.id,
      hash(token),
    ]);
    res.json({ token });
  });
  // Prijava preko Googlea: Google potvrđuje email, pa lozinka ne treba. Ko već
  // ima nalog s tim emailom, ulazi u njega; novi nalog nastaje tek uz pristanak.
  app.post("/api/google", rateLimit(loginLimit), async (req, res) => {
    if (!google) return res.status(404).json({ error: "bad_request" });
    let proof;
    try {
      proof = await google.verify(req.body?.credential, req.body?.nonce);
    } catch (error) {
      if (error.unavailable) return res.status(503).json({ error: "unavailable" });
      return res.status(401).json({ error: "google_failed" });
    }
    const token = newToken();
    const { rows } = await db.query("SELECT id FROM qt_people WHERE username_key=$1", [
      proof.email,
    ]);
    // Nije greška, pa se ne broji u neuspjele pokušaje: stranica pita za pristanak.
    if (!rows.length && req.body.consent !== true) return res.json({ consent: "required" });
    // Jedna Googleova potvrda otvara najviše jednu prijavu.
    if (!proof.spend()) return res.status(401).json({ error: "google_failed" });
    if (rows.length)
      await db.query("INSERT INTO qt_sessions(person,token_hash) VALUES($1,$2)", [
        rows[0].id,
        hash(token),
      ]);
    else {
      await db.query(
        `WITH joined AS (
           INSERT INTO qt_people(secret,username_key,consent_at) VALUES($1,$2,now())
           ON CONFLICT (username_key) DO UPDATE SET username_key=excluded.username_key
           RETURNING id
         )
         INSERT INTO qt_sessions(person,token_hash) SELECT id,$3 FROM joined`,
        [hash(newToken()), proof.email, hash(token)],
      );
      version++;
    }
    res.json({ token });
  });
  app.use("/api", async (req, res, next) => {
    const auth = req.get("Authorization");
    if (!auth) return next();
    if (!auth.startsWith("Bearer "))
      return res.status(401).json({ error: "session_invalid" });
    req.tokenHash = hash(auth.slice(7));
    const { rows } = await db.query(
      `SELECT id,name,child,username_key,password_hash,consent_at FROM qt_people
       WHERE id=(SELECT person FROM qt_sessions WHERE token_hash=$1) OR secret=$1`,
      [req.tokenHash],
    );
    const row = rows[0];
    if (!row) return res.status(401).json({ error: "session_invalid" });
    req.person = {
      id: row.id,
      name: row.name,
      child: row.child,
      hasLogin: Boolean(row.password_hash),
      login: row.username_key || null,
      consent: Boolean(row.consent_at),
    };
    next();
  });
  // Stari profil vezan samo za preglednik ovdje dobija email i lozinku.
  app.post("/api/credentials", rateLimit(loginLimit), async (req, res) => {
    if (!req.person) return res.status(401).json({ error: "login_required" });
    // Nalog s emailom (i onaj otvoren preko Googlea) svoj email ne mijenja ovdje.
    if (req.person.hasLogin || req.person.login)
      return res.status(409).json({ error: "already_set" });
    const { email, password, error } = credentials(req.body);
    if (error) return res.status(400).json({ error });
    const { rows } = await db.query(
      `UPDATE qt_people SET username_key=$1,password_hash=$2
       WHERE id=$3 AND password_hash IS NULL AND username_key IS NULL RETURNING id`,
      [email, await hashPassword(password), req.person.id],
    );
    if (!rows.length) return res.status(409).json({ error: "already_set" });
    res.json({ ok: true });
  });
  // Raniji nalozi pristanak daju ovdje, jednom.
  app.post("/api/consent", rateLimit(limit), async (req, res) => {
    if (!req.person) return res.status(401).json({ error: "login_required" });
    await db.query(
      "UPDATE qt_people SET consent_at=coalesce(consent_at,now()) WHERE id=$1",
      [req.person.id],
    );
    res.json({ ok: true });
  });
  // Brisanje naloga povlači pristanak: nestaju nalog, prijave i svi upisi.
  app.delete("/api/account", rateLimit(loginLimit), async (req, res) => {
    if (!req.person) return res.status(401).json({ error: "login_required" });
    if (req.person.hasLogin) {
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      const { rows } = await db.query("SELECT password_hash FROM qt_people WHERE id=$1", [
        req.person.id,
      ]);
      // Nije 401: prijava i dalje vrijedi, pogrešna je samo lozinka.
      if (!(await verifyPassword(password.slice(0, 128), rows[0]?.password_hash)))
        return res.status(403).json({ error: "password_wrong" });
    }
    await db.query(
      `WITH gone AS (DELETE FROM qt_entries WHERE person=$1)
       DELETE FROM qt_people WHERE id=$1`,
      [req.person.id],
    );
    version++;
    res.json({ ok: true });
  });
  app.post("/api/logout", rateLimit(limit), async (req, res) => {
    if (req.person)
      await db.query("DELETE FROM qt_sessions WHERE token_hash=$1 AND person=$2", [
        req.tokenHash,
        req.person.id,
      ]);
    res.json({ ok: true });
  });

  // Odgovor ne sadrži ime, email ni oznaku drugih učesnika: samo brojeve.
  app.get("/api/state", async (req, res) => {
    const time = clock(now());
    const me = req.person;
    const own = me
      ? (
          await db.query(
            `SELECT
               (SELECT max(id) FROM qt_entries WHERE person=$1 AND date=$2::date) AS last,
               (SELECT coalesce(sum(pages),0)::int FROM qt_entries
                 WHERE person=$1 AND date >= $3::date) AS total,
               EXISTS(SELECT 1 FROM qt_entries WHERE person=$1 AND date <= $4::date) AS archived`,
            [me.id, time.today, START, ARCHIVE.to],
          )
        ).rows[0]
      : null;
    const current = period(time.month, time);
    let shown = period(String(req.query.period ?? ""), time) ?? current;
    // Arhivu vide samo oni koji su u njoj učestvovali.
    if (shown.kind === "archive" && !own?.archived) shown = current;
    const [table, live, monthly, registered] = await Promise.all([
      board(shown, time.today),
      board(current, time.today),
      champions(time),
      cached("people", async () =>
        (await db.query("SELECT count(*)::int AS n FROM qt_people")).rows[0].n),
    ]);
    // Učesnik je svako ko se registrovao, i prije prvog upisa. U završenom
    // mjesecu i u arhivi broje se oni koji su tada upisivali.
    const people = shown.closed ? table.list.length : registered;

    const rows = table.list.map((row) => [
      row.total,
      row.today,
      row.wins,
      monthly.wins.get(row.person) ?? 0,
    ]);
    let mine = me ? (table.place.get(me.id) ?? -1) : -1;
    if (me && mine < 0) mine = rows.push([0, 0, 0, monthly.wins.get(me.id) ?? 0]) - 1;

    const best = table.list.reduce((max, row) => Math.max(max, row.best), 0);
    const holders = table.list.filter((row) => row.best === best);
    const record = best
      ? {
          pages: best,
          date: holders[0].best_date,
          holders: holders.length,
          mine: holders.some((row) => row.person === me?.id),
        }
      : null;

    // Vodstvo u prikazu: ko vodi ili je pobijedio.
    const leaders = table.list.filter((row) => row.total === table.list[0].total);
    const lead = leaders.length
      ? {
          pages: leaders[0].total,
          holders: leaders.length,
          mine: leaders.some((row) => row.person === me?.id),
        }
      : null;
    const title = (entry) => ({
      pages: entry.pages,
      winners: entry.persons.length,
      mine: entry.persons.includes(me?.id),
    });

    let profile = null;
    if (me) {
      const byMonth = shown.kind === "all";
      const { rows: read } = await db.query(
        `SELECT to_char(date, '${byMonth ? "YYYY-MM" : "YYYY-MM-DD"}') AS key,
           sum(pages)::int AS pages FROM qt_entries
         WHERE person=$1 AND date BETWEEN $2::date AND $3::date GROUP BY 1`,
        [me.id, shown.from, shown.to],
      );
      // Svi dani od početka: niz zaredom i put do ramazana.
      const { rows: since } = await db.query(
        `SELECT to_char(date, 'YYYY-MM-DD') AS key, sum(pages)::int AS pages FROM qt_entries
         WHERE person=$1 AND date >= $2::date GROUP BY 1`,
        [me.id, START],
      );
      const byDay = new Map(since.map((day) => [day.key, day.pages]));
      // Niz traje i ako današnji unos još nije upisan.
      let streak = 0;
      let day = byDay.has(time.today) ? time.today : addDays(time.today, -1);
      for (; byDay.has(day); day = addDays(day, -1)) streak++;
      const place = live.place.get(me.id);
      const row = live.list[place];
      // Najbliži veći zbir: koliko treba do sljedećeg mjesta u mjesecu.
      let above = null;
      const from = row ? place : live.list.length;
      for (let i = from - 1; i >= 0 && above === null; i--)
        if (live.list[i].total > (row?.total ?? 0)) above = live.list[i].total;
      profile = {
        login: me.login,
        name: me.name,
        child: me.child,
        hasLogin: me.hasLogin,
        consent: me.consent,
        last: own.last,
        total: own.total,
        today: row?.today ?? 0,
        month: row?.total ?? 0,
        wins: row?.wins ?? 0,
        months: monthly.wins.get(me.id) ?? 0,
        streak,
        prep: Object.fromEntries(
          since.filter((day) => day.key < RAMADAN).map((day) => [day.key, day.pages]),
        ),
        rank: row ? live.ranks[place] : null,
        of: registered,
        above,
        todayTop: live.tops.get(time.today) ?? 0,
        days: Object.fromEntries(read.map((day) => [day.key, day.pages])),
        won: byMonth
          ? monthly.list
              .filter((month) => month.persons.includes(me.id))
              .map((month) => month.span)
          : read
              .filter((day) => day.key < time.today && day.pages === table.tops.get(day.key))
              .map((day) => day.key),
      };
    }

    res.json({
      ...time,
      months: own?.archived ? [ARCHIVE.id, ...months(time)] : months(time),
      prep: { from: START, ramadan: RAMADAN, eid: EID },
      period: shown,
      people,
      rows,
      mine,
      record,
      lead,
      champions: monthly.list.map((month) => ({ month: month.span, ...title(month) })),
      years: monthly.years.map((year) => ({ year: year.span, ...title(year) })),
      me: profile,
    });
  });

  app.use(
    "/api/entries",
    (req, res, next) => {
      if (!req.person) return res.status(401).json({ error: "login_required" });
      const time = clock(now());
      if (time.phase !== "active") return res.status(403).json({ error: "not_open" });
      req.today = time.today;
      next();
    },
    rateLimit({
      ...limit,
      limit: 20,
      keyGenerator: (req) => String(req.person.id),
    }),
  );
  app.post("/api/entries", async (req, res) => {
    // Bez pristanka nema novih upisa; raniji nalozi ga daju pri prvom otvaranju.
    if (!req.person.consent) return res.status(403).json({ error: "consent_required" });
    const pages = req.body?.pages;
    if (!Number.isInteger(pages) || pages < 1)
      return res.status(400).json({ error: "pages_invalid" });
    // Tiha gornja granica po danu, protiv greške u kucanju. Stranica je ne spominje.
    if (pages > PAGES) return res.status(400).json({ error: "day_limit" });
    const { rows } = await db.query(
      `INSERT INTO qt_entries(person,date,pages)
       SELECT $1::int, $2::date, $3::int
       WHERE $3::int + (SELECT coalesce(sum(pages),0) FROM qt_entries
         WHERE person=$1::int AND date=$2::date) <= $4::int
       RETURNING id`,
      [req.person.id, req.today, pages, PAGES],
    );
    version++;
    if (!rows.length) return res.status(400).json({ error: "day_limit" });
    res.json({ ok: true });
  });
  app.delete("/api/entries", async (req, res) => {
    const id = req.body?.id;
    if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647)
      return res.status(400).json({ error: "bad_request" });
    const result = await db.query(
      `DELETE FROM qt_entries WHERE id=$1 AND id=(
         SELECT max(id) FROM qt_entries WHERE person=$2 AND date=$3::date
       ) RETURNING id`,
      [id, req.person.id, req.today],
    );
    version++;
    if (!result.rows.length) return res.status(409).json({ error: "entry_changed" });
    res.json({ ok: true });
  });
  app.use((err, req, res, next) => {
    if (err.code === "23505" && err.constraint === "qt_people_username_key_key")
      return res.status(409).json({ error: "email_taken" });
    if (!err.status) console.error(err.code);
    res
      .status(err.status || 503)
      .json({ error: err.status ? "bad_request" : "unavailable" });
  });
  return app;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) throw Error("DATABASE_URL required");
  const db = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });
  db.on("error", (err) => console.error("Postgres pool", err.code));
  const clientId = process.env.GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID;
  const app = await createApp(db, undefined, {
    google: clientId ? googleSignIn({ clientId }) : null,
  });
  app.listen(process.env.PORT || 3000, "0.0.0.0");
}
