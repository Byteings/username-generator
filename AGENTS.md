# Project: Roblox Username Scanner

## Overview
Web app that lists available 3-4 character Roblox usernames, backed by a background worker that re-verifies names against Roblox's signup username validation endpoint so listed names are trustworthy.

## Stack
- Backend: Node.js + Express
- Database: SQLite (via better-sqlite3) — table `usernames`
- Frontend: plain HTML/CSS/JS served statically by Express (no build step)
- No proxies / evasion; polite ~1 req/sec rate limiting with backoff

## Run / test / build
- Setup: `npm install` then copy `.env.example` to `.env`
- Run: `npm start` (server + background worker)
- Dev: `npm run dev` (node --watch)
- No test suite yet.

## Conventions
- Config via `.env` (rate limit, re-check intervals, cooldowns, digits/underscore toggle)
- Status enum: `unchecked | available | taken | invalid`
- All Roblox checks go through one shared rate-limited queue (never bypass)
- Error log: `logs/error.log` + console

## Current goals
See TODO.md (Now / Next / Later) and DECISIONS.md. Update them when work changes.
