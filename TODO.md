# TODO

## Now
- [x] Scaffold project: package.json, .env.example, Express server, SQLite schema
- [x] Username generator (3-4 chars, insert as unchecked) + priority queue worker
- [x] Roblox validate client: 1 req/s, exponential backoff on 429, pause on repeated errors
- [x] API: GET /api/usernames, POST /api/verify/:username (10s name cooldown + per-IP limit), GET /api/progress
- [x] Frontend: table, search/length filter/rarity sort/pagination, color-coded last-verified labels, Verify/Copy buttons, re-verify page (cap 25), progress bar
- [x] README with setup instructions + error logging

## Next
- [x] Manual end-to-end test against live Roblox endpoint
- [x] Record flip available→taken changes with timestamp

## Later
- [ ] Optional digits/underscore config toggle verification
- [ ] Postgres option if SQLite contention appears
