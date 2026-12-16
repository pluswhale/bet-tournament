import { Controller, Get, Header } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
  PrismaHealthIndicator,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../database/prisma.service.js';
import { RabbitMqConnection } from '../messaging/rabbitmq.connection.js';
import { Metrics } from './metrics.js';

@ApiExcludeController()
@SkipThrottle()
@Controller()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly prismaIndicator: PrismaHealthIndicator,
    private readonly prisma: PrismaService,
    private readonly rabbit: RabbitMqConnection,
    private readonly metrics: Metrics,
  ) {}

  @Get('health')
  liveness() {
    return { status: 'ok' };
  }

  @Get('ready')
  @HealthCheck()
  readiness() {
    return this.health.check([
      () =>
        this.prismaIndicator
          .pingCheck('database', this.prisma)
          .withTimeout(1500),
      () =>
        this.indicators.check('rabbitmq').attempt(() => {
          if (!this.rabbit.isConnected()) {
            throw new Error('not connected');
          }
        }),
    ]);
  }

  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  scrape(): Promise<string> {
    return this.metrics.registry.metrics();
  }
}
