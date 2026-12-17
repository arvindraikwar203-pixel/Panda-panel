// src/lib/firebase.ts
import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth";
import {
  getDatabase,
  Database,
  ref,
  push,
  set,
  update,
  remove,
  get,
  onValue,
  query,
  limitToLast,
  orderByChild,
  equalTo,
  onDisconnect,
  serverTimestamp,
  goOffline,
  goOnline,
} from "firebase/database";

import firebaseConfig from "../../firebase-applet-config.json";

const DEFAULT_RTDB_URL =
  "https://ai-studio-applet-webapp-e803a-default-rtdb.asia-southeast1.firebasedatabase.app";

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

const rawDatabaseURL =
  (import.meta as any).env?.VITE_FIREBASE_DATABASE_URL ||
  (firebaseConfig as Record<string, any>).databaseURL ||
  DEFAULT_RTDB_URL;

const databaseURL = resolveDatabaseURL(rawDatabaseURL);

const configWithRtdb = {
  ...firebaseConfig,
  databaseURL,
};

export const app = getApps().length === 0 ? initializeApp(configWithRtdb) : getApp();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

let rtdbInstance: Database | null = null;
try {
  rtdbInstance = getDatabase(app, databaseURL);
  if (typeof window !== "undefined") {
    // Keep the browser SDK offline until the backend /api/health probe confirms RTDB is active
    // so a deactivated instance does not emit repeated WebSocket errors or console warnings.
    goOffline(rtdbInstance);
  }
} catch (err) {
  console.warn("[RTDB] Failed to initialize Firebase Realtime Database:", err);
}

export function snapshotValToArray<T = Record<string, any>>(snapshot: any): Array<T & { id: string }> {
  if (!snapshot || typeof snapshot.exists !== "function" || !snapshot.exists()) {
    return [];
  }
  const val = snapshot.val();
  if (!val || typeof val !== "object") {
    return [];
  }
  return Object.entries(val)
    .filter(([, entry]) => entry && typeof entry === "object")
    .map(([key, entry]) => ({
      ...(entry as T),
      id: (entry as any).id || key,
    }));
}

let rtdbClientCooldownUntil = 0;
let rtdbClientVerifiedAvailable = false;
let rtdbSyncInFlight: Promise<boolean> | null = null;
let rtdbRetryTimer: ReturnType<typeof setTimeout> | null = null;
const rtdbAvailabilityListeners = new Set<(available: boolean) => void>();

function notifyRtdbAvailability(available: boolean): void {
  for (const listener of rtdbAvailabilityListeners) {
    try {
      listener(available);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function isRtdbClientReady(): boolean {
  return Boolean(rtdbInstance) && rtdbClientVerifiedAvailable && Date.now() >= rtdbClientCooldownUntil;
}

export function markRtdbClientUnavailable(cooldownMs = 120_000): void {
  const wasAvailable = rtdbClientVerifiedAvailable;
  rtdbClientVerifiedAvailable = false;
  rtdbClientCooldownUntil = Date.now() + cooldownMs;
  if (rtdbInstance) {
    try {
      goOffline(rtdbInstance);
    } catch {
      // Ignore goOffline errors
    }
  }
  if (wasAvailable) {
    notifyRtdbAvailability(false);
  }
}

export function markRtdbClientAvailable(): void {
  const wasAvailable = rtdbClientVerifiedAvailable;
  rtdbClientVerifiedAvailable = true;
  rtdbClientCooldownUntil = 0;
  if (rtdbInstance && (typeof document === "undefined" || document.visibilityState === "visible")) {
    try {
      goOnline(rtdbInstance);
    } catch {
      // Ignore goOnline errors
    }
  }
  if (!wasAvailable) {
    notifyRtdbAvailability(true);
  }
}

export async function syncRtdbClientAvailability(force = false): Promise<boolean> {
  if (!rtdbInstance || typeof window === "undefined" || typeof fetch !== "function") {
    return false;
  }
  if (!force && Date.now() < rtdbClientCooldownUntil) {
    return rtdbClientVerifiedAvailable;
  }
  if (rtdbSyncInFlight) {
    return rtdbSyncInFlight;
  }

  rtdbSyncInFlight = (async () => {
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      if (!response.ok) {
        markRtdbClientUnavailable(60_000);
        return false;
      }
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        markRtdbClientUnavailable(60_000);
        return false;
      }
      const data = await response.json();
      const status = data?.rtdbStatus;
      if (status && status.available === true) {
        markRtdbClientAvailable();
        return true;
      }
      const reason = String(status?.reason || "").toLowerCase();
      if (reason.includes("checking")) {
        // Server's initial startup probe is still running; re-check briefly once
        rtdbClientCooldownUntil = Date.now() + 1500;
        if (!rtdbRetryTimer) {
          rtdbRetryTimer = setTimeout(() => {
            rtdbRetryTimer = null;
            syncRtdbClientAvailability(true).catch(() => {});
          }, 1600);
        }
        return false;
      }
      markRtdbClientUnavailable(reason.includes("deactivated") ? 120_000 : 60_000);
      return false;
    } catch {
      markRtdbClientUnavailable(60_000);
      return false;
    } finally {
      rtdbSyncInFlight = null;
    }
  })();

  return rtdbSyncInFlight;
}

export function onRtdbClientAvailabilityChange(listener: (available: boolean) => void): () => void {
  rtdbAvailabilityListeners.add(listener);
  listener(isRtdbClientReady());
  if (rtdbInstance && typeof window !== "undefined" && !rtdbClientVerifiedAvailable && Date.now() >= rtdbClientCooldownUntil) {
    syncRtdbClientAvailability(false).catch(() => {});
  }
  return () => {
    rtdbAvailabilityListeners.delete(listener);
  };
}

// Keep active RTDB connections low when browser tab is backgrounded, and never reconnect while offline/deactivated
if (typeof window !== "undefined" && typeof document !== "undefined" && rtdbInstance) {
  const activeDb = rtdbInstance;
  syncRtdbClientAvailability(false).catch(() => {});
  document.addEventListener("visibilitychange", () => {
    try {
      if (document.visibilityState === "hidden") {
        goOffline(activeDb);
      } else if (document.visibilityState === "visible") {
        if (isRtdbClientReady()) {
          goOnline(activeDb);
        } else if (Date.now() >= rtdbClientCooldownUntil) {
          syncRtdbClientAvailability(false).catch(() => {});
        }
      }
    } catch {
      // Ignore RTDB visibility connection toggle errors
    }
  });
}

export async function withRtdbClientTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs = 2000
): Promise<T> {
  if (!isRtdbClientReady()) {
    throw new Error("RTDB temporarily unavailable");
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const opPromise = operation();
    opPromise.catch(() => {});
    const result = await Promise.race([
      opPromise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("RTDB request timed out")), timeoutMs);
      }),
    ]);
    markRtdbClientAvailable();
    return result;
  } catch (err) {
    markRtdbClientUnavailable();
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const db = rtdbInstance;
export const rtdb = rtdbInstance;
export {
  ref,
  push,
  set,
  update,
  remove,
  get,
  onValue,
  query,
  limitToLast,
  orderByChild,
  equalTo,
  onDisconnect,
  serverTimestamp,
  goOffline,
  goOnline,
};

export const loginWithGoogle = () => signInWithPopup(auth, googleProvider);
export const logout = () => signOut(auth);
