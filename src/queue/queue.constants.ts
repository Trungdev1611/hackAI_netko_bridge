export const QUEUE_NAMES = {
  DAILY_SUMMARY: 'daily-summary',
  TASK_MILESTONE: 'task-milestone',
} as const;

export const JOB_NAMES = {
  // Jobs names are stable identifiers for ops/debugging (BullMQ UI, logs, retries).
  // Keep them consistent across deployments to preserve repeatable jobs identity.
  DAILY_SUMMARY_RUN_PROJECT: 'daily-summary.run-project',
  DAILY_SUMMARY_RUN_ALL: 'daily-summary.run-all',
  TASK_MILESTONE_RUN: 'task-milestone.run',
} as const;

export type DailySummaryRunProjectPayload = {
  projectId: string;
  triggerMode: 'manual' | 'cron' | 'queue';
};

export type TaskMilestoneRunPayload = {
  triggerMode: 'manual' | 'cron' | 'queue';
};

// DI tokens (Symbols) avoid accidental collisions with string providers.
export const BULLMQ_CONNECTION = Symbol('BULLMQ_CONNECTION');
export const DAILY_SUMMARY_QUEUE = Symbol('DAILY_SUMMARY_QUEUE');
export const TASK_MILESTONE_QUEUE = Symbol('TASK_MILESTONE_QUEUE');
