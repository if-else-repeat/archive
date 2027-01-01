// ============================================================
// ARCHIVE — shared chrome & modals
// Every page includes empty #archive-header and #archive-modal-root,
// then calls ArchiveUI.mount(page).
// ============================================================

window.ArchiveUI = (function () {
  const { categoryFor, groupColor, normalizeStatus, mediaStatusConfig } = window.ArchiveConfigHelpers;

  const FOLDER_LOGO_SVG = `<svg viewBox="0 0 24 24" fill="none"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z" fill="#0e0e0e"/></svg>`;

  let headerCtx = { page: "", category: null, showFilter: false, addPreset: "" };
  let filterToggleHandler = null;
  let activeFilterCount = 0;

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ---------------- header ----------------
  function headerHTML(page, ctx = {}) {
    const cat = ctx.category || null;
    const showFilter = Boolean(ctx.showFilter);
    const addPreset = ctx.addPreset !== undefined ? String(ctx.addPreset || "") : (cat ? cat.slug : "");
    const catColor = cat ? groupColor(cat.group) : "";
    const catTitleHTML = cat
      ? `<a href="/library/${esc(cat.slug)}" class="header-cat-title" title="${esc(cat.label)}">
          <span class="material-symbols-outlined" style="color:${catColor}">${esc(cat.icon)}</span>
          <span class="header-cat-label">${esc(cat.label)}</span>
        </a>`
      : "";
    const hasCustom = Boolean(activeFilterCount > 0);
    const filterBtnHTML = showFilter
      ? `<button type="button" id="header-filter-btn" class="icon-btn ${hasCustom ? "filter-active" : ""}" aria-label="Filter" aria-expanded="false">
          <span class="material-symbols-outlined">tune</span>
          ${hasCustom ? `<span class="filter-dot" aria-hidden="true"></span>` : ""}
        </button>`
      : "";

    return `
    <header class="archive-header bg-surface-container-low sticky top-0 z-50">
      <div class="max-w-[1480px] mx-auto header-inner">
        <div class="header-left">
          <a href="/" aria-label="Home" class="logo-btn">${FOLDER_LOGO_SVG}</a>
          ${catTitleHTML}
        </div>
        <div class="header-actions">
          ${filterBtnHTML}
          <button type="button" id="header-add-btn" class="icon-btn js-open-add" data-preset="${esc(addPreset)}" aria-label="Add"><span class="material-symbols-outlined">add</span></button>
          <button type="button" id="open-search-btn" aria-label="Search" class="icon-btn"><span class="material-symbols-outlined">search</span></button>
          <a href="/library" aria-label="Library" class="icon-btn ${page === "library" ? "active" : ""}"><span class="material-symbols-outlined">local_library</span></a>
          <a href="/profile" aria-label="Profile" class="icon-btn ${page === "profile" ? "active" : ""}"><span class="material-symbols-outlined">person</span></a>
        </div>
      </div>
    </header>`;
  }

  function setHeaderContext({ category = null, showFilter = false, addPreset = "" } = {}) {
    headerCtx = { ...headerCtx, category, showFilter, addPreset };
    const headerRoot = document.getElementById("archive-header");
    if (!headerRoot) return;
    headerRoot.innerHTML = headerHTML(headerCtx.page, headerCtx);
    wireSearchOverlay();
    wireAddButtons();
    wireFilterButton();
  }

  function setFilterButtonState(countOrActive = 0, isOpen = false) {
    const isActive = typeof countOrActive === "boolean" ? countOrActive : Number(countOrActive) > 0;
    activeFilterCount = isActive ? 1 : 0;
    const btn = document.getElementById("header-filter-btn");
    if (!btn) return;
    btn.classList.toggle("filter-active", isActive || isOpen);
    btn.setAttribute("aria-expanded", isOpen ? "true" : "false");
    const existingDot = btn.querySelector(".filter-dot");
    if (isActive) {
      if (!existingDot) {
        const dot = document.createElement("span");
        dot.className = "filter-dot";
        dot.setAttribute("aria-hidden", "true");
        btn.appendChild(dot);
      }
    } else if (existingDot) {
      existingDot.remove();
    }
  }

  function setFilterToggleHandler(fn) {
    filterToggleHandler = typeof fn === "function" ? fn : null;
  }

  function wireFilterButton() {
    const btn = document.getElementById("header-filter-btn");
    if (!btn) return;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (filterToggleHandler) filterToggleHandler();
    });
  }

  function searchOverlayHTML() {
    return `
    <div id="search-overlay" class="search-overlay hidden">
      <div class="max-w-2xl w-full mx-auto pt-4">
        <div class="flex items-center gap-3 mb-4">
          <input id="search-input" class="search-overlay-input" placeholder="Query archive..." type="text"/>
          <button id="close-search-btn" class="icon-btn shrink-0" aria-label="Close search"><span class="material-symbols-outlined">close</span></button>
        </div>
        <div id="search-results" class="flex flex-col gap-2"></div>
      </div>
    </div>`;
  }

  function closeSearchOverlay() {
    const overlay = document.getElementById("search-overlay");
    const results = document.getElementById("search-results");
    const input = document.getElementById("search-input");
    if (!overlay || overlay.classList.contains("hidden")) return;
    overlay.classList.add("hidden");
    overlay.classList.remove("flex");
    if (results) results.innerHTML = "";
    if (input) input.value = "";
  }

  function wireSearchOverlay() {
    const openBtn = document.getElementById("open-search-btn");
    const closeBtn = document.getElementById("close-search-btn");
    const overlay = document.getElementById("search-overlay");
    const input = document.getElementById("search-input");
    const results = document.getElementById("search-results");
    if (!openBtn || !overlay || !input || !results) return;
    openBtn.addEventListener("click", () => {
      overlay.classList.remove("hidden");
      overlay.classList.add("flex");
      setTimeout(() => input.focus(), 50);
    });
    if (closeBtn && !closeBtn.dataset.wired) {
      closeBtn.dataset.wired = "1";
      closeBtn.addEventListener("click", closeSearchOverlay);
    }
    if (!input.dataset.wired) {
      input.dataset.wired = "1";
      let t;
      input.addEventListener("input", () => {
        clearTimeout(t);
        t = setTimeout(async () => {
          const q = input.value.trim();
          if (q.length < 2) { results.innerHTML = ""; return; }
          const hits = await window.ArchiveAPI.search(q);
          results.innerHTML = hits.length
            ? hits.map((h) => `
              <a href="/library/${esc(h.category)}/${esc(h.slug || "")}" class="curved-card p-3 flex items-center justify-between gap-2">
                <span class="font-body-md text-primary text-sm truncate">${esc(h.title)}</span>
                <span class="font-meta-mono text-[10px] text-surface-variant uppercase shrink-0">${esc(window.getStatusLabel(h.media_type || h.category, h.status))} / ${esc(String(h.category || "").replace("-", " "))}</span>
              </a>`).join("")
            : `<div class="curved-card p-4 font-meta-mono text-[11px] text-surface-variant text-center">NO MATCHES</div>`;
        }, 250);
      });
    }
  }

  // ---------------- contextual add/edit buttons ----------------
  function addButtonHTML(presetCategory) {
    return `<button class="brut-btn-sm primary js-open-add inline-flex items-center gap-1" data-preset="${esc(presetCategory || "")}" aria-label="Add"><span class="material-symbols-outlined text-base">add</span> ADD</button>`;
  }
  function wireAddButtons() {
    document.querySelectorAll(".js-open-add").forEach((btn) => {
      if (btn.dataset.addWired === "1") return;
      btn.dataset.addWired = "1";
      btn.addEventListener("click", () => openAddModal(btn.dataset.preset || null));
    });
  }

  // ---------------- global auto-growing textarea helper ----------------
  function autoResizeTextarea(el) {
    if (!el || el.tagName !== "TEXTAREA") return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }

  function autoResizeTextareas(root) {
    const scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll("textarea").forEach(autoResizeTextarea);
  }

  function ensureTextareaAutoResizeWired() {
    if (document.documentElement.dataset.textareaAutoResizeWired) return;
    document.documentElement.dataset.textareaAutoResizeWired = "1";
    document.addEventListener("input", (e) => {
      if (e.target && e.target.tagName === "TEXTAREA") {
        autoResizeTextarea(e.target);
      }
    });
  }

  // ---------------- external platform links builder ----------------
  function extractYouTubeId(raw) {
    if (!raw) return "";
    const str = String(raw).trim();
    const m = str.match(/(?:youtube\.com\/(?:watch\?.*?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{11}$/.test(str) ? str : "";
  }

  function buildExternalLinks(externalIds, mediaType, title, sourceUrl = "", externalId = "", source = "") {
    const ext = externalIds && typeof externalIds === "object" ? externalIds : {};
    const mt = String(mediaType || "").toLowerCase();
    const links = [];

    const imdbId = ext.imdb ? String(ext.imdb).trim() : "";
    if (imdbId) {
      links.push({ key: "imdb", label: "IMDb", url: `https://www.imdb.com/title/${encodeURIComponent(imdbId)}/` });
    }

    const tmdbId = ext.tmdb ? String(ext.tmdb).trim() : (source === "tmdb" && externalId ? String(externalId).trim() : "");
    if (tmdbId) {
      const kind = mt === "movie" || mt === "documentary" ? "movie" : "tv";
      links.push({ key: "tmdb", label: "TMDB", url: `https://www.themoviedb.org/${kind}/${encodeURIComponent(tmdbId)}` });
    }

    const tvdbId = ext.tvdb ? String(ext.tvdb).trim() : "";
    if (tvdbId) {
      const kind = mt === "movie" || mt === "documentary" ? "movie" : "series";
      links.push({ key: "tvdb", label: "TVDB", url: `https://thetvdb.com/dereferrer/${kind}/${encodeURIComponent(tvdbId)}` });
    }

    const simklId = ext.simkl ? String(ext.simkl).trim() : (source === "simkl" && externalId ? String(externalId).trim() : "");
    if (simklId) {
      const kind = mt === "movie" || mt === "documentary" ? "movies" : mt === "anime" ? "anime" : "tv";
      links.push({ key: "simkl", label: "Simkl", url: `https://simkl.com/${kind}/${encodeURIComponent(simklId)}` });
    }

    const malId = ext.mal ? String(ext.mal).trim() : "";
    if (malId) {
      const kind = mt === "manga" || mt === "comic" ? "manga" : "anime";
      links.push({ key: "mal", label: "MAL", url: `https://myanimelist.net/${kind}/${encodeURIComponent(malId)}` });
    }

    const anilistId = ext.anilist ? String(ext.anilist).trim() : (source === "anilist" && externalId ? String(externalId).trim() : "");
    if (anilistId) {
      const kind = mt === "manga" || mt === "comic" ? "manga" : "anime";
      links.push({ key: "anilist", label: "AniList", url: `https://anilist.co/${kind}/${encodeURIComponent(anilistId)}` });
    }

    const ytId = extractYouTubeId(ext.youtube || (source === "youtube" ? externalId : "") || sourceUrl);
    if (ytId) {
      links.push({ key: "youtube", label: "YouTube", url: `https://www.youtube.com/watch?v=${encodeURIComponent(ytId)}` });
    }

    const isbnId = ext.isbn ? String(ext.isbn).trim() : "";
    if (isbnId) {
      links.push({ key: "isbn", label: "Open Library", url: `https://openlibrary.org/isbn/${encodeURIComponent(isbnId)}` });
    }

    const igdbVal = ext.igdb ? String(ext.igdb).trim() : "";
    if (igdbVal || (mt === "game" && title)) {
      const igdbUrl = /^https?:\/\//i.test(igdbVal)
        ? igdbVal
        : `https://www.igdb.com/search?type=1&q=${encodeURIComponent(title || igdbVal)}`;
      links.push({ key: "igdb", label: "IGDB", url: igdbUrl });
    }

    return links;
  }

  function externalLinkIconSVG() {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M14 4h6v6"/><path d="M10 14L20 4"/><path d="M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5"/></svg>`;
  }

  function pencilIconSVG() {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><path d="M16.5 3.5l4 4L7 21H3v-4L16.5 3.5z"/><path d="M13.5 6.5l4 4"/></svg>`;
  }

  function editButtonHTML() {
    return `<button type="button" class="detail-edit-btn js-open-edit" aria-label="Edit item" title="Edit">${pencilIconSVG()}</button>`;
  }

  function edgeEditTabHTML() {
    return editButtonHTML();
  }

  function wireEditButton(itemData, categorySlug) {
    document.querySelectorAll(".js-open-edit").forEach((btn) => {
      if (btn.dataset.editWired === "1") return;
      btn.dataset.editWired = "1";
      btn.addEventListener("click", () => openEditSheet(itemData, categorySlug));
    });
  }

  // ---------------- shared add modal + bottom-anchored edit & thought sheets ----------------
  let state = {};
  let editState = {};
  let cachedLists = [];
  let cachedEditLists = [];
  let activeThoughtHandlers = null;

  function modalShellHTML() {
    return `
    <div id="add-modal" class="fixed inset-0 z-[100] hidden items-start md:items-center justify-center modal-backdrop archive-modal-backdrop">
      <div class="edit-panel-card">
        <div class="flex justify-between items-center gap-2 mb-3">
          <div class="flex items-center gap-2 min-w-0">
            <h3 id="add-modal-title" class="font-headline-md text-primary uppercase text-base truncate">Add to Archive</h3>
          </div>
          <button id="add-modal-close" type="button" class="icon-btn" aria-label="Close"><span class="material-symbols-outlined">close</span></button>
        </div>
        <div id="add-meta-strip" class="flex items-center justify-between gap-2 mb-3">
          <div id="add-category-badge"></div>
          <button id="toggle-custom-entry" type="button" class="brut-btn-sm hidden">Create Custom Entry</button>
        </div>
        <div id="add-dynamic-fields" class="edit-panel-body"></div>
        <div class="edit-action-bar">
          <div class="flex items-center gap-2">
            <button id="add-cancel-btn" type="button" class="edit-cancel-btn">Cancel</button>
            <button id="add-delete-btn" type="button" class="brut-btn-sm danger hidden">Delete</button>
          </div>
          <button id="add-submit" type="button" class="edit-save-btn">Keep it</button>
        </div>
        <p id="add-status-msg" class="font-meta-mono text-[10px] text-brut-cyan mt-2 hidden"></p>
      </div>
    </div>

    <div id="edit-sheet-backdrop" class="bottom-sheet-backdrop" aria-hidden="true"></div>
    <aside id="edit-sheet" class="bottom-sheet" role="dialog" aria-modal="true" aria-label="Edit item" aria-hidden="true">
      <div class="bottom-sheet-head">
        <div id="edit-sheet-title" class="bottom-sheet-title">Edit Item</div>
        <button id="edit-sheet-close" type="button" class="icon-btn" aria-label="Close"><span class="material-symbols-outlined">close</span></button>
      </div>
      <div id="edit-sheet-body" class="bottom-sheet-body"></div>
      <div class="bottom-sheet-foot">
        <div class="flex items-center gap-2">
          <button id="edit-sheet-delete" type="button" class="brut-btn-sm danger">Delete</button>
          <button id="edit-sheet-cancel" type="button" class="edit-cancel-btn">Cancel</button>
        </div>
        <div class="flex items-center gap-2">
          <span id="edit-sheet-msg" class="font-meta-mono text-[10px] text-brut-cyan hidden"></span>
          <button id="edit-sheet-save" type="button" class="edit-save-btn">Save</button>
        </div>
      </div>
    </aside>

    <div id="thought-sheet-backdrop" class="bottom-sheet-backdrop" aria-hidden="true"></div>
    <aside id="thought-sheet" class="bottom-sheet" role="dialog" aria-modal="true" aria-label="Thoughtbox" aria-hidden="true">
      <div class="bottom-sheet-head">
        <div class="min-w-0">
          <div id="thought-sheet-title" class="bottom-sheet-title">Thought</div>
          <div id="thought-sheet-subtitle" class="font-body-md text-xs text-surface-variant truncate"></div>
        </div>
        <button id="thought-sheet-close" type="button" class="icon-btn" aria-label="Close"><span class="material-symbols-outlined">close</span></button>
      </div>
      <div class="bottom-sheet-body">
        <div id="thought-sheet-extra" class="mb-2.5 hidden"></div>
        <textarea id="thought-sheet-input" rows="3" class="edit-field-input" placeholder="Write your thoughts..."></textarea>
        <div id="thought-sheet-files" class="thought-pending-files hidden"></div>
        <input id="thought-sheet-file-input" type="file" multiple accept="*/*" class="hidden"/>
      </div>
      <div class="bottom-sheet-foot">
        <div class="flex items-center gap-2">
          <button id="thought-sheet-attach" type="button" class="thought-attach-btn hidden" aria-label="Attach files" title="Attach files">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
          </button>
          <button id="thought-sheet-clear" type="button" class="edit-cancel-btn">Clear</button>
        </div>
        <div class="flex items-center gap-2">
          <button id="thought-sheet-cancel" type="button" class="edit-cancel-btn">Close</button>
          <button id="thought-sheet-save" type="button" class="edit-save-btn">Save</button>
        </div>
      </div>
    </aside>

    <div id="archive-lightbox" class="archive-lightbox hidden" role="dialog" aria-modal="true" aria-label="Image preview" aria-hidden="true">
      <div class="archive-lightbox-bar">
        <span id="archive-lightbox-name" class="archive-lightbox-name"></span>
        <div class="flex items-center gap-2 shrink-0">
          <a id="archive-lightbox-download" class="brut-btn-sm" download="">Download</a>
          <button id="archive-lightbox-close" type="button" class="brut-btn-sm primary" aria-label="Close">Close</button>
        </div>
      </div>
      <div class="archive-lightbox-stage">
        <img id="archive-lightbox-img" alt=""/>
      </div>
    </div>`;
  }

  function listCheckboxesHTML() {
    if (!cachedLists.length) return "";
    const selected = new Set(state.list_ids || []);
    return `
    <div class="mb-4">
      <label class="field-label">Lists</label>
      <div class="flex flex-wrap gap-2">
        ${cachedLists.map((l) => `
          <button type="button" class="list-chip js-list-toggle ${selected.has(l.id) ? "active" : ""}" data-list-id="${esc(l.id)}">
            ${esc(l.name)}
          </button>`).join("")}
      </div>
    </div>`;
  }

  function statusButtonsHTML(arch) {
    const mediaKey = state.category || state.media_type;
    const statuses = window.getAllowedStatuses(mediaKey);
    const currentNorm = normalizeStatus(state.status);
    if (arch?.statuses?.length <= 1 && statuses.length <= 1) {
      state.status = arch.statuses[0].value;
      return "";
    }
    const isRestricted = mediaKey === "movies" || mediaKey === "movie" || mediaKey === "youtube" || mediaKey === "video";
    const legacyMismatch = currentNorm && !statuses.some((s) => s.value === currentNorm);
    const showRemoveBtn = Boolean(state.editingId) && isRestricted;

    return `
    <div class="mb-4">
      <label class="field-label">Status${legacyMismatch ? ` (Currently: ${esc(window.getStatusLabel(mediaKey, currentNorm))})` : ""}</label>
      <div class="grid ${statuses.length === 2 ? "grid-cols-2" : "grid-cols-3"} gap-2">
        ${statuses.map((s) => `<button type="button" class="status-pill js-status ${currentNorm === s.value ? "active" : ""}" data-status="${s.value}">${esc(s.label)}</button>`).join("")}
      </div>
      ${showRemoveBtn ? `<button type="button" id="status-remove-btn" class="status-pill status-pill-remove w-full mt-2">Remove / Not in list</button>` : ""}
    </div>`;
  }

  function dynamicFieldsHTML() {
    const arch = window.ARCHIVE_ARCHETYPES[state.archetypeKey];
    const mediaKey = state.category || state.media_type;
    const mCfg = mediaStatusConfig(mediaKey);
    const isEditing = Boolean(state.editingId);
    const isCustom = Boolean(state.isCustomMode);
    const isMovie = mediaKey === "movies" || mediaKey === "movie";
    const showCatSelector = !isEditing && (isCustom || state.allowCategorySelect);
    const toggleBtn = document.getElementById("toggle-custom-entry");
    const metaStrip = document.getElementById("add-meta-strip");
    if (metaStrip) {
      metaStrip.classList.toggle("hidden", isEditing);
    }
    if (toggleBtn) {
      if (isEditing || !arch?.fetchable) {
        toggleBtn.classList.add("hidden");
      } else {
        toggleBtn.classList.remove("hidden");
        toggleBtn.textContent = isCustom ? "Search API Instead" : "Create Custom Entry";
      }
    }

    let html = "";

    if (isEditing) {
      const statuses = window.getAllowedStatuses(mediaKey);
      const currentNorm = normalizeStatus(state.status);
      const hasLegacyStatus = currentNorm && !statuses.some((s) => s.value === currentNorm);
      const ext = state.external_ids || {};
      const totalLabel = isMovie ? "Runtime (min)" : "Total Units";
      const creatorLabel = isMovie ? "Director" : "Creators";
      const overviewLabel = isMovie ? "Synopsis" : "Overview";

      html += `
      <div class="mb-2.5">
        <label class="edit-field-label" for="add-title">Title</label>
        <input id="add-title" class="edit-field-input" placeholder="Title" value="${esc(state.title || "")}"/>
      </div>
      <div class="grid grid-cols-2 gap-2.5 mb-2.5">
        <div>
          <label class="edit-field-label" for="edit-status-select">Status</label>
          <select id="edit-status-select" class="edit-field-input">
            ${statuses.map((s) => `<option value="${s.value}" ${currentNorm === s.value ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
            ${hasLegacyStatus ? `<option value="${currentNorm}" selected>${esc(window.getStatusLabel(mediaKey, currentNorm))}</option>` : ""}
          </select>
        </div>
        <div>
          <label class="edit-field-label" for="edit-completed-at">${esc(mCfg.completedLabel || "Finished")} Date</label>
          <input id="edit-completed-at" type="date" class="edit-field-input" value="${esc(state.completed_at || "")}"/>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2.5 mb-2.5">
        <div>
          <label class="edit-field-label" for="edit-year">Year</label>
          <input id="edit-year" class="edit-field-input" placeholder="2026" value="${esc(state.year || "")}"/>
        </div>
        <div>
          <label class="edit-field-label" for="edit-total-units">${totalLabel}</label>
          <input id="edit-total-units" type="number" min="0" class="edit-field-input" placeholder="158" value="${state.total_units ?? ""}"/>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2.5 mb-2.5">
        <div>
          <label class="edit-field-label" for="edit-score">Rating (0-10)</label>
          <input id="edit-score" type="number" min="0" max="10" step="0.5" class="edit-field-input" placeholder="-" value="${state.score ?? ""}"/>
        </div>
        <div>
          <label class="edit-field-label" for="edit-repeats">Repeats</label>
          <input id="edit-repeats" type="number" min="0" class="edit-field-input" value="${state.repeats ?? 0}"/>
        </div>
      </div>
      ${!isMovie ? `
      <div class="grid grid-cols-2 gap-2.5 mb-2.5">
        <div>
          <label class="edit-field-label" for="edit-progress">Progress</label>
          <input id="edit-progress" type="number" min="0" class="edit-field-input" value="${state.progress ?? 0}"/>
        </div>
        <div>
          <label class="edit-field-label" for="edit-started-at">${esc(mCfg.startedLabel || "Started")}</label>
          <input id="edit-started-at" type="date" class="edit-field-input" value="${esc(state.started_at || "")}"/>
        </div>
      </div>` : ""}
      <div class="grid grid-cols-2 gap-2.5 mb-2.5">
        <div>
          <label class="edit-field-label" for="edit-creators">${creatorLabel}</label>
          <input id="edit-creators" class="edit-field-input" placeholder="Comma separated" value="${esc((state.creators || []).join(", "))}"/>
        </div>
        <div>
          <label class="edit-field-label" for="edit-genres">Genres</label>
          <input id="edit-genres" class="edit-field-input" placeholder="Drama, Sci-Fi" value="${esc((state.genres || []).join(", "))}"/>
        </div>
      </div>
      <div class="mb-2.5">
        <label class="edit-field-label" for="edit-overview">${overviewLabel}</label>
        <textarea id="edit-overview" rows="2" class="edit-field-input" placeholder="Short summary">${esc(state.overview || "")}</textarea>
      </div>
      <div class="mb-2.5">
        <label class="edit-field-label" for="edit-notes">Notes</label>
        <textarea id="edit-notes" rows="2" class="edit-field-input" placeholder="Personal notes">${esc(state.notes || "")}</textarea>
      </div>
      <details class="edit-details-toggle">
        <summary>External IDs &amp; Poster</summary>
        <div class="edit-details-inner">
          <div class="grid grid-cols-3 gap-2 mb-2.5">
            <div>
              <label class="edit-field-label" for="edit-ext-imdb">IMDb</label>
              <input id="edit-ext-imdb" class="edit-field-input text-xs" placeholder="tt..." value="${esc(ext.imdb || "")}"/>
            </div>
            <div>
              <label class="edit-field-label" for="edit-ext-tmdb">TMDB</label>
              <input id="edit-ext-tmdb" class="edit-field-input text-xs" placeholder="ID" value="${esc(ext.tmdb || "")}"/>
            </div>
            <div>
              <label class="edit-field-label" for="edit-ext-simkl">Simkl</label>
              <input id="edit-ext-simkl" class="edit-field-input text-xs" placeholder="ID" value="${esc(ext.simkl || "")}"/>
            </div>
          </div>
          <div class="mb-2.5">
            <label class="edit-field-label" for="edit-poster-url">Poster URL</label>
            <input id="edit-poster-url" class="edit-field-input text-xs" placeholder="https://..." value="${esc(state.poster_url || "")}"/>
          </div>
          <label for="modal-poster-file" class="upload-btn py-2 text-[10px]">
            <span class="material-symbols-outlined text-sm">upload</span>
            <span id="modal-poster-label">${state.pendingPosterFile ? esc(state.pendingPosterFile.name) : "Upload Poster (auto-WebP)"}</span>
          </label>
          <input id="modal-poster-file" type="file" accept="image/jpeg,image/png,image/webp" class="hidden"/>
          ${listCheckboxesHTML()}
        </div>
      </details>`;

      document.getElementById("add-dynamic-fields").innerHTML = html;
      wireDynamicFieldEvents();
      return;
    }

    // Category selector in Custom Manual Entry mode or general Add flow (Home / All Library)
    if (showCatSelector) {
      html += `
      <div class="mb-3">
        <label class="edit-field-label">Media Type</label>
        <select id="add-category-select" class="edit-field-input">
          ${window.ARCHIVE_CATEGORIES.map((c) => `<option value="${c.slug}" ${c.slug === state.category ? "selected" : ""}>${esc(c.label)}</option>`).join("")}
        </select>
      </div>`;
    }

    // Title / API search input
    if (!isCustom && arch.fetchable) {
      html += `
      <div class="mb-3 relative">
        <label class="edit-field-label">${arch.fetchByUrl ? "Link" : "Title"}</label>
        <input id="add-title" class="edit-field-input" placeholder="${arch.fetchByUrl ? "Paste the URL..." : "Start typing to search..."}" value="${esc(state.title || "")}" autocomplete="off"/>
        <div id="add-suggestion" class="mt-2"></div>
      </div>`;
    } else {
      html += `
      <div class="mb-3">
        <label class="edit-field-label">${state.archetypeKey === "text" && !isCustom ? "Text" : "Title"}</label>
        ${state.archetypeKey === "text" && !isCustom
          ? `<textarea id="add-title" rows="3" class="edit-field-input" placeholder="Write it down...">${esc(state.title || "")}</textarea>`
          : `<input id="add-title" class="edit-field-input" placeholder="Title..." value="${esc(state.title || "")}"/>`}
      </div>`;
    }

    html += statusButtonsHTML(arch);

    if (isCustom) {
      html += `
      <div class="grid grid-cols-2 gap-2.5 mb-2.5">
        <div>
          <label class="edit-field-label">Year</label>
          <input id="edit-year" class="edit-field-input" placeholder="2026" value="${esc(state.year || "")}"/>
        </div>
        <div>
          <label class="edit-field-label">Total Units</label>
          <input id="edit-total-units" type="number" min="0" class="edit-field-input" placeholder="-" value="${state.total_units ?? ""}"/>
        </div>
      </div>
      <div class="mb-2.5">
        <label class="edit-field-label">Notes</label>
        <textarea id="edit-notes" rows="2" class="edit-field-input" placeholder="Personal notes...">${esc(state.notes || "")}</textarea>
      </div>
      <div class="mb-2.5">
        <label for="modal-poster-file" class="upload-btn py-2 text-[10px]">
          <span class="material-symbols-outlined text-sm">upload</span>
          <span id="modal-poster-label">${state.pendingPosterFile ? esc(state.pendingPosterFile.name) : "Upload Poster (optional)"}</span>
        </label>
        <input id="modal-poster-file" type="file" accept="image/jpeg,image/png,image/webp" class="hidden"/>
      </div>`;
      html += listCheckboxesHTML();
    } else {
      const dateField = arch.dateField(state.status);
      if (dateField) {
        html += `<div class="mb-3"><label class="edit-field-label">${dateField.label}</label><div id="add-date-picker" class="relative"></div></div>`;
      }
      html += listCheckboxesHTML();
      if (arch.log && arch.log.enabled) {
        html += `<div class="mb-3"><label class="edit-field-label">Notes</label><textarea id="add-note" rows="2" class="edit-field-input" placeholder="Whatever's on your mind...">${esc(state.notes || "")}</textarea></div>`;
      }
    }

    document.getElementById("add-dynamic-fields").innerHTML = html;
    if (!isCustom) {
      const dateField = arch.dateField(state.status);
      if (dateField) window.ArchiveDatePicker.attach("add-date-picker", state.date, (val) => (state.date = val));
    }
    wireDynamicFieldEvents();
  }

  function candidateListHTML(meta, currentCat) {
    const mismatch = meta.detected_category && meta.detected_category !== currentCat.slug;
    if (mismatch) {
      const mismatchCat = window.ArchiveConfigHelpers.categoryFor(meta.detected_category);
      return `<div class="candidate-warning">
        <span class="material-symbols-outlined text-lg" style="color:#FFC93D;">warning</span>
        <span>"${esc(meta.title)}" looks like ${mismatchCat ? "a " + esc(mismatchCat.label.replace(/s$/, "")) : "something else"}, not ${esc(currentCat.label.replace(/s$/, ""))}.</span>
      </div>`;
    }
    const candidates = meta.candidates && meta.candidates.length ? meta.candidates : [meta];
    return `<div class="candidate-list">${candidates.slice(0, 8).map((c, i) => `
      <div class="candidate-row js-candidate" data-index="${i}">
        <span>${esc(c.title)}</span>
        <span class="yr">${esc(c.year || "")}</span>
      </div>`).join("")}</div>`;
  }

  function wireDynamicFieldEvents() {
    const arch = window.ARCHIVE_ARCHETYPES[state.archetypeKey];
    const cat = categoryFor(state.category);
    const titleEl = document.getElementById("add-title");

    document.getElementById("add-category-select")?.addEventListener("change", (e) => {
      const nextCat = categoryFor(e.target.value);
      if (nextCat) {
        state.category = nextCat.slug;
        state.archetypeKey = nextCat.archetype;
        state.media_type = nextCat.mediaType || nextCat.slug;
        const allowed = window.getAllowedStatuses(nextCat.slug);
        if (allowed.length && !allowed.some((s) => s.value === normalizeStatus(state.status))) {
          state.status = allowed[0].value;
        }
        document.getElementById("add-category-badge").innerHTML = categoryBadgeHTML(nextCat);
        dynamicFieldsHTML();
      }
    });

    function isYouTubeLike(val) {
      return /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\//i.test(String(val || "").trim());
    }

    function applyNormalizedCandidate(norm, fallbackTitle, metaSource, box) {
      state.title = norm.title || fallbackTitle || state.title;
      state.original_title = norm.original_title || null;
      state.source = norm.source || metaSource || "manual";
      state.external_id = norm.external_id || "";
      state.media_type = norm.media_type || cat.mediaType || cat.slug;
      state.aspect_hint = norm.aspect_hint || (norm.source === "youtube" || norm.media_type === "video" ? "landscape" : state.aspect_hint);
      state.source_url = norm.source_url || state.source_url || "";
      state.year = norm.year ? String(norm.year) : "";
      state.release_date = norm.release_date || null;
      state.overview = norm.overview || "";
      state.genres = norm.genres || [];
      state.creators = norm.creators || [];
      state.poster_url = norm.poster_url || "";
      state.total_units = norm.total_units ?? null;
      state.unit_label = norm.unit_label || arch.unitLabel || null;
      state.external_ids = norm.external_ids || {};
      state.is_manual = false;

      if (titleEl) titleEl.value = state.title;
      if (box) {
        box.innerHTML = "";
        if (state.source === "youtube" && state.poster_url) {
          const preview = document.createElement("div");
          preview.className = "mt-2 border-2 border-black bg-background";
          const img = document.createElement("img");
          img.src = state.poster_url;
          img.alt = "";
          img.referrerPolicy = "no-referrer";
          img.loading = "lazy";
          img.dataset.posterTitle = state.title || "";
          img.className = "w-full aspect-video object-cover block";
          window.ArchiveAPI?.attachPosterFallback?.(img);
          preview.appendChild(img);
          box.appendChild(preview);
        }
        const confirmEl = document.createElement("p");
        confirmEl.className = "font-meta-mono text-[10px] text-brut-cyan mt-2";
        const creatorText = state.creators?.length ? ` / ${state.creators[0]}` : "";
        const yearText = state.year ? ` / ${state.year}` : "";
        confirmEl.textContent = `READY: "${state.title}"${creatorText}${yearText} [${state.source.toUpperCase()}]`;
        box.appendChild(confirmEl);
      }
    }

    async function runMetadataLookup(rawValue) {
      const box = document.getElementById("add-suggestion");
      if (!box) return;
      const trimmed = String(rawValue || "").trim();
      const ytPaste = isYouTubeLike(trimmed);
      if (!ytPaste && (!arch.fetchable || trimmed.length < 2)) {
        box.innerHTML = "";
        return;
      }
      box.innerHTML = `<p class="font-meta-mono text-[10px] text-surface-variant">${ytPaste ? "FETCHING YOUTUBE METADATA..." : "SEARCHING..."}</p>`;
      const meta = await window.ArchiveAPI.fetchMetadata(ytPaste ? "youtube" : state.category, trimmed, arch.fetchByUrl || ytPaste ? trimmed : "");
      if (!box) return;
      if (!meta.found) {
        const p = document.createElement("p");
        p.className = "font-meta-mono text-[10px] text-surface-variant";
        p.textContent = meta.warning || "NO MATCH. TRY CUSTOM ENTRY.";
        box.innerHTML = "";
        box.appendChild(p);
        return;
      }
      const candidates = meta.candidates && meta.candidates.length ? meta.candidates : [meta];
      // Auto-populate immediately for pasted YouTube links
      if (ytPaste || (meta.source === "youtube" && candidates.length === 1)) {
        const ytCat = categoryFor("youtube");
        if (ytCat) {
          state.category = ytCat.slug;
          state.archetypeKey = ytCat.archetype;
          const badge = document.getElementById("add-category-badge");
          if (badge) badge.innerHTML = categoryBadgeHTML(ytCat);
        }
        const picked = candidates[0];
        applyNormalizedCandidate(picked._normalized || picked, picked.title, meta.source, box);
        return;
      }

      box.innerHTML = candidateListHTML(meta, cat);
      box.querySelectorAll(".js-candidate").forEach((row) => row.addEventListener("click", () => {
        const picked = candidates[Number(row.dataset.index)];
        const norm = picked._normalized || {
          title: picked.title,
          year: picked.year,
          overview: picked.description,
          poster_url: picked.poster_url,
        };
        applyNormalizedCandidate(norm, picked.title, meta.source, box);
      }));
    }

    if (titleEl) {
      let t;
      titleEl.addEventListener("input", (e) => {
        state.title = e.target.value;
        if (state.editingId || state.isCustomMode) return;
        clearTimeout(t);
        const val = e.target.value;
        const delay = isYouTubeLike(val) ? 80 : 350;
        t = setTimeout(() => runMetadataLookup(val), delay);
      });
      titleEl.addEventListener("paste", () => {
        if (state.editingId || state.isCustomMode) return;
        clearTimeout(t);
        t = setTimeout(() => {
          const val = titleEl.value;
          state.title = val;
          if (isYouTubeLike(val)) runMetadataLookup(val);
        }, 20);
      });
    }

    document.getElementById("add-note")?.addEventListener("input", (e) => (state.notes = e.target.value));
    document.getElementById("edit-status-select")?.addEventListener("change", (e) => (state.status = e.target.value));
    document.getElementById("edit-year")?.addEventListener("input", (e) => (state.year = e.target.value));
    document.getElementById("edit-release-date")?.addEventListener("input", (e) => (state.release_date = e.target.value));
    document.getElementById("edit-score")?.addEventListener("input", (e) => (state.score = e.target.value));
    document.getElementById("edit-progress")?.addEventListener("input", (e) => (state.progress = e.target.value));
    document.getElementById("edit-total-units")?.addEventListener("input", (e) => (state.total_units = e.target.value));
    document.getElementById("edit-repeats")?.addEventListener("input", (e) => (state.repeats = e.target.value));
    document.getElementById("edit-started-at")?.addEventListener("change", (e) => (state.started_at = e.target.value));
    document.getElementById("edit-completed-at")?.addEventListener("change", (e) => (state.completed_at = e.target.value));
    document.getElementById("edit-overview")?.addEventListener("input", (e) => (state.overview = e.target.value));
    document.getElementById("edit-notes")?.addEventListener("input", (e) => (state.notes = e.target.value));
    document.getElementById("edit-source-url")?.addEventListener("input", (e) => (state.source_url = e.target.value));
    document.getElementById("edit-poster-url")?.addEventListener("input", (e) => (state.poster_url = e.target.value.trim()));
    document.getElementById("edit-ext-imdb")?.addEventListener("input", (e) => {
      state.external_ids = { ...(state.external_ids || {}) };
      const v = e.target.value.trim();
      if (v) state.external_ids.imdb = v; else delete state.external_ids.imdb;
    });
    document.getElementById("edit-ext-tmdb")?.addEventListener("input", (e) => {
      state.external_ids = { ...(state.external_ids || {}) };
      const v = e.target.value.trim();
      if (v) state.external_ids.tmdb = v; else delete state.external_ids.tmdb;
    });
    document.getElementById("edit-ext-simkl")?.addEventListener("input", (e) => {
      state.external_ids = { ...(state.external_ids || {}) };
      const v = e.target.value.trim();
      if (v) state.external_ids.simkl = v; else delete state.external_ids.simkl;
    });
    document.getElementById("edit-genres")?.addEventListener("input", (e) => {
      state.genres = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
    });
    document.getElementById("edit-creators")?.addEventListener("input", (e) => {
      state.creators = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
    });

    document.getElementById("modal-poster-file")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      state.pendingPosterFile = file;
      const lbl = document.getElementById("modal-poster-label");
      if (lbl) lbl.textContent = file.name;
    });

    document.querySelectorAll(".js-status").forEach((btn) => btn.addEventListener("click", () => {
      state.status = btn.dataset.status;
      dynamicFieldsHTML();
    }));

    document.getElementById("status-remove-btn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      if (!state.editingId) return;
      if (!btn.dataset.armed) {
        btn.dataset.armed = "1";
        btn.textContent = "Confirm Remove?";
        return;
      }
      await window.ArchiveAPI.deleteItem(state.editingId);
      closeAddModal();
      if (window.location.pathname.startsWith("/library/") && window.location.pathname.split("/").filter(Boolean).length >= 3) {
        window.location.href = `/library/${state.category}`;
      } else if (window.onArchiveItemAdded) {
        window.onArchiveItemAdded();
      }
    });

    document.querySelectorAll(".js-list-toggle").forEach((btn) => btn.addEventListener("click", () => {
      const lid = btn.dataset.listId;
      const set = new Set(state.list_ids || []);
      if (set.has(lid)) set.delete(lid);
      else set.add(lid);
      state.list_ids = [...set];
      btn.classList.toggle("active");
    }));
  }

  function categoryBadgeHTML(cat) {
    const color = groupColor(cat.group);
    return `<div class="inline-flex items-center gap-2 px-3 py-2 rounded-full" style="background:${color}22;border:2px solid ${color};">
      <span class="material-symbols-outlined text-lg" style="color:${color}">${cat.icon}</span>
      <span class="font-meta-mono text-[11px] uppercase tracking-wide" style="color:${color}">${esc(cat.label)}</span>
    </div>`;
  }

  async function openAddModal(presetCategorySlug) {
    cachedLists = await window.ArchiveAPI.fetchLists();
    const modal = document.getElementById("add-modal");
    const presetCat = categoryFor(presetCategorySlug);
    const cat = presetCat || window.ARCHIVE_CATEGORIES[0];
    document.getElementById("add-modal-title").textContent = presetCat ? `Add ${cat.label}` : "Add to Archive";
    document.getElementById("add-submit").textContent = "Keep it";
    document.getElementById("add-delete-btn").classList.add("hidden");
    document.getElementById("add-category-badge").innerHTML = categoryBadgeHTML(cat);
    state = {
      category: cat.slug,
      archetypeKey: cat.archetype,
      media_type: cat.mediaType || cat.slug,
      allowCategorySelect: !presetCat,
      aspect_hint: "",
      source_url: "",
      status: "future",
      title: "",
      date: "",
      notes: "",
      list_ids: [],
      is_manual: false,
      isCustomMode: false,
      pendingPosterFile: null,
      editingId: null,
    };
    dynamicFieldsHTML();
    modal.classList.remove("hidden"); modal.classList.add("flex");
  }

  // ---------------- non-floating bottom-anchored Edit Sheet ----------------
  function mediaNumericLabel(mediaKey) {
    const key = String(mediaKey || "").toLowerCase();
    if (key === "movie" || key === "movies" || key === "documentary") return "Runtime (min)";
    if (key === "book" || key === "books" || key === "manga" || key === "comics" || key === "comic") return "Pages";
    if (key === "game" || key === "games" || key === "boardgame" || key === "boardgames") return "Playtime (hrs)";
    if (key === "tv" || key === "tv-shows" || key === "anime") return "Total Episodes";
    return "Total Units";
  }

  function mediaCreatorLabel(mediaKey) {
    const key = String(mediaKey || "").toLowerCase();
    if (key === "movie" || key === "movies" || key === "documentary") return "Director";
    if (key === "book" || key === "books" || key === "manga" || key === "comics" || key === "comic" || key === "articles" || key === "article") return "Author";
    if (key === "anime") return "Studio";
    if (key === "game" || key === "games" || key === "boardgame" || key === "boardgames") return "Developer";
    if (key === "youtube" || key === "video" || key === "youtube_short") return "Channel";
    if (key === "music" || key === "album") return "Artist";
    if (key === "podcast" || key === "podcasts") return "Host";
    return "Creator";
  }

  function editSheetListChipsHTML() {
    if (!cachedEditLists.length) return "";
    const selected = new Set(editState.list_ids || []);
    return `
      <div class="mb-2.5">
        <label class="edit-field-label">Lists</label>
        <div class="flex flex-wrap gap-1.5">
          ${cachedEditLists.map((l) => `
            <button type="button" class="list-chip js-edit-list-toggle ${selected.has(l.id) ? "active" : ""}" data-list-id="${esc(l.id)}">${esc(l.name)}</button>
          `).join("")}
        </div>
      </div>`;
  }

  function externalLinksSectionHTML() {
    const ext = editState.external_ids || {};
    const links = buildExternalLinks(
      ext,
      editState.media_type,
      editState.title,
      editState.source_url,
      editState.external_id,
      editState.source
    );
    const pillsHTML = links.length
      ? `<div class="ext-links-row" id="edit-ext-links-row">${links.map((lk) => `
          <a href="${esc(lk.url)}" target="_blank" rel="noopener noreferrer" class="ext-link-pill">
            <span>${esc(lk.label)}</span>
            ${externalLinkIconSVG()}
          </a>`).join("")}</div>`
      : `<div class="ext-links-row" id="edit-ext-links-row"><span class="font-meta-mono text-[10px] text-surface-variant">NO EXTERNAL IDS YET</span></div>`;

    return `
      <div class="mb-2.5 pt-2" style="border-top:1px solid var(--border-color);">
        <label class="edit-field-label">External Links &amp; IDs</label>
        ${pillsHTML}
        <details class="edit-details-toggle mb-0">
          <summary>Edit IDs</summary>
          <div class="edit-details-inner">
            <div class="grid grid-cols-3 gap-2 mb-2">
              <div>
                <label class="edit-field-label" for="sheet-ext-imdb">IMDb</label>
                <input id="sheet-ext-imdb" class="edit-field-input text-xs" placeholder="tt..." value="${esc(ext.imdb || "")}"/>
              </div>
              <div>
                <label class="edit-field-label" for="sheet-ext-tmdb">TMDB</label>
                <input id="sheet-ext-tmdb" class="edit-field-input text-xs" placeholder="ID" value="${esc(ext.tmdb || "")}"/>
              </div>
              <div>
                <label class="edit-field-label" for="sheet-ext-tvdb">TVDB</label>
                <input id="sheet-ext-tvdb" class="edit-field-input text-xs" placeholder="ID" value="${esc(ext.tvdb || "")}"/>
              </div>
            </div>
            <div class="grid grid-cols-3 gap-2 mb-2">
              <div>
                <label class="edit-field-label" for="sheet-ext-simkl">Simkl</label>
                <input id="sheet-ext-simkl" class="edit-field-input text-xs" placeholder="ID" value="${esc(ext.simkl || "")}"/>
              </div>
              <div>
                <label class="edit-field-label" for="sheet-ext-mal">MAL</label>
                <input id="sheet-ext-mal" class="edit-field-input text-xs" placeholder="ID" value="${esc(ext.mal || "")}"/>
              </div>
              <div>
                <label class="edit-field-label" for="sheet-ext-anilist">AniList</label>
                <input id="sheet-ext-anilist" class="edit-field-input text-xs" placeholder="ID" value="${esc(ext.anilist || "")}"/>
              </div>
            </div>
            <div class="grid grid-cols-3 gap-2">
              <div>
                <label class="edit-field-label" for="sheet-ext-youtube">YouTube</label>
                <input id="sheet-ext-youtube" class="edit-field-input text-xs" placeholder="ID or URL" value="${esc(ext.youtube || "")}"/>
              </div>
              <div>
                <label class="edit-field-label" for="sheet-ext-isbn">ISBN</label>
                <input id="sheet-ext-isbn" class="edit-field-input text-xs" placeholder="ISBN" value="${esc(ext.isbn || "")}"/>
              </div>
              <div>
                <label class="edit-field-label" for="sheet-ext-igdb">IGDB</label>
                <input id="sheet-ext-igdb" class="edit-field-input text-xs" placeholder="Slug/ID" value="${esc(ext.igdb || "")}"/>
              </div>
            </div>
          </div>
        </details>
      </div>`;
  }

  function refreshEditExtLinksPreview() {
    const row = document.getElementById("edit-ext-links-row");
    if (!row) return;
    const links = buildExternalLinks(
      editState.external_ids || {},
      editState.media_type,
      editState.title,
      editState.source_url,
      editState.external_id,
      editState.source
    );
    row.innerHTML = links.length
      ? links.map((lk) => `
          <a href="${esc(lk.url)}" target="_blank" rel="noopener noreferrer" class="ext-link-pill">
            <span>${esc(lk.label)}</span>
            ${externalLinkIconSVG()}
          </a>`).join("")
      : `<span class="font-meta-mono text-[10px] text-surface-variant">NO EXTERNAL IDS YET</span>`;
  }

  function renderEditSheetBody() {
    const body = document.getElementById("edit-sheet-body");
    if (!body) return;
    const mediaKey = editState.media_type || editState.category;
    const mCfg = mediaStatusConfig(mediaKey);
    const statuses = window.getAllowedStatuses(mediaKey);
    const currentNorm = normalizeStatus(editState.status);
    const hasLegacyStatus = currentNorm && !statuses.some((s) => s.value === currentNorm);
    const isYouTubeVideo = ["youtube", "video", "youtube_short"].includes(String(mediaKey).toLowerCase()) || editState.category === "youtube" || editState.source === "youtube";
    const isSingleWatch = ["movie", "movies", "documentary", "youtube", "video", "youtube_short"].includes(String(mediaKey).toLowerCase());
    const unitLbl = isYouTubeVideo ? "Duration (min)" : mediaNumericLabel(mediaKey);
    const creatorLbl = mediaCreatorLabel(mediaKey);
    const posterFieldLbl = isYouTubeVideo ? "Thumbnail URL" : "Custom Poster URL";
    const overviewFieldLbl = isYouTubeVideo ? "Description" : "Synopsis";

    body.innerHTML = `
      <div class="grid grid-cols-[1fr_92px] gap-2.5 mb-2.5">
        <div>
          <label class="edit-field-label" for="sheet-title">Title</label>
          <input id="sheet-title" class="edit-field-input" placeholder="Title" value="${esc(editState.title || "")}"/>
        </div>
        <div>
          <label class="edit-field-label" for="sheet-year">Year</label>
          <input id="sheet-year" class="edit-field-input" placeholder="2026" value="${esc(editState.year || "")}"/>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2.5 mb-2.5">
        <div>
          <label class="edit-field-label" for="sheet-status">Status</label>
          <select id="sheet-status" class="edit-field-input">
            ${statuses.map((s) => `<option value="${s.value}" ${currentNorm === s.value ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
            ${hasLegacyStatus ? `<option value="${currentNorm}" selected>${esc(window.getStatusLabel(mediaKey, currentNorm))}</option>` : ""}
          </select>
        </div>
        <div>
          <label class="edit-field-label" for="sheet-completed-at">${esc(mCfg.completedLabel || "Watched")} Date</label>
          <input id="sheet-completed-at" type="date" class="edit-field-input" value="${esc(editState.completed_at || "")}"/>
        </div>
      </div>

      ${!isYouTubeVideo ? `
      <div class="grid grid-cols-2 gap-2.5 mb-2.5">
        <div>
          <label class="edit-field-label" for="sheet-score">Rating (0-10)</label>
          <input id="sheet-score" type="number" min="0" max="10" step="0.5" class="edit-field-input" placeholder="-" value="${editState.score ?? ""}"/>
        </div>
        <div>
          <label class="edit-field-label" for="sheet-repeats">Repeats</label>
          <input id="sheet-repeats" type="number" min="0" class="edit-field-input" value="${editState.repeats ?? 0}"/>
        </div>
      </div>` : ""}

      <div class="grid grid-cols-2 gap-2.5 mb-2.5">
        <div>
          <label class="edit-field-label" for="sheet-total-units">${esc(unitLbl)}</label>
          <input id="sheet-total-units" type="number" min="0" class="edit-field-input" placeholder="-" value="${editState.total_units ?? ""}"/>
        </div>
        ${!isSingleWatch ? `
        <div>
          <label class="edit-field-label" for="sheet-progress">Progress</label>
          <input id="sheet-progress" type="number" min="0" class="edit-field-input" value="${editState.progress ?? 0}"/>
        </div>` : `
        <div>
          <label class="edit-field-label" for="sheet-creators">${esc(creatorLbl)}</label>
          <input id="sheet-creators" class="edit-field-input" placeholder="${isYouTubeVideo ? "Channel name" : "Comma separated"}" value="${esc((editState.creators || []).join(", "))}"/>
        </div>`}
      </div>

      ${isYouTubeVideo ? `
      <div class="mb-2.5">
        <label class="edit-field-label" for="sheet-source-url">Video URL</label>
        <input id="sheet-source-url" class="edit-field-input text-xs" placeholder="https://www.youtube.com/watch?v=..." value="${esc(editState.source_url || "")}"/>
      </div>` : (!isSingleWatch ? `
      <div class="grid grid-cols-2 gap-2.5 mb-2.5">
        <div>
          <label class="edit-field-label" for="sheet-creators">${esc(creatorLbl)}</label>
          <input id="sheet-creators" class="edit-field-input" placeholder="Comma separated" value="${esc((editState.creators || []).join(", "))}"/>
        </div>
        <div>
          <label class="edit-field-label" for="sheet-genres">Genres</label>
          <input id="sheet-genres" class="edit-field-input" placeholder="Drama, Sci-Fi" value="${esc((editState.genres || []).join(", "))}"/>
        </div>
      </div>` : `
      <div class="mb-2.5">
        <label class="edit-field-label" for="sheet-genres">Genres</label>
        <input id="sheet-genres" class="edit-field-input" placeholder="Drama, Sci-Fi" value="${esc((editState.genres || []).join(", "))}"/>
      </div>`)}

      <div class="grid grid-cols-[1fr_auto] gap-2 items-end mb-2.5">
        <div>
          <label class="edit-field-label" for="sheet-poster-url">${posterFieldLbl}</label>
          <input id="sheet-poster-url" class="edit-field-input text-xs" placeholder="https://..." value="${esc(editState.poster_url || "")}"/>
        </div>
        <label for="sheet-poster-file" class="upload-btn py-2 px-3 text-[10px] whitespace-nowrap">
          <span class="material-symbols-outlined text-sm">upload</span>
          <span id="sheet-poster-label">${editState.pendingPosterFile ? "Ready" : "Upload"}</span>
        </label>
        <input id="sheet-poster-file" type="file" accept="image/jpeg,image/png,image/webp" class="hidden"/>
      </div>

      <div class="mb-2.5">
        <label class="edit-field-label" for="sheet-overview">${overviewFieldLbl}</label>
        <textarea id="sheet-overview" rows="2" class="edit-field-input" placeholder="${isYouTubeVideo ? "Video description" : "Short summary"}">${esc(editState.overview || "")}</textarea>
      </div>

      <div class="mb-2.5">
        <label class="edit-field-label" for="sheet-notes">Notes</label>
        <textarea id="sheet-notes" rows="2" class="edit-field-input" placeholder="Personal notes">${esc(editState.notes || "")}</textarea>
      </div>

      ${editSheetListChipsHTML()}
      ${externalLinksSectionHTML()}
    `;

    const bindInput = (id, fn) => document.getElementById(id)?.addEventListener("input", fn);
    bindInput("sheet-title", (e) => { editState.title = e.target.value; refreshEditExtLinksPreview(); });
    bindInput("sheet-year", (e) => { editState.year = e.target.value; });
    document.getElementById("sheet-status")?.addEventListener("change", (e) => { editState.status = e.target.value; });
    document.getElementById("sheet-completed-at")?.addEventListener("change", (e) => { editState.completed_at = e.target.value; });
    bindInput("sheet-score", (e) => { editState.score = e.target.value; });
    bindInput("sheet-repeats", (e) => { editState.repeats = e.target.value; });
    bindInput("sheet-total-units", (e) => { editState.total_units = e.target.value; });
    bindInput("sheet-progress", (e) => { editState.progress = e.target.value; });
    bindInput("sheet-creators", (e) => { editState.creators = e.target.value.split(",").map((s) => s.trim()).filter(Boolean); });
    bindInput("sheet-genres", (e) => { editState.genres = e.target.value.split(",").map((s) => s.trim()).filter(Boolean); });
    bindInput("sheet-source-url", (e) => { editState.source_url = e.target.value.trim(); refreshEditExtLinksPreview(); });
    bindInput("sheet-poster-url", (e) => { editState.poster_url = e.target.value.trim(); });
    bindInput("sheet-overview", (e) => { editState.overview = e.target.value; });
    bindInput("sheet-notes", (e) => { editState.notes = e.target.value; });

    document.getElementById("sheet-poster-file")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      editState.pendingPosterFile = file;
      const lbl = document.getElementById("sheet-poster-label");
      if (lbl) lbl.textContent = "Ready";
    });

    body.querySelectorAll(".js-edit-list-toggle").forEach((btn) => btn.addEventListener("click", () => {
      const lid = btn.dataset.listId;
      const set = new Set(editState.list_ids || []);
      if (set.has(lid)) set.delete(lid); else set.add(lid);
      editState.list_ids = [...set];
      btn.classList.toggle("active");
    }));

    const extKeys = ["imdb", "tmdb", "tvdb", "simkl", "mal", "anilist", "youtube", "isbn", "igdb"];
    for (const k of extKeys) {
      bindInput(`sheet-ext-${k}`, (e) => {
        editState.external_ids = { ...(editState.external_ids || {}) };
        const v = e.target.value.trim();
        if (v) editState.external_ids[k] = v;
        else delete editState.external_ids[k];
        refreshEditExtLinksPreview();
      });
    }

    autoResizeTextareas(body);
  }

  async function openEditSheet(itemData, categorySlug) {
    closeThoughtSheet();
    cachedEditLists = await window.ArchiveAPI.fetchLists();
    const cat = categoryFor(categorySlug || itemData.category) || window.ARCHIVE_CATEGORIES[0];
    const sheet = document.getElementById("edit-sheet");
    const backdrop = document.getElementById("edit-sheet-backdrop");
    if (!sheet || !backdrop) return;

    const delBtn = document.getElementById("edit-sheet-delete");
    if (delBtn) {
      delBtn.dataset.armed = "";
      delBtn.textContent = "Delete";
    }
    const msg = document.getElementById("edit-sheet-msg");
    if (msg) msg.classList.add("hidden");

    const titleEl = document.getElementById("edit-sheet-title");
    if (titleEl) titleEl.textContent = `Edit ${cat.label.replace(/s$/, "")}`;

    editState = {
      id: itemData.id,
      category: cat.slug,
      media_type: itemData.media_type || cat.mediaType || cat.slug,
      aspect_hint: itemData.aspect_hint || "",
      source_url: itemData.source_url || "",
      source: itemData.source || "manual",
      external_id: itemData.external_id || "",
      is_manual: Boolean(itemData.is_manual),
      status: normalizeStatus(itemData.status),
      title: itemData.title || "",
      original_title: itemData.original_title || null,
      year: itemData.year || "",
      release_date: itemData.release_date || null,
      overview: itemData.overview ?? itemData.metadata?.description ?? "",
      genres: [...(itemData.genres || [])],
      creators: [...(itemData.creators || [])],
      poster_url: itemData.poster_url || "",
      poster_drive_id: itemData.poster_drive_id || null,
      poster_custom: Boolean(itemData.poster_custom),
      score: itemData.score ?? "",
      progress: itemData.progress ?? 0,
      total_units: itemData.total_units ?? "",
      unit_label: itemData.unit_label || null,
      repeats: itemData.repeats ?? 0,
      started_at: itemData.started_at || "",
      completed_at: itemData.completed_at || "",
      notes: itemData.notes || "",
      external_ids: { ...(itemData.external_ids || {}) },
      list_ids: [...(itemData.list_ids || [])],
      pendingPosterFile: null,
    };

    renderEditSheetBody();
    backdrop.classList.add("open");
    backdrop.setAttribute("aria-hidden", "false");
    sheet.classList.add("open");
    sheet.setAttribute("aria-hidden", "false");
    requestAnimationFrame(() => autoResizeTextareas(sheet));
  }

  function closeEditSheet() {
    const sheet = document.getElementById("edit-sheet");
    const backdrop = document.getElementById("edit-sheet-backdrop");
    if (sheet) {
      sheet.classList.remove("open");
      sheet.setAttribute("aria-hidden", "true");
    }
    if (backdrop) {
      backdrop.classList.remove("open");
      backdrop.setAttribute("aria-hidden", "true");
    }
  }

  async function openEditModal(itemData, categorySlug) {
    return openEditSheet(itemData, categorySlug);
  }

  function wireEditSheet() {
    document.getElementById("edit-sheet-backdrop")?.addEventListener("click", closeEditSheet);
    document.getElementById("edit-sheet-close")?.addEventListener("click", closeEditSheet);
    document.getElementById("edit-sheet-cancel")?.addEventListener("click", closeEditSheet);

    document.getElementById("edit-sheet-delete")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      if (!editState.id) return;
      if (!btn.dataset.armed) {
        btn.dataset.armed = "1";
        btn.textContent = "Confirm?";
        return;
      }
      await window.ArchiveAPI.deleteItem(editState.id);
      closeEditSheet();
      if (window.location.pathname.startsWith("/library/")) {
        window.location.href = `/library/${editState.category}`;
      } else if (window.onArchiveItemAdded) {
        window.onArchiveItemAdded();
      }
    });

    document.getElementById("edit-sheet-save")?.addEventListener("click", async () => {
      if (!editState.id || !editState.title || !editState.title.trim()) return;
      const msg = document.getElementById("edit-sheet-msg");
      if (msg) {
        msg.classList.remove("hidden");
        msg.textContent = "SAVING...";
      }

      const patch = {
        category: editState.category,
        media_type: editState.media_type,
        aspect_hint: editState.aspect_hint || undefined,
        source_url: editState.source_url || "",
        source: editState.source || "manual",
        external_id: editState.external_id || "",
        is_manual: Boolean(editState.is_manual),
        title: editState.title.trim(),
        original_title: editState.original_title || null,
        status: normalizeStatus(editState.status),
        year: editState.year || "",
        release_date: editState.release_date || null,
        overview: editState.overview || "",
        genres: editState.genres || [],
        creators: editState.creators || [],
        poster_url: editState.poster_url || "",
        score: editState.score === "" || editState.score === undefined ? null : Number(editState.score),
        progress: editState.progress === "" || editState.progress === undefined ? 0 : Number(editState.progress),
        total_units: editState.total_units === "" || editState.total_units === undefined ? null : Number(editState.total_units),
        unit_label: editState.unit_label || null,
        repeats: editState.repeats === "" || editState.repeats === undefined ? 0 : Number(editState.repeats),
        started_at: editState.started_at || null,
        completed_at: editState.completed_at || null,
        notes: editState.notes || "",
        list_ids: editState.list_ids || [],
        external_ids: editState.external_ids || {},
      };

      const result = await window.ArchiveAPI.updateItem(editState.id, patch);
      if (result.ok && editState.pendingPosterFile) {
        if (msg) msg.textContent = "UPLOADING POSTER...";
        await window.ArchiveAPI.uploadCustomPoster(editState.id, editState.pendingPosterFile);
      }

      if (result.ok) {
        if (msg) msg.textContent = "SAVED";
        setTimeout(() => {
          closeEditSheet();
          if (msg) msg.classList.add("hidden");
          if (window.onArchiveItemAdded) window.onArchiveItemAdded();
        }, 180);
      } else if (msg) {
        msg.textContent = "ERROR";
      }
    });
  }

  // ---------------- reusable bottom hide-up Thoughtbox popup ----------------
  let pendingThoughtFiles = [];
  let pendingThoughtPreviewUrls = [];
  let thoughtSheetAllowsAttach = false;

  function clearPendingThoughtFiles() {
    for (const url of pendingThoughtPreviewUrls) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    pendingThoughtPreviewUrls = [];
    pendingThoughtFiles = [];
    const listEl = document.getElementById("thought-sheet-files");
    if (listEl) {
      listEl.innerHTML = "";
      listEl.classList.add("hidden");
    }
  }

  function renderPendingThoughtFiles() {
    const listEl = document.getElementById("thought-sheet-files");
    if (!listEl) return;
    for (const url of pendingThoughtPreviewUrls) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    pendingThoughtPreviewUrls = [];
    if (!pendingThoughtFiles.length) {
      listEl.innerHTML = "";
      listEl.classList.add("hidden");
      return;
    }
    listEl.classList.remove("hidden");
    listEl.innerHTML = pendingThoughtFiles.map((file, idx) => {
      const isImg = Boolean(file.type && file.type.startsWith("image/"));
      const sizeStr = window.ArchiveVault?.formatFileSize ? window.ArchiveVault.formatFileSize(file.size) : `${file.size} B`;
      const badge = window.ArchiveVault?.fileTypeBadge ? window.ArchiveVault.fileTypeBadge(file.type, file.name) : "FILE";
      if (isImg) {
        const previewUrl = URL.createObjectURL(file);
        pendingThoughtPreviewUrls.push(previewUrl);
        return `
          <div class="thought-pending-chip">
            <img src="${previewUrl}" class="thought-pending-thumb" alt=""/>
            <div class="min-w-0 flex-1">
              <div class="thought-pending-name">${esc(file.name)}</div>
              <div class="thought-pending-meta">${esc(sizeStr)}</div>
            </div>
            <button type="button" class="thought-pending-remove js-remove-pending" data-idx="${idx}" aria-label="Remove file">×</button>
          </div>`;
      }
      return `
        <div class="thought-pending-chip">
          <span class="thought-file-badge">${esc(badge)}</span>
          <div class="min-w-0 flex-1">
            <div class="thought-pending-name">${esc(file.name)}</div>
            <div class="thought-pending-meta">${esc(sizeStr)}</div>
          </div>
          <button type="button" class="thought-pending-remove js-remove-pending" data-idx="${idx}" aria-label="Remove file">×</button>
        </div>`;
    }).join("");

    listEl.querySelectorAll(".js-remove-pending").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.idx);
        if (Number.isFinite(idx)) {
          pendingThoughtFiles.splice(idx, 1);
          renderPendingThoughtFiles();
        }
      });
    });
  }

  function addPendingThoughtFiles(fileList) {
    if (!thoughtSheetAllowsAttach || !fileList || !fileList.length) return;
    for (const f of fileList) {
      if (f) pendingThoughtFiles.push(f);
    }
    renderPendingThoughtFiles();
  }

  function openThoughtSheet({ title = "Thought", subtitle = "", value = "", placeholder = "Write your thoughts...", extraHTML = "", showClear = true, showAttach = false, onSave, onClear } = {}) {
    closeEditSheet();
    const sheet = document.getElementById("thought-sheet");
    const backdrop = document.getElementById("thought-sheet-backdrop");
    if (!sheet || !backdrop) return;

    clearPendingThoughtFiles();
    thoughtSheetAllowsAttach = Boolean(showAttach);

    document.getElementById("thought-sheet-title").textContent = title;
    const subEl = document.getElementById("thought-sheet-subtitle");
    if (subEl) {
      subEl.textContent = subtitle || "";
      subEl.classList.toggle("hidden", !subtitle);
    }
    const extraEl = document.getElementById("thought-sheet-extra");
    if (extraEl) {
      if (extraHTML) {
        extraEl.innerHTML = extraHTML;
        extraEl.classList.remove("hidden");
      } else {
        extraEl.innerHTML = "";
        extraEl.classList.add("hidden");
      }
    }
    const clearBtn = document.getElementById("thought-sheet-clear");
    if (clearBtn) clearBtn.classList.toggle("hidden", !showClear);
    const attachBtn = document.getElementById("thought-sheet-attach");
    if (attachBtn) attachBtn.classList.toggle("hidden", !thoughtSheetAllowsAttach);

    const input = document.getElementById("thought-sheet-input");
    input.value = value || "";
    input.placeholder = placeholder || "Write your thoughts...";
    activeThoughtHandlers = { onSave, onClear };

    backdrop.classList.add("open");
    backdrop.setAttribute("aria-hidden", "false");
    sheet.classList.add("open");
    sheet.setAttribute("aria-hidden", "false");
    requestAnimationFrame(() => {
      autoResizeTextarea(input);
      input.focus();
    });
  }

  function closeThoughtSheet() {
    const sheet = document.getElementById("thought-sheet");
    const backdrop = document.getElementById("thought-sheet-backdrop");
    if (sheet) {
      sheet.classList.remove("open");
      sheet.setAttribute("aria-hidden", "true");
    }
    if (backdrop) {
      backdrop.classList.remove("open");
      backdrop.setAttribute("aria-hidden", "true");
    }
    clearPendingThoughtFiles();
    thoughtSheetAllowsAttach = false;
    activeThoughtHandlers = null;
  }

  function openLightbox({ url = "", name = "image" } = {}) {
    const box = document.getElementById("archive-lightbox");
    const img = document.getElementById("archive-lightbox-img");
    const nameEl = document.getElementById("archive-lightbox-name");
    const dlEl = document.getElementById("archive-lightbox-download");
    if (!box || !img || !url) return;
    img.src = url;
    img.alt = name || "";
    if (nameEl) nameEl.textContent = name || "";
    if (dlEl) {
      dlEl.href = url;
      dlEl.download = name || "image";
    }
    box.classList.remove("hidden");
    box.setAttribute("aria-hidden", "false");
  }

  function closeLightbox() {
    const box = document.getElementById("archive-lightbox");
    const img = document.getElementById("archive-lightbox-img");
    if (!box) return;
    box.classList.add("hidden");
    box.setAttribute("aria-hidden", "true");
    if (img) img.removeAttribute("src");
  }

  function wireThoughtSheet() {
    document.getElementById("thought-sheet-backdrop")?.addEventListener("click", closeThoughtSheet);
    document.getElementById("thought-sheet-close")?.addEventListener("click", closeThoughtSheet);
    document.getElementById("thought-sheet-cancel")?.addEventListener("click", closeThoughtSheet);

    const fileInput = document.getElementById("thought-sheet-file-input");
    document.getElementById("thought-sheet-attach")?.addEventListener("click", () => {
      fileInput?.click();
    });
    fileInput?.addEventListener("change", (e) => {
      const files = [...(e.target.files || [])];
      addPendingThoughtFiles(files);
      e.target.value = "";
    });

    const sheet = document.getElementById("thought-sheet");
    sheet?.addEventListener("paste", (e) => {
      if (!thoughtSheetAllowsAttach) return;
      const imgs = window.ArchiveVault?.extractPastedImages ? window.ArchiveVault.extractPastedImages(e) : [];
      if (imgs.length) {
        e.preventDefault();
        addPendingThoughtFiles(imgs);
      }
    });

    document.getElementById("thought-sheet-clear")?.addEventListener("click", async () => {
      const handler = activeThoughtHandlers?.onClear;
      if (handler) await handler();
      closeThoughtSheet();
    });

    document.getElementById("thought-sheet-save")?.addEventListener("click", async () => {
      const input = document.getElementById("thought-sheet-input");
      const val = input ? input.value.trim() : "";
      const filesToSave = pendingThoughtFiles.slice();
      const handler = activeThoughtHandlers?.onSave;
      if (handler) await handler(val, filesToSave);
      closeThoughtSheet();
    });

    // Lightbox events
    document.getElementById("archive-lightbox-close")?.addEventListener("click", closeLightbox);
    document.getElementById("archive-lightbox")?.addEventListener("click", (e) => {
      if (e.target.id === "archive-lightbox" || e.target.classList.contains("archive-lightbox-stage")) {
        closeLightbox();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const box = document.getElementById("archive-lightbox");
        if (box && !box.classList.contains("hidden")) closeLightbox();
      }
    });
  }

  function closeAddModal() {
    const modal = document.getElementById("add-modal");
    modal.classList.add("hidden"); modal.classList.remove("flex");
  }

  function wireModal() {
    const modal = document.getElementById("add-modal");
    document.getElementById("add-modal-close").addEventListener("click", closeAddModal);
    document.getElementById("add-cancel-btn")?.addEventListener("click", closeAddModal);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeAddModal(); });

    document.getElementById("toggle-custom-entry").addEventListener("click", () => {
      state.isCustomMode = !state.isCustomMode;
      state.is_manual = state.isCustomMode;
      if (state.isCustomMode) {
        state.source = "manual";
        state.external_id = "";
      }
      dynamicFieldsHTML();
    });

    document.getElementById("add-delete-btn").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      if (!state.editingId) return;
      if (!btn.dataset.armed) {
        btn.dataset.armed = "1";
        btn.textContent = "Confirm?";
        return;
      }
      await window.ArchiveAPI.deleteItem(state.editingId);
      closeAddModal();
      if (window.location.pathname.startsWith("/library/")) {
        window.location.href = `/library/${state.category}`;
      } else if (window.onArchiveItemAdded) {
        window.onArchiveItemAdded();
      }
    });

    document.getElementById("add-submit").addEventListener("click", async () => {
      const arch = window.ARCHIVE_ARCHETYPES[state.archetypeKey];
      if (!state.title || !state.title.trim()) return;
      const msg = document.getElementById("add-status-msg");
      msg.classList.remove("hidden"); msg.textContent = "SAVING...";

      const item = {
        category: state.category,
        media_type: state.media_type || categoryFor(state.category)?.mediaType || state.category,
        aspect_hint: state.aspect_hint || undefined,
        source_url: state.source_url || "",
        source: state.isCustomMode ? "manual" : (state.source || "manual"),
        external_id: state.isCustomMode ? "" : (state.external_id || ""),
        is_manual: Boolean(state.isCustomMode || state.is_manual || state.source === "manual"),
        title: state.title.trim(),
        original_title: state.original_title || null,
        status: normalizeStatus(state.status || arch.statuses[0].value),
        year: state.year || "",
        release_date: state.release_date || null,
        overview: state.overview || "",
        genres: state.genres || [],
        creators: state.creators || [],
        poster_url: state.poster_url || "",
        score: state.score === "" || state.score === undefined ? null : Number(state.score),
        progress: state.progress === "" || state.progress === undefined ? 0 : Number(state.progress),
        total_units: state.total_units === "" || state.total_units === undefined ? null : Number(state.total_units),
        unit_label: state.unit_label || arch.unitLabel || null,
        repeats: state.repeats === "" || state.repeats === undefined ? 0 : Number(state.repeats),
        started_at: state.started_at || null,
        completed_at: state.completed_at || null,
        notes: state.notes || "",
        list_ids: state.list_ids || [],
        external_ids: state.external_ids || {},
      };

      if (!state.editingId && !state.isCustomMode && state.date) {
        const df = arch.dateField(item.status);
        if (df) item[df.key] = state.date;
      }

      let result;
      let itemId = state.editingId;
      if (state.editingId) {
        result = await window.ArchiveAPI.updateItem(state.editingId, item);
      } else {
        result = await window.ArchiveAPI.addItem(item);
        itemId = result.data?.[0]?.id;
      }

      if (result.ok && state.pendingPosterFile && itemId) {
        msg.textContent = "OPTIMIZING & UPLOADING POSTER...";
        await window.ArchiveAPI.uploadCustomPoster(itemId, state.pendingPosterFile);
      }

      if (result.ok) {
        msg.textContent = state.editingId ? "SAVED." : "KEPT.";
        setTimeout(() => {
          closeAddModal(); msg.classList.add("hidden");
          if (window.onArchiveItemAdded) window.onArchiveItemAdded();
        }, 300);
      } else {
        msg.textContent = "SOMETHING WENT WRONG.";
      }
    });
  }

  // ---------------- poster-only hover-edit (item detail pages) ----------------
  function posterEditButtonHTML() {
    return `<label for="poster-quick-upload" class="poster-edit-btn" title="Change poster">
      <span class="material-symbols-outlined">edit</span>
    </label><input id="poster-quick-upload" type="file" accept="image/jpeg,image/png,image/webp" class="hidden"/>`;
  }
  function wirePosterEdit(itemId, onDone) {
    const input = document.getElementById("poster-quick-upload");
    const btn = document.querySelector('label[for="poster-quick-upload"]');
    if (!input) return;
    input.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (btn) btn.querySelector(".material-symbols-outlined").textContent = "hourglass_top";
      const result = await window.ArchiveAPI.uploadCustomPoster(itemId, file);
      if (result.ok) {
        if (onDone) onDone();
      } else if (btn) {
        btn.querySelector(".material-symbols-outlined").textContent = "error";
        btn.title = result.error || "Poster upload failed";
        setTimeout(() => { btn.querySelector(".material-symbols-outlined").textContent = "edit"; }, 2500);
      }
    });
  }

  // ---------------- Thoughts + LOG (bottom hide-up popup) ----------------
  function addLogButtonHTML() {
    return `<button id="js-open-log" type="button" class="brut-btn-sm primary inline-flex items-center gap-1" aria-label="Add thought"><span class="material-symbols-outlined text-base">add</span> LOG</button>`;
  }
  function wireAddLogButton(itemId, logConfig) {
    const btn = document.getElementById("js-open-log");
    if (!btn) return;
    const cfg = logConfig || {};
    btn.addEventListener("click", () => {
      const extraHTML = cfg.perEpisode
        ? `<input id="thought-log-episode" type="number" min="1" class="edit-field-input" placeholder="Episode # (optional)"/>`
        : cfg.perPage
        ? `<input id="thought-log-page" type="number" min="1" class="edit-field-input" placeholder="Page # (optional)"/>`
        : "";
      openThoughtSheet({
        title: "Log Thought",
        subtitle: "",
        value: "",
        placeholder: "Write a thought or drop a file...",
        extraHTML,
        showClear: false,
        showAttach: true,
        onSave: async (note, files = []) => {
          if (!note && (!files || !files.length)) return;
          const episode_no = document.getElementById("thought-log-episode")?.value || null;
          const page_no = document.getElementById("thought-log-page")?.value || null;
          await window.ArchiveAPI.addThought(itemId, { text: note, files, episode_no, page_no });
          if (window.onArchiveLogAdded) window.onArchiveLogAdded();
        },
      });
    });
  }

  function mount(page, ctx = {}) {
    headerCtx = {
      page,
      category: ctx.category || null,
      showFilter: Boolean(ctx.showFilter),
      addPreset: ctx.addPreset !== undefined ? String(ctx.addPreset || "") : (ctx.category ? ctx.category.slug : ""),
    };
    document.getElementById("archive-header").innerHTML = headerHTML(page, headerCtx);
    document.getElementById("archive-modal-root").innerHTML = modalShellHTML() + searchOverlayHTML();
    ensureTextareaAutoResizeWired();
    wireSearchOverlay();
    wireModal();
    wireEditSheet();
    wireThoughtSheet();
    wireAddButtons();
    wireFilterButton();

    if (!document.documentElement.dataset.archiveEscWired) {
      document.documentElement.dataset.archiveEscWired = "1";
      document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        const thoughtSheet = document.getElementById("thought-sheet");
        if (thoughtSheet && thoughtSheet.classList.contains("open")) {
          closeThoughtSheet();
          return;
        }
        const editSheet = document.getElementById("edit-sheet");
        if (editSheet && editSheet.classList.contains("open")) {
          closeEditSheet();
          return;
        }
        const modal = document.getElementById("add-modal");
        if (modal && !modal.classList.contains("hidden")) {
          closeAddModal();
          return;
        }
        const search = document.getElementById("search-overlay");
        if (search && !search.classList.contains("hidden")) {
          closeSearchOverlay();
        }
      });
    }
  }

  function showToast(message, durationMs = 3800) {
    const existing = document.getElementById("archive-toast");
    if (existing) existing.remove();
    const el = document.createElement("div");
    el.id = "archive-toast";
    el.className = "archive-toast";
    el.textContent = String(message || "");
    document.body.appendChild(el);
    setTimeout(() => {
      if (el.isConnected) el.remove();
    }, durationMs);
  }

  return {
    mount, setHeaderContext, setFilterButtonState, setFilterToggleHandler,
    addButtonHTML, wireAddButtons, openAddModal,
    editButtonHTML, edgeEditTabHTML, wireEditButton, openEditModal, openEditSheet, closeEditSheet,
    openThoughtSheet, closeThoughtSheet,
    openLightbox, closeLightbox,
    buildExternalLinks,
    autoResizeTextarea, autoResizeTextareas,
    posterEditButtonHTML, wirePosterEdit,
    addLogButtonHTML, wireAddLogButton,
    showToast,
    esc,
  };
})();
