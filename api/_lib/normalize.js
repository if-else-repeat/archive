// ============================================================
// ARCHIVE — shared metadata normalization helpers
// Ensures every provider in api/_lib/providers/ returns the
// exact same Yamtrack-style normalized JSON schema.
// ============================================================

export const MEDIA_TYPE_ALIASES = {
  movie: "movie",
  movies: "movie",
  film: "movie",
  tv: "tv",
  "tv-show": "tv",
  "tv-shows": "tv",
  show: "tv",
  series: "tv",
  anime: "anime",
  manga: "manga",
  game: "game",
  games: "game",
  videogame: "game",
  "video-game": "game",
  book: "book",
  books: "book",
  comic: "comic",
  comics: "comic",
  boardgame: "boardgame",
  boardgames: "boardgame",
  "board-game": "boardgame",
  "board-games": "boardgame",
  youtube: "video",
  video: "video",
  videos: "video",
};

export function normalizeMediaType(raw) {
  if (!raw || typeof raw !== "string") return "";
  return MEDIA_TYPE_ALIASES[raw.trim().toLowerCase()] || "";
}

export async function safeJson(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export function decodeHtmlEntities(str) {
  if (!str || typeof str !== "string") return "";
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#10;/g, "\n")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCharCode(n) : "";
    });
}

export function stripHtml(str) {
  if (!str || typeof str !== "string") return null;
  const cleaned = decodeHtmlEntities(
    str
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<[^>]*>/g, "")
  )
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned || null;
}

export function parseYear(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    const y = Math.trunc(value);
    return y >= 1000 && y <= 2999 ? y : null;
  }
  const match = String(value).match(/\b(1[0-9]{3}|2[0-9]{3})\b/);
  return match ? Number(match[1]) : null;
}

export function formatReleaseDate(year, month, day) {
  const y = parseYear(year);
  if (!y) return null;
  const m = Number(month);
  const d = Number(day);
  if (Number.isInteger(m) && m >= 1 && m <= 12) {
    const mm = String(m).padStart(2, "0");
    if (Number.isInteger(d) && d >= 1 && d <= 31) {
      return `${y}-${mm}-${String(d).padStart(2, "0")}`;
    }
    return `${y}-${mm}`;
  }
  return String(y);
}

export function uniqueStrings(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const s = typeof item === "string" ? item.trim() : "";
    if (!s) continue;
    const key = s.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(s);
    }
  }
  return out;
}

export function normalizeExternalIds(ids = {}) {
  const out = {};
  const allowed = ["imdb", "tmdb", "tvdb", "mal", "anilist", "isbn", "simkl", "steam", "youtube", "igdb"];
  for (const key of allowed) {
    const val = ids[key];
    if (val !== null && val !== undefined && String(val).trim() !== "") {
      out[key] = String(val).trim();
    }
  }
  return out;
}

export function normalizeItem({
  source = "manual",
  external_id = "",
  media_type = "",
  title = "",
  original_title = null,
  release_date = null,
  year = null,
  poster_url = null,
  backdrop_url = null,
  overview = null,
  genres = [],
  creators = [],
  total_units = null,
  unit_label = null,
  external_ids = {},
  seasons = undefined,
  aspect_hint = undefined,
  source_url = undefined,
  metadata = undefined,
} = {}) {
  const normalizedDate = release_date ? String(release_date).trim() : null;
  const normalizedYear = year !== null && year !== undefined
    ? parseYear(year)
    : parseYear(normalizedDate);
  const numericUnits = total_units !== null && total_units !== undefined && total_units !== ""
    ? Number(total_units)
    : null;

  const item = {
    source,
    external_id: String(external_id ?? ""),
    media_type,
    title: String(title || "").trim(),
    original_title: original_title && String(original_title).trim() !== String(title || "").trim()
      ? String(original_title).trim()
      : null,
    release_date: normalizedDate || (normalizedYear ? String(normalizedYear) : null),
    year: normalizedYear,
    poster_url: poster_url || null,
    backdrop_url: backdrop_url || null,
    overview: overview ? String(overview).trim() : null,
    genres: uniqueStrings(genres),
    creators: uniqueStrings(creators),
    total_units: Number.isFinite(numericUnits) && numericUnits > 0 ? Math.round(numericUnits) : null,
    unit_label: unit_label || null,
    external_ids: normalizeExternalIds(external_ids),
  };

  if (Array.isArray(seasons)) {
    item.seasons = seasons;
  }
  if (aspect_hint) {
    item.aspect_hint = String(aspect_hint).trim();
  }
  if (source_url) {
    item.source_url = String(source_url).trim();
  }
  if (metadata && typeof metadata === "object" && !Array.isArray(metadata)) {
    item.metadata = { ...metadata };
  }

  return item;
}

export function missingKeyWarning(envVar, providerLabel) {
  return `Configure ${envVar} in Vercel/.env to enable ${providerLabel} search.`;
}
