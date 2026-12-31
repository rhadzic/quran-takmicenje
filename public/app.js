const $ = (id) => document.getElementById(id);
const node = (tag, text, cls = "") => {
  const n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  return n;
};
const PAGES = 604;
// Neki preglednici za bs-BA koriste tačku umjesto decimalnog zareza.
const locale = (1.5).toLocaleString("bs-BA") === "1,5" ? "bs-BA" : "hr";
const number = new Intl.NumberFormat(locale);
const decimal = new Intl.NumberFormat(locale, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const visible = () => document.visibilityState === "visible";
let sortBy = "total";
let refreshTimer, clockTimer;

let state,
  displayedToken,
  offset,
  serial = 0,
  busy = false,
  timer,
  rotation = 0;
$("rules").onclick = () => document.querySelector("dialog").showModal();
async function api(path, method = "GET", body) {
  const headers = { "Content-Type": "application/json" };
  const token =
    path === "login" || path === "join" ? null : localStorage.nurToken;
  if (token) headers.Authorization = "Bearer " + token;
  const res = await fetch("/api/" + path, {
    method,
    headers,
    body: JSON.stringify(body),
  });
  if (res.status === 401 && token && token === localStorage.nurToken) {
    localStorage.removeItem("nurToken");
    if (path === "state") return api("state");
  }
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}
function chooseLogin(login) {
  $("join").hidden = login;
  $("login").hidden = !login;
  $("showJoin").setAttribute("aria-pressed", String(!login));
  $("showLogin").setAttribute("aria-pressed", String(login));
  $("error").textContent = "";
}
$("showJoin").onclick = () => chooseLogin(false);
$("showLogin").onclick = () => chooseLogin(true);

function tick() {
  if (!visible() || state?.phase !== "before") return;
  const seconds = Math.max(0, Math.ceil((state.start - Date.now() - offset) / 1000));
  const days = Math.floor(seconds / 86400);
  const time = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  $("status").textContent = "Početak za " + (days ? days + " d " : "") + time;
  if (!seconds) {
    clearInterval(clockTimer);
    if (!busy) refresh();
  }
}

// Mjesta se računaju prije pretrage. Izjednačeni učesnici dijele mjesto.
function ranked(players, key) {
  // Server već šalje poredak po ukupnom broju stranica.
  const sorted = key === "total"
    ? players
    : [...players].sort((a, b) => b[key] - a[key]);
  let rank;
  return sorted.map((p, index) => {
    if (p[key] !== sorted[index - 1]?.[key]) rank = index + 1;
    return { ...p, rank };
  });
}

function renderMember(s, player) {
  $("welcome").textContent = "Selam, " + player.name + "!";
  $("myRank").textContent = "#" + player.rank + " od " + s.players.length;
  $("myToday").textContent = number.format(player.today);
  $("myTotal").textContent = number.format(player.total);
  $("myWins").textContent = player.wins;
  const goal = Math.max(1, Math.ceil(player.total / PAGES));
  const pages = player.total - (goal - 1) * PAGES;
  $("goal").textContent = goal + ". hatma";
  $("pagesRead").textContent = pages + " / " + PAGES + " str.";
  $("progress").value = pages;
  $("saved").hidden = s.phase !== "before";
  $("add").hidden = s.phase !== "active";
  $("undo").hidden = !s.last;
  $("linkProfile").hidden = s.me.hasLogin;
  $("session").hidden = !s.me.hasLogin;
  $("username").textContent = s.me.hasLogin ? "@" + s.me.username : "";
}

function renderOverview(players) {
  const total = players.reduce((sum, p) => sum + p.total, 0);
  const today = players.reduce((sum, p) => sum + p.today, 0);
  $("count").textContent = players.length;
  $("groupTotal").textContent = number.format(total);
  $("groupToday").textContent = number.format(today);
  $("khatmas").textContent = decimal.format(total / PAGES);
  $("overview").hidden = false;
}

function renderPodium(overall) {
  const podium = $("podium");
  const positions = [...podium.querySelectorAll("ul")].map((list) => list.scrollTop);
  podium.replaceChildren();
  for (const place of [1, 2, 3]) {
    const group = overall.filter((p) => p.rank === place && p.total > 0);
    if (!group.length) continue;
    const card = node("div", "", "place place-" + place);
    const medal = node("span", place, "medal");
    medal.setAttribute("aria-label", place + ". mjesto");
    const names = node("ul", "");
    for (const p of group) names.append(node("li", p.name));
    card.append(medal, names, node("span", number.format(group[0].total) + " str."));
    podium.append(card);
  }
  podium.hidden = !podium.childElementCount;
  podium.querySelectorAll("ul").forEach((list, i) => {
    list.scrollTop = positions[i] || 0;
  });
}

function showDays(details, player) {
  const days = node("div", "", "days");
  player.daily.forEach((value, i) => {
    const cell = node("span", 15 + i + ".12.");
    if (i === state.day) cell.setAttribute("aria-current", "date");
    const played = state.phase === "after" || i <= state.day;
    cell.append(node("b", played ? number.format(value) : "–"));
    days.append(cell);
  });
  details.append(days);
}

function renderRows(players) {
  const leading = players[0]?.[sortBy];
  const open = new Set([...$("rows").querySelectorAll("details[open]")].map((d) => d.id));
  const focused = document.activeElement.closest("#rows details")?.id;
  const fragment = document.createDocumentFragment();
  for (const p of players) {
    const mine = p.id === state.me?.id;
    const d = node("details", "", mine ? "mine" : "");
    d.id = "p" + p.id;
    d.dataset.name = searchable(p.name);
    const summary = node("summary", "", "row");
    summary.setAttribute(
      "aria-label",
      `${p.rank}. mjesto, ${p.name}${mine ? " (ti)" : ""}. ` +
        `Danas ${p.today}, ukupno ${p.total}, pobjede ${p.wins}`,
    );
    const identity = node("span", "", "identity");
    const rank = node("span", p.rank, "rank");
    if (p.rank <= 3 && p[sortBy]) rank.classList.add("place-" + p.rank);
    const name = node("span", p.name, "name");
    if (mine) name.append(node("span", " (ti)", "you"));
    const bar = node("progress", "");
    bar.max = leading || 1;
    bar.value = p[sortBy];
    bar.setAttribute("aria-hidden", "true");
    name.append(bar);
    identity.append(rank, name);
    summary.append(identity);
    for (const key of ["today", "total", "wins"]) {
      summary.append(node(key === sortBy ? "b" : "span", number.format(p[key])));
    }
    d.append(summary);
    // Prikaži svih 15 dana samo za otvorene redove.
    if (open.has(d.id)) {
      d.open = true;
      showDays(d, p);
    } else {
      d.addEventListener("toggle", () => showDays(d, p), { once: true });
    }
    fragment.append(d);
  }
  $("rows").replaceChildren(fragment);
  filterRows();
  if (focused) $(focused)?.querySelector("summary").focus({ preventScroll: true });
}

function searchable(text) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

function filterRows() {
  const query = searchable($("search").value.trim());
  let matches = 0;
  for (const details of $("rows").children) {
    details.hidden = !details.dataset.name.includes(query);
    if (!details.hidden) matches++;
  }
  $("empty").hidden = matches > 0;
  $("empty").querySelector("p").textContent = state.players.length
    ? "Nema učesnika s tim imenom."
    : state.phase === "after"
      ? "Nema rezultata."
      : "Još nema učesnika. Pridruži se prvi!";
}

function renderAward(id, winners) {
  const list = $(id);
  const scrollTop = list.scrollTop;
  list.replaceChildren();
  if (!winners.length) list.append(node("li", "Još nema rezultata."));
  for (const winner of winners) {
    const li = node("li", "");
    li.append(node("span", winner.name));
    if (winner.day !== undefined) li.append(node("span", 15 + winner.day + ".12."));
    const value = number.format(winner.pages ?? winner.value);
    li.append(node("b", id === "mostWins" ? value : value + " str."));
    list.append(li);
  }
  list.scrollTop = scrollTop;
}

function render(s) {
  if (state?.me?.id !== s.me?.id || state?.me?.hasLogin !== s.me?.hasLogin)
    document.querySelectorAll("#account form").forEach((form) => form.reset());
  state = s;
  offset = s.now - Date.now();
  const final = s.phase === "after";
  clearInterval(clockTimer);
  if (s.phase === "before") {
    if (visible()) {
      clockTimer = setInterval(tick, 1000);
      tick();
    }
  } else {
    $("status").textContent = final ? "Takmičenje je završeno" : "Dan " + (s.day + 1) + " od 15";
  }
  $("account").hidden = false;
  $("guest").hidden = !!s.me;
  $("choices").hidden = final;
  $("loginTitle").hidden = !final;
  if (final) chooseLogin(true);
  $("member").hidden = !s.me;
  const overall = ranked(s.players, "total");
  if (s.me) renderMember(s, overall.find((p) => p.id === s.me.id));
  renderOverview(overall);
  $("title").textContent = final ? "Konačni rezultati" : "Rang-lista";
  $("findMe").hidden = !s.me || s.players.length < 10;
  $("tools").hidden = !s.players.length;
  $("today").hidden = s.phase !== "active" || !s.today.length;
  $("today").textContent = "Danas u vodstvu: " + s.today.join(", ");
  renderPodium(overall);
  renderRows(sortBy === "total" ? overall : ranked(s.players, sortBy));
  renderAward("record", s.records);
  renderAward("mostWins", s.titles[0]);
  renderAward("mostPages", s.titles[1]);
}

$("search").oninput = filterRows;
for (const button of $("sort").children) {
  button.onclick = () => {
    sortBy = button.dataset.key;
    for (const option of $("sort").children)
      option.setAttribute("aria-pressed", String(option === button));
    renderRows(ranked(state.players, sortBy));
  };
}
$("findMe").onclick = () => {
  $("search").value = "";
  filterRows();
  const mine = $("p" + state.me.id);
  mine.querySelector("summary").focus({ preventScroll: true });
  mine.scrollIntoView({ block: "center" });
  mine.classList.add("highlight");
  setTimeout(() => mine.classList.remove("highlight"), 1800);
};
for (const button of $("quick").children) {
  button.onclick = () => {
    $("pages").value = Number(button.textContent);
  };
}

function celebrate(child) {
  const messages = child
    ? ["Bravo!", "Super si!", "MašaAllah, tako treba!"]
    : [
        "MašaAllah, Allah neka primi.",
        "Neka ti učenje Kur’ana donese smiraj.",
        "Svaka stranica je prilika za razmišljanje.",
      ];
  const msg = $("message");
  msg.className = child ? "kids" : "";
  msg.textContent =
    (child ? "★　" : "") +
    messages[rotation++ % messages.length] +
    (child ? "　★" : "");
  clearTimeout(timer);
  timer = setTimeout(() => (msg.textContent = ""), 3600);
  if (child && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (let i = 0; i < 60; i++) {
      const star = node("i", i % 3 ? "▪" : "★");
      star.style.left = Math.random() * 96 + "%";
      star.style.color = ["#eeb538", "#13ab82", "#ff8261"][i % 3];
      document.body.append(star);
      star.animate(
        [
          { transform: "translateY(0)" },
          { transform: "translateY(110vh) rotate(540deg)" },
        ],
        { duration: 1500 + Math.random() * 1600, delay: Math.random() * 500 },
      ).onfinish = () => star.remove();
    }
  }
}
function report(e) {
  $("error").textContent =
    e instanceof TypeError ? "Provjeri vezu i pokušaj ponovo." : e.message;
}
async function refresh() {
  const request = ++serial;
  const token = localStorage.nurToken;
  try {
    const s = await api("state");
    if (request === serial) {
      displayedToken = s.me ? token : undefined;
      render(s);
      $("error").textContent = "";
    }
  } catch (e) {
    if (request === serial) report(e);
  }
}
async function submit(action) {
  if (busy) return;
  // U drugoj kartici je možda već otvoren drugi profil.
  if (displayedToken !== localStorage.nurToken) return refresh();
  busy = true;
  serial++;
  document
    .querySelectorAll("#account button")
    .forEach((b) => (b.disabled = true));
  try {
    await action();
    await refresh();
  } catch (e) {
    if (state?.me && !localStorage.nurToken) await refresh();
    report(e);
    $("error").scrollIntoView({ block: "nearest" });
  } finally {
    busy = false;
    document
      .querySelectorAll("#account button")
      .forEach((b) => (b.disabled = false));
  }
}
for (const path of ["join", "login", "credentials"]) {
  $(path).onsubmit = (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const data = {
      username: form.get("username"),
      password: form.get("password"),
    };
    if (path === "join") {
      data.name = form.get("person");
      data.child = form.get("age") === "young";
    }
    submit(async () => {
      const { token } = await api(path, "POST", data);
      if (token) localStorage.nurToken = token;
      e.target.reset();
    });
  };
}
$("logout").onclick = () =>
  submit(async () => {
    const token = localStorage.nurToken;
    await api("logout", "POST");
    if (token === localStorage.nurToken) localStorage.removeItem("nurToken");
    chooseLogin(true);
  });
$("add").onsubmit = (e) => {
  e.preventDefault();
  submit(async () => {
    const person = state.me;
    await api("entries", "POST", {
      pages: Number(new FormData(e.target).get("pages")),
    });
    if (state.me?.id !== person.id) return;
    e.target.reset();
    celebrate(person.child);
  });
};
$("undo").onclick = () => {
  if (confirm("Poništiti posljednji današnji unos?"))
    submit(() => api("entries", "DELETE", { id: state.last }));
};
window.addEventListener("storage", (e) => {
  if (visible() && (e.key === "nurToken" || e.key === null)) refresh();
});

function syncVisibility() {
  clearInterval(refreshTimer);
  clearInterval(clockTimer);
  if (!visible()) return;
  if (!busy) refresh();
  refreshTimer = setInterval(() => {
    if (visible() && !busy) refresh();
  }, 30000);
}
document.addEventListener("visibilitychange", syncVisibility);
syncVisibility();
