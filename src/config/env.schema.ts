import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
  RABBITMQ_PREFETCH: z.coerce.number().int().min(1).max(500).default(20),
  CONSUMER_ENABLED: z.stringbool().default(true),
  TOURNAMENT_CONFIG_PATH: z.string().min(1).default('config/tournament.json'),
  LEADERBOARD_CACHE_TTL_MS: z.coerce.number().int().min(0).default(1000),
  THROTTLE_LIMIT: z.coerce.number().int().min(1).default(100),
  THROTTLE_TTL_MS: z.coerce.number().int().min(1).default(60_000),
  SHUTDOWN_GRACE_MS: z.coerce.number().int().min(0).default(10_000),
});

export type Env = z.infer<typeof envSchema>;
