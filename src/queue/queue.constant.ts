//cái này là dùng để add vào trong queue và gọi ra sử dụng trong workers
export const JOB_NAME = {
  DAILY_SUMMARY: 'daily-summary',
  DAILY_SUMMARY_RUNNOW: 'daily-summary-runnow',
  TASK_MILESTONE: 'task-milestone',
};

//cái này là connection to the queue
export const QUEUE_CONNECTION = `BULLMQ_CONNECTION`;

export const ConnectionOptions = {
  host: process.env.REDIS_HOST,
  port: process.env.REDIS_PORT,
  password: process.env.REDIS_PASSWORD,
};

//cái này là DI token để inject vào service và khai báo trong module
export const DI_TOKEN = {
    TASK_MILESTONE: Symbol('TASK_MILESTONE'),
    DAILY_SUMMARY: Symbol('DAILY_SUMMARY'),
}

//cái này là queue-name để inject vào service và khai báo trong module
export const QUEUE_NAME = {
    TASK_MILESTONE: 'TASK_MILESTONE_QUEUE_NAME',
    DAILY_SUMMARY: 'DAILY_SUMMARY_QUEUE_NAME',
}

//declare default option for the queue
export const DEFAULT_JOB_OPTIONS = {
  removeOnComplete: true, //remove the job after it is completed
  removeOnFail: true, //remove the job after it fails
  attempts: 3, //attempts to retry the job 3 times
  backoff: {
    type: 'exponential',
    delay: 5000,
  },
}