# bet-scoring Specification

## Purpose
Defines how bet events change tournament points, so that totals stay correct
under duplicates, reordering, rollbacks and concurrent processing.

## Requirements

### Requirement: Points from winnings in USD
A valid `bet.settled` event inside the tournament window SHALL award
`floor(winAmount × rate)` points to its player, where `rate` is the configured
USD rate of the event's currency at processing time. Amounts SHALL be handled as
exact decimals. The applied rate, the USD amount and the points SHALL be stored with the bet.

#### Scenario: Win in a foreign currency
- **WHEN** a `bet.settled` event has `currency` EUR, `winAmount` 10 and the EUR rate is 1.08
- **THEN** the player gets 10 points and the bet stores rate 1.08 and USD amount 10.8

#### Scenario: Fractional dollars are dropped per bet
- **WHEN** two bets of the same player win 0.99 USD each
- **THEN** the player has 0 points

#### Scenario: Losing bet
- **WHEN** a `bet.settled` event has `winAmount` 0
- **THEN** the bet is stored with 0 points

### Requirement: Tournament window
Only bets with `settledAt` in `[startsAt, endsAt)` SHALL give points. Other bets
SHALL be stored with 0 points and the reason `outside_window`. Events processed after
`endsAt + finalizationGraceHours` SHALL be rejected with the reason `tournament_closed`.

#### Scenario: Bet settled before the tournament
- **WHEN** a winning bet has `settledAt` before `startsAt`
- **THEN** it is stored with 0 points and reason `outside_window`

#### Scenario: Late but within the grace period
- **WHEN** a bet settled before `endsAt` is processed after `endsAt` but before the grace period ends
- **THEN** it gives points

### Requirement: Event validation
A `bet.settled` event SHALL be rejected as invalid when a field is missing, an amount is
negative, has more than 8 decimal places or exceeds 10^12, the currency has no configured
rate, `settledAt` has no time zone, or `settledAt` is more than 5 minutes in the future.
A `bet.rollback` event SHALL require only `betId`.

#### Scenario: Unknown currency
- **WHEN** a `bet.settled` event has a currency that is not in the config
- **THEN** it is rejected with the reason `unknown_currency` and no points change

### Requirement: Idempotency by bet id
Processing the same `bet.settled` event more than once SHALL change nothing after the
first time. A second `bet.settled` with the same `betId` but different data SHALL be
rejected with the reason `conflicting_duplicate` and SHALL NOT change points.

#### Scenario: Duplicate delivery
- **WHEN** the same `bet.settled` event is delivered twice
- **THEN** the player gets its points once

#### Scenario: Conflicting settlement
- **WHEN** a second `bet.settled` arrives for a known `betId` with a different `winAmount`
- **THEN** it is rejected as `conflicting_duplicate` and the player's points do not change

### Requirement: Rollback
A `bet.rollback` event SHALL remove exactly the points that its bet awarded.
A rollback for an unknown bet SHALL be remembered, so that a later `bet.settled`
for that bet gives no points. A repeated rollback SHALL change nothing.

#### Scenario: Rollback after settlement
- **WHEN** a bet that gave 25 points is rolled back
- **THEN** the player loses exactly 25 points, even if the currency rate changed in between

#### Scenario: Rollback before settlement
- **WHEN** `bet.rollback` for a bet arrives before its `bet.settled`
- **THEN** after both are processed the bet gives 0 points

#### Scenario: Repeated rollback
- **WHEN** the same `bet.rollback` is processed twice
- **THEN** the second one changes nothing

### Requirement: Order independence and concurrency
A player's total SHALL equal the sum of points of the player's settled, not rolled back,
bets in the window, regardless of the order of events and of how many events are
processed at the same time. The time the player reached the total SHALL be the
`settledAt` of the latest bet that gave points.

#### Scenario: Concurrent events of one player
- **WHEN** 50 winning bets of one player are processed concurrently
- **THEN** the player's total equals the sum of their points
