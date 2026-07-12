import { TestingModule, Test } from '@nestjs/testing';
import { AppConfigModule } from '../src/config/app-config.module';
import { DatabaseModule } from '../src/database/database.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Database integration', () => {
  let module: TestingModule;
  let database: PrismaService;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [AppConfigModule, DatabaseModule],
    }).compile();
    database = module.get(PrismaService);
  });

  afterAll(async () => {
    await module.close();
  });

  it('connects through Prisma and executes a PostgreSQL query', async () => {
    await expect(database.$queryRaw`SELECT 1`).resolves.toEqual([
      { '?column?': 1 },
    ]);
  });
});
