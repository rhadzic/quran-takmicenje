// Kalendar takmičenja. Dan i mjesec računaju se po vremenu u Beču.
const vienna = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Vienna" });
const viennaTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Vienna",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const pad = (n) => String(n).padStart(2, "0");

export const PAGES = 604;
export const START = "2027-01-01";
const START_MS = Date.parse(START + "T00:00:00+01:00");
// Prvo takmičenje (15.–29.12.2026.) ostaje u bazi kao arhiva.
export const ARCHIVE = { id: "2026-12", kind: "archive", from: "2026-12-15", to: "2026-12-29" };

// Ramazan 1448.: prvi dan posta i prvi dan Bajrama po takvimu.
export const RAMADAN = "2027-02-08";
export const EID = "2027-03-09";

export function addDays(date, n) {
  return new Date(Date.parse(date + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
}

export function lastDay(month) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
}

export function clock(now) {
  const today = vienna.format(now);
  const phase = today < START ? "before" : "active";
  const month = (phase === "before" ? START : today).slice(0, 7);
  return { now: +now, today, month, phase, start: START_MS };
}

// Minuta dana po vremenu u Beču, od 0 do 1439.
export function minuteOfDay(now) {
  const [hour, minute] = viennaTime.format(now).split(":").map(Number);
  return hour * 60 + minute;
}

// Svi mjeseci novog takmičenja, od prvog do tekućeg.
export function months(time) {
  const list = [];
  let [year, number] = START.split("-").map(Number);
  const [lastYear, lastNumber] = time.month.split("-").map(Number);
  while (year < lastYear || (year === lastYear && number <= lastNumber)) {
    list.push(year + "-" + pad(number));
    if (++number > 12) {
      number = 1;
      year++;
    }
  }
  return list;
}

// Raspon datuma za prikaz: jedan mjesec, sve od početka ili arhiva.
export function period(id, time) {
  if (id === "all") {
    const to = time.phase === "before" ? START : time.today;
    return { id, kind: "all", from: START, to, closed: false };
  }
  if (id === ARCHIVE.id) return { ...ARCHIVE, closed: true };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(id)) return null;
  if (id < START.slice(0, 7) || id > time.month) return null;
  return {
    id,
    kind: "month",
    from: id + "-01",
    to: id + "-" + pad(lastDay(id)),
    closed: id < time.month,
  };
}
