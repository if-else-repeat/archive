// ============================================================
// ARCHIVE: Google Drive Vault Engine (REST API v3, drive.file)
// Manages human-browsable Archive/<Category>/<Title (Year)>/
// hierarchy with Archive/database.json as the fast master index,
// multipart + resumable uploads, safe legacy migration, and
// IndexedDB v3 stores (file_blobs, vault_queue, posters_cache).
// ============================================================

window.ArchiveDrive = (function () {
  const DRIVE_API = "https://www.googleapis.com/drive/v3";
  const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3";
  const VAULT_IDS_KEY = "archive_drive_vault_ids_v2";
  const LEGACY_VAULT_IDS_KEY = "archive_drive_vault_ids_v1";

  const ROOT_FOLDER_NAME = "Archive";
  const LEGACY_ROOT_FOLDER_NAME = "Archive_Data";
  const POSTERS_FOLDER_NAME = "posters";
  const DB_FILE_NAME = "database.json";

  const FOLDER_MIME = "application/vnd.google-apps.folder";
  const JSON_MIME = "application/json";
  const MULTIPART_MAX_BYTES = 5 * 1024 * 1024; // 5 MB threshold
  const RESUMABLE_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB (multiple of 256 KB)

  const DB_NAME = "archive_local_db";
  const DB_VERSION = 3;
  const POSTERS_STORE = "posters_cache";
  const FILE_BLOBS_STORE = "file_blobs";
  const VAULT_QUEUE_STORE = "vault_queue";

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
      throw makeError("NEEDS_REAUTH", "Drive token unavailable", 401);
    }
    return token;
  }

  function readCachedIds() {
    try {
      const raw = localStorage.getItem(VAULT_IDS_KEY);
      if (raw) return JSON.parse(raw);
      return {};
    } catch {
      return {};
    }
  }

  function writeCachedIds(ids) {
    try {
      localStorage.setItem(VAULT_IDS_KEY, JSON.stringify(ids || {}));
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

  function sanitizeFolderName(title, year = "") {
    const cleanTitle = String(title || "Untitled")
      .replace(/[\/\\:*?"<>|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const yrMatch = String(year || "").match(/\b(19|20)\d{2}\b/);
    const suffix = yrMatch ? ` (${yrMatch[0]})` : "";
    const maxTitleLen = Math.max(10, 100 - suffix.length);
    const trimmedTitle = cleanTitle.length > maxTitleLen
      ? cleanTitle.slice(0, maxTitleLen).trim()
      : cleanTitle;
    return `${trimmedTitle || "Untitled"}${suffix}`.slice(0, 100).trim();
  }

  function sanitizeFileName(name, fallback = "file") {
    const raw = String(name || fallback)
      .replace(/[\/\\:*?"<>|]/g, "_")
      .replace(/\s+/g, " ")
      .trim();
    return (raw || fallback).slice(0, 180);
  }

  function categoryFolderLabel(categoryOrType) {
    const raw = String(categoryOrType || "").trim().toLowerCase();
    const cat = window.ArchiveConfigHelpers?.categoryFor?.(raw)
      || window.ArchiveConfigHelpers?.categoryForMediaType?.(raw);
    if (cat?.label) return cat.label;
    const map = {
      movie: "Movies",
      movies: "Movies",
      tv: "TV Shows",
      "tv-shows": "TV Shows",
      anime: "Anime",
      book: "Books",
      books: "Books",
      manga: "Manga",
      comic: "Comics",
      comics: "Comics",
      game: "Games",
      games: "Games",
      boardgame: "Board Games",
      boardgames: "Board Games",
      video: "YouTube",
      youtube: "YouTube",
      youtube_short: "YouTube",
      article: "Articles",
      articles: "Articles",
      music: "Music",
      podcast: "Podcasts",
      podcasts: "Podcasts",
    };
    return map[raw] || "Other";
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
      throw makeError("NEEDS_REAUTH", "Drive token expired", 401);
    }
    return res;
  }

  function escapeQueryValue(str) {
    return String(str || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  }

  async function findItem(name, mimeType, parentId = null, spaces = "drive") {
    const parts = [
      `name = '${escapeQueryValue(name)}'`,
      `mimeType = '${mimeType}'`,
      "trashed = false",
    ];
    if (parentId) {
      parts.push(`'${escapeQueryValue(parentId)}' in parents`);
    } else if (spaces === "drive") {
      parts.push(`'root' in parents`);
    }
    const q = encodeURIComponent(parts.join(" and "));
    const res = await driveFetch(
      `${DRIVE_API}/files?q=${q}&fields=files(id,name,mimeType,modifiedTime,parents)&spaces=${encodeURIComponent(spaces)}&pageSize=10`
    );
    if (!res.ok) throw makeError("DRIVE_ERROR", `Drive lookup failed (${res.status}).`, res.status);
    const data = await res.json();
    return data?.files?.[0] || null;
  }

  async function findFolderAnywhere(name) {
    const parts = [
      `name = '${escapeQueryValue(name)}'`,
      `mimeType = '${FOLDER_MIME}'`,
      "trashed = false",
    ];
    const q = encodeURIComponent(parts.join(" and "));
    const res = await driveFetch(
      `${DRIVE_API}/files?q=${q}&fields=files(id,name,mimeType,modifiedTime)&spaces=drive&pageSize=10`
    );
    if (!res.ok) throw makeError("DRIVE_ERROR", `Drive lookup failed (${res.status}).`, res.status);
    const data = await res.json();
    return data?.files?.[0] || null;
  }

  async function verifyFileExists(fileId) {
    if (!fileId) return false;
    try {
      const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,trashed`);
      if (res.status === 404) return false;
      if (!res.ok) {
        if (res.status === 429 || res.status >= 500) {
          throw makeError("DRIVE_ERROR", `Drive verify failed (${res.status}).`, res.status);
        }
        return false;
      }
      const meta = await res.json();
      return Boolean(meta?.id) && !meta.trashed;
    } catch (err) {
      if (err.code === "NEEDS_REAUTH" || err.code === "OFFLINE" || err.status === 429 || err.status >= 500) throw err;
      return false;
    }
  }

  async function createFolder(name, parentId = null) {
    const body = { name: sanitizeFolderName(name), mimeType: FOLDER_MIME };
    if (parentId) body.parents = [parentId];
    const res = await driveFetch(`${DRIVE_API}/files?fields=id,name`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to create Drive folder ${name} (${res.status}).`, res.status);
    return await res.json();
  }

  async function ensureFolderByName(name, parentId = null) {
    const safeName = sanitizeFolderName(name);
    const existing = parentId
      ? await findItem(safeName, FOLDER_MIME, parentId)
      : await findFolderAnywhere(safeName);
    if (existing?.id) return existing.id;
    const created = await createFolder(safeName, parentId);
    return created.id;
  }

  async function createJsonFile(name, parentId, initialObj) {
    const content = JSON.stringify(initialObj, null, 2);
    const blob = new Blob([content], { type: JSON_MIME });
    return await uploadMultipart(blob, name, parentId, JSON_MIME);
  }

  async function updateJsonFile(fileId, obj) {
    const content = JSON.stringify(obj, null, 2);
    const res = await driveFetch(
      `${DRIVE_UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,size`,
      {
        method: "PATCH",
        headers: { "Content-Type": JSON_MIME },
        body: content,
      }
    );
    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to update JSON file (${res.status}).`, res.status);
    return await res.json();
  }

  async function uploadMultipart(blob, filename, parentId, mimeTypeOverride = "") {
    const safeName = sanitizeFileName(filename, "file");
    const mimeType = mimeTypeOverride || blob?.type || "application/octet-stream";
    const metadata = { name: safeName, mimeType, parents: [parentId] };

    const boundary = `archive_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const metaPart = new Blob(
      [
        `--${boundary}\r\n`,
        `Content-Type: application/json; charset=UTF-8\r\n\r\n`,
        JSON.stringify(metadata),
        `\r\n--${boundary}\r\n`,
        `Content-Type: ${mimeType}\r\n\r\n`,
      ],
      { type: "text/plain" }
    );
    const closePart = new Blob([`\r\n--${boundary}--`], { type: "text/plain" });
    const body = new Blob([metaPart, blob, closePart], { type: `multipart/related; boundary=${boundary}` });

    const res = await driveFetch(`${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,name,mimeType,size`, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
    if (!res.ok) throw makeError("DRIVE_ERROR", `Multipart upload failed (${res.status}).`, res.status);
    return await res.json();
  }

  async function uploadResumable(blob, filename, parentId, mimeTypeOverride = "", onProgress = null) {
    const safeName = sanitizeFileName(filename, "file");
    const mimeType = mimeTypeOverride || blob?.type || "application/octet-stream";
    const total = Number(blob?.size || 0);
    const metadata = { name: safeName, mimeType, parents: [parentId] };

    const initRes = await driveFetch(`${DRIVE_UPLOAD}/files?uploadType=resumable&fields=id,name,mimeType,size`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(total),
      },
      body: JSON.stringify(metadata),
    });
    if (!initRes.ok) {
      throw makeError("DRIVE_ERROR", `Resumable upload init failed (${initRes.status}).`, initRes.status);
    }

    const sessionUri = initRes.headers.get("Location") || initRes.headers.get("location");
    if (!sessionUri) {
      throw makeError("DRIVE_ERROR", "Drive resumable upload missing session URI.", 500);
    }

    let offset = 0;
    while (offset < total) {
      const end = Math.min(offset + RESUMABLE_CHUNK_BYTES, total);
      const chunk = blob.slice(offset, end);
      const chunkRes = await driveFetch(sessionUri, {
        method: "PUT",
        headers: {
          "Content-Type": mimeType,
          "Content-Range": `bytes ${offset}-${end - 1}/${total}`,
        },
        body: chunk,
      });

      if (chunkRes.status === 308) {
        const range = chunkRes.headers.get("Range") || chunkRes.headers.get("range") || "";
        const m = range.match(/bytes=0-(\d+)/i);
        offset = m ? Number(m[1]) + 1 : end;
        onProgress?.(offset, total);
        continue;
      }

      if (!chunkRes.ok) {
        throw makeError("DRIVE_ERROR", `Resumable chunk failed (${chunkRes.status}).`, chunkRes.status);
      }

      const data = await chunkRes.json();
      onProgress?.(total, total);
      return data;
    }

    throw makeError("DRIVE_ERROR", "Resumable upload did not complete.", 500);
  }

  async function uploadFileToFolder(blob, filename, parentId, { mimeType = "", onProgress = null } = {}) {
    if (!blob || !parentId) throw makeError("INVALID_UPLOAD", "Missing blob or target Drive folder.", 400);
    if ((blob.size || 0) > MULTIPART_MAX_BYTES) {
      return await uploadResumable(blob, filename, parentId, mimeType, onProgress);
    }
    return await uploadMultipart(blob, filename, parentId, mimeType);
  }

  async function trashFile(fileId) {
    if (!fileId) return false;
    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,trashed`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trashed: true }),
    });
    if (res.status === 404) return true;
    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to trash Drive file (${res.status}).`, res.status);
    return true;
  }

  async function downloadJsonFile(fileId) {
    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`);
    if (res.status === 404) return null;
    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to read JSON file (${res.status}).`, res.status);
    const text = await res.text();
    if (!text || !text.trim()) return null;
    return JSON.parse(text);
  }

  async function findLegacyDatabase() {
    // 1. Check previous Archive_Data/database.json
    try {
      const legacyCached = JSON.parse(localStorage.getItem(LEGACY_VAULT_IDS_KEY) || "{}");
      if (legacyCached?.dbFileId && (await verifyFileExists(legacyCached.dbFileId))) {
        const data = await downloadJsonFile(legacyCached.dbFileId);
        if (data && typeof data === "object") return data;
      }
    } catch {
      // continue fallback search
    }

    try {
      const legacyFolder = await findFolderAnywhere(LEGACY_ROOT_FOLDER_NAME);
      if (legacyFolder?.id) {
        const legacyDb = await findItem(DB_FILE_NAME, JSON_MIME, legacyFolder.id);
        if (legacyDb?.id) {
          const data = await downloadJsonFile(legacyDb.id);
          if (data && typeof data === "object") return data;
        }
      }
    } catch {
      // continue fallback search
    }

    // 2. Check root My Drive database.json
    try {
      const rootDb = await findItem(DB_FILE_NAME, JSON_MIME, null, "drive");
      if (rootDb?.id) {
        const data = await downloadJsonFile(rootDb.id);
        if (data && typeof data === "object") return data;
      }
    } catch {
      // ignore if absent
    }

    // 3. Check appDataFolder only if accessible (drive.file normally scopes to Drive files)
    try {
      const appDb = await findItem(DB_FILE_NAME, JSON_MIME, null, "appDataFolder");
      if (appDb?.id) {
        const data = await downloadJsonFile(appDb.id);
        if (data && typeof data === "object") return data;
      }
    } catch {
      // expected when only drive.file scope is granted
    }

    return null;
  }

  function normalizeDbShape(parsed, vaultIds = {}) {
    const incomingVault = (parsed?.vault && typeof parsed.vault === "object") ? parsed.vault : {};
    const categoryFolders = {
      ...(incomingVault.category_folders && typeof incomingVault.category_folders === "object" ? incomingVault.category_folders : {}),
      ...(vaultIds.category_folders && typeof vaultIds.category_folders === "object" ? vaultIds.category_folders : {}),
    };
    return {
      version: Number(parsed?.version) || 1,
      updated_at: parsed?.updated_at || new Date(0).toISOString(),
      vault: {
        root_folder_id: vaultIds.folderId || incomingVault.root_folder_id || null,
        category_folders: categoryFolders,
      },
      items: Array.isArray(parsed?.items) ? parsed.items : [],
      logs: Array.isArray(parsed?.logs) ? parsed.logs : [],
      lists: Array.isArray(parsed?.lists) ? parsed.lists : [],
      history: Array.isArray(parsed?.history) ? parsed.history : [],
      integrations: (parsed?.integrations && typeof parsed.integrations === "object") ? parsed.integrations : {},
    };
  }

  let vaultPromise = null;

  async function ensureVault({ forceRefresh = false } = {}) {
    if (vaultPromise && !forceRefresh) return vaultPromise;

    vaultPromise = (async () => {
      const cached = forceRefresh ? {} : readCachedIds();
      let folderId = cached.folderId || cached.root_folder_id || null;
      let dbFileId = cached.dbFileId || null;
      const categoryFolders = (cached.category_folders && typeof cached.category_folders === "object")
        ? { ...cached.category_folders }
        : {};
      let created = false;
      let migratedData = null;

      if (!folderId || !(await verifyFileExists(folderId))) {
        const existingRoot = await findFolderAnywhere(ROOT_FOLDER_NAME);
        if (existingRoot?.id) {
          folderId = existingRoot.id;
        } else {
          // Check legacy Archive_Data/ or root database.json before creating fresh Archive/
          migratedData = await findLegacyDatabase();
          const createdRoot = await createFolder(ROOT_FOLDER_NAME);
          folderId = createdRoot.id;
          dbFileId = null;
          created = !migratedData;
        }
      }

      if (!dbFileId || !(await verifyFileExists(dbFileId))) {
        const existingDb = await findItem(DB_FILE_NAME, JSON_MIME, folderId);
        if (existingDb?.id) {
          dbFileId = existingDb.id;
        } else {
          if (!migratedData) migratedData = await findLegacyDatabase();
          const initialDb = migratedData
            ? normalizeDbShape(migratedData, { folderId, category_folders: categoryFolders })
            : {
                version: 1,
                updated_at: new Date().toISOString(),
                vault: { root_folder_id: folderId, category_folders: categoryFolders },
                items: [],
                logs: [],
                lists: [],
                history: [],
                integrations: {},
              };
          const createdDb = await createJsonFile(DB_FILE_NAME, folderId, initialDb);
          dbFileId = createdDb.id;
          created = !migratedData;
        }
      }

      const ids = {
        folderId,
        root_folder_id: folderId,
        dbFileId,
        category_folders: categoryFolders,
      };
      writeCachedIds(ids);
      return { ...ids, created, migrated: Boolean(migratedData) };
    })().catch((err) => {
      vaultPromise = null;
      throw err;
    });

    return vaultPromise;
  }

  function rememberVaultPointers(vaultObj) {
    if (!vaultObj || typeof vaultObj !== "object") return;
    const cached = readCachedIds();
    const merged = {
      ...cached,
      folderId: vaultObj.root_folder_id || cached.folderId || null,
      root_folder_id: vaultObj.root_folder_id || cached.root_folder_id || null,
      category_folders: {
        ...(cached.category_folders && typeof cached.category_folders === "object" ? cached.category_folders : {}),
        ...(vaultObj.category_folders && typeof vaultObj.category_folders === "object" ? vaultObj.category_folders : {}),
      },
    };
    writeCachedIds(merged);
  }

  function getVaultPointers() {
    const cached = readCachedIds();
    return {
      root_folder_id: cached.root_folder_id || cached.folderId || null,
      category_folders: (cached.category_folders && typeof cached.category_folders === "object")
        ? { ...cached.category_folders }
        : {},
    };
  }

  async function ensureCategoryFolder(categoryKey) {
    const vault = await ensureVault();
    const normKey = String(categoryKey || "other").trim().toLowerCase() || "other";
    const cached = readCachedIds();
    const categoryFolders = (cached.category_folders && typeof cached.category_folders === "object")
      ? { ...cached.category_folders }
      : {};

    const existingId = categoryFolders[normKey];
    if (existingId && (await verifyFileExists(existingId))) {
      return existingId;
    }

    const folderName = categoryFolderLabel(normKey);
    const resolvedId = await ensureFolderByName(folderName, vault.folderId);
    categoryFolders[normKey] = resolvedId;
    writeCachedIds({ ...cached, folderId: vault.folderId, root_folder_id: vault.folderId, dbFileId: vault.dbFileId, category_folders: categoryFolders });
    return resolvedId;
  }

  async function ensureEntryFolder(item) {
    if (!item) throw makeError("INVALID_ITEM", "Item required for Drive folder.", 400);
    // Always resolve saved drive.folder_id first so manual renames in Drive stay linked
    if (item.drive?.folder_id && (await verifyFileExists(item.drive.folder_id))) {
      return {
        folder_id: item.drive.folder_id,
        folder_name: item.drive.folder_name || sanitizeFolderName(item.title, item.year || item.release_date),
        created: false,
      };
    }

    const catKey = item.media_type || item.category || "other";
    const categoryFolderId = await ensureCategoryFolder(catKey);
    const folderName = sanitizeFolderName(item.title, item.year || item.release_date);
    const existing = await findItem(folderName, FOLDER_MIME, categoryFolderId);
    if (existing?.id) {
      return { folder_id: existing.id, folder_name: existing.name || folderName, created: false };
    }
    const created = await createFolder(folderName, categoryFolderId);
    return { folder_id: created.id, folder_name: created.name || folderName, created: true };
  }

  async function upsertJsonInFolder(folderId, filename, existingFileId, obj) {
    if (existingFileId && (await verifyFileExists(existingFileId))) {
      const updated = await updateJsonFile(existingFileId, obj);
      return updated?.id || existingFileId;
    }
    const existing = await findItem(filename, JSON_MIME, folderId);
    if (existing?.id) {
      const updated = await updateJsonFile(existing.id, obj);
      return updated?.id || existing.id;
    }
    const created = await createJsonFile(filename, folderId, obj);
    return created.id;
  }

  async function pullDatabase() {
    const vault = await ensureVault();
    if (vault.created && !vault.migrated) return null;

    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(vault.dbFileId)}?alt=media`);
    if (res.status === 404) {
      clearCachedIds();
      vaultPromise = null;
      const refreshed = await ensureVault({ forceRefresh: true });
      if (refreshed.created && !refreshed.migrated) return null;
      return await pullDatabase();
    }
    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to download database.json (${res.status}).`, res.status);

    const text = await res.text();
    if (!text || !text.trim()) return null;
    try {
      const parsed = JSON.parse(text);
      const normalized = normalizeDbShape(parsed, vault);
      rememberVaultPointers(normalized.vault);
      return normalized;
    } catch {
      console.warn("[ArchiveDrive] database.json was malformed; treating as empty.");
      return null;
    }
  }

  async function pushDatabase(dbObject) {
    const vault = await ensureVault();
    const pointers = getVaultPointers();
    const incomingVault = (dbObject?.vault && typeof dbObject.vault === "object") ? dbObject.vault : {};
    const mergedVault = {
      root_folder_id: vault.folderId || incomingVault.root_folder_id || pointers.root_folder_id || null,
      category_folders: {
        ...(incomingVault.category_folders && typeof incomingVault.category_folders === "object" ? incomingVault.category_folders : {}),
        ...(pointers.category_folders || {}),
      },
    };
    const payloadObj = {
      version: 1,
      updated_at: new Date().toISOString(),
      vault: mergedVault,
      items: Array.isArray(dbObject?.items) ? dbObject.items : [],
      logs: Array.isArray(dbObject?.logs) ? dbObject.logs : [],
      lists: Array.isArray(dbObject?.lists) ? dbObject.lists : [],
      history: Array.isArray(dbObject?.history) ? dbObject.history : [],
      integrations: (dbObject?.integrations && typeof dbObject.integrations === "object") ? dbObject.integrations : {},
    };
    const payload = JSON.stringify(payloadObj);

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

  async function uploadPoster(blob, filename = `poster-${Date.now()}.webp`, item = null) {
    let targetFolderId;
    if (item) {
      const folderInfo = await ensureEntryFolder(item);
      targetFolderId = folderInfo.folder_id;
    } else {
      const vault = await ensureVault();
      targetFolderId = await ensureFolderByName(POSTERS_FOLDER_NAME, vault.folderId);
    }
    const safeName = sanitizeFileName(filename, `poster-${Date.now()}.webp`);
    const data = await uploadMultipart(blob, safeName, targetFolderId, blob?.type || "image/webp");
    return { fileId: data.id, filename: data.name || safeName, folderId: targetFolderId };
  }

  async function downloadFileBlob(fileId) {
    if (!fileId) return null;
    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`);
    if (res.status === 404) return null;
    if (!res.ok) throw makeError("DRIVE_ERROR", `Failed to download Drive file (${res.status}).`, res.status);
    return await res.blob();
  }

  async function downloadPosterBlob(fileId) {
    if (!fileId) return null;
    const cached = await getCachedPosterBlob(fileId);
    if (cached) return cached;

    const blob = await downloadFileBlob(fileId);
    if (!blob) return null;
    await putCachedPosterBlob(fileId, blob);
    return blob;
  }

  async function deletePoster(fileId) {
    if (!fileId) return false;
    try {
      await trashFile(fileId);
      await deleteCachedPosterBlob(fileId);
      return true;
    } catch (err) {
      if (err.code === "NEEDS_REAUTH") throw err;
      return false;
    }
  }

  // ---------------- IndexedDB v3 helpers ----------------
  let sharedDbPromise = null;

  function openDb() {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    if (sharedDbPromise) return sharedDbPromise;
    sharedDbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("items")) db.createObjectStore("items", { keyPath: "id" });
          if (!db.objectStoreNames.contains("item_logs")) db.createObjectStore("item_logs", { keyPath: "id" });
          if (!db.objectStoreNames.contains("lists")) db.createObjectStore("lists", { keyPath: "id" });
          if (!db.objectStoreNames.contains("history")) db.createObjectStore("history", { keyPath: "id" });
          if (!db.objectStoreNames.contains(POSTERS_STORE)) db.createObjectStore(POSTERS_STORE, { keyPath: "fileId" });
          if (!db.objectStoreNames.contains(FILE_BLOBS_STORE)) db.createObjectStore(FILE_BLOBS_STORE, { keyPath: "id" });
          if (!db.objectStoreNames.contains(VAULT_QUEUE_STORE)) db.createObjectStore(VAULT_QUEUE_STORE, { keyPath: "id" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return sharedDbPromise;
  }

  async function getCachedPosterBlob(fileId) {
    if (!fileId) return null;
    const db = await openDb();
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
    const db = await openDb();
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
    const db = await openDb();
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

  // file_blobs store helpers
  async function getFileBlob(id) {
    if (!id) return null;
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(FILE_BLOBS_STORE)) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(FILE_BLOBS_STORE, "readonly");
        const req = tx.objectStore(FILE_BLOBS_STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function putFileBlob(record) {
    if (!record?.id || !record?.blob) return false;
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(FILE_BLOBS_STORE)) return false;
    const clean = {
      id: record.id,
      blob: record.blob,
      mime: record.mime || record.blob.type || "application/octet-stream",
      name: record.name || record.id,
      size: Number(record.size ?? record.blob.size ?? 0),
      updated_at: record.updated_at || Date.now(),
    };
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(FILE_BLOBS_STORE, "readwrite");
        const req = tx.objectStore(FILE_BLOBS_STORE).put(clean);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function deleteFileBlob(id) {
    if (!id) return false;
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(FILE_BLOBS_STORE)) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(FILE_BLOBS_STORE, "readwrite");
        const req = tx.objectStore(FILE_BLOBS_STORE).delete(id);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  // vault_queue store helpers
  async function getAllQueueJobs() {
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(VAULT_QUEUE_STORE)) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(VAULT_QUEUE_STORE, "readonly");
        const req = tx.objectStore(VAULT_QUEUE_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  async function putQueueJob(job) {
    if (!job?.id) return false;
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(VAULT_QUEUE_STORE)) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(VAULT_QUEUE_STORE, "readwrite");
        const req = tx.objectStore(VAULT_QUEUE_STORE).put(job);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function deleteQueueJob(id) {
    if (!id) return false;
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(VAULT_QUEUE_STORE)) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(VAULT_QUEUE_STORE, "readwrite");
        const req = tx.objectStore(VAULT_QUEUE_STORE).delete(id);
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
    LEGACY_ROOT_FOLDER_NAME,
    POSTERS_FOLDER_NAME,
    DB_FILE_NAME,
    DB_NAME,
    DB_VERSION,
    FILE_BLOBS_STORE,
    VAULT_QUEUE_STORE,
    POSTERS_STORE,
    MULTIPART_MAX_BYTES,
    RESUMABLE_CHUNK_BYTES,
    sanitizeFolderName,
    sanitizeFileName,
    categoryFolderLabel,
    ensureVault,
    ensureCategoryFolder,
    ensureEntryFolder,
    upsertJsonInFolder,
    getVaultPointers,
    rememberVaultPointers,
    pullDatabase,
    pushDatabase,
    uploadFileToFolder,
    uploadPoster,
    downloadFileBlob,
    downloadPosterBlob,
    trashFile,
    deletePoster,
    verifyFileExists,
    findItem,
    openDb,
    getCachedPosterBlob,
    putCachedPosterBlob,
    deleteCachedPosterBlob,
    getFileBlob,
    putFileBlob,
    deleteFileBlob,
    getAllQueueJobs,
    putQueueJob,
    deleteQueueJob,
    compressToWebP,
    clearCachedIds,
    hasToken: () => Boolean(getToken()),
  };
})();
