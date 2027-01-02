import { texts } from "./i18n.js";

const $ = (id) => document.getElementById(id);
const node = (tag, text = "", cls = "") => {
  const n = document.createElement(tag);
  n.textContent = text;
  if (cls) n.className = cls;
  return n;
};
const SVG = "http://www.w3.org/2000/svg";
const PAGES = 604;
const JUZ = 30;
const TOP = 10;
const visible = () => document.visibilityState === "visible";
const stored = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

let lang, number;
let state,
  displayedToken,
  offset = 0,
  serial = 0,
  busy = false,
  period = "",
  sortKey = 0,
  expanded = false,
  lastError = "",
  refreshTimer,
  clockTimer,
  toastTimer,
  rotation = 0;

// ---------- Jezik ----------

function t(key, values) {
  let text = texts[lang][key];
  if (values)
    for (const [name, value] of Object.entries(values))
      text = text.replace("{" + name + "}", value);
  return text;
}
// Bosanski: 1 stranica, 2–4 stranice, 5+ stranica. Njemački: 1 Seite, inače Seiten.
function plural(key, n, language = lang) {
  const forms = texts[language][key];
  const ones = n % 10,
    tens = n % 100;
  if (language === "de") return n === 1 ? forms.one : forms.other;
  if (ones === 1 && tens !== 11) return forms.one;
  if (ones >= 2 && ones <= 4 && (tens < 12 || tens > 14)) return forms.few;
  return forms.other;
}
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const parts = (date) => date.split("-").map(Number);
function monthLabel(id) {
  const [year, month] = parts(id);
  return t("monthYear", { month: capital(t("months")[month - 1]), year });
}
function dayLabel(date) {
  const [, month, day] = parts(date);
  return day + ". " + t("monthsOf")[month - 1];
}
function weekday(date) {
  const [year, month, day] = parts(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}
const shortDate = (date) => parts(date)[2] + "." + parts(date)[1] + ".";
const addDays = (date, n) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
// Prije ramazana: broj dana do njega. U ramazanu: koji je dan posta.
function ramadan(today, start, eid) {
  const left = daysBetween(today, start);
  return { left, day: left <= 0 && today < eid ? 1 - left : 0 };
}
const pages = (n) => number.format(n) + " " + t("unit");

function applyTexts() {
  document.documentElement.lang = lang;
  document.title = t("title");
  for (const el of document.querySelectorAll("[data-i18n]"))
    el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll("[data-i18n-aria-label]"))
    el.setAttribute("aria-label", t(el.dataset.i18nAriaLabel));
  for (const el of document.querySelectorAll("[data-i18n-placeholder]"))
    el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const button of $("lang").children)
    button.setAttribute("aria-pressed", String(button.dataset.lang === lang));
  showError(lastError);
  updateAddButton();
  updateShare();
}

function setLang(next) {
  lang = next;
  try {
    localStorage.nurLang = next;
  } catch {}
  // Neki preglednici za bs-BA koriste tačku umjesto decimalnog zareza.
  const bs = (1.5).toLocaleString("bs-BA") === "1,5" ? "bs-BA" : "hr";
  number = new Intl.NumberFormat(lang === "de" ? "de" : bs);
  applyTexts();
  if (state) render(state);
}

// Rozeta s 30 latica: jedna latica je jedan džuz.
function drawRose(svg, filled = 0, partial = false, label = "") {
  const key = filled + " " + partial + " " + label;
  if (svg.dataset.drawn === key) return;
  svg.dataset.drawn = key;
  svg.replaceChildren();
  for (let i = 0; i < JUZ; i++) {
    const petal = document.createElementNS(SVG, "path");
    petal.setAttribute("d", "M0-27C5-35 5-48 0-56C-5-48-5-35 0-27Z");
    petal.setAttribute("transform", "rotate(" + i * 12 + ")");
    if (i < filled) petal.setAttribute("class", "on");
    else if (i === filled && partial) petal.setAttribute("class", "part");
    petal.style.animationDelay = i * 30 + "ms";
    svg.append(petal);
  }
  if (label) {
    const text = document.createElementNS(SVG, "text");
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("y", "7");
    text.textContent = label;
    svg.append(text);
  }
}

// Mjesec kakav je te večeri: srednja lunacija, računato od mlađaka pred ramazan.
const NEW_MOON = Date.UTC(2027, 1, 6, 15, 56);
const LUNATION = 29.530588853 * 864e5;
function moon(date, least = 0) {
  const [year, month, day] = parts(date);
  const age = (Date.UTC(year, month - 1, day, 19) - NEW_MOON) / LUNATION;
  const phase = Math.max(least, age - Math.floor(age));
  const waxing = phase < 0.5;
  const part = waxing ? phase : 1 - phase;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "-12 -12 24 24");
  svg.setAttribute("aria-hidden", "true");
  const disc = document.createElementNS(SVG, "circle");
  disc.setAttribute("r", "10");
  // Osvijetljeni dio: vanjski luk i elipsa granice svjetla.
  const lit = document.createElementNS(SVG, "path");
  const edge = Math.abs(Math.cos(2 * Math.PI * part) * 10).toFixed(2);
  lit.setAttribute("d", `M0-10A10 10 0 0 1 0 10A${edge} 10 0 0 ${part < 0.25 ? 0 : 1} 0-10Z`);
  if (!waxing) lit.setAttribute("transform", "scale(-1 1)");
  svg.append(disc, lit);
  return svg;
}

// Put do ramazana: jedan krug za svaki dan od 1. januara do prvog dana posta.
function drawPath(list, s, own) {
  const { from, ramadan: goal } = s.prep;
  const key = s.today + (own ? JSON.stringify(own) : "");
  if (list.dataset.drawn !== key) {
    list.dataset.drawn = key;
    const cells = [];
    for (let date = from; date <= goal; date = addDays(date, 1)) {
      const li = node("li");
      if (date === goal) li.classList.add("goal");
      else if (own?.[date]) li.classList.add("read");
      if (date === s.today) li.classList.add("now");
      if (date > s.today) li.classList.add("future");
      li.append(moon(date, date === goal ? 0.1 : 0));
      cells.push(li);
    }
    list.replaceChildren(...cells);
  }
  const { left, day } = ramadan(s.today, goal, s.prep.eid);
  const line =
    left > 0
      ? t("countLine", { n: number.format(left), label: plural("countLabel", left) })
      : day
        ? day + ". " + t("ramadanDay")
        : "";
  const read = own ? Object.keys(own).length : 0;
  const note = own ? t("pathMine", { read, days: daysBetween(from, goal) }) : "";
  list.setAttribute("aria-label", [t("pathLabel"), line, note].filter(Boolean).join(". "));
  return { left, day, line, note };
}

// ---------- Server ----------

class ApiError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
async function api(path, method = "GET", body) {
  const headers = { "Content-Type": "application/json" };
  const token = path === "login" || path === "join" ? null : stored("nurToken");
  if (token) headers.Authorization = "Bearer " + token;
  const res = await fetch("/api/" + path, {
    method,
    headers,
    body: JSON.stringify(body),
  });
  if (res.status === 401 && token && token === stored("nurToken")) {
    localStorage.removeItem("nurToken");
    if (path.startsWith("state")) return api(path);
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw new ApiError("unavailable");
  }
  if (!res.ok) throw new ApiError(data.error);
  return data;
}
function showError(code) {
  lastError = code;
  $("error").textContent = code
    ? (texts[lang]["error_" + code] ?? texts[lang].error_unavailable)
    : "";
}
const report = (e) => showError(e instanceof ApiError ? e.code : "network");

// ---------- Prikaz ----------

function chooseLogin(login) {
  $("join").hidden = login;
  $("login").hidden = !login;
  $("showJoin").setAttribute("aria-pressed", String(!login));
  $("showLogin").setAttribute("aria-pressed", String(login));
  showError("");
}

function countdown() {
  const seconds = Math.max(0, Math.ceil((state.start - Date.now() - offset) / 1000));
  const days = Math.floor(seconds / 86400);
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return { seconds, text: (days ? days + " d " : "") + clock };
}
function tick() {
  if (!visible() || state?.phase !== "before") return;
  const { seconds, text } = countdown();
  const status = t("statusBefore", { time: text });
  $("status").textContent = status;
  $("dateLine").textContent = status;
  if (!seconds) {
    clearInterval(clockTimer);
    if (!busy) refresh();
  }
}

function renderMember(s) {
  const me = s.me;
  const active = s.phase === "active";
  $("welcome").textContent = me.name ? t("greeting", { name: me.name }) : t("greetingPlain");
  const { left, line, note } = drawPath($("pathMine"), s, me.prep);
  $("pathNote").textContent = note;
  $("untilLine").textContent = line || (left <= 0 ? t("ramadanAfter") : "");
  if (active)
    $("dateLine").textContent =
      capital(t("weekdays")[weekday(s.today)]) + ", " + dayLabel(s.today);
  $("myToday").textContent = number.format(me.today);
  $("myTodayLabel").textContent = plural("todayLabel", me.today);
  const behind = me.todayTop - me.today;
  $("nudge").textContent = !active
    ? t("waiting")
    : !me.today && me.streak
      ? t("nudgeStreak", {
          n: number.format(me.streak),
          days: plural("streakUnit", me.streak),
        })
      : !me.todayTop
        ? t("nudgeFirst")
        : behind <= 0
          ? t("nudgeLead")
          : t("nudgeBehind", { top: number.format(me.todayTop), n: number.format(behind + 1) });
  $("myToday").parentElement.hidden = !active;
  $("add").hidden = !active;
  $("undo").hidden = !me.last;

  $("myMonth").textContent = number.format(me.month);
  $("myRank").replaceChildren(
    me.rank ? me.rank + "." : "–",
    me.rank ? node("small", " " + t("statOf", { of: number.format(me.of) })) : "",
  );
  $("myWins").textContent = number.format(me.wins);
  $("myStreak").textContent = number.format(me.streak);
  $("gap").hidden = !active;
  $("gap").textContent = !me.rank
    ? t("gapNone")
    : me.above === null
      ? t("gapLead")
      : t("gapNext", { n: number.format(me.above - me.month + 1) });

  // Napredak se računa od početka takmičenja. Na punoj hatmi rozeta ostaje puna.
  const round = Math.max(1, Math.ceil(me.total / PAGES));
  const read = me.total - (round - 1) * PAGES;
  const juz = Math.floor((read * JUZ) / PAGES);
  $("hatmaTitle").textContent = t("hatmaTitle", { n: round });
  $("hatmaPages").textContent = t("hatmaPages", { pages: number.format(read) });
  $("hatmaJuz").textContent =
    read === PAGES ? t("hatmaDone") : t("hatmaJuz", { n: Math.min(JUZ, juz + 1) });
  drawRose($("rose"), juz, read * JUZ > juz * PAGES, String(read));
  $("rose").setAttribute("aria-label", t("hatmaAria", { pages: read }));

  $("link").hidden = me.hasLogin;
  $("login-name").textContent = me.login ?? "";
}

function renderIntro(s) {
  const { left, day } = drawPath($("pathGuest"), s);
  $("until").hidden = left <= 0 && !day;
  $("untilNumber").textContent = left > 0 ? number.format(left) : day + ".";
  $("untilLabel").textContent = left > 0 ? plural("countLabel", left) : t("ramadanDay");
  if (s.phase !== "before")
    $("status").textContent =
      left > 0
        ? t("ramadanOn", {
            date: t("fullDate", { day: dayLabel(s.prep.ramadan), year: parts(s.prep.ramadan)[0] }),
          })
        : day
          ? t("ramadanNow")
          : t("ramadanAfter");
  const today = s.rows.reduce((sum, row) => sum + row[1], 0);
  const current = s.phase === "active" && s.period.from <= s.today && s.today <= s.period.to;
  $("together").hidden = !current || !today;
  $("together").textContent = t("together", { pages: pages(today) });
}

function renderPeriods(s) {
  const options = [...s.months].filter((id) => id >= "2027").reverse();
  const list = [
    ...options.map((id) => [id, monthLabel(id)]),
    ["all", t("periodAll")],
    ...(s.months[0] < "2027" ? [[s.months[0], t("periodArchive")]] : []),
  ];
  const select = $("period");
  const key = lang + list.map(([id]) => id).join();
  if (select.dataset.key !== key) {
    select.dataset.key = key;
    select.replaceChildren(
      ...list.map(([id, label]) => {
        const option = node("option", label);
        option.value = id;
        return option;
      }),
    );
  }
  select.value = s.period.id;
}

// Kolone zavise od prikaza: tekući mjesec ima i današnji dan.
function columns(s) {
  const kind = s.period.kind;
  const live = kind === "month" && !s.period.closed && s.phase === "active";
  if (kind === "all") return [[0, "colTotal"], [2, "colDaily"], [3, "colMonthly"]];
  const total = [0, kind === "month" ? "colMonth" : "colTotal"];
  return live ? [[1, "colToday"], total, [2, "colWins"]] : [total, [2, "colWins"]];
}

function holder(count, mine) {
  if (count === 1) return mine ? t("you") : t("anon");
  return mine ? t("holderYouMany", { n: count - 1 }) : t("holderMany", { n: count });
}

function renderRows() {
  const s = state;
  const cols = columns(s);
  if (!cols.some(([key]) => key === sortKey)) sortKey = 0;
  $("board").style.setProperty("--cols", cols.length);

  $("sort").replaceChildren(
    node("span", "#"),
    node("span"),
    ...cols.map(([key, label]) => {
      const button = node("button", t(label));
      button.dataset.key = key;
      button.setAttribute("aria-pressed", String(key === sortKey));
      return button;
    }),
  );

  // Server šalje poredak po zbiru. Izjednačeni dijele mjesto.
  const order = s.rows.map((row, i) => i);
  if (sortKey) order.sort((a, b) => s.rows[b][sortKey] - s.rows[a][sortKey]);
  let rank;
  const ranks = order.map((i, position) => {
    if (!position || s.rows[i][sortKey] !== s.rows[order[position - 1]][sortKey])
      rank = position + 1;
    return rank;
  });
  const mine = order.indexOf(s.mine);
  const shown = new Set();
  order.forEach((i, position) => {
    if (expanded || position < TOP || Math.abs(position - mine) <= 1) shown.add(position);
  });
  const leading = s.rows[order[0]]?.[sortKey] || 0;

  const list = document.createDocumentFragment();
  let previous = -1;
  for (const position of [...shown].sort((a, b) => a - b)) {
    if (position !== previous + 1) {
      const gap = node("li", "⋯", "gap");
      gap.setAttribute("aria-hidden", "true");
      list.append(gap);
    }
    previous = position;
    const row = s.rows[order[position]];
    const own = order[position] === s.mine;
    const value = row[sortKey];
    const li = node("li", "", "row" + (own ? " mine" : ""));
    const place = node("span", value ? ranks[position] : "–", "rank");
    if (value && ranks[position] <= 3) {
      place.classList.add("top", "top" + ranks[position]);
      const star = document.createElementNS(SVG, "svg");
      const use = document.createElementNS(SVG, "use");
      use.setAttribute("href", "#star8");
      star.setAttribute("aria-hidden", "true");
      star.append(use);
      place.prepend(star);
    }
    const who = node("span", "", "who");
    who.append(node(own ? "b" : "span", own ? t("you") : t("anon")));
    const bar = node("i", "", "bar");
    bar.style.width = (leading ? (value / leading) * 100 : 0) + "%";
    who.append(bar);
    li.append(place, who);
    for (const [key] of cols)
      li.append(node(key === sortKey ? "b" : "span", number.format(row[key]), "num"));
    li.setAttribute(
      "aria-label",
      (value ? t("place") + " " + ranks[position] + ", " : "") +
        (own ? t("you") : t("anon")) +
        ": " +
        cols.map(([key, label]) => t(label) + " " + row[key]).join(", "),
    );
    list.append(li);
  }
  $("rows").replaceChildren(list);
  const hidden = order.length - shown.size;
  $("more").hidden = !expanded && !hidden;
  $("more").textContent = expanded
    ? t("showLess")
    : t("showAll", { n: number.format(order.length) });
  if (expanded && order.length <= TOP) $("more").hidden = true;
}

function renderRanking(s) {
  renderPeriods(s);
  const active = s.rows.filter((row) => row[0] > 0);
  const includesToday =
    s.phase === "active" && s.period.from <= s.today && s.today <= s.period.to;
  $("overview").hidden = !active.length;
  $("ovPeople").textContent = number.format(active.length);
  $("ovTodayBox").hidden = !includesToday;
  $("ovToday").textContent = number.format(active.reduce((sum, row) => sum + row[1], 0));
  $("board").hidden = !active.length;
  $("empty").hidden = !!active.length;
  $("empty").textContent =
    s.phase === "before"
      ? s.me
        ? t("emptyBeforeMember")
        : t("emptyBefore")
      : s.period.closed
        ? t("emptyClosed")
        : t("emptyActive");
  if (active.length) renderRows();
  else $("more").hidden = true;
}

function renderCalendar(s) {
  $("calendar").hidden = !s.me || s.phase === "before";
  if (!s.me) return;
  const { days, won } = s.me;
  const byMonth = s.period.kind === "all";
  $("calendarTitle").textContent = byMonth ? t("calendarMonths") : t("calendarDays");
  $("days").className = byMonth ? "months" : "month";
  const cells = document.createDocumentFragment();
  if (byMonth) {
    for (const id of [...s.months].filter((month) => month >= "2027").reverse()) {
      const li = node("li", "", won.includes(id) ? "won" : "");
      li.append(node("span", monthLabel(id)), node("b", pages(days[id] ?? 0)));
      cells.append(li);
    }
  } else {
    const order = [1, 2, 3, 4, 5, 6, 0];
    for (const day of order) {
      const head = node("li", t("weekdaysShort")[day], "head");
      head.setAttribute("aria-hidden", "true");
      cells.append(head);
    }
    const [year, month, first] = parts(s.period.from);
    const last = parts(s.period.to)[2];
    for (let i = order.indexOf(weekday(s.period.from)); i > 0; i--) {
      const blank = node("li", "", "blank");
      blank.setAttribute("aria-hidden", "true");
      cells.append(blank);
    }
    for (let day = first; day <= last; day++) {
      const date = [year, month, day].map((n) => String(n).padStart(2, "0")).join("-");
      const read = days[date] ?? 0;
      const li = node("li", "", "day");
      if (date === s.today) li.classList.add("now");
      if (date > s.today) li.classList.add("future");
      if (won.includes(date)) li.classList.add("won");
      li.append(node("span", day), node("b", read ? number.format(read) : ""));
      li.setAttribute(
        "aria-label",
        t("dayAria", { date: dayLabel(date), pages: read }) +
          (won.includes(date) ? ", " + t("dayWon") : ""),
      );
      cells.append(li);
    }
  }
  $("days").replaceChildren(cells);
  $("legend").hidden = !won.length;
}

function renderTitles(s) {
  const awards = [];
  const best = (key) => {
    const top = s.rows.reduce((max, row) => Math.max(max, row[key]), 0);
    const count = s.rows.filter((row) => row[key] === top).length;
    return { top, count, mine: s.mine >= 0 && s.rows[s.mine][key] === top };
  };
  const kind = s.period.kind;
  if (s.lead)
    awards.push([
      kind !== "month" ? t("awardPages") : s.period.closed ? t("awardWinner") : t("awardLeader"),
      pages(s.lead.pages),
      holder(s.lead.holders, s.lead.mine),
    ]);
  if (s.record)
    awards.push([
      t("awardRecord"),
      pages(s.record.pages),
      (s.record.holders === 1 ? shortDate(s.record.date) + " " : "") +
        holder(s.record.holders, s.record.mine),
    ]);
  const wins = best(2);
  if (wins.top)
    awards.push([t("awardWins"), number.format(wins.top), holder(wins.count, wins.mine)]);
  const monthly = best(3);
  if (kind === "all" && monthly.top)
    awards.push([
      t("awardMonths"),
      number.format(monthly.top),
      holder(monthly.count, monthly.mine),
    ]);
  const line = ([label, value, who]) => {
    const div = node("div");
    const dd = node("dd");
    dd.append(node("b", value), node("span", who));
    div.append(node("dt", label), dd);
    return div;
  };
  $("awards").replaceChildren(
    ...(awards.length ? awards.map(line) : [node("p", t("noResult"), "empty")]),
  );
  $("winners").hidden = !s.champions.length;
  $("champions").replaceChildren(
    ...s.years.map((year) =>
      line([t("yearLabel", { year: year.year }), pages(year.pages), holder(year.winners, year.mine)]),
    ),
    ...s.champions.map((month) =>
      line([monthLabel(month.month), pages(month.pages), holder(month.winners, month.mine)]),
    ),
  );
}

function render(s) {
  if (state?.me?.login !== s.me?.login || !state?.me !== !s.me)
    document.querySelectorAll(".side form").forEach((form) => form.reset());
  state = s;
  offset = s.now - Date.now();
  clearInterval(clockTimer);
  if (s.phase === "before" && visible()) clockTimer = setInterval(tick, 1000);
  $("intro").hidden = !!s.me;
  $("guest").hidden = !!s.me;
  $("member").hidden = !s.me;
  if (s.me) renderMember(s);
  else renderIntro(s);
  tick();
  renderRanking(s);
  renderCalendar(s);
  renderTitles(s);
}

// ---------- Radnje ----------

function celebrate(child) {
  const messages = t(child ? "cheerChild" : "cheerAdult");
  toast(messages[rotation++ % messages.length]);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!calm) {
    $("rose").classList.remove("pulse");
    void $("rose").getBoundingClientRect();
    $("rose").classList.add("pulse");
  }
  if (child && !calm) {
    for (let i = 0; i < 60; i++) {
      const star = node("i", i % 3 ? "▪" : "★", "confetti");
      star.style.left = Math.random() * 96 + "%";
      star.style.color = ["#e3b341", "#13ab82", "#ff8261"][i % 3];
      document.body.append(star);
      star.animate(
        [{ transform: "translateY(0)" }, { transform: "translateY(110vh) rotate(540deg)" }],
        { duration: 1500 + Math.random() * 1600, delay: Math.random() * 500 },
      ).onfinish = () => star.remove();
    }
  }
}

async function refresh() {
  const request = ++serial;
  const token = stored("nurToken");
  try {
    const s = await api("state" + (period ? "?period=" + encodeURIComponent(period) : ""));
    if (request !== serial) return;
    displayedToken = s.me ? token : undefined;
    render(s);
    showError("");
  } catch (e) {
    if (request === serial) report(e);
  }
}

async function submit(action) {
  if (busy) return;
  // U drugoj kartici je možda već otvoren drugi nalog.
  if (displayedToken !== (stored("nurToken") ?? undefined)) return refresh();
  busy = true;
  serial++;
  const buttons = document.querySelectorAll(".side button");
  buttons.forEach((button) => (button.disabled = true));
  try {
    await action();
    await refresh();
  } catch (e) {
    if (state?.me && !stored("nurToken")) await refresh();
    report(e);
    $("error").scrollIntoView({ block: "nearest" });
  } finally {
    busy = false;
    buttons.forEach((button) => (button.disabled = false));
  }
}

function updateAddButton() {
  const n = Number($("pages").value);
  $("addButton").textContent =
    Number.isInteger(n) && n >= 1 && n <= PAGES
      ? t("addButtonN", { n: number.format(n) })
      : t("addButton");
}

for (const path of ["join", "login", "credentials"]) {
  $(path).onsubmit = (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const data = { email: form.get("email"), password: form.get("password") };
    submit(async () => {
      const { token } = await api(path, "POST", data);
      if (token) localStorage.nurToken = token;
      localStorage.nurKnown = "1";
      e.target.reset();
    });
  };
}
$("showJoin").onclick = () => chooseLogin(false);
$("showLogin").onclick = () => chooseLogin(true);
$("logout").onclick = () =>
  submit(async () => {
    const token = stored("nurToken");
    await api("logout", "POST");
    if (token === stored("nurToken")) localStorage.removeItem("nurToken");
    chooseLogin(true);
  });
$("add").onsubmit = (e) => {
  e.preventDefault();
  submit(async () => {
    const person = state.me;
    await api("entries", "POST", { pages: Number($("pages").value) });
    e.target.reset();
    updateAddButton();
    celebrate(person.child);
  });
};
$("pages").oninput = updateAddButton;
for (const button of $("quick").children) {
  button.onclick = () => {
    const sum = (Number($("pages").value) || 0) + Number(button.dataset.add);
    $("pages").value = Math.min(PAGES, sum);
    updateAddButton();
  };
}
$("undo").onclick = () => {
  if (confirm(t("undoConfirm")))
    submit(() => api("entries", "DELETE", { id: state.me.last }));
};
$("period").onchange = () => {
  period = $("period").value === state.month ? "" : $("period").value;
  expanded = false;
  refresh();
};
$("sort").onclick = (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  sortKey = Number(button.dataset.key);
  renderRows();
  $("sort").querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
};
$("more").onclick = () => {
  expanded = !expanded;
  renderRows();
};
$("rules").onclick = () => $("rulesDialog").showModal();

// ---------- Dijeljenje ----------

// Link nosi jezik, pa je i pregled u poruci na tom jeziku.
const shareUrl = () => location.origin + "/?lang=" + lang;
function toast(text) {
  $("message").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("message").textContent = ""), 3600);
}
function updateShare() {
  const url = shareUrl();
  const message = encodeURIComponent(t("shareText") + " " + url);
  $("shareWhatsapp").href = "https://wa.me/?text=" + message;
  $("shareViber").href = "viber://forward?text=" + message;
  $("shareFacebook").href =
    "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(url);
}
// Na telefonu sistemsko dijeljenje nudi i Instagram, Viber, Telegram i ostalo.
$("shareNative").hidden = !navigator.share;
$("shareViber").hidden = !matchMedia("(pointer: coarse)").matches;
$("shareNative").onclick = () =>
  navigator.share({ title: t("title"), text: t("shareText"), url: shareUrl() }).catch(() => {});
$("shareCopy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(shareUrl());
  } catch {
    const field = node("textarea", shareUrl());
    document.body.append(field);
    field.select();
    document.execCommand("copy");
    field.remove();
  }
  toast(t("shareCopied"));
};
window.addEventListener("storage", (e) => {
  if (visible() && (e.key === "nurToken" || e.key === null)) refresh();
});

function syncVisibility() {
  clearInterval(refreshTimer);
  clearInterval(clockTimer);
  if (!lang || !visible()) return;
  if (!busy) refresh();
  refreshTimer = setInterval(() => {
    if (visible() && !busy) refresh();
  }, 30000);
}
document.addEventListener("visibilitychange", syncVisibility);

// ---------- Početak: prvo jezik, pa sve ostalo ----------

function enter(choice) {
  const first = !lang;
  setLang(choice);
  $("gate").hidden = true;
  $("app").hidden = false;
  if (first) {
    chooseLogin(!!stored("nurKnown"));
    syncVisibility();
  }
}
for (const button of document.querySelectorAll("[data-lang]"))
  button.onclick = () => enter(button.dataset.lang);

const asked = new URLSearchParams(location.search).get("lang");
const choice = Object.hasOwn(texts, asked ?? "") ? asked : stored("nurLang");
if (Object.hasOwn(texts, choice ?? "")) enter(choice);
else {
  // Prije izbora jezika: dani do ramazana po satu u Beču, na oba jezika.
  const { ramadan: start, eid } = document.documentElement.dataset;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Vienna" }).format(new Date());
  const { left, day } = ramadan(today, start, eid);
  $("gateNumber").textContent = left > 0 ? left : day ? day + "." : "";
  $("gateCount").hidden = left <= 0 && !day;
  for (const [id, language] of [["gateCountBs", "bs"], ["gateCountDe", "de"]])
    $(id).textContent =
      left > 0 ? plural("countLabel", left, language) : texts[language].ramadanDay;
  $("gate").hidden = false;
}
