// ============================================================
// /api/import-source
// Unified online platform importer bridge:
//   POST { source: 'anilist' | 'mal' | 'kitsu' | 'trakt' | 'steam', username?, steam_id? }
// ============================================================

import {
  safeJson,
  stripHtml,
  formatReleaseDate,
  parseYear,
  uniqueStrings,
  normalizeExternalIds,
  missingKeyWarning,
} from "./_lib/normalize.js";

function isoDate(raw) {
  if (!raw || typeof raw !== "string") return null;
  return /^\d{4}-\d{2}-\d{2}/.test(raw.trim()) ? raw.trim().slice(0, 10) : null;
}

function fmtObjDate(d) {
  if (!d || !d.year) return null;
  const full = formatReleaseDate(d.year, d.month, d.day);
  return full && full.length === 10 ? full : null;
}

// ---------------- 1. AniList (zero-key public GraphQL) ----------------
const ANILIST_LIST_QUERY = `
  query ($userName: String, $type: MediaType) {
    MediaListCollection(userName: $userName, type: $type) {
      lists {
        name
        entries {
          status
          score(format: POINT_10_DECIMAL)
          progress
          repeat
          notes
          startedAt { year month day }
          completedAt { year month day }
          media {
            id
            idMal
            title { english romaji native }
            startDate { year month day }
            coverImage { extraLarge large }
            bannerImage
            description(asHtml: false)
            genres
            episodes
            chapters
            studios(isMain: true) { nodes { name } }
            staff(perPage: 6, sort: [RELEVANCE]) {
              edges { role node { name { full } } }
            }
          }
        }
      }
    }
  }
`;

const ANILIST_STATUS_MAP = {
  PLANNING: "future",
  CURRENT: "present",
  REPEATING: "present",
  COMPLETED: "past",
  PAUSED: "paused",
  DROPPED: "dropped",
};

async function importAniList(username) {
  if (!username) return { ok: false, error: "Enter an AniList username." };
  const items = [];

  for (const kind of ["ANIME", "MANGA"]) {
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: ANILIST_LIST_QUERY, variables: { userName: username, type: kind } }),
    });
    if (!res.ok) {
      if (kind === "ANIME") return { ok: false, error: `AniList lookup failed (HTTP ${res.status}). Check username.` };
      continue;
    }
    const json = await safeJson(res);
    const lists = json?.data?.MediaListCollection?.lists || [];
    const mediaType = kind === "ANIME" ? "anime" : "manga";

    for (const list of lists) {
      for (const entry of list?.entries || []) {
        const m = entry?.media;
        if (!m?.id) continue;
        const isAnime = kind === "ANIME";
        const studioNames = (m.studios?.nodes || []).map((n) => n.name).filter(Boolean);
        const staffNames = (m.staff?.edges || [])
          .filter((e) => (isAnime ? /director/i.test(e.role || "") : /story|art|author|original/i.test(e.role || "")))
          .map((e) => e.node?.name?.full)
          .filter(Boolean);
        const totalUnits = isAnime ? m.episodes || null : m.chapters || null;
        const rawScore = Number(entry.score);
        const score = Number.isFinite(rawScore) && rawScore > 0 ? Math.round(rawScore * 2) / 2 : null;

        items.push({
          source: "anilist",
          external_id: String(m.id),
          media_type: mediaType,
          title: m.title?.english || m.title?.romaji || m.title?.native || "",
          original_title: m.title?.native || m.title?.romaji || null,
          release_date: formatReleaseDate(m.startDate?.year, m.startDate?.month, m.startDate?.day),
          year: m.startDate?.year ? String(m.startDate.year) : "",
          poster_url: m.coverImage?.extraLarge || m.coverImage?.large || "",
          backdrop_url: m.bannerImage || null,
          overview: stripHtml(m.description) || "",
          genres: m.genres || [],
          creators: uniqueStrings(isAnime ? (studioNames.length ? studioNames : staffNames) : (staffNames.length ? staffNames : studioNames)),
          total_units: totalUnits,
          unit_label: isAnime ? "ep" : "ch",
          external_ids: normalizeExternalIds({ anilist: m.id, mal: m.idMal }),
          status: ANILIST_STATUS_MAP[entry.status] || "future",
          score,
          progress: Number(entry.progress) || 0,
          repeats: Number(entry.repeat) || 0,
          started_at: fmtObjDate(entry.startedAt),
          completed_at: fmtObjDate(entry.completedAt),
          notes: entry.notes || "",
        });
      }
    }
  }

  return { ok: true, source: "anilist", items };
}

// ---------------- 2. MyAnimeList (requires MAL_CLIENT_ID) ----------------
const MAL_STATUS_MAP = {
  plan_to_watch: "future",
  plan_to_read: "future",
  watching: "present",
  reading: "present",
  completed: "past",
  on_hold: "paused",
  dropped: "dropped",
};

async function importMAL(username) {
  const clientId = (process.env.MAL_CLIENT_ID || "").trim();
  if (!clientId) {
    return { ok: false, warning: missingKeyWarning("MAL_CLIENT_ID", "MyAnimeList") };
  }
  if (!username) return { ok: false, error: "Enter a MyAnimeList username." };

  const items = [];
  const endpoints = [
    { type: "anime", path: "animelist", unit: "ep" },
    { type: "manga", path: "mangalist", unit: "ch" },
  ];

  for (const ep of endpoints) {
    let url = `https://api.myanimelist.net/v2/users/${encodeURIComponent(username)}/${ep.path}?fields=list_status,num_episodes,num_chapters,mean,start_date,media_type,main_picture&limit=100&nsfw=true`;
    let pages = 0;

    while (url && pages < 5) {
      pages += 1;
      const res = await fetch(url, { headers: { "X-MAL-CLIENT-ID": clientId, Accept: "application/json" } });
      if (!res.ok) {
        if (ep.type === "anime" && pages === 1) {
          return { ok: false, error: `MyAnimeList import failed (HTTP ${res.status}). Ensure list is public.` };
        }
        break;
      }
      const data = await safeJson(res);
      for (const row of data?.data || []) {
        const node = row?.node || {};
        const ls = row?.list_status || {};
        if (!node.id) continue;
        const isAnime = ep.type === "anime";
        const score = Number(ls.score) > 0 ? Number(ls.score) : null;
        const year = parseYear(node.start_date);
        items.push({
          source: "mal",
          external_id: String(node.id),
          media_type: ep.type,
          title: node.title || "",
          release_date: node.start_date || (year ? String(year) : null),
          year: year ? String(year) : "",
          poster_url: node.main_picture?.large || node.main_picture?.medium || "",
          total_units: isAnime ? (node.num_episodes || null) : (node.num_chapters || null),
          unit_label: ep.unit,
          external_ids: normalizeExternalIds({ mal: node.id }),
          status: MAL_STATUS_MAP[ls.status] || "future",
          score,
          progress: isAnime ? (Number(ls.num_episodes_watched) || 0) : (Number(ls.num_chapters_read) || 0),
          repeats: Number(isAnime ? ls.num_times_rewatched : ls.num_times_reread) || 0,
          started_at: isoDate(ls.start_date),
          completed_at: isoDate(ls.finish_date),
          notes: ls.comments || "",
        });
      }
      url = data?.paging?.next || null;
    }
  }

  return { ok: true, source: "mal", items };
}

// ---------------- 3. Kitsu (zero-key public JSON:API) ----------------
const KITSU_STATUS_MAP = {
  planned: "future",
  current: "present",
  completed: "past",
  on_hold: "paused",
  dropped: "dropped",
};

async function importKitsu(username) {
  if (!username) return { ok: false, error: "Enter a Kitsu username." };

  const userRes = await fetch(`https://kitsu.io/api/edge/users?filter[name]=${encodeURIComponent(username)}`, {
    headers: { Accept: "application/vnd.api+json" },
  });
  if (!userRes.ok) return { ok: false, error: `Kitsu user lookup failed (HTTP ${userRes.status}).` };
  const userData = await safeJson(userRes);
  const userId = userData?.data?.[0]?.id;
  if (!userId) return { ok: false, error: `Kitsu user "${username}" not found.` };

  const items = [];
  let url = `https://kitsu.io/api/edge/users/${encodeURIComponent(userId)}/library-entries?include=anime,manga&page[limit]=100`;
  let pages = 0;

  while (url && pages < 5) {
    pages += 1;
    const res = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
    if (!res.ok) break;
    const json = await safeJson(res);
    const includedMap = new Map();
    for (const inc of json?.included || []) {
      includedMap.set(`${inc.type}:${inc.id}`, inc);
    }

    for (const entry of json?.data || []) {
      const attrs = entry?.attributes || {};
      const animeRel = entry?.relationships?.anime?.data;
      const mangaRel = entry?.relationships?.manga?.data;
      const rel = animeRel || mangaRel;
      if (!rel) continue;
      const media = includedMap.get(`${rel.type}:${rel.id}`);
      const mAttrs = media?.attributes || {};
      const isAnime = rel.type === "anime";
      const year = parseYear(mAttrs.startDate);
      const rawRating = Number(attrs.ratingTwenty);
      const score = Number.isFinite(rawRating) && rawRating > 0 ? Math.round((rawRating / 2) * 2) / 2 : null;

      items.push({
        source: "kitsu",
        external_id: String(rel.id),
        media_type: isAnime ? "anime" : "manga",
        title: mAttrs.titles?.en || mAttrs.titles?.en_jp || mAttrs.canonicalTitle || "",
        original_title: mAttrs.titles?.ja_jp || null,
        release_date: mAttrs.startDate || null,
        year: year ? String(year) : "",
        poster_url: mAttrs.posterImage?.large || mAttrs.posterImage?.medium || "",
        overview: stripHtml(mAttrs.synopsis || mAttrs.description) || "",
        total_units: isAnime ? (mAttrs.episodeCount || null) : (mAttrs.chapterCount || null),
        unit_label: isAnime ? "ep" : "ch",
        status: KITSU_STATUS_MAP[attrs.status] || "future",
        score,
        progress: Number(attrs.progress) || 0,
        repeats: Number(attrs.reconsumeCount) || 0,
        started_at: isoDate(attrs.startedAt),
        completed_at: isoDate(attrs.finishedAt),
        notes: attrs.notes || "",
      });
    }

    url = json?.links?.next || null;
  }

  return { ok: true, source: "kitsu", items: items.filter((i) => i.title) };
}

// ---------------- 4. Trakt (requires TRAKT_CLIENT_ID) ----------------
async function importTrakt(username) {
  const clientId = (process.env.TRAKT_CLIENT_ID || "").trim();
  if (!clientId) {
    return { ok: false, warning: missingKeyWarning("TRAKT_CLIENT_ID", "Trakt") };
  }
  if (!username) return { ok: false, error: "Enter a Trakt username." };

  const headers = {
    Accept: "application/json",
    "trakt-api-version": "2",
    "trakt-api-key": clientId,
  };
  const base = `https://api.trakt.tv/users/${encodeURIComponent(username)}`;

  const [wMoviesRes, wShowsRes, wlRes, ratRes] = await Promise.all([
    fetch(`${base}/watched/movies`, { headers }),
    fetch(`${base}/watched/shows`, { headers }),
    fetch(`${base}/watchlist`, { headers }),
    fetch(`${base}/ratings`, { headers }),
  ]);

  if (!wMoviesRes.ok && !wShowsRes.ok && !wlRes.ok) {
    return { ok: false, error: `Trakt import failed (HTTP ${wMoviesRes.status}). Ensure profile is public.` };
  }

  const [wMovies, wShows, watchlist, ratings] = await Promise.all([
    wMoviesRes.ok ? safeJson(wMoviesRes) : [],
    wShowsRes.ok ? safeJson(wShowsRes) : [],
    wlRes.ok ? safeJson(wlRes) : [],
    ratRes.ok ? safeJson(ratRes) : [],
  ]);

  const map = new Map();
  const keyFor = (type, obj) => {
    const ids = obj?.ids || {};
    return `${type}:${ids.tmdb || ids.imdb || ids.trakt || obj?.title}`;
  };
  const upsert = (type, obj, patch) => {
    if (!obj?.title) return;
    const k = keyFor(type, obj);
    const ids = normalizeExternalIds({
      tmdb: obj.ids?.tmdb,
      imdb: obj.ids?.imdb,
      tvdb: obj.ids?.tvdb,
    });
    const year = parseYear(obj.year);
    const prev = map.get(k) || {
      source: ids.tmdb ? "tmdb" : "trakt",
      external_id: String(ids.tmdb || obj.ids?.trakt || ""),
      media_type: type,
      title: obj.title,
      year: year ? String(year) : "",
      release_date: year ? String(year) : null,
      external_ids: ids,
      status: "future",
      score: null,
      progress: 0,
      unit_label: type === "movie" ? "min" : "ep",
      repeats: 0,
      seasons: [],
    };
    map.set(k, { ...prev, ...patch, external_ids: { ...prev.external_ids, ...ids } });
  };

  for (const row of Array.isArray(wMovies) ? wMovies : []) {
    const plays = Number(row.plays) || 1;
    upsert("movie", row.movie, {
      status: "past",
      progress: 1,
      repeats: Math.max(0, plays - 1),
      completed_at: isoDate(row.last_watched_at),
    });
  }

  for (const row of Array.isArray(wShows) ? wShows : []) {
    const seasons = [];
    let watchedCount = 0;
    for (const s of row.seasons || []) {
      const eps = (s.episodes || []).map((e) => Number(e.number)).filter((n) => Number.isFinite(n) && n >= 1);
      if (eps.length) {
        watchedCount += eps.length;
        seasons.push({
          season_number: Number(s.number),
          name: `Season ${s.number}`,
          episode_count: eps.length,
          watched_episodes: [...new Set(eps)].sort((a, b) => a - b),
          episodes: [],
        });
      }
    }
    upsert("tv", row.show, {
      status: "present",
      progress: watchedCount,
      seasons,
      completed_at: isoDate(row.last_watched_at),
    });
  }

  for (const row of Array.isArray(watchlist) ? watchlist : []) {
    if (row.type === "movie") upsert("movie", row.movie, { status: "future" });
    else if (row.type === "show") upsert("tv", row.show, { status: "future" });
  }

  for (const row of Array.isArray(ratings) ? ratings : []) {
    const score = Number(row.rating) > 0 ? Number(row.rating) : null;
    if (!score) continue;
    if (row.type === "movie") upsert("movie", row.movie, { score });
    else if (row.type === "show") upsert("tv", row.show, { score });
  }

  return { ok: true, source: "trakt", items: [...map.values()] };
}

// ---------------- 5. Steam (requires STEAM_API_KEY + steam_id) ----------------
async function importSteam(steamId) {
  const apiKey = (process.env.STEAM_API_KEY || "").trim();
  if (!apiKey) {
    return { ok: false, warning: missingKeyWarning("STEAM_API_KEY", "Steam") };
  }
  const cleanId = String(steamId || "").trim();
  if (!cleanId) return { ok: false, error: "Enter your 64-bit Steam ID." };

  const url = `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(apiKey)}&steamid=${encodeURIComponent(cleanId)}&include_appinfo=1&include_played_free_games=1&format=json`;
  const res = await fetch(url);
  if (!res.ok) return { ok: false, error: `Steam import failed (HTTP ${res.status}). Check Steam ID & game privacy.` };
  const data = await safeJson(res);
  const games = data?.response?.games;
  if (!Array.isArray(games)) {
    return { ok: false, error: "No games returned. Ensure Steam Game Details are set to Public." };
  }

  const items = games.map((g) => {
    const mins = Number(g.playtime_forever) || 0;
    const hrs = Math.round((mins / 60) * 10) / 10;
    return {
      source: "steam",
      external_id: String(g.appid),
      media_type: "game",
      title: g.name || `Steam App ${g.appid}`,
      poster_url: `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.appid}/library_600x900.jpg`,
      external_ids: normalizeExternalIds({ steam: g.appid }),
      status: mins > 0 ? "present" : "future",
      progress: Math.round(hrs),
      unit_label: "hrs",
      notes: mins > 0 ? `Steam playtime: ${hrs} hrs` : "",
    };
  });

  return { ok: true, source: "steam", items };
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  const { source = "", username = "", steam_id = "" } = req.body || {};
  const src = String(source).trim().toLowerCase();

  try {
    let out;
    switch (src) {
      case "anilist": out = await importAniList(String(username).trim()); break;
      case "mal": out = await importMAL(String(username).trim()); break;
      case "kitsu": out = await importKitsu(String(username).trim()); break;
      case "trakt": out = await importTrakt(String(username).trim()); break;
      case "steam": out = await importSteam(steam_id || username); break;
      default:
        return res.status(400).json({ ok: false, error: `Unknown import source "${source}".` });
    }
    return res.status(200).json(out);
  } catch (err) {
    console.warn(`[import-source] ${src} failed:`, err?.message || err);
    return res.status(502).json({ ok: false, error: err?.message || `Import failed for ${src}.` });
  }
}
