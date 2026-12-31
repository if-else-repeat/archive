// ============================================================
// ARCHIVE: Library
// One file, one route (/library/:path* -> library.html), three views:
//   /library                    -> grouped folder grid + custom lists (+ global filter)
//   /library/:category          -> poster/media grid directly under top bar + filter drawer
//   /library/:category/:item    -> single item + seasons/episodes + logs
// ============================================================

function pathSegments() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  const i = parts.indexOf("library");
  return i === -1 ? [] : parts.slice(i + 1);
}

function posterImgHTML(item, cat, color, iconClass = "text-3xl") {
  const src = window.ArchiveAPI.getPosterObjectUrlSync(item);
  if (src || item.poster_drive_id) {
    return `<img src="${ArchiveUI.esc(src)}" data-poster-drive-id="${ArchiveUI.esc(item.poster_drive_id || "")}" data-poster-fallback="${ArchiveUI.esc(item.poster_url || "")}" class="w-full h-full object-cover" alt=""/>`;
  }
  return `<span class="material-symbols-outlined ${iconClass}" style="color:${color}">${cat ? cat.icon : "bookmark"}</span>`;
}

// ---------------- Filter & Sort Engine ----------------

const CURRENT_YEAR = new Date().getFullYear();

function defaultFilterState() {
  return {
    statuses: [],        // empty = All
    watchedThisYear: false,
    releasedThisYear: false,
    decade: "",          // "", String(CURRENT_YEAR), String(CURRENT_YEAR-1), "2020s", "2010s", "2000s", "1990s", "classic"
    rating: "",          // "", "rated", "unrated", "9", "8", "7", "6", "under6"
    repeated: false,
    hasNotes: false,
    listId: "",
    sort: "updated_desc",
  };
}

const filterStateByKey = new Map();
let filterDrawerOpen = false;
let currentFilterScope = null; // { key, categorySlug, cat, allItems, lists, onApply }

function getFilterState(key) {
  if (!filterStateByKey.has(key)) {
    filterStateByKey.set(key, readFiltersFromUrl(key));
  }
  return filterStateByKey.get(key);
}

function readFiltersFromUrl() {
  const state = defaultFilterState();
  const params = new URLSearchParams(window.location.search);
  const st = params.get("status");
  if (st) state.statuses = st.split(",").map((s) => s.trim()).filter(Boolean);
  if (params.get("this_year") === "1") state.watchedThisYear = true;
  if (params.get("released_this_year") === "1") state.releasedThisYear = true;
  if (params.get("decade")) state.decade = params.get("decade");
  if (params.get("rating")) state.rating = params.get("rating");
  if (params.get("repeated") === "1") state.repeated = true;
  if (params.get("notes") === "1") state.hasNotes = true;
  if (params.get("list")) state.listId = params.get("list");
  if (params.get("sort")) state.sort = params.get("sort");
  return state;
}

function writeFiltersToUrl(state) {
  const params = new URLSearchParams();
  if (state.statuses.length) params.set("status", state.statuses.join(","));
  if (state.watchedThisYear) params.set("this_year", "1");
  if (state.releasedThisYear) params.set("released_this_year", "1");
  if (state.decade) params.set("decade", state.decade);
  if (state.rating) params.set("rating", state.rating);
  if (state.repeated) params.set("repeated", "1");
  if (state.hasNotes) params.set("notes", "1");
  if (state.listId) params.set("list", state.listId);
  if (state.sort && state.sort !== "updated_desc") params.set("sort", state.sort);

  const qs = params.toString();
  const nextUrl = window.location.pathname + (qs ? `?${qs}` : "");
  try {
    window.history.replaceState(null, "", nextUrl);
  } catch {
    // ignore history errors
  }
}

function countActiveFilters(state) {
  let n = 0;
  if (state.statuses.length) n += 1;
  if (state.watchedThisYear) n += 1;
  if (state.releasedThisYear) n += 1;
  if (state.decade) n += 1;
  if (state.rating) n += 1;
  if (state.repeated) n += 1;
  if (state.hasNotes) n += 1;
  if (state.listId) n += 1;
  if (state.sort && state.sort !== "updated_desc") n += 1;
  return n;
}

function extractYearNumber(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  const match = String(raw).match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : null;
}

function itemReleaseYear(item) {
  return extractYearNumber(item.year) ?? extractYearNumber(item.release_date);
}

function itemCompletedInYear(item, targetYear) {
  const candidates = [];
  if (item.completed_at) candidates.push(item.completed_at);
  if (item.last_watched_at) candidates.push(item.last_watched_at);
  if (Array.isArray(item.watched_dates)) {
    for (const d of item.watched_dates) candidates.push(d);
  }
  return candidates.some((val) => {
    const str = String(val || "");
    if (str.startsWith(String(targetYear))) return true;
    const ms = Date.parse(str);
    return Number.isFinite(ms) && new Date(ms).getFullYear() === targetYear;
  });
}

function applyFiltersAndSort(items, state) {
  const { normalizeStatus } = window.ArchiveConfigHelpers;
  const statusSet = new Set(state.statuses.map((s) => normalizeStatus(s)));

  let out = items.filter((item) => {
    if (statusSet.size > 0 && !statusSet.has(normalizeStatus(item.status))) return false;
    if (state.listId && !(Array.isArray(item.list_ids) && item.list_ids.includes(state.listId))) return false;
    if (state.watchedThisYear && !itemCompletedInYear(item, CURRENT_YEAR)) return false;

    const relYear = itemReleaseYear(item);
    if (state.releasedThisYear && relYear !== CURRENT_YEAR) return false;

    if (state.decade) {
      if (!relYear) return false;
      if (state.decade === String(CURRENT_YEAR) && relYear !== CURRENT_YEAR) return false;
      else if (state.decade === String(CURRENT_YEAR - 1) && relYear !== CURRENT_YEAR - 1) return false;
      else if (state.decade === "2020s" && (relYear < 2020 || relYear > 2029)) return false;
      else if (state.decade === "2010s" && (relYear < 2010 || relYear > 2019)) return false;
      else if (state.decade === "2000s" && (relYear < 2000 || relYear > 2009)) return false;
      else if (state.decade === "1990s" && (relYear < 1990 || relYear > 1999)) return false;
      else if (state.decade === "classic" && relYear >= 1990) return false;
    }

    if (state.rating) {
      const hasScore = item.score !== null && item.score !== undefined && Number.isFinite(Number(item.score));
      const score = hasScore ? Number(item.score) : null;
      if (state.rating === "rated" && !hasScore) return false;
      if (state.rating === "unrated" && hasScore) return false;
      if (state.rating === "9" && (!hasScore || score < 9)) return false;
      if (state.rating === "8" && (!hasScore || score < 8)) return false;
      if (state.rating === "7" && (!hasScore || score < 7)) return false;
      if (state.rating === "6" && (!hasScore || score < 6)) return false;
      if (state.rating === "under6" && (!hasScore || score >= 6)) return false;
    }

    if (state.repeated) {
      const repCount = Number(item.repeats || 0);
      const datesLen = Array.isArray(item.watched_dates) ? item.watched_dates.length : 0;
      if (!(repCount > 0 || datesLen > 1)) return false;
    }

    if (state.hasNotes) {
      const noteText = String(item.notes || item.note || "").trim();
      if (!noteText) return false;
    }

    return true;
  });

  const sorted = out.slice();
  switch (state.sort) {
    case "added_desc":
      sorted.sort((a, b) => new Date(b.added_at || b.created_at || 0) - new Date(a.added_at || a.created_at || 0));
      break;
    case "year_desc":
      sorted.sort((a, b) => (itemReleaseYear(b) ?? -1) - (itemReleaseYear(a) ?? -1));
      break;
    case "year_asc":
      sorted.sort((a, b) => (itemReleaseYear(a) ?? 99999) - (itemReleaseYear(b) ?? 99999));
      break;
    case "rating_desc":
      sorted.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
      break;
    case "rating_asc":
      sorted.sort((a, b) => (a.score ?? 999) - (b.score ?? 999));
      break;
    case "title_asc":
      sorted.sort((a, b) => String(a.title || "").localeCompare(String(b.title || "")));
      break;
    case "updated_desc":
    default:
      sorted.sort((a, b) => new Date(b.updated_at || b.added_at || 0) - new Date(a.updated_at || a.added_at || 0));
      break;
  }
  return sorted;
}

function closeFilterDrawer() {
  filterDrawerOpen = false;
  document.getElementById("filter-backdrop")?.remove();
  document.getElementById("filter-drawer")?.remove();
  if (currentFilterScope) {
    const state = getFilterState(currentFilterScope.key);
    ArchiveUI.setFilterButtonState(countActiveFilters(state), false);
  }
}

function toggleFilterDrawer() {
  if (filterDrawerOpen) {
    closeFilterDrawer();
  } else {
    openFilterDrawer();
  }
}

function renderFilterDrawerContents() {
  const drawer = document.getElementById("filter-drawer");
  if (!drawer || !currentFilterScope) return;
  const { key, categorySlug, allItems, lists } = currentFilterScope;
  const state = getFilterState(key);
  const statuses = window.getAllowedStatuses(categorySlug || "default");
  const mCfg = window.ArchiveConfigHelpers.mediaStatusConfig(categorySlug || "default");
  const completedVerb = mCfg.completedVerb || "Finished";
  const repeatLabel = mCfg.repeatLabel || "Rewatched / Repeated";
  const matched = applyFiltersAndSort(allItems, state);

  const ratingOptions = [
    ["", "All"],
    ["rated", "Rated Only"],
    ["unrated", "Unrated"],
    ["9", "9+"],
    ["8", "8+"],
    ["7", "7+"],
    ["6", "6+"],
    ["under6", "Under 6"],
  ];

  drawer.innerHTML = `
    <div class="filter-drawer-inner">
      <div class="flex items-center justify-between gap-2 mb-3">
        <span class="font-meta-mono text-[11px] font-bold uppercase text-primary tracking-wider">Filter &amp; Sort</span>
        <button type="button" id="filter-close-btn" class="brut-btn-sm" aria-label="Close filters">Close</button>
      </div>

      <div class="filter-section">
        <span class="filter-section-label">Status</span>
        <div class="filter-chip-group">
          <button type="button" class="filter-chip js-f-status ${state.statuses.length === 0 ? "active" : ""}" data-status="">All</button>
          ${statuses.map((s) => `<button type="button" class="filter-chip js-f-status ${state.statuses.includes(s.value) ? "active" : ""}" data-status="${s.value}">${ArchiveUI.esc(s.label)}</button>`).join("")}
        </div>
      </div>

      <div class="filter-section">
        <span class="filter-section-label">Time &amp; Year</span>
        <div class="filter-chip-group mb-2">
          <button type="button" id="f-this-year" class="filter-chip ${state.watchedThisYear ? "active" : ""}">${ArchiveUI.esc(completedVerb)} This Year (${CURRENT_YEAR})</button>
          <button type="button" id="f-released-year" class="filter-chip ${state.releasedThisYear ? "active" : ""}">Released This Year (${CURRENT_YEAR})</button>
        </div>
      </div>

      <div class="filter-grid-2">
        <div>
          <label for="f-decade-select" class="filter-section-label">Release Year / Decade</label>
          <select id="f-decade-select" class="filter-select">
            <option value="" ${state.decade === "" ? "selected" : ""}>All Years</option>
            <option value="${CURRENT_YEAR}" ${state.decade === String(CURRENT_YEAR) ? "selected" : ""}>${CURRENT_YEAR}</option>
            <option value="${CURRENT_YEAR - 1}" ${state.decade === String(CURRENT_YEAR - 1) ? "selected" : ""}>${CURRENT_YEAR - 1}</option>
            <option value="2020s" ${state.decade === "2020s" ? "selected" : ""}>2020s</option>
            <option value="2010s" ${state.decade === "2010s" ? "selected" : ""}>2010s</option>
            <option value="2000s" ${state.decade === "2000s" ? "selected" : ""}>2000s</option>
            <option value="1990s" ${state.decade === "1990s" ? "selected" : ""}>1990s</option>
            <option value="classic" ${state.decade === "classic" ? "selected" : ""}>Classic (&lt;1990)</option>
          </select>
        </div>
        <div>
          <label for="f-sort-select" class="filter-section-label">Sort By</label>
          <select id="f-sort-select" class="filter-select">
            <option value="updated_desc" ${state.sort === "updated_desc" ? "selected" : ""}>Recently Updated</option>
            <option value="added_desc" ${state.sort === "added_desc" ? "selected" : ""}>Recently Added</option>
            <option value="year_desc" ${state.sort === "year_desc" ? "selected" : ""}>Release Year (Newest)</option>
            <option value="year_asc" ${state.sort === "year_asc" ? "selected" : ""}>Release Year (Oldest)</option>
            <option value="rating_desc" ${state.sort === "rating_desc" ? "selected" : ""}>Rating (High to Low)</option>
            <option value="rating_asc" ${state.sort === "rating_asc" ? "selected" : ""}>Rating (Low to High)</option>
            <option value="title_asc" ${state.sort === "title_asc" ? "selected" : ""}>Title (A to Z)</option>
          </select>
        </div>
      </div>

      <div class="filter-section">
        <span class="filter-section-label">Rating</span>
        <div class="filter-chip-group">
          ${ratingOptions.map(([val, lbl]) => `<button type="button" class="filter-chip js-f-rating ${state.rating === val ? "active" : ""}" data-rating="${val}">${lbl}</button>`).join("")}
        </div>
      </div>

      <div class="filter-section">
        <span class="filter-section-label">More</span>
        <div class="filter-chip-group">
          <button type="button" id="f-repeated" class="filter-chip ${state.repeated ? "active" : ""}">${ArchiveUI.esc(repeatLabel)}</button>
          <button type="button" id="f-has-notes" class="filter-chip ${state.hasNotes ? "active" : ""}">Has Notes</button>
        </div>
      </div>

      ${lists?.length ? `
      <div class="filter-section">
        <span class="filter-section-label">Custom Lists</span>
        <div class="filter-chip-group">
          <button type="button" class="filter-chip js-f-list ${state.listId === "" ? "active" : ""}" data-list-id="">All Lists</button>
          ${lists.map((l) => `<button type="button" class="filter-chip js-f-list ${state.listId === l.id ? "active" : ""}" data-list-id="${ArchiveUI.esc(l.id)}">${ArchiveUI.esc(l.name)}</button>`).join("")}
        </div>
      </div>` : ""}

      <div class="filter-footer">
        <span id="filter-live-count" class="font-meta-mono text-[10px] text-brut-yellow uppercase">Showing ${matched.length} of ${allItems.length}</span>
        <button type="button" id="filter-reset-all" class="brut-btn-sm danger">Reset All</button>
      </div>
    </div>`;

  const applyAndRefresh = () => {
    writeFiltersToUrl(state);
    ArchiveUI.setFilterButtonState(countActiveFilters(state), filterDrawerOpen);
    currentFilterScope.onApply();
    renderFilterDrawerContents();
  };

  document.getElementById("filter-close-btn")?.addEventListener("click", closeFilterDrawer);
  drawer.querySelectorAll(".js-f-status").forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = btn.dataset.status;
      if (!val) {
        state.statuses = [];
      } else {
        const set = new Set(state.statuses);
        if (set.has(val)) set.delete(val);
        else set.add(val);
        state.statuses = [...set];
      }
      applyAndRefresh();
    });
  });

  document.getElementById("f-this-year")?.addEventListener("click", () => {
    state.watchedThisYear = !state.watchedThisYear;
    applyAndRefresh();
  });
  document.getElementById("f-released-year")?.addEventListener("click", () => {
    state.releasedThisYear = !state.releasedThisYear;
    applyAndRefresh();
  });
  document.getElementById("f-decade-select")?.addEventListener("change", (e) => {
    state.decade = e.target.value;
    applyAndRefresh();
  });
  document.getElementById("f-sort-select")?.addEventListener("change", (e) => {
    state.sort = e.target.value;
    applyAndRefresh();
  });
  drawer.querySelectorAll(".js-f-rating").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.rating = btn.dataset.rating || "";
      applyAndRefresh();
    });
  });
  document.getElementById("f-repeated")?.addEventListener("click", () => {
    state.repeated = !state.repeated;
    applyAndRefresh();
  });
  document.getElementById("f-has-notes")?.addEventListener("click", () => {
    state.hasNotes = !state.hasNotes;
    applyAndRefresh();
  });
  drawer.querySelectorAll(".js-f-list").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.listId = btn.dataset.listId || "";
      applyAndRefresh();
    });
  });
  document.getElementById("filter-reset-all")?.addEventListener("click", () => {
    resetFiltersForScope(key);
  });
}

function resetFiltersForScope(key) {
  const fresh = defaultFilterState();
  filterStateByKey.set(key, fresh);
  writeFiltersToUrl(fresh);
  ArchiveUI.setFilterButtonState(0, filterDrawerOpen);
  if (currentFilterScope && currentFilterScope.key === key) {
    currentFilterScope.onApply();
    if (filterDrawerOpen) renderFilterDrawerContents();
  }
}

function openFilterDrawer() {
  if (!currentFilterScope) return;
  closeFilterDrawer();
  filterDrawerOpen = true;

  const backdrop = document.createElement("div");
  backdrop.id = "filter-backdrop";
  backdrop.className = "filter-backdrop";
  backdrop.addEventListener("click", closeFilterDrawer);

  const drawer = document.createElement("div");
  drawer.id = "filter-drawer";
  drawer.className = "filter-drawer";
  drawer.setAttribute("role", "dialog");
  drawer.setAttribute("aria-label", "Filter and sort");

  document.body.appendChild(backdrop);
  document.body.appendChild(drawer);

  renderFilterDrawerContents();
  const state = getFilterState(currentFilterScope.key);
  ArchiveUI.setFilterButtonState(countActiveFilters(state), true);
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
  closeFilterDrawer();
  ArchiveUI.setHeaderContext({ category: null, showFilter: true, addPreset: "" });
  const root = document.getElementById("library-root");
  const [counts, lists, allItems] = await Promise.all([
    window.ArchiveAPI.fetchCounts(),
    window.ArchiveAPI.fetchLists(),
    window.ArchiveAPI.fetchAllItems(),
  ]);

  const filterKey = "__all__";
  const state = getFilterState(filterKey);
  const drawGridContent = () => {
    const activeCount = countActiveFilters(state);
    ArchiveUI.setFilterButtonState(activeCount, filterDrawerOpen);

    if (activeCount > 0) {
      const matched = applyFiltersAndSort(allItems, state);
      root.innerHTML = matched.length
        ? `<div class="poster-grid">${matched.map((item) => {
            const cat = window.ArchiveConfigHelpers.categoryFor(item.category) || window.ARCHIVE_CATEGORIES[0];
            const color = window.ArchiveConfigHelpers.groupColor(cat.group);
            return posterCardHTML(item, cat, color);
          }).join("")}</div>`
        : `<div class="folder-empty">
            <div class="mb-3">NO MATCHES</div>
            <button type="button" id="empty-reset-filters" class="brut-btn-sm primary">Reset Filters</button>
          </div>`;
      document.getElementById("empty-reset-filters")?.addEventListener("click", () => resetFiltersForScope(filterKey));
      window.ArchiveAPI.hydratePostersIn(root);
      return;
    }

    const groups = window.ArchiveConfigHelpers.groupedCategories();
    let listItemsHTML = "";
    if (activeCustomListId) {
      const filtered = allItems.filter((item) => Array.isArray(item.list_ids) && item.list_ids.includes(activeCustomListId));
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
        <div class="group-heading">
          <span class="group-dot" style="background:#FFFF00;"></span>
          <span class="font-meta-mono text-[11px] uppercase tracking-widest text-surface-variant">Custom Lists</span>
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
      drawGridContent();
    }));
    document.getElementById("clear-list-filter")?.addEventListener("click", () => {
      activeCustomListId = null;
      drawGridContent();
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
  };

  currentFilterScope = {
    key: filterKey,
    categorySlug: null,
    cat: null,
    allItems,
    lists,
    onApply: drawGridContent,
  };
  ArchiveUI.setFilterToggleHandler(toggleFilterDrawer);
  drawGridContent();
}

// ---------------- depth 1: room detail (top-bar collapsed layout) ----------------

function cardStatusLabel(item, cat) {
  return window.getStatusLabel(item.media_type || cat?.slug, item.status);
}

function posterCardHTML(item, cat, color) {
  const lbl = cardStatusLabel(item, cat);
  return `
  <a href="/library/${cat.slug}/${item.slug}" class="poster-card-sharp">
    <div class="art art-fallback" style="background-color:${color}22;">
      ${posterImgHTML(item, cat, color, "text-3xl")}
    </div>
    <div class="p-2">
      <h4 class="font-body-md text-primary text-xs font-bold line-clamp-2">${ArchiveUI.esc(item.title)}</h4>
      <div class="flex items-center justify-between gap-1 mt-1">
        <span class="font-meta-mono text-[9px] text-surface-variant uppercase truncate">${ArchiveUI.esc(lbl)}</span>
        ${item.score !== null && item.score !== undefined ? `<span class="font-meta-mono text-[9px] text-brut-yellow shrink-0">${item.score}/10</span>` : ""}
      </div>
    </div>
  </a>`;
}
function horizontalCardHTML(item, cat, color) {
  const lbl = cardStatusLabel(item, cat);
  return `
  <a href="/library/${cat.slug}/${item.slug}" class="horizontal-card-sharp">
    <div class="art art-fallback" style="background-color:${color}22;">
      ${posterImgHTML(item, cat, color, "text-3xl")}
    </div>
    <div class="p-2.5">
      <h4 class="font-body-md text-primary text-sm font-bold line-clamp-2">${ArchiveUI.esc(item.title)}</h4>
      <div class="flex items-center justify-between gap-1 mt-1">
        <span class="font-meta-mono text-[9px] text-surface-variant uppercase truncate">${ArchiveUI.esc(lbl)}</span>
        ${item.score !== null && item.score !== undefined ? `<span class="font-meta-mono text-[9px] text-brut-yellow shrink-0">${item.score}/10</span>` : ""}
      </div>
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
  closeFilterDrawer();
  const cat = window.ArchiveConfigHelpers.categoryFor(slug);
  const root = document.getElementById("library-root");
  if (!cat) {
    ArchiveUI.setHeaderContext({ category: null, showFilter: false, addPreset: "" });
    root.innerHTML = `<div class="folder-empty">ROOM NOT FOUND</div>`;
    return;
  }

  const arch = window.ARCHIVE_ARCHETYPES[cat.archetype];
  const color = window.ArchiveConfigHelpers.groupColor(cat.group);

  ArchiveUI.setHeaderContext({ category: cat, showFilter: true, addPreset: cat.slug });

  const [allItems, lists] = await Promise.all([
    window.ArchiveAPI.fetchItems(slug),
    window.ArchiveAPI.fetchLists(),
  ]);

  const filterKey = cat.slug;
  const state = getFilterState(filterKey);
  const cardFn = arch.gridStyle === "poster" ? posterCardHTML : arch.gridStyle === "horizontal" ? horizontalCardHTML : infoCardHTML;
  const gridClass = arch.gridStyle === "poster" ? "poster-grid" : arch.gridStyle === "horizontal" ? "horizontal-grid" : "info-grid";

  const drawRoomGrid = () => {
    const activeCount = countActiveFilters(state);
    ArchiveUI.setFilterButtonState(activeCount, filterDrawerOpen);
    const items = applyFiltersAndSort(allItems, state);

    if (!allItems.length) {
      root.innerHTML = `<div class="folder-empty">FOLDER EMPTY</div>`;
      return;
    }

    if (!items.length) {
      root.innerHTML = `
        <div class="folder-empty">
          <div class="mb-3">NO MATCHES</div>
          <button type="button" id="empty-reset-filters" class="brut-btn-sm primary">Reset Filters</button>
        </div>`;
      document.getElementById("empty-reset-filters")?.addEventListener("click", () => resetFiltersForScope(filterKey));
      return;
    }

    root.innerHTML = `<div id="room-grid" class="${gridClass}">${items.map((i) => cardFn(i, cat, color)).join("")}</div>`;
    window.ArchiveAPI.hydratePostersIn(root);
  };

  currentFilterScope = {
    key: filterKey,
    categorySlug: cat.slug,
    cat,
    allItems,
    lists,
    onApply: drawRoomGrid,
  };
  ArchiveUI.setFilterToggleHandler(toggleFilterDrawer);
  drawRoomGrid();
}

// ---------------- depth 2: item detail ----------------

function logEntryHTML(log) {
  const when = new Date(log.log_date || log.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const tag = log.episode_no ? `EP ${log.episode_no} / ` : log.page_no ? `PG ${log.page_no} / ` : "";
  return `<div class="log-entry"><div class="log-meta">${tag}${when}</div><p class="font-body-md text-primary text-sm mt-1">${ArchiveUI.esc(log.note)}</p></div>`;
}

function dateBadgesHTML(data, catSlug) {
  const mCfg = window.ArchiveConfigHelpers.mediaStatusConfig(data.media_type || catSlug);
  const badges = [];
  if (data.started_at) badges.push([mCfg.startedLabel || "Started", data.started_at]);
  if (data.completed_at) badges.push([mCfg.completedLabel || "Finished", data.completed_at]);
  if (!badges.length) return "";
  return `<div class="flex flex-wrap gap-2 mt-3">${badges.map(([label, d]) =>
    `<span class="metric-chip">${ArchiveUI.esc(label)}: ${new Date(d + (d.length === 10 ? "T00:00:00" : "")).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>`
  ).join("")}</div>`;
}

function extraMetaHTML(data) {
  const entries = [];
  if (data.source && data.source !== "manual") entries.push(["Source", data.source.toUpperCase()]);
  if (data.release_date) entries.push(["Release", data.release_date]);
  if (data.creators?.length) entries.push(["Creators", data.creators.join(", ")]);
  if (data.genres?.length) entries.push(["Genres", data.genres.join(", ")]);
  if (data.external_ids && Object.keys(data.external_ids).length) {
    const ext = Object.entries(data.external_ids).filter(([, v]) => v).map(([k, v]) => `${k.toUpperCase()}: ${v}`).join(" / ");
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
          <h3 class="font-headline-md text-primary uppercase">Seasons &amp; Episodes</h3>
          ${data.source === "tmdb" && data.external_id ? `<button id="load-tv-seasons-btn" class="brut-btn-sm primary">Fetch Seasons</button>` : ""}
        </div>
        <div class="folder-empty">NO SEASON DATA YET</div>
      </section>`;
  }

  return `
    <section class="mt-8 mb-8" id="tv-seasons-section">
      <div class="flex items-center justify-between mb-4">
        <h3 class="font-headline-md text-primary uppercase">Seasons &amp; Episodes</h3>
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
                <div class="font-meta-mono text-[10px] text-surface-variant uppercase">${watchedSet.size} / ${totalEp} watched${s.air_date ? " / " + s.air_date : ""}</div>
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
                        <div class="font-meta-mono text-[9px] text-surface-variant uppercase">${ep.air_date || ""}${ep.runtime ? " / " + ep.runtime + " min" : ""}</div>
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
  closeFilterDrawer();
  currentFilterScope = null;
  ArchiveUI.setFilterToggleHandler(null);

  const cat = window.ArchiveConfigHelpers.categoryFor(category);
  const root = document.getElementById("library-root");
  if (!cat) {
    ArchiveUI.setHeaderContext({ category: null, showFilter: false, addPreset: "" });
    root.innerHTML = `<div class="folder-empty">ITEM NOT FOUND</div>`;
    return;
  }

  ArchiveUI.setHeaderContext({ category: cat, showFilter: false, addPreset: cat.slug });

  const color = window.ArchiveConfigHelpers.groupColor(cat.group);
  const arch = window.ARCHIVE_ARCHETYPES[cat.archetype];

  const data = await window.ArchiveAPI.fetchItemBySlug(category, itemSlug);
  if (!data) { root.innerHTML = `<div class="folder-empty">ITEM NOT FOUND</div>`; return; }

  const [logs, lists] = await Promise.all([
    window.ArchiveAPI.fetchLogs(data.id),
    window.ArchiveAPI.fetchLists(),
  ]);

  const mediaKey = data.media_type || cat.slug;
  const allowedStatuses = window.getAllowedStatuses(mediaKey);
  const statusLbl = window.getStatusLabel(mediaKey, data.status);
  const assignedIds = new Set(data.list_ids || []);
  const unitText = data.unit_label ? ` ${data.unit_label}` : "";
  const overview = data.overview || data.metadata?.description || "";
  const isRestricted = mediaKey === "movie" || mediaKey === "movies" || mediaKey === "video" || mediaKey === "youtube";

  root.innerHTML = `
    <div class="flex items-center justify-end mb-4">
      <div id="item-edit"></div>
    </div>
    <div class="flex flex-row gap-4 mb-6">
      <div class="poster-frame curved-card ${arch.gridStyle === "horizontal" ? "w-40 aspect-video" : "w-28 aspect-[2/3]"} art-fallback shrink-0 flex items-center justify-center overflow-hidden" style="background-color:${color}22;">
        ${posterImgHTML(data, cat, color, "text-4xl")}
        ${ArchiveUI.posterEditButtonHTML()}
      </div>
      <div class="flex-grow min-w-0">
        <span class="font-meta-mono text-[10px] uppercase" style="color:${color}">${ArchiveUI.esc(cat.label)}${data.year ? " / " + ArchiveUI.esc(data.year) : ""}${data.is_manual ? " / MANUAL" : ""}</span>
        <h1 class="font-headline-md text-primary mt-1 mb-3">${ArchiveUI.esc(data.title)}</h1>
        <div id="status-editor" class="mb-2">
          <button id="status-pill-btn" class="status-pill active inline-flex items-center gap-1">${ArchiveUI.esc(statusLbl)} <span class="material-symbols-outlined text-sm">expand_more</span></button>
        </div>
        <div class="flex flex-wrap gap-2 mt-2">
          ${data.score !== null && data.score !== undefined ? `<span class="metric-chip" style="border-color:#FFFF00;color:#FFFF00;">SCORE ${data.score}/10</span>` : ""}
          <span class="metric-chip">PROGRESS ${data.progress || 0}${data.total_units ? " / " + data.total_units : ""}${unitText}</span>
          <button id="bump-progress-btn" class="brut-btn-sm" title="Increment progress">+1</button>
          <span class="metric-chip">REPEATS ${data.repeats || 0}</span>
          <button id="bump-repeat-btn" class="brut-btn-sm" title="Log repeat">+1 Repeat</button>
        </div>
        ${dateBadgesHTML(data, cat.slug)}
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

  // Medium-specific status dropdown
  if (allowedStatuses.length > 1) {
    document.getElementById("status-pill-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      const existing = document.getElementById("status-dropdown");
      if (existing) { existing.remove(); return; }
      const dropdown = document.createElement("div");
      dropdown.id = "status-dropdown";
      dropdown.className = "curved-card p-2 mt-2 flex flex-col gap-1 max-w-xs";
      dropdown.innerHTML = allowedStatuses.map((s) =>
        `<button class="status-pill ${s.value === data.status ? "active" : ""} text-left" data-status="${s.value}">${ArchiveUI.esc(s.label)}</button>`
      ).join("") + (isRestricted ? `<button class="status-pill status-pill-remove text-left" data-action="remove">Remove / Not in list</button>` : "");
      document.getElementById("status-editor").appendChild(dropdown);
      dropdown.querySelectorAll("button").forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (btn.dataset.action === "remove") {
            if (!btn.dataset.armed) {
              btn.dataset.armed = "1";
              btn.textContent = "Confirm Remove?";
              return;
            }
            await window.ArchiveAPI.deleteItem(data.id);
            window.location.href = `/library/${category}`;
            return;
          }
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

// ---------------- Keyboard Shortcuts ----------------

function wireKeyboardShortcuts() {
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && filterDrawerOpen) {
      closeFilterDrawer();
      return;
    }

    if (e.key !== "Backspace" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;

    const segs = pathSegments();
    if (segs.length !== 1) return; // Only navigate back from category archive pages (/library/:category)

    const target = e.target;
    const tag = target?.tagName?.toLowerCase() || "";
    if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) return;

    const modal = document.getElementById("add-modal");
    const search = document.getElementById("search-overlay");
    if (filterDrawerOpen) return;
    if (modal && !modal.classList.contains("hidden")) return;
    if (search && !search.classList.contains("hidden")) return;

    e.preventDefault();
    window.location.href = "/library";
  });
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
  const segs = pathSegments();
  const initialCat = segs.length >= 1 ? window.ArchiveConfigHelpers.categoryFor(segs[0]) : null;
  ArchiveUI.mount("library", {
    category: initialCat,
    showFilter: segs.length <= 1,
    addPreset: initialCat ? initialCat.slug : "",
  });
  wireKeyboardShortcuts();
  renderLibrary();
  window.addEventListener("archive:data-synced", renderLibrary);
  setTimeout(() => { window.ArchiveImporter?.maybeAutoSyncSimkl?.().catch(() => {}); }, 800);
});
