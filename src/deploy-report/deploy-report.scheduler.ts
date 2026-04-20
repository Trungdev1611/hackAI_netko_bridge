//file này để khai báo các job manually của deploy report cần chạy manual
import { Inject, Injectable, Logger } from "@nestjs/common"
import { Queue } from "bullmq";
import { DI_TOKEN, JOB_NAME } from "src/queue/queue.constant"

@Injectable()
export class DeployReportSchedulerService {
    private readonly log = new Logger(DeployReportSchedulerService.name);
    constructor(
        @Inject(DI_TOKEN.DAILY_SUMMARY) private readonly dailySummaryQueue: Queue<any>
    ) {}
    async dailySummaryQueueRunImmediately(projectId: string) {
        return this.dailySummaryQueue.add(JOB_NAME.DAILY_SUMMARY_RUNNOW, { //bên worker sẽ xử lý JOB_NAME.DAILY_SUMMARY
            triggerMode: "manual-run-immediately-daily",
            projectId: projectId,
        }, {
            delay: 0, //run immediately
        });
    }
}