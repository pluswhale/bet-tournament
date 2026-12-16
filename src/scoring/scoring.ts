import { Decimal } from 'decimal.js';
import type { TournamentConfig } from '../config/tournament-config.js';
import type { BetSettled } from './bet-events.schema.js';
import { InvalidEventError } from './invalid-event.error.js';

const CLOCK_SKEW_MS = 5 * 60_000;

export type ExclusionReason = 'outside_window';

export interface Settlement {
  rateToUsd: Decimal;
  winUsd: Decimal;
  points: bigint;
  excludedReason: ExclusionReason | null;
}

/** Events are accepted until endsAt plus the grace period (D-08). */
export function assertAcceptingEvents(
  config: TournamentConfig,
  now: Date,
): void {
  if (now >= config.acceptEventsUntil) {
    throw new InvalidEventError(
      'tournament_closed',
      `events were accepted until ${config.acceptEventsUntil.toISOString()}`,
    );
  }
}

/** Points = floor(winAmount × rate to USD), per bet (D-01, D-02, D-05). */
export function scoreSettlement(
  event: BetSettled,
  config: TournamentConfig,
  now: Date,
): Settlement {
  assertAcceptingEvents(config, now);

  const rateToUsd = config.ratesToUsd.get(event.currency);
  if (!rateToUsd) {
    throw new InvalidEventError(
      'unknown_currency',
      `no USD rate for ${event.currency}`,
    );
  }
  if (event.settledAt.getTime() > now.getTime() + CLOCK_SKEW_MS) {
    throw new InvalidEventError(
      'settled_in_future',
      `settledAt ${event.settledAt.toISOString()} is in the future`,
    );
  }

  const exactWinUsd = event.winAmount.mul(rateToUsd);
  const winUsd = exactWinUsd.toDecimalPlaces(8, Decimal.ROUND_DOWN);
  const inWindow =
    event.settledAt >= config.startsAt && event.settledAt < config.endsAt;

  return {
    rateToUsd,
    winUsd,
    points: inWindow ? BigInt(exactWinUsd.floor().toFixed(0)) : 0n,
    excludedReason: inWindow ? null : 'outside_window',
  };
}
