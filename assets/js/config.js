// ============================================================
// ARCHIVE — central config
// Edit this file to add/rename/re-icon/recolor/regroup rooms.
// Real secrets (Gemini, search API) live server-side — never here.
// ============================================================

window.ARCHIVE_CONFIG = {
  SUPABASE_URL: "https://hfccsbdrvpsovefmlmlm.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhmY2NzYmRydnBzb3ZlZm1sbWxtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQzMTkzNDIsImV4cCI6MjA5OTg5NTM0Mn0.zZ9nXSsLtonTmBb1ie-9Fxg866IRz94-toHNoL3MGUI",
  STORAGE_BUCKET: "posters",              // create this public bucket in Supabase Storage for uploaded posters
  FETCH_METADATA_ENDPOINT: "/api/fetch-metadata",
  CURATE_FEED_ENDPOINT: "/api/curate-feed",
  GEMINI_MODEL: "gemini-3.5-flash",
  USE_MOCK_DATA: false,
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
      { value: "plan_to_watch", label: "Plan to Watch" },
      { value: "seen", label: "Seen" },
    ],
    dateField: (status) => (status === "plan_to_watch" ? { key: "scheduled_for", label: "Planned Date" } : { key: "finished_at", label: "Watched On" }),
    fetchable: true, gridStyle: "poster",
    log: { enabled: true, label: "Thoughts" },
  },
  watch_series: {
    statuses: [
      { value: "plan_to_watch", label: "Plan to Watch" },
      { value: "watching", label: "Watching" },
      { value: "completed", label: "Completed" },
      { value: "on_hold", label: "On Hold" },
    ],
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    log: { enabled: true, label: "Episode Thoughts", perEpisode: true },
  },
  read: {
    statuses: [
      { value: "want_to_read", label: "Want to Read" },
      { value: "reading", label: "Currently Reading" },
      { value: "read", label: "Read" },
      { value: "dnf", label: "Did Not Finish" },
    ],
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    log: { enabled: true, label: "Notes", perPage: true },
  },
  play: {
    statuses: [
      { value: "want_to_play", label: "Want to Play" },
      { value: "playing", label: "Playing" },
      { value: "completed", label: "Completed" },
      { value: "dropped", label: "Dropped" },
    ],
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    log: { enabled: true, label: "Thoughts" },
  },
  listen: {
    statuses: [
      { value: "want_to_listen", label: "Want to Listen" },
      { value: "listening", label: "Listening" },
      { value: "listened", label: "Listened" },
    ],
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: true, gridStyle: "poster",
    log: { enabled: true, label: "Thoughts", perEpisode: true },
  },
  link_watch: {
    statuses: [
      { value: "saved", label: "Saved" },
      { value: "watched", label: "Watched" },
    ],
    dateField: () => ({ key: "finished_at", label: "Watched On" }),
    fetchable: true, fetchByUrl: true, gridStyle: "horizontal",
    log: { enabled: true, label: "Thoughts" },
  },
  link_read: {
    statuses: [
      { value: "to_read", label: "To Read" },
      { value: "read", label: "Read" },
    ],
    dateField: () => ({ key: "finished_at", label: "Read On" }),
    fetchable: true, fetchByUrl: true, gridStyle: "poster",
    log: { enabled: true, label: "Highlights / Notes" },
  },
  entity: {
    statuses: [{ value: "kept", label: "Kept" }],
    dateField: () => null,
    fetchable: false, gridStyle: "info",
    log: { enabled: true, label: "Notes" },
  },
  text: {
    statuses: [{ value: "kept", label: "Kept" }],
    dateField: () => null,
    fetchable: false, gridStyle: "info",
    log: { enabled: false },
  },
  project: {
    statuses: [
      { value: "idea", label: "Idea" },
      { value: "building", label: "Building" },
      { value: "shipped", label: "Shipped" },
      { value: "shelved", label: "Shelved" },
    ],
    dateField: () => ({ key: "started_at", label: "Started" }),
    fetchable: false, gridStyle: "info",
    log: { enabled: true, label: "Log" },
  },
  collection: {
    statuses: [{ value: "kept", label: "Kept" }],
    dateField: () => null,
    fetchable: false, gridStyle: "info",
    log: { enabled: false },
  },
};

// ============================================================
// The 18 rooms. group -> ARCHIVE_GROUPS key (drives color).
// ============================================================
window.ARCHIVE_CATEGORIES = [
  { slug: "movies",          label: "Movies",          icon: "movie",          group: "watch",  archetype: "watch_once"   },
  { slug: "tv-shows",        label: "TV Shows",        icon: "tv",             group: "watch",  archetype: "watch_series" },
  { slug: "anime",           label: "Anime",           icon: "animation",      group: "watch",  archetype: "watch_series" },
  { slug: "youtube",         label: "YouTube",         icon: "smart_display",  group: "watch",  archetype: "link_watch"   },
  { slug: "books",           label: "Books",           icon: "book",           group: "read",   archetype: "read"         },
  { slug: "manga",           label: "Manga",           icon: "auto_stories",   group: "read",   archetype: "read"         },
  { slug: "articles",        label: "Articles",        icon: "article",        group: "read",   archetype: "link_read"    },
  { slug: "research-papers", label: "Research Papers", icon: "science",        group: "read",   archetype: "link_read"    },
  { slug: "magazines",       label: "Magazines",       icon: "newspaper",      group: "read",   archetype: "link_read"    },
  { slug: "games",           label: "Games",           icon: "sports_esports", group: "play",   archetype: "play"         },
  { slug: "music",           label: "Music",           icon: "music_note",     group: "listen", archetype: "listen"       },
  { slug: "podcasts",        label: "Podcasts",        icon: "podcasts",       group: "listen", archetype: "listen"       },
  { slug: "journal",         label: "Journal",         icon: "edit_note",      group: "write",  archetype: "text"         },
  { slug: "quotes",          label: "Quotes",          icon: "format_quote",   group: "write",  archetype: "text"         },
  { slug: "ideas",           label: "Ideas",           icon: "lightbulb",      group: "write",  archetype: "text"         },
  { slug: "people",          label: "People",          icon: "person",         group: "life",   archetype: "entity"       },
  { slug: "projects",        label: "Projects",        icon: "construction",   group: "life",   archetype: "project"      },
  { slug: "collections",     label: "Collections",     icon: "folder_special", group: "life",   archetype: "collection"   },
];

window.ArchiveConfigHelpers = {
  categoryFor(slug) { return window.ARCHIVE_CATEGORIES.find((c) => c.slug === slug); },
  archetypeFor(slug) {
    const cat = this.categoryFor(slug);
    return cat ? window.ARCHIVE_ARCHETYPES[cat.archetype] : null;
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
