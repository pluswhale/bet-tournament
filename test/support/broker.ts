import amqp, { type Channel, type ChannelModel } from 'amqplib';
import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import {
  BET_EVENTS_DEAD_LETTER_QUEUE,
  BETS_EXCHANGE,
} from '../../src/ingestion/topology.js';

export interface DeadLetter {
  body: string;
  headers: Record<string, unknown>;
}

/** A plain amqplib client: publishes like the bet system would and reads the DLQ. */
export class TestBroker {
  private constructor(
    private readonly connection: ChannelModel,
    private readonly channel: Channel,
  ) {}

  static async connect(): Promise<TestBroker> {
    const connection = await amqp.connect(inject('rabbitmqUrl'));
    const channel = await connection.createChannel();
    return new TestBroker(connection, channel);
  }

  publish(routingKey: string, body: unknown, raw = false) {
    const content = Buffer.from(raw ? String(body) : JSON.stringify(body));
    this.channel.publish(BETS_EXCHANGE, routingKey, content, {
      contentType: 'application/json',
      messageId: randomUUID(),
      type: routingKey,
      persistent: true,
    });
  }

  async deadLetters(): Promise<DeadLetter[]> {
    const letters: DeadLetter[] = [];
    for (;;) {
      const message = await this.channel.get(BET_EVENTS_DEAD_LETTER_QUEUE, {
        noAck: true,
      });
      if (!message) {
        return letters;
      }
      letters.push({
        body: message.content.toString(),
        headers: message.properties.headers ?? {},
      });
    }
  }

  async purgeDeadLetters() {
    await this.channel.purgeQueue(BET_EVENTS_DEAD_LETTER_QUEUE);
  }

  async close() {
    await this.connection.close();
  }
}
