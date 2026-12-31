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
// Archive Status Namology (Future / Present / Past)
// Rename labels here anytime without changing stored status keys.
// ============================================================
window.ARCHIVE_STATUSES = [
  { value: "future",  label: "Future",  short: "Future"  }, // Planning
  { value: "present", label: "Present", short: "Present" }, // In Progress
  { value: "past",    label: "Past",    short: "Past"    }, // Completed
  { value: "paused",  label: "Paused",  short: "Paused"  },
  { value: "dropped", label: "Dropped", short: "Dropped" },
];

// Graceful mapping from legacy status keys to Future / Present / Past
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

// ============================================================
// Groups — rooms cluster visually by color. This is the "color
// code everything from basics" system: every room in a group is
// the exact same color, so the Library reads as clusters, not 18
// random tiles.
// ============================================================
window.ARCHIVE_GROUPS = {
  watch:  { label: "Watch",  color: "#FF4D3D" },  // movies, tv, anime, youtube
  read:   { label: "Read",   color: "#2FB8E0" },  // books, manga, articles, research, magazines
  play:   { label: "Play",   color: "#8FE02F" },  // games
  listen: { label: "Listen", color: "#C24DFF" },  // music, podcasts
  write:  { label: "Write",  color: "#FFC93D" },  // journal, quotes, ideas
  life:   { label: "Life",   color: "#2FE0A8" },  // people, projects, collections
};

// ============================================================
// Archetypes — every room is one of these shapes. Drives the
// Add form fields AND the room-detail grid layout.
// gridStyle: "poster" (3-per-row vertical) | "horizontal" (2-per-row) | "info" (text cards)
// ============================================================
window.ARCHIVE_ARCHETYPES = {
  watch_once: {
    statuses: [
      { value: "future",  label: "Future" },
      { value: "present", label: "Present" },
      { value: "past",    label: "Past" },
      { value: "paused",  label: "Paused" },
      { value: "dropped", label: "Dropped" },
    ],
    dateField: (status) => (status === "future" ? { key: "started_at", label: "Started" } : { key: "completed_at", label: "Completed" }),
    fetchable: true, gridStyle: "poster",
    unitLabel: "min",
    log: { enabled: true, label: "Thoughts" },
  },
  watch_series: {
    statuses: [
      { value: "future",  label: "Future" },
      { value: "present", label: "Present" },
      { value: "past",    label: "Past" },
      { value: "paused",  label: "Paused" },
      { value: "dropped", label: "Dropped" },
    ],
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    unitLabel: "ep",
    log: { enabled: true, label: "Episode Thoughts", perEpisode: true },
  },
  read: {
    statuses: [
      { value: "future",  label: "Future" },
      { value: "present", label: "Present" },
      { value: "past",    label: "Past" },
      { value: "paused",  label: "Paused" },
      { value: "dropped", label: "Dropped" },
    ],
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    unitLabel: "pages",
    log: { enabled: true, label: "Notes", perPage: true },
  },
  play: {
    statuses: [
      { value: "future",  label: "Future" },
      { value: "present", label: "Present" },
      { value: "past",    label: "Past" },
      { value: "paused",  label: "Paused" },
      { value: "dropped", label: "Dropped" },
    ],
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    unitLabel: "hrs",
    log: { enabled: true, label: "Thoughts" },
  },
  listen: {
    statuses: [
      { value: "future",  label: "Future" },
      { value: "present", label: "Present" },
      { value: "past",    label: "Past" },
      { value: "paused",  label: "Paused" },
      { value: "dropped", label: "Dropped" },
    ],
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    unitLabel: "ep",
    log: { enabled: true, label: "Thoughts", perEpisode: true },
  },
  link_watch: {
    statuses: [
      { value: "future", label: "Future" },
      { value: "past",   label: "Past" },
    ],
    dateField: () => ({ key: "completed_at", label: "Completed" }),
    fetchable: true, fetchByUrl: true, gridStyle: "horizontal",
    log: { enabled: true, label: "Thoughts" },
  },
  link_read: {
    statuses: [
      { value: "future", label: "Future" },
      { value: "past",   label: "Past" },
    ],
    dateField: () => ({ key: "completed_at", label: "Completed" }),
    fetchable: true, fetchByUrl: true, gridStyle: "poster",
    log: { enabled: true, label: "Highlights / Notes" },
  },
  entity: {
    statuses: [{ value: "past", label: "Past" }],
    dateField: () => null,
    fetchable: false, gridStyle: "info",
    log: { enabled: true, label: "Notes" },
  },
  text: {
    statuses: [{ value: "past", label: "Past" }],
    dateField: () => null,
    fetchable: false, gridStyle: "info",
    log: { enabled: false },
  },
  project: {
    statuses: [
      { value: "future",  label: "Future" },
      { value: "present", label: "Present" },
      { value: "past",    label: "Past" },
      { value: "paused",  label: "Paused" },
      { value: "dropped", label: "Dropped" },
    ],
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: false, gridStyle: "info",
    log: { enabled: true, label: "Log" },
  },
  collection: {
    statuses: [{ value: "past", label: "Past" }],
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

window.ArchiveConfigHelpers = {
  categoryFor(slug) { return window.ARCHIVE_CATEGORIES.find((c) => c.slug === slug); },
  categoryForMediaType(mediaType) {
    return window.ARCHIVE_CATEGORIES.find((c) => c.mediaType === mediaType) || null;
  },
  archetypeFor(slug) {
    const cat = this.categoryFor(slug);
    return cat ? window.ARCHIVE_ARCHETYPES[cat.archetype] : null;
  },
  normalizeStatus(raw) {
    if (!raw || typeof raw !== "string") return "future";
    const key = raw.trim().toLowerCase();
    return window.ARCHIVE_LEGACY_STATUS_MAP[key] || "future";
  },
  statusLabel(raw) {
    const key = this.normalizeStatus(raw);
    const found = (window.ARCHIVE_STATUSES || []).find((s) => s.value === key);
    return found ? found.label : key;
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
