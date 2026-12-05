'use strict';

const config = require('./config');
const db = require('./db');
const logger = require('./logger');
const { checkUsername } = require('./roblox');
const seed = require('./seed');
const { ALPHABET } = require('./username');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const state = {
  running: false,
  stopping: false,
  paused: false,
  pausedUntil: 0,
  mode: 'starting', // starting | idle | checking | backoff | paused | stopped
  consecutiveErrors: 0,
  backoffAttempt: 0,
  backoffUntil: 0,
  lastRequestAt: 0,
  lastError: null,
  lastCheck: null,
  requests: 0,
  startedAt: null,
};

const liveQueue = [];
const liveByUser = new Map();
const skipUntil = new Map();
// Separate cursors per length, alternated, so the (fully claimed) 3-character
// space cannot hold the 4-character space back for hours.
const uncheckedCursor = { 3: '', 4: '' };
let uncheckedTurn = 3;
let loopPromise = null;

const cycleCache = { at: 0, value: null };
const CYCLE_CACHE_MS = 2500;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function isSkipped(username) {
  const until = skipUntil.get(username);
  if (!until) return false;
  if (until <= Date.now()) {
    skipUntil.delete(username);
    return false;
  }
  return true;
}

function pruneSkips() {
  if (skipUntil.size < 1000) return;
  const now = Date.now();
  for (const [name, until] of skipUntil) {
    if (until <= now) skipUntil.delete(name);
  }
}

function pauseQueue(reason) {
  state.paused = true;
  state.pausedUntil = Date.now() + config.errorCooldownMs;
  state.mode = 'paused';
  logger.warn(
    `queue paused for ${Math.round(config.errorCooldownMs / 1000)}s after ` +
      `${state.consecutiveErrors} consecutive failures (${reason})`
  );
}

function unpauseQueue() {
  state.paused = false;
  state.pausedUntil = 0;
  state.consecutiveErrors = 0;
  state.backoffAttempt = 0;
  state.backoffUntil = 0;
  state.mode = 'idle';
  logger.info('queue resumed');
}

async function waitForSlot() {
  const wait = state.lastRequestAt + config.rateLimitMs - Date.now();
  if (wait > 0) await sleep(wait);
}

/* ------------------------------------------------------------------ */
/* Check execution                                                     */
/* ------------------------------------------------------------------ */

function isDefinitive(result) {
  return result === 'available' || result === 'taken' || result === 'invalid';
}

/**
 * One check, with the global 1 req/s spacing plus retry/backoff for 429s and
 * transport errors. The worker is the only caller, so spacing is global.
 */
async function performCheck(username) {
  let attempt = 0;

  for (;;) {
    if (state.stopping) {
      return { result: 'error', message: 'worker stopping' };
    }

    await waitForSlot();
    state.lastRequestAt = Date.now();
    state.requests += 1;
    state.mode = 'checking';

    const outcome = await checkUsername(username);

    if (isDefinitive(outcome.result)) {
      state.consecutiveErrors = 0;
      state.backoffAttempt = 0;
      state.backoffUntil = 0;
      state.lastCheck = { username, result: outcome.result, at: Date.now() };
      return outcome;
    }

    state.consecutiveErrors += 1;
    state.lastError = {
      at: Date.now(),
      username,
      result: outcome.result,
      message: outcome.message || outcome.result,
    };

    attempt += 1;
    const exponential = Math.min(
      config.backoffBaseMs * 2 ** Math.max(0, attempt - 1),
      config.backoffMaxMs
    );
    const delay = Math.max(exponential, outcome.retryAfterMs || 0);

    state.backoffAttempt = attempt;
    state.backoffUntil = Date.now() + delay;
    state.mode = 'backoff';

    logger.warn(
      `check ${username} failed (${outcome.result}: ${outcome.message || 'unknown'}), ` +
        `attempt ${attempt}/${config.maxRetries}, waiting ${delay}ms`
    );

    if (state.consecutiveErrors >= config.maxConsecutiveErrors) {
      pauseQueue(outcome.result);
    }

    if (attempt > config.maxRetries || state.paused || state.stopping) {
      return outcome;
    }

    await sleep(delay);
  }
}

/* ------------------------------------------------------------------ */
/* Job selection                                                       */
/* ------------------------------------------------------------------ */

function takeLive() {
  while (liveQueue.length) {
    const job = liveQueue.shift();
    // A timed-out job is removed from the queue and from liveByUser already.
    if (!liveByUser.has(job.username)) continue;
    liveByUser.delete(job.username);
    if (job.timer) clearTimeout(job.timer);
    state.liveQueued = liveQueue.length;
    return job;
  }
  state.liveQueued = 0;
  return null;
}

function pickFirst(candidates) {
  for (const name of candidates) {
    if (!isSkipped(name)) return name;
  }
  return null;
}

function nextUnchecked() {
  for (let i = 0; i < 2; i += 1) {
    const length = uncheckedTurn;
    uncheckedTurn = length === 3 ? 4 : 3;

    const rows = db.uncheckedAfter(length, uncheckedCursor[length], 12);
    if (!rows.length) {
      // End of this length: wrap so names inserted later are picked up.
      uncheckedCursor[length] = '';
      continue;
    }

    uncheckedCursor[length] = rows[rows.length - 1];

    const name = pickFirst(rows);
    if (name) {
      // Resume right after the name actually checked, not the whole batch.
      uncheckedCursor[length] = name;
      return { username: name, kind: 'unchecked' };
    }
  }
  return null;
}

function nextDbJob() {
  const now = Date.now();

  const available = pickFirst(
    db.dueAvailable(now - config.availableRecheckMs, 12)
  );
  if (available) return { username: available, kind: 'available' };

  const unchecked = nextUnchecked();
  if (unchecked) return unchecked;

  const taken = pickFirst(db.dueTaken(now - config.takenRecheckMs, 12));
  if (taken) return { username: taken, kind: 'taken' };

  return null;
}

/* ------------------------------------------------------------------ */
/* Applying results                                                    */
/* ------------------------------------------------------------------ */

function applyDefinitive(username, result) {
  const applied = db.applyCheck(username, result);
  if (applied && applied.changed) {
    logger.info(
      `flip ${username}: ${applied.previousStatus} -> ${result} ` +
        `(check #${applied.checkCount})`
    );
  }
  return applied;
}

function settleLive(job, outcome) {
  let applied = null;
  if (isDefinitive(outcome.result)) {
    applied = applyDefinitive(job.username, outcome.result);
  } else {
    skipUntil.set(job.username, Date.now() + config.failureSkipMs);
    pruneSkips();
  }
  job.resolve({ done: true, outcome, applied });
}

/* ------------------------------------------------------------------ */
/* Main loop                                                           */
/* ------------------------------------------------------------------ */

async function runLoop() {
  state.running = true;
  state.startedAt = Date.now();
  state.mode = 'idle';
  logger.info(
    `worker started (rate limit ${config.rateLimitMs}ms/request, ` +
      `available recheck ${Math.round(config.availableRecheckMs / 60000)}min, ` +
      `taken recheck ${Math.round(config.takenRecheckMs / 3600000)}h)`
  );

  try {
    while (!state.stopping) {
      const live = takeLive();
      if (live) {
        const outcome = await performCheck(live.username);
        settleLive(live, outcome);
        continue;
      }

      if (state.paused) {
        if (Date.now() < state.pausedUntil) {
          state.mode = 'paused';
          await sleep(1000);
          continue;
        }
        unpauseQueue();
      }

      const job = nextDbJob();
      if (!job) {
        state.mode = 'idle';
        await sleep(config.idleSleepMs);
        continue;
      }

      const outcome = await performCheck(job.username);
      if (isDefinitive(outcome.result)) {
        applyDefinitive(job.username, outcome.result);
      } else {
        skipUntil.set(job.username, Date.now() + config.failureSkipMs);
        pruneSkips();
      }
    }
  } catch (err) {
    logger.error('worker loop crashed', err);
    state.mode = 'stopped';
  } finally {
    state.running = false;
    if (state.mode !== 'stopped') state.mode = 'stopped';
    for (const job of liveQueue.splice(0)) {
      job.resolve({ done: false, reason: 'stopped' });
    }
    liveByUser.clear();
    state.liveQueued = 0;
  }
}

function start() {
  if (loopPromise) return loopPromise;
  loopPromise = runLoop();
  return loopPromise;
}

/** Queue a user-triggered check. Resolves with { done, outcome|reason }. */
function enqueueLive(username) {
  if (!state.running) {
    return Promise.resolve({ done: false, reason: 'stopped' });
  }
  if (state.paused) {
    return Promise.resolve({ done: false, reason: 'paused' });
  }
  if (liveQueue.length >= 500) {
    return Promise.resolve({ done: false, reason: 'busy' });
  }

  const existing = liveByUser.get(username);
  if (existing) return existing.promise;

  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });

  const job = { username, promise, resolve, timer: null };
  job.timer = setTimeout(() => {
    const index = liveQueue.indexOf(job);
    if (index !== -1) liveQueue.splice(index, 1);
    if (liveByUser.get(username) === job) liveByUser.delete(username);
    state.liveQueued = liveQueue.length;
    resolve({ done: false, reason: 'timeout' });
  }, config.liveTimeoutMs);
  if (job.timer.unref) job.timer.unref();

  liveQueue.push(job);
  liveByUser.set(username, job);
  state.liveQueued = liveQueue.length;

  return promise;
}

function isPaused() {
  return state.paused;
}

function pauseRemainingMs() {
  return Math.max(0, state.pausedUntil - Date.now());
}

/* ------------------------------------------------------------------ */
/* Progress snapshot                                                   */
/* ------------------------------------------------------------------ */

function cycleSnapshot() {
  const now = Date.now();
  if (cycleCache.value && now - cycleCache.at < CYCLE_CACHE_MS) {
    return cycleCache.value;
  }

  const { counts, total } = db.statusCounts();
  const checked = total - counts.unchecked;

  let cycleStart = Number(db.getMeta('cycle_started_at') || 0);
  if (!cycleStart) {
    cycleStart = now;
    db.setMeta('cycle_started_at', cycleStart);
  }

  let stale = total ? db.staleCount(cycleStart) : 0;
  let lastFull = Number(db.getMeta('last_full_cycle_at') || 0) || null;

  // A cycle is complete when no row is older than the current cycle window.
  if (total > 0 && stale === 0 && checked > 0) {
    lastFull = now;
    db.setMeta('last_full_cycle_at', now);
    db.setMeta('cycle_started_at', now);
    cycleStart = now;
    stale = db.staleCount(cycleStart);
    logger.info('full re-verification cycle completed');
  }

  const value = {
    counts,
    total,
    checked,
    scanPercent: total ? Math.round((checked / total) * 1000) / 10 : 0,
    cycle: {
      startedAt: cycleStart,
      lastCompletedAt: lastFull,
      remaining: stale,
      percent: total ? Math.round(((total - stale) / total) * 1000) / 10 : 0,
    },
  };

  cycleCache.at = now;
  cycleCache.value = value;
  return value;
}

function progress() {
  const cycle = cycleSnapshot();
  const seedInfo = seed.snapshot();

  let mode = state.mode;
  if (state.stopping) mode = 'stopped';
  else if (state.paused) mode = 'paused';
  else if (state.backoffUntil > Date.now()) mode = 'backoff';
  else if (state.mode === 'starting') mode = 'idle';

  return {
    ok: true,
    status_counts: cycle.counts,
    total: cycle.total,
    checked: cycle.checked,
    scan_percent: cycle.scanPercent,
    pending: cycle.counts.unchecked,
    last_full_cycle_at: cycle.cycle.lastCompletedAt
      ? new Date(cycle.cycle.lastCompletedAt).toISOString()
      : null,
    cycle: {
      started_at: new Date(cycle.cycle.startedAt).toISOString(),
      last_completed_at: cycle.cycle.lastCompletedAt
        ? new Date(cycle.cycle.lastCompletedAt).toISOString()
        : null,
      remaining: cycle.cycle.remaining,
      percent: cycle.cycle.percent,
    },
    seeding: seedInfo,
    worker: {
      state: mode,
      running: state.running,
      paused: state.paused,
      paused_until: state.pausedUntil ? new Date(state.pausedUntil).toISOString() : null,
      paused_for_ms: pauseRemainingMs(),
      consecutive_errors: state.consecutiveErrors,
      backoff_until: state.backoffUntil ? new Date(state.backoffUntil).toISOString() : null,
      queued: state.liveQueued,
      requests: state.requests,
      last_request_at: state.lastRequestAt
        ? new Date(state.lastRequestAt).toISOString()
        : null,
      last_check: state.lastCheck
        ? {
            username: state.lastCheck.username,
            status: state.lastCheck.result,
            at: new Date(state.lastCheck.at).toISOString(),
          }
        : null,
      last_error: state.lastError
        ? {
            username: state.lastError.username,
            result: state.lastError.result,
            message: state.lastError.message,
            at: new Date(state.lastError.at).toISOString(),
          }
        : null,
      started_at: state.startedAt ? new Date(state.startedAt).toISOString() : null,
    },
    config: {
      rate_limit_ms: config.rateLimitMs,
      available_recheck_ms: config.availableRecheckMs,
      taken_recheck_ms: config.takenRecheckMs,
      verify_cooldown_ms: config.verifyCooldownMs,
      per_ip_rate: config.perIpRate,
      per_ip_window_ms: config.perIpWindowMs,
      include_digits: config.includeDigits,
      include_underscore: config.includeUnderscore,
      alphabet: ALPHABET,
    },
    server_time: new Date().toISOString(),
  };
}

async function stop() {
  state.stopping = true;
  state.mode = 'stopped';
  for (const job of liveQueue.splice(0)) {
    job.resolve({ done: false, reason: 'stopped' });
  }
  liveByUser.clear();
  if (loopPromise) {
    await Promise.race([loopPromise, sleep(3000)]);
  }
}

module.exports = {
  start,
  stop,
  enqueueLive,
  progress,
  isPaused,
  pauseRemainingMs,
  state,
};
