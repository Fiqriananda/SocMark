import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  app.enableCors({
    origin: '*',
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );
  
  const config = new DocumentBuilder()
    .setTitle('SocMark API')
    .setDescription('The SocMark REST API documentation and interactive playground')
    .setVersion('1.0')
    .addTag('Authentication', 'Endpoints for user registration, authentication, and password management')
    .addTag('Shoppable Content & Posts', 'Endpoints for shoppable video reels, feed discovery, interactive product tags, and likes')
    .addTag('Multi-Merchant Shopping Cart', 'Zero-click cart additions with creator attribution tracking')
    .addTag('AI Assistant Bot', 'LLM-powered shopping recommendations, escrow Q&A, and seller drafting')
    .addTag('Direct Messaging & Offers', 'Buyer-seller conversations, real-time messages, and product price bargain offers')
    .addTag('User Profiles & Social Graph', 'Public and authenticated user profiles, creator info, and follow/unfollow relationships')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'Authorization',
        description: 'Enter your JWT access token',
        in: 'header',
      },
      'JWT-auth',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, document, {
    customSiteTitle: 'SocMark API Docs',
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'list',
      filter: true,
    },
  });
  SwaggerModule.setup('docs', app, document, {
    customSiteTitle: 'SocMark API Docs',
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'list',
      filter: true,
    },
  });

  await app.listen(process.env.PORT ?? 3001);
}
await bootstrap();

