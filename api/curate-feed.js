// /api/curate-feed
// Vercel serverless function. Keeps GEMINI_API_KEY server-side —
// never expose it in frontend code.
//
// Scoped to the requesting user via THEIR OWN session token + RLS
// (not a service-role key) — the client sends its Supabase
// access_token, and Row Level Security in supabase/schema.sql does
// the actual scoping. This function never sees other users' rows.
//
// Env vars needed (set in Vercel project settings):
//   GEMINI_API_KEY
//   SUPABASE_URL
//   SUPABASE_ANON_KEY   (the public anon key — same one used client-side)

const GEMINI_MODEL = "gemini-3.5-flash";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  try {
    const { SUPABASE_URL, SUPABASE_ANON_KEY, GEMINI_API_KEY } = process.env;
    const { access_token } = req.body || {};
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !GEMINI_API_KEY) {
      return res.status(200).json(fallbackFeed("Server env vars not set yet — see .env.example"));
    }
    if (!access_token) {
      return res.status(200).json(fallbackFeed("Not signed in."));
    }

    // 1. Pull the archive — RLS scopes this to the signed-in user automatically.
    const itemsRes = await fetch(
      `${SUPABASE_URL}/rest/v1/items?select=id,category,slug,title,status,added_at,scheduled_for&order=added_at.desc&limit=500`,
      { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${access_token}` } }
    );
    const items = itemsRes.ok ? await itemsRes.json() : [];
    if (!items.length) return res.status(200).json(fallbackFeed("Archive is empty — add your first object."));

    // 2. Ask Gemini to pick + explain three shelves: today, needs_revisiting, popular.
    const prompt = `You curate a personal archive feed. Today's date is ${new Date().toISOString().slice(0,10)}.
Given this JSON array of archive items, return ONLY valid JSON (no prose) with this shape:
{"today": [ids...], "needs_revisiting": [ids...], "popular": [ids...]}
Rules: "today" = items added on this day in a previous year, or freshly added today.
"needs_revisiting" = older items (30+ days) not opened recently, worth resurfacing.
"popular" = items marked in_progress or with the richest notes.
Max 6 ids per list. Items:
${JSON.stringify(items.slice(0, 200))}`;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      }
    );

    if (!geminiRes.ok) return res.status(200).json(fallbackFeed("Gemini call failed — showing recency-based feed instead."));

    const geminiJson = await geminiRes.json();
    const text = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const ranked = safeParse(text);

    const byId = Object.fromEntries(items.map((i) => [i.id, i]));
    const pick = (ids) => (ids || []).map((id) => byId[id]).filter(Boolean);

    return res.status(200).json({
      today: pick(ranked.today),
      needs_revisiting: pick(ranked.needs_revisiting),
      popular: pick(ranked.popular),
      generated_at: new Date().toISOString(),
      model: GEMINI_MODEL,
    });
  } catch (err) {
    console.error(err);
    return res.status(200).json(fallbackFeed("Unexpected error — showing a safe fallback feed."));
  }
}

function safeParse(text) {
  try {
    const cleaned = text.replace(/```json|```/g, "").trim();
    return JSON.parse(cleaned);
  } catch {
    return {};
  }
}

function fallbackFeed(reason) {
  return { today: [], needs_revisiting: [], popular: [], generated_at: new Date().toISOString(), reason };
}
