import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

export const SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

let app = null;
let auth = null;
let db = null;
let googleProvider = null;

// Access token cached strictly in memory (never localStorage/sessionStorage)
let isSigningIn = false;
let cachedAccessToken = null;
let initPromise = null;

export async function ensureFirebaseReady() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const res = await fetch('/firebase-applet-config.json');
    if (!res.ok) {
      throw new Error('Konfigurasi Firebase tidak ditemukan.');
    }
    const cfg = await res.json();
    app = getApps().length ? getApp() : initializeApp(cfg);
    auth = getAuth(app);
    db = getFirestore(app, cfg.firestoreDatabaseId);
    googleProvider = new GoogleAuthProvider();
    SHEETS_SCOPES.forEach((scope) => googleProvider.addScope(scope));

    // Startup Firestore connectivity check
    testConnection();
    return { app, auth, db, cfg };
  })();
  return initPromise;
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function handleFirestoreError(error, operationType, path) {
  const currentUser = auth?.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function initAuth(onAuthSuccess, onAuthFailure) {
  await ensureFirebaseReady();
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        // Still allow Firestore session if signed in, while signalling token is needed for Sheets
        if (onAuthSuccess) onAuthSuccess(user, null);
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
}

export async function googleSignIn() {
  await ensureFirebaseReady();
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedAccessToken = credential?.accessToken || null;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error) {
    console.error('Google sign-in error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken() {
  return cachedAccessToken;
}

export function clearAccessToken() {
  cachedAccessToken = null;
}

export async function logout() {
  await ensureFirebaseReady();
  cachedAccessToken = null;
  await signOut(auth);
}

export function getCurrentUser() {
  return auth?.currentUser || null;
}

function makeSafeId(prefix) {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

export async function listOwnedCollection(colName, uid, maxItems = 100) {
  await ensureFirebaseReady();
  try {
    const q = query(collection(db, colName), where('ownerId', '==', uid), limit(maxItems));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colName);
  }
}

export async function getBotSettingsDoc(uid) {
  await ensureFirebaseReady();
  const path = `botSettings/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'botSettings', uid));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveBotSettingsDoc(uid, existing, patch) {
  await ensureFirebaseReady();
  const path = `botSettings/${uid}`;
  const ref = doc(db, 'botSettings', uid);
  try {
    const cleanPatch = {
      shopName: String(patch.shopName ?? existing?.shopName ?? 'Dapur Nusantara').slice(0, 100) || 'Dapur Nusantara',
      adminPhone: String(patch.adminPhone ?? existing?.adminPhone ?? '6281234567890').slice(0, 40),
      spreadsheetId: String(patch.spreadsheetId ?? existing?.spreadsheetId ?? '').slice(0, 128),
      spreadsheetUrl: String(patch.spreadsheetUrl ?? existing?.spreadsheetUrl ?? '').slice(0, 300),
      spreadsheetTitle: String(patch.spreadsheetTitle ?? existing?.spreadsheetTitle ?? '').slice(0, 160),
      webhookVerifyToken: String(patch.webhookVerifyToken ?? existing?.webhookVerifyToken ?? 'ab-umkm-verify-token').slice(0, 100),
      autoSyncSheets: Boolean(patch.autoSyncSheets ?? existing?.autoSyncSheets ?? true),
      updatedAt: serverTimestamp(),
    };
    if (!existing) {
      await setDoc(ref, {
        ...cleanPatch,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, cleanPatch);
    }
    return { id: uid, ...existing, ...cleanPatch, ownerId: uid };
  } catch (error) {
    handleFirestoreError(error, existing ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function createProductDoc(uid, p) {
  await ensureFirebaseReady();
  const id = makeSafeId(`prod-${p.catalogId || 1}`);
  const path = `products/${id}`;
  const payload = {
    catalogId: Number(p.catalogId) || 1,
    name: String(p.name || 'Produk').slice(0, 140),
    category: String(p.category || 'Umum').slice(0, 80),
    price: Math.max(0, Math.round(Number(p.price) || 0)),
    originalPrice: Math.max(0, Math.round(Number(p.originalPrice) || 0)),
    stock: Math.max(0, Math.round(Number(p.stock) || 0)),
    badge: String(p.badge || '').slice(0, 40),
    spec: String(p.spec || '').slice(0, 120),
    variants: (Array.isArray(p.variants) && p.variants.length > 0 ? p.variants : ['Standard'])
      .slice(0, 10)
      .map((v) => String(v).slice(0, 80)),
    img: String(p.img || '').slice(0, 240),
    alt: String(p.alt || p.name || '').slice(0, 200),
    description: String(p.description || '').slice(0, 500),
    ownerId: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'products', id), payload);
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProductDoc(id, patch) {
  await ensureFirebaseReady();
  const path = `products/${id}`;
  const clean = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) clean.name = String(patch.name).slice(0, 140);
  if (patch.category !== undefined) clean.category = String(patch.category).slice(0, 80);
  if (patch.price !== undefined) clean.price = Math.max(0, Math.round(Number(patch.price) || 0));
  if (patch.stock !== undefined) clean.stock = Math.max(0, Math.round(Number(patch.stock) || 0));
  if (patch.description !== undefined) clean.description = String(patch.description).slice(0, 500);
  try {
    await updateDoc(doc(db, 'products', id), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createOrderDoc(uid, order) {
  await ensureFirebaseReady();
  const id = makeSafeId('ord');
  const path = `orders/${id}`;
  const cleanItems = (Array.isArray(order.items) && order.items.length > 0 ? order.items : [{ productName: 'Produk', variant: 'Standard', qty: 1, unitPrice: 0, subtotal: 0 }])
    .slice(0, 20)
    .map((i) => ({
      productId: String(i.productId || ''),
      catalogId: Number(i.catalogId) || 0,
      productName: String(i.productName || 'Produk').slice(0, 140),
      variant: String(i.variant || 'Standard').slice(0, 80),
      qty: Math.max(1, Math.round(Number(i.qty) || 1)),
      unitPrice: Math.max(0, Math.round(Number(i.unitPrice) || 0)),
      subtotal: Math.max(0, Math.round(Number(i.subtotal) || 0)),
    }));

  const payload = {
    orderCode: String(order.orderCode || 'ORD-101').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32),
    customerName: String(order.customerName || 'Pelanggan').slice(0, 120),
    customerPhone: String(order.customerPhone || '').slice(0, 40),
    itemsSummary: String(order.itemsSummary || 'Pesanan').slice(0, 600),
    items: cleanItems,
    totalAmount: Math.max(0, Math.round(Number(order.totalAmount) || 0)),
    shippingMethod: String(order.shippingMethod || 'Kurir Lokal').slice(0, 80),
    address: String(order.address || '').slice(0, 300),
    paymentMethod: String(order.paymentMethod || 'Transfer Bank').slice(0, 80),
    status: 'Menunggu',
    paymentStatus: 'Belum Bayar',
    note: String(order.note || '').slice(0, 300),
    sheetRowNumber: Number(order.sheetRowNumber) || 0,
    syncedToSheet: Boolean(order.syncedToSheet),
    source: ['simulator', 'webhook', 'katalog'].includes(order.source) ? order.source : 'simulator',
    ownerId: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'orders', id), payload);
    return { id, ...payload, createdDate: order.createdDate || new Date().toISOString().slice(0, 10) };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateOrderDoc(id, patch) {
  await ensureFirebaseReady();
  const path = `orders/${id}`;
  const clean = { updatedAt: serverTimestamp() };
  if (patch.status !== undefined) clean.status = patch.status;
  if (patch.paymentStatus !== undefined) clean.paymentStatus = patch.paymentStatus;
  if (patch.paymentMethod !== undefined) clean.paymentMethod = String(patch.paymentMethod).slice(0, 80);
  if (patch.note !== undefined) clean.note = String(patch.note).slice(0, 300);
  if (patch.sheetRowNumber !== undefined) clean.sheetRowNumber = Number(patch.sheetRowNumber) || 0;
  if (patch.syncedToSheet !== undefined) clean.syncedToSheet = Boolean(patch.syncedToSheet);
  try {
    await updateDoc(doc(db, 'orders', id), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createTransactionDoc(uid, tx) {
  await ensureFirebaseReady();
  const id = makeSafeId('tx');
  const path = `transactions/${id}`;
  const dateStr =
    tx.date && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(tx.date)
      ? tx.date
      : new Date().toISOString().slice(0, 10);
  const payload = {
    date: dateStr,
    type: tx.type === 'expense' ? 'expense' : 'income',
    category: String(tx.category || (tx.type === 'expense' ? 'Operasional' : 'Penjualan')).slice(0, 80),
    amount: Math.max(1, Math.round(Number(tx.amount) || 1)),
    method: String(tx.method || 'Tunai').slice(0, 60),
    note: String(tx.note || 'Transaksi').slice(0, 300),
    orderCode: String(tx.orderCode || '').slice(0, 32),
    sheetRowNumber: Number(tx.sheetRowNumber) || 0,
    ownerId: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'transactions', id), payload);
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTransactionDoc(id, patch) {
  await ensureFirebaseReady();
  const path = `transactions/${id}`;
  const clean = { updatedAt: serverTimestamp() };
  if (patch.date !== undefined && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(patch.date)) clean.date = patch.date;
  if (patch.type === 'income' || patch.type === 'expense') clean.type = patch.type;
  if (patch.category !== undefined) clean.category = String(patch.category).slice(0, 80);
  if (patch.amount !== undefined && Number(patch.amount) > 0) clean.amount = Math.round(Number(patch.amount));
  if (patch.method !== undefined) clean.method = String(patch.method).slice(0, 60);
  if (patch.note !== undefined) clean.note = String(patch.note).slice(0, 300);
  if (patch.sheetRowNumber !== undefined) clean.sheetRowNumber = Number(patch.sheetRowNumber) || 0;
  try {
    await updateDoc(doc(db, 'transactions', id), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTransactionDoc(id) {
  await ensureFirebaseReady();
  const path = `transactions/${id}`;
  try {
    await deleteDoc(doc(db, 'transactions', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createNotificationDoc(uid, notif) {
  await ensureFirebaseReady();
  const id = makeSafeId('notif');
  const path = `notifications/${id}`;
  const payload = {
    orderCode: String(notif.orderCode || 'ORD-101').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32),
    title: String(notif.title || 'Pesanan Baru Masuk').slice(0, 160),
    summary: String(notif.summary || '').slice(0, 400),
    isRead: Boolean(notif.isRead),
    actionStatus: ['pending', 'approved', 'rejected'].includes(notif.actionStatus) ? notif.actionStatus : 'pending',
    ownerId: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'notifications', id), payload);
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateNotificationDoc(id, patch) {
  await ensureFirebaseReady();
  const path = `notifications/${id}`;
  const clean = { updatedAt: serverTimestamp() };
  if (patch.isRead !== undefined) clean.isRead = Boolean(patch.isRead);
  if (patch.actionStatus !== undefined) clean.actionStatus = patch.actionStatus;
  try {
    await updateDoc(doc(db, 'notifications', id), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createChatMessageDoc(uid, msg) {
  await ensureFirebaseReady();
  const id = makeSafeId('msg');
  const path = `chatMessages/${id}`;
  const payload = {
    channel: msg.channel === 'admin' ? 'admin' : 'client',
    sender: ['user', 'bot', 'system'].includes(msg.sender) ? msg.sender : 'user',
    text: String(msg.text || '').slice(0, 2000),
    actionBadge: String(msg.actionBadge || '').slice(0, 160),
    ownerId: uid,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'chatMessages', id), payload);
    return { id, ...payload, localTs: Date.now() };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
