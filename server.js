import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DEFAULT_CATALOG_PRODUCTS } from './lib/default-catalog.js';
import { runAdminAgent, runClientAgent } from './lib/gemini-bot.js';
import {
  appendOrderToSheet,
  appendTransactionToSheet,
  createUmkmSpreadsheet,
  fullSyncToSheets,
  updateOrderRowInSheet,
  verifyAndEnsureTabs,
} from './lib/sheets-sync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.use(express.json({ limit: '2mb' }));

// Live in-memory bridge shared between Katalog, Rekap Kas, Admin Hub, and Fonnte WA Webhook
const liveBridge = {
  shopName: 'Dapur Nusantara',
  adminPhone: process.env.WHATSAPP_ADMIN_PHONE || '6281234567890',
  products: DEFAULT_CATALOG_PRODUCTS.map((p) => ({ ...p, id: `prod-${p.catalogId}` })),
  orders: [],
  transactions: [],
  nextOrderSeq: 101,
  webhookEvents: [],
  webhookHistories: new Map(),
};

function cleanPhone(raw) {
  return String(raw || '').replace(/[^0-9]/g, '');
}

function getBearerToken(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

async function sendFonnteMessage(target, message) {
  const token = process.env.FONNTE_TOKEN;
  const cleanTarget = String(target || '').trim();
  const cleanMessage = String(message || '').trim();
  if (!token || !cleanTarget || !cleanMessage) {
    return { sent: false, reason: !token ? 'fonnte_token_not_configured' : 'invalid_payload' };
  }
  try {
    const res = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        target: cleanTarget,
        message: cleanMessage,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => null);
    return { sent: res.ok && data?.status !== false, status: res.status };
  } catch (err) {
    console.error('Fonnte outbound send failed:', err?.message || err);
    return { sent: false, reason: 'network_error' };
  }
}

function loadFirebaseClientConfig() {
  let fileCfg = {};
  const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
  try {
    if (fs.existsSync(cfgPath)) {
      fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) || {};
    }
  } catch (err) {
    console.error('Failed to read firebase-applet-config.json:', err?.message || err);
  }
  const merged = {
    projectId: process.env.FIREBASE_PROJECT_ID || fileCfg.projectId || '',
    appId: process.env.FIREBASE_APP_ID || fileCfg.appId || '',
    apiKey: process.env.FIREBASE_API_KEY || fileCfg.apiKey || '',
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || fileCfg.authDomain || '',
    firestoreDatabaseId: process.env.FIREBASE_FIRESTORE_DATABASE_ID || fileCfg.firestoreDatabaseId || '',
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || fileCfg.storageBucket || '',
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || fileCfg.messagingSenderId || '',
    measurementId: process.env.FIREBASE_MEASUREMENT_ID || fileCfg.measurementId || '',
    oAuthClientId: process.env.FIREBASE_OAUTH_CLIENT_ID || fileCfg.oAuthClientId || '',
    recaptchaSiteKey: process.env.FIREBASE_RECAPTCHA_SITE_KEY || fileCfg.recaptchaSiteKey || '',
  };
  if (!merged.apiKey || !merged.projectId || !merged.appId) {
    return null;
  }
  return merged;
}

app.get('/api/firebase-config', (_req, res) => {
  const cfg = loadFirebaseClientConfig();
  if (!cfg) {
    return res.status(503).json({ error: 'Konfigurasi Firebase belum tersedia di server.' });
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json(cfg);
});

// ---------- Shared Store Bridge (Katalog + Rekap Kas + Webhook) ----------
app.get('/api/store/catalog', (_req, res) => {
  res.json({
    shopName: liveBridge.shopName,
    products: liveBridge.products,
  });
});

app.get('/api/store/transactions', (_req, res) => {
  res.json({
    transactions: liveBridge.transactions,
    ordersCount: liveBridge.orders.length,
  });
});

app.post('/api/store/sync-state', (req, res) => {
  const { shopName, adminPhone, products, orders, transactions } = req.body || {};
  if (typeof shopName === 'string' && shopName.trim()) {
    liveBridge.shopName = shopName.trim().slice(0, 100);
  }
  if (typeof adminPhone === 'string' && adminPhone.trim()) {
    liveBridge.adminPhone = cleanPhone(adminPhone);
  }
  if (Array.isArray(products) && products.length > 0) {
    liveBridge.products = products;
  }
  if (Array.isArray(orders)) {
    liveBridge.orders = orders;
    const maxSeq = orders.reduce((max, o) => {
      const m = String(o.orderCode || '').match(/(\d+)$/);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 100);
    liveBridge.nextOrderSeq = Math.max(liveBridge.nextOrderSeq, maxSeq + 1);
  }
  if (Array.isArray(transactions)) {
    liveBridge.transactions = transactions;
  }
  res.json({ ok: true, nextOrderSeq: liveBridge.nextOrderSeq });
});

// ---------- Gemini AI Bot Endpoints ----------
app.post('/api/bot/client-chat', async (req, res) => {
  try {
    const { message, history, products, shopName, customerName, customerPhone, nextOrderSeq } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
    }
    const activeProducts = Array.isArray(products) && products.length > 0 ? products : liveBridge.products;
    const seq = Number(nextOrderSeq) || liveBridge.nextOrderSeq;
    const result = await runClientAgent({
      message,
      history,
      products: activeProducts,
      shopName: shopName || liveBridge.shopName,
      customerName: customerName || 'Pelanggan',
      customerPhone: customerPhone || '6281200001122',
      nextOrderSeq: seq,
      source: 'simulator',
    });

    if (result.actions.some((a) => a.type === 'order_created')) {
      liveBridge.nextOrderSeq = Math.max(liveBridge.nextOrderSeq, seq + 1);
    }

    res.json(result);
  } catch (err) {
    console.error('Client bot error:', err);
    res.status(err.statusCode || 500).json({
      error: err.message || 'Gagal memproses chat pelanggan dengan Gemini AI.',
    });
  }
});

app.post('/api/bot/admin-chat', async (req, res) => {
  try {
    const { message, history, products, orders, transactions, shopName } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Perintah admin tidak boleh kosong.' });
    }
    const result = await runAdminAgent({
      message,
      history,
      products: Array.isArray(products) && products.length > 0 ? products : liveBridge.products,
      orders: Array.isArray(orders) ? orders : liveBridge.orders,
      transactions: Array.isArray(transactions) ? transactions : liveBridge.transactions,
      shopName: shopName || liveBridge.shopName,
    });
    res.json(result);
  } catch (err) {
    console.error('Admin bot error:', err);
    res.status(err.statusCode || 500).json({
      error: err.message || 'Gagal memproses perintah admin dengan Gemini AI.',
    });
  }
});

// ---------- Fonnte WhatsApp Gateway Webhook (POST only, immediate 200 OK) ----------
async function processFonnteWebhookEvent({ eventId, sender, senderPhone, senderName, device, text, isAdminSender, role }) {
  try {
    const historyKey = `${role}:${senderPhone || sender}`;
    const prevHistory = liveBridge.webhookHistories.get(historyKey) || [];

    const result = isAdminSender
      ? await runAdminAgent({
          message: text,
          history: prevHistory,
          products: liveBridge.products,
          orders: liveBridge.orders,
          transactions: liveBridge.transactions,
          shopName: liveBridge.shopName,
        })
      : await runClientAgent({
          message: text,
          history: prevHistory,
          products: liveBridge.products,
          shopName: liveBridge.shopName,
          customerName: senderName,
          customerPhone: senderPhone || sender,
          nextOrderSeq: liveBridge.nextOrderSeq,
          source: 'webhook',
        });

    if (result.actions.some((a) => a.type === 'order_created')) {
      liveBridge.nextOrderSeq += 1;
    }

    liveBridge.webhookHistories.set(historyKey, [
      ...prevHistory.slice(-10),
      { sender: 'user', text },
      { sender: 'bot', text: result.reply },
    ]);

    // Send automatic reply back to sender via Fonnte API
    const outbound = await sendFonnteMessage(sender, result.reply);

    // Notify Admin via Fonnte if a client confirmed an order
    let adminAlert = null;
    const createdOrderAction = result.actions.find((a) => a.type === 'order_created');
    if (createdOrderAction && liveBridge.adminPhone) {
      const o = createdOrderAction.order;
      const alertMsg = `[ORDER BARU ${o.orderCode}]\nPelanggan: ${o.customerName} (${o.customerPhone})\nItem: ${o.itemsSummary}\nTotal: Rp${o.totalAmount.toLocaleString('id-ID')}\nStatus: Menunggu Persetujuan\nBalas "Setujui ${o.orderCode}" untuk konfirmasi & catat ke kas.`;
      adminAlert = await sendFonnteMessage(liveBridge.adminPhone, alertMsg);
    }

    const eventRecord = {
      id: eventId,
      receivedAt: new Date().toISOString(),
      provider: 'fonnte',
      device,
      role,
      senderPhone: senderPhone || sender,
      senderName,
      incomingText: text,
      replyText: result.reply,
      actions: result.actions,
      outboundSent: Boolean(outbound?.sent),
      adminAlertSent: Boolean(adminAlert?.sent),
      acknowledged: false,
    };
    liveBridge.webhookEvents.unshift(eventRecord);
    if (liveBridge.webhookEvents.length > 50) {
      liveBridge.webhookEvents.length = 50;
    }
  } catch (err) {
    console.error('Fonnte webhook async processing error:', err?.message || err);
    const errorRecord = {
      id: eventId,
      receivedAt: new Date().toISOString(),
      provider: 'fonnte',
      device,
      role,
      senderPhone: senderPhone || sender,
      senderName,
      incomingText: text,
      replyText: `[Gagal memproses: ${err?.message || 'Error internal'}]`,
      actions: [],
      outboundSent: false,
      adminAlertSent: false,
      acknowledged: true,
    };
    liveBridge.webhookEvents.unshift(errorRecord);
    if (liveBridge.webhookEvents.length > 50) {
      liveBridge.webhookEvents.length = 50;
    }
  }
}

app.post('/api/webhook/whatsapp', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const rawSender = typeof body.sender === 'string' ? body.sender.trim() : '';
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  const senderName = (typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'Pelanggan WA').slice(0, 80);
  const device = typeof body.device === 'string' ? body.device.trim().slice(0, 40) : '';

  // Ignore empty sender or empty message
  if (!rawSender || !rawMessage) {
    return res.status(200).json({ ok: true, ignored: true, reason: 'missing_sender_or_message' });
  }

  // Ignore WhatsApp group messages (@g.us)
  if (rawSender.toLowerCase().endsWith('@g.us')) {
    return res.status(200).json({ ok: true, ignored: true, reason: 'group_message_ignored' });
  }

  const text = rawMessage.slice(0, 2000);
  const senderPhone = cleanPhone(rawSender);
  const adminDigits = cleanPhone(liveBridge.adminPhone);
  const isAdminSender = Boolean(adminDigits && senderPhone && senderPhone === adminDigits);
  const role = isAdminSender ? 'admin' : 'client';
  const eventId = `wh-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  // Acknowledge Fonnte immediately with 200 OK so Fonnte does not retry
  res.status(200).json({
    ok: true,
    accepted: true,
    eventId,
    role,
  });

  // Process AI reply and send back via Fonnte asynchronously
  setImmediate(() => {
    processFonnteWebhookEvent({
      eventId,
      sender: rawSender,
      senderPhone,
      senderName,
      device,
      text,
      isAdminSender,
      role,
    });
  });
});

app.get('/api/webhook/events', (_req, res) => {
  res.json({
    gateway: 'fonnte',
    adminPhone: liveBridge.adminPhone,
    fonnteConfigured: Boolean(process.env.FONNTE_TOKEN),
    events: liveBridge.webhookEvents,
  });
});

app.post('/api/webhook/events/ack', (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? new Set(req.body.ids) : null;
  if (ids) {
    liveBridge.webhookEvents.forEach((ev) => {
      if (ids.has(ev.id)) ev.acknowledged = true;
    });
  }
  res.json({ ok: true });
});

// ---------- Google Sheets API v4 Proxy Routes (Client Bearer Token Only) ----------
app.post('/api/sheets/create', async (req, res) => {
  const token = getBearerToken(req);
  if (!token) return res.status(401).json({ error: 'Token Google Sheets diperlukan. Silakan Sign in with Google.' });
  try {
    const data = await createUmkmSpreadsheet(token, req.body?.shopName || liveBridge.shopName);
    res.json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/sheets/connect', async (req, res) => {
  const token = getBearerToken(req);
  if (!token) return res.status(401).json({ error: 'Token Google Sheets diperlukan. Silakan Sign in with Google.' });
  const spreadsheetId = String(req.body?.spreadsheetId || '').trim();
  if (!spreadsheetId) return res.status(400).json({ error: 'Spreadsheet ID wajib diisi.' });
  try {
    const data = await verifyAndEnsureTabs(token, spreadsheetId);
    res.json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/sheets/append-order', async (req, res) => {
  const token = getBearerToken(req);
  if (!token) return res.status(401).json({ error: 'Token Google Sheets diperlukan.' });
  const { spreadsheetId, order } = req.body || {};
  if (!spreadsheetId || !order) return res.status(400).json({ error: 'spreadsheetId dan order wajib diisi.' });
  try {
    const data = await appendOrderToSheet(token, spreadsheetId, order);
    res.json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/sheets/update-order', async (req, res) => {
  const token = getBearerToken(req);
  if (!token) return res.status(401).json({ error: 'Token Google Sheets diperlukan.' });
  const { spreadsheetId, order } = req.body || {};
  if (!spreadsheetId || !order) return res.status(400).json({ error: 'spreadsheetId dan order wajib diisi.' });
  try {
    const data = await updateOrderRowInSheet(token, spreadsheetId, order);
    res.json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/sheets/append-transaction', async (req, res) => {
  const token = getBearerToken(req);
  if (!token) return res.status(401).json({ error: 'Token Google Sheets diperlukan.' });
  const { spreadsheetId, transaction } = req.body || {};
  if (!spreadsheetId || !transaction) {
    return res.status(400).json({ error: 'spreadsheetId dan transaction wajib diisi.' });
  }
  try {
    const data = await appendTransactionToSheet(token, spreadsheetId, transaction);
    res.json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/sheets/sync-all', async (req, res) => {
  const token = getBearerToken(req);
  if (!token) return res.status(401).json({ error: 'Token Google Sheets diperlukan.' });
  const { spreadsheetId, orders, transactions, products } = req.body || {};
  if (!spreadsheetId) return res.status(400).json({ error: 'spreadsheetId wajib diisi.' });
  try {
    const data = await fullSyncToSheets(token, spreadsheetId, { orders, transactions, products });
    res.json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Prevent serving server/project internal files directly
const BLOCKED_PATHS = new Set([
  '/server.js',
  '/package.json',
  '/package-lock.json',
  '/metadata.json',
  '/eslint.config.mjs',
  '/firestore.rules',
  '/firebase-blueprint.json',
  '/firebase-applet-config.json',
  '/security_spec.md',
  '/bun.lock',
]);

app.use((req, res, next) => {
  const normalized = path.posix.normalize(req.path);
  if (
    BLOCKED_PATHS.has(normalized) ||
    normalized.startsWith('/node_modules') ||
    normalized.startsWith('/lib') ||
    normalized.startsWith('/.')
  ) {
    return res.status(404).send('Not Found');
  }
  next();
});

app.use(
  express.static(__dirname, {
    index: 'index.html',
    redirect: true,
  })
);

app.listen(PORT, HOST, () => {
  console.log(`Server running at http://${HOST}:${PORT}`);
});
