import {
  clearAccessToken,
  createChatMessageDoc,
  createNotificationDoc,
  createOrderDoc,
  createProductDoc,
  createTransactionDoc,
  deleteTransactionDoc,
  getAccessToken,
  getBotSettingsDoc,
  googleSignIn,
  initAuth,
  listOwnedCollection,
  logout,
  saveBotSettingsDoc,
  updateNotificationDoc,
  updateOrderDoc,
  updateProductDoc,
  updateTransactionDoc,
} from './firebase-client.js';

const state = {
  isCheckingAuth: true,
  needsAuth: true,
  user: null,
  accessToken: null,
  activeView: 'simulator',
  mobileChatTab: 'client',
  orderFilter: 'Semua',
  orderSearch: '',
  settings: null,
  products: [],
  orders: [],
  transactions: [],
  notifications: [],
  chatMessages: [],
  syncLogs: [],
  webhookEvents: [],
  editingTxId: null,
  confirmAction: null,
  clientSending: false,
  adminSending: false,
  sheetsBusy: false,
};

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatRp(num) {
  return 'Rp' + Math.round(Number(num) || 0).toLocaleString('id-ID');
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatShortTime(ts) {
  const d = ts && typeof ts.toDate === 'function' ? ts.toDate() : ts ? new Date(ts) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

let toastTimer = null;
function showToast(msg, isError = false) {
  const el = $('app-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('is-error', Boolean(isError));
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 3200);
}

function addSyncLog(message, status = 'ok') {
  state.syncLogs.unshift({
    time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    message,
    status,
  });
  if (state.syncLogs.length > 20) state.syncLogs.length = 20;
  renderSheetsPanel();
}

function getNextOrderSeq() {
  const maxSeq = state.orders.reduce((max, o) => {
    const m = String(o.orderCode || '').match(/(\d+)$/);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 100);
  return maxSeq + 1;
}

// ---------- Confirmation Modal (Mandatory for Destructive & Sheets Overwrite Ops) ----------
function openConfirmModal({ title, body, confirmLabel = 'Ya, Lanjutkan', danger = false, onConfirm }) {
  state.confirmAction = onConfirm;
  $('confirm-modal-title').textContent = title;
  $('confirm-modal-body').textContent = body;
  const okBtn = $('btn-confirm-ok');
  okBtn.textContent = confirmLabel;
  okBtn.classList.toggle('btn-danger', Boolean(danger));
  okBtn.classList.toggle('btn-primary', !danger);
  $('confirm-modal').classList.add('open');
  okBtn.focus();
}

function closeConfirmModal() {
  $('confirm-modal').classList.remove('open');
  state.confirmAction = null;
}

// ---------- Push Live State to Express Bridge (for Katalog, Rekap Kas & WA Webhook) ----------
async function syncServerBridge() {
  try {
    await fetch('/api/store/sync-state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shopName: state.settings?.shopName || 'Dapur Nusantara',
        adminPhone: state.settings?.adminPhone || '6281234567890',
        products: state.products,
        orders: state.orders,
        transactions: state.transactions,
      }),
    });
  } catch (err) {
    console.warn('Bridge sync skipped:', err);
  }
}

// ---------- Google Sheets API Helpers ----------
async function callSheetsEndpoint(endpoint, body) {
  const token = state.accessToken || getAccessToken();
  if (!token) {
    const err = new Error('Sesi token Google Sheets belum aktif. Klik "Hubungkan Ulang Google" untuk otorisasi.');
    err.code = 'NO_TOKEN';
    throw err;
  }
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    clearAccessToken();
    state.accessToken = null;
    renderSheetsPanel();
    const err = new Error('Token Google Sheets kedaluwarsa (401). Silakan masuk ulang dengan Google.');
    err.code = 'TOKEN_EXPIRED';
    throw err;
  }
  if (!res.ok) {
    throw new Error(data.error || `Gagal sinkronisasi Google Sheets (${res.status})`);
  }
  return data;
}

async function autoSyncOrderAppend(order) {
  if (!state.settings?.spreadsheetId || !state.settings?.autoSyncSheets) return false;
  if (!state.accessToken) {
    addSyncLog(`Order ${order.orderCode} menunggu token Google Sheets untuk disinkronkan.`, 'warn');
    return false;
  }
  try {
    const res = await callSheetsEndpoint('/api/sheets/append-order', {
      spreadsheetId: state.settings.spreadsheetId,
      order,
    });
    await updateOrderDoc(order.id, {
      sheetRowNumber: res.sheetRowNumber || 0,
      syncedToSheet: true,
    });
    const local = state.orders.find((o) => o.id === order.id);
    if (local) {
      local.sheetRowNumber = res.sheetRowNumber || 0;
      local.syncedToSheet = true;
    }
    addSyncLog(`Order ${order.orderCode} otomatis masuk ke Google Sheets (status: Menunggu, baris ${res.sheetRowNumber || '-'}).`, 'ok');
    return true;
  } catch (err) {
    addSyncLog(`Gagal sync ${order.orderCode} ke Sheets: ${err.message}`, 'err');
    return false;
  }
}

async function autoSyncOrderUpdate(order) {
  if (!state.settings?.spreadsheetId || !state.settings?.autoSyncSheets || !state.accessToken) return false;
  try {
    const res = await callSheetsEndpoint('/api/sheets/update-order', {
      spreadsheetId: state.settings.spreadsheetId,
      order,
    });
    await updateOrderDoc(order.id, {
      sheetRowNumber: res.sheetRowNumber || order.sheetRowNumber || 0,
      syncedToSheet: true,
    });
    const local = state.orders.find((o) => o.id === order.id);
    if (local) {
      local.sheetRowNumber = res.sheetRowNumber || local.sheetRowNumber || 0;
      local.syncedToSheet = true;
    }
    addSyncLog(`Status ${order.orderCode} diperbarui di Google Sheets menjadi ${order.status} (${order.paymentStatus}).`, 'ok');
    return true;
  } catch (err) {
    addSyncLog(`Gagal update ${order.orderCode} di Sheets: ${err.message}`, 'err');
    return false;
  }
}

async function autoSyncTransactionAppend(tx) {
  if (!state.settings?.spreadsheetId || !state.settings?.autoSyncSheets || !state.accessToken) return false;
  try {
    const res = await callSheetsEndpoint('/api/sheets/append-transaction', {
      spreadsheetId: state.settings.spreadsheetId,
      transaction: tx,
    });
    await updateTransactionDoc(tx.id, { sheetRowNumber: res.sheetRowNumber || 0 });
    const local = state.transactions.find((t) => t.id === tx.id);
    if (local) local.sheetRowNumber = res.sheetRowNumber || 0;
    addSyncLog(`Transaksi ${tx.type === 'income' ? '+' : '-'}${formatRp(tx.amount)} (${tx.note}) tercatat di tab Transaksi_Kas.`, 'ok');
    return true;
  } catch (err) {
    addSyncLog(`Gagal sync transaksi ke Sheets: ${err.message}`, 'err');
    return false;
  }
}

// ---------- Core Business Actions (Triggered by Bot AI or Admin Panel) ----------
async function handleOrderCreated(orderPayload) {
  const uid = state.user.uid;
  const savedOrder = await createOrderDoc(uid, {
    ...orderPayload,
    syncedToSheet: false,
    sheetRowNumber: 0,
  });
  state.orders.unshift(savedOrder);

  // Create Admin Notification
  const notif = await createNotificationDoc(uid, {
    orderCode: savedOrder.orderCode,
    title: `Pesanan Baru ${savedOrder.orderCode} — ${savedOrder.customerName}`,
    summary: `${savedOrder.itemsSummary} · Total ${formatRp(savedOrder.totalAmount)} · ${savedOrder.paymentMethod} (${savedOrder.shippingMethod})`,
    isRead: false,
    actionStatus: 'pending',
  });
  state.notifications.unshift(notif);

  // Post instant alert inside Admin Chat stream
  const alertText = `Notifikasi Order Baru (${savedOrder.orderCode})\nPelanggan: ${savedOrder.customerName} (${savedOrder.customerPhone || '-'})\nItem: ${savedOrder.itemsSummary}\nTotal: ${formatRp(savedOrder.totalAmount)} · ${savedOrder.paymentMethod}\nStatus di sistem & Sheets: Menunggu persetujuan Admin.\nKetik "Setujui ${savedOrder.orderCode}" atau klik Setujui di Antrean Order.`;
  const sysMsg = await createChatMessageDoc(uid, {
    channel: 'admin',
    sender: 'system',
    text: alertText,
    actionBadge: `Order Baru ${savedOrder.orderCode} · Menunggu`,
  });
  state.chatMessages.push(sysMsg);

  // Auto-append to Google Spreadsheets with status "Menunggu"
  const synced = await autoSyncOrderAppend(savedOrder);

  await syncServerBridge();
  renderAll();
  showToast(
    synced
      ? `Order ${savedOrder.orderCode} masuk ke Google Sheets (Menunggu) & Admin dinotifikasi.`
      : `Order ${savedOrder.orderCode} tercatat (Menunggu) & notifikasi dikirim ke Admin.`
  );
}

async function handleOrderStatusChange(orderId, { status, paymentStatus, paymentMethod }) {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return;
  const wasPending = order.status === 'Menunggu';
  const nextStatus = status || order.status;
  const nextPayStatus = paymentStatus || (nextStatus === 'Disetujui' || nextStatus === 'Selesai' ? 'Lunas' : order.paymentStatus);
  const nextPayMethod = paymentMethod || order.paymentMethod;

  await updateOrderDoc(order.id, {
    status: nextStatus,
    paymentStatus: nextPayStatus,
    paymentMethod: nextPayMethod,
  });
  order.status = nextStatus;
  order.paymentStatus = nextPayStatus;
  order.paymentMethod = nextPayMethod;

  // Update matching notification
  const relatedNotif = state.notifications.find((n) => n.orderCode === order.orderCode);
  if (relatedNotif) {
    const nextActionStatus =
      nextStatus === 'Dibatalkan' ? 'rejected' : nextStatus === 'Menunggu' ? 'pending' : 'approved';
    await updateNotificationDoc(relatedNotif.id, { isRead: true, actionStatus: nextActionStatus });
    relatedNotif.isRead = true;
    relatedNotif.actionStatus = nextActionStatus;
  }

  // Update Google Sheets row status (Menunggu -> Disetujui / Dibatalkan)
  await autoSyncOrderUpdate(order);

  // If moving from Menunggu -> Disetujui, automatically log to Cashbook & deduct product stock!
  if (wasPending && nextStatus === 'Disetujui') {
    const uid = state.user.uid;
    const tx = await createTransactionDoc(uid, {
      date: todayIso(),
      type: 'income',
      category: 'Penjualan',
      amount: order.totalAmount,
      method: nextPayMethod,
      note: `Order ${order.orderCode} (${order.customerName}) - ${order.itemsSummary}`.slice(0, 300),
      orderCode: order.orderCode,
      sheetRowNumber: 0,
    });
    state.transactions.unshift(tx);
    await autoSyncTransactionAppend(tx);

    // Deduct stock for each ordered item
    for (const item of order.items || []) {
      const prod = state.products.find(
        (p) => p.id === item.productId || Number(p.catalogId) === Number(item.catalogId)
      );
      if (prod) {
        const nextStock = Math.max(0, (Number(prod.stock) || 0) - (Number(item.qty) || 1));
        await updateProductDoc(prod.id, { stock: nextStock });
        prod.stock = nextStock;
      }
    }
    animateSummaryTotals();
    showToast(`Order ${order.orderCode} disetujui! Kas +${formatRp(order.totalAmount)} & stok diperbarui.`);
  } else {
    showToast(`Status order ${order.orderCode} diubah menjadi ${nextStatus}.`);
  }

  await syncServerBridge();
  renderAll();
}

async function applyAdminActions(actions) {
  const uid = state.user.uid;
  const badges = [];

  for (const act of actions) {
    if (act.type === 'order_updated') {
      await handleOrderStatusChange(act.orderId, {
        status: act.status,
        paymentStatus: act.paymentStatus,
        paymentMethod: act.paymentMethod,
      });
      badges.push(`${act.orderCode} → ${act.status} (${act.paymentStatus})`);
    } else if (act.type === 'transaction_added') {
      const tx = await createTransactionDoc(uid, act.transaction);
      state.transactions.unshift(tx);
      await autoSyncTransactionAppend(tx);
      animateSummaryTotals();
      badges.push(`Kas ${tx.type === 'income' ? '+' : '-'}${formatRp(tx.amount)}`);
    } else if (act.type === 'transaction_edited') {
      await updateTransactionDoc(act.transactionId, act.patch);
      const local = state.transactions.find((t) => t.id === act.transactionId);
      if (local) Object.assign(local, act.patch);
      animateSummaryTotals();
      badges.push('Transaksi diperbarui');
    } else if (act.type === 'transaction_deleted') {
      await deleteTransactionDoc(act.transactionId);
      state.transactions = state.transactions.filter((t) => t.id !== act.transactionId);
      animateSummaryTotals();
      badges.push(`Transaksi dihapus (${formatRp(act.amount)})`);
    } else if (act.type === 'product_updated') {
      await updateProductDoc(act.productId, act.patch);
      const prod = state.products.find((p) => p.id === act.productId);
      if (prod) Object.assign(prod, act.patch);
      const parts = [];
      if (act.patch.price != null) parts.push(`Harga ${formatRp(act.patch.price)}`);
      if (act.patch.stock != null) parts.push(`Stok ${act.patch.stock}`);
      badges.push(`${act.productName}: ${parts.join(', ')}`);
    }
  }

  await syncServerBridge();
  renderAll();
  return badges.join(' · ');
}

// ---------- Summary Totals Fade-In Animation ----------
const summaryFadeTimers = new WeakMap();
function animateSummaryTotals() {
  [$('hub-sum-net'), $('hub-sum-income'), $('hub-sum-expense')].forEach((el) => {
    if (!el) return;
    const prev = summaryFadeTimers.get(el);
    if (prev) window.clearTimeout(prev);
    el.classList.remove('summary-total-fade');
    void el.offsetWidth;
    el.classList.add('summary-total-fade');
    const t = window.setTimeout(() => {
      el.classList.remove('summary-total-fade');
      summaryFadeTimers.delete(el);
    }, 460);
    summaryFadeTimers.set(el, t);
  });
}

// ---------- Initial Data Load (After Auth) ----------
async function loadWorkspaceData(user) {
  const uid = user.uid;
  $('workspace-loading').hidden = false;
  $('workspace-shell').hidden = true;

  try {
    const [settings, products, orders, transactions, notifications, chatMessages] = await Promise.all([
      getBotSettingsDoc(uid),
      listOwnedCollection('products', uid, 50),
      listOwnedCollection('orders', uid, 100),
      listOwnedCollection('transactions', uid, 100),
      listOwnedCollection('notifications', uid, 50),
      listOwnedCollection('chatMessages', uid, 80),
    ]);

    state.settings =
      settings ||
      (await saveBotSettingsDoc(uid, null, {
        shopName: 'Dapur Nusantara',
        adminPhone: '6281234567890',
        spreadsheetId: '',
        spreadsheetUrl: '',
        spreadsheetTitle: '',
        webhookVerifyToken: 'ab-umkm-verify-token',
        autoSyncSheets: true,
      }));

    // Seed default 8 catalog products ONLY once when merchant has 0 products
    if (products.length === 0) {
      const catRes = await fetch('/api/store/catalog').then((r) => r.json());
      const seedProducts = [];
      for (const p of catRes.products || []) {
        const created = await createProductDoc(uid, p);
        seedProducts.push(created);
      }
      state.products = seedProducts.sort((a, b) => a.catalogId - b.catalogId);
    } else {
      state.products = products.sort((a, b) => a.catalogId - b.catalogId);
    }

    state.orders = orders;
    state.transactions = transactions;
    state.notifications = notifications;
    // Chat messages display oldest -> newest
    state.chatMessages = chatMessages.slice().reverse();

    await syncServerBridge();
    await fetchWebhookEvents();

    $('workspace-loading').hidden = true;
    $('workspace-shell').hidden = false;
    renderAll();
  } catch (err) {
    console.error('Failed to load workspace data:', err);
    $('workspace-loading').hidden = true;
    $('auth-screen').hidden = false;
    $('auth-notice').textContent = 'Gagal memuat data cloud. Pastikan akun Google terverifikasi dan coba lagi.';
    $('auth-notice').hidden = false;
  }
}

async function fetchWebhookEvents() {
  try {
    const res = await fetch('/api/webhook/events');
    if (!res.ok) return;
    const data = await res.json();
    state.webhookEvents = data.events || [];
    // Process any unacknowledged external webhook orders/actions into Firestore
    const unacked = state.webhookEvents.filter((ev) => !ev.acknowledged);
    if (unacked.length > 0 && state.user) {
      const ackIds = [];
      for (const ev of unacked.reverse()) {
        ackIds.push(ev.id);
        for (const act of ev.actions || []) {
          if (act.type === 'order_created') {
            await handleOrderCreated(act.order);
          } else {
            await applyAdminActions([act]);
          }
        }
      }
      await fetch('/api/webhook/events/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ackIds }),
      });
    }
    renderWebhookPanel();
  } catch (err) {
    console.warn('Webhook events fetch skipped:', err);
  }
}

// ---------- Chat Handlers ----------
async function sendClientMessage(text) {
  const clean = String(text || '').trim();
  if (!clean || state.clientSending || !state.user) return;
  state.clientSending = true;
  $('client-chat-input').value = '';
  $('btn-send-client').disabled = true;

  try {
    const userMsg = await createChatMessageDoc(state.user.uid, {
      channel: 'client',
      sender: 'user',
      text: clean,
      actionBadge: '',
    });
    state.chatMessages.push(userMsg);
    renderChatStreams();

    const clientHistory = state.chatMessages
      .filter((m) => m.channel === 'client' && m.sender !== 'system')
      .slice(-14);

    const res = await fetch('/api/bot/client-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: clean,
        history: clientHistory.slice(0, -1),
        products: state.products,
        shopName: state.settings?.shopName || 'Dapur Nusantara',
        customerName: $('sim-client-name').value.trim() || 'Budi Santoso',
        customerPhone: $('sim-client-phone').value.trim() || '6281200001122',
        nextOrderSeq: getNextOrderSeq(),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal memproses chat pelanggan.');

    let badge = '';
    for (const act of data.actions || []) {
      if (act.type === 'order_created') {
        await handleOrderCreated(act.order);
        badge = `Order ${act.order.orderCode} tercatat · Status Menunggu`;
      }
    }

    const botMsg = await createChatMessageDoc(state.user.uid, {
      channel: 'client',
      sender: 'bot',
      text: data.reply,
      actionBadge: badge,
    });
    state.chatMessages.push(botMsg);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    state.clientSending = false;
    $('btn-send-client').disabled = false;
    renderChatStreams();
    $('client-chat-input').focus();
  }
}

async function sendAdminMessage(text) {
  const clean = String(text || '').trim();
  if (!clean || state.adminSending || !state.user) return;
  state.adminSending = true;
  $('admin-chat-input').value = '';
  $('btn-send-admin').disabled = true;

  try {
    const userMsg = await createChatMessageDoc(state.user.uid, {
      channel: 'admin',
      sender: 'user',
      text: clean,
      actionBadge: '',
    });
    state.chatMessages.push(userMsg);
    renderChatStreams();

    const adminHistory = state.chatMessages
      .filter((m) => m.channel === 'admin' && m.sender !== 'system')
      .slice(-14);

    const res = await fetch('/api/bot/admin-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: clean,
        history: adminHistory.slice(0, -1),
        products: state.products,
        orders: state.orders,
        transactions: state.transactions,
        shopName: state.settings?.shopName || 'Dapur Nusantara',
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal memproses perintah admin.');

    const badge = data.actions && data.actions.length > 0 ? await applyAdminActions(data.actions) : '';

    const botMsg = await createChatMessageDoc(state.user.uid, {
      channel: 'admin',
      sender: 'bot',
      text: data.reply,
      actionBadge: badge,
    });
    state.chatMessages.push(botMsg);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    state.adminSending = false;
    $('btn-send-admin').disabled = false;
    renderChatStreams();
    $('admin-chat-input').focus();
  }
}

// ---------- Rendering ----------
function renderAll() {
  renderSidebarCounts();
  renderChatStreams();
  renderOrdersAndNotifications();
  renderFinanceAndCatalog();
  renderSheetsPanel();
  renderWebhookPanel();
}

function renderSidebarCounts() {
  const pendingOrders = state.orders.filter((o) => o.status === 'Menunggu').length;
  const unreadNotifs = state.notifications.filter((n) => !n.isRead).length;
  const countEl = $('nav-pending-count');
  if (countEl) {
    countEl.textContent = pendingOrders > 0 ? `${pendingOrders} Menunggu` : '0';
  }
  const notifCountEl = $('notif-unread-summary');
  if (notifCountEl) {
    notifCountEl.textContent =
      unreadNotifs > 0 ? `${unreadNotifs} notifikasi baru · ${pendingOrders} order menunggu` : `${pendingOrders} order menunggu persetujuan`;
  }
  const userMeta = $('sidebar-user-email');
  if (userMeta && state.user) {
    userMeta.textContent = state.user.email || state.user.displayName || 'Akun Google';
  }
}

function renderChatStreams() {
  const renderStream = (channel, containerId, isSending) => {
    const el = $(containerId);
    if (!el) return;
    const msgs = state.chatMessages.filter((m) => m.channel === channel);
    if (msgs.length === 0 && !isSending) {
      el.innerHTML =
        channel === 'client'
          ? '<div class="chat-empty">Mulai percakapan sebagai pelanggan. Coba tanyakan produk, stok, atau langsung konfirmasi pesanan untuk melihat order otomatis masuk ke Sheets (status Menunggu) dan notifikasi ke Admin.</div>'
          : '<div class="chat-empty">Ketik perintah bebas sebagai Admin: cek omzet hari ini, setujui order terbaru, catat pengeluaran kas, atau ubah stok dan harga produk katalog.</div>';
      return;
    }

    el.innerHTML =
      msgs
        .map((m) => {
          const cls =
            m.sender === 'user' ? 'chat-msg is-user' : m.sender === 'system' ? 'chat-msg is-system' : 'chat-msg is-bot';
          const badgeHtml = m.actionBadge
            ? `<div class="chat-action-note">${escapeHtml(m.actionBadge)}</div>`
            : '';
          return `
            <div class="${cls}">
              <div class="chat-bubble">
                <div class="chat-text">${escapeHtml(m.text).replace(/\n/g, '<br>')}</div>
                ${badgeHtml}
                <div class="chat-time tabular">${formatShortTime(m.createdAt || m.localTs)}</div>
              </div>
            </div>
          `;
        })
        .join('') +
      (isSending
        ? '<div class="chat-msg is-bot"><div class="chat-bubble chat-typing">Sedang mengetik balasan...</div></div>'
        : '');

    el.scrollTop = el.scrollHeight;
  };

  renderStream('client', 'client-chat-stream', state.clientSending);
  renderStream('admin', 'admin-chat-stream', state.adminSending);
}

function renderOrdersAndNotifications() {
  // Notifications
  const notifContainer = $('notif-feed');
  const recentNotifs = state.notifications.slice(0, 8);
  if (recentNotifs.length === 0) {
    notifContainer.innerHTML =
      '<div class="empty-block">Belum ada notifikasi pesanan masuk. Ketika pelanggan mengonfirmasi pesanan di Simulator Chat atau Webhook WA, notifikasi otomatis muncul di sini.</div>';
  } else {
    notifContainer.innerHTML = recentNotifs
      .map((n) => {
        const order = state.orders.find((o) => o.orderCode === n.orderCode);
        const canApprove = order && order.status === 'Menunggu';
        const statusText =
          n.actionStatus === 'approved'
            ? 'Disetujui'
            : n.actionStatus === 'rejected'
              ? 'Dibatalkan'
              : 'Menunggu Persetujuan';
        return `
          <div class="notif-item ${n.isRead ? '' : 'is-unread'}">
            <div class="notif-copy">
              <div class="notif-title">${escapeHtml(n.title)}</div>
              <div class="notif-meta">${escapeHtml(n.summary)} · <strong>${statusText}</strong></div>
            </div>
            <div class="notif-actions">
              ${
                canApprove
                  ? `<button type="button" class="btn btn-wa btn-sm" data-approve-order="${order.id}">Setujui &amp; Masuk Kas</button>`
                  : ''
              }
              ${
                !n.isRead
                  ? `<button type="button" class="btn btn-ghost btn-sm" data-read-notif="${n.id}">Tandai Dibaca</button>`
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');
  }

  // Orders table
  const q = state.orderSearch.trim().toLowerCase();
  const filtered = state.orders.filter((o) => {
    const statusOk = state.orderFilter === 'Semua' || o.status === state.orderFilter;
    const searchOk =
      !q ||
      `${o.orderCode} ${o.customerName} ${o.itemsSummary} ${o.paymentMethod}`.toLowerCase().includes(q);
    return statusOk && searchOk;
  });

  const tbody = $('orders-tbody');
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="table-empty">Belum ada pesanan yang cocok dengan filter "${escapeHtml(state.orderFilter)}".</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((o) => {
      const statusClass =
        o.status === 'Menunggu'
          ? 'st-warn'
          : o.status === 'Dibatalkan'
            ? 'st-danger'
            : 'st-ok';
      const sheetText = o.syncedToSheet
        ? `Sheets Baris #${o.sheetRowNumber || '-'}`
        : state.settings?.spreadsheetId
          ? 'Belum sync'
          : 'Sheets belum ditautkan';

      const actionsHtml =
        o.status === 'Menunggu'
          ? `
            <button type="button" class="btn btn-wa btn-sm" data-approve-order="${o.id}">Setujui</button>
            <button type="button" class="btn btn-ghost btn-sm" data-cancel-order="${o.id}">Batalkan</button>
          `
          : o.status === 'Disetujui' || o.status === 'Diproses'
            ? `<button type="button" class="btn btn-ghost btn-sm" data-complete-order="${o.id}">Tandai Selesai</button>`
            : '<span class="muted-text">Selesai</span>';

      return `
        <tr>
          <td>
            <div class="mono-strong tabular">${escapeHtml(o.orderCode)}</div>
            <div class="cell-sub">${escapeHtml(o.source || 'simulator')} · ${escapeHtml(sheetText)}</div>
          </td>
          <td>
            <div class="cell-main">${escapeHtml(o.customerName)}</div>
            <div class="cell-sub tabular">${escapeHtml(o.customerPhone || '-')}</div>
          </td>
          <td>
            <div class="cell-main">${escapeHtml(o.itemsSummary)}</div>
            <div class="cell-sub">${escapeHtml(o.shippingMethod)}${o.address ? ' · ' + escapeHtml(o.address) : ''}</div>
          </td>
          <td class="num-col">
            <div class="mono-strong tabular">${formatRp(o.totalAmount)}</div>
            <div class="cell-sub">${escapeHtml(o.paymentMethod)} · ${escapeHtml(o.paymentStatus)}</div>
          </td>
          <td>
            <span class="status-text ${statusClass}">${escapeHtml(o.status)}</span>
          </td>
          <td class="actions-col">${actionsHtml}</td>
        </tr>
      `;
    })
    .join('');
}

function renderFinanceAndCatalog() {
  let inc = 0;
  let exp = 0;
  state.transactions.forEach((tx) => {
    if (tx.type === 'income') inc += Number(tx.amount) || 0;
    else exp += Number(tx.amount) || 0;
  });
  const net = inc - exp;

  $('hub-sum-net').textContent = (net < 0 ? '-' : '') + formatRp(Math.abs(net));
  $('hub-sum-net').className = `navy-net-value tabular ${net >= 0 ? 'navy-net-pos' : 'navy-net-neg'}`;
  $('hub-sum-income').textContent = '+' + formatRp(inc);
  $('hub-sum-expense').textContent = '-' + formatRp(exp);
  $('hub-tx-count').textContent = `${state.transactions.length} transaksi tercatat · ${state.orders.filter((o) => o.status === 'Menunggu').length} order menunggu`;

  // Transactions table
  const txTbody = $('tx-tbody');
  if (state.transactions.length === 0) {
    txTbody.innerHTML =
      '<tr><td colspan="5" class="table-empty">Belum ada transaksi kas. Tambahkan manual, lewat Chat Admin, atau setujui pesanan pelanggan.</td></tr>';
  } else {
    txTbody.innerHTML = state.transactions
      .map((tx) => {
        const isInc = tx.type === 'income';
        return `
          <tr>
            <td class="tabular">${escapeHtml(tx.date)}</td>
            <td>
              <div class="cell-main">${escapeHtml(tx.note)}</div>
              <div class="cell-sub">${escapeHtml(tx.category)} · ${escapeHtml(tx.method)}${tx.orderCode ? ' · Ref ' + escapeHtml(tx.orderCode) : ''}</div>
            </td>
            <td><span class="status-text ${isInc ? 'st-ok' : 'st-danger'}">${isInc ? 'Pemasukan' : 'Pengeluaran'}</span></td>
            <td class="num-col mono-strong tabular ${isInc ? 'st-ok' : 'st-danger'}">${isInc ? '+' : '-'}${formatRp(tx.amount)}</td>
            <td class="actions-col">
              <button type="button" class="btn btn-ghost btn-sm" data-edit-tx="${tx.id}">Edit</button>
              <button type="button" class="btn btn-ghost btn-sm st-danger" data-del-tx="${tx.id}">Hapus</button>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  // Catalog table
  const prodTbody = $('catalog-tbody');
  prodTbody.innerHTML = state.products
    .map(
      (p) => `
      <tr>
        <td>
          <div class="cell-main">${escapeHtml(p.name)}</div>
          <div class="cell-sub">${escapeHtml(p.category)} · ${escapeHtml(p.spec || '')}</div>
        </td>
        <td class="num-col">
          <input type="number" class="inline-num tabular" min="0" step="500" value="${Number(p.price) || 0}" data-prod-price="${p.id}" aria-label="Harga ${escapeHtml(p.name)}">
        </td>
        <td class="num-col">
          <input type="number" class="inline-num inline-stock tabular" min="0" step="1" value="${Number(p.stock) || 0}" data-prod-stock="${p.id}" aria-label="Stok ${escapeHtml(p.name)}">
        </td>
        <td class="actions-col">
          <button type="button" class="btn btn-primary btn-sm" data-save-prod="${p.id}">Simpan</button>
        </td>
      </tr>
    `
    )
    .join('');
}

function renderSheetsPanel() {
  const hasToken = Boolean(state.accessToken);
  const sheetId = state.settings?.spreadsheetId || '';
  const sheetUrl = state.settings?.spreadsheetUrl || '';
  const sheetTitle = state.settings?.spreadsheetTitle || 'Spreadsheet Terhubung';

  $('sheets-auth-state').textContent = hasToken
    ? `Terhubung sebagai ${state.user?.email || 'Akun Google'} · Izin Google Sheets aktif`
    : 'Sesi Google Sheets perlu otorisasi ulang untuk membaca/menulis spreadsheet';

  $('btn-reauth-sheets').hidden = hasToken;
  $('sheets-linked-box').hidden = !sheetId;
  $('sheets-unlinked-box').hidden = Boolean(sheetId);

  if (sheetId) {
    $('linked-sheet-title').textContent = sheetTitle;
    $('linked-sheet-id').textContent = sheetId;
    $('linked-sheet-open').href = sheetUrl || `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
  }

  $('toggle-auto-sync').checked = Boolean(state.settings?.autoSyncSheets ?? true);

  const logEl = $('sheets-sync-log');
  if (state.syncLogs.length === 0) {
    logEl.innerHTML = '<div class="empty-block">Belum ada aktivitas sinkronisasi pada sesi ini.</div>';
  } else {
    logEl.innerHTML = state.syncLogs
      .map(
        (l) => `
        <div class="log-row">
          <span class="tabular muted-text">${escapeHtml(l.time)}</span>
          <span class="${l.status === 'err' ? 'st-danger' : l.status === 'warn' ? 'st-warn' : ''}">${escapeHtml(l.message)}</span>
        </div>
      `
      )
      .join('');
  }
}

function renderWebhookPanel() {
  const webhookUrl = `${window.location.origin}/api/webhook/whatsapp`;
  $('webhook-url-input').value = webhookUrl;
  $('setting-shop-name').value = state.settings?.shopName || 'Dapur Nusantara';
  $('setting-admin-phone').value = state.settings?.adminPhone || '6281234567890';

  const eventsEl = $('webhook-events-list');
  if (state.webhookEvents.length === 0) {
    eventsEl.innerHTML =
      '<div class="empty-block">Belum ada payload webhook Fonnte masuk. Gunakan tombol Uji Simulasi di atas untuk mencoba endpoint POST webhook secara langsung.</div>';
  } else {
    eventsEl.innerHTML = state.webhookEvents
      .slice(0, 10)
      .map(
        (ev) => `
        <div class="wh-event-row">
          <div class="wh-event-head">
            <strong>${ev.role === 'admin' ? 'ADMIN' : 'CLIENT'}</strong> · <span class="tabular">${escapeHtml(ev.senderPhone)}</span>${ev.device ? ` → <span class="tabular">${escapeHtml(ev.device)}</span>` : ''} · ${escapeHtml(ev.provider || 'fonnte')} · <span class="tabular">${formatShortTime(ev.receivedAt)}</span>
          </div>
          <div class="cell-main">Masuk: "${escapeHtml(ev.incomingText)}"</div>
          <div class="cell-sub">Balasan Bot: "${escapeHtml(ev.replyText)}"</div>
        </div>
      `
      )
      .join('');
  }
}

// ---------- Navigation & Event Bindings ----------
function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('[data-view-btn]').forEach((btn) => {
    const active = btn.getAttribute('data-view-btn') === viewName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-current', active ? 'page' : 'false');
  });
  document.querySelectorAll('[data-view-panel]').forEach((panel) => {
    panel.hidden = panel.getAttribute('data-view-panel') !== viewName;
  });
}

function bindEvents() {
  // Sign in with Google (official flow)
  const doGoogleSignIn = async () => {
    $('auth-notice').hidden = true;
    $('btn-google-signin').disabled = true;
    try {
      const res = await googleSignIn();
      if (res) {
        state.user = res.user;
        state.accessToken = res.accessToken;
        state.needsAuth = false;
        $('auth-screen').hidden = true;
        await loadWorkspaceData(res.user);
      }
    } catch (err) {
      $('auth-notice').textContent = 'Login Google dibatalkan atau pop-up diblokir browser. Izinkan pop-up lalu coba lagi.';
      $('auth-notice').hidden = false;
    } finally {
      $('btn-google-signin').disabled = false;
    }
  };

  $('btn-google-signin').addEventListener('click', doGoogleSignIn);

  $('btn-reauth-sheets').addEventListener('click', async () => {
    try {
      const res = await googleSignIn();
      if (res?.accessToken) {
        state.accessToken = res.accessToken;
        renderSheetsPanel();
        showToast('Token Google Sheets aktif kembali.');
      }
    } catch {
      showToast('Gagal memperbarui izin Google Sheets.', true);
    }
  });

  $('btn-signout').addEventListener('click', async () => {
    await logout();
    state.user = null;
    state.accessToken = null;
    state.needsAuth = true;
    $('workspace-shell').hidden = true;
    $('auth-screen').hidden = false;
  });

  // View switching
  document.querySelectorAll('[data-view-btn]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.getAttribute('data-view-btn')));
  });

  // Mobile chat switcher
  document.querySelectorAll('[data-mobile-chat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-mobile-chat');
      state.mobileChatTab = target;
      document.querySelectorAll('[data-mobile-chat]').forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      $('pane-client-chat').classList.toggle('mobile-hidden', target !== 'client');
      $('pane-admin-chat').classList.toggle('mobile-hidden', target !== 'admin');
    });
  });

  // Client & Admin chat forms
  $('client-chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    sendClientMessage($('client-chat-input').value);
  });

  $('admin-chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    sendAdminMessage($('admin-chat-input').value);
  });

  document.querySelectorAll('[data-client-prompt]').forEach((btn) => {
    btn.addEventListener('click', () => sendClientMessage(btn.getAttribute('data-client-prompt')));
  });

  document.querySelectorAll('[data-admin-prompt]').forEach((btn) => {
    btn.addEventListener('click', () => sendAdminMessage(btn.getAttribute('data-admin-prompt')));
  });

  // Orders filter & search
  $('order-status-filters').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-order-status]');
    if (!btn) return;
    state.orderFilter = btn.getAttribute('data-order-status');
    $('order-status-filters').querySelectorAll('button[data-order-status]').forEach((b) => {
      b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
    });
    renderOrdersAndNotifications();
  });

  $('order-search-input').addEventListener('input', (e) => {
    state.orderSearch = e.target.value;
    renderOrdersAndNotifications();
  });

  // Delegated clicks for Orders, Notifications, Transactions, Catalog
  document.addEventListener('click', async (e) => {
    const approveBtn = e.target.closest('[data-approve-order]');
    if (approveBtn) {
      const id = approveBtn.getAttribute('data-approve-order');
      approveBtn.disabled = true;
      try {
        await handleOrderStatusChange(id, { status: 'Disetujui', paymentStatus: 'Lunas' });
      } catch (err) {
        showToast(err.message, true);
      } finally {
        approveBtn.disabled = false;
      }
      return;
    }

    const completeBtn = e.target.closest('[data-complete-order]');
    if (completeBtn) {
      const id = completeBtn.getAttribute('data-complete-order');
      await handleOrderStatusChange(id, { status: 'Selesai', paymentStatus: 'Lunas' });
      return;
    }

    const cancelBtn = e.target.closest('[data-cancel-order]');
    if (cancelBtn) {
      const id = cancelBtn.getAttribute('data-cancel-order');
      const order = state.orders.find((o) => o.id === id);
      if (!order) return;
      openConfirmModal({
        title: `Batalkan Pesanan ${order.orderCode}?`,
        body: `Status pesanan ${order.orderCode} atas nama ${order.customerName} akan diubah menjadi Dibatalkan (termasuk di Google Sheets jika terhubung).`,
        confirmLabel: 'Ya, Batalkan Order',
        danger: true,
        onConfirm: async () => {
          await handleOrderStatusChange(id, { status: 'Dibatalkan', paymentStatus: 'Belum Bayar' });
        },
      });
      return;
    }

    const readNotifBtn = e.target.closest('[data-read-notif]');
    if (readNotifBtn) {
      const id = readNotifBtn.getAttribute('data-read-notif');
      await updateNotificationDoc(id, { isRead: true });
      const local = state.notifications.find((n) => n.id === id);
      if (local) local.isRead = true;
      renderSidebarCounts();
      renderOrdersAndNotifications();
      return;
    }

    const editTxBtn = e.target.closest('[data-edit-tx]');
    if (editTxBtn) {
      const id = editTxBtn.getAttribute('data-edit-tx');
      const tx = state.transactions.find((t) => t.id === id);
      if (!tx) return;
      state.editingTxId = tx.id;
      $('tx-form-title').textContent = 'Edit Transaksi Kas';
      $('hub-tx-type').value = tx.type;
      $('hub-tx-amount').value = tx.amount;
      $('hub-tx-category').value = tx.category;
      $('hub-tx-method').value = tx.method;
      $('hub-tx-date').value = tx.date;
      $('hub-tx-note').value = tx.note;
      $('btn-cancel-tx-edit').hidden = false;
      $('hub-tx-amount').focus();
      return;
    }

    const delTxBtn = e.target.closest('[data-del-tx]');
    if (delTxBtn) {
      const id = delTxBtn.getAttribute('data-del-tx');
      const tx = state.transactions.find((t) => t.id === id);
      if (!tx) return;
      openConfirmModal({
        title: 'Hapus Transaksi Kas?',
        body: `Hapus ${tx.type === 'income' ? 'Pemasukan' : 'Pengeluaran'} ${formatRp(tx.amount)} ("${tx.note}") secara permanen dari pembukuan?`,
        confirmLabel: 'Hapus Transaksi',
        danger: true,
        onConfirm: async () => {
          await deleteTransactionDoc(id);
          state.transactions = state.transactions.filter((t) => t.id !== id);
          animateSummaryTotals();
          await syncServerBridge();
          renderFinanceAndCatalog();
          showToast('Transaksi berhasil dihapus.');
        },
      });
      return;
    }

    const saveProdBtn = e.target.closest('[data-save-prod]');
    if (saveProdBtn) {
      const id = saveProdBtn.getAttribute('data-save-prod');
      const priceInput = document.querySelector(`[data-prod-price="${id}"]`);
      const stockInput = document.querySelector(`[data-prod-stock="${id}"]`);
      const newPrice = Math.max(0, Math.round(Number(priceInput?.value) || 0));
      const newStock = Math.max(0, Math.round(Number(stockInput?.value) || 0));
      await updateProductDoc(id, { price: newPrice, stock: newStock });
      const prod = state.products.find((p) => p.id === id);
      if (prod) {
        prod.price = newPrice;
        prod.stock = newStock;
      }
      await syncServerBridge();
      showToast(`Produk ${prod?.name || ''} diperbarui (Harga ${formatRp(newPrice)}, Stok ${newStock}).`);
    }
  });

  // Manual Cashbook Transaction Form (Add / Edit)
  $('hub-tx-date').value = todayIso();
  $('hub-tx-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const amount = Math.round(Number($('hub-tx-amount').value) || 0);
    if (amount <= 0) {
      showToast('Nominal transaksi harus lebih dari Rp0.', true);
      return;
    }
    const payload = {
      type: $('hub-tx-type').value,
      amount,
      category: $('hub-tx-category').value.trim() || 'Operasional',
      method: $('hub-tx-method').value,
      date: $('hub-tx-date').value || todayIso(),
      note: $('hub-tx-note').value.trim() || $('hub-tx-category').value.trim() || 'Transaksi',
      orderCode: '',
    };

    try {
      if (state.editingTxId) {
        await updateTransactionDoc(state.editingTxId, payload);
        const local = state.transactions.find((t) => t.id === state.editingTxId);
        if (local) Object.assign(local, payload);
        state.editingTxId = null;
        $('tx-form-title').textContent = 'Catat Transaksi Kas';
        $('btn-cancel-tx-edit').hidden = true;
        showToast('Perubahan transaksi tersimpan.');
      } else {
        const created = await createTransactionDoc(state.user.uid, payload);
        state.transactions.unshift(created);
        await autoSyncTransactionAppend(created);
        showToast(`Transaksi ${payload.type === 'income' ? '+' : '-'}${formatRp(amount)} tersimpan.`);
      }
      $('hub-tx-amount').value = '';
      $('hub-tx-note').value = '';
      animateSummaryTotals();
      await syncServerBridge();
      renderFinanceAndCatalog();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('btn-cancel-tx-edit').addEventListener('click', () => {
    state.editingTxId = null;
    $('tx-form-title').textContent = 'Catat Transaksi Kas';
    $('btn-cancel-tx-edit').hidden = true;
    $('hub-tx-amount').value = '';
    $('hub-tx-note').value = '';
  });

  // Google Sheets Actions
  $('btn-create-sheet').addEventListener('click', async () => {
    if (state.sheetsBusy) return;
    state.sheetsBusy = true;
    $('btn-create-sheet').disabled = true;
    try {
      const created = await callSheetsEndpoint('/api/sheets/create', {
        shopName: state.settings?.shopName || 'Dapur Nusantara',
      });
      state.settings = await saveBotSettingsDoc(state.user.uid, state.settings, {
        spreadsheetId: created.spreadsheetId,
        spreadsheetUrl: created.spreadsheetUrl,
        spreadsheetTitle: created.spreadsheetTitle,
      });
      addSyncLog(`Spreadsheet baru "${created.spreadsheetTitle}" berhasil dibuat dengan 3 tab.`, 'ok');
      renderSheetsPanel();
      showToast('Google Spreadsheet UMKM (3 tab) berhasil dibuat & terhubung!');
    } catch (err) {
      addSyncLog(err.message, 'err');
      showToast(err.message, true);
    } finally {
      state.sheetsBusy = false;
      $('btn-create-sheet').disabled = false;
    }
  });

  $('btn-connect-sheet').addEventListener('click', async () => {
    const raw = $('input-sheet-id').value.trim();
    if (!raw) {
      showToast('Masukkan Spreadsheet ID atau URL Google Sheets.', true);
      return;
    }
    const idMatch = raw.match(/\/d\/([a-zA-Z0-9_-]+)/);
    const spreadsheetId = idMatch ? idMatch[1] : raw;
    $('btn-connect-sheet').disabled = true;
    try {
      const info = await callSheetsEndpoint('/api/sheets/connect', { spreadsheetId });
      state.settings = await saveBotSettingsDoc(state.user.uid, state.settings, {
        spreadsheetId: info.spreadsheetId,
        spreadsheetUrl: info.spreadsheetUrl,
        spreadsheetTitle: info.spreadsheetTitle,
      });
      $('input-sheet-id').value = '';
      addSyncLog(`Terhubung ke "${info.spreadsheetTitle}". Tab siap: Pesanan, Transaksi_Kas, Produk_Katalog.`, 'ok');
      renderSheetsPanel();
      showToast('Spreadsheet berhasil dihubungkan!');
    } catch (err) {
      addSyncLog(err.message, 'err');
      showToast(err.message, true);
    } finally {
      $('btn-connect-sheet').disabled = false;
    }
  });

  $('btn-sync-all-sheets').addEventListener('click', () => {
    if (!state.settings?.spreadsheetId) return;
    openConfirmModal({
      title: 'Sinkronisasi Penuh ke Google Spreadsheets?',
      body: `Aksi ini akan memperbarui seluruh isi tab Pesanan (${state.orders.length} baris), Transaksi_Kas (${state.transactions.length} baris), dan Produk_Katalog (${state.products.length} baris) di spreadsheet "${state.settings.spreadsheetTitle || state.settings.spreadsheetId}".`,
      confirmLabel: 'Ya, Sinkronkan Sekarang',
      danger: false,
      onConfirm: async () => {
        try {
          const res = await callSheetsEndpoint('/api/sheets/sync-all', {
            spreadsheetId: state.settings.spreadsheetId,
            orders: state.orders,
            transactions: state.transactions,
            products: state.products,
          });
          addSyncLog(
            `Sinkronisasi penuh selesai: ${res.syncedOrders} order, ${res.syncedTransactions} transaksi, ${res.syncedProducts} produk.`,
            'ok'
          );
          showToast('Seluruh data berhasil disinkronkan ke Google Spreadsheets!');
        } catch (err) {
          addSyncLog(err.message, 'err');
          showToast(err.message, true);
        }
      },
    });
  });

  $('btn-unlink-sheet').addEventListener('click', () => {
    openConfirmModal({
      title: 'Putuskan Tautan Spreadsheet?',
      body: 'File Google Sheets Anda tidak akan dihapus, namun aplikasi akan berhenti mengirim data otomatis hingga Anda menautkan spreadsheet lagi.',
      confirmLabel: 'Putuskan Tautan',
      danger: true,
      onConfirm: async () => {
        state.settings = await saveBotSettingsDoc(state.user.uid, state.settings, {
          spreadsheetId: '',
          spreadsheetUrl: '',
          spreadsheetTitle: '',
        });
        renderSheetsPanel();
        showToast('Tautan spreadsheet diputus.');
      },
    });
  });

  $('toggle-auto-sync').addEventListener('change', async (e) => {
    state.settings = await saveBotSettingsDoc(state.user.uid, state.settings, {
      autoSyncSheets: e.target.checked,
    });
    showToast(e.target.checked ? 'Sinkronisasi otomatis Google Sheets aktif.' : 'Sinkronisasi otomatis dijeda.');
  });

  // Webhook settings & Fonnte payload tester
  $('webhook-settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.settings = await saveBotSettingsDoc(state.user.uid, state.settings, {
      shopName: $('setting-shop-name').value.trim() || 'Dapur Nusantara',
      adminPhone: $('setting-admin-phone').value.trim() || '6281234567890',
    });
    await syncServerBridge();
    showToast('Pengaturan toko & webhook Fonnte tersimpan.');
  });

  $('btn-copy-webhook-url').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('webhook-url-input').value);
      showToast('URL Webhook Fonnte berhasil disalin.');
    } catch {
      showToast('Salin URL secara manual dari kolom input.', true);
    }
  });

  $('webhook-tester-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const role = $('wh-test-role').value;
    const msg = $('wh-test-msg').value.trim();
    if (!msg) return;
    const phone =
      role === 'admin'
        ? state.settings?.adminPhone || '6281234567890'
        : $('sim-client-phone').value.trim() || '6281200001122';

    $('btn-run-webhook-test').disabled = true;
    try {
      const res = await fetch('/api/webhook/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device: state.settings?.adminPhone || '6281234567890',
          sender: phone,
          name: role === 'admin' ? 'Admin Toko' : $('sim-client-name').value.trim() || 'Pelanggan WA',
          message: msg,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Simulasi webhook Fonnte gagal.');
      $('wh-test-msg').value = '';

      // Webhook returns 200 OK immediately; poll briefly for async AI reply completion
      let matchedEvent = null;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        await new Promise((r) => window.setTimeout(r, 600));
        await fetchWebhookEvents();
        matchedEvent = state.webhookEvents.find((ev) => ev.id === data.eventId);
        if (matchedEvent) break;
      }

      if (matchedEvent) {
        showToast(`Webhook Fonnte (${matchedEvent.role.toUpperCase()}) diproses: "${matchedEvent.replyText.slice(0, 60)}..."`);
      } else {
        showToast('Webhook Fonnte diterima (200 OK) dan sedang diproses di latar belakang.');
      }
    } catch (err) {
      showToast(err.message, true);
    } finally {
      $('btn-run-webhook-test').disabled = false;
    }
  });

  // Confirmation modal buttons
  $('btn-confirm-cancel').addEventListener('click', closeConfirmModal);
  $('confirm-modal-backdrop').addEventListener('click', closeConfirmModal);
  $('btn-confirm-ok').addEventListener('click', async () => {
    const fn = state.confirmAction;
    closeConfirmModal();
    if (typeof fn === 'function') {
      await fn();
    }
  });
}

// ---------- Boot ----------
async function boot() {
  bindEvents();
  try {
    await initAuth(
      async (user, token) => {
        state.user = user;
        if (token) state.accessToken = token;
        state.isCheckingAuth = false;
        state.needsAuth = false;
        $('auth-loading').hidden = true;
        $('auth-screen').hidden = true;
        await loadWorkspaceData(user);
      },
      () => {
        state.user = null;
        state.accessToken = null;
        state.isCheckingAuth = false;
        state.needsAuth = true;
        $('auth-loading').hidden = true;
        $('workspace-loading').hidden = true;
        $('workspace-shell').hidden = true;
        $('auth-screen').hidden = false;
      }
    );
  } catch (err) {
    console.error('Boot failed:', err);
    $('auth-loading').hidden = true;
    $('auth-screen').hidden = false;
    $('auth-notice').textContent = 'Gagal menginisialisasi layanan autentikasi.';
    $('auth-notice').hidden = false;
  }
}

boot();
