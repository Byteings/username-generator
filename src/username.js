'use strict';

const config = require('./config');

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const UNDERSCORE = '_';

const VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'y']);

/** Alphabet used for generation, derived from the two config flags. */
function buildAlphabet() {
  let alphabet = LETTERS;
  if (config.includeDigits) alphabet += DIGITS;
  if (config.includeUnderscore) alphabet += UNDERSCORE;
  return alphabet;
}

const ALPHABET = buildAlphabet();

/**
 * 0-100 heuristic. Shorter, letters-only, pronounceable, non-repeating names
 * score higher. Deterministic so stored values stay stable.
 */
function rarityScore(username) {
  const name = String(username).toLowerCase();
  let score = 0;

  if (name.length === 3) score += 42;
  else if (name.length === 4) score += 28;
  else score += Math.max(0, 18 - Math.max(0, name.length - 4) * 3);

  const hasDigit = /[0-9]/.test(name);
  const hasUnderscore = name.includes('_');
  const lettersOnly = !hasDigit && !hasUnderscore;

  if (lettersOnly) score += 30;
  else if (!hasUnderscore) score += 10;
  if (hasUnderscore) score -= 18;
  if (/\d{2,}/.test(name)) score -= 6;

  if (lettersOnly) {
    const vowels = (name.match(/[aeiouy]/g) || []).length;
    score += Math.min(12, vowels * 3);

    let alternations = 0;
    for (let i = 1; i < name.length; i += 1) {
      if (VOWELS.has(name[i]) !== VOWELS.has(name[i - 1])) alternations += 1;
    }
    score += Math.min(9, alternations * 3);

    if (/(.)\1/.test(name)) score -= 7;
  }

  return Math.max(0, Math.min(100, Math.round(score * 10) / 10));
}

/** Total number of names the current config generates (3 and 4 chars). */
function expectedTotal() {
  const n = ALPHABET.length;
  return n ** 3 + n ** 4;
}

/**
 * Odometer-style generator of every fixed-length string over `alphabet`.
 * Lazy, so callers can batch inserts without holding everything in memory.
 */
function* combinations(alphabet, length) {
  const n = alphabet.length;
  const index = new Array(length).fill(0);
  const chars = new Array(length).fill(alphabet[0]);

  for (;;) {
    yield chars.join('');

    let pos = length - 1;
    while (pos >= 0) {
      index[pos] += 1;
      if (index[pos] < n) {
        chars[pos] = alphabet[index[pos]];
        break;
      }
      index[pos] = 0;
      chars[pos] = alphabet[0];
      pos -= 1;
    }
    if (pos < 0) return;
  }
}

const VALID_USERNAME = /^[a-z0-9_]{3,20}$/;

module.exports = {
  ALPHABET,
  LETTERS,
  combinations,
  expectedTotal,
  rarityScore,
  VALID_USERNAME,
};
