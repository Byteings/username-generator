# DECISIONS

- 2026-12-05: Plain HTML/JS frontend served by Express (no React build step) — simplest runnable stack for this scope.
- 2026-12-05: SQLite via better-sqlite3 — single-process app, no external DB to install.
- 2026-12-05: All checks (worker + live verify) share one rate-limited queue at ~1 req/s; no proxies or evasion.
