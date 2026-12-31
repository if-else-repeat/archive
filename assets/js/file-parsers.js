// ============================================================
// ARCHIVE — Client-side File Parsers (RFC-4180 CSV, JSON, Trakt ZIP)
// Zero external dependencies. Runs 100% in the browser (and Node for tests).
// ============================================================

(function (globalScope) {
  // ---------------- RFC-4180 CSV Parser ----------------
  function parseCsvRows(input) {
    let text = String(input || "");
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // strip UTF-8 BOM

    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field);
        field = "";
      } else if (ch === "\r") {
        if (text[i + 1] === "\n") i++;
        row.push(field);
        field = "";
        if (row.some((cell) => cell.length > 0)) rows.push(row);
        row = [];
      } else if (ch === "\n") {
        row.push(field);
        field = "";
        if (row.some((cell) => cell.length > 0)) rows.push(row);
        row = [];
      } else {
        field += ch;
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field);
      if (row.some((cell) => cell.length > 0)) rows.push(row);
    }

    if (!rows.length) return { headers: [], records: [] };
    const headers = rows[0].map((h) => h.trim());
    const records = rows.slice(1).map((cols) => {
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] !== undefined ? cols[idx].trim() : "";
      });
      return obj;
    });
    return { headers, records };
  }

  function stripExcelWrapper(val) {
    return String(val || "")
      .trim()
      .replace(/^="?/, "")
      .replace(/"$/, "")
      .trim();
  }

  function parseDateIso(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    if (/^\d{4}\/\d{2}\/\d{2}/.test(s)) return s.slice(0, 10).replace(/\//g, "-");
    // Handle MM/DD/YY or DD/MM/YY or MM/DD/YYYY (Netflix / Goodreads style)
    const slash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (slash) {
      let a = Number(slash[1]);
      let b = Number(slash[2]);
      let y = Number(slash[3]);
      if (y < 100) y += y >= 70 ? 1900 : 2000;
      let m = a;
      let d = b;
      if (a > 12 && b <= 12) {
        d = a;
        m = b;
      }
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      }
    }
    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
    return null;
  }

  function parseYear(raw) {
    const m = String(raw || "").match(/\b(1[89]\d{2}|20\d{2})\b/);
    return m ? m[1] : "";
  }

  function getField(rec, ...names) {
    const keys = Object.keys(rec);
    for (const name of names) {
      if (rec[name] !== undefined && rec[name] !== "") return rec[name];
      const lower = name.toLowerCase();
      const found = keys.find((k) => k.toLowerCase() === lower);
      if (found && rec[found] !== undefined && rec[found] !== "") return rec[found];
    }
    return "";
  }

  // ---------------- 1. Goodreads CSV ----------------
  function parseGoodreadsCsv(text) {
    const { records } = parseCsvRows(text);
    const items = [];
    for (const r of records) {
      const title = getField(r, "Title");
      if (!title) continue;
      const author = getField(r, "Author");
      const isbn13 = stripExcelWrapper(getField(r, "ISBN13")).replace(/[^0-9Xx]/g, "");
      const isbn10 = stripExcelWrapper(getField(r, "ISBN")).replace(/[^0-9Xx]/g, "");
      const isbn = isbn13 || isbn10 || "";
      const myRating = Number(getField(r, "My Rating")) || 0;
      const score = myRating > 0 ? Math.min(10, Math.round(myRating * 2 * 2) / 2) : null;
      const shelf = getField(r, "Exclusive Shelf").toLowerCase();
      let status = "future";
      if (shelf === "currently-reading") status = "present";
      else if (shelf === "read") status = "past";
      else if (shelf === "did-not-finish" || shelf === "dnf") status = "dropped";

      const pages = Number(getField(r, "Number of Pages")) || null;
      const readCount = Number(getField(r, "Read Count")) || 0;
      const repeats = status === "past" ? Math.max(0, readCount - 1) : Math.max(0, readCount);
      const year = parseYear(getField(r, "Original Publication Year", "Year Published"));
      const dateRead = parseDateIso(getField(r, "Date Read"));
      const dateAdded = parseDateIso(getField(r, "Date Added"));
      const review = getField(r, "My Review");

      items.push({
        source: "goodreads",
        external_id: stripExcelWrapper(getField(r, "Book Id")) || isbn || "",
        media_type: "book",
        title,
        year,
        release_date: year || null,
        creators: author ? [author] : [],
        total_units: pages,
        unit_label: "pages",
        progress: status === "past" && pages ? pages : 0,
        status,
        score,
        repeats,
        started_at: status === "present" ? dateAdded : null,
        completed_at: dateRead,
        notes: review,
        external_ids: isbn ? { isbn } : {},
      });
    }
    return { format: "goodreads", items };
  }

  // ---------------- 2. Netflix Viewing History CSV ----------------
  const NETFLIX_SEASON_RE = /^(.+?):\s*(?:Season\s+(\d+)|Series\s+(\d+)|Book\s+(\d+)|Volume\s+(\d+)|Vol\.?\s+(\d+)|Part\s+(\d+)|Limited Series|Miniseries)(?::\s*(.*))?$/i;

  function parseNetflixCsv(text) {
    const { records } = parseCsvRows(text);
    const showsMap = new Map();
    const movies = [];

    for (const r of records) {
      const rawTitle = getField(r, "Title");
      if (!rawTitle) continue;
      const date = parseDateIso(getField(r, "Date"));
      const match = rawTitle.match(NETFLIX_SEASON_RE);

      if (match) {
        const showTitle = match[1].trim();
        const seasonNum = Number(match[2] || match[3] || match[4] || match[5] || match[6] || match[7] || 1);
        const epTitle = (match[8] || "").trim();
        const key = showTitle.toLowerCase();

        if (!showsMap.has(key)) {
          showsMap.set(key, {
            source: "netflix",
            external_id: "",
            media_type: "tv",
            title: showTitle,
            year: "",
            status: "present",
            score: null,
            progress: 0,
            unit_label: "ep",
            repeats: 0,
            started_at: date,
            completed_at: date,
            notes: "",
            external_ids: {},
            _seasonRows: new Map(),
          });
        }

        const show = showsMap.get(key);
        if (date) {
          if (!show.started_at || date < show.started_at) show.started_at = date;
          if (!show.completed_at || date > show.completed_at) show.completed_at = date;
        }
        if (!show._seasonRows.has(seasonNum)) show._seasonRows.set(seasonNum, []);
        show._seasonRows.get(seasonNum).push({ epTitle, date });
      } else {
        movies.push({
          source: "netflix",
          external_id: "",
          media_type: "movie",
          title: rawTitle,
          year: "",
          status: "past",
          score: null,
          progress: 1,
          unit_label: "min",
          repeats: 0,
          started_at: date,
          completed_at: date,
          notes: "",
          external_ids: {},
        });
      }
    }

    const shows = [...showsMap.values()].map((show) => {
      const seasons = [];
      let totalWatched = 0;
      const sortedSeasons = [...show._seasonRows.entries()].sort((a, b) => a[0] - b[0]);
      for (const [sNum, rows] of sortedSeasons) {
        const count = rows.length;
        totalWatched += count;
        seasons.push({
          season_number: sNum,
          name: `Season ${sNum}`,
          episode_count: count,
          watched_episodes: Array.from({ length: count }, (_, i) => i + 1),
          episodes: [],
        });
      }
      delete show._seasonRows;
      show.seasons = seasons;
      show.progress = totalWatched;
      return show;
    });

    return { format: "netflix", items: [...shows, ...movies] };
  }

  // ---------------- 3. IMDb CSV (ratings / watchlist) ----------------
  function parseImdbCsv(text) {
    const { records } = parseCsvRows(text);
    const items = [];
    for (const r of records) {
      const imdbId = getField(r, "Const");
      const title = getField(r, "Title");
      if (!title && !imdbId) continue;
      const titleType = getField(r, "Title Type").toLowerCase();
      const mediaType = (titleType.includes("tv") || titleType.includes("series") || titleType.includes("mini"))
        ? "tv"
        : "movie";
      const ratingRaw = Number(getField(r, "Your Rating"));
      const score = Number.isFinite(ratingRaw) && ratingRaw > 0 ? Math.min(10, ratingRaw) : null;
      const dateRated = parseDateIso(getField(r, "Date Rated"));
      const year = parseYear(getField(r, "Year"));
      const isRated = score !== null || Boolean(dateRated);

      items.push({
        source: "imdb",
        external_id: imdbId,
        media_type: mediaType,
        title,
        year,
        release_date: year || null,
        status: isRated ? "past" : "future",
        score,
        progress: isRated && mediaType === "movie" ? 1 : 0,
        unit_label: mediaType === "movie" ? "min" : "ep",
        repeats: 0,
        completed_at: dateRated,
        notes: "",
        external_ids: imdbId ? { imdb: imdbId } : {},
      });
    }
    return { format: "imdb", items };
  }

  // ---------------- 4. Letterboxd CSV ----------------
  function parseLetterboxdCsv(text, filename = "") {
    const { records } = parseCsvRows(text);
    const lowerName = String(filename || "").toLowerCase();
    const isWatchlist = lowerName.includes("watchlist");
    const items = [];

    for (const r of records) {
      const title = getField(r, "Name", "Title");
      if (!title) continue;
      const year = parseYear(getField(r, "Year"));
      const ratingRaw = Number(getField(r, "Rating"));
      const score = Number.isFinite(ratingRaw) && ratingRaw > 0
        ? Math.min(10, Math.round(ratingRaw * 2 * 2) / 2)
        : null;
      const watchedDate = parseDateIso(getField(r, "Watched Date", "Date"));
      const rewatch = /^(yes|true|1)$/i.test(getField(r, "Rewatch"));
      const tags = getField(r, "Tags");
      const review = getField(r, "Review");
      const notes = [review, tags ? `Tags: ${tags}` : ""].filter(Boolean).join("\n");

      items.push({
        source: "letterboxd",
        external_id: getField(r, "Letterboxd URI") || "",
        media_type: "movie",
        title,
        year,
        release_date: year || null,
        status: isWatchlist ? "future" : "past",
        score,
        progress: isWatchlist ? 0 : 1,
        unit_label: "min",
        repeats: rewatch ? 1 : 0,
        completed_at: isWatchlist ? null : watchedDate,
        notes,
        external_ids: {},
      });
    }
    return { format: "letterboxd", items };
  }

  // ---------------- 5. HowLongToBeat (HLTB) CSV ----------------
  function parseHltbCsv(text) {
    const { records } = parseCsvRows(text);
    const items = [];
    for (const r of records) {
      const title = getField(r, "Title", "Game", "Name");
      if (!title) continue;
      const rawStatus = getField(r, "Status", "List", "Category").toLowerCase();
      let status = "future";
      if (rawStatus.includes("playing")) status = "present";
      else if (rawStatus.includes("complete") || rawStatus.includes("beat")) status = "past";
      else if (rawStatus.includes("retire") || rawStatus.includes("drop")) status = "dropped";
      else if (rawStatus.includes("hold") || rawStatus.includes("pause")) status = "paused";

      const rawRating = Number(getField(r, "Review", "Rating", "Score"));
      let score = null;
      if (Number.isFinite(rawRating) && rawRating > 0) {
        score = rawRating > 10 ? Math.round((rawRating / 10) * 2) / 2 : Math.round(rawRating * 2) / 2;
      }

      const timeStr = getField(r, "Completion Time", "Time", "Main Story", "Playtime", "Length");
      const hrsMatch = String(timeStr).match(/(\d+(?:\.\d+)?)\s*h/i) || String(timeStr).match(/^(\d+(?:\.\d+)?)$/);
      const progress = hrsMatch ? Math.round(Number(hrsMatch[1])) : 0;
      const platform = getField(r, "Platform", "Platforms");

      items.push({
        source: "hltb",
        external_id: "",
        media_type: "game",
        title,
        status,
        score,
        progress,
        unit_label: "hrs",
        repeats: 0,
        completed_at: parseDateIso(getField(r, "Completed", "Date Completed")),
        notes: platform ? `Platform: ${platform}` : "",
        external_ids: {},
      });
    }
    return { format: "hltb", items };
  }

  // ---------------- 6. Yamtrack Native CSV ----------------
  const YAMTRACK_STATUS_MAP = {
    planning: "future",
    plan_to_watch: "future",
    plan_to_read: "future",
    future: "future",
    in_progress: "present",
    "in progress": "present",
    watching: "present",
    reading: "present",
    playing: "present",
    present: "present",
    completed: "past",
    past: "past",
    paused: "paused",
    on_hold: "paused",
    dropped: "dropped",
  };

  function parseYamtrackCsv(text) {
    const { records } = parseCsvRows(text);
    const itemsMap = new Map();

    for (const r of records) {
      const mediaType = (getField(r, "media_type") || "movie").toLowerCase();
      const source = (getField(r, "source") || "manual").toLowerCase();
      const mediaId = getField(r, "media_id");
      const title = getField(r, "title");
      if (!title) continue;

      const key = `${mediaType}::${source}::${mediaId || title.toLowerCase()}`;
      const status = YAMTRACK_STATUS_MAP[getField(r, "status").toLowerCase()] || "future";
      const scoreRaw = Number(getField(r, "score"));
      const score = Number.isFinite(scoreRaw) && scoreRaw > 0 ? Math.min(10, Math.round(scoreRaw * 2) / 2) : null;
      const progress = Number(getField(r, "progress")) || 0;
      const repeats = Number(getField(r, "repeats")) || 0;
      const startDate = parseDateIso(getField(r, "start_date"));
      const endDate = parseDateIso(getField(r, "end_date"));
      const notes = getField(r, "notes");
      const seasonRaw = getField(r, "season");
      const episodeRaw = getField(r, "episode");

      const extIds = {};
      if (source === "tmdb" && mediaId) extIds.tmdb = mediaId;
      if (source === "anilist" && mediaId) extIds.anilist = mediaId;
      if (source === "mal" && mediaId) extIds.mal = mediaId;
      if (source === "imdb" && mediaId) extIds.imdb = mediaId;

      if (!itemsMap.has(key)) {
        itemsMap.set(key, {
          source,
          external_id: mediaId,
          media_type: mediaType,
          title,
          status,
          score,
          progress,
          repeats,
          started_at: startDate,
          completed_at: endDate,
          notes,
          external_ids: extIds,
          seasons: [],
        });
      }

      const item = itemsMap.get(key);
      if (seasonRaw !== "" && episodeRaw !== "") {
        const sNum = Number(seasonRaw);
        const eNum = Number(episodeRaw);
        if (Number.isFinite(sNum) && Number.isFinite(eNum) && eNum >= 1) {
          let seasonObj = item.seasons.find((s) => s.season_number === sNum);
          if (!seasonObj) {
            seasonObj = { season_number: sNum, name: `Season ${sNum}`, episode_count: 0, watched_episodes: [], episodes: [] };
            item.seasons.push(seasonObj);
          }
          if (!seasonObj.watched_episodes.includes(eNum)) {
            seasonObj.watched_episodes.push(eNum);
            seasonObj.watched_episodes.sort((a, b) => a - b);
            seasonObj.episode_count = seasonObj.watched_episodes.length;
          }
          item.progress = item.seasons.reduce((sum, s) => sum + s.watched_episodes.length, 0);
        }
      }
    }

    return { format: "yamtrack", items: [...itemsMap.values()] };
  }

  // ---------------- Format Auto-Detection ----------------
  function detectCsvFormat(text, filename = "") {
    const { headers } = parseCsvRows(text);
    const hSet = new Set(headers.map((h) => h.toLowerCase()));
    const fn = String(filename || "").toLowerCase();

    if (hSet.has("media_type") && hSet.has("media_id")) return "yamtrack";
    if (hSet.has("exclusive shelf") && (hSet.has("book id") || hSet.has("isbn13"))) return "goodreads";
    if (hSet.has("const") && hSet.has("title type")) return "imdb";
    if (hSet.has("letterboxd uri") || (hSet.has("name") && hSet.has("year") && (hSet.has("watched date") || fn.includes("letterboxd")))) return "letterboxd";
    if (hSet.size === 2 && hSet.has("title") && hSet.has("date")) return "netflix";
    if (fn.includes("netflix")) return "netflix";
    if (fn.includes("goodreads")) return "goodreads";
    if (fn.includes("imdb")) return "imdb";
    if (fn.includes("hltb") || fn.includes("howlongtobeat") || hSet.has("completion time") || hSet.has("main story")) return "hltb";
    if (fn.includes("yamtrack")) return "yamtrack";
    return "unknown";
  }

  function parseCsv(text, format = "auto", filename = "") {
    const resolvedFormat = format && format !== "auto" ? format : detectCsvFormat(text, filename);
    switch (resolvedFormat) {
      case "goodreads": return parseGoodreadsCsv(text);
      case "netflix": return parseNetflixCsv(text);
      case "imdb": return parseImdbCsv(text);
      case "letterboxd": return parseLetterboxdCsv(text, filename);
      case "hltb": return parseHltbCsv(text);
      case "yamtrack": return parseYamtrackCsv(text);
      default:
        throw new Error("Could not detect CSV format. Select a specific format from the dropdown.");
    }
  }

  // ---------------- Pure Browser ZIP Reader (for Trakt ZIP exports) ----------------
  async function extractZipJsonEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);
    const entries = {};

    // Locate End of Central Directory record (0x06054b50)
    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) throw new Error("Invalid ZIP archive.");

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    let cdOffset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder("utf-8");

    for (let idx = 0; idx < totalEntries; idx++) {
      if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
      const method = view.getUint16(cdOffset + 10, true);
      const compSize = view.getUint32(cdOffset + 20, true);
      const nameLen = view.getUint16(cdOffset + 28, true);
      const extraLen = view.getUint16(cdOffset + 30, true);
      const commentLen = view.getUint16(cdOffset + 32, true);
      const localHeaderOffset = view.getUint32(cdOffset + 42, true);
      const name = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
      cdOffset += 46 + nameLen + extraLen + commentLen;

      if (!/\.json$/i.test(name)) continue;

      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressed = bytes.subarray(dataStart, dataStart + compSize);

      let rawBytes;
      if (method === 0) {
        rawBytes = compressed;
      } else if (method === 8 && typeof DecompressionStream !== "undefined") {
        const ds = new DecompressionStream("deflate-raw");
        const stream = new Blob([compressed]).stream().pipeThrough(ds);
        rawBytes = new Uint8Array(await new Response(stream).arrayBuffer());
      } else {
        continue;
      }

      try {
        entries[name.split("/").pop()] = JSON.parse(decoder.decode(rawBytes));
      } catch {
        // Skip unparseable JSON
      }
    }
    return entries;
  }

  async function parseTraktZip(fileOrBuffer) {
    const buffer = fileOrBuffer instanceof ArrayBuffer
      ? fileOrBuffer
      : await fileOrBuffer.arrayBuffer();
    const jsonFiles = await extractZipJsonEntries(buffer);
    const map = new Map();

    const upsert = (type, obj, patch = {}) => {
      if (!obj?.title) return;
      const ids = obj.ids || {};
      const key = `${type}:${ids.tmdb || ids.imdb || ids.trakt || obj.title.toLowerCase()}`;
      const extIds = {};
      if (ids.tmdb) extIds.tmdb = String(ids.tmdb);
      if (ids.imdb) extIds.imdb = String(ids.imdb);
      if (ids.tvdb) extIds.tvdb = String(ids.tvdb);

      const prev = map.get(key) || {
        source: ids.tmdb ? "tmdb" : "trakt",
        external_id: String(ids.tmdb || ids.trakt || ""),
        media_type: type,
        title: obj.title,
        year: obj.year ? String(obj.year) : "",
        release_date: obj.year ? String(obj.year) : null,
        status: "future",
        score: null,
        progress: 0,
        unit_label: type === "movie" ? "min" : "ep",
        repeats: 0,
        external_ids: extIds,
        seasons: [],
      };
      map.set(key, { ...prev, ...patch, external_ids: { ...prev.external_ids, ...extIds } });
    };

    for (const [filename, data] of Object.entries(jsonFiles)) {
      if (!Array.isArray(data)) continue;
      const fn = filename.toLowerCase();

      if (fn.includes("watched-history") || fn.includes("history")) {
        for (const row of data) {
          const watchedDate = parseDateIso(row.watched_at || row.last_watched_at);
          if (row.movie) {
            upsert("movie", row.movie, { status: "past", progress: 1, completed_at: watchedDate });
          } else if (row.show) {
            const ep = row.episode;
            const prevKey = `tv:${row.show.ids?.tmdb || row.show.ids?.imdb || row.show.ids?.trakt || row.show.title.toLowerCase()}`;
            upsert("tv", row.show, { status: "present", completed_at: watchedDate });
            if (ep && Number.isFinite(Number(ep.season)) && Number.isFinite(Number(ep.number))) {
              const showItem = map.get(prevKey);
              let sObj = showItem.seasons.find((s) => s.season_number === Number(ep.season));
              if (!sObj) {
                sObj = { season_number: Number(ep.season), name: `Season ${ep.season}`, episode_count: 0, watched_episodes: [], episodes: [] };
                showItem.seasons.push(sObj);
              }
              if (!sObj.watched_episodes.includes(Number(ep.number))) {
                sObj.watched_episodes.push(Number(ep.number));
                sObj.watched_episodes.sort((a, b) => a - b);
                sObj.episode_count = sObj.watched_episodes.length;
              }
              showItem.progress = showItem.seasons.reduce((sum, s) => sum + s.watched_episodes.length, 0);
            }
          }
        }
      } else if (fn.includes("watchlist")) {
        for (const row of data) {
          if (row.movie) upsert("movie", row.movie, { status: "future" });
          if (row.show) upsert("tv", row.show, { status: "future" });
        }
      } else if (fn.includes("ratings")) {
        for (const row of data) {
          const score = Number(row.rating) > 0 ? Number(row.rating) : null;
          if (!score) continue;
          if (row.movie) upsert("movie", row.movie, { score });
          if (row.show) upsert("tv", row.show, { score });
        }
      }
    }

    return { format: "trakt-zip", items: [...map.values()] };
  }

  const api = {
    parseCsvRows,
    detectCsvFormat,
    parseCsv,
    parseGoodreadsCsv,
    parseNetflixCsv,
    parseImdbCsv,
    parseLetterboxdCsv,
    parseHltbCsv,
    parseYamtrackCsv,
    parseTraktZip,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (globalScope) {
    globalScope.ArchiveParsers = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
