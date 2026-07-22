import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './common/http/configure-app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bodyParser: false, //disables Nest’s automatic body parsers because we install our own parsers with an explicit 100 KB limit.
    bufferLogs: true, // temporarily stores early startup logs until our Pino logger is available.
  });
  app.useLogger(app.get(Logger));
  configureApp(app);

  const config = app.get(ConfigService);
  const port = config.getOrThrow<number>('app.port');
  await app.listen(port);
}

void bootstrap();
