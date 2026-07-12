import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from '../src/common/http/configure-app';
import { DatabaseHealthService } from '../src/health/database-health.service';

describe('Application foundation (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseHealthService)
      .useValue({
        check: jest.fn().mockResolvedValue({ database: { status: 'up' } }),
      })
      .compile();

    app = moduleFixture.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
  });

  it('reports liveness without checking dependencies', () => {
    return request(app.getHttpServer())
      .get('/api/v1/health/live')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('reports readiness through the database indicator', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200);

    expect(response.body).toMatchObject({
      status: 'ok',
      info: { database: { status: 'up' } },
    });
  });

  it('returns the stable error envelope with a request ID', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/does-not-exist')
      .set('x-request-id', 'test-request-123')
      .expect(404);

    const body = response.body as {
      timestamp?: unknown;
    };

    expect(body).toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
      path: '/api/v1/does-not-exist',
      requestId: 'test-request-123',
    });
    expect(body.timestamp).toEqual(expect.any(String));
    expect(response.headers['x-request-id']).toBe('test-request-123');
  });

  it('allows a configured browser origin', async () => {
    const response = await request(app.getHttpServer())
      .options('/api/v1/health/live')
      .set('origin', 'http://localhost:3001')
      .set('access-control-request-method', 'GET')
      .expect(204);

    expect(response.headers['access-control-allow-origin']).toBe(
      'http://localhost:3001',
    );
  });

  it('does not grant CORS access to an unconfigured origin', async () => {
    const response = await request(app.getHttpServer())
      .options('/api/v1/health/live')
      .set('origin', 'https://untrusted.example')
      .set('access-control-request-method', 'GET');

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects request bodies larger than the configured limit', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ content: 'a'.repeat(110 * 1024) })
      .expect(413);

    expect(response.body).toMatchObject({
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });
  });

  afterEach(async () => {
    await app.close();
  });
});
