import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Validate every request body against its DTO (AGENTS.md):
  // whitelist strips unknown fields, forbidNonWhitelisted turns them into a 400 instead.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));

  // On SIGTERM (a deploy), run the onModuleDestroy hooks: the outbox relay finishes its current event.
  app.enableShutdownHooks();

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
