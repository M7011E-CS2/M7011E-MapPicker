import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/**
 * Global app configuration, shared by main.ts and the e2e tests so tests run
 * with exactly the same setup as production.
 */
export function configureApp(app: INestApplication): void {
  // Validate every request against its DTO:
  // whitelist strips unknown fields, forbidNonWhitelisted turns them into a 400 instead.
  // transform gives the controllers the DTO itself, with its @Transform rules applied.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

  // OpenAPI docs at /docs (public: /api/friends/docs through the ingress). The spec only
  // describes the API; every data route still needs a token.
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('MapPick friend-service')
      .setDescription('Friends, friend requests and suggestions of people you often play with.')
      .setVersion('1.0')
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup('docs', app, document);
}
