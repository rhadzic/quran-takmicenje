const vienna = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Vienna" });
export const dates = Array.from(
  { length: 15 },
  (_, i) => "2026-12-" + (15 + i),
);
export function clock(now) {
  let date = vienna.format(now);
  if (process.env.TEST_MODE === "1" && date < dates[0]) date = dates[0];
  const day = dates.indexOf(date);
  const phase = date < dates[0] ? "before" : day < 0 ? "after" : "active";
  return {
    day,
    phase,
    now: +now,
    start: Date.parse("2026-12-15T00:00:00+01:00"),
  };
}
export function leaders(items, score) {
  const best = items.reduce((max, item) => Math.max(max, score(item)), 0);
  return best ? items.filter((item) => score(item) === best) : [];
}
export function standings(rows, time) {
  const people = new Map();
  for (const { id, name, day, pages } of rows) {
    if (!people.has(id))
      people.set(id, {
        id,
        name,
        daily: Array(15).fill(0),
        total: 0,
        wins: 0,
        today: 0,
      });
    const p = people.get(id);
    if (day === null) continue;
    p.daily[day] += Number(pages);
    p.total += Number(pages);
    if (day === time.day) p.today += Number(pages);
  }
  const players = [...people.values()].sort(
    (a, b) => b.total - a.total || a.id - b.id,
  );
  const records = [];
  for (let i = 0; i < 15; i++) {
    for (const p of leaders(players, (p) => p.daily[i])) {
      records.push({ name: p.name, day: i, pages: p.daily[i] });
      if (time.phase === "after" || i < time.day) p.wins++;
    }
  }
  return {
    players,
    records: leaders(records, (r) => r.pages),
    today: leaders(players, (p) => p.today).map((p) => p.name),
    titles: ["wins", "total"].map((key) =>
      leaders(players, (p) => p[key]).map((p) => ({
        name: p.name,
        value: p[key],
      })),
    ),
  };
}
