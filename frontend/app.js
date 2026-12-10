/* ReUnite frontend – vanilla JS, no build step */
"use strict";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  lastActivityId: 0,
  matches: [],
  notifications: [],
  stats: {},
};

const AGENT_COLORS = {
  "Intake Agent": "#60a5fa",
  "Vision Agent": "#a78bfa",
  "Matching Agent": "#34d399",
  "Verification Agent": "#fbbf24",
  "Notification Agent": "#f472b6",
  "Recovery Agent": "#2dd4bf",
};

/* ------------------------------------------------ utils */
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || res.statusText || "Request failed");
  return data;
}

function toast(message, type = "info") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function timeAgo(iso) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/* ------------------------------------------------ navigation */
function setTab(name) {
  $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
  if (name === "dashboard") refreshDashboard();
  if (name === "matches") refreshMatches();
  if (name === "activity") pollActivity();
}

$("#tabs").addEventListener("click", (e) => {
  const tab = e.target.closest(".tab");
  if (tab) setTab(tab.dataset.tab);
});

/* ------------------------------------------------ dashboard */
async function refreshDashboard() {
  const [stats, matches] = await Promise.all([api("/api/stats"), api("/api/matches")]);
  state.stats = stats;
  state.matches = matches;

  $("#stats").innerHTML = [
    { v: stats.lost_open, l: "Open lost reports" },
    { v: stats.found_open, l: "Items turned in" },
    { v: stats.matches_pending, l: "Matches awaiting verification", hot: true },
    { v: stats.awaiting_pickup, l: "Ready for pickup", good: true },
    { v: stats.returned, l: "Items reunited", good: true },
  ]
    .map(
      (s) => `<div class="stat ${s.hot ? "hot" : ""} ${s.good ? "good" : ""}">
        <div class="v">${s.v}</div><div class="l">${s.l}</div></div>`
    )
    .join("");

  const recent = matches.slice(0, 3);
  $("#recent-matches").innerHTML = recent.length
    ? recent.map(matchCard).join("")
    : `<p class="muted small">No matches yet. Report an item and the Matching Agent will start scanning.</p>`;

  const pending = stats.matches_pending;
  const badge = $("#match-badge");
  badge.textContent = pending;
  badge.classList.toggle("hidden", !pending);
}

/* ------------------------------------------------ matches */
function breakdownChips(b) {
  const labels = { text: "text", image: "image", category: "category", location: "location", time: "time" };
  return Object.entries(b)
    .map(
      ([k, v]) => `<span class="chip"><span>${labels[k] || k}</span><span class="chip-v">${Math.round(v * 100)}%</span></span>`
    )
    .join("");
}

function matchCard(m) {
  const pct = Math.round(m.score * 100);
  const color = pct >= 70 ? "#34d399" : pct >= 50 ? "#fbbf24" : "#f87171";
  let action = "";
  if (m.status === "proposed") {
    action = `<button class="btn primary small" data-action="verify" data-id="${m.id}">Verify ownership</button>`;
  } else if (m.status === "verified") {
    action = `<button class="btn success small" data-action="claim" data-id="${m.id}">Arrange pickup</button>`;
  } else if (m.status === "claimed") {
    action = `<span class="muted small">Recovered ✓</span>`;
  } else if (m.status === "rejected") {
    action = `<span class="muted small">Not verified</span>`;
  }
  return `<div class="match-card">
    <div class="ring" style="--p:${pct}; --ring-color:${color}"><span>${pct}%</span></div>
    <div class="match-body">
      <div class="pair">
        <div class="pair-item"><span class="pill lost">lost</span>
          <div><strong>${esc(m.lost.title)}</strong>
          <div class="meta">${esc(m.lost.category)} · ${esc(m.lost.location || "location unknown")}</div></div></div>
        <div class="pair-arrow">↔</div>
        <div class="pair-item"><span class="pill found">found</span>
          <div><strong>${esc(m.found.title)}</strong>
          <div class="meta">${esc(m.found.category)} · ${esc(m.found.location || "location unknown")}</div></div></div>
      </div>
      <div class="chips">${breakdownChips(m.breakdown)}</div>
    </div>
    <div class="match-actions"><span class="pill ${m.status}">${m.status}</span>${action}</div>
  </div>`;
}

async function refreshMatches() {
  state.matches = await api("/api/matches");
  $("#matches-list").innerHTML = state.matches.length
    ? state.matches.map(matchCard).join("")
    : `<p class="muted small">No matches yet.</p>`;
}

/* ------------------------------------------------ verification modal */
function openModal(html) {
  $("#modal-root").innerHTML = `<div class="modal-backdrop"><div class="modal">${html}</div></div>`;
}

function closeModal() {
  $("#modal-root").innerHTML = "";
}

$("#modal-root").addEventListener("click", (e) => {
  if (e.target.classList.contains("modal-backdrop") || e.target.closest("[data-close]")) closeModal();
});

async function openVerify(matchId) {
  try {
    const v = await api(`/api/matches/${matchId}/verification`);
    const questions = v.questions
      .map(
        (q, i) => `<label class="field"><span>${esc(q)}</span>
          <input name="q${i}" type="text" placeholder="Your answer..." required /></label>`
      )
      .join("");
    openModal(`
      <div class="modal-head"><h3>Ownership verification</h3><button class="icon-btn" data-close>✕</button></div>
      <p class="muted">Match #${matchId} · Answer what you remember. The Verification Agent grades each answer against the finder's private details.</p>
      <form id="verify-form" data-match="${matchId}">
        ${questions}
        <div class="modal-actions"><button type="submit" class="btn primary">Submit answers</button></div>
      </form>
      <div id="verify-result" class="verify-result"></div>
    `);
  } catch (err) {
    toast(err.message, "error");
  }
}

function renderVerifyResult(matchId, r) {
  const rows = r.results
    .map((q) => {
      const pct = Math.round(q.score * 100);
      const color = pct >= 60 ? "#34d399" : pct >= 35 ? "#fbbf24" : "#f87171";
      return `<div class="vr-row">
        <div class="vr-q">${esc(q.question)}</div>
        <div class="vr-bar"><div style="width:${pct}%; background:${color}"></div></div>
        <div class="vr-meta"><span>Your answer: ${esc(q.answer || "—")}</span><span>${pct}%</span></div>
      </div>`;
    })
    .join("");
  const verdict = r.passed
    ? `<div class="vr-verdict pass">✓ Ownership verified (avg ${Math.round(r.score * 100)}%). You can arrange the pickup.</div>
       <div class="modal-actions"><button class="btn success" data-action="claim" data-id="${matchId}">Arrange pickup</button></div>`
    : `<div class="vr-verdict fail">✕ Could not verify ownership (avg ${Math.round(r.score * 100)}%). Review your answers and try again.</div>
       <div class="modal-actions"><button class="btn ghost" data-action="verify" data-id="${matchId}">Try again</button></div>`;
  $("#verify-result").innerHTML = rows + verdict;
  $("#verify-form").classList.add("hidden");
}

/* ------------------------------------------------ claim */
async function claimMatch(matchId) {
  try {
    const pickup = await api(`/api/matches/${matchId}/claim`, { method: "POST" });
    openModal(`
      <div class="modal-head"><h3>Pickup arranged 🎉</h3><button class="icon-btn" data-close>✕</button></div>
      <div class="pickup-card">
        <div class="muted small">Pickup code</div>
        <div class="pickup-code">${esc(pickup.code)}</div>
        <div class="small">${esc(pickup.location)}</div>
        <div class="muted small" style="margin-top:8px">Bring your student ID. The Recovery Agent has notified both parties.</div>
      </div>
    `);
    toast("Pickup arranged — code sent to both parties", "success");
    refreshMatches();
    refreshDashboard();
    refreshNotifications();
  } catch (err) {
    toast(err.message, "error");
  }
}

/* ------------------------------------------------ delegated actions */
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const id = Number(btn.dataset.id);
  if (btn.dataset.action === "verify") openVerify(id);
  if (btn.dataset.action === "claim") claimMatch(id);
});

document.addEventListener("submit", async (e) => {
  const form = e.target;
  if (form.id !== "verify-form") return;
  e.preventDefault();
  const matchId = Number(form.dataset.match);
  const answers = [...form.querySelectorAll("input")].map((i) => i.value);
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  btn.textContent = "Grading…";
  try {
    const r = await api(`/api/matches/${matchId}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    });
    renderVerifyResult(matchId, r);
    refreshMatches();
    refreshDashboard();
    refreshNotifications();
  } catch (err) {
    toast(err.message, "error");
    btn.disabled = false;
    btn.textContent = "Submit answers";
  }
});

/* ------------------------------------------------ activity feed */
function feedItem(a) {
  const color = AGENT_COLORS[a.agent] || "#94a3b8";
  return `<div class="feed-item level-${a.level}">
    <span class="agent-dot" style="background:${color}"></span>
    <div class="feed-body">
      <div class="feed-meta"><span class="agent-name" style="color:${color}">${esc(a.agent)}</span>
      <span class="feed-time">${timeAgo(a.created_at)}</span></div>
      <div class="feed-msg">${esc(a.message)}</div>
    </div>
  </div>`;
}

function prependFeed(containerId, a, max) {
  const container = $(`#${containerId}`);
  container.insertAdjacentHTML("afterbegin", feedItem(a));
  while (container.children.length > max) container.lastElementChild.remove();
}

async function pollActivity() {
  try {
    const items = await api(`/api/activity?since=${state.lastActivityId}`);
    for (const a of items) {
      state.lastActivityId = Math.max(state.lastActivityId, a.id);
      prependFeed("activity-feed", a, 80);
      prependFeed("activity-full", a, 400);
    }
  } catch {
    /* transient network error – try again on next tick */
  }
}

/* ------------------------------------------------ notifications */
async function refreshNotifications() {
  const list = await api("/api/notifications");
  state.notifications = list;
  const unread = list.filter((n) => !n.read).length;
  const badge = $("#bell-count");
  badge.textContent = unread;
  badge.classList.toggle("hidden", !unread);
  $("#notif-list").innerHTML = list.length
    ? list
        .map(
          (n) => `<div class="notif ${n.read ? "" : "unread"}">
        ${esc(n.message)}<div class="when">${timeAgo(n.created_at)} · ${esc(n.recipient)}</div></div>`
        )
        .join("")
    : `<div class="notif muted">No notifications yet.</div>`;
}

$("#btn-bell").addEventListener("click", (e) => {
  e.stopPropagation();
  $("#notif-panel").classList.toggle("hidden");
});

$("#btn-read-all").addEventListener("click", async () => {
  await api("/api/notifications/read", { method: "POST" });
  refreshNotifications();
});

document.addEventListener("click", (e) => {
  if (!e.target.closest("#notif-panel") && !e.target.closest("#btn-bell")) {
    $("#notif-panel").classList.add("hidden");
  }
});

/* ------------------------------------------------ report forms */
function bindImageInput(input) {
  input.addEventListener("change", () => {
    const hint = input.closest(".field").querySelector(".file-hint");
    hint.textContent = "";
    hint.classList.remove("error");
    const file = input.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      hint.textContent = "That file is larger than 10 MB. Pick a smaller image.";
      hint.classList.add("error");
      input.value = "";
      return;
    }
    hint.textContent = `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB · downscaled before analysis`;
  });
}

$$(".file-input").forEach(bindImageInput);

$$(".report-form").forEach((form) => {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const kind = form.dataset.kind;
    const fd = new FormData(form);
    fd.set("kind", kind);
    if (kind === "found") {
      const details = $$(".hd-row", form)
        .map((row) => ({ question: $(".hd-q", row).value.trim(), answer: $(".hd-a", row).value.trim() }))
        .filter((d) => d.question && d.answer);
      fd.set("hidden_details", JSON.stringify(details));
    }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = "Submitting…";
    try {
      await api("/api/items", { method: "POST", body: fd });
      toast("Report submitted — agents are on it", "success");
      form.reset();
      $$(".file-hint", form).forEach((h) => (h.textContent = ""));
      if (kind === "found") $$(".hd-row input", form).forEach((i) => (i.value = ""));
      setTab("matches");
      pollActivity();
      refreshDashboard();
      refreshMatches();
      refreshNotifications();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Submit report";
    }
  });
});

$("#btn-add-hd").addEventListener("click", () => {
  const row = document.createElement("div");
  row.className = "hd-row";
  row.innerHTML = `<input class="hd-q" placeholder="Question only the owner can answer" />
                   <input class="hd-a" placeholder="Your answer" />`;
  $("#hd-rows").appendChild(row);
});

/* ------------------------------------------------ demo controls */
$("#btn-simulate").addEventListener("click", async () => {
  try {
    await api("/api/demo/simulate", { method: "POST" });
    toast("Simulated a lost report — watch the agents", "success");
    await pollActivity();
    refreshMatches();
    refreshDashboard();
    refreshNotifications();
  } catch (err) {
    toast(err.message, "error");
  }
});

/* ------------------------------------------------ init */
function setDefaultDates() {
  const local = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  $$('input[name="occurred_at"]').forEach((i) => (i.value = local));
}

async function init() {
  setDefaultDates();
  try {
    await Promise.all([refreshDashboard(), refreshMatches(), refreshNotifications()]);
  } catch (err) {
    toast(err.message, "error");
  }
  await pollActivity();
  setInterval(pollActivity, 2500);
  setInterval(refreshNotifications, 10000);
}

init();
