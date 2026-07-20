// ============================================================
// ARCHIVE — Feed
// A chronological stream of everything you've archived, newest
// first — like a personal social feed. No section labels.
// ============================================================

function postCardHTML(item, i) {
  const cat = window.ArchiveConfigHelpers.categoryFor(item.category);
  const color = window.ArchiveConfigHelpers.groupColor(cat ? cat.group : "watch");
  const date = item.added_at ? new Date(item.added_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
  return `
  <a href="/library/${item.category}/${item.slug}" class="curved-card post-card block" style="animation-delay:${Math.min(i * 0.04, 0.4)}s">
    <div class="post-media art-fallback" style="background-color:${color}22;">
      ${item.poster_url ? `<img src="${item.poster_url}" alt=""/>` : `<span class="material-symbols-outlined text-5xl" style="color:${color}">${cat ? cat.icon : "bookmark"}</span>`}
    </div>
    <div class="p-4">
      <div class="flex items-center gap-2 mb-2">
        <span class="font-meta-mono text-[10px] uppercase px-2 py-1 rounded-full" style="background:${color};color:#0e0e0e;">${cat ? cat.label : item.category}</span>
        <span class="font-meta-mono text-[10px] text-surface-variant">${date}</span>
      </div>
      <h3 class="font-headline-md text-primary text-lg mb-1">${item.title}</h3>
      ${item.note ? `<p class="font-body-md text-surface-variant text-sm line-clamp-2">${item.note}</p>` : ""}
    </div>
  </a>`;
}

async function renderFeed() {
  const root = document.getElementById("feed-root");
  const items = await window.ArchiveAPI.fetchChronological();
  root.innerHTML = items.length
    ? items.map(postCardHTML).join("")
    : `<div class="folder-empty">NOTHING ARCHIVED YET</div>`;
}

window.addEventListener("DOMContentLoaded", async () => {
  await window.ArchiveAuth.requireAuth().then((u) => { if (u) window.__archiveUserId = u.id || null; });
  ArchiveUI.mount("feed");
  renderFeed();
  window.onArchiveItemAdded = renderFeed;
});
