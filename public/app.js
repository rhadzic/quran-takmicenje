const $ = (id) => document.getElementById(id);
const node = (tag, text, cls = "") => {
  const n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  return n;
};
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
  if (state?.phase !== "before") return;
  const seconds = Math.max(
    0,
    Math.ceil((state.start - Date.now() - offset) / 1000),
  );
  const time = [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(" : ");
  $("status").textContent = "Početak za　" + time;
  if (!seconds && !busy && !$("error").textContent) refresh();
}
function render(s) {
  if (state?.me?.id !== s.me?.id || state?.me?.hasLogin !== s.me?.hasLogin)
    document.querySelectorAll("#account form").forEach((form) => form.reset());
  state = s;
  offset = s.now - Date.now();
  const active = s.phase === "active",
    final = s.phase === "after";
  $("status").textContent = final
    ? "Takmičenje je završeno"
    : "Dan " + (s.day + 1) + " od 15";
  tick();
  $("account").hidden = false;
  $("guest").hidden = !!s.me;
  $("choices").hidden = final;
  $("loginTitle").hidden = !final;
  if (final) chooseLogin(true);
  $("member").hidden = !s.me;
  if (s.me) {
    const p = s.players.find((p) => p.id === s.me.id);
    $("welcome").textContent = "Selam, " + p.name + "!";
    $("stats").textContent = final
      ? "Ukupno: " + p.total + "　·　Pobjede: " + p.wins
      : active
        ? "Danas: " + p.today + "　·　Ukupno: " + p.total
        : "Prijava je sačuvana. Unos počinje 15. decembra.";
    $("add").hidden = !active;
    $("undo").hidden = !s.last;
    $("linkProfile").hidden = s.me.hasLogin;
    $("session").hidden = !s.me.hasLogin;
    $("username").textContent = s.me.hasLogin ? "Prijava: " + s.me.username : "";
  }
  $("title").textContent = final ? "Konačni rezultati" : "Rang-lista";
  $("count").textContent = "Učesnici: " + s.players.length;
  $("today").hidden = !active;
  $("today").textContent =
    "Danas u vodstvu: " + (s.today.join(", ") || "Još nema unosa");
  const open = new Set(
    [...document.querySelectorAll("details[open]")].map((d) => d.id),
  );
  $("rows").replaceChildren();
  if (!s.players.length)
    $("rows").append(
      node(
        "p",
        final ? "Nema rezultata." : "Još nema učesnika. Pridruži se prvi!",
        "empty",
      ),
    );
  let rank;
  s.players.forEach((p, i) => {
    if (p.total !== s.players[i - 1]?.total) rank = i + 1;
    const d = node("details", "");
    d.id = "p" + p.id;
    d.open = open.has(d.id);
    const summary = node("summary", "", "row");
    summary.append(
      node(
        "span",
        rank + ".　" + p.name + (s.me?.id === p.id ? " (ti)" : "") + " ⌄",
      ),
      node("span", p.today),
      node("b", p.total),
      node("span", p.wins),
    );
    const days = node("div", "", "days");
    p.daily.forEach((v, i) => {
      const cell = node("span", 15 + i + ".12.");
      cell.append(node("b", final || i <= s.day ? v : "–"));
      days.append(cell);
    });
    d.append(summary, days);
    $("rows").append(d);
  });
  $("awards").replaceChildren();
  const results = [
    s.records.map((r) => r.name + " · " + (15 + r.day) + ".12. · " + r.pages),
    ...s.titles.map((group) => group.map((r) => r.name + " · " + r.value)),
  ];
  [
    "Najviše u jednom danu",
    "Najviše dnevnih pobjeda",
    "Najviše ukupno",
  ].forEach((label, i) => {
    const card = node("article", "");
    card.append(
      node("b", "✦　" + label),
      node("span", results[i].join(" / ") || "—"),
    );
    $("awards").append(card);
  });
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
  if (e.key === "nurToken" || e.key === null) refresh();
});
refresh();
setInterval(tick, 1000);
setInterval(() => {
  if (!busy) refresh();
}, 30000);
