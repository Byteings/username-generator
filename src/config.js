'use strict';

require('dotenv').config();

const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function int(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function bool(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

const config = {
  root: ROOT,
  port: int(process.env.PORT, 3000),

  // Storage
  dbPath: path.resolve(ROOT, process.env.DB_PATH || 'data/usernames.db'),

  // Username universe
  includeDigits: bool(process.env.INCLUDE_DIGITS, false),
  includeUnderscore: bool(process.env.INCLUDE_UNDERSCORE, false),
  batchSize: Math.min(Math.max(int(process.env.BATCH_SIZE, 2000), 100), 50000),

  // Checking cadence
  rateLimitMs: Math.max(int(process.env.RATE_LIMIT_MS, 1100), 250),
  availableRecheckMs: Math.max(int(process.env.AVAILABLE_RECHECK_MS, 3600000), 60000),
  takenRecheckMs: Math.max(int(process.env.TAKEN_RECHECK_MS, 604800000), 60000),
  verifyCooldownMs: Math.max(int(process.env.VERIFY_COOLDOWN_MS, 10000), 1000),
  perIpRate: Math.max(int(process.env.PER_IP_RATE, 60), 1),
  perIpWindowMs: Math.max(int(process.env.PER_IP_WINDOW_MS, 60000), 1000),

  // Network / backoff
  requestTimeoutMs: Math.max(int(process.env.REQUEST_TIMEOUT_MS, 15000), 2000),
  maxRetries: Math.max(int(process.env.MAX_RETRIES, 3), 0),
  backoffBaseMs: Math.max(int(process.env.BACKOFF_BASE_MS, 2000), 250),
  backoffMaxMs: Math.max(int(process.env.BACKOFF_MAX_MS, 300000), 1000),
  maxConsecutiveErrors: Math.max(int(process.env.MAX_CONSECUTIVE_ERRORS, 5), 1),
  errorCooldownMs: Math.max(int(process.env.ERROR_COOLDOWN_MS, 60000), 1000),
  liveTimeoutMs: Math.max(int(process.env.LIVE_TIMEOUT_MS, 45000), 5000),

  robloxValidateUrl:
    process.env.ROBLOX_VALIDATE_URL || 'https://auth.roblox.com/v1/usernames/validate',
  // The live endpoint currently rejects the documented wrapped payload
  // ({ request: { ... } }) with 400 "A valid username is required.", so flat
  // fields are the default. Set ROBLOX_BODY_STYLE=wrapped to send the wrapper.
  robloxBodyStyle:
    String(process.env.ROBLOX_BODY_STYLE || 'flat').toLowerCase() === 'wrapped'
      ? 'wrapped'
      : 'flat',
  birthday: '2000-01-01',

  // Worker timings that do not need tuning
  idleSleepMs: 2000,
  failureSkipMs: 60000,
};

module.exports = config;
