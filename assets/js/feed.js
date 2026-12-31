// ============================================================
// ARCHIVE: Home Dynamic Bento Wall
// Pure visual media wall with zero text overlays.
// Every tile is a native link to its item detail page, locked
// to its fixed media aspect ratio from config.js.
// ============================================================

function resolveTileRatio(item) {
  const cat = String(item.category || "").toLowerCase();
  const type = String(item.media_type || "").toLowerCase();
  const url = String(item.source_url || "");
  if (/youtube\.com\/shorts\//i.test(url) || type === "youtube_short" || cat === "youtube-shorts") {
    return window.getMediaAspectRatio("youtube_short");
  }
  if (cat === "youtube" || type === "video" || type === "youtube" || item.source === "youtube" || /youtu\.?be/i.test(url)) {
    return window.getMediaAspectRatio("youtube");
  }
  return window.getMediaAspectRatio(type || cat || "movie");
}

function tileSpanClass(ratioObj) {
  if (!ratioObj) return "bento-portrait";
  if (ratioObj.className === "aspect-ratio-16-9") return "bento-landscape";
  if (ratioObj.className === "aspect-ratio-1-1") return "bento-square";
  return "bento-portrait";
}

function itemDetailHref(item) {
  const catSlug = encodeURIComponent(item.category || "movies");
  const itemSlug = encodeURIComponent(item.slug || item.id || "");
  return `/library/${catSlug}/${itemSlug}?from=home`;
}

function bentoTileHTML(item) {
  const cat = window.ArchiveConfigHelpers.categoryFor(item.category);
  const color = window.ArchiveConfigHelpers.groupColor(cat ? cat.group : "watch");
  const ratioObj = resolveTileRatio(item);
  const spanClass = tileSpanClass(ratioObj);
  const posterSrc = window.ArchiveAPI.getPosterObjectUrlSync(item);
  const fallbackUrl = window.ArchiveAPI.normalizePosterUrl
    ? window.ArchiveAPI.normalizePosterUrl(item.poster_url || "")
    : (item.poster_url || "");
  const hasImage = Boolean(posterSrc || item.poster_drive_id || fallbackUrl);
  const href = itemDetailHref(item);

  return `
  <a
    href="${ArchiveUI.esc(href)}"
    class="bento-tile ${spanClass} ${ratioObj.className}"
    data-ratio="${ratioObj.ratio}"
    aria-label="${ArchiveUI.esc(item.title || "Open item")}"
  >${hasImage
    ? `<img src="${ArchiveUI.esc(posterSrc || fallbackUrl)}" data-poster-drive-id="${ArchiveUI.esc(item.poster_drive_id || "")}" data-poster-fallback="${ArchiveUI.esc(fallbackUrl)}" data-poster-title="${ArchiveUI.esc(item.title || "")}" referrerpolicy="no-referrer" loading="lazy" decoding="async" alt=""/>`
    : `<span class="material-symbols-outlined text-3xl" style="color:${color}">${cat ? cat.icon : "bookmark"}</span>`
  }</a>`;
}

function getGridMetrics(wall) {
  const styles = window.getComputedStyle(wall);
  const rowUnit = parseFloat(styles.gridAutoRows) || 4;
  const rowGap = parseFloat(styles.rowGap || styles.gap) || 6;
  return { rowUnit, rowGap };
}

function spanTileToLockedRatio(tile, rowUnit, rowGap) {
  if (!tile || tile.clientWidth <= 0) return;
  const ratio = parseFloat(tile.dataset.ratio) || (2 / 3);
  const contentHeight = Math.round(tile.clientWidth / ratio);
  const totalHeight = contentHeight + 4;
  const span = Math.max(4, Math.ceil((totalHeight + rowGap) / (rowUnit + rowGap)));
  tile.style.gridRowEnd = `span ${span}`;
}

let resizeRaf = 0;
function relayoutWall() {
  const wall = document.querySelector(".bento-wall");
  if (!wall) return;
  const { rowUnit, rowGap } = getGridMetrics(wall);
  wall.querySelectorAll(".bento-tile").forEach((tile) => spanTileToLockedRatio(tile, rowUnit, rowGap));
}

async function renderFeed() {
  const root = document.getElementById("feed-root");
  if (!root) return;

  const items = await window.ArchiveAPI.fetchChronological(120);
  if (!items.length) {
    root.innerHTML = `<div class="folder-empty">NOTHING ARCHIVED YET</div>`;
    return;
  }

  root.innerHTML = `<div class="bento-wall">${items.map(bentoTileHTML).join("")}</div>`;
  window.ArchiveAPI.hydratePostersIn(root);
  relayoutWall();
  requestAnimationFrame(relayoutWall);
}

window.addEventListener("resize", () => {
  if (resizeRaf) cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(relayoutWall);
});

window.addEventListener("DOMContentLoaded", async () => {
  await window.ArchiveAuth.requireAuth().then((u) => { if (u) window.__archiveUserId = u.id || u.uid || null; });
  ArchiveUI.mount("feed");
  renderFeed();
  window.onArchiveItemAdded = renderFeed;
  window.addEventListener("archive:data-synced", renderFeed);
  setTimeout(() => { window.ArchiveImporter?.maybeAutoSyncSimkl?.().catch(() => {}); }, 800);
});
