/**
 * =============================================================================
 * ITBC CAMPUS - SISTEM PENDAFTARAN MAHASISWA BARU (Google Apps Script v2.3)
 * =============================================================================
 * Keamanan & Anti-Spam v2.3:
 * - File & folder bukti pembayaran di Google Drive bersifat PRIVAT (hanya admin
 *   yang bisa membuka lewat Google Spreadsheet).
 * - URL Google Drive TIDAK PERNAH dikirim ke web publik.
 * - Cek Status & Upload Bukti Bayar wajib cocok Registration ID + Email.
 * - Anti-spam otomatis: Honeypot bot trap, cek kecepatan isi form, cek duplikat
 *   Email / No. HP, Rate Limit (CacheService), validasi format ketat di server,
 *   serta saklar darurat REGISTRATION_OPEN di CONFIG.
 * =============================================================================
 */

const CONFIG = {
  SHEETS: {
    DASHBOARD: 'Dashboard',
    ANTREAN: 'Antrean Verifikasi',
    FORM: 'Form Responses',
    MAHASISWA: 'Data Mahasiswa Baru',
    PEMBAYARAN: 'Pembayaran Mahasiswa Baru',
    RIWAYAT: 'Riwayat Pembayaran',
    PENGUMUMAN: 'Pengumuman',
    PILIHAN: 'Daftar Pilihan',
  },
  DRIVE_FOLDER_NAME: 'Bukti Pembayaran PMB ITBC',
  MAX_DATA_ROWS: 250,
  // Saklar darurat: ubah ke false jika ingin menutup sementara penerimaan data
  REGISTRATION_OPEN: true,
  SECURITY: {
    MIN_FILL_MS: 6000,           // Minimal 6 detik untuk mengisi form (cegah bot instan)
    MAX_REG_PER_5_MIN: 10,       // Maks. 10 pendaftaran global per 5 menit
    MAX_PAY_PER_5_MIN: 20,       // Maks. 20 upload bukti bayar global per 5 menit
    DUPLICATE_COOLDOWN_SEC: 3600, // 1 jam cooldown per email/HP jika baru saja submit
    MAX_FAILED_LOOKUPS: 6,       // Maks. 6 percobaan gagal cek status per 5 menit per ID
  },
  DEFAULT_FEES: {
    REGISTRASI: 700000,
    KEGIATAN: 2000000,
  },
  COLORS: {
    CRIMSON: '#D91920',
    PURPLE: '#4E3272',
    NAVY: '#1E3A5F',
    NAVY_SOFT: '#EEF3F9',
    GREY_DARK: '#595959',
    GREY_MID: '#7F7F7F',
    ORANGE: '#C65911',
    BLUE: '#2F5597',
    GREEN_HEADER: '#548235',
    WHITE: '#FFFFFF',
    NOTE_BG: '#F8F9FA',
    BORDER: '#D0D7DE',
    ACTIVE_BG: '#C6EFCE',
    ACTIVE_TEXT: '#006100',
    INACTIVE_BG: '#D9D9D9',
    INACTIVE_TEXT: '#595959',
    UNPAID_BG: '#FFC7CE',
    UNPAID_TEXT: '#9C0006',
    WARN_BG: '#FFF2CC',
    WARN_TEXT: '#7F6000',
  },
};

/**
 * Jalankan fungsi ini SEKALI (atau ulangi kapan saja dengan aman) untuk
 * membuat / memperbarui seluruh 6 sheet termasuk Dashboard & Riwayat Pembayaran.
 */
function setupSpreadsheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sep = getFormulaSeparator_(ss);

  const dashSheet = getOrCreateSheet_(ss, CONFIG.SHEETS.DASHBOARD);
  const antreanSheet = getOrCreateSheet_(ss, CONFIG.SHEETS.ANTREAN);
  const pilihanSheet = getOrCreateSheet_(ss, CONFIG.SHEETS.PILIHAN);
  const formSheet = getOrCreateSheet_(ss, CONFIG.SHEETS.FORM);
  const mhsSheet = getOrCreateSheet_(ss, CONFIG.SHEETS.MAHASISWA);
  const paySheet = getOrCreateSheet_(ss, CONFIG.SHEETS.PEMBAYARAN);
  const histSheet = getOrCreateSheet_(ss, CONFIG.SHEETS.RIWAYAT);
  const infoSheet = getOrCreateSheet_(ss, CONFIG.SHEETS.PENGUMUMAN);

  // Urutan tab yang rapi
  [dashSheet, antreanSheet, formSheet, mhsSheet, paySheet, histSheet, infoSheet, pilihanSheet].forEach(function (sh, idx) {
    ss.setActiveSheet(sh);
    ss.moveActiveSheet(idx + 1);
  });

  setupDaftarPilihan_(pilihanSheet);
  setupAntreanVerifikasi_(antreanSheet);
  setupFormResponses_(formSheet);
  setupDataMahasiswa_(mhsSheet, pilihanSheet, sep);
  setupPembayaranMahasiswa_(paySheet, sep);
  setupRiwayatPembayaran_(histSheet);
  setupPengumuman_(infoSheet, pilihanSheet);
  setupDashboard_(dashSheet, sep);

  // Pastikan folder induk Drive sudah siap
  getOrCreateDriveFolder_(CONFIG.DRIVE_FOLDER_NAME);

  SpreadsheetApp.flush();
  ss.setActiveSheet(dashSheet);
  Logger.log('Setup v2.4 selesai! 7 sheet (termasuk Pengumuman) siap. Locale: ' + ss.getSpreadsheetLocale() + ' | Pemisah rumus: "' + sep + '"');
}

/**
 * Menghapus seluruh data pendaftar uji coba tanpa merusak header, rumus,
 * dropdown, Dashboard, maupun Daftar Pilihan.
 */
function resetAllData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const formSheet = ss.getSheetByName(CONFIG.SHEETS.FORM);
  const mhsSheet = ss.getSheetByName(CONFIG.SHEETS.MAHASISWA);
  const paySheet = ss.getSheetByName(CONFIG.SHEETS.PEMBAYARAN);
  const histSheet = ss.getSheetByName(CONFIG.SHEETS.RIWAYAT);

  if (formSheet && formSheet.getLastRow() >= 2) {
    formSheet.getRange(2, 1, formSheet.getLastRow() - 1, Math.max(25, formSheet.getLastColumn())).clearContent();
  }
  if (mhsSheet) {
    mhsSheet.getRange(5, 5, CONFIG.MAX_DATA_ROWS, 6).clearContent();
  }
  if (paySheet) {
    paySheet.getRange(5, 3, CONFIG.MAX_DATA_ROWS, 3).clearContent();
    paySheet.getRange(5, 8, CONFIG.MAX_DATA_ROWS, 3).clearContent();
    paySheet.getRange(5, 14, CONFIG.MAX_DATA_ROWS, 3).clearContent();
  }
  if (histSheet && histSheet.getLastRow() >= 2) {
    histSheet.getRange(2, 1, histSheet.getLastRow() - 1, Math.max(11, histSheet.getLastColumn())).clearContent();
  }

  SpreadsheetApp.flush();
  Logger.log('Reset selesai! Seluruh data uji coba telah dibersihkan (termasuk Riwayat Pembayaran).');
}

/**
 * Jalankan fungsi ini SEKALI untuk memasukkan 14 data mahasiswa dari screenshot
 * secara rapi dengan ID berurutan ITBC-2026-0001 s/d ITBC-2026-0014.
 */
function importDataAwal() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const formSheet = ss.getSheetByName(CONFIG.SHEETS.FORM);
  const mhsSheet = ss.getSheetByName(CONFIG.SHEETS.MAHASISWA);
  const paySheet = ss.getSheetByName(CONFIG.SHEETS.PEMBAYARAN);
  const histSheet = ss.getSheetByName(CONFIG.SHEETS.RIWAYAT);

  if (!formSheet || !mhsSheet || !paySheet) {
    setupSpreadsheet();
  }

  const data = [
    { name: 'Johnson', pob: 'Medan', dob: '2000-10-23', mother: 'Suryani', religion: 'Buddha', gender: 'Male', marital: 'Single', address: 'Komplek platina asri resindence', phone: '08217245249', parentsPhone: '0821-6133-8468', email: 'jhonson.lom2@gmail.com', major: 'Information Systems ( IS )', school: 'SMA ANUGERAH HARAPAN BANGSA', kelas: 'Regular Class', angkatan: 'Angkatan 2026', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 4, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-10-20', actFee: 2000000, actPaid: 2000000, actDate: '2026-10-20' },
    { name: 'ALEXANDER FERNANDO DELIS', pob: 'Riau, pekanbaru', dob: '2005-10-28', mother: 'Elice Wiliam', religion: 'Buddha', gender: 'Male', marital: 'Single', address: 'Jln bringjend katamaso Gg rela', phone: '088210945825', parentsPhone: '+62 811-6590-882 (wali)', email: 'jacksonman213@gmail.com', major: 'Information Technology ( IT )', school: 'SMA WR. SURATMAN 2', kelas: 'Regular Class', angkatan: 'Angkatan 2026', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 4, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-10-05', actFee: 2000000, actPaid: 500000, actDate: '2026-10-15' },
    { name: 'Vivian Cen', pob: 'Medan', dob: '2009-06-11', mother: 'Melissa', religion: 'Buddha', gender: 'Female', marital: 'Single', address: 'Jalan Lalang Panjang, Pancing', phone: '089613538923', parentsPhone: '081361439809', email: 'pianchelln09@gmail.com', major: 'Information Systems ( IS )', school: 'SMAS DR. WAHIDIN SUDIROHUSODO', kelas: 'International Class', angkatan: 'Angkatan 2027', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 1, program: 'Sibling', regFee: 350000, regPaid: 350000, regDate: '2026-10-29', actFee: 1000000, actPaid: 1000000, actDate: '2026-10-29' },
    { name: 'MARVEL RAJASA', pob: 'Medan', dob: '2008-07-24', mother: 'Fransisca', religion: 'Buddha', gender: 'Male', marital: 'Single', address: 'Jl Biawak No 89', phone: '0812-1458-3588', parentsPhone: '0812-6582-226', email: 'joseken2509@gmail.com', major: 'Information Technology ( IT )', school: 'SMA BODHICITTA', kelas: 'Regular Class', angkatan: 'Angkatan 2026', status: 'Tidak Aktif', beasiswa: 'Beasiswa Yayasan', lama: 4, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-09-21', actFee: 2000000, actPaid: 300000, actDate: '2026-09-21' },
    { name: 'Harry', pob: 'Medan', dob: '2008-05-04', mother: 'Tanty', religion: 'Buddha', gender: 'Male', marital: 'Single', address: 'Jl.Hos.Cokroaminoto179', phone: '0882016015155', parentsPhone: '082165567753', email: 'hh773305ry@gmail.com', major: 'Information Systems ( IS )', school: 'SMA METHODIST 2 MEDAN', kelas: 'Regular Class', angkatan: 'Angkatan 2027', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 1, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-11-14', actFee: 2000000, actPaid: 0, actDate: '' },
    { name: 'Surya Dharmawan Tio', pob: 'Medan', dob: '2008-03-26', mother: 'Herawaty Tionoto', religion: 'Buddha', gender: 'Male', marital: 'Single', address: 'Jl.Kapten Jumhana No.35 D', phone: '081260898078', parentsPhone: '085359139875', email: 'suryadharmawantio@gmail.com', major: 'Information Systems ( IS )', school: 'SMA Maitreyawira Deli Serdang', kelas: 'Regular Class', angkatan: 'Angkatan 2026', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 4, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-11-19', actFee: 2000000, actPaid: 2000000, actDate: '2026-11-19' },
    { name: 'Lavenda cuang', pob: 'Medan', dob: '2009-10-24', mother: 'Yap mei fang', religion: 'Buddha', gender: 'Female', marital: 'Single', address: 'Jln pukat bnting 4 GG teladan la', phone: '0822-6044-2881', parentsPhone: '081370691002', email: 'lavendacuang83@gmail.com', major: 'Entrepreneurship', school: 'SMA BODHICITTA', kelas: 'Regular Class', angkatan: 'Angkatan 2027', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 1, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-11-19', actFee: 2000000, actPaid: 0, actDate: '' },
    { name: 'anna maria lestari br sebayang', pob: 'kisaran', dob: '2009-10-24', mother: 'minar siregar', religion: 'Kristen Protestan', gender: 'Female', marital: 'Single', address: 'akasia kisaran', phone: '083194972897', parentsPhone: '+62 823-7180-1542', email: 'annajsu8@gmail.com', major: 'Entrepreneurship', school: 'SMA METHODIST KISARAN', kelas: 'International Class', angkatan: 'Angkatan 2027', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 1, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-11-21', actFee: 2000000, actPaid: 0, actDate: '' },
    { name: 'Carissa', pob: 'Medan', dob: '2009-06-02', mother: 'Li Ling', religion: 'Buddha', gender: 'Female', marital: 'Single', address: 'Jl. Kh Agus Salim, Kisaran, Kabu', phone: '085360237328', parentsPhone: '082367913399', email: 'carissayhuis@gmail.com', major: 'Entrepreneurship', school: 'SMA METHODIST KISARAN', kelas: 'International Class', angkatan: 'Angkatan 2027', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 1, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-11-21', actFee: 2000000, actPaid: 0, actDate: '' },
    { name: 'Jesline canago', pob: 'Kisaran', dob: '2009-07-06', mother: 'Ida elvina', religion: 'Buddha', gender: 'Female', marital: 'Single', address: 'Jl.penegak no 50', phone: '083119873203', parentsPhone: '083119887168', email: 'elvina.aira@gmail.com', major: 'Entrepreneurship', school: 'SMA METHODIST KISARAN', kelas: 'International Class', angkatan: 'Angkatan 2027', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 1, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-11-30', actFee: 2000000, actPaid: 0, actDate: '' },
    { name: 'Marchellie', pob: 'Medan', dob: '2008-03-04', mother: 'Suryana', religion: 'Buddha', gender: 'Female', marital: 'Single', address: 'Jl. Tanjung Balai perumahan ko', phone: '083170532703', parentsPhone: '082162134549', email: 'chelliemar7@gmail.com', major: 'Information Systems ( IS )', school: 'SMA Letjend Haryono MT', kelas: 'Regular Class', angkatan: 'Angkatan 2027', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 1, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-12-17', actFee: 2000000, actPaid: 0, actDate: '' },
    { name: 'Raymond Aurelius Wongso', pob: 'Medan Timur', dob: '2009-02-26', mother: 'Lina', religion: 'Buddha', gender: 'Male', marital: 'Single', address: 'Jln. Sambu, Gg. Buntu, Nomor 3', phone: '082169173405', parentsPhone: '082273728078', email: 'marioboygamingyt@gmail.com', major: 'Information Systems ( IS )', school: 'SMA BODHICITTA', kelas: 'International Class', angkatan: 'Angkatan 2027', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 1, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-12-17', actFee: 2000000, actPaid: 0, actDate: '' },
    { name: 'Angelica octaviani', pob: 'Medan', dob: '2009-10-24', mother: 'Rita', religion: 'Buddha', gender: 'Female', marital: 'Single', address: 'jln ar hakim gg bakung no 40', phone: '085196774948', parentsPhone: '082181309571', email: 'angelicaaoctaviani@gmail.com', major: 'Information Technology ( IT )', school: 'SMA BODHICITTA', kelas: 'Regular Class', angkatan: 'Angkatan 2027', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 1, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-12-17', actFee: 2000000, actPaid: 0, actDate: '' },
    { name: 'Gavinn Halim', pob: 'Medan', dob: '2009-12-03', mother: 'Santi Sardi', religion: 'Buddha', gender: 'Male', marital: 'Single', address: 'Jl.SM.RAJA PERUM CITRA HAR', phone: '0813-6831-8636', parentsPhone: "0852-6191-6166 (Father's)", email: 'gavinkeren12@gmail.com', major: 'Information Technology ( IT )', school: 'SMA DJUANDA TEBING TINGGI', kelas: 'International Class', angkatan: 'Angkatan 2027', status: 'Aktif', beasiswa: 'Beasiswa Yayasan', lama: 1, program: 'Tidak Ada', regFee: 700000, regPaid: 700000, regDate: '2026-12-22', actFee: 2000000, actPaid: 2000000, actDate: '2026-12-22' },
  ];

  // Bersihkan dulu agar tidak dobel
  resetAllData();

  const fSheet = ss.getSheetByName(CONFIG.SHEETS.FORM);
  const mSheet = ss.getSheetByName(CONFIG.SHEETS.MAHASISWA);
  const pSheet = ss.getSheetByName(CONFIG.SHEETS.PEMBAYARAN);
  const hSheet = ss.getSheetByName(CONFIG.SHEETS.RIWAYAT);
  const now = new Date();

  const formRows = [];
  const mhsRows = [];
  const payRegRows = [];
  const payActRows = [];
  const histRows = [];
  let histNo = 1;

  data.forEach(function (d, i) {
    const regId = 'ITBC-2026-' + String(i + 1).padStart(4, '0');
    const dobDate = d.dob ? parseDate_(d.dob) : '';
    const regDate = d.regDate ? parseDate_(d.regDate) : '';
    const actDate = d.actDate ? parseDate_(d.actDate) : '';
    const payType = (d.regPaid > 0 && d.actPaid > 0) ? 'Registrasi + Uang Kegiatan' : (d.regPaid > 0 ? 'Uang Registrasi' : 'Belum Bayar');

    formRows.push([
      regDate || now,
      regId,
      d.name,
      d.pob,
      dobDate,
      d.mother,
      d.religion,
      d.gender,
      d.marital,
      d.address,
      "'" + d.phone,
      "'" + d.parentsPhone,
      d.school,
      d.major,
      d.email,
      d.kelas,
      d.angkatan,
      payType,
      d.regPaid,
      d.actPaid,
      actDate || regDate || '',
      '', '', '',
      'Import data awal',
    ]);

    mhsRows.push([d.kelas, d.angkatan, d.status, d.beasiswa, d.lama, d.program]);
    payRegRows.push([d.regFee, d.regPaid, regDate]);
    payActRows.push([d.actFee, d.actPaid, actDate]);

    if (d.regPaid > 0) {
      histRows.push([histNo++, regDate || now, regId, d.name, 'Uang Registrasi', 1, d.regPaid, regDate || now, '', '', 'Import data awal']);
    }
    if (d.actPaid > 0) {
      histRows.push([histNo++, actDate || now, regId, d.name, 'Uang Kegiatan', 1, d.actPaid, actDate || now, '', '', 'Import data awal']);
    }
  });

  fSheet.getRange(2, 1, formRows.length, 25).setValues(formRows);
  fSheet.getRange(2, 1, formRows.length, 1).setNumberFormat('dd/mm/yyyy hh:mm');
  fSheet.getRange(2, 5, formRows.length, 1).setNumberFormat('dd/mm/yyyy');
  fSheet.getRange(2, 19, formRows.length, 2).setNumberFormat('"Rp "#,##0');
  fSheet.getRange(2, 21, formRows.length, 1).setNumberFormat('dd/mm/yyyy');

  mSheet.getRange(5, 5, mhsRows.length, 6).setValues(mhsRows);
  pSheet.getRange(5, 3, payRegRows.length, 3).setValues(payRegRows);
  pSheet.getRange(5, 8, payActRows.length, 3).setValues(payActRows);

  if (hSheet && histRows.length > 0) {
    hSheet.getRange(2, 1, histRows.length, 11).setValues(histRows);
    hSheet.getRange(2, 1, histRows.length, 1).setHorizontalAlignment('center');
    hSheet.getRange(2, 2, histRows.length, 1).setNumberFormat('dd/mm/yyyy hh:mm');
    hSheet.getRange(2, 6, histRows.length, 1).setHorizontalAlignment('center');
    hSheet.getRange(2, 7, histRows.length, 1).setNumberFormat('"Rp "#,##0');
    hSheet.getRange(2, 8, histRows.length, 1).setNumberFormat('dd/mm/yyyy').setHorizontalAlignment('center');
  }

  SpreadsheetApp.flush();
  Logger.log('Import selesai! ' + data.length + ' mahasiswa (ITBC-2026-0001 s/d ITBC-2026-0014) berhasil dimasukkan.');
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('PMB ITBC')
    .addItem('Proses Antrean Verifikasi (Setujui / Tolak)', 'prosesAntreanVerifikasi')
    .addSeparator()
    .addItem('Setup / Rapikan Ulang Sheet', 'setupSpreadsheet')
    .addToUi();
}

function setupAntreanVerifikasi_(sheet) {
  sheet.setTabColor('#D97706');
  const headers = [
    'Status Verifikasi',
    'Timestamp',
    'Kode Antrean',
    'Full Name ( as per ID )',
    'Place Of Birth',
    'Date Of Birth',
    "Mother's Maiden Name",
    'Religion',
    'Gender',
    'Marital Status',
    'Home Address',
    'Personal Phone Number',
    "Parents' Phone Number",
    'Education ( School )',
    'Intended Major',
    'Email Address',
    'Preferred Class',
    'Angkatan',
    'Payment Type',
    'Reg Fee Paid',
    'Act Fee Paid',
    'Payment Date',
    'Bukti Registrasi',
    'Bukti Kegiatan',
    'Folder Drive',
    'Notes',
  ];
  ensureSheetSize_(sheet, 20, headers.length);
  sheet.getRange(1, 1, 1, headers.length).setValues([headers])
    .setBackground('#B45309')
    .setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrap(true);
  sheet.setRowHeight(1, 40);
  sheet.setFrozenRows(1);
  sheet.setFrozenColumns(4);

  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['Menunggu', 'Setujui', 'Tolak'], true)
    .setAllowInvalid(false).build();
  sheet.getRange(2, 1, 100, 1).setDataValidation(rule);

  const stRange = sheet.getRange(2, 1, 100, 1);
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Menunggu')
      .setBackground('#FFF2CC').setFontColor('#7F6000').setRanges([stRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Setujui')
      .setBackground('#C6EFCE').setFontColor('#006100').setRanges([stRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Tolak')
      .setBackground('#FFC7CE').setFontColor('#9C0006').setRanges([stRange]).build(),
  ]);
}

/**
 * Jalankan dari menu "PMB ITBC -> Proses Antrean Verifikasi" untuk memindahkan
 * pendaftar berstatus "Setujui" ke Spreadsheet utama & menghapus yang "Tolak".
 */
function prosesAntreanVerifikasi() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const antreanSheet = ss.getSheetByName(CONFIG.SHEETS.ANTREAN);
  const formSheet = ss.getSheetByName(CONFIG.SHEETS.FORM);
  const mhsSheet = ss.getSheetByName(CONFIG.SHEETS.MAHASISWA);
  const paySheet = ss.getSheetByName(CONFIG.SHEETS.PEMBAYARAN);
  if (!antreanSheet || antreanSheet.getLastRow() < 2) return;

  const sep = getFormulaSeparator_(ss);
  const lastRow = antreanSheet.getLastRow();
  const values = antreanSheet.getRange(2, 1, lastRow - 1, 26).getValues();
  const formulas = antreanSheet.getRange(2, 23, lastRow - 1, 3).getFormulas();

  let approved = 0;
  let rejected = 0;

  for (let i = values.length - 1; i >= 0; i--) {
    const status = String(values[i][0] || '').trim();
    const rowNum = 2 + i;

    if (status === 'Tolak') {
      antreanSheet.deleteRow(rowNum);
      rejected++;
      continue;
    }

    if (status === 'Setujui') {
      const r = values[i];
      const f = formulas[i];
      const nextFormRow = Math.max(2, formSheet.getLastRow() + 1);
      const seqNum = nextFormRow - 1;
      const now = new Date();
      const regId = 'ITBC-' + now.getFullYear() + '-' + String(seqNum).padStart(4, '0') + '-' + randomCode_(4);

      const formRowVals = [[
        r[1] || now,
        regId,
        r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10],
        "'" + String(r[11] || '').replace(/^'/, ''),
        "'" + String(r[12] || '').replace(/^'/, ''),
        r[13], r[14], r[15], r[16], r[17], r[18],
        Number(r[19]) || 0,
        Number(r[20]) || 0,
        r[21] || '',
        f[0] || '',
        f[1] || '',
        f[2] || '',
        r[25] || '',
      ]];
      formSheet.getRange(nextFormRow, 1, 1, 25).setValues(formRowVals);
      formSheet.getRange(nextFormRow, 1).setNumberFormat('dd/mm/yyyy hh:mm');
      formSheet.getRange(nextFormRow, 5).setNumberFormat('dd/mm/yyyy');
      formSheet.getRange(nextFormRow, 19, 1, 2).setNumberFormat('"Rp "#,##0');
      if (r[21]) formSheet.getRange(nextFormRow, 21).setNumberFormat('dd/mm/yyyy');

      const targetRow = nextFormRow + 3;
      if (mhsSheet) {
        mhsSheet.getRange(targetRow, 5).setValue(r[16] || 'Regular Class');
        mhsSheet.getRange(targetRow, 6).setValue(r[17] || 'Angkatan 2027');
        mhsSheet.getRange(targetRow, 7).setValue('Aktif');
      }

      const regPaid = Number(r[19]) || 0;
      const actPaid = Number(r[20]) || 0;
      const payDate = r[21] || '';
      if (paySheet) {
        paySheet.getRange(targetRow, 3).setValue(CONFIG.DEFAULT_FEES.REGISTRASI);
        paySheet.getRange(targetRow, 4).setValue(regPaid);
        if (regPaid > 0 && payDate) paySheet.getRange(targetRow, 5).setValue(payDate);
        paySheet.getRange(targetRow, 8).setValue(CONFIG.DEFAULT_FEES.KEGIATAN);
        paySheet.getRange(targetRow, 9).setValue(actPaid);
        if (actPaid > 0 && payDate) paySheet.getRange(targetRow, 10).setValue(payDate);
        if (f[0]) paySheet.getRange(targetRow, 14).setFormula(f[0]);
        if (f[1]) paySheet.getRange(targetRow, 15).setFormula(f[1]);
        if (f[2]) paySheet.getRange(targetRow, 16).setFormula(f[2]);
      }

      const mReg = String(f[0] || '').match(/HYPERLINK\("([^"]+)"/i);
      const mAct = String(f[1] || '').match(/HYPERLINK\("([^"]+)"/i);
      const mFld = String(f[2] || '').match(/HYPERLINK\("([^"]+)"/i);
      const folderUrl = mFld && mFld[1] ? mFld[1] : '';
      if (regPaid > 0 && mReg && mReg[1]) {
        appendHistoryRow_(ss, sep, regId, r[3], 'Uang Registrasi', 1, regPaid, payDate, mReg[1], folderUrl, r[25] || '');
      }
      if (actPaid > 0 && mAct && mAct[1]) {
        appendHistoryRow_(ss, sep, regId, r[3], 'Uang Kegiatan', 1, actPaid, payDate, mAct[1], folderUrl, r[25] || '');
      }

      antreanSheet.deleteRow(rowNum);
      approved++;
    }
  }

  SpreadsheetApp.flush();
  Logger.log('Antrean diproses: ' + approved + ' disetujui, ' + rejected + ' ditolak.');
}

function setupDaftarPilihan_(sheet) {
  sheet.setTabColor(CONFIG.COLORS.NAVY);
  if (sheet.getLastRow() === 0) {
    sheet.getRange('A1:E1').merge()
      .setValue('DAFTAR PILIHAN (bisa diedit)')
      .setBackground(CONFIG.COLORS.NAVY)
      .setFontColor(CONFIG.COLORS.WHITE)
      .setFontWeight('bold')
      .setFontSize(16)
      .setVerticalAlignment('middle');
    sheet.setRowHeight(1, 38);

    sheet.getRange('A2:E2').merge()
      .setValue('Ubah isi daftar di bawah; pilihan di dropdown sheet Data Mahasiswa & Dashboard akan ikut berubah. Maksimal 10 baris per daftar.')
      .setBackground(CONFIG.COLORS.NOTE_BG)
      .setFontStyle('italic')
      .setFontSize(9)
      .setFontColor('#333333')
      .setVerticalAlignment('middle');
    sheet.setRowHeight(2, 24);
    sheet.setRowHeight(3, 10);

    const headers = [
      { col: 1, title: 'Daftar Beasiswa (bisa diedit)', values: ['Tidak Ada', 'Beasiswa Prestasi', 'Beasiswa Yayasan', 'Beasiswa Lainnya'] },
      { col: 3, title: 'Daftar Angkatan (bisa diedit)', values: ['Angkatan 2026', 'Angkatan 2027', 'Angkatan 2028'] },
      { col: 5, title: 'Daftar Program (bisa diedit)', values: ['Tidak Ada', 'Sibling', 'Anak Guru', 'Anak Dosen'] },
    ];

    headers.forEach(function (item) {
      sheet.getRange(4, item.col)
        .setValue(item.title)
        .setBackground(CONFIG.COLORS.NAVY)
        .setFontColor(CONFIG.COLORS.WHITE)
        .setFontWeight('bold')
        .setHorizontalAlignment('center')
        .setVerticalAlignment('middle');

      const range = sheet.getRange(5, item.col, 10, 1);
      range.setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);
      range.setVerticalAlignment('middle');

      item.values.forEach(function (val, idx) {
        sheet.getRange(5 + idx, item.col).setValue(val);
      });
    });

    sheet.setRowHeight(4, 30);
    sheet.setColumnWidth(1, 230);
    sheet.setColumnWidth(2, 28);
    sheet.setColumnWidth(3, 220);
    sheet.setColumnWidth(4, 28);
    sheet.setColumnWidth(5, 220);
  }
}

function setupFormResponses_(sheet) {
  sheet.setTabColor(CONFIG.COLORS.PURPLE);
  const headers = [
    'Timestamp',
    'Registration ID',
    'Full Name ( as per ID )',
    'Place Of Birth',
    'Date Of Birth',
    "Mother's Maiden Name",
    'Religion',
    'Gender',
    'Marital Status',
    'Home Address',
    'Personal Phone Number',
    "Parents' Phone Number ( Father's / Mother's Only )",
    'Education ( Name Of The School )',
    'Intended Major',
    'Email Address',
    'Preferred Class',
    'Angkatan',
    'Payment Type',
    'Registration Fee Paid',
    'Activity Fee Paid',
    'Payment Date',
    'Proof of Payment (Registrasi)',
    'Proof of Payment (Kegiatan)',
    'Folder Bukti (Drive)',
    'Notes',
  ];

  ensureSheetSize_(sheet, 10, headers.length);

  // Migrasi otomatis bila sebelumnya memakai format 23 atau 24 kolom agar Notes tidak tertimpa
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const h23 = String(sheet.getRange(1, 23).getValue()).trim();
    const h24 = String(sheet.getRange(1, 24).getValue()).trim();
    if (h23 === 'Notes') {
      const oldNotes = sheet.getRange(2, 23, lastRow - 1, 1).getValues();
      sheet.getRange(2, 25, lastRow - 1, 1).setValues(oldNotes);
      sheet.getRange(2, 23, lastRow - 1, 2).clearContent();
    } else if (h24 === 'Notes') {
      const oldNotes = sheet.getRange(2, 24, lastRow - 1, 1).getValues();
      sheet.getRange(2, 25, lastRow - 1, 1).setValues(oldNotes);
      sheet.getRange(2, 24, lastRow - 1, 1).clearContent();
    }
  }

  sheet.getRange(1, 1, 1, headers.length).setValues([headers])
    .setBackground(CONFIG.COLORS.PURPLE)
    .setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold')
    .setFontSize(10)
    .setVerticalAlignment('middle')
    .setWrap(true);

  sheet.setRowHeight(1, 40);
  sheet.setFrozenRows(1);

  const widths = [145, 135, 200, 120, 110, 160, 100, 85, 105, 250, 145, 175, 220, 185, 210, 140, 125, 170, 140, 140, 115, 165, 165, 160, 220];
  widths.forEach(function (w, i) {
    sheet.setColumnWidth(i + 1, w);
  });

  if (sheet.getFilter()) sheet.getFilter().remove();
  sheet.getRange(1, 1, Math.max(2, sheet.getLastRow()), headers.length).createFilter();
}

function setupDataMahasiswa_(sheet, pilihanSheet, sep) {
  sheet.setTabColor(CONFIG.COLORS.ORANGE);
  const maxRows = CONFIG.MAX_DATA_ROWS;
  const startRow = 5;
  ensureSheetSize_(sheet, startRow + maxRows, 10);

  sheet.setFrozenRows(0);
  sheet.setFrozenColumns(0);
  sheet.getRange('A1:J4').breakApart();

  sheet.getRange('A1:J1')
    .setBackground(CONFIG.COLORS.NAVY)
    .setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold')
    .setFontSize(16)
    .setVerticalAlignment('middle');
  sheet.getRange('A1').setValue('DATA MAHASISWA BARU').setWrapStrategy(SpreadsheetApp.WrapStrategy.OVERFLOW);
  sheet.setRowHeight(1, 42);

  sheet.getRange('A2:J2')
    .setBackground(CONFIG.COLORS.NOTE_BG)
    .setFontStyle('italic')
    .setFontSize(9)
    .setFontColor('#333333')
    .setVerticalAlignment('middle');
  sheet.getRange('A2')
    .setValue('Nama, Jurusan, dan Asal Sekolah terisi otomatis dari form. Isi kolom Kelas sampai Program secara manual (pilih dari dropdown).')
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.OVERFLOW);
  sheet.setRowHeight(2, 22);

  sheet.getRange('A3:B3').merge().setValue('MAHASISWA')
    .setBackground(CONFIG.COLORS.GREY_DARK).setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.getRange('C3:D3').merge().setValue('DARI FORM PENDAFTARAN')
    .setBackground(CONFIG.COLORS.GREY_MID).setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.getRange('E3:J3').merge().setValue('DATA AKADEMIK (ISI MANUAL)')
    .setBackground(CONFIG.COLORS.ORANGE).setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(3, 24);

  const headers = ['No', 'Nama Mahasiswa', 'Jurusan', 'Asal Sekolah', 'Kelas', 'Angkatan', 'Status Mahasiswa', 'Jenis Beasiswa', 'Lama Beasiswa', 'Program'];
  sheet.getRange(4, 1, 1, headers.length).setValues([headers])
    .setBackground(CONFIG.COLORS.NAVY)
    .setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle');
  sheet.setRowHeight(4, 34);

  const formulas = [];
  for (let i = 0; i < maxRows; i++) {
    const r = startRow + i;
    const fRow = 2 + i;
    formulas.push([
      '=IF(B' + r + '=""' + sep + '""' + sep + 'ROW()-4)',
      "=IF('Form Responses'!C" + fRow + '=""' + sep + '""' + sep + "'Form Responses'!C" + fRow + ')',
      "=IF('Form Responses'!C" + fRow + '=""' + sep + '""' + sep + "'Form Responses'!N" + fRow + ')',
      "=IF('Form Responses'!C" + fRow + '=""' + sep + '""' + sep + "UPPER('Form Responses'!M" + fRow + '))',
    ]);
  }
  sheet.getRange(startRow, 1, maxRows, 4).setFormulas(formulas);

  const dataRange = sheet.getRange(startRow, 1, maxRows, 10);
  dataRange.setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);
  dataRange.setVerticalAlignment('middle');
  sheet.getRange(startRow, 1, maxRows, 1).setHorizontalAlignment('center');
  sheet.getRange(startRow, 5, maxRows, 6).setHorizontalAlignment('center');

  [46, 220, 190, 240, 145, 130, 130, 150, 115, 125].forEach(function (w, i) {
    sheet.setColumnWidth(i + 1, w);
  });

  sheet.getRange(startRow, 5, maxRows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Regular Class', 'International Class'], true).setAllowInvalid(true).build()
  );
  sheet.getRange(startRow, 6, maxRows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(pilihanSheet.getRange('C5:C14'), true).setAllowInvalid(true).build()
  );
  sheet.getRange(startRow, 7, maxRows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Aktif', 'Tidak Aktif'], true).setAllowInvalid(true).build()
  );
  sheet.getRange(startRow, 8, maxRows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(pilihanSheet.getRange('A5:A14'), true).setAllowInvalid(true).build()
  );
  sheet.getRange(startRow, 10, maxRows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(pilihanSheet.getRange('E5:E14'), true).setAllowInvalid(true).build()
  );

  const statusRange = sheet.getRange(startRow, 7, maxRows, 1);
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Aktif')
      .setBackground(CONFIG.COLORS.ACTIVE_BG).setFontColor(CONFIG.COLORS.ACTIVE_TEXT).setRanges([statusRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Tidak Aktif')
      .setBackground(CONFIG.COLORS.INACTIVE_BG).setFontColor(CONFIG.COLORS.INACTIVE_TEXT).setRanges([statusRange]).build(),
  ]);

  sheet.setFrozenRows(4);
  sheet.setFrozenColumns(2);
}

function setupPembayaranMahasiswa_(sheet, sep) {
  sheet.setTabColor(CONFIG.COLORS.GREEN_HEADER);
  const maxRows = CONFIG.MAX_DATA_ROWS;
  const startRow = 5;
  ensureSheetSize_(sheet, startRow + maxRows, 16);

  sheet.setFrozenRows(0);
  sheet.setFrozenColumns(0);
  sheet.getRange('A1:P4').breakApart();

  sheet.getRange('A1:P1')
    .setBackground(CONFIG.COLORS.NAVY)
    .setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold')
    .setFontSize(16)
    .setVerticalAlignment('middle');
  sheet.getRange('A1').setValue('PEMBAYARAN MAHASISWA BARU').setWrapStrategy(SpreadsheetApp.WrapStrategy.OVERFLOW);
  sheet.setRowHeight(1, 42);

  sheet.getRange('A2:P2')
    .setBackground(CONFIG.COLORS.NOTE_BG)
    .setFontStyle('italic')
    .setFontSize(9)
    .setFontColor('#333333')
    .setVerticalAlignment('middle');
  sheet.getRange('A2')
    .setValue('1 Mahasiswa = 1 Folder Google Drive berisi seluruh bukti cicilan. Cek kolom Folder Semua Bukti atau sheet Riwayat Pembayaran untuk melihat semua transaksi.')
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.OVERFLOW);
  sheet.setRowHeight(2, 22);

  sheet.getRange('A3:B3').merge().setValue('MAHASISWA')
    .setBackground(CONFIG.COLORS.GREY_DARK).setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.getRange('C3:G3').merge().setValue('UANG REGISTRASI')
    .setBackground(CONFIG.COLORS.BLUE).setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.getRange('H3:L3').merge().setValue('UANG KEGIATAN')
    .setBackground(CONFIG.COLORS.GREEN_HEADER).setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.getRange('M3').setValue('TOTAL')
    .setBackground(CONFIG.COLORS.GREY_DARK).setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.getRange('N3:P3').merge().setValue('BUKTI & FOLDER DRIVE')
    .setBackground(CONFIG.COLORS.PURPLE).setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setRowHeight(3, 24);

  const headers = [
    'No', 'Nama Mahasiswa',
    'Biaya Registrasi', 'Bayar Registrasi', 'Tanggal Bayar Registrasi', 'Sisa Registrasi', 'Status Registrasi',
    'Biaya Uang Kegiatan', 'Bayar Uang Kegiatan', 'Tanggal Bayar Uang Kegiatan', 'Sisa Uang Kegiatan', 'Status Uang Kegiatan',
    'Total Dibayar', 'Bukti Registrasi', 'Bukti Uang Kegiatan', 'Folder Semua Bukti',
  ];
  sheet.getRange(4, 1, 1, headers.length).setValues([headers])
    .setBackground(CONFIG.COLORS.NAVY)
    .setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrap(true);
  sheet.setRowHeight(4, 38);

  const abFormulas = [];
  const fgFormulas = [];
  const klmFormulas = [];
  for (let i = 0; i < maxRows; i++) {
    const r = startRow + i;
    const fRow = 2 + i;
    abFormulas.push([
      '=IF(B' + r + '=""' + sep + '""' + sep + 'ROW()-4)',
      "=IF('Form Responses'!C" + fRow + '=""' + sep + '""' + sep + "'Form Responses'!C" + fRow + ')',
    ]);
    fgFormulas.push([
      '=IF(B' + r + '=""' + sep + '""' + sep + 'MAX(0' + sep + 'N(C' + r + ')-N(D' + r + ')))',
      '=IF(B' + r + '=""' + sep + '""' + sep + 'IF(\'Data Mahasiswa Baru\'!G' + r + '="Tidak Aktif"' + sep + '"Tidak Aktif"' + sep + 'IF(AND(N(C' + r + ')>0' + sep + 'N(D' + r + ')>=N(C' + r + '))' + sep + '"Lunas"' + sep + '"Belum Lunas")))',
    ]);
    klmFormulas.push([
      '=IF(B' + r + '=""' + sep + '""' + sep + 'MAX(0' + sep + 'N(H' + r + ')-N(I' + r + ')))',
      '=IF(B' + r + '=""' + sep + '""' + sep + 'IF(\'Data Mahasiswa Baru\'!G' + r + '="Tidak Aktif"' + sep + '"Tidak Aktif"' + sep + 'IF(AND(N(H' + r + ')>0' + sep + 'N(I' + r + ')>=N(H' + r + '))' + sep + '"Lunas"' + sep + '"Belum Lunas")))',
      '=IF(B' + r + '=""' + sep + '""' + sep + 'N(D' + r + ')+N(I' + r + '))',
    ]);
  }

  sheet.getRange(startRow, 1, maxRows, 2).setFormulas(abFormulas);
  sheet.getRange(startRow, 6, maxRows, 2).setFormulas(fgFormulas);
  sheet.getRange(startRow, 11, maxRows, 3).setFormulas(klmFormulas);

  sheet.getRange(startRow, 3, maxRows, 2).setNumberFormat('"Rp "#,##0');
  sheet.getRange(startRow, 5, maxRows, 1).setNumberFormat('dd/mm/yyyy');
  sheet.getRange(startRow, 6, maxRows, 1).setNumberFormat('"Rp "#,##0');
  sheet.getRange(startRow, 8, maxRows, 2).setNumberFormat('"Rp "#,##0');
  sheet.getRange(startRow, 10, maxRows, 1).setNumberFormat('dd/mm/yyyy');
  sheet.getRange(startRow, 11, maxRows, 1).setNumberFormat('"Rp "#,##0');
  sheet.getRange(startRow, 13, maxRows, 1).setNumberFormat('"Rp "#,##0');

  const dataRange = sheet.getRange(startRow, 1, maxRows, 16);
  dataRange.setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);
  dataRange.setVerticalAlignment('middle');
  [1, 5, 7, 10, 12, 14, 15, 16].forEach(function (c) {
    sheet.getRange(startRow, c, maxRows, 1).setHorizontalAlignment('center');
  });

  [46, 210, 125, 125, 130, 120, 115, 135, 135, 135, 125, 125, 130, 140, 145, 160].forEach(function (w, i) {
    sheet.setColumnWidth(i + 1, w);
  });

  const statusRanges = [sheet.getRange(startRow, 7, maxRows, 1), sheet.getRange(startRow, 12, maxRows, 1)];
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Lunas')
      .setBackground(CONFIG.COLORS.ACTIVE_BG).setFontColor(CONFIG.COLORS.ACTIVE_TEXT).setRanges(statusRanges).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Belum Lunas')
      .setBackground(CONFIG.COLORS.UNPAID_BG).setFontColor(CONFIG.COLORS.UNPAID_TEXT).setRanges(statusRanges).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Tidak Aktif')
      .setBackground(CONFIG.COLORS.INACTIVE_BG).setFontColor(CONFIG.COLORS.INACTIVE_TEXT).setRanges(statusRanges).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=AND(N($D5)>0' + sep + 'ISBLANK($E5))')
      .setBackground(CONFIG.COLORS.WARN_BG).setFontColor(CONFIG.COLORS.WARN_TEXT)
      .setRanges([sheet.getRange(startRow, 5, maxRows, 1)]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=AND(N($I5)>0' + sep + 'ISBLANK($J5))')
      .setBackground(CONFIG.COLORS.WARN_BG).setFontColor(CONFIG.COLORS.WARN_TEXT)
      .setRanges([sheet.getRange(startRow, 10, maxRows, 1)]).build(),
  ]);

  sheet.setFrozenRows(4);
  sheet.setFrozenColumns(2);
}

/**
 * Sheet RIWAYAT PEMBAYARAN: menyimpan SEMUA transaksi/cicilan beserta link file
 * bukti transfer & link folder Drive mahasiswa. Tidak ada bukti yang pernah tertimpa!
 */
function setupRiwayatPembayaran_(sheet) {
  sheet.setTabColor('#2F5597');
  const headers = [
    'No',
    'Timestamp',
    'Registration ID',
    'Nama Mahasiswa',
    'Jenis Pembayaran',
    'Cicilan Ke-',
    'Nominal Dibayar',
    'Tanggal Bayar',
    'Bukti Transfer (File)',
    'Folder Mahasiswa (Drive)',
    'Catatan',
  ];

  ensureSheetSize_(sheet, 20, headers.length);

  sheet.getRange(1, 1, 1, headers.length).setValues([headers])
    .setBackground(CONFIG.COLORS.NAVY)
    .setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold')
    .setFontSize(10)
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrap(true);
  sheet.setRowHeight(1, 38);
  sheet.setFrozenRows(1);

  [48, 140, 135, 205, 175, 90, 135, 115, 150, 165, 220].forEach(function (w, i) {
    sheet.setColumnWidth(i + 1, w);
  });

  if (sheet.getFilter()) sheet.getFilter().remove();
  sheet.getRange(1, 1, Math.max(2, sheet.getLastRow()), headers.length).createFilter();
}

/**
 * Sheet PENGUMUMAN: kelola jadwal masuk kuliah, jadwal daftar ulang, dan info resmi
 * yang langsung tampil otomatis di Portal Mahasiswa (Cek Status & Pengumuman) di website!
 */
function setupPengumuman_(sheet, pilihanSheet) {
  sheet.setTabColor('#B45309');
  ensureSheetSize_(sheet, 60, 8);

  if (sheet.getLastRow() === 0) {
    sheet.getRange('A1:H1').merge()
      .setValue('PENGUMUMAN & JADWAL RESMI (Tampil di Portal Mahasiswa)')
      .setBackground(CONFIG.COLORS.NAVY)
      .setFontColor(CONFIG.COLORS.WHITE)
      .setFontWeight('bold')
      .setFontSize(15)
      .setVerticalAlignment('middle');
    sheet.setRowHeight(1, 40);

    sheet.getRange('A2:H2').merge()
      .setValue('Edit atau tambah baris di bawah ini. Semua baris dengan Tampilkan = "Ya" otomatis muncul di website saat mahasiswa login memakai Registration ID & Email.')
      .setBackground(CONFIG.COLORS.NOTE_BG)
      .setFontStyle('italic')
      .setFontSize(9)
      .setFontColor('#333333')
      .setVerticalAlignment('middle');
    sheet.setRowHeight(2, 24);

    const headers = ['Tampilkan', 'Kategori', 'Target Angkatan', 'Target Kelas', 'Judul Pengumuman', 'Tanggal / Jadwal', 'Isi Pesan / Detail', 'Diperbarui'];
    sheet.getRange(3, 1, 1, headers.length).setValues([headers])
      .setBackground('#B45309')
      .setFontColor(CONFIG.COLORS.WHITE)
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setVerticalAlignment('middle')
      .setWrap(true);
    sheet.setRowHeight(3, 34);

    // 2 contoh pengumuman awal agar admin langsung lihat formatnya
    const sampleRows = [
      ['Ya', 'Daftar Ulang', 'Semua', 'Semua', 'Jadwal Pendaftaran Ulang Mahasiswa Baru', 'Segera Diumumkan', 'Silakan melunasi Uang Registrasi & Uang Kegiatan sesuai ketentuan sebelum batas daftar ulang. Jika ada kendala, hubungi Tim IT (Sir Jose) melalui tombol WhatsApp.', new Date()],
      ['Ya', 'Masuk Kuliah', 'Semua', 'Semua', 'Informasi Awal Masuk Kuliah & Orientasi', 'Segera Diumumkan', 'Jadwal orientasi kampus dan hari pertama perkuliahan akan diperbarui di halaman ini. Pastikan selalu memantau Portal Mahasiswa dengan Registration ID & Email Anda.', new Date()],
    ];
    sheet.getRange(4, 1, sampleRows.length, 8).setValues(sampleRows);
    sheet.getRange(4, 8, sampleRows.length, 1).setNumberFormat('dd/mm/yyyy');
  }

  const maxRows = 50;
  const startRow = 4;
  const range = sheet.getRange(startRow, 1, maxRows, 8);
  range.setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);
  range.setVerticalAlignment('middle');
  range.setWrap(true);
  sheet.getRange(startRow, 1, maxRows, 4).setHorizontalAlignment('center');
  sheet.getRange(startRow, 8, maxRows, 1).setHorizontalAlignment('center').setNumberFormat('dd/mm/yyyy');

  [95, 130, 135, 145, 240, 210, 360, 110].forEach(function (w, i) {
    sheet.setColumnWidth(i + 1, w);
  });

  // Dropdown validasi
  sheet.getRange(startRow, 1, maxRows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Ya', 'Tidak'], true).setAllowInvalid(false).build()
  );
  sheet.getRange(startRow, 2, maxRows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Masuk Kuliah', 'Daftar Ulang', 'Pembayaran', 'Orientasi', 'Umum'], true).setAllowInvalid(true).build()
  );
  const angkatanOpts = ['Semua', 'Angkatan 2026', 'Angkatan 2027', 'Angkatan 2028'];
  if (pilihanSheet) {
    const dyn = pilihanSheet.getRange('C5:C14').getValues()
      .map(function (r) { return String(r[0] || '').trim(); }).filter(Boolean);
    dyn.forEach(function (a) {
      if (angkatanOpts.indexOf(a) === -1) angkatanOpts.push(a);
    });
  }
  sheet.getRange(startRow, 3, maxRows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(angkatanOpts, true).setAllowInvalid(true).build()
  );
  sheet.getRange(startRow, 4, maxRows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Semua', 'Regular Class', 'International Class'], true).setAllowInvalid(true).build()
  );

  // Highlight Ya = hijau, Tidak = abu
  const showRange = sheet.getRange(startRow, 1, maxRows, 1);
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Ya')
      .setBackground(CONFIG.COLORS.ACTIVE_BG).setFontColor(CONFIG.COLORS.ACTIVE_TEXT).setRanges([showRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Tidak')
      .setBackground(CONFIG.COLORS.INACTIVE_BG).setFontColor(CONFIG.COLORS.INACTIVE_TEXT).setRanges([showRange]).build(),
  ]);

  sheet.setFrozenRows(3);
}

/**
 * Ambil pengumuman aktif yang cocok dengan Angkatan & Kelas mahasiswa.
 */
function getAnnouncementsForStudent_(ss, angkatan, kelas) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.PENGUMUMAN);
  if (!sheet || sheet.getLastRow() < 4) return [];

  const numRows = sheet.getLastRow() - 3;
  const rows = sheet.getRange(4, 1, numRows, 8).getValues();
  const angQ = String(angkatan || '').trim().toLowerCase();
  const clsQ = String(kelas || '').trim().toLowerCase();
  const out = [];

  for (let i = 0; i < rows.length; i++) {
    const show = String(rows[i][0] || '').trim().toLowerCase();
    const title = String(rows[i][4] || '').trim();
    if (show !== 'ya' || !title) continue;

    const targetAng = String(rows[i][2] || 'Semua').trim().toLowerCase();
    const targetCls = String(rows[i][3] || 'Semua').trim().toLowerCase();
    const isPublicReq = (angQ === 'semua' && clsQ === 'semua');
    const angOk = isPublicReq ? (!targetAng || targetAng === 'semua') : (!targetAng || targetAng === 'semua' || targetAng === angQ);
    const clsOk = isPublicReq ? (!targetCls || targetCls === 'semua') : (!targetCls || targetCls === 'semua' || targetCls === clsQ);
    if (!angOk || !clsOk) continue;

    const schedRaw = rows[i][5];
    const schedStr = (schedRaw instanceof Date)
      ? Utilities.formatDate(schedRaw, 'GMT+7', 'dd/MM/yyyy')
      : String(schedRaw || '').trim();

    const updRaw = rows[i][7];
    const updStr = (updRaw instanceof Date)
      ? Utilities.formatDate(updRaw, 'GMT+7', 'dd/MM/yyyy')
      : String(updRaw || '').trim();

    out.push({
      category: String(rows[i][1] || 'Umum').trim(),
      targetAngkatan: String(rows[i][2] || 'Semua').trim(),
      targetClass: String(rows[i][3] || 'Semua').trim(),
      title: title,
      schedule: schedStr,
      message: String(rows[i][6] || '').trim(),
      updatedAt: updStr,
    });
  }
  return out;
}

/**
 * Sheet DASHBOARD otomatis (KPI, Ringkasan Jurusan, Kelas, Angkatan, Pembayaran,
 * Bukti Cicilan, Beasiswa, Program + 3 Grafik Native).
 */
function setupDashboard_(sheet, sep) {
  sheet.setTabColor(CONFIG.COLORS.CRIMSON);
  const endRow = 4 + CONFIG.MAX_DATA_ROWS;
  ensureSheetSize_(sheet, 48, 12);

  sheet.clear();
  sheet.getCharts().forEach(function (c) { sheet.removeChart(c); });
  sheet.setHiddenGridlines(true);

  [22, 220, 95, 95, 24, 210, 95, 95, 24, 155, 110, 22].forEach(function (w, i) {
    sheet.setColumnWidth(i + 1, w);
  });

  sheet.getRange('B2:K2').merge()
    .setValue('DASHBOARD PMB — ITBC CAMPUS')
    .setBackground(CONFIG.COLORS.NAVY).setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold').setFontSize(18).setVerticalAlignment('middle');
  sheet.setRowHeight(1, 14);
  sheet.setRowHeight(2, 46);

  sheet.getRange('B3:K3').merge()
    .setValue('Institut Teknologi dan Bisnis Carnegie  •  Seluruh angka & grafik terhitung otomatis dari data pendaftaran & riwayat pembayaran.')
    .setBackground('#F1F4F8').setFontColor('#334155').setFontStyle('italic').setFontSize(9).setVerticalAlignment('middle');
  sheet.setRowHeight(3, 24);
  sheet.setRowHeight(4, 14);

  const kpis = [
    { range: 'B5:C5', valRange: 'B6:C6', label: 'TOTAL PENDAFTAR', bg: CONFIG.COLORS.NAVY, formula: "=COUNT('Data Mahasiswa Baru'!A5:A" + endRow + ')', fmt: '#,##0' },
    { range: 'D5:D5', valRange: 'D6:D6', label: 'AKTIF', bg: CONFIG.COLORS.GREEN_HEADER, formula: '=COUNTIF(\'Data Mahasiswa Baru\'!G5:G' + endRow + sep + '"Aktif")', fmt: '#,##0' },
    { range: 'F5:F5', valRange: 'F6:F6', label: 'TIDAK AKTIF', bg: CONFIG.COLORS.GREY_DARK, formula: '=COUNTIF(\'Data Mahasiswa Baru\'!G5:G' + endRow + sep + '"Tidak Aktif")', fmt: '#,##0' },
    { range: 'G5:H5', valRange: 'G6:H6', label: 'TOTAL UANG MASUK', bg: CONFIG.COLORS.BLUE, formula: "=SUM('Pembayaran Mahasiswa Baru'!M5:M" + endRow + ')', fmt: '"Rp "#,##0' },
    { range: 'J5:K5', valRange: 'J6:K6', label: 'TOTAL SISA TAGIHAN', bg: CONFIG.COLORS.CRIMSON, formula: "=SUM('Pembayaran Mahasiswa Baru'!F5:F" + endRow + ")+SUM('Pembayaran Mahasiswa Baru'!K5:K" + endRow + ')', fmt: '"Rp "#,##0' },
  ];

  sheet.setRowHeight(5, 24);
  sheet.setRowHeight(6, 46);
  kpis.forEach(function (k) {
    const lbl = sheet.getRange(k.range);
    if (k.range.split(':')[0] !== k.range.split(':')[1]) lbl.merge();
    lbl.setValue(k.label).setBackground(k.bg).setFontColor(CONFIG.COLORS.WHITE)
      .setFontWeight('bold').setFontSize(8).setHorizontalAlignment('center').setVerticalAlignment('middle');

    const val = sheet.getRange(k.valRange);
    if (k.valRange.split(':')[0] !== k.valRange.split(':')[1]) val.merge();
    val.setFormula(k.formula).setNumberFormat(k.fmt).setBackground(CONFIG.COLORS.WHITE)
      .setFontColor(CONFIG.COLORS.NAVY).setFontWeight('bold').setFontSize(17)
      .setHorizontalAlignment('center').setVerticalAlignment('middle')
      .setBorder(false, true, true, true, false, false, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);
  });

  sheet.setRowHeight(7, 16);

  // Jurusan
  styleSectionTitle_(sheet, 'B8:D8', 'MAHASISWA PER JURUSAN', CONFIG.COLORS.NAVY);
  sheet.getRange('B9:D9').setValues([['Program Studi / Jurusan', 'Jumlah', 'Persentase']])
    .setBackground('#E6ECF5').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center');
  ['Information Systems ( IS )', 'Information Technology ( IT )', 'Entrepreneurship'].forEach(function (m, i) {
    const r = 10 + i;
    sheet.getRange(r, 2).setValue(m);
    sheet.getRange(r, 3).setFormula('=COUNTIF(\'Data Mahasiswa Baru\'!$C$5:$C$' + endRow + sep + 'B' + r + ')').setHorizontalAlignment('center');
    sheet.getRange(r, 4).setFormula('=IF($B$6=0' + sep + '0' + sep + 'C' + r + '/$B$6)').setNumberFormat('0.0%').setHorizontalAlignment('center');
  });
  sheet.getRange('B13:D13').setValues([['Total', '', '']]).setBackground(CONFIG.COLORS.NAVY_SOFT).setFontWeight('bold');
  sheet.getRange('C13').setFormula('=SUM(C10:C12)').setHorizontalAlignment('center');
  sheet.getRange('D13').setFormula('=SUM(D10:D12)').setNumberFormat('0.0%').setHorizontalAlignment('center');
  sheet.getRange('B9:D13').setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);

  // Kelas
  styleSectionTitle_(sheet, 'F8:H8', 'MAHASISWA PER KELAS', CONFIG.COLORS.ORANGE);
  sheet.getRange('F9:H9').setValues([['Jenis Kelas', 'Jumlah', 'Persentase']])
    .setBackground('#FDF0E6').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center');
  ['Regular Class', 'International Class'].forEach(function (cls, i) {
    const r = 10 + i;
    sheet.getRange(r, 6).setValue(cls);
    sheet.getRange(r, 7).setFormula('=COUNTIF(\'Data Mahasiswa Baru\'!$E$5:$E$' + endRow + sep + 'F' + r + ')').setHorizontalAlignment('center');
    sheet.getRange(r, 8).setFormula('=IF($B$6=0' + sep + '0' + sep + 'G' + r + '/$B$6)').setNumberFormat('0.0%').setHorizontalAlignment('center');
  });
  sheet.getRange('F12').setValue('Belum Dipilih');
  sheet.getRange('G12').setFormula('=MAX(0' + sep + '$B$6-SUM(G10:G11))').setHorizontalAlignment('center');
  sheet.getRange('H12').setFormula('=IF($B$6=0' + sep + '0' + sep + 'G12/$B$6)').setNumberFormat('0.0%').setHorizontalAlignment('center');
  sheet.getRange('F13:H13').setValues([['Total', '', '']]).setBackground(CONFIG.COLORS.NAVY_SOFT).setFontWeight('bold');
  sheet.getRange('G13').setFormula('=SUM(G10:G12)').setHorizontalAlignment('center');
  sheet.getRange('H13').setFormula('=SUM(H10:H12)').setNumberFormat('0.0%').setHorizontalAlignment('center');
  sheet.getRange('F9:H13').setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);

  // Ringkasan Bukti & Transaksi Cicilan
  styleSectionTitle_(sheet, 'J8:K8', 'TRANSAKSI & BUKTI BAYAR', CONFIG.COLORS.PURPLE);
  sheet.getRange('J9:K9').setValues([['Keterangan', 'Total']])
    .setBackground('#F3EEF8').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center');
  sheet.getRange('J10').setValue('Total Transaksi Cicilan');
  sheet.getRange('K10').setFormula("=COUNT('Riwayat Pembayaran'!A2:A1000)").setHorizontalAlignment('center');
  sheet.getRange('J11').setValue('Folder Drive Mahasiswa');
  sheet.getRange('K11').setFormula('=COUNTIF(\'Pembayaran Mahasiswa Baru\'!$P$5:$P$' + endRow + sep + '"?*")').setHorizontalAlignment('center');
  sheet.getRange('J12').setValue('Registrasi Lunas');
  sheet.getRange('K12').setFormula('=COUNTIF(\'Pembayaran Mahasiswa Baru\'!$G$5:$G$' + endRow + sep + '"Lunas")').setHorizontalAlignment('center');
  sheet.getRange('J13').setValue('Kegiatan Lunas');
  sheet.getRange('K13').setFormula('=COUNTIF(\'Pembayaran Mahasiswa Baru\'!$L$5:$L$' + endRow + sep + '"Lunas")').setHorizontalAlignment('center');
  sheet.getRange('J9:K13').setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);

  sheet.setRowHeight(14, 16);

  // Status Pembayaran
  styleSectionTitle_(sheet, 'B15:D15', 'STATUS PEMBAYARAN', CONFIG.COLORS.GREEN_HEADER);
  sheet.getRange('B16:D16').setValues([['Status', 'Registrasi', 'Kegiatan']])
    .setBackground('#EDF4E8').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center');
  ['Lunas', 'Belum Lunas', 'Tidak Aktif'].forEach(function (st, i) {
    const r = 17 + i;
    sheet.getRange(r, 2).setValue(st);
    sheet.getRange(r, 3).setFormula('=COUNTIF(\'Pembayaran Mahasiswa Baru\'!$G$5:$G$' + endRow + sep + 'B' + r + ')').setHorizontalAlignment('center');
    sheet.getRange(r, 4).setFormula('=COUNTIF(\'Pembayaran Mahasiswa Baru\'!$L$5:$L$' + endRow + sep + 'B' + r + ')').setHorizontalAlignment('center');
  });
  sheet.getRange('B17:D17').setBackground('#EAF7EE');
  sheet.getRange('B18:D18').setBackground('#FDEEEE');
  sheet.getRange('B19:D19').setBackground('#F1F1F1');
  sheet.getRange('B16:D19').setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);

  // Angkatan
  styleSectionTitle_(sheet, 'F15:H15', 'MAHASISWA PER ANGKATAN', CONFIG.COLORS.BLUE);
  sheet.getRange('F16:H16').setValues([['Angkatan', 'Jumlah', 'Persentase']])
    .setBackground('#E8EFF9').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center');
  for (let i = 0; i < 5; i++) {
    const r = 17 + i;
    const pRow = 5 + i;
    sheet.getRange(r, 6).setFormula("=IF('Daftar Pilihan'!C" + pRow + '=""' + sep + '""' + sep + "'Daftar Pilihan'!C" + pRow + ')');
    sheet.getRange(r, 7).setFormula('=IF(F' + r + '=""' + sep + '""' + sep + 'COUNTIF(\'Data Mahasiswa Baru\'!$F$5:$F$' + endRow + sep + 'F' + r + '))').setHorizontalAlignment('center');
    sheet.getRange(r, 8).setFormula('=IF(OR(F' + r + '=""' + sep + '$B$6=0)' + sep + '""' + sep + 'G' + r + '/$B$6)').setNumberFormat('0.0%').setHorizontalAlignment('center');
  }
  sheet.getRange('F16:H21').setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);

  // Keuangan
  styleSectionTitle_(sheet, 'J15:K15', 'RINGKASAN KEUANGAN', CONFIG.COLORS.NAVY);
  sheet.getRange('J16:K16').setValues([['Keterangan', 'Nominal']])
    .setBackground('#E6ECF5').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center');
  [
    ['Registrasi Masuk', "=SUM('Pembayaran Mahasiswa Baru'!D5:D" + endRow + ')'],
    ['Sisa Registrasi', "=SUM('Pembayaran Mahasiswa Baru'!F5:F" + endRow + ')'],
    ['Kegiatan Masuk', "=SUM('Pembayaran Mahasiswa Baru'!I5:I" + endRow + ')'],
    ['Sisa Kegiatan', "=SUM('Pembayaran Mahasiswa Baru'!K5:K" + endRow + ')'],
    ['Total Terbayar', "=SUM('Pembayaran Mahasiswa Baru'!M5:M" + endRow + ')'],
  ].forEach(function (item, i) {
    const r = 17 + i;
    sheet.getRange(r, 10).setValue(item[0]);
    sheet.getRange(r, 11).setFormula(item[1]).setNumberFormat('"Rp "#,##0').setHorizontalAlignment('right');
  });
  sheet.getRange('J21:K21').setBackground(CONFIG.COLORS.NAVY_SOFT).setFontWeight('bold');
  sheet.getRange('J16:K21').setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);

  sheet.setRowHeight(22, 16);

  // Beasiswa
  styleSectionTitle_(sheet, 'B23:D23', 'REKAP BEASISWA', CONFIG.COLORS.NAVY);
  sheet.getRange('B24:D24').setValues([['Jenis Beasiswa', 'Jumlah', 'Persentase']])
    .setBackground('#E6ECF5').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center');
  for (let i = 0; i < 4; i++) {
    const r = 25 + i;
    const pRow = 5 + i;
    sheet.getRange(r, 2).setFormula("=IF('Daftar Pilihan'!A" + pRow + '=""' + sep + '""' + sep + "'Daftar Pilihan'!A" + pRow + ')');
    sheet.getRange(r, 3).setFormula('=IF(B' + r + '=""' + sep + '""' + sep + 'COUNTIF(\'Data Mahasiswa Baru\'!$H$5:$H$' + endRow + sep + 'B' + r + '))').setHorizontalAlignment('center');
    sheet.getRange(r, 4).setFormula('=IF(OR(B' + r + '=""' + sep + '$B$6=0)' + sep + '""' + sep + 'C' + r + '/$B$6)').setNumberFormat('0.0%').setHorizontalAlignment('center');
  }
  sheet.getRange('B24:D28').setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);

  // Program
  styleSectionTitle_(sheet, 'F23:H23', 'REKAP PROGRAM KHUSUS', CONFIG.COLORS.ORANGE);
  sheet.getRange('F24:H24').setValues([['Program', 'Jumlah', 'Persentase']])
    .setBackground('#FDF0E6').setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center');
  for (let i = 0; i < 4; i++) {
    const r = 25 + i;
    const pRow = 5 + i;
    sheet.getRange(r, 6).setFormula("=IF('Daftar Pilihan'!E" + pRow + '=""' + sep + '""' + sep + "'Daftar Pilihan'!E" + pRow + ')');
    sheet.getRange(r, 7).setFormula('=IF(F' + r + '=""' + sep + '""' + sep + 'COUNTIF(\'Data Mahasiswa Baru\'!$J$5:$J$' + endRow + sep + 'F' + r + '))').setHorizontalAlignment('center');
    sheet.getRange(r, 8).setFormula('=IF(OR(F' + r + '=""' + sep + '$B$6=0)' + sep + '""' + sep + 'G' + r + '/$B$6)').setNumberFormat('0.0%').setHorizontalAlignment('center');
  }
  sheet.getRange('F24:H28').setBorder(true, true, true, true, true, true, CONFIG.COLORS.BORDER, SpreadsheetApp.BorderStyle.SOLID);

  // 3 Charts
  sheet.insertChart(
    sheet.newChart().setChartType(Charts.ChartType.COLUMN).addRange(sheet.getRange('B9:C12'))
      .setOption('title', 'Jumlah Mahasiswa per Jurusan').setOption('legend', { position: 'none' })
      .setOption('colors', [CONFIG.COLORS.NAVY]).setOption('vAxis', { minValue: 0, format: '0' })
      .setPosition(30, 2, 0, 0).setOption('width', 430).setOption('height', 270).build()
  );
  sheet.insertChart(
    sheet.newChart().setChartType(Charts.ChartType.PIE).addRange(sheet.getRange('B16:C19'))
      .setOption('title', 'Status Pembayaran Registrasi').setOption('pieHole', 0.45)
      .setOption('colors', ['#2E7D32', '#D91920', '#9E9E9E'])
      .setPosition(30, 6, 0, 0).setOption('width', 410).setOption('height', 270).build()
  );
  sheet.insertChart(
    sheet.newChart().setChartType(Charts.ChartType.BAR).addRange(sheet.getRange('F16:G21'))
      .setOption('title', 'Mahasiswa per Angkatan').setOption('legend', { position: 'none' })
      .setOption('colors', [CONFIG.COLORS.CRIMSON]).setOption('hAxis', { minValue: 0, format: '0' })
      .setPosition(30, 10, 0, 0).setOption('width', 280).setOption('height', 270).build()
  );
}

function styleSectionTitle_(sheet, rangeA1, title, bg) {
  sheet.getRange(rangeA1).merge()
    .setValue(title).setBackground(bg).setFontColor(CONFIG.COLORS.WHITE)
    .setFontWeight('bold').setFontSize(9).setHorizontalAlignment('center').setVerticalAlignment('middle');
}

/**
 * Endpoint GET: ping, options, lookup (beserta seluruh riwayat cicilan & folder Drive)
 */
function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) ? e.parameter.action : 'ping';
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  if (action === 'options') {
    const pilihan = ss.getSheetByName(CONFIG.SHEETS.PILIHAN);
    const readList = function (rangeA1) {
      if (!pilihan) return [];
      return pilihan.getRange(rangeA1).getValues()
        .map(function (r) { return String(r[0] || '').trim(); })
        .filter(Boolean);
    };
    return jsonResponse_({
      ok: true,
      beasiswa: readList('A5:A14'),
      angkatan: readList('C5:C14'),
      program: readList('E5:E14'),
    });
  }

  if (action === 'announcements') {
    return jsonResponse_({
      ok: true,
      announcements: getAnnouncementsForStudent_(ss, 'Semua', 'Semua'),
    });
  }

  if (action === 'lookup') {
    const regId = (e && e.parameter && (e.parameter.id || e.parameter.q)) ? String(e.parameter.id || e.parameter.q).trim() : '';
    const email = (e && e.parameter && e.parameter.email) ? String(e.parameter.email).trim() : '';
    return jsonResponse_(lookupStudentStatus_(ss, regId, email));
  }

  return jsonResponse_({
    ok: true,
    service: 'ITBC Campus PMB Registration API',
    version: '2.5',
    registrationOpen: CONFIG.REGISTRATION_OPEN !== false,
    timestamp: new Date().toISOString(),
  });
}

function lookupStudentStatus_(ss, regIdInput, emailInput) {
  const idQ = String(regIdInput || '').trim().toLowerCase();
  const emailQ = String(emailInput || '').trim().toLowerCase();
  if (!idQ || !emailQ) {
    return { ok: false, error: 'Masukkan Registration ID DAN Email terdaftar untuk memeriksa status tagihan.' };
  }

  // Anti brute-force tebak ID/Email
  const cache = CacheService.getScriptCache();
  const failKey = 'lookup_fail_' + idQ.replace(/[^a-z0-9]/g, '').slice(0, 32);
  const failCount = Number(cache.get(failKey) || 0);
  if (failCount >= CONFIG.SECURITY.MAX_FAILED_LOOKUPS) {
    return { ok: false, error: 'Terlalu banyak percobaan gagal untuk ID ini. Silakan coba lagi dalam 5 menit.' };
  }

  const formSheet = ss.getSheetByName(CONFIG.SHEETS.FORM);
  const mhsSheet = ss.getSheetByName(CONFIG.SHEETS.MAHASISWA);
  const paySheet = ss.getSheetByName(CONFIG.SHEETS.PEMBAYARAN);

  if (!formSheet || !paySheet || formSheet.getLastRow() < 2) {
    return { ok: false, error: 'Belum ada data pendaftar di spreadsheet.' };
  }

  const lastRow = formSheet.getLastRow();
  const ids = formSheet.getRange(2, 2, lastRow - 1, 1).getValues();
  const names = formSheet.getRange(2, 3, lastRow - 1, 1).getValues();
  const majors = formSheet.getRange(2, 14, lastRow - 1, 1).getValues();
  const emails = formSheet.getRange(2, 15, lastRow - 1, 1).getValues();
  const classes = formSheet.getRange(2, 16, lastRow - 1, 1).getValues();
  const angkatans = formSheet.getRange(2, 17, lastRow - 1, 1).getValues();

  let matchedIdx = -1;
  for (let i = ids.length - 1; i >= 0; i--) {
    const idVal = String(ids[i][0] || '').trim().toLowerCase();
    const emailVal = String(emails[i][0] || '').trim().toLowerCase();
    if (idVal === idQ && emailVal === emailQ) {
      matchedIdx = i;
      break;
    }
  }

  if (matchedIdx === -1) {
    cache.put(failKey, String(failCount + 1), 300);
    return { ok: false, error: 'Data tidak ditemukan atau kombinasi Registration ID dan Email tidak sesuai.' };
  }
  cache.remove(failKey);

  const regId = String(ids[matchedIdx][0]);
  const targetRow = 5 + matchedIdx;
  const regFee = Number(paySheet.getRange(targetRow, 3).getValue()) || CONFIG.DEFAULT_FEES.REGISTRASI;
  const regPaid = Number(paySheet.getRange(targetRow, 4).getValue()) || 0;
  const actFee = Number(paySheet.getRange(targetRow, 8).getValue()) || CONFIG.DEFAULT_FEES.KEGIATAN;
  const actPaid = Number(paySheet.getRange(targetRow, 9).getValue()) || 0;
  const statusMhs = mhsSheet ? String(mhsSheet.getRange(targetRow, 7).getValue() || 'Aktif') : 'Aktif';

  const hasRegProof = Boolean(extractHyperlinkUrl_(paySheet.getRange(targetRow, 14)));
  const hasActProof = Boolean(extractHyperlinkUrl_(paySheet.getRange(targetRow, 15)));

  // Riwayat cicilan TANPA mengirim URL Google Drive ke publik
  const history = getStudentHistory_(ss, regId).map(function (h) {
    return {
      type: h.type,
      installment: h.installment,
      amount: h.amount,
      date: h.date,
      hasProof: Boolean(h.proofUrl),
      notes: h.notes,
    };
  });

  // Pengumuman & jadwal resmi yang relevan untuk Angkatan & Kelas mahasiswa
  const studentClass = mhsSheet ? String(mhsSheet.getRange(targetRow, 5).getValue() || classes[matchedIdx][0] || '') : String(classes[matchedIdx][0] || '');
  const studentAngkatan = mhsSheet ? String(mhsSheet.getRange(targetRow, 6).getValue() || angkatans[matchedIdx][0] || '') : String(angkatans[matchedIdx][0] || '');
  const announcements = getAnnouncementsForStudent_(ss, studentAngkatan, studentClass);

  return {
    ok: true,
    found: true,
    registrationId: regId,
    fullName: String(names[matchedIdx][0]),
    intendedMajor: String(majors[matchedIdx][0]),
    preferredClass: studentClass,
    angkatan: studentAngkatan,
    statusMahasiswa: statusMhs,
    regFee: regFee,
    regPaid: regPaid,
    regRemaining: Math.max(0, regFee - regPaid),
    regFull: regFee > 0 && regPaid >= regFee,
    actFee: actFee,
    actPaid: actPaid,
    actRemaining: Math.max(0, actFee - actPaid),
    actFull: actFee > 0 && actPaid >= actFee,
    hasRegProof: hasRegProof,
    hasActProof: hasActProof,
    history: history,
    announcements: announcements,
  };
}

function getStudentHistory_(ss, regId) {
  const histSheet = ss.getSheetByName(CONFIG.SHEETS.RIWAYAT);
  if (!histSheet || histSheet.getLastRow() < 2) return [];

  const numRows = histSheet.getLastRow() - 1;
  const values = histSheet.getRange(2, 1, numRows, 11).getValues();
  const formulas = histSheet.getRange(2, 9, numRows, 2).getFormulas();
  const target = String(regId).trim().toLowerCase();
  const list = [];

  for (let i = 0; i < values.length; i++) {
    if (String(values[i][2] || '').trim().toLowerCase() === target) {
      const mFile = String(formulas[i][0] || '').match(/HYPERLINK\("([^"]+)"/i);
      const dateVal = values[i][7];
      const dateStr = (dateVal instanceof Date)
        ? Utilities.formatDate(dateVal, 'GMT+7', 'dd/MM/yyyy')
        : String(dateVal || '');
      list.push({
        type: String(values[i][4] || ''),
        installment: Number(values[i][5]) || 1,
        amount: Number(values[i][6]) || 0,
        date: dateStr,
        proofUrl: mFile && mFile[1] ? mFile[1] : '',
        notes: String(values[i][10] || ''),
      });
    }
  }
  return list;
}

function extractHyperlinkUrl_(cell) {
  const formula = String(cell.getFormula() || '');
  const m = formula.match(/HYPERLINK\("([^"]+)"/i);
  if (m && m[1]) return m[1];
  const val = String(cell.getValue() || '');
  return /^https?:\/\//i.test(val) ? val : '';
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const payload = JSON.parse(e.postData.contents || '{}');
    if (payload.action === 'upload_payment') {
      return handlePaymentUpload_(payload);
    }
    return handleRegistration_(payload);
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  } finally {
    lock.releaseLock();
  }
}

function handleRegistration_(data) {
  // 1. Saklar buka/tutup pendaftaran darurat
  if (CONFIG.REGISTRATION_OPEN === false) {
    return jsonResponse_({ ok: false, error: 'Mohon maaf, pendaftaran online sedang ditutup sementara. Silakan hubungi panitia PMB ITBC.' });
  }

  // 2. Honeypot trap (bot selalu mengisi kolom tersembunyi "website")
  if (String(data.website || '').trim() !== '') {
    return jsonResponse_({ ok: false, error: 'Permintaan tidak valid.' });
  }

  // 3. Cek kecepatan pengisian form (anti bot instan)
  if (data.formOpenedAt) {
    const elapsed = Date.now() - Number(data.formOpenedAt);
    if (elapsed >= 0 && elapsed < CONFIG.SECURITY.MIN_FILL_MS) {
      return jsonResponse_({ ok: false, error: 'Pengisian terlalu cepat. Mohon periksa kembali data Anda lalu kirim ulang.' });
    }
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let formSheet = ss.getSheetByName(CONFIG.SHEETS.FORM);
  if (!formSheet) {
    setupSpreadsheet();
    formSheet = ss.getSheetByName(CONFIG.SHEETS.FORM);
  }
  const mhsSheet = ss.getSheetByName(CONFIG.SHEETS.MAHASISWA);
  const paySheet = ss.getSheetByName(CONFIG.SHEETS.PEMBAYARAN);

  const required = ['fullName', 'placeOfBirth', 'dateOfBirth', 'motherName', 'religion', 'gender', 'maritalStatus', 'homeAddress', 'personalPhone', 'parentsPhone', 'schoolName', 'intendedMajor', 'email'];
  for (let i = 0; i < required.length; i++) {
    if (!String(data[required[i]] || '').trim()) {
      return jsonResponse_({ ok: false, error: 'Field wajib belum lengkap: ' + required[i] });
    }
  }

  // 4. Validasi ketat isi data & panjang karakter
  const cleanName = String(data.fullName).trim();
  const cleanEmail = String(data.email).trim().toLowerCase();
  const cleanPhone = String(data.personalPhone).trim();
  const cleanParentsPhone = String(data.parentsPhone).trim();

  if (cleanName.length < 2 || cleanName.length > 100) {
    return jsonResponse_({ ok: false, error: 'Nama lengkap harus antara 2–100 karakter.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 120) {
    return jsonResponse_({ ok: false, error: 'Format alamat email tidak valid.' });
  }
  if (!isValidPhone_(cleanPhone)) {
    return jsonResponse_({ ok: false, error: 'Nomor HP pribadi tidak valid. Pastikan berisi 9–15 digit angka yang benar.' });
  }
  if (!isValidPhone_(cleanParentsPhone)) {
    return jsonResponse_({ ok: false, error: 'Nomor HP orang tua tidak valid. Pastikan berisi 9–15 digit angka yang benar.' });
  }
  if (String(data.homeAddress).length > 400 || String(data.notes || '').length > 300) {
    return jsonResponse_({ ok: false, error: 'Alamat atau catatan terlalu panjang.' });
  }
  const dobCheck = parseDate_(data.dateOfBirth);
  if (!(dobCheck instanceof Date) || isNaN(dobCheck.getTime())) {
    return jsonResponse_({ ok: false, error: 'Tanggal lahir tidak valid.' });
  }
  const ageYears = (Date.now() - dobCheck.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
  if (ageYears < 13 || ageYears > 85) {
    return jsonResponse_({ ok: false, error: 'Tanggal lahir tidak valid untuk pendaftaran mahasiswa baru.' });
  }

  // 5. Rate limit global & cooldown per email/HP (CacheService)
  const cache = CacheService.getScriptCache();
  const burstKey = 'reg_burst_5m';
  const burstCount = Number(cache.get(burstKey) || 0);
  if (burstCount >= CONFIG.SECURITY.MAX_REG_PER_5_MIN) {
    return jsonResponse_({ ok: false, error: 'Sistem sedang menerima banyak pendaftaran sekaligus. Mohon tunggu 5 menit lalu coba lagi.' });
  }

  const normPhone = normalizePhoneKey_(cleanPhone);
  const emailCoolKey = 'reg_em_' + cleanEmail.replace(/[^a-z0-9]/g, '').slice(0, 40);
  const phoneCoolKey = 'reg_ph_' + normPhone;
  if (cache.get(emailCoolKey) || cache.get(phoneCoolKey)) {
    return jsonResponse_({ ok: false, error: 'Email atau nomor HP ini baru saja mendaftar. Mohon gunakan menu Upload Bukti Bayar bila ingin melengkapi pembayaran.' });
  }

  // 6. Cek duplikat di sheet Form Responses (Email atau No. HP sudah terdaftar)
  const lastRow = formSheet.getLastRow();
  if (lastRow >= 2) {
    const existingPhones = formSheet.getRange(2, 11, lastRow - 1, 1).getValues();
    const existingEmails = formSheet.getRange(2, 15, lastRow - 1, 1).getValues();
    for (let i = 0; i < existingEmails.length; i++) {
      const exEmail = String(existingEmails[i][0] || '').trim().toLowerCase();
      const exPhone = normalizePhoneKey_(String(existingPhones[i][0] || ''));
      if (exEmail && exEmail === cleanEmail) {
        return jsonResponse_({ ok: false, error: 'Email ' + cleanEmail + ' sudah terdaftar sebelumnya. Jika ingin membayar atau melengkapi bukti transfer, silakan gunakan tab Upload Bukti Bayar.' });
      }
      if (normPhone.length >= 8 && exPhone && exPhone === normPhone) {
        return jsonResponse_({ ok: false, error: 'Nomor HP ini sudah terdaftar sebelumnya. Jika ingin melengkapi pembayaran, silakan gunakan tab Upload Bukti Bayar.' });
      }
    }
  }

  // Catat rate limit hanya setelah semua data & file valid tersimpan (supaya user asli tidak terkunci jika salah file)

  let antreanSheet = ss.getSheetByName(CONFIG.SHEETS.ANTREAN);
  if (!antreanSheet) {
    antreanSheet = getOrCreateSheet_(ss, CONFIG.SHEETS.ANTREAN);
    setupAntreanVerifikasi_(antreanSheet);
  }
  const now = new Date();
  const nextAntreanRow = Math.max(2, antreanSheet.getLastRow() + 1);
  const regId = 'REQ-' + now.getFullYear() + '-' + randomCode_(4);
  const sep = getFormulaSeparator_(ss);

  const paymentType = data.paymentType || 'Belum Bayar';
  const regFee = Number(data.regFee) || CONFIG.DEFAULT_FEES.REGISTRASI;
  const actFee = Number(data.actFee) || CONFIG.DEFAULT_FEES.KEGIATAN;
  const regPaid = Math.max(0, Number(data.regAmountPaid) || 0);
  const actPaid = Math.max(0, Number(data.actAmountPaid) || 0);
  const payDate = data.paymentDate ? parseDate_(data.paymentDate) : '';
  const notes = String(data.notes || '').trim();

  if (regPaid > regFee) {
    return jsonResponse_({ ok: false, error: 'Nominal Uang Registrasi melebihi standar biaya (' + formatRp_(regFee) + ').' });
  }
  if (actPaid > actFee) {
    return jsonResponse_({ ok: false, error: 'Nominal Uang Kegiatan melebihi standar biaya (' + formatRp_(actFee) + ').' });
  }

  let regProofUrl = '';
  let actProofUrl = '';
  let folderUrl = '';
  let regProofFormula = '';
  let actProofFormula = '';
  let folderFormula = '';

  if (data.paymentProof && data.paymentProof.base64 && (regPaid > 0 || actPaid > 0)) {
    const labelType = (regPaid > 0 && actPaid > 0) ? 'Registrasi_dan_Kegiatan' : (regPaid > 0 ? 'Registrasi' : 'Kegiatan');
    const saved = saveProofInStudentFolder_(regId, data.fullName, labelType, regPaid + actPaid, data.paymentDate, data.paymentProof);
    folderUrl = saved.folderUrl;
    folderFormula = '=HYPERLINK("' + folderUrl + '"' + sep + '"Buka Folder (' + saved.fileCount + ')")';

    if (regPaid > 0) {
      regProofUrl = saved.fileUrl;
      regProofFormula = '=HYPERLINK("' + saved.fileUrl + '"' + sep + '"Lihat Bukti Reg")';
      appendHistoryRow_(ss, sep, regId, data.fullName, 'Uang Registrasi', 1, regPaid, payDate, saved.fileUrl, folderUrl, notes);
    }
    if (actPaid > 0) {
      actProofUrl = saved.fileUrl;
      actProofFormula = '=HYPERLINK("' + saved.fileUrl + '"' + sep + '"Lihat Bukti Keg")';
      appendHistoryRow_(ss, sep, regId, data.fullName, 'Uang Kegiatan', 1, actPaid, payDate, saved.fileUrl, folderUrl, notes);
    }
  }

  const antreanValues = [[
    'Menunggu',
    now,
    regId,
    String(data.fullName).trim(),
    String(data.placeOfBirth).trim(),
    parseDate_(data.dateOfBirth),
    String(data.motherName).trim(),
    String(data.religion).trim(),
    String(data.gender).trim(),
    String(data.maritalStatus).trim(),
    String(data.homeAddress).trim(),
    "'" + String(data.personalPhone).trim(),
    "'" + String(data.parentsPhone).trim(),
    String(data.schoolName).trim(),
    String(data.intendedMajor).trim(),
    String(data.email).trim(),
    String(data.preferredClass || 'Regular Class').trim(),
    String(data.angkatan || 'Angkatan 2027').trim(),
    paymentType,
    regPaid,
    actPaid,
    payDate,
    regProofFormula,
    actProofFormula,
    folderFormula,
    notes,
  ]];

  antreanSheet.getRange(nextAntreanRow, 1, 1, antreanValues[0].length).setValues(antreanValues);
  antreanSheet.getRange(nextAntreanRow, 2).setNumberFormat('dd/mm/yyyy hh:mm');
  antreanSheet.getRange(nextAntreanRow, 6).setNumberFormat('dd/mm/yyyy');
  antreanSheet.getRange(nextAntreanRow, 20, 1, 2).setNumberFormat('"Rp "#,##0');
  if (payDate) antreanSheet.getRange(nextAntreanRow, 22).setNumberFormat('dd/mm/yyyy');

  cache.put(burstKey, String(burstCount + 1), 300);
  cache.put(emailCoolKey, '1', CONFIG.SECURITY.DUPLICATE_COOLDOWN_SEC);
  cache.put(phoneCoolKey, '1', CONFIG.SECURITY.DUPLICATE_COOLDOWN_SEC);

  return jsonResponse_({
    ok: true,
    pendingApproval: true,
    registrationId: regId,
    row: nextAntreanRow,
    hasProof: Boolean(regProofFormula || actProofFormula),
    message: 'Pendaftaran berhasil dikirim dan masuk ke Antrean Verifikasi panitia PMB ITBC.',
  });
}

function handlePaymentUpload_(data) {
  // Honeypot trap anti-bot
  if (String(data.website || '').trim() !== '') {
    return jsonResponse_({ ok: false, error: 'Permintaan tidak valid.' });
  }

  // Rate limit global upload bukti bayar
  const cache = CacheService.getScriptCache();
  const payBurstKey = 'pay_burst_5m';
  const payBurstCount = Number(cache.get(payBurstKey) || 0);
  if (payBurstCount >= CONFIG.SECURITY.MAX_PAY_PER_5_MIN) {
    return jsonResponse_({ ok: false, error: 'Sistem sedang sibuk memproses banyak bukti pembayaran. Mohon tunggu beberapa menit lalu coba lagi.' });
  }
  cache.put(payBurstKey, String(payBurstCount + 1), 300);

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const formSheet = ss.getSheetByName(CONFIG.SHEETS.FORM);
  const mhsSheet = ss.getSheetByName(CONFIG.SHEETS.MAHASISWA);
  const paySheet = ss.getSheetByName(CONFIG.SHEETS.PEMBAYARAN);

  if (!formSheet || !paySheet) {
    return jsonResponse_({ ok: false, error: 'Spreadsheet belum di-setup. Hubungi admin.' });
  }

  const idQ = String(data.registrationId || '').trim().toLowerCase();
  const emailQ = String(data.email || '').trim().toLowerCase();
  if (!idQ || !emailQ) {
    return jsonResponse_({ ok: false, error: 'Registration ID dan Email terdaftar wajib diisi keduanya.' });
  }
  if (!data.paymentProof || !data.paymentProof.base64) {
    return jsonResponse_({ ok: false, error: 'File bukti pembayaran wajib diunggah.' });
  }

  const lastRow = formSheet.getLastRow();
  if (lastRow < 2) return jsonResponse_({ ok: false, error: 'Belum ada data pendaftar di spreadsheet.' });

  const ids = formSheet.getRange(2, 2, lastRow - 1, 1).getValues();
  const emails = formSheet.getRange(2, 15, lastRow - 1, 1).getValues();
  const names = formSheet.getRange(2, 3, lastRow - 1, 1).getValues();

  let matchedIdx = -1;
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0] || '').trim().toLowerCase() === idQ && String(emails[i][0] || '').trim().toLowerCase() === emailQ) {
      matchedIdx = i;
      break;
    }
  }
  if (matchedIdx === -1) {
    return jsonResponse_({ ok: false, error: 'Data tidak ditemukan atau kombinasi Registration ID dan Email tidak sesuai.' });
  }

  const formRow = 2 + matchedIdx;
  const targetRow = formRow + 3;
  const regId = String(ids[matchedIdx][0]);
  const fullName = String(names[matchedIdx][0]);

  const statusMhs = mhsSheet ? String(mhsSheet.getRange(targetRow, 7).getValue() || 'Aktif') : 'Aktif';
  if (statusMhs === 'Tidak Aktif') {
    return jsonResponse_({ ok: false, error: 'Pembayaran ditolak: Status mahasiswa atas nama ' + fullName + ' sedang Tidak Aktif.' });
  }

  const regFee = Number(paySheet.getRange(targetRow, 3).getValue()) || CONFIG.DEFAULT_FEES.REGISTRASI;
  const curReg = Number(paySheet.getRange(targetRow, 4).getValue()) || 0;
  const actFee = Number(paySheet.getRange(targetRow, 8).getValue()) || CONFIG.DEFAULT_FEES.KEGIATAN;
  const curAct = Number(paySheet.getRange(targetRow, 9).getValue()) || 0;

  const paymentType = data.paymentType || 'Uang Registrasi';
  const regPaidAdd = paymentType === 'Uang Kegiatan' ? 0 : Math.max(0, Number(data.regAmountPaid) || 0);
  const actPaidAdd = paymentType === 'Uang Registrasi' ? 0 : Math.max(0, Number(data.actAmountPaid) || 0);

  if (regPaidAdd <= 0 && actPaidAdd <= 0) {
    return jsonResponse_({ ok: false, error: 'Masukkan nominal pembayaran yang valid (lebih dari Rp 0).' });
  }

  // Tolak otomatis jika sudah LUNAS atau melebihi sisa tagihan
  if (regPaidAdd > 0) {
    if (curReg >= regFee) {
      return jsonResponse_({
        ok: false,
        code: 'REG_ALREADY_FULL',
        error: 'Pembayaran ditolak: Uang Registrasi atas nama ' + fullName + ' sudah LUNAS (' + formatRp_(curReg) + ' / ' + formatRp_(regFee) + ').',
      });
    }
    if (curReg + regPaidAdd > regFee) {
      return jsonResponse_({
        ok: false,
        code: 'REG_OVERPAY',
        error: 'Nominal Uang Registrasi melebihi sisa tagihan! Sisa yang harus dibayar: ' + formatRp_(regFee - curReg) + '.',
      });
    }
  }
  if (actPaidAdd > 0) {
    if (curAct >= actFee) {
      return jsonResponse_({
        ok: false,
        code: 'ACT_ALREADY_FULL',
        error: 'Pembayaran ditolak: Uang Kegiatan atas nama ' + fullName + ' sudah LUNAS (' + formatRp_(curAct) + ' / ' + formatRp_(actFee) + ').',
      });
    }
    if (curAct + actPaidAdd > actFee) {
      return jsonResponse_({
        ok: false,
        code: 'ACT_OVERPAY',
        error: 'Nominal Uang Kegiatan melebihi sisa tagihan! Sisa yang harus dibayar: ' + formatRp_(actFee - curAct) + '.',
      });
    }
  }

  const sep = getFormulaSeparator_(ss);
  const payDate = data.paymentDate ? parseDate_(data.paymentDate) : new Date();
  const notes = String(data.notes || '').trim();
  const labelType = (regPaidAdd > 0 && actPaidAdd > 0) ? 'Registrasi_dan_Kegiatan' : (regPaidAdd > 0 ? 'Registrasi' : 'Kegiatan');

  // Simpan file ke FOLDER KHUSUS MAHASISWA tersebut (1 orang = 1 folder!)
  const saved = saveProofInStudentFolder_(regId, fullName, labelType, regPaidAdd + actPaidAdd, data.paymentDate, data.paymentProof);
  const folderUrl = saved.folderUrl;
  const folderFormula = '=HYPERLINK("' + folderUrl + '"' + sep + '"Buka Folder (' + saved.fileCount + ')")';

  const newReg = curReg + regPaidAdd;
  const newAct = curAct + actPaidAdd;

  // Hitung nomor cicilan masing-masing jenis dari Riwayat Pembayaran
  const prevHistory = getStudentHistory_(ss, regId);
  const regCount = prevHistory.filter(function (h) { return h.type === 'Uang Registrasi'; }).length;
  const actCount = prevHistory.filter(function (h) { return h.type === 'Uang Kegiatan'; }).length;

  if (regPaidAdd > 0) {
    const newRegCount = regCount + 1;
    appendHistoryRow_(ss, sep, regId, fullName, 'Uang Registrasi', newRegCount, regPaidAdd, payDate, saved.fileUrl, folderUrl, notes);
    // Jika lebih dari 1x (cicilan), arahkan langsung ke folder mahasiswa agar SEMUA bukti terlihat!
    const regLink = newRegCount > 1
      ? '=HYPERLINK("' + folderUrl + '"' + sep + '"Folder (' + newRegCount + 'x Reg)")'
      : '=HYPERLINK("' + saved.fileUrl + '"' + sep + '"Lihat Bukti Reg")';
    paySheet.getRange(targetRow, 4).setValue(newReg);
    paySheet.getRange(targetRow, 5).setValue(payDate);
    paySheet.getRange(targetRow, 14).setFormula(regLink);
    formSheet.getRange(formRow, 22).setFormula(regLink);
  }
  if (actPaidAdd > 0) {
    const newActCount = actCount + 1;
    appendHistoryRow_(ss, sep, regId, fullName, 'Uang Kegiatan', newActCount, actPaidAdd, payDate, saved.fileUrl, folderUrl, notes);
    const actLink = newActCount > 1
      ? '=HYPERLINK("' + folderUrl + '"' + sep + '"Folder (' + newActCount + 'x Keg)")'
      : '=HYPERLINK("' + saved.fileUrl + '"' + sep + '"Lihat Bukti Keg")';
    paySheet.getRange(targetRow, 9).setValue(newAct);
    paySheet.getRange(targetRow, 10).setValue(payDate);
    paySheet.getRange(targetRow, 15).setFormula(actLink);
    formSheet.getRange(formRow, 23).setFormula(actLink);
  }

  // Perbarui link Folder Semua Bukti
  paySheet.getRange(targetRow, 16).setFormula(folderFormula);
  formSheet.getRange(formRow, 24).setFormula(folderFormula);

  // Perbarui ringkasan Form Responses
  const summaryType = (newReg > 0 && newAct > 0) ? 'Registrasi + Uang Kegiatan' : paymentType;
  formSheet.getRange(formRow, 18).setValue(summaryType);
  formSheet.getRange(formRow, 19).setValue(newReg);
  formSheet.getRange(formRow, 20).setValue(newAct);
  formSheet.getRange(formRow, 21).setValue(payDate).setNumberFormat('dd/mm/yyyy');
  if (notes) {
    const prevNote = String(formSheet.getRange(formRow, 25).getValue() || '');
    formSheet.getRange(formRow, 25).setValue(prevNote ? prevNote + ' | ' + notes : notes);
  }

  return jsonResponse_({
    ok: true,
    registrationId: regId,
    fullName: fullName,
    hasProof: true,
    fileCount: saved.fileCount,
    totalRegPaid: newReg,
    totalActPaid: newAct,
    regRemaining: Math.max(0, regFee - newReg),
    actRemaining: Math.max(0, actFee - newAct),
    message: 'Bukti pembayaran berhasil disimpan dengan aman di sistem PMB ITBC.',
  });
}

function appendHistoryRow_(ss, sep, regId, fullName, typeLabel, installmentNo, amount, payDate, fileUrl, folderUrl, notes) {
  let histSheet = ss.getSheetByName(CONFIG.SHEETS.RIWAYAT);
  if (!histSheet) {
    histSheet = getOrCreateSheet_(ss, CONFIG.SHEETS.RIWAYAT);
    setupRiwayatPembayaran_(histSheet);
  }
  const nextRow = Math.max(2, histSheet.getLastRow() + 1);
  const no = nextRow - 1;
  histSheet.getRange(nextRow, 1, 1, 11).setValues([[
    no,
    new Date(),
    regId,
    String(fullName).trim(),
    typeLabel,
    installmentNo,
    amount,
    payDate || new Date(),
    '=HYPERLINK("' + fileUrl + '"' + sep + '"Lihat File")',
    '=HYPERLINK("' + folderUrl + '"' + sep + '"Buka Folder")',
    notes || '',
  ]]);
  histSheet.getRange(nextRow, 1).setHorizontalAlignment('center');
  histSheet.getRange(nextRow, 2).setNumberFormat('dd/mm/yyyy hh:mm');
  histSheet.getRange(nextRow, 6).setHorizontalAlignment('center');
  histSheet.getRange(nextRow, 7).setNumberFormat('"Rp "#,##0');
  histSheet.getRange(nextRow, 8).setNumberFormat('dd/mm/yyyy').setHorizontalAlignment('center');
  histSheet.getRange(nextRow, 9, 1, 2).setHorizontalAlignment('center');
}

/**
 * Menyimpan bukti transfer ke DALAM FOLDER KHUSUS MAHASISWA:
 *   Bukti Pembayaran PMB ITBC/
 *     └── ITBC-2026-0001 - Jose Andreas/
 *           ├── 01_Registrasi_Rp350000_2026-12-29.jpg
 *           ├── 02_Registrasi_Rp350000_2026-12-30.jpg
 *           └── 03_Kegiatan_Rp500000_2027-01-05.jpg
 */
function saveProofInStudentFolder_(regId, fullName, labelType, amount, payDateStr, proof) {
  const rootFolder = getOrCreateDriveFolder_(CONFIG.DRIVE_FOLDER_NAME);
  const studentFolder = getOrCreateStudentFolder_(rootFolder, regId, fullName);

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  const mimeType = proof.mimeType || 'image/jpeg';
  if (allowedTypes.indexOf(mimeType) === -1) {
    throw new Error('Format file bukti pembayaran tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF.');
  }

  const cleanBase64 = String(proof.base64).replace(/^data:[^;]+;base64,/, '');
  const bytes = Utilities.base64Decode(cleanBase64);
  if (bytes.length > 6 * 1024 * 1024) {
    throw new Error('Ukuran file bukti pembayaran maksimal 5 MB.');
  }

  // Hitung nomor urut file di dalam folder mahasiswa
  let existingCount = 0;
  const filesIter = studentFolder.getFiles();
  while (filesIter.hasNext()) {
    filesIter.next();
    existingCount++;
  }
  const seqStr = String(existingCount + 1).padStart(2, '0');
  const datePart = payDateStr ? String(payDateStr).replace(/[^0-9-]/g, '') : Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd');
  const amtPart = 'Rp' + String(Math.round(Number(amount) || 0));
  const safeType = String(labelType || 'Bayar').replace(/[^a-zA-Z0-9_]+/g, '_').slice(0, 26);
  const ext = mimeType === 'application/pdf' ? '.pdf' : (mimeType === 'image/png' ? '.png' : (mimeType === 'image/webp' ? '.webp' : '.jpg'));
  const fileName = seqStr + '_' + safeType + '_' + amtPart + '_' + datePart + ext;

  const blob = Utilities.newBlob(bytes, mimeType, fileName);
  // File otomatis PRIVAT (hanya pemilik akun Google/Admin yang bisa membuka)
  const file = studentFolder.createFile(blob);

  return {
    fileUrl: file.getUrl(),
    folderUrl: studentFolder.getUrl(),
    fileCount: existingCount + 1,
    fileName: fileName,
  };
}

function getOrCreateStudentFolder_(rootFolder, regId, fullName) {
  // Cari berdasarkan prefix Registration ID agar tidak pernah buat folder ganda
  const folders = rootFolder.getFolders();
  const prefix = String(regId).trim() + ' - ';
  while (folders.hasNext()) {
    const f = folders.next();
    if (f.getName().indexOf(prefix) === 0 || f.getName() === String(regId).trim()) {
      return f;
    }
  }
  const cleanName = String(fullName || 'Mahasiswa').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60);
  // Folder otomatis PRIVAT (hanya pemilik akun Google/Admin yang bisa membuka)
  const folder = rootFolder.createFolder(prefix + cleanName);
  return folder;
}

function randomCode_(len) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

function isValidPhone_(str) {
  const digits = String(str || '').replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return false;
  // Tolak nomor asal berulang seperti 000000000 / 111111111 / 888888888
  if (/^(\d)\1+$/.test(digits)) return false;
  return true;
}

function normalizePhoneKey_(str) {
  let digits = String(str || '').replace(/\D/g, '');
  if (digits.indexOf('62') === 0) digits = digits.slice(2);
  if (digits.indexOf('0') === 0) digits = digits.slice(1);
  return digits.slice(-11);
}

function formatRp_(num) {
  return 'Rp ' + Number(num || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function getFormulaSeparator_(ss) {
  const locale = String(ss.getSpreadsheetLocale() || 'en_US').toLowerCase();
  const dotDecimalPrefixes = ['en', 'ja', 'ko', 'zh', 'th', 'ms', 'fil', 'tl', 'hi', 'bn', 'ta', 'te', 'he', 'ur', 'ar_ae', 'ar_sa'];
  for (let i = 0; i < dotDecimalPrefixes.length; i++) {
    const p = dotDecimalPrefixes[i];
    if (locale === p || locale.indexOf(p + '_') === 0) return ',';
  }
  return ';';
}

function ensureSheetSize_(sheet, minRows, minCols) {
  const curRows = sheet.getMaxRows();
  if (curRows < minRows) sheet.insertRowsAfter(curRows, minRows - curRows);
  const curCols = sheet.getMaxColumns();
  if (curCols < minCols) sheet.insertColumnsAfter(curCols, minCols - curCols);
}

function getOrCreateSheet_(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  return sheet;
}

function getOrCreateDriveFolder_(name) {
  const folders = DriveApp.getFoldersByName(name);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(name);
}

function parseDate_(val) {
  if (!val) return '';
  if (val instanceof Date) return val;
  const s = String(val).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(s);
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
