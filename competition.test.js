import test from "node:test";
import assert from "node:assert/strict";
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
test("HTTP with embedded Postgres", async (t) => {
  let date = new Date("2026-12-14T20:00Z");
  const db = new PGlite();
  const app = await createApp(db, () => date);
  const server = app.listen(0);
  t.after(async () => {
    server.close();
    await db.close();
  });
  let token;
  async function request(path, method = "GET", body, status = 200) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    const r = await fetch("http://127.0.0.1:" + server.address().port + path, {
      method,
      headers,
      body: JSON.stringify(body),
    });
    assert.equal(r.status, status);
    return r.json();
  }
  await request("/health");
  const join = (name, status) =>
    request("/api/join", "POST", { name, child: true }, status);
  const entry = (pages, status) =>
    request("/api/entries", "POST", { pages }, status);
  const state = () => request("/api/state");
  const a = await join("Šejla");
  await join(" šEJLA ", 409);
  const b = await join("B");
  token = a.token;
  await entry(5, 403);
  date = new Date("2026-12-15T12:00Z");
  for (const n of [0, 605, 2.1, "5"]) await entry(n, 400);
  await entry(5);
  await entry(3);
  assert.equal((await state()).players[0].today, 8);
  const id = (await state()).last;
  token = b.token;
  await request("/api/entries", "DELETE", { id }, 409);
  token = a.token;
  await request("/api/entries", "DELETE", { id });
  assert.equal((await state()).players[0].today, 5);
  const previous = (await state()).last;
  date = new Date("2026-12-15T23:00Z");
  await request("/api/entries", "DELETE", { id: previous }, 409);
  assert.equal((await state()).players[0].wins, 1);
  date = new Date("2026-12-29T23:00Z");
  await entry(1, 403);
});
