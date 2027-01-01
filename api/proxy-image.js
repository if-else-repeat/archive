// ============================================================
// /api/proxy-image
// Vercel Serverless Function.
// GET /api/proxy-image?url=<encoded_https_image_url>
// Validates URL against trusted media domains so the browser
// can safely fetch and convert API posters to WebP for Drive.
// ============================================================

const ALLOWED_EXACT_HOSTS = new Set([
  "image.tmdb.org",
  "s4.anilist.co",
  "cdn.anilist.co",
  "cdn.myanimelist.net",
  "cdn.mangaupdates.com",
  "covers.openlibrary.org",
  "books.google.com",
  "assets.hardcover.app",
  "images.hardcover.app",
  "images.igdb.com",
  "is1-ssl.mzstatic.com",
  "comicvine.gamespot.com",
  "static.comicvine.com",
  "cf.geekdo-images.com",
  "i.ytimg.com",
  "img.youtube.com",
  "simkl.in",
]);

const ALLOWED_SUFFIXES = [
  ".tmdb.org",
  ".anilist.co",
  ".myanimelist.net",
  ".mangaupdates.com",
  ".openlibrary.org",
  ".hardcover.app",
  ".igdb.com",
  ".mzstatic.com",
  ".comicvine.com",
  ".geekdo-images.com",
  ".boardgamegeek.com",
  ".ytimg.com",
  ".youtube.com",
  ".simkl.in",
];

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB safety limit

export function isAllowedImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.toLowerCase();
  if (!host || host === "localhost" || /^[0-9.]+$/.test(host) || host.includes(":")) {
    return false;
  }

  if (ALLOWED_EXACT_HOSTS.has(host)) return true;
  if (ALLOWED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  return false;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (req.method !== "GET") {
    return res.status(405).json({ error: "GET only" });
  }

  const rawParam = req.query?.url;
  const targetUrl = Array.isArray(rawParam) ? String(rawParam[0] || "") : String(rawParam || "");

  if (!targetUrl) {
    return res.status(400).json({ error: "Missing url query parameter." });
  }
  if (!isAllowedImageUrl(targetUrl)) {
    return res.status(403).json({ error: "Image URL must be HTTPS from an allowed media domain." });
  }

  try {
    const upstream = await fetch(targetUrl, {
      redirect: "follow",
      headers: {
        "User-Agent": "ArchivePersonalTracker/1.0",
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
      },
    });

    // Re-validate final URL after any upstream redirect
    if (upstream.url && !isAllowedImageUrl(upstream.url)) {
      return res.status(403).json({ error: "Redirected image URL is not on an allowed domain." });
    }
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Upstream image error (${upstream.status}).` });
    }

    const contentType = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!contentType.startsWith("image/")) {
      return res.status(415).json({ error: "Upstream response is not an image." });
    }

    const contentLength = Number(upstream.headers.get("content-length") || "0");
    if (contentLength > MAX_BYTES) {
      return res.status(413).json({ error: "Image exceeds 10 MB limit." });
    }

    const arrayBuf = await upstream.arrayBuffer();
    if (arrayBuf.byteLength > MAX_BYTES) {
      return res.status(413).json({ error: "Image exceeds 10 MB limit." });
    }

    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "s-maxage=86400, stale-while-revalidate=604800");
    return res.status(200).send(Buffer.from(arrayBuf));
  } catch (err) {
    console.warn("[proxy-image] fetch failed:", err?.message || err);
    return res.status(502).json({ error: "Failed to fetch upstream image." });
  }
}
