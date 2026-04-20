import { Global, Module } from "@nestjs/common"
import { DEFAULT_JOB_OPTIONS, DI_TOKEN, JOB_NAME, QUEUE_CONNECTION, QUEUE_NAME } from "./queue.constant"
import { ConfigService } from "@nestjs/config"
import Redis from "ioredis"
import { QueueSchedulerService } from "./queue.scheduler.service"
import { Queue } from "bullmq"
import { TaskQueueSchedulerService } from "src/task-tracking/task.queue.scheduler"

@Global() // make the module global so it can be imported anywhere
@Module({
  providers: [
    {
      provide: QUEUE_CONNECTION, // provide the connection to the queue
      useFactory: (configService: ConfigService) => {
        // use factory to create the connection
        const redis_url = configService.get("REDIS_URL")
        if (!redis_url) {
          throw new Error("REDIS_URL is not set")
        }
        const redisInstance = new Redis(redis_url, {
            maxRetriesPerRequest: null, //no limit on the number of retries
            connectTimeout: 10000, //10 seconds
        })
        redisInstance.on("connect", () => {
            console.log("connected to redis successfully")
        })
        redisInstance.on("error", (error) => {
            console.error("error connecting to redis", error)
        })

        return redisInstance
      }, //use factory to create the connection
      inject: [ConfigService], //inject the config service to the factory
    },

    //connect các queue vào module
    {
        provide: DI_TOKEN.TASK_MILESTONE, //phải trùng với @Inject trong scheduler
        useFactory: (redis: Redis, config: ConfigService) => {
            return new Queue<any>(QUEUE_NAME.TASK_MILESTONE, { //phải trùng với name trong processor của worker
                connection: redis,
                defaultJobOptions: DEFAULT_JOB_OPTIONS,
            })
        },
        inject: [QUEUE_CONNECTION, ConfigService],
    },
    {
        provide: DI_TOKEN.DAILY_SUMMARY, //phải trùng với @Inject trong scheduler
        useFactory: (redis: Redis, config: ConfigService) => {
            return new Queue<any>(QUEUE_NAME.DAILY_SUMMARY, { //phải trùng với name trong processor của worker
                connection: redis,
                defaultJobOptions: DEFAULT_JOB_OPTIONS
            })
        },
        inject: [QUEUE_CONNECTION, ConfigService],
    },
    QueueSchedulerService,

  ],
  exports: [QUEUE_CONNECTION, DI_TOKEN.TASK_MILESTONE, DI_TOKEN.DAILY_SUMMARY], //export the connection to the queue and the scheduler service
})
export class QueueModule {}
