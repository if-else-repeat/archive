// ============================================================
// /api/fetch-episodes
// Lightweight lazy episode fetcher for TV Shows and Anime.
// Supports TMDB (by tv ID + season) and Simkl (by simkl ID).
//
// Endpoints:
//   GET /api/fetch-episodes?tmdb=<id>&action=seasons
//   GET /api/fetch-episodes?tmdb=<id>&season=<number>
//   GET /api/fetch-episodes?simkl=<id>&type=tv|anime
// ============================================================

import * as tmdb from "./_lib/providers/tmdb.js";
import { safeJson } from "./_lib/normalize.js";

const SIMKL_API = "https://api.simkl.com";
const SIMKL_USER_AGENT = "ArchivePersonalTracker/1.0 (+https://archive.oldmill.in)";
const CACHE_HEADER = "s-maxage=86400, stale-while-revalidate=604800";

function getParam(req, key) {
  const val = req.query?.[key];
  if (Array.isArray(val)) return String(val[0] || "").trim();
  return String(val || "").trim();
}

function groupSimklEpisodes(rawEpisodes) {
  const bySeason = new Map();
  for (const ep of Array.isArray(rawEpisodes) ? rawEpisodes : []) {
    const epType = String(ep?.type || "episode").toLowerCase();
    const sNum = epType === "special" ? 0 : Number(ep?.season ?? 1);
    const eNum = Number(ep?.episode ?? 0);
    if (!Number.isFinite(sNum) || !Number.isFinite(eNum) || eNum < 1) continue;
    if (!bySeason.has(sNum)) {
      bySeason.set(sNum, {
        season_number: sNum,
        name: sNum === 0 ? "Specials" : `Season ${sNum}`,
        episode_count: 0,
        air_date: null,
        poster_url: null,
        episodes: [],
      });
    }
    const bucket = bySeason.get(sNum);
    const airDate = typeof ep?.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(ep.date)
      ? ep.date.slice(0, 10)
      : null;
    if (!bucket.air_date && airDate) bucket.air_date = airDate;
    bucket.episodes.push({
      episode_number: eNum,
      name: (ep?.title && String(ep.title).trim()) || `Episode ${eNum}`,
      air_date: airDate,
      runtime: Number.isFinite(Number(ep?.runtime)) && Number(ep.runtime) > 0 ? Number(ep.runtime) : null,
      overview: ep?.description ? String(ep.description).trim() : null,
      still_url: ep?.img ? `https://simkl.in/episodes/${ep.img}_w.jpg` : null,
    });
  }

  return [...bySeason.values()]
    .map((s) => {
      s.episodes.sort((a, b) => a.episode_number - b.episode_number);
      s.episode_count = s.episodes.length;
      return s;
    })
    .sort((a, b) => a.season_number - b.season_number);
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const tmdbId = getParam(req, "tmdb") || getParam(req, "id");
  const simklId = getParam(req, "simkl");
  const action = getParam(req, "action").toLowerCase();
  const seasonParam = getParam(req, "season");
  const mediaType = getParam(req, "type").toLowerCase() === "anime" ? "anime" : "tv";

  try {
    if (tmdbId && action === "seasons") {
      const out = await tmdb.details("tv", tmdbId);
      const seasons = out?.result?.seasons || [];
      res.setHeader("Cache-Control", out?.warning ? "no-store" : CACHE_HEADER);
      return res.status(200).json({ seasons, warning: out?.warning || null });
    }

    if (tmdbId && seasonParam !== "") {
      const seasonNum = Number(seasonParam);
      if (!Number.isFinite(seasonNum) || seasonNum < 0) {
        return res.status(400).json({ season: null, error: "Invalid season number" });
      }
      const out = await tmdb.season(tmdbId, seasonNum);
      res.setHeader("Cache-Control", out?.warning ? "no-store" : CACHE_HEADER);
      return res.status(200).json({ season: out?.season || null, warning: out?.warning || null });
    }

    if (simklId) {
      const clientId = (process.env.SIMKL_CLIENT_ID || "").trim();
      const headers = {
        Accept: "application/json",
        "User-Agent": SIMKL_USER_AGENT,
      };
      if (clientId) headers["simkl-api-key"] = clientId;
      const endpoint = `${SIMKL_API}/${mediaType}/episodes/${encodeURIComponent(simklId)}?extended=full${clientId ? `&client_id=${encodeURIComponent(clientId)}` : ""}`;
      const resp = await fetch(endpoint, { headers });
      if (!resp.ok) {
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ seasons: [], warning: `Simkl episodes HTTP ${resp.status}` });
      }
      const data = await safeJson(resp);
      const seasons = groupSimklEpisodes(data);
      res.setHeader("Cache-Control", CACHE_HEADER);
      return res.status(200).json({ seasons });
    }

    return res.status(200).json({ season: null, seasons: [], warning: "Provide tmdb or simkl ID" });
  } catch (err) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      season: null,
      seasons: [],
      warning: err?.message || "Episode lookup failed",
    });
  }
}
