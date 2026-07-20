// ============================================================
// ARCHIVE — Profile
// Simple: who you are, a couple of stats that matter, settings.
// ============================================================

async function renderProfile() {
  const counts = await window.ArchiveAPI.fetchCounts();
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const activeRooms = Object.values(counts).filter((c) => c > 0).length;
  document.getElementById("stat-total").textContent = total;
  document.getElementById("stat-active").textContent = activeRooms;
}

window.addEventListener("DOMContentLoaded", async () => {
  const user = await window.ArchiveAuth.requireAuth();
  if (user) {
    window.__archiveUserId = user.id || null;
    const email = user.email || "demo@archive.local";
    const initial = email.charAt(0).toUpperCase();
    document.getElementById("profile-email").textContent = email;
    document.getElementById("profile-initial").textContent = initial;
  }
  ArchiveUI.mount("profile");
  renderProfile();
  document.getElementById("sign-out-btn")?.addEventListener("click", () => window.ArchiveAuth.signOut());
});
