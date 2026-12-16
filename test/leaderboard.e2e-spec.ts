import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { BetEventsService } from '../src/ingestion/bet-events.service.js';
import { createTestApp, resetDatabase } from './support/app.js';

describe('GET /leaderboard', () => {
  let app: NestFastifyApplication;
  let events: BetEventsService;
  let seq = 0;

  const win = (
    playerId: string,
    winAmount: string,
    settledAt = '2026-12-10T12:00:00Z',
  ) =>
    events.handle('bet.settled', {
      betId: `bet-${++seq}`,
      playerId,
      currency: 'USD',
      stake: '1',
      winAmount,
      settledAt,
    });

  const get = (playerId?: string) =>
    app.inject({
      method: 'GET',
      url: '/leaderboard',
      headers: playerId === undefined ? {} : { 'x-player-id': playerId },
    });

  beforeAll(async () => {
    app = await createTestApp({
      consumer: false,
      env: { LEADERBOARD_CACHE_TTL_MS: '0' },
    });
    events = app.get(BetEventsService);
  });

  afterAll(() => app.close());

  beforeEach(() => resetDatabase(app));

  it('orders by points, then by who reached them first, then by id', async () => {
    await win('late', '50', '2026-12-10T12:00:00Z');
    await win('early', '50', '2026-12-09T12:00:00Z');
    await win('b-same', '50', '2026-12-11T12:00:00Z');
    await win('a-same', '50', '2026-12-11T12:00:00Z');
    await win('leader', '99');
    await win('loser', '0');

    const response = await get();

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.tournamentId).toBe('test-cup');
    expect(body.top).toEqual([
      { position: 1, playerId: 'leader', points: 99 },
      { position: 2, playerId: 'early', points: 50 },
      { position: 3, playerId: 'late', points: 50 },
      { position: 4, playerId: 'a-same', points: 50 },
      { position: 5, playerId: 'b-same', points: 50 },
    ]);
    expect(body.player).toBeNull();
  });

  it('returns 100 entries and the position of a caller outside the top', async () => {
    for (let i = 1; i <= 150; i++) {
      await win(`p${String(i).padStart(3, '0')}`, String(1000 - i));
    }

    const body = (await get('p120')).json();

    expect(body.top).toHaveLength(100);
    expect(body.top[0]).toEqual({ position: 1, playerId: 'p001', points: 999 });
    expect(body.top[99].position).toBe(100);
    expect(body.player).toEqual({
      position: 120,
      playerId: 'p120',
      points: 880,
    });
  });

  it('agrees with the top for a caller inside it, ties included', async () => {
    await win('x', '10', '2026-12-10T12:00:00Z');
    await win('y', '10', '2026-12-10T12:00:00Z');
    const body = (await get('y')).json();
    expect(body.player).toEqual(
      body.top.find((e: { playerId: string }) => e.playerId === 'y'),
    );
  });

  it('returns player: null for a player without points', async () => {
    await win('loser', '0.99');
    const response = await get('loser');
    expect(response.statusCode).toBe(200);
    expect(response.json().player).toBeNull();
  });

  it.each(['', 'bad id!', 'x'.repeat(65)])(
    'rejects X-Player-Id %j with 400',
    async (value) => {
      expect((await get(value)).statusCode).toBe(400);
    },
  );

  it('sends security headers and documents the route', async () => {
    const response = await get();
    expect(response.headers['x-content-type-options']).toBe('nosniff');

    const docs = await app.inject({ method: 'GET', url: '/docs-json' });
    expect(docs.json().paths['/leaderboard'].get).toBeDefined();
  });
});
