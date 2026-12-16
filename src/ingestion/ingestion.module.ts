import { Module } from '@nestjs/common';
import { BetEventsConsumer } from './bet-events.consumer.js';
import { BetEventsRepository } from './bet-events.repository.js';
import { BetEventsService } from './bet-events.service.js';
import { CLOCK, type Clock } from './clock.js';

@Module({
  providers: [
    BetEventsRepository,
    BetEventsService,
    BetEventsConsumer,
    { provide: CLOCK, useValue: (() => new Date()) satisfies Clock },
  ],
  exports: [BetEventsService],
})
export class IngestionModule {}
