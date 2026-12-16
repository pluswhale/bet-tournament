import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RabbitMQContainer } from '@testcontainers/rabbitmq';
import { execFileSync } from 'node:child_process';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    rabbitmqUrl: string;
  }
}

/** One PostgreSQL and one RabbitMQ for the whole run; test files run one at a time. */
export default async function setup(project: TestProject) {
  const [postgres, rabbitmq] = await Promise.all([
    new PostgreSqlContainer('postgres:17-alpine').start(),
    new RabbitMQContainer('rabbitmq:4-alpine').start(),
  ]);
  const databaseUrl = postgres.getConnectionUri();

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      PRISMA_HIDE_UPDATE_MESSAGE: 'true',
    },
    stdio: 'ignore',
  });

  project.provide('databaseUrl', databaseUrl);
  project.provide('rabbitmqUrl', rabbitmq.getAmqpUrl());

  return async () => {
    await Promise.all([postgres.stop(), rabbitmq.stop()]);
  };
}
