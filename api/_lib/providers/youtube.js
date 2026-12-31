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

function parseIsoDurationToMins(iso) {
  if (!iso || typeof iso !== "string") return null;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return null;
  const hours = Number(m[1] || 0);
  const mins = Number(m[2] || 0);
  const secs = Number(m[3] || 0);
  const totalSecs = hours * 3600 + mins * 60 + secs;
  if (!Number.isFinite(totalSecs) || totalSecs <= 0) return null;
  return Math.max(1, Math.round(totalSecs / 60));
}

function cleanRealDescription(raw) {
  if (!raw || typeof raw !== "string") return null;
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!normalized) return null;
  return normalized.length > 8000 ? normalized.slice(0, 8000).trim() : normalized;
}

function extractBalancedJsonObject(text, startIdx) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(startIdx, i + 1);
    }
  }
  return null;
}

function parsePlayerResponseFromHtml(html) {
  const markers = [
    "var ytInitialPlayerResponse =",
    "ytInitialPlayerResponse =",
  ];
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx === -1) continue;
    const braceIdx = html.indexOf("{", idx + marker.length);
    if (braceIdx === -1) continue;
    const jsonStr = extractBalancedJsonObject(html, braceIdx);
    if (!jsonStr) continue;
    try {
      return JSON.parse(jsonStr);
    } catch {
      // Fall through to regex extraction
    }
  }
  return null;
}

async function fetchViaYouTubeDataApi(videoId) {
  const key = (process.env.YOUTUBE_API_KEY || "").trim();
  if (!key) return null;
  try {
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(key)}`;
    const res = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, 4000);
    if (!res.ok) return null;
    const data = await safeJson(res);
    const entry = data?.items?.[0];
    if (!entry?.snippet) return null;
    const snippet = entry.snippet;
    const published = typeof snippet.publishedAt === "string" && /^\d{4}-\d{2}-\d{2}/.test(snippet.publishedAt)
      ? snippet.publishedAt.slice(0, 10)
      : null;
    const channelId = snippet.channelId ? String(snippet.channelId).trim() : null;
    return {
      title: snippet.title ? String(snippet.title).trim() : null,
      description: cleanRealDescription(snippet.description),
      author: snippet.channelTitle ? String(snippet.channelTitle).trim() : null,
      channelUrl: channelId ? `https://www.youtube.com/channel/${channelId}` : null,
      durationMins: parseIsoDurationToMins(entry.contentDetails?.duration),
      releaseDate: published,
      year: published ? parseYear(published) : null,
      thumbnailUrl:
        snippet.thumbnails?.maxres?.url ||
        snippet.thumbnails?.medium?.url ||
        `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    };
  } catch {
    return null;
  }
}

async function fetchWatchPageExtras(canonicalUrl) {
  const empty = {
    title: null,
    description: null,
    author: null,
    channelUrl: null,
    durationMins: null,
    releaseDate: null,
    year: null,
  };
  try {
    const res = await fetchWithTimeout(
      canonicalUrl,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
          Cookie: "CONSENT=PENDING+987;",
        },
      },
      4500
    );
    if (!res.ok) return empty;
    const html = await res.text();
    if (!html) return empty;

    let title = null;
    let description = null;
    let author = null;
    let channelUrl = null;
    let durationMins = null;
    let releaseDate = null;
    let year = null;

    const player = parsePlayerResponseFromHtml(html);
    if (player) {
      const vd = player.videoDetails || {};
      const mf = player.microformat?.playerMicroformatRenderer || {};
      if (vd.title) title = String(vd.title).trim();
      if (vd.shortDescription) description = cleanRealDescription(vd.shortDescription);
      if (vd.author) author = String(vd.author).trim();
      if (!author && mf.ownerChannelName) author = String(mf.ownerChannelName).trim();
      if (mf.ownerProfileUrl && /^https?:\/\//i.test(mf.ownerProfileUrl)) {
        channelUrl = String(mf.ownerProfileUrl).trim();
      } else if (vd.channelId) {
        channelUrl = `https://www.youtube.com/channel/${String(vd.channelId).trim()}`;
      }
      const secs = Number(vd.lengthSeconds || mf.lengthSeconds || 0);
      if (Number.isFinite(secs) && secs > 0) {
        durationMins = Math.max(1, Math.round(secs / 60));
      }
      const rawDate = mf.publishDate || mf.uploadDate || "";
      if (typeof rawDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
        releaseDate = rawDate.slice(0, 10);
        year = parseYear(releaseDate);
      }
    }

    if (!description) {
      const shortDescMatch = html.match(/"shortDescription":"((?:\\.|[^"\\])*)"/);
      if (shortDescMatch) {
        description = cleanRealDescription(unescapeJsonString(shortDescMatch[1]));
      }
    }
    if (!description) {
      const metaDesc = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i)
        || html.match(/<meta\s+property="og:description"\s+content="([^"]*)"/i);
      if (metaDesc) {
        description = cleanRealDescription(decodeHtmlEntities(metaDesc[1]));
      }
    }
    if (!author) {
      const authorMatch = html.match(/"ownerChannelName":"((?:\\.|[^"\\])*)"/)
        || html.match(/"author":"((?:\\.|[^"\\])*)"/);
      if (authorMatch) {
        author = unescapeJsonString(authorMatch[1]).trim() || null;
      }
    }
    if (!durationMins) {
      const lenMatch = html.match(/"lengthSeconds":"(\d+)"/);
      if (lenMatch) {
        const secs = Number(lenMatch[1]);
        if (Number.isFinite(secs) && secs > 0) {
          durationMins = Math.max(1, Math.round(secs / 60));
        }
      }
    }
    if (!releaseDate) {
      const dateMatch = html.match(/"publishDate":"(\d{4}-\d{2}-\d{2})/)
        || html.match(/"uploadDate":"(\d{4}-\d{2}-\d{2})/)
        || html.match(/<meta\s+itemprop="(?:datePublished|uploadDate)"\s+content="(\d{4}-\d{2}-\d{2})"/i);
      if (dateMatch) {
        releaseDate = dateMatch[1];
        year = parseYear(releaseDate);
      }
    }

    return { title, description, author, channelUrl, durationMins, releaseDate, year };
  } catch {
    return empty;
  }
}

export async function lookup(input) {
  const videoId = extractYouTubeId(input);
  if (!videoId) return null;

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;

  const apiData = await fetchViaYouTubeDataApi(videoId);
  if (apiData && apiData.title) {
    const thumb = await pickThumbnail(videoId, apiData.thumbnailUrl);
    return normalizeItem({
      source: "youtube",
      external_id: videoId,
      media_type: "video",
      title: apiData.title,
      original_title: null,
      release_date: apiData.releaseDate,
      year: apiData.year,
      poster_url: thumb,
      backdrop_url: thumb,
      overview: apiData.description,
      genres: [],
      creators: apiData.author ? [apiData.author] : [],
      total_units: apiData.durationMins,
      unit_label: apiData.durationMins ? "min" : null,
      external_ids: { youtube: videoId },
      aspect_hint: "landscape",
      source_url: canonicalUrl,
      metadata: {
        channel_name: apiData.author || "",
        channel_url: apiData.channelUrl || "",
        description: apiData.description || "",
      },
    });
  }

  const [oembedRes, extras] = await Promise.all([
    fetchWithTimeout(oembedUrl, { headers: { Accept: "application/json" } }, 4000).catch(() => null),
    fetchWatchPageExtras(canonicalUrl),
  ]);

  const oembed = oembedRes && oembedRes.ok ? await safeJson(oembedRes) : null;
  const title = (oembed?.title || extras.title || "").trim();
  if (!title) return null;

  const thumbnailUrl = await pickThumbnail(videoId, oembed?.thumbnail_url || null);
  const author = (extras.author || oembed?.author_name || "").trim();
  const channelUrl = (extras.channelUrl || oembed?.author_url || "").trim();
  const description = extras.description || null;

  return normalizeItem({
    source: "youtube",
    external_id: videoId,
    media_type: "video",
    title,
    original_title: null,
    release_date: extras.releaseDate,
    year: extras.year,
    poster_url: thumbnailUrl,
    backdrop_url: thumbnailUrl,
    overview: description,
    genres: [],
    creators: author ? [author] : [],
    total_units: extras.durationMins,
    unit_label: extras.durationMins ? "min" : null,
    external_ids: { youtube: videoId },
    aspect_hint: "landscape",
    source_url: canonicalUrl,
    metadata: {
      channel_name: author,
      channel_url: channelUrl,
      description: description || "",
    },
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
