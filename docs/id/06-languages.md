---
title: "Bahasa"
parent: "Bahasa Indonesia"
nav_order: 6
---

# Bahasa

> 🇬🇧 [English](../06-languages.md)

Antarmuka tersedia dalam **Bahasa Indonesia** (`id`, bahasa acuan) dan **English** (`en`).

- Kunjungan pertama memakai `site.defaultLocale` di `site.config.ts`.
- Pengunjung mengganti bahasa di footer. Pilihannya disimpan di browser mereka (kunci `localStorage` `locale`), lalu
  halaman dimuat ulang dalam bahasa yang baru.
- Email dan pesan API selalu memakai `site.defaultLocale` (karena dikirim ke banyak orang sekaligus).
- Konten kursus (judul, pelajaran, kuis) Anda tulis sendiri dalam bahasa apa pun yang Anda ketik. Konten ini tidak
  diterjemahkan.

## Letak teksnya

| Teks | Berkas |
|---|---|
| Halaman web | `artifacts/learnspace/src/i18n/locales/id/<area>.ts` dan `…/en/<area>.ts` |
| Email, pesan error API | `artifacts/api-server/src/lib/i18n.ts` |
| Nama, tagline, hero, tautan footer | `lib/site-config/site.config.ts` (pasangan `{ id, en }`) |
| Judul dan deskripsi di browser | disusun dari `site.config.ts` oleh `artifacts/learnspace/vite.config.ts` |

Area web: `common`, `nav` (navbar, footer, beranda), `catalog`, `course`, `lesson`, `pass` (Learning Pass, checkout),
`events` (workshop, webinar), `blog`, `account` (profil, komunitas), `legal`, `creator`, `admin`.

## Mengubah teks

Cari teksnya (`grep -rn "Lihat katalog" artifacts/learnspace/src/i18n`), ubah string-nya di `id/` dan `en/`, selesai.
Placeholder seperti `{site}`, `{name}`, `{price}` harus tetap ada di kedua bahasa.

## Menambah teks di kode

```ts
// 1. add the key in locales/id/course.ts   →  certificate: "Unduh sertifikat {title}",
// 2. add the same key in locales/en/course.ts →  certificate: "Download the {title} certificate",
// 3. use it
import { t } from "@/i18n";
<Button>{t("course.certificate", { title: course.title })}</Button>
```

`t()` memiliki tipe (typed): kunci yang salah ketik atau belum ada di bahasa Inggris membuat `pnpm run typecheck`
gagal. Format tanggal, angka, dan uang dengan `formatDate`, `formatNumber`, `formatMoney` dari `@/i18n` agar ikut
menyesuaikan bahasa.

Di server: tambahkan kunci ke kedua kamus di `api-server/src/lib/i18n.ts` dan pakai `m("key", { vars })`.

## Menambah bahasa ketiga (misalnya bahasa Jawa `jv`)

1. `lib/site-config/site.config.ts`: `export type Locale = "id" | "en" | "jv";` — TypeScript lalu akan meminta nilai
   `jv` di setiap pasangan `{ id, en }` dalam konfigurasi.
2. Web: salin `locales/en/` ke `locales/jv/`, terjemahkan, lalu buat `locales/jv.ts` seperti `locales/en.ts`. Di
   `src/i18n/index.ts`, tambahkan `jv` ke `DICTS` dan ke pemeriksaan di `initialLocale()`, lalu pilih tag
   `intlLocale()` (`"jv-ID"`). Tambahkan pilihannya ke `LANGUAGES` di `src/components/footer.tsx`.
3. Server: tambahkan kamus `jv` di `api-server/src/lib/i18n.ts`.
4. `pnpm run typecheck` menampilkan semua kunci yang belum ada.

## Pengujian

Pengujian web berjalan dalam bahasa Indonesia (`src/test/setup.ts`), jadi tetap lulus apa pun bahasa default Anda. Jika
Anda mengubah string bahasa Indonesia yang diperiksa oleh sebuah pengujian, ubah pengujian itu agar memakai `t("…")`,
bukan teks literal yang baru.
