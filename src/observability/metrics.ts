import { Injectable } from '@nestjs/common';
import {
  collectDefaultMetrics,
  Counter,
  Histogram,
  Registry,
} from 'prom-client';

@Injectable()
export class Metrics {
  readonly registry = new Registry();

  readonly eventsProcessed = new Counter({
    name: 'bet_events_processed_total',
    help: 'Bet events handled successfully, by type and outcome',
    labelNames: ['type', 'outcome'] as const,
    registers: [this.registry],
  });

  readonly eventsFailed = new Counter({
    name: 'bet_events_failed_total',
    help: 'Bet event failures, by type, reason and what happened to the message',
    labelNames: ['type', 'reason', 'disposition'] as const,
    registers: [this.registry],
  });

  readonly eventDuration = new Histogram({
    name: 'bet_event_processing_seconds',
    help: 'Time to handle one bet event, including the database transaction',
    labelNames: ['type'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [this.registry],
  });

  constructor() {
    collectDefaultMetrics({ register: this.registry });
  }
}
