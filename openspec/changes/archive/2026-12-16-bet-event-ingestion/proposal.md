## Why

The tournament exists to rank players by their winnings. The bet system reports
results as `bet.settled` and cancellations as `bet.rollback` over RabbitMQ.
The service must turn them into points correctly even though the broker delivers
at least once, in no guaranteed order, and some messages will be broken.

## What Changes

- Consume `bet.settled` and `bet.rollback` from a topic exchange `bets` through
  a durable quorum queue `tournament.bet-events`.
- Score a settled bet: `floor(winAmount × rateToUsd)` points (D-01, D-02, D-05),
  only when `settledAt` is inside the tournament window (D-07).
- Idempotency by `betId`; first settlement wins, a conflicting one is rejected (D-10, D-11).
- Rollback reverses exactly the awarded points; a rollback that arrives first leaves
  a tombstone (D-12, D-13, D-14).
- Permanent errors go to the dead-letter queue at once; transient errors are retried
  with backoff, then dead-lettered (D-15, D-16). Ack only after commit (D-17).
- Metrics for processed and failed events and processing time.

Out of scope: the leaderboard HTTP API (next change), resettlement with versions (D-11),
multiple tournaments (D-07).

## Capabilities

### New Capabilities
- `bet-scoring`: how settled and rolled back bets change a player's points.
- `bet-event-consumption`: how messages are received, acknowledged, retried and dead-lettered.

### Modified Capabilities

## Impact

New modules `src/scoring` (pure logic) and `src/ingestion` (consumer, handlers, repository).
Uses the existing `bets` and `player_scores` tables; no migration.
