# Learning Path Backend (Bam Sat Du An Nay)

Muc tieu: len trinh backend that chien tu chinh project `hackAI`, khong chi hoc syntax NestJS.

## Trang thai hien tai (cap nhat nhanh)

- [PARTIAL] Tuan 1 Task 1: Da chuyen luong chay sang BullMQ, nhung van con import/comment cron cu trong code.
- [DONE] Tuan 1 Task 2: Worker da tach case scheduled/run-now va co validate payload cho run-now.
- [TODO] Tuan 1 Task 3: Chua dat `jobId` de dedup.
- [PARTIAL] Tuan 2 Task 1: Da co retry/backoff mac dinh, chua tach theo tung loai job + chua co retry logging ro.
- [TODO] Tuan 2 Task 2-3: Chua co idempotency key va quy trinh DLQ/replay ro rang.
- [TODO] Tuan 3: Chua co `/health`, metrics, structured logging day du.
- [TODO] Tuan 4: Chua thay test worker/scheduler/run-now.
- [TODO] Tuan 5-6: Chua thay outbox, env strategy theo moi truong, runbook van hanh.

## Cach dung file nay

- Moi ngay lam 1-2 task nho, commit theo tung buoc.
- Moi task co `Done when` de tu check.
- Uu tien chat luong: test + logs + giai thich trade-off.

## Roadmap 6 tuan

## Tuan 1 - On dinh nen tang queue/job

### Task 1: Lam sach migration tu Cron sang BullMQ [PARTIAL]
- Xoa cac import/decorator cron cu khong con dung.
- Chot naming rule: `QUEUE_NAME`, `JOB_NAME`, `DI_TOKEN`.
- Viet 1 doan doc ngan trong `README.md`: "luong job hien tai chay nhu the nao".
- Done when:
  - Khong con `@Cron(...)` dang active.
  - `run-now` va `scheduled` deu di qua queue.
  - Build pass.

### Task 2: Chot luong worker [DONE]
- Moi worker xu ly ro 2 case: scheduled va run-now.
- Validate payload ngay dau `process(job)`.
- Khong cho default silently fail.
- Done when:
  - Sai payload thi fail co log ro.
  - Dung payload thi xu ly thanh cong.

### Task 3: Job dedup can ban [TODO]
- Dat `jobId` cho cac job repeat/manual de tranh enqueue trung khong can thiet.
- Done when:
  - Goi run-now lien tuc khong tao rac job trung vo han.

## Tuan 2 - Reliability thuc chien

### Task 1: Retry/backoff strategy [PARTIAL]
- Tach config retry cho tung loai job (deploy summary vs milestone).
- Ghi ro ly do chon `attempts`, `backoff`.
- Done when:
  - Co config rieng cho tung job.
  - Co log cho lan retry thu bao nhieu.

### Task 2: Idempotency [TODO]
- Dam bao job chay lai khong gay gui trung message/ghi trung du lieu.
- Them "idempotency key" theo project+date hoac project+sha tuy case.
- Done when:
  - Chay lai cung job 2-3 lan khong tao side-effect trung.

### Task 3: DLQ / failed-job handling [TODO]
- Dinh nghia quy trinh xu ly job fail (giu lai, thong bao, replay).
- Done when:
  - Co huong dan "job fail thi lam gi" trong docs.

## Tuan 3 - Observability (de debug nhu project that)

### Task 1: Structured logging [PARTIAL]
- Log theo JSON-like fields: `jobName`, `jobId`, `projectId`, `triggerMode`, `durationMs`, `status`.
- Done when:
  - Co the tim full trace cua 1 job tu luc enqueue den luc done/fail.

### Task 2: Health check [TODO]
- Tao endpoint `/health` gom: app, db, redis, queue.
- Done when:
  - Biet nhanh component nao down.

### Task 3: Metrics can ban [TODO]
- Dem so job success/fail theo loai.
- Dem thoi gian xu ly trung binh.
- Done when:
  - Co dashboard text don gian hoac endpoint metrics.

## Tuan 4 - Testing that su dung duoc

### Task 1: Unit tests cho worker/scheduler [TODO]
- Test `deploy-report.worker` va `task-tracking.worker`.
- Mock service, assert routing theo `job.name`.
- Done when:
  - Co test cho case happy + invalid payload.

### Task 2: Integration test voi Redis test env [TODO]
- Test enqueue -> worker process -> ket qua.
- Done when:
  - Chay test thay duoc luong end-to-end toi thieu 1 job.

### Task 3: Regression test cho run-now API [TODO]
- Test controller `run-now` co enqueue dung payload (`projectId`, `triggerMode`).
- Done when:
  - Refactor ma khong vo tinh lam mat payload nua.

## Tuan 5 - Database & API design

### Task 1: Outbox/event log nhe [TODO]
- Ghi lai lich su event quan trong cua job vao DB (queued, started, done, failed).
- Done when:
  - Co the tra cuu history 1 job theo project.

### Task 2: API contracts [PARTIAL]
- Chot schema response cho endpoint run-now va ops.
- Them validation DTO ro rang.
- Done when:
  - API tra response nhat quan, de frontend consume.

### Task 3: Performance can ban [PARTIAL]
- Them timeout/circuit breaker cho external calls quan trong.
- Done when:
  - Job khong bi treo vo han khi API ngoai cham.

## Tuan 6 - Deployment + van hanh

### Task 1: Env strategy [TODO]
- Tach ro `.env.local`, `.env.staging`, `.env.production`.
- Validate env khi app startup.
- Done when:
  - Thieu env quan trong thi fail-fast ngay luc boot.

### Task 2: Chay production-like [TODO]
- Chay app + redis + db bang docker compose production-like.
- Done when:
  - Reboot stack van phuc hoi va tiep tuc schedule on dinh.

### Task 3: Runbook [TODO]
- Viet file runbook: restart, check logs, replay failed jobs, rollback.
- Done when:
  - Nguoi khac cam runbook van co the van hanh duoc.

## Muc tieu ky thuat can dat sau 6 tuan

- Tu tin giai thich trade-off: cron vs queue, sync vs async, retry vs fail-fast.
- Tu thiet ke duoc 1 luong job production-like tu A-Z.
- Tu debug duoc loi queue/worker/redis khong can doan mo.
- Co test + docs + runbook du dung cho portfolio.

## Checklist moi PR (bat buoc)

- Co test hoac ly do hop ly khi chua co test.
- Co log du de trace.
- Co xu ly loi ro rang.
- Khong pha backward compatibility endpoint quan trong.
- Cap nhat docs neu thay doi luong chay.

## Tiep theo nen lam ngay (3 viec)

1. [DANG LAM] Don sach cron cu (import/decorator/comment) de codebase "clean migration".
2. [CHUA LAM] Them test cho `deploy-report.worker` (routing `DAILY_SUMMARY` vs `DAILY_SUMMARY_RUNNOW`).
3. [CHUA LAM] Them health check cho redis + queue.

