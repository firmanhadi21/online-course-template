---
title: "Membuat kursus"
parent: "Bahasa Indonesia"
nav_order: 3
---

# Membuat kursus

> 🇬🇧 [English](../03-creating-courses.md)

<video controls preload="metadata" width="100%" poster="../assets/videos/2-membuat-kursus.jpg">
  <source src="../assets/videos/2-membuat-kursus.mp4" type="video/mp4">
  <a href="../assets/videos/2-membuat-kursus.mp4">▶ Tonton video (MP4)</a>
</video>

*Video (1:17): membuat kursus di sigro.id. Video lain di [10 Video panduan](10-videos.md).*

Semua pekerjaan dilakukan di browser, di **ruang kerja kreator** (`/creator`). Anda memerlukan akun kreator atau
admin: email Anda tercantum di `LEARNING_CONTENT_ADMIN_EMAILS` / `PLATFORM_ADMIN_EMAILS`, atau Anda diberi peran
*Kreator* di **Admin → Pengguna**.

## Susunan sebuah kursus

```
Course ── title, descriptions, topic, level, duration, outcomes, access (free / exclusive), featured
 └─ Module ── title, description, "free module" switch, preview lesson
     ├─ Lesson ── title, duration, summary, YouTube link or uploaded MP4, text (rich HTML), knowledge checks
     └─ Quiz ──── title, passing score, multiple-choice questions with explanations
```

Artinya: kursus (judul, deskripsi, topik, tingkat, durasi, hasil belajar, akses gratis/eksklusif, unggulan) berisi
modul (judul, deskripsi, sakelar "seluruh modul gratis", pelajaran pratinjau). Modul berisi pelajaran (judul, durasi,
ringkasan, tautan YouTube atau MP4 yang diunggah, teks HTML, pemeriksaan pengetahuan) dan kuis (judul, nilai lulus,
soal pilihan ganda beserta penjelasannya).

## Siapa bisa melihat apa

| Akses kursus | Pengunjung (belum login) | Sudah login, tanpa Learning Pass | Pemegang Learning Pass / admin |
|---|---|---|---|
| **Gratis** | Halaman kursus, pelajaran pratinjau tiap modul | Semua pelajaran, progres, kuis | Semuanya |
| **Eksklusif** | Halaman kursus, pelajaran pratinjau tiap modul | Pelajaran di modul bertanda **gratis**; selain itu muncul ajakan membeli Learning Pass | Semuanya |

- **Pelajaran pratinjau**: satu pelajaran per modul yang bisa dibuka siapa saja untuk mencoba kursus. Pilih di
  pengaturan modul (**Pelajaran pratinjau gratis**).
- **Modul gratis**: dalam kursus eksklusif, semua pelajaran di modul itu terbuka bagi pengguna yang sudah login
  (cocok untuk modul 0 "Persiapan"). Sakelarnya bernama **Seluruh modul gratis**.
- **Learning Pass**: satu kali bayar (harga di `site.config.ts`) untuk membuka semua kursus eksklusif, seumur hidup.
  Admin juga bisa memberikannya secara manual.

## Langkah demi langkah

1. **Kreator → Draf Baru**. Isi judul, deskripsi singkat (kartu di katalog), deskripsi lengkap (halaman kursus),
   topik, tingkat kesulitan, estimasi waktu, dan 3–5 hasil belajar ("Setelah kursus ini Anda dapat …").
2. **Tingkat Akses**: gratis atau eksklusif. **Unggulan** menampilkan kursus di halaman utama.
3. **Tambah Modul**, lalu tambahkan pelajaran di dalamnya:
   - *Video*: tempel tautan YouTube (tautan tontonan, berbagi, Shorts, siaran langsung, atau sematan semuanya bisa),
     **atau** unggah MP4 (maksimum 100 MB, perlu Replit App Storage). Tautan YouTube lebih diutamakan daripada
     video unggahan.
   - *Konten*: teks pelajaran. Judul, daftar, tautan, gambar, kode, dan kutipan didukung. HTML dibersihkan saat
     disimpan, jadi skrip dan atribut yang tidak aman dihapus.
   - *Pemeriksaan pengetahuan*: pertanyaan singkat di dalam pelajaran, dijawab sambil peserta membaca.
4. **Kuis modul** (opsional): soal pilihan ganda dengan jawaban benar, penjelasan yang tampil setelah menjawab, dan
   nilai lulus dalam persen. Peserta melihat hasilnya; kelulusan dicatat bersama progres mereka.
5. **Data Kursus** (opsional, di bawah editor): berkas (dataset, slide, PDF) atau tautan untuk peserta yang punya
   akses penuh. Berkas memerlukan Replit App Storage.
6. **Simpan perubahan** menyimpan kursus sebagai draf, yang hanya terlihat di ruang kerja kreator; buka dari sana
   untuk memeriksanya. **Terbitkan** membuatnya publik (**Batalkan penerbitan** menariknya kembali). Saat kursus
   pertama kali diterbitkan, pengguna yang mengaktifkan notifikasi mendapat email "kursus baru" (jika email sudah
   dikonfigurasi).

## Tips

- Buat pelajaran singkat (5–15 menit), satu gagasan per pelajaran. Taruh berkas latihan di Data Kursus.
- Tulis ringkasan sebagai jawaban atas pertanyaan "apa yang bisa saya lakukan setelah pelajaran ini?"
- Setiap soal kuis sebaiknya menguji hal yang diajarkan di pelajaran, dan penjelasannya menyebutkan *mengapa*.
- Katalog menampilkan kursus terbaru lebih dulu. Menerbitkan ulang tidak mengubah urutan.
- Teks kursus ditulis dalam satu bahasa (bahasa yang Anda ketik). Antarmuka di sekitarnya mengikuti pilihan
  pengunjung. Untuk katalog dua bahasa, buat satu kursus per bahasa dan sebutkan bahasanya di judul.

## Data kursus tanpa editor

Setiap kursus disimpan sebagai satu baris di tabel `learning_content`; modul dan pelajaran ada di satu kolom JSON.
[`scripts/src/seed-example-course.ts`](https://github.com/firmanhadi21/online-course-template/blob/main/scripts/src/seed-example-course.ts) menunjukkan struktur persisnya dan
menambahkan atau memperbarui kursus berdasarkan slug. Salin berkas itu untuk mengimpor kursus yang Anda tulis dalam
kode atau hasilkan dari sistem lain, lalu jalankan dengan `pnpm db:seed` (atau
`pnpm --filter @workspace/scripts exec tsx src/<your-file>.ts`).

## Blog, workshop, dan webinar

- **Kreator → Kelola Blog**: artikel dengan sampul, ringkasan, dan topik; draf / terbit.
- **Kreator → Kelola Workshop**: sesi langsung dengan tanggal, host, format, tautan dan detail pertemuan, kapasitas,
  dan harga (gratis atau berbayar lewat Midtrans). Pemegang Learning Pass mendapat potongan
  `workshopDiscountPercent` untuk workshop berbayar. *Webinar* adalah sesi berjenis webinar; pengguna yang terdaftar
  menerima email pengingat sebelum acara dimulai.
