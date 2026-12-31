// ============================================================
// ARCHIVE — Firebase Modular SDK client (v13.5.1 via gstatic CDN)
// No bundler required. Reads FIREBASE_CONFIG & ALLOWED_OWNER_EMAIL
// from window.ARCHIVE_CONFIG (assets/js/config.js).
// ============================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

function isPlaceholder(val) {
  if (typeof val !== "string") return true;
  const trimmed = val.trim();
  if (!trimmed) return true;
  return /^(YOUR_|REPLACE_|<)/i.test(trimmed);
}

export function isFirebaseConfigured(firebaseConfig) {
  if (!firebaseConfig || typeof firebaseConfig !== "object") return false;
  return (
    !isPlaceholder(firebaseConfig.apiKey) &&
    !isPlaceholder(firebaseConfig.authDomain) &&
    !isPlaceholder(firebaseConfig.projectId) &&
    !isPlaceholder(firebaseConfig.appId)
  );
}

const cfg = window.ARCHIVE_CONFIG || {};
const firebaseConfig = cfg.FIREBASE_CONFIG || null;
const allowedOwnerEmail = typeof cfg.ALLOWED_OWNER_EMAIL === "string" && !isPlaceholder(cfg.ALLOWED_OWNER_EMAIL)
  ? cfg.ALLOWED_OWNER_EMAIL.trim()
  : "";

let app = null;
let auth = null;
let googleProvider = null;
let isConfigured = false;
let initError = null;

if (isFirebaseConfigured(firebaseConfig)) {
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    setPersistence(auth, browserLocalPersistence).catch((err) => {
      console.warn("[Archive] Failed to set Firebase auth persistence:", err);
    });

    googleProvider = new GoogleAuthProvider();
    googleProvider.addScope(cfg.GOOGLE_DRIVE_SCOPE || DRIVE_FILE_SCOPE);
    googleProvider.setCustomParameters({ prompt: "select_account" });
    isConfigured = true;
  } catch (err) {
    initError = err;
    console.error("[Archive] Firebase initialization failed — check FIREBASE_CONFIG in assets/js/config.js.", err);
  }
} else {
  console.warn("[Archive] Firebase not configured yet — running in local mode. Fill FIREBASE_CONFIG and ALLOWED_OWNER_EMAIL in assets/js/config.js.");
}

export {
  app,
  auth,
  googleProvider,
  isConfigured,
  initError,
  allowedOwnerEmail,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
};

window.archiveFirebase = {
  app,
  auth,
  googleProvider,
  isConfigured,
  initError,
  allowedOwnerEmail,
};
