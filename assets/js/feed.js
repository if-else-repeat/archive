// ============================================================
// ARCHIVE: Home Dynamic Bento Wall
// Pure visual media wall with zero text overlays.
// Clicking any tile opens the item detail and edit modal.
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

function applyNaturalAspect(img, tile) {
  if (!img || !tile || !img.naturalWidth || !img.naturalHeight) return;
  const ratio = img.naturalWidth / img.naturalHeight;
  let next = "portrait";
  if (ratio >= 1.28) next = "landscape";
  else if (ratio >= 0.85) next = "square";

  tile.classList.remove("bento-portrait", "bento-square", "bento-landscape");
  tile.classList.add(`bento-${next}`);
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

  return `
  <button
    type="button"
    class="bento-tile bento-${aspect} js-bento-tile"
    data-item-id="${ArchiveUI.esc(item.id)}"
    aria-label="${ArchiveUI.esc(item.title || "Open item")}"
  >${hasImage
    ? `<img src="${ArchiveUI.esc(posterSrc || fallbackUrl)}" data-poster-drive-id="${ArchiveUI.esc(item.poster_drive_id || "")}" data-poster-fallback="${ArchiveUI.esc(fallbackUrl)}" data-poster-title="${ArchiveUI.esc(item.title || "")}" referrerpolicy="no-referrer" loading="lazy" decoding="async" alt=""/>`
    : `<span class="material-symbols-outlined text-3xl" style="color:${color}">${cat ? cat.icon : "bookmark"}</span>`
  }</button>`;
}

async function renderFeed() {
  const root = document.getElementById("feed-root");
  if (!root) return;

  const items = await window.ArchiveAPI.fetchChronological(120);
  if (!items.length) {
    root.innerHTML = `<div class="folder-empty">NOTHING ARCHIVED YET</div>`;
    return;
  }

  const byId = new Map(items.map((item) => [item.id, item]));
  root.innerHTML = `<div class="bento-wall">${items.map(bentoTileHTML).join("")}</div>`;

  // Refine tile orientation from loaded image dimensions so every frame fits cleanly
  root.querySelectorAll(".bento-tile img").forEach((img) => {
    const tile = img.closest(".bento-tile");
    if (img.complete && img.naturalWidth > 0) {
      applyNaturalAspect(img, tile);
    } else {
      img.addEventListener("load", () => applyNaturalAspect(img, tile));
    }
  });

  root.querySelectorAll(".js-bento-tile").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = byId.get(btn.dataset.itemId);
      if (item) {
        window.ArchiveUI.openEditModal(item, item.category);
      }
    });
  });

  window.ArchiveAPI.hydratePostersIn(root);
}

window.addEventListener("DOMContentLoaded", async () => {
  await window.ArchiveAuth.requireAuth().then((u) => { if (u) window.__archiveUserId = u.id || u.uid || null; });
  ArchiveUI.mount("feed");
  renderFeed();
  window.onArchiveItemAdded = renderFeed;
  window.addEventListener("archive:data-synced", renderFeed);
  setTimeout(() => { window.ArchiveImporter?.maybeAutoSyncSimkl?.().catch(() => {}); }, 800);
});
