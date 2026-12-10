// src/lib/firebase.ts
import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import {
  getDatabase,
  Database,
  ref,
  push,
  set,
  get,
  query,
  limitToLast,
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
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

let rtdbInstance: Database | null = null;
try {
  rtdbInstance = getDatabase(app, databaseURL);
} catch (err) {
  console.warn("[RTDB] Failed to initialize Firebase Realtime Database:", err);
}

export const rtdb = rtdbInstance;
export { ref, push, set, get, query, limitToLast };

export const loginWithGoogle = () => signInWithPopup(auth, googleProvider);
export const logout = () => signOut(auth);
