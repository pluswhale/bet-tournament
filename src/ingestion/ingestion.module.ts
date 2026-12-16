import { Module } from '@nestjs/common';
import { BetEventsConsumer } from './bet-events.consumer.js';
import { BetEventsRepository } from './bet-events.repository.js';
import { BetEventsService } from './bet-events.service.js';

@Module({
  providers: [BetEventsRepository, BetEventsService, BetEventsConsumer],
  exports: [BetEventsService],
})
export class IngestionModule {}
