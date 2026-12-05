'use strict';

const $ = (id) => document.getElementById(id);

const els = {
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
  toasts: $('toasts'),
};

const state = {
  page: 1,
  pageSize: 20,
  totalPages: 1,
  total: 0,
  search: '',
  length: '',
  status: 'available',
  sort: 'rarity',
  rows: [],
  loading: false,
};

const fmt = (n) => Number(n || 0).toLocaleString();
const esc = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));

/* ------------------------------------------------------------------ */
/* Small UI helpers                                                    */
/* ------------------------------------------------------------------ */

function toast(message, kind = 'info', ms = 4500) {
  while (els.toasts.children.length >= 4) els.toasts.firstElementChild.remove();

  const node = document.createElement('div');
  node.className = `toast toast-${kind}`;
  node.textContent = message;
  els.toasts.appendChild(node);

  setTimeout(() => {
    node.classList.add('toast-out');
    setTimeout(() => node.remove(), 220);
  }, ms);
}

function agoText(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return 'never';
  const age = Math.max(0, Date.now() - t);
  if (age < 60_000) return 'just now';
  if (age < 3_600_000) return `${Math.floor(age / 60_000)}m ago`;
  if (age < 86_400_000) return `${Math.floor(age / 3_600_000)}h ago`;
  return `${Math.floor(age / 86_400_000)}d ago`;
}

function verifiedInfo(iso) {
  if (!iso) return { cls: 'v-none', text: 'never' };
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return { cls: 'v-none', text: 'never' };
  const age = Date.now() - t;
  const cls = age < 3_600_000 ? 'v-ok' : age < 6 * 3_600_000 ? 'v-warn' : 'v-stale';
  return { cls, text: agoText(iso) };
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
  if (res.status === 503) {
    return 'The scanner is paused after upstream errors. Try again shortly.';
  }
  if (res.status === 504) return 'That check took too long. Try again.';
  if (res.status === 502) return 'Roblox did not return a usable answer. Try again.';
  if (data && data.error) return data.error;
  return `Request failed (HTTP ${res.status}).`;
}

/* ------------------------------------------------------------------ */
/* Table rendering                                                     */
/* ------------------------------------------------------------------ */

function rowHtml(item) {
  const verified = verifiedInfo(item.last_checked);
  const rarity = Math.max(0, Math.min(100, Number(item.rarity_score) || 0));
  const tag =
    item.status !== 'available'
      ? `<span class="tag tag-${esc(item.status)}">${esc(item.status)}</span>`
      : '';

  return `
    <tr data-username="${esc(item.username)}">
      <td>
        <div class="user-cell">
          <span class="uname">${esc(item.username)}</span>${tag}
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
      'No available names confirmed yet. The scanner is still working through the queue — switch “Show” to “Pending scan” to watch progress, or verify a name yourself.',
    unchecked: 'Nothing pending here. Every name in this range has been checked.',
    taken: 'No taken names match these filters.',
    invalid: 'No invalid names match these filters.',
    search: 'No names match that search.',
  };
  const body = state.search ? views.search : views[state.status] || views.available;
  return `<tr><td colspan="5" class="empty"><strong>Nothing to show</strong>${esc(body)}</td></tr>`;
}

function updatePager() {
  const start = state.total === 0 ? 0 : (state.page - 1) * state.pageSize + 1;
  const end = Math.min(state.page * state.pageSize, state.total);
  els.range.textContent = state.total
    ? `${fmt(start)}–${fmt(end)} of ${fmt(state.total)} names`
    : 'No results';
  els.pageLabel.textContent = `Page ${state.page} of ${state.totalPages}`;
  els.prev.disabled = state.page <= 1;
  els.next.disabled = state.page >= state.totalPages;
}

function render(data) {
  state.rows = data.items || [];
  state.total = data.total || 0;
  state.page = data.page || 1;
  state.totalPages = data.total_pages || 1;

  els.rows.innerHTML = state.rows.length
    ? state.rows.map(rowHtml).join('')
    : emptyHtml();

  updatePager();
}

async function load() {
  if (state.loading) return;
  state.loading = true;

  const params = new URLSearchParams({
    status: state.status,
    page: String(state.page),
    page_size: String(state.pageSize),
    sort: state.sort,
  });
  if (state.search) params.set('search', state.search);
  if (state.length) params.set('length', state.length);

  els.rows.innerHTML = '<tr><td colspan="5" class="empty">Loading…</td></tr>';

  try {
    const { res, data } = await api(`/api/usernames?${params.toString()}`);
    if (!res.ok || !data) {
      els.rows.innerHTML =
        '<tr><td colspan="5" class="empty"><strong>Could not load names</strong>Check that the server is running, then retry.</td></tr>';
      return;
    }
    render(data);
  } finally {
    state.loading = false;
  }
}

/* ------------------------------------------------------------------ */
/* Row mutations                                                       */
/* ------------------------------------------------------------------ */

function findRow(username) {
  return els.rows.querySelector(`tr[data-username="${username}"]`);
}

function updateRow(data) {
  const tr = findRow(data.username);
  if (!tr) return;

  const cell = tr.querySelector('.user-cell');
  cell.querySelectorAll('.tag').forEach((tag) => tag.remove());
  if (data.status && data.status !== 'available') {
    const tag = document.createElement('span');
    tag.className = `tag tag-${data.status}`;
    tag.textContent = data.status;
    cell.appendChild(tag);
  }

  const verified = verifiedInfo(data.last_checked);
  const span = tr.querySelector('.verified');
  span.className = `verified ${verified.cls}`;
  span.textContent = verified.text;
  span.dataset.lastChecked = data.last_checked || '';
  span.title = data.last_checked
    ? new Date(data.last_checked).toLocaleString()
    : 'not checked yet';

  const cached = state.rows.find((row) => row.username === data.username);
  if (cached) {
    cached.status = data.status;
    cached.last_checked = data.last_checked;
    cached.check_count = data.check_count;
  }
}

function removeRow(username) {
  const tr = findRow(username);
  if (!tr) return;

  tr.remove();
  state.rows = state.rows.filter((row) => row.username !== username);
  state.total = Math.max(0, state.total - 1);
  updatePager();

  const remaining = els.rows.querySelectorAll('tr[data-username]').length;
  if (remaining === 0) {
    state.page = 1;
    load();
  }
}

function refreshTimestamps() {
  els.rows.querySelectorAll('.verified').forEach((span) => {
    const info = verifiedInfo(span.dataset.lastChecked || null);
    span.className = `verified ${info.cls}`;
    span.textContent = info.text;
  });
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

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
  } catch {
    /* fall through to the legacy path */
  }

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

/* ------------------------------------------------------------------ */
/* Progress                                                            */
/* ------------------------------------------------------------------ */

const PILL_CLASS = {
  checking: 'checking',
  idle: 'idle',
  backoff: 'backoff',
  paused: 'paused',
  stopped: 'paused',
  starting: 'idle',
};

const PILL_TEXT = {
  checking: 'scanning',
  idle: 'waiting for work',
  backoff: 'backing off',
  paused: 'paused',
  stopped: 'stopped',
  starting: 'starting',
};

function setPill(worker) {
  const mode = worker && worker.state ? worker.state : 'starting';
  const cls = PILL_CLASS[mode] || 'idle';
  const label = PILL_TEXT[mode] || mode;

  const detail = [];
  if (worker) {
    if (worker.queued) detail.push(`${worker.queued} queued`);
    if (worker.last_check) {
      detail.push(`last: @${worker.last_check.username} ${worker.last_check.status}`);
    }
    if (worker.last_error && (mode === 'paused' || mode === 'backoff')) {
      detail.push(`error: ${worker.last_error.message}`);
    }
  }

  els.workerPill.className = `pill pill-${cls}`;
  els.workerPill.innerHTML = `<i></i><span>${esc(label)}</span>`;
  els.workerPill.title = detail.join(' · ') || label;
}

function applyProgress(p) {
  const counts = p.status_counts || {};

  els.statChecked.textContent = fmt(p.checked);
  els.statTotal.textContent = `of ${fmt(p.total)}`;
  els.statAvailable.textContent = fmt(counts.available);
  els.statTaken.textContent = fmt(counts.taken);
  els.statInvalid.textContent = fmt(counts.invalid);
  els.statPending.textContent = fmt(counts.unchecked);

  const percent = Math.max(0, Math.min(100, Number(p.scan_percent) || 0));
  els.scanPercent.textContent = `${percent.toFixed(percent < 10 ? 1 : 0)}%`;
  els.scanBar.style.width = `${percent}%`;
  els.scanProgressbar.setAttribute('aria-valuenow', String(percent));

  if (p.last_full_cycle_at) {
    els.cycleLast.textContent = agoText(p.last_full_cycle_at);
    els.cycleLast.title = new Date(p.last_full_cycle_at).toLocaleString();
  } else {
    els.cycleLast.textContent = 'never (cycle in progress)';
    els.cycleLast.title = '';
  }

  const seeding = p.seeding || {};
  if (seeding.state === 'running') {
    els.seedRow.hidden = false;
    const seedPercent = Number(seeding.percent) || 0;
    els.seedBar.style.width = `${seedPercent}%`;
    els.seedPct.textContent = `${seedPercent.toFixed(0)}%`;
    els.seedLabel.textContent = `Indexing names — ${fmt(seeding.processed)} of ${fmt(seeding.expected)}`;
  } else {
    els.seedRow.hidden = true;
  }

  setPill(p.worker);
}

async function refreshProgress() {
  const { res, data } = await api('/api/progress');
  if (res.ok && data) applyProgress(data);
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

els.rows.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-act]');
  if (!btn) return;

  const tr = btn.closest('tr[data-username]');
  if (!tr) return;

  const username = tr.dataset.username;
  if (btn.dataset.act === 'verify') verifyRow(username, btn);
  else if (btn.dataset.act === 'copy') copyRow(username, btn);
});

els.reverify.addEventListener('click', reverifyPage);

let searchTimer = null;
els.search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.search = els.search.value.trim();
    state.page = 1;
    load();
  }, 300);
});

els.length.addEventListener('change', () => {
  state.length = els.length.value;
  state.page = 1;
  load();
});

els.status.addEventListener('change', () => {
  state.status = els.status.value;
  state.page = 1;
  load();
  refreshProgress();
});

els.sort.addEventListener('change', () => {
  state.sort = els.sort.value;
  state.page = 1;
  load();
});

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

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

refreshProgress();
load();

setInterval(() => {
  if (!document.hidden) refreshProgress();
}, 5000);

setInterval(refreshTimestamps, 15000);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    refreshProgress();
    refreshTimestamps();
  }
});
