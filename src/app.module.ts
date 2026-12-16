import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { IngestionModule } from './ingestion/ingestion.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { ObservabilityModule } from './observability/observability.module.js';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    MessagingModule,
    ObservabilityModule,
    IngestionModule,
  ],
})
export class AppModule {}
