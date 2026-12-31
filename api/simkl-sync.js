// ============================================================
// /api/simkl-sync
// Stateless two-way Simkl sync bridge (pull & push).
// POST { action: 'pull' | 'push', access_token, date_from?, items? }
// ============================================================

import { safeJson, parseYear, normalizeExternalIds, missingKeyWarning } from "./_lib/normalize.js";

const SIMKL_API = "https://api.simkl.com";
const SIMKL_USER_AGENT = "ArchivePersonalTracker/1.0 (+https://archive.oldmill.in)";

const SIMKL_TO_ARCHIVE_STATUS = {
  watching: "present",
  plantowatch: "future",
  completed: "past",
  hold: "paused",
  dropped: "dropped",
};

const ARCHIVE_TO_SIMKL_STATUS = {
  present: "watching",
  future: "plantowatch",
  past: "completed",
  paused: "hold",
  dropped: "dropped",
};

function simklHeaders(clientId, accessToken) {
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": SIMKL_USER_AGENT,
    "simkl-api-key": clientId,
    Authorization: `Bearer ${accessToken}`,
  };
}

function isoDate(raw) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  return null;
}

function mapSimklIds(ids = {}) {
  return normalizeExternalIds({
    imdb: ids.imdb,
    tmdb: ids.tmdb,
    tvdb: ids.tvdb,
    mal: ids.mal,
    anilist: ids.anilist,
    simkl: ids.simkl,
  });
}

function extractMaxActivityTs(activities = {}) {
  const candidates = [
    activities?.all,
    activities?.movies?.all,
    activities?.movies?.completed,
    activities?.movies?.plantowatch,
    activities?.movies?.dropped,
    activities?.movies?.rated_at,
    activities?.tv_shows?.all,
    activities?.tv_shows?.completed,
    activities?.tv_shows?.watching,
    activities?.tv_shows?.plantowatch,
    activities?.tv_shows?.hold,
    activities?.tv_shows?.dropped,
    activities?.tv_shows?.rated_at,
    activities?.anime?.all,
    activities?.anime?.completed,
    activities?.anime?.watching,
    activities?.anime?.plantowatch,
    activities?.anime?.hold,
    activities?.anime?.dropped,
    activities?.anime?.rated_at,
  ]
    .filter(Boolean)
    .map((ts) => new Date(ts).getTime())
    .filter((ms) => Number.isFinite(ms));

  return candidates.length ? Math.max(...candidates) : 0;
}

function normalizeSimklEntry(entry, kind) {
  const mediaKey = kind === "movie" ? "movie" : "show";
  const obj = entry?.[mediaKey] || {};
  const ids = mapSimklIds(obj.ids || {});
  const status = SIMKL_TO_ARCHIVE_STATUS[String(entry?.status || "").toLowerCase()] || "future";
  const score = Number.isFinite(Number(entry?.user_rating)) && Number(entry.user_rating) > 0
    ? Number(entry.user_rating)
    : null;
  const lastWatched = isoDate(entry?.last_watched_at);
  const year = parseYear(obj.year);

  const seasons = [];
  let watchedCount = 0;
  if (kind !== "movie" && Array.isArray(entry?.seasons)) {
    for (const s of entry.seasons) {
      const seasonNum = Number(s.number ?? 0);
      const watchedEpisodes = Array.isArray(s.episodes)
        ? [...new Set(s.episodes.map((ep) => Number(ep.number)).filter((n) => Number.isFinite(n) && n >= 1))].sort((a, b) => a - b)
        : [];
      if (watchedEpisodes.length) {
        watchedCount += watchedEpisodes.length;
        seasons.push({
          season_number: seasonNum,
          name: seasonNum === 0 ? "Specials" : `Season ${seasonNum}`,
          episode_count: watchedEpisodes.length,
          watched_episodes: watchedEpisodes,
          episodes: [],
        });
      }
    }
  }

  const totalEpisodes = Number(entry?.total_episodes_count || obj?.total_episodes || 0) || null;
  const watchedEpisodesCount = Number(entry?.watched_episodes_count || watchedCount || 0);
  const progress = kind === "movie"
    ? (status === "past" ? 1 : 0)
    : watchedEpisodesCount;

  const source = ids.tmdb && kind !== "anime"
    ? "tmdb"
    : ids.anilist && kind === "anime"
    ? "anilist"
    : "simkl";
  const externalId = source === "tmdb"
    ? ids.tmdb
    : source === "anilist"
    ? ids.anilist
    : (ids.simkl || ids.imdb || ids.mal || "");

  return {
    source,
    external_id: String(externalId || ""),
    media_type: kind,
    title: obj.title || "",
    year: year ? String(year) : "",
    release_date: year ? String(year) : null,
    status,
    score,
    progress,
    total_units: kind === "movie" ? null : totalEpisodes,
    unit_label: kind === "movie" ? "min" : "ep",
    repeats: 0,
    started_at: null,
    completed_at: status === "past" ? lastWatched : null,
    last_watched_at: entry?.last_watched_at || null,
    notes: entry?.memo || "",
    external_ids: ids,
    seasons,
  };
}

function buildSimklIdsPayload(item) {
  const ext = item?.external_ids || {};
  const ids = {};
  if (ext.simkl) ids.simkl = Number(ext.simkl) || ext.simkl;
  if (ext.imdb) ids.imdb = String(ext.imdb);
  if (ext.tmdb) ids.tmdb = Number(ext.tmdb) || ext.tmdb;
  if (ext.tvdb) ids.tvdb = Number(ext.tvdb) || ext.tvdb;
  if (ext.mal) ids.mal = Number(ext.mal) || ext.mal;
  if (ext.anilist) ids.anilist = Number(ext.anilist) || ext.anilist;

  if (item?.source === "tmdb" && item.external_id && !ids.tmdb) {
    ids.tmdb = Number(item.external_id) || item.external_id;
  }
  if (item?.source === "anilist" && item.external_id && !ids.anilist) {
    ids.anilist = Number(item.external_id) || item.external_id;
  }
  if (item?.source === "simkl" && item.external_id && !ids.simkl) {
    ids.simkl = Number(item.external_id) || item.external_id;
  }
  return ids;
}

async function handlePull(clientId, accessToken, dateFrom, res) {
  const headers = simklHeaders(clientId, accessToken);

  // 1. Check Simkl activities timestamp first for ultra-fast no-op pulls
  let activities = null;
  if (dateFrom) {
    const actRes = await fetch(`${SIMKL_API}/sync/activities`, {
      method: "POST",
      headers,
    });
    if (actRes.status === 401) {
      return res.status(401).json({ ok: false, error: "Simkl access token expired. Reconnect Simkl." });
    }
    if (actRes.ok) {
      activities = await safeJson(actRes);
      const latestMs = extractMaxActivityTs(activities);
      const sinceMs = new Date(dateFrom).getTime();
      if (Number.isFinite(sinceMs) && latestMs > 0 && latestMs <= sinceMs) {
        return res.status(200).json({
          ok: true,
          up_to_date: true,
          items: [],
          activities,
          synced_at: new Date().toISOString(),
        });
      }
    }
  }

  // 2. Pull all items with full metadata + watched episode timestamps
  const url = `${SIMKL_API}/sync/all-items/?extended=full&episode_watched_at=yes`;
  const allRes = await fetch(url, { method: "GET", headers });
  if (allRes.status === 401) {
    return res.status(401).json({ ok: false, error: "Simkl access token expired. Reconnect Simkl." });
  }
  if (!allRes.ok) {
    return res.status(allRes.status).json({ ok: false, error: `Simkl pull failed (HTTP ${allRes.status}).` });
  }

  const data = await safeJson(allRes) || {};
  const movies = Array.isArray(data.movies) ? data.movies.map((e) => normalizeSimklEntry(e, "movie")) : [];
  const shows = Array.isArray(data.shows) ? data.shows.map((e) => normalizeSimklEntry(e, "tv")) : [];
  const anime = Array.isArray(data.anime) ? data.anime.map((e) => normalizeSimklEntry(e, "anime")) : [];

  return res.status(200).json({
    ok: true,
    up_to_date: false,
    items: [...movies, ...shows, ...anime].filter((i) => i.title),
    counts: { movies: movies.length, shows: shows.length, anime: anime.length },
    activities,
    synced_at: new Date().toISOString(),
  });
}

async function handlePush(clientId, accessToken, items, res) {
  const headers = simklHeaders(clientId, accessToken);
  const listPayload = { movies: [], shows: [], anime: [] };
  const historyPayload = { movies: [], shows: [], anime: [] };

  for (const item of Array.isArray(items) ? items : []) {
    const type = item?.media_type;
    if (type !== "movie" && type !== "tv" && type !== "anime") continue;
    const ids = buildSimklIdsPayload(item);
    if (!Object.keys(ids).length) continue;

    const to = ARCHIVE_TO_SIMKL_STATUS[item.status] || "plantowatch";
    const entry = { to, ids };
    if (item.score !== null && item.score !== undefined && Number(item.score) >= 1) {
      entry.rating = Math.min(10, Math.max(1, Math.round(Number(item.score))));
    }

    if (type === "movie") {
      listPayload.movies.push(entry);
      if (item.status === "past") {
        historyPayload.movies.push({
          ids,
          watched_at: item.completed_at ? `${item.completed_at}T12:00:00Z` : undefined,
        });
      }
    } else {
      const bucket = type === "anime" ? "anime" : "shows";
      listPayload[bucket].push(entry);

      if (Array.isArray(item.seasons) && item.seasons.length) {
        const seasonsOut = item.seasons
          .filter((s) => Array.isArray(s.watched_episodes) && s.watched_episodes.length)
          .map((s) => ({
            number: Number(s.season_number),
            episodes: s.watched_episodes.map((epNo) => ({ number: Number(epNo) })),
          }));
        if (seasonsOut.length) {
          historyPayload[bucket].push({ ids, seasons: seasonsOut });
        }
      }
    }
  }

  const totalList = listPayload.movies.length + listPayload.shows.length + listPayload.anime.length;
  const totalHistory = historyPayload.movies.length + historyPayload.shows.length + historyPayload.anime.length;

  let listResult = null;
  let historyResult = null;

  if (totalList > 0) {
    const listRes = await fetch(`${SIMKL_API}/sync/add-to-list`, {
      method: "POST",
      headers,
      body: JSON.stringify(listPayload),
    });
    if (listRes.status === 401) {
      return res.status(401).json({ ok: false, error: "Simkl access token expired. Reconnect Simkl." });
    }
    listResult = await safeJson(listRes);
    if (!listRes.ok) {
      return res.status(listRes.status).json({ ok: false, error: `Simkl list push failed (HTTP ${listRes.status}).`, details: listResult });
    }
  }

  if (totalHistory > 0) {
    const histRes = await fetch(`${SIMKL_API}/sync/history`, {
      method: "POST",
      headers,
      body: JSON.stringify(historyPayload),
    });
    if (histRes.status === 401) {
      return res.status(401).json({ ok: false, error: "Simkl access token expired. Reconnect Simkl." });
    }
    historyResult = await safeJson(histRes);
    if (!histRes.ok) {
      return res.status(histRes.status).json({ ok: false, error: `Simkl history push failed (HTTP ${histRes.status}).`, details: historyResult });
    }
  }

  return res.status(200).json({
    ok: true,
    pushed_list: totalList,
    pushed_history: totalHistory,
    list_result: listResult,
    history_result: historyResult,
    synced_at: new Date().toISOString(),
  });
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  const clientId = (process.env.SIMKL_CLIENT_ID || "").trim();
  if (!clientId) {
    return res.status(200).json({ ok: false, warning: missingKeyWarning("SIMKL_CLIENT_ID", "Simkl") });
  }

  const { action, access_token, date_from = null, items = [] } = req.body || {};
  if (!access_token) {
    return res.status(401).json({ ok: false, error: "Missing Simkl access_token. Connect Simkl first." });
  }

  try {
    if (action === "pull") return await handlePull(clientId, access_token, date_from, res);
    if (action === "push") return await handlePush(clientId, access_token, items, res);
    return res.status(400).json({ ok: false, error: `Unknown action "${action}". Expected pull or push.` });
  } catch (err) {
    console.warn("[simkl-sync] error:", err?.message || err);
    return res.status(502).json({ ok: false, error: err?.message || "Simkl sync request failed." });
  }
}
