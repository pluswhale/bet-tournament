## Why

The task asks for a producer to check the service. A reviewer should be able to see
every hard case (duplicates, reordering, rollbacks, broken messages, load) with one
command, not only a happy path. Operators also need a way to rebuild totals (D-28).

## What Changes

- `scripts/producer.ts`: publishes `bet.settled` / `bet.rollback` to the `bets` exchange
  like the bet system would, with publisher confirms and `mandatory` (D-29).
  Scenarios: `happy`, `duplicates`, `out-of-order`, `rollback`, `conflict`, `invalid`,
  `load`, and `demo` (all of them with explanations). Each prints what to expect.
- `scripts/rebuild-scores.sql`: rebuilds `player_scores` from `bets` (D-28).

No service behaviour changes, so no spec deltas (`skip_specs`).

## Capabilities

### New Capabilities

### Modified Capabilities

## Impact

Dev tooling only. Runs with plain Node 24 (type stripping) on the host or through
`docker compose run --rm producer <scenario>`.
