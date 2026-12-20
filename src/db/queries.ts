import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import fs from "fs";
import path from "path";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{ providerId?: string | null; email?: string | null }>;
  };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  docPath: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: null,
      email: null,
      emailVerified: null,
      isAnonymous: null,
      tenantId: null,
      providerInfo: [],
    },
    operationType,
    path: docPath,
  };
  console.error("Firestore Error:", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let firestoreDb: Firestore;
export let resolvedFirestoreDatabaseId = "";

try {
  const candidateConfigPaths = [
    path.join(process.cwd(), "firebase-applet-config.json"),
    path.resolve(process.cwd(), "..", "firebase-applet-config.json"),
  ];
  const configPath = candidateConfigPaths.find((p) => fs.existsSync(p));
  if (!configPath) {
    throw new Error("firebase-applet-config.json not found!");
  }
  const config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
  const databaseId = String(config.firestoreDatabaseId || "").trim();
  if (!databaseId) {
    throw new Error("firestoreDatabaseId missing in firebase-applet-config.json!");
  }
  resolvedFirestoreDatabaseId = databaseId;
  const app = getApps().length === 0 ? initializeApp(config) : getApp();
  firestoreDb = getFirestore(app, databaseId);
  console.log(
    `[FIREBASE] Configured Cloud Firestore DB: ${databaseId} (project: ${config.projectId})`
  );
} catch (err) {
  console.error("[FIRESTORE] Cloud Firestore initialization error:", err);
  throw err;
}

// --- SHORT IN-MEMORY TTL CACHE (NEVER AUTHORITATIVE OVER FIRESTORE ON COLD START) ---
interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const CACHE_TTL_SETTINGS_MS = 5 * 60_000;
const CACHE_TTL_USER_MS = 60_000;
const CACHE_TTL_COLLECTION_MS = 60_000;
const CACHE_TTL_USER_SUB_MS = 45_000;

let siteSettingsCache: CacheEntry<any> | null = null;
let usersListCache: CacheEntry<any[]> | null = null;
let transactionsAllCache: CacheEntry<any[]> | null = null;
let bankAccountsAllCache: CacheEntry<any[]> | null = null;
let supportTicketsAllCache: CacheEntry<any[]> | null = null;

const userByIdCache = new Map<string, CacheEntry<any>>();
const userTransactionsCache = new Map<string, CacheEntry<any[]>>();
const userBankAccountsCache = new Map<string, CacheEntry<any[]>>();
const userSupportTicketsCache = new Map<string, CacheEntry<any[]>>();
const userNotificationsCache = new Map<string, CacheEntry<any[]>>();
const inFlightReads = new Map<string, Promise<any>>();

function getCached<T>(entry: CacheEntry<T> | null | undefined): T | undefined {
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) return undefined;
  return entry.data;
}

function setMapCache<T>(map: Map<string, CacheEntry<T>>, key: string, data: T, ttlMs: number) {
  if (map.size > 500) {
    const now = Date.now();
    for (const [k, v] of map.entries()) {
      if (now > v.expiresAt) map.delete(k);
    }
    if (map.size > 500) map.clear();
  }
  map.set(key, { data, expiresAt: Date.now() + ttlMs });
}

function dedupeRead<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inFlightReads.get(key);
  if (existing) return existing;
  const promise = fetcher().finally(() => {
    if (inFlightReads.get(key) === promise) {
      inFlightReads.delete(key);
    }
  });
  inFlightReads.set(key, promise);
  return promise;
}

function patchCachedUser(id: string, normalized: any) {
  if (!id || !normalized) return;
  setMapCache(userByIdCache, id, normalized, CACHE_TTL_USER_MS);
  if (usersListCache && Date.now() <= usersListCache.expiresAt) {
    const idx = usersListCache.data.findIndex((u) => u && u.id === id);
    if (idx >= 0) {
      const next = [...usersListCache.data];
      next[idx] = { ...next[idx], ...normalized };
      usersListCache = { data: next, expiresAt: usersListCache.expiresAt };
    } else {
      usersListCache = {
        data: [...usersListCache.data, normalized],
        expiresAt: usersListCache.expiresAt,
      };
    }
  }
}

function removeCachedUser(id: string) {
  userByIdCache.delete(id);
  userTransactionsCache.delete(id);
  userBankAccountsCache.delete(id);
  userSupportTicketsCache.delete(id);
  userNotificationsCache.delete(id);
  if (usersListCache) {
    usersListCache = {
      data: usersListCache.data.filter((u) => u && u.id !== id),
      expiresAt: usersListCache.expiresAt,
    };
  }
}

function invalidateTransactionCaches(userId?: string) {
  transactionsAllCache = null;
  if (userId) {
    userTransactionsCache.delete(userId);
  } else {
    userTransactionsCache.clear();
  }
}

function invalidateBankCaches(userId?: string) {
  bankAccountsAllCache = null;
  if (userId) {
    userBankAccountsCache.delete(userId);
  } else {
    userBankAccountsCache.clear();
  }
}

function invalidateTicketCaches(userId?: string) {
  supportTicketsAllCache = null;
  if (userId) {
    userSupportTicketsCache.delete(userId);
  } else {
    userSupportTicketsCache.clear();
  }
}

function invalidateNotificationCaches(userId?: string) {
  if (userId) {
    userNotificationsCache.delete(userId);
  } else {
    userNotificationsCache.clear();
  }
}

let lastVerifiedDailyResetDate: string | null = null;
let dailyResetInFlightPromise: Promise<boolean> | null = null;

function normalizeDateValue(value: any): Date | null {
  if (value === null || value === undefined || value === "") return null;
  let d: Date | null = null;
  if (value instanceof Date) {
    d = new Date(value.getTime());
  } else if (typeof value?.toDate === "function") {
    try {
      const converted = value.toDate();
      d = converted instanceof Date ? converted : null;
    } catch {
      d = null;
    }
  } else if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    d = new Date(value < 1e11 ? value * 1000 : value);
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      if (!Number.isFinite(num) || num <= 0) return null;
      d = new Date(num < 1e11 ? num * 1000 : num);
    } else {
      d = new Date(trimmed);
    }
  } else if (typeof value === "object") {
    const secs = typeof value._seconds === "number" ? value._seconds : value.seconds;
    if (typeof secs === "number" && Number.isFinite(secs)) {
      d = new Date(secs * 1000);
    }
  }
  if (!d || Number.isNaN(d.getTime())) return null;
  if (d.getFullYear() > 3000) {
    const corrected = new Date(Math.floor(d.getTime() / 1000));
    return Number.isNaN(corrected.getTime()) ? null : corrected;
  }
  return d;
}

function normalizeTimestampMs(value: any): number {
  const d = normalizeDateValue(value);
  return d ? d.getTime() : 0;
}

function sanitizeForFirestore(value: any): any {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? new Date() : value;
  }
  if (typeof value?.toDate === "function") {
    return normalizeDateValue(value) || new Date();
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeForFirestore(item))
      .filter((item) => item !== undefined);
  }
  if (typeof value === "object") {
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "_rtdbKey" || v === undefined) continue;
      const sanitized = sanitizeForFirestore(v);
      if (sanitized !== undefined) {
        clean[k] = sanitized;
      }
    }
    return clean;
  }
  return value;
}

function parseJsonArray(raw: any): any[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  if (raw && typeof raw === "object") {
    return Object.values(raw).filter(Boolean);
  }
  return [];
}

function normalizeUser(raw: any) {
  if (!raw || typeof raw !== "object") return null;
  const u: any = { ...raw };
  if (u.password_hash !== undefined && u.passwordHash === undefined) u.passwordHash = u.password_hash;
  if (u.referral_code !== undefined && u.referralCode === undefined) u.referralCode = u.referral_code;
  if (u.referred_by !== undefined && u.referredBy === undefined) u.referredBy = u.referred_by;
  if (u.wallet_balance !== undefined && u.walletBalance === undefined) u.walletBalance = u.wallet_balance;
  if (u.total_earnings !== undefined && u.totalEarnings === undefined) u.totalEarnings = u.total_earnings;
  if (u.referral_income !== undefined && u.referralIncome === undefined) u.referralIncome = u.referral_income;
  if (u.earned_commission !== undefined && u.earnedCommission === undefined) u.earnedCommission = u.earned_commission;
  if (u.kyc_status !== undefined && u.kycStatus === undefined) u.kycStatus = u.kyc_status;
  if (u.created_at !== undefined && u.createdAt === undefined) u.createdAt = u.created_at;
  if (u.last_active !== undefined && u.lastActive === undefined) u.lastActive = u.last_active;
  if (u.last_login !== undefined && u.lastLogin === undefined) u.lastLogin = u.last_login;
  if (u.login_history !== undefined && u.loginHistory === undefined) u.loginHistory = u.login_history;
  if (u.is_online !== undefined && u.isOnline === undefined) u.isOnline = u.is_online;
  if (u.live_ticker_enabled !== undefined && u.liveTickerEnabled === undefined) u.liveTickerEnabled = u.live_ticker_enabled;
  if (u.live_ticker_volume !== undefined && u.liveTickerVolume === undefined) u.liveTickerVolume = u.live_ticker_volume;
  if (u.live_ticker_feed !== undefined && u.liveTickerFeed === undefined) u.liveTickerFeed = u.live_ticker_feed;

  const normalizedBalance =
    u.walletBalance !== undefined && u.walletBalance !== null
      ? u.walletBalance
      : u.balance !== undefined && u.balance !== null
        ? u.balance
        : "0.00";
  u.walletBalance = String(normalizedBalance);
  u.balance = parseFloat(u.walletBalance) || 0;
  u.totalEarnings = u.totalEarnings !== undefined && u.totalEarnings !== null ? String(u.totalEarnings) : "0.00";
  u.referralIncome = u.referralIncome !== undefined && u.referralIncome !== null ? String(u.referralIncome) : "0.00";
  u.earnedCommission = u.earnedCommission !== undefined && u.earnedCommission !== null ? String(u.earnedCommission) : "0.00";
  u.liveTickerEnabled = Boolean(u.liveTickerEnabled);
  u.liveTickerVolume = u.liveTickerVolume !== undefined && u.liveTickerVolume !== null ? String(u.liveTickerVolume) : "0.00";
  u.liveTickerFeed = parseJsonArray(u.liveTickerFeed);
  u.loginHistory = parseJsonArray(u.loginHistory);
  u.kycStatus = u.kycStatus || "Not Submitted";
  u.role = u.role || "user";
  u.isOnline = Boolean(u.isOnline);
  u.createdAt = normalizeDateValue(u.createdAt) || new Date();
  u.lastActive = normalizeDateValue(u.lastActive) || u.createdAt;
  u.lastLogin = u.lastLogin ? normalizeDateValue(u.lastLogin) : null;
  return u;
}

function normalizeTransaction(raw: any) {
  if (!raw || typeof raw !== "object") return null;
  const t: any = { ...raw };
  if (t.user_id !== undefined && t.userId === undefined) t.userId = t.user_id;
  if (t.fund_type !== undefined && t.fundType === undefined) t.fundType = t.fund_type;
  if (t.bank_details !== undefined && t.bankDetails === undefined) t.bankDetails = t.bank_details;
  if (t.created_at !== undefined && t.createdAt === undefined) t.createdAt = t.created_at;
  if (t.usdt_amount !== undefined && t.usdtAmount === undefined) t.usdtAmount = t.usdt_amount;

  t.amount = t.amount !== undefined && t.amount !== null ? String(t.amount) : "0.00";
  t.status = t.status || "pending";
  t.createdAt = normalizeDateValue(t.createdAt) || new Date();
  if (typeof t.bankDetails === "string") {
    try {
      t.bankDetails = JSON.parse(t.bankDetails);
    } catch {
      // keep raw string if not JSON
    }
  }
  return t;
}

function normalizeBankAccount(raw: any) {
  if (!raw || typeof raw !== "object") return null;
  const b: any = { ...raw };
  if (b.user_id !== undefined && b.userId === undefined) b.userId = b.user_id;
  if (b.holder_name !== undefined && b.holderName === undefined) b.holderName = b.holder_name;
  if (b.bank_name !== undefined && b.bankName === undefined) b.bankName = b.bank_name;
  if (b.account_number !== undefined && b.accountNumber === undefined) b.accountNumber = b.account_number;
  if (b.upi_id !== undefined && b.upiId === undefined) b.upiId = b.upi_id;
  if (b.card_number !== undefined && b.cardNumber === undefined) b.cardNumber = b.card_number;
  if (b.expiry_date !== undefined && b.expiryDate === undefined) b.expiryDate = b.expiry_date;
  if (b.upi_pin !== undefined && b.upiPin === undefined) b.upiPin = b.upi_pin;
  if (b.is_active !== undefined && b.isActive === undefined) b.isActive = b.is_active;
  b.isActive = Boolean(b.isActive);
  return b;
}

function normalizeSupportTicket(raw: any) {
  if (!raw || typeof raw !== "object") return null;
  const st: any = { ...raw };
  if (st.user_id !== undefined && st.userId === undefined) st.userId = st.user_id;
  if (st.created_at !== undefined && st.createdAt === undefined) st.createdAt = st.created_at;
  st.status = st.status || "open";
  st.replies = parseJsonArray(st.replies);
  st.createdAt = normalizeDateValue(st.createdAt) || new Date();
  return st;
}

function normalizeSiteSettings(raw: any) {
  if (!raw || typeof raw !== "object") return null;
  const s: any = { ...raw, id: "admin" };
  if (raw.upi_id !== undefined && s.upiId === undefined) s.upiId = raw.upi_id;
  if (raw.qr_code_url !== undefined && s.qrCodeUrl === undefined) s.qrCodeUrl = raw.qr_code_url;
  if (raw.bank_name !== undefined && s.bankName === undefined) s.bankName = raw.bank_name;
  if (raw.bank_account !== undefined && s.bankAccount === undefined) s.bankAccount = raw.bank_account;
  if (raw.bank_ifsc !== undefined && s.bankIfsc === undefined) s.bankIfsc = raw.bank_ifsc;
  if (raw.bank_holder !== undefined && s.bankHolder === undefined) s.bankHolder = raw.bank_holder;
  if (raw.deposit_enabled !== undefined && s.depositEnabled === undefined) s.depositEnabled = raw.deposit_enabled;
  if (raw.live_activity_enabled !== undefined && s.liveActivityEnabled === undefined) s.liveActivityEnabled = raw.live_activity_enabled;
  if (raw.admin_banks !== undefined && s.adminBanks === undefined) s.adminBanks = raw.admin_banks;
  if (raw.min_deposit !== undefined && s.minDeposit === undefined) s.minDeposit = raw.min_deposit;
  if (raw.depositLimit !== undefined && s.minDeposit === undefined) s.minDeposit = raw.depositLimit;
  if (raw.min_withdraw !== undefined && s.minWithdraw === undefined) s.minWithdraw = raw.min_withdraw;
  if (raw.telegram_support !== undefined && s.telegramSupport === undefined) s.telegramSupport = raw.telegram_support;
  if (raw.whatsapp_support !== undefined && s.whatsappSupport === undefined) s.whatsappSupport = raw.whatsapp_support;
  if (raw.usdt_buy_rate !== undefined && s.usdtBuyRate === undefined) s.usdtBuyRate = raw.usdt_buy_rate;
  if (raw.usdt_sell_rate !== undefined && s.usdtSellRate === undefined) s.usdtSellRate = raw.usdt_sell_rate;
  if (raw.clean_fund_rate !== undefined && s.cleanFundRate === undefined) s.cleanFundRate = raw.clean_fund_rate;
  if (raw.stock_fund_rate !== undefined && s.stockFundRate === undefined) s.stockFundRate = raw.stock_fund_rate;
  if (raw.rat_fund_rate !== undefined && s.ratFundRate === undefined) s.ratFundRate = raw.rat_fund_rate;
  if (raw.usdt_wallet_address !== undefined && s.usdtWalletAddress === undefined) s.usdtWalletAddress = raw.usdt_wallet_address;
  if (raw.last_daily_reset_date !== undefined && s.lastDailyResetDate === undefined) s.lastDailyResetDate = raw.last_daily_reset_date;

  s.depositEnabled = s.depositEnabled !== undefined ? Boolean(s.depositEnabled) : true;
  s.liveActivityEnabled = s.liveActivityEnabled !== undefined ? Boolean(s.liveActivityEnabled) : true;
  s.adminBanks = parseJsonArray(s.adminBanks);
  return s;
}

// --- 1. USER QUERIES (COLLECTION: users) ---
export async function getUsers(forceRefresh = false): Promise<any[]> {
  if (!forceRefresh) {
    const cached = getCached(usersListCache);
    if (cached) return cached;
  }
  return dedupeRead("users:all", async () => {
    try {
      const snap = await getDocs(query(collection(firestoreDb, "users"), limit(1000)));
      const list = snap.docs
        .map((d) => normalizeUser({ ...d.data(), id: d.data()?.id || d.id }))
        .filter(Boolean);
      usersListCache = { data: list, expiresAt: Date.now() + CACHE_TTL_COLLECTION_MS };
      for (const u of list) {
        if (u?.id) setMapCache(userByIdCache, u.id, u, CACHE_TTL_USER_MS);
      }
      return list;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "users");
    }
  });
}

export async function getUserById(id: string, forceRefresh = false) {
  if (!id) return null;
  if (!forceRefresh) {
    const cached = getCached(userByIdCache.get(id));
    if (cached) return cached;
  }
  return dedupeRead(`user:${id}`, async () => {
    try {
      const snap = await getDoc(doc(firestoreDb, "users", id));
      if (!snap.exists()) return null;
      const normalized = normalizeUser({ ...snap.data(), id: snap.data()?.id || snap.id });
      if (normalized) setMapCache(userByIdCache, id, normalized, CACHE_TTL_USER_MS);
      return normalized;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${id}`);
    }
  });
}

export async function getUserByUsername(username: string) {
  if (!username) return null;
  const trimmed = username.trim();
  const lower = trimmed.toLowerCase();

  try {
    // 1. Exact username match (1 indexed read)
    const byName = await getDocs(
      query(collection(firestoreDb, "users"), where("username", "==", trimmed), limit(1))
    );
    if (!byName.empty) {
      const d = byName.docs[0];
      const normalized = normalizeUser({ ...d.data(), id: d.data()?.id || d.id });
      if (normalized) setMapCache(userByIdCache, normalized.id, normalized, CACHE_TTL_USER_MS);
      return normalized;
    }

    // 2. Mobile number match (1 indexed read)
    const byMobile = await getDocs(
      query(collection(firestoreDb, "users"), where("mobile", "==", trimmed), limit(1))
    );
    if (!byMobile.empty) {
      const d = byMobile.docs[0];
      const normalized = normalizeUser({ ...d.data(), id: d.data()?.id || d.id });
      if (normalized) setMapCache(userByIdCache, normalized.id, normalized, CACHE_TTL_USER_MS);
      return normalized;
    }

    // 3. Normalized lowercase username field match (1 indexed read, never scans collection)
    const byLowerField = await getDocs(
      query(collection(firestoreDb, "users"), where("usernameLower", "==", lower), limit(1))
    );
    if (!byLowerField.empty) {
      const d = byLowerField.docs[0];
      const normalized = normalizeUser({ ...d.data(), id: d.data()?.id || d.id });
      if (normalized) setMapCache(userByIdCache, normalized.id, normalized, CACHE_TTL_USER_MS);
      return normalized;
    }

    // 4. Lowercase literal username match for legacy accounts (1 indexed read)
    if (lower !== trimmed) {
      const byLowerLiteral = await getDocs(
        query(collection(firestoreDb, "users"), where("username", "==", lower), limit(1))
      );
      if (!byLowerLiteral.empty) {
        const d = byLowerLiteral.docs[0];
        const normalized = normalizeUser({ ...d.data(), id: d.data()?.id || d.id });
        if (normalized) setMapCache(userByIdCache, normalized.id, normalized, CACHE_TTL_USER_MS);
        return normalized;
      }
    }

    // 5. Email match when input looks like an email (1 indexed read)
    if (trimmed.includes("@")) {
      const byEmail = await getDocs(
        query(collection(firestoreDb, "users"), where("email", "==", trimmed), limit(1))
      );
      if (!byEmail.empty) {
        const d = byEmail.docs[0];
        const normalized = normalizeUser({ ...d.data(), id: d.data()?.id || d.id });
        if (normalized) setMapCache(userByIdCache, normalized.id, normalized, CACHE_TTL_USER_MS);
        return normalized;
      }
    }

    // Never fall back to listing the entire users collection
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "users");
  }
}

export async function getUserByMobile(mobile: string) {
  if (!mobile) return null;
  const trimmed = mobile.trim();
  try {
    const snap = await getDocs(
      query(collection(firestoreDb, "users"), where("mobile", "==", trimmed), limit(1))
    );
    if (snap.empty) return null;
    const d = snap.docs[0];
    const normalized = normalizeUser({ ...d.data(), id: d.data()?.id || d.id });
    if (normalized) setMapCache(userByIdCache, normalized.id, normalized, CACHE_TTL_USER_MS);
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "users");
  }
}

export async function getUserByReferralCode(code: string) {
  if (!code) return null;
  const normalizedCode = code.trim().toUpperCase();
  try {
    const snap = await getDocs(
      query(collection(firestoreDb, "users"), where("referralCode", "==", normalizedCode), limit(1))
    );
    if (snap.empty) return null;
    const d = snap.docs[0];
    const normalized = normalizeUser({ ...d.data(), id: d.data()?.id || d.id });
    if (normalized) setMapCache(userByIdCache, normalized.id, normalized, CACHE_TTL_USER_MS);
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "users");
  }
}

export async function createUser(user: any) {
  const id = user.id || "user-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6);
  const usernameStr = typeof user.username === "string" ? user.username.trim() : String(user.username || "");
  const userData = {
    ...user,
    id,
    username: usernameStr,
    usernameLower: usernameStr.toLowerCase(),
    walletBalance: user.walletBalance !== undefined ? String(user.walletBalance) : "0.00",
    totalEarnings: user.totalEarnings !== undefined ? String(user.totalEarnings) : "0.00",
    referralIncome: user.referralIncome !== undefined ? String(user.referralIncome) : "0.00",
    earnedCommission: user.earnedCommission !== undefined ? String(user.earnedCommission) : "0.00",
    kycStatus: user.kycStatus || "Not Submitted",
    role: user.role || "user",
    createdAt: normalizeDateValue(user.createdAt) || new Date(),
    lastActive: normalizeDateValue(user.lastActive) || new Date(),
    lastLogin: user.lastLogin ? normalizeDateValue(user.lastLogin) : null,
    isOnline: user.isOnline !== undefined ? Boolean(user.isOnline) : false,
    liveTickerEnabled: Boolean(user.liveTickerEnabled),
    liveTickerVolume: user.liveTickerVolume !== undefined ? String(user.liveTickerVolume) : "0.00",
    liveTickerFeed: parseJsonArray(user.liveTickerFeed).slice(0, 20),
    loginHistory: parseJsonArray(user.loginHistory).slice(-25),
  };

  try {
    await setDoc(doc(firestoreDb, "users", id), sanitizeForFirestore(userData));
    const normalized = normalizeUser(userData);
    patchCachedUser(id, normalized);
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${id}`);
  }
}

export async function saveUser(user: any) {
  if (user?.id) {
    const cached = getCached(userByIdCache.get(user.id));
    if (cached) {
      return await updateUser(user.id, user);
    }
    return await updateUser(user.id, user);
  }
  return await createUser(user);
}

export async function updateUser(id: string, data: any) {
  if (!id) return null;
  const updateData: any = { ...data };
  delete updateData.id;

  if (typeof updateData.username === "string") {
    updateData.username = updateData.username.trim();
    updateData.usernameLower = updateData.username.toLowerCase();
  }
  if (updateData.walletBalance !== undefined) {
    updateData.walletBalance = String(updateData.walletBalance);
  }
  if (updateData.totalEarnings !== undefined) {
    updateData.totalEarnings = String(updateData.totalEarnings);
  }
  if (updateData.referralIncome !== undefined) {
    updateData.referralIncome = String(updateData.referralIncome);
  }
  if (updateData.earnedCommission !== undefined) {
    updateData.earnedCommission = String(updateData.earnedCommission);
  }
  if (updateData.liveTickerVolume !== undefined) {
    updateData.liveTickerVolume = String(updateData.liveTickerVolume);
  }
  if (updateData.liveTickerFeed !== undefined) {
    updateData.liveTickerFeed = parseJsonArray(updateData.liveTickerFeed).slice(0, 20);
  }
  if (Array.isArray(updateData.loginHistory) && updateData.loginHistory.length > 25) {
    updateData.loginHistory = updateData.loginHistory.slice(-25);
  }
  if (updateData.createdAt !== undefined) {
    updateData.createdAt = normalizeDateValue(updateData.createdAt) || new Date();
  }
  if (updateData.lastActive !== undefined) {
    updateData.lastActive = normalizeDateValue(updateData.lastActive) || new Date();
  }
  if (updateData.lastLogin !== undefined) {
    updateData.lastLogin = updateData.lastLogin ? normalizeDateValue(updateData.lastLogin) : null;
  }

  try {
    const cleanPatch = sanitizeForFirestore(updateData);
    if (cleanPatch && Object.keys(cleanPatch).length > 0) {
      await setDoc(doc(firestoreDb, "users", id), cleanPatch, { merge: true });
    }
    // Update in-memory caches directly without paying an extra read-after-write
    const prev = getCached(userByIdCache.get(id)) || { id };
    const merged = normalizeUser({ ...prev, ...updateData, id });
    patchCachedUser(id, merged);
    return merged;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${id}`);
  }
}

async function deleteQueryDocs(collectionName: string, userId: string) {
  const snap = await getDocs(
    query(collection(firestoreDb, collectionName), where("userId", "==", userId))
  );
  if (snap.empty) return;
  const BATCH_SIZE = 400;
  for (let i = 0; i < snap.docs.length; i += BATCH_SIZE) {
    const batch = writeBatch(firestoreDb);
    for (const d of snap.docs.slice(i, i + BATCH_SIZE)) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
}

export async function deleteUser(id: string) {
  if (!id) return null;
  const existingUser = await getUserById(id);
  try {
    await Promise.all([
      deleteQueryDocs("bankAccounts", id),
      deleteQueryDocs("transactions", id),
      deleteQueryDocs("supportTickets", id),
      deleteQueryDocs("notifications", id),
      deleteQueryDocs("loginHistory", id),
      deleteQueryDocs("userActivity", id),
    ]);
    await deleteDoc(doc(firestoreDb, "users", id));
    removeCachedUser(id);
    invalidateTransactionCaches(id);
    invalidateBankCaches(id);
    invalidateTicketCaches(id);
    invalidateNotificationCaches(id);
    return existingUser;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${id}`);
  }
}

export async function updateUserBalance(id: string, amount: number) {
  const user = await getUserById(id);
  if (!user) return null;
  const currentBalance = parseFloat(String(user.walletBalance ?? user.balance ?? "0"));
  const newBalance = ((Number.isFinite(currentBalance) ? currentBalance : 0) + amount).toFixed(2);
  return await updateUser(id, {
    walletBalance: newBalance,
    balance: Number(newBalance),
  });
}

export async function adjustUserCommissionBalance(
  id: string,
  earnedDelta: number,
  referralDelta = 0
) {
  const user = await getUserById(id);
  if (!user) return null;
  const currentEarned = parseFloat(String(user.earnedCommission || "0"));
  const currentReferral = parseFloat(String(user.referralIncome || "0"));
  const nextEarned = Math.max(
    0,
    (Number.isFinite(currentEarned) ? currentEarned : 0) + earnedDelta
  ).toFixed(2);
  const nextReferral = Math.max(
    0,
    (Number.isFinite(currentReferral) ? currentReferral : 0) + referralDelta
  ).toFixed(2);

  return await updateUser(id, {
    earnedCommission: nextEarned,
    referralIncome: nextReferral,
  });
}

export async function getUsersByReferrer(referralCode: string) {
  if (!referralCode) return [];
  const target = referralCode.trim().toUpperCase();
  try {
    const snap = await getDocs(
      query(collection(firestoreDb, "users"), where("referredBy", "==", target), limit(100))
    );
    return snap.docs
      .map((d) => normalizeUser({ ...d.data(), id: d.data()?.id || d.id }))
      .filter(Boolean);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "users");
  }
}

// --- 2. TRANSACTION QUERIES (COLLECTION: transactions) ---
export async function getTransactions(userId?: string, forceRefresh = false): Promise<any[]> {
  const isScoped = Boolean(userId && userId !== "all");
  if (!forceRefresh) {
    if (isScoped) {
      const cached = getCached(userTransactionsCache.get(userId!));
      if (cached) return cached;
    } else {
      const cached = getCached(transactionsAllCache);
      if (cached) return cached;
    }
  }
  const cacheKey = isScoped ? `txs:${userId}` : "txs:all";
  return dedupeRead(cacheKey, async () => {
    try {
      const q = isScoped
        ? query(collection(firestoreDb, "transactions"), where("userId", "==", userId), limit(100))
        : query(collection(firestoreDb, "transactions"), limit(500));
      const snap = await getDocs(q);
      const list = snap.docs
        .map((d) => normalizeTransaction({ ...d.data(), id: d.data()?.id || d.id }))
        .filter(Boolean)
        .sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt));
      if (isScoped) {
        setMapCache(userTransactionsCache, userId!, list, CACHE_TTL_USER_SUB_MS);
      } else {
        transactionsAllCache = { data: list, expiresAt: Date.now() + CACHE_TTL_COLLECTION_MS };
      }
      return list;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "transactions");
    }
  });
}

export async function getTransactionByUtr(utr: string) {
  if (!utr) return null;
  const clean = utr.trim();
  const cleanLower = clean.toLowerCase();
  try {
    const snap = await getDocs(
      query(collection(firestoreDb, "transactions"), where("utr", "==", clean), limit(1))
    );
    if (!snap.empty) {
      const d = snap.docs[0];
      return normalizeTransaction({ ...d.data(), id: d.data()?.id || d.id });
    }
    if (clean !== cleanLower) {
      const lowerSnap = await getDocs(
        query(collection(firestoreDb, "transactions"), where("utr", "==", cleanLower), limit(1))
      );
      if (!lowerSnap.empty) {
        const d = lowerSnap.docs[0];
        return normalizeTransaction({ ...d.data(), id: d.data()?.id || d.id });
      }
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "transactions");
  }
}

export async function getRecentApprovedTransactions(limitCount = 15): Promise<any[]> {
  try {
    const snap = await getDocs(
      query(collection(firestoreDb, "transactions"), where("status", "==", "approved"), limit(50))
    );
    return snap.docs
      .map((d) => normalizeTransaction({ ...d.data(), id: d.data()?.id || d.id }))
      .filter((t) => t && (t.type === "deposit" || t.type === "withdrawal"))
      .sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt))
      .slice(0, limitCount);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "transactions");
  }
}

export async function getTransactionById(id: string) {
  if (!id) return null;
  try {
    const snap = await getDoc(doc(firestoreDb, "transactions", id));
    if (!snap.exists()) return null;
    return normalizeTransaction({ ...snap.data(), id: snap.data()?.id || snap.id });
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `transactions/${id}`);
  }
}

export async function getUserTransactions(userId: string) {
  return getTransactions(userId);
}

export async function createTransaction(tx: any) {
  const id = tx.id || "tx-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6);
  const txData = {
    ...tx,
    id,
    amount: tx.amount !== undefined ? String(tx.amount) : "0.00",
    status: tx.status || "pending",
    createdAt: normalizeDateValue(tx.createdAt) || new Date(),
  };

  try {
    await setDoc(doc(firestoreDb, "transactions", id), sanitizeForFirestore(txData));
    invalidateTransactionCaches(txData.userId);
    return normalizeTransaction(txData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `transactions/${id}`);
  }
}

export async function saveTransaction(tx: any) {
  if (tx?.id) {
    return await updateTransaction(tx.id, tx);
  }
  return await createTransaction(tx);
}

export async function updateTransaction(id: string, data: any) {
  if (!id) return null;
  const updateData: any = { ...data };
  delete updateData.id;
  if (updateData.amount !== undefined) updateData.amount = String(updateData.amount);
  if (updateData.createdAt !== undefined) {
    updateData.createdAt = normalizeDateValue(updateData.createdAt) || new Date();
  }

  try {
    await setDoc(
      doc(firestoreDb, "transactions", id),
      sanitizeForFirestore(updateData),
      { merge: true }
    );
    invalidateTransactionCaches(updateData.userId);
    return normalizeTransaction({ id, ...updateData });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `transactions/${id}`);
  }
}

const processingApprovalIds = new Set<string>();

export async function approveDepositTransaction(id: string, _adminId: string) {
  if (!id || processingApprovalIds.has(id)) return null;
  processingApprovalIds.add(id);

  try {
    const tx = await getTransactionById(id);
    if (!tx || tx.status !== "pending") return null;

    const user = await getUserById(tx.userId);
    if (!user) return null;

    const txAmount = parseFloat(String(tx.amount || "0"));
    if (tx.type === "deposit") {
      const currentBalance = parseFloat(String(user.walletBalance ?? user.balance ?? "0"));
      const currentEarnings = parseFloat(String(user.totalEarnings || "0"));
      const newBalance = (currentBalance + txAmount).toFixed(2);
      const newEarnings = (currentEarnings + txAmount).toFixed(2);

      await updateUser(user.id, {
        walletBalance: newBalance,
        balance: Number(newBalance),
        totalEarnings: newEarnings,
      });

      // Award referrer bonus if applicable
      if (user.referredBy) {
        const referrer = await getUserByReferralCode(user.referredBy);
        if (referrer && referrer.id !== user.id) {
          const userTxs = await getTransactions(user.id);
          const hasPreviousApprovedDeposit = userTxs.some(
            (t) => t && t.id !== id && t.type === "deposit" && t.status === "approved"
          );
          const bonusAmt = txAmount * 0.01 + (hasPreviousApprovedDeposit ? 0 : 200);
          const nextRefIncome = (
            (parseFloat(String(referrer.referralIncome || "0")) || 0) + bonusAmt
          ).toFixed(2);
          await updateUser(referrer.id, {
            referralIncome: nextRefIncome,
          });
          await createNotification({
            id: "notif-ref-comm-" + Date.now(),
            userId: referrer.id,
            title: "Referral Bonus Credited!",
            message: `You earned ₹${bonusAmt.toFixed(2)} referral bonus from ${user.username}'s deposit.`,
            read: false,
            createdAt: new Date(),
          });
        }
      }
    } else if (tx.type === "usdt_sell") {
      const currentEarned = parseFloat(String(user.earnedCommission || "0"));
      const currentEarnings = parseFloat(String(user.totalEarnings || "0"));
      await updateUser(user.id, {
        earnedCommission: ((Number.isFinite(currentEarned) ? currentEarned : 0) + txAmount).toFixed(2),
        totalEarnings: ((Number.isFinite(currentEarnings) ? currentEarnings : 0) + txAmount).toFixed(2),
      });
    }

    const updatedTx = await updateTransaction(id, {
      status: "approved",
      approvedAt: new Date().toISOString(),
    });
    return updatedTx;
  } finally {
    processingApprovalIds.delete(id);
  }
}

// --- 3. BANK ACCOUNT QUERIES (COLLECTION: bankAccounts) ---
export async function getBankAccounts(userId?: string, forceRefresh = false): Promise<any[]> {
  const isScoped = Boolean(userId && userId !== "all");
  if (!forceRefresh) {
    if (isScoped) {
      const cached = getCached(userBankAccountsCache.get(userId!));
      if (cached) return cached;
    } else {
      const cached = getCached(bankAccountsAllCache);
      if (cached) return cached;
    }
  }
  const cacheKey = isScoped ? `banks:${userId}` : "banks:all";
  return dedupeRead(cacheKey, async () => {
    try {
      const q = isScoped
        ? query(collection(firestoreDb, "bankAccounts"), where("userId", "==", userId), limit(25))
        : query(collection(firestoreDb, "bankAccounts"), limit(500));
      const snap = await getDocs(q);
      const list = snap.docs
        .map((d) => normalizeBankAccount({ ...d.data(), id: d.data()?.id || d.id }))
        .filter(Boolean);
      if (isScoped) {
        setMapCache(userBankAccountsCache, userId!, list, CACHE_TTL_USER_SUB_MS);
      } else {
        bankAccountsAllCache = { data: list, expiresAt: Date.now() + CACHE_TTL_COLLECTION_MS };
      }
      return list;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "bankAccounts");
    }
  });
}

export async function getBankAccountById(id: string) {
  if (!id) return null;
  try {
    const snap = await getDoc(doc(firestoreDb, "bankAccounts", id));
    if (!snap.exists()) return null;
    return normalizeBankAccount({ ...snap.data(), id: snap.data()?.id || snap.id });
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `bankAccounts/${id}`);
  }
}

export async function createBankAccount(account: any) {
  const id = account.id || "bank-" + Date.now() + "-" + Math.random().toString(36).substring(2, 5);
  const accountData = {
    ...account,
    id,
    isActive: account.isActive !== undefined ? Boolean(account.isActive) : false,
  };

  try {
    await setDoc(doc(firestoreDb, "bankAccounts", id), sanitizeForFirestore(accountData));
    invalidateBankCaches(accountData.userId);
    return normalizeBankAccount(accountData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `bankAccounts/${id}`);
  }
}

export async function saveBankAccount(account: any) {
  if (account?.id) {
    return await updateBankAccount(account.id, account);
  }
  return await createBankAccount(account);
}

export async function updateBankAccount(id: string, data: any) {
  if (!id) return null;
  const updateData: any = { ...data };
  delete updateData.id;

  try {
    await setDoc(
      doc(firestoreDb, "bankAccounts", id),
      sanitizeForFirestore(updateData),
      { merge: true }
    );
    invalidateBankCaches(updateData.userId);
    return normalizeBankAccount({ id, ...updateData });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bankAccounts/${id}`);
  }
}

export async function deleteBankAccount(id: string) {
  if (!id) return null;
  const existing = await getBankAccountById(id);
  try {
    await deleteDoc(doc(firestoreDb, "bankAccounts", id));
    invalidateBankCaches(existing?.userId);
    return existing;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `bankAccounts/${id}`);
  }
}

// --- 4. SUPPORT TICKET QUERIES (COLLECTION: supportTickets) ---
export async function getSupportTickets(userId?: string, forceRefresh = false): Promise<any[]> {
  const isScoped = Boolean(userId && userId !== "all");
  if (!forceRefresh) {
    if (isScoped) {
      const cached = getCached(userSupportTicketsCache.get(userId!));
      if (cached) return cached;
    } else {
      const cached = getCached(supportTicketsAllCache);
      if (cached) return cached;
    }
  }
  const cacheKey = isScoped ? `tickets:${userId}` : "tickets:all";
  return dedupeRead(cacheKey, async () => {
    try {
      const q = isScoped
        ? query(collection(firestoreDb, "supportTickets"), where("userId", "==", userId), limit(50))
        : query(collection(firestoreDb, "supportTickets"), limit(200));
      const snap = await getDocs(q);
      const list = snap.docs
        .map((d) => normalizeSupportTicket({ ...d.data(), id: d.data()?.id || d.id }))
        .filter(Boolean)
        .sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt));
      if (isScoped) {
        setMapCache(userSupportTicketsCache, userId!, list, CACHE_TTL_USER_SUB_MS);
      } else {
        supportTicketsAllCache = { data: list, expiresAt: Date.now() + CACHE_TTL_COLLECTION_MS };
      }
      return list;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "supportTickets");
    }
  });
}

export async function saveSupportTicket(ticket: any) {
  const id = ticket.id || "ticket-" + Date.now();
  const ticketData = {
    ...ticket,
    id,
    status: ticket.status || "open",
    replies: parseJsonArray(ticket.replies),
    createdAt: normalizeDateValue(ticket.createdAt) || new Date(),
  };

  try {
    await setDoc(doc(firestoreDb, "supportTickets", id), sanitizeForFirestore(ticketData), {
      merge: true,
    });
    invalidateTicketCaches(ticketData.userId);
    return normalizeSupportTicket(ticketData);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `supportTickets/${id}`);
  }
}

export async function updateSupportTicket(id: string, data: any) {
  if (!id) return null;
  const updateData: any = { ...data };
  delete updateData.id;
  if (updateData.createdAt !== undefined) {
    updateData.createdAt = normalizeDateValue(updateData.createdAt) || new Date();
  }

  try {
    await setDoc(
      doc(firestoreDb, "supportTickets", id),
      sanitizeForFirestore(updateData),
      { merge: true }
    );
    invalidateTicketCaches(updateData.userId);
    return { id, ...updateData };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `supportTickets/${id}`);
  }
}

// --- 5. NOTIFICATION QUERIES (COLLECTION: notifications) ---
export async function getNotifications(userId?: string, forceRefresh = false): Promise<any[]> {
  const key = userId || "__all__";
  if (!forceRefresh) {
    const cached = getCached(userNotificationsCache.get(key));
    if (cached) return cached;
  }
  return dedupeRead(`notifs:${key}`, async () => {
    try {
      const q = userId
        ? query(collection(firestoreDb, "notifications"), where("userId", "==", userId), limit(25))
        : query(collection(firestoreDb, "notifications"), limit(25));
      const snap = await getDocs(q);
      const list = snap.docs
        .map((d) => {
          const raw = d.data() || {};
          return {
            ...raw,
            id: raw.id || d.id,
            read: Boolean(raw.read),
            createdAt: normalizeDateValue(raw.createdAt) || new Date(),
          };
        })
        .sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt))
        .slice(0, 25);
      setMapCache(userNotificationsCache, key, list, CACHE_TTL_USER_SUB_MS);
      return list;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "notifications");
    }
  });
}

export async function createNotification(notif: any) {
  const id = notif.id || "notif-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6);
  const createdAt = normalizeDateValue(notif.createdAt) || new Date();
  const notifData = {
    ...notif,
    id,
    read: notif.read !== undefined ? Boolean(notif.read) : false,
    createdAt,
  };

  try {
    await setDoc(doc(firestoreDb, "notifications", id), sanitizeForFirestore(notifData));
    invalidateNotificationCaches(notifData.userId);
    return notifData;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function saveNotification(notif: any) {
  const id = notif.id || "notif-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6);
  const createdAt = normalizeDateValue(notif.createdAt) || new Date();
  const notifData = {
    ...notif,
    id,
    read: notif.read !== undefined ? Boolean(notif.read) : false,
    createdAt,
  };

  try {
    await setDoc(doc(firestoreDb, "notifications", id), sanitizeForFirestore(notifData), {
      merge: true,
    });
    invalidateNotificationCaches(notifData.userId);
    return notifData;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `notifications/${id}`);
  }
}

export async function broadcastNotificationBatch(
  userIds: string[],
  payload: { title: string; message: string }
) {
  const validIds = userIds.filter(Boolean);
  if (validIds.length === 0) return 0;
  const createdAt = new Date();
  const BATCH_SIZE = 400;
  try {
    for (let i = 0; i < validIds.length; i += BATCH_SIZE) {
      const batch = writeBatch(firestoreDb);
      for (const uid of validIds.slice(i, i + BATCH_SIZE)) {
        const id = "notif-custom-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7);
        batch.set(
          doc(firestoreDb, "notifications", id),
          sanitizeForFirestore({
            id,
            userId: uid,
            title: payload.title,
            message: payload.message,
            read: false,
            createdAt,
          })
        );
      }
      await batch.commit();
    }
    invalidateNotificationCaches();
    return validIds.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "notifications");
  }
}

export async function markNotificationRead(id: string) {
  if (!id) return null;
  try {
    await setDoc(doc(firestoreDb, "notifications", id), { read: true }, { merge: true });
    invalidateNotificationCaches();
    return { id, read: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
  }
}

// --- 6. SITE SETTINGS QUERIES (DOCUMENT: settings/admin) ---
export async function getSiteSettings(forceRefresh = false) {
  if (!forceRefresh) {
    const cached = getCached(siteSettingsCache);
    if (cached) return cached;
  }
  return dedupeRead("settings:admin", async () => {
    try {
      const snap = await getDoc(doc(firestoreDb, "settings", "admin"));
      if (!snap.exists()) return null;
      const normalized = normalizeSiteSettings(snap.data());
      siteSettingsCache = { data: normalized, expiresAt: Date.now() + CACHE_TTL_SETTINGS_MS };
      return normalized;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, "settings/admin");
    }
  });
}

export async function saveSiteSettings(data: any) {
  const updateData: any = { ...data, id: "admin" };
  if (updateData.adminBanks !== undefined) {
    updateData.adminBanks = parseJsonArray(updateData.adminBanks);
  }
  if (updateData.minDeposit !== undefined) updateData.minDeposit = String(updateData.minDeposit);
  if (updateData.minWithdraw !== undefined) updateData.minWithdraw = String(updateData.minWithdraw);
  if (updateData.usdtBuyRate !== undefined) updateData.usdtBuyRate = String(updateData.usdtBuyRate);
  if (updateData.usdtSellRate !== undefined) updateData.usdtSellRate = String(updateData.usdtSellRate);
  if (updateData.cleanFundRate !== undefined) updateData.cleanFundRate = String(updateData.cleanFundRate);
  if (updateData.stockFundRate !== undefined) updateData.stockFundRate = String(updateData.stockFundRate);
  if (updateData.ratFundRate !== undefined) updateData.ratFundRate = String(updateData.ratFundRate);

  try {
    await setDoc(doc(firestoreDb, "settings", "admin"), sanitizeForFirestore(updateData), {
      merge: true,
    });
    const prev = getCached(siteSettingsCache) || {};
    const normalized = normalizeSiteSettings({ ...prev, ...updateData });
    siteSettingsCache = { data: normalized, expiresAt: Date.now() + CACHE_TTL_SETTINGS_MS };
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "settings/admin");
  }
}

const IST_OFFSET_MS = 330 * 60 * 1000;

export function getIstDateKey(nowMs: number = Date.now()): string {
  const safeMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(safeMs));
  } catch {
    return new Date(safeMs + IST_OFFSET_MS).toISOString().slice(0, 10);
  }
}

/**
 * Ensures live ticker volume (₹5,00,000 target), live ticker feed, and earned commission
 * reset automatically to 0 once per calendar day at 12:00 AM IST (Asia/Kolkata) in Cloud Firestore.
 */
export async function ensureDailyMidnightReset(overrideDateKey?: string): Promise<boolean> {
  const todayKey =
    overrideDateKey && /^\d{4}-\d{2}-\d{2}$/.test(overrideDateKey)
      ? overrideDateKey
      : getIstDateKey();

  if (lastVerifiedDailyResetDate === todayKey) {
    return false;
  }
  if (dailyResetInFlightPromise) {
    return dailyResetInFlightPromise;
  }

  const runner = (async (): Promise<boolean> => {
    try {
      const settings = await getSiteSettings(false);
      if (!settings) {
        return false;
      }

      const storedDate =
        typeof settings.lastDailyResetDate === "string"
          ? settings.lastDailyResetDate.trim()
          : "";

      // First-time initialization: record today's IST date without wiping current balances mid-day
      if (!storedDate || !/^\d{4}-\d{2}-\d{2}$/.test(storedDate)) {
        await setDoc(
          doc(firestoreDb, "settings", "admin"),
          { lastDailyResetDate: todayKey },
          { merge: true }
        );
        lastVerifiedDailyResetDate = todayKey;
        return false;
      }

      if (storedDate >= todayKey) {
        lastVerifiedDailyResetDate = todayKey;
        return false;
      }

      // New IST day: reset only users with non-zero daily values directly in Firestore
      const usersSnap = await getDocs(collection(firestoreDb, "users"));
      const toReset = usersSnap.docs.filter((d) => {
        const u = d.data() || {};
        const vol = parseFloat(String(u.liveTickerVolume ?? u.live_ticker_volume ?? "0"));
        const comm = parseFloat(String(u.earnedCommission ?? u.earned_commission ?? "0"));
        const feed = parseJsonArray(u.liveTickerFeed ?? u.live_ticker_feed);
        return (Number.isFinite(vol) && vol > 0) || (Number.isFinite(comm) && comm > 0) || feed.length > 0;
      });

      const BATCH_SIZE = 400;
      for (let i = 0; i < toReset.length; i += BATCH_SIZE) {
        const batch = writeBatch(firestoreDb);
        for (const d of toReset.slice(i, i + BATCH_SIZE)) {
          batch.update(d.ref, {
            earnedCommission: "0.00",
            liveTickerVolume: "0.00",
            liveTickerFeed: [],
          });
        }
        await batch.commit();
      }

      await setDoc(
        doc(firestoreDb, "settings", "admin"),
        { lastDailyResetDate: todayKey },
        { merge: true }
      );
      siteSettingsCache = null;
      usersListCache = null;
      userByIdCache.clear();

      lastVerifiedDailyResetDate = todayKey;
      console.log(
        `[DAILY RESET] Midnight IST (${todayKey}) Firestore reset completed for ${toReset.length} user(s) (previous: ${storedDate}).`
      );
      return true;
    } catch (err: any) {
      console.error("[DAILY RESET ERROR]", err?.message || err);
      return false;
    }
  })();

  dailyResetInFlightPromise = runner;
  try {
    return await runner;
  } finally {
    if (dailyResetInFlightPromise === runner) {
      dailyResetInFlightPromise = null;
    }
  }
}

// --- 7. LOGIN HISTORY QUERIES (COLLECTION: loginHistory) ---
export async function getLoginHistory(userId: string): Promise<any[]> {
  if (!userId) return [];
  try {
    const snap = await getDocs(
      query(collection(firestoreDb, "loginHistory"), where("userId", "==", userId), limit(25))
    );
    return snap.docs
      .map((d) => {
        const raw = d.data() || {};
        return {
          ...raw,
          id: raw.id || d.id,
          timestamp: normalizeDateValue(raw.timestamp) || new Date(),
        };
      })
      .sort((a, b) => normalizeTimestampMs(b.timestamp) - normalizeTimestampMs(a.timestamp))
      .slice(0, 25);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "loginHistory");
  }
}

export async function addLoginHistory(entry: any) {
  const id = entry.id || "log-" + Date.now() + "-" + Math.random().toString(36).substring(2, 5);
  const data = {
    ...entry,
    id,
    timestamp: normalizeDateValue(entry.timestamp) || new Date(),
  };

  try {
    await setDoc(doc(firestoreDb, "loginHistory", id), sanitizeForFirestore(data));
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `loginHistory/${id}`);
  }
}

// --- 8. USER ACTIVITY LOGS (COLLECTION: userActivity) ---
export async function appendLocalUserActivity(
  userId: string,
  entry: { action: string; timestamp?: string; ip?: string; device?: string }
) {
  if (!userId) return;
  try {
    const user = await getUserById(userId);
    if (!user) return;
    const history = Array.isArray(user.loginHistory) ? [...user.loginHistory] : [];
    history.push({
      action: entry.action,
      timestamp: entry.timestamp || new Date().toISOString(),
      ip: entry.ip || "",
      device: entry.device || "",
    });
    const trimmed = history.slice(-25);
    await setDoc(
      doc(firestoreDb, "users", userId),
      sanitizeForFirestore({
        lastActive: new Date(),
        loginHistory: trimmed,
      }),
      { merge: true }
    );
  } catch (err: any) {
    console.warn("[FIRESTORE ACTIVITY APPEND WARNING]", err?.message || err);
  }
}

export async function addUserActivityLog(log: {
  id?: string;
  userId: string;
  activityType: string;
  activityDescription: string;
  metadata?: any;
}) {
  const id = log.id || "act-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6);
  const data = {
    id,
    userId: log.userId,
    activityType: log.activityType,
    activityDescription: log.activityDescription,
    metadata: log.metadata || {},
    createdAt: new Date(),
  };

  try {
    await setDoc(doc(firestoreDb, "userActivity", id), sanitizeForFirestore(data));
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `userActivity/${id}`);
  }
}

export async function getUserActivityLogs(options: {
  page?: number;
  limit?: number;
  userId?: string;
  search?: string;
  type?: string;
  startDate?: string;
  endDate?: string;
}) {
  try {
    const page = options.page || 1;
    const limitVal = Math.min(options.limit || 25, 25);
    const offset = (page - 1) * limitVal;

    const actSnap = await getDocs(
      options.userId
        ? query(collection(firestoreDb, "userActivity"), where("userId", "==", options.userId), limit(50))
        : query(collection(firestoreDb, "userActivity"), limit(50))
    );

    let logs: any[] = actSnap.docs.map((d) => {
      const raw = d.data() || {};
      return {
        ...raw,
        id: raw.id || d.id,
        createdAt: normalizeDateValue(raw.createdAt ?? raw.timestamp) || new Date(),
      };
    });

    logs.sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt));

    if (options.type && options.type !== "all") {
      logs = logs.filter((log) => log.activityType === options.type);
    }
    if (options.startDate) {
      const start = new Date(options.startDate).getTime();
      logs = logs.filter((log) => normalizeTimestampMs(log.createdAt) >= start);
    }
    if (options.endDate) {
      const end = new Date(options.endDate);
      end.setDate(end.getDate() + 1);
      const endTime = end.getTime();
      logs = logs.filter((log) => normalizeTimestampMs(log.createdAt) < endTime);
    }

    // Resolve ONLY the unique userIds referenced by these logs (max 25–50 cached getDoc calls, never lists users)
    const uniqueUserIds = Array.from(new Set(logs.map((log) => log.userId).filter(Boolean))).slice(0, 50);
    const resolvedUsers = await Promise.all(uniqueUserIds.map((uid) => getUserById(uid).catch(() => null)));
    const userMap = new Map<string, any>();
    for (const u of resolvedUsers) {
      if (u?.id) userMap.set(u.id, u);
    }

    let joinedLogs = logs.map((log) => {
      const u = userMap.get(log.userId);
      return {
        ...log,
        username: u ? u.username : "Unknown",
        email: u ? u.email : "",
        lastActive: u ? u.lastActive : null,
      };
    });

    if (options.search) {
      const queryStr = options.search.trim().toLowerCase();
      joinedLogs = joinedLogs.filter(
        (log) =>
          (log.username && String(log.username).toLowerCase().includes(queryStr)) ||
          (log.email && String(log.email).toLowerCase().includes(queryStr)) ||
          (log.activityDescription && String(log.activityDescription).toLowerCase().includes(queryStr))
      );
    }

    const total = joinedLogs.length;
    return {
      logs: joinedLogs.slice(offset, offset + limitVal),
      total,
      page,
      limit: limitVal,
      totalPages: Math.ceil(total / limitVal),
    };
  } catch (err: any) {
    console.error("getUserActivityLogs failed:", err?.message || err);
    return {
      logs: [],
      total: 0,
      page: options.page || 1,
      limit: options.limit || 25,
      totalPages: 0,
    };
  }
}

// --- 9. PRESENCE HELPERS (stored directly on users/{userId}) ---
export async function updateUserPresence(userId: string, isOnline: boolean) {
  if (!userId) return;
  try {
    const now = new Date();
    await setDoc(
      doc(firestoreDb, "users", userId),
      {
        isOnline: Boolean(isOnline),
        lastActive: now,
      },
      { merge: true }
    );
    const cached = getCached(userByIdCache.get(userId));
    if (cached) {
      patchCachedUser(userId, { ...cached, isOnline: Boolean(isOnline), lastActive: now });
    }
  } catch (err: any) {
    console.warn("[FIRESTORE PRESENCE WARNING]", err?.message || err);
  }
}

export async function getAllPresenceMap(
  _forceRefresh = false
): Promise<Record<string, { isOnline?: boolean; lastActive?: string }>> {
  return {};
}
