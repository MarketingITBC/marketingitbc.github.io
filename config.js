/**
 * KONFIGURASI PENDAFTARAN MAHASISWA BARU - ITBC CAMPUS
 * ---------------------------------------------------
 * Edit file ini sebelum publish ke GitHub Pages.
 */
window.ITBC_CONFIG = {
  // Paste URL Web App Google Apps Script Anda di bawah ini agar form langsung
  // menyimpan data ke Google Spreadsheet & Google Drive.
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbzyFbhPUHy0ikr_ApFxYUcqOJ8EfCI-WfxtMrIAThJjG0Fm-RM94X3IpqWJe51m3fGmBw/exec",

  // Informasi kampus & tampilan
  CAMPUS_SHORT: "ITBC Campus",
  CAMPUS_FULL: "Institut Teknologi dan Bisnis Carnegie",
  ADMISSIONS_LABEL: "Penerimaan Mahasiswa Baru",

  // Kontak Tim IT / Bantuan Pendaftaran (WhatsApp)
  WHATSAPP_ADMIN: "6282297999368",
  WHATSAPP_DISPLAY: "0822-9799-9368",
  WHATSAPP_NAME: "Sir Jose (Tim IT)",
  WHATSAPP_DEFAULT_MSG: "Halo Sir Jose (Tim IT ITBC Campus), saya menghubungi dari website pendaftaran mahasiswa baru. Ada beberapa hal yang ingin saya tanyakan mengenai pendaftaran.",
  EMAIL_ADMIN: "",

  // Standar biaya default (sesuai screenshot Pembayaran Mahasiswa Baru)
  FEES: {
    REGISTRASI: 700000,
    KEGIATAN: 2000000,
  },

  // Pilihan daftar jurusan (sesuai screenshot)
  MAJORS: [
    {
      value: "Information Systems ( IS )",
      short: "IS",
      label: "Information Systems",
      desc: "Sistem informasi bisnis, analisis data, dan manajemen teknologi enterprise.",
    },
    {
      value: "Information Technology ( IT )",
      short: "IT",
      label: "Information Technology",
      desc: "Rekayasa perangkat lunak, jaringan, keamanan siber, dan pengembangan aplikasi.",
    },
    {
      value: "Entrepreneurship",
      short: "ENT",
      label: "Entrepreneurship",
      desc: "Bisnis digital, inovasi startup, kepemimpinan, dan strategi kewirausahaan.",
    },
  ],

  // Pilihan kelas & angkatan default (sinkron otomatis jika terhubung ke Spreadsheet)
  CLASSES: ["Regular Class", "International Class"],
  ANGKATAN: ["Angkatan 2026", "Angkatan 2027", "Angkatan 2028"],

  // Rekening tujuan transfer pembayaran resmi
  BANK_ACCOUNTS: [
    {
      bank: "Bank BCA",
      accountNumber: "0229041888",
      accountName: "YAY BINA INSAN NEGARA",
    },
  ],
};
