(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  var rawShop = (params.get('nama') || '').trim();
  var SHOP_NAME = rawShop ? rawShop.slice(0, 60) : 'Dapur Nusantara';

  function getInitials(name) {
    var parts = String(name || 'DN').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'DN';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  var SCENARIOS = {
    client: {
      title: 'Pelanggan pesan produk lewat chat biasa',
      meta: 'Peran: Pelanggan · Balas otomatis 24 jam',
      summary:
        'Bot membalas ramah selayaknya CS UMKM, menginformasikan stok serta harga terbaru, lalu langsung mencatat pesanan dengan status Menunggu begitu pelanggan konfirmasi.',
      headerSub: 'Bot CS Pelanggan · Balas Instan',
      sheetTab: 'Pratinjau baris otomatis di Google Sheets · Tab Orders',
      sheetNote: 'Status: Menunggu ACC',
      sheetCols: ['Kode', 'Pelanggan', 'Pesanan', 'Total', 'Status'],
      sheetRows: [
        {
          cells: ['#ORD-107', 'Rina Wati', '1x Wedang Uwuh', 'Rp28.000', 'Selesai'],
          highlight: false,
        },
        {
          cells: ['#ORD-108', 'Budi Santoso', '2x Kopi Robusta, 1x Sambal Roa', 'Rp134.000', 'Menunggu'],
          highlight: true,
        },
      ],
      quickReplies: [
        'Menu apa saja yang ready?',
        'Pesan 2 Kopi Robusta',
        'Bisa kirim ke Sleman?',
      ],
      messages: [
        {
          from: 'user',
          time: '09:38',
          text: 'Halo kak, Kopi Robusta sama Sambal Roa masih ready hari ini?',
        },
        {
          from: 'bot',
          time: '09:38',
          text:
            'Halo Kak! Masih ready semua ya di ' +
            SHOP_NAME +
            ' 😊\n\n• Kopi Robusta Temanggung (250g) — Rp48.000 (stok 18)\n• Sambal Roa Asap Manado (150g) — Rp38.000 (stok 12)\n\nMau pesan berapa pack Kak? Bisa langsung tulis jumlah dan alamat kirimnya ya.',
        },
        {
          from: 'user',
          time: '09:39',
          text: 'Mau pesan Kopi Robusta 2 sama Sambal Roa 1 ya. Atas nama Budi Santoso, kirim kurir lokal ke Jl. Kaliurang KM 7, bayar transfer BCA.',
        },
        {
          from: 'bot',
          time: '09:39',
          text:
            'Siap Kak Budi, pesanan sudah dicatat otomatis ya!\n\nRingkasan Order #ORD-108\n• 2x Kopi Robusta = Rp96.000\n• 1x Sambal Roa = Rp38.000\nTotal: Rp134.000 (Transfer BCA)\nKirim: Kurir Lokal · Jl. Kaliurang KM 7\nStatus: Menunggu konfirmasi Admin\n\nNotifikasi sudah diteruskan ke Admin kami. Mohon ditunggu sebentar ya Kak.',
        },
      ],
    },
    'admin-acc': {
      title: 'Admin terima notifikasi order, ACC pembayaran & cek omzet',
      meta: 'Peran: Admin Toko · Hak akses khusus nomor Admin',
      summary:
        'Setiap pesanan pelanggan otomatis masuk sebagai notifikasi ke WhatsApp Admin. Admin cukup membalas chat untuk menyetujui order, menandai lunas, atau menanyakan ringkasan omzet.',
      headerSub: 'Mode Admin · Kendali Order & Kas',
      sheetTab: 'Pratinjau pembaruan di Google Sheets · Tab Orders & Kas',
      sheetNote: 'Status: Diproses · Lunas',
      sheetCols: ['Kode', 'Pelanggan', 'Total', 'Pembayaran', 'Status'],
      sheetRows: [
        {
          cells: ['#ORD-107', 'Rina Wati', 'Rp28.000', 'Lunas (QRIS)', 'Selesai'],
          highlight: false,
        },
        {
          cells: ['#ORD-108', 'Budi Santoso', 'Rp134.000', 'Lunas (BCA)', 'Diproses'],
          highlight: true,
        },
      ],
      quickReplies: [
        'Rekap omzet hari ini',
        'Cek pesanan menunggu',
        'Stok produk yang menipis?',
      ],
      messages: [
        {
          from: 'bot',
          time: '09:39',
          sender: 'Notifikasi Order Masuk',
          text:
            'Pesanan Baru #ORD-108\nPelanggan: Budi Santoso\nItem: 2x Kopi Robusta, 1x Sambal Roa\nTotal: Rp134.000 (Transfer BCA)\nStatus Sheet: Menunggu\n\nBalas "ACC #ORD-108" jika pembayaran sudah masuk.',
        },
        {
          from: 'user',
          time: '09:40',
          text: 'ACC #ORD-108 sudah lunas transfer BCA. Sekalian cek rekap omzet hari ini ya.',
        },
        {
          from: 'bot',
          time: '09:40',
          text:
            'Berhasil diperbarui di Google Sheets:\n• #ORD-108 → Diproses (Lunas Transfer BCA)\n• Pemasukan +Rp134.000 tercatat di Tab Kas\n\nRingkasan Hari Ini (' +
            SHOP_NAME +
            '):\n• Total Pemasukan: Rp412.000\n• Total Pengeluaran: Rp95.000\n• Saldo Bersih: Rp317.000\n• Order Aktif: 4 pesanan',
        },
      ],
    },
    'admin-kas': {
      title: 'Admin catat pengeluaran kas & update stok lewat chat',
      meta: 'Peran: Admin Toko · Sinkron Katalog & Kas',
      summary:
        'Tidak perlu buka laptop atau spreadsheet manual. Admin cukup kirim pesan singkat untuk mencatat biaya belanja bahan baku dan memperbarui stok atau harga produk.',
      headerSub: 'Mode Admin · Update Kas & Katalog',
      sheetTab: 'Pratinjau baris baru di Google Sheets · Tab Kas',
      sheetNote: 'Tercatat otomatis',
      sheetCols: ['Tanggal', 'Jenis', 'Kategori', 'Nominal', 'Catatan'],
      sheetRows: [
        {
          cells: ['Hari ini', 'Masuk', 'Penjualan', '+Rp134.000', 'Order #ORD-108 Budi'],
          highlight: false,
        },
        {
          cells: ['Hari ini', 'Keluar', 'Kemasan', '-Rp45.000', 'Beli plastik & stiker (Tunai)'],
          highlight: true,
        },
      ],
      quickReplies: [
        'Catat beli kemasan 45rb tunai',
        'Ubah stok Sambal Roa jadi 25',
        'Cek saldo bersih hari ini',
      ],
      messages: [
        {
          from: 'user',
          time: '14:12',
          text: 'Catat pengeluaran beli plastik kemasan dan stiker 45rb bayar tunai.',
        },
        {
          from: 'bot',
          time: '14:12',
          text:
            'Pengeluaran sudah dicatat ke Tab Kas:\n• Kategori: Kemasan\n• Nominal: Rp45.000 (Tunai)\n• Catatan: Beli plastik kemasan dan stiker\n\nSaldo kas bersih hari ini sekarang Rp272.000.',
        },
        {
          from: 'user',
          time: '14:13',
          text: 'Stok Sambal Roa barusan restock, ubah jadi 25 ya.',
        },
        {
          from: 'bot',
          time: '14:13',
          text:
            'Stok berhasil diperbarui:\n• Sambal Roa Asap Manado: 11 → 25 pcs\n\nKatalog & balasan bot pelanggan otomatis menggunakan stok terbaru.',
        },
      ],
    },
  };

  var activeScenarioKey = 'client';
  var playbackTimers = [];

  var elHeroShop = document.getElementById('hero-shop-name');
  var elAvatar = document.getElementById('wa-avatar');
  var elHeaderName = document.getElementById('wa-header-name');
  var elHeaderSub = document.getElementById('wa-header-sub');
  var elChatCanvas = document.getElementById('wa-chat-canvas');
  var elQuickBar = document.getElementById('wa-quick-bar');
  var elComposer = document.getElementById('wa-composer');
  var elInput = document.getElementById('wa-input');

  var elScenarioTitle = document.getElementById('scenario-title');
  var elScenarioMeta = document.getElementById('scenario-meta');
  var elScenarioSummary = document.getElementById('scenario-summary');
  var elSheetTabLabel = document.getElementById('sheet-tab-label');
  var elSheetSyncNote = document.getElementById('sheet-sync-note');
  var elSheetThead = document.getElementById('sheet-thead');
  var elSheetTbody = document.getElementById('sheet-tbody');

  var scenarioButtons = document.querySelectorAll('[data-scenario]');
  var btnReplayHero = document.getElementById('btn-replay-hero');
  var btnReplayPhone = document.getElementById('btn-replay-phone');

  function clearPlaybackTimers() {
    playbackTimers.forEach(function (id) {
      window.clearTimeout(id);
    });
    playbackTimers = [];
  }

  function currentTimeLabel() {
    var now = new Date();
    var hh = String(now.getHours()).padStart(2, '0');
    var mm = String(now.getMinutes()).padStart(2, '0');
    return hh + ':' + mm;
  }

  function buildCheckIcon() {
    return (
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#34B7F1" stroke-width="2.4" aria-hidden="true">' +
      '<polyline points="2 12 7 17 17 7"/>' +
      '<polyline points="8 12 13 17 22 7"/>' +
      '</svg>'
    );
  }

  function appendMessage(msg) {
    var bubble = document.createElement('div');
    bubble.className = 'wa-msg ' + (msg.from === 'user' ? 'wa-msg-out' : 'wa-msg-in');

    if (msg.sender) {
      var senderEl = document.createElement('div');
      senderEl.className = 'wa-msg-sender';
      senderEl.textContent = msg.sender;
      bubble.appendChild(senderEl);
    }

    var bodyEl = document.createElement('div');
    bodyEl.className = 'wa-msg-body';
    bodyEl.textContent = msg.text;
    bubble.appendChild(bodyEl);

    var metaEl = document.createElement('div');
    metaEl.className = 'wa-msg-meta tabular';
    var timeSpan = document.createElement('span');
    timeSpan.textContent = msg.time || currentTimeLabel();
    metaEl.appendChild(timeSpan);

    if (msg.from === 'user') {
      var checkWrap = document.createElement('span');
      checkWrap.innerHTML = buildCheckIcon();
      metaEl.appendChild(checkWrap);
    }

    bubble.appendChild(metaEl);
    elChatCanvas.appendChild(bubble);
    elChatCanvas.scrollTop = elChatCanvas.scrollHeight;
  }

  function showTyping() {
    removeTyping();
    var typing = document.createElement('div');
    typing.id = 'wa-typing-indicator';
    typing.className = 'wa-typing';
    typing.textContent = 'Bot sedang mengetik...';
    elChatCanvas.appendChild(typing);
    elChatCanvas.scrollTop = elChatCanvas.scrollHeight;
  }

  function removeTyping() {
    var existing = document.getElementById('wa-typing-indicator');
    if (existing) existing.remove();
  }

  function renderSheetPreview(sc) {
    elSheetTabLabel.textContent = sc.sheetTab;
    elSheetSyncNote.textContent = sc.sheetNote;

    elSheetThead.innerHTML = '';
    var headRow = document.createElement('tr');
    sc.sheetCols.forEach(function (col) {
      var th = document.createElement('th');
      th.textContent = col;
      headRow.appendChild(th);
    });
    elSheetThead.appendChild(headRow);

    elSheetTbody.innerHTML = '';
    sc.sheetRows.forEach(function (row) {
      var tr = document.createElement('tr');
      if (row.highlight) tr.className = 'is-highlighted';
      row.cells.forEach(function (val, idx) {
        var td = document.createElement('td');
        if (idx === 0 || val.indexOf('Rp') !== -1) td.className = 'tabular';
        td.textContent = val;
        tr.appendChild(td);
      });
      elSheetTbody.appendChild(tr);
    });
  }

  function renderQuickReplies(sc) {
    elQuickBar.innerHTML = '';
    sc.quickReplies.forEach(function (text) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wa-quick-btn';
      btn.textContent = text;
      btn.addEventListener('click', function () {
        handleSampleUserMessage(text);
      });
      elQuickBar.appendChild(btn);
    });
  }

  function generateScriptedReply(text, mode) {
    var q = String(text || '').toLowerCase();

    if (mode === 'client') {
      if (q.indexOf('menu') !== -1 || q.indexOf('ready') !== -1 || q.indexOf('harga') !== -1) {
        return (
          'Berikut menu favorit yang ready hari ini di ' +
          SHOP_NAME +
          ':\n• Kopi Robusta Temanggung — Rp48.000\n• Sambal Roa Asap Manado — Rp38.000\n• Bumbu Rendang Basah — Rp32.000\n• Wedang Uwuh Rempah — Rp28.000\n\nMau pesan yang mana Kak?'
        );
      }
      if (q.indexOf('ongkir') !== -1 || q.indexOf('kirim') !== -1 || q.indexOf('sleman') !== -1) {
        return 'Untuk pengiriman area Sleman & Yogyakarta bisa pakai Kurir Lokal (estimasi Rp10.000 sampai hari yang sama) atau ekspedisi reguler ke luar kota ya Kak. Mau sekalian dibuatkan pesanan?';
      }
      if (q.indexOf('pesan') !== -1 || q.indexOf('order') !== -1 || q.indexOf('beli') !== -1 || q.indexOf('kopi') !== -1) {
        return 'Siap Kak! Pesanan 2x Kopi Robusta (Rp96.000) sudah kami siapkan draft order #ORD-109. Boleh infokan nama penerima, alamat kirim, dan metode bayar (QRIS / Transfer BCA)?';
      }
      return (
        'Halo Kak, terima kasih sudah menghubungi ' +
        SHOP_NAME +
        '! Bot siap membantu cek menu ready, harga, ongkir, atau langsung mencatat pesanan Kakak ke WhatsApp.'
      );
    }

    if (q.indexOf('omzet') !== -1 || q.indexOf('rekap') !== -1 || q.indexOf('saldo') !== -1) {
      return (
        'Ringkasan Kas ' +
        SHOP_NAME +
        ' Hari Ini:\n• Pemasukan: Rp412.000\n• Pengeluaran: Rp140.000\n• Saldo Bersih: Rp272.000\n\nSemua transaksi sudah sinkron di Google Spreadsheets.'
      );
    }
    if (q.indexOf('menunggu') !== -1 || q.indexOf('pesanan') !== -1 || q.indexOf('order') !== -1) {
      return 'Saat ini ada 1 pesanan berstatus Menunggu:\n• #ORD-108 · Budi Santoso · Rp134.000 (Transfer BCA)\n\nBalas "ACC #ORD-108" untuk menyetujui & mencatat ke kas.';
    }
    if (q.indexOf('stok') !== -1 || q.indexOf('ubah') !== -1 || q.indexOf('menipis') !== -1) {
      return 'Info Stok ' + SHOP_NAME + ':\n• Sambal Roa: 25 pcs (aman)\n• Kopi Robusta: 16 pcs (aman)\n• Bumbu Rendang: 4 pcs (menipis)\n\nBalas "ubah stok [nama produk] jadi [jumlah]" untuk update cepat.';
    }
    if (q.indexOf('catat') !== -1 || q.indexOf('pengeluaran') !== -1 || q.indexOf('beli') !== -1 || q.indexOf('kemasan') !== -1) {
      return 'Siap Admin, contoh transaksi pengeluaran sudah tercatat ke Tab Kas di Google Sheets dan saldo bersih otomatis terbarui.';
    }
    return 'Perintah Admin diterima! Di versi produksi, bot akan langsung memperbarui data Order, Kas, atau Stok di Google Spreadsheets sesuai instruksi chat Admin.';
  }

  function handleSampleUserMessage(rawText) {
    var clean = String(rawText || '').trim();
    if (!clean) return;
    clearPlaybackTimers();
    removeTyping();

    appendMessage({ from: 'user', time: currentTimeLabel(), text: clean });
    showTyping();

    var tid = window.setTimeout(function () {
      removeTyping();
      appendMessage({
        from: 'bot',
        time: currentTimeLabel(),
        text: generateScriptedReply(clean, activeScenarioKey),
      });
    }, 550);
    playbackTimers.push(tid);
  }

  function playScenario(key, animate) {
    var sc = SCENARIOS[key] || SCENARIOS.client;
    activeScenarioKey = key;
    clearPlaybackTimers();

    scenarioButtons.forEach(function (btn) {
      btn.setAttribute('aria-selected', btn.getAttribute('data-scenario') === key ? 'true' : 'false');
    });

    elScenarioTitle.textContent = sc.title;
    elScenarioMeta.textContent = sc.meta;
    elScenarioSummary.textContent = sc.summary;
    elHeaderSub.textContent = sc.headerSub;

    renderSheetPreview(sc);
    renderQuickReplies(sc);

    elChatCanvas.innerHTML = '';
    var divider = document.createElement('div');
    divider.className = 'wa-date-divider';
    divider.textContent = 'Hari Ini';
    elChatCanvas.appendChild(divider);

    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate || reduceMotion) {
      sc.messages.forEach(appendMessage);
      return;
    }

    var delay = 180;
    sc.messages.forEach(function (msg) {
      if (msg.from === 'bot') {
        var typingId = window.setTimeout(function () {
          showTyping();
        }, delay);
        playbackTimers.push(typingId);
        delay += 650;
      }
      var msgId = window.setTimeout(function () {
        removeTyping();
        appendMessage(msg);
      }, delay);
      playbackTimers.push(msgId);
      delay += msg.from === 'user' ? 480 : 620;
    });
  }

  // Initialize shop branding from URL (?nama=...)
  elHeroShop.textContent = SHOP_NAME;
  elHeaderName.textContent = 'Asisten ' + SHOP_NAME;
  elAvatar.textContent = getInitials(SHOP_NAME);

  scenarioButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      playScenario(btn.getAttribute('data-scenario'), true);
    });
  });

  btnReplayHero.addEventListener('click', function () {
    playScenario(activeScenarioKey, true);
  });

  btnReplayPhone.addEventListener('click', function () {
    playScenario(activeScenarioKey, true);
  });

  elComposer.addEventListener('submit', function (e) {
    e.preventDefault();
    var text = elInput.value.trim();
    if (!text) return;
    elInput.value = '';
    handleSampleUserMessage(text);
  });

  // Render initial scenario immediately (animated gently)
  playScenario('client', true);
})();
