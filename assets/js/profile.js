// ============================================================
// ARCHIVE — Profile
// Who you are, Drive sync controls, Simkl connect/sync,
// platform/file importers, exports, custom lists, activity.
// ============================================================

async function renderProfile() {
  const [counts, lists, history] = await Promise.all([
    window.ArchiveAPI.fetchCounts(),
    window.ArchiveAPI.fetchLists(),
    window.ArchiveAPI.fetchHistory(null, 25),
  ]);

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const activeRooms = Object.values(counts).filter((c) => c > 0).length;
  document.getElementById("stat-total").textContent = total;
  document.getElementById("stat-active").textContent = activeRooms;

  renderSimklState();

  // Custom Lists manager
  const listsRoot = document.getElementById("profile-lists-root");
  if (listsRoot) {
    listsRoot.innerHTML = lists.length
      ? lists.map((l) => `
          <div class="flex items-center justify-between gap-2 border-2 border-surface-variant p-2">
            <span class="font-body-md text-primary text-sm truncate">${ArchiveUI.esc(l.name)}</span>
            <div class="flex gap-1 shrink-0">
              <button class="brut-btn-sm js-prof-rename-list" data-id="${ArchiveUI.esc(l.id)}" data-name="${ArchiveUI.esc(l.name)}">Rename</button>
              <button class="brut-btn-sm danger js-prof-delete-list" data-id="${ArchiveUI.esc(l.id)}">Del</button>
            </div>
          </div>`).join("")
      : `<div class="font-meta-mono text-[10px] text-surface-variant uppercase">No custom lists yet</div>`;

    listsRoot.querySelectorAll(".js-prof-rename-list").forEach((btn) => btn.addEventListener("click", async () => {
      const next = window.prompt("Rename list:", btn.dataset.name || "");
      if (next && next.trim()) {
        await window.ArchiveAPI.renameList(btn.dataset.id, next.trim());
        renderProfile();
      }
    }));
    listsRoot.querySelectorAll(".js-prof-delete-list").forEach((btn) => btn.addEventListener("click", async () => {
      await window.ArchiveAPI.deleteList(btn.dataset.id);
      renderProfile();
    }));
  }

  // Recent Activity timeline
  const historyRoot = document.getElementById("profile-history-root");
  if (historyRoot) {
    historyRoot.innerHTML = history.length
      ? history.map((h) => {
          const when = new Date(h.timestamp).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
          const act = String(h.action || "event").replace(/_/g, " ");
          return `
            <div class="history-row action-${ArchiveUI.esc(h.action || "")}">
              <div class="font-meta-mono text-[10px] text-surface-variant uppercase">${ArchiveUI.esc(act)} · ${when}</div>
              <div class="font-body-md text-primary text-sm">${ArchiveUI.esc(h.item_title || "Untitled")}${h.details ? ` — <span class="text-surface-variant">${ArchiveUI.esc(h.details)}</span>` : ""}</div>
            </div>`;
        }).join("")
      : `<div class="font-meta-mono text-[10px] text-surface-variant uppercase">No activity logged yet</div>`;
  }
}

function wireSyncCard() {
  const statusEl = document.getElementById("profile-sync-status");
  const timeEl = document.getElementById("profile-sync-time");
  const btn = document.getElementById("profile-sync-btn");
  if (!statusEl || !btn) return;

  window.ArchiveAPI.onSyncStateChange((info) => {
    const labelMap = {
      synced: "Synced with Archive_Data/database.json",
      syncing: "Syncing with Google Drive...",
      needs_reauth: "Drive token expired — reconnect to sync",
      offline: "Offline — changes saved locally",
    };
    statusEl.textContent = info.message || labelMap[info.state] || info.state;
    timeEl.textContent = info.lastSyncedAt
      ? `Last synced: ${new Date(info.lastSyncedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}${info.dirty ? " · pending changes" : ""}`
      : (info.dirty ? "Pending local changes" : "Not synced yet");

    btn.className = `sync-badge state-${info.state} shrink-0`;
    btn.textContent = info.state === "needs_reauth" ? "Reconnect Drive" : info.state === "syncing" ? "Syncing..." : "Sync Now";
  });

  btn.addEventListener("click", async () => {
    const current = window.ArchiveAPI.getSyncState();
    if (current.state === "needs_reauth") {
      await window.ArchiveAPI.reconnectDrive();
    } else {
      await window.ArchiveAPI.syncWithDrive();
    }
  });
}

// ---------------- Simkl Hash Capture & Controls ----------------
function captureSimklHash() {
  const rawHash = window.location.hash;
  if (!rawHash || rawHash.length < 2) return;
  const params = new URLSearchParams(rawHash.slice(1));

  const err = params.get("simkl_error");
  const token = params.get("simkl_token");
  const refresh = params.get("simkl_refresh") || "";
  const user = params.get("simkl_user") || "Simkl User";

  if (!err && !token) return;

  // Clear hash immediately so tokens never stay in browser URL history
  try {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  } catch {
    window.location.hash = "";
  }

  const msgEl = document.getElementById("simkl-msg");
  const showSimklMsg = (text) => {
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.classList.remove("hidden");
  };

  if (err) {
    showSimklMsg(`ERROR — ${err}`);
    return;
  }

  if (token) {
    window.ArchiveAPI.setIntegration("simkl", {
      access_token: token,
      refresh_token: refresh,
      username: user,
      connected_at: new Date().toISOString(),
      last_sync_at: null,
      auto_sync_on_open: true,
    });
    showSimklMsg(`CONNECTED AS ${user.toUpperCase()} — SYNCED TO DRIVE VAULT`);
  }
}

function renderSimklState() {
  const simkl = window.ArchiveAPI.getIntegrations()?.simkl;
  const statusEl = document.getElementById("simkl-status-text");
  const connectBtn = document.getElementById("simkl-connect-btn");
  const controls = document.getElementById("simkl-controls");
  const autoToggle = document.getElementById("simkl-autosync-toggle");
  if (!statusEl || !connectBtn || !controls) return;

  if (simkl?.access_token) {
    const last = simkl.last_sync_at
      ? ` · LAST SYNC ${new Date(simkl.last_sync_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`
      : "";
    statusEl.textContent = `CONNECTED: ${simkl.username || "SIMKL USER"}${last}`;
    connectBtn.textContent = "Reconnect";
    controls.classList.remove("hidden");
    controls.classList.add("flex");
    if (autoToggle) autoToggle.checked = Boolean(simkl.auto_sync_on_open);
  } else {
    statusEl.textContent = "Not connected";
    connectBtn.textContent = "Connect Simkl";
    controls.classList.add("hidden");
    controls.classList.remove("flex");
  }
}

function wireIntegrations() {
  const simklMsg = document.getElementById("simkl-msg");
  const showSimklMsg = (text) => {
    if (!simklMsg) return;
    simklMsg.textContent = text;
    simklMsg.classList.remove("hidden");
  };

  document.getElementById("simkl-autosync-toggle")?.addEventListener("change", (e) => {
    window.ArchiveAPI.setIntegration("simkl", { auto_sync_on_open: e.target.checked });
  });

  document.getElementById("simkl-disconnect-btn")?.addEventListener("click", () => {
    window.ArchiveAPI.clearIntegration("simkl");
    showSimklMsg("SIMKL DISCONNECTED.");
    renderSimklState();
  });

  document.getElementById("simkl-pull-btn")?.addEventListener("click", async () => {
    showProgress(0, 1, "Pulling from Simkl...");
    let cancelled = false;
    abortImportFn = () => { cancelled = true; };
    const res = await window.ArchiveImporter.pullSimkl({
      silent: false,
      onProgress: (done, total, label) => showProgress(done, total, label),
    });
    hideProgress();
    if (!res.ok) {
      showSimklMsg(`ERROR — ${res.error || "Simkl pull failed."}`);
    } else if (res.up_to_date) {
      showSimklMsg("SIMKL UP TO DATE — NO NEW CHANGES.");
    } else {
      showSimklMsg(res.summary || "SIMKL PULL COMPLETE.");
    }
    if (!cancelled) renderProfile();
  });

  document.getElementById("simkl-push-btn")?.addEventListener("click", async () => {
    showSimklMsg("PUSHING ARCHIVE → SIMKL...");
    const res = await window.ArchiveImporter.pushSimkl();
    if (!res.ok) {
      showSimklMsg(`ERROR — ${res.error || "Simkl push failed."}`);
    } else {
      showSimklMsg(`PUSHED ${res.pushed_list || 0} LIST & ${res.pushed_history || 0} HISTORY ITEMS TO SIMKL.`);
    }
    renderProfile();
  });

  // ---------------- Shared Import Preview / Progress ----------------
  const previewBox = document.getElementById("import-preview-box");
  const previewSummary = document.getElementById("import-preview-summary");
  const mergeModeSelect = document.getElementById("import-merge-mode");
  const resolveToggle = document.getElementById("import-resolve-toggle");
  const resolveWrap = document.getElementById("import-resolve-wrap");
  const progressBox = document.getElementById("import-progress-box");
  const progressLabel = document.getElementById("import-progress-label");
  const progressFill = document.getElementById("import-progress-fill");
  const feedbackEl = document.getElementById("import-feedback");

  let pendingImport = null; // { type: 'items' | 'backup', items, backupObj, sourceLabel }
  let abortImportFn = null;

  function showFeedback(text) {
    if (!feedbackEl) return;
    feedbackEl.textContent = text;
    feedbackEl.classList.remove("hidden");
  }

  function showProgress(done, total, label) {
    if (!progressBox || !progressFill || !progressLabel) return;
    progressBox.classList.remove("hidden");
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 20;
    progressFill.style.width = `${pct}%`;
    progressLabel.textContent = label || `Processed ${done} / ${total} items...`;
  }

  function hideProgress() {
    if (progressBox) progressBox.classList.add("hidden");
    if (progressFill) progressFill.style.width = "0%";
    abortImportFn = null;
  }

  async function refreshPreviewSummary() {
    if (!pendingImport) return;
    if (pendingImport.type === "backup") {
      const b = pendingImport.backupObj;
      previewSummary.textContent = `Archive Backup: ${(b.items || []).length} items, ${(b.lists || []).length} lists, ${(b.history || []).length} history events`;
      resolveWrap?.classList.add("hidden");
      return;
    }
    resolveWrap?.classList.remove("hidden");
    const mode = mergeModeSelect?.value || "smart";
    const preview = await window.ArchiveImporter.previewImport(pendingImport.items, mode);
    previewSummary.textContent = `${pendingImport.sourceLabel} — ${preview.summary}`;
  }

  mergeModeSelect?.addEventListener("change", refreshPreviewSummary);

  document.getElementById("import-cancel-btn")?.addEventListener("click", () => {
    pendingImport = null;
    previewBox?.classList.add("hidden");
    showFeedback("IMPORT CANCELLED.");
  });

  document.getElementById("import-abort-btn")?.addEventListener("click", () => {
    if (abortImportFn) abortImportFn();
  });

  document.getElementById("import-confirm-btn")?.addEventListener("click", async () => {
    if (!pendingImport) return;
    const job = pendingImport;
    const mode = mergeModeSelect?.value || "smart";
    const resolveMetadata = Boolean(resolveToggle?.checked);
    previewBox?.classList.add("hidden");
    pendingImport = null;

    if (job.type === "backup") {
      showProgress(1, 1, "Restoring Archive backup...");
      const res = await window.ArchiveAPI.restoreDatabaseBackup(job.backupObj, mode === "overwrite" ? "overwrite" : "smart");
      hideProgress();
      showFeedback(res.ok ? `RESTORED ${res.counts.items} ITEMS & ${res.counts.lists} LISTS.` : `ERROR — ${res.error}`);
      renderProfile();
      return;
    }

    let cancelled = false;
    abortImportFn = () => { cancelled = true; };
    showProgress(0, job.items.length, `Starting import (${job.items.length} items)...`);

    const res = await window.ArchiveImporter.runImport({
      incomingItems: job.items,
      sourceLabel: job.sourceLabel,
      mode,
      resolveMetadata,
      onProgress: (done, total, label) => showProgress(done, total, label),
      isCancelled: () => cancelled,
    });
    hideProgress();

    if (res.cancelled) {
      showFeedback("IMPORT CANCELLED BY USER.");
    } else if (!res.ok) {
      showFeedback(`ERROR — ${res.error || "Import failed."}`);
    } else {
      showFeedback(res.summary.toUpperCase());
      ArchiveUI.showToast(res.summary.toUpperCase());
    }
    renderProfile();
  });

  // Platform fetch button
  document.getElementById("platform-fetch-btn")?.addEventListener("click", async () => {
    const source = document.getElementById("platform-source-select").value;
    const value = document.getElementById("platform-username-input").value.trim();
    if (!value) {
      showFeedback("ENTER A USERNAME OR STEAM ID.");
      return;
    }
    showFeedback(`FETCHING FROM ${source.toUpperCase()}...`);
    const payload = source === "steam" ? { steam_id: value } : { username: value };
    const res = await window.ArchiveImporter.pullPlatform(source, payload);
    if (!res.ok) {
      showFeedback(`ERROR — ${res.warning || res.error || "Fetch failed."}`);
      return;
    }
    if (!res.items?.length) {
      showFeedback(`NO ITEMS FOUND ON ${source.toUpperCase()}.`);
      return;
    }
    pendingImport = { type: "items", items: res.items, sourceLabel: source.toUpperCase() };
    previewBox?.classList.remove("hidden");
    feedbackEl?.classList.add("hidden");
    await refreshPreviewSummary();
  });

  // File input parser
  document.getElementById("import-file-input")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    document.getElementById("import-file-label").textContent = file.name;
    const selectedFormat = document.getElementById("file-format-select").value;
    const lowerName = file.name.toLowerCase();

    try {
      if (selectedFormat === "archive-json" || lowerName.endsWith(".json")) {
        const text = await file.text();
        const backupObj = JSON.parse(text);
        pendingImport = { type: "backup", backupObj, sourceLabel: "Archive JSON" };
        previewBox?.classList.remove("hidden");
        feedbackEl?.classList.add("hidden");
        await refreshPreviewSummary();
        return;
      }

      if (selectedFormat === "trakt-zip" || lowerName.endsWith(".zip")) {
        showFeedback("READING TRAKT ZIP...");
        const parsed = await window.ArchiveParsers.parseTraktZip(file);
        if (!parsed.items.length) {
          showFeedback("NO RECOGNIZED TRAKT ITEMS FOUND IN ZIP.");
          return;
        }
        pendingImport = { type: "items", items: parsed.items, sourceLabel: "Trakt ZIP" };
        previewBox?.classList.remove("hidden");
        feedbackEl?.classList.add("hidden");
        await refreshPreviewSummary();
        return;
      }

      const text = await file.text();
      const parsed = window.ArchiveParsers.parseCsv(text, selectedFormat, file.name);
      if (!parsed.items.length) {
        showFeedback("NO ITEMS FOUND IN CSV.");
        return;
      }
      pendingImport = { type: "items", items: parsed.items, sourceLabel: parsed.format.toUpperCase() };
      previewBox?.classList.remove("hidden");
      feedbackEl?.classList.add("hidden");
      await refreshPreviewSummary();
    } catch (err) {
      showFeedback(`ERROR — ${err?.message || "Failed to parse file."}`);
    } finally {
      e.target.value = "";
    }
  });

  // Export buttons
  document.getElementById("export-json-btn")?.addEventListener("click", async () => {
    const res = await window.ArchiveExporter.exportArchiveJson();
    showFeedback(`EXPORTED ${res.count} ITEMS TO ${res.filename}`);
  });
  document.getElementById("export-csv-btn")?.addEventListener("click", async () => {
    const res = await window.ArchiveExporter.exportYamtrackCsv();
    showFeedback(`EXPORTED ${res.count} ITEMS TO ${res.filename}`);
  });
}

window.addEventListener("DOMContentLoaded", async () => {
  const user = await window.ArchiveAuth.requireAuth();
  if (user) {
    window.__archiveUserId = user.id || user.uid || null;
    const email = user.email || "demo@archive.local";
    const label = user.displayName ? `${user.displayName} · ${email}` : email;
    const initial = (user.displayName || email).charAt(0).toUpperCase();
    const emailEl = document.getElementById("profile-email");
    const avatarEl = document.getElementById("profile-initial");
    if (emailEl) {
      emailEl.textContent = label;
      emailEl.title = email;
    }
    if (avatarEl) {
      avatarEl.textContent = initial;
      if (user.photoURL) {
        const img = document.createElement("img");
        img.src = user.photoURL;
        img.alt = user.displayName || email;
        img.referrerPolicy = "no-referrer";
        img.className = "w-full h-full object-cover rounded-[13px]";
        img.onerror = () => { avatarEl.textContent = initial; };
        avatarEl.textContent = "";
        avatarEl.appendChild(img);
      }
    }
  }
  ArchiveUI.mount("profile");
  wireSyncCard();
  captureSimklHash();
  wireIntegrations();
  renderProfile();

  document.getElementById("profile-new-list-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("profile-new-list-input");
    const name = input.value.trim();
    if (!name) return;
    await window.ArchiveAPI.createList(name);
    input.value = "";
    renderProfile();
  });

  document.getElementById("sign-out-btn")?.addEventListener("click", () => window.ArchiveAuth.signOut());
  window.addEventListener("archive:data-synced", renderProfile);
});
