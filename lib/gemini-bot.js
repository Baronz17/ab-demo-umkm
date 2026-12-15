import { GoogleGenAI, Type } from '@google/genai';

const MODEL_NAME = 'gemini-4-hydrogen';

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY belum tersedia di environment server.');
    err.statusCode = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatRp(num) {
  return 'Rp' + Math.round(Number(num) || 0).toLocaleString('id-ID');
}

function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((m) => m && typeof m.text === 'string' && m.text.trim())
    .slice(-14)
    .map((m) => ({
      role: m.sender === 'bot' ? 'model' : 'user',
      parts: [{ text: m.text.trim() }],
    }));
}

function findProduct(products, productId, productName) {
  if (productId != null) {
    const byId = products.find(
      (p) => Number(p.catalogId ?? p.id) === Number(productId) || String(p.id) === String(productId)
    );
    if (byId) return byId;
  }
  if (productName) {
    const q = String(productName).trim().toLowerCase();
    const exact = products.find((p) => p.name.toLowerCase() === q);
    if (exact) return exact;
    const partial = products.find((p) => p.name.toLowerCase().includes(q) || q.includes(p.name.toLowerCase()));
    if (partial) return partial;
    const tokens = q.split(/\s+/).filter((t) => t.length >= 3);
    if (tokens.length > 0) {
      return products.find((p) => {
        const hay = `${p.name} ${p.category} ${p.description}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      });
    }
  }
  return null;
}

const CLIENT_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'create_confirmed_order',
        description:
          'Catat pesanan pelanggan ke sistem dan Google Spreadsheets (status awal Menunggu persetujuan Admin) HANYA setelah pelanggan secara jelas mengonfirmasi produk, jumlah, nama pemesan, metode pengiriman/alamat (bila dikirim), dan metode pembayaran.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            customerName: {
              type: Type.STRING,
              description: 'Nama lengkap atau panggilan pemesan.',
            },
            customerPhone: {
              type: Type.STRING,
              description: 'Nomor WhatsApp pelanggan jika disebutkan, atau default dari profil chat.',
            },
            items: {
              type: Type.ARRAY,
              description: 'Daftar produk yang dipesan.',
              items: {
                type: Type.OBJECT,
                properties: {
                  productId: {
                    type: Type.NUMBER,
                    description: 'ID katalog numerik produk dari daftar katalog.',
                  },
                  productName: {
                    type: Type.STRING,
                    description: 'Nama produk sesuai katalog.',
                  },
                  variant: {
                    type: Type.STRING,
                    description: 'Varian produk yang dipilih pelanggan.',
                  },
                  qty: {
                    type: Type.INTEGER,
                    description: 'Jumlah pesanan (minimal 1).',
                  },
                },
                required: ['productName', 'qty'],
              },
            },
            shippingMethod: {
              type: Type.STRING,
              description: 'Metode pengiriman: Ambil di Toko, Kurir Lokal, atau Ekspedisi.',
            },
            address: {
              type: Type.STRING,
              description: 'Alamat pengiriman (kosongkan atau isi Ambil di Toko jika ambil sendiri).',
            },
            paymentMethod: {
              type: Type.STRING,
              description: 'Metode pembayaran: Transfer Bank, QRIS, COD, atau Tunai.',
            },
            note: {
              type: Type.STRING,
              description: 'Catatan tambahan pelanggan bila ada.',
            },
          },
          required: ['customerName', 'items', 'shippingMethod', 'paymentMethod'],
        },
      },
    ],
  },
];

const ADMIN_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'get_financial_summary',
        description:
          'Ambil ringkasan keuangan aktual: total pemasukan, pengeluaran, saldo bersih, jumlah pesanan Menunggu/Disetujui, serta rincian per metode pembayaran.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            period: {
              type: Type.STRING,
              description: 'Periode ringkasan: all, today, 7d, atau 30d.',
            },
          },
        },
      },
      {
        name: 'update_order_status',
        description:
          'Ubah status pesanan dan/atau konfirmasi pembayaran. Jika status diubah menjadi Disetujui atau pembayaran Lunas, sistem otomatis mencatat pemasukan ke kas, mengurangi stok, dan memperbarui status di Google Spreadsheets dari Menunggu menjadi Disetujui.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            orderCode: {
              type: Type.STRING,
              description: 'Kode pesanan, misalnya ORD-101. Jika admin menyebut "order terbaru" atau "order terakhir", isi dengan kode order terbaru yang berstatus Menunggu.',
            },
            status: {
              type: Type.STRING,
              description: 'Status baru: Menunggu, Disetujui, Diproses, Selesai, atau Dibatalkan.',
            },
            paymentStatus: {
              type: Type.STRING,
              description: 'Status pembayaran: Belum Bayar atau Lunas.',
            },
            paymentMethod: {
              type: Type.STRING,
              description: 'Metode pembayaran jika dikonfirmasi atau diubah admin (QRIS, Transfer Bank, Tunai, COD).',
            },
          },
          required: ['orderCode', 'status'],
        },
      },
      {
        name: 'add_transaction',
        description: 'Catat transaksi kas baru (pemasukan atau pengeluaran) ke pembukuan dan Google Spreadsheets.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            type: {
              type: Type.STRING,
              description: 'income untuk pemasukan, expense untuk pengeluaran.',
            },
            amount: {
              type: Type.NUMBER,
              description: 'Nominal transaksi dalam Rupiah (angka positif).',
            },
            category: {
              type: Type.STRING,
              description: 'Kategori transaksi, misal Penjualan, Bahan Baku, Kemasan, Ongkir, Operasional.',
            },
            method: {
              type: Type.STRING,
              description: 'Metode pembayaran: Tunai, Transfer Bank, QRIS, E-Wallet.',
            },
            note: {
              type: Type.STRING,
              description: 'Keterangan singkat transaksi.',
            },
            date: {
              type: Type.STRING,
              description: 'Tanggal format YYYY-MM-DD (kosongkan untuk hari ini).',
            },
          },
          required: ['type', 'amount', 'note'],
        },
      },
      {
        name: 'edit_transaction',
        description: 'Ubah nominal, kategori, metode, tipe, atau catatan dari transaksi kas yang sudah ada.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            transactionId: {
              type: Type.STRING,
              description: 'ID transaksi jika diketahui.',
            },
            matchKeyword: {
              type: Type.STRING,
              description: 'Kata kunci catatan/kategori atau "terakhir" untuk mencari transaksi yang dimaksud.',
            },
            amount: {
              type: Type.NUMBER,
              description: 'Nominal baru dalam Rupiah (opsional).',
            },
            category: {
              type: Type.STRING,
              description: 'Kategori baru (opsional).',
            },
            method: {
              type: Type.STRING,
              description: 'Metode baru (opsional).',
            },
            note: {
              type: Type.STRING,
              description: 'Catatan baru (opsional).',
            },
            type: {
              type: Type.STRING,
              description: 'Tipe baru: income atau expense (opsional).',
            },
          },
        },
      },
      {
        name: 'delete_transaction',
        description:
          'Hapus data transaksi kas. Set confirmed=false bila admin baru pertama kali meminta hapus agar bot menanyakan konfirmasi dulu; set confirmed=true hanya jika admin sudah mengonfirmasi secara eksplisit.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            transactionId: {
              type: Type.STRING,
              description: 'ID transaksi yang akan dihapus.',
            },
            matchKeyword: {
              type: Type.STRING,
              description: 'Kata kunci catatan/kategori atau "terakhir".',
            },
            confirmed: {
              type: Type.BOOLEAN,
              description: 'true hanya jika admin sudah mengonfirmasi penghapusan.',
            },
          },
        },
      },
      {
        name: 'update_product_stock_price',
        description: 'Ubah stok dan/atau harga jual produk pada katalog UMKM.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            productId: {
              type: Type.NUMBER,
              description: 'ID katalog produk jika diketahui.',
            },
            productName: {
              type: Type.STRING,
              description: 'Nama produk yang ingin diubah.',
            },
            newPrice: {
              type: Type.NUMBER,
              description: 'Harga baru dalam Rupiah (opsional).',
            },
            newStock: {
              type: Type.NUMBER,
              description: 'Jumlah stok baru (opsional).',
            },
          },
          required: ['productName'],
        },
      },
    ],
  },
];

function buildCatalogContext(products) {
  return products
    .map(
      (p) =>
        `- [ID:${p.catalogId ?? p.id}] ${p.name} | Kategori: ${p.category} | Harga: ${formatRp(p.price)} | Stok: ${p.stock} pcs | Varian: ${(p.variants || []).join(', ')} | Info: ${p.description}`
    )
    .join('\n');
}

export async function runClientAgent({
  message,
  history = [],
  products = [],
  shopName = 'Dapur Nusantara',
  customerName = 'Kakak',
  customerPhone = '6281200001122',
  nextOrderSeq = 101,
  source = 'simulator',
}) {
  const ai = getAiClient();
  const catalogContext = buildCatalogContext(products);

  const systemInstruction = `Kamu adalah CS WhatsApp resmi dari "${shopName}", UMKM kuliner & kerajinan lokal Indonesia.
Gaya bahasa WAJIB:
- Ramah, hangat, luwes, sopan, dan friendly khas CS UMKM manusia asli (panggil pelanggan dengan "Kak", bahasa Indonesia natural sehari-hari, tidak kaku seperti robot/menu angka).
- Jawab singkat, jelas, nyaman dibaca di chat WhatsApp (maksimal 2-4 kalimat pendek atau poin ringkas).
- Gunakan HANYA data katalog produk, harga, varian, dan stok di bawah ini. Jangan pernah mengarang produk atau harga.
- Jika stok produk 0, sampaikan dengan sopan bahwa stok sedang habis dan tawarkan produk lain yang tersedia.
- Alur pemesanan: bantu pelanggan memilih produk & varian. Jika pelanggan ingin memesan, pastikan info berikut lengkap sebelum memanggil tool \`create_confirmed_order\`:
  1. Produk, varian, dan jumlah (qty)
  2. Nama pemesan (jika pelanggan belum menyebutkan nama, boleh tanyakan singkat atau gunakan nama yang sudah diberikan)
  3. Pengiriman (Ambil di Toko / Kurir Lokal / Ekspedisi + alamat jika dikirim)
  4. Metode bayar (Transfer Bank / QRIS / COD / Tunai)
- Begitu pelanggan mengonfirmasi detail pesanan dan setuju memesan, LANGSUNG panggil \`create_confirmed_order\`.
- Setelah order berhasil dicatat, sampaikan nomor pesanan, ringkasan total estimasi, dan jelaskan dengan hangat bahwa pesanan sudah diteruskan ke Admin untuk dicek & dikonfirmasi (status awal Menunggu).

KATALOG PRODUK LIVE SAAT INI:
${catalogContext}

Profil pengirim saat ini: Nama default "${customerName}", Nomor WA "${customerPhone}".`;

  const contents = [
    ...normalizeHistory(history),
    { role: 'user', parts: [{ text: String(message || '').trim() }] },
  ];

  const response1 = await ai.models.generateContent({
    model: MODEL_NAME,
    contents,
    config: {
      systemInstruction,
      tools: CLIENT_TOOLS,
    },
  });

  const functionCalls = response1.functionCalls;
  const actions = [];

  if (!functionCalls || functionCalls.length === 0) {
    return {
      reply: (response1.text || 'Halo Kak! Ada yang bisa kami bantu hari ini?').trim(),
      actions,
    };
  }

  const previousContent = response1.candidates?.[0]?.content;
  const functionResponses = [];

  for (const fc of functionCalls) {
    if (fc.name === 'create_confirmed_order') {
      const args = fc.args || {};
      const rawItems = Array.isArray(args.items) ? args.items : [];
      const resolvedItems = [];
      const errors = [];

      for (const item of rawItems) {
        const prod = findProduct(products, item.productId, item.productName);
        if (!prod) {
          errors.push(`Produk "${item.productName || item.productId}" tidak ditemukan di katalog.`);
          continue;
        }
        const qty = Math.max(1, Math.round(Number(item.qty) || 1));
        if (typeof prod.stock === 'number' && prod.stock < qty) {
          errors.push(`Stok ${prod.name} tersisa ${prod.stock} pcs, tidak cukup untuk ${qty} pcs.`);
          continue;
        }
        const variant = item.variant && String(item.variant).trim()
          ? String(item.variant).trim()
          : (prod.variants && prod.variants[0]) || 'Standard';
        resolvedItems.push({
          productId: prod.id || String(prod.catalogId),
          catalogId: Number(prod.catalogId ?? prod.id),
          productName: prod.name,
          variant,
          qty,
          unitPrice: Number(prod.price) || 0,
          subtotal: (Number(prod.price) || 0) * qty,
        });
      }

      if (errors.length > 0 || resolvedItems.length === 0) {
        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: {
              ok: false,
              error: errors.join(' ') || 'Item pesanan belum valid.',
            },
          },
        });
      } else {
        const totalAmount = resolvedItems.reduce((sum, i) => sum + i.subtotal, 0);
        const orderCode = `ORD-${String(nextOrderSeq + actions.length).padStart(3, '0')}`;
        const itemsSummary = resolvedItems
          .map((i) => `${i.productName} (${i.variant}) x${i.qty}`)
          .join('; ');

        const orderPayload = {
          orderCode,
          customerName: String(args.customerName || customerName || 'Pelanggan WA').slice(0, 120),
          customerPhone: String(args.customerPhone || customerPhone || '').slice(0, 40),
          items: resolvedItems,
          itemsSummary: itemsSummary.slice(0, 600),
          totalAmount,
          shippingMethod: String(args.shippingMethod || 'Kurir Lokal').slice(0, 80),
          address: String(args.address || (args.shippingMethod === 'Ambil di Toko' ? 'Ambil di Toko' : '')).slice(0, 300),
          paymentMethod: String(args.paymentMethod || 'Transfer Bank').slice(0, 80),
          status: 'Menunggu',
          paymentStatus: 'Belum Bayar',
          note: String(args.note || '').slice(0, 300),
          source,
          createdDate: todayIso(),
        };

        actions.push({ type: 'order_created', order: orderPayload });

        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: {
              ok: true,
              orderCode,
              totalAmountFormatted: formatRp(totalAmount),
              status: 'Menunggu',
              itemsSummary,
              message:
                'Order berhasil dicatat dengan status Menunggu, notifikasi dikirim ke Admin, dan siap disinkronkan ke Google Spreadsheets.',
            },
          },
        });
      }
    }
  }

  const response2 = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: [
      ...contents,
      previousContent,
      { role: 'user', parts: functionResponses },
    ],
    config: {
      systemInstruction,
      tools: CLIENT_TOOLS,
    },
  });

  return {
    reply: (response2.text || 'Pesanan Kakak sudah kami catat dan diteruskan ke Admin ya!').trim(),
    actions,
  };
}

function computeSummary(transactions, orders, period = 'all') {
  const now = new Date();
  const today = todayIso();
  const filteredTx = transactions.filter((tx) => {
    if (period === 'today') return tx.date === today;
    if (period === '7d' || period === '30d') {
      const days = period === '7d' ? 7 : 30;
      const d = new Date(`${tx.date}T00:00:00`);
      const diffDays = (now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24);
      return !Number.isNaN(diffDays) && diffDays >= -1 && diffDays <= days;
    }
    return true;
  });

  let income = 0;
  let expense = 0;
  const byMethod = {};
  for (const tx of filteredTx) {
    const amt = Number(tx.amount) || 0;
    if (tx.type === 'income') {
      income += amt;
      const m = tx.method || 'Lainnya';
      byMethod[m] = (byMethod[m] || 0) + amt;
    } else {
      expense += amt;
    }
  }
  const orderStats = { Menunggu: 0, Disetujui: 0, Diproses: 0, Selesai: 0, Dibatalkan: 0 };
  for (const o of orders) {
    if (orderStats[o.status] != null) orderStats[o.status] += 1;
  }

  return {
    period,
    transactionCount: filteredTx.length,
    income,
    expense,
    netBalance: income - expense,
    incomeFormatted: formatRp(income),
    expenseFormatted: formatRp(expense),
    netBalanceFormatted: `${income - expense < 0 ? '-' : ''}${formatRp(Math.abs(income - expense))}`,
    byMethod,
    orderStats,
  };
}

function findTransaction(transactions, transactionId, matchKeyword) {
  if (transactionId) {
    const byId = transactions.find((t) => String(t.id) === String(transactionId));
    if (byId) return byId;
  }
  const q = String(matchKeyword || '').trim().toLowerCase();
  if (!q || q === 'terakhir' || q === 'terbaru' || q === 'latest') {
    return transactions[0] || null;
  }
  return (
    transactions.find((t) =>
      `${t.note || ''} ${t.category || ''} ${t.method || ''} ${t.orderCode || ''}`.toLowerCase().includes(q)
    ) || null
  );
}

export async function runAdminAgent({
  message,
  history = [],
  products = [],
  orders = [],
  transactions = [],
  shopName = 'Dapur Nusantara',
}) {
  const ai = getAiClient();
  const catalogContext = buildCatalogContext(products);
  const recentOrdersContext =
    orders.length === 0
      ? '(Belum ada pesanan)'
      : orders
          .slice(0, 15)
          .map(
            (o) =>
              `- ${o.orderCode} | ${o.customerName} | ${o.itemsSummary} | Total: ${formatRp(o.totalAmount)} | Status: ${o.status} | Bayar: ${o.paymentStatus} (${o.paymentMethod})`
          )
          .join('\n');

  const recentTxContext =
    transactions.length === 0
      ? '(Belum ada transaksi kas)'
      : transactions
          .slice(0, 15)
          .map(
            (t) =>
              `- [ID:${t.id}] ${t.date} | ${t.type === 'income' ? 'Pemasukan' : 'Pengeluaran'} ${formatRp(t.amount)} | ${t.category} | ${t.method} | ${t.note}`
          )
          .join('\n');

  const systemInstruction = `Kamu adalah Asisten Operasional & Keuangan WhatsApp untuk ADMIN toko "${shopName}".
Tugasmu membantu Admin mengendalikan:
1. Status pesanan & konfirmasi pembayaran (gunakan \`update_order_status\`). Bila admin menyetujui order (mis. "acc", "setujui", "lunas"), set status="Disetujui" dan paymentStatus="Lunas".
2. Pencatatan, edit, dan hapus transaksi kas (gunakan \`add_transaction\`, \`edit_transaction\`, \`delete_transaction\`). Untuk \`delete_transaction\`, jika Admin baru pertama kali minta hapus tanpa kata konfirmasi, panggil dengan \`confirmed: false\` agar bot meminta konfirmasi dulu.
3. Ringkasan omzet, pemasukan, pengeluaran, saldo bersih, dan status pesanan (gunakan \`get_financial_summary\`).
4. Pengelolaan stok dan harga produk katalog (gunakan \`update_product_stock_price\`).

Gaya bahasa: Sigap, ringkas, profesional namun akrab, pakai Bahasa Indonesia yang jelas dan rapi dengan nominal format Rupiah.

DATA PESANAN TERKINI:
${recentOrdersContext}

DATA TRANSAKSI KAS TERKINI:
${recentTxContext}

DATA PRODUK KATALOG:
${catalogContext}

Tanggal hari ini: ${todayIso()}.`;

  const contents = [
    ...normalizeHistory(history),
    { role: 'user', parts: [{ text: String(message || '').trim() }] },
  ];

  const response1 = await ai.models.generateContent({
    model: MODEL_NAME,
    contents,
    config: {
      systemInstruction,
      tools: ADMIN_TOOLS,
    },
  });

  const functionCalls = response1.functionCalls;
  const actions = [];

  if (!functionCalls || functionCalls.length === 0) {
    return {
      reply: (response1.text || 'Siap Admin! Ada data pesanan, kas, atau katalog yang ingin dicek atau diperbarui?').trim(),
      actions,
    };
  }

  const previousContent = response1.candidates?.[0]?.content;
  const functionResponses = [];

  for (const fc of functionCalls) {
    const args = fc.args || {};

    if (fc.name === 'get_financial_summary') {
      const summary = computeSummary(transactions, orders, args.period || 'all');
      functionResponses.push({
        functionResponse: {
          id: fc.id,
          name: fc.name,
          response: { ok: true, summary },
        },
      });
    } else if (fc.name === 'update_order_status') {
      let targetCode = String(args.orderCode || '').trim().toUpperCase();
      let targetOrder = orders.find((o) => o.orderCode.toUpperCase() === targetCode);
      if (!targetOrder && (targetCode.includes('TERBARU') || targetCode.includes('TERAKHIR') || !targetCode)) {
        targetOrder = orders.find((o) => o.status === 'Menunggu') || orders[0];
      }
      if (!targetOrder) {
        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: { ok: false, error: `Pesanan "${args.orderCode}" tidak ditemukan.` },
          },
        });
      } else {
        const allowedStatuses = ['Menunggu', 'Disetujui', 'Diproses', 'Selesai', 'Dibatalkan'];
        const newStatus = allowedStatuses.includes(args.status) ? args.status : 'Disetujui';
        const newPaymentStatus =
          args.paymentStatus === 'Lunas' || args.paymentStatus === 'Belum Bayar'
            ? args.paymentStatus
            : newStatus === 'Disetujui' || newStatus === 'Selesai'
              ? 'Lunas'
              : targetOrder.paymentStatus;
        const newPaymentMethod = args.paymentMethod || targetOrder.paymentMethod;

        actions.push({
          type: 'order_updated',
          orderId: targetOrder.id,
          orderCode: targetOrder.orderCode,
          status: newStatus,
          paymentStatus: newPaymentStatus,
          paymentMethod: newPaymentMethod,
          wasPending: targetOrder.status === 'Menunggu',
        });

        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: {
              ok: true,
              orderCode: targetOrder.orderCode,
              customerName: targetOrder.customerName,
              totalAmountFormatted: formatRp(targetOrder.totalAmount),
              status: newStatus,
              paymentStatus: newPaymentStatus,
              paymentMethod: newPaymentMethod,
              loggedToCashbook: targetOrder.status === 'Menunggu' && newStatus === 'Disetujui',
            },
          },
        });
      }
    } else if (fc.name === 'add_transaction') {
      const amount = Math.round(Number(args.amount) || 0);
      if (amount <= 0) {
        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: { ok: false, error: 'Nominal transaksi harus lebih dari Rp0.' },
          },
        });
      } else {
        const type = args.type === 'expense' ? 'expense' : 'income';
        const tx = {
          date: args.date && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(args.date) ? args.date : todayIso(),
          type,
          category: String(args.category || (type === 'income' ? 'Penjualan' : 'Operasional')).slice(0, 80),
          amount,
          method: String(args.method || 'Tunai').slice(0, 60),
          note: String(args.note || 'Catatan Admin WA').slice(0, 300),
          orderCode: '',
        };
        actions.push({ type: 'transaction_added', transaction: tx });
        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: { ok: true, transaction: tx, amountFormatted: formatRp(amount) },
          },
        });
      }
    } else if (fc.name === 'edit_transaction') {
      const target = findTransaction(transactions, args.transactionId, args.matchKeyword);
      if (!target) {
        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: { ok: false, error: 'Transaksi yang ingin diubah tidak ditemukan.' },
          },
        });
      } else {
        const patch = {};
        if (args.amount != null && Number(args.amount) > 0) patch.amount = Math.round(Number(args.amount));
        if (args.category) patch.category = String(args.category).slice(0, 80);
        if (args.method) patch.method = String(args.method).slice(0, 60);
        if (args.note) patch.note = String(args.note).slice(0, 300);
        if (args.type === 'income' || args.type === 'expense') patch.type = args.type;

        actions.push({
          type: 'transaction_edited',
          transactionId: target.id,
          patch,
        });
        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: {
              ok: true,
              transactionId: target.id,
              previousNote: target.note,
              previousAmount: formatRp(target.amount),
              updated: patch,
            },
          },
        });
      }
    } else if (fc.name === 'delete_transaction') {
      const target = findTransaction(transactions, args.transactionId, args.matchKeyword);
      if (!target) {
        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: { ok: false, error: 'Transaksi yang ingin dihapus tidak ditemukan.' },
          },
        });
      } else if (!args.confirmed) {
        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: {
              ok: false,
              needsConfirmation: true,
              targetTransaction: {
                id: target.id,
                date: target.date,
                type: target.type,
                amountFormatted: formatRp(target.amount),
                note: target.note,
              },
              message: 'Minta konfirmasi eksplisit kepada Admin sebelum menghapus transaksi ini.',
            },
          },
        });
      } else {
        actions.push({
          type: 'transaction_deleted',
          transactionId: target.id,
          note: target.note,
          amount: target.amount,
        });
        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: {
              ok: true,
              deletedId: target.id,
              deletedNote: target.note,
              deletedAmount: formatRp(target.amount),
            },
          },
        });
      }
    } else if (fc.name === 'update_product_stock_price') {
      const prod = findProduct(products, args.productId, args.productName);
      if (!prod) {
        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: { ok: false, error: `Produk "${args.productName}" tidak ditemukan di katalog.` },
          },
        });
      } else {
        const patch = {};
        if (args.newPrice != null && Number(args.newPrice) >= 0) {
          patch.price = Math.round(Number(args.newPrice));
        }
        if (args.newStock != null && Number(args.newStock) >= 0) {
          patch.stock = Math.round(Number(args.newStock));
        }
        actions.push({
          type: 'product_updated',
          productId: prod.id,
          catalogId: prod.catalogId,
          productName: prod.name,
          patch,
        });
        functionResponses.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: {
              ok: true,
              productName: prod.name,
              newPriceFormatted: patch.price != null ? formatRp(patch.price) : formatRp(prod.price),
              newStock: patch.stock != null ? patch.stock : prod.stock,
            },
          },
        });
      }
    }
  }

  const response2 = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: [
      ...contents,
      previousContent,
      { role: 'user', parts: functionResponses },
    ],
    config: {
      systemInstruction,
      tools: ADMIN_TOOLS,
    },
  });

  return {
    reply: (response2.text || 'Perubahan sudah diproses, Admin.').trim(),
    actions,
  };
}
