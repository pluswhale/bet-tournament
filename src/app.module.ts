import { Module } from '@nestjs/common';
import { HttpSecurityModule } from './http/http-security.module.js';
import { AppConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { IngestionModule } from './ingestion/ingestion.module.js';
import { LeaderboardModule } from './leaderboard/leaderboard.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { ObservabilityModule } from './observability/observability.module.js';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    MessagingModule,
    ObservabilityModule,
    IngestionModule,
    LeaderboardModule,
    HttpSecurityModule,
  ],
})
export class AppModule {}
