// ============================================================
// TMDB provider — Movies & TV Shows
// Uses TMDB_API_KEY (v3 API key via ?api_key=..., with automatic
// Bearer fallback if a v4 Read Access Token is provided).
// Supports search, details (with credits, external_ids, seasons),
// and season episode lists.
// ============================================================

import {
  normalizeItem,
  safeJson,
  missingKeyWarning,
  uniqueStrings,
} from "../normalize.js";

const TMDB_BASE = "https://api.themoviedb.org/3";
const IMG_POSTER = "https://image.tmdb.org/t/p/w500";
const IMG_BACKDROP = "https://image.tmdb.org/t/p/w1280";
const IMG_STILL = "https://image.tmdb.org/t/p/w500";

function getAuth(urlPath) {
  const key = (process.env.TMDB_API_KEY || "").trim();
  if (!key) return null;

  const isV4Token = key.includes(".") || key.length > 64;
  if (isV4Token) {
    return {
      url: `${TMDB_BASE}${urlPath}`,
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    };
  }
  const sep = urlPath.includes("?") ? "&" : "?";
  return {
    url: `${TMDB_BASE}${urlPath}${sep}api_key=${encodeURIComponent(key)}`,
    headers: { Accept: "application/json" },
  };
}

async function tmdbFetch(urlPath) {
  const req = getAuth(urlPath);
  if (!req) return { missingKey: true, data: null };
  const res = await fetch(req.url, { headers: req.headers });
  if (!res.ok) return { missingKey: false, status: res.status, data: null };
  return { missingKey: false, data: await safeJson(res) };
}

export async function search(mediaType, query) {
  const kind = mediaType === "tv" ? "tv" : "movie";
  const path = `/search/${kind}?query=${encodeURIComponent(query)}&include_adult=false`;
  const { missingKey, data } = await tmdbFetch(path);

  if (missingKey) {
    return { results: [], warning: missingKeyWarning("TMDB_API_KEY", "TMDB") };
  }

  const rows = Array.isArray(data?.results) ? data.results : [];
  const results = rows.slice(0, 10).map((r) => {
    const releaseDate = (r.release_date || r.first_air_date || "").trim() || null;
    return normalizeItem({
      source: "tmdb",
      external_id: String(r.id),
      media_type: kind,
      title: r.title || r.name || "",
      original_title: r.original_title || r.original_name || null,
      release_date: releaseDate,
      poster_url: r.poster_path ? `${IMG_POSTER}${r.poster_path}` : null,
      backdrop_url: r.backdrop_path ? `${IMG_BACKDROP}${r.backdrop_path}` : null,
      overview: r.overview || null,
      external_ids: { tmdb: String(r.id) },
    });
  });

  return { results };
}

export async function details(mediaType, id) {
  const kind = mediaType === "tv" ? "tv" : "movie";
  const path = `/${kind}/${encodeURIComponent(id)}?append_to_response=credits,external_ids`;
  const { missingKey, data } = await tmdbFetch(path);

  if (missingKey) {
    return { result: null, warning: missingKeyWarning("TMDB_API_KEY", "TMDB") };
  }
  if (!data) return { result: null };

  const extIds = data.external_ids || {};
  const genres = (data.genres || []).map((g) => g.name).filter(Boolean);

  if (kind === "movie") {
    const directors = (data.credits?.crew || [])
      .filter((c) => c.job === "Director")
      .map((c) => c.name);
    const result = normalizeItem({
      source: "tmdb",
      external_id: String(data.id),
      media_type: "movie",
      title: data.title || "",
      original_title: data.original_title || null,
      release_date: data.release_date || null,
      poster_url: data.poster_path ? `${IMG_POSTER}${data.poster_path}` : null,
      backdrop_url: data.backdrop_path ? `${IMG_BACKDROP}${data.backdrop_path}` : null,
      overview: data.overview || null,
      genres,
      creators: uniqueStrings(directors),
      total_units: data.runtime || null,
      unit_label: data.runtime ? "min" : null,
      external_ids: {
        tmdb: String(data.id),
        imdb: data.imdb_id || extIds.imdb_id || undefined,
      },
    });
    return { result };
  }

  const creators = (data.created_by || []).map((c) => c.name);
  const networks = (data.networks || []).map((n) => n.name);
  const seasons = (data.seasons || []).map((s) => ({
    season_number: s.season_number,
    name: s.name || `Season ${s.season_number}`,
    episode_count: s.episode_count ?? 0,
    air_date: s.air_date || null,
    poster_url: s.poster_path ? `${IMG_POSTER}${s.poster_path}` : null,
    episodes: [],
  }));

  const result = normalizeItem({
    source: "tmdb",
    external_id: String(data.id),
    media_type: "tv",
    title: data.name || "",
    original_title: data.original_name || null,
    release_date: data.first_air_date || null,
    poster_url: data.poster_path ? `${IMG_POSTER}${data.poster_path}` : null,
    backdrop_url: data.backdrop_path ? `${IMG_BACKDROP}${data.backdrop_path}` : null,
    overview: data.overview || null,
    genres,
    creators: uniqueStrings(creators.length ? creators : networks),
    total_units: data.number_of_episodes || null,
    unit_label: data.number_of_episodes ? "ep" : null,
    external_ids: {
      tmdb: String(data.id),
      imdb: extIds.imdb_id || undefined,
      tvdb: extIds.tvdb_id || undefined,
    },
    seasons,
  });

  return { result };
}

export async function season(tvId, seasonNumber) {
  const path = `/tv/${encodeURIComponent(tvId)}/season/${encodeURIComponent(seasonNumber)}`;
  const { missingKey, data } = await tmdbFetch(path);

  if (missingKey) {
    return { season: null, warning: missingKeyWarning("TMDB_API_KEY", "TMDB") };
  }
  if (!data) return { season: null };

  const episodes = (data.episodes || []).map((ep) => ({
    episode_number: ep.episode_number,
    name: ep.name || `Episode ${ep.episode_number}`,
    air_date: ep.air_date || null,
    runtime: ep.runtime || null,
    overview: ep.overview || null,
    still_url: ep.still_path ? `${IMG_STILL}${ep.still_path}` : null,
  }));

  return {
    season: {
      season_number: data.season_number ?? Number(seasonNumber),
      name: data.name || `Season ${seasonNumber}`,
      episode_count: episodes.length,
      air_date: data.air_date || null,
      poster_url: data.poster_path ? `${IMG_POSTER}${data.poster_path}` : null,
      episodes,
    },
  };
}
