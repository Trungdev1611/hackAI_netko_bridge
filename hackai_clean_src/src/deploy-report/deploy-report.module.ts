import { Module } from '@nestjs/common';
import { BridgeProjectModule } from '../bridge-project/bridge-project.module';
import { PrismaModule } from '../prisma/prisma.module';
import { TeamsChannelModule } from '../teams-channel/teams-channel.module';
import { DeployReportController } from './deploy-report.controller';
import { DeployReportService } from './deploy-report.service';

@Module({
  imports: [BridgeProjectModule, TeamsChannelModule, PrismaModule],
  controllers: [DeployReportController],
  providers: [DeployReportService],
})
export class DeployReportModule {}
