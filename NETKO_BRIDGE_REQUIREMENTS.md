# Netko Bridge — Tóm tắt ý tưởng & yêu cầu

Tài liệu này mô tả toàn bộ bối cảnh và yêu cầu để đánh giá **tính khả thi** (kỹ thuật, chi phí API, độ phức tạp tích hợp) với công cụ hoặc đội ngũ khác.

---

## 1. Tên & mục tiêu

- **Tên dự án:** Netko Bridge  
- **Mục tiêu:** Tự động đọc dữ liệu từ **Google Sheets** (quản lý nhân sự / tiến độ dự án) và đồng bộ với **Microsoft Teams**: tạo bài đăng, thread, reply, tag người liên quan — **tránh spam** nhờ cơ chế so sánh trạng thái (hash) và lưu `thread_id` trong database.

---

## 2. Bối cảnh nghiệp vụ

- Công ty dùng **Google Sheets** để theo dõi:
  - Dạng **RACI** (module/screen × vai trò BE, FE, PM/BA, QC, BOD), có thể có **cấu trúc cha–con** (ví dụ nhóm *Reservation* với các màn *Course*, *Accommodation*).
  - Hoặc dạng **milestone / task**: một task logic (cùng Milestone, System, Module, Screen/Task) **tách nhiều dòng**, mỗi dòng một **role** (RD, BE, FE, TEST) + **Assignee** + **Status** (Resolved, In Progress, …).

- **Mapping người:** Tên trên sheet (ví dụ `HaiPV`, `DuongNT`) **không tự khớp** với user Teams — cần **bảng ánh xạ** (mã trên sheet → email Azure AD / Teams user id).

---

## 3. Hành vi mong muốn (chức năng)

### 3.1 Nhập cấu hình

- Người dùng nhập **link Google Sheet** (và có thể chọn sheet/tab nếu cần).
- **Map nhân sự trong app:**
  - Nhập **một lần đầu** (hoặc import / xin HR): mã trên sheet ↔ email (hoặc id Teams).
  - **Nhân sự mới:** bổ sung dòng vào danh sách; các lần sync sau **dùng lại** list đó.
- **Không** dựa vào localStorage/cookie + static hosting làm nơi lưu “nguồn sự thật” cho map + sync (xem mục 5).

### 3.2 Đồng bộ & chống spam (Sync & Hash)

- Đọc từng **dòng** (hoặc **nhóm dòng** theo quy tắc gộp — xem 3.4).
- Tính **hash** (ví dụ SHA-256) từ nội dung đã chuẩn hóa của dòng/nhóm (các ô liên quan: screen, roles, assignee, status, …).
- Lưu trong DB: `module/task key`, `hash`, `teams_thread_id` (nếu đã tạo), v.v.
- **Cron** định kỳ (ví dụ mỗi 10 phút):
  - **Hàng/nhóm mới** (chưa có trong DB) → tạo **thread/post mới** trên Teams, lưu `thread_id`.
  - **Hàng/nhóm cũ nhưng hash khác** → **reply** vào đúng `thread_id`, không tạo post trùng lặp mỗi lần chạy.

### 3.3 Nội dung bài đăng

- **OpenAI (tùy chọn):** format nội dung post/reply cho dễ đọc, chuyên nghiệp — **không bắt buộc**; có thể thay bằng template cố định trong code để tiết kiệm chi phí.
- **Tag trên Teams:** dùng mapping → **Microsoft Graph** (mentions). Người chưa map: ghi trong text hoặc fallback (ví dụ thông báo chung / @channel nếu chính sách cho phép).

### 3.4 Gộp nhiều dòng / “cùng screen”

- **RACI có cha–con:** Có thể **giữ layout** và suy ra cha–con trong code (đọc tuần tự, biến `currentParent`), hoặc **thêm một cột** (ví dụ `ThreadKey` / `Group`) để gộp **chắc chắn** hơn — không bắt buộc đổi toàn bộ bố cục.
- **Sheet milestone (nhiều dòng = một task):** Gộp theo khóa ví dụ  
  `Milestone + System + Module + Screen/Task`  
  → một **nhóm** = một thread (hoặc một luồng thông báo):
  - **Post đầu:** tag **tất cả assignee** khác nhau trong nhóm (union).
  - **Khi có thay đổi status** (ví dụ Resolved): phát hiện bằng hash → **reply** thông báo.
  - **Ưu tiên:** tag **người “kế tiếp”** theo pipeline role có thể **cấu hình** (ví dụ `RD → BE → FE → TEST`), dựa trên dòng **In Progress** hoặc bước tiếp sau Resolved.  
  - **Nếu không xác định được next:** chấp nhận **thông báo chung** / tag toàn nhóm.

### 3.5 Preview trước khi gửi Teams

- Các bài được **tạo sẵn (draft)** để **xem trước** trên app.
- Chỉ khi người dùng **xác nhận** mới **push** lên Teams (tạo post/thread thật).

### 3.6 “Ai đã sửa trên Sheet?”

- **Không** coi là yêu cầu bắt buộc nếu chỉ đọc giá trị ô: biết **nội dung thay đổi** (diff/hash) là đủ cho MVP.  
- Biết **đúng user Google** nào sửa cần cơ chế bổ sung (revision history, Apps Script, …) — **ngoài phạm vi** nếu không cam kết thêm.

---

## 4. Stack kỹ thuật (dự kiến)

| Thành phần | Lựa chọn |
|------------|----------|
| Backend | **NestJS** (Node.js) |
| Database | **PostgreSQL** + **Prisma ORM** (hoặc SQLite nếu đơn giản hóa) |
| Google Sheets | API, ví dụ thư viện `google-spreadsheet` / Sheets API |
| Microsoft Teams | **Microsoft Graph** (thread, reply, mentions) — webhook đơn giản hơn nhưng thường **hạn chế** cho luồng thread/reply đầy đủ |
| AI (tuỳ chọn) | **OpenAI API** — chỉ format văn bản |
| Lập lịch | Cron trong NestJS (`@nestjs/schedule` hoặc tương đương) |

---

## 5. Kiến trúc triển khai (ràng buộc)

- **Cần backend + DB** để lưu: map nhân sự, hash, `thread_id`, draft, cấu hình sheet — và để **giữ bí mật** API credentials.
- **GitHub Pages + localStorage** **không** thay thế được: không chạy cron an toàn, không bảo vệ key, dữ liệu không dùng chung giữa máy.
- Deploy backend: Render, Railway, Fly.io, VPS, … (tùy chọn).

---

## 6. Credential / API cần có (tổng quan)

- **Google Cloud:** bật Sheets API; Service Account (JSON) hoặc OAuth; Sheet **share** cho account đó.  
- **OpenAI:** API key — **chỉ khi** dùng bước format AI.  
- **Azure / Microsoft 365:** App Registration (client id, tenant id, client secret), quyền Graph phù hợp (gửi tin kênh, đọc user để mention, …), có thể cần **admin consent**.  
- **Database:** connection string.

*(Chi phí: thường **OpenAI tính theo usage**; Teams/Graph trong phạm vi tenant M365 — không phải “trả phí theo từng post” kiểu SMS; Google Sheets có quota miễn phí đủ cho sync định kỳ vừa phải.)*

---

## 7. Rủi ro / điểm cần làm rõ khi hỏi khả thi

1. **Quyền Azure AD** trên tenant công ty (consent, policy).  
2. **Chính xác gộp nhóm:** RACI cha–con vs cột `ThreadKey`; milestone — đủ ổn định với khóa `Milestone+System+Module+Screen`.  
3. **Thứ tự role “next assignee”** — cấu hình cố định trong app vs đọc từ sheet.  
4. **Rate limit** Graph / Sheets khi tăng tần suất cron hoặc sheet lớn.

---

## 8. Câu hỏi gợi ý khi hỏi Claude (hoặc đội kỹ thuật) về khả thi

- Với yêu cầu trên, **luồng hash + DB + Graph** có đủ để tránh spam và hỗ trợ reply theo thread không?  
- **Incoming webhook** có đủ cho **thread + mention** hay nên **Graph-only**?  
- Cách **nhẹ nhất** để MVP: preview + map email + post đầu + reply khi đổi hash?  
- Rủi ro **bảo mật** khi lưu service account và Graph secret trên PaaS?

---

*Tài liệu được tổng hợp theo các phiên trao đổi về dự án Netko Bridge (Hackathon AI). Chỉnh sửa trực tiếp file này nếu yêu cầu thay đổi.*
