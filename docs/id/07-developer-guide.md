---
title: "Panduan developer"
parent: "Bahasa Indonesia"
nav_order: 7
---

# Panduan developer

> 🇬🇧 [English](../07-developer-guide.md)

## Arsitektur

```
Browser ──► web app (React, Vite)          artifacts/learnspace      static files in production
   │            uses generated hooks from lib/api-client-react
   └──/api──► API (Express 5, Node 24)      artifacts/api-server      one process, also runs background jobs
                 ├─ Clerk (sign-in; proxied at /api/__clerk in production)
                 ├─ PostgreSQL via Drizzle   lib/db
                 ├─ Midtrans · Resend · SMTP · Discord   (optional)
                 └─ Replit App Storage (uploads; optional)
```

- **Satu kontrak**: `lib/api-spec/openapi.yaml` adalah sumber kebenaran. `pnpm --filter @workspace/api-spec run
  codegen` (Orval) menghasilkan hook React Query (`lib/api-client-react`) dan validator Zod (`lib/api-zod`) yang dipakai
  server untuk memvalidasi request dan response. Jangan pernah mengedit folder `generated/` secara manual.
- **Satu berkas identitas**: `lib/site-config/site.config.ts`, diimpor oleh kedua aplikasi.
- **Autentikasi**: sesi Clerk (cookie). Middleware `clerkAuthMiddleware.ts` mencocokkan pengguna Clerk dengan baris
  `users` lokal (dibuat pada request pertama), dengan penjaga `requireAuth`, `requireContentAdmin`,
  `requirePlatformAdmin`. Peran diperiksa ulang di dalam transaksi tulis.
- **Akses** ke konten kursus ditentukan di server (`lib/course-access.ts`): API mengembalikan konten penuh, sebagian
  (modul terkunci hanya dengan silabus), atau pratinjau. Jangan pernah mengandalkan penyembunyian di browser.
- **Pembayaran**: `lib/midtrans.ts` (transaksi Snap, pemeriksaan signature, status langsung),
  `lib/learning-pass-payments.ts` dan `lib/workshop-payments.ts` (pesanan, perubahan status yang idempoten),
  `lib/payment-reconciliation.ts` (penyisiran + outbox email).

## Peta repository

| Path | Isi |
|---|---|
| `artifacts/learnspace/src/pages/` | Satu berkas per rute (lihat `App.tsx`); `creator/` dan `admin/` untuk ruang kerja |
| `artifacts/learnspace/src/components/` | UI bersama; `ui/` adalah shadcn/ui (Radix + Tailwind) |
| `artifacts/learnspace/src/i18n/` | `t()`, formatter, berkas locale |
| `artifacts/learnspace/src/hooks/` | Sinkronisasi progres, pemeriksaan akses, feature flag |
| `artifacts/api-server/src/routes/` | Router Express, dipasang di bawah `/api` dalam `routes/index.ts` |
| `artifacts/api-server/src/lib/` | Logika bisnis, integrasi, penjadwal, `i18n.ts` |
| `lib/db/src/schema/` | Tabel Drizzle, satu berkas per area |
| `scripts/` | `dev.mjs`, `with-env.mjs`, `check-all.sh`, `src/seed-example-course.ts` |
| `.agents/memory/` | Catatan desain dan jebakan dari pembuatan situs aslinya (berguna bagi manusia dan Replit Agent) |

## Tugas umum

**Menambah endpoint API**
1. Jelaskan endpoint di `openapi.yaml` (skema request/response). Pakai `type: number` + `multipleOf: 1` untuk bilangan
   bulat dan hindari `format: uri` (lihat `.agents/memory/openapi-*.md`).
2. `pnpm --filter @workspace/api-spec run codegen`.
3. Buat rutenya di `artifacts/api-server/src/routes/`, validasi dengan skema Zod yang dihasilkan, lalu daftarkan di
   `routes/index.ts`.
4. Pakai hook yang dihasilkan (`useYourOperation`) di aplikasi web.
5. Tambahkan pengujian di samping rutenya (`*.test.ts`) dan script `test:<name>` di
   `artifacts/api-server/package.json`.

**Mengubah database**
Edit `lib/db/src/schema/*.ts`, lalu jalankan `pnpm db:push`. Drizzle membandingkan dan menerapkan perbedaannya (tidak
ada berkas migrasi; periksa usulannya sebelum Anda konfirmasi pada database berisi data nyata, dan buat cadangan dulu).

**Menambah halaman**
Buat `src/pages/<name>.tsx`, tambahkan `<Route>` (atau `<ProtectedRoute>`) di `App.tsx`, taruh teksnya di salah satu
area locale, lalu tautkan dari `components/navbar.tsx` atau `footer.tsx`.

## Pengujian

```bash
docker run -d --name course-test-db -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:16   # once
pnpm check
```

`scripts/check-all.sh` menjalankan typecheck, mendorong skema ke database **pengujian** (`TEST_DATABASE_URL`, default
`localhost:55432`; script ini tidak pernah membaca `.env`), pengujian web (Vitest + Testing Library, jsdom), dan semua
script pengujian API (test runner bawaan Node pada bundle esbuild, dengan kunci Clerk/Midtrans pengganti). Pengujian
API membuat dan menghapus baris data, jadi jangan pernah mengarahkannya ke database sungguhan.

Pengujian browser end-to-end: `pnpm test:e2e` terhadap situs yang sedang berjalan (`e2e/README.md`). Pengujian ini
membuat pengguna Clerk sementara.

## Konvensi

- Tidak ada teks yang tampil langsung di kode: pakai `t()` / `m()`.
- Uang berupa bilangan bulat dalam Rupiah; jumlahnya selalu dihitung di server.
- HTML pelajaran dibersihkan (sanitised) saat disimpan (server) dan saat ditampilkan (`lib/sanitize-html.ts`).
- Rahasia hanya disimpan di variabel lingkungan (environment variable); `site.config.ts` bersifat publik.
