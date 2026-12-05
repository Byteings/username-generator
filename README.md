# Username Vault — rare Roblox username scanner

Finds short (3- and 4-character) Roblox usernames that the signup validator reports as
available, and keeps re-checking them so the list stays honest.

The app generates every 3- and 4-character combination into SQLite, then works through
them with one polite background queue at roughly one request per second:

- **Live user requests** (the “Verify now” button) go first.
- **Available names** are re-checked after 1 hour.
- **Unchecked names** are worked through in order.
- **Taken names** are re-checked after 7 days.

Every result is written back with `last_checked`, `check_count`, `previous_status` and
`flipped_at`, so a name that flips from available to taken is recorded and logged.

## Requirements

- Node.js 18.17 or newer (uses the built-in `fetch`)
- No external database, no build step, no CDN assets

## Setup

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
npm start
```

Open <http://localhost:3000>.

Dev mode with auto-restart:

```bash
npm run dev
```

### First run and seeding

On first start the app creates `data/usernames.db` and inserts the whole universe as
`unchecked`:

| Config | Names |
| --- | --- |
| letters only (default) | **474,552** (17,576 three-char + 456,976 four-char) |
| `INCLUDE_DIGITS=true` | + 10/36 variants |
| `INCLUDE_UNDERSCORE=true` | adds `_` to the alphabet |
| both on | **1,924,814** |

Inserts run in background transactions of `BATCH_SIZE` (default 2,000) with a yield to
the event loop between batches, so the API and the page respond normally while the index
is being built. The progress card shows the indexing percentage. Seeding is idempotent:
a signature is stored in `meta`, and every insert is `INSERT OR IGNORE`, so restarting
never duplicates rows and only re-seeds when the alphabet changes.

Because checks run at ~1/second, a full pass over 474k names takes days. The UI therefore
lets you filter **Pending scan** as well as Available/Taken/Invalid, and the queue is
split by priority so useful work (available names, your manual checks) never waits behind
the backlog.

## Configuration

All settings live in `.env` (see `.env.example`).

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `./data/usernames.db` | SQLite file |
| `RATE_LIMIT_MS` | `1100` | Minimum spacing between **any** outbound validation requests |
| `AVAILABLE_RECHECK_MS` | `3600000` | Re-check available names after 1 hour |
| `TAKEN_RECHECK_MS` | `604800000` | Re-check taken names after 7 days |
| `VERIFY_COOLDOWN_MS` | `10000` | Per-name cooldown for `POST /api/verify/:username` |
| `PER_IP_RATE` / `PER_IP_WINDOW_MS` | `60` / `60000` | Per-IP verification budget |
| `INCLUDE_DIGITS` | `false` | Add `0-9` to the generated alphabet |
| `INCLUDE_UNDERSCORE` | `false` | Add `_` to the generated alphabet |
| `BATCH_SIZE` | `2000` | Rows per seeding transaction |
| `REQUEST_TIMEOUT_MS` | `15000` | Per-request timeout |
| `MAX_RETRIES` | `3` | Retries for one check on 429 / transport error |
| `BACKOFF_BASE_MS` / `BACKOFF_MAX_MS` | `2000` / `300000` | Exponential backoff bounds |
| `MAX_CONSECUTIVE_ERRORS` | `5` | Failures before the queue pauses |
| `ERROR_COOLDOWN_MS` | `60000` | How long the queue stays paused |
| `LIVE_TIMEOUT_MS` | `45000` | Max wait for a manual check |
| `ROBLOX_VALIDATE_URL` | auth.roblox.com… | Override only if the endpoint moves |
| `ROBLOX_BODY_STYLE` | `flat` | `flat` fields (working shape) or `wrapped` (`{ request: {…} }`) |

## How the queue and rate limiting work

There is exactly one caller of the Roblox endpoint: the worker loop. Manual checks are
not sent inline by the HTTP handler — they are enqueued at highest priority and the
worker performs them, still spaced by `RATE_LIMIT_MS`. That keeps a single global
1 req/s ceiling no matter how many browser tabs or users are clicking.

The unchecked backlog alternates one 3-character and one 4-character name per turn, so
the 4-character space (where names are actually still available) surfaces within minutes
instead of waiting hours behind the fully claimed 3-character space.

Sequence for every request:

1. Wait until `lastRequestAt + RATE_LIMIT_MS`.
2. `POST https://auth.roblox.com/v1/usernames/validate` with
   `{ "username": "qyn", "birthday": "2000-01-01", "context": "Signup" }`.

   The task-style wrapped payload `{ "request": { … } }` is also supported with
   `ROBLOX_BODY_STYLE=wrapped`, but the live endpoint currently answers it with
   HTTP 400 `A valid username is required.`, so flat fields are the default.

   The first call gets `403` plus an `x-csrf-token` response header; the client
   caches that token and retries once. Later checks reuse the cached token, so a
   normal check is a single request.
3. Classify:
   - HTTP 200 + `code: 0` → **available**
   - HTTP 200 + `code: 1` → **taken**
   - HTTP 200 + any other code → **invalid**
   - HTTP 400/404/409/422 → **invalid**
   - HTTP 429 → **rate limited**, waits `max(exponential backoff, Retry-After)`, retried
     up to `MAX_RETRIES`
   - HTTP 5xx / timeout / network error → **error**, row untouched, retried with backoff
4. After `MAX_CONSECUTIVE_ERRORS` failures in a row the queue pauses for
   `ERROR_COOLDOWN_MS`, then resumes at the normal pace with the counters reset.

A name that fails is skipped for 60 seconds so the queue cannot get stuck on one row.
Statuses map 1:1 to the DB enum: `unchecked | available | taken | invalid`.

### Cycle tracking

`meta.cycle_started_at` opens a window. A row is “done for this cycle” once
`last_checked` falls inside it. When every row has been touched inside the window, the app
stores `last_full_cycle_at`, opens a new window, and logs the completion. Both values are
exposed by `/api/progress`, and the UI shows the last completed cycle.

## API

All responses are JSON. Timestamps are ISO 8601 strings; in SQLite they are epoch
milliseconds.

### `GET /api/usernames`

| Query | Default | Notes |
| --- | --- | --- |
| `status` | `available` | `unchecked`, `available`, `taken`, `invalid` |
| `length` | all | `3` or `4` |
| `search` | – | Prefix match (`zyx`), letters/digits/underscore only, max 20 |
| `page` | `1` | |
| `page_size` | `20` | 1–100 |
| `sort` | `rarity` | `rarity`, `length`, `recent` |

```json
{
  "items": [
    {
      "username": "qyn",
      "length": 3,
      "status": "available",
      "rarity_score": 88.4,
      "last_checked": "2026-12-05T12:31:02.114Z",
      "last_available_at": "2026-12-05T12:31:02.114Z",
      "check_count": 4,
      "previous_status": "unchecked",
      "flipped_at": "2026-12-05T09:10:00.000Z"
    }
  ],
  "total": 1731,
  "page": 1,
  "page_size": 20,
  "total_pages": 87,
  "status": "available",
  "length": null,
  "search": null,
  "sort": "rarity"
}
```

`rarity_score` is a deterministic 0–100 heuristic: shorter names, letters only,
pronounceable vowel/consonant alternation and non-repeated characters score higher;
underscores and repeated characters score lower.

### `POST /api/verify/:username`

Performs a live re-check through the same queue and rate limiter.

```json
{
  "username": "qyn",
  "status": "available",
  "last_checked": "2026-12-05T12:31:02.114Z",
  "fresh": true,
  "changed": false,
  "previous_status": "unchecked",
  "rarity_score": 88.4,
  "check_count": 5
}
```

Failures are explicit:

| Status | `reason` | Meaning |
| --- | --- | --- |
| 429 | `cooldown` | Name was checked less than `VERIFY_COOLDOWN_MS` ago (`retry_after_ms`) |
| 429 | `ip_rate_limit` | This IP used its `PER_IP_RATE` budget for the window |
| 429 | `roblox_rate_limited` | Upstream returned 429; the worker is backing off |
| 503 | `worker_paused` / `paused` | Queue paused after repeated upstream errors |
| 504 | `timeout` | The check did not finish inside `LIVE_TIMEOUT_MS` |
| 502 | `roblox_error` | Upstream failed; the stored status was left unchanged |

Cooldown and IP limits are checked before anything is sent to Roblox. A name that is not
in the generated set is inserted (so you can look up an arbitrary valid name), which
slightly extends the tracked universe.

### `GET /api/progress`

```json
{
  "ok": true,
  "status_counts": { "unchecked": 472891, "available": 1201, "taken": 452, "invalid": 8 },
  "total": 474552,
  "checked": 1661,
  "scan_percent": 0.4,
  "pending": 472891,
  "last_full_cycle_at": null,
  "cycle": {
    "started_at": "2026-12-05T09:00:00.000Z",
    "last_completed_at": null,
    "remaining": 474552,
    "percent": 0
  },
  "seeding": { "state": "done", "processed": 474552, "expected": 474552, "percent": 100 },
  "worker": {
    "state": "checking",
    "running": true,
    "paused": false,
    "queued": 0,
    "requests": 1661,
    "last_check": { "username": "qyn", "status": "available", "at": "…" },
    "last_error": null
  },
  "config": { "rate_limit_ms": 1100, "available_recheck_ms": 3600000, "…": "…" }
}
```

`worker.state` is one of `idle`, `checking`, `backoff`, `paused`, `stopped`.

### `GET /api/health`

`{ "ok": true, "uptime_s": 42 }`

## Frontend

`public/` holds one page and no external dependencies:

- Available names table with search, 3/4/all length filter, rarity sort and 20-per-page
  pagination.
- “Last verified” label is computed in the browser: green under 1 hour, amber 1–6 hours,
  red over 6 hours.
- **Verify** re-checks one row and updates it live.
- **Copy** verifies first; it only copies when the name is still available, otherwise the
  row is removed and a toast explains what happened.
- **Re-verify visible page** checks up to 25 rows one at a time with inline progress, and
  stops if the per-IP budget runs out.
- Scan progress, per-status counts, last full re-verification time and worker state poll
  `/api/progress` every 5 seconds.

## Logs

- `logs/error.log` — upstream/transport/HTTP failures, uncaught exceptions, unhandled
  rejections (also printed with `console.error`).
- `logs/app.log` — startup, seeding, status flips, pauses/resumes.
- Flip history is also kept in the `flips` table (`username`, `from_status`, `to_status`,
  `at`).

## Notes and limits

- Availability is advisory. Roblox can filter, reserve or invalidate a name at signup
  time regardless of what this endpoint said a second earlier.
- No proxies, no rotation, no evasion. One request per second, one process.
- Resetting the index: stop the server and delete `data/usernames.db` (plus `-wal`/`-shm`).
- SQLite with WAL is a good fit for this single-process workload; if you outgrow it, the
  SQL is plain and the storage layer is isolated in `src/db.js`.
