## Context

`player_scores` holds one row per player with `points` and `reached_at`, kept up to date
by the ingestion change. Index `(tournament_id, points DESC, reached_at, player_id)` exists.

## Goals / Non-Goals

**Goals:** a fast, deterministic read path with no table scans for the top.

**Non-Goals:** real-time push of standings (WebSocket), historical snapshots.

## Decisions

- **Top:** `ORDER BY points DESC, reached_at ASC, player_id ASC LIMIT 100` with `points > 0`;
  an index scan of 100 rows. Positions are computed in code as index + 1.
- **Position:** `COUNT(*)` of rows with higher points, or equal points and an earlier
  `reached_at`, or equal both and a smaller `player_id`. Uses the same index; the cost grows
  with the player's rank, which is fine up to hundreds of thousands of players.
  Alternative: `ROW_NUMBER()` over the whole table per request — always a full scan. Rejected.
  Alternative at scale: Redis sorted set as a projection (D-23).
- **Cache:** an in-memory snapshot of the top with a TTL. One query per TTL per instance,
  concurrent misses share one in-flight query.
- **Header:** parsed with the same identifier rule as events; invalid → 400.
- **HTTP setup:** `configureApp()` in `src/app.setup.ts` is used by `main.ts` and the e2e tests,
  so tests run the same pipes, headers and docs. Throttler guard registered with `useExisting`
  so tests can raise the limit.
- **Helmet:** CSP is off because the service answers JSON only and Swagger UI needs inline
  scripts; other headers stay on.

## Risks / Trade-offs

- [Top and position can disagree for up to one TTL] → documented (D-23); TTL is configurable, 0 disables the cache.
- [In-memory throttling and cache are per instance] → acceptable behind a gateway; Redis storage when needed.
