import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { GraphModule } from './graph/graph.module';
import { ExcelTeamsModule } from './excel-teams/excel-teams.module';
import { TeamsChannelModule } from './teams-channel/teams-channel.module';
import { PrismaModule } from './prisma/prisma.module';
import { TaskTrackingModule } from './task-tracking/task-tracking.module';
import { UserMapModule } from './user-map/user-map.module';
import { BridgeProjectModule } from './bridge-project/bridge-project.module';
import { DeployReportModule } from './deploy-report/deploy-report.module';
import { OpsModule } from './ops/ops.module';
import { QueueModule } from './queue/queue.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env'],
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    QueueModule,
    GraphModule,
    ExcelTeamsModule,
    TeamsChannelModule,
    UserMapModule,
    TaskTrackingModule,
    BridgeProjectModule,
    DeployReportModule,
    OpsModule,
  ],
})
export class AppModule {}
