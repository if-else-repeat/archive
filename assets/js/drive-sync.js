// ============================================================
// ARCHIVE — Google Drive Vault Engine (REST API v3, drive.file)
// Manages Archive_Data/database.json and Archive_Data/posters/
// with IndexedDB Blob caching in posters_cache.
// ============================================================

window.ArchiveDrive = (function () {
  const DRIVE_API = "https://www.googleapis.com/drive/v3";
  const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3";
  const VAULT_IDS_KEY = "archive_drive_vault_ids_v1";

  const ROOT_FOLDER_NAME = "Archive_Data";
  const POSTERS_FOLDER_NAME = "posters";
  const DB_FILE_NAME = "database.json";

  const FOLDER_MIME = "application/vnd.google-apps.folder";
  const JSON_MIME = "application/json";

  function makeError(code, message, status = 0) {
    const err = new Error(message || code);
    err.code = code;
    err.status = status;
    return err;
  }

  function getToken() {
    return window.ArchiveAuth?.getDriveToken?.() || null;
  }

  function requireToken() {
    const token = getToken();
    if (!token) {
      throw makeError("NEEDS_REAUTH", "Google Drive session expired. Reconnect Drive to sync.", 401);
    }
    return token;
  }

  function readCachedIds() {
    try {
      const raw = localStorage.getItem(VAULT_IDS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function writeCachedIds(ids) {
    try {
      localStorage.setItem(VAULT_IDS_KEY, JSON.stringify(ids));
    } catch {
      // ignore quota/storage errors
    }
  }

  function clearCachedIds() {
    try {
      localStorage.removeItem(VAULT_IDS_KEY);
    } catch {
      // ignore
    }
  }

  async function driveFetch(url, options = {}) {
    const token = requireToken();
    const headers = new Headers(options.headers || {});
    headers.set("Authorization", `Bearer ${token}`);

    let res;
    try {
      res = await fetch(url, { ...options, headers });
    } catch (networkErr) {
      throw makeError("OFFLINE", networkErr?.message || "Network unavailable.", 0);
    }

    if (res.status === 401) {
      window.ArchiveAuth?.clearDriveToken?.();
      throw makeError("NEEDS_REAUTH", "Google Drive token expired. Reconnect Drive to sync.", 401);
    }
    return res;
  }

  function escapeQueryValue(str) {
    return String(str || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  }

  async function findItem(name, mimeType, parentId = null) {
    const parts = [
      `name = '${escapeQueryValue(name)}'`,
      `mimeType = '${mimeType}'`,
      "trashed = false",
    ];
    if (parentId) parts.push(`'${escapeQueryValue(parentId)}' in parents`);
    const q = encodeURIComponent(parts.join(" and "));
    const res = await driveFetch(`${DRIVE_API}/files?q=${q}&fields=files(id,name,mimeType,modifiedTime)&spaces=drive&pageSize=10`);
    if (!res.ok) throw makeError("DRIVE_ERROR", `Drive lookup failed (${res.status}).`, res.status);
    const data = await res.json();
    return data?.files?.[0] || null;
  }

  async function verifyFileExists(fileId) {
    if (!fileId) return false;
    try {
      const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,trashed`);
      if (res.status === 404) return false;
      if (!res.ok) return false;
      const meta = await res.json();
      return Boolean(meta?.id) && !meta.trashed;
    } catch (err) {
      if (err.code === "NEEDS_REAUTH" || err.code === "OFFLINE") throw err;
      return false;
    }
  }

  async function createFolder(name, parentId = null) {
    const body = { name, mimeType: FOLDER_MIME };
    if (parentId) body.parents = [parentId];
    const res = await driveFetch(`${DRIVE_API}/files?fields=id,name`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to create Drive folder ${name} (${res.status}).`, res.status);
    return await res.json();
  }

  async function createJsonFile(name, parentId, initialObj) {
    const boundary = `archive_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const metadata = { name, mimeType: JSON_MIME, parents: [parentId] };
    const content = JSON.stringify(initialObj);
    const multipart =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${content}\r\n` +
      `--${boundary}--`;

    const res = await driveFetch(`${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,name`, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body: multipart,
    });
    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to create ${name} (${res.status}).`, res.status);
    return await res.json();
  }

  let vaultPromise = null;

  async function ensureVault({ forceRefresh = false } = {}) {
    if (vaultPromise && !forceRefresh) return vaultPromise;

    vaultPromise = (async () => {
      let cached = forceRefresh ? {} : readCachedIds();
      let folderId = cached.folderId || null;
      let postersFolderId = cached.postersFolderId || null;
      let dbFileId = cached.dbFileId || null;
      let created = false;

      if (!folderId || !(await verifyFileExists(folderId))) {
        const existingRoot = await findItem(ROOT_FOLDER_NAME, FOLDER_MIME);
        if (existingRoot) {
          folderId = existingRoot.id;
        } else {
          const createdRoot = await createFolder(ROOT_FOLDER_NAME);
          folderId = createdRoot.id;
          postersFolderId = null;
          dbFileId = null;
          created = true;
        }
      }

      if (!postersFolderId || !(await verifyFileExists(postersFolderId))) {
        const existingPosters = await findItem(POSTERS_FOLDER_NAME, FOLDER_MIME, folderId);
        if (existingPosters) {
          postersFolderId = existingPosters.id;
        } else {
          const createdPosters = await createFolder(POSTERS_FOLDER_NAME, folderId);
          postersFolderId = createdPosters.id;
        }
      }

      if (!dbFileId || !(await verifyFileExists(dbFileId))) {
        const existingDb = await findItem(DB_FILE_NAME, JSON_MIME, folderId);
        if (existingDb) {
          dbFileId = existingDb.id;
        } else {
          const emptyDb = {
            version: 1,
            updated_at: new Date().toISOString(),
            items: [],
            lists: [],
            history: [],
            integrations: {},
          };
          const createdDb = await createJsonFile(DB_FILE_NAME, folderId, emptyDb);
          dbFileId = createdDb.id;
          created = true;
        }
      }

      const ids = { folderId, postersFolderId, dbFileId };
      writeCachedIds(ids);
      return { ...ids, created };
    })().catch((err) => {
      vaultPromise = null;
      throw err;
    });

    return vaultPromise;
  }

  async function pullDatabase() {
    const vault = await ensureVault();
    if (vault.created) return null;

    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(vault.dbFileId)}?alt=media`);
    if (res.status === 404) {
      const refreshed = await ensureVault({ forceRefresh: true });
      if (refreshed.created) return null;
      return await pullDatabase();
    }
    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to download database.json (${res.status}).`, res.status);

    const text = await res.text();
    if (!text || !text.trim()) return null;
    try {
      const parsed = JSON.parse(text);
      return {
        version: Number(parsed?.version) || 1,
        updated_at: parsed?.updated_at || new Date(0).toISOString(),
        items: Array.isArray(parsed?.items) ? parsed.items : [],
        lists: Array.isArray(parsed?.lists) ? parsed.lists : [],
        history: Array.isArray(parsed?.history) ? parsed.history : [],
        integrations: (parsed?.integrations && typeof parsed.integrations === "object") ? parsed.integrations : {},
      };
    } catch {
      console.warn("[ArchiveDrive] database.json was malformed; treating as empty.");
      return null;
    }
  }

  async function pushDatabase(dbObject) {
    const vault = await ensureVault();
    const payload = JSON.stringify({
      version: 1,
      updated_at: new Date().toISOString(),
      items: Array.isArray(dbObject?.items) ? dbObject.items : [],
      lists: Array.isArray(dbObject?.lists) ? dbObject.lists : [],
      history: Array.isArray(dbObject?.history) ? dbObject.history : [],
      integrations: (dbObject?.integrations && typeof dbObject.integrations === "object") ? dbObject.integrations : {},
    });

    const res = await driveFetch(`${DRIVE_UPLOAD}/files/${encodeURIComponent(vault.dbFileId)}?uploadType=media`, {
      method: "PATCH",
      headers: { "Content-Type": JSON_MIME },
      body: payload,
    });

    if (res.status === 404) {
      clearCachedIds();
      vaultPromise = null;
      const refreshed = await ensureVault({ forceRefresh: true });
      const retryRes = await driveFetch(`${DRIVE_UPLOAD}/files/${encodeURIComponent(refreshed.dbFileId)}?uploadType=media`, {
        method: "PATCH",
        headers: { "Content-Type": JSON_MIME },
        body: payload,
      });
      if (!retryRes.ok) {
        throw makeError("DRIVE_ERROR", `Failed to push database.json (${retryRes.status}).`, retryRes.status);
      }
      return await retryRes.json();
    }

    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to push database.json (${res.status}).`, res.status);
    return await res.json();
  }

  async function uploadPoster(blob, filename = `poster-${Date.now()}.webp`) {
    const vault = await ensureVault();
    const safeName = String(filename || `poster-${Date.now()}.webp`).replace(/[^a-zA-Z0-9._-]/g, "_");
    const mimeType = blob?.type || "image/webp";
    const metadata = { name: safeName, parents: [vault.postersFolderId], mimeType };

    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
    form.append("file", blob, safeName);

    const res = await driveFetch(`${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,name`, {
      method: "POST",
      body: form,
    });
    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to upload poster (${res.status}).`, res.status);
    const data = await res.json();
    return { fileId: data.id, filename: data.name || safeName };
  }

  async function downloadPosterBlob(fileId) {
    if (!fileId) return null;
    const cached = await getCachedPosterBlob(fileId);
    if (cached) return cached;

    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`);
    if (res.status === 404) return null;
    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to download poster (${res.status}).`, res.status);
    const blob = await res.blob();
    await putCachedPosterBlob(fileId, blob);
    return blob;
  }

  async function deletePoster(fileId) {
    if (!fileId) return false;
    try {
      const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
        method: "DELETE",
      });
      await deleteCachedPosterBlob(fileId);
      return res.ok || res.status === 404;
    } catch (err) {
      if (err.code === "NEEDS_REAUTH") throw err;
      return false;
    }
  }

  // ---------------- IndexedDB posters_cache helpers ----------------
  const DB_NAME = "archive_local_db";
  const DB_VERSION = 2;
  const POSTERS_STORE = "posters_cache";

  function openPosterDb() {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("items")) db.createObjectStore("items", { keyPath: "id" });
          if (!db.objectStoreNames.contains("item_logs")) db.createObjectStore("item_logs", { keyPath: "id" });
          if (!db.objectStoreNames.contains("lists")) db.createObjectStore("lists", { keyPath: "id" });
          if (!db.objectStoreNames.contains("history")) db.createObjectStore("history", { keyPath: "id" });
          if (!db.objectStoreNames.contains(POSTERS_STORE)) db.createObjectStore(POSTERS_STORE, { keyPath: "fileId" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function getCachedPosterBlob(fileId) {
    if (!fileId) return null;
    const db = await openPosterDb();
    if (!db || !db.objectStoreNames.contains(POSTERS_STORE)) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(POSTERS_STORE, "readonly");
        const req = tx.objectStore(POSTERS_STORE).get(fileId);
        req.onsuccess = () => resolve(req.result?.blob || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function putCachedPosterBlob(fileId, blob) {
    if (!fileId || !blob) return false;
    const db = await openPosterDb();
    if (!db || !db.objectStoreNames.contains(POSTERS_STORE)) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(POSTERS_STORE, "readwrite");
        const req = tx.objectStore(POSTERS_STORE).put({ fileId, blob, updated_at: Date.now() });
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function deleteCachedPosterBlob(fileId) {
    if (!fileId) return false;
    const db = await openPosterDb();
    if (!db || !db.objectStoreNames.contains(POSTERS_STORE)) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(POSTERS_STORE, "readwrite");
        const req = tx.objectStore(POSTERS_STORE).delete(fileId);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  // ---------------- WebP image compression helper ----------------
  async function compressToWebP(sourceBlob, maxWidth = 600, quality = 0.82) {
    if (!sourceBlob) throw new Error("No image blob provided.");
    if (typeof document === "undefined") return sourceBlob;

    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(sourceBlob);
      const img = new Image();
      img.onload = () => {
        try {
          URL.revokeObjectURL(objectUrl);
          const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
          const width = Math.max(1, Math.round(img.naturalWidth * scale));
          const height = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob(
            (outBlob) => {
              if (outBlob) resolve(outBlob);
              else resolve(sourceBlob);
            },
            "image/webp",
            quality
          );
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = (err) => {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      };
      img.src = objectUrl;
    });
  }

  return {
    ROOT_FOLDER_NAME,
    POSTERS_FOLDER_NAME,
    DB_FILE_NAME,
    ensureVault,
    pullDatabase,
    pushDatabase,
    uploadPoster,
    downloadPosterBlob,
    deletePoster,
    getCachedPosterBlob,
    putCachedPosterBlob,
    deleteCachedPosterBlob,
    compressToWebP,
    clearCachedIds,
    hasToken: () => Boolean(getToken()),
  };
})();
