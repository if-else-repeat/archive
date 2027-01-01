// ============================================================
// ARCHIVE: Library
// One file, one route (/library/:path* -> library.html), three views:
//   /library                    -> grouped folder grid + custom lists (+ global filter)
//   /library/:category          -> responsive grid showing all items by default + catalog filter/sort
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
    status: null,          // null = show all items; tapping a status pill filters to that status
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
    Boolean(state.status) ||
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
  if (st) {
    const norm = st.trim().toLowerCase();
    state.status = norm === "all" ? null : norm;
  }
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
  if (state.status) params.set("status", state.status);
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
    const dateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) {
      const ms = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12, 0, 0).getTime();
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
          ${statuses.map((s) => `<button type="button" class="filter-chip js-f-status ${state.status === s.value ? "active" : ""}" data-status="${s.value}" aria-pressed="${state.status === s.value ? "true" : "false"}">${ArchiveUI.esc(s.label)}</button>`).join("")}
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
      const clicked = btn.dataset.status || null;
      state.status = clicked && state.status === clicked ? null : clicked;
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
  document.querySelector("main")?.classList.remove("is-yt-detail");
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
  document.querySelector("main")?.classList.remove("is-yt-detail");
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
      const currentStatusLbl = state.status ? window.getStatusLabel(cat.slug, state.status).toUpperCase() : "";
      const emptyTitle = currentStatusLbl ? `NO ${ArchiveUI.esc(currentStatusLbl)} ITEMS` : "NO MATCHING ITEMS";
      root.innerHTML = `
        <div class="folder-empty">
          <div class="mb-3">${emptyTitle}</div>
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
    onApply: drawRoomGrid,
  };
  ArchiveUI.setFilterToggleHandler(toggleFilterDrawer);
  drawRoomGrid();
}

// ---------------- depth 2: unified item detail (all media types) ----------------

const activeSeasonByItem = new Map();
const attemptedSeasonFetch = new Set();
let statusPopoverCleanup = null;

function closeStatusPopover() {
  document.getElementById("detail-status-popover")?.remove();
  if (statusPopoverCleanup) {
    statusPopoverCleanup();
    statusPopoverCleanup = null;
  }
}

function formatDetailDate(raw) {
  if (!raw) return "";
  const str = String(raw).trim();
  if (!str) return "";
  const dateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const parsed = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(str);
  if (!Number.isFinite(parsed.getTime())) return "";
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function resolveDetailAspectKey(data, cat) {
  const mt = String(data.media_type || "").toLowerCase();
  const slug = String(cat?.slug || data.category || "").toLowerCase();
  if (mt === "youtube_short" || (slug === "youtube" && /\/shorts\//i.test(data.source_url || ""))) {
    return "youtube_short";
  }
  if (mt && window.getMediaAspectRatio) {
    if (["movie", "tv", "anime", "documentary", "book", "manga", "comic", "game", "boardgame", "youtube", "video", "youtube_short", "podcast", "music", "article"].includes(mt)) {
      return mt;
    }
  }
  return slug || "movie";
}

function detailCreatorLabel(mediaKey, catSlug) {
  const key = String(mediaKey || catSlug || "").toLowerCase();
  if (key === "movie" || key === "movies" || key === "documentary") return "Director";
  if (key === "tv" || key === "tv-shows") return "Creator";
  if (key === "anime") return "Studio";
  if (key === "book" || key === "books" || key === "manga" || key === "comic" || key === "comics" || key === "article" || key === "articles") return "Author";
  if (key === "game" || key === "games" || key === "boardgame" || key === "boardgames") return "Developer";
  if (key === "youtube" || key === "video" || key === "youtube_short") return "Channel";
  if (key === "music" || key === "album") return "Artist";
  if (key === "podcast" || key === "podcasts") return "Host";
  return "Creator";
}

function detailSizeFact(data, mediaKey) {
  const key = String(mediaKey || "").toLowerCase();
  if (key === "movie" || key === "movies" || key === "documentary") {
    return data.total_units ? ["Runtime", `${data.total_units} min`] : null;
  }
  if (key === "tv" || key === "tv-shows" || key === "anime") {
    const regularSeasons = (data.seasons || []).filter((s) => s.season_number > 0);
    const sCount = regularSeasons.length || Number(data.total_seasons || 0);
    const epCount = Number(data.total_episodes || 0) || Number(data.total_units || 0) || regularSeasons.reduce((sum, s) => sum + Number(s.episode_count || 0), 0);
    if (sCount && epCount) {
      return ["Seasons", `${sCount} (${epCount} ep)`];
    }
    if (sCount) return ["Seasons", `${sCount}`];
    if (epCount) return ["Episodes", `${epCount} ep`];
    return null;
  }
  if (key === "book" || key === "books" || key === "manga" || key === "comic" || key === "comics") {
    if (!data.total_units) return null;
    const unit = data.unit_label || (key === "manga" ? "ch" : key === "comic" || key === "comics" ? "issues" : "pages");
    return [unit === "pages" ? "Pages" : "Length", `${data.total_units} ${unit}`];
  }
  if (key === "game" || key === "games" || key === "boardgame" || key === "boardgames") {
    return data.total_units ? ["Playtime", `${data.total_units} hrs`] : null;
  }
  if (key === "youtube" || key === "video" || key === "youtube_short") {
    return data.total_units ? ["Duration", `${data.total_units} min`] : null;
  }
  return data.total_units ? ["Length", `${data.total_units}${data.unit_label ? " " + data.unit_label : ""}`] : null;
}

function detailThoughtAttachmentHTML(logId, att) {
  const isImg = window.ArchiveVault?.isImageAttachment
    ? window.ArchiveVault.isImageAttachment(att)
    : /^image\//i.test(att.mime || "");
  const isPending = !att.drive_file_id && att.sync_state === "pending";
  const badge = window.ArchiveVault?.fileTypeBadge ? window.ArchiveVault.fileTypeBadge(att.mime, att.name) : "FILE";
  const sizeStr = window.ArchiveVault?.formatFileSize ? window.ArchiveVault.formatFileSize(att.size) : "";
  const syncDot = isPending
    ? `<span class="thought-sync-indicator" title="Syncing" aria-label="Syncing"><span class="thought-sync-dot"></span><span>syncing</span></span>`
    : "";

  if (isImg) {
    return `
      <div class="thought-img-card" data-att-card-id="${ArchiveUI.esc(att.id)}">
        <button type="button" class="thought-img-btn js-att-open-img" data-att-id="${ArchiveUI.esc(att.id)}" data-att-drive-id="${ArchiveUI.esc(att.drive_file_id || "")}" data-att-mime="${ArchiveUI.esc(att.mime || "")}" data-att-name="${ArchiveUI.esc(att.name || "image")}" data-att-size="${ArchiveUI.esc(att.size || 0)}" aria-label="Preview ${ArchiveUI.esc(att.name || "image")}">
          <img class="thought-img-thumb is-loading" data-att-id="${ArchiveUI.esc(att.id)}" data-att-drive-id="${ArchiveUI.esc(att.drive_file_id || "")}" data-att-mime="${ArchiveUI.esc(att.mime || "")}" data-att-name="${ArchiveUI.esc(att.name || "image")}" data-att-size="${ArchiveUI.esc(att.size || 0)}" alt="${ArchiveUI.esc(att.name || "")}"/>
        </button>
        ${syncDot}
        <button type="button" class="thought-att-del js-del-att" data-log-id="${ArchiveUI.esc(logId)}" data-att-id="${ArchiveUI.esc(att.id)}" aria-label="Remove attachment" title="Remove">×</button>
      </div>`;
  }

  return `
    <div class="thought-file-chip" data-att-card-id="${ArchiveUI.esc(att.id)}">
      <a class="thought-file-link js-att-open-file" href="#" target="_blank" rel="noopener noreferrer" data-att-id="${ArchiveUI.esc(att.id)}" data-att-drive-id="${ArchiveUI.esc(att.drive_file_id || "")}" data-att-mime="${ArchiveUI.esc(att.mime || "")}" data-att-name="${ArchiveUI.esc(att.name || "file")}" data-att-size="${ArchiveUI.esc(att.size || 0)}">
        <span class="thought-file-badge">${ArchiveUI.esc(badge)}</span>
        <span class="thought-file-meta">
          <span class="thought-file-name">${ArchiveUI.esc(att.name || "file")}</span>
          <span class="thought-file-sub">${ArchiveUI.esc(sizeStr)}${isPending ? " / syncing" : ""}</span>
        </span>
      </a>
      ${isPending ? `<span class="thought-sync-dot shrink-0" title="Syncing" aria-label="Syncing"></span>` : ""}
      <button type="button" class="thought-att-del-inline js-del-att" data-log-id="${ArchiveUI.esc(logId)}" data-att-id="${ArchiveUI.esc(att.id)}" aria-label="Remove attachment" title="Remove">×</button>
    </div>`;
}

function detailThoughtHTML(log) {
  const when = formatDetailDate(log.log_date || log.created_at);
  const tag = log.episode_no ? `EP ${log.episode_no} / ` : log.page_no ? `PG ${log.page_no} / ` : "";
  const text = String(log.text ?? log.note ?? "").trim();
  const atts = Array.isArray(log.attachments) ? log.attachments : [];
  const imgAtts = atts.filter((a) => window.ArchiveVault?.isImageAttachment ? window.ArchiveVault.isImageAttachment(a) : /^image\//i.test(a.mime || ""));
  const fileAtts = atts.filter((a) => !(window.ArchiveVault?.isImageAttachment ? window.ArchiveVault.isImageAttachment(a) : /^image\//i.test(a.mime || "")));

  return `
    <div class="detail-thought-card" data-log-id="${ArchiveUI.esc(log.id)}">
      <div class="detail-thought-head">
        <div class="log-meta">${ArchiveUI.esc(tag + when)}</div>
        <button type="button" class="thought-card-del js-del-thought" data-log-id="${ArchiveUI.esc(log.id)}" aria-label="Delete thought" title="Delete">×</button>
      </div>
      ${text ? `<p class="font-body-md text-primary text-sm mt-1 whitespace-pre-wrap">${ArchiveUI.esc(text)}</p>` : ""}
      ${imgAtts.length ? `<div class="thought-img-grid">${imgAtts.map((a) => detailThoughtAttachmentHTML(log.id, a)).join("")}</div>` : ""}
      ${fileAtts.length ? `<div class="thought-file-list">${fileAtts.map((a) => detailThoughtAttachmentHTML(log.id, a)).join("")}</div>` : ""}
    </div>`;
}

let activeThoughtUpdatedCleanup = null;

function wireThoughtsDump(root, data, catSlug, itemSlug) {
  if (activeThoughtUpdatedCleanup) {
    activeThoughtUpdatedCleanup();
    activeThoughtUpdatedCleanup = null;
  }

  const rerender = () => renderItem(catSlug, itemSlug);
  const dropZone = document.getElementById("thoughts-drop-zone");

  if (dropZone) {
    let dragDepth = 0;
    const setDropActive = (on) => dropZone.classList.toggle("is-drop-active", on);

    dropZone.addEventListener("dragenter", (e) => {
      if (!e.dataTransfer || !e.dataTransfer.types || ![...e.dataTransfer.types].includes("Files")) return;
      e.preventDefault();
      dragDepth += 1;
      setDropActive(true);
    });
    dropZone.addEventListener("dragover", (e) => {
      if (!e.dataTransfer || !e.dataTransfer.types || ![...e.dataTransfer.types].includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setDropActive(true);
    });
    dropZone.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setDropActive(false);
    });
    dropZone.addEventListener("drop", async (e) => {
      dragDepth = 0;
      setDropActive(false);
      const files = [...(e.dataTransfer?.files || [])];
      if (!files.length) return;
      e.preventDefault();
      await window.ArchiveAPI.addThought(data.id, { text: "", files });
      rerender();
    });

    dropZone.addEventListener("paste", async (e) => {
      const imgs = window.ArchiveVault?.extractPastedImages ? window.ArchiveVault.extractPastedImages(e) : [];
      if (!imgs.length) return;
      e.preventDefault();
      await window.ArchiveAPI.addThought(data.id, { text: "", files: imgs });
      rerender();
    });
  }

  // Hydrate attachment thumbnails and links from IndexedDB or private Drive fetch
  window.ArchiveVault?.hydrateAttachmentsIn?.(root);

  root.querySelectorAll(".js-att-open-img").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const att = {
        id: btn.dataset.attId,
        drive_file_id: btn.dataset.attDriveId || "",
        mime: btn.dataset.attMime || "",
        name: btn.dataset.attName || "image",
        size: Number(btn.dataset.attSize || 0),
      };
      const url = await window.ArchiveVault?.loadAttachmentObjectUrl?.(att);
      if (url) ArchiveUI.openLightbox({ url, name: att.name });
    });
  });

  root.querySelectorAll(".js-att-open-file").forEach((link) => {
    link.addEventListener("click", async (e) => {
      const att = {
        id: link.dataset.attId,
        drive_file_id: link.dataset.attDriveId || "",
        mime: link.dataset.attMime || "",
        name: link.dataset.attName || "file",
        size: Number(link.dataset.attSize || 0),
      };
      const href = link.getAttribute("href") || "";
      if (href.startsWith("blob:")) return;
      e.preventDefault();
      const url = await window.ArchiveVault?.loadAttachmentObjectUrl?.(att);
      if (url) {
        link.href = url;
        window.open(url, "_blank", "noopener,noreferrer");
      }
    });
  });

  root.querySelectorAll(".js-del-att").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const logId = btn.dataset.logId;
      const attId = btn.dataset.attId;
      if (!logId || !attId) return;
      await window.ArchiveAPI.deleteThoughtAttachment(data.id, logId, attId);
      rerender();
    });
  });

  root.querySelectorAll(".js-del-thought").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const logId = btn.dataset.logId;
      if (!logId) return;
      await window.ArchiveAPI.deleteThought(data.id, logId);
      rerender();
    });
  });

  const onThoughtUpdated = (ev) => {
    if (ev?.detail?.itemId === data.id) {
      rerender();
    }
  };
  window.addEventListener("archive:thought-updated", onThoughtUpdated);
  activeThoughtUpdatedCleanup = () => window.removeEventListener("archive:thought-updated", onThoughtUpdated);
}

function buildEffectiveSeasons(data) {
  const existing = Array.isArray(data.seasons)
    ? data.seasons.filter((s) => s.season_number > 0 || (s.season_number === 0 && ((s.episode_count || 0) > 0 || (s.episodes?.length || 0) > 0 || (s.watched_episodes?.length || 0) > 0)))
    : [];
  if (existing.length) {
    return [...existing].sort((a, b) => a.season_number - b.season_number);
  }
  // Never synthesize a fake 1-season array for remote TMDB/Simkl items; let ensureTvSeasons load true seasons
  const hasRemoteId = Boolean(
    data.external_ids?.tmdb ||
    data.external_ids?.simkl ||
    ((data.source === "tmdb" || data.source === "simkl") && data.external_id)
  );
  if (hasRemoteId) return [];

  const total = Number(data.total_episodes || data.total_units || 0);
  if (total > 0) {
    const isPast = window.ArchiveConfigHelpers.normalizeStatus(data.status) === "past";
    return [{
      season_number: 1,
      name: "Season 1",
      episode_count: total,
      air_date: null,
      completed_at: null,
      watched_at_map: {},
      poster_url: null,
      watched_episodes: isPast ? Array.from({ length: total }, (_, i) => i + 1) : [],
      episodes: [],
    }];
  }
  return [];
}

function epCheckSVG() {
  return `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="square" aria-hidden="true"><path d="M3 8.5L6.5 12L13 4.5"/></svg>`;
}

function renderSeasonTrackerHTML(data) {
  const mt = String(data.media_type || data.category || "").toLowerCase();
  const isEpisodic = mt === "tv" || mt === "anime" || data.category === "tv-shows" || data.category === "anime";
  if (!isEpisodic) return "";

  const seasons = buildEffectiveSeasons(data);
  if (!seasons.length) {
    const hasRemoteId = Boolean(data.external_ids?.tmdb || data.external_ids?.simkl || ((data.source === "tmdb" || data.source === "simkl") && data.external_id));
    if (!hasRemoteId) return "";
    return `
      <section class="season-section" id="tv-seasons-section">
        <div class="season-head-bar" style="border-bottom:1px solid var(--border-color);">
          <span class="season-head-title">Seasons</span>
          <button type="button" id="load-tv-seasons-btn" class="season-mark-btn">Load Episodes</button>
        </div>
      </section>`;
  }

  const todayStr = window.ArchiveAPI.localTodayStr ? window.ArchiveAPI.localTodayStr() : "";
  const isAiredFn = window.ArchiveAPI.isEpisodeAired || ((ep) => {
    const air = ep?.air_date ? String(ep.air_date).trim().slice(0, 10) : "";
    if (!air || !/^\d{4}-\d{2}-\d{2}$/.test(air) || !todayStr) return true;
    return air <= todayStr;
  });

  const defaultSeason = seasons.find((s) => s.season_number >= 1)?.season_number ?? seasons[0].season_number;
  let activeNum = activeSeasonByItem.has(data.id) ? activeSeasonByItem.get(data.id) : defaultSeason;
  if (!seasons.some((s) => s.season_number === activeNum)) activeNum = defaultSeason;
  activeSeasonByItem.set(data.id, activeNum);

  const activeSeason = seasons.find((s) => s.season_number === activeNum) || seasons[0];
  const epNotes = data.progress_map?.episode_notes || {};
  const episodesList = Array.isArray(activeSeason.episodes) && activeSeason.episodes.length
    ? activeSeason.episodes
    : Array.from({ length: Math.max(activeSeason.episode_count || 0, 0) }, (_, i) => ({
        episode_number: i + 1,
        name: `Episode ${i + 1}`,
        air_date: null,
        runtime: null,
      }));
  const totalEp = episodesList.length || Number(activeSeason.episode_count || 0);
  // Strictly clamp watched episodes to valid 1..totalEp so display can never show overflow like 26 / 10
  const validWatchedSet = new Set(
    (activeSeason.watched_episodes || []).map(Number).filter((n) => Number.isFinite(n) && n >= 1 && (totalEp === 0 || n <= totalEp))
  );
  const watchedAtMap = activeSeason.watched_at_map || {};
  const airedNums = window.ArchiveAPI.airedEpisodeNumbersForSeason
    ? window.ArchiveAPI.airedEpisodeNumbersForSeason({ ...activeSeason, episodes: episodesList, episode_count: totalEp }, todayStr)
    : episodesList.filter((ep) => isAiredFn(ep, todayStr)).map((ep) => Number(ep.episode_number));
  const allAiredWatched = airedNums.length > 0 && airedNums.every((n) => validWatchedSet.has(n));
  const seasonLabel = activeSeason.season_number === 0 ? "Specials" : `Season ${activeSeason.season_number}`;
  const seasonDate = activeSeason.completed_at ? formatDetailDate(activeSeason.completed_at) : "";

  return `
    <section class="season-section" id="tv-seasons-section">
      <div class="season-tab-strip" role="tablist" aria-label="Seasons">
        ${seasons.map((s) => {
          const tabLbl = s.season_number === 0 ? "Specials" : `S${s.season_number}`;
          return `<button type="button" role="tab" aria-selected="${s.season_number === activeNum}" class="season-tab js-season-tab ${s.season_number === activeNum ? "active" : ""}" data-season="${s.season_number}">${ArchiveUI.esc(tabLbl)}</button>`;
        }).join("")}
      </div>

      <div class="season-head-bar">
        <div class="min-w-0 truncate">
          <span class="season-head-title">${ArchiveUI.esc(seasonLabel)}</span>
          <span class="season-head-count">${validWatchedSet.size} / ${totalEp}${seasonDate ? " / " + ArchiveUI.esc(seasonDate) : ""}</span>
        </div>
        <button type="button" class="season-all-check js-season-mark-all ${allAiredWatched ? "is-done" : ""}" data-season="${activeSeason.season_number}" data-watched="${allAiredWatched ? "0" : "1"}" data-fallback-count="${totalEp}" aria-label="${allAiredWatched ? "Unmark all episodes in " : "Mark all aired episodes in "}${ArchiveUI.esc(seasonLabel)}" aria-pressed="${allAiredWatched}">
          <span class="season-all-label">All</span>
          <span class="season-all-box-wrap">
            <span class="ep-check-box ${allAiredWatched ? "checked" : ""}">${allAiredWatched ? epCheckSVG() : ""}</span>
          </span>
        </button>
      </div>

      <div class="ep-panel" id="season-ep-panel">
        ${episodesList.length
          ? episodesList.map((ep) => {
              const epNum = Number(ep.episode_number || 0);
              const isWatched = validWatchedSet.has(epNum);
              const aired = isAiredFn(ep, todayStr);
              const code = window.ArchiveAPI.episodeCode(activeSeason.season_number, epNum);
              const hasNote = Boolean(epNotes[code]);
              const epTitle = ep.name || `Episode ${epNum}`;
              const eLabel = `E${String(epNum).padStart(2, "0")}`;
              const metaParts = [];
              if (ep.air_date) metaParts.push(formatDetailDate(ep.air_date) || ep.air_date);
              if (ep.runtime) metaParts.push(`${ep.runtime}m`);
              const epWatchedDate = isWatched && watchedAtMap[String(epNum)] ? formatDetailDate(watchedAtMap[String(epNum)]) : "";
              if (epWatchedDate && !ep.air_date) metaParts.push(`Watched ${epWatchedDate}`);
              return `
                <div class="ep-row">
                  <button type="button" class="ep-info js-ep-open-notes" data-code="${ArchiveUI.esc(code)}" data-ep-title="${ArchiveUI.esc(epTitle)}" aria-label="Thoughts for ${ArchiveUI.esc(code)}">
                    <div class="ep-title-line"><span class="ep-code">${ArchiveUI.esc(eLabel)}</span>${ArchiveUI.esc(epTitle)}${hasNote ? `<span class="ep-note-dot" title="Has note" aria-label="Has note"></span>` : ""}${!aired ? `<span class="ep-unaired-tag">Unaired</span>` : ""}</div>
                    ${metaParts.length ? `<div class="ep-meta-line">${ArchiveUI.esc(metaParts.join(" / "))}</div>` : ""}
                  </button>
                  <button type="button" class="ep-check-zone js-ep-toggle" data-season="${activeSeason.season_number}" data-ep="${epNum}" aria-label="Mark ${ArchiveUI.esc(code)} ${isWatched ? "unwatched" : "watched"}" aria-pressed="${isWatched}">
                    <span class="ep-check-box ${isWatched ? "checked" : ""}">${isWatched ? epCheckSVG() : ""}</span>
                  </button>
                </div>`;
            }).join("")
          : `<div class="ep-empty-state">NO EPISODE DATA</div>`}
      </div>
    </section>`;
}

async function maybeLazyFetchEpisodes(data, category, itemSlug, seasonNumber) {
  const mt = String(data.media_type || data.category || "").toLowerCase();
  if (mt !== "tv" && mt !== "anime" && data.category !== "tv-shows" && data.category !== "anime") return;

  const hasTmdb = Boolean(data.external_ids?.tmdb || (data.source === "tmdb" && data.external_id));
  const hasSimkl = Boolean(data.external_ids?.simkl || (data.source === "simkl" && data.external_id));
  if (!hasTmdb && !hasSimkl) return;

  const seasons = data.seasons || [];
  const mainSeasons = seasons.filter((s) => s.season_number >= 1);
  const hasOverflow = mainSeasons.some((s) => {
    const maxEp = Array.isArray(s.episodes) && s.episodes.length ? s.episodes.length : Number(s.episode_count || 0);
    return maxEp > 0 && (s.watched_episodes || []).some((n) => n > maxEp);
  });

  // Always check authoritative TMDB/Simkl season list once per session if empty, stuck at <=1 season, or overflowing
  const needsSeasonSync = !mainSeasons.length || mainSeasons.length <= 1 || hasOverflow;
  if (needsSeasonSync) {
    const key = `${data.id}:all`;
    if (!attemptedSeasonFetch.has(key)) {
      attemptedSeasonFetch.add(key);
      const loaded = await window.ArchiveAPI.ensureTvSeasons(data.id);
      if (loaded && loaded.length) {
        renderItem(category, itemSlug);
        return;
      }
    }
  }

  const target = seasons.find((s) => s.season_number === Number(seasonNumber));
  if (target && (!Array.isArray(target.episodes) || !target.episodes.length)) {
    const key = `${data.id}:s${target.season_number}`;
    if (attemptedSeasonFetch.has(key)) return;
    attemptedSeasonFetch.add(key);
    const eps = await window.ArchiveAPI.loadSeasonEpisodes(data.id, target.season_number);
    if (eps && eps.length) renderItem(category, itemSlug);
  }
}

// ---------------- Dedicated YouTube Detail Renderer (Mobile, Tablet, Desktop 2-Column) ----------------

const attemptedYouTubeHydrate = new Set();

function extractYtVideoId(raw) {
  if (!raw) return "";
  const str = String(raw).trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(str)) return str;
  const m = str.match(/(?:youtube\.com\/(?:watch\?.*?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i);
  return m ? m[1] : "";
}

function isYouTubeDetailItem(data, cat) {
  const slug = String(cat?.slug || data?.category || "").toLowerCase();
  const mt = String(data?.media_type || "").toLowerCase();
  const src = String(data?.source || "").toLowerCase();
  return slug === "youtube" || src === "youtube" || mt === "youtube" || mt === "video" || mt === "youtube_short";
}

function sanitizeRealYtDescription(raw) {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!trimmed) return "";
  if (/^(no description available|no overview|no summary|video by\s+.+\.?)$/i.test(trimmed)) {
    return "";
  }
  return trimmed;
}

function formatYtDuration(totalMins) {
  const mins = Number(totalMins);
  if (!Number.isFinite(mins) || mins <= 0) return "";
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
  }
  return `${mins} min`;
}

function ytThumbImgHTML(data, videoId, cat) {
  const customSrc = window.ArchiveAPI.getPosterObjectUrlSync(data);
  const directYt = videoId ? `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg` : "";
  const fallback = data.poster_custom
    ? normPoster(data.poster_url || "")
    : (directYt || normPoster(data.poster_url || ""));
  if (customSrc || data.poster_drive_id || fallback) {
    return `<img src="${ArchiveUI.esc(customSrc || fallback)}" data-poster-drive-id="${ArchiveUI.esc(data.poster_drive_id || "")}" data-poster-fallback="${ArchiveUI.esc(fallback)}" data-poster-title="${ArchiveUI.esc(data.title || "")}" referrerpolicy="no-referrer" fetchpriority="high" decoding="async" alt=""/>`;
  }
  return `<div class="poster-placeholder"><span>${ArchiveUI.esc(data.title || cat?.label || "YOUTUBE")}</span></div>`;
}

async function maybeLazyHydrateYouTube(data, videoId, category, itemSlug) {
  if (!videoId || attemptedYouTubeHydrate.has(data.id)) return;
  const realDesc = sanitizeRealYtDescription(data.overview || data.description || data.metadata?.description || "");
  const channelName = String(data.metadata?.channel_name || (Array.isArray(data.creators) ? data.creators[0] : "") || "").trim();
  if (realDesc && channelName) return;

  attemptedYouTubeHydrate.add(data.id);
  const res = await window.ArchiveAPI.fetchMetadataDetails("youtube", "video", videoId);
  const remote = res?.result;
  if (!remote) return;

  const remoteDesc = sanitizeRealYtDescription(remote.overview || remote.metadata?.description || "");
  const remoteChannel = String(remote.metadata?.channel_name || (Array.isArray(remote.creators) ? remote.creators[0] : "") || "").trim();
  const remoteChannelUrl = String(remote.metadata?.channel_url || "").trim();

  const patch = {};
  let changed = false;

  if (!realDesc && remoteDesc) {
    patch.overview = remoteDesc;
    changed = true;
  }
  if (!channelName && remoteChannel) {
    patch.creators = [remoteChannel];
    changed = true;
  }
  if (!data.total_units && remote.total_units) {
    patch.total_units = remote.total_units;
    patch.unit_label = "min";
    changed = true;
  }
  if (!data.year && remote.year) {
    patch.year = String(remote.year);
    changed = true;
  }
  if (!data.release_date && remote.release_date) {
    patch.release_date = remote.release_date;
    changed = true;
  }
  if (!data.poster_custom && !data.poster_url && remote.poster_url) {
    patch.poster_url = remote.poster_url;
    changed = true;
  }
  if (remoteChannelUrl && !data.metadata?.channel_url) {
    patch.metadata = {
      ...(data.metadata || {}),
      channel_name: channelName || remoteChannel,
      channel_url: remoteChannelUrl,
      description: realDesc || remoteDesc || "",
    };
    changed = true;
  } else if (changed) {
    patch.metadata = {
      ...(data.metadata || {}),
      channel_name: channelName || remoteChannel,
      description: realDesc || remoteDesc || "",
    };
  }
  if (changed && !data.external_ids?.youtube) {
    patch.external_ids = { ...(data.external_ids || {}), youtube: videoId };
  }

  if (changed) {
    await window.ArchiveAPI.updateItem(data.id, patch, { silent: true });
    renderItem(category, itemSlug);
  }
}

function renderYouTubeDetail(root, data, cat, arch, logs) {
  document.querySelector("main")?.classList.add("is-yt-detail");

  const videoId =
    extractYtVideoId(data.external_ids?.youtube) ||
    extractYtVideoId(data.external_id) ||
    extractYtVideoId(data.source_url) ||
    extractYtVideoId(data.url);
  const rawUrl = String(data.source_url || data.url || "").trim();
  const watchUrl = /^https?:\/\//i.test(rawUrl)
    ? rawUrl
    : (videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}` : "");

  const channelName = String(
    data.metadata?.channel_name || (Array.isArray(data.creators) ? data.creators[0] : "") || ""
  ).trim();
  const rawChannelUrl = String(data.metadata?.channel_url || "").trim();
  const channelUrl = /^https?:\/\//i.test(rawChannelUrl) ? rawChannelUrl : "";
  const channelInitial = channelName ? channelName.charAt(0).toUpperCase() : "";

  const durationText = formatYtDuration(data.total_units);
  const dateText = formatDetailDate(data.release_date) || (data.year ? String(data.year) : "");
  const metaLine = [durationText, dateText].filter(Boolean).join(" \u00B7 ");

  const realDescription = sanitizeRealYtDescription(
    data.overview || data.description || data.metadata?.description || ""
  );
  const lineCount = realDescription ? realDescription.split("\n").length : 0;
  const likelyLong = Boolean(realDescription && (realDescription.length > 180 || lineCount > 4));

  root.innerHTML = `
    <div class="yt-detail-shell">
      <div class="yt-hero-grid">
        <div class="yt-media-col">
          <div class="yt-thumb-frame">
            ${ytThumbImgHTML(data, videoId, cat)}
            ${ArchiveUI.posterEditButtonHTML()}
          </div>
        </div>

        <div class="yt-meta-col">
          <div class="yt-title-row">
            <h1 class="yt-title">
              ${watchUrl
                ? `<a href="${ArchiveUI.esc(watchUrl)}" target="_blank" rel="noopener noreferrer" class="yt-title-link">${ArchiveUI.esc(data.title)}</a>`
                : ArchiveUI.esc(data.title)}
            </h1>
            ${ArchiveUI.editButtonHTML()}
          </div>

          ${channelName ? `
          <div class="yt-channel-row">
            ${channelUrl
              ? `<a href="${ArchiveUI.esc(channelUrl)}" target="_blank" rel="noopener noreferrer" class="yt-channel-avatar" aria-hidden="true" tabindex="-1">${ArchiveUI.esc(channelInitial)}</a>`
              : `<span class="yt-channel-avatar" aria-hidden="true">${ArchiveUI.esc(channelInitial)}</span>`}
            <div class="yt-channel-info">
              ${channelUrl
                ? `<a href="${ArchiveUI.esc(channelUrl)}" target="_blank" rel="noopener noreferrer" class="yt-channel-name">${ArchiveUI.esc(channelName)}</a>`
                : `<span class="yt-channel-name">${ArchiveUI.esc(channelName)}</span>`}
            </div>
          </div>` : ""}

          ${realDescription ? `
          <div class="yt-desc-box${likelyLong ? " is-collapsible is-collapsed" : ""}" id="yt-desc-box">
            ${metaLine ? `<div class="yt-desc-meta">${ArchiveUI.esc(metaLine)}</div>` : ""}
            <p id="yt-desc-text" class="yt-desc-text${likelyLong ? " is-collapsed" : ""}">${ArchiveUI.esc(realDescription)}</p>
            ${likelyLong ? `<button type="button" id="yt-desc-toggle" class="yt-desc-toggle" aria-expanded="false">...more</button>` : ""}
          </div>` : (metaLine ? `<div class="yt-submeta-line">${ArchiveUI.esc(metaLine)}</div>` : "")}

          ${data.notes ? `
          <div class="yt-notes-box">
            <div class="detail-meta-key mb-1">Notes</div>
            <p class="font-body-md text-primary text-sm whitespace-pre-wrap">${ArchiveUI.esc(data.notes)}</p>
          </div>` : ""}
        </div>
      </div>

      <section class="yt-thoughts-section">
        <div class="yt-thoughts-head">
          <h3 class="font-headline-md text-primary uppercase text-base">Thoughts</h3>
          ${ArchiveUI.addLogButtonHTML()}
        </div>
        <div class="yt-thoughts-box thoughts-drop-zone" id="thoughts-drop-zone" tabindex="-1">
          <div id="log-list">${logs.length ? logs.map(detailThoughtHTML).join("") : `<div class="detail-thoughts-empty">NO THOUGHTS YET</div>`}</div>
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
  wireThoughtsDump(root, data, cat.slug, data.slug);

  const descBox = document.getElementById("yt-desc-box");
  const descEl = document.getElementById("yt-desc-text");
  const toggleBtn = document.getElementById("yt-desc-toggle");
  if (descBox && descEl && toggleBtn) {
    const setExpanded = (expanded) => {
      descEl.classList.toggle("is-collapsed", !expanded);
      descBox.classList.toggle("is-collapsed", !expanded);
      toggleBtn.textContent = expanded ? "Show less" : "...more";
      toggleBtn.setAttribute("aria-expanded", String(expanded));
    };

    const syncOverflow = () => {
      if (descEl.scrollHeight > 0 && descEl.clientHeight > 0 && descEl.scrollHeight <= descEl.clientHeight + 2) {
        descEl.classList.remove("is-collapsed");
        descBox.classList.remove("is-collapsible", "is-collapsed");
        toggleBtn.remove();
      }
    };

    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(syncOverflow);
    } else {
      syncOverflow();
    }

    toggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isCollapsed = descEl.classList.contains("is-collapsed");
      setExpanded(isCollapsed);
    });

    descBox.addEventListener("click", (e) => {
      if (!descEl.classList.contains("is-collapsed")) return;
      if (e.target.closest("a, button")) return;
      const sel = typeof window.getSelection === "function" ? String(window.getSelection()) : "";
      if (sel) return;
      setExpanded(true);
    });
  }

  maybeLazyHydrateYouTube(data, videoId, cat.slug, data.slug).catch(() => {});
}

async function renderItem(category, itemSlug) {
  closeFilterDrawer();
  closeStatusPopover();
  currentFilterScope = null;
  ArchiveUI.setFilterToggleHandler(null);

  const cat = window.ArchiveConfigHelpers.categoryFor(category);
  const root = document.getElementById("library-root");
  if (!cat) {
    document.querySelector("main")?.classList.remove("is-yt-detail");
    ArchiveUI.setHeaderContext({ category: null, showFilter: false, addPreset: "" });
    root.innerHTML = `<div class="folder-empty">ITEM NOT FOUND</div>`;
    return;
  }

  ArchiveUI.setHeaderContext({ category: cat, showFilter: false, addPreset: cat.slug });

  const color = window.ArchiveConfigHelpers.groupColor(cat.group);
  const arch = window.ARCHIVE_ARCHETYPES[cat.archetype];

  let data = await window.ArchiveAPI.fetchItemBySlug(category, itemSlug);
  if (!data) {
    document.querySelector("main")?.classList.remove("is-yt-detail");
    root.innerHTML = `<div class="folder-empty">ITEM NOT FOUND</div>`;
    return;
  }

  // Dedicated YouTube detail page (mobile full-width, tablet single-col, desktop 2-column workbench)
  if (isYouTubeDetailItem(data, cat)) {
    const logs = await window.ArchiveAPI.fetchLogs(data.id);
    renderYouTubeDetail(root, data, cat, arch, logs);
    return;
  }

  document.querySelector("main")?.classList.remove("is-yt-detail");

  // Hydrate / repair / backfill aired watched episodes on load without stamping today's date
  if (window.ArchiveAPI.hydrateEpisodeTicks) {
    const hydrated = await window.ArchiveAPI.hydrateEpisodeTicks(data.id);
    if (hydrated) data = hydrated;
  }

  const logs = await window.ArchiveAPI.fetchLogs(data.id);
  const mediaKey = data.media_type || cat.slug;
  const aspectKey = resolveDetailAspectKey(data, cat);
  const ratioClass = window.getMediaAspectRatio(aspectKey).className;
  const isLandscape = aspectKey === "youtube" || aspectKey === "article";
  const isShort = aspectKey === "youtube_short";

  const allowedStatuses = window.getAllowedStatuses(aspectKey === "youtube_short" ? "youtube" : mediaKey);
  const statusNorm = window.ArchiveConfigHelpers.normalizeStatus(data.status);
  const statusLbl = window.getStatusLabel(aspectKey === "youtube_short" ? "youtube" : mediaKey, statusNorm);
  const displayYear = data.year || (data.release_date ? String(data.release_date).slice(0, 4) : "");
  const dateRaw = statusNorm !== "future" ? (data.completed_at || data.last_watched_at || "") : "";
  const dateText = formatDetailDate(dateRaw);

  const creatorLabel = detailCreatorLabel(aspectKey, cat.slug);
  const creatorText = Array.isArray(data.creators) && data.creators.length ? data.creators.join(", ") : "";
  const sizeFact = detailSizeFact(data, aspectKey);
  const genresText = Array.isArray(data.genres) && data.genres.length ? data.genres.join(", ") : "";
  const synopsisText = String(data.overview || data.metadata?.description || "").trim();
  const hasFacts = Boolean(creatorText || sizeFact || genresText || data.source_url);
  const showSourceLink = Boolean(data.source_url && /^https?:\/\//i.test(data.source_url));
  const openLinkLabel = aspectKey === "youtube" || aspectKey === "youtube_short" ? "Watch on YouTube" : "Open Link";

  root.innerHTML = `
    <div class="detail-wrap">
      <div class="detail-hero ${isLandscape ? "is-landscape" : ""}">
        <div class="detail-poster-frame ${isLandscape ? "is-landscape" : isShort ? "is-short" : ""} ${ratioClass}">
          ${posterImgHTML(data, cat, color, "text-4xl")}
          ${ArchiveUI.posterEditButtonHTML()}
        </div>
        <div class="detail-info-col">
          <div class="detail-title-row">
            <h1 class="detail-title">${ArchiveUI.esc(data.title)}${displayYear ? ` <span class="title-year">(${ArchiveUI.esc(displayYear)})</span>` : ""}</h1>
            ${ArchiveUI.editButtonHTML()}
          </div>
          <div class="detail-status-row">
            <div class="detail-status-wrap">
              <button type="button" id="detail-status-btn" class="detail-status-btn" aria-haspopup="menu" aria-expanded="false">
                <span>${ArchiveUI.esc(statusLbl)}</span>
                <span class="material-symbols-outlined">expand_more</span>
              </button>
            </div>
            ${dateText ? `<span class="detail-status-date">${ArchiveUI.esc(dateText)}</span>` : ""}
          </div>
          ${(hasFacts || synopsisText) ? `
          <div class="detail-meta-box">
            ${hasFacts ? `
            <div class="detail-meta-facts">
              ${creatorText ? `<div class="detail-meta-line"><span class="detail-meta-key">${ArchiveUI.esc(creatorLabel)}</span>${ArchiveUI.esc(creatorText)}</div>` : ""}
              ${sizeFact ? `<div class="detail-meta-line"><span class="detail-meta-key">${ArchiveUI.esc(sizeFact[0])}</span>${ArchiveUI.esc(sizeFact[1])}</div>` : ""}
              ${genresText ? `<div class="detail-meta-line"><span class="detail-meta-key">Genres</span>${ArchiveUI.esc(genresText)}</div>` : ""}
              ${showSourceLink ? `<a href="${ArchiveUI.esc(data.source_url)}" target="_blank" rel="noopener noreferrer" class="detail-source-link">${ArchiveUI.esc(openLinkLabel)}</a>` : ""}
            </div>` : ""}
            ${synopsisText ? `<p class="detail-synopsis detail-synopsis-desktop">${ArchiveUI.esc(synopsisText)}</p>` : ""}
          </div>` : ""}
        </div>
      </div>

      ${(synopsisText && !isLandscape) ? `<div class="detail-meta-box detail-synopsis-mobile"><p class="detail-synopsis">${ArchiveUI.esc(synopsisText)}</p></div>` : ""}

      ${data.notes ? `<div class="detail-note-box"><div class="detail-meta-key mb-1">Notes</div><p class="font-body-md text-primary text-sm whitespace-pre-wrap">${ArchiveUI.esc(data.notes)}</p></div>` : ""}

      ${renderSeasonTrackerHTML(data)}

      ${arch.log?.enabled !== false ? `
      <section class="detail-thoughts-section">
        <div class="detail-thoughts-head">
          <h3 class="font-headline-md text-primary uppercase text-base">Thoughts</h3>
          ${ArchiveUI.addLogButtonHTML()}
        </div>
        <div class="detail-thoughts-box thoughts-drop-zone" id="thoughts-drop-zone" tabindex="-1">
          <div id="log-list">${logs.length ? logs.map(detailThoughtHTML).join("") : `<div class="detail-thoughts-empty">NO THOUGHTS YET</div>`}</div>
        </div>
      </section>` : ""}
    </div>
  `;

  window.ArchiveAPI.hydratePostersIn(root);
  window.onArchiveLogAdded = () => renderItem(category, itemSlug);
  window.onArchiveItemAdded = () => renderItem(category, itemSlug);
  ArchiveUI.wireAddLogButton(data.id, arch.log);
  ArchiveUI.wireEditButton(data, cat.slug);
  ArchiveUI.wirePosterEdit(data.id, () => renderItem(category, itemSlug));
  wireThoughtsDump(root, data, category, itemSlug);

  // Floating status popover (never stretches poster or pushes layout)
  const statusBtn = document.getElementById("detail-status-btn");
  statusBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const existing = document.getElementById("detail-status-popover");
    if (existing) {
      closeStatusPopover();
      statusBtn.setAttribute("aria-expanded", "false");
      return;
    }

    const popover = document.createElement("div");
    popover.id = "detail-status-popover";
    popover.className = "detail-status-popover";
    popover.setAttribute("role", "menu");
    popover.innerHTML = allowedStatuses.map((s) =>
      `<button type="button" role="menuitem" class="detail-popover-opt ${s.value === statusNorm ? "active" : ""}" data-status="${s.value}">${ArchiveUI.esc(s.label)}</button>`
    ).join("")
      + `<div class="detail-popover-divider"></div>`
      + `<button type="button" role="menuitem" class="detail-popover-opt danger" data-action="remove">Remove</button>`;

    statusBtn.parentElement.appendChild(popover);
    statusBtn.setAttribute("aria-expanded", "true");

    const onOutside = (ev) => {
      if (!popover.contains(ev.target) && ev.target !== statusBtn && !statusBtn.contains(ev.target)) {
        closeStatusPopover();
        statusBtn.setAttribute("aria-expanded", "false");
      }
    };
    const onEsc = (ev) => {
      if (ev.key === "Escape") {
        closeStatusPopover();
        statusBtn.setAttribute("aria-expanded", "false");
      }
    };
    document.addEventListener("click", onOutside);
    document.addEventListener("keydown", onEsc);
    statusPopoverCleanup = () => {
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
          closeStatusPopover();
          await window.ArchiveAPI.deleteItem(data.id);
          window.location.href = `/library/${cat.slug}`;
          return;
        }
        closeStatusPopover();
        statusBtn.setAttribute("aria-expanded", "false");
        await window.ArchiveAPI.updateItem(data.id, { status: opt.dataset.status });
        renderItem(category, itemSlug);
      });
    });
  });

  // TV & Anime Season & Episode controls
  document.getElementById("load-tv-seasons-btn")?.addEventListener("click", async (e) => {
    e.currentTarget.textContent = "Loading...";
    attemptedSeasonFetch.delete(`${data.id}:all`);
    await window.ArchiveAPI.ensureTvSeasons(data.id);
    renderItem(category, itemSlug);
  });

  root.querySelectorAll(".js-season-tab").forEach((tab) => {
    tab.addEventListener("click", async () => {
      const sNum = Number(tab.dataset.season);
      activeSeasonByItem.set(data.id, sNum);
      await renderItem(category, itemSlug);
    });
  });

  root.querySelectorAll(".js-season-mark-all").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const sNum = Number(btn.dataset.season);
      const watched = btn.dataset.watched === "1";
      const fallbackCount = Number(btn.dataset.fallbackCount || 0);
      await window.ArchiveAPI.markSeasonWatched(data.id, sNum, watched, fallbackCount);
      renderItem(category, itemSlug);
    });
  });

  // Right-side checkbox ONLY toggles watched/unwatched (never opens Thoughts)
  root.querySelectorAll(".js-ep-toggle").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const sNum = Number(btn.dataset.season);
      const eNum = Number(btn.dataset.ep);
      await window.ArchiveAPI.toggleEpisodeWatched(data.id, sNum, eNum);
      renderItem(category, itemSlug);
    });
  });

  // Episode row body ONLY opens Thoughts hide-up popup (never toggles watched)
  root.querySelectorAll(".js-ep-open-notes").forEach((row) => {
    row.addEventListener("click", () => {
      const code = row.dataset.code;
      const epTitle = row.dataset.epTitle || "";
      const currentVal = data.progress_map?.episode_notes?.[code] || "";
      ArchiveUI.openThoughtSheet({
        title: code,
        subtitle: epTitle,
        value: currentVal,
        placeholder: `Thoughts on ${code}...`,
        showClear: Boolean(currentVal),
        onSave: async (text) => {
          await window.ArchiveAPI.saveEpisodeNote(data.id, code, text);
          renderItem(category, itemSlug);
        },
        onClear: async () => {
          await window.ArchiveAPI.saveEpisodeNote(data.id, code, "");
          renderItem(category, itemSlug);
        },
      });
    });
  });

  // Trigger lazy authoritative season & episode lookup in background
  const activeSeasonNum = activeSeasonByItem.get(data.id);
  maybeLazyFetchEpisodes(data, category, itemSlug, activeSeasonNum).catch(() => {});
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
    const editSheet = document.getElementById("edit-sheet");
    const thoughtSheet = document.getElementById("thought-sheet");
    const search = document.getElementById("search-overlay");
    if (filterDrawerOpen) return;
    if (modal && !modal.classList.contains("hidden")) return;
    if (editSheet && editSheet.classList.contains("open")) return;
    if (thoughtSheet && thoughtSheet.classList.contains("open")) return;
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
