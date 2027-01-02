(function () {
  'use strict';

  const cfg = window.ITBC_CONFIG || {};
  const SCRIPT_URL = (cfg.APPS_SCRIPT_URL || '').trim();
  const DRAFT_KEY = 'itbc_pmb_draft_v1';
  const MAX_FILE_BYTES = 5 * 1024 * 1024;
  const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

  const state = {
    currentStep: 1,
    regProof: null,
    subProof: null,
    lastSubmitted: null,
    lookupData: null,
    formOpenedAt: Date.now(),
    publicAnnouncements: [],
    activeAnnouncements: [],
    activeNewsCat: 'Semua',
    portalStudent: null,
    newsLoaded: false,
  };

  // Helpers
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const formatRp = (num) => 'Rp ' + (Number(num) || 0).toLocaleString('id-ID');
  const formatBytes = (bytes) => (bytes < 1024 * 1024
    ? (bytes / 1024).toFixed(1) + ' KB'
    : (bytes / (1024 * 1024)).toFixed(2) + ' MB');

  const escapeHtml = (str) => String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  const showToast = (msg) => {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.add('hidden'), 2800);
  };

  const setAlert = (elId, msg, type = 'error') => {
    const el = $(elId);
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.className = 'alert alert-' + type;
    el.textContent = msg;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // Helper pembuat link WhatsApp Tim IT (Sir Jose)
  function buildWaUrl(customMessage) {
    const num = (cfg.WHATSAPP_ADMIN || '6282297999368').replace(/\D/g, '');
    const msg = customMessage || cfg.WHATSAPP_DEFAULT_MSG || 'Halo Sir Jose (Tim IT ITBC Campus), saya menghubungi dari website pendaftaran mahasiswa baru. Ada hal yang ingin saya tanyakan.';
    return 'https://wa.me/' + num + '?text=' + encodeURIComponent(msg);
  }

  // Initialize dynamic options from config.js
  function initConfigUI() {
    const regFee = (cfg.FEES && cfg.FEES.REGISTRASI) || 700000;
    const actFee = (cfg.FEES && cfg.FEES.KEGIATAN) || 2000000;

    $('#heroRegFee').textContent = formatRp(regFee);
    $('#heroActFee').textContent = formatRp(actFee);
    $('#payLabelReg').textContent = 'Standar ' + formatRp(regFee);
    $('#payLabelAct').textContent = 'Standar ' + formatRp(actFee);
    $('#payLabelBoth').textContent = 'Standar ' + formatRp(regFee + actFee);
    $('#regAmountPaid').placeholder = String(regFee);
    $('#actAmountPaid').placeholder = String(actFee);
    $('#subRegAmount').value = String(regFee);
    $('#subActAmount').value = String(actFee);

    // Populate Majors
    const majorGrid = $('#majorGrid');
    majorGrid.innerHTML = (cfg.MAJORS || []).map((m) => `
      <label class="major-card">
        <input type="radio" name="intendedMajor" value="${escapeHtml(m.value)}" required />
        <span class="major-badge">${escapeHtml(m.short)}</span>
        <strong>${escapeHtml(m.label)}</strong>
        <span>${escapeHtml(m.desc)}</span>
      </label>
    `).join('');

    // Populate Classes
    const classSel = $('#preferredClass');
    classSel.innerHTML = (cfg.CLASSES || ['Regular Class', 'International Class'])
      .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');

    // Populate Angkatan
    const angkatanSel = $('#angkatan');
    const angkatanList = cfg.ANGKATAN || ['Angkatan 2026', 'Angkatan 2027', 'Angkatan 2028'];
    angkatanSel.innerHTML = angkatanList
      .map((a) => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join('');
    if (angkatanList.includes('Angkatan 2027')) {
      angkatanSel.value = 'Angkatan 2027';
    }

    // Bank accounts info
    const bankBox = $('#bankBox');
    const banks = cfg.BANK_ACCOUNTS || [];
    bankBox.innerHTML = banks.map((b) => `
      <div class="bank-item">
        <span class="bank-label">Tujuan Transfer — ${escapeHtml(b.bank)}</span>
        <span class="bank-num">${escapeHtml(b.accountNumber)}</span>
        <span class="bank-name">a.n. ${escapeHtml(b.accountName)}</span>
      </div>
    `).join('');

    // Default payment date = today
    const today = new Date().toISOString().slice(0, 10);
    $('#paymentDate').value = today;
    $('#subPaymentDate').value = today;

    // Single floating WhatsApp IT Contact button (pojok kanan bawah)
    const defaultWaUrl = buildWaUrl();
    if ($('#waFab')) $('#waFab').href = defaultWaUrl;

    // Live connection status indicator
    const connPill = $('#connectionStatus');
    if (SCRIPT_URL) {
      connPill.textContent = 'Status: Terhubung Google Sheets';
      connPill.classList.add('live');
      fetchRemoteOptions();
    } else {
      connPill.textContent = 'Status: Menunggu URL Google Sheets';
    }
  }

  // Pull live Angkatan options from Daftar Pilihan sheet when connected
  async function fetchRemoteOptions() {
    try {
      const res = await fetch(SCRIPT_URL + '?action=options');
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.angkatan) && data.angkatan.length) {
        const sel = $('#angkatan');
        const current = sel.value;
        sel.innerHTML = data.angkatan.map((a) => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join('');
        if (data.angkatan.includes(current)) sel.value = current;
      }
    } catch (_) {
      // Silently fallback to config.js options
    }
  }

  // Mode Switching (Home / Register / Payment / Portal / Success)
  function switchMode(mode) {
    $$('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    const isHome = (mode === 'home');
    const homeEl = $('#homeView');
    const heroEl = $('#top');
    const mainEl = $('#mainWorkspace');

    if (homeEl) homeEl.classList.toggle('hidden', !isHome);
    if (mainEl) mainEl.classList.toggle('hidden', isHome);

    $('#registerView').classList.toggle('hidden', mode !== 'register');
    $('#paymentView').classList.toggle('hidden', mode !== 'payment');
    $('#portalView').classList.toggle('hidden', mode !== 'portal');
    $('#successView').classList.toggle('hidden', mode !== 'success');

    // Tampilkan hero banner merah hanya pada mode Daftar, Bukti Bayar, & Konfirmasi
    const showHero = (mode === 'register' || mode === 'payment' || mode === 'success');
    if (heroEl) heroEl.classList.toggle('hidden', !showHero);
    if (mainEl) mainEl.classList.toggle('no-hero', !showHero);

    // Kembalikan pesan WhatsApp ke default saat keluar dari Portal/Receipt
    if (mode !== 'portal' && mode !== 'success' && $('#waFab')) {
      $('#waFab').href = buildWaUrl();
    } else if (mode === 'portal' && state.portalStudent && $('#waFab')) {
      $('#waFab').href = buildWaUrl(
        'Halo Sir Jose (Tim IT ITBC Campus), saya ' + state.portalStudent.fullName +
        ' (ID: ' + state.portalStudent.registrationId + ') menghubungi dari Portal Pribadi website pendaftaran. Saya ingin bertanya mengenai jadwal / pembayaran / profil saya.'
      );
    }

    if (mode === 'payment') {
      $('#heroTitle').textContent = 'Upload Bukti Pembayaran';
      $('#heroSubtitle').textContent = 'Lampirkan bukti transfer untuk melengkapi status pembayaran registrasi atau uang kegiatan Anda.';
    } else if (mode === 'success') {
      $('#heroTitle').textContent = 'Bukti Konfirmasi Pendaftaran';
      $('#heroSubtitle').textContent = 'Terima kasih telah mendaftar di Institut Teknologi dan Bisnis Carnegie.';
    } else if (mode === 'register') {
      $('#heroTitle').textContent = 'Formulir Pendaftaran Resmi';
      $('#heroSubtitle').textContent = 'Lengkapi data diri, pilihan program studi, dan unggah bukti pembayaran Anda. Seluruh data tercatat langsung ke sistem administrasi Institut Teknologi dan Bisnis Carnegie.';
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Editorial Luxury Curtain Intro (tampil sekali per sesi, klik layar / Skip untuk lewati)
  function initIntroSplash() {
    const splash = $('#introSplash');
    if (!splash) return;
    const key = 'itbc_intro_seen_v2';
    let closed = false;
    const closeSplash = () => {
      if (closed) return;
      closed = true;
      splash.classList.add('hide');
      try { sessionStorage.setItem(key, '1'); } catch (_) {}
      setTimeout(() => splash.remove(), 950);
    };
    try {
      if (sessionStorage.getItem(key) === '1') {
        splash.remove();
        return;
      }
    } catch (_) {}
    splash.addEventListener('click', closeSplash);
    const skipBtn = $('#splashSkipBtn');
    if (skipBtn) skipBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeSplash();
    });
    setTimeout(closeSplash, 2600);
  }

  // Stepper navigation
  function goToStep(step) {
    if (step > state.currentStep && !validateStep(state.currentStep)) {
      return;
    }
    state.currentStep = step;
    $$('.form-step').forEach((p) => p.classList.toggle('active', Number(p.dataset.stepPanel) === step));
    $$('.step').forEach((s) => {
      const n = Number(s.dataset.step);
      s.classList.toggle('active', n === step);
      s.classList.toggle('done', n < step);
    });
    if (step === 3) {
      renderReviewSummary();
    }
    setAlert('#formAlert', '');
    $('.form-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Clear field error
  function setFieldError(el, msg) {
    const field = el.closest('.field');
    if (field) {
      field.classList.toggle('invalid', Boolean(msg));
      const err = field.querySelector('.field-error');
      if (err) err.textContent = msg || '';
    }
  }

  // Validate current step
  function validateStep(step) {
    let ok = true;
    setAlert('#formAlert', '');

    if (step === 1) {
      const fields = ['fullName', 'placeOfBirth', 'dateOfBirth', 'motherName', 'religion', 'maritalStatus', 'homeAddress'];
      fields.forEach((id) => {
        const el = $('#' + id);
        if (!el.value.trim()) {
          setFieldError(el, 'Kolom ini wajib diisi.');
          ok = false;
        } else {
          setFieldError(el, '');
        }
      });

      const gender = $('input[name="gender"]:checked');
      const gField = $('[data-radio-group="gender"]').closest('.field');
      const gErr = gField.querySelector('.field-error');
      if (!gender) {
        gErr.textContent = 'Pilih jenis kelamin.';
        ok = false;
      } else {
        gErr.textContent = '';
      }
    }

    if (step === 2) {
      ['personalPhone', 'parentsPhone', 'email', 'schoolName'].forEach((id) => {
        const el = $('#' + id);
        const val = el.value.trim();
        if (!val) {
          setFieldError(el, 'Kolom ini wajib diisi.');
          ok = false;
        } else if (id === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
          setFieldError(el, 'Format email tidak valid.');
          ok = false;
        } else if ((id === 'personalPhone' || id === 'parentsPhone') && val.replace(/\D/g, '').length < 8) {
          setFieldError(el, 'Masukkan nomor telepon yang valid (minimal 8 digit).');
          ok = false;
        } else {
          setFieldError(el, '');
        }
      });

      const major = $('input[name="intendedMajor"]:checked');
      if (!major) {
        $('#majorError').textContent = 'Pilih salah satu program studi / jurusan.';
        ok = false;
      } else {
        $('#majorError').textContent = '';
      }
    }

    if (step === 3) {
      const payType = $('input[name="paymentType"]:checked').value;
      if (payType !== 'Belum Bayar') {
        const dateEl = $('#paymentDate');
        if (!dateEl.value) {
          setFieldError(dateEl, 'Tanggal pembayaran wajib diisi.');
          ok = false;
        } else {
          setFieldError(dateEl, '');
        }
        if (!state.regProof) {
          $('#regProofError').textContent = 'Silakan unggah bukti pembayaran (JPG/PNG/WEBP/PDF).';
          ok = false;
        } else {
          $('#regProofError').textContent = '';
        }
      } else {
        $('#regProofError').textContent = '';
      }

      if (!$('#consentCheck').checked) {
        $('#consentError').textContent = 'Centang pernyataan kebenaran data terlebih dahulu.';
        ok = false;
      } else {
        $('#consentError').textContent = '';
      }
    }

    if (!ok) {
      setAlert('#formAlert', 'Mohon lengkapi seluruh kolom bertanda (*) dengan benar.');
    }
    return ok;
  }

  // Toggle payment input fields based on selected type
  function updatePaymentSection() {
    const type = $('input[name="paymentType"]:checked').value;
    const sec = $('#paymentDetailsSection');
    const regWrap = $('#regAmountWrap');
    const actWrap = $('#actAmountWrap');
    const regFee = (cfg.FEES && cfg.FEES.REGISTRASI) || 700000;
    const actFee = (cfg.FEES && cfg.FEES.KEGIATAN) || 2000000;

    if (type === 'Belum Bayar') {
      sec.classList.add('hidden');
      $('#regAmountPaid').value = '';
      $('#actAmountPaid').value = '';
      return;
    }

    sec.classList.remove('hidden');
    if (type === 'Uang Registrasi') {
      regWrap.classList.remove('hidden');
      actWrap.classList.add('hidden');
      if (!$('#regAmountPaid').value) $('#regAmountPaid').value = regFee;
      $('#actAmountPaid').value = '0';
    } else if (type === 'Uang Kegiatan') {
      regWrap.classList.add('hidden');
      actWrap.classList.remove('hidden');
      $('#regAmountPaid').value = '0';
      if (!$('#actAmountPaid').value) $('#actAmountPaid').value = actFee;
    } else {
      regWrap.classList.remove('hidden');
      actWrap.classList.remove('hidden');
      if (!$('#regAmountPaid').value) $('#regAmountPaid').value = regFee;
      if (!$('#actAmountPaid').value) $('#actAmountPaid').value = actFee;
    }
  }

  function updateStandalonePaymentFields() {
    const type = $('#subPaymentType').value;
    $('#subRegWrap').classList.toggle('hidden', type === 'Uang Kegiatan');
    $('#subActWrap').classList.toggle('hidden', type === 'Uang Registrasi');
  }

  // Review Summary before submit
  function renderReviewSummary() {
    const gender = $('input[name="gender"]:checked');
    const major = $('input[name="intendedMajor"]:checked');
    const items = [
      ['Nama Lengkap', $('#fullName').value.trim()],
      ['Tempat, Tgl Lahir', `${$('#placeOfBirth').value.trim()}, ${$('#dateOfBirth').value}`],
      ['Nama Ibu', $('#motherName').value.trim()],
      ['Agama / Gender', `${$('#religion').value} / ${gender ? gender.value : '-'}`],
      ['Status', $('#maritalStatus').value],
      ['No. HP / Ortu', `${$('#personalPhone').value.trim()} / ${$('#parentsPhone').value.trim()}`],
      ['Email', $('#email').value.trim()],
      ['Asal Sekolah', $('#schoolName').value.trim()],
      ['Jurusan / Kelas', `${major ? major.value : '-'} (${$('#preferredClass').value})`],
    ];

    $('#reviewSummary').innerHTML = items.map(([k, v]) => `
      <div class="review-item">
        <span>${escapeHtml(k)}</span>
        <strong>${escapeHtml(v || '-')}</strong>
      </div>
    `).join('');
  }

  // File Upload Setup (drag & drop + instant preview + base64 encoding)
  function setupUploadZone(inputId, zoneId, emptyId, previewId, errorId, stateKey) {
    const input = $(inputId);
    const zone = $(zoneId);
    const empty = $(emptyId);
    const preview = $(previewId);
    const errEl = $(errorId);

    function renderFile(file) {
      if (!file) {
        state[stateKey] = null;
        empty.classList.remove('hidden');
        preview.classList.add('hidden');
        preview.innerHTML = '';
        return;
      }

      if (!ALLOWED_TYPES.includes(file.type)) {
        errEl.textContent = 'Format file harus JPG, PNG, WEBP, atau PDF.';
        input.value = '';
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        errEl.textContent = 'Ukuran file terlalu besar. Maksimal 5 MB.';
        input.value = '';
        return;
      }
      errEl.textContent = '';

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result;
        state[stateKey] = {
          name: file.name,
          mimeType: file.type,
          size: file.size,
          dataUrl,
          base64: String(dataUrl).split(',')[1],
        };
        const isImg = file.type.startsWith('image/');
        preview.innerHTML = `
          <div class="preview-left">
            ${isImg
              ? `<img src="${dataUrl}" alt="Preview bukti pembayaran" class="preview-thumb" />`
              : `<div class="preview-pdf">PDF</div>`}
            <div class="preview-info">
              <div class="preview-name">${escapeHtml(file.name)}</div>
              <div class="preview-size">${formatBytes(file.size)} &bull; Siap diunggah</div>
            </div>
          </div>
          <button type="button" class="preview-remove">Hapus File</button>
        `;
        empty.classList.add('hidden');
        preview.classList.remove('hidden');
        preview.querySelector('.preview-remove').addEventListener('click', (e) => {
          e.stopPropagation();
          input.value = '';
          renderFile(null);
        });
      };
      reader.readAsDataURL(file);
    }

    input.addEventListener('change', () => renderFile(input.files[0]));
    ['dragenter', 'dragover'].forEach((ev) => {
      zone.addEventListener(ev, (e) => {
        e.preventDefault();
        zone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach((ev) => {
      zone.addEventListener(ev, (e) => {
        e.preventDefault();
        zone.classList.remove('dragover');
      });
    });
    zone.addEventListener('drop', (e) => {
      const f = e.dataTransfer && e.dataTransfer.files[0];
      if (f) renderFile(f);
    });
  }

  // Draft Auto-save
  function saveDraft() {
    const data = {
      fullName: $('#fullName').value,
      placeOfBirth: $('#placeOfBirth').value,
      dateOfBirth: $('#dateOfBirth').value,
      motherName: $('#motherName').value,
      religion: $('#religion').value,
      gender: ($('input[name="gender"]:checked') || {}).value || '',
      maritalStatus: $('#maritalStatus').value,
      homeAddress: $('#homeAddress').value,
      personalPhone: $('#personalPhone').value,
      parentsPhone: $('#parentsPhone').value,
      email: $('#email').value,
      schoolName: $('#schoolName').value,
      intendedMajor: ($('input[name="intendedMajor"]:checked') || {}).value || '',
      preferredClass: $('#preferredClass').value,
      angkatan: $('#angkatan').value,
    };
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(data));
      $('#draftStatus').textContent = 'Draf tersimpan otomatis.';
    } catch (_) {}
  }

  function loadDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      ['fullName', 'placeOfBirth', 'dateOfBirth', 'motherName', 'religion', 'maritalStatus', 'homeAddress', 'personalPhone', 'parentsPhone', 'email', 'schoolName', 'preferredClass', 'angkatan']
        .forEach((id) => { if (d[id]) $('#' + id).value = d[id]; });
      if (d.gender) {
        const g = $(`input[name="gender"][value="${d.gender}"]`);
        if (g) g.checked = true;
      }
      if (d.intendedMajor) {
        const m = $(`input[name="intendedMajor"][value="${d.intendedMajor}"]`);
        if (m) m.checked = true;
      }
    } catch (_) {}
  }

  // Submit Registration
  async function handleRegistrationSubmit(e) {
    e.preventDefault();
    if (!validateStep(1)) { goToStep(1); return; }
    if (!validateStep(2)) { goToStep(2); return; }
    if (!validateStep(3)) return;

    const btn = $('#submitRegBtn');
    btn.disabled = true;
    btn.querySelector('.btn-label').textContent = 'Mengirim data...';
    btn.querySelector('.spinner').classList.remove('hidden');
    setAlert('#formAlert', '');

    const payType = $('input[name="paymentType"]:checked').value;
    const regFee = (cfg.FEES && cfg.FEES.REGISTRASI) || 700000;
    const actFee = (cfg.FEES && cfg.FEES.KEGIATAN) || 2000000;

    const payload = {
      action: 'register',
      fullName: $('#fullName').value.trim(),
      placeOfBirth: $('#placeOfBirth').value.trim(),
      dateOfBirth: $('#dateOfBirth').value,
      motherName: $('#motherName').value.trim(),
      religion: $('#religion').value,
      gender: $('input[name="gender"]:checked').value,
      maritalStatus: $('#maritalStatus').value,
      homeAddress: $('#homeAddress').value.trim(),
      personalPhone: $('#personalPhone').value.trim(),
      parentsPhone: $('#parentsPhone').value.trim(),
      schoolName: $('#schoolName').value.trim(),
      intendedMajor: $('input[name="intendedMajor"]:checked').value,
      email: $('#email').value.trim(),
      preferredClass: $('#preferredClass').value,
      angkatan: $('#angkatan').value,
      paymentType: payType,
      regFee,
      actFee,
      regAmountPaid: payType === 'Belum Bayar' ? 0 : (Number($('#regAmountPaid').value) || 0),
      actAmountPaid: payType === 'Belum Bayar' ? 0 : (Number($('#actAmountPaid').value) || 0),
      paymentDate: payType === 'Belum Bayar' ? '' : $('#paymentDate').value,
      notes: $('#notes').value.trim(),
      website: ($('#regWebsite') ? $('#regWebsite').value : '').trim(),
      formOpenedAt: state.formOpenedAt,
      paymentProof: state.regProof ? {
        name: state.regProof.name,
        mimeType: state.regProof.mimeType,
        base64: state.regProof.base64,
      } : null,
    };

    try {
      if (!SCRIPT_URL) {
        throw new Error('URL Google Apps Script belum diisi di file config.js (bagian APPS_SCRIPT_URL). Silakan hubungkan ke Google Spreadsheet terlebih dahulu.');
      }

      const res = await fetch(SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (!result.ok) throw new Error(result.error || 'Gagal menyimpan data.');

      localStorage.removeItem(DRAFT_KEY);
      renderReceipt({
        title: result.pendingApproval ? 'Pendaftaran Diterima (Menunggu Verifikasi)' : 'Pendaftaran Berhasil Dikirim!',
        subtitle: result.pendingApproval
          ? 'Data Anda telah diterima dan sedang menunggu konfirmasi panitia PMB ITBC Campus sebelum masuk ke daftar resmi.'
          : 'Data Anda telah tercatat langsung di Google Spreadsheet Penerimaan Mahasiswa Baru ITBC Campus.',
        regId: result.registrationId,
        data: payload,
        proofLocal: state.regProof,
        proofUrl: result.proofUrl || '',
        folderUrl: result.folderUrl || '',
      });
      // Langsung kosongkan seluruh form agar tidak ada jawaban lama yang tersisa
      resetRegistrationForm();
      switchMode('success');
    } catch (err) {
      setAlert('#formAlert', 'Terjadi kesalahan saat mengirim pendaftaran: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.querySelector('.btn-label').textContent = 'Kirim Pendaftaran Sekarang';
      btn.querySelector('.spinner').classList.add('hidden');
    }
  }

  // Reset penuh formulir pendaftaran (kosong & bersih)
  function resetRegistrationForm() {
    $('#registrationForm').reset();
    localStorage.removeItem(DRAFT_KEY);
    state.regProof = null;
    $('#regProofFile').value = '';
    $('#regUploadEmpty').classList.remove('hidden');
    $('#regUploadPreview').classList.add('hidden');
    $('#regUploadPreview').innerHTML = '';
    $('#regProofError').textContent = '';
    $('#consentError').textContent = '';
    $('#majorError').textContent = '';
    $$('#registrationForm .field.invalid').forEach((f) => f.classList.remove('invalid'));
    $$('#registrationForm .field-error').forEach((e) => { e.textContent = ''; });
    $('#paymentDate').value = new Date().toISOString().slice(0, 10);
    const angkatanList = cfg.ANGKATAN || [];
    if (angkatanList.includes('Angkatan 2027')) $('#angkatan').value = 'Angkatan 2027';
    $('#draftStatus').textContent = 'Draf tersimpan otomatis di perangkat ini.';
    state.formOpenedAt = Date.now();
    if ($('#regWebsite')) $('#regWebsite').value = '';
    updatePaymentSection();
    state.currentStep = 1;
    $$('.form-step').forEach((p) => p.classList.toggle('active', Number(p.dataset.stepPanel) === 1));
    $$('.step').forEach((s) => {
      const n = Number(s.dataset.step);
      s.classList.toggle('active', n === 1);
      s.classList.remove('done');
    });
    setAlert('#formAlert', '');
  }

  // Reset penuh formulir upload bukti pembayaran susulan
  function resetPaymentForm() {
    $('#standalonePayForm').reset();
    state.subProof = null;
    state.lookupData = null;
    $('#subProofFile').value = '';
    $('#subUploadEmpty').classList.remove('hidden');
    $('#subUploadPreview').classList.add('hidden');
    $('#subUploadPreview').innerHTML = '';
    $('#subProofError').textContent = '';
    $('#lookupStatusCard').classList.add('hidden');
    $('#lookupStatusCard').innerHTML = '';
    $('#subPaymentDate').value = new Date().toISOString().slice(0, 10);
    const sel = $('#subPaymentType');
    Array.from(sel.options).forEach((opt) => {
      opt.disabled = false;
      if (opt.value === 'Uang Registrasi') opt.textContent = 'Uang Registrasi';
      if (opt.value === 'Uang Kegiatan') opt.textContent = 'Uang Kegiatan';
      if (opt.value === 'Registrasi + Uang Kegiatan') opt.textContent = 'Uang Registrasi + Uang Kegiatan';
    });
    sel.disabled = false;
    sel.value = 'Uang Registrasi';
    const regFee = (cfg.FEES && cfg.FEES.REGISTRASI) || 700000;
    const actFee = (cfg.FEES && cfg.FEES.KEGIATAN) || 2000000;
    $('#subRegAmount').value = String(regFee);
    $('#subActAmount').value = String(actFee);
    $('#subRegHint').textContent = '';
    $('#subActHint').textContent = '';
    $('#subTypeHint').textContent = 'Pilihan yang sudah LUNAS akan otomatis terkunci.';
    $('#submitPayBtn').disabled = false;
    updateStandalonePaymentFields();
    setAlert('#payAlert', '');
  }

  // Cek status pembayaran real-time (WAJIB cocok Registration ID + Email terdaftar)
  async function checkPaymentStatus() {
    const idVal = $('#lookupId').value.trim();
    const emailVal = $('#lookupEmail').value.trim();
    let ok = true;

    if (!idVal) {
      setFieldError($('#lookupId'), 'Masukkan Registration ID Anda.');
      ok = false;
    } else {
      setFieldError($('#lookupId'), '');
    }

    if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      setFieldError($('#lookupEmail'), 'Masukkan email terdaftar yang valid.');
      ok = false;
    } else {
      setFieldError($('#lookupEmail'), '');
    }

    if (!ok) return null;
    setAlert('#payAlert', '');

    if (!SCRIPT_URL) {
      setAlert('#payAlert', 'URL Google Apps Script belum diisi di config.js.');
      return null;
    }

    const btn = $('#checkStatusBtn');
    const oldText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Mengecek...';

    try {
      const url = SCRIPT_URL + '?action=lookup&id=' + encodeURIComponent(idVal) + '&email=' + encodeURIComponent(emailVal);
      const res = await fetch(url);
      const d = await res.json();
      if (!d.ok || !d.found) {
        state.lookupData = null;
        $('#lookupStatusCard').classList.add('hidden');
        setAlert('#payAlert', d.error || 'Data tidak ditemukan atau kombinasi Registration ID dan Email tidak sesuai.');
        return null;
      }

      d._verifiedEmail = emailVal.toLowerCase();
      state.lookupData = d;
      renderLookupCard(d);
      return d;
    } catch (err) {
      setAlert('#payAlert', 'Gagal memeriksa status tagihan: ' + err.message);
      return null;
    } finally {
      btn.disabled = false;
      btn.textContent = oldText;
    }
  }

  function renderLookupCard(d) {
    const card = $('#lookupStatusCard');
    const regBadge = d.regFull
      ? '<span class="status-badge badge-success">LUNAS</span>'
      : '<span class="status-badge badge-warn">PENDING</span>';
    const actBadge = d.actFull
      ? '<span class="status-badge badge-success">LUNAS</span>'
      : '<span class="status-badge badge-warn">PENDING</span>';

    const bothFull = d.regFull && d.actFull;
    const isInactive = d.statusMahasiswa === 'Tidak Aktif';
    const history = Array.isArray(d.history) ? d.history : [];

    card.innerHTML = `
      <div class="lookup-head">
        <div>
          <strong>${escapeHtml(d.fullName)} (${escapeHtml(d.registrationId)})</strong>
          <span>${escapeHtml(d.intendedMajor)} &bull; ${escapeHtml(d.preferredClass)} &bull; ${escapeHtml(d.angkatan)}</span>
        </div>
        <span class="status-badge ${isInactive ? 'badge-warn' : 'badge-success'}">${escapeHtml(d.statusMahasiswa)}</span>
      </div>
      <div class="lookup-items">
        <div class="lookup-item">
          <div class="lookup-item-top">
            <strong>Uang Registrasi</strong>
            ${regBadge}
          </div>
          <div class="lookup-item-meta">
            Dibayar: <strong>${formatRp(d.regPaid)}</strong> / ${formatRp(d.regFee)}<br/>
            Sisa: <strong>${formatRp(d.regRemaining)}</strong>
          </div>
          ${d.hasRegProof ? '<span class="hist-pill" style="display:inline-block;margin-top:6px;background:var(--success-bg);color:var(--success);">Bukti Terlampir &check;</span>' : ''}
        </div>
        <div class="lookup-item">
          <div class="lookup-item-top">
            <strong>Uang Kegiatan</strong>
            ${actBadge}
          </div>
          <div class="lookup-item-meta">
            Dibayar: <strong>${formatRp(d.actPaid)}</strong> / ${formatRp(d.actFee)}<br/>
            Sisa: <strong>${formatRp(d.actRemaining)}</strong>
          </div>
          ${d.hasActProof ? '<span class="hist-pill" style="display:inline-block;margin-top:6px;background:var(--success-bg);color:var(--success);">Bukti Terlampir &check;</span>' : ''}
        </div>
      </div>
      ${history.length ? `
        <div class="lookup-history">
          <div class="lookup-history-head">
            <span>Riwayat Pembayaran &amp; Cicilan (${history.length} transaksi)</span>
            <span style="font-size:0.74rem;font-weight:500;color:var(--ink-subtle);">File disimpan privat oleh admin</span>
          </div>
          <div class="lookup-history-list">
            ${history.map((h) => `
              <div class="hist-row">
                <div class="hist-row-left">
                  <span class="hist-pill">${escapeHtml(h.type)} #${escapeHtml(h.installment)}</span>
                  <strong>${formatRp(h.amount)}</strong>
                  <span style="color:var(--ink-subtle);">${escapeHtml(h.date)}</span>
                </div>
                ${h.hasProof ? '<span style="font-size:0.76rem;font-weight:600;color:var(--success);">Bukti Tersimpan &check;</span>' : ''}
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
      ${bothFull ? '<div class="lookup-all-paid">Seluruh biaya Uang Registrasi &amp; Uang Kegiatan sudah LUNAS. Tidak ada pembayaran tersisa.</div>' : ''}
      ${isInactive ? '<div class="lookup-all-paid" style="background:var(--danger-bg);color:var(--danger);">Status mahasiswa sedang Tidak Aktif. Hubungi panitia PMB untuk informasi lebih lanjut.</div>' : ''}
    `;
    card.classList.remove('hidden');

    // Kunci otomatis pilihan yang sudah LUNAS
    const sel = $('#subPaymentType');
    const optReg = sel.querySelector('option[value="Uang Registrasi"]');
    const optAct = sel.querySelector('option[value="Uang Kegiatan"]');
    const optBoth = sel.querySelector('option[value="Registrasi + Uang Kegiatan"]');

    optReg.disabled = d.regFull;
    optReg.textContent = d.regFull ? 'Uang Registrasi (Sudah Lunas ✓)' : 'Uang Registrasi';
    optAct.disabled = d.actFull;
    optAct.textContent = d.actFull ? 'Uang Kegiatan (Sudah Lunas ✓)' : 'Uang Kegiatan';
    optBoth.disabled = d.regFull || d.actFull;
    optBoth.textContent = (d.regFull || d.actFull) ? 'Keduanya (Tidak Tersedia — Ada yang Lunas)' : 'Uang Registrasi + Uang Kegiatan';

    if (bothFull || isInactive) {
      sel.disabled = true;
      $('#submitPayBtn').disabled = true;
      $('#subTypeHint').textContent = bothFull ? 'Semua tagihan sudah lunas.' : 'Status mahasiswa Tidak Aktif.';
    } else {
      sel.disabled = false;
      $('#submitPayBtn').disabled = false;
      if (d.regFull && !d.actFull) {
        sel.value = 'Uang Kegiatan';
        $('#subTypeHint').textContent = 'Uang Registrasi sudah lunas, otomatis dialihkan ke Uang Kegiatan.';
      } else if (d.actFull && !d.regFull) {
        sel.value = 'Uang Registrasi';
        $('#subTypeHint').textContent = 'Uang Kegiatan sudah lunas, otomatis dialihkan ke Uang Registrasi.';
      } else {
        $('#subTypeHint').textContent = 'Pilih jenis pembayaran yang akan diunggah buktinya.';
      }
    }

    // Set default nominal sesuai sisa tagihan tepat
    if (!d.regFull) {
      $('#subRegAmount').value = String(d.regRemaining);
      $('#subRegAmount').max = String(d.regRemaining);
      $('#subRegHint').textContent = 'Sisa tagihan Uang Registrasi: ' + formatRp(d.regRemaining);
    } else {
      $('#subRegAmount').value = '0';
      $('#subRegHint').textContent = 'Sudah lunas.';
    }
    if (!d.actFull) {
      $('#subActAmount').value = String(d.actRemaining);
      $('#subActAmount').max = String(d.actRemaining);
      $('#subActHint').textContent = 'Sisa tagihan Uang Kegiatan: ' + formatRp(d.actRemaining);
    } else {
      $('#subActAmount').value = '0';
      $('#subActHint').textContent = 'Sudah lunas.';
    }
    updateStandalonePaymentFields();
  }

  // Submit Standalone Payment Proof
  async function handleStandalonePaySubmit(e) {
    e.preventDefault();
    setAlert('#payAlert', '');

    const lookupIdVal = $('#lookupId').value.trim();
    const lookupEmailVal = $('#lookupEmail').value.trim();
    const payDate = $('#subPaymentDate').value;
    const payType = $('#subPaymentType').value;
    let ok = true;

    if (!lookupIdVal) { setFieldError($('#lookupId'), 'Masukkan Registration ID Anda.'); ok = false; }
    else setFieldError($('#lookupId'), '');

    if (!lookupEmailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lookupEmailVal)) {
      setFieldError($('#lookupEmail'), 'Masukkan email terdaftar yang valid.');
      ok = false;
    } else setFieldError($('#lookupEmail'), '');

    if (!payDate) { setFieldError($('#subPaymentDate'), 'Pilih tanggal pembayaran.'); ok = false; }
    else setFieldError($('#subPaymentDate'), '');

    if (!state.subProof) { $('#subProofError').textContent = 'Unggah file bukti pembayaran terlebih dahulu.'; ok = false; }
    else $('#subProofError').textContent = '';

    if (!ok) return;

    // Cek status terbaru bila belum dicek atau ID/Email berubah
    const needRefresh = !state.lookupData || (
      state.lookupData.registrationId.toLowerCase() !== lookupIdVal.toLowerCase() ||
      state.lookupData._verifiedEmail !== lookupEmailVal.toLowerCase()
    );
    if (needRefresh) {
      const checked = await checkPaymentStatus();
      if (!checked) return;
    }

    const d = state.lookupData;
    const regAmountPaid = payType === 'Uang Kegiatan' ? 0 : (Number($('#subRegAmount').value) || 0);
    const actAmountPaid = payType === 'Uang Registrasi' ? 0 : (Number($('#subActAmount').value) || 0);

    if (d) {
      if (d.statusMahasiswa === 'Tidak Aktif') {
        setAlert('#payAlert', 'Pembayaran ditolak: Status mahasiswa sedang Tidak Aktif.');
        return;
      }
      if (regAmountPaid > 0 && d.regFull) {
        setAlert('#payAlert', 'Ditolak: Uang Registrasi sudah LUNAS (' + formatRp(d.regPaid) + ' / ' + formatRp(d.regFee) + ').');
        return;
      }
      if (actAmountPaid > 0 && d.actFull) {
        setAlert('#payAlert', 'Ditolak: Uang Kegiatan sudah LUNAS (' + formatRp(d.actPaid) + ' / ' + formatRp(d.actFee) + ').');
        return;
      }
      if (regAmountPaid > d.regRemaining) {
        setAlert('#payAlert', 'Nominal Uang Registrasi melebihi sisa tagihan (' + formatRp(d.regRemaining) + ').');
        return;
      }
      if (actAmountPaid > d.actRemaining) {
        setAlert('#payAlert', 'Nominal Uang Kegiatan melebihi sisa tagihan (' + formatRp(d.actRemaining) + ').');
        return;
      }
    }

    if (regAmountPaid <= 0 && actAmountPaid <= 0) {
      setAlert('#payAlert', 'Nominal pembayaran harus lebih dari Rp 0.');
      return;
    }

    const btn = $('#submitPayBtn');
    btn.disabled = true;
    btn.querySelector('.btn-label').textContent = 'Mengunggah bukti...';
    btn.querySelector('.spinner').classList.remove('hidden');

    const payload = {
      action: 'upload_payment',
      registrationId: lookupIdVal,
      email: lookupEmailVal,
      paymentType: payType,
      regAmountPaid,
      actAmountPaid,
      paymentDate: payDate,
      notes: $('#subNotes').value.trim(),
      website: ($('#payWebsite') ? $('#payWebsite').value : '').trim(),
      paymentProof: {
        name: state.subProof.name,
        mimeType: state.subProof.mimeType,
        base64: state.subProof.base64,
      },
    };

    try {
      if (!SCRIPT_URL) {
        throw new Error('URL Google Apps Script belum diisi di file config.js (bagian APPS_SCRIPT_URL). Silakan hubungkan ke Google Spreadsheet terlebih dahulu.');
      }

      const res = await fetch(SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (!result.ok) throw new Error(result.error || 'Gagal mengunggah bukti pembayaran.');

      const proofSnapshot = state.subProof;
      renderReceipt({
        title: 'Bukti Pembayaran Berhasil Diunggah!',
        subtitle: 'Bukti pembayaran telah disimpan ke Google Drive & tercatat langsung di Google Spreadsheet.',
        regId: result.registrationId,
        data: {
          fullName: result.fullName || lookupIdVal,
          intendedMajor: '-',
          preferredClass: '-',
          paymentType: payType,
          regAmountPaid,
          actAmountPaid,
          paymentDate: payDate,
        },
        proofLocal: proofSnapshot,
        proofUrl: result.proofUrl || '',
        folderUrl: result.folderUrl || '',
        isPaymentOnly: true,
      });
      // Langsung kosongkan form pembayaran setelah konfirmasi berhasil
      resetPaymentForm();
      switchMode('success');
    } catch (err) {
      setAlert('#payAlert', err.message);
    } finally {
      btn.disabled = false;
      btn.querySelector('.btn-label').textContent = 'Kirim Bukti Pembayaran';
      btn.querySelector('.spinner').classList.add('hidden');
    }
  }

  // Render Confirmation Receipt
  function renderReceipt({ title, subtitle, regId, data, proofLocal, proofUrl, folderUrl, isPaymentOnly }) {
    $('#receiptTitle').textContent = title;
    $('#receiptSubtitle').textContent = subtitle;
    $('#receiptRegId').textContent = regId;

    const totalPaid = (Number(data.regAmountPaid) || 0) + (Number(data.actAmountPaid) || 0);
    const badge = $('#receiptBadge');
    if (totalPaid > 0) {
      badge.textContent = 'PEMBAYARAN DITERIMA';
      badge.className = 'status-badge badge-success';
    } else {
      badge.textContent = 'MENUNGGU PEMBAYARAN';
      badge.className = 'status-badge badge-warn';
    }

    const rows = isPaymentOnly
      ? [
          ['Nama Mahasiswa', data.fullName],
          ['Jenis Pembayaran', data.paymentType],
          ['Nominal Registrasi', formatRp(data.regAmountPaid)],
          ['Nominal Uang Kegiatan', formatRp(data.actAmountPaid)],
          ['Total Dibayar Kali Ini', formatRp(totalPaid)],
          ['Tanggal Pembayaran', data.paymentDate || '-'],
        ]
      : [
          ['Nama Lengkap', data.fullName],
          ['Tempat, Tanggal Lahir', `${data.placeOfBirth}, ${data.dateOfBirth}`],
          ['Asal Sekolah', data.schoolName],
          ['Program Studi', data.intendedMajor],
          ['Kelas / Angkatan', `${data.preferredClass} — ${data.angkatan}`],
          ['Email & No. HP', `${data.email} / ${data.personalPhone}`],
          ['Jenis Pembayaran', data.paymentType],
          ['Total Dibayar', totalPaid > 0 ? formatRp(totalPaid) : 'Belum Bayar'],
        ];

    $('#receiptGrid').innerHTML = rows.map(([k, v]) => `
      <div class="review-item">
        <span>${escapeHtml(k)}</span>
        <strong>${escapeHtml(v)}</strong>
      </div>
    `).join('');

    const proofBox = $('#receiptProofBox');
    if ($('#waFab')) {
      const waMsg = 'Halo Sir Jose (Tim IT ITBC Campus), saya ' + (data.fullName || 'calon mahasiswa') +
        ' (ID: ' + regId + ') baru saja mengirim pendaftaran / bukti pembayaran di website ITBC Campus. Mohon konfirmasi ya, terima kasih.';
      $('#waFab').href = buildWaUrl(waMsg);
    }
    if (proofLocal || proofUrl) {
      proofBox.classList.remove('hidden');
      const isImg = proofLocal && proofLocal.mimeType.startsWith('image/');
      proofBox.innerHTML = `
        <div class="preview-left">
          ${isImg ? `<img src="${proofLocal.dataUrl}" alt="Bukti pembayaran" />` : `<div class="preview-pdf">PDF</div>`}
          <div>
            <strong style="font-size:0.88rem;display:block;">Bukti Pembayaran Terlampir</strong>
            <span style="font-size:0.78rem;color:var(--ink-subtle);">${escapeHtml(proofLocal ? proofLocal.name : 'Tersimpan di Google Drive')}</span>
          </div>
        </div>
        <span class="status-badge badge-success">Tersimpan Privat &check;</span>
      `;
    } else {
      proofBox.classList.add('hidden');
    }
  }

  // ==================== PORTAL STATUS, BERITA & KARTU DIGITAL ====================
  function catClassFor(cat) {
    const c = String(cat || '').toLowerCase();
    if (c.includes('masuk')) return 'cat-masuk';
    if (c.includes('daftar')) return 'cat-daftar';
    if (c.includes('bayar')) return 'cat-bayar';
    if (c.includes('orientasi')) return 'cat-orientasi';
    return '';
  }

  function buildNewsItemsHtml(list, cat) {
    const filtered = (!cat || cat === 'Semua')
      ? list
      : list.filter((a) => String(a.category || '').toLowerCase() === cat.toLowerCase());

    if (!filtered.length) {
      return `<div class="news-empty">Belum ada pengumuman untuk kategori <strong>${escapeHtml(cat || 'Semua')}</strong> saat ini.</div>`;
    }

    return filtered.map((a) => {
      const isTargeted = (a.targetAngkatan && a.targetAngkatan.toLowerCase() !== 'semua') ||
        (a.targetClass && a.targetClass.toLowerCase() !== 'semua');
      // Bersihkan teks instruksi admin "(Edit di Sheet Pengumuman)" agar tidak pernah tampil ke mahasiswa
      const cleanSchedule = String(a.schedule || '')
        .replace(/\(\s*edit\s+di\s+sheet[^)]*\)/gi, '')
        .replace(/edit\s+di\s+sheet\s+pengumuman/gi, '')
        .trim();
      const showSchedule = cleanSchedule && !/^segera diumumkan$/i.test(cleanSchedule);
      return `
        <article class="news-item ${catClassFor(a.category)}">
          <div class="news-meta">
            <span class="ann-badge">${escapeHtml(a.category || 'Umum')}</span>
            ${isTargeted ? `<span class="ann-target">Khusus ${escapeHtml(a.targetAngkatan)}${a.targetClass && a.targetClass.toLowerCase() !== 'semua' ? ' • ' + escapeHtml(a.targetClass) : ''}</span>` : ''}
            ${showSchedule ? `<span class="ann-date"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${escapeHtml(cleanSchedule)}</span>` : ''}
          </div>
          <h3>${escapeHtml(a.title)}</h3>
          <p>${escapeHtml(a.message)}</p>
          ${a.updatedAt ? `<div class="news-footer">Diperbarui: ${escapeHtml(a.updatedAt)}</div>` : ''}
        </article>
      `;
    }).join('');
  }

  async function handlePortalLogin(e) {
    e.preventDefault();
    const idVal = $('#portalId').value.trim();
    const emailVal = $('#portalEmail').value.trim();
    let ok = true;

    if (!idVal) { setFieldError($('#portalId'), 'Masukkan Registration ID Anda.'); ok = false; }
    else setFieldError($('#portalId'), '');

    if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      setFieldError($('#portalEmail'), 'Masukkan email terdaftar yang valid.');
      ok = false;
    } else setFieldError($('#portalEmail'), '');

    if (!ok) return;
    setAlert('#portalAlert', '');

    const btn = $('#portalCheckBtn');
    const oldHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span>Memverifikasi...</span>';

    try {
      const url = SCRIPT_URL + '?action=lookup&id=' + encodeURIComponent(idVal) + '&email=' + encodeURIComponent(emailVal);
      const res = await fetch(url);
      const d = await res.json();
      if (!d.ok || !d.found) {
        $('#portalResult').classList.add('hidden');
        setAlert('#portalAlert', d.error || 'Data tidak ditemukan atau kombinasi Registration ID dan Email tidak sesuai.');
        return;
      }

      d._verifiedEmail = emailVal.toLowerCase();
      state.portalStudent = d;
      state.activeAnnouncements = Array.isArray(d.announcements) ? d.announcements : [];
      state.activeNewsCat = 'Semua';
      renderPortalWorkspace(d, 'overview');
      $('#heroTitle').textContent = 'Ruang Pribadi Mahasiswa';
      $('#heroSubtitle').textContent = 'Selamat datang di ruang pribadi ITBC Campus Anda. Pantau Kartu Prioritas, pengumuman, pembayaran, dan profil Anda.';
    } catch (err) {
      setAlert('#portalAlert', 'Gagal membuka portal pribadi: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.innerHTML = oldHtml;
    }
  }

  function logoutPortal() {
    state.portalStudent = null;
    state.activeAnnouncements = [];
    state.activeNewsCat = 'Semua';
    $('#portalResult').classList.add('hidden');
    $('#portalResult').innerHTML = '';
    $('#portalLoginPanel').classList.remove('hidden');
    $('#portalLoginForm').reset();
    if ($('#waFab')) $('#waFab').href = buildWaUrl();
  }

  function renderPortalWorkspace(d, activeSubTab) {
    const box = $('#portalResult');
    const history = Array.isArray(d.history) ? d.history : [];
    const announcements = Array.isArray(d.announcements) ? d.announcements : [];
    const bothFull = d.regFull && d.actFull;
    const isInactive = d.statusMahasiswa === 'Tidak Aktif';
    const regPct = d.regFee > 0 ? Math.min(100, Math.round((d.regPaid / d.regFee) * 100)) : 0;
    const actPct = d.actFee > 0 ? Math.min(100, Math.round((d.actPaid / d.actFee) * 100)) : 0;
    const totalPaid = (Number(d.regPaid) || 0) + (Number(d.actPaid) || 0);
    const totalRem = (Number(d.regRemaining) || 0) + (Number(d.actRemaining) || 0);
    const sub = activeSubTab || 'overview';

    const waPersonalMsg = 'Halo Sir Jose (Tim IT ITBC Campus), saya ' + d.fullName +
      ' (ID: ' + d.registrationId + ') menghubungi dari Portal Pribadi website pendaftaran. Saya ingin bertanya mengenai jadwal / pembayaran / profil saya.';
    const waPersonalUrl = buildWaUrl(waPersonalMsg);

    if ($('#waFab')) $('#waFab').href = waPersonalUrl;

    const priorityCardHtml = `
      <div class="priority-pass">
        <div class="pp-inner-frame"></div>
        <img src="assets/itbc-shield.png" alt="" class="dic-watermark" aria-hidden="true" />
        <div class="dic-top">
          <div class="dic-brand">
            <img src="assets/itbc-shield.png" alt="ITBC" />
            <span>ITBC Priority Pass</span>
          </div>
          <span class="pp-tier">${escapeHtml(d.statusMahasiswa)}</span>
        </div>
        <div class="pp-chip-row">
          <div class="pp-chip-group">
            <div class="pp-chip" aria-hidden="true"></div>
            <span class="pp-nfc" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8.5 16.5a5 5 0 0 1 0-9"/><path d="M12 19a9 9 0 0 1 0-14"/><path d="M15.5 21.5a13 13 0 0 1 0-19"/></svg>
            </span>
          </div>
          <span class="status-badge ${bothFull ? 'badge-success' : 'badge-warn'}" style="font-size:0.62rem;">${bothFull ? 'PRIORITY LUNAS' : 'MEMBER AKTIF'}</span>
        </div>
        <div class="pp-subtitle">Kartu Prioritas Mahasiswa Baru</div>
        <h3 class="dic-name">${escapeHtml(d.fullName)}</h3>
        <div class="dic-id-row">
          <span>${escapeHtml(d.registrationId)}</span>
          <button type="button" class="dic-copy" id="dicCopyBtn">Salin ID</button>
        </div>
        <div class="dic-chips">
          <span class="dic-chip">${escapeHtml(d.intendedMajor)}</span>
          <span class="dic-chip">${escapeHtml(d.preferredClass)}</span>
          <span class="dic-chip">${escapeHtml(d.angkatan)}</span>
        </div>
        <div class="pp-gold-line"></div>
        <div class="pp-foot">
          <span>Institut Teknologi dan Bisnis Carnegie</span>
          <span class="pp-verified">&#10004; Official Member</span>
        </div>
      </div>
    `;

    const payProgressHtml = `
      <div class="progress-card">
        <h4>
          <span>Rincian Progres Pembayaran</span>
          <span class="status-badge ${bothFull ? 'badge-success' : 'badge-warn'}">${bothFull ? 'SELESAI' : 'PENDING'}</span>
        </h4>
        <div class="pay-prog-item">
          <div class="pay-prog-head">
            <strong>Uang Registrasi</strong>
            <span>${regPct}%</span>
          </div>
          <div class="pay-prog-track"><div class="pay-prog-fill ${d.regFull ? 'full' : ''}" style="width:${regPct}%"></div></div>
          <div class="pay-prog-meta">
            <span>${formatRp(d.regPaid)} / ${formatRp(d.regFee)}</span>
            <span>${d.regFull ? 'Lunas ✓' : 'Sisa ' + formatRp(d.regRemaining)}</span>
          </div>
        </div>
        <div class="pay-prog-item">
          <div class="pay-prog-head">
            <strong>Uang Kegiatan</strong>
            <span>${actPct}%</span>
          </div>
          <div class="pay-prog-track"><div class="pay-prog-fill ${d.actFull ? 'full' : ''}" style="width:${actPct}%"></div></div>
          <div class="pay-prog-meta">
            <span>${formatRp(d.actPaid)} / ${formatRp(d.actFee)}</span>
            <span>${d.actFull ? 'Lunas ✓' : 'Sisa ' + formatRp(d.actRemaining)}</span>
          </div>
        </div>
        ${history.length ? `
          <div class="lookup-history">
            <div class="lookup-history-head">
              <span>Riwayat Cicilan &amp; Pembayaran (${history.length})</span>
            </div>
            <div class="lookup-history-list">
              ${history.map((h) => `
                <div class="hist-row">
                  <div class="hist-row-left">
                    <span class="hist-pill">${escapeHtml(h.type)} #${escapeHtml(h.installment)}</span>
                    <strong>${formatRp(h.amount)}</strong>
                    <span style="color:var(--ink-subtle);">${escapeHtml(h.date)}</span>
                  </div>
                  ${h.hasProof ? '<span style="font-size:0.74rem;font-weight:600;color:var(--success);">Bukti ✓</span>' : ''}
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
        <div class="portal-mini-actions">
          ${!bothFull && !isInactive ? '<button type="button" class="btn btn-primary btn-full" id="portalGoPayBtn">Lanjut Upload Bukti Pembayaran &rarr;</button>' : ''}
        </div>
      </div>
    `;

    box.innerHTML = `
      <!-- Workspace Top Header -->
      <div class="ws-topbar">
        <div class="ws-greeting">
          <small>Ruang Pribadi &bull; ITBC Campus</small>
          <h2>Selamat Datang, ${escapeHtml(d.fullName)}</h2>
        </div>
        <div class="ws-top-actions">
          <button type="button" class="btn-logout" id="portalLogoutBtn">Keluar</button>
        </div>
      </div>

      <!-- Internal Navigation Sub-Tabs -->
      <nav class="ws-tabs" aria-label="Menu Ruang Pribadi">
        <button type="button" class="ws-tab ${sub === 'overview' ? 'active' : ''}" data-ws-tab="overview">Ringkasan</button>
        <button type="button" class="ws-tab ${sub === 'news' ? 'active' : ''}" data-ws-tab="news">
          Pengumuman <span class="ws-tab-count">${announcements.length}</span>
        </button>
        <button type="button" class="ws-tab ${sub === 'payment' ? 'active' : ''}" data-ws-tab="payment">Pembayaran</button>
        <button type="button" class="ws-tab ${sub === 'profile' ? 'active' : ''}" data-ws-tab="profile">Profil Saya</button>
      </nav>

      <!-- SUB-TAB 1: RINGKASAN -->
      <div class="ws-panel ${sub === 'overview' ? 'active' : ''}" data-ws-panel="overview">
        <div class="ws-overview-grid">
          <div>${priorityCardHtml}</div>
          <div>
            <div class="ws-kpi-grid">
              <div class="ws-kpi ${bothFull ? 'kpi-good' : 'kpi-warn'}">
                <span>Status Tagihan</span>
                <strong>${bothFull ? 'Lunas ✓' : 'Pending'}</strong>
              </div>
              <div class="ws-kpi kpi-good">
                <span>Total Dibayar</span>
                <strong>${formatRp(totalPaid)}</strong>
              </div>
              <div class="ws-kpi ${totalRem === 0 ? 'kpi-good' : 'kpi-warn'}">
                <span>Sisa Tagihan</span>
                <strong>${formatRp(totalRem)}</strong>
              </div>
            </div>

            <div class="card news-card" style="padding:20px;">
              <div class="news-header" style="margin-bottom:12px;">
                <div>
                  <span class="news-eyebrow">Highlight Terbaru</span>
                  <h3 style="margin:0;font-size:1.1rem;color:var(--navy);">Pengumuman &amp; Jadwal Untuk Anda</h3>
                </div>
                <button type="button" class="link-btn" data-ws-jump="news">Lihat Semua &rarr;</button>
              </div>
              <div class="news-grid">
                ${announcements.length ? buildNewsItemsHtml(announcements.slice(0, 2), 'Semua') : '<div class="news-empty">Belum ada pengumuman terbaru saat ini.</div>'}
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- SUB-TAB 2: PENGUMUMAN & JADWAL -->
      <div class="ws-panel ${sub === 'news' ? 'active' : ''}" data-ws-panel="news">
        <div class="card news-card">
          <div class="news-header">
            <div>
              <span class="news-eyebrow">Informasi Resmi Kampus</span>
              <h2>Pengumuman &amp; Jadwal Mahasiswa</h2>
              <p>Menampilkan info umum serta pengumuman khusus untuk <strong>${escapeHtml(d.angkatan)} (${escapeHtml(d.preferredClass)})</strong>.</p>
            </div>
            <button type="button" class="btn-icon-refresh" id="wsRefreshBtn" title="Muat ulang" aria-label="Muat ulang">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
            </button>
          </div>
          <div class="news-filters" id="wsNewsFilters">
            ${['Semua', 'Masuk Kuliah', 'Daftar Ulang', 'Pembayaran', 'Orientasi', 'Umum'].map((c) => `
              <button type="button" class="filter-chip ${state.activeNewsCat === c ? 'active' : ''}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>
            `).join('')}
          </div>
          <div class="news-grid" id="wsNewsList">
            ${buildNewsItemsHtml(announcements, state.activeNewsCat)}
          </div>
        </div>
      </div>

      <!-- SUB-TAB 3: PEMBAYARAN -->
      <div class="ws-panel ${sub === 'payment' ? 'active' : ''}" data-ws-panel="payment">
        ${payProgressHtml}
      </div>

      <!-- SUB-TAB 4: PROFIL SAYA -->
      <div class="ws-panel ${sub === 'profile' ? 'active' : ''}" data-ws-panel="profile">
        <div class="card news-card">
          <div class="news-header">
            <div>
              <span class="news-eyebrow">Identitas Terverifikasi</span>
              <h2>Profil Calon Mahasiswa</h2>
              <p>Data resmi yang tercatat di sistem Penerimaan Mahasiswa Baru ITBC Campus.</p>
            </div>
          </div>
          <div class="profile-grid">
            <div class="profile-item"><span>Nama Lengkap</span><strong>${escapeHtml(d.fullName)}</strong></div>
            <div class="profile-item"><span>Registration ID</span><strong>${escapeHtml(d.registrationId)}</strong></div>
            <div class="profile-item"><span>Program Studi</span><strong>${escapeHtml(d.intendedMajor)}</strong></div>
            <div class="profile-item"><span>Kelas</span><strong>${escapeHtml(d.preferredClass)}</strong></div>
            <div class="profile-item"><span>Angkatan</span><strong>${escapeHtml(d.angkatan)}</strong></div>
            <div class="profile-item"><span>Status Mahasiswa</span><strong>${escapeHtml(d.statusMahasiswa)}</strong></div>
            <div class="profile-item"><span>Email Terverifikasi</span><strong>${escapeHtml(d._verifiedEmail)}</strong></div>
            <div class="profile-item"><span>Status Pembayaran</span><strong>${bothFull ? 'Semua Lunas ✓' : 'Pending'}</strong></div>
          </div>
          <div class="ws-future-note">
            <strong>Ruang Ini Akan Terus Berkembang:</strong> Fitur akademik tambahan seperti jadwal kelas, KRS/orientasi, dan info kampus terbaru akan tersedia langsung di halaman profil pribadi Anda ini.
          </div>
        </div>
      </div>
    `;

    $('#portalLoginPanel').classList.add('hidden');
    box.classList.remove('hidden');

    // Bind internal sub-tabs
    const switchSub = (target) => {
      $$('#portalResult .ws-tab').forEach((t) => t.classList.toggle('active', t.dataset.wsTab === target));
      $$('#portalResult .ws-panel').forEach((p) => p.classList.toggle('active', p.dataset.wsPanel === target));
    };
    $$('#portalResult .ws-tab').forEach((t) => t.addEventListener('click', () => switchSub(t.dataset.wsTab)));
    $$('#portalResult [data-ws-jump]').forEach((b) => b.addEventListener('click', () => switchSub(b.dataset.wsJump)));

    // Bind news category filter chips inside workspace
    $$('#wsNewsFilters .filter-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.activeNewsCat = chip.dataset.cat;
        $$('#wsNewsFilters .filter-chip').forEach((c) => c.classList.toggle('active', c === chip));
        $('#wsNewsList').innerHTML = buildNewsItemsHtml(announcements, state.activeNewsCat);
      });
    });

    // Bind refresh inside workspace
    const wsRef = $('#wsRefreshBtn');
    if (wsRef) {
      wsRef.addEventListener('click', async () => {
        wsRef.classList.add('spinning');
        try {
          const url = SCRIPT_URL + '?action=lookup&id=' + encodeURIComponent(d.registrationId) + '&email=' + encodeURIComponent(d._verifiedEmail);
          const res = await fetch(url);
          const fresh = await res.json();
          if (fresh && fresh.ok && fresh.found) {
            fresh._verifiedEmail = d._verifiedEmail;
            state.portalStudent = fresh;
            renderPortalWorkspace(fresh, 'news');
            showToast('Pengumuman & status diperbarui.');
          }
        } catch (_) {
          showToast('Gagal memuat ulang data.');
        } finally {
          wsRef.classList.remove('spinning');
        }
      });
    }

    // Bind copy ID, logout & jump to payment
    $('#dicCopyBtn').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(d.registrationId);
        showToast('ID disalin: ' + d.registrationId);
      } catch (_) {
        showToast('ID: ' + d.registrationId);
      }
    });
    $('#portalLogoutBtn').addEventListener('click', logoutPortal);

    const goPay = $('#portalGoPayBtn');
    if (goPay) {
      goPay.addEventListener('click', () => {
        $('#lookupId').value = d.registrationId;
        $('#lookupEmail').value = d._verifiedEmail;
        state.lookupData = d;
        renderLookupCard(d);
        switchMode('payment');
      });
    }
  }

  // Event Binding
  function bindEvents() {
    $$('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchMode(btn.dataset.mode));
    });
    $$('[data-switch]').forEach((btn) => {
      btn.addEventListener('click', () => switchMode(btn.dataset.switch));
    });
    const brandHome = $('#brandHomeLink');
    if (brandHome) {
      brandHome.addEventListener('click', (e) => {
        e.preventDefault();
        switchMode('home');
      });
    }
    // Klik kartu Program Studi di Beranda langsung menuju Form & pre-select jurusan
    $$('[data-pick-major]').forEach((card) => {
      card.addEventListener('click', () => {
        const targetVal = card.dataset.pickMajor;
        const radio = document.querySelector(`input[name="intendedMajor"][value="${targetVal}"]`);
        if (radio) radio.checked = true;
        switchMode('register');
        showToast('Jurusan dipilih: ' + targetVal);
      });
    });
    $('#portalLoginForm').addEventListener('submit', handlePortalLogin);
    $$('.step').forEach((btn) => {
      btn.addEventListener('click', () => goToStep(Number(btn.dataset.step)));
    });
    $$('[data-next]').forEach((btn) => {
      btn.addEventListener('click', () => goToStep(Number(btn.dataset.next)));
    });
    $$('[data-prev]').forEach((btn) => {
      btn.addEventListener('click', () => goToStep(Number(btn.dataset.prev)));
    });

    $$('input[name="paymentType"]').forEach((r) => {
      r.addEventListener('change', updatePaymentSection);
    });
    $('#subPaymentType').addEventListener('change', updateStandalonePaymentFields);

    // Save draft on typing
    $('#registrationForm').addEventListener('input', saveDraft);
    $('#registrationForm').addEventListener('change', saveDraft);

    // Submit handlers
    $('#registrationForm').addEventListener('submit', handleRegistrationSubmit);
    $('#standalonePayForm').addEventListener('submit', handleStandalonePaySubmit);

    // Receipt actions
    $('#copyIdBtn').addEventListener('click', async () => {
      const id = $('#receiptRegId').textContent;
      try {
        await navigator.clipboard.writeText(id);
        showToast('Registration ID disalin: ' + id);
      } catch (_) {
        showToast('ID: ' + id);
      }
    });
    $('#registerAnotherBtn').addEventListener('click', () => {
      resetRegistrationForm();
      switchMode('register');
    });

    // Cek status tagihan (tombol & Enter pada ID atau Email)
    $('#checkStatusBtn').addEventListener('click', checkPaymentStatus);
    ['#lookupId', '#lookupEmail'].forEach((sel) => {
      $(sel).addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          checkPaymentStatus();
        }
      });
      $(sel).addEventListener('input', () => {
        if (state.lookupData) {
          const idV = $('#lookupId').value.trim().toLowerCase();
          const emV = $('#lookupEmail').value.trim().toLowerCase();
          if (idV !== state.lookupData.registrationId.toLowerCase() || emV !== state.lookupData._verifiedEmail) {
            state.lookupData = null;
            $('#lookupStatusCard').classList.add('hidden');
            const dd = $('#subPaymentType');
            dd.disabled = false;
            $('#submitPayBtn').disabled = false;
            Array.from(dd.options).forEach((opt) => {
              opt.disabled = false;
              if (opt.value === 'Uang Registrasi') opt.textContent = 'Uang Registrasi';
              if (opt.value === 'Uang Kegiatan') opt.textContent = 'Uang Kegiatan';
              if (opt.value === 'Registrasi + Uang Kegiatan') opt.textContent = 'Uang Registrasi + Uang Kegiatan';
            });
          }
        }
      });
    });

    setupUploadZone('#regProofFile', '#regUploadZone', '#regUploadEmpty', '#regUploadPreview', '#regProofError', 'regProof');
    setupUploadZone('#subProofFile', '#subUploadZone', '#subUploadEmpty', '#subUploadPreview', '#subProofError', 'subProof');
  }

  // Promo Carousel (gerak otomatis + jeda saat hover)
  function initPromoCarousel() {
    const carousel = $('#promoCarousel');
    const track = $('#promoTrack');
    const dotsWrap = $('#promoDots');
    if (!carousel || !track || !dotsWrap) return;

    const slides = Array.from(track.children);
    let index = 0;
    let timer = null;

    const visibleCount = () => (window.innerWidth <= 600 ? 1 : (window.innerWidth <= 900 ? 2 : 3));
    const maxIndex = () => Math.max(0, slides.length - visibleCount());

    const renderDots = () => {
      const total = maxIndex() + 1;
      dotsWrap.innerHTML = Array.from({ length: total }, (_, i) =>
        `<button type="button" class="promo-dot ${i === index ? 'active' : ''}" data-slide="${i}" aria-label="Slide ${i + 1}"></button>`
      ).join('');
      dotsWrap.querySelectorAll('.promo-dot').forEach((d) => {
        d.addEventListener('click', () => go(Number(d.dataset.slide)));
      });
    };

    const go = (target) => {
      const m = maxIndex();
      index = target > m ? 0 : (target < 0 ? m : target);
      const slideW = slides[0].getBoundingClientRect().width + 18;
      track.style.transform = `translateX(-${index * slideW}px)`;
      dotsWrap.querySelectorAll('.promo-dot').forEach((d, i) => d.classList.toggle('active', i === index));
    };

    const start = () => {
      stop();
      timer = setInterval(() => go(index + 1), 3400);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
    };

    $('#promoPrev').addEventListener('click', () => { go(index - 1); start(); });
    $('#promoNext').addEventListener('click', () => { go(index + 1); start(); });
    carousel.addEventListener('mouseenter', stop);
    carousel.addEventListener('mouseleave', start);
    window.addEventListener('resize', () => { renderDots(); go(Math.min(index, maxIndex())); });

    renderDots();
    go(0);
    start();
  }

  // Facility Showcase (1 frame auto-slider + clickable thumbnails)
  function initFacilityShowcase() {
    const stage = $('#facilityShowcase');
    const mainImg = $('#facilityMainImg');
    const counter = $('#facCounter');
    const thumbsWrap = $('#facilityThumbs');
    if (!stage || !mainImg || !thumbsWrap) return;

    const items = [
      { src: 'assets/facility-1.jpg', label: 'Computer Laboratory' },
      { src: 'assets/facility-2.jpg', label: 'Cafeteria' },
      { src: 'assets/facility-3.jpg', label: 'Marketing Office' },
      { src: 'assets/facility-4.jpg', label: 'Wisdom Hall' },
      { src: 'assets/facility-5.jpg', label: 'Classroom' },
      { src: 'assets/facility-6.jpg', label: 'Gym' },
      { src: 'assets/facility-7.jpg', label: 'Parking Area' },
      { src: 'assets/facility-8.jpg', label: 'Dance Studio' },
      { src: 'assets/facility-9.jpg', label: 'Mini Library' },
    ];

    let idx = 0;
    let timer = null;

    thumbsWrap.innerHTML = items.map((it, i) =>
      `<button type="button" class="fac-thumb ${i === 0 ? 'active' : ''}" data-idx="${i}" title="${it.label}"><img src="${it.src}" alt="${it.label}" loading="lazy" /></button>`
    ).join('');

    const show = (n) => {
      idx = (n + items.length) % items.length;
      mainImg.src = items[idx].src;
      mainImg.alt = items[idx].label;
      if (counter) counter.textContent = `${idx + 1} / ${items.length}`;
      thumbsWrap.querySelectorAll('.fac-thumb').forEach((t, i) => t.classList.toggle('active', i === idx));
    };

    const start = () => {
      stop();
      timer = setInterval(() => show(idx + 1), 3600);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
    };

    $('#facPrev').addEventListener('click', () => { show(idx - 1); start(); });
    $('#facNext').addEventListener('click', () => { show(idx + 1); start(); });
    thumbsWrap.querySelectorAll('.fac-thumb').forEach((t) => {
      t.addEventListener('click', () => { show(Number(t.dataset.idx)); start(); });
    });
    stage.addEventListener('mouseenter', stop);
    stage.addEventListener('mouseleave', start);
    start();
  }

  // Boot
  initConfigUI();
  loadDraft();
  updatePaymentSection();
  updateStandalonePaymentFields();
  bindEvents();
  initPromoCarousel();
  initFacilityShowcase();
  switchMode('home');
  initIntroSplash();
})();
