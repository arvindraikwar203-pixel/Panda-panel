import { apiFetch } from "./lib/api";
import {
  db,
  doc,
  onSnapshot,
  updateDoc,
  OperationType,
  handleFirestoreError,
} from "./lib/firebase";
import {
  DEFAULT_MIN_DEPOSIT,
  LIVE_TICKER_TARGET,
  getIstDateKey,
  getMsUntilNextIstMidnight,
  resolveMinDeposit,
  normalizeClientUser,
  formatSafeDate,
  formatSafeTime,
  safeInitials,
  safeIdPreview,
  safeString,
  safeNumber,
} from "./lib/safeFormat";
import React, { useState, useEffect, useRef } from "react";
import { 
  Shield, Landmark, Users, MessageSquare, Bell, LogOut, Key, UserCheck, Clock,
  HelpCircle, ChevronRight, X, User as UserIcon, Settings, Calendar, Award, RefreshCw, Smartphone, ShieldAlert
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import AuthScreens from "./components/AuthScreens";
import UserDashboard from "./components/UserDashboard";
import DepositModule from "./components/DepositModule";
import WithdrawalModule from "./components/WithdrawalModule";
import BankManager from "./components/BankManager";
import ReferralSystem from "./components/ReferralSystem";
import SupportCenter from "./components/SupportCenter";
import AdminPanel from "./components/AdminPanel";
import LiveActivityTicker from "./components/LiveActivityTicker";
import CryptoModule from "./components/CryptoModule";
import { User, Transaction, Notification, SiteSettings, BankAccount } from "./types";
import { useLiveActivity } from "./hooks/useLiveActivity";

const DEFAULT_SETTINGS: SiteSettings = {
  upiId: "paytm@upi",
  qrCodeUrl: "",
  bankName: "State Bank of India",
  bankAccount: "987654321012",
  bankIfsc: "SBIN0001234",
  bankHolder: "Panda Services",
  depositEnabled: true,
  adminBanks: [],
  minDeposit: DEFAULT_MIN_DEPOSIT,
  minWithdraw: 500,
  telegramSupport: "https://t.me/pandasupport",
  whatsappSupport: "https://wa.me/919999999999",
  usdtBuyRate: 91.5,
  usdtSellRate: 89.5,
  cleanFundRate: 90,
  stockFundRate: 90.5,
  ratFundRate: 88,
  liveActivityEnabled: false,
  usdtWalletAddress: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"
};

function parseSettingBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (lower === "true" || lower === "1") return true;
    if (lower === "false" || lower === "0") return false;
  }
  return fallback;
}

function normalizeSettingsPatch(raw: any, prev: SiteSettings, isFullSnapshot = false): Partial<SiteSettings> {
  if (!raw || typeof raw !== "object") {
    return isFullSnapshot ? { minDeposit: DEFAULT_MIN_DEPOSIT } : {};
  }

  const patch: Partial<SiteSettings> = {};
  const hasMinDepositKey =
    raw.minDeposit !== undefined || raw.depositLimit !== undefined || raw.min_deposit !== undefined;
  if (isFullSnapshot || hasMinDepositKey) {
    patch.minDeposit = resolveMinDeposit(raw, DEFAULT_MIN_DEPOSIT);
  }
  if (raw.depositLimit !== undefined && raw.depositLimit !== null && raw.depositLimit !== "") {
    const parsedLimit = Number(raw.depositLimit);
    if (Number.isFinite(parsedLimit) && parsedLimit > 0) {
      patch.depositLimit = parsedLimit;
    }
  }

  const stringFields = [
    "upiId",
    "qrCodeUrl",
    "bankName",
    "bankAccount",
    "bankIfsc",
    "bankHolder",
    "telegramSupport",
    "whatsappSupport",
    "usdtWalletAddress",
  ] as const;
  for (const key of stringFields) {
    if (raw[key] !== undefined && raw[key] !== null) {
      patch[key] = safeString(raw[key], prev[key] || "");
    }
  }

  const numberFields = [
    "minWithdraw",
    "usdtBuyRate",
    "usdtSellRate",
    "cleanFundRate",
    "stockFundRate",
    "ratFundRate",
  ] as const;
  for (const key of numberFields) {
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== "") {
      patch[key] = safeNumber(raw[key], prev[key]);
    }
  }

  if (raw.depositEnabled !== undefined && raw.depositEnabled !== null) {
    patch.depositEnabled = parseSettingBoolean(raw.depositEnabled, prev.depositEnabled ?? true);
  }
  if (raw.liveActivityEnabled !== undefined && raw.liveActivityEnabled !== null) {
    patch.liveActivityEnabled = parseSettingBoolean(raw.liveActivityEnabled, prev.liveActivityEnabled ?? true);
  }
  if (raw.adminBanks !== undefined) {
    if (Array.isArray(raw.adminBanks)) {
      patch.adminBanks = raw.adminBanks.filter(Boolean);
    } else if (typeof raw.adminBanks === "string") {
      try {
        const parsed = JSON.parse(raw.adminBanks);
        patch.adminBanks = Array.isArray(parsed) ? parsed.filter(Boolean) : [];
      } catch {
        patch.adminBanks = [];
      }
    } else if (raw.adminBanks && typeof raw.adminBanks === "object") {
      patch.adminBanks = Object.values(raw.adminBanks).filter(Boolean) as SiteSettings["adminBanks"];
    } else {
      patch.adminBanks = [];
    }
  }

  return patch;
}

export default function App() {
  const [splash, setSplash] = useState(true);
  const [token, setToken] = useState<string | null>(localStorage.getItem("panda_token"));
  const {
    activities,
    setActivities,
    isLocked: tickerLocked,
    setIsLocked: setTickerLocked,
    refresh: refreshLiveActivity,
  } = useLiveActivity();
  const [user, setUser] = useState<User | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [totalDeposit, setTotalDeposit] = useState<number>(0);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SETTINGS);
  
  // Tab control
  const [currentTab, setCurrentTab] = useState<"dashboard" | "deposit" | "withdraw" | "banks" | "referrals" | "support" | "profile" | "crypto">("dashboard");
  const [showNotifications, setShowNotifications] = useState(false);

  // Profile forms
  const [kycLoading, setKycLoading] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passError, setPassError] = useState<string | null>(null);
  const [passSuccess, setPassSuccess] = useState<string | null>(null);
  const [dbWakingMsg, setDbWakingMsg] = useState<string | null>(null);

  useEffect(() => {
    const handleWaking = (e: any) => {
      setDbWakingMsg(e?.detail?.message || null);
      setTimeout(() => setDbWakingMsg(null), 10000); // clear after 10s
    };
    const handleRecover = () => {
      setCurrentTab("dashboard");
      setShowNotifications(false);
    };
    window.addEventListener('db-waking-up', handleWaking);
    window.addEventListener('panda-panel-recover', handleRecover);
    return () => {
      window.removeEventListener('db-waking-up', handleWaking);
      window.removeEventListener('panda-panel-recover', handleRecover);
    };
  }, []);


  // Auto-fill referral code from query params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const refCode = params.get("ref");
    if (refCode) {
      localStorage.setItem("panda_ref_fill", refCode.toUpperCase());
    }
  }, []);

  // Splash Screen countdown
  useEffect(() => {
    const timer = setTimeout(() => {
      setSplash(false);
    }, 1800);
    return () => clearTimeout(timer);
  }, []);

  const fetchProfile = async (authToken: string, forceRefresh = false) => {
    try {
      const response = await apiFetch(forceRefresh ? "/api/auth/profile?refresh=true" : "/api/auth/profile", {
        headers: { "Authorization": `Bearer ${authToken}` }
      });
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) return;
      const data = await response.json();
      if (response.ok) {
        const normalized = normalizeClientUser(data);
        if (normalized) {
          setUser(normalized);
          if (Array.isArray(normalized.liveTickerFeed)) {
            setActivities(normalized.liveTickerFeed.filter(Boolean).slice(0, 20));
          }
        } else {
          handleLogout();
        }
      } else {
        // Clear stale token
        handleLogout();
      }
    } catch (err) {
      console.error("Error loading user profile", err);
    }
  };

  const fetchStats = async (authToken: string, forceRefresh = false) => {
    try {
      const response = await apiFetch(forceRefresh ? "/api/dashboard-stats?refresh=true" : "/api/dashboard-stats", {
        headers: { "Authorization": `Bearer ${authToken}` }
      });
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) return;
      const data = await response.json();
      if (response.ok && data && typeof data === "object") {
        const nextTransactions = Array.isArray(data.transactions) ? data.transactions.filter(Boolean) : [];
        setTransactions(nextTransactions);
        if (typeof data.totalDeposit === "number") {
          setTotalDeposit(safeNumber(data.totalDeposit, 0));
        } else {
          const fallbackTotal = nextTransactions
            .filter((t: any) => t?.type === "deposit" && t?.status === "approved")
            .reduce((sum: number, t: any) => sum + safeNumber(t?.amount, 0), 0);
          setTotalDeposit(fallbackTotal);
        }
        if (Array.isArray(data.liveTickerFeed)) {
          setActivities(data.liveTickerFeed.filter(Boolean).slice(0, 20));
        }
        setUser(prev => {
          if (!prev) return null;
          return normalizeClientUser({
            ...prev,
            walletBalance: data.walletBalance !== undefined ? safeNumber(data.walletBalance, prev.walletBalance) : prev.walletBalance,
            totalEarnings: data.totalEarnings !== undefined ? safeNumber(data.totalEarnings, prev.totalEarnings) : prev.totalEarnings,
            referralIncome: data.referralIncome !== undefined ? safeNumber(data.referralIncome, prev.referralIncome) : prev.referralIncome,
            earnedCommission: data.earnedCommission !== undefined ? safeNumber(data.earnedCommission, prev.earnedCommission || 0) : prev.earnedCommission,
            liveTickerEnabled: data.liveTickerEnabled !== undefined ? Boolean(data.liveTickerEnabled) : prev.liveTickerEnabled,
            liveTickerVolume: data.liveTickerVolume !== undefined ? safeNumber(data.liveTickerVolume, prev.liveTickerVolume || 0) : prev.liveTickerVolume,
            liveTickerFeed: Array.isArray(data.liveTickerFeed) ? data.liveTickerFeed : prev.liveTickerFeed,
            kycStatus: data.kycStatus || prev.kycStatus
          });
        });
      }
    } catch (err) {
      console.error("Error loading statistics", err);
    }
  };

  const fetchNotifications = async (authToken: string) => {
    try {
      const response = await apiFetch("/api/user-notifications", {
        headers: { "Authorization": `Bearer ${authToken}` }
      });
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) return;
      const data = await response.json();
      if (response.ok && Array.isArray(data)) {
        setNotifications(data.filter(Boolean));
      }
    } catch (err) {
      console.error("Error loading notifications", err);
    }
  };

  const fetchBanks = async (authToken: string, forceRefresh = false) => {
    try {
      const response = await apiFetch(forceRefresh ? "/api/banks?refresh=true" : "/api/banks", {
        headers: { "Authorization": `Bearer ${authToken}` }
      });
      if (!response.ok) return;
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) return;
      const data = await response.json();
      if (Array.isArray(data)) {
        setBanks(data.filter(Boolean));
      }
    } catch (err) {
      console.error("Error loading bank accounts", err);
    }
  };

  const firestoreSettingsSyncedRef = useRef(false);
  const lastSeenIstDateRef = useRef<string>(getIstDateKey());
  const refreshLiveActivityRef = useRef(refreshLiveActivity);
  refreshLiveActivityRef.current = refreshLiveActivity;
  const prevLiveEnabledRef = useRef<boolean | null>(null);
  const prevMinDepositRef = useRef<number | null>(null);

  const fetchGlobalSettings = async (forceRefresh = false) => {
    if (!forceRefresh && firestoreSettingsSyncedRef.current) return;
    try {
      const response = await apiFetch(forceRefresh ? "/api/settings?refresh=true" : "/api/settings");
      if (!response.ok) return;
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) return;
      const data = await response.json();
      if (!forceRefresh && firestoreSettingsSyncedRef.current) return;
      if (data && typeof data === "object") {
        setSettings(prev => ({ ...prev, ...normalizeSettingsPatch(data, prev, true) }));
      }
    } catch (err) {
      console.error("Error loading settings configuration", err);
    }
  };

  const handleRefreshData = async (forceRefresh = true) => {
    if (token) {
      // Refresh stats first, then load profile/notifications/banks in parallel
      await fetchStats(token, forceRefresh);
      await Promise.all([
        fetchProfile(token, false),
        fetchNotifications(token),
        fetchBanks(token, forceRefresh),
        fetchGlobalSettings(forceRefresh),
        ...(forceRefresh ? [refreshLiveActivity(true)] : [])
      ]);
    } else {
      await fetchGlobalSettings(forceRefresh);
    }
  };

  useEffect(() => {
    if (token) {
      handleRefreshData(false);
      refreshLiveActivityRef.current(false);
    } else {
      fetchGlobalSettings(false);
    }
  }, [token]);

  // Real-time Cloud Firestore listener on settings/admin
  useEffect(() => {
    const settingsRef = doc(db, "settings", "admin");
    const unsubscribe = onSnapshot(
      settingsRef,
      (snapshot) => {
        firestoreSettingsSyncedRef.current = true;
        if (!snapshot.exists()) {
          setSettings(prev => ({ ...prev, minDeposit: DEFAULT_MIN_DEPOSIT }));
          prevMinDepositRef.current = DEFAULT_MIN_DEPOSIT;
          return;
        }
        const raw = snapshot.data();
        setSettings(prev => ({ ...prev, ...normalizeSettingsPatch(raw, prev, true) }));

        const computedMin = resolveMinDeposit(raw, DEFAULT_MIN_DEPOSIT);
        const computedLive =
          raw && raw.liveActivityEnabled !== undefined && raw.liveActivityEnabled !== null
            ? parseSettingBoolean(raw.liveActivityEnabled, prevLiveEnabledRef.current ?? false)
            : prevLiveEnabledRef.current;

        const prevLive = prevLiveEnabledRef.current;
        const prevMin = prevMinDepositRef.current;
        prevLiveEnabledRef.current = computedLive;
        prevMinDepositRef.current = computedMin;

        const turnedLiveOn = prevLive === false && computedLive === true;
        const minChangedWhileLive = computedLive === true && prevMin !== null && prevMin !== computedMin;
        if (turnedLiveOn || minChangedWhileLive) {
          refreshLiveActivityRef.current(true);
        }
      },
      (err) => {
        const msg = String(err?.message || err || "").toLowerCase();
        if (msg.includes("quota") || msg.includes("resource-exhausted")) {
          console.warn("Firestore quota reached for settings listener; using cached state.");
          return;
        }
        console.error("Firestore settings listener error:", err);
      }
    );
    return () => unsubscribe();
  }, []);

  // Real-time Cloud Firestore listener on the signed-in user document
  useEffect(() => {
    const userId = user?.id;
    if (!userId) return;
    const userRef = doc(db, "users", userId);
    let prevEnabled: boolean | null = null;
    const unsubscribe = onSnapshot(
      userRef,
      (snapshot) => {
        if (!snapshot.exists()) return;
        const raw = snapshot.data() || {};
        const nextEnabled = parseSettingBoolean(raw.liveTickerEnabled, false);
        const didChange = prevEnabled !== null && prevEnabled !== nextEnabled;
        prevEnabled = nextEnabled;
        setUser((prev) => {
          if (!prev || prev.id !== userId) return prev;
          const nextBalance =
            raw.walletBalance !== undefined ? safeNumber(raw.walletBalance, prev.walletBalance) : prev.walletBalance;
          const nextKyc = raw.kycStatus !== undefined ? safeString(raw.kycStatus, prev.kycStatus) : prev.kycStatus;
          const nextRole =
            raw.role === "admin" || raw.role === "user" ? raw.role : prev.role;
          const nextEarned =
            raw.earnedCommission !== undefined
              ? safeNumber(raw.earnedCommission, prev.earnedCommission ?? 0)
              : prev.earnedCommission;
          const nextReferralIncome =
            raw.referralIncome !== undefined
              ? safeNumber(raw.referralIncome, prev.referralIncome)
              : prev.referralIncome;
          const nextVolume =
            raw.liveTickerVolume !== undefined
              ? safeNumber(raw.liveTickerVolume, prev.liveTickerVolume ?? 0)
              : prev.liveTickerVolume;

          if (
            Boolean(prev.liveTickerEnabled) === nextEnabled &&
            prev.walletBalance === nextBalance &&
            prev.kycStatus === nextKyc &&
            prev.role === nextRole &&
            prev.earnedCommission === nextEarned &&
            prev.referralIncome === nextReferralIncome &&
            prev.liveTickerVolume === nextVolume
          ) {
            return prev;
          }

          return {
            ...prev,
            liveTickerEnabled: nextEnabled,
            walletBalance: nextBalance,
            kycStatus: nextKyc as typeof prev.kycStatus,
            role: nextRole,
            earnedCommission: nextEarned,
            referralIncome: nextReferralIncome,
            liveTickerVolume: nextVolume,
          };
        });
        if (didChange) {
          refreshLiveActivityRef.current(true);
        }
      },
      (err) => {
        const msg = String(err?.message || err || "").toLowerCase();
        if (msg.includes("quota") || msg.includes("resource-exhausted")) {
          console.warn("Firestore quota reached for user listener; using cached state.");
          return;
        }
        try {
          handleFirestoreError(err, OperationType.GET, `users/${userId}`);
        } catch {
          // Non-fatal real-time listener error logged above
        }
      }
    );
    return () => unsubscribe();
  }, [user?.id]);

  const lastPresencePushRef = useRef<number>(0);

  // Publish lightweight client online presence to Cloud Firestore (throttled to once every 5 minutes)
  useEffect(() => {
    const userId = user?.id;
    if (!userId) return;

    let cancelled = false;
    const userRef = doc(db, "users", userId);
    const PRESENCE_THROTTLE_MS = 5 * 60_000;

    const pushPresence = (online: boolean) => {
      if (cancelled) return;
      const now = Date.now();
      if (now - lastPresencePushRef.current < PRESENCE_THROTTLE_MS) return;
      lastPresencePushRef.current = now;
      updateDoc(userRef, {
        isOnline: online,
        lastActive: new Date().toISOString(),
      }).catch(() => {
        // Ignore non-critical presence update errors
      });
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        pushPresence(true);
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }

    pushPresence(true);

    return () => {
      cancelled = true;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
    };
  }, [user?.id]);

  const handleLoginSuccess = (newToken: string, loginUser: { id: string; username: string; role: "user" | "admin" }) => {
    localStorage.setItem("panda_token", newToken);
    setToken(newToken);
    setCurrentTab("dashboard");
  };

  const handleLogout = () => {
    localStorage.removeItem("panda_token");
    setToken(null);
    setUser(null);
    setTransactions([]);
    setTotalDeposit(0);
    setNotifications([]);
    setBanks([]);
    setActivities([]);
    setTickerLocked(true);
    setCurrentTab("dashboard");
  };

  const handleKycSubmit = async () => {
    if (!token) return;
    setKycLoading(true);
    try {
      const response = await apiFetch("/api/auth/kyc", {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (response.ok) {
        handleRefreshData();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setKycLoading(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassError(null);
    setPassSuccess(null);

    if (!oldPassword || !newPassword) {
      setPassError("All fields are required");
      return;
    }

    try {
      const response = await apiFetch("/api/auth/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ oldPassword, newPassword })
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Password change failed");
      }
      setPassSuccess("Password updated successfully!");
      setOldPassword("");
      setNewPassword("");
    } catch (err: any) {
      setPassError(err.message);
    }
  };

  const markNotificationsAsRead = async () => {
    if (!token) return;
    try {
      await apiFetch("/api/user-notifications/mark-read", {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}` }
      });
      fetchNotifications(token);
    } catch (err) {
      console.error(err);
    }
  };

  const unreadCount = Array.isArray(notifications) ? notifications.filter(n => n && !n.read).length : 0;

  const minDeposit = resolveMinDeposit(settings);
  const isLiveTickerActive = Boolean(settings?.liveActivityEnabled) || Boolean(user?.liveTickerEnabled);
  const effectiveTickerLocked = user
    ? tickerLocked && !Boolean(user.liveTickerEnabled) && user.role !== "admin"
    : tickerLocked;
  const isDailyTargetReached = Boolean(user) && safeNumber(user?.liveTickerVolume, 0) >= LIVE_TICKER_TARGET;
  const displayEarnedCommission = user
    ? Math.max(0, safeNumber(user.earnedCommission, 0) + safeNumber(user.referralIncome, 0))
    : 0;

  // Automatically refresh the open dashboard at 12:00 AM IST (and when returning to the tab on a new IST day)
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let midnightTimer: number | undefined;
    lastSeenIstDateRef.current = getIstDateKey();

    const syncForNewDay = () => {
      if (cancelled) return;
      lastSeenIstDateRef.current = getIstDateKey();
      fetchStats(token, true);
      refreshLiveActivityRef.current(true);
    };

    const scheduleNext = () => {
      const delay = getMsUntilNextIstMidnight() + 1500;
      midnightTimer = window.setTimeout(() => {
        syncForNewDay();
        if (!cancelled) scheduleNext();
      }, delay);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible" && getIstDateKey() !== lastSeenIstDateRef.current) {
        syncForNewDay();
      }
    };

    scheduleNext();
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }

    return () => {
      cancelled = true;
      if (midnightTimer !== undefined) window.clearTimeout(midnightTimer);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
    };
  }, [token]);

  // Refresh live activity feed whenever the signed-in user's ticker active state changes
  useEffect(() => {
    if (!token || !user?.id) return;
    if (isLiveTickerActive) {
      refreshLiveActivityRef.current(false);
    }
  }, [token, user?.id, isLiveTickerActive]);

  // Server-authoritative 5-second Live Ticker tick (only runs when active, unlocked, and below ₹5,00,000 daily target)
  useEffect(() => {
    const userId = user?.id;
    if (!token || !userId || !isLiveTickerActive || effectiveTickerLocked || isDailyTargetReached) return;

    let cancelled = false;
    let tickInFlight = false;

    const runTick = async () => {
      if (cancelled || tickInFlight) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      tickInFlight = true;
      try {
        const response = await apiFetch("/api/live-ticker/tick", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok || cancelled) return;
        const contentType = response.headers.get("content-type");
        if (!contentType || !contentType.includes("application/json")) return;
        const data = await response.json();
        if (cancelled || !data || typeof data !== "object") return;

        if ((data.success || data.targetReached) && data.user) {
          const normalized = normalizeClientUser(data.user);
          if (normalized) {
            setUser((prev) => (prev && prev.id !== normalized.id ? prev : normalized));
          }
          if (Array.isArray(data.activities)) {
            setActivities(data.activities.filter(Boolean).slice(0, 20));
          }
          setTickerLocked(false);
        } else if (data.isLocked === true) {
          setTickerLocked(true);
        }
      } catch {
        // Ignore transient network errors; next tick will retry
      } finally {
        tickInFlight = false;
      }
    };

    const intervalId = window.setInterval(runTick, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [token, user?.id, isLiveTickerActive, effectiveTickerLocked, isDailyTargetReached, setActivities, setTickerLocked]);

  const urlParams = new URLSearchParams(window.location.search);
  const showAdminGate = urlParams.get("mode") === "admin";

  const isDeviceBanned = localStorage.getItem("panda_panel_banned") === "true";

  if (isDeviceBanned) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-6 text-center select-none font-sans">
        <div className="w-20 h-20 bg-red-600/10 border border-red-500/30 rounded-3xl flex items-center justify-center shadow-[0_0_50px_rgba(239,68,68,0.2)] mb-8">
          <ShieldAlert className="w-10 h-10 text-red-500" />
        </div>
        <h1 className="text-2xl font-black text-slate-100 uppercase tracking-widest leading-none">
          DEVICE BANNED
        </h1>
        <p className="text-[10px] text-red-500/80 font-black uppercase tracking-wider mt-2 bg-red-500/10 px-4 py-1.5 rounded-full border border-red-500/20">
          Permanent Hardware & Network Restriction
        </p>
        <p className="text-xs text-slate-400 max-w-xs mt-6 leading-relaxed">
          This device and all associated credentials have been permanently restricted from accessing the PANDA PANEL servers due to high-risk policy violations.
        </p>
        <div className="mt-12 text-[9px] text-slate-600 font-bold uppercase tracking-wider">
          Error Reference Code: BAN_HARDWARE_LOCK
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-slate-200 font-sans flex flex-col antialiased selection:bg-red-500/30 selection:text-red-400">
      
      {/* Dynamic Animated Splash Screen */}
      <AnimatePresence>
        {splash && (
          <motion.div
            key="splash"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
            className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.2, type: "spring", stiffness: 100 }}
              className="w-24 h-24 rounded-full bg-gradient-to-br from-red-600 to-rose-600 border-2 border-white/20 shadow-[0_0_45px_rgba(239,68,68,0.45)] mb-6 flex items-center justify-center text-4xl font-black text-white tracking-widest"
            >
              PP
            </motion.div>
            <motion.h1
              initial={{ y: 15, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.4 }}
              className="text-4xl font-black bg-gradient-to-r from-red-400 via-rose-500 to-orange-300 bg-clip-text text-transparent tracking-tight"
            >
              PANDA PANEL
            </motion.h1>
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.4 }}
              transition={{ delay: 0.8 }}
              className="text-[8px] text-slate-500 uppercase tracking-[2px] mt-1 font-bold text-center"
            >
              Earn Premium Level Commissions
            </motion.p>
            <div className="mt-8 w-16 h-1 bg-slate-900 rounded-full overflow-hidden">
              <motion.div 
                initial={{ left: "-100%" }}
                animate={{ left: "100%" }}
                transition={{ repeat: Infinity, duration: 1.2, ease: "linear" }}
                className="h-full bg-red-500 w-1/2 relative rounded-full"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Container framed like a premium smartphone viewport for high density */}
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col bg-black min-h-screen relative shadow-[0_0_50px_rgba(0,0,0,0.8)] border-x border-slate-900/40">
        
        {/* Top App Header with brand */}
        <header className="sticky top-0 z-30 bg-black/90 backdrop-blur-xl border-b border-slate-900/50 px-4 py-3 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full flex items-center justify-center bg-gradient-to-br from-red-600 to-rose-600 border-2 border-white/20 shadow-[0_0_15px_rgba(239,68,68,0.3)] text-white font-black text-base tracking-widest shrink-0">
                PP
              </div>
              <div className="flex flex-col">
                <span className="font-black text-xl tracking-tighter uppercase text-red-500 leading-none">
                PANDA PANEL™
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button 
                onClick={() => setCurrentTab("support")}
                className="w-14 h-14 bg-slate-900/50 border border-slate-800 rounded-xl flex flex-col items-center justify-center gap-1 transition active:scale-95"
              >
                <HelpCircle className="w-5 h-5 text-red-500" />
                <span className="text-[8px] font-bold text-slate-300 uppercase tracking-tighter">Help</span>
              </button>

              <button 
                onClick={() => {
                  setShowNotifications(true);
                  markNotificationsAsRead();
                }} 
                className="w-14 h-14 bg-slate-900/50 border border-slate-800 rounded-xl flex flex-col items-center justify-center gap-1 transition active:scale-95 relative"
              >
                <Bell className="w-5 h-5 text-red-500" />
                <span className="text-[8px] font-bold text-slate-300 uppercase tracking-tighter">Notifications</span>
                {unreadCount > 0 && (
                  <span className="absolute top-2 right-2 w-1.5 h-1.5 bg-red-500 rounded-full animate-ping" />
                )}
              </button>

              <button 
                onClick={() => setCurrentTab("profile")}
                className="w-14 h-14 bg-slate-900/50 border border-slate-800 rounded-xl flex flex-col items-center justify-center gap-1 transition active:scale-95"
              >
                <UserIcon className="w-5 h-5 text-red-500" />
                <span className="text-[8px] font-bold text-slate-300 uppercase tracking-tighter">Account</span>
              </button>
            </div>
          </div>

          {/* Sub-ticker */}
          <div className="flex items-center justify-center overflow-hidden border-y border-slate-900/50 py-1">
            <div className="flex gap-8 animate-infinite-scroll">
              <span className="text-[10px] font-black text-red-500 uppercase tracking-widest whitespace-nowrap">
                • PANDA PANEL™ •
              </span>
              <span className="text-[10px] font-black text-red-500 uppercase tracking-widest whitespace-nowrap">
                • DEPOSITS LIVE •
              </span>
              <span className="text-[10px] font-black text-red-500 uppercase tracking-widest whitespace-nowrap">
                • WITHDRAWALS ACTIVE •
              </span>
            </div>
          </div>
        </header>

        {/* Content Flow Container */}
        <main className="flex-1 p-4 pb-20 space-y-6">
          <AnimatePresence mode="wait">
            {!token ? (
              /* Unauthorized Screens */
              <motion.div
                key="auth"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <AuthScreens 
                  onLoginSuccess={handleLoginSuccess} 
                  adminAutoToggle={() => handleLoginSuccess("admin-1", { id: "admin-1", username: "admin", role: "admin" })}
                  showAdminGate={showAdminGate}
                />
                
                {/* Global Live activity shown on auth for security showcase */}
                {Boolean(settings?.liveActivityEnabled) && (
                  <div className="mt-8">
                    <LiveActivityTicker activities={activities} isLocked={tickerLocked} minDeposit={minDeposit} />
                  </div>
                )}
              </motion.div>
            ) : !user ? (
              /* Loading Profile */
              <div className="flex flex-col items-center justify-center py-20">
                <RefreshCw className="w-8 h-8 text-red-400 animate-spin" />
                <p className="text-xs text-slate-500 mt-2 font-mono">Connecting securely to PANDA ledger...</p>
              </div>
            ) : (
              /* Authorized Screens */
              <motion.div
                key="main"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="space-y-6"
              >
                {/* Admin Quick Redirection Access Banner */}
                {user.role === "admin" && (
                  <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-2xl flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Settings className="w-4 h-4 text-red-500 animate-spin" />
                      <div className="text-xs">
                        <span className="font-extrabold text-red-400">Control Panel Loaded</span>
                        <p className="text-[10px] text-slate-400 mt-0.5">Manage deposits, withdraws & site settings</p>
                      </div>
                    </div>
                    <button
                      onClick={() => setCurrentTab("support")} // We use standard tabs or render AdminPanel overlay
                      className="text-[10px] bg-red-500 hover:bg-red-400 text-white font-extrabold px-2.5 py-1 rounded-lg transition shrink-0"
                    >
                      Admin Panel
                    </button>
                  </div>
                )}

                {/* Main Dynamic View routing switcher */}
                {currentTab === "dashboard" && settings && (
                  <UserDashboard 
                    user={user}
                    settings={settings}
                    transactions={transactions}
                    totalDeposit={totalDeposit}
                    onNavigate={(tab) => setCurrentTab(tab)}
                    unreadNotificationsCount={unreadCount}
                    onOpenNotifications={() => {
                      setShowNotifications(true);
                      markNotificationsAsRead();
                    }}
                    onKycSubmit={() => setCurrentTab("profile")}
                    banks={banks}
                    tickerActivities={activities}
                    tickerLocked={effectiveTickerLocked}
                  />
                )}

                {currentTab === "deposit" && settings && (
                  <DepositModule 
                    settings={settings}
                    onBack={() => setCurrentTab("dashboard")}
                    token={token}
                    onRefresh={handleRefreshData}
                    tickerActivities={activities}
                    tickerLocked={effectiveTickerLocked}
                  />
                )}

                {currentTab === "withdraw" && settings && (
                  <WithdrawalModule 
                    settings={settings}
                    walletBalance={displayEarnedCommission}
                    onBack={() => setCurrentTab("dashboard")}
                    token={token}
                    onRefresh={handleRefreshData}
                    transactions={transactions}
                  />
                )}

                {currentTab === "banks" && (
                  <BankManager 
                    onBack={() => setCurrentTab("dashboard")}
                    token={token}
                    onBanksChanged={() => fetchBanks(token, false)}
                  />
                )}

                {currentTab === "referrals" && (
                  <ReferralSystem 
                    onBack={() => setCurrentTab("dashboard")}
                    token={token}
                  />
                )}

                {currentTab === "support" && user.role === "admin" ? (
                  /* Admin Panel directly overrides Support Tab for Admins */
                  <AdminPanel 
                    onBack={() => setCurrentTab("dashboard")}
                    token={token}
                    currentSettings={settings}
                    onSettingsUpdated={(updated) => {
                      if (updated) {
                        setSettings(prev => ({ ...prev, ...normalizeSettingsPatch(updated, prev, true) }));
                      }
                      fetchGlobalSettings(true);
                      refreshLiveActivity(true);
                    }}
                    onUserLiveTickerChanged={(uid, enabled) => {
                      setUser((prev) => (prev && prev.id === uid ? { ...prev, liveTickerEnabled: enabled } : prev));
                      if (user?.id === uid) {
                        refreshLiveActivity(true);
                      }
                    }}
                  />
                ) : currentTab === "support" && settings && (
                  <SupportCenter 
                    settings={settings}
                    onBack={() => setCurrentTab("dashboard")}
                    token={token}
                  />
                )}

                {currentTab === "crypto" && settings && (
                  <CryptoModule 
                    user={user}
                    settings={settings}
                    onBack={() => setCurrentTab("dashboard")}
                    token={token}
                    onRefresh={handleRefreshData}
                  />
                )}

                {currentTab === "profile" && (
                  <div className="space-y-5">
                    {/* User Info Details Summary */}
                    <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 text-center relative overflow-hidden shadow-xl">
                      <div className="w-16 h-16 rounded-full bg-gradient-to-br from-red-600 to-rose-600 border-2 border-white/20 flex items-center justify-center font-black text-white text-2xl mx-auto shadow-[0_0_25px_rgba(239,68,68,0.35)] tracking-widest">
                        {safeInitials(user?.username, "PP")}
                      </div>
                      <h3 className="font-black text-slate-100 text-lg mt-3">{safeString(user?.username, "User")}</h3>
                      <p className="text-xs text-slate-400 mt-0.5 font-mono">{safeString(user?.email) || "No email linked"}</p>

                      <div className="mt-4 flex justify-center gap-2">
                        <span className="text-[10px] px-3 py-1 bg-[#05070D] rounded-xl border border-slate-800 font-black text-slate-300 font-mono">
                          ID: {safeIdPreview(user?.id, 8)}
                        </span>
                        <span className={`text-[10px] px-3 py-1 rounded-xl border font-black uppercase tracking-wider ${
                          user?.kycStatus === "Approved" 
                            ? "bg-green-500/10 text-green-400 border-green-500/20" 
                            : user?.kycStatus === "Pending"
                            ? "bg-red-500/10 text-red-400 border-red-500/20 animate-pulse"
                            : "bg-red-500/10 text-red-400 border-red-500/20"
                        }`}>
                          KYC: {user?.kycStatus || "Not Submitted"}
                        </span>
                      </div>
                    </div>

                    {/* KYC Document Submission Module */}
                    {user.kycStatus !== "Approved" && (
                      <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 space-y-3 shadow-xl">
                        <h4 className="text-xs font-black uppercase tracking-wider text-red-500 flex items-center gap-1.5">
                          <UserCheck className="w-4 h-4 text-red-500" /> Complete KYC Credentials
                        </h4>
                        <p className="text-xs text-slate-400 leading-normal">
                          Provide secure document verification details below. Approval will instantly remove withdraw limit locks.
                        </p>

                        {user.kycStatus === "Not Submitted" ? (
                          <button
                            onClick={handleKycSubmit}
                            disabled={kycLoading}
                            className="w-full bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 text-white text-xs font-black uppercase tracking-wider py-3 px-4 rounded-2xl shadow-xl transition flex justify-center items-center gap-1 active:scale-95"
                          >
                            <span>{kycLoading ? "Submitting..." : "Apply Instantly for KYC Verification"}</span>
                          </button>
                        ) : (
                          <div className="p-3 bg-[#05070D] rounded-2xl border border-slate-800 text-center">
                            <span className="text-xs text-red-400 font-black block animate-pulse uppercase tracking-wider">Verification Underway</span>
                            <p className="text-[10px] text-slate-500 mt-0.5 font-semibold">Please allow up to 24 hours for manual review clearance.</p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Recent Transaction History (opened from History shortcut) */}
                    <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 space-y-3 shadow-xl">
                      <h4 className="text-xs font-black uppercase tracking-wider text-red-500 flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-red-500" /> Transaction History
                      </h4>
                      <div className="space-y-2.5 max-h-[260px] overflow-y-auto custom-scrollbar">
                        {!Array.isArray(transactions) || transactions.length === 0 ? (
                          <p className="text-xs text-slate-500 font-bold text-center py-4">No transactions yet.</p>
                        ) : (
                          transactions.filter(Boolean).map((tx, idx) => {
                            const txType =
                              tx?.type === "usdt_sell"
                                ? "USDT Sell"
                                : tx?.type === "usdt_buy"
                                ? "USDT Buy"
                                : safeString(tx?.type, "transaction").replace(/_/g, " ");
                            const isCredit =
                              tx?.type === "deposit" ||
                              tx?.type === "usdt_sell" ||
                              tx?.type === "commission" ||
                              tx?.type === "referral";
                            return (
                              <div
                                key={tx?.id || `profile-tx-${idx}`}
                                className="flex items-center justify-between gap-2 bg-[#05070D] border border-slate-800/70 rounded-2xl px-3.5 py-2.5"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-black text-slate-100 capitalize truncate">{txType}</div>
                                  <div className="text-[10px] font-bold text-slate-500 uppercase tracking-tight">
                                    {formatSafeDate(tx?.createdAt)} · {formatSafeTime(tx?.createdAt)}
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className={`text-xs font-mono font-black tabular-nums ${isCredit ? "text-green-400" : "text-red-400"}`}>
                                    {isCredit ? "+" : "-"}₹{safeNumber(tx?.amount, 0).toLocaleString("en-IN")}
                                  </div>
                                  <div className="text-[9px] font-black text-slate-400 uppercase tracking-wider">
                                    {safeString(tx?.status, "pending")}
                                  </div>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Change Password Form */}
                    <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 space-y-4 shadow-xl">
                      <h4 className="text-xs font-black uppercase tracking-wider text-red-500 flex items-center gap-1.5">
                        <Key className="w-4 h-4 text-red-500" /> Security Settings
                      </h4>

                      {passError && <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-bold rounded-xl">{passError}</div>}
                      {passSuccess && <div className="p-3 bg-green-500/10 border border-green-500/20 text-green-300 text-xs font-bold rounded-xl">{passSuccess}</div>}

                      <form onSubmit={handlePasswordChange} className="space-y-3 text-xs">
                        <div>
                          <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Current Password</label>
                          <input
                            type="password"
                            required
                            value={oldPassword}
                            onChange={(e) => setOldPassword(e.target.value)}
                            placeholder="Current account password"
                            className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-4 py-2.5 text-slate-200 placeholder:text-slate-600 outline-none transition font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">New Password</label>
                          <input
                            type="password"
                            required
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Create new secure password"
                            className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-4 py-2.5 text-slate-200 placeholder:text-slate-600 outline-none transition font-semibold"
                          />
                        </div>
                        <button
                          type="submit"
                          className="w-full bg-[#05070D] hover:bg-slate-900 border border-slate-800 text-slate-200 text-xs font-black uppercase tracking-wider py-3 px-4 rounded-2xl transition active:scale-95"
                        >
                          Update Password Credentials
                        </button>
                      </form>
                    </div>

                    {/* Sign out block */}
                    <button
                      onClick={handleLogout}
                      className="w-full bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 text-xs font-black uppercase tracking-wider py-3.5 rounded-2xl flex items-center justify-center gap-2 transition active:scale-95"
                    >
                      <LogOut className="w-4 h-4 text-red-500" />
                      <span>Log Out PANDA PANEL Session</span>
                    </button>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* Global Notifications Dialog Modal Sheet Overlay */}
        <AnimatePresence>
          {showNotifications && (
            <motion.div
              key="notifications-sheet"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex justify-center items-end"
              onClick={() => setShowNotifications(false)}
            >
              <motion.div
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ type: "spring", damping: 25, stiffness: 220 }}
                className="w-full max-w-md bg-[#0D1425] rounded-t-[32px] border-t border-slate-800 p-6 max-h-[80vh] overflow-y-auto space-y-4 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex justify-between items-center pb-3 border-b border-slate-800/60">
                  <h3 className="text-sm font-black uppercase text-red-500 tracking-wider flex items-center gap-1.5">
                    <Bell className="w-4 h-4 text-red-500" /> Notifications Feed
                  </h3>
                  <button 
                    onClick={() => setShowNotifications(false)}
                    className="p-1.5 bg-[#05070D] hover:bg-slate-900 border border-slate-800 rounded-xl text-slate-400 hover:text-white transition"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-3 text-xs">
                  {!Array.isArray(notifications) || notifications.length === 0 ? (
                    <p className="text-center text-slate-500 font-bold py-6">Your inbox is empty.</p>
                  ) : (
                    notifications.filter(Boolean).map((notif, idx) => (
                      <div 
                        key={notif?.id || `notif-${idx}`}
                        className={`p-3.5 rounded-2xl border ${
                          notif?.read ? "bg-[#05070D]/60 border-slate-800/60" : "bg-[#05070D] border-red-500/30 text-slate-100"
                        }`}
                      >
                        <div className="flex justify-between items-start gap-2">
                          <span className="font-black text-slate-100">{safeString(notif?.title, "Notification")}</span>
                          <span className="text-[9px] text-slate-500 font-mono shrink-0">{formatSafeDate(notif?.createdAt)}</span>
                        </div>
                        <p className="text-slate-400 mt-1 leading-relaxed text-[11px]">{safeString(notif?.message)}</p>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Global Bottom Navigation Sticky Dock Bar */}
        {token && user && (
          <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md bg-slate-950/95 backdrop-blur-md border-t border-slate-900 px-4 py-2 flex justify-around items-center z-30">
            <button
              onClick={() => setCurrentTab("dashboard")}
              className={`flex flex-col items-center gap-1 transition ${
                currentTab === "dashboard" ? "text-red-400" : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <Smartphone className="w-5 h-5" />
              <span className="text-[10px] font-bold">Home</span>
            </button>

            <button
              onClick={() => setCurrentTab("banks")}
              className={`flex flex-col items-center gap-1 transition ${
                currentTab === "banks" ? "text-red-400" : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <Landmark className="w-5 h-5" />
              <span className="text-[10px] font-bold">Payees</span>
            </button>

            <button
              onClick={() => setCurrentTab("referrals")}
              className={`flex flex-col items-center gap-1 transition ${
                currentTab === "referrals" ? "text-red-400" : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <Users className="w-5 h-5" />
              <span className="text-[10px] font-bold">Referrals</span>
            </button>

            <button
              onClick={() => setCurrentTab("support")}
              className={`flex flex-col items-center gap-1 transition ${
                currentTab === "support" ? "text-red-400" : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <MessageSquare className="w-5 h-5" />
              <span className="text-[10px] font-bold">
                {user.role === "admin" ? "Control" : "Support"}
              </span>
            </button>

            <button
              onClick={() => setCurrentTab("profile")}
              className={`flex flex-col items-center gap-1 transition ${
                currentTab === "profile" ? "text-red-400" : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <UserIcon className="w-5 h-5" />
              <span className="text-[10px] font-bold">Profile</span>
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}
