'use strict';

const config = require('./config');
const logger = require('./logger');

/**
 * Single outbound validation request.
 *
 * POST https://auth.roblox.com/v1/usernames/validate
 *   flat:    { username, birthday: "2000-01-01", context: "Signup" }
 *   wrapped: { request: { username, birthday, context } }   (ROBLOX_BODY_STYLE=wrapped)
 *
 * The endpoint answers 403 with a token in `x-csrf-token` until that header is
 * sent back; the token is cached and reused until it rotates.
 *
 * HTTP 200  -> body.code 0 = available, 1 = taken, anything else = invalid
 * 4xx       -> invalid (400/404/409/422)
 * 429       -> rate limited (honours Retry-After)
 * 5xx / net -> error (status of the row is left untouched)
 */

const RESULT = {
  AVAILABLE: 'available',
  TAKEN: 'taken',
  INVALID: 'invalid',
  RATE_LIMITED: 'rate_limited',
  ERROR: 'error',
};

let csrfToken = null;

function parseRetryAfter(value) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return null;
}

function buildBody(username) {
  if (config.robloxBodyStyle === 'wrapped') {
    return {
      request: {
        username,
        birthday: config.birthday,
        context: 'Signup',
      },
    };
  }
  return {
    username,
    birthday: config.birthday,
    context: 'Signup',
  };
}

async function post(username, token) {
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json',
    'user-agent': 'roblox-username-scanner/1.0 (personal project; polite rate limits)',
  };
  if (token) headers['x-csrf-token'] = token;

  const response = await fetch(config.robloxValidateUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(buildBody(username)),
    cache: 'no-store',
    signal: AbortSignal.timeout(config.requestTimeoutMs),
  });

  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  return { response, body, text };
}

function classify(response, body) {
  const status = response.status;
  const code = body && body.code !== undefined ? Number(body.code) : null;
  const message = (body && (body.message || body.errorMessage)) || response.statusText || '';

  if (status === 200) {
    if (code === 0) return { result: RESULT.AVAILABLE, code, message };
    if (code === 1) return { result: RESULT.TAKEN, code, message };
    // Roblox uses 2+ for filtered / disallowed / malformed names.
    return { result: RESULT.INVALID, code, message: message || 'invalid username' };
  }

  if (status === 429) {
    return {
      result: RESULT.RATE_LIMITED,
      code,
      message: message || 'rate limited',
      retryAfterMs: parseRetryAfter(response.headers.get('retry-after')),
    };
  }

  if ([400, 404, 409, 422].includes(status)) {
    return { result: RESULT.INVALID, code, message: message || `http ${status}` };
  }

  return {
    result: RESULT.ERROR,
    code,
    message: message || `http ${status}`,
    httpStatus: status,
  };
}

async function validate(username, retried = false) {
  const { response, body, text } = await post(username, csrfToken);

  // Standard anti-CSRF handshake: the 403 hands back a token in a header, which
  // is sent on the retry. The token is cached so most checks cost one request.
  if (response.status === 403) {
    const token = response.headers.get('x-csrf-token');
    if (token && token !== csrfToken) {
      csrfToken = token;
      if (!retried) return validate(username, true);
    }
  }

  const outcome = classify(response, body);
  if (outcome.result === RESULT.ERROR) {
    logger.error(
      `validate failed for ${username}: http ${response.status} ` +
        `${text ? text.slice(0, 200) : ''}`.trim()
    );
  }
  return { ...outcome, httpStatus: response.status };
}

/**
 * Run one check. Never throws: transport problems come back as `error` so the
 * worker can back off instead of crashing.
 */
async function checkUsername(username) {
  try {
    return await validate(username);
  } catch (err) {
    const message =
      err && err.name === 'TimeoutError'
        ? `timeout after ${config.requestTimeoutMs}ms`
        : String((err && err.message) || err);

    logger.error(`validate transport error for ${username}: ${message}`, err);
    return { result: RESULT.ERROR, code: null, message, httpStatus: null };
  }
}

module.exports = { checkUsername, RESULT };
