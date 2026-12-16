import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/database/prisma.service.js';
import { BetEventsService } from '../src/ingestion/bet-events.service.js';
import { InvalidEventError } from '../src/scoring/invalid-event.error.js';
import { createTestApp, resetDatabase } from './support/app.js';

const TOURNAMENT = 'test-cup';

describe('bet events (service and database)', () => {
  let app: NestFastifyApplication;
  let service: BetEventsService;
  let prisma: PrismaService;

  const settled = (betId: string, overrides: Record<string, unknown> = {}) => ({
    betId,
    playerId: 'alice',
    currency: 'USD',
    stake: '5',
    winAmount: '10',
    settledAt: '2026-12-10T12:00:00Z',
    ...overrides,
  });

  const pointsOf = async (playerId: string) => {
    const row = await prisma.playerScore.findUnique({
      where: { tournamentId_playerId: { tournamentId: TOURNAMENT, playerId } },
    });
    return row ? Number(row.points) : undefined;
  };

  beforeAll(async () => {
    app = await createTestApp({ consumer: false });
    service = app.get(BetEventsService);
    prisma = app.get(PrismaService);
  });

  afterAll(() => app.close());

  beforeEach(() => resetDatabase(app));

  it('awards floor(winAmount × rate) and stores the applied rate', async () => {
    await expect(
      service.handle(
        'bet.settled',
        settled('b1', { currency: 'EUR', winAmount: '10' }),
      ),
    ).resolves.toBe('applied');

    expect(await pointsOf('alice')).toBe(10);
    const bet = await prisma.bet.findUniqueOrThrow({
      where: { tournamentId_betId: { tournamentId: TOURNAMENT, betId: 'b1' } },
    });
    expect(bet.rateToUsd?.toString()).toBe('1.08');
    expect(bet.winUsd?.toString()).toBe('10.8');
  });

  it('ignores an exact duplicate', async () => {
    await service.handle('bet.settled', settled('b1'));
    await expect(service.handle('bet.settled', settled('b1'))).resolves.toBe(
      'duplicate',
    );
    expect(await pointsOf('alice')).toBe(10);
  });

  it('rejects a conflicting duplicate and keeps the first result', async () => {
    await service.handle('bet.settled', settled('b1'));
    await expect(
      service.handle('bet.settled', settled('b1', { winAmount: '500' })),
    ).rejects.toMatchObject({ reason: 'conflicting_duplicate' });
    expect(await pointsOf('alice')).toBe(10);
  });

  it('removes exactly the awarded points on rollback', async () => {
    await service.handle('bet.settled', settled('b1', { winAmount: '25' }));
    await service.handle('bet.settled', settled('b2', { winAmount: '7' }));

    await expect(service.handle('bet.rollback', { betId: 'b1' })).resolves.toBe(
      'rolled_back',
    );
    await expect(service.handle('bet.rollback', { betId: 'b1' })).resolves.toBe(
      'duplicate',
    );
    expect(await pointsOf('alice')).toBe(7);
  });

  it('remembers a rollback that arrives before its bet', async () => {
    await expect(service.handle('bet.rollback', { betId: 'b1' })).resolves.toBe(
      'tombstoned',
    );
    await expect(service.handle('bet.settled', settled('b1'))).resolves.toBe(
      'settled_after_rollback',
    );
    await expect(service.handle('bet.rollback', { betId: 'b1' })).resolves.toBe(
      'duplicate',
    );
    expect(await pointsOf('alice')).toBe(0);
  });

  it('gives the same total for every order of the same events', async () => {
    const events: [string, unknown][] = [
      ['bet.settled', settled('b1', { winAmount: '10' })],
      ['bet.settled', settled('b2', { winAmount: '20' })],
      ['bet.rollback', { betId: 'b1' }],
      ['bet.settled', settled('b3', { winAmount: '5.5' })],
    ];
    const orders = [
      [0, 1, 2, 3],
      [2, 0, 3, 1],
      [3, 2, 1, 0],
      [1, 3, 0, 2],
    ];
    for (const order of orders) {
      await resetDatabase(app);
      for (const index of order) {
        const [type, payload] = events[index];
        await service.handle(type, payload);
      }
      expect(await pointsOf('alice')).toBe(25);
    }
  });

  it('keeps the total right under concurrent events of one player', async () => {
    const bets = Array.from({ length: 50 }, (_, i) =>
      settled(`c${i}`, { winAmount: String(i + 1) }),
    );
    await Promise.all(bets.map((bet) => service.handle('bet.settled', bet)));

    expect(await pointsOf('alice')).toBe((50 * 51) / 2);
  });

  it('handles a concurrent settlement and rollback of the same bet', async () => {
    for (let round = 0; round < 10; round++) {
      await resetDatabase(app);
      const results = await Promise.allSettled([
        service.handle('bet.settled', settled('race')),
        service.handle('bet.rollback', { betId: 'race' }),
      ]);
      // A lost race is retried by the consumer; replay it here.
      for (const [index, result] of results.entries()) {
        if (result.status === 'rejected') {
          expect(result.reason).not.toBeInstanceOf(InvalidEventError);
          await (index === 0
            ? service.handle('bet.settled', settled('race'))
            : service.handle('bet.rollback', { betId: 'race' }));
        }
      }
      expect(await pointsOf('alice')).toBe(0);
    }
  });

  it('stores a bet outside the window with 0 points', async () => {
    await service.handle(
      'bet.settled',
      settled('old', { settledAt: '2025-12-31T23:59:59Z' }),
    );
    const bet = await prisma.bet.findUniqueOrThrow({
      where: { tournamentId_betId: { tournamentId: TOURNAMENT, betId: 'old' } },
    });
    expect(bet.points).toBe(0n);
    expect(bet.excludedReason).toBe('outside_window');
    expect(await pointsOf('alice')).toBe(0);
  });

  it('sets reached_at to the latest scoring bet and moves it back on rollback', async () => {
    await service.handle(
      'bet.settled',
      settled('early', { settledAt: '2026-12-01T10:00:00Z' }),
    );
    await service.handle(
      'bet.settled',
      settled('late', { settledAt: '2026-12-05T10:00:00Z' }),
    );
    await service.handle(
      'bet.settled',
      settled('lost', { winAmount: 0, settledAt: '2026-12-09T10:00:00Z' }),
    );
    await service.handle('bet.rollback', { betId: 'late' });

    const row = await prisma.playerScore.findUniqueOrThrow({
      where: {
        tournamentId_playerId: { tournamentId: TOURNAMENT, playerId: 'alice' },
      },
    });
    expect(row.reachedAt?.toISOString()).toBe('2026-12-01T10:00:00.000Z');
  });
});
