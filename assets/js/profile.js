// ============================================================
// ARCHIVE: Profile
// Minimal user header, library totals, Simkl sync,
// platform/file importers, and JSON/CSV exports.
// ============================================================

async function renderProfile() {
  const items = await window.ArchiveAPI.fetchAllItems();
  const { normalizeStatus } = window.ArchiveConfigHelpers;

  let future = 0;
  let present = 0;
  let past = 0;
  for (const item of items) {
    const st = normalizeStatus(item.status);
    if (st === "future") future += 1;
    else if (st === "present") present += 1;
    else if (st === "past") past += 1;
  }

  const futureLblEl = document.getElementById("stat-future-label");
  const presentLblEl = document.getElementById("stat-present-label");
  const pastLblEl = document.getElementById("stat-past-label");
  if (futureLblEl) futureLblEl.textContent = window.getStatusLabel("default", "future");
  if (presentLblEl) presentLblEl.textContent = window.getStatusLabel("default", "present");
  if (pastLblEl) pastLblEl.textContent = window.getStatusLabel("default", "past");

  const futureEl = document.getElementById("stat-future");
  const presentEl = document.getElementById("stat-present");
  const pastEl = document.getElementById("stat-past");
  if (futureEl) futureEl.textContent = future;
  if (presentEl) presentEl.textContent = present;
  if (pastEl) pastEl.textContent = past;

  renderSimklState();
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
    showSimklMsg(`ERROR: ${err}`);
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
    showSimklMsg(`CONNECTED AS ${user.toUpperCase()}`);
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
    statusEl.textContent = simkl.username || "Connected";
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
      showSimklMsg(`ERROR: ${res.error || "Simkl pull failed."}`);
    } else if (res.up_to_date) {
      showSimklMsg("UP TO DATE.");
    } else {
      showSimklMsg(res.summary || "SIMKL PULL COMPLETE.");
    }
    if (!cancelled) renderProfile();
  });

  document.getElementById("simkl-push-btn")?.addEventListener("click", async () => {
    showSimklMsg("PUSHING TO SIMKL...");
    const res = await window.ArchiveImporter.pushSimkl();
    if (!res.ok) {
      showSimklMsg(`ERROR: ${res.error || "Simkl push failed."}`);
    } else {
      showSimklMsg(`PUSHED ${res.pushed_list || 0} ITEMS.`);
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

  let pendingImport = null;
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
    progressLabel.textContent = label || `Processed ${done} / ${total}`;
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
      previewSummary.textContent = `BACKUP: ${(b.items || []).length} items, ${(b.lists || []).length} lists`;
      resolveWrap?.classList.add("hidden");
      return;
    }
    resolveWrap?.classList.remove("hidden");
    const mode = mergeModeSelect?.value || "smart";
    const preview = await window.ArchiveImporter.previewImport(pendingImport.items, mode);
    previewSummary.textContent = `${pendingImport.sourceLabel}: ${preview.summary}`;
  }

  mergeModeSelect?.addEventListener("change", refreshPreviewSummary);

  document.getElementById("import-cancel-btn")?.addEventListener("click", () => {
    pendingImport = null;
    previewBox?.classList.add("hidden");
    showFeedback("CANCELLED.");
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
      showProgress(1, 1, "Restoring backup...");
      const res = await window.ArchiveAPI.restoreDatabaseBackup(job.backupObj, mode === "overwrite" ? "overwrite" : "smart");
      hideProgress();
      showFeedback(res.ok ? `RESTORED ${res.counts.items} ITEMS.` : `ERROR: ${res.error}`);
      renderProfile();
      return;
    }

    let cancelled = false;
    abortImportFn = () => { cancelled = true; };
    showProgress(0, job.items.length, `Importing ${job.items.length} items...`);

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
      showFeedback("IMPORT CANCELLED.");
    } else if (!res.ok) {
      showFeedback(`ERROR: ${res.error || "Import failed."}`);
    } else {
      showFeedback(res.summary.toUpperCase());
      ArchiveUI.showToast(res.summary.toUpperCase());
    }
    renderProfile();
  });

  document.getElementById("platform-fetch-btn")?.addEventListener("click", async () => {
    const source = document.getElementById("platform-source-select").value;
    const value = document.getElementById("platform-username-input").value.trim();
    if (!value) {
      showFeedback("ENTER A USERNAME OR STEAM ID.");
      return;
    }
    showFeedback(`FETCHING ${source.toUpperCase()}...`);
    const payload = source === "steam" ? { steam_id: value } : { username: value };
    const res = await window.ArchiveImporter.pullPlatform(source, payload);
    if (!res.ok) {
      showFeedback(`ERROR: ${res.warning || res.error || "Fetch failed."}`);
      return;
    }
    if (!res.items?.length) {
      showFeedback("NO ITEMS FOUND.");
      return;
    }
    pendingImport = { type: "items", items: res.items, sourceLabel: source.toUpperCase() };
    previewBox?.classList.remove("hidden");
    feedbackEl?.classList.add("hidden");
    await refreshPreviewSummary();
  });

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
        showFeedback("READING ZIP...");
        const parsed = await window.ArchiveParsers.parseTraktZip(file);
        if (!parsed.items.length) {
          showFeedback("NO ITEMS FOUND.");
          return;
        }
        pendingImport = { type: "items", items: parsed.items, sourceLabel: "TRAKT ZIP" };
        previewBox?.classList.remove("hidden");
        feedbackEl?.classList.add("hidden");
        await refreshPreviewSummary();
        return;
      }

      const text = await file.text();
      const parsed = window.ArchiveParsers.parseCsv(text, selectedFormat, file.name);
      if (!parsed.items.length) {
        showFeedback("NO ITEMS FOUND.");
        return;
      }
      pendingImport = { type: "items", items: parsed.items, sourceLabel: parsed.format.toUpperCase() };
      previewBox?.classList.remove("hidden");
      feedbackEl?.classList.add("hidden");
      await refreshPreviewSummary();
    } catch (err) {
      showFeedback(`ERROR: ${err?.message || "Failed to parse file."}`);
    } finally {
      e.target.value = "";
    }
  });

  document.getElementById("export-json-btn")?.addEventListener("click", async () => {
    const res = await window.ArchiveExporter.exportArchiveJson();
    showFeedback(`EXPORTED ${res.count} ITEMS.`);
  });
  document.getElementById("export-csv-btn")?.addEventListener("click", async () => {
    const res = await window.ArchiveExporter.exportYamtrackCsv();
    showFeedback(`EXPORTED ${res.count} ITEMS.`);
  });
}

window.addEventListener("DOMContentLoaded", async () => {
  const user = await window.ArchiveAuth.requireAuth();
  if (user) {
    window.__archiveUserId = user.id || user.uid || null;
    const email = user.email || "demo@archive.local";
    const label = user.displayName ? `${user.displayName} / ${email}` : email;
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
        img.loading = "lazy";
        img.className = "w-full h-full object-cover rounded-[13px]";
        img.onerror = () => { avatarEl.textContent = initial; };
        avatarEl.textContent = "";
        avatarEl.appendChild(img);
      }
    }
  }
  ArchiveUI.mount("profile");
  captureSimklHash();
  wireIntegrations();
  renderProfile();

  document.getElementById("sign-out-btn")?.addEventListener("click", () => window.ArchiveAuth.signOut());
  window.addEventListener("archive:data-synced", renderProfile);
});
