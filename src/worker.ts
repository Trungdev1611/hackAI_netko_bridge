import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrapWorker() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'warn', 'error'],
  });
  const logger = new Logger('BullMqWorkerBootstrap');
  // Worker processors are registered by feature modules when APP_PROCESS_ROLE=worker.
  logger.log('Worker context started. BullMQ processors are active.');

  const shutdown = async () => {
    logger.log('Worker context is shutting down...');
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

void bootstrapWorker();
