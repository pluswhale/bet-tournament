import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/database/prisma.service.js';
import { BetEventsConsumer } from '../src/ingestion/bet-events.consumer.js';
import { BetEventsService } from '../src/ingestion/bet-events.service.js';
import { Metrics } from '../src/observability/metrics.js';
import { createTestApp, resetDatabase, waitFor } from './support/app.js';
import { TestBroker } from './support/broker.js';

describe('bet events consumer (RabbitMQ)', () => {
  let app: NestFastifyApplication;
  let broker: TestBroker;
  let prisma: PrismaService;

  const settled = (betId: string, overrides: Record<string, unknown> = {}) => ({
    betId,
    playerId: 'bob',
    currency: 'GBP',
    stake: 10,
    winAmount: 100,
    settledAt: '2026-12-10T12:00:00Z',
    ...overrides,
  });

  const points = async (playerId = 'bob') => {
    const row = await prisma.playerScore.findFirst({ where: { playerId } });
    return row ? Number(row.points) : undefined;
  };

  const counter = async (name: string) =>
    (await app.get(Metrics).registry.getSingleMetricAsString(name)) ?? '';

  beforeAll(async () => {
    app = await createTestApp({ consumer: true });
    prisma = app.get(PrismaService);
    // The consumer declares the exchange, queues and bindings on connect.
    await waitFor(async () => app.get(BetEventsConsumer).isConsuming);
    broker = await TestBroker.connect();
  });

  afterAll(async () => {
    await broker.close();
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(app);
    await broker.purgeDeadLetters();
  });

  it('scores a settled bet published to the exchange', async () => {
    broker.publish('bet.settled', settled('m1'));

    await waitFor(async () => (await points()) === 127);
    expect(await counter('bet_events_processed_total')).toContain(
      'bet_events_processed_total{type="bet.settled",outcome="applied"} ',
    );
  });

  it('applies a duplicate delivery once and handles a rollback', async () => {
    broker.publish('bet.settled', settled('m1'));
    broker.publish('bet.settled', settled('m1'));
    broker.publish('bet.settled', settled('m2', { winAmount: 10 }));
    await waitFor(async () => (await points()) === 139);

    broker.publish('bet.rollback', { betId: 'm1' });
    await waitFor(async () => (await points()) === 12);
  });

  it.each([
    ['malformed JSON', 'bet.settled', '{"betId":', true, 'malformed_json'],
    [
      'an invalid payload',
      'bet.settled',
      { betId: 'x' },
      false,
      'invalid_payload',
    ],
    [
      'an unknown currency',
      'bet.settled',
      {
        betId: 'x',
        playerId: 'p',
        currency: 'JPY',
        stake: 1,
        winAmount: 1,
        settledAt: '2026-12-10T12:00:00Z',
      },
      false,
      'unknown_currency',
    ],
  ])(
    'dead-letters %s at once with the reason',
    async (_case, key, body, raw, reason) => {
      broker.publish(key, body, raw);

      const [letter] = await waitFor(async () => {
        const letters = await broker.deadLetters();
        return letters.length > 0 ? letters : undefined;
      });
      expect(letter.headers['x-error-reason']).toBe(reason);
      expect(letter.headers['x-attempts']).toBe(1);
    },
  );

  it('dead-letters a conflicting duplicate and keeps the first result', async () => {
    broker.publish('bet.settled', settled('m1'));
    await waitFor(async () => (await points()) === 127);

    broker.publish('bet.settled', settled('m1', { winAmount: 1000 }));
    const [letter] = await waitFor(async () => {
      const letters = await broker.deadLetters();
      return letters.length > 0 ? letters : undefined;
    });
    expect(letter.headers['x-error-reason']).toBe('conflicting_duplicate');
    expect(await points()).toBe(127);
  });

  it('retries a temporary failure and then succeeds', async () => {
    const service = app.get(BetEventsService);
    const original = service.handle.bind(service);
    let calls = 0;
    const spy = vi
      .spyOn(service, 'handle')
      .mockImplementation((type, payload) => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new Error('connection terminated unexpectedly'))
          : original(type, payload);
      });

    broker.publish('bet.settled', settled('m1'));
    await waitFor(async () => (await points()) === 127, 15_000);

    expect(calls).toBe(2);
    expect(await broker.deadLetters()).toHaveLength(0);
    expect(await counter('bet_events_failed_total')).toContain(
      'reason="transient",disposition="retried"',
    );
    spy.mockRestore();
  });
});
