import express from "express";
import { rateLimit } from "express-rate-limit";
import pg from "pg";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { clock, standings } from "./competition.js";
import { pathToFileURL } from "node:url";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("hex");
const derive = promisify(scrypt);

function credentials(body) {
  const username =
    typeof body?.username === "string" ? body.username.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  let error;
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username))
    error =
      "Korisničko ime mora imati 3–32 znaka. Počni slovom ili brojem i koristi samo a–z, 0–9, tačku, crticu ili donju crtu.";
  else if (password.length < 8 || password.length > 128)
    error = "Lozinka mora imati od 8 do 128 znakova.";
  else if (password.trim().toLowerCase() === username)
    error = "Lozinka ne smije biti ista kao korisničko ime.";
  return { username, password, error };
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 64);
  return `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const parts = /^scrypt:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(stored);
  // I za nepoznato korisničko ime uradi isti scrypt i poređenje.
  const salt = parts ? Buffer.from(parts[1], "hex") : Buffer.alloc(16);
  const expected = parts ? Buffer.from(parts[2], "hex") : Buffer.alloc(64);
  const key = await derive(password, salt, expected.length);
  return timingSafeEqual(key, expected) && !!parts;
}

export async function createApp(db, now = () => new Date()) {
  await db.query(`CREATE TABLE IF NOT EXISTS qt_people(
 id serial primary key,name text not null,name_key text unique not null,
 child boolean not null,secret text unique not null)`);
  await db.query(`ALTER TABLE qt_people
    ADD COLUMN IF NOT EXISTS username_key text unique,
    ADD COLUMN IF NOT EXISTS password_hash text`);
  await db.query(`CREATE TABLE IF NOT EXISTS qt_sessions(
    id serial primary key, person integer not null references qt_people on delete cascade,
    token_hash text unique not null, created_at timestamptz not null default now())`);
  await db.query(`CREATE TABLE IF NOT EXISTS qt_entries(
 id serial primary key,person integer not null references qt_people,
 day integer not null check(day between 0 and 14),
 pages integer not null check(pages between 1 and 604))`);
  await db.query(`CREATE INDEX IF NOT EXISTS qt_entries_person_day_idx
    ON qt_entries(person, day)`);
  await db.query(`CREATE INDEX IF NOT EXISTS qt_sessions_person_idx
    ON qt_sessions(person)`);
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
  app.use(
    express.static(new URL("./public/", import.meta.url).pathname, {
      setHeaders: (res) => res.set("Cache-Control", "no-cache"),
    }),
    express.json({ limit: "4kb" }),
  );
  app.get("/health", async (req, res) => {
    await db.query("SELECT 1");
    res.json({ ok: true });
  });
  const limit = {
    windowMs: 60000,
    limit: 60,
    message: { error: "Previše zahtjeva. Pokušaj za minutu." },
  };
  const loginLimit = {
    windowMs: 15 * 60 * 1000,
    limit: 15,
    message: { error: "Previše pokušaja. Pokušaj ponovo za 15 minuta." },
  };
  app.post("/api/join", rateLimit(limit), async (req, res) => {
    if (clock(now()).phase === "after")
      return res.status(403).json({ error: "Takmičenje je završeno." });
    const { name, child } = req.body ?? {};
    const clean =
      typeof name === "string"
        ? name.normalize().trim().replace(/\s+/gu, " ")
        : "";
    if (
      !/^\p{L}[\p{L}\p{M} .’'0-9-]{0,39}$/u.test(clean) ||
      typeof child !== "boolean"
    )
      return res
        .status(400)
        .json({
          error:
            "Unesi ime koje počinje slovom (do 40 znakova) i odaberi uzrast.",
        });
    const { username, password, error } = credentials(req.body);
    if (error) return res.status(400).json({ error });
    const token = newToken();
    await db.query(
      `WITH joined AS (
        INSERT INTO qt_people(name,name_key,child,secret,username_key,password_hash)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id
      )
      INSERT INTO qt_sessions(person,token_hash) SELECT id,$7 FROM joined`,
      [
        clean,
        clean.toLowerCase(),
        child,
        hash(newToken()),
        username,
        await hashPassword(password),
        hash(token),
      ],
    );
    res.json({ token });
  });
  app.post("/api/login", rateLimit(loginLimit), async (req, res) => {
    const { username, password, error } = credentials(req.body);
    const { rows } = await db.query(
      "SELECT id,password_hash FROM qt_people WHERE username_key=$1",
      [error ? null : username],
    );
    const person = rows[0];
    if (!(await verifyPassword(password, person?.password_hash)))
      return res
        .status(401)
        .json({ error: "Pogrešno korisničko ime ili lozinka." });
    const token = newToken();
    await db.query("INSERT INTO qt_sessions(person,token_hash) VALUES($1,$2)", [
      person.id,
      hash(token),
    ]);
    res.json({ token });
  });
  app.use("/api", async (req, res, next) => {
    const auth = req.get("Authorization");
    if (!auth) return next();
    if (!auth.startsWith("Bearer "))
      return res.status(401).json({ error: "Prijava nije važeća." });
    req.tokenHash = hash(auth.slice(7));
    const { rows } = await db.query(
      `SELECT id,name,child,username_key,password_hash FROM qt_people
       WHERE id=(SELECT person FROM qt_sessions WHERE token_hash=$1) OR secret=$1`,
      [req.tokenHash],
    );
    const row = rows[0];
    if (!row) return res.status(401).json({ error: "Prijava nije važeća." });
    req.person = {
      id: row.id,
      name: row.name,
      child: row.child,
      hasLogin: Boolean(row.password_hash),
      username: row.username_key || null,
    };
    next();
  });
  app.post("/api/credentials", rateLimit(loginLimit), async (req, res) => {
    if (!req.person) return res.status(401).json({ error: "Prvo se pridruži." });
    const alreadySet = { error: "Prijava je već postavljena." };
    if (req.person.hasLogin) return res.status(409).json(alreadySet);
    const { username, password, error } = credentials(req.body);
    if (error) return res.status(400).json({ error });
    const { rows } = await db.query(
      `UPDATE qt_people SET username_key=$1,password_hash=$2
       WHERE id=$3 AND password_hash IS NULL RETURNING id`,
      [username, await hashPassword(password), req.person.id],
    );
    if (!rows.length) return res.status(409).json(alreadySet);
    res.json({ ok: true, hasLogin: true, username });
  });
  app.post("/api/logout", rateLimit(limit), async (req, res) => {
    if (req.person)
      await db.query("DELETE FROM qt_sessions WHERE token_hash=$1 AND person=$2", [
        req.tokenHash,
        req.person.id,
      ]);
    res.json({ ok: true });
  });
  app.get("/api/state", async (req, res) => {
    const time = clock(now());
    const { rows } = await db.query(
      `SELECT p.id,p.name,e.day,sum(e.pages)::int pages,
 case when p.id=$1 and e.day=$2 then max(e.id) end last
 FROM qt_people p LEFT JOIN qt_entries e ON e.person=p.id GROUP BY p.id,e.day`,
      [req.person?.id ?? null, time.day],
    );
    res.json({
      ...time,
      ...standings(rows, time),
      me: req.person,
      last: rows.find((r) => r.last)?.last,
    });
  });
  app.use(
    "/api/entries",
    (req, res, next) => {
      if (!req.person)
        return res.status(401).json({ error: "Prvo se pridruži." });
      req.day = clock(now()).day;
      if (req.day < 0)
        return res.status(403).json({ error: "Unos nije otvoren." });
      next();
    },
    rateLimit({
      ...limit,
      limit: 20,
      keyGenerator: (req) => String(req.person.id),
    }),
  );
  app.post("/api/entries", async (req, res) => {
    const pages = req.body?.pages;
    if (!Number.isInteger(pages) || pages < 1 || pages > 604)
      return res.status(400).json({ error: "Unesi cijeli broj od 1 do 604." });
    await db.query(
      "INSERT INTO qt_entries(person,day,pages) VALUES($1,$2,$3)",
      [req.person.id, req.day, pages],
    );
    res.json({ ok: true });
  });
  app.delete("/api/entries", async (req, res) => {
    const id = req.body?.id;
    if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647)
      return res.sendStatus(400);
    const result = await db.query(
      "DELETE FROM qt_entries WHERE id=$1 AND id=(SELECT max(id) FROM qt_entries WHERE person=$2 AND day=$3) RETURNING id",
      [id, req.person.id, req.day],
    );
    if (!result.rows.length)
      return res
        .status(409)
        .json({ error: "Unos se promijenio. Provjeri rezultate." });
    res.json({ ok: true });
  });
  app.use((err, req, res, next) => {
    if (err.code === "23505") {
      if (err.constraint === "qt_people_name_key_key")
        return res.status(409).json({
          error: "Ime je zauzeto. Dodaj inicijal prezimena.",
        });
      if (err.constraint === "qt_people_username_key_key")
        return res.status(409).json({ error: "Korisničko ime je zauzeto." });
    }
    if (!err.status) console.error(err.code);
    res
      .status(err.status || 503)
      .json({
        error: err.status
          ? "Neispravan zahtjev."
          : "Usluga trenutno nije dostupna.",
      });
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
  const app = await createApp(db);
  app.listen(process.env.PORT || 3000, "0.0.0.0");
}
