import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule, ObserveInstrument } from './app.module.js';
import { AllExceptionsFilter } from './common/filters/http-exception.filter.js';

function parseCorsOrigins(raw?: string): string[] {
  const source = raw?.trim() || 'http://localhost:3000,http://127.0.0.1:3000';
  return source
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  const allowedOrigins = parseCorsOrigins(process.env.CORS_ORIGIN);
  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      const normalized = origin.replace(/\/$/, '');
      if (allowedOrigins.includes(normalized)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Active-Role'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  const config = new DocumentBuilder()
    .setTitle('SocMark API')
    .setDescription('The SocMark REST API documentation and interactive playground')
    .setVersion('1.0')
    .addTag('Authentication', 'Endpoints for user registration, authentication, and password management')
    .addTag('Shoppable Content & Posts', 'Endpoints for shoppable video reels, feed discovery, interactive product tags, and likes')
    .addTag('Products', 'Public product catalog discovery and merchant product CRUD')
    .addTag('Multi-Merchant Shopping Cart', 'Zero-click cart additions with creator attribution tracking')
    .addTag('Orders & Escrow Lifecycle', 'Endpoints for buyer/merchant order tracking, courier shipment updates, delivery confirmation, and dispute management')
    .addTag('Checkout', 'Multi-shop checkout and escrow payment initiation')
    .addTag('Orders', 'Order lifecycle, courier tracking, and buyer/seller order views')
    .addTag('Chat', 'Direct messaging and price offer negotiation between buyers and sellers')
    .addTag('Users', 'User profiles, follow graph, and account settings')
    .addTag('Admin', 'RBAC-protected admin user management, merchant KYC review, dispute resolution, and platform stats')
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

