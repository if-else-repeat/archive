// ============================================================
// /api/simkl-auth
// Simkl OAuth2 + PKCE Flow (no static client_secret required)
//
// Endpoints:
//   GET /api/simkl-auth?action=login
//   GET /api/simkl-auth?action=callback&code=...&state=...
// ============================================================

import crypto from "crypto";

const SIMKL_AUTHORIZE_URL = "https://simkl.com/oauth2/authorize";
const SIMKL_TOKEN_URL = "https://api.simkl.com/oauth2/token";
const SIMKL_SETTINGS_URL = "https://api.simkl.com/users/settings";
const DEFAULT_REDIRECT_URI = "https://archive.oldmill.in/api/simkl-auth?action=callback";
const SIMKL_USER_AGENT = "ArchivePersonalTracker/1.0 (+https://archive.oldmill.in)";

const COOKIE_STATE = "simkl_oauth_state";
const COOKIE_VERIFIER = "simkl_code_verifier";

function parseCookies(header = "") {
  const out = {};
  for (const part of String(header).split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function getRedirectUri() {
  return (process.env.SIMKL_REDIRECT_URI || DEFAULT_REDIRECT_URI).trim();
}

function isSecureRequest(req) {
  const proto = String(req.headers?.["x-forwarded-proto"] || "").toLowerCase();
  const host = String(req.headers?.host || "");
  return proto === "https" || (!host.includes("localhost") && !host.startsWith("127."));
}

function makeCookie(name, value, { maxAge = 600, secure = true } = {}) {
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

function clearCookies(res, secure) {
  res.setHeader("Set-Cookie", [
    makeCookie(COOKIE_STATE, "", { maxAge: 0, secure }),
    makeCookie(COOKIE_VERIFIER, "", { maxAge: 0, secure }),
  ]);
}

function getQueryParam(req, key) {
  const val = req.query?.[key];
  if (Array.isArray(val)) return String(val[0] || "").trim();
  return String(val || "").trim();
}

function extractErrorReason(status, rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return `HTTP ${status}`;

  try {
    const parsed = JSON.parse(trimmed);
    const msg = parsed?.error_description || parsed?.message || parsed?.error;
    if (msg) return `HTTP ${status} (${String(msg).slice(0, 180)})`;
  } catch {
    // Response is not JSON (e.g., Cloudflare HTML/text block)
  }

  const stripped = trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!stripped) return `HTTP ${status}`;
  return `HTTP ${status} (${stripped.slice(0, 180)})`;
}

function sendMissingKey(req, res) {
  const accept = String(req.headers?.accept || "");
  const msg = "Configure SIMKL_CLIENT_ID in Vercel/.env to enable Simkl OAuth connect.";
  if (accept.includes("text/html")) {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(
      `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>Simkl Setup</title></head>` +
      `<body style="background:#131313;color:#e5e2e1;font-family:monospace;padding:32px;">` +
      `<div style="max-width:480px;margin:0 auto;border:3px solid #FFFF00;padding:24px;background:#1c1b1b;">` +
      `<h2 style="color:#FFFF00;margin-top:0;">SIMKL NOT CONFIGURED</h2>` +
      `<p>${msg}</p>` +
      `<p style="color:#c2caad;">Redirect URI to register in Simkl app settings:<br/><code>${DEFAULT_REDIRECT_URI}</code></p>` +
      `<a href="/profile.html" style="display:inline-block;margin-top:12px;background:#FFFF00;color:#000;padding:8px 14px;text-decoration:none;font-weight:bold;">BACK TO PROFILE</a>` +
      `</div></body></html>`
    );
  }
  return res.status(200).json({ ok: false, warning: msg, redirect_uri: DEFAULT_REDIRECT_URI });
}

function redirectWithHash(res, hashParams) {
  const hash = new URLSearchParams();
  for (const [k, v] of Object.entries(hashParams)) {
    if (v !== undefined && v !== null && String(v) !== "") {
      hash.set(k, String(v));
    }
  }
  res.setHeader("Location", `/profile.html#${hash.toString()}`);
  return res.status(302).end();
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "GET only" });
  }

  const clientId = (process.env.SIMKL_CLIENT_ID || "").trim();
  const clientSecret = (process.env.SIMKL_CLIENT_SECRET || "").trim();
  const action = (getQueryParam(req, "action") || "login").toLowerCase();
  const secure = isSecureRequest(req);

  if (!clientId) {
    return sendMissingKey(req, res);
  }

  const redirectUri = getRedirectUri();

  if (action === "login") {
    const state = crypto.randomBytes(24).toString("base64url");
    // 48 random bytes -> 64 base64url chars (within PKCE 43-128 requirement)
    const codeVerifier = crypto.randomBytes(48).toString("base64url");
    const codeChallenge = crypto
      .createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");

    res.setHeader("Set-Cookie", [
      makeCookie(COOKIE_STATE, state, { maxAge: 600, secure }),
      makeCookie(COOKIE_VERIFIER, codeVerifier, { maxAge: 600, secure }),
    ]);

    const authUrl = new URL(SIMKL_AUTHORIZE_URL);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("scope", "media:read media:write");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("code_challenge", codeChallenge);

    res.setHeader("Location", authUrl.toString());
    return res.status(302).end();
  }

  if (action === "callback") {
    const errorParam = getQueryParam(req, "error");
    if (errorParam) {
      clearCookies(res, secure);
      return redirectWithHash(res, { simkl_error: errorParam });
    }

    const code = getQueryParam(req, "code");
    const state = getQueryParam(req, "state");
    const cookies = parseCookies(req.headers?.cookie || "");
    const expectedState = cookies[COOKIE_STATE] || "";
    const codeVerifier = (cookies[COOKIE_VERIFIER] || "").trim();

    clearCookies(res, secure);

    if (!code) {
      return redirectWithHash(res, { simkl_error: "Missing authorization code from Simkl." });
    }
    if (!expectedState || !state || state !== expectedState) {
      return redirectWithHash(res, { simkl_error: "Invalid OAuth state. Please try connecting again." });
    }
    if (!codeVerifier) {
      return redirectWithHash(res, {
        simkl_error: "Missing PKCE verifier cookie (simkl_code_verifier). Your browser may have dropped cookies during redirect. Please try connecting again.",
      });
    }

    const tokenBody = {
      grant_type: "authorization_code",
      client_id: clientId,
      redirect_uri: redirectUri,
      code,
      code_verifier: codeVerifier,
    };
    if (clientSecret) {
      tokenBody.client_secret = clientSecret;
    }

    try {
      const tokenRes = await fetch(SIMKL_TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": SIMKL_USER_AGENT,
          "simkl-api-key": clientId,
        },
        body: JSON.stringify(tokenBody),
      });

      const rawText = await tokenRes.text().catch(() => "");
      let tokenData = null;
      if (rawText) {
        try {
          tokenData = JSON.parse(rawText);
        } catch {
          tokenData = null;
        }
      }

      if (!tokenRes.ok || !tokenData?.access_token) {
        const reason = !tokenRes.ok
          ? extractErrorReason(tokenRes.status, rawText)
          : "Missing access_token in Simkl response";
        return redirectWithHash(res, { simkl_error: `Simkl token exchange failed: ${reason}` });
      }

      const accessToken = tokenData.access_token;
      const refreshToken = tokenData.refresh_token || "";
      let username = "Simkl User";

      try {
        const settingsRes = await fetch(SIMKL_SETTINGS_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "User-Agent": SIMKL_USER_AGENT,
            "simkl-api-key": clientId,
            Authorization: `Bearer ${accessToken}`,
          },
        });
        if (settingsRes.ok) {
          const settings = await settingsRes.json().catch(() => null);
          username = settings?.user?.name || settings?.account?.id || username;
        }
      } catch {
        // Non-fatal: continue with default username
      }

      return redirectWithHash(res, {
        simkl_token: accessToken,
        simkl_refresh: refreshToken,
        simkl_user: username,
      });
    } catch (err) {
      return redirectWithHash(res, { simkl_error: err?.message || "Simkl OAuth callback failed." });
    }
  }

  return res.status(400).json({ error: `Unknown action "${action}". Expected login or callback.` });
}
