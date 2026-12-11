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
  query,
  limitToLast,
  orderByChild,
  equalTo,
  onValue,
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
} catch (err) {
  console.warn("[RTDB] Failed to initialize Firebase Realtime Database:", err);
}

// Keep active RTDB connections low when browser tab is backgrounded
if (typeof document !== "undefined" && rtdbInstance) {
  const activeDb = rtdbInstance;
  document.addEventListener("visibilitychange", () => {
    try {
      if (document.visibilityState === "hidden") {
        goOffline(activeDb);
      } else if (document.visibilityState === "visible") {
        goOnline(activeDb);
      }
    } catch {
      // Ignore RTDB visibility connection toggle errors
    }
  });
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

export const db = rtdbInstance;
export const rtdb = rtdbInstance;
export {
  ref,
  push,
  set,
  update,
  remove,
  get,
  query,
  limitToLast,
  orderByChild,
  equalTo,
  onValue,
  onDisconnect,
  serverTimestamp,
  goOffline,
  goOnline,
};

export const loginWithGoogle = () => signInWithPopup(auth, googleProvider);
export const logout = () => signOut(auth);
