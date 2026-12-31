// ============================================================
// Open Library provider — Books (zero-key default)
// Free Open Library Search & Works API, no API key required.
// ============================================================

import {
  normalizeItem,
  safeJson,
  parseYear,
  uniqueStrings,
} from "../normalize.js";

const OL_BASE = "https://openlibrary.org";
const OL_COVERS = "https://covers.openlibrary.org/b/id";

function cleanWorkId(raw) {
  return String(raw || "").replace(/^\/?works\//, "").trim();
}

function extractDescription(desc) {
  if (!desc) return null;
  if (typeof desc === "string") return desc.trim() || null;
  if (typeof desc === "object" && typeof desc.value === "string") return desc.value.trim() || null;
  return null;
}

export async function search(query) {
  const res = await fetch(`${OL_BASE}/search.json?q=${encodeURIComponent(query)}&limit=10`);
  if (!res.ok) return { results: [] };
  const data = await safeJson(res);
  const docs = Array.isArray(data?.docs) ? data.docs : [];

  const results = docs.map((doc) => {
    const workId = cleanWorkId(doc.key);
    const year = parseYear(doc.first_publish_year);
    const isbn = Array.isArray(doc.isbn) && doc.isbn.length ? doc.isbn[0] : undefined;
    const pages = Number(doc.number_of_pages_median);
    const genres = Array.isArray(doc.subject) ? doc.subject.slice(0, 6) : [];

    return normalizeItem({
      source: "openlibrary",
      external_id: workId || doc.key || "",
      media_type: "book",
      title: doc.title || "",
      original_title: null,
      release_date: year ? String(year) : null,
      year,
      poster_url: doc.cover_i ? `${OL_COVERS}/${doc.cover_i}-L.jpg` : null,
      backdrop_url: null,
      overview: extractDescription(doc.first_sentence?.[0]),
      genres,
      creators: uniqueStrings(doc.author_name || []),
      total_units: Number.isFinite(pages) && pages > 0 ? pages : null,
      unit_label: Number.isFinite(pages) && pages > 0 ? "pages" : null,
      external_ids: { isbn },
    });
  });

  return { results };
}

export async function details(id) {
  const workId = cleanWorkId(id);
  if (!workId) return { result: null };

  const res = await fetch(`${OL_BASE}/works/${encodeURIComponent(workId)}.json`);
  if (!res.ok) return { result: null };
  const work = await safeJson(res);
  if (!work) return { result: null };

  const coverId = Array.isArray(work.covers) && work.covers.length ? work.covers[0] : null;
  const authorKeys = (work.authors || [])
    .map((a) => a.author?.key)
    .filter(Boolean)
    .slice(0, 4);

  const authorNames = await Promise.all(
    authorKeys.map(async (key) => {
      try {
        const aRes = await fetch(`${OL_BASE}${key}.json`);
        if (!aRes.ok) return null;
        const aData = await safeJson(aRes);
        return aData?.name || null;
      } catch {
        return null;
      }
    })
  );

  const year = parseYear(work.first_publish_date);

  return {
    result: normalizeItem({
      source: "openlibrary",
      external_id: workId,
      media_type: "book",
      title: work.title || "",
      original_title: null,
      release_date: work.first_publish_date || (year ? String(year) : null),
      year,
      poster_url: coverId ? `${OL_COVERS}/${coverId}-L.jpg` : null,
      backdrop_url: null,
      overview: extractDescription(work.description),
      genres: Array.isArray(work.subjects) ? work.subjects.slice(0, 8) : [],
      creators: uniqueStrings(authorNames),
      total_units: null,
      unit_label: null,
    }),
  };
}
