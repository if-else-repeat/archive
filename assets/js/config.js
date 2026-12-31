// ============================================================
// ARCHIVE — central config
// Edit this file to add/rename/re-icon/recolor/regroup rooms.
// Real secrets (Gemini, search API) live server-side — never here.
// ============================================================

window.ARCHIVE_CONFIG = {
  FIREBASE_CONFIG: {
    apiKey: "AIzaSyBtpVXQNWb64lvG3qJfEiYFFlFr9Sk5YBc",
    authDomain: "prm-archive.firebaseapp.com",
    projectId: "prm-archive",
    storageBucket: "prm-archive.firebasestorage.app",
    messagingSenderId: "952469573120",
    appId: "1:952469573120:web:4169e90c2c263ae78192e5",
  },
  // Single-user lock: only this Google account can sign in.
  ALLOWED_OWNER_EMAIL: "prm4672@gmail.com",
  // Google OAuth scope requested on sign-in for Google Drive Archive_Data/ sync
  GOOGLE_DRIVE_SCOPE: "https://www.googleapis.com/auth/drive.file",
  FETCH_METADATA_ENDPOINT: "/api/fetch-metadata",
  FETCH_EPISODES_ENDPOINT: "/api/fetch-episodes",
  PROXY_IMAGE_ENDPOINT: "/api/proxy-image",
  SIMKL_AUTH_ENDPOINT: "/api/simkl-auth",
  SIMKL_SYNC_ENDPOINT: "/api/simkl-sync",
  SIMKL_REDIRECT_URI: "https://archive.oldmill.in/api/simkl-auth?action=callback",
  IMPORT_SOURCE_ENDPOINT: "/api/import-source",
  RESOLVE_BATCH_ENDPOINT: "/api/resolve-batch",
  CURATE_FEED_ENDPOINT: "/api/curate-feed",
  GEMINI_MODEL: "gemini-3.5-flash",
  USE_MOCK_DATA: false,
};

// ============================================================
// Plain-spoken status config (stored DB keys stay unchanged:
// future, present, past, paused, dropped).
// ============================================================
window.ARCHIVE_STATUSES = [
  { value: "future",  label: "Queued",  short: "Queued"  },
  { value: "present", label: "Active",  short: "Active"  },
  { value: "past",    label: "Done",    short: "Done"    },
  { value: "paused",  label: "Paused",  short: "Paused"  },
  { value: "dropped", label: "Dropped", short: "Dropped" },
];

// Canonical media-type status definitions (allowed list + display labels)
window.MEDIA_STATUS_CONFIG = {
  movie: {
    allowed: ["future", "past", "dropped"],
    labels: {
      future: "To Watch",
      present: "Watching",
      past: "Watched",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Watched",
    startedLabel: "Started",
    completedLabel: "Watched",
    repeatLabel: "Rewatched / Repeated",
  },
  tv: {
    allowed: ["future", "present", "past", "paused", "dropped"],
    labels: {
      future: "To Watch",
      present: "Watching",
      past: "Watched",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Watched",
    startedLabel: "Started",
    completedLabel: "Watched",
    repeatLabel: "Rewatched / Repeated",
  },
  anime: {
    allowed: ["future", "present", "past", "paused", "dropped"],
    labels: {
      future: "To Watch",
      present: "Watching",
      past: "Watched",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Watched",
    startedLabel: "Started",
    completedLabel: "Watched",
    repeatLabel: "Rewatched / Repeated",
  },
  book: {
    allowed: ["future", "present", "past", "paused", "dropped"],
    labels: {
      future: "To Read",
      present: "Reading",
      past: "Read",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Read",
    startedLabel: "Started",
    completedLabel: "Read",
    repeatLabel: "Reread / Repeated",
  },
  manga: {
    allowed: ["future", "present", "past", "paused", "dropped"],
    labels: {
      future: "To Read",
      present: "Reading",
      past: "Read",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Read",
    startedLabel: "Started",
    completedLabel: "Read",
    repeatLabel: "Reread / Repeated",
  },
  comic: {
    allowed: ["future", "present", "past", "paused", "dropped"],
    labels: {
      future: "To Read",
      present: "Reading",
      past: "Read",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Read",
    startedLabel: "Started",
    completedLabel: "Read",
    repeatLabel: "Reread / Repeated",
  },
  game: {
    allowed: ["future", "present", "past", "paused", "dropped"],
    labels: {
      future: "To Play",
      present: "Playing",
      past: "Played",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Played",
    startedLabel: "Started",
    completedLabel: "Played",
    repeatLabel: "Replayed / Repeated",
  },
  boardgame: {
    allowed: ["future", "present", "past", "paused", "dropped"],
    labels: {
      future: "To Play",
      present: "Playing",
      past: "Played",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Played",
    startedLabel: "Started",
    completedLabel: "Played",
    repeatLabel: "Replayed / Repeated",
  },
  youtube: {
    allowed: ["future", "past"],
    labels: {
      future: "Later",
      present: "Watching",
      past: "Watched",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Watched",
    startedLabel: "Started",
    completedLabel: "Watched",
    repeatLabel: "Rewatched / Repeated",
  },
  listen: {
    allowed: ["future", "present", "past", "paused", "dropped"],
    labels: {
      future: "To Listen",
      present: "Listening",
      past: "Listened",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Listened",
    startedLabel: "Started",
    completedLabel: "Listened",
    repeatLabel: "Repeated",
  },
  read_link: {
    allowed: ["future", "past"],
    labels: {
      future: "To Read",
      present: "Reading",
      past: "Read",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Read",
    startedLabel: "Started",
    completedLabel: "Read",
    repeatLabel: "Reread / Repeated",
  },
  documentary: {
    allowed: ["future", "past", "dropped"],
    labels: {
      future: "To Watch",
      present: "Watching",
      past: "Watched",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Watched",
    startedLabel: "Started",
    completedLabel: "Watched",
    repeatLabel: "Rewatched / Repeated",
  },
  default: {
    allowed: ["future", "present", "past", "paused", "dropped"],
    labels: {
      future: "Queued",
      present: "Active",
      past: "Done",
      paused: "Paused",
      dropped: "Dropped",
    },
    completedVerb: "Finished",
    startedLabel: "Started",
    completedLabel: "Finished",
    repeatLabel: "Repeated",
  },
};

const MEDIA_TYPE_ALIAS = {
  movies: "movie",
  movie: "movie",
  "tv-shows": "tv",
  tv: "tv",
  anime: "anime",
  documentaries: "documentary",
  documentary: "documentary",
  books: "book",
  book: "book",
  manga: "manga",
  comics: "comic",
  comic: "comic",
  games: "game",
  game: "game",
  boardgames: "boardgame",
  "board-games": "boardgame",
  boardgame: "boardgame",
  youtube: "youtube",
  video: "youtube",
  youtube_short: "youtube",
  "youtube-shorts": "youtube",
  short: "youtube",
  shorts: "youtube",
  music: "listen",
  album: "listen",
  podcasts: "listen",
  podcast: "listen",
  articles: "read_link",
  article: "read_link",
  "research-papers": "read_link",
  magazines: "read_link",
};

// Graceful mapping from legacy status keys to canonical DB keys
window.ARCHIVE_LEGACY_STATUS_MAP = {
  plan_to_watch: "future",
  want_to_read: "future",
  want_to_play: "future",
  want_to_listen: "future",
  to_read: "future",
  saved: "future",
  idea: "future",
  watching: "present",
  reading: "present",
  playing: "present",
  listening: "present",
  building: "present",
  seen: "past",
  completed: "past",
  read: "past",
  listened: "past",
  watched: "past",
  shipped: "past",
  kept: "past",
  on_hold: "paused",
  shelved: "paused",
  dnf: "dropped",
  dropped: "dropped",
  future: "future",
  present: "present",
  past: "past",
  paused: "paused",
};

function resolveMediaStatusKey(mediaTypeOrSlug) {
  if (!mediaTypeOrSlug) return "default";
  const key = String(mediaTypeOrSlug).trim().toLowerCase();
  if (MEDIA_TYPE_ALIAS[key]) return MEDIA_TYPE_ALIAS[key];
  if (window.MEDIA_STATUS_CONFIG[key]) return key;
  return "default";
}

window.getAllowedStatuses = function getAllowedStatuses(mediaTypeOrSlug) {
  const cfgKey = resolveMediaStatusKey(mediaTypeOrSlug);
  const cfg = window.MEDIA_STATUS_CONFIG[cfgKey] || window.MEDIA_STATUS_CONFIG.default;
  return cfg.allowed.map((value) => ({ value, label: cfg.labels[value] || value }));
};

window.getStatusLabel = function getStatusLabel(mediaTypeOrSlug, status) {
  const normalized = window.ArchiveConfigHelpers
    ? window.ArchiveConfigHelpers.normalizeStatus(status)
    : (window.ARCHIVE_LEGACY_STATUS_MAP[String(status || "").trim().toLowerCase()] || "future");
  const cfgKey = resolveMediaStatusKey(mediaTypeOrSlug);
  const cfg = window.MEDIA_STATUS_CONFIG[cfgKey] || window.MEDIA_STATUS_CONFIG.default;
  return cfg.labels[normalized] || window.MEDIA_STATUS_CONFIG.default.labels[normalized] || normalized;
};

// ============================================================
// Groups: rooms cluster visually by color.
// ============================================================
window.ARCHIVE_GROUPS = {
  watch:  { label: "Watch",  color: "#FF4D3D" },
  read:   { label: "Read",   color: "#2FB8E0" },
  play:   { label: "Play",   color: "#8FE02F" },
  listen: { label: "Listen", color: "#C24DFF" },
  write:  { label: "Write",  color: "#FFC93D" },
  life:   { label: "Life",   color: "#2FE0A8" },
};

// ============================================================
// Archetypes: drives Add/Edit modal fields and room grid layout.
// gridStyle: "poster" (3-per-row vertical) | "horizontal" (2-per-row) | "info" (text cards)
// ============================================================
window.ARCHIVE_ARCHETYPES = {
  watch_once: {
    statuses: window.getAllowedStatuses("movie"),
    dateField: (status) => (status === "future" ? { key: "started_at", label: "Started" } : { key: "completed_at", label: "Watched" }),
    fetchable: true, gridStyle: "poster",
    unitLabel: "min",
    log: { enabled: true, label: "Thoughts" },
  },
  watch_series: {
    statuses: window.getAllowedStatuses("tv"),
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    unitLabel: "ep",
    log: { enabled: true, label: "Episode Thoughts", perEpisode: true },
  },
  read: {
    statuses: window.getAllowedStatuses("book"),
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    unitLabel: "pages",
    log: { enabled: true, label: "Notes", perPage: true },
  },
  play: {
    statuses: window.getAllowedStatuses("game"),
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    unitLabel: "hrs",
    log: { enabled: true, label: "Thoughts" },
  },
  listen: {
    statuses: window.getAllowedStatuses("listen"),
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    unitLabel: "ep",
    log: { enabled: true, label: "Thoughts", perEpisode: true },
  },
  link_watch: {
    statuses: window.getAllowedStatuses("youtube"),
    dateField: () => ({ key: "completed_at", label: "Watched" }),
    fetchable: true, fetchByUrl: true, gridStyle: "horizontal",
    log: { enabled: true, label: "Thoughts" },
  },
  link_read: {
    statuses: window.getAllowedStatuses("read_link"),
    dateField: () => ({ key: "completed_at", label: "Read" }),
    fetchable: true, fetchByUrl: true, gridStyle: "poster",
    log: { enabled: true, label: "Highlights / Notes" },
  },
  entity: {
    statuses: [{ value: "past", label: "Done" }],
    dateField: () => null,
    fetchable: false, gridStyle: "info",
    log: { enabled: true, label: "Notes" },
  },
  text: {
    statuses: [{ value: "past", label: "Done" }],
    dateField: () => null,
    fetchable: false, gridStyle: "info",
    log: { enabled: false },
  },
  project: {
    statuses: window.getAllowedStatuses("default"),
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: false, gridStyle: "info",
    log: { enabled: true, label: "Log" },
  },
  collection: {
    statuses: [{ value: "past", label: "Done" }],
    dateField: () => null,
    fetchable: false, gridStyle: "info",
    log: { enabled: false },
  },
};

// ============================================================
// Rooms. group -> ARCHIVE_GROUPS key (drives color).
// ============================================================
window.ARCHIVE_CATEGORIES = [
  { slug: "movies",          label: "Movies",          icon: "movie",          group: "watch",  archetype: "watch_once",   mediaType: "movie" },
  { slug: "tv-shows",        label: "TV Shows",        icon: "tv",             group: "watch",  archetype: "watch_series", mediaType: "tv" },
  { slug: "anime",           label: "Anime",           icon: "animation",      group: "watch",  archetype: "watch_series", mediaType: "anime" },
  { slug: "youtube",         label: "YouTube",         icon: "smart_display",  group: "watch",  archetype: "link_watch",   mediaType: "video" },
  { slug: "books",           label: "Books",           icon: "book",           group: "read",   archetype: "read",         mediaType: "book" },
  { slug: "manga",           label: "Manga",           icon: "auto_stories",   group: "read",   archetype: "read",         mediaType: "manga" },
  { slug: "comics",          label: "Comics",          icon: "menu_book",      group: "read",   archetype: "read",         mediaType: "comic" },
  { slug: "articles",        label: "Articles",        icon: "article",        group: "read",   archetype: "link_read" },
  { slug: "research-papers", label: "Research Papers", icon: "science",        group: "read",   archetype: "link_read" },
  { slug: "magazines",       label: "Magazines",       icon: "newspaper",      group: "read",   archetype: "link_read" },
  { slug: "games",           label: "Games",           icon: "sports_esports", group: "play",   archetype: "play",         mediaType: "game" },
  { slug: "boardgames",      label: "Board Games",     icon: "casino",         group: "play",   archetype: "play",         mediaType: "boardgame" },
  { slug: "music",           label: "Music",           icon: "music_note",     group: "listen", archetype: "listen" },
  { slug: "podcasts",        label: "Podcasts",        icon: "podcasts",       group: "listen", archetype: "listen" },
  { slug: "journal",         label: "Journal",         icon: "edit_note",      group: "write",  archetype: "text" },
  { slug: "quotes",          label: "Quotes",          icon: "format_quote",   group: "write",  archetype: "text" },
  { slug: "ideas",           label: "Ideas",           icon: "lightbulb",      group: "write",  archetype: "text" },
  { slug: "people",          label: "People",          icon: "person",         group: "life",   archetype: "entity" },
  { slug: "projects",        label: "Projects",        icon: "construction",   group: "life",   archetype: "project" },
  { slug: "collections",     label: "Collections",     icon: "folder_special", group: "life",   archetype: "collection" },
];

// ============================================================
// Fixed media aspect ratios (Width : Height) used globally
// across Home, Library, Search, and Detail pages.
// ============================================================
window.MEDIA_ASPECT_RATIOS = {
  movie:         { css: "2 / 3",  className: "aspect-ratio-2-3",  ratio: 2 / 3 },
  tv:            { css: "2 / 3",  className: "aspect-ratio-2-3",  ratio: 2 / 3 },
  anime:         { css: "2 / 3",  className: "aspect-ratio-2-3",  ratio: 2 / 3 },
  documentary:   { css: "2 / 3",  className: "aspect-ratio-2-3",  ratio: 2 / 3 },
  book:          { css: "2 / 3",  className: "aspect-ratio-2-3",  ratio: 2 / 3 },
  manga:         { css: "2 / 3",  className: "aspect-ratio-2-3",  ratio: 2 / 3 },
  game:          { css: "3 / 4",  className: "aspect-ratio-3-4",  ratio: 3 / 4 },
  youtube:       { css: "16 / 9", className: "aspect-ratio-16-9", ratio: 16 / 9 },
  youtube_short: { css: "9 / 16", className: "aspect-ratio-9-16", ratio: 9 / 16 },
  podcast:       { css: "1 / 1",  className: "aspect-ratio-1-1",  ratio: 1 },
  music:         { css: "1 / 1",  className: "aspect-ratio-1-1",  ratio: 1 },
  article:       { css: "16 / 9", className: "aspect-ratio-16-9", ratio: 16 / 9 },
};

const MEDIA_ASPECT_ALIAS = {
  movies: "movie",
  movie: "movie",
  "tv-shows": "tv",
  tv: "tv",
  anime: "anime",
  documentaries: "documentary",
  documentary: "documentary",
  books: "book",
  book: "book",
  manga: "manga",
  comics: "manga",
  comic: "manga",
  games: "game",
  game: "game",
  boardgames: "game",
  boardgame: "game",
  youtube: "youtube",
  video: "youtube",
  youtube_short: "youtube_short",
  "youtube-shorts": "youtube_short",
  short: "youtube_short",
  shorts: "youtube_short",
  podcasts: "podcast",
  podcast: "podcast",
  music: "music",
  album: "music",
  articles: "article",
  article: "article",
  "research-papers": "article",
  magazines: "article",
};

window.getMediaAspectRatio = function getMediaAspectRatio(mediaTypeOrSlug) {
  const raw = String(mediaTypeOrSlug || "").trim().toLowerCase();
  const key = MEDIA_ASPECT_ALIAS[raw] || raw;
  return window.MEDIA_ASPECT_RATIOS[key] || window.MEDIA_ASPECT_RATIOS.movie;
};

window.ArchiveConfigHelpers = {
  categoryFor(slug) { return window.ARCHIVE_CATEGORIES.find((c) => c.slug === slug); },
  categoryForMediaType(mediaType) {
    return window.ARCHIVE_CATEGORIES.find((c) => c.mediaType === mediaType) || null;
  },
  archetypeFor(slug) {
    const cat = this.categoryFor(slug);
    return cat ? window.ARCHIVE_ARCHETYPES[cat.archetype] : null;
  },
  mediaAspectRatio(mediaTypeOrSlug) {
    return window.getMediaAspectRatio(mediaTypeOrSlug);
  },
  normalizeStatus(raw) {
    if (!raw || typeof raw !== "string") return "future";
    const key = raw.trim().toLowerCase();
    return window.ARCHIVE_LEGACY_STATUS_MAP[key] || "future";
  },
  mediaStatusConfig(mediaTypeOrSlug) {
    const cfgKey = resolveMediaStatusKey(mediaTypeOrSlug);
    return window.MEDIA_STATUS_CONFIG[cfgKey] || window.MEDIA_STATUS_CONFIG.default;
  },
  getAllowedStatuses(mediaTypeOrSlug) {
    return window.getAllowedStatuses(mediaTypeOrSlug);
  },
  getStatusLabel(mediaTypeOrSlug, status) {
    return window.getStatusLabel(mediaTypeOrSlug, status);
  },
  statusLabel(raw, mediaTypeOrSlug = null) {
    return window.getStatusLabel(mediaTypeOrSlug, raw);
  },
  completedVerb(mediaTypeOrSlug) {
    return this.mediaStatusConfig(mediaTypeOrSlug).completedVerb || "Finished";
  },
  groupColor(groupKey) {
    return (window.ARCHIVE_GROUPS[groupKey] || {}).color || "#FFFFFF";
  },
  slugify(title) {
    return (title || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  },
  groupedCategories() {
    const groups = {};
    window.ARCHIVE_CATEGORIES.forEach((c) => {
      groups[c.group] = groups[c.group] || [];
      groups[c.group].push(c);
    });
    return Object.entries(window.ARCHIVE_GROUPS).map(([key, meta]) => ({ key, ...meta, rooms: groups[key] || [] }));
  },
};
