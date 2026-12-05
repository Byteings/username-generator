'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const config = require('./config');
const logger = require('./logger');

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('busy_timeout = 5000');
db.pragma('temp_store = MEMORY');

db.exec(`
  CREATE TABLE IF NOT EXISTS usernames (
    username          TEXT PRIMARY KEY,
    length            INTEGER NOT NULL,
    status            TEXT NOT NULL DEFAULT 'unchecked',
    last_checked      INTEGER,
    check_count       INTEGER NOT NULL DEFAULT 0,
    last_available_at INTEGER,
    rarity_score      REAL NOT NULL DEFAULT 0,
    previous_status   TEXT,
    flipped_at        INTEGER,
    created_at        INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_usernames_status_last_checked
    ON usernames (status, last_checked);
  CREATE INDEX IF NOT EXISTS idx_usernames_length
    ON usernames (length);
  CREATE INDEX IF NOT EXISTS idx_usernames_status_username
    ON usernames (status, username);
  CREATE INDEX IF NOT EXISTS idx_usernames_status_rarity
    ON usernames (status, rarity_score);

  CREATE TABLE IF NOT EXISTS flips (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    username    TEXT NOT NULL,
    from_status TEXT NOT NULL,
    to_status   TEXT NOT NULL,
    at          INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_flips_at ON flips (at);

  CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT
  );
`);

const stmts = {
  get: db.prepare('SELECT * FROM usernames WHERE username = ?'),
  insertIgnore: db.prepare(`
    INSERT OR IGNORE INTO usernames
      (username, length, status, last_checked, check_count, last_available_at,
       rarity_score, previous_status, flipped_at, created_at)
    VALUES (?, ?, 'unchecked', NULL, 0, NULL, ?, NULL, NULL, ?)
  `),
  update: db.prepare(`
    UPDATE usernames
       SET status = ?, last_checked = ?, check_count = ?, last_available_at = ?,
           previous_status = ?, flipped_at = ?
     WHERE username = ?
  `),
  insertFlip: db.prepare(
    'INSERT INTO flips (username, from_status, to_status, at) VALUES (?, ?, ?, ?)'
  ),
  getMeta: db.prepare('SELECT value FROM meta WHERE key = ?'),
  setMeta: db.prepare(`
    INSERT INTO meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `),
  statusCounts: db.prepare(
    'SELECT status, COUNT(*) AS c FROM usernames GROUP BY status'
  ),
  staleCount: db.prepare(
    'SELECT COUNT(*) AS c FROM usernames WHERE last_checked IS NULL OR last_checked < ?'
  ),
  dueAvailable: db.prepare(`
    SELECT username FROM usernames
     WHERE status = 'available' AND last_checked IS NOT NULL AND last_checked < ?
     ORDER BY last_checked ASC
     LIMIT ?
  `),
  dueTaken: db.prepare(`
    SELECT username FROM usernames
     WHERE status = 'taken' AND last_checked IS NOT NULL AND last_checked < ?
     ORDER BY last_checked ASC
     LIMIT ?
  `),
  uncheckedAfter: db.prepare(`
    SELECT username FROM usernames
     WHERE status = 'unchecked' AND length = ? AND username > ?
     ORDER BY username ASC
     LIMIT ?
  `),
};

function insertIgnore(username, rarityScore, now) {
  return stmts.insertIgnore.run(username, username.length, rarityScore, now);
}

const applyCheckTx = db.transaction((username, status, now) => {
  const row = stmts.get.get(username);
  if (!row) return null;

  const changed = row.status !== status;
  const lastAvailableAt = status === 'available' ? now : row.last_available_at;

  stmts.update.run(
    status,
    now,
    row.check_count + 1,
    lastAvailableAt,
    changed ? row.status : row.previous_status,
    changed ? now : row.flipped_at,
    username
  );

  if (changed) {
    stmts.insertFlip.run(username, row.status, status, now);
  }

  return {
    username,
    changed,
    previousStatus: row.status,
    status,
    checkCount: row.check_count + 1,
    lastAvailableAt,
  };
});

const insertManyTx = db.transaction((rows, now) => {
  let inserted = 0;
  for (const row of rows) {
    inserted += stmts.insertIgnore.run(row.username, row.length, row.rarity, now).changes;
  }
  return inserted;
});

const api = {
  raw: db,

  getMeta(key) {
    const row = stmts.getMeta.get(key);
    return row ? row.value : null;
  },

  setMeta(key, value) {
    stmts.setMeta.run(key, String(value));
  },

  insertIgnore,

  insertMany(rows) {
    return insertManyTx(rows, Date.now());
  },

  get(username) {
    return stmts.get.get(username);
  },

  /** Record a verification result. Returns change info, or null if the row is gone. */
  applyCheck(username, status, now = Date.now()) {
    const result = applyCheckTx(username, status, now);
    if (result && result.changed) {
      logger.info(`status change ${username}: ${result.previousStatus} -> ${status}`);
    }
    return result;
  },

  statusCounts() {
    const counts = { unchecked: 0, available: 0, taken: 0, invalid: 0 };
    let total = 0;
    for (const row of stmts.statusCounts.all()) {
      counts[row.status] = row.c;
      total += row.c;
    }
    return { counts, total };
  },

  staleCount(cycleStart) {
    return stmts.staleCount.get(cycleStart).c;
  },

  dueAvailable(before, limit) {
    return stmts.dueAvailable.all(before, limit).map((r) => r.username);
  },

  dueTaken(before, limit) {
    return stmts.dueTaken.all(before, limit).map((r) => r.username);
  },

  uncheckedAfter(length, cursor, limit) {
    return stmts.uncheckedAfter.all(length, cursor, limit).map((r) => r.username);
  },

  close() {
    try {
      db.close();
    } catch {
      /* already closed */
    }
  },
};

module.exports = api;
