import { INestApplication, ValidationPipe } from '@nestjs/common';

/**
 * Global app configuration, shared by main.ts and the e2e tests so tests run
 * with exactly the same validation as production.
 */
export function configureApp(app: INestApplication): void {
  // Validate every request against its DTO:
  // whitelist strips unknown fields, forbidNonWhitelisted turns them into a 400 instead.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
}
