// ============================================================
// ComicVine provider — Comics
// Uses COMICVINE_API_KEY and sends User-Agent: ArchivePersonalTracker/1.0.
// Searches volumes and fetches volume details.
// ============================================================

import {
  normalizeItem,
  safeJson,
  stripHtml,
  parseYear,
  missingKeyWarning,
  uniqueStrings,
} from "../normalize.js";

const CV_BASE = "https://comicvine.gamespot.com/api";
const USER_AGENT = "ArchivePersonalTracker/1.0";

function getKey() {
  const key = (process.env.COMICVINE_API_KEY || "").trim();
  return key || null;
}

function mapVolume(vol) {
  const year = parseYear(vol.start_year);
  const issueCount = Number(vol.count_of_issues);
  const publisherName = vol.publisher?.name || null;
  const overview = stripHtml(vol.deck || vol.description);
  const posterUrl = vol.image?.medium_url || vol.image?.original_url || vol.image?.small_url || null;

  return normalizeItem({
    source: "comicvine",
    external_id: String(vol.id),
    media_type: "comic",
    title: vol.name || "",
    original_title: null,
    release_date: year ? String(year) : null,
    year,
    poster_url: posterUrl,
    backdrop_url: vol.image?.super_url || null,
    overview,
    genres: [],
    creators: uniqueStrings(publisherName ? [publisherName] : []),
    total_units: Number.isFinite(issueCount) && issueCount > 0 ? issueCount : null,
    unit_label: Number.isFinite(issueCount) && issueCount > 0 ? "issues" : null,
  });
}

export async function search(query) {
  const key = getKey();
  if (!key) {
    return { results: [], warning: missingKeyWarning("COMICVINE_API_KEY", "ComicVine") };
  }

  const url = `${CV_BASE}/search/?api_key=${encodeURIComponent(key)}&format=json&resources=volume&query=${encodeURIComponent(query)}&limit=10`;
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
  });
  if (!res.ok) return { results: [] };
  const data = await safeJson(res);
  const rows = Array.isArray(data?.results) ? data.results : [];
  return { results: rows.map(mapVolume) };
}

export async function details(id) {
  const key = getKey();
  if (!key) {
    return { result: null, warning: missingKeyWarning("COMICVINE_API_KEY", "ComicVine") };
  }

  const cleanId = String(id).replace(/^4050-/, "").trim();
  const fieldList = "id,name,start_year,count_of_issues,description,deck,image,publisher";
  const url = `${CV_BASE}/volume/4050-${encodeURIComponent(cleanId)}/?api_key=${encodeURIComponent(key)}&format=json&field_list=${fieldList}`;
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
  });
  if (!res.ok) return { result: null };
  const data = await safeJson(res);
  const vol = data?.results;
  if (!vol || !vol.id) return { result: null };
  return { result: mapVolume(vol) };
}
