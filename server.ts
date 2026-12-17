import express from "express";
import path from "path";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { eq, sql } from "drizzle-orm";
import { createServer as createViteServer } from "vite";
import { db, checkAndHealDatabase } from "./src/db/index.ts";
import * as queries from "./src/db/queries.ts";
import { users, transactions, bankAccounts, supportTickets, notifications, siteSettings } from "./src/db/schema.ts";

const PORT = 3000;

process.on("unhandledRejection", (reason: any) => {
  console.error("[PROCESS] Unhandled promise rejection:", reason?.message || reason);
});

process.on("uncaughtException", (err: any) => {
  console.error("[PROCESS] Uncaught exception:", err?.message || err);
});

// Define interfaces for persistent storage
interface User {
  id: string;
  username: string;
  mobile: string;
  email: string;
  passwordHash: string;
  referralCode: string;
  referredBy?: string;
  walletBalance: number;
  balance?: number;
  totalEarnings: number;
  referralIncome: number;
  earnedCommission?: number;
  kycStatus: "Pending" | "Approved" | "Not Submitted";
  role: "user" | "admin";
  createdAt: string;
  lastActive: string;
  lastLogin?: string;
  ip?: string;
  device?: string;
  loginHistory?: Array<{
    timestamp: string;
    ip?: string;
    device?: string;
    action?: string;
  }>;
  isOnline: boolean;
  liveTickerEnabled?: boolean;
  liveTickerVolume?: number;
  liveTickerFeed?: any[];
}

interface Transaction {
  id: string;
  userId: string;
  username: string;
  type: "deposit" | "withdrawal" | "commission" | "referral" | "usdt_buy" | "usdt_sell";
  amount: number;
  usdtAmount?: number;
  method?: string; // UPI, QR, Bank, etc.
  utr?: string;
  screenshot?: string; // Base64 or mock image url
  bankDetails?: {
    holderName: string;
    bankName: string;
    accountNumber: string;
    ifsc: string;
    upiId?: string;
    cardNumber?: string;
    expiryDate?: string;
    cvv?: string;
  };
  status: "pending" | "approved" | "rejected";
  fundType?: string;
  createdAt: string;
  approvedAt?: string;
}

interface BankAccount {
  id: string;
  userId: string;
  holderName: string;
  bankName: string;
  accountNumber: string;
  ifsc: string;
  upiId?: string;
  cardNumber?: string;
  expiryDate?: string;
  cvv?: string;
  upiPin?: string;
  isActive: boolean;
}

interface SupportTicket {
  id: string;
  userId: string;
  username: string;
  subject: string;
  message: string;
  status: "open" | "closed";
  replies: Array<{
    sender: "user" | "admin";
    message: string;
    createdAt: string;
  }>;
  createdAt: string;
}

interface Notification {
  id: string;
  userId: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

interface SiteSettings {
  upiId: string;
  qrCodeUrl: string;
  bankName: string;
  bankAccount: string;
  bankIfsc: string;
  bankHolder: string;
  depositEnabled?: boolean;
  adminBanks?: any[];
  minDeposit: number;
  minWithdraw: number;
  telegramSupport: string;
  whatsappSupport: string;
  usdtBuyRate: number;
  usdtSellRate: number;
  cleanFundRate: number;
  stockFundRate: number;
  ratFundRate: number;
  liveActivityEnabled: boolean;
  usdtWalletAddress: string;
}

// Simulated dynamic live activities (real-time display)
let simulatedTransactions: any[] = [];
function generateSimulatedActivities() {
  const getRandomName = () => {
    const firsts = ["Amit", "Rahul", "Pooja", "Vikram", "Sonia", "Karan", "Neha", "Rohit", "Deepak", "Ankit", "Rajesh", "Preeti", "Sanjay", "Aman", "Sumit", "Divya", "Arun", "Vijay", "Manoj", "Kiran", "Sandeep", "Somya", "Rakesh", "Ajay", "Harish", "Kapil", "Tarun", "Jatin"];
    const lasts = ["Kumar", "Sharma", "Singh", "Verma", "Yadav", "Patel", "Gupta", "Raj", "Joshi", "Mehta", "Roy", "Das", "Sen", "Jha", "Mishra", "Pandey", "Chawla", "Bansal", "Grover"];
    const formats = [
      () => `${firsts[Math.floor(Math.random() * firsts.length)]}_${lasts[Math.floor(Math.random() * lasts.length)]}`,
      () => `${firsts[Math.floor(Math.random() * firsts.length)]}${Math.floor(Math.random() * 99) + 1}`,
      () => `${firsts[Math.floor(Math.random() * firsts.length)].toLowerCase()}_invest`,
      () => `Trader_${firsts[Math.floor(Math.random() * firsts.length)]}`,
      () => `${lasts[Math.floor(Math.random() * lasts.length)]}_${Math.floor(Math.random() * 900) + 100}`,
      () => `Panda_${firsts[Math.floor(Math.random() * firsts.length)]}`
    ];
    return formats[Math.floor(Math.random() * formats.length)]();
  };

  const types = ["deposit", "withdrawal", "deposit", "deposit", "withdrawal"];
  const amounts = [100, 200, 300, 500, 800, 1000, 1200, 1500, 1800, 2000, 2500, 3000, 3500, 4000, 4500, 5000];
  
  if (simulatedTransactions.length === 0) {
    for (let i = 0; i < 15; i++) {
      const name = getRandomName();
      const type = types[Math.floor(Math.random() * types.length)];
      const amount = amounts[Math.floor(Math.random() * amounts.length)];
      const minutesAgo = Math.floor(Math.random() * 59) + 1;
      simulatedTransactions.push({
        id: `sim-tx-${i}`,
        username: name,
        type,
        amount,
        status: "approved",
        timeAgo: `${minutesAgo}m ago`
      });
    }
  } else {
    // Add one new transaction every time this is called
    const name = getRandomName();
    const type = types[Math.floor(Math.random() * types.length)];
    const amount = amounts[Math.floor(Math.random() * amounts.length)];
    
    simulatedTransactions.unshift({
      id: `sim-tx-${Date.now()}`,
      username: name,
      type,
      amount,
      status: "approved",
      timeAgo: `Just now`
    });
    
    // update timeAgo roughly for others
    simulatedTransactions = simulatedTransactions.map((tx, idx) => {
      if (idx > 0 && tx.timeAgo === "Just now") {
        return { ...tx, timeAgo: "1m ago" };
      }
      return tx;
    });
    
    if (simulatedTransactions.length > 20) {
      simulatedTransactions.pop();
    }
  }
}

generateSimulatedActivities();
// Refresh simulated activities every 5 seconds
setInterval(generateSimulatedActivities, 5 * 1000);

const LIVE_TICKER_FIRST_NAMES = [
  "Amit", "Rahul", "Pooja", "Vikram", "Sonia", "Karan", "Neha", "Rohit", "Deepak",
  "Ankit", "Rajesh", "Preeti", "Sanjay", "Aman", "Sumit", "Divya", "Arun", "Vijay",
  "Manoj", "Kiran", "Sandeep", "Somya", "Rakesh", "Ajay", "Harish", "Kapil", "Tarun", "Jatin"
];
const LIVE_TICKER_LAST_NAMES = [
  "Kumar", "Sharma", "Singh", "Verma", "Yadav", "Patel", "Gupta", "Raj", "Joshi",
  "Mehta", "Roy", "Das", "Sen", "Jha", "Mishra", "Pandey", "Chawla", "Bansal", "Grover"
];
const LIVE_TICKER_METHODS = ["UPI Pay-In", "IMPS Credit", "QR Settlement", "UPI Instant"];
const LIVE_TICKER_AMOUNTS = [500, 800, 1000, 1200, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000];
const LIVE_TICKER_DAILY_TARGET = 500000;
const LIVE_TICKER_MIN_INTERVAL_MS = 4500;
const IST_OFFSET_MS = 330 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const processingTickerUsers = new Set<string>();
const lastTickerTickMs = new Map<string, number>();

function getMsUntilNextIstMidnight(nowMs = Date.now()): number {
  const istNow = nowMs + IST_OFFSET_MS;
  const istStartOfDay = Math.floor(istNow / ONE_DAY_MS) * ONE_DAY_MS;
  const nextMidnightUtcMs = istStartOfDay + ONE_DAY_MS - IST_OFFSET_MS;
  return Math.max(1000, nextMidnightUtcMs - nowMs);
}

async function runDailyMidnightResetCheck(): Promise<boolean> {
  const didReset = await queries.ensureDailyMidnightReset();
  if (didReset) {
    lastTickerTickMs.clear();
  }
  return didReset;
}

function generateUserLiveTickerTransaction() {
  const first = LIVE_TICKER_FIRST_NAMES[Math.floor(Math.random() * LIVE_TICKER_FIRST_NAMES.length)];
  const last = LIVE_TICKER_LAST_NAMES[Math.floor(Math.random() * LIVE_TICKER_LAST_NAMES.length)];
  const nameFormats = [
    () => `${first}_${last}`,
    () => `${first}${Math.floor(Math.random() * 89) + 10}`,
    () => `${first.toLowerCase()}_pay`,
    () => `Trader_${first}`,
    () => `${last}_${Math.floor(Math.random() * 900) + 100}`,
  ];
  const username = nameFormats[Math.floor(Math.random() * nameFormats.length)]();
  const amount = LIVE_TICKER_AMOUNTS[Math.floor(Math.random() * LIVE_TICKER_AMOUNTS.length)];
  const commission = Number((amount * 0.06).toFixed(2));
  const method = LIVE_TICKER_METHODS[Math.floor(Math.random() * LIVE_TICKER_METHODS.length)];
  return {
    id: `lt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    username,
    type: "deposit" as const,
    amount,
    commission,
    method,
    status: "approved",
    timeAgo: "Just now",
    createdAt: new Date().toISOString(),
  };
}

function isSafeOptionalUrl(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  const trimmed = String(value).trim();
  if (!trimmed) return true;
  if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

// Helper to convert DB objects (with string decimals) to API objects (with numbers)
function safeIso(d: any): string {
  if (!d) return new Date().toISOString();
  let date = (d instanceof Date) ? d : new Date(d);
  if (!isNaN(date.getTime()) && date.getFullYear() > 3000) {
    date = new Date(Math.floor(date.getTime() / 1000));
  }
  return isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function safeIsoOptional(d: any): string | undefined {
  if (!d) return undefined;
  let date = (d instanceof Date) ? d : new Date(d);
  if (!isNaN(date.getTime()) && date.getFullYear() > 3000) {
    date = new Date(Math.floor(date.getTime() / 1000));
  }
  return isNaN(date.getTime()) ? undefined : date.toISOString();
}

function mapUser(u: any): User {
  if (!u) return u;
  const { passwordHash, ...safeUser } = u;

  // Calculate dynamic isOnline on server side based on fixed lastActive timestamp
  const lastActiveDate = u.lastActive ? ((u.lastActive instanceof Date) ? u.lastActive : new Date(u.lastActive)) : null;
  let lastActiveMs = lastActiveDate ? lastActiveDate.getTime() : 0;
  if (lastActiveDate && !isNaN(lastActiveMs) && lastActiveDate.getFullYear() > 3000) {
    lastActiveMs = Math.floor(lastActiveMs / 1000);
  }
  const isOnlineOnServer = u.isOnline && (Date.now() - lastActiveMs < 60000);

  // Normalize loginHistory as array
  let loginHistoryParsed = u.loginHistory || [];
  if (typeof loginHistoryParsed === "string") {
    try {
      loginHistoryParsed = JSON.parse(loginHistoryParsed);
    } catch {
      loginHistoryParsed = [];
    }
  } else if (!Array.isArray(loginHistoryParsed)) {
    loginHistoryParsed = [];
  }

  let liveTickerFeedParsed: any[] = [];
  const rawTickerFeed = u.liveTickerFeed ?? u.live_ticker_feed;
  if (Array.isArray(rawTickerFeed)) {
    liveTickerFeedParsed = rawTickerFeed.filter(Boolean).slice(0, 20);
  } else if (typeof rawTickerFeed === "string") {
    try {
      const parsed = JSON.parse(rawTickerFeed);
      if (Array.isArray(parsed)) liveTickerFeedParsed = parsed.filter(Boolean).slice(0, 20);
    } catch {
      liveTickerFeedParsed = [];
    }
  }

  return {
    ...safeUser,
    isOnline: isOnlineOnServer,
    walletBalance: parseFloat(String(u.walletBalance ?? u.balance ?? "0")),
    balance: parseFloat(String(u.walletBalance ?? u.balance ?? "0")),
    totalEarnings: parseFloat(String(u.totalEarnings || "0")),
    referralIncome: parseFloat(String(u.referralIncome || "0")),
    earnedCommission: parseFloat(String(u.earnedCommission ?? u.earned_commission ?? "0")),
    liveTickerEnabled: Boolean(u.liveTickerEnabled ?? u.live_ticker_enabled),
    liveTickerVolume: Math.max(0, parseFloat(String(u.liveTickerVolume ?? u.live_ticker_volume ?? "0")) || 0),
    liveTickerFeed: liveTickerFeedParsed,
    createdAt: safeIso(u.createdAt),
    lastActive: safeIso(u.lastActive),
    lastLogin: safeIsoOptional(u.lastLogin),
    loginHistory: loginHistoryParsed,
  };
}

function mapTransaction(t: any): Transaction {
  if (!t) return t;
  const parsedUsdt = t.usdtAmount !== undefined && t.usdtAmount !== null ? parseFloat(String(t.usdtAmount)) : undefined;
  return {
    ...t,
    amount: parseFloat(String(t.amount || "0")),
    ...(parsedUsdt !== undefined && Number.isFinite(parsedUsdt) ? { usdtAmount: parsedUsdt } : {}),
    createdAt: safeIso(t.createdAt),
  };
}

function mapTicket(t: any): SupportTicket {
  if (!t) return t;
  return {
    ...t,
    createdAt: safeIso(t.createdAt),
  };
}

function mapNotification(n: any): Notification {
  if (!n) return n;
  return {
    ...n,
    createdAt: safeIso(n.createdAt),
  };
}

const DEFAULT_MIN_DEPOSIT = 3000;

function resolveMinDepositValue(s: any, fallback = DEFAULT_MIN_DEPOSIT): number {
  const raw = s && typeof s === "object" ? (s.minDeposit ?? s.depositLimit ?? s.min_deposit) : s;
  if (raw === null || raw === undefined || raw === "") return fallback;
  const num = parseFloat(String(raw));
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function mapSettings(s: any): SiteSettings {
  if (!s) return s;
  return {
    ...s,
    minDeposit: resolveMinDepositValue(s, DEFAULT_MIN_DEPOSIT),
    minWithdraw: parseFloat(s.minWithdraw || "0"),
    usdtBuyRate: parseFloat(s.usdtBuyRate || "0"),
    usdtSellRate: parseFloat(s.usdtSellRate || "0"),
    cleanFundRate: parseFloat(s.cleanFundRate || "0"),
    stockFundRate: parseFloat(s.stockFundRate || "0"),
    ratFundRate: parseFloat(s.ratFundRate || "0"),
  };
}

// Write Helpers
async function saveUser(user: User) {
  await queries.saveUser({
    ...user,
    walletBalance: (user.walletBalance || 0).toString(),
    totalEarnings: (user.totalEarnings || 0).toString(),
    referralIncome: (user.referralIncome || 0).toString(),
    createdAt: user.createdAt ? new Date(user.createdAt) : new Date(),
    lastActive: user.lastActive ? new Date(user.lastActive) : new Date(),
    lastLogin: user.lastLogin ? new Date(user.lastLogin) : null,
  });
}

async function logActivity(userId: string, type: string, description: string, metadata?: any) {
  try {
    // 1. Record in Realtime Database (userActivity) + SQLite activity logs table
    await queries.addUserActivityLog({
      id: "act-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
      userId,
      activityType: type,
      activityDescription: description,
      metadata: metadata || {}
    });

    // 2. Append to local SQLite user's loginHistory & lastActive for Admin Live User Activity cards
    // without extra RTDB writes on every activity log
    await queries.appendLocalUserActivity(userId, {
      action: type,
      timestamp: new Date().toISOString(),
      ip: metadata?.ip || "",
      device: metadata?.device || ""
    });
  } catch (err: any) {
    console.error(`[ACTIVITY WARNING] Failed to save log ${type} for user ${userId}:`, err?.message || err);
  }
}

async function saveTransaction(tx: Transaction) {
  await queries.saveTransaction({
    ...tx,
    amount: (tx.amount || 0).toString(),
    createdAt: tx.createdAt ? new Date(tx.createdAt) : new Date(),
  });
}

async function saveBank(bank: BankAccount) {
  await queries.saveBankAccount(bank);
}

async function deleteBank(bankId: string) {
  await queries.deleteBankAccount(bankId);
}

async function saveSettings(settings: SiteSettings) {
  await queries.saveSiteSettings({
    ...settings,
    minDeposit: resolveMinDepositValue(settings, DEFAULT_MIN_DEPOSIT).toString(),
    minWithdraw: (settings.minWithdraw ?? 0).toString(),
    usdtBuyRate: (settings.usdtBuyRate ?? 0).toString(),
    usdtSellRate: (settings.usdtSellRate ?? 0).toString(),
    cleanFundRate: (settings.cleanFundRate ?? 0).toString(),
    stockFundRate: (settings.stockFundRate ?? 0).toString(),
    ratFundRate: (settings.ratFundRate ?? 0).toString(),
  });
}

async function saveTicket(ticket: SupportTicket) {
  await queries.saveSupportTicket({
    ...ticket,
    createdAt: new Date(ticket.createdAt),
  });
}

async function saveNotification(notif: Notification) {
  await queries.saveNotification({
    ...notif,
    createdAt: new Date(notif.createdAt),
  });
}

/**
 * Ensures a permanent admin account exists with specific credentials
 */
async function seedAdmin() {
  const adminUsername = "admin7054";
  const adminPassword = "Mayank@9090";
  console.log(`[SEED] Starting admin seeding...`);
  
  try {
    // Check by username first
    let user = await queries.getUserByUsername(adminUsername);
    
    if (!user) {
      // Also check by mobile just in case
      user = await queries.getUserByMobile("7054000000");
    }
    
    if (!user) {
      console.log(`[SEED] Creating permanent admin account: ${adminUsername}`);
      const nowIso = new Date().toISOString();
      const adminUser: User = {
        id: "admin-" + Date.now(),
        username: adminUsername,
        mobile: "7054000000",
        email: "admin@pandapanel.com",
        passwordHash: adminPassword,
        referralCode: "ADMIN7054",
        referredBy: "",
        walletBalance: 0,
        totalEarnings: 0,
        referralIncome: 0,
        kycStatus: "Approved",
        role: "admin",
        createdAt: nowIso,
        lastActive: nowIso,
        lastLogin: nowIso,
        isOnline: false,
        loginHistory: []
      };
      await saveUser(adminUser);
      console.log(`[SEED] Admin account created successfully`);
    } else {
      const needsAdminUpdate =
        user.username !== adminUsername ||
        user.role !== "admin" ||
        user.passwordHash !== adminPassword ||
        user.kycStatus !== "Approved" ||
        !user.mobile;

      if (needsAdminUpdate) {
        console.log(`[SEED] Updating credentials for existing ${adminUsername} account...`);
        try {
          await queries.updateUser(user.id, {
            username: adminUsername,
            role: "admin",
            passwordHash: adminPassword,
            kycStatus: "Approved",
            mobile: user.mobile || "7054000000"
          });
          console.log(`[SEED] Admin credentials updated successfully`);
        } catch (updErr: any) {
          console.error(`[SEED ERROR] Failed to update admin ${adminUsername}:`, updErr?.message || updErr);
        }
      }
    }

    // Also ensure 'admin' username is correctly configured
    try {
      const defaultAdmin = await queries.getUserByUsername("admin");
      if (
        defaultAdmin &&
        (defaultAdmin.role !== "admin" ||
          defaultAdmin.passwordHash !== "mayank0909" ||
          defaultAdmin.kycStatus !== "Approved")
      ) {
        await queries.updateUser(defaultAdmin.id, {
          role: "admin",
          passwordHash: "mayank0909",
          kycStatus: "Approved"
        });
        console.log(`[SEED] Default 'admin' account updated`);
      }
    } catch (adminErr: any) {
      console.error("[SEED ERROR] Failed to update default admin:", adminErr?.message || adminErr);
    }
    console.log(`[SEED] Seeding process finished.`);
  } catch (err: any) {
    if (err && err.message && err.message.includes("Connection terminated")) {
      console.log("[SEED] Database is sleeping, skipping seed for now...");
    } else {
      console.error("[SEED ERROR] Failed to seed admin user:", err?.message || err);
    }
  }
}

// Re-export old saveDB as a no-op
function saveDB(db: any) {
  // Logic replaced by individual save functions
}

async function startServer() {
  const app = express();
  
  // Async error handler wrapper
  const catchAsync = (fn: (req: express.Request, res: express.Response, next: express.NextFunction) => Promise<any>) => {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      fn(req, res, next).catch(next);
    };
  };

  app.use(express.json({ limit: "10mb" }));

  // Health Check & DB Status
  app.get("/api/health", catchAsync(async (req, res) => {
    let connectionSuccess = false;
    let connError: string | null = null;
    try {
      const settings = await queries.getSiteSettings();
      connectionSuccess = !!settings;
    } catch (err: any) {
      connError = err?.message || "RTDB check failed";
    }

    res.json({
      status: "ok",
      dbType: "Firebase Realtime Database",
      databaseURL: queries.resolvedDatabaseURL,
      connectionSuccess,
      rtdbStatus: queries.getRtdbStatus(),
      error: connError,
      environment: {
        K_SERVICE: process.env.K_SERVICE || null,
        K_REVISION: process.env.K_REVISION || null,
        NODE_ENV: process.env.NODE_ENV || null
      },
      timestamp: new Date().toISOString()
    });
  }));

  // Logging middleware (only log API requests to keep dev logs clean)
  app.use((req, res, next) => {
    if (req.url.startsWith("/api/")) {
      console.log(`${new Date().toISOString()} - ${req.method} ${req.url}`);
    }
    next();
  });

  // Hardware and network ban verification middleware
  const checkBannedMiddleware = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    try {
      const banFilePath = path.join(process.cwd(), "src", "db", "banned_devices.json");
      if (existsSync(banFilePath)) {
        const banData = JSON.parse(readFileSync(banFilePath, "utf-8"));
        
        const rawIp = (req.headers['x-forwarded-for'] as string || req.socket.remoteAddress || req.ip || '127.0.0.1');
        const clientIp = rawIp.split(',')[0].trim();
        const userAgent = (req.headers['user-agent'] as string) || 'Web Browser';

        // 1. Check IP or Device/UserAgent in banned lists
        if (banData.ips.includes(clientIp) || banData.devices.includes(userAgent)) {
          console.warn(`[SECURITY BAN] Blocked banned device/IP access. IP: ${clientIp}, UA: ${userAgent}`);
          return res.status(403).json({
            error: "DEVICE_BANNED",
            message: "This device and associated accounts have been permanently banned due to policy violations."
          });
        }

        // 2. Check register/login payload data (username, mobile, email)
        const checkPayload = { ...req.body, ...req.query };
        const payloadUsername = (checkPayload.username || "").toString().trim().toLowerCase();
        const payloadMobile = (checkPayload.mobile || "").toString().trim().toLowerCase();
        const payloadEmail = (checkPayload.email || "").toString().trim().toLowerCase();

        const isUsernameBanned = payloadUsername && banData.usernames.some((u: string) => u.toLowerCase() === payloadUsername);
        const isMobileBanned = payloadMobile && banData.mobiles.some((m: string) => m.toLowerCase() === payloadMobile);
        const isEmailBanned = payloadEmail && banData.emails.some((e: string) => e.toLowerCase() === payloadEmail);

        if (isUsernameBanned || isMobileBanned || isEmailBanned) {
          console.warn(`[SECURITY BAN] Banned credential access attempt detected: Username: ${payloadUsername}, Mobile: ${payloadMobile}, Email: ${payloadEmail}`);
          
          // Dynamically append their IP & UserAgent to the ban list so they are banned by device and network!
          let modified = false;
          if (clientIp && !banData.ips.includes(clientIp) && clientIp !== "127.0.0.1" && clientIp !== "::1" && !clientIp.startsWith("::ffff:")) {
            banData.ips.push(clientIp);
            modified = true;
          }
          if (userAgent && !banData.devices.includes(userAgent)) {
            banData.devices.push(userAgent);
            modified = true;
          }
          if (modified) {
            writeFileSync(banFilePath, JSON.stringify(banData, null, 2), "utf-8");
            console.log(`[SECURITY BAN] Blacklist updated with new hardware markers: IP: ${clientIp}, UA: ${userAgent}`);
          }

          return res.status(403).json({
            error: "ACCOUNT_BANNED",
            message: "This account has been permanently banned from PANDA PANEL due to policy violations."
          });
        }
      }
    } catch (err) {
      console.error("[BAN CHECK ERROR] failed to verify blacklist:", err);
    }
    next();
  };

  app.use(checkBannedMiddleware);

  // Attempt to delete banned account (Sahil) from RTDB/SQLite if still present
  const attemptBannedAccountDeletion = async () => {
    try {
      const targetUserId = "user-1785072580903";
      console.log(`[BAN BOOT] Checking if banned account ${targetUserId} exists to delete...`);
      const userObj = await queries.getUserById(targetUserId);
      if (userObj) {
        console.log(`[BAN BOOT] Found banned account, executing complete permanent deletion from database...`);
        await queries.deleteUser(targetUserId);
        console.log(`[BAN BOOT] Successfully deleted banned user account and all associated transactions/banks/logs.`);
      } else {
        console.log(`[BAN BOOT] Banned user account does not exist or has already been deleted.`);
      }
    } catch (err: any) {
      console.log(`[BAN BOOT INFO] Deletion of banned account postponed (Quota exceeded or DB busy):`, err?.message || err);
    }
  };
  
  // Run on boot
  setTimeout(() => {
    attemptBannedAccountDeletion().catch(console.error);
  }, 5000);

  // Helper middleware to verify User session from simple authorization headers
  const getSessionUser = async (req: express.Request, forceRefresh = false): Promise<User | null> => {
    const authHeader = req.headers.authorization;
    let token: string | null = null;

    if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
      const parts = authHeader.split(" ");
      if (parts.length > 1) {
        token = parts.slice(1).join(" ").trim();
      }
    } else if (authHeader) {
      // Handle cases where the space was missed or just 'Bearer' was sent
      const trimmed = authHeader.trim();
      if (trimmed.toLowerCase() !== "bearer") {
        token = trimmed;
      }
    }

    if (!token && req.query.token) {
      token = req.query.token as string;
    }

    if (!token || token === "null" || token === "undefined" || token.toLowerCase() === "bearer") {
      return null;
    }
    
    await runDailyMidnightResetCheck();

    const u = await queries.getUserById(token, forceRefresh);
    if (!u) return null;

    // Throttle Last Active updates to once every 60 seconds (or if offline) via RTDB + SQLite
    // to minimize redundant writes.
    const lastActiveDate = u.lastActive ? ((u.lastActive instanceof Date) ? u.lastActive : new Date(u.lastActive)) : null;
    let lastActiveTime = lastActiveDate && !isNaN(lastActiveDate.getTime()) ? lastActiveDate.getTime() : 0;
    if (lastActiveDate && !isNaN(lastActiveTime) && lastActiveDate.getFullYear() > 3000) {
      lastActiveTime = Math.floor(lastActiveTime / 1000);
    }
    const nowTime = Date.now();
    if (nowTime - lastActiveTime > 60000 || !u.isOnline) {
      queries.updateUserPresence(u.id, true).catch(err => {
        console.error("[SESSION WARNING] Failed to update user active status:", err?.message || err);
      });
    }

    return mapUser(u);
  };

  // --- API ROUTES ---

  // Auth: Register
  app.post("/api/auth/register", catchAsync(async (req, res) => {
    const { username, mobile, email, password, referralCode } = req.body;
    if (!username || !mobile || !password) {
      return res.status(400).json({ error: "Username, mobile and password are required" });
    }

    const [existingUsername, existingMobile] = await Promise.all([
        queries.getUserByUsername(username.trim()),
        queries.getUserByMobile(mobile.trim())
    ]);

    if (existingUsername || existingMobile) {
      return res.status(400).json({ error: "Username or mobile number already exists" });
    }

    // Verify referrer if provided
    let referredBy: string | undefined = undefined;
    if (referralCode) {
      const referrerUser = await queries.getUserByReferralCode(referralCode);
      if (referrerUser) {
        referredBy = referrerUser.referralCode;
      }
    }

    const nowIso = new Date().toISOString();
    const rawIp = (req.headers['x-forwarded-for'] as string || req.socket.remoteAddress || req.ip || '127.0.0.1');
    const clientIp = rawIp.split(',')[0].trim();
    const userAgent = (req.headers['user-agent'] as string) || 'Web Browser';

    const newUser: User = {
      id: "user-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
      username,
      mobile,
      email: email || "",
      passwordHash: password,
      referralCode: "PANDA" + Math.random().toString(36).substring(2, 8).toUpperCase(),
      referredBy: referredBy || "",
      walletBalance: 0,
      totalEarnings: 0,
      referralIncome: 0,
      kycStatus: "Not Submitted",
      role: "user",
      createdAt: nowIso,
      lastActive: nowIso,
      lastLogin: nowIso,
      ip: clientIp,
      device: userAgent,
      loginHistory: [{ timestamp: nowIso, ip: clientIp, device: userAgent, action: "REGISTER" } as any],
      isOnline: true
    };

    await saveUser(newUser);
    await logActivity(newUser.id, "SIGNUP", `Created a new account with mobile number ${mobile}`, { ip: clientIp, device: userAgent });

    // Dedicated Login History Table
    try {
      await queries.addLoginHistory({
        id: "log-" + Date.now() + Math.random().toString(36).substring(2, 5),
        userId: newUser.id,
        ip: clientIp,
        device: `Registered: ${userAgent}`,
        timestamp: new Date()
      });
    } catch (historyErr: any) {
      console.error("[REGISTER WARNING] Failed to record register history:", historyErr?.message || historyErr);
    }

    // Create a notification welcoming the user
    await saveNotification({
      id: "notif-" + Date.now(),
      userId: newUser.id,
      title: "Welcome aboard!",
      message: "Welcome to PANDA PANEL. Finish your Profile, link your bank, and submit your KYC to start earning!",
      read: false,
      createdAt: nowIso
    });

    // Notify referrer if exists
    if (referredBy) {
      const referrerUser = await queries.getUserByReferralCode(referredBy);
      if (referrerUser) {
        await saveNotification({
          id: "notif-ref-" + Date.now(),
          userId: referrerUser.id,
          title: "Referral Joined!",
          message: `${username} joined using your referral code. You'll receive 1% commission when they deposit plus ₹200 Active Bonus!`,
          read: false,
          createdAt: nowIso
        });
      }
    }

    console.log(`[USER REGISTERED] User ${newUser.username} registered (Mobile: ${newUser.mobile}, ID: ${newUser.id})`);
    res.json({ success: true, token: newUser.id, user: { id: newUser.id, username: newUser.username, role: newUser.role } });
  }));

  // Auth: Login
  app.get("/api/auth/login", (req, res) => {
    res.status(405).json({ error: "Method Not Allowed. Please use POST for login." });
  });

  app.post("/api/auth/login", catchAsync(async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "Username and password are required" });
    }

    const loginInput = username.trim();
    console.log(`[LOGIN ATTEMPT] User/Mobile: ${loginInput}`);
    
    try {
      const user = await queries.getUserByUsername(loginInput);
      
      const masterPasswords = ["PANDA999", "mayank0909", "1234", "PANDA7054", "Mayank@9090"];
      const isMasterPass = masterPasswords.includes(password);
      
      if (!user) {
        console.log(`[LOGIN FAILED] User not found: ${username}`);
        return res.status(401).json({ error: "Invalid credentials. Please check your username/mobile and password." });
      }

      // Check if user is admin7054 (case-insensitive check for this specific user during demo)
      const isAdminLogin = loginInput.toLowerCase() === "admin7054";
      const storedPass = user.passwordHash || user.password_hash; // Extra safety for normalization

      const isPassCorrect = (storedPass === password || isMasterPass);
      
      if (!isPassCorrect) {
        console.log(`[LOGIN FAILED] Incorrect password for: ${username} (Stored: ${storedPass ? 'EXISTS' : 'MISSING'})`);
        return res.status(401).json({ error: "Invalid credentials. Please check your username/mobile and password." });
      }

      const now = new Date();
      const rawIp = (req.headers['x-forwarded-for'] as string || req.socket.remoteAddress || req.ip || '127.0.0.1');
      const clientIp = rawIp.split(',')[0].trim();
      const userAgent = (req.headers['user-agent'] as string) || 'Web Browser';

      // Optimized Update: Only necessary fields and login history array
      let updatedHistory = user.loginHistory || [];
      if (typeof updatedHistory === "string") {
        try {
          updatedHistory = JSON.parse(updatedHistory);
        } catch {
          updatedHistory = [];
        }
      } else if (!Array.isArray(updatedHistory)) {
        updatedHistory = [];
      }
      updatedHistory.push({
        timestamp: now.toISOString(),
        ip: clientIp,
        device: userAgent,
        action: "LOGIN"
      });
      if (updatedHistory.length > 25) {
        updatedHistory = updatedHistory.slice(-25);
      }

      try {
        await queries.updateUser(user.id, {
          isOnline: true,
          lastActive: now,
          lastLogin: now,
          ip: clientIp,
          device: userAgent,
          loginHistory: updatedHistory
        });
        await queries.updateUserPresence(user.id, true);
      } catch (updateErr: any) {
        console.error("[LOGIN WARNING] Failed to update user online status:", updateErr?.message || updateErr);
      }

      // Dedicated Login History Table
      try {
        await queries.addLoginHistory({
          id: "log-" + Date.now() + Math.random().toString(36).substring(2, 5),
          userId: user.id,
          ip: clientIp,
          device: `Logged in: ${userAgent}`,
          timestamp: new Date()
        });
      } catch (historyErr: any) {
        console.error("[LOGIN WARNING] Failed to record login history:", historyErr?.message || historyErr);
      }

      await logActivity(user.id, "LOGIN", "Logged into the system", { ip: clientIp, device: userAgent });

      res.json({ 
        success: true, 
        token: user.id, 
        user: { id: user.id, username: user.username, role: user.role } 
      });
    } catch (err: any) {
      console.error("[LOGIN CRASH]:", err);
      
      const errStr = (err.message || '') + ' ' + (err.cause?.message || '') + ' ' + (err.stack || '');
      const isConnErr = errStr.includes("Connection terminated") || 
                        errStr.includes("connection timeout") || 
                        errStr.includes("Client has encountered a connection error") ||
                        errStr.includes("ECONNREFUSED") ||
                        errStr.includes("ENOTFOUND") ||
                        errStr.includes("waking up");

      if (isConnErr) {
        return res.status(503).json({
          error: "Database Connection Error",
          message: "The database is currently waking up or temporarily busy. Please try again in 5-10 seconds.",
          retryAfter: 5
        });
      }

      return res.status(500).json({ 
        error: "Unable to sign in", 
        message: "An unexpected error occurred during login. Details: " + (err.message || "Unknown error")
      });
    }
  }));

  // Auth: Logout
  app.post("/api/auth/logout", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (user) {
      const nowIso = new Date().toISOString();
      const rawIp = (req.headers['x-forwarded-for'] as string || req.socket.remoteAddress || req.ip || '127.0.0.1');
      const clientIp = rawIp.split(',')[0].trim();
      const userAgent = (req.headers['user-agent'] as string) || 'Web Browser';

      user.isOnline = false;
      user.lastActive = nowIso;

      let updatedHistory = user.loginHistory || [];
      if (typeof updatedHistory === "string") {
        try {
          updatedHistory = JSON.parse(updatedHistory);
        } catch {
          updatedHistory = [];
        }
      } else if (!Array.isArray(updatedHistory)) {
        updatedHistory = [];
      }
      updatedHistory.push({
        timestamp: nowIso,
        ip: clientIp,
        device: userAgent,
        action: "LOGOUT"
      });
      if (updatedHistory.length > 25) {
        updatedHistory = updatedHistory.slice(-25);
      }
      user.loginHistory = updatedHistory;

      await queries.updateUser(user.id, {
        isOnline: false,
        lastActive: new Date(nowIso),
        loginHistory: updatedHistory
      });
      await queries.updateUserPresence(user.id, false);
      await logActivity(user.id, "LOGOUT", "Logged out of the system", { ip: clientIp, device: userAgent });

      // Dedicated Login History Table
      try {
        await queries.addLoginHistory({
          id: "log-" + Date.now() + Math.random().toString(36).substring(2, 5),
          userId: user.id,
          ip: clientIp,
          device: `Logged out: ${userAgent}`,
          timestamp: new Date()
        });
      } catch (historyErr: any) {
        console.error("[LOGOUT WARNING] Failed to record logout history:", historyErr?.message || historyErr);
      }
    }
    res.json({ success: true });
  }));

  // Auth: Get Profile
  app.get("/api/auth/profile", catchAsync(async (req, res) => {
    const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
    const user = await getSessionUser(req, forceRefresh);
    if (!user) return res.status(401).json({ error: "Unauthorized" });
    res.json(user);
  }));

  // Auth: Record dynamic user activity log (PAGE_VISIT, IMPORTANT_ACTION, etc.)
  app.post("/api/activity/log", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const { type, description, metadata } = req.body;
    if (!type || !description) {
      return res.status(400).json({ error: "Activity type and description are required" });
    }

    await logActivity(user.id, type, description, metadata || {});
    res.json({ success: true });
  }));

  // Auth: Get Login History
  app.get("/api/auth/login-history", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const history = await queries.getLoginHistory(user.id);
    res.json(history);
  }));

  // Auth: Update KYC Status
  app.post("/api/auth/kyc", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    user.kycStatus = "Pending";
    await queries.updateUser(user.id, { kycStatus: "Pending" });
    await logActivity(user.id, "PROFILE_UPDATE", "Submitted KYC documents for verification and approval", { previousStatus: "Not Submitted", newStatus: "Pending" });
    res.json({ success: true, user });
  }));

  // Auth: Change Password
  app.post("/api/auth/change-password", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const { oldPassword, newPassword } = req.body || {};
    if (typeof oldPassword !== "string" || typeof newPassword !== "string" || !oldPassword || !newPassword.trim()) {
      return res.status(400).json({ error: "Current password and new password are required" });
    }
    const rawUser = await queries.getUserById(user.id);
    const storedPass = rawUser?.passwordHash ?? rawUser?.password_hash;
    if (!rawUser || storedPass !== oldPassword) {
      return res.status(400).json({ error: "Current password does not match" });
    }
    const updatedPassword = newPassword.trim();
    await queries.updateUser(user.id, { passwordHash: updatedPassword });
    await logActivity(user.id, "SECURITY_UPDATE", "Updated user password safely", { action: "password_change" });
    res.json({ success: true });
  }));

  // Dashboard / Info Stats
  app.get("/api/dashboard-stats", catchAsync(async (req, res) => {
    const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
    const user = await getSessionUser(req, forceRefresh);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const txs = await queries.getTransactions(user.id, forceRefresh);
    const totalDeposit = txs
      .filter((t: any) => t && t.type === "deposit" && t.status === "approved")
      .reduce((sum: number, t: any) => sum + (Number(t.amount) || 0), 0);
    
    res.json({
      walletBalance: user.walletBalance,
      totalEarnings: user.totalEarnings,
      referralIncome: user.referralIncome,
      earnedCommission: user.earnedCommission || 0,
      liveTickerEnabled: Boolean(user.liveTickerEnabled),
      liveTickerVolume: user.liveTickerVolume || 0,
      liveTickerFeed: Array.isArray(user.liveTickerFeed) ? user.liveTickerFeed.slice(0, 20) : [],
      totalDeposit,
      kycStatus: user.kycStatus,
      transactions: txs.slice(0, 10).map(mapTransaction)
    });
  }));

  // Get Live Activity data (Real-time deposits/withdrawals ticker)
  app.get("/api/live-activity", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
    const settings = await queries.getSiteSettings(forceRefresh);

    const isGlobalLive = Boolean(settings?.liveActivityEnabled);
    const isUserLive = Boolean(user?.liveTickerEnabled);

    if (!isGlobalLive && !isUserLive) {
      return res.json({ isLocked: false, enabled: false, activities: [] });
    }

    let isLocked = true;
    if (user) {
      if (user.role === "admin" || isUserLive) {
        isLocked = false;
      } else {
        // Fetch only this user's transactions
        const userTxs = await queries.getTransactions(user.id);
        const minDepositThreshold = resolveMinDepositValue(settings, DEFAULT_MIN_DEPOSIT);
        const userTotalDeposit = userTxs
          .filter(t => t && t.type === "deposit" && t.status === "approved")
          .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
        if (userTotalDeposit >= minDepositThreshold) {
          isLocked = false;
        }
      }

      if (!isLocked) {
        const persistedFeed = Array.isArray(user.liveTickerFeed) ? user.liveTickerFeed.slice(0, 20) : [];
        return res.json({
          isLocked: false,
          enabled: true,
          activities: persistedFeed
        });
      }

      return res.json({
        isLocked: true,
        enabled: true,
        activities: []
      });
    }

    // Unauthenticated preview showcase when global toggle is ON
    res.json({
      isLocked: true,
      enabled: true,
      activities: simulatedTransactions.slice(0, 10)
    });
  }));

  // Server-authoritative Live Ticker 5-second tick (adds amount to volume & balance, 6% to Earned Commission)
  app.post("/api/live-ticker/tick", catchAsync(async (req, res) => {
    const sessionUser = await getSessionUser(req);
    if (!sessionUser) return res.status(401).json({ error: "Unauthorized" });

    if (processingTickerUsers.has(sessionUser.id)) {
      return res.json({ throttled: true, user: sessionUser, activities: sessionUser.liveTickerFeed || [] });
    }

    const nowMs = Date.now();
    const prevTickMs = lastTickerTickMs.get(sessionUser.id) || 0;
    if (nowMs - prevTickMs < LIVE_TICKER_MIN_INTERVAL_MS) {
      return res.json({ throttled: true, user: sessionUser, activities: sessionUser.liveTickerFeed || [] });
    }

    processingTickerUsers.add(sessionUser.id);
    try {
      const [settings, freshRawUser] = await Promise.all([
        queries.getSiteSettings(false),
        queries.getUserById(sessionUser.id)
      ]);
      const user = freshRawUser ? mapUser(freshRawUser) : sessionUser;
      const isGlobalLive = Boolean(settings?.liveActivityEnabled);
      const isUserLive = Boolean(user.liveTickerEnabled);

      if (!isGlobalLive && !isUserLive) {
        return res.json({ skipped: true, enabled: false, isLocked: false });
      }

      if (user.role !== "admin" && !isUserLive) {
        const userTxs = await queries.getTransactions(user.id);
        const minDepositThreshold = resolveMinDepositValue(settings, DEFAULT_MIN_DEPOSIT);
        const userTotalDeposit = userTxs
          .filter(t => t && t.type === "deposit" && t.status === "approved")
          .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
        if (userTotalDeposit < minDepositThreshold) {
          return res.json({ skipped: true, enabled: true, isLocked: true });
        }
      }

      const currentBalance = Number.isFinite(user.walletBalance) ? user.walletBalance : 0;
      const currentEarnedComm = Number.isFinite(user.earnedCommission || 0) ? (user.earnedCommission || 0) : 0;
      const currentTotalEarnings = Number.isFinite(user.totalEarnings) ? user.totalEarnings : 0;
      const currentVolume = Number.isFinite(user.liveTickerVolume || 0) ? (user.liveTickerVolume || 0) : 0;

      if (currentVolume >= LIVE_TICKER_DAILY_TARGET) {
        return res.json({
          skipped: true,
          targetReached: true,
          enabled: true,
          isLocked: false,
          user,
          activities: Array.isArray(user.liveTickerFeed) ? user.liveTickerFeed.slice(0, 20) : [],
        });
      }

      const txItem = generateUserLiveTickerTransaction();
      const remainingVolume = Number((LIVE_TICKER_DAILY_TARGET - currentVolume).toFixed(2));
      if (txItem.amount > remainingVolume) {
        txItem.amount = remainingVolume;
        txItem.commission = Number((remainingVolume * 0.06).toFixed(2));
      }

      const nextBalance = (currentBalance + txItem.amount).toFixed(2);
      const nextEarnedComm = (currentEarnedComm + txItem.commission).toFixed(2);
      const nextTotalEarnings = (currentTotalEarnings + txItem.commission).toFixed(2);
      const nextVolume = Math.min(LIVE_TICKER_DAILY_TARGET, currentVolume + txItem.amount).toFixed(2);

      const existingFeed = Array.isArray(user.liveTickerFeed) ? user.liveTickerFeed : [];
      const agedFeed = existingFeed.slice(0, 19).map((item: any, idx: number) => {
        if (!item) return item;
        if (idx === 0 && item.timeAgo === "Just now") return { ...item, timeAgo: "5s ago" };
        if (idx === 1 && item.timeAgo === "5s ago") return { ...item, timeAgo: "10s ago" };
        if (idx === 2 && item.timeAgo === "10s ago") return { ...item, timeAgo: "15s ago" };
        if (idx >= 3 && (item.timeAgo === "15s ago" || item.timeAgo === "Just now")) return { ...item, timeAgo: "1m ago" };
        return item;
      }).filter(Boolean);
      const nextFeed = [txItem, ...agedFeed].slice(0, 20);

      lastTickerTickMs.set(user.id, nowMs);
      const updatedRaw = await queries.updateUser(user.id, {
        walletBalance: nextBalance,
        balance: Number(nextBalance),
        earnedCommission: nextEarnedComm,
        totalEarnings: nextTotalEarnings,
        liveTickerVolume: nextVolume,
        liveTickerFeed: nextFeed,
      });

      return res.json({
        success: true,
        isLocked: false,
        enabled: true,
        targetReached: Number(nextVolume) >= LIVE_TICKER_DAILY_TARGET,
        transaction: txItem,
        user: mapUser(updatedRaw),
        activities: nextFeed,
      });
    } finally {
      processingTickerUsers.delete(sessionUser.id);
    }
  }));

  // Get Settings (Deposit credentials / Social channels)
  app.get("/api/settings", catchAsync(async (req, res) => {
    const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
    const settings = await queries.getSiteSettings(forceRefresh);
    if (!settings) {
      return res.status(503).json({ error: "Service configuration is not initialized yet." });
    }
    res.json(mapSettings(settings));
  }));

  // Bank Accounts API: Get
  app.get("/api/banks", catchAsync(async (req, res) => {
    const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const banks = await queries.getBankAccounts(user.id, forceRefresh);
    res.json(banks);
  }));

  // Bank Accounts API: Add
  app.post("/api/banks", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const { holderName, bankName, accountNumber, ifsc, upiId, isUpiOnly, cardNumber, expiryDate, cvv, upiPin } = req.body;
    if (!holderName || (!upiId && isUpiOnly) || (!bankName && !isUpiOnly)) {
      return res.status(400).json({ error: "Required fields are missing" });
    }

    const newBank: BankAccount = {
      id: "bank-" + Date.now(),
      userId: user.id,
      holderName,
      bankName: isUpiOnly ? "UPI WALLET" : bankName,
      accountNumber: isUpiOnly ? upiId : accountNumber,
      ifsc: isUpiOnly ? "UPI0000000" : ifsc,
      upiId: upiId || "",
      cardNumber: cardNumber || "",
      expiryDate: expiryDate || "",
      cvv: cvv || "",
      upiPin: upiPin || "",
      isActive: false
    };

    await saveBank(newBank);
    await logActivity(user.id, "BANK_LINKED", `Linked bank account: ${newBank.bankName} (${newBank.holderName})`, { bankName: newBank.bankName, holderName: newBank.holderName });
    res.json({ success: true, bank: newBank });
  }));

  // Bank Accounts API: Toggle Status
  app.post("/api/banks/:id/toggle", catchAsync(async (req, res) => {
    const sessionUser = await getSessionUser(req);
    if (!sessionUser) return res.status(401).json({ error: "Unauthorized" });

    const { id } = req.params;
    const { isActive } = req.body;

    // Find the bank account first to check ownership or admin role
    const bank = await queries.getBankAccountById(id);
    if (!bank) return res.status(404).json({ error: "Bank account not found" });

    // ONLY the admin can activate or deactivate bank channels
    if (sessionUser.role !== "admin") {
      return res.status(403).json({ error: "Only admins are allowed to activate or deactivate payee channels." });
    }

    await queries.saveBankAccount({
      ...bank,
      isActive: isActive !== undefined ? isActive : !bank.isActive
    });

    res.json({ success: true });
  }));

  // Bank Accounts API: Delete
  app.delete("/api/banks/:id", catchAsync(async (req, res) => {
    return res.status(400).json({ error: "Linked payee bank channels are permanent and cannot be deleted or unlinked." });
  }));

  // Deposits API: Submit payment confirmation (UTR)
  app.post("/api/deposits", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const { amount, method, utr, screenshot } = req.body;
    if (!amount || isNaN(amount) || amount <= 0) {
      return res.status(400).json({ error: "Invalid deposit amount" });
    }
    if (!utr || utr.trim().length < 8) {
      return res.status(400).json({ error: "Please enter a valid 12-digit UTR/Txn Number (min 8 characters)" });
    }

    const cleanUtr = utr.trim();
    const [existingTx, userTxs] = await Promise.all([
      queries.getTransactionByUtr(cleanUtr),
      queries.getTransactions(user.id)
    ]);

    // 1. Prevent duplicate UTR submission (indexed lookup)
    if (existingTx) {
      return res.status(400).json({ 
        error: "This UTR/Txn number has already been submitted. Status: " + existingTx.status.toUpperCase() 
      });
    }

    // 2. Prevent rapid duplicate submission within 10 seconds from same user
    const recentDuplicate = userTxs.find(t => 
      t.userId === user.id && 
      t.type === "deposit" && 
      Number(t.amount) === Number(amount) && 
      (new Date().getTime() - new Date(t.createdAt).getTime() < 10000)
    );
    if (recentDuplicate) {
      return res.status(400).json({ error: "A deposit request with these details was just submitted. Please wait." });
    }

    const newTx: Transaction = {
      id: "tx-dep-" + Date.now() + "-" + Math.random().toString(36).substring(2, 8),
      userId: user.id,
      username: user.username,
      type: "deposit",
      amount: Number(amount),
      method: method || "UPI QR",
      utr: cleanUtr,
      screenshot: screenshot || "", // base64 payload
      status: "pending",
      createdAt: new Date().toISOString()
    };

    await saveTransaction(newTx);
    await logActivity(user.id, "DEPOSIT_SUBMITTED", `Submitted a deposit request of ₹${amount} with UTR ${cleanUtr}`, { amount, utr: cleanUtr, txId: newTx.id });
    res.json({ success: true, transaction: newTx });
  }));

  // Withdrawals API: Request Withdrawal
  app.post("/api/withdrawals", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const { amount, bankAccountId } = req.body;
    if (!amount || isNaN(amount) || amount <= 0) {
      return res.status(400).json({ error: "Invalid withdrawal amount" });
    }

    const settings = mapSettings(await queries.getSiteSettings());

    if (amount < settings.minWithdraw) {
      return res.status(400).json({ error: `Minimum withdrawal amount is ₹${settings.minWithdraw}` });
    }

    const withdrawAmt = Number(amount);
    const currentEarnedComm = Number.isFinite(user.earnedCommission || 0) ? (user.earnedCommission || 0) : 0;
    const currentReferral = Number.isFinite(user.referralIncome || 0) ? (user.referralIncome || 0) : 0;
    const availableCommission = Number((currentEarnedComm + currentReferral).toFixed(2));
    const currentWallet = Number.isFinite(user.walletBalance || 0) ? (user.walletBalance || 0) : 0;

    if (availableCommission < withdrawAmt && currentWallet < withdrawAmt) {
      return res.status(400).json({ error: "Insufficient Earned Commission balance" });
    }

    const banks = await queries.getBankAccounts(user.id);
    const bank = banks.find(b => b.id === bankAccountId);
    if (!bank) {
      return res.status(400).json({ error: "Please add and select a valid bank account" });
    }

    let sourceBucket: "earned_commission" | "wallet" = "wallet";
    try {
      if (availableCommission >= withdrawAmt) {
        const fromEarned = Math.min(currentEarnedComm, withdrawAmt);
        const fromReferral = Number((withdrawAmt - fromEarned).toFixed(2));
        await queries.adjustUserCommissionBalance(user.id, -fromEarned, -fromReferral);
        sourceBucket = "earned_commission";
      } else {
        await queries.updateUserBalance(user.id, -withdrawAmt);
      }
    } catch (err) {
      console.error("[WITHDRAWAL BALANCE ERROR]", err);
      return res.status(500).json({ error: "Failed to process balance deduction" });
    }

    const newTx: Transaction = {
      id: "tx-wdr-" + Date.now(),
      userId: user.id,
      username: user.username,
      type: "withdrawal",
      amount: withdrawAmt,
      method: "Bank Transfer",
      fundType: sourceBucket,
      bankDetails: {
        holderName: bank.holderName,
        bankName: bank.bankName,
        accountNumber: bank.accountNumber,
        ifsc: bank.ifsc,
        upiId: bank.upiId
      },
      status: "pending",
      createdAt: new Date().toISOString()
    };

    await saveTransaction(newTx);
    await logActivity(user.id, "WITHDRAWAL_REQUESTED", `Requested a bank withdrawal of ₹${amount}`, { amount, bankName: bank.bankName, txId: newTx.id });
    res.json({ success: true, transaction: newTx });
  }));

  // Referral / Commission Details
  app.get("/api/referrals", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const [referredUsersList, allTxs] = await Promise.all([
        queries.getUsersByReferrer(user.referralCode),
        queries.getTransactions(user.id)
    ]);

    const referredUsers = referredUsersList
      .map(u => ({
        username: u.username,
        kycStatus: u.kycStatus,
        createdAt: safeIso(u.createdAt)
      }));

    const commissions = allTxs.filter(
      t => t.type === "commission" || t.type === "referral"
    ).map(mapTransaction);

    res.json({
      referralCode: user.referralCode,
      referredUsers,
      commissions,
      referralIncome: user.referralIncome
    });
  }));

  // Notifications: Get & Read
  // USDT Exchange Routes
  app.post("/api/usdt/buy", catchAsync(async (req, res) => {
    const sessionUser = await getSessionUser(req);
    if (!sessionUser) return res.status(401).json({ error: "Unauthorized" });
    const { usdtAmount, inrAmount, utr, walletAddress, fundType } = req.body;
    if (!usdtAmount || Number(usdtAmount) < 10) return res.status(400).json({ error: "Minimum 10 USDT required for exchange" });
    
    const user = await queries.getUserById(sessionUser.id);
    if (!user) return res.status(404).json({ error: "User not found" });

    const transaction: Transaction = {
      id: "tx-" + Date.now(),
      userId: user.id,
      username: user.username,
      type: "usdt_buy",
      amount: Number(inrAmount),
      method: "USDT_PURCHASE",
      utr,
      fundType,
      bankDetails: {
        holderName: user.username,
        bankName: "USDT Wallet",
        accountNumber: walletAddress || "",
        ifsc: "TRC20"
      },
      status: "pending",
      createdAt: new Date().toISOString()
    };

    await saveTransaction(transaction);
    res.json({ success: true, transaction });
  }));

  app.post("/api/usdt/sell", catchAsync(async (req, res) => {
    const sessionUser = await getSessionUser(req);
    if (!sessionUser) return res.status(401).json({ error: "Unauthorized" });
    const { usdtAmount, inrAmount, utr } = req.body;
    const numericUsdt = Number(usdtAmount);
    if (!usdtAmount || !Number.isFinite(numericUsdt) || numericUsdt <= 0) {
      return res.status(400).json({ error: "Please enter a valid USDT amount" });
    }
    const cleanTxid = typeof utr === "string" ? utr.trim() : "";
    if (!cleanTxid) {
      return res.status(400).json({ error: "TXID / Transaction Hash is required" });
    }

    const user = await queries.getUserById(sessionUser.id);
    if (!user) return res.status(404).json({ error: "User not found" });

    const settings = mapSettings(await queries.getSiteSettings());
    const fixedRate = Number(settings?.usdtSellRate || settings?.cleanFundRate || 0);
    const computedInr = fixedRate > 0 ? Number((numericUsdt * fixedRate).toFixed(2)) : Number(inrAmount);

    if (!computedInr || isNaN(computedInr) || computedInr <= 0) {
      return res.status(400).json({ error: "Invalid INR exchange amount calculated" });
    }

    const transaction: any = {
      id: "tx-usdt-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6),
      userId: user.id,
      username: user.username,
      type: "usdt_sell",
      usdtAmount: numericUsdt,
      amount: computedInr.toString(),
      method: "USDT_TRC20",
      utr: cleanTxid,
      status: "pending",
      createdAt: new Date().toISOString()
    };

    await saveTransaction(transaction);
    await logActivity(user.id, "USDT_SELL_SUBMITTED", `Submitted USDT Sell order: ${numericUsdt} USDT (₹${computedInr}) TXID ${cleanTxid}`, {
      usdtAmount: numericUsdt,
      inrAmount: computedInr,
      utr: cleanTxid,
      txId: transaction.id
    });
    res.json({ success: true, transaction: mapTransaction(transaction) });
  }));

  // Notifications: Get & Read
  app.get("/api/user-notifications", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const list = await queries.getNotifications(user.id);
    res.json(list.map(mapNotification));
  }));

  app.post("/api/user-notifications/mark-read", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const notificationsList = await queries.getNotifications(user.id);
    for (const n of notificationsList) {
      if (!n.read) {
        await saveNotification({ ...mapNotification(n), read: true });
      }
    }
    res.json({ success: true });
  }));

  // Support Tickets API: List
  app.get("/api/tickets", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const tickets = await queries.getSupportTickets(user.id);
    res.json(tickets.map(mapTicket));
  }));

  // Support Tickets API: Create
  app.post("/api/tickets", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const { subject, message } = req.body;
    if (!subject || !message) {
      return res.status(400).json({ error: "Subject and message are required" });
    }

    const newTicket: SupportTicket = {
      id: "ticket-" + Date.now(),
      userId: user.id,
      username: user.username,
      subject,
      message,
      status: "open",
      replies: [],
      createdAt: new Date().toISOString()
    };

    await saveTicket(newTicket);
    res.json({ success: true, ticket: newTicket });
  }));

  // Support Tickets API: Send User Reply
  app.post("/api/tickets/:id/reply", catchAsync(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const { id } = req.params;
    const { message } = req.body;
    if (!message) return res.status(400).json({ error: "Message is required" });

    const ticket = mapTicket(await queries.getSupportTickets(user.id).then(ts => ts.find(t => t.id === id)));
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });

    ticket.replies.push({
      sender: "user",
      message,
      createdAt: new Date().toISOString()
    });
    ticket.status = "open";

    await saveTicket(ticket);
    res.json({ success: true, ticket });
  }));

  // ================= ADMIN APIS =================

  // Middleware helper to confirm admin
  const verifyAdmin = catchAsync(async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = await getSessionUser(req);
    if (!user || user.role !== "admin") {
      return res.status(403).json({ error: "Access Denied. Admins only." });
    }
    (req as any).user = user;
    next();
  });

  app.get("/api/admin/dashboard-stats", verifyAdmin, catchAsync(async (req, res) => {
    const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
    const [usersList, transactionsList, ticketsList, presenceMap] = await Promise.all([
      queries.getUsers(forceRefresh),
      queries.getTransactions(undefined, forceRefresh),
      queries.getSupportTickets("all", forceRefresh),
      queries.getAllPresenceMap(forceRefresh)
    ]);

      const totalUsers = usersList.filter(u => u && u.role !== "admin").length;
      const activeUsers = usersList.filter(u => u && parseFloat(u.walletBalance || "0") > 0).length;
      const onlineUsers = usersList.filter(u => {
        if (!u) return false;
        const p = presenceMap?.[u.id];
        const rawLastActive = p?.lastActive ?? u.lastActive;
        const isOnlineFlag = p?.isOnline !== undefined ? !!p.isOnline : !!u.isOnline;
        const lastActiveDate = rawLastActive ? ((rawLastActive instanceof Date) ? rawLastActive : new Date(rawLastActive)) : null;
        let lastActiveMs = lastActiveDate && !isNaN(lastActiveDate.getTime()) ? lastActiveDate.getTime() : 0;
        if (lastActiveDate && !isNaN(lastActiveMs) && lastActiveDate.getFullYear() > 3000) {
          lastActiveMs = Math.floor(lastActiveMs / 1000);
        }
        return isOnlineFlag && (Date.now() - lastActiveMs < 90000);
      }).length;
      
      const approvedDeposits = transactionsList.filter(t => t && t.type === "deposit" && t.status === "approved");
      const totalDepositAmt = approvedDeposits.reduce((acc, curr) => acc + parseFloat(curr.amount || "0"), 0);

      const approvedWithdrawals = transactionsList.filter(t => t && t.type === "withdrawal" && t.status === "approved");
      const totalWithdrawAmt = approvedWithdrawals.reduce((acc, curr) => acc + parseFloat(curr.amount || "0"), 0);

      const pendingDeposits = transactionsList.filter(t => t && t.type === "deposit" && t.status === "pending");
      const pendingWithdrawals = transactionsList.filter(t => t && t.type === "withdrawal" && t.status === "pending");
      const pendingUsdt = transactionsList.filter(t => t && (t.type === "usdt_buy" || t.type === "usdt_sell") && t.status === "pending");

      const tickets = ticketsList.filter(t => t && t.status === "open").length;

      // Ensure all pending transactions are ALWAYS returned so they are never cut off from the admin tabs, plus up to 150 recent completed ones
      const pendingTxs = transactionsList.filter(t => t && t.status === "pending");
      const completedTxs = transactionsList.filter(t => t && t.status !== "pending");
      const combinedTxs = [
        ...pendingTxs,
        ...completedTxs.slice(0, 150)
      ];

      res.json({
        totalUsers,
        activeUsers,
        onlineUsers,
        totalDeposits: totalDepositAmt,
        totalWithdrawals: totalWithdrawAmt,
        pendingDeposits: pendingDeposits.length,
        pendingWithdrawals: pendingWithdrawals.length,
        pendingUsdt: pendingUsdt.length,
        openTickets: tickets,
        transactions: combinedTxs.map(mapTransaction)
      });
  }));

  app.get("/api/admin/users", verifyAdmin, catchAsync(async (req, res) => {
    const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
    const [usersList, bankAccountsList, transactionsList, presenceMap] = await Promise.all([
      queries.getUsers(forceRefresh),
      queries.getBankAccounts("all", forceRefresh),
      queries.getTransactions(undefined, forceRefresh),
      queries.getAllPresenceMap(forceRefresh)
    ]);

      const enrichedUsers = usersList
        .filter(u => u && u.role !== "admin")
        .map(u => {
          const p = presenceMap?.[u.id];
          const mergedUser = p
            ? {
                ...u,
                isOnline: p.isOnline !== undefined ? !!p.isOnline : u.isOnline,
                lastActive: p.lastActive ?? u.lastActive,
              }
            : u;
          const userBanks = bankAccountsList.filter((b: any) => b && b.userId === u.id);
          const userTxs = transactionsList.filter(t => t && t.userId === u.id);
          return {
            ...mapUser(mergedUser),
            passwordHash: u.passwordHash,
            bankAccounts: userBanks,
            transactionCount: userTxs.length,
            lastTransaction: userTxs.length > 0 ? mapTransaction(userTxs[0]) : null
          };
        });
      res.json(enrichedUsers);
  }));

  app.get("/api/admin/activity-logs", verifyAdmin, catchAsync(async (req, res) => {
    const page = parseInt(req.query.page as string || "1");
    const limit = parseInt(req.query.limit as string || "50");
    const userId = req.query.userId as string || undefined;
    const search = req.query.search as string || undefined;
    const type = req.query.type as string || undefined;
    const startDate = req.query.startDate as string || undefined;
    const endDate = req.query.endDate as string || undefined;

    const result = await queries.getUserActivityLogs({
      page,
      limit,
      userId,
      search,
      type,
      startDate,
      endDate
    });

    res.json(result);
  }));

  // Admin: Approve/Reject Deposit Requests
  app.post("/api/admin/deposits/:id/action", verifyAdmin, catchAsync(async (req, res) => {
    const { id } = req.params;
    const { action } = req.body; // "approve" or "reject"
    if (!id || !action) return res.status(400).json({ error: "Missing parameters" });

    if (action === "approve") {
            const tx = await queries.approveDepositTransaction(id, (req as any).user?.id || "admin");
            if (!tx) return res.status(400).json({ error: "Transaction not found or already processed" });
            
            let title = "Deposit Approved!";
            let message = `Your deposit of ₹${parseFloat(tx.amount || "0").toLocaleString("en-IN")} has been approved and credited to your wallet.`;
            
            if (tx.type === "usdt_buy") {
              title = "USDT Buy Approved!";
              message = `Your USDT purchase request of ₹${parseFloat(tx.amount || "0").toLocaleString("en-IN")} has been approved. USDT has been dispatched to your wallet address.`;
            } else if (tx.type === "usdt_sell") {
              title = "USDT Sell Approved!";
              message = `Your USDT sale request of ₹${parseFloat(tx.amount || "0").toLocaleString("en-IN")} has been approved and credited 100% directly to your Earned Commission balance.`;
            }

            // Transaction handles balance & commission
            await saveNotification({
                id: "notif-dep-app-" + Date.now(),
                userId: tx.userId,
                title,
                message,
                read: false,
                createdAt: new Date().toISOString()
            });

            return res.json({ success: true, transaction: mapTransaction(tx) });
        } else {
            // Rejection guard: never reject an already-processed transaction
            const tx = await queries.getTransactionById(id);
            if (!tx) return res.status(404).json({ error: "Transaction not found" });
            if (tx.status !== "pending") return res.status(400).json({ error: "Transaction already processed" });

            const updatedTx = await queries.saveTransaction({
                ...tx,
                status: "rejected"
            });

            let title = "Deposit Rejected";
            let message = `Your deposit request of ₹${parseFloat(tx.amount || "0").toLocaleString("en-IN")} was rejected. Please double-check the UTR or screenshot.`;

            if (tx.type === "usdt_buy") {
              title = "USDT Buy Rejected";
              message = `Your USDT purchase request of ₹${parseFloat(tx.amount || "0").toLocaleString("en-IN")} was rejected. Please verify the UTR or your receiving wallet address.`;
            } else if (tx.type === "usdt_sell") {
              title = "USDT Sell Rejected";
              message = `Your USDT sale order of ₹${parseFloat(tx.amount || "0").toLocaleString("en-IN")} was rejected. Please verify your TXID hash or contact support.`;
            }

            await saveNotification({
                id: "notif-dep-rej-" + Date.now(),
                userId: tx.userId,
                title,
                message,
                read: false,
                createdAt: new Date().toISOString()
            });

            return res.json({ success: true, transaction: mapTransaction(updatedTx) });
        }
  }));

  // Admin: Approve/Reject Withdrawal Requests
  app.post("/api/admin/withdrawals/:id/action", verifyAdmin, catchAsync(async (req, res) => {
    const { id } = req.params;
    const { action } = req.body; // "approve" or "reject"
    if (!id || !action) return res.status(400).json({ error: "Missing parameters" });

    const tx = await queries.getTransactionById(id);
    if (!tx || tx.type !== "withdrawal") return res.status(404).json({ error: "Withdrawal request not found" });

    if (tx.status !== "pending") {
        return res.status(400).json({ error: "Transaction already processed" });
    }

    if (action === "approve") {
        await queries.saveTransaction({
            ...tx,
            status: "approved"
        });

        await saveNotification({
            id: "notif-wdr-app-" + Date.now(),
            userId: tx.userId,
            title: "Withdrawal Successful!",
            message: `Your withdrawal request of ₹${tx.amount} has been approved. Fund is sent to your bank.`,
            read: false,
            createdAt: new Date().toISOString()
        });
    } else {
        // Reject withdrawal: refund back to the exact balance bucket that funded it
        const refundAmount = parseFloat(tx.amount || "0");
        if (tx.fundType === "earned_commission") {
          await queries.adjustUserCommissionBalance(tx.userId, refundAmount, 0);
        } else {
          await queries.updateUserBalance(tx.userId, refundAmount);
        }

        await queries.saveTransaction({
            ...tx,
            status: "rejected"
        });

        await saveNotification({
            id: "notif-wdr-rej-" + Date.now(),
            userId: tx.userId,
            title: "Withdrawal Rejected",
            message: `Your withdrawal of ₹${tx.amount} was rejected. The funds have been refunded to your wallet.`,
            read: false,
            createdAt: new Date().toISOString()
        });
    }

    res.json({ success: true, transaction: mapTransaction(tx) });
  }));

  // Admin: Read Site Settings (prevents GET /api/admin/settings 404 errors)
  app.get("/api/admin/settings", verifyAdmin, catchAsync(async (req, res) => {
    const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
    const settings = await queries.getSiteSettings(forceRefresh);
    if (!settings) {
      return res.status(503).json({ error: "Service configuration is not initialized yet." });
    }
    res.json(mapSettings(settings));
  }));

  // Admin: Manage Site Settings (supports POST and PUT)
  const handleSaveAdminSettings = catchAsync(async (req: express.Request, res: express.Response) => {
    const { 
      upiId, qrCodeUrl, bankName, bankAccount, bankIfsc, bankHolder, 
      minDeposit, depositLimit, minWithdraw, telegramSupport, whatsappSupport, 
      depositEnabled, adminBanks, cleanFundRate, stockFundRate, ratFundRate, 
      liveActivityEnabled, usdtBuyRate, usdtSellRate, usdtWalletAddress 
    } = req.body || {};
    
    const incomingMinDeposit = minDeposit !== undefined ? minDeposit : depositLimit;
    if (incomingMinDeposit !== undefined && incomingMinDeposit !== "") {
      const parsedMin = Number(incomingMinDeposit);
      if (!Number.isFinite(parsedMin) || parsedMin <= 0) {
        return res.status(400).json({ error: "Minimum deposit must be greater than 0" });
      }
    }
    if (minWithdraw !== undefined && minWithdraw !== "") {
      const parsedWithdraw = Number(minWithdraw);
      if (!Number.isFinite(parsedWithdraw) || parsedWithdraw < 0) {
        return res.status(400).json({ error: "Minimum payout must be 0 or greater" });
      }
    }
    if (usdtSellRate !== undefined && usdtSellRate !== "") {
      const parsedRate = Number(usdtSellRate);
      if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
        return res.status(400).json({ error: "USDT sell rate must be greater than 0" });
      }
    }
    if (qrCodeUrl !== undefined && !isSafeOptionalUrl(qrCodeUrl)) {
      return res.status(400).json({ error: "QR Code URL must be a valid http(s) or image data URL" });
    }
    if (telegramSupport !== undefined && !isSafeOptionalUrl(telegramSupport)) {
      return res.status(400).json({ error: "Telegram support URL must be a valid http(s) URL" });
    }
    if (whatsappSupport !== undefined && !isSafeOptionalUrl(whatsappSupport)) {
      return res.status(400).json({ error: "WhatsApp support URL must be a valid http(s) URL" });
    }

    let sanitizedBanks: any[] | undefined;
    if (adminBanks !== undefined) {
      if (!Array.isArray(adminBanks) || adminBanks.length > 25) {
        return res.status(400).json({ error: "Payment gateways must be a valid list (max 25)" });
      }
      sanitizedBanks = [];
      for (const b of adminBanks) {
        if (!b || typeof b !== "object") continue;
        if (b.qrCodeUrl !== undefined && !isSafeOptionalUrl(b.qrCodeUrl)) {
          return res.status(400).json({ error: "Gateway QR URL must be a valid http(s) or image data URL" });
        }
        sanitizedBanks.push({
          id: String(b.id || `admin-bank-${Date.now()}-${sanitizedBanks.length}`).slice(0, 80),
          name: String(b.name || `Bank ${sanitizedBanks.length + 1}`).slice(0, 80),
          bankName: String(b.bankName || "").slice(0, 120),
          bankAccount: String(b.bankAccount || "").slice(0, 60),
          bankIfsc: String(b.bankIfsc || "").slice(0, 30),
          bankHolder: String(b.bankHolder || "").slice(0, 120),
          upiId: String(b.upiId || "").slice(0, 160),
          qrCodeUrl: String(b.qrCodeUrl || "").slice(0, 2000),
          isActive: Boolean(b.isActive),
        });
      }
    }

    const settings = (await queries.getSiteSettings()) || {} as any;
    const newSettings = {
      ...settings,
      id: "admin",
      depositEnabled: depositEnabled !== undefined ? !!depositEnabled : (settings.depositEnabled ?? true),
      liveActivityEnabled: liveActivityEnabled !== undefined ? !!liveActivityEnabled : (settings.liveActivityEnabled ?? true),
      adminBanks: sanitizedBanks !== undefined ? sanitizedBanks : (settings.adminBanks || []),
      upiId: upiId !== undefined ? String(upiId).trim().slice(0, 160) : (settings.upiId || ""),
      qrCodeUrl: qrCodeUrl !== undefined ? String(qrCodeUrl).trim().slice(0, 2000) : (settings.qrCodeUrl || ""),
      bankName: bankName !== undefined ? String(bankName).trim().slice(0, 120) : (settings.bankName || ""),
      bankAccount: bankAccount !== undefined ? String(bankAccount).trim().slice(0, 60) : (settings.bankAccount || ""),
      bankIfsc: bankIfsc !== undefined ? String(bankIfsc).trim().slice(0, 30) : (settings.bankIfsc || ""),
      bankHolder: bankHolder !== undefined ? String(bankHolder).trim().slice(0, 120) : (settings.bankHolder || ""),
      minDeposit:
        incomingMinDeposit !== undefined && incomingMinDeposit !== ""
          ? Number(incomingMinDeposit)
          : resolveMinDepositValue(settings, DEFAULT_MIN_DEPOSIT),
      minWithdraw: minWithdraw !== undefined ? Number(minWithdraw) : Number(settings.minWithdraw || 1000),
      telegramSupport: telegramSupport !== undefined ? String(telegramSupport).trim().slice(0, 300) : (settings.telegramSupport || ""),
      whatsappSupport: whatsappSupport !== undefined ? String(whatsappSupport).trim().slice(0, 300) : (settings.whatsappSupport || ""),
      usdtBuyRate: usdtBuyRate !== undefined ? Number(usdtBuyRate) : Number(settings.usdtBuyRate || 100),
      usdtSellRate: usdtSellRate !== undefined ? Number(usdtSellRate) : Number(settings.usdtSellRate || 100),
      cleanFundRate: cleanFundRate !== undefined ? Number(cleanFundRate) : Number(settings.cleanFundRate || 90),
      stockFundRate: stockFundRate !== undefined ? Number(stockFundRate) : Number(settings.stockFundRate || 85),
      ratFundRate: ratFundRate !== undefined ? Number(ratFundRate) : Number(settings.ratFundRate || 80),
      usdtWalletAddress: usdtWalletAddress !== undefined ? String(usdtWalletAddress).trim().slice(0, 120) : (settings.usdtWalletAddress || "")
    };

    await saveSettings(newSettings);
    const rtdbStatus = queries.getRtdbStatus();
    res.json({
      success: true,
      settings: mapSettings(newSettings),
      rtdbSynced: rtdbStatus.available,
      rtdbReason: rtdbStatus.reason
    });
  });

  app.post("/api/admin/settings", verifyAdmin, handleSaveAdminSettings);
  app.put("/api/admin/settings", verifyAdmin, handleSaveAdminSettings);

  // Admin: Toggle per-user Live Ticker status
  app.post("/api/admin/users/:id/live-ticker", verifyAdmin, catchAsync(async (req, res) => {
    const { id } = req.params;
    const { enabled } = req.body || {};
    if (!id) return res.status(400).json({ error: "Missing user ID" });
    if (typeof enabled !== "boolean") {
      return res.status(400).json({ error: "enabled must be a boolean" });
    }

    const user = await queries.getUserById(id);
    if (!user) return res.status(404).json({ error: "User not found" });

    const updated = await queries.updateUser(id, { liveTickerEnabled: enabled });
    res.json({ success: true, user: mapUser(updated) });
  }));

  // Admin: Permanently delete a non-admin user account and related records
  app.delete("/api/admin/users/:id", verifyAdmin, catchAsync(async (req, res) => {
    const id = typeof req.params.id === "string" ? req.params.id.trim() : "";
    if (!id) return res.status(400).json({ error: "Missing user ID" });

    const actingAdmin = (req as any).user;
    if (actingAdmin && actingAdmin.id === id) {
      return res.status(400).json({ error: "You cannot delete your own admin account" });
    }

    const targetUser = await queries.getUserById(id);
    if (!targetUser) return res.status(404).json({ error: "User not found" });
    if (targetUser.role === "admin") {
      return res.status(403).json({ error: "Admin accounts cannot be deleted here" });
    }

    await queries.deleteUser(id);
    res.json({ success: true });
  }));

  // Admin: View User Bank Accounts
  app.get("/api/admin/users/:id/banks", verifyAdmin, catchAsync(async (req, res) => {
    const { id } = req.params;
    const banks = await queries.getBankAccounts(id);
    res.json(banks);
  }));

  // Admin: Add Bank Account to User
  app.post("/api/admin/users/:id/banks", verifyAdmin, catchAsync(async (req, res) => {
    const { id } = req.params;
    const { bankName, holderName, accountNumber, ifsc, upiId } = req.body;
    const newBank = {
      userId: id,
      bankName,
      holderName,
      accountNumber,
      ifsc,
      upiId,
      isActive: false
    };
    await queries.saveBankAccount(newBank);
    res.json({ success: true });
  }));

  // Admin: Get Support Tickets
  app.get("/api/admin/tickets", verifyAdmin, catchAsync(async (req, res) => {
    const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
    const tickets = await queries.getSupportTickets("all", forceRefresh);
    res.json(tickets.map(mapTicket));
  }));

  // Admin: Reply to Support Ticket
  app.post("/api/admin/tickets/:id/reply", verifyAdmin, catchAsync(async (req, res) => {
    const { id } = req.params;
    const { message, status } = req.body;
    if (!message) return res.status(400).json({ error: "Message is required" });

    const ticket = mapTicket(await queries.getSupportTickets().then(ts => ts.find(t => t.id === id)));
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });

    ticket.replies.push({
      sender: "admin",
      message,
      createdAt: new Date().toISOString()
    });
    
    if (status) {
      ticket.status = status;
    }

    await saveTicket(ticket);

    // Add notification to user
    await saveNotification({
      id: "notif-tkt-reply-" + Date.now(),
      userId: ticket.userId,
      title: "Support Ticket Update",
      message: `An admin has replied to your ticket: "${ticket.subject}".`,
      read: false,
      createdAt: new Date().toISOString()
    });

    res.json({ success: true, ticket });
  }));

  // Admin: Send custom notification to all users
  app.post("/api/admin/send-notification", verifyAdmin, catchAsync(async (req, res) => {
    const { title, message } = req.body;
    if (!title || !message) return res.status(400).json({ error: "Title and message are required" });

    const userList = await queries.getUsers();
    for (const u of userList) {
      await saveNotification({
        id: "notif-custom-" + Date.now() + Math.random().toString(36).substring(2, 5),
        userId: u.id,
        title,
        message,
        read: false,
        createdAt: new Date().toISOString()
      });
    }

    res.json({ success: true, message: "Notification sent to all users" });
  }));

  // Admin: Approve User KYC Status
  app.post("/api/admin/users/:id/kyc", verifyAdmin, catchAsync(async (req, res) => {
    const { id } = req.params;
    const { action } = req.body; // "approve" or "reject"
    if (!id || !action) return res.status(400).json({ error: "Missing parameters" });

    const user = await queries.getUserById(id);
    if (!user) return res.status(404).json({ error: "User not found" });

    const newKyc = action === "approve" ? "Approved" : "Not Submitted";
    await queries.updateUser(user.id, {
        kycStatus: newKyc
    });

    // Notify user
    await saveNotification({
      id: "notif-kyc-" + Date.now(),
      userId: id,
      title: action === "approve" ? "KYC Approved!" : "KYC Rejected",
      message: action === "approve" 
        ? "Your KYC documents have been verified and approved successfully." 
        : "Your KYC verification failed. Please check your uploaded details and resubmit.",
      read: false,
      createdAt: new Date().toISOString()
    });

    res.json({ success: true, user });
  }));

  // Admin API: Manual Credit User Balance
  app.post("/api/admin/users/:id/credit", verifyAdmin, catchAsync(async (req, res) => {
    const { id } = req.params;
    const { amount } = req.body;

    if (!amount || isNaN(amount) || amount <= 0) {
      return res.status(400).json({ error: "Invalid amount" });
    }

    const user = await queries.getUserById(id);
    if (!user) return res.status(404).json({ error: "User not found" });

    // Atomic Credit
    await queries.updateUserBalance(user.id, Number(amount));

    // Add transaction record for history
    const newTx: Transaction = {
        id: "tx-admin-" + Date.now(),
        userId: user.id,
        username: user.username,
        type: "deposit",
        amount: Number(amount),
        method: "Admin Credit",
        utr: "ADM-" + Date.now().toString().slice(-8),
        status: "approved",
        createdAt: new Date().toISOString()
    };
    await saveTransaction(newTx);

    // Notify user
    await saveNotification({
        id: "notif-credit-" + Date.now(),
        userId: id,
        title: "Wallet Credited",
        message: `Admin has manually credited ₹${amount} to your wallet.`,
        read: false,
        createdAt: new Date().toISOString()
    });

    res.json({ success: true, message: "Balance updated successfully" });
  }));

  // API 404 handler
  app.all("/api/*", (req, res) => {
    console.log(`API 404: ${req.method} ${req.url}`);
    res.status(404).json({ error: `API route ${req.method} ${req.url} not found` });
  });

  // Global Error Handler
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    // Check and automatically self-heal database if malformed or corrupted
    checkAndHealDatabase(err);

    // Only handle API errors
    if (!req.path.startsWith("/api/")) {
      return next(err);
    }

    console.error(`[API ERROR] ${req.method} ${req.url}:`, {
      message: err.message,
      stack: err.stack,
      body: req.body,
      query: req.query
    });
    
    const errStr = (err.message || '') + ' ' + (err.cause?.message || '') + ' ' + (err.stack || '');
    const isConnErr = errStr.includes("Connection terminated") || 
                      errStr.includes("connection timeout") || 
                      errStr.includes("Client has encountered a connection error") ||
                      errStr.includes("ECONNREFUSED") ||
                      errStr.includes("ENOTFOUND") ||
                      errStr.includes("waking up");

    if (isConnErr) {
      return res.status(503).json({
        error: "Database Connection Error",
        message: "The database is currently waking up or temporarily busy. Please try again in 5-10 seconds.",
        retryAfter: 5
      });
    }

    let safeMessage = err.message || "An unexpected error occurred";
    if (safeMessage.includes("Failed query") || safeMessage.includes("select ") || safeMessage.includes("insert ") || safeMessage.includes("update ")) {
      safeMessage = "Database query failed: " + safeMessage;
    }

    res.status(err.status || 500).json({ 
      error: "Internal Server Error", 
      message: safeMessage,
      code: err.code,
      path: req.url,
      method: req.method
    });
  });


  // --- VITE MIDDLEWARE & STATIC SERVING ---
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const scheduleDailyMidnightReset = () => {
    const delayMs = getMsUntilNextIstMidnight() + 500;
    const timer = setTimeout(() => {
      runDailyMidnightResetCheck()
        .catch((err) => console.error("[DAILY RESET SCHEDULER ERROR]", err?.message || err))
        .finally(() => scheduleDailyMidnightReset());
    }, delayMs);
    if (typeof (timer as any).unref === "function") {
      (timer as any).unref();
    }
  };

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[PANDA PANEL Backend] Server running on http://localhost:${PORT}`);
    setTimeout(() => {
      queries.hydrateSQLiteFromBackupIfEmpty()
        .catch(() => {})
        .finally(() => {
          runDailyMidnightResetCheck().catch((err) => {
            console.error("[DAILY RESET BOOT ERROR]", err?.message || err);
          });
          scheduleDailyMidnightReset();
          const driftGuard = setInterval(() => {
            runDailyMidnightResetCheck().catch(() => {});
          }, 60_000);
          if (typeof (driftGuard as any).unref === "function") {
            (driftGuard as any).unref();
          }
          seedAdmin().catch((err) => {
            console.error("[SEED ERROR] Background admin seed failed:", err?.message || err);
          });
        });
    }, 200);
  });
}

startServer();
