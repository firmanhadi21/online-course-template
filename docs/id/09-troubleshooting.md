---
title: "Mengatasi masalah"
parent: "Bahasa Indonesia"
nav_order: 9
---

# Mengatasi masalah

> 🇬🇧 [English](../09-troubleshooting.md)

## Saat memulai

| Gejala | Penyebab dan solusi |
|---|---|
| `Missing required settings: …` dari `pnpm dev` | `.env` tidak ada atau belum lengkap: salin `.env.example`, isi `DATABASE_URL` dan kunci Clerk |
| Halaman putih, console menyebut `VITE_CLERK_PUBLISHABLE_KEY` tidak ada | Aplikasi web membacanya **saat build/start**: isi nilainya, lalu jalankan ulang `pnpm dev` atau build ulang |
| `PORT environment variable is required` | Setiap aplikasi butuh `PORT` (dan aplikasi web butuh `BASE_PATH=/`). `pnpm dev` dan Replit mengisinya; untuk build manual, isi sendiri |
| `relation "…" does not exist` | Tabel belum dibuat: `pnpm db:push` (pada database yang benar) |
| `pnpm install` berhenti dengan `ERR_PNPM_IGNORED_BUILDS` | pnpm 10+ secara default memblokir install script; workspace sudah mengizinkan `esbuild` di `pnpm-workspace.yaml` (`allowBuilds`). Tambahkan di sana paket lain yang disebutkan |
| Build atau pengujian gagal dengan `Invalid or unexpected token` di `esbuild` | Binary platform tidak ada (lockfile lama dari setup khusus Linux). Hapus `node_modules` lalu jalankan `pnpm install` |

## Login

| Gejala | Solusi |
|---|---|
| Login berputar terus atau muncul "invalid publishable key" di production | Production memakai kunci **live** Clerk dan `VITE_CLERK_PROXY_URL=https://<domain>/api/__clerk`; domainnya harus sama dengan yang diatur di instance production Clerk. Build ulang setelah mengubah `VITE_*` |
| Sudah login tetapi tidak ada tautan **Kreator** | Email Anda tidak ada di `LEARNING_CONTENT_ADMIN_EMAILS` / `PLATFORM_ADMIN_EMAILS`, atau belum **terverifikasi** di Clerk. Jalankan ulang API setelah mengubah variabelnya |
| Seorang admin tidak bisa diturunkan perannya | Ia adalah admin bawaan dari `PLATFORM_ADMIN_EMAILS`: hapus dari sana |

## Pembayaran

| Gejala | Solusi |
|---|---|
| Tombol beli menampilkan "Pembayaran belum diaktifkan" | `MIDTRANS_SERVER_KEY` belum diisi untuk environment ini (deployment yang sudah terbit punya secrets sendiri) |
| Sudah bayar di Midtrans tetapi pass belum aktif | Midtrans tidak bisa menjangkau `/api/payments/midtrans/notifications`: `LEARNING_PASS_PUBLIC_URL` harus berupa alamat publik **https**, bukan localhost. Lagi pula, tugas rekonsiliasi memeriksa ulang pembayaran yang tertunda setiap 10 menit |
| "401 Unauthorized" dari Midtrans | Kunci sandbox dengan `MIDTRANS_IS_PRODUCTION=true`, atau sebaliknya |
| Kode promo ditolak | `learningPass.promoCode` kosong di `site.config.ts`, atau kodenya berbeda |

## Email

| Gejala | Solusi |
|---|---|
| Tidak ada email sama sekali | `RESEND_FROM_EMAIL` belum diisi (`/api/config/features` menampilkan `email:false`) |
| `Resend rejected the email (HTTP 403)` | Domain pengirim belum diverifikasi di Resend, atau memakai `resend.dev` |
| Email hanya gagal di luar Replit | Tidak ada `RESEND_API_KEY`: kode lalu mencoba konektor Replit, yang hanya ada di dalam Repl |
| Pengingat webinar atau pengumuman datang terlambat | API sedang tidur (Replit Autoscale). Pakai Reserved VM / proses yang selalu menyala |

## Discord

| Gejala | Solusi |
|---|---|
| Halaman komunitas menampilkan "Integrasi Discord belum dikonfigurasi oleh admin." | Salah satu dari enam variabel `DISCORD_*` belum diisi, atau `DISCORD_REDIRECT_URI` bukan https / tidak berakhiran `/api/community/discord/callback` |
| Sudah terhubung, tetapi tidak dapat role | Role hanya berubah di production (`NODE_ENV=production`); bot butuh izin **Manage Roles** dan role bot harus berada **di atas** role anggota |

## Unggahan

| Gejala | Solusi |
|---|---|
| "Upload belum tersedia" | Tidak ada `PRIVATE_OBJECT_DIR`: buat bucket di Replit **Tools → App Storage**. Di luar Replit, unggahan tidak didukung; pakai tautan |
| Video yang diunggah tidak mau diputar | Pelajaran yang punya tautan YouTube selalu menampilkan YouTube; hapus tautannya agar video unggahan diputar. MP4 harus H.264/AAC, maksimal 100 MB |

## Teks dan bahasa

| Gejala | Solusi |
|---|---|
| Sebuah kata tampil sebagai `course.something` | Kunci itu tidak ada di kedua berkas locale: tambahkan (`pnpm run typecheck` menampilkan kunci yang belum ada) |
| Logo lama masih tampil | Naikkan `logo.version` di `site.config.ts` |
| Pilihan bahasa tidak tersimpan | Browser memblokir `localStorage` (mode privat); situs kembali ke `defaultLocale` |

Masih buntu? Jalankan `pnpm check` (dengan database pengujian dari [07](07-developer-guide.md#pengujian)) dan baca log
API (`LOG_LEVEL=debug` untuk detail lebih banyak).
