//file này để khai báo các  repeated job
import { Inject, Injectable } from "@nestjs/common"
import type { Queue } from "bullmq"
import { QUEUE_CONNECTION, JOB_NAME, QUEUE_NAME, DI_TOKEN } from "./queue.constant"
import { OnModuleInit } from "@nestjs/common"
import { ConfigService } from "@nestjs/config";

@Injectable()
export class QueueSchedulerService  implements OnModuleInit{
    constructor(
        private readonly configService: ConfigService,
        @Inject(DI_TOKEN.TASK_MILESTONE) //inject the task milestone queue
        private readonly taskMilestoneQueue: Queue<any>, //inject the task milestone queue

        @Inject(DI_TOKEN.DAILY_SUMMARY) //inject the daily summary queue
        private readonly dailySummaryQueue: Queue<any> //inject the daily summary queue
    ) {}

    //khai báo các job chạy lặp lại
    async onModuleInit() {
        //chạy milestone quản lý task mỗi 15 phút
        const mileStonePattern = this.configService.get('TASK_MILESTONE_CRON') || '*/15 * * * * *';

        await this.taskMilestoneQueue.add(JOB_NAME.TASK_MILESTONE, {
            triggerMode: "cron-15s-automatically",
        }, {
            repeat: {
                pattern: mileStonePattern,
            }
        })

        //chạy daily summary mỗi 17 giờ
        const dailySummaryPattern = this.configService.get('DAILY_SUMMARY_CRON') || '0 0 17 * * *';

        await this.dailySummaryQueue.add(JOB_NAME.DAILY_SUMMARY, {
            triggerMode: "daily-summary-automatically",
        }, {
            repeat: {
                pattern: dailySummaryPattern,
            }
        })
    }
}