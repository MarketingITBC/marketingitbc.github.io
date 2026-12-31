# Sistem Pendaftaran Mahasiswa Baru — ITBC Campus

Halaman pendaftaran resmi **Institut Teknologi dan Bisnis Carnegie (ITBC Campus)** yang siap di-publish di **GitHub Pages (`github.io`)** dan terhubung langsung ke **Google Spreadsheet** + **Google Drive** (untuk penyimpanan bukti pembayaran).

## Fitur Utama
- **Formulir 3 Langkah** yang bersih & responsif (mobile & desktop):
  1. **Data Pribadi (as per ID)**: Full Name, Place Of Birth, Date Of Birth, Mother's Maiden Name, Religion, Gender, Marital Status, Home Address.
  2. **Kontak & Akademik**: Personal Phone Number, Parents' Phone Number, Email Address, Education (School Name), Intended Major (`Information Systems ( IS )`, `Information Technology ( IT )`, `Entrepreneurship`), Preferred Class, Angkatan.
  3. **Bukti Pembayaran**: Pilihan `Bayar Nanti`, `Uang Registrasi`, `Uang Kegiatan`, atau `Keduanya`, mendukung cicilan/nominal bebas, drag-and-drop upload JPG/PNG/WEBP/PDF (maks. 5 MB) dengan preview langsung.
- **Tab Upload Bukti Pembayaran Susulan**: Calon mahasiswa yang sudah mendaftar bisa melampirkan/memperbarui bukti transfer menggunakan `Registration ID` atau `Email`.
- **Otomatisasi 4 Sheet Google Spreadsheet** (melalui `google-apps-script/Code.gs`):
  1. `Form Responses` (header ungu sesuai contoh)
  2. `Data Mahasiswa Baru` (otomatis tarik Nama, Jurusan, Asal Sekolah + dropdown validasi & warna status)
  3. `Pembayaran Mahasiswa Baru` (rumus otomatis Sisa, Status `Lunas`/`Belum Lunas`/`Tidak Aktif`, Total Dibayar, peringatan kuning jika tanggal bayar kosong, plus link bukti bayar ke Google Drive)
  4. `Daftar Pilihan` (editable list Beasiswa, Angkatan, Program hingga 10 baris)
- **Bukti Registrasi Printable** lengkap dengan Registration ID unik (`ITBC-2026-0001`).
- **Auto-save draf** di browser agar calon mahasiswa tidak kehilangan isian.
- **Koneksi langsung ke Google Sheets** (tanpa mode demo/dummy) melalui `APPS_SCRIPT_URL` di `config.js`.

## Struktur File
```
itbc-registration/
├── index.html                  # Halaman utama pendaftaran & upload bukti bayar
├── styles.css                  # Desain & tata letak responsif ITBC Campus
├── app.js                      # Logika form, validasi, upload base64, & preview
├── config.js                   # Konfigurasi URL Google Apps Script, biaya, & rekening
├── assets/
│   ├── itbc-logo-transparent.png
│   └── itbc-shield.png
└── google-apps-script/
    └── Code.gs                 # Script backend Google Sheets & Google Drive
```

## Cara Menghubungkan & Publish
1. Buat Google Spreadsheet baru → **Extensions → Apps Script** → paste `google-apps-script/Code.gs` → Save.
2. Jalankan fungsi **`setupSpreadsheet`** satu kali untuk membuat keempat sheet secara otomatis.
3. Klik **Deploy → New deployment → Web app** (*Execute as: Me*, *Who has access: Anyone*) → salin URL Web App.
4. Paste URL tersebut ke `APPS_SCRIPT_URL` di `config.js` (dan isi rekening resmi kampus di `BANK_ACCOUNTS`).
5. Upload seluruh folder ke repository GitHub → aktifkan **Settings → Pages** → selesai!
