// ============================================================
// MangaUpdates provider — Manga (fallback / extra)
// Free MangaUpdates v1 REST API, no API key required.
// ============================================================

import {
  normalizeItem,
  safeJson,
  stripHtml,
  parseYear,
  uniqueStrings,
} from "../normalize.js";

const MU_BASE = "https://api.mangaupdates.com/v1";

function mapSeries(rec) {
  const title = rec.title || "";
  const originalTitle = Array.isArray(rec.associated) && rec.associated.length
    ? rec.associated[0].title || null
    : null;
  const posterUrl = rec.image?.url?.original || rec.image?.url?.thumb || null;
  const genres = (rec.genres || []).map((g) => (typeof g === "string" ? g : g.genre)).filter(Boolean);
  const authors = (rec.authors || []).map((a) => a.name).filter(Boolean);
  const publishers = (rec.publishers || []).map((p) => p.publisher_name).filter(Boolean);
  const latestChapter = Number(rec.latest_chapter);
  const releaseYear = parseYear(rec.year);

  return normalizeItem({
    source: "mangaupdates",
    external_id: String(rec.series_id),
    media_type: "manga",
    title,
    original_title: originalTitle,
    release_date: releaseYear ? String(releaseYear) : null,
    year: releaseYear,
    poster_url: posterUrl,
    backdrop_url: null,
    overview: stripHtml(rec.description),
    genres,
    creators: uniqueStrings(authors.length ? authors : publishers),
    total_units: Number.isFinite(latestChapter) && latestChapter > 0 ? latestChapter : null,
    unit_label: Number.isFinite(latestChapter) && latestChapter > 0 ? "ch" : null,
  });
}

export async function search(query) {
  const res = await fetch(`${MU_BASE}/series/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ search: query, perpage: 10 }),
  });
  if (!res.ok) return { results: [] };
  const data = await safeJson(res);
  const rows = Array.isArray(data?.results) ? data.results : [];
  return {
    results: rows
      .map((entry) => entry.record || entry)
      .filter((rec) => rec && rec.series_id)
      .map(mapSeries),
  };
}

export async function details(id) {
  const res = await fetch(`${MU_BASE}/series/${encodeURIComponent(id)}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) return { result: null };
  const rec = await safeJson(res);
  if (!rec || !rec.series_id) return { result: null };
  return { result: mapSeries(rec) };
}
