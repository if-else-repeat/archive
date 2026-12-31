// ============================================================
// ARCHIVE — Feed
// A chronological stream of everything you've archived, newest
// first — like a personal social feed.
// ============================================================

function postCardHTML(item, i) {
  const cat = window.ArchiveConfigHelpers.categoryFor(item.category);
  const color = window.ArchiveConfigHelpers.groupColor(cat ? cat.group : "watch");
  const date = item.added_at ? new Date(item.added_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
  const statusLbl = window.ArchiveConfigHelpers.statusLabel(item.status);
  const posterSrc = window.ArchiveAPI.getPosterObjectUrlSync(item);
  const noteText = item.notes || item.note || "";
  return `
  <a href="/library/${item.category}/${item.slug}" class="curved-card post-card block" style="animation-delay:${Math.min(i * 0.04, 0.4)}s">
    <div class="post-media art-fallback" style="background-color:${color}22;">
      ${posterSrc || item.poster_drive_id
        ? `<img src="${posterSrc}" data-poster-drive-id="${item.poster_drive_id || ""}" data-poster-fallback="${item.poster_url || ""}" alt=""/>`
        : `<span class="material-symbols-outlined text-5xl" style="color:${color}">${cat ? cat.icon : "bookmark"}</span>`}
    </div>
    <div class="p-4">
      <div class="flex flex-wrap items-center gap-2 mb-2">
        <span class="font-meta-mono text-[10px] uppercase px-2 py-1 rounded-full" style="background:${color};color:#0e0e0e;">${cat ? cat.label : item.category}</span>
        <span class="font-meta-mono text-[10px] text-surface-variant uppercase">${statusLbl}</span>
        ${item.score !== null && item.score !== undefined ? `<span class="font-meta-mono text-[10px] text-brut-yellow">${item.score}/10</span>` : ""}
        <span class="font-meta-mono text-[10px] text-surface-variant">${date}</span>
      </div>
      <h3 class="font-headline-md text-primary text-lg mb-1">${ArchiveUI.esc(item.title)}</h3>
      ${noteText ? `<p class="font-body-md text-surface-variant text-sm line-clamp-2">${ArchiveUI.esc(noteText)}</p>` : ""}
    </div>
  </a>`;
}

async function renderFeed() {
  const root = document.getElementById("feed-root");
  const items = await window.ArchiveAPI.fetchChronological();
  root.innerHTML = items.length
    ? items.map(postCardHTML).join("")
    : `<div class="folder-empty">NOTHING ARCHIVED YET</div>`;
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
