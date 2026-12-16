// Test producer: publishes bet events the way the bet system would.
// Run: node scripts/producer.ts <scenario> [--count N]   (Node 24 strips the types)
import amqp from 'amqplib';
import { randomUUID } from 'node:crypto';

const EXCHANGE = 'bets';
const RABBITMQ_URL =
  process.env.RABBITMQ_URL ?? 'amqp://tournament:tournament@localhost:5672';
const API_URL = process.env.API_URL ?? 'http://localhost:3000';

type EventType = 'bet.settled' | 'bet.rollback';

interface Settled {
  betId: string;
  playerId: string;
  currency: string;
  stake: number | string;
  winAmount: number | string;
  settledAt: string;
}

interface Message {
  type: EventType;
  body: unknown;
  raw?: boolean;
}

interface Scenario {
  description: string;
  expect: (run: string) => string;
  messages: (run: string, count: number) => Message[];
}

const now = () => new Date().toISOString();

const settled = (
  overrides: Partial<Settled> & { playerId: string },
): Message => ({
  type: 'bet.settled',
  body: {
    betId: `bet-${randomUUID()}`,
    currency: 'USD',
    stake: 10,
    winAmount: 25,
    settledAt: now(),
    ...overrides,
  },
});

const rollback = (betId: string): Message => ({
  type: 'bet.rollback',
  body: { betId, rolledBackAt: now() },
});

const CURRENCIES = ['USD', 'EUR', 'GBP', 'PLN', 'BRL', 'USDT'];

const scenarios: Record<string, Scenario> = {
  happy: {
    description:
      'Random winning and losing bets for 10 players in 6 currencies.',
    expect: (run) =>
      `players happy-${run}-0..9 appear in the leaderboard with points = floor(win × rate) per bet`,
    messages: (run, count) =>
      Array.from({ length: count }, (_, i) =>
        settled({
          playerId: `happy-${run}-${i % 10}`,
          currency: CURRENCIES[i % CURRENCIES.length],
          stake: 10,
          winAmount: i % 3 === 0 ? 0 : ((i * 37) % 500) + 0.5,
        }),
      ),
  },
  duplicates: {
    description: 'The same bet.settled delivered three times.',
    expect: (run) => `dup-${run} has exactly 100 points, not 300`,
    messages: (run) => {
      const event = settled({
        betId: `dup-${run}`,
        playerId: `dup-${run}`,
        winAmount: 100,
      });
      return [event, event, event];
    },
  },
  'out-of-order': {
    description: 'bet.rollback arrives before the bet.settled it cancels.',
    expect: (run) => `ooo-${run} keeps only the second bet: 40 points`,
    messages: (run) => [
      rollback(`ooo-${run}-a`),
      settled({
        betId: `ooo-${run}-a`,
        playerId: `ooo-${run}`,
        winAmount: 500,
      }),
      settled({ betId: `ooo-${run}-b`, playerId: `ooo-${run}`, winAmount: 40 }),
    ],
  },
  rollback: {
    description: 'A win in EUR, then its rollback, then a repeated rollback.',
    expect: (run) =>
      `rb-${run} has 10 points (the 108-point EUR bet was rolled back)`,
    messages: (run) => [
      settled({
        betId: `rb-${run}-a`,
        playerId: `rb-${run}`,
        currency: 'EUR',
        winAmount: 100,
      }),
      settled({ betId: `rb-${run}-b`, playerId: `rb-${run}`, winAmount: 10 }),
      rollback(`rb-${run}-a`),
      rollback(`rb-${run}-a`),
    ],
  },
  conflict: {
    description:
      'A second bet.settled with the same betId and a different winAmount.',
    expect: (run) =>
      `conflict-${run} keeps 50 points; one message in tournament.bet-events.dead (conflicting_duplicate)`,
    messages: (run) => [
      settled({
        betId: `conflict-${run}`,
        playerId: `conflict-${run}`,
        winAmount: 50,
      }),
      settled({
        betId: `conflict-${run}`,
        playerId: `conflict-${run}`,
        winAmount: 5000,
      }),
    ],
  },
  invalid: {
    description:
      'Broken messages: bad JSON, negative amount, unknown currency, future date, no betId.',
    expect: () =>
      'five messages in tournament.bet-events.dead, each with x-error-reason; the main queue keeps flowing',
    messages: (run) => [
      { type: 'bet.settled', body: '{"betId": "broken', raw: true },
      settled({ playerId: `invalid-${run}`, winAmount: -5 }),
      settled({ playerId: `invalid-${run}`, currency: 'JPY' }),
      settled({
        playerId: `invalid-${run}`,
        settledAt: new Date(Date.now() + 3_600_000).toISOString(),
      }),
      { type: 'bet.rollback', body: { rolledBackAt: now() } },
    ],
  },
  load: {
    description:
      'Many settled bets for 1000 players, published as fast as confirms allow.',
    expect: () =>
      'all events processed; watch bet_event_processing_seconds on /metrics',
    messages: (run, count) =>
      Array.from({ length: count }, (_, i) =>
        settled({
          playerId: `load-${run}-${i % 1000}`,
          currency: CURRENCIES[i % CURRENCIES.length],
          winAmount: (i % 200) + 1,
        }),
      ),
  },
};

async function publishAll(messages: Message[]): Promise<void> {
  const connection = await amqp.connect(RABBITMQ_URL);
  const channel = await connection.createConfirmChannel();
  await channel.assertExchange(EXCHANGE, 'topic', { durable: true });

  let unroutable = 0;
  channel.on('return', (message: amqp.ConsumeMessage) => {
    unroutable += 1;
    console.error(
      `Unroutable ${message.fields.routingKey}: is the service running? Its queue is not bound yet.`,
    );
  });

  for (const message of messages) {
    const content = Buffer.from(
      message.raw ? String(message.body) : JSON.stringify(message.body),
    );
    channel.publish(EXCHANGE, message.type, content, {
      contentType: 'application/json',
      messageId: randomUUID(),
      type: message.type,
      timestamp: Math.floor(Date.now() / 1000),
      persistent: true,
      mandatory: true,
    });
  }
  await channel.waitForConfirms();
  await connection.close();
  if (unroutable > 0) {
    throw new Error(`${unroutable} message(s) were not routed to any queue`);
  }
}

function parseArgs(argv: string[]) {
  const [name = 'help', ...rest] = argv;
  const countIndex = rest.indexOf('--count');
  const count = countIndex >= 0 ? Number(rest[countIndex + 1]) : undefined;
  return { name, count };
}

async function run(name: string, count: number | undefined, runId: string) {
  const scenario = scenarios[name];
  const messages = scenario.messages(
    runId,
    count ?? (name === 'load' ? 10_000 : 30),
  );
  const started = performance.now();
  await publishAll(messages);
  const seconds = (performance.now() - started) / 1000;
  console.log(`\n▶ ${name}: ${scenario.description}`);
  console.log(
    `  published ${messages.length} message(s) in ${seconds.toFixed(2)} s`,
  );
  console.log(`  expect: ${scenario.expect(runId)}`);
}

async function main() {
  const { name, count } = parseArgs(process.argv.slice(2));
  const runId = randomUUID().slice(0, 8);

  if (name === 'demo') {
    for (const scenario of [
      'happy',
      'duplicates',
      'out-of-order',
      'rollback',
      'conflict',
      'invalid',
    ]) {
      await run(scenario, undefined, runId);
    }
  } else if (scenarios[name]) {
    await run(name, count, runId);
  } else {
    console.log(`Usage: node scripts/producer.ts <scenario> [--count N]\n`);
    for (const [key, scenario] of Object.entries(scenarios)) {
      console.log(`  ${key.padEnd(13)} ${scenario.description}`);
    }
    console.log(
      `  ${'demo'.padEnd(13)} All scenarios except load, one after another.`,
    );
    process.exitCode = name === 'help' ? 0 : 1;
    return;
  }
  console.log(
    `\nCheck: curl -s ${API_URL}/leaderboard -H 'X-Player-Id: <player>'`,
  );
  console.log(
    'Dead letters: RabbitMQ UI → Queues → tournament.bet-events.dead → Get messages',
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
