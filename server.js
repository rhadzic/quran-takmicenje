import express from "express";
import { rateLimit } from "express-rate-limit";
import pg from "pg";
import { randomBytes, createHash } from "node:crypto";
import { clock, standings } from "./competition.js";
import { pathToFileURL } from "node:url";

const hash = (s) => createHash("sha256").update(s).digest("hex");
export async function createApp(db, now = () => new Date()) {
  await db.query(`CREATE TABLE IF NOT EXISTS qt_people(
 id serial primary key,name text not null,name_key text unique not null,
 child boolean not null,secret text unique not null)`);
  await db.query(`CREATE TABLE IF NOT EXISTS qt_entries(
 id serial primary key,person integer not null references qt_people,
 day integer not null check(day between 0 and 14),
 pages integer not null check(pages between 1 and 604))`);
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
    express.static(new URL("./public/", import.meta.url).pathname),
    express.json({ limit: "2kb" }),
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
    const token = randomBytes(32).toString("hex");
    const result = await db.query(
      "INSERT INTO qt_people(name,name_key,child,secret) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id",
      [clean, clean.toLowerCase(), child, hash(token)],
    );
    if (!result.rows.length)
      return res
        .status(409)
        .json({ error: "Ime je zauzeto. Dodaj inicijal prezimena." });
    res.json({ token });
  });
  app.use("/api", async (req, res, next) => {
    const auth = req.get("Authorization");
    if (auth) {
      req.person = (
        await db.query("SELECT id,name,child FROM qt_people WHERE secret=$1", [
          hash(auth.slice(7)),
        ])
      ).rows[0];
      if (!req.person || !auth.startsWith("Bearer "))
        return res.status(401).json({ error: "Prijava nije važeća." });
    }
    next();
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
    connectionTimeoutMillis: 5000,
  });
  db.on("error", (err) => console.error("Postgres pool", err.code));
  const app = await createApp(db);
  app.listen(process.env.PORT || 3000, "0.0.0.0");
}
