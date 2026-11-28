/** Indonesian (reference) strings for the "common" area. Keep keys in sync with ../en/common.ts. */
export const common = {
  loadingContent: "Memuat konten pembelajaran",
  verifyingAccount: "Memverifikasi akun...",
  contentUnavailable: "Konten pembelajaran tidak tersedia",
  contentUnavailableBody: "{site} tidak dapat memuat pustaka kursus dari server. Coba lagi atau kembali ke katalog.",
  retry: "Coba lagi",
  catalog: "Katalog",
  notFoundTitle: "404 Halaman Tidak Ditemukan",
  notFoundBody: "Halaman yang Anda cari tidak tersedia atau mungkin telah dipindahkan.",
  missingClerkKey: "VITE_CLERK_PUBLISHABLE_KEY tidak ditemukan dalam berkas .env",
  language: "Bahasa",
  errorTitle: "Terjadi kesalahan",
  errorBody: "Bagian aplikasi ini mengalami kendala. Bagian aplikasi lainnya tetap berjalan.",
  auth: {
    signOutFailed: "Gagal keluar dari akun saat ini. Coba lagi.",
    preparingInvitation: "Menyiapkan undangan…",
    invitationTitle: "Terima undangan Learning Pass",
    invitationOtherAccount:
      "Anda sedang masuk dengan akun lain. Untuk menerima undangan, keluar dahulu lalu lanjutkan dengan email yang menerima undangan.",
    switchingAccount: "Mengalihkan akun…",
    signOutAndContinue: "Keluar dan lanjutkan undangan",
    invitationHint: "Lanjutkan dengan email yang menerima undangan. Anda tidak perlu menunggu email berisi kata sandi.",
  },
} as const;
