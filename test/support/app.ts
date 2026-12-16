import { ConsoleLogger } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { inject } from 'vitest';
import { PrismaService } from '../../src/database/prisma.service.js';

export interface TestAppOptions {
  consumer?: boolean;
  env?: Record<string, string>;
}

/** Boots the real AppModule against the containers from global-setup. */
export async function createTestApp(
  options: TestAppOptions = {},
): Promise<NestFastifyApplication> {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: inject('databaseUrl'),
    RABBITMQ_URL: inject('rabbitmqUrl'),
    TOURNAMENT_CONFIG_PATH: 'test/fixtures/tournament.json',
    CONSUMER_ENABLED: String(options.consumer ?? true),
    RABBITMQ_PREFETCH: '20',
    SHUTDOWN_GRACE_MS: '2000',
    THROTTLE_LIMIT: '10000',
    ...options.env,
  });
  const { AppModule } = await import('../../src/app.module.js');
  const { configureApp } = await import('../../src/app.setup.js');

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    {
      logger: new ConsoleLogger({
        logLevels: (process.env.TEST_LOG_LEVELS ?? 'error').split(',') as never,
      }),
    },
  );
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

export async function resetDatabase(app: NestFastifyApplication) {
  await app
    .get(PrismaService)
    .$executeRawUnsafe('TRUNCATE bets, player_scores');
}

export async function waitFor<T>(
  probe: () => Promise<T | undefined | null | false>,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error(`Condition not met within ${timeoutMs} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
