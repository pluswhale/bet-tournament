import { Inject, Injectable } from '@nestjs/common';
import {
  TOURNAMENT_CONFIG,
  type TournamentConfig,
} from '../config/tournament-config.js';
import {
  parseBetRollback,
  parseBetSettled,
  type BetRollback,
} from '../scoring/bet-events.schema.js';
import { InvalidEventError } from '../scoring/invalid-event.error.js';
import { assertAcceptingEvents, scoreSettlement } from '../scoring/scoring.js';
import {
  BetEventsRepository,
  RetryableConflictError,
  type RollbackOutcome,
  type SettleOutcome,
} from './bet-events.repository.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { BET_ROLLBACK, BET_SETTLED } from './event-types.js';

export type EventOutcome = SettleOutcome | RollbackOutcome;

@Injectable()
export class BetEventsService {
  constructor(
    private readonly repository: BetEventsRepository,
    @Inject(TOURNAMENT_CONFIG) private readonly config: TournamentConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  handle(type: string, payload: unknown): Promise<EventOutcome> {
    const now = this.clock();
    switch (type) {
      case BET_SETTLED: {
        const event = parseBetSettled(payload);
        const settlement = scoreSettlement(event, this.config, now);
        return this.repository.settle(this.config.id, event, settlement);
      }
      case BET_ROLLBACK: {
        const event = parseBetRollback(payload);
        assertAcceptingEvents(this.config, now);
        return this.rollbackWithOneQuickRetry(event, now);
      }
      default:
        throw new InvalidEventError(
          'unknown_event_type',
          `unsupported event type "${type}"`,
        );
    }
  }

  /** A rollback that raced its own settlement sees the bet on a second try. */
  private async rollbackWithOneQuickRetry(event: BetRollback, now: Date) {
    try {
      return await this.repository.rollback(this.config.id, event, now);
    } catch (error) {
      if (!(error instanceof RetryableConflictError)) {
        throw error;
      }
      return this.repository.rollback(this.config.id, event, now);
    }
  }
}
