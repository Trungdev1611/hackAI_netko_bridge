import { Module } from '@nestjs/common';
import { BridgeProjectModule } from '../bridge-project/bridge-project.module';
import { PrismaModule } from '../prisma/prisma.module';
import { TeamsChannelModule } from '../teams-channel/teams-channel.module';
import { DeployReportController } from './deploy-report.controller';
import { DeployReportService } from './deploy-report.service';
import { DeployReportSchedulerService } from './deploy-report.scheduler';
import { DailySummaryWorker } from './deploy-report.worker';

@Module({
  imports: [BridgeProjectModule, TeamsChannelModule, PrismaModule],
  controllers: [DeployReportController],
  providers: [DeployReportService, DeployReportSchedulerService, DailySummaryWorker],
  exports: [DeployReportService, DeployReportSchedulerService],
})
export class DeployReportModule {}
