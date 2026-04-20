import { Module } from '@nestjs/common';
import { ExcelTeamsModule } from '../excel-teams/excel-teams.module';
import { GraphModule } from '../graph/graph.module';
import { PrismaModule } from '../prisma/prisma.module';
import { TeamsChannelModule } from '../teams-channel/teams-channel.module';
import { TaskTrackingController } from './task-tracking.controller';
import { TaskTrackingService } from './task-tracking.service';
import { TaskQueueSchedulerService } from './task.queue.scheduler';
import { TaskTrackingWorker } from './task-tracking.worker';

@Module({
  imports: [
    PrismaModule,
    GraphModule,
    ExcelTeamsModule,
    TeamsChannelModule,
  ],
  controllers: [TaskTrackingController],
  providers: [TaskTrackingService, TaskQueueSchedulerService, TaskTrackingWorker],
  exports: [TaskTrackingService, TaskQueueSchedulerService],
})
export class TaskTrackingModule {}
