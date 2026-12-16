import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';
import {
  TOURNAMENT_CONFIG,
  type TournamentConfig,
} from '../config/tournament-config.js';
import { CLOCK, type Clock } from '../common/clock.js';
import {
  LeaderboardRepository,
  type RankedPlayer,
} from './leaderboard.repository.js';

export interface Leaderboard {
  tournamentId: string;
  generatedAt: Date;
  top: RankedPlayer[];
  player: RankedPlayer | null;
}

interface TopSnapshot {
  top: RankedPlayer[];
  generatedAt: Date;
}

@Injectable()
export class LeaderboardService {
  private snapshot?: { value: Promise<TopSnapshot>; expiresAt: number };
  private readonly ttlMs: number;

  constructor(
    private readonly repository: LeaderboardRepository,
    @Inject(TOURNAMENT_CONFIG) private readonly tournament: TournamentConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    config: ConfigService<Env, true>,
  ) {
    this.ttlMs = config.get('LEADERBOARD_CACHE_TTL_MS', { infer: true });
  }

  async get(playerId?: string): Promise<Leaderboard> {
    const [{ top, generatedAt }, player] = await Promise.all([
      this.topSnapshot(),
      playerId
        ? this.repository.position(this.tournament.id, playerId)
        : Promise.resolve(null),
    ]);
    return { tournamentId: this.tournament.id, generatedAt, top, player };
  }

  /** Concurrent requests during a miss share one query (D-23). */
  private topSnapshot(): Promise<TopSnapshot> {
    const now = this.clock().getTime();
    if (this.snapshot && this.snapshot.expiresAt > now) {
      return this.snapshot.value;
    }
    const value = this.repository
      .top(this.tournament.id)
      .then((top) => ({ top, generatedAt: new Date(now) }));
    this.snapshot = { value, expiresAt: now + this.ttlMs };
    value.catch(() => {
      this.snapshot = undefined;
    });
    return value;
  }
}
