import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import amqp, { type AmqpConnectionManager } from 'amqp-connection-manager';
import type { Env } from '../config/env.schema.js';

/** One broker connection per process; it reconnects by itself when it drops. */
@Injectable()
export class RabbitMqConnection implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(RabbitMqConnection.name);
  private manager?: AmqpConnectionManager;

  constructor(private readonly config: ConfigService<Env, true>) {}

  onModuleInit() {
    const url = this.config.get('RABBITMQ_URL', { infer: true });
    this.manager = amqp.connect([url], { heartbeatIntervalInSeconds: 10 });
    this.manager.on('connect', () => this.logger.log('Connected to RabbitMQ'));
    this.manager.on('disconnect', ({ err }) =>
      this.logger.warn(`Disconnected from RabbitMQ: ${err?.message}`),
    );
  }

  get connection(): AmqpConnectionManager {
    if (!this.manager) {
      throw new Error('RabbitMQ connection is not initialised');
    }
    return this.manager;
  }

  isConnected(): boolean {
    return this.manager?.isConnected() ?? false;
  }

  async onApplicationShutdown() {
    await this.manager?.close();
  }
}
