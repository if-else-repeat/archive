// ============================================================
// ARCHIVE — data layer & local-first Google Drive sync engine.
// Every page goes through window.ArchiveAPI only.
// Primary local cache: IndexedDB (archive_local_db v3)
// Remote vault: Google Drive Archive/database.json + <Category>/<Title (Year)>/
// ============================================================

window.ArchiveAPI = (function () {
  const cfg = window.ARCHIVE_CONFIG;
  const cats = window.ARCHIVE_CATEGORIES;
  const { slugify, normalizeStatus, categoryFor, categoryForMediaType } = window.ArchiveConfigHelpers;

  const DB_NAME = "archive_local_db";
  const DB_VERSION = 3;
  const STORE_ITEMS = "items";
  const STORE_LOGS = "item_logs";
  const STORE_LISTS = "lists";
  const STORE_HISTORY = "history";
  const STORE_POSTERS = "posters_cache";
  const STORE_FILE_BLOBS = "file_blobs";
  const STORE_VAULT_QUEUE = "vault_queue";

  const LS_ITEMS_KEY = "archive_local_items_v1";
  const LS_LOGS_KEY = "archive_local_logs_v1";
  const LS_LISTS_KEY = "archive_local_lists_v1";
  const LS_HISTORY_KEY = "archive_local_history_v1";
  const LS_INIT_KEY = "archive_local_initialized_v2";
  const LS_DIRTY_KEY = "archive_drive_dirty_v1";
  const LS_LAST_SYNC_KEY = "archive_drive_last_sync_v1";
  const LS_DELETED_ITEMS_KEY = "archive_deleted_items_v1";
  const LS_DELETED_LISTS_KEY = "archive_deleted_lists_v1";
  const LS_DELETED_LOGS_KEY = "archive_deleted_logs_v1";
  const LS_INTEGRATIONS_KEY = "archive_local_integrations_v1";

  const PUSH_DEBOUNCE_MS = 1500;

  const CATEGORY_TO_MEDIA_TYPE = {
    movies: "movie",
    movie: "movie",
    "tv-shows": "tv",
    tv: "tv",
    anime: "anime",
    manga: "manga",
    books: "book",
    book: "book",
    games: "game",
    game: "game",
    comics: "comic",
    comic: "comic",
    boardgames: "boardgame",
    "board-games": "boardgame",
    boardgame: "boardgame",
    youtube: "video",
    video: "video",
  };

  function makeId(prefix = "id") {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function userId() { return window.__archiveUserId || "local-owner"; }

  function toStringArray(val) {
    if (Array.isArray(val)) return val.map((x) => String(x || "").trim()).filter(Boolean);
    if (typeof val === "string") return val.split(",").map((x) => x.trim()).filter(Boolean);
    return [];
  }

  function parseScore(val) {
    if (val === "" || val === null || val === undefined) return null;
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    const clamped = Math.max(0, Math.min(10, Math.round(n * 2) / 2));
    return clamped;
  }

  function parseIntOrNull(val) {
    if (val === "" || val === null || val === undefined) return null;
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(0, Math.round(n)) : null;
  }

  function normalizePosterUrl(rawPoster) {
    if (!rawPoster || typeof rawPoster !== "string") return "";
    const clean = rawPoster.trim();
    if (!clean) return "";
    if (/^blob:/i.test(clean) || /^data:/i.test(clean)) return clean;
    if (/^https?:\/\//i.test(clean)) {
      const secure = /^http:\/\/localhost/i.test(clean) ? clean : clean.replace(/^http:\/\//i, "https://");
      // Prefer true 16:9 maxresdefault.jpg over 4:3 letterboxed hqdefault/sddefault
      const ytMatch = secure.match(/^https:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/([A-Za-z0-9_-]{11})\/(?:hqdefault|sddefault|default)\.jpg(\?.*)?$/i);
      if (ytMatch) {
        return `https://i.ytimg.com/vi/${ytMatch[1]}/maxresdefault.jpg${ytMatch[2] || ""}`;
      }
      return secure;
    }
    const stripped = clean.replace(/^\/+/, "").replace(/\.(jpg|jpeg|webp|png)$/i, "").replace(/_(m|ca|w)$/i, "");
    if (/^[a-z0-9/_-]+$/i.test(stripped) && stripped.length >= 4) {
      return `https://simkl.in/posters/${stripped}_m.jpg`;
    }
    return clean;
  }

  function localTodayStr() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseTimestampMs(raw) {
    if (!raw) return 0;
    const str = String(raw).trim();
    if (!str) return 0;
    const dateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) {
      const y = Number(dateOnly[1]);
      const m = Number(dateOnly[2]);
      const d = Number(dateOnly[3]);
      const ms = new Date(y, m - 1, d, 12, 0, 0).getTime();
      return Number.isFinite(ms) ? ms : 0;
    }
    const ms = Date.parse(str);
    return Number.isFinite(ms) ? ms : 0;
  }

  function isEpisodeAired(ep, todayStr = localTodayStr()) {
    const air = ep?.air_date ? String(ep.air_date).trim().slice(0, 10) : "";
    if (!air || !/^\d{4}-\d{2}-\d{2}$/.test(air)) return true;
    return air <= todayStr;
  }

  function airedEpisodeNumbersForSeason(season, todayStr = localTodayStr()) {
    if (!season) return [];
    if (Array.isArray(season.episodes) && season.episodes.length) {
      return [...new Set(
        season.episodes
          .filter((ep) => isEpisodeAired(ep, todayStr))
          .map((ep) => Number(ep.episode_number))
          .filter((n) => Number.isFinite(n) && n >= 1)
      )].sort((a, b) => a - b);
    }
    const seasonAir = season.air_date ? String(season.air_date).trim().slice(0, 10) : "";
    if (seasonAir && /^\d{4}-\d{2}-\d{2}$/.test(seasonAir) && seasonAir > todayStr) {
      return [];
    }
    const count = Number(season.episode_count || 0);
    if (!Number.isFinite(count) || count <= 0) return [];
    return Array.from({ length: count }, (_, i) => i + 1);
  }

  function experienceTimestampMs(item) {
    if (!item) return 0;
    let watchedMs = parseTimestampMs(item.last_watched_at);
    if (Array.isArray(item.watched_dates)) {
      for (const d of item.watched_dates) {
        const ms = parseTimestampMs(d);
        if (ms > watchedMs) watchedMs = ms;
      }
    }
    if (watchedMs > 0) return watchedMs;
    const completedMs = parseTimestampMs(item.completed_at);
    if (completedMs > 0) return completedMs;
    const updatedMs = parseTimestampMs(item.updated_at);
    if (updatedMs > 0) return updatedMs;
    return parseTimestampMs(item.added_at || item.created_at);
  }

  function normalizeWatchedAtMap(raw) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    for (const [k, v] of Object.entries(raw)) {
      const epNum = Number(k);
      const val = typeof v === "string" ? v.trim() : "";
      if (Number.isFinite(epNum) && epNum >= 1 && val) {
        out[String(epNum)] = val.slice(0, 10);
      }
    }
    return out;
  }

  function normalizeSeasonArray(seasons) {
    if (!Array.isArray(seasons)) return [];
    return seasons.map((s) => ({
      season_number: Number(s.season_number ?? 0),
      name: s.name || (Number(s.season_number ?? 0) === 0 ? "Specials" : `Season ${s.season_number ?? 0}`),
      episode_count: Number(s.episode_count ?? (Array.isArray(s.episodes) ? s.episodes.length : 0)),
      air_date: s.air_date || null,
      completed_at: s.completed_at || null,
      watched_at_map: normalizeWatchedAtMap(s.watched_at_map),
      poster_url: s.poster_url || null,
      watched_episodes: Array.isArray(s.watched_episodes)
        ? [...new Set(s.watched_episodes.map(Number).filter((n) => Number.isFinite(n) && n >= 1))].sort((a, b) => a - b)
        : [],
      episodes: Array.isArray(s.episodes)
        ? s.episodes.map((ep) => ({
            episode_number: Number(ep.episode_number ?? 0),
            name: ep.name || `Episode ${ep.episode_number ?? 0}`,
            air_date: ep.air_date || null,
            runtime: ep.runtime ?? null,
            overview: ep.overview || null,
            still_url: ep.still_url || null,
          }))
        : [],
    }));
  }

  function episodeCode(seasonNumber, episodeNumber) {
    const s = String(Math.max(0, Number(seasonNumber) || 0)).padStart(2, "0");
    const e = String(Math.max(1, Number(episodeNumber) || 1)).padStart(2, "0");
    return `S${s}E${e}`;
  }

  function normalizeEpisodeNotes(rawNotes) {
    const out = {};
    if (!rawNotes || typeof rawNotes !== "object") return out;
    for (const [k, v] of Object.entries(rawNotes)) {
      const code = String(k || "").trim().toUpperCase();
      const text = typeof v === "string" ? v.trim() : "";
      if (code && text) out[code] = text;
    }
    return out;
  }

  function syncSeasonsAndProgressMap(rawSeasons, rawProgressMap) {
    const seasons = normalizeSeasonArray(rawSeasons);
    const byNum = new Map(seasons.map((s) => [s.season_number, s]));
    const pm = rawProgressMap && typeof rawProgressMap === "object" ? rawProgressMap : {};

    // Pull any watched episodes and preserved dates recorded inside progress_map back into seasons[]
    if (pm.seasons && typeof pm.seasons === "object") {
      for (const [k, val] of Object.entries(pm.seasons)) {
        const sNum = Number(k);
        if (!Number.isFinite(sNum) || sNum < 1) continue;
        const incoming = Array.isArray(val) ? val : (Array.isArray(val?.watched) ? val.watched : []);
        const clean = [...new Set(incoming.map(Number).filter((n) => Number.isFinite(n) && n >= 1))].sort((a, b) => a - b);
        const pmCompletedAt = !Array.isArray(val) && val?.completed_at ? String(val.completed_at).trim() : null;
        const pmWatchedMap = !Array.isArray(val) ? normalizeWatchedAtMap(val?.watched_at_map) : {};
        if (!byNum.has(sNum)) {
          const entry = {
            season_number: sNum,
            name: `Season ${sNum}`,
            episode_count: clean.length,
            air_date: null,
            completed_at: pmCompletedAt,
            watched_at_map: pmWatchedMap,
            poster_url: null,
            watched_episodes: clean,
            episodes: [],
          };
          seasons.push(entry);
          byNum.set(sNum, entry);
        } else {
          const target = byNum.get(sNum);
          target.watched_episodes = [...new Set([...(target.watched_episodes || []), ...clean])].sort((a, b) => a - b);
          if (!target.completed_at && pmCompletedAt) target.completed_at = pmCompletedAt;
          target.watched_at_map = { ...pmWatchedMap, ...(target.watched_at_map || {}) };
        }
      }
    }

    if (Array.isArray(pm.specials) && pm.specials.length) {
      const cleanSpec = [...new Set(pm.specials.map(Number).filter((n) => Number.isFinite(n) && n >= 1))].sort((a, b) => a - b);
      if (!byNum.has(0)) {
        const entry = {
          season_number: 0,
          name: "Specials",
          episode_count: cleanSpec.length,
          air_date: null,
          completed_at: null,
          watched_at_map: {},
          poster_url: null,
          watched_episodes: cleanSpec,
          episodes: [],
        };
        seasons.push(entry);
        byNum.set(0, entry);
      } else {
        const target = byNum.get(0);
        target.watched_episodes = [...new Set([...(target.watched_episodes || []), ...cleanSpec])].sort((a, b) => a - b);
      }
    }

    seasons.sort((a, b) => a.season_number - b.season_number);

    // Mirror seasons[] cleanly into progress_map (keeping specials separate)
    const nextSeasonsMap = {};
    let specials = [];
    let episodesWatched = 0;

    for (const s of seasons) {
      const watched = [...new Set((s.watched_episodes || []).map(Number).filter((n) => Number.isFinite(n) && n >= 1))].sort((a, b) => a - b);
      s.watched_episodes = watched;
      episodesWatched += watched.length;
      if (s.season_number === 0) {
        specials = watched;
      } else if (s.season_number > 0) {
        const entry = { watched };
        if (s.completed_at) entry.completed_at = s.completed_at;
        if (s.watched_at_map && Object.keys(s.watched_at_map).length) {
          entry.watched_at_map = normalizeWatchedAtMap(s.watched_at_map);
        }
        nextSeasonsMap[String(s.season_number)] = entry;
      }
    }

    const progressMap = {
      seasons: nextSeasonsMap,
      specials,
      episode_notes: normalizeEpisodeNotes(pm.episode_notes),
    };

    return { seasons, progressMap, episodesWatched };
  }

  function seasonMaxEpisode(season) {
    if (!season) return 0;
    if (Array.isArray(season.episodes) && season.episodes.length) {
      const maxNum = Math.max(...season.episodes.map((e) => Number(e.episode_number || 0)));
      return Math.max(maxNum, season.episodes.length, 0);
    }
    return Math.max(Number(season.episode_count || 0), 0);
  }

  function filterValidSeasons(seasons) {
    return (Array.isArray(seasons) ? seasons : []).filter((s) => {
      if (s.season_number > 0) return true;
      if (s.season_number === 0) {
        return (s.episode_count || 0) > 0 || (Array.isArray(s.episodes) && s.episodes.length > 0) || (Array.isArray(s.watched_episodes) && s.watched_episodes.length > 0);
      }
      return false;
    });
  }

  function backfillWatchedEpisodes(item, todayStr = localTodayStr()) {
    if (!item) return { seasons: [], progressMap: null, episodesWatched: 0, changed: false };
    const mt = String(item.media_type || item.category || "").toLowerCase();
    const isEpisodic = mt === "tv" || mt === "anime" || item.category === "tv-shows" || item.category === "anime";
    if (!isEpisodic) return { seasons: item.seasons || [], progressMap: item.progress_map, episodesWatched: 0, changed: false };

    const hasRemoteId = Boolean(
      item.external_ids?.tmdb ||
      item.external_ids?.simkl ||
      ((item.source === "tmdb" || item.source === "simkl") && item.external_id)
    );
    const rawSeasonsLen = Array.isArray(item.seasons) ? item.seasons.length : 0;
    let seasons = filterValidSeasons(normalizeSeasonArray(item.seasons || []));
    const pm = item.progress_map && typeof item.progress_map === "object"
      ? item.progress_map
      : { seasons: {}, specials: [], episode_notes: {} };
    const status = normalizeStatus(item.status);
    const totalUnits = Number(item.total_episodes || item.total_units || 0);
    const flatProgress = Math.max(Number(item.progress || 0), Number(item.derived?.episodes_watched || 0));
    let changed = seasons.length !== rawSeasonsLen;

    // Only synthesize a fallback Season 1 for manual items with NO TMDB/Simkl ID.
    // Synthesizing Season 1 for remote items previously blocked ensureTvSeasons from fetching S2, S3, etc.
    if (!seasons.length && !hasRemoteId) {
      const targetCount = Math.max(totalUnits, flatProgress);
      if (targetCount > 0 && (status === "past" || flatProgress > 0)) {
        seasons = [{
          season_number: 1,
          name: "Season 1",
          episode_count: targetCount,
          air_date: null,
          completed_at: null,
          watched_at_map: {},
          poster_url: null,
          watched_episodes: [],
          episodes: [],
        }];
        changed = true;
      }
    }

    const mainSeasons = seasons.filter((s) => s.season_number >= 1).sort((a, b) => a.season_number - b.season_number);

    // Repair pass: detect overflow (e.g. watched_episodes [1..26] on a 10-episode Season 1)
    let hasOverflow = false;
    let rawMainWatchedPool = 0;
    for (const s of mainSeasons) {
      const maxEp = seasonMaxEpisode(s);
      const watched = Array.isArray(s.watched_episodes) ? s.watched_episodes : [];
      rawMainWatchedPool += watched.length;
      if (maxEp > 0 && (watched.length > maxEp || watched.some((n) => n > maxEp || n < 1))) {
        hasOverflow = true;
      }
    }

    if (hasOverflow) {
      changed = true;
      let pool = Math.max(rawMainWatchedPool, flatProgress);
      for (const s of mainSeasons) {
        const maxEp = seasonMaxEpisode(s);
        // Preserve any valid watched_at_map entries strictly within 1..maxEp
        if (s.watched_at_map && maxEp > 0) {
          const cleanMap = {};
          for (const [k, v] of Object.entries(s.watched_at_map)) {
            const epNum = Number(k);
            if (Number.isFinite(epNum) && epNum >= 1 && epNum <= maxEp) {
              cleanMap[String(epNum)] = v;
            }
          }
          s.watched_at_map = cleanMap;
        }
        s.watched_episodes = [];
      }

      if (status !== "past" && pool > 0) {
        for (const s of mainSeasons) {
          if (pool <= 0) break;
          const maxEp = seasonMaxEpisode(s);
          const aired = airedEpisodeNumbersForSeason(s, todayStr).filter((n) => maxEp === 0 || n <= maxEp);
          const picked = aired.slice(0, pool);
          s.watched_episodes = picked;
          pool -= picked.length;
        }
      }
    }

    // Rule 1 & 2: Auto-tick all aired episodes in main seasons if show is Watched (past)
    // OR if a specific main season already has completed_at set.
    // Never stamp completed_at = today during backfill, and never auto-tick Specials (season 0).
    for (const s of mainSeasons) {
      const maxEp = seasonMaxEpisode(s);
      const pmSeason = pm.seasons?.[String(s.season_number)];
      if (pmSeason?.completed_at && !s.completed_at) {
        s.completed_at = pmSeason.completed_at;
      }
      const seasonCompleted = Boolean(s.completed_at);
      if (status === "past" || seasonCompleted) {
        const aired = airedEpisodeNumbersForSeason(s, todayStr).filter((n) => maxEp === 0 || n <= maxEp);
        if (aired.length) {
          const prevClean = (s.watched_episodes || []).filter((n) => n >= 1 && (maxEp === 0 || n <= maxEp));
          const nextSet = new Set(prevClean);
          for (const epNum of aired) nextSet.add(epNum);
          const nextArr = [...nextSet].sort((a, b) => a - b);
          if (JSON.stringify(nextArr) !== JSON.stringify(s.watched_episodes || [])) {
            s.watched_episodes = nextArr;
            changed = true;
          }
        }
      } else if (maxEp > 0) {
        const clamped = (s.watched_episodes || []).filter((n) => n >= 1 && n <= maxEp);
        if (clamped.length !== (s.watched_episodes || []).length) {
          s.watched_episodes = clamped;
          changed = true;
        }
      }
    }

    // Rule 3: Legacy flat progress (e.g. progress: 12 with empty progress_map)
    // Distribute sequentially across main seasons, strictly clamped to 1..maxEp and aired only.
    const currentMainCount = mainSeasons.reduce((sum, s) => sum + (s.watched_episodes?.length || 0), 0);
    if (status !== "past" && !hasOverflow && flatProgress > currentMainCount && mainSeasons.length) {
      let remaining = flatProgress - currentMainCount;
      for (const s of mainSeasons) {
        if (remaining <= 0) break;
        const maxEp = seasonMaxEpisode(s);
        const aired = airedEpisodeNumbersForSeason(s, todayStr).filter((n) => maxEp === 0 || n <= maxEp);
        if (!aired.length) continue;
        const set = new Set(s.watched_episodes || []);
        for (const epNum of aired) {
          if (remaining <= 0) break;
          if (!set.has(epNum)) {
            set.add(epNum);
            remaining -= 1;
            changed = true;
          }
        }
        s.watched_episodes = [...set].sort((a, b) => a - b);
      }
    }

    // Pass stripped progress_map watched arrays if overflow was repaired so old [1..26] cannot union back in
    const syncPm = hasOverflow
      ? { seasons: {}, specials: pm.specials || [], episode_notes: normalizeEpisodeNotes(pm.episode_notes) }
      : pm;
    const synced = syncSeasonsAndProgressMap(seasons, syncPm);
    return {
      seasons: synced.seasons,
      progressMap: synced.progressMap,
      episodesWatched: synced.episodesWatched,
      changed,
    };
  }

  function normalizeItem(raw = {}) {
    const cat = categoryFor(raw.category) || categoryForMediaType(raw.media_type) || cats[0];
    const mediaType = raw.media_type || CATEGORY_TO_MEDIA_TYPE[cat.slug] || cat.slug;
    const createdAt = raw.created_at || raw.added_at || new Date().toISOString();
    const updatedAt = raw.updated_at || createdAt;
    const overview = raw.overview ?? raw.metadata?.description ?? "";
    const status = normalizeStatus(raw.status);
    const isEpisodic = mediaType === "tv" || mediaType === "anime" || Array.isArray(raw.seasons) || Boolean(raw.progress_map);
    const { seasons, progressMap, episodesWatched } = isEpisodic
      ? syncSeasonsAndProgressMap(raw.seasons, raw.progress_map)
      : { seasons: [], progressMap: { seasons: {}, specials: [], episode_notes: {} }, episodesWatched: 0 };
    const mainSeasonRows = seasons.filter((s) => s.season_number >= 1);
    const genres = toStringArray(raw.genres ?? raw.metadata?.genres);
    const creators = toStringArray(raw.creators ?? raw.metadata?.creators);
    const totalUnits = raw.total_units !== undefined
      ? parseIntOrNull(raw.total_units)
      : parseIntOrNull(String(raw.metadata?.total_units || "").match(/\d+/)?.[0]);
    const totalSeasons = isEpisodic
      ? (parseIntOrNull(raw.total_seasons) ?? (mainSeasonRows.length || null))
      : null;
    const computedEpTotal = isEpisodic
      ? mainSeasonRows.reduce((sum, s) => sum + Math.max(Number(s.episode_count || 0), Array.isArray(s.episodes) ? s.episodes.length : 0), 0)
      : 0;
    const totalEpisodes = isEpisodic
      ? (parseIntOrNull(raw.total_episodes) ?? (computedEpTotal || totalUnits || null))
      : null;
    const unitLabel = raw.unit_label || window.ArchiveConfigHelpers.archetypeFor(cat.slug)?.unitLabel || null;
    const externalIds = (raw.external_ids && typeof raw.external_ids === "object")
      ? raw.external_ids
      : (raw.metadata?.external_ids && typeof raw.metadata.external_ids === "object")
      ? raw.metadata.external_ids
      : {};

    const isYouTube = raw.source === "youtube" || mediaType === "video" || mediaType === "youtube_short" || cat.slug === "youtube" || /youtu\.?be/i.test(raw.source_url || "");
    const defaultAspect = isYouTube
      ? (/\/shorts\//i.test(raw.source_url || "") || mediaType === "youtube_short" ? "portrait" : "landscape")
      : (["music", "podcasts", "podcast", "boardgame", "boardgames"].includes(mediaType) || ["music", "podcasts", "boardgames"].includes(cat.slug))
      ? "square"
      : "portrait";
    const aspectHint = ["landscape", "portrait", "square"].includes(raw.aspect_hint)
      ? raw.aspect_hint
      : defaultAspect;
    const sourceUrl = raw.source_url || raw.metadata?.source_url || "";
    const rawProgress = parseIntOrNull(raw.progress) ?? 0;
    const derivedEpisodesWatched = isEpisodic ? Math.max(episodesWatched, 0) : 0;

    return {
      id: raw.id || makeId("item"),
      user_id: raw.user_id || userId(),
      category: raw.category || cat.slug,
      slug: raw.slug || slugify(raw.title || "") || makeId("slug"),
      source: raw.source || raw.metadata?.source || (raw.is_manual ? "manual" : "manual"),
      external_id: raw.external_id !== undefined && raw.external_id !== null ? String(raw.external_id) : "",
      media_type: mediaType,
      aspect_hint: aspectHint,
      source_url: sourceUrl ? String(sourceUrl).trim() : "",
      title: String(raw.title || "").trim(),
      original_title: raw.original_title || null,
      release_date: raw.release_date || raw.metadata?.release_date || null,
      year: raw.year !== undefined && raw.year !== null && raw.year !== "" ? String(raw.year) : "",
      overview: overview ? String(overview) : "",
      genres,
      creators,
      poster_url: normalizePosterUrl(raw.poster_url || ""),
      poster_drive_id: raw.poster_drive_id || null,
      poster_custom: Boolean(raw.poster_custom),
      external_ids: externalIds,
      is_manual: Boolean(raw.is_manual || raw.source === "manual"),
      status,
      score: parseScore(raw.score),
      progress: rawProgress,
      total_units: totalUnits,
      total_seasons: totalSeasons,
      total_episodes: totalEpisodes,
      unit_label: unitLabel,
      repeats: parseIntOrNull(raw.repeats) ?? 0,
      started_at: raw.started_at || null,
      completed_at: raw.completed_at || raw.finished_at || null,
      last_watched_at: raw.last_watched_at || null,
      watched_dates: Array.isArray(raw.watched_dates)
        ? [...new Set(raw.watched_dates.map((d) => String(d || "").trim()).filter(Boolean))]
        : [],
      notes: raw.notes ?? raw.note ?? "",
      list_ids: Array.isArray(raw.list_ids) ? [...new Set(raw.list_ids.filter(Boolean))] : [],
      seasons,
      progress_map: progressMap,
      derived: {
        ...(raw.derived && typeof raw.derived === "object" ? raw.derived : {}),
        episodes_watched: derivedEpisodesWatched,
      },
      metadata: {
        ...(raw.metadata || {}),
        description: overview ? String(overview) : "",
        genres,
        creators,
        external_ids: externalIds,
        source_url: sourceUrl ? String(sourceUrl).trim() : "",
      },
      added_at: createdAt,
      created_at: createdAt,
      updated_at: updatedAt,
      drive: raw.drive && typeof raw.drive === "object" ? {
        folder_id: raw.drive.folder_id || null,
        folder_name: raw.drive.folder_name || null,
        metadata_file_id: raw.drive.metadata_file_id || null,
        poster_file_id: raw.drive.poster_file_id || null,
        archived_at: raw.drive.archived_at || null,
      } : null,
    };
  }

  // ---------------- IndexedDB v3 with localStorage fallback ----------------
  let dbPromise = null;

  function openDb() {
    if (window.ArchiveDrive?.openDb) return window.ArchiveDrive.openDb();
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_ITEMS)) db.createObjectStore(STORE_ITEMS, { keyPath: "id" });
          if (!db.objectStoreNames.contains(STORE_LOGS)) db.createObjectStore(STORE_LOGS, { keyPath: "id" });
          if (!db.objectStoreNames.contains(STORE_LISTS)) db.createObjectStore(STORE_LISTS, { keyPath: "id" });
          if (!db.objectStoreNames.contains(STORE_HISTORY)) db.createObjectStore(STORE_HISTORY, { keyPath: "id" });
          if (!db.objectStoreNames.contains(STORE_POSTERS)) db.createObjectStore(STORE_POSTERS, { keyPath: "fileId" });
          if (!db.objectStoreNames.contains(STORE_FILE_BLOBS)) db.createObjectStore(STORE_FILE_BLOBS, { keyPath: "id" });
          if (!db.objectStoreNames.contains(STORE_VAULT_QUEUE)) db.createObjectStore(STORE_VAULT_QUEUE, { keyPath: "id" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  function lsRead(key, fallback = []) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function lsWrite(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  async function idbGetAll(storeName) {
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(storeName)) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function idbPut(storeName, record) {
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(storeName)) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        const req = tx.objectStore(storeName).put(record);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function idbPutMany(storeName, records) {
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(storeName)) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        const store = tx.objectStore(storeName);
        records.forEach((rec) => store.put(rec));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function idbDelete(storeName, key) {
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(storeName)) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        const req = tx.objectStore(storeName).delete(key);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function storeGetAll(storeName, lsKey) {
    const fromIdb = await idbGetAll(storeName);
    if (Array.isArray(fromIdb)) return fromIdb;
    return lsRead(lsKey, []);
  }

  async function storePut(storeName, lsKey, record) {
    const ok = await idbPut(storeName, record);
    if (!ok) {
      const list = lsRead(lsKey, []);
      const idx = list.findIndex((r) => r.id === record.id);
      if (idx === -1) list.push(record);
      else list[idx] = record;
      if (!lsWrite(lsKey, list)) return false;
    }
    return true;
  }

  async function storePutMany(storeName, lsKey, records) {
    if (!records.length) return true;
    const ok = await idbPutMany(storeName, records);
    if (!ok) {
      const existing = lsRead(lsKey, []);
      const map = new Map(existing.map((r) => [r.id, r]));
      records.forEach((r) => map.set(r.id, r));
      if (!lsWrite(lsKey, [...map.values()])) return false;
    }
    return true;
  }

  async function storeDelete(storeName, lsKey, id) {
    await idbDelete(storeName, id);
    const list = lsRead(lsKey, []);
    if (list.length) {
      lsWrite(lsKey, list.filter((r) => r.id !== id));
    }
    return true;
  }

  // ---------------- Sync state machine ----------------
  const syncListeners = new Set();
  let syncState = "offline";
  let syncMessage = "Local only";
  let lastSyncedAt = (() => {
    try { return localStorage.getItem(LS_LAST_SYNC_KEY) || null; } catch { return null; }
  })();
  let dirty = (() => {
    try { return localStorage.getItem(LS_DIRTY_KEY) === "1"; } catch { return false; }
  })();
  let pushTimer = null;
  let activeSyncPromise = null;

  function setDirty(flag) {
    dirty = Boolean(flag);
    try {
      if (dirty) localStorage.setItem(LS_DIRTY_KEY, "1");
      else localStorage.removeItem(LS_DIRTY_KEY);
    } catch {}
  }

  function setSyncState(nextState, message = "") {
    syncState = nextState;
    syncMessage = message;
    const payload = { state: syncState, message: syncMessage, lastSyncedAt, dirty };
    syncListeners.forEach((fn) => {
      try { fn(payload); } catch {}
    });
    try {
      window.dispatchEvent(new CustomEvent("archive:sync-state", { detail: payload }));
    } catch {}
  }

  function getSyncState() {
    return { state: syncState, message: syncMessage, lastSyncedAt, dirty };
  }

  function onSyncStateChange(fn) {
    if (typeof fn !== "function") return () => {};
    syncListeners.add(fn);
    try { fn(getSyncState()); } catch {}
    return () => syncListeners.delete(fn);
  }

  function getDeletedMap(lsKey) {
    return lsRead(lsKey, {});
  }

  function markDeleted(lsKey, id) {
    const map = getDeletedMap(lsKey);
    if (map && typeof map === "object") {
      map[id] = Date.now();
      lsWrite(lsKey, map);
    }
  }

  function clearDeleted(lsKey, id) {
    const map = getDeletedMap(lsKey);
    if (map && map[id]) {
      delete map[id];
      lsWrite(lsKey, map);
    }
  }

  // ---------------- Poster Blob -> ObjectURL cache ----------------
  const objectUrlCache = new Map();

  function getPosterObjectUrlSync(item) {
    if (!item) return "";
    if (item.poster_drive_id && objectUrlCache.has(item.poster_drive_id)) {
      return objectUrlCache.get(item.poster_drive_id);
    }
    return normalizePosterUrl(item.poster_url || "");
  }

  async function resolvePosterUrl(item) {
    if (!item) return "";
    const driveId = item.poster_drive_id;
    const fallback = normalizePosterUrl(item.poster_url || "");
    if (!driveId) return fallback;
    if (objectUrlCache.has(driveId)) return objectUrlCache.get(driveId);

    if (window.ArchiveDrive) {
      try {
        const cached = await window.ArchiveDrive.getCachedPosterBlob(driveId);
        if (cached) {
          const url = URL.createObjectURL(cached);
          objectUrlCache.set(driveId, url);
          return url;
        }
        if (window.ArchiveDrive.hasToken() && !driveId.startsWith("local-")) {
          const downloaded = await window.ArchiveDrive.downloadPosterBlob(driveId);
          if (downloaded) {
            const url = URL.createObjectURL(downloaded);
            objectUrlCache.set(driveId, url);
            return url;
          }
        }
      } catch (err) {
        if (err?.code === "NEEDS_REAUTH") setSyncState("needs_reauth", "");
      }
    }
    return fallback;
  }

  function renderMonochromePlaceholder(img) {
    const parent = img.parentElement;
    if (!parent) return;
    const title = img.dataset.posterTitle || img.getAttribute("aria-label") || "";
    const isBento = Boolean(img.closest(".bento-tile"));
    img.remove();
    if (isBento) {
      const icon = document.createElement("span");
      icon.className = "material-symbols-outlined text-3xl text-surface-variant";
      icon.textContent = "image";
      parent.appendChild(icon);
      return;
    }
    const box = document.createElement("div");
    box.className = "poster-placeholder";
    const span = document.createElement("span");
    span.textContent = title || "UNTITLED";
    box.appendChild(span);
    parent.appendChild(box);
  }

  function attachPosterFallback(img) {
    if (!img || img.dataset.fallbackWired === "1") return;
    img.dataset.fallbackWired = "1";
    img.setAttribute("referrerpolicy", "no-referrer");
    if (!img.getAttribute("loading")) img.setAttribute("loading", "lazy");

    const swapToYtMq = () => {
      const current = img.currentSrc || img.getAttribute("src") || "";
      const match = current.match(/^https:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/([A-Za-z0-9_-]{11})\/(?:maxresdefault|hqdefault|sddefault)\.jpg(\?.*)?$/i);
      if (match && !img.dataset.ytMqRetried) {
        img.dataset.ytMqRetried = "1";
        img.src = `https://i.ytimg.com/vi/${match[1]}/mqdefault.jpg${match[2] || ""}`;
        return true;
      }
      return false;
    };

    img.addEventListener("load", () => {
      const current = img.currentSrc || img.getAttribute("src") || "";
      if (/maxresdefault\.jpg/i.test(current) && img.naturalWidth > 0 && img.naturalWidth <= 120 && img.naturalHeight <= 90) {
        swapToYtMq();
      }
    });

    img.addEventListener("error", () => {
      const current = img.currentSrc || img.getAttribute("src") || "";
      if (swapToYtMq()) return;
      if (!img.dataset.simklRetried && /simkl\.in\/posters\/.+_m\.jpg(\?.*)?$/i.test(current)) {
        img.dataset.simklRetried = "1";
        img.src = current.replace(/_m\.jpg(\?.*)?$/i, "_ca.jpg$1");
        return;
      }
      const fallbackUrl = normalizePosterUrl(img.dataset.posterFallback || "");
      if (fallbackUrl && fallbackUrl !== current && !img.dataset.fallbackTried) {
        img.dataset.fallbackTried = "1";
        img.src = fallbackUrl;
        return;
      }
      renderMonochromePlaceholder(img);
    });
  }

  function hydratePostersIn(rootEl = document) {
    const imgs = rootEl.querySelectorAll("img[data-poster-drive-id], img[data-poster-fallback]");
    imgs.forEach(async (img) => {
      attachPosterFallback(img);
      const driveId = img.dataset.posterDriveId;
      if (!driveId) {
        const rawSrc = img.getAttribute("src") || img.dataset.posterFallback || "";
        const norm = normalizePosterUrl(rawSrc);
        if (norm && norm !== img.getAttribute("src")) img.src = norm;
        return;
      }
      if (objectUrlCache.has(driveId)) {
        img.src = objectUrlCache.get(driveId);
        return;
      }
      const fallback = normalizePosterUrl(img.dataset.posterFallback || "");
      const resolved = await resolvePosterUrl({ poster_drive_id: driveId, poster_url: fallback });
      if (resolved && img.isConnected) img.src = resolved;
    });
  }

  async function archiveRemotePoster(itemId) {
    try {
      const all = await readAllItems();
      const item = all.find((i) => i.id === itemId);
      if (!item || !item.poster_url || item.poster_drive_id || item.poster_custom) return;
      if (!/^https:\/\//i.test(item.poster_url)) return;
      if (!window.ArchiveDrive || !window.ArchiveDrive.hasToken()) return;

      const proxyUrl = `${cfg.PROXY_IMAGE_ENDPOINT}?url=${encodeURIComponent(item.poster_url)}`;
      const res = await fetch(proxyUrl);
      if (!res.ok) return;
      const rawBlob = await res.blob();
      const webpBlob = await window.ArchiveDrive.compressToWebP(rawBlob, 600, 0.82);

      const safeName = `${slugify(item.title) || item.id}-${Date.now()}.webp`;
      const uploaded = await window.ArchiveDrive.uploadPoster(webpBlob, safeName);
      if (!uploaded?.fileId) return;

      await window.ArchiveDrive.putCachedPosterBlob(uploaded.fileId, webpBlob);
      objectUrlCache.set(uploaded.fileId, URL.createObjectURL(webpBlob));

      const freshAll = await readAllItems();
      const freshItem = freshAll.find((i) => i.id === itemId);
      if (!freshItem || freshItem.poster_custom) return;

      const updated = normalizeItem({
        ...freshItem,
        poster_drive_id: uploaded.fileId,
        poster_custom: false,
        updated_at: new Date().toISOString(),
      });
      await storePut(STORE_ITEMS, LS_ITEMS_KEY, updated);
      schedulePush();
      hydratePostersIn(document);
    } catch (err) {
      if (err?.code === "NEEDS_REAUTH") setSyncState("needs_reauth", "");
    }
  }

  // ---------------- Core local reads/writes ----------------
  let initPromise = null;

  async function ensureInitialized() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      try {
        localStorage.setItem(LS_INIT_KEY, "1");
      } catch {}
      // Trigger non-blocking background Drive sync after initial local setup
      setTimeout(() => {
        syncWithDrive().catch(() => {});
      }, 0);
    })();
    return initPromise;
  }

  async function readAllItems() {
    await ensureInitialized();
    const raw = await storeGetAll(STORE_ITEMS, LS_ITEMS_KEY);
    return raw.map(normalizeItem);
  }

  async function readAllLogs() {
    await ensureInitialized();
    return storeGetAll(STORE_LOGS, LS_LOGS_KEY);
  }

  async function readAllLists() {
    await ensureInitialized();
    const lists = await storeGetAll(STORE_LISTS, LS_LISTS_KEY);
    return lists.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  }

  async function readAllHistory() {
    await ensureInitialized();
    const history = await storeGetAll(STORE_HISTORY, LS_HISTORY_KEY);
    return history.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
  }

  async function recordHistory(item, action, details = "") {
    if (!item) return null;
    const entry = {
      id: makeId("hist"),
      item_id: item.id,
      item_title: item.title || "Untitled",
      media_type: item.media_type || item.category || "",
      action,
      details,
      timestamp: new Date().toISOString(),
    };
    await storePut(STORE_HISTORY, LS_HISTORY_KEY, entry);
    return entry;
  }

  // ---------------- Drive sync & merge ----------------
  function mergeByUpdatedAt(localArr, remoteArr, deletedMap = {}, normalizer = (x) => x) {
    const map = new Map();
    const safeDeleted = deletedMap && typeof deletedMap === "object" ? deletedMap : {};

    for (const r of remoteArr || []) {
      if (!r?.id) continue;
      if (safeDeleted[r.id]) {
        const remoteTs = new Date(r.updated_at || r.created_at || 0).getTime();
        if (safeDeleted[r.id] >= remoteTs) continue;
      }
      map.set(r.id, normalizer(r));
    }

    let localNewer = false;
    for (const l of localArr || []) {
      if (!l?.id) continue;
      const norm = normalizer(l);
      const existing = map.get(norm.id);
      if (!existing) {
        map.set(norm.id, norm);
        localNewer = true;
      } else {
        const lt = new Date(norm.updated_at || norm.created_at || 0).getTime();
        const rt = new Date(existing.updated_at || existing.created_at || 0).getTime();
        if (lt > rt) {
          map.set(norm.id, norm);
          localNewer = true;
        }
      }
    }

    return { merged: [...map.values()], localNewer };
  }

  function mergeHistory(localArr, remoteArr) {
    const map = new Map();
    for (const h of remoteArr || []) {
      if (h?.id) map.set(h.id, h);
    }
    let localAdded = false;
    for (const h of localArr || []) {
      if (h?.id && !map.has(h.id)) {
        map.set(h.id, h);
        localAdded = true;
      }
    }
    const merged = [...map.values()].sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
    return { merged, localAdded };
  }

  function getIntegrations() {
    const raw = lsRead(LS_INTEGRATIONS_KEY, {});
    return (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
  }

  function saveIntegrationsLocal(obj) {
    lsWrite(LS_INTEGRATIONS_KEY, (obj && typeof obj === "object") ? obj : {});
  }

  function setIntegration(key, value) {
    const current = getIntegrations();
    const updated = {
      ...current,
      [key]: {
        ...(current[key] || {}),
        ...value,
        updated_at: new Date().toISOString(),
      },
    };
    saveIntegrationsLocal(updated);
    schedulePush();
    return updated[key];
  }

  function clearIntegration(key) {
    const current = getIntegrations();
    delete current[key];
    saveIntegrationsLocal(current);
    schedulePush();
  }

  function mergeIntegrations(localObj, remoteObj) {
    const merged = { ...(remoteObj && typeof remoteObj === "object" ? remoteObj : {}) };
    let localNewer = false;
    for (const [k, lVal] of Object.entries(localObj || {})) {
      if (!lVal || typeof lVal !== "object") continue;
      const rVal = merged[k];
      if (!rVal) {
        merged[k] = lVal;
        localNewer = true;
      } else {
        const lt = new Date(lVal.updated_at || lVal.last_sync_at || lVal.connected_at || 0).getTime();
        const rt = new Date(rVal.updated_at || rVal.last_sync_at || rVal.connected_at || 0).getTime();
        if (lt > rt) {
          merged[k] = {
            ...rVal,
            ...lVal,
            access_token: lVal.access_token || rVal.access_token || "",
            refresh_token: lVal.refresh_token || rVal.refresh_token || "",
            username: lVal.username || rVal.username || "",
            connected_at: lVal.connected_at || rVal.connected_at || null,
          };
          localNewer = true;
        } else {
          const restoredToken = !rVal.access_token && lVal.access_token;
          merged[k] = {
            ...lVal,
            ...rVal,
            access_token: rVal.access_token || lVal.access_token || "",
            refresh_token: rVal.refresh_token || lVal.refresh_token || "",
            username: rVal.username || lVal.username || "",
            connected_at: rVal.connected_at || lVal.connected_at || null,
          };
          if (restoredToken) localNewer = true;
        }
      }
    }
    return { merged, localNewer };
  }

  function mergeLogs(localArr, remoteArr, deletedMap = {}) {
    const map = new Map();
    const normLog = (l) => {
      if (!l?.id) return null;
      const text = l.text !== undefined ? String(l.text) : String(l.note || "");
      const atts = Array.isArray(l.attachments)
        ? l.attachments.map((a) => ({
            id: a.id,
            name: a.name || "file",
            mime: a.mime || "application/octet-stream",
            size: Number(a.size || 0),
            drive_file_id: a.drive_file_id || null,
            sync_state: a.drive_file_id ? "synced" : (a.sync_state || "pending"),
          }))
        : [];
      return {
        ...l,
        text,
        note: text,
        attachments: atts,
      };
    };

    const mergeAttachments = (localAtts = [], remoteAtts = []) => {
      const attMap = new Map();
      for (const a of remoteAtts) {
        if (a?.id) attMap.set(a.id, a);
      }
      for (const a of localAtts) {
        if (!a?.id) continue;
        const prev = attMap.get(a.id);
        if (!prev) {
          attMap.set(a.id, a);
        } else {
          attMap.set(a.id, {
            ...prev,
            ...a,
            drive_file_id: a.drive_file_id || prev.drive_file_id || null,
            sync_state: (a.drive_file_id || prev.drive_file_id) ? "synced" : (a.sync_state || prev.sync_state || "pending"),
          });
        }
      }
      return [...attMap.values()];
    };

    for (const r of remoteArr || []) {
      if (!r?.id || deletedMap[r.id]) continue;
      map.set(r.id, normLog(r));
    }
    let localNewer = false;
    for (const l of localArr || []) {
      if (!l?.id || deletedMap[l.id]) continue;
      const nl = normLog(l);
      const ex = map.get(nl.id);
      if (!ex) {
        map.set(nl.id, nl);
        localNewer = true;
      } else {
        const lt = new Date(nl.updated_at || nl.created_at || 0).getTime();
        const rt = new Date(ex.updated_at || ex.created_at || 0).getTime();
        const mergedAtts = mergeAttachments(nl.attachments, ex.attachments);
        if (lt > rt || mergedAtts.length !== ex.attachments.length || mergedAtts.some((a, i) => a.drive_file_id !== ex.attachments[i]?.drive_file_id)) {
          map.set(nl.id, { ...(lt >= rt ? nl : ex), attachments: mergedAtts });
          localNewer = true;
        }
      }
    }
    return {
      merged: [...map.values()].sort((a, b) => new Date(b.created_at || b.log_date || 0) - new Date(a.created_at || a.log_date || 0)),
      localNewer,
    };
  }

  async function buildDatabaseObject() {
    const [items, logs, lists, history] = await Promise.all([
      readAllItems(),
      readAllLogs(),
      readAllLists(),
      readAllHistory(),
    ]);
    return {
      version: 1,
      updated_at: new Date().toISOString(),
      vault: window.ArchiveDrive?.getVaultPointers?.() || { root_folder_id: null, category_folders: {} },
      items,
      logs,
      lists,
      history,
      integrations: getIntegrations(),
    };
  }

  function schedulePush() {
    setDirty(true);
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      pushNow().catch(() => {});
    }, PUSH_DEBOUNCE_MS);
  }

  async function pushNow() {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncState("offline", "");
      return { ok: false, state: "offline" };
    }
    if (!window.ArchiveDrive || !window.ArchiveDrive.hasToken()) {
      setSyncState("needs_reauth", "");
      return { ok: false, state: "needs_reauth" };
    }

    setSyncState("syncing", "");
    try {
      const db = await buildDatabaseObject();
      await window.ArchiveDrive.pushDatabase(db);
      setDirty(false);
      lastSyncedAt = new Date().toISOString();
      try { localStorage.setItem(LS_LAST_SYNC_KEY, lastSyncedAt); } catch {}
      setSyncState("synced", "");
      return { ok: true, state: "synced" };
    } catch (err) {
      if (err?.code === "NEEDS_REAUTH") {
        setSyncState("needs_reauth", "");
        return { ok: false, state: "needs_reauth" };
      }
      if (err?.code === "OFFLINE") {
        setSyncState("offline", "");
        return { ok: false, state: "offline" };
      }
      setSyncState("offline", "");
      return { ok: false, error: err?.message || String(err) };
    }
  }

  async function syncWithDrive() {
    if (activeSyncPromise) return activeSyncPromise;

    activeSyncPromise = (async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncState("offline", "");
        return { ok: false, state: "offline" };
      }
      if (!window.ArchiveDrive || !window.ArchiveDrive.hasToken()) {
        setSyncState("needs_reauth", "");
        return { ok: false, state: "needs_reauth" };
      }

      setSyncState("syncing", "");
      try {
        const remote = await window.ArchiveDrive.pullDatabase();
        const [localItems, localLogs, localLists, localHistory] = await Promise.all([
          storeGetAll(STORE_ITEMS, LS_ITEMS_KEY),
          storeGetAll(STORE_LOGS, LS_LOGS_KEY),
          storeGetAll(STORE_LISTS, LS_LISTS_KEY),
          storeGetAll(STORE_HISTORY, LS_HISTORY_KEY),
        ]);
        const localIntegrations = getIntegrations();

        if (!remote) {
          // Brand new vault: upload whatever exists locally
          const db = {
            version: 1,
            updated_at: new Date().toISOString(),
            vault: window.ArchiveDrive?.getVaultPointers?.() || { root_folder_id: null, category_folders: {} },
            items: localItems.map(normalizeItem),
            logs: localLogs,
            lists: localLists,
            history: localHistory,
            integrations: localIntegrations,
          };
          await window.ArchiveDrive.pushDatabase(db);
          setDirty(false);
          lastSyncedAt = new Date().toISOString();
          try { localStorage.setItem(LS_LAST_SYNC_KEY, lastSyncedAt); } catch {}
          setSyncState("synced", "");
          window.ArchiveVault?.kick?.();
          return { ok: true, state: "synced", updated: false };
        }

        if (remote.vault) {
          window.ArchiveDrive?.rememberVaultPointers?.(remote.vault);
        }

        const itemsMerge = mergeByUpdatedAt(localItems, remote.items, getDeletedMap(LS_DELETED_ITEMS_KEY), normalizeItem);
        const logsMerge = mergeLogs(localLogs, remote.logs, getDeletedMap(LS_DELETED_LOGS_KEY));
        const listsMerge = mergeByUpdatedAt(localLists, remote.lists, getDeletedMap(LS_DELETED_LISTS_KEY));
        const historyMerge = mergeHistory(localHistory, remote.history);
        const integrationsMerge = mergeIntegrations(localIntegrations, remote.integrations);

        await Promise.all([
          storePutMany(STORE_ITEMS, LS_ITEMS_KEY, itemsMerge.merged),
          storePutMany(STORE_LOGS, LS_LOGS_KEY, logsMerge.merged),
          storePutMany(STORE_LISTS, LS_LISTS_KEY, listsMerge.merged),
          storePutMany(STORE_HISTORY, LS_HISTORY_KEY, historyMerge.merged),
        ]);
        saveIntegrationsLocal(integrationsMerge.merged);

        const needsPush = dirty || itemsMerge.localNewer || logsMerge.localNewer || listsMerge.localNewer || historyMerge.localAdded || integrationsMerge.localNewer;
        if (needsPush) {
          await window.ArchiveDrive.pushDatabase({
            version: 1,
            updated_at: new Date().toISOString(),
            vault: window.ArchiveDrive?.getVaultPointers?.() || remote.vault || { root_folder_id: null, category_folders: {} },
            items: itemsMerge.merged,
            logs: logsMerge.merged,
            lists: listsMerge.merged,
            history: historyMerge.merged,
            integrations: integrationsMerge.merged,
          });
        }

        setDirty(false);
        lastSyncedAt = new Date().toISOString();
        try { localStorage.setItem(LS_LAST_SYNC_KEY, lastSyncedAt); } catch {}
        setSyncState("synced", "");
        try {
          window.dispatchEvent(new CustomEvent("archive:data-synced"));
        } catch {}
        window.ArchiveVault?.kick?.();
        return { ok: true, state: "synced", updated: true };
      } catch (err) {
        if (err?.code === "NEEDS_REAUTH") {
          setSyncState("needs_reauth", "");
          return { ok: false, state: "needs_reauth" };
        }
        if (err?.code === "OFFLINE") {
          setSyncState("offline", "");
          return { ok: false, state: "offline" };
        }
        setSyncState("offline", "");
        return { ok: false, error: err?.message || String(err) };
      } finally {
        activeSyncPromise = null;
      }
    })();

    return activeSyncPromise;
  }

  async function reconnectDrive() {
    const res = await window.ArchiveAuth.signInWithGoogle();
    if (!res.ok) return res;
    if (res.redirecting) return res;
    return await syncWithDrive();
  }

  // Listen to browser online/offline transitions
  if (typeof window !== "undefined") {
    window.addEventListener("online", () => {
      syncWithDrive().catch(() => {});
    });
    window.addEventListener("offline", () => {
      setSyncState("offline", "");
    });
  }

  // ---------------- Public CRUD API ----------------

  async function fetchCounts() {
    const items = await readAllItems();
    const counts = {};
    cats.forEach((c) => (counts[c.slug] = 0));
    items.forEach((row) => {
      counts[row.category] = (counts[row.category] || 0) + 1;
    });
    return counts;
  }

  async function fetchItems(slug, { sort = "recent", status = null, listId = null } = {}) {
    const all = await readAllItems();
    let list = slug ? all.filter((item) => item.category === slug) : all.slice();
    if (status) {
      const normalizedFilter = normalizeStatus(status);
      list = list.filter((item) => normalizeStatus(item.status) === normalizedFilter);
    }
    if (listId) {
      list = list.filter((item) => Array.isArray(item.list_ids) && item.list_ids.includes(listId));
    }
    if (sort === "recent") {
      list.sort((a, b) => new Date(b.updated_at || b.added_at || 0) - new Date(a.updated_at || a.added_at || 0));
    } else if (sort === "score") {
      list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    } else {
      list.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
    }
    return list;
  }

  async function fetchChronological(limit = 40) {
    const all = await readAllItems();
    const experienced = all.filter((item) => {
      const st = normalizeStatus(item.status);
      return st === "past" || st === "present";
    });
    const pool = experienced.length ? experienced : all.slice();
    return pool
      .sort((a, b) => experienceTimestampMs(b) - experienceTimestampMs(a))
      .slice(0, limit);
  }

  async function fetchItemBySlug(category, itemSlug) {
    const all = await readAllItems();
    return all.find((i) => i.category === category && i.slug === itemSlug) || null;
  }

  async function fetchItemById(id) {
    const all = await readAllItems();
    return all.find((i) => i.id === id) || null;
  }

  async function fetchLogs(itemId) {
    const logs = await readAllLogs();
    return logs
      .filter((l) => l.item_id === itemId)
      .sort((a, b) => new Date(b.log_date || b.created_at || 0) - new Date(a.log_date || a.created_at || 0));
  }

  async function fetchHistory(itemId = null, limit = 100) {
    const all = await readAllHistory();
    const filtered = itemId ? all.filter((h) => h.item_id === itemId) : all;
    return filtered.slice(0, limit);
  }

  function buildLegacyExtra(item) {
    const extra = {};
    if (item.source) extra.source = item.source;
    if (item.creators && item.creators.length) extra.creators = item.creators;
    if (item.genres && item.genres.length) extra.genres = item.genres;
    if (item.total_units != null) {
      extra.total_units = item.unit_label ? `${item.total_units} ${item.unit_label}` : item.total_units;
    }
    if (item.release_date) extra.release_date = item.release_date;
    if (item.external_ids && Object.keys(item.external_ids).length) {
      extra.external_ids = item.external_ids;
    }
    return Object.keys(extra).length ? extra : null;
  }

  function isYouTubeInput(val) {
    return /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\//i.test(String(val || "").trim());
  }

  async function fetchMetadata(category, query, url = "") {
    const searchQuery = (query || url || "").trim();
    const ytDetected = isYouTubeInput(searchQuery) || isYouTubeInput(url);
    const mediaType = ytDetected ? "video" : CATEGORY_TO_MEDIA_TYPE[category];
    if (!searchQuery || !mediaType) return { found: false, results: [], candidates: [] };

    try {
      const endpoint = `${cfg.FETCH_METADATA_ENDPOINT}?action=search&type=${encodeURIComponent(mediaType)}&q=${encodeURIComponent(searchQuery)}`;
      const res = await fetch(endpoint);
      if (!res.ok) return { found: false, results: [], candidates: [] };
      const data = await res.json();
      const results = Array.isArray(data?.results) ? data.results : [];
      return {
        found: results.length > 0,
        results,
        source: data?.source || null,
        warning: data?.warning || null,
        detected_category: ytDetected ? "youtube" : category,
        candidates: results.map((r) => ({
          title: r.title,
          year: r.year ? String(r.year) : "",
          description: r.overview || "",
          poster_url: r.poster_url || "",
          extra: buildLegacyExtra(r),
          _normalized: r,
        })),
      };
    } catch (e) {
      console.warn("[Archive] Metadata fetch failed:", e);
      return { found: false, results: [], candidates: [] };
    }
  }

  async function fetchMetadataDetails(source, mediaType, id) {
    try {
      const endpoint = `${cfg.FETCH_METADATA_ENDPOINT}?action=details&source=${encodeURIComponent(source)}&type=${encodeURIComponent(mediaType)}&id=${encodeURIComponent(id)}`;
      const res = await fetch(endpoint);
      return res.ok ? await res.json() : { result: null };
    } catch (e) {
      console.warn("[Archive] Metadata details failed:", e);
      return { result: null };
    }
  }

  async function fetchSeasonEpisodes(tmdbTvId, seasonNumber) {
    try {
      const endpoint = `${cfg.FETCH_METADATA_ENDPOINT}?action=season&id=${encodeURIComponent(tmdbTvId)}&season=${encodeURIComponent(seasonNumber)}`;
      const res = await fetch(endpoint);
      return res.ok ? await res.json() : { season: null };
    } catch (e) {
      console.warn("[Archive] Season episodes fetch failed:", e);
      return { season: null };
    }
  }

  async function fetchEpisodesFromSimkl(simklId, mediaType = "tv") {
    if (!simklId) return { seasons: [] };
    try {
      const base = cfg.FETCH_EPISODES_ENDPOINT || "/api/fetch-episodes";
      const kind = String(mediaType).toLowerCase() === "anime" ? "anime" : "tv";
      const res = await fetch(`${base}?simkl=${encodeURIComponent(simklId)}&type=${encodeURIComponent(kind)}`);
      return res.ok ? await res.json() : { seasons: [] };
    } catch (e) {
      console.warn("[Archive] Simkl episodes fetch failed:", e);
      return { seasons: [] };
    }
  }

  // Compresses image File/Blob to WebP and uploads to Drive if connected
  async function uploadPoster(file, { itemId = null, replaceDriveId = null, deleteOldCustom = false } = {}) {
    if (!file) return { ok: false, error: "No file selected." };
    try {
      const webpBlob = window.ArchiveDrive
        ? await window.ArchiveDrive.compressToWebP(file, 600, 0.82)
        : file;

      let fileId = null;
      if (window.ArchiveDrive && window.ArchiveDrive.hasToken()) {
        const filename = `${itemId || "poster"}-${Date.now()}.webp`;
        const uploaded = await window.ArchiveDrive.uploadPoster(webpBlob, filename);
        fileId = uploaded.fileId;
        await window.ArchiveDrive.putCachedPosterBlob(fileId, webpBlob);
        if (deleteOldCustom && replaceDriveId && !replaceDriveId.startsWith("local-")) {
          window.ArchiveDrive.deletePoster(replaceDriveId).catch(() => {});
        }
      } else {
        fileId = `local-${itemId || Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        if (window.ArchiveDrive) {
          await window.ArchiveDrive.putCachedPosterBlob(fileId, webpBlob);
        }
        setSyncState("needs_reauth", "");
      }

      const objectUrl = URL.createObjectURL(webpBlob);
      objectUrlCache.set(fileId, objectUrl);
      return { ok: true, fileId, url: objectUrl, poster_drive_id: fileId, poster_custom: true };
    } catch (err) {
      if (err?.code === "NEEDS_REAUTH") setSyncState("needs_reauth", "");
      return { ok: false, error: err?.message || String(err) };
    }
  }

  async function uploadCustomPoster(itemId, file) {
    const existing = await fetchItemById(itemId);
    if (!existing) return { ok: false, error: "Item not found." };

    const res = await uploadPoster(file, {
      itemId,
      replaceDriveId: existing.poster_drive_id,
      deleteOldCustom: Boolean(existing.poster_custom && existing.poster_drive_id),
    });
    if (!res.ok) return res;

    await updateItem(
      itemId,
      { poster_drive_id: res.fileId, poster_custom: true },
      { historyAction: "edited", historyDetails: "Changed custom poster" }
    );
    return res;
  }

  async function addItem(rawItem) {
    const existing = await readAllItems();
    const baseSlug = slugify(rawItem.title || rawItem.slug || "") || makeId("item");
    let uniqueSlug = baseSlug;
    let counter = 2;
    while (existing.some((i) => i.category === rawItem.category && i.slug === uniqueSlug)) {
      uniqueSlug = `${baseSlug}-${counter++}`;
    }

    const now = new Date().toISOString();
    const normalized = normalizeItem({
      ...rawItem,
      id: rawItem.id || makeId("item"),
      slug: uniqueSlug,
      created_at: rawItem.created_at || now,
      added_at: rawItem.added_at || now,
      updated_at: now,
    });
    clearDeleted(LS_DELETED_ITEMS_KEY, normalized.id);

    const ok = await storePut(STORE_ITEMS, LS_ITEMS_KEY, normalized);
    if (!ok) return { ok: false, error: "Local storage write failed." };

    const statusLbl = window.ArchiveConfigHelpers.statusLabel(normalized.status, normalized.media_type || normalized.category);
    await recordHistory(normalized, "added", `Added as ${statusLbl}`);

    schedulePush();

    // Archive remote API poster to Drive as compressed WebP in background
    if (normalized.poster_url && !normalized.poster_drive_id && !normalized.poster_custom) {
      setTimeout(() => {
        archiveRemotePoster(normalized.id).catch(() => {});
      }, 150);
    }

    // For TMDB TV items, enrich seasons automatically in background
    if (normalized.media_type === "tv" && normalized.source === "tmdb" && normalized.external_id && !normalized.seasons.length) {
      setTimeout(() => {
        ensureTvSeasons(normalized.id).catch(() => {});
      }, 150);
    }

    return { ok: true, data: [normalized] };
  }

  async function updateItem(id, patch, options = {}) {
    const all = await readAllItems();
    const existing = all.find((i) => i.id === id);
    if (!existing) return { ok: false, error: "Item not found." };

    let merged = normalizeItem({
      ...existing,
      ...patch,
      id: existing.id,
      slug: existing.slug,
      created_at: existing.created_at,
      added_at: existing.added_at,
      updated_at: new Date().toISOString(),
    });

    // Bidirectional sync: flipping a TV/Anime status to Watched (past) immediately ticks all aired main-season episodes
    const nextStatus = normalizeStatus(patch?.status ?? existing.status);
    const transitionedToPast = patch?.status !== undefined && nextStatus === "past" && normalizeStatus(existing.status) !== "past";
    if (transitionedToPast || options.backfillOnPast) {
      const bf = backfillWatchedEpisodes(merged, localTodayStr());
      if (bf.changed) {
        merged = normalizeItem({
          ...merged,
          seasons: bf.seasons,
          progress_map: bf.progressMap,
          progress: Math.max(merged.progress || 0, bf.episodesWatched),
          derived: { ...(merged.derived || {}), episodes_watched: bf.episodesWatched },
        });
      }
    }

    const ok = await storePut(STORE_ITEMS, LS_ITEMS_KEY, merged);
    if (!ok) return { ok: false, error: "Local storage update failed." };

    // Automatic activity history logging based on diffs
    if (options.historyAction) {
      await recordHistory(merged, options.historyAction, options.historyDetails || "");
    } else if (!options.silent) {
      if (existing.status !== merged.status) {
        const mediaKey = merged.media_type || merged.category;
        const from = window.ArchiveConfigHelpers.statusLabel(existing.status, mediaKey);
        const to = window.ArchiveConfigHelpers.statusLabel(merged.status, mediaKey);
        await recordHistory(merged, "status_changed", `${from} → ${to}`);
      }
      if (existing.score !== merged.score && merged.score !== null) {
        await recordHistory(merged, "rated", `Scored ${merged.score} / 10`);
      }
      if (existing.progress !== merged.progress) {
        const unit = merged.unit_label ? ` ${merged.unit_label}` : "";
        const total = merged.total_units ? ` / ${merged.total_units}` : "";
        await recordHistory(merged, "progress_updated", `Progress ${merged.progress}${total}${unit}`);
      }
      if (existing.repeats !== merged.repeats && merged.repeats > existing.repeats) {
        await recordHistory(merged, "repeated", `Repeat #${merged.repeats}`);
      }
      const metaFieldsChanged =
        existing.title !== merged.title ||
        existing.year !== merged.year ||
        existing.overview !== merged.overview ||
        existing.notes !== merged.notes ||
        JSON.stringify(existing.genres) !== JSON.stringify(merged.genres) ||
        JSON.stringify(existing.creators) !== JSON.stringify(merged.creators) ||
        existing.release_date !== merged.release_date ||
        existing.total_units !== merged.total_units;
      if (metaFieldsChanged) {
        await recordHistory(merged, "edited", "Updated metadata");
      }
    }

    schedulePush();
    if (!options.skipVaultMeta && window.ArchiveVault?.enqueueJob) {
      window.ArchiveVault.enqueueJob({ priority: 1, type: "SYNC_ITEM_METADATA", item_id: id }).catch(() => {});
    }
    return { ok: true, data: [merged] };
  }

  async function updateItemDrivePointers(id, drivePatch) {
    const all = await readAllItems();
    const existing = all.find((i) => i.id === id);
    if (!existing) return { ok: false, error: "Item not found." };
    const nextDrive = {
      ...(existing.drive || {}),
      ...(drivePatch || {}),
    };
    const merged = normalizeItem({
      ...existing,
      drive: nextDrive,
    });
    const ok = await storePut(STORE_ITEMS, LS_ITEMS_KEY, merged);
    if (!ok) return { ok: false, error: "Local storage update failed." };
    setDirty(true);
    return { ok: true, data: [merged] };
  }

  async function deleteItem(id) {
    const existing = await fetchItemById(id);
    if (existing?.poster_drive_id && window.ArchiveDrive && !existing.poster_drive_id.startsWith("local-")) {
      window.ArchiveDrive.deletePoster(existing.poster_drive_id).catch(() => {});
    }
    markDeleted(LS_DELETED_ITEMS_KEY, id);
    await storeDelete(STORE_ITEMS, LS_ITEMS_KEY, id);
    schedulePush();
    return { ok: true };
  }

  function makeThoughtId(prefix = "th") {
    const rand = Math.random().toString(36).slice(2, 6);
    return `${prefix}_${Math.floor(Date.now() / 1000)}_${rand}`;
  }

  async function addThought(itemId, { text = "", files = [], log_date = null, episode_no = null, page_no = null } = {}) {
    const cleanText = String(text || "").trim();
    const fileList = Array.isArray(files) ? files.filter(Boolean) : [];
    if (!cleanText && !fileList.length) {
      return { ok: false, error: "Add text or a file." };
    }

    const now = new Date().toISOString();
    const thoughtId = makeThoughtId("th");
    const attachments = [];

    for (const f of fileList) {
      const attId = makeThoughtId("att");
      const name = String(f.name || "attachment").trim() || "attachment";
      const mime = f.type || "application/octet-stream";
      const size = Number(f.size || 0);
      if (window.ArchiveDrive?.putFileBlob) {
        await window.ArchiveDrive.putFileBlob({
          id: attId,
          blob: f,
          mime,
          name,
          size,
          updated_at: Date.now(),
        });
      }
      attachments.push({
        id: attId,
        name,
        mime,
        size,
        drive_file_id: null,
        sync_state: "pending",
      });
    }

    const payload = {
      id: thoughtId,
      item_id: itemId,
      text: cleanText,
      note: cleanText,
      attachments,
      user_id: userId(),
      log_date: log_date || localTodayStr(),
      created_at: now,
      updated_at: now,
    };
    if (episode_no) payload.episode_no = Number(episode_no);
    if (page_no) payload.page_no = Number(page_no);

    clearDeleted(LS_DELETED_LOGS_KEY, thoughtId);
    const ok = await storePut(STORE_LOGS, LS_LOGS_KEY, payload);
    if (!ok) return { ok: false, error: "Local storage thought write failed." };

    const item = await fetchItemById(itemId);
    if (item) {
      const detail = attachments.length
        ? `Added thought (${attachments.length} ${attachments.length === 1 ? "file" : "files"})`
        : episode_no
        ? `Note on EP ${episode_no}`
        : page_no
        ? `Note on PG ${page_no}`
        : "Added note";
      await recordHistory(item, "edited", detail);
      schedulePush();
    }

    if (window.ArchiveVault?.enqueueJob) {
      for (const att of attachments) {
        await window.ArchiveVault.enqueueJob({
          priority: 1,
          type: "UPLOAD_ATTACHMENT",
          item_id: itemId,
          payload: {
            thought_id: thoughtId,
            attachment_id: att.id,
            name: att.name,
            mime: att.mime,
            size: att.size,
          },
        });
      }
      if (!attachments.length) {
        await window.ArchiveVault.enqueueJob({
          priority: 1,
          type: "SYNC_ITEM_METADATA",
          item_id: itemId,
        });
      }
    }

    return { ok: true, data: [payload] };
  }

  async function addLog(itemId, note, { log_date = null, episode_no = null, page_no = null, files = [] } = {}) {
    return addThought(itemId, { text: note, files, log_date, episode_no, page_no });
  }

  async function updateThoughtAttachment(thoughtId, attachmentId, patch = {}) {
    const logs = await readAllLogs();
    const target = logs.find((l) => l.id === thoughtId);
    if (!target) return { ok: false, error: "Thought not found." };
    const atts = Array.isArray(target.attachments) ? target.attachments.slice() : [];
    const idx = atts.findIndex((a) => a.id === attachmentId);
    if (idx === -1) return { ok: false, error: "Attachment not found." };
    atts[idx] = { ...atts[idx], ...patch };
    const updated = { ...target, attachments: atts, updated_at: new Date().toISOString() };
    const ok = await storePut(STORE_LOGS, LS_LOGS_KEY, updated);
    if (!ok) return { ok: false, error: "Local storage update failed." };
    setDirty(true);
    return { ok: true, data: updated };
  }

  async function deleteThoughtAttachment(itemId, thoughtId, attachmentId) {
    const logs = await readAllLogs();
    const target = logs.find((l) => l.id === thoughtId);
    if (!target) return { ok: false, error: "Thought not found." };
    const atts = Array.isArray(target.attachments) ? target.attachments : [];
    const removed = atts.find((a) => a.id === attachmentId);
    const remaining = atts.filter((a) => a.id !== attachmentId);

    if (window.ArchiveDrive?.deleteFileBlob) {
      await window.ArchiveDrive.deleteFileBlob(attachmentId);
    }

    const text = String(target.text ?? target.note ?? "").trim();
    if (!text && !remaining.length) {
      markDeleted(LS_DELETED_LOGS_KEY, thoughtId);
      await storeDelete(STORE_LOGS, LS_LOGS_KEY, thoughtId);
    } else {
      const updated = { ...target, attachments: remaining, updated_at: new Date().toISOString() };
      await storePut(STORE_LOGS, LS_LOGS_KEY, updated);
    }

    if (removed && window.ArchiveVault?.enqueueJob) {
      await window.ArchiveVault.enqueueJob({
        priority: 1,
        type: "DELETE_ATTACHMENT",
        item_id: itemId,
        payload: {
          attachment_id: attachmentId,
          drive_file_id: removed.drive_file_id || null,
        },
      });
      await window.ArchiveVault.enqueueJob({
        priority: 1,
        type: "SYNC_ITEM_METADATA",
        item_id: itemId,
      });
    }
    schedulePush();
    return { ok: true };
  }

  async function deleteThought(itemId, thoughtId) {
    const logs = await readAllLogs();
    const target = logs.find((l) => l.id === thoughtId);
    if (!target) return { ok: false, error: "Thought not found." };
    const atts = Array.isArray(target.attachments) ? target.attachments : [];

    for (const att of atts) {
      if (window.ArchiveDrive?.deleteFileBlob) {
        await window.ArchiveDrive.deleteFileBlob(att.id);
      }
      if (window.ArchiveVault?.enqueueJob) {
        await window.ArchiveVault.enqueueJob({
          priority: 1,
          type: "DELETE_ATTACHMENT",
          item_id: itemId,
          payload: {
            attachment_id: att.id,
            drive_file_id: att.drive_file_id || null,
          },
        });
      }
    }

    markDeleted(LS_DELETED_LOGS_KEY, thoughtId);
    await storeDelete(STORE_LOGS, LS_LOGS_KEY, thoughtId);
    if (window.ArchiveVault?.enqueueJob) {
      await window.ArchiveVault.enqueueJob({
        priority: 1,
        type: "SYNC_ITEM_METADATA",
        item_id: itemId,
      });
    }
    schedulePush();
    return { ok: true };
  }

  // ---------------- TV & Anime Seasons & Episodes tracking ----------------
  async function hydrateEpisodeTicks(itemId) {
    const item = await fetchItemById(itemId);
    if (!item) return null;
    const bf = backfillWatchedEpisodes(item, localTodayStr());
    if (!bf.changed) return item;
    const updated = await updateItem(
      itemId,
      {
        seasons: bf.seasons,
        progress_map: {
          seasons: {},
          specials: [],
          episode_notes: normalizeEpisodeNotes(item.progress_map?.episode_notes),
        },
        progress: bf.episodesWatched,
        derived: { ...(item.derived || {}), episodes_watched: bf.episodesWatched },
      },
      { silent: true }
    );
    return updated?.data?.[0] || item;
  }

  async function ensureTvSeasons(itemId) {
    const item = await fetchItemById(itemId);
    if (!item || (item.media_type !== "tv" && item.media_type !== "anime")) return item?.seasons || [];

    let tmdbId = item.external_ids?.tmdb || (item.source === "tmdb" ? item.external_id : "");
    const simklId = item.external_ids?.simkl || (item.source === "simkl" ? item.external_id : "");
    let preloadedSimklSeasons = null;
    let discoveredExtIds = { ...(item.external_ids || {}) };

    // If only Simkl ID is stored, ask /api/fetch-episodes to resolve TMDB ID & full seasons
    if (!tmdbId && simklId) {
      const simklRes = await fetchEpisodesFromSimkl(simklId, item.media_type);
      if (simklRes?.tmdb_id) {
        tmdbId = String(simklRes.tmdb_id);
        discoveredExtIds.tmdb = tmdbId;
      }
      if (Array.isArray(simklRes?.seasons) && simklRes.seasons.length) {
        preloadedSimklSeasons = simklRes.seasons;
      }
    }

    if (tmdbId) {
      const detailsRes = await fetchMetadataDetails("tmdb", "tv", tmdbId);
      const details = detailsRes?.result;
      if (details && Array.isArray(details.seasons) && details.seasons.length) {
        const existingByNum = new Map((item.seasons || []).map((s) => [s.season_number, s]));
        const mergedSeasons = filterValidSeasons(
          details.seasons
            .filter((s) => s.season_number > 0 || (s.season_number === 0 && (s.episode_count || 0) > 0))
            .map((s) => {
              const prev = existingByNum.get(s.season_number);
              const maxEp = Number(s.episode_count || 0);
              const prevWatched = Array.isArray(prev?.watched_episodes) ? prev.watched_episodes : [];
              return {
                season_number: s.season_number,
                name: s.name || (s.season_number === 0 ? "Specials" : `Season ${s.season_number}`),
                episode_count: maxEp,
                air_date: s.air_date || null,
                completed_at: prev?.completed_at || null,
                watched_at_map: prev?.watched_at_map || {},
                poster_url: s.poster_url || null,
                // Keep prev watched_episodes intact for backfillWatchedEpisodes to redistribute overflow accurately
                watched_episodes: prevWatched,
                episodes: Array.isArray(prev?.episodes) && prev.episodes.length ? prev.episodes : [],
              };
            })
        );

        const mainSeasons = mergedSeasons.filter((s) => s.season_number > 0);
        const totalSeasons = mainSeasons.length;
        const totalEpisodes = details.total_units || mainSeasons.reduce((sum, s) => sum + (s.episode_count || 0), 0);
        const bf = backfillWatchedEpisodes(
          {
            ...item,
            seasons: mergedSeasons,
            total_units: totalEpisodes || item.total_units,
            total_seasons: totalSeasons || item.total_seasons,
            total_episodes: totalEpisodes || item.total_episodes,
          },
          localTodayStr()
        );

        await updateItem(
          itemId,
          {
            seasons: bf.seasons,
            progress_map: {
              seasons: {},
              specials: [],
              episode_notes: normalizeEpisodeNotes(item.progress_map?.episode_notes),
            },
            progress: bf.episodesWatched,
            derived: { ...(item.derived || {}), episodes_watched: bf.episodesWatched },
            total_units: totalEpisodes || item.total_units,
            total_seasons: totalSeasons || item.total_seasons,
            total_episodes: totalEpisodes || item.total_episodes,
            unit_label: "ep",
            external_ids: { ...discoveredExtIds, ...(details.external_ids || {}) },
            genres: item.genres.length ? item.genres : (details.genres || []),
            creators: item.creators.length ? item.creators : (details.creators || []),
            overview: item.overview || details.overview || "",
          },
          { silent: true }
        );
        return bf.seasons;
      }
    }

    if (preloadedSimklSeasons && preloadedSimklSeasons.length) {
      const existingByNum = new Map((item.seasons || []).map((s) => [s.season_number, s]));
      const mergedSeasons = filterValidSeasons(
        preloadedSimklSeasons.map((s) => {
          const prev = existingByNum.get(s.season_number);
          return {
            season_number: s.season_number,
            name: s.name || (s.season_number === 0 ? "Specials" : `Season ${s.season_number}`),
            episode_count: s.episode_count || s.episodes?.length || 0,
            air_date: s.air_date || prev?.air_date || null,
            completed_at: prev?.completed_at || null,
            watched_at_map: prev?.watched_at_map || {},
            poster_url: s.poster_url || prev?.poster_url || null,
            watched_episodes: prev?.watched_episodes || [],
            episodes: Array.isArray(s.episodes) && s.episodes.length ? s.episodes : (prev?.episodes || []),
          };
        })
      );
      mergedSeasons.sort((a, b) => a.season_number - b.season_number);
      const mainSeasons = mergedSeasons.filter((s) => s.season_number > 0);
      const totalSeasons = mainSeasons.length;
      const totalEpisodes = mainSeasons.reduce((sum, s) => sum + (s.episode_count || 0), 0);
      const bf = backfillWatchedEpisodes(
        {
          ...item,
          seasons: mergedSeasons,
          total_units: totalEpisodes || item.total_units,
          total_seasons: totalSeasons || item.total_seasons,
          total_episodes: totalEpisodes || item.total_episodes,
        },
        localTodayStr()
      );
      await updateItem(
        itemId,
        {
          seasons: bf.seasons,
          progress_map: {
            seasons: {},
            specials: [],
            episode_notes: normalizeEpisodeNotes(item.progress_map?.episode_notes),
          },
          progress: bf.episodesWatched,
          derived: { ...(item.derived || {}), episodes_watched: bf.episodesWatched },
          total_units: totalEpisodes || item.total_units,
          total_seasons: totalSeasons || item.total_seasons,
          total_episodes: totalEpisodes || item.total_episodes,
          external_ids: discoveredExtIds,
          unit_label: "ep",
        },
        { silent: true }
      );
      return bf.seasons;
    }

    return item.seasons || [];
  }

  async function loadSeasonEpisodes(itemId, seasonNumber) {
    const item = await fetchItemById(itemId);
    if (!item) return [];
    const targetNum = Number(seasonNumber);
    const existing = (item.seasons || []).find((s) => s.season_number === targetNum);
    if (existing && Array.isArray(existing.episodes) && existing.episodes.length) {
      return existing.episodes;
    }

    const tmdbId = item.external_ids?.tmdb || (item.source === "tmdb" ? item.external_id : "");
    const simklId = item.external_ids?.simkl || (item.source === "simkl" ? item.external_id : "");

    if (tmdbId) {
      const res = await fetchSeasonEpisodes(tmdbId, targetNum);
      const seasonData = res?.season;
      if (seasonData && Array.isArray(seasonData.episodes) && seasonData.episodes.length) {
        let found = false;
        const nextSeasons = (item.seasons || []).map((s) => {
          if (s.season_number !== targetNum) return s;
          found = true;
          return {
            ...s,
            name: seasonData.name || s.name,
            episode_count: seasonData.episode_count ?? seasonData.episodes.length,
            air_date: seasonData.air_date || s.air_date,
            episodes: seasonData.episodes,
          };
        });
        if (!found) {
          nextSeasons.push({
            season_number: targetNum,
            name: seasonData.name || (targetNum === 0 ? "Specials" : `Season ${targetNum}`),
            episode_count: seasonData.episode_count ?? seasonData.episodes.length,
            air_date: seasonData.air_date || null,
            completed_at: null,
            watched_at_map: {},
            poster_url: seasonData.poster_url || null,
            watched_episodes: [],
            episodes: seasonData.episodes,
          });
        }
        const bf = backfillWatchedEpisodes({ ...item, seasons: nextSeasons }, localTodayStr());
        await updateItem(
          itemId,
          {
            seasons: bf.seasons,
            progress_map: {
              seasons: {},
              specials: [],
              episode_notes: normalizeEpisodeNotes(item.progress_map?.episode_notes),
            },
            progress: bf.episodesWatched,
            derived: { ...(item.derived || {}), episodes_watched: bf.episodesWatched },
          },
          { silent: true }
        );
        return seasonData.episodes;
      }
    }

    if (simklId) {
      const seasons = await ensureTvSeasons(itemId);
      const matched = (seasons || []).find((s) => s.season_number === targetNum);
      return matched?.episodes || [];
    }

    return [];
  }

  function recalcTvProgress(seasons) {
    return (seasons || []).reduce((sum, s) => sum + (Array.isArray(s.watched_episodes) ? s.watched_episodes.length : 0), 0);
  }

  function buildNextWatchedPatch(item, nextSeasons, didMarkWatched, { didUnmark = false } = {}) {
    const totalWatched = recalcTvProgress(nextSeasons);
    const todayDate = localTodayStr();
    const todayIso = new Date().toISOString();
    const normStatus = normalizeStatus(item.status);
    const patch = {
      seasons: nextSeasons,
      progress: totalWatched,
      progress_map: {
        seasons: {},
        specials: [],
        episode_notes: normalizeEpisodeNotes(item.progress_map?.episode_notes),
      },
      derived: { ...(item.derived || {}), episodes_watched: totalWatched },
    };
    if (didMarkWatched) {
      patch.last_watched_at = todayIso;
      patch.watched_dates = [...new Set([...(item.watched_dates || []), todayDate])].sort();
      if (normStatus === "future" || normStatus === "paused") {
        patch.status = "present";
      }
    } else if (didUnmark && normStatus === "past") {
      // Prevent reload backfill from immediately re-ticking an episode/season the user manually unchecked
      patch.status = "present";
    }
    return { patch, totalWatched };
  }

  async function toggleEpisodeWatched(itemId, seasonNumber, episodeNumber) {
    const item = await fetchItemById(itemId);
    if (!item) return null;
    const sNum = Number(seasonNumber);
    const eNum = Number(episodeNumber);
    const todayStr = localTodayStr();
    let nowWatched = false;
    let foundSeason = false;

    const nextSeasons = (item.seasons || []).map((s) => {
      if (s.season_number !== sNum) return s;
      foundSeason = true;
      const set = new Set(s.watched_episodes || []);
      const wMap = { ...(s.watched_at_map || {}) };
      if (set.has(eNum)) {
        set.delete(eNum);
        delete wMap[String(eNum)];
        nowWatched = false;
      } else {
        set.add(eNum);
        if (!wMap[String(eNum)]) wMap[String(eNum)] = todayStr;
        nowWatched = true;
      }
      const nextWatchedList = [...set].sort((a, b) => a - b);
      const aired = airedEpisodeNumbersForSeason(s, todayStr);
      const allAiredWatched = aired.length > 0 && aired.every((num) => set.has(num));
      const nextCompletedAt = nowWatched
        ? (allAiredWatched ? (s.completed_at || todayStr) : s.completed_at || null)
        : null;
      return {
        ...s,
        watched_episodes: nextWatchedList,
        watched_at_map: wMap,
        completed_at: nextCompletedAt,
      };
    });

    if (!foundSeason) {
      nowWatched = true;
      nextSeasons.push({
        season_number: sNum,
        name: sNum === 0 ? "Specials" : `Season ${sNum}`,
        episode_count: Math.max(eNum, 1),
        air_date: null,
        completed_at: null,
        watched_at_map: { [String(eNum)]: todayStr },
        poster_url: null,
        watched_episodes: [eNum],
        episodes: [],
      });
    }

    const { patch, totalWatched } = buildNextWatchedPatch(item, nextSeasons, nowWatched, { didUnmark: !nowWatched });
    await updateItem(
      itemId,
      patch,
      {
        historyAction: "progress_updated",
        historyDetails: `${nowWatched ? "Watched" : "Unwatched"} ${episodeCode(sNum, eNum)} (${totalWatched} ep total)`,
      }
    );
    return { seasons: nextSeasons, progress: totalWatched, watched: nowWatched, status: patch.status || item.status };
  }

  async function markSeasonWatched(itemId, seasonNumber, watched = true, fallbackCount = 0) {
    const item = await fetchItemById(itemId);
    if (!item) return null;
    const sNum = Number(seasonNumber);
    const todayStr = localTodayStr();
    let foundSeason = false;

    const nextSeasons = (item.seasons || []).map((s) => {
      if (s.season_number !== sNum) return s;
      foundSeason = true;
      if (!watched) {
        return {
          ...s,
          watched_episodes: [],
          completed_at: null,
          watched_at_map: {},
        };
      }
      const aired = airedEpisodeNumbersForSeason(
        { ...s, episode_count: s.episode_count || fallbackCount || 0 },
        todayStr
      );
      const prevSet = new Set(s.watched_episodes || []);
      for (const epNum of aired) prevSet.add(epNum);
      const wMap = { ...(s.watched_at_map || {}) };
      for (const epNum of aired) {
        if (!wMap[String(epNum)]) wMap[String(epNum)] = todayStr;
      }
      return {
        ...s,
        watched_episodes: [...prevSet].sort((a, b) => a - b),
        watched_at_map: wMap,
        completed_at: s.completed_at || todayStr,
      };
    });

    if (!foundSeason && watched && fallbackCount > 0) {
      const aired = Array.from({ length: fallbackCount }, (_, i) => i + 1);
      const wMap = {};
      for (const epNum of aired) wMap[String(epNum)] = todayStr;
      nextSeasons.push({
        season_number: sNum,
        name: sNum === 0 ? "Specials" : `Season ${sNum}`,
        episode_count: fallbackCount,
        air_date: null,
        completed_at: todayStr,
        watched_at_map: wMap,
        poster_url: null,
        watched_episodes: aired,
        episodes: [],
      });
    }

    const { patch, totalWatched } = buildNextWatchedPatch(item, nextSeasons, Boolean(watched), { didUnmark: !watched });
    await updateItem(
      itemId,
      patch,
      {
        historyAction: "progress_updated",
        historyDetails: `${watched ? "Marked" : "Cleared"} Season ${sNum} (${totalWatched} ep total)`,
      }
    );
    return { seasons: nextSeasons, progress: totalWatched, status: patch.status || item.status };
  }

  async function saveEpisodeNote(itemId, code, noteText) {
    const item = await fetchItemById(itemId);
    if (!item) return { ok: false, error: "Item not found." };
    const cleanCode = String(code || "").trim().toUpperCase();
    if (!cleanCode) return { ok: false, error: "Invalid episode code." };
    const cleanNote = String(noteText || "").trim();
    const prevPm = item.progress_map && typeof item.progress_map === "object"
      ? item.progress_map
      : { seasons: {}, specials: [], episode_notes: {} };
    const nextNotes = { ...(prevPm.episode_notes || {}) };
    if (cleanNote) nextNotes[cleanCode] = cleanNote;
    else delete nextNotes[cleanCode];

    const res = await updateItem(
      itemId,
      {
        progress_map: {
          ...prevPm,
          episode_notes: nextNotes,
        },
      },
      {
        historyAction: "edited",
        historyDetails: cleanNote ? `Saved thought for ${cleanCode}` : `Cleared thought for ${cleanCode}`,
      }
    );
    return res;
  }

  // ---------------- Custom Lists CRUD ----------------
  async function fetchLists() {
    return readAllLists();
  }

  async function createList(name, description = "") {
    const cleanName = String(name || "").trim();
    if (!cleanName) return { ok: false, error: "List name required." };
    const now = new Date().toISOString();
    const list = {
      id: makeId("list"),
      name: cleanName,
      description: String(description || "").trim(),
      created_at: now,
      updated_at: now,
    };
    clearDeleted(LS_DELETED_LISTS_KEY, list.id);
    await storePut(STORE_LISTS, LS_LISTS_KEY, list);
    schedulePush();
    return { ok: true, data: list };
  }

  async function renameList(id, name, description = undefined) {
    const lists = await readAllLists();
    const existing = lists.find((l) => l.id === id);
    if (!existing) return { ok: false, error: "List not found." };
    const updated = {
      ...existing,
      name: String(name || existing.name).trim(),
      description: description !== undefined ? String(description || "").trim() : existing.description,
      updated_at: new Date().toISOString(),
    };
    await storePut(STORE_LISTS, LS_LISTS_KEY, updated);
    schedulePush();
    return { ok: true, data: updated };
  }

  async function deleteList(id) {
    markDeleted(LS_DELETED_LISTS_KEY, id);
    await storeDelete(STORE_LISTS, LS_LISTS_KEY, id);
    // Remove deleted list ID from any item referencing it
    const items = await readAllItems();
    const affected = items.filter((i) => Array.isArray(i.list_ids) && i.list_ids.includes(id));
    for (const item of affected) {
      await updateItem(item.id, { list_ids: item.list_ids.filter((lid) => lid !== id) }, { silent: true });
    }
    schedulePush();
    return { ok: true };
  }

  async function setItemLists(itemId, listIds) {
    const cleanIds = Array.isArray(listIds) ? [...new Set(listIds.filter(Boolean))] : [];
    return updateItem(itemId, { list_ids: cleanIds }, { historyAction: "edited", historyDetails: "Updated lists" });
  }

  async function search(query) {
    if (!query || query.trim().length < 2) return [];
    const q = query.trim().toLowerCase();
    const all = await readAllItems();
    return all
      .filter((i) =>
        (i.title || "").toLowerCase().includes(q) ||
        (i.original_title || "").toLowerCase().includes(q) ||
        (i.creators || []).some((c) => c.toLowerCase().includes(q))
      )
      .slice(0, 30);
  }

  async function fetchAllItems() {
    return readAllItems();
  }

  async function recordHistoryEntry(itemTitle, mediaType, action, details = "", itemId = "") {
    const entry = {
      id: makeId("hist"),
      item_id: itemId || "",
      item_title: itemTitle || "Archive",
      media_type: mediaType || "",
      action: action || "edited",
      details,
      timestamp: new Date().toISOString(),
    };
    await storePut(STORE_HISTORY, LS_HISTORY_KEY, entry);
    return entry;
  }

  async function bulkUpsertItems(itemsToSave, { historySummary = "", archivePosters = true } = {}) {
    await ensureInitialized();
    const existing = await readAllItems();
    const usedSlugs = new Set(existing.map((i) => `${i.category}::${i.slug}`));
    const existingById = new Map(existing.map((i) => [i.id, i]));
    const now = new Date().toISOString();

    const normalizedBatch = [];
    for (const raw of itemsToSave || []) {
      const id = raw.id || makeId("item");
      const prev = existingById.get(id);
      const cat = categoryFor(raw.category) || categoryForMediaType(raw.media_type) || cats[0];
      const category = raw.category || prev?.category || cat.slug;
      let slug = prev?.slug || raw.slug || slugify(raw.title || "") || makeId("slug");
      if (!prev) {
        let candidate = slug;
        let n = 2;
        while (usedSlugs.has(`${category}::${candidate}`)) {
          candidate = `${slug}-${n++}`;
        }
        slug = candidate;
      }
      usedSlugs.add(`${category}::${slug}`);
      const norm = normalizeItem({
        ...raw,
        id,
        category,
        slug,
        created_at: prev?.created_at || raw.created_at || now,
        added_at: prev?.added_at || raw.added_at || now,
        updated_at: now,
      });
      clearDeleted(LS_DELETED_ITEMS_KEY, norm.id);
      normalizedBatch.push(norm);
    }

    if (normalizedBatch.length) {
      await storePutMany(STORE_ITEMS, LS_ITEMS_KEY, normalizedBatch);
    }

    if (historySummary) {
      await recordHistoryEntry("Bulk Import", "", "added", historySummary, "");
    }

    schedulePush();

    // Hand poster archiving over to Priority 2 background vault archiver (1 item / 5s)
    if (archivePosters) {
      window.ArchiveVault?.kick?.();
    }

    return { ok: true, count: normalizedBatch.length, items: normalizedBatch };
  }

  async function exportDatabaseObject() {
    return buildDatabaseObject();
  }

  async function restoreDatabaseBackup(backupObj, mode = "smart") {
    if (!backupObj || typeof backupObj !== "object") {
      return { ok: false, error: "Invalid Archive JSON backup." };
    }
    const items = Array.isArray(backupObj.items) ? backupObj.items : [];
    const logs = Array.isArray(backupObj.logs) ? backupObj.logs : [];
    const lists = Array.isArray(backupObj.lists) ? backupObj.lists : [];
    const history = Array.isArray(backupObj.history) ? backupObj.history : [];
    const integrations = (backupObj.integrations && typeof backupObj.integrations === "object")
      ? backupObj.integrations
      : null;

    if (backupObj.vault && typeof backupObj.vault === "object") {
      window.ArchiveDrive?.rememberVaultPointers?.(backupObj.vault);
    }

    if (mode === "overwrite") {
      const normItems = items.map(normalizeItem);
      await Promise.all([
        storePutMany(STORE_ITEMS, LS_ITEMS_KEY, normItems),
        storePutMany(STORE_LOGS, LS_LOGS_KEY, logs),
        storePutMany(STORE_LISTS, LS_LISTS_KEY, lists),
        storePutMany(STORE_HISTORY, LS_HISTORY_KEY, history),
      ]);
    } else {
      const [localItems, localLogs, localLists, localHistory] = await Promise.all([
        storeGetAll(STORE_ITEMS, LS_ITEMS_KEY),
        storeGetAll(STORE_LOGS, LS_LOGS_KEY),
        storeGetAll(STORE_LISTS, LS_LISTS_KEY),
        storeGetAll(STORE_HISTORY, LS_HISTORY_KEY),
      ]);
      const itemsMerge = mergeByUpdatedAt(localItems, items, {}, normalizeItem);
      const logsMerge = mergeLogs(localLogs, logs, {});
      const listsMerge = mergeByUpdatedAt(localLists, lists, {});
      const historyMerge = mergeHistory(localHistory, history);
      await Promise.all([
        storePutMany(STORE_ITEMS, LS_ITEMS_KEY, itemsMerge.merged),
        storePutMany(STORE_LOGS, LS_LOGS_KEY, logsMerge.merged),
        storePutMany(STORE_LISTS, LS_LISTS_KEY, listsMerge.merged),
        storePutMany(STORE_HISTORY, LS_HISTORY_KEY, historyMerge.merged),
      ]);
    }

    if (integrations) {
      const mergedInt = mergeIntegrations(getIntegrations(), integrations).merged;
      saveIntegrationsLocal(mergedInt);
    }

    await recordHistoryEntry("Archive Backup", "", "added", `Restored backup (${items.length} items, ${lists.length} lists)`, "");
    schedulePush();
    try { window.dispatchEvent(new CustomEvent("archive:data-synced")); } catch {}
    return { ok: true, counts: { items: items.length, lists: lists.length, history: history.length, logs: logs.length } };
  }

  let animeRepairDone = false;
  let animeRepairPromise = null;

  async function repairAnimePosters({ force = false } = {}) {
    if (animeRepairPromise) return animeRepairPromise;
    if (animeRepairDone && !force) return { ok: true, repaired: 0 };

    animeRepairPromise = (async () => {
      try {
        const all = await readAllItems();
        const animeItems = all.filter((i) => i.category === "anime" || i.media_type === "anime");
        if (!animeItems.length) {
          animeRepairDone = true;
          return { ok: true, repaired: 0 };
        }

        const updatesById = new Map();
        const toQuery = [];

        for (const item of animeItems) {
          if (item.poster_custom) continue;
          const rawPoster = String(item.poster_url || "").trim();
          const normPoster = normalizePosterUrl(rawPoster);
          const needsFormatFix = Boolean(rawPoster && normPoster && normPoster !== rawPoster);
          const missingPoster = !normPoster;
          const isSimklFallback = /simkl\.in\/posters\//i.test(normPoster);

          if (needsFormatFix) {
            updatesById.set(item.id, {
              ...item,
              poster_url: normPoster,
              updated_at: new Date().toISOString(),
            });
          }

          if (missingPoster || isSimklFallback) {
            const malId = item.external_ids?.mal || "";
            const anilistId = item.external_ids?.anilist || (item.source === "anilist" ? item.external_id : "");
            if (malId || anilistId) {
              toQuery.push({ id: item.id, mal_id: malId, anilist_id: anilistId });
            }
          }
        }

        if (toQuery.length && cfg?.RESOLVE_BATCH_ENDPOINT) {
          try {
            const res = await fetch(cfg.RESOLVE_BATCH_ENDPOINT, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ mode: "anime_posters", items: toQuery }),
            });
            if (res.ok) {
              const data = await res.json();
              const hits = Array.isArray(data?.results) ? data.results : [];
              const itemById = new Map(animeItems.map((i) => [i.id, i]));
              for (const hit of hits) {
                if (!hit?.id || !hit?.poster_url) continue;
                const base = updatesById.get(hit.id) || itemById.get(hit.id);
                if (!base || base.poster_custom) continue;
                const nextExt = { ...(base.external_ids || {}) };
                if (hit.anilist_id && !nextExt.anilist) nextExt.anilist = String(hit.anilist_id);
                if (hit.mal_id && !nextExt.mal) nextExt.mal = String(hit.mal_id);
                updatesById.set(hit.id, normalizeItem({
                  ...base,
                  poster_url: hit.poster_url,
                  external_ids: nextExt,
                  updated_at: new Date().toISOString(),
                }));
              }
            }
          } catch {
            // Leave local normalized fallbacks intact when offline
          }
        }

        const updatedList = [...updatesById.values()];
        if (updatedList.length) {
          await storePutMany(STORE_ITEMS, LS_ITEMS_KEY, updatedList);
          schedulePush();
          try {
            window.dispatchEvent(new CustomEvent("archive:data-synced"));
          } catch {}
        }

        animeRepairDone = true;
        return { ok: true, repaired: updatedList.length };
      } finally {
        animeRepairPromise = null;
      }
    })();

    return animeRepairPromise;
  }

  return {
    // CRUD
    fetchCounts,
    fetchItems,
    fetchAllItems,
    fetchChronological,
    fetchItemBySlug,
    fetchItemById,
    fetchLogs,
    fetchHistory,
    addItem,
    updateItem,
    updateItemDrivePointers,
    deleteItem,
    addLog,
    addThought,
    updateThoughtAttachment,
    deleteThoughtAttachment,
    deleteThought,
    search,
    bulkUpsertItems,
    recordHistoryEntry,
    // Metadata
    fetchMetadata,
    fetchMetadataDetails,
    fetchSeasonEpisodes,
    fetchEpisodesFromSimkl,
    // Posters & sorting helpers
    uploadPoster,
    uploadCustomPoster,
    resolvePosterUrl,
    getPosterObjectUrlSync,
    normalizePosterUrl,
    attachPosterFallback,
    hydratePostersIn,
    archiveRemotePoster,
    repairAnimePosters,
    parseTimestampMs,
    localTodayStr,
    isEpisodeAired,
    airedEpisodeNumbersForSeason,
    experienceTimestampMs,
    // TV & Anime tracking
    hydrateEpisodeTicks,
    ensureTvSeasons,
    loadSeasonEpisodes,
    toggleEpisodeWatched,
    markSeasonWatched,
    saveEpisodeNote,
    episodeCode,
    // Custom lists
    fetchLists,
    createList,
    renameList,
    deleteList,
    setItemLists,
    // Integrations
    getIntegrations,
    setIntegration,
    clearIntegration,
    // Backup / Export
    exportDatabaseObject,
    restoreDatabaseBackup,
    // Drive sync
    syncWithDrive,
    pushNow,
    reconnectDrive,
    getSyncState,
    onSyncStateChange,
  };
})();
