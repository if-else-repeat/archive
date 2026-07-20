// ============================================================
// ARCHIVE — Library
// One file, one route (/library/:path* -> library.html), three views
// picked by path depth:
//   /library                    -> grouped folder grid
//   /library/:category          -> room detail (poster/horizontal/info grid)
//   /library/:category/:item    -> single item + log timeline
// ============================================================

function pathSegments() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  const i = parts.indexOf("library");
  return i === -1 ? [] : parts.slice(i + 1);
}

// ---------------- depth 0: folder grid, grouped by color ----------------

function folderCardHTML(cat, count, color) {
  return `
  <a href="/library/${cat.slug}" class="folder-card" style="background:${color};">
    <span class="material-symbols-outlined icon text-2xl" style="color:#0e0e0e;">${cat.icon}</span>
    <span class="name">${cat.label}</span>
    <span class="count">${count ?? 0} KEPT</span>
  </a>`;
}

async function renderFolderGrid() {
  const root = document.getElementById("library-root");
  const counts = await window.ArchiveAPI.fetchCounts();
  const groups = window.ArchiveConfigHelpers.groupedCategories();
  root.innerHTML = groups.map((g) => `
    <div class="group-block">
      <div class="group-heading">
        <span class="group-dot" style="background:${g.color};"></span>
        <span class="font-meta-mono text-[11px] uppercase tracking-widest text-surface-variant">${g.label}</span>
      </div>
      <div class="folder-grid">
        ${g.rooms.map((cat) => folderCardHTML(cat, counts[cat.slug], g.color)).join("")}
      </div>
    </div>
  `).join("");
}

// ---------------- depth 1: room detail ----------------

let currentStatusFilter = null;

function posterCardHTML(item, cat, color) {
  return `
  <a href="/library/${cat.slug}/${item.slug}" class="curved-card poster-card block">
    <div class="art art-fallback" style="background-color:${color}22;">
      ${item.poster_url ? `<img src="${item.poster_url}" alt=""/>` : `<span class="material-symbols-outlined text-3xl" style="color:${color}">${cat.icon}</span>`}
    </div>
    <div class="p-2">
      <h4 class="font-body-md text-primary text-xs font-bold line-clamp-2">${item.title}</h4>
    </div>
  </a>`;
}
function horizontalCardHTML(item, cat, color) {
  return `
  <a href="/library/${cat.slug}/${item.slug}" class="curved-card horizontal-card block">
    <div class="art art-fallback" style="background-color:${color}22;">
      ${item.poster_url ? `<img src="${item.poster_url}" alt=""/>` : `<span class="material-symbols-outlined text-3xl" style="color:${color}">${cat.icon}</span>`}
    </div>
    <div class="p-3">
      <h4 class="font-body-md text-primary text-sm font-bold line-clamp-2">${item.title}</h4>
    </div>
  </a>`;
}
function infoCardHTML(item, cat, color) {
  return `
  <a href="/library/${cat.slug}/${item.slug}" class="curved-card block p-4 flex items-center gap-3">
    <span class="material-symbols-outlined text-2xl" style="color:${color}">${cat.icon}</span>
    <div class="flex-grow min-w-0">
      <h4 class="font-body-md text-primary text-sm font-bold truncate">${item.title}</h4>
      ${item.note ? `<p class="font-meta-mono text-[10px] text-surface-variant truncate">${item.note}</p>` : ""}
    </div>
  </a>`;
}

async function renderRoom(slug) {
  const cat = window.ArchiveConfigHelpers.categoryFor(slug);
  if (!cat) { document.getElementById("library-root").innerHTML = `<div class="folder-empty">ROOM NOT FOUND</div>`; return; }
  const arch = window.ARCHIVE_ARCHETYPES[cat.archetype];
  const color = window.ArchiveConfigHelpers.groupColor(cat.group);
  const root = document.getElementById("library-root");

  const chips = arch.statuses.length > 1
    ? `<div class="status-chip-row">
        <button class="status-chip js-status-filter ${!currentStatusFilter ? "active" : ""}" data-status="">All</button>
        ${arch.statuses.map((s) => `<button class="status-chip js-status-filter ${currentStatusFilter === s.value ? "active" : ""}" data-status="${s.value}">${s.label}</button>`).join("")}
      </div>` : "";

  root.innerHTML = `
    <a href="/library" class="inline-flex items-center gap-1 font-meta-mono text-[11px] text-surface-variant hover:text-primary mb-4">
      <span class="material-symbols-outlined text-base">arrow_back</span> LIBRARY
    </a>
    <div class="flex items-center justify-between mb-4">
      <div class="flex items-center gap-3">
        <span class="material-symbols-outlined text-2xl" style="color:${color}">${cat.icon}</span>
        <h2 class="font-headline-md text-primary uppercase">${cat.label}</h2>
      </div>
      <div id="room-add"></div>
    </div>
    ${chips}
    <div id="room-grid" class="${arch.gridStyle === "poster" ? "poster-grid" : arch.gridStyle === "horizontal" ? "horizontal-grid" : "info-grid"}"></div>
  `;
  document.getElementById("room-add").innerHTML = ArchiveUI.addButtonHTML(cat.slug);
  ArchiveUI.wireAddButtons();
  root.querySelectorAll(".js-status-filter").forEach((chip) => chip.addEventListener("click", () => { currentStatusFilter = chip.dataset.status || null; renderRoom(slug); }));

  const grid = document.getElementById("room-grid");
  const items = await window.ArchiveAPI.fetchItems(slug, { status: currentStatusFilter });
  if (!items.length) { grid.outerHTML = `<div class="folder-empty">FOLDER EMPTY</div>`; return; }
  const cardFn = arch.gridStyle === "poster" ? posterCardHTML : arch.gridStyle === "horizontal" ? horizontalCardHTML : infoCardHTML;
  grid.innerHTML = items.map((i) => cardFn(i, cat, color)).join("");
}

// ---------------- depth 2: item detail ----------------

function logEntryHTML(log) {
  const when = new Date(log.log_date || log.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const tag = log.episode_no ? `EP ${log.episode_no} · ` : log.page_no ? `PG ${log.page_no} · ` : "";
  return `<div class="log-entry"><div class="log-meta">${tag}${when}</div><p class="font-body-md text-primary text-sm mt-1">${log.note}</p></div>`;
}

function dateBadgesHTML(data) {
  const badges = [];
  if (data.scheduled_for) badges.push(["Scheduled", data.scheduled_for]);
  if (data.started_at) badges.push(["Started", data.started_at]);
  if (data.finished_at) badges.push(["Finished", data.finished_at]);
  if (!badges.length) return "";
  return `<div class="flex flex-wrap gap-2 mt-3">${badges.map(([label, d]) =>
    `<span class="font-meta-mono text-[10px] uppercase px-2.5 py-1.5 rounded-full bg-surface-container border border-surface-variant text-surface-variant">${label}: ${new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>`
  ).join("")}</div>`;
}

function extraMetaHTML(metadata) {
  if (!metadata) return "";
  const { description, ...extra } = metadata;
  const entries = Object.entries(extra).filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length));
  if (!entries.length) return "";
  return `<div class="grid grid-cols-2 gap-x-4 gap-y-2 mt-4">${entries.map(([key, val]) => `
    <div>
      <div class="font-meta-mono text-[9px] uppercase text-surface-variant tracking-wide">${key.replace(/_/g, " ")}</div>
      <div class="font-body-md text-primary text-sm">${Array.isArray(val) ? val.join(", ") : val}</div>
    </div>`).join("")}</div>`;
}

async function renderItem(category, itemSlug) {
  const cat = window.ArchiveConfigHelpers.categoryFor(category);
  const root = document.getElementById("library-root");
  if (!cat) { root.innerHTML = `<div class="folder-empty">ITEM NOT FOUND</div>`; return; }
  const color = window.ArchiveConfigHelpers.groupColor(cat.group);
  const arch = window.ARCHIVE_ARCHETYPES[cat.archetype];

  const data = await window.ArchiveAPI.fetchItemBySlug(category, itemSlug);
  if (!data) { root.innerHTML = `<div class="folder-empty">ITEM NOT FOUND</div>`; return; }

  const statusLabel = (arch.statuses.find((s) => s.value === data.status) || {}).label || data.status;
  const logs = data.id ? await window.ArchiveAPI.fetchLogs(data.id) : [];

  root.innerHTML = `
    <div class="flex items-center justify-between mb-6">
      <a href="/library/${category}" class="inline-flex items-center gap-1 font-meta-mono text-[11px] text-surface-variant hover:text-primary">
        <span class="material-symbols-outlined text-base">arrow_back</span> ${cat.label.toUpperCase()}
      </a>
      <div id="item-edit"></div>
    </div>
    <div class="flex flex-row gap-4 mb-8">
      <div class="poster-frame curved-card ${arch.gridStyle === "horizontal" ? "w-40 aspect-video" : "w-28 aspect-[2/3]"} art-fallback shrink-0 flex items-center justify-center overflow-hidden" style="background-color:${color}22;">
        ${data.poster_url ? `<img src="${data.poster_url}" class="w-full h-full object-cover"/>` : `<span class="material-symbols-outlined text-4xl" style="color:${color}">${cat.icon}</span>`}
        ${ArchiveUI.posterEditButtonHTML()}
      </div>
      <div class="flex-grow min-w-0">
        <span class="font-meta-mono text-[10px] uppercase" style="color:${color}">${cat.label}${data.year ? " · " + data.year : ""}</span>
        <h1 class="font-headline-md text-primary mt-1 mb-3">${data.title}</h1>
        <div id="status-editor" class="mb-1">
          <button id="status-pill-btn" class="status-pill active inline-flex items-center gap-1">${statusLabel} <span class="material-symbols-outlined text-sm">expand_more</span></button>
        </div>
        ${dateBadgesHTML(data)}
      </div>
    </div>
    ${data.metadata?.description ? `<p class="font-body-md text-surface-variant text-sm mb-2 max-w-prose">${data.metadata.description}</p>` : ""}
    ${extraMetaHTML(data.metadata)}
    ${arch.log?.enabled ? `
    <section class="mt-8 mb-8">
      <div class="flex items-center justify-between mb-4">
        <h3 class="font-headline-md text-primary uppercase">${arch.log.label}</h3>
        ${ArchiveUI.addLogButtonHTML()}
      </div>
      <div id="log-list">${logs.length ? logs.map(logEntryHTML).join("") : `<div class="folder-empty">NOTHING LOGGED YET</div>`}</div>
    </section>` : ""}
  `;
  window.onArchiveLogAdded = () => renderItem(category, itemSlug);
  ArchiveUI.wireAddLogButton(data.id, arch.log);
  document.getElementById("item-edit").innerHTML = ArchiveUI.editButtonHTML();
  ArchiveUI.wireEditButton(data, category);
  ArchiveUI.wirePosterEdit(data.id, () => renderItem(category, itemSlug));
  window.onArchiveItemAdded = () => renderItem(category, itemSlug);

  if (arch.statuses.length > 1) {
    document.getElementById("status-pill-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      const existing = document.getElementById("status-dropdown");
      if (existing) { existing.remove(); return; }
      const dropdown = document.createElement("div");
      dropdown.id = "status-dropdown";
      dropdown.className = "curved-card p-2 mt-2 flex flex-col gap-1 max-w-xs";
      dropdown.innerHTML = arch.statuses.map((s) =>
        `<button class="status-pill ${s.value === data.status ? "active" : ""} text-left" data-status="${s.value}">${s.label}</button>`
      ).join("");
      document.getElementById("status-editor").appendChild(dropdown);
      dropdown.querySelectorAll("button").forEach((btn) => {
        btn.addEventListener("click", async () => {
          await window.ArchiveAPI.updateItem(data.id, { status: btn.dataset.status });
          renderItem(category, itemSlug);
        });
      });
    });
  }
}

// ---------------- router ----------------

async function renderLibrary() {
  const segs = pathSegments();
  if (segs.length === 0) { renderFolderGrid(); window.onArchiveItemAdded = renderFolderGrid; }
  else if (segs.length === 1) { renderRoom(segs[0]); window.onArchiveItemAdded = () => renderRoom(segs[0]); }
  else { renderItem(segs[0], segs[1]); }
}

window.addEventListener("DOMContentLoaded", async () => {
  await window.ArchiveAuth.requireAuth().then((u) => { if (u) window.__archiveUserId = u.id || null; });
  ArchiveUI.mount("library");
  renderLibrary();
});
