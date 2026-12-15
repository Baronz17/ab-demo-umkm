const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export const SHEET_TABS = {
  ORDERS: 'Pesanan',
  TRANSACTIONS: 'Transaksi_Kas',
  PRODUCTS: 'Produk_Katalog',
};

const TAB_HEADERS = {
  [SHEET_TABS.ORDERS]: [
    'Kode Order',
    'Tanggal',
    'Nama Pelanggan',
    'No WhatsApp',
    'Rincian Produk',
    'Total (Rp)',
    'Pengiriman',
    'Alamat',
    'Pembayaran',
    'Status Order',
    'Status Bayar',
    'Catatan',
    'Waktu Sync',
  ],
  [SHEET_TABS.TRANSACTIONS]: [
    'ID Transaksi',
    'Tanggal',
    'Jenis',
    'Kategori',
    'Nominal (Rp)',
    'Metode',
    'Catatan',
    'Ref Order',
  ],
  [SHEET_TABS.PRODUCTS]: [
    'ID Katalog',
    'Nama Produk',
    'Kategori',
    'Harga (Rp)',
    'Stok',
    'Varian',
    'Deskripsi',
  ],
};

async function sheetsFetch(url, accessToken, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const msg = data?.error?.message || `Google Sheets API error (${res.status})`;
    const err = new Error(msg);
    err.statusCode = res.status;
    throw err;
  }
  return data;
}

function parseRowNumberFromRange(updatedRange) {
  if (!updatedRange) return 0;
  const match = String(updatedRange).match(/![A-Z]+(\d+)/);
  return match ? Number(match[1]) : 0;
}

function orderToRow(order) {
  const dateStr = order.createdDate || new Date().toISOString().slice(0, 10);
  return [
    order.orderCode || '',
    dateStr,
    order.customerName || '',
    order.customerPhone || '',
    order.itemsSummary || '',
    Number(order.totalAmount) || 0,
    order.shippingMethod || '',
    order.address || '',
    order.paymentMethod || '',
    order.status || 'Menunggu',
    order.paymentStatus || 'Belum Bayar',
    order.note || '',
    new Date().toISOString(),
  ];
}

function transactionToRow(tx) {
  return [
    tx.id || '',
    tx.date || new Date().toISOString().slice(0, 10),
    tx.type === 'income' ? 'Pemasukan' : 'Pengeluaran',
    tx.category || '',
    Number(tx.amount) || 0,
    tx.method || '',
    tx.note || '',
    tx.orderCode || '',
  ];
}

function productToRow(prod) {
  return [
    Number(prod.catalogId ?? prod.id) || 0,
    prod.name || '',
    prod.category || '',
    Number(prod.price) || 0,
    Number(prod.stock) || 0,
    Array.isArray(prod.variants) ? prod.variants.join(', ') : '',
    prod.description || '',
  ];
}

export async function createUmkmSpreadsheet(accessToken, shopName = 'Dapur Nusantara') {
  const title = `UMKM Bot WA & Rekap Kas - ${shopName}`;
  const created = await sheetsFetch(SHEETS_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: [
        { properties: { title: SHEET_TABS.ORDERS } },
        { properties: { title: SHEET_TABS.TRANSACTIONS } },
        { properties: { title: SHEET_TABS.PRODUCTS } },
      ],
    }),
  });

  const spreadsheetId = created.spreadsheetId;
  await writeHeaders(accessToken, spreadsheetId, Object.values(SHEET_TABS));

  return {
    spreadsheetId,
    spreadsheetTitle: created.properties?.title || title,
    spreadsheetUrl: created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}

async function writeHeaders(accessToken, spreadsheetId, tabNames) {
  const data = tabNames.map((tab) => ({
    range: `'${tab}'!A1`,
    values: [TAB_HEADERS[tab]],
  }));
  await sheetsFetch(`${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data,
    }),
  });
}

export async function verifyAndEnsureTabs(accessToken, spreadsheetId) {
  // Always inspect metadata first instead of assuming default tab names
  const meta = await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`,
    accessToken
  );
  const existingTitles = (meta.sheets || []).map((s) => s.properties?.title).filter(Boolean);
  const missingTabs = Object.values(SHEET_TABS).filter((t) => !existingTitles.includes(t));

  if (missingTabs.length > 0) {
    await sheetsFetch(`${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({
          addSheet: { properties: { title } },
        })),
      }),
    });
    await writeHeaders(accessToken, spreadsheetId, missingTabs);
  }

  return {
    spreadsheetId: meta.spreadsheetId,
    spreadsheetTitle: meta.properties?.title || 'Google Spreadsheet',
    spreadsheetUrl: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    existingTabs: existingTitles,
    createdTabs: missingTabs,
  };
}

export async function appendOrderToSheet(accessToken, spreadsheetId, order) {
  await verifyAndEnsureTabs(accessToken, spreadsheetId);
  const range = encodeURIComponent(`'${SHEET_TABS.ORDERS}'!A:M`);
  const res = await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [orderToRow(order)],
      }),
    }
  );
  return {
    sheetRowNumber: parseRowNumberFromRange(res.updates?.updatedRange),
    updatedRange: res.updates?.updatedRange || '',
  };
}

export async function updateOrderRowInSheet(accessToken, spreadsheetId, order) {
  await verifyAndEnsureTabs(accessToken, spreadsheetId);
  const colRange = encodeURIComponent(`'${SHEET_TABS.ORDERS}'!A:A`);
  const colRes = await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${colRange}`,
    accessToken
  );
  const rows = colRes.values || [];
  let rowIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim().toUpperCase() === String(order.orderCode || '').trim().toUpperCase()) {
      rowIndex = i + 1;
      break;
    }
  }

  if (rowIndex === -1) {
    return appendOrderToSheet(accessToken, spreadsheetId, order);
  }

  const targetRange = encodeURIComponent(`'${SHEET_TABS.ORDERS}'!A${rowIndex}:M${rowIndex}`);
  await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${targetRange}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [orderToRow(order)],
      }),
    }
  );
  return { sheetRowNumber: rowIndex, updated: true };
}

export async function appendTransactionToSheet(accessToken, spreadsheetId, tx) {
  await verifyAndEnsureTabs(accessToken, spreadsheetId);
  const range = encodeURIComponent(`'${SHEET_TABS.TRANSACTIONS}'!A:H`);
  const res = await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [transactionToRow(tx)],
      }),
    }
  );
  return {
    sheetRowNumber: parseRowNumberFromRange(res.updates?.updatedRange),
    updatedRange: res.updates?.updatedRange || '',
  };
}

export async function fullSyncToSheets(accessToken, spreadsheetId, { orders = [], transactions = [], products = [] }) {
  await verifyAndEnsureTabs(accessToken, spreadsheetId);

  await sheetsFetch(`${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      ranges: [
        `'${SHEET_TABS.ORDERS}'!A2:M1000`,
        `'${SHEET_TABS.TRANSACTIONS}'!A2:H1000`,
        `'${SHEET_TABS.PRODUCTS}'!A2:G500`,
      ],
    }),
  });

  const data = [
    {
      range: `'${SHEET_TABS.ORDERS}'!A1`,
      values: [TAB_HEADERS[SHEET_TABS.ORDERS], ...orders.map(orderToRow)],
    },
    {
      range: `'${SHEET_TABS.TRANSACTIONS}'!A1`,
      values: [TAB_HEADERS[SHEET_TABS.TRANSACTIONS], ...transactions.map(transactionToRow)],
    },
    {
      range: `'${SHEET_TABS.PRODUCTS}'!A1`,
      values: [TAB_HEADERS[SHEET_TABS.PRODUCTS], ...products.map(productToRow)],
    },
  ];

  await sheetsFetch(`${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data,
    }),
  });

  return {
    syncedOrders: orders.length,
    syncedTransactions: transactions.length,
    syncedProducts: products.length,
    syncedAt: new Date().toISOString(),
  };
}
