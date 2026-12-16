import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';

export const TOP_SIZE = 100;

export interface RankedPlayer {
  position: number;
  playerId: string;
  points: number;
}

@Injectable()
export class LeaderboardRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Same order everywhere: points, then who reached them first, then id (D-20). */
  async top(tournamentId: string): Promise<RankedPlayer[]> {
    const rows = await this.prisma.$queryRaw<
      { player_id: string; points: bigint }[]
    >`
      SELECT player_id, points
      FROM player_scores
      WHERE tournament_id = ${tournamentId} AND points > 0
      ORDER BY points DESC, reached_at ASC, player_id ASC
      LIMIT ${TOP_SIZE}`;
    return rows.map((row, index) => ({
      position: index + 1,
      playerId: row.player_id,
      points: Number(row.points),
    }));
  }

  async position(
    tournamentId: string,
    playerId: string,
  ): Promise<RankedPlayer | null> {
    const [player] = await this.prisma.$queryRaw<
      { points: bigint; reached_at: Date }[]
    >`
      SELECT points, reached_at
      FROM player_scores
      WHERE tournament_id = ${tournamentId} AND player_id = ${playerId} AND points > 0`;
    if (!player) {
      return null;
    }
    const [{ ahead }] = await this.prisma.$queryRaw<{ ahead: bigint }[]>`
      SELECT COUNT(*) AS ahead
      FROM player_scores
      WHERE tournament_id = ${tournamentId}
        AND points > 0
        AND (
          points > ${player.points}
          OR (points = ${player.points} AND reached_at < ${player.reached_at})
          OR (points = ${player.points} AND reached_at = ${player.reached_at} AND player_id < ${playerId})
        )`;
    return {
      position: Number(ahead) + 1,
      playerId,
      points: Number(player.points),
    };
  }
}
