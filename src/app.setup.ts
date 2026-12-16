import helmet from '@fastify/helmet';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** HTTP setup shared by main.ts and the e2e tests. */
export async function configureApp(app: NestFastifyApplication) {
  // JSON-only API: CSP adds nothing here and blocks the Swagger UI scripts.
  await app.register(helmet, { contentSecurityPolicy: false });

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Bet tournament')
      .setDescription(
        'Leaderboard of a betting tournament. Points come from bet.settled events (see DECISIONS.md).',
      )
      .setVersion('1.0')
      .build(),
  );
  SwaggerModule.setup('docs', app, document);
}
