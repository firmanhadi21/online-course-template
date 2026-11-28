---
title: "Tutorial cepat: dari nol sampai situs kursus online"
parent: "Bahasa Indonesia"
nav_order: 1
---

# Tutorial cepat: dari nol sampai situs kursus online

> 🇬🇧 [English](../01-quick-deploy.md)

Sekitar 30–45 menit. Di akhir tutorial, platform Anda sudah online di alamat Replit (atau domain Anda sendiri), login
sudah berfungsi, ada satu contoh kursus, dan Anda menjadi admin. Pembayaran, email, dan Discord bersifat opsional dan
bisa ditambahkan nanti (lihat [05 Pembayaran, email, dan Discord](05-integrations.md)).

> Ingin memakai server sendiri? Ikuti tutorial ini sampai langkah 3 untuk menyiapkan akun, lalu lanjutkan dengan
> [08 Deploy di server sendiri](08-own-server.md).

## Yang Anda perlukan

- Akun GitHub (untuk menyalin template) dan akun [Replit](https://replit.com).
- Akun [Clerk](https://clerk.com) (paket gratis cukup untuk memulai). Clerk menangani login, kata sandi, dan
  verifikasi email.
- 10 menit untuk menentukan nama platform Anda, serta logo (SVG atau PNG). Logo bawaan bisa dipakai dulu.

## Langkah 1 — Salin template

1. Buka [github.com/firmanhadi21/online-course-template](https://github.com/firmanhadi21/online-course-template) lalu klik **Use this template → Create a new repository**. Beri nama
   sendiri (misalnya `my-courses`). Private atau public, keduanya bisa.
2. Di Replit, pilih **Create Repl → Import from GitHub** lalu pilih repository baru Anda.
   Replit membaca `.replit` dan menyiapkan Node.js 24 serta PostgreSQL.

## Langkah 2 — Tambahkan database

Di Repl, buka **Tools → Database** (PostgreSQL) dan buat satu database. Replit otomatis menaruh alamatnya di secret
`DATABASE_URL`. Tidak ada yang perlu dilakukan lagi.

## Langkah 3 — Buat aplikasi Clerk

1. Di [dashboard Clerk](https://dashboard.clerk.com), klik **Create application**. Beri nama sesuai platform Anda.
   Aktifkan login **Email** (dan Google jika mau).
2. Buka **API keys**, lalu salin **Publishable key** (`pk_test_…`) dan **Secret key** (`sk_test_…`).
3. Di Replit, buka **Tools → Secrets** dan tambahkan:

   | Secret | Nilai |
   |---|---|
   | `CLERK_SECRET_KEY` | `sk_test_…` |
   | `CLERK_PUBLISHABLE_KEY` | `pk_test_…` |
   | `VITE_CLERK_PUBLISHABLE_KEY` | `pk_test_…` yang sama |

Kunci `test` adalah instance development Clerk: cukup untuk mencoba semua fitur. Langkah 8 menggantinya dengan kunci
produksi.

## Langkah 4 — Jadikan diri Anda admin

Buka `.replit` dan ganti email contoh dengan email yang akan Anda pakai untuk login:

```toml
[userenv.shared]
LEARNING_CONTENT_ADMIN_EMAILS = "you@yourdomain.com"
PLATFORM_ADMIN_EMAILS = "you@yourdomain.com"
MIDTRANS_IS_PRODUCTION = "false"

[userenv.production]
LEARNING_PASS_PUBLIC_URL = "https://your-repl-name.replit.app"
```

- `PLATFORM_ADMIN_EMAILS` — admin penuh (pengguna, peran, pengumuman, email anggota, Discord).
- `LEARNING_CONTENT_ADMIN_EMAILS` — kreator (kursus, blog, workshop, pemberian Learning Pass secara manual).
- Lebih dari satu orang: pisahkan dengan koma. Anda juga bisa menaikkan peran orang lain nanti lewat
  **Admin → Pengguna**.
- `LEARNING_PASS_PUBLIC_URL` adalah alamat publik Anda; dipakai untuk tautan di email dan pengalihan pembayaran. Jika
  belum tahu, isi alamat yang sebenarnya setelah langkah 7.

## Langkah 5 — Beri nama platform Anda

Ubah `lib/site-config/site.config.ts`:

```ts
export const site: SiteConfig = {
  name: "Akademi Data Nusantara",        // brand name everywhere
  owner: "PT Data Nusantara",            // copyright line, default blog author, legal pages
  defaultLocale: "id",                   // "id" or "en": the language of first visit
  tagline: { id: "…", en: "…" },
  hero: { title: { id: "…", en: "…" }, highlight: { id: "…", en: "…" }, subtitle: { id: "…", en: "…" } },
  contactEmail: "halo@datanusantara.id",
  learningPass: { price: 149_000, promoCode: "", promoDiscount: 0, workshopDiscountPercent: 30 },
  // …see 02-configuration.md for every field
};
```

Ganti `artifacts/learnspace/public/logo.svg` (dan `favicon.svg`) dengan milik Anda, lalu isi `logo.version: "2"` agar
browser mengambil file yang baru.

## Langkah 6 — Instal, buat tabel, tambahkan contoh kursus

Di **Shell** Replit:

```bash
pnpm install
pnpm db:push     # creates all tables
pnpm db:seed     # optional: adds the example course "Getting Started"
```

Tekan **Run**. Pratinjau menampilkan beranda. Klik **Login**, buat akun dengan email admin Anda, dan menu **Kreator**
muncul di navbar. Buka contoh kursus di editor kreator untuk melihat cara sebuah kursus disusun
([03 Membuat kursus](03-creating-courses.md)).

## Langkah 7 — Terbitkan

1. Klik **Publish** (Deployments) di Replit.
2. Pilih jenis deployment:
   - **Reserved VM** (disarankan): API terus berjalan, sehingga background job-nya (pengecekan pembayaran, pengingat
     webinar, email pengumuman, sinkronisasi role Discord) berjalan tepat waktu.
   - **Autoscale** lebih murah tetapi bisa "tidur" saat tidak ada pengunjung; background job hanya berjalan ketika ada
     yang sedang memakai situs.
3. Pastikan deployment memiliki secret yang sama (Replit menyalinnya; periksa `CLERK_*` dan `DATABASE_URL`).
4. Klik Publish. Situs Anda sudah online di `https://<name>.replit.app`. Masukkan alamat itu ke
   `LEARNING_PASS_PUBLIC_URL` (langkah 4) lalu terbitkan lagi.

Jika aplikasi yang diterbitkan memakai database produksi terpisah (lihat apakah ada tab *Production* di
**Tools → Database**), pastikan tabelnya sudah ada: Replit menawarkan untuk menerapkan skema development saat Anda
menerbitkan; jika tidak, jalankan `DATABASE_URL=<production url> pnpm db:push` satu kali. Kursus yang Anda buat di
development tidak ikut tersalin: buat (atau seed) ulang di situs live.

## Langkah 8 — Pindah ke produksi dengan Clerk dan domain sendiri

1. Di Replit **Deployments → Settings → Custom domain**, tambahkan domain Anda (misalnya `belajar.datanusantara.id`)
   dan buat record DNS yang ditampilkan Replit.
2. Di Clerk, buat instance **Production** untuk aplikasi yang sama, dengan domain tersebut. Tambahkan record DNS yang
   diminta Clerk. Salin kunci produksinya (`pk_live_…`, `sk_live_…`).
3. Ganti ketiga secret `CLERK_*` di deployment dengan kunci live, lalu tambahkan
   `VITE_CLERK_PROXY_URL = https://belajar.datanusantara.id/api/__clerk` (di produksi, API meneruskan Clerk melalui
   domain Anda sendiri).
4. Isi `LEARNING_PASS_PUBLIC_URL = https://belajar.datanusantara.id` lalu terbitkan lagi.

## Langkah 9 — Pastikan semuanya berjalan

- [ ] Beranda menampilkan nama, logo, dan teks hero Anda; tab browser menampilkan judul Anda.
- [ ] Pilihan **Bahasa** di footer mengganti seluruh antarmuka antara Bahasa Indonesia dan English.
- [ ] Daftar dengan email baru berhasil, dan Anda menerima email verifikasi dari Clerk.
- [ ] Akun admin Anda melihat menu **Kreator**; `/admin/users` bisa dibuka.
- [ ] Kursus uji yang Anda buat dan terbitkan muncul di **Katalog**; akun kedua (bukan admin) bisa membuka pelajaran
      gratisnya dan melihat ajakan Learning Pass pada pelajaran eksklusif.
- [ ] `https://<your-site>/api/config/features` menunjukkan integrasi opsional mana yang aktif.
- [ ] Halaman kebijakan privasi dan syarat ketentuan menampilkan nama dan email kontak Anda. Baca keduanya dan minta
      orang yang kompeten memeriksanya sebelum Anda menerima pembayaran.

## Berikutnya

- Menerima pembayaran: [05 Pembayaran, email, dan Discord](05-integrations.md) → Midtrans.
- Menulis kursus pertama Anda: [03 Membuat kursus](03-creating-courses.md).
- Pengelolaan sehari-hari: [04 Mengelola platform](04-running-the-platform.md).
