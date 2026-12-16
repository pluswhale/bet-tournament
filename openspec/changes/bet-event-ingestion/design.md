## Context

Tables `bets` and `player_scores` exist (platform-foundation). Product rules are in
DECISIONS.md; the specs list the behaviour. This document explains the mechanics.

## Goals / Non-Goals

**Goals:** correct totals under at-least-once delivery, reordering and concurrency; no poison loops.

**Non-Goals:** exactly-once delivery (impossible end to end; idempotency replaces it), event versioning.

## Decisions

### Modules
- `src/scoring`: pure functions. `scoreSettlement(event, config, now)` returns USD amount,
  points and an exclusion reason, or throws a permanent `InvalidEventError`. Event schemas (zod) live here.
- `src/ingestion/bet-events.repository.ts`: the two transactions in raw SQL.
- `src/ingestion/bet-events.service.ts`: maps a decoded message to the repository call.
- `src/ingestion/bet-events.consumer.ts`: AMQP channel, topology, ack, retry, dead-letter.

### Transaction for `bet.settled` (one DB transaction)
1. `INSERT INTO player_scores ... ON CONFLICT DO NOTHING`, then `SELECT ... FOR UPDATE` on the player row.
2. `INSERT INTO bets ... ON CONFLICT (tournament_id, bet_id) DO NOTHING RETURNING`.
3. If inserted: recompute the player (step 4). If not: `SELECT ... FOR UPDATE` the bet.
   - Tombstone (rolled back, no settlement data): store the settlement data, keep `ROLLED_BACK`.
   - Same data: duplicate, no change. Different data: permanent `conflicting_duplicate`.
4. Recompute: `points = SUM(points)`, `reached_at = MAX(settled_at)` over the player's
   `SETTLED` bets with points > 0.

### Transaction for `bet.rollback`
1. Read the bet's `player_id` without a lock.
2. Known bet: lock the player row, then `SELECT ... FOR UPDATE` the bet, set `ROLLED_BACK`, recompute.
3. Unknown bet: `INSERT` a tombstone `ON CONFLICT DO NOTHING`. If a concurrent settlement
   inserted the bet meanwhile, throw a retryable error; the retry takes path 2.

Both transactions lock the player row before the bet row, so they cannot deadlock (D-18).
Postgres deadlock or serialization errors would still be retried as temporary.

### Error classes
- Permanent (`InvalidEventError` with a reason code): dead-letter at once.
- Everything else is temporary: retry, then dead-letter after 5 attempts.

### Retry mechanics
Follow the official Nest RabbitMQ guide: on a temporary error wait `min(1s × 2^(n-1), 16s)`,
publish a copy to the main queue with `x-attempt = n + 1`, wait for the publisher confirm,
then ack the original. `nack(requeue)` is not used because RabbitMQ 4 does not count it.
`x-delivery-limit: 5` on the quorum queue dead-letters messages that crash the process.

### Why a custom consumer (D-19)
The Nest RMQ transport expects a `{ pattern, data }` envelope. The bet system is an external
producer with its own schema.

## Risks / Trade-offs

- [Recompute costs O(bets of the player)] → fine for tournament volumes; switch to deltas for whales.
- [Backoff holds a prefetch slot] → intended: slows the consumer when the database is down.
- [Rate taken at processing time, not at `settledAt`] → identical while rates are static (D-05).
