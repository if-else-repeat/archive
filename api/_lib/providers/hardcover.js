// ============================================================
// Hardcover provider — Books (optional higher-quality provider)
// Uses HARDCOVER_API_KEY via POST https://api.hardcover.app/v1/graphql.
// Router automatically falls back to Open Library when key is missing.
// ============================================================

import {
  normalizeItem,
  safeJson,
  stripHtml,
  parseYear,
  missingKeyWarning,
  uniqueStrings,
} from "../normalize.js";

const HARDCOVER_ENDPOINT = "https://api.hardcover.app/v1/graphql";

const SEARCH_QUERY = `
  query SearchBooks($query: String!) {
    search(query: $query, query_type: "Book", per_page: 10, page: 1) {
      results
    }
  }
`;

const DETAILS_QUERY = `
  query BookDetails($id: Int!) {
    books(where: { id: { _eq: $id } }, limit: 1) {
      id
      title
      release_date
      release_year
      description
      pages
      image { url }
      cached_tags
      contributions {
        author { name }
      }
      editions(limit: 1, order_by: { users_count: desc }) {
        isbn_13
        isbn_10
        pages
      }
    }
  }
`;

function getAuthHeader() {
  const raw = (process.env.HARDCOVER_API_KEY || "").trim();
  if (!raw) return null;
  return raw.toLowerCase().startsWith("bearer ") ? raw : `Bearer ${raw}`;
}

async function hardcoverQuery(query, variables) {
  const auth = getAuthHeader();
  if (!auth) return { missingKey: true, data: null };

  const res = await fetch(HARDCOVER_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: auth,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) return { missingKey: false, status: res.status, data: null };
  return { missingKey: false, data: await safeJson(res) };
}

function extractGenresFromTags(cachedTags) {
  if (!cachedTags) return [];
  if (Array.isArray(cachedTags)) {
    return cachedTags.map((t) => (typeof t === "string" ? t : t?.tag)).filter(Boolean).slice(0, 8);
  }
  if (typeof cachedTags === "object" && Array.isArray(cachedTags.Genre)) {
    return cachedTags.Genre.map((t) => (typeof t === "string" ? t : t?.tag)).filter(Boolean).slice(0, 8);
  }
  return [];
}

function mapSearchHit(hit) {
  const doc = hit?.document || hit;
  if (!doc) return null;

  const year = parseYear(doc.release_year || doc.release_date);
  const authors = Array.isArray(doc.author_names)
    ? doc.author_names
    : Array.isArray(doc.contributions)
    ? doc.contributions.map((c) => c?.author?.name).filter(Boolean)
    : [];
  const pages = Number(doc.pages);
  const isbn = Array.isArray(doc.isbns) && doc.isbns.length ? doc.isbns[0] : doc.isbn_13 || doc.isbn_10 || undefined;
  const genres = Array.isArray(doc.genres)
    ? doc.genres.slice(0, 8)
    : extractGenresFromTags(doc.cached_tags);

  return normalizeItem({
    source: "hardcover",
    external_id: String(doc.id ?? ""),
    media_type: "book",
    title: doc.title || "",
    original_title: null,
    release_date: doc.release_date || (year ? String(year) : null),
    year,
    poster_url: doc.image?.url || (typeof doc.image === "string" ? doc.image : null),
    backdrop_url: null,
    overview: stripHtml(doc.description),
    genres,
    creators: uniqueStrings(authors),
    total_units: Number.isFinite(pages) && pages > 0 ? pages : null,
    unit_label: Number.isFinite(pages) && pages > 0 ? "pages" : null,
    external_ids: { isbn },
  });
}

export async function search(query) {
  const { missingKey, data } = await hardcoverQuery(SEARCH_QUERY, { query });
  if (missingKey) {
    return { results: [], missingKey: true, warning: missingKeyWarning("HARDCOVER_API_KEY", "Hardcover") };
  }

  let rawResults = data?.data?.search?.results;
  if (typeof rawResults === "string") {
    try { rawResults = JSON.parse(rawResults); } catch { rawResults = null; }
  }
  const hits = Array.isArray(rawResults?.hits)
    ? rawResults.hits
    : Array.isArray(rawResults)
    ? rawResults
    : [];

  return {
    results: hits.map(mapSearchHit).filter((item) => item && item.title),
  };
}

export async function details(id) {
  const numericId = Number(id);
  if (!Number.isFinite(numericId)) return { result: null };

  const { missingKey, data } = await hardcoverQuery(DETAILS_QUERY, { id: numericId });
  if (missingKey) {
    return { result: null, missingKey: true, warning: missingKeyWarning("HARDCOVER_API_KEY", "Hardcover") };
  }

  const book = data?.data?.books?.[0];
  if (!book) return { result: null };

  const edition = book.editions?.[0] || {};
  const pages = Number(book.pages || edition.pages);
  const year = parseYear(book.release_year || book.release_date);
  const authors = (book.contributions || []).map((c) => c?.author?.name).filter(Boolean);

  return {
    result: normalizeItem({
      source: "hardcover",
      external_id: String(book.id),
      media_type: "book",
      title: book.title || "",
      original_title: null,
      release_date: book.release_date || (year ? String(year) : null),
      year,
      poster_url: book.image?.url || null,
      backdrop_url: null,
      overview: stripHtml(book.description),
      genres: extractGenresFromTags(book.cached_tags),
      creators: uniqueStrings(authors),
      total_units: Number.isFinite(pages) && pages > 0 ? pages : null,
      unit_label: Number.isFinite(pages) && pages > 0 ? "pages" : null,
      external_ids: {
        isbn: edition.isbn_13 || edition.isbn_10 || undefined,
      },
    }),
  };
}
