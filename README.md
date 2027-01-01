# SocMark — Social Commerce Marketplace with Escrow & AI Assistant

**SocMark** is a full-stack social commerce marketplace combining an Instagram-style shoppable feed, creator affiliate attribution, multi-merchant marketplace, escrow-protected order lifecycle, buyer-seller negotiation chat, multi-role RBAC panels, and a grounded LLM AI assistant.

## Live Services

| Service | URL |
| :--- | :--- |
| Frontend (Vercel) | _Pending production deployment (Issue #54)_ |
| Backend API (Render) | _Pending production deployment (Issue #54)_ |
| Swagger API Docs | _`<RENDER_URL>/docs` (Local: `http://localhost:3001/docs`)_ |

## Tech Stack

- **Frontend**: Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4
- **Backend**: NestJS 12, TypeScript, Prisma ORM, Swagger / OpenAPI, Helmet, Throttler
- **Database**: PostgreSQL (Neon PostgreSQL in production)
- **AI Assistant**: Ollama Cloud LLM (`gemma4:31b`) with deterministic Prisma-grounded fallback
- **Testing**: Vitest (`18` test suites, `197` unit tests) & Playwright E2E verification

## Architecture Overview

```text
Next.js 16 Frontend (Vercel / localhost:3000)
        │  JWT Bearer + X-Active-Role header
        ▼
NestJS REST API + RbacGuard (Render / localhost:3001)
   ├── Auth, Users & Social Graph
   ├── Feed & Shoppable Posts (Product Pins & Attribution)
   ├── Products Catalog & Merchant CRUD
   ├── Multi-Merchant Cart, Checkout & Escrow Lifecycle
   ├── Direct Messaging & Price Offers
   ├── Onboarding (Creator Affiliate & Merchant KYC) + Admin Panel
   └── AI Assistant Bot (/chat, /recommend, /seller-assist)
        │
        ├──► Prisma ORM ──► PostgreSQL (Neon / Local)
        ├──► Ollama API (gemma4:31b)
        └──► SMTP Mailer (Password Reset)
```

## Key Features & Roles

- **Buyer (`REGULAR_USER`)**: Vertical shoppable feed, Explore/Discover with hashtag & shoppable filters, media-only post creation, multi-shop cart & escrow checkout, order tracking & delivery confirmation/dispute, direct chat & price offers, profile/follow graph, and Creator/Merchant onboarding.
- **Creator (`CONTENT_CREATOR`)**: Salla-style Creator Studio (`/creator`) with 5% affiliate commission analytics, conversion funnel, affiliate catalog promotion (`/feed?promoteProduct=<id>`), and interactive product pinning (up to 5 pins per post).
- **Merchant (`MERCHANT`)**: Salla-style Seller Center (`/merchant`) with revenue charts, product CRUD/edit/archive (`/merchant` & `/products`), storefront settings, and order fulfillment (`paid -> processing -> shipped -> delivered`).
- **Master Admin (`ADMIN`)**: Master Admin dashboard (`/admin`) for platform escrow overview, store directory, user & role management, merchant KYC approval/rejection, and escrow dispute resolution.
- **AI Shopping & Escrow Assistant**: Grounded chatbot widget & `/chat` assistant querying active products and authenticated user orders without inventing IDs or prices.

## Demo Accounts (Seeded)

All seeded demo accounts use password `Password123!`:

| Role Scope | Email | Username |
| :--- | :--- | :--- |
| All-in-One (Buyer + Creator + Merchant + Admin) | `super@socmark.id` | `super_socmark` |
| Merchant & Creator (`Sunday Supply`) | `merchant@socmark.id` | `sunday_supply` |
| Regular Buyer | `buyer@socmark.id` | `demo_buyer` |
| Platform Admin | `admin@socmark.id` | `admin_socmark` |

## Local Development Setup

### Prerequisites
- Node.js v20+
- PostgreSQL 15+

### 1. Backend (`http://localhost:3001`)

```bash
cd backend
npm install
cp .env.example .env
npx prisma migrate deploy
npx prisma db seed
npm run start:dev
```

Swagger UI is available at `http://localhost:3001/docs`.

### 2. Frontend (`http://localhost:3000`)

```bash
cd frontend
npm install
```

Create `frontend/.env`:

```env
NEXT_PUBLIC_API_URL="http://localhost:3001"
```

Start the frontend:

```bash
npm run dev
```

### 3. Build & Tests

```bash
# Backend unit tests & build
cd backend && npm run test && npm run build

# Frontend lint & production build
cd frontend && npm run lint && npm run build
```

## Repository Structure

- [frontend/README.md](./frontend/README.md) — Next.js App Router pages, contexts, and layout architecture
- [backend/README.md](./backend/README.md) — NestJS API modules, Prisma database, RBAC, and testing guide
