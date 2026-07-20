// /api/fetch-metadata
// POST { category, query, url }
// Returns { found, candidates: [{title, year, description, poster_url, extra}] }
// or, for the Gemini fallback path only, a single result plus a
// detected_category guess used to warn about cross-category mismatches.
//
// Real per-category APIs — most need NO key at all:
//   movies, tv-shows -> TMDB (needs a free key: themoviedb.org)
//   anime, manga     -> Jikan / MyAnimeList (no key)
//   books            -> Open Library (no key)
//   youtube          -> YouTube oEmbed (no key)
//   music, podcasts  -> iTunes Search API (no key)
// Everything else falls back to Gemini structuring what it knows.

const GEMINI_MODEL = "gemini-3.5-flash";

async function safeJson(res) { try { return await res.json(); } catch { return null; } }

// ---------- TMDB (movies, tv-shows) ----------
async function tmdb(category, query, key) {
  if (!key) return null;
  const kind = category === "movies" ? "movie" : "tv";
  const res = await fetch(`https://api.themoviedb.org/3/search/${kind}?query=${encodeURIComponent(query)}&include_adult=false`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!res.ok) return null;
  const data = await safeJson(res);
  const results = data?.results || [];
  return results.slice(0, 6).map((r) => ({
    title: r.title || r.name,
    year: (r.release_date || r.first_air_date || "").slice(0, 4),
    description: r.overview || "",
    poster_url: r.poster_path ? `https://image.tmdb.org/t/p/w500${r.poster_path}` : "",
    extra: null, // TMDB detail fields (director/cast/budget) need a second call — skipped for speed, description covers the gap
  }));
}

// ---------- Jikan / MyAnimeList (anime, manga) ----------
async function jikan(category, query) {
  const kind = category === "anime" ? "anime" : "manga";
  const res = await fetch(`https://api.jikan.moe/v4/${kind}?q=${encodeURIComponent(query)}&limit=6`);
  if (!res.ok) return null;
  const data = await safeJson(res);
  return (data?.data || []).map((r) => ({
    title: r.title,
    year: String(r.year || (r.aired?.prop?.from?.year) || (r.published?.prop?.from?.year) || ""),
    description: (r.synopsis || "").slice(0, 400),
    poster_url: r.images?.jpg?.image_url || "",
    extra: kind === "anime"
      ? { studio: r.studios?.[0]?.name || "", episodes: r.episodes || "", genre: (r.genres || []).map((g) => g.name).join(", ") }
      : { author: (r.authors || []).map((a) => a.name).join(", "), volumes: r.volumes || "", status: r.status || "" },
  }));
}

// ---------- Open Library (books) ----------
async function openLibrary(query) {
  const res = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=6`);
  if (!res.ok) return null;
  const data = await safeJson(res);
  return (data?.docs || []).map((r) => ({
    title: r.title,
    year: String(r.first_publish_year || ""),
    description: "",
    poster_url: r.cover_i ? `https://covers.openlibrary.org/b/id/${r.cover_i}-L.jpg` : "",
    extra: { author: (r.author_name || []).join(", "), pages: r.number_of_pages_median || "", publisher: (r.publisher || [])[0] || "" },
  }));
}

// ---------- YouTube oEmbed (single result, URL-based) ----------
async function youtubeOembed(url) {
  if (!url) return null;
  const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`);
  if (!res.ok) return null;
  const data = await safeJson(res);
  if (!data) return null;
  return [{
    title: data.title,
    year: "",
    description: "",
    poster_url: data.thumbnail_url || "",
    extra: { channel: data.author_name || "" },
  }];
}

// ---------- iTunes Search (music, podcasts) ----------
async function itunes(category, query) {
  const entity = category === "podcasts" ? "podcast" : "musicTrack";
  const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=${entity}&limit=6`);
  if (!res.ok) return null;
  const data = await safeJson(res);
  return (data?.results || []).map((r) => ({
    title: r.trackName || r.collectionName,
    year: (r.releaseDate || "").slice(0, 4),
    description: "",
    poster_url: r.artworkUrl100 ? r.artworkUrl100.replace("100x100", "500x500") : "",
    extra: category === "podcasts" ? { host: r.artistName || "" } : { artist: r.artistName || "", album: r.collectionName || "" },
  }));
}

const CATEGORY_LABELS = {
  movies: "Movies", "tv-shows": "TV Shows", anime: "Anime", youtube: "YouTube",
  books: "Books", manga: "Manga", articles: "Articles", "research-papers": "Research Papers",
  magazines: "Magazines", games: "Games", music: "Music", podcasts: "Podcasts",
  people: "People", quotes: "Quotes", journal: "Journal", projects: "Projects",
  ideas: "Ideas", collections: "Collections",
};
const EXTRA_FIELDS = {
  movies: ["director", "cast (array of up to 5 names)", "runtime_minutes", "budget", "box_office", "genre"],
  "tv-shows": ["creator", "cast (array of up to 5 names)", "seasons", "episodes", "network", "genre"],
  articles: ["author", "publication", "read_time_minutes"],
  "research-papers": ["authors (array)", "journal_or_conference", "publication_year", "field"],
  magazines: ["publisher", "issue"],
  games: ["developer", "publisher", "platforms (array)", "genre"],
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { category = "", query = "", url = "" } = req.body || {};
  if (!query && !url) return res.status(200).json({ found: false });

  const { TMDB_API_KEY, GEMINI_API_KEY } = process.env;

  try {
    let candidates = null;
    if (category === "movies" || category === "tv-shows") candidates = await tmdb(category, query, TMDB_API_KEY);
    else if (category === "anime" || category === "manga") candidates = await jikan(category, query);
    else if (category === "books") candidates = await openLibrary(query);
    else if (category === "youtube") candidates = await youtubeOembed(url || query);
    else if (category === "music" || category === "podcasts") candidates = await itunes(category, query);

    if (candidates && candidates.length) {
      return res.status(200).json({ found: true, candidates, detected_category: category, source: "direct-api" });
    }
  } catch (e) { console.warn("direct metadata API failed", e); }

  // Fallback: Gemini structures what it knows AND flags cross-category mismatches
  // (this is the path used for rooms without a dedicated free API above, or when
  // the direct API above returned nothing).
  if (GEMINI_API_KEY) {
    try {
      const categoryLabel = CATEGORY_LABELS[category] || category;
      const extraFieldList = EXTRA_FIELDS[category];
      const extraSpec = extraFieldList
        ? `Also include an "extra" object with these fields when known (omit unknowns, don't invent values): {${extraFieldList.map((f) => `"${f.split(" ")[0]}": ""`).join(", ")}}`
        : `Omit "extra" entirely.`;
      const otherSlugs = Object.keys(CATEGORY_LABELS).filter((s) => s !== category);

      const prompt = `Someone is adding "${url || query}" to the "${categoryLabel}" room of their personal archive.
The same title can mean different things across categories (e.g. "Kingdom" is a Korean series, a separate anime, and a video game). Confirm this is really a "${categoryLabel}" entry. If you're confident it's actually one of these instead — ${otherSlugs.join(", ")} — set "detected_category" to that slug and describe what it actually is.
Return ONLY valid JSON: {"title": "", "year": "", "description": "one or two sentences", "detected_category": "${category}"}
${extraSpec}
Do not include a poster_url field.`;

      const geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }) }
      );
      if (geminiRes.ok) {
        const json = await geminiRes.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        const parsed = JSON.parse(text.replace(/```json|```/g, "").trim());
        return res.status(200).json({ found: true, ...parsed, candidates: [parsed], source: "gemini" });
      }
    } catch (e) { console.warn("gemini metadata fetch failed", e); }
  }

  return res.status(200).json({ found: false, title: query });
}
