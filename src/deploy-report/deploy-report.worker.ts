import { Processor, WorkerHost } from '@nestjs/bullmq';
import { JOB_NAME, QUEUE_NAME } from "src/queue/queue.constant";
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { DeployReportService } from './deploy-report.service';

@Processor(QUEUE_NAME.DAILY_SUMMARY) //decorator tự động nhận job từ queue và xử lý
export class DailySummaryWorker extends WorkerHost {
    private readonly log = new Logger(DailySummaryWorker.name);
    constructor( private readonly deployReportService: DeployReportService) {
        super();
    }

    async process(job: Job<any>): Promise<void> {
        this.log.log(`Processing job ${job.id} with data is: ${JSON.stringify(job.data)}`);
        switch (job.name) {
            case JOB_NAME.DAILY_SUMMARY:
                await this.deployReportService.runDailySummaryCron();
                break;

            case JOB_NAME.DAILY_SUMMARY_RUNNOW:
                if (job.data?.triggerMode !== 'manual-run-immediately-daily' || !job.data?.projectId) {
                    throw new Error(`Invalid run-now payload: ${JSON.stringify(job.data)}`);
                }
                await this.deployReportService.runDailySummaryNow(job.data.projectId);
                break;
            default:
                throw new Error(`Invalid job name: ${job.name}`);
        }
    }
 
}