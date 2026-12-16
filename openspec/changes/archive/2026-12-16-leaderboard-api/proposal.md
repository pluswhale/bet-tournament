## Why

Players and the product need to see the standings: the top 100 and where a given
player is. The task asks for one endpoint that returns both, with the player taken
from the `X-Player-Id` header.

## What Changes

- `GET /leaderboard`: top 100 players with position and points, plus the caller's
  entry when `X-Player-Id` is present.
- Deterministic tie-breaking (D-20); players with 0 points are not ranked (D-21).
- Header validation and the trust model of `X-Player-Id` (D-22).
- Top 100 cached in memory for `LEADERBOARD_CACHE_TTL_MS` (D-23).
- OpenAPI docs at `/docs`, rate limiting and security headers (D-24).

Out of scope: pagination beyond the top 100, history of standings, Redis projection (D-23).

## Capabilities

### New Capabilities
- `leaderboard`: the read API over tournament standings.

### Modified Capabilities

## Impact

New module `src/leaderboard`, shared HTTP setup in `src/app.setup.ts`.
Uses the ranking index on `player_scores`; no migration.
