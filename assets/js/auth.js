// ============================================================
// ARCHIVE — auth
// Simple email + password via Supabase Auth. Every page (except
// login.html) calls ArchiveAuth.requireAuth() before rendering.
// ============================================================

window.ArchiveAuth = (function () {
  const sb = window.archiveSupabase;

  async function getSession() {
    if (!sb) return null; // mock mode — treated as logged in below
    const { data } = await sb.auth.getSession();
    return data.session;
  }

  async function requireAuth() {
    if (!sb) { revealApp(); return { mock: true, email: "demo@archive.local" }; }
    const session = await getSession();
    if (!session) {
      // stay behind the gate — we're navigating away, nothing should flash
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
      return null;
    }
    revealApp();
    return session.user;
  }

  function revealApp() {
    const gate = document.getElementById("auth-gate");
    if (gate) gate.remove();
  }

  function describeError(error) {
    if (!error) return "Unknown error";
    const parts = [];
    if (error.status) parts.push(`HTTP ${error.status}`);
    if (error.name) parts.push(error.name);
    if (error.message) parts.push(error.message);
    return parts.length ? parts.join(" — ") : JSON.stringify(error);
  }

  async function signIn(email, password) {
    if (!sb) return { ok: false, error: "Supabase not configured yet." };
    try {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      return error ? { ok: false, error: describeError(error) } : { ok: true };
    } catch (e) {
      return { ok: false, error: `Network/client error — ${e.message || e}` };
    }
  }

  async function signUp(email, password) {
    if (!sb) return { ok: false, error: "Supabase not configured yet." };
    try {
      const { data, error } = await sb.auth.signUp({ email, password });
      if (error) return { ok: false, error: describeError(error) };
      return { ok: true, needsConfirmation: !data.session };
    } catch (e) {
      return { ok: false, error: `Network/client error — ${e.message || e}` };
    }
  }

  async function signOut() {
    if (sb) await sb.auth.signOut();
    window.location.href = "/login";
  }

  return { requireAuth, signIn, signUp, signOut, getSession, revealApp };
})();
