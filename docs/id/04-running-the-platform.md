---
title: "Menjalankan platform"
parent: "Bahasa Indonesia"
nav_order: 4
---

# Menjalankan platform

> 🇬🇧 [English](../04-running-the-platform.md)

<video controls preload="metadata" width="100%" poster="../assets/videos/3-alat-admin.jpg">
  <source src="../assets/videos/3-alat-admin.mp4" type="video/mp4">
  <a href="../assets/videos/3-alat-admin.mp4">▶ Tonton video (MP4)</a>
</video>

*Video (0:56): alat admin di sigro.id. Video lain di [10 Video panduan](10-videos.md).*

## Peran

| Peran | Bisa | Cara mendapatkannya |
|---|---|---|
| Pembelajar | Mengikuti kursus, melacak progres, membeli Learning Pass, mendaftar workshop, menautkan Discord | Mendaftar akun |
| Kreator | Semua yang ada di `/creator`: kursus, blog, workshop, pemberian Learning Pass manual | `LEARNING_CONTENT_ADMIN_EMAILS`, atau **Admin → Pengguna → peran Kreator** |
| Admin | Hak kreator + `/admin`: pengguna, peran, pengumuman kursus, email anggota, Discord | `PLATFORM_ADMIN_EMAILS` (admin awal, tidak bisa diturunkan perannya lewat antarmuka), atau **Admin → Pengguna → peran Admin** |

Peran diperiksa di server berdasarkan **email terverifikasi yang saat ini tercatat di Clerk**. Jadi, mengganti email
di Clerk juga mengubah apa yang bisa dilakukan orang tersebut.

## Halaman admin

| Halaman | Gunanya |
|---|---|
| `/admin/users` | Mencari akun, melihat status Learning Pass, mengubah peran, menghentikan atau memulihkan akses seseorang |
| `/creator/learning-pass` | Memberikan Learning Pass tanpa pembayaran (beasiswa, staf, mitra), bisa disertai email undangan |
| `/admin/course-announcements` | Melihat dan mengendalikan email "kursus baru" yang dikirim saat kursus pertama kali diterbitkan |
| `/admin/member-messages` | Mengirim email ke semua pemegang Learning Pass aktif (kirim uji dulu; peserta bisa berhenti berlangganan di profilnya) |
| `/admin/discord` | Memeriksa penyiapan bot Discord dan anggota yang perannya disinkronkan |

## Pembayaran dalam praktik

- Peserta membayar lewat halaman Midtrans (kartu, transfer bank, e-wallet, QRIS, tergantung akun Midtrans Anda).
- Midtrans memanggil `/api/payments/midtrans/notifications`. Server memeriksa tanda tangan **dan** menanyakan status
  terkini ke Midtrans sebelum menandai pembayaran lunas, sehingga notifikasi palsu atau yang diputar ulang tidak bisa
  membuka akses.
- Jika notifikasi tidak pernah datang, sebuah proses latar belakang memeriksa ulang pembayaran yang belum selesai
  setiap `PAYMENT_RECONCILE_INTERVAL_MINUTES` (bawaan 10).
- Jika email sudah dikonfigurasi, pembeli menerima konfirmasi dan kreator menerima pemberitahuan "pendaftaran
  workshop berbayar".
- Pengembalian dana (refund) dilakukan di dasbor Midtrans. Saat Midtrans melaporkan refund atau chargeback,
  pembayaran ditandai gagal; setelah itu periksa pembeli di **Admin → Pengguna**.

## Proses latar belakang

Proses API menjalankan tugas-tugas ini dengan timer. API harus tetap menyala (Replit **Reserved VM**, atau server
yang selalu aktif):

| Tugas | Fungsinya |
|---|---|
| Rekonsiliasi pembayaran | Memeriksa ulang pembayaran tertunda ke Midtrans; mengirim email konfirmasi yang tertunda |
| Pengingat webinar | Mengirim email ke pengguna terdaftar sebelum webinar dimulai |
| Pengumuman kursus | Mengirim email "kursus baru" secara bertahap |
| Email anggota | Mengirim email admin ke pemegang pass secara bertahap, dengan percobaan ulang |
| Sinkronisasi Discord | Memberi / mencabut peran anggota saat status Learning Pass berubah (hanya di produksi) |
| Pembersihan berkas | Menghapus unggahan yang dimulai tetapi tidak pernah selesai |

## Cadangan (backup)

Semua yang penting ada di PostgreSQL (akun, progres, kursus, pembayaran), ditambah berkas unggahan di App Storage.

- Replit: gunakan fitur point-in-time restore / backup database, dan ekspor secara rutin:
  `pg_dump "$DATABASE_URL" > backup-$(date +%F).sql`
- Server sendiri: jalankan `pg_dump` setiap malam ke mesin lain (lihat [08](08-own-server.md)).

Clerk menyimpan akun login; tabel lokal `users` terhubung ke akun tersebut melalui Clerk ID.

## Memperbarui template

Jika repository Anda dibuat dari template ini, ambil perbaikan terbaru dengan menambahkan template sebagai remote
kedua:

```bash
git remote add template https://github.com/firmanhadi21/online-course-template.git
git fetch template
git merge template/main      # resolve conflicts, usually only in site.config.ts and your locale edits
pnpm install && pnpm db:push && pnpm check
```

Konflik biasanya hanya muncul di `site.config.ts` dan di teks bahasa yang Anda ubah.
