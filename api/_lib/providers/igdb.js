// ============================================================
// IGDB provider — Video Games
// Uses IGDB_CLIENT_ID & IGDB_CLIENT_SECRET via Twitch OAuth2.
// Caches access token in module memory until expiry.
// ============================================================

import {
  normalizeItem,
  safeJson,
  missingKeyWarning,
  uniqueStrings,
} from "../normalize.js";

const TWITCH_TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const IGDB_GAMES_URL = "https://api.igdb.com/v4/games";

let cachedToken = null;
let cachedTokenExpiry = 0;

function hasCredentials() {
  return Boolean(
    (process.env.IGDB_CLIENT_ID || "").trim() &&
    (process.env.IGDB_CLIENT_SECRET || "").trim()
  );
}

async function getAccessToken() {
  const now = Date.now();
  if (cachedToken && now < cachedTokenExpiry) return cachedToken;

  const clientId = (process.env.IGDB_CLIENT_ID || "").trim();
  const clientSecret = (process.env.IGDB_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) return null;

  const url = `${TWITCH_TOKEN_URL}?client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}&grant_type=client_credentials`;
  const res = await fetch(url, { method: "POST" });
  if (!res.ok) return null;
  const data = await safeJson(res);
  if (!data?.access_token) return null;

  const expiresInSec = Number(data.expires_in) || 3600;
  cachedToken = data.access_token;
  // Refresh 60s before actual expiry
  cachedTokenExpiry = now + Math.max(expiresInSec - 60, 60) * 1000;
  return cachedToken;
}

function upgradeImageUrl(rawUrl, size) {
  if (!rawUrl) return null;
  let url = String(rawUrl).trim();
  if (url.startsWith("//")) url = `https:${url}`;
  return url.replace(/\/t_[a-z0-9_]+\//i, `/${size}/`);
}

function formatUnixDate(unixSec) {
  const n = Number(unixSec);
  if (!Number.isFinite(n) || n <= 0) return { releaseDate: null, year: null };
  const d = new Date(n * 1000);
  if (Number.isNaN(d.getTime())) return { releaseDate: null, year: null };
  const iso = d.toISOString().slice(0, 10);
  return { releaseDate: iso, year: d.getUTCFullYear() };
}

function sanitizeApicalypseString(str) {
  return String(str || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function mapGame(g) {
  const { releaseDate, year } = formatUnixDate(g.first_release_date);
  const companies = Array.isArray(g.involved_companies) ? g.involved_companies : [];
  const developers = companies.filter((c) => c.developer && c.company?.name).map((c) => c.company.name);
  const publishers = companies.filter((c) => c.publisher && c.company?.name).map((c) => c.company.name);
  const platforms = (g.platforms || []).map((p) => p.name).filter(Boolean);

  // Keep overview informative while preserving clean text schema
  let overview = g.summary ? String(g.summary).trim() : null;
  if (overview && platforms.length) {
    overview = `${overview}\n\nPlatforms: ${uniqueStrings(platforms).join(", ")}`;
  } else if (!overview && platforms.length) {
    overview = `Platforms: ${uniqueStrings(platforms).join(", ")}`;
  }

  return normalizeItem({
    source: "igdb",
    external_id: String(g.id),
    media_type: "game",
    title: g.name || "",
    original_title: null,
    release_date: releaseDate,
    year,
    poster_url: upgradeImageUrl(g.cover?.url, "t_cover_big"),
    backdrop_url: upgradeImageUrl(g.screenshots?.[0]?.url, "t_screenshot_big"),
    overview,
    genres: (g.genres || []).map((x) => x.name).filter(Boolean),
    creators: uniqueStrings(developers.length ? developers : publishers),
    total_units: null,
    unit_label: null,
  });
}

async function igdbQuery(body) {
  if (!hasCredentials()) {
    return { missingKey: true, data: null };
  }
  const token = await getAccessToken();
  if (!token) return { missingKey: false, data: null };

  const res = await fetch(IGDB_GAMES_URL, {
    method: "POST",
    headers: {
      "Client-ID": (process.env.IGDB_CLIENT_ID || "").trim(),
      Authorization: `Bearer ${token}`,
      "Content-Type": "text/plain",
      Accept: "application/json",
    },
    body,
  });
  if (!res.ok) return { missingKey: false, status: res.status, data: null };
  return { missingKey: false, data: await safeJson(res) };
}

const FIELDS =
  "fields name, summary, first_release_date, cover.url, screenshots.url, genres.name, involved_companies.company.name, involved_companies.developer, involved_companies.publisher, platforms.name;";

export async function search(query) {
  const safeQuery = sanitizeApicalypseString(query);
  const body = `search "${safeQuery}"; ${FIELDS} limit 10;`;
  const { missingKey, data } = await igdbQuery(body);

  if (missingKey) {
    return { results: [], warning: missingKeyWarning("IGDB_CLIENT_ID / IGDB_CLIENT_SECRET", "IGDB") };
  }
  const rows = Array.isArray(data) ? data : [];
  return { results: rows.map(mapGame) };
}

export async function details(id) {
  const numericId = Number(id);
  if (!Number.isFinite(numericId)) return { result: null };

  const body = `${FIELDS} where id = ${numericId}; limit 1;`;
  const { missingKey, data } = await igdbQuery(body);

  if (missingKey) {
    return { result: null, warning: missingKeyWarning("IGDB_CLIENT_ID / IGDB_CLIENT_SECRET", "IGDB") };
  }
  const game = Array.isArray(data) ? data[0] : null;
  return { result: game ? mapGame(game) : null };
}
