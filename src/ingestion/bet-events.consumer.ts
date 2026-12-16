import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ChannelWrapper } from 'amqp-connection-manager';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Env } from '../config/env.schema.js';
import { RabbitMqConnection } from '../messaging/rabbitmq.connection.js';
import { Metrics } from '../observability/metrics.js';
import { InvalidEventError } from '../scoring/invalid-event.error.js';
import { BetEventsService } from './bet-events.service.js';
import { InFlight } from './in-flight.js';
import { decideOnFailure } from './retry-policy.js';
import {
  assertTopology,
  BET_EVENTS_DEAD_LETTER_QUEUE,
  BET_EVENTS_QUEUE,
} from './topology.js';

@Injectable()
export class BetEventsConsumer
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(BetEventsConsumer.name);
  private readonly inFlight = new InFlight();
  private channel?: ChannelWrapper;
  private consumer?: { channel: ConfirmChannel; tag: string };

  constructor(
    private readonly rabbit: RabbitMqConnection,
    private readonly service: BetEventsService,
    private readonly metrics: Metrics,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** True once the queue is declared and the consumer is registered. */
  get isConsuming(): boolean {
    return this.consumer !== undefined && this.rabbit.isConnected();
  }

  onApplicationBootstrap() {
    if (!this.config.get('CONSUMER_ENABLED', { infer: true })) {
      this.logger.log('Consumer disabled (CONSUMER_ENABLED=false)');
      return;
    }
    const prefetch = this.config.get('RABBITMQ_PREFETCH', { infer: true });
    // Runs again on every reconnect, so the consumer comes back by itself.
    this.channel = this.rabbit.connection.createChannel({
      confirm: true,
      setup: async (channel: ConfirmChannel) => {
        await assertTopology(channel);
        await channel.prefetch(prefetch);
        const { consumerTag } = await channel.consume(
          BET_EVENTS_QUEUE,
          (message) => {
            if (message) {
              void this.inFlight.track(this.handle(channel, message));
            }
          },
        );
        this.consumer = { channel, tag: consumerTag };
        this.logger.log(`Consuming ${BET_EVENTS_QUEUE} (prefetch ${prefetch})`);
      },
    });
  }

  async onModuleDestroy() {
    if (!this.channel) {
      return;
    }
    if (this.consumer) {
      await this.consumer.channel
        .cancel(this.consumer.tag)
        .catch(() => undefined);
    }
    const grace = this.config.get('SHUTDOWN_GRACE_MS', { infer: true });
    const drained = await this.inFlight.drain(grace);
    if (!drained) {
      this.logger.warn(
        `${this.inFlight.size} message(s) still in flight after ${grace} ms; the broker will redeliver them`,
      );
    }
    await this.channel.close();
  }

  private async handle(channel: ConfirmChannel, message: ConsumeMessage) {
    const type = String(message.properties.type || message.fields.routingKey);
    const attempt = Number(message.properties.headers?.['x-attempt'] ?? 1);
    const context = {
      type,
      attempt,
      messageId: message.properties.messageId as string | undefined,
    };
    const endTimer = this.metrics.eventDuration.startTimer({ type });

    try {
      const outcome = await this.service.handle(type, decode(message));
      channel.ack(message);
      this.metrics.eventsProcessed.inc({ type, outcome });
      this.logger.log({ msg: 'Bet event processed', ...context, outcome });
    } catch (error) {
      await this.onFailure(channel, message, type, attempt, error, context);
    } finally {
      endTimer();
    }
  }

  private async onFailure(
    channel: ConfirmChannel,
    message: ConsumeMessage,
    type: string,
    attempt: number,
    error: unknown,
    context: Record<string, unknown>,
  ) {
    const decision = decideOnFailure(error, attempt);
    const errorText = error instanceof Error ? error.message : String(error);
    try {
      if (decision.action === 'retry') {
        this.logger.warn({
          msg: 'Bet event failed, will retry',
          ...context,
          delayMs: decision.delayMs,
          error: errorText,
        });
        await sleep(decision.delayMs);
        await this.moveTo(channel, message, BET_EVENTS_QUEUE, type, {
          'x-attempt': attempt + 1,
        });
      } else {
        const log = error instanceof InvalidEventError ? 'warn' : 'error';
        this.logger[log]({
          msg: 'Bet event dead-lettered',
          ...context,
          reason: decision.reason,
          error: errorText,
        });
        await this.moveTo(
          channel,
          message,
          BET_EVENTS_DEAD_LETTER_QUEUE,
          type,
          {
            'x-attempts': attempt,
            'x-error': errorText.slice(0, 1_000),
            'x-error-reason': decision.reason,
          },
        );
      }
      this.metrics.eventsFailed.inc({
        type,
        reason: decision.reason,
        disposition: decision.action === 'retry' ? 'retried' : 'dead_lettered',
      });
    } catch (settleError) {
      // The channel closed meanwhile; the broker hands the message to another consumer.
      this.logger.warn({
        msg: 'Could not settle bet event',
        ...context,
        error: String(settleError),
      });
    }
  }

  /** Publishes a copy, waits for the broker's confirm, then acks the original (D-16). */
  private async moveTo(
    channel: ConfirmChannel,
    message: ConsumeMessage,
    queue: string,
    type: string,
    headers: Record<string, unknown>,
  ) {
    await new Promise<void>((resolve, reject) => {
      channel.sendToQueue(
        queue,
        message.content,
        {
          ...message.properties,
          type,
          persistent: true,
          headers: { ...message.properties.headers, ...headers },
        },
        (error) => (error ? reject(error) : resolve()),
      );
    });
    channel.ack(message);
  }
}

function decode(message: ConsumeMessage): unknown {
  try {
    return JSON.parse(message.content.toString('utf8'));
  } catch {
    throw new InvalidEventError('malformed_json', 'body is not valid JSON');
  }
}
