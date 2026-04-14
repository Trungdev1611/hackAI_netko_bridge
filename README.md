# Netko Bridge — đọc Excel trên Teams (Microsoft Graph)

Backend **NestJS** dùng **Microsoft Graph** để đọc nội dung file **Excel (.xlsx)** lưu trên **OneDrive / SharePoint** (kênh Teams dùng chung thư viện tài liệu).

## Chuẩn bị Azure AD

1. Trên [Azure Portal](https://portal.azure.com) → **Microsoft Entra ID** → **App registrations** → **New registration**.
2. Nếu dùng app-only thì tạo **Client secret** ở **Certificates & secrets** (Device Code không bắt buộc secret).
3. **API permissions**:
   - Nếu dùng **device code (delegated)**: thêm delegated scopes như `User.Read`, `Files.Read.All`, `Team.ReadBasic.All`, `Channel.ReadBasic.All`, `ChannelMessage.Send`, `User.Read.All`.
   - Nếu dùng **client credentials (application)**: thêm Application permissions bên dưới.
4. **Microsoft Graph** → **Application permissions**:
   - `Files.Read.All` — đọc file OneDrive/SharePoint mà app có quyền truy cập  
   - (tuỳ site) `Sites.Read.All` nếu file nằm trong site SharePoint và cần quyền rộng hơn  
   - **`Teamwork.Migrate.All`** — **bắt buộc** để **gửi tin vào channel Teams** khi backend dùng **client credentials** (app-only). Theo [bảng quyền Graph cho `POST .../channels/.../messages`](https://learn.microsoft.com/en-us/graph/api/channel-post-messages), với *Application* Microsoft chỉ liệt kê `Teamwork.Migrate.All`; **`Group.ReadWrite.All` (application) không thay thế** cho API này (quyền đó dùng cho resource khác / delegated).  
   - `ChannelMessage.Send` — **delegated** (tin thay mặt user đăng nhập), **không** có bản Application cho đúng use case app-only ở bảng trên.  
   - `Team.ReadBasic.All` — **liệt kê team** (`GET /teams/list-teams`)  
   - `Channel.ReadBasic.All` — **liệt kê channel** (`GET /teams/list-channels`)  
   - `User.Read.All` — tra user theo email để @mention (nếu chưa có)  
5. **Grant admin consent** cho tenant (đặc biệt sau khi thêm `Teamwork.Migrate.All` hoặc delegated scopes cần admin consent).

Ghi lại: **Directory (tenant) ID**, **Application (client) ID**, (tuỳ mode) **client secret** → điền vào `.env`.

## Lấy `driveId` và `itemId` của file Excel

- Mở [Graph Explorer](https://developer.microsoft.com/graph/graph-explorer), đăng nhập (delegated) hoặc dùng app (application) tùy cách bạn test.
- Ví dụ liệt kê file trong drive của site:
  - `GET https://graph.microsoft.com/v1.0/sites/{site-id}/drive/root/children`
- Hoặc từ link SharePoint, tra `drive` và `driveItem` theo [tài liệu Graph](https://learn.microsoft.com/en-us/graph/api/resources/driveitem).

Copy **driveId** và **itemId** của file `.xlsx` vào `.env` (`EXCEL_DRIVE_ID`, `EXCEL_ITEM_ID`) — **không bắt buộc** nếu chỉ dùng giao diện web với bước “dán link” (API `POST /excel/resolve` tự lấy hai ID).

## Gửi tin vào channel Teams

Trong `.env` thêm:

- `TEAMS_TEAM_ID` — ID của **team** (nhóm Microsoft Teams).  
- `TEAMS_CHANNEL_ID` — ID của **channel** (thường là `General` hoặc kênh khác).
- `TEAMS_DISABLE_MENTION` — đặt `true` để gửi message **không @mention** (hữu ích khi đang thiếu delegated `User.Read.All`/`Directory.Read.All` để tra email người dùng).

Lấy nhanh: [Graph Explorer](https://developer.microsoft.com/graph/graph-explorer) — `GET https://graph.microsoft.com/v1.0/me/joinedTeams` (delegated) hoặc `GET /teams?$filter=...` (tuỳ quyền); sau đó `GET /teams/{team-id}/channels` để lấy `id` từng channel.

## Chạy local — backend

```bash
cp .env.example .env
# Điền GRAPH_* (bắt buộc). EXCEL_* tùy chọn. TEAMS_* khi dùng gửi channel.
npm install
npm run start:dev
```

Nếu đặt `GRAPH_AUTH_MODE=device_code`, backend sẽ in ra link + mã đăng nhập trên terminal khi gọi Graph lần đầu.

Nếu đặt `GRAPH_AUTH_MODE=auth_code`, web có thể gọi:
- `GET /graph/login` (redirect sang Microsoft login)
- `GET /graph/callback` (Microsoft redirect về backend rồi quay lại `WEB_APP_URL`)
- `GET /graph/auth-status` (trạng thái đã login delegated hay chưa)

Mặc định API: `http://localhost:3000`.

## Giao diện web (React + Vite)

Terminal thứ hai:

```bash
cd web
npm install
npm run dev
```

Mở `http://localhost:5173`: dán **link chia sẻ** file Excel → chọn tab → preview → (tuỳ chọn) email để mention → **Gửi bảng preview lên Teams**.

Biến tùy chọn: `web/.env` với `VITE_API_URL=http://localhost:3000` nếu API không chạy cùng máy.

### API thử

| Method | URL | Mô tả |
|--------|-----|--------|
| GET | `/excel/status` | Graph đã cấu hình chưa |
| POST | `/excel/resolve` | Body JSON `{ "sharingUrl": "https://...sharepoint.com/..." }` → `driveId`, `itemId` |
| GET | `/excel/worksheets` | Danh sách sheet (dùng env hoặc `?driveId=&itemId=`) |
| GET | `/excel/used-range?worksheet=Sheet1` | Vùng dữ liệu (đã **giới hạn** theo `EXCEL_MAX_ROWS` / `EXCEL_MAX_COLS` hoặc `?maxRows=&maxCols=`) — tránh lỗi payload quá lớn |
| GET | `/excel/range?worksheet=Sheet1&address=A1:H50` | Một vùng cố định |
| GET | `/teams/list-teams` | Danh sách **team** (cần `Team.ReadBasic.All` Application) |
| GET | `/teams/list-channels?teamId=` | Danh sách **channel** của team (cần `Channel.ReadBasic.All` Application) |
| GET | `/teams/send-status` | `{ graphConfigured, hasEnvDefaults, hint }` — có thể gửi bằng chọn team/channel trên UI hoặc `.env` |
| POST | `/teams/channel-messages` | Body `{ "html": "...", "mentionEmails": [], "teamId": "?", "channelId": "?" }` — `teamId`/`channelId` tùy chọn (ưu tiên hơn `TEAMS_*` trong `.env`) |

Ví dụ:

```http
GET http://localhost:3000/excel/used-range?worksheet=Data
```

## Cấu trúc code

- `src/graph/graph.service.ts` — client Graph (Client Secret Credential).
- `src/excel-teams/excel-teams.service.ts` — `listWorksheets`, `readUsedRange`, `readRange`.
- `src/excel-teams/excel-teams.controller.ts` — REST cho bước sync / preview.
- `src/teams-channel/` — gửi tin HTML + mention vào channel Teams.
- `web/` — frontend Vite + React (dán link, preview, gửi Teams).

Có thể mở rộng sau: Prisma + hash + reply theo thread.
