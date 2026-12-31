// ============================================================
// /api/resolve-batch
// Resolves up to 15 unresolved imported items per call using
// exact external ID lookups first (TMDB /find, Open Library ISBN),
// falling back to best title+year search match via existing providers.
// ============================================================

import { normalizeItem, normalizeMediaType, safeJson, parseYear } from "./_lib/normalize.js";
import * as tmdb from "./_lib/providers/tmdb.js";
import * as anilist from "./_lib/providers/anilist.js";
import * as openlibrary from "./_lib/providers/openlibrary.js";
import * as hardcover from "./_lib/providers/hardcover.js";
import * as igdb from "./_lib/providers/igdb.js";
import * as comicvine from "./_lib/providers/comicvine.js";
import * as bgg from "./_lib/providers/bgg.js";

const MAX_BATCH = 15;
const TMDB_BASE = "https://api.themoviedb.org/3";
const IMG_POSTER = "https://image.tmdb.org/t/p/w500";
const IMG_BACKDROP = "https://image.tmdb.org/t/p/w1280";

async function tmdbFind(externalId, externalSource, mediaType) {
  const key = (process.env.TMDB_API_KEY || "").trim();
  if (!key || !externalId) return null;

  const isV4 = key.includes(".") || key.length > 64;
  const basePath = `/find/${encodeURIComponent(externalId)}?external_source=${encodeURIComponent(externalSource)}`;
  const url = isV4
    ? `${TMDB_BASE}${basePath}`
    : `${TMDB_BASE}${basePath}&api_key=${encodeURIComponent(key)}`;
  const headers = isV4
    ? { Authorization: `Bearer ${key}`, Accept: "application/json" }
    : { Accept: "application/json" };

  const res = await fetch(url, { headers });
  if (!res.ok) return null;
  const data = await safeJson(res);
  if (!data) return null;

  const list = mediaType === "tv"
    ? (data.tv_results || data.movie_results || [])
    : (data.movie_results || data.tv_results || []);
  const hit = list[0];
  if (!hit?.id) return null;

  const kind = data.tv_results?.[0]?.id === hit.id ? "tv" : "movie";
  const detailed = await tmdb.details(kind, String(hit.id));
  if (detailed?.result) return detailed.result;

  return normalizeItem({
    source: "tmdb",
    external_id: String(hit.id),
    media_type: kind,
    title: hit.title || hit.name || "",
    original_title: hit.original_title || hit.original_name || null,
    release_date: hit.release_date || hit.first_air_date || null,
    poster_url: hit.poster_path ? `${IMG_POSTER}${hit.poster_path}` : null,
    backdrop_url: hit.backdrop_path ? `${IMG_BACKDROP}${hit.backdrop_path}` : null,
    overview: hit.overview || null,
    external_ids: {
      tmdb: String(hit.id),
      imdb: externalSource === "imdb_id" ? String(externalId) : undefined,
      tvdb: externalSource === "tvdb_id" ? String(externalId) : undefined,
    },
  });
}

async function openLibraryByIsbn(isbn) {
  const cleanIsbn = String(isbn || "").replace(/[^0-9Xx]/g, "");
  if (!cleanIsbn) return null;

  const res = await fetch(`https://openlibrary.org/isbn/${encodeURIComponent(cleanIsbn)}.json`);
  if (!res.ok) {
    // Fallback to Open Library search by ISBN
    const searchOut = await openlibrary.search(`isbn:${cleanIsbn}`);
    return searchOut?.results?.[0] || null;
  }

  const edition = await safeJson(res);
  if (!edition) return null;
  const workKey = edition.works?.[0]?.key;
  let work = null;
  if (workKey) {
    const workId = String(workKey).replace(/^\/?works\//, "");
    const workRes = await openlibrary.details(workId);
    work = workRes?.result || null;
  }

  const coverId = edition.covers?.[0];
  const year = parseYear(edition.publish_date) || work?.year || null;

  return normalizeItem({
    source: "openlibrary",
    external_id: work?.external_id || cleanIsbn,
    media_type: "book",
    title: work?.title || edition.title || "",
    release_date: edition.publish_date || work?.release_date || (year ? String(year) : null),
    year,
    poster_url: coverId
      ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`
      : work?.poster_url || null,
    overview: work?.overview || null,
    genres: work?.genres || [],
    creators: work?.creators || [],
    total_units: edition.number_of_pages || work?.total_units || null,
    unit_label: (edition.number_of_pages || work?.total_units) ? "pages" : null,
    external_ids: { isbn: cleanIsbn },
  });
}

function pickBestMatch(results, targetTitle, targetYear) {
  if (!Array.isArray(results) || !results.length) return null;
  const normTitle = String(targetTitle || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
  const yr = parseYear(targetYear);

  let best = results[0];
  let bestScore = -1;

  for (const r of results) {
    let score = 0;
    const rt = String(r.title || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (rt && normTitle && rt === normTitle) score += 10;
    else if (rt && normTitle && (rt.includes(normTitle) || normTitle.includes(rt))) score += 4;
    if (yr && r.year) {
      if (r.year === yr) score += 6;
      else if (Math.abs(r.year - yr) <= 1) score += 3;
    }
    if (r.poster_url) score += 1;
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

async function resolveOne(item) {
  const mediaType = normalizeMediaType(item?.media_type) || "movie";
  const title = String(item?.title || "").trim();
  const year = item?.year || "";
  const ids = item?.external_ids || {};

  // 1. Exact ID lookups first
  if ((mediaType === "movie" || mediaType === "tv") && (process.env.TMDB_API_KEY || "").trim()) {
    if (ids.tmdb) {
      const det = await tmdb.details(mediaType, String(ids.tmdb));
      if (det?.result) return det.result;
    }
    if (ids.imdb) {
      const found = await tmdbFind(ids.imdb, "imdb_id", mediaType);
      if (found) return found;
    }
    if (ids.tvdb && mediaType === "tv") {
      const found = await tmdbFind(ids.tvdb, "tvdb_id", "tv");
      if (found) return found;
    }
  }

  if (mediaType === "book" && ids.isbn) {
    const found = await openLibraryByIsbn(ids.isbn);
    if (found) return found;
  }

  if ((mediaType === "anime" || mediaType === "manga") && ids.anilist) {
    const det = await anilist.details(mediaType, String(ids.anilist));
    if (det?.result) return det.result;
  }

  // 2. Fallback to title + year search match
  if (!title) return null;

  let searchOut = { results: [] };
  switch (mediaType) {
    case "movie":
    case "tv":
      searchOut = await tmdb.search(mediaType, title);
      break;
    case "anime":
    case "manga":
      searchOut = await anilist.search(mediaType, title);
      break;
    case "book":
      if ((process.env.HARDCOVER_API_KEY || "").trim()) {
        searchOut = await hardcover.search(title);
      }
      if (!searchOut?.results?.length) {
        searchOut = await openlibrary.search(title);
      }
      break;
    case "game":
      searchOut = await igdb.search(title);
      break;
    case "comic":
      searchOut = await comicvine.search(title);
      break;
    case "boardgame":
      searchOut = await bgg.search(title);
      break;
    default:
      return null;
  }

  return pickBestMatch(searchOut?.results, title, year);
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  const body = req.body || {};
  const incoming = Array.isArray(body.items) ? body.items : [];

  // Dedicated batched AniList cover resolution (up to 50 IDs per GraphQL query)
  if (body.mode === "anime_posters") {
    const malIds = incoming.map((i) => i?.mal_id || i?.external_ids?.mal).filter(Boolean);
    const anilistIds = incoming.map((i) => i?.anilist_id || i?.external_ids?.anilist).filter(Boolean);
    const { byMal, byAnilist } = await anilist.batchLookupPosters({
      malIds,
      anilistIds,
      mediaType: "anime",
    });

    const results = incoming.map((item) => {
      const malKey = item?.mal_id || item?.external_ids?.mal ? String(item.mal_id || item.external_ids.mal) : "";
      const alKey = item?.anilist_id || item?.external_ids?.anilist ? String(item.anilist_id || item.external_ids.anilist) : "";
      const hit = (malKey && byMal.get(malKey)) || (alKey && byAnilist.get(alKey)) || null;
      return hit
        ? { id: item?.id || null, poster_url: hit.poster_url, anilist_id: hit.anilist_id, mal_id: hit.mal_id }
        : { id: item?.id || null, poster_url: null };
    });

    return res.status(200).json({ ok: true, count: results.length, results });
  }

  const batch = incoming.slice(0, MAX_BATCH);

  // Pre-resolve anime entries in one batched AniList query to avoid per-item HTTP 429
  const animeMalIds = [];
  const animeAlIds = [];
  for (const item of batch) {
    if (normalizeMediaType(item?.media_type) === "anime") {
      if (item?.external_ids?.mal) animeMalIds.push(item.external_ids.mal);
      if (item?.external_ids?.anilist) animeAlIds.push(item.external_ids.anilist);
    }
  }
  const animeBatchMap = (animeMalIds.length || animeAlIds.length)
    ? await anilist.batchLookupPosters({ malIds: animeMalIds, anilistIds: animeAlIds, mediaType: "anime" })
    : { byMal: new Map(), byAnilist: new Map() };

  const settled = await Promise.allSettled(
    batch.map(async (item) => {
      const mediaType = normalizeMediaType(item?.media_type);
      if (mediaType === "anime") {
        const malKey = item?.external_ids?.mal ? String(item.external_ids.mal) : "";
        const alKey = item?.external_ids?.anilist ? String(item.external_ids.anilist) : "";
        const hit = (malKey && animeBatchMap.byMal.get(malKey)) || (alKey && animeBatchMap.byAnilist.get(alKey));
        if (hit?.poster_url) {
          return normalizeItem({
            source: "anilist",
            external_id: hit.anilist_id || alKey || malKey,
            media_type: "anime",
            title: item?.title || "",
            year: parseYear(item?.year),
            poster_url: hit.poster_url,
            external_ids: {
              ...(item?.external_ids || {}),
              anilist: hit.anilist_id || undefined,
              mal: hit.mal_id || undefined,
            },
          });
        }
      }
      return resolveOne(item);
    })
  );
  const resolved = settled.map((s) => (s.status === "fulfilled" ? s.value : null));

  return res.status(200).json({ ok: true, count: resolved.length, resolved });
}
