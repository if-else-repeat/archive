// ============================================================
// /api/fetch-metadata
// Modular Yamtrack-style multi-provider metadata router for
// Vercel Serverless Functions.
//
// Endpoints:
//   GET /api/fetch-metadata?action=search&type=<media_type>&q=<query>[&source=<provider>]
//   GET /api/fetch-metadata?action=details&source=<source>&type=<media_type>&id=<external_id>
//   GET /api/fetch-metadata?action=season&id=<tmdb_tv_id>&season=<number>
// ============================================================

import { normalizeMediaType, missingKeyWarning } from "./_lib/normalize.js";
import * as tmdb from "./_lib/providers/tmdb.js";
import * as anilist from "./_lib/providers/anilist.js";
import * as mangaupdates from "./_lib/providers/mangaupdates.js";
import * as openlibrary from "./_lib/providers/openlibrary.js";
import * as hardcover from "./_lib/providers/hardcover.js";
import * as igdb from "./_lib/providers/igdb.js";
import * as comicvine from "./_lib/providers/comicvine.js";
import * as bgg from "./_lib/providers/bgg.js";
import * as youtube from "./_lib/providers/youtube.js";

const CACHE_HEADER = "s-maxage=3600, stale-while-revalidate=86400";

function setCacheHeaders(res, hasWarning = false) {
  if (!hasWarning) {
    res.setHeader("Cache-Control", CACHE_HEADER);
  } else {
    res.setHeader("Cache-Control", "no-store");
  }
}

function getQueryParam(req, key) {
  const val = req.query?.[key];
  if (Array.isArray(val)) return String(val[0] || "").trim();
  return String(val || "").trim();
}

async function handleSearch(req, res) {
  const rawType = getQueryParam(req, "type") || getQueryParam(req, "category");
  const mediaType = normalizeMediaType(rawType);
  const query = getQueryParam(req, "q") || getQueryParam(req, "query");
  const sourceOverride = getQueryParam(req, "source").toLowerCase();

  if (!query) {
    return res.status(200).json({ results: [], source: null });
  }
  if (!mediaType) {
    return res.status(200).json({
      results: [],
      source: null,
      warning: `Unsupported media type "${rawType}".`,
    });
  }

  let source = sourceOverride;
  let out = { results: [] };

  try {
    if (sourceOverride) {
      switch (sourceOverride) {
        case "tmdb":
          out = await tmdb.search(mediaType, query);
          break;
        case "anilist":
          out = await anilist.search(mediaType, query);
          break;
        case "mangaupdates":
          out = await mangaupdates.search(query);
          break;
        case "openlibrary":
          out = await openlibrary.search(query);
          break;
        case "hardcover":
          out = await hardcover.search(query);
          break;
        case "igdb":
          out = await igdb.search(query);
          break;
        case "comicvine":
          out = await comicvine.search(query);
          break;
        case "bgg":
          out = await bgg.search(query);
          break;
        case "youtube":
          out = await youtube.search(query);
          break;
        default:
          return res.status(200).json({
            results: [],
            source: null,
            warning: `Unknown metadata source "${sourceOverride}".`,
          });
      }
    } else if (mediaType === "video" || youtube.isYouTubeUrl(query)) {
      source = "youtube";
      out = await youtube.search(query);
    } else {
      switch (mediaType) {
        case "movie":
        case "tv":
          source = "tmdb";
          out = await tmdb.search(mediaType, query);
          break;
        case "anime":
          source = "anilist";
          out = await anilist.search("anime", query);
          break;
        case "manga":
          source = "anilist";
          out = await anilist.search("manga", query);
          if (!out.results?.length) {
            const muOut = await mangaupdates.search(query);
            if (muOut.results?.length) {
              source = "mangaupdates";
              out = muOut;
            }
          }
          break;
        case "book":
          if ((process.env.HARDCOVER_API_KEY || "").trim()) {
            source = "hardcover";
            out = await hardcover.search(query);
            if (!out.results?.length || out.missingKey) {
              source = "openlibrary";
              out = await openlibrary.search(query);
            }
          } else {
            source = "openlibrary";
            out = await openlibrary.search(query);
          }
          break;
        case "game":
          source = "igdb";
          out = await igdb.search(query);
          break;
        case "comic":
          source = "comicvine";
          out = await comicvine.search(query);
          break;
        case "boardgame":
          source = "bgg";
          out = await bgg.search(query);
          break;
        default:
          out = { results: [] };
      }
    }
  } catch (err) {
    console.warn(`[fetch-metadata] search failed (${source}/${mediaType}):`, err?.message || err);
    return res.status(200).json({
      results: [],
      source: source || null,
      warning: `Metadata lookup failed for ${source || mediaType}.`,
    });
  }

  const results = Array.isArray(out?.results) ? out.results : [];
  const warning = out?.warning || undefined;
  setCacheHeaders(res, Boolean(warning));

  const payload = { results, source: source || null };
  if (warning) payload.warning = warning;
  return res.status(200).json(payload);
}

async function handleDetails(req, res) {
  const source = getQueryParam(req, "source").toLowerCase();
  const rawType = getQueryParam(req, "type") || getQueryParam(req, "category");
  const mediaType = normalizeMediaType(rawType);
  const id = getQueryParam(req, "id");

  if (!source || !id) {
    return res.status(200).json({
      result: null,
      source: source || null,
      warning: "Provide both source and id query parameters.",
    });
  }

  let out = { result: null };

  try {
    switch (source) {
      case "tmdb":
        out = await tmdb.details(mediaType || "movie", id);
        break;
      case "anilist":
        out = await anilist.details(mediaType || "anime", id);
        break;
      case "mangaupdates":
        out = await mangaupdates.details(id);
        break;
      case "openlibrary":
        out = await openlibrary.details(id);
        break;
      case "hardcover":
        if (!(process.env.HARDCOVER_API_KEY || "").trim()) {
          out = { result: null, warning: missingKeyWarning("HARDCOVER_API_KEY", "Hardcover") };
        } else {
          out = await hardcover.details(id);
        }
        break;
      case "igdb":
        out = await igdb.details(id);
        break;
      case "comicvine":
        out = await comicvine.details(id);
        break;
      case "bgg":
        out = await bgg.details(id);
        break;
      case "youtube":
        out = await youtube.details(id);
        break;
      default:
        return res.status(200).json({
          result: null,
          source,
          warning: `Unknown metadata source "${source}".`,
        });
    }
  } catch (err) {
    console.warn(`[fetch-metadata] details failed (${source}/${id}):`, err?.message || err);
    return res.status(200).json({
      result: null,
      source,
      warning: `Metadata details lookup failed for ${source}.`,
    });
  }

  const warning = out?.warning || undefined;
  setCacheHeaders(res, Boolean(warning));

  const payload = { result: out?.result || null, source };
  if (warning) payload.warning = warning;
  return res.status(200).json(payload);
}

async function handleSeason(req, res) {
  const id = getQueryParam(req, "id");
  const seasonParam = getQueryParam(req, "season");

  if (!id || seasonParam === "") {
    return res.status(200).json({
      season: null,
      source: "tmdb",
      warning: "Provide both id (TMDB TV ID) and season number.",
    });
  }

  try {
    const out = await tmdb.season(id, seasonParam);
    const warning = out?.warning || undefined;
    setCacheHeaders(res, Boolean(warning));

    const payload = { season: out?.season || null, source: "tmdb" };
    if (warning) payload.warning = warning;
    return res.status(200).json(payload);
  } catch (err) {
    console.warn(`[fetch-metadata] season failed (tmdb/${id}/S${seasonParam}):`, err?.message || err);
    return res.status(200).json({
      season: null,
      source: "tmdb",
      warning: "TMDB season lookup failed.",
    });
  }
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (req.method !== "GET") {
    return res.status(405).json({ error: "GET only" });
  }

  const action = (getQueryParam(req, "action") || "search").toLowerCase();

  if (action === "search") return handleSearch(req, res);
  if (action === "details") return handleDetails(req, res);
  if (action === "season") return handleSeason(req, res);

  return res.status(200).json({
    results: [],
    warning: `Unknown action "${action}". Expected search, details, or season.`,
  });
}
