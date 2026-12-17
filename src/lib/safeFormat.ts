import type { User } from "../types";

/**
 * Safely parses any timestamp representation into a valid Date, or returns null.
 * Handles: null/undefined, empty strings, Date instances, ISO strings,
 * epoch numbers in seconds or milliseconds, SQLite Drizzle over-multiplied ms (> year 3000),
 * and Firestore/RTDB timestamp objects ({ seconds, nanoseconds } / { _seconds } / { toDate }).
 */
export function parseSafeDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  let date: Date | null = null;

  if (value instanceof Date) {
    date = new Date(value.getTime());
  } else if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    // Heuristic: < 1e11 is epoch seconds (~year 5138 in seconds is 1e11)
    const ms = value < 1e11 ? value * 1000 : value;
    date = new Date(ms);
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      if (!Number.isFinite(num) || num <= 0) return null;
      const ms = num < 1e11 ? num * 1000 : num;
      date = new Date(ms);
    } else {
      date = new Date(trimmed);
    }
  } else if (typeof value === "object") {
    const obj = value as Record<string, any>;
    if (typeof obj.toDate === "function") {
      try {
        const converted = obj.toDate();
        if (converted instanceof Date) {
          date = converted;
        }
      } catch {
        return null;
      }
    } else if (typeof obj.seconds === "number") {
      date = new Date(obj.seconds * 1000);
    } else if (typeof obj._seconds === "number") {
      date = new Date(obj._seconds * 1000);
    }
  }

  if (!date || Number.isNaN(date.getTime())) {
    return null;
  }

  // Handle SQLite timestamp-mode double-multiplication bug (year > 3000)
  if (date.getFullYear() > 3000) {
    const corrected = new Date(Math.floor(date.getTime() / 1000));
    if (Number.isNaN(corrected.getTime())) {
      return null;
    }
    return corrected;
  }

  return date;
}

export function getSafeTimestamp(value: unknown): number {
  const d = parseSafeDate(value);
  return d ? d.getTime() : 0;
}

export function formatSafeDate(value: unknown, fallback = "N/A"): string {
  const d = parseSafeDate(value);
  if (!d) return fallback;
  try {
    return d.toLocaleDateString();
  } catch {
    return fallback;
  }
}

export function formatSafeTime(
  value: unknown,
  options: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" },
  fallback = "--:--"
): string {
  const d = parseSafeDate(value);
  if (!d) return fallback;
  try {
    return d.toLocaleTimeString([], options);
  } catch {
    return fallback;
  }
}

export function formatSafeDateTime(value: unknown, fallback = "N/A"): string {
  const d = parseSafeDate(value);
  if (!d) return fallback;
  try {
    return d.toLocaleString();
  } catch {
    return fallback;
  }
}

export function safeNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === "") return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export const DEFAULT_MIN_DEPOSIT = 3000;

export function resolveMinDeposit(settingsOrValue: any, fallback = DEFAULT_MIN_DEPOSIT): number {
  const raw =
    settingsOrValue && typeof settingsOrValue === "object"
      ? settingsOrValue.minDeposit ?? settingsOrValue.depositLimit ?? settingsOrValue.min_deposit
      : settingsOrValue;
  if (raw === null || raw === undefined || raw === "") return fallback;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

export function safeString(value: unknown, fallback = ""): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

export function safeInitials(value: unknown, fallback = "PP"): string {
  const str = safeString(value).trim();
  if (!str) return fallback;
  return str.substring(0, 2).toUpperCase();
}

export function safeIdPreview(value: unknown, length = 8, fallback = "N/A"): string {
  const str = safeString(value).trim();
  if (!str) return fallback;
  return str.substring(0, length).toUpperCase();
}

/**
 * Resolves whether a user is online from optional RTDB presence payload and/or user record.
 * Never throws when presence, lastActive, or isOnline is null/undefined.
 */
export function resolvePresenceOnline(
  user: any,
  rtdbPresence?: any,
  thresholdMs = 90_000
): boolean {
  if (rtdbPresence && typeof rtdbPresence === "object") {
    if (rtdbPresence.isOnline === true || rtdbPresence.online === true || rtdbPresence.status === "online") {
      const ts = getSafeTimestamp(rtdbPresence.lastActive ?? rtdbPresence.lastChanged ?? rtdbPresence.updatedAt);
      if (ts === 0 || Date.now() - ts < thresholdMs) {
        return true;
      }
    }
    if (rtdbPresence.isOnline === false || rtdbPresence.online === false || rtdbPresence.status === "offline") {
      return false;
    }
  }

  if (!user || typeof user !== "object") return false;
  if (!user.isOnline) return false;
  const lastActiveMs = getSafeTimestamp(user.lastActive);
  if (lastActiveMs === 0) return Boolean(user.isOnline);
  return Date.now() - lastActiveMs < thresholdMs;
}

export function resolveLastActive(user: any, rtdbPresence?: any): Date | null {
  const rtdbDate = parseSafeDate(
    rtdbPresence?.lastActive ?? rtdbPresence?.lastChanged ?? rtdbPresence?.updatedAt
  );
  const userDate = parseSafeDate(user?.lastActive);
  if (rtdbDate && userDate) {
    return rtdbDate.getTime() >= userDate.getTime() ? rtdbDate : userDate;
  }
  return rtdbDate || userDate;
}

export function normalizeClientUser(raw: any): User | null {
  if (!raw || typeof raw !== "object" || !raw.id) {
    return null;
  }

  let history: any[] = [];
  if (Array.isArray(raw.loginHistory)) {
    history = raw.loginHistory.filter(Boolean);
  } else if (typeof raw.loginHistory === "string") {
    try {
      const parsed = JSON.parse(raw.loginHistory);
      if (Array.isArray(parsed)) history = parsed.filter(Boolean);
    } catch {
      history = [];
    }
  }

  const kycRaw = safeString(raw.kycStatus, "Not Submitted");
  const kycStatus: User["kycStatus"] =
    kycRaw === "Approved" || kycRaw === "Pending" || kycRaw === "Not Submitted"
      ? kycRaw
      : "Not Submitted";

  return {
    ...raw,
    id: safeString(raw.id),
    username: safeString(raw.username, "User"),
    mobile: safeString(raw.mobile, ""),
    email: safeString(raw.email, ""),
    referralCode: safeString(raw.referralCode, ""),
    referredBy: safeString(raw.referredBy, ""),
    walletBalance: safeNumber(raw.walletBalance, 0),
    totalEarnings: safeNumber(raw.totalEarnings, 0),
    referralIncome: safeNumber(raw.referralIncome, 0),
    kycStatus,
    role: raw.role === "admin" ? "admin" : "user",
    createdAt: safeString(raw.createdAt, new Date().toISOString()),
    lastActive: raw.lastActive ?? undefined,
    lastLogin: raw.lastLogin ?? undefined,
    ip: safeString(raw.ip, ""),
    device: safeString(raw.device, ""),
    loginHistory: history,
    isOnline: Boolean(raw.isOnline),
  };
}
