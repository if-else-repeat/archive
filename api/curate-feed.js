// /api/curate-feed
// Vercel serverless function (currently unused — the Feed is plain
// chronological). Kept as a clean placeholder until Step 2 connects
// Google Drive Archive_Data/ sync.

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  return res.status(200).json({
    today: [],
    needs_revisiting: [],
    popular: [],
    generated_at: new Date().toISOString(),
    reason: "Feed curation is paused while migrating storage to Google Drive.",
  });
}
