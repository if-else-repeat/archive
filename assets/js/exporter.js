// ============================================================
// ARCHIVE — Client-side Exporters
// Full Archive JSON backup + Yamtrack-compatible CSV export.
// ============================================================

window.ArchiveExporter = (function () {
  function todayStamp() {
    return new Date().toISOString().slice(0, 10);
  }

  function csvEscape(val) {
    if (val === null || val === undefined) return "";
    const str = String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function triggerDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportArchiveJson() {
    const db = await window.ArchiveAPI.exportDatabaseObject();
    const filename = `archive-backup-${todayStamp()}.json`;
    triggerDownload(JSON.stringify(db, null, 2), filename, "application/json");
    return { ok: true, filename, count: db.items?.length || 0 };
  }

  async function exportYamtrackCsv() {
    const items = await window.ArchiveAPI.fetchAllItems();
    const headers = [
      "media_type",
      "source",
      "media_id",
      "title",
      "status",
      "score",
      "progress",
      "repeats",
      "start_date",
      "end_date",
      "notes",
      "season",
      "episode",
    ];
    const rows = [headers.join(",")];

    for (const item of items) {
      const mediaId = item.external_id || item.external_ids?.tmdb || item.external_ids?.anilist || item.external_ids?.imdb || "";
      const baseCols = [
        item.media_type || item.category || "",
        item.source || "manual",
        mediaId,
        item.title || "",
        item.status || "future",
        item.score !== null && item.score !== undefined ? item.score : "",
        item.progress || 0,
        item.repeats || 0,
        item.started_at || "",
        item.completed_at || "",
        item.notes || "",
      ];

      if (item.media_type === "tv" && Array.isArray(item.seasons) && item.seasons.some((s) => s.watched_episodes?.length)) {
        for (const s of item.seasons) {
          for (const ep of s.watched_episodes || []) {
            rows.push([...baseCols, s.season_number, ep].map(csvEscape).join(","));
          }
        }
      } else {
        rows.push([...baseCols, "", ""].map(csvEscape).join(","));
      }
    }

    const filename = `archive-export-${todayStamp()}.csv`;
    triggerDownload(rows.join("\n"), filename, "text/csv;charset=utf-8");
    return { ok: true, filename, count: items.length };
  }

  return { exportArchiveJson, exportYamtrackCsv };
})();
