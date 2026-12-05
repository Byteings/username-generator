'use strict';

const config = require('./config');
const db = require('./db');
const logger = require('./logger');
const { ALPHABET, combinations, expectedTotal, rarityScore } = require('./username');

const state = {
  state: 'idle', // idle | running | done
  processed: 0,
  inserted: 0,
  expected: expectedTotal(),
  startedAt: null,
  finishedAt: null,
  skipped: false,
};

const yieldToEventLoop = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Seeds every 3- and 4-character combination as "unchecked".
 * Safe on re-run: an alphabet signature in `meta` short-circuits the work, and
 * every insert is INSERT OR IGNORE. Runs inside small transactions so HTTP
 * requests keep being served while ~475k rows are written.
 */
async function seed() {
  const signature = `${ALPHABET}|3-4`;
  const previous = db.getMeta('seed_signature');

  state.expected = expectedTotal();

  if (previous === signature) {
    state.state = 'done';
    state.skipped = true;
    state.processed = state.expected;
    logger.info('seeding skipped: universe already generated for this alphabet');
    return;
  }

  state.state = 'running';
  state.startedAt = Date.now();
  logger.info(
    `seeding ${state.expected.toLocaleString()} usernames ` +
      `(alphabet size ${ALPHABET.length}, batch ${config.batchSize})`
  );

  const startedAt = Date.now();

  for (const length of [3, 4]) {
    let batch = [];

    const flush = () => {
      if (!batch.length) return;
      const rows = batch.map((username) => ({
        username,
        length,
        rarity: rarityScore(username),
      }));
      state.inserted += db.insertMany(rows);
      state.processed += rows.length;
      batch = [];
    };

    for (const username of combinations(ALPHABET, length)) {
      batch.push(username);
      if (batch.length >= config.batchSize) {
        flush();
        await yieldToEventLoop();
      }
    }
    flush();
    await yieldToEventLoop();
  }

  db.setMeta('seed_signature', signature);
  db.setMeta('seed_finished_at', Date.now());

  state.state = 'done';
  state.finishedAt = Date.now();
  logger.info(
    `seeding done: ${state.processed.toLocaleString()} generated, ` +
      `${state.inserted.toLocaleString()} new rows in ` +
      `${((state.finishedAt - startedAt) / 1000).toFixed(1)}s`
  );
}

function snapshot() {
  return {
    state: state.state,
    skipped: state.skipped,
    processed: state.processed,
    inserted: state.inserted,
    expected: state.expected,
    percent:
      state.state === 'done'
        ? 100
        : state.expected
          ? Math.round((state.processed / state.expected) * 1000) / 10
          : 0,
    started_at: state.startedAt ? new Date(state.startedAt).toISOString() : null,
    finished_at: state.finishedAt ? new Date(state.finishedAt).toISOString() : null,
  };
}

module.exports = { seed, snapshot };
