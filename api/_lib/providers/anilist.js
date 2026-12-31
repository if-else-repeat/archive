// ============================================================
// AniList provider — Anime & Manga
// Free GraphQL API (https://graphql.anilist.co), no API key required.
// ============================================================

import {
  normalizeItem,
  safeJson,
  stripHtml,
  formatReleaseDate,
  uniqueStrings,
} from "../normalize.js";

const ANILIST_ENDPOINT = "https://graphql.anilist.co";

const SEARCH_QUERY = `
  query ($search: String, $type: MediaType) {
    Page(page: 1, perPage: 10) {
      media(search: $search, type: $type, sort: SEARCH_MATCH) {
        id
        idMal
        type
        title { romaji english native }
        startDate { year month day }
        coverImage { extraLarge large }
        bannerImage
        description(asHtml: false)
        genres
        episodes
        chapters
        studios(isMain: true) {
          nodes { name }
        }
        staff(perPage: 6, sort: [RELEVANCE]) {
          edges {
            role
            node { name { full } }
          }
        }
      }
    }
  }
`;

const DETAILS_QUERY = `
  query ($id: Int, $type: MediaType) {
    Media(id: $id, type: $type) {
      id
      idMal
      type
      title { romaji english native }
      startDate { year month day }
      coverImage { extraLarge large }
      bannerImage
      description(asHtml: false)
      genres
      episodes
      chapters
      studios(isMain: true) {
        nodes { name }
      }
      staff(perPage: 10, sort: [RELEVANCE]) {
        edges {
          role
          node { name { full } }
        }
      }
    }
  }
`;

async function anilistQuery(query, variables) {
  const res = await fetch(ANILIST_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) return null;
  return safeJson(res);
}

function mapMedia(m, mediaType) {
  const isAnime = mediaType === "anime";
  const displayTitle = m.title?.english || m.title?.romaji || m.title?.native || "";
  const originalTitle = m.title?.native || m.title?.romaji || null;

  const studioNames = (m.studios?.nodes || []).map((n) => n.name).filter(Boolean);
  const staffEdges = m.staff?.edges || [];
  const staffCreators = staffEdges
    .filter((e) =>
      isAnime
        ? /director/i.test(e.role || "")
        : /story|art|author|original creator/i.test(e.role || "")
    )
    .map((e) => e.node?.name?.full)
    .filter(Boolean);

  const creators = uniqueStrings(
    isAnime
      ? studioNames.length ? studioNames : staffCreators
      : staffCreators.length ? staffCreators : studioNames
  );

  const totalUnits = isAnime ? m.episodes || null : m.chapters || null;

  return normalizeItem({
    source: "anilist",
    external_id: String(m.id),
    media_type: isAnime ? "anime" : "manga",
    title: displayTitle,
    original_title: originalTitle,
    release_date: formatReleaseDate(m.startDate?.year, m.startDate?.month, m.startDate?.day),
    year: m.startDate?.year || null,
    poster_url: m.coverImage?.extraLarge || m.coverImage?.large || null,
    backdrop_url: m.bannerImage || null,
    overview: stripHtml(m.description),
    genres: m.genres || [],
    creators,
    total_units: totalUnits,
    unit_label: totalUnits ? (isAnime ? "ep" : "ch") : null,
    external_ids: {
      anilist: String(m.id),
      mal: m.idMal ? String(m.idMal) : undefined,
    },
  });
}

export async function search(mediaType, query) {
  const kind = mediaType === "manga" ? "MANGA" : "ANIME";
  const json = await anilistQuery(SEARCH_QUERY, { search: query, type: kind });
  const media = json?.data?.Page?.media || [];
  return { results: media.map((m) => mapMedia(m, mediaType === "manga" ? "manga" : "anime")) };
}

export async function details(mediaType, id) {
  const numericId = Number(id);
  if (!Number.isFinite(numericId)) return { result: null };
  const kind = mediaType === "manga" ? "MANGA" : "ANIME";
  const json = await anilistQuery(DETAILS_QUERY, { id: numericId, type: kind });
  const m = json?.data?.Media;
  if (!m) return { result: null };
  return { result: mapMedia(m, mediaType === "manga" ? "manga" : "anime") };
}

const BATCH_BY_MAL_QUERY = `
  query ($ids: [Int], $type: MediaType) {
    Page(page: 1, perPage: 50) {
      media(idMal_in: $ids, type: $type) {
        id
        idMal
        coverImage { extraLarge large }
      }
    }
  }
`;

const BATCH_BY_ID_QUERY = `
  query ($ids: [Int], $type: MediaType) {
    Page(page: 1, perPage: 50) {
      media(id_in: $ids, type: $type) {
        id
        idMal
        coverImage { extraLarge large }
      }
    }
  }
`;

const BATCH_SIZE = 50;
const BATCH_PAUSE_MS = 350;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function uniquePositiveInts(list) {
  const set = new Set();
  for (const val of Array.isArray(list) ? list : []) {
    const n = Number(val);
    if (Number.isInteger(n) && n > 0) set.add(n);
  }
  return [...set];
}

// Batched AniList cover lookup: queries idMal_in first (chunks of 50),
// then id_in for any remaining AniList IDs, pausing 350ms between requests.
export async function batchLookupPosters({ malIds = [], anilistIds = [], mediaType = "anime" } = {}) {
  const kind = mediaType === "manga" ? "MANGA" : "ANIME";
  const byMal = new Map();
  const byAnilist = new Map();

  const cleanMal = uniquePositiveInts(malIds);
  const cleanAl = uniquePositiveInts(anilistIds);

  let reqCount = 0;

  for (let i = 0; i < cleanMal.length; i += BATCH_SIZE) {
    if (reqCount > 0) await sleep(BATCH_PAUSE_MS);
    const chunk = cleanMal.slice(i, i + BATCH_SIZE);
    reqCount += 1;
    try {
      const json = await anilistQuery(BATCH_BY_MAL_QUERY, { ids: chunk, type: kind });
      const media = json?.data?.Page?.media || [];
      for (const m of media) {
        const poster = m?.coverImage?.extraLarge || m?.coverImage?.large || "";
        if (!poster) continue;
        if (m.idMal) byMal.set(String(m.idMal), { poster_url: poster, anilist_id: String(m.id), mal_id: String(m.idMal) });
        if (m.id) byAnilist.set(String(m.id), { poster_url: poster, anilist_id: String(m.id), mal_id: m.idMal ? String(m.idMal) : "" });
      }
    } catch {
      // Keep processing remaining chunks cleanly
    }
  }

  const remainingAl = cleanAl.filter((id) => !byAnilist.has(String(id)));
  for (let i = 0; i < remainingAl.length; i += BATCH_SIZE) {
    if (reqCount > 0) await sleep(BATCH_PAUSE_MS);
    const chunk = remainingAl.slice(i, i + BATCH_SIZE);
    reqCount += 1;
    try {
      const json = await anilistQuery(BATCH_BY_ID_QUERY, { ids: chunk, type: kind });
      const media = json?.data?.Page?.media || [];
      for (const m of media) {
        const poster = m?.coverImage?.extraLarge || m?.coverImage?.large || "";
        if (!poster) continue;
        if (m.id) byAnilist.set(String(m.id), { poster_url: poster, anilist_id: String(m.id), mal_id: m.idMal ? String(m.idMal) : "" });
        if (m.idMal && !byMal.has(String(m.idMal))) {
          byMal.set(String(m.idMal), { poster_url: poster, anilist_id: String(m.id), mal_id: String(m.idMal) });
        }
      }
    } catch {
      // Keep processing remaining chunks cleanly
    }
  }

  return { byMal, byAnilist };
}
