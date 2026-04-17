import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableCors({
    origin: [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'https://rolled-once-buy-sin.trycloudflare.com',
      'https://positions-governor-draws-clear.trycloudflare.com',
      'https://responding-nat-step-conflicts.trycloudflare.com',
      ...(process.env.CORS_ORIGINS?.split(',').map((s) => s.trim()) ?? []),
    ].filter(Boolean),
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'ngrok-skip-browser-warning'],
  });
  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`Netko Bridge listening on http://localhost:${port}`);
}

bootstrap();
