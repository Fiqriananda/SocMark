# SocMark — Frontend (Next.js App Router)

Frontend aplikasi **SocMark** (*Social Commerce Marketplace for Creators, Merchants, and Buyers*) yang dibangun dengan **Next.js 16 (App Router)**, **React 19**, **TypeScript**, dan **Tailwind CSS v4**.

## 1. Setup & Menjalankan

### Prasyarat
- **Node.js** v20+
- Backend NestJS berjalan di `http://localhost:3001` (atau URL Render production)

### Langkah Menjalankan
```bash
cd frontend
npm install
```

Buat file `frontend/.env`:
```env
NEXT_PUBLIC_API_URL="http://localhost:3001"
```

Jalankan server development:
```bash
npm run dev
```

### Script Tersedia
- `npm run dev` — Menjalankan dev server di `http://localhost:3000`
- `npm run build` — Production build (`next build`)
- `npm run start` — Menjalankan hasil build production
- `npm run lint` — Menjalankan ESLint

## 2. Daftar Halaman / Route (`app/`)

| Route | File | Deskripsi |
| :--- | :--- | :--- |
| `/` | `app/page.tsx` | Halaman utama (Community Shoppable Feed) |
| `/feed` | `app/feed/page.tsx` | Feed vertikal *For You* & *Following*, like, komentar, pin produk interaktif, dan modal composer (`CreatePostModal`) |
| `/discover` | `app/discover/page.tsx` | Eksplorasi postingan, pencarian caption/kreator, filter hashtag & `Ada Produk`, dan sorting |
| `/posts/[id]` | `app/posts/[id]/page.tsx` | Halaman detail postingan, produk tertaut, dan komentar |
| `/products` | `app/products/page.tsx` | Katalog produk marketplace, filter toko (`?shop=<slug>`), kategori, pencarian, sorting, dan kontrol Merchant (`My Shop Only`, `Add`, `Edit`, `Archive`) |
| `/products/[id]` | `app/products/[id]/page.tsx` | Detail produk (galeri, varian, self-purchase guard, tambah keranjang, instant buy, chat & make offer) |
| `/cart` | `app/cart/page.tsx` | Keranjang belanja multi-merchant dengan atribusi kreator |
| `/checkout` | `app/checkout/page.tsx` | Checkout terpisah per toko dengan proteksi pembayaran Escrow |
| `/orders` | `app/orders/page.tsx` | Riwayat pesanan Buyer & Fulfillment Merchant, filter status, konfirmasi terima, dan pengajuan sengketa |
| `/orders/[id]` | `app/orders/[id]/page.tsx` | Detail pesanan lengkap, kuitansi Escrow & payout, timeline kurir, dan aksi status/sengketa |
| `/chat` | `app/chat/page.tsx` | Pesan langsung Buyer–Seller, kartu negosiasi harga (`Make Offer`), AI Reply, dan asisten AI |
| `/profile` | `app/profile/page.tsx` | Profil publik & pribadi, modal Followers/Following, tab `Posts`, `Shop`, `About`, dan `Settings` (`?tab=settings`) |
| `/onboarding` | `app/onboarding/page.tsx` | Pendaftaran peran Content Creator Affiliate & pengajuan Merchant KYC |
| `/creator` | `app/creator/page.tsx` | Creator Studio (analitik komisi affiliate, funnel klik pin -> keranjang, Katalog Affiliate & promosi ke feed) |
| `/merchant` | `app/merchant/page.tsx` | Merchant Seller Center (analitik pendapatan, manajemen produk, fulfillment pesanan, pengaturan toko) |
| `/admin` | `app/admin/page.tsx` | Master Admin Platform (volume escrow, direktori toko, manajemen user/role, review KYC, resolusi sengketa) |
| `/login` | `app/login/page.tsx` | Halaman masuk JWT dengan dukungan `?next=` |
| `/register` | `app/register/page.tsx` | Registrasi akun baru |
| `/forgot-password` | `app/forgot-password/page.tsx` | Permintaan tautan reset kata sandi via email |
| `/reset-password` | `app/reset-password/page.tsx` | Pengaturan kata sandi baru berbasis token |

## 3. Core Architecture

- **Global Context (`app/context/`)**: `AuthContext` (JWT, active role switcher, profile sync), `CartContext` (backend multi-merchant cart sync), `NotificationContext`, `Providers`.
- **Navigation Shell (`app/components/layout/`)**: `AppShell`, `GlobalNavbar`, `MobileTopBar`, `MobileBottomDock`, `GlobalSearchInput`, `RoleSwitcherDropdown`, `NavActionBadges`.
- **Shared Features (`app/components/`)**: `FeedView`, `FeedShared`, `CreatePostModal`, `AiAssistantWidget`, `AlertBanner`, `AuthShowcase`, `Footer`.
- **API Clients (`app/lib/`)**: `api.ts` dan `feedApi.ts` dengan injeksi otomatis `Authorization: Bearer <token>` dan header `X-Active-Role`.
