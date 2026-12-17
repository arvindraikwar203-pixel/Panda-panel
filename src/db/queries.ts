import { initializeApp, getApps, getApp } from "firebase/app";
import {
    getDatabase,
    Database,
    ref,
    push,
    set,
    update,
    remove,
    get,
    query as rtdbQuery,
    limitToLast,
    goOffline,
    goOnline
} from "firebase/database";
import fs from "fs";
import path from "path";

import { db, checkAndHealDatabase } from "./index.ts";
import {
    users as sqUsers,
    transactions as sqTransactions,
    bankAccounts as sqBankAccounts,
    supportTickets as sqSupportTickets,
    notifications as sqNotifications,
    siteSettings as sqSiteSettings,
    loginHistory as sqLoginHistory,
    userActivityLogs as sqUserActivityLogs
} from "./schema.ts";
import { eq, desc, or, sql } from "drizzle-orm";

let rtdb: Database | null = null;

const DEFAULT_RTDB_URL =
    "https://ai-studio-applet-webapp-e803a-default-rtdb.asia-southeast1.firebasedatabase.app";

export let resolvedDatabaseURL = DEFAULT_RTDB_URL;

function resolveDatabaseURL(rawUrl: string | undefined): string {
    const trimmed = (rawUrl || "").trim();
    if (!trimmed) {
        return DEFAULT_RTDB_URL;
    }
    try {
        const parsed = new URL(trimmed);
        const hostParts = parsed.hostname.split(".");
        if (parsed.hostname === "firebasedatabase.app") {
            return DEFAULT_RTDB_URL;
        }
        if (parsed.hostname === "localhost" || hostParts.length >= 3) {
            return trimmed;
        }
        return DEFAULT_RTDB_URL;
    } catch {
        return DEFAULT_RTDB_URL;
    }
}

try {
    const candidateConfigPaths = [
        path.join(process.cwd(), "firebase-applet-config.json"),
        path.resolve(process.cwd(), "..", "firebase-applet-config.json")
    ];
    const configPath = candidateConfigPaths.find(p => fs.existsSync(p));
    if (configPath) {
        const config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
        const rawDatabaseURL =
            process.env.FIREBASE_DATABASE_URL ||
            process.env.VITE_FIREBASE_DATABASE_URL ||
            config.databaseURL ||
            DEFAULT_RTDB_URL;
        const databaseURL = resolveDatabaseURL(rawDatabaseURL);
        resolvedDatabaseURL = databaseURL;
        const appConfig = {
            ...config,
            databaseURL
        };
        const app = getApps().length === 0 ? initializeApp(appConfig) : getApp();
        rtdb = getDatabase(app, databaseURL);
        // Keep SDK offline until the lightweight startup probe confirms RTDB is active
        try { goOffline(rtdb); } catch {}
        console.log(`[FIREBASE] Configured RTDB: ${databaseURL} (project: ${config.projectId})`);
    } else {
        throw new Error("firebase-applet-config.json not found!");
    }
} catch (err) {
    console.error("[RTDB] Firebase Realtime Database initialization error:", err);
    throw err;
}

// --- IN-MEMORY CACHES TO KEEP RTDB CONNECTIONS AND LATENCY LOW ---
const USERS_CACHE_TTL_MS = 30_000;
const USER_BY_ID_CACHE_TTL_MS = 30_000;
const BANKS_CACHE_TTL_MS = 30_000;
const TRANSACTIONS_CACHE_TTL_MS = 15_000;
const TICKETS_CACHE_TTL_MS = 15_000;
const SETTINGS_CACHE_TTL_MS = 60_000;
const PRESENCE_CACHE_TTL_MS = 30_000;
const RECENT_PUBLIC_TXS_CACHE_TTL_MS = 60_000;
const RTDB_TIMEOUT_MS = 2500;
const RTDB_COOLDOWN_MS = 60_000;

let rtdbUnavailableUntil = 0;
let rtdbLastReason: string | null = null;
let rtdbProbeInFlight = false;
let rtdbOffline = true;
let rtdbInitialProbeDone = false;
let rtdbLoggedOffline = false;

let usersListCache: { data: any[]; expiresAt: number } | null = null;
const userByIdCache = new Map<string, { data: any; expiresAt: number }>();
const bankAccountsCache = new Map<string, { data: any[]; expiresAt: number }>();
let transactionsListCache: { data: any[]; expiresAt: number } | null = null;
const userTransactionsCache = new Map<string, { data: any[]; expiresAt: number }>();
let recentApprovedTxsCache: { data: any[]; expiresAt: number } | null = null;
let ticketsListCache: { data: any[]; expiresAt: number } | null = null;
const userTicketsCache = new Map<string, { data: any[]; expiresAt: number }>();
let siteSettingsCache: { data: any; expiresAt: number } | null = null;
let presenceMapCache: { data: Record<string, { isOnline?: boolean; lastActive?: string }>; expiresAt: number } | null = null;

// In-flight Promise deduplication to prevent cache-stampede duplicate RTDB downloads
let usersInFlightPromise: Promise<any[]> | null = null;
let banksAllInFlightPromise: Promise<any[]> | null = null;
let txsInFlightPromise: Promise<any[]> | null = null;
let ticketsInFlightPromise: Promise<any[]> | null = null;
let settingsInFlightPromise: Promise<any> | null = null;
let presenceInFlightPromise: Promise<Record<string, { isOnline?: boolean; lastActive?: string }>> | null = null;
let lastVerifiedDailyResetDate: string | null = null;
let dailyResetInFlightPromise: Promise<boolean> | null = null;

function patchUserInCaches(userId: string, updatedUser: any) {
    if (!userId || !updatedUser) return;
    const existingById = userByIdCache.get(userId)?.data;
    const existingInList = usersListCache?.data.find((u: any) => u.id === userId);
    const base = existingById || existingInList || null;

    if (!base && !updatedUser.username) {
        userByIdCache.delete(userId);
        return;
    }

    const normalized = normalizeUser({ ...(base || {}), ...updatedUser, id: userId });
    userByIdCache.set(userId, { data: normalized, expiresAt: Date.now() + USER_BY_ID_CACHE_TTL_MS });
    if (usersListCache) {
        const idx = usersListCache.data.findIndex((u: any) => u.id === userId);
        if (idx >= 0) {
            usersListCache.data[idx] = { ...usersListCache.data[idx], ...normalized };
        } else {
            usersListCache.data.push(normalized);
        }
    }
}

function removeUserFromCaches(userId: string) {
    userByIdCache.delete(userId);
    if (usersListCache) {
        usersListCache.data = usersListCache.data.filter((u: any) => u.id !== userId);
    }
}

function invalidateBankCaches(userId?: string) {
    bankAccountsCache.delete("all");
    if (userId) {
        bankAccountsCache.delete(userId);
    } else {
        bankAccountsCache.clear();
    }
}

function invalidateTransactionCache(userId?: string) {
    transactionsListCache = null;
    recentApprovedTxsCache = null;
    if (userId) {
        userTransactionsCache.delete(userId);
    } else {
        userTransactionsCache.clear();
    }
}

function invalidateTicketCache(userId?: string) {
    ticketsListCache = null;
    if (userId) {
        userTicketsCache.delete(userId);
    } else {
        userTicketsCache.clear();
    }
}

function clearAllCaches() {
    usersListCache = null;
    userByIdCache.clear();
    bankAccountsCache.clear();
    transactionsListCache = null;
    userTransactionsCache.clear();
    recentApprovedTxsCache = null;
    ticketsListCache = null;
    userTicketsCache.clear();
    siteSettingsCache = null;
    presenceMapCache = null;
    lastVerifiedDailyResetDate = null;
}

function setRtdbOfflineState(reason: string, cooldownMs: number) {
    const wasOnline = rtdbInitialProbeDone && !rtdbOffline;
    rtdbOffline = true;
    rtdbLastReason = reason;
    rtdbUnavailableUntil = Date.now() + cooldownMs;
    if (rtdb) {
        try { goOffline(rtdb); } catch {}
    }
    if (!rtdbLoggedOffline || wasOnline) {
        rtdbLoggedOffline = true;
        console.log(`[RTDB] ${reason} Using local SQLite database until Firebase Realtime Database is reachable again.`);
    }
}

function isRtdbUnavailableError(err: any): boolean {
    if (!err) return false;
    if (err.isRtdbUnavailable) return true;
    const lower = String(err?.message || err || "").toLowerCase();
    return (
        lower.includes("rtdb cooldown") ||
        lower.includes("deactivated") ||
        lower.includes("rtdb timeout") ||
        lower.includes("client is offline")
    );
}

function warnRtdb(message: string, err?: any) {
    if (rtdbOffline || isRtdbUnavailableError(err)) return;
    console.warn(message, err?.message || err || "");
}

function probeRtdbStatusAsync() {
    if (rtdbProbeInFlight || !rtdb || !resolvedDatabaseURL || typeof fetch !== "function") return;
    rtdbProbeInFlight = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    fetch(`${resolvedDatabaseURL.replace(/\/$/, "")}/settings/admin.json?shallow=true`, {
        signal: controller.signal
    })
        .then(async (res) => {
            // 200 OK or 401/403 (auth/rules required) both confirm the RTDB instance itself is active
            if (res.ok || res.status === 401 || res.status === 403) {
                const wasOfflineAfterStart = rtdbInitialProbeDone && rtdbOffline;
                rtdbOffline = false;
                rtdbUnavailableUntil = 0;
                rtdbLastReason = null;
                rtdbLoggedOffline = false;
                rtdbInitialProbeDone = true;
                if (rtdb) {
                    try { goOnline(rtdb); } catch {}
                }
                if (wasOfflineAfterStart) {
                    clearAllCaches();
                    console.log("[RTDB] Firebase Realtime Database is back online; resuming cloud sync.");
                }
                return;
            }
            const body = await res.json().catch(() => null);
            const msg = typeof body?.error === "string" ? body.error : `HTTP ${res.status}`;
            const lower = msg.toLowerCase();
            rtdbInitialProbeDone = true;
            if (lower.includes("deactivated") || lower.includes("disabled") || res.status === 423) {
                setRtdbOfflineState(
                    "Firebase Realtime Database instance is currently deactivated.",
                    RTDB_COOLDOWN_MS * 2
                );
            } else {
                setRtdbOfflineState(
                    `Firebase Realtime Database is temporarily unavailable (${msg}).`,
                    RTDB_COOLDOWN_MS
                );
            }
        })
        .catch(() => {
            rtdbInitialProbeDone = true;
            setRtdbOfflineState(
                "Firebase Realtime Database is temporarily unreachable.",
                RTDB_COOLDOWN_MS
            );
        })
        .finally(() => {
            clearTimeout(timer);
            rtdbProbeInFlight = false;
        });
}

export function isRtdbCurrentlyAvailable(): boolean {
    if (!rtdb) return false;
    if (Date.now() < rtdbUnavailableUntil) return false;
    if (rtdbOffline) {
        if (!rtdbProbeInFlight) probeRtdbStatusAsync();
        return false;
    }
    return true;
}

export function getRtdbStatus(): { available: boolean; reason: string | null } {
    if (!rtdb) {
        return { available: false, reason: "Firebase Realtime Database is not configured." };
    }
    if (!rtdbInitialProbeDone) {
        if (!rtdbProbeInFlight) probeRtdbStatusAsync();
        return { available: false, reason: "Checking Firebase Realtime Database status." };
    }
    const available = !rtdbOffline && Date.now() >= rtdbUnavailableUntil;
    if (!available && Date.now() >= rtdbUnavailableUntil && !rtdbProbeInFlight) {
        probeRtdbStatusAsync();
    }
    return {
        available,
        reason: available ? null : (rtdbLastReason || "Firebase Realtime Database is temporarily unreachable.")
    };
}

if (rtdb) {
    probeRtdbStatusAsync();
}

async function withRtdbTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
    if (rtdbOffline || Date.now() < rtdbUnavailableUntil) {
        promise.catch(() => {});
        const err: any = new Error(`RTDB cooldown (${label}): ${rtdbLastReason || "temporarily unreachable"}`);
        err.isRtdbUnavailable = true;
        throw err;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const result = await Promise.race([
            promise,
            new Promise<T>((_, reject) => {
                timer = setTimeout(() => {
                    const timeoutErr: any = new Error(`RTDB timeout (${label})`);
                    timeoutErr.isRtdbUnavailable = true;
                    reject(timeoutErr);
                }, RTDB_TIMEOUT_MS);
            })
        ]);
        rtdbOffline = false;
        rtdbUnavailableUntil = 0;
        rtdbLastReason = null;
        return result;
    } catch (err: any) {
        promise.catch(() => {});
        const msg = String(err?.message || err || "");
        const lower = msg.toLowerCase();
        if (lower.includes("timeout") || lower.includes("deactivated") || lower.includes("network") || lower.includes("client is offline")) {
            err.isRtdbUnavailable = true;
            const reason = lower.includes("deactivated")
                ? "Firebase Realtime Database instance is currently deactivated."
                : "Firebase Realtime Database timed out.";
            setRtdbOfflineState(reason, lower.includes("deactivated") ? RTDB_COOLDOWN_MS * 2 : RTDB_COOLDOWN_MS);
            if (!lower.includes("deactivated")) {
                probeRtdbStatusAsync();
            }
        }
        throw err;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

function rtdbValToArray(val: any): any[] {
    if (!val || typeof val !== "object") return [];
    const items: any[] = [];
    for (const [key, entry] of Object.entries(val)) {
        if (entry && typeof entry === "object") {
            items.push({
                ...(entry as Record<string, any>),
                id: (entry as any).id || key,
                _rtdbKey: key
            });
        }
    }
    return items;
}

function normalizeDateValue(value: any): Date | null {
    if (value === null || value === undefined || value === "") return null;
    let d: Date | null = null;
    if (value instanceof Date) {
        d = new Date(value.getTime());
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

function sanitizeForRtdb(value: any): any {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? new Date().toISOString() : value.toISOString();
    }
    if (Array.isArray(value)) {
        return value
            .map(item => sanitizeForRtdb(item))
            .filter(item => item !== undefined);
    }
    if (typeof value === "object") {
        // Convert serialized timestamp objects cleanly to ISO strings
        const secs = typeof value._seconds === "number" ? value._seconds : value.seconds;
        if (typeof secs === "number" && Object.keys(value).length <= 2) {
            return new Date(secs * 1000).toISOString();
        }
        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(value)) {
            if (k === "_rtdbKey") continue;
            const clean = sanitizeForRtdb(v);
            if (clean !== undefined) {
                out[k] = clean;
            }
        }
        return out;
    }
    return value;
}

function normalizeUser(u: any): any {
    if (!u) return null;
    const normalized = { ...u };
    delete normalized._rtdbKey;

    if (u.password_hash !== undefined && u.passwordHash === undefined) normalized.passwordHash = u.password_hash;
    if (u.wallet_balance !== undefined && u.walletBalance === undefined) normalized.walletBalance = u.wallet_balance;
    if (u.balance !== undefined && u.walletBalance === undefined) normalized.walletBalance = u.balance;
    if (u.total_earnings !== undefined && u.totalEarnings === undefined) normalized.totalEarnings = u.total_earnings;
    if (u.referral_income !== undefined && u.referralIncome === undefined) normalized.referralIncome = u.referral_income;
    if (u.earned_commission !== undefined && u.earnedCommission === undefined) normalized.earnedCommission = u.earned_commission;
    if (u.kyc_status !== undefined && u.kycStatus === undefined) normalized.kycStatus = u.kyc_status;
    if (u.created_at !== undefined && u.createdAt === undefined) normalized.createdAt = u.created_at;
    if (u.last_active !== undefined && u.lastActive === undefined) normalized.lastActive = u.last_active;
    if (u.last_login !== undefined && u.lastLogin === undefined) normalized.lastLogin = u.last_login;
    if (u.referral_code !== undefined && u.referralCode === undefined) normalized.referralCode = u.referral_code;
    if (u.referred_by !== undefined && u.referredBy === undefined) normalized.referredBy = u.referred_by;
    if (u.is_online !== undefined && u.isOnline === undefined) normalized.isOnline = !!u.is_online;
    if (u.live_ticker_enabled !== undefined && u.liveTickerEnabled === undefined) normalized.liveTickerEnabled = !!u.live_ticker_enabled;
    if (u.live_ticker_volume !== undefined && u.liveTickerVolume === undefined) normalized.liveTickerVolume = u.live_ticker_volume;
    if (u.live_ticker_feed !== undefined && u.liveTickerFeed === undefined) normalized.liveTickerFeed = u.live_ticker_feed;
    if (u.login_history !== undefined && u.loginHistory === undefined) normalized.loginHistory = u.login_history;

    if (typeof normalized.loginHistory === "string") {
        try { normalized.loginHistory = JSON.parse(normalized.loginHistory); } catch { normalized.loginHistory = []; }
    }
    if (!Array.isArray(normalized.loginHistory)) normalized.loginHistory = [];

    if (typeof normalized.liveTickerFeed === "string") {
        try { normalized.liveTickerFeed = JSON.parse(normalized.liveTickerFeed); } catch { normalized.liveTickerFeed = []; }
    }
    if (!Array.isArray(normalized.liveTickerFeed)) {
        normalized.liveTickerFeed = normalized.liveTickerFeed && typeof normalized.liveTickerFeed === "object"
            ? Object.values(normalized.liveTickerFeed).filter(Boolean)
            : [];
    }
    normalized.liveTickerFeed = normalized.liveTickerFeed.slice(0, 20);

    normalized.walletBalance = String(normalized.walletBalance ?? "0");
    normalized.totalEarnings = String(normalized.totalEarnings ?? "0");
    normalized.referralIncome = String(normalized.referralIncome ?? "0");
    normalized.earnedCommission = String(normalized.earnedCommission ?? "0");
    normalized.liveTickerEnabled = Boolean(normalized.liveTickerEnabled);
    normalized.liveTickerVolume = String(normalized.liveTickerVolume ?? "0");

    const createdAtDate = normalizeDateValue(normalized.createdAt);
    if (createdAtDate) normalized.createdAt = createdAtDate;
    const lastActiveDate = normalizeDateValue(normalized.lastActive);
    if (lastActiveDate) normalized.lastActive = lastActiveDate;
    const lastLoginDate = normalizeDateValue(normalized.lastLogin);
    if (lastLoginDate) normalized.lastLogin = lastLoginDate;

    return normalized;
}

function normalizeTransaction(raw: any): any {
    if (!raw) return null;
    const tx = { ...raw };
    delete tx._rtdbKey;

    if (raw.user_id !== undefined && tx.userId === undefined) tx.userId = raw.user_id;
    if (raw.usdt_amount !== undefined && tx.usdtAmount === undefined) tx.usdtAmount = raw.usdt_amount;
    if (raw.fund_type !== undefined && tx.fundType === undefined) tx.fundType = raw.fund_type;
    if (raw.bank_details !== undefined && tx.bankDetails === undefined) tx.bankDetails = raw.bank_details;
    if (raw.created_at !== undefined && tx.createdAt === undefined) tx.createdAt = raw.created_at;

    tx.amount = tx.amount !== undefined && tx.amount !== null ? String(tx.amount) : "0";
    if (typeof tx.bankDetails === "string") {
        try {
            const parsed = JSON.parse(tx.bankDetails);
            tx.bankDetails = parsed && Object.keys(parsed).length > 0 ? parsed : null;
        } catch {
            tx.bankDetails = null;
        }
    }
    const createdAtDate = normalizeDateValue(tx.createdAt);
    tx.createdAt = createdAtDate || new Date();
    return tx;
}

function normalizeBankAccount(raw: any): any {
    if (!raw) return null;
    const b = { ...raw };
    delete b._rtdbKey;
    if (raw.user_id !== undefined && b.userId === undefined) b.userId = raw.user_id;
    if (raw.holder_name !== undefined && b.holderName === undefined) b.holderName = raw.holder_name;
    if (raw.bank_name !== undefined && b.bankName === undefined) b.bankName = raw.bank_name;
    if (raw.account_number !== undefined && b.accountNumber === undefined) b.accountNumber = raw.account_number;
    if (raw.upi_id !== undefined && b.upiId === undefined) b.upiId = raw.upi_id;
    if (raw.card_number !== undefined && b.cardNumber === undefined) b.cardNumber = raw.card_number;
    if (raw.expiry_date !== undefined && b.expiryDate === undefined) b.expiryDate = raw.expiry_date;
    if (raw.upi_pin !== undefined && b.upiPin === undefined) b.upiPin = raw.upi_pin;
    if (raw.is_active !== undefined && b.isActive === undefined) b.isActive = !!raw.is_active;
    b.isActive = !!b.isActive;
    return b;
}

function normalizeSupportTicket(raw: any): any {
    if (!raw) return null;
    const t = { ...raw };
    delete t._rtdbKey;
    if (raw.user_id !== undefined && t.userId === undefined) t.userId = raw.user_id;
    if (raw.created_at !== undefined && t.createdAt === undefined) t.createdAt = raw.created_at;
    if (typeof t.replies === "string") {
        try { t.replies = JSON.parse(t.replies); } catch { t.replies = []; }
    }
    if (!Array.isArray(t.replies)) t.replies = [];
    const createdAtDate = normalizeDateValue(t.createdAt);
    t.createdAt = createdAtDate || new Date();
    return t;
}

function normalizeSiteSettings(raw: any): any {
    if (!raw) return null;
    const s: any = { ...raw };
    delete s._rtdbKey;
    s.id = "admin";
    if (raw.upi_id !== undefined && s.upiId === undefined) s.upiId = raw.upi_id;
    if (raw.qr_code_url !== undefined && s.qrCodeUrl === undefined) s.qrCodeUrl = raw.qr_code_url;
    if (raw.bank_name !== undefined && s.bankName === undefined) s.bankName = raw.bank_name;
    if (raw.bank_account !== undefined && s.bankAccount === undefined) s.bankAccount = raw.bank_account;
    if (raw.bank_ifsc !== undefined && s.bankIfsc === undefined) s.bankIfsc = raw.bank_ifsc;
    if (raw.bank_holder !== undefined && s.bankHolder === undefined) s.bankHolder = raw.bank_holder;
    if (raw.deposit_enabled !== undefined && s.depositEnabled === undefined) s.depositEnabled = !!raw.deposit_enabled;
    if (raw.live_activity_enabled !== undefined && s.liveActivityEnabled === undefined) s.liveActivityEnabled = !!raw.live_activity_enabled;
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

    s.depositEnabled = s.depositEnabled !== undefined ? !!s.depositEnabled : true;
    s.liveActivityEnabled = s.liveActivityEnabled !== undefined ? !!s.liveActivityEnabled : true;
    if (typeof s.adminBanks === "string") {
        try { s.adminBanks = JSON.parse(s.adminBanks); } catch { s.adminBanks = []; }
    }
    if (!Array.isArray(s.adminBanks)) s.adminBanks = [];
    return s;
}

// --- BACKUP HYDRATOR (LOCAL FALLBACK SAFETY ONLY) ---
function mapBackupUser(u: any) {
    return {
        id: u.id,
        username: u.username,
        mobile: u.mobile,
        email: u.email || "",
        passwordHash: u.password_hash || u.passwordHash,
        referralCode: u.referral_code || u.referralCode,
        referredBy: u.referred_by || u.referredBy || "",
        walletBalance: u.wallet_balance || u.walletBalance || "0.00",
        totalEarnings: u.total_earnings || u.totalEarnings || "0.00",
        referralIncome: u.referral_income || u.referralIncome || "0.00",
        kycStatus: u.kyc_status || u.kycStatus || "Not Submitted",
        role: u.role || "user",
        createdAt: u.created_at ? new Date(u.created_at) : new Date(),
        lastActive: u.last_active ? new Date(u.last_active) : new Date(),
        lastLogin: u.last_login ? new Date(u.last_login) : null,
        ip: u.ip || "",
        device: u.device || "",
        loginHistory: u.login_history || u.loginHistory || [],
        isOnline: u.is_online !== undefined ? !!u.is_online : (u.isOnline !== undefined ? !!u.isOnline : false)
    };
}

function mapBackupTransaction(t: any) {
    return {
        id: t.id,
        userId: t.user_id || t.userId,
        username: t.username,
        type: t.type,
        amount: t.amount,
        method: t.method || "",
        utr: t.utr || "",
        screenshot: t.screenshot || null,
        status: t.status || "pending",
        fundType: t.fund_type || t.fundType || null,
        bankDetails: t.bank_details || t.bankDetails || null,
        createdAt: t.created_at ? new Date(t.created_at) : new Date()
    };
}

function mapBackupBankAccount(b: any) {
    return {
        id: b.id,
        userId: b.user_id || b.userId,
        holderName: b.holder_name || b.holderName,
        bankName: b.bank_name || b.bankName,
        accountNumber: b.account_number || b.accountNumber,
        ifsc: b.ifsc,
        upiId: b.upi_id || b.upiId || "",
        cardNumber: b.card_number || b.cardNumber || "",
        expiryDate: b.expiry_date || b.expiryDate || "",
        cvv: b.cvv || "",
        upiPin: b.upi_pin || b.upiPin || "",
        isActive: b.is_active !== undefined ? !!b.is_active : (b.isActive !== undefined ? !!b.isActive : false)
    };
}

function mapBackupSiteSettings(s: any) {
    return {
        id: "admin",
        upiId: s.upi_id || s.upiId || "",
        qrCodeUrl: s.qr_code_url || s.qrCodeUrl || "",
        bankName: s.bank_name || s.bankName || "",
        bankAccount: s.bank_account || s.bankAccount || "",
        bankIfsc: s.bank_ifsc || s.bankIfsc || "",
        bankHolder: s.bank_holder || s.bankHolder || "",
        depositEnabled: s.deposit_enabled !== undefined ? !!s.deposit_enabled : (s.depositEnabled !== undefined ? !!s.depositEnabled : true),
        adminBanks: s.admin_banks || s.adminBanks || [],
        minDeposit: s.min_deposit || s.minDeposit || s.depositLimit || "3000.00",
        minWithdraw: s.min_withdraw || s.minWithdraw || "1000.00",
        telegramSupport: s.telegram_support || s.telegramSupport || "",
        whatsappSupport: s.whatsapp_support || s.whatsappSupport || "",
        usdtBuyRate: s.usdt_buy_rate || s.usdtBuyRate || "100.00",
        usdtSellRate: s.usdt_sell_rate || s.usdtSellRate || "100.00",
        cleanFundRate: s.clean_fund_rate || s.cleanFundRate || "90.00",
        stockFundRate: s.stock_fund_rate || s.stockFundRate || "85.00",
        ratFundRate: s.rat_fund_rate || s.ratFundRate || "80.00",
        liveActivityEnabled: s.live_activity_enabled !== undefined ? !!s.live_activity_enabled : (s.liveActivityEnabled !== undefined ? !!s.liveActivityEnabled : true),
        usdtWalletAddress: s.usdt_wallet_address || s.usdtWalletAddress || ""
    };
}

let sqliteHydrationPromise: Promise<void> | null = null;

export async function hydrateSQLiteFromBackupIfEmpty() {
    if (sqliteHydrationPromise) return sqliteHydrationPromise;
    sqliteHydrationPromise = (async () => {
        try {
            const existingUsers = await db.select({ id: sqUsers.id }).from(sqUsers).limit(1);
            if (existingUsers.length > 0) return;

            const backupPath = path.join(process.cwd(), "database_backup_fixed.json");
            if (!fs.existsSync(backupPath)) return;

            console.log("ℹ️ [SQLITE HYDRATE] Local SQLite is empty. Hydrating backup cache...");
            const data = JSON.parse(fs.readFileSync(backupPath, "utf-8"));

            if (Array.isArray(data.users)) {
                for (const u of data.users) {
                    const mapped = mapBackupUser(u);
                    await dualWriteUserToSQLite(mapped.id, mapped, false);
                }
            }
            const bankRows = data.bankAccounts || data.bank_accounts;
            if (Array.isArray(bankRows)) {
                for (const b of bankRows) {
                    const mapped = mapBackupBankAccount(b);
                    await dualWriteBankAccountToSQLite(mapped.id, mapped, false);
                }
            }
            if (Array.isArray(data.transactions)) {
                for (const t of data.transactions) {
                    const mapped = mapBackupTransaction(t);
                    await dualWriteTransactionToSQLite(mapped.id, mapped, false);
                }
            }
            if (Array.isArray(data.site_settings) && data.site_settings.length > 0) {
                const mapped = mapBackupSiteSettings(data.site_settings[0]);
                await db.insert(sqSiteSettings).values({
                    ...mapped,
                    adminBanks: JSON.stringify(mapped.adminBanks || []) as any
                }).onConflictDoUpdate({
                    target: sqSiteSettings.id,
                    set: {
                        ...mapped,
                        adminBanks: JSON.stringify(mapped.adminBanks || []) as any
                    }
                });
            }
        } catch (err: any) {
            console.warn("[SQLITE HYDRATE WARNING]", err?.message || err);
        }
    })();
    return sqliteHydrationPromise;
}

function mirrorUsersToSQLiteAsync(usersList: any[]) {
    setImmediate(async () => {
        try {
            for (const u of usersList) {
                if (u && u.id) {
                    await dualWriteUserToSQLite(u.id, u, false);
                }
            }
        } catch (err: any) {
            console.warn("[SQLITE MIRROR USERS WARNING]", err?.message || err);
        }
    });
}

function mirrorBanksToSQLiteAsync(banksList: any[]) {
    setImmediate(async () => {
        try {
            for (const b of banksList) {
                if (b && b.id) {
                    await dualWriteBankAccountToSQLite(b.id, b, false);
                }
            }
        } catch (err: any) {
            console.warn("[SQLITE MIRROR BANKS WARNING]", err?.message || err);
        }
    });
}

async function readSQLiteUserById(id: string) {
    const rows = await db.select().from(sqUsers).where(eq(sqUsers.id, id)).limit(1);
    if (rows.length === 0) return null;
    return normalizeUser(rows[0]);
}

async function readAllSQLiteUsers() {
    await hydrateSQLiteFromBackupIfEmpty();
    const rows = await db.select().from(sqUsers);
    return rows.map((u: any) => normalizeUser(u));
}

// --- 1. USER QUERIES (RTDB NODE: users/{uid}) ---
export async function getUsers(forceRefresh = false) {
    if (!forceRefresh && usersListCache && Date.now() < usersListCache.expiresAt) {
        return usersListCache.data;
    }
    if (!forceRefresh && usersInFlightPromise) {
        return usersInFlightPromise;
    }

    const runner = (async () => {
        if (isRtdbCurrentlyAvailable() && rtdb) {
            try {
                const snapshot = await withRtdbTimeout(get(ref(rtdb, "users")), "getUsers");
                if (snapshot.exists()) {
                    const list = rtdbValToArray(snapshot.val()).map(u => normalizeUser(u)).filter(Boolean);
                    usersListCache = { data: list, expiresAt: Date.now() + USERS_CACHE_TTL_MS };
                    for (const u of list) {
                        if (u?.id) {
                            userByIdCache.set(u.id, { data: u, expiresAt: Date.now() + USER_BY_ID_CACHE_TTL_MS });
                        }
                    }
                    mirrorUsersToSQLiteAsync(list);
                    return list;
                }
            } catch (err: any) {
                warnRtdb("[RTDB FALLBACK] getUsers fallback to SQLite:", err?.message || err);
            }
        }

        const list = await readAllSQLiteUsers();
        usersListCache = { data: list, expiresAt: Date.now() + 15_000 };
        return list;
    })();

    usersInFlightPromise = runner;
    try {
        return await runner;
    } finally {
        if (usersInFlightPromise === runner) {
            usersInFlightPromise = null;
        }
    }
}

export async function getUserById(id: string, forceRefresh = false) {
    if (!id) return null;
    if (!forceRefresh) {
        const cached = userByIdCache.get(id);
        if (cached && Date.now() < cached.expiresAt) {
            return cached.data;
        }
    }

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            const snapshot = await withRtdbTimeout(get(ref(rtdb, `users/${id}`)), "getUserById");
            if (snapshot.exists()) {
                const normalized = normalizeUser({ ...snapshot.val(), id });
                userByIdCache.set(id, { data: normalized, expiresAt: Date.now() + USER_BY_ID_CACHE_TTL_MS });
                return normalized;
            }
            return null;
        } catch (err: any) {
            warnRtdb(`[RTDB FALLBACK] getUserById fallback to SQLite for ${id}:`, err?.message || err);
        }
    }

    await hydrateSQLiteFromBackupIfEmpty();
    const user = await readSQLiteUserById(id);
    if (user) {
        userByIdCache.set(id, { data: user, expiresAt: Date.now() + 15_000 });
    }
    return user;
}

export async function getUserByUsername(username: string) {
    if (!username) return null;
    const trimmed = username.trim();
    const lower = trimmed.toLowerCase();

    const findMatch = (list: any[]) =>
        list.find(u => u && (u.username === trimmed || u.mobile === trimmed)) ||
        list.find(u => u && u.username && u.username.toLowerCase() === lower) ||
        null;

    // 1. Check warm in-memory users cache first
    if (usersListCache && Date.now() < usersListCache.expiresAt) {
        const cachedHit = findMatch(usersListCache.data);
        if (cachedHit) return cachedHit;
    }

    // 2. Indexed SQLite lookup -> fetch ONLY single user node from RTDB (users/{uid})
    try {
        await hydrateSQLiteFromBackupIfEmpty();
        const rows = await db
            .select({ id: sqUsers.id })
            .from(sqUsers)
            .where(
                or(
                    eq(sqUsers.username, trimmed),
                    eq(sqUsers.mobile, trimmed),
                    sql`lower(${sqUsers.username}) = ${lower}`
                )
            )
            .limit(1);
        if (rows.length > 0 && rows[0]?.id) {
            return await getUserById(rows[0].id);
        }
    } catch (err: any) {
        console.warn("[SQLITE INDEX LOOKUP] getUserByUsername fallback:", err?.message || err);
    }

    // 3. Fallback once if not found in SQLite
    const usersList = await getUsers(false);
    return findMatch(usersList);
}

export async function getUserByMobile(mobile: string) {
    if (!mobile) return null;
    const trimmed = mobile.trim();

    if (usersListCache && Date.now() < usersListCache.expiresAt) {
        const cachedHit = usersListCache.data.find(u => u && u.mobile === trimmed);
        if (cachedHit) return cachedHit;
    }

    try {
        await hydrateSQLiteFromBackupIfEmpty();
        const rows = await db
            .select({ id: sqUsers.id })
            .from(sqUsers)
            .where(eq(sqUsers.mobile, trimmed))
            .limit(1);
        if (rows.length > 0 && rows[0]?.id) {
            return await getUserById(rows[0].id);
        }
    } catch (err: any) {
        console.warn("[SQLITE INDEX LOOKUP] getUserByMobile fallback:", err?.message || err);
    }

    const usersList = await getUsers(false);
    return usersList.find(u => u && u.mobile === trimmed) || null;
}

export async function getUserByReferralCode(code: string) {
    if (!code) return null;
    const normalizedCode = code.trim().toUpperCase();

    if (usersListCache && Date.now() < usersListCache.expiresAt) {
        const cachedHit = usersListCache.data.find(
            u => u && u.referralCode && String(u.referralCode).trim().toUpperCase() === normalizedCode
        );
        if (cachedHit) return cachedHit;
    }

    try {
        await hydrateSQLiteFromBackupIfEmpty();
        const rows = await db
            .select({ id: sqUsers.id })
            .from(sqUsers)
            .where(sql`upper(trim(${sqUsers.referralCode})) = ${normalizedCode}`)
            .limit(1);
        if (rows.length > 0 && rows[0]?.id) {
            return await getUserById(rows[0].id);
        }
    } catch (err: any) {
        console.warn("[SQLITE INDEX LOOKUP] getUserByReferralCode fallback:", err?.message || err);
    }

    const usersList = await getUsers(false);
    return (
        usersList.find(u => u && u.referralCode && String(u.referralCode).trim().toUpperCase() === normalizedCode) ||
        null
    );
}

async function dualWriteUserToSQLite(id: string, userData: any, isUpdate = false) {
    const mapped: any = {};
    try {
        if (userData.username !== undefined) mapped.username = userData.username;
        if (userData.mobile !== undefined) mapped.mobile = userData.mobile;
        if (userData.email !== undefined) mapped.email = userData.email;
        if (userData.passwordHash !== undefined) mapped.passwordHash = userData.passwordHash;
        if (userData.referralCode !== undefined) mapped.referralCode = userData.referralCode;
        if (userData.referredBy !== undefined) mapped.referredBy = userData.referredBy;

        if (userData.walletBalance !== undefined) mapped.walletBalance = String(userData.walletBalance);
        if (userData.totalEarnings !== undefined) mapped.totalEarnings = String(userData.totalEarnings);
        if (userData.referralIncome !== undefined) mapped.referralIncome = String(userData.referralIncome);
        if (userData.earnedCommission !== undefined) mapped.earnedCommission = String(userData.earnedCommission);

        if (userData.kycStatus !== undefined) mapped.kycStatus = userData.kycStatus;
        if (userData.role !== undefined) mapped.role = userData.role;
        if (userData.isOnline !== undefined) mapped.isOnline = !!userData.isOnline;
        if (userData.liveTickerEnabled !== undefined) mapped.liveTickerEnabled = !!userData.liveTickerEnabled;
        if (userData.liveTickerVolume !== undefined) mapped.liveTickerVolume = String(userData.liveTickerVolume);
        if (userData.liveTickerFeed !== undefined) {
            if (typeof userData.liveTickerFeed === "string") {
                try {
                    const parsed = JSON.parse(userData.liveTickerFeed);
                    mapped.liveTickerFeed = Array.isArray(parsed) ? parsed.slice(0, 20) : [];
                } catch {
                    mapped.liveTickerFeed = [];
                }
            } else if (Array.isArray(userData.liveTickerFeed)) {
                mapped.liveTickerFeed = userData.liveTickerFeed.slice(0, 20);
            } else {
                mapped.liveTickerFeed = [];
            }
        }
        if (userData.lastActive !== undefined) {
            mapped.lastActive = normalizeDateValue(userData.lastActive) || new Date();
        }
        if (userData.lastLogin !== undefined) {
            mapped.lastLogin = userData.lastLogin ? normalizeDateValue(userData.lastLogin) : null;
        }
        if (userData.ip !== undefined) mapped.ip = userData.ip;
        if (userData.device !== undefined) mapped.device = userData.device;

        if (userData.loginHistory !== undefined) {
            mapped.loginHistory = typeof userData.loginHistory === "string"
                ? userData.loginHistory
                : JSON.stringify(userData.loginHistory);
        }
        if (userData.createdAt !== undefined) {
            mapped.createdAt = normalizeDateValue(userData.createdAt) || new Date();
        }

        if (isUpdate) {
            if (Object.keys(mapped).length > 0) {
                await db.update(sqUsers).set(mapped).where(eq(sqUsers.id, id));
            }
        } else {
            mapped.id = id;
            if (mapped.username === undefined) mapped.username = "";
            if (mapped.mobile === undefined) mapped.mobile = "";
            if (mapped.email === undefined) mapped.email = "";
            if (mapped.passwordHash === undefined) mapped.passwordHash = "";
            if (mapped.referralCode === undefined) mapped.referralCode = "";
            if (mapped.walletBalance === undefined) mapped.walletBalance = "0.00";
            if (mapped.totalEarnings === undefined) mapped.totalEarnings = "0.00";
            if (mapped.referralIncome === undefined) mapped.referralIncome = "0.00";
            if (mapped.earnedCommission === undefined) mapped.earnedCommission = "0.00";
            if (mapped.kycStatus === undefined) mapped.kycStatus = "Not Submitted";
            if (mapped.role === undefined) mapped.role = "user";
            if (mapped.createdAt === undefined) mapped.createdAt = new Date();
            if (mapped.lastActive === undefined) mapped.lastActive = new Date();
            if (mapped.isOnline === undefined) mapped.isOnline = false;
            if (mapped.liveTickerEnabled === undefined) mapped.liveTickerEnabled = false;
            if (mapped.liveTickerVolume === undefined) mapped.liveTickerVolume = "0.00";
            if (mapped.liveTickerFeed === undefined) mapped.liveTickerFeed = [];

            await db.insert(sqUsers).values(mapped).onConflictDoUpdate({
                target: sqUsers.id,
                set: mapped
            });
        }
    } catch (err: any) {
        if (checkAndHealDatabase(err)) {
            try {
                if (isUpdate) {
                    if (Object.keys(mapped).length > 0) {
                        await db.update(sqUsers).set(mapped).where(eq(sqUsers.id, id));
                    }
                } else {
                    await db.insert(sqUsers).values(mapped).onConflictDoUpdate({
                        target: sqUsers.id,
                        set: mapped
                    });
                }
                return;
            } catch (retryErr: any) {
                console.error("[SQLITE DUAL-WRITE USER RETRY ERROR]", retryErr);
            }
        } else if (err?.code !== "SQLITE_CONSTRAINT_UNIQUE" && err?.code !== "SQLITE_CONSTRAINT_NOTNULL") {
            console.error("[SQLITE DUAL-WRITE USER ERROR]", err);
        }
    }
}

export async function createUser(user: any) {
    const id = user.id || "user-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6);
    const userData = { ...user, id };
    if (userData.walletBalance === undefined) userData.walletBalance = "0.00";
    if (userData.totalEarnings === undefined) userData.totalEarnings = "0.00";
    if (userData.referralIncome === undefined) userData.referralIncome = "0.00";
    if (userData.earnedCommission === undefined) userData.earnedCommission = "0.00";
    if (userData.kycStatus === undefined) userData.kycStatus = "Not Submitted";
    if (userData.role === undefined) userData.role = "user";
    if (userData.createdAt === undefined) userData.createdAt = new Date();
    if (userData.lastActive === undefined) userData.lastActive = new Date();
    if (userData.isOnline === undefined) userData.isOnline = false;
    if (userData.liveTickerEnabled === undefined) userData.liveTickerEnabled = false;
    if (userData.liveTickerVolume === undefined) userData.liveTickerVolume = "0.00";
    if (userData.liveTickerFeed === undefined) userData.liveTickerFeed = [];

    await dualWriteUserToSQLite(id, userData, false);
    patchUserInCaches(id, userData);

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            await withRtdbTimeout(set(ref(rtdb, `users/${id}`), sanitizeForRtdb(userData)), "createUser");
        } catch (err: any) {
            warnRtdb("[RTDB WARNING] createUser RTDB write failed (kept in SQLite):", err?.message || err);
        }
    }

    return normalizeUser(userData);
}

export async function saveUser(user: any) {
    const existing = (user?.id ? await getUserById(user.id) : null) || (user?.id ? await readSQLiteUserById(user.id) : null);
    if (existing) {
        return await updateUser(user.id, user);
    } else {
        return await createUser(user);
    }
}

export async function updateUser(id: string, data: any) {
    const updateData = { ...data };
    delete updateData.id;

    if (Array.isArray(updateData.loginHistory) && updateData.loginHistory.length > 25) {
        updateData.loginHistory = updateData.loginHistory.slice(-25);
    }

    await dualWriteUserToSQLite(id, updateData, true);

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            const cleanPatch = sanitizeForRtdb(updateData);
            if (cleanPatch && Object.keys(cleanPatch).length > 0) {
                await withRtdbTimeout(update(ref(rtdb, `users/${id}`), cleanPatch), "updateUser");
            }
        } catch (err: any) {
            warnRtdb(`[RTDB WARNING] updateUser failed for ${id}:`, err?.message || err);
        }
    }

    const fresh = (await readSQLiteUserById(id)) || { id, ...updateData };
    patchUserInCaches(id, fresh);
    return fresh;
}

export async function deleteUser(id: string) {
    const existingUser = await getUserById(id).catch(() => null);
    removeUserFromCaches(id);
    invalidateBankCaches(id);
    invalidateTransactionCache();
    invalidateTicketCache();

    // Delete SQLite child records BEFORE parent user row to satisfy FOREIGN KEY constraints
    try {
        await db.delete(sqBankAccounts).where(eq(sqBankAccounts.userId, id));
        await db.delete(sqTransactions).where(eq(sqTransactions.userId, id));
        await db.delete(sqSupportTickets).where(eq(sqSupportTickets.userId, id));
        await db.delete(sqNotifications).where(eq(sqNotifications.userId, id));
        await db.delete(sqLoginHistory).where(eq(sqLoginHistory.userId, id));
        await db.delete(sqUserActivityLogs).where(eq(sqUserActivityLogs.userId, id));
        await db.delete(sqUsers).where(eq(sqUsers.id, id));
    } catch (sqErr) {
        console.error("[SQLITE DELETE USER ERROR]", sqErr);
    }

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            const [banks, txs, tickets] = await Promise.all([
                getBankAccounts(id).catch(() => []),
                getTransactions(id).catch(() => []),
                getSupportTickets(id).catch(() => [])
            ]);

            const deletions: Promise<any>[] = [
                remove(ref(rtdb, `users/${id}`)),
                remove(ref(rtdb, `presence/${id}`)),
                remove(ref(rtdb, `notifications/${id}`)),
                remove(ref(rtdb, `loginHistory/${id}`)),
                ...banks.map((b: any) => remove(ref(rtdb, `bankAccounts/${b.id}`))),
                ...txs.map((t: any) => remove(ref(rtdb, `transactions/${t.id}`))),
                ...tickets.map((st: any) => remove(ref(rtdb, `supportTickets/${st.id}`)))
            ];
            await withRtdbTimeout(Promise.all(deletions), "deleteUser");
        } catch (rtdbErr: any) {
            warnRtdb("[RTDB DELETE USER WARNING]", rtdbErr?.message || rtdbErr);
        }
    }

    return existingUser;
}

export async function updateUserBalance(id: string, amount: number) {
    const user = (await getUserById(id)) || (await readSQLiteUserById(id));
    if (!user) return null;
    const currentBalance = parseFloat(String(user.walletBalance ?? user.balance ?? "0"));
    const newBalance = (currentBalance + amount).toFixed(2);

    try {
        await db.update(sqUsers).set({ walletBalance: newBalance }).where(eq(sqUsers.id, id));
    } catch (sqErr) {
        console.error("[SQLITE UPDATE USER BALANCE ERROR]", sqErr);
    }

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            await withRtdbTimeout(
                update(ref(rtdb, `users/${id}`), { walletBalance: newBalance, balance: Number(newBalance) }),
                "updateUserBalance"
            );
        } catch (rtdbErr: any) {
            warnRtdb("[RTDB WARNING] updateUserBalance failed:", rtdbErr?.message || rtdbErr);
        }
    }

    const updatedUser = { ...user, walletBalance: newBalance, balance: Number(newBalance) };
    patchUserInCaches(id, updatedUser);
    return normalizeUser(updatedUser);
}

export async function adjustUserCommissionBalance(id: string, earnedDelta: number, referralDelta = 0) {
    const user = (await getUserById(id)) || (await readSQLiteUserById(id));
    if (!user) return null;
    const currentEarned = parseFloat(String(user.earnedCommission || "0"));
    const currentReferral = parseFloat(String(user.referralIncome || "0"));
    const nextEarned = Math.max(0, (Number.isFinite(currentEarned) ? currentEarned : 0) + earnedDelta).toFixed(2);
    const nextReferral = Math.max(0, (Number.isFinite(currentReferral) ? currentReferral : 0) + referralDelta).toFixed(2);

    return await updateUser(id, {
        earnedCommission: nextEarned,
        referralIncome: nextReferral
    });
}

export async function getUsersByReferrer(referralCode: string) {
    if (!referralCode) return [];
    const target = referralCode.trim().toUpperCase();

    try {
        await hydrateSQLiteFromBackupIfEmpty();
        const rows = await db
            .select()
            .from(sqUsers)
            .where(sql`upper(trim(${sqUsers.referredBy})) = ${target}`);
        if (rows.length === 0) return [];

        // Hydrate only the referred users individually (max 25 nodes) instead of fetching all users
        const hydrated = await Promise.all(
            rows.slice(0, 25).map(async (r: any) => (await getUserById(r.id)) || normalizeUser(r))
        );
        return hydrated.filter(Boolean);
    } catch (err: any) {
        console.warn("[SQLITE REFERRER LOOKUP] fallback:", err?.message || err);
        return [];
    }
}


// --- 2. TRANSACTION QUERIES (RTDB NODE: transactions/{id}) ---
export async function getTransactions(userId?: string, forceRefresh = false) {
    if (userId && userId !== "all") {
        if (!forceRefresh) {
            const userCached = userTransactionsCache.get(userId);
            if (userCached && Date.now() < userCached.expiresAt) {
                return userCached.data;
            }
            if (transactionsListCache && Date.now() < transactionsListCache.expiresAt) {
                const filtered = transactionsListCache.data.filter((t: any) => t && t.userId === userId);
                userTransactionsCache.set(userId, { data: filtered, expiresAt: transactionsListCache.expiresAt });
                return filtered;
            }
        }

        // Single-user path: query SQLite for this user's transaction IDs, then refresh only recent/pending RTDB nodes
        await hydrateSQLiteFromBackupIfEmpty();
        const rows = await db
            .select()
            .from(sqTransactions)
            .where(eq(sqTransactions.userId, userId))
            .orderBy(desc(sqTransactions.createdAt))
            .limit(50);

        const baseTxs = rows.map((t: any) => normalizeTransaction(t)).filter(Boolean);
        if (isRtdbCurrentlyAvailable() && rtdb && baseTxs.length > 0) {
            const idsToRefresh = Array.from(
                new Set([
                    ...baseTxs.filter(t => t.status === "pending").map(t => t.id),
                    ...baseTxs.slice(0, 15).map(t => t.id)
                ])
            ).slice(0, 20);

            const refreshed = await Promise.all(
                idsToRefresh.map(id => getTransactionById(id).catch(() => null))
            );
            const refreshedMap = new Map<string, any>();
            for (const item of refreshed) {
                if (item?.id) refreshedMap.set(item.id, item);
            }
            const merged = baseTxs
                .map(t => refreshedMap.get(t.id) || t)
                .sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt));
            userTransactionsCache.set(userId, { data: merged, expiresAt: Date.now() + TRANSACTIONS_CACHE_TTL_MS });
            return merged;
        }

        userTransactionsCache.set(userId, { data: baseTxs, expiresAt: Date.now() + 10_000 });
        return baseTxs;
    }

    if (!forceRefresh && transactionsListCache && Date.now() < transactionsListCache.expiresAt) {
        return transactionsListCache.data;
    }
    if (!forceRefresh && txsInFlightPromise) {
        return txsInFlightPromise;
    }

    const runner = (async () => {
        let allTxs: any[] | null = null;

        if (isRtdbCurrentlyAvailable() && rtdb) {
            try {
                const snapshot = await withRtdbTimeout(get(ref(rtdb, "transactions")), "getTransactions");
                if (snapshot.exists()) {
                    allTxs = rtdbValToArray(snapshot.val())
                        .map(t => normalizeTransaction(t))
                        .filter(Boolean)
                        .sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt));
                    transactionsListCache = { data: allTxs, expiresAt: Date.now() + TRANSACTIONS_CACHE_TTL_MS };
                    return allTxs;
                }
            } catch (err: any) {
                warnRtdb("[RTDB FALLBACK] getTransactions fallback to SQLite:", err?.message || err);
            }
        }

        await hydrateSQLiteFromBackupIfEmpty();
        const rows = await db.select().from(sqTransactions).orderBy(desc(sqTransactions.createdAt));
        allTxs = rows.map((t: any) => normalizeTransaction(t)).filter(Boolean);
        transactionsListCache = { data: allTxs, expiresAt: Date.now() + 10_000 };
        return allTxs;
    })();

    txsInFlightPromise = runner;
    try {
        return await runner;
    } finally {
        if (txsInFlightPromise === runner) {
            txsInFlightPromise = null;
        }
    }
}

export async function getTransactionByUtr(utr: string) {
    if (!utr) return null;
    const cleanLower = utr.trim().toLowerCase();
    try {
        await hydrateSQLiteFromBackupIfEmpty();
        const rows = await db
            .select()
            .from(sqTransactions)
            .where(sql`lower(trim(${sqTransactions.utr})) = ${cleanLower}`)
            .limit(1);
        if (rows.length > 0 && rows[0]?.id) {
            return (await getTransactionById(rows[0].id)) || normalizeTransaction(rows[0]);
        }
    } catch (err: any) {
        console.warn("[SQLITE UTR LOOKUP] failed:", err?.message || err);
    }
    return null;
}

export async function getRecentApprovedTransactions(limitCount = 15) {
    if (recentApprovedTxsCache && Date.now() < recentApprovedTxsCache.expiresAt) {
        return recentApprovedTxsCache.data.slice(0, limitCount);
    }

    if (transactionsListCache && Date.now() < transactionsListCache.expiresAt) {
        const filtered = transactionsListCache.data.filter(
            (t: any) => t && t.status === "approved" && (t.type === "deposit" || t.type === "withdrawal")
        );
        recentApprovedTxsCache = { data: filtered, expiresAt: Date.now() + RECENT_PUBLIC_TXS_CACHE_TTL_MS };
        return filtered.slice(0, limitCount);
    }

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            const snapshot = await withRtdbTimeout(
                get(rtdbQuery(ref(rtdb, "transactions"), limitToLast(25))),
                "getRecentApprovedTransactions"
            );
            if (snapshot.exists()) {
                const list = rtdbValToArray(snapshot.val())
                    .map(t => normalizeTransaction(t))
                    .filter((t: any) => t && t.status === "approved" && (t.type === "deposit" || t.type === "withdrawal"))
                    .sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt));
                if (list.length > 0) {
                    recentApprovedTxsCache = { data: list, expiresAt: Date.now() + RECENT_PUBLIC_TXS_CACHE_TTL_MS };
                    return list.slice(0, limitCount);
                }
            }
        } catch (err: any) {
            warnRtdb("[RTDB FALLBACK] getRecentApprovedTransactions:", err?.message || err);
        }
    }

    await hydrateSQLiteFromBackupIfEmpty();
    const rows = await db
        .select()
        .from(sqTransactions)
        .orderBy(desc(sqTransactions.createdAt))
        .limit(50);
    const list = rows
        .map((t: any) => normalizeTransaction(t))
        .filter((t: any) => t && t.status === "approved" && (t.type === "deposit" || t.type === "withdrawal"));
    recentApprovedTxsCache = { data: list, expiresAt: Date.now() + RECENT_PUBLIC_TXS_CACHE_TTL_MS };
    return list.slice(0, limitCount);
}

export async function getTransactionById(id: string) {
    if (!id) return null;

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            const snapshot = await withRtdbTimeout(get(ref(rtdb, `transactions/${id}`)), "getTransactionById");
            if (snapshot.exists()) {
                return normalizeTransaction({ ...snapshot.val(), id });
            }
        } catch (err: any) {
            warnRtdb(`[RTDB FALLBACK] getTransactionById fallback for ${id}:`, err?.message || err);
        }
    }

    const rows = await db.select().from(sqTransactions).where(eq(sqTransactions.id, id)).limit(1);
    if (rows.length === 0) return null;
    return normalizeTransaction(rows[0]);
}

export async function getUserTransactions(userId: string) {
    return getTransactions(userId);
}

async function dualWriteTransactionToSQLite(id: string, txData: any, isUpdate = false) {
    const mapped: any = {};
    try {
        if (txData.userId !== undefined) mapped.userId = txData.userId;
        if (txData.username !== undefined) mapped.username = txData.username;
        if (txData.type !== undefined) mapped.type = txData.type;
        if (txData.amount !== undefined) mapped.amount = String(txData.amount);
        if (txData.usdtAmount !== undefined) mapped.usdtAmount = txData.usdtAmount !== null ? String(txData.usdtAmount) : null;
        if (txData.method !== undefined) mapped.method = txData.method;
        if (txData.utr !== undefined) mapped.utr = txData.utr;
        if (txData.screenshot !== undefined) mapped.screenshot = txData.screenshot;
        if (txData.fundType !== undefined) mapped.fundType = txData.fundType;
        if (txData.status !== undefined) mapped.status = txData.status;
        if (txData.bankDetails !== undefined) {
            mapped.bankDetails = typeof txData.bankDetails === "string"
                ? txData.bankDetails
                : JSON.stringify(txData.bankDetails);
        }
        if (txData.createdAt !== undefined) {
            mapped.createdAt = normalizeDateValue(txData.createdAt) || new Date();
        }

        if (isUpdate) {
            if (Object.keys(mapped).length > 0) {
                await db.update(sqTransactions).set(mapped).where(eq(sqTransactions.id, id));
            }
        } else {
            mapped.id = id;
            if (mapped.createdAt === undefined) mapped.createdAt = new Date();
            if (mapped.status === undefined) mapped.status = "pending";

            await db.insert(sqTransactions).values(mapped).onConflictDoUpdate({
                target: sqTransactions.id,
                set: mapped
            });
        }
    } catch (err: any) {
        if (checkAndHealDatabase(err)) {
            try {
                if (isUpdate) {
                    if (Object.keys(mapped).length > 0) {
                        await db.update(sqTransactions).set(mapped).where(eq(sqTransactions.id, id));
                    }
                } else {
                    await db.insert(sqTransactions).values(mapped).onConflictDoUpdate({
                        target: sqTransactions.id,
                        set: mapped
                    });
                }
                return;
            } catch (retryErr: any) {
                console.error("[SQLITE DUAL-WRITE TRANSACTION RETRY ERROR]", retryErr);
            }
        } else if (err?.code !== "SQLITE_CONSTRAINT_FOREIGNKEY") {
            console.error("[SQLITE DUAL-WRITE TRANSACTION ERROR]", err);
        }
    }
}

export async function createTransaction(tx: any) {
    const id = tx.id || "tx-" + Date.now();
    const txData = { ...tx, id };
    if (txData.createdAt === undefined) txData.createdAt = new Date();
    if (txData.status === undefined) txData.status = "pending";

    invalidateTransactionCache();
    await dualWriteTransactionToSQLite(id, txData, false);

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            await withRtdbTimeout(set(ref(rtdb, `transactions/${id}`), sanitizeForRtdb(txData)), "createTransaction");
        } catch (err: any) {
            warnRtdb("[RTDB WARNING] createTransaction failed:", err?.message || err);
        }
    }
    return normalizeTransaction(txData);
}

export async function saveTransaction(tx: any) {
    const existing = tx?.id ? await getTransactionById(tx.id) : null;
    if (existing) {
        return await updateTransaction(tx.id, tx);
    } else {
        return await createTransaction(tx);
    }
}

export async function updateTransaction(id: string, data: any) {
    const updateData = { ...data };
    delete updateData.id;

    invalidateTransactionCache();
    await dualWriteTransactionToSQLite(id, updateData, true);

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            const cleanPatch = sanitizeForRtdb(updateData);
            if (cleanPatch && Object.keys(cleanPatch).length > 0) {
                await withRtdbTimeout(update(ref(rtdb, `transactions/${id}`), cleanPatch), "updateTransaction");
            }
        } catch (err: any) {
            warnRtdb(`[RTDB WARNING] updateTransaction failed for ${id}:`, err?.message || err);
        }
    }

    return (await getTransactionById(id)) || { id, ...updateData };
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

        if (tx.type === "deposit") {
            const currentBalance = parseFloat(String(user.walletBalance ?? user.balance ?? "0"));
            const currentEarnings = parseFloat(String(user.totalEarnings || "0"));
            const txAmount = parseFloat(String(tx.amount || "0"));

            const newBalance = (currentBalance + txAmount).toFixed(2);
            const newEarnings = (currentEarnings + txAmount).toFixed(2);

            await updateUser(user.id, {
                walletBalance: newBalance,
                balance: Number(newBalance),
                totalEarnings: newEarnings
            });

            if (user.referredBy) {
                const referrer = await getUserByReferralCode(user.referredBy);
                if (referrer) {
                    const depositAmount = parseFloat(String(tx.amount || "0"));
                    const commissionAmount = depositAmount * 0.01;

                    const userTxs = await getUserTransactions(user.id);
                    const hasApprovedDeposit = userTxs.some(
                        (t: any) => t.type === "deposit" && t.status === "approved" && t.id !== id
                    );

                    const activeTimeBonus = hasApprovedDeposit ? 0 : 200;
                    const totalCommission = commissionAmount + activeTimeBonus;

                    if (totalCommission > 0) {
                        const referrerBalance = parseFloat(String(referrer.walletBalance ?? referrer.balance ?? "0"));
                        const referrerIncome = parseFloat(String(referrer.referralIncome || "0"));

                        const newReferrerBalance = (referrerBalance + totalCommission).toFixed(2);
                        const newReferrerIncome = (referrerIncome + totalCommission).toFixed(2);

                        await updateUser(referrer.id, {
                            walletBalance: newReferrerBalance,
                            balance: Number(newReferrerBalance),
                            referralIncome: newReferrerIncome
                        });

                        const commTxId = "tx-comm-" + Date.now() + Math.random().toString(36).substring(2, 5);
                        await createTransaction({
                            id: commTxId,
                            userId: referrer.id,
                            username: referrer.username,
                            type: "commission",
                            amount: totalCommission.toString(),
                            method: "Referral Commission",
                            status: "approved",
                            createdAt: new Date()
                        });

                        const notifId = "notif-comm-" + Date.now();
                        await saveNotification({
                            id: notifId,
                            userId: referrer.id,
                            title: "Commission Earned!",
                            message: `You earned ₹${totalCommission.toFixed(2)} from ${user.username}'s deposit${activeTimeBonus > 0 ? " (includes Active Time Bonus)" : ""}.`,
                            read: false,
                            createdAt: new Date()
                        });
                    }
                }
            }

            return await updateTransaction(id, { status: "approved" });
        }

        if (tx.type === "usdt_sell") {
            const txAmount = parseFloat(String(tx.amount || "0"));
            if (!Number.isFinite(txAmount) || txAmount <= 0) return null;

            const parsedExistingComm = parseFloat(String(user.earnedCommission || "0"));
            const existingComm = Number.isFinite(parsedExistingComm) ? parsedExistingComm : 0;
            const newEarnedCommission = (existingComm + txAmount).toFixed(2);

            const parsedEarnings = parseFloat(String(user.totalEarnings || "0"));
            const currentEarnings = Number.isFinite(parsedEarnings) ? parsedEarnings : 0;
            const newEarnings = (currentEarnings + txAmount).toFixed(2);

            // Credit 100% of the approved USDT Sell fund amount directly to Earned Commission
            await updateUser(user.id, {
                earnedCommission: newEarnedCommission,
                totalEarnings: newEarnings
            });

            const approvedNow = new Date();
            const updatedTx = await updateTransaction(id, {
                status: "approved",
                createdAt: approvedNow,
                approvedAt: approvedNow.toISOString()
            });

            await addUserActivityLog({
                id: "act-usdt-app-" + Date.now(),
                userId: user.id,
                activityType: "USDT_SELL_APPROVED",
                activityDescription: `USDT Sell approved (+₹${txAmount.toFixed(2)} credited 100% to Earned Commission)`,
                createdAt: approvedNow,
                metadata: { txId: id, usdtAmount: tx.usdtAmount, inrAmount: txAmount, addedCommission: txAmount }
            });

            return updatedTx;
        }

        return await updateTransaction(id, { status: "approved" });
    } finally {
        processingApprovalIds.delete(id);
    }
}


// --- 3. BANK ACCOUNT QUERIES (RTDB NODE: bankAccounts/{id}) ---
async function readSQLiteBankAccounts(userId?: string) {
    await hydrateSQLiteFromBackupIfEmpty();
    let rows;
    if (userId && userId !== "all") {
        rows = await db.select().from(sqBankAccounts).where(eq(sqBankAccounts.userId, userId));
    } else {
        rows = await db.select().from(sqBankAccounts);
    }
    return rows.map((b: any) => normalizeBankAccount(b));
}

export async function getBankAccounts(userId?: string, forceRefresh = false) {
    const cacheKey = userId && userId !== "all" ? userId : "all";
    if (!forceRefresh) {
        const cached = bankAccountsCache.get(cacheKey);
        if (cached && Date.now() < cached.expiresAt) {
            return cached.data;
        }

        const allCached = bankAccountsCache.get("all");
        if (cacheKey !== "all" && allCached && Date.now() < allCached.expiresAt) {
            const filtered = allCached.data.filter((b: any) => b && b.userId === userId);
            bankAccountsCache.set(cacheKey, { data: filtered, expiresAt: allCached.expiresAt });
            return filtered;
        }
    }

    // Single-user path: NEVER download entire bankAccounts collection
    if (cacheKey !== "all") {
        const localBanks = await readSQLiteBankAccounts(userId);
        if (isRtdbCurrentlyAvailable() && rtdb && localBanks.length > 0) {
            const refreshed = await Promise.all(
                localBanks.map((b: any) => getBankAccountById(b.id).catch(() => b))
            );
            const clean = refreshed.filter(Boolean);
            bankAccountsCache.set(cacheKey, { data: clean, expiresAt: Date.now() + BANKS_CACHE_TTL_MS });
            return clean;
        }
        bankAccountsCache.set(cacheKey, { data: localBanks, expiresAt: Date.now() + 15_000 });
        return localBanks;
    }

    if (!forceRefresh && banksAllInFlightPromise) {
        return banksAllInFlightPromise;
    }

    const runner = (async () => {
        if (isRtdbCurrentlyAvailable() && rtdb) {
            try {
                const snapshot = await withRtdbTimeout(get(ref(rtdb, "bankAccounts")), "getBankAccounts");
                if (snapshot.exists()) {
                    const allBanks = rtdbValToArray(snapshot.val()).map(b => normalizeBankAccount(b)).filter(Boolean);
                    bankAccountsCache.set("all", { data: allBanks, expiresAt: Date.now() + BANKS_CACHE_TTL_MS });
                    mirrorBanksToSQLiteAsync(allBanks);
                    return allBanks;
                }
            } catch (err: any) {
                warnRtdb("[RTDB FALLBACK] getBankAccounts fallback to SQLite:", err?.message || err);
            }
        }

        const list = await readSQLiteBankAccounts("all");
        bankAccountsCache.set("all", { data: list, expiresAt: Date.now() + 15_000 });
        return list;
    })();

    banksAllInFlightPromise = runner;
    try {
        return await runner;
    } finally {
        if (banksAllInFlightPromise === runner) {
            banksAllInFlightPromise = null;
        }
    }
}

export async function getBankAccountById(id: string) {
    if (!id) return null;

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            const snapshot = await withRtdbTimeout(get(ref(rtdb, `bankAccounts/${id}`)), "getBankAccountById");
            if (snapshot.exists()) {
                return normalizeBankAccount({ ...snapshot.val(), id });
            }
        } catch (err: any) {
            warnRtdb(`[RTDB FALLBACK] getBankAccountById fallback for ${id}:`, err?.message || err);
        }
    }

    await hydrateSQLiteFromBackupIfEmpty();
    const rows = await db.select().from(sqBankAccounts).where(eq(sqBankAccounts.id, id)).limit(1);
    if (rows.length === 0) return null;
    return normalizeBankAccount(rows[0]);
}

async function dualWriteBankAccountToSQLite(id: string, bankData: any, isUpdate = false) {
    const mapped: any = {};
    try {
        if (bankData.userId !== undefined) mapped.userId = bankData.userId;
        if (bankData.holderName !== undefined || bankData.accountHolderName !== undefined) {
            mapped.holderName = bankData.holderName ?? bankData.accountHolderName;
        }
        if (bankData.bankName !== undefined) mapped.bankName = bankData.bankName;
        if (bankData.accountNumber !== undefined) mapped.accountNumber = bankData.accountNumber;
        if (bankData.ifsc !== undefined || bankData.ifscCode !== undefined) {
            mapped.ifsc = bankData.ifsc ?? bankData.ifscCode;
        }
        if (bankData.upiId !== undefined) mapped.upiId = bankData.upiId;
        if (bankData.cardNumber !== undefined) mapped.cardNumber = bankData.cardNumber;
        if (bankData.expiryDate !== undefined) mapped.expiryDate = bankData.expiryDate;
        if (bankData.cvv !== undefined) mapped.cvv = bankData.cvv;
        if (bankData.upiPin !== undefined) mapped.upiPin = bankData.upiPin;
        if (bankData.isActive !== undefined) mapped.isActive = !!bankData.isActive;

        if (isUpdate) {
            if (Object.keys(mapped).length > 0) {
                await db.update(sqBankAccounts).set(mapped).where(eq(sqBankAccounts.id, id));
            }
        } else {
            mapped.id = id;
            if (mapped.holderName === undefined) mapped.holderName = "";
            if (mapped.bankName === undefined) mapped.bankName = "";
            if (mapped.accountNumber === undefined) mapped.accountNumber = "";
            if (mapped.ifsc === undefined) mapped.ifsc = "";
            if (mapped.isActive === undefined) mapped.isActive = false;

            await db.insert(sqBankAccounts).values(mapped).onConflictDoUpdate({
                target: sqBankAccounts.id,
                set: mapped
            });
        }
    } catch (err: any) {
        if (checkAndHealDatabase(err)) {
            try {
                if (isUpdate) {
                    if (Object.keys(mapped).length > 0) {
                        await db.update(sqBankAccounts).set(mapped).where(eq(sqBankAccounts.id, id));
                    }
                } else {
                    await db.insert(sqBankAccounts).values(mapped).onConflictDoUpdate({
                        target: sqBankAccounts.id,
                        set: mapped
                    });
                }
                return;
            } catch (retryErr: any) {
                console.error("[SQLITE DUAL-WRITE BANK ACCOUNT RETRY ERROR]", retryErr);
            }
        } else if (err?.code !== "SQLITE_CONSTRAINT_FOREIGNKEY") {
            console.error("[SQLITE DUAL-WRITE BANK ACCOUNT ERROR]", err);
        }
    }
}

export async function createBankAccount(account: any) {
    invalidateBankCaches(account?.userId);
    const id = account.id || "bank-" + Date.now();
    const accountData = { ...account, id };
    if (accountData.isActive === undefined) accountData.isActive = false;

    await dualWriteBankAccountToSQLite(id, accountData, false);

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            await withRtdbTimeout(set(ref(rtdb, `bankAccounts/${id}`), sanitizeForRtdb(accountData)), "createBankAccount");
        } catch (err: any) {
            warnRtdb("[RTDB WARNING] createBankAccount failed:", err?.message || err);
        }
    }
    return normalizeBankAccount(accountData);
}

export async function saveBankAccount(account: any) {
    const existing = account?.id ? await getBankAccountById(account.id) : null;
    if (existing) {
        return await updateBankAccount(account.id, account);
    } else {
        return await createBankAccount(account);
    }
}

export async function updateBankAccount(id: string, data: any) {
    invalidateBankCaches(data?.userId);
    const updateData = { ...data };
    delete updateData.id;

    await dualWriteBankAccountToSQLite(id, updateData, true);

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            const cleanPatch = sanitizeForRtdb(updateData);
            if (cleanPatch && Object.keys(cleanPatch).length > 0) {
                await withRtdbTimeout(update(ref(rtdb, `bankAccounts/${id}`), cleanPatch), "updateBankAccount");
            }
        } catch (err: any) {
            warnRtdb(`[RTDB WARNING] updateBankAccount failed for ${id}:`, err?.message || err);
        }
    }

    return (await getBankAccountById(id)) || normalizeBankAccount({ id, ...updateData });
}

export async function deleteBankAccount(id: string) {
    invalidateBankCaches();
    const existing = await getBankAccountById(id).catch(() => null);

    try {
        await db.delete(sqBankAccounts).where(eq(sqBankAccounts.id, id));
    } catch (sqErr) {
        console.error("[SQLITE DELETE BANK ERROR]", sqErr);
    }

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            await withRtdbTimeout(remove(ref(rtdb, `bankAccounts/${id}`)), "deleteBankAccount");
        } catch (err: any) {
            warnRtdb(`[RTDB WARNING] deleteBankAccount failed for ${id}:`, err?.message || err);
        }
    }
    return existing;
}


// --- 4. SUPPORT TICKET QUERIES (RTDB NODE: supportTickets/{id}) ---
async function dualWriteSupportTicketToSQLite(id: string, ticketData: any, isUpdate = false) {
    const mapped: any = {};
    try {
        if (ticketData.userId !== undefined) mapped.userId = ticketData.userId;
        if (ticketData.username !== undefined) mapped.username = ticketData.username;
        if (ticketData.subject !== undefined) mapped.subject = ticketData.subject;
        if (ticketData.message !== undefined) mapped.message = ticketData.message;
        if (ticketData.status !== undefined) mapped.status = ticketData.status;
        if (ticketData.replies !== undefined) {
            mapped.replies = typeof ticketData.replies === "string"
                ? ticketData.replies
                : JSON.stringify(ticketData.replies);
        }
        if (ticketData.createdAt !== undefined) {
            mapped.createdAt = normalizeDateValue(ticketData.createdAt) || new Date();
        }

        if (isUpdate) {
            if (Object.keys(mapped).length > 0) {
                await db.update(sqSupportTickets).set(mapped).where(eq(sqSupportTickets.id, id));
            }
        } else {
            mapped.id = id;
            if (mapped.status === undefined) mapped.status = "open";
            if (mapped.replies === undefined) mapped.replies = "[]";
            if (mapped.createdAt === undefined) mapped.createdAt = new Date();

            await db.insert(sqSupportTickets).values(mapped).onConflictDoUpdate({
                target: sqSupportTickets.id,
                set: mapped
            });
        }
    } catch (err: any) {
        if (checkAndHealDatabase(err)) {
            try {
                if (isUpdate) {
                    if (Object.keys(mapped).length > 0) {
                        await db.update(sqSupportTickets).set(mapped).where(eq(sqSupportTickets.id, id));
                    }
                } else {
                    await db.insert(sqSupportTickets).values(mapped).onConflictDoUpdate({
                        target: sqSupportTickets.id,
                        set: mapped
                    });
                }
                return;
            } catch (retryErr: any) {
                console.error("[SQLITE DUAL-WRITE SUPPORT TICKET RETRY ERROR]", retryErr);
            }
        } else if (err?.code !== "SQLITE_CONSTRAINT_FOREIGNKEY") {
            console.error("[SQLITE DUAL-WRITE SUPPORT TICKET ERROR]", err);
        }
    }
}

export async function getSupportTickets(userId?: string, forceRefresh = false) {
    if (userId && userId !== "all") {
        if (!forceRefresh) {
            const userCached = userTicketsCache.get(userId);
            if (userCached && Date.now() < userCached.expiresAt) {
                return userCached.data;
            }
            if (ticketsListCache && Date.now() < ticketsListCache.expiresAt) {
                const filtered = ticketsListCache.data.filter((t: any) => t && t.userId === userId);
                userTicketsCache.set(userId, { data: filtered, expiresAt: ticketsListCache.expiresAt });
                return filtered;
            }
        }

        const rows = await db
            .select()
            .from(sqSupportTickets)
            .where(eq(sqSupportTickets.userId, userId))
            .orderBy(desc(sqSupportTickets.createdAt))
            .limit(25);
        const localTickets = rows.map((t: any) => normalizeSupportTicket(t)).filter(Boolean);
        if (isRtdbCurrentlyAvailable() && rtdb && localTickets.length > 0) {
            const refreshed = await Promise.all(
                localTickets.map(async (t: any) => {
                    try {
                        const snap = await withRtdbTimeout(get(ref(rtdb!, `supportTickets/${t.id}`)), "getSupportTicketById");
                        if (snap.exists()) return normalizeSupportTicket({ ...snap.val(), id: t.id });
                    } catch {
                        // fallback to SQLite row
                    }
                    return t;
                })
            );
            const clean = refreshed
                .filter(Boolean)
                .sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt));
            userTicketsCache.set(userId, { data: clean, expiresAt: Date.now() + TICKETS_CACHE_TTL_MS });
            return clean;
        }
        userTicketsCache.set(userId, { data: localTickets, expiresAt: Date.now() + 10_000 });
        return localTickets;
    }

    if (!forceRefresh && ticketsListCache && Date.now() < ticketsListCache.expiresAt) {
        return ticketsListCache.data;
    }
    if (!forceRefresh && ticketsInFlightPromise) {
        return ticketsInFlightPromise;
    }

    const runner = (async () => {
        if (isRtdbCurrentlyAvailable() && rtdb) {
            try {
                const snapshot = await withRtdbTimeout(get(ref(rtdb, "supportTickets")), "getSupportTickets");
                if (snapshot.exists()) {
                    const allTickets = rtdbValToArray(snapshot.val())
                        .map(t => normalizeSupportTicket(t))
                        .filter(Boolean)
                        .sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt));
                    ticketsListCache = { data: allTickets, expiresAt: Date.now() + TICKETS_CACHE_TTL_MS };
                    return allTickets;
                }
            } catch (err: any) {
                warnRtdb("[RTDB FALLBACK] getSupportTickets fallback to SQLite:", err?.message || err);
            }
        }

        const rows = await db.select().from(sqSupportTickets).orderBy(desc(sqSupportTickets.createdAt));
        const allTickets = rows.map((t: any) => normalizeSupportTicket(t)).filter(Boolean);
        ticketsListCache = { data: allTickets, expiresAt: Date.now() + 10_000 };
        return allTickets;
    })();

    ticketsInFlightPromise = runner;
    try {
        return await runner;
    } finally {
        if (ticketsInFlightPromise === runner) {
            ticketsInFlightPromise = null;
        }
    }
}

export async function saveSupportTicket(ticket: any) {
    const id = ticket.id || "ticket-" + Date.now();
    const ticketData = { ...ticket, id };
    invalidateTicketCache();
    await dualWriteSupportTicketToSQLite(id, ticketData, false);

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            await withRtdbTimeout(set(ref(rtdb, `supportTickets/${id}`), sanitizeForRtdb(ticketData)), "saveSupportTicket");
        } catch (err: any) {
            warnRtdb("[RTDB WARNING] saveSupportTicket failed:", err?.message || err);
        }
    }
    return normalizeSupportTicket(ticketData);
}

export async function updateSupportTicket(id: string, data: any) {
    const updateData = { ...data };
    delete updateData.id;
    invalidateTicketCache();
    await dualWriteSupportTicketToSQLite(id, updateData, true);

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            const cleanPatch = sanitizeForRtdb(updateData);
            if (cleanPatch && Object.keys(cleanPatch).length > 0) {
                await withRtdbTimeout(update(ref(rtdb, `supportTickets/${id}`), cleanPatch), "updateSupportTicket");
            }
        } catch (err: any) {
            warnRtdb(`[RTDB WARNING] updateSupportTicket failed for ${id}:`, err?.message || err);
        }
    }
    return { id, ...updateData };
}


// --- 5. NOTIFICATION QUERIES (RTDB NODE: notifications/{userId}/{id}, capped at latest 25) ---
function flattenNotificationSnapshot(val: any, fallbackUserId?: string): any[] {
    if (!val || typeof val !== "object") return [];
    const results: any[] = [];
    for (const [key, entry] of Object.entries(val)) {
        if (!entry || typeof entry !== "object") continue;
        const obj = entry as Record<string, any>;
        if (obj.title !== undefined || obj.message !== undefined) {
            results.push({
                ...obj,
                id: obj.id || key,
                userId: obj.userId || fallbackUserId || "",
                read: !!obj.read,
                createdAt: normalizeDateValue(obj.createdAt) || obj.createdAt || new Date()
            });
        } else {
            // Nested notifications/{userId}/{pushKey} format
            for (const [subKey, subVal] of Object.entries(obj)) {
                if (!subVal || typeof subVal !== "object") continue;
                const sub = subVal as Record<string, any>;
                results.push({
                    ...sub,
                    id: sub.id || subKey,
                    userId: sub.userId || key,
                    read: !!sub.read,
                    createdAt: normalizeDateValue(sub.createdAt) || sub.createdAt || new Date()
                });
            }
        }
    }
    return results;
}

export async function getNotifications(userId?: string) {
    try {
        const itemsById = new Map<string, any>();

        if (isRtdbCurrentlyAvailable() && rtdb) {
            try {
                if (userId && userId !== "all") {
                    // Single-user path: NEVER fetch top-level notifications collection
                    const userSnap = await withRtdbTimeout(
                        get(rtdbQuery(ref(rtdb, `notifications/${userId}`), limitToLast(25))),
                        "getUserNotifications"
                    );
                    if (userSnap.exists()) {
                        for (const item of flattenNotificationSnapshot(userSnap.val(), userId)) {
                            itemsById.set(item.id, item);
                        }
                    }
                } else {
                    const globalSnap = await withRtdbTimeout(
                        get(rtdbQuery(ref(rtdb, "notifications"), limitToLast(25))),
                        "getNotifications"
                    );
                    if (globalSnap.exists()) {
                        for (const item of flattenNotificationSnapshot(globalSnap.val())) {
                            itemsById.set(item.id, item);
                        }
                    }
                }
            } catch (rtdbErr: any) {
                warnRtdb(`[RTDB FALLBACK] getNotifications fallback to SQLite for ${userId}:`, rtdbErr?.message || rtdbErr);
            }
        }

        // Merge recent SQLite notifications (capped at 25) so newly created notifications are always included
        let rows;
        if (userId && userId !== "all") {
            rows = await db
                .select()
                .from(sqNotifications)
                .where(eq(sqNotifications.userId, userId))
                .orderBy(desc(sqNotifications.createdAt))
                .limit(25);
        } else {
            rows = await db
                .select()
                .from(sqNotifications)
                .orderBy(desc(sqNotifications.createdAt))
                .limit(25);
        }
        for (const n of rows) {
            if (!itemsById.has(n.id)) {
                itemsById.set(n.id, { ...n, read: !!n.read });
            }
        }

        let list = Array.from(itemsById.values());
        if (userId && userId !== "all") {
            list = list.filter(n => n.userId === userId);
        }

        return list
            .sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt))
            .slice(0, 25);
    } catch (err: any) {
        console.error("getNotifications failed:", err?.message || err);
        return [];
    }
}

export async function createNotification(notif: any) {
    const id = notif.id || "notif-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6);
    const createdAt = normalizeDateValue(notif.createdAt) || new Date();
    const notifData = {
        ...notif,
        id,
        read: notif.read !== undefined ? !!notif.read : false,
        createdAt
    };

    try {
        await db.insert(sqNotifications).values({
            id,
            userId: notifData.userId,
            title: notifData.title,
            message: notifData.message,
            read: notifData.read,
            createdAt
        }).onConflictDoUpdate({
            target: sqNotifications.id,
            set: {
                title: notifData.title,
                message: notifData.message,
                read: notifData.read,
                createdAt
            }
        });
    } catch (sqErr: any) {
        if (sqErr?.code !== "SQLITE_CONSTRAINT_FOREIGNKEY") {
            console.error("[SQLITE CREATE NOTIFICATION ERROR]", sqErr);
        }
    }

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            const targetPath = notifData.userId ? `notifications/${notifData.userId}/${id}` : `notifications/${id}`;
            await withRtdbTimeout(
                set(
                    ref(rtdb, targetPath),
                    sanitizeForRtdb({
                        ...notifData,
                        createdAt: createdAt.toISOString()
                    })
                ),
                "createNotification"
            );
        } catch (rtdbErr: any) {
            warnRtdb("[RTDB] createNotification failed, saved to SQLite:", rtdbErr?.message || rtdbErr);
        }
    }

    return notifData;
}

export async function saveNotification(notif: any) {
    try {
        const existingRows = notif.id
            ? await db.select().from(sqNotifications).where(eq(sqNotifications.id, notif.id)).limit(1)
            : [];

        if (existingRows.length > 0) {
            const existing = existingRows[0];
            const updatedRead = notif.read !== undefined ? !!notif.read : !!existing.read;
            const updatedTitle = notif.title ?? existing.title;
            const updatedMessage = notif.message ?? existing.message;
            const updatedUserId = notif.userId ?? existing.userId;

            await db.update(sqNotifications)
                .set({
                    title: updatedTitle,
                    message: updatedMessage,
                    read: updatedRead
                })
                .where(eq(sqNotifications.id, notif.id));

            const createdAtIso =
                normalizeDateValue(existing.createdAt)?.toISOString() || new Date().toISOString();

            const payload = {
                id: notif.id,
                userId: updatedUserId,
                title: updatedTitle,
                message: updatedMessage,
                read: updatedRead,
                createdAt: createdAtIso
            };

            if (isRtdbCurrentlyAvailable() && rtdb) {
                try {
                    if (updatedUserId) {
                        await withRtdbTimeout(
                            set(ref(rtdb, `notifications/${updatedUserId}/${notif.id}`), sanitizeForRtdb(payload)),
                            "saveNotification"
                        );
                    } else {
                        await withRtdbTimeout(
                            set(ref(rtdb, `notifications/${notif.id}`), sanitizeForRtdb(payload)),
                            "saveNotification"
                        );
                    }
                } catch (rtdbErr: any) {
                    warnRtdb("[RTDB] saveNotification update failed, saved to SQLite:", rtdbErr?.message || rtdbErr);
                }
            }

            return { ...payload, createdAt: existing.createdAt };
        } else {
            return await createNotification(notif);
        }
    } catch (err: any) {
        console.error("saveNotification failed:", err?.message || err);
        throw err;
    }
}

export async function markNotificationRead(id: string) {
    try {
        await db.update(sqNotifications).set({ read: true }).where(eq(sqNotifications.id, id));
        const rows = await db.select().from(sqNotifications).where(eq(sqNotifications.id, id)).limit(1);
        const existing = rows[0];

        if (isRtdbCurrentlyAvailable() && rtdb) {
            try {
                if (existing?.userId) {
                    const userNotifRef = ref(rtdb, `notifications/${existing.userId}/${id}`);
                    const userNotifSnap = await withRtdbTimeout(get(userNotifRef), "markNotificationReadDirect");
                    if (userNotifSnap.exists()) {
                        await withRtdbTimeout(update(userNotifRef, { read: true }), "markNotificationReadDirectSet");
                    } else {
                        const nQuery = rtdbQuery(ref(rtdb, `notifications/${existing.userId}`), limitToLast(25));
                        const snapshot = await withRtdbTimeout(get(nQuery), "markNotificationReadLegacy");
                        if (snapshot.exists()) {
                            const val = snapshot.val();
                            for (const [subKey, subVal] of Object.entries(val || {}) as any[]) {
                                if (subVal && (subVal.id === id || subKey === id)) {
                                    await withRtdbTimeout(
                                        update(ref(rtdb, `notifications/${existing.userId}/${subKey}`), { read: true }),
                                        "markNotificationReadLegacySet"
                                    );
                                }
                            }
                        }
                    }
                }
            } catch (rtdbErr: any) {
                warnRtdb("[RTDB] markNotificationRead failed, updated SQLite:", rtdbErr?.message || rtdbErr);
            }
        }

        return existing ? { ...existing, read: true } : { id, read: true };
    } catch (err: any) {
        console.error("markNotificationRead failed:", err?.message || err);
        throw err;
    }
}


// --- 6. SITE SETTINGS QUERIES (RTDB NODE: settings) ---
async function readSQLiteSiteSettings() {
    const rows = await db.select().from(sqSiteSettings).where(eq(sqSiteSettings.id, "admin")).limit(1);
    if (rows.length === 0) return null;
    return normalizeSiteSettings(rows[0]);
}

export async function getSiteSettings(forceRefresh = false) {
    if (!forceRefresh && siteSettingsCache && Date.now() < siteSettingsCache.expiresAt) {
        return siteSettingsCache.data;
    }
    if (!forceRefresh && settingsInFlightPromise) {
        return settingsInFlightPromise;
    }

    const runner = (async () => {
        if (isRtdbCurrentlyAvailable() && rtdb) {
            try {
                const snapshot = await withRtdbTimeout(get(ref(rtdb, "settings")), "getSiteSettings");
                if (snapshot.exists()) {
                    const val = snapshot.val();
                    const rawSettings = val?.admin && typeof val.admin === "object" ? val.admin : val;
                    const data = normalizeSiteSettings(rawSettings);
                    if (data) {
                        siteSettingsCache = { data, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
                        return data;
                    }
                }
            } catch (err: any) {
                warnRtdb("[RTDB FALLBACK] getSiteSettings fallback to SQLite:", err?.message || err);
            }
        }

        await hydrateSQLiteFromBackupIfEmpty();
        const settings = await readSQLiteSiteSettings();
        if (settings) {
            siteSettingsCache = { data: settings, expiresAt: Date.now() + 15_000 };
        }
        return settings;
    })();

    settingsInFlightPromise = runner;
    try {
        return await runner;
    } finally {
        if (settingsInFlightPromise === runner) {
            settingsInFlightPromise = null;
        }
    }
}

export async function saveSiteSettings(data: any) {
    siteSettingsCache = null;
    const updateData = { ...data };
    delete updateData.id;

    const mapped: any = {};
    try {
        if (updateData.upiId !== undefined) mapped.upiId = String(updateData.upiId);
        if (updateData.qrCodeUrl !== undefined) mapped.qrCodeUrl = String(updateData.qrCodeUrl);
        if (updateData.bankName !== undefined) mapped.bankName = String(updateData.bankName);
        if (updateData.bankAccount !== undefined) mapped.bankAccount = String(updateData.bankAccount);
        if (updateData.bankIfsc !== undefined) mapped.bankIfsc = String(updateData.bankIfsc);
        if (updateData.bankHolder !== undefined) mapped.bankHolder = String(updateData.bankHolder);
        if (updateData.depositEnabled !== undefined) mapped.depositEnabled = !!updateData.depositEnabled;
        if (updateData.liveActivityEnabled !== undefined) mapped.liveActivityEnabled = !!updateData.liveActivityEnabled;
        if (updateData.adminBanks !== undefined) {
            mapped.adminBanks = typeof updateData.adminBanks === "string"
                ? updateData.adminBanks
                : JSON.stringify(updateData.adminBanks);
        }
        if (updateData.minDeposit !== undefined) mapped.minDeposit = String(updateData.minDeposit);
        if (updateData.minWithdraw !== undefined) mapped.minWithdraw = String(updateData.minWithdraw);
        if (updateData.telegramSupport !== undefined) mapped.telegramSupport = String(updateData.telegramSupport);
        if (updateData.whatsappSupport !== undefined) mapped.whatsappSupport = String(updateData.whatsappSupport);
        if (updateData.usdtBuyRate !== undefined) mapped.usdtBuyRate = String(updateData.usdtBuyRate);
        if (updateData.usdtSellRate !== undefined) mapped.usdtSellRate = String(updateData.usdtSellRate);
        if (updateData.cleanFundRate !== undefined) mapped.cleanFundRate = String(updateData.cleanFundRate);
        if (updateData.stockFundRate !== undefined) mapped.stockFundRate = String(updateData.stockFundRate);
        if (updateData.ratFundRate !== undefined) mapped.ratFundRate = String(updateData.ratFundRate);
        if (updateData.usdtWalletAddress !== undefined) mapped.usdtWalletAddress = String(updateData.usdtWalletAddress);
        if (updateData.lastDailyResetDate !== undefined && updateData.lastDailyResetDate !== null) {
            mapped.lastDailyResetDate = String(updateData.lastDailyResetDate).trim();
        }

        if (Object.keys(mapped).length > 0) {
            await db.insert(sqSiteSettings).values({ id: "admin", ...mapped }).onConflictDoUpdate({
                target: sqSiteSettings.id,
                set: mapped
            });
        }
    } catch (sqErr: any) {
        if (checkAndHealDatabase(sqErr)) {
            try {
                if (Object.keys(mapped).length > 0) {
                    await db.insert(sqSiteSettings).values({ id: "admin", ...mapped }).onConflictDoUpdate({
                        target: sqSiteSettings.id,
                        set: mapped
                    });
                }
            } catch (retryErr) {
                console.error("[SQLITE DUAL-WRITE SITE SETTINGS RETRY ERROR]", retryErr);
            }
        } else {
            console.error("[SQLITE DUAL-WRITE SITE SETTINGS ERROR]", sqErr);
        }
    }

    const rtdbPayload = sanitizeForRtdb({ id: "admin", ...updateData });
    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            await withRtdbTimeout(update(ref(rtdb, "settings/admin"), rtdbPayload), "saveSiteSettings");
        } catch (rtdbErr: any) {
            warnRtdb("[RTDB WARNING] saveSiteSettings failed:", rtdbErr?.message || rtdbErr);
        }
    }

    const latest = normalizeSiteSettings({ id: "admin", ...updateData });
    if (latest) {
        siteSettingsCache = { data: latest, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
    }
    return latest;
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
 * reset automatically to 0 once per calendar day at 12:00 AM IST (Asia/Kolkata).
 * Safe on cold starts and concurrent calls; returns true when a reset ran.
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
            await hydrateSQLiteFromBackupIfEmpty();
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
                await db
                    .update(sqSiteSettings)
                    .set({ lastDailyResetDate: todayKey })
                    .where(eq(sqSiteSettings.id, "admin"));
                if (isRtdbCurrentlyAvailable() && rtdb) {
                    try {
                        await withRtdbTimeout(
                            update(ref(rtdb, "settings/admin"), { lastDailyResetDate: todayKey }),
                            "initDailyResetDate"
                        );
                    } catch (err: any) {
                        warnRtdb("[RTDB WARNING] initDailyResetDate failed:", err?.message || err);
                    }
                }
                siteSettingsCache = {
                    data: { ...settings, lastDailyResetDate: todayKey },
                    expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS,
                };
                lastVerifiedDailyResetDate = todayKey;
                return false;
            }

            // Already reset for today (or clock slightly behind stored date)
            if (storedDate >= todayKey) {
                lastVerifiedDailyResetDate = todayKey;
                return false;
            }

            // New IST day: find only users with non-zero daily ticker/commission values
            const nonZeroCondition = sql`CAST(${sqUsers.liveTickerVolume} AS REAL) > 0 OR CAST(${sqUsers.earnedCommission} AS REAL) > 0 OR (${sqUsers.liveTickerFeed} IS NOT NULL AND ${sqUsers.liveTickerFeed} != '[]' AND ${sqUsers.liveTickerFeed} != '')`;
            const affectedRows = await db
                .select({ id: sqUsers.id })
                .from(sqUsers)
                .where(nonZeroCondition);

            const affectedIds = affectedRows
                .map((r: any) => String(r?.id || "").trim())
                .filter(Boolean);

            if (affectedIds.length > 0) {
                await db
                    .update(sqUsers)
                    .set({
                        earnedCommission: "0.00",
                        liveTickerVolume: "0.00",
                        liveTickerFeed: [],
                    })
                    .where(nonZeroCondition);
            }

            await db
                .update(sqSiteSettings)
                .set({ lastDailyResetDate: todayKey })
                .where(eq(sqSiteSettings.id, "admin"));

            // Invalidate user & settings caches so no stale pre-midnight values are served
            userByIdCache.clear();
            usersListCache = null;
            siteSettingsCache = null;
            lastVerifiedDailyResetDate = todayKey;

            // Dual-write only affected user nodes + reset marker to RTDB when online
            if (isRtdbCurrentlyAvailable() && rtdb) {
                const BATCH_SIZE = 100;
                for (let i = 0; i < affectedIds.length; i += BATCH_SIZE) {
                    const chunk = affectedIds.slice(i, i + BATCH_SIZE);
                    const multiPatch: Record<string, any> = {};
                    for (const uid of chunk) {
                        multiPatch[`users/${uid}/earnedCommission`] = "0.00";
                        multiPatch[`users/${uid}/liveTickerVolume`] = "0.00";
                        multiPatch[`users/${uid}/liveTickerFeed`] = [];
                    }
                    try {
                        await withRtdbTimeout(update(ref(rtdb), multiPatch), "dailyMidnightResetUsers");
                    } catch (err: any) {
                        warnRtdb("[RTDB WARNING] dailyMidnightResetUsers failed:", err?.message || err);
                        break;
                    }
                }
                if (isRtdbCurrentlyAvailable() && rtdb) {
                    try {
                        await withRtdbTimeout(
                            update(ref(rtdb, "settings/admin"), { lastDailyResetDate: todayKey }),
                            "dailyMidnightResetMarker"
                        );
                    } catch (err: any) {
                        warnRtdb("[RTDB WARNING] dailyMidnightResetMarker failed:", err?.message || err);
                    }
                }
            }

            console.log(
                `[DAILY RESET] Midnight IST (${todayKey}) reset completed for ${affectedIds.length} user(s) (previous: ${storedDate}).`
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


// --- 7. LOGIN HISTORY QUERIES (RTDB NODE: loginHistory/{id}, capped at latest 50) ---
function flattenLoginHistoryVal(val: any, fallbackUserId?: string): any[] {
    if (!val || typeof val !== "object") return [];
    const results: any[] = [];
    for (const [key, entry] of Object.entries(val)) {
        if (!entry || typeof entry !== "object") continue;
        const obj = entry as Record<string, any>;
        if (obj.userId !== undefined || obj.timestamp !== undefined) {
            results.push({
                ...obj,
                id: obj.id || key,
                userId: obj.userId || fallbackUserId || ""
            });
        } else {
            for (const [subKey, subVal] of Object.entries(obj)) {
                if (!subVal || typeof subVal !== "object") continue;
                const sub = subVal as Record<string, any>;
                results.push({
                    ...sub,
                    id: sub.id || subKey,
                    userId: sub.userId || key
                });
            }
        }
    }
    return results;
}

export async function getLoginHistory(userId: string) {
    try {
        const itemsById = new Map<string, any>();

        if (isRtdbCurrentlyAvailable() && rtdb && userId) {
            try {
                // Fetch ONLY this user's loginHistory node, capped at 25 latest records
                const userSnap = await withRtdbTimeout(
                    get(rtdbQuery(ref(rtdb, `loginHistory/${userId}`), limitToLast(25))),
                    "getLoginHistory"
                );
                if (userSnap.exists()) {
                    for (const item of flattenLoginHistoryVal(userSnap.val(), userId)) {
                        itemsById.set(item.id, item);
                    }
                }
            } catch (rtdbErr: any) {
                warnRtdb(`[RTDB FALLBACK] getLoginHistory fallback to SQLite for ${userId}:`, rtdbErr?.message || rtdbErr);
            }
        }

        const rows = await db
            .select()
            .from(sqLoginHistory)
            .where(eq(sqLoginHistory.userId, userId))
            .orderBy(desc(sqLoginHistory.timestamp))
            .limit(25);
        for (const row of rows) {
            if (!itemsById.has(row.id)) {
                itemsById.set(row.id, row);
            }
        }

        return Array.from(itemsById.values())
            .sort((a, b) => normalizeTimestampMs(b.timestamp) - normalizeTimestampMs(a.timestamp))
            .slice(0, 25);
    } catch (err: any) {
        console.error("getLoginHistory failed:", err?.message || err);
        return [];
    }
}

export async function addLoginHistory(entry: any) {
    const id = entry.id || "lh-" + Date.now() + "-" + Math.random().toString(36).substring(2, 5);
    const timestamp = normalizeDateValue(entry.timestamp) || new Date();
    const entryData = {
        ...entry,
        id,
        ip: entry.ip || "",
        device: entry.device || "",
        timestamp
    };

    try {
        await db.insert(sqLoginHistory).values({
            id,
            userId: entryData.userId,
            ip: entryData.ip,
            device: entryData.device,
            timestamp
        }).onConflictDoUpdate({
            target: sqLoginHistory.id,
            set: {
                ip: entryData.ip,
                device: entryData.device,
                timestamp
            }
        });
    } catch (sqErr: any) {
        if (sqErr?.code !== "SQLITE_CONSTRAINT_FOREIGNKEY") {
            console.error("[SQLITE ADD LOGIN HISTORY ERROR]", sqErr);
        }
    }

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            const targetPath = entryData.userId ? `loginHistory/${entryData.userId}/${id}` : `loginHistory/${id}`;
            await withRtdbTimeout(
                set(
                    ref(rtdb, targetPath),
                    sanitizeForRtdb({
                        ...entryData,
                        timestamp: timestamp.toISOString()
                    })
                ),
                "addLoginHistory"
            );
        } catch (rtdbErr: any) {
            warnRtdb("[RTDB] addLoginHistory failed, saved to SQLite:", rtdbErr?.message || rtdbErr);
        }
    }

    return entryData;
}

export async function appendLocalUserActivity(
    userId: string,
    entry: { action: string; timestamp: string; ip?: string; device?: string }
) {
    try {
        const user = (await getUserById(userId)) || (await readSQLiteUserById(userId));
        if (!user) return;

        let historyArr: any[] = [];
        if (typeof user.loginHistory === "string") {
            try { historyArr = JSON.parse(user.loginHistory); } catch { historyArr = []; }
        } else if (Array.isArray(user.loginHistory)) {
            historyArr = [...user.loginHistory];
        }
        historyArr.push(entry);
        if (historyArr.length > 50) {
            historyArr = historyArr.slice(-50);
        }

        const now = new Date();
        await db.update(sqUsers)
            .set({
                loginHistory: JSON.stringify(historyArr) as any,
                lastActive: now
            })
            .where(eq(sqUsers.id, userId));

        patchUserInCaches(userId, { loginHistory: historyArr, lastActive: now });
    } catch (err: any) {
        console.error("[SQLITE APPEND USER ACTIVITY ERROR]", err?.message || err);
    }
}


// --- 8. USER ACTIVITY LOGS (RTDB NODE: userActivityLogs/{id}) ---
export async function addUserActivityLog(log: {
    id: string;
    userId: string;
    activityType: string;
    activityDescription: string;
    createdAt?: Date;
    metadata?: any;
}) {
    const id = log.id || "act-" + Date.now();
    const createdAt = normalizeDateValue(log.createdAt) || new Date();
    const metadataStr = log.metadata ? (typeof log.metadata === "string" ? log.metadata : JSON.stringify(log.metadata)) : null;

    const logData = {
        id,
        userId: log.userId,
        activityType: log.activityType,
        activityDescription: log.activityDescription,
        createdAt,
        metadata: metadataStr
    };

    try {
        await db.insert(sqUserActivityLogs).values({
            id,
            userId: logData.userId,
            activityType: logData.activityType,
            activityDescription: logData.activityDescription,
            createdAt,
            metadata: metadataStr
        }).onConflictDoUpdate({
            target: sqUserActivityLogs.id,
            set: {
                activityType: logData.activityType,
                activityDescription: logData.activityDescription,
                metadata: metadataStr
            }
        });
    } catch (sqErr: any) {
        if (sqErr?.code !== "SQLITE_CONSTRAINT_FOREIGNKEY") {
            console.error("[SQLITE ADD ACTIVITY LOG ERROR]", sqErr);
        }
    }

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            await withRtdbTimeout(
                set(
                    ref(rtdb, `userActivityLogs/${id}`),
                    sanitizeForRtdb({
                        ...logData,
                        createdAt: createdAt.toISOString()
                    })
                ),
                "addUserActivityLog"
            );
        } catch (rtdbErr: any) {
            warnRtdb("[RTDB] addUserActivityLog failed, saved to SQLite:", rtdbErr?.message || rtdbErr);
        }
    }

    return logData;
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

        const userMap = new Map<string, any>();
        if (options.userId) {
            const singleUser = await getUserById(options.userId);
            if (singleUser) userMap.set(singleUser.id, singleUser);
        } else if (usersListCache && Date.now() < usersListCache.expiresAt) {
            for (const u of usersListCache.data) userMap.set(u.id, u);
        } else {
            const localUsers = await readAllSQLiteUsers();
            for (const u of localUsers) userMap.set(u.id, u);
        }

        const logsById = new Map<string, any>();

        if (isRtdbCurrentlyAvailable() && rtdb) {
            try {
                const [logsSnap, legacySnap] = await withRtdbTimeout(
                    Promise.all([
                        get(rtdbQuery(ref(rtdb, "userActivityLogs"), limitToLast(25))),
                        get(rtdbQuery(ref(rtdb, "userActivity"), limitToLast(25)))
                    ]),
                    "getUserActivityLogs"
                );
                if (logsSnap.exists()) {
                    for (const item of rtdbValToArray(logsSnap.val())) {
                        const normalized = {
                            ...item,
                            createdAt: normalizeDateValue(item.createdAt) || item.createdAt
                        };
                        delete normalized._rtdbKey;
                        logsById.set(normalized.id, normalized);
                    }
                }
                if (legacySnap.exists()) {
                    for (const item of rtdbValToArray(legacySnap.val())) {
                        const normalized = {
                            ...item,
                            createdAt: normalizeDateValue(item.createdAt) || item.createdAt
                        };
                        delete normalized._rtdbKey;
                        if (!logsById.has(normalized.id)) {
                            logsById.set(normalized.id, normalized);
                        }
                    }
                }
            } catch (rtdbErr: any) {
                warnRtdb("[RTDB FALLBACK] getUserActivityLogs fallback to SQLite:", rtdbErr?.message || rtdbErr);
            }
        }

        if (
            logsById.size === 0 ||
            options.search ||
            options.userId ||
            (options.type && options.type !== "all") ||
            options.startDate ||
            options.endDate ||
            page > 1
        ) {
            try {
                const sqRows = await db.select().from(sqUserActivityLogs).orderBy(desc(sqUserActivityLogs.createdAt));
                for (const row of sqRows) {
                    if (!logsById.has(row.id)) {
                        logsById.set(row.id, row);
                    }
                }
            } catch (sqErr) {
                console.error("[SQLITE GET ACTIVITY LOGS ERROR]", sqErr);
            }
        }

        let logs = Array.from(logsById.values());

        logs.sort((a, b) => normalizeTimestampMs(b.createdAt) - normalizeTimestampMs(a.createdAt));

        if (options.userId) {
            logs = logs.filter(log => log.userId === options.userId);
        }
        if (options.type && options.type !== "all") {
            logs = logs.filter(log => log.activityType === options.type);
        }
        if (options.startDate) {
            const start = new Date(options.startDate).getTime();
            logs = logs.filter(log => log.createdAt && normalizeTimestampMs(log.createdAt) >= start);
        }
        if (options.endDate) {
            const end = new Date(options.endDate);
            end.setDate(end.getDate() + 1);
            const endTime = end.getTime();
            logs = logs.filter(log => log.createdAt && normalizeTimestampMs(log.createdAt) < endTime);
        }

        let joinedLogs = logs.map(log => {
            const u = userMap.get(log.userId);
            return {
                ...log,
                username: u ? u.username : "Unknown",
                email: u ? u.email : "",
                lastActive: u ? u.lastActive : null
            };
        });

        if (options.search) {
            const queryStr = options.search.trim().toLowerCase();
            joinedLogs = joinedLogs.filter(log =>
                (log.username && log.username.toLowerCase().includes(queryStr)) ||
                (log.email && log.email.toLowerCase().includes(queryStr)) ||
                (log.activityDescription && log.activityDescription.toLowerCase().includes(queryStr))
            );
        }

        const total = joinedLogs.length;
        const paginatedLogs = joinedLogs.slice(offset, offset + limitVal);

        return {
            logs: paginatedLogs,
            total,
            page,
            limit: limitVal,
            totalPages: Math.ceil(total / limitVal)
        };
    } catch (err: any) {
        console.error("getUserActivityLogs failed:", err?.message || err);
        return {
            logs: [],
            total: 0,
            page: options.page || 1,
            limit: options.limit || 50,
            totalPages: 0
        };
    }
}


// --- REALTIME PRESENCE HELPERS (RTDB NODE: presence/{userId} + SQLITE CACHE) ---
export async function updateUserPresence(userId: string, isOnline: boolean) {
    if (!userId) return;
    const now = new Date();
    const nowIso = now.toISOString();

    try {
        await db.update(sqUsers)
            .set({ isOnline: !!isOnline, lastActive: now })
            .where(eq(sqUsers.id, userId));
        patchUserInCaches(userId, { isOnline: !!isOnline, lastActive: now });
    } catch (sqErr: any) {
        console.warn("[SQLITE PRESENCE WARNING]", sqErr?.message || sqErr);
    }

    if (isRtdbCurrentlyAvailable() && rtdb) {
        try {
            await withRtdbTimeout(
                set(ref(rtdb, `presence/${userId}`), {
                    isOnline: !!isOnline,
                    lastActive: nowIso,
                    updatedAt: nowIso
                }),
                "updateUserPresence"
            );
        } catch (rtdbErr: any) {
            warnRtdb("[RTDB PRESENCE WARNING]", rtdbErr?.message || rtdbErr);
        }
    }
}

export async function getAllPresenceMap(forceRefresh = false): Promise<Record<string, { isOnline?: boolean; lastActive?: string }>> {
    if (!isRtdbCurrentlyAvailable() || !rtdb) return {};
    if (!forceRefresh && presenceMapCache && Date.now() < presenceMapCache.expiresAt) {
        return presenceMapCache.data;
    }
    if (!forceRefresh && presenceInFlightPromise) {
        return presenceInFlightPromise;
    }

    const runner = (async () => {
        try {
            const snapshot = await withRtdbTimeout(get(ref(rtdb!, "presence")), "getAllPresenceMap");
            const val = snapshot.exists() ? snapshot.val() : {};
            const clean = val && typeof val === "object" ? val : {};
            presenceMapCache = { data: clean, expiresAt: Date.now() + PRESENCE_CACHE_TTL_MS };
            return clean;
        } catch {
            return {};
        }
    })();

    presenceInFlightPromise = runner;
    try {
        return await runner;
    } finally {
        if (presenceInFlightPromise === runner) {
            presenceInFlightPromise = null;
        }
    }
}
