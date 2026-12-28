import "./style.css";

// ---------- storage (offline-first: tasks live on this device) ----------
const KEY = "blob-planner-tasks-v1";
const NOTIFIED_KEY = "blob-planner-notified-v1";
let tasks = [];
try { tasks = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { tasks = []; }
const save = () => localStorage.setItem(KEY, JSON.stringify(tasks));

// ---------- dates ----------
const pad = (n) => String(n).padStart(2, "0");
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const todayStr = () => fmt(new Date());
const pretty = (s) => parse(s).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const daysUntil = (s) => Math.round((parse(s) - parse(todayStr())) / 86400000);
const countdown = (s) => {
  const n = daysUntil(s);
  if (n < 0) return `${-n}d overdue`;
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  return `in ${n}d`;
};

// ---------- state ----------
let view = "day"; // day | week | month
let cursor = new Date(); // anchor date for current view
let tip = "";
let pendingDump = null; // sorted tasks waiting for confirm
let status = "";

const app = document.getElementById("app");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const openTasks = () => tasks.filter((t) => !t.done);
const sortTasks = (a, b) =>
  a.date.localeCompare(b.date) ||
  ({ high: 0, normal: 1, low: 2 }[a.priority] - { high: 0, normal: 1, low: 2 }[b.priority]) ||
  (a.time || "99").localeCompare(b.time || "99");

// ---------- Gemini (via our serverless function; key never in browser) ----------
async function gemini(body) {
  const res = await fetch("/api/gemini", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, today: todayStr() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
  return data;
}

// Local fallback so brain dump still works offline / before key is set.
function localSort(text) {
  return text.split(/\n|;/).map((s) => s.trim()).filter(Boolean).slice(0, 30).map((line) => {
    let date = todayStr();
    const low = line.toLowerCase();
    if (low.includes("tomorrow")) date = fmt(addDays(new Date(), 1));
    else if (low.includes("next week")) date = fmt(addDays(new Date(), 7));
    else {
      const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
      const hit = days.findIndex((d) => low.includes(d));
      if (hit >= 0) {
        let diff = (hit - new Date().getDay() + 7) % 7;
        if (diff === 0) diff = 7;
        date = fmt(addDays(new Date(), diff));
      }
    }
    return { title: line.slice(0, 120), date, time: "", priority: /urgent|important|deadline|exam/.test(low) ? "high" : "normal" };
  }).sort(sortTasks);
}

const LOCAL_TIPS = [
  "Start with the nearest deadline. Small win first, momentum follows.",
  "Do the hardest task before lunch. Future you says thanks.",
  "One task, phone away, 25 minutes. Then a short break.",
];
async function askBlob() {
  tip = "Blob is thinking…"; render();
  try {
    const data = await gemini({ mode: "tip", tasks: openTasks().sort(sortTasks).slice(0, 20) });
    tip = data.tip || LOCAL_TIPS[0];
  } catch {
    const next = openTasks().sort(sortTasks)[0];
    tip = next
      ? `First move: ${next.title} (${countdown(next.date)}). Start there.`
      : LOCAL_TIPS[new Date().getDate() % LOCAL_TIPS.length];
  }
  render();
}

async function brainDump(text) {
  status = "Blob is sorting…"; render();
  try {
    const data = await gemini({ mode: "braindump", text });
    pendingDump = data.tasks;
    status = pendingDump.length ? "Blob sorted these. Confirm to add:" : "Blob found no tasks in that.";
  } catch (e) {
    pendingDump = localSort(text);
    status = `Gemini unavailable (${e.message}) — sorted locally instead. Confirm to add:`;
  }
  render();
}

// ---------- notifications (best-effort, every 3 hours while app is alive) ----------
async function enableNotifications() {
  if (!("Notification" in window)) { status = "This browser does not support notifications."; return render(); }
  const perm = await Notification.requestPermission();
  status = perm === "granted"
    ? "Notifications on. Blob checks every 3 hours for tasks due within 7 days."
    : "Notifications blocked. Enable them in your browser site settings.";
  render();
  if (perm === "granted") checkReminders(true);
}
async function checkReminders(force = false) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const due = openTasks().filter((t) => daysUntil(t.date) <= 7).sort(sortTasks);
  if (!due.length) return;
  let notified = {};
  try { notified = JSON.parse(localStorage.getItem(NOTIFIED_KEY) || "{}"); } catch { notified = {}; }
  const stamp = `${todayStr()}-${Math.floor(new Date().getHours() / 3)}`; // once per 3h block
  const fresh = due.filter((t) => force || notified[t.id] !== stamp);
  if (!fresh.length) return;
  fresh.forEach((t) => { notified[t.id] = stamp; });
  localStorage.setItem(NOTIFIED_KEY, JSON.stringify(notified));
  const body = fresh.slice(0, 3).map((t) => `${t.title} — ${countdown(t.date)}`).join("\n");
  const opts = { body, icon: "/icon.svg", tag: "blob-reminders" };
  try {
    const reg = await navigator.serviceWorker?.ready;
    if (reg) await reg.showNotification("Blob reminder", opts);
    else new Notification("Blob reminder", opts);
  } catch { /* best-effort only */ }
}
setInterval(() => checkReminders(), 3 * 60 * 60 * 1000);

// ---------- rendering ----------
function taskRow(t) {
  return `<li class="task ${t.done ? "done" : ""}">
    <button class="check" data-act="toggle" data-id="${t.id}" aria-label="toggle done">${t.done ? "✓" : ""}</button>
    <div class="task-main">
      <span class="task-title">${esc(t.title)}</span>
      <span class="task-meta">${pretty(t.date)}${t.time ? " · " + t.time : ""} · ${countdown(t.date)}</span>
    </div>
    <span class="badge ${t.priority}">${t.priority}</span>
    <button class="del" data-act="delete" data-id="${t.id}" aria-label="delete">×</button>
  </li>`;
}
const taskList = (list) => list.length
  ? `<ul class="tasks">${[...list].sort(sortTasks).map(taskRow).join("")}</ul>`
  : `<p class="empty">Nothing here. Add a task below.</p>`;

function viewHtml() {
  if (view === "day") {
    const s = fmt(cursor);
    return `<h2>${pretty(s)}${s === todayStr() ? " · Today" : ""}</h2>${taskList(tasks.filter((t) => t.date === s))}`;
  }
  if (view === "week") {
    const start = addDays(cursor, -cursor.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(start, i), s = fmt(d);
      const dayTasks = tasks.filter((t) => t.date === s);
      return `<section class="day-block"><h3>${pretty(s)}${s === todayStr() ? " · Today" : ""}
        <button class="mini" data-act="add-on" data-date="${s}">+ Add</button></h3>
        ${dayTasks.length ? taskList(dayTasks) : `<p class="empty small">—</p>`}</section>`;
    }).join("");
  }
  // month
  const y = cursor.getFullYear(), m = cursor.getMonth();
  const first = new Date(y, m, 1);
  const cells = [];
  for (let i = 0; i < first.getDay(); i++) cells.push(`<div class="cell blank"></div>`);
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  for (let d = 1; d <= daysInMonth; d++) {
    const s = fmt(new Date(y, m, d));
    const n = openTasks().filter((t) => t.date === s).length;
    cells.push(`<button class="cell ${s === todayStr() ? "today" : ""}" data-act="goto-day" data-date="${s}">
      <span>${d}</span>${n ? `<span class="dot">${n}</span>` : ""}</button>`);
  }
  return `<h2>${cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h2>
    <div class="month">${cells.join("")}</div>
    <p class="hint">Tap a day to open it.</p>`;
}

function render() {
  const upcoming = openTasks().filter((t) => daysUntil(t.date) <= 7).sort(sortTasks);
  app.innerHTML = `
  <header>
    <img src="/icon.svg" alt="" class="logo" />
    <div><h1>Blob Planner</h1><p>Your butler, in your phone.</p></div>
    <button class="ghost" data-act="notify">🔔 Notify</button>
  </header>

  <section class="blob-card">
    <p class="blob-label">Blob says</p>
    <p class="blob-tip">${esc(tip || "Tap Ask Blob for your first move.")}</p>
    <button class="primary" data-act="tip">Ask Blob</button>
  </section>

  ${upcoming.length ? `<section class="card"><h2>Heads up — next 7 days</h2>${taskList(upcoming)}</section>` : ""}

  <nav class="tabs">
    ${["day", "week", "month"].map((v) => `<button class="${view === v ? "active" : ""}" data-act="view" data-view="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join("")}
  </nav>
  <div class="navrow">
    <button class="ghost" data-act="prev">‹ Prev</button>
    <button class="ghost" data-act="today">Today</button>
    <input type="date" id="jump" value="${fmt(cursor)}" />
    <button class="ghost" data-act="next">Next ›</button>
  </div>
  <main class="card">${viewHtml()}</main>

  <section class="card">
    <h2>Add task</h2>
    <form id="add-form">
      <input name="title" required maxlength="120" placeholder="What needs doing?" />
      <div class="row">
        <input name="date" type="date" required value="${fmt(cursor)}" />
        <input name="time" type="time" />
        <select name="priority"><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option></select>
      </div>
      <button class="primary" type="submit">Add</button>
    </form>
  </section>

  <section class="card">
    <h2>Brain dump</h2>
    <p class="hint">Dump everything on your mind. Blob sorts it into tasks.</p>
    <textarea id="dump" rows="4" placeholder="exam friday, buy load tomorrow, capstone defense next week…"></textarea>
    <button class="primary" data-act="dump">Sort with Blob</button>
    ${status ? `<p class="status">${esc(status)}</p>` : ""}
    ${pendingDump?.length ? `<ul class="tasks">${pendingDump.map((t) => `<li class="task"><div class="task-main">
      <span class="task-title">${esc(t.title)}</span>
      <span class="task-meta">${pretty(t.date)}${t.time ? " · " + t.time : ""}</span></div>
      <span class="badge ${t.priority}">${t.priority}</span></li>`).join("")}</ul>
      <div class="row"><button class="primary" data-act="confirm-dump">Add all</button>
      <button class="ghost" data-act="cancel-dump">Cancel</button></div>` : ""}
  </section>

  <footer>Tasks are saved on this device and work offline. Blob's brain (Gemini) needs internet.</footer>`;

  document.getElementById("add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    tasks.push({
      id: crypto.randomUUID(), title: String(f.get("title")).trim(),
      date: String(f.get("date")), time: String(f.get("time") || ""),
      priority: String(f.get("priority")), done: false, createdAt: Date.now(),
    });
    save(); render();
  });
  document.getElementById("jump").addEventListener("change", (e) => {
    if (e.target.value) { cursor = parse(e.target.value); render(); }
  });
}

app.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const { act, id, view: v, date } = btn.dataset;
  if (act === "view") { view = v; render(); }
  else if (act === "prev" || act === "next") {
    const n = act === "next" ? 1 : -1;
    if (view === "day") cursor = addDays(cursor, n);
    else if (view === "week") cursor = addDays(cursor, 7 * n);
    else cursor = new Date(cursor.getFullYear(), cursor.getMonth() + n, 1);
    render();
  }
  else if (act === "today") { cursor = new Date(); render(); }
  else if (act === "goto-day" || act === "add-on") { cursor = parse(date); view = "day"; render(); window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }); }
  else if (act === "toggle") { const t = tasks.find((x) => x.id === id); if (t) t.done = !t.done; save(); render(); }
  else if (act === "delete") { tasks = tasks.filter((x) => x.id !== id); save(); render(); }
  else if (act === "tip") askBlob();
  else if (act === "notify") enableNotifications();
  else if (act === "dump") {
    const text = document.getElementById("dump").value.trim();
    if (text) brainDump(text);
  }
  else if (act === "confirm-dump") {
    pendingDump.forEach((t) => tasks.push({ ...t, id: crypto.randomUUID(), done: false, createdAt: Date.now() }));
    pendingDump = null; status = "Added. Blob has your back."; save(); render();
  }
  else if (act === "cancel-dump") { pendingDump = null; status = ""; render(); }
});

render();
checkReminders();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
