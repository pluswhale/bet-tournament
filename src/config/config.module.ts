import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CLOCK, type Clock } from '../common/clock.js';
import { envSchema, type Env } from './env.schema.js';
import {
  loadTournamentConfig,
  TOURNAMENT_CONFIG,
} from './tournament-config.js';

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validationSchema: envSchema,
    }),
  ],
  providers: [
    { provide: CLOCK, useValue: (() => new Date()) satisfies Clock },
    {
      provide: TOURNAMENT_CONFIG,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        loadTournamentConfig(
          config.get('TOURNAMENT_CONFIG_PATH', { infer: true }),
        ),
    },
  ],
  exports: [TOURNAMENT_CONFIG, CLOCK],
})
export class AppConfigModule {}
