---
title: "Pembayaran, email, dan Discord"
parent: "Bahasa Indonesia"
nav_order: 5
---

# Pembayaran, email, dan Discord

> 🇬🇧 [English](../05-integrations.md)

Ketiganya opsional. Masing-masing nonaktif sampai variabel lingkungan (environment variable) miliknya diisi, dan
platform tetap berjalan tanpanya. Periksa apa yang terbaca oleh server di `/api/config/features`.

## Pembayaran dengan Midtrans (Indonesia, IDR)

Tanpa Midtrans, tombol beli bertuliskan "Pembayaran belum diaktifkan". Kursus gratis, workshop gratis, dan pemberian
Learning Pass manual tetap berfungsi.

1. **Mulai dari Sandbox.** Daftar di [midtrans.com](https://midtrans.com) dan buka dasbor **Sandbox**
   (`dashboard.sandbox.midtrans.com`) → **Settings → Access Keys**. Salin **Server Key** (`SB-Mid-server-…`).
2. Isi secret berikut:

   ```
   MIDTRANS_SERVER_KEY=SB-Mid-server-…
   MIDTRANS_IS_PRODUCTION=false
   LEARNING_PASS_PUBLIC_URL=https://<your public address>
   ```

   URL notifikasi (`<LEARNING_PASS_PUBLIC_URL>/api/payments/midtrans/notifications`) dan halaman kembali
   (`/checkout/result`) dikirim bersama setiap transaksi, jadi Anda tidak perlu memasukkannya di Midtrans. Keduanya
   harus bisa diakses dari internet: uji pembayaran dari aplikasi Replit yang sudah diterbitkan, bukan dari
   `localhost`. (Sebagai cadangan, Anda juga boleh mengisi URL notifikasi di
   **Settings → Payment → Notification URL**.)
3. Beli Learning Pass dengan [kartu uji atau e-wallet sandbox](https://docs.midtrans.com/docs/testing-payment-on-sandbox).
   Setelah membayar, Anda kembali ke `/checkout/result`, pass aktif dalam beberapa detik, dan pembeli menerima email
   (jika email sudah disiapkan).
4. **Produksi.** Selesaikan verifikasi merchant Midtrans, lalu gunakan Server Key produksi dan isi
   `MIDTRANS_IS_PRODUCTION=true`. Terbitkan halaman legal Anda (privasi, syarat, ketentuan refund) lebih dulu:
   Midtrans memintanya.

Harga diatur di `site.config.ts` (`learningPass.price`, `promoCode`, `promoDiscount`, `workshopDiscountPercent`) dan
di harga masing-masing workshop. Server menghitung setiap nominal; browser hanya menampilkannya.

**Negara lain / Stripe:** Midtrans hanya menagih dalam IDR. Kode pembayaran terkumpul di
`artifacts/api-server/src/lib/midtrans.ts` (membuat transaksi, memverifikasi notifikasi, mengambil status) dan
`routes/payments.ts`. Untuk penyedia lain, implementasikan ketiga fungsi itu untuk penyedia tersebut beserta route
webhook-nya.

## Email dengan Resend

Dipakai untuk: konfirmasi pembayaran, pemberitahuan workshop berbayar ke kreator, pengumuman kursus baru, pengingat
webinar, dan email admin ke pemegang pass.

1. Buat akun di [resend.com](https://resend.com) dan **verifikasi domain Anda** (Domains → Add, lalu tambahkan
   record DNS-nya). Pengirim bersama `resend.dev` dari Resend hanya mengirim ke alamat Anda sendiri, jadi platform
   menolak memakainya.
2. Buat API key.
3. Isi:

   ```
   RESEND_API_KEY=re_…
   RESEND_FROM_EMAIL=notifications@yourdomain.com
   ```

   Pengirim tampil sebagai `<site.name> <notifications@yourdomain.com>`. Di Replit, Anda boleh menambahkan
   **Resend connector** sebagai ganti `RESEND_API_KEY`; jika keduanya ada, key yang dipakai.
4. Uji: **Admin → Email anggota → Kirim email uji ke saya** mengirim email ke Anda.

Bahasa email mengikuti `site.defaultLocale`.

### Email undangan (opsional, SMTP)

Pemberian Learning Pass manual bisa mengirim email undangan lewat kotak surat SMTP apa pun (bawaan kodenya Postale):

```
POSTALE_FROM_EMAIL=info@yourdomain.com
POSTALE_SMTP_USER=info@yourdomain.com
POSTALE_SMTP_PASSWORD=…
POSTALE_SMTP_HOST=mail.postale.io
```

## Komunitas Discord

Peserta menautkan akun Discord mereka di `/community`. Selama Learning Pass mereka aktif, mereka mendapat peran
anggota di server Anda, dan peran itu dicabut saat pass berakhir.

1. Di [Discord Developer Portal](https://discord.com/developers/applications), buat sebuah application.
   - **OAuth2 → Redirects**: tambahkan `https://<your domain>/api/community/discord/callback` (wajib https).
   - **Bot**: buat bot dan salin token-nya.
2. Undang bot ke server Anda dengan izin **Manage Roles**. Buat peran anggota dan letakkan **di bawah** peran milik
   bot dalam daftar peran (Discord hanya mengizinkan bot mengelola peran yang ada di bawahnya).
3. Salin ID server (guild) dan ID peran (aktifkan Developer Mode → klik kanan → Copy ID).
4. Isi:

   ```
   DISCORD_CLIENT_ID=…
   DISCORD_CLIENT_SECRET=…
   DISCORD_BOT_TOKEN=…
   DISCORD_GUILD_ID=…
   DISCORD_MEMBER_ROLE_ID=…
   DISCORD_REDIRECT_URI=https://<your domain>/api/community/discord/callback
   ```

5. Periksa **Admin → Discord**: halaman itu menunjukkan apakah bot bisa mengelola peran tersebut.

Perubahan peran hanya terjadi jika `NODE_ENV=production` (aplikasi yang diterbitkan), sehingga salinan pengembangan
tidak pernah menambah atau mencabut peran anggota sungguhan. Peran lain dan kanal publik tidak pernah disentuh.

## Unggahan berkas (Replit App Storage)

Berkas Data Kursus dan video pelajaran MP4 yang diunggah disimpan di Replit App Storage. Di Repl, buka
**Tools → App Storage** dan buat sebuah bucket; Replit akan mengisi `PRIVATE_OBJECT_DIR`. Mode pengembangan dan
aplikasi yang diterbitkan memakai bucket yang sama. Di luar Replit, unggahan menjawab "tidak tersedia". Gunakan
tautan YouTube dan *tautan* data sebagai gantinya, atau ganti
`artifacts/api-server/src/lib/course-resource-storage.ts` dan `routes/course-videos.ts` dengan penyimpanan
S3-compatible milik Anda sendiri.
