import { Injectable } from '@nestjs/common';
import {
  HealthCheckError,
  HealthIndicatorResult,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class DatabaseHealthService {
  constructor(
    private readonly database: PrismaService,
    private readonly healthIndicator: HealthIndicatorService,
  ) {}

  async check(): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicator.check('database');

    try {
      await this.database.$queryRaw`SELECT 1`;
      return indicator.up();
    } catch (error) {
      throw new HealthCheckError(
        'Database readiness check failed',
        indicator.down({
          reason: error instanceof Error ? error.name : 'UnknownError',
        }),
      );
    }
  }
}
