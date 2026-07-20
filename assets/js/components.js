// ============================================================
// ARCHIVE — shared chrome
// Every page includes empty #archive-header and #archive-modal-root,
// then calls ArchiveUI.mount(page).
// ============================================================

window.ArchiveUI = (function () {
  const { archetypeFor, categoryFor, groupColor } = window.ArchiveConfigHelpers;

  const FOLDER_LOGO_SVG = `<svg viewBox="0 0 24 24" fill="none"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z" fill="#0e0e0e"/></svg>`;

  // ---------------- header ----------------
  function headerHTML(page) {
    return `
    <header class="archive-header bg-surface-container-low border-b-3 border-surface-variant sticky top-0 z-50">
      <div class="max-w-7xl mx-auto flex items-center justify-between gap-2">
        <a href="/" aria-label="Archive home" class="logo-btn">${FOLDER_LOGO_SVG}</a>
        <div class="flex-grow"></div>
        <div class="flex items-center gap-2">
          <button id="open-search-btn" aria-label="Search" class="icon-btn"><span class="material-symbols-outlined">search</span></button>
          <a href="/library" aria-label="Library" class="icon-btn ${page === "library" ? "active" : ""}"><span class="material-symbols-outlined">local_library</span></a>
          <a href="/profile" aria-label="Profile" class="icon-btn ${page === "profile" ? "active" : ""}"><span class="material-symbols-outlined">person</span></a>
        </div>
      </div>
    </header>`;
  }

  function searchOverlayHTML() {
    return `
    <div id="search-overlay" class="search-overlay hidden">
      <div class="max-w-2xl w-full mx-auto pt-4">
        <div class="flex items-center gap-3 mb-4">
          <input id="search-input" class="search-overlay-input" placeholder="Query archive..." type="text"/>
          <button id="close-search-btn" class="icon-btn shrink-0"><span class="material-symbols-outlined">close</span></button>
        </div>
        <div id="search-results" class="flex flex-col gap-2"></div>
      </div>
    </div>`;
  }

  function wireSearchOverlay() {
    const openBtn = document.getElementById("open-search-btn");
    const closeBtn = document.getElementById("close-search-btn");
    const overlay = document.getElementById("search-overlay");
    const input = document.getElementById("search-input");
    const results = document.getElementById("search-results");
    if (!openBtn) return;
    openBtn.addEventListener("click", () => {
      overlay.classList.remove("hidden"); overlay.classList.add("flex");
      setTimeout(() => input.focus(), 50);
    });
    closeBtn.addEventListener("click", () => { overlay.classList.add("hidden"); overlay.classList.remove("flex"); results.innerHTML = ""; input.value = ""; });
    let t;
    input.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const q = input.value.trim();
        if (q.length < 2) { results.innerHTML = ""; return; }
        const hits = await window.ArchiveAPI.search(q);
        results.innerHTML = hits.length
          ? hits.map((h) => `
            <a href="/library/${h.category}/${h.slug || ""}" class="curved-card p-3 flex items-center justify-between">
              <span class="font-body-md text-primary text-sm">${h.title}</span>
              <span class="font-meta-mono text-[10px] text-surface-variant uppercase">${h.category.replace("-"," ")}</span>
            </a>`).join("")
          : `<div class="curved-card p-4 font-meta-mono text-[11px] text-surface-variant text-center">NO MATCHES</div>`;
      }, 250);
    });
  }

  // ---------------- contextual add button ----------------
  function addButtonHTML(presetCategory) {
    return `<button class="add-fab-inline js-open-add" data-preset="${presetCategory || ""}" aria-label="Add"><span class="material-symbols-outlined">add</span></button>`;
  }
  function wireAddButtons() {
    document.querySelectorAll(".js-open-add").forEach((btn) => btn.addEventListener("click", () => openAddModal(btn.dataset.preset || null)));
  }

  // ---------------- edit button (item pages) ----------------
  function editButtonHTML() {
    return `<button class="add-fab-inline js-open-edit" aria-label="Edit"><span class="material-symbols-outlined text-lg">edit</span></button>`;
  }
  function wireEditButton(itemData, categorySlug) {
    document.querySelectorAll(".js-open-edit").forEach((btn) => btn.addEventListener("click", () => openEditModal(itemData, categorySlug)));
  }

  // ---------------- shared add/edit modal ----------------
  let state = {};

  function modalShellHTML() {
    return `
    <div id="add-modal" class="fixed inset-0 z-[100] hidden items-end md:items-center justify-center modal-backdrop">
      <div class="curved-card w-full md:max-w-md p-5 max-h-[88vh] overflow-y-auto">
        <div class="flex justify-between items-center mb-4">
          <h3 id="add-modal-title" class="font-headline-md text-primary uppercase text-lg">Add to Archive</h3>
          <button id="add-modal-close" class="icon-btn"><span class="material-symbols-outlined">close</span></button>
        </div>
        <div id="add-category-badge" class="mb-4"></div>
        <div id="add-dynamic-fields"></div>
        <button id="add-submit" class="mt-4 w-full bg-primary-container text-on-primary-container border-3 border-black rounded-2xl p-3 font-headline-md uppercase brutalist-shadow-black active:translate-y-0.5 active:translate-x-0.5 active:shadow-none">Keep it</button>
        <p id="add-status-msg" class="font-meta-mono text-[10px] text-brut-cyan mt-2 hidden"></p>
      </div>
    </div>`;
  }

  function dynamicFieldsHTML() {
    const arch = window.ARCHIVE_ARCHETYPES[state.archetypeKey];
    const dateField = arch.dateField(state.status);
    let html = "";

    if (arch.fetchable) {
      html += `
      <div class="mb-2 relative">
        <label class="field-label">${arch.fetchByUrl ? "Link" : "Title"}</label>
        <input id="add-title" class="field-input" placeholder="${arch.fetchByUrl ? "Paste the URL..." : "Start typing..."}" value="${state.title || ""}" autocomplete="off"/>
        <div id="add-suggestion" class="mt-2"></div>
      </div>`;
    } else {
      html += `
      <div class="mb-4">
        <label class="field-label">${state.archetypeKey === "text" ? "Text" : "Title"}</label>
        ${state.archetypeKey === "text"
          ? `<textarea id="add-title" rows="3" class="field-input" placeholder="Write it down...">${state.title || ""}</textarea>`
          : `<input id="add-title" class="field-input" placeholder="Name..." value="${state.title || ""}"/>`}
      </div>`;
    }

    if (arch.statuses.length > 1) {
      html += `
      <div class="mb-4">
        <label class="field-label">Status</label>
        <div class="grid grid-cols-2 gap-2">
          ${arch.statuses.map((s) => `<button type="button" class="status-pill js-status ${state.status === s.value ? "active" : ""}" data-status="${s.value}">${s.label}</button>`).join("")}
        </div>
      </div>`;
    } else {
      state.status = arch.statuses[0].value;
    }

    if (dateField) {
      html += `<div class="mb-4"><label class="field-label">${dateField.label}</label><div id="add-date-picker" class="relative"></div></div>`;
    }

    if (arch.log && arch.log.enabled) {
      html += `<div class="mb-4"><label class="field-label">${arch.log.label}${state.editingId ? " — add a new entry" : ""}</label><textarea id="add-note" rows="3" class="field-input" placeholder="Whatever's on your mind...">${state.note || ""}</textarea></div>`;
      if (arch.log.perEpisode) html += `<div class="mb-4"><label class="field-label">Episode #</label><input id="add-episode" type="number" min="1" class="field-input" value="${state.episode_no || ""}"/></div>`;
      if (arch.log.perPage) html += `<div class="mb-4"><label class="field-label">Page #</label><input id="add-page" type="number" min="1" class="field-input" value="${state.page_no || ""}"/></div>`;
    }

    document.getElementById("add-dynamic-fields").innerHTML = html;
    if (dateField) window.ArchiveDatePicker.attach("add-date-picker", state.date, (val) => (state.date = val));
    wireDynamicFieldEvents();
  }

  // Candidates show ONLY title + year while typing (per design) — no poster,
  // no description yet. Posters are never auto-applied, only manual upload.
  function candidateListHTML(meta, currentCat) {
    const mismatch = meta.detected_category && meta.detected_category !== currentCat.slug;
    if (mismatch) {
      const mismatchCat = window.ArchiveConfigHelpers.categoryFor(meta.detected_category);
      return `<div class="candidate-warning">
        <span class="material-symbols-outlined text-lg" style="color:#FFC93D;">warning</span>
        <span>"${meta.title}" looks like ${mismatchCat ? "a " + mismatchCat.label.replace(/s$/, "") : "something else"}, not ${currentCat.label.replace(/s$/, "")}. Saving as typed — no metadata applied.</span>
      </div>`;
    }
    const candidates = meta.candidates && meta.candidates.length ? meta.candidates : [meta];
    return `<div class="candidate-list">${candidates.slice(0, 6).map((c, i) => `
      <div class="candidate-row js-candidate" data-index="${i}">
        <span>${c.title}</span>
        <span class="yr">${c.year || ""}</span>
      </div>`).join("")}</div>`;
  }

  function wireDynamicFieldEvents() {
    const arch = window.ARCHIVE_ARCHETYPES[state.archetypeKey];
    const cat = categoryFor(state.category);
    const titleEl = document.getElementById("add-title");
    if (titleEl) {
      let t;
      titleEl.addEventListener("input", (e) => {
        state.title = e.target.value;
        clearTimeout(t);
        const box = document.getElementById("add-suggestion");
        if (!arch.fetchable || e.target.value.trim().length < 2) { if (box) box.innerHTML = ""; return; }
        t = setTimeout(async () => {
          if (box) box.innerHTML = `<p class="font-meta-mono text-[10px] text-surface-variant">SEARCHING...</p>`;
          const meta = await window.ArchiveAPI.fetchMetadata(state.category, e.target.value, arch.fetchByUrl ? e.target.value : "");
          if (!box) return;
          if (!meta.found) { box.innerHTML = `<p class="font-meta-mono text-[10px] text-surface-variant">NO MATCH — WILL SAVE AS TYPED</p>`; return; }
          const candidates = meta.candidates && meta.candidates.length ? meta.candidates : [meta];
          box.innerHTML = candidateListHTML(meta, cat);
          box.querySelectorAll(".js-candidate").forEach((row) => row.addEventListener("click", () => {
            const picked = candidates[Number(row.dataset.index)];
            state.title = picked.title || state.title;
            state.year = picked.year || "";
            state.description = picked.description || "";
            state.extra = picked.extra || null;
            // deliberately NOT touching state.poster_url — poster is manual-upload only
            box.innerHTML = "";
            titleEl.value = state.title;
            const confirmEl = document.createElement("p");
            confirmEl.className = "font-meta-mono text-[10px] text-brut-cyan mt-2";
            confirmEl.textContent = `USING "${state.title}"${state.year ? " · " + state.year : ""}`;
            box.appendChild(confirmEl);
          }));
        }, 350);
      });
    }
    document.getElementById("add-note")?.addEventListener("input", (e) => (state.note = e.target.value));
    document.getElementById("add-episode")?.addEventListener("input", (e) => (state.episode_no = e.target.value));
    document.getElementById("add-page")?.addEventListener("input", (e) => (state.page_no = e.target.value));
    document.querySelectorAll(".js-status").forEach((btn) => btn.addEventListener("click", () => { state.status = btn.dataset.status; dynamicFieldsHTML(); }));
  }

  function categoryBadgeHTML(cat) {
    const color = groupColor(cat.group);
    return `<div class="inline-flex items-center gap-2 px-3 py-2 rounded-full" style="background:${color}22;border:2px solid ${color};">
      <span class="material-symbols-outlined text-lg" style="color:${color}">${cat.icon}</span>
      <span class="font-meta-mono text-[11px] uppercase tracking-wide" style="color:${color}">${cat.label}</span>
    </div>`;
  }

  function openAddModal(presetCategorySlug) {
    const modal = document.getElementById("add-modal");
    const cat = categoryFor(presetCategorySlug) || window.ARCHIVE_CATEGORIES[0];
    document.getElementById("add-modal-title").textContent = "Add to Archive";
    document.getElementById("add-submit").textContent = "Keep it";
    document.getElementById("add-category-badge").innerHTML = categoryBadgeHTML(cat);
    state = { category: cat.slug, archetypeKey: cat.archetype, status: null, title: "", date: "", note: "", editingId: null };
    dynamicFieldsHTML();
    modal.classList.remove("hidden"); modal.classList.add("flex");
  }

  function openEditModal(itemData, categorySlug) {
    const modal = document.getElementById("add-modal");
    const cat = categoryFor(categorySlug);
    const arch = window.ARCHIVE_ARCHETYPES[cat.archetype];
    const dateField = arch.dateField(itemData.status);
    document.getElementById("add-modal-title").textContent = "Edit";
    document.getElementById("add-submit").textContent = "Save changes";
    document.getElementById("add-category-badge").innerHTML = categoryBadgeHTML(cat);
    state = {
      category: cat.slug, archetypeKey: cat.archetype, status: itemData.status,
      title: itemData.title, year: itemData.year || "", poster_url: itemData.poster_url || "",
      description: itemData.metadata?.description || "", extra: itemData.metadata || null,
      date: dateField ? itemData[dateField.key] || "" : "", note: "", editingId: itemData.id,
    };
    dynamicFieldsHTML();
    modal.classList.remove("hidden"); modal.classList.add("flex");
  }

  function closeAddModal() {
    const modal = document.getElementById("add-modal");
    modal.classList.add("hidden"); modal.classList.remove("flex");
  }

  function wireModal() {
    const modal = document.getElementById("add-modal");
    document.getElementById("add-modal-close").addEventListener("click", closeAddModal);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeAddModal(); });
    document.getElementById("add-submit").addEventListener("click", async () => {
      const arch = window.ARCHIVE_ARCHETYPES[state.archetypeKey];
      if (!state.title || !state.title.trim()) return;
      const msg = document.getElementById("add-status-msg");
      msg.classList.remove("hidden"); msg.textContent = "SAVING...";
      const item = { category: state.category, title: state.title, status: state.status || arch.statuses[0].value };
      if (state.poster_url) item.poster_url = state.poster_url;
      if (state.year) item.year = state.year;
      if (state.description || state.extra) item.metadata = { description: state.description || "", ...(state.extra || {}) };
      const dateField = arch.dateField(item.status);
      if (dateField && state.date) item[dateField.key] = state.date;

      let result;
      let itemId = state.editingId;
      if (state.editingId) {
        result = await window.ArchiveAPI.updateItem(state.editingId, item);
      } else {
        result = await window.ArchiveAPI.addItem(item);
        itemId = result.data?.[0]?.id;
      }

      if (result.ok) {
        if (state.note && itemId) await window.ArchiveAPI.addLog(itemId, state.note, { episode_no: state.episode_no || null, page_no: state.page_no || null });
        msg.textContent = state.editingId ? "SAVED." : "KEPT.";
        setTimeout(() => {
          closeAddModal(); msg.classList.add("hidden");
          if (window.onArchiveItemAdded) window.onArchiveItemAdded();
        }, 400);
      } else {
        msg.textContent = "SOMETHING WENT WRONG.";
      }
    });
  }

  // ---------------- poster-only hover-edit (item detail pages) ----------------
  function posterEditButtonHTML() {
    return `<label for="poster-quick-upload" class="poster-edit-btn" title="Replace poster">
      <span class="material-symbols-outlined">edit</span>
    </label><input id="poster-quick-upload" type="file" accept="image/*" class="hidden"/>`;
  }
  function wirePosterEdit(itemId, onDone) {
    const input = document.getElementById("poster-quick-upload");
    const btn = document.querySelector('label[for="poster-quick-upload"]');
    if (!input) return;
    input.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (btn) btn.querySelector(".material-symbols-outlined").textContent = "hourglass_top";
      const result = await window.ArchiveAPI.uploadPoster(file);
      if (result.ok) {
        await window.ArchiveAPI.updateItem(itemId, { poster_url: result.url });
        if (onDone) onDone();
      } else if (btn) {
        btn.querySelector(".material-symbols-outlined").textContent = "error";
        btn.title = "Upload failed — check the Storage bucket & policies in SETUP.md";
        setTimeout(() => { btn.querySelector(".material-symbols-outlined").textContent = "edit"; }, 2500);
      }
    });
  }

  // ---------------- inline log-add (item detail pages) ----------------
  function addLogButtonHTML() {
    return `<button id="js-open-log" class="add-fab-inline" aria-label="Add log entry"><span class="material-symbols-outlined text-lg">add</span></button>`;
  }
  function wireAddLogButton(itemId, logConfig) {
    const btn = document.getElementById("js-open-log");
    if (!btn || !logConfig) return;
    btn.addEventListener("click", () => {
      const list = document.getElementById("log-list");
      const formId = "inline-log-form";
      if (document.getElementById(formId)) return;
      const extra = logConfig.perEpisode
        ? `<input id="log-episode" type="number" min="1" class="field-input mb-2" placeholder="Episode #"/>`
        : logConfig.perPage
        ? `<input id="log-page" type="number" min="1" class="field-input mb-2" placeholder="Page #"/>`
        : "";
      list.insertAdjacentHTML("beforebegin", `
        <div id="${formId}" class="curved-card p-4 mb-4">
          ${extra}
          <textarea id="log-note" rows="3" class="field-input mb-2" placeholder="Write it down..."></textarea>
          <button id="log-submit" class="bg-primary-container text-on-primary-container border-3 border-black rounded-xl px-4 py-2 font-headline-md uppercase text-sm brutalist-shadow-black active:translate-y-0.5 active:translate-x-0.5 active:shadow-none">Save</button>
        </div>`);
      document.getElementById("log-submit").addEventListener("click", async () => {
        const note = document.getElementById("log-note").value.trim();
        if (!note) return;
        const episode_no = document.getElementById("log-episode")?.value || null;
        const page_no = document.getElementById("log-page")?.value || null;
        await window.ArchiveAPI.addLog(itemId, note, { episode_no, page_no });
        document.getElementById(formId).remove();
        if (window.onArchiveLogAdded) window.onArchiveLogAdded();
      });
    });
  }

  function mount(page) {
    document.getElementById("archive-header").innerHTML = headerHTML(page);
    document.getElementById("archive-modal-root").innerHTML = modalShellHTML() + searchOverlayHTML();
    wireSearchOverlay();
    wireModal();
    wireAddButtons();
  }

  return {
    mount, addButtonHTML, wireAddButtons, openAddModal,
    editButtonHTML, wireEditButton, openEditModal,
    posterEditButtonHTML, wirePosterEdit,
    addLogButtonHTML, wireAddLogButton,
  };
})();
