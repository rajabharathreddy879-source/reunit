/* Reunit frontend - vanilla JS single-page app. */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* helpers                                                             */
  /* ------------------------------------------------------------------ */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const viewEl = $('#view');

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const diff = Date.now() - Date.parse(iso);
    const min = Math.round(diff / 60000);
    if (min < 1) return 'just now';
    if (min < 60) return min + 'm ago';
    const h = Math.round(min / 60);
    if (h < 24) return h + 'h ago';
    const d = Math.round(h / 24);
    return d + 'd ago';
  }

  function fmtDate(iso) {
    if (!iso) return '';
    return new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  }

  function pct(n) { return Math.round((n || 0) * 100) + '%'; }

  const CATEGORY_EMOJI = {
    phone: '📱', laptop: '💻', audio: '🎧', bag: '🎒', wallet: '👛', keys: '🔑',
    'id-card': '🪪', bottle: '🥤', clothing: '🧥', umbrella: '☂️', glasses: '👓',
    calculator: '🧮', charger: '🔌', other: '📦'
  };
  const catEmoji = (c) => CATEGORY_EMOJI[c] || '📦';

  const AGENT_COLORS = {
    'Intake Agent': '#0ea5e9', 'Vision Agent': '#8b5cf6', 'Matching Agent': '#f59e0b',
    'Verification Agent': '#10b981', 'Notification Agent': '#ec4899',
    'Recovery Agent': '#14b8a6', 'Orchestrator': '#64748b'
  };

  function agentColor(name) {
    for (const [k, v] of Object.entries(AGENT_COLORS)) if (name.startsWith(k.split(' ')[0])) return v;
    return '#64748b';
  }

  function toast(message, type) {
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = message;
    $('#toast-root').appendChild(el);
    setTimeout(() => el.classList.add('show'), 10);
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, 3400);
  }

  /* ------------------------------------------------------------------ */
  /* api                                                                 */
  /* ------------------------------------------------------------------ */
  async function api(path, options) {
    const res = await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  }
  const getState = () => api('/api/state');
  const postReport = (payload) => api('/api/reports', { method: 'POST', body: JSON.stringify(payload) });
  const postVerify = (id, answers) => api('/api/matches/' + id + '/verify', { method: 'POST', body: JSON.stringify({ answers }) });
  const postConfirm = (id) => api('/api/matches/' + id + '/confirm', { method: 'POST', body: '{}' });
  const postReject = (id) => api('/api/matches/' + id + '/reject', { method: 'POST', body: '{}' });
  const postRead = () => api('/api/notifications/read', { method: 'POST', body: '{}' });
  const postReset = () => api('/api/reset', { method: 'POST', body: '{}' });

  /* ------------------------------------------------------------------ */
  /* state                                                               */
  /* ------------------------------------------------------------------ */
  let S = null;
  let currentRoute = '';

  async function refresh() {
    S = await getState();
    renderBadges();
  }

  function itemById(id) { return S.items.find((i) => i.id === id); }
  function claimFor(matchId) { return S.claims.find((c) => c.matchId === matchId && c.status === 'ready_for_pickup'); }
  function anyClaimFor(matchId) { return S.claims.find((c) => c.matchId === matchId); }

  function renderBadges() {
    if (!S) return;
    const pending = S.matches.filter((m) => m.status === 'pending_verification').length;
    const badge = $('#match-badge');
    badge.hidden = pending === 0;
    badge.textContent = pending;
    const unread = S.notifications.filter((n) => !n.read).length;
    $('#bell-dot').hidden = unread === 0;
    $('#bell-btn').setAttribute('aria-label', unread ? `Notifications (${unread} unread)` : 'Notifications');
    renderNotifications();
  }

  function renderNotifications() {
    const list = $('#notif-list');
    if (!S) return;
    if (!S.notifications.length) {
      list.innerHTML = '<div class="notif-empty">No notifications yet.</div>';
      return;
    }
    list.innerHTML = S.notifications.slice(0, 8).map((n) => `
      <button class="notif-item ${n.read ? '' : 'unread'}" data-match="${escapeHtml(n.matchId || '')}">
        <div class="notif-title">${escapeHtml(n.title)}</div>
        <div class="notif-body">${escapeHtml(n.body)}</div>
        <div class="notif-meta">${escapeHtml(n.user.name)} &middot; ${timeAgo(n.at)}</div>
      </button>`).join('');
  }

  /* ------------------------------------------------------------------ */
  /* router                                                              */
  /* ------------------------------------------------------------------ */
  const routes = {
    '': renderDashboard,
    'matches': renderMatches,
    'items': renderItems,
    'activity': renderActivity,
    'report-lost': () => renderReport('lost'),
    'report-found': () => renderReport('found')
  };

  function navigate() {
    const hash = location.hash.replace(/^#\/?/, '').split('?')[0];
    currentRoute = routes[hash] ? hash : '';
    $$('#nav a').forEach((a) => {
      const active = (a.dataset.route || '') === currentRoute;
      a.classList.toggle('active', active);
      if (active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    $('#notif-panel').hidden = true;
    $('#bell-btn').setAttribute('aria-expanded', 'false');
    (routes[currentRoute] || renderDashboard)();
    window.scrollTo({ top: 0 });
  }

  /* ------------------------------------------------------------------ */
  /* shared components                                                   */
  /* ------------------------------------------------------------------ */
  function scoreRing(score) {
    const r = 26, c = 2 * Math.PI * r;
    const color = score >= 0.8 ? '#0d9488' : score >= 0.65 ? '#d97706' : '#64748b';
    return `
      <div class="ring" role="img" aria-label="${pct(score)} confidence">
        <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
          <circle cx="32" cy="32" r="${r}" fill="none" stroke="#e7e2d9" stroke-width="6"/>
          <circle cx="32" cy="32" r="${r}" fill="none" stroke="${color}" stroke-width="6"
            stroke-dasharray="${(c * score).toFixed(1)} ${c.toFixed(1)}" stroke-linecap="round"
            transform="rotate(-90 32 32)"/>
        </svg>
        <span class="ring-label" aria-hidden="true">${pct(score)}</span>
      </div>`;
  }

  function itemMini(item, tag) {
    if (!item) return '';
    const img = item.image && item.image.dataUrl
      ? `<img class="mini-img" src="${item.image.dataUrl}" alt="" />`
      : item.image && item.image.file
        ? `<img class="mini-img" src="${item.image.file}" alt="" />`
        : `<div class="mini-img emoji">${catEmoji(item.category)}</div>`;
    return `
      <div class="mini-item">
        ${img}
        <div class="mini-body">
          <div class="mini-tag ${item.type}">${tag}</div>
          <div class="mini-title">${escapeHtml(item.title)}</div>
          <div class="mini-meta">${escapeHtml(item.location)} &middot; ${timeAgo(item.occurredAt)}</div>
        </div>
      </div>`;
  }

  function itemCard(item) {
    const img = item.image && item.image.dataUrl
      ? `<img class="card-img" src="${item.image.dataUrl}" alt="" />`
      : item.image && item.image.file
        ? `<img class="card-img" src="${item.image.file}" alt="" />`
        : `<div class="card-img emoji">${catEmoji(item.category)}</div>`;
    return `
      <article class="item-card">
        ${img}
        <div class="item-card-body">
          <div class="chip-row">
            <span class="chip ${item.type}">${item.type === 'lost' ? 'Lost report' : 'Found item'}</span>
            <span class="chip">${escapeHtml(item.category)}</span>
            ${item.status !== 'open' ? `<span class="chip status-${item.status}">${escapeHtml(item.status)}</span>` : ''}
          </div>
          <h2>${escapeHtml(item.title)}</h2>
          <p>${escapeHtml(item.description)}</p>
          <div class="item-meta">
            <span>📍 ${escapeHtml(item.location)}</span>
            <span>🕒 ${timeAgo(item.occurredAt)}</span>
            <span>👤 ${escapeHtml(item.reporter.name)}</span>
          </div>
        </div>
      </article>`;
  }

  function breakdownRows(match) {
    const labels = { text: 'Description', image: 'Image', category: 'Category', location: 'Location', time: 'Time' };
    return Object.entries(labels).map(([key, label]) => {
      const w = match.breakdown.weights[key];
      if (!w) return '';
      const v = match.breakdown.scores[key] || 0;
      return `
        <div class="bd-row">
          <span class="bd-label">${label}</span>
          <div class="bd-track"><div class="bd-fill" style="width:${Math.round(v * 100)}%"></div></div>
          <span class="bd-val">${pct(v)}</span>
          <span class="bd-weight">w ${Math.round(w * 100)}%</span>
        </div>`;
    }).join('');
  }

  function matchCard(match, opts) {
    const lost = itemById(match.lostId);
    const found = itemById(match.foundId);
    const claim = claimFor(match.id) || anyClaimFor(match.id);
    const statusChip = {
      pending_verification: '<span class="chip status-pending">Awaiting verification</span>',
      verified: '<span class="chip status-verified">Verified</span>',
      returned: '<span class="chip status-returned">Returned</span>',
      rejected: '<span class="chip status-rejected">Dismissed</span>'
    }[match.status] || '';

    let actions = '';
    if (match.status === 'pending_verification') {
      actions = `
        <button class="btn btn-primary" data-verify="${match.id}">Verify ownership</button>
        <button class="btn btn-ghost" data-reject="${match.id}">Not mine</button>`;
    } else if (match.status === 'verified' && claim && claim.status === 'ready_for_pickup') {
      actions = `<button class="btn btn-primary" data-confirm="${match.id}">Confirm pickup</button>`;
    }

    const claimPanel = claim && claim.status === 'ready_for_pickup' ? `
      <div class="claim-panel">
        <div class="claim-head">🎫 Pickup ready <span class="claim-code">${escapeHtml(claim.code)}</span></div>
        <div class="claim-grid">
          <div><span class="claim-k">Where</span>${escapeHtml(claim.pickup.location)}</div>
          <div><span class="claim-k">Hours</span>${escapeHtml(claim.pickup.hours)}</div>
          <div class="claim-wide"><span class="claim-k">What to bring</span>${escapeHtml(claim.pickup.instructions)}</div>
        </div>
      </div>` : claim && claim.status === 'returned' ? `
      <div class="claim-panel done">✅ Returned to owner - claim ${escapeHtml(claim.code)} closed.</div>` : '';

    const verification = match.verification ? `
      <div class="verify-note ${match.verification.passed ? 'ok' : 'fail'}">
        ${match.verification.passed ? 'Ownership confirmed' : 'Verification attempt failed'} &middot;
        answer similarity ${pct(match.verification.score)}${match.verification.semantic ? ' &middot; Gemini semantic' : ''}
        ${match.verification.attempts > 1 ? ` &middot; attempt ${match.verification.attempts}` : ''}
      </div>` : '';

    return `
      <article class="match-card">
        <div class="match-top">
          <div class="match-items">
            ${itemMini(lost, 'Lost')}
            <div class="match-link">⇄</div>
            ${itemMini(found, 'Found')}
          </div>
          <div class="match-score">
            ${scoreRing(match.score)}
            <div class="match-status">${statusChip}</div>
          </div>
        </div>
        ${match.breakdown.reasons.length ? `<div class="reason-row">${match.breakdown.reasons.map((r) => `<span class="reason">${escapeHtml(r)}</span>`).join('')}</div>` : ''}
        <div class="bd">${breakdownRows(match)}</div>
        ${verification}
        ${claimPanel}
        ${actions ? `<div class="match-actions">${actions}</div>` : ''}
      </article>`;
  }

  /* ------------------------------------------------------------------ */
  /* view: dashboard                                                     */
  /* ------------------------------------------------------------------ */
  function renderDashboard() {
    const s = S.stats;
    const pipeline = [
      ['Intake', 'normalizes the report', '#0ea5e9'],
      ['Vision', 'fingerprints images', '#8b5cf6'],
      ['Matching', 'scores candidates', '#f59e0b'],
      ['Verification', 'asks ownership questions', '#10b981'],
      ['Notification', 'alerts both sides', '#ec4899'],
      ['Recovery', 'coordinates the hand-off', '#14b8a6']
    ];
    const topMatches = S.matches.slice(0, 2);
    const recentActivity = S.activity.slice(-6).reverse();
    const recentItems = [...S.items].sort((a, b) => Date.parse(b.reportedAt) - Date.parse(a.reportedAt)).slice(0, 4);

    viewEl.innerHTML = `
      <section class="hero">
        <div class="hero-copy">
          <div class="eyebrow">Campus life &middot; multi-agent lost &amp; found</div>
          <h1>Lost something? <em>Reunit finds it.</em></h1>
          <p>Report a lost or found item and six specialized agents go to work: reading your report, fingerprinting photos, scoring matches, verifying ownership and coordinating the hand-off.</p>
          <div class="hero-actions">
            <a class="btn btn-primary btn-lg" href="#/report-lost">Report a lost item</a>
            <a class="btn btn-outline btn-lg" href="#/report-found">I found something</a>
          </div>
        </div>
        <div class="hero-side">
          <div class="hero-stat"><strong>${s.matches}</strong><span>potential matches opened</span></div>
          <div class="hero-stat"><strong>${s.verified}</strong><span>owned verified &amp; claimed</span></div>
          <div class="hero-stat"><strong>${s.returned}</strong><span>items reunited</span></div>
        </div>
      </section>

      <section class="stats-row">
        <div class="stat-card"><span class="stat-num">${s.lost}</span><span class="stat-label">Lost reports</span></div>
        <div class="stat-card"><span class="stat-num">${s.found}</span><span class="stat-label">Found items</span></div>
        <div class="stat-card accent"><span class="stat-num">${s.matches}</span><span class="stat-label">Open matches</span></div>
        <div class="stat-card"><span class="stat-num">${s.returned}</span><span class="stat-label">Returned</span></div>
      </section>

      <section class="panel pipeline">
        <div class="panel-head"><h2>The agent pipeline</h2><span class="panel-sub">every report runs through all six</span></div>
        <div class="pipeline-row">
          ${pipeline.map(([name, role, color], i) => `
            <div class="pipeline-step">
              <div class="pipeline-dot" style="background:${color}"></div>
              <div><strong>${name}</strong><span>${role}</span></div>
              ${i < pipeline.length - 1 ? '<div class="pipeline-arrow">→</div>' : ''}
            </div>`).join('')}
        </div>
      </section>

      <div class="two-col">
        <section class="panel">
          <div class="panel-head"><h2>Latest matches</h2><a class="link-btn" href="#/matches">View all →</a></div>
          ${topMatches.length ? topMatches.map((m) => matchCard(m)).join('') : emptyState('No matches yet', 'Submit a report and the matching agent will compare it against every open item.')}
        </section>
        <section class="panel">
          <div class="panel-head"><h2>Agent activity</h2><a class="link-btn" href="#/activity">Full log →</a></div>
          <div class="activity-list">${recentActivity.map(activityRow).join('')}</div>
        </section>
      </div>

      <section class="panel">
        <div class="panel-head"><h2>Recently reported</h2><a class="link-btn" href="#/items">Browse all →</a></div>
        <div class="items-grid">${recentItems.map(itemCard).join('')}</div>
      </section>
    `;
  }

  function emptyState(title, body) {
    return `<div class="empty"><div class="empty-icon">🗂️</div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(body)}</p></div>`;
  }

  /* ------------------------------------------------------------------ */
  /* view: matches                                                       */
  /* ------------------------------------------------------------------ */
  let matchFilter = 'all';
  function renderMatches() {
    const filters = [['all', 'All'], ['pending_verification', 'Awaiting verification'], ['verified', 'Verified'], ['returned', 'Returned'], ['rejected', 'Dismissed']];
    const list = S.matches.filter((m) => matchFilter === 'all' || m.status === matchFilter);
    viewEl.innerHTML = `
      <section class="page-head">
        <div>
          <h1>Matches</h1>
          <p>Pairs the matching agent connected between lost reports and found items, with the evidence behind each score.</p>
        </div>
      </section>
      <div class="filter-row">
        ${filters.map(([key, label]) => `<button class="filter ${matchFilter === key ? 'active' : ''}" data-filter="${key}" aria-pressed="${matchFilter === key}">${label}${countFor(key) ? ` <span>${countFor(key)}</span>` : ''}</button>`).join('')}
      </div>
      <div class="match-list">
        ${list.length ? list.map((m) => matchCard(m)).join('') : emptyState('Nothing here', 'No matches in this state yet.')}
      </div>
    `;
  }
  function countFor(key) {
    return key === 'all' ? S.matches.length : S.matches.filter((m) => m.status === key).length;
  }

  /* ------------------------------------------------------------------ */
  /* view: items                                                         */
  /* ------------------------------------------------------------------ */
  let itemsTab = 'all';
  let itemsQuery = '';
  function renderItems() {
    const q = itemsQuery.toLowerCase();
    const list = S.items
      .filter((i) => itemsTab === 'all' || i.type === itemsTab)
      .filter((i) => !q || (i.title + ' ' + i.description + ' ' + i.location + ' ' + i.category).toLowerCase().includes(q))
      .sort((a, b) => Date.parse(b.reportedAt) - Date.parse(a.reportedAt));
    viewEl.innerHTML = `
      <section class="page-head">
        <div>
          <h1>Items</h1>
          <p>Every lost report and found submission on campus, newest first.</p>
        </div>
        <input class="search" id="item-search" aria-label="Search items" placeholder="Search items, places, categories…" value="${escapeHtml(itemsQuery)}" />
      </section>
      <div class="filter-row">
        ${[['all', 'All'], ['lost', 'Lost'], ['found', 'Found']].map(([k, l]) => `<button class="filter ${itemsTab === k ? 'active' : ''}" data-itab="${k}" aria-pressed="${itemsTab === k}">${l}</button>`).join('')}
        <span class="filter-count">${list.length} item${list.length === 1 ? '' : 's'}</span>
      </div>
      <div class="items-grid">${list.length ? list.map(itemCard).join('') : emptyState('No items found', 'Try a different search or tab.')}</div>
    `;
    const search = $('#item-search');
    search.addEventListener('input', () => { itemsQuery = search.value; });
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter') renderItems(); });
  }

  /* ------------------------------------------------------------------ */
  /* view: activity                                                      */
  /* ------------------------------------------------------------------ */
  let agentFilter = 'all';
  function activityRow(a) {
    return `
      <div class="activity">
        <span class="activity-dot" style="background:${agentColor(a.agent)}"></span>
        <div class="activity-body">
          <div class="activity-head"><strong>${escapeHtml(a.agent)}</strong><span class="activity-action">${escapeHtml(a.action)}</span><span class="activity-time">${timeAgo(a.at)}</span></div>
          <div class="activity-detail">${escapeHtml(a.detail)}</div>
        </div>
      </div>`;
  }
  function renderActivity() {
    const agents = ['all', ...new Set(S.activity.map((a) => a.agent))];
    const list = [...S.activity].reverse().filter((a) => agentFilter === 'all' || a.agent === agentFilter);
    viewEl.innerHTML = `
      <section class="page-head">
        <div>
          <h1>Agent activity</h1>
          <p>Live trace of the multi-agent workflow: every decision each agent makes is logged here.</p>
        </div>
        <button class="btn btn-ghost" id="reset-demo">Reset demo data</button>
      </section>
      <div class="filter-row">
        ${agents.map((a) => `<button class="filter ${agentFilter === a ? 'active' : ''}" data-agent="${escapeHtml(a)}" aria-pressed="${agentFilter === a}">${a === 'all' ? 'All agents' : escapeHtml(a.replace(' Agent', ''))}</button>`).join('')}
      </div>
      <div class="panel activity-panel">
        <div class="activity-list">${list.length ? list.map(activityRow).join('') : emptyState('No activity', 'Submit a report to wake the agents up.')}</div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* view: report form                                                   */
  /* ------------------------------------------------------------------ */
  const CATEGORIES = ['phone', 'laptop', 'audio', 'bag', 'wallet', 'keys', 'id-card', 'bottle', 'clothing', 'umbrella', 'glasses', 'calculator', 'charger', 'other'];

  function renderReport(type) {
    const isLost = type === 'lost';
    let image = null;

    viewEl.innerHTML = `
      <section class="page-head">
        <div>
          <h1>${isLost ? 'Report a lost item' : 'Submit a found item'}</h1>
          <p>${isLost
            ? 'Tell us what went missing. The agents will compare it against every found item on campus.'
            : 'Thanks for doing the right thing. Details you enter below stay private - they are only used to verify the owner.'}</p>
        </div>
      </section>

      <form class="panel report-form" id="report-form">
        <div class="form-grid">
          <label class="field wide">
            <span>Title</span>
            <input name="title" required maxlength="120" placeholder="${isLost ? 'e.g. Lost my black iPhone' : 'e.g. Black iPhone with cracked screen'}" />
          </label>
          <label class="field wide">
            <span>Description</span>
            <textarea name="description" rows="3" required maxlength="600" placeholder="Brand, model, stickers, what it was with, anything that helps identify it."></textarea>
          </label>
          <label class="field">
            <span>Category</span>
            <select name="category">
              <option value="auto">Auto-detect</option>
              ${CATEGORIES.map((c) => `<option value="${c}">${c}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span>${isLost ? 'Where did you lose it?' : 'Where did you find it?'}</span>
            <input name="location" required maxlength="120" placeholder="e.g. Library - 2nd floor" />
          </label>
          <label class="field">
            <span>${isLost ? 'When did you lose it?' : 'When did you find it?'}</span>
            <input name="occurredAt" type="datetime-local" />
          </label>
          <label class="field">
            <span>Your name</span>
            <input name="name" required maxlength="80" autocomplete="name" value="Demo Student" />
          </label>
          <label class="field">
            <span>Your email</span>
            <input name="email" type="email" required maxlength="120" autocomplete="email" value="demo.student@campus.edu" />
          </label>
          <div class="field wide">
            <span>Photo ${isLost ? '(optional)' : '(optional, but it powers image matching)'}</span>
            <label class="upload" id="upload">
              <input type="file" accept="image/*" id="image-input" class="sr-only" />
              <div class="upload-inner" id="upload-inner">
                <span class="upload-icon">🖼️</span>
                <span><strong>Choose an image</strong> - it is fingerprinted in your browser (dHash + color signature), never uploaded raw.</span>
              </div>
            </label>
            <div id="image-result"></div>
          </div>

          ${isLost ? '' : `
          <div class="field wide hidden-fields">
            <span class="hidden-title">🔒 Private ownership details</span>
            <p class="hint">Only used by the verification agent to check the owner. The person who lost the item never sees these.</p>
            <div class="form-grid inner">
              <label class="field"><span>Main color</span><input name="h-color" maxlength="80" placeholder="e.g. navy blue" /></label>
              <label class="field"><span>Distinguishing marks</span><input name="h-marks" maxlength="200" placeholder="stickers, scratches, initials…" /></label>
              <label class="field"><span>Contents / attached</span><input name="h-contents" maxlength="200" placeholder="what was inside, keychains…" /></label>
            </div>
          </div>`}
        </div>

        <div class="form-actions">
          <button class="btn btn-primary btn-lg" type="submit" id="submit-btn">${isLost ? 'Submit lost report' : 'Submit found item'}</button>
          <span class="form-note">The agents run the moment you submit.</span>
        </div>
      </form>
      <div id="report-result"></div>
    `;

    $('#image-input').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const inner = $('#upload-inner');
      inner.innerHTML = '<span class="spinner"></span> Fingerprinting image…';
      try {
        const result = await window.LFVision.analyzeFile(file);
        image = result;
        $('#upload-inner').innerHTML = `
          <img src="${result.dataUrl}" alt="preview" class="upload-preview" />
          <span class="upload-meta">
            <strong>${escapeHtml(file.name)}</strong>
            <span>${result.fingerprint.dominant.join(', ')} &middot; dHash ${result.fingerprint.dhash.slice(0, 8)}…</span>
            <span class="upload-remove" id="remove-image">Remove</span>
          </span>`;
        $('#remove-image').addEventListener('click', (ev) => {
          ev.preventDefault();
          image = null;
          e.target.value = '';
          $('#upload-inner').innerHTML = '<span class="upload-icon">🖼️</span><span><strong>Choose an image</strong> - it is fingerprinted in your browser (dHash + color signature), never uploaded raw.</span>';
        });
      } catch (err) {
        inner.innerHTML = `<span class="upload-icon">🖼️</span><span>${escapeHtml(err.message)}</span>`;
        image = null;
      }
    });

    $('#report-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const data = new FormData(form);
      const payload = {
        type,
        title: data.get('title'),
        description: data.get('description'),
        category: data.get('category'),
        location: data.get('location'),
        reporter: { name: data.get('name'), email: data.get('email') }
      };
      const when = data.get('occurredAt');
      if (when) payload.occurredAt = new Date(when).toISOString();
      if (image) payload.image = { dataUrl: image.dataUrl, fingerprint: image.fingerprint };
      if (!isLost) {
        const hidden = {};
        if (data.get('h-color')) hidden.color = data.get('h-color');
        if (data.get('h-marks')) hidden.marks = data.get('h-marks');
        if (data.get('h-contents')) hidden.contents = data.get('h-contents');
        if (Object.keys(hidden).length) payload.hidden = hidden;
      }

      const btn = $('#submit-btn');
      btn.disabled = true;
      btn.textContent = 'Agents working…';
      try {
        const result = await postReport(payload);
        await refresh();
        showReportResult(result, type);
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = isLost ? 'Submit lost report' : 'Submit found item';
      }
    });
  }

  function showReportResult(result, type) {
    const matches = result.matches || [];
    $('#report-form').hidden = true;
    $('#report-result').innerHTML = `
      <section class="panel result-panel">
        <div class="result-icon">✅</div>
        <h2 id="report-result-title" tabindex="-1">Report received</h2>
        <p>The agents processed your ${type} report${result.item ? ` for <strong>${escapeHtml(result.item.title)}</strong>` : ''}.</p>
        ${matches.length
          ? `<p>${matches.length === 1 ? 'A potential match was found' : matches.length + ' potential matches were found'}:</p>
             <div class="match-list">${matches.map((m) => matchCard(m)).join('')}</div>`
          : `<p class="muted">No match yet - the agents will compare it against every new report automatically. Check the Matches tab later.</p>`}
        <div class="hero-actions">
          <a class="btn btn-primary" href="#/matches">Go to matches</a>
          <a class="btn btn-outline" href="#/${type === 'lost' ? 'report-lost' : 'report-found'}">Report another</a>
        </div>
      </section>`;
    const heading = $('#report-result-title');
    if (heading) heading.focus();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ------------------------------------------------------------------ */
  /* verification modal                                                  */
  /* ------------------------------------------------------------------ */
  function openVerifyModal(match) {
    const lost = itemById(match.lostId);
    const found = itemById(match.foundId);
    $('#modal-root').innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="verify-title">
          <button class="modal-close" id="modal-close" aria-label="Close">×</button>
          <div class="modal-head">
            <div class="eyebrow">Verification agent${S.ai && S.ai.semanticGrading ? ' · Gemini semantic grading' : ''}</div>
            <h2 id="verify-title">Prove this is yours</h2>
            <p>Answer what you remember about the item. ${escapeHtml(found ? found.reporter.name : 'The finder')} recorded details that only the owner would know.</p>
          </div>
          <div class="modal-match">
            ${itemMini(lost, 'You lost')}
            ${itemMini(found, 'Reported found')}
          </div>
          <form id="verify-form">
            ${match.questions.map((q, i) => `
              <label class="field wide">
                <span>${i + 1}. ${escapeHtml(q.question)}</span>
                <input name="${q.id}" required maxlength="300" autocomplete="off" />
              </label>`).join('')}
            <div class="form-actions">
              <button class="btn btn-primary" type="submit">Submit answers</button>
              <button class="btn btn-ghost" type="button" id="modal-cancel">Cancel</button>
            </div>
          </form>
          <div id="verify-result"></div>
        </div>
      </div>`;

    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const close = () => {
      document.removeEventListener('keydown', onKey);
      $('#modal-root').innerHTML = '';
    };
    document.addEventListener('keydown', onKey);
    const firstInput = $('#verify-form input');
    if (firstInput) firstInput.focus();
    $('#modal-close').addEventListener('click', close);
    $('#modal-cancel').addEventListener('click', close);
    $('#modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'modal-backdrop') close(); });

    $('#verify-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const answers = match.questions.map((q) => ({ questionId: q.id, answer: fd.get(q.id) || '' }));
      try {
        const result = await postVerify(match.id, answers);
        await refresh();
        renderVerifyResult(result, match);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  function renderVerifyResult(result, match) {
    $('#verify-form').hidden = true;
    const v = result.verification;
    const claim = result.claim;
    $('#verify-result').innerHTML = `
      <div class="verify-result ${result.passed ? 'ok' : 'fail'}">
        <div class="result-icon">${result.passed ? '🎉' : '🤔'}</div>
        <h3 id="verify-result-title" tabindex="-1">${result.passed ? 'Ownership confirmed!' : 'Not quite a match'}</h3>
        <p>${result.passed
          ? 'The verification agent confirmed your answers. The recovery agent has prepared your pickup.'
          : 'Your answers did not match the details recorded by the finder. You can try again if you think it is still yours.'}</p>
        <div class="verify-details">
          ${(v.details || []).map((d) => `<div class="verify-line ${d.passed ? 'ok' : 'fail'}">${d.passed ? '✔' : '✘'} ${escapeHtml(d.kind)} - similarity ${pct(d.similarity)}${d.engine === 'gemini' ? ' (semantic)' : ''}</div>`).join('')}
        </div>
        ${claim ? `
          <div class="claim-panel">
            <div class="claim-head">🎫 Pickup ready <span class="claim-code">${escapeHtml(claim.code)}</span></div>
            <div class="claim-grid">
              <div><span class="claim-k">Where</span>${escapeHtml(claim.pickup.location)}</div>
              <div><span class="claim-k">Hours</span>${escapeHtml(claim.pickup.hours)}</div>
              <div class="claim-wide"><span class="claim-k">What to bring</span>${escapeHtml(claim.pickup.instructions)}</div>
            </div>
          </div>` : ''}
        <div class="hero-actions">
          ${result.passed ? '<button class="btn btn-primary" id="modal-done">Done</button>' : '<button class="btn btn-primary" id="modal-retry">Try again</button>'}
        </div>
      </div>`;
    const done = $('#modal-done');
    if (done) done.addEventListener('click', () => { $('#modal-root').innerHTML = ''; navigate(); });
    const retry = $('#modal-retry');
    if (retry) retry.addEventListener('click', () => openVerifyModal(S.matches.find((m) => m.id === match.id) || match));
    const heading = $('#verify-result-title');
    if (heading) heading.focus();
  }

  /* ------------------------------------------------------------------ */
  /* global events                                                       */
  /* ------------------------------------------------------------------ */
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;

    if (t.id === 'bell-btn') {
      const panel = $('#notif-panel');
      panel.hidden = !panel.hidden;
      t.setAttribute('aria-expanded', String(!panel.hidden));
      return;
    }
    if (t.id === 'skip-link') {
      $('#view').focus();
      return;
    }
    if (t.id === 'mark-read') {
      await postRead();
      await refresh();
      return;
    }
    if (t.classList.contains('notif-item')) {
      const matchId = t.dataset.match;
      if (matchId) location.hash = '#/matches';
    }
    if (t.dataset.verify) {
      const match = S.matches.find((m) => m.id === t.dataset.verify);
      if (match) openVerifyModal(match);
      return;
    }
    if (t.dataset.reject) {
      t.disabled = true;
      try {
        await postReject(t.dataset.reject);
        toast('Match dismissed');
        await refresh();
        navigate();
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
    if (t.dataset.confirm) {
      t.disabled = true;
      try {
        await postConfirm(t.dataset.confirm);
        toast('Pickup confirmed - item returned 🎉');
        await refresh();
        navigate();
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
    if (t.dataset.filter) { matchFilter = t.dataset.filter; renderMatches(); return; }
    if (t.dataset.itab) { itemsTab = t.dataset.itab; renderItems(); return; }
    if (t.dataset.agent) { agentFilter = t.dataset.agent; renderActivity(); return; }
    if (t.id === 'reset-demo') {
      await postReset();
      await refresh();
      toast('Demo data reset');
      navigate();
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.bell-wrap') && !$('#notif-panel').hidden) {
      $('#notif-panel').hidden = true;
      $('#bell-btn').setAttribute('aria-expanded', 'false');
    }
  });

  /* ------------------------------------------------------------------ */
  /* boot                                                                */
  /* ------------------------------------------------------------------ */
  window.addEventListener('hashchange', navigate);

  (async function init() {
    try {
      await refresh();
      navigate();
      setInterval(async () => {
        try {
          await refresh();
          if (currentRoute === 'activity') renderActivity();
          if (currentRoute === '' ) renderDashboard();
        } catch (_) { /* offline - keep last state */ }
      }, 6000);
    } catch (err) {
      viewEl.innerHTML = `<div class="panel"><h2>Could not reach the Reunit API</h2><p>${escapeHtml(err.message)}</p><p>Start the server with <code>npm start</code> and reload.</p></div>`;
    }
  })();
})();
