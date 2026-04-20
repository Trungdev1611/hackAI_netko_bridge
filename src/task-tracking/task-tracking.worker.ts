import { Processor, WorkerHost } from '@nestjs/bullmq';
import { JOB_NAME, QUEUE_NAME } from "src/queue/queue.constant";
import { TaskTrackingService } from './task-tracking.service';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';

@Processor(QUEUE_NAME.TASK_MILESTONE) //decorator tự động nhận job từ queue và xử lý
export class TaskTrackingWorker extends WorkerHost {
    private readonly log = new Logger(TaskTrackingWorker.name);
    constructor( private readonly taskTrackingService: TaskTrackingService) {
        super();
    }

    async process(job: Job<any>): Promise<void> {
        this.log.log(`Processing job ${job.id} with data is: ${JSON.stringify(job.data)}`);
        switch (job.name) {
            case JOB_NAME.TASK_MILESTONE: //cả manual và cron đều chạy vào đây
                await this.taskTrackingService.processMilestones(job.data);
                break;
            default:
                throw new Error(`Invalid job name: ${job.name}`);
        }
    }
 
}