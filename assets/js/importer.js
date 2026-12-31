// ============================================================
// ARCHIVE — Smart Merge, Batch Resolver & Simkl Sync Engine
// Runs all heavy work (chunking, deduping, merging) in-browser
// so Vercel serverless functions stay fast (<3s).
// ============================================================

window.ArchiveImporter = (function () {
  const cfg = window.ARCHIVE_CONFIG;
  const BATCH_SIZE = 12;
  const AUTO_SYNC_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

  function normTitle(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .trim();
  }

  function buildIndex(existingItems) {
    const bySourceKey = new Map();
    const byExtId = new Map();
    const byTitleYear = new Map();

    for (const item of existingItems) {
      if (item.source && item.external_id) {
        bySourceKey.set(`${item.source}::${item.external_id}::${item.media_type}`, item);
      }
      const ext = item.external_ids || {};
      for (const [k, v] of Object.entries(ext)) {
        if (v) byExtId.set(`${k}::${String(v)}::${item.media_type}`, item);
      }
      const t = normTitle(item.title);
      if (t) {
        byTitleYear.set(`${t}::${item.year || ""}::${item.media_type}`, item);
        if (!item.year) byTitleYear.set(`${t}::::${item.media_type}`, item);
      }
    }
    return { bySourceKey, byExtId, byTitleYear };
  }

  function findExistingMatch(incoming, index) {
    if (incoming.source && incoming.external_id) {
      const hit = index.bySourceKey.get(`${incoming.source}::${incoming.external_id}::${incoming.media_type}`);
      if (hit) return hit;
    }
    const ext = incoming.external_ids || {};
    for (const [k, v] of Object.entries(ext)) {
      if (!v) continue;
      const hit = index.byExtId.get(`${k}::${String(v)}::${incoming.media_type}`);
      if (hit) return hit;
    }
    const t = normTitle(incoming.title);
    if (t) {
      const exact = index.byTitleYear.get(`${t}::${incoming.year || ""}::${incoming.media_type}`);
      if (exact) return exact;
      if (incoming.year) {
        const noYear = index.byTitleYear.get(`${t}::::${incoming.media_type}`);
        if (noYear) return noYear;
      }
    }
    return null;
  }

  function unionSeasons(existingSeasons = [], incomingSeasons = []) {
    const map = new Map();
    for (const s of existingSeasons || []) {
      map.set(Number(s.season_number), {
        ...s,
        watched_episodes: [...new Set(s.watched_episodes || [])].sort((a, b) => a - b),
      });
    }
    let changed = false;
    for (const inc of incomingSeasons || []) {
      const num = Number(inc.season_number);
      const prev = map.get(num);
      if (!prev) {
        map.set(num, {
          ...inc,
          watched_episodes: [...new Set(inc.watched_episodes || [])].sort((a, b) => a - b),
        });
        changed = true;
      } else {
        const set = new Set(prev.watched_episodes || []);
        const before = set.size;
        for (const ep of inc.watched_episodes || []) set.add(Number(ep));
        if (set.size > before) changed = true;
        map.set(num, {
          ...prev,
          episodes: prev.episodes?.length ? prev.episodes : (inc.episodes || []),
          episode_count: Math.max(prev.episode_count || 0, inc.episode_count || 0, set.size),
          watched_episodes: [...set].sort((a, b) => a - b),
        });
      }
    }
    const merged = [...map.values()].sort((a, b) => a.season_number - b.season_number);
    return { merged, changed };
  }

  function mergeItemRecord(existing, incoming, mode) {
    if (mode === "skip") return { record: null, changed: false };

    const mergedIds = { ...(existing.external_ids || {}), ...(incoming.external_ids || {}) };
    const statusRank = { future: 1, paused: 2, dropped: 2, present: 3, past: 4 };

    if (mode === "overwrite") {
      const nextSeasons = incoming.seasons?.length
        ? unionSeasons(existing.seasons, incoming.seasons).merged
        : existing.seasons;
      return {
        changed: true,
        record: {
          ...existing,
          status: incoming.status || existing.status,
          score: incoming.score !== null && incoming.score !== undefined ? incoming.score : existing.score,
          progress: Math.max(existing.progress || 0, incoming.progress || 0),
          total_units: incoming.total_units ?? existing.total_units,
          repeats: incoming.repeats !== undefined ? incoming.repeats : existing.repeats,
          started_at: incoming.started_at || existing.started_at,
          completed_at: incoming.completed_at || existing.completed_at,
          last_watched_at: incoming.last_watched_at || existing.last_watched_at || null,
          watched_dates: [...new Set([...(existing.watched_dates || []), ...(incoming.watched_dates || [])])].sort(),
          notes: incoming.notes || existing.notes,
          overview: existing.overview || incoming.overview || "",
          genres: existing.genres?.length ? existing.genres : (incoming.genres || []),
          creators: existing.creators?.length ? existing.creators : (incoming.creators || []),
          poster_url: window.ArchiveAPI?.normalizePosterUrl
            ? (window.ArchiveAPI.normalizePosterUrl(existing.poster_url) || window.ArchiveAPI.normalizePosterUrl(incoming.poster_url) || "")
            : (existing.poster_url || incoming.poster_url || ""),
          // Always preserve custom uploaded Drive poster
          poster_drive_id: existing.poster_drive_id,
          poster_custom: existing.poster_custom,
          external_ids: mergedIds,
          seasons: nextSeasons,
          progress_map: {
            ...(existing.progress_map || {}),
            episode_notes: {
              ...(incoming.progress_map?.episode_notes || {}),
              ...(existing.progress_map?.episode_notes || {}),
            },
          },
        },
      };
    }

    // Smart Merge (default)
    let changed = false;
    const next = { ...existing, external_ids: mergedIds };

    if (JSON.stringify(mergedIds) !== JSON.stringify(existing.external_ids || {})) changed = true;

    const exRank = statusRank[existing.status] || 0;
    const inRank = statusRank[incoming.status] || 0;
    if (inRank > exRank) {
      next.status = incoming.status;
      changed = true;
    }

    const { merged: seasonsMerged, changed: seasonsChanged } = unionSeasons(existing.seasons, incoming.seasons);
    if (seasonsChanged) {
      next.seasons = seasonsMerged;
      changed = true;
    }

    if (existing.progress_map?.episode_notes || incoming.progress_map?.episode_notes) {
      const mergedNotes = {
        ...(incoming.progress_map?.episode_notes || {}),
        ...(existing.progress_map?.episode_notes || {}),
      };
      next.progress_map = {
        ...(existing.progress_map || {}),
        episode_notes: mergedNotes,
      };
      if (JSON.stringify(mergedNotes) !== JSON.stringify(existing.progress_map?.episode_notes || {})) {
        changed = true;
      }
    }

    const epTotal = (next.seasons || []).reduce((sum, s) => sum + (s.watched_episodes?.length || 0), 0);
    const bestProgress = Math.max(existing.progress || 0, incoming.progress || 0, epTotal);
    if (bestProgress > (existing.progress || 0)) {
      next.progress = bestProgress;
      changed = true;
    }

    if ((existing.score === null || existing.score === undefined) && incoming.score !== null && incoming.score !== undefined) {
      next.score = incoming.score;
      changed = true;
    }
    if (!existing.notes && incoming.notes) {
      next.notes = incoming.notes;
      changed = true;
    }
    if (!existing.started_at && incoming.started_at) {
      next.started_at = incoming.started_at;
      changed = true;
    }
    if (!existing.completed_at && incoming.completed_at) {
      next.completed_at = incoming.completed_at;
      changed = true;
    }
    if (incoming.last_watched_at) {
      const prevMs = existing.last_watched_at ? Date.parse(existing.last_watched_at) : 0;
      const incMs = Date.parse(incoming.last_watched_at);
      if (Number.isFinite(incMs) && incMs > (Number.isFinite(prevMs) ? prevMs : 0)) {
        next.last_watched_at = incoming.last_watched_at;
        changed = true;
      }
    }
    const mergedDates = [...new Set([...(existing.watched_dates || []), ...(incoming.watched_dates || [])])].sort();
    if (mergedDates.length > (existing.watched_dates || []).length) {
      next.watched_dates = mergedDates;
      changed = true;
    }
    if ((incoming.repeats || 0) > (existing.repeats || 0)) {
      next.repeats = incoming.repeats;
      changed = true;
    }
    if (!existing.overview && incoming.overview) {
      next.overview = incoming.overview;
      changed = true;
    }
    if (!existing.genres?.length && incoming.genres?.length) {
      next.genres = incoming.genres;
      changed = true;
    }
    if (!existing.creators?.length && incoming.creators?.length) {
      next.creators = incoming.creators;
      changed = true;
    }
    if (!existing.total_units && incoming.total_units) {
      next.total_units = incoming.total_units;
      changed = true;
    }
    const normExPoster = window.ArchiveAPI?.normalizePosterUrl ? window.ArchiveAPI.normalizePosterUrl(existing.poster_url) : (existing.poster_url || "");
    const normInPoster = window.ArchiveAPI?.normalizePosterUrl ? window.ArchiveAPI.normalizePosterUrl(incoming.poster_url) : (incoming.poster_url || "");
    if (!existing.poster_custom && normInPoster && (!normExPoster || (/simkl\.in\/posters\//i.test(normExPoster) && /anilist\.co/i.test(normInPoster)))) {
      next.poster_url = normInPoster;
      changed = true;
    } else if (!existing.poster_custom && existing.poster_url && normExPoster !== existing.poster_url) {
      next.poster_url = normExPoster;
      changed = true;
    }

    return { record: changed ? next : null, changed };
  }

  async function previewImport(incomingItems, mode = "smart") {
    const existing = await window.ArchiveAPI.fetchAllItems();
    const index = buildIndex(existing);

    const newItems = [];
    const updatedItems = [];
    const unchangedItems = [];

    for (const inc of incomingItems || []) {
      const match = findExistingMatch(inc, index);
      if (!match) {
        newItems.push(inc);
      } else {
        const { record, changed } = mergeItemRecord(match, inc, mode);
        if (changed && record) updatedItems.push({ existing: match, incoming: inc, merged: record });
        else unchangedItems.push(match);
      }
    }

    return {
      total: (incomingItems || []).length,
      newItems,
      updatedItems,
      unchangedItems,
      summary: `Found ${(incomingItems || []).length} items: ${newItems.length} new, ${updatedItems.length} updated, ${unchangedItems.length} unchanged`,
    };
  }

  async function resolveMissingMetadataBatch(items, onProgress, isCancelled) {
    const needsLookup = items.filter(
      (i) => !i.poster_url || !i.overview || !i.year
    );
    if (!needsLookup.length) return items;

    const total = needsLookup.length;
    let done = 0;

    for (let i = 0; i < needsLookup.length; i += BATCH_SIZE) {
      if (isCancelled?.()) break;
      const chunk = needsLookup.slice(i, i + BATCH_SIZE);
      onProgress?.(done, total, `Resolving metadata (${done}/${total})...`);

      try {
        const res = await fetch(cfg.RESOLVE_BATCH_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: chunk.map((c) => ({
              media_type: c.media_type,
              title: c.title,
              year: c.year,
              external_ids: c.external_ids || {},
            })),
          }),
        });
        if (res.ok) {
          const data = await res.json();
          const resolved = data?.resolved || [];
          chunk.forEach((target, idx) => {
            const meta = resolved[idx];
            if (!meta) return;
            target.source = meta.source || target.source;
            target.external_id = meta.external_id || target.external_id;
            target.year = target.year || (meta.year ? String(meta.year) : "");
            target.release_date = target.release_date || meta.release_date || null;
            target.poster_url = target.poster_url || meta.poster_url || "";
            target.overview = target.overview || meta.overview || "";
            target.genres = target.genres?.length ? target.genres : (meta.genres || []);
            target.creators = target.creators?.length ? target.creators : (meta.creators || []);
            target.total_units = target.total_units || meta.total_units || null;
            target.unit_label = target.unit_label || meta.unit_label || null;
            target.external_ids = { ...(target.external_ids || {}), ...(meta.external_ids || {}) };
          });
        }
      } catch (err) {
        console.warn("[ArchiveImporter] Metadata batch skipped:", err?.message || err);
      }

      done += chunk.length;
      onProgress?.(Math.min(done, total), total, `Resolving metadata (${Math.min(done, total)}/${total})...`);
    }

    return items;
  }

  async function runImport({
    incomingItems = [],
    sourceLabel = "Import",
    mode = "smart",
    resolveMetadata = true,
    onProgress = null,
    isCancelled = null,
  } = {}) {
    const preview = await previewImport(incomingItems, mode);
    const toWrite = [];

    const workingNew = preview.newItems.map((i) => ({ ...i }));
    if (resolveMetadata && workingNew.length) {
      await resolveMissingMetadataBatch(workingNew, onProgress, isCancelled);
    }

    if (isCancelled?.()) {
      return { ok: false, cancelled: true, message: "Import cancelled." };
    }

    for (const item of workingNew) {
      const cat = window.ArchiveConfigHelpers.categoryForMediaType(item.media_type);
      toWrite.push({
        ...item,
        category: item.category || cat?.slug || "movies",
      });
    }
    for (const upd of preview.updatedItems) {
      toWrite.push(upd.merged);
    }

    onProgress?.(toWrite.length, toWrite.length, `Saving ${toWrite.length} items to vault...`);
    const summary = `Imported ${preview.newItems.length} new, updated ${preview.updatedItems.length} from ${sourceLabel}`;
    const res = await window.ArchiveAPI.bulkUpsertItems(toWrite, {
      historySummary: toWrite.length ? summary : "",
      archivePosters: true,
    });

    if (res.ok) {
      try { window.dispatchEvent(new CustomEvent("archive:data-synced")); } catch {}
    }

    return {
      ok: res.ok,
      newCount: preview.newItems.length,
      updatedCount: preview.updatedItems.length,
      unchangedCount: preview.unchangedItems.length,
      summary,
    };
  }

  // ---------------- Platform Pulls ----------------
  async function pullPlatform(source, credentials = {}) {
    const res = await fetch(cfg.IMPORT_SOURCE_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source, ...credentials }),
    });
    const data = await res.json().catch(() => null);
    if (!data) return { ok: false, error: `HTTP ${res.status}` };
    return data;
  }

  // ---------------- Simkl Two-Way Sync ----------------
  async function pullSimkl({ silent = false, onProgress = null } = {}) {
    const integrations = window.ArchiveAPI.getIntegrations();
    const simkl = integrations.simkl;
    if (!simkl?.access_token) {
      return { ok: false, error: "Simkl is not connected." };
    }

    const res = await fetch(cfg.SIMKL_SYNC_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "pull",
        access_token: simkl.access_token,
        date_from: simkl.last_sync_at || null,
      }),
    });

    const data = await res.json().catch(() => null);
    if (res.status === 401) {
      return { ok: false, error: data?.error || "Simkl token expired. Reconnect Simkl." };
    }
    if (!data?.ok) {
      return { ok: false, error: data?.warning || data?.error || "Simkl pull failed." };
    }

    if (data.up_to_date) {
      window.ArchiveAPI.setIntegration("simkl", { last_sync_at: data.synced_at || new Date().toISOString() });
      return { ok: true, up_to_date: true, newCount: 0, updatedCount: 0 };
    }

    const importRes = await runImport({
      incomingItems: data.items || [],
      sourceLabel: "Simkl",
      mode: "smart",
      resolveMetadata: !silent,
      onProgress,
    });

    if (importRes.ok) {
      window.ArchiveAPI.setIntegration("simkl", { last_sync_at: data.synced_at || new Date().toISOString() });
      window.ArchiveAPI?.repairAnimePosters?.().catch(() => {});
    }
    return importRes;
  }

  async function pushSimkl() {
    const integrations = window.ArchiveAPI.getIntegrations();
    const simkl = integrations.simkl;
    if (!simkl?.access_token) {
      return { ok: false, error: "Simkl is not connected." };
    }

    const items = await window.ArchiveAPI.fetchAllItems();
    const eligible = items.filter((i) => i.media_type === "movie" || i.media_type === "tv" || i.media_type === "anime");

    const res = await fetch(cfg.SIMKL_SYNC_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "push",
        access_token: simkl.access_token,
        items: eligible,
      }),
    });

    const data = await res.json().catch(() => null);
    if (!data?.ok) {
      return { ok: false, error: data?.warning || data?.error || "Simkl push failed." };
    }
    window.ArchiveAPI.setIntegration("simkl", { last_sync_at: data.synced_at || new Date().toISOString() });
    await window.ArchiveAPI.recordHistoryEntry(
      "Simkl Push",
      "",
      "edited",
      `Pushed ${data.pushed_list || 0} list entries, ${data.pushed_history || 0} history items to Simkl`,
      ""
    );
    return data;
  }

  async function maybeAutoSyncSimkl() {
    const simkl = window.ArchiveAPI.getIntegrations()?.simkl;
    if (!simkl?.access_token || !simkl.auto_sync_on_open) return null;

    const last = simkl.last_sync_at ? new Date(simkl.last_sync_at).getTime() : 0;
    if (Date.now() - last < AUTO_SYNC_INTERVAL_MS) return null;

    const res = await pullSimkl({ silent: true });
    if (res.ok && !res.up_to_date && (res.newCount > 0 || res.updatedCount > 0)) {
      window.ArchiveUI?.showToast?.(`SIMKL SYNC: ${res.newCount} NEW, ${res.updatedCount} UPDATED`);
    }
    return res;
  }

  return {
    previewImport,
    runImport,
    pullPlatform,
    pullSimkl,
    pushSimkl,
    maybeAutoSyncSimkl,
  };
})();
