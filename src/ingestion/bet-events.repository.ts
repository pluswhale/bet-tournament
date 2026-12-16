import { Injectable } from '@nestjs/common';
import type { Decimal } from 'decimal.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { BetRollback, BetSettled } from '../scoring/bet-events.schema.js';
import { InvalidEventError } from '../scoring/invalid-event.error.js';
import type { Settlement } from '../scoring/scoring.js';

type Tx = Prisma.TransactionClient;

export type SettleOutcome = 'applied' | 'duplicate' | 'settled_after_rollback';
export type RollbackOutcome = 'rolled_back' | 'duplicate' | 'tombstoned';

/** A race that a retry resolves: the message goes back to the queue (D-16). */
export class RetryableConflictError extends Error {
  override name = 'RetryableConflictError';
}

interface StoredBet {
  status: 'SETTLED' | 'ROLLED_BACK';
  player_id: string | null;
  currency: string | null;
  stake: string | null;
  win_amount: string | null;
  settled_at: Date | null;
}

const TX_OPTIONS = { maxWait: 5_000, timeout: 10_000 };

@Injectable()
export class BetEventsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Locks the player first, then the bet: the same order as rollback, so the
   * two can never deadlock (D-18).
   */
  settle(
    tournamentId: string,
    event: BetSettled,
    settlement: Settlement,
  ): Promise<SettleOutcome> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockPlayer(tx, tournamentId, event.playerId);

      const inserted = await tx.$queryRaw<{ bet_id: string }[]>`
        INSERT INTO bets (
          tournament_id, bet_id, player_id, status, currency, stake, win_amount,
          rate_to_usd, win_usd, points, excluded_reason, settled_at
        ) VALUES (
          ${tournamentId}, ${event.betId}, ${event.playerId}, 'SETTLED',
          ${event.currency}, ${dec(event.stake)}::numeric, ${dec(event.winAmount)}::numeric,
          ${dec(settlement.rateToUsd)}::numeric, ${dec(settlement.winUsd)}::numeric,
          ${settlement.points}, ${settlement.excludedReason}, ${event.settledAt}
        )
        ON CONFLICT (tournament_id, bet_id) DO NOTHING
        RETURNING bet_id`;

      if (inserted.length === 1) {
        await this.recomputePlayer(tx, tournamentId, event.playerId);
        return 'applied';
      }

      const existing = await this.lockBet(tx, tournamentId, event.betId);
      if (existing.status === 'ROLLED_BACK' && existing.settled_at === null) {
        await tx.$executeRaw`
          UPDATE bets SET
            player_id = ${event.playerId}, currency = ${event.currency},
            stake = ${dec(event.stake)}::numeric, win_amount = ${dec(event.winAmount)}::numeric,
            rate_to_usd = ${dec(settlement.rateToUsd)}::numeric,
            win_usd = ${dec(settlement.winUsd)}::numeric, points = ${settlement.points},
            excluded_reason = ${settlement.excludedReason},
            settled_at = ${event.settledAt}, updated_at = now()
          WHERE tournament_id = ${tournamentId} AND bet_id = ${event.betId}`;
        return 'settled_after_rollback';
      }
      if (sameSettlement(existing, event)) {
        return 'duplicate';
      }
      throw new InvalidEventError(
        'conflicting_duplicate',
        `bet ${event.betId} is already settled with different data`,
      );
    }, TX_OPTIONS);
  }

  rollback(
    tournamentId: string,
    event: BetRollback,
    now: Date,
  ): Promise<RollbackOutcome> {
    const rolledBackAt = event.rolledBackAt ?? now;
    return this.prisma.$transaction(async (tx) => {
      const [known] = await tx.$queryRaw<{ player_id: string | null }[]>`
        SELECT player_id FROM bets
        WHERE tournament_id = ${tournamentId} AND bet_id = ${event.betId}`;

      if (!known) {
        const inserted = await tx.$queryRaw<{ bet_id: string }[]>`
          INSERT INTO bets (tournament_id, bet_id, status, rolled_back_at)
          VALUES (${tournamentId}, ${event.betId}, 'ROLLED_BACK', ${rolledBackAt})
          ON CONFLICT (tournament_id, bet_id) DO NOTHING
          RETURNING bet_id`;
        if (inserted.length === 1) {
          return 'tombstoned';
        }
        throw new RetryableConflictError(
          `bet ${event.betId} was settled while its rollback was processed`,
        );
      }
      if (known.player_id === null) {
        return 'duplicate';
      }

      await this.lockPlayer(tx, tournamentId, known.player_id);
      const bet = await this.lockBet(tx, tournamentId, event.betId);
      if (bet.status === 'ROLLED_BACK') {
        return 'duplicate';
      }
      await tx.$executeRaw`
        UPDATE bets SET status = 'ROLLED_BACK', rolled_back_at = ${rolledBackAt}, updated_at = now()
        WHERE tournament_id = ${tournamentId} AND bet_id = ${event.betId}`;
      await this.recomputePlayer(tx, tournamentId, known.player_id);
      return 'rolled_back';
    }, TX_OPTIONS);
  }

  private async lockPlayer(tx: Tx, tournamentId: string, playerId: string) {
    await tx.$executeRaw`
      INSERT INTO player_scores (tournament_id, player_id)
      VALUES (${tournamentId}, ${playerId})
      ON CONFLICT (tournament_id, player_id) DO NOTHING`;
    await tx.$queryRaw`
      SELECT 1 FROM player_scores
      WHERE tournament_id = ${tournamentId} AND player_id = ${playerId}
      FOR UPDATE`;
  }

  private async lockBet(
    tx: Tx,
    tournamentId: string,
    betId: string,
  ): Promise<StoredBet> {
    const [bet] = await tx.$queryRaw<StoredBet[]>`
      SELECT status, player_id, currency, stake::text AS stake,
             win_amount::text AS win_amount, settled_at
      FROM bets
      WHERE tournament_id = ${tournamentId} AND bet_id = ${betId}
      FOR UPDATE`;
    if (!bet) {
      throw new RetryableConflictError(`bet ${betId} disappeared`);
    }
    return bet;
  }

  /** The total is rebuilt from the player's bets, so arrival order never matters (D-18). */
  private async recomputePlayer(
    tx: Tx,
    tournamentId: string,
    playerId: string,
  ) {
    await tx.$executeRaw`
      UPDATE player_scores ps SET
        points = agg.points,
        reached_at = agg.reached_at,
        updated_at = now()
      FROM (
        SELECT COALESCE(SUM(points), 0)::bigint AS points,
               MAX(settled_at) FILTER (WHERE points > 0) AS reached_at
        FROM bets
        WHERE tournament_id = ${tournamentId} AND player_id = ${playerId}
          AND status = 'SETTLED'
      ) agg
      WHERE ps.tournament_id = ${tournamentId} AND ps.player_id = ${playerId}`;
  }
}

const dec = (value: Decimal): string => value.toFixed();

function sameSettlement(stored: StoredBet, event: BetSettled): boolean {
  return (
    stored.player_id === event.playerId &&
    stored.currency === event.currency &&
    stored.stake !== null &&
    event.stake.eq(stored.stake) &&
    stored.win_amount !== null &&
    event.winAmount.eq(stored.win_amount) &&
    stored.settled_at?.getTime() === event.settledAt.getTime()
  );
}
