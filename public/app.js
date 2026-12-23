/* Aries India Research clone panel — SPA (vanilla JS, hash router) */
'use strict';

/* ========================================================================
   State & helpers
   ======================================================================== */
const state = {
  token: localStorage.getItem('ap_token') || '',
  user: JSON.parse(localStorage.getItem('ap_user') || 'null'),
  tickerTimer: null,
  ws: null, wsTimer: null, wsQuotes: null, wsStatus: 'off', wsLastMsg: 0, wsRetry: 0,
  branding: null, panelVersion: 0,
};
const PAGE = {};
const FAMILY_ORDER = ['Scalping', 'Option Strategy', 'Pattern', 'Golden Strategy', 'ChartingPlatform'];
const TODAY_STR = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);  // real IST date

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const fmtMoney = (n) => {
  const v = Number(n || 0);
  return (v < 0 ? '-' : '') + '₹' + Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
};
const fmtNum = (n, d = 2) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const shortDT = (s) => (s ? String(s).slice(0, 16) : '—');
const shortDate = (s) => (s ? String(s).slice(0, 10) : '—');
const pnlCls = (v) => (Number(v) >= 0 ? 'pnl-pos' : 'pnl-neg');

const SCALPING_STRATEGIES = ['One Directional', 'Multi Directional', 'Multi_Conditional', 'Fixed Price'];
const OPTION_STRATEGIES = ['LongStrangle', 'ShortStrangle', 'LongStraddle', 'ShortStraddle', 'LongIronButterfly', 'ShortIronButterfly',
  'LongIronCondor', 'ShortIronCondor', 'BearCallSpread', 'BearPutSpread', 'BullCallSpread', 'BullPutSpread', 'BullCallLadder',
  'BearPutLadder', 'CoveredCall', 'CoveredPut', 'LongCollar', 'ShortCollar', 'RatioCallSpread', 'RatioPutSpread', 'ShortShifting',
  'LongShifting', 'ShortFourLegStretegy', 'LongFourLegStretegy'];
const CANDLE_PATTERNS = ['Bullish Engulfing', 'Bearish Engulfing', 'Hammer', 'Shooting Star', 'Morning Star', 'Evening Star', 'Doji', 'Three White Soldiers', 'Three Black Crows'];
const CHART_PATTERNS = ['Double Bottom', 'Double Top', 'Head and Shoulders', 'Inverse Head and Shoulders', 'Ascending Triangle', 'Descending Triangle', 'Bullish Flag', 'Bearish Flag', 'Breakout'];

function toast(msg, type = '') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 320); }, 2800);
}

function openModal(opt) {
  document.getElementById('modal-root').innerHTML = `
    <div class="modal-overlay" onclick="if(event.target===this) closeModal()">
      <div class="modal ${opt.size || ''}">
        <div class="modal-head"><h3>${opt.title || ''}</h3><button class="modal-x" onclick="closeModal()">✕</button></div>
        <div class="modal-body">${opt.body || ''}</div>
        ${opt.footer ? `<div class="modal-foot">${opt.footer}</div>` : ''}
      </div>
    </div>`;
}
function closeModal() { document.getElementById('modal-root').innerHTML = ''; }

function confirmDialog(title, text, onYes, yesLabel = 'Yes, confirm') {
  window.__confirmCb = onYes;
  openModal({
    size: 'modal-sm',
    title: esc(title),
    body: `<p style="font-size:13px;color:#475569;line-height:1.55">${text}</p>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button>
             <button class="btn btn-danger-soft btn-sm" onclick="closeModal(); (window.__confirmCb||function(){})()">${yesLabel}</button>`,
  });
}

function alertDialog(title, text, after) {
  window.__alertAfter = after;
  openModal({
    size: 'modal-sm',
    title: esc(title),
    body: `<p style="font-size:13px;color:#475569;line-height:1.55">${text}</p>`,
    footer: `<button class="btn btn-teal btn-sm" onclick="closeModal(); (window.__alertAfter||function(){})()">OK</button>`,
  });
}

async function api(path, method = 'GET', body = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
  let res;
  try {
    res = await fetch('/backend' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    toast('Network error — is the server running?', 'error');
    return { Status: false, status: false, message: 'Network error' };
  }
  let data = {};
  try { data = await res.json(); } catch (e) { data = {}; }
  if (res.status === 401 && !path.startsWith('/login')) {
    const msg = data.message || 'Session expired';
    if (typeof wsClose === 'function') wsClose();
    state.token = ''; state.user = null;
    localStorage.removeItem('ap_token'); localStorage.removeItem('ap_user');
    clearTicker();
    alertDialog('Logged Out', esc(msg), () => { location.hash = '#/login'; renderLogin(); });
    return null;
  }
  if (res.status === 403 && data && data.code === 'PASSWORD_CHANGE_REQUIRED') {
    if (state.user) { state.user.must_change_password = true; localStorage.setItem('ap_user', JSON.stringify(state.user)); }
    if (location.hash !== '#/user/change-password') {
      toast(data.message || 'You must change your default password before continuing', 'warn');
      location.hash = '#/user/change-password';
    }
    return data;
  }
  if (res.status === 403) toast(data.message || 'Not allowed', 'error');
  return data;
}

/* field builders */
const field = (label, inner, span = '') => `<div class="field ${span}"><label>${label}</label>${inner}</div>`;
const inp = (name, value = '', type = 'text', attrs = '') => `<input name="${name}" id="f-${name}" type="${type}" value="${esc(value)}" ${attrs}>`;
const sel = (name, options, value = '', attrs = '') => `<select name="${name}" id="f-${name}" ${attrs}>${options.map((o) => {
  const val = Array.isArray(o) ? o[0] : o; const lab = Array.isArray(o) ? o[1] : o;
  return `<option value="${esc(val)}" ${String(val) === String(value) ? 'selected' : ''}>${esc(lab)}</option>`;
}).join('')}</select>`;
const txta = (name, value = '') => `<textarea name="${name}" id="f-${name}">${esc(value)}</textarea>`;
const readForm = (selForm) => Object.fromEntries(new FormData($(selForm)).entries());
const statusBadge = (s) => s === 'active' ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-red">Expired</span>';

function filterRows(q, tbodySel) {
  const term = (q || '').toLowerCase().trim();
  $$(tbodySel + ' tr').forEach((tr) => {
    tr.style.display = !term || (tr.dataset.search || '').toLowerCase().includes(term) ? '' : 'none';
  });
}

/* ========================================================================
   Ticker + Shell + Router
   ======================================================================== */
function clearTicker() {
  if (state.tickerTimer) { clearInterval(state.tickerTimer); state.tickerTimer = null; }
  state.tickerSig = '';
}

/* ---- WebSocket quote stream (/ws/quotes) with REST fallback ---- */
function wsAlive() {
  return !!(state.ws && state.ws.readyState === 1 && state.wsQuotes && (Date.now() - state.wsLastMsg) < 6000);
}
function wsUpdateBadges() {
  const b = document.getElementById('mkt-ws-badge');
  if (b) {
    const alive = wsAlive();
    b.className = 'badge ' + (alive ? 'badge-green' : (state.wsStatus === 'connecting' ? 'badge-amber' : 'badge-gray'));
    b.innerHTML = alive ? '<span class="live-dot" style="margin-right:3px"></span>WS STREAM · 1s' : (state.wsStatus === 'connecting' ? 'WS connecting…' : 'WS offline (REST fallback)');
    b.title = alive ? 'Streaming quotes over WebSocket (' + (state.wsQuotes.count || 0) + ' indices, updated ' + (state.wsQuotes.ts || '') + ' IST)' : 'WebSocket stream not connected — REST polling every 2s is used instead';
  }
}
function wsClose() {
  if (state.wsTimer) { clearTimeout(state.wsTimer); state.wsTimer = null; }
  const ws = state.ws;
  state.ws = null; state.wsStatus = 'off'; state.wsQuotes = null; state.wsLastMsg = 0; state.wsRetry = 0;
  if (ws) {
    try { ws.onopen = null; ws.onmessage = null; ws.onclose = null; ws.onerror = null; ws.close(); } catch (e) { /* ignore */ }
  }
  wsUpdateBadges();
}
function wsConnect() {
  if (!state.token) return;
  if (state.ws && (state.ws.readyState === 0 || state.ws.readyState === 1)) return;
  if (state.wsTimer) { clearTimeout(state.wsTimer); state.wsTimer = null; }
  let ws;
  try {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(proto + location.host + '/ws/quotes');
  } catch (e) { state.wsStatus = 'off'; return; }
  state.ws = ws; state.wsStatus = 'connecting'; wsUpdateBadges();
  ws.onopen = () => {
    if (state.ws !== ws) return;
    state.wsStatus = 'open'; state.wsRetry = 0; wsUpdateBadges();
  };
  ws.onmessage = (ev) => {
    if (state.ws !== ws) return;
    try {
      const m = JSON.parse(ev.data);
      if (m && m.type === 'quotes') wsHandleQuotes(m);
    } catch (e) { /* ignore malformed frame */ }
  };
  ws.onclose = () => {
    if (state.ws === ws) { state.ws = null; state.wsStatus = 'off'; }
    wsUpdateBadges();
    if (state.token) {
      const delay = Math.min(5000, 1000 + (state.wsRetry++) * 700);
      state.wsTimer = setTimeout(() => { state.wsTimer = null; wsConnect(); }, delay);
    }
  };
  ws.onerror = () => { try { ws.close(); } catch (e) { /* ignore */ } };
}
function wsHandleQuotes(d) {
  state.wsQuotes = d; state.wsLastMsg = Date.now();
  applyTickerData({ prices: d.ticker || [] });
  wsApplyMarket(d);
  wsUpdateBadges();
  try { panelPushCheck(d); } catch (e) { /* ignore */ }
  try {
    if (PAGE.panelUi && location.hash.includes('/pannel')) {
      const b = document.getElementById('panel-push-badge'); if (b && wsAlive()) { b.className = 'badge badge-green'; b.textContent = '⚡ Live panel push ON (WebSocket)'; }
    }
  } catch (e) { /* ignore */ }
}
function wsApplyMarket(d) {
  const m = PAGE.mkt;
  if (!m || !m.data || m.sim) return;
  if (!location.hash.includes('/market')) return;
  const live = {};
  (d.prices || []).forEach((p) => { live[p.symbol] = p; });
  (m.data.indices || []).forEach((x) => {
    const q = live[x.symbol];
    if (!q || q.price == null) return;
    x.price = q.price; x.change = q.change; x.change_pct = q.change_pct;
    if (q.open != null) x.open = q.open;
    if (q.high != null) x.high = q.high;
    if (q.low != null) x.low = q.low;
    if (q.prev_close != null) x.prev_close = q.prev_close;
  });
  m.data.ws_stream = { ts: d.ts, market_open: d.market_open, count: d.count };
  if (typeof mktApplySnapshot === 'function' && typeof mktUpdateDom === 'function' && typeof mktViewIndices === 'function') {
    mktApplySnapshot();
    mktUpdateDom();
  }
}

function applyTickerData(d) {
  const el = document.getElementById('ticker');
  if (!el || !d || !d.prices || !d.prices.length) return;
  const list = d.prices.slice(0, 14);
  const sig = list.map((p) => p.symbol).join('|');
  if (state.tickerSig === sig && el.querySelector('.ticker-track')) {
    list.forEach((p) => {
      const up = Number(p.change_pct) >= 0;
      el.querySelectorAll('.ticker-chip').forEach((ch) => {
        if (ch.getAttribute('data-sym') !== p.symbol) return;
        ch.classList.toggle('down', !up);
        ch.classList.toggle('up', up);
        const px = ch.querySelector('.px');
        const newTxt = fmtNum(p.price, 2);
        if (px && px.textContent !== newTxt) {
          const oldNum = Number(String(px.textContent).replace(/,/g, ''));
          const newNum = Number(p.price);
          ch.classList.remove('tick-up', 'tick-down');
          void ch.offsetWidth;
          ch.classList.add(newNum >= oldNum ? 'tick-up' : 'tick-down');
          setTimeout(() => ch.classList.remove('tick-up', 'tick-down'), 950);
          px.textContent = newTxt;
        }
        const cg = ch.querySelector('.chg'); if (cg) cg.textContent = (Number(p.change ?? 0) >= 0 ? '+' : '') + fmtNum(p.change ?? 0, 2);
        const pc = ch.querySelector('.pct'); if (pc) pc.textContent = (up ? '+' : '') + Number(p.change_pct).toFixed(2) + '%';
      });
    });
    return;
  }
  state.tickerSig = sig;
  const chip = (p) => {
    const up = Number(p.change_pct) >= 0;
    return `<span class="ticker-chip ${up ? 'up' : 'down'}" data-sym="${esc(p.symbol)}" onclick="location.hash=go('market')" title="${esc(p.symbol)} - live NSE · streaming via WebSocket">
      <span>${esc(p.short || p.symbol)}</span><span class="px">${fmtNum(p.price, 2)}</span>
      <span class="chg">${Number(p.change ?? 0) >= 0 ? '+' : ''}${fmtNum(p.change ?? 0, 2)}</span>
      <span class="pct">${up ? '+' : ''}${Number(p.change_pct).toFixed(2)}%</span></span>`;
  };
  const one = list.map(chip).join('');
  el.innerHTML = `<div class="ticker-track"><div class="ticker-group">${one}</div><div class="ticker-group">${one}</div></div>`;
}
async function refreshTicker() {
  if (wsAlive()) return; /* WebSocket stream is pushing quotes every ~1s */
  try {
    const r = await fetch('/backend/liveprices');
    const d = await r.json();
    applyTickerData(d);
  } catch (e) { /* ignore */ }
}
function startTicker() {
  clearTicker(); refreshTicker(); state.tickerTimer = setInterval(refreshTicker, 2000);
}

const MENUS = {
  admin: [
    { path: '#/admin/dashboard', label: 'Dashboard', ic: '◈' },
    { header: 'USERS' },
    { path: '#/admin/clientservice', label: 'Clients', ic: '👥' },
    { path: '#/admin/clientip', label: 'Client IP', ic: '🛡' },
    { path: '#/admin/allSubadmin', label: 'Subadmins', ic: '👤' },
    { header: 'TRADING' },
    { path: '#/admin/market', label: 'Live Market', ic: '📈' },
    { path: '#/admin/engine', label: 'Engine Worker', ic: '⚙' },
    { path: '#/admin/strategy-today', label: 'Strategy Today', ic: '📌' },
    { path: '#/admin/tradehistory', label: 'Trade History', ic: '🕘' },
    { path: '#/admin/trade-response', label: 'Trade Response', ic: '⇄' },
    { path: '#/admin/OrderBookReconciliation', label: 'Reconciliation', ic: '⚖' },
    { path: '#/admin/signals', label: 'Signals', ic: '⚡' },
    { path: '#/admin/admin-trades', label: 'Admin Trades', ic: '📡' },
    { path: '#/admin/broker-info', label: 'Broker Accounts', ic: '🔑' },
    { path: '#/broker-guides', label: 'Broker Guides', ic: '📘' },
    { header: 'AUTOMATION' },
    { path: '#/admin/strategygroup', label: 'Strategy Bot', ic: '💡' },
    { path: '#/admin/Strategy-tag', label: 'Strategy Tag', ic: '🏷' },
    { path: '#/admin/pannel', label: 'Panel Track', ic: '▦' },
    { path: '#/admin/allplan', label: 'Plans', ic: '📄' },
    { header: 'TOOLS' },
    { path: '#/admin/backtest', label: 'Backtest', ic: '📊' },
    { path: '#/admin/option-chain', label: 'Option Chain', ic: '⛓' },
    { path: '#/admin/analytics', label: 'Trade Analytics', ic: '📈' },
    { path: '#/admin/reports', label: 'Reports & Logs', ic: '🗂' },
    { path: '#/admin/ai-research', label: 'AI Research', ic: '🤖' },
    { header: 'SUPPORT' },
    { path: '#/admin/Coupon', label: 'Coupons', ic: '🎟' },
    { path: '#/admin/qa', label: 'Q&A / Bugs', ic: '❓' },
    { path: '#/admin/tickets', label: 'Tickets', ic: '🛠' },
    { path: '#/admin/release-updates', label: 'Release & Updates', ic: '🔔' },
    { header: 'SYSTEM' },
    { path: '#/admin/branding', label: 'Branding & Themes', ic: '🎨' },
    { path: '#/admin/system', label: 'System & SMTP', ic: '⚙' },
  ],
  superadmin: [
    { path: '#/superadmin/dashboard', label: 'Dashboard', ic: '◈' },
    { header: 'RESELLER CONTROL' },
    { path: '#/superadmin/admins', label: 'Manage Admins', ic: '👤' },
    { path: '#/superadmin/offers', label: 'Admin Offers', ic: '🎁' },
    { path: '#/superadmin/amounts', label: 'All Amount Details', ic: '💰' },
    { path: '#/superadmin/panels', label: 'All Panel Count', ic: '▦' },
    { path: '#/superadmin/client-update', label: 'Update Client Details', ic: '✏️' },
    { path: '#/superadmin/broker-responses', label: 'Broker Response', ic: '🧾' },
    { path: '#/superadmin/api-info', label: 'API Create Info', ic: '🔌' },
    { path: '#/broker-guides', label: 'Broker Guides', ic: '📘' },
    { path: '#/superadmin/permissions', label: 'Admin Permissions', ic: '🛡' },
    { header: 'PLATFORM' },
    { path: '#/admin/signals', label: 'Signals', ic: '⚡' },
    { path: '#/admin/admin-trades', label: 'Admin Trades', ic: '📡' },
    { path: '#/admin/analytics', label: 'Trade Analytics', ic: '📊' },
    { path: '#/admin/option-chain', label: 'Option Chain', ic: '⛓' },
    { path: '#/admin/engine', label: 'Engine Worker', ic: '⚙' },
    { path: '#/admin/reports', label: 'Reports & Logs', ic: '🗂' },
    { path: '#/admin/qa', label: 'Q&A / Bugs', ic: '❓' },
    { path: '#/admin/branding', label: 'Branding & Themes', ic: '🎨' },
    { path: '#/admin/system', label: 'System & SMTP', ic: '⚙' },
  ],
  subadmin: [
    { path: '#/subadmin/dashboard', label: 'Dashboard', ic: '◈' },
    { header: 'USERS' },
    { path: '#/subadmin/allclient', label: 'Clients', ic: '👥' },
    { path: '#/subadmin/clientip', label: 'Client IP', ic: '🛡' },
    { header: 'TRADING' },
    { path: '#/subadmin/market', label: 'Live Market', ic: '📈' },
    { path: '#/subadmin/option-chain', label: 'Option Chain', ic: '⛓' },
    { path: '#/subadmin/trade-history', label: 'Trade History', ic: '🕘' },
    { path: '#/subadmin/trade-response', label: 'Trade Response', ic: '⇄' },
    { path: '#/broker-guides', label: 'Broker Guides', ic: '📘' },
    { header: 'AUTOMATION' },
    { path: '#/subadmin/groups', label: 'Strategy Bot', ic: '💡' },
    { path: '#/subadmin/pannel', label: 'Panel Track', ic: '▦' },
    { path: '#/subadmin/AllPlan', label: 'All Plan', ic: '📄' },
    { header: 'SUPPORT' },
    { path: '#/subadmin/qa', label: 'Q&A / Bugs', ic: '❓' },
    { path: '#/subadmin/tickets', label: 'Tickets', ic: '🛠' },
    { path: '#/subadmin/release-updates', label: 'Release & Updates', ic: '🔔' },
  ],
  user: [
    { path: '#/user/dashboard', label: 'Dashboard', ic: '◈' },
    { header: 'TRADING' },
    { path: '#/user/market', label: 'Live Market', ic: '📈' },
    { path: '#/user/option-chain', label: 'Option Chain', ic: '⛓' },
    { path: '#/broker-guides', label: 'Broker Guides', ic: '📘' },
    { path: '#/user/positions', label: 'Positions', ic: '📂' },
    { path: '#/user/admin-trades', label: 'Admin Trades', ic: '📡' },
    { path: '#/user/tradehistory', label: 'Trade History', ic: '🕘' },
    { path: '#/user/traderesponse', label: 'Trade Response', ic: '⇄' },
    { path: '#/user/profitandloss', label: 'Net P&L', ic: '₹' },
    { header: 'AUTOMATION' },
    { path: '#/user/StrategyTag', label: 'Strategy Tag', ic: '🏷' },
    { path: '#/user/all/plan', label: 'Plans', ic: '📄' },
    { path: '#/user/pannel', label: 'Panel Track', ic: '▦' },
    { header: 'TOOLS' },
    { path: '#/user/backtest', label: 'Backtest', ic: '📊' },
    { header: 'ACCOUNT' },
    { path: '#/user/profile', label: 'My Profile', ic: '👤' },
    { path: '#/user/edit-profile', label: 'Edit Profile', ic: '✏️' },
    { path: '#/user/change-password', label: 'Change Password', ic: '🔒' },
    { path: '#/forgot-password', label: 'Forgot Password', ic: '🔑' },
    { path: '#/user/service-report', label: 'Service Report', ic: '📋' },
    { path: '#/user/script-logs', label: 'User Script Logs', ic: '📜' },
    { path: '#/user/transaction-requests', label: 'Transaction Requests', ic: '💸' },
    { path: '#/user/copy-trading', label: 'Copy Trading', ic: '📡' },
    { path: '#/user/master-account', label: 'Master Account', ic: '🏆' },
    { path: '#/user/my-funds', label: 'My Funds', ic: '💰' },
    { header: 'SUPPORT' },
    { path: '#/user/qa', label: 'Q&A / Bugs', ic: '❓' },
    { path: '#/user/subscribe', label: 'Subscription', ic: '💳' },
    { path: '#/user/discription', label: 'Description', ic: '📄' },
    { path: '#/user/tickets', label: 'Tickets', ic: '🛠' },
    { path: '#/user/release-updates', label: 'Release & Updates', ic: '🔔' },
  ],
};

const ROLE_ROUTE = {
  market: { admin: '#/admin/market', subadmin: '#/subadmin/market', user: '#/user/market' },
  clients: { admin: '#/admin/clientservice', subadmin: '#/subadmin/allclient' },
  clientip: { admin: '#/admin/clientip', subadmin: '#/subadmin/clientip' },
  tradehistory: { admin: '#/admin/tradehistory', subadmin: '#/subadmin/trade-history', user: '#/user/tradehistory' },
  traderesponse: { admin: '#/admin/trade-response', subadmin: '#/subadmin/trade-response', user: '#/user/traderesponse' },
  strategygroup: { admin: '#/admin/strategygroup', subadmin: '#/subadmin/groups' },
  pannel: { admin: '#/admin/pannel', subadmin: '#/subadmin/pannel', user: '#/user/pannel' },
  plans: { admin: '#/admin/allplan', subadmin: '#/subadmin/AllPlan', user: '#/user/all/plan' },
  tickets: { admin: '#/admin/tickets', subadmin: '#/subadmin/tickets', user: '#/user/tickets' },
  updates: { admin: '#/admin/release-updates', subadmin: '#/subadmin/release-updates', user: '#/user/release-updates' },
  dashboard: { admin: '#/admin/dashboard', subadmin: '#/subadmin/dashboard', user: '#/user/dashboard' },
};
const go = (key) => (ROLE_ROUTE[key] || {})[state.user.role] || '#/login';

function renderShell(activeHash, contentHtml) {
  const u = state.user || {};
  const role = u.role || 'user';
  const brand = currentBranding();
  const initial = (u.name || u.username || 'U').trim().charAt(0).toUpperCase();
  let menu = MENUS[role] || [];
  if (u.must_change_password) {
    menu = [
      { path: '#/user/change-password', label: 'Change Password', ic: '🔒' },
    ];
  } else if (role === 'user' && u.subscription_required) {
    menu = [
      { path: '#/user/subscribe', label: 'Subscription', ic: '💳' },
      { header: 'SUPPORT' },
      { path: '#/user/tickets', label: 'Tickets', ic: '🛠' },
      { path: '#/user/release-updates', label: 'Release & Updates', ic: '🔔' },
    ];
  }
  const items = menu.map((m) => m.header
    ? `<div class="menu-header">${m.header}</div>`
    : `<a class="menu-link ${activeHash === m.path ? 'active' : ''}" href="${m.path}"><span class="ic">${m.ic}</span><span>${m.label}</span></a>`).join('');
  document.getElementById('app').innerHTML = `
   <div class="app-shell">
     <aside class="sidebar">
       <div class="sidebar-logo">
         <div class="brand-logo" data-brand-logo>${brandLogoHtml(brand)}</div>
         <div><div class="nm" data-brand-name>${esc(brand.company_name)}</div><div class="tg">${role === 'superadmin' ? 'SuperAdmin Panel' : role === 'admin' ? 'Admin Panel' : role === 'subadmin' ? 'SubAdmin Panel' : 'Client Panel'}</div></div>
       </div>
       <nav class="sidebar-menu">${items}</nav>
       <div class="sidebar-foot">
         <div class="sidebar-user">
           <div class="avatar">${esc(initial)}</div>
           <div><div class="un">${esc(u.name || u.username)}</div><div class="ur">${esc(role)}</div></div>
         </div>
         <button class="btn btn-outline btn-sm btn-block" onclick="logout()">Logout</button>
       </div>
     </aside>
     <div class="main-wrap">
       <header class="topbar">
         <button class="hamburger" onclick="document.body.classList.toggle('sidebar-open')">☰</button>
         <div class="ticker" id="ticker"></div>
         <div class="topbar-actions">
           ${liveToggleHtml()}
           <button class="icon-btn" title="Broker / Demat Connection Guides (PDF)" onclick="location.hash='#/broker-guides'">📘</button>
           ${canManageBrokerKeys() ? '<button class="icon-btn" title="Set API Key — Connect Demat / Broker" onclick="openBrokerModal()">🔑</button>' : ''}
           <button class="icon-btn" title="Ticket" onclick="location.hash='${go('tickets')}'">🎫</button>
           <button class="icon-btn alt" title="Data Start" onclick="openDataStart()">🟢</button>
           <button class="icon-btn" title="Wallet" onclick="openWallet()">💳</button>
           <button class="icon-btn" title="Announcements & Updates" onclick="openAnnouncements()">🔔</button>
           <div class="top-user">
             <div class="avatar">${esc(initial)}</div>
             <div><div class="un" style="font-size:12px;font-weight:700">${esc(u.name || u.username)}</div><div class="ur" style="font-size:10.5px;color:#64748b;text-transform:capitalize">${esc(role)}</div></div>
           </div>
           <button class="btn-logout-top" onclick="logout()">Logout</button>
         </div>
       </header>
       <main class="page-content" id="page">${contentHtml}</main>
     </div>
   </div>`;
  window.scrollTo(0, 0);
  startTicker();
  wsConnect();
  if (!u.must_change_password) refreshBrokerTopbar();
}

function homeFor(role) {
  return ({ superadmin: '#/superadmin/dashboard', admin: '#/admin/dashboard', subadmin: '#/subadmin/dashboard', user: '#/user/dashboard' })[role] || '#/login';
}

/* ========================================================================
   Login / logout
   ======================================================================== */
/* Password show/hide (eye) toggle — used by login, signup and password forms */
const PW_EYE_ICON = `<svg class="eye-open" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 12S5.6 5 12 5s10.2 7 10.2 7-3.8 7-10.2 7S1.8 12 1.8 12z"/><circle cx="12" cy="12" r="3.2"/></svg><svg class="eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.2A10.9 10.9 0 0 1 12 5c6.4 0 10.2 7 10.2 7a19 19 0 0 1-3.4 4.2"/><path d="M6.3 6.3A19.4 19.4 0 0 0 1.8 12S5.6 19 12 19a10.8 10.8 0 0 0 4.1-.8"/><path d="M9.9 9.9a3.2 3.2 0 0 0 4.4 4.4"/></svg>`;

function pwInput(id, attrs) {
  return `<div class="pw-wrap"><input id="${id}" type="password" ${attrs || ''}><button type="button" class="pw-eye" onclick="togglePwVisibility('${id}', this)" aria-label="Show password" title="Show password">${PW_EYE_ICON}</button></div>`;
}

function togglePwVisibility(id, btn) {
  const inp = document.getElementById(id);
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  if (btn) {
    btn.classList.toggle('on', show);
    const lbl = show ? 'Hide password' : 'Show password';
    btn.setAttribute('aria-label', lbl);
    btn.setAttribute('title', lbl);
  }
  try {
    inp.focus({ preventScroll: true });
    const n = inp.value.length;
    inp.setSelectionRange(n, n);
  } catch (e) { /* ignore */ }
}

function renderLogin() {
  wsClose();
  clearTicker();
  document.getElementById('app').innerHTML = `
   <div class="login-page">
     <div class="login-left">
       <div class="brand-row"><div class="brand-logo" data-brand-logo>${brandLogoHtml(currentBranding())}</div>
         <div><div class="brand-name" data-brand-name>${esc(currentBranding().company_name)}</div><div class="brand-sub">Algo Trading Panel</div></div></div>
       <div>
         <span class="login-hero-badge">STRATEGY · AUTOMATION · BACKTEST</span>
         <h1>Trade smarter.<br/>Automate every strategy.</h1>
         <p class="login-lead">One control panel for Admins, SubAdmins and Clients — build strategy bots, allot plans, watch live signals, track every trade and analyse P&amp;L.</p>
         <div class="login-features">
           <div class="login-feature"><b>Strategy Bot</b>Scalping, Option, Pattern, Golden &amp; Charting scripts</div>
           <div class="login-feature"><b>Live Market</b>NIFTY, BANKNIFTY &amp; FINNIFTY ticker with WebSocket quotes</div>
           <div class="login-feature"><b>Trade History</b>Per-family tabs, filters, PnL analytics &amp; exports</div>
           <div class="login-feature"><b>Roles</b>Admin, SubAdmin and User panels with scoped data</div>
         </div>
       </div>
       <div style="font-size:11px;color:#94a3b8">© 2026 <span data-brand-name>${esc(currentBranding().company_name)}</span> · All rights reserved</div>
     </div>
     <div class="login-right">
       <div class="login-card">
         <div id="login-box">
         <h2>Welcome back</h2>
         <div class="sub">Sign in to your control panel</div>
         <div id="login-error" class="login-error hidden"></div>
         <form id="login-form">
           <div class="field" style="margin-bottom:14px"><label>Username</label>
             <input id="li-user" placeholder="Enter username" autocomplete="username" required></div>
           <div class="field" style="margin-bottom:16px"><label>Password</label>
             ${pwInput('li-pass', 'placeholder="Enter password" autocomplete="current-password" required')}</div>
           <button class="btn btn-teal" type="submit" id="li-btn" style="width:100%;padding:11px;font-size:14px">Sign In</button>
         </form>
         <div class="login-switch">New here? <a href="javascript:void(0)" onclick="toggleSignup(true)">Create account &amp; choose a plan</a></div>
         <div class="login-switch" style="margin-top:7px"><a href="javascript:void(0)" onclick="openForgotPassword()">🔑 Forgot password?</a></div>
         </div>
         <div id="signup-box" class="hidden">
           <h2>Create account</h2>
           <div class="sub">Sign up, choose a plan and activate your subscription</div>
           <div id="signup-error" class="login-error hidden"></div>
           <form id="signup-form">
             <div class="field" style="margin-bottom:10px"><label>Full name</label><input id="su-name" placeholder="Your name" autocomplete="name"></div>
             <div class="field" style="margin-bottom:10px"><label>Username *</label><input id="su-user" placeholder="Choose a username" autocomplete="username" required></div>
             <div class="field" style="margin-bottom:10px"><label>Password *</label>${pwInput('su-pass', 'placeholder="Min 8 chars (letters + numbers)" autocomplete="new-password" required')}</div>
             <div class="form-grid" style="gap:10px">
               <div class="field"><label>Email</label><input id="su-email" type="email" placeholder="you@email.com"></div>
               <div class="field"><label>Phone</label><input id="su-phone" placeholder="Mobile number"></div>
             </div>
             <div class="field" style="margin:10px 0 14px"><label>Choose your plan *</label><select id="su-plan" required><option value="">Loading plans…</option></select></div>
             <button class="btn btn-teal" type="submit" id="su-btn" style="width:100%;padding:11px;font-size:14px">Create Account &amp; Continue</button>
           </form>
           <div class="login-switch">Already have an account? <a href="javascript:void(0)" onclick="toggleSignup(false)">Sign In</a></div>
         </div>
         <div class="login-foot"><span data-brand-name>${esc(currentBranding().company_name)}</span> · SuperAdmin / Admin / SubAdmin / User</div>
       </div>
     </div>
   </div>`;
  $('#login-form').addEventListener('submit', doLogin);
  $('#signup-form').addEventListener('submit', doSignup);
}
function fillLogin(u, p) { $('#li-user').value = u; $('#li-pass').value = p; }

let _clientIpPromise = null;
function clientIpLookup() {
  try {
    const c = sessionStorage.getItem('ap_client_ip');
    if (c && /^[0-9a-fA-F:.]+$/.test(c) && (c.indexOf('.') >= 0 || c.indexOf(':') >= 0)) return Promise.resolve(c);
  } catch (e) { /* ignore */ }
  if (_clientIpPromise) return _clientIpPromise;
  const sources = [
    ['https://api.ipify.org?format=json', (d) => d && d.ip],
    ['https://api64.ipify.org?format=json', (d) => d && d.ip],
    ['https://ipapi.co/json/', (d) => d && d.ip],
  ];
  _clientIpPromise = (async () => {
    for (const src of sources) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 2500);
        const res = await fetch(src[0], { signal: ctrl.signal, headers: { Accept: 'application/json' }, cache: 'no-store' });
        clearTimeout(t);
        if (!res.ok) continue;
        const ip = String(src[1](await res.json()) || '').trim();
        if (ip && /^[0-9a-fA-F:.]+$/.test(ip) && (ip.indexOf('.') >= 0 || ip.indexOf(':') >= 0)) {
          try { sessionStorage.setItem('ap_client_ip', ip); } catch (e) { /* ignore */ }
          return ip;
        }
      } catch (e) { /* try next provider */ }
    }
    return '';
  })().finally(() => { _clientIpPromise = null; });
  return _clientIpPromise;
}

async function doLogin(e) {
  e.preventDefault();
  const errEl = $('#login-error'); errEl.classList.add('hidden');
  const btn = $('#li-btn'); btn.disabled = true; btn.textContent = 'Signing in...';
  const ip = await clientIpLookup().catch(() => '');
  const d = await api('/login', 'POST', { Username: $('#li-user').value.trim(), ip, password: $('#li-pass').value });
  btn.disabled = false; btn.textContent = 'Sign In';
  if (d && (d.Status || d.status)) {
    PAGE_tradeReset();
    state.token = d.token; state.user = d.user;
    localStorage.setItem('ap_token', d.token);
    localStorage.setItem('ap_user', JSON.stringify(d.user));
    toast('Login Successful!', 'success');
    if (typeof acctRememberLogin === 'function') acctRememberLogin(d);
    if (d.user && d.user.must_change_password) {
      toast('Set a new password to continue', 'warn');
      if (location.hash === '#/user/change-password') route(); else location.hash = '#/user/change-password';
      return;
    }
    const target = (d.user.role === 'user' && d.user.subscription_required) ? '#/user/subscribe' : homeFor(d.user.role);
    if (location.hash === target) route(); else location.hash = target;
  } else {
    errEl.textContent = (d && d.message) || 'Invalid credentials';
    errEl.classList.remove('hidden');
  }
}

async function logout() {
  try { await api('/logout', 'POST', {}); } catch (e) { /* ignore */ }
  wsClose();
  localStorage.removeItem('ap_token'); localStorage.removeItem('ap_user');
  state.token = ''; state.user = null; clearTicker();
  PAGE_tradeReset();
  location.hash = '#/login';
  renderLogin();
}
function PAGE_tradeReset() { delete PAGE.th; delete PAGE.sb; delete PAGE.ud; delete PAGE.cl; delete PAGE.bt; if (PAGE.oc && PAGE.oc.timer) { clearInterval(PAGE.oc.timer); PAGE.oc.timer = null; } delete PAGE.oc; if (typeof mktStopTimers === 'function') mktStopTimers(); delete PAGE.mkt; if (typeof aiStopTimers === 'function') aiStopTimers(); delete PAGE.ai; if (typeof engStopTimer === 'function') engStopTimer(); delete PAGE.eng; if (typeof posStopTimer === 'function') posStopTimer(); delete PAGE.pos; if (typeof panelStopTimer === 'function') panelStopTimer(); delete PAGE.panelUi; delete PAGE.panels; delete PAGE.rec; delete PAGE.an; delete PAGE.rep; delete PAGE.qa; delete PAGE.qadb; delete PAGE.perm; delete PAGE.brandEdit; delete PAGE.saAdmins; delete PAGE.saOffers; delete PAGE.saPlans; delete PAGE.saClients; delete PAGE.saSubs; delete PAGE.saAmounts; delete PAGE.saBr; delete PAGE.saApi; delete PAGE.sysData; delete PAGE.sysLogs; delete PAGE.trData; delete PAGE.trFilter; delete PAGE.sig; delete PAGE.fp; delete PAGE.copyData; delete PAGE.saTxReqs; if (PAGE.chartingTimer) { clearInterval(PAGE.chartingTimer); PAGE.chartingTimer = null; } delete PAGE.charting; }

/* ========================================================================
   Page header helper
   ======================================================================== */
function pageHead(title, crumb, sub, actions) {
  return `<div class="page-head">
    <div><div class="breadcrumb">Home / <b>${esc(crumb || title)}</b></div><h1>${esc(title)}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div>
    <div class="page-actions">${actions || ''}</div></div>`;
}

/* ========================================================================
   ADMIN DASHBOARD
   ======================================================================== */
async function pageAdminDashboard() {
  const data = await api('/admindashboardData'); if (!data || !data.Status) return;
  if (!PAGE.dashRange) PAGE.dashRange = { from: '2026-12-01', to: TODAY_STR };
  const an = await api('/admindashboardtrade', 'POST', { From_date: PAGE.dashRange.from, To_date: PAGE.dashRange.to }) || {};
  const anv = await api('/analytics/overview?from=' + encodeURIComponent(PAGE.dashRange.from) + '&to=' + encodeURIComponent(PAGE.dashRange.to)) || {};
  const notif = await api('/notifications') || {};
  const acc = data.accounts; const cols = ['Scalping', 'Option Strategy', 'Pattern', 'ChartingPlatform'];
  const acctCard = (cls, title, a) => `<div class="account-card ${cls}"><h3>${title}</h3>
    <div class="acct-row"><span><span class="dot" style="background:#3b82f6"></span>Total</span><b>${a.total}</b></div>
    <div class="acct-row"><span><span class="dot" style="background:#22c55e"></span>Active</span><b>${a.active}</b></div>
    <div class="acct-row"><span><span class="dot" style="background:#ef4444"></span>Expired</span><b>${a.expired}</b></div></div>`;
  const colLabel = (c) => c === 'Option Strategy' ? 'Option' : c === 'ChartingPlatform' ? 'Charting' : c;
  const anCard = (title, obj) => `<div class="analytics-card"><h4>${title}</h4><div class="an-grid">${cols.map((c) => `<div class="an-cell"><div class="l">${colLabel(c)}</div><div class="v">${obj?.[c] ?? 0}</div></div>`).join('')}</div></div>`;
  const totalActive = acc.live.active + acc.demo.active + acc.trial.active;
  const html = `
    ${pageHead('Dashboard', 'Dashboard', 'Overview of accounts, trading activity and revenue', '<span class="badge badge-teal">Admin Panel</span>')}
    <div class="grid-4 mb-16">
      ${acctCard('', 'Live Account', acc.live)}${acctCard('demo', 'Free Demo Account', acc.demo)}${acctCard('trial', 'Three Days Live Account', acc.trial)}
      <div class="account-card"><h3>Administrator</h3>
        <div class="acct-row"><span>Total Revenue</span><b>${fmtMoney(data.revenue)}</b></div>
        <div class="acct-row"><span>Total Clients</span><b>${data.total_clients}</b></div>
        <div class="acct-row"><span>Total Trades</span><b>${data.total_trades}</b></div></div>
    </div>
    <div class="card mb-16">
      <div class="card-title" style="flex-wrap:wrap">Trade Analytics Filter
        <span class="flex items-center gap-8 flex-wrap" style="font-weight:500;font-size:12px">
          From <input type="date" id="dash-from" value="${PAGE.dashRange.from}" style="width:auto;padding:5px 8px"> To
          <input type="date" id="dash-to" value="${PAGE.dashRange.to}" style="width:auto;padding:5px 8px">
          <button class="btn btn-teal btn-sm" onclick="dashApply()">Generate</button>
        </span></div>
      <div class="grid-3">${anCard('Total Trade', an.total)}${anCard('Mock Trade', an.mock)}${anCard('Live Trade', an.live)}</div>
    </div>
    ${(notif.expiring || []).length ? `<div class="ai-banner warn mb-16" style="cursor:pointer" onclick="location.hash='#/admin/reports'">⏰ <b>${notif.expiring.length} client${notif.expiring.length === 1 ? '' : 's'} expiring within ${notif.days} day(s):</b> ${notif.expiring.map((x) => `${esc(x.username)} (${esc(x.service_end)} · ${x.days_left}d)`).join(' · ')} — click to open Reports &amp; Expiry Alerts</div>` : ''}
    <div class="grid-2 mb-16">
      <div class="card"><div class="card-title" style="flex-wrap:wrap">Revenue Analytics <span class="sub">Collected payments + active-plan MRR · ${esc(String((anv.revenue && anv.revenue.monthly || []).length ? 'monthly' : 'no payments yet'))}</span><a class="small" href="#/admin/analytics">Open Trade Analytics →</a></div>
        <div class="an-chart-scroll">${anFlowBars(((anv.revenue && anv.revenue.monthly) || []).map((m) => ({ month: m.month, total: m.total })), 'month', 'total')}</div>
        <div class="flex wrap gap-16 small muted" style="margin-top:8px"><span>MRR <b>${fmtMoney((anv.summary && anv.summary.mrr) || 0)}</b></span><span>Booked <b>${fmtMoney((anv.summary && anv.summary.booked_revenue) || 0)}</b></span><span>Collected <b>${fmtMoney((anv.summary && anv.summary.collected_total) || 0)}</b></span><span>Net P&L <b class="${pnlCls((anv.summary && anv.summary.net_pnl) || 0)}">${fmtMoney((anv.summary && anv.summary.net_pnl) || 0)}</b></span></div>
      </div>
      <div class="card"><div class="card-title" style="flex-wrap:wrap">Daily P&amp;L <span class="sub">Equity &amp; drawdown summary</span><a class="small" href="#/admin/analytics">Equity Curve →</a></div>
        <div class="an-chart-scroll">${anSignedBars((anv.pnl && anv.pnl.daily) || [], 'date', 'pnl')}</div>
        <div class="flex wrap gap-16 small muted" style="margin-top:8px"><span>Trades <b>${(anv.summary && anv.summary.trades) || 0}</b></span><span>Win rate <b>${Number((anv.summary && anv.summary.win_rate) || 0).toFixed(1)}%</b></span><span>Max drawdown <b class="pnl-neg">${fmtMoney((anv.summary && anv.summary.max_drawdown) || 0)}</b></span></div>
      </div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-title">Recent Activity <span class="sub">Latest logins / logouts</span></div>
        <div style="overflow:auto"><table class="tbl" style="min-width:420px"><thead><tr><th>USER / ROLE</th><th>ACTION</th><th>DATE &amp; TIME</th></tr></thead><tbody>
        ${(data.recent_activity || []).map((a) => `<tr><td><b>${esc(a.user)}</b><div class="small muted">${esc(a.role)}</div></td>
          <td><span class="badge ${a.action === 'Login' ? 'badge-green' : a.action === 'Logout' ? 'badge-gray' : 'badge-blue'}">${esc(a.action)}</span></td>
          <td class="nowrap">${esc(a.created_at)}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="card"><div class="card-title">Quick Summary</div>
        <div class="stat-row mb-12">
          <div class="stat-mini"><div class="l">Total PnL (period)</div><div class="v ${pnlCls(an.total_pnl)}">${fmtMoney(an.total_pnl || 0)}</div></div>
          <div class="stat-mini"><div class="l">Active accounts</div><div class="v">${totalActive} / ${data.total_clients}</div></div>
          <div class="stat-mini"><div class="l">Renewal alerts</div><div class="v" style="color:var(--amber)">${Math.max(0, acc.live.expired + acc.demo.expired + acc.trial.expired)}</div></div>
        </div>
        <div class="grid-2" style="gap:10px">
          ${[['Strategy Bot', '#/admin/strategygroup', '💡'], ['Clients', '#/admin/clientservice', '👥'], ['Trade History', '#/admin/tradehistory', '🕘'], ['Signals', '#/admin/signals', '⚡']].map((x) => `<a href="${x[1]}" class="card-soft flex items-center gap-8" style="color:var(--ink);font-weight:700;font-size:12.5px"><span style="font-size:18px">${x[2]}</span>${x[0]}</a>`).join('')}
        </div>
      </div>
    </div>`;
  renderShell(location.hash, html); startTicker();
}
async function dashApply() {
  PAGE.dashRange = { from: $('#dash-from').value, to: $('#dash-to').value };
  await pageAdminDashboard();
}

/* ========================================================================
   CLIENTS
   ======================================================================== */
async function pageClients() {
  const role = state.user.role;
  const [c, p, s, t, allScr] = await Promise.all([
    api('/clients'), api('/plans'), role === 'admin' ? api('/subadmins') : Promise.resolve({ Data: [] }), api('/StrategyTag'),
    api('/scripts/all').catch(() => ({ Data: [] })),
  ]);
  if (!c) return;
  PAGE.cl = { clients: c.Data || [], plans: p?.Data || [], subs: s?.Data || [], tags: (t?.Data || []).map((x) => x.name), allScripts: (allScr && allScr.Data) || [] };
  renderClients();
}
function renderClients() {
  const role = state.user.role;
  const cols = role === 'admin' ? 10 : 9;
  const rows = PAGE.cl.clients.map((cl, i) => `<tr data-search="${esc((cl.name + ' ' + cl.username + ' ' + cl.plan_name + ' ' + cl.email + ' ' + cl.status + ' ' + (cl.validity_cycle || '')).toLowerCase())}">
    <td>${i + 1}</td>
    <td><b>${esc(cl.name)}</b><div class="small muted">@${esc(cl.username)} <button type="button" class="icon-link-btn" title="Broker API Redirect URL — Admin/SubAdmin only (click to view &amp; copy)" onclick="openBrokerRedirectModal('${escAttr(cl.username)}')">🔗</button></div></td>
    <td>${esc(cl.plan_name)}<div class="small muted">${esc(cl.account_type === 'live' ? 'Live' : cl.account_type === 'demo' ? 'Demo' : '3-Day Live')}</div><div class="small muted">Wallet ${fmtMoney(cl.wallet || 0)}</div></td>
    ${role === 'admin' ? `<td>${esc(cl.subadmin_name)}</td>` : ''}
    <td>${cl.tags && cl.tags.length ? cl.tags.slice(0, 2).map((x) => `<span class="tag-chip" style="font-size:10px">${esc(x)}</span>`).join(' ') : '<span class="muted">-</span>'}</td>
    <td class="nowrap">${esc(shortDate(cl.service_end))}<div class="small muted">${clientCycleBadgeHtml(cl)}</div></td>
    <td>${statusBadge(cl.status)}${cl.auto_deactivate === false && cl.days_left != null && cl.days_left < 0 ? '<div class="small muted">auto-deact off</div>' : ''}</td>
    <td>${cl.live_trading ? '<span class="badge badge-green">Live</span>' : '<span class="badge badge-gray">Off</span>'}</td>
    <td class="nowrap"><label class="switch" title="Auto deactivate account when Service End passes"><input type="checkbox" ${cl.auto_deactivate !== false ? 'checked' : ''} onchange="clientToggleAuto(${cl.id}, this.checked)"><span class="switch-slider"></span></label><div class="small muted">${cl.auto_deactivate !== false ? 'ON' : 'OFF'}</div></td>
    <td class="nowrap">
      <button class="btn btn-outline btn-xs" onclick="openClientModal(${cl.id})">Edit</button>
      <button class="btn btn-outline btn-xs" title="Show &amp; copy broker API Redirect URL" onclick="openBrokerRedirectModal('${escAttr(cl.username)}')">🔗 URL</button>
      ${role === 'admin' ? `<button class="btn btn-danger-soft btn-xs" onclick="deleteClient(${cl.id})">Delete</button>` : ''}
    </td></tr>`).join('');
  const html = `
    ${pageHead('Clients', 'Clients', `Total ${PAGE.cl.clients.length} clients · ${PAGE.cl.clients.filter((x) => x.status === 'active').length} active`, `<button class="btn btn-primary" onclick="openClientModal(null)">+ Add Client</button>`)}
    <div class="card mb-16" style="padding:12px 14px">
      <div class="flex items-center gap-12 wrap">
        <div class="sb-search"><span class="ico">🔍</span><input id="cl-search" placeholder="Search by name, username, plan, status..." oninput="filterRows(this.value, '#clients-tbody')"></div>
        <span class="sb-count">Showing all clients</span>
      </div>
    </div>
    <div class="table-wrap"><table class="tbl">
      <thead><tr><th>#</th><th>CLIENT</th><th>PLAN</th>${role === 'admin' ? '<th>SUBADMIN</th>' : ''}<th>STRATEGY TAGS</th><th>SERVICE END</th><th>STATUS</th><th>LIVE</th><th>AUTO DEACTIVATE</th><th>ACTIONS</th></tr></thead>
      <tbody id="clients-tbody">${rows || `<tr><td colspan="${cols}"><div class="empty"><div class="ico">👥</div><div class="t">No clients yet</div></div></td></tr>`}</tbody>
    </table></div>`;
  renderShell(location.hash, html);
}
async function openClientModal(id) {
  const cl = id ? PAGE.cl.clients.find((x) => x.id === id) : null;
  const [brokerList, brokerResponse] = await Promise.all([
    api('/Brokernamelist'),
    cl ? api('/Broker/' + encodeURIComponent(cl.username)) : Promise.resolve(null),
  ]);
  if (!brokerList || !brokerList.Status) { toast('Could not load broker list', 'error'); return; }
  if (cl && (!brokerResponse || !brokerResponse.Status)) { toast((brokerResponse && brokerResponse.message) || "Could not load this client's broker details", 'error'); return; }
  const brokerDetail = (brokerResponse && brokerResponse.BrokerDetail && brokerResponse.BrokerDetail[0]) || null;
  // Dhan: saved API Key & API Secret stay visible to authorized Admin / SubAdmin / SuperAdmin (Aries style).
  const secretValues = {};
  if (cl && brokerDetail && brokerDetail.broker_name === 'DHAN'
      && ['admin', 'subadmin', 'superadmin'].includes(state.user.role)) {
    try {
      const dc = await api('/BrokerDhanCredentials/' + encodeURIComponent(cl.username));
      if (dc && dc.Status && dc.has_dhan) {
        secretValues.api_key = dc.api_key || '';
        secretValues.pwd = dc.pwd || '';
      }
    } catch (e) { /* ignore */ }
  }
  PAGE.clientBroker = {
    brokers: brokerList.brokers || [],
    detail: brokerDetail,
    secretValues,
    dirty: false,
  };
  const role = state.user.role;
  const planOpts = PAGE.cl.plans.map((p) => [p.id, `${p.name} (₹${p.price})`]);
  const tagChips = PAGE.cl.tags.map((t) => `<label class="check-chip"><input type="checkbox" name="tags" value="${esc(t)}" ${cl && cl.tags.includes(t) ? 'checked' : ''}>${esc(t)}</label>`).join('');
  const subField = role === 'admin' ? field('SubAdmin', sel('subadmin_id', [['', '— None —'], ...PAGE.cl.subs.map((s) => [s.id, s.name])], cl ? (cl.subadmin_id || '') : '')) : '';
  const ru = cl ? clientBrokerRedirectUrls(cl.username) : null;
  const redirectSection = cl ? `<div class="form-section-title">Broker API Redirect URL <span class="muted small" style="font-weight:500;text-transform:none;letter-spacing:0">— only Admin / SubAdmin can see this</span></div>
      <div class="span2 brk-url-inline"><code class="mono" id="cl-redirect-url">${esc(ru.primary)}</code><button type="button" class="btn btn-teal btn-xs" title="Copy Redirect URL" onclick="copyBrkUrl('${escAttr(ru.primary)}')">📋 Copy URL</button></div>` : '';
  const selectedBroker = brokerDetail ? brokerDetail.broker_name : (PAGE.clientBroker.brokers[0] || {}).name;
  const brokerOptions = PAGE.clientBroker.brokers.map((b) => `<option value="${esc(b.name)}" ${b.name === selectedBroker ? 'selected' : ''}>${esc(b.label)} (${esc(b.name)})</option>`).join('');
  const brokerConnectionSection = `<div class="form-section-title">Client Broker Connection</div>
       <div class="field span2"><label>Broker</label><select id="client-brk-name" onchange="clientBrokerFormChange(true)">${brokerOptions}</select></div>
       <div class="span2 ai-banner warn" id="client-brk-status"></div>
       <div class="span2 card-soft" id="client-brk-guide" style="padding:10px 12px"></div>
       <div class="form-grid span2" id="client-brk-fields"></div>
       <div class="span2 small muted">Enter credentials here and click ${cl ? 'Update Client' : 'Create Client'} to save everything. For Dhan, the saved API Key and API Secret are always shown here to authorized Admin / SubAdmins; other saved secrets stay hidden — leave them blank to keep the saved value. Changing credentials will require Live Trading to be enabled again.</div>`;
  const cycle = cl ? (cl.validity_cycle || 'Custom') : 'Monthly';
  const autoOn = cl ? (cl.auto_deactivate !== false) : true;
  const endDate = cl ? (cl.service_end || TODAY_STR) : validityCycleEnd('Monthly');
  const body = `<form id="client-form" class="form-grid" onsubmit="return false">
      ${redirectSection}
      <div class="form-section-title">Client details</div>
      ${field('Username *', inp('username', cl ? cl.username : '', 'text', cl ? 'readonly' : 'placeholder="e.g. new_client"'))}
      ${field('Full Name', inp('name', cl ? cl.name : '', 'text', 'placeholder="Client name"'))}
      ${field('Email', inp('email', cl ? cl.email : '', 'email', 'placeholder="client@email.com"'))}
      ${field('Phone', inp('phone', cl ? cl.phone : '', 'text', 'placeholder="98XXXXXXXX"'))}
      ${field('Password', inp('password', '', 'text', cl ? 'placeholder="Leave blank to keep same"' : 'placeholder="default: client123"'))}
      <div class="form-section-title">Plan &amp; account</div>
      ${field('Plan', sel('plan_id', planOpts, cl ? cl.plan_id : 1))}
      ${field('Account Type', sel('account_type', [['live', 'Live Account'], ['demo', 'Free Demo Account'], ['trial3', 'Three Days Live Account']], cl ? cl.account_type : 'live'))}
      ${field('Account Validity Option', sel('validity_cycle', [['Monthly', 'Monthly (30 days)'], ['Quarterly', 'Quarterly (90 days)'], ['Yearly', 'Yearly (365 days)'], ['Custom', 'Custom — pick date']], cycle, 'onchange="clientCycleChange()"'))}
      ${field('Service End Date', inp('service_end', endDate, 'date'))}
      <div class="span2 cl-cycle-hint" id="cl-cycle-preview">${clientCycleHintText(cycle, endDate)}</div>
      ${field('Auto Deactivate Account', `<div class="cl-auto-row"><label class="switch"><input type="checkbox" id="f-auto_deactivate" ${autoOn ? 'checked' : ''} onchange="clientAutoHint()"><span class="switch-slider"></span></label><span class="small" id="cl-auto-txt">${clientAutoText(autoOn)}</span></div>`, 'span2')}
      ${field('Live Trading', sel('live_trading', [['1', 'Enabled'], ['0', 'Disabled']], cl ? (cl.live_trading ? '1' : '0') : '0'))}
      ${field('Wallet Balance (₹)', inp('wallet', cl ? (cl.wallet ?? 0) : '0', 'number'))}
      ${subField}
      ${brokerConnectionSection}
      <div class="form-section-title">Strategy Tags</div>
      <div class="check-list span2" id="client-tags">${tagChips || '<span class="muted small">No tags yet</span>'}</div>
      <div class="form-section-title">Allotted Strategy Scripts <span class="muted small" style="font-weight:500;text-transform:none;letter-spacing:0">— shown dynamically in the User panel</span></div>
      <div class="check-list span2" id="client-scripts">
        ${(PAGE.cl.allScripts || []).map((sc) => `<label class="check-chip"><input type="checkbox" name="scripts" value="${sc.id}" ${cl && (cl.script_ids || []).includes(sc.id) ? 'checked' : ''}>${esc(sc.strategy)} <span class="muted" style="font-size:10px">· ${esc(sc.main_strategy === 'Golden Strategy' ? 'Golden Strategy' : sc.main_strategy)} · ${esc(sc.owner || '')}</span></label>`).join('') || '<span class="muted small">No scripts yet — add scripts from Strategy Bot first</span>'}
      </div>
    </form>`;
  openModal({
    size: 'modal-lg', title: cl ? `✏️ Edit Client — ${esc(cl.username)}` : '👤 Add Client',
    body,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button>
             <button class="btn btn-teal btn-sm" onclick="saveClient(${id || 'null'})">${cl ? 'Update Client' : 'Create Client'}</button>`,
  });
  clientBrokerFormChange(false);
}
function clientBrokerFormChange(markDirty) {
  const m = PAGE.clientBroker;
  if (!m) return;
  if (markDirty) m.dirty = true;
  const name = ($('#client-brk-name') || {}).value || '';
  const def = (m.brokers || []).find((b) => b.name === name);
  if (!def) return;
  const detail = m.detail && m.detail.broker_name === name ? m.detail : null;
  const values = (detail && detail.values) || {};
  const saved = (detail && detail.saved_secrets) || [];
  const status = $('#client-brk-status');
  if (status) {
    if (!m.detail) {
      status.className = 'span2 ai-banner warn';
      status.innerHTML = 'No broker credentials saved yet. Choose a broker and enter the credentials below.';
    } else if (!detail) {
      status.className = 'span2 ai-banner warn';
      status.innerHTML = `Currently saved broker: <b>${esc(m.detail.broker_label || m.detail.broker_name)}</b>. Saving ${esc(def.label)} credentials will replace it.`;
    } else {
      status.className = `span2 ai-banner ${detail.connected ? 'ok' : 'warn'}`;
      status.innerHTML = detail.connected
        ? `Connected to <b>${esc(detail.broker_label)}</b> — Live Trading is ON.`
        : `Saved broker: <b>${esc(detail.broker_label)}</b> — not connected.`;
    }
  }
  const guide = $('#client-brk-guide');
  if (guide) {
    const adapter = ({ live: ['badge-green', 'LIVE adapter'], beta: ['badge-amber', 'LIVE adapter (beta)'], paper: ['badge-indigo', 'Paper execution'] })[def.adapter || 'paper'] || ['badge-gray', 'Paper execution'];
    const dhanNote = def.name === 'DHAN'
      ? `<div class="small" style="margin-top:6px;line-height:1.55;color:#0f766e"><b>Dhan login with API Key &amp; API Secret:</b> create an API key on web.dhan.co → My Profile → Trading &amp; Data APIs (toggle to <b>API key</b>) using this client's Redirect URL shown above, then enter the Client ID, API Key and API Secret here. When the client turns ON Live Trading, Dhan's secure login page opens and the 24-hour access token is generated and saved automatically.</div>`
      : '';
    guide.innerHTML = `<b>${esc(def.label)}</b> <span class="badge ${adapter[0]}">${esc(adapter[1])}</span>
      <div class="small muted" style="margin-top:4px">Fields marked * are required.${def.docs ? ` <a href="${escAttr(def.docs)}" target="_blank" rel="noopener noreferrer">Broker API guide ↗</a>` : ''}</div>${dhanNote}`;
  }
  const fields = $('#client-brk-fields');
  if (fields) {
    const staff = ['admin', 'subadmin', 'superadmin'].includes((state.user || {}).role);
    fields.innerHTML = (def.fields || []).map((f) => {
      const revealDhan = staff && def.name === 'DHAN' && (f.key === 'pwd' || f.key === 'api_key');
      const revVal = revealDhan && m.secretValues && m.secretValues[f.key] != null ? String(m.secretValues[f.key]) : '';
      const hasReveal = revealDhan && revVal !== '';
      const savedMark = f.secret && saved.includes(f.key) && !hasReveal
        ? ' <span class="muted" style="font-weight:500">(saved — leave blank to keep)</span>'
        : '';
      const value = hasReveal ? revVal : (f.secret ? '' : (values[f.key] || ''));
      const id = `client-brk-f-${esc(f.key)}`;
      const attrs = `data-key="${esc(f.key)}" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore value="${esc(value)}" placeholder="${esc(f.ph || f.label)}" oninput="clientBrokerMarkDirty()"`;
      const revealNote = hasReveal && f.secret ? ' <span class="muted" style="font-weight:500">(visible to Admin / SubAdmin)</span>' : '';
      return `<div class="field"><label>${esc(f.label)}${f.required ? ' *' : ''}${savedMark}${revealNote}</label><input id="${id}" type="text" ${attrs}></div>`;
    }).join('');
  }
}
function clientBrokerMarkDirty() {
  if (PAGE.clientBroker) PAGE.clientBroker.dirty = true;
}
function clientBrokerSaveRequest() {
  const m = PAGE.clientBroker;
  if (!m || !m.dirty) return { payload: null };
  const name = ($('#client-brk-name') || {}).value || '';
  const def = (m.brokers || []).find((b) => b.name === name);
  if (!def) return { error: 'Please choose a broker.' };
  const detail = m.detail && m.detail.broker_name === name ? m.detail : null;
  const oldValues = (detail && detail.values) || {};
  const oldSecrets = (detail && detail.saved_secrets) || [];
  const fields = {};
  document.querySelectorAll('#client-brk-fields input[data-key]').forEach((input) => {
    fields[input.getAttribute('data-key')] = input.value.trim();
  });
  const missing = (def.fields || []).filter((f) => f.required
    && !fields[f.key]
    && !oldValues[f.key]
    && !(detail && oldSecrets.includes(f.key))).map((f) => f.label);
  if (def.name === 'GROWW'
      && !fields.auth_key && !(detail && oldSecrets.includes('auth_key'))
      && !(fields.api_key && (fields.pwd || (detail && oldSecrets.includes('pwd'))))) {
    missing.push('TOTP Token / API Key and TOTP Secret, or an Access Token');
  }
  if (missing.length) return { error: 'Please enter ' + [...new Set(missing)].join(', ') + '.' };
  return { payload: { BrokerName: name, ...fields } };
}
async function saveClient(id) {
  const brokerSave = clientBrokerSaveRequest();
  if (brokerSave.error) { toast(brokerSave.error, 'error'); return; }
  const f = readForm('#client-form');
  const tags = $$('#client-tags input[name="tags"]:checked').map((x) => x.value);
  const scriptIds = $$('#client-scripts input[name="scripts"]:checked').map((x) => Number(x.value));
  const wallet = Number(f.wallet || 0);
  const autoDeact = (document.getElementById('f-auto_deactivate') || {}).checked ? 1 : 0;
  let d;
  if (id) {
    const payload = { id, name: f.name, email: f.email, phone: f.phone, plan_id: Number(f.plan_id), account_type: f.account_type, service_end: f.service_end, live_trading: Number(f.live_trading), wallet, script_ids: scriptIds, tags, validity_cycle: f.validity_cycle, auto_deactivate: autoDeact };
    if (state.user.role === 'admin') payload.subadmin_id = f.subadmin_id || null;
    if (f.password) payload.password = f.password;
    d = await api('/updateclient', 'PUT', payload);
  } else {
    d = await api('/addnewclient', 'POST', { ...f, plan_id: Number(f.plan_id), live_trading: Number(f.live_trading), wallet, script_ids: scriptIds, tags, subadmin_id: f.subadmin_id ? Number(f.subadmin_id) : null, validity_cycle: f.validity_cycle, auto_deactivate: autoDeact });
  }
  if (d && d.Status) {
    if (brokerSave.payload) {
      const username = (d.username || f.username || '').trim();
      const brokerResult = await api('/Broker', 'POST', { ...brokerSave.payload, Username: username });
      if (!brokerResult || !brokerResult.Status) {
        toast(`Client details saved, but broker credentials could not be saved: ${(brokerResult && brokerResult.message) || 'Please try again.'}`, 'error');
        return;
      }
    }
    toast(d.message || 'Saved', 'success'); closeModal(); await pageClients();
    if (!id) { const newUser = (d.username || f.username || '').trim(); if (newUser) await openBrokerRedirectModal(newUser); }
  }
  else toast((d && d.message) || 'Failed', 'error');
}
function deleteClient(id) {
  const cl = PAGE.cl.clients.find((x) => x.id === id); if (!cl) return;
  confirmDialog('Delete client?', `Delete <b>${esc(cl.name)}</b> (@${esc(cl.username)}) permanently? This also removes their allotted strategies and panel.`, async () => {
    const d = await api('/deleteclient', 'DELETE', { id });
    if (d && d.Status) { toast('Client deleted', 'success'); await pageClients(); } else toast((d && d.message) || 'Failed', 'error');
  }, 'Yes, delete');
}

/* ========================================================================
   CLIENT IP
   ======================================================================== */
async function pageClientIp() {
  const d = await api('/clientip'); if (!d) return;
  const rows = (d.Data || []).map((r, i) => `<tr data-search="${esc((r.username + ' ' + r.name + ' ' + r.ip_address + ' ' + r.status).toLowerCase())}">
    <td>${i + 1}</td><td><b>${esc(r.name)}</b><div class="small muted">@${esc(r.username)}</div></td>
    <td><span class="mono">${esc(r.ip_address)}</span></td><td>${esc(r.account_type === 'live' ? 'Live' : r.account_type === 'demo' ? 'Demo' : '3-Day Live')}</td>
    <td>${esc(shortDate(r.service_end))}</td><td>${statusBadge(r.status)}</td>
    <td><button class="btn btn-outline btn-xs" onclick="toast('IP ${esc(r.ip_address)} is active','success')">Check</button></td></tr>`).join('');
  const html = `
    ${pageHead('Client IP', 'Client IP', 'Client IP addresses and IP usage billing summary')}
    <div class="kpi-grid" style="grid-template-columns:repeat(3,1fr)">
      <div class="kpi teal"><div class="label">Total Active IPs</div><div class="value">${d.active_ips || 0}</div><div class="sub">Unique client IPs in use</div></div>
      <div class="kpi blue"><div class="label">Total Clients</div><div class="value">${(d.Data || []).length}</div><div class="sub">Accounts bound to an IP</div></div>
      <div class="kpi amber"><div class="label">Billing Summary</div><div class="value">${fmtMoney(d.billing_amount != null ? d.billing_amount : (d.active_ips || 0) * 199)}</div><div class="sub">IP usage billing (₹${esc(d.ip_price ?? 199)} / active IP)</div></div>
    </div>
    <div class="card mb-12" style="padding:12px 14px"><div class="sb-search"><span class="ico">🔍</span><input id="ip-search" placeholder="Search IP, client, status..." oninput="filterRows(this.value, '#ip-tbody')"></div></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>CLIENT</th><th>IP ADDRESS</th><th>ACCOUNT</th><th>SERVICE END</th><th>STATUS</th><th>ACTION</th></tr></thead>
      <tbody id="ip-tbody">${rows}</tbody></table></div>`;
  renderShell(location.hash, html);
}

/* ========================================================================
   SUBADMINS
   ======================================================================== */
async function pageSubadmins() {
  const d = await api('/subadmins'); if (!d) return;
  PAGE.subList = d.Data || [];
  const rows = PAGE.subList.map((s, i) => `<tr data-search="${esc((s.name + ' ' + s.username + ' ' + s.email).toLowerCase())}">
    <td>${i + 1}</td><td><b>${esc(s.name)}</b><div class="small muted">@${esc(s.username)}</div></td>
    <td>${esc(s.email || '-')}</td><td>${esc(s.phone || '-')}</td>
    <td><span class="badge badge-teal">${s.clients} clients</span></td>
    <td>${esc(shortDate(s.created_at))}</td></tr>`).join('');
  const html = `
    ${pageHead('Subadmins', 'Subadmins', 'Manage sub-admin accounts and their client counts', `<button class="btn btn-primary" onclick="openSubadminModal()">+ Add Subadmin</button>`)}
    <div class="card mb-12" style="padding:12px 14px"><div class="sb-search"><span class="ico">🔍</span><input placeholder="Search subadmins..." oninput="filterRows(this.value, '#sub-tbody')"></div></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>SUBADMIN</th><th>EMAIL</th><th>PHONE</th><th>CLIENTS</th><th>CREATED</th></tr></thead>
      <tbody id="sub-tbody">${rows}</tbody></table></div>`;
  renderShell(location.hash, html);
}
function openSubadminModal() {
  openModal({
    title: '👤 Add Subadmin',
    body: `<form id="sub-form" class="form-grid" onsubmit="return false">
      ${field('Username *', inp('username', '', 'text', 'placeholder="e.g. subadmin2"'))}
      ${field('Full Name', inp('name', '', 'text', 'placeholder="Name"'))}
      ${field('Email', inp('email', '', 'email'))}
      ${field('Phone', inp('phone', '', 'text'))}
      ${field('Password', inp('password', '', 'text', 'placeholder="default: subadmin123"'))}
    </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveSubadmin()">Create Subadmin</button>`,
  });
}
async function saveSubadmin() {
  const f = readForm('#sub-form');
  const d = await api('/addSubadmin', 'POST', f);
  if (d && d.Status) { toast(d.message || 'Subadmin created', 'success'); closeModal(); await pageSubadmins(); }
  else toast((d && d.message) || 'Failed', 'error');
}

/* ========================================================================
   STRATEGY BOT (groups + scripts)
   ======================================================================== */
const SB_TABS = [
  { key: 'Scalping', label: 'Scalping', icon: '⚡', color: '#0891b2', grad: 'linear-gradient(90deg,#0891b2,#3b82f6)', badge: 'SCALP // HIGH-FREQ', soft: '#e0f2fe' },
  { key: 'Option Strategy', label: 'Option Strategy', icon: '⚙', color: '#d97706', grad: 'linear-gradient(90deg,#f59e0b,#ef4444)', badge: 'OPTION // DELTA-SPREAD', soft: '#fef3c7' },
  { key: 'Pattern', label: 'Pattern', icon: '▦', color: '#6366f1', grad: 'linear-gradient(90deg,#6366f1,#a855f7)', badge: 'PATTERN // BREAKOUT-AI', soft: '#e0e7ff' },
];
const sbMeta = (type) => SB_TABS.find((t) => t.key === type) || SB_TABS[0];

async function pageStrategyBot() {
  const d = await api('/admingrouptable'); if (!d) return;
  PAGE.sb = { tab: (PAGE.sb && PAGE.sb.tab) || 'Scalping', search: '', groups: d.Data || [], playbooks: {} };
  renderSbPage();
}
function renderSbPage() {
  const role = state.user.role;
  const ro = role === 'subadmin';
  const html = `
    ${pageHead('Strategy Bot', 'Strategy Bot', 'Create strategy bots, attach scripts and manage live trading', '')}
    <div class="sb-tabs" id="sb-tabs">${sbTabsHtml()}</div>
    <div class="sb-toolbar">
      <div class="sb-search"><span class="ico">🔍</span><input id="sb-search" placeholder="Search Bots..." value="${esc(PAGE.sb.search)}" oninput="PAGE.sb.search=this.value; renderBotCards()"></div>
      ${ro ? '' : `<button class="btn btn-primary" onclick="openBotStep1()">+ Add New Bot</button>`}
      <span class="sb-count" id="sb-count"></span>
    </div>
    <div id="bot-list"></div>`;
  renderShell(location.hash, html);
  renderBotCards();
}
function sbTabsHtml() {
  const groups = PAGE.sb.groups;
  return SB_TABS.map((t) => {
    const cnt = groups.filter((g) => g.strategy_type === t.key).length;
    return `<button class="sb-tab ${PAGE.sb.tab === t.key ? 'active' : ''}" onclick="sbSetTab('${t.key}')">
      <span class="tab-icon">${t.icon}</span>
      <span><span class="tab-name">${t.label}</span><span class="tab-state">Active</span></span>
      <span class="tab-count">${cnt}</span></button>`;
  }).join('');
}
function sbSetTab(tab) {
  PAGE.sb.tab = tab; PAGE.sb.search = '';
  $('#sb-tabs').innerHTML = sbTabsHtml();
  const s = $('#sb-search'); if (s) s.value = '';
  renderBotCards();
}
function renderBotCards() {
  const role = state.user.role;
  const ro = role === 'subadmin';
  const q = (PAGE.sb.search || '').toLowerCase().trim();
  const list = PAGE.sb.groups.filter((g) => g.strategy_type === PAGE.sb.tab &&
    (!q || (g.group_name + ' ' + (g.message || '')).toLowerCase().includes(q)));
  const cnt = $('#sb-count'); if (cnt) cnt.textContent = `${list.length} bot${list.length === 1 ? '' : 's'}`;
  const el = $('#bot-list'); if (!el) return;
  if (!list.length) {
    el.innerHTML = `<div class="card"><div class="empty"><div class="ico">📭</div><div class="t">No Records Found</div>
      <div class="s">${ro ? 'No strategy bots in this category yet.' : 'Click "+ Add New Bot" to create your first ' + PAGE.sb.tab + ' bot.'}</div></div></div>`;
    return;
  }
  el.innerHTML = `<div class="bot-grid">${list.map((g) => {
    const m = sbMeta(g.strategy_type);
    const trading = !!g.trading;
    const risk = Number(g.risk || 0);
    const riskLabel = risk <= 20 ? 'Low (Conservative)' : risk > 50 ? 'Dynamic High' : 'Moderate';
    const scripts = g.scripts || [];
    return `<div class="bot-card">
      <div class="bot-bar" style="background:${m.grad}"></div>
      <div class="bot-body">
        <div class="bot-top">
          <span class="bot-type-badge" style="color:${m.color};background:${m.soft};border-color:${m.color}30">${m.icon} ${m.badge}</span>
          <span class="bot-top-actions">
            <button class="icon-tiny" title="View Details" onclick="sbView(${g.id})">👁</button>
            ${ro ? '' : `<button class="icon-tiny" title="Edit Bot" onclick="openBotEdit(${g.id})">✎</button>
            <button class="icon-tiny danger" title="Delete Bot" onclick="sbDelete(${g.id})">🗑</button>`}
          </span>
        </div>
        <div class="bot-title-row">
          <div class="bot-icon" style="background:${m.color}15;color:${m.color}">${m.icon}</div>
          <div><div class="bot-title">${esc(g.group_name)}</div>
            <div class="bot-sub">${esc(g.product_type || 'Intraday')} · ${esc(g.time_origin || 'Weekly')} · ${scripts.length} script${scripts.length === 1 ? '' : 's'}</div></div>
        </div>
        <p class="bot-desc">${esc(g.message || 'No description provided.')}</p>
        <div class="bot-stats">
          <div class="bot-stat"><div class="k">Fund Req.</div><div class="v">₹${esc(Number(g.fund_requirement || 0).toLocaleString('en-IN'))}</div></div>
          <div class="bot-stat"><div class="k">Risk Level</div><div class="v">${esc(g.risk || 0)}% <small>${riskLabel}</small></div></div>
          <div class="bot-stat"><div class="k">Time Horizon</div><div class="v">${esc(g.time_origin || '-')}</div></div>
          <div class="bot-stat"><div class="k">Product</div><div class="v">${esc(g.product_type || '-')}</div></div>
        </div>
      </div>
      <div class="bot-foot">
        <span class="engine-state ${trading ? 'on' : 'off'}"><span class="dot ${trading ? 'on' : 'gray'}"></span>Engine: <b>${trading ? 'ACTIVE' : 'PAUSED'}</b></span>
        <span class="bot-foot-actions">
          ${ro ? `<button class="btn btn-outline btn-xs" onclick="sbView(${g.id})">Inspect →</button>` :
            `<button class="btn btn-outline btn-xs" onclick="sbView(${g.id})">Inspect →</button>
             <button class="btn-toggle-engine ${trading ? 'pause' : 'start'}" onclick="sbToggle(${g.id}, ${trading ? 'false' : 'true'})">${trading ? 'Pause' : 'Start'}</button>`}
        </span>
      </div>
    </div>`;
  }).join('')}</div>`;
}

/* ---- Add / Edit Bot step 1 ---- */
function botFormHtml(g) {
  return `<form id="bot-form" class="form-grid" onsubmit="return false">
    ${field('Strategy Type', sel('strategy_type', [['Scalping', 'Scalping'], ['Option Strategy', 'Option Strategy'], ['Pattern', 'Pattern']], g ? g.strategy_type : PAGE.sb.tab))}
    ${field('Bot Name *', inp('group_name', g ? g.group_name : '', 'text', 'placeholder="e.g. NIFTY Scalper"'))}
    ${field('Fund Required', inp('fund_requirement', g ? g.fund_requirement : '5000', 'text', 'placeholder="5000"'))}
    ${field('Risk in %', inp('risk', g ? g.risk : '10', 'text', 'placeholder="10"'))}
    ${field('Time Origin', sel('time_origin', ['Weekly', 'Monthly', 'Half_Yearly', 'Yearly'], g ? g.time_origin : 'Weekly'))}
    ${field('Product Type', sel('product_type', ['Intraday', 'Delivery'], g ? g.product_type : 'Intraday'))}
    ${field('Short Description', txta('message', g ? (g.message || '') : ''), 'span2')}
  </form>`;
}
function openBotStep1() {
  openModal({
    size: 'modal-lg', title: '➕ Add New Bot',
    body: botFormHtml(null),
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button>
             <button class="btn btn-primary btn-sm" onclick="sbNextStep()">Next → Add Script</button>`,
  });
}
async function sbNextStep() {
  const f = readForm('#bot-form');
  if (!f.group_name.trim()) { toast('Bot Name is required', 'error'); return; }
  const d = await api('/adminstrategiesgroup', 'POST', { group_name: f.group_name.trim(), strategy_type: f.strategy_type, fund_requirement: f.fund_requirement, risk: f.risk, time_origin: f.time_origin, product_type: f.product_type, message: f.message });
  if (!d || !d.Status) { toast((d && d.message) || 'Failed to create bot', 'error'); return; }
  toast('Bot group created — now add your first script', 'success');
  openScriptModal(f.strategy_type, f.group_name.trim());
}
function openBotEdit(id) {
  const g = PAGE.sb.groups.find((x) => x.id === id); if (!g) return;
  window.__editGroupId = id;
  openModal({
    size: 'modal-lg', title: `✏️ Edit Bot — ${esc(g.group_name)}`,
    body: botFormHtml(g),
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button>
             <button class="btn btn-teal btn-sm" onclick="sbSaveEdit()">Update Config</button>`,
  });
}
async function sbSaveEdit() {
  const f = readForm('#bot-form');
  const d = await api('/adminstrategiesgroup', 'POST', { id: window.__editGroupId, ...f });
  if (d && d.Status) { toast('Bot updated', 'success'); closeModal(); await pageStrategyBot(); }
  else toast((d && d.message) || 'Failed', 'error');
}
function sbDelete(id) {
  const g = PAGE.sb.groups.find((x) => x.id === id); if (!g) return;
  confirmDialog('Delete Strategy Bot', `Delete bot <b>${esc(g.group_name)}</b> and all its scripts? This cannot be undone.`, async () => {
    const d = await api('/deletegroup?id=' + id, 'DELETE', {});
    if (d && d.Status) { toast('Bot deleted', 'success'); await pageStrategyBot(); } else toast((d && d.message) || 'Failed', 'error');
  }, 'Yes, delete');
}
async function sbToggle(id, start) {
  const g = PAGE.sb.groups.find((x) => x.id === id); if (!g) return;
  if (start && !(g.scripts || []).length) { toast('Add a script to this bot first', 'warn'); return; }
  const d = await api(start ? '/Continue' : '/Discontinue', 'POST', { group_id: id });
  if (d && d.Status) {
    toast(start ? `Trading started for ${g.group_name}` : `Trading paused for ${g.group_name}`, start ? 'success' : 'warn');
    await pageStrategyBot();
  } else toast((d && d.message) || 'Failed', 'error');
}
function sbAddScriptTo(id) {
  const g = PAGE.sb.groups.find((x) => x.id === id); if (!g) return;
  closeModal(); openScriptModal(g.strategy_type, g.group_name);
}

/* ---- Script builder modal ---- */
function openScriptModal(type, groupName) {
  let inner = '';
  if (type === 'Scalping') {
    inner = `
      <div class="form-section-title">Strategy Selection</div>
      ${field('Strategy', sel('strategy', SCALPING_STRATEGIES, 'Multi_Conditional'))}
      ${field('Exchange', sel('exchange', ['NFO', 'NSE', 'BSE', 'BFO', 'MCX'], 'NFO'))}
      ${field('Instrument', sel('instrument', ['FUTIDX', 'FUTSTK', 'OPTIDX', 'OPTSTK', 'INDEX'], 'FUTIDX'))}
      ${field('Symbol', inp('symbol', 'NIFTY'))}
      <div class="form-section-title">Entry Rule</div>
      ${field('Transaction Type', sel('trade_type', ['BUY', 'SELL'], 'BUY'))}
      ${field('Position Type', sel('fixed_sm', ['Single', 'Multiple'], 'Single'))}
      ${field('First Trade Lower Range', inp('entry_price', '25400'))}
      ${field('First Trade Higher Range', inp('entry_range', '25450'))}
      ${field('Lower Range', inp('lower_range', '25200'))}
      ${field('Higher Range', inp('higher_range', '25600'))}
      <div class="form-section-title">Exit Rule &amp; Risk Management</div>
      ${field('Measurement Type', sel('ts_type', ['Point', 'Percentage'], 'Point'))}
      ${field('Target', inp('target', '20'))}
      ${field('StopLoss / Re-entry', inp('sl', '10'))}
      ${field('Target Type', sel('target_selection', ['Fixed Target', 'Entry Wise Target', 'Average Target', 'Entry Wise SL'], 'Fixed Target'))}
      ${field('Lot 1', inp('qty', '1'))}
      ${field('Trades Per Day', inp('trade_count', '5'))}
      ${field('Max Profit', inp('max_profit', '0'))}
      ${field('Max Loss', inp('max_loss', '0'))}
      <div class="form-section-title">Time Duration &amp; Other Parameters</div>
      ${field('Entry Time', inp('entry_time', '09:15:00'))}
      ${field('Exit Time', inp('exit_time', '15:14:00'))}
      ${field('Exit Day', sel('exit_day', ['Intraday', 'Delivery'], 'Intraday'))}
      ${field('Trade Execution', sel('trade_execution', ['Mock Trade', 'Live Trade'], 'Mock Trade'))}
      ${field('Order Type', sel('order_type', ['Pending', 'Market'], 'Pending'))}
      ${field('Unique Name', inp('group', 'Adm_' + (groupName || 'NIFTY').toString().slice(0, 6).toUpperCase() + '_' + Math.floor(Math.random() * 90000 + 10000), 'text', 'readonly'))}`;
  } else if (type === 'Option Strategy') {
    inner = `
      <div class="form-section-title">Strategy Selection</div>
      ${field('Option Template (Strategy)', sel('strategy', OPTION_STRATEGIES, 'BearCallSpread'), 'span2')}
      ${field('Risk Handle (ETPattern)', sel('etpattern', ['Leg vice', 'Future', 'Premium Addition'], 'Future'))}
      ${field('Category (stretegytag)', sel('category', ['Bearish', 'Bullish', 'Neutral', 'Volatile'], 'Bearish'))}
      ${field('Exchange', sel('exchange', ['NFO', 'BFO', 'MCX'], 'NFO'))}
      ${field('Symbol', inp('symbol', 'NIFTY'))}
      ${field('Instrument', sel('instrument', ['FUTIDX', 'FUTSTK'], 'FUTIDX'))}
      <div class="form-section-title">Strike Selection</div>
      ${field('Strike Type', sel('strike_type', ['Depth_of_Strike', 'Straddle_Width', 'Premium_Range', 'Per_ATM'], 'Depth_of_Strike'))}
      ${field('Depth of Strike', inp('depth', '1'))}
      ${field('Deep Strike', inp('deep', '0'))}
      ${field('Lower Range', inp('lower_range', '0'))}
      ${field('Higher Range', inp('higher_range', '0'))}
      ${field('Shifting Point', inp('shifting_point', '30'))}
      <div class="form-section-title">Exit Rule &amp; Risk Management</div>
      ${field('Measurement Type', sel('ts_type', ['Point', 'Percentage'], 'Point'))}
      ${field('Target', inp('target', '20'))}
      ${field('StopLoss', inp('sl', '20'))}
      ${field('Lot / Quantity', inp('qty', '1'))}
      ${field('Trades Per Day', inp('trade_count', '1'))}
      ${field('Exit Rule', sel('exit_rule', ['Normal', 'Cost to Cost'], 'Normal'))}
      <div class="form-section-title">Time Duration &amp; Other Parameters</div>
      ${field('Entry Time', inp('entry_time', '09:15:00'))}
      ${field('Exit Time', inp('exit_time', '15:25:00'))}
      ${field('Exit Day', sel('exit_day', ['Intraday', 'Delivery'], 'Intraday'))}
      ${field('Trade Execution', sel('trade_execution', ['Mock Trade', 'Live Trade'], 'Mock Trade'))}
      ${field('Unique Name', inp('group', groupName || 'brahmashtra', 'text', 'readonly'))}`;
  } else {
    inner = `
      <div class="form-section-title">Strategy Selection</div>
      ${field('Pattern Type (Strategy)', sel('pattern_type', [['CandlestickPattern', 'Candlestick Pattern'], ['ChartingPattern', 'Charting Pattern']], 'CandlestickPattern'))}
      ${field('Exchange', sel('exchange', ['NFO', 'NSE', 'BSE', 'BFO', 'MCX'], 'NFO'))}
      ${field('Instrument', sel('instrument', ['FUTIDX', 'FUTSTK', 'OPTIDX', 'OPTSTK'], 'FUTIDX'))}
      ${field('Symbol', inp('symbol', 'NIFTY'))}
      <div class="form-section-title">Pattern Settings</div>
      ${field('Time Frame', sel('timeframe', ['1', '3', '5', '15', '30'], '5'))}
      ${field('Market-wise', sel('marketwise', [['All', 'All'], ['Bullish', 'Bullish'], ['Bearish', 'Bearish'], ['Continuation', 'Continuation']], 'All'))}
      ${field('Pattern Name', sel('pattern', CANDLE_PATTERNS, 'Bullish Engulfing'))}
      ${field('Transaction Type', sel('trade_type', ['BUY', 'SELL'], 'BUY'))}
      ${field('Sell Entry (2nd pattern)', sel('show_second', [['No', 'Disabled'], ['Yes', 'Enabled']], 'No'))}
      ${field('Transaction Type 2', sel('trade_type2', ['SELL', 'BUY'], 'SELL'))}
      <div class="form-section-title">Exit Rule &amp; Risk Management</div>
      ${field('Measurement Type', sel('ts_type', ['Point', 'Percantage'], 'Point'))}
      ${field('Target', inp('target', '25'))}
      ${field('StopLoss', inp('sl', '15'))}
      ${field('Quantity / Lot', inp('qty', '1'))}
      ${field('Trades Per Day', inp('trade_count', '3'))}
      ${field('Reversal Exit', sel('reversal_exit', [['Yes', 'Yes'], ['No', 'No']], 'Yes'))}
      <div class="form-section-title">Time Duration &amp; Other Parameters</div>
      ${field('Entry Time', inp('entry_time', '09:20:00'))}
      ${field('Exit Time', inp('exit_time', '15:15:00'))}
      ${field('Exit Day', sel('exit_day', ['Intraday', 'Delivery'], 'Intraday'))}
      ${field('Trade Execution', sel('trade_execution', ['Mock Trade', 'Live Trade'], 'Mock Trade'))}
      ${field('Group', inp('group', groupName || breakName(), 'text', 'readonly'))}`;
  }
  window.__scriptDraft = { type, groupName };
  openModal({
    size: 'modal-lg', title: `📌 Add Script — ${esc(type)} <span class="badge badge-teal">${esc(groupName)}</span>`,
    body: `<form id="script-form" class="form-grid" onsubmit="return false">${inner}</form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button>
             <button class="btn btn-teal btn-sm" onclick="saveScript()">Add Script</button>`,
  });
}
function breakName() { return 'Breakout_' + Math.floor(Math.random() * 900 + 100); }

async function saveScript() {
  const draft = window.__scriptDraft; if (!draft) return;
  const f = readForm('#script-form');
  const { type, groupName } = draft;
  let mainStrategy = type, strategy = '';
  if (type === 'Scalping') { mainStrategy = 'Scalping'; strategy = f.strategy; }
  else if (type === 'Option Strategy') { mainStrategy = 'Option Strategy'; strategy = f.strategy; }
  else { mainStrategy = 'Pattern'; strategy = f.pattern_type; }
  const config = { ...f, strategy, group: groupName };
  const d = await api('/AdminAddscript', 'POST', {
    main_strategy: mainStrategy, strategy, symbol: f.symbol || 'NIFTY', exchange: f.exchange || 'NFO',
    group_name: groupName, config,
  });
  if (d && d.Status) {
    toast(d.message || 'Script Added!', 'success');
    closeModal();
    await pageStrategyBot();
  } else toast((d && d.message) || 'Failed to add script', 'error');
}

/* ---- view details ---- */
async function sbView(id) {
  const g = PAGE.sb.groups.find((x) => x.id === id); if (!g) return;
  const d = await api('/groupstrategies', 'POST', { Group: g.group_name, Strategy: g.strategy_type });
  const scripts = (d && d.Data) || [];
  if (g.strategy_type === 'Option Strategy') {
    for (const s of scripts) {
      const name = s.STG || s.strategy || s.Strategy;
      if (name && !PAGE.sb.playbooks[name]) {
        const pb = await api('/Option_Detail', 'POST', { StrategyName: name });
        if (pb && pb.data && pb.data[0]) PAGE.sb.playbooks[name] = pb.data[0];
      }
    }
  }
  const m = sbMeta(g.strategy_type);
  let body = `<div class="flex items-center gap-8 mb-12 wrap"><span class="badge badge-teal" style="font-size:12.5px;padding:5px 14px">${esc(g.group_name)}</span>
      <span class="badge badge-gray">${esc(g.strategy_type)}</span><span class="badge badge-gray">₹${esc(Number(g.fund_requirement || 0).toLocaleString('en-IN'))} fund</span><span class="badge badge-gray">Risk ${esc(g.risk || 0)}%</span></div>`;
  body += `<div class="small muted mb-12">${esc(g.message || '')}</div>`;
  if (!scripts.length) body += `<div class="empty"><div class="ico">📄</div><div class="t">No scripts in this bot yet</div><div class="s">Use "+ Add Script" to attach a ${esc(g.strategy_type)} script.</div></div>`;
  for (const s of scripts) {
    const cfg = s.config || {};
    body += `<div class="detail-script"><h4><span>${esc(s.STG || s.strategy || s.Strategy || 'Script')}</span>
      <span class="badge ${s.Trading ? 'badge-green' : 'badge-gray'}">${s.Trading ? 'Running' : 'Paused'} · ${esc(s.TaskStatus || 'AddScript')}</span></h4>
      <div class="kv-grid">${Object.entries(cfg).filter(([k, v]) => v !== null && v !== undefined && String(v) !== '' && typeof v !== 'object')
        .map(([k, v]) => `<div class="kv"><div class="k">${esc(k.replace(/_/g, ' '))}</div><div class="v">${esc(String(v))}</div></div>`).join('')}</div>`;
    if (g.strategy_type === 'Option Strategy') {
      const pb = PAGE.sb.playbooks[s.STG || s.strategy];
      if (pb) {
        body += `<div class="playbook"><div class="pb-title">Option Playbook — ${esc(s.STG || s.strategy)}</div>
          ${[['Market Outlook', 'View (Market Outlook)'], ['Strategy', 'Strategy'], ['Risk (Max Loss)', 'Risk (Max Loss)'], ['Reward (Max Profit)', 'Reward (Max Profit)'], ['Breakeven', 'Breakeven Point'], ['Max Profit When?', 'Max Profit When?'], ['Max Loss When?', 'Max Loss When?']]
            .map(([lab, key]) => `<div class="pb-row"><b>${lab}</b><span>${esc(pb[key] || '-')}</span></div>`).join('')}</div>`;
      }
    }
    body += `</div>`;
  }
  const adminBtns = state.user.role === 'admin'
    ? `<button class="btn btn-teal btn-sm" onclick="sbAddScriptTo(${g.id})">+ Add Script</button>
       <button class="btn btn-amber btn-sm" style="background:#fff7ed;color:#b45309;border:1px solid #fed7aa" onclick="closeModal(); sbSquareOff(${g.id})">Square off</button>`
    : '';
  openModal({
    size: 'modal-lg',
    title: `Strategy Details <span class="badge badge-blue" style="font-size:11px;padding:4px 12px;border-radius:999px">${esc(g.group_name)}</span>`,
    body,
    footer: `${adminBtns}<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button>`,
  });
}
async function sbSquareOff(id) {
  const g = PAGE.sb.groups.find((x) => x.id === id); if (!g) return;
  const d = await api('/Squareoff', 'POST', { group_id: id });
  if (d && d.Status) { toast('Square-off executed for ' + g.group_name, 'success'); await pageStrategyBot(); } else toast((d && d.message) || 'Failed', 'error');
}

/* ========================================================================
   STRATEGY TAG
   ======================================================================== */
async function pageStrategyTag() {
  const d = await api('/StrategyTag'); if (!d) return;
  PAGE.tagList = d.Data || [];
  const role = state.user.role;
  const rows = PAGE.tagList.map((t, i) => `<tr data-search="${esc((t.name + ' ' + (t.created_by || '')).toLowerCase())}">
    <td>${i + 1}</td><td><span class="tag-chip">🏷 ${esc(t.name)}</span></td><td>${esc(t.created_by || 'admin')}</td><td>${esc(shortDate(t.created_at))}</td></tr>`).join('');
  const html = `
    ${pageHead('Strategy Tag', 'Strategy Tag', 'Tags used to group signals and filter Trade History', role === 'admin' ? `<button class="btn btn-primary" onclick="openTagModal()">+ Add Strategy Tag</button>` : '')}
    <div class="card mb-12" style="padding:12px 14px"><div class="sb-search"><span class="ico">🔍</span><input placeholder="Search tags..." oninput="filterRows(this.value, '#tag-tbody')"></div></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>TAG</th><th>CREATED BY</th><th>CREATED</th></tr></thead><tbody id="tag-tbody">${rows}</tbody></table></div>`;
  renderShell(location.hash, html);
}
function openTagModal() {
  openModal({
    title: '🏷 Add Strategy Tag',
    body: `<form id="tag-form" onsubmit="return false">${field('Strategy Tag *', inp('Strategytag', '', 'text', 'placeholder="Enter Strategy Tag (min 3 characters)"'))}</form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveTag()">Save Tag</button>`,
  });
}
async function saveTag() {
  const f = readForm('#tag-form');
  const d = await api('/ChartingStretegyTag', 'POST', { Strategytag: f.Strategytag });
  if (d && d.Status) { toast(d.message || 'Tag saved', 'success'); closeModal(); await pageStrategyTag(); }
  else toast((d && d.message) || 'Failed', 'error');
}

/* ========================================================================
   SIGNALS
   ======================================================================== */
function renderSignals() {
  const s = PAGE.sig;
  const rows = s.rows.filter((r) => s.status === 'All' || r.Status === s.status).map((r, i) => `<tr>
    <td>${i + 1}</td>
    <td><b>${esc(r.TSymbol)}</b>${r.Optiontype ? ` <span class="badge badge-gray">${esc(r.Optiontype)}</span>` : ''}</td>
    <td>${esc(shortDT(r.EntryTime))}</td>
    <td><span class="tag-chip">${esc(r.StrategyTag)}</span></td>
    <td><span class="badge ${r.TType === 'BUY' ? 'badge-green' : 'badge-red'}">${r.TType === 'BUY' ? '▲' : '▼'} ${esc(r.TType)}</span></td>
    <td>${fmtNum(r.EntryPrice)}</td>
    <td>${esc(r.Status)}</td>
    <td>${fmtNum(r.Sl)}</td>
    <td>${fmtNum(r.Target)}</td>
    <td>${fmtNum(r.Price)}</td>
    <td>${esc(r.Username)}</td>
    <td>${r.Exittime ? esc(shortDT(r.Exittime)) : '—'}</td>
    <td>${esc(r.Expirydate || '—')}</td>
    <td><span class="badge badge-gray">${esc(r.DataSource || '—')}</span></td>
  </tr>`).join('');
  const addBtn = state.user.role === 'admin' ? `<button class="btn btn-primary" onclick="openSignalModal()">+ Add Signal</button>` : '';
  const html = `
    ${pageHead('Signals', 'Signals', 'Admin charting signals feed — filter by segment, date and status', addBtn)}
    <div class="card mb-16">
      <div class="form-grid" style="grid-template-columns:repeat(4,1fr);align-items:end">
        ${field('Segment', sel('sig-segment', s.segments, s.segment, 'onchange="sigApply()"'))}
        ${field('From Date', `<input type="date" id="sig-from" value="${s.from}" onchange="sigApply()">`)}
        ${field('To Date', `<input type="date" id="sig-to" value="${s.to}" onchange="sigApply()">`)}
        ${field('Status', sel('sig-status', [['All', 'All'], ['Close', 'Close'], ['Not Executed', 'Not Executed']], s.status, 'onchange="sigApply()"'))}
      </div>
    </div>
    <div class="table-wrap"><table class="tbl">
      <thead><tr><th>#</th><th>SYMBOL</th><th>ENTRY TIME</th><th>STRATEGY TAG</th><th>TYPE</th><th>ENTRY PRICE</th><th>STATUS</th><th>SL</th><th>TARGET</th><th>PRICE</th><th>USERNAME</th><th>EXIT TIME</th><th>EXPIRY</th><th>DATA SOURCE</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="14"><div class="empty"><div class="ico">⚡</div><div class="t">No Records Found</div><div class="s">No signals match the selected filters.</div></div></td></tr>`}</tbody>
    </table></div>`;
  renderShell(location.hash, html);
}
async function sigApply() {
  PAGE.sig.segment = $('#sig-segment').value;
  PAGE.sig.from = $('#sig-from').value;
  PAGE.sig.to = $('#sig-to').value;
  PAGE.sig.status = $('#sig-status').value;
  await pageSignals();
}

/* ========================================================================
   TRADE HISTORY
   ======================================================================== */
function thSetTab(tab) {
  PAGE.th.tab = tab; PAGE.th.data = null; PAGE.th.overall = 0;
  pageTradeHistory();
}
async function thGenerate() {
  const ev = (typeof event !== 'undefined') ? event : (window.event || null);
  const btn = ev && ev.target && ev.target.tagName === 'BUTTON' ? ev.target : null;
  if (btn) { btn.disabled = true; btn.textContent = 'Generating...'; }
  const from = $('#th-from').value, to = $('#th-to').value;
  const userSel = $('#th-user'); if (userSel) PAGE.th.user = userSel.value;
  PAGE.th.from = from; PAGE.th.to = to;
  const d = await api('/Tradehistory', 'POST', {
    MainStrategy: PAGE.th.tab === 'All' ? 'All' : PAGE.th.tab,
    Username: ['admin', 'superadmin'].includes(state.user.role) ? (PAGE.th.user || 'AllUser') : 'Admin',
    From_date: from.replace(/-/g, '.'), To_date: to.replace(/-/g, '.'),
  });
  if (d && d.Status) {
    PAGE.th.data = d.data || []; PAGE.th.overall = (d.Overall && d.Overall[0] && d.Overall[0].PnL) || 0;
    $('#th-result').innerHTML = tradeResultHtml();
    toast(`${(d.data || []).length} trades loaded`, 'success');
  } else toast((d && d.message) || 'Failed to load history', 'error');
  if (btn) { btn.disabled = false; btn.textContent = '📜 Generate History'; }
}
function tradeResultHtml() {
  const role = state.user.role;
  const d = PAGE.th.data;
  if (!d) {
    return `<div class="card"><div class="empty"><div class="ico">📜</div><div class="t">No history generated yet</div>
      <div class="s">Select a strategy tab and date range, then click "Generate History" to load trades.</div></div></div>`;
  }
  if (!d.length) return `<div class="card"><div class="empty"><div class="ico">📭</div><div class="t">No Result Found</div><div class="s">No trades for this selection. Try a different date range.</div></div></div>`;
  const total = d.length;
  const pnl = PAGE.th.overall || 0;
  const wins = d.filter((x) => Number(x.PnL) > 0).length;
  const best = Math.max(...d.map((x) => Number(x.PnL) || 0));
  const showFamily = PAGE.th.tab === 'All';
  const showUser = role !== 'user';
  const rows = d.map((x, i) => `<tr>
    <td>${i + 1}</td>
    <td><b>${esc(x.Symbol)}</b><div class="small muted">${esc(x.Token || '')}</div></td>
    ${showFamily ? `<td><span class="badge badge-gray">${esc(x.MainStrategy)}</span></td>` : ''}
    <td>${esc(x.Strategy)}</td>
    <td><span class="badge ${x.TradeType === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(x.TradeType)}</span></td>
    <td class="nowrap">${esc(shortDT(x.ETime))}</td><td>${fmtNum(x.EPrice)}</td>
    <td class="nowrap">${esc(shortDT(x.ExitTime))}</td><td>${fmtNum(x.ExitPrice)}</td>
    <td>${esc(x.Quantity)}</td>
    <td class="${pnlCls(x.PnL)}">${fmtMoney(x.PnL)}</td>
    <td><span class="badge ${x.ExitReason === 'TARGET' ? 'badge-green' : x.ExitReason === 'STOPLOSS' ? 'badge-red' : 'badge-gray'}">${esc(x.ExitReason || '-')}</span></td>
    <td>${esc(x.TradeExecution)}</td>
    ${showUser ? `<td>${esc(x.Username)}</td>` : ''}
  </tr>`).join('');
  return `
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Total Trades</div><div class="value">${total}</div><div class="sub">${esc(PAGE.th.tab)} · ${esc(PAGE.th.from)} → ${esc(PAGE.th.to)}</div></div>
      <div class="kpi ${pnl >= 0 ? 'green' : 'red'}"><div class="label">Total P&amp;L</div><div class="value">${fmtMoney(pnl)}</div><div class="sub">Net realised PnL</div></div>
      <div class="kpi teal"><div class="label">Win Rate</div><div class="value">${Math.round(wins / total * 100)}%</div><div class="sub">${wins} winning trades</div></div>
      <div class="kpi amber"><div class="label">Best Trade</div><div class="value">${fmtMoney(best)}</div><div class="sub">Highest single P&amp;L</div></div>
    </div>
    <div class="card" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line2);flex-wrap:wrap;gap:8px">
        <b style="font-size:13.5px">${esc(PAGE.th.tab)} Trades <span class="muted small" style="font-weight:500">(${total} rows)</span></b>
        <span class="flex gap-8 wrap items-center"><button class="btn btn-outline btn-sm" onclick="thExport()">⬇ CSV</button><button class="btn btn-outline btn-sm" onclick="thExportFile('pdf')">📄 PDF</button><button class="btn btn-outline btn-sm" onclick="thExportFile('xlsx')">📊 Excel</button><button class="btn btn-outline btn-sm" onclick="thExportPng()">🖼 PNG</button></span>
      </div>
      <div style="overflow:auto"><table class="tbl"><thead><tr>
        <th>#</th><th>SYMBOL</th>${showFamily ? '<th>FAMILY</th>' : ''}<th>STRATEGY</th><th>TYPE</th><th>ENTRY TIME</th><th>ENTRY</th><th>EXIT TIME</th><th>EXIT</th><th>QTY</th><th>PNL</th><th>EXIT REASON</th><th>MODE</th>${showUser ? '<th>USER</th>' : ''}
      </tr></thead><tbody>${rows}</tbody></table></div>
    </div>`;
}
function thExport() {
  const d = PAGE.th.data || []; if (!d.length) { toast('Generate history first', 'warn'); return; }
  const cols = ['Symbol', 'MainStrategy', 'Strategy', 'TradeType', 'ETime', 'EPrice', 'ExitTime', 'ExitPrice', 'Quantity', 'PnL', 'ExitReason', 'TradeExecution', 'Username'];
  const csv = [cols.join(','), ...d.map((r) => cols.map((c) => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `TradeHistory_${PAGE.th.tab}_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  toast('CSV exported', 'success');
}

/* ========================================================================
   TRADE RESPONSE / RECONCILIATION
   ======================================================================== */


/* ========================================================================
   PANEL TRACK
   ======================================================================== */
function openPanelModal(id) {
  const p = PAGE.panels.find((x) => x.id === id); if (!p) return;
  openModal({
    size: 'modal-lg', title: `✏️ Edit Panel — @${esc(p.username)}`,
    body: `<form id="panel-form" class="form-grid" onsubmit="return false">
      ${field('Trading Status', sel('trading_status', ['On', 'Off'], p.trading_status))}
      ${field('Admin Signal (AdminStatus)', sel('admin_status', ['On', 'Off'], p.admin_status))}
      ${field('Running Trade', inp('running_trade', p.running_trade, 'number'))}
      ${field('Trade Per Day', inp('trade_per_day', p.trade_per_day, 'number'))}
      ${field('Max Profit', inp('max_profit', p.max_profit, 'number'))}
      ${field('Max Loss', inp('max_loss', p.max_loss, 'number'))}
      ${field('Notes', inp('notes', p.notes || ''), 'span2')}
    </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="savePanel(${id})">Save Panel</button>`,
  });
}
async function savePanel(id) {
  const f = readForm('#panel-form');
  const d = await api('/panels/update', 'PUT', {
    id, trading_status: f.trading_status, admin_status: f.admin_status,
    running_trade: Number(f.running_trade), trade_per_day: Number(f.trade_per_day),
    max_profit: Number(f.max_profit), max_loss: Number(f.max_loss), notes: f.notes,
  });
  if (d && d.Status) { toast(d.message || 'Panel updated', 'success'); closeModal(); await pagePanelTrack(); }
  else toast((d && d.message) || 'Failed', 'error');
}

/* ========================================================================
   PLANS
   ======================================================================== */
async function pagePlans() {
  const admRole = state.user.role === 'admin';
  const [d, rq, pay, pcfg] = await Promise.all([
    api('/plans'), api('/plan-requests').catch(() => ({ Data: [] })),
    admRole ? api('/payments').catch(() => ({ Data: [], summary: {} })) : Promise.resolve(null),
    admRole ? api('/payment/config').catch(() => ({})) : Promise.resolve(null),
  ]);
  if (!d) return;
  PAGE.planList = d.Data || [];
  PAGE.planReqs = (rq && rq.Data) || [];
  PAGE.payList = (pay && pay.Data) || [];
  PAGE.paySummary = (pay && pay.summary) || {};
  PAGE.payCfg = pcfg || {};
  const role = state.user.role;
  const isAdmin = role === 'admin';
  const pending = PAGE.planReqs.filter((r) => r.status === 'Pending');
  const cards = PAGE.planList.map((p) => {
    const cur = role === 'user' && p.id === (state.user.plan_id || 0);
    const myReq = role === 'user' ? PAGE.planReqs.find((r) => r.plan_id === p.id && r.status === 'Pending') : null;
    return `<div class="plan-card ${cur ? 'current' : ''}">
      <div class="flex items-center justify-between"><div class="pn">${esc(p.name)}</div>${cur ? '<span class="badge badge-teal">Current Plan</span>' : (myReq ? '<span class="badge badge-amber">Requested · Pending</span>' : '')}</div>
      <div class="pp">${p.price > 0 ? '₹' + Number(p.price).toLocaleString('en-IN') : 'Free'} <small>/ ${esc(p.duration_days)} days</small></div>
      <div class="pcats">${(p.categories || []).map((c) => `<span class="tag-chip">${esc(c)}</span>`).join('')}</div>
      <div class="pd">${esc(p.description || '')}</div>
      ${role === 'user' ? (cur ? `<button class="btn btn-teal btn-sm" disabled>Active Plan</button>` : (myReq ? `<button class="btn btn-outline btn-sm" disabled>Awaiting admin approval</button>` : `<button class="btn btn-primary btn-sm" onclick="openPlanRequest(${p.id})">Request This Plan</button>`)) : ''}
    </div>`;
  }).join('');
  const reqRows = PAGE.planReqs.map((r) => `<tr>
    <td>#${r.id}</td><td><b>@${esc(r.username)}</b><div class="small muted">${esc(r.user_name || '')}</div></td>
    <td>${esc(r.plan_name || '-')}<div class="small muted">₹${Number(r.plan_price || 0).toLocaleString('en-IN')} / ${esc(r.plan_duration || 30)}d</div></td>
    <td class="small">${esc(r.note || '—')}${r.review_note ? `<div class="small muted">Admin: ${esc(r.review_note)}</div>` : ''}</td>
    <td><span class="badge ${r.status === 'Pending' ? 'badge-amber' : r.status === 'Approved' ? 'badge-green' : 'badge-red'}">${esc(r.status)}</span></td>
    <td class="nowrap">${esc(shortDT(r.created_at))}</td>
    ${isAdmin ? `<td class="nowrap">${r.status === 'Pending' ? `<button class="btn btn-teal btn-xs" onclick="reviewPlanRequest(${r.id}, 'approve')">Approve</button> <button class="btn btn-danger-soft btn-xs" onclick="reviewPlanRequest(${r.id}, 'reject')">Reject</button>` : '<span class="small muted">Reviewed</span>'}</td>` : ''}</tr>`).join('');
  const showReqs = role === 'user' ? PAGE.planReqs.length > 0 : true;
  const reqCard = showReqs ? `<div class="card mt-16"><div class="card-title">Plan Requests ${isAdmin ? `<span class="sub">${pending.length} pending approval</span>` : `<span class="sub">${role === 'subadmin' ? 'Your clients' : 'My requests'}</span>`}</div>
      ${PAGE.planReqs.length ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>USER</th><th>PLAN</th><th>NOTE</th><th>STATUS</th><th>REQUESTED</th>${isAdmin ? '<th>ACTION</th>' : ''}</tr></thead><tbody>${reqRows}</tbody></table></div>`
        : `<div class="empty"><div class="ico">📨</div><div class="t">No plan requests yet</div><div class="s">${role === 'user' ? 'Request a plan above — admin approval updates your plan automatically.' : 'Requests from clients will appear here.'}</div></div>`}</div>` : '';
  const html = `
    ${pageHead('Plans', 'Plans', 'Subscription plans, pricing and strategy category access', isAdmin ? `<button class="btn btn-outline btn-sm" onclick="openPaymentSettingsModal()">💳 Payment Settings</button><button class="btn btn-primary" onclick="openPlanModal()">+ Add Plan</button>` : '')}
    <div class="grid-3">${cards}</div>${isAdmin ? paymentsCardHtml() : ''}${reqCard}`;
  renderShell(location.hash, html);
}
function openPlanRequest(planId) {
  const plan = (PAGE.planList || []).find((x) => x.id === planId); if (!plan) return;
  openModal({
    title: `⬆ Request Plan — ${esc(plan.name)}`,
    body: `<div class="card-soft mb-12"><b>${esc(plan.name)}</b> · ${plan.price > 0 ? '₹' + Number(plan.price).toLocaleString('en-IN') : 'Free'} / ${esc(plan.duration_days)} days
      <div class="small muted" style="margin-top:4px">Categories: ${(plan.categories || []).map(esc).join(', ')}</div></div>
      <form id="plan-req-form" onsubmit="return false">${field('Note for admin (optional)', txta('note', ''))}</form>
      <div class="small muted" style="margin-top:8px">Your request goes to the admin. Once approved, your plan and service end date update automatically.</div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="submitPlanRequest(${planId})">Send Request</button>`,
  });
}
async function submitPlanRequest(planId) {
  const note = ($('#f-note') && $('#f-note').value) || '';
  const d = await api('/plan-request', 'POST', { plan_id: planId, note });
  if (d && d.Status) { toast(d.message || 'Plan request sent', 'success'); closeModal(); await pagePlans(); }
  else toast((d && d.message) || 'Failed', 'error');
}
function reviewPlanRequest(id, action) {
  const label = action === 'approve' ? 'Approve' : 'Reject';
  confirmDialog(`${label} plan request?`, `Are you sure you want to <b>${action}</b> this plan request? Approving immediately updates the client's plan, panel and service end date.`, async () => {
    const d = await api('/plan-requests/review', 'PUT', { id, action });
    if (d && d.Status) { toast(d.message || 'Done', action === 'approve' ? 'success' : 'warn'); await pagePlans(); }
    else toast((d && d.message) || 'Failed', 'error');
  }, label);
}
function openPlanModal() {
  const cats = ['Scalping', 'Option Strategy', 'Pattern', 'Golden Strategy', 'ChartingPlatform'];
  openModal({
    size: 'modal-lg', title: '➕ Add Plan',
    body: `<form id="plan-form" class="form-grid" onsubmit="return false">
      ${field('Plan Name *', inp('name', '', 'text', 'placeholder="e.g. Pro Plan"'))}
      ${field('Price (₹)', inp('price', '1999', 'number'))}
      ${field('Duration (days)', inp('duration_days', '30', 'number'))}
      ${field('Description', inp('description', '', 'text', 'placeholder="Short description"'))}
      <div class="form-section-title">Strategy Categories Included</div>
      <div class="check-list span2" id="plan-cats">${cats.map((c) => `<label class="check-chip"><input type="checkbox" name="categories" value="${esc(c)}" ${c === 'Scalping' ? 'checked' : ''}>${esc(c)}</label>`).join('')}</div>
    </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="savePlan()">Create Plan</button>`,
  });
}
async function savePlan() {
  const f = readForm('#plan-form');
  const categories = $$('#plan-cats input:checked').map((x) => x.value);
  const d = await api('/addnewplan', 'POST', { ...f, price: Number(f.price), duration_days: Number(f.duration_days), categories });
  if (d && d.Status) { toast(d.message || 'Plan created', 'success'); closeModal(); await pagePlans(); }
  else toast((d && d.message) || 'Failed', 'error');
}

/* ========================================================================
   TICKETS
   ======================================================================== */
async function pageTickets() {
  const d = await api('/tickets'); if (!d) return;
  PAGE.tickets = d.Data || [];
  const role = state.user.role;
  const rows = PAGE.tickets.map((t, i) => `<tr data-search="${esc((t.username + ' ' + t.subject + ' ' + t.status).toLowerCase())}">
    <td>${i + 1}</td>${role === 'user' ? '' : `<td><b>@${esc(t.username)}</b></td>`}
    <td><b>${esc(t.subject)}</b><div class="small muted">${esc(t.message)}</div></td>
    <td><span class="badge ${t.status === 'Open' ? 'badge-amber' : t.status === 'Replied' ? 'badge-blue' : 'badge-green'}">${esc(t.status)}</span></td>
    <td class="small">${t.reply ? esc(t.reply) : '<span class="muted">—</span>'}</td>
    <td class="nowrap">${esc(shortDT(t.created_at))}</td>
    ${role === 'user' ? '' : `<td><button class="btn btn-outline btn-xs" onclick="openTicketReply(${t.id})">Reply</button></td>`}</tr>`).join('');
  const html = `
    ${pageHead('Tickets', 'Tickets', 'Support tickets and replies', role === 'user' ? `<button class="btn btn-primary" onclick="openTicketModal()">+ New Ticket</button>` : '')}
    <div class="card mb-12" style="padding:12px 14px"><div class="sb-search"><span class="ico">🔍</span><input placeholder="Search tickets..." oninput="filterRows(this.value, '#ticket-tbody')"></div></div>
    <div class="table-wrap"><table class="tbl"><thead><tr>
      <th>#</th>${role === 'user' ? '' : '<th>USER</th>'}<th>SUBJECT / MESSAGE</th><th>STATUS</th><th>REPLY</th><th>CREATED</th>${role === 'user' ? '' : '<th>ACTION</th>'}
    </tr></thead><tbody id="ticket-tbody">${rows || `<tr><td colspan="7"><div class="empty"><div class="t">No tickets yet</div></div></td></tr>`}</tbody></table></div>`;
  renderShell(location.hash, html);
}
function openTicketModal() {
  openModal({
    title: '🛠 New Ticket',
    body: `<form id="ticket-form" class="form-grid" onsubmit="return false">
      ${field('Subject *', inp('subject', '', 'text', 'placeholder="Short subject"'), 'span2')}
      ${field('Message *', txta('message', ''), 'span2')}
    </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveTicket()">Submit Ticket</button>`,
  });
}
async function saveTicket() {
  const f = readForm('#ticket-form');
  const d = await api('/tickets', 'POST', { subject: f.subject, message: f.message });
  if (d && d.Status) { toast('Ticket submitted', 'success'); closeModal(); await pageTickets(); }
  else toast((d && d.message) || 'Failed', 'error');
}
function openTicketReply(id) {
  const t = PAGE.tickets.find((x) => x.id === id); if (!t) return;
  openModal({
    title: `✉️ Reply — Ticket #${id}`,
    body: `<div class="card-soft mb-12"><b>${esc(t.subject)}</b><div class="small muted">@${esc(t.username)} · ${esc(t.created_at)}</div><div class="mt-8" style="font-size:12.5px">${esc(t.message)}</div></div>
      <form id="reply-form" class="form-grid" onsubmit="return false">
        ${field('Reply', txta('reply', t.reply || ''), 'span2')}
        ${field('Status', sel('status', ['Replied', 'Open', 'Closed'], t.status === 'Open' ? 'Replied' : t.status), 'span2')}
      </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveTicketReply(${id})">Send Reply</button>`,
  });
}
async function saveTicketReply(id) {
  const f = readForm('#reply-form');
  const d = await api('/tickets/reply', 'PUT', { id, reply: f.reply, status: f.status });
  if (d && d.Status) { toast('Ticket updated', 'success'); closeModal(); await pageTickets(); }
  else toast((d && d.message) || 'Failed', 'error');
}

/* ========================================================================
   RELEASE & UPDATES
   ======================================================================== */
async function pageUpdates() {
  const d = await api('/updates'); if (!d) return;
  const role = state.user.role;
  const items = (d.Data || []).map((u) => {
    const dt = String(u.created_at || '').slice(0, 10);
    const day = dt.slice(8, 10) || '01'; const mon = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][Number(dt.slice(5, 7)) - 1] || 'DEC';
    return `<div class="update-item"><div class="update-date"><div class="d">${day}</div><div class="m">${mon}</div></div>
      <div><h4>${esc(u.title)} <span class="badge badge-teal">${esc(u.version || '')}</span></h4>
      <p>${esc(u.description || '')}</p><div class="small muted mt-8">Published ${esc(dt)}</div></div></div>`;
  }).join('');
  const html = `
    ${pageHead('Release & Updates', 'Release & Updates', 'Product releases, new features and announcements', role === 'admin' ? `<button class="btn btn-primary" onclick="openUpdateModal()">+ Publish Update</button>` : '')}
    <div class="timeline">${items || '<div class="card"><div class="empty"><div class="t">No updates yet</div></div></div>'}</div>`;
  renderShell(location.hash, html);
}
function openUpdateModal() {
  openModal({
    size: 'modal-lg', title: '📣 Publish Update',
    body: `<form id="update-form" class="form-grid" onsubmit="return false">
      ${field('Title *', inp('title', '', 'text', 'placeholder="Update title"'), 'span2')}
      ${field('Version', inp('version', 'v2.5.0'))}
      ${field('Published Date', `<input type="date" id="f-date" value="2026-12-17">`)}
      ${field('Description', txta('description', ''), 'span2')}
    </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveUpdate()">Publish</button>`,
  });
}
async function saveUpdate() {
  const f = readForm('#update-form');
  const d = await api('/updates', 'POST', { title: f.title, version: f.version, description: f.description });
  if (d && d.Status) { toast('Update published', 'success'); closeModal(); await pageUpdates(); }
  else toast((d && d.message) || 'Failed', 'error');
}

/* ========================================================================
   SUBADMIN DASHBOARD
   ======================================================================== */
async function pageSubadminDashboard() {
  const d = await api('/subadmindashboard'); if (!d || !d.Status) return;
  const rows = (d.recent || []).map((t) => `<tr><td><b>@${esc(t.username)}</b></td><td>${esc(t.family)}</td><td>${esc(t.strategy)}</td>
    <td class="${pnlCls(t.pnl)}">${fmtMoney(t.pnl)}</td><td class="nowrap">${esc(shortDT(t.created_at))}</td></tr>`).join('');
  const html = `
    ${pageHead('Dashboard', 'Dashboard', `Welcome back, ${esc(state.user.name)} · SubAdmin Panel`, '<span class="badge badge-teal">SubAdmin</span>')}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">My Clients</div><div class="value">${d.clients}</div><div class="sub">${d.active} active · ${d.expired} expired</div></div>
      <div class="kpi green"><div class="label">Active Clients</div><div class="value">${d.active}</div><div class="sub">Service running</div></div>
      <div class="kpi teal"><div class="label">Total Trades</div><div class="value">${d.trades}</div><div class="sub">All allotted strategies</div></div>
      <div class="kpi ${(d.pnl || 0) >= 0 ? 'green' : 'red'}"><div class="label">Total P&amp;L</div><div class="value">${fmtMoney(d.pnl || 0)}</div><div class="sub">Client trades</div></div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-title">Recent Client Trades <a href="#/subadmin/trade-history" class="small">View all →</a></div>
        <div style="overflow:auto"><table class="tbl" style="min-width:480px"><thead><tr><th>CLIENT</th><th>FAMILY</th><th>STRATEGY</th><th>PNL</th><th>TIME</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5"><div class="empty"><div class="t">No trades yet</div></div></td></tr>'}</tbody></table></div></div>
      <div class="card"><div class="card-title">Quick Actions</div>
        <div class="grid-2" style="gap:10px">
          ${[['Clients', '#/subadmin/allclient', '👥'], ['Trade History', '#/subadmin/trade-history', '🕘'], ['Strategy Bot (View)', '#/subadmin/groups', '💡'], ['Panel Track', '#/subadmin/pannel', '▦'], ['All Plan', '#/subadmin/AllPlan', '📄'], ['Tickets', '#/subadmin/tickets', '🛠']]
            .map((x) => `<a href="${x[1]}" class="card-soft flex items-center gap-8" style="color:var(--ink);font-weight:700;font-size:12.5px"><span style="font-size:18px">${x[2]}</span>${x[0]}</a>`).join('')}
        </div>
        <div class="divider"></div>
        <div class="small muted">Your clients are scoped to your subadmin account. You can add clients, track their trades and view strategy bots (view only).</div>
      </div>
    </div>`;
  renderShell(location.hash, html);
}

/* ========================================================================
   USER PAGES
   ======================================================================== */
/* ========================================================================
   CHARTING PLATFORM BOT — NSE_Option / BSE_Option setting cards
   (Aries-style: Trade Status, Admin Signal, Lot, Trade/Day, Max Profit, Max Loss,
    Running Trade, Strategy Tag, Instrument, Symbol, Trade Mode, Save Changes)
   ======================================================================== */
const CHARTING_META = {
  NSE_Option: { exchange: 'NFO', instruments: ['OPTIDX', 'OPTSTK'] },
  BSE_Option: { exchange: 'BFO', instruments: ['IO', 'SO'] },
};
function chStopPolling() {
  if (PAGE.chartingTimer) { clearInterval(PAGE.chartingTimer); PAGE.chartingTimer = null; }
}
async function loadChartingData(username) {
  const d = await api('/ChartingPlatformData/' + encodeURIComponent(username));
  if (!d || !d.Status) return;
  const order = (d.Segments && d.Segments.length ? d.Segments : ['NSE_Option', 'BSE_Option']).filter((s) => CHARTING_META[s]);
  const c = { username, order, tagOptions: d.Tags || [], stats: d.Stats || {}, drafts: {}, symbolOptions: {} };
  (d.Client || []).forEach((x) => {
    if (!CHARTING_META[x.Segment]) return;
    c.drafts[x.Segment] = {
      segment: x.Segment, exchange: x.Exchange || CHARTING_META[x.Segment].exchange,
      instrument: x.Instrument || CHARTING_META[x.Segment].instruments[0],
      status: x.Status === 'On', adminStatus: (x.AdminStatus || x.ASStatus) === 'On',
      lots: String(x.Lot != null ? x.Lot : (x.Quantity != null ? x.Quantity : 1)),
      tradeCount: String(x.TradeCount != null ? x.TradeCount : 0),
      maxProfit: String(x.MaxProfit != null ? x.MaxProfit : 0),
      maxLoss: String(x.MaxLoss != null ? x.MaxLoss : 0),
      runningTrade: String(x.RunningTrade != null ? x.RunningTrade : 2),
      tags: Array.isArray(x.StrategyTag) ? x.StrategyTag.slice() : (Array.isArray(x.Strategytag) ? x.Strategytag.slice() : []),
      symbols: Array.isArray(x.symbols) ? x.symbols.slice() : (Array.isArray(x.Symbols) ? x.Symbols.slice() : []),
      symbolLots: Object.assign({}, x.symbolLots || {}),
      exitDay: x.ExitDay === 'Delivery' ? 'Delivery' : 'Intraday',
      fund: String(x.Fund != null ? x.Fund : 0), saved: !!x.saved,
    };
  });
  order.forEach((seg) => {
    if (!c.drafts[seg]) {
      c.drafts[seg] = { segment: seg, exchange: CHARTING_META[seg].exchange, instrument: CHARTING_META[seg].instruments[0],
        status: false, adminStatus: true, lots: '1', tradeCount: seg === 'BSE_Option' ? '10' : '20', maxProfit: '0', maxLoss: '0',
        runningTrade: '2', tags: (d.Tags || []).slice(), symbols: [], symbolLots: {}, exitDay: 'Intraday', fund: '0', saved: false };
    }
  });
  PAGE.charting = c;
  await Promise.all(order.map(async (seg) => {
    const dr = c.drafts[seg];
    if (!dr) return;
    const r = await api('/GetSym', 'POST', { Exchange: dr.exchange, Instrument: dr.instrument });
    c.symbolOptions[seg] = (r && r.Status && Array.isArray(r.Symbol)) ? r.Symbol : [];
  }));
}
function chDraft(seg, field, value) {
  const c = PAGE.charting; if (!c || !c.drafts[seg]) return;
  c.drafts[seg][field] = value;
}
function chToggle(seg, field, checked) {
  const c = PAGE.charting; if (!c || !c.drafts[seg]) return;
  c.drafts[seg][field] = !!checked;
}
function chTagAdd(seg, tag) {
  const dr = PAGE.charting && PAGE.charting.drafts[seg]; if (!dr || !tag) return;
  if (!dr.tags.includes(tag)) dr.tags.push(tag);
  chRenderCard(seg);
}
function chTagRemove(seg, tag) {
  const dr = PAGE.charting && PAGE.charting.drafts[seg]; if (!dr) return;
  dr.tags = dr.tags.filter((t) => t !== tag);
  chRenderCard(seg);
}
function chSymbolAdd(seg, sym) {
  const dr = PAGE.charting && PAGE.charting.drafts[seg]; if (!dr || !sym) return;
  if (!dr.symbols.includes(sym)) {
    dr.symbols.push(sym);
    if (dr.symbolLots[sym] == null) dr.symbolLots[sym] = dr.lots || '1';
  }
  chRenderCard(seg);
}
function chSymbolRemove(seg, sym) {
  const dr = PAGE.charting && PAGE.charting.drafts[seg]; if (!dr) return;
  dr.symbols = dr.symbols.filter((s) => s !== sym);
  delete dr.symbolLots[sym];
  chRenderCard(seg);
}
function chSymbolLot(seg, sym, val) {
  const dr = PAGE.charting && PAGE.charting.drafts[seg]; if (!dr) return;
  dr.symbolLots[sym] = val;
}
async function chInstrumentChange(seg, instrument) {
  const c = PAGE.charting; if (!c || !c.drafts[seg]) return;
  const dr = c.drafts[seg];
  dr.instrument = instrument;
  const r = await api('/GetSym', 'POST', { Exchange: dr.exchange, Instrument: dr.instrument });
  const opts = (r && r.Status && Array.isArray(r.Symbol)) ? r.Symbol : [];
  c.symbolOptions[seg] = opts;
  dr.symbols = dr.symbols.filter((s) => opts.includes(s));
  Object.keys(dr.symbolLots).forEach((s) => { if (!dr.symbols.includes(s)) delete dr.symbolLots[s]; });
  chRenderCard(seg);
}
function chSetMode(seg, mode) {
  const dr = PAGE.charting && PAGE.charting.drafts[seg]; if (!dr) return;
  dr.exitDay = mode === 'Delivery' ? 'Delivery' : 'Intraday';
  chRenderCard(seg);
}
function chStatsHtml(st) {
  if (!st) return '';
  const pnl = Number(st.pnl_today || 0);
  const bits = [
    `<b>${Number(st.trades_today || 0)}/${Number(st.trade_limit || 0)}</b> trades today`,
    `<b>${Number(st.open || 0)}/${Number(st.running_limit || 0)}</b> open`,
    `P&amp;L <b class="${pnl >= 0 ? 'pnl-pos' : 'pnl-neg'}">${fmtMoney(pnl)}</b>`,
  ];
  if (Number(st.open || 0) > 0) bits.push(`Open P&amp;L ${fmtMoney(Number(st.open_pnl || 0))}`);
  const labels = { off: 'Trade Status OFF', admin_off: 'Admin Signal OFF', max_profit: 'Max Profit reached — paused',
    max_loss: 'Max Loss reached — paused', trade_limit: 'Trade/Day limit reached', running_limit: 'Running Trade limit reached' };
  const tail = st.stopped
    ? `<span class="ch-stat-pill warn">${esc(labels[st.stopped] || st.stopped)}</span>`
    : `<span class="ch-stat-pill on">Bot active</span>`;
  return bits.join(' · ') + ' ' + tail;
}
function chartingField(label, input, tip) {
  return `<div class="ch-field"><label>${esc(label)}${tip ? ` <span class="ch-info" title="${escAttr(tip)}">i</span>` : ''}</label>${input}</div>`;
}
function chartingCardHtml(seg) {
  const c = PAGE.charting; if (!c) return '';
  const dr = c.drafts[seg]; if (!dr) return '';
  const meta = CHARTING_META[seg] || { instruments: [] };
  const allTags = c.tagOptions || [];
  const remTags = allTags.filter((t) => !dr.tags.includes(t));
  const symOpts = c.symbolOptions[seg] || [];
  const remSyms = symOpts.filter((s) => !dr.symbols.includes(s));
  const st = (c.stats || {})[seg];
  const chips = (vals, kind) => vals.map((v) => `<span class="ch-chip">${esc(v)}<button type="button" title="Remove" onclick="${kind === 'tag' ? 'chTagRemove' : 'chSymbolRemove'}('${escAttr(seg)}','${escAttr(v)}')">×</button></span>`).join('');
  const sel = (kind, opts, placeholder, fn) => `<select class="ch-add-sel" onchange="if(this.value){${fn}('${escAttr(seg)}',this.value);this.value='';}">
      <option value="">${esc(placeholder)}</option>${opts.map((o) => `<option value="${escAttr(o)}">${esc(o)}</option>`).join('')}</select>`;
  return `<div class="ch-card" id="ch-card-${escAttr(seg)}">
    <div class="ch-head"><div class="ch-title">${esc(seg)}</div>
      <button type="button" class="btn btn-outline btn-xs ch-view-btn" onclick="openChartingSignals('${escAttr(seg)}')">View Signal</button></div>
    <div class="ch-body">
      <div class="ch-toggles">
        <label class="ch-toggle"><span>Trade Status</span><span class="switch"><input type="checkbox" ${dr.status ? 'checked' : ''} onchange="chToggle('${escAttr(seg)}','status',this.checked)"><span class="switch-slider"></span></span></label>
        <label class="ch-toggle ch-toggle-right"><span>Admin Signal</span><span class="switch"><input type="checkbox" ${dr.adminStatus ? 'checked' : ''} onchange="chToggle('${escAttr(seg)}','adminStatus',this.checked)"><span class="switch-slider"></span></span></label>
      </div>
      <div class="ch-grid">
        ${chartingField('Lot', `<input type="number" min="1" step="1" value="${escAttr(dr.lots)}" oninput="chDraft('${escAttr(seg)}','lots',this.value)">`, 'Number of lots per trade')}
        ${chartingField('Trade/Day', `<input type="number" min="1" step="1" value="${escAttr(dr.tradeCount)}" oninput="chDraft('${escAttr(seg)}','tradeCount',this.value)">`, 'Maximum number of trades allowed per day for this segment')}
        ${chartingField('Max Profit', `<input type="number" min="0" step="1" value="${escAttr(dr.maxProfit)}" oninput="chDraft('${escAttr(seg)}','maxProfit',this.value)">`, 'Stop trading for the day when profit reaches this amount (0 = no limit)')}
        ${chartingField('Max Loss', `<input type="number" min="0" step="1" value="${escAttr(dr.maxLoss)}" oninput="chDraft('${escAttr(seg)}','maxLoss',this.value)">`, 'Stop trading for the day when loss reaches this amount (0 = no limit)')}
        ${chartingField('Running Trade', `<input type="number" min="1" step="1" value="${escAttr(dr.runningTrade)}" oninput="chDraft('${escAttr(seg)}','runningTrade',this.value)">`, 'Maximum open trades at the same time')}
        <div class="ch-field"><label>Strategy Tag</label>
          <div class="ch-multi-box"><div class="ch-chips">${chips(dr.tags, 'tag') || '<span class="ch-ph">Select...</span>'}</div>
            ${sel('tag', remTags, allTags.length ? (remTags.length ? 'Select...' : 'All selected') : 'No Strategy Tags allotted — ask Admin', 'chTagAdd')}</div></div>
        <div class="ch-field"><label>Instrument</label>
          <select onchange="chInstrumentChange('${escAttr(seg)}', this.value)">${meta.instruments.map((i) => `<option value="${escAttr(i)}" ${dr.instrument === i ? 'selected' : ''}>${esc(i)}</option>`).join('')}</select></div>
        <div class="ch-field"><label>Symbol</label>
          <div class="ch-multi-box"><div class="ch-chips">${chips(dr.symbols, 'sym') || '<span class="ch-ph">Select Symbol</span>'}</div>
            ${sel('sym', remSyms, remSyms.length ? 'Select Symbol' : 'No symbols', 'chSymbolAdd')}</div></div>
      </div>
      ${dr.symbols.length ? `<div class="ch-symlots">${dr.symbols.map((s) => `<div class="ch-field"><label>${esc(s)} Lot</label><input type="number" min="1" step="1" value="${escAttr(dr.symbolLots[s] != null ? dr.symbolLots[s] : dr.lots)}" oninput="chSymbolLot('${escAttr(seg)}','${escAttr(s)}',this.value)"></div>`).join('')}</div>` : ''}
      <div class="ch-mode-label">Trade Mode</div>
      <div class="ch-mode-btns">
        <button type="button" class="ch-mode-btn ${dr.exitDay === 'Intraday' ? 'active' : ''}" onclick="chSetMode('${escAttr(seg)}','Intraday')">Intraday</button>
        <button type="button" class="ch-mode-btn ${dr.exitDay === 'Delivery' ? 'active' : ''}" onclick="chSetMode('${escAttr(seg)}','Delivery')">Delivery</button>
      </div>
      <button type="button" class="btn ch-save-btn" onclick="saveChartingSettings('${escAttr(seg)}')">Save Changes</button>
      <div class="ch-stats" data-ch-stats="${escAttr(seg)}">${chStatsHtml(st)}</div>
    </div></div>`;
}
function chRenderCard(seg) {
  const el = document.getElementById('ch-card-' + seg);
  if (el) el.outerHTML = chartingCardHtml(seg);
}
function chValidate(seg) {
  const dr = PAGE.charting && PAGE.charting.drafts[seg]; if (!dr) return ['Missing segment settings'];
  const errs = [];
  const lot = Number(dr.lots), tc = Number(dr.tradeCount), mp = Number(dr.maxProfit), ml = Number(dr.maxLoss), rt = Number(dr.runningTrade);
  if (dr.lots === '' || !isFinite(lot) || lot < 1) errs.push('Lot must be at least 1.');
  else if (lot > 100) errs.push('Maximum 100 Lots allowed.');
  if (dr.tradeCount === '' || !isFinite(tc) || tc < 1) errs.push('Trade/Day must be greater than 0.');
  if (dr.maxProfit === '' || !isFinite(mp) || mp < 0) errs.push('Max Profit cannot be negative.');
  if (dr.maxLoss === '' || !isFinite(ml) || ml < 0) errs.push('Max Loss cannot be negative.');
  if (dr.runningTrade === '' || !isFinite(rt) || rt < 1) errs.push('Running Trade must be greater than 0.');
  if ((PAGE.charting.tagOptions || []).length > 0 && (!dr.tags || !dr.tags.length)) errs.push('At least one strategy tag must be selected.');
  return errs;
}
async function saveChartingSettings(seg) {
  const c = PAGE.charting; if (!c || !c.drafts[seg]) return;
  const errs = chValidate(seg);
  if (errs.length) { toast(errs[0], 'error'); return; }
  const dr = c.drafts[seg];
  const payload = {
    Username: c.username, Segment: seg, Exchange: dr.exchange, Instrument: dr.instrument,
    Status: dr.status ? 'On' : 'Off', ASStatus: dr.adminStatus ? 'On' : 'Off',
    TradeCount: Number(dr.tradeCount) || 0, RunningTrade: Number(dr.runningTrade) || 0,
    MaxProfit: Number(dr.maxProfit) || 0, MaxLoss: Number(dr.maxLoss) || 0,
    Lot: Number(dr.lots) || 1, Quantity: Number(dr.lots) || 1, Fund: Number(dr.fund) || 0,
    ExitDay: dr.exitDay || 'Intraday', Strategytag: dr.tags || [], StrategyTag: dr.tags || [],
    symbols: dr.symbols || [],
    SymbolLots: (dr.symbols || []).map((s) => ({ Symbol: s, Lot: Number(dr.symbolLots[s]) || Number(dr.lots) || 1 })),
  };
  const d = await api('/ChartingPlatformStatus', 'POST', payload);
  if (d && d.Status) {
    toast(d.message || 'ChartingPlatform settings saved', 'success');
    PAGE.udTab = 'ChartingPlatform';
    await pageUserDashboard();
  } else toast((d && d.message) || 'Could not save ChartingPlatform settings', 'error');
}
async function switchUdTab(f) {
  PAGE.udTab = f;
  if (f === 'ChartingPlatform' && !PAGE.charting) {
    try { await loadChartingData(state.user.username); } catch (e) { /* ignore */ }
  }
  renderUserDashboard();
}
function chStartPolling() {
  chStopPolling();
  PAGE.chartingTimer = setInterval(async () => {
    if (!location.hash.includes('/user/dashboard') || PAGE.udTab !== 'ChartingPlatform' || !PAGE.charting || !state.token) { chStopPolling(); return; }
    const username = PAGE.charting.username || (state.user || {}).username;
    const d = await api('/ChartingPlatformStats/' + encodeURIComponent(username));
    if (!d || !d.Status || !d.Data) return;
    PAGE.charting.stats = d.Data;
    document.querySelectorAll('[data-ch-stats]').forEach((el) => {
      const seg = el.getAttribute('data-ch-stats');
      el.innerHTML = chStatsHtml(d.Data[seg]);
    });
  }, 5000);
}
async function openChartingSignals(segment) {
  const qs = segment ? ('?segment=' + encodeURIComponent(segment)) : '';
  const d = await api('/user/charting-signals' + qs);
  if (!d || !d.Status) { toast((d && d.message) || 'Could not load signals', 'error'); return; }
  const rows = (d.Data || []).map((s) => `<tr>
      <td class="nowrap small muted">${esc(shortDT(s.entry_time))}</td>
      <td>${esc(s.SegmentName || s.segment)}</td>
      <td><b>${esc(s.tsymbol || s.index_name || '')}</b><div class="small muted">${esc(s.contract_symbol || '')}</div></td>
      <td><span class="badge ${String(s.ttype || '').toUpperCase() === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(s.ttype || '')}</span></td>
      <td class="num">${fmtNum(s.entry_price, 2)}</td>
      <td class="num">${fmtNum(s.price, 2)}</td>
      <td><span class="badge ${s.status === 'Close' ? 'badge-green' : 'badge-amber'}">${esc(s.status || '')}</span></td>
      <td><span class="tag-chip">${esc(s.strategy_tag || '—')}</span></td>
      <td class="num">${fmtNum(s.lots, 0)}</td>
      <td>${esc(s.trade_mode || '')}</td>
    </tr>`).join('');
  openModal({
    size: 'modal-lg', title: `📡 ChartingPlatform Signals${segment ? ' — ' + esc(segment) : ''}`,
    body: `<div class="small muted" style="margin-bottom:8px">Latest ChartingPlatform bot signals &amp; executed trades${segment ? ' for ' + esc(segment) : ''}. Signals are generated when Save Changes runs with Trade Status &amp; Admin Signal ON.</div>
      <div style="overflow:auto;max-height:430px"><table class="tbl" style="min-width:840px"><thead><tr><th>TIME</th><th>SEGMENT</th><th>SYMBOL</th><th>TYPE</th><th>ENTRY</th><th>PRICE</th><th>STATUS</th><th>TAG</th><th>LOTS</th><th>MODE</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="10"><div class="empty"><div class="ico">📡</div><div class="t">No ChartingPlatform signals yet</div><div class="s">Turn ON Trade Status &amp; Admin Signal on NSE_Option / BSE_Option and press Save Changes.</div></div></td></tr>'}</tbody></table></div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button>`,
  });
}

async function pageUserDashboard() {
  const d = await api('/userdashboard'); if (!d || !d.Status) return;
  if (d.user) { state.user = { ...state.user, ...d.user }; localStorage.setItem('ap_user', JSON.stringify(state.user)); }
  PAGE.ud = d;
  chStopPolling();
  const families = FAMILY_ORDER.filter((f) => (d.scripts || []).some((s) => s.family === f) || f === 'ChartingPlatform');
  if (!PAGE.udTab || !families.includes(PAGE.udTab)) PAGE.udTab = families[0] || 'ChartingPlatform';
  PAGE.udFamilies = families;
  if (families.includes('ChartingPlatform')) {
    try { await loadChartingData(state.user.username); } catch (e) { /* ignore */ }
  }
  renderUserDashboard();
}
function renderUserDashboard() {
  const d = PAGE.ud; const u = d.user; const plan = d.plan;
  const families = PAGE.udFamilies || [];
  const scripts = (d.scripts || []).filter((s) => s.family === PAGE.udTab);
  const rows = scripts.map((s) => {
    const c = s.config || {};
    return `<tr>
      <td><b>${esc(s.strategy)}</b><div class="small muted">${esc(s.owner || '')}</div></td>
      <td><b>${esc(s.symbol)}</b><div class="small muted">${esc(s.exchange || '')}</div></td>
      <td>${esc(c.lot ?? c.qty ?? '1')}</td>
      <td>${esc(c.target ?? '-')} ${esc(c.ts_type || '')}</td>
      <td>${esc(c.sl ?? '-')} ${esc(c.ts_type || '')}</td>
      <td>${esc(c.entry_time || '09:15')} – ${esc(c.exit_time || '15:14')}</td>
      <td><span class="badge ${String(c.trade_execution || '').toLowerCase().startsWith('mock') ? 'badge-blue' : 'badge-amber'}">${esc(c.trade_execution || 'Mock Trade')}</span></td>
      <td>${s.active ? '<span class="badge badge-green"><span class="dot on" style="margin-right:2px"></span>Active</span>' : '<span class="badge badge-red"><span class="dot off" style="margin-right:2px"></span>Paused</span>'}</td>
      <td><button class="btn ${s.active ? 'btn-outline' : 'btn-teal'} btn-xs" onclick="userToggleScript(${s.id}, ${s.active ? 'false' : 'true'})">${s.active ? 'Pause' : 'Continue'}</button></td>
    </tr>`;
  }).join('');
  const isCharting = PAGE.udTab === 'ChartingPlatform';
  const tableHtml = `<div style="overflow:auto"><table class="tbl"><thead><tr><th>STRATEGY</th><th>SYMBOL</th><th>LOT</th><th>TARGET</th><th>STOP LOSS</th><th>TIME WINDOW</th><th>EXECUTION</th><th>STATUS</th><th>ACTION</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`;
  const emptyHtml = `<div class="empty"><div class="ico">📄</div><div class="t">No strategies allotted yet</div><div class="s">Contact your admin to allot a plan with strategy scripts.</div></div>`;
  let contentHtml;
  if (isCharting) {
    const cardsHtml = PAGE.charting
      ? `<div class="ch-wrap">${PAGE.charting.order.map((seg) => chartingCardHtml(seg)).join('')}</div>`
      : `<div class="empty"><div class="t">Loading ChartingPlatform settings…</div></div>`;
    contentHtml = cardsHtml + (scripts.length ? `<div class="ch-allotted-title">Allotted ChartingPlatform Scripts</div>${tableHtml}` : '');
  } else {
    contentHtml = families.length ? tableHtml : emptyHtml;
  }
  const html = `
    <div class="welcome-banner">
      <div><h2>Welcome, ${esc(u.name || u.username)} 👋</h2>
        <div class="sub">Plan: ${esc(plan ? plan.name : '—')} · Service end ${esc(shortDate(u.service_end))} · ${esc(u.account_type === 'live' ? 'Live Account' : u.account_type === 'demo' ? 'Free Demo Account' : 'Three Days Live Account')}</div></div>
      <div class="welcome-chips">
        <span class="welcome-chip">${d.status === 'active' ? '● Active' : '● Expired'}</span>
        <span class="welcome-chip">${esc(plan ? plan.name : 'No Plan')}</span>
        <span class="welcome-chip">Service end: ${esc(shortDate(u.service_end))}</span>
      </div>
    </div>
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Allotted Strategies</div><div class="value">${d.stats.total_scripts}</div><div class="sub">Across ${families.length} families</div></div>
      <div class="kpi green"><div class="label">Active Strategies</div><div class="value">${d.stats.active_scripts}</div><div class="sub">Trading enabled</div></div>
      <div class="kpi teal"><div class="label">My Trades</div><div class="value">${d.stats.trades}</div><div class="sub">All time</div></div>
      <div class="kpi ${(d.stats.pnl || 0) >= 0 ? 'green' : 'red'}"><div class="label">Total P&amp;L</div><div class="value">${fmtMoney(d.stats.pnl || 0)}</div><div class="sub">Net realised</div></div>
    </div>
    <div class="card mb-16">
      <div class="card-title"><span>${isCharting ? 'ChartingPlatform Bot' : 'My Strategies'} <span class="sub">${isCharting ? 'NSE_Option &amp; BSE_Option bot settings — applied to ChartingPlatform bot trades' : 'Toggle a script ON / OFF with Continue / Discontinue'}</span></span>${isCharting
        ? `<button class="btn btn-teal btn-sm" onclick="openChartingSignals('')">Signals</button>`
        : `<button class="btn btn-teal btn-sm" onclick="openUserAddScript()">+ Add Script</button>`}</div>
      <div class="pill-tabs">${families.map((f) => `<button class="pill-tab ${PAGE.udTab === f ? 'active' : ''}" onclick="switchUdTab('${f}')">${esc(f)}<span class="cnt">${d.scripts.filter((s) => s.family === f).length}</span></button>`).join('')}</div>
      ${contentHtml}
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-title">Plan Allowances <a href="#/user/all/plan" class="small">View plans →</a></div>
        <div class="flex wrap gap-8">${(plan?.categories || []).map((c) => `<span class="tag-chip">${esc(c)}</span>`).join('') || '<span class="muted">No plan categories</span>'}</div>
        <div class="divider"></div>
        <div class="small muted">${esc(plan?.description || '')}</div></div>
      <div class="card"><div class="card-title">Recent Trades <a href="#/user/tradehistory" class="small">Trade History →</a></div>
        <div style="overflow:auto"><table class="tbl" style="min-width:420px"><thead><tr><th>STRATEGY</th><th>SYMBOL</th><th>PNL</th><th>TIME</th></tr></thead>
        <tbody>${(d.recent_trades || []).map((t) => `<tr><td><b>${esc(t.strategy_name)}</b><div class="small muted">${esc(t.strategy_family)}</div></td><td>${esc(t.symbol)}</td><td class="${pnlCls(t.pnl)}">${fmtMoney(t.pnl)}</td><td class="nowrap">${esc(shortDT(t.created_at))}</td></tr>`).join('') || '<tr><td colspan="4"><div class="empty"><div class="t">No trades yet</div></div></td></tr>'}</tbody></table></div></div>
    </div>`;
  renderShell(location.hash, html);
  if (isCharting && PAGE.charting) chStartPolling();
}
async function userToggleScript(id, active) {
  const d = await api('/user/script-toggle', 'POST', { client_script_id: id, active });
  if (d && d.Status) { toast(d.message || 'Updated', active ? 'success' : 'warn'); await pageUserDashboard(); }
  else toast((d && d.message) || 'Failed', 'error');
}

/* user strategy tags */
async function pageUserTags() {
  const d = await api('/user/tags'); if (!d) return;
  const rows = d.Data || [];
  const html = `
    ${pageHead('Strategy Tag', 'Strategy Tag', 'Strategy tags allotted to your account')}
    <div class="card mb-16"><div class="card-title">My Tags <span class="sub">${rows.length} allotted</span></div>
      <div class="flex wrap gap-8">${rows.map((t) => `<span class="tag-chip" style="font-size:12px;padding:6px 13px">🏷 ${esc(t.name)}</span>`).join('') || '<span class="muted">No tags allotted yet</span>'}</div>
      <div class="divider"></div>
      <div class="small muted">These tags are allotted by your admin. They group charting signals and filter trade history.</div></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>TAG</th><th>CREATED</th></tr></thead>
      <tbody>${rows.map((t, i) => `<tr><td>${i + 1}</td><td><span class="tag-chip">${esc(t.name)}</span></td><td>${esc(shortDate(t.created_at))}</td></tr>`).join('')}</tbody></table></div>`;
  renderShell(location.hash, html);
}

/* user net pnl */
async function pageNetPnl() {
  const d = await api('/netpnl'); if (!d || !d.Status) return;
  const daily = d.daily || [];
  const maxAbs = Math.max(1, ...daily.map((x) => Math.abs(x.pnl)));
  const bars = daily.slice(-14).map((x) => {
    const h = Math.max(4, Math.round(Math.abs(x.pnl) / maxAbs * 105));
    return `<div class="bar-col"><div class="bar-val ${pnlCls(x.pnl)}" style="font-size:9.5px">${x.pnl >= 0 ? '+' : ''}${Math.round(x.pnl)}</div>
      <div class="bar ${x.pnl >= 0 ? 'pos' : 'neg'}" style="height:${h}px"></div><div class="bar-lbl">${esc(String(x.date).slice(5))}</div></div>`;
  }).join('');
  const b = d.best, w = d.worst;
  const html = `
    ${pageHead('Net P&L', 'Net P&L', 'Profit & loss analytics for your account')}
    <div class="kpi-grid">
      <div class="kpi ${(d.total_pnl || 0) >= 0 ? 'green' : 'red'}"><div class="label">Total P&amp;L</div><div class="value">${fmtMoney(d.total_pnl || 0)}</div><div class="sub">${d.trades} closed trades</div></div>
      <div class="kpi teal"><div class="label">Win Rate</div><div class="value">${d.win_rate}%</div><div class="sub">Winning trades</div></div>
      <div class="kpi amber"><div class="label">Best Trade</div><div class="value">${b ? fmtMoney(b.pnl) : '—'}</div><div class="sub">${b ? esc(b.strategy_name + ' · ' + b.symbol) : ''}</div></div>
      <div class="kpi red"><div class="label">Worst Trade</div><div class="value">${w ? fmtMoney(w.pnl) : '—'}</div><div class="sub">${w ? esc(w.strategy_name + ' · ' + w.symbol) : ''}</div></div>
    </div>
    <div class="card mb-16"><div class="card-title">Daily P&amp;L <span class="sub">Last ${Math.min(14, daily.length)} trading days</span></div>
      <div class="bar-chart">${bars || '<span class="muted small">No data</span>'}</div></div>
    <div class="card"><div class="card-title">P&amp;L by Strategy</div>
      <div style="overflow:auto"><table class="tbl"><thead><tr><th>STRATEGY FAMILY</th><th>TRADES</th><th>WIN RATE</th><th>NET P&amp;L</th></tr></thead>
      <tbody>${(d.by_strategy || []).map((s) => `<tr><td><b>${esc(s.strategy)}</b></td><td>${s.trades}</td><td>${s.win_rate}%</td><td class="${pnlCls(s.pnl)}">${fmtMoney(s.pnl)}</td></tr>`).join('')}</tbody></table></div></div>`;
  renderShell(location.hash, html);
}

async function pageDescription() {
  const d = await api('/settings'); const st = (d && d.Data) || {};
  const html = `
    ${pageHead('Description', 'Description', 'Platform information and risk disclaimer')}
    <div class="card mb-16"><div class="card-title">${esc(st.company_name || 'Aries India Research')} <span class="sub">Strategy Automation Panel</span></div>
      <p style="font-size:13px;line-height:1.75;color:#334155">${esc(st.disclaimer || '')}</p></div>
    <div class="card"><div class="card-title">System Information</div>
      <div class="stat-row">
        <div class="stat-mini"><div class="l">Data Feed</div><div class="v">${esc(st.data_feed || 'Active')}</div></div>
        <div class="stat-mini"><div class="l">Data Start</div><div class="v" style="font-size:13.5px">${esc(st.data_start_time || '—')}</div></div>
        <div class="stat-mini"><div class="l">My Plan</div><div class="v" style="font-size:13.5px">${esc((PAGE.planList || []).find((p) => p.id === state.user.plan_id)?.name || '—')}</div></div>
      </div></div>`;
  renderShell(location.hash, html);
}

/* ========================================================================
   Router
   ======================================================================== */
const ROUTES = {
  '#/superadmin/dashboard': { roles: ['superadmin'], render: pageSuperDashboard },
  '#/superadmin/admins': { roles: ['superadmin'], render: pageSuperAdmins },
  '#/superadmin/amounts': { roles: ['superadmin'], render: pageSuperAmounts },
  '#/superadmin/offers': { roles: ['superadmin'], render: pageSuperOffers },
  '#/superadmin/broker-responses': { roles: ['superadmin'], render: pageSuperBrokerResponses },
  '#/superadmin/panels': { roles: ['superadmin'], render: pageSuperPanels },
  '#/superadmin/client-update': { roles: ['superadmin'], render: pageSuperClientUpdate },
  '#/superadmin/api-info': { roles: ['superadmin'], render: pageSuperApiInfo },
  '#/superadmin/permissions': { roles: ['superadmin'], render: pagePermissions },

  '#/admin/dashboard': { roles: ['admin', 'superadmin'], render: pageAdminDashboard },
  '#/admin/clientservice': { roles: ['admin'], render: pageClients },
  '#/admin/clientip': { roles: ['admin'], render: pageClientIp },
  '#/admin/allSubadmin': { roles: ['admin'], render: pageSubadmins },
  '#/admin/tradehistory': { roles: ['admin', 'superadmin'], render: pageTradeHistory },
  '#/admin/trade-response': { roles: ['admin', 'superadmin'], render: pageTradeResponse },
  '#/admin/OrderBookReconciliation': { roles: ['admin', 'superadmin'], render: pageReconciliation },
  '#/admin/signals': { roles: ['admin', 'superadmin'], render: pageSignals },
  '#/admin/strategygroup': { roles: ['admin'], render: pageStrategyBot },
  '#/admin/Strategy-tag': { roles: ['admin'], render: pageStrategyTag },
  '#/admin/pannel': { roles: ['admin', 'superadmin'], render: pagePanelTrack },
  '#/admin/allplan': { roles: ['admin'], render: pagePlans },
  '#/admin/tickets': { roles: ['admin', 'superadmin'], render: pageTickets },
  '#/admin/release-updates': { roles: ['admin', 'superadmin'], render: pageUpdates },
  '#/admin/market': { roles: ['admin', 'superadmin'], render: pageLiveMarket },
  '#/admin/backtest': { roles: ['admin', 'superadmin'], render: pageBacktest },
  '#/admin/option-chain': { roles: ['admin', 'superadmin'], render: pageOptionChain },
  '#/admin/strategy-today': { roles: ['admin'], render: pageStrategyToday },
  '#/admin/Coupon': { roles: ['admin'], render: pageCoupons },
  '#/admin/addCoupon': { roles: ['admin'], render: pageCouponAdd },
  '#/admin/ai-research': { roles: ['admin', 'superadmin'], render: pageAiResearch },
  '#/admin/broker-info': { roles: ['admin', 'superadmin'], render: pageAdminBrokers },
  '#/broker-guides': { roles: ['user', 'admin', 'subadmin', 'superadmin'], render: pageBrokerGuides },
  '#/admin/engine': { roles: ['admin', 'superadmin'], render: pageEngineWorker },
  '#/admin/admin-trades': { roles: ['admin', 'superadmin'], render: pageAdminTrades },
  '#/admin/analytics': { roles: ['admin', 'superadmin'], render: pageTradeAnalytics },
  '#/admin/reports': { roles: ['admin', 'superadmin'], render: pageReports },
  '#/admin/system': { roles: ['admin', 'superadmin'], render: pageSystem },
  '#/admin/branding': { roles: ['admin', 'superadmin'], render: pageBranding },
  '#/admin/qa': { roles: ['admin', 'superadmin'], render: pageQa },

  '#/subadmin/dashboard': { roles: ['subadmin'], render: pageSubadminDashboard },
  '#/subadmin/allclient': { roles: ['subadmin'], render: pageClients },
  '#/subadmin/clientip': { roles: ['subadmin'], render: pageClientIp },
  '#/subadmin/trade-history': { roles: ['subadmin'], render: pageTradeHistory },
  '#/subadmin/trade-response': { roles: ['subadmin'], render: pageTradeResponse },
  '#/subadmin/groups': { roles: ['subadmin'], render: pageStrategyBot },
  '#/subadmin/pannel': { roles: ['subadmin'], render: pagePanelTrack },
  '#/subadmin/AllPlan': { roles: ['subadmin'], render: pagePlans },
  '#/subadmin/tickets': { roles: ['subadmin'], render: pageTickets },
  '#/subadmin/release-updates': { roles: ['subadmin'], render: pageUpdates },
  '#/subadmin/market': { roles: ['subadmin'], render: pageLiveMarket },
  '#/subadmin/option-chain': { roles: ['subadmin'], render: pageOptionChain },
  '#/subadmin/qa': { roles: ['subadmin'], render: pageQa },

  '#/user/dashboard': { roles: ['user'], render: pageUserDashboard },
  '#/user/tradehistory': { roles: ['user'], render: pageTradeHistory },
  '#/user/traderesponse': { roles: ['user'], render: pageTradeResponse },
  '#/user/profitandloss': { roles: ['user'], render: pageNetPnl },
  '#/user/StrategyTag': { roles: ['user'], render: pageUserTags },
  '#/user/all/plan': { roles: ['user'], render: pagePlans },
  '#/user/pannel': { roles: ['user'], render: pagePanelTrack },
  '#/user/discription': { roles: ['user'], render: pageDescription },
  '#/user/tickets': { roles: ['user'], render: pageTickets },
  '#/user/release-updates': { roles: ['user'], render: pageUpdates },
  '#/user/subscribe': { roles: ['user'], render: pageSubscribe },
  '#/user/market': { roles: ['user'], render: pageLiveMarket },
  '#/user/backtest': { roles: ['user'], render: pageBacktest },
  '#/user/option-chain': { roles: ['user'], render: pageOptionChain },
  '#/user/positions': { roles: ['user'], render: pagePositions },
  '#/user/admin-trades': { roles: ['user'], render: pageUserAdminTrades },
  '#/user/qa': { roles: ['user'], render: pageQa },
  '#/user/profile': { roles: ['user', 'admin', 'subadmin', 'superadmin'], render: pageProfile },
  '#/user/edit-profile': { roles: ['user', 'admin', 'subadmin', 'superadmin'], render: pageEditProfile },
  '#/user/change-password': { roles: ['user', 'admin', 'subadmin', 'superadmin'], render: pageChangePassword },
  '#/forgot-password': { roles: ['user', 'admin', 'subadmin', 'superadmin'], render: pageForgotPassword },
  '#/user/service-report': { roles: ['user'], render: pageServiceReport },
  '#/user/script-logs': { roles: ['user'], render: pageScriptLogs },
  '#/user/transaction-requests': { roles: ['user'], render: pageTransactionRequests },
  '#/user/copy-trading': { roles: ['user'], render: pageCopyTrading },
  '#/user/master-account': { roles: ['user'], render: pageMasterAccount },
  '#/user/my-funds': { roles: ['user'], render: pageMyFunds },
};

async function route() {
  const hash = location.hash || '#/login';
  if (!state.token) {
    if (hash === '#/forgot-password') { if (typeof renderForgotPasswordPage === 'function') return renderForgotPasswordPage(); }
    if (hash !== '#/login') { location.hash = '#/login'; return; }
    return renderLogin();
  }
  if (hash === '#/login' || hash === '' || hash === '#/') {
    const target = homeFor((state.user || {}).role);
    location.hash = target; return;
  }
  const vd = await api('/verify_session');
  if (!vd || !(vd.Status || vd.status)) return;
  state.user = vd.user; localStorage.setItem('ap_user', JSON.stringify(vd.user));
  if (state.user.must_change_password) {
    if (hash !== '#/user/change-password') { location.hash = '#/user/change-password'; return; }
  }
  if (state.user.role === 'user' && state.user.subscription_required) {
    const subAllowed = ['#/user/subscribe', '#/user/tickets', '#/user/release-updates'];
    if (!subAllowed.includes(hash)) { location.hash = '#/user/subscribe'; return; }
  }
  const def = ROUTES[hash];
  if (!def) { location.hash = homeFor(state.user.role); return; }
  if (!def.roles.includes(state.user.role)) { location.hash = homeFor(state.user.role); return; }
  try {
    await def.render();
  } catch (e) {
    console.error(e);
    toast('Something went wrong: ' + (e && e.message ? e.message : e), 'error');
  }
}

// Dhan partner login returns to /?dhan_login=ok#/ (or ...=error&msg=...); show the result inside the
// app as a toast / dialog and clean the URL — normal users never see a technical callback page.
function consumeDhanLoginResult() {
  try {
    const sp = new URLSearchParams(location.search || '');
    const res = sp.get('dhan_login');
    if (!res) return;
    const msg = sp.get('msg') || '';
    try { history.replaceState(null, '', location.pathname + (location.hash || '#/')); } catch (e) { /* ignore */ }
    if (res === 'ok') {
      setTimeout(() => toast('Dhan login successful — Live Trading is ON.', 'success'), 500);
    } else {
      setTimeout(() => alertDialog('Dhan login', esc(msg || 'Dhan login could not be completed. Please try again from the panel.')), 500);
    }
  } catch (e) { /* ignore */ }
}
window.addEventListener('hashchange', route);
route();
consumeDhanLoginResult();
setTimeout(function () { try { initBranding(); } catch (e) { /* ignore */ } }, 0);


/* ========================================================================
   Dynamic widgets: Wallet / Data Start / Announcements / Signal create
   ======================================================================== */
async function openWallet() {
  const d = await api('/wallet'); if (!d || !d.Status) return;
  const rows = (d.transactions || []).map((t) => `<tr><td class="nowrap">${esc(shortDT(t.created_at))}</td><td>${esc(t.note)}</td>
    <td class="${Number(t.amount) >= 0 ? 'pnl-pos' : 'pnl-neg'}">${Number(t.amount) >= 0 ? '+' : ''}${fmtMoney(t.amount)}</td></tr>`).join('');
  openModal({
    title: '💳 Wallet',
    body: `<div class="card-soft mb-12 flex items-center justify-between" style="background:linear-gradient(135deg,#07111f,#0b4a63);border:none;color:#fff">
        <div><div style="font-size:10.5px;letter-spacing:1px;color:#7dd3fc;font-weight:700">AVAILABLE BALANCE</div>
        <div style="font-size:26px;font-weight:800;margin-top:3px">${fmtMoney(d.wallet)}</div></div>
        <div class="avatar" style="width:46px;height:46px;font-size:18px">₹</div></div>
      <div class="small muted mb-8">Recent wallet transactions</div>
      <div style="overflow:auto;max-height:240px"><table class="tbl" style="min-width:360px"><thead><tr><th>DATE</th><th>NOTE</th><th>AMOUNT</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="3"><div class="empty"><div class="t">No transactions yet</div></div></td></tr>'}</tbody></table></div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button>`,
  });
}
async function openDataStart() {
  const d = await api('/settings'); if (!d || !d.Status) return;
  const st = d.Data || {};
  const isAdmin = state.user.role === 'admin';
  const body = isAdmin
    ? `<form id="settings-form" class="form-grid">
        ${field('Data Start Time', `<input id="st-date" type="datetime-local" value="${esc(String(st.data_start_time || '').replace(' ', 'T').slice(0, 16))}">`)}
        ${field('Data Feed', sel('data_feed', ['Active', 'Paused', 'Maintenance'], st.data_feed || 'Active'))}
        ${field('Auto Login', sel('auto_login', ['Off', 'On'], st.auto_login || 'Off'))}
        ${field('IP Billing (₹ per IP)', inp('ip_price', st.ip_price || '199', 'number'))}
        ${field('Disclaimer / Description', txta('disclaimer', st.disclaimer || ''), 'span2')}
      </form>`
    : `<div class="card-soft mb-12"><div class="small muted">Data Feed</div><b style="font-size:16px">${esc(st.data_feed || 'Active')}</b></div>
       <table class="tbl"><tbody>
         <tr><td class="muted">Data Start Time</td><td><b>${esc(st.data_start_time || '—')}</b></td></tr>
         <tr><td class="muted">Auto Login</td><td><b>${esc(st.auto_login || 'Off')}</b></td></tr>
       </tbody></table>`;
  openModal({
    size: isAdmin ? 'modal-lg' : 'modal-sm', title: '🟢 Data Start',
    body,
    footer: isAdmin
      ? `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveSettings()">Save Settings</button>`
      : `<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button>`,
  });
}
async function saveSettings() {
  const d = await api('/settings', 'PUT', {
    data_start_time: ($('#st-date').value || '').replace('T', ' ') + ':00',
    data_feed: $('#f-data_feed').value, auto_login: $('#f-auto_login').value,
    ip_price: $('#f-ip_price').value, disclaimer: $('#f-disclaimer').value,
  });
  if (d && d.Status) { toast('Settings saved', 'success'); closeModal(); }
  else toast((d && d.message) || 'Failed', 'error');
}
async function openAnnouncements() {
  const d = await api('/updates'); if (!d) return;
  const rows = (d.Data || []).slice(0, 6).map((u) => `<div class="card-soft mb-8"><div class="flex items-center justify-between gap-8"><b>${esc(u.title)}</b><span class="badge badge-teal">${esc(u.version || '')}</span></div>
    <div class="small muted" style="margin-top:3px">${esc(shortDT(u.created_at))}</div><div class="small" style="margin-top:5px;color:#475569">${esc(u.description || '')}</div></div>`).join('');
  openModal({
    title: '🔔 Announcements & Updates',
    body: rows || '<div class="empty"><div class="t">No updates yet</div></div>',
    footer: `<button class="btn btn-teal btn-sm" onclick="closeModal(); location.hash='${go('updates')}'">View all updates</button>`,
  });
}
function openSignalModal() {
  openModal({
    size: 'modal-lg', title: '⚡ Add Signal',
    body: `<form id="signal-form" class="form-grid" onsubmit="return false">
      ${field('Symbol *', inp('tsymbol', '', 'text', 'placeholder="NIFTY"'))}
      ${field('Segment', sel('segment', ['NFO', 'Cash', 'BFO', 'MCX'], 'NFO'))}
      ${field('Strategy Tag', inp('strategy_tag', 'Breakout', 'text', 'placeholder="Breakout"'))}
      ${field('Type', sel('ttype', ['BUY', 'SELL'], 'BUY'))}
      ${field('Entry Time', `<input type="datetime-local" id="f-entry_time" name="entry_time" value="2026-12-17T10:30">`)}
      ${field('Status', sel('status', ['Not Executed', 'Close'], 'Not Executed'))}
      ${field('Entry Price', inp('entry_price', '25500', 'number'))}
      ${field('Stop Loss', inp('sl', '25470', 'number'))}
      ${field('Target', inp('target', '25550', 'number'))}
      ${field('Option Type', sel('optiontype', [['', '—'], ['CE', 'CE'], ['PE', 'PE']], ''))}
      ${field('Expiry Date', inp('expirydate', '2026-12-24', 'date'))}
      ${field('Data Source', sel('data_source', ['Option Chain', 'MT4'], 'Option Chain'))}
    </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveSignal()">Add Signal</button>`,
  });
}
async function saveSignal() {
  const f = readForm('#signal-form');
  const d = await api('/signals', 'POST', f);
  if (d && d.Status) { toast('Signal added', 'success'); closeModal(); await pageSignals(); }
  else toast((d && d.message) || 'Failed', 'error');
}

/* ========================================================================
   Quant engine: Backtest + Strategy Forge + Option Chain + User Add Script
   (appended module — all functions hoist to global scope in app.js)
   ======================================================================== */
const BT_TEMPLATES = [
  ['ShortStraddle', 20, 60], ['LongStraddle', 30, 120], ['ShortStrangle', 20, 60], ['LongStrangle', 30, 120],
  ['ShortIronCondor', 25, 50], ['LongIronCondor', 25, 50], ['ShortIronButterfly', 25, 50], ['LongIronButterfly', 25, 50],
  ['BullCallSpread', 25, 50], ['BullPutSpread', 25, 50], ['BearCallSpread', 25, 50], ['BearPutSpread', 25, 50],
  ['CalendarSpreadCall', 20, 50], ['CalendarSpreadPut', 20, 50], ['CallRatioSpread', 30, 80], ['PutRatioSpread', 30, 80],
  ['BullCallLadder', 25, 50], ['BearPutLadder', 25, 50],
];
const BT_SYMBOLS = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'SENSEX', 'RELIANCE', 'HDFCBANK', 'TCS', 'INFY', 'ICICIBANK', 'SBIN'];
const BT_DEFAULT_CONFIG = {
  strategy: 'ShortStraddle', symbol: 'NIFTY', from_date: '2026-07-01', to_date: '2026-12-01',
  entry_time: '09:20', exit_time: '15:15', sl_type: 'pct', target_type: 'pct', sl_val: 20, target_val: 60,
  sl_points: 30, target_points: 60, sl_pct: 20, target_pct: 60, lotsize: 65, lot: 1, capital: 100000,
  strike_type: 'Depth_of_Strike', depth_of_strike: 1, deep_strike: 2, expiry_type: 'weekly',
  time_origin: 'Weekly', target_type_mode: 'Premium Addition', trade_count: 1,
};

function btNormalizeConfig(cfg) {
  const c = { ...BT_DEFAULT_CONFIG, ...(cfg || {}) };
  const slType = c.sl_type === 'points' ? 'points' : 'pct';
  const tgType = c.target_type === 'points' ? 'points' : 'pct';
  return {
    ...c, sl_type: slType, target_type: tgType,
    sl_val: slType === 'points' ? Number(c.sl_points ?? 30) : Number(c.sl_pct ?? 20),
    target_val: tgType === 'points' ? Number(c.target_points ?? 60) : Number(c.target_pct ?? 60),
  };
}

async function pageBacktest() {
  if (!PAGE.bt) PAGE.bt = { tab: 'new', config: btNormalizeConfig({}), result: null, meta: null, jobs: [], saved: [], strategies: [], tradeFilter: 'ALL', tradeSearch: '' };
  if (!PAGE.bt.config) PAGE.bt.config = btNormalizeConfig({});
  if (!PAGE.bt.tab) PAGE.bt.tab = 'new';
  await loadBacktestLists();
  renderBacktestPage();
}

async function loadBacktestLists() {
  const [j, s, p] = await Promise.all([api('/backtest/jobs'), api('/backtest/saved'), api('/backtest/strategies')]);
  PAGE.bt.jobs = (j && j.Data) || [];
  PAGE.bt.saved = (s && s.Data) || [];
  PAGE.bt.strategies = (p && p.Data) || [];
}

function btSetTab(tab) { PAGE.bt.tab = tab; renderBacktestPage(); }

function renderBacktestPage() {
  const bt = PAGE.bt;
  const tabs = [['new', 'New Backtest', ''], ['jobs', 'Jobs', (bt.jobs || []).length], ['saved', 'Saved Results', (bt.saved || []).length], ['presets', 'Strategy Presets', (bt.strategies || []).length]];
  const tabsHtml = `<div class="pill-tabs">${tabs.map(([k, lab, cnt]) => `<button class="pill-tab ${bt.tab === k ? 'active' : ''}" onclick="btSetTab('${k}')">${lab}${cnt !== '' ? `<span class="cnt">${cnt}</span>` : ''}</button>`).join('')}</div>`;
  let body = '';
  if (bt.tab === 'new') body = btNewTabHtml();
  else if (bt.tab === 'jobs') body = btJobsTabHtml();
  else if (bt.tab === 'saved') body = btSavedTabHtml();
  else body = btPresetsTabHtml();
  const html = `
    ${pageHead('Backtest', 'Backtest', 'Options strategy backtesting engine — 18 templates, Strategy Forge, saved results &amp; equity reports',
      `<button class="btn btn-outline btn-sm" onclick="openForgeModal()">⚙ Strategy Forge</button><button class="btn btn-primary btn-sm" onclick="btSetTab('new')">▶ New Backtest</button>`)}
    ${tabsHtml}${body}`;
  renderShell(location.hash, html);
  if (PAGE.bt.tab === 'new' && PAGE.bt.result) btRenderTradeRows();
}

function btNewTabHtml() {
  const c = PAGE.bt.config;
  const tpl = BT_TEMPLATES.find((t) => t[0] === c.strategy) || BT_TEMPLATES[0];
  const tplOpts = BT_TEMPLATES.map((t) => [t[0], t[0].replace(/([A-Z])/g, ' $1').trim()]);
  const form = `<div class="card mb-16">
    <div class="card-title">Backtest Configuration <span class="sub" id="bt-template-hint">Template preset: SL ${tpl[1]}% / Target ${tpl[2]}%</span></div>
    <form id="bt-form" class="form-grid" onsubmit="return false">
      ${field('Strategy Template', sel('strategy', tplOpts, c.strategy, 'onchange="btTemplateChanged()"'))}
      ${field('Symbol', sel('symbol', BT_SYMBOLS, c.symbol))}
      ${field('From Date', `<input type="date" id="f-from_date" name="from_date" value="${esc(c.from_date)}">`)}
      ${field('To Date (max 6 months)', `<input type="date" id="f-to_date" name="to_date" value="${esc(c.to_date)}">`)}
      ${field('Entry Time', `<input type="time" id="f-entry_time" name="entry_time" value="${esc(String(c.entry_time).slice(0, 5))}">`)}
      ${field('Exit Time', `<input type="time" id="f-exit_time" name="exit_time" value="${esc(String(c.exit_time).slice(0, 5))}">`)}
      ${field('Stop Loss Type', sel('sl_type', [['points', 'Points'], ['pct', 'Percent of Premium']], c.sl_type))}
      ${field('Stop Loss Value', inp('sl_val', c.sl_val, 'number', 'step="any" min="0.1"'))}
      ${field('Target Type', sel('target_type', [['points', 'Points'], ['pct', 'Percent of Premium']], c.target_type))}
      ${field('Target Value', inp('target_val', c.target_val, 'number', 'step="any" min="0.1"'))}
      ${field('Lotsize', inp('lotsize', c.lotsize, 'number'))}
      ${field('Lots', inp('lot', c.lot, 'number'))}
      ${field('Capital (₹)', inp('capital', c.capital, 'number'))}
      ${field('Trade Count / Day', inp('trade_count', c.trade_count, 'number'))}
      ${field('Strike Type', sel('strike_type', ['Depth_of_Strike', 'Straddle_Width', 'Premium_Range', 'Per_ATM'], c.strike_type))}
      ${field('Depth of Strike', inp('depth_of_strike', c.depth_of_strike, 'number'))}
      ${field('Deep Strike', inp('deep_strike', c.deep_strike, 'number'))}
      ${field('Expiry Type', sel('expiry_type', ['weekly', 'monthly'], c.expiry_type))}
      ${field('Time Origin', sel('time_origin', ['Weekly', 'Monthly'], c.time_origin))}
      ${field('Target Mode', sel('target_type_mode', ['Premium Addition', 'Leg vice', 'Future'], c.target_type_mode))}
    </form>
    <div class="flex wrap gap-8 items-center" style="margin-top:14px">
      <button class="btn btn-primary" id="bt-run-btn" onclick="btRun()">▶ Run Backtest</button>
      <button class="btn btn-outline btn-sm" onclick="btResetConfig()">Reset Defaults</button>
      <button class="btn btn-outline btn-sm" onclick="openForgeModal()">⚙ Save Config as Preset</button>
      <span class="small muted">Deterministic options simulator · every run is stored in Jobs with full report.</span>
    </div>
  </div>`;
  return form + btReportHtml();
}

function btConfigFromForm() {
  const f = readForm('#bt-form');
  const prev = PAGE.bt.config || BT_DEFAULT_CONFIG;
  const slType = f.sl_type, tgType = f.target_type;
  const cfg = {
    ...prev,
    strategy: f.strategy, symbol: f.symbol, from_date: f.from_date, to_date: f.to_date,
    entry_time: f.entry_time, exit_time: f.exit_time,
    sl_type: slType, target_type: tgType,
    sl_val: Number(f.sl_val), target_val: Number(f.target_val),
    sl_points: slType === 'points' ? Number(f.sl_val) : Number(prev.sl_points ?? 30),
    sl_pct: slType === 'pct' ? Number(f.sl_val) : Number(prev.sl_pct ?? 20),
    target_points: tgType === 'points' ? Number(f.target_val) : Number(prev.target_points ?? 60),
    target_pct: tgType === 'pct' ? Number(f.target_val) : Number(prev.target_pct ?? 60),
    lotsize: Number(f.lotsize), lot: Number(f.lot), capital: Number(f.capital),
    strike_type: f.strike_type, depth_of_strike: Number(f.depth_of_strike), deep_strike: Number(f.deep_strike),
    expiry_type: f.expiry_type, time_origin: f.time_origin, target_type_mode: f.target_type_mode, trade_count: Number(f.trade_count),
  };
  PAGE.bt.config = cfg;
  return cfg;
}

function btConfigForPreset() {
  return $('#bt-form') ? btConfigFromForm() : { ...(PAGE.bt.config || BT_DEFAULT_CONFIG) };
}

function btTemplateChanged() {
  const name = $('#f-strategy') ? $('#f-strategy').value : '';
  const t = BT_TEMPLATES.find((x) => x[0] === name); if (!t) return;
  const slt = $('#f-sl_type'), tgt = $('#f-target_type'), slv = $('#f-sl_val'), tgtv = $('#f-target_val');
  if (slt) slt.value = 'pct'; if (tgt) tgt.value = 'pct';
  if (slv) slv.value = t[1]; if (tgtv) tgtv.value = t[2];
  const hint = $('#bt-template-hint'); if (hint) hint.textContent = `Template preset: SL ${t[1]}% / Target ${t[2]}%`;
  if ($('#bt-form')) btConfigFromForm();
}

function btResetConfig() {
  PAGE.bt.config = btNormalizeConfig({});
  PAGE.bt.result = null; PAGE.bt.meta = null; PAGE.bt.tradeFilter = 'ALL'; PAGE.bt.tradeSearch = '';
  renderBacktestPage();
  toast('Backtest configuration reset to defaults', 'success');
}

async function btRun() {
  const btn = $('#bt-run-btn');
  const cfg = btConfigFromForm();
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Running backtest…'; }
  const d = await api('/backtest/run', 'POST', cfg);
  if (d && d.Status) {
    PAGE.bt.result = d.result;
    PAGE.bt.meta = { id: d.backtest_id, saved_name: null, created_at: null };
    PAGE.bt.tradeFilter = 'ALL'; PAGE.bt.tradeSearch = '';
    const s = (d.result && d.result.summary) || {};
    toast(`Backtest completed — ${s.total_trades || 0} trades · Net ${fmtMoney(s.net_profit || 0)}`, 'success');
    await loadBacktestLists();
    renderBacktestPage();
  } else {
    if (btn) { btn.disabled = false; btn.textContent = '▶ Run Backtest'; }
    toast((d && d.message) || 'Backtest failed', 'error');
  }
}

function btSvgChart(points, color) {
  if (!points || !points.length) return '<div class="empty small">No data</div>';
  const W = 640, H = 210, P = 10;
  const vals = points.map((p) => Number(p.value) || 0);
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const span = (mx - mn) || 1;
  const n = points.length;
  const xy = vals.map((v, i) => {
    const x = P + (n === 1 ? 0 : (i / (n - 1)) * (W - P * 2));
    const y = P + (1 - (v - mn) / span) * (H - P * 2);
    return [x, y];
  });
  const line = xy.map((c) => `${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ');
  const area = `${P},${H - P} ${line} ${W - P},${H - P}`;
  const gid = 'btg' + Math.random().toString(36).slice(2, 8);
  const lastVal = vals[n - 1];
  const hi = Math.max(mn, mx), lo = Math.min(mn, mx);
  return `<div class="bt-chart-wrap"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="bt-svg">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity="0.28"/><stop offset="100%" stop-color="${color}" stop-opacity="0.02"/></linearGradient></defs>
    <polygon points="${area}" fill="url(#${gid})"/>
    <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>
  </svg><div class="bt-chart-axis"><span>${esc(String(points[0].time || '').slice(0, 10))}</span><span class="muted">Low ${fmtNum(lo)} · High ${fmtNum(hi)}</span><span>${esc(String(points[n - 1].time || '').slice(0, 10))}</span></div></div>`;
}

function btMonthlyBars(mv) {
  if (!mv || !mv.length) return '<span class="muted small">No monthly data</span>';
  const maxAbs = Math.max(1, ...mv.map((x) => Math.abs(Number(x.value) || 0)));
  return mv.map((x) => {
    const v = Number(x.value) || 0;
    return `<div class="bar-col"><div class="bar-val ${pnlCls(v)}" style="font-size:9.5px">${v >= 0 ? '+' : ''}${Math.round(v).toLocaleString('en-IN')}</div><div class="bar ${v >= 0 ? 'pos' : 'neg'}" style="height:${Math.max(4, Math.round(Math.abs(v) / maxAbs * 105))}px"></div><div class="bar-lbl">${esc(x.label)}</div></div>`;
  }).join('');
}

function btReportHtml() {
  const bt = PAGE.bt; const res = bt.result; if (!res) return '';
  const s = res.summary || {}; const c = { ...(bt.config || {}), ...(res.config || {}) }; const meta = bt.meta || {};
  const eq = res.equity_curve || []; const dd = res.drawdown_curve || [];
  const netCls = (s.net_profit || 0) >= 0 ? 'green' : 'red';
  const kpi = (cls, label, value, sub) => `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ''}</div></div>`;
  const metaBits = [c.strategy, c.symbol, `${c.from_date || ''} → ${c.to_date || ''}`, c.entry_time && c.exit_time ? `${String(c.entry_time).slice(0, 5)} – ${String(c.exit_time).slice(0, 5)}` : ''].filter(Boolean).map(esc).join(' · ');
  const saveBtn = meta.id && !meta.saved_name
    ? `<button class="btn btn-teal btn-sm" onclick="openBtSaveModal(${Number(meta.id)})">💾 Save Result</button>`
    : (meta.saved_name ? `<span class="badge badge-green">Saved: ${esc(meta.saved_name)}</span>` : '');
  return `<div class="card mb-16" id="bt-report">
    <div class="card-title"><span>📈 Backtest Report <span class="sub">${metaBits}</span></span>
      <span class="flex gap-8 wrap items-center">${saveBtn}
        <button class="btn btn-outline btn-sm" onclick="openBtPresetModal(btConfigForPreset())">⚙ Save to Strategy Forge</button>
        <button class="btn btn-outline btn-sm" onclick="btExportCsv()">⬇ CSV</button>
        <button class="btn btn-outline btn-sm" onclick="btExportFile('pdf')">📄 PDF</button>
        <button class="btn btn-outline btn-sm" onclick="btExportFile('xlsx')">📊 Excel</button>
        <button class="btn btn-outline btn-sm" onclick="btExportPng()">🖼 PNG</button>
      </span></div>
    ${res.data_source ? `<div class="ai-banner ${String(res.data_source).toLowerCase().startsWith('yahoo') ? 'ok' : 'warn'}" style="margin-bottom:12px">
      ${String(res.data_source).toLowerCase().startsWith('yahoo')
        ? `📊 <b>Real historical data</b> · ${esc(res.data_note || res.data_source)}${res.bars ? ` · <b>${res.bars}</b> sessions` : ''}`
        : `⚠ <b>${esc(res.data_source)}</b> — ${esc(res.data_note || 'deterministic simulator used')}`}
    </div>` : ''}
    <div class="kpi-grid">
      ${kpi(netCls, 'Net Profit', fmtMoney(s.net_profit || 0), `Capital ${fmtMoney(s.capital || c.capital || 0)}`)}
      ${kpi((s.roi_pct || 0) >= 0 ? 'green' : 'red', 'ROI', Number(s.roi_pct || 0).toFixed(2) + '%', `Benchmark ${Number(s.benchmark_roi_pct || 0).toFixed(2)}%`)}
      ${kpi('teal', 'Win Rate', Number(s.win_rate || 0).toFixed(1) + '%', `${s.total_trades || 0} trades`)}
      ${kpi('indigo', 'Max Drawdown', fmtMoney(-Math.abs(s.max_drawdown || 0)), `${Number(s.max_drawdown_pct || 0).toFixed(2)}% from peak`)}
      ${kpi('blue', 'Sharpe Ratio', Number(s.sharpe_ratio || 0).toFixed(2), 'Annualised')}
      ${kpi('amber', 'Calmar Ratio', Number(s.calmar_ratio || 0).toFixed(2), 'ROI / Max DD')}
      ${kpi('', 'Avg Profit / Trade', fmtMoney(s.avg_profit_per_trade || 0), 'Per closed trade')}
      ${kpi('', 'Volatility', Number(s.volatility || 0).toFixed(2) + '%', 'Annualised')}
    </div>
    <div class="grid-2 mb-16">
      <div class="card-soft"><div class="card-title" style="font-size:13px;margin-bottom:6px">Equity Curve</div>${btSvgChart(eq, '#0d9488')}</div>
      <div class="card-soft"><div class="card-title" style="font-size:13px;margin-bottom:6px">Drawdown</div>${btSvgChart(dd, '#e11d48')}</div>
    </div>
    <div class="card-soft mb-16"><div class="card-title" style="font-size:13px;margin-bottom:6px">Monthly P&amp;L</div>
      <div class="bar-chart">${btMonthlyBars(res.monthly_data || [])}</div></div>
    <div class="card-title" style="margin-top:4px"><span>Trade Log <span class="sub" id="bt-trade-cnt"></span></span>
      <span class="flex gap-8 wrap items-center">
        <input id="bt-search" placeholder="Search trades…" style="width:150px" oninput="PAGE.bt.tradeSearch=this.value; btRenderTradeRows()" value="${esc(bt.tradeSearch || '')}">
        <button class="pill-tab ${bt.tradeFilter === 'ALL' ? 'active' : ''}" id="bt-tf-ALL" onclick="btSetTradeFilter('ALL')">All</button>
        <button class="pill-tab ${bt.tradeFilter === 'WIN' ? 'active' : ''}" id="bt-tf-WIN" onclick="btSetTradeFilter('WIN')">WIN</button>
        <button class="pill-tab ${bt.tradeFilter === 'LOSS' ? 'active' : ''}" id="bt-tf-LOSS" onclick="btSetTradeFilter('LOSS')">LOSS</button>
      </span></div>
    <div style="overflow:auto;max-height:420px;border:1px solid var(--line);border-radius:10px">
      <table class="tbl" style="min-width:860px"><thead><tr><th>#</th><th>DATE</th><th>SYMBOL</th><th>DIR</th><th>UNDERLYING</th><th>ENTRY</th><th>EXIT</th><th>PNL</th><th>PNL %</th><th>REASON</th></tr></thead>
      <tbody id="bt-trade-body"></tbody></table></div>
  </div>`;
}

function btTradesFiltered() {
  const bt = PAGE.bt; const trades = (bt.result && bt.result.trades) || [];
  const f = bt.tradeFilter || 'ALL'; const q = (bt.tradeSearch || '').toLowerCase().trim();
  return trades.filter((t) => {
    if (f === 'WIN' && !(Number(t.pnl) > 0)) return false;
    if (f === 'LOSS' && !(Number(t.pnl) <= 0)) return false;
    if (q && !(`${t.date} ${t.symbol} ${t.direction} ${t.reason} ${t.pnl}`.toLowerCase().includes(q))) return false;
    return true;
  });
}
function btRenderTradeRows() {
  const tb = $('#bt-trade-body'); if (!tb) return;
  const all = (PAGE.bt.result && PAGE.bt.result.trades) || [];
  const list = btTradesFiltered();
  const cnt = $('#bt-trade-cnt'); if (cnt) cnt.textContent = `${list.length} of ${all.length} trades`;
  tb.innerHTML = list.map((t, i) => `<tr>
    <td>${i + 1}</td><td class="nowrap">${esc(t.date)}</td><td><b>${esc(t.symbol)}</b></td>
    <td><span class="badge ${t.direction === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(t.direction)}</span></td>
    <td class="num">${fmtNum(t.underlying_price)}</td><td class="num">${fmtNum(t.entry_price)}</td><td class="num">${fmtNum(t.exit_price)}</td>
    <td class="${pnlCls(t.pnl)}">${fmtMoney(t.pnl)}</td><td class="${pnlCls(t.pnl_pct)}">${Number(t.pnl_pct) >= 0 ? '+' : ''}${Number(t.pnl_pct).toFixed(2)}%</td>
    <td><span class="badge ${t.reason === 'TARGET' ? 'badge-green' : t.reason === 'STOPLOSS' ? 'badge-red' : 'badge-gray'}">${esc(t.reason)}</span></td></tr>`).join('')
    || `<tr><td colspan="10"><div class="empty"><div class="t">No trades match this filter</div></div></td></tr>`;
}
function btSetTradeFilter(f) {
  PAGE.bt.tradeFilter = f;
  ['ALL', 'WIN', 'LOSS'].forEach((k) => { const b = $('#bt-tf-' + k); if (b) b.classList.toggle('active', k === f); });
  btRenderTradeRows();
}

function btExportCsv() {
  const res = PAGE.bt.result; if (!res) return;
  const cfg = res.config || {};
  const qty = Number(cfg.lotsize || 0) * Number(cfg.lot || 1) * Number(cfg.trade_count || 1);
  const rows = [['Date', 'Symbol', 'Strategy', 'Direction', 'Underlying', 'Entry', 'Exit', 'Qty', 'PnL', 'PnL %', 'Duration', 'Reason']];
  (res.trades || []).forEach((t) => rows.push([t.date, t.symbol, t.strategy, t.direction, t.underlying_price, t.entry_price, t.exit_price, qty, t.pnl, t.pnl_pct, t.duration, t.reason]));
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `Backtest_${cfg.strategy || 'Strategy'}_${cfg.symbol || 'NIFTY'}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(a.href);
  toast('Backtest CSV exported', 'success');
}

function openBtSaveModal(id) {
  openModal({
    size: 'modal-sm', title: '💾 Save Backtest Result',
    body: `<form id="bt-save-form" onsubmit="return false">${field('Result Name *', inp('name', '', 'text', 'placeholder="e.g. NIFTY Short Straddle Q3"'))}</form>
      <div class="small muted" style="margin-top:8px">Saved results stay attached to this account under the Saved Results tab.</div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="btSaveResult(${Number(id)})">Save Result</button>`,
  });
}
async function btSaveResult(id) {
  const name = (($('#f-name') && $('#f-name').value) || '').trim();
  if (!name) return toast('Please enter a result name', 'error');
  const d = await api('/backtest/save', 'POST', { backtest_id: id, name });
  if (d && d.Status) {
    toast(d.message || 'Result saved', 'success');
    closeModal();
    if (PAGE.bt.meta && String(PAGE.bt.meta.id) === String(id)) PAGE.bt.meta.saved_name = name;
    await loadBacktestLists();
    renderBacktestPage();
  } else toast((d && d.message) || 'Failed to save', 'error');
}

function openBtPresetModal(cfg) {
  const c = btNormalizeConfig(cfg || btConfigForPreset());
  window.__btPresetCfg = c;
  const slLabel = c.sl_type === 'points' ? `${c.sl_points} pts` : `${c.sl_pct}%`;
  const tgLabel = c.target_type === 'points' ? `${c.target_points} pts` : `${c.target_pct}%`;
  openModal({
    size: 'modal-sm', title: '⚙ Save to Strategy Forge',
    body: `<form id="bt-preset-form" onsubmit="return false">${field('Strategy Preset Name *', inp('name', '', 'text', 'placeholder="e.g. NIFTY Weekly Straddle"'))}</form>
      <div class="card-soft" style="margin-top:10px;font-size:12px;line-height:1.7"><b>${esc(c.strategy)}</b> · ${esc(c.symbol)} · ${esc(c.from_date)} → ${esc(c.to_date)}<br>
      <span class="muted">Entry ${esc(String(c.entry_time).slice(0, 5))} – Exit ${esc(String(c.exit_time).slice(0, 5))} · SL ${esc(slLabel)} · Target ${esc(tgLabel)} · Capital ${fmtMoney(c.capital)}</span></div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="btSavePreset()">Save Preset</button>`,
  });
}
function openForgeModal() { openBtPresetModal(btConfigForPreset()); }
async function btSavePreset() {
  const name = (($('#f-name') && $('#f-name').value) || '').trim();
  if (!name) return toast('Please enter a preset name', 'error');
  const d = await api('/backtest/strategies', 'POST', { name, config: window.__btPresetCfg || btConfigForPreset() });
  if (d && d.Status) {
    toast(d.message || 'Strategy saved to Strategy Forge', 'success');
    closeModal();
    await loadBacktestLists();
    PAGE.bt.tab = 'presets';
    renderBacktestPage();
  } else toast((d && d.message) || 'Failed to save preset', 'error');
}

function btLoadConfig(cfg) {
  PAGE.bt.config = btNormalizeConfig(cfg || {});
  PAGE.bt.tab = 'new'; renderBacktestPage();
}
function btLoadPreset(id) {
  const st = (PAGE.bt.strategies || []).find((x) => x.id === id); if (!st) return;
  btLoadConfig(st.backtest_config || {});
  toast('Preset loaded into the backtest form', 'success');
}
async function btRunPreset(id) {
  const st = (PAGE.bt.strategies || []).find((x) => x.id === id); if (!st) return;
  PAGE.bt.config = btNormalizeConfig(st.backtest_config || {});
  PAGE.bt.tab = 'new'; renderBacktestPage();
  await btRun();
}
function btDeletePreset(id) {
  confirmDialog('Delete strategy preset?', 'This removes the saved Strategy Forge preset permanently.', async () => {
    const d = await api('/backtest/strategies/' + id, 'DELETE');
    if (d && d.Status) { toast(d.message || 'Preset deleted', 'success'); await loadBacktestLists(); renderBacktestPage(); }
    else toast((d && d.message) || 'Failed to delete', 'error');
  }, 'Delete Preset');
}

function btJobsTabHtml() {
  const jobs = PAGE.bt.jobs || [];
  const rows = jobs.map((j) => {
    const s = j.summary || {}; const c = j.config || {};
    return `<tr>
      <td>#${j.id}</td>
      <td><b>${esc(j.strategy_name)}</b><div class="small muted">${esc(c.from_date || '')} → ${esc(c.to_date || '')}</div></td>
      <td>${esc(j.symbol)}</td>
      <td class="nowrap">${esc(j.username)}<div class="small muted">${esc(shortDT(j.created_at))}</div></td>
      <td><span class="badge ${j.status === 'COMPLETED' ? 'badge-green' : j.status === 'FAILED' ? 'badge-red' : 'badge-amber'}">${esc(j.status)}</span></td>
      <td class="${pnlCls(s.net_profit || 0)}">${s.net_profit != null ? fmtMoney(s.net_profit) : '—'}<div class="small muted">${s.roi_pct != null ? Number(s.roi_pct).toFixed(2) + '% ROI' : ''}</div></td>
      <td>${j.saved_name ? `<span class="badge badge-teal">${esc(j.saved_name)}</span>` : '<span class="small muted">—</span>'}</td>
      <td class="nowrap"><button class="btn btn-teal btn-xs" onclick="viewBtJob(${j.id})">View Report</button> ${!j.saved_name ? `<button class="btn btn-outline btn-xs" onclick="openBtSaveModal(${j.id})">Save</button>` : ''}</td>
    </tr>`;
  }).join('');
  return `<div class="card"><div class="card-title">Backtest Jobs <span class="sub">${jobs.length} run${jobs.length === 1 ? '' : 's'}</span></div>
    ${jobs.length ? `<div style="overflow:auto"><table class="tbl" style="min-width:860px"><thead><tr><th>ID</th><th>STRATEGY / PERIOD</th><th>SYMBOL</th><th>RUN BY</th><th>STATUS</th><th>NET PNL</th><th>SAVED AS</th><th>ACTIONS</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<div class="empty"><div class="ico">📊</div><div class="t">No backtest runs yet</div><div class="s">Configure a template on the New Backtest tab and click Run Backtest.</div></div>`}</div>`;
}

function btSavedTabHtml() {
  const saved = PAGE.bt.saved || [];
  const rows = saved.map((r) => {
    const s = r.summary || {}; const c = r.config || {};
    return `<tr>
      <td>#${r.id}</td>
      <td><b>${esc(r.name)}</b></td>
      <td>${esc(r.strategy_name)}<div class="small muted">${esc(c.from_date || '')} → ${esc(c.to_date || '')}</div></td>
      <td>${esc(r.symbol)}</td>
      <td class="nowrap">${esc(shortDT(r.saved_at || r.created_at))}</td>
      <td class="${pnlCls(s.net_profit || 0)}">${s.net_profit != null ? fmtMoney(s.net_profit) : '—'}<div class="small muted">${s.roi_pct != null ? Number(s.roi_pct).toFixed(2) + '% ROI' : ''}</div></td>
      <td class="nowrap"><button class="btn btn-teal btn-xs" onclick="viewBtSaved(${r.id})">View Report</button> <button class="btn btn-outline btn-xs" onclick="btLoadSavedCfg(${r.id})">Load Config</button></td>
    </tr>`;
  }).join('');
  return `<div class="card"><div class="card-title">Saved Results <span class="sub">${saved.length} saved</span></div>
    ${saved.length ? `<div style="overflow:auto"><table class="tbl" style="min-width:820px"><thead><tr><th>ID</th><th>NAME</th><th>STRATEGY / PERIOD</th><th>SYMBOL</th><th>SAVED AT</th><th>NET PNL</th><th>ACTIONS</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<div class="empty"><div class="ico">💾</div><div class="t">No saved results yet</div><div class="s">Run a backtest, open its report and click Save Result.</div></div>`}</div>`;
}
function btLoadSavedCfg(id) {
  const r = (PAGE.bt.saved || []).find((x) => x.id === id); if (!r) return;
  btLoadConfig(r.config || {});
  toast('Saved configuration loaded into the backtest form', 'success');
}

function btPresetsTabHtml() {
  const list = PAGE.bt.strategies || [];
  const cards = list.map((st) => {
    const c = st.backtest_config || {};
    const rules = ((st.logical_json || {}).rules) || [];
    const slLabel = c.sl_type === 'points' ? `${c.sl_points} pts` : `${c.sl_pct}%`;
    const tgLabel = c.target_type === 'points' ? `${c.target_points} pts` : `${c.target_pct}%`;
    return `<div class="card">
      <div class="flex items-center justify-between gap-8"><b style="font-size:13.5px">${esc(st.name)}</b><span class="badge badge-indigo">Forge</span></div>
      <div class="small muted" style="margin-top:3px">@${esc(st.username)} · ${esc(shortDT(st.created_at))}</div>
      <div class="check-list" style="margin-top:10px">
        <span class="tag-chip">${esc(c.strategy || '—')}</span><span class="tag-chip gray">${esc(c.symbol || '—')}</span>
        <span class="tag-chip gray">${esc(c.from_date || '')} → ${esc(c.to_date || '')}</span>
        <span class="tag-chip gray">SL ${esc(slLabel)} / TGT ${esc(tgLabel)}</span>
        <span class="tag-chip gray">Capital ${fmtMoney(c.capital || 0)}</span>
      </div>
      ${rules.length ? `<div class="small muted" style="margin-top:9px;line-height:1.6">${rules.map(esc).join(' · ')}</div>` : ''}
      <div class="flex wrap gap-8" style="margin-top:12px">
        <button class="btn btn-primary btn-sm" onclick="btRunPreset(${st.id})">▶ Run</button>
        <button class="btn btn-outline btn-sm" onclick="btLoadPreset(${st.id})">Load Config</button>
        <button class="btn btn-danger-soft btn-sm" onclick="btDeletePreset(${st.id})">Delete</button>
      </div></div>`;
  }).join('');
  return `<div class="card mb-16" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
      <div><b style="font-size:13.5px">Strategy Forge Presets</b><div class="small muted" style="margin-top:2px">Saved backtest configurations — load, run instantly, or delete. Presets are scoped to your account.</div></div>
      <button class="btn btn-teal btn-sm" onclick="openForgeModal()">⚙ New Strategy Preset</button>
    </div>
    ${list.length ? `<div class="grid-3">${cards}</div>` : `<div class="card"><div class="empty"><div class="ico">⚙</div><div class="t">No strategy presets yet</div><div class="s">Click "New Strategy Preset" or "Save to Strategy Forge" from any backtest report.</div></div></div>`}`;
}

async function viewBtJob(id) {
  const d = await api('/backtest/results/' + id);
  if (!d || !d.Status) return toast((d && d.message) || 'Unable to load result', 'error');
  PAGE.bt.result = d.result || {};
  PAGE.bt.meta = { id: d.backtest_id || id, saved_name: d.saved_name || null, created_at: d.created_at || null };
  if (d.config) PAGE.bt.config = btNormalizeConfig(d.config);
  PAGE.bt.tradeFilter = 'ALL'; PAGE.bt.tradeSearch = '';
  PAGE.bt.tab = 'new';
  renderBacktestPage();
  const rep = $('#bt-report'); if (rep) rep.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function viewBtSaved(id) { return viewBtJob(id); }

/* ========================================================================
   Option Chain
   ======================================================================== */
const OC_SYMBOLS = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'SENSEX'];
function ocFmtOI(v) {
  v = Number(v || 0);
  if (v >= 10000000) return (v / 10000000).toFixed(2) + 'Cr';
  if (v >= 100000) return (v / 100000).toFixed(2) + 'L';
  if (v >= 1000) return (v / 1000).toFixed(1) + 'K';
  return String(v);
}
function ocFmtVol(v) {
  v = Number(v || 0);
  if (v >= 100000) return (v / 100000).toFixed(2) + 'L';
  if (v >= 1000) return (v / 1000).toFixed(1) + 'K';
  return String(v);
}
function ocRowsHtml(d) {
  if (!d || !d.strikes) return '';
  const fmtChg = (c) => `<span class="${Number(c) >= 0 ? 'pnl-pos' : 'pnl-neg'}">${Number(c) >= 0 ? '+' : ''}${Number(c).toFixed(2)}%</span>`;
  return d.strikes.map((s) => {
    const ce = s.ce || {}, pe = s.pe || {};
    return `<tr class="${s.atm ? 'oc-atm' : ''}">
      <td class="num">${ocFmtOI(ce.oi)}</td>
      <td class="num">${fmtChg(ce.chg_pct)}</td>
      <td class="num"><b>${fmtNum(ce.ltp)}</b></td>
      <td class="num">${ocFmtVol(ce.vol)}</td>
      <td class="oc-strike">${s.atm ? '<span class="badge badge-teal">ATM</span><br>' : ''}${Number(s.strike).toLocaleString('en-IN')}</td>
      <td class="num">${ocFmtVol(pe.vol)}</td>
      <td class="num"><b>${fmtNum(pe.ltp)}</b></td>
      <td class="num">${fmtChg(pe.chg_pct)}</td>
      <td class="num">${ocFmtOI(pe.oi)}</td>
    </tr>`;
  }).join('');
}
function ocPageHtml(d) {
  const sym = PAGE.oc.symbol;
  const symTabs = OC_SYMBOLS.map((s) => `<button class="pill-tab ${s === sym ? 'active' : ''}" onclick="ocSetSymbol('${s}')">${s}</button>`).join('');
  const expiries = (d.expiries || []).map((e) => `<span class="tag-chip">${esc(e)}</span>`).join('');
  return `${pageHead('Option Chain', 'Option Chain', 'NSE live spot & change - option chain with CE / PE premiums, open interest, volume and change', '<button class="btn btn-outline btn-sm" onclick="ocReload()">⟳ Refresh</button>')}
    <div class="card mb-16">
      <div class="flex wrap gap-8 items-center justify-between">
        <div class="pill-tabs" style="margin-bottom:0">${symTabs}</div>
        <span class="small muted">Auto-refresh every 15s</span>
      </div>
      <div class="oc-spot-card" style="margin-top:12px">
        <div><div class="sym">${esc(d.symbol)} · SPOT</div><div class="px" id="oc-spot">${fmtNum(d.spot)}</div><div id="oc-spot-chg" style="margin-top:4px">${ocSpotChgHtml(d)}</div><div id="oc-spot-src" style="margin-top:6px">${ocSpotSrcHtml(d)}</div></div>
        <div class="meta">
          <div>Expiries: ${expiries || '—'}</div>
          <div id="oc-updated">Updated just now</div>
        </div>
      </div>
    </div>
    <div class="table-wrap" style="box-shadow:var(--shadow)">
      <table class="tbl oc-tbl" style="min-width:860px">
        <thead><tr>
          <th class="oc-ce">CALL OI</th><th class="oc-ce">CALL CHG%</th><th class="oc-ce">CALL LTP</th><th class="oc-ce">CALL VOL</th>
          <th style="text-align:center">STRIKE</th>
          <th class="oc-pe">PUT VOL</th><th class="oc-pe">PUT LTP</th><th class="oc-pe">PUT CHG%</th><th class="oc-pe">PUT OI</th>
        </tr></thead>
        <tbody id="oc-body">${ocRowsHtml(d)}</tbody>
      </table>
    </div>`;
}
function ocPaint() {
  const d = PAGE.oc && PAGE.oc.data; if (!d) return;
  renderShell(location.hash, ocPageHtml(d));
}
function ocUpdateDom() {
  const d = PAGE.oc && PAGE.oc.data; if (!d) return;
  const spot = $('#oc-spot'); if (spot) spot.textContent = fmtNum(d.spot);
  const ochg = $('#oc-spot-chg'); if (ochg) ochg.innerHTML = ocSpotChgHtml(d);
  const osrc = $('#oc-spot-src'); if (osrc) osrc.innerHTML = ocSpotSrcHtml(d);
  const up = $('#oc-updated'); if (up) up.textContent = 'Updated ' + new Date().toLocaleTimeString('en-IN', { hour12: false });
  const body = $('#oc-body'); if (body) body.innerHTML = ocRowsHtml(d);
}
async function ocLoad(silent) {
  const d = await api('/optionchain?symbol=' + encodeURIComponent(PAGE.oc.symbol));
  if (!d || !d.Status) return;
  PAGE.oc.data = d;
  if (silent) { ocUpdateDom(); return; }
  ocPaint();
  const up = $('#oc-updated'); if (up) up.textContent = 'Updated ' + new Date().toLocaleTimeString('en-IN', { hour12: false });
}
async function ocReload() { await ocLoad(false); }
async function ocSetSymbol(sym) { PAGE.oc.symbol = sym; await ocLoad(false); }

/* ========================================================================
   User: Add Script (plan-category gated) + helpers
   ======================================================================== */
const USER_SCRIPT_FAMILIES = {
  'Scalping': SCALPING_STRATEGIES,
  'Option Strategy': OPTION_STRATEGIES,
  'Pattern': ['CandlestickPattern', 'ChartingPattern'],
  'Golden Strategy': ['Golden Crossover', 'EMA Crossover', 'SuperTrend', 'RSI Divergence'],
  'ChartingPlatform': ['Charting Signal', 'Option Chain Signal'],
};
function openUserAddScript() {
  const plan = (PAGE.ud && PAGE.ud.plan) || {};
  const allowed = (plan.categories || []).filter((c) => USER_SCRIPT_FAMILIES[c]);
  if (!allowed.length) return toast('Your current plan does not include strategy builder categories. Request a plan upgrade first.', 'error');
  const currentTab = PAGE.udTab && allowed.includes(PAGE.udTab) ? PAGE.udTab : allowed[0];
  const list = USER_SCRIPT_FAMILIES[currentTab] || [];
  openModal({
    size: 'modal-lg', title: `📌 Add Strategy Script <span class="badge badge-teal">${esc(plan.name || 'My Plan')}</span>`,
    body: `<form id="uas-form" class="form-grid" onsubmit="return false">
      ${field('Strategy Family', sel('main_strategy', allowed, currentTab, 'onchange="uasFamilyChange()"'))}
      ${field('Strategy', sel('strategy', list, list[0]))}
      ${field('Exchange', sel('exchange', ['NFO', 'NSE', 'BSE', 'BFO', 'MCX'], 'NFO'))}
      ${field('Symbol', sel('symbol', BT_SYMBOLS, 'NIFTY'))}
      ${field('Lot / Quantity', inp('lot', '1', 'number', 'min="1" max="100"'))}
      ${field('Target (Points)', inp('target', '20', 'number'))}
      ${field('Stop Loss (Points)', inp('sl', '10', 'number'))}
      ${field('Entry Time', `<input type="time" id="f-entry_time" name="entry_time" value="09:15">`)}
      ${field('Exit Time', `<input type="time" id="f-exit_time" name="exit_time" value="15:14">`)}
      ${field('Trade Execution', sel('trade_execution', ['Mock Trade', 'Live Trade'], 'Mock Trade'))}
      <div class="span2 small muted">The script is added to your account under the selected plan category and can be paused / continued anytime from My Strategies.</div>
    </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveUserScript()">Add Script</button>`,
  });
}
function uasFamilyChange() {
  const fam = $('#f-main_strategy').value;
  const list = USER_SCRIPT_FAMILIES[fam] || [];
  const st = $('#f-strategy'); if (st) st.innerHTML = list.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
}
async function saveUserScript() {
  const f = readForm('#uas-form');
  const lot = Number(f.lot || 0);
  if (!Number.isFinite(lot) || lot < 1) { toast('Lot must be at least 1', 'error'); return; }
  if (lot > 100) { toast('Maximum 100 Lots allowed', 'error'); return; }
  const config = {
    strategy: f.strategy, symbol: f.symbol, exchange: f.exchange, qty: lot, lot: lot,
    target: Number(f.target || 0), sl: Number(f.sl || 0), entry_time: f.entry_time + ':00', exit_time: f.exit_time + ':00',
    exit_day: 'Intraday', trade_execution: f.trade_execution, ts_type: 'Point', group: 'My Script', owner: state.user.username,
  };
  const d = await api('/Addscript', 'POST', {
    main_strategy: f.main_strategy, strategy: f.strategy, symbol: f.symbol, exchange: f.exchange,
    group_name: 'My Script', config,
  });
  if (d && d.Status) {
    toast(d.message || 'Script Added !', 'success');
    closeModal();
    PAGE.udTab = f.main_strategy;
    await pageUserDashboard();
  } else toast((d && d.message) || 'Failed to add script', 'error');
}

/* ========================================================================
   Live NSE Market — all indices dashboard (official NSE data via backend)
   2s polling, tick flash animations, IST clock, demo tick preview
   ======================================================================== */
const MKT_HERO_NAMES = ['NIFTY 50', 'NIFTY BANK', 'NIFTY FINANCIAL SERVICES', 'NIFTY MIDCAP SELECT', 'INDIA VIX'];
const MKT_HERO_SHORT = {
  'NIFTY 50': 'NIFTY 50', 'NIFTY BANK': 'BANK NIFTY', 'NIFTY FINANCIAL SERVICES': 'FIN NIFTY',
  'NIFTY MIDCAP SELECT': 'MIDCAP SELECT', 'INDIA VIX': 'INDIA VIX',
};
const MKT_CAT_LABELS = {
  'ALL': 'All Indices',
  'INDICES ELIGIBLE IN DERIVATIVES': 'Derivatives',
  'BROAD MARKET INDICES': 'Broad Market',
  'SECTORAL INDICES': 'Sectoral',
  'THEMATIC INDICES': 'Thematic',
  'STRATEGY INDICES': 'Strategy',
  'FIXED INCOME INDICES': 'Fixed Income',
  'SIMULATED': 'Simulated',
};
const MKT_POLL_MS = 2000;

function mktNum(v, d = 2) { return v == null ? '—' : fmtNum(v, d); }
function mktCatLabel(c) { return MKT_CAT_LABELS[c] || c || 'Other'; }

function mktIstNow() {
  const now = new Date();
  return new Date(now.getTime() + (now.getTimezoneOffset() + 330) * 60000);
}
function mktFmtTime(d) {
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}
function mktIsOpen() {
  const d = mktIstNow(); const day = d.getDay(); const mins = d.getHours() * 60 + d.getMinutes();
  return day >= 1 && day <= 5 && mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
}
function mktNewState() {
  return { data: null, prev: {}, flash: {}, tab: 'cards', cat: 'ALL', search: '', sortKey: null, sortDir: '', timer: null, clockTimer: null, sim: false, simPrices: null, lastTick: '', flashTimer: null };
}
function mktViewTabsHtml() {
  const m = PAGE.mkt || {};
  const total = ((m.data && m.data.indices) || []).length;
  const tab = m.tab === 'table' ? 'table' : 'cards';
  return `<div class="pill-tabs mkt-view-tabs" role="tablist" aria-label="Live Market view">
    <button class="pill-tab ${tab === 'cards' ? 'active' : ''}" role="tab" aria-selected="${tab === 'cards'}" onclick="mktSetTab('cards')">▦ Cards View<span class="cnt">${total}</span></button>
    <button class="pill-tab ${tab === 'table' ? 'active' : ''}" role="tab" aria-selected="${tab === 'table'}" onclick="mktSetTab('table')">☰ Table View<span class="cnt">${total}</span></button>
  </div>`;
}
function mktSetTab(tab) {
  const m = PAGE.mkt; if (!m) return;
  m.tab = tab === 'table' ? 'table' : 'cards';
  const c = $('#mkt-tab-cards'), t = $('#mkt-tab-table'), vt = $('#mkt-view-tabs');
  if (c) c.style.display = m.tab === 'cards' ? '' : 'none';
  if (t) t.style.display = m.tab === 'table' ? '' : 'none';
  if (vt) vt.innerHTML = mktViewTabsHtml();
  if (m.tab === 'table') mktRenderTable();
}
function mktStopTimers() {
  if (PAGE.mkt) {
    if (PAGE.mkt.timer) { clearInterval(PAGE.mkt.timer); PAGE.mkt.timer = null; }
    if (PAGE.mkt.clockTimer) { clearInterval(PAGE.mkt.clockTimer); PAGE.mkt.clockTimer = null; }
    if (PAGE.mkt.flashTimer) { clearTimeout(PAGE.mkt.flashTimer); PAGE.mkt.flashTimer = null; }
  }
}
function mktBadgeInfo(d) {
  const m = PAGE.mkt || {};
  if (m.sim) return { cls: 'badge-amber', html: '🎬 DEMO TICKS · NSE ANCHORED' };
  if (d && d.source === 'NSE' && d.live) return { cls: 'badge-green', html: '<span class="live-dot" style="margin-right:3px"></span>LIVE · NSE' + (d.fast_feed && d.fast_feed.active ? ' + FAST' : '') };
  if (d && d.source === 'NSE') return { cls: 'badge-amber', html: 'CACHED · NSE' };
  return { cls: 'badge-red', html: 'SIMULATED FALLBACK' };
}
function mktBadgeHtml(d) {
  const b = mktBadgeInfo(d);
  return `<span id="mkt-live-badge" class="badge ${b.cls}">${b.html}</span>`;
}
function mktModeBarHtml() {
  const m = PAGE.mkt || {};
  const sim = !!m.sim; const open = mktIsOpen();
  if (sim) {
    return `<div class="mkt-mode-bar sim">
      <span>🎬 <b>Demo tick preview is ON</b> — digits are nudged around real NSE prices every ${MKT_POLL_MS / 1000}s so you can see live changes. Turn off for pure NSE data.</span>
      <button class="btn btn-outline btn-sm" onclick="mktToggleSim()">■ Stop Demo Ticks</button></div>`;
  }
  if (!open) {
    return `<div class="mkt-mode-bar closed">
      <span>🔔 <b>NSE market is closed</b> (trading hours 09:15 – 15:30 IST, Mon–Fri) — closing prices stay frozen until the next session. Live digits flash automatically when the market opens.</span>
      <button class="btn btn-teal btn-sm" onclick="mktToggleSim()">▶ Preview live ticks (demo)</button></div>`;
  }
  return `<div class="mkt-mode-bar open">
    <span><span class="live-dot" style="margin-right:4px"></span><b>Market is open — live NSE feed ON</b> · NIFTY 50, BANK NIFTY, FIN NIFTY, INDIA VIX &amp; major indices refresh every ${MKT_POLL_MS / 1000}s straight from nseindia.com; changed digits flash <span class="pnl-pos">green</span> / <span class="pnl-neg">red</span>.</span>
    <button class="btn btn-outline btn-sm" onclick="mktToggleSim()">🎬 Preview demo ticks</button></div>`;
}

async function pageLiveMarket() {
  mktStopTimers();
  PAGE.mkt = mktNewState();
  await mktLoad(false);
  if (!PAGE.mkt) return;
  PAGE.mkt.timer = setInterval(() => {
    if (!location.hash.includes('/market') || !state.token || !document.getElementById('mkt-table-body')) { mktStopTimers(); return; }
    mktLoad(true);
  }, MKT_POLL_MS);
  PAGE.mkt.clockTimer = setInterval(mktClockTick, 1000);
}
function mktClockTick() {
  const el = document.getElementById('mkt-clock');
  if (el) el.textContent = mktFmtTime(mktIstNow()) + ' IST';
}
function mktViewIndices() {
  const m = PAGE.mkt || {}; const d = m.data || {};
  const base = d.indices || [];
  if (!m.sim) return base;
  const sp = m.simPrices || {};
  return base.map((x) => {
    if (x.price == null) return x;
    const p = sp[x.symbol] != null ? sp[x.symbol] : x.price;
    const prevClose = x.prev_close != null ? x.prev_close : (x.price - (x.change || 0));
    const chg = +(p - prevClose).toFixed(2);
    const pct = prevClose ? +(chg / prevClose * 100).toFixed(2) : 0;
    return { ...x, price: +p.toFixed(2), change: chg, change_pct: pct };
  });
}
function mktSimTick() {
  const m = PAGE.mkt; const base = (m.data && m.data.indices) || [];
  if (!m.simPrices) m.simPrices = {};
  base.forEach((x) => {
    if (x.price == null) return;
    const cur = m.simPrices[x.symbol] != null ? m.simPrices[x.symbol] : x.price;
    const isVix = x.symbol === 'INDIA VIX';
    const vol = isVix ? 0.0018 : (x.price >= 10000 ? 0.00028 : 0.00055);
    const shock = (Math.random() - 0.5) * 2 * vol;
    const pull = ((x.price - cur) / x.price) * 0.35;
    let next = cur * (1 + shock + pull);
    const diff = (next - x.price) / x.price;
    const cap = isVix ? 0.012 : 0.004;
    if (Math.abs(diff) > cap) next = x.price * (1 + Math.sign(diff) * cap);
    if (Math.abs(next - cur) < 1e-9) next = cur + (Math.random() < 0.5 ? -1 : 1) * (isVix ? 0.01 : 0.05);
    m.simPrices[x.symbol] = +next.toFixed(2);
  });
}
function mktApplySnapshot() {
  const m = PAGE.mkt; const before = m.prev || {};
  const view = mktViewIndices();
  const flash = {};
  view.forEach((x) => {
    const old = before[x.symbol];
    if (old != null && x.price != null && Math.abs(x.price - old) > 1e-9) flash[x.symbol] = x.price > old ? 'up' : 'down';
  });
  m.prev = {}; view.forEach((x) => { if (x.price != null) m.prev[x.symbol] = x.price; });
  m.flash = flash;
  if (Object.keys(flash).length) m.lastTick = mktFmtTime(mktIstNow());
  return flash;
}
async function mktLoad(silent) {
  const d = await api('/livemarket');
  if (!d || !d.Status) return;
  if (!PAGE.mkt) PAGE.mkt = mktNewState();
  const m = PAGE.mkt;
  m.data = d;
  if (m.sim) { mktSimTick(); } else { m.simPrices = null; }
  if (silent) { mktApplySnapshot(); mktUpdateDom(); return; }
  if (m.sim) { mktApplySnapshot(); }
  else {
    m.prev = {}; mktViewIndices().forEach((x) => { if (x.price != null) m.prev[x.symbol] = x.price; });
    m.flash = {};
  }
  mktPaint();
}
async function mktReload() {
  const m = PAGE.mkt;
  if (m && m.sim) { mktSimTick(); mktApplySnapshot(); mktUpdateDom(); toast('Demo tick generated', 'warn'); return; }
  await mktLoad(false);
  const d = PAGE.mkt && PAGE.mkt.data;
  toast(d && d.source === 'NSE' ? 'Live NSE data refreshed' : 'Refreshed (NSE feed unavailable)', d && d.source === 'NSE' ? 'success' : 'warn');
}
function mktToggleSim() {
  if (!PAGE.mkt) return;
  const m = PAGE.mkt;
  m.sim = !m.sim;
  if (m.sim) { m.simPrices = null; mktSimTick(); } else { m.simPrices = null; }
  mktApplySnapshot();
  mktUpdateDom();
  toast(m.sim ? 'Demo ticks ON — preview live digit changes around real NSE prices' : 'Demo ticks OFF — pure live NSE data', m.sim ? 'warn' : 'success');
}

function mktBreadthHtml() {
  const d = (PAGE.mkt && PAGE.mkt.data) || {};
  const ms = d.market_state || [];
  const adv = Number(d.advances || 0), dec = Number(d.declines || 0), unch = Number(d.unchanged || 0);
  const total = adv + dec + unch || 1;
  const msChips = ms.filter((m) => m && m.market).map((m) => {
    const open = String(m.marketStatus || '').toLowerCase() === 'open';
    return `<span class="badge ${open ? 'badge-green' : 'badge-gray'}">${esc(m.market)}: ${esc(m.marketStatus || '—')}</span>`;
  }).join(' ');
  const ff = d.fast_feed || {};
  const wsOn = typeof wsAlive === 'function' && wsAlive();
  const liveSrc = d.source === 'NSE' ? ('NSE (nseindia.com)' + (wsOn ? ' + WebSocket stream (1s)' : '')) : 'Simulated fallback (NSE unreachable)';
  const nowT = mktFmtTime(mktIstNow());
  return `<div class="card mb-16 mkt-breadth-card">
    <div class="flex wrap gap-12 items-center justify-between">
      <div>
        <div class="small muted" style="font-weight:800;letter-spacing:.6px;text-transform:uppercase">NSE Market Breadth</div>
        <div class="flex gap-16 wrap items-center" style="margin-top:6px">
          <div><span class="pnl-pos" style="font-size:21px;font-weight:800">${adv.toLocaleString('en-IN')}</span> <span class="small muted">Advances</span></div>
          <div><span class="pnl-neg" style="font-size:21px;font-weight:800">${dec.toLocaleString('en-IN')}</span> <span class="small muted">Declines</span></div>
          <div><span style="font-size:21px;font-weight:800">${unch.toLocaleString('en-IN')}</span> <span class="small muted">Unchanged</span></div>
        </div>
      </div>
      <div style="text-align:right">
        <div class="small muted">NSE Feed Time</div>
        <div style="font-weight:800;font-size:14px">${esc(d.timestamp || '—')}</div>
        <div class="small" style="margin-top:2px">IST Clock: <b id="mkt-clock" style="font-family:Consolas,monospace">${nowT} IST</b></div>
        <div class="small muted" id="mkt-updated">Last refresh ${nowT} · every ${MKT_POLL_MS / 1000}s</div>
        <div class="small muted">Source: ${esc(liveSrc)}</div>
      </div>
    </div>
    <div class="mkt-breadth-bar" style="margin-top:10px"><span class="adv" style="width:${(adv / total * 100).toFixed(1)}%"></span><span class="unch" style="width:${(unch / total * 100).toFixed(1)}%"></span><span class="dec" style="width:${(dec / total * 100).toFixed(1)}%"></span></div>
    ${msChips ? `<div class="flex wrap gap-8 items-center" style="margin-top:10px">${msChips}</div>` : ''}
    ${d.message ? `<div class="small" style="margin-top:8px;color:#b45309">⚠ ${esc(d.message)}</div>` : ''}
  </div>`;
}

function mktHeroesHtml() {
  const m = PAGE.mkt || {};
  const list = mktViewIndices();
  const byName = {};
  list.forEach((x) => { byName[x.symbol] = x; });
  const flash = m.flash || {};
  const ordered = [];
  const used = {};
  MKT_HERO_NAMES.forEach((n) => { if (byName[n]) { ordered.push(byName[n]); used[n] = true; } });
  list.forEach((x) => { if (!used[x.symbol]) ordered.push(x); });
  const cards = ordered.map((x) => {
    const up = Number(x.change_pct) >= 0;
    const cls = up ? 'up' : 'down';
    const fl = flash[x.symbol] || '';
    const nm = MKT_HERO_SHORT[x.symbol] || x.short || x.symbol;
    return `<div class="mkt-hero ${cls}" data-sym="${esc(x.symbol)}">
      <div class="flex items-center justify-between gap-8">
        <span class="nm">${esc(nm)}</span>
        <span class="badge ${up ? 'badge-green' : 'badge-red'}">${up ? '▲' : '▼'} ${Number(x.change_pct ?? 0).toFixed(2)}%</span>
      </div>
      <div class="px ${fl ? 'flash-' + fl : ''}">${fmtNum(x.price, 2)}${fl ? `<span class="tick-mark ${fl}">${fl === 'up' ? '↑' : '↓'}</span>` : ''}</div>
      <div class="chg ${up ? 'pnl-pos' : 'pnl-neg'} ${fl ? 'flash-' + fl : ''}">${x.change != null ? (Number(x.change) >= 0 ? '+' : '') + fmtNum(x.change, 2) : '—'} <span class="muted" style="font-weight:500">prev ${mktNum(x.prev_close)}</span></div>
      <div class="ohlc"><span><i>Open</i>${mktNum(x.open)}</span><span><i>High</i>${mktNum(x.high)}</span><span><i>Low</i>${mktNum(x.low)}</span></div>
    </div>`;
  }).join('');
  return cards ? `<div class="mkt-hero-grid mb-16">${cards}</div>` : '';
}

function mktCatTabsHtml() {
  const d = (PAGE.mkt && PAGE.mkt.data) || {};
  const counts = {};
  (d.indices || []).forEach((x) => { counts[x.category] = (counts[x.category] || 0) + 1; });
  const cats = ['ALL', ...Object.keys(counts)];
  const active = cats.includes(PAGE.mkt.cat) ? PAGE.mkt.cat : 'ALL';
  PAGE.mkt.cat = active;
  return cats.map((c) => `<button class="pill-tab ${active === c ? 'active' : ''}" onclick="mktSetCat('${esc(c)}')">${esc(mktCatLabel(c))}<span class="cnt">${c === 'ALL' ? (d.all_count || (d.indices || []).length) : counts[c]}</span></button>`).join('');
}
function mktSetCat(cat) {
  PAGE.mkt.cat = cat;
  const el = $('#mkt-cats'); if (el) el.innerHTML = mktCatTabsHtml();
  mktRenderTable();
}

const MKT_COLS = [
  { key: 'symbol', label: 'INDEX', cls: '' },
  { key: 'category', label: 'CATEGORY', cls: '' },
  { key: 'price', label: 'LAST', cls: 'num' },
  { key: 'change', label: 'CHANGE', cls: 'num' },
  { key: 'change_pct', label: 'CHG %', cls: 'num' },
  { key: 'open', label: 'OPEN', cls: 'num' },
  { key: 'high', label: 'HIGH', cls: 'num' },
  { key: 'low', label: 'LOW', cls: 'num' },
  { key: 'prev_close', label: 'PREV CLOSE', cls: 'num' },
  { key: 'per_change_30d', label: '30D %', cls: 'num' },
  { key: 'per_change_365d', label: '1Y %', cls: 'num' },
  { key: 'pe', label: 'P/E', cls: 'num' },
  { key: 'adv', label: 'ADV / DEC', cls: 'num' },
];
function mktSortIcon(key) {
  const m = PAGE.mkt || {};
  const active = m.sortKey === key ? (m.sortDir || '') : '';
  return `<svg class="mkt-sort-ic ${active}" width="11" height="13" viewBox="0 0 11 13" aria-hidden="true"><path class="up" d="M3.2 1.3v10.4M3.2 1.3L1.1 3.5M3.2 1.3l2.1 2.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path class="dn" d="M7.8 11.7V1.3M7.8 11.7L5.7 9.5M7.8 11.7l2.1-2.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
function mktHeadRowHtml() {
  const m = PAGE.mkt || {};
  const cols = MKT_COLS.map((c) => {
    const act = (m.sortKey === c.key && m.sortDir) ? ' active' : '';
    return `<th class="mkt-sortable ${c.cls}${act}" onclick="mktSort('${c.key}')" title="Sort by ${esc(c.label)} — ascending / descending"><span class="mkt-th-in">${esc(c.label)}${mktSortIcon(c.key)}</span></th>`;
  }).join('');
  return `<th>#</th>${cols}`;
}
function mktSort(key) {
  const m = PAGE.mkt; if (!m) return;
  if (m.sortKey !== key) { m.sortKey = key; m.sortDir = 'asc'; }
  else if (m.sortDir === 'asc') { m.sortDir = 'desc'; }
  else { m.sortKey = null; m.sortDir = ''; }
  const hr = $('#mkt-head-row'); if (hr) hr.innerHTML = mktHeadRowHtml();
  mktRenderTable();
}
function mktSortVal(x, key) {
  if (key === 'symbol') return String(x.symbol || '').toLowerCase();
  if (key === 'category') return mktCatLabel(x.category || '').toLowerCase();
  if (key === 'adv') {
    if (x.advances == null && x.declines == null) return null;
    return Number(x.advances || 0) - Number(x.declines || 0);
  }
  const v = x[key];
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return null;
  return Number(v);
}
function mktFiltered() {
  const m = PAGE.mkt || {};
  const list = mktViewIndices();
  const q = (m.search || '').toLowerCase().trim();
  let rows = list.filter((x) => (m.cat === 'ALL' || x.category === m.cat) && (!q || `${x.symbol} ${x.index_symbol || ''} ${x.category || ''}`.toLowerCase().includes(q)));
  if (m.sortKey && m.sortDir) {
    const key = m.sortKey; const dir = m.sortDir === 'desc' ? -1 : 1;
    rows = rows.slice().sort((a, b) => {
      const va = mktSortVal(a, key), vb = mktSortVal(b, key);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'string' || typeof vb === 'string') return String(va).localeCompare(String(vb)) * dir;
      return (va - vb) * dir;
    });
  }
  return rows;
}
function mktRowsHtml() {
  const rows = mktFiltered(); const flash = (PAGE.mkt && PAGE.mkt.flash) || {};
  if (!rows.length) return '<tr><td colspan="14"><div class="empty"><div class="t">No indices match this filter</div></div></td></tr>';
  return rows.map((x, i) => {
    const up = Number(x.change_pct) >= 0;
    const cls = up ? 'pnl-pos' : 'pnl-neg';
    const fl = flash[x.symbol] || '';
    const fcl = fl ? 'flash-' + fl : '';
    const mark = fl ? `<span class="tick-mark ${fl}">${fl === 'up' ? '↑' : '↓'}</span>` : '';
    const p30 = x.per_change_30d != null ? `<span class="${x.per_change_30d >= 0 ? 'pnl-pos' : 'pnl-neg'}">${x.per_change_30d >= 0 ? '+' : ''}${Number(x.per_change_30d).toFixed(2)}%</span>` : '<span class="muted">—</span>';
    const p1y = x.per_change_365d != null ? `<span class="${x.per_change_365d >= 0 ? 'pnl-pos' : 'pnl-neg'}">${x.per_change_365d >= 0 ? '+' : ''}${Number(x.per_change_365d).toFixed(2)}%</span>` : '<span class="muted">—</span>';
    const advDec = (x.advances != null && x.declines != null) ? `<span class="pnl-pos">${x.advances}</span> / <span class="pnl-neg">${x.declines}</span>` : '<span class="muted">—</span>';
    return `<tr data-sym="${esc(x.symbol)}">
      <td class="muted">${i + 1}</td>
      <td><b>${esc(x.symbol)}</b>${x.index_symbol && x.index_symbol !== x.symbol ? `<div class="small muted">${esc(x.index_symbol)}</div>` : ''}</td>
      <td><span class="tag-chip gray" style="font-size:10px">${esc(mktCatLabel(x.category))}</span></td>
      <td class="num"><b class="${fcl}">${mktNum(x.price)}</b>${mark}</td>
      <td class="num ${cls} ${fcl}">${x.change != null ? (Number(x.change) >= 0 ? '+' : '') + fmtNum(x.change, 2) : '—'}</td>
      <td class="num ${cls} ${fcl}">${x.change_pct != null ? (Number(x.change_pct) >= 0 ? '+' : '') + Number(x.change_pct).toFixed(2) + '%' : '—'}</td>
      <td class="num">${mktNum(x.open)}</td><td class="num">${mktNum(x.high)}</td><td class="num">${mktNum(x.low)}</td><td class="num">${mktNum(x.prev_close)}</td>
      <td class="num">${p30}</td><td class="num">${p1y}</td>
      <td class="num">${x.pe ? fmtNum(x.pe, 2) : '—'}</td>
      <td class="num">${advDec}</td>
    </tr>`;
  }).join('');
}
function mktRenderTable() {
  const tb = $('#mkt-table-body'); if (!tb) return;
  tb.innerHTML = mktRowsHtml();
  const cnt = $('#mkt-count');
  const d = (PAGE.mkt && PAGE.mkt.data) || {};
  if (cnt) {
    const total = (PAGE.mkt && PAGE.mkt.cat === 'ALL') ? (d.all_count || (d.indices || []).length) : (d.indices || []).filter((x) => x.category === PAGE.mkt.cat).length;
    const sc = PAGE.mkt && PAGE.mkt.sortKey ? (MKT_COLS.find((c) => c.key === PAGE.mkt.sortKey) || {}) : null;
    const sortTxt = sc ? ` · sorted by ${sc.label} ${PAGE.mkt.sortDir === 'desc' ? '↓ descending' : '↑ ascending'}` : '';
    cnt.textContent = `· showing ${mktFiltered().length} of ${total} ${total === 1 ? 'index' : 'indices'}${sortTxt}`;
  }
  const up = $('#mkt-updated');
  if (up) up.textContent = `Last refresh ${mktFmtTime(mktIstNow())} · every ${MKT_POLL_MS / 1000}s${PAGE.mkt && PAGE.mkt.lastTick ? ' · last tick ' + PAGE.mkt.lastTick : ''}`;
}
function mktPaint() {
  const m = PAGE.mkt; const d = m && m.data; if (!d) return;
  if (m.tab !== 'table') m.tab = 'cards';
  const html = `
    ${pageHead('Live Market', 'Live Market', 'Official NSE live market data — NIFTY 50 and all NSE indices with advances / declines', `${mktBadgeHtml(d)}<span id="mkt-ws-badge" class="badge badge-gray">WS connecting…</span><span class="badge badge-indigo" title="Official NSE quotes streamed over WebSocket every 1s">⚡ 1s WS STREAM</span><button class="btn btn-outline btn-sm" onclick="mktReload()">⟳ Refresh</button>`)}
    <div id="mkt-mode-bar">${mktModeBarHtml()}</div>
    <div id="mkt-breadth">${mktBreadthHtml()}</div>
    <div id="mkt-view-tabs">${mktViewTabsHtml()}</div>
    <div id="mkt-tab-cards" class="mkt-tab-panel" style="display:${m.tab === 'table' ? 'none' : ''}">
      <div id="mkt-heroes">${mktHeroesHtml()}</div>
    </div>
    <div id="mkt-tab-table" class="mkt-tab-panel" style="display:${m.tab === 'table' ? '' : 'none'}">
      <div class="card mb-16">
        <div class="flex wrap gap-12 items-center justify-between">
          <div class="pill-tabs" id="mkt-cats" style="margin-bottom:0">${mktCatTabsHtml()}</div>
          <div class="flex gap-8 items-center wrap">
            <input id="mkt-search" placeholder="Search index…" value="${esc(m.search || '')}" oninput="PAGE.mkt.search=this.value; mktRenderTable()" style="width:190px">
          </div>
        </div>
        <div class="small muted" style="margin-top:10px;display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <svg class="mkt-sort-ic" width="11" height="13" viewBox="0 0 11 13" aria-hidden="true"><path class="up" d="M3.2 1.3v10.4M3.2 1.3L1.1 3.5M3.2 1.3l2.1 2.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path class="dn" d="M7.8 11.7V1.3M7.8 11.7L5.7 9.5M7.8 11.7l2.1-2.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span>Click any column heading to sort — 1st click <b>ascending ↑</b>, 2nd click <b>descending ↓</b>, 3rd click resets. Sorting stays live while prices tick.</span>
        </div>
      </div>
      <div class="card" style="padding:0;overflow:hidden">
        <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)">
          <div><b style="font-size:12.5px">All NSE Indices</b> <span class="small muted" id="mkt-count"></span></div>
          <span class="small muted">Auto-refresh every ${MKT_POLL_MS / 1000}s · changed digits flash green/red · Source: official NSE feed (nseindia.com)</span>
        </div>
        <div style="overflow:auto;max-height:660px">
          <table class="tbl mkt-tbl"><thead><tr id="mkt-head-row">${mktHeadRowHtml()}</tr></thead><tbody id="mkt-table-body"></tbody></table>
        </div>
      </div>
    </div>`;
  renderShell(location.hash, html);
  mktRenderTable();
  wsUpdateBadges();
}
function mktUpdateDom() {
  const m = PAGE.mkt; const d = m && m.data; if (!d) return;
  const b = $('#mkt-breadth'); if (b) b.innerHTML = mktBreadthHtml();
  const bar = $('#mkt-mode-bar'); if (bar) bar.innerHTML = mktModeBarHtml();
  const vt = $('#mkt-view-tabs'); if (vt) vt.innerHTML = mktViewTabsHtml();
  const h = $('#mkt-heroes'); if (h) h.innerHTML = mktHeroesHtml();
  const badge = $('#mkt-live-badge');
  if (badge) { const bi = mktBadgeInfo(d); badge.className = 'badge ' + bi.cls; badge.innerHTML = bi.html; }
  mktRenderTable();
  wsUpdateBadges();
  if (m.flashTimer) clearTimeout(m.flashTimer);
  m.flashTimer = setTimeout(() => { if (PAGE.mkt) PAGE.mkt.flash = {}; }, 1100);
}

/* Option chain live-spot helpers */
function ocSpotChgHtml(d) {
  if (d.spot_change_pct == null) return '';
  const up = Number(d.spot_change_pct) >= 0;
  return `<span class="badge ${up ? 'badge-green' : 'badge-red'}">${up ? '▲' : '▼'} ${Number(d.spot_change_pct).toFixed(2)}%</span>`;
}
function ocSpotSrcHtml(d) {
  if (d.spot_source === 'NSE') {
    return `<span class="tag-chip" style="background:rgba(16,185,129,.18);color:#a7f3d0;border-color:rgba(16,185,129,.45)">NSE LIVE SPOT${d.live_timestamp ? ' · ' + esc(d.live_timestamp) : ''}</span>`;
  }
  return '<span class="tag-chip gray">Simulated spot</span>';
}

/* ========================================================================
   Admin: Strategy Today — all strategies for the day, entries/exits + dialog
   ======================================================================== */
const ST_REASON_BADGE = { TARGET: 'badge-green', STOPLOSS: 'badge-red', TIME_EXIT: 'badge-blue', OPEN: 'badge-amber' };

function stAttrArg(s) {
  return "'" + String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;').replace(/</g, '&lt;') + "'";
}

async function pageStrategyToday() {
  if (!PAGE.st) PAGE.st = { date: '', data: null, family: 'ALL', search: '' };
  await stLoad();
}
async function stLoad() {
  const q = PAGE.st.date ? ('?date=' + encodeURIComponent(PAGE.st.date)) : '';
  const d = await api('/strategy-today' + q);
  if (!d || !d.Status) { if (d && d.message) toast(d.message, 'error'); return; }
  PAGE.st.data = d;
  PAGE.st.date = d.date;
  stPaint();
}
async function stReloadList() {
  const q = '?date=' + encodeURIComponent(PAGE.st.date || '');
  const d = await api('/strategy-today' + q);
  if (d && d.Status) { PAGE.st.data = d; PAGE.st.date = d.date; stPaint(); }
}
async function stDateChange(v) {
  if (!PAGE.st) return;
  PAGE.st.date = v || '';
  PAGE.st.family = 'ALL';
  await stLoad();
  const d = PAGE.st && PAGE.st.data;
  if (d) toast('Loaded strategies for ' + d.date, 'success');
}

function stFamTabsHtml() {
  const list = (PAGE.st.data && PAGE.st.data.strategies) || [];
  const counts = {};
  list.forEach((x) => { counts[x.strategy_family] = (counts[x.strategy_family] || 0) + 1; });
  const fams = ['ALL', ...Object.keys(counts)];
  const active = fams.includes(PAGE.st.family) ? PAGE.st.family : 'ALL';
  PAGE.st.family = active;
  return fams.map((f) => `<button class="pill-tab ${active === f ? 'active' : ''}" onclick="stSetFamily(${stAttrArg(f)})">${f === 'ALL' ? 'All Strategies' : esc(f)}<span class="cnt">${f === 'ALL' ? list.length : counts[f]}</span></button>`).join('');
}
function stSetFamily(f) {
  PAGE.st.family = f;
  const el = $('#st-fams'); if (el) el.innerHTML = stFamTabsHtml();
  stRenderRows();
}
function stFilteredStrategies() {
  const m = PAGE.st || {}; const list = (m.data && m.data.strategies) || [];
  const q = (m.search || '').toLowerCase().trim();
  return list.filter((x) => (m.family === 'ALL' || x.strategy_family === m.family) && (!q || `${x.strategy_name} ${x.group_name} ${x.strategy_family} ${x.symbol}`.toLowerCase().includes(q)));
}
function stRenderRows() {
  const tb = $('#st-body'); if (!tb) return;
  const all = (PAGE.st.data && PAGE.st.data.strategies) || [];
  const rows = stFilteredStrategies();
  const cnt = $('#st-count'); if (cnt) cnt.textContent = `· showing ${rows.length} of ${all.length} strategies`;
  if (!rows.length) {
    tb.innerHTML = '<tr><td colspan="11"><div class="empty"><div class="ico">📭</div><div class="t">No strategies match this filter</div><div class="s">Try another family tab, clear the search, or test a strategy from another family.</div></div></td></tr>';
    return;
  }
  tb.innerHTML = rows.map((x, i) => {
    const hasTrades = x.total_trades > 0;
    const pCls = x.pnl > 0 ? 'pnl-pos' : (x.pnl < 0 ? 'pnl-neg' : '');
    const wCls = x.win_rate >= 60 ? 'pnl-pos' : (x.win_rate > 0 && x.win_rate < 40 ? 'pnl-neg' : '');
    const statusBadge = hasTrades
      ? (x.open > 0 ? `<span class="badge badge-amber">${x.open} Open</span> ` : '') + `<span class="badge badge-green">${x.closed} Closed</span>` + (x.test_trades ? ` <span class="badge badge-indigo">${x.test_trades} Test</span>` : '')
      : '<span class="badge badge-gray">No trades today</span>';
    const args = `${stAttrArg(x.strategy_name)}, ${stAttrArg(x.group_name)}`;
    return `<tr class="st-row" onclick="stOpenStrategy(${args})" title="Click to open all trades of ${esc(x.strategy_name)}">
      <td class="muted">${i + 1}</td>
      <td><b>${esc(x.strategy_name)}</b>${x.test_trades ? ` <span class="badge badge-indigo" style="font-size:9.5px">${x.test_trades} TEST</span>` : ''}<div class="small muted">${esc(x.symbol)}${x.configured ? ' · bot configured' : ''}</div></td>
      <td><span class="tag-chip">${esc(x.strategy_family)}</span><div class="small muted" style="margin-top:3px">${esc(x.group_name)}</div></td>
      <td class="num"><b>${x.total_trades}</b><div class="small muted">${hasTrades ? `${x.wins}W / ${x.losses}L` : '—'}</div></td>
      <td class="nowrap">${hasTrades ? `<b>${esc(x.first_entry || '—')}</b>` : '<span class="muted">—</span>'}</td>
      <td class="nowrap">${hasTrades ? `<b>${esc(x.last_exit || '—')}</b>` : '<span class="muted">—</span>'}</td>
      <td class="num">${x.qty ? fmtNum(x.qty, 0) : '—'}</td>
      <td class="num ${pCls}">${hasTrades ? fmtMoney(x.pnl) : '—'}</td>
      <td class="num"><span class="${wCls}">${hasTrades ? Number(x.win_rate || 0).toFixed(1) + '%' : '—'}</span></td>
      <td>${statusBadge}</td>
      <td class="nowrap"><button class="btn btn-teal btn-xs" onclick="event.stopPropagation(); stOpenStrategy(${args})" title="Open all trades">Trades</button> <button class="btn btn-outline btn-xs" onclick="event.stopPropagation(); stQuickTest(${args})">▶ Test</button></td>
    </tr>`;
  }).join('');
}
function stPaint() {
  const d = PAGE.st.data; if (!d) return;
  const s = d.summary || {};
  const dateLabel = d.date === (d.today || '') ? `${d.date} (Today)` : d.date;
  const actions = `<input type="date" id="st-date" value="${esc(d.date)}" onchange="stDateChange(this.value)" style="width:auto">
    <button class="btn btn-outline btn-sm" onclick="stLoad()">⟳ Refresh</button>`;
  const html = `
    ${pageHead('Strategy Today', 'Strategy Today', `All strategies for ${esc(dateLabel)} with entry &amp; exit — click any strategy to open its trades dialog`, actions)}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Strategies</div><div class="value">${s.total_strategies || 0}</div><div class="sub">${s.traded_strategies || 0} traded · ${(s.total_strategies || 0) - (s.traded_strategies || 0)} no trades</div></div>
      <div class="kpi teal"><div class="label">Trades Today</div><div class="value">${s.total_trades || 0}</div><div class="sub">${s.closed || 0} closed · ${s.open || 0} open${s.test_trades ? ` · ${s.test_trades} test` : ''}</div></div>
      <div class="kpi ${(s.total_pnl || 0) >= 0 ? 'green' : 'red'}"><div class="label">Total P&amp;L</div><div class="value">${fmtMoney(s.total_pnl || 0)}</div><div class="sub">Entries &amp; exits booked</div></div>
      <div class="kpi amber"><div class="label">Win Rate</div><div class="value">${Number(s.win_rate || 0).toFixed(1)}%</div><div class="sub">${s.wins || 0} wins · ${s.losses || 0} losses</div></div>
    </div>
    <div class="card mb-16">
      <div class="flex wrap gap-12 items-center justify-between">
        <div class="pill-tabs" id="st-fams" style="margin-bottom:0">${stFamTabsHtml()}</div>
        <div class="flex gap-8 items-center wrap">
          <input id="st-search" placeholder="Search strategy / bot…" value="${esc(PAGE.st.search || '')}" oninput="PAGE.st.search=this.value; stRenderRows()" style="width:210px">
        </div>
      </div>
      <div class="small muted" style="margin-top:10px">Click a strategy row (or <b>Trades</b>) to see every trade of that strategy for the day in a table — entry time &amp; price, exit time &amp; price, qty, P&amp;L, exit reason. Use <b>▶ Test</b> to generate test entry &amp; exit trades for any strategy.</div>
    </div>
    <div class="card" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)">
        <div><b style="font-size:12.5px">Strategies — Entry &amp; Exit</b> <span class="small muted" id="st-count"></span></div>
        <span class="small muted">Date: ${esc(d.date)} · All times IST</span>
      </div>
      <div style="overflow:auto">
        <table class="tbl st-tbl"><thead><tr>
          <th>#</th><th>STRATEGY</th><th>FAMILY / BOT</th><th class="num">TRADES</th><th>FIRST ENTRY</th><th>LAST EXIT</th>
          <th class="num">QTY</th><th class="num">P&amp;L</th><th class="num">WIN %</th><th>STATUS</th><th>ACTION</th>
        </tr></thead><tbody id="st-body"></tbody></table>
      </div>
    </div>`;
  renderShell(location.hash, html);
  stRenderRows();
}

async function stOpenStrategy(name, group) {
  if (!PAGE.st) PAGE.st = { date: '', data: null, family: 'ALL', search: '' };
  const g = group || '-';
  const date = PAGE.st.date || '';
  PAGE.st.dialog = { strategy_name: name, group_name: g, detail: null, loading: true, date };
  stPaintDialog();
  const q = `?date=${encodeURIComponent(date)}&strategy=${encodeURIComponent(name)}&group=${encodeURIComponent(group || '')}`;
  const d = await api('/strategy-today/trades' + q);
  if (!PAGE.st.dialog || PAGE.st.dialog.strategy_name !== name || PAGE.st.dialog.group_name !== g) return;
  PAGE.st.dialog.loading = false;
  PAGE.st.dialog.detail = (d && d.Status) ? d : null;
  if (!d || !d.Status) toast((d && d.message) || 'Failed to load trades', 'error');
  stPaintDialog();
}
async function stQuickTest(name, group) {
  const d = await api('/strategy-today/test', 'POST', { strategy_name: name, group_name: group || '', date: (PAGE.st && PAGE.st.date) || '' });
  if (d && d.Status) {
    toast(d.message || 'Test trades generated', 'success');
    await stReloadList();
    await stOpenStrategy(name, group);
  } else toast((d && d.message) || 'Test failed', 'error');
}
async function stDialogTest() {
  const dlg = PAGE.st && PAGE.st.dialog; if (!dlg) return;
  const d = await api('/strategy-today/test', 'POST', { strategy_name: dlg.strategy_name, group_name: dlg.group_name || '', date: dlg.date || '' });
  if (d && d.Status) {
    toast(d.message || 'Test trades generated', 'success');
    await stReloadList();
    await stOpenStrategy(dlg.strategy_name, dlg.group_name);
  } else toast((d && d.message) || 'Test failed', 'error');
}

function stPaintDialog() {
  const dlg = PAGE.st && PAGE.st.dialog; if (!dlg) return;
  const detail = dlg.detail;
  const botLabel = dlg.group_name && dlg.group_name !== '-' ? dlg.group_name : '—';
  const title = `📌 ${esc(dlg.strategy_name)} — Today's Trades <span class="badge badge-teal">${esc(dlg.date || '')}</span>`;
  let bodyHtml = '';
  if (dlg.loading) {
    bodyHtml = '<div class="empty"><div class="ico">⏳</div><div class="t">Loading trades…</div></div>';
  } else if (!detail) {
    bodyHtml = '<div class="empty"><div class="ico">⚠</div><div class="t">Unable to load trades</div></div>';
  } else {
    const s = detail.summary || {};
    const trades = detail.trades || [];
    const first = trades[0] || {};
    bodyHtml = `
      <div class="st-dialog-head">
        <div class="flex wrap gap-8 items-center">
          <span class="tag-chip">${esc(first.strategy_family || 'Strategy')}</span>
          <span class="tag-chip gray">Bot: ${esc(botLabel)}</span>
          <span class="tag-chip gray">Symbol: ${esc(first.symbol || '—')}</span>
          <span class="tag-chip gray">Date: ${esc(detail.date)}</span>
          ${s.test_trades ? `<span class="tag-chip" style="background:#e0e7ff;color:#4338ca;border-color:#c7d2fe">${s.test_trades} Test Trade${s.test_trades === 1 ? '' : 's'}</span>` : ''}
        </div>
      </div>
      <div class="st-stat-grid">
        <div class="stat-mini"><div class="l">Total Trades</div><div class="v">${s.total_trades || 0}</div></div>
        <div class="stat-mini"><div class="l">Closed / Open</div><div class="v">${s.closed || 0} / ${s.open || 0}</div></div>
        <div class="stat-mini"><div class="l">Net P&amp;L</div><div class="v ${(s.pnl || 0) > 0 ? 'pnl-pos' : ((s.pnl || 0) < 0 ? 'pnl-neg' : '')}">${fmtMoney(s.pnl || 0)}</div></div>
        <div class="stat-mini"><div class="l">Win Rate</div><div class="v">${Number(s.win_rate || 0).toFixed(1)}%</div></div>
        <div class="stat-mini"><div class="l">Best / Worst</div><div class="v" style="font-size:12.5px"><span class="pnl-pos">${fmtMoney(s.best || 0)}</span> / <span class="pnl-neg">${fmtMoney(s.worst || 0)}</span></div></div>
        <div class="stat-mini"><div class="l">First Entry / Last Exit</div><div class="v" style="font-size:13px">${esc(s.first_entry || '—')} / ${esc(s.last_exit || '—')}</div></div>
      </div>
      ${trades.length ? `<div style="overflow:auto;border:1px solid var(--line);border-radius:10px;max-height:430px">
        <table class="tbl st-detail-tbl"><thead><tr>
          <th>#</th><th>USER</th><th>SYMBOL</th><th>TYPE</th><th>ENTRY TIME</th><th class="num">ENTRY PRICE</th>
          <th>EXIT TIME</th><th class="num">EXIT PRICE</th><th class="num">QTY</th><th class="num">P&amp;L</th><th class="num">P&amp;L %</th>
          <th>EXIT REASON</th><th>MODE</th><th>STATUS</th>
        </tr></thead><tbody>${trades.map((t, i) => {
          const rc = ST_REASON_BADGE[t.exit_reason] || 'badge-gray';
          const pCls = t.pnl > 0 ? 'pnl-pos' : (t.pnl < 0 ? 'pnl-neg' : '');
          const dur = t.duration_min != null ? ` <span class="muted" style="font-weight:500">(${t.duration_min}m)</span>` : '';
          return `<tr>
            <td class="muted">${i + 1}</td>
            <td><b>@${esc(t.username || '—')}</b></td>
            <td><b>${esc(t.symbol)}</b><div class="small muted">${esc(t.exchange || '')}</div></td>
            <td><span class="badge ${t.trade_type === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(t.trade_type)}</span></td>
            <td class="nowrap"><b>${esc(t.entry_clock || '—')}</b>${t.entry_date ? `<div class="small muted">${esc(t.entry_date)}</div>` : ''}</td>
            <td class="num"><b>${fmtNum(t.entry_price, 2)}</b></td>
            <td class="nowrap">${t.exit_clock ? `<b>${esc(t.exit_clock)}</b>${dur}<div class="small muted">${esc(t.exit_date || '')}</div>` : '<span class="badge badge-amber">Open</span>'}</td>
            <td class="num">${t.exit_price != null ? '<b>' + fmtNum(t.exit_price, 2) + '</b>' : '—'}</td>
            <td class="num">${fmtNum(t.quantity, 0)}</td>
            <td class="num ${pCls}">${fmtMoney(t.pnl)}</td>
            <td class="num ${pCls}">${t.pnl_pct != null ? (t.pnl_pct >= 0 ? '+' : '') + Number(t.pnl_pct).toFixed(2) + '%' : '—'}</td>
            <td><span class="badge ${rc}">${esc(String(t.exit_reason || '—').replace('_', ' '))}</span></td>
            <td>${esc(t.execution_mode)}${t.is_test ? ' <span class="badge badge-indigo" style="margin-left:3px">TEST</span>' : ''}</td>
            <td><span class="badge ${t.status === 'Closed' ? 'badge-green' : 'badge-amber'}">${esc(t.status)}</span></td>
          </tr>`;
        }).join('')}</tbody></table></div>
        <div class="small muted" style="margin-top:8px">Showing all ${trades.length} trade${trades.length === 1 ? '' : 's'} for <b>${esc(dlg.strategy_name)}</b> on ${esc(detail.date)} (bot: ${esc(botLabel)}). Click “▶ Test This Strategy” to add test entry &amp; exit trades.</div>`
      : `<div class="empty"><div class="ico">📭</div><div class="t">No trades on ${esc(detail.date)} for this strategy</div><div class="s">Click “▶ Test This Strategy” to generate test entry &amp; exit trades for today.</div></div>`}`;
  }
  openModal({
    size: 'modal-xl', title,
    body: bodyHtml,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button>
      <button class="btn btn-outline btn-sm" onclick="stDialogExportCsv()">⬇ Export CSV</button>
      <button class="btn btn-teal btn-sm" onclick="stDialogTest()">▶ Test This Strategy</button>`,
  });
}

function stDialogExportCsv() {
  const dlg = PAGE.st && PAGE.st.dialog; const detail = dlg && dlg.detail;
  const trades = (detail && detail.trades) || [];
  if (!trades.length) return toast('No trades to export', 'warn');
  const head = ['#', 'Strategy', 'Family', 'Bot', 'User', 'Symbol', 'Exchange', 'Type', 'Entry Date', 'Entry Time', 'Entry Price', 'Exit Date', 'Exit Time', 'Exit Price', 'Qty', 'PnL', 'PnL %', 'Exit Reason', 'Mode', 'Test', 'Status'];
  const rows = [head, ...trades.map((t, i) => [i + 1, t.strategy_name, t.strategy_family, t.group_name, t.username, t.symbol, t.exchange, t.trade_type, t.entry_date, t.entry_clock, t.entry_price, t.exit_date, t.exit_clock, t.exit_price ?? '', t.quantity, t.pnl, t.pnl_pct ?? '', t.exit_reason, t.execution_mode, t.is_test ? 'YES' : 'NO', t.status])];
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `StrategyToday_${String(dlg.strategy_name).replace(/[^a-z0-9]+/gi, '_')}_${detail.date}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(a.href);
  toast('Trades CSV exported', 'success');
}

/* ========================================================================
   Admin: Coupons — Active / Expired tabs, search, Add Coupon page
   ======================================================================== */
async function pageCoupons() {
  if (!PAGE.cp) PAGE.cp = { tab: 'Active', q: '', data: [], counts: { Active: 0, Expired: 0 } };
  PAGE.cp.tab = PAGE.cp.tab || 'Active';
  const d = await api('/coupons?status=' + encodeURIComponent(PAGE.cp.tab) + '&q=' + encodeURIComponent(PAGE.cp.q || ''));
  PAGE.cp.data = (d && d.Data) || [];
  PAGE.cp.counts = (d && d.counts) || { Active: 0, Expired: 0 };
  cpPaint();
}
async function cpTab(t) {
  PAGE.cp.tab = t; PAGE.cp.q = '';
  await pageCoupons();
}
async function cpSearch(v) {
  PAGE.cp.q = v || '';
  const d = await api('/coupons?status=' + encodeURIComponent(PAGE.cp.tab) + '&q=' + encodeURIComponent(PAGE.cp.q));
  PAGE.cp.data = (d && d.Data) || [];
  PAGE.cp.counts = (d && d.counts) || PAGE.cp.counts;
  const el = $('#cp-list'); if (el) el.innerHTML = cpListHtml();
  cpUpdateCounts();
}
function cpUpdateCounts() {
  document.querySelectorAll('.cp-status').forEach((b) => {
    const t = b.getAttribute('data-tab');
    b.classList.toggle('active', t === PAGE.cp.tab);
    const cnt = b.querySelector('.cp-count'); if (cnt) cnt.textContent = (PAGE.cp.counts && PAGE.cp.counts[t]) || '';
  });
}
function cpStatusCard(key) {
  const active = PAGE.cp.tab === key;
  const cnt = (PAGE.cp.counts && PAGE.cp.counts[key]) || 0;
  return `<button class="cp-status ${active ? 'active' : ''}" data-tab="${key}" onclick="cpTab('${key}')">
    <span class="cp-ico">${key === 'Active' ? '✓' : '◷'}</span>
    <span><span class="cp-title">${key}</span><span class="cp-pill">${key}</span></span>
    <span class="cp-count">${cnt || ''}</span>
  </button>`;
}
function cpListHtml() {
  const c = PAGE.cp || {}; const list = c.data || [];
  if (!list.length) {
    return `<div class="card cp-empty"><div class="cp-empty-ico">🧾</div><div class="cp-empty-t">No Record Found</div>
      ${c.q ? '<div class="small muted" style="margin-top:4px">No coupon matches your search.</div>' : ''}</div>`;
  }
  return `<div class="grid-3">${list.map((x) => {
    const expired = x.status === 'Expired';
    return `<div class="card cp-card">
      <div class="flex items-center justify-between gap-8">
        <span class="cp-code">${esc(x.coupon_code)}</span>
        <span class="badge ${expired ? 'badge-red' : 'badge-green'}">${esc(x.status)}</span>
      </div>
      <div style="margin-top:8px">
        <div class="cp-row"><span>Plan</span><b>${esc(x.plan_name)}</b></div>
        <div class="cp-row"><span>Discount</span><b>${Number(x.discount)}%</b></div>
        <div class="cp-row"><span>User</span><b>${esc(x.user || 'All Users')}</b></div>
        <div class="cp-row" style="border-bottom:none"><span>Expiry</span><b>${esc(x.expiry || '—')}</b></div>
      </div>
      <div class="flex justify-between items-center" style="margin-top:8px">
        <span class="small muted">Created ${esc(shortDT(x.created_at))}</span>
        <button class="btn btn-danger-soft btn-xs" onclick="cpDelete(${x.id})">Delete</button>
      </div>
    </div>`;
  }).join('')}</div>`;
}
function cpPaint() {
  const c = PAGE.cp;
  const html = `
    ${pageHead('Coupons', 'Coupons', 'Coupon codes for plans and clients — Active and Expired')}
    <div class="cp-status-grid">${cpStatusCard('Active')}${cpStatusCard('Expired')}</div>
    <div class="cp-toolbar">
      <div class="cp-search"><span>🔍</span><input id="cp-q" placeholder="Search by Coupon Code or Plan..." value="${esc(c.q || '')}" oninput="cpSearch(this.value)"></div>
      <button class="btn btn-primary" onclick="location.hash='#/admin/addCoupon'">Add Coupon</button>
    </div>
    <div id="cp-list">${cpListHtml()}</div>`;
  renderShell('#/admin/Coupon', html);
}
function cpDelete(id) {
  confirmDialog('Delete coupon?', 'This removes the coupon code permanently.', async () => {
    const d = await api('/coupons/' + id, 'DELETE');
    if (d && d.Status) { toast(d.message || 'Coupon deleted', 'success'); await pageCoupons(); }
    else toast((d && d.message) || 'Failed to delete coupon', 'error');
  }, 'Delete Coupon');
}

async function pageCouponAdd() {
  const [p, cl] = await Promise.all([api('/plans'), api('/clients')]);
  const plans = (p && p.Data) || [];
  const clients = (cl && cl.Data) || [];
  const html = `
    ${pageHead('Add Coupon', 'Add Coupon', 'Create a discount coupon for a plan and an optional client')}
    <div class="card" style="max-width:1040px">
      <form id="cp-add-form" class="cp-add-grid" onsubmit="return false">
        <div class="field"><label>Plan Name</label>
          <select id="cp-plan" name="plan_id" required>
            <option value="">Select...</option>
            ${plans.map((pl) => `<option value="${pl.id}" data-name="${esc(pl.name)}">${esc(pl.name)} (${fmtMoney(pl.price)})</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Coupon Code</label>
          <input id="cp-code" name="coupon_code" placeholder="ENTER COUPON CODE" style="text-transform:uppercase" maxlength="24" required>
        </div>
        <div class="field"><label>Discount (%)</label>
          <input id="cp-disc" name="discount" type="number" min="1" max="100" step="1" placeholder="Enter discount percentage" required>
        </div>
        <div class="field"><label>User</label>
          <select id="cp-user" name="user">
            <option value="">Select... (All Users)</option>
            ${clients.map((u) => `<option value="${esc(u.username)}">${esc(u.name || u.username)} (@${esc(u.username)})</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Expiry Date</label>
          <input id="cp-expiry" name="expiry" type="date" required>
        </div>
        <div class="field" style="justify-content:flex-end"><label>&nbsp;</label>
          <div class="flex gap-8 wrap">
            <button type="button" class="btn btn-teal" onclick="cpSubmit()">Submit</button>
            <button type="button" class="btn btn-outline" onclick="location.hash='#/admin/Coupon'">Cancel</button>
          </div>
        </div>
      </form>
    </div>`;
  renderShell('#/admin/Coupon', html);
}
async function cpSubmit() {
  const planSel = $('#cp-plan');
  const planId = planSel ? planSel.value : '';
  const opt = planSel && planSel.selectedIndex >= 0 ? planSel.options[planSel.selectedIndex] : null;
  const planName = opt ? (opt.getAttribute('data-name') || opt.textContent.split(' (')[0]) : '';
  const code = (($('#cp-code') || {}).value || '').trim().toUpperCase();
  const discount = Number((($('#cp-disc') || {}).value) || 0);
  const user = (($('#cp-user') || {}).value) || '';
  const expiry = (($('#cp-expiry') || {}).value) || '';
  if (!planId) return toast('Please select a plan', 'error');
  if (!code) return toast('Please enter a coupon code', 'error');
  if (!(discount > 0 && discount <= 100)) return toast('Discount must be between 1 and 100', 'error');
  if (!expiry) return toast('Please select an expiry date', 'error');
  const d = await api('/coupons', 'POST', { plan_id: Number(planId), plan_name: planName, coupon_code: code, discount, user, expiry });
  if (d && d.Status) {
    toast(d.message || 'Coupon added successfully', 'success');
    PAGE.cp = { tab: 'Active', q: '', data: [], counts: { Active: 0, Expired: 0 } };
    if (location.hash === '#/admin/Coupon') await pageCoupons(); else location.hash = '#/admin/Coupon';
  } else toast((d && d.message) || 'Failed to add coupon', 'error');
}

/* ========================================================================
   Admin: AI Research (TradingAgents integration)
   ======================================================================== */
const AI_QUICK_SYMBOLS = [
  ['^NSEI', 'NIFTY 50'], ['^NSEBANK', 'BANK NIFTY'], ['^BSESN', 'SENSEX'],
  ['RELIANCE.NS', 'RELIANCE'], ['TCS.NS', 'TCS'], ['HDFCBANK.NS', 'HDFCBANK'], ['INFY.NS', 'INFY'],
  ['AAPL', 'AAPL'], ['MSFT', 'MSFT'], ['NVDA', 'NVDA'],
];

function aiNewState() {
  return { status: null, jobs: [], symbol: '^NSEI', skill: 'full-analysis', question: '', time_limit: '', timer: null, modalId: null, modalJob: null };
}
function aiStopTimers() {
  if (PAGE.ai && PAGE.ai.timer) { clearInterval(PAGE.ai.timer); PAGE.ai.timer = null; }
}

async function pageAiResearch() {
  aiStopTimers();
  PAGE.ai = aiNewState();
  await aiLoad(false);
  if (!PAGE.ai) return;
  PAGE.ai.timer = setInterval(() => {
    if (!location.hash.includes('/ai-research') || !state.token || !document.getElementById('ai-page')) { aiStopTimers(); return; }
    aiPollJobs();
  }, 4000);
}
async function aiLoad(silent) {
  const [st, jb] = await Promise.all([api('/ai-research/status'), api('/ai-research/jobs')]);
  if (!st || !st.Status) return;
  if (!PAGE.ai) PAGE.ai = aiNewState();
  PAGE.ai.status = st;
  PAGE.ai.jobs = (jb && jb.Data) || [];
  if (!PAGE.ai.time_limit) PAGE.ai.time_limit = st.time_limit || '5m';
  if (silent) { aiRenderJobs(); } else { aiPaint(); }
}
async function aiRefresh() {
  await aiLoad(false);
  if (PAGE.ai) toast('AI Research refreshed', 'success');
}
async function aiPollJobs() {
  const jb = await api('/ai-research/jobs');
  if (!jb || !jb.Status || !PAGE.ai) return;
  PAGE.ai.jobs = jb.Data || [];
  aiRenderJobs();
  const mid = PAGE.ai.modalId;
  if (mid) {
    if (!(PAGE.ai.jobs || []).some((j) => j.id === mid)) { PAGE.ai.modalId = null; PAGE.ai.modalJob = null; return; }
    const r = await api('/ai-research/results/' + mid);
    if (!PAGE.ai || PAGE.ai.modalId !== mid) return;
    if (r && r.Status && r.job) {
      const prevStatus = PAGE.ai.modalJob ? PAGE.ai.modalJob.status : null;
      PAGE.ai.modalJob = r.job;
      if (r.job.status === 'RUNNING' || prevStatus !== r.job.status) aiPaintResultModal();
    }
  }
}

function aiBannerHtml() {
  const st = PAGE.ai && PAGE.ai.status; if (!st) return '';
  const cli = st.cli || {};
  if (!cli.available) {
    return `<div class="ai-banner err">⚠ <b>TradingAgents CLI not found.</b> Expected a local build at <code>tools/tradingagents/dist/cli/main.js</code> — set <code>TRADINGAGENTS_CMD</code> if it is installed elsewhere.</div>`;
  }
  if (!st.configured) {
    return `<div class="ai-banner warn">⚙ <b>TradingAgents CLI ready${cli.version ? ' v' + esc(cli.version) : ''}</b> — no AI provider configured yet. Add your provider + API key in Settings to start running research. <button class="btn btn-teal btn-sm" style="margin-left:6px" onclick="openAiSettings()">⚙ Configure AI Provider</button></div>`;
  }
  return `<div class="ai-banner ok">● <b>TradingAgents ready</b> · CLI v${esc(cli.version || '1.0.3')} · Provider: <b>${esc(st.provider_label || st.provider)}</b> · Model: <b>${esc(st.model || 'provider default')}</b> — every run is saved below with its sourced answer.</div>`;
}
function aiProviderBoxHtml() {
  const st = PAGE.ai && PAGE.ai.status; if (!st) return '';
  if (!st.provider) return '<div class="ai-prov-readiness"><span class="badge badge-amber">Not configured</span> <a href="javascript:void(0)" onclick="openAiSettings()">Add provider &amp; key</a></div>';
  return `<div class="ai-prov-readiness"><span class="badge badge-green">${esc(st.provider_label || st.provider)}</span> <span class="small">${esc(st.model || 'provider default')}</span>${st.key_set ? ` <span class="small muted">key ${esc(st.key_masked)}</span>` : ''} <a href="javascript:void(0)" onclick="openAiSettings()">Change</a></div>`;
}
function aiBuildPreview() {
  const m = PAGE.ai || {}; const skills = (m.status && m.status.skills) || [];
  const sk = skills.find((s) => s.key === m.skill) || skills[0] || { hint: '{question}' };
  const sym = (m.symbol || '').trim() || 'the market'; const q = (m.question || '').trim();
  if (m.skill === 'custom') return q || '(type your question below)';
  let p = (sk.hint || '').replace('<symbol>', sym);
  if (q) p += ' ' + q;
  return p;
}
function aiPreviewText() {
  const p = aiBuildPreview();
  return 'Will ask: “' + (p.length > 160 ? p.slice(0, 157) + '…' : p) + '”';
}
function aiUpdatePreview() {
  const el = $('#ai-prompt-preview'); if (el) el.textContent = aiPreviewText();
  const q = $('#ai-question'); const lab = $('#ai-q-label');
  if (lab && PAGE.ai) lab.textContent = PAGE.ai.skill === 'custom' ? 'Research question (required for Custom question)' : 'Extra instructions / Custom question (optional for skills, required for Custom question)';
  if (q && PAGE.ai && PAGE.ai.skill === 'custom') q.placeholder = 'e.g. Compare NIFTY 50 and BANK NIFTY momentum over the last month and list the key risks';
  if (q && PAGE.ai && PAGE.ai.skill !== 'custom') q.placeholder = 'e.g. focus on the weekly timeframe and option data…';
}

function aiPaint() {
  const st = PAGE.ai && PAGE.ai.status; if (!st) return;
  const quick = AI_QUICK_SYMBOLS.map(([sym, label]) => `<button type="button" class="ai-sym-chip" onclick="aiPickSymbol('${sym}')">${esc(label)} <span class="muted">${esc(sym)}</span></button>`).join('');
  const html = `<div id="ai-page">
    ${pageHead('AI Research', 'AI Research', 'TradingAgents multi-agent research — Equity, Macro, Quant &amp; Risk agents with sourced answers', `<button class="btn btn-outline btn-sm" onclick="openAiSettings()">⚙ Settings</button><button class="btn btn-outline btn-sm" onclick="aiRefresh()">⟳ Refresh</button>`)}
    <div id="ai-status-banner">${aiBannerHtml()}</div>
    <div class="card mb-16">
      <div class="card-title">New Research Run <span class="sub">Runs TradingAgents CLI in the background · research only, not investment advice</span></div>
      <div class="ai-form-grid">
        <div class="field"><label>Symbol</label>
          <input id="ai-symbol" value="${esc(PAGE.ai.symbol || '')}" placeholder="e.g. ^NSEI, RELIANCE.NS, AAPL" oninput="PAGE.ai.symbol=this.value; aiUpdatePreview()">
          <div class="ai-sym-chips">${quick}</div>
        </div>
        <div class="field"><label>Research Skill</label>
          <select id="ai-skill" onchange="PAGE.ai.skill=this.value; aiUpdatePreview()">${(st.skills || []).map((s) => `<option value="${esc(s.key)}" ${PAGE.ai.skill === s.key ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select>
          <div class="hint">Each skill briefs the Quant / Equity / Macro / Risk agents with a proven research method.</div>
        </div>
        <div class="field"><label>Time Limit</label>
          <select id="ai-limit" onchange="PAGE.ai.time_limit=this.value">${['2m', '5m', '10m', '20m', '30m'].map((v) => `<option value="${v}" ${(PAGE.ai.time_limit || '5m') === v ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <div class="hint">Research stops at the limit and writes the answer from what it gathered.</div>
        </div>
        <div class="field"><label>Provider / Model</label>
          <div class="ai-provider-box" id="ai-provider-box">${aiProviderBoxHtml()}</div>
        </div>
      </div>
      <div class="field" style="margin-top:10px"><label id="ai-q-label">Extra instructions / Custom question (optional for skills, required for Custom question)</label>
        <textarea id="ai-question" rows="2" oninput="PAGE.ai.question=this.value; aiUpdatePreview()">${esc(PAGE.ai.question || '')}</textarea>
      </div>
      <div class="flex wrap gap-8 items-center" style="margin-top:12px">
        <button class="btn btn-teal" id="ai-run-btn" onclick="aiRun()">▶ Run TradingAgents Research</button>
        <span class="small muted" id="ai-prompt-preview">${esc(aiPreviewText())}</span>
      </div>
    </div>
    <div class="card" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)">
        <div><b style="font-size:12.5px">Research Jobs</b> <span class="small muted" id="ai-job-count"></span></div>
        <span class="small muted">Auto-refresh every 4s while on this page · click a job to open its report</span>
      </div>
      <div id="ai-jobs" style="overflow:auto"></div>
    </div></div>`;
  renderShell('#/admin/ai-research', html);
  aiRenderJobs();
  aiUpdatePreview();
}
function aiPickSymbol(sym) {
  if (!PAGE.ai) return;
  PAGE.ai.symbol = sym;
  const el = $('#ai-symbol'); if (el) el.value = sym;
  aiUpdatePreview();
}
function aiJobsHtml() {
  const jobs = (PAGE.ai && PAGE.ai.jobs) || [];
  if (!jobs.length) return `<div class="empty"><div class="ico">🤖</div><div class="t">No AI research runs yet</div><div class="s">Choose a symbol &amp; skill above and click “Run TradingAgents Research”.</div></div>`;
  const badge = (s) => s === 'COMPLETED' ? 'badge-green' : s === 'RUNNING' ? 'badge-blue' : s === 'CAPPED' ? 'badge-amber' : 'badge-red';
  const rows = jobs.map((j) => {
    const dur = j.duration_ms != null ? (j.duration_ms >= 60000 ? Math.floor(j.duration_ms / 60000) + 'm ' + Math.round((j.duration_ms % 60000) / 1000) + 's' : (j.duration_ms / 1000).toFixed(1) + 's') : '—';
    const spin = j.status === 'RUNNING' ? '<span class="ai-spin"></span>' : '';
    const q = j.question || '';
    return `<tr class="ai-job-row" onclick="aiOpenResult(${j.id})" title="Click to open the research report">
      <td>#${j.id}</td>
      <td><b>${esc(j.symbol || '—')}</b><div class="small muted">${esc(j.skill_label || j.skill)}</div></td>
      <td class="ai-q-cell">${esc(q.slice(0, 105))}${q.length > 105 ? '…' : ''}</td>
      <td><span class="badge ${badge(j.status)}">${spin}${esc(j.status)}</span></td>
      <td>${esc(j.model || '—')}<div class="small muted">${esc(j.sources_count || 0)} source${(j.sources_count || 0) === 1 ? '' : 's'}</div></td>
      <td class="nowrap">${esc(shortDT(j.created_at))}</td>
      <td class="num">${dur}</td>
      <td class="nowrap"><button class="btn btn-teal btn-xs" onclick="event.stopPropagation(); aiOpenResult(${j.id})">View Report</button> ${j.status !== 'RUNNING' ? `<button class="btn btn-danger-soft btn-xs" onclick="event.stopPropagation(); aiDeleteJob(${j.id})">Delete</button>` : ''}</td>
    </tr>`;
  }).join('');
  return `<table class="tbl ai-jobs-tbl"><thead><tr><th>#</th><th>SYMBOL / SKILL</th><th>QUESTION</th><th>STATUS</th><th>MODEL / SOURCES</th><th>STARTED</th><th class="num">DURATION</th><th>ACTION</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function aiRenderJobs() {
  const el = $('#ai-jobs'); if (el) el.innerHTML = aiJobsHtml();
  const jobs = (PAGE.ai && PAGE.ai.jobs) || [];
  const cnt = $('#ai-job-count');
  if (cnt) {
    const run = jobs.filter((j) => j.status === 'RUNNING').length;
    cnt.textContent = '· ' + jobs.length + ' job' + (jobs.length === 1 ? '' : 's') + (run ? ' · ' + run + ' running' : '');
  }
  const ban = $('#ai-status-banner'); if (ban) ban.innerHTML = aiBannerHtml();
  const pb = $('#ai-provider-box'); if (pb) pb.innerHTML = aiProviderBoxHtml();
}
async function aiDeleteJob(id) {
  confirmDialog('Delete research job?', 'This removes the saved AI report permanently.', async () => {
    const d = await api('/ai-research/jobs/' + id, 'DELETE');
    if (d && d.Status) {
      toast(d.message || 'Job deleted', 'success');
      if (PAGE.ai && PAGE.ai.modalId === id) { PAGE.ai.modalId = null; PAGE.ai.modalJob = null; closeModal(); }
      await aiLoad(true);
    } else toast((d && d.message) || 'Failed to delete job', 'error');
  }, 'Delete Job');
}

async function aiRun() {
  const m = PAGE.ai; if (!m) return;
  const st = m.status || {};
  if (!st.cli || !st.cli.available) { toast('TradingAgents CLI is not available on the server', 'error'); return; }
  if (!st.configured) { toast('Add your AI provider & API key in Settings first', 'warn'); openAiSettings(); return; }
  const symbol = (($('#ai-symbol') || {}).value || '').trim();
  const skill = ($('#ai-skill') || {}).value || 'full-analysis';
  const question = (($('#ai-question') || {}).value || '').trim();
  const limit = ($('#ai-limit') || {}).value || '5m';
  if (skill === 'custom' && !question) return toast('Please type your research question', 'error');
  if (skill !== 'custom' && !symbol) return toast('Please enter a symbol (e.g. ^NSEI, RELIANCE.NS, AAPL)', 'error');
  const btn = $('#ai-run-btn'); if (btn) { btn.disabled = true; btn.textContent = '⏳ Starting…'; }
  const d = await api('/ai-research/run', 'POST', { symbol, skill, question, time_limit: limit });
  if (btn) { btn.disabled = false; btn.textContent = '▶ Run TradingAgents Research'; }
  if (d && d.Status) {
    toast(d.message || 'TradingAgents research started', 'success');
    await aiLoad(true);
    if (d.id) aiOpenResult(d.id);
  } else {
    toast((d && d.message) || 'Failed to start research', 'error');
    if (/not configured|Settings/i.test((d && d.message) || '')) openAiSettings();
  }
}

/* ---- result modal ---- */
async function aiOpenResult(id) {
  if (!PAGE.ai) return;
  PAGE.ai.modalId = id;
  PAGE.ai.modalJob = (PAGE.ai.jobs || []).find((j) => j.id === id) || null;
  openModal({
    size: 'modal-xl', title: `🤖 AI Research #${id}`,
    body: '<div class="empty"><div class="ico">⏳</div><div class="t">Loading research report…</div></div>',
    footer: '<button class="btn btn-outline btn-sm" onclick="aiCloseModal()">Close</button>',
  });
  const r = await api('/ai-research/results/' + id);
  if (!PAGE.ai || PAGE.ai.modalId !== id) return;
  if (r && r.Status && r.job) PAGE.ai.modalJob = r.job;
  aiPaintResultModal();
}
function aiCloseModal() {
  if (PAGE.ai) { PAGE.ai.modalId = null; PAGE.ai.modalJob = null; }
  closeModal();
}
function aiPaintResultModal() {
  const job = PAGE.ai && PAGE.ai.modalJob; if (!job) return;
  const dur = (ms) => ms == null ? '—' : (ms >= 60000 ? Math.floor(ms / 60000) + 'm ' + Math.round((ms % 60000) / 1000) + 's' : (ms / 1000).toFixed(1) + 's');
  const badgeCls = job.status === 'COMPLETED' ? 'badge-green' : job.status === 'RUNNING' ? 'badge-blue' : job.status === 'CAPPED' ? 'badge-amber' : 'badge-red';
  const chips = `<div class="flex wrap gap-8 items-center">
      <span class="badge ${badgeCls}">${job.status === 'RUNNING' ? '<span class="ai-spin"></span>' : ''}${esc(job.status)}</span>
      <span class="tag-chip">${esc(job.skill_label || job.skill)}</span>
      <span class="tag-chip gray">Symbol: ${esc(job.symbol || '—')}</span>
      <span class="tag-chip gray">${esc(job.provider || 'provider')} · ${esc(job.model || 'default')}</span>
      ${job.duration_ms != null ? `<span class="tag-chip gray">⏱ ${dur(job.duration_ms)}</span>` : ''}
      ${(job.input_tokens || job.output_tokens) ? `<span class="tag-chip gray">${Number(job.input_tokens || 0).toLocaleString('en-IN')} in / ${Number(job.output_tokens || 0).toLocaleString('en-IN')} out tokens</span>` : ''}
    </div>`;
  let body = `<div class="ai-result-head">${chips}</div>
    <div class="ai-question-box"><span class="small muted" style="font-weight:700;text-transform:uppercase;letter-spacing:.5px">Question asked</span><div style="font-size:12.8px;margin-top:3px">${esc(job.question || '—')}</div></div>`;
  if (job.status === 'RUNNING') {
    body += `<div class="empty"><div class="ai-spin big"></div><div class="t" style="margin-top:10px">TradingAgents is researching…</div><div class="s">Agents are gathering data and writing a sourced report. This can take 1–20 minutes — this dialog updates automatically.</div></div>`;
  } else if (job.status === 'FAILED' && !job.answer) {
    body += `<div class="ai-banner err" style="margin-top:12px">⚠ <b>Research failed${job.exit_code != null ? ' (exit code ' + esc(String(job.exit_code)) + ')' : ''}</b><div style="margin-top:6px;white-space:pre-wrap">${esc(job.error || 'Unknown error')}</div></div>
      <div class="small muted" style="margin-top:10px">Check your provider API key &amp; model in <a href="javascript:void(0)" onclick="aiCloseModal(); openAiSettings()">AI Settings</a>, then run again.</div>`;
  } else {
    if (job.agents && job.agents.length) body += `<div class="small muted" style="margin:10px 0 4px"><b>Agents involved:</b> ${job.agents.map(esc).join(' · ')}${job.events_count ? ` · ${job.events_count} events` : ''}</div>`;
    if (job.status === 'CAPPED') body += '<div class="ai-banner warn" style="margin-top:10px">⏱ The time / step limit was reached — this answer is written from what the agents gathered so far.</div>';
    if (job.error) body += `<div class="ai-banner warn" style="margin-top:10px">⚠ ${esc(job.error)}</div>`;
    body += `<div class="ai-answer md-body">${aiMdToHtml(job.answer || '_No answer text was returned._')}</div>`;
    if (job.sources && job.sources.length) {
      const items = job.sources.map((s) => {
        const txt = s.tool === 'run_agent'
          ? ((s.source || 'Agent') + ' report')
          : ((s.tool || 'source') + (s.label ? ' — ' + s.label : '') + ' (' + [s.source, s.asOf ? 'as of ' + s.asOf : ''].filter(Boolean).join(', ') + ')');
        return `<li value="${Number(s.n) || ''}">${esc(txt)}</li>`;
      }).join('');
      body += `<div class="ai-sources"><div class="ai-sources-title">Sources (${job.sources.length})</div><ol>${items}</ol></div>`;
    }
    body += '<div class="small muted" style="margin-top:12px">Research generated by TradingAgents (AI) — for information only, not investment advice. Figures are cited from the sources listed.</div>';
  }
  const footer = `<button class="btn btn-outline btn-sm" onclick="aiCloseModal()">Close</button>
    ${job.status !== 'RUNNING' ? `<button class="btn btn-danger-soft btn-sm" onclick="aiDeleteJob(${job.id})">🗑 Delete</button>` : ''}
    ${job.answer && (job.status === 'COMPLETED' || job.status === 'CAPPED') ? `<button class="btn btn-outline btn-sm" onclick="aiExportFile('pdf')">📄 PDF</button><button class="btn btn-outline btn-sm" onclick="aiExportFile('xlsx')">📊 Excel</button><button class="btn btn-outline btn-sm" onclick="aiExportPng()">🖼 PNG</button><button class="btn btn-teal btn-sm" onclick="openAiSignalModal()">⚡ Send as Signal</button>` : ''}`;
  openModal({ size: 'modal-xl', title: `🤖 AI Research #${job.id} — ${esc(job.symbol || '')}`, body, footer });
}

/* ---- markdown renderer ---- */
function aiInlineMd(s) {
  let h = esc(s);
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return h;
}
function aiMdToHtml(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out = []; let i = 0; let listType = null;
  const closeList = () => { if (listType) { out.push(listType === 'ol' ? '</ol>' : '</ul>'); listType = null; } };
  const isTableSep = (ln) => /^\s*\|?[\s:\-|]+\|[\s:\-|]*$/.test(ln) && ln.includes('-');
  const isTableStart = (idx) => idx + 1 < lines.length && lines[idx].includes('|') && isTableSep(lines[idx + 1]);
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line.trim())) {
      closeList(); const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) { buf.push(lines[i]); i++; }
      i++; out.push('<pre class="ai-code"><code>' + esc(buf.join('\n')) + '</code></pre>'); continue;
    }
    if (isTableStart(i)) {
      closeList();
      const splitRow = (r) => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const head = splitRow(line); i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(splitRow(lines[i])); i++; }
      out.push('<div class="ai-table-wrap"><table class="tbl ai-md-tbl"><thead><tr>' + head.map((c) => '<th>' + aiInlineMd(c) + '</th>').join('') + '</tr></thead><tbody>' + rows.map((r) => '<tr>' + r.map((c) => '<td>' + aiInlineMd(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>');
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { closeList(); const lvl = Math.min(h[1].length + 2, 5); out.push('<h' + lvl + ' class="ai-md-h">' + aiInlineMd(h[2]) + '</h' + lvl + '>'); i++; continue; }
    if (/^\s*([-*•])\s+/.test(line)) {
      if (listType !== 'ul') { closeList(); out.push('<ul class="ai-md-list">'); listType = 'ul'; }
      out.push('<li>' + aiInlineMd(line.replace(/^\s*[-*•]\s+/, '')) + '</li>'); i++; continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      if (listType !== 'ol') { closeList(); out.push('<ol class="ai-md-list">'); listType = 'ol'; }
      out.push('<li>' + aiInlineMd(line.replace(/^\s*\d+[.)]\s+/, '')) + '</li>'); i++; continue;
    }
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) { closeList(); out.push('<hr class="ai-md-hr">'); i++; continue; }
    if (!line.trim()) { closeList(); i++; continue; }
    closeList();
    const para = [line]; i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s|^\s*([-*•]|\d+[.)])\s+|^```/.test(lines[i]) && !isTableStart(i)) { para.push(lines[i]); i++; }
    out.push('<p>' + para.map(aiInlineMd).join('<br>') + '</p>');
  }
  closeList();
  return out.join('\n');
}

/* ---- send as signal ---- */
function aiDetectDirection(answer) {
  const m = String(answer || '').match(/\b(SELL|BUY|HOLD)\b/i);
  if (!m) return 'BUY';
  return m[1].toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
}
function aiCleanSymbol(sym) {
  const s = String(sym || '').trim();
  const map = { '^NSEI': 'NIFTY', '^NSEBANK': 'BANKNIFTY', '^BSESN': 'SENSEX', '^INDIAVIX': 'INDIAVIX' };
  if (map[s.toUpperCase()]) return map[s.toUpperCase()];
  return s.replace(/\.(NS|BO)$/i, '').toUpperCase() || 'NIFTY';
}
function openAiSignalModal() {
  const job = PAGE.ai && PAGE.ai.modalJob; if (!job) return;
  const dir = aiDetectDirection(job.answer);
  const sym = aiCleanSymbol(job.symbol);
  openModal({
    size: 'modal-lg', title: '⚡ Send AI Research as Signal',
    body: `<div class="ai-banner ok" style="margin-bottom:12px">From research #${job.id} · ${esc(job.symbol || '')} — review &amp; edit the levels before saving to your Admin Signals page.</div>
      <form id="ai-sig-form" class="form-grid" onsubmit="return false">
        ${field('Symbol *', inp('tsymbol', sym))}
        ${field('Type', sel('ttype', ['BUY', 'SELL'], dir))}
        ${field('Segment', sel('segment', ['NFO', 'Cash', 'BFO', 'MCX'], 'NFO'))}
        ${field('Strategy Tag', inp('strategy_tag', 'AI Research'))}
        ${field('Entry Price', inp('entry_price', '0', 'number'))}
        ${field('Stop Loss', inp('sl', '0', 'number'))}
        ${field('Target', inp('target', '0', 'number'))}
        ${field('Status', sel('status', ['Not Executed', 'Close'], 'Not Executed'))}
      </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="aiPaintResultModal()">← Back</button><button class="btn btn-teal btn-sm" onclick="aiSubmitSignal(${Number(job.id)})">Add to Signals</button>`,
  });
}
async function aiSubmitSignal(jobId) {
  const f = readForm('#ai-sig-form');
  if (!f.tsymbol || !f.tsymbol.trim()) return toast('Symbol is required', 'error');
  const d = await api('/ai-research/to-signal', 'POST', Object.assign({}, f, {
    job_id: jobId, entry_price: Number(f.entry_price || 0), sl: Number(f.sl || 0), target: Number(f.target || 0),
  }));
  if (d && d.Status) {
    toast(d.message || 'Signal added', 'success');
    if (PAGE.ai) { PAGE.ai.modalId = null; PAGE.ai.modalJob = null; }
    closeModal();
    await aiLoad(true);
  } else toast((d && d.message) || 'Failed to add signal', 'error');
}

/* ---- settings modal ---- */
function aiCfgProviderChange() {
  const st = (PAGE.ai && PAGE.ai.status) || {};
  const providers = st.providers || [];
  const psel = $('#ai-cfg-provider'); if (!psel) return;
  const prov = psel.value;
  const cur = providers.find((p) => p.key === prov) || { suggestions: [], key_env: '', label: prov };
  const dl = $('#ai-model-list');
  if (dl) dl.innerHTML = (cur.suggestions || []).map((s) => `<option value="${esc(s)}"></option>`).join('');
  const modelEl = $('#ai-cfg-model');
  if (modelEl) {
    modelEl.placeholder = prov === 'openai-compatible' ? 'Model name as your server reports it, e.g. llama3.1:8b' : 'Provider default (leave blank to auto-pick)';
  }
  const baseField = $('#ai-cfg-base-field'); if (baseField) baseField.style.display = prov === 'openai-compatible' ? '' : 'none';
  const keyLabel = $('#ai-cfg-key-label'); const keyHint = $('#ai-cfg-key-hint'); const keyInput = $('#ai-cfg-key');
  const savedForKey = st.provider === prov && st.key_set;
  if (keyLabel) keyLabel.innerHTML = 'API Key' + (savedForKey ? ` <span class="muted" style="font-weight:500">(saved: ${esc(st.key_masked)} — leave blank to keep)</span>` : (prov === 'openai-compatible' ? ' <span class="muted" style="font-weight:500">(optional)</span>' : ''));
  if (keyHint) keyHint.innerHTML = 'Stored only on your server in <code>.env</code> and never sent back to the browser.' + (cur.key_env ? ' Sent to the CLI as <code>' + esc(cur.key_env) + '</code>.' : '');
  if (keyInput) keyInput.placeholder = savedForKey ? '•••••••• (leave blank to keep existing key)' : (prov === 'openai-compatible' ? 'Optional key for your server' : 'Paste your provider API key');
}
function openAiSettings() {
  const st = (PAGE.ai && PAGE.ai.status) || { providers: [], skills: [] };
  const providers = st.providers || [];
  const prov = st.provider || 'openai';
  if (!providers.length) { toast('AI status not loaded yet', 'warn'); return; }
  const cur = providers.find((p) => p.key === prov) || providers[0];
  openModal({
    size: 'modal-lg', title: '⚙ AI Research Settings — TradingAgents',
    body: `<div class="ai-banner ${st.cli && st.cli.available ? 'ok' : 'err'}" style="margin-bottom:12px">${st.cli && st.cli.available ? `● Local TradingAgents CLI ready (v${esc(st.cli.version || '1.0.3')})` : '⚠ TradingAgents CLI not found on this server'}</div>
      <form id="ai-cfg-form" class="form-grid" onsubmit="return false">
        ${field('AI Provider', `<select id="ai-cfg-provider" name="provider" onchange="aiCfgProviderChange()">${providers.map((p) => `<option value="${esc(p.key)}" ${p.key === prov ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>`)}
        ${field('Model', `<input id="ai-cfg-model" name="model" list="ai-model-list" value="${esc(st.model || '')}" placeholder="Provider default (leave blank to auto-pick)"><datalist id="ai-model-list"></datalist>`)}
        <div class="field span2" id="ai-cfg-key-field">
          <label id="ai-cfg-key-label">API Key</label>
          <input id="ai-cfg-key" name="api_key" type="password" autocomplete="off">
          <div class="hint" id="ai-cfg-key-hint"></div>
        </div>
        <div class="field span2" id="ai-cfg-base-field" style="display:none">
          <label>Base URL (OpenAI-compatible server)</label>
          <input id="ai-cfg-base" name="base_url" value="${esc(st.base_url || '')}" placeholder="e.g. http://localhost:11434/v1 (Ollama) or https://your-vllm/v1">
          <div class="hint">Point this at Ollama, vLLM, LM Studio or any OpenAI-style server.</div>
        </div>
        ${field('Reasoning Effort', sel('reasoning', [['', 'Provider default'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], st.reasoning || ''))}
        ${field('Default Time Limit', sel('time_limit', ['2m', '5m', '10m', '20m', '30m'], st.time_limit || '5m'))}
      </form>
      <div class="small muted" style="margin-top:10px">Use an API key from OpenAI, Anthropic, Google AI Studio, DeepSeek, OpenRouter or Tauric (tauric.ai). A Tauric key also unlocks filings, statements &amp; news data. Prices via Yahoo Finance work with any provider. Keys stay in <code>aries-web/.env</code> on your server only.</div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="aiSaveSettings()">Save Settings</button>`,
  });
  aiCfgProviderChange();
}
async function aiSaveSettings() {
  const provider = ($('#ai-cfg-provider') || {}).value || '';
  const payload = {
    provider,
    model: (($('#ai-cfg-model') || {}).value || '').trim(),
    api_key: (($('#ai-cfg-key') || {}).value || '').trim(),
    base_url: (($('#ai-cfg-base') || {}).value || '').trim(),
    reasoning: (($('#f-reasoning') || {}).value) || '',
    time_limit: (($('#f-time_limit') || {}).value) || '5m',
  };
  const d = await api('/ai-research/config', 'PUT', payload);
  if (d && d.Status) {
    toast(d.message || 'AI settings saved', 'success');
    closeModal();
    if (PAGE.ai) { PAGE.ai.status = d; PAGE.ai.time_limit = d.time_limit || PAGE.ai.time_limit; aiPaint(); }
  } else toast((d && d.message) || 'Failed to save settings', 'error');
}

/* ========================================================================
   Subscription: Signup, Subscribe & Pay page, Admin payment settings
   ======================================================================== */
function toggleSignup(show) {
  const lb = $('#login-box'), sb = $('#signup-box');
  if (!lb || !sb) return;
  if (show) {
    lb.classList.add('hidden'); sb.classList.remove('hidden');
    const sel = $('#su-plan');
    if (sel && (!sel.options.length || sel.options[0].textContent.includes('Loading'))) {
      fetch('/backend/plans').then((r) => r.json()).then((d) => {
        const plans = (d && d.Data) || [];
        sel.innerHTML = '<option value="">Select a plan…</option>' + plans.map((p) => `<option value="${p.id}">${esc(p.name)} — ${p.price > 0 ? '₹' + Number(p.price).toLocaleString('en-IN') + ' / ' + p.duration_days + ' days' : 'Free / ' + p.duration_days + ' days'}</option>`).join('');
      }).catch(() => { sel.innerHTML = '<option value="">Could not load plans</option>'; });
    }
  } else {
    sb.classList.add('hidden'); lb.classList.remove('hidden');
  }
}
async function doSignup(e) {
  e.preventDefault();
  const errEl = $('#signup-error'); errEl.classList.add('hidden');
  const btn = $('#su-btn'); btn.disabled = true; btn.textContent = 'Creating account...';
  const payload = { name: ($('#su-name').value || '').trim(), username: ($('#su-user').value || '').trim(), password: $('#su-pass').value,
    email: ($('#su-email').value || '').trim(), phone: ($('#su-phone').value || '').trim(), plan_id: Number(($('#su-plan').value) || 0),
    ip: await clientIpLookup().catch(() => '') };
  const d = await api('/register', 'POST', payload);
  btn.disabled = false; btn.textContent = 'Create Account & Continue';
  if (d && d.Status) {
    PAGE_tradeReset();
    state.token = d.token; state.user = d.user;
    localStorage.setItem('ap_token', d.token); localStorage.setItem('ap_user', JSON.stringify(d.user));
    toast(d.message || 'Account created', 'success');
    const target = d.redirect || (d.user.subscription_required ? '#/user/subscribe' : '#/user/dashboard');
    if (location.hash === target) route(); else location.hash = target;
  } else {
    errEl.textContent = (d && d.message) || 'Could not create account';
    errEl.classList.remove('hidden');
  }
}

async function pageSubscribe() {
  const [p, rq, info, ph, vd] = await Promise.all([
    api('/plans'), api('/plan-requests').catch(() => ({ Data: [] })), api('/payment/info').catch(() => ({})),
    api('/payment/history').catch(() => ({ Data: [] })), api('/verify_session').catch(() => null),
  ]);
  if (!p) return;
  if (vd && vd.user) { state.user = vd.user; localStorage.setItem('ap_user', JSON.stringify(vd.user)); }
  PAGE.sub = { plans: p.Data || [], requests: (rq && rq.Data) || [], info: info || {}, payments: (ph && ph.Data) || [] };
  subPaint();
}
function subDaysLeft(end, today) {
  if (!end) return 0;
  try {
    const a = new Date(end + 'T00:00:00'); const b = new Date(((today || new Date().toISOString().slice(0, 10))) + 'T00:00:00');
    return Math.round((a - b) / 86400000);
  } catch (e) { return 0; }
}
function subPaint() {
  const m = PAGE.sub || {}; const u = state.user || {}; const info = m.info || {};
  const plans = m.plans || []; const active = !u.subscription_required;
  const curPlan = plans.find((p) => p.id === (u.plan_id || 0));
  const daysLeft = subDaysLeft(u.service_end, info.today);
  const banner = active
    ? `<div class="ai-banner ok">● <b>Subscription active</b> — Plan: <b>${esc(curPlan ? curPlan.name : '—')}</b> · Valid till <b>${esc(u.service_end || '—')}</b>${daysLeft >= 0 ? ` · ${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining` : ''}. Renew or upgrade below anytime.</div>`
    : `<div class="ai-banner err">🔒 <b>Subscription required</b> — ${u.service_end ? 'your plan expired on <b>' + esc(u.service_end) + '</b>' : 'your account has no active subscription yet'}. Choose a plan below and complete payment to unlock Dashboard, Strategies, Trade History, P&amp;L and other panel features.</div>`;
  const payMode = info.razorpay_enabled
    ? '<span class="badge badge-green">Razorpay online payments enabled — instant activation</span>'
    : `<span class="badge badge-amber">Online gateway not enabled — pay via UPI${info.upi_id ? ' (' + esc(info.upi_id) + ')' : ''} &amp; admin approval</span>`;
  const cards = plans.map((p) => {
    const cur = active && p.id === (u.plan_id || 0);
    const pend = (m.requests || []).some((r) => r.plan_id === p.id && r.status === 'Pending');
    const price = Number(p.price || 0);
    let btn;
    if (price <= 0) btn = `<button class="btn btn-teal btn-sm" onclick="subFree(${p.id})">${cur ? 'Extend Free Plan' : 'Activate Free Plan'}</button>`;
    else btn = `<button class="btn ${cur ? 'btn-outline' : 'btn-primary'} btn-sm" onclick="subPay(${p.id})">${cur ? 'Renew / Extend' : 'Subscribe'} · Pay ₹${price.toLocaleString('en-IN')}</button>`;
    return `<div class="plan-card ${cur ? 'current' : ''}">
      <div class="flex items-center justify-between gap-8"><div class="pn">${esc(p.name)}</div>${cur ? '<span class="badge badge-teal">Current Plan</span>' : (pend ? '<span class="badge badge-amber">Request Pending</span>' : '')}</div>
      <div class="pp">${price > 0 ? '₹' + price.toLocaleString('en-IN') : 'Free'} <small>/ ${esc(p.duration_days)} days</small></div>
      <div class="pcats">${(p.categories || []).map((c) => `<span class="tag-chip">${esc(c)}</span>`).join('')}</div>
      <div class="pd">${esc(p.description || '')}</div>
      <div class="sub-actions">${btn}</div>
    </div>`;
  }).join('');
  const reqRows = (m.requests || []).slice(0, 10).map((r) => `<tr><td>#${r.id}</td><td>${esc(r.plan_name || '-')}</td><td class="small">${esc(r.note || '—')}${r.review_note ? `<div class="small muted">Admin: ${esc(r.review_note)}</div>` : ''}</td>
    <td><span class="badge ${r.status === 'Pending' ? 'badge-amber' : r.status === 'Approved' ? 'badge-green' : 'badge-red'}">${esc(r.status)}</span></td><td class="nowrap">${esc(shortDT(r.created_at))}</td></tr>`).join('');
  const payRows = (m.payments || []).slice(0, 15).map((x) => `<tr><td class="nowrap">${esc(shortDT(x.created_at))}</td><td>${esc(x.plan_name || '-')}</td><td class="num">${fmtMoney(x.amount)}</td><td>${esc(x.gateway || '-')}</td>
    <td><span class="badge ${x.status === 'PAID' ? 'badge-green' : x.status === 'FAILED' ? 'badge-red' : 'badge-amber'}">${esc(x.status)}</span></td><td class="small muted">${esc(x.gateway_payment_id || x.gateway_order_id || '—')}</td></tr>`).join('');
  const html = `
    ${pageHead('Subscription', 'Subscription', 'Choose a plan, pay & activate — your subscription unlocks the full client panel', '')}
    ${banner}
    <div class="card mb-16" style="padding:10px 14px"><div class="flex wrap gap-8 items-center justify-between"><span class="small" style="font-weight:700">Payment mode</span><span>${payMode}</span></div></div>
    <div class="grid-3">${cards || '<div class="empty"><div class="t">No plans available</div></div>'}</div>
    ${(m.requests || []).length ? `<div class="card mt-16"><div class="card-title">My Subscription Requests <span class="sub">${(m.requests || []).filter((r) => r.status === 'Pending').length} pending</span></div>
      <div style="overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>PLAN</th><th>NOTE</th><th>STATUS</th><th>REQUESTED</th></tr></thead><tbody>${reqRows}</tbody></table></div></div>` : ''}
    ${(m.payments || []).length ? `<div class="card mt-16"><div class="card-title">My Payments</div>
      <div style="overflow:auto"><table class="tbl"><thead><tr><th>DATE</th><th>PLAN</th><th class="num">AMOUNT</th><th>GATEWAY</th><th>STATUS</th><th>PAYMENT / ORDER ID</th></tr></thead><tbody>${payRows}</tbody></table></div></div>` : ''}
    <div class="small muted" style="margin-top:12px">All amounts in INR. Razorpay payments activate instantly after signature verification. UPI / manual payments activate after admin approval. ${info.payment_note ? esc(info.payment_note) : ''}</div>`;
  renderShell('#/user/subscribe', html);
}

async function subPay(planId) {
  const d = await api('/payment/order', 'POST', { plan_id: planId });
  if (!d) return;
  if (d.Status && d.order_id) { subOpenRazorpay(d); return; }
  if (d.manual) { subManualModal(d); return; }
  toast((d && d.message) || 'Unable to start payment', 'error');
}
function subLoadRazorpay() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve(); s.onerror = () => reject(new Error('load failed'));
    document.body.appendChild(s);
  });
}
async function subOpenRazorpay(d) {
  try { await subLoadRazorpay(); } catch (e) { toast('Could not load Razorpay Checkout — check internet connection', 'error'); return; }
  const rzp = new window.Razorpay({
    key: d.key_id, amount: d.amount, currency: d.currency,
    name: (PAGE.sub && PAGE.sub.info && PAGE.sub.info.company_name) || 'Aries India Research',
    description: 'Subscription — ' + d.plan_name, order_id: d.order_id,
    prefill: { name: d.name || '', email: d.email || '', contact: d.phone || '' },
    theme: { color: '#0d9488' },
    handler: async function (resp) {
      const v = await api('/payment/verify', 'POST', { razorpay_order_id: resp.razorpay_order_id || d.order_id, razorpay_payment_id: resp.razorpay_payment_id, razorpay_signature: resp.razorpay_signature, plan_id: d.plan_id });
      if (v && v.Status) {
        toast(v.message || 'Payment successful — subscription activated', 'success');
        if (v.user) { state.user = { ...state.user, ...v.user }; localStorage.setItem('ap_user', JSON.stringify(state.user)); }
        if (location.hash === '#/user/dashboard') route(); else location.hash = '#/user/dashboard';
      } else toast((v && v.message) || 'Payment verification failed', 'error');
    },
    modal: { ondismiss: function () { toast('Payment cancelled', 'warn'); } },
  });
  rzp.open();
}
function subManualModal(d) {
  const upi = d.upi_id || (PAGE.sub && PAGE.sub.info && PAGE.sub.info.upi_id) || '';
  openModal({
    size: 'modal-lg', title: '💳 ' + (Number(d.amount) > 0 ? 'Pay via UPI' : 'Activate plan') + ' — ' + esc(d.plan_name || ''),
    body: `<div class="card-soft mb-12">
        <div class="flex justify-between"><span class="muted">Plan</span><b>${esc(d.plan_name)}</b></div>
        <div class="flex justify-between" style="margin-top:6px"><span class="muted">Amount</span><b>${fmtMoney(d.amount || 0)}</b></div>
        <div class="flex justify-between" style="margin-top:6px"><span class="muted">UPI ID</span><b style="font-family:Consolas,monospace">${esc(upi || 'Not set — contact admin')}</b></div>
      </div>
      <div class="small muted" style="line-height:1.7">1. Pay <b>${fmtMoney(d.amount || 0)}</b> to the UPI ID above and add your username <b>@${esc(state.user.username)}</b> in the payment remark.<br>2. Click the button below to notify the admin.<br>3. Your plan activates as soon as the admin verifies the payment and approves your request.</div>
      ${d.payment_note ? `<div class="ai-banner warn" style="margin-top:10px;margin-bottom:0">${esc(d.payment_note)}</div>` : ''}`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="subManualRequest(${Number(d.plan_id) || 0}, ${Number(d.amount) || 0})">I have paid — Notify Admin</button>`,
  });
}
async function subManualRequest(planId, amount) {
  const note = 'Manual UPI payment of ' + fmtMoney(amount) + ' — please verify and activate my subscription';
  const d = await api('/plan-request', 'POST', { plan_id: planId, note });
  if (d && d.Status) { toast(d.message || 'Request sent to admin', 'success'); closeModal(); await pageSubscribe(); }
  else toast((d && d.message) || 'Failed to send request', 'error');
}
async function subFree(planId) {
  const d = await api('/subscribe/free', 'POST', { plan_id: planId });
  if (d && d.Status) {
    toast(d.message || 'Free plan activated', 'success');
    if (d.user) { state.user = { ...state.user, ...d.user }; localStorage.setItem('ap_user', JSON.stringify(state.user)); }
    if (location.hash === '#/user/dashboard') route(); else location.hash = '#/user/dashboard';
  } else toast((d && d.message) || 'Could not activate plan', 'error');
}

/* ---- Admin: payment settings & payments list (shown on Plans page) ---- */
function paymentsCardHtml() {
  const cfg = PAGE.payCfg || {}; const list = PAGE.payList || []; const s = PAGE.paySummary || {};
  const rows = list.slice(0, 50).map((x) => `<tr><td class="nowrap">${esc(shortDT(x.created_at))}</td><td><b>@${esc(x.username)}</b></td><td>${esc(x.plan_name || '-')}</td>
    <td class="num">${fmtMoney(x.amount)}</td><td>${esc(x.gateway || '-')}</td>
    <td><span class="badge ${x.status === 'PAID' ? 'badge-green' : x.status === 'FAILED' ? 'badge-red' : 'badge-amber'}">${esc(x.status)}</span></td>
    <td class="small muted">${esc(x.gateway_payment_id || x.gateway_order_id || '—')}</td></tr>`).join('');
  return `<div class="card mt-16"><div class="card-title">Payments &amp; Subscriptions <span class="sub">Razorpay: ${cfg.razorpay_enabled ? '<span class="badge badge-green">Enabled</span>' : '<span class="badge badge-amber">Not configured (manual UPI)</span>'} · UPI: ${esc(cfg.upi_id || 'not set')}</span></div>
    <div class="stat-row mb-12">
      <div class="stat-mini"><div class="l">Total Collected</div><div class="v">${fmtMoney(s.total_collected || 0)}</div></div>
      <div class="stat-mini"><div class="l">Paid Payments</div><div class="v">${s.paid_count || 0}</div></div>
      <div class="stat-mini"><div class="l">Pending</div><div class="v">${s.pending_count || 0}</div></div>
      <div class="stat-mini"><div class="l">Failed</div><div class="v">${s.failed_count || 0}</div></div>
    </div>
    ${list.length ? `<div style="overflow:auto"><table class="tbl" style="min-width:760px"><thead><tr><th>DATE</th><th>USER</th><th>PLAN</th><th class="num">AMOUNT</th><th>GATEWAY</th><th>STATUS</th><th>PAYMENT / ORDER ID</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<div class="empty"><div class="ico">💳</div><div class="t">No payments yet</div><div class="s">Online Razorpay payments and manual UPI requests will appear here.</div></div>`}</div>`;
}
function openPaymentSettingsModal() {
  const c = PAGE.payCfg || {};
  openModal({
    size: 'modal-lg', title: '💳 Payment Settings — Subscriptions',
    body: `<div class="small muted" style="margin-bottom:10px">Enable online payments with Razorpay (test or live keys) for instant subscription activation — or leave Razorpay empty to use manual UPI requests that you approve on this Plans page.</div>
      <form id="pay-cfg-form" class="form-grid" onsubmit="return false">
        ${field('Razorpay Key ID', `<input id="pay-rzp-id" value="${esc(c.razorpay_key_id || '')}" placeholder="rzp_test_... or rzp_live_...">`)}
        ${field('Razorpay Key Secret', `<input id="pay-rzp-secret" type="password" autocomplete="off" placeholder="${c.razorpay_secret_set ? 'Saved (' + esc(c.razorpay_secret_masked || '••••') + ') — leave blank to keep' : 'Paste Key Secret'}">`)}
        ${field('UPI ID (manual payments)', `<input id="pay-upi" value="${esc(c.upi_id || '')}" placeholder="yourname@upi">`)}
        ${field('Payment Note / Instructions', `<input id="pay-note" value="${esc(c.payment_note || '')}" placeholder="e.g. Pay & send screenshot on WhatsApp to activate">`)}
      </form>
      <label class="check-chip" style="margin-top:10px"><input type="checkbox" id="pay-clear-rzp"> Disable Razorpay (use UPI / manual activation only)</label>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="savePaymentSettings()">Save Payment Settings</button>`,
  });
}
async function savePaymentSettings() {
  const payload = { razorpay_key_id: (($('#pay-rzp-id') || {}).value || '').trim(), razorpay_key_secret: (($('#pay-rzp-secret') || {}).value || '').trim(),
    upi_id: (($('#pay-upi') || {}).value || '').trim(), payment_note: (($('#pay-note') || {}).value || '').trim(),
    clear_razorpay: ($('#pay-clear-rzp') && $('#pay-clear-rzp').checked) ? '1' : '0' };
  const d = await api('/payment/config', 'PUT', payload);
  if (d && d.Status) { toast(d.message || 'Payment settings saved', 'success'); closeModal(); await pagePlans(); }
  else toast((d && d.message) || 'Failed to save payment settings', 'error');
}

/* ========================================================================
   Broker / Demat connection: Set API Key modal, Live Trading toggle, Admin broker page
   ======================================================================== */
function canManageBrokerKeys(target) {
  const u = state.user || {};
  if (['admin', 'subadmin', 'superadmin'].includes(u.role)) return true;
  if (!target) return true; // every user can manage their own broker / demat credentials
  return String(target).toLowerCase() === String(u.username || '').toLowerCase();
}

function liveToggleHtml() {
  const bi = state.brokerInfo || {};
  const on = !!bi.connected;
  const label = on ? ((bi.broker_label || 'Broker') + ' · Live ON') : 'Live Trading Off';
  return `<button id="live-toggle" class="live-toggle ${on ? 'on' : ''}" onclick="toggleLiveTrading()" title="Live Trading — connect / disconnect your demat broker account">
    <span class="live-knob"></span><span class="live-txt">${esc(label)}</span></button>`;
}
async function refreshBrokerTopbar() {
  if (!state.token || !state.user) return;
  try {
    const d = await api('/TradingStatus/' + encodeURIComponent(state.user.username));
    if (!d || d.error) return;
    state.brokerInfo = d;
    const el = document.getElementById('live-toggle');
    if (el) el.outerHTML = liveToggleHtml();
  } catch (e) { /* ignore */ }
}
async function toggleLiveTrading() {
  const u = state.user || {};
  let bi = state.brokerInfo;
  if (!bi) { await refreshBrokerTopbar(); bi = state.brokerInfo || {}; }
  if ((u.account_type || bi.account_type || 'live') === 'demo') {
    alertDialog('Warning!', 'You are using a demo account. You Can\'t enable Live Trading.');
    return;
  }
  const nowOn = !!bi.connected;
  if (!nowOn && !bi.has_broker) {
    if (canManageBrokerKeys(u.username)) {
      confirmDialog('Set API Key first', 'No broker / demat account is connected yet. Open <b>Set API Key</b> to add your broker credentials?', () => openBrokerModal(), 'Set API Key');
    } else {
      alertDialog('Broker API Key Required', 'No broker API key has been assigned to your account. Contact your Admin or SubAdmin.');
    }
    return;
  }
  const enabling = !nowOn;
  // Dhan (Aries flow): Live Trading ON starts the Dhan API Key & API Secret browser login.
  // GET /backend/Dhan/{username} creates a consent session and returns { Api: "https://auth.dhan.co/login/consentApp-login?..." }.
  const brokerCode = String(bi.Brokername || bi.broker_name || '').toUpperCase();
  if (enabling && brokerCode === 'DHAN') {
    const dl = await api('/Dhan/' + encodeURIComponent(u.username));
    if (dl && dl.Api) {
      toast('Opening Dhan secure login…', 'success');
      window.location.href = dl.Api;
      return;
    }
    const dlMsg = (dl && (dl.error || dl.message)) || 'Could not start Dhan login. Save Client ID, API Key and API Secret first.';
    alertDialog('Dhan login', esc(dlMsg));
    return;
  }
  const d = await api('/ConnectBroker', 'POST', { Username: u.username, enable: enabling, action: enabling ? 'connect' : 'disconnect' });
  if (d && d.Status) {
    toast(d.message || (enabling ? 'Live Trading ON' : 'Live Trading OFF'), enabling ? 'success' : 'warn');
    await refreshBrokerTopbar();
    if (location.hash.includes('/pannel')) route();
    else if (location.hash.includes('broker-info')) route();
  } else if (d && d.need_broker) {
    if (canManageBrokerKeys(u.username)) {
      confirmDialog('Set API Key required', esc(d.message || 'Please set your broker API key first.'), () => openBrokerModal(), 'Set API Key');
    } else {
      alertDialog('Broker API Key Required', esc(d.message || 'Please contact your Admin or SubAdmin to assign broker credentials.'));
    }
  } else toast((d && d.message) || 'Could not change Live Trading', 'error');
}

async function openBrokerModal(targetUsername) {
  const me = state.user || {};
  const target = targetUsername || me.username;
  if (!canManageBrokerKeys(target)) {
    toast('You can manage broker API keys only for your own account', 'error');
    return;
  }
  const [bl, bd] = await Promise.all([api('/Brokernamelist'), api('/Broker/' + encodeURIComponent(target))]);
  if (!bl || !bl.Status) { toast('Could not load broker list', 'error'); return; }
  const detail = (bd && bd.BrokerDetail && bd.BrokerDetail[0]) || null;
  const secretValues = {};
  if (detail && detail.broker_name === 'DHAN'
      && ['admin', 'subadmin', 'superadmin'].includes((state.user || {}).role)) {
    try {
      const dc = await api('/BrokerDhanCredentials/' + encodeURIComponent(target));
      if (dc && dc.Status && dc.has_dhan) {
        secretValues.api_key = dc.api_key || '';
        secretValues.pwd = dc.pwd || '';
      }
    } catch (e) { /* ignore */ }
  }
  PAGE.broker = { brokers: bl.brokers || [], detail, target, secretValues };
  brokerPaintModal();
}
function brokerPaintModal() {
  const m = PAGE.broker; if (!m) return;
  const detail = m.detail;
  const sel = (detail && detail.broker_name) || (m.brokers[0] ? m.brokers[0].name : '');
  openModal({
    size: 'modal-lg', title: `🔑 Set API Key — @${esc(m.target || (state.user || {}).username)}`,
    body: `<div class="ai-banner ${detail && detail.connected ? 'ok' : 'warn'}" style="margin-bottom:12px">
        ${detail ? (detail.connected ? `● Connected to <b>${esc(detail.broker_label)}</b>${detail.connected_at ? ' · since ' + esc(shortDT(detail.connected_at)) : ''} — Live Trading is ON.` : `Saved broker: <b>${esc(detail.broker_label)}</b> — not connected. Save any changes, then turn ON the Live Trading toggle.`) : 'No broker API key saved yet. Choose your broker below, paste the API credentials from your broker\'s developer portal and press Save.'}
      </div>
      <div class="field mb-12"><label>Broker Name</label>
        <select id="brk-name" onchange="brokerFormChange()">${m.brokers.map((b) => `<option value="${esc(b.name)}" ${b.name === sel ? 'selected' : ''}>${esc(b.label)} (${esc(b.name)})</option>`).join('')}</select>
      </div>
      <div id="brk-guide-box" class="card-soft" style="padding:10px 12px;margin-bottom:12px"></div>
      <form id="brk-form" class="form-grid" onsubmit="return false"></form>
      <div class="small muted" style="margin-top:10px">Credentials are stored encrypted on your server only and are used for your broker / demat connection &amp; live-trading status. For Dhan, the saved API Key &amp; API Secret stay visible to Admin / SubAdmins; other secret fields are never shown again after saving. Each broker has a step-by-step guide and downloadable PDF (see the guide box above).</div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-outline btn-sm" onclick="openBrokerGuidesModal()">📘 All Broker Guides</button><button class="btn btn-teal btn-sm" onclick="saveBrokerKeys()">Save API Key</button>`,
  });
  brokerFormChange();
}
function brokerFormChange() {
  const m = PAGE.broker; if (!m) return;
  const name = ($('#brk-name') || {}).value || '';
  const def = (m.brokers || []).find((b) => b.name === name) || m.brokers[0];
  if (!def) return;
  const detail = m.detail && m.detail.broker_name === name ? m.detail : null;
  const vals = (detail && detail.values) || {}; const saved = (detail && detail.saved_secrets) || [];
  const staff = ['admin', 'subadmin', 'superadmin'].includes((state.user || {}).role);
  const html = (def.fields || []).map((f) => {
    const revealDhan = staff && def.name === 'DHAN' && (f.key === 'pwd' || f.key === 'api_key');
    const revVal = revealDhan && m.secretValues && m.secretValues[f.key] != null ? String(m.secretValues[f.key]) : '';
    const hasReveal = revealDhan && revVal !== '';
    const savedMark = (f.secret && saved.includes(f.key) && !hasReveal) ? ' (saved — leave blank to keep)' : '';
    const v = hasReveal ? revVal : (f.secret ? '' : (vals[f.key] || ''));
    return `<div class="field"><label>${esc(f.label)}${f.required ? ' *' : ''}${savedMark ? `<span class="muted" style="font-weight:500"> ${savedMark}</span>` : ''}${hasReveal && f.secret ? '<span class="muted" style="font-weight:500"> (visible to Admin / SubAdmin)</span>' : ''}</label>
      <input id="brk-f-${esc(f.key)}" data-key="${esc(f.key)}" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore value="${esc(v)}" placeholder="${esc(f.ph || f.label)}"></div>`;
  }).join('');
  const form = $('#brk-form'); if (form) form.innerHTML = html;
  const gbox = $('#brk-guide-box');
  if (gbox) {
    const ad = ({ live: ['badge-green', 'LIVE adapter'], beta: ['badge-amber', 'LIVE adapter (beta)'], paper: ['badge-indigo', 'Paper execution'] })[def.adapter || 'paper'] || ['badge-gray', 'Paper execution'];
    const pdfUrl = def.pdf_url || ('/backend/broker-guide/' + encodeURIComponent(def.name) + '.pdf');
    const dhanNote = def.name === 'DHAN'
      ? `<div class="small" style="margin-top:5px;line-height:1.55;color:#0f766e"><b>Dhan login:</b> save your Client ID, API Key and API Secret, then turn ON Live Trading — Dhan's secure login page opens and the 24-hour access token is generated automatically after login + 2FA.</div>`
      : '';
    gbox.innerHTML = `<div class="flex items-center justify-between wrap gap-8">
        <div><b style="font-size:12.5px">${esc(def.label)} — Demat / API connection guide</b> <span class="badge ${ad[0]}">${esc(ad[1])}</span>
          <div class="small muted" style="margin-top:3px">Fields marked * are required. See the full step-by-step guide to create API keys in ${esc(def.label)}.</div>${dhanNote}</div>
        <div class="flex gap-6 items-center wrap">
          <button type="button" class="btn btn-outline btn-xs" onclick="openBrokerInfoModal('${escAttr(def.name)}')">📘 View Guide</button>
          <a class="btn btn-outline btn-xs" href="${escAttr(pdfUrl)}" target="_blank" rel="noopener">📄 PDF Guide</a>
          ${def.docs ? `<a class="small" href="${escAttr(def.docs)}" target="_blank" rel="noopener">Official docs ↗</a>` : ''}
        </div></div>`;
  }
}
async function saveBrokerKeys() {
  const m = PAGE.broker; if (!m) return;
  const name = ($('#brk-name') || {}).value || '';
  const payload = { BrokerName: name, Username: m.target || (state.user || {}).username };
  document.querySelectorAll('#brk-form input[data-key]').forEach((inp) => { payload[inp.getAttribute('data-key')] = inp.value; });
  const d = await api('/Broker', 'POST', payload);
  if (d && d.Status) {
    toast(d.message || 'Broker key updated successfully.', 'success');
    closeModal();
    await refreshBrokerTopbar();
    if (location.hash.includes('broker-info') || location.hash.includes('/pannel')) route();
  } else toast((d && d.message) || 'Failed to update broker key', 'error');
}

async function pageBrokerGuides() {
  const d = await api('/broker/guides');
  const guides = (d && d.Status && d.guides) || [];
  const cards = guides.map((g) => {
    const ad = ({ live: ['badge-green', 'LIVE'], beta: ['badge-amber', 'BETA'], paper: ['badge-indigo', 'PAPER'] })[g.adapter] || ['badge-gray', 'PAPER'];
    return `<div class="card-soft" style="padding:14px;display:flex;flex-direction:column;gap:8px">
      <div class="flex items-center justify-between gap-8">
        <div class="flex items-center gap-8 wrap"><b style="font-size:13.5px">${esc(g.label)}</b><span class="badge ${ad[0]}">${ad[1]}</span></div>
        <span class="small muted mono">${esc(g.name)}</span>
      </div>
      <div class="small muted" style="line-height:1.6">${esc(g.summary || '')}</div>
      <div class="flex gap-6 items-center wrap" style="margin-top:auto">
        <button type="button" class="btn btn-teal btn-xs" onclick="openBrokerInfoModal('${escAttr(g.name)}')">📘 Full Guide</button>
        <a class="btn btn-outline btn-xs" href="${escAttr(g.pdf_url)}" target="_blank" rel="noopener">📄 PDF Guide</a>
        ${g.docs ? `<a class="btn btn-outline btn-xs" href="${escAttr(g.docs)}" target="_blank" rel="noopener noreferrer">Official Docs ↗</a>` : ''}
      </div></div>`;
  }).join('');
  const html = `${pageHead('Broker Guides', 'Broker / Demat Connection Guides', 'How to create API keys in each broker app / developer portal and connect your demat account to the algo platform — full guide + downloadable PDF per broker',
    `<button class="btn btn-outline btn-sm" onclick="openBrokerGuidesModal()">📘 Quick List</button><button class="btn btn-teal btn-sm" onclick="openBrokerModal()">🔑 Set API Key</button>`)}
    <div class="ai-banner warn" style="margin-bottom:14px;line-height:1.65">
      <b>Connection steps in short:</b> ① Open your broker's official developer / API portal and create an API app using the Redirect URL shown in <b>Set API Key</b> (for OAuth brokers). ② Generate the API Key / Secret / Access Token or TOTP as described in the broker guide below. ③ In the panel top bar click <b>🔑 Set API Key</b>, choose your broker, paste the credentials and press <b>Save API Key</b>. ④ Turn ON the <b>Live Trading</b> toggle — the panel verifies your credentials with the broker. Tokens of most Indian brokers expire daily (around 6:00 AM IST), so regenerate the token each trading morning.
    </div>
    ${guides.length ? `<div class="grid-2">${cards}</div>` : `<div class="card"><div class="empty"><div class="ico">📘</div><div class="t">Broker guides could not be loaded</div><div class="s">Refresh the page or restart the server to regenerate the guides.</div></div></div>`}
    <div class="small muted" style="margin-top:12px">PDF guides are also generated in the project at <code>public/docs/brokers/</code> and are downloadable from the guide modal or this page.</div>`;
  renderShell('#/broker-guides', html);
}

async function openBrokerGuidesModal() {
  const d = await api('/broker/guides');
  if (!d || !d.Status) { toast('Could not load broker guides', 'error'); return; }
  const guides = d.guides || [];
  const rows = guides.map((g) => {
    const ad = ({ live: ['badge-green', 'LIVE'], beta: ['badge-amber', 'BETA'], paper: ['badge-indigo', 'PAPER'] })[g.adapter] || ['badge-gray', 'PAPER'];
    return `<div class="card-soft" style="padding:10px 12px;display:flex;align-items:center;justify-content:space-between;gap:10px">
      <div><b>${esc(g.label)}</b> <span class="badge ${ad[0]}">${ad[1]}</span>
        <div class="small muted" style="margin-top:3px;line-height:1.5">${esc((g.summary || '').slice(0, 150))}${(g.summary || '').length > 150 ? '…' : ''}</div></div>
      <div class="flex gap-6 items-center nowrap">
        <button type="button" class="btn btn-outline btn-xs" onclick="openBrokerInfoModal('${escAttr(g.name)}')">Guide</button>
        <a class="btn btn-teal btn-xs" href="${escAttr(g.pdf_url)}" target="_blank" rel="noopener">📄 PDF</a>
      </div></div>`;
  }).join('');
  openModal({
    size: 'modal-lg', title: '📘 Broker / Demat Connection Guides — all platforms',
    body: `<div class="small muted" style="margin-bottom:10px">Step-by-step instructions to create API keys in each broker app / portal, connect your demat account and enable Live Trading. Download the PDF guide for any platform.</div>
      <div class="grid-2">${rows}</div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button><button class="btn btn-teal btn-sm" onclick="closeModal(); openBrokerModal()">🔑 Set API Key</button>`,
  });
}

async function openBrokerInfoModal(name) {
  const d = await api('/broker-guide/' + encodeURIComponent(name || 'ANGEL'));
  if (!d || !d.Status) { toast('Could not load broker guide', 'error'); return; }
  const info = d.Data || {}; const steps = info.steps || [];
  const ad = ({ live: ['badge-green', 'LIVE adapter enabled'], beta: ['badge-amber', 'LIVE adapter (beta) — safe paper fallback'], paper: ['badge-indigo', 'Paper execution fallback'] })[info.adapter || 'paper'] || ['badge-gray', 'Paper execution fallback'];
  const creds = (info.credentials || []).map((c) => `<li>${esc(c)}</li>`).join('');
  const apiNotes = (info.api_notes || []).map((n) => `<li>${esc(n)}</li>`).join('');
  const trouble = (info.troubleshooting || []).map((t) => `<div style="margin-bottom:6px"><b>${esc(t.issue)}</b><div class="small muted" style="line-height:1.55">${esc(t.fix)}</div></div>`).join('');
  const links = (info.links || []).map((l) => `<a href="${escAttr(l.url)}" target="_blank" rel="noopener noreferrer" style="margin-right:10px">${esc(l.label)} ↗</a>`).join('');
  const pdfUrl = info.pdf_url || ('/backend/broker-guide/' + encodeURIComponent(name || 'ANGEL') + '.pdf');
  openModal({
    size: 'modal-lg', title: `${esc(info.label || info.BrokerName || name)} — Demat / API Connection Guide`,
    body: `<div class="flex items-center justify-between wrap gap-8" style="margin-bottom:10px">
        <div><span class="badge ${ad[0]}">${esc(ad[1])}</span> ${info.docs ? `<a class="small" href="${escAttr(info.docs)}" target="_blank" rel="noopener noreferrer" style="margin-left:8px">Official API docs ↗</a>` : ''}</div>
        <div class="flex gap-6 items-center"><a class="btn btn-teal btn-xs" href="${escAttr(pdfUrl)}" target="_blank" rel="noopener">📄 Download PDF Guide</a></div>
      </div>
      ${info.summary ? `<div class="ai-banner ok" style="margin-bottom:10px;line-height:1.6">${esc(info.summary)}</div>` : ''}
      <div class="small muted" style="margin-bottom:10px">How to create API keys with <b>${esc(info.label || name)}</b> and connect the demat account:</div>
      ${steps.map((s, i) => `<div class="brk-step"><div class="brk-step-n">${i + 1}</div><div><b>${esc(s.title)}</b><div class="small muted" style="margin-top:2px;line-height:1.6">${esc(s.text)}</div></div></div>`).join('')}
      ${creds ? `<div class="form-section-title" style="margin-top:12px">Credentials required</div><ul class="small" style="margin:4px 0 0 18px;padding:0;line-height:1.7">${creds}</ul>` : ''}
      ${info.token_validity ? `<div class="small muted" style="margin-top:8px"><b>Token validity:</b> ${esc(info.token_validity)}</div>` : ''}
      ${apiNotes ? `<div class="form-section-title" style="margin-top:12px">API details</div><ul class="small" style="margin:4px 0 0 18px;padding:0;line-height:1.7">${apiNotes}</ul>` : ''}
      ${trouble ? `<div class="form-section-title" style="margin-top:12px">Troubleshooting</div><div class="small" style="margin-top:4px">${trouble}</div>` : ''}
      ${info.docs ? `<div class="small muted" style="margin-top:10px">Developer portal: <a href="${escAttr(info.portal || info.docs)}" target="_blank" rel="noopener noreferrer">${esc(info.portal || info.docs)}</a></div>` : ''}
      ${links ? `<div class="small" style="margin-top:8px">${links}</div>` : ''}`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button><button class="btn btn-outline btn-sm" onclick="openBrokerGuidesModal()">📘 All Brokers</button><button class="btn btn-teal btn-sm" onclick="closeModal(); openBrokerModal()">🔑 Set API Key</button>`,
  });
}

function brokerPanelCardHtml(bs) {
  if (!bs) return '';
  const on = !!bs.connected;
  const canManageKeys = canManageBrokerKeys();
  return `<div class="card mb-16 brk-card">
    <div class="flex wrap gap-12 items-center justify-between">
      <div><div class="small muted" style="font-weight:800;letter-spacing:.6px;text-transform:uppercase">Demat / Broker Connection</div>
        <div style="margin-top:4px"><b style="font-size:15px">${esc(bs.broker_label || 'No broker connected')}</b> ${on ? '<span class="badge badge-green">● Live Trading ON</span>' : '<span class="badge badge-gray">Live Trading Off</span>'}</div>
        <div class="small muted" style="margin-top:3px">${bs.has_broker ? (on ? 'Connected — live trading is active for your account.' : 'API key saved — turn ON Live Trading to connect.') : (canManageKeys ? 'Save your broker API key to connect your demat account for live trading.' : 'No broker API key assigned — contact your Admin or SubAdmin.')}</div></div>
      <div class="flex gap-8 wrap">${canManageKeys ? '<button class="btn btn-outline btn-sm" onclick="openBrokerModal()">🔑 Set API Key</button>' : ''}
        ${bs.has_broker ? `<button class="btn ${on ? 'btn-danger-soft' : 'btn-teal'} btn-sm" onclick="toggleLiveTrading()">${on ? '■ Turn OFF Live Trading' : '▶ Turn ON Live Trading'}</button>` : ''}</div>
    </div></div>`;
}

async function pageAdminBrokers() {
  const d = await api('/AdminBroker'); if (!d || !d.Status) return;
  PAGE.ab = { data: d.Data || [], summary: d.summary || {} };
  const s = PAGE.ab.summary; const items = PAGE.ab.data;
  const rows = items.map((x) => `<tr>
    <td><b>@${esc(x.username)}</b><div class="small muted">${esc(x.name)} · ${esc(x.role)}${x.account_type === 'demo' ? ' · Demo' : ''}</div></td>
    <td><b>${esc(x.broker_label || x.broker_name)}</b><div class="small muted">${esc(x.broker_name)}</div></td>
    <td>${esc(x.userid || '—')}<div class="small muted">Key ${esc(x.api_key_masked || '—')}</div></td>
    <td>${x.connected ? '<span class="badge badge-green">● Connected</span><div class="small muted">Live Trading ON</div>' : '<span class="badge badge-gray">Not connected</span>'}</td>
    <td class="nowrap small muted">${esc(shortDT(x.updated_at || x.connected_at))}</td>
    <td><div class="flex gap-6 items-center"><code class="mono small brk-url-chip" title="${escAttr(clientBrokerRedirectUrls(x.username).primary)}">${esc(clientBrokerRedirectUrls(x.username).primary)}</code><button type="button" class="icon-link-btn" title="Copy Redirect URL" onclick="copyBrkUrl('${escAttr(clientBrokerRedirectUrls(x.username).primary)}')">📋</button></div></td>
    <td class="nowrap"><button class="btn btn-outline btn-xs" onclick="openBrokerModal('${escAttr(x.username)}')">🔑 Set API Key</button><button class="btn btn-outline btn-xs" onclick="openBrokerInfoModal('${esc(x.broker_name)}')">API Create Info</button></td>
  </tr>`).join('');
  const html = `
    ${pageHead('Broker Accounts', 'Broker Accounts', 'Demat / broker API accounts saved by clients &amp; admins, with live-trading connection status', `<button class="btn btn-outline btn-sm" onclick="location.hash='#/broker-guides'">📘 All Broker Guides</button><button class="btn btn-teal btn-sm" onclick="openBrokerModal()">🔑 Set My API Key</button>`)}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Broker Accounts</div><div class="value">${s.accounts || 0}</div><div class="sub">Saved API keys</div></div>
      <div class="kpi green"><div class="label">Connected</div><div class="value">${s.connected || 0}</div><div class="sub">Live Trading ON</div></div>
      <div class="kpi teal"><div class="label">Brokers Used</div><div class="value">${s.brokers || 0}</div><div class="sub">Different brokers</div></div>
      <div class="kpi amber"><div class="label">How it works</div><div class="value" style="font-size:13.5px;line-height:1.4">Save API Key → Toggle Live</div><div class="sub">Users save their own keys; Admin/SubAdmin can also manage clients</div></div>
    </div>
    <div class="card" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)">
        <div><b style="font-size:12.5px">Connected Broker / Demat Accounts</b> <span class="small muted">· ${items.length} saved</span></div>
        <span class="small muted">Users can save their own API keys &amp; toggle Live Trading; Admin/SubAdmin can also set keys for clients</span>
      </div>
      ${items.length ? `<div style="overflow:auto"><table class="tbl ab-tbl"><thead><tr><th>USER</th><th>BROKER</th><th>CLIENT ID / API KEY</th><th>STATUS</th><th>UPDATED</th><th>REDIRECT URL <span class="small muted" style="font-weight:500;text-transform:none;letter-spacing:0">(copy &amp; paste in broker app)</span></th><th>API GUIDE</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : `<div class="empty"><div class="ico">🔑</div><div class="t">No broker API keys saved yet</div><div class="s">Clients can save their own broker credentials from 🔑 Set API Key. Admin/SubAdmin can also assign keys using the button above.</div></div>`}
    </div>`;
  renderShell('#/admin/broker-info', html);
}


/* ========================================================================
   Strategy Engine Worker (Admin) + Positions & Orders (User)
   ======================================================================== */
function engStopTimer() { if (PAGE.eng && PAGE.eng.timer) { clearInterval(PAGE.eng.timer); PAGE.eng.timer = null; } }
async function pageEngineWorker() {
  engStopTimer();
  if (!PAGE.eng) PAGE.eng = { status: null, positions: [], orders: [], summary: {}, timer: null };
  PAGE.eng.timer = setInterval(() => {
    if (!location.hash.includes('/engine') || !state.token || !document.getElementById('eng-root')) { engStopTimer(); return; }
    engRefresh(true);
  }, 5000);
  await engRefresh(false);
}
async function engRefresh(silent) {
  const [st, pos, ord] = await Promise.all([api('/engine/status'), api('/positions'), api('/orders')]);
  if (!st || !st.Status) return;
  if (!PAGE.eng) PAGE.eng = { timer: null };
  PAGE.eng.status = st;
  PAGE.eng.positions = (pos && pos.Data) || [];
  PAGE.eng.summary = (pos && pos.summary) || {};
  PAGE.eng.orders = (ord && ord.Data) || [];
  if (silent && document.getElementById('eng-root')) document.getElementById('eng-root').innerHTML = engBodyHtml();
  else engPaint();
}
function engPaint() {
  const html = `${pageHead('Engine Worker', 'Strategy Engine', 'Live strategy execution worker — 42 strategies, mock/live broker orders, positions with live P&L & order responses', `<button class="btn btn-teal btn-sm" onclick="engRunNow()">▶ Run Cycle Now</button><button class="btn btn-outline btn-sm" onclick="engRefresh(false)">⟳ Refresh</button>`)}
    <div id="eng-root">${engBodyHtml()}</div>`;
  renderShell('#/admin/engine', html);
}
function engBodyHtml() {
  const e = PAGE.eng || {}; const st = e.status || {}; const s = e.summary || {};
  const positions = e.positions || []; const orders = e.orders || [];
  const open = positions.filter((p) => p.status === 'OPEN');
  const lr = st.last_result || {};
  const kpi = (cls, label, value, sub) => `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ''}</div></div>`;
  const posRows = open.map((p) => `<tr>
      <td>#${p.id}</td>
      <td><b>@${esc(p.username)}</b></td>
      <td><b>${esc(p.strategy_name)}</b><div class="small muted">${esc(p.strategy_family)}${p.group_name ? ' · ' + esc(p.group_name) : ''}</div></td>
      <td>${esc(p.symbol)}<div class="small muted">${esc(p.exchange)}</div></td>
      <td><span class="badge ${p.trade_type === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(p.trade_type)}</span></td>
      <td class="num">${fmtNum(p.qty, 0)}</td>
      <td class="num">${fmtNum(p.entry_price, 2)}</td>
      <td class="num"><b>${fmtNum(p.live_price, 2)}</b></td>
      <td class="num ${pnlCls(p.live_pnl)}">${fmtMoney(p.live_pnl)}<div class="small ${pnlCls(p.live_pnl)}">${Number(p.live_pnl_pct || 0) >= 0 ? '+' : ''}${Number(p.live_pnl_pct || 0).toFixed(2)}%</div></td>
      <td class="num small">T ${p.target ? fmtNum(p.target, 2) : '—'}<br>S ${p.sl ? fmtNum(p.sl, 2) : '—'}</td>
      <td><span class="badge ${String(p.execution_mode).startsWith('Live') ? 'badge-green' : 'badge-blue'}">${esc(p.execution_mode)}</span></td>
      <td class="nowrap small muted">${esc(shortDT(p.entry_time))}</td>
      <td class="nowrap"><button class="btn btn-danger-soft btn-xs" onclick="engClosePos(${p.id})">Square Off</button></td>
    </tr>`).join('');
  const ordRows = orders.slice(0, 25).map((o) => `<tr>
      <td>#${o.id}</td><td class="nowrap small muted">${esc(shortDT(o.created_at))}</td>
      <td><b>@${esc(o.username)}</b></td>
      <td>${esc(o.broker_name || '—')}<div class="small muted">${esc(o.broker_order_id || '')}</div></td>
      <td>${esc(o.symbol)}</td>
      <td><span class="badge ${o.transaction_type === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(o.transaction_type)}</span></td>
      <td class="num">${fmtNum(o.quantity, 0)}</td>
      <td class="num">${fmtNum(o.filled_price || o.price, 2)}</td>
      <td><span class="badge ${o.mode === 'LIVE' ? 'badge-green' : 'badge-indigo'}">${esc(o.mode)}</span></td>
      <td><span class="badge ${o.status === 'COMPLETE' ? 'badge-green' : 'badge-red'}">${esc(o.status)}</span></td>
      <td class="small muted">${esc(String(o.message || '').slice(0, 90))}${o.fallback_reason ? `<div class="small" style="color:#b45309">Fallback: ${esc(String(o.fallback_reason).slice(0, 80))}</div>` : ''}</td>
    </tr>`).join('');
  return `
    <div class="ai-banner ${st.last_error ? 'err' : (st.enabled ? 'ok' : 'warn')}" style="margin-bottom:14px">
      ${st.last_error ? '⚠ ' + esc(st.last_error) : (st.enabled ? '● <b>Strategy worker is ON</b>' : '⏸ <b>Strategy worker is OFF</b>')}
      · Market: <b>${st.market_open ? 'OPEN' : 'CLOSED'}</b> · IST ${esc(st.ist_time || '')}
      · Engine: <b>${st.strategy_engine ? esc(String(st.strategy_count || 0)) + ' strategies loaded' : 'unavailable'}</b>
      · Auto-runs every ~12s during market hours (09:15–15:30 IST); use <b>Run Cycle Now</b> for a forced cycle.
    </div>
    <div class="kpi-grid">
      ${kpi(st.enabled ? 'green' : 'amber', 'Worker', st.enabled ? 'ON' : 'OFF', `${st.cycles || 0} cycles · last ${esc(String(st.last_cycle || '—').slice(11, 19))}`)}
      ${kpi('blue', 'Active Scripts', st.active_scripts || 0, 'Enabled for trading')}
      ${kpi('teal', 'Open Positions', s.open_count || 0, `Unrealised ${fmtMoney(s.unrealised_pnl || 0)}`)}
      ${kpi((s.realised_today || 0) >= 0 ? 'green' : 'red', 'Closed Today', s.closed_today || 0, `Realised ${fmtMoney(s.realised_today || 0)}`)}
    </div>
    <div class="card mb-16">
      <div class="flex wrap gap-12 items-center justify-between">
        <div class="flex wrap gap-8 items-center">
          <button class="btn ${st.enabled ? 'btn-danger-soft' : 'btn-teal'} btn-sm" onclick="engToggle('enabled', ${st.enabled ? 'false' : 'true'})">${st.enabled ? '⏸ Stop Worker' : '▶ Start Worker'}</button>
          <button class="btn ${st.live_exec ? 'btn-danger-soft' : 'btn-outline'} btn-sm" onclick="engToggle('live_exec', ${st.live_exec ? 'false' : 'true'})">${st.live_exec ? '■ Live Order Routing: ON' : '▶ Live Order Routing: OFF (paper)'}</button>
          <button class="btn btn-teal btn-sm" onclick="engRunNow()">▶ Run Cycle Now</button>
        </div>
        <span class="small muted">Orders today: <b>${st.orders_today || 0}</b> · LIVE ${st.live_orders || 0} · Paper ${st.paper_orders || 0} · Adapters: ${(st.adapters || []).join(', ')}</span>
      </div>
      <div class="small muted" style="margin-top:9px;line-height:1.6">Live Order Routing sends orders through broker adapters (Angel One SmartAPI, Dhan, Zerodha Kite, Fyers, Upstox) only for scripts with <b>Trade Execution = Live Trade</b>, user <b>Live Trading ON</b> and a connected broker. If a broker token is missing or an order is rejected, the response is logged and the trade fills as paper (fallback). Last cycle: ${esc(lr.time || '—')} · entries ${lr.entries || 0} · exits ${lr.exits || 0}${lr.errors && lr.errors.length ? ' · errors: ' + esc(lr.errors.join('; ').slice(0, 160)) : ''}.</div>
    </div>
    <div class="card mb-16" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)">
        <div><b style="font-size:12.5px">Open Positions</b> <span class="small muted">· ${open.length} live (auto-refresh 5s)</span></div>
        <span class="small muted">Live P&amp;L is marked from the current market price · Square Off closes at market</span>
      </div>
      ${open.length ? `<div style="overflow:auto"><table class="tbl eng-tbl"><thead><tr><th>#</th><th>USER</th><th>STRATEGY</th><th>SYMBOL</th><th>TYPE</th><th class="num">QTY</th><th class="num">ENTRY</th><th class="num">LTP</th><th class="num">LIVE P&amp;L</th><th class="num">TARGET / SL</th><th>MODE</th><th>OPENED</th><th>ACTION</th></tr></thead><tbody>${posRows}</tbody></table></div>`
        : `<div class="empty"><div class="ico">📦</div><div class="t">No open positions</div><div class="s">Click “Run Cycle Now” (or wait for the market-hours worker) to open paper/live trades from active scripts.</div></div>`}
    </div>
    <div class="card" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)">
        <div><b style="font-size:12.5px">Orders &amp; Broker Responses</b> <span class="small muted">· latest ${Math.min(25, orders.length)} of ${orders.length}</span></div>
        <span class="small muted">Entry &amp; exit orders — LIVE (broker adapter) or PAPER (simulated fill)</span>
      </div>
      ${orders.length ? `<div style="overflow:auto"><table class="tbl eng-tbl"><thead><tr><th>#</th><th>TIME</th><th>USER</th><th>BROKER / ORDER ID</th><th>SYMBOL</th><th>SIDE</th><th class="num">QTY</th><th class="num">PRICE</th><th>MODE</th><th>STATUS</th><th>RESPONSE</th></tr></thead><tbody>${ordRows}</tbody></table></div>`
        : `<div class="empty"><div class="ico">🧾</div><div class="t">No orders yet</div></div>`}
    </div>`;
}
async function engRunNow() {
  const d = await api('/engine/run', 'POST', {});
  if (d && d.Status) {
    toast(d.message || 'Engine cycle started', 'success');
    setTimeout(() => { if (location.hash.includes('/engine')) engRefresh(true); }, 1500);
    setTimeout(() => { if (location.hash.includes('/engine')) engRefresh(true); }, 4200);
  } else toast((d && d.message) || 'Failed to start engine cycle', 'error');
}
async function engToggle(key, val) {
  const d = await api('/engine/config', 'PUT', { [key]: val });
  if (d && d.Status) { toast(d.message || 'Engine settings saved', 'success'); await engRefresh(false); }
  else toast((d && d.message) || 'Failed to save', 'error');
}
function engClosePos(id) {
  confirmDialog('Square off position?', 'Close this open position at the current market price?', async () => {
    const d = await api('/positions/close', 'POST', { id });
    if (d && d.Status) { toast(d.message || 'Position closed', 'success'); await engRefresh(true); }
    else toast((d && d.message) || 'Failed to close position', 'error');
  }, 'Square Off');
}

function istTodayStr() { const d = mktIstNow(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

/* ---- User: Positions & Orders ---- */
function posStopTimer() { if (PAGE.pos && PAGE.pos.timer) { clearInterval(PAGE.pos.timer); PAGE.pos.timer = null; } }
async function pagePositions() {
  posStopTimer();
  if (!PAGE.pos) PAGE.pos = { data: [], orders: [], summary: {}, timer: null };
  PAGE.pos.timer = setInterval(() => {
    if (!location.hash.includes('/positions') || !state.token || !document.getElementById('pos-root')) { posStopTimer(); return; }
    posRefresh(true);
  }, 4000);
  await posRefresh(false);
}
async function posRefresh(silent) {
  const [p, o] = await Promise.all([api('/positions'), api('/orders')]);
  if (!p || !p.Status) return;
  if (!PAGE.pos) PAGE.pos = { timer: null };
  PAGE.pos.data = p.Data || [];
  PAGE.pos.summary = p.summary || {};
  PAGE.pos.orders = (o && o.Data) || [];
  if (silent && document.getElementById('pos-root')) document.getElementById('pos-root').innerHTML = posBodyHtml();
  else posPaint();
}
function posPaint() {
  const html = `${pageHead('Positions & Orders', 'Positions', 'Open positions with live P&L, today\'s closed trades and broker order responses — auto-refresh every 4s', '<button class="btn btn-outline btn-sm" onclick="posRefresh(false)">⟳ Refresh</button>')}
    <div id="pos-root">${posBodyHtml()}</div>`;
  renderShell(location.hash, html);
}
function posBodyHtml() {
  const e = PAGE.pos || {}; const s = e.summary || {};
  const items = e.data || []; const orders = e.orders || [];
  const open = items.filter((p) => p.status === 'OPEN');
  const closed = items.filter((p) => p.status === 'CLOSED').slice(0, 20);
  const ordersToday = orders.filter((o) => String(o.created_at || '').slice(0, 10) === istTodayStr());
  const kpi = (cls, label, value, sub) => `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ''}</div></div>`;
  const openRows = open.map((p) => `<tr>
      <td><b>${esc(p.strategy_name)}</b><div class="small muted">${esc(p.strategy_family)}</div></td>
      <td>${esc(p.symbol)}</td>
      <td><span class="badge ${p.trade_type === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(p.trade_type)}</span></td>
      <td class="num">${fmtNum(p.qty, 0)}</td>
      <td class="num">${fmtNum(p.entry_price, 2)}</td>
      <td class="num"><b>${fmtNum(p.live_price, 2)}</b></td>
      <td class="num ${pnlCls(p.live_pnl)}">${fmtMoney(p.live_pnl)}<div class="small ${pnlCls(p.live_pnl)}">${Number(p.live_pnl_pct || 0) >= 0 ? '+' : ''}${Number(p.live_pnl_pct || 0).toFixed(2)}%</div></td>
      <td class="num small">T ${p.target ? fmtNum(p.target, 2) : '—'}<br>S ${p.sl ? fmtNum(p.sl, 2) : '—'}</td>
      <td><span class="badge ${String(p.execution_mode).startsWith('Live') ? 'badge-green' : 'badge-blue'}">${esc(p.execution_mode)}</span></td>
      <td class="nowrap small muted">${esc(shortDT(p.entry_time))}</td>
      <td class="nowrap"><button class="btn btn-danger-soft btn-xs" onclick="posSquareOff(${p.id})">Square Off</button></td>
    </tr>`).join('');
  const closedRows = closed.map((p) => `<tr>
      <td><b>${esc(p.strategy_name)}</b><div class="small muted">${esc(p.strategy_family)}</div></td>
      <td>${esc(p.symbol)}</td>
      <td><span class="badge ${p.trade_type === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(p.trade_type)}</span></td>
      <td class="num">${fmtNum(p.qty, 0)}</td>
      <td class="num">${fmtNum(p.entry_price, 2)}</td>
      <td class="num">${fmtNum(p.exit_price, 2)}</td>
      <td class="num ${pnlCls(p.pnl)}">${fmtMoney(p.pnl)}</td>
      <td><span class="badge ${String(p.exit_reason) === 'TARGET' ? 'badge-green' : String(p.exit_reason) === 'STOPLOSS' ? 'badge-red' : 'badge-gray'}">${esc(String(p.exit_reason || '—').replace('_', ' '))}</span></td>
      <td><span class="badge ${String(p.execution_mode).startsWith('Live') ? 'badge-green' : 'badge-blue'}">${esc(p.execution_mode)}</span></td>
      <td class="nowrap small muted">${esc(shortDT(p.exit_time))}</td>
    </tr>`).join('');
  const ordRows = orders.slice(0, 15).map((o) => `<tr>
      <td class="nowrap small muted">${esc(shortDT(o.created_at))}</td>
      <td>${esc(o.symbol)}</td>
      <td><span class="badge ${o.transaction_type === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(o.transaction_type)}</span></td>
      <td class="num">${fmtNum(o.quantity, 0)}</td>
      <td class="num">${fmtNum(o.filled_price || o.price, 2)}</td>
      <td><span class="badge ${o.mode === 'LIVE' ? 'badge-green' : 'badge-indigo'}">${esc(o.mode)}</span></td>
      <td><span class="badge ${o.status === 'COMPLETE' ? 'badge-green' : 'badge-red'}">${esc(o.status)}</span></td>
      <td class="small muted">${esc(o.broker_order_id || '—')}</td>
      <td class="small muted">${esc(String(o.message || '').slice(0, 80))}</td>
    </tr>`).join('');
  return `
    <div class="kpi-grid">
      ${kpi('blue', 'Open Positions', s.open_count || 0, 'Auto-managed by strategy engine')}
      ${kpi((s.unrealised_pnl || 0) >= 0 ? 'green' : 'red', 'Unrealised P&L', fmtMoney(s.unrealised_pnl || 0), 'Marked at live price')}
      ${kpi((s.realised_today || 0) >= 0 ? 'green' : 'red', 'Realised Today', fmtMoney(s.realised_today || 0), `${s.closed_today || 0} closed today`)}
      ${kpi('teal', 'Orders Today', ordersToday.length, `LIVE ${ordersToday.filter((o) => o.mode === 'LIVE').length} · Paper ${ordersToday.filter((o) => o.mode !== 'LIVE').length}`)}
    </div>
    <div class="card mb-16" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)">
        <div><b style="font-size:12.5px">Open Positions</b> <span class="small muted">· ${open.length} (auto-refresh 4s)</span></div>
        <span class="small muted">Trades are opened by active strategies — target / stop-loss / time exits are automated</span>
      </div>
      ${open.length ? `<div style="overflow:auto"><table class="tbl eng-tbl"><thead><tr><th>STRATEGY</th><th>SYMBOL</th><th>TYPE</th><th class="num">QTY</th><th class="num">ENTRY</th><th class="num">LTP</th><th class="num">LIVE P&amp;L</th><th class="num">TARGET / SL</th><th>MODE</th><th>OPENED</th><th>ACTION</th></tr></thead><tbody>${openRows}</tbody></table></div>`
        : `<div class="empty"><div class="ico">📦</div><div class="t">No open positions</div><div class="s">Positions appear here when your active strategies fire entries — closed trades are saved in Trade History.</div></div>`}
    </div>
    <div class="grid-2">
      <div class="card" style="padding:0;overflow:hidden">
        <div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Recently Closed</b><a class="small" href="#/user/tradehistory">Trade History →</a></div>
        ${closed.length ? `<div style="overflow:auto;max-height:460px"><table class="tbl eng-tbl"><thead><tr><th>STRATEGY</th><th>SYMBOL</th><th>TYPE</th><th class="num">QTY</th><th class="num">ENTRY</th><th class="num">EXIT</th><th class="num">P&amp;L</th><th>REASON</th><th>MODE</th><th>EXIT TIME</th></tr></thead><tbody>${closedRows}</tbody></table></div>`
          : '<div class="empty"><div class="t">No closed positions yet</div></div>'}
      </div>
      <div class="card" style="padding:0;overflow:hidden">
        <div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Orders &amp; Broker Responses</b><a class="small" href="#/user/traderesponse">Trade Response →</a></div>
        ${orders.length ? `<div style="overflow:auto;max-height:460px"><table class="tbl eng-tbl"><thead><tr><th>TIME</th><th>SYMBOL</th><th>SIDE</th><th class="num">QTY</th><th class="num">PRICE</th><th>MODE</th><th>STATUS</th><th>ORDER ID</th><th>RESPONSE</th></tr></thead><tbody>${ordRows}</tbody></table></div>`
          : '<div class="empty"><div class="ico">🧾</div><div class="t">No orders yet</div></div>'}
      </div>
    </div>`;
}
function posSquareOff(id) {
  confirmDialog('Square off position?', 'Close this open position at the current market price?', async () => {
    const d = await api('/positions/close', 'POST', { id });
    if (d && d.Status) { toast(d.message || 'Position closed', 'success'); await posRefresh(true); }
    else toast((d && d.message) || 'Failed to close position', 'error');
  }, 'Square Off');
}


/* ==========================================================================
   PLATFORM FEATURES (items 6-12): SuperAdmin, themes/branding, real option
   chain terminal, analytics, reconciliation, Q&A/bugs, advanced panels,
   reports/logs/SMTP/expiry alerts, permissions, exports.
   ========================================================================== */
function isAdminRole() { return ['admin', 'superadmin'].includes((state.user || {}).role); }
function isSuperRole() { return (state.user || {}).role === 'superadmin'; }
function escAttr(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }
function badgeForStatus(s) {
  const v = String(s || '').toLowerCase();
  if (['active', 'ok', 'completed', 'answered', 'resolved', 'sent', 'paid', 'on', 'live'].includes(v)) return 'badge-green';
  if (['expired', 'rejected', 'failed', 'error', 'closed', 'critical', 'stopped'].includes(v)) return 'badge-red';
  if (['pending', 'open', 'expiring', 'medium', 'in progress', 'paused', 'created'].includes(v)) return 'badge-amber';
  return 'badge-gray';
}

/* ---------------- Branding / themes ---------------- */
var THEME_FALLBACK = { Status: true, active: 'default', company_name: 'Aries India Research', logo_url: '', favicon_url: '', brand_color: '', themes: [
  { id: 'default', name: 'Default', desc: 'Aries teal & slate — original light panel', swatches: ['#0d9488', '#0891b2', '#f1f5f9', '#0f172a'] },
  { id: 'deepmind', name: 'DeepMind', desc: 'Dark navy with violet & cyan accents', swatches: ['#818cf8', '#22d3ee', '#0b1020', '#e5e7ff'] },
  { id: 'tradedesk', name: 'TradeDesk', desc: 'Bright broker-desk blue & white', swatches: ['#1d4ed8', '#0ea5e9', '#eef4fb', '#0b2545'] },
  { id: 'quantdesk', name: 'QuantDesk', desc: 'Dark terminal with emerald signals', swatches: ['#10b981', '#34d399', '#0a0f0d', '#e6f1ec'] },
] };
function currentBranding() {
  const b = state.branding || {};
  const fb = (typeof THEME_FALLBACK !== 'undefined' && THEME_FALLBACK && THEME_FALLBACK.themes) ? THEME_FALLBACK : { Status: true, active: 'default', company_name: 'Aries India Research', logo_url: '', favicon_url: '', brand_color: '', themes: [] };
  return { ...fb, ...b, active: (b.active && fb.themes.some((t) => t.id === b.active)) ? b.active : (b.active || 'default'),
    company_name: b.company_name || 'Aries India Research', themes: (b.themes && b.themes.length) ? b.themes : (fb.themes || []) };
}
function brandLogoHtml(b) {
  b = b || currentBranding();
  if (b.logo_url) return `<img src="${esc(b.logo_url)}" alt="logo">`;
  const nm = String(b.company_name || 'AR').trim();
  const ini = nm.split(/\s+/).length > 1 ? nm.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() : nm.slice(0, 2).toUpperCase();
  return esc(ini || 'AR');
}
function applyBranding(b) {
  const br = { ...THEME_FALLBACK, ...(b || {}) };
  const theme = (br.active && THEME_FALLBACK.themes.some((t) => t.id === br.active)) ? br.active : 'default';
  document.documentElement.setAttribute('data-theme', theme);
  if (br.brand_color) {
    document.documentElement.style.setProperty('--teal', br.brand_color);
    document.documentElement.style.setProperty('--teal-d', br.brand_color);
  } else {
    document.documentElement.style.removeProperty('--teal');
    document.documentElement.style.removeProperty('--teal-d');
  }
  try {
    let link = document.getElementById('brand-favicon');
    if (!link) { link = document.createElement('link'); link.id = 'brand-favicon'; link.rel = 'icon'; document.head.appendChild(link); }
    link.href = br.favicon_url || 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0d9488"/><text x="32" y="42" font-size="30" font-family="Arial" font-weight="bold" fill="#fff" text-anchor="middle">' + String(br.company_name || 'AR').slice(0, 1).toUpperCase() + '</text></svg>');
  } catch (e) { /* ignore */ }
  document.title = (br.company_name || 'Aries India Research') + ' — Strategy Automation Panel';
  document.querySelectorAll('[data-brand-name]').forEach((el) => { el.textContent = br.company_name || 'Aries India Research'; });
  document.querySelectorAll('[data-brand-logo]').forEach((el) => { el.innerHTML = brandLogoHtml(br); });
}
function refreshBrandTexts() {
  const b = currentBranding();
  applyBranding(b);
}
async function fetchBranding() {
  try {
    const r = await fetch('/backend/GetTheme');
    const d = await r.json();
    if (d && d.Status) { state.branding = d; try { localStorage.setItem('ap_branding', JSON.stringify(d)); } catch (e) {} applyBranding(d); }
  } catch (e) { /* ignore */ }
}
async function initBranding() {
  try { state.branding = JSON.parse(localStorage.getItem('ap_branding') || 'null') || null; } catch (e) { state.branding = null; }
  applyBranding(currentBranding());
  const p = fetchBranding();
  p.then(() => { if (!state.token && location.hash === '#/login' && document.getElementById('login-box')) { try { renderLogin(); } catch (e) { /* ignore */ } } else refreshBrandTexts(); }).catch(() => {});
  return p;
}

/* ---------------- Export helpers (PDF/XLSX server-side, PNG client canvas) ---------------- */
function downloadBlob(blob, filename) {
  const a = document.createElement('a'); const url = URL.createObjectURL(blob);
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function exportReportFile(body, filename) {
  try {
    const res = await fetch('/backend/export', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + state.token }, body: JSON.stringify(body) });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || ct.includes('application/json')) {
      let msg = 'Export failed';
      try { const j = await res.json(); msg = j.message || msg; } catch (e) { /* ignore */ }
      toast(msg, 'error'); return;
    }
    const blob = await res.blob();
    const cd = res.headers.get('content-disposition') || '';
    const m = cd.match(/filename="?([^";]+)"?/); if (m && m[1]) filename = m[1];
    downloadBlob(blob, filename); toast('Exported ' + filename, 'success');
  } catch (e) { toast('Export failed: ' + (e.message || e), 'error'); }
}
function pngWrapText(ctx, text, maxW) {
  const out = [];
  String(text ?? '').split('\n').forEach((raw) => {
    if (!raw) { out.push(''); return; }
    let line = '';
    for (const ch of raw) {
      if (ctx.measureText(line + ch).width > maxW && line) { out.push(line); line = ch; } else line += ch;
    }
    out.push(line);
  });
  return out;
}
function exportPng(title, subtitle, lines, filename) {
  try {
    const W = 1240, padX = 44, top = 34, headH = subtitle ? 108 : 86, lineH = 22, maxW = W - padX * 2;
    const meas = document.createElement('canvas').getContext('2d');
    meas.font = '13.5px Consolas, monospace';
    const wrapped = [];
    (lines || []).slice(0, 900).forEach((ln) => { pngWrapText(meas, ln, maxW).forEach((x) => wrapped.push(x)); });
    const H = Math.min(16000, headH + Math.max(1, wrapped.length) * lineH + 58);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, W, headH); g.addColorStop(0, '#07111f'); g.addColorStop(0.6, '#0d2b4a'); g.addColorStop(1, '#0b4a63');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, headH);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 25px Segoe UI, Arial'; ctx.fillText(String(title || 'Report').slice(0, 80), padX, 48);
    if (subtitle) { ctx.fillStyle = '#7dd3fc'; ctx.font = '13px Segoe UI, Arial'; ctx.fillText(String(subtitle).slice(0, 150), padX, 74); }
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.font = '11.5px Segoe UI, Arial';
    ctx.fillText('Generated ' + new Date().toLocaleString('en-IN') + ' · Aries India Research', padX, headH - 14);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, headH, W, H - headH);
    let y = headH + 30; let n = 0;
    for (const ln of wrapped) {
      if (y > H - 26) break;
      const isHead = /^#{1,2}\s/.test(ln) || /^[A-Z][A-Z0-9 &/_-]{3,}$/.test(ln.trim()) && ln.length < 70 && !ln.includes(' | ');
      if (isHead) { ctx.fillStyle = '#0f766e'; ctx.font = 'bold 15px Segoe UI, Arial'; } else { ctx.fillStyle = '#0f172a'; ctx.font = '13.5px Consolas, Consolas, monospace'; }
      ctx.fillText(ln.replace(/^#{1,2}\s/, ''), padX, y); y += lineH; n++;
      if (n % 2 === 0 && !isHead) { /* keep readable */ }
    }
    ctx.fillStyle = '#64748b'; ctx.font = '11px Segoe UI, Arial'; ctx.fillText('Aries India Research · exported report', padX, H - 16);
    cv.toBlob((blob) => { if (blob) { downloadBlob(blob, filename || 'report.png'); toast('PNG exported', 'success'); } else toast('PNG export failed', 'error'); }, 'image/png');
  } catch (e) { toast('PNG export failed: ' + (e.message || e), 'error'); }
}

/* ---------------- Small chart helpers ---------------- */
function anSignedBars(items, labelKey, valueKey, suffix = '') {
  if (!items || !items.length) return '<div class="empty small">No data for this period</div>';
  const vals = items.map((x) => Number(x[valueKey]) || 0);
  const maxAbs = Math.max(1, ...vals.map((v) => Math.abs(v)));
  return `<div class="bar-chart an-bars">${items.map((x) => {
    const v = Number(x[valueKey]) || 0;
    const lbl = String(x[labelKey] ?? '');
    return `<div class="bar-col" title="${esc(lbl)}: ${fmtNum(v, 2)}${suffix}"><div class="bar-val ${v >= 0 ? 'pnl-pos' : 'pnl-neg'}" style="font-size:9.5px">${v >= 0 ? '+' : ''}${Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + 'K' : Math.round(v)}</div><div class="bar ${v >= 0 ? 'pos' : 'neg'}" style="height:${Math.max(4, Math.round(Math.abs(v) / maxAbs * 105))}px"></div><div class="bar-lbl">${esc(lbl.length > 7 ? lbl.slice(5) : lbl)}</div></div>`;
  }).join('')}</div>`;
}
function anFlowBars(items, labelKey, valueKey) {
  if (!items || !items.length) return '<div class="empty small">No data for this period</div>';
  const maxV = Math.max(1, ...items.map((x) => Number(x[valueKey]) || 0));
  return `<div class="bar-chart an-bars">${items.map((x) => {
    const v = Number(x[valueKey]) || 0; const lbl = String(x[labelKey] ?? '');
    return `<div class="bar-col" title="${esc(lbl)}: ${fmtMoney(v)}"><div class="bar-val" style="font-size:9.5px">${v >= 1000 ? '₹' + (v / 1000).toFixed(1) + 'K' : '₹' + Math.round(v)}</div><div class="bar pos" style="height:${Math.max(4, Math.round(v / maxV * 105))}px;background:linear-gradient(180deg,#0d9488,#0891b2)"></div><div class="bar-lbl">${esc(lbl.length > 7 ? lbl.slice(2) : lbl)}</div></div>`;
  }).join('')}</div>`;
}
async function exportGenericTable(title, columns, rows, format) {
  if (!rows || !rows.length) { toast('No rows to export', 'warn'); return; }
  const safe = String(title).replace(/[^A-Za-z0-9]+/g, '_').slice(0, 40);
  if (format === 'csv') {
    const csv = [columns, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), safe + '.csv'); toast('CSV exported', 'success'); return;
  }
  if (format === 'png') {
    const lines = [columns.join(' | ')].concat(rows.map((r) => r.map((v) => String(v ?? '')).join(' | ')));
    exportPng(title, rows.length + ' rows', lines, safe + '.png'); return;
  }
  exportReportFile({ type: 'rows', format, title, subtitle: rows.length + ' rows', columns, rows }, safe + '.' + format);
}

/* ---------------- Broker JSON modal (shared) ---------------- */
function trJsonHtml(r) {
  const orderJson = { nOrdNo: r.nOrdNo || r.nord_no || r.order_no, stat: r.stat || r.status_text, stCode: r.stCode || String(r.st_code || r.status_code || ''), Orderdetail: r.Orderdetail || r.order_detail || '', Response: r.Response || r.response_json || null, ExitResponse: r.ExitResponse || null };
  return `<div class="small muted" style="margin-bottom:6px;font-weight:700;letter-spacing:.4px">BROKER ORDER JSON (nOrdNo · stat · stCode · Orderdetail · Response · ExitResponse)</div>
    <pre class="json-pre">${esc(JSON.stringify(orderJson, null, 2))}</pre>
    ${r.ExitResponse ? `<div class="small muted" style="margin:10px 0 6px;font-weight:700;letter-spacing:.4px">EXIT RESPONSE</div><pre class="json-pre">${esc(JSON.stringify(r.ExitResponse, null, 2))}</pre>` : ''}`;
}
function openBrokerJsonModal(idx, store) {
  const arr = (store === 'sa' ? PAGE.saBr : PAGE.trData) || [];
  const r = arr[idx]; if (!r) return;
  openModal({ size: 'modal-lg', title: `🧾 Broker Response JSON — #${esc(r.nOrdNo || r.order_no || '')}`, body: trJsonHtml(r), footer: '<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button>' });
}

/* ==========================================================================
   SUPERADMIN PANEL
   ========================================================================== */
const SA_LINKS = [
  ['#/superadmin/admins', '👤', 'Manage Admins', 'Create / edit / delete admin & subadmin accounts'],
  ['#/superadmin/offers', '🎁', 'Admin Offers', 'Reseller offer codes & discounts'],
  ['#/superadmin/amounts', '💰', 'All Amount Details', 'Payments, plan requests & wallet ledger'],
  ['#/superadmin/panels', '▦', 'All Panel Count', 'Panels by plan, segment & limits'],
  ['#/superadmin/client-update', '✏️', 'Update Client Details', 'Quick edit plan, service end, wallet'],
  ['#/superadmin/broker-responses', '🧾', 'Broker Response', 'All broker order JSON responses'],
  ['#/superadmin/api-info', '🔌', 'API Create Info', 'Reseller API keys & endpoint docs'],
  ['#/broker-guides', '📘', 'Broker Guides', 'All 12 broker demat connection guides + PDFs'],
  ['#/superadmin/permissions', '🛡', 'Admin Permissions', 'Per-module view/edit access matrix'],
  ['#/admin/branding', '🎨', 'Branding & Themes', '4 themes, logo, favicon, company'],
  ['#/admin/system', '⚙', 'System & SMTP', 'SMTP, expiry alerts, email log'],
  ['#/admin/analytics', '📊', 'Trade Analytics', 'Revenue, equity, drawdown, reports'],
  ['#/admin/reports', '🗂', 'Reports & Logs', 'Client activity, user logs, services'],
];
async function pageSuperDashboard() {
  const [d, n] = await Promise.all([api('/superadmin/overview'), api('/notifications')]);
  if (!d || !d.Status) return;
  const k = (cls, label, value, sub) => `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ''}</div></div>`;
  const exp = (n && n.expiring) || [];
  const html = `
    ${pageHead('SuperAdmin Console', 'SuperAdmin', 'Reseller control centre — manage admins, offers, amounts, panels, permissions, branding and platform settings', `<span class="badge badge-teal">SuperAdmin</span><a class="btn btn-outline btn-sm" href="#/admin/analytics">📊 Analytics</a>`)}
    ${exp.length ? `<div class="ai-banner warn mb-16" style="cursor:pointer" onclick="location.hash='#/admin/reports'">⏰ <b>${exp.length} client subscription${exp.length === 1 ? '' : 's'} expiring within ${n.days} day(s):</b> ${exp.map((x) => `${esc(x.username)} (${x.days_left}d)`).join(' · ')} — click to open Reports &amp; Expiry Alerts</div>` : ''}
    <div class="kpi-grid">
      ${k('blue', 'Admins', d.admins_count, 'Full admin accounts')}
      ${k('indigo', 'SubAdmins', d.subadmins_count, 'Reseller subadmins')}
      ${k('teal', 'Clients', d.clients, `${d.active_clients} active · ${d.expired_clients} expired`)}
      ${k('green', 'Booked Revenue', fmtMoney(d.booked_revenue), `Collected ${fmtMoney(d.collected_revenue)}`)}
      ${k('amber', 'Pending', (d.pending_requests || 0) + (d.pending_payments || 0), `${d.pending_requests} plan requests · ${d.pending_payments} payments`)}
      ${k('blue', 'Panels', d.panels, `${d.active_offers} active offers`)}
      ${k('teal', 'Trades', d.total_trades, `Net P&L ${fmtMoney(d.total_pnl)}`)}
      ${k('green', 'Orders / Positions', d.orders, `${d.open_positions} open positions`)}
    </div>
    <div class="card mb-16"><div class="card-title">Reseller Control</div>
      <div class="sa-links">${SA_LINKS.map((x) => `<a href="${x[0]}" class="sa-link"><span class="ico">${x[1]}</span><span><b>${x[2]}</b><small>${x[3]}</small></span></a>`).join('')}</div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-title">Staff Accounts <span class="sub">Admins, subadmins &amp; SuperAdmin</span></div>
        <div style="overflow:auto"><table class="tbl"><thead><tr><th>USERNAME</th><th>NAME</th><th>ROLE</th><th>CONTACT</th><th>CREATED</th></tr></thead><tbody>
          ${(d.staff || []).map((s) => `<tr><td><b>@${esc(s.username)}</b></td><td>${esc(s.name || '')}</td><td><span class="badge ${s.role === 'superadmin' ? 'badge-indigo' : s.role === 'admin' ? 'badge-teal' : 'badge-blue'}">${esc(s.role)}</span></td><td class="small muted">${esc(s.email || '—')}<br>${esc(s.phone || '')}</td><td class="nowrap small">${esc(shortDT(s.created_at))}</td></tr>`).join('')}
        </tbody></table></div></div>
      <div class="card"><div class="card-title">Recent Activity <span class="sub">Latest platform actions</span></div>
        <div style="overflow:auto;max-height:360px"><table class="tbl"><thead><tr><th>USER / ROLE</th><th>ACTION</th><th>TIME</th></tr></thead><tbody>
          ${(d.recent_activity || []).map((a) => `<tr><td><b>${esc(a.user)}</b><div class="small muted">${esc(a.role)}</div></td><td>${esc(a.action)}</td><td class="nowrap small muted">${esc(shortDT(a.created_at))}</td></tr>`).join('')}
        </tbody></table></div></div>
    </div>`;
  renderShell('#/superadmin/dashboard', html);
}

async function pageSuperAdmins() {
  const d = await api('/superadmin/admins'); if (!d || !d.Status) return;
  PAGE.saAdmins = d.Data || [];
  const rows = PAGE.saAdmins.map((a) => `<tr>
    <td><b>@${esc(a.username)}</b><div class="small muted">${esc(a.name || '')}</div></td>
    <td><span class="badge ${a.role === 'superadmin' ? 'badge-indigo' : a.role === 'admin' ? 'badge-teal' : 'badge-blue'}">${esc(a.role)}</span></td>
    <td class="small">${esc(a.email || '—')}<br>${esc(a.phone || '')}</td>
    <td class="num">${a.role === 'subadmin' ? a.assigned_clients : '—'}</td>
    <td class="num">${a.restricted_permissions || 0}</td><td class="num">${a.api_keys || 0}</td>
    <td class="small muted nowrap">${esc(shortDT(a.created_at))}</td>
    <td class="nowrap">${a.role === 'superadmin' ? '<span class="small muted">Protected</span>' : `<button class="btn btn-outline btn-xs" onclick="openAdminModal(${a.id})">Edit</button> <button class="btn btn-danger-soft btn-xs" onclick="saDeleteAdmin(${a.id}, '${escAttr(a.username)}')">Delete</button>`}</td>
  </tr>`).join('');
  const html = `${pageHead('Manage Admins', 'Manage Admins', 'Create and manage Admin and SubAdmin accounts. Give each account a SuperAdmin, Admin or SubAdmin role, reset passwords and control reseller access.', '<button class="btn btn-teal btn-sm" onclick="openAdminModal()">+ Add Admin</button>')}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Total Staff</div><div class="value">${PAGE.saAdmins.length}</div><div class="sub">Admin + SubAdmin + SuperAdmin</div></div>
      <div class="kpi teal"><div class="label">Admins</div><div class="value">${PAGE.saAdmins.filter((a) => a.role === 'admin').length}</div><div class="sub">Full admin accounts</div></div>
      <div class="kpi indigo"><div class="label">SubAdmins</div><div class="value">${PAGE.saAdmins.filter((a) => a.role === 'subadmin').length}</div><div class="sub">Reseller accounts</div></div>
      <div class="kpi amber"><div class="label">SuperAdmin</div><div class="value">${PAGE.saAdmins.filter((a) => a.role === 'superadmin').length}</div><div class="sub">Protected owner account</div></div>
    </div>
    <div class="card mb-12" style="padding:12px 14px"><div class="sb-search"><span class="ico">🔍</span><input placeholder="Search admin username, role, email..." oninput="filterRows(this.value, '#sa-admins-tbody')"></div></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>ACCOUNT</th><th>ROLE</th><th>CONTACT</th><th class="num">CLIENTS</th><th class="num">RESTRICTED MODULES</th><th class="num">API KEYS</th><th>CREATED</th><th>ACTIONS</th></tr></thead>
      <tbody id="sa-admins-tbody">${rows || '<tr><td colspan="8"><div class="empty"><div class="t">No admin accounts</div></div></td></tr>'}</tbody></table></div>`;
  renderShell('#/superadmin/admins', html);
}
function openAdminModal(id) {
  const a = (PAGE.saAdmins || []).find((x) => x.id === id) || null;
  openModal({
    size: 'modal-lg', title: a ? `✏️ Edit ${a.role} — @${esc(a.username)}` : '➕ Add Admin / SubAdmin',
    body: `<form id="sa-admin-form" class="form-grid" onsubmit="return false">
      ${field('Role *', sel('role', [['admin', 'Admin — full panel access'], ['subadmin', 'SubAdmin — manages own clients']], a ? a.role : 'admin'))}
      ${field('Username *', inp('username', a ? a.username : '', 'text', a ? 'disabled' : 'placeholder="e.g. reseller_ravi"'))}
      ${field('Full Name', inp('name', a ? a.name : '', 'text', 'placeholder="Display name"'))}
      ${field('Password ' + (a ? '(leave blank to keep)' : '*'), inp('password', '', 'password', 'placeholder="Min 4 characters"'))}
      ${field('Email', inp('email', a ? a.email : '', 'email'))}
      ${field('Phone', inp('phone', a ? a.phone : '', 'text'))}
      <div class="span2 small muted">${a ? 'Updating the password signs this account out of its current session.' : 'New admin accounts can sign in immediately. Use Admin Permissions to restrict modules per account.'}</div>
    </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveAdminAccount(${id || 'null'})">${a ? 'Save Changes' : 'Create Account'}</button>`,
  });
}
async function saveAdminAccount(id) {
  const f = readForm('#sa-admin-form');
  const body = { role: f.role, name: f.name, email: f.email, phone: f.phone };
  if (id) { body.id = id; if (f.password) body.password = f.password; }
  else { body.username = f.username; body.password = f.password; }
  const d = await api('/superadmin/admins', 'POST', body);
  if (d && d.Status) { toast(d.message || 'Saved', 'success'); closeModal(); await pageSuperAdmins(); }
  else toast((d && d.message) || 'Failed to save admin', 'error');
}
function saDeleteAdmin(id, username) {
  confirmDialog('Delete admin account?', `Delete <b>@${esc(username)}</b>? Its sessions and API keys are revoked. This cannot be undone.`, async () => {
    const d = await api('/superadmin/admins/' + id, 'DELETE');
    if (d && d.Status) { toast(d.message || 'Deleted', 'success'); await pageSuperAdmins(); }
    else toast((d && d.message) || 'Delete failed', 'error');
  }, 'Delete Account');
}

async function pageSuperAmounts() {
  const d = await api('/superadmin/amounts'); if (!d || !d.Status) return;
  const s = d.summary || {};
  PAGE.saAmounts = d;
  let trq = [];
  try { const t = await api('/account/transaction-requests/all'); trq = (t && t.Data) || []; } catch (e) { trq = []; }
  PAGE.saTxReqs = trq;
  const trqRows = trq.map((r) => `<tr><td>#${r.id}</td><td class="nowrap small">${esc(shortDT(r.created_at))}</td><td><b>@${esc(r.username)}</b><div class="small muted">${esc(r.user_name || '')}</div></td><td><span class="badge badge-gray">${esc(r.request_type)}</span></td><td class="num">${r.amount ? fmtMoney(r.amount) : '—'}</td><td class="small">${esc(r.note || '—')}</td><td><span class="badge ${badgeForStatus(r.status)}">${esc(r.status)}</span><div class="small muted">${esc(r.review_note || '')}</div></td><td class="nowrap">${r.status === 'Pending' ? `<button class="btn btn-teal btn-xs" onclick="saReviewTx(${r.id},'Approved')">Approve</button> <button class="btn btn-danger-soft btn-xs" onclick="saReviewTx(${r.id},'Rejected')">Reject</button>` : '<span class="small muted">—</span>'}</td></tr>`).join('');
  const trqHtml = `<div class="card mb-16" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Client Transaction Requests</b><span class="small muted">${trq.filter((r) => r.status === 'Pending').length} pending of ${trq.length}</span></div>${trqRows ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>DATE</th><th>CLIENT</th><th>TYPE</th><th class="num">AMOUNT</th><th>NOTE</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>${trqRows}</tbody></table></div>` : '<div class="empty"><div class="t">No client transaction requests</div></div>'}</div>`;
  const k = (cls, label, value, sub) => `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ''}</div></div>`;
  const payRows = (d.payments || []).map((p) => `<tr><td>#${p.id}</td><td><b>@${esc(p.username)}</b></td><td>${esc(p.plan_name || '—')}</td><td class="num">${fmtMoney(p.amount)}</td><td><span class="badge badge-gray">${esc(p.gateway || '—')}</span></td><td class="mono small">${esc(p.gateway_order_id || '—')}</td><td class="mono small">${esc(p.gateway_payment_id || '—')}</td><td><span class="badge ${badgeForStatus(p.status)}">${esc(p.status)}</span></td><td class="nowrap small muted">${esc(shortDT(p.created_at))}</td></tr>`).join('');
  const reqRows = (d.plan_requests || []).map((r) => `<tr><td>#${r.id}</td><td><b>@${esc(r.username)}</b></td><td>${esc((d.plans || []).find((p) => p.id === r.plan_id)?.name || ('Plan #' + r.plan_id))}</td><td><span class="badge ${badgeForStatus(r.status)}">${esc(r.status)}</span></td><td class="small">${esc(r.note || '—')}</td><td class="small">${esc(r.review_note || '—')}</td><td class="nowrap small muted">${esc(shortDT(r.created_at))}</td></tr>`).join('');
  const wRows = (d.wallet_transactions || []).slice(0, 80).map((w) => `<tr><td>#${w.id}</td><td class="nowrap small muted">${esc(shortDT(w.created_at))}</td><td><b>@${esc(w.username)}</b><div class="small muted">${esc(w.user_role || w.user_name || '')}</div></td><td class="num ${Number(w.amount) >= 0 ? 'pnl-pos' : 'pnl-neg'}">${Number(w.amount) >= 0 ? '+' : ''}${fmtMoney(w.amount)}</td><td class="small">${esc(w.note || '')}</td></tr>`).join('');
  const html = `${pageHead('All Amount Details', 'All Amount Details', 'Every payment, plan request and wallet movement across all admins, subadmins and reseller clients', '<a class="btn btn-outline btn-sm" href="#/admin/analytics">📊 Revenue Analytics</a>')}
    <div class="kpi-grid">
      ${k('green', 'Collected Payments', fmtMoney(s.collected), `${s.paid_count || 0} paid transactions`)}
      ${k('teal', 'Booked Revenue', fmtMoney(s.booked_revenue), 'Active subscriptions (plan value)')}
      ${k('blue', 'Wallet Net', fmtMoney(s.wallet_net), `Credit ${fmtMoney(s.wallet_credit)} · Debit ${fmtMoney(s.wallet_debit)}`)}
      ${k('amber', 'Pending', s.pending_requests || 0, `Plan requests · ${s.pending_payments || 0} pending payments · ${s.failed_payments || 0} failed`)}
    </div>
    <div class="grid-2 mb-16">
      <div class="card"><div class="card-title">Monthly Collected Revenue <span class="sub">Gateway/UPI payments marked PAID</span></div>
        ${anFlowBars((d.monthly_collected || []).map((m) => ({ month: m.month, amount: m.amount })), 'month', 'amount')}
        <div class="small muted" style="margin-top:8px">No payment rows yet? Revenue also appears as <b>Booked Revenue</b> from active client plans. Razorpay/UPI payments are recorded automatically once configured in Plans → Payment Settings.</div></div>
      <div class="card"><div class="card-title">Admin Offers Snapshot <span class="sub">${s.offers_active || 0} active</span></div>
        <div style="overflow:auto"><table class="tbl"><thead><tr><th>CODE</th><th>OFFER</th><th class="num">DISCOUNT</th><th>VALID TILL</th><th>STATUS</th></tr></thead><tbody>
          ${(d.offers || []).map((o) => `<tr><td class="mono"><b>${esc(o.code)}</b></td><td>${esc(o.title)}</td><td class="num">${Number(o.discount_pct)}%</td><td>${esc(o.valid_till || '—')}</td><td><span class="badge ${badgeForStatus(o.computed_status || o.status)}">${esc(o.computed_status || o.status)}</span></td></tr>`).join('') || '<tr><td colspan="5"><div class="empty"><div class="t">No admin offers</div></div></td></tr>'}
        </tbody></table></div><div style="margin-top:8px"><a class="small" href="#/superadmin/offers">Manage Admin Offers →</a></div></div>
    </div>
    <div class="card mb-16" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Payments</b><span class="small muted">${(d.payments || []).length} records</span></div>
      ${payRows ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>USER</th><th>PLAN</th><th class="num">AMOUNT</th><th>GATEWAY</th><th>ORDER ID</th><th>PAYMENT ID</th><th>STATUS</th><th>TIME</th></tr></thead><tbody>${payRows}</tbody></table></div>` : '<div class="empty"><div class="ico">💳</div><div class="t">No payments recorded yet</div><div class="s">Payments appear here after Razorpay checkout or admin-marked plan payments.</div></div>'}</div>
    <div class="grid-2">
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Plan Requests</b><span class="small muted">${(d.plan_requests || []).length} requests</span></div>
        <div style="overflow:auto;max-height:360px"><table class="tbl"><thead><tr><th>#</th><th>USER</th><th>PLAN</th><th>STATUS</th><th>NOTE</th><th>REVIEW</th><th>TIME</th></tr></thead><tbody>${reqRows || '<tr><td colspan="7"><div class="empty"><div class="t">No plan requests</div></div></td></tr>'}</tbody></table></div></div>
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Wallet Transactions</b><span class="small muted">latest ${Math.min(80, (d.wallet_transactions || []).length)}</span></div>
        <div style="overflow:auto;max-height:360px"><table class="tbl"><thead><tr><th>#</th><th>TIME</th><th>USER</th><th class="num">AMOUNT</th><th>NOTE</th></tr></thead><tbody>${wRows || '<tr><td colspan="5"><div class="empty"><div class="t">No wallet transactions</div></div></td></tr>'}</tbody></table></div></div>
    </div>
    ${trqHtml}`;
  renderShell('#/superadmin/amounts', html);
}
async function saReviewTx(id, status) {
  let note = '';
  if (status === 'Rejected') { note = (window.prompt('Reason for rejection (optional):', '') || ''); }
  const d = await api('/transaction-requests/review', 'PUT', { id, status, review_note: note });
  if (d && d.Status) { toast(d.message || 'Request updated', 'success'); await pageSuperAmounts(); } else toast((d && d.message) || 'Failed to review request', 'error');
}

async function pageSuperOffers() {
  const [d, pl] = await Promise.all([api('/superadmin/offers'), api('/plans')]);
  if (!d || !d.Status) return;
  PAGE.saOffers = d.Data || []; PAGE.saPlans = (pl && (pl.Data || pl.plans)) || [];
  const list = PAGE.saOffers;
  const active = list.filter((o) => o.computed_status === 'Active').length;
  const rows = list.map((o) => `<tr>
    <td><span class="mono badge badge-gray" style="font-size:12px">${esc(o.code)}</span></td>
    <td><b>${esc(o.title)}</b><div class="small muted">${esc(o.notes || '')}</div></td>
    <td class="num"><b>${Number(o.discount_pct)}%</b></td>
    <td>${esc(o.plan_name || o.applies_to || 'All Plans')}</td>
    <td class="nowrap">${esc(o.valid_till || '—')}</td>
    <td><span class="badge ${badgeForStatus(o.computed_status || o.status)}">${esc(o.computed_status || o.status)}</span></td>
    <td class="small muted">${esc(o.created_by || '—')}<div>${esc(shortDT(o.created_at))}</div></td>
    <td class="nowrap"><button class="btn btn-outline btn-xs" onclick="openOfferModal(${o.id})">Edit</button> <button class="btn btn-danger-soft btn-xs" onclick="deleteOffer(${o.id}, '${escAttr(o.code)}')">Delete</button></td>
  </tr>`).join('');
  const html = `${pageHead('Admin Offers', 'Admin Offers', 'SuperAdmin offer codes & partner discounts for reseller admins and their clients', '<button class="btn btn-teal btn-sm" onclick="openOfferModal()">+ Add Offer</button>')}
    <div class="kpi-grid">
      <div class="kpi green"><div class="label">Active Offers</div><div class="value">${active}</div><div class="sub">Redeemable now</div></div>
      <div class="kpi amber"><div class="label">Expired</div><div class="value">${list.filter((o) => o.computed_status === 'Expired').length}</div><div class="sub">Past valid date</div></div>
      <div class="kpi blue"><div class="label">Total Offers</div><div class="value">${list.length}</div><div class="sub">All offer codes</div></div>
      <div class="kpi teal"><div class="label">Avg Discount</div><div class="value">${list.length ? Math.round(list.reduce((a, o) => a + Number(o.discount_pct || 0), 0) / list.length) : 0}%</div><div class="sub">Across all offers</div></div>
    </div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>CODE</th><th>OFFER</th><th class="num">DISCOUNT</th><th>PLAN / APPLIES TO</th><th>VALID TILL</th><th>STATUS</th><th>CREATED BY</th><th>ACTIONS</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="8"><div class="empty"><div class="ico">🎁</div><div class="t">No admin offers yet</div><div class="s">Create offer codes for your reseller admins and campaigns.</div></div></td></tr>'}</tbody></table></div>`;
  renderShell('#/superadmin/offers', html);
}
function openOfferModal(id) {
  const o = (PAGE.saOffers || []).find((x) => x.id === id) || null;
  const planOpts = [['', 'All Plans / No specific plan'], ...(PAGE.saPlans || []).map((p) => [p.id, `${p.name} — ${fmtMoney(p.price)}`])];
  openModal({
    size: 'modal-lg', title: o ? `✏️ Edit Admin Offer — ${esc(o.code)}` : '➕ Add Admin Offer',
    body: `<form id="sa-offer-form" class="form-grid" onsubmit="return false">
      ${field('Offer Title *', inp('title', o ? o.title : '', 'text', 'placeholder="e.g. Year End Premium Offer"'), 'span2')}
      ${field('Coupon / Offer Code *', inp('code', o ? o.code : '', 'text', 'placeholder="e.g. YEAREND20" oninput="this.value=this.value.toUpperCase().replace(/\\s+/g,\'\')"'))}
      ${field('Discount % *', inp('discount_pct', o ? o.discount_pct : 10, 'number', 'min="1" max="100" step="0.5"'))}
      ${field('Plan (optional)', sel('plan_id', planOpts, o && o.plan_id ? o.plan_id : ''))}
      ${field('Valid Till', inp('valid_till', o ? o.valid_till : '2027-03-31', 'date'))}
      ${field('Status', sel('status', ['Active', 'Paused'], o ? o.status : 'Active'))}
      ${field('Applies To', inp('applies_to', o ? o.applies_to : '', 'text', 'placeholder="e.g. Live Account"'))}
      ${field('Notes', inp('notes', o ? o.notes : '', 'text', 'placeholder="Internal note"'), 'span2')}
    </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveOffer(${id || 'null'})">${o ? 'Save Offer' : 'Create Offer'}</button>`,
  });
}
async function saveOffer(id) {
  const f = readForm('#sa-offer-form');
  const body = { title: f.title, code: f.code, discount_pct: Number(f.discount_pct), plan_id: f.plan_id ? Number(f.plan_id) : null, valid_till: f.valid_till, status: f.status, applies_to: f.applies_to, notes: f.notes };
  if (id) body.id = id;
  const d = await api('/superadmin/offers', 'POST', body);
  if (d && d.Status) { toast(d.message || 'Saved', 'success'); closeModal(); await pageSuperOffers(); }
  else toast((d && d.message) || 'Failed to save offer', 'error');
}
function deleteOffer(id, code) {
  confirmDialog('Delete admin offer?', `Remove offer code <b>${esc(code)}</b> permanently?`, async () => {
    const d = await api('/superadmin/offers/' + id, 'DELETE');
    if (d && d.Status) { toast(d.message || 'Deleted', 'success'); await pageSuperOffers(); } else toast((d && d.message) || 'Delete failed', 'error');
  }, 'Delete Offer');
}

async function pageSuperBrokerResponses() {
  const d = await api('/superadmin/broker-responses'); if (!d || !d.Status) return;
  PAGE.saBr = d.Data || []; const s = d.summary || {};
  const rows = PAGE.saBr.map((r, i) => `<tr data-search="${esc((r.nOrdNo + ' ' + r.username + ' ' + r.symbol + ' ' + r.strategy + ' ' + r.stat + ' ' + r.message).toLowerCase())}">
    <td>${i + 1}</td><td><span class="mono"><b>${esc(r.nOrdNo)}</b></span></td>
    <td><span class="badge ${r.stat === 'Ok' ? 'badge-green' : 'badge-red'}">${esc(r.stat)}</span> <span class="small muted">${esc(r.stCode)}</span></td>
    <td><b>@${esc(r.username)}</b></td><td>${esc(r.strategy)}</td><td>${esc(r.symbol)}</td>
    <td class="small">${esc(r.Orderdetail)}</td><td>${esc(r.side || '—')}</td>
    <td><span class="badge ${r.matched ? 'badge-green' : 'badge-amber'}">${r.matched ? 'Matched' : 'Unmatched'}</span></td>
    <td>${esc(r.broker_name || '—')}</td><td class="nowrap small muted">${esc(shortDT(r.created_at))}</td>
    <td><button class="btn btn-outline btn-xs" onclick="openBrokerJsonModal(${i}, 'sa')">{ } JSON</button></td></tr>`).join('');
  const html = `${pageHead('Broker Response', 'Broker Response', 'All broker order responses (nOrdNo · stat · stCode · Orderdetail · Response · ExitResponse) across every user & reseller', '<span class="badge badge-indigo">SuperAdmin</span>')}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Broker Responses</div><div class="value">${s.total || 0}</div><div class="sub">Orders + exits</div></div>
      <div class="kpi green"><div class="label">Accepted</div><div class="value">${s.accepted || 0}</div><div class="sub">stat = Ok</div></div>
      <div class="kpi red"><div class="label">Rejected</div><div class="value">${s.rejected || 0}</div><div class="sub">Error responses</div></div>
      <div class="kpi teal"><div class="label">Platform Orders</div><div class="value">${s.orders_total || 0}</div><div class="sub">${s.live_orders || 0} live routed</div></div>
    </div>
    <div class="card mb-12" style="padding:12px 14px"><div class="sb-search"><span class="ico">🔍</span><input placeholder="Search order no, user, symbol, stat..." oninput="filterRows(this.value, '#sa-br-tbody')"></div></div>
    <div class="table-wrap"><table class="tbl" style="min-width:1250px"><thead><tr><th>#</th><th>nOrdNo</th><th>stat / stCode</th><th>USER</th><th>STRATEGY</th><th>SYMBOL</th><th>Orderdetail</th><th>SIDE</th><th>MATCH</th><th>BROKER</th><th>TIME</th><th>JSON</th></tr></thead>
      <tbody id="sa-br-tbody">${rows || '<tr><td colspan="12"><div class="empty"><div class="t">No broker responses</div></div></td></tr>'}</tbody></table></div>`;
  renderShell('#/superadmin/broker-responses', html);
}

async function pageSuperPanels() {
  const d = await api('/superadmin/panel-count'); if (!d || !d.Status) return;
  const s = d.summary || {}; const panels = d.Data || [];
  const rows = panels.map((p) => `<tr><td><b>@${esc(p.username)}</b></td><td>${esc(p.plan || '—')}</td><td><span class="tag-chip">${esc(p.segment || 'NIFTY')}</span></td>
    <td><span class="badge ${p.trading_status === 'On' ? 'badge-green' : 'badge-gray'}">${esc(p.trading_status || '—')}</span></td>
    <td><span class="badge ${p.admin_status === 'On' ? 'badge-blue' : 'badge-gray'}">${esc(p.admin_status || '—')}</span></td>
    <td class="num">${p.running_trade || 0} / ${p.running_trade_limit || 0}</td><td class="num">${p.trade_count || 0}</td><td class="num">${fmtMoney(p.cash_fund || 0)}</td><td class="num">${p.lot || 1}</td>
    <td class="num">${p.max_profit != null ? fmtMoney(p.max_profit) : '—'}</td><td class="num">${p.max_loss != null ? fmtMoney(p.max_loss) : '—'}</td>
    <td class="nowrap small">${esc(p.exit_day || '—')}</td><td><span class="badge ${p.as_status === 'On' ? 'badge-green' : 'badge-gray'}">${esc(p.as_status || '—')}</span></td><td class="small">${esc(p.strategy_tag || '—')}</td></tr>`).join('');
  const html = `${pageHead('All Panel Count', 'All Panel Count', 'Panels across all reseller admins, subadmins and clients — plan, segment, running limits and risk configuration', '<a class="btn btn-outline btn-sm" href="#/admin/pannel">Open Panel Track →</a>')}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Total Panels</div><div class="value">${s.total_panels || 0}</div><div class="sub">${s.clients || 0} clients · ${s.clients_without_panel || 0} without panel</div></div>
      <div class="kpi green"><div class="label">Trading On</div><div class="value">${s.trading_on || 0}</div><div class="sub">Client trading enabled</div></div>
      <div class="kpi teal"><div class="label">Admin Signal On</div><div class="value">${s.admin_signal_on || 0}</div><div class="sub">Admin signals active</div></div>
      <div class="kpi amber"><div class="label">Running Trades</div><div class="value">${s.running_trades || 0} / ${s.total_limits || 0}</div><div class="sub">Open trades / configured limits</div></div>
    </div>
    <div class="grid-3 mb-16">
      <div class="card"><div class="card-title">By Plan</div>${(s.by_plan || []).map((x) => `<div class="flex items-center justify-between" style="padding:7px 0;border-bottom:1px dashed var(--line2)"><span>${esc(x.plan)}</span><b class="badge badge-teal">${x.count}</b></div>`).join('') || '<span class="muted small">No plans</span>'}</div>
      <div class="card"><div class="card-title">By Segment</div>${(s.by_segment || []).map((x) => `<div class="flex items-center justify-between" style="padding:7px 0;border-bottom:1px dashed var(--line2)"><span>${esc(x.segment)}</span><b class="badge badge-indigo">${x.count}</b></div>`).join('') || '<span class="muted small">No segments</span>'}</div>
      <div class="card"><div class="card-title">Accounts</div>${Object.entries(s.role_counts || {}).map(([r, n]) => `<div class="flex items-center justify-between" style="padding:7px 0;border-bottom:1px dashed var(--line2)"><span style="text-transform:capitalize">${esc(r)}</span><b>${n}</b></div>`).join('')}</div>
    </div>
    <div class="table-wrap"><table class="tbl" style="min-width:1500px"><thead><tr><th>USERNAME</th><th>PLAN</th><th>SEGMENT</th><th>TRADING</th><th>ADMIN SIGNAL</th><th class="num">RUNNING/LIMIT</th><th class="num">TRADE COUNT</th><th class="num">CASH FUND</th><th class="num">LOT</th><th class="num">MAX PROFIT</th><th class="num">MAX LOSS</th><th>EXIT DAY</th><th>AS STATUS</th><th>STRATEGY TAG</th></tr></thead><tbody>${rows || '<tr><td colspan="14"><div class="empty"><div class="t">No panels</div></div></td></tr>'}</tbody></table></div>`;
  renderShell('#/superadmin/panels', html);
}

async function pageSuperClientUpdate() {
  const [c, pl, subs] = await Promise.all([api('/clients'), api('/plans'), api('/subadmins')]);
  const clients = (c && c.Data) || []; PAGE.saClients = clients; PAGE.saPlans = (pl && (pl.Data || pl.plans)) || []; PAGE.saSubs = (subs && subs.Data) || [];
  const rows = clients.map((u) => `<tr data-search="${esc((u.username + ' ' + u.name + ' ' + (u.email || '') + ' ' + (u.phone || '')).toLowerCase())}">
    <td><b>@${esc(u.username)}</b><div class="small muted">${esc(u.name || '')}</div></td>
    <td class="small">${esc(u.email || '—')}<br>${esc(u.phone || '—')}</td>
    <td>${esc((PAGE.saPlans.find((p) => p.id === u.plan_id) || {}).name || '—')}</td>
    <td><span class="badge ${badgeForStatus(u.account_type)}">${esc(u.account_type)}</span></td>
    <td class="nowrap">${esc(u.service_end || '—')}</td>
    <td><span class="badge ${badgeForStatus(u.status)}">${esc(u.status)}</span></td>
    <td class="num">${fmtMoney(u.wallet)}</td>
    <td><span class="badge ${u.live_trading ? 'badge-green' : 'badge-gray'}">${u.live_trading ? 'On' : 'Off'}</span></td>
    <td class="nowrap"><button class="btn btn-teal btn-xs" onclick="openSuperClientModal(${u.id})">Update Details</button></td></tr>`).join('');
  const html = `${pageHead('Update Client Details', 'Update Client Details', 'SuperAdmin quick-edit for any client — plan, service end date, account type, live trading, subadmin, wallet and password', '<span class="badge badge-teal">SuperAdmin</span>')}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Total Clients</div><div class="value">${clients.length}</div><div class="sub">All reseller clients</div></div>
      <div class="kpi green"><div class="label">Active</div><div class="value">${clients.filter((u) => u.status === 'active').length}</div><div class="sub">Subscription active</div></div>
      <div class="kpi red"><div class="label">Expired</div><div class="value">${clients.filter((u) => u.status !== 'active').length}</div><div class="sub">Needs renewal</div></div>
      <div class="kpi teal"><div class="label">Wallet Liability</div><div class="value">${fmtMoney(clients.reduce((a, u) => a + Number(u.wallet || 0), 0))}</div><div class="sub">Client wallet balances</div></div>
    </div>
    <div class="card mb-12" style="padding:12px 14px"><div class="sb-search"><span class="ico">🔍</span><input placeholder="Search client name, username, email, phone..." oninput="filterRows(this.value, '#sa-cl-tbody')"></div></div>
    <div class="table-wrap"><table class="tbl" style="min-width:1000px"><thead><tr><th>CLIENT</th><th>CONTACT</th><th>PLAN</th><th>TYPE</th><th>SERVICE END</th><th>STATUS</th><th class="num">WALLET</th><th>LIVE</th><th>ACTION</th></tr></thead>
      <tbody id="sa-cl-tbody">${rows || '<tr><td colspan="9"><div class="empty"><div class="t">No clients</div></div></td></tr>'}</tbody></table></div>`;
  renderShell('#/superadmin/client-update', html);
}
function openSuperClientModal(id) {
  const u = (PAGE.saClients || []).find((x) => x.id === id); if (!u) return;
  const planOpts = (PAGE.saPlans || []).map((p) => [p.id, `${p.name} — ${fmtMoney(p.price)} / ${p.duration_days}d`]);
  const subOpts = [['', 'No subadmin'], ...(PAGE.saSubs || []).map((s) => [s.id, `${s.name || s.username} (@${s.username})`])];
  openModal({
    size: 'modal-lg', title: `✏️ Update Client — @${esc(u.username)}`,
    body: `<form id="sa-cl-form" class="form-grid" onsubmit="return false">
      ${field('Full Name', inp('name', u.name || ''))}${field('Account Type', sel('account_type', [['live', 'Live'], ['demo', 'Demo'], ['trial3', 'Trial 3 Days']], u.account_type))}
      ${field('Email', inp('email', u.email || '', 'email'))}${field('Phone', inp('phone', u.phone || ''))}
      ${field('Plan', sel('plan_id', planOpts.length ? planOpts : [[u.plan_id || 1, 'Plan #' + (u.plan_id || 1)]], u.plan_id || ''))}
      ${field('Service End Date', `<input type="date" name="service_end" id="f-service_end" value="${escAttr(u.service_end || '')}">`)}
      ${field('SubAdmin', sel('subadmin_id', subOpts, u.subadmin_id || ''))}${field('Wallet Balance (₹)', inp('wallet', u.wallet != null ? u.wallet : 0, 'number', 'step="0.01"'))}
      ${field('Live Trading', sel('live_trading', [['1', 'On'], ['0', 'Off']], u.live_trading ? '1' : '0'))}
      ${field('New Password (optional)', inp('password', '', 'password', 'placeholder="Leave blank to keep"'))}
      <div class="span2 small muted">Changing the plan can optionally extend the service end date from the current end date by the plan duration. Wallet changes are recorded in Wallet Transactions.</div>
    </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveSuperClient(${id})">Update Client</button>`,
  });
}
async function saveSuperClient(id) {
  const f = readForm('#sa-cl-form');
  const body = { id, name: f.name, account_type: f.account_type, email: f.email, phone: f.phone, plan_id: Number(f.plan_id) || null, service_end: f.service_end, subadmin_id: f.subadmin_id ? Number(f.subadmin_id) : null, wallet: f.wallet === '' ? null : Number(f.wallet), live_trading: f.live_trading === '1' };
  if (f.password) body.password = f.password;
  if (!body.subadmin_id) delete body.subadmin_id;
  const d = await api('/superadmin/client-update', 'POST', body);
  if (d && d.Status) { toast(d.message || 'Client updated', 'success'); closeModal(); await pageSuperClientUpdate(); }
  else toast((d && d.message) || 'Update failed', 'error');
}

async function pageSuperApiInfo() {
  const d = await api('/superadmin/api-info'); if (!d || !d.Status) return;
  PAGE.saApi = d;
  const staffOpts = (d.staff || []).map((s) => [s.id, `${s.name || s.username} (@${s.username}) · ${s.role}`]);
  const keyRows = (d.api_keys || []).map((k) => `<tr><td><b>@${esc(k.username)}</b><div class="small muted">${esc(k.user_name || '')}</div></td><td>${esc(k.label || '')}</td><td class="mono small">${esc(k.masked_key)}</td><td><span class="badge ${k.status === 'Active' ? 'badge-green' : 'badge-gray'}">${esc(k.status)}</span></td><td class="nowrap small muted">${esc(shortDT(k.created_at))}</td><td>${k.status === 'Active' ? `<button class="btn btn-danger-soft btn-xs" onclick="revokeApiKey(${k.id})">Revoke</button>` : '<span class="small muted">—</span>'}</td></tr>`).join('');
  const docs = (d.docs || []).map((x) => `<tr><td><span class="badge ${x.method === 'POST' ? 'badge-green' : x.method === 'GET' ? 'badge-blue' : x.method === 'WS' ? 'badge-indigo' : 'badge-amber'}">${esc(x.method)}</span></td><td class="mono"><b>${esc(x.path)}</b></td><td class="small muted">${esc(x.desc)}</td></tr>`).join('');
  const brokers = (d.brokers || []).map((b) => {
    const ad = ({ live: ['badge-green', 'LIVE'], beta: ['badge-amber', 'BETA'], paper: ['badge-indigo', 'PAPER'] })[b.adapter] || ['badge-gray', 'PAPER'];
    const pdf = b.pdf_url || ('/backend/broker-guide/' + encodeURIComponent(b.name) + '.pdf');
    return `<div class="card-soft" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px"><div><b>${esc(b.label)}</b> <span class="badge ${ad[0]}">${ad[1]}</span><div class="small muted">${esc((b.fields || []).map((f) => f.label).join(' · '))}</div></div><div class="flex gap-8 items-center nowrap">${b.docs ? `<a class="small" href="${escAttr(b.docs)}" target="_blank" rel="noopener noreferrer">Docs ↗</a>` : ''}<a class="btn btn-teal btn-xs" href="${escAttr(pdf)}" target="_blank" rel="noopener">📄 PDF</a><button class="btn btn-outline btn-xs" onclick="openBrokerInfoModal('${escAttr(b.name)}')">Guide</button></div></div>`;
  }).join('');
  const html = `${pageHead('API Create Info', 'API Create Info', 'Reseller API access — platform base URL, endpoint reference, API key generation and broker API create guides', '<span class="badge badge-indigo">SuperAdmin</span>')}
    <div class="grid-2 mb-16">
      <div class="card"><div class="card-title">Platform API Credentials</div>
        <div class="card-soft mono" style="padding:12px;font-size:13px;background:linear-gradient(135deg,#07111f,#0b4a63);color:#e0f2fe;border:none"><div class="small" style="color:#7dd3fc;font-weight:700">BASE URL</div><b>${esc(d.base_url)}/backend</b><div class="small" style="margin-top:6px;color:#7dd3fc;font-weight:700">WEBSOCKET</div><b>${esc(d.base_url.replace(/^http/, 'ws'))}/ws/quotes</b></div>
        <form id="sa-key-form" class="form-grid" style="margin-top:12px" onsubmit="return false">
          ${field('Admin / SubAdmin Account', sel('user_id', staffOpts.length ? staffOpts : [['', 'No admins yet']], ''))}
          ${field('Key Label', inp('label', 'Reseller API Key', 'text', 'placeholder="e.g. Website CRM integration"'))}
        </form>
        <button class="btn btn-teal btn-sm" style="margin-top:10px" onclick="createApiKey()">🔑 Generate API Key</button>
        <div class="small muted" style="margin-top:6px">The generated key is shown once. Revoke any key instantly from the table below.</div>
      </div>
      <div class="card"><div class="card-title">Reseller Accounts <span class="sub">${(d.staff || []).length} admins / subadmins</span></div>
        <div style="overflow:auto;max-height:250px"><table class="tbl"><thead><tr><th>USERNAME</th><th>NAME</th><th>ROLE</th><th>EMAIL</th></tr></thead><tbody>
          ${(d.staff || []).map((s) => `<tr><td><b>@${esc(s.username)}</b></td><td>${esc(s.name || '')}</td><td><span class="badge ${s.role === 'admin' ? 'badge-teal' : 'badge-blue'}">${esc(s.role)}</span></td><td class="small muted">${esc(s.email || '—')}</td></tr>`).join('') || '<tr><td colspan="4"><div class="empty"><div class="t">No admin accounts</div></div></td></tr>'}
        </tbody></table></div></div>
    </div>
    <div class="card mb-16" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Generated API Keys</b><span class="small muted">${(d.api_keys || []).length} keys</span></div>
      <div style="overflow:auto"><table class="tbl"><thead><tr><th>ACCOUNT</th><th>LABEL</th><th>API KEY</th><th>STATUS</th><th>CREATED</th><th>ACTION</th></tr></thead><tbody>${keyRows || '<tr><td colspan="6"><div class="empty"><div class="ico">🔑</div><div class="t">No API keys generated yet</div><div class="s">Choose an admin account and click Generate API Key.</div></div></td></tr>'}</tbody></table></div></div>
    <div class="card mb-16"><div class="card-title">API Endpoint Reference <span class="sub">Use header Authorization: Bearer &lt;token&gt;</span></div>
      <div style="overflow:auto"><table class="tbl"><thead><tr><th>METHOD</th><th>ENDPOINT</th><th>DESCRIPTION</th></tr></thead><tbody>${docs}</tbody></table></div></div>
    <div class="card"><div class="card-title">Broker API Create Info <span class="sub">Reseller & client broker apps — click Guide for step-by-step instructions</span></div>
      <div class="grid-2">${brokers}</div></div>`;
  renderShell('#/superadmin/api-info', html);
}
async function createApiKey() {
  const f = readForm('#sa-key-form');
  if (!f.user_id) { toast('Choose an admin account first', 'warn'); return; }
  const d = await api('/superadmin/api-keys', 'POST', { user_id: Number(f.user_id), label: f.label || 'Reseller API Key' });
  if (d && d.Status) {
    await pageSuperApiInfo();
    openModal({ size: 'modal-sm', title: '🔑 API Key Generated', body: `<div class="ai-banner ok" style="margin-bottom:10px">Copy this key now — it is shown only once.</div><pre class="json-pre" style="white-space:pre-wrap;word-break:break-all">${esc(d.api_key)}</pre><div class="small muted" style="margin-top:8px">Account: <b>@${esc(d.username)}</b> · ${esc(d.label)}</div>`, footer: `<button class="btn btn-teal btn-sm" onclick="closeModal()">Done</button>` });
  } else toast((d && d.message) || 'Failed to generate key', 'error');
}
function revokeApiKey(id) {
  confirmDialog('Revoke API key?', 'This key will stop working immediately for future integrations.', async () => {
    const d = await api('/superadmin/api-keys/' + id, 'DELETE');
    if (d && d.Status) { toast(d.message || 'Revoked', 'success'); await pageSuperApiInfo(); } else toast((d && d.message) || 'Failed', 'error');
  }, 'Revoke Key');
}

async function pagePermissions() {
  const d = await api('/permissions'); if (!d || !d.Status) return;
  PAGE.perm = PAGE.perm || { userId: null };
  PAGE.perm.modules = d.modules || []; PAGE.perm.staff = d.staff || []; PAGE.perm.serverMatrix = d.matrix || {};
  if (!PAGE.perm.userId || !PAGE.perm.staff.some((s) => s.id === PAGE.perm.userId)) PAGE.perm.userId = (PAGE.perm.staff[0] || {}).id || null;
  permPaint();
}
function permMatrixFor(userId) {
  const srv = (PAGE.perm.serverMatrix || {})[String(userId)] || {};
  const out = {};
  (PAGE.perm.modules || []).forEach((m) => { const r = srv[m.id]; out[m.id] = r ? { view: !!r.view, edit: !!r.edit } : { view: true, edit: true }; });
  return out;
}
function permPaint() {
  if (!PAGE.perm) return;
  const p = PAGE.perm; const staff = p.staff || []; const modules = p.modules || [];
  if (!p.matrix || p.matrixUserId !== p.userId) { p.matrix = permMatrixFor(p.userId); p.matrixUserId = p.userId; }
  const target = staff.find((s) => s.id === p.userId);
  const rows = modules.map((m) => `<tr><td><b>${esc(m.label)}</b><div class="small muted mono">${esc(m.id)}</div></td>
    <td class="center"><input type="checkbox" class="perm-cb" data-mod="${m.id}" data-kind="view" ${p.matrix[m.id].view ? 'checked' : ''} onchange="permToggle('${m.id}','view',this.checked)"></td>
    <td class="center"><input type="checkbox" class="perm-cb" data-mod="${m.id}" data-kind="edit" ${p.matrix[m.id].edit ? 'checked' : ''} onchange="permToggle('${m.id}','edit',this.checked)"></td>
    <td><span class="badge ${p.matrix[m.id].view && p.matrix[m.id].edit ? 'badge-green' : p.matrix[m.id].view ? 'badge-amber' : 'badge-red'}">${p.matrix[m.id].view && p.matrix[m.id].edit ? 'Full access' : p.matrix[m.id].view ? 'View only' : 'Blocked'}</span></td></tr>`).join('');
  const staffBtns = staff.map((s) => `<button class="pill-tab ${s.id === p.userId ? 'active' : ''}" onclick="permPick(${s.id})">@${esc(s.username)} <span class="cnt">${esc(s.role)}</span></button>`).join('');
  const html = `${pageHead('Admin Permissions', 'Admin Permissions', 'AdminPermission — control which modules each Admin or SubAdmin can view or edit. SuperAdmin always has full access; accounts without explicit restrictions keep full access.', `<button class="btn btn-teal btn-sm" onclick="savePermissions()">💾 Save Permissions</button>`)}
    <div class="card mb-16"><div class="card-title">Select Staff Account</div><div class="pill-tabs" style="margin-bottom:0;flex-wrap:wrap">${staffBtns || '<span class="muted small">No admin or subadmin accounts</span>'}</div></div>
    <div class="card" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Module Matrix ${target ? '— ' + esc(target.name || target.username) + ' (@' + esc(target.username) + ') · ' + esc(target.role) : ''}</b><span class="small muted">View = GET access · Edit = create / update / delete actions</span></div>
      ${target ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>MODULE</th><th class="center">CAN VIEW</th><th class="center">CAN EDIT</th><th>EFFECTIVE ACCESS</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty"><div class="ico">🛡</div><div class="t">Create an admin or subadmin first</div><div class="s">Go to SuperAdmin → Manage Admins.</div></div>'}
    </div>
    <div class="small muted" style="margin-top:10px">Access is enforced on the backend: a blocked view returns 403 PERMISSION_DENIED for that module; unchecking Edit still allows read-only access. Restrictions apply immediately to new requests.</div>`;
  renderShell('#/superadmin/permissions', html);
}
function permPick(id) { if (!PAGE.perm) return; PAGE.perm.userId = id; PAGE.perm.matrixUserId = null; permPaint(); }
function permToggle(mod, kind, val) {
  if (!PAGE.perm) return; const m = PAGE.perm.matrix[mod]; if (!m) return;
  m[kind] = !!val;
  if (kind === 'edit' && val) m.view = true;
  if (kind === 'view' && !val) m.edit = false;
  PAGE.perm.matrixUserId = PAGE.perm.userId; permPaint();
}
async function savePermissions() {
  if (!PAGE.perm || !PAGE.perm.userId) return;
  const perms = {}; (PAGE.perm.modules || []).forEach((m) => { perms[m.id] = PAGE.perm.matrix[m.id]; });
  const d = await api('/permissions', 'PUT', { user_id: PAGE.perm.userId, permissions: perms });
  if (d && d.Status) { toast(d.message || 'Permissions saved', 'success'); const g = await api('/permissions'); if (g && g.Status) { PAGE.perm.serverMatrix = g.matrix || {}; PAGE.perm.matrixUserId = null; permPaint(); } }
  else toast((d && d.message) || 'Failed to save permissions', 'error');
}


/* ==========================================================================
   TRADE ANALYTICS (item 8)
   ========================================================================== */
async function pageTradeAnalytics() {
  if (!PAGE.an) PAGE.an = { from: '2026-11-01', to: istTodayStr(), repTab: 'monthly', data: null };
  const q = `?from=${encodeURIComponent(PAGE.an.from)}&to=${encodeURIComponent(PAGE.an.to)}`;
  const d = await api('/analytics/overview' + q);
  if (!d || !d.Status) return;
  PAGE.an.data = d;
  anPaint();
}
function anPaint() {
  const a = PAGE.an || {}; const d = a.data; if (!d) return;
  const s = d.summary || {}; const rev = d.revenue || {}; const pnl = d.pnl || {}; const top = d.top || {}; const reps = d.reports || {};
  const rep = reps[a.repTab || 'monthly'] || reps.monthly || { rows: [], totals: {}, label: '' };
  const k = (cls, label, value, sub) => `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ''}</div></div>`;
  const revItems = (rev.monthly || []).map((m) => ({ month: m.month, total: m.total, collected: m.collected, mrr: m.mrr }));
  const eqPts = (pnl.equity || []).map((p) => ({ time: p.label, value: p.value }));
  const ddPts = (pnl.drawdown || []).map((p) => ({ time: p.label, value: p.value }));
  const topTable = (list, cls, empty) => `<div style="overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>CLIENT / STRATEGY</th><th>SYMBOL</th><th>TYPE</th><th class="num">P&amp;L</th><th class="num">P&amp;L %</th><th>REASON</th></tr></thead><tbody>
    ${(list || []).map((t, i) => `<tr><td>${i + 1}</td><td><b>@${esc(t.username)}</b><div class="small muted">${esc(t.strategy)} · ${esc(t.mode || '')}</div></td><td>${esc(t.symbol)}</td><td><span class="badge ${t.type === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(t.type)}</span></td><td class="num ${cls}"><b>${fmtMoney(t.pnl)}</b></td><td class="num ${cls}">${Number(t.pnl_pct) >= 0 ? '+' : ''}${Number(t.pnl_pct || 0).toFixed(2)}%</td><td><span class="badge badge-gray">${esc(String(t.exit_reason || '—').replace('_', ' '))}</span></td></tr>`).join('') || `<tr><td colspan="7"><div class="empty"><div class="t">${empty}</div></div></td></tr>`}
    </tbody></table></div>`;
  const repRows = (rep.rows || []).map((r) => `<tr><td><b>@${esc(r.username)}</b><div class="small muted">${esc(r.name || '')}</div></td><td>${esc(r.plan)}</td><td><span class="badge ${badgeForStatus(r.status)}">${esc(r.status)}</span></td><td class="num">${r.trades}</td><td class="num">${r.wins}</td><td class="num">${Number(r.win_rate || 0).toFixed(1)}%</td><td class="num ${pnlCls(r.pnl)}"><b>${fmtMoney(r.pnl)}</b></td><td class="num">${fmtMoney(r.revenue)}</td><td class="nowrap small">${esc(r.service_end || '—')}</td></tr>`).join('');
  const html = `${pageHead('Trade Analytics', 'Trade Analytics', 'Revenue analytics, P&L bar chart, equity curve, drawdown, top 5 profit / loss and weekly / monthly client reports — computed from live database trades, plans & payments', `<span class="badge badge-indigo">Admin</span><button class="btn btn-outline btn-sm" onclick="pageTradeAnalytics()">⟳ Refresh</button>`)}
    <div class="card mb-16"><div class="flex wrap gap-8 items-center justify-between">
      <div class="flex wrap gap-8 items-center"><span class="small muted" style="font-weight:700">PERIOD</span><input type="date" id="an-from" value="${escAttr(a.from)}" style="width:auto;padding:5px 8px"> <span class="small muted">to</span> <input type="date" id="an-to" value="${escAttr(a.to)}" style="width:auto;padding:5px 8px"> <button class="btn btn-teal btn-sm" onclick="anGenerate()">Generate</button></div>
      <div class="flex wrap gap-8"><button class="btn btn-outline btn-sm" onclick="anQuick('30')">Last 30 days</button><button class="btn btn-outline btn-sm" onclick="anQuick('90')">Last 90 days</button></div>
    </div></div>
    <div class="kpi-grid">
      ${k('green', 'Collected Revenue', fmtMoney(s.collected_total || 0), `${s.payments_count || 0} paid payments in period`)}
      ${k('teal', 'Booked Revenue', fmtMoney(s.booked_revenue || 0), `MRR ${fmtMoney(s.mrr || 0)} · ARR ${fmtMoney(s.arr || 0)}`)}
      ${k('blue', 'Active Subscribers', s.active_subscribers || 0, `of ${s.total_clients || 0} clients`)}
      ${k('indigo', 'Trades', s.trades || 0, `Win rate ${Number(s.win_rate || 0).toFixed(1)}%`)}
      ${k((s.net_pnl || 0) >= 0 ? 'green' : 'red', 'Net P&L', fmtMoney(s.net_pnl || 0), 'Closed trades in range')}
      ${k('amber', 'Max Drawdown', fmtMoney(s.max_drawdown || 0), 'Peak-to-trough on trade equity')}
    </div>
    <div class="card mb-16"><div class="card-title">Revenue Analytics <span class="sub">Collected payments + active-plan MRR baseline (monthly)</span></div>
      <div class="an-chart-scroll">${anFlowBars(revItems, 'month', 'total')}</div>
      <div class="flex wrap gap-16 small muted" style="margin-top:10px"><span><span class="dot" style="background:#0d9488"></span> Active-plan MRR baseline: <b>${fmtMoney(s.mrr || 0)}</b>/mo</span><span>Collected in period: <b>${fmtMoney(s.collected_total || 0)}</b></span><span>Total clients: <b>${s.total_clients || 0}</b></span></div>
    </div>
    <div class="card mb-16"><div class="card-title">Daily P&amp;L <span class="sub">Realised P&L per trading day in selected period</span></div>
      <div class="an-chart-scroll">${anSignedBars(pnl.daily || [], 'date', 'pnl')}</div>
    </div>
    <div class="grid-2 mb-16">
      <div class="card-soft"><div class="card-title" style="font-size:13px;margin-bottom:6px">Equity Curve <span class="sub">Cumulative P&L</span></div>${btSvgChart(eqPts, '#0d9488')}</div>
      <div class="card-soft"><div class="card-title" style="font-size:13px;margin-bottom:6px">Drawdown <span class="sub">Below equity peak</span></div>${btSvgChart(ddPts, '#e11d48')}</div>
    </div>
    <div class="grid-2 mb-16">
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">🏆 Top 5 Profit Trades</b><span class="small muted">Highest P&amp;L</span></div>${topTable(top.profit || [], 'pnl-pos', 'No trades in this period')}</div>
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">📉 Top 5 Loss Trades</b><span class="small muted">Biggest drawdowns</span></div>${topTable(top.loss || [], 'pnl-neg', 'No losing trades in this period')}</div>
    </div>
    <div class="card" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)">
        <div class="flex items-center wrap gap-8"><b style="font-size:12.5px">Client Reports</b><button class="pill-tab ${(a.repTab || 'monthly') === 'weekly' ? 'active' : ''}" onclick="anSetRepTab('weekly')">Weekly</button><button class="pill-tab ${(a.repTab || 'monthly') === 'monthly' ? 'active' : ''}" onclick="anSetRepTab('monthly')">Monthly</button><span class="small muted">${esc(rep.label || '')} (${esc(rep.from || '')} → ${esc(rep.to || '')})</span></div>
        <button class="btn btn-outline btn-sm" onclick="anExportReport()">⬇ Export CSV</button>
      </div>
      <div style="overflow:auto"><table class="tbl" style="min-width:1000px"><thead><tr><th>CLIENT</th><th>PLAN</th><th>STATUS</th><th class="num">TRADES</th><th class="num">WINS</th><th class="num">WIN %</th><th class="num">NET P&amp;L</th><th class="num">REVENUE</th><th>SERVICE END</th></tr></thead>
        <tbody>${repRows || '<tr><td colspan="9"><div class="empty"><div class="t">No clients</div></div></td></tr>'}</tbody>
        <tfoot><tr style="font-weight:800;background:var(--line2)"><td colspan="3">TOTAL (${rep.totals ? rep.totals.clients : 0} clients · ${rep.totals ? rep.totals.active : 0} active)</td><td class="num">${rep.totals ? rep.totals.trades : 0}</td><td></td><td></td><td class="num ${pnlCls(rep.totals ? rep.totals.pnl : 0)}">${fmtMoney(rep.totals ? rep.totals.pnl : 0)}</td><td class="num">${fmtMoney(rep.totals ? rep.totals.revenue : 0)}</td><td></td></tr></tfoot></table></div>
    </div>`;
  renderShell('#/admin/analytics', html);
}
async function anGenerate() { PAGE.an.from = ($('#an-from') || {}).value || PAGE.an.from; PAGE.an.to = ($('#an-to') || {}).value || PAGE.an.to; await pageTradeAnalytics(); toast('Analytics refreshed', 'success'); }
async function anQuick(days) { const to = istTodayStr(); const dt = mktIstNow(); dt.setDate(dt.getDate() - Number(days)); const from = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0'); PAGE.an.from = from; PAGE.an.to = to; await pageTradeAnalytics(); }
function anSetRepTab(t) { PAGE.an.repTab = t; anPaint(); }
function anExportReport() {
  const rep = ((PAGE.an.data || {}).reports || {})[PAGE.an.repTab || 'monthly'] || {}; const rows = rep.rows || [];
  if (!rows.length) { toast('No report rows to export', 'warn'); return; }
  const cols = ['Client', 'Name', 'Plan', 'Status', 'Trades', 'Wins', 'Win Rate %', 'Net P&L', 'Revenue', 'Service End'];
  const csv = [cols.join(','), ...rows.map((r) => [`@${r.username}`, r.name, r.plan, r.status, r.trades, r.wins, r.win_rate, r.pnl, r.revenue, r.service_end].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `Client_Report_${PAGE.an.repTab}_${istTodayStr()}.csv`); toast('Client report CSV exported', 'success');
}

/* ==========================================================================
   Q&A and Report Bug (item 9)
   ========================================================================== */
async function pageQa() {
  if (!PAGE.qadb) PAGE.qadb = { tab: 'qa', threads: [], bugs: [], tsum: {}, bsum: {} };
  const [q, b] = await Promise.all([api('/qa'), api('/bugs')]);
  if (q && q.Status) { PAGE.qadb.threads = q.Data || []; PAGE.qadb.tsum = q.summary || {}; }
  if (b && b.Status) { PAGE.qadb.bugs = b.Data || []; PAGE.qadb.bsum = b.summary || {}; }
  qadbPaint();
}
function qadbPaint() {
  const s = PAGE.qadb; if (!s) return;
  const admin = isAdminRole();
  const tab = s.tab || 'qa';
  const tabsHtml = `<div class="pill-tabs"><button class="pill-tab ${tab === 'qa' ? 'active' : ''}" onclick="qadbSetTab('qa')">❓ Q&amp;A<span class="cnt">${(s.threads || []).length}</span></button><button class="pill-tab ${tab === 'bugs' ? 'active' : ''}" onclick="qadbSetTab('bugs')">🐞 Report Bug<span class="cnt">${(s.bugs || []).length}</span></button></div>`;
  let body = '';
  if (tab === 'qa') {
    const form = `<div class="card mb-16"><div class="card-title">Ask a Question <span class="sub">Support answers your platform, broker or strategy questions</span></div>
      <form id="qa-form" class="form-grid" onsubmit="return false">
        ${field('Subject *', inp('subject', '', 'text', 'placeholder="e.g. How do I enable live orders?"'))}
        ${field('Category', sel('category', ['General', 'Broker / API', 'Strategy Engine', 'Option Chain', 'Billing / Plans', 'Technical'], 'General'))}
        ${field('Question *', txta('message', ''), 'span2')}
      </form><div style="margin-top:10px"><button class="btn btn-teal btn-sm" onclick="qaAsk()">Submit Question</button></div></div>`;
    const cards = (s.threads || []).map((t) => `<div class="qa-card">
      <div class="flex items-start justify-between wrap gap-8"><div><b style="font-size:13px">${esc(t.subject)}</b> <span class="tag-chip">${esc(t.category || 'General')}</span> <span class="badge ${badgeForStatus(t.status)}">${esc(t.status)}</span></div>
        <div class="small muted">@${esc(t.username)} · ${esc(shortDT(t.created_at))}</div></div>
      <div class="qa-q" style="margin-top:8px">${esc(t.message)}</div>
      ${t.answer ? `<div class="qa-a"><div class="small" style="font-weight:800;color:var(--teal-d);margin-bottom:3px">✔ Answer ${t.answered_by ? '· ' + esc(t.answered_by) : ''} ${t.answered_at ? '· ' + esc(shortDT(t.answered_at)) : ''}</div>${esc(t.answer).replace(/\n/g, '<br>')}</div>` : ''}
      ${admin && t.status !== 'Closed' ? `<div style="margin-top:8px"><button class="btn btn-outline btn-xs" onclick="openQaAnswer(${t.id})">${t.answer ? 'Update Answer' : 'Answer Question'}</button></div>` : ''}
    </div>`).join('');
    body = form + `<div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Questions</b><span class="small muted">${(s.tsum.open || 0)} open · ${(s.tsum.answered || 0)} answered · ${(s.tsum.closed || 0)} closed</span></div>${cards ? `<div style="padding:12px">${cards}</div>` : '<div class="empty"><div class="ico">❓</div><div class="t">No questions yet</div><div class="s">Ask a question above and support will reply here.</div></div>'}</div>`;
  } else {
    const form = `<div class="card mb-16"><div class="card-title">Report a Bug <span class="sub">Describe what went wrong — include steps so we can reproduce it</span></div>
      <form id="bug-form" class="form-grid" onsubmit="return false">
        ${field('Bug Title *', inp('title', '', 'text', 'placeholder="e.g. Order button shows error"'), 'span2')}
        ${field('Module', sel('module', ['Panel UI', 'Live Market', 'Option Chain', 'Engine Worker', 'Broker / Live Orders', 'Backtest', 'AI Research', 'Subscriptions / Payments', 'Login / Account', 'Other'], 'Panel UI'))}
        ${field('Severity', sel('severity', ['Low', 'Medium', 'High', 'Critical'], 'Medium'))}
        ${field('Description *', txta('description', ''), 'span2')}
        ${field('Steps to Reproduce', txta('steps', ''), 'span2')}
      </form><div style="margin-top:10px"><button class="btn btn-teal btn-sm" onclick="bugReport()">🐞 Submit Bug Report</button></div></div>`;
    const cards = (s.bugs || []).map((b) => `<div class="qa-card">
      <div class="flex items-start justify-between wrap gap-8"><div><b style="font-size:13px">${esc(b.title)}</b> <span class="tag-chip">${esc(b.module || 'Other')}</span> <span class="badge ${b.severity === 'Critical' || b.severity === 'High' ? 'badge-red' : b.severity === 'Medium' ? 'badge-amber' : 'badge-gray'}">${esc(b.severity)}</span> <span class="badge ${badgeForStatus(b.status)}">${esc(b.status)}</span></div>
        <div class="small muted">#${b.id} · @${esc(b.username)} · ${esc(shortDT(b.created_at))}</div></div>
      <div class="qa-q" style="margin-top:8px">${esc(b.description).replace(/\n/g, '<br>')}</div>
      ${b.steps ? `<div class="small muted" style="margin-top:6px"><b>Steps:</b> ${esc(b.steps).replace(/\n/g, '<br>')}</div>` : ''}
      ${b.resolution ? `<div class="qa-a"><div class="small" style="font-weight:800;color:var(--teal-d);margin-bottom:3px">✔ Resolution</div>${esc(b.resolution).replace(/\n/g, '<br>')}</div>` : ''}
      ${admin ? `<div style="margin-top:8px"><button class="btn btn-outline btn-xs" onclick="openBugUpdate(${b.id})">Update Status / Resolution</button></div>` : ''}
    </div>`).join('');
    body = form + `<div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Bug Reports</b><span class="small muted">${(s.bsum.open || 0)} open · ${(s.bsum.resolved || 0)} resolved</span></div>${cards ? `<div style="padding:12px">${cards}</div>` : '<div class="empty"><div class="ico">🐞</div><div class="t">No bug reports</div><div class="s">Report issues above — they go straight to the admin team.</div></div>'}</div>`;
  }
  const html = `${pageHead('Q&A and Report Bug', 'Q&A / Bugs', 'Questions & answers and bug reporting with admin resolution workflow', `<span class="badge badge-teal">Support</span><button class="btn btn-outline btn-sm" onclick="pageQa()">⟳ Refresh</button>`)}
    ${tabsHtml}${body}`;
  renderShell(location.hash, html);
}
function qadbSetTab(t) { if (PAGE.qadb) { PAGE.qadb.tab = t; qadbPaint(); } }
async function qaAsk() {
  const f = readForm('#qa-form');
  const d = await api('/qa', 'POST', { subject: f.subject, category: f.category, message: f.message });
  if (d && d.Status) { toast(d.message || 'Question submitted', 'success'); await pageQa(); } else toast((d && d.message) || 'Failed to submit question', 'error');
}
function openQaAnswer(id) {
  const t = (PAGE.qadb.threads || []).find((x) => x.id === id); if (!t) return;
  openModal({ size: 'modal-lg', title: `💬 Answer Q&A — ${esc(t.subject)}`, body: `<div class="qa-q mb-12"><b>@${esc(t.username)} asks:</b><br>${esc(t.message).replace(/\n/g, '<br>')}</div><form id="qa-ans-form" onsubmit="return false">${field('Answer *', txta('answer', t.answer || ''))}${field('Status', sel('status', ['Answered', 'Closed', 'Open'], t.answer ? (t.status === 'Closed' ? 'Closed' : 'Answered') : 'Answered'))}</form>`, footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="qaSubmitAnswer(${id})">Save Answer</button>` });
}
async function qaSubmitAnswer(id) {
  const f = readForm('#qa-ans-form');
  const d = await api('/qa/answer', 'PUT', { id, answer: f.answer, status: f.status });
  if (d && d.Status) { toast(d.message || 'Q&A updated', 'success'); closeModal(); await pageQa(); } else toast((d && d.message) || 'Failed', 'error');
}
async function bugReport() {
  const f = readForm('#bug-form');
  const d = await api('/bugs', 'POST', { title: f.title, module: f.module, severity: f.severity, description: f.description, steps: f.steps });
  if (d && d.Status) { toast(d.message || 'Bug reported', 'success'); await pageQa(); } else toast((d && d.message) || 'Failed to report bug', 'error');
}
function openBugUpdate(id) {
  const b = (PAGE.qadb.bugs || []).find((x) => x.id === id); if (!b) return;
  openModal({ size: 'modal-lg', title: `🐞 Update Bug #${id} — ${esc(b.title)}`, body: `<div class="qa-q mb-12">${esc(b.description).replace(/\n/g, '<br>')}${b.steps ? '<br><br><b>Steps:</b> ' + esc(b.steps).replace(/\n/g, '<br>') : ''}</div><form id="bug-upd-form" onsubmit="return false">${field('Status', sel('status', ['Open', 'In Progress', 'Resolved', 'Closed'], b.status || 'In Progress'))}${field('Resolution / Note', txta('resolution', b.resolution || ''))}</form>`, footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="bugUpdate(${id})">Save Update</button>` });
}
async function bugUpdate(id) {
  const f = readForm('#bug-upd-form');
  const d = await api('/bugs/update', 'PUT', { id, status: f.status, resolution: f.resolution });
  if (d && d.Status) { toast(d.message || 'Bug updated', 'success'); closeModal(); await pageQa(); } else toast((d && d.message) || 'Failed', 'error');
}

/* ==========================================================================
   REPORTS & LOGS: Client Activity, User Logs, Service Reports, Expiry Alerts
   ========================================================================== */
const REP_TABS = [['activity', 'Client Activity', '👥'], ['logs', 'User Logs', '🧾'], ['service', 'Service Reports', '📋'], ['expiry', 'Expiry Alerts', '⏰']];
async function pageReports() {
  if (!PAGE.rep) PAGE.rep = { tab: 'activity', activity: null, logs: null, service: null, notif: null, q: '', role: '' };
  await repLoadCurrent();
}
async function repLoadCurrent() {
  const r = PAGE.rep; if (!r) return;
  if (r.tab === 'activity') { r.activity = await api('/reports/client-activity'); }
  else if (r.tab === 'logs') { r.logs = await api('/reports/user-logs?limit=400&q=' + encodeURIComponent(r.q || '') + '&role=' + encodeURIComponent(r.role || '')); }
  else if (r.tab === 'service') { r.service = await api('/reports/service'); }
  else if (r.tab === 'expiry') { r.notif = await api('/notifications'); }
  repPaint();
}
async function repSetTab(t) { if (!PAGE.rep) return; PAGE.rep.tab = t; await repLoadCurrent(); }
function repPaint() {
  const r = PAGE.rep; if (!r) return;
  const tab = r.tab || 'activity';
  const tabs = `<div class="pill-tabs">${REP_TABS.map((t) => `<button class="pill-tab ${tab === t[0] ? 'active' : ''}" onclick="repSetTab('${t[0]}')">${t[2]} ${t[1]}</button>`).join('')}</div>`;
  let body = '';
  if (tab === 'activity') {
    const d = r.activity || {}; const s = d.summary || {}; const rows = d.Data || [];
    const charts = (d.daily || []).map((x) => `<div class="rep-day"><div class="rep-day-bars"><span class="rep-bar login" style="height:${Math.max(2, Math.round((x.logins / Math.max(1, ...(d.daily || []).map((y) => y.logins))) * 70))}px" title="${x.logins} logins"></span><span class="rep-bar trade" style="height:${Math.max(2, Math.round((x.trades / Math.max(1, ...(d.daily || []).map((y) => y.trades))) * 70))}px" title="${x.trades} trades"></span></div><div class="small muted">${esc(String(x.date).slice(8))}</div></div>`).join('');
    body = `<div class="kpi-grid">
      <div class="kpi blue"><div class="label">Clients</div><div class="value">${s.clients || 0}</div><div class="sub">Total client accounts</div></div>
      <div class="kpi green"><div class="label">Active Today</div><div class="value">${s.active_today || 0}</div><div class="sub">Logged activity today</div></div>
      <div class="kpi teal"><div class="label">Total Logins</div><div class="value">${s.total_logins || 0}</div><div class="sub">Recorded in user logs</div></div>
      <div class="kpi amber"><div class="label">Trades / Open</div><div class="value">${s.total_trades || 0} / ${s.open_positions || 0}</div><div class="sub">All trades · open positions</div></div>
    </div>
    <div class="card mb-16"><div class="card-title">14-Day Activity <span class="sub"><span class="dot" style="background:#2563eb"></span> Logins &nbsp; <span class="dot" style="background:#0d9488"></span> Trades</span></div><div class="rep-days">${charts || '<span class="muted small">No daily data</span>'}</div></div>
    <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Client Activity</b><span class="flex gap-8"><button class="btn btn-outline btn-xs" onclick="repExport('activity','csv')">CSV</button><button class="btn btn-outline btn-xs" onclick="repExport('activity','pdf')">PDF</button><button class="btn btn-outline btn-xs" onclick="repExport('activity','xlsx')">Excel</button></span></div>
      <div style="overflow:auto"><table class="tbl" style="min-width:1200px"><thead><tr><th>CLIENT</th><th>PLAN</th><th>STATUS</th><th class="num">TRADES</th><th class="num">7D</th><th class="num">P&amp;L</th><th class="num">ORDERS</th><th class="num">OPEN POS</th><th class="num">LOGINS</th><th>LAST LOGIN</th><th>LAST ACTIVITY</th><th>LAST TRADE</th></tr></thead><tbody>
        ${rows.map((x) => `<tr><td><b>@${esc(x.username)}</b><div class="small muted">${esc(x.name || '')}</div></td><td>${esc(x.plan)}</td><td><span class="badge ${badgeForStatus(x.status)}">${esc(x.status)}</span></td><td class="num">${x.trades}</td><td class="num">${x.trades_7d}</td><td class="num ${pnlCls(x.pnl)}">${fmtMoney(x.pnl)}</td><td class="num">${x.orders}</td><td class="num">${x.open_positions}</td><td class="num">${x.login_count}</td><td class="small nowrap">${esc(shortDT(x.last_login))}</td><td class="small">${esc(x.last_activity_action || '—')}<div class="muted">${esc(shortDT(x.last_activity))}</div></td><td class="small nowrap">${esc(shortDT(x.last_trade))}</td></tr>`).join('') || '<tr><td colspan="12"><div class="empty"><div class="t">No clients</div></div></td></tr>'}
      </tbody></table></div></div>`;
  } else if (tab === 'logs') {
    const d = r.logs || {}; const rows = d.Data || [];
    body = `<div class="card mb-16"><div class="flex wrap gap-8 items-center">
        <div class="sb-search" style="flex:1;min-width:200px"><span class="ico">🔍</span><input id="rep-log-q" placeholder="Search user, role, action, IP..." value="${escAttr(r.q || '')}" oninput="PAGE.rep.q=this.value; clearTimeout(PAGE.rep._t); PAGE.rep._t=setTimeout(repReloadLogs, 350)"></div>
        <select id="rep-log-role" style="width:auto" onchange="PAGE.rep.role=this.value; repReloadLogs()"><option value="">All roles</option>${(d.roles || []).map((x) => `<option value="${escAttr(x)}" ${r.role === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
        <button class="btn btn-outline btn-sm" onclick="repReloadLogs()">⟳ Refresh</button>
      </div></div>
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">User Logs</b><span class="flex gap-8 items-center"><span class="small muted">${rows.length} entries</span><button class="btn btn-outline btn-xs" onclick="repExport('logs','csv')">CSV</button><button class="btn btn-outline btn-xs" onclick="repExport('logs','pdf')">PDF</button></span></div>
      <div style="overflow:auto;max-height:640px"><table class="tbl"><thead><tr><th>#</th><th>TIME</th><th>USER</th><th>ROLE</th><th>ACTION</th><th>IP</th></tr></thead><tbody>
        ${rows.map((l, i) => `<tr><td class="muted">${i + 1}</td><td class="nowrap small">${esc(shortDT(l.created_at))}</td><td><b>${esc(l.user)}</b></td><td><span class="badge badge-gray">${esc(l.role)}</span></td><td>${esc(l.action)}</td><td class="nowrap small">${esc(l.ip || '—')}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty"><div class="t">No log entries match</div></div></td></tr>'}
      </tbody></table></div></div>`;
  } else if (tab === 'service') {
    const d = r.service || {}; const s = d.summary || {}; const rows = d.Data || [];
    body = `<div class="kpi-grid">
      <div class="kpi blue"><div class="label">Clients</div><div class="value">${s.clients || 0}</div><div class="sub">Service records</div></div>
      <div class="kpi green"><div class="label">Active</div><div class="value">${s.active || 0}</div><div class="sub">Subscription active</div></div>
      <div class="kpi amber"><div class="label">Expiring ≤ ${d.days || 3} days</div><div class="value">${s.expiring || 0}</div><div class="sub">Send renewal alerts</div></div>
      <div class="kpi red"><div class="label">Expired</div><div class="value">${s.expired || 0}</div><div class="sub">Panel blocked</div></div>
    </div>
    <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Service Reports <span class="small muted" style="font-weight:500">· as of ${esc(d.today || TODAY_STR)} · MRR ${fmtMoney(s.mrr || 0)}</span></b><span class="flex gap-8"><button class="btn btn-outline btn-xs" onclick="repExport('service','csv')">CSV</button><button class="btn btn-outline btn-xs" onclick="repExport('service','pdf')">PDF</button><button class="btn btn-outline btn-xs" onclick="repExport('service','xlsx')">Excel</button></span></div>
      <div style="overflow:auto"><table class="tbl" style="min-width:1100px"><thead><tr><th>CLIENT</th><th>PLAN</th><th>TYPE</th><th>SERVICE END</th><th class="num">DAYS LEFT</th><th>STATUS</th><th class="num">MRR</th><th>SUBADMIN</th><th>PANEL</th><th>CONTACT</th></tr></thead><tbody>
        ${rows.map((x) => `<tr><td><b>@${esc(x.username)}</b><div class="small muted">${esc(x.name || '')}</div></td><td>${esc(x.plan)}</td><td><span class="badge badge-gray">${esc(x.account_type)}</span></td><td class="nowrap">${esc(x.service_end)}</td><td class="num ${x.days_left < 0 ? 'pnl-neg' : (x.days_left <= (d.days || 3) ? 'pnl-pos' : '')}"><b>${x.days_left < 0 ? 'Expired ' + Math.abs(x.days_left) + 'd ago' : x.days_left + 'd'}</b></td><td><span class="badge ${x.status === 'Active' ? 'badge-green' : x.status === 'Expiring' ? 'badge-amber' : 'badge-red'}">${esc(x.status)}</span></td><td class="num">${fmtMoney(x.mrr)}</td><td>${esc(x.subadmin)}</td><td><span class="badge ${x.panel_status === 'On' ? 'badge-green' : 'badge-gray'}">${esc(x.panel_status)}</span></td><td class="small">${esc(x.email || '—')}<br>${esc(x.phone || '')}</td></tr>`).join('') || '<tr><td colspan="10"><div class="empty"><div class="t">No service records</div></div></td></tr>'}
      </tbody></table></div></div>`;
  } else if (tab === 'expiry') {
    const n = r.notif || {}; const exp = n.expiring || [];
    body = `<div class="ai-banner ${exp.length ? 'warn' : 'ok'} mb-16">⏰ <b>Expiry notifications:</b> clients with subscription ending within <b>${n.days || 3} day(s)</b> (configurable in System &amp; SMTP). ${exp.length ? 'These clients will be blocked automatically once expired.' : 'No clients are expiring in this window.'} <a href="#/admin/system" style="text-decoration:underline;margin-left:6px">Configure SMTP &amp; alert days →</a></div>
      <div class="kpi-grid">
        <div class="kpi amber"><div class="label">Expiring Soon</div><div class="value">${exp.length}</div><div class="sub">Within ${n.days || 3} day(s) of ${esc(TODAY_STR)}</div></div>
        <div class="kpi red"><div class="label">Already Expired</div><div class="value">${n.expired_count || 0}</div><div class="sub">Panel access blocked</div></div>
        <div class="kpi blue"><div class="label">Alert Window</div><div class="value">${n.days || 3} days</div><div class="sub">Configurable in settings</div></div>
        <div class="kpi teal"><div class="label">SMTP Delivery</div><div class="value" style="font-size:14px">Email alerts</div><div class="sub">Configure SMTP in System &amp; SMTP</div></div>
      </div>
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Expiring Clients (≤ ${n.days || 3} days)</b><button class="btn btn-teal btn-sm" onclick="repSendExpiryAlerts()">✉ Send Expiry Alerts Now</button></div>
        ${exp.length ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>CLIENT</th><th>PLAN</th><th>SERVICE END</th><th class="num">DAYS LEFT</th><th>EMAIL</th><th>PHONE</th><th>ACCOUNT TYPE</th></tr></thead><tbody>${exp.map((x) => `<tr><td><b>@${esc(x.username)}</b><div class="small muted">${esc(x.name || '')}</div></td><td>${esc(x.plan)}</td><td>${esc(x.service_end)}</td><td class="num"><span class="badge ${x.days_left <= 1 ? 'badge-red' : 'badge-amber'}">${x.days_left} day${x.days_left === 1 ? '' : 's'}</span></td><td class="small">${esc(x.email || '—')}</td><td class="small">${esc(x.phone || '—')}</td><td><span class="badge badge-gray">${esc(x.account_type)}</span></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><div class="ico">✅</div><div class="t">No expiring clients in the alert window</div><div class="s">You will see clients here when their service end date is within the configured number of days.</div></div>'}
      </div>`;
  }
  const html = `${pageHead('Reports & Logs', 'Reports & Logs', 'Client Activity, User Logs, Service Reports and Expiry Notifications — all computed from live activity, trades, orders and subscriptions', `<span class="badge badge-teal">Admin</span><button class="btn btn-outline btn-sm" onclick="repLoadCurrent()">⟳ Refresh</button>`)}
    ${tabs}${body}`;
  renderShell('#/admin/reports', html);
}
async function repReloadLogs() { if (!PAGE.rep) return; PAGE.rep.logs = await api('/reports/user-logs?limit=400&q=' + encodeURIComponent(PAGE.rep.q || '') + '&role=' + encodeURIComponent(PAGE.rep.role || '')); if (PAGE.rep.tab === 'logs') { const d = PAGE.rep.logs || {}; const rows = d.Data || []; const tb = document.querySelector('#page table tbody'); const cnt = document.querySelector('#page .card-title .small.muted'); if (tb) tb.innerHTML = rows.map((l, i) => `<tr><td class="muted">${i + 1}</td><td class="nowrap small">${esc(shortDT(l.created_at))}</td><td><b>${esc(l.user)}</b></td><td><span class="badge badge-gray">${esc(l.role)}</span></td><td>${esc(l.action)}</td><td class="nowrap small">${esc(l.ip || '—')}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty"><div class="t">No log entries match</div></div></td></tr>'; } }
function repExport(tab, fmt) {
  const r = PAGE.rep || {}; let title = 'Report', cols = [], rows = [];
  if (tab === 'activity' && r.activity) { title = 'Client Activity Report'; cols = ['Client', 'Name', 'Plan', 'Status', 'Trades', 'Trades 7d', 'PnL', 'Orders', 'Open Positions', 'Logins', 'Last Login', 'Last Activity']; rows = (r.activity.Data || []).map((x) => ['@' + x.username, x.name, x.plan, x.status, x.trades, x.trades_7d, x.pnl, x.orders, x.open_positions, x.login_count, x.last_login, x.last_activity]); }
  else if (tab === 'logs' && r.logs) { title = 'User Logs'; cols = ['#', 'Time', 'User', 'Role', 'Action', 'IP']; rows = (r.logs.Data || []).map((l, i) => [i + 1, l.created_at, l.user, l.role, l.action, l.ip || '']); }
  else if (tab === 'service' && r.service) { title = 'Service Reports'; cols = ['Client', 'Name', 'Plan', 'Account Type', 'Service End', 'Days Left', 'Status', 'MRR', 'Subadmin', 'Panel', 'Email']; rows = (r.service.Data || []).map((x) => ['@' + x.username, x.name, x.plan, x.account_type, x.service_end, x.days_left, x.status, x.mrr, x.subadmin, x.panel_status, x.email]); }
  exportGenericTable(title, cols, rows, fmt);
}
function repSendExpiryAlerts() {
  confirmDialog('Send expiry alerts?', 'Attempt to email every client expiring within the alert window using the configured SMTP server. If SMTP is not configured, attempts are logged as failed.', async () => {
    const d = await api('/notifications/expiry/send', 'POST', {});
    toast((d && d.message) || 'Done', d && d.Status ? 'success' : 'warn');
    if (PAGE.rep) { PAGE.rep.notif = await api('/notifications'); if (PAGE.rep.tab === 'expiry') repPaint(); }
  }, 'Send Alerts');
}

/* ==========================================================================
   SYSTEM & SMTP SETTINGS
   ========================================================================== */
async function pageSystem() {
  const d = await api('/system/settings'); if (!d || !d.Status) return;
  PAGE.sysData = d.Data || {}; PAGE.sysLogs = d.email_log || [];
  const s = PAGE.sysData;
  const html = `${pageHead('System & SMTP', 'System & SMTP', 'SMTP mail server, expiry notification settings, timezone, maintenance mode and outbound email log', `<span class="badge badge-teal">Admin</span>`)}
    <div class="grid-2 mb-16">
      <div class="card"><div class="card-title">✉️ SMTP Mail Settings</div>
        <form id="sys-form" class="form-grid" onsubmit="return false">
          ${field('SMTP Host', inp('smtp_host', s.smtp_host || '', 'text', 'placeholder="smtp.gmail.com"'))}
          ${field('SMTP Port', inp('smtp_port', s.smtp_port || '587', 'number', 'min="1" max="65535"'))}
          ${field('SMTP Username', inp('smtp_user', s.smtp_user || '', 'text', 'placeholder="alerts@yourdomain.com"'))}
          ${field('SMTP Password / App Password', inp('smtp_pass', '', 'password', 'placeholder="' + (s.smtp_pass_set ? '•••••••• (saved — leave blank to keep)' : 'Not set') + '" autocomplete="new-password"'))}
          ${field('From Address', inp('smtp_from', s.smtp_from || '', 'email', 'placeholder="Aries Alerts <alerts@yourdomain.com>"'))}
          ${field('Alert Notification Email', inp('alert_email', s.alert_email || '', 'email', 'placeholder="ops@yourdomain.com"'))}
          <div class="field"><label>Encryption</label><label class="flex items-center gap-8" style="font-size:12.5px;padding:8px 0"><input type="checkbox" id="sys-tls" ${s.smtp_tls === '1' ? 'checked' : ''}> Use STARTTLS (port 587)</label></div>
          <div class="field"><label>Maintenance Mode</label><label class="flex items-center gap-8" style="font-size:12.5px;padding:8px 0"><input type="checkbox" id="sys-maint" ${s.maintenance_mode === '1' ? 'checked' : ''}> Maintenance mode flag (shown to admins)</label></div>
          ${field('Expiry Notification Window (days)', inp('notify_expiry_days', s.notify_expiry_days || '3', 'number', 'min="1" max="60"'))}
          ${field('System Timezone', inp('system_timezone', s.system_timezone || 'Asia/Kolkata'))}
        </form>
        <div class="flex wrap gap-8" style="margin-top:12px"><button class="btn btn-teal btn-sm" onclick="saveSystemSettings()">💾 Save Settings</button><button class="btn btn-outline btn-sm" onclick="sysTestEmail()">✉ Send Test Email</button><a class="btn btn-outline btn-sm" href="#/admin/reports">⏰ Expiry Alerts</a></div>
        <div class="small muted" style="margin-top:8px">Test email is sent to the Alert Notification Email (or your account email). Without an SMTP host, delivery fails with a clear message and is logged below.</div>
      </div>
      <div class="card"><div class="card-title">ℹ️ Notification Rules &amp; Status</div>
        <div class="ai-banner ${s.smtp_host ? 'ok' : 'warn'}" style="margin-bottom:12px">${s.smtp_host ? '● SMTP host configured: <b>' + esc(s.smtp_host) + ':' + esc(s.smtp_port) + '</b>' : '⚠ SMTP is not configured yet — email alerts (test / expiry) will be logged as FAILED until a host &amp; From address are saved.'}</div>
        <div class="stat-row mb-12">
          <div class="stat-mini"><div class="l">Expiry Alert Window</div><div class="v">${esc(String(s.notify_expiry_days || 3))} days</div></div>
          <div class="stat-mini"><div class="l">Data Feed</div><div class="v">${esc(s.data_feed || 'Active')}</div></div>
          <div class="stat-mini"><div class="l">Timezone</div><div class="v" style="font-size:13px">${esc(s.system_timezone || 'Asia/Kolkata')}</div></div>
        </div>
        <div class="small muted" style="line-height:1.7">• Clients with subscription ending within the alert window are flagged in <b>Reports &amp; Logs → Expiry Alerts</b> and on the Admin dashboard.<br>• <b>Send Expiry Alerts Now</b> emails those clients (requires SMTP).<br>• Company name, logo, favicon &amp; theme are managed on <a href="#/admin/branding">Branding &amp; Themes</a>.<br>• Client login/action history is in <b>Reports &amp; Logs → User Logs</b>.</div>
      </div>
    </div>
    <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Outbound Email Log</b><span class="small muted">${(PAGE.sysLogs || []).length} recent attempts</span></div>
      ${(PAGE.sysLogs || []).length ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>TIME</th><th>TO</th><th>SUBJECT</th><th>KIND</th><th>STATUS</th><th>ERROR / DETAIL</th></tr></thead><tbody>${PAGE.sysLogs.map((l) => `<tr><td class="muted">${l.id}</td><td class="nowrap small">${esc(shortDT(l.created_at))}</td><td class="small">${esc(l.to_addr || '—')}</td><td class="small">${esc(l.subject || '')}</td><td><span class="badge badge-gray">${esc(l.kind || 'mail')}</span></td><td><span class="badge ${l.status === 'SENT' ? 'badge-green' : 'badge-red'}">${esc(l.status)}</span></td><td class="small muted">${esc(l.error || 'Delivered')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><div class="ico">📭</div><div class="t">No email attempts yet</div><div class="s">Test emails and expiry notification attempts are recorded here with status and error details.</div></div>'}</div>`;
  renderShell('#/admin/system', html);
}
async function saveSystemSettings() {
  const f = readForm('#sys-form');
  const body = { smtp_host: f.smtp_host, smtp_port: f.smtp_port, smtp_user: f.smtp_user, smtp_from: f.smtp_from, alert_email: f.alert_email, notify_expiry_days: f.notify_expiry_days, system_timezone: f.system_timezone, smtp_tls: $('#sys-tls').checked, maintenance_mode: $('#sys-maint').checked };
  if (f.smtp_pass) body.smtp_pass = f.smtp_pass;
  const d = await api('/system/settings', 'PUT', body);
  if (d && d.Status) { toast(d.message || 'Settings saved', 'success'); await pageSystem(); } else toast((d && d.message) || 'Failed to save settings', 'error');
}
async function sysTestEmail() {
  const to = ($('#f-alert_email') || {}).value || '';
  const d = await api('/system/test-email', 'POST', { to });
  toast((d && d.message) || 'Done', d && d.Status ? 'success' : 'warn');
  if (PAGE.sysData) { const g = await api('/system/settings'); if (g && g.Status) { PAGE.sysLogs = g.email_log || []; } }
  await pageSystem();
}

/* ==========================================================================
   THEMES & BRANDING
   ========================================================================== */
async function pageBranding() {
  const d = await api('/branding');
  if (!d || !d.Status) return;
  PAGE.brandEdit = { active_theme: d.active || 'default', company_name: d.company_name || 'Aries India Research', logo_url: d.logo_url || '', favicon_url: d.favicon_url || '', brand_color: d.brand_color || '', themes: d.themes || [] };
  brandPaint();
}
function brandPaint() {
  const b = PAGE.brandEdit; if (!b) return;
  const cards = (b.themes || []).map((t) => `<div class="theme-card ${b.active_theme === t.id ? 'active' : ''}" onclick="brandPickTheme('${t.id}')">
    <div class="theme-preview theme-prev-${t.id}"><div class="tp-side"></div><div class="tp-main"><div class="tp-top"></div><div class="tp-card"></div><div class="tp-row"></div><div class="tp-row short"></div></div></div>
    <div class="flex items-center justify-between" style="margin-top:9px"><b>${esc(t.name)}</b>${b.active_theme === t.id ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-gray">Click to apply</span>'}</div>
    <div class="small muted" style="margin:4px 0 7px">${esc(t.desc)}</div>
    <div class="flex gap-6">${(t.swatches || []).map((c) => `<span class="swatch" style="background:${escAttr(c)}" title="${escAttr(c)}"></span>`).join('')}</div>
  </div>`).join('');
  const lp = brandLogoHtml(b);
  const html = `${pageHead('Branding & Themes', 'Branding & Themes', 'Switch between the 4 panel themes (Default, DeepMind, TradeDesk, QuantDesk) and configure company name, logo, favicon and brand colour', `<span class="badge badge-teal">Admin</span><button class="btn btn-outline btn-sm" onclick="brandReset()">↺ Reset to Default</button>`)}
    <div class="card mb-16"><div class="card-title">🎨 Panel Theme <span class="sub">Click a theme card to preview instantly across the whole panel</span></div><div class="theme-grid">${cards}</div></div>
    <div class="grid-2">
      <div class="card"><div class="card-title">🏢 Company &amp; Branding</div>
        <form id="brand-form" class="form-grid" onsubmit="return false">
          ${field('Company Name *', inp('company_name', b.company_name, 'text', 'maxlength="60" oninput="PAGE.brandEdit.company_name=this.value; brandPreviewUpdate()"'), 'span2')}
          ${field('Logo URL (or upload image)', inp('logo_url', b.logo_url && !b.logo_url.startsWith('data:') ? b.logo_url : '', 'text', 'placeholder="https://... or /assets/logo.png" oninput="PAGE.brandEdit.logo_url=this.value; brandPreviewUpdate()"'))}
          ${field('Upload Logo', '<input type="file" accept="image/*" onchange="brandFilePicked(this, \'logo_url\')">')}
          ${field('Favicon URL (or upload icon)', inp('favicon_url', b.favicon_url && !b.favicon_url.startsWith('data:') ? b.favicon_url : '', 'text', 'placeholder="https://.../favicon.ico" oninput="PAGE.brandEdit.favicon_url=this.value; brandPreviewUpdate()"'))}
          ${field('Upload Favicon', '<input type="file" accept="image/*" onchange="brandFilePicked(this, \'favicon_url\')">')}
          ${field('Brand Colour', `<div class="flex gap-8 items-center"><input type="color" id="f-brand_color" value="${escAttr(b.brand_color || '#0d9488')}" oninput="PAGE.brandEdit.brand_color=this.value; brandPreviewUpdate()" style="width:54px;padding:2px;height:36px"><button type="button" class="btn btn-outline btn-xs" onclick="brandClearColor()">Use theme default</button></div>`, 'span2')}
        </form>
        <div class="flex wrap gap-8" style="margin-top:12px"><button class="btn btn-teal btn-sm" onclick="saveBranding()">💾 Save Branding</button><button class="btn btn-outline btn-sm" onclick="brandPreview()">👁 Preview</button></div>
        <div class="small muted" style="margin-top:8px">Changes apply to the login page and every panel for all roles. Theme &amp; branding are public (cached in browser), saved in settings.</div>
      </div>
      <div class="card"><div class="card-title">Live Preview</div>
        <div class="brand-preview" id="brand-preview">
          <div class="bp-side"><div class="brand-logo" data-brand-logo>${lp}</div><b data-brand-name>${esc(b.company_name)}</b><div class="small muted">Admin Panel</div></div>
          <div class="bp-main"><div class="bp-top"></div><div class="bp-title" data-brand-name>${esc(b.company_name)}</div><div class="bp-sub">Strategy Automation Panel — powered by ${esc(b.company_name)}</div><div class="bp-kpis"><span></span><span></span><span></span></div><div class="bp-card"></div></div>
        </div>
        <div class="small muted" style="margin-top:10px">Theme active: <b>${esc((b.themes.find((t) => t.id === b.active_theme) || {}).name || b.active_theme)}</b> · Logo: ${b.logo_url ? 'custom image' : 'auto initials'} · Favicon: ${b.favicon_url ? 'custom' : 'auto'}</div>
      </div>
    </div>`;
  renderShell('#/admin/branding', html);
  const prev = $('#brand-preview');
  if (prev) { prev.setAttribute('data-theme', b.active_theme); if (b.brand_color) { prev.style.setProperty('--teal', b.brand_color); prev.style.setProperty('--teal-d', b.brand_color); } else { prev.style.removeProperty('--teal'); prev.style.removeProperty('--teal-d'); } }
}
function brandPickTheme(id) { if (!PAGE.brandEdit) return; PAGE.brandEdit.active_theme = id; applyBranding({ ...currentBranding(), ...PAGE.brandEdit, active: id }); brandPaint(); toast('Previewing theme: ' + id, 'success'); }
function brandPreviewUpdate() {
  const b = PAGE.brandEdit; if (!b) return;
  applyBranding({ ...currentBranding(), ...b, active: b.active_theme });
  const prev = $('#brand-preview'); if (prev) { prev.setAttribute('data-theme', b.active_theme); if (b.brand_color) { prev.style.setProperty('--teal', b.brand_color); prev.style.setProperty('--teal-d', b.brand_color); } else { prev.style.removeProperty('--teal'); prev.style.removeProperty('--teal-d'); } }
}
function brandPreview() { const b = PAGE.brandEdit; if (!b) return; brandPreviewUpdate(); applyBranding({ ...currentBranding(), ...b, active: b.active_theme }); const prev = $('#brand-preview'); if (prev) { prev.outerHTML = prev.outerHTML; } toast('Theme preview applied — click Save Branding to persist', 'success'); }
function brandClearColor() { if (!PAGE.brandEdit) return; PAGE.brandEdit.brand_color = ''; applyBranding({ ...currentBranding(), ...PAGE.brandEdit, active: PAGE.brandEdit.active_theme }); brandPaint(); }
function brandFilePicked(input, key) {
  const f = input.files && input.files[0]; if (!f) return;
  if (f.size > 220 * 1024) { toast('Image too large — use an image under 220 KB or a hosted URL', 'warn'); return; }
  const rd = new FileReader();
  rd.onload = () => { if (!PAGE.brandEdit) return; PAGE.brandEdit[key] = String(rd.result || ''); const ff = $('#f-' + key); if (ff) ff.value = ''; applyBranding({ ...currentBranding(), ...PAGE.brandEdit, active: PAGE.brandEdit.active_theme }); brandPaint(); toast(key === 'logo_url' ? 'Logo loaded into preview — Save Branding to apply' : 'Favicon loaded into preview — Save Branding to apply', 'success'); };
  rd.readAsDataURL(f);
}
async function saveBranding() {
  const b = PAGE.brandEdit; if (!b) return;
  const d = await api('/branding', 'PUT', { active_theme: b.active_theme, company_name: b.company_name, logo_url: b.logo_url, favicon_url: b.favicon_url, brand_color: b.brand_color });
  if (d && d.Status) {
    state.branding = d; try { localStorage.setItem('ap_branding', JSON.stringify(d)); } catch (e) {}
    applyBranding(d); toast(d.message || 'Branding saved', 'success'); await pageBranding();
  } else toast((d && d.message) || 'Failed to save branding', 'error');
}
async function brandReset() {
  confirmDialog('Reset branding & theme?', 'Switch back to the Default theme, original company name and remove custom logo / favicon / brand colour?', async () => {
    const d = await api('/branding', 'PUT', { active_theme: 'default', company_name: 'Aries India Research', logo_url: '', favicon_url: '', brand_color: '' });
    if (d && d.Status) { state.branding = d; try { localStorage.setItem('ap_branding', JSON.stringify(d)); } catch (e) {} applyBranding(d); toast('Branding reset to default', 'success'); await pageBranding(); } else toast((d && d.message) || 'Reset failed', 'error');
  }, 'Reset Branding');
}


/* ==========================================================================
   LIVE OPTION CHAIN TERMINAL (item 7) — Option Chain / Trade / Open Position
   Real NSE CE/PE LTP, OI, volume + manual trade control (StrategyTradeControl)
   ========================================================================== */
const OCT_SYMBOLS = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'RELIANCE', 'HDFCBANK', 'TCS', 'INFY', 'ICICIBANK', 'SBIN', 'SENSEX'];
function octState() {
  if (!PAGE.oc || !PAGE.oc._v2) {
    const old = PAGE.oc || {};
    PAGE.oc = { _v2: true, symbol: old.symbol && OCT_SYMBOLS.includes(old.symbol) ? old.symbol : 'NIFTY', expiry: '', data: null, tab: 'chain', timer: null, positions: [], orders: [], posSummary: {}, trade: { strike: null, option_type: 'CE', side: 'BUY', lots: 1, target_points: 0, sl_points: 0 } };
  }
  return PAGE.oc;
}
function octStopTimer() { if (PAGE.oc && PAGE.oc.timer) { clearInterval(PAGE.oc.timer); PAGE.oc.timer = null; } }
function octFindStrike(d, strike) { return ((d && d.strikes) || []).find((x) => Math.abs(Number(x.strike) - Number(strike)) < 1e-6) || null; }
function octEnsureTrade(s) {
  const d = s.data; if (!d) return;
  const tr = s.trade || (s.trade = { strike: null, option_type: 'CE', side: 'BUY', lots: 1, target_points: 0, sl_points: 0 });
  if (!octFindStrike(d, tr.strike)) {
    const atm = (d.strikes || []).find((x) => x.atm) || (d.strikes || [])[Math.floor((d.strikes || []).length / 2)];
    if (atm) tr.strike = atm.strike;
  }
  if (!tr.option_type) tr.option_type = 'CE'; if (!tr.side) tr.side = 'BUY'; if (!tr.lots) tr.lots = 1;
}
function octSourceBadgeHtml(d) {
  if (d && d.source === 'NSE') return `<span class="badge badge-green">● NSE REAL CHAIN</span>`;
  return `<span class="badge badge-amber">SIMULATED FALLBACK</span>`;
}
async function octFetchChain(sym, expiry) {
  const d = await api('/optionchain?symbol=' + encodeURIComponent(sym) + (expiry ? '&expiry=' + encodeURIComponent(expiry) : ''));
  if (!d || !d.Status) return null;
  const s = octState(); s.data = d; s.expiry = d.expiry || ''; octEnsureTrade(s); return d;
}
async function pageOptionChain() {
  const s = octState();
  octStopTimer();
  if (!s.data || s.data.symbol !== s.symbol) { s.trade.strike = null; }
  await octFetchChain(s.symbol, s.expiry);
  if (!s.data) return;
  if (s.tab === 'positions') await octLoadPositions();
  octPaint();
  s.timer = setInterval(octTick, 12000);
}
async function octTick() {
  const s = PAGE.oc;
  if (!s || !s._v2 || !location.hash.includes('option-chain') || !state.token || !document.getElementById('oct-root')) { octStopTimer(); return; }
  if (s.tab === 'positions') { await octLoadPositions(true); return; }
  const d = await api('/optionchain?symbol=' + encodeURIComponent(s.symbol) + (s.expiry ? '&expiry=' + encodeURIComponent(s.expiry) : ''));
  if (d && d.Status) {
    s.data = d; s.expiry = d.expiry || s.expiry; octEnsureTrade(s);
    if (s.tab === 'chain' && document.getElementById('oct-root')) {
      const b = $('#oct-body'); if (b) b.innerHTML = octRowsHtml(d);
      octUpdateSpotDom(); octUpdateTradePreview();
    } else if (s.tab === 'trade') { octUpdateTradePreview(); }
  }
}
function octUpdateSpotDom() {
  const s = PAGE.oc; const d = s && s.data; if (!d) return;
  const sp = $('#oct-spot'); if (sp) sp.textContent = fmtNum(d.spot);
  const chg = $('#oct-spot-chg'); if (chg) chg.innerHTML = d.spot_change_pct != null ? ocSpotChgHtml(d) : `<span class="tag-chip">Underlying ${fmtNum(d.underlying || d.spot)}</span>`;
  const src = $('#oct-spot-src'); if (src) src.innerHTML = octSourceBadgeHtml(d) + (d.feed_timestamp ? ` <span class="small muted">NSE feed ${esc(d.feed_timestamp)}</span>` : '') + (d.fetched_at ? ` <span class="small muted">· fetched ${esc(String(d.fetched_at).slice(11))}</span>` : '');
  const up = $('#oc-updated'); if (up) up.textContent = 'Auto-refresh every 12s · updated ' + new Date().toLocaleTimeString('en-IN', { hour12: false });
}
function octRowsHtml(d) {
  return ((d && d.strikes) || []).map((s) => {
    const ce = s.ce || {}, pe = s.pe || {};
    const chg = (c) => `<span class="${Number(c) >= 0 ? 'pnl-pos' : 'pnl-neg'}">${Number(c || 0) >= 0 ? '+' : ''}${Number(c || 0).toFixed(2)}%</span>`;
    const itmCls = (leg, side) => (leg.itm ? 'oct-itm-cell' : '');
    return `<tr class="${s.atm ? 'oc-atm' : ''}">
      <td class="num ${ce.itm ? 'oct-itm-cell' : ''}" style="text-align:right">${ocFmtOI(ce.oi)}</td>
      <td class="num">${chg(ce.chg_pct)}</td>
      <td class="num"><span class="oct-ld" onclick="octOpenTrade('CE', ${Number(s.strike)})" title="Click to trade this CALL">${fmtNum(ce.ltp)}<small>+</small></span></td>
      <td class="num">${ocFmtVol(ce.vol)}</td>
      <td class="num small muted">${ce.iv != null ? Number(ce.iv).toFixed(1) : '—'}</td>
      <td class="oc-strike">${s.atm ? '<span class="badge badge-teal">ATM</span><br>' : ''}${Number(s.strike).toLocaleString('en-IN')}</td>
      <td class="num small muted">${pe.iv != null ? Number(pe.iv).toFixed(1) : '—'}</td>
      <td class="num">${ocFmtVol(pe.vol)}</td>
      <td class="num"><span class="oct-ld" onclick="octOpenTrade('PE', ${Number(s.strike)})" title="Click to trade this PUT">${fmtNum(pe.ltp)}<small>+</small></span></td>
      <td class="num">${chg(pe.chg_pct)}</td>
      <td class="num ${pe.itm ? 'oct-itm-cell' : ''}">${ocFmtOI(pe.oi)}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="11"><div class="empty"><div class="t">No strikes available</div></div></td></tr>';
}
function octQuoteCardHtml(s) {
  const d = s.data || {}; const tr = s.trade || {}; const row = octFindStrike(d, tr.strike);
  if (!row) return '<div class="empty small">Select a strike to see live quote</div>';
  const leg = (tr.option_type === 'CE' ? row.ce : row.pe) || {};
  const lot = Number(d.lot_size || 1); const lots = Math.max(1, Number(tr.lots || 1)); const qty = lots * lot;
  const px = Number(tr.price || leg.ltp || 0); const val = px * qty;
  const money = d.spot > tr.strike ? (tr.option_type === 'CE' ? 'ITM' : 'OTM') : (d.spot < tr.strike ? (tr.option_type === 'CE' ? 'OTM' : 'ITM') : 'ATM');
  return `<div class="oct-ticket-quote">
    <div class="flex items-center justify-between wrap gap-8"><div><span class="badge ${tr.option_type === 'CE' ? 'badge-green' : 'badge-red'}">${tr.option_type === 'CE' ? 'CALL' : 'PUT'} ${Number(row.strike).toLocaleString('en-IN')}</span> <span class="tag-chip">${money}</span> <span class="tag-chip gray">${esc(d.expiry || '')}</span></div><div class="small muted">Lot ${lot}</div></div>
    <div class="oct-big-px ${Number(leg.chg_pct || 0) >= 0 ? 'pnl-pos' : 'pnl-neg'}">${fmtNum(leg.ltp)} <span class="small">${Number(leg.chg || 0) >= 0 ? '+' : ''}${fmtNum(leg.chg || 0)} (${Number(leg.chg_pct || 0) >= 0 ? '+' : ''}${Number(leg.chg_pct || 0).toFixed(2)}%)</span></div>
    <div class="oct-qgrid">
      <div><span>Open Interest</span><b>${ocFmtOI(leg.oi)}</b><small>${Number(leg.oi_chg_pct || 0) >= 0 ? '+' : ''}${Number(leg.oi_chg_pct || 0).toFixed(1)}% OI chg</small></div>
      <div><span>Volume</span><b>${ocFmtVol(leg.vol)}</b><small>traded today</small></div>
      <div><span>Implied Volatility</span><b>${leg.iv != null ? Number(leg.iv).toFixed(2) + '%' : '—'}</b><small>NSE IV</small></div>
      <div><span>Bid / Ask</span><b>${leg.bid ? fmtNum(leg.bid) : '—'} / ${leg.ask ? fmtNum(leg.ask) : '—'}</b><small>live depth</small></div>
    </div>
    <div class="oct-calc"><span>${tr.side} ${lots} lot × ${lot} = <b>${qty}</b> qty</span><span>Premium <b>${fmtNum(px)}</b></span><span>Order value <b>${fmtMoney(val)}</b></span></div>
  </div>`;
}
function octTradeHtml(s) {
  const d = s.data || {}; const tr = s.trade || {};
  const strikeOpts = ((d.strikes) || []).map((x) => `<option value="${Number(x.strike)}" ${Math.abs(Number(tr.strike) - Number(x.strike)) < 1e-6 ? 'selected' : ''}>${Number(x.strike).toLocaleString('en-IN')} · CE ${fmtNum(x.ce && x.ce.ltp)} / PE ${fmtNum(x.pe && x.pe.ltp)}</option>`).join('');
  return `<div class="grid-2">
    <div class="card"><div class="card-title">⚡ Manual Option Order <span class="sub">StrategyTradeControl</span></div>
      <div class="oct-ticket">
        <div class="field"><label>Underlying / Expiry</label><div class="flex gap-8 items-center wrap"><span class="tag-chip">${esc(s.symbol)}</span><span class="tag-chip gray">${esc(d.expiry || '—')}</span><span class="tag-chip gray">Lot size ${Number(d.lot_size || 0)}</span></div></div>
        <div class="field"><label>Side</label><div class="pill-tabs" style="margin-bottom:0"><button class="pill-tab ${tr.side === 'BUY' ? 'active' : ''}" onclick="octSetTrade('side','BUY')">BUY</button><button class="pill-tab ${tr.side === 'SELL' ? 'active' : ''}" onclick="octSetTrade('side','SELL')">SELL</button></div></div>
        <div class="field"><label>Option Type</label><div class="pill-tabs" style="margin-bottom:0"><button class="pill-tab ${tr.option_type === 'CE' ? 'active' : ''}" onclick="octSetTrade('option_type','CE')">CALL (CE)</button><button class="pill-tab ${tr.option_type === 'PE' ? 'active' : ''}" onclick="octSetTrade('option_type','PE')">PUT (PE)</button></div></div>
        <div class="form-grid" style="gap:10px">
          <div class="field span2"><label>Strike *</label><select id="oct-strike" onchange="octUpdateTradePreview()">${strikeOpts}</select></div>
          <div class="field"><label>Lots *</label><input type="number" id="oct-lots" min="1" max="100" value="${Number(tr.lots || 1)}" oninput="octUpdateTradePreview()"></div>
          <div class="field"><label>Order Type</label><select disabled><option>MARKET</option></select></div>
          <div class="field"><label>Reference Price (₹)</label><input type="number" id="oct-price" step="0.05" min="0" value="${fmtRaw(tr.price || (octFindStrike(d, tr.strike) && (tr.option_type === 'CE' ? octFindStrike(d, tr.strike).ce.ltp : octFindStrike(d, tr.strike).pe.ltp)) || 0)}" oninput="octUpdateTradePreview(true)"></div>
          <div class="field"><label>Target (premium pts, optional)</label><input type="number" id="oct-target" min="0" step="0.05" value="${Number(tr.target_points || 0)}" oninput="octUpdateTradePreview()"></div>
          <div class="field"><label>Stop Loss (premium pts, optional)</label><input type="number" id="oct-sl" min="0" step="0.05" value="${Number(tr.sl_points || 0)}" oninput="octUpdateTradePreview()"></div>
        </div>
        <div class="small muted" style="margin:8px 0 10px;line-height:1.6">Orders route through the broker adapters when <b>Live Order Routing</b> is ON, your <b>Live Trading</b> is ON and a broker is connected — otherwise a paper fill is recorded. Every order writes to Orders, Trade Response (broker JSON) and Open Positions (square off any time).</div>
        <button class="btn btn-teal" style="width:100%;padding:11px" onclick="octPlaceTrade()">⚡ Place ${esc(tr.side || 'BUY')} Order — ${esc(s.symbol)} ${tr.option_type || 'CE'}</button>
      </div>
    </div>
    <div class="card"><div class="card-title">Live Quote &amp; Order Value</div><div id="oct-preview">${octQuoteCardHtml(s)}</div>
      <div class="small muted" style="margin-top:10px;line-height:1.65">• Click any <b>CALL LTP</b> or <b>PUT LTP</b> in the Option Chain tab to jump straight into a trade for that strike.<br>• Positions are marked with the latest real option premium from the NSE chain and can be squared off from <b>Open Position</b> or <b>Positions &amp; Orders</b>.<br>• Paper mode is always available outside market hours for testing.</div>
    </div>
  </div>`;
}
function fmtRaw(n) { const v = Number(n); return Number.isFinite(v) ? String(+v.toFixed(2)) : '0'; }
function octSetTrade(k, v) { const s = octState(); s.trade[k] = v; if (k === 'option_type' || k === 'side') { s.trade.price = null; } octPaint(); }
function octOpenTrade(opt, strike) { const s = octState(); s.tab = 'trade'; s.trade.option_type = opt; s.trade.strike = strike; s.trade.price = null; octPaint(); }
function octReadTradeInputs(keepPrice) {
  const s = octState(); const tr = s.trade;
  const st = $('#oct-strike'); if (st) tr.strike = Number(st.value);
  const lots = $('#oct-lots'); if (lots) tr.lots = Math.max(1, parseInt(lots.value, 10) || 1);
  const tg = $('#oct-target'); if (tg) tr.target_points = Math.max(0, Number(tg.value) || 0);
  const sl = $('#oct-sl'); if (sl) tr.sl_points = Math.max(0, Number(sl.value) || 0);
  const row = octFindStrike(s.data, tr.strike);
  const leg = row ? (tr.option_type === 'CE' ? row.ce : row.pe) : null;
  const pr = $('#oct-price');
  if (!keepPrice && pr && leg) { tr.price = leg.ltp; pr.value = fmtRaw(leg.ltp); }
  if (keepPrice && pr) tr.price = Number(pr.value) || (leg ? leg.ltp : 0);
  return tr;
}
function octUpdateTradePreview(keepPrice) {
  const s = PAGE.oc; if (!s || !s._v2 || !s.data) return;
  octReadTradeInputs(!!keepPrice);
  const box = $('#oct-preview'); if (box) box.innerHTML = octQuoteCardHtml(s);
  const btn = document.querySelector('.oct-ticket .btn-teal'); if (btn) btn.innerHTML = `⚡ Place ${esc(s.trade.side)} Order — ${esc(s.symbol)} ${s.trade.option_type}`;
}
async function octPlaceTrade() {
  const s = octState(); const d = s.data; if (!d) return;
  const tr = octReadTradeInputs(true);
  if (!octFindStrike(d, tr.strike)) { toast('Select a valid strike', 'warn'); return; }
  const px = Number(tr.price || 0); if (!(px > 0)) { toast('Premium must be greater than 0', 'warn'); return; }
  const btn = document.querySelector('.oct-ticket .btn-teal'); if (btn) { btn.disabled = true; btn.textContent = 'Placing order…'; }
  const res = await api('/optionchain/trade', 'POST', { symbol: s.symbol, expiry: d.expiry || s.expiry, strike: tr.strike, option_type: tr.option_type, side: tr.side, lots: tr.lots, lot_size: d.lot_size, price: px, target_points: tr.target_points, sl_points: tr.sl_points });
  if (btn) btn.disabled = false;
  if (res && res.Status) {
    toast(res.message || 'Order placed', 'success');
    s.tab = 'positions'; await octLoadPositions(); octPaint();
  } else { toast((res && res.message) || 'Order failed', 'error'); octPaint(); }
}
async function octLoadPositions(silent) {
  const s = octState();
  const [p, o] = await Promise.all([api('/positions'), api('/orders')]);
  if (p && p.Status) { s.positions = p.Data || []; s.posSummary = p.summary || {}; }
  if (o && o.Status) { s.orders = o.Data || []; }
  if (silent) { const el = $('#oct-pos-root'); if (el) el.innerHTML = octPositionsHtml(s); }
}
function octPositionsHtml(s) {
  const open = (s.positions || []).filter((p) => p.status === 'OPEN');
  const closed = (s.positions || []).filter((p) => p.status === 'CLOSED').slice(0, 10);
  const sm = s.posSummary || {};
  const k = (cls, label, value, sub) => `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ''}</div></div>`;
  const openRows = open.map((p) => {
    const nj = p.notes_json || {}; const contract = nj.contract || (p.strategy_family === 'Manual Option' ? `${p.symbol} ${nj.strike || ''} ${nj.option_type || ''}` : p.symbol);
    return `<tr><td><b>${esc(p.strategy_name)}</b><div class="small muted">${esc(p.strategy_family)}${nj.manual ? ' · manual' : ''}</div></td><td><b>${esc(contract)}</b></td>
      <td><span class="badge ${p.trade_type === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(p.trade_type)}</span></td><td class="num">${fmtNum(p.qty, 0)}</td><td class="num">${fmtNum(p.entry_price, 2)}</td>
      <td class="num"><b>${fmtNum(p.live_price, 2)}</b></td><td class="num ${pnlCls(p.live_pnl)}">${fmtMoney(p.live_pnl)}<div class="small">${Number(p.live_pnl_pct || 0) >= 0 ? '+' : ''}${Number(p.live_pnl_pct || 0).toFixed(2)}%</div></td>
      <td><span class="badge ${String(p.execution_mode).startsWith('Live') ? 'badge-green' : 'badge-blue'}">${esc(p.execution_mode)}</span></td><td class="nowrap small muted">${esc(shortDT(p.entry_time))}</td>
      <td class="nowrap"><button class="btn btn-danger-soft btn-xs" onclick="octClosePos(${p.id})">Square Off</button></td></tr>`;
  }).join('');
  const closedRows = closed.map((p) => { const nj = p.notes_json || {}; const contract = nj.contract || p.symbol; return `<tr><td>${esc(contract)}</td><td>${esc(p.strategy_name)}</td><td><span class="badge ${p.trade_type === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(p.trade_type)}</span></td><td class="num">${fmtNum(p.qty, 0)}</td><td class="num">${fmtNum(p.entry_price, 2)}</td><td class="num">${fmtNum(p.exit_price, 2)}</td><td class="num ${pnlCls(p.pnl)}">${fmtMoney(p.pnl)}</td><td><span class="badge badge-gray">${esc(String(p.exit_reason || '—').replace('_', ' '))}</span></td><td><span class="badge ${String(p.execution_mode).startsWith('Live') ? 'badge-green' : 'badge-blue'}">${esc(p.execution_mode)}</span></td><td class="nowrap small muted">${esc(shortDT(p.exit_time))}</td></tr>`; }).join('');
  const orderRows = (s.orders || []).slice(0, 15).map((o) => `<tr><td class="nowrap small muted">${esc(shortDT(o.created_at))}</td><td><b>${esc(o.trading_symbol || o.symbol)}</b><div class="small muted">${esc(o.broker_name || '')} ${esc(o.broker_order_id || '')}</div></td><td><span class="badge ${o.transaction_type === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(o.transaction_type)}</span></td><td class="num">${fmtNum(o.quantity, 0)}</td><td class="num">${fmtNum(o.filled_price || o.price, 2)}</td><td><span class="badge ${o.mode === 'LIVE' ? 'badge-green' : 'badge-indigo'}">${esc(o.mode)}</span></td><td><span class="badge ${o.status === 'COMPLETE' ? 'badge-green' : 'badge-red'}">${esc(o.status)}</span></td><td class="small muted">${esc(String(o.message || '').slice(0, 90))}</td></tr>`).join('');
  return `<div class="kpi-grid">
      ${k('blue', 'Open Positions', sm.open_count || open.length, 'Managed manually or by engine')}
      ${k((sm.unrealised_pnl || 0) >= 0 ? 'green' : 'red', 'Unrealised P&L', fmtMoney(sm.unrealised_pnl || 0), 'Marked at live premium / price')}
      ${k((sm.realised_today || 0) >= 0 ? 'green' : 'red', 'Realised Today', fmtMoney(sm.realised_today || 0), `${sm.closed_today || 0} closed today`)}
      ${k('teal', 'Orders', (s.orders || []).length, 'Latest entry & exit orders')}
    </div>
    <div class="card mb-16" style="padding:0;overflow:hidden"><div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Open Positions</b><span class="small muted">Live P&amp;L uses real option premiums when available · Square Off closes at market</span></div>
      ${open.length ? `<div style="overflow:auto"><table class="tbl eng-tbl"><thead><tr><th>STRATEGY</th><th>CONTRACT</th><th>TYPE</th><th class="num">QTY</th><th class="num">ENTRY</th><th class="num">LTP</th><th class="num">LIVE P&amp;L</th><th>MODE</th><th>OPENED</th><th>ACTION</th></tr></thead><tbody>${openRows}</tbody></table></div>` : '<div class="empty"><div class="ico">📦</div><div class="t">No open positions</div><div class="s">Click a CALL/PUT LTP in the Option Chain tab or use the Trade tab to place a manual option order.</div></div>'}
    </div>
    <div class="grid-2">
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Recent Orders</b><span class="small muted">latest ${Math.min(15, (s.orders || []).length)}</span></div>
        ${orderRows ? `<div style="overflow:auto;max-height:420px"><table class="tbl eng-tbl"><thead><tr><th>TIME</th><th>CONTRACT / ORDER</th><th>SIDE</th><th class="num">QTY</th><th class="num">PRICE</th><th>MODE</th><th>STATUS</th><th>RESPONSE</th></tr></thead><tbody>${orderRows}</tbody></table></div>` : '<div class="empty"><div class="ico">🧾</div><div class="t">No orders yet</div></div>'}
      </div>
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Recently Closed</b><a class="small" href="#/user/tradehistory" onclick="event.stopPropagation()">Trade History →</a></div>
        ${closedRows ? `<div style="overflow:auto;max-height:420px"><table class="tbl eng-tbl"><thead><tr><th>CONTRACT</th><th>STRATEGY</th><th>TYPE</th><th class="num">QTY</th><th class="num">ENTRY</th><th class="num">EXIT</th><th class="num">P&amp;L</th><th>REASON</th><th>MODE</th><th>EXIT TIME</th></tr></thead><tbody>${closedRows}</tbody></table></div>` : '<div class="empty"><div class="t">No closed positions yet</div></div>'}
      </div>
    </div>`;
}
function octPaint() {
  const s = octState(); const d = s.data; if (!d) return;
  octEnsureTrade(s);
  const symTabs = OCT_SYMBOLS.map((x) => `<button class="pill-tab ${x === s.symbol ? 'active' : ''}" onclick="octSetSymbol('${x}')">${x}</button>`).join('');
  const expOpts = (d.expiries || []).map((e) => `<option value="${escAttr(e)}" ${e === (s.expiry || d.expiry) ? 'selected' : ''}>${esc(e)}</option>`).join('');
  const openCount = (s.positions || []).filter((p) => p.status === 'OPEN').length;
  const tabBtn = (id, label) => `<button class="pill-tab ${s.tab === id ? 'active' : ''}" onclick="octSetTab('${id}')">${label}</button>`;
  let body = '';
  if (s.tab === 'chain') {
    body = `${d.message ? `<div class="ai-banner warn mb-12">⚠ ${esc(d.message)}</div>` : ''}
      <div class="table-wrap" style="box-shadow:var(--shadow)">
        <table class="tbl oc-tbl" style="min-width:980px"><thead><tr>
          <th class="oc-ce" style="text-align:right">CALL OI</th><th class="oc-ce">CALL CHG%</th><th class="oc-ce">CALL LTP <small>· click to trade</small></th><th class="oc-ce">CALL VOL</th><th class="oc-ce">CALL IV</th>
          <th style="text-align:center">STRIKE</th>
          <th class="oc-pe">PUT IV</th><th class="oc-pe">PUT VOL</th><th class="oc-pe">PUT LTP <small>· click to trade</small></th><th class="oc-pe">PUT CHG%</th><th class="oc-pe" style="text-align:left">PUT OI</th>
        </tr></thead><tbody id="oct-body">${octRowsHtml(d)}</tbody></table>
      </div>
      <div class="small muted" style="margin-top:8px">${d.source === 'NSE' ? 'Real NSE option chain (option-chain-v3) — CE/PE last price, open interest, volume, IV &amp; change are fetched live with a 12s cache. Strikes shown: 13 around ATM.' : 'NSE feed unavailable — simulated ladder around the live spot is shown for continuity and clearly badged.'}</div>`;
  } else if (s.tab === 'trade') {
    body = `${d.message ? `<div class="ai-banner warn mb-12">⚠ ${esc(d.message)}</div>` : ''}${octTradeHtml(s)}`;
  } else {
    body = `<div id="oct-pos-root">${octPositionsHtml(s)}</div>`;
  }
  const html = `${pageHead('Option Chain Terminal', 'Option Chain', 'Live NSE option chain with real CE/PE LTP, OI, volume &amp; IV — place manual option trades and manage open positions', `${octSourceBadgeHtml(d)}<button class="btn btn-outline btn-sm" onclick="octReload()">⟳ Refresh</button>`)}
    <div id="oct-root">
      <div class="card mb-16">
        <div class="flex wrap gap-8 items-center justify-between">
          <div class="pill-tabs" style="margin-bottom:0;flex-wrap:wrap">${symTabs}</div>
          <div class="flex wrap gap-8 items-center">
            <span class="small muted" style="font-weight:700">EXPIRY</span>
            <select id="oct-expiry" style="width:auto;min-width:130px" onchange="octSetExpiry(this.value)">${expOpts || '<option value="">Nearest</option>'}</select>
          </div>
        </div>
        <div class="oc-spot-card" style="margin-top:12px">
          <div><div class="sym">${esc(d.symbol)} · ${esc(d.label || '')} · SPOT</div><div class="px" id="oct-spot">${fmtNum(d.spot)}</div><div id="oct-spot-chg" style="margin-top:4px">${d.spot_change_pct != null ? ocSpotChgHtml(d) : `<span class="tag-chip">Underlying ${fmtNum(d.underlying || d.spot)}</span>`}</div><div id="oct-spot-src" style="margin-top:6px">${octSourceBadgeHtml(d)}${d.feed_timestamp ? ` <span class="small muted">NSE feed ${esc(d.feed_timestamp)}</span>` : ''}${d.fetched_at ? ` <span class="small muted">· fetched ${esc(String(d.fetched_at).slice(11))}</span>` : ''}</div></div>
          <div class="meta"><div>Expiry: <b>${esc(d.expiry || '—')}</b> · Lot size: <b>${Number(d.lot_size || 0)}</b> · Strike step: <b>${Number(d.step || 0)}</b></div><div id="oc-updated">Auto-refresh every 12s</div><div class="small muted">Source: ${esc(d.data_source || '')}</div></div>
        </div>
      </div>
      <div class="flex wrap gap-8 items-center justify-between mb-12">
        <div class="pill-tabs" style="margin-bottom:0">${tabBtn('chain', '⛓ Option Chain')}${tabBtn('trade', '⚡ Trade')}${tabBtn('positions', `📂 Open Position${openCount ? ' (' + openCount + ')' : ''}`)}</div>
        <span class="small muted">Manual trade control · <b>StrategyTradeControl</b> · LIVE when routing enabled, otherwise Paper</span>
      </div>
      ${body}
    </div>`;
  renderShell(location.hash, html);
  octUpdateSpotDom();
}
async function octReload() {
  const s = octState();
  if (s.tab === 'positions') { await octLoadPositions(); octPaint(); toast('Positions refreshed', 'success'); return; }
  const d = await octFetchChain(s.symbol, s.expiry);
  if (d) { octPaint(); toast(d.source === 'NSE' ? 'Live NSE option chain refreshed' : 'Simulated fallback refreshed (NSE unavailable)', d.source === 'NSE' ? 'success' : 'warn'); }
}
async function octSetSymbol(sym) {
  const s = octState(); if (s.symbol === sym && s.data) return;
  s.symbol = sym; s.expiry = ''; s.trade.strike = null; s.trade.price = null;
  await octFetchChain(sym, '');
  if (s.tab === 'positions') await octLoadPositions();
  octPaint();
}
async function octSetExpiry(exp) {
  const s = octState(); s.expiry = exp; s.trade.strike = null; s.trade.price = null;
  await octFetchChain(s.symbol, exp);
  octPaint();
}
async function octSetTab(tab) {
  const s = octState(); s.tab = tab;
  if (tab === 'positions') await octLoadPositions();
  octPaint();
}
function octClosePos(id) {
  confirmDialog('Square off position?', 'Close this open position at the current market price / live option premium?', async () => {
    const d = await api('/positions/close', 'POST', { id });
    if (d && d.Status) { toast(d.message || 'Position closed', 'success'); await octLoadPositions(); octPaint(); }
    else toast((d && d.message) || 'Failed to close position', 'error');
  }, 'Square Off');
}

/* ==========================================================================
   TRADE RESPONSE (broker JSON fields) + REAL ORDER-BOOK RECONCILIATION
   ========================================================================== */
function trFilter() {
  const q = ((PAGE.trFilter && PAGE.trFilter.q) || '').toLowerCase().trim();
  const st = (PAGE.trFilter && PAGE.trFilter.stat) || 'all';
  const rows = (PAGE.trData || []).map((r, i) => ({ r, i })).filter(({ r }) => {
    if (st === 'ok' && r.stat !== 'Ok') return false;
    if (st === 'rejected' && r.stat === 'Ok') return false;
    if (st === 'unmatched' && r.matched) return false;
    if (q && !(`${r.nOrdNo} ${r.username} ${r.symbol} ${r.strategy} ${r.stat} ${r.message} ${r.Orderdetail || ''}`.toLowerCase().includes(q))) return false;
    return true;
  });
  return rows;
}
function trRowsHtml() {
  const rows = trFilter();
  if (!rows.length) return '<tr><td colspan="15"><div class="empty"><div class="t">No responses match this filter</div></div></td></tr>';
  return rows.map(({ r, i }, n) => `<tr>
    <td>${n + 1}</td>
    <td><span class="mono"><b>${esc(r.nOrdNo)}</b></span></td>
    <td><span class="badge ${r.stat === 'Ok' ? 'badge-green' : 'badge-red'}">${esc(r.stat)}</span><div class="small muted">stCode ${esc(r.stCode)}</div></td>
    <td><b>@${esc(r.username)}</b></td><td>${esc(r.strategy)}</td><td><b>${esc(r.symbol)}</b><div class="small muted">${esc(r.strategy_family || '')}</div></td>
    <td class="small" style="max-width:260px">${esc(r.Orderdetail || '')}</td>
    <td>${esc(r.side || '—')}</td><td class="num">${fmtNum(r.qty, 0)}</td><td class="num">${fmtNum(r.price)}</td>
    <td><span class="badge ${(r.Response && r.Response.mode) === 'LIVE' ? 'badge-green' : 'badge-indigo'}">${esc((r.Response && r.Response.mode) || r.broker_name || '—')}</span></td>
    <td><span class="badge ${r.matched ? 'badge-green' : 'badge-amber'}">${r.matched ? 'Matched' : 'Unmatched'}</span></td>
    <td class="small muted">${esc(String(r.message || '').slice(0, 70))}</td>
    <td class="nowrap small muted">${esc(shortDT(r.created_at))}</td>
    <td class="nowrap"><button class="btn btn-outline btn-xs" onclick="openBrokerJsonModal(${i}, 'tr')">{ } JSON</button></td>
  </tr>`).join('');
}
function trApplyFilter() {
  const q = ($('#tr-search') || {}).value || ''; const st = ($('#tr-stat') || {}).value || 'all';
  PAGE.trFilter = { q, stat: st };
  const tb = $('#tr-tbody'); if (tb) tb.innerHTML = trRowsHtml();
  const cnt = $('#tr-count'); if (cnt) cnt.textContent = trFilter().length + ' of ' + (PAGE.trData || []).length + ' responses';
}
async function pageTradeResponse() {
  const d = await api('/traderesponse'); if (!d || !d.Status) return;
  PAGE.trData = d.Data || []; PAGE.trFilter = { q: '', stat: 'all' };
  const rows = PAGE.trData; const sum = d.summary || {};
  const okCount = sum.accepted != null ? sum.accepted : rows.filter((r) => r.stat === 'Ok').length;
  const html = `${pageHead('Trade Response', 'Trade Response', 'Broker order responses with real broker JSON fields — nOrdNo, stat, stCode, Orderdetail, Response &amp; ExitResponse', '<span class="badge badge-teal">Broker JSON</span><button class="btn btn-outline btn-sm" onclick="pageTradeResponse()">⟳ Refresh</button>')}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Total Responses</div><div class="value">${rows.length}</div><div class="sub">Entry + exit orders</div></div>
      <div class="kpi green"><div class="label">Accepted</div><div class="value">${okCount}</div><div class="sub">stat = Ok</div></div>
      <div class="kpi red"><div class="label">Rejected</div><div class="value">${rows.length - okCount}</div><div class="sub">Error responses</div></div>
      <div class="kpi amber"><div class="label">Reconciled</div><div class="value">${rows.filter((r) => r.matched).length}</div><div class="sub">Matched responses</div></div>
    </div>
    <div class="card mb-12" style="padding:12px 14px"><div class="flex wrap gap-8 items-center">
      <div class="sb-search" style="flex:1;min-width:220px"><span class="ico">🔍</span><input id="tr-search" placeholder="Search nOrdNo, user, symbol, strategy, message, Orderdetail..." oninput="trApplyFilter()"></div>
      <select id="tr-stat" style="width:auto" onchange="trApplyFilter()"><option value="all">All responses</option><option value="ok">Accepted (stat Ok)</option><option value="rejected">Rejected</option><option value="unmatched">Unmatched only</option></select>
      <span class="small muted" id="tr-count">${rows.length} of ${rows.length} responses</span>
    </div></div>
    <div class="table-wrap"><table class="tbl" style="min-width:1350px"><thead><tr>
      <th>#</th><th>nOrdNo</th><th>stat / stCode</th><th>USER</th><th>STRATEGY</th><th>SYMBOL</th><th>Orderdetail</th><th>SIDE</th><th class="num">QTY</th><th class="num">PRICE</th><th>MODE</th><th>MATCH</th><th>MESSAGE</th><th>TIME</th><th>JSON</th>
    </tr></thead><tbody id="tr-tbody">${trRowsHtml()}</tbody></table></div>`;
  renderShell(location.hash, html);
}

async function pageReconciliation() {
  if (!PAGE.rec) PAGE.rec = { data: null, match: null, date: '' };
  const q = PAGE.rec.date ? ('?date=' + encodeURIComponent(PAGE.rec.date)) : '';
  const d = await api('/reconciliation' + q);
  if (!d || !d.Status) return;
  PAGE.rec.data = d;
  recPaint();
}
function recMatchHtml() {
  const m = PAGE.rec && PAGE.rec.match; if (!m) return '';
  const s = m.summary || {};
  const rows = (m.rows || []).map((c) => `<tr><td>#${c.position_id}</td><td><b>@${esc(c.username)}</b></td><td>${esc(c.strategy)}<div class="small muted">${esc(c.family || '')}</div></td><td>${esc(c.symbol)}</td><td><span class="badge ${c.trade_type === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(c.trade_type)}</span></td><td class="num">${fmtNum(c.qty, 0)}</td><td><span class="badge ${c.status === 'OPEN' ? 'badge-amber' : 'badge-gray'}">${esc(c.status)}</span></td><td class="num">${c.orders}</td><td class="num">${c.net_qty}</td><td class="num">${c.expected_net}</td><td><span class="badge ${c.matched ? 'badge-green' : 'badge-red'}">${c.matched ? 'Matched' : 'Mismatch'}</span>${c.issue ? `<div class="small" style="color:#b45309">${esc(c.issue)}</div>` : ''}</td></tr>`).join('');
  const br = (m.broker_checks || []).map((b) => `<tr><td><b>@${esc(b.username)}</b></td><td>${esc(b.broker || '—')}</td><td><span class="badge ${b.status === 'ok' ? 'badge-green' : b.status === 'mismatch' ? 'badge-red' : 'badge-amber'}">${esc(b.status)}</span></td><td class="small">${esc(b.message || (b.mismatches || []).map((x) => `${x.symbol}: platform ${x.platform_qty||0} vs broker ${x.broker_qty||0}`).join('; '))}</td></tr>`).join('');
  return `<div class="card mb-16" id="rec-match-card" style="border-left:4px solid var(--teal)">
    <div class="card-title">🔗 MatchPosition Result <span class="sub">${esc(m.message || '')} · ${esc(nowTimeStr())}</span><button class="btn btn-outline btn-xs" onclick="PAGE.rec.match=null; recPaint()">✕ Close</button></div>
    <div class="kpi-grid" style="margin-bottom:12px">
      <div class="kpi blue"><div class="label">Positions Checked</div><div class="value">${s.total || 0}</div><div class="sub">${s.open_checks || 0} open · ${s.closed_checks || 0} closed</div></div>
      <div class="kpi green"><div class="label">Matched</div><div class="value">${s.matched || 0}</div><div class="sub">Order book ↔ positions agree</div></div>
      <div class="kpi red"><div class="label">Mismatched</div><div class="value">${s.mismatched || 0}</div><div class="sub">Needs review</div></div>
      <div class="kpi teal"><div class="label">Broker Holdings</div><div class="value">${s.broker_checked || 0}</div><div class="sub">${s.broker_ok || 0} matched live broker</div></div>
    </div>
    ${rows ? `<div style="overflow:auto;margin-bottom:10px"><table class="tbl"><thead><tr><th>POSITION</th><th>USER</th><th>STRATEGY</th><th>SYMBOL</th><th>TYPE</th><th class="num">QTY</th><th>STATUS</th><th class="num">FILLED ORDERS</th><th class="num">NET QTY</th><th class="num">EXPECTED</th><th>CHECK</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="ai-banner ok" style="margin-bottom:10px">No positions to check yet — place a trade from the Engine Worker or Option Chain terminal, then run MatchPosition again.</div>'}
    ${br ? `<div class="small muted" style="font-weight:700;margin-bottom:5px">LIVE BROKER HOLDINGS CHECK</div><div style="overflow:auto"><table class="tbl"><thead><tr><th>USER</th><th>BROKER</th><th>STATUS</th><th>DETAIL</th></tr></thead><tbody>${br}</tbody></table></div>` : ''}
  </div>`;
}
function nowTimeStr() { const d = mktIstNow(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'); }
function recPaint() {
  const r = PAGE.rec || {}; const d = r.data || {}; const s = d.summary || {}; const rows = d.rows || [];
  const match = recMatchHtml();
  const html = `${pageHead('Order Book Reconciliation', 'Reconciliation', 'Real order-book reconciliation — compares platform orders with broker responses (qty, price, status) and checks positions against filled orders &amp; live broker holdings', `<input type="date" id="rec-date" value="${escAttr(r.date || '')}" style="width:auto;padding:6px 8px" title="Filter by date"><button class="btn btn-outline btn-sm" onclick="recApplyDate()">Apply Date</button><button class="btn btn-teal btn-sm" onclick="runMatchPosition()">▶ MatchPosition</button><button class="btn btn-outline btn-sm" onclick="pageReconciliation()">⟳ Refresh</button>`)}
    ${match}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Order-Book Records</div><div class="value">${s.total || 0}</div><div class="sub">${s.platform_orders || 0} platform orders · ${s.broker_responses || 0} broker responses</div></div>
      <div class="kpi green"><div class="label">Matched</div><div class="value">${s.matched || 0}</div><div class="sub">Value ${fmtMoney(s.matched_value || 0)}</div></div>
      <div class="kpi red"><div class="label">Unmatched</div><div class="value">${s.unmatched || 0}</div><div class="sub">${s.order_only || 0} order-only · ${s.response_only || 0} response-only · ${s.value_mismatch || 0} value mismatch</div></div>
      <div class="kpi amber"><div class="label">Status</div><div class="value" style="font-size:15px">${(s.unmatched || 0) === 0 ? 'Reconciled ✓' : 'Needs Review'}</div><div class="sub">Generated ${esc(String(d.generated_at || '').slice(11))} IST</div></div>
    </div>
    <div class="card mb-12" style="padding:12px 14px"><div class="flex wrap gap-12 items-center justify-between">
      <div class="sb-search" style="flex:1;min-width:220px"><span class="ico">🔍</span><input placeholder="Search order no, user, symbol, reason..." oninput="filterRows(this.value, '#rec-tbody')"></div>
      <label class="small muted flex items-center gap-6" style="white-space:nowrap"><input type="checkbox" id="rec-broker"> Also check live broker holdings (MatchPosition)</label>
    </div></div>
    <div class="table-wrap"><table class="tbl" style="min-width:1150px"><thead><tr><th>#</th><th>ORDER NO</th><th>SOURCE</th><th>USER</th><th>SYMBOL</th><th>SIDE</th><th class="num">QTY</th><th class="num">PRICE</th><th>MODE</th><th>PLATFORM</th><th>BROKER (stat/stCode)</th><th>RECONCILIATION</th><th>TIME</th><th>JSON</th></tr></thead><tbody id="rec-tbody">
      ${rows.map((x, i) => `<tr data-search="${esc((x.order_no + ' ' + x.username + ' ' + x.symbol + ' ' + x.reason + ' ' + x.source).toLowerCase())}">
        <td>${i + 1}</td><td class="mono"><b>${esc(x.order_no || '—')}</b></td>
        <td><span class="badge ${x.source === 'platform' ? 'badge-teal' : 'badge-indigo'}">${x.source === 'platform' ? 'Platform' : 'Broker'}</span></td>
        <td><b>@${esc(x.username)}</b></td><td>${esc(x.symbol || '—')}</td><td>${x.side ? `<span class="badge ${x.side === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(x.side)}</span>` : '—'}</td>
        <td class="num">${fmtNum(x.qty, 0)}</td><td class="num">${fmtNum(x.price)}</td><td>${x.mode ? `<span class="badge ${x.mode === 'LIVE' ? 'badge-green' : 'badge-indigo'}">${esc(x.mode)}</span>` : '—'}</td>
        <td>${esc(x.order_status || '—')}</td><td><span class="badge ${x.broker_status === 'Ok' ? 'badge-green' : x.broker_status === 'Missing' ? 'badge-red' : 'badge-gray'}">${esc(x.broker_status || '—')}</span></td>
        <td><span class="badge ${x.matched ? 'badge-green' : 'badge-red'}">${x.matched ? 'Matched' : 'Unmatched'}</span>${x.reason && !x.matched ? `<div class="small" style="color:#b45309;max-width:220px">${esc(x.reason)}</div>` : (x.reason && x.source === 'broker' ? `<div class="small muted" style="max-width:220px">${esc(x.reason)}</div>` : '')}</td>
        <td class="nowrap small muted">${esc(shortDT(x.created_at))}</td>
        <td>${x.response ? `<button class="btn btn-outline btn-xs" onclick="openRecJson('${escAttr(x.key)}')">{ } JSON</button>` : '—'}</td></tr>`).join('') || '<tr><td colspan="14"><div class="empty"><div class="ico">⚖</div><div class="t">No order-book records for this filter</div><div class="s">Reconciliation records appear here from the Orders and Trade Response tables. Use MatchPosition to verify open positions against filled orders.</div></div></td></tr>'}
    </tbody></table></div>
    <div class="small muted" style="margin-top:8px">Matching rules: same nOrdNo + username; broker stat must be Ok; quantity must match exactly; filled price within 2%. Legacy broker records (pre-order-book history marked matched) are shown as reconciled broker records. Value mismatch / order-only / response-only rows are flagged Unmatched.</div>`;
  renderShell(location.hash, html);
}
function openRecJson(key) {
  const rows = (PAGE.rec && PAGE.rec.data && PAGE.rec.data.rows) || []; const x = rows.find((r) => r.key === key); if (!x || !x.response) return;
  const r = x.response;
  openModal({ size: 'modal-lg', title: `🧾 Reconciliation JSON — #${esc(r.nOrdNo || r.order_no || '')}`, body: trJsonHtml(r) + `<div class="small muted" style="margin-top:8px">Source: ${esc(x.source)} · ${esc(x.reason || '')}</div>`, footer: '<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button>' });
}
async function recApplyDate() { PAGE.rec.date = ($('#rec-date') || {}).value || ''; PAGE.rec.match = null; await pageReconciliation(); toast(PAGE.rec.date ? 'Reconciliation filtered to ' + PAGE.rec.date : 'Showing all dates', 'success'); }
async function runMatchPosition() {
  const chk = $('#rec-broker'); const body = { check_broker: !!(chk && chk.checked) };
  const d = await api('/reconciliation/match', 'POST', body);
  if (d && d.Status) { PAGE.rec.match = d; recPaint(); toast(d.message || 'MatchPosition complete', 'success'); const el = $('#rec-match-card'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  else toast((d && d.message) || 'MatchPosition failed', 'error');
}

/* ==========================================================================
   PANEL TRACK ADVANCED (item 10) — segment limits, Add Panel, Start/Stop
   Data, live panel push over WebSocket
   ========================================================================== */
const PANEL_SEGMENTS = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'RELIANCE', 'HDFCBANK', 'TCS', 'SENSEX'];
function panelUi() {
  if (!PAGE.panelUi) PAGE.panelUi = { data: [], feed: 'Active', version: 0, clients: [], timer: null, plans: [] };
  return PAGE.panelUi;
}
function panelStopTimer() { if (PAGE.panelUi && PAGE.panelUi.timer) { clearInterval(PAGE.panelUi.timer); PAGE.panelUi.timer = null; } }
async function pagePanelTrack() {
  const u = panelUi(); panelStopTimer();
  const reqs = [api('/panels'), api('/TradingStatus/' + encodeURIComponent(state.user.username)).catch(() => null)];
  if (isAdminRole()) reqs.push(api('/clients'));
  const [d, bs, cl] = await Promise.all(reqs);
  if (!d || !d.Status) return;
  u.data = d.Data || []; u.feed = d.data_feed || 'Active'; u.version = Number(d.panel_version || 0);
  PAGE.panels = u.data;
  if (bs) state.brokerInfo = bs;
  if (cl && cl.Data) u.clients = cl.Data;
  panelPaint();
  u.timer = setInterval(() => {
    if (!location.hash.includes('/pannel') || !state.token || !document.getElementById('panel-root')) { panelStopTimer(); return; }
    if (!document.querySelector('.modal-overlay')) panelRefresh(true);
  }, 5000);
}
async function panelRefresh(silent) {
  const u = panelUi();
  const d = await api('/panels'); if (!d || !d.Status) return;
  const changed = JSON.stringify(u.data) !== JSON.stringify(d.Data || []) || u.feed !== (d.data_feed || 'Active');
  u.data = d.Data || []; u.feed = d.data_feed || 'Active'; u.version = Number(d.panel_version || 0); PAGE.panels = u.data;
  if (silent) {
    const fh = $('#panel-feed-head'); if (fh) { fh.className = 'badge ' + (u.feed === 'Active' ? 'badge-green' : 'badge-red'); fh.textContent = 'Data Feed: ' + (u.feed || 'Active'); }
    const fb = $('#panel-feed-btn'); if (fb) { fb.className = 'btn btn-sm ' + (u.feed === 'Active' ? 'btn-danger-soft' : 'btn-teal'); fb.textContent = u.feed === 'Active' ? '⏹ Stop Data' : '▶ Start Data'; }
    if (changed) { const el = $('#panel-root'); if (el) el.innerHTML = panelBodyHtml(); }
  }
  else panelPaint();
}
function panelToggleData() {
  const u = panelUi(); const next = u.feed === 'Active' ? 'Stopped' : 'Active';
  confirmDialog(next === 'Stopped' ? 'Stop Data feed?' : 'Start Data feed?', next === 'Stopped'
    ? 'Stopping the data feed marks the platform feed as <b>Stopped</b> for all panels (visible in the topbar Data Start dialog and pushed live over WebSocket). Engine auto-entries are not started by this switch alone.'
    : 'Start the data feed again? Panels and topbar Data Start status update live for all connected users.', async () => {
    const d = await api('/panels/data-feed', 'POST', { state: next });
    if (d && d.Status) { toast(d.message || ('Data feed ' + d.data_feed), 'success'); await panelRefresh(false); } else toast((d && d.message) || 'Failed to update data feed', 'error');
  }, next === 'Stopped' ? 'Stop Data' : 'Start Data');
}
function panelBodyHtml() {
  const u = panelUi(); const role = (state.user || {}).role; const canEdit = ['admin', 'superadmin'].includes(role);
  const list = u.data || [];
  const rows = list.map((p, i) => `<tr data-search="${esc((p.username + ' ' + (p.plan || '') + ' ' + (p.segment || '') + ' ' + (p.strategy_tag || '') + ' ' + (p.notes || '')).toLowerCase())}">
    <td>${i + 1}</td><td><b>@${esc(p.username)}</b></td><td>${esc(p.plan || '—')}</td>
    <td><span class="tag-chip">${esc(p.segment || 'NIFTY')}</span></td>
    <td><span class="badge ${p.trading_status === 'On' ? 'badge-green' : 'badge-gray'}">${esc(p.trading_status || '—')}</span></td>
    <td><span class="badge ${p.admin_status === 'On' ? 'badge-blue' : 'badge-gray'}">${esc(p.admin_status || '—')}</span></td>
    <td class="num"><b>${Number(p.running_trade) || 0}</b> / ${Number(p.running_trade_limit) || 0}</td>
    <td class="num">${Number(p.trade_count || 0)}<div class="small muted">/day cap ${Number(p.trade_per_day || 0)}</div></td>
    <td class="num">${fmtMoney(p.cash_fund || 0)}</td><td class="num">${Number(p.lot || 1)}</td>
    <td class="num">${fmtMoney(p.max_profit || 0)}</td><td class="num">${fmtMoney(p.max_loss || 0)}</td>
    <td class="nowrap small">${esc(p.exit_day || '15:15:00')}</td>
    <td><span class="badge ${p.as_status === 'On' ? 'badge-green' : 'badge-gray'}">${esc(p.as_status || '—')}</span></td>
    <td class="small">${esc(p.strategy_tag || '—')}</td>
    <td class="nowrap small muted">${esc(shortDT(p.updated_at))}</td>
    ${canEdit ? `<td class="nowrap"><button class="btn btn-outline btn-xs" onclick="openPanelEdit(${p.id})">Edit</button> <button class="btn btn-danger-soft btn-xs" onclick="panelDeleteRow(${p.id}, '${escAttr(p.username)}')">Delete</button></td>` : ''}</tr>`).join('');
  const tradingOn = list.filter((p) => p.trading_status === 'On').length;
  const adminOn = list.filter((p) => p.admin_status === 'On').length;
  const running = list.reduce((a, p) => a + (Number(p.running_trade) || 0), 0);
  const limits = list.reduce((a, p) => a + (Number(p.running_trade_limit) || 0), 0);
  const feedOn = u.feed === 'Active';
  const pushOn = typeof wsAlive === 'function' && wsAlive();
  const actions = `${canEdit ? `<button class="btn ${feedOn ? 'btn-danger-soft' : 'btn-teal'} btn-sm" onclick="panelToggleData()">${feedOn ? '⏹ Stop Data' : '▶ Start Data'}</button><button class="btn btn-teal btn-sm" onclick="openAddPanel()">+ Add Panel</button>` : ''}<button class="btn btn-outline btn-sm" onclick="panelRefresh(false)">⟳ Refresh</button>`;
  return `<div class="flex wrap gap-8 items-center justify-between mb-12">
      <div class="flex wrap gap-8 items-center"><span class="badge ${feedOn ? 'badge-green' : 'badge-red'}">● Data Feed: ${esc(u.feed || 'Active')}</span><span class="badge ${pushOn ? 'badge-green' : 'badge-gray'}" id="panel-push-badge">${pushOn ? '⚡ Live panel push ON (WebSocket)' : 'Live push reconnecting…'}</span><span class="small muted">v${Number(u.version) || 1} · ${canEdit ? 'Edits are pushed to all connected panels live' : 'Read-only view'}</span></div>
      <span class="small muted">Auto-refresh fallback every 5s</span>
    </div>
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Total Panels</div><div class="value">${list.length}</div><div class="sub">Client panels</div></div>
      <div class="kpi green"><div class="label">Trading On</div><div class="value">${tradingOn}</div><div class="sub">Client trading enabled</div></div>
      <div class="kpi teal"><div class="label">Admin Signal On</div><div class="value">${adminOn}</div><div class="sub">Admin signals active</div></div>
      <div class="kpi amber"><div class="label">Running Trades</div><div class="value">${running} / ${limits}</div><div class="sub">Open now / RunningTrade limits</div></div>
    </div>
    <div class="card mb-12" style="padding:12px 14px"><div class="sb-search"><span class="ico">🔍</span><input placeholder="Search user, plan, segment, strategy tag..." oninput="filterRows(this.value, '#panel-tbody')"></div></div>
    <div class="table-wrap"><table class="tbl" style="min-width:1650px"><thead><tr>
      <th>#</th><th>USERNAME</th><th>PLAN</th><th>SEGMENT</th><th>TRADING</th><th>ADMIN SIGNAL</th><th class="num">RUNNING/LIMIT</th><th class="num">TRADE COUNT</th><th class="num">CASH FUND</th><th class="num">LOT</th><th class="num">MAX PROFIT</th><th class="num">MAX LOSS</th><th>EXIT DAY</th><th>AS STATUS</th><th>STRATEGY TAG</th><th>UPDATED</th>${canEdit ? '<th>ACTION</th>' : ''}
    </tr></thead><tbody id="panel-tbody">${rows || `<tr><td colspan="${canEdit ? 17 : 16}"><div class="empty"><div class="t">No panels yet</div></div></td></tr>`}</tbody></table></div>`;
}
function panelPaint() {
  const u = panelUi(); const bs = state.brokerInfo;
  const html = `${pageHead('Panel Track', 'Panel Track', 'Per-segment trading panels with Cash Fund, Lot, Trade Count, RunningTrade limit, Max Profit/Loss, Exit Day, AS Status & Strategy Tag — plus Add Panel, Start/Stop Data and live WebSocket panel push', `<span id="panel-feed-head" class="badge ${u.feed === 'Active' ? 'badge-green' : 'badge-red'}">Data Feed: ${esc(u.feed || 'Active')}</span>${isAdminRole() ? `<button id="panel-feed-btn" class="btn ${u.feed === 'Active' ? 'btn-danger-soft' : 'btn-teal'} btn-sm" onclick="panelToggleData()">${u.feed === 'Active' ? '⏹ Stop Data' : '▶ Start Data'}</button><button class="btn btn-teal btn-sm" onclick="openAddPanel()">+ Add Panel</button>` : ''}<button class="btn btn-outline btn-sm" onclick="panelRefresh(false)">⟳ Refresh</button>`)}
    ${brokerPanelCardHtml(bs)}
    <div id="panel-root">${panelBodyHtml()}</div>`;
  renderShell(location.hash, html);
}
function panelPushCheck(d) {
  if (!PAGE.panelUi || !location.hash.includes('/pannel') || !d) return;
  const u = PAGE.panelUi;
  const verChanged = d.panel_version != null && Number(d.panel_version) !== Number(u.version);
  const feedChanged = d.data_feed != null && d.data_feed !== u.feed;
  if ((verChanged || feedChanged) && !document.querySelector('.modal-overlay')) panelRefresh(true);
  else if (verChanged && !document.querySelector('.modal-overlay')) { u.version = Number(d.panel_version); }
}
function panelFieldHtml(p) {
  return `${field('Trading Status', sel('trading_status', ['On', 'Off'], p.trading_status || 'On'))}
    ${field('Admin Signal (AdminStatus)', sel('admin_status', ['On', 'Off'], p.admin_status || 'On'))}
    ${field('Segment', sel('segment', PANEL_SEGMENTS, p.segment || 'NIFTY'))}
    ${field('Strategy Tag', inp('strategy_tag', p.strategy_tag || '', 'text', 'placeholder="e.g. nifty-scalper"'))}
    ${field('Cash Fund (₹)', inp('cash_fund', p.cash_fund != null ? p.cash_fund : 100000, 'number', 'step="1000"'))}
    ${field('Lot', inp('lot', p.lot != null ? p.lot : 1, 'number', 'min="1"'))}
    ${field('Trade Count (per day cap)', inp('trade_count', p.trade_count != null ? p.trade_count : 5, 'number', 'min="0"'))}
    ${field('Trade Per Day (legacy)', inp('trade_per_day', p.trade_per_day != null ? p.trade_per_day : 5, 'number', 'min="0"'))}
    ${field('RunningTrade Limit', inp('running_trade_limit', p.running_trade_limit != null ? p.running_trade_limit : 1, 'number', 'min="0"'))}
    ${field('AS Status', sel('as_status', ['On', 'Off'], p.as_status || 'On'))}
    ${field('Max Profit (₹)', inp('max_profit', p.max_profit != null ? p.max_profit : 2500, 'number', 'step="100"'))}
    ${field('Max Loss (₹)', inp('max_loss', p.max_loss != null ? p.max_loss : 1500, 'number', 'step="100"'))}
    ${field('Exit Day / Time', `<input type="time" step="1" name="exit_day" id="f-exit_day" value="${escAttr(p.exit_day || '15:15:00')}">`)}
    ${field('Notes', inp('notes', p.notes || '', 'text'))}`;
}
function openPanelEdit(id) {
  const p = (panelUi().data || []).find((x) => x.id === id); if (!p) return;
  openModal({
    size: 'modal-lg', title: `✏️ Edit Panel — @${esc(p.username)}`,
    body: `<form id="panel-form" class="form-grid" onsubmit="return false">${panelFieldHtml(p)}</form>
      <div class="small muted" style="margin-top:8px">RunningTrade Limit caps simultaneous open positions for this client during engine cycles; Trade Count caps new entries per day. Changes are pushed live to connected panels.</div>`,
    footer: `<button class="btn btn-danger-soft btn-sm" onclick="closeModal(); panelDeleteRow(${id}, '${escAttr(p.username)}')">Delete Panel</button><span style="flex:1"></span><button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="savePanelEdit(${id})">Save Panel</button>`,
  });
}
async function savePanelEdit(id) {
  const f = readForm('#panel-form');
  const body = { id, trading_status: f.trading_status, admin_status: f.admin_status, segment: f.segment, strategy_tag: f.strategy_tag, cash_fund: Number(f.cash_fund), lot: Number(f.lot), trade_count: Number(f.trade_count), trade_per_day: Number(f.trade_per_day), running_trade_limit: Number(f.running_trade_limit), as_status: f.as_status, max_profit: Number(f.max_profit), max_loss: Number(f.max_loss), exit_day: f.exit_day, notes: f.notes };
  const d = await api('/panels/update', 'PUT', body);
  if (d && d.Status) { toast(d.message || 'Panel updated', 'success'); closeModal(); await panelRefresh(false); }
  else toast((d && d.message) || 'Failed to update panel', 'error');
}
function openAddPanel() {
  const u = panelUi(); const existing = new Set((u.data || []).map((p) => p.username));
  const avail = (u.clients || []).filter((c) => !existing.has(c.username));
  const opts = avail.map((c) => [c.username, `${c.name || c.username} (@${c.username})`]);
  if (!opts.length) { toast('Every client already has a panel — add a new client first', 'warn'); return; }
  const defaults = { trading_status: 'On', admin_status: 'On', segment: 'NIFTY', strategy_tag: '', cash_fund: 100000, lot: 1, trade_count: 5, trade_per_day: 5, running_trade_limit: 1, as_status: 'On', max_profit: 2500, max_loss: 1500, exit_day: '15:15:00', notes: 'Panel created' };
  openModal({
    size: 'modal-lg', title: '➕ Add Panel',
    body: `<form id="panel-add-form" class="form-grid" onsubmit="return false">
      ${field('Client *', sel('username', opts, opts[0][0]), 'span2')}
      <div class="span2" style="height:1px;background:var(--line2);margin:4px 0"></div>
      ${panelFieldHtml(defaults)}
    </form><div class="small muted" style="margin-top:8px">A client can have one panel. The panel inherits the client's current plan name.</div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveNewPanel()">Add Panel</button>`,
  });
}
async function saveNewPanel() {
  const f = readForm('#panel-add-form');
  const body = { username: f.username, trading_status: f.trading_status, admin_status: f.admin_status, segment: f.segment, strategy_tag: f.strategy_tag, cash_fund: Number(f.cash_fund), lot: Number(f.lot), trade_count: Number(f.trade_count), trade_per_day: Number(f.trade_per_day), running_trade_limit: Number(f.running_trade_limit), as_status: f.as_status, max_profit: Number(f.max_profit), max_loss: Number(f.max_loss), exit_day: f.exit_day, notes: f.notes };
  const d = await api('/panels/create', 'POST', body);
  if (d && d.Status) { toast(d.message || 'Panel added', 'success'); closeModal(); await panelRefresh(false); } else toast((d && d.message) || 'Failed to add panel', 'error');
}
function panelDeleteRow(id, username) {
  confirmDialog('Delete panel?', `Remove the trading panel for <b>@${esc(username)}</b>? The client login remains, but panel limits &amp; tracking are removed.`, async () => {
    const d = await api('/panels/delete', 'POST', { id });
    if (d && d.Status) { toast(d.message || 'Panel deleted', 'success'); await panelRefresh(false); } else toast((d && d.message) || 'Delete failed', 'error');
  }, 'Delete Panel');
}

/* ==========================================================================
   Export actions wired into Trade History, Backtest report and AI Research
   ========================================================================== */
function thExportFile(fmt) {
  const d = PAGE.th.data || []; if (!d.length) { toast('Generate history first', 'warn'); return; }
  const role = state.user.role;
  const body = { type: 'trades', format: fmt, family: PAGE.th.tab === 'All' ? 'All' : PAGE.th.tab, from: PAGE.th.from, to: PAGE.th.to };
  if (role !== 'user' && PAGE.th.user && PAGE.th.user !== 'AllUser') body.username = PAGE.th.user;
  exportReportFile(body, `TradeHistory_${String(PAGE.th.tab).replace(/\s+/g, '_')}_${PAGE.th.to}.${fmt}`);
}
function thExportPng() {
  const d = PAGE.th.data || []; if (!d.length) { toast('Generate history first', 'warn'); return; }
  const showUser = state.user.role !== 'user';
  const lines = [`## Summary`, `Trades: ${d.length}    Net P&L: Rs ${fmtNum(PAGE.th.overall || 0)}    Family: ${PAGE.th.tab}    Period: ${PAGE.th.from} to ${PAGE.th.to}`, ''];
  const head = ['#', 'Symbol', 'Strategy', 'Type', 'Entry Time', 'Entry', 'Exit Time', 'Exit', 'Qty', 'PnL', 'Reason', 'Mode'].concat(showUser ? ['User'] : []);
  lines.push(head.join(' | '), '-'.repeat(112));
  d.slice(0, 260).forEach((x, i) => {
    lines.push([i + 1, x.Symbol, x.Strategy, x.TradeType, String(x.ETime || '').slice(0, 16), fmtNum(x.EPrice), String(x.ExitTime || '').slice(0, 16), fmtNum(x.ExitPrice), x.Quantity, fmtNum(x.PnL), x.ExitReason || '-', x.TradeExecution].concat(showUser ? [x.Username] : []).join(' | '));
  });
  if (d.length > 260) lines.push(`... ${d.length - 260} more rows (export PDF/Excel for all rows)`);
  exportPng(`Trade History — ${PAGE.th.tab}`, `${PAGE.th.from} → ${PAGE.th.to} · ${d.length} trades · Net P&L ${fmtMoney(PAGE.th.overall || 0)}`, lines, `TradeHistory_${String(PAGE.th.tab).replace(/\s+/g, '_')}_${PAGE.th.to}.png`);
}
function btExportFile(fmt) {
  const bt = PAGE.bt || {}; if (!bt.result || !bt.meta || !bt.meta.id) { toast('Run or open a saved backtest to export', 'warn'); return; }
  exportReportFile({ type: 'backtest', format: fmt, backtest_id: Number(bt.meta.id) }, `Backtest_${bt.meta.id}.${fmt}`);
}
function btExportPng() {
  const bt = PAGE.bt || {}; const res = bt.result; if (!res) { toast('Run a backtest first', 'warn'); return; }
  const s = res.summary || {}; const c = { ...(bt.config || {}), ...(res.config || {}) };
  const lines = ['## Summary', `Strategy: ${c.strategy}    Symbol: ${c.symbol}    Period: ${c.from_date} → ${c.to_date}`, `Net Profit: Rs ${fmtNum(s.net_profit)}    ROI: ${Number(s.roi_pct || 0).toFixed(2)}%    Win Rate: ${Number(s.win_rate || 0).toFixed(1)}%    Trades: ${s.total_trades || 0}`, `Capital: Rs ${fmtNum(s.capital)}    Max Drawdown: Rs ${fmtNum(Math.abs(s.max_drawdown || 0))} (${Number(s.max_drawdown_pct || 0).toFixed(2)}%)    Sharpe: ${Number(s.sharpe_ratio || 0).toFixed(2)}    Calmar: ${Number(s.calmar_ratio || 0).toFixed(2)}`, `Benchmark ROI: ${Number(s.benchmark_roi_pct || 0).toFixed(2)}%    Data: ${res.data_note || res.data_source || 'simulated'}`, '', 'Trade Log', ['#', 'Date', 'Symbol', 'Dir', 'Underlying', 'Entry', 'Exit', 'PnL', 'PnL %', 'Reason'].join(' | '), '-'.repeat(110)];
  (res.trades || []).slice(0, 240).forEach((t, i) => lines.push([i + 1, t.date, t.symbol, t.direction, fmtNum(t.underlying_price), fmtNum(t.entry_price), fmtNum(t.exit_price), fmtNum(t.pnl), Number(t.pnl_pct || 0).toFixed(2) + '%', t.reason].join(' | ')));
  if ((res.trades || []).length > 240) lines.push(`... ${res.trades.length - 240} more trades (export PDF/Excel for the full log)`);
  exportPng(`Backtest Report — ${c.strategy} ${c.symbol}`, `${c.from_date} → ${c.to_date} · Net ${fmtMoney(s.net_profit || 0)} · ROI ${Number(s.roi_pct || 0).toFixed(2)}%`, lines, `Backtest_${c.strategy}_${c.symbol}.png`);
}
function aiExportFile(fmt) {
  const job = PAGE.ai && PAGE.ai.modalJob; if (!job) { toast('Open an AI research report first', 'warn'); return; }
  exportReportFile({ type: 'ai', format: fmt, job_id: Number(job.id) }, `AI_Research_${job.symbol || job.id}.${fmt}`);
}
function aiExportPng() {
  const job = PAGE.ai && PAGE.ai.modalJob; if (!job) { toast('Open an AI research report first', 'warn'); return; }
  const lines = ['## Question', String(job.question || ''), '', `Symbol: ${job.symbol || ''} · Skill: ${job.skill_label || job.skill || ''} · Provider: ${job.provider || ''} ${job.model || ''} · Status: ${job.status}`, '', '## Research Report'];
  String(job.answer || '(no answer)').split('\n').forEach((ln) => lines.push(ln.replace(/\r/g, '')));
  if (job.sources && job.sources.length) { lines.push('', '## Sources'); job.sources.forEach((s, i) => lines.push(`[${s.n || i + 1}] ${s.label || s.source || s.tool || ''}`)); }
  exportPng(`AI Research — ${job.symbol || ''}`, `${job.skill_label || job.skill || ''} · ${job.provider || ''} ${job.model || ''} · ${shortDT(job.completed_at || job.created_at)}`, lines, `AI_Research_${job.symbol || job.id}.png`);
}


/* ==========================================================================
   TRADE HISTORY — ADVANCED (real option/future/cash contracts, advanced
   filters, live price, sortable columns, screenshot PNG, Excel/PDF, P/L
   overview show/hide)
   ========================================================================== */
const TH_SEGS = ['NSE_Option', 'BSE_Option', 'MCX_Option', 'MCX_Future', 'NSE_Future', 'BSE_Future', 'Cash'];
const TH_INDEX_PRIORITY = ['NIFTY', 'BANKNIFTY', 'SENSEX', 'BANKEX', 'FINNIFTY', 'MIDCPNIFTY', 'RELIANCE', 'HDFCBANK', 'TCS', 'INFY', 'CRUDEOIL', 'GOLD', 'SILVER'];
const TH_COLS = [
  { key: 'contract', label: 'CONTRACT', cls: '' },
  { key: 'strategy', label: 'STRATEGY', cls: '' },
  { key: 'tag', label: 'TAG', cls: '' },
  { key: 'segment', label: 'SEGMENT', cls: '' },
  { key: 'user', label: 'USER', cls: '', roles: ['admin', 'superadmin', 'subadmin'] },
  { key: 'type', label: 'TYPE', cls: '' },
  { key: 'lots', label: 'LOTS', cls: 'num' },
  { key: 'etime', label: 'ENTRY TIME', cls: '' },
  { key: 'eprice', label: 'ENTRY', cls: 'num' },
  { key: 'xtime', label: 'EXIT TIME', cls: '' },
  { key: 'xprice', label: 'EXIT', cls: 'num' },
  { key: 'live', label: 'LIVE PRICE', cls: 'num' },
  { key: 'pnl', label: 'P&L', cls: 'num' },
  { key: 'pnlpct', label: 'P&L %', cls: 'num' },
  { key: 'mode', label: 'MODE / SOURCE', cls: '' },
];
function thState() {
  const role = (state.user || {}).role || 'user';
  const today = (typeof istTodayStr === 'function') ? istTodayStr() : '2026-12-18';
  if (!PAGE.th || !PAGE.th._v2) {
    const old = PAGE.th || {};
    PAGE.th = { _v2: true, segment: 'ALL', tag: 'All', user: old.user || 'AllUser', lot: 'All', source: 'All', index: 'All', mode: 'All',
      from: old.from || '2026-12-01', to: old.to || today, raw: [], facets: { tags: [], lots: [], sources: [], indexes: [], segments: [] },
      overall: 0, hideOverview: false, sortKey: null, sortDir: '', page: 1, pageSize: 100, users: [], timer: null, liveTimer: null, _busy: false };
  }
  if (!PAGE.th.users) PAGE.th.users = [];
  return PAGE.th;
}
function thStopTimers() {
  if (PAGE.th) {
    if (PAGE.th.timer) { clearInterval(PAGE.th.timer); PAGE.th.timer = null; }
    if (PAGE.th.liveTimer) { clearInterval(PAGE.th.liveTimer); PAGE.th.liveTimer = null; }
  }
}
function thIsActiveRoute() { return /tradehistory|trade-history/.test(location.hash || ''); }
function thRole() { return (state.user || {}).role || 'user'; }
function thCanSeeUsers() { return thRole() !== 'user'; }

async function pageTradeHistory() {
  const s = thState();
  thStopTimers();
  s.page = 1;
  if (thCanSeeUsers()) {
    const c = await api('/clients');
    s.users = ((c && c.Data) || []).map((x) => [x.username, x.name + ' (@' + x.username + ')']);
    if (s.user !== 'AllUser' && !s.users.some((u) => u[0] === s.user)) s.user = 'AllUser';
    const idx = s.users.findIndex((u) => u[0] === s.user);
    if (idx > 0) { const u = s.users.splice(idx, 1)[0]; s.users.unshift(u); }
  } else { s.users = []; s.user = 'AllUser'; }
  await thLoadData(false);
  s.timer = setInterval(() => {
    if (!thIsActiveRoute() || !state.token) { thStopTimers(); return; }
    if (!document.querySelector('.modal-overlay') && !((s.raw || []).length > 2500)) thLiveRefresh();
  }, 6000);
}
function thOptionsHtml(items, current) {
  return items.map((it) => {
    const val = Array.isArray(it) ? it[0] : it; const lab = Array.isArray(it) ? it[1] : it;
    return `<option value="${escAttr(val)}" ${String(val) === String(current) ? 'selected' : ''}>${esc(lab)}</option>`;
  }).join('');
}
function thIndexFacets() {
  const s = thState(); const fac = s.facets.indexes || [];
  const ordered = TH_INDEX_PRIORITY.filter((x) => fac.includes(x));
  fac.forEach((x) => { if (!ordered.includes(x)) ordered.push(x); });
  return ordered;
}
function thFilterInfo() {
  const s = thState(); const rows = thFilteredRows();
  const bits = [`${rows.length} trade${rows.length === 1 ? '' : 's'}`];
  if (s.segment !== 'ALL') bits.push(s.segment);
  if (s.tag !== 'All') bits.push('Tag: ' + s.tag);
  if (s.lot !== 'All') bits.push('Lot: ' + s.lot);
  if (s.source !== 'All') bits.push('Source: ' + s.source);
  if (s.index !== 'All') bits.push('Index: ' + s.index);
  if (s.mode !== 'All') bits.push('Mode: ' + s.mode);
  return bits.join(' · ');
}
function thSyncFacetDefaults() {
  const s = thState(); const f = s.facets || {};
  if (s.tag !== 'All' && !(f.tags || []).includes(s.tag)) s.tag = 'All';
  if (s.lot !== 'All' && !(f.lots || []).map(String).includes(String(s.lot))) s.lot = 'All';
  if (s.source !== 'All' && !(f.sources || []).includes(s.source)) s.source = 'All';
  if (s.index !== 'All' && !thIndexFacets().includes(s.index)) s.index = 'All';
  if (s.segment !== 'ALL' && !TH_SEGS.includes(s.segment)) s.segment = 'ALL';
  if (!TH_SEGS.includes(s.segment) && s.segment !== 'ALL') s.segment = 'ALL';
}
async function thLoadData(showToast) {
  const s = thState(); if (s._busy) return;
  s._busy = true;
  const role = thRole();
  const d = await api('/Tradehistory', 'POST', {
    MainStrategy: 'All',
    Username: ['admin', 'superadmin'].includes(role) ? (s.user || 'AllUser') : 'Admin',
    From_date: String(s.from || '').replace(/-/g, '.'), To_date: String(s.to || '').replace(/-/g, '.'),
  });
  s._busy = false;
  if (!d || !d.Status) { toast((d && d.message) || 'Failed to load trade history', 'error'); thPaint(); return; }
  s.raw = d.data || []; s.facets = d.facets || { tags: [], lots: [], sources: [], indexes: [], segments: [] };
  thSyncFacetDefaults();
  thPaint();
  if (showToast) toast(`${thFilteredRows().length} trades loaded`, 'success');
}
async function thLiveRefresh() {
  const s = thState(); if (s._busy) return;
  s._busy = true;
  const role = thRole();
  const d = await api('/Tradehistory', 'POST', {
    MainStrategy: 'All', Username: ['admin', 'superadmin'].includes(role) ? (s.user || 'AllUser') : 'Admin',
    From_date: String(s.from || '').replace(/-/g, '.'), To_date: String(s.to || '').replace(/-/g, '.'),
  });
  s._busy = false;
  if (!d || !d.Status) return;
  s.raw = d.data || []; s.facets = d.facets || s.facets; thSyncFacetDefaults();
  thRefreshDom(false);
}
function thReadSelectFilters() {
  const s = thState();
  const set = (id, key) => { const el = document.getElementById(id); if (el) s[key] = el.value; };
  set('th-tag', 'tag'); set('th-lot', 'lot'); set('th-source', 'source'); set('th-index', 'index'); set('th-mode', 'mode');
}
function thFilterChanged() {
  thReadSelectFilters();
  const s = thState(); s.page = 1;
  if (s.segment !== 'ALL') {
    const counts = thSegCounts();
    if (!counts[s.segment]) { /* keep segment, will show empty state with counts */ }
  }
  thRefreshDom(false);
}
function thRefreshDom(paintAll) {
  const s = thState();
  if (paintAll) { thPaint(); return; }
  const tabsEl = document.getElementById('th-seg-tabs-wrap'); if (tabsEl) tabsEl.innerHTML = thTabsHtml();
  const res = document.getElementById('th-result');
  if (res) { const sc = res.querySelector('.th-table-card > div'); const st = sc ? sc.scrollTop : 0; const sl = sc ? sc.scrollLeft : 0; res.innerHTML = tradeResultHtml(); const sc2 = res.querySelector('.th-table-card > div'); if (sc2) { sc2.scrollTop = st; sc2.scrollLeft = sl; } }
  const info = document.getElementById('th-filter-info'); if (info) info.textContent = thFilterInfo();
  const btn = document.getElementById('th-overview-btn'); if (btn) btn.innerHTML = s.hideOverview ? '👁 Show P/L Overview' : '🙈 Hide P/L Overview';
  const live = document.getElementById('th-live-stamp'); if (live) live.textContent = 'Live prices ' + new Date().toLocaleTimeString('en-IN', { hour12: false });
}
function thTabsHtml() {
  const s = thState(); const counts = thSegCounts();
  const segs = [['ALL', 'All Segments', counts.ALL || 0]].concat(TH_SEGS.map((sg) => [sg, sg, counts[sg] || 0]));
  return `<div class="pill-tabs th-seg-tabs" id="th-seg-tabs">${segs.map(([val, lab, cnt]) => `<button class="pill-tab ${s.segment === val ? 'active' : ''}" onclick="thSetSegment('${val}')">${esc(lab)}<span class="cnt">${cnt}</span></button>`).join('')}</div>`;
}
function thSetSegment(seg) {
  const s = thState(); s.segment = seg; s.page = 1; thRefreshDom(false);
}
function thSetTab(tab) {
  const s = thState();
  if (TH_SEGS.includes(tab)) s.segment = tab;
  else if (tab === 'All' || tab === 'ALL') s.segment = 'ALL';
  thRefreshDom(false);
}
function thFilterSelectsHtml() {
  const s = thState();
  const tags = [['All', 'All Strategy Tags'], ...(s.facets.tags || []).map((x) => [x, x])];
  const lots = [['All', 'All Lots'], ...(s.facets.lots || []).map((x) => [String(x), String(x)])];
  const sources = [['All', 'All Sources'], ...(s.facets.sources || []).map((x) => [x, x])];
  const indexes = [['All', 'All Indices'], ...thIndexFacets().map((x) => [x, x])];
  const modes = [['All', 'All Modes'], ['Live', 'Live'], ['Mock', 'Mock']];
  const users = [['AllUser', 'All User'], ...(s.users || [])];
  return `
    <div class="field"><label>Strategy Tag</label><select id="th-tag" onchange="thFilterChanged()">${thOptionsHtml(tags, s.tag)}</select></div>
    ${thCanSeeUsers() ? `<div class="field"><label>User</label><select id="th-user" onchange="thFilterChanged()">${thOptionsHtml(users, s.user)}</select></div>` : ''}
    <div class="field"><label>Lot</label><select id="th-lot" onchange="thFilterChanged()">${thOptionsHtml(lots, s.lot)}</select></div>
    <div class="field"><label>Data Source</label><select id="th-source" onchange="thFilterChanged()">${thOptionsHtml(sources, s.source)}</select></div>
    <div class="field"><label>Index</label><select id="th-index" onchange="thFilterChanged()">${thOptionsHtml(indexes, s.index)}</select></div>
    <div class="field"><label>Trade Mode</label><select id="th-mode" onchange="thFilterChanged()">${thOptionsHtml(modes, s.mode)}</select></div>
    <div class="field"><label>From Date</label><input type="date" id="th-from" value="${escAttr(s.from)}"></div>
    <div class="field"><label>To Date</label><input type="date" id="th-to" value="${escAttr(s.to)}"></div>`;
}
function thPaint() {
  const s = thState();
  const role = thRole();
  const html = `${pageHead('Trade History', 'Trade History', 'Advanced trade book — real option / future / cash contracts, lots, live price, P&L overview, sortable columns and filters', `<button class="btn btn-outline btn-sm" id="th-overview-btn" onclick="thToggleOverview()">${s.hideOverview ? '👁 Show P/L Overview' : '🙈 Hide P/L Overview'}</button><button class="btn btn-outline btn-sm" onclick="thScreenshot()">📸 Take Screenshot</button><button class="btn btn-outline btn-sm" onclick="thExport('csv')">⬇ CSV</button><button class="btn btn-outline btn-sm" onclick="thExportFile('pdf')">📄 PDF</button><button class="btn btn-outline btn-sm" onclick="thExportFile('xlsx')">📊 Excel</button>`)}
    <div class="card mb-12 th-filter-card">
      <div class="th-filter-grid">${thFilterSelectsHtml()}</div>
      <div class="flex wrap gap-8 items-center justify-between" style="margin-top:10px">
        <div class="flex wrap gap-8 items-center">
          <button class="btn btn-primary" onclick="thGenerate()">📜 Generate History</button>
          <button class="btn btn-outline btn-sm" onclick="thResetFilters()">↺ Reset Filters</button>
          <span class="small muted" id="th-filter-info">${esc(thFilterInfo())}</span>
        </div>
        <span class="small muted">Live Price column marks contracts to market · auto-refresh 6s · <b id="th-live-stamp">Live prices —</b></span>
      </div>
    </div>
    <div id="th-seg-tabs-wrap">${thTabsHtml()}</div>
    <div id="th-result">${tradeResultHtml()}</div>`;
  renderShell(location.hash, html);
}
async function thGenerate() {
  const s = thState();
  const fromEl = document.getElementById('th-from'); const toEl = document.getElementById('th-to'); const userEl = document.getElementById('th-user');
  if (fromEl) s.from = fromEl.value || s.from; if (toEl) s.to = toEl.value || s.to;
  if (userEl) s.user = userEl.value || 'AllUser';
  thReadSelectFilters();
  await thLoadData(true);
}
async function thResetFilters() {
  const s = thState();
  s.segment = 'ALL'; s.tag = 'All'; s.lot = 'All'; s.source = 'All'; s.index = 'All'; s.mode = 'All'; s.user = 'AllUser';
  s.from = '2026-12-01'; s.to = (typeof istTodayStr === 'function') ? istTodayStr() : s.to; s.sortKey = null; s.sortDir = ''; s.page = 1;
  await thLoadData(true);
}
function thKeyVal(r, key) {
  switch (key) {
    case 'contract': return String(r.Contract || '');
    case 'strategy': return String(r.Strategy || '');
    case 'tag': return String(r.StrategyTag || '');
    case 'segment': return String(r.Segment || '');
    case 'user': return String(r.Username || '').toLowerCase();
    case 'type': return String(r.TradeType || '');
    case 'lots': return Number(r.Lots || 0);
    case 'etime': return String(r.ETime || '');
    case 'eprice': return Number(r.EPrice || 0);
    case 'xtime': return String(r.ExitTime || '');
    case 'xprice': return Number(r.ExitPrice || 0);
    case 'live': return Number(r.LivePrice || 0);
    case 'pnl': return Number(r.PnL || 0);
    case 'pnlpct': return Number(r.PnLPct || 0);
    case 'mode': return String(r.TradeMode || '');
    default: return '';
  }
}
function thFilteredRows(segmentOverride) {
  const s = thState();
  let rows = (s.raw || []).slice();
  const seg = segmentOverride === undefined ? s.segment : segmentOverride;
  if (seg && seg !== 'ALL') rows = rows.filter((r) => r.Segment === seg);
  if (s.tag !== 'All') rows = rows.filter((r) => r.StrategyTag === s.tag);
  if (s.lot !== 'All') rows = rows.filter((r) => Math.abs(Number(r.Lots || 0) - Number(s.lot)) < 1e-6);
  if (s.source !== 'All') rows = rows.filter((r) => r.DataSource === s.source);
  if (s.index !== 'All') rows = rows.filter((r) => r.IndexName === s.index);
  if (s.mode !== 'All') rows = rows.filter((r) => r.TradeMode === s.mode);
  if (s.sortKey && s.sortDir) {
    const key = s.sortKey; const dir = s.sortDir === 'desc' ? -1 : 1;
    rows = rows.slice().sort((a, b) => {
      const va = thKeyVal(a, key), vb = thKeyVal(b, key);
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb)) * dir;
    });
  }
  return rows;
}
function thSegCounts() {
  const s = thState(); let rows = (s.raw || []).slice();
  if (s.tag !== 'All') rows = rows.filter((r) => r.StrategyTag === s.tag);
  if (s.lot !== 'All') rows = rows.filter((r) => Math.abs(Number(r.Lots || 0) - Number(s.lot)) < 1e-6);
  if (s.source !== 'All') rows = rows.filter((r) => r.DataSource === s.source);
  if (s.index !== 'All') rows = rows.filter((r) => r.IndexName === s.index);
  if (s.mode !== 'All') rows = rows.filter((r) => r.TradeMode === s.mode);
  const c = { ALL: rows.length }; TH_SEGS.forEach((x) => { c[x] = 0; }); rows.forEach((r) => { c[r.Segment] = (c[r.Segment] || 0) + 1; });
  return c;
}
function thSortArrow(key) {
  const s = thState(); const act = s.sortKey === key ? s.sortDir : '';
  return `<span class="th-arrow ${act}" aria-hidden="true">${act === 'asc' ? '▲' : act === 'desc' ? '▼' : '⇅'}</span>`;
}
function thHeadRowHtml() {
  const s = thState(); const role = thRole();
  const cols = TH_COLS.filter((c) => !c.roles || c.roles.includes(role));
  return `<th>#</th>${cols.map((c) => `<th class="th-sortable ${c.cls || ''} ${s.sortKey === c.key && s.sortDir ? 'active' : ''}" onclick="thSort('${c.key}')" title="Sort by ${esc(c.label)} — ascending / descending / reset"><span class="th-th-in">${esc(c.label)}${thSortArrow(c.key)}</span></th>`).join('')}`;
}
function thSort(key) {
  const s = thState();
  if (s.sortKey !== key) { s.sortKey = key; s.sortDir = 'asc'; }
  else if (s.sortDir === 'asc') s.sortDir = 'desc';
  else { s.sortKey = null; s.sortDir = ''; }
  s.page = 1;
  const res = document.getElementById('th-result'); if (res) res.innerHTML = tradeResultHtml();
}
function thToggleOverview() {
  const s = thState(); s.hideOverview = !s.hideOverview; thRefreshDom(false);
}
function thRowHtml(r, i) {
  const showUser = thCanSeeUsers();
  const liveCls = Number(r.LivePrice) > Number(r.EPrice) ? 'pnl-pos' : (Number(r.LivePrice) < Number(r.EPrice) ? 'pnl-neg' : '');
  const segCls = String(r.Segment || '').endsWith('_Option') ? 'badge-indigo' : (r.Segment === 'Cash' ? 'badge-teal' : 'badge-blue');
  const lotSub = Number(r.LotSize || 1) > 1 ? `× ${fmtNum(r.LotSize, 0)}` : 'unit';
  return `<tr>
    <td class="muted">${i + 1}</td>
    <td><b class="mono th-contract">${esc(r.Contract || r.Symbol)}</b>${r.IsTest ? ' <span class="badge badge-indigo" style="font-size:9px">TEST</span>' : ''}<div class="small muted">${esc(r.Underlying || r.Symbol)} · ${esc(r.Exchange || '')}${r.ExitReason ? ' · ' + esc(r.ExitReason) : ''}</div></td>
    <td><b>${esc(r.Strategy)}</b><div class="small muted">${esc(r.MainStrategy)}${r.GroupN ? ' · ' + esc(r.GroupN) : ''}</div></td>
    <td><span class="tag-chip" style="font-size:10px">${esc(r.StrategyTag || '—')}</span></td>
    <td><span class="badge ${segCls}">${esc(r.Segment || '—')}</span></td>
    ${showUser ? `<td><b>@${esc(r.Username)}</b></td>` : ''}
    <td><span class="badge ${r.TradeType === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(r.TradeType)}</span></td>
    <td class="num"><b>${fmtNum(r.Lots, 0)}</b><div class="small muted">${lotSub}</div></td>
    <td class="nowrap small">${esc(shortDT(r.ETime))}</td>
    <td class="num">${fmtNum(r.EPrice)}</td>
    <td class="nowrap small">${esc(shortDT(r.ExitTime))}</td>
    <td class="num">${fmtNum(r.ExitPrice)}</td>
    <td class="num"><b class="${liveCls}">${fmtNum(r.LivePrice)}</b><div class="small ${pnlCls(r.LivePnL)}">${Number(r.LivePnL) >= 0 ? '+' : ''}${fmtMoney(r.LivePnL)}</div></td>
    <td class="num ${pnlCls(r.PnL)}"><b>${fmtMoney(r.PnL)}</b></td>
    <td class="num ${pnlCls(r.PnLPct)}">${Number(r.PnLPct) >= 0 ? '+' : ''}${Number(r.PnLPct || 0).toFixed(2)}%</td>
    <td><span class="badge ${r.TradeMode === 'Live' ? 'badge-green' : 'badge-amber'}">${esc(r.TradeMode)}</span><div class="small muted">${esc(r.DataSource || '—')}</div></td>
  </tr>`;
}
function tradeResultHtml() {
  const s = thState(); const role = thRole(); const rows = thFilteredRows();
  const total = rows.length;
  const pnl = rows.reduce((a, r) => a + Number(r.PnL || 0), 0);
  const livePnl = rows.reduce((a, r) => a + Number(r.LivePnL || 0), 0);
  const wins = rows.filter((r) => Number(r.PnL) > 0).length;
  const losses = rows.filter((r) => Number(r.PnL) < 0).length;
  const best = total ? Math.max(...rows.map((r) => Number(r.PnL) || 0)) : 0;
  const worst = total ? Math.min(...rows.map((r) => Number(r.PnL) || 0)) : 0;
  const lotsSum = rows.reduce((a, r) => a + Number(r.Lots || 0), 0);
  const liveN = rows.filter((r) => r.TradeMode === 'Live').length;
  const mockN = total - liveN;
  s.overall = pnl;
  const showUser = thCanSeeUsers();
  const ps = Math.max(20, Number(s.pageSize || 100));
  const totalPages = Math.max(1, Math.ceil(total / ps));
  if (Number(s.page || 1) > totalPages) s.page = totalPages;
  if (Number(s.page || 1) < 1) s.page = 1;
  s.page = Number(s.page || 1);
  const pageRows = rows.slice((s.page - 1) * ps, s.page * ps);
  const overview = s.hideOverview ? '' : `<div class="kpi-grid" id="th-overview">
      <div class="kpi blue"><div class="label">Total Trades</div><div class="value">${total}</div><div class="sub">${mockN} Mock · ${liveN} Live${s.segment !== 'ALL' ? ' · ' + esc(s.segment) : ''}</div></div>
      <div class="kpi ${pnl >= 0 ? 'green' : 'red'}"><div class="label">Realised P&amp;L</div><div class="value">${fmtMoney(pnl)}</div><div class="sub">Net closed P&amp;L for filters</div></div>
      <div class="kpi teal"><div class="label">Win Rate</div><div class="value">${total ? Math.round(wins / total * 100) : 0}%</div><div class="sub">${wins} wins · ${losses} losses</div></div>
      <div class="kpi ${livePnl >= 0 ? 'green' : 'red'}"><div class="label">Live P&amp;L (MTM)</div><div class="value">${fmtMoney(livePnl)}</div><div class="sub">Marked to live prices</div></div>
      <div class="kpi amber"><div class="label">Best Trade</div><div class="value">${fmtMoney(best)}</div><div class="sub">Highest single P&amp;L</div></div>
      <div class="kpi indigo"><div class="label">Worst Trade</div><div class="value">${fmtMoney(worst)}</div><div class="sub">Lowest single P&amp;L</div></div>
      <div class="kpi blue"><div class="label">Total Lots</div><div class="value">${fmtNum(lotsSum, 0)}</div><div class="sub">Contracts across filtered rows</div></div>
      <div class="kpi teal"><div class="label">Overview</div><div class="value" style="font-size:13.5px;line-height:1.35">${s.hideOverview ? 'Hidden' : 'Visible'}</div><div class="sub"><a href="javascript:void(0)" onclick="thToggleOverview()">${s.hideOverview ? 'Show P/L overview' : 'Hide P/L overview'}</a></div></div>
    </div>`;
  const hiddenNote = s.hideOverview ? `<div class="ai-banner info mb-12" style="background:rgba(37,99,235,.08);border:1px solid rgba(37,99,235,.25);color:var(--ink2);padding:9px 12px;border-radius:10px">P/L overview hidden — <a href="javascript:void(0)" onclick="thToggleOverview()">show P/L overview</a> · ${total} trades · Net P&amp;L <b class="${pnlCls(pnl)}">${fmtMoney(pnl)}</b></div>` : '';
  const tbody = pageRows.length ? pageRows.map((r, i) => thRowHtml(r, (s.page - 1) * ps + i)).join('')
    : `<tr><td colspan="${TH_COLS.filter((c) => !c.roles || c.roles.includes(role)).length + 1}"><div class="empty"><div class="ico">📭</div><div class="t">No trades match these filters</div><div class="s">Try another segment tab, clear a filter or click Reset Filters.</div></div></td></tr>`;
  const activeBits = [];
  if (s.segment !== 'ALL') activeBits.push(s.segment);
  if (s.tag !== 'All') activeBits.push('Tag: ' + s.tag);
  if (s.lot !== 'All') activeBits.push('Lot: ' + s.lot);
  if (s.source !== 'All') activeBits.push('Source: ' + s.source);
  if (s.index !== 'All') activeBits.push('Index: ' + s.index);
  if (s.mode !== 'All') activeBits.push('Mode: ' + s.mode);
  return `${overview}${hiddenNote}
    <div class="card th-table-card" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line2)">
        <div><b style="font-size:13.5px">Trade Book <span class="muted small" style="font-weight:500">(${total} rows · ${esc(s.from)} → ${esc(s.to)}${activeBits.length ? ' · ' + esc(activeBits.join(' · ')) : ''})</span></b>
          ${s.sortKey && s.sortDir ? `<div class="small muted">Sorted by ${esc((TH_COLS.find((c) => c.key === s.sortKey) || {}).label || s.sortKey)} ${s.sortDir === 'desc' ? '↓ descending' : '↑ ascending'} · click again to toggle, third click resets</div>` : '<div class="small muted">Click any column heading to sort — 1st click ascending ↑, 2nd descending ↓, 3rd resets</div>'}</div>
        <div class="flex wrap gap-8"><button class="btn btn-outline btn-xs" onclick="thToggleOverview()">${s.hideOverview ? '👁 Show P/L Overview' : '🙈 Hide P/L Overview'}</button><button class="btn btn-outline btn-xs" onclick="thExport('csv')">⬇ CSV</button><button class="btn btn-outline btn-xs" onclick="thExportFile('pdf')">📄 PDF</button><button class="btn btn-outline btn-xs" onclick="thExportFile('xlsx')">📊 Excel</button><button class="btn btn-outline btn-xs" onclick="thScreenshot()">📸 Screenshot</button></div>
      </div>
      <div style="overflow:auto;max-height:720px">
        <table class="tbl th-tbl" style="min-width:${showUser ? '1780px' : '1660px'}"><thead><tr id="th-head-row">${thHeadRowHtml()}</tr></thead><tbody id="th-tbody">${tbody}</tbody></table>
      </div>
      ${thPagerHtml(total, rows.length, pnl, livePnl)}
      <div class="flex wrap gap-12 items-center justify-between small muted" style="padding:9px 16px;border-top:1px solid var(--line2)">
        <span>📊 <b>${total}</b> trades · Realised <b class="${pnlCls(pnl)}">${fmtMoney(pnl)}</b> · Live MTM <b class="${pnlCls(livePnl)}">${fmtMoney(livePnl)}</b> · Win rate <b>${total ? Math.round(wins / total * 100) : 0}%</b></span>
        <span>Real contracts: NIFTY/BANKNIFTY/SENSEX/BANKEX options, futures, MCX &amp; cash · lots, source &amp; tag from trade book${rows.length > 2500 ? ' · live auto-refresh paused for large result' : ''}</span>
      </div>
    </div>`;
}
function thPagerHtml(total, filteredCount, pnl, livePnl) {
  const s = thState(); const ps = Math.max(20, Number(s.pageSize || 100)); const pages = Math.max(1, Math.ceil(filteredCount / ps)); const page = Math.max(1, Math.min(pages, Number(s.page || 1)));
  const start = filteredCount ? (page - 1) * ps + 1 : 0; const end = Math.min(filteredCount, page * ps);
  let lo = Math.max(1, page - 2), hi = Math.min(pages, page + 2);
  if (lo > 1) hi = Math.min(pages, hi + (3 - (page - lo)));
  if (hi < pages) lo = Math.max(1, lo - (3 - (hi - page)));
  const nums = []; for (let p = Math.max(1, lo); p <= Math.min(pages, hi); p++) nums.push(p);
  const btn = (p, label, dis, act) => `<button class="btn btn-xs ${act ? 'btn-teal' : 'btn-outline'}" ${dis ? 'disabled' : ''} onclick="thSetPage(${p})">${label}</button>`;
  return `<div class="th-pager">
    <span class="small muted">Showing <b>${start}–${end}</b> of <b>${filteredCount.toLocaleString('en-IN')}</b> trades · Page <b>${page}</b> of <b>${pages}</b></span>
    <span class="flex wrap gap-6 items-center">
      ${btn(1, '« First', page <= 1)}${btn(page - 1, '‹ Prev', page <= 1)}
      ${nums.map((p) => btn(p, String(p), false, p === page)).join('')}
      ${btn(page + 1, 'Next ›', page >= pages)}${btn(pages, 'Last »', page >= pages)}
      <select id="th-page-size" style="width:auto;padding:5px 8px;margin-left:6px" onchange="thSetPageSize(this.value)">${[50, 100, 250, 500].map((n) => `<option value="${n}" ${n === ps ? 'selected' : ''}>${n} / page</option>`).join('')}</select>
    </span>
  </div>`;
}
function thSetPage(p) {
  const s = thState(); const filtered = thFilteredRows(); const ps = Math.max(20, Number(s.pageSize || 100)); const pages = Math.max(1, Math.ceil(filtered.length / ps));
  s.page = Math.max(1, Math.min(pages, Number(p) || 1));
  const res = document.getElementById('th-result'); if (res) res.innerHTML = tradeResultHtml();
  const card = document.querySelector('.th-table-card'); if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function thSetPageSize(v) {
  const s = thState(); s.pageSize = Number(v) || 100; s.page = 1;
  const res = document.getElementById('th-result'); if (res) res.innerHTML = tradeResultHtml();
}
function thSortBy(key, dir) { const s = thState(); s.sortKey = key; s.sortDir = dir || 'asc'; }
function thCurrentFilters() {
  const s = thState(); const role = thRole();
  const body = { type: 'trades', family: 'All', from: s.from, to: s.to };
  if (['admin', 'superadmin'].includes(role) && s.user && s.user !== 'AllUser') body.username = s.user;
  if (s.segment !== 'ALL') body.segment = s.segment;
  if (s.tag !== 'All') body.strategy_tag = s.tag;
  if (s.lot !== 'All') body.lot = s.lot;
  if (s.source !== 'All') body.data_source = s.source;
  if (s.index !== 'All') body.index = s.index;
  if (s.mode !== 'All') body.trade_mode = s.mode;
  return body;
}
function thCsvRow(r) {
  return [r.Contract, r.Underlying || r.Symbol, r.Segment, r.Lots, r.LotSize, r.Strategy, r.StrategyTag, r.IndexName, r.DataSource,
    String(r.ETime || '').slice(0, 10), r.Username, r.MainStrategy, r.TradeType, r.ETime, r.EPrice, r.ExitTime, r.ExitPrice,
    r.LivePrice, r.LivePnL, r.PnL, r.PnLPct, r.ExitReason, r.TradeExecution];
}
const TH_CSV_COLS = ['Contract', 'Underlying', 'Segment', 'Lots', 'LotSize', 'Strategy', 'StrategyTag', 'Index', 'DataSource', 'Date', 'User',
  'Family', 'Type', 'EntryTime', 'Entry', 'ExitTime', 'Exit', 'LivePrice', 'LivePnL', 'PnL', 'PnLPct', 'ExitReason', 'TradeExecution'];
function thExport(kind) {
  const rows = thFilteredRows(); if (!rows.length) { toast('No trades match the current filters', 'warn'); return; }
  const s = thState();
  if (kind === 'csv' || !kind) {
    const csv = [TH_CSV_COLS.join(','), ...rows.map((r) => thCsvRow(r).map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `TradeHistory_${s.segment === 'ALL' ? 'All' : s.segment}_${s.to}.csv`);
    toast('CSV exported (' + rows.length + ' rows)', 'success'); return;
  }
}
function thExportFile(fmt) {
  const rows = thFilteredRows(); if (!rows.length) { toast('No trades match the current filters', 'warn'); return; }
  const s = thState();
  const body = thCurrentFilters(); body.format = fmt;
  exportReportFile(body, `TradeHistory_${s.segment === 'ALL' ? 'All' : s.segment}_${s.to}.${fmt}`);
}
function thExportPng() { thScreenshot(); }
function thScreenshot() {
  const s = thState(); const rows = thFilteredRows();
  if (!rows.length) { toast('No trades match the current filters', 'warn'); return; }
  const pnl = rows.reduce((a, r) => a + Number(r.PnL || 0), 0);
  const lp = rows.reduce((a, r) => a + Number(r.LivePnL || 0), 0);
  const wins = rows.filter((r) => Number(r.PnL) > 0).length;
  const title = 'Trade History — ' + (s.segment === 'ALL' ? 'All Segments' : s.segment);
  const bits = [`${s.from} → ${s.to}`, `${rows.length} trades`, `Realised Rs ${fmtNum(pnl)}`, `Live MTM Rs ${fmtNum(lp)}`, `Win ${Math.round(wins / rows.length * 100)}%`];
  if (s.tag !== 'All') bits.push('Tag ' + s.tag); if (s.lot !== 'All') bits.push('Lot ' + s.lot);
  if (s.source !== 'All') bits.push('Source ' + s.source); if (s.index !== 'All') bits.push('Index ' + s.index); if (s.mode !== 'All') bits.push('Mode ' + s.mode);
  const cols = ['#', 'Contract', 'Segment', 'Lots', 'Strategy', 'Tag', 'Type', 'Entry Time', 'Entry', 'Exit Time', 'Exit', 'Live Price', 'Live PnL', 'PnL', 'PnL %', 'Mode', 'Source'];
  const showUser = thCanSeeUsers(); if (showUser) cols.splice(3, 0, 'User');
  const lines = ['## P/L Overview', bits.join('   |   '), '', cols.join(' | '), '-'.repeat(126)];
  rows.slice(0, 320).forEach((r, i) => {
    const row = [i + 1, r.Contract, r.Segment, r.Lots, r.Strategy, r.StrategyTag, r.TradeType, String(r.ETime || '').slice(0, 16), fmtNum(r.EPrice), String(r.ExitTime || '').slice(5, 16), fmtNum(r.ExitPrice), fmtNum(r.LivePrice), fmtNum(r.LivePnL), fmtNum(r.PnL), Number(r.PnLPct || 0).toFixed(2) + '%', r.TradeMode, r.DataSource];
    if (showUser) row.splice(3, 0, '@' + r.Username);
    lines.push(row.join(' | '));
  });
  if (rows.length > 320) lines.push(`... ${rows.length - 320} more rows — use PDF/Excel export for the complete list`);
  exportPng(title, bits.slice(0, 4).join(' · '), lines, `TradeHistory_${s.segment === 'ALL' ? 'All' : s.segment}_${s.to}.png`);
}


/* ==========================================================================
   SIGNALS — ADVANCED + REAL CHARTINGPLATFORM FEED (status tabs, segment,
   dates, strategy tag, data source, index, trade mode, pagination,
   auto-generation of ChartingPlatform trades from signals)
   ========================================================================== */
const SIG_INDEX_LIST = ['NIFTY', 'BANKNIFTY', 'SENSEX', 'BANKEX', 'FINNIFTY', 'MIDCPNIFTY', 'RELIANCE', 'HDFCBANK', 'TCS', 'INFY', 'ICICIBANK', 'SBIN', 'CRUDEOIL', 'GOLD'];
const SIG_TAG_LIST = ['Breakout', 'Momentum', 'Trend Following', 'Reversal', 'Option Flow', 'Scalping Pro',
  'PivotAI', 'MomentumWave', 'SupertrendSwing', 'Scalpsniper', 'CrossWaveStrategy', 'SUPEREMA',
  'ARIESOPTION(Stock)', 'MCXTrendForce', 'EMAX', 'BankNiftyScalper', 'Scalping-Synex',
  'Priceactionscalping', 'StockPulse', 'TRENDINGSCALP', 'TradeReactor', 'StrikeZoneAI',
  'BNOPTIONHUNTER', 'Thewheel', 'ADIndex', 'ABPHOENIX', 'Alphasignal', 'brahmashtra',
  'ARIESPLUS', 'AREISMARVO', 'ARIESFBO', 'ARIESRETESTPRO'];
const SIG_STATUS_TABS = [['All', 'All'], ['Close', 'Close'], ['Not Executed', 'Not Executed']];
function sigState() {
  const today = (typeof istTodayStr === 'function') ? istTodayStr() : '2026-12-18';
  if (!PAGE.sig || !PAGE.sig._v2) {
    PAGE.sig = { _v2: true, status: 'All', segment: 'All', tag: 'All', source: 'All', index: 'All', mode: 'All',
      from: '2026-12-01', to: today, page: 1, page_size: 50, rows: [], facets: { segments: [], tags: [], sources: [], indexes: [], modes: [] },
      summary: { all: 0, close: 0, not_executed: 0, matching: 0, charting_trades: 0 }, total: 0, pages: 1, _busy: false };
  }
  return PAGE.sig;
}
function sigStopTimers() { if (PAGE.sig && PAGE.sig.timer) { clearInterval(PAGE.sig.timer); PAGE.sig.timer = null; } }
function sigCanManage() { return ['admin', 'superadmin'].includes((state.user || {}).role); }
async function pageSignals() {
  const s = sigState();
  sigStopTimers();
  await sigLoad(false);
}
function sigBody(extra) {
  const s = sigState();
  return Object.assign({
    Status: s.status === 'All' ? 'All' : s.status, Segment: s.segment === 'All' ? 'All' : s.segment,
    StrategyTag: s.tag === 'All' ? 'All' : s.tag, DataSource: s.source === 'All' ? 'All' : s.source,
    Index: s.index === 'All' ? 'All' : s.index, TradeMode: s.mode === 'All' ? 'All' : s.mode,
    From_date: String(s.from || '').replace(/-/g, '.'), To_date: String(s.to || '').replace(/-/g, '.'),
    page: s.page, page_size: s.page_size,
  }, extra || {});
}
async function sigLoad(showToast) {
  const s = sigState(); if (s._busy) return;
  s._busy = true;
  const d = await api('/AdminChartingPlatformData1', 'POST', sigBody());
  s._busy = false;
  if (!d || !d.Status) { toast((d && d.message) || 'Failed to load signals', 'error'); sigPaint(); return; }
  s.rows = d.Admin || d.Data || [];
  s.facets = d.facets || s.facets;
  s.summary = d.summary || {};
  s.total = Number(d.total || 0); s.pages = Math.max(1, Number(d.pages || 1)); s.page = Math.max(1, Number(d.page || 1));
  // if a selected facet disappeared in new data, fall back to All
  const fac = s.facets || {};
  if (s.segment !== 'All' && !(fac.segments || []).includes(s.segment)) s.segment = 'All';
  if (s.tag !== 'All' && !(fac.tags || []).includes(s.tag)) s.tag = 'All';
  if (s.source !== 'All' && !(fac.sources || []).includes(s.source)) s.source = 'All';
  if (s.index !== 'All' && !(fac.indexes || []).includes(s.index)) s.index = 'All';
  sigPaint();
  if (showToast) toast(`${s.total} signal${s.total === 1 ? '' : 's'} loaded`, 'success');
}
function sigReadFilters() {
  const s = sigState();
  const get = (id, key) => { const el = document.getElementById(id); if (el) s[key] = el.value; };
  get('sig-segment', 'segment'); get('sig-tag', 'tag'); get('sig-source', 'source'); get('sig-index', 'index'); get('sig-mode', 'mode');
  get('sig-from', 'from'); get('sig-to', 'to');
}
async function sigApply() {
  const s = sigState();
  sigReadFilters(); s.page = 1;
  await sigLoad(false);
  const info = document.getElementById('sig-filter-info'); if (info) info.textContent = sigFilterInfo();
}
async function sigResetFilters() {
  const s = sigState();
  s.status = 'All'; s.segment = 'All'; s.tag = 'All'; s.source = 'All'; s.index = 'All'; s.mode = 'All';
  s.from = '2026-12-01'; s.to = (typeof istTodayStr === 'function') ? istTodayStr() : s.to; s.page = 1;
  await sigLoad(true);
}
async function sigSetStatus(st) {
  const s = sigState(); s.status = st; s.page = 1; await sigLoad(false);
}
async function sigGoPage(p) {
  const s = sigState(); const np = Math.max(1, Math.min(s.pages, Number(p) || 1)); if (np === s.page) return;
  s.page = np; await sigLoad(false);
  const card = document.querySelector('.sig-table-card'); if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function sigSetPageSize(v) {
  const s = sigState(); s.page_size = Number(v) || 50; s.page = 1; await sigLoad(false);
}
function sigFilterInfo() {
  const s = sigState(); const bits = [`${s.total} signal${s.total === 1 ? '' : 's'}`];
  if (s.status !== 'All') bits.push('Status: ' + s.status);
  if (s.segment !== 'All') bits.push('Segment: ' + s.segment);
  if (s.tag !== 'All') bits.push('Tag: ' + s.tag);
  if (s.source !== 'All') bits.push('Source: ' + s.source);
  if (s.index !== 'All') bits.push('Index: ' + s.index);
  if (s.mode !== 'All') bits.push('Mode: ' + s.mode);
  return bits.join(' · ');
}
function sigOpts(items, cur) {
  return items.map((it) => {
    const val = Array.isArray(it) ? it[0] : it; const lab = Array.isArray(it) ? it[1] : it;
    return `<option value="${escAttr(val)}" ${String(val) === String(cur) ? 'selected' : ''}>${esc(lab)}</option>`;
  }).join('');
}
function sigStatusTabsHtml() {
  const s = sigState(); const sm = s.summary || {};
  const counts = { 'All': sm.all || 0, 'Close': sm.close || 0, 'Not Executed': sm.not_executed || 0 };
  return `<div class="pill-tabs sig-status-tabs" id="sig-status-tabs">${SIG_STATUS_TABS.map(([val, lab]) => `<button class="pill-tab ${s.status === val ? 'active' : ''}" onclick="sigSetStatus('${val}')">${lab}<span class="cnt">${Number(counts[val] || 0).toLocaleString('en-IN')}</span></button>`).join('')}</div>`;
}
function sigFilterHtml() {
  const s = sigState(); const fac = s.facets || {};
  const segments = [['All', 'All Segments'], ...(fac.segments || ['NFO', 'Cash', 'BFO', 'MCX']).map((x) => [x, x])];
  const tags = [['All', 'All Strategy Tags'], ...(fac.tags || SIG_TAG_LIST).map((x) => [x, x])];
  const sources = [['All', 'All Data Sources'], ...(fac.sources || ['Option Chain', 'MT4']).map((x) => [x, x])];
  const indexes = [['All', 'All Indices'], ...(fac.indexes || SIG_INDEX_LIST).map((x) => [x, x])];
  const modes = [['All', 'All Trade Modes'], ['Live', 'Live'], ['Mock', 'Mock']];
  return `<div class="th-filter-grid sig-filter-grid">
    <div class="field"><label>Segment</label><select id="sig-segment" onchange="sigApply()">${sigOpts(segments, s.segment)}</select></div>
    <div class="field"><label>Strategy Tag</label><select id="sig-tag" onchange="sigApply()">${sigOpts(tags, s.tag)}</select></div>
    <div class="field"><label>Data Source</label><select id="sig-source" onchange="sigApply()">${sigOpts(sources, s.source)}</select></div>
    <div class="field"><label>Index</label><select id="sig-index" onchange="sigApply()">${sigOpts(indexes, s.index)}</select></div>
    <div class="field"><label>Trade Mode</label><select id="sig-mode" onchange="sigApply()">${sigOpts(modes, s.mode)}</select></div>
    <div class="field"><label>From Date</label><input type="date" id="sig-from" value="${escAttr(s.from)}" onchange="sigApply()"></div>
    <div class="field"><label>To Date</label><input type="date" id="sig-to" value="${escAttr(s.to)}" onchange="sigApply()"></div>
    <div class="field"><label>&nbsp;</label><button class="btn btn-outline btn-sm" style="width:100%" onclick="sigResetFilters()">↺ Reset Filters</button></div>
  </div>`;
}
function sigRowsHtml() {
  const s = sigState(); const rows = s.rows || [];
  if (!rows.length) return `<tr><td colspan="18"><div class="empty"><div class="ico">⚡</div><div class="t">No Records Found</div><div class="s">No signals match the selected status, segment, dates and filters.</div></div></td></tr>`;
  const offset = (s.page - 1) * s.page_size;
  return rows.map((r, i) => {
    const contract = r.Contract || r.TSymbol || '—';
    const isOpt = r.Optiontype === 'CE' || r.Optiontype === 'PE';
    const statusCls = r.Status === 'Close' ? 'badge-green' : 'badge-amber';
    const segCls = r.Segment === 'Cash' ? 'badge-teal' : r.Segment === 'BFO' ? 'badge-indigo' : r.Segment === 'MCX' ? 'badge-amber' : 'badge-blue';
    return `<tr>
      <td class="muted">${offset + i + 1}</td>
      <td><b class="mono th-contract">${esc(contract)}</b>${r.Optiontype ? ` <span class="badge ${r.Optiontype === 'CE' ? 'badge-green' : 'badge-red'}" style="font-size:9px">${esc(r.Optiontype)}</span>` : ''}<div class="small muted">${esc(r.TSymbol || r.IndexName || '')}${r.Lots ? ' · ' + fmtNum(r.Lots, 0) + ' lots' : ''}</div></td>
      <td class="nowrap small">${esc(shortDT(r.EntryTime))}</td>
      <td><span class="badge ${segCls}">${esc(r.Segment || '—')}</span></td>
      <td><span class="tag-chip" style="font-size:10px">${esc(r.StrategyTag || '—')}</span></td>
      <td><b>${esc(r.IndexName || r.TSymbol || '—')}</b></td>
      <td><span class="badge ${r.TType === 'BUY' ? 'badge-green' : 'badge-red'}">${r.TType === 'BUY' ? '▲' : '▼'} ${esc(r.TType)}</span></td>
      <td class="num">${fmtNum(r.EntryPrice)}</td>
      <td><span class="badge ${statusCls}">${esc(r.Status)}</span></td>
      <td class="num">${fmtNum(r.Sl)}</td>
      <td class="num">${fmtNum(r.Target)}</td>
      <td class="num"><b>${fmtNum(r.Price)}</b></td>
      <td><b>@${esc(r.Username || '—')}</b></td>
      <td class="nowrap small">${r.Exittime ? esc(shortDT(r.Exittime)) : '—'}</td>
      <td class="nowrap small">${esc(r.Expirydate || '—')}</td>
      <td><span class="badge ${r.DataSource === 'Option Chain' ? 'badge-indigo' : 'badge-gray'}">${esc(r.DataSource || '—')}</span></td>
      <td><span class="badge ${r.TradeMode === 'Live' ? 'badge-green' : 'badge-amber'}">${esc(r.TradeMode || '—')}</span></td>
      <td>${r.TradeID ? `<span class="badge badge-teal" title="ChartingPlatform trade auto-generated from this signal">Trade #${r.TradeID}</span>` : (r.Status === 'Not Executed' ? '<span class="small muted">Pending</span>' : '<span class="small muted">—</span>')}</td>
    </tr>`;
  }).join('');
}
function sigPagerHtml() {
  const s = sigState(); const total = Number(s.total || 0); const pages = Math.max(1, Number(s.pages || 1)); const page = Number(s.page || 1);
  const size = Number(s.page_size || 50); const start = total ? (page - 1) * size + 1 : 0; const end = Math.min(total, page * size);
  // build page window
  let lo = Math.max(1, page - 2), hi = Math.min(pages, page + 2);
  if (lo > 1) { hi = Math.min(pages, hi + (3 - (page - lo))); }
  if (hi < pages) { lo = Math.max(1, lo - (3 - (hi - page))); }
  const nums = [];
  for (let p = Math.max(1, lo); p <= Math.min(pages, hi); p++) nums.push(p);
  const btn = (p, label, dis, act) => `<button class="btn btn-xs ${act ? 'btn-teal' : 'btn-outline'}" ${dis ? 'disabled' : ''} onclick="sigGoPage(${p})">${label}</button>`;
  return `<div class="sig-pager">
    <span class="small muted">Showing <b>${start}–${end}</b> of <b>${total.toLocaleString('en-IN')}</b> signals · Page <b>${page}</b> of <b>${pages}</b></span>
    <span class="flex wrap gap-6 items-center">
      ${btn(1, '« First', page <= 1)}
      ${btn(page - 1, '‹ Prev', page <= 1)}
      ${nums.map((p) => btn(p, String(p), false, p === page)).join('')}
      ${btn(page + 1, 'Next ›', page >= pages)}
      ${btn(pages, 'Last »', page >= pages)}
      <select id="sig-page-size" style="width:auto;padding:5px 8px;margin-left:6px" onchange="sigSetPageSize(this.value)">${[25, 50, 100].map((n) => `<option value="${n}" ${n === size ? 'selected' : ''}>${n} / page</option>`).join('')}</select>
    </span>
  </div>`;
}
function sigPaint() {
  const s = sigState(); const sm = s.summary || {};
  const manage = sigCanManage();
  const actions = `${manage ? `<button class="btn btn-teal btn-sm" onclick="openSigGenerateModal()">⚡ Generate Trades from Signals</button><button class="btn btn-primary btn-sm" onclick="openSignalModal()">+ Add Signal</button>` : ''}<button class="btn btn-outline btn-sm" onclick="sigLoad(false)">⟳ Refresh</button>`;
  const k = (cls, label, value, sub) => `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ''}</div></div>`;
  const html = `${pageHead('Signals', 'Signals', 'Real ChartingPlatform signal feed — status tabs, segment / tag / data source / index / trade mode filters, pagination & auto-generated ChartingPlatform trades', actions)}
    <div id="sig-status-wrap">${sigStatusTabsHtml()}</div>
    <div class="kpi-grid">
      ${k('blue', 'All Signals', Number(sm.all || 0).toLocaleString('en-IN'), `${esc(s.from)} → ${esc(s.to)} current date range`)}
      ${k('green', 'Close Signals', Number(sm.close || 0).toLocaleString('en-IN'), 'Closed · linked to auto-generated trades')}
      ${k('amber', 'Not Executed', Number(sm.not_executed || 0).toLocaleString('en-IN'), 'Pending signals waiting to execute')}
      ${k('teal', 'ChartingPlatform Trades', Number(sm.charting_trades || 0).toLocaleString('en-IN'), 'Total auto-generated from this feed')}
    </div>
    <div class="card mb-12 th-filter-card">
      ${sigFilterHtml()}
      <div class="flex wrap gap-8 items-center justify-between" style="margin-top:10px">
        <div class="flex wrap gap-8 items-center"><span class="small muted" id="sig-filter-info">${esc(sigFilterInfo())}</span></div>
        <span class="small muted">Closed signals auto-generate a ChartingPlatform trade · Use <b>Generate Trades from Signals</b> to execute pending Not Executed signals</span>
      </div>
    </div>
    <div class="card sig-table-card" style="padding:0;overflow:hidden">
      <div class="flex wrap gap-8 items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line2)">
        <b style="font-size:13px">Signal Feed <span class="muted small" style="font-weight:500">(${s.total.toLocaleString('en-IN')} matching · status ${esc(s.status === 'All' ? 'All' : s.status)})</span></b>
        <span class="small muted">${s.status === 'Not Executed' ? 'Pending signals have no linked trade yet' : 'Trade # column links auto-generated ChartingPlatform trades'}</span>
      </div>
      <div style="overflow:auto;max-height:700px">
        <table class="tbl sig-tbl" style="min-width:1780px"><thead><tr>
          <th>#</th><th>CONTRACT / SYMBOL</th><th>ENTRY TIME</th><th>SEGMENT</th><th>STRATEGY TAG</th><th>INDEX</th><th>TYPE</th><th>ENTRY PRICE</th><th>STATUS</th><th>SL</th><th>TARGET</th><th>LTP / PRICE</th><th>USER</th><th>EXIT TIME</th><th>EXPIRY</th><th>DATA SOURCE</th><th>TRADE MODE</th><th>TRADE</th>
        </tr></thead><tbody id="sig-tbody">${sigRowsHtml()}</tbody></table>
      </div>
      ${sigPagerHtml()}
    </div>`;
  renderShell(location.hash, html);
}
function renderSignals() { sigPaint(); }

/* ---- Generate Charting trades from pending signals ---- */
function openSigGenerateModal() {
  const s = sigState(); const pending = Number((s.summary || {}).not_executed || 0);
  openModal({
    size: 'modal-sm', title: '⚡ Generate Charting Trades from Signals',
    body: `<div class="ai-banner ok" style="margin-bottom:10px">Pending <b>Not Executed</b> signals: <b>${pending.toLocaleString('en-IN')}</b> · ChartingPlatform trades: <b>${Number((s.summary || {}).charting_trades || 0).toLocaleString('en-IN')}</b></div>
      <form id="sig-gen-form" onsubmit="return false">
        ${field('How many trades to auto-generate?', inp('count', 25, 'number', 'min="1" max="500"'))}
      </form>
      <div class="small muted" style="margin-top:8px;line-height:1.6">Executes up to <b>N</b> pending Not Executed signals into closed <b>ChartingPlatform</b> trades (linked via signal ID, with contract, lots, entry/exit, P&amp;L, target/SL and exit reason). If fewer pending signals exist, fresh feed signals are created to fulfill the count. Max 500 per run.</div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" id="sig-gen-btn" onclick="runSigGenerate()">⚡ Generate Trades</button>`,
  });
}
async function runSigGenerate() {
  const inp = document.getElementById('f-count'); const count = Math.max(1, Math.min(500, parseInt((inp && inp.value) || '25', 10) || 25));
  const btn = document.getElementById('sig-gen-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Generating…'; }
  const d = await api('/signals/generate', 'POST', { count });
  if (d && d.Status) {
    toast(d.message || `Generated ${d.generated} ChartingPlatform trades`, 'success');
    closeModal();
    sigState().page = 1; sigState().status = 'All';
    await sigLoad(false);
    const wrap = document.getElementById('sig-status-wrap'); if (wrap) wrap.innerHTML = sigStatusTabsHtml();
  } else {
    toast((d && d.message) || 'Failed to generate trades', 'error');
    if (btn) { btn.disabled = false; btn.textContent = '⚡ Generate Trades'; }
  }
}

/* ---- Add Signal modal (overrides old version) ---- */
function openSignalModal() {
  const idxOpts = SIG_INDEX_LIST.map((x) => [x, x]);
  openModal({
    size: 'modal-lg', title: '⚡ Add Signal',
    body: `<form id="signal-form" class="form-grid" onsubmit="return false">
      ${field('Index / Symbol *', sel('index_name', idxOpts, 'NIFTY'))}
      ${field('Segment', sel('segment', ['NFO', 'BFO', 'MCX', 'Cash'], 'NFO'))}
      ${field('Strategy Tag', sel('strategy_tag', SIG_TAG_LIST, 'Breakout'))}
      ${field('Type', sel('ttype', ['BUY', 'SELL'], 'BUY'))}
      ${field('Entry Time', `<input type="datetime-local" id="f-entry_time" name="entry_time" value="2026-12-17T10:30">`)}
      ${field('Status', sel('status', ['Not Executed', 'Close'], 'Not Executed'))}
      ${field('Entry Price', inp('entry_price', '25550', 'number', 'step="0.05"'))}
      ${field('Stop Loss', inp('sl', '25470', 'number', 'step="0.05"'))}
      ${field('Target', inp('target', '25650', 'number', 'step="0.05"'))}
      ${field('Option Type', sel('optiontype', [['', '— Future / Cash'], ['CE', 'CE'], ['PE', 'PE']], 'CE'))}
      ${field('Expiry Date', inp('expirydate', '2026-12-24', 'date'))}
      ${field('Data Source', sel('data_source', ['Option Chain', 'MT4'], 'Option Chain'))}
      ${field('Trade Mode', sel('trade_mode', ['Live', 'Mock'], 'Live'))}
      ${field('Lots (blank = auto lot size)', inp('lots', '', 'number', 'min="1" placeholder="auto"'))}
      <div class="span2 small muted">Status <b>Close</b> immediately auto-generates a linked ChartingPlatform trade. <b>Not Executed</b> stays pending until executed from “Generate Trades from Signals”.</div>
    </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveSignal()">Add Signal</button>`,
  });
}
async function saveSignal() {
  const f = readForm('#signal-form');
  const body = { ...f, tsymbol: f.index_name, symbol: f.index_name };
  const d = await api('/signals', 'POST', body);
  if (d && d.Status) {
    toast(d.message || 'Signal added', 'success');
    closeModal();
    const s = sigState(); s.page = 1;
    await sigLoad(false);
  } else toast((d && d.message) || 'Failed to add signal', 'error');
}


/* ==========================================================================
   STRATEGY BUILDERS — all 5 families:
   Scalping · Option Strategy · Pattern · Indicator (Golden Strategy) · ChartingPlatform
   Deeper fields: option leg builder / ladder / four-leg / shifting,
   scalping single/multiple lots, target-1/2/3, step-up, cycle limits, working days,
   indicator presets/templates, ChartingPlatform signals config.
   ========================================================================== */
if (typeof SB_TABS !== 'undefined' && !SB_TABS.some((t) => t.key === 'Indicator')) {
  SB_TABS.push({ key: 'Indicator', label: 'Indicator', icon: '📈', color: '#0d9488', grad: 'linear-gradient(90deg,#0d9488,#10b981)', badge: 'INDICATOR // GOLDEN', soft: '#ccfbf1' });
  SB_TABS.push({ key: 'ChartingPlatform', label: 'ChartingPlatform', icon: '📊', color: '#7c3aed', grad: 'linear-gradient(90deg,#7c3aed,#ec4899)', badge: 'CHARTING // SIGNAL FEED', soft: '#f3e8ff' });
}
const SB_GOLDEN_STRATEGIES = ['MomentumPicker', 'Super MACD DMI', 'Jobbing', 'Indicator'];
const SB_INDICATOR_PRESETS = {
  'MomentumPicker': { desc: 'Momentum breakout picker — fast/slow EMA, RSI momentum & volume expansion.', fast_ema: '9', slow_ema: '21', rsi_period: '14', momentum_period: '10', macd_fast: '12', macd_slow: '26', macd_signal: '9', adx_period: '14', adx_threshold: '20', supertrend_period: '10', supertrend_multiplier: '3', target: '20', sl: '10', target1: '40', sl1: '15', target2: '60', sl2: '20', trade_count: '5', qty: '1', timeframe: '5' },
  'Super MACD DMI': { desc: 'MACD + DMI/ADX confluence — enters when MACD crosses with trending DMI/ADX.', fast_ema: '12', slow_ema: '26', rsi_period: '14', momentum_period: '14', macd_fast: '12', macd_slow: '26', macd_signal: '9', adx_period: '14', adx_threshold: '25', supertrend_period: '10', supertrend_multiplier: '2.5', target: '25', sl: '12', target1: '50', sl1: '18', target2: '75', sl2: '24', trade_count: '4', qty: '1', timeframe: '5' },
  'Jobbing': { desc: 'Fast jobbing scalp — tight EMA/RSI bands, small targets and frequent cycles.', fast_ema: '5', slow_ema: '13', rsi_period: '7', momentum_period: '5', macd_fast: '6', macd_slow: '13', macd_signal: '5', adx_period: '10', adx_threshold: '18', supertrend_period: '7', supertrend_multiplier: '1.8', target: '8', sl: '5', target1: '14', sl1: '7', target2: '20', sl2: '10', trade_count: '10', qty: '1', timeframe: '1' },
  'Indicator': { desc: 'Generic multi-indicator template — combine EMA, RSI, MACD, ADX & SuperTrend freely.', fast_ema: '9', slow_ema: '21', rsi_period: '14', momentum_period: '10', macd_fast: '12', macd_slow: '26', macd_signal: '9', adx_period: '14', adx_threshold: '20', supertrend_period: '10', supertrend_multiplier: '3', target: '20', sl: '10', target1: '35', sl1: '15', target2: '50', sl2: '20', trade_count: '5', qty: '1', timeframe: '5' },
};
const SB_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
function sbWorkingDaysHtml() {
  return `<div class="field span2"><label>Working Days</label><div class="sb-wd-grid">${SB_DAYS.map((d) => `<label class="sb-wd-item"><input type="checkbox" class="sb-wd" value="${d}" checked> ${d.slice(0, 3)}</label>`).join('')}</div></div>`;
}
function sbCollectWorkingDays() {
  const days = Array.from(document.querySelectorAll('.sb-wd:checked')).map((x) => x.value);
  return days.length ? days : SB_DAYS.slice();
}
function sbEnableBox(label) {
  return `<div class="field span2"><label class="flex items-center gap-8" style="font-size:12.5px;padding-top:4px"><input type="checkbox" id="f-trade_enabled" name="trade_enabled"> ${label}</label></div>`;
}
function sbLeg(act, opt, rule, lots, expiry, shift) {
  return { action: act, opt: opt, rule: rule, lots: Number(lots || 1), expiry: expiry || 'Weekly', shift: Number(shift || 0) };
}
function sbDefaultLegs(strategy) {
  const s = String(strategy || '');
  if (s === 'ShortStraddle') return [sbLeg('SELL', 'CE', 'ATM', 1), sbLeg('SELL', 'PE', 'ATM', 1)];
  if (s === 'LongStraddle') return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('BUY', 'PE', 'ATM', 1)];
  if (s === 'ShortStrangle') return [sbLeg('SELL', 'CE', 'ATM+D', 1), sbLeg('SELL', 'PE', 'ATM-D', 1)];
  if (s === 'LongStrangle') return [sbLeg('BUY', 'CE', 'ATM+D', 1), sbLeg('BUY', 'PE', 'ATM-D', 1)];
  if (s === 'BearCallSpread') return [sbLeg('SELL', 'CE', 'ATM', 1), sbLeg('BUY', 'CE', 'ATM+D', 1)];
  if (s === 'BearPutSpread') return [sbLeg('SELL', 'PE', 'ATM', 1), sbLeg('BUY', 'PE', 'ATM-D', 1)];
  if (s === 'BullCallSpread') return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 1)];
  if (s === 'BullPutSpread') return [sbLeg('SELL', 'PE', 'ATM', 1), sbLeg('BUY', 'PE', 'ATM-D', 1)];
  if (s === 'ShortIronCondor') return [sbLeg('BUY', 'PE', 'ATM-DEEP', 1), sbLeg('SELL', 'PE', 'ATM-D', 1), sbLeg('SELL', 'CE', 'ATM+D', 1), sbLeg('BUY', 'CE', 'ATM+DEEP', 1)];
  if (s === 'LongIronCondor') return [sbLeg('SELL', 'PE', 'ATM-DEEP', 1), sbLeg('BUY', 'PE', 'ATM-D', 1), sbLeg('BUY', 'CE', 'ATM+D', 1), sbLeg('SELL', 'CE', 'ATM+DEEP', 1)];
  if (s === 'ShortIronButterfly') return [sbLeg('BUY', 'PE', 'ATM-D', 1), sbLeg('SELL', 'PE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM', 1), sbLeg('BUY', 'CE', 'ATM+D', 1)];
  if (s === 'LongIronButterfly') return [sbLeg('SELL', 'PE', 'ATM-D', 1), sbLeg('BUY', 'PE', 'ATM', 1), sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 1)];
  if (s === 'ShortFourLegStretegy') return [sbLeg('SELL', 'CE', 'ATM', 1), sbLeg('SELL', 'PE', 'ATM', 1), sbLeg('BUY', 'CE', 'ATM+D', 1), sbLeg('BUY', 'PE', 'ATM-D', 1)];
  if (s === 'LongFourLegStretegy') return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('BUY', 'PE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 1), sbLeg('SELL', 'PE', 'ATM-D', 1)];
  if (s === 'BullCallLadder') return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 1), sbLeg('SELL', 'CE', 'ATM+DEEP', 1)];
  if (s === 'BearPutLadder') return [sbLeg('BUY', 'PE', 'ATM', 1), sbLeg('SELL', 'PE', 'ATM-D', 1), sbLeg('SELL', 'PE', 'ATM-DEEP', 1)];
  if (s === 'CallRatioSpread' || s === 'RatioCallSpread') return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 2)];
  if (s === 'PutRatioSpread' || s === 'RatioPutSpread') return [sbLeg('BUY', 'PE', 'ATM', 1), sbLeg('SELL', 'PE', 'ATM-D', 2)];
  if (s === 'ShortShifting') return [sbLeg('SELL', 'CE', 'ATM', 1, 'Weekly', 30), sbLeg('SELL', 'PE', 'ATM', 1, 'Weekly', -30)];
  if (s === 'LongShifting') return [sbLeg('BUY', 'CE', 'ATM', 1, 'Weekly', 30), sbLeg('BUY', 'PE', 'ATM', 1, 'Weekly', -30)];
  if (s === 'CoveredCall') return [sbLeg('BUY', 'CE', 'ATM-D', 1), sbLeg('SELL', 'CE', 'ATM+D', 1)];
  if (s === 'CoveredPut') return [sbLeg('BUY', 'PE', 'ATM+D', 1), sbLeg('SELL', 'PE', 'ATM-D', 1)];
  if (s === 'LongCollar') return [sbLeg('BUY', 'PE', 'ATM-D', 1), sbLeg('SELL', 'CE', 'ATM+D', 1)];
  if (s === 'ShortCollar') return [sbLeg('SELL', 'PE', 'ATM-D', 1), sbLeg('BUY', 'CE', 'ATM+D', 1)];
  return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 1)];
}
function sbLegRowHtml(l, i) {
  const opt = (arr, v) => arr.map((x) => `<option value="${x}" ${x === v ? 'selected' : ''}>${x}</option>`).join('');
  return `<tr>
    <td class="muted">${i + 1}</td>
    <td><select onchange="sbLegChange(${i},'action',this.value)">${opt(['BUY', 'SELL'], l.action)}</select></td>
    <td><select onchange="sbLegChange(${i},'opt',this.value)">${opt(['CE', 'PE'], l.opt)}</select></td>
    <td><select onchange="sbLegChange(${i},'rule',this.value)">${opt(['ATM', 'ATM+D', 'ATM-D', 'ATM+DEEP', 'ATM-DEEP', 'STRADDLE', 'PREMIUM'], l.rule)}</select></td>
    <td><input type="number" min="1" step="1" value="${Number(l.lots || 1)}" oninput="sbLegChange(${i},'lots',this.value)" style="width:70px;padding:6px 8px"></td>
    <td><select onchange="sbLegChange(${i},'expiry',this.value)">${opt(['Weekly', 'Monthly', 'Next_Weekly'], l.expiry || 'Weekly')}</select></td>
    <td><input type="number" step="1" value="${Number(l.shift || 0)}" oninput="sbLegChange(${i},'shift',this.value)" style="width:70px;padding:6px 8px"></td>
    <td><button type="button" class="btn btn-danger-soft btn-xs" onclick="sbRemoveOptLeg(${i})" title="Remove leg">✕</button></td>
  </tr>`;
}
function sbRenderLegs() {
  const tb = document.getElementById('sb-legs-body'); if (!tb) return;
  const legs = window.__optLegs || [];
  tb.innerHTML = legs.map((l, i) => sbLegRowHtml(l, i)).join('');
  const cnt = document.getElementById('sb-legs-count'); if (cnt) cnt.textContent = `· ${legs.length} leg${legs.length === 1 ? '' : 's'} configured`;
}
function sbLegChange(i, field, val) {
  if (!window.__optLegs || !window.__optLegs[i]) return;
  window.__optLegs[i][field] = (field === 'lots' || field === 'shift') ? Number(val || 0) : val;
}
function sbAddOptLeg() { window.__optLegs = window.__optLegs || []; window.__optLegs.push(sbLeg('BUY', 'CE', 'ATM', 1)); sbRenderLegs(); }
function sbRemoveOptLeg(i) { if (!window.__optLegs) return; if (window.__optLegs.length <= 1) { toast('At least one leg is required', 'warn'); return; } window.__optLegs.splice(i, 1); sbRenderLegs(); }
function sbOptionTemplateChanged() {
  const el = document.getElementById('f-strategy'); if (!el) return;
  const name = el.value; window.__optLegs = sbDefaultLegs(name); sbRenderLegs();
  const hint = document.getElementById('sb-opt-template-hint');
  if (hint) hint.innerHTML = `<b>${esc(name)}</b> template loaded — ${window.__optLegs.length} legs pre-configured. Adjust each leg's action, CE/PE, strike rule, lots, expiry & shift below.`;
}
function sbApplyIndicatorPreset(name) {
  const p = SB_INDICATOR_PRESETS[name] || SB_INDICATOR_PRESETS['Indicator'];
  ['fast_ema', 'slow_ema', 'rsi_period', 'momentum_period', 'macd_fast', 'macd_slow', 'macd_signal', 'adx_period', 'adx_threshold', 'supertrend_period', 'supertrend_multiplier', 'target', 'sl', 'target1', 'sl1', 'target2', 'sl2', 'trade_count', 'qty', 'timeframe'].forEach((k) => {
    const el = document.getElementById('f-' + k); if (el && p[k] !== undefined) el.value = p[k];
  });
  const h = document.getElementById('sb-ind-hint'); if (h) h.innerHTML = `<b>${esc(name)} template:</b> ${esc(p.desc)} Indicator parameters loaded below — tune them before saving.`;
}
function sbChartIndexSync() {
  const ix = document.getElementById('f-index'); const sy = document.getElementById('f-symbol');
  if (ix && sy) sy.value = ix.value;
}
function sbChartModeSync() {
  const tm = document.getElementById('f-trade_mode'); const ex = document.getElementById('f-trade_execution');
  if (tm && ex) ex.value = tm.value === 'LiveTrade' ? 'Live Trade' : 'Mock Trade';
}

function botFormHtml(g) {
  const types = [['Scalping', 'Scalping'], ['Option Strategy', 'Option Strategy'], ['Pattern', 'Pattern'], ['Indicator', 'Indicator (Golden Strategy)'], ['ChartingPlatform', 'ChartingPlatform (Signals)']];
  const cur = g ? g.strategy_type : (PAGE.sb && PAGE.sb.tab) || 'Scalping';
  return `<form id="bot-form" class="form-grid" onsubmit="return false">
    ${field('Strategy Type', sel('strategy_type', types, cur))}
    ${field('Bot Name *', inp('group_name', g ? g.group_name : '', 'text', 'placeholder="e.g. NIFTY Scalper"'))}
    ${field('Fund Required', inp('fund_requirement', g ? g.fund_requirement : '5000', 'text', 'placeholder="5000"'))}
    ${field('Risk in %', inp('risk', g ? g.risk : '10', 'text', 'placeholder="10"'))}
    ${field('Time Origin', sel('time_origin', ['Weekly', 'Monthly', 'Half_Yearly', 'Yearly'], g ? g.time_origin : 'Weekly'))}
    ${field('Product Type', sel('product_type', ['Intraday', 'Delivery'], g ? g.product_type : 'Intraday'))}
    ${field('Short Description', txta('message', g ? (g.message || '') : ''), 'span2')}
  </form>`;
}

function openScriptModal(type, groupName) {
  let inner = '';
  if (type === 'Scalping') {
    inner = `
      <div class="form-section-title">Strategy Selection</div>
      ${field('Strategy', sel('strategy', SCALPING_STRATEGIES, 'Multi_Conditional'))}
      ${field('Exchange', sel('exchange', ['NFO', 'NSE', 'BSE', 'BFO', 'MCX'], 'NFO'))}
      ${field('Instrument', sel('instrument', ['FUTIDX', 'FUTSTK', 'OPTIDX', 'OPTSTK', 'INDEX'], 'FUTIDX'))}
      ${field('Symbol', inp('symbol', 'NIFTY'))}
      <div class="form-section-title">Entry Rule</div>
      ${field('Transaction Type', sel('trade_type', ['BUY', 'SELL'], 'BUY'))}
      ${field('Position Type', sel('fixed_sm', ['Single', 'Multiple'], 'Multiple'))}
      ${field('First Trade Lower Range', inp('entry_price', '25400'))}
      ${field('First Trade Higher Range', inp('entry_range', '25450'))}
      ${field('Lower Range', inp('lower_range', '25200'))}
      ${field('Higher Range', inp('higher_range', '25600'))}
      ${field('Order Type', sel('order_type', ['Pending', 'Market'], 'Pending'))}
      ${field('Product Type', sel('product_type', ['Intraday', 'Delivery'], 'Intraday'))}
      <div class="form-section-title">Lot Sizing — Single / Multiple Lots</div>
      ${field('Base Lot Qty (Lot 1)', inp('qty', '1', 'number', 'min="1"'))}
      ${field('Multiple Lot 2 Qty', inp('qty2', '2', 'number', 'min="1"'))}
      ${field('Multiple Lot 3 Qty', inp('qty3', '3', 'number', 'min="1"'))}
      ${field('Max Lots per Cycle', inp('max_lots', '3', 'number', 'min="1"'))}
      ${field('Lot Multiplier', inp('lot_multiplier', '1', 'number', 'min="1" step="0.5"'))}
      <div class="form-section-title">Exit Rule &amp; Risk Management — Target-1 / 2 / 3, Step-Up</div>
      ${field('Measurement Type', sel('ts_type', ['Point', 'Percentage'], 'Point'))}
      ${field('Target-1', inp('target', '20'))}
      ${field('Target-2', inp('target2', '35'))}
      ${field('Target-3', inp('target3', '50'))}
      ${field('StopLoss / Re-entry', inp('sl', '10'))}
      ${field('StopLoss 2', inp('sl2', '15'))}
      ${field('Trailing SL (points)', inp('trail_sl', '5'))}
      ${field('Target Type', sel('target_selection', ['Fixed Target', 'Entry Wise Target', 'Average Target', 'Entry Wise SL', 'Trailing Target'], 'Fixed Target'))}
      ${field('Step-Up (points)', inp('step_up', '10'))}
      ${field('Step-Up Type', sel('step_up_type', ['None', 'Trailing', 'Fixed'], 'Trailing'))}
      ${field('Step-Up Trigger (points)', inp('step_up_trigger', '5'))}
      ${field('Step-Up After Cycles', inp('step_up_after', '1', 'number', 'min="0"'))}
      <div class="form-section-title">Cycle Limits &amp; Time Window</div>
      ${field('Cycle Limit (max cycles)', inp('cycle_limit', '10', 'number', 'min="1"'))}
      ${field('Cycle Cooldown (sec)', inp('cycle_cooldown', '30', 'number', 'min="0"'))}
      ${field('Trades Per Day', inp('trade_count', '5', 'number', 'min="1"'))}
      ${field('Max Profit (₹, 0=off)', inp('max_profit', '0'))}
      ${field('Max Loss (₹, 0=off)', inp('max_loss', '0'))}
      ${field('Entry Time', inp('entry_time', '09:15:00'))}
      ${field('Exit Time', inp('exit_time', '15:14:00'))}
      ${field('Exit Day', sel('exit_day', ['Intraday', 'Delivery'], 'Intraday'))}
      ${field('Trade Execution', sel('trade_execution', ['Mock Trade', 'Live Trade'], 'Mock Trade'))}
      ${field('Unique Name', inp('group', 'Adm_' + (groupName || 'NIFTY').toString().slice(0, 6).toUpperCase() + '_' + Math.floor(Math.random() * 90000 + 10000), 'text', 'readonly'))}
      ${sbWorkingDaysHtml()}
      ${sbEnableBox('Enable trading immediately (start engine on this script)')}`;
  } else if (type === 'Option Strategy') {
    const defaultStrategy = 'BearCallSpread';
    window.__optLegs = sbDefaultLegs(defaultStrategy);
    inner = `
      <div class="form-section-title">Strategy Selection</div>
      ${field('Option Template (Strategy)', sel('strategy', OPTION_STRATEGIES, defaultStrategy, 'onchange="sbOptionTemplateChanged()"'), 'span2')}
      <div class="span2 small muted" id="sb-opt-template-hint"><b>${esc(defaultStrategy)}</b> template loaded — ${window.__optLegs.length} legs pre-configured below.</div>
      ${field('Risk Handle (ETPattern)', sel('etpattern', ['Leg vice', 'Future', 'Premium Addition'], 'Future'))}
      ${field('Category (stretegytag)', sel('category', ['Bearish', 'Bullish', 'Neutral', 'Volatile'], 'Bearish'))}
      ${field('Exchange', sel('exchange', ['NFO', 'BFO', 'MCX'], 'NFO'))}
      ${field('Symbol', inp('symbol', 'NIFTY'))}
      ${field('Instrument', sel('instrument', ['FUTIDX', 'FUTSTK', 'OPTIDX', 'OPTSTK'], 'FUTIDX'))}
      ${field('Fund Required', inp('fund', '5000'))}
      <div class="form-section-title">Option Leg Builder <span id="sb-legs-count" class="small muted" style="text-transform:none;letter-spacing:0"></span></div>
      <div class="span2 sb-legs-wrap">
        <table class="tbl sb-legs-tbl"><thead><tr><th>#</th><th>Action</th><th>Type</th><th>Strike Rule</th><th>Lots</th><th>Expiry</th><th>Shift (pts)</th><th></th></tr></thead>
        <tbody id="sb-legs-body"></tbody></table>
        <div class="flex gap-8 items-center" style="margin-top:8px"><button type="button" class="btn btn-outline btn-xs" onclick="sbAddOptLeg()">+ Add Leg</button><span class="small muted">Strike rules: ATM · ATM+D (OTM call) · ATM-D (OTM put) · ATM+DEEP · ATM-DEEP (far wings) · STRADDLE · PREMIUM</span></div>
      </div>
      <div class="form-section-title">Strike Selection &amp; Expiry</div>
      ${field('Strike Type', sel('strike_type', ['Depth_of_Strike', 'Straddle_Width', 'Premium_Range', 'Per_ATM'], 'Depth_of_Strike'))}
      ${field('Depth of Strike', inp('depth', '1'))}
      ${field('Deep Strike', inp('deep', '0'))}
      ${field('Lower Range', inp('lower_range', '0'))}
      ${field('Higher Range', inp('higher_range', '0'))}
      ${field('Shifting Point', inp('shifting_point', '30'))}
      ${field('Expiry Type', sel('expiry_type', ['Weekly', 'Monthly', 'Next_Weekly'], 'Weekly'))}
      ${field('Expiry Date', inp('expiry', '2026-12-24', 'date'))}
      ${field('Lot Size', inp('lot', '65', 'number', 'min="1"'))}
      ${field('Product Type', sel('product_type', ['Intraday', 'Delivery'], 'Intraday'))}
      <div class="form-section-title">Ladder / Ratio Settings</div>
      ${field('Ladder Legs', sel('ladder_legs', ['3', '4'], '3'))}
      ${field('Ladder / Ratio (e.g. 1:2:1)', inp('ladder_ratio', '1:2:1'))}
      ${field('Ladder Width (points)', inp('ladder_width', '100'))}
      ${field('Ladder Shift (points)', inp('ladder_shift', '0'))}
      ${field('Ratio Multiplier', inp('ratio_multiplier', '2', 'number', 'min="1" step="1"'))}
      <div class="form-section-title">Four-Leg Settings (Iron Condor / Butterfly / Four-Leg)</div>
      ${field('Four-Leg Mode', sel('four_leg_mode', ['Iron Condor', 'Iron Butterfly', 'Custom 4-Leg'], 'Iron Condor'))}
      ${field('Wing Width (points)', inp('wing_width', '100'))}
      ${field('Inner Width (points)', inp('inner_width', '100'))}
      ${field('Leg 2 Offset', inp('leg2_offset', '-1', 'number', 'step="1"'))}
      ${field('Leg 3 Offset', inp('leg3_offset', '1', 'number', 'step="1"'))}
      ${field('Leg 4 Offset', inp('leg4_offset', '2', 'number', 'step="1"'))}
      <div class="form-section-title">Shifting Strategy Settings (Short / Long Shifting)</div>
      ${field('Shift Direction', sel('shift_direction', ['Both', 'Up', 'Down'], 'Both'))}
      ${field('Shift Trigger (points)', inp('shift_trigger', '20'))}
      ${field('Shift Points', inp('shift_points', '50'))}
      ${field('Shift Lots', inp('shift_lots', '1', 'number', 'min="1"'))}
      ${field('Max Shifts', inp('max_shifts', '3', 'number', 'min="0"'))}
      ${field('Re-entry After Shift', sel('reentry', ['No', 'Once', 'Yes'], 'Once'))}
      <div class="form-section-title">Exit Rule &amp; Risk Management</div>
      ${field('Measurement Type', sel('ts_type', ['Point', 'Percentage'], 'Point'))}
      ${field('Target', inp('target', '20'))}
      ${field('StopLoss', inp('sl', '20'))}
      ${field('Lot / Quantity', inp('qty', '1'))}
      ${field('Trades Per Day', inp('trade_count', '1'))}
      ${field('Max Profit (₹, 0=off)', inp('max_profit', '0'))}
      ${field('Max Loss (₹, 0=off)', inp('max_loss', '0'))}
      ${field('Exit Rule', sel('exit_rule', ['Normal', 'Cost to Cost', 'Target SL', 'Trailing'], 'Normal'))}
      <div class="form-section-title">Time Duration &amp; Other Parameters</div>
      ${field('Entry Time', inp('entry_time', '09:15:00'))}
      ${field('Exit Time', inp('exit_time', '15:25:00'))}
      ${field('Exit Day', sel('exit_day', ['Intraday', 'Delivery'], 'Intraday'))}
      ${field('Trade Execution', sel('trade_execution', ['Mock Trade', 'Live Trade'], 'Mock Trade'))}
      ${field('Unique Name', inp('group', groupName || 'brahmashtra', 'text', 'readonly'))}
      ${sbWorkingDaysHtml()}
      ${sbEnableBox('Enable trading immediately (start engine on this script)')}`;
  } else if (type === 'Indicator') {
    const pv = SB_INDICATOR_PRESETS['MomentumPicker'];
    inner = `
      <div class="form-section-title">Indicator / Golden Strategy Selection</div>
      ${field('Strategy / Template', sel('strategy', SB_GOLDEN_STRATEGIES, 'MomentumPicker', 'onchange="sbApplyIndicatorPreset(this.value)"'))}
      ${field('Timeframe (min)', sel('timeframe', ['1', '3', '5', '15', '30', '60'], pv.timeframe))}
      ${field('Exchange', sel('exchange', ['NFO', 'NSE', 'BSE', 'BFO', 'MCX'], 'NFO'))}
      ${field('Instrument', sel('instrument', ['FUTIDX', 'FUTSTK', 'OPTIDX', 'OPTSTK', 'INDEX'], 'FUTIDX'))}
      ${field('Symbol', inp('symbol', 'NIFTY'))}
      ${field('Option Type', sel('option_type', [['', '— Future / Cash'], ['CE', 'CE'], ['PE', 'PE']], ''))}
      <div class="span2 small muted" id="sb-ind-hint"><b>MomentumPicker template:</b> ${esc(pv.desc)}</div>
      <div class="form-section-title">Indicator Parameters</div>
      ${field('Fast EMA', inp('fast_ema', pv.fast_ema, 'number'))}
      ${field('Slow EMA', inp('slow_ema', pv.slow_ema, 'number'))}
      ${field('MACD Fast', inp('macd_fast', pv.macd_fast, 'number'))}
      ${field('MACD Slow', inp('macd_slow', pv.macd_slow, 'number'))}
      ${field('MACD Signal', inp('macd_signal', pv.macd_signal, 'number'))}
      ${field('RSI Period', inp('rsi_period', pv.rsi_period, 'number'))}
      ${field('Momentum Period', inp('momentum_period', pv.momentum_period, 'number'))}
      ${field('DMI / ADX Period', inp('adx_period', pv.adx_period, 'number'))}
      ${field('ADX Threshold', inp('adx_threshold', pv.adx_threshold, 'number'))}
      ${field('SuperTrend Period', inp('supertrend_period', pv.supertrend_period, 'number'))}
      ${field('SuperTrend Multiplier', inp('supertrend_multiplier', pv.supertrend_multiplier, 'number', 'step="0.1"'))}
      <div class="form-section-title">Entry &amp; Exit Rules</div>
      ${field('Transaction Type', sel('trade_type', ['BUY', 'SELL'], 'BUY'))}
      ${field('Strike Type', sel('strike_type', ['Depth_of_Strike', 'Per_ATM', 'Premium_Range'], 'Depth_of_Strike'))}
      ${field('Depth', inp('depth', '1', 'number'))}
      ${field('Deep', inp('deep', '0', 'number'))}
      ${field('Measurement Type', sel('ts_type', ['Point', 'Percentage'], 'Point'))}
      ${field('Target', inp('target', pv.target))}
      ${field('Target 2', inp('target1', pv.target1))}
      ${field('Target 3', inp('target2', pv.target2))}
      ${field('StopLoss', inp('sl', pv.sl))}
      ${field('StopLoss 2', inp('sl1', pv.sl1))}
      ${field('StopLoss 3', inp('sl2', pv.sl2))}
      ${field('Qty / Lot 1', inp('qty', pv.qty))}
      ${field('Lot 2', inp('qty1', '1'))}
      ${field('Lot 3', inp('qty2', '1'))}
      ${field('Trades Per Day', inp('trade_count', pv.trade_count))}
      ${field('Max Profit (₹, 0=off)', inp('max_profit', '0'))}
      ${field('Max Loss (₹, 0=off)', inp('max_loss', '0'))}
      ${field('Exit Rule', sel('exit_rule', ['Normal', 'Trailing SL', 'Cost to Cost'], 'Normal'))}
      <div class="form-section-title">Time Duration &amp; Other Parameters</div>
      ${field('Entry Time', inp('entry_time', '09:20:00'))}
      ${field('Exit Time', inp('exit_time', '15:15:00'))}
      ${field('Exit Day', sel('exit_day', ['Intraday', 'Delivery'], 'Intraday'))}
      ${field('Trade Execution', sel('trade_execution', ['Mock Trade', 'Live Trade'], 'Mock Trade'))}
      ${field('Order Type', sel('order_type', ['Market', 'Pending'], 'Market'))}
      ${field('Unique Name', inp('group', groupName || 'Momentum Quant', 'text', 'readonly'))}
      ${sbWorkingDaysHtml()}
      ${sbEnableBox('Enable trading immediately (start engine on this script)')}`;
  } else if (type === 'ChartingPlatform') {
    inner = `
      <div class="form-section-title">ChartingPlatform Strategy Selection</div>
      ${field('Strategy', sel('strategy', [['ChartingPlatform', 'ChartingPlatform'], ['ChartingPattern', 'ChartingPattern'], ['Cash', 'Cash (Equity)']], 'ChartingPlatform'))}
      ${field('Timeframe (min)', sel('timeframe', ['1', '3', '5', '15', '30', '60'], '5'))}
      ${field('Exchange', sel('exchange', ['NSE', 'NFO', 'BFO', 'MCX'], 'NSE'))}
      ${field('Segment', sel('segment', ['NSE_Option', 'BSE_Option', 'MCX_Option', 'NSE_Future', 'BSE_Future', 'MCX_Future', 'Cash'], 'NSE_Option'))}
      ${field('Instrument', sel('instrument', ['OPTIDX', 'FUTIDX', 'OPTSTK', 'FUTSTK', 'INDEX', 'EQ'], 'OPTIDX'))}
      ${field('Option Type', sel('option_type', [['', '—'], ['CE', 'CE'], ['PE', 'PE']], 'CE'))}
      <div class="form-section-title">Signals Configuration — Strategy Tag · MT4 / Option Chain · Index · Trade Mode</div>
      ${field('Index *', sel('index', SIG_INDEX_LIST.map((x) => [x, x]), 'NIFTY', 'onchange="sbChartIndexSync()"'))}
      ${field('Symbol *', inp('symbol', 'NIFTY'))}
      ${field('Strategy Tag', sel('strategy_tag', ['All', ...SIG_TAG_LIST], 'All'))}
      ${field('Data Source', sel('data_source', [['Option Chain', 'Option Chain'], ['MT4', 'MT4']], 'Option Chain'))}
      ${field('Trade Mode', sel('trade_mode', [['LiveTrade', 'LiveTrade'], ['PaperTrade', 'PaperTrade (Paper / Mock)']], 'PaperTrade', 'onchange="sbChartModeSync()"'))}
      ${field('Expiry Type', sel('expiry_type', ['Weekly', 'Monthly', 'Next_Weekly'], 'Weekly'))}
      ${field('Expiry Date', inp('expiry', '2026-12-24', 'date'))}
      <div class="form-section-title">Strike, Exit &amp; Risk Management</div>
      ${field('Strike Type', sel('strike_type', ['Depth_of_Strike', 'Per_ATM', 'Premium_Range', 'Straddle_Width'], 'Depth_of_Strike'))}
      ${field('Depth', inp('depth', '1', 'number'))}
      ${field('Deep', inp('deep', '0', 'number'))}
      ${field('Measurement Type', sel('ts_type', ['Point', 'Percentage'], 'Point'))}
      ${field('Target', inp('target', '20'))}
      ${field('StopLoss', inp('sl', '10'))}
      ${field('Qty / Lots', inp('qty', '1', 'number', 'min="1"'))}
      ${field('Lot Multiplier', inp('lot_multiplier', '1', 'number', 'min="1" step="0.5"'))}
      ${field('Trades Per Day', inp('trade_count', '5', 'number', 'min="1"'))}
      ${field('Max Profit (₹, 0=off)', inp('max_profit', '0'))}
      ${field('Max Loss (₹, 0=off)', inp('max_loss', '0'))}
      ${field('Exit Rule', sel('exit_rule', ['Normal', 'Trailing SL', 'Target SL'], 'Normal'))}
      ${field('Product Type', sel('product_type', ['Intraday', 'Delivery'], 'Intraday'))}
      <div class="form-section-title">Time Duration &amp; Other Parameters</div>
      ${field('Entry Time', inp('entry_time', '09:20:00'))}
      ${field('Exit Time', inp('exit_time', '15:15:00'))}
      ${field('Exit Day', sel('exit_day', ['Intraday', 'Delivery'], 'Intraday'))}
      ${field('Trade Execution', sel('trade_execution', ['Mock Trade', 'Live Trade'], 'Mock Trade'))}
      ${field('Order Type', sel('order_type', ['Market', 'Pending'], 'Market'))}
      ${field('Unique Name', inp('group', 'Adm_' + (groupName || 'CHART').toString().slice(0, 6).toUpperCase() + '_' + Math.floor(Math.random() * 90000 + 10000), 'text', 'readonly'))}
      ${sbWorkingDaysHtml()}
      ${sbEnableBox('Enable trading immediately (start engine on this script)')}`;
  } else {
    inner = `
      <div class="form-section-title">Strategy Selection</div>
      ${field('Pattern Type (Strategy)', sel('pattern_type', [['CandlestickPattern', 'Candlestick Pattern'], ['ChartingPattern', 'Charting Pattern']], 'CandlestickPattern'))}
      ${field('Exchange', sel('exchange', ['NFO', 'NSE', 'BSE', 'BFO', 'MCX'], 'NFO'))}
      ${field('Instrument', sel('instrument', ['FUTIDX', 'FUTSTK', 'OPTIDX', 'OPTSTK'], 'FUTIDX'))}
      ${field('Symbol', inp('symbol', 'NIFTY'))}
      <div class="form-section-title">Pattern Settings</div>
      ${field('Time Frame', sel('timeframe', ['1', '3', '5', '15', '30'], '5'))}
      ${field('Market-wise', sel('marketwise', [['All', 'All'], ['Bullish', 'Bullish'], ['Bearish', 'Bearish'], ['Continuation', 'Continuation']], 'All'))}
      ${field('Pattern Name', sel('pattern', CANDLE_PATTERNS, 'Bullish Engulfing'))}
      ${field('Transaction Type', sel('trade_type', ['BUY', 'SELL'], 'BUY'))}
      ${field('Sell Entry (2nd pattern)', sel('show_second', [['No', 'Disabled'], ['Yes', 'Enabled']], 'No'))}
      ${field('Transaction Type 2', sel('trade_type2', ['SELL', 'BUY'], 'SELL'))}
      <div class="form-section-title">Exit Rule &amp; Risk Management</div>
      ${field('Measurement Type', sel('ts_type', ['Point', 'Percantage'], 'Point'))}
      ${field('Target', inp('target', '25'))}
      ${field('StopLoss', inp('sl', '15'))}
      ${field('Quantity / Lot', inp('qty', '1'))}
      ${field('Trades Per Day', inp('trade_count', '3'))}
      ${field('Reversal Exit', sel('reversal_exit', [['Yes', 'Yes'], ['No', 'No']], 'Yes'))}
      <div class="form-section-title">Time Duration &amp; Other Parameters</div>
      ${field('Entry Time', inp('entry_time', '09:20:00'))}
      ${field('Exit Time', inp('exit_time', '15:15:00'))}
      ${field('Exit Day', sel('exit_day', ['Intraday', 'Delivery'], 'Intraday'))}
      ${field('Trade Execution', sel('trade_execution', ['Mock Trade', 'Live Trade'], 'Mock Trade'))}
      ${field('Group', inp('group', groupName || breakName(), 'text', 'readonly'))}
      ${sbWorkingDaysHtml()}
      ${sbEnableBox('Enable trading immediately (start engine on this script)')}`;
  }
  window.__scriptDraft = { type, groupName };
  openModal({
    size: 'modal-lg', title: `📌 Add Script — ${esc(type)} <span class="badge badge-teal">${esc(groupName)}</span>`,
    body: `<form id="script-form" class="form-grid" onsubmit="return false">${inner}</form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button>
             <button class="btn btn-teal btn-sm" onclick="saveScript()">Add Script</button>`,
  });
  if (type === 'Option Strategy') setTimeout(sbRenderLegs, 0);
}

async function saveScript() {
  const draft = window.__scriptDraft; if (!draft) return;
  const f = readForm('#script-form');
  const { type, groupName } = draft;
  let mainStrategy = type, strategy = '';
  if (type === 'Scalping') { mainStrategy = 'Scalping'; strategy = f.strategy; }
  else if (type === 'Option Strategy') { mainStrategy = 'Option Strategy'; strategy = f.strategy; }
  else if (type === 'Indicator') { mainStrategy = 'Golden Strategy'; strategy = f.strategy; }
  else if (type === 'ChartingPlatform') { mainStrategy = 'ChartingPlatform'; strategy = f.strategy || 'ChartingPlatform'; }
  else { mainStrategy = 'Pattern'; strategy = f.pattern_type; }
  const working_days = sbCollectWorkingDays();
  const config = { ...f, strategy, group: groupName, working_days };
  config.trade_enabled = f.trade_enabled === 'on';
  if (config.trade_enabled) config.trading = true; else delete config.trading;
  if (type === 'Option Strategy') {
    config.legs = (window.__optLegs || []).map((l) => ({ ...l }));
    config.legs_count = config.legs.length;
  }
  if (type === 'ChartingPlatform') {
    config.strategy_tags = [f.strategy_tag || 'All'];
    config.index = f.index || f.symbol || 'NIFTY';
    config.trade_mode = f.trade_mode || 'PaperTrade';
    config.data_source = f.data_source || 'Option Chain';
    config.lot_multiplier = Number(f.lot_multiplier || 1);
  }
  if (type === 'Scalping' || type === 'Indicator') {
    config.target = f.target; config.sl = f.sl;
  }
  const symbol = f.symbol || f.index || 'NIFTY';
  const d = await api('/AdminAddscript', 'POST', {
    main_strategy: mainStrategy, strategy, symbol, exchange: f.exchange || 'NFO', group_name: groupName, config,
  });
  if (d && d.Status) {
    toast(d.message || 'Script Added!', 'success');
    closeModal();
    await pageStrategyBot();
  } else toast((d && d.message) || 'Failed to add script', 'error');
}

/* Enhanced Strategy Details modal (shows legs, working days, tags, all params) */
async function sbView(id) {
  const g = PAGE.sb.groups.find((x) => x.id === id); if (!g) return;
  const d = await api('/groupstrategies', 'POST', { Group: g.group_name, Strategy: g.strategy_type });
  const scripts = (d && d.Data) || [];
  if (g.strategy_type === 'Option Strategy') {
    for (const s of scripts) {
      const name = s.STG || s.strategy || s.Strategy;
      if (name && !PAGE.sb.playbooks[name]) {
        const pb = await api('/Option_Detail', 'POST', { StrategyName: name });
        if (pb && pb.data && pb.data[0]) PAGE.sb.playbooks[name] = pb.data[0];
      }
    }
  }
  let body = `<div class="flex items-center gap-8 mb-12 wrap"><span class="badge badge-teal" style="font-size:12.5px;padding:5px 14px">${esc(g.group_name)}</span>
      <span class="badge badge-gray">${esc(g.strategy_type)}</span><span class="badge badge-gray">₹${esc(Number(g.fund_requirement || 0).toLocaleString('en-IN'))} fund</span><span class="badge badge-gray">Risk ${esc(g.risk || 0)}%</span></div>`;
  body += `<div class="small muted mb-12">${esc(g.message || '')}</div>`;
  if (!scripts.length) body += `<div class="empty"><div class="ico">📄</div><div class="t">No scripts in this bot yet</div><div class="s">Use "+ Add Script" to attach a ${esc(g.strategy_type)} script.</div></div>`;
  for (const s of scripts) {
    const cfg = s.config || {};
    const skip = ['legs'];
    body += `<div class="detail-script"><h4><span>${esc(s.STG || s.strategy || s.Strategy || 'Script')}</span>
      <span class="badge ${s.Trading ? 'badge-green' : 'badge-gray'}">${s.Trading ? 'Running' : 'Paused'} · ${esc(s.TaskStatus || 'AddScript')}</span></h4>
      <div class="kv-grid">${Object.entries(cfg).filter(([k, v]) => !skip.includes(k) && v !== null && v !== undefined && String(v) !== '' && typeof v !== 'object')
        .map(([k, v]) => `<div class="kv"><div class="k">${esc(k.replace(/_/g, ' '))}</div><div class="v">${esc(String(v))}</div></div>`).join('')}
        ${Array.isArray(cfg.working_days) ? `<div class="kv"><div class="k">working days</div><div class="v">${esc(cfg.working_days.join(', '))}</div></div>` : ''}
        ${Array.isArray(cfg.strategy_tags) ? `<div class="kv"><div class="k">strategy tags</div><div class="v">${esc(cfg.strategy_tags.join(', '))}</div></div>` : ''}
      </div>
      ${Array.isArray(cfg.legs) && cfg.legs.length ? `<div class="sb-legs-view"><div class="small" style="font-weight:800;margin:8px 0 4px;color:var(--teal-d)">OPTION LEGS (${cfg.legs.length})</div><table class="tbl"><thead><tr><th>#</th><th>ACTION</th><th>TYPE</th><th>STRIKE RULE</th><th>LOTS</th><th>EXPIRY</th><th>SHIFT</th></tr></thead><tbody>${cfg.legs.map((l, i) => `<tr><td>${i + 1}</td><td><span class="badge ${l.action === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(l.action)}</span></td><td>${esc(l.opt)}</td><td>${esc(l.rule)}</td><td>${esc(l.lots)}</td><td>${esc(l.expiry || 'Weekly')}</td><td>${esc(l.shift || 0)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
    if (g.strategy_type === 'Option Strategy') {
      const pb = PAGE.sb.playbooks[s.STG || s.strategy];
      if (pb) {
        body += `<div class="playbook"><div class="pb-title">Option Playbook — ${esc(s.STG || s.strategy)}</div>
          ${[['Market Outlook', 'View (Market Outlook)'], ['Strategy', 'Strategy'], ['Risk (Max Loss)', 'Risk (Max Loss)'], ['Reward (Max Profit)', 'Reward (Max Profit)'], ['Breakeven', 'Breakeven Point'], ['Max Profit When?', 'Max Profit When?'], ['Max Loss When?', 'Max Loss When?']]
            .map(([lab, key]) => `<div class="pb-row"><b>${lab}</b><span>${esc(pb[key] || '-')}</span></div>`).join('')}</div>`;
      }
    }
    body += `</div>`;
  }
  const adminBtns = state.user.role === 'admin'
    ? `<button class="btn btn-teal btn-sm" onclick="sbAddScriptTo(${g.id})">+ Add Script</button>
       <button class="btn btn-amber btn-sm" style="background:#fff7ed;color:#b45309;border:1px solid #fed7aa" onclick="closeModal(); sbSquareOff(${g.id})">Square off</button>`
    : '';
  openModal({
    size: 'modal-lg',
    title: `Strategy Details <span class="badge badge-blue" style="font-size:11px;padding:4px 12px;border-radius:999px">${esc(g.group_name)}</span>`,
    body,
    footer: `${adminBtns}<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button>`,
  });
}


/* ==========================================================================
   ACCOUNT PAGES: My Profile · Edit Profile · Change Password · Forgot Password
   Service Report · User Script Logs · Transaction Requests · Copy Trading
   Master Account · My Funds
   ========================================================================== */
function acctStatusBadge(s) {
  return `<span class="badge ${String(s).toLowerCase() === 'active' ? 'badge-green' : 'badge-red'}">${esc(String(s).charAt(0).toUpperCase() + String(s).slice(1))}</span>`;
}
function acctSessionInfo() {
  try { return JSON.parse(localStorage.getItem('ap_last_login') || 'null') || {}; } catch (e) { return {}; }
}
function acctRememberLogin(d) {
  if (d && d.session_expires_at) { try { localStorage.setItem('ap_last_login', JSON.stringify({ expires_at: d.session_expires_at, at: new Date().toISOString() })); } catch (e) { /* ignore */ } }
}

/* ---------------- Forgot Password (modal + public page + logged-in page) ---------------- */
function fpResetState(identifier) {
  PAGE.fp = { identifier: identifier || '', step: 1, delivery: '', message: '', username: '' };
  return PAGE.fp;
}
function fpCardsHtml() {
  const s = PAGE.fp || fpResetState();
  const step2 = s.step >= 2;
  return `
    <div class="ai-banner ok" style="margin-bottom:12px">${step2 ? esc(s.message || 'If an account matches, a reset code has been sent. Enter the code and your new password below.') : 'Enter your account username or registered email. If an account matches, a one-time verification code (valid 15 minutes) will be sent to the registered email address.'}</div>
    <form id="fp-form" onsubmit="return false" class="form-grid" style="grid-template-columns:1fr;gap:10px">
      <div class="field"><label>Username or Email *</label><input id="fp-identifier" type="text" value="${escAttr(s.identifier || '')}" placeholder="Enter your username or email" ${step2 ? 'readonly' : ''}></div>
      ${step2 ? `
        <div class="field"><label>Verification Code *</label><input id="fp-code" type="text" inputmode="numeric" maxlength="6" value="" placeholder="6-digit code from your email" autocomplete="one-time-code"></div>
        <div class="field"><label>New Password *</label>${pwInput('fp-new', 'placeholder="Min 8 chars (letters + numbers)" autocomplete="new-password"')}</div>
        <div class="field"><label>Confirm New Password *</label>${pwInput('fp-confirm', 'placeholder="Re-enter new password" autocomplete="new-password"')}</div>` : ''}
    </form>
    <div class="flex wrap gap-8" style="margin-top:12px">
      ${step2 ? `<button class="btn btn-teal btn-sm" onclick="fpSubmitReset()">🔓 Reset Password</button><button class="btn btn-outline btn-sm" onclick="fpRequestCode()">↺ Resend Code</button>` : `<button class="btn btn-teal btn-sm" onclick="fpRequestCode()">📨 Send Reset Code</button>`}
    </div>
    <div class="small muted" style="margin-top:10px;line-height:1.6">Rate limited: 3 code requests / 15 min, 8 reset attempts / 15 min. Codes are stored hashed, single-use and expire in 15 minutes. The code is delivered by email only — it is never shown in the browser. If email is not configured on this server, ask the administrator to read the code from the server log.</div>`;
}
async function fpRequestCode() {
  const idEl = document.getElementById('fp-identifier'); const ident = ((idEl && idEl.value) || (PAGE.fp && PAGE.fp.identifier) || '').trim();
  if (!ident) { toast('Enter your username or email', 'warn'); return; }
  const btns = Array.from(document.querySelectorAll('button')).filter((b) => /Send Reset Code|Resend Code/.test(b.innerText));
  btns.forEach((b) => { b.disabled = true; });
  const d = await api('/forgot-password', 'POST', { identifier: ident });
  btns.forEach((b) => { b.disabled = false; });
  if (!d) return;
  if (d.Status) {
    PAGE.fp = { identifier: ident, step: 2, delivery: d.delivery, message: d.message || '', username: ident };
    toast(d.delivery === 'email' ? 'Reset code sent — check your email' : 'If the account exists, a reset code was issued (email delivery not configured on this server)', 'success');
    fpRepaint();
  } else toast(d.message || 'Could not send reset code', 'error');
}
async function fpSubmitReset() {
  const s = PAGE.fp || fpResetState();
  const code = ((document.getElementById('fp-code') || {}).value || '').trim();
  const np = ((document.getElementById('fp-new') || {}).value || '');
  const cf = ((document.getElementById('fp-confirm') || {}).value || '');
  if (!code || !np) { toast('Enter the verification code and new password', 'warn'); return; }
  if (np.length < 8 || !/[A-Za-z]/.test(np) || !/[0-9]/.test(np)) { toast('New password must be at least 8 characters with both letters and numbers', 'warn'); return; }
  if (np !== cf) { toast('Passwords do not match', 'warn'); return; }
  const d = await api('/reset-password', 'POST', { identifier: s.identifier || s.username, code, new_password: np, confirm_password: cf });
  if (d && d.Status) {
    toast(d.message || 'Password reset successfully', 'success');
    if (document.querySelector('.modal-overlay')) closeModal();
    PAGE.fp = null;
    wsClose(); clearTicker();
    state.token = ''; state.user = null; localStorage.removeItem('ap_token'); localStorage.removeItem('ap_user');
    if (typeof PAGE_tradeReset === 'function') PAGE_tradeReset();
    location.hash = '#/login';
    renderLogin();
    const err = document.getElementById('login-error'); if (err) { err.textContent = 'Password reset successfully — sign in with your new password.'; err.classList.remove('hidden'); }
  } else toast((d && d.message) || 'Reset failed', 'error');
}
function fpRepaint() {
  if (document.querySelector('.modal-overlay') && document.getElementById('fp-modal-body')) {
    const el = document.getElementById('fp-modal-body'); if (el) el.innerHTML = fpCardsHtml();
    return;
  }
  if (state.token && location.hash === '#/forgot-password') { pageForgotPassword(); return; }
  renderForgotPasswordPage();
}
function openForgotPassword(prefill) {
  fpResetState(prefill || '');
  openModal({ size: 'modal-sm', title: '🔑 Forgot Password', body: `<div id="fp-modal-body">${fpCardsHtml()}</div>`, footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button>` });
}
function renderForgotPasswordPage() {
  if (!PAGE.fp) fpResetState('');
  const brand = currentBranding();
  document.getElementById('app').innerHTML = `
    <div class="login-page" style="align-items:center;justify-content:center;min-height:100vh">
      <div class="login-card" style="max-width:520px">
        <div class="brand-row" style="margin-bottom:14px"><div class="brand-logo" data-brand-logo>${brandLogoHtml(brand)}</div>
          <div><div class="brand-name" data-brand-name>${esc(brand.company_name)}</div><div class="brand-sub">Account Recovery</div></div></div>
        <h2 style="margin:6px 0 2px">Forgot Password</h2>
        <div class="sub" style="margin-bottom:12px">Reset your account password with a one-time verification code</div>
        ${fpCardsHtml()}
        <div class="login-switch" style="margin-top:14px"><a href="#/login" onclick="event.preventDefault(); location.hash='#/login'; renderLogin();">← Back to Sign In</a></div>
      </div>
    </div>`;
}
function pageForgotPassword() {
  if (!PAGE.fp) fpResetState((state.user && state.user.username) || '');
  const html = `${pageHead('Forgot Password', 'Forgot Password', 'Reset your account password with a one-time verification code — sessions are signed out after a successful reset', '<a class="btn btn-outline btn-sm" href="#/user/profile">← Back to Profile</a>')}
    <div class="card" style="max-width:620px">${fpCardsHtml()}</div>`;
  renderShell('#/forgot-password', html);
}

/* ---------------- My Profile / Edit Profile / Change Password ---------------- */
async function pageProfile() {
  const d = await api('/profile'); if (!d || !d.Status) return toast((d && d.message) || 'Unable to load profile', 'error');
  const u = d.Data; const ini = (u.name || u.username || 'U').trim().charAt(0).toUpperCase();
  const last = acctSessionInfo();
  const html = `${pageHead('My Profile', 'My Profile', 'Your account profile, plan, wallet and active session details', `<a class="btn btn-teal btn-sm" href="#/user/edit-profile">✏️ Edit Profile</a><a class="btn btn-outline btn-sm" href="#/user/change-password">🔒 Change Password</a>`)}
    <div class="card mb-16">
      <div class="flex wrap gap-12 items-center justify-between">
        <div class="flex items-center gap-12"><div class="avatar" style="width:56px;height:56px;font-size:22px">${esc(ini)}</div>
          <div><div style="font-size:19px;font-weight:800">${esc(u.name || u.username)}</div><div class="small muted">@${esc(u.username)} · <span class="badge badge-teal">${esc(u.role)}</span> ${acctStatusBadge(u.status)}</div></div></div>
        <div class="flex wrap gap-8"><a class="btn btn-outline btn-sm" href="#/user/my-funds">💰 My Funds</a><a class="btn btn-outline btn-sm" href="#/user/service-report">📋 Service Report</a></div>
      </div>
    </div>
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Current Plan</div><div class="value" style="font-size:16px">${esc(u.plan_name)}</div><div class="sub">₹${fmtNum(u.plan_price, 0)} · ${u.plan_days || 0} days</div></div>
      <div class="kpi ${u.status === 'active' ? 'green' : 'red'}"><div class="label">Service End</div><div class="value" style="font-size:16px">${esc(u.service_end || '—')}</div><div class="sub">${esc(u.account_type)} account · ${esc(u.status)}</div></div>
      <div class="kpi teal"><div class="label">Wallet Balance</div><div class="value">${fmtMoney(u.wallet)}</div><div class="sub">Available funds</div></div>
      <div class="kpi amber"><div class="label">Live Trading</div><div class="value" style="font-size:16px">${u.live_trading ? 'ON' : 'OFF'}</div><div class="sub">Broker / demat connection</div></div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-title">Account Details</div>
        <table class="tbl"><tbody>
          <tr><td class="muted">Username</td><td><b>@${esc(u.username)}</b></td></tr>
          <tr><td class="muted">Full Name</td><td>${esc(u.name || '—')}</td></tr>
          <tr><td class="muted">Role</td><td style="text-transform:capitalize">${esc(u.role)}</td></tr>
          <tr><td class="muted">Email</td><td>${esc(u.email || '—')}</td></tr>
          <tr><td class="muted">Phone</td><td>${esc(u.phone || '—')}</td></tr>
          <tr><td class="muted">Account Type</td><td><span class="badge badge-gray">${esc(u.account_type)}</span></td></tr>
          <tr><td class="muted">SubAdmin</td><td>${u.subadmin_name && u.subadmin_name !== '—' ? '@' + esc(u.subadmin_name) : '—'}</td></tr>
          <tr><td class="muted">Member Since</td><td>${esc(shortDT(u.created_at))}</td></tr>
          <tr><td class="muted">Strategy Tags</td><td>${(u.tags || []).length ? u.tags.map((t) => `<span class="tag-chip">${esc(t)}</span>`).join(' ') : '—'}</td></tr>
        </tbody></table></div>
      <div class="card"><div class="card-title">Plan &amp; Session Security</div>
        <table class="tbl"><tbody>
          <tr><td class="muted">Plan</td><td><b>${esc(u.plan_name)}</b></td></tr>
          <tr><td class="muted">Plan Price</td><td>${fmtMoney(u.plan_price)}</td></tr>
          <tr><td class="muted">Service End</td><td>${esc(u.service_end || '—')} ${acctStatusBadge(u.status)}</td></tr>
          <tr><td class="muted">Password Storage</td><td><span class="badge badge-green">PBKDF2-SHA256 hashed</span></td></tr>
          <tr><td class="muted">Session Expires</td><td>${esc(u.session_expires_at || last.expires_at || '—')} <span class="small muted">(sliding 24h TTL)</span></td></tr>
          <tr><td class="muted">Session Started</td><td>${esc(shortDT(u.session_created_at || ''))}</td></tr>
          <tr><td class="muted">Session IP</td><td class="mono small">${esc(u.session_ip || '—')}</td></tr>
        </tbody></table>
        <div class="small muted" style="margin-top:10px;line-height:1.6">Security: passwords are stored as salted PBKDF2-HMAC-SHA256 hashes; sessions expire automatically; login &amp; reset endpoints are rate-limited.</div></div>
    </div>`;
  renderShell('#/user/profile', html);
}
async function pageEditProfile() {
  const d = await api('/profile'); if (!d || !d.Status) return;
  const u = d.Data;
  const html = `${pageHead('Edit Profile', 'Edit Profile', 'Update your personal contact details — username, role and plan are managed by the admin', '<a class="btn btn-outline btn-sm" href="#/user/profile">← My Profile</a>')}
    <div class="card" style="max-width:760px">
      <form id="edit-profile-form" class="form-grid" onsubmit="return false">
        ${field('Username (read-only)', inp('username_ro', u.username, 'text', 'disabled'))}
        ${field('Role (read-only)', inp('role_ro', u.role, 'text', 'disabled'))}
        ${field('Full Name *', inp('name', u.name || '', 'text', 'placeholder="Your full name"'))}
        ${field('Email', inp('email', u.email || '', 'email', 'placeholder="you@email.com"'))}
        ${field('Phone', inp('phone', u.phone || '', 'text', 'placeholder="Mobile number"'))}
        ${field('Account Type (read-only)', inp('atype_ro', u.account_type, 'text', 'disabled'))}
      </form>
      <div class="flex gap-8" style="margin-top:12px"><button class="btn btn-teal btn-sm" onclick="saveEditProfile()">💾 Save Profile</button><a class="btn btn-outline btn-sm" href="#/user/change-password">🔒 Change Password</a></div>
      <div class="small muted" style="margin-top:9px">Changes to name/email/phone take effect immediately across the panel (topbar, sidebar, invoice emails &amp; alerts).</div>
    </div>`;
  renderShell('#/user/edit-profile', html);
}
async function saveEditProfile() {
  const f = readForm('#edit-profile-form');
  const d = await api('/profile', 'PUT', { name: f.name, email: f.email, phone: f.phone });
  if (d && d.Status) {
    if (state.user && d.Data) { state.user = { ...state.user, ...d.Data }; localStorage.setItem('ap_user', JSON.stringify(state.user)); }
    toast(d.message || 'Profile updated', 'success');
    await pageProfile();
  } else toast((d && d.message) || 'Failed to update profile', 'error');
}
async function pageChangePassword() {
  const d = await api('/profile'); const u = (d && d.Data) || {};
  const forced = !!(state.user && state.user.must_change_password);
  const html = `${pageHead('Change Password', 'Change Password', forced ? 'Set a new password to unlock your panel' : 'Update your account password — stored as a salted PBKDF2 hash, other sessions are signed out', forced ? '' : '<a class="btn btn-outline btn-sm" href="#/user/profile">← My Profile</a>')}
    ${forced ? `<div class="ai-banner warn" style="margin-bottom:12px">🔒 <b>Password change required.</b> You are using a default password — set your own strong password to continue using the panel${u.username ? ' (account: <b>@' + esc(u.username) + '</b>)' : ''}.</div>` : ''}
    <div class="grid-2">
      <div class="card"><div class="card-title">🔒 Change Password</div>
        <form id="change-pw-form" class="form-grid" style="grid-template-columns:1fr;gap:10px" onsubmit="return false">
          <div class="field"><label>Current Password *</label>${pwInput('cp-current', 'placeholder="Enter current password" autocomplete="current-password"')}</div>
          <div class="field"><label>New Password *</label>${pwInput('cp-new', 'placeholder="Min 8 chars (letters + numbers)" autocomplete="new-password" oninput="cpStrength(this.value)"')}</div>
          <div class="field"><label>Confirm New Password *</label>${pwInput('cp-confirm', 'placeholder="Re-enter new password" autocomplete="new-password"')}</div>
          <div class="small muted" id="cp-strength">Use at least 8 characters with both letters and numbers — add symbols for a stronger password.</div>
        </form>
        <div class="flex gap-8" style="margin-top:12px"><button class="btn btn-teal btn-sm" onclick="submitChangePassword()">🔒 Update Password</button>${forced ? '' : `<a class="btn btn-outline btn-sm" href="javascript:void(0)" onclick="openForgotPassword('${escAttr((state.user && state.user.username) || '')}')">Forgot current password?</a>`}</div>
      </div>
      <div class="card"><div class="card-title">Security Status</div>
        <div class="stat-row mb-12">
          <div class="stat-mini"><div class="l">Password Storage</div><div class="v" style="font-size:13px"><span class="badge badge-green">PBKDF2-SHA256</span></div></div>
          <div class="stat-mini"><div class="l">Session Expiry</div><div class="v" style="font-size:13px">${esc((u && u.session_expires_at) || '24h sliding')}</div></div>
          <div class="stat-mini"><div class="l">Login Rate Limit</div><div class="v" style="font-size:13px">5 attempts / 15 min</div></div>
        </div>
        <div class="small muted" style="line-height:1.7">• Current password is verified against the stored hash before any change.<br>• Password must be at least 8 characters and include both letters and numbers.<br>• Changing your password signs out every other session/device; this session stays active.<br>• Forgot current password? Use the reset option (code delivered by email only).</div>
      </div>
    </div>`;
  renderShell('#/user/change-password', html);
}
function cpStrength(v) {
  const el = document.getElementById('cp-strength'); if (!el) return;
  v = String(v || ''); let score = 0;
  if (v.length >= 8) score++; if (v.length >= 12) score++; if (/[A-Z]/.test(v) && /[a-z]/.test(v)) score++; if (/\d/.test(v)) score++; if (/[^A-Za-z0-9]/.test(v)) score++;
  const labels = ['Too short / weak', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'];
  el.innerHTML = v ? `Password strength: <b>${labels[score]}</b>${v.length < 8 ? ' (min 8 chars)' : ''}` : 'Use at least 8 characters with both letters and numbers — add symbols for a stronger password.';
}
async function submitChangePassword() {
  const cur = ($('#cp-current') || {}).value || ''; const np = ($('#cp-new') || {}).value || ''; const cf = ($('#cp-confirm') || {}).value || '';
  if (!cur || !np) { toast('Fill current and new password', 'warn'); return; }
  if (np.length < 8 || !/[A-Za-z]/.test(np) || !/[0-9]/.test(np)) { toast('New password must be at least 8 characters with both letters and numbers', 'warn'); return; }
  if (np !== cf) { toast('New password and confirmation do not match', 'warn'); return; }
  const d = await api('/change-password', 'POST', { current_password: cur, new_password: np });
  if (d && d.Status) {
    toast(d.message || 'Password changed successfully', 'success');
    if (state.user) { state.user.must_change_password = false; localStorage.setItem('ap_user', JSON.stringify(state.user)); }
    const target = homeFor((state.user || {}).role);
    if (location.hash === target) route(); else location.hash = target;
  } else toast((d && d.message) || 'Failed to change password', 'error');
}

/* ---------------- Service Report ---------------- */
async function pageServiceReport() {
  const d = await api('/account/service-report'); if (!d || !d.Status) return toast((d && d.message) || 'Unable to load service report', 'error');
  const s = d.Data || {};
  const payRows = (d.payments || []).map((p) => `<tr><td>#${p.id}</td><td class="nowrap small">${esc(shortDT(p.created_at))}</td><td>${esc(p.plan_name || '—')}</td><td class="num">${fmtMoney(p.amount)}</td><td><span class="badge badge-gray">${esc(p.gateway || '—')}</span></td><td class="mono small">${esc(p.gateway_payment_id || p.gateway_order_id || '—')}</td><td><span class="badge ${badgeForStatus(p.status)}">${esc(p.status)}</span></td></tr>`).join('');
  const reqRows = (d.plan_requests || []).map((p) => `<tr><td>#${p.id}</td><td class="nowrap small">${esc(shortDT(p.created_at))}</td><td>${esc(p.note || '—')}</td><td><span class="badge ${badgeForStatus(p.status)}">${esc(p.status)}</span></td><td class="small muted">${esc(p.review_note || '—')}</td></tr>`).join('');
  const tl = (d.timeline || []).map((t) => `<tr><td class="nowrap small">${esc(shortDT(t.date))}</td><td><span class="badge badge-gray">${esc(t.type)}</span></td><td><b>${esc(t.title)}</b><div class="small muted">${esc(t.detail || '')}</div></td><td><span class="badge ${badgeForStatus(t.status)}">${esc(t.status || '—')}</span></td></tr>`).join('');
  const html = `${pageHead('Service Report', 'Service Report', 'Your subscription service record — plan, validity, usage, payments, requests and service timeline', `<button class="btn btn-outline btn-sm" onclick="window.print()">🖨 Print / Save PDF</button><a class="btn btn-outline btn-sm" href="#/user/subscribe">💳 Subscription</a>`)}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Current Plan</div><div class="value" style="font-size:16px">${esc(s.plan_name)}</div><div class="sub">${fmtMoney(s.plan_price)} · ${s.plan_days || 0} days</div></div>
      <div class="kpi ${s.status === 'active' ? 'green' : 'red'}"><div class="label">Service Validity</div><div class="value" style="font-size:16px">${esc(s.service_end || '—')}</div><div class="sub">${s.days_left < 0 ? 'Expired ' + Math.abs(s.days_left) + ' day(s) ago' : s.days_left + ' day(s) left'} · ${esc(s.status)}</div></div>
      <div class="kpi teal"><div class="label">Strategies</div><div class="value">${s.active_scripts || 0} / ${s.allotted_scripts || 0}</div><div class="sub">Active / allotted scripts</div></div>
      <div class="kpi amber"><div class="label">Trading Activity</div><div class="value">${Number(s.trades_count || 0).toLocaleString('en-IN')}</div><div class="sub">Trades · P&amp;L ${fmtMoney(s.trades_pnl || 0)}</div></div>
    </div>
    <div class="grid-2 mb-16">
      <div class="card"><div class="card-title">Service Details</div>
        <table class="tbl"><tbody>
          <tr><td class="muted">Client</td><td><b>${esc(s.name || '')}</b> <span class="small muted">@${esc(s.username)}</span></td></tr>
          <tr><td class="muted">Email / Phone</td><td>${esc(s.email || '—')} · ${esc(s.phone || '—')}</td></tr>
          <tr><td class="muted">Plan</td><td><b>${esc(s.plan_name)}</b> (${fmtMoney(s.plan_price)} / ${s.plan_days || 0} days)</td></tr>
          <tr><td class="muted">Plan Categories</td><td>${(s.plan_category || []).length ? s.plan_category.map((c) => `<span class="tag-chip">${esc(c)}</span>`).join(' ') : '—'}</td></tr>
          <tr><td class="muted">Account Type</td><td><span class="badge badge-gray">${esc(s.account_type)}</span></td></tr>
          <tr><td class="muted">Account Created</td><td>${esc(shortDT(s.created_at))}</td></tr>
          <tr><td class="muted">Service End</td><td>${esc(s.service_end)} ${acctStatusBadge(s.status)}</td></tr>
          <tr><td class="muted">Wallet Balance</td><td>${fmtMoney(s.wallet)}</td></tr>
          <tr><td class="muted">Live Trading</td><td>${s.live_trading ? '<span class="badge badge-green">ON</span>' : '<span class="badge badge-gray">OFF</span>'}</td></tr>
          <tr><td class="muted">Usage</td><td>${s.orders_count || 0} orders · ${s.login_count || 0} logins</td></tr>
        </tbody></table></div>
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Service Timeline</b><span class="small muted">latest ${Math.min(40, (d.timeline || []).length)} events</span></div>
        ${tl ? `<div style="overflow:auto;max-height:420px"><table class="tbl"><thead><tr><th>DATE</th><th>TYPE</th><th>EVENT</th><th>STATUS</th></tr></thead><tbody>${tl}</tbody></table></div>` : '<div class="empty"><div class="t">No timeline events yet</div></div>'}</div>
    </div>
    <div class="grid-2">
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Payments</b><span class="small muted">${(d.payments || []).length} records</span></div>
        ${payRows ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>DATE</th><th>PLAN</th><th class="num">AMOUNT</th><th>GATEWAY</th><th>REFERENCE</th><th>STATUS</th></tr></thead><tbody>${payRows}</tbody></table></div>` : '<div class="empty"><div class="ico">💳</div><div class="t">No payments yet</div></div>'}</div>
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Plan Requests</b><span class="small muted">${(d.plan_requests || []).length} records</span></div>
        ${reqRows ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>DATE</th><th>NOTE</th><th>STATUS</th><th>REVIEW</th></tr></thead><tbody>${reqRows}</tbody></table></div>` : '<div class="empty"><div class="t">No plan requests</div></div>'}</div>
    </div>`;
  renderShell('#/user/service-report', html);
}

/* ---------------- User Script Logs ---------------- */
async function pageScriptLogs() {
  const d = await api('/account/script-logs'); if (!d || !d.Status) return toast((d && d.message) || 'Unable to load script logs', 'error');
  const s = d.summary || {}; const scripts = d.scripts || []; const logs = d.Data || [];
  const scriptRows = scripts.map((x) => `<tr data-search="${esc((x.strategy + ' ' + x.main_strategy + ' ' + x.symbol + ' ' + (x.execution || '')).toLowerCase())}">
    <td>#${x.sid}</td><td><b>${esc(x.strategy)}</b><div class="small muted">${esc(x.main_strategy)} · ${esc(x.group || '')}</div></td><td>${esc(x.symbol)}<div class="small muted">${esc(x.exchange)}</div></td>
    <td><span class="badge ${x.active ? 'badge-green' : 'badge-gray'}">${x.active ? 'Active' : 'Paused'}</span></td><td><span class="badge ${x.trading ? 'badge-green' : 'badge-amber'}">${x.trading ? 'Running' : 'Paused'}</span></td>
    <td><span class="badge badge-indigo">${esc(x.execution || 'Mock Trade')}</span></td><td class="num">${x.qty != null ? esc(x.qty) : '—'}</td><td class="nowrap small muted">${esc(shortDT(x.allotted_at))}</td></tr>`).join('');
  const logRows = logs.map((l) => `<tr data-search="${esc((l.strategy + ' ' + l.symbol + ' ' + l.action + ' ' + l.detail).toLowerCase())}">
    <td class="nowrap small">${esc(shortDT(l.created_at))}</td><td><b>${esc(l.strategy || 'Script')}</b><div class="small muted">${esc(l.symbol || '')}${l.script_id ? ' · #' + l.script_id : ''}</div></td>
    <td><span class="badge ${/Resumed|Added|Allotted/.test(l.action) ? 'badge-green' : /Removed|Paused/.test(l.action) ? 'badge-amber' : 'badge-blue'}">${esc(l.action)}</span></td><td class="small">${esc(l.detail || '—')}</td></tr>`).join('');
  const html = `${pageHead('User Script Logs', 'User Script Logs', 'Audit log of every strategy script allotted to you, added, paused, resumed or removed — plus currently active scripts', '<a class="btn btn-outline btn-sm" href="#/user/dashboard">My Strategies →</a>')}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Allotted Scripts</div><div class="value">${s.scripts || 0}</div><div class="sub">Currently assigned to your account</div></div>
      <div class="kpi green"><div class="label">Active Scripts</div><div class="value">${s.active || 0}</div><div class="sub">Enabled for the engine</div></div>
      <div class="kpi teal"><div class="label">Log Entries</div><div class="value">${s.logs || 0}</div><div class="sub">Latest 300 actions</div></div>
      <div class="kpi amber"><div class="label">Paused / Removed</div><div class="value">${Number((s.actions || {}).Paused || 0) + Number((s.actions || {}).Removed || 0)}</div><div class="sub">Audit events</div></div>
    </div>
    <div class="card mb-12" style="padding:12px 14px"><div class="sb-search"><span class="ico">🔍</span><input placeholder="Search strategy, symbol, action, detail..." oninput="filterRows(this.value, '.th-log-row')"></div></div>
    <div class="grid-2">
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Current Scripts</b><span class="small muted">${scripts.length} scripts</span></div>
        ${scriptRows ? `<div style="overflow:auto;max-height:480px"><table class="tbl"><thead><tr><th>ID</th><th>STRATEGY</th><th>SYMBOL</th><th>ACTIVE</th><th>ENGINE</th><th>EXECUTION</th><th class="num">QTY</th><th>ALLOTTED</th></tr></thead><tbody class="th-log-row-wrap">${scriptRows.replace(/<tr /g, '<tr class="th-log-row" ')}</tbody></table></div>` : '<div class="empty"><div class="ico">📜</div><div class="t">No scripts allotted yet</div></div>'}</div>
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Script Logs</b><span class="small muted">${logs.length} entries</span></div>
        ${logRows ? `<div style="overflow:auto;max-height:480px"><table class="tbl"><thead><tr><th>TIME</th><th>SCRIPT</th><th>ACTION</th><th>DETAIL</th></tr></thead><tbody>${logRows.replace(/<tr /g, '<tr class="th-log-row" ')}</tbody></table></div>` : '<div class="empty"><div class="ico">🧾</div><div class="t">No script logs yet</div></div>'}</div>
    </div>`;
  renderShell('#/user/script-logs', html);
}

/* ---------------- Transaction Requests — shared helpers ---------------- */
function openTxModal(type) {
  type = type || 'Deposit';
  openModal({
    size: 'modal-sm', title: '💸 ' + esc(type) + ' Request',
    body: `<form id="tx-form" onsubmit="return false" class="form-grid" style="grid-template-columns:1fr;gap:10px">
      ${field('Request Type', sel('request_type', ['Deposit', 'Withdraw', 'Plan Upgrade', 'Other'], type))}
      ${field('Amount (₹)', inp('amount', type === 'Withdraw' ? '500' : '1000', 'number', 'min="0" step="1"'))}
      ${field('Note', inp('note', '', 'text', 'placeholder="e.g. UPI ref / reason"'))}
    </form>
    <div class="small muted" style="margin-top:8px">Deposit/Withdraw requests are reviewed by Admin/SuperAdmin. Approved deposits credit your wallet; approved withdrawals debit it (subject to available balance).</div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="submitTxRequest()">Submit Request</button>`,
  });
}
async function submitTxRequest() {
  const f = readForm('#tx-form');
  const d = await api('/account/transaction-requests', 'POST', { request_type: f.request_type, amount: f.amount, note: f.note });
  if (d && d.Status) { toast(d.message || 'Request submitted', 'success'); closeModal(); if (location.hash.includes('transaction-requests')) await pageTransactionRequests(); else await pageMyFunds(); }
  else toast((d && d.message) || 'Failed to submit request', 'error');
}

async function pageTransactionRequests() {
  const [fd, tr, pr, ph] = await Promise.all([api('/account/funds'), api('/account/transaction-requests'), api('/plan-requests'), api('/payment/history')]);
  if (!fd || !fd.Status) return toast((fd && fd.message) || 'Unable to load transactions', 'error');
  const reqs = tr.Data || []; const preqs = (pr && (pr.Data || pr.data)) || []; const pays = (ph && (ph.Data || ph.data || ph.payments)) || [];
  const s = fd.summary || {};
  const reqRows = reqs.map((r) => `<tr data-search="${esc((r.request_type + ' ' + r.status + ' ' + (r.note || '')).toLowerCase())}"><td>#${r.id}</td><td class="nowrap small">${esc(shortDT(r.created_at))}</td><td><span class="badge badge-gray">${esc(r.request_type)}</span></td><td class="num"><b>${r.amount ? fmtMoney(r.amount) : '—'}</b></td><td class="small">${esc(r.note || '—')}</td><td><span class="badge ${badgeForStatus(r.status)}">${esc(r.status)}</span><div class="small muted">${esc(r.review_note || (r.reviewed_by ? 'by ' + r.reviewed_by : ''))}</div></td></tr>`).join('');
  const planReqRows = preqs.map((r) => `<tr><td>#${r.id}</td><td class="nowrap small">${esc(shortDT(r.created_at))}</td><td>${esc(r.plan_name || r.plan || 'Plan')}</td><td class="small">${esc(r.note || '—')}</td><td><span class="badge ${badgeForStatus(r.status)}">${esc(r.status)}</span></td></tr>`).join('');
  const payRows = pays.map((p) => `<tr><td>#${p.id || '—'}</td><td class="nowrap small">${esc(shortDT(p.created_at))}</td><td>${esc(p.plan_name || p.plan || '—')}</td><td class="num">${fmtMoney(p.amount)}</td><td><span class="badge badge-gray">${esc(p.gateway || '—')}</span></td><td><span class="badge ${badgeForStatus(p.status)}">${esc(p.status)}</span></td></tr>`).join('');
  const wRows = (fd.transactions || []).slice(0, 15).map((t) => `<tr><td class="nowrap small">${esc(shortDT(t.created_at))}</td><td class="small">${esc(t.note || '')}</td><td class="num ${Number(t.amount) >= 0 ? 'pnl-pos' : 'pnl-neg'}">${Number(t.amount) >= 0 ? '+' : ''}${fmtMoney(t.amount)}</td></tr>`).join('');
  const html = `${pageHead('Transaction Requests', 'Transaction Requests', 'Deposit / withdrawal / plan-upgrade requests, plan requests, payment history and wallet ledger', `<button class="btn btn-teal btn-sm" onclick="openTxModal('Deposit')">+ New Request</button><a class="btn btn-outline btn-sm" href="#/user/my-funds">💰 My Funds</a>`)}
    <div class="kpi-grid">
      <div class="kpi teal"><div class="label">Wallet Balance</div><div class="value">${fmtMoney(fd.wallet || 0)}</div><div class="sub">Available funds</div></div>
      <div class="kpi amber"><div class="label">Pending Requests</div><div class="value">${s.pending_requests || 0}</div><div class="sub">Awaiting admin review</div></div>
      <div class="kpi green"><div class="label">Total Deposits</div><div class="value">${fmtMoney(s.total_deposits || 0)}</div><div class="sub">Wallet credits</div></div>
      <div class="kpi blue"><div class="label">Total Withdrawals</div><div class="value">${fmtMoney(s.total_withdrawals || 0)}</div><div class="sub">Wallet debits</div></div>
    </div>
    <div class="card mb-16" style="padding:0;overflow:hidden"><div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">My Transaction Requests</b><span class="flex gap-8"><button class="btn btn-teal btn-xs" onclick="openTxModal('Deposit')">+ Deposit</button><button class="btn btn-outline btn-xs" onclick="openTxModal('Withdraw')">− Withdraw</button><button class="btn btn-outline btn-xs" onclick="openTxModal('Plan Upgrade')">Plan Upgrade</button></span></div>
      ${reqRows ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>DATE</th><th>TYPE</th><th class="num">AMOUNT</th><th>NOTE</th><th>STATUS / REVIEW</th></tr></thead><tbody>${reqRows}</tbody></table></div>` : '<div class="empty"><div class="ico">💸</div><div class="t">No transaction requests yet</div><div class="s">Use + New Request to submit a deposit, withdrawal or plan-upgrade request.</div></div>'}</div>
    <div class="grid-2">
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Plan Requests</b><a class="small" href="#/user/subscribe">Subscription →</a></div>
        ${planReqRows ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>DATE</th><th>PLAN</th><th>NOTE</th><th>STATUS</th></tr></thead><tbody>${planReqRows}</tbody></table></div>` : '<div class="empty"><div class="t">No plan requests</div></div>'}</div>
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Payment History</b><span class="small muted">${pays.length} payments</span></div>
        ${payRows ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>DATE</th><th>PLAN</th><th class="num">AMOUNT</th><th>GATEWAY</th><th>STATUS</th></tr></thead><tbody>${payRows}</tbody></table></div>` : '<div class="empty"><div class="t">No payments yet</div></div>'}</div>
    </div>
    <div class="card" style="padding:0;overflow:hidden;margin-top:16px"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Recent Wallet Transactions</b><a class="small" href="#/user/my-funds">All wallet transactions →</a></div>
      ${wRows ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>DATE</th><th>NOTE</th><th class="num">AMOUNT</th></tr></thead><tbody>${wRows}</tbody></table></div>` : '<div class="empty"><div class="t">No wallet transactions</div></div>'}</div>`;
  renderShell('#/user/transaction-requests', html);
}

/* ---------------- Copy Trading ---------------- */
async function pageCopyTrading() {
  const d = await api('/account/copy-trading'); if (!d || !d.Status) return toast((d && d.message) || 'Unable to load copy trading', 'error');
  PAGE.copyData = d; const s = d.summary || {}; const masters = d.masters || []; const mine = d.my || [];
  const masterRows = masters.map((m, i) => `<tr>
    <td>${i + 1}</td><td><b>${esc(m.name)}</b> <span class="small muted">@${esc(m.username)}</span> ${m.is_master ? '<span class="badge badge-teal">MASTER</span>' : ''}${m.is_self ? ' <span class="badge badge-gray">You</span>' : ''}<div class="small muted">${esc(m.bio || '')}</div></td>
    <td class="num">${Number(m.trades || 0).toLocaleString('en-IN')}</td><td class="num ${pnlCls(m.pnl)}">${fmtMoney(m.pnl)}</td><td class="num">${Number(m.win_rate || 0).toFixed(1)}%</td>
    <td class="num">${m.followers || 0}</td><td class="num">${Number(m.fee_pct || 0)}%</td>
    <td class="nowrap">${m.is_self ? '<span class="small muted">Your account</span>' : `<button class="btn btn-teal btn-xs" onclick="openCopyModal(${i})">📡 Copy</button>`}</td></tr>`).join('');
  const myRows = mine.map((m) => `<tr><td><b>@${esc(m.master_username)}</b><div class="small muted">P&amp;L ${fmtMoney((m.master_stats || {}).pnl || 0)} · ${Number((m.master_stats || {}).win_rate || 0).toFixed(1)}% win</div></td>
    <td class="num">${fmtMoney(m.allocation)}</td><td class="num">${Number(m.multiplier || 1).toFixed(1)}x</td><td><span class="badge ${m.status === 'Active' ? 'badge-green' : 'badge-amber'}">${esc(m.status)}</span></td><td class="nowrap small muted">${esc(shortDT(m.created_at))}</td>
    <td class="nowrap">${m.status === 'Active' ? `<button class="btn btn-outline btn-xs" onclick="copyAction('pause','${escAttr(m.master_username)}')">⏸ Pause</button>` : `<button class="btn btn-teal btn-xs" onclick="copyAction('resume','${escAttr(m.master_username)}')">▶ Resume</button>`} <button class="btn btn-danger-soft btn-xs" onclick="copyAction('stop','${escAttr(m.master_username)}')">✕ Stop</button></td></tr>`).join('');
  const html = `${pageHead('Copy Trading', 'Copy Trading', 'Follow top master traders — allocate capital and a copy multiplier, pause/resume or stop anytime', `<a class="btn btn-outline btn-sm" href="#/user/master-account">🏆 Master Account</a>`)}
    <div class="kpi-grid">
      <div class="kpi blue"><div class="label">Available Traders</div><div class="value">${s.available || 0}</div><div class="sub">${s.masters || 0} enabled master account(s)</div></div>
      <div class="kpi green"><div class="label">My Active Copies</div><div class="value">${s.active || 0}</div><div class="sub">Auto-following masters</div></div>
      <div class="kpi teal"><div class="label">Allocated Capital</div><div class="value">${fmtMoney(s.allocated || 0)}</div><div class="sub">Across active copies</div></div>
      <div class="kpi amber"><div class="label">Copies Total</div><div class="value">${mine.length}</div><div class="sub">Active + paused</div></div>
    </div>
    <div class="card mb-16" style="padding:0;overflow:hidden"><div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Top Master Traders</b><span class="small muted">Ranked by realised P&amp;L · copy allocation is tracked per follower</span></div>
      ${masterRows ? `<div style="overflow:auto;max-height:440px"><table class="tbl" style="min-width:980px"><thead><tr><th>#</th><th>MASTER TRADER</th><th class="num">TRADES</th><th class="num">NET P&amp;L</th><th class="num">WIN RATE</th><th class="num">FOLLOWERS</th><th class="num">FEE</th><th>ACTION</th></tr></thead><tbody>${masterRows}</tbody></table></div>` : '<div class="empty"><div class="t">No master traders available</div></div>'}</div>
    <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">My Copy Trading</b><a class="small" href="#/user/master-account">Become a Master Trader →</a></div>
      ${myRows ? `<div style="overflow:auto"><table class="tbl" style="min-width:900px"><thead><tr><th>MASTER</th><th class="num">ALLOCATION</th><th class="num">MULTIPLIER</th><th>STATUS</th><th>STARTED</th><th>ACTIONS</th></tr></thead><tbody>${myRows}</tbody></table></div>` : '<div class="empty"><div class="ico">📡</div><div class="t">You are not copying anyone yet</div><div class="s">Pick a master trader above and click Copy to allocate capital and multiplier.</div></div>'}</div>`;
  renderShell('#/user/copy-trading', html);
}
function openCopyModal(idx) {
  const m = ((PAGE.copyData || {}).masters || [])[idx]; if (!m) return;
  openModal({
    size: 'modal-sm', title: '📡 Copy ' + esc(m.name) + ' (@' + esc(m.username) + ')',
    body: `<div class="card-soft mb-12 small">${esc(m.name)}: ${Number(m.trades || 0).toLocaleString('en-IN')} trades · P&amp;L <b class="${pnlCls(m.pnl)}">${fmtMoney(m.pnl)}</b> · win rate <b>${Number(m.win_rate || 0).toFixed(1)}%</b></div>
      <form id="copy-form" class="form-grid" style="grid-template-columns:1fr;gap:10px">
        ${field('Allocation (₹) *', inp('allocation', '10000', 'number', 'min="100" step="500"'))}
        ${field('Copy Multiplier *', sel('multiplier', [['0.5', '0.5x — Conservative'], ['1', '1x — Same as master'], ['1.5', '1.5x — Aggressive'], ['2', '2x — High risk']], '1'))}
      </form>
      <div class="small muted" style="margin-top:8px">Minimum allocation ₹100 · multiplier 0.1x–5x. You can pause, resume or stop copying at any time.</div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" onclick="saveCopySubscription('${escAttr(m.username)}')">Start Copying</button>`,
  });
}
async function saveCopySubscription(master) {
  const f = readForm('#copy-form');
  const d = await api('/account/copy-trading', 'POST', { action: 'subscribe', master_username: master, allocation: Number(f.allocation), multiplier: Number(f.multiplier) });
  if (d && d.Status) { toast(d.message || 'Copy trading saved', 'success'); closeModal(); await pageCopyTrading(); }
  else toast((d && d.message) || 'Failed to copy trader', 'error');
}
async function copyAction(action, master) {
  if (action === 'stop') {
    confirmDialog('Stop copy trading?', `Stop copying <b>@${esc(master)}</b>? Your copy subscription will be removed.`, async () => {
      const d = await api('/account/copy-trading', 'POST', { action: 'stop', master_username: master });
      if (d && d.Status) { toast(d.message || 'Stopped', 'success'); await pageCopyTrading(); } else toast((d && d.message) || 'Failed', 'error');
    }, 'Stop Copying');
    return;
  }
  const d = await api('/account/copy-trading', 'POST', { action, master_username: master });
  if (d && d.Status) { toast(d.message || 'Updated', 'success'); await pageCopyTrading(); } else toast((d && d.message) || 'Failed', 'error');
}

/* ---------------- Master Account ---------------- */
async function pageMasterAccount() {
  const d = await api('/account/master'); if (!d || !d.Status) return toast((d && d.message) || 'Unable to load master account', 'error');
  const m = d.Data || {}; const st = d.stats || {}; const s = d.summary || {}; const followers = d.followers || [];
  const fRows = followers.map((f) => `<tr><td><b>@${esc(f.follower_username)}</b><div class="small muted">${esc(f.follower_name || '')}</div></td><td class="num">${fmtMoney(f.allocation)}</td><td class="num">${Number(f.multiplier || 1).toFixed(1)}x</td><td><span class="badge ${f.status === 'Active' ? 'badge-green' : 'badge-amber'}">${esc(f.status)}</span></td><td class="nowrap small muted">${esc(shortDT(f.created_at))}</td></tr>`).join('');
  const html = `${pageHead('Master Account', 'Master Account', 'Publish your trading track record so other clients can copy you — manage visibility, follower limit and fee', `<a class="btn btn-outline btn-sm" href="#/user/copy-trading">📡 Copy Trading</a>`)}
    <div class="kpi-grid">
      <div class="kpi ${m.enabled ? 'green' : 'amber'}"><div class="label">Master Status</div><div class="value" style="font-size:16px">${m.enabled ? 'ENABLED' : 'DISABLED'}</div><div class="sub">${m.enabled ? 'Visible to copy traders' : 'Not listed as master'}</div></div>
      <div class="kpi blue"><div class="label">Followers</div><div class="value">${s.active_followers || 0} / ${m.max_followers || 100}</div><div class="sub">${s.followers || 0} total · allocation ${fmtMoney(s.aum || 0)}</div></div>
      <div class="kpi teal"><div class="label">My Track Record</div><div class="value">${Number(st.trades || 0).toLocaleString('en-IN')}</div><div class="sub">Trades · win rate ${Number(st.win_rate || 0).toFixed(1)}%</div></div>
      <div class="kpi ${(st.pnl || 0) >= 0 ? 'green' : 'red'}"><div class="label">Net P&amp;L</div><div class="value">${fmtMoney(st.pnl || 0)}</div><div class="sub">All-time realised</div></div>
    </div>
    <div class="grid-2 mb-16">
      <div class="card"><div class="card-title">Master Profile Settings</div>
        <form id="master-form" class="form-grid" onsubmit="return false">
          ${field('Master Account Visibility', sel('enabled', [['1', 'Enabled — list me as a Master Trader'], ['0', 'Disabled — hidden from Copy Trading']], String(m.enabled ? '1' : '0')), 'span2')}
          ${field('Display Name', inp('display_name', m.display_name || '', 'text', 'placeholder="Name shown to copiers"'), 'span2')}
          ${field('Bio / Strategy Description', txta('bio', m.bio || ''), 'span2')}
          ${field('Max Followers', inp('max_followers', m.max_followers || 100, 'number', 'min="1" max="100000"'))}
          ${field('Performance Fee %', inp('fee_pct', m.fee_pct || 0, 'number', 'min="0" max="50" step="0.5"'))}
        </form>
        <div class="small muted" style="margin-top:8px">Enabling makes your profile appear in the Copy Trading master list with your trades, P&amp;L and win rate. Followers choose their own allocation &amp; multiplier.</div>
        <div style="margin-top:10px"><button class="btn btn-teal btn-sm" onclick="saveMasterAccount()">💾 Save Master Settings</button></div>
      </div>
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">My Followers</b><span class="small muted">${followers.length} follower(s)</span></div>
        ${fRows ? `<div style="overflow:auto;max-height:330px"><table class="tbl"><thead><tr><th>FOLLOWER</th><th class="num">ALLOCATION</th><th class="num">MULTIPLIER</th><th>STATUS</th><th>SINCE</th></tr></thead><tbody>${fRows}</tbody></table></div>` : '<div class="empty"><div class="ico">🏆</div><div class="t">No followers yet</div><div class="s">Enable your master account so clients can discover and copy you.</div></div>'}</div>
    </div>`;
  renderShell('#/user/master-account', html);
}
async function saveMasterAccount() {
  const f = readForm('#master-form');
  const d = await api('/account/master', 'PUT', { enabled: f.enabled === '1', display_name: f.display_name, bio: f.bio, max_followers: f.max_followers, fee_pct: f.fee_pct });
  if (d && d.Status) { toast(d.message || 'Master account saved', 'success'); await pageMasterAccount(); } else toast((d && d.message) || 'Failed to save master account', 'error');
}

/* ---------------- My Funds ---------------- */
async function pageMyFunds() {
  const d = await api('/account/funds'); if (!d || !d.Status) return toast((d && d.message) || 'Unable to load funds', 'error');
  const s = d.summary || {}; const txns = d.transactions || []; const reqs = d.requests || [];
  const tRows = txns.map((t) => `<tr><td class="nowrap small">${esc(shortDT(t.created_at))}</td><td>${esc(t.note || '—')}</td><td class="num ${Number(t.amount) >= 0 ? 'pnl-pos' : 'pnl-neg'}"><b>${Number(t.amount) >= 0 ? '+' : ''}${fmtMoney(t.amount)}</b></td></tr>`).join('');
  const rRows = reqs.map((r) => `<tr><td>#${r.id}</td><td class="nowrap small">${esc(shortDT(r.created_at))}</td><td><span class="badge badge-gray">${esc(r.request_type)}</span></td><td class="num">${r.amount ? fmtMoney(r.amount) : '—'}</td><td><span class="badge ${badgeForStatus(r.status)}">${esc(r.status)}</span></td><td class="small muted">${esc(r.review_note || r.note || '')}</td></tr>`).join('');
  const html = `${pageHead('My Funds', 'My Funds', 'Wallet balance, deposits, withdrawals, trading P&L and fund requests', `<button class="btn btn-teal btn-sm" onclick="openTxModal('Deposit')">+ Add Funds</button><button class="btn btn-outline btn-sm" onclick="openTxModal('Withdraw')">− Withdraw</button><a class="btn btn-outline btn-sm" href="#/user/transaction-requests">Transaction Requests →</a>`)}
    <div class="kpi-grid">
      <div class="kpi teal"><div class="label">Wallet Balance</div><div class="value">${fmtMoney(d.wallet || 0)}</div><div class="sub">Available for withdrawals &amp; plans</div></div>
      <div class="kpi green"><div class="label">Total Deposits</div><div class="value">${fmtMoney(s.total_deposits || 0)}</div><div class="sub">Wallet credits</div></div>
      <div class="kpi blue"><div class="label">Total Withdrawals</div><div class="value">${fmtMoney(s.total_withdrawals || 0)}</div><div class="sub">Wallet debits</div></div>
      <div class="kpi ${(s.trades_pnl || 0) >= 0 ? 'green' : 'red'}"><div class="label">Trading P&amp;L</div><div class="value">${fmtMoney(s.trades_pnl || 0)}</div><div class="sub">${Number(s.trades_count || 0).toLocaleString('en-IN')} trades</div></div>
    </div>
    <div class="card mb-16"><div class="flex wrap gap-8 items-center justify-between">
      <div><b style="font-size:13px">Fund Actions</b><div class="small muted">Submit deposit, withdrawal or plan-upgrade requests for Admin/SuperAdmin approval. Pending: <b>${s.pending_requests || 0}</b></div></div>
      <div class="flex wrap gap-8"><button class="btn btn-teal btn-sm" onclick="openTxModal('Deposit')">+ Add Funds Request</button><button class="btn btn-outline btn-sm" onclick="openTxModal('Withdraw')">− Withdraw Request</button><a class="btn btn-outline btn-sm" href="#/user/subscribe">💳 Upgrade Plan</a></div>
    </div></div>
    <div class="grid-2">
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Wallet Transactions</b><span class="small muted">${Math.min(100, txns.length)} latest</span></div>
        ${tRows ? `<div style="overflow:auto;max-height:440px"><table class="tbl"><thead><tr><th>DATE</th><th>DESCRIPTION</th><th class="num">AMOUNT</th></tr></thead><tbody>${tRows}</tbody></table></div>` : '<div class="empty"><div class="ico">💰</div><div class="t">No wallet transactions yet</div></div>'}</div>
      <div class="card" style="padding:0;overflow:hidden"><div class="flex items-center justify-between" style="padding:12px 16px;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">Fund Requests</b><span class="small muted">${reqs.length} recent</span></div>
        ${rRows ? `<div style="overflow:auto;max-height:440px"><table class="tbl"><thead><tr><th>#</th><th>DATE</th><th>TYPE</th><th class="num">AMOUNT</th><th>STATUS</th><th>NOTE</th></tr></thead><tbody>${rRows}</tbody></table></div>` : '<div class="empty"><div class="t">No fund requests yet</div></div>'}</div>
    </div>`;
  renderShell('#/user/my-funds', html);
}

/* Personalised broker API Redirect URLs (Aries-style /username + callback/username) */
function brkRedirectHtml(brokerName) {
  const u = (state.user && state.user.username) || 'username';
  const origin = location.origin;
  const url1 = `${origin}/${u}`;
  const url2 = `${origin}/backend/broker/callback/${u}`;
  const needed = ['ZERODHA', 'FYERS', 'UPSTOX'].includes(String(brokerName || '').toUpperCase());
  return `<div class="brk-redirect-box" style="margin-top:12px;padding:11px 12px;border:1px solid var(--line);border-radius:10px;background:var(--card-soft,var(--card))">
    <div class="small" style="font-weight:800;margin-bottom:6px">?? Your Redirect URL for broker API application ${needed ? '<span class="badge badge-amber">Required for ' + esc(String(brokerName).toUpperCase()) + '</span>' : '<span class="badge badge-gray">Only needed for Zerodha / Fyers / Upstox</span>'}</div>
    <div class="small muted" style="margin-bottom:6px">Paste this exact URL in the broker developer portal?s ?Redirect URL? field for <b>@${esc(u)}</b>:</div>
    <div class="flex wrap gap-8 items-center" style="margin-bottom:6px"><code class="mono" style="flex:1;min-width:180px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--bg);word-break:break-all">${esc(url1)}</code><button type="button" class="btn btn-outline btn-xs" onclick="copyBrkUrl('${escAttr(url1)}')">Copy</button></div>
    <div class="flex wrap gap-8 items-center"><code class="mono" style="flex:1;min-width:180px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--bg);word-break:break-all">${esc(url2)}</code><button type="button" class="btn btn-outline btn-xs" onclick="copyBrkUrl('${escAttr(url2)}')">Copy</button></div>
    <div class="small muted" style="margin-top:6px">Both URLs identify <b>@${esc(u)}</b> automatically when the broker redirects back (e.g. <code>/${esc(u)}?request_token=?</code>). On a live site, open the panel via your real domain (HTTPS) before copying ? the URL is generated from the current address bar.</div>
  </div>`;
}
function copyBrkUrl(txt) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt).then(() => toast('Redirect URL copied', 'success')).catch(() => fallbackCopy(txt)); }
    else fallbackCopy(txt);
  } catch (e) { fallbackCopy(txt); }
}
function fallbackCopy(txt) {
  try { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Redirect URL copied', 'success'); } catch (e) { toast(txt, 'info'); }
}

/* ==========================================================================
   Aries-style personal broker API Redirect URL — visible ONLY to Admin / SubAdmin
   ========================================================================== */
function clientBrokerRedirectUrls(username) {
  const origin = location.origin;
  const u = encodeURIComponent(username || '').replace(/%40/g, '');
  return { primary: `${origin}/${u}`, callback: `${origin}/backend/broker/callback/${u}` };
}
function brkUrlRowsHtml(primary, callback) {
  return `<div class="brk-url-row"><div class="small muted" style="font-weight:700">PERSONAL REDIRECT URL (Aries style — paste in broker API app)</div>
      <div class="flex gap-8 items-center" style="margin-top:4px"><code class="mono brk-url-code" id="brk-primary-url">${esc(primary)}</code><button type="button" class="btn btn-teal btn-xs copy-ic-btn" title="Copy &amp; paste this URL in broker portal" onclick="copyBrkUrl('${escAttr(primary)}')">📋 Copy</button></div></div>
    <div class="brk-url-row"><div class="small muted" style="font-weight:700">ALTERNATE CALLBACK URL (same username identification)</div>
      <div class="flex gap-8 items-center" style="margin-top:4px"><code class="mono brk-url-code" id="brk-callback-url">${esc(callback)}</code><button type="button" class="btn btn-outline btn-xs copy-ic-btn" title="Copy alternate URL" onclick="copyBrkUrl('${escAttr(callback)}')">📋 Copy</button></div></div>`;
}
async function openBrokerRedirectModal(username) {
  if (!['admin', 'subadmin', 'superadmin'].includes((state.user || {}).role)) { toast('Only Admin / Sub Admin can view redirect URLs', 'error'); return; }
  let d = null;
  try { d = await api('/broker/redirect-url/' + encodeURIComponent(username)); } catch (e) { d = null; }
  const fallback = clientBrokerRedirectUrls(username);
  const u = (d && d.username) || username;
  const primary = (d && d.primary_url) || fallback.primary;
  const callback = (d && d.callback_url) || fallback.callback;
  if (!d || !d.Status) { if (d && d.message) { toast(d.message, 'error'); return; } }
  openModal({
    size: 'modal-sm', title: `🔗 Broker API Redirect URL — @${esc(u)}`,
    body: `<div class="ai-banner ok" style="margin-bottom:10px">🔒 Visible only to <b>Admin / Sub Admin</b>. Paste this URL in the broker developer portal's <b>Redirect URL</b> field for <b>@${esc(u)}</b>${d && d.name ? ' (' + esc(d.name) + ')' : ''}. It identifies the client automatically when the broker redirects back.</div>
      ${brkUrlRowsHtml(primary, callback)}
      <div class="small muted" style="margin-top:10px;line-height:1.6">• Use the <b>first URL</b> (Aries style <code>/${esc(u)}</code>) as Redirect URL. <code>{username}</code> is already replaced with <b>${esc(u)}</b>.<br>• On live broker apps use your <b>HTTPS domain</b> (open the panel via https://yourdomain.com) and create the app as Redirect URL = the first URL above.<br>• When the broker redirects (e.g. <code>/${esc(u)}?request_token=…</code>), the page shows the token and identifies <b>@${esc(u)}</b>.<br>• Clients cannot see this URL anywhere in their own panel.</div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button><button class="btn btn-teal btn-sm" onclick="copyBrkUrl('${escAttr(primary)}')">📋 Copy Redirect URL</button>`,
  });
}

/* ==========================================================================
   Client validity options (Monthly / Quarterly / Yearly) + Auto Deactivate switch
   ========================================================================== */
const VALIDITY_CYCLE_DAYS = { Monthly: 30, Quarterly: 90, Yearly: 365 };
function validityCycleEnd(cycle, base) {
  const days = VALIDITY_CYCLE_DAYS[cycle];
  if (!days) return null;
  const b = String(base || (typeof TODAY_STR !== 'undefined' ? TODAY_STR : '2026-12-17')).slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(b[0], (b[1] || 1) - 1, b[2] || 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}
function clientCycleHintText(cycle, endDate) {
  if (VALIDITY_CYCLE_DAYS[cycle]) {
    return `<b>${esc(cycle)}</b> validity → Service End auto-set to <b>${esc(endDate)}</b> (${VALIDITY_CYCLE_DAYS[cycle]} days from ${esc(typeof TODAY_STR !== 'undefined' ? TODAY_STR : 'today')}). When this period completes the account automatically deactivates if the switch below is ON.`;
  }
  return `<b>Custom</b> validity — pick any Service End date. When that date passes the account automatically deactivates if the switch below is ON.`;
}
function clientAutoText(on) {
  return on ? 'ON — account automatically deactivates (login blocked) when the Service End date passes.' : 'OFF — account stays active even after Service End date (no auto-deactivation).';
}
function clientCycleBadgeHtml(cl) {
  const cyc = cl.validity_cycle || 'Custom';
  const d = (cl.days_left == null) ? '' : (cl.days_left >= 0 ? `${cl.days_left}d left` : `${Math.abs(cl.days_left)}d ago`);
  const cls = cyc === 'Monthly' ? 'badge-blue' : cyc === 'Quarterly' ? 'badge-indigo' : cyc === 'Yearly' ? 'badge-teal' : 'badge-gray';
  return `<span class="badge ${cls}" style="font-size:9px">${esc(cyc)}</span>${d ? ` <span class="small muted">${d}</span>` : ''}`;
}
function clientCycleChange() {
  const cycEl = document.getElementById('f-validity_cycle'); const endEl = document.getElementById('f-service_end'); const hint = document.getElementById('cl-cycle-preview');
  if (!cycEl || !endEl) return;
  const cyc = cycEl.value;
  if (VALIDITY_CYCLE_DAYS[cyc]) { const end = validityCycleEnd(cyc); endEl.value = end; if (hint) hint.innerHTML = clientCycleHintText(cyc, end); }
  else if (hint) hint.innerHTML = clientCycleHintText('Custom', endEl.value || '');
}
function clientAutoHint() {
  const cb = document.getElementById('f-auto_deactivate'); const txt = document.getElementById('cl-auto-txt');
  if (txt && cb) txt.textContent = clientAutoText(cb.checked);
}
async function clientToggleAuto(id, checked) {
  const cl = (PAGE.cl.clients || []).find((x) => x.id === id);
  const d = await api('/updateclient', 'PUT', { id, auto_deactivate: checked ? 1 : 0 });
  if (d && d.Status) {
    toast(`Auto-deactivate ${checked ? 'ON' : 'OFF'} for @${cl ? cl.username : id}`, checked ? 'success' : 'warn');
    await pageClients();
  } else toast((d && d.message) || 'Failed to update auto-deactivate', 'error');
}

/* ==========================================================================
   Admin Trades (Admin Signal): Admin sends a trade -> Trading-ON clients
   execute automatically; when the trade closes results are reported back.
   ========================================================================== */
function atrStopTimer() { if (PAGE.atr && PAGE.atr.timer) { clearInterval(PAGE.atr.timer); PAGE.atr.timer = null; } }
function atrState() {
  if (!PAGE.atr) PAGE.atr = { data: [], summary: {}, clients: [], symbols: [], timer: null, send: null, chain: null };
  return PAGE.atr;
}
function atrContractLabel(t) {
  if (!t) return '';
  const inst = String(t.instrument || '').toUpperCase();
  if (inst === 'OPTION') return `${t.symbol} ${Number(t.strike || 0).toLocaleString('en-IN')} ${t.option_type} · ${t.expiry || ''}`;
  if (inst === 'FUTURE') return `${t.symbol} FUT`;
  return `${t.symbol} · ${inst || 'INDEX'}`;
}
function atrSideBadge(side) { return `<span class="badge ${String(side).toUpperCase() === 'BUY' ? 'badge-green' : 'badge-red'}">${esc(String(side || '').toUpperCase())}</span>`; }
function atrStatusBadge(st) {
  const v = String(st || '').toUpperCase();
  if (v === 'OPEN') return '<span class="badge badge-amber">● OPEN</span>';
  if (v === 'CLOSED') return '<span class="badge badge-green">CLOSED</span>';
  if (v === 'SKIPPED') return '<span class="badge badge-gray">NO EXECUTION</span>';
  return `<span class="badge badge-gray">${esc(v || '—')}</span>`;
}
async function pageAdminTrades() {
  if (!['admin', 'superadmin'].includes((state.user || {}).role)) { toast('Admin only', 'error'); return; }
  atrStopTimer();
  const s = atrState();
  await atrLoad(false);
  s.timer = setInterval(() => {
    if (!location.hash.includes('/admin/admin-trades') || !state.token || !document.getElementById('atr-root')) { atrStopTimer(); return; }
    if (!document.querySelector('.modal-overlay')) atrLoad(true);
  }, 8000);
}
async function atrLoad(silent) {
  const d = await api('/admin-trades');
  if (!d || !d.Status) { if (d && d.message) toast(d.message, 'error'); return; }
  const s = atrState();
  s.data = d.Data || []; s.summary = d.summary || {}; s.clients = d.clients || []; s.symbols = d.symbols || [];
  if (silent && document.getElementById('atr-root')) document.getElementById('atr-root').innerHTML = atrBodyHtml();
  else atrPaint();
}
function atrPaint() {
  const html = `${pageHead('Admin Trades', 'Admin Trades', 'Send a trade to every client whose Trading is ON — clients with Trading OFF are skipped, and when the trade closes the result &amp; P&amp;L are reported back here', '<button class="btn btn-teal btn-sm" onclick="atrOpenSend()">📡 Send Trade to Clients</button><button class="btn btn-outline btn-sm" onclick="atrLoad(false)">⟳ Refresh</button>')}
    <div id="atr-root">${atrBodyHtml()}</div>`;
  renderShell(location.hash, html);
}
function atrBodyHtml() {
  const s = atrState(); const sum = s.summary || {}; const list = s.data || [];
  const kpi = (cls, label, value, sub) => `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ''}</div></div>`;
  const rows = list.map((t) => {
    const contract = atrContractLabel(t);
    const pnl = Number(t.total_pnl || 0);
    const execTxt = `<b class="pnl-pos">${t.executed_count || 0}</b> executed<div class="small muted">${t.skipped_count || 0} skipped</div>`;
    const liveCell = t.status === 'OPEN'
      ? (t.live_price != null ? `<b>${fmtNum(t.live_price)}</b><div class="small muted">live</div>` : `—<div class="small muted">entry ${fmtNum(t.entry_price)}</div>`)
      : `${fmtNum(t.close_price || t.entry_price)}<div class="small muted">${esc(String(t.exit_reason || 'closed').replace(/_/g, ' '))}</div>`;
    return `<tr data-search="${esc((t.id + ' ' + contract + ' ' + t.side + ' ' + t.status + ' ' + (t.created_by || '')).toLowerCase())}">
      <td><b>#${t.id}</b><div class="small muted">by ${esc(t.created_by || 'admin')}</div></td>
      <td class="nowrap small muted">${esc(shortDT(t.created_at))}</td>
      <td><b>${esc(contract)}</b><div class="small muted">${esc(t.contract || '')}${t.note ? ' · ' + esc(t.note) : ''}</div></td>
      <td>${atrSideBadge(t.side)}</td>
      <td class="num">${fmtNum(t.lots, 0)} lot${Number(t.lots) === 1 ? '' : 's'}<div class="small muted">${fmtNum(t.qty, 0)} qty · lot ${fmtNum(t.lot_size, 0)}</div></td>
      <td class="num">${fmtNum(t.entry_price)}</td>
      <td class="num">${liveCell}</td>
      <td class="num small">T ${t.target ? fmtNum(t.target) : '—'}<br>S ${t.sl ? fmtNum(t.sl) : '—'}</td>
      <td>${execTxt}</td>
      <td class="num ${pnlCls(pnl)}"><b>${fmtMoney(pnl)}</b>${t.open_count ? `<div class="small ${pnlCls(pnl)}">open ${fmtMoney(t.open_pnl)}</div>` : ''}</td>
      <td>${atrStatusBadge(t.status)}</td>
      <td class="nowrap"><button class="btn btn-outline btn-xs" onclick="atrOpenDetail(${t.id})">View</button>${t.status === 'OPEN' && t.open_count > 0 ? ` <button class="btn btn-danger-soft btn-xs" onclick="atrOpenDetail(${t.id})">Square Off</button>` : ''}</td>
    </tr>`;
  }).join('');
  const elig = Number(sum.eligible_clients || 0);
  const banner = elig > 0
    ? `<div class="ai-banner ok" style="margin-bottom:12px">● <b>${elig} client${elig === 1 ? '' : 's'}</b> currently have <b>Trading ON</b> and will receive an admin trade automatically. Clients with Trading OFF, expired subscription or a full RunningTrade limit are skipped and listed with the reason. Entry &amp; exit broker responses are logged to <b>Trade Response</b>.</div>`
    : `<div class="ai-banner warn" style="margin-bottom:12px">⚠ <b>No client currently has Trading ON.</b> Turn ON Trading Status for a client's panel (Panel Track → Edit) — trades sent while Trading is OFF are skipped.</div>`;
  return `${banner}
    <div class="kpi-grid">
      ${kpi('blue', 'Trades Sent', sum.sent || 0, 'Admin-sent trades')}
      ${kpi('amber', 'Open Now', sum.open_trades || 0, `${sum.open_positions || 0} open client position(s)`)}
      ${kpi('green', 'Executions', sum.executed || 0, 'Position opened for client')}
      ${kpi('gray', 'Skipped', sum.skipped || 0, 'Trading OFF / limit / expired')}
      ${kpi((sum.total_pnl || 0) >= 0 ? 'green' : 'red', 'Total P&amp;L', fmtMoney(sum.total_pnl || 0), 'Realised + open live')}
    </div>
    <div class="card" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)">
        <div><b style="font-size:12.5px">Sent Admin Trades</b> <span class="small muted">· ${list.length} trade${list.length === 1 ? '' : 's'} · auto-refresh 8s</span></div>
        <span class="small muted">Send Trade → Trading-ON clients get the position → Square Off / Target / SL → result reported back</span>
      </div>
      ${list.length ? `<div class="table-wrap"><table class="tbl" style="min-width:1280px"><thead><tr>
          <th>TRADE</th><th>SENT</th><th>CONTRACT</th><th>SIDE</th><th class="num">LOTS / QTY</th><th class="num">ENTRY</th><th class="num">LIVE / EXIT</th><th class="num">TARGET / SL</th><th>CLIENTS</th><th class="num">P&amp;L</th><th>STATUS</th><th>ACTIONS</th>
        </tr></thead><tbody>${rows}</tbody></table></div>`
        : `<div class="empty"><div class="ico">📡</div><div class="t">No admin trades sent yet</div><div class="s">Click “Send Trade to Clients” to send a trade. Every client whose Trading is ON gets the position automatically; Trading-OFF clients are skipped.</div></div>`}
    </div>`;
}
async function atrOpenSend() {
  const s = atrState();
  if (!s.symbols || !s.symbols.length) await atrLoad(false);
  s.send = { symbol: 'NIFTY', instrument: 'OPTION', option_type: 'CE', side: 'BUY', strike: null, expiry: '', lots: 1, target: 0, sl: 0, entry_price: 0, entryTouched: false, note: '', universe: 'all', selected: [] };
  s.chain = null;
  openModal({
    size: 'modal-lg', title: '📡 Send Trade to Clients',
    body: `<div id="atr-send-box"><div class="empty"><div class="ico">⏳</div><div class="t">Loading live option chain…</div></div></div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button><button class="btn btn-teal btn-sm" id="atr-send-btn" onclick="atrSubmitSend()">📡 Send Trade</button>`,
  });
  await atrLoadChain(false);
  atrPaintSend();
}
function atrFindStrike(chain, strike) { return ((chain && chain.strikes) || []).find((x) => Math.abs(Number(x.strike) - Number(strike)) < 1e-6) || null; }
async function atrLoadChain(useExpiry) {
  const s = atrState(); const m = s && s.send; if (!m) return false;
  const q = '?symbol=' + encodeURIComponent(m.symbol) + ((useExpiry && m.expiry) ? '&expiry=' + encodeURIComponent(m.expiry) : '');
  const d = await api('/optionchain' + q);
  if (!d || !d.Status) { toast((d && d.message) || 'Could not load option chain', 'error'); s.chain = null; return false; }
  s.chain = d;
  if (!useExpiry || !m.expiry) m.expiry = d.expiry || m.expiry || '';
  const strikes = d.strikes || [];
  if (m.instrument === 'OPTION') {
    let row = atrFindStrike(d, m.strike);
    if (!row) { row = strikes.find((x) => x.atm) || strikes[Math.floor(strikes.length / 2)] || null; m.strike = row ? Number(row.strike) : null; }
  }
  atrAutoPrice();
  return true;
}
function atrAutoPrice() {
  const s = atrState(); const m = s && s.send; const c = s && s.chain; if (!m || !c) return;
  if (m.instrument === 'OPTION') {
    const row = atrFindStrike(c, m.strike);
    if (row) { const leg = m.option_type === 'CE' ? row.ce : row.pe; m.entry_price = Number((leg || {}).ltp || 0); }
  } else { m.entry_price = Number(c.spot || c.underlying || 0); }
  m.entryTouched = false;
}
function atrReadSend() {
  const s = atrState(); const m = s && s.send; if (!m) return m;
  const g = (id) => document.getElementById(id);
  const lots = g('atr-lots'); if (lots) m.lots = Math.max(1, Math.min(100, parseInt(lots.value, 10) || 1));
  const tg = g('atr-target'); if (tg) m.target = Math.max(0, Number(tg.value) || 0);
  const sl = g('atr-sl'); if (sl) m.sl = Math.max(0, Number(sl.value) || 0);
  const ep = g('atr-entry'); if (ep) m.entry_price = Math.max(0, Number(ep.value) || 0);
  const nt = g('atr-note'); if (nt) m.note = nt.value.slice(0, 240);
  const st = g('atr-strike'); if (st && st.value) m.strike = Number(st.value);
  const ex = g('atr-expiry'); if (ex && ex.value) m.expiry = ex.value;
  return m;
}
function atrSendInputsChanged() {
  const m = atrReadSend(); if (!m) return;
  const ep = document.getElementById('atr-entry'); if (ep) m.entryTouched = true;
  const q = document.getElementById('atr-qty-txt'); const c = PAGE.atr && PAGE.atr.chain;
  if (q) { const lot = Number((c && c.lot_size) || 1); q.innerHTML = `<b>${fmtNum(m.lots, 0)} lot × ${fmtNum(lot, 0)} = ${fmtNum(m.lots * lot, 0)} qty per client</b>`; }
}
function atrSendSet(key, value) {
  const m = atrReadSend(); if (!m) return;
  if (key === 'side') m.side = value;
  else if (key === 'option_type') { m.option_type = value; atrAutoPrice(); }
  else if (key === 'universe') { m.universe = value; atrPaintSend(); return; }
  atrPaintSend();
}
async function atrSendChange(field, value) {
  const s = atrState(); const m = atrReadSend(); if (!m) return;
  if (field === 'symbol') { m.symbol = value; m.strike = null; m.expiry = ''; await atrLoadChain(false); }
  else if (field === 'instrument') { m.instrument = value; if (value === 'OPTION' && !s.chain) await atrLoadChain(false); else atrAutoPrice(); }
  else if (field === 'strike') { m.strike = Number(value); atrAutoPrice(); }
  else if (field === 'expiry') { m.expiry = value; await atrLoadChain(true); }
  atrPaintSend();
}
function atrToggleUser(uname, checked) {
  const m = atrReadSend(); if (!m) return;
  const set = new Set(m.selected || []);
  if (checked) set.add(uname); else set.delete(uname);
  m.selected = Array.from(set);
  const pv = document.getElementById('atr-preview'); if (pv) pv.innerHTML = atrPreviewHtml();
  const cnt = document.querySelectorAll('.atr-universe-cnt'); if (cnt.length) cnt.forEach((e) => { e.textContent = String(m.selected.length); });
}
function atrCandidates(m) {
  const s = atrState(); const all = s.clients || [];
  if (m.universe === 'selected') { const set = new Set((m.selected || []).map((x) => String(x).toLowerCase())); return all.filter((c) => set.has(String(c.username).toLowerCase())); }
  return all;
}
function atrPreviewHtml() {
  const s = atrState(); const m = s.send || {};
  const cands = atrCandidates(m);
  if (m.universe === 'selected' && !cands.length) return '<span class="muted">Select at least one client below.</span>';
  const elig = cands.filter((c) => c.eligible);
  const byHint = {};
  cands.filter((c) => !c.eligible).forEach((c) => { const h = c.hint || 'Skipped'; byHint[h] = (byHint[h] || 0) + 1; });
  const skipTxt = Object.keys(byHint).map((k) => `${esc(k)}: <b>${byHint[k]}</b>`).join(' · ');
  return `<b class="pnl-pos">${elig.length}</b> client${elig.length === 1 ? '' : 's'} will execute <span class="muted">(Trading ON)</span> · <b>${cands.length - elig.length}</b> skipped${skipTxt ? ' <span class="muted">(' + skipTxt + ')</span>' : ''}`;
}
function atrPaintSend() {
  const box = document.getElementById('atr-send-box'); if (!box) return;
  const mb = document.querySelector('.modal-body'); const sc = mb ? mb.scrollTop : 0;
  box.innerHTML = atrSendHtml();
  const mb2 = document.querySelector('.modal-body'); if (mb2) mb2.scrollTop = sc;
}
function atrSendHtml() {
  const s = atrState(); const m = s.send || {}; const c = s.chain;
  const symOpts = (s.symbols || []).map((x) => [x.name, `${x.label} (${x.name})`]);
  const isOpt = m.instrument === 'OPTION';
  const strikes = (c && c.strikes) || [];
  const strikeOpts = strikes.map((x) => [Number(x.strike), `${Number(x.strike).toLocaleString('en-IN')}${x.atm ? ' · ATM' : ''} — CE ${fmtNum((x.ce || {}).ltp)} / PE ${fmtNum((x.pe || {}).ltp)}`]);
  const expiries = (c && c.expiries) || (m.expiry ? [m.expiry] : []);
  const expOpts = expiries.map((e) => [e, e]);
  const lot = Number((c && c.lot_size) || 1); const qty = Number(m.lots || 1) * lot;
  const row = isOpt ? atrFindStrike(c, m.strike) : null; const leg = row ? (m.option_type === 'CE' ? row.ce : row.pe) : null;
  const chainBadge = c ? ((c.live || String(c.source || '').toUpperCase() === 'NSE') ? '<span class="badge badge-green">NSE live</span>' : '<span class="badge badge-amber">Simulated</span>') : '';
  const quote = c
    ? `<div class="atr-quote">${esc(m.symbol)} spot <b>${fmtNum(c.spot)}</b> ${chainBadge} <span class="muted">·</span> Expiry <b>${esc(c.expiry || m.expiry || '—')}</b>${isOpt && leg ? ` <span class="muted">·</span> ${esc(m.option_type)} ${Number(row.strike).toLocaleString('en-IN')} LTP <b>${fmtNum(leg.ltp)}</b>` : ''} <span class="muted">·</span> Lot size <b>${fmtNum(lot, 0)}</b></div>`
    : '<div class="atr-quote muted">No live chain loaded — enter the entry price manually.</div>';
  const clients = s.clients || [];
  const clientRows = clients.map((cl) => {
    const checked = (m.selected || []).includes(cl.username);
    const badge = cl.trading_on ? '<span class="badge badge-green">Trading ON</span>' : '<span class="badge badge-gray">Trading OFF</span>';
    return `<label class="atr-client-row ${cl.eligible ? '' : 'off'}"><input type="checkbox" ${checked ? 'checked' : ''} onchange="atrToggleUser('${escAttr(cl.username)}', this.checked)"><span class="atr-client-nm"><b>${esc(cl.name || cl.username)}</b> <span class="muted">@${esc(cl.username)}</span></span>${badge}${cl.hint ? `<span class="small muted">will be skipped — ${esc(cl.hint)}</span>` : '<span class="small pnl-pos">eligible</span>'}</label>`;
  }).join('');
  const instOpts = [['OPTION', 'Option (CE / PE)'], ['INDEX', 'Index / Cash'], ['FUTURE', 'Futures']];
  return `
    <div class="ai-banner ok" style="margin-bottom:10px">📡 The trade opens for <b>every client whose Trading is ON</b> (subject to subscription &amp; RunningTrade limit). Trading-OFF clients are skipped and listed with the reason. When the trade closes, results &amp; P&amp;L are reported back to Admin Trades &amp; Trade Response.</div>
    <div class="form-section-title">Trade details</div>
    <div class="form-grid" style="gap:10px">
      ${field('Underlying *', `<select id="atr-symbol" onchange="atrSendChange('symbol', this.value)">${symOpts.map((o) => `<option value="${esc(o[0])}" ${o[0] === m.symbol ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`)}
      ${field('Instrument *', `<select id="atr-instrument" onchange="atrSendChange('instrument', this.value)">${instOpts.map((o) => `<option value="${o[0]}" ${o[0] === m.instrument ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`)}
      ${field('Side', `<div class="pill-tabs" style="margin-bottom:0"><button type="button" class="pill-tab ${m.side === 'BUY' ? 'active' : ''}" onclick="atrSendSet('side','BUY')">BUY</button><button type="button" class="pill-tab ${m.side === 'SELL' ? 'active' : ''}" onclick="atrSendSet('side','SELL')">SELL</button></div>`)}
      ${isOpt ? field('Option Type', `<div class="pill-tabs" style="margin-bottom:0"><button type="button" class="pill-tab ${m.option_type === 'CE' ? 'active' : ''}" onclick="atrSendSet('option_type','CE')">CALL (CE)</button><button type="button" class="pill-tab ${m.option_type === 'PE' ? 'active' : ''}" onclick="atrSendSet('option_type','PE')">PUT (PE)</button></div>`) : field('Exchange / Product', `<input value="${m.symbol === 'SENSEX' ? 'BSE' : 'NSE / NFO'} · ${m.instrument === 'FUTURE' ? 'FUTURES' : 'INDEX / CASH'}" disabled>`)}
      ${isOpt ? field('Expiry', `<select id="atr-expiry" onchange="atrSendChange('expiry', this.value)">${expOpts.map((o) => `<option value="${esc(o[0])}" ${o[0] === m.expiry ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`) : ''}
      ${isOpt ? field('Strike *', `<select id="atr-strike" onchange="atrSendChange('strike', this.value)">${strikeOpts.length ? strikeOpts.map((o) => `<option value="${o[0]}" ${Number(o[0]) === Number(m.strike) ? 'selected' : ''}>${esc(o[1])}</option>`).join('') : '<option value="">— no strikes —</option>'}</select>`) : ''}
      ${field('Lots per client *', `<input type="number" id="atr-lots" min="1" max="100" step="1" value="${Number(m.lots || 1)}" oninput="atrSendInputsChanged()">`)}
      ${field('Lot Size', `<input value="${fmtNum(lot, 0)}" disabled>`)}
      ${field('Entry Price (auto — editable)', `<input type="number" id="atr-entry" min="0" step="0.05" value="${m.entry_price ? fmtRaw(m.entry_price) : ''}" placeholder="Auto from live price" oninput="atrSendInputsChanged()">`)}
      ${field('Target (points, optional)', `<input type="number" id="atr-target" min="0" step="0.05" value="${Number(m.target || 0)}" oninput="atrSendInputsChanged()">`)}
      ${field('Stop Loss (points, optional)', `<input type="number" id="atr-sl" min="0" step="0.05" value="${Number(m.sl || 0)}" oninput="atrSendInputsChanged()">`)}
      <div class="field span2"><label>Quantity per client</label><div class="small" id="atr-qty-txt" style="padding:8px 0"><b>${fmtNum(m.lots, 0)} lot × ${fmtNum(lot, 0)} = ${fmtNum(qty, 0)} qty per client</b></div></div>
      <div class="field span2"><label>Note to clients (optional)</label><input id="atr-note" maxlength="240" value="${escAttr(m.note || '')}" placeholder="e.g. Admin Signal — buy on breakout, exit at target" oninput="atrSendInputsChanged()"></div>
    </div>
    ${quote}
    <div class="form-section-title">Send to</div>
    <div class="pill-tabs" style="margin-bottom:8px">
      <button type="button" class="pill-tab ${m.universe !== 'selected' ? 'active' : ''}" onclick="atrSendSet('universe','all')">All clients <span class="cnt">${clients.length}</span></button>
      <button type="button" class="pill-tab ${m.universe === 'selected' ? 'active' : ''}" onclick="atrSendSet('universe','selected')">Selected clients only <span class="cnt atr-universe-cnt">${(m.selected || []).length}</span></button>
    </div>
    ${m.universe === 'selected' ? `<div class="atr-client-list">${clientRows || '<div class="small muted">No clients found</div>'}</div>` : ''}
    <div class="atr-preview" id="atr-preview">${atrPreviewHtml()}</div>
    <div class="small muted" style="margin-top:8px">Broker routing: LIVE only when Admin Live Order Routing is ON, the client's Live Trading is ON and their broker is connected — otherwise the position is a Paper (Mock Trade) fill. Clients see it under <b>Admin Trades</b>, <b>Positions</b> and <b>Trade History</b>.</div>`;
}
async function atrSubmitSend() {
  const s = atrState(); const m = atrReadSend(); if (!m) return;
  if (m.instrument === 'OPTION') {
    if (!(Number(m.strike) > 0)) { toast('Select a strike', 'warn'); return; }
    if (!m.expiry) { toast('Select an expiry', 'warn'); return; }
  }
  if (!(Number(m.entry_price) > 0)) { toast('Entry price must be greater than 0', 'warn'); return; }
  if (m.universe === 'selected' && !(m.selected || []).length) { toast('Select at least one client', 'warn'); return; }
  const payload = { symbol: m.symbol, instrument: m.instrument, option_type: m.option_type, strike: Number(m.strike || 0), expiry: m.expiry || '',
    side: m.side, lots: Number(m.lots || 1), lot_size: Number((s.chain && s.chain.lot_size) || 0) || undefined,
    entry_price: Number(m.entry_price), target: Number(m.target || 0), sl: Number(m.sl || 0), note: m.note || '' };
  if (m.universe === 'selected') payload.usernames = (m.selected || []).slice();
  const btn = document.getElementById('atr-send-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
  const d = await api('/admin-trades/send', 'POST', payload);
  if (btn) { btn.disabled = false; btn.textContent = '📡 Send Trade'; }
  if (d && d.Status) {
    toast(d.message || 'Trade sent', d.summary && d.summary.executed ? 'success' : 'warn');
    await atrLoad(false);
    if (d.Data) atrShowDetail(d.Data); else closeModal();
  } else toast((d && d.message) || 'Could not send trade', 'error');
}
async function atrOpenDetail(id) {
  openModal({ size: 'modal-lg', title: `📡 Admin Trade #${id}`, body: '<div class="empty"><div class="ico">⏳</div><div class="t">Loading execution report…</div></div>' });
  const d = await api('/admin-trades/' + id);
  if (!d || !d.Status) { if (d && d.message) toast(d.message, 'error'); closeModal(); return; }
  atrShowDetail(d.Data);
}
function atrReasonBadge(rd) {
  if (rd.status === 'SKIPPED') return `<span class="badge badge-gray">Skipped</span><div class="small muted">${esc(rd.skip_reason || '—')}</div>`;
  if (rd.status === 'CLOSED') return `<span class="badge badge-green">Closed</span><div class="small muted">${esc(String(rd.exit_reason || rd.trade_exit_reason || 'closed').replace(/_/g, ' '))}</div>`;
  return '<span class="badge badge-amber">● Open</span><div class="small muted">position open</div>';
}
function atrShowDetail(t) {
  if (!t) return;
  const recs = t.recipients || [];
  const rows = recs.map((r) => {
    const isSkip = r.status === 'SKIPPED';
    const pnl = r.status === 'CLOSED' ? Number(r.pnl || 0) : Number(r.live_pnl || 0);
    const px = r.status === 'CLOSED' ? Number(r.exit_price || 0) : Number(r.live_price != null ? r.live_price : (r.entry_price || 0));
    return `<tr>
      <td><b>@${esc(r.username)}</b></td>
      <td>${atrReasonBadge(r)}</td>
      <td class="num">${isSkip ? '—' : fmtNum(r.qty, 0)}</td>
      <td class="num">${isSkip ? '—' : fmtNum(r.entry_price)}</td>
      <td class="num">${isSkip ? '—' : `<b>${fmtNum(px)}</b><div class="small muted">${r.status === 'CLOSED' ? 'exit' : 'live'}</div>`}</td>
      <td class="num ${isSkip ? '' : pnlCls(pnl)}">${isSkip ? '—' : `<b>${fmtMoney(pnl)}</b>`}</td>
      <td>${isSkip ? '—' : `<span class="badge ${String(r.mode || '').toUpperCase() === 'LIVE' ? 'badge-green' : 'badge-indigo'}">${esc(r.mode || 'PAPER')}</span>`}</td>
      <td class="small muted">${isSkip ? '—' : esc(r.order_id || '—')}${r.broker_name ? '<div class="small muted">' + esc(r.broker_name) + '</div>' : ''}</td>
      <td class="nowrap small muted">${esc(shortDT(r.closed_at || r.created_at))}</td>
    </tr>`;
  }).join('');
  const pnl = Number(t.total_pnl || 0);
  const body = `
    <div class="atr-detail-head">
      <div><b style="font-size:15px">${esc(atrContractLabel(t))}</b> ${atrSideBadge(t.side)} ${atrStatusBadge(t.status)}<div class="small muted" style="margin-top:4px">${esc(t.contract || '')} · ${fmtNum(t.lots, 0)} lot × ${fmtNum(t.lot_size, 0)} = ${fmtNum(t.qty, 0)} qty per client · sent ${esc(shortDT(t.created_at))} by ${esc(t.created_by || 'admin')}</div></div>
      <div style="text-align:right"><div class="small muted">Total P&amp;L (realised + open)</div><div style="font-size:20px;font-weight:800" class="${pnlCls(pnl)}">${fmtMoney(pnl)}</div></div>
    </div>
    ${t.note ? `<div class="ai-banner ok" style="margin-bottom:10px">📝 <b>Note to clients:</b> ${esc(t.note)}</div>` : ''}
    <div class="atr-detail-stats">
      <div><span>Entry</span><b>${fmtNum(t.entry_price)}</b></div>
      <div><span>${t.status === 'OPEN' ? 'Live price' : 'Exit price'}</span><b>${t.status === 'OPEN' ? (t.live_price != null ? fmtNum(t.live_price) : '—') : fmtNum(t.close_price || 0)}</b></div>
      <div><span>Target / SL (pts)</span><b>${t.target ? fmtNum(t.target) : '—'} / ${t.sl ? fmtNum(t.sl) : '—'}</b></div>
      <div><span>Executed</span><b class="pnl-pos">${t.executed_count || 0}</b></div>
      <div><span>Open</span><b>${t.open_count || 0}</b></div>
      <div><span>Closed</span><b>${t.closed_count || 0}</b></div>
      <div><span>Skipped</span><b>${t.skipped_count || 0}</b></div>
      <div><span>Realised / Open P&amp;L</span><b>${fmtMoney(t.realized_pnl || 0)} / ${fmtMoney(t.open_pnl || 0)}</b></div>
    </div>
    <div class="form-section-title">Per-client execution &amp; response</div>
    <div class="table-wrap"><table class="tbl" style="min-width:1040px"><thead><tr>
      <th>CLIENT</th><th>STATUS</th><th class="num">QTY</th><th class="num">ENTRY</th><th class="num">LIVE / EXIT</th><th class="num">P&amp;L</th><th>MODE</th><th>ORDER</th><th>UPDATED / CLOSED</th>
    </tr></thead><tbody>${rows || '<tr><td colspan="9"><div class="empty"><div class="t">No recipients</div></div></td></tr>'}</tbody></table></div>
    ${t.status === 'OPEN' && t.open_count > 0 ? `<div class="atr-close-row"><div><b style="font-size:12.5px">Square off all open positions</b><div class="small muted">Leave price blank to close at live LTP, or enter a manual exit price. Exit orders &amp; responses are sent to Trade Response.</div></div><div class="flex gap-8 items-center wrap"><input type="number" id="atr-exit-price" min="0" step="0.05" placeholder="Manual exit price (optional)" style="width:200px"><button class="btn btn-danger-soft btn-sm" onclick="atrSquareOff(${t.id})">■ Square Off All (${t.open_count})</button></div></div>` : ''}
    ${t.closed_at && t.status === 'CLOSED' ? `<div class="small muted" style="margin-top:8px">Closed ${esc(shortDT(t.closed_at))} by ${esc(t.closed_by || 'auto')} · reason ${esc(String(t.exit_reason || '—').replace(/_/g, ' '))} · full broker responses are on the <b>Trade Response</b> page.</div>` : ''}
  `;
  openModal({
    size: 'modal-lg', title: `📡 Admin Trade #${t.id} — ${esc(atrContractLabel(t))}`,
    body,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button><button class="btn btn-outline btn-sm" onclick="atrOpenDetail(${t.id})">⟳ Refresh Report</button>${t.status === 'OPEN' && t.open_count > 0 ? `<button class="btn btn-teal btn-sm" onclick="atrSquareOff(${t.id})">■ Square Off All</button>` : ''}`,
  });
}
async function atrSquareOff(id) {
  const inpEl = document.getElementById('atr-exit-price');
  const price = inpEl ? Math.max(0, Number(inpEl.value) || 0) : 0;
  const run = async () => {
    const d = await api('/admin-trades/close', 'POST', { id, price: price > 0 ? price : undefined });
    if (d && d.Status) {
      toast(d.message || 'Squared off', 'success');
      await atrLoad(false);
      if (d.Data) atrShowDetail(d.Data); else closeModal();
    } else toast((d && d.message) || 'Square off failed', 'error');
  };
  if (price > 0) confirmDialog('Square off all open positions?', `Close every open client position of <b>Admin Trade #${id}</b> at manual exit price <b>₹${fmtNum(price)}</b>? Exit responses will be recorded in Trade Response.`, run, 'Yes, square off');
  else confirmDialog('Square off at live price?', `Close every open client position of <b>Admin Trade #${id}</b> at the current live price? Results &amp; P&amp;L will be reported back here and in Trade Response.`, run, 'Yes, square off');
}

/* ==========================================================================
   User: Admin Trades page — trades sent by Admin to this client
   ========================================================================== */
function uatStopTimer() { if (PAGE.uat && PAGE.uat.timer) { clearInterval(PAGE.uat.timer); PAGE.uat.timer = null; } }
async function pageUserAdminTrades() {
  uatStopTimer();
  if (!PAGE.uat) PAGE.uat = { data: [], summary: {}, trading_on: true, trading_status: 'On', timer: null };
  await uatLoad(false);
  PAGE.uat.timer = setInterval(() => {
    if (!location.hash.includes('/user/admin-trades') || !state.token || !document.getElementById('uat-root')) { uatStopTimer(); return; }
    if (!document.querySelector('.modal-overlay')) uatLoad(true);
  }, 6000);
}
async function uatLoad(silent) {
  const d = await api('/user/admin-trades');
  if (!d || !d.Status) return;
  if (!PAGE.uat) PAGE.uat = {};
  PAGE.uat.data = d.Data || []; PAGE.uat.summary = d.summary || {}; PAGE.uat.trading_on = !!d.trading_on; PAGE.uat.trading_status = d.trading_status || 'Off';
  if (silent && document.getElementById('uat-root')) document.getElementById('uat-root').innerHTML = uatBodyHtml();
  else uatPaint();
}
function uatPaint() {
  const html = `${pageHead('Admin Trades', 'Admin Trades', 'Trades sent to you by Admin — executed automatically while your Trading is ON', '<button class="btn btn-outline btn-sm" onclick="uatLoad(false)">⟳ Refresh</button><a class="btn btn-teal btn-sm" href="#/user/positions">📂 Open Positions</a>')}
    <div id="uat-root">${uatBodyHtml()}</div>`;
  renderShell(location.hash, html);
}
function uatBodyHtml() {
  const u = PAGE.uat || {}; const sum = u.summary || {}; const list = u.data || [];
  const kpi = (cls, label, value, sub) => `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ''}</div></div>`;
  const rows = list.map((t) => {
    const closed = t.status === 'CLOSED';
    const pnl = closed ? Number(t.pnl || 0) : Number(t.live_pnl || 0);
    const ltp = Number((closed ? t.exit_price : (t.live_price != null ? t.live_price : t.entry_price)) || 0);
    const contract = atrContractLabel(t);
    return `<tr>
      <td class="nowrap small muted">${esc(shortDT(t.trade_created_at || t.created_at))}</td>
      <td><b>${esc(contract)}</b><div class="small muted">${esc(t.contract || '')}${t.note ? ' · ' + esc(t.note) : ''}</div></td>
      <td>${atrSideBadge(t.side)}</td>
      <td class="num">${fmtNum(t.lots, 0)} lot${Number(t.lots) === 1 ? '' : 's'}<div class="small muted">${fmtNum(t.qty, 0)} qty · lot ${fmtNum(t.lot_size, 0)}</div></td>
      <td class="num">${fmtNum(t.entry_price)}</td>
      <td class="num"><b>${fmtNum(ltp)}</b><div class="small muted">${closed ? 'exit' : 'live'}</div></td>
      <td class="num small">T ${t.target ? fmtNum(t.target) : '—'}<br>S ${t.sl ? fmtNum(t.sl) : '—'}</td>
      <td class="num ${pnlCls(pnl)}"><b>${fmtMoney(pnl)}</b></td>
      <td>${closed ? `<span class="badge badge-green">Closed</span><div class="small muted">${esc(String(t.exit_reason || 'closed').replace(/_/g, ' '))}</div>` : '<span class="badge badge-amber">● Open</span>'}</td>
      <td>${closed ? '<span class="small muted">—</span>' : `<button class="btn btn-danger-soft btn-xs" onclick="uatSquareOff(${t.position_id})">Square Off</button>`}</td>
    </tr>`;
  }).join('');
  const banner = u.trading_on
    ? `<div class="ai-banner ok" style="margin-bottom:12px">● <b>Your Trading is ON</b> — admin trades sent to you are executed automatically in your account. You can square off an open trade here or from <b>Positions</b>; the result is sent back to Admin.</div>`
    : `<div class="ai-banner warn" style="margin-bottom:12px">⚠ <b>Your Trading is OFF</b> — new admin trades will be skipped until you turn <b>Live Trading ON</b> from the top-bar toggle (after setting your API key).</div>`;
  return `${banner}
    <div class="kpi-grid">
      ${kpi('amber', 'Open Admin Trades', sum.open_count || 0, 'Executed for you · live now')}
      ${kpi('blue', 'Closed', sum.closed_count || 0, 'Results received')}
      ${kpi((sum.open_pnl || 0) >= 0 ? 'green' : 'red', 'Unrealised P&amp;L', fmtMoney(sum.open_pnl || 0), 'Marked at live price')}
      ${kpi((sum.realized_pnl || 0) >= 0 ? 'green' : 'red', 'Realised P&amp;L', fmtMoney(sum.realized_pnl || 0), 'Closed admin trades')}
    </div>
    <div class="card" style="padding:0;overflow:hidden">
      <div class="flex items-center justify-between wrap gap-8" style="padding:12px 16px;border-bottom:1px solid var(--line)">
        <div><b style="font-size:12.5px">Trades Sent by Admin</b> <span class="small muted">· ${list.length} trade${list.length === 1 ? '' : 's'} · auto-refresh 6s</span></div>
        <span class="small muted">Entry &amp; exit responses are also visible in Trade Response &amp; Trade History</span>
      </div>
      ${list.length ? `<div class="table-wrap"><table class="tbl" style="min-width:1150px"><thead><tr>
          <th>SENT</th><th>CONTRACT</th><th>SIDE</th><th class="num">LOTS / QTY</th><th class="num">ENTRY</th><th class="num">LIVE / EXIT</th><th class="num">TARGET / SL</th><th class="num">P&amp;L</th><th>STATUS</th><th>ACTION</th>
        </tr></thead><tbody>${rows}</tbody></table></div>`
        : `<div class="empty"><div class="ico">📡</div><div class="t">No admin trades yet</div><div class="s">When Admin sends a trade while your Trading is ON, the position appears here and in Positions automatically.</div></div>`}
    </div>`;
}
async function uatSquareOff(positionId) {
  if (!positionId) return;
  confirmDialog('Square off admin trade?', 'Close this admin-sent position at the current live price? The exit response &amp; P&amp;L will be sent back to Admin.', async () => {
    const d = await api('/positions/close', 'POST', { id: positionId });
    if (d && d.Status) { toast(d.message || 'Position squared off', 'success'); await uatLoad(false); }
    else toast((d && d.message) || 'Square off failed', 'error');
  }, 'Yes, square off');
}
