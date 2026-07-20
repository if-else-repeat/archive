// ============================================================
// ARCHIVE — custom date picker
// Renders a curved trigger button + popover month grid. Value is
// always a plain "YYYY-MM-DD" string, same shape the native input
// used, so nothing downstream needs to change.
// ============================================================

window.ArchiveDatePicker = (function () {
  const DOW = ["S", "M", "T", "W", "T", "F", "S"];
  const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

  function fmt(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    return `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}`;
  }

  function attach(containerId, initialValue, onChange) {
    const container = document.getElementById(containerId);
    if (!container) return;
    let value = initialValue || "";
    let viewDate = value ? new Date(value + "T00:00:00") : new Date();
    let open = false;

    container.innerHTML = `<button type="button" class="date-trigger ${value ? "" : "empty"}" id="${containerId}-trigger">
      <span>${value ? fmt(value) : "Select date"}</span>
      <span class="material-symbols-outlined text-base">calendar_month</span>
    </button>`;
    const trigger = document.getElementById(`${containerId}-trigger`);

    function closePopover() {
      const pop = document.getElementById(`${containerId}-popover`);
      if (pop) pop.remove();
      trigger.classList.remove("open");
      open = false;
      document.removeEventListener("click", outsideClick, true);
    }
    function outsideClick(e) {
      const pop = document.getElementById(`${containerId}-popover`);
      if (pop && !pop.contains(e.target) && e.target !== trigger) closePopover();
    }

    function renderPopover() {
      const y = viewDate.getFullYear(), m = viewDate.getMonth();
      const first = new Date(y, m, 1);
      const startDow = first.getDay();
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const todayIso = new Date().toISOString().slice(0, 10);

      let cells = "";
      for (let i = 0; i < startDow; i++) cells += `<div class="date-cell empty"></div>`;
      for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const cls = ["date-cell"];
        if (iso === todayIso) cls.push("today");
        if (iso === value) cls.push("selected");
        cells += `<button type="button" class="${cls.join(" ")}" data-date="${iso}">${d}</button>`;
      }

      const existing = document.getElementById(`${containerId}-popover`);
      if (existing) existing.remove();
      const pop = document.createElement("div");
      pop.id = `${containerId}-popover`;
      pop.className = "date-popover";
      pop.innerHTML = `
        <div class="date-popover-head">
          <button type="button" data-nav="-1"><span class="material-symbols-outlined text-sm">chevron_left</span></button>
          <span class="label">${MONTHS[m]} ${y}</span>
          <button type="button" data-nav="1"><span class="material-symbols-outlined text-sm">chevron_right</span></button>
        </div>
        <div class="date-grid">${DOW.map((d) => `<div class="dow">${d}</div>`).join("")}${cells}</div>
      `;
      container.appendChild(pop);

      pop.querySelectorAll("[data-nav]").forEach((btn) => btn.addEventListener("click", (e) => {
        e.stopPropagation();
        viewDate = new Date(y, m + Number(btn.dataset.nav), 1);
        renderPopover();
      }));
      pop.querySelectorAll("[data-date]").forEach((cell) => cell.addEventListener("click", (e) => {
        e.stopPropagation();
        value = cell.dataset.date;
        trigger.querySelector("span").textContent = fmt(value);
        trigger.classList.remove("empty");
        closePopover();
        onChange(value);
      }));
      setTimeout(() => document.addEventListener("click", outsideClick, true), 0);
    }

    trigger.addEventListener("click", () => {
      if (open) { closePopover(); return; }
      open = true;
      trigger.classList.add("open");
      renderPopover();
    });
  }

  return { attach };
})();
