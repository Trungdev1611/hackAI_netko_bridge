//file này để khai báo các job của task cần chạy manual
import { Inject, Injectable } from "@nestjs/common"
import { DI_TOKEN, JOB_NAME } from "src/queue/queue.constant"
import { Queue } from "bullmq"

@Injectable()
export class TaskQueueSchedulerService {
    constructor(
        @Inject(DI_TOKEN.TASK_MILESTONE) private readonly taskMilestoneQueue: Queue<any>
    ) {}
    async taskMilestoneQueueRunImmediately() {
        return this.taskMilestoneQueue.add(JOB_NAME.TASK_MILESTONE, {
            triggerMode: "manual-run-immediately",
        }, {
            delay: 0, //run immediately
        });
    }
}