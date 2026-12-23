'use strict';

const $ = (id) => document.getElementById(id);

// ==========================================================================
// Design Tokens (Unslop UI/UX)
// ==========================================================================

const token = {
  // Colors - professional palette, no random gradients
  bg: '#0b0f14',
  surface: '#1e212c',
  primary: '#3b82f6',
  secondary: '#64748b',
  onPrimary: '#ffffff',
  onSurface: '#f1f5f9',
  onPrimaryMuted: '#d1d5db',
  danger: '#ef4444',
  success: '#10b981',
  warning: '#f59e0b',
  muted: '#94a3b8',
  mutedBackground: '#3f4448',

  // Border
  border: '#3f4448',

  // Radius
  radiusSm: '4px',
  radiusMd: '8px',

  // Shadow
  shadowSm: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
  shadowMd: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',

  // Typography
  fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
  fontSizeXs: '12px',
  fontSizeSm: '14px',
  fontSizeMd: '16px',
  fontSizeLg: '18px',
  fontSizeLg2: '20px',
  fontWeightNormal: 400,
  fontWeightMedium: 500,
  fontWeightSemibold: 600,

  // Spacing
  spaceXs: '4px',
  spaceSm: '8px',
  spaceMd: '16px',
  spaceLg: '24px',
  spaceLg2: '32px',

  // Transition
  transitionFast: '150ms cubic-bezier(0.4, 0, 0.2, 1)',
  transitionNormal: '250ms cubic-bezier(0.4, 0, 0.2, 1)',
};

// ==========================================================================
// DOM Elements
// ==========================================================================

const els = {
  // Header
  header: $('header'),
  brand: null, // set on init

  // Progress
  scanPercent: $('scan-percent'),
  scanBar: $('scan-bar'),
  scanProgressbar: $('scan-progressbar'),
  statChecked: $('stat-checked'),
  statTotal: $('stat-total'),
  statAvailable: $('stat-available'),
  statTaken: $('stat-taken'),
  statInvalid: $('stat-invalid'),
  statPending: $('stat-pending'),
  cycleLast: $('cycle-last'),
  seedRow: $('seed-row'),
  seedBar: $('seed-bar'),
  seedPct: $('seed-pct'),
  seedLabel: $('seed-label'),

  // Toolbar
  rows: $('rows'),
  search: $('search'),
  length: $('length'),
  status: $('status'),
  sort: $('sort'),
  reverify: $('reverify'),
  prev: $('prev'),
  next: $('next'),
  pageLabel: $('page-label'),
  range: $('range'),
  workerPill: $('worker-pill'),
  platformSelector: null, // set on init
  platformName: null,
  checkManualBtn: $('check-manual-btn'),
  manualUrl: $('manual-url'),
  manualInstructions: $('manual-instructions'),

  // Table
  table: null, // set on init

  // Footnote
  footnote: null,

  // Toasts
  toasts: $('toasts'),
};

// Initialize element references
function initElements() {
  els.brand = els.header.querySelector('.brand');
  els.platformSelector = document.querySelector('#platform-selector');
  els.platformSelector2 = document.querySelector('#platform-selector2');
  els.table = els.rows.closest('table');
  els.footnote = document.querySelector('.footnote');
}

// ==========================================================================
// Color Theme (Dark mode, professional)
// ==========================================================================

function applyTheme() {
  const root = document.documentElement;

  root.style.setProperty('--color-bg', token.bg);
  root.style.setProperty('--color-surface', token.surface);
  root.style.setProperty('--color-primary', token.primary);
  root.style.setProperty('--color-secondary', token.secondary);
  root.style.setProperty('--color-on-primary', token.onPrimary);
  root.style.setProperty('--color-on-surface', token.onSurface);
  root.style.setProperty('--color-muted', token.muted);
  root.style.setProperty('--color-border', token.border);
  root.style.setProperty('--radius-sm', token.radiusSm);
  root.style.setProperty('--radius-md', token.radiusMd);
  root.style.setProperty('--shadow-sm', token.shadowSm);
  root.style.setProperty('--shadow-md', token.shadowMd);
  root.style.setProperty('--font-family', token.fontFamily);
  root.style.setProperty('--font-size-xs', token.fontSizeXs);
  root.style.setProperty('--font-size-sm', token.fontSizeSm);
  root.style.setProperty('--font-size-md', token.fontSizeMd);
  root.style.setProperty('--font-size-lg', token.fontSizeLg);
  root.style.setProperty('--font-size-lg2', token.fontSizeLg2);
  root.style.setProperty('--font-weight-normal', token.fontWeightNormal);
  root.style.setProperty('--font-weight-medium', token.fontWeightMedium);
  root.style.setProperty('--space-xs', token.spaceXs);
  root.style.setProperty('--space-sm', token.spaceSm);
  root.style.setProperty('--space-md', token.spaceMd);
  root.style.setProperty('--space-lg', token.spaceLg);
  root.style.setProperty('--space-lg2', token.spaceLg2);
  root.style.setProperty('--transition-fast', token.transitionFast);
  root.style.setProperty('--transition-normal', token.transitionNormal);
}

// ==========================================================================
// UI Classes and Helpers
// ==========================================================================

// Tooltip / toast system
function toast(message, kind = 'info', ms = 4000) {
  // Limit to 3 visible toasts at once
  while (els.toasts.children.length >= 3) els.toasts.firstElementChild.remove();

  const node = document.createElement('div');
  node.className = `toast toast-${kind}`;
  node.setAttribute('role', 'status');
  node.setAttribute('aria-live', 'polite');
  node.textContent = message;
  els.toasts.appendChild(node);

  setTimeout(() => {
    node.classList.add('toast-out');
    setTimeout(() => node.remove(), 220);
  }, ms);
}

// Format time ago
function agoText(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return 'never';
  const age = Math.max(0, Date.now() - t);
  if (age < 60_000) return 'just now';
  if (age < 3_600_000) return `${Math.floor(age / 60_000)}m ago`;
  if (age < 86_400_000) return `${Math.floor(age / 3_600_000)}h ago`;
  return `${Math.floor(age / 86_400_000)}d ago`;
}

// Verified status badge
function verifiedInfo(iso) {
  if (!iso) return { cls: 'v-none', text: 'never' };
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return { cls: 'v-none', text: 'never' };
  const age = Date.now() - t;
  const cls = age < 3_600_000 ? 'v-ok' : age < 6 * 3_600_000 ? 'v-warn' : 'v-stale';
  return { cls, text: agoText(iso) };
}

// Number formatting
function fmt(n) {
  return Number(n || 0).toLocaleString();
}

// Escape HTML
function esc(value) {
  return String(value).replace(/[&<>"]/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
  }[c]));
}

// ==========================================================================
// State
// ==========================================================================

const state = {
  page: 1,
  pageSize: 20,
  totalPages: 1,
  total: 0,
  search: '',
  length: '',
  platform: 'roblox',
  rows: [],
  loading: false,
};

// Platform config with visual design
const PLATFORM_CONFIG = {
  roblox: {
    name: 'Roblox',
    icon: '🎮',
    color: 'var(--color-primary)',
  },
  discord: {
    name: 'Discord',
    icon: '💬',
    color: 'var(--color-secondary)',
  },
  instagram: {
    name: 'Instagram',
    icon: '📸',
    color: '#e4405f', // Instagram purple-pink
  },
};

// ==========================================================================
// UI Rendering
// ==========================================================================

function updatePlatformUI(platform) {
  state.platform = platform;
  const cfg = PLATFORM_CONFIG[platform];
  els.platformName.textContent = cfg.name;

  // Update status select
  const statusSelect = els.status;
  statusSelect.innerHTML = state.platform === 'roblox'
    ? `<option value="available" selected>Available</option>
       <option value="taken">Taken</option>
       <option value="invalid">Invalid</option>
       <option value="unchecked" hidden>Pending scan</option>`
    : `<option value="manual" selected>Manual</option>
       <option value="unchecked" hidden>Pending scan</option>`;

  // Show/hide manual check button
  els.checkManualBtn.style.display = state.platform !== 'roblox' ? 'inline-block' : 'none';
  els.manualUrl.href = state.platform === 'discord'
    ? 'https://discord.com/@'
    : state.platform === 'instagram'
      ? 'https://www.instagram.com/accounts/edit/profile/'
      : '#';
  els.manualInstructions.textContent = state.platform === 'discord'
    ? 'Open the Discord URL above, enter the username. Mark as "I verified: available" or "taken" in the app.'
    : state.platform === 'instagram'
      ? 'Open the Instagram URL above, go to Profile → Edit Profile, enter the username. Mark as "I verified: available" or "taken" in the app.'
      : '';

  load();
}

function render(data) {
  const items = data.items || [];
  els.rows.innerHTML = items.length
    ? items.map(rowHtml).join('')
    : emptyHtml();

  updatePager(data);
}

function rowHtml(item) {
  const verified = verifiedInfo(item.last_checked);
  const rarity = Math.max(0, Math.min(100, Number(item.rarity_score) || 0));
  const tag =
    item.status !== 'available'
      ? `<span class="tag" style="background:var(--color-${item.status});color:var(--color-on-surface)">${esc(item.status)}</span>`
      : '';

  const platformBadge = `<span class="platform-badge" style="color:${PLATFORM_CONFIG[state.platform].color}">${esc(
    PLATFORM_CONFIG[state.platform].name
  )}</span>`;

  return `
    <tr data-username="${esc(item.username)}">
      <td>
        <div class="user-cell">
          <span class="uname">${esc(item.username)}</span>${platformBadge}${tag}
        </div>
      </td>
      <td class="num col-len">${item.length}</td>
      <td class="col-rarity">
        <div class="rarity">
          <span class="rarity-track"><span class="rarity-fill" style="width:${Math.max(2, rarity)}%"></span></span>
          <span class="rarity-num">${Math.round(rarity)}</span>
        </div>
      </td>
      <td>
        <span class="verified ${verified.cls}" data-last-checked="${esc(item.last_checked || '')}"
          title="${item.last_checked ? esc(new Date(item.last_checked).toLocaleString()) : 'not checked yet'}">${verified.text}</span>
      </td>
      <td>
        <div class="actions">
          <button class="btn btn-ghost btn-xs" type="button" data-act="verify">Verify</button>
          <button class="btn btn-xs" type="button" data-act="copy">Copy</button>
        </div>
      </td>
    </tr>`;
}

function emptyHtml() {
  const views = {
    available:
      'No available names confirmed yet. The scanner is still working through the queue — switch "Show" to "Pending scan" to watch progress, or verify a name yourself.',
    unchecked:
      'Nothing pending here. Every name in this range has been checked.',
    taken: 'No taken names match these filters.',
    invalid: 'No invalid names match these filters.',
    search: 'No names match that search.',
    manual: 'No names match these filters. Use "Check manually" to verify names on the platform directly.',
  };
  const body = state.search
    ? views[state.platform] || views.available
    : views[state.status] || views.available;
  return `<tr><td colspan="5" class="empty"><strong>Nothing to show</strong>${esc(body)}</td></tr>`;
}

function updatePager(data) {
  const start = state.total === 0 ? 0 : (state.page - 1) * state.pageSize + 1;
  const end = Math.min(state.page * state.pageSize, state.total);
  els.range.textContent = state.total
    ? `${fmt(start)}–${fmt(end)} of ${fmt(state.total)} names`
    : 'No results';
  els.pageLabel.textContent = `Page ${state.page} of ${state.totalPages}`;
  els.prev.disabled = state.page <= 1;
  els.next.disabled = state.page >= state.totalPages;
}

// ==========================================================================
// API Helpers
// ==========================================================================

const fmt2 = (n) => Number(n || 0).toLocaleString();
function messageFor(res, data) {
  if (res.status === 0) return 'Cannot reach the scanner. Is the server running?';
  if (data && data.reason === 'cooldown' && data.error) return data.error;
  if (res.status === 429) {
    if (data && data.reason === 'ip_rate_limit') {
      return 'Too many checks from this network — wait a minute and try again.';
    }
    if (data && data.reason === 'roblox_rate_limited') {
      return 'Roblox rate limited the check. The scanner is backing off.';
    }
    return (data && data.error) || 'Rate limited. Try again shortly.';
  }
  if (res.status === 503) return 'The scanner is paused after upstream errors. Try again shortly.';
  if (res.status === 504) return 'That check took too long. Try again.';
  if (res.status === 502) return 'Roblox did not return a usable answer. Try again.';
  if (data && data.error) return data.error;
  return `Request failed (HTTP ${res.status}).`;
}

async function api(path, options) {
  try {
    const res = await fetch(path, options);
    const data = await res.json().catch(() => null);
    return { res, data };
  } catch (err) {
    return { res: { ok: false, status: 0 }, data: null, error: err };
  }
}

// ==========================================================================
// Platform Actions
// ==========================================================================

async function verifyRow(username, btn) {
  if (btn) btn.disabled = true;
  try {
    const { res, data } = await api(`/api/verify/${encodeURIComponent(username)}`, {
      method: 'POST',
    });

    if (!res.ok || !data) {
      toast(messageFor(res, data), res.status === 429 ? 'warn' : 'err');
      return null;
    }

    if (data.status === state.status) {
      updateRow(data);
      toast(`@${username} is ${data.status} · verified just now`, 'ok');
    } else {
      removeRow(username);
      toast(
        data.status === 'available'
          ? `@${username} is now available — refresh to see it.`
          : `@${username} is no longer available (${data.status}).`,
        data.status === 'available' ? 'ok' : 'warn'
      );
    }
    refreshProgress();
    return data;
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function copyRow(username, btn) {
  const original = btn ? btn.textContent : 'Copy';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Checking…';
  }

  try {
    const { res, data } = await api(`/api/verify/${encodeURIComponent(username)}`, {
      method: 'POST',
    });

    if (!res.ok || !data) {
      toast(messageFor(res, data), res.status === 429 ? 'warn' : 'err');
      return;
    }

    if (data.status !== 'available') {
      if (data.status === state.status) updateRow(data);
      else removeRow(username);
      toast(`'${username}' was just ${data.status} — nothing copied.`, 'warn', 6000);
      return;
    }

    if (data.status === state.status) updateRow(data);
    else removeRow(username);

    const copied = await copyText(username);
    if (copied) {
      toast(`Verified available ✓ — '${username}' copied to clipboard.`, 'ok');
    } else {
      toast(`'${username}' is available, but the clipboard was blocked.`, 'warn');
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = original;
    }
    refreshProgress();
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

async function reverifyPage() {
  const names = state.rows.slice(0, 25).map((row) => row.username);
  if (!names.length) {
    toast('Nothing on this page to verify.', 'warn');
    return;
  }

  els.reverify.disabled = true;
  let still = 0;
  let gone = 0;
  let skipped = 0;

  try {
    for (let i = 0; i < names.length; i += 1) {
      els.reverify.textContent = `Verifying ${i + 1}/${names.length}…`;
      const { res, data } = await api(`/api/verify/${encodeURIComponent(names[i])}`, {
        method: 'POST',
      });

      if (res.ok && data) {
        if (data.status === 'available') still += 1;
        else gone += 1;

        if (data.status === state.status) updateRow(data);
        else removeRow(names[i]);
      } else {
        skipped += 1;
        if (res.status === 429 && data && data.reason === 'ip_rate_limit') {
          toast('Stopped: per-IP verification limit reached.', 'warn');
          break;
        }
        if (res.status === 503 || res.status === 502) {
          toast(messageFor(res, data), 'warn');
          break;
        }
      }
    }
  } finally {
    els.reverify.disabled = false;
    els.reverify.textContent = 'Re-verify visible page';
    refreshProgress();
  }

  const checked = still + gone;
  const parts = [`${still} still available`];
  if (gone) parts.push(`${gone} no longer available`);
  if (skipped) parts.push(`${skipped} skipped`);

  toast(
    `Re-checked ${checked}/${names.length}: ${parts.join(', ')}.`,
    gone ? 'warn' : 'ok',
    6000
  );
}

// ==========================================================================
// Manual Check Flow
// ==========================================================================

async function manualCheck() {
  if (!state.username) {
    toast('No username specified.', 'warn');
    return;
  }

  const copied = await copyText(state.username);
  if (copied) {
    toast(`'${state.username}' copied to clipboard.`, 'ok');
  } else {
    toast(`'${state.username}' — clipboard blocked.`, 'warn');
  }

  const platform = state.platform;
  const url = PLATFORM_CONFIG[platform]
    ? (platform === 'discord'
        ? 'https://discord.com/@'
        : platform === 'instagram'
          ? 'https://www.instagram.com/accounts/edit/profile/'
          : '#')
    : '#';

  if (url && url !== '#') {
    window.open(url, '_blank');
    toast(`Open the link above to verify '${state.username}' on ${PLATFORM_CONFIG[platform].name}.`, 'info');
  } else {
    toast('No manual check URL configured for this platform.', 'warn');
  }
}

// ==========================================================================
// Event Delegation
// ==========================================================================

els.rows.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-act]');
  if (!btn) return;

  const tr = btn.closest('tr[data-username]');
  if (!tr) return;

  const username = tr.dataset.username;
  if (btn.dataset.act === 'verify') verifyRow(username, btn);
  else if (btn.dataset.act === 'copy') copyRow(username, btn);
});

// Platform selector
els.platformSelector.addEventListener('change', (e) => updatePlatformUI(e.target.value));
els.platformSelector2.addEventListener('change', (e) => updatePlatformUI(e.target.value));

// Search
els.search.addEventListener('input', () => {
  clearTimeout(window.searchTimer);
  window.searchTimer = setTimeout(() => {
    state.search = els.search.value.trim();
    state.page = 1;
    load();
  }, 300);
});

// Length filter
els.length.addEventListener('change', () => {
  const val = els.length.value;
  if (val !== '' && val !== '3' && val !== '4') {
    els.length.value = '';
    state.length = '';
  } else {
    state.length = val;
  }
  state.page = 1;
  load();
});

// Status filter
els.status.addEventListener('change', () => {
  state.status = els.status.value;
  state.page = 1;
  load();
  refreshProgress();
});

// Sort
els.sort.addEventListener('change', () => {
  state.sort = els.sort.value;
  state.page = 1;
  load();
});

// Pagination
els.prev.addEventListener('click', () => {
  if (state.page > 1) {
    state.page -= 1;
    load();
  }
});

els.next.addEventListener('click', () => {
  if (state.page < state.totalPages) {
    state.page += 1;
    load();
  }
});

// Manual check button
els.checkManualBtn.addEventListener('click', manualCheck);

// ==========================================================================
// Progress & Timestamps
// ==========================================================================

function refreshProgress() {
  const { res, data } = await api('/api/progress');
  if (res.ok && data) {
    // Update scan progress
    const percent = Math.max(0, Math.min(100, Number(data.scan_percent) || 0));
    els.scanPercent.textContent = `${percent.toFixed(percent < 10 ? 1 : 0)}%`;
    els.scanBar.style.width = `${percent}%`;
    els.scanProgressbar.setAttribute('aria-valuenow', String(percent));

    // Update stats
    els.statChecked.textContent = fmt2(data.checked);
    els.statTotal.textContent = `of ${fmt2(data.total)}`;
    els.statAvailable.textContent = fmt2(data.status_counts?.available);
    els.statTaken.textContent = fmt2(data.status_counts?.taken);
    els.statInvalid.textContent = fmt2(data.status_counts?.invalid);
    els.statPending.textContent = fmt2(data.status_counts?.unchecked);

    // Last re-verification
    if (data.last_full_cycle_at) {
      els.cycleLast.textContent = agoText(data.last_full_cycle_at);
      els.cycleLast.title = new Date(data.last_full_cycle_at).toLocaleString();
    } else {
      els.cycleLast.textContent = 'never (cycle in progress)';
      els.cycleLast.title = '';
    }

    // Seed progress
    const seeding = data.seeding || {};
    if (seeding.state === 'running') {
      els.seedRow.hidden = false;
      const seedPercent = Number(seeding.percent) || 0;
      els.seedBar.style.width = `${seedPercent}%`;
      els.seedPct.textContent = `${seedPercent.toFixed(0)}%`;
      els.seedLabel.textContent = `Indexing names — ${fmt2(seeding.processed)} of ${fmt2(seeding.expected)}`;
    } else {
      els.seedRow.hidden = true;
    }
  }
}

// Refresh timestamps periodically
function refreshTimestamps() {
  // Update verified badges on visible rows
  document.querySelectorAll('.verified').forEach((el) => {
    const lastChecked = el.dataset.lastChecked;
    if (lastChecked) {
      const info = verifiedInfo(lastChecked);
      el.className = `verified ${info.cls}`;
      el.textContent = info.text;
      el.title = new Date(lastChecked).toLocaleString();
    }
  });
}

// Update timestamps when page becomes visible
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    refreshProgress();
    refreshTimestamps();
  }
});

// Initial load
initElements();
applyTheme();
refreshProgress();
load();