// ============================================================
// ARCHIVE — Library
// One file, one route (/library/:path* -> library.html), three views:
//   /library                    -> grouped folder grid + custom lists
//   /library/:category          -> room detail (status/list filters)
//   /library/:category/:item    -> single item + seasons/episodes + history
// ============================================================

function pathSegments() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  const i = parts.indexOf("library");
  return i === -1 ? [] : parts.slice(i + 1);
}

function posterImgHTML(item, cat, color, iconClass = "text-3xl") {
  const src = window.ArchiveAPI.getPosterObjectUrlSync(item);
  if (src || item.poster_drive_id) {
    return `<img src="${src}" data-poster-drive-id="${item.poster_drive_id || ""}" data-poster-fallback="${ArchiveUI.esc(item.poster_url || "")}" class="w-full h-full object-cover" alt=""/>`;
  }
  return `<span class="material-symbols-outlined ${iconClass}" style="color:${color}">${cat ? cat.icon : "bookmark"}</span>`;
}

// ---------------- depth 0: folder grid + custom lists ----------------

let activeCustomListId = null;

function folderCardHTML(cat, count, color) {
  return `
  <a href="/library/${cat.slug}" class="folder-card" style="background:${color};">
    <span class="material-symbols-outlined icon text-2xl" style="color:#0e0e0e;">${cat.icon}</span>
    <span class="name">${ArchiveUI.esc(cat.label)}</span>
    <span class="count">${count ?? 0} KEPT</span>
  </a>`;
}

async function renderFolderGrid() {
  const root = document.getElementById("library-root");
  const [counts, lists] = await Promise.all([
    window.ArchiveAPI.fetchCounts(),
    window.ArchiveAPI.fetchLists(),
  ]);
  const groups = window.ArchiveConfigHelpers.groupedCategories();

  let listItemsHTML = "";
  if (activeCustomListId) {
    const filtered = await window.ArchiveAPI.fetchItems(null, { listId: activeCustomListId });
    const listObj = lists.find((l) => l.id === activeCustomListId);
    listItemsHTML = `
      <div class="mt-4">
        <div class="flex items-center justify-between mb-3">
          <span class="font-meta-mono text-[10px] uppercase text-brut-yellow">${ArchiveUI.esc(listObj?.name || "List")} (${filtered.length})</span>
          <button id="clear-list-filter" class="brut-btn-sm">Clear</button>
        </div>
        ${filtered.length
          ? `<div class="poster-grid">${filtered.map((item) => {
              const cat = window.ArchiveConfigHelpers.categoryFor(item.category) || window.ARCHIVE_CATEGORIES[0];
              const color = window.ArchiveConfigHelpers.groupColor(cat.group);
              return posterCardHTML(item, cat, color);
            }).join("")}</div>`
          : `<div class="folder-empty">LIST EMPTY</div>`}
      </div>`;
  }

  root.innerHTML = groups.map((g) => `
    <div class="group-block">
      <div class="group-heading">
        <span class="group-dot" style="background:${g.color};"></span>
        <span class="font-meta-mono text-[11px] uppercase tracking-widest text-surface-variant">${ArchiveUI.esc(g.label)}</span>
      </div>
      <div class="folder-grid">
        ${g.rooms.map((cat) => folderCardHTML(cat, counts[cat.slug], g.color)).join("")}
      </div>
    </div>
  `).join("") + `
    <div class="group-block mt-8">
      <div class="flex items-center justify-between mb-3">
        <div class="group-heading mb-0">
          <span class="group-dot" style="background:#FFFF00;"></span>
          <span class="font-meta-mono text-[11px] uppercase tracking-widest text-surface-variant">Custom Lists</span>
        </div>
        <div id="grid-add-wrap">${ArchiveUI.addButtonHTML("movies")}</div>
      </div>
      <div class="flex flex-wrap gap-2 mb-3">
        ${lists.map((l) => `
          <div class="inline-flex items-center">
            <button class="list-chip js-grid-list-filter ${activeCustomListId === l.id ? "active" : ""}" data-list-id="${ArchiveUI.esc(l.id)}">${ArchiveUI.esc(l.name)}</button>
            <button class="brut-btn-sm js-rename-list" data-list-id="${ArchiveUI.esc(l.id)}" data-list-name="${ArchiveUI.esc(l.name)}" title="Rename">✎</button>
            <button class="brut-btn-sm danger js-delete-list" data-list-id="${ArchiveUI.esc(l.id)}" title="Delete">×</button>
          </div>`).join("")}
      </div>
      <form id="grid-new-list-form" class="flex gap-2 max-w-sm">
        <input id="grid-new-list-name" class="field-input text-sm" placeholder="Create custom list..." type="text"/>
        <button type="submit" class="brut-btn-sm primary shrink-0">+ List</button>
      </form>
      ${listItemsHTML}
    </div>`;

  ArchiveUI.wireAddButtons();
  window.ArchiveAPI.hydratePostersIn(root);

  document.getElementById("grid-new-list-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("grid-new-list-name");
    const name = input.value.trim();
    if (!name) return;
    await window.ArchiveAPI.createList(name);
    input.value = "";
    renderFolderGrid();
  });

  root.querySelectorAll(".js-grid-list-filter").forEach((btn) => btn.addEventListener("click", () => {
    const id = btn.dataset.listId;
    activeCustomListId = activeCustomListId === id ? null : id;
    renderFolderGrid();
  }));
  document.getElementById("clear-list-filter")?.addEventListener("click", () => {
    activeCustomListId = null;
    renderFolderGrid();
  });
  root.querySelectorAll(".js-rename-list").forEach((btn) => btn.addEventListener("click", async () => {
    const next = window.prompt("Rename list:", btn.dataset.listName || "");
    if (next && next.trim()) {
      await window.ArchiveAPI.renameList(btn.dataset.listId, next.trim());
      renderFolderGrid();
    }
  }));
  root.querySelectorAll(".js-delete-list").forEach((btn) => btn.addEventListener("click", async () => {
    if (activeCustomListId === btn.dataset.listId) activeCustomListId = null;
    await window.ArchiveAPI.deleteList(btn.dataset.listId);
    renderFolderGrid();
  }));
}

// ---------------- depth 1: room detail ----------------

let currentStatusFilter = null;
let currentRoomListFilter = null;

function posterCardHTML(item, cat, color) {
  return `
  <a href="/library/${cat.slug}/${item.slug}" class="curved-card poster-card block">
    <div class="art art-fallback" style="background-color:${color}22;">
      ${posterImgHTML(item, cat, color, "text-3xl")}
    </div>
    <div class="p-2">
      <h4 class="font-body-md text-primary text-xs font-bold line-clamp-2">${ArchiveUI.esc(item.title)}</h4>
      ${item.score !== null && item.score !== undefined ? `<div class="font-meta-mono text-[9px] text-brut-yellow mt-0.5">${item.score}/10</div>` : ""}
    </div>
  </a>`;
}
function horizontalCardHTML(item, cat, color) {
  return `
  <a href="/library/${cat.slug}/${item.slug}" class="curved-card horizontal-card block">
    <div class="art art-fallback" style="background-color:${color}22;">
      ${posterImgHTML(item, cat, color, "text-3xl")}
    </div>
    <div class="p-3">
      <h4 class="font-body-md text-primary text-sm font-bold line-clamp-2">${ArchiveUI.esc(item.title)}</h4>
    </div>
  </a>`;
}
function infoCardHTML(item, cat, color) {
  const noteText = item.notes || item.note || "";
  return `
  <a href="/library/${cat.slug}/${item.slug}" class="curved-card block p-4 flex items-center gap-3">
    <span class="material-symbols-outlined text-2xl" style="color:${color}">${cat.icon}</span>
    <div class="flex-grow min-w-0">
      <h4 class="font-body-md text-primary text-sm font-bold truncate">${ArchiveUI.esc(item.title)}</h4>
      ${noteText ? `<p class="font-meta-mono text-[10px] text-surface-variant truncate">${ArchiveUI.esc(noteText)}</p>` : ""}
    </div>
  </a>`;
}

async function renderRoom(slug) {
  const cat = window.ArchiveConfigHelpers.categoryFor(slug);
  if (!cat) { document.getElementById("library-root").innerHTML = `<div class="folder-empty">ROOM NOT FOUND</div>`; return; }
  const arch = window.ARCHIVE_ARCHETYPES[cat.archetype];
  const color = window.ArchiveConfigHelpers.groupColor(cat.group);
  const root = document.getElementById("library-root");
  const lists = await window.ArchiveAPI.fetchLists();

  const chips = arch.statuses.length > 1
    ? `<div class="status-chip-row">
        <button class="status-chip js-status-filter ${!currentStatusFilter ? "active" : ""}" data-status="">All</button>
        ${arch.statuses.map((s) => `<button class="status-chip js-status-filter ${currentStatusFilter === s.value ? "active" : ""}" data-status="${s.value}">${ArchiveUI.esc(s.label)}</button>`).join("")}
      </div>` : "";

  const listChips = lists.length
    ? `<div class="status-chip-row">
        <button class="list-chip js-room-list-filter ${!currentRoomListFilter ? "active" : ""}" data-list-id="">All Lists</button>
        ${lists.map((l) => `<button class="list-chip js-room-list-filter ${currentRoomListFilter === l.id ? "active" : ""}" data-list-id="${ArchiveUI.esc(l.id)}">${ArchiveUI.esc(l.name)}</button>`).join("")}
      </div>` : "";

  root.innerHTML = `
    <a href="/library" class="inline-flex items-center gap-1 font-meta-mono text-[11px] text-surface-variant hover:text-primary mb-4">
      <span class="material-symbols-outlined text-base">arrow_back</span> LIBRARY
    </a>
    <div class="flex items-center justify-between mb-4">
      <div class="flex items-center gap-3">
        <span class="material-symbols-outlined text-2xl" style="color:${color}">${cat.icon}</span>
        <h2 class="font-headline-md text-primary uppercase">${ArchiveUI.esc(cat.label)}</h2>
      </div>
      <div id="room-add"></div>
    </div>
    ${chips}
    ${listChips}
    <div id="room-grid" class="${arch.gridStyle === "poster" ? "poster-grid" : arch.gridStyle === "horizontal" ? "horizontal-grid" : "info-grid"}"></div>
  `;
  document.getElementById("room-add").innerHTML = ArchiveUI.addButtonHTML(cat.slug);
  ArchiveUI.wireAddButtons();
  root.querySelectorAll(".js-status-filter").forEach((chip) => chip.addEventListener("click", () => { currentStatusFilter = chip.dataset.status || null; renderRoom(slug); }));
  root.querySelectorAll(".js-room-list-filter").forEach((chip) => chip.addEventListener("click", () => { currentRoomListFilter = chip.dataset.listId || null; renderRoom(slug); }));

  const grid = document.getElementById("room-grid");
  const items = await window.ArchiveAPI.fetchItems(slug, { status: currentStatusFilter, listId: currentRoomListFilter });
  if (!items.length) { grid.outerHTML = `<div class="folder-empty">FOLDER EMPTY</div>`; return; }
  const cardFn = arch.gridStyle === "poster" ? posterCardHTML : arch.gridStyle === "horizontal" ? horizontalCardHTML : infoCardHTML;
  grid.innerHTML = items.map((i) => cardFn(i, cat, color)).join("");
  window.ArchiveAPI.hydratePostersIn(grid);
}

// ---------------- depth 2: item detail ----------------

function logEntryHTML(log) {
  const when = new Date(log.log_date || log.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const tag = log.episode_no ? `EP ${log.episode_no} · ` : log.page_no ? `PG ${log.page_no} · ` : "";
  return `<div class="log-entry"><div class="log-meta">${tag}${when}</div><p class="font-body-md text-primary text-sm mt-1">${ArchiveUI.esc(log.note)}</p></div>`;
}

function historyRowHTML(h) {
  const when = new Date(h.timestamp).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const actionLabel = String(h.action || "event").replace(/_/g, " ");
  return `
    <div class="history-row action-${ArchiveUI.esc(h.action || "")}">
      <div class="font-meta-mono text-[10px] text-surface-variant uppercase">${ArchiveUI.esc(actionLabel)} · ${when}</div>
      ${h.details ? `<div class="font-body-md text-primary text-sm">${ArchiveUI.esc(h.details)}</div>` : ""}
    </div>`;
}

function dateBadgesHTML(data) {
  const badges = [];
  if (data.started_at) badges.push(["Started", data.started_at]);
  if (data.completed_at) badges.push(["Completed", data.completed_at]);
  if (!badges.length) return "";
  return `<div class="flex flex-wrap gap-2 mt-3">${badges.map(([label, d]) =>
    `<span class="metric-chip">${label}: ${new Date(d + (d.length === 10 ? "T00:00:00" : "")).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>`
  ).join("")}</div>`;
}

function extraMetaHTML(data) {
  const entries = [];
  if (data.source && data.source !== "manual") entries.push(["Source", data.source.toUpperCase()]);
  if (data.release_date) entries.push(["Release", data.release_date]);
  if (data.creators?.length) entries.push(["Creators", data.creators.join(", ")]);
  if (data.genres?.length) entries.push(["Genres", data.genres.join(", ")]);
  if (data.external_ids && Object.keys(data.external_ids).length) {
    const ext = Object.entries(data.external_ids).filter(([, v]) => v).map(([k, v]) => `${k.toUpperCase()}: ${v}`).join(" · ");
    if (ext) entries.push(["IDs", ext]);
  }
  if (!entries.length) return "";
  return `<div class="grid grid-cols-2 gap-x-4 gap-y-2 mt-4">${entries.map(([key, val]) => `
    <div>
      <div class="font-meta-mono text-[9px] uppercase text-surface-variant tracking-wide">${ArchiveUI.esc(key)}</div>
      <div class="font-body-md text-primary text-sm">${ArchiveUI.esc(val)}</div>
    </div>`).join("")}</div>`;
}

const openSeasonsMap = new Map();

function tvSeasonsHTML(data) {
  if (data.media_type !== "tv") return "";
  const seasons = data.seasons || [];
  if (!seasons.length) {
    return `
      <section class="mt-8 mb-8">
        <div class="flex items-center justify-between mb-3">
          <h3 class="font-headline-md text-primary uppercase">Seasons & Episodes</h3>
          ${data.source === "tmdb" && data.external_id ? `<button id="load-tv-seasons-btn" class="brut-btn-sm primary">Fetch Seasons</button>` : ""}
        </div>
        <div class="folder-empty">NO SEASON DATA YET</div>
      </section>`;
  }

  return `
    <section class="mt-8 mb-8" id="tv-seasons-section">
      <div class="flex items-center justify-between mb-4">
        <h3 class="font-headline-md text-primary uppercase">Seasons & Episodes</h3>
        <span class="metric-chip">${data.progress || 0}${data.total_units ? " / " + data.total_units : ""} ep watched</span>
      </div>
      <div>
        ${seasons.map((s) => {
          const watchedSet = new Set(s.watched_episodes || []);
          const key = `${data.id}:${s.season_number}`;
          const isOpen = openSeasonsMap.get(key) === true;
          const totalEp = s.episodes?.length || s.episode_count || 0;
          const allWatched = totalEp > 0 && watchedSet.size >= totalEp;
          return `
          <div class="season-block ${isOpen ? "open" : ""}" data-season="${s.season_number}">
            <div class="season-head js-season-toggle" data-season="${s.season_number}">
              <div>
                <div class="font-body-md text-primary text-sm font-bold">${ArchiveUI.esc(s.name)}</div>
                <div class="font-meta-mono text-[10px] text-surface-variant uppercase">${watchedSet.size} / ${totalEp} watched${s.air_date ? " · " + s.air_date : ""}</div>
              </div>
              <div class="flex items-center gap-2">
                <button type="button" class="brut-btn-sm js-season-mark-all" data-season="${s.season_number}" data-watched="${allWatched ? "0" : "1"}">${allWatched ? "Clear All" : "Mark All"}</button>
                <span class="material-symbols-outlined text-base">${isOpen ? "expand_less" : "expand_more"}</span>
              </div>
            </div>
            ${isOpen ? `
              <div class="episode-list" id="season-eps-${s.season_number}">
                ${s.episodes?.length
                  ? s.episodes.map((ep) => `
                    <label class="episode-row">
                      <input type="checkbox" class="js-ep-toggle" data-season="${s.season_number}" data-ep="${ep.episode_number}" ${watchedSet.has(ep.episode_number) ? "checked" : ""}/>
                      <div class="min-w-0 flex-grow">
                        <div class="font-body-md text-primary text-sm"><span class="font-meta-mono text-[10px] text-brut-yellow mr-1">E${ep.episode_number}</span> ${ArchiveUI.esc(ep.name)}</div>
                        <div class="font-meta-mono text-[9px] text-surface-variant uppercase">${ep.air_date || ""}${ep.runtime ? " · " + ep.runtime + " min" : ""}</div>
                        ${ep.overview ? `<p class="font-body-md text-surface-variant text-xs mt-1">${ArchiveUI.esc(ep.overview)}</p>` : ""}
                      </div>
                    </label>`).join("")
                  : `<div class="p-3 font-meta-mono text-[10px] text-surface-variant uppercase">Loading episodes...</div>`}
              </div>` : ""}
          </div>`;
        }).join("")}
      </div>
    </section>`;
}

async function renderItem(category, itemSlug) {
  const cat = window.ArchiveConfigHelpers.categoryFor(category);
  const root = document.getElementById("library-root");
  if (!cat) { root.innerHTML = `<div class="folder-empty">ITEM NOT FOUND</div>`; return; }
  const color = window.ArchiveConfigHelpers.groupColor(cat.group);
  const arch = window.ARCHIVE_ARCHETYPES[cat.archetype];

  const data = await window.ArchiveAPI.fetchItemBySlug(category, itemSlug);
  if (!data) { root.innerHTML = `<div class="folder-empty">ITEM NOT FOUND</div>`; return; }

  const [logs, history, lists] = await Promise.all([
    window.ArchiveAPI.fetchLogs(data.id),
    window.ArchiveAPI.fetchHistory(data.id, 30),
    window.ArchiveAPI.fetchLists(),
  ]);

  const statusLbl = window.ArchiveConfigHelpers.statusLabel(data.status);
  const assignedIds = new Set(data.list_ids || []);
  const unitText = data.unit_label ? ` ${data.unit_label}` : "";
  const overview = data.overview || data.metadata?.description || "";

  root.innerHTML = `
    <div class="flex items-center justify-between mb-6">
      <a href="/library/${category}" class="inline-flex items-center gap-1 font-meta-mono text-[11px] text-surface-variant hover:text-primary">
        <span class="material-symbols-outlined text-base">arrow_back</span> ${ArchiveUI.esc(cat.label.toUpperCase())}
      </a>
      <div id="item-edit"></div>
    </div>
    <div class="flex flex-row gap-4 mb-6">
      <div class="poster-frame curved-card ${arch.gridStyle === "horizontal" ? "w-40 aspect-video" : "w-28 aspect-[2/3]"} art-fallback shrink-0 flex items-center justify-center overflow-hidden" style="background-color:${color}22;">
        ${posterImgHTML(data, cat, color, "text-4xl")}
        ${ArchiveUI.posterEditButtonHTML()}
      </div>
      <div class="flex-grow min-w-0">
        <span class="font-meta-mono text-[10px] uppercase" style="color:${color}">${ArchiveUI.esc(cat.label)}${data.year ? " · " + ArchiveUI.esc(data.year) : ""}${data.is_manual ? " · MANUAL" : ""}</span>
        <h1 class="font-headline-md text-primary mt-1 mb-3">${ArchiveUI.esc(data.title)}</h1>
        <div id="status-editor" class="mb-2">
          <button id="status-pill-btn" class="status-pill active inline-flex items-center gap-1">${ArchiveUI.esc(statusLbl)} <span class="material-symbols-outlined text-sm">expand_more</span></button>
        </div>
        <div class="flex flex-wrap gap-2 mt-2">
          ${data.score !== null && data.score !== undefined ? `<span class="metric-chip" style="border-color:#FFFF00;color:#FFFF00;">SCORE ${data.score}/10</span>` : ""}
          <span class="metric-chip">PROGRESS ${data.progress || 0}${data.total_units ? " / " + data.total_units : ""}${unitText}</span>
          <button id="bump-progress-btn" class="brut-btn-sm" title="Increment progress">+1</button>
          <span class="metric-chip">REPEATS ${data.repeats || 0}</span>
          <button id="bump-repeat-btn" class="brut-btn-sm" title="Log rewatch/reread">+1 Repeat</button>
        </div>
        ${dateBadgesHTML(data)}
      </div>
    </div>

    ${overview ? `<p class="font-body-md text-surface-variant text-sm mb-3 max-w-prose">${ArchiveUI.esc(overview)}</p>` : ""}
    ${data.notes ? `<div class="curved-card p-4 mb-4"><div class="font-meta-mono text-[9px] uppercase text-surface-variant mb-1">Personal Notes</div><p class="font-body-md text-primary text-sm whitespace-pre-wrap">${ArchiveUI.esc(data.notes)}</p></div>` : ""}
    ${extraMetaHTML(data)}

    ${lists.length ? `
    <section class="mt-6">
      <div class="font-meta-mono text-[9px] uppercase text-surface-variant tracking-wide mb-2">Custom Lists</div>
      <div class="flex flex-wrap gap-2">
        ${lists.map((l) => `<button class="list-chip js-item-list-toggle ${assignedIds.has(l.id) ? "active" : ""}" data-list-id="${ArchiveUI.esc(l.id)}">${ArchiveUI.esc(l.name)}</button>`).join("")}
      </div>
    </section>` : ""}

    ${tvSeasonsHTML(data)}

    ${arch.log?.enabled ? `
    <section class="mt-8 mb-8">
      <div class="flex items-center justify-between mb-4">
        <h3 class="font-headline-md text-primary uppercase">${ArchiveUI.esc(arch.log.label)}</h3>
        ${ArchiveUI.addLogButtonHTML()}
      </div>
      <div id="log-list">${logs.length ? logs.map(logEntryHTML).join("") : `<div class="folder-empty">NOTHING LOGGED YET</div>`}</div>
    </section>` : ""}

    <section class="mt-8 mb-8">
      <h3 class="font-headline-md text-primary uppercase mb-4">Tracking History</h3>
      <div id="history-list">${history.length ? history.map(historyRowHTML).join("") : `<div class="folder-empty">NO HISTORY YET</div>`}</div>
    </section>
  `;

  window.ArchiveAPI.hydratePostersIn(root);

  window.onArchiveLogAdded = () => renderItem(category, itemSlug);
  ArchiveUI.wireAddLogButton(data.id, arch.log);
  document.getElementById("item-edit").innerHTML = ArchiveUI.editButtonHTML();
  ArchiveUI.wireEditButton(data, category);
  ArchiveUI.wirePosterEdit(data.id, () => renderItem(category, itemSlug));
  window.onArchiveItemAdded = () => renderItem(category, itemSlug);

  // Quick +1 progress & +1 repeat
  document.getElementById("bump-progress-btn")?.addEventListener("click", async () => {
    const next = (data.progress || 0) + 1;
    await window.ArchiveAPI.updateItem(data.id, { progress: next });
    renderItem(category, itemSlug);
  });
  document.getElementById("bump-repeat-btn")?.addEventListener("click", async () => {
    const next = (data.repeats || 0) + 1;
    await window.ArchiveAPI.updateItem(data.id, { repeats: next });
    renderItem(category, itemSlug);
  });

  // Status dropdown (Future / Present / Past / Paused / Dropped)
  if (arch.statuses.length > 1) {
    document.getElementById("status-pill-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      const existing = document.getElementById("status-dropdown");
      if (existing) { existing.remove(); return; }
      const dropdown = document.createElement("div");
      dropdown.id = "status-dropdown";
      dropdown.className = "curved-card p-2 mt-2 flex flex-col gap-1 max-w-xs";
      dropdown.innerHTML = arch.statuses.map((s) =>
        `<button class="status-pill ${s.value === data.status ? "active" : ""} text-left" data-status="${s.value}">${ArchiveUI.esc(s.label)}</button>`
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

  // Quick custom list toggles
  root.querySelectorAll(".js-item-list-toggle").forEach((btn) => btn.addEventListener("click", async () => {
    const lid = btn.dataset.listId;
    const set = new Set(data.list_ids || []);
    if (set.has(lid)) set.delete(lid);
    else set.add(lid);
    await window.ArchiveAPI.setItemLists(data.id, [...set]);
    renderItem(category, itemSlug);
  }));

  // TV Seasons fetch & episode checklist
  document.getElementById("load-tv-seasons-btn")?.addEventListener("click", async (e) => {
    e.currentTarget.textContent = "Loading...";
    await window.ArchiveAPI.ensureTvSeasons(data.id);
    renderItem(category, itemSlug);
  });

  root.querySelectorAll(".js-season-mark-all").forEach((btn) => btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    const sNum = Number(btn.dataset.season);
    const watched = btn.dataset.watched === "1";
    await window.ArchiveAPI.markSeasonWatched(data.id, sNum, watched);
    renderItem(category, itemSlug);
  }));

  root.querySelectorAll(".js-season-toggle").forEach((head) => head.addEventListener("click", async () => {
    const sNum = Number(head.dataset.season);
    const key = `${data.id}:${sNum}`;
    const nextOpen = !(openSeasonsMap.get(key) === true);
    openSeasonsMap.set(key, nextOpen);
    if (nextOpen) {
      await window.ArchiveAPI.loadSeasonEpisodes(data.id, sNum);
    }
    renderItem(category, itemSlug);
  }));

  root.querySelectorAll(".js-ep-toggle").forEach((cb) => cb.addEventListener("change", async () => {
    await window.ArchiveAPI.toggleEpisodeWatched(data.id, Number(cb.dataset.season), Number(cb.dataset.ep));
    renderItem(category, itemSlug);
  }));
}

// ---------------- router ----------------

async function renderLibrary() {
  const segs = pathSegments();
  if (segs.length === 0) { renderFolderGrid(); window.onArchiveItemAdded = renderFolderGrid; }
  else if (segs.length === 1) { renderRoom(segs[0]); window.onArchiveItemAdded = () => renderRoom(segs[0]); }
  else { renderItem(segs[0], segs[1]); }
}

window.addEventListener("DOMContentLoaded", async () => {
  await window.ArchiveAuth.requireAuth().then((u) => { if (u) window.__archiveUserId = u.id || u.uid || null; });
  ArchiveUI.mount("library");
  renderLibrary();
  window.addEventListener("archive:data-synced", renderLibrary);
  setTimeout(() => { window.ArchiveImporter?.maybeAutoSyncSimkl?.().catch(() => {}); }, 800);
});
