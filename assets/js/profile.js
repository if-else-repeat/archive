// ============================================================
// ARCHIVE — Profile
// Who you are, Drive sync controls, custom lists, recent activity.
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
