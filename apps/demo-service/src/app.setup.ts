import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/**
 * Global app configuration, shared by main.ts and the e2e tests so tests run
 * with exactly the same setup as production.
 */
export function configureApp(app: INestApplication): void {
  // Validate every request against its DTO:
  // whitelist strips unknown fields, forbidNonWhitelisted turns them into a 400 instead.
  // transform turns query strings into the DTO's types (?limit=20 → 20, ?from=… → Date).
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

  // OpenAPI docs at /docs (public: /api/demos/docs through the ingress). The spec only
  // describes the API; every data route still needs a token.
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('MapPick demo-service')
      .setDescription('Upload CS2 demo files for parsing and follow their status. Files go straight to object storage with a signed link.')
      .setVersion('1.0')
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup('docs', app, document);
}
