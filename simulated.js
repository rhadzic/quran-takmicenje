// Simulirani čitači: redovi na listi koji upisuju stranice u nasumično vrijeme,
// da se u maloj grupi ne može prepoznati ko je ko. Ne mogu se prijaviti i ne
// osvajaju titulu mjeseca ni godine.
import { createHmac, randomBytes } from "node:crypto";

// Nasumični brojevi iz tajnog sjemena. Isti dan uvijek daje isti plan, pa
// ponovno pokretanje servera ništa ne upisuje dvaput.
function dice(seed, label) {
  let block = Buffer.alloc(0);
  let n = 0;
  return () => {
    if (block.length < 4)
      block = createHmac("sha256", seed).update(label + ":" + n++).digest();
    const value = block.readUInt32BE(0) / 2 ** 32;
    block = block.subarray(4);
    return value;
  };
}

// Dijelovi dana u minutama: poslije sabaha, prijepodne, poslijepodne, veče.
const SLOTS = [
  [310, 460],
  [480, 750],
  [780, 1050],
  [1080, 1400],
];

function habit(seed, index) {
  const roll = dice(seed, "habit:" + index);
  // Zlatni rez raspoređuje navike ravnomjerno, koliko god čitača bilo.
  const spread = (roll() + index * 0.6180339887) % 1;
  return {
    pages: 4 + spread * 17, // obično 4–21 stranica na dan
    often: 0.6 + roll() * 0.35, // čita 60–95 % dana
    early: roll(), // 0 = najčešće uveče, 1 = najčešće rano
  };
}

// Unosi jednog čitača za jedan dan, po redu: [{ minute, pages }].
// Dnevni zbir je od 2 do 27 stranica, u jednom do četiri unosa.
export function plan(seed, index, date) {
  const { pages, often, early } = habit(seed, index);
  const roll = dice(seed, `day:${index}:${date}`);
  if (roll() > often) return [];
  const total = Math.max(1, Math.round(pages * (0.55 + roll() * 0.75)));
  const many = roll();
  const count = Math.min(total, many < 0.45 ? 1 : many < 0.8 ? 2 : many < 0.95 ? 3 : 4);
  const weights = Array.from({ length: count }, () => 0.3 + roll());
  const sum = weights.reduce((a, b) => a + b, 0);
  const parts = weights.map((w) => 1 + Math.floor(((total - count) * w) / sum));
  parts[0] += total - parts.reduce((a, b) => a + b, 0);
  const chance = [0.1 + 0.3 * early, 0.15 + 0.05 * early, 0.2 - 0.05 * early, 1];
  const minutes = parts.map(() => {
    let pick = roll();
    const [from, to] = SLOTS[chance.findIndex((c) => (pick -= c) < 0)];
    return from + Math.floor(roll() * (to - from));
  });
  minutes.sort((a, b) => a - b);
  return parts.map((n, i) => ({ minute: minutes[i], pages: n }));
}

// Upisuje sve što je po planu do ove minute dospjelo, a još nije u bazi.
// Vraća broj novih unosa.
export async function simulate(db, time, minute, count) {
  if (!(count > 0) || time.phase !== "active") return 0;
  await db.query(
    "INSERT INTO qt_settings(key,value) VALUES('seed',$1) ON CONFLICT(key) DO NOTHING",
    [randomBytes(32).toString("hex")],
  );
  const seed = (await db.query("SELECT value FROM qt_settings WHERE key='seed'")).rows[0]
    .value;
  const readers = () => db.query("SELECT id FROM qt_people WHERE simulated ORDER BY id");
  let { rows: people } = await readers();
  for (let n = people.length; n < count; n++)
    await db.query("INSERT INTO qt_people(secret,simulated) VALUES($1,true)", [
      randomBytes(32).toString("hex"),
    ]);
  if (people.length < count) ({ rows: people } = await readers());
  const { rows } = await db.query(
    `SELECT person, count(*)::int AS n FROM qt_entries
     WHERE date=$1::date AND person IN (SELECT id FROM qt_people WHERE simulated)
     GROUP BY person`,
    [time.today],
  );
  const done = new Map(rows.map((row) => [row.person, row.n]));
  const fresh = [];
  people.slice(0, count).forEach(({ id }, index) => {
    const due = plan(seed, index, time.today).filter((entry) => entry.minute <= minute);
    for (const entry of due.slice(done.get(id) ?? 0)) fresh.push(id, entry.pages);
  });
  if (fresh.length)
    await db.query(
      `INSERT INTO qt_entries(person,date,pages) VALUES ${fresh
        .map((_, i) => (i % 2 ? "" : `($${i + 2}::int,$1::date,$${i + 3}::int)`))
        .filter(Boolean)
        .join(",")}`,
      [time.today, ...fresh],
    );
  return fresh.length / 2;
}
