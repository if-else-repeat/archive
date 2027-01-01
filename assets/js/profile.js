// ============================================================
// ARCHIVE: Profile
// Minimal user name header (no email), collapsible Export &
// Import rows, and single Simkl Pull/Push sync row.
// ============================================================

const feedbackTimers = new Map();

function showInlineFeedback(elId, text, { isError = false, durationMs = 3000 } = {}) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (feedbackTimers.has(elId)) {
    clearTimeout(feedbackTimers.get(elId));
    feedbackTimers.delete(elId);
  }
  el.textContent = text;
  el.classList.toggle("is-error", Boolean(isError));
  el.classList.remove("hidden");
  if (durationMs > 0) {
    const timer = setTimeout(() => {
      el.classList.add("hidden");
      el.textContent = "";
      el.classList.remove("is-error");
      feedbackTimers.delete(elId);
    }, durationMs);
    feedbackTimers.set(elId, timer);
  }
}

function resolveDisplayName(user) {
  const raw = String(user?.displayName || "").trim();
  if (!raw || raw.includes("@")) return "Archivist";
  return raw;
}

function renderIdentity(user) {
  const signedInWrap = document.getElementById("profile-signed-in");
  const signedOutWrap = document.getElementById("profile-signed-out");
  const signOutWrap = document.getElementById("profile-signout-wrap");
  const nameEl = document.getElementById("profile-name");
  const avatarEl = document.getElementById("profile-avatar");

  if (!user) {
    signedInWrap?.classList.add("hidden");
    signedOutWrap?.classList.remove("hidden");
    signOutWrap?.classList.add("hidden");
    return;
  }

  signedOutWrap?.classList.add("hidden");
  signedInWrap?.classList.remove("hidden");
  signOutWrap?.classList.remove("hidden");

  const displayName = resolveDisplayName(user);
  const initial = displayName.charAt(0).toUpperCase() || "A";

  if (nameEl) {
    nameEl.textContent = displayName;
    nameEl.removeAttribute("title");
  }
  if (avatarEl) {
    avatarEl.textContent = initial;
    if (user.photoURL) {
      const img = document.createElement("img");
      img.src = user.photoURL;
      img.alt = displayName;
      img.referrerPolicy = "no-referrer";
      img.loading = "lazy";
      img.className = "profile-avatar-img";
      img.onerror = () => {
        avatarEl.textContent = initial;
      };
      avatarEl.textContent = "";
      avatarEl.appendChild(img);
    }
  }
}

function captureSimklHash() {
  const rawHash = window.location.hash;
  if (!rawHash || rawHash.length < 2) return;
  const params = new URLSearchParams(rawHash.slice(1));

  const err = params.get("simkl_error");
  const token = params.get("simkl_token");
  const refresh = params.get("simkl_refresh") || "";
  const user = params.get("simkl_user") || "";

  if (!err && !token) return;

  try {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  } catch {
    window.location.hash = "";
  }

  if (err) {
    showInlineFeedback("simkl-feedback", "Failed", { isError: true, durationMs: 4000 });
    return;
  }

  if (token) {
    window.ArchiveAPI.setIntegration("simkl", {
      access_token: token,
      refresh_token: refresh,
      username: user || "Simkl",
      connected_at: new Date().toISOString(),
      last_sync_at: null,
      auto_sync_on_open: true,
    });
    window.ArchiveAPI.pushNow?.().catch(() => {});
    showInlineFeedback("simkl-feedback", "Connected", { durationMs: 2500 });
  }
}

function renderSimklState() {
  const simkl = window.ArchiveAPI.getIntegrations()?.simkl;
  const connectBtn = document.getElementById("simkl-connect-btn");
  const syncControls = document.getElementById("simkl-sync-controls");
  if (!connectBtn || !syncControls) return;

  if (simkl?.access_token) {
    connectBtn.classList.add("hidden");
    syncControls.classList.remove("hidden");
  } else {
    syncControls.classList.add("hidden");
    connectBtn.classList.remove("hidden");
  }
}

function wireAccordion(toggleId, panelId) {
  const toggleBtn = document.getElementById(toggleId);
  const panel = document.getElementById(panelId);
  if (!toggleBtn || !panel) return;

  toggleBtn.addEventListener("click", () => {
    const isExpanded = toggleBtn.getAttribute("aria-expanded") === "true";
    const next = !isExpanded;
    toggleBtn.setAttribute("aria-expanded", String(next));
    panel.classList.toggle("hidden", !next);
  });
}

function flashButtonDone(btn, originalHtml) {
  btn.classList.add("is-done");
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="square" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>`;
  setTimeout(() => {
    btn.classList.remove("is-done");
    btn.innerHTML = originalHtml;
  }, 1800);
}

function wireDataControls() {
  wireAccordion("export-row-toggle", "export-row-panel");
  wireAccordion("import-row-toggle", "import-row-panel");

  document.getElementById("export-csv-btn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const res = await window.ArchiveExporter.exportYamtrackCsv();
      showInlineFeedback("export-feedback", `Exported ${res.count || 0}`);
    } catch {
      showInlineFeedback("export-feedback", "Export failed", { isError: true, durationMs: 3500 });
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("export-json-btn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const res = await window.ArchiveExporter.exportArchiveJson();
      showInlineFeedback("export-feedback", `Exported ${res.count || 0}`);
    } catch {
      showInlineFeedback("export-feedback", "Export failed", { isError: true, durationMs: 3500 });
    } finally {
      btn.disabled = false;
    }
  });

  const fileInput = document.getElementById("import-file-input");
  const triggerBtn = document.getElementById("import-trigger-btn");
  triggerBtn?.addEventListener("click", () => {
    fileInput?.click();
  });

  fileInput?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lowerName = file.name.toLowerCase();

    if (triggerBtn) triggerBtn.disabled = true;
    showInlineFeedback("import-feedback", "Importing...", { durationMs: 0 });

    try {
      if (lowerName.endsWith(".json")) {
        const text = await file.text();
        const backupObj = JSON.parse(text);
        const res = await window.ArchiveAPI.restoreDatabaseBackup(backupObj, "smart");
        if (!res.ok) {
          showInlineFeedback("import-feedback", res.error || "Import failed", { isError: true, durationMs: 4000 });
        } else {
          const total = res.counts?.items || 0;
          showInlineFeedback("import-feedback", `Imported ${total} ${total === 1 ? "item" : "items"}`, { durationMs: 4000 });
        }
        return;
      }

      if (lowerName.endsWith(".csv")) {
        const text = await file.text();
        const parsed = window.ArchiveParsers.parseCsv(text, "auto", file.name);
        if (!parsed.items.length) {
          showInlineFeedback("import-feedback", "No items found", { isError: true, durationMs: 4000 });
          return;
        }
        const res = await window.ArchiveImporter.runImport({
          incomingItems: parsed.items,
          sourceLabel: parsed.format.toUpperCase(),
          mode: "smart",
          resolveMetadata: true,
        });
        if (!res.ok) {
          showInlineFeedback("import-feedback", res.error || "Import failed", { isError: true, durationMs: 4000 });
        } else {
          const changed = (res.newCount || 0) + (res.updatedCount || 0);
          const msg = changed > 0
            ? `Imported ${changed} ${changed === 1 ? "item" : "items"}`
            : "Up to date";
          showInlineFeedback("import-feedback", msg, { durationMs: 4000 });
        }
        return;
      }

      showInlineFeedback("import-feedback", "Use CSV or JSON", { isError: true, durationMs: 4000 });
    } catch {
      showInlineFeedback("import-feedback", "Import failed", { isError: true, durationMs: 4000 });
    } finally {
      if (triggerBtn) triggerBtn.disabled = false;
      e.target.value = "";
    }
  });
}

function wireSimklControls() {
  const pullBtn = document.getElementById("simkl-pull-btn");
  const pushBtn = document.getElementById("simkl-push-btn");
  const pullHtml = pullBtn?.innerHTML || "";
  const pushHtml = pushBtn?.innerHTML || "";
  let busy = false;

  const setBusy = (activeBtn, state) => {
    busy = state;
    if (pullBtn) pullBtn.disabled = state;
    if (pushBtn) pushBtn.disabled = state;
    activeBtn?.classList.toggle("is-syncing", state);
    if (activeBtn) activeBtn.setAttribute("aria-busy", String(state));
  };

  pullBtn?.addEventListener("click", async () => {
    if (busy) return;
    setBusy(pullBtn, true);
    try {
      const res = await window.ArchiveImporter.pullSimkl({ silent: false });
      setBusy(pullBtn, false);
      if (!res.ok) {
        showInlineFeedback("simkl-feedback", "Pull failed", { isError: true, durationMs: 3000 });
        return;
      }
      flashButtonDone(pullBtn, pullHtml);
      showInlineFeedback("simkl-feedback", res.up_to_date ? "Up to date" : "Synced", { durationMs: 2000 });
      renderSimklState();
    } catch {
      setBusy(pullBtn, false);
      showInlineFeedback("simkl-feedback", "Pull failed", { isError: true, durationMs: 3000 });
    }
  });

  pushBtn?.addEventListener("click", async () => {
    if (busy) return;
    setBusy(pushBtn, true);
    try {
      const res = await window.ArchiveImporter.pushSimkl();
      setBusy(pushBtn, false);
      if (!res.ok) {
        showInlineFeedback("simkl-feedback", "Push failed", { isError: true, durationMs: 3000 });
        return;
      }
      flashButtonDone(pushBtn, pushHtml);
      showInlineFeedback("simkl-feedback", "Synced", { durationMs: 2000 });
      renderSimklState();
    } catch {
      setBusy(pushBtn, false);
      showInlineFeedback("simkl-feedback", "Push failed", { isError: true, durationMs: 3000 });
    }
  });
}

window.addEventListener("DOMContentLoaded", async () => {
  const user = await window.ArchiveAuth.requireAuth();
  if (user) {
    window.__archiveUserId = user.id || user.uid || null;
  }
  ArchiveUI.mount("profile");
  renderIdentity(user);
  captureSimklHash();
  wireDataControls();
  wireSimklControls();
  renderSimklState();

  document.getElementById("profile-signin-btn")?.addEventListener("click", async () => {
    const res = await window.ArchiveAuth.signInWithGoogle();
    if (res?.ok && res.user) {
      window.__archiveUserId = res.user.id || res.user.uid || null;
      renderIdentity(res.user);
      await window.ArchiveAPI?.syncWithDrive?.().catch(() => {});
      renderSimklState();
    }
  });

  document.getElementById("sign-out-btn")?.addEventListener("click", () => window.ArchiveAuth.signOut());
  window.addEventListener("archive:data-synced", renderSimklState);
});
