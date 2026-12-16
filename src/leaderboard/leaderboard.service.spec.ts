import type { ConfigService } from '@nestjs/config';
import type { TournamentConfig } from '../config/tournament-config.js';
import type { LeaderboardRepository } from './leaderboard.repository.js';
import { LeaderboardService } from './leaderboard.service.js';

describe('LeaderboardService', () => {
  let now: number;
  const repository = {
    top: vi.fn(),
    position: vi.fn(),
  };

  const service = (ttlMs: number) =>
    new LeaderboardService(
      repository as unknown as LeaderboardRepository,
      { id: 'cup' } as TournamentConfig,
      () => new Date(now),
      { get: () => ttlMs } as unknown as ConfigService<never, true>,
    );

  beforeEach(() => {
    now = 1_000_000;
    repository.top.mockReset().mockResolvedValue([]);
    repository.position.mockReset().mockResolvedValue(null);
  });

  it('serves the top from cache within the TTL', async () => {
    const leaderboard = service(1_000);

    await leaderboard.get();
    now += 999;
    await leaderboard.get();
    expect(repository.top).toHaveBeenCalledTimes(1);

    now += 1;
    await leaderboard.get();
    expect(repository.top).toHaveBeenCalledTimes(2);
  });

  it('shares one query between concurrent misses', async () => {
    const leaderboard = service(1_000);
    await Promise.all([
      leaderboard.get(),
      leaderboard.get(),
      leaderboard.get(),
    ]);
    expect(repository.top).toHaveBeenCalledTimes(1);
  });

  it('always reads the caller position from the database', async () => {
    const leaderboard = service(1_000);
    await leaderboard.get('alice');
    await leaderboard.get('alice');
    expect(repository.position).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed query', async () => {
    const leaderboard = service(1_000);
    repository.top.mockRejectedValueOnce(new Error('db down'));

    await expect(leaderboard.get()).rejects.toThrow('db down');
    await expect(leaderboard.get()).resolves.toMatchObject({ top: [] });
  });

  it('disables the cache with a TTL of 0', async () => {
    const leaderboard = service(0);
    await leaderboard.get();
    await leaderboard.get();
    expect(repository.top).toHaveBeenCalledTimes(2);
  });
});
