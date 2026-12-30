# GenZMarket

Platform e-commerce marketplace *dual-role* (**Buyer** & **Seller**) untuk UMKM lokal berbasis arsitektur **Modular Monolith SSR** menggunakan AdonisJS v7, Edge.js, Tailwind CSS v4, dan PostgreSQL.

---

## Fitur Utama

- **Autentikasi & Otorisasi Dua Lapis (RBAC + Anti-IDOR)**
  - Registrasi terpisah Buyer (`/register/buyer`) dan Seller (`/register/seller`) dengan penetapan `role` di sisi server dan hashing kata sandi `scrypt`.
  - Stateful Session Cookie (`HttpOnly`, `SameSite=lax`, `Secure` di produksi) + proteksi CSRF & security headers (`@adonisjs/shield`).
  - Rate limiting pada autentikasi (10 req/menit/IP) dan checkout (5 req/menit/user) via `@adonisjs/limiter`.
  - `RoleMiddleware` (HTTP `403` lintas peran) + `@adonisjs/bouncer` (`ProductPolicy` & `OrderPolicy`) untuk mencegah IDOR.
- **Katalog Publik, Detail Produk & Storefront**
  - Pencarian produk (`?q=`), filter kategori (`?category=`), rentang harga (`?min_price=`, `?max_price=`), pengurutan (`?sort=`), dan paginasi 20 item/halaman.
  - Halaman detail produk (`/products/:slug`) dan storefront per toko (`/stores/:slug`).
- **Keranjang Multi-Toko & Atomic Split-Order Checkout**
  - Pengelompokan item keranjang otomatis berdasarkan toko beserta deteksi produk nonaktif/habis.
  - Checkout atomik lintas toko yang memecah 1 sesi checkout menjadi 1 pesanan per toko (`checkout_group_id` sama) dengan penguncian baris pesimistis `SELECT ... FOR UPDATE` (`ORDER BY id ASC` anti-deadlock) dan proteksi `idempotency_key`.
- **Pembayaran Sandbox, State Machine Pesanan & Auto-Cancel 24 Jam**
  - Transisi status ketat (`pending_payment → processing → shipped → completed`, serta `pending_payment | processing → cancelled` dengan rollback stok atomik).
  - *Lazy Expiry Check* saat pembayaran + Ace Command terjadwal `orders:auto-cancel` untuk membatalkan pesanan kedaluwarsa dan mengembalikan stok.
- **Portal Seller**
  - Dashboard metrik toko (pesanan perlu dikirim, penjualan 30 hari, daftar produk stok menipis, tabel pesanan FIFO).
  - Manajemen profil toko & logo, CRUD produk + unggah gambar validasi MIME/ukuran maks 2 MB (`fs` lokal / Cloudflare R2 S3).
  - Manajemen pesanan masuk: input nomor resi pengiriman (5–64 karakter) dan pembatalan pesanan.
- **Observabilitas & Kesiapan Produksi**
  - Structured JSON logging (Pino) dengan event audit (`auth.rbac_denied`, `auth.idor_denied`, `order.paid`, `order.cancelled_by_seller`, `order.auto_cancelled`).
  - Endpoint healthcheck `GET /health` (`SELECT 1`, respons `200 OK` / `503`) dan *multi-stage* `Dockerfile` (Node.js 24-alpine).

---

## Tech Stack

| Layer | Teknologi |
| --- | --- |
| **Runtime & Bahasa** | Node.js `>= 24.0.0`, TypeScript 6 |
| **Framework & SSR** | AdonisJS v7 (`@adonisjs/core`), Edge.js, Alpine.js |
| **Styling & Bundler** | Tailwind CSS v4 (`@tailwindcss/vite`), Vite 8, Lucide Icons (`edge-iconify`) |
| **Database & ORM** | PostgreSQL (`pg`) untuk dev/prod, SQLite (`better-sqlite3`) untuk default test, Lucid ORM |
| **Validasi & Keamanan** | VineJS, `@adonisjs/auth`, `@adonisjs/bouncer`, `@adonisjs/shield`, `@adonisjs/limiter` |
| **Storage** | `@adonisjs/drive` (Local FS `/uploads/*` atau Cloudflare R2 via `@aws-sdk/client-s3`) |
| **Testing & Quality** | Japa (`@japa/runner`), ESLint, Prettier |

---

## Struktur Direktori

```text
gen-z-market/
├── app/
│   ├── contracts/      # Kontrak interface (PaymentGatewayContract)
│   ├── controllers/    # HTTP controllers (publik, auth, buyer/, seller/, health)
│   ├── exceptions/     # Global handler & custom domain exceptions (409/422)
│   ├── middleware/     # Auth, Guest, RoleMiddleware, container bindings
│   ├── models/         # Lucid models (User, Store, Category, Product, Cart, Order)
│   ├── policies/       # Bouncer anti-IDOR policies (ProductPolicy, OrderPolicy)
│   ├── services/       # Business logic (Cart, Checkout, OrderLifecycle, OrderExpiry, Media)
│   └── validators/     # Skema validasi VineJS
├── commands/           # Ace CLI commands (orders:auto-cancel)
├── config/             # Konfigurasi AdonisJS (auth, database, drive, limiter, shield, dll.)
├── database/
│   ├── migrations/     # 9 migrasi skema relasional + CHECK & partial index
│   └── seeders/        # CategorySeeder (semua env) & DevDemoSeeder (development only)
├── resources/
│   ├── css/            # Token desain Tailwind CSS v4 (@theme)
│   ├── js/             # Entrypoint Alpine.js & Vite
│   └── views/          # Layouts dual-role, komponen UI, dan halaman Edge.js
├── start/              # Routes, kernel middleware, limiter, env schema, view helpers
├── tests/
│   ├── functional/     # HTTP, RBAC 403, anti-IDOR, checkout, concurrency, /health
│   ├── helpers/        # Shared HTTP CookieJar/CSRF & reset DB/limiter helper
│   └── unit/           # Models, policies, services, state machine, UI components, seeder
├── Dockerfile          # Multi-stage Node.js 24-alpine production build
└── .dockerignore
```

---

## Setup & Menjalankan Secara Lokal

### Prasyarat
- **Node.js `>= 24.0.0`** dan `npm`
- **PostgreSQL 15+** (untuk environment `development` / `production`)

### Langkah Instalasi
```bash
# 1. Install dependensi
npm install

# 2. Salin konfigurasi environment dan buat APP_KEY
cp .env.example .env
node ace generate:key
```

Sesuaikan kredensial database PostgreSQL di `.env`:
```env
DB_CONNECTION=pg
DB_HOST=127.0.0.1
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=your_password
DB_DATABASE=genzmarket_dev
DRIVE_DISK=fs
```

Jalankan migrasi, seeder, dan server development:
```bash
# 3. Jalankan migrasi database
node ace migration:run

# 4. Jalankan seeder (6 kategori + data demo khusus NODE_ENV=development)
node ace db:seed

# 5. Jalankan dev server dengan HMR
npm run dev
```

Aplikasi dapat diakses di `http://localhost:3333` (healthcheck di `http://localhost:3333/health`).

---

## Akun Demo Development

Seeder `database/seeders/dev_demo_seeder.ts` dikunci ketat hanya untuk `NODE_ENV=development` (`static environment = ['development']`) dan bersifat idempoten. Semua akun demo menggunakan password **`password123`**:

| Email | Role | Data Demo yang Tersedia |
| --- | --- | --- |
| `rina@buyer.local` | `buyer` | Keranjang 2 toko siap checkout + 6 riwayat pesanan (semua 5 status + 1 kedaluwarsa) |
| `budi@buyer.local` | `buyer` | Keranjang berisi 1 unit produk berstok akhir (`stock = 1`) |
| `hendra@seller.local` | `seller` | Toko **Kopi Kebun Gayo** (5 produk, stok menipis, pesanan `processing`/`shipped`/`completed`/`cancelled`) |
| `dina@seller.local` | `seller` | Toko **Kulit Garut Jaya** (5 produk, stok menipis, pesanan `ORD-DEMO-EXPIRED1`) |
| `sari@seller.local` | `seller` | Toko **Keramik Kasongan Studio** (4 produk: `stock = 1`, `inactive`, judul panjang 101 karakter) |

---

## Ringkasan Route Utama

| Area | Method & Path | Keterangan |
| --- | --- | --- |
| **Ops** | `GET /health` | Healthcheck konektivitas DB (`200 OK` / `503`) |
| **Publik** | `GET /`, `GET /products/:slug`, `GET /stores/:slug` | Katalog produk, detail produk, storefront toko |
| **Auth** | `GET/POST /login`, `GET/POST /register/buyer`, `GET/POST /register/seller`, `POST /logout` | Autentikasi dual-role & logout |
| **Buyer** | `GET /cart`, `POST /cart/items`, `PATCH/DELETE /cart/items/:id` | Keranjang belanja multi-toko |
| **Buyer** | `GET/POST /checkout` | Ringkasan & eksekusi split-order checkout |
| **Buyer** | `GET /orders`, `POST /orders/:id/pay`, `POST /orders/:id/confirm` | Riwayat pesanan, bayar sandbox, konfirmasi diterima |
| **Seller** | `GET /seller/dashboard`, `GET/PATCH /seller/store` | Dashboard metrik & pengaturan profil toko |
| **Seller** | `GET/POST /seller/products`, `GET/PATCH/DELETE /seller/products/:id`, `PATCH /seller/products/:id/toggle` | Manajemen produk & status aktif/nonaktif |
| **Seller** | `GET /seller/orders`, `POST /seller/orders/:id/ship`, `POST /seller/orders/:id/cancel` | Pemrosesan pesanan masuk, input resi, & pembatalan |

---

## Skrip, Pengujian & Perintah CLI

```bash
# Development & Build
npm run dev          # Server dev + Vite HMR
npm run build        # Kompilasi produksi ke folder build/
npm start            # Jalankan hasil build (node bin/server.js)

# Quality Checks
npm run lint         # ESLint
npm run typecheck    # TypeScript check (tsc --noEmit)

# Automated Tests (Japa)
npm test             # Seluruh suite (unit + functional)
node ace test unit
node ace test functional

# Uji konkurensi anti-overselling terhadap PostgreSQL lokal
DB_CONNECTION=pg DB_DATABASE=genzmarket_test node ace test --files=tests/functional/stock_concurrency.spec.ts

# Jalankan auto-cancel pesanan kedaluwarsa secara manual
node ace orders:auto-cancel
```

---

## Deployment Produksi (Docker Low-Cost)

Aplikasi dirancang untuk deployment biaya rendah (Fly.io / Render / Railway / VPS + Neon atau Supabase PostgreSQL + Cloudflare R2).

### Build Image
```bash
docker build -t genzmarket:mvp .
```

### Variabel Environment Produksi Inti
Pastikan seluruh variabel rahasia diatur lewat secret manager atau `.env` produksi (jangan pernah commit `.env`):
- `NODE_ENV=production`, `TZ=UTC`, `HOST=0.0.0.0`, `PORT=3333`, `LOG_LEVEL=info`
- `APP_KEY`, `APP_URL=https://<domain-anda>`, `ORDER_PAYMENT_TTL_HOURS=24`
- `SESSION_DRIVER=cookie`, `LIMITER_STORE=database`
- `DB_CONNECTION=pg`, `DB_HOST`, `DB_PORT=5432`, `DB_USER`, `DB_PASSWORD`, `DB_DATABASE`
- `DRIVE_DISK=r2`, `R2_KEY`, `R2_SECRET`, `R2_BUCKET`, `R2_ENDPOINT`

### Urutan Rilis & Cron Auto-Cancel
```bash
# 1. Migrasi skema & seed kategori (idempoten; DevDemoSeeder otomatis dilewati di production)
docker run --rm --env-file .env genzmarket:mvp node bin/console.js migration:run --force
docker run --rm --env-file .env genzmarket:mvp node bin/console.js db:seed

# 2. Jalankan container
docker run -d --name genzmarket --restart unless-stopped -p 3333:3333 --env-file .env genzmarket:mvp

# 3. Verifikasi readiness
curl -i http://localhost:3333/health
```

Tambahkan cron 5 menit untuk membatalkan pesanan yang melewati batas waktu 24 jam:
```cron
*/5 * * * * docker exec genzmarket node /app/bin/console.js orders:auto-cancel >> /var/log/genzmarket-autocancel.log 2>&1
```
