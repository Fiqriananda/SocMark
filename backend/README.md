# SocMark — Backend API (NestJS + Prisma + PostgreSQL)

Backend REST API untuk platform **SocMark** yang dibangun dengan **NestJS 12**, **Prisma ORM**, **PostgreSQL**, **Swagger / OpenAPI**, dan integrasi **Ollama LLM**.

## 1. Setup & Menjalankan

### Prasyarat
- Node.js v20+
- PostgreSQL 15+ (lokal atau Neon PostgreSQL)

### Konfigurasi Environment (`backend/.env`)

```env
DATABASE_URL="postgresql://postgres:@localhost:5432/socmark?schema=public"
JWT_SECRET="replace-with-strong-secret"
CORS_ORIGIN="http://localhost:3000,http://127.0.0.1:3000"
FRONTEND_URL="http://localhost:3000"
PORT=3001

SMTP_HOST="smtp.gmail.com"
SMTP_PORT=465
SMTP_SECURE="true"
SMTP_USER="your-email@example.com"
SMTP_PASS="your-app-password"
EMAIL_FROM='"SocMark" <your-email@example.com>'

OLLAMA_API_KEY="your-ollama-api-key"
OLLAMA_MODEL="gemma4:31b"
```

### Instalasi, Migrasi & Seed

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
npm run start:dev
```

Swagger UI tersedia di `http://localhost:3001/docs` (dan `/api`).

## 2. Modul API Utama

| Prefix | Modul | Ringkasan Endpoint |
| :--- | :--- | :--- |
| `/auth` | Authentication | `POST /register`, `/login`, `/forgot-password`, `/reset-password` |
| `/api/v1/me` | RBAC & Roles | `GET /roles`, `POST /switch-role` |
| `/api/v1/onboarding` | Onboarding | `POST /creator`, `POST /merchant/kyc` |
| `/api/v1/users` | Users & Social Graph | `GET/PATCH /me`, `GET /:username`, `POST/DELETE /:id/follow`, `GET /:id/followers`, `/:id/following` |
| `/api/v1/feed` & `/api/v1/posts` | Shoppable Content | `GET /feed`, `POST /posts`, `GET /posts/:id`, `GET /:postId/products/:productId/quick-view`, likes & comments |
| `/api/v1/products` | Products | Public `GET /`, `GET /:id` (ID/slug); Merchant `POST /`, `PUT /:id`, `DELETE /:id` (archive) |
| `/api/v1/cart` | Shopping Cart | `GET/POST/DELETE /items`, `PATCH/DELETE /items/:id` (dengan atribusi kreator & self-purchase guard) |
| `/api/v1/checkout` | Checkout & Escrow | `POST /preview`, `POST /`, `POST /:orderId/pay` |
| `/api/v1/orders` | Orders & Escrow | `GET /`, `GET /:id`, `PATCH /bulk-status`, `PATCH /:id/status`, `PATCH /:id/ship`, `POST /:id/confirm-delivery`, `POST /:id/dispute` |
| `/api/v1/conversations` & `/api/v1/messages` | Direct Chat & Offers | `GET/POST /conversations`, `GET/POST /conversations/:id/messages`, `PATCH /messages/:id/offer` |
| `/api/v1/merchant` & `/api/v1/creator` | Seller & Creator Dashboards | `GET /merchant/dashboard`, `PATCH /merchant/shop`, `GET /creator/dashboard` |
| `/api/v1/admin` | Master Admin | `GET /overview`, `/stats`, `/users`, `/kyc`; `PATCH /users/:id/status`, `/users/:id/roles`, `/kyc/:id/review`, `/orders/:id/resolve-dispute` |
| `/api/v1/ai-bot` | AI Assistant | `POST /chat`, `POST /recommend`, `POST /seller-assist` |

## 3. Keamanan & RBAC

- Seluruh endpoint terproteksi memvalidasi **JWT Bearer token** dan peran aktif melalui `RbacGuard` (`X-Active-Role`: `REGULAR_USER`, `CONTENT_CREATOR`, `MERCHANT`, `ADMIN`).
- Validasi global menggunakan `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`, `helmet()`, CORS allowlist (`CORS_ORIGIN`), dan `ThrottlerGuard`.

## 4. Build & Pengujian

```bash
npm run test       # Menjalankan 18 suite / 197 unit test Vitest
npm run build      # Kompilasi NestJS ke dist/
npm run start:prod # Menjalankan build production
```
