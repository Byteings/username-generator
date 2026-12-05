'use strict';

const fs = require('fs');
const path = require('path');
const config = require('./config');

const LOG_DIR = path.join(config.root, 'logs');
const ERROR_LOG = path.join(LOG_DIR, 'error.log');
const APP_LOG = path.join(LOG_DIR, 'app.log');

fs.mkdirSync(LOG_DIR, { recursive: true });

function line(level, message, extra) {
  let text = `[${new Date().toISOString()}] ${level} ${message}`;
  if (extra) {
    if (extra instanceof Error) text += `\n${extra.stack || extra.message}`;
    else text += ` ${typeof extra === 'string' ? extra : JSON.stringify(extra)}`;
  }
  return text;
}

function append(file, text) {
  try {
    fs.appendFileSync(file, text + '\n');
  } catch {
    // Never let logging break the app.
  }
}

function error(message, extra) {
  const text = line('ERROR', message, extra);
  append(ERROR_LOG, text);
  console.error(text);
}

function warn(message, extra) {
  const text = line('WARN', message, extra);
  append(APP_LOG, text);
  console.warn(text);
}

function info(message, extra) {
  const text = line('INFO', message, extra);
  append(APP_LOG, text);
  console.log(text);
}

module.exports = { error, warn, info, LOG_DIR, ERROR_LOG, APP_LOG };
