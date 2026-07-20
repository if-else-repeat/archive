// ============================================================
// ARCHIVE — data layer. Every page goes through these functions only.
// ============================================================

window.ArchiveAPI = (function () {
  const cfg = window.ARCHIVE_CONFIG;
  const sb = window.archiveSupabase;
  const cats = window.ARCHIVE_CATEGORIES;
  const { slugify } = window.ArchiveConfigHelpers;

  const MOCK_TITLES = {
    movies: ["Interstellar", "Arrival", "Paprika", "The Zone of Interest"],
    "tv-shows": ["Severance", "The Bear", "Chernobyl"],
    anime: ["Evangelion", "Monster", "Mushishi"],
    youtube: ["Kurzgesagt — Entropy", "Veritasium — Why Gravity Is Not a Force"],
    books: ["The Dispossessed", "Sapiens", "Blindsight", "Norwegian Wood"],
    manga: ["Vagabond", "Vinland Saga"],
    articles: ["The Tail End — Wait But Why", "Ink & Switch — Local First"],
    "research-papers": ["Attention Is All You Need", "The Bitter Lesson"],
    magazines: ["Wired, March 2026", "MIT Tech Review Q1"],
    games: ["Disco Elysium", "Outer Wilds", "Hades"],
    music: ["In Rainbows", "To Pimp a Butterfly"],
    podcasts: ["Lex Fridman #412", "Dwarkesh — On Intelligence"],
    journal: ["On finishing what I start", "3am thought about Bihar"],
    quotes: ["The universe is not obligated to make sense to you."],
    ideas: ["What if search was a conversation"],
    people: ["Stephen Hawking", "Ursula K. Le Guin"],
    projects: ["Digital Garden v2", "DoubtLens polish pass"],
    collections: ["Films about time", "Bihar-rooted writing"],
  };

  function mockItemsFor(slug) {
    const titles = MOCK_TITLES[slug] || [];
    const arch = window.ArchiveConfigHelpers.archetypeFor(slug);
    return titles.map((title, i) => ({
      id: `${slug}-${i}`,
      category: slug,
      slug: slugify(title),
      title,
      status: arch.statuses[i % arch.statuses.length].value,
      poster_url: "",
      note: i === 0 ? "Still thinking about this one." : "",
      added_at: new Date(Date.now() - i * 86400000 * 3).toISOString(),
      scheduled_for: null,
    }));
  }

  function userId() { return window.__archiveUserId || null; }

  async function fetchCounts() {
    if (!sb || cfg.USE_MOCK_DATA) {
      const counts = {};
      cats.forEach((c) => (counts[c.slug] = (MOCK_TITLES[c.slug] || []).length));
      return counts;
    }
    const { data, error } = await sb.from("items").select("category, id").eq("user_id", userId());
    if (error) { console.error(error); return {}; }
    const counts = {};
    data.forEach((row) => (counts[row.category] = (counts[row.category] || 0) + 1));
    return counts;
  }

  async function fetchItems(slug, { sort = "recent", status = null } = {}) {
    if (!sb || cfg.USE_MOCK_DATA) return mockItemsFor(slug);
    let q = sb.from("items").select("*").eq("category", slug).eq("user_id", userId());
    if (status) q = q.eq("status", status);
    q = sort === "recent" ? q.order("added_at", { ascending: false }) : q.order("title");
    const { data, error } = await q;
    if (error) { console.error(error); return []; }
    return data;
  }

  // Plain reverse-chronological stream across every room — this is the Feed.
  async function fetchChronological(limit = 40) {
    if (!sb || cfg.USE_MOCK_DATA) {
      const all = cats.flatMap((c) => mockItemsFor(c.slug));
      return all.sort((a, b) => new Date(b.added_at) - new Date(a.added_at)).slice(0, limit);
    }
    const { data, error } = await sb.from("items").select("*").eq("user_id", userId()).order("added_at", { ascending: false }).limit(limit);
    if (error) { console.error(error); return []; }
    return data;
  }

  async function fetchItemBySlug(category, itemSlug) {
    if (!sb || cfg.USE_MOCK_DATA) return mockItemsFor(category).find((i) => i.slug === itemSlug) || null;
    const { data, error } = await sb.from("items").select("*").eq("category", category).eq("slug", itemSlug).eq("user_id", userId()).maybeSingle();
    if (error) { console.error(error); return null; }
    return data;
  }

  async function fetchLogs(itemId) {
    if (!sb || cfg.USE_MOCK_DATA) return [];
    const { data, error } = await sb.from("item_logs").select("*").eq("item_id", itemId).order("log_date", { ascending: false });
    if (error) { console.error(error); return []; }
    return data;
  }

  async function fetchMetadata(category, query, url = "") {
    try {
      const res = await fetch(cfg.FETCH_METADATA_ENDPOINT, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, query, url }),
      });
      return res.ok ? await res.json() : { found: false };
    } catch (e) { return { found: false }; }
  }

  // Upload a user-picked poster image. Supabase Storage if configured,
  // otherwise a base64 data URL so it still works in mock/dev mode.
  async function uploadPoster(file) {
    if (!file) return { ok: false };
    if (!sb || cfg.USE_MOCK_DATA) {
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ ok: true, url: reader.result });
        reader.readAsDataURL(file);
      });
    }
    const path = `${userId()}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9.]/g, "_")}`;
    const { error } = await sb.storage.from(cfg.STORAGE_BUCKET).upload(path, file);
    if (error) { console.error(error); return { ok: false, error }; }
    const { data } = sb.storage.from(cfg.STORAGE_BUCKET).getPublicUrl(path);
    return { ok: true, url: data.publicUrl };
  }

  async function addItem(item) {
    const payload = { ...item, slug: slugify(item.title || item.slug || ""), user_id: userId() };
    Object.keys(payload).forEach((k) => (payload[k] === "" || payload[k] === undefined) && delete payload[k]);
    if (!sb || cfg.USE_MOCK_DATA) { console.log("[Archive:mock] insert item ->", payload); return { ok: true, mock: true, data: [payload] }; }
    const { data, error } = await sb.from("items").insert([payload]).select();
    if (error) { console.error(error); return { ok: false, error }; }
    return { ok: true, data };
  }

  async function updateItem(id, patch) {
    if (!sb || cfg.USE_MOCK_DATA) { console.log("[Archive:mock] update item ->", id, patch); return { ok: true, mock: true }; }
    const { data, error } = await sb.from("items").update(patch).eq("id", id).select();
    if (error) { console.error(error); return { ok: false, error }; }
    return { ok: true, data };
  }

  async function addLog(itemId, note, { log_date = null, episode_no = null, page_no = null } = {}) {
    const payload = { item_id: itemId, note, user_id: userId() };
    if (log_date) payload.log_date = log_date;
    if (episode_no) payload.episode_no = episode_no;
    if (page_no) payload.page_no = page_no;
    if (!sb || cfg.USE_MOCK_DATA) { console.log("[Archive:mock] insert log ->", payload); return { ok: true, mock: true }; }
    const { data, error } = await sb.from("item_logs").insert([payload]).select();
    if (error) { console.error(error); return { ok: false, error }; }
    return { ok: true, data };
  }

  async function search(query) {
    if (!query || query.trim().length < 2) return [];
    if (!sb || cfg.USE_MOCK_DATA) {
      const all = cats.flatMap((c) => mockItemsFor(c.slug));
      return all.filter((i) => i.title.toLowerCase().includes(query.toLowerCase()));
    }
    const { data, error } = await sb.from("items").select("*").eq("user_id", userId()).ilike("title", `%${query}%`).limit(30);
    if (error) { console.error(error); return []; }
    return data;
  }

  return { fetchCounts, fetchItems, fetchChronological, fetchItemBySlug, fetchLogs, fetchMetadata, uploadPoster, addItem, updateItem, addLog, search };
})();
