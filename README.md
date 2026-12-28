# BÀI THỰC HÀNH SỐ 6: KẾT NỐI QUY TRÌNH VÀ KIỂM THỬ CÁC DỊCH VỤ (SOA)

- **Sinh viên:** Huỳnh Ngọc Khang
- **MSSV:** 4651050116
- **Lớp:** K46D - Nhóm 5
- **Môn học:** Phát triển phần mềm hướng dịch vụ (SOA)

---

## Hình ảnh minh chứng kiểm thử giao diện, JWT, Swagger & CSDL `workflow_db`

### 1. Đăng nhập xác thực JWT (cổng `3000`) & trạng thái 4 dịch vụ (`3000`–`3003`) + Circuit Breaker
![Đăng nhập JWT và trạng thái 4 microservice](docs/01-login-jwt-health.png)

### 2. Bước 1 — Chọn sản phẩm từ Product Service (`GET :3001/products`) & tính toán giỏ hàng
![Chọn sản phẩm và giỏ hàng](docs/02-chon-san-pham-gio-hang.png)

### 3. Bước 2 — Tạo đơn hàng, thêm `order_items`, trừ tồn kho & Live SOA Trace
![Tạo đơn hàng và Live SOA Trace](docs/03-tao-don-va-live-trace.png)

### 4. Bước 3 & 4 — Quản lý đơn hàng (`completed`, `cancelled`), cập nhật trạng thái & tạo báo cáo
![Quản lý đơn hàng và tạo báo cáo](docs/04-quan-ly-don-hang.png)

### 5. Bước 5 — Thống kê KPI bán hàng, biểu đồ doanh thu/giá vốn/lợi nhuận & chi tiết báo cáo
![Thống kê bán hàng và chi tiết báo cáo](docs/05-thong-ke-bao-cao.png)

### 6. Dữ liệu nhật ký thực thi quy trình trong CSDL riêng `workflow_db.workflow_executions`
![Lịch sử thực thi quy trình trong workflow_db](docs/06-lich-su-workflow-db.png)

### 7. Kiểm thử RESTful API & xác thực JWT qua Swagger UI (`http://localhost:3004/api-docs`)
![Swagger UI Workflow Service](docs/07-swagger-api.png)

---

## 1. Mục tiêu và Công nghệ sử dụng

- **Công nghệ:** NestJS (TypeScript), TypeORM, MySQL (`mysql2`) / SQLite cục bộ (`sql.js`), `@nestjs/axios`, `@nestjs/swagger`, `class-validator`, Jest, oxlint, HTML/CSS/JS thuần, Postman.
- **Mục tiêu:**
  - Xây dựng dịch vụ điều phối quy trình bán hàng `workflow-service` (cổng `3004`, CSDL riêng `workflow_db`) kết nối trọn vẹn các dịch vụ độc lập của Bài 2–5 thông qua RESTful API + xác thực JWT.
  - Kiểm thử đầy đủ quy trình qua **Trình duyệt Web Client**, **Swagger UI**, **Postman** và **kiểm thử tự động (Jest + E2E)**.

---

## 2. Kiến trúc tổng thể SOA và Quản lý dữ liệu phi tập trung

| Dịch vụ | Vai trò | Cổng | Cơ sở dữ liệu độc lập |
| :--- | :--- | :---: | :--- |
| **Auth Service** (Bài 2) | Đăng ký, đăng nhập, cấp & xác thực JWT (`/login`, `/register`, `/auth`) | `3000` | `auth_db` (`users`) |
| **Product Service** (Bài 3) | Quản lý sản phẩm, giá bán, giá gốc, tồn kho (`/products`) | `3001` | `product_db` (`products`) |
| **Order Service** (Bài 4) | Quản lý đơn hàng và chi tiết mặt hàng (`/orders`, `/order_items`) | `3002` | `order_db` (`orders`, `order_items`) |
| **Report Service** (Bài 5) | Tạo báo cáo và thống kê bán hàng (`/reports/orders`, `/reports/products`) | `3003` | `report_db` (`order_reports`, `product_reports`) |
| **Workflow Service** (Bài 6) | Điều phối quy trình bán hàng, lưu vết thực thi, Web Client & Swagger | **`3004`** | **`workflow_db` (`workflow_executions`)** |

```mermaid
flowchart LR
    Client["Web Client / Postman / Swagger\n(JWT Bearer Token)"]
    WF["Workflow Service (NestJS)\nlocalhost:3004\nAuthMiddleware + CircuitBreaker"]
    AUTH["Auth Service\nlocalhost:3000"]
    PS["Product Service\nlocalhost:3001"]
    OS["Order Service\nlocalhost:3002"]
    RS["Report Service\nlocalhost:3003"]
    DBW[("workflow_db")]
    DB0[("auth_db")]
    DB1[("product_db")]
    DB2[("order_db")]
    DB3[("report_db")]

    Client --> WF
    WF --> AUTH
    WF --> PS
    WF --> OS
    WF --> RS
    WF --- DBW
    AUTH --- DB0
    PS --- DB1
    OS --- DB2
    RS --- DB3
```

---

## 3. Áp dụng lý thuyết từ Bài giảng Phát triển phần mềm hướng dịch vụ

| Nội dung lý thuyết trong bài giảng | Cách áp dụng trong dự án |
| :--- | :--- |
| **Chương 4 (Mục 4.2.1) — Tiến trình nghiệp vụ theo Orchestration** | `WorkflowService` (`src/workflow/workflow.service.ts`) điều phối tập trung luồng đặt hàng, cập nhật trạng thái thanh toán/vận chuyển, lập báo cáo và luồng 1-Click (`/workflow/purchase`). |
| **Chương 4 (Mục 4.3.2.1) — Giao dịch chạy dài & Bồi thường (LRT / Saga)** | Khi trừ tồn kho hoặc thêm `order_items` gặp lỗi giữa chừng, hệ thống tự động hoàn tác tồn kho đã trừ và xóa đơn hàng dở dang. Khi hủy đơn `pending → cancelled`, tự động hoàn trả tồn kho về Product Service. |
| **Chương 5 (Mục 5.2) — Kiến trúc RESTful** | Tài nguyên chuẩn danh từ (`/products`, `/orders`, `/order_items`, `/reports/*`), ánh xạ đúng CRUD sang `POST`/`GET`/`PUT`/`DELETE`, stateless với JWT Bearer token và mã trạng thái HTTP chuẩn (`200`, `201`, `400`, `401`, `404`, `409`, `503`). |
| **Chương 5 (Mục 5.3.2.2) — Chịu lỗi bằng Kỹ thuật ngắt mạch (Circuit Breaker)** | `CircuitBreaker` (`src/workflow/circuit-breaker.ts`) tách riêng cho từng dịch vụ `auth`/`product`/`order`/`report` với 3 trạng thái `CLOSED → OPEN → HALF_OPEN` (ngưỡng 3 lỗi liên tiếp, trả nhanh `HTTP 503`). |
| **Chương 5 (Mục 5.3.2.3) — Quản lý dữ liệu phi tập trung** | Mỗi dịch vụ sở hữu CSDL riêng (`auth_db`, `product_db`, `order_db`, `report_db`, `workflow_db`); `workflow-service` chỉ truy cập `workflow_db` và giao tiếp dịch vụ con qua HTTP API. |
| **Chương 5 (Mục 5.3.2.5) — Giao tiếp qua API Gateway / Facade** | `workflow-service` đóng vai trò cổng mặt tiền cho Web Client, chuyển tiếp nguyên JWT header và tổng hợp vết gọi API (`steps_log`). |

---

## 4. Cơ sở dữ liệu riêng (`workflow_db`)

Script tạo cơ sở dữ liệu MySQL: [database/workflow_db.sql](database/workflow_db.sql) — bảng `workflow_executions` lưu `order_id`, `order_report_id`, thông tin khách hàng, phương thức thanh toán/vận chuyển, `status` (`created`, `completed`, `reported`, `cancelled`) và `steps_log` (JSON).

`workflow-service` hỗ trợ 2 chế độ cấu hình trong `.env`:
- `DB_TYPE=mysql`: kết nối trực tiếp MySQL / MySQL Workbench.
- `DB_TYPE=sqljs` (mặc định khi chạy thử nhanh): lưu bền vững ra file `data/workflow_db.sqlite` qua TypeORM, không cần cài MySQL server trước.

---

## 5. Danh sách API chính của `workflow-service` (cổng `3004`)

| Nhóm | Phương thức | Endpoint | Mô tả nghiệp vụ |
| :--- | :---: | :--- | :--- |
| **Hệ thống & Auth** | `GET` | `/api/health` | Kiểm tra trạng thái 4 dịch vụ (`3000`–`3003`) & Circuit Breaker |
| **Hệ thống & Auth** | `POST` | `/api/auth/login` | Đăng nhập qua `POST :3000/login` (tự mã hóa Base64) lấy JWT `access_token` |
| **Hệ thống & Auth** | `POST` | `/api/auth/register` | Đăng ký tài khoản mới qua `POST :3000/register` |
| **Bước 1** | `GET` | `/workflow/products` | Lấy danh sách sản phẩm (`GET :3001/products`), gắn `stockStatus` |
| **Bước 2** | `POST` | `/workflow/orders` | Kiểm tra kho → `POST :3002/orders` → `POST :3002/order_items` → `PUT :3001/products/:id` trừ kho |
| **Bước 2 (bổ sung)** | `POST` | `/workflow/orders/:id/items` | Thêm sản phẩm vào đơn `pending` và trừ tồn kho |
| **Bước 3** | `PUT` | `/workflow/orders/:id/status` | Cập nhật trạng thái thanh toán/vận chuyển (`completed`), hoàn kho nếu `cancelled` |
| **Bước 4** | `POST` | `/workflow/orders/:id/reports` | Gọi `POST :3003/reports/orders` & `POST :3003/reports/products`, lưu vết vào `workflow_db` |
| **1-Click** | `POST` | `/workflow/purchase` | Chạy liên hoàn toàn bộ Bước 1 → Bước 4 trong 1 yêu cầu |
| **Bước 5** | `GET` | `/workflow/reports/orders` | Thống kê báo cáo đơn hàng (`GET :3003/reports/orders`) |
| **Bước 5** | `GET` | `/workflow/reports/orders/:id` | Chi tiết báo cáo một đơn hàng (`GET :3003/reports/orders/:id`) |
| **Bước 5** | `GET` | `/workflow/reports/products` | Thống kê báo cáo sản phẩm (`GET :3003/reports/products`) |
| **Bước 5** | `GET` | `/workflow/reports/products/:id` | Chi tiết báo cáo một sản phẩm (`GET :3003/reports/products/:id`) |
| **Bước 5** | `GET` | `/workflow/reports/summary` | Tổng hợp KPI doanh thu, giá vốn, lợi nhuận, biên lợi nhuận % và xếp hạng sản phẩm |
| **Nhật ký DB** | `GET` | `/workflow/history` & `/workflow/history/:id` | Đọc lịch sử thực thi quy trình và `steps_log` từ `workflow_db.workflow_executions` |

> Toàn bộ endpoint `/workflow/*` yêu cầu header `Authorization: Bearer <token>` được xác thực qua `AuthMiddleware` → `http://localhost:3000/auth`.

---

## 6. Hướng dẫn cài đặt, chạy và kiểm thử

### Cài đặt & chạy `workflow-service` (cổng `3004`)
```bash
npm install
cp .env.example .env   # Đặt DB_TYPE=mysql nếu dùng MySQL Workbench, hoặc để mặc định DB_TYPE=sqljs
npm run start:dev
```

Khởi chạy cùng 4 dịch vụ độc lập từ các bài thực hành trước:
- **Auth Service (Bài 2):** `http://localhost:3000`
- **Product Service (Bài 3 — `RoyLab404/SOA-5`):** `http://localhost:3001`
- **Order Service (Bài 4 — `RoyLab404/SOA-BTH4`):** `http://localhost:3002`
- **Report Service (Bài 5 — `RoyLab404/SOA-BTH5`):** `http://localhost:3003`
- **Workflow Service (Bài 6 — repo này):** `http://localhost:3004`
  - **Web Client:** `http://localhost:3004/`
  - **Swagger UI:** `http://localhost:3004/api-docs`
  - **Postman Collection:** Import [docs/SOA-BTH6.postman_collection.json](docs/SOA-BTH6.postman_collection.json)

### Chạy kiểm thử tự động & kiểm tra mã nguồn
```bash
npm run build      # Biên dịch TypeScript
npm run lint       # oxlint src/ test/ (0 warnings, 0 errors)
npm test           # Jest unit tests (CircuitBreaker, WorkflowService, Compensation, Restock)
npm run test:e2e   # Jest E2E TypeScript (đủ quy trình BTH6 + JWT 401 + workflow_db)
```
