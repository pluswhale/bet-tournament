import type { Channel } from 'amqplib';
import { BET_ROLLBACK, BET_SETTLED } from './event-types.js';

export const BETS_EXCHANGE = 'bets';
export const BET_EVENTS_QUEUE = 'tournament.bet-events';
export const BET_EVENTS_DEAD_LETTER_QUEUE = 'tournament.bet-events.dead';
/** Deliveries after which the broker dead-letters a message that keeps killing the consumer. */
export const DELIVERY_LIMIT = 5;

/**
 * The consumer owns its queues; the exchange is asserted with the same options
 * the producer uses, so both sides can start in any order.
 */
export async function assertTopology(channel: Channel): Promise<void> {
  await channel.assertExchange(BETS_EXCHANGE, 'topic', { durable: true });
  await channel.assertQueue(BET_EVENTS_DEAD_LETTER_QUEUE, {
    durable: true,
    arguments: { 'x-queue-type': 'quorum' },
  });
  await channel.assertQueue(BET_EVENTS_QUEUE, {
    durable: true,
    deadLetterExchange: '',
    deadLetterRoutingKey: BET_EVENTS_DEAD_LETTER_QUEUE,
    arguments: {
      'x-queue-type': 'quorum',
      'x-delivery-limit': DELIVERY_LIMIT,
    },
  });
  for (const routingKey of [BET_SETTLED, BET_ROLLBACK]) {
    await channel.bindQueue(BET_EVENTS_QUEUE, BETS_EXCHANGE, routingKey);
  }
}
