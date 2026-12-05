'use strict';

const path = require('path');
const express = require('express');

const config = require('./config');
const db = require('./db');
const logger = require('./logger');
const worker = require('./worker');
const seed = require('./seed');
const { rarityScore, VALID_USERNAME } = require('./username');

const app = express();
const PUBLIC_DIR = path.join(config.root, 'public');

app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

/* ------------------------------------------------------------------ */
/* Utilities                                                           */
/* ------------------------------------------------------------------ */

const STATUSES = new Set(['unchecked', 'available', 'taken', 'invalid']);
const SORTS = {
  rarity: 'rarity_score DESC, length ASC, username ASC',
  length: 'length ASC, rarity_score DESC, username ASC',
  recent: 'COALESCE(last_checked, 0) DESC, username ASC',
};

const iso = (ms) => (ms ? new Date(ms).toISOString() : null);

function clampInt(value, fallback, min, max) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

function likePrefix(value) {
  return `${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function rowToJson(row) {
  return {
    username: row.username,
    length: row.length,
    status: row.status,
    rarity_score: row.rarity_score,
    last_checked: iso(row.last_checked),
    last_available_at: iso(row.last_available_at),
    check_count: row.check_count,
    previous_status: row.previous_status,
    flipped_at: iso(row.flipped_at),
  };
}

/* ------------------------------------------------------------------ */
/* Per-IP limiter for live verification                                */
/* ------------------------------------------------------------------ */

const ipHits = new Map();

function checkIpRate(ip) {
  const now = Date.now();
  let hits = ipHits.get(ip);
  if (!hits) {
    hits = [];
    ipHits.set(ip, hits);
  }
  while (hits.length && hits[0] <= now - config.perIpWindowMs) hits.shift();

  if (hits.length >= config.perIpRate) {
    return {
      allowed: false,
      retryAfterMs: hits[0] + config.perIpWindowMs - now,
    };
  }

  hits.push(now);

  if (ipHits.size > 5000) {
    for (const [key, list] of ipHits) {
      if (!list.length || list[list.length - 1] <= now - config.perIpWindowMs) {
        ipHits.delete(key);
      }
    }
  }

  return { allowed: true, remaining: config.perIpRate - hits.length };
}

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */

app.use('/api', (req, res, next) => {
  res.set('cache-control', 'no-store');
  next();
});

app.get('/api/usernames', (req, res) => {
  try {
    const status = STATUSES.has(String(req.query.status))
      ? String(req.query.status)
      : 'available';
    const length = [3, 4].includes(Number(req.query.length))
      ? Number(req.query.length)
      : null;
    const search = String(req.query.search || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 20);
    const sort = Object.prototype.hasOwnProperty.call(SORTS, req.query.sort)
      ? String(req.query.sort)
      : 'rarity';
    const pageSize = clampInt(req.query.page_size, 20, 1, 100);
    const page = clampInt(req.query.page, 1, 1, 1_000_000);

    const where = ['status = ?'];
    const params = [status];

    if (length) {
      where.push('length = ?');
      params.push(length);
    }
    if (search) {
      where.push("username LIKE ? ESCAPE '\\'");
      params.push(likePrefix(search));
    }

    const whereSql = where.join(' AND ');
    const total = db.raw
      .prepare(`SELECT COUNT(*) AS c FROM usernames WHERE ${whereSql}`)
      .get(...params).c;

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const rows = db.raw
      .prepare(
        `SELECT * FROM usernames
          WHERE ${whereSql}
          ORDER BY ${SORTS[sort]}
          LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, offset);

    res.json({
      items: rows.map(rowToJson),
      total,
      page: safePage,
      page_size: pageSize,
      total_pages: totalPages,
      status,
      length,
      search: search || null,
      sort,
    });
  } catch (err) {
    logger.error('GET /api/usernames failed', err);
    res.status(500).json({ error: 'internal error' });
  }
});

app.post('/api/verify/:username', async (req, res) => {
  const username = String(req.params.username || '').trim().toLowerCase();

  if (!VALID_USERNAME.test(username) || username.length > 20) {
    return res.status(400).json({
      error: 'invalid username',
      hint: '3-20 characters, letters, digits and underscore only',
    });
  }

  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const ipCheck = checkIpRate(ip);
  if (!ipCheck.allowed) {
    return res.status(429).json({
      error: 'too many verifications from this IP',
      reason: 'ip_rate_limit',
      limit: config.perIpRate,
      window_ms: config.perIpWindowMs,
      retry_after_ms: Math.max(0, ipCheck.retryAfterMs),
    });
  }

  try {
    let row = db.get(username);
    if (!row) {
      // A name outside the generated set can still be checked once.
      db.insertIgnore(username, rarityScore(username), Date.now());
      row = db.get(username);
    }

    if (row && row.last_checked) {
      const elapsed = Date.now() - row.last_checked;
      if (elapsed < config.verifyCooldownMs) {
        return res.status(429).json({
          error: `wait ${Math.ceil((config.verifyCooldownMs - elapsed) / 1000)}s before re-checking this name`,
          reason: 'cooldown',
          retry_after_ms: config.verifyCooldownMs - elapsed,
          username,
          status: row.status,
        });
      }
    }

    if (worker.isPaused()) {
      return res.status(503).json({
        error: 'worker is paused after repeated upstream failures',
        reason: 'worker_paused',
        retry_after_ms: worker.pauseRemainingMs(),
      });
    }

    const settlement = await worker.enqueueLive(username);

    if (!settlement.done) {
      const reason = settlement.reason || 'unavailable';
      const status = reason === 'timeout' ? 504 : 503;
      return res.status(status).json({
        error:
          reason === 'timeout'
            ? 'check did not complete in time, try again shortly'
            : reason === 'paused'
              ? 'worker is paused, try again shortly'
              : 'worker is not accepting checks right now',
        reason,
        retry_after_ms: reason === 'paused' ? worker.pauseRemainingMs() : 2000,
      });
    }

    const outcome = settlement.outcome;

    if (outcome.result === 'rate_limited') {
      return res.status(429).json({
        error: 'roblox rate limited the check',
        reason: 'roblox_rate_limited',
        retry_after_ms: outcome.retryAfterMs || config.backoffBaseMs,
      });
    }

    if (outcome.result === 'error') {
      return res.status(502).json({
        error: 'roblox check failed',
        reason: 'roblox_error',
        detail: outcome.message || 'unknown error',
      });
    }

    const updated = db.get(username);
    const applied = settlement.applied;
    return res.json({
      username,
      status: updated.status,
      last_checked: iso(updated.last_checked),
      fresh: true,
      changed: Boolean(applied && applied.changed),
      previous_status: applied ? applied.previousStatus : updated.previous_status,
      rarity_score: updated.rarity_score,
      check_count: updated.check_count,
    });
  } catch (err) {
    logger.error(`POST /api/verify/${username} failed`, err);
    if (!res.headersSent) res.status(500).json({ error: 'internal error' });
    return undefined;
  }
});

app.get('/api/progress', (req, res) => {
  try {
    res.json(worker.progress());
  } catch (err) {
    logger.error('GET /api/progress failed', err);
    res.status(500).json({ error: 'internal error' });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, uptime_s: Math.round(process.uptime()) });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'not found' });
});

/* ------------------------------------------------------------------ */
/* Frontend                                                            */
/* ------------------------------------------------------------------ */

app.use(express.static(PUBLIC_DIR, { index: 'index.html', maxAge: 0 }));

app.get('*', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  logger.error('express error', err);
  if (res.headersSent) return next(err);
  return res.status(500).json({ error: 'internal error' });
});

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

process.on('uncaughtException', (err) => {
  logger.error('uncaught exception', err);
});

process.on('unhandledRejection', (reason) => {
  logger.error(
    'unhandled rejection',
    reason instanceof Error ? reason : String(reason)
  );
});

const server = app.listen(config.port, () => {
  logger.info(`listening on http://localhost:${config.port}`);
  logger.info(`database: ${config.dbPath}`);
});

// Seeding runs in batches in the background so requests are served immediately.
seed
  .seed()
  .then(() => {
    if (!seed.snapshot().skipped) logger.info('seed pass finished');
  })
  .catch((err) => logger.error('seeding failed', err));

worker.start();

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received, shutting down`);
  try {
    server.close();
    await worker.stop();
    db.close();
  } catch (err) {
    logger.error('shutdown error', err);
  }
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
