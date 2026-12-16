import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { inject } from 'vitest';
import { PrismaService } from '../src/database/prisma.service.js';
import { BetEventsService } from '../src/ingestion/bet-events.service.js';
import { createTestApp, resetDatabase } from './support/app.js';

describe('scripts/rebuild-scores.sql', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await createTestApp({ consumer: false });
    await resetDatabase(app);
  });

  afterAll(() => app.close());

  it('repairs totals that drifted from the bets', async () => {
    const events = app.get(BetEventsService);
    const prisma = app.get(PrismaService);
    const base = {
      currency: 'USD',
      stake: 1,
      settledAt: '2026-12-10T12:00:00Z',
    };
    await events.handle('bet.settled', {
      ...base,
      betId: 'r1',
      playerId: 'alice',
      winAmount: 30,
    });
    await events.handle('bet.settled', {
      ...base,
      betId: 'r2',
      playerId: 'alice',
      winAmount: 12,
    });
    await events.handle('bet.rollback', { betId: 'r2' });
    await prisma.$executeRawUnsafe(`UPDATE player_scores SET points = 999`);
    await prisma.$executeRawUnsafe(
      `DELETE FROM player_scores WHERE player_id = 'alice'`,
    );

    const client = new pg.Client({ connectionString: inject('databaseUrl') });
    await client.connect();
    await client.query(readFileSync('scripts/rebuild-scores.sql', 'utf8'));
    await client.end();

    const rows = await prisma.playerScore.findMany();
    expect(rows.map((row) => [row.playerId, Number(row.points)])).toEqual([
      ['alice', 30],
    ]);
    expect(rows[0].reachedAt?.toISOString()).toBe('2026-12-10T12:00:00.000Z');
  });
});
