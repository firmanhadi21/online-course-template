# Online Course Template

> 🇬🇧 [English](README.md) · 📖 Situs dokumentasi: [https://firmanhadi21.github.io/online-course-template/id/](https://firmanhadi21.github.io/online-course-template/id/)

Platform open source untuk menjalankan kursus online Anda sendiri: pelajaran video, kuis, pelacakan progres,
**Learning Pass** berbayar yang membuka kursus eksklusif, workshop dan webinar, blog, dasbor kreator, dan alat admin.
Antarmukanya tersedia dalam **Bahasa Indonesia dan English**.

Platform ini awalnya dipakai untuk situs kursus sungguhan, lalu dijadikan template agar guru, pelatih, sekolah, dan
kampus lain bisa menjalankan platform sendiri. Berlisensi MIT.

## Yang Anda dapatkan

| Untuk peserta | Untuk Anda (kreator / admin) |
|---|---|
| Katalog kursus, pelajaran dengan video YouTube, teks, dan cek pemahaman | Editor kursus, pelajaran, dan kuis dengan draf / terbit |
| Kuis per modul dengan nilai kelulusan | Pelajaran gratis, eksklusif, dan pratinjau per kursus atau modul |
| Progres tersimpan di akun mereka | Pembayaran Learning Pass (Midtrans), kode promo, pemberian akses manual |
| Learning Pass, workshop, dan webinar | Workshop dan webinar dengan pendaftaran berbayar dan pengingat |
| Blog | Editor blog, pengumuman kursus lewat email, pesan untuk anggota |
| Role Discord opsional untuk pemegang pass | Admin pengguna, admin komunitas Discord |

Teknologi: pnpm workspace · TypeScript · React 19 + Vite + Tailwind (web) · Express 5 (API) · PostgreSQL + Drizzle ·
Clerk (login) · klien hasil generate OpenAPI · Midtrans, Resend, Discord sebagai integrasi opsional.

## Jadikan milik Anda dalam 3 langkah

1. **Identitas**: ubah [`lib/site-config/site.config.ts`](lib/site-config/site.config.ts): nama, pemilik, bahasa
   default, teks hero, tagline, email kontak, tautan footer, ID Google Analytics, harga dan kode promo Learning Pass,
   serta bagian mana yang ditampilkan (blog, workshop, webinar, Learning Pass).
2. **Logo**: ganti `artifacts/learnspace/public/logo.svg` dan `favicon.svg`, lalu naikkan `logo.version` di konfigurasi.
3. **Kunci**: salin [`.env.example`](.env.example) menjadi `.env` (atau isi di Replit Secrets). Hanya kunci database dan
   Clerk yang wajib; pembayaran, email, dan Discord aktif otomatis begitu kuncinya diisi.

Teks antarmuka ada di `artifacts/learnspace/src/i18n/locales/{id,en}/` (web) dan
`artifacts/api-server/src/lib/i18n.ts` (email dan pesan API). Build akan gagal jika sebuah key ada di satu bahasa
tetapi tidak ada di bahasa lain. Pengunjung mengganti bahasa lewat footer (**Bahasa**).

## Jalankan di Replit (paling mudah)

1. Impor repository ini ke Replit (**Create Repl → Import from GitHub**).
2. Tambahkan database PostgreSQL (Replit mengisi `DATABASE_URL`).
3. Buat aplikasi Clerk di [dashboard.clerk.com](https://dashboard.clerk.com), lalu tambahkan `CLERK_SECRET_KEY`,
   `CLERK_PUBLISHABLE_KEY`, dan `VITE_CLERK_PUBLISHABLE_KEY` di **Secrets**.
4. Isi email Anda di `PLATFORM_ADMIN_EMAILS` dan `LEARNING_CONTENT_ADMIN_EMAILS` (di `.replit` atau Secrets).
5. Di Shell: `pnpm install && pnpm db:push && pnpm db:seed` (seed menambahkan satu contoh kursus).
6. Tekan **Run**. Login dengan email admin Anda; menu **Kreator** muncul di navbar.

Untuk file unduhan dan video pelajaran yang diunggah, buka **Tools → App Storage** (ini mengisi `PRIVATE_OBJECT_DIR`).

## Jalankan di komputer sendiri

Butuh Node.js 22+, pnpm 10+, dan PostgreSQL 16 (atau Docker).

```bash
pnpm install
cp .env.example .env            # fill in DATABASE_URL and the Clerk keys
# no local PostgreSQL? docker run -d --name courses-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=courses -p 5432:5432 postgres:16
pnpm db:push                     # create the tables
pnpm db:seed                     # optional: one example course
pnpm dev                         # web http://localhost:5173, API http://localhost:8080/api
```

Di luar Replit, unggahan file (unduhan kursus, video yang diunggah) menjawab "tidak tersedia" karena fitur ini memakai
Replit App Storage; pelajaran tetap bisa menampilkan video YouTube dan tautan sumber. Email langsung dikirim lewat
Resend jika `RESEND_API_KEY` diisi.

## Dokumentasi

Panduan langkah demi langkah ada di [`docs/id/`](docs/id/README.md): [tutorial deploy cepat](docs/id/01-quick-deploy.md),
konfigurasi, membuat kursus, mengelola platform, integrasi, bahasa, panduan developer, deploy di server sendiri, dan
pemecahan masalah, serta [video panduan](docs/id/10-videos.md) yang direkam di sigro.id.

## Fitur opsional

| Fitur | Aktifkan dengan | Tanpa fitur ini |
|---|---|---|
| Pembayaran (Midtrans, IDR) | `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION`, dan `LEARNING_PASS_PUBLIC_URL` yang publik (URL notifikasi dikirim bersama setiap transaksi) | Tombol beli bertuliskan "Pembayaran belum diaktifkan"; kursus gratis dan pemberian akses oleh admin tetap berjalan |
| Email (Resend) | `RESEND_FROM_EMAIL` + `RESEND_API_KEY` (atau konektor Resend di Replit) | Tidak ada konfirmasi pembelian, pengumuman, atau pengingat |
| Email undangan (SMTP) | `POSTALE_FROM_EMAIL`, `POSTALE_SMTP_USER`, `POSTALE_SMTP_PASSWORD` | Pemberian akses manual tetap berjalan, tanpa email undangan |
| Role Discord untuk pemegang pass | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, `DISCORD_MEMBER_ROLE_ID`, `DISCORD_REDIRECT_URI` (https) | Halaman Komunitas menyatakan Discord belum disiapkan |
| Halaman blog, workshop, webinar, Learning Pass | `site.sections` di konfigurasi | Tautan dan bagiannya disembunyikan |

## Struktur proyek

```
artifacts/learnspace/   web app (React): pages, components, i18n
artifacts/api-server/   API (Express): routes, payments, emails, background jobs
lib/site-config/        site.config.ts: your platform's identity
lib/db/                 database schema (Drizzle)
lib/api-spec/           openapi.yaml → generated client (lib/api-client-react) and validators (lib/api-zod)
scripts/                dev runner, seed, checks
e2e/                    Playwright end-to-end tests
```

Setelah mengubah `lib/api-spec/openapi.yaml`, generate ulang kliennya: `pnpm --filter @workspace/api-spec run codegen`.

## Pemeriksaan

```bash
pnpm check        # typecheck + web tests + API tests (needs an empty PostgreSQL; see scripts/check-all.sh)
pnpm test:e2e     # browser tests (see e2e/README.md)
```

## Lisensi

MIT, lihat [LICENSE](LICENSE). Halaman legal (`/kebijakan-privasi`, `/syarat-ketentuan`) hanyalah template awal,
bukan nasihat hukum: periksa kesesuaiannya dengan aturan di negara Anda sebelum menerima pembayaran.
