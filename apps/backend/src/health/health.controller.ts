import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { Public } from '../auth/access/public.decorator';
import { DatabaseHealthService } from './database-health.service';

@Controller('health')
@Public()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthService,
  ) {}

  @Get()
  @HealthCheck()
  readiness() {
    return this.health.check([() => this.database.check()]);
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([() => this.database.check()]);
  }

  @Get('live')
  live() {
    return {
      status: 'ok',
    };
  }
}
