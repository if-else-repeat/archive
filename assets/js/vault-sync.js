// ============================================================
// ARCHIVE: Durable Two-Priority Google Drive Vault Engine
// Priority 1: Immediate user actions (uploads, deletes, metadata)
// Priority 2: Slow background archiver (1 item / 5s when idle)
// Zero manual buttons. All work persists in IndexedDB vault_queue.
// ============================================================

window.ArchiveVault = (function () {
  const MAX_ATTEMPTS = 6;
  const P2_INTERVAL_MS = 5000;
  const P2_BATCH_FLUSH_COUNT = 5;
  const P2_IDLE_FLUSH_MS = 15000;
  const P1_DB_DEBOUNCE_MS = 1500;
  const USER_BUSY_WINDOW_MS = 3000;

  let isRunningP1 = false;
  let isRunningP2 = false;
  let p1Scheduled = false;
  let p2Timer = null;
  let p2IdleHandle = null;
  let p2FlushTimer = null;
  let p1DbTimer = null;
  let p2ArchivedSinceFlush = 0;
  let lastUserActivityMs = 0;
  let booted = false;

  const objectUrlCache = new Map(); // attachmentId -> objectURL
  const inflightLoads = new Map();  // attachmentId -> Promise<string|null>

  function makeJobId(prefix = "job") {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `${prefix}_${crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function formatFileSize(bytes) {
    const n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return "0 B";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function fileTypeBadge(mime = "", name = "") {
    const m = String(mime || "").toLowerCase();
    const ext = String(name || "").includes(".")
      ? String(name).split(".").pop().trim().toUpperCase()
      : "";
    if (m.startsWith("image/")) return ext || "IMG";
    if (m === "application/pdf" || ext === "PDF") return "PDF";
    if (m === "text/markdown" || ext === "MD") return "MD";
    if (m.startsWith("text/") || ext === "TXT") return ext || "TXT";
    if (m.startsWith("audio/")) return ext || "AUDIO";
    if (m.startsWith("video/")) return ext || "VIDEO";
    if (ext && ext.length <= 5) return ext;
    return "FILE";
  }

  function isImageAttachment(att) {
    const mime = String(att?.mime || "").toLowerCase();
    if (mime.startsWith("image/")) return true;
    const name = String(att?.name || "").toLowerCase();
    return /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(name);
  }

  function mimeToExt(mime = "", fallbackUrl = "") {
    const m = String(mime || "").split(";")[0].trim().toLowerCase();
    if (m === "image/webp") return "webp";
    if (m === "image/png") return "png";
    if (m === "image/gif") return "gif";
    if (m === "image/avif") return "avif";
    if (m === "image/jpeg" || m === "image/jpg") return "jpg";
    const match = String(fallbackUrl || "").match(/\.(webp|png|gif|jpe?g)(\?|$)/i);
    if (match) return match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
    return "jpg";
  }

  function timestampedScreenshotName() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `screenshot-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.png`;
  }

  function extractPastedImages(clipboardEvent) {
    const dt = clipboardEvent?.clipboardData;
    if (!dt) return [];
    const files = [];
    if (dt.items && dt.items.length) {
      for (const item of dt.items) {
        if (item.kind === "file" && item.type && item.type.startsWith("image/")) {
          const raw = item.getAsFile();
          if (raw) {
            const name = raw.name && raw.name !== "image.png" ? raw.name : timestampedScreenshotName();
            const file = new File([raw], name, { type: raw.type || "image/png" });
            files.push(file);
          }
        }
      }
    } else if (dt.files && dt.files.length) {
      for (const f of dt.files) {
        if (f.type && f.type.startsWith("image/")) {
          files.push(f);
        }
      }
    }
    return files;
  }

  function isRetryableError(err) {
    const status = Number(err?.status || 0);
    if (status === 403 || status === 429 || status >= 500) return true;
    if (err?.code === "OFFLINE") return true;
    return false;
  }

  function backoffDelayMs(attempts) {
    const exp = Math.pow(2, Math.max(1, attempts)) * 1000;
    const jitter = Math.random() * 1000;
    return Math.min(exp + jitter, 64000);
  }

  function isUserBusy() {
    if (Date.now() - lastUserActivityMs < USER_BUSY_WINDOW_MS) return true;
    if (typeof document !== "undefined") {
      const addModal = document.getElementById("add-modal");
      if (addModal && !addModal.classList.contains("hidden")) return true;
      const editSheet = document.getElementById("edit-sheet");
      if (editSheet && editSheet.classList.contains("open")) return true;
      const thoughtSheet = document.getElementById("thought-sheet");
      if (thoughtSheet && thoughtSheet.classList.contains("open")) return true;
      const active = document.activeElement;
      const tag = active?.tagName?.toLowerCase() || "";
      if (tag === "input" || tag === "textarea" || active?.isContentEditable) return true;
    }
    return false;
  }

  function canSyncNow() {
    if (typeof navigator !== "undefined" && !navigator.onLine) return false;
    return Boolean(window.ArchiveDrive?.hasToken?.());
  }

  function canRunP2Now() {
    if (!canSyncNow()) return false;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return false;
    if (isUserBusy()) return false;
    return true;
  }

  function buildItemMetadataObject(item, logs = []) {
    const itemLogs = (logs || []).filter((l) => l.item_id === item.id);
    return {
      version: 1,
      updated_at: new Date().toISOString(),
      id: item.id,
      title: item.title,
      original_title: item.original_title || null,
      media_type: item.media_type,
      category: item.category,
      year: item.year || null,
      release_date: item.release_date || null,
      status: item.status,
      score: item.score ?? null,
      progress: item.progress || 0,
      total_units: item.total_units ?? null,
      unit_label: item.unit_label || null,
      repeats: item.repeats || 0,
      started_at: item.started_at || null,
      completed_at: item.completed_at || null,
      last_watched_at: item.last_watched_at || null,
      watched_dates: item.watched_dates || [],
      overview: item.overview || "",
      genres: item.genres || [],
      creators: item.creators || [],
      source: item.source || "manual",
      source_url: item.source_url || "",
      external_id: item.external_id || "",
      external_ids: item.external_ids || {},
      notes: item.notes || "",
      list_ids: item.list_ids || [],
      seasons: item.seasons || [],
      episode_notes: item.progress_map?.episode_notes || {},
      thoughts: itemLogs.map((l) => ({
        id: l.id,
        created_at: l.created_at,
        log_date: l.log_date || null,
        episode_no: l.episode_no ?? null,
        page_no: l.page_no ?? null,
        text: l.text ?? l.note ?? "",
        attachments: Array.isArray(l.attachments)
          ? l.attachments.map((a) => ({
              id: a.id,
              name: a.name,
              mime: a.mime,
              size: a.size,
              drive_file_id: a.drive_file_id || null,
            }))
          : [],
      })),
      drive: item.drive || null,
    };
  }

  function scheduleDebouncedMasterDbPush() {
    if (p1DbTimer) clearTimeout(p1DbTimer);
    p1DbTimer = setTimeout(() => {
      p1DbTimer = null;
      window.ArchiveAPI?.pushNow?.().catch(() => {});
    }, P1_DB_DEBOUNCE_MS);
  }

  function scheduleP2BatchFlush() {
    if (p2ArchivedSinceFlush >= P2_BATCH_FLUSH_COUNT) {
      if (p2FlushTimer) {
        clearTimeout(p2FlushTimer);
        p2FlushTimer = null;
      }
      p2ArchivedSinceFlush = 0;
      window.ArchiveAPI?.pushNow?.().catch(() => {});
      return;
    }
    if (p2FlushTimer) clearTimeout(p2FlushTimer);
    p2FlushTimer = setTimeout(() => {
      p2FlushTimer = null;
      if (p2ArchivedSinceFlush > 0) {
        p2ArchivedSinceFlush = 0;
        window.ArchiveAPI?.pushNow?.().catch(() => {});
      }
    }, P2_IDLE_FLUSH_MS);
  }

  async function enqueueJob({ priority = 1, type, item_id = null, payload = {} }) {
    if (!type || !window.ArchiveDrive?.putQueueJob) return null;

    // Coalesce duplicate metadata sync jobs for the same item
    if (type === "SYNC_ITEM_METADATA" && item_id) {
      const existing = await window.ArchiveDrive.getAllQueueJobs();
      const dup = existing.find((j) => j.type === "SYNC_ITEM_METADATA" && j.item_id === item_id);
      if (dup) {
        kick();
        return dup;
      }
    }
    if (type === "SYNC_MASTER_DB") {
      const existing = await window.ArchiveDrive.getAllQueueJobs();
      const dup = existing.find((j) => j.type === "SYNC_MASTER_DB");
      if (dup) {
        kick();
        return dup;
      }
    }

    const job = {
      id: makeJobId(type.toLowerCase()),
      priority: Number(priority) === 2 ? 2 : 1,
      type,
      item_id: item_id || null,
      payload: payload || {},
      attempts: 0,
      next_retry_at: 0,
      created_at: Date.now(),
    };
    await window.ArchiveDrive.putQueueJob(job);
    kick();
    return job;
  }

  async function ensureItemFolderAndPersist(item) {
    if (!item) return null;
    const folder = await window.ArchiveDrive.ensureEntryFolder(item);
    const nextDrive = {
      ...(item.drive || {}),
      folder_id: folder.folder_id,
      folder_name: folder.folder_name,
    };
    if (item.drive?.folder_id !== folder.folder_id || item.drive?.folder_name !== folder.folder_name) {
      await window.ArchiveAPI.updateItemDrivePointers(item.id, nextDrive);
    }
    return nextDrive;
  }

  async function syncItemMetadataFile(itemId) {
    const item = await window.ArchiveAPI.fetchItemById(itemId);
    if (!item) return;
    const driveState = await ensureItemFolderAndPersist(item);
    const logs = await window.ArchiveAPI.fetchLogs(itemId);
    const freshItem = { ...item, drive: driveState };
    const metaObj = buildItemMetadataObject(freshItem, logs);
    const metaFileId = await window.ArchiveDrive.upsertJsonInFolder(
      driveState.folder_id,
      "metadata.json",
      driveState.metadata_file_id || null,
      metaObj
    );
    const finalDrive = {
      ...driveState,
      metadata_file_id: metaFileId,
      archived_at: new Date().toISOString(),
    };
    await window.ArchiveAPI.updateItemDrivePointers(item.id, finalDrive);
    return finalDrive;
  }

  async function fetchPosterBlobSafe(posterUrl, itemId) {
    // Check file_blobs poster cache first
    const cached = await window.ArchiveDrive.getFileBlob(`poster_${itemId}`);
    if (cached?.blob) return cached.blob;

    if (!posterUrl || !/^https:\/\//i.test(posterUrl)) return null;
    const endpoint = window.ARCHIVE_CONFIG?.PROXY_IMAGE_ENDPOINT || "/api/proxy-image";
    try {
      const res = await fetch(`${endpoint}?url=${encodeURIComponent(posterUrl)}`);
      if (!res.ok) return null;
      const blob = await res.blob();
      if (!blob || !blob.size || !String(blob.type || "").startsWith("image/")) return null;
      return blob;
    } catch {
      return null;
    }
  }

  async function processPriority1Job(job) {
    if (job.type === "SYNC_MASTER_DB") {
      await window.ArchiveAPI.pushNow();
      return;
    }

    if (job.type === "DELETE_ATTACHMENT") {
      const fileId = job.payload?.drive_file_id;
      if (fileId) {
        await window.ArchiveDrive.trashFile(fileId);
      }
      if (job.payload?.attachment_id) {
        await window.ArchiveDrive.deleteFileBlob(job.payload.attachment_id);
      }
      return;
    }

    if (job.type === "SYNC_ITEM_METADATA") {
      if (!job.item_id) return;
      await syncItemMetadataFile(job.item_id);
      scheduleDebouncedMasterDbPush();
      return;
    }

    if (job.type === "UPLOAD_ATTACHMENT") {
      const { thought_id, attachment_id, name, mime } = job.payload || {};
      if (!job.item_id || !attachment_id) return;
      const item = await window.ArchiveAPI.fetchItemById(job.item_id);
      if (!item) return;

      const blobRecord = await window.ArchiveDrive.getFileBlob(attachment_id);
      if (!blobRecord?.blob) return; // local blob removed/deleted before upload

      const driveState = await ensureItemFolderAndPersist(item);
      const uploaded = await window.ArchiveDrive.uploadFileToFolder(
        blobRecord.blob,
        name || blobRecord.name || "attachment",
        driveState.folder_id,
        { mimeType: mime || blobRecord.mime || "" }
      );

      await window.ArchiveAPI.updateThoughtAttachment(thought_id, attachment_id, {
        drive_file_id: uploaded.id,
        sync_state: "synced",
      });

      await syncItemMetadataFile(job.item_id);
      scheduleDebouncedMasterDbPush();
      try {
        window.dispatchEvent(new CustomEvent("archive:thought-updated", { detail: { itemId: job.item_id, thoughtId: thought_id, attachmentId: attachment_id } }));
      } catch {}
    }
  }

  async function attemptSilentTokenRefresh() {
    if (typeof window.ArchiveAuth?.refreshDriveTokenSilently === "function") {
      try {
        return Boolean(await window.ArchiveAuth.refreshDriveTokenSilently());
      } catch {
        return false;
      }
    }
    return false;
  }

  async function runPriority1Drain() {
    if (isRunningP1 || !canSyncNow()) return;
    isRunningP1 = true;

    try {
      while (canSyncNow()) {
        const allJobs = await window.ArchiveDrive.getAllQueueJobs();
        const now = Date.now();
        const ready = allJobs
          .filter((j) => Number(j.priority) === 1 && (j.attempts || 0) < MAX_ATTEMPTS && (j.next_retry_at || 0) <= now)
          .sort((a, b) => (a.created_at || 0) - (b.created_at || 0));

        if (!ready.length) break;
        const job = ready[0];

        try {
          await processPriority1Job(job);
          await window.ArchiveDrive.deleteQueueJob(job.id);
        } catch (err) {
          if (err?.code === "NEEDS_REAUTH" || err?.status === 401) {
            const refreshed = await attemptSilentTokenRefresh();
            if (!refreshed) break;
            continue;
          }
          if (isRetryableError(err)) {
            const attempts = (job.attempts || 0) + 1;
            const nextRetryAt = Date.now() + backoffDelayMs(attempts);
            await window.ArchiveDrive.putQueueJob({ ...job, attempts, next_retry_at: nextRetryAt });
            if (err?.code === "OFFLINE") break;
            continue;
          }
          // Non-retryable failure: cap attempts so it stops spinning
          const attempts = (job.attempts || 0) + 1;
          await window.ArchiveDrive.putQueueJob({
            ...job,
            attempts: Math.max(attempts, MAX_ATTEMPTS),
            last_error: err?.message || "Upload failed",
          });
        }
      }
    } finally {
      isRunningP1 = false;
      schedulePriority2();
    }
  }

  async function hasPendingP1Jobs() {
    const all = await window.ArchiveDrive.getAllQueueJobs();
    return all.some((j) => Number(j.priority) === 1 && (j.attempts || 0) < MAX_ATTEMPTS);
  }

  async function archiveOneItemInBackground() {
    if (isRunningP2 || isRunningP1 || !canRunP2Now()) return;
    if (await hasPendingP1Jobs()) return;

    isRunningP2 = true;
    try {
      const items = await window.ArchiveAPI.fetchAllItems();
      const target = items.find((item) => {
        if (!item?.title) return false;
        const d = item.drive || {};
        const needsFolder = !d.folder_id;
        const needsMeta = !d.metadata_file_id;
        const needsPoster = Boolean(item.poster_url && /^https:\/\//i.test(item.poster_url) && !d.poster_file_id);
        return needsFolder || needsMeta || needsPoster;
      });
      if (!target) return;

      // Double-check user didn't start typing or queue a P1 job
      if (!canRunP2Now() || (await hasPendingP1Jobs())) return;

      let driveState = await ensureItemFolderAndPersist(target);

      // Upload/update human-readable metadata.json
      if (!driveState.metadata_file_id) {
        const logs = await window.ArchiveAPI.fetchLogs(target.id);
        const metaObj = buildItemMetadataObject({ ...target, drive: driveState }, logs);
        const metaFileId = await window.ArchiveDrive.upsertJsonInFolder(
          driveState.folder_id,
          "metadata.json",
          null,
          metaObj
        );
        driveState = {
          ...driveState,
          metadata_file_id: metaFileId,
          archived_at: new Date().toISOString(),
        };
        await window.ArchiveAPI.updateItemDrivePointers(target.id, driveState);
      }

      // Fetch and archive poster copy via CORS-safe proxy
      if (target.poster_url && /^https:\/\//i.test(target.poster_url) && !driveState.poster_file_id) {
        const posterBlob = await fetchPosterBlobSafe(target.poster_url, target.id);
        if (posterBlob) {
          const ext = mimeToExt(posterBlob.type, target.poster_url);
          const posterName = `poster.${ext}`;
          const uploaded = await window.ArchiveDrive.uploadFileToFolder(
            posterBlob,
            posterName,
            driveState.folder_id,
            { mimeType: posterBlob.type || "image/jpeg" }
          );
          await window.ArchiveDrive.putFileBlob({
            id: `poster_${target.id}`,
            blob: posterBlob,
            mime: posterBlob.type || "image/jpeg",
            name: posterName,
            size: posterBlob.size,
            updated_at: Date.now(),
          });
          driveState = {
            ...driveState,
            poster_file_id: uploaded.id,
            archived_at: new Date().toISOString(),
          };
          await window.ArchiveAPI.updateItemDrivePointers(target.id, driveState);
        } else {
          // Mark attempt timestamp so an unreachable poster does not stall the archiver forever
          driveState = {
            ...driveState,
            poster_file_id: "unavailable",
            archived_at: new Date().toISOString(),
          };
          await window.ArchiveAPI.updateItemDrivePointers(target.id, driveState);
        }
      }

      p2ArchivedSinceFlush += 1;
      scheduleP2BatchFlush();
    } catch (err) {
      if (err?.code === "NEEDS_REAUTH" || err?.status === 401) {
        await attemptSilentTokenRefresh();
      } else if (isRetryableError(err)) {
        // Pause P2 briefly with exponential jitter on rate limits
        const delay = backoffDelayMs(2);
        if (p2Timer) clearTimeout(p2Timer);
        p2Timer = setTimeout(() => {
          p2Timer = null;
          schedulePriority2();
        }, delay);
        return;
      }
    } finally {
      isRunningP2 = false;
      schedulePriority2();
    }
  }

  function schedulePriority2() {
    if (p2Timer || !canSyncNow()) return;
    p2Timer = setTimeout(() => {
      p2Timer = null;
      if (!canRunP2Now()) {
        schedulePriority2();
        return;
      }
      const run = () => {
        p2IdleHandle = null;
        archiveOneItemInBackground().catch(() => {});
      };
      if (typeof requestIdleCallback === "function") {
        p2IdleHandle = requestIdleCallback(run, { timeout: 2500 });
      } else {
        run();
      }
    }, P2_INTERVAL_MS);
  }

  function kick() {
    if (!canSyncNow()) return;
    if (!p1Scheduled) {
      p1Scheduled = true;
      setTimeout(() => {
        p1Scheduled = false;
        runPriority1Drain().catch(() => {});
      }, 60);
    }
    schedulePriority2();
  }

  async function resetRetryBackoffOnReconnect() {
    const jobs = await window.ArchiveDrive.getAllQueueJobs();
    for (const job of jobs) {
      if ((job.next_retry_at || 0) > 0 || (job.attempts || 0) >= MAX_ATTEMPTS) {
        await window.ArchiveDrive.putQueueJob({ ...job, next_retry_at: 0, attempts: 0 });
      }
    }
    kick();
  }

  // ---------------- Cross-Device Private File Loading ----------------
  async function loadAttachmentObjectUrl(att) {
    if (!att?.id) return null;
    if (objectUrlCache.has(att.id)) return objectUrlCache.get(att.id);
    if (inflightLoads.has(att.id)) return inflightLoads.get(att.id);

    const p = (async () => {
      try {
        // 1. Check local IndexedDB file_blobs (0ms offline-first)
        const cached = await window.ArchiveDrive.getFileBlob(att.id);
        if (cached?.blob) {
          const url = URL.createObjectURL(cached.blob);
          objectUrlCache.set(att.id, url);
          return url;
        }

        // 2. Fallback: fetch privately from Google Drive via OAuth Bearer token
        if (att.drive_file_id && canSyncNow()) {
          const blob = await window.ArchiveDrive.downloadFileBlob(att.drive_file_id);
          if (blob) {
            await window.ArchiveDrive.putFileBlob({
              id: att.id,
              blob,
              mime: att.mime || blob.type || "application/octet-stream",
              name: att.name || att.id,
              size: Number(att.size || blob.size || 0),
              updated_at: Date.now(),
            });
            const url = URL.createObjectURL(blob);
            objectUrlCache.set(att.id, url);
            return url;
          }
        }
        return null;
      } catch {
        return null;
      } finally {
        inflightLoads.delete(att.id);
      }
    })();

    inflightLoads.set(att.id, p);
    return p;
  }

  function revokeAttachmentUrls(keepIds = null) {
    const keepSet = keepIds ? new Set(keepIds) : null;
    for (const [id, url] of objectUrlCache.entries()) {
      if (!keepSet || !keepSet.has(id)) {
        try { URL.revokeObjectURL(url); } catch {}
        objectUrlCache.delete(id);
      }
    }
  }

  async function hydrateAttachmentsIn(container = document) {
    if (!container?.querySelectorAll) return;
    const nodes = container.querySelectorAll("[data-att-id]");
    const seen = new Set();
    nodes.forEach((el) => {
      const id = el.dataset.attId;
      if (!id) return;
      seen.add(id);
      const driveFileId = el.dataset.attDriveId || "";
      const mime = el.dataset.attMime || "";
      const name = el.dataset.attName || "";
      const size = Number(el.dataset.attSize || 0);

      loadAttachmentObjectUrl({ id, drive_file_id: driveFileId, mime, name, size }).then((url) => {
        if (!url) return;
        if (el.tagName === "IMG") {
          if (el.src !== url) el.src = url;
          el.classList.remove("is-loading");
        } else if (el.tagName === "A") {
          el.href = url;
        }
      });
    });
  }

  function boot() {
    if (booted || typeof window === "undefined") return;
    booted = true;

    const markActivity = () => { lastUserActivityMs = Date.now(); };
    document.addEventListener("input", markActivity, { passive: true });
    document.addEventListener("keydown", markActivity, { passive: true });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") kick();
    });
    window.addEventListener("online", () => {
      resetRetryBackoffOnReconnect().catch(() => {});
    });
    window.addEventListener("archive:data-synced", () => {
      kick();
    });
    window.addEventListener("beforeunload", () => {
      if (p2IdleHandle && typeof cancelIdleCallback === "function") {
        cancelIdleCallback(p2IdleHandle);
      }
      revokeAttachmentUrls(null);
    });

    setTimeout(() => kick(), 600);
  }

  boot();

  return {
    MAX_ATTEMPTS,
    P2_INTERVAL_MS,
    formatFileSize,
    fileTypeBadge,
    isImageAttachment,
    mimeToExt,
    extractPastedImages,
    timestampedScreenshotName,
    buildItemMetadataObject,
    isRetryableError,
    backoffDelayMs,
    enqueueJob,
    runPriority1Drain,
    archiveOneItemInBackground,
    loadAttachmentObjectUrl,
    hydrateAttachmentsIn,
    revokeAttachmentUrls,
    kick,
  };
})();
