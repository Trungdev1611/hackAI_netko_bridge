import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TaskTrackingQueueService } from './task-tracking.queue.service';
import { TaskTrackingService } from './task-tracking.service';

@Controller('task-tracking')
export class TaskTrackingController {
  constructor(
    private readonly task: TaskTrackingService,
    private readonly queue: TaskTrackingQueueService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  list() {
    return this.task.listAll();
  }

  @Get('templates')
  templates() {
    return this.task.listTemplates();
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
    return this.task.scanMissingAssignees({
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
    return this.task.previewPublishThreads({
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
    return this.task.publishScreenThreads({
      driveId,
      itemId,
      worksheetName,
      teamId: body?.teamId,
      channelId: body?.channelId,
      toneKey: body?.toneKey,
    });
  }

  @Post('run-milestones')
  @HttpCode(200)
  async runMilestones() {
    const useQueue = (this.config.get<string>('BULLMQ_MANUAL_TRIGGERS_USE_QUEUE') ?? 'true')
      .trim()
      .toLowerCase();
    if (['0', 'false', 'no', 'off'].includes(useQueue)) {
      return this.task.runMilestoneRunner('manual');
    }
    return this.queue.enqueueMilestoneRun('manual');
  }
}
