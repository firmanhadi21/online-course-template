---
title: "Konfigurasi"
parent: "Bahasa Indonesia"
nav_order: 2
---

# Konfigurasi

> 🇬🇧 [English](../02-configuration.md)

Pengaturan ada di dua tempat, dengan pembagian yang tegas:

| Apa | Di mana | Masuk ke Git? |
|---|---|---|
| Identitas dan perilaku: nama, teks, bahasa, harga, bagian situs | `lib/site-config/site.config.ts` | ya |
| Rahasia dan nilai per lingkungan: kunci, database, email admin, URL | variabel lingkungan (environment variable) (`.env` di lokal, Replit **Secrets** / `.replit` `[userenv]`) | **tidak pernah** (`.env` diabaikan Git) |

## `site.config.ts`

Dibaca oleh web app (halaman, judul browser, tag analytics), API (email, harga, kode promo), dan halaman legal.
Setelah mengubahnya, restart (`pnpm dev`) atau terbitkan ulang.

| Field | Tipe | Dipakai untuk |
|---|---|---|
| `name` | string | Teks alt logo di navbar, judul browser, nama pengirim email ("Name <you@domain>"), `{site}` di dalam teks |
| `owner` | string | Hak cipta di footer, penulis default blog, pengelola yang disebut di halaman legal |
| `defaultLocale` | `"id"` \| `"en"` | Bahasa pada kunjungan pertama dan bahasa semua email/pesan API. Pengunjung bisa mengganti bahasa di footer (disimpan di browser mereka) |
| `tagline` | `{ id, en }` | Teks di footer di bawah nama; meta description untuk mesin pencari |
| `hero.title`, `hero.highlight`, `hero.subtitle` | `{ id, en }` | Judul utama beranda (highlight adalah baris kedua yang berwarna); title juga dipakai di tab browser |
| `logo.path`, `logo.version` | string | File di `artifacts/learnspace/public/`. Naikkan `version` setiap kali Anda mengganti file (karena cache browser) |
| `contactEmail` | string | Halaman legal, email |
| `externalLinks` | `{ label: { id, en }, href }[]` | Kolom "Tautan Eksternal" di footer; array kosong menyembunyikannya |
| `googleAnalyticsId` | string | `G-XXXXXXX` menambahkan tag Google; kosong = tanpa analytics. Halaman privasi hanya menyebut analytics jika diisi |
| `currency` | `"IDR"` | Format harga. Midtrans hanya menagih dalam IDR |
| `sections.blog` / `workshops` / `webinars` / `learningPass` | boolean | Menyembunyikan tautan navbar, bagian beranda, dan teks terkait untuk fitur yang tidak Anda pakai (rutenya tetap bisa diakses) |
| `learningPass.price` | number | Harga Learning Pass dalam Rupiah (di sisi server: inilah yang ditagih Midtrans) |
| `learningPass.promoCode` | string | Satu kode promo (huruf besar/kecil tidak dibedakan). Kosong = kolom promo disembunyikan dan kode ditolak |
| `learningPass.promoDiscount` | number | Potongan dalam Rupiah saat kode promo dipakai |
| `learningPass.workshopDiscountPercent` | number | Diskon untuk pemegang Learning Pass pada workshop berbayar; 0 = tanpa diskon |

Harga ditegakkan oleh server: mengubahnya di browser tidak berpengaruh apa pun.

## Variabel lingkungan

Daftar lengkap beserta komentarnya: [`.env.example`](https://github.com/firmanhadi21/online-course-template/blob/main/.env.example). Ringkasannya:

### Wajib

| Variabel | Fungsi |
|---|---|
| `DATABASE_URL` | Connection string PostgreSQL (diisi oleh Replit) |
| `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY` | Kunci server Clerk |
| `VITE_CLERK_PUBLISHABLE_KEY` | Kunci Clerk untuk web app (dibaca saat build) |

### Orang dan alamat

| Variabel | Fungsi |
|---|---|
| `PLATFORM_ADMIN_EMAILS` | Dipisahkan koma. Admin awal: selalu admin, tidak bisa diturunkan perannya dari antarmuka. Harus berupa email terverifikasi di akun Clerk |
| `LEARNING_CONTENT_ADMIN_EMAILS` | Dipisahkan koma. Kreator (admin konten) |
| `LEARNING_PASS_PUBLIC_URL` | URL dasar publik (`https://…`, tanpa garis miring di akhir). Untuk tautan email, pengalihan Midtrans, dan URL notifikasi |
| `VITE_CLERK_PROXY_URL` | Hanya untuk produksi: `https://<your domain>/api/__clerk` |

### Fitur opsional (masing-masing nonaktif sampai diisi)

| Fitur | Variabel |
|---|---|
| Pembayaran (Midtrans) | `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION` (`true` hanya dengan kunci produksi) |
| Email (Resend) | `RESEND_FROM_EMAIL` (pengirim terverifikasi), `RESEND_API_KEY` (atau konektor Resend di Replit) |
| Email undangan (SMTP) | `POSTALE_FROM_EMAIL`, `POSTALE_SMTP_USER`, `POSTALE_SMTP_PASSWORD`, `POSTALE_SMTP_HOST` (default `mail.postale.io`) |
| Discord | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, `DISCORD_MEMBER_ROLE_ID`, `DISCORD_REDIRECT_URI` (https) |
| Unggahan file | `PRIVATE_OBJECT_DIR` (Replit App Storage; `/bucket/prefix`) |

`GET /api/config/features` melaporkan `{ payments, discord, email }` sehingga Anda bisa mengecek apa yang terbaca oleh
server.

### Penyetelan

| Variabel | Default | Fungsi |
|---|---|---|
| `LOG_LEVEL` | `info` | Level log API (pino) |
| `PAYMENT_RECONCILE_INTERVAL_MINUTES` | 10 | Seberapa sering pembayaran yang belum selesai dicek ulang ke Midtrans |
| `PAYMENT_RECONCILE_STALE_MINUTES` | 30 | Umur pembayaran tertunda sebelum dicek ulang |
| `WEBINAR_REMINDER_INTERVAL_MINUTES` | 15 | Seberapa sering email pengingat webinar diproses |

## Tempat menyimpannya

- **Lokal**: salin `.env.example` menjadi `.env`. `pnpm dev`, `pnpm db:push`, dan `pnpm db:seed` membacanya.
- **Replit**: secret di **Tools → Secrets**; nilai yang tidak rahasia juga boleh disimpan di `.replit` pada
  `[userenv.shared]` (kedua lingkungan), `[userenv.development]`, atau `[userenv.production]`. Deployment yang sudah
  diterbitkan punya salinan secret sendiri: periksa di pengaturan deployment.
- **Server sendiri**: `EnvironmentFile` untuk systemd, atau pengaturan secret dari penyedia hosting Anda (lihat
  [08](08-own-server.md)).
