// ============================================================
// ARCHIVE: Home Dynamic Bento Wall
// Pure visual media wall with zero text overlays.
// Every tile is a native link to its item detail page.
// Uses dense aspect-preserving grid masonry so every poster
// and 16:9 YouTube thumbnail renders uncropped at its native ratio.
// ============================================================

function detectAspect(item) {
  if (item.aspect_hint === "landscape" || item.aspect_hint === "portrait" || item.aspect_hint === "square") {
    return item.aspect_hint;
  }
  const cat = String(item.category || "").toLowerCase();
  const type = String(item.media_type || "").toLowerCase();
  const url = String(item.source_url || "");
  if (cat === "youtube" || type === "video" || type === "youtube" || item.source === "youtube" || /youtu\.?be/i.test(url)) {
    return "landscape";
  }
  if (["music", "podcasts", "boardgames", "boardgame"].includes(cat) || ["music", "podcast", "boardgame"].includes(type)) {
    return "square";
  }
  if (["movies", "tv-shows", "anime", "manga", "books", "comics", "games", "articles", "research-papers", "magazines"].includes(cat)
    || ["movie", "tv", "anime", "manga", "book", "comic", "game"].includes(type)) {
    return "portrait";
  }
  return "square";
}

function itemDetailHref(item) {
  const catSlug = encodeURIComponent(item.category || "movies");
  const itemSlug = encodeURIComponent(item.slug || item.id || "");
  return `/library/${catSlug}/${itemSlug}?from=home`;
}

function bentoTileHTML(item) {
  const cat = window.ArchiveConfigHelpers.categoryFor(item.category);
  const color = window.ArchiveConfigHelpers.groupColor(cat ? cat.group : "watch");
  const aspect = detectAspect(item);
  const posterSrc = window.ArchiveAPI.getPosterObjectUrlSync(item);
  const fallbackUrl = window.ArchiveAPI.normalizePosterUrl
    ? window.ArchiveAPI.normalizePosterUrl(item.poster_url || "")
    : (item.poster_url || "");
  const hasImage = Boolean(posterSrc || item.poster_drive_id || fallbackUrl);
  const href = itemDetailHref(item);

  return `
  <a
    href="${ArchiveUI.esc(href)}"
    class="bento-tile bento-${aspect}"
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

function spanTileToHeight(tile, rowUnit, rowGap) {
  if (!tile) return;
  const img = tile.querySelector("img");
  let contentHeight = 0;

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0 && tile.clientWidth > 0) {
    // Compute exact height from native aspect ratio so tiles never crop or leave vertical gaps
    contentHeight = Math.round((tile.clientWidth * img.naturalHeight) / img.naturalWidth);
  } else {
    const rect = tile.getBoundingClientRect();
    contentHeight = rect.height;
  }

  // Add top + bottom 2px borders (4px total)
  const totalHeight = contentHeight > 0 ? contentHeight + 4 : tile.clientWidth * 1.5;
  const span = Math.max(4, Math.ceil((totalHeight + rowGap) / (rowUnit + rowGap)));
  tile.style.gridRowEnd = `span ${span}`;
}

function applyNaturalAspectAndSpan(tile, img, wall) {
  if (!tile || !wall) return;
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const src = img.currentSrc || img.getAttribute("src") || "";
    // Ignore YouTube's silent 120x90 grey placeholder while fallback swaps to mqdefault.jpg
    if (/maxresdefault\.jpg/i.test(src) && img.naturalWidth <= 120 && img.naturalHeight <= 90) {
      return;
    }
    const ratio = img.naturalWidth / img.naturalHeight;
    let next = "portrait";
    if (ratio >= 1.28) next = "landscape";
    else if (ratio >= 0.85) next = "square";

    if (!tile.classList.contains(`bento-${next}`)) {
      tile.classList.remove("bento-portrait", "bento-square", "bento-landscape");
      tile.classList.add(`bento-${next}`);
    }
  }
  const { rowUnit, rowGap } = getGridMetrics(wall);
  spanTileToHeight(tile, rowUnit, rowGap);
}

let resizeRaf = 0;
function relayoutWall() {
  const wall = document.querySelector(".bento-wall");
  if (!wall) return;
  const { rowUnit, rowGap } = getGridMetrics(wall);
  wall.querySelectorAll(".bento-tile").forEach((tile) => spanTileToHeight(tile, rowUnit, rowGap));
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
  const wall = root.querySelector(".bento-wall");

  // Hydrate posters and wire native aspect-ratio sizing (never binds edit modal on click)
  window.ArchiveAPI.hydratePostersIn(root);

  wall.querySelectorAll(".bento-tile").forEach((tile) => {
    const img = tile.querySelector("img");
    if (img) {
      if (img.complete && img.naturalWidth > 0) {
        applyNaturalAspectAndSpan(tile, img, wall);
      } else {
        applyNaturalAspectAndSpan(tile, null, wall);
        img.addEventListener("load", () => applyNaturalAspectAndSpan(tile, img, wall));
        img.addEventListener("error", () => {
          setTimeout(() => applyNaturalAspectAndSpan(tile, null, wall), 0);
        });
      }
    } else {
      applyNaturalAspectAndSpan(tile, null, wall);
    }
  });

  // Final pass after layout settles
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
