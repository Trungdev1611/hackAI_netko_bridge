import { Module } from '@nestjs/common';
import { BridgeProjectModule } from '../bridge-project/bridge-project.module';
import { PrismaModule } from '../prisma/prisma.module';
import { TeamsChannelModule } from '../teams-channel/teams-channel.module';
import { DeployReportController } from './deploy-report.controller';
import { DeployReportQueueService } from './deploy-report.queue.service';
import { DeployReportService } from './deploy-report.service';
import { DeployReportWorker } from './deploy-report.worker';

@Module({
  imports: [BridgeProjectModule, TeamsChannelModule, PrismaModule],
  controllers: [DeployReportController],
  providers: [DeployReportService, DeployReportQueueService, DeployReportWorker],
})
export class DeployReportModule {}
