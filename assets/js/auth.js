// ============================================================
// ARCHIVE — auth (Firebase Google Sign-In + Single-User Lock)
// Every page (except login.html) calls ArchiveAuth.requireAuth()
// before rendering. Captures Google OAuth Drive token into
// sessionStorage for Step 2 (Archive_Data/ sync).
// ============================================================

window.ArchiveAuth = (function () {
  const DRIVE_TOKEN_KEY = "archive_drive_token";
  const DRIVE_TOKEN_EXP_KEY = "archive_drive_token_exp";
  const AUTH_ERROR_KEY = "archive_auth_error";
  const DEFAULT_TOKEN_TTL_MS = 55 * 60 * 1000; // 55 min buffer under Google's 60 min expiry

  let fbPromise = null;
  let redirectChecked = false;

  function loadFirebase() {
    if (!fbPromise) {
      fbPromise = import("/assets/js/firebase-client.js").catch((err) => {
        console.warn("[Archive] Could not load Firebase client module:", err);
        return { isConfigured: false, initError: err, allowedOwnerEmail: "" };
      });
    }
    return fbPromise;
  }

  function isMobileBrowser() {
    const ua = navigator.userAgent || "";
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  }

  function getConfiguredOwnerEmail(fb) {
    const fromCfg = window.ARCHIVE_CONFIG?.ALLOWED_OWNER_EMAIL;
    const raw = (fb && fb.allowedOwnerEmail) || (typeof fromCfg === "string" ? fromCfg : "");
    const trimmed = raw.trim();
    if (!trimmed || /^(YOUR_|REPLACE_|<)/i.test(trimmed)) return "";
    return trimmed;
  }

  function isAuthorizedEmail(email, fb) {
    const owner = getConfiguredOwnerEmail(fb);
    if (!owner) return true; // lock activates once ALLOWED_OWNER_EMAIL is configured
    return typeof email === "string" && email.trim().toLowerCase() === owner.toLowerCase();
  }

  function saveDriveToken(fb, result) {
    try {
      const credential = fb.GoogleAuthProvider.credentialFromResult(result);
      const accessToken = credential?.accessToken;
      if (!accessToken) return null;

      const rawExpiresIn = Number(result?._tokenResponse?.expiresIn);
      const ttlMs = Number.isFinite(rawExpiresIn) && rawExpiresIn > 120
        ? (rawExpiresIn - 120) * 1000
        : DEFAULT_TOKEN_TTL_MS;
      const exp = Date.now() + ttlMs;

      sessionStorage.setItem(DRIVE_TOKEN_KEY, accessToken);
      sessionStorage.setItem(DRIVE_TOKEN_EXP_KEY, String(exp));
      return accessToken;
    } catch (err) {
      console.warn("[Archive] Unable to persist Drive OAuth token:", err);
      return null;
    }
  }

  function clearDriveToken() {
    try {
      sessionStorage.removeItem(DRIVE_TOKEN_KEY);
      sessionStorage.removeItem(DRIVE_TOKEN_EXP_KEY);
    } catch {
      // ignore storage access issues
    }
  }

  function getDriveToken() {
    try {
      const token = sessionStorage.getItem(DRIVE_TOKEN_KEY);
      const exp = Number(sessionStorage.getItem(DRIVE_TOKEN_EXP_KEY) || "0");
      if (!token || (exp && Date.now() >= exp)) return null;
      return token;
    } catch {
      return null;
    }
  }

  function stashAuthError(message) {
    try {
      sessionStorage.setItem(AUTH_ERROR_KEY, message);
    } catch {
      // ignore
    }
  }

  function consumeAuthError() {
    try {
      const msg = sessionStorage.getItem(AUTH_ERROR_KEY);
      if (msg) sessionStorage.removeItem(AUTH_ERROR_KEY);
      return msg || null;
    } catch {
      return null;
    }
  }

  function normalizeUser(user) {
    if (!user) return null;
    return {
      id: user.uid,
      uid: user.uid,
      email: user.email || "",
      displayName: user.displayName || "",
      photoURL: user.photoURL || "",
    };
  }

  function describeError(error) {
    if (!error) return "Unknown error";
    const parts = [];
    if (error.code) parts.push(error.code);
    if (error.message && error.message !== error.code) parts.push(error.message);
    return parts.length ? parts.join(" — ") : String(error);
  }

  async function processRedirectResultOnce(fb) {
    if (redirectChecked || !fb.isConfigured || !fb.auth) return null;
    redirectChecked = true;
    try {
      const result = await fb.getRedirectResult(fb.auth);
      if (!result || !result.user) return null;
      if (!isAuthorizedEmail(result.user.email, fb)) {
        clearDriveToken();
        await fb.signOut(fb.auth);
        stashAuthError("Unauthorized account. This archive is locked to its owner.");
        return { error: "Unauthorized account. This archive is locked to its owner." };
      }
      saveDriveToken(fb, result);
      return { user: result.user };
    } catch (err) {
      stashAuthError(describeError(err));
      return { error: describeError(err) };
    }
  }

  function waitForInitialAuthUser(fb) {
    return new Promise((resolve) => {
      if (fb.auth.currentUser) {
        resolve(fb.auth.currentUser);
        return;
      }
      let settled = false;
      const unsubscribe = fb.onAuthStateChanged(
        fb.auth,
        (user) => {
          if (settled) return;
          settled = true;
          unsubscribe();
          resolve(user || null);
        },
        () => {
          if (settled) return;
          settled = true;
          unsubscribe();
          resolve(null);
        }
      );
    });
  }

  async function getSession() {
    const fb = await loadFirebase();
    if (!fb.isConfigured || !fb.auth) return null;

    await processRedirectResultOnce(fb);
    const user = await waitForInitialAuthUser(fb);
    if (!user) return null;

    if (!isAuthorizedEmail(user.email, fb)) {
      clearDriveToken();
      await fb.signOut(fb.auth);
      stashAuthError("Unauthorized account. This archive is locked to its owner.");
      return null;
    }

    const normalized = normalizeUser(user);
    return {
      user: normalized,
      driveToken: getDriveToken(),
    };
  }

  async function getCurrentUser() {
    const session = await getSession();
    return session ? session.user : null;
  }

  async function requireAuth() {
    const fb = await loadFirebase();
    if (!fb.isConfigured || !fb.auth) {
      revealApp();
      return {
        mock: true,
        id: "local-owner",
        uid: "local-owner",
        email: "demo@archive.local",
        displayName: "Local Archivist",
        photoURL: "",
      };
    }

    const session = await getSession();
    if (!session) {
      // stay behind the gate — we're navigating away, nothing should flash
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
      return null;
    }

    revealApp();
    return session.user;
  }

  function revealApp() {
    const gate = document.getElementById("auth-gate");
    if (gate) gate.remove();
  }

  async function signInWithGoogle() {
    const fb = await loadFirebase();
    if (!fb.isConfigured || !fb.auth) {
      return {
        ok: false,
        error: "Firebase not configured yet. Paste FIREBASE_CONFIG into assets/js/config.js.",
      };
    }

    try {
      const result = await fb.signInWithPopup(fb.auth, fb.googleProvider);
      const user = result?.user;
      if (!user) return { ok: false, error: "Sign-in returned no user." };

      if (!isAuthorizedEmail(user.email, fb)) {
        clearDriveToken();
        await fb.signOut(fb.auth);
        return {
          ok: false,
          error: "Unauthorized account. This archive is locked to its owner.",
        };
      }

      saveDriveToken(fb, result);
      return { ok: true, user: normalizeUser(user), driveToken: getDriveToken() };
    } catch (err) {
      const code = err?.code || "";
      const shouldFallbackToRedirect =
        code === "auth/popup-blocked" ||
        code === "auth/operation-not-supported-in-this-environment" ||
        (isMobileBrowser() && code !== "auth/popup-closed-by-user");

      if (shouldFallbackToRedirect) {
        try {
          await fb.signInWithRedirect(fb.auth, fb.googleProvider);
          return { ok: true, redirecting: true };
        } catch (redirectErr) {
          return { ok: false, error: describeError(redirectErr) };
        }
      }

      return { ok: false, error: describeError(err) };
    }
  }

  async function signOut() {
    const fb = await loadFirebase();
    clearDriveToken();
    try {
      if (fb.isConfigured && fb.auth) await fb.signOut(fb.auth);
    } catch (err) {
      console.warn("[Archive] Sign-out error:", err);
    }
    window.location.href = "/login";
  }

  return {
    requireAuth,
    signInWithGoogle,
    signIn: signInWithGoogle,
    signOut,
    getSession,
    getCurrentUser,
    getDriveToken,
    clearDriveToken,
    consumeAuthError,
    revealApp,
  };
})();
