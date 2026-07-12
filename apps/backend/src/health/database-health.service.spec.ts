import { HealthIndicatorService } from '@nestjs/terminus';
import { DatabaseHealthService } from './database-health.service';
import { PrismaService } from '../database/prisma.service';

describe('DatabaseHealthService', () => {
  const indicator = new HealthIndicatorService();

  it('reports the database as ready after a successful query', async () => {
    const database = {
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as unknown as PrismaService;
    const service = new DatabaseHealthService(database, indicator);

    await expect(service.check()).resolves.toEqual({
      database: { status: 'up' },
    });
  });

  it('reports a safe failure without exposing connection details', async () => {
    const database = {
      $queryRaw: jest
        .fn()
        .mockRejectedValue(new Error('secret connection string')),
    } as unknown as PrismaService;
    const service = new DatabaseHealthService(database, indicator);

    await expect(service.check()).rejects.toMatchObject({
      causes: {
        database: {
          status: 'down',
          reason: 'Error',
        },
      },
    });
  });
});
