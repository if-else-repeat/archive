// Requires the Supabase UMD script to be loaded on the page first:
// <script src="https://unpkg.com/@supabase/supabase-js@2"></script>

window.archiveSupabase = (function () {
  const cfg = window.ARCHIVE_CONFIG;
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || typeof supabase === "undefined") {
    console.warn("[Archive] Supabase not configured yet — running on mock data. Fill SUPABASE_URL / SUPABASE_ANON_KEY in assets/js/config.js");
    return null;
  }
  try {
    return supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  } catch (e) {
    console.error("[Archive] SUPABASE_URL is malformed — check assets/js/config.js. It must look like https://xxxx.supabase.co with no trailing slash.", e);
    return null;
  }
})();
