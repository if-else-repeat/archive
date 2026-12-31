// ============================================================
// ARCHIVE: Library
// One file, one route (/library/:path* -> library.html), three views:
//   /library                    -> grouped folder grid + custom lists (+ global filter)
//   /library/:category          -> responsive grid defaulting to Watched (past) + catalog filter/sort
//   /library/:category/:item    -> single item + seasons/episodes + logs
// ============================================================

function pathSegments() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  const i = parts.indexOf("library");
  return i === -1 ? [] : parts.slice(i + 1);
}

function normPoster(raw) {
  return window.ArchiveAPI?.normalizePosterUrl ? window.ArchiveAPI.normalizePosterUrl(raw) : (raw || "");
}

function shouldContainCover(cat, item) {
  const slug = String(cat?.slug || item?.category || "").toLowerCase();
  const type = String(item?.media_type || cat?.mediaType || "").toLowerCase();
  return ["youtube", "books", "manga", "comics", "games", "boardgames"].includes(slug)
    || ["video", "youtube", "book", "manga", "comic", "game", "boardgame"].includes(type);
}

function posterImgHTML(item, cat, color, iconClass = "text-3xl") {
  const src = window.ArchiveAPI.getPosterObjectUrlSync(item);
  const fallback = normPoster(item.poster_url || "");
  if (src || item.poster_drive_id || fallback) {
    return `<img src="${ArchiveUI.esc(src || fallback)}" data-poster-drive-id="${ArchiveUI.esc(item.poster_drive_id || "")}" data-poster-fallback="${ArchiveUI.esc(fallback)}" data-poster-title="${ArchiveUI.esc(item.title || "")}" referrerpolicy="no-referrer" loading="lazy" decoding="async" class="w-full h-full object-cover" alt=""/>`;
  }
  return `<div class="poster-placeholder"><span>${ArchiveUI.esc(item.title || cat?.label || "UNTITLED")}</span></div>`;
}

// ---------------- Catalog Filter & Sort Engine ----------------

const CURRENT_YEAR = new Date().getFullYear();

function defaultFilterState() {
  return {
    status: "past",        // Default to Watched / Read / Played only; "all" shows everything
    sort: "watched_date",  // "watched_date" | "release_year" | "rating" | "title"
    dir: "desc",           // "desc" | "asc"
    watchedYear: "",       // "" | "this_year" | "YYYY"
    releaseFilter: "",     // "" | "this_year" | "YYYY" | "2020s" | "2010s" | ...
    rating: "",            // "" | "6" | "7" | "8" | "9" | "unrated"
    repeated: false,
    hasNotes: false,
  };
}

const filterStateByKey = new Map();
let filterDrawerOpen = false;
let currentFilterScope = null; // { key, categorySlug, cat, allItems, onApply }

function isNonDefaultFilter(state) {
  return (
    state.status !== "past" ||
    state.sort !== "watched_date" ||
    state.dir !== "desc" ||
    Boolean(state.watchedYear) ||
    Boolean(state.releaseFilter) ||
    Boolean(state.rating) ||
    Boolean(state.repeated) ||
    Boolean(state.hasNotes)
  );
}

function readFiltersFromUrl() {
  const state = defaultFilterState();
  const params = new URLSearchParams(window.location.search);
  const st = params.get("status");
  if (st) state.status = st.trim().toLowerCase();
  if (params.get("sort")) state.sort = params.get("sort");
  if (params.get("dir") === "asc" || params.get("dir") === "desc") state.dir = params.get("dir");
  if (params.get("wy")) state.watchedYear = params.get("wy");
  if (params.get("ry")) state.releaseFilter = params.get("ry");
  if (params.get("rating")) state.rating = params.get("rating");
  if (params.get("repeated") === "1") state.repeated = true;
  if (params.get("notes") === "1") state.hasNotes = true;
  return state;
}

function getFilterState(key) {
  if (!filterStateByKey.has(key)) {
    filterStateByKey.set(key, readFiltersFromUrl());
  }
  return filterStateByKey.get(key);
}

function writeFiltersToUrl(state) {
  const params = new URLSearchParams();
  if (state.status !== "past") params.set("status", state.status);
  if (state.sort !== "watched_date") params.set("sort", state.sort);
  if (state.dir !== "desc") params.set("dir", state.dir);
  if (state.watchedYear) params.set("wy", state.watchedYear);
  if (state.releaseFilter) params.set("ry", state.releaseFilter);
  if (state.rating) params.set("rating", state.rating);
  if (state.repeated) params.set("repeated", "1");
  if (state.hasNotes) params.set("notes", "1");

  const qs = params.toString();
  const nextUrl = window.location.pathname + (qs ? `?${qs}` : "");
  try {
    window.history.replaceState(null, "", nextUrl);
  } catch {
    // ignore history errors
  }
}

function extractYearNumber(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  const match = String(raw).match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : null;
}

function itemReleaseYear(item) {
  return extractYearNumber(item.year) ?? extractYearNumber(item.release_date);
}

function itemWatchedYears(item) {
  const years = new Set();
  const add = (val) => {
    const yr = extractYearNumber(val);
    if (yr) years.add(yr);
  };
  add(item.last_watched_at);
  add(item.completed_at);
  if (Array.isArray(item.watched_dates)) {
    for (const d of item.watched_dates) add(d);
  }
  return years;
}

function itemExperienceMs(item) {
  if (window.ArchiveAPI?.experienceTimestampMs) {
    return window.ArchiveAPI.experienceTimestampMs(item);
  }
  const parse = (raw) => {
    if (!raw) return 0;
    const str = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      const ms = Date.parse(`${str}T12:00:00Z`);
      return Number.isFinite(ms) ? ms : 0;
    }
    const ms = Date.parse(str);
    return Number.isFinite(ms) ? ms : 0;
  };
  let watchedMs = parse(item.last_watched_at);
  if (Array.isArray(item.watched_dates)) {
    for (const d of item.watched_dates) {
      const ms = parse(d);
      if (ms > watchedMs) watchedMs = ms;
    }
  }
  if (watchedMs > 0) return watchedMs;
  const compMs = parse(item.completed_at);
  if (compMs > 0) return compMs;
  const updMs = parse(item.updated_at);
  if (updMs > 0) return updMs;
  return parse(item.added_at || item.created_at);
}

function buildDynamicYearOptions(items) {
  const watchedYearSet = new Set();
  const releaseYearSet = new Set();
  const releaseDecadeSet = new Set();

  for (const item of items || []) {
    for (const y of itemWatchedYears(item)) watchedYearSet.add(y);
    const ry = itemReleaseYear(item);
    if (ry) {
      releaseYearSet.add(ry);
      releaseDecadeSet.add(ry < 1980 ? "classic" : `${Math.floor(ry / 10) * 10}s`);
    }
  }

  const hasWatchedThisYear = watchedYearSet.has(CURRENT_YEAR);
  const pastWatchedYears = [...watchedYearSet]
    .filter((y) => y !== CURRENT_YEAR)
    .sort((a, b) => b - a);

  const hasReleasedThisYear = releaseYearSet.has(CURRENT_YEAR);
  const recentDecades = [...releaseDecadeSet]
    .filter((d) => d !== "classic")
    .sort((a, b) => Number(b.slice(0, 4)) - Number(a.slice(0, 4)));
  if (releaseDecadeSet.has("classic")) recentDecades.push("classic");

  return {
    hasWatchedThisYear,
    pastWatchedYears,
    hasReleasedThisYear,
    releaseDecades: recentDecades,
  };
}

function orderedStatusesForPanel(mediaTypeOrSlug) {
  const allowed = window.getAllowedStatuses(mediaTypeOrSlug || "default");
  const rank = { past: 0, present: 1, future: 2, paused: 3, dropped: 4 };
  return allowed.slice().sort((a, b) => (rank[a.value] ?? 9) - (rank[b.value] ?? 9));
}

function applyFiltersAndSort(items, state) {
  const { normalizeStatus } = window.ArchiveConfigHelpers;
  const targetStatus = state.status && state.status !== "all" ? normalizeStatus(state.status) : null;

  const filtered = (items || []).filter((item) => {
    if (targetStatus && normalizeStatus(item.status) !== targetStatus) return false;

    if (state.watchedYear) {
      const yrs = itemWatchedYears(item);
      const targetYr = state.watchedYear === "this_year" ? CURRENT_YEAR : Number(state.watchedYear);
      if (!yrs.has(targetYr)) return false;
    }

    if (state.releaseFilter) {
      const ry = itemReleaseYear(item);
      if (!ry) return false;
      if (state.releaseFilter === "this_year") {
        if (ry !== CURRENT_YEAR) return false;
      } else if (state.releaseFilter === "classic") {
        if (ry >= 1980) return false;
      } else if (/^\d{4}s$/.test(state.releaseFilter)) {
        const start = Number(state.releaseFilter.slice(0, 4));
        if (ry < start || ry > start + 9) return false;
      } else if (ry !== Number(state.releaseFilter)) {
        return false;
      }
    }

    if (state.rating) {
      const hasScore = item.score !== null && item.score !== undefined && Number.isFinite(Number(item.score));
      const score = hasScore ? Number(item.score) : null;
      if (state.rating === "unrated") {
        if (hasScore) return false;
      } else {
        const minScore = Number(state.rating);
        if (!hasScore || score < minScore) return false;
      }
    }

    if (state.repeated) {
      const repCount = Number(item.repeats || 0);
      const datesLen = Array.isArray(item.watched_dates) ? item.watched_dates.length : 0;
      if (!(repCount > 0 || datesLen > 1)) return false;
    }

    if (state.hasNotes) {
      if (!String(item.notes || item.note || "").trim()) return false;
    }

    return true;
  });

  const mult = state.dir === "asc" ? 1 : -1;
  const sorted = filtered.slice();
  sorted.sort((a, b) => {
    switch (state.sort) {
      case "release_year": {
        const ya = itemReleaseYear(a);
        const yb = itemReleaseYear(b);
        if (ya === null && yb === null) return 0;
        if (ya === null) return 1;
        if (yb === null) return -1;
        return (ya - yb) * mult;
      }
      case "rating": {
        const sa = a.score !== null && a.score !== undefined && Number.isFinite(Number(a.score)) ? Number(a.score) : null;
        const sb = b.score !== null && b.score !== undefined && Number.isFinite(Number(b.score)) ? Number(b.score) : null;
        if (sa === null && sb === null) return 0;
        if (sa === null) return 1;
        if (sb === null) return -1;
        return (sa - sb) * mult;
      }
      case "title":
        return String(a.title || "").localeCompare(String(b.title || "")) * mult;
      case "watched_date":
      default: {
        const ta = itemExperienceMs(a);
        const tb = itemExperienceMs(b);
        if (ta === 0 && tb === 0) return 0;
        if (ta === 0) return 1;
        if (tb === 0) return -1;
        return (ta - tb) * mult;
      }
    }
  });
  return sorted;
}

function positionDesktopPopover(drawer) {
  if (!drawer || window.innerWidth < 768) return;
  const btn = document.getElementById("header-filter-btn");
  if (!btn) return;
  const rect = btn.getBoundingClientRect();
  const width = 340;
  const rightOffset = Math.max(12, window.innerWidth - rect.right);
  const clampedRight = Math.min(rightOffset, Math.max(12, window.innerWidth - width - 12));
  drawer.style.top = `${Math.round(rect.bottom + 8)}px`;
  drawer.style.right = `${Math.round(clampedRight)}px`;
  drawer.style.left = "auto";
}

function closeFilterDrawer() {
  filterDrawerOpen = false;
  document.getElementById("filter-backdrop")?.remove();
  document.getElementById("filter-drawer")?.remove();
  if (currentFilterScope) {
    const state = getFilterState(currentFilterScope.key);
    ArchiveUI.setFilterButtonState(isNonDefaultFilter(state), false);
  }
}

function toggleFilterDrawer() {
  if (filterDrawerOpen) closeFilterDrawer();
  else openFilterDrawer();
}

function resetFiltersForScope(key) {
  const fresh = defaultFilterState();
  filterStateByKey.set(key, fresh);
  writeFiltersToUrl(fresh);
  ArchiveUI.setFilterButtonState(false, filterDrawerOpen);
  if (currentFilterScope && currentFilterScope.key === key) {
    currentFilterScope.onApply();
    if (filterDrawerOpen) renderFilterDrawerContents();
  }
}

function renderFilterDrawerContents() {
  const drawer = document.getElementById("filter-drawer");
  if (!drawer || !currentFilterScope) return;

  const { key, categorySlug, allItems } = currentFilterScope;
  const state = getFilterState(key);
  const mKey = categorySlug || "default";
  const mCfg = window.ArchiveConfigHelpers.mediaStatusConfig(mKey);
  const completedVerb = mCfg.completedVerb || "Finished";
  const repeatToggleLabel = mCfg.completedVerb === "Read"
    ? "Reread"
    : mCfg.completedVerb === "Played"
    ? "Replayed"
    : "Rewatched";

  const statuses = orderedStatusesForPanel(mKey);
  const dynamicYears = buildDynamicYearOptions(allItems);
  const matched = applyFiltersAndSort(allItems, state);

  const ratingOptions = [
    ["", "Any"],
    ["6", "6+"],
    ["7", "7+"],
    ["8", "8+"],
    ["9", "9+"],
    ["unrated", "Unrated"],
  ];

  // Keep current value visible if set from URL even when empty
  const watchedYearOptions = [`<option value="" ${state.watchedYear === "" ? "selected" : ""}>Anytime</option>`];
  if (dynamicYears.hasWatchedThisYear || state.watchedYear === "this_year") {
    watchedYearOptions.push(`<option value="this_year" ${state.watchedYear === "this_year" ? "selected" : ""}>This Year (${CURRENT_YEAR})</option>`);
  }
  for (const yr of dynamicYears.pastWatchedYears) {
    watchedYearOptions.push(`<option value="${yr}" ${state.watchedYear === String(yr) ? "selected" : ""}>${yr}</option>`);
  }

  const releaseOptions = [`<option value="" ${state.releaseFilter === "" ? "selected" : ""}>Anytime</option>`];
  if (dynamicYears.hasReleasedThisYear || state.releaseFilter === "this_year") {
    releaseOptions.push(`<option value="this_year" ${state.releaseFilter === "this_year" ? "selected" : ""}>This Year (${CURRENT_YEAR})</option>`);
  }
  for (const dec of dynamicYears.releaseDecades) {
    const label = dec === "classic" ? "Classic (<1980)" : dec;
    releaseOptions.push(`<option value="${dec}" ${state.releaseFilter === dec ? "selected" : ""}>${label}</option>`);
  }

  drawer.innerHTML = `
    <div class="filter-drawer-head">
      <span class="font-meta-mono text-[11px] font-bold uppercase text-primary tracking-wider">Filter &amp; Sort</span>
      <button type="button" id="filter-close-btn" class="brut-btn-sm" aria-label="Close">Close</button>
    </div>

    <div class="filter-drawer-body">
      <div class="filter-section">
        <span class="filter-section-label">Status</span>
        <div class="filter-chip-group">
          ${statuses.map((s) => `<button type="button" class="filter-chip js-f-status ${state.status === s.value ? "active" : ""}" data-status="${s.value}">${ArchiveUI.esc(s.label)}</button>`).join("")}
          <button type="button" class="filter-chip js-f-status ${state.status === "all" ? "active" : ""}" data-status="all">All</button>
        </div>
      </div>

      <div class="filter-section">
        <label for="f-sort-field" class="filter-section-label">Sort</label>
        <div class="filter-sort-row">
          <select id="f-sort-field" class="filter-select">
            <option value="watched_date" ${state.sort === "watched_date" ? "selected" : ""}>${ArchiveUI.esc(completedVerb)} Date</option>
            <option value="release_year" ${state.sort === "release_year" ? "selected" : ""}>Release Year</option>
            <option value="rating" ${state.sort === "rating" ? "selected" : ""}>Rating</option>
            <option value="title" ${state.sort === "title" ? "selected" : ""}>Title</option>
          </select>
          <button type="button" id="f-sort-dir" class="filter-dir-btn" aria-label="Toggle sort direction">
            ${state.dir === "asc" ? "Asc ↑" : "Desc ↓"}
          </button>
        </div>
      </div>

      <div class="filter-section">
        <div class="filter-year-grid">
          <div>
            <label for="f-watched-year" class="filter-section-label">${ArchiveUI.esc(completedVerb)} Year</label>
            <select id="f-watched-year" class="filter-select">${watchedYearOptions.join("")}</select>
          </div>
          <div>
            <label for="f-release-year" class="filter-section-label">Release Year</label>
            <select id="f-release-year" class="filter-select">${releaseOptions.join("")}</select>
          </div>
        </div>
      </div>

      <div class="filter-section">
        <span class="filter-section-label">Rating</span>
        <div class="filter-chip-group">
          ${ratingOptions.map(([val, lbl]) => `<button type="button" class="filter-chip js-f-rating ${state.rating === val ? "active" : ""}" data-rating="${val}">${lbl}</button>`).join("")}
        </div>
      </div>

      <div class="filter-section">
        <span class="filter-section-label">Refinements</span>
        <div class="filter-chip-group">
          <button type="button" id="f-repeated" class="filter-chip ${state.repeated ? "active" : ""}">${ArchiveUI.esc(repeatToggleLabel)}</button>
          <button type="button" id="f-has-notes" class="filter-chip ${state.hasNotes ? "active" : ""}">Has Notes</button>
        </div>
      </div>
    </div>

    <div class="filter-drawer-footer">
      <button type="button" id="filter-reset-all" class="filter-reset-link">Reset</button>
      <button type="button" id="filter-apply-btn" class="filter-apply-btn">Show ${matched.length} ${matched.length === 1 ? "item" : "items"}</button>
    </div>
  `;

  const applyAndRefresh = () => {
    writeFiltersToUrl(state);
    ArchiveUI.setFilterButtonState(isNonDefaultFilter(state), filterDrawerOpen);
    currentFilterScope.onApply();
    renderFilterDrawerContents();
  };

  document.getElementById("filter-close-btn")?.addEventListener("click", closeFilterDrawer);
  document.getElementById("filter-apply-btn")?.addEventListener("click", closeFilterDrawer);
  document.getElementById("filter-reset-all")?.addEventListener("click", () => resetFiltersForScope(key));

  drawer.querySelectorAll(".js-f-status").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.status = btn.dataset.status || "past";
      applyAndRefresh();
    });
  });

  document.getElementById("f-sort-field")?.addEventListener("change", (e) => {
    state.sort = e.target.value;
    applyAndRefresh();
  });
  document.getElementById("f-sort-dir")?.addEventListener("click", () => {
    state.dir = state.dir === "desc" ? "asc" : "desc";
    applyAndRefresh();
  });
  document.getElementById("f-watched-year")?.addEventListener("change", (e) => {
    state.watchedYear = e.target.value;
    applyAndRefresh();
  });
  document.getElementById("f-release-year")?.addEventListener("change", (e) => {
    state.releaseFilter = e.target.value;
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

  positionDesktopPopover(drawer);
  renderFilterDrawerContents();

  const state = getFilterState(currentFilterScope.key);
  ArchiveUI.setFilterButtonState(isNonDefaultFilter(state), true);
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
    const customActive = isNonDefaultFilter(state);
    ArchiveUI.setFilterButtonState(customActive, filterDrawerOpen);

    if (customActive) {
      const matched = applyFiltersAndSort(allItems, state);
      root.innerHTML = matched.length
        ? `<div class="poster-grid">${matched.map((item) => {
            const cat = window.ArchiveConfigHelpers.categoryFor(item.category) || window.ARCHIVE_CATEGORIES[0];
            const color = window.ArchiveConfigHelpers.groupColor(cat.group);
            return posterCardHTML(item, cat, color);
          }).join("")}</div>`
        : `<div class="folder-empty">
            <div class="mb-3">NO MATCHES</div>
            <button type="button" id="empty-reset-filters" class="brut-btn-sm primary">Reset</button>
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
    onApply: drawGridContent,
  };
  ArchiveUI.setFilterToggleHandler(toggleFilterDrawer);
  drawGridContent();
}

// ---------------- depth 1: room detail ----------------

function cardStatusLabel(item, cat) {
  return window.getStatusLabel(item.media_type || cat?.slug, item.status);
}

function posterCardHTML(item, cat, color) {
  const lbl = cardStatusLabel(item, cat);
  const ratioClass = window.getMediaAspectRatio(item.media_type || cat?.slug).className;
  return `
  <a href="/library/${cat.slug}/${item.slug}" class="poster-card-sharp">
    <div class="art ${ratioClass} art-fallback" style="background-color:${color}22;">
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
  const ratioClass = window.getMediaAspectRatio(item.media_type || cat?.slug).className;
  return `
  <a href="/library/${cat.slug}/${item.slug}" class="horizontal-card-sharp">
    <div class="art ${ratioClass} art-fallback" style="background-color:#000;">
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

  const allItems = await window.ArchiveAPI.fetchItems(slug);

  // Silent one-time self-healing pass for existing anime items with missing/raw-hash posters
  if (slug === "anime") {
    setTimeout(() => {
      window.ArchiveAPI?.repairAnimePosters?.().catch(() => {});
    }, 100);
  }

  const filterKey = cat.slug;
  const state = getFilterState(filterKey);
  const cardFn = arch.gridStyle === "poster" ? posterCardHTML : arch.gridStyle === "horizontal" ? horizontalCardHTML : infoCardHTML;
  const gridClass = arch.gridStyle === "poster" ? "poster-grid" : arch.gridStyle === "horizontal" ? "horizontal-grid" : "info-grid";

  const drawRoomGrid = () => {
    const customActive = isNonDefaultFilter(state);
    ArchiveUI.setFilterButtonState(customActive, filterDrawerOpen);
    const items = applyFiltersAndSort(allItems, state);

    if (!allItems.length) {
      root.innerHTML = `<div class="folder-empty">FOLDER EMPTY</div>`;
      return;
    }

    if (!items.length) {
      const futureLbl = window.getStatusLabel(cat.slug, "future");
      const currentStatusLbl = state.status === "all" ? "ALL" : window.getStatusLabel(cat.slug, state.status).toUpperCase();
      root.innerHTML = `
        <div class="folder-empty">
          <div class="mb-3">NO ${ArchiveUI.esc(currentStatusLbl)} ITEMS</div>
          <div class="flex flex-wrap justify-center gap-2">
            ${state.status === "past"
              ? `<button type="button" id="empty-switch-future" class="brut-btn-sm primary">${ArchiveUI.esc(futureLbl)}</button>
                 <button type="button" id="empty-switch-all" class="brut-btn-sm">All</button>`
              : `<button type="button" id="empty-reset-filters" class="brut-btn-sm primary">Reset</button>`}
          </div>
        </div>`;

      document.getElementById("empty-switch-future")?.addEventListener("click", () => {
        state.status = "future";
        writeFiltersToUrl(state);
        drawRoomGrid();
      });
      document.getElementById("empty-switch-all")?.addEventListener("click", () => {
        state.status = "all";
        writeFiltersToUrl(state);
        drawRoomGrid();
      });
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

let moviePopoverCleanup = null;

function closeMoviePopover() {
  document.getElementById("movie-status-popover")?.remove();
  if (moviePopoverCleanup) {
    moviePopoverCleanup();
    moviePopoverCleanup = null;
  }
}

function formatMovieDate(raw) {
  if (!raw) return "";
  const str = String(raw).trim();
  if (!str) return "";
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(`${str}T00:00:00`) : new Date(str);
  if (!Number.isFinite(parsed.getTime())) return "";
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function movieThoughtHTML(log) {
  const when = formatMovieDate(log.log_date || log.created_at);
  return `<div class="movie-thought-card"><div class="log-meta">${ArchiveUI.esc(when)}</div><p class="font-body-md text-primary text-sm mt-1">${ArchiveUI.esc(log.note)}</p></div>`;
}

function renderMovieDetail(root, data, cat, color, arch, logs) {
  closeMoviePopover();

  const mediaKey = "movie";
  const allowedStatuses = window.getAllowedStatuses(mediaKey);
  const statusNorm = window.ArchiveConfigHelpers.normalizeStatus(data.status);
  const statusLbl = window.getStatusLabel(mediaKey, statusNorm);
  const displayYear = data.year || (data.release_date ? String(data.release_date).slice(0, 4) : "");
  const watchedDateRaw = statusNorm !== "future" ? (data.completed_at || data.last_watched_at || "") : "";
  const watchedDateText = formatMovieDate(watchedDateRaw);
  const directorText = Array.isArray(data.creators) && data.creators.length ? data.creators.join(", ") : "";
  const runtimeText = data.total_units ? `${data.total_units} min` : "";
  const genresText = Array.isArray(data.genres) && data.genres.length ? data.genres.join(", ") : "";
  const synopsisText = String(data.overview || data.metadata?.description || "").trim();
  const hasFactLines = Boolean(directorText || runtimeText || genresText);

  root.innerHTML = `
    <div class="movie-detail-wrap">
      <div class="movie-hero">
        <div class="movie-poster-frame aspect-ratio-2-3">
          ${posterImgHTML(data, cat, color, "text-4xl")}
          ${ArchiveUI.posterEditButtonHTML()}
        </div>
        <div class="movie-info-col">
          <div class="movie-title-row">
            <h1 class="movie-title">${ArchiveUI.esc(data.title)}${displayYear ? ` <span class="movie-year">(${ArchiveUI.esc(displayYear)})</span>` : ""}</h1>
            <button type="button" id="movie-edit-trigger" class="movie-edit-btn js-open-edit" aria-label="Edit">
              <span class="material-symbols-outlined">edit</span>
              <span>Edit</span>
            </button>
          </div>
          <div class="movie-status-row">
            <div class="movie-status-wrap">
              <button type="button" id="movie-status-btn" class="movie-status-btn" aria-haspopup="menu" aria-expanded="false">
                <span>${ArchiveUI.esc(statusLbl)}</span>
                <span class="material-symbols-outlined">expand_more</span>
              </button>
            </div>
            ${watchedDateText ? `<span class="movie-watched-date">${ArchiveUI.esc(watchedDateText)}</span>` : ""}
          </div>
          ${(hasFactLines || synopsisText) ? `
          <div class="movie-meta-box">
            ${hasFactLines ? `
            <div class="movie-meta-facts">
              ${directorText ? `<div class="movie-meta-line"><span class="movie-meta-key">Director</span>${ArchiveUI.esc(directorText)}</div>` : ""}
              ${runtimeText ? `<div class="movie-meta-line"><span class="movie-meta-key">Runtime</span>${ArchiveUI.esc(runtimeText)}</div>` : ""}
              ${genresText ? `<div class="movie-meta-line"><span class="movie-meta-key">Genres</span>${ArchiveUI.esc(genresText)}</div>` : ""}
            </div>` : ""}
            ${synopsisText ? `<p class="movie-synopsis movie-synopsis-desktop">${ArchiveUI.esc(synopsisText)}</p>` : ""}
          </div>` : ""}
        </div>
      </div>

      ${synopsisText ? `<div class="movie-meta-box movie-synopsis-mobile"><p class="movie-synopsis">${ArchiveUI.esc(synopsisText)}</p></div>` : ""}

      ${data.notes ? `<div class="movie-note-box"><div class="movie-meta-key mb-1">Notes</div><p class="font-body-md text-primary text-sm whitespace-pre-wrap">${ArchiveUI.esc(data.notes)}</p></div>` : ""}

      <section class="movie-thoughts-section">
        <div class="movie-thoughts-head">
          <h3 class="font-headline-md text-primary uppercase text-base">Thoughts</h3>
          ${ArchiveUI.addLogButtonHTML()}
        </div>
        <div class="movie-thoughts-box">
          <div id="log-list">${logs.length ? logs.map(movieThoughtHTML).join("") : `<div class="movie-thoughts-empty">NO THOUGHTS YET</div>`}</div>
        </div>
      </section>
    </div>
  `;

  window.ArchiveAPI.hydratePostersIn(root);
  window.onArchiveLogAdded = () => renderItem(cat.slug, data.slug);
  window.onArchiveItemAdded = () => renderItem(cat.slug, data.slug);
  ArchiveUI.wireAddLogButton(data.id, arch.log);
  ArchiveUI.wireEditButton(data, cat.slug);
  ArchiveUI.wirePosterEdit(data.id, () => renderItem(cat.slug, data.slug));

  const statusBtn = document.getElementById("movie-status-btn");
  statusBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const existing = document.getElementById("movie-status-popover");
    if (existing) {
      closeMoviePopover();
      statusBtn.setAttribute("aria-expanded", "false");
      return;
    }

    const popover = document.createElement("div");
    popover.id = "movie-status-popover";
    popover.className = "movie-status-popover";
    popover.setAttribute("role", "menu");
    popover.innerHTML = allowedStatuses.map((s) =>
      `<button type="button" role="menuitem" class="movie-popover-opt ${s.value === statusNorm ? "active" : ""}" data-status="${s.value}">${ArchiveUI.esc(s.label)}</button>`
    ).join("")
      + `<div class="movie-popover-divider"></div>`
      + `<button type="button" role="menuitem" class="movie-popover-opt danger" data-action="remove">Remove</button>`;

    statusBtn.parentElement.appendChild(popover);
    statusBtn.setAttribute("aria-expanded", "true");

    const onOutside = (ev) => {
      if (!popover.contains(ev.target) && ev.target !== statusBtn && !statusBtn.contains(ev.target)) {
        closeMoviePopover();
        statusBtn.setAttribute("aria-expanded", "false");
      }
    };
    const onEsc = (ev) => {
      if (ev.key === "Escape") {
        closeMoviePopover();
        statusBtn.setAttribute("aria-expanded", "false");
      }
    };
    document.addEventListener("click", onOutside);
    document.addEventListener("keydown", onEsc);
    moviePopoverCleanup = () => {
      document.removeEventListener("click", onOutside);
      document.removeEventListener("keydown", onEsc);
    };

    popover.querySelectorAll("button").forEach((opt) => {
      opt.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        if (opt.dataset.action === "remove") {
          if (!opt.dataset.armed) {
            opt.dataset.armed = "1";
            opt.textContent = "Confirm Remove?";
            return;
          }
          closeMoviePopover();
          await window.ArchiveAPI.deleteItem(data.id);
          window.location.href = `/library/${cat.slug}`;
          return;
        }
        closeMoviePopover();
        statusBtn.setAttribute("aria-expanded", "false");
        await window.ArchiveAPI.updateItem(data.id, { status: opt.dataset.status });
        renderItem(cat.slug, data.slug);
      });
    });
  });
}

async function renderItem(category, itemSlug) {
  closeFilterDrawer();
  closeMoviePopover();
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

  if (category === "movies" || data.media_type === "movie") {
    renderMovieDetail(root, data, cat, color, arch, logs);
    return;
  }

  const mediaKey = data.media_type || cat.slug;
  const allowedStatuses = window.getAllowedStatuses(mediaKey);
  const statusLbl = window.getStatusLabel(mediaKey, data.status);
  const assignedIds = new Set(data.list_ids || []);
  const unitText = data.unit_label ? ` ${data.unit_label}` : "";
  const overview = data.overview || data.metadata?.description || "";
  const isRestricted = mediaKey === "movie" || mediaKey === "movies" || mediaKey === "video" || mediaKey === "youtube";

  const isHorizontal = arch.gridStyle === "horizontal";
  const ratioClass = window.getMediaAspectRatio(mediaKey).className;
  const frameBg = isHorizontal ? "background-color:#000;" : `background-color:${color}22;`;

  root.innerHTML = `
    <div class="flex items-center justify-end mb-4">
      <div id="item-edit"></div>
    </div>
    <div class="flex flex-row items-start gap-4 mb-6">
      <div class="poster-frame curved-card ${isHorizontal ? "w-44 md:w-64" : "w-28 md:w-36"} ${ratioClass} art-fallback shrink-0 flex items-center justify-center overflow-hidden" style="${frameBg}">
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

  root.querySelectorAll(".js-item-list-toggle").forEach((btn) => btn.addEventListener("click", async () => {
    const lid = btn.dataset.listId;
    const set = new Set(data.list_ids || []);
    if (set.has(lid)) set.delete(lid);
    else set.add(lid);
    await window.ArchiveAPI.setItemLists(data.id, [...set]);
    renderItem(category, itemSlug);
  }));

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

// ---------------- Keyboard Shortcuts & Resize ----------------

function wireKeyboardShortcuts() {
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && filterDrawerOpen) {
      closeFilterDrawer();
      return;
    }

    if (e.key !== "Backspace" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;

    const segs = pathSegments();
    if (segs.length !== 1 && segs.length !== 2) return;

    const target = e.target;
    const tag = target?.tagName?.toLowerCase() || "";
    if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) return;

    const modal = document.getElementById("add-modal");
    const search = document.getElementById("search-overlay");
    if (filterDrawerOpen) return;
    if (modal && !modal.classList.contains("hidden")) return;
    if (search && !search.classList.contains("hidden")) return;

    e.preventDefault();
    if (segs.length === 2) {
      const params = new URLSearchParams(window.location.search);
      const cameFromHome = params.get("from") === "home" || (() => {
        try {
          if (!document.referrer) return false;
          const ref = new URL(document.referrer);
          return ref.origin === window.location.origin && (ref.pathname === "/" || ref.pathname === "/index.html");
        } catch {
          return false;
        }
      })();
      if (cameFromHome) {
        window.location.href = "/";
      } else {
        window.location.href = `/library/${encodeURIComponent(segs[0])}`;
      }
      return;
    }
    window.location.href = "/library";
  });

  window.addEventListener("resize", () => {
    if (filterDrawerOpen) {
      const drawer = document.getElementById("filter-drawer");
      if (drawer && window.innerWidth >= 768) positionDesktopPopover(drawer);
      else if (drawer) {
        drawer.style.top = "";
        drawer.style.right = "";
        drawer.style.left = "";
      }
    }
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
