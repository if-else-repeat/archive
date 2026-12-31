// ============================================================
// YouTube provider: Video metadata via URL or 11-char ID
// Uses free YouTube oEmbed endpoint (no API key required) with
// best-effort watch page parsing for description, duration,
// and publish date. Never fails if watch page scraping is blocked.
// ============================================================

import { normalizeItem, decodeHtmlEntities, parseYear, safeJson } from "../normalize.js";

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function extractYouTubeId(input) {
  if (!input || typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (VIDEO_ID_RE.test(trimmed)) {
    return trimmed;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");

  if (host === "youtu.be") {
    const seg = parsed.pathname.split("/").filter(Boolean)[0] || "";
    return VIDEO_ID_RE.test(seg) ? seg : null;
  }

  if (host === "youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
    const v = parsed.searchParams.get("v");
    if (v && VIDEO_ID_RE.test(v)) return v;

    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length >= 2 && ["shorts", "embed", "live", "v"].includes(parts[0])) {
      return VIDEO_ID_RE.test(parts[1]) ? parts[1] : null;
    }
  }

  return null;
}

export function isYouTubeUrl(input) {
  if (!input || typeof input !== "string") return false;
  const trimmed = input.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  return Boolean(extractYouTubeId(trimmed));
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function pickThumbnail(videoId, oembedThumb) {
  const maxres = `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
  const mq = `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;

  try {
    const head = await fetchWithTimeout(maxres, { method: "HEAD" }, 2200);
    if (head.ok) {
      const len = Number(head.headers.get("content-length") || "0");
      // YouTube returns a tiny grey placeholder (~1 KB) when maxresdefault is missing
      if (!len || len > 5000) return maxres;
    }
  } catch {
    // Fall through to mqdefault (true 16:9, no 4:3 black bars)
  }

  try {
    const headMq = await fetchWithTimeout(mq, { method: "HEAD" }, 2200);
    if (headMq.ok) return mq;
  } catch {
    // Fall through to normalized oEmbed thumbnail or mqdefault
  }

  if (oembedThumb && /\/vi\/[^/]+\/(hqdefault|sddefault)\.jpg/i.test(oembedThumb)) {
    return mq;
  }
  return oembedThumb || mq;
}

function unescapeJsonString(raw) {
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return decodeHtmlEntities(raw.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\"));
  }
}

async function fetchWatchPageExtras(canonicalUrl) {
  const empty = { description: null, durationMins: null, releaseDate: null, year: null };
  try {
    const res = await fetchWithTimeout(
      canonicalUrl,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; ArchivePersonalTracker/1.0)",
          "Accept-Language": "en-US,en;q=0.9",
        },
      },
      3500
    );
    if (!res.ok) return empty;
    const html = await res.text();
    if (!html) return empty;

    let description = null;
    const shortDescMatch = html.match(/"shortDescription":"((?:\\.|[^"\\])*)"/);
    if (shortDescMatch) {
      description = unescapeJsonString(shortDescMatch[1]).trim() || null;
    }
    if (!description) {
      const metaDesc = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i)
        || html.match(/<meta\s+property="og:description"\s+content="([^"]*)"/i);
      if (metaDesc) {
        description = decodeHtmlEntities(metaDesc[1]).trim() || null;
      }
    }
    if (description && description.length > 1000) {
      description = `${description.slice(0, 997).trim()}...`;
    }

    let durationMins = null;
    const lenMatch = html.match(/"lengthSeconds":"(\d+)"/);
    if (lenMatch) {
      const secs = Number(lenMatch[1]);
      if (Number.isFinite(secs) && secs > 0) {
        durationMins = Math.max(1, Math.round(secs / 60));
      }
    }

    let releaseDate = null;
    let year = null;
    const dateMatch = html.match(/"publishDate":"(\d{4}-\d{2}-\d{2})/)
      || html.match(/"uploadDate":"(\d{4}-\d{2}-\d{2})/)
      || html.match(/<meta\s+itemprop="(?:datePublished|uploadDate)"\s+content="(\d{4}-\d{2}-\d{2})"/i);
    if (dateMatch) {
      releaseDate = dateMatch[1];
      year = parseYear(releaseDate);
    }

    return { description, durationMins, releaseDate, year };
  } catch {
    return empty;
  }
}

export async function lookup(input) {
  const videoId = extractYouTubeId(input);
  if (!videoId) return null;

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;

  const [oembedRes, extras] = await Promise.all([
    fetchWithTimeout(oembedUrl, { headers: { Accept: "application/json" } }, 4000).catch(() => null),
    fetchWatchPageExtras(canonicalUrl),
  ]);

  if (!oembedRes || !oembedRes.ok) {
    return null;
  }

  const oembed = await safeJson(oembedRes);
  if (!oembed || !oembed.title) return null;

  const thumbnailUrl = await pickThumbnail(videoId, oembed.thumbnail_url || null);
  const author = (oembed.author_name || "").trim();

  return normalizeItem({
    source: "youtube",
    external_id: videoId,
    media_type: "video",
    title: oembed.title,
    original_title: null,
    release_date: extras.releaseDate,
    year: extras.year,
    poster_url: thumbnailUrl,
    backdrop_url: thumbnailUrl,
    overview: extras.description,
    genres: [],
    creators: author ? [author] : [],
    total_units: extras.durationMins,
    unit_label: extras.durationMins ? "min" : null,
    external_ids: {},
    aspect_hint: "landscape",
    source_url: canonicalUrl,
  });
}

export async function search(query) {
  const item = await lookup(query);
  return { results: item ? [item] : [] };
}

export async function details(id) {
  const item = await lookup(id);
  return { result: item || null };
}
