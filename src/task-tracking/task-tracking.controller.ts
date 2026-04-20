import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
} from '@nestjs/common';
import { TaskTrackingService } from './task-tracking.service';
import { TaskQueueSchedulerService } from './task.queue.scheduler';

@Controller('task-tracking')
export class TaskTrackingController {
  constructor(private readonly taskTrackingService: TaskTrackingService,
    private readonly taskQueueScheduler: TaskQueueSchedulerService
  ) {}

  @Get()
  list() {
    return this.taskTrackingService.listAll();
  }

  @Get('templates')
  templates() {
    return this.taskTrackingService.listTemplates();
  }

  @Post('scan-assignees')
  @HttpCode(200)
  async scanAssignees(
    @Body()
    body: {
      driveId?: string;
      itemId?: string;
      worksheetName?: string;
      toneKey?: string;
    },
  ) {
    const driveId = body?.driveId?.trim();
    const itemId = body?.itemId?.trim();
    const worksheetName = body?.worksheetName?.trim();
    if (!driveId || !itemId || !worksheetName) {
      throw new BadRequestException(
        'Cần driveId, itemId, worksheetName trong body JSON',
      );
    }
    return this.taskTrackingService.scanMissingAssignees({
      driveId,
      itemId,
      worksheetName,
    });
  }

  @Post('preview-publish')
  @HttpCode(200)
  async previewPublish(
    @Body()
    body: {
      driveId?: string;
      itemId?: string;
      worksheetName?: string;
      toneKey?: string;
    },
  ) {
    const driveId = body?.driveId?.trim();
    const itemId = body?.itemId?.trim();
    const worksheetName = body?.worksheetName?.trim();
    if (!driveId || !itemId || !worksheetName) {
      throw new BadRequestException(
        'Cần driveId, itemId, worksheetName trong body JSON',
      );
    }
    return this.taskTrackingService.previewPublishThreads({
      driveId,
      itemId,
      worksheetName,
      toneKey: body?.toneKey,
    });
  }

  @Post('publish-threads')
  @HttpCode(200)
  async publishThreads(
    @Body()
    body: {
      driveId?: string;
      itemId?: string;
      worksheetName?: string;
      teamId?: string;
      channelId?: string;
      toneKey?: string;
    },
  ) {
    const driveId = body?.driveId?.trim();
    const itemId = body?.itemId?.trim();
    const worksheetName = body?.worksheetName?.trim();
    if (!driveId || !itemId || !worksheetName) {
      throw new BadRequestException(
        'Cần driveId, itemId, worksheetName trong body JSON',
      );
    }
    return this.taskTrackingService.publishScreenThreads({
      driveId,
      itemId,
      worksheetName,
      teamId: body?.teamId,
      channelId: body?.channelId,
      toneKey: body?.toneKey,
    });
  }

  //ngay lập tức chạy milestone quản lý task
  @Post('run-milestones')
  @HttpCode(200)
  async runMilestones() {
    return this.taskQueueScheduler.taskMilestoneQueueRunImmediately()
    // return this.taskTrackingService.processMilestones();
  }
}
