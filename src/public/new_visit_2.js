/* ============================================================================
   New Visit 2 — WYSIWYG editor (the editor IS the print preview).
   ----------------------------------------------------------------------------
   The DOM here mirrors templates/print.html exactly so the doctor's view of
   the prescription while writing is identical to the printed output. No
   mental translation. All styles are scoped under .nv2 (see new_visit_2.css).
   ----------------------------------------------------------------------------
   Reuses these file-scope helpers from app.js (loaded before this file):
     ce, Icon, api, state, toast, confirmDialog, renderApp, calcDose, bnFmtCalc,
     parseWeightKg, ageMonthsFromDisplay, fmtDate, todayISO, isMac, shortcut.
   ============================================================================ */

(function () {
"use strict";

const DRAFT_KEY_NV2 = "clinic.newVisit2Draft";
const DRAFT_TTL_MS  = 24 * 3600 * 1000;

// ----------------------------------------------------------------------------
// Draft cache — keyed separately from the classic New Visit so the two tabs
// don't fight over the same localStorage entry. A doctor mid-flow in one
// shouldn't lose work because the other tab autosaved over them.
// ----------------------------------------------------------------------------
function saveDraft(data) {
  if (!data) return;
  try {
    const items = (data.items || []).map(it => ({
      medicine: it.medicine || "", form: it.form || "",
      strength: it.strength || "", dose: it.dose || "",
    }));
    const payload = {
      ts: Date.now(),
      patient_id:    data.patient_id || null,
      visit_date:    data.visit_date || "",
      weight:        data.weight || "",
      height:        data.height || "",
      temperature:   data.temperature || "",
      bp:            data.bp || "",
      pulse:         data.pulse || "",
      spo2:          data.spo2 || "",
      chief_complaints: data.chief_complaints || "",
      history:       data.history || "",
      examination:   data.examination || "",
      diagnosis:     data.diagnosis || "",
      investigations: data.investigations || "",
      advice:        data.advice || "",
      follow_up:     data.follow_up || "",
      items, lang: data.lang || "en",
    };
    localStorage.setItem(DRAFT_KEY_NV2, JSON.stringify(payload));
  } catch {}
}
function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY_NV2);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d !== "object") return null;
    if (Date.now() - (d.ts || 0) > DRAFT_TTL_MS) { localStorage.removeItem(DRAFT_KEY_NV2); return null; }
    return d;
  } catch { return null; }
}
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY_NV2); } catch {} }
function draftHasContent(d) {
  if (!d) return false;
  if (d.patient_id) return true;
  if ((d.items || []).some(it => (it.medicine || "").trim() || (it.dose || "").trim())) return true;
  return ["chief_complaints","history","examination","diagnosis","investigations",
          "advice","follow_up","weight","height","temperature","bp","pulse","spo2"]
        .some(k => (d[k] || "").trim());
}

// ----------------------------------------------------------------------------
// Tiny utilities
// ----------------------------------------------------------------------------
function escapeHTML(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c =>
    ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}
function ageDisplay(p) {
  if (!p) return "";
  if (p.age_text) return p.age_text;
  if (p.age_months == null) return "";
  const y = Math.floor(p.age_months / 12), m = p.age_months % 12;
  return y > 0 ? `${y}y ${m}m` : `${m}m`;
}
function nonNullAllergy(s) {
  const raw = String(s || "").trim().toLowerCase();
  if (!raw) return "";
  if (["n/a","none","nil","no","na","-","—"].includes(raw)) return "";
  return String(s).trim();
}
function daysSince(iso) {
  if (!iso) return null;
  try {
    const d = new Date(String(iso).slice(0, 10) + "T12:00:00");
    if (isNaN(d)) return null;
    const ms = Date.now() - d.getTime();
    return Math.max(0, Math.floor(ms / 86400000));
  } catch { return null; }
}
function allergyKeywordsFrom(raw) {
  return String(raw || "")
    .split(/[,;/&]+|\band\b|\bor\b/i)
    .map(s => s.trim().toLowerCase())
    .filter(s => s.length >= 3);
}
// Bilingual sex map (matches print.html)
const SEX_BN = { Male: "ছেলে", Female: "মেয়ে", Other: "অন্যান্য" };
// Split "3 ml q6h x 5 days" → ["3 ml q6h", "5 days"] like the print template.
function splitDoseDuration(dose) {
  const s = String(dose || "");
  const idx = s.toLowerCase().lastIndexOf(" x ");
  if (idx < 0) return { main: s, dur: "" };
  const tail = s.slice(idx + 3);
  if (/Day|day|Week|week|Month|month|Cont|cont|দিন|সপ্তাহ|মাস/.test(tail)) {
    return { main: s.slice(0, idx), dur: tail };
  }
  return { main: s, dur: "" };
}

// ----------------------------------------------------------------------------
// THE VIEW
// ----------------------------------------------------------------------------
async function renderNewVisit2(main) {
  const isEdit   = !!state.editingRxId;
  const isRepeat = !isEdit && !!state.repeatFromRxId;

  // Preload preset for edit/repeat modes so we can show the data inline.
  let preset = null;
  if (isEdit) {
    try {
      preset = await api(`/api/prescriptions/${state.editingRxId}`);
      state.selectedPatientId = preset.patient_id;
    } catch (e) { try { toast("Couldn't load prescription: " + e.message, "error"); } catch {} return; }
  } else if (isRepeat) {
    try {
      preset = await api(`/api/prescriptions/${state.repeatFromRxId}`);
      state.selectedPatientId = preset.patient_id;
    } catch (e) { try { toast("Couldn't load prescription: " + e.message, "error"); } catch {} return; }
  }

  // Toggles (persisted in localStorage to match the print toolbar's behavior).
  const paperSize = (() => { try { return localStorage.getItem("rx_paper_size") === "a5" ? "a5" : "a4"; } catch { return "a4"; } })();
  const layout    = (() => { try { return localStorage.getItem("rx_layout") === "plain" ? "plain" : "full"; } catch { return "full"; } })();

  // ── data: the payload (identical shape to renderNewVisit's `data`) ──
  const data = {
    patient_id:    state.selectedPatientId || null,
    visit_date:    todayISO(),
    weight:        "", height: "", temperature: "", bp: "", pulse: "", spo2: "",
    chief_complaints: "", history: "", examination: "",
    diagnosis: "", investigations: "", advice: "", follow_up: "",
    items: [],
    lang: state.lang || "en",
  };
  if (preset) {
    Object.assign(data, {
      patient_id: preset.patient_id, visit_date: preset.visit_date || todayISO(),
      weight: preset.weight || "", height: preset.height || "",
      temperature: preset.temperature || "", bp: preset.bp || "",
      pulse: preset.pulse || "", spo2: preset.spo2 || "",
      chief_complaints: preset.chief_complaints || "", history: preset.history || "",
      examination: preset.examination || "", diagnosis: preset.diagnosis || "",
      investigations: preset.investigations || "", advice: preset.advice || "",
      follow_up: preset.follow_up || "",
      items: (preset.items || []).map(it => ({
        medicine: it.medicine || "", form: it.form || "",
        strength: it.strength || "", dose: it.dose || "",
      })),
      lang: preset.lang || data.lang,
    });
    // For Repeat we keep the previous visit's content but stamp today's date.
    if (isRepeat) data.visit_date = todayISO();
  }

  // ── draft restore (fresh-new only) ──
  let restoredFromDraft = false;
  if (!isEdit && !isRepeat) {
    const d = loadDraft();
    if (draftHasContent(d)) {
      Object.assign(data, {
        patient_id:    d.patient_id ?? data.patient_id,
        visit_date:    d.visit_date || data.visit_date,
        weight: d.weight || "", height: d.height || "",
        temperature: d.temperature || "", bp: d.bp || "",
        pulse: d.pulse || "", spo2: d.spo2 || "",
        chief_complaints: d.chief_complaints || "", history: d.history || "",
        examination: d.examination || "", diagnosis: d.diagnosis || "",
        investigations: d.investigations || "", advice: d.advice || "",
        follow_up: d.follow_up || "",
        items: (d.items || []).map(it => ({ ...it })),
        lang: d.lang || data.lang,
      });
      if (data.patient_id) state.selectedPatientId = data.patient_id;
      restoredFromDraft = true;
    }
  }

  // ── patient context ──
  const patientCtx = { patient: null, weightKg: parseWeightKg(data.weight), ageMonths: null,
                       allergyKeywords: [], prescribedMeds: new Set() };
  function setPatient(p) {
    patientCtx.patient = p || null;
    patientCtx.ageMonths = p ? (p.age_months || ageMonthsFromDisplay(p.age_text)) : null;
    patientCtx.allergyKeywords = allergyKeywordsFrom(p && p.allergies);
    patientCtx.prescribedMeds.clear();
    if (p && Array.isArray(p.visits)) {
      for (const v of p.visits) for (const it of (v.items || [])) {
        const n = (it.medicine || "").trim().toLowerCase();
        if (n) patientCtx.prescribedMeds.add(n);
      }
    }
    // Seed the inline edit draft from the freshly loaded patient so the
    // editable rows reflect what's on file. When p is null, the draft is
    // reset to blank but the currently typed name is preserved.
    fillDraftFromPatient(p);
    // Auto-language: if a RETURNING patient prefers Bengali, switch the
    // prescription language. Skipped for brand-new patients (no prior
    // history yet — preferred_lang was not chosen deliberately) and for
    // edit/repeat (lang locked from preset). Matches NV1's policy.
    const langBefore = data.lang;
    const hasPriorVisits = p && Array.isArray(p.visits) && p.visits.length > 0;
    if (hasPriorVisits && p.preferred_lang === "bn" && !isEdit && !isRepeat && data.lang !== "bn") {
      data.lang = "bn";
      if (root) { root.classList.add("lang-bn"); root.classList.remove("lang-en"); }
    } else if (hasPriorVisits && p.preferred_lang === "en" && !isEdit && !isRepeat && data.lang !== "en") {
      data.lang = "en";
      if (root) { root.classList.add("lang-en"); root.classList.remove("lang-bn"); }
    }
    // Labels are baked at paper-build time via L(en, bn) — toggling the
    // class alone does not re-evaluate them. When auto-lang flips after the
    // paper has already mounted, rebuild it so labels actually re-render.
    if (data.lang !== langBefore && sheetEl) refreshPaper();
  }
  if (data.patient_id) {
    try { setPatient(await api(`/api/patients/${data.patient_id}`)); } catch {}
  }
  function findAllergyMatch(medName) {
    const n = String(medName || "").toLowerCase();
    for (const kw of patientCtx.allergyKeywords) if (n.includes(kw)) return kw;
    return null;
  }

  // ── DOM scaffolding ──
  main.innerHTML = "";
  // Per-clinic letterhead reserve (mm) — top whitespace the WYSIWYG paper
  // should keep in Plain layout for pre-printed pads. Default 40 mm.
  const lhReserveMm = (() => {
    const v = state.clinic && state.clinic.letterhead_reserve_mm;
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n >= 0 ? n : 40;
  })();
  const root = ce("div", {
    class: `nv2 size-${paperSize} layout-${layout} lang-${data.lang}`,
    style: `--lh-reserve: ${lhReserveMm}mm;`,
  });
  main.appendChild(root);

  // ── Toolbar — mirrors the Naadi `.topbar` (style.css:336) so this page
  // reads with the same rhythm as Dashboard / Patients / Prescriptions /
  // Templates. Serif H1 + sub line + right-aligned actions row.
  const toolbar = ce("div", { class: "nv2-toolbar" });

  const titles = ce("div", { class: "titles" });
  const titleH = ce("h1", { class: "title" },
    isEdit   ? `Edit ${preset?.rx_number || "prescription"}`
    : isRepeat ? `Repeat from ${preset?.rx_number || "prescription"}`
    : "New visit"
  );
  // Sub: live autosave indicator only — date isn't shown here since the
  // topbar Date input + the paper's Patient/Date row already cover it.
  // (Avoids the "date shown 3×" redundancy NV1 doesn't have either.)
  const subDateEl = null;
  const subEl = ce("div", { class: "sub" });
  const saveStatus = ce("span", { class: "nv2-save-status" });
  subEl.appendChild(saveStatus);
  titles.appendChild(titleH);
  titles.appendChild(subEl);
  toolbar.appendChild(titles);
  // Track last autosave timestamp so we can show "Draft saved Xs ago".
  let lastDraftTs = 0;
  function refreshSaveStatus() {
    if (isEdit)   { saveStatus.textContent = "Editing existing"; saveStatus.className = "nv2-save-status edit"; return; }
    if (isRepeat) { saveStatus.textContent = "Repeating last visit"; saveStatus.className = "nv2-save-status edit"; return; }
    if (!lastDraftTs) { saveStatus.textContent = ""; saveStatus.className = "nv2-save-status"; return; }
    const secs = Math.max(0, Math.round((Date.now() - lastDraftTs) / 1000));
    if (secs < 3)        saveStatus.textContent = "Draft saved just now";
    else if (secs < 60)  saveStatus.textContent = `Draft saved ${secs}s ago`;
    else                 saveStatus.textContent = `Draft saved ${Math.floor(secs/60)}m ago`;
    saveStatus.className = "nv2-save-status ok";
  }
  refreshSaveStatus();
  // Pulse-update every 5s so the relative time stays accurate without
  // flooding the DOM.
  if (window.__nv2StatusTimer) clearInterval(window.__nv2StatusTimer);
  window.__nv2StatusTimer = setInterval(() => {
    if (state.view === "new_visit_2") refreshSaveStatus();
  }, 5000);

  const actions = ce("div", { class: "actions" });

  // EN / বাং — declared here so the ⋯ menu's language seg can keep this
  // toolbar control in sync via setLang() below.
  const langSeg = ce("div", { class: "seg" });
  function setLang(L) {
    if (L !== "en" && L !== "bn") return;
    if (data.lang === L) return;
    data.lang = L;
    root.classList.toggle("lang-bn", L === "bn");
    root.classList.toggle("lang-en", L === "en");
    langSeg.querySelectorAll("button").forEach(x => {
      x.classList.toggle("on", x.dataset.lang === L);
    });
    refreshPaper();
  }
  ["en","bn"].forEach(L => {
    const b = ce("button", {
      class: (data.lang === L ? "on" : ""),
      dataset: { lang: L },
    }, L === "bn" ? "বাং" : "EN");
    b.addEventListener("click", () => setLang(L));
    langSeg.appendChild(b);
  });
  actions.appendChild(langSeg);

  // Letterhead ↔ Plain — sits next to lang so the doctor can swap layouts
  // without diving into the ⋯ menu. Mirrors the print toolbar's segment.
  // "Plain" reserves a configurable top band (Settings → letterhead reserve)
  // for the pre-printed letterhead pad.
  const layoutSeg = ce("div", {
    class: "seg",
    title: "Plain reserves top space for pre-printed letterhead pads (set height in Settings)",
  });
  function setLayoutMode(k) {
    if (k !== "full" && k !== "plain") return;
    root.classList.remove("layout-full", "layout-plain");
    root.classList.add("layout-" + k);
    layoutSeg.querySelectorAll("button").forEach(x => {
      x.classList.toggle("on", x.dataset.layout === k);
    });
    try { localStorage.setItem("rx_layout", k); } catch {}
  }
  [["full", "Letterhead"], ["plain", "Plain"]].forEach(([k, lbl]) => {
    const b = ce("button", {
      class: (layout === k ? "on" : ""),
      dataset: { layout: k },
    }, lbl);
    b.addEventListener("click", () => setLayoutMode(k));
    layoutSeg.appendChild(b);
  });
  actions.appendChild(layoutSeg);

  // Visit-date — no longer in the topbar. The paper's Patient block carries an
  // inline editable Date now (single source of truth). Keeps the topbar lean
  // and stops the doctor from wondering which date input wins.

  // Reset draft (fresh-new only) — same shape + position as NV1's topbar.
  if (!isEdit && !isRepeat) {
    const resetTbBtn = ce("button", {
      class: "btn ghost nv-reset-draft",
      title: "Clear every field and start a fresh visit",
    }, Icon("edit", 12), "Reset draft");
    resetTbBtn.addEventListener("click", async () => {
      const ok = await confirmDialog({
        title: "Reset this draft?",
        message: "Clears every field and the saved draft. Existing saved prescriptions are untouched.",
        confirmLabel: "Reset", danger: true,
      });
      if (!ok) return;
      clearDraft();
      state.selectedPatientId = null;
      state.editingRxId = null; state.repeatFromRxId = null;
      renderApp();
    });
    actions.appendChild(resetTbBtn);
  }

  // ⋯ menu — rare ops: Templates, Cancel visit, Paper size, Layout. Keeps
  // the topbar lean and matches the doctor's NV1 muscle memory.
  const tbMoreBtn = ce("button", {
    class: "icon-btn nv2-toolbar-more",
    title: "More actions", "aria-label": "More actions",
  }, "⋯");
  tbMoreBtn.addEventListener("click", (e) => {
    e.stopPropagation(); toggleDockMenu(tbMoreBtn);
  });
  actions.appendChild(tbMoreBtn);

  // All actions live inline in the toolbar — no ⋯ overflow menu. Save
  // buttons are declared here and hosted by the bottom save bar below.
  const saveBtn      = ce("button", { class: "btn ghost", title: "Save (⌘S)" }, Icon("save"), "Save");
  const saveNextBtn  = ce("button", { class: "btn secondary",
    title: "Save and open a fresh form (⌘⇧↵)" }, Icon("plus"), "Save & next");
  const printBtn     = ce("button", { class: "btn secondary",
    title: "Save & print (⌘P)" }, Icon("print"), "Save & print");
  const printNextBtn = ce("button", { class: "btn primary",
    title: "Save, print, and open a fresh form (⌘⇧P)" }, Icon("print"), "Print & next");
  saveBtn.addEventListener("click",      () => save("none"));
  saveNextBtn.addEventListener("click",  () => save("next"));
  printBtn.addEventListener("click",     () => save("print"));
  printNextBtn.addEventListener("click", () => save("next_print"));

  toolbar.appendChild(actions);
  root.appendChild(toolbar);

  // ── Layout: main column (banners + ctx + paper) + persistent side rail
  // (templates). On <1280px the side rail folds away; the slide-in version
  // of the templates rail takes over via the dock ⋯ menu.
  const layoutEl = ce("div", { class: "nv2-layout" });
  root.appendChild(layoutEl);
  const mainCol = ce("div", { class: "nv2-main" });
  layoutEl.appendChild(mainCol);

  // ── Banners (draft-restored only) ──
  // Allergy used to live here as a full-width red banner too. Dropped — the
  // allergy already shows as a red chip on the paper's patient block AND in
  // the sticky context strip. Three places = noise; two = enough.
  const banners = ce("div", { class: "nv2-banners" });
  mainCol.appendChild(banners);
  function refreshBanners() {
    banners.innerHTML = "";
    if (restoredFromDraft) {
      const b = ce("div", { class: "nv2-banner draft" },
        ce("span", {}, "↻ Draft restored — carrying over what you typed earlier."),
        ce("span", { class: "grow" }),
      );
      const dismiss = ce("button", {}, "Dismiss");
      dismiss.addEventListener("click", () => { restoredFromDraft = false; refreshBanners(); });
      b.appendChild(dismiss);
      banners.appendChild(b);
    }
  }
  refreshBanners();

  // Patient meta is ALWAYS editable on the paper — sex / age / phone /
  // address / allergies behave like vitals fields. `patientEditDraft` holds
  // the live values:
  //   • id absent  → brand-new patient; Save → POST
  //   • id present → returning patient; Save → PUT only when dirty
  // DOB is deliberately omitted — captured only on the Patients tab.
  function blankDraft(seedName) {
    return {
      id: null,
      name: seedName || "",
      sex: "Male", age_text: "",
      phone: "", address: "", allergies: "",
    };
  }
  let patientEditDraft = blankDraft();
  function fillDraftFromPatient(p) {
    if (!p) {
      patientEditDraft = blankDraft(
        (nameInputElRef && nameInputElRef.value) || ""
      );
      return;
    }
    patientEditDraft = {
      id: p.id, name: p.name || "",
      sex: p.sex || "Male",
      age_text: p.age_text || ageDisplay(p) || "",
      phone: p.phone || "",
      address: p.address || "",
      allergies: p.allergies || "",
    };
  }
  // Outer reference to the paper's name input so the draft helpers can read
  // the typed-but-not-yet-bound name when the patient is cleared.
  let nameInputElRef = null;
  function patientDraftDirty() {
    const p = patientCtx.patient;
    if (!p) {
      // NEW patient → dirty as soon as the doctor types anything.
      return (patientEditDraft.name || "").trim().length > 0
          || (patientEditDraft.age_text || "").trim().length > 0
          || (patientEditDraft.phone || "").trim().length > 0
          || (patientEditDraft.address || "").trim().length > 0
          || (patientEditDraft.allergies || "").trim().length > 0
          || (patientEditDraft.sex && patientEditDraft.sex !== "Male");
    }
    return ["name","sex","age_text","phone","address","allergies"]
      .some(k => (patientEditDraft[k] || "") !==
        (p[k] || (k === "age_text" ? ageDisplay(p) : "")));
  }

  // Context strip removed — identity (name / sex / age) now lives on the
  // paper itself as editable inputs, so the sticky duplicate above was
  // redundant.
  function refreshCtx() {}

  // ── Sheet host (paper OR picker) ──
  const sheetWrap = ce("div", { class: "nv2-sheet-wrap" });
  mainCol.appendChild(sheetWrap);

  // ── Bottom save bar (sticky) — mirrors NV1's `.save-bar`. Visible on
  // wide; on narrow viewports it scrolls and the floating dock takes over.
  const saveBar = ce("div", { class: "nv2-save-bar" });
  const saveInfo = ce("div", { class: "info" });
  const saveStatusDot = ce("span", { class: "dot" });
  const saveStatusText = ce("span", { class: "txt" });
  const saveHint = ce("span", { class: "hint" });
  saveInfo.appendChild(saveStatusDot);
  saveInfo.appendChild(saveStatusText);
  saveInfo.appendChild(saveHint);
  saveBar.appendChild(saveInfo);
  saveBar.appendChild(saveBtn);
  if (!isEdit) saveBar.appendChild(saveNextBtn);
  saveBar.appendChild(printBtn);
  if (!isEdit) saveBar.appendChild(printNextBtn);
  mainCol.appendChild(saveBar);
  function refreshSaveBarStatus() {
    const filled = (data.items || []).filter(it =>
      (it.medicine || "").trim() && (it.dose || "").trim()).length;
    const missing = [];
    if (!data.patient_id) missing.push("patient");
    if (!filled && !(data.diagnosis || "").trim() && !(data.advice || "").trim()) {
      missing.push("medicines, diagnosis, or advice");
    }
    const ready = !missing.length;
    saveStatusDot.classList.toggle("ready", ready);
    saveStatusDot.classList.toggle("warn",  !ready);
    if (isEdit) {
      saveStatusText.textContent = `Editing ${preset && preset.rx_number || ""}`;
    } else if (!ready) {
      saveStatusText.textContent = `Missing ${missing.join(", ")}`;
    } else {
      const bits = [];
      bits.push(`${filled} medicine${filled === 1 ? "" : "s"}`);
      if ((data.diagnosis || "").trim()) bits.push("diagnosis set");
      saveStatusText.textContent = `Ready · ${bits.join(" · ")}`;
    }
    // Hint text removed — tooltips on each button already carry shortcuts;
    // duplicating in the bar just adds noise + truncates on narrow widths.
    saveHint.textContent = "";
  }
  refreshSaveBarStatus();

  // ── Side rail (templates) — persistent on wide screens (>=1280px), CSS
  // hides it below that and the slide-in .nv2-tplrail covers mobile. Built
  // here as a sibling of .nv2-main so it sits next to the paper, not above.
  const sideEl = ce("aside", { class: "nv2-side" });
  layoutEl.appendChild(sideEl);
  let sideSearchInput = null, sideListEl = null;
  function renderSideRail() {
    sideEl.innerHTML = "";
    const hd = ce("div", { class: "hd" });
    hd.appendChild(ce("div", { class: "title" }, "Templates"));
    hd.appendChild(ce("div", { class: "meta" },
      String((state.templates || []).length) + " saved"));
    sideEl.appendChild(hd);
    const sw = ce("div", { class: "search-wrap" });
    sideSearchInput = ce("input", {
      class: "search", type: "search",
      placeholder: "Search templates…",
    });
    sw.appendChild(sideSearchInput);
    sideEl.appendChild(sw);
    sideListEl = ce("div", { class: "list" });
    sideEl.appendChild(sideListEl);
    paintSideTemplates();
    sideSearchInput.addEventListener("input",
      () => paintSideTemplates(sideSearchInput.value));
  }
  function paintSideTemplates(filter = "") {
    if (!sideListEl) return;
    sideListEl.innerHTML = "";
    const templates = (state.templates || []);
    const counts = (function () {
      try { return JSON.parse(localStorage.getItem("clinic.tplUseCounts") || "{}") || {}; }
      catch { return {}; }
    })();
    const f = filter.toLowerCase().trim();
    const matches = (t) => !f ||
      [t.name, t.category, t.diagnosis, t.chief_complaints]
        .some(s => String(s || "").toLowerCase().includes(f));
    const filtered = templates.filter(matches);
    function tplRow(t, count) {
      const row = ce("div", { class: "tpl" });
      row.appendChild(ce("div", {}, t.name || ""));
      const meta = ce("div", { class: "meta" });
      meta.appendChild(ce("span", {}, [t.category,
        t.items && t.items.length ? `${t.items.length} med` : null]
        .filter(Boolean).join(" · ")));
      if (count) meta.appendChild(ce("span", {}, `×${count}`));
      row.appendChild(meta);
      row.addEventListener("click", () => applyTemplate(t));
      return row;
    }
    if (!f) {
      // Always surface a "Frequently used" section so the rail has a glanceable
      // top-list even on a fresh clinic. Rank by click count when we have it;
      // otherwise fall back to the templates' own order (which the server sends
      // newest-first), so the rail still feels alive on day one.
      const withCount = filtered.slice()
        .map(t => ({ t, c: counts[String(t.id)] || 0 }))
        .sort((a, b) => b.c - a.c);
      const hot = withCount.filter(x => x.c > 0).slice(0, 6).map(x => x.t);
      const ranked = hot.length ? hot : filtered.slice(0, 6);
      if (ranked.length) {
        sideListEl.appendChild(ce("div", { class: "group" }, "Frequently used"));
        ranked.forEach(t => sideListEl.appendChild(tplRow(t, counts[String(t.id)])));
      }
    }
    const byCat = {};
    filtered.forEach(t => {
      const cat = t.category || "Other";
      (byCat[cat] = byCat[cat] || []).push(t);
    });
    Object.keys(byCat).sort().forEach(cat => {
      sideListEl.appendChild(ce("div", { class: "group" }, cat));
      byCat[cat].forEach(t => sideListEl.appendChild(tplRow(t, counts[String(t.id)])));
    });
    if (!filtered.length) {
      sideListEl.appendChild(ce("div", { class: "empty" },
        templates.length
          ? `No templates match “${filter}”.`
          : "No templates yet. Add them under Templates."));
    }
  }
  renderSideRail();

  // Floating commit dock
  const dock = ce("div", { class: "nv2-dock" });
  sheetWrap.appendChild(dock);
  function refreshDock() {
    // Save bar lives at the bottom of .nv2-main and mirrors the same
    // readiness state; keep it in sync on every dock refresh.
    try { refreshSaveBarStatus(); } catch {}
    dock.innerHTML = "";
    // The OPD commit bar. Doctor's whole save flow lives here:
    //   ● status · Status label · Save · Save & print · Print & next · ⋯
    // Status flips between "Ready to save" / "Missing: X, Y" so the doctor
    // sees what's left without clicking. ⋯ menu carries paper-size + layout
    // toggles + cancel/reset (rare ops, off the commit path).
    const missing = [];
    if (!data.patient_id) missing.push("patient");
    if (!data.diagnosis && !data.chief_complaints) missing.push("notes");
    const rxN = (data.items || []).filter(it => (it.medicine || "").trim() && (it.dose || "").trim()).length;
    if (!rxN && !isEdit) missing.push("medicines");
    const ready = missing.length === 0;
    const statusDot = ce("span", {
      class: "ready " + (ready ? "" : "warn"),
      title: ready ? "Ready to save" : `Missing: ${missing.join(", ")}`,
    });
    dock.appendChild(statusDot);
    dock.appendChild(ce("span", { class: "status-lbl" + (ready ? " ok" : " warn") },
      ready ? "Ready" : `Missing: ${missing.join(", ")}`));
    dock.appendChild(ce("span", { class: "vrule" }));
    const sBtn = ce("button", { class: "btn ghost btn-sm", title: "Save (⌘S)" }, "Save");
    sBtn.addEventListener("click", () => save("none"));
    dock.appendChild(sBtn);
    // Save & print is reachable for both fresh-new and edit; it's the "save
    // and hand the patient their paper" flow. Print & next only makes sense
    // mid-OPD (not in edit mode).
    const printBtn = ce("button", { class: "btn secondary btn-sm", title: "Save & print (⌘P)" }, "Save & print");
    printBtn.addEventListener("click", () => save("print"));
    dock.appendChild(printBtn);
    if (!isEdit) {
      const nextBtn = ce("button", { class: "btn primary btn-sm",
        title: "Save, print, and open a fresh form (⌘⇧P)" }, "Print & next");
      nextBtn.addEventListener("click", () => save("next_print"));
      dock.appendChild(nextBtn);
    }
    dock.appendChild(ce("span", { class: "vrule" }));
    const moreBtn = ce("button", {
      class: "nv2-dock-more", title: "More actions",
      "aria-label": "More actions",
    }, "⋯");
    moreBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleDockMenu(moreBtn); });
    dock.appendChild(moreBtn);
  }

  // ⋯ menu — popover with the actions that used to live in the toolbar.
  let dockMenuEl = null;
  function toggleDockMenu(anchor) {
    if (dockMenuEl) { dockMenuEl.remove(); dockMenuEl = null; return; }
    dockMenuEl = ce("div", { class: "nv2-dock-menu" });
    function row(label, onClick, accent) {
      const r = ce("button", { class: "row" + (accent ? " " + accent : "") }, label);
      r.addEventListener("click", () => { dockMenuEl && dockMenuEl.remove(); dockMenuEl = null; onClick(); });
      return r;
    }
    function header(t) { return ce("div", { class: "hd" }, t); }
    function seg(items, current, onPick) {
      const wrap = ce("div", { class: "seg" });
      items.forEach(([val, label]) => {
        const b = ce("button", { class: val === current ? "on" : "" }, label);
        b.addEventListener("click", (e) => { e.stopPropagation(); onPick(val);
          wrap.querySelectorAll("button").forEach(x => x.classList.remove("on")); b.classList.add("on"); });
        wrap.appendChild(b);
      });
      return wrap;
    }

    dockMenuEl.appendChild(header("Actions"));
    dockMenuEl.appendChild(row("Templates", () => toggleTemplatesRail()));
    dockMenuEl.appendChild(row("Cancel visit", () => cancelEdit()));
    dockMenuEl.appendChild(header("Paper"));
    dockMenuEl.appendChild(seg([["a4","A4"],["a5","A5"]],
      (root.classList.contains("size-a5") ? "a5" : "a4"),
      (s) => {
        root.classList.remove("size-a4","size-a5"); root.classList.add("size-" + s);
        try { localStorage.setItem("rx_paper_size", s); } catch {}
      }));
    // Layout (Letterhead/Plain) now lives in the top toolbar — single
    // source of truth, no duplicate control in the ⋯ menu.

    document.body.appendChild(dockMenuEl);
    // Smart positioning: below the anchor when there's room (toolbar
    // anchor at the top of the page), above the anchor when not (dock
    // anchor near the bottom). Right-align to the anchor either way.
    const r = anchor.getBoundingClientRect();
    dockMenuEl.style.position = "fixed";
    const placeBelow = (r.bottom + 280) < window.innerHeight;
    if (placeBelow) {
      dockMenuEl.style.top = `${r.bottom + 6}px`;
    } else {
      dockMenuEl.style.bottom = `${window.innerHeight - r.top + 8}px`;
    }
    dockMenuEl.style.right = `${window.innerWidth - r.right}px`;
    // Click-outside dismisses.
    setTimeout(() => {
      const onOutside = (e) => {
        if (dockMenuEl && !dockMenuEl.contains(e.target) && e.target !== anchor) {
          dockMenuEl.remove(); dockMenuEl = null;
          document.removeEventListener("mousedown", onOutside);
        }
      };
      document.addEventListener("mousedown", onOutside);
    }, 0);
  }

  // The old modal patient picker was removed. Patient picking happens INSIDE
  // the prescription paper — see the autocomplete wired on the Patient row in
  // `renderPaper`. Kept this `pickerEl` shadow so legacy cleanup code paths
  // (e.g. lingering removes after navigation) stay null-safe.
  let pickerEl = null;

  // ────────────────────────────────────────────────────────────────────────
  // THE PAPER  (matches templates/print.html structure)
  // ────────────────────────────────────────────────────────────────────────
  let sheetEl = null;
  // Per-narrative editable nodes, keyed by field name, so we can update on
  // BN toggle / template apply without rebuilding the whole paper.
  const noteEls = {};
  // Per-row records: { item, tr, recalc(), refreshChips() }
  const rowRefs = [];
  let rxBody = null;
  let rxAddInput = null;
  let bodyContainer = null;
  // Hoisted refresher so paper-row callsites can prod the A5-overflow hint
  // before renderPaper has run. No-op until renderPaper assigns the real one.
  let refreshPaperOverflow = () => {};

  function renderPaper() {
    if (pickerEl) { pickerEl.remove(); pickerEl = null; }
    if (sheetEl)  sheetEl.remove();
    sheetEl = ce("div", { class: "nv2-sheet" });
    sheetWrap.insertBefore(sheetEl, dock);

    const c = state.clinic || {};
    const isBn = data.lang === "bn";
    const L = (en, bn) => isBn ? (bn || en) : en;

    // Forward declarations — patient-meta inputs (defined inside the vit
    // row) and the name input (defined inside the patient block) both want
    // to call each other's refreshers. Hoist as no-op stubs and reassign
    // when the real implementations are built.
    let refreshMetaSaveBtn = () => {};
    let refreshMetaDupHint = () => {};
    let syncInfoBandFromDraft = () => {};

    // ── Letterhead ──
    const lh = ce("div", { class: "nv2-letterhead" });
    // LEFT: doctor identity
    const lhLeft = ce("div", { class: "nv2-lh-left" });
    lhLeft.appendChild(ce("div", { class: "nv2-lh-name" },
      c.doctor_name || L("Doctor's Name", "ডাক্তারের নাম")));
    if (c.qualifications)  lhLeft.appendChild(ce("div", { class: "nv2-lh-meta" }, c.qualifications));
    if (c.position)        lhLeft.appendChild(ce("div", { class: "nv2-lh-meta" }, ce("em", {}, c.position)));
    if (c.specialty)       lhLeft.appendChild(ce("div", { class: "nv2-lh-meta" }, c.specialty));
    if (c.registration_no) lhLeft.appendChild(ce("div", { class: "nv2-lh-meta" },
      L("Reg. No: ", "নিবন্ধন নং ") + c.registration_no));
    lh.appendChild(lhLeft);
    // RIGHT: clinic identity
    const lhRight = ce("div", { class: "nv2-lh-right" });
    lhRight.appendChild(ce("div", { class: "nv2-lh-name" },
      c.clinic_name || L("Clinic Name", "ক্লিনিকের নাম")));
    if (c.clinic_address) lhRight.appendChild(ce("div", { class: "nv2-lh-contact" }, c.clinic_address));
    if (c.clinic_phone)   lhRight.appendChild(ce("div", { class: "nv2-lh-contact" }, L("Phone: ", "ফোন ") + c.clinic_phone));
    if (c.clinic_email)   lhRight.appendChild(ce("div", { class: "nv2-lh-contact" }, c.clinic_email));
    if (c.consult_timings)lhRight.appendChild(ce("div", { class: "nv2-lh-contact" }, c.consult_timings));
    lh.appendChild(lhRight);
    sheetEl.appendChild(lh);
    sheetEl.appendChild(ce("hr", { class: "hr nv2-lh-rule" }));

    // ── Patient block ─────────────────────────────────────────────────────
    // The Patient row is an INLINE autocomplete (no modal picker). Typing
    // triggers /api/patients?q=, picking a row populates sex/age/phone/allergy
    // in place. In edit/repeat mode the field is read-only (the prescription
    // is already bound to a patient — changing the patient would corrupt the
    // record). The other patient meta rows live inside `otherPtRowsHost` so
    // we can re-render them in place without rebuilding the whole paper.
    const pt = ce("div", { class: "nv2-pt-block" });
    const ptGrid = ce("div", { class: "nv2-pt-grid" });
    const ptRows = ce("div", { class: "nv2-pt-rows" });
    const patientLocked = isEdit || isRepeat;

    function ptRow(lbl, val, normal) {
      const row = ce("div", { class: "nv2-pt-row" });
      row.appendChild(ce("span", { class: "nv2-pt-lbl" }, lbl));
      row.appendChild(ce("span", { class: "nv2-pt-val" + (normal ? " normal" : "") }, val));
      return row;
    }

    // Wire the InScript engine (Roman → Bengali phonetic typing) onto an
    // editable element when the prescription's language is Bangla. Idempotent
    // and safe to call on any element. Mirrors the bnInput() helper used by
    // the classic New Visit view.
    function attachBnIfNeeded(el) {
      if (!el || data.lang !== "bn") return;
      try {
        el.dataset.bengali = "on";
        el.setAttribute("inputmode", "none");
        if (window.InScript && typeof window.InScript.attach === "function") {
          window.InScript.attach(el);
        }
      } catch {}
    }

    // Register a contentEditable element for browser dictation. makeDictation
    // expects textarea-like API (`.value`, `.selectionStart`, …), so we shim
    // those properties on the element so speech inserts append to the
    // existing innerText. Idempotent — guards via a marker dataset flag.
    function attachDictation(el) {
      if (!el || el.dataset.__nv2Dict === "on") return;
      try {
        if (typeof registerDictationTarget !== "function") return;
        Object.defineProperty(el, "value", {
          configurable: true,
          get() { return this.innerText || ""; },
          set(v) { this.innerText = v == null ? "" : String(v); },
        });
        Object.defineProperty(el, "selectionStart", {
          configurable: true,
          get() { return (this.innerText || "").length; },
        });
        Object.defineProperty(el, "selectionEnd", {
          configurable: true,
          get() { return (this.innerText || "").length; },
        });
        el.setSelectionRange = function () { /* caret math is best-effort on CE */ };
        registerDictationTarget(el, () => data.lang || "en");
        el.dataset.__nv2Dict = "on";
      } catch {}
    }

    // Per-field snippet action row — sits on the right of a narrative label.
    // Tiny icon-only buttons (Naadi .icon-btn style) so they don't overlap
    // the label text or read like primary actions.
    //   📑 = "Insert snippet" (opens picker)
    //   ＋ = "Save current as snippet"
    // Both are editor-only chrome — hidden on print, and only visible on
    // hover/focus of the section.
    function snippetActions(field) {
      const wrap = ce("span", { class: "lbl-actions" });

      const pickBtn = ce("button", {
        class: "lbl-act-icon", title: "Insert saved snippet", type: "button",
      });
      pickBtn.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
      pickBtn.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        if (typeof openSnippetPicker !== "function") return;
        openSnippetPicker(field, (text) => {
          const node = noteEls[field];
          if (!node) return;
          const cur = data[field] || "";
          const sep = cur && !cur.endsWith("\n") ? "\n" : "";
          data[field] = cur ? (cur + sep + text) : text;
          node.textContent = data[field];
          refreshSectVisibility();
        });
      });

      const saveBtn2 = ce("button", {
        class: "lbl-act-icon", title: "Save current text as a snippet", type: "button",
      });
      saveBtn2.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>`;
      saveBtn2.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        if (typeof openSnippetSave !== "function") return;
        openSnippetSave(field, data[field] || "");
      });

      wrap.appendChild(pickBtn);
      wrap.appendChild(saveBtn2);
      return wrap;
    }

    // Patient name row — editable input (fresh-new) OR locked text (edit/repeat).
    const nameRow = ce("div", { class: "nv2-pt-row nv2-pt-name-row" });
    nameRow.appendChild(ce("span", { class: "nv2-pt-lbl" }, L("Patient","রোগীর নাম")));

    let nameInputEl = null;
    if (patientLocked) {
      nameRow.appendChild(ce("span", { class: "nv2-pt-val" },
        ((patientCtx.patient && patientCtx.patient.name) || "").toUpperCase()));
    } else {
      const ac = ce("div", { class: "nv2-ac nv2-pt-name-ac" });
      nameInputEl = ce("input", {
        class: "nv2-pt-val e nv2-pt-name-input",
        placeholder: L("search or add new…","রোগী খুঁজুন বা নতুন…"),
        value: ((patientCtx.patient && patientCtx.patient.name) || patientEditDraft.name || ""),
      });
      nameInputElRef = nameInputEl;
      ac.appendChild(nameInputEl);
      nameRow.appendChild(ac);
      // Autocomplete dropdown lifecycle (mirrors the medicine row's dropdown)
      let acList = null; let acIdx = -1; let acItems = [];
      let timer = null;
      function closeAc() { if (acList) { acList.remove(); acList = null; acItems = []; acIdx = -1; } }
      // The dropdown used to have a "+ Add new patient" item, but the
      // sex/age/phone/address/allergies fields are ALWAYS visible and
      // editable on the paper now — the doctor just types into them. No
      // explicit "add" affordance needed; Save creates the patient.
      function looksLikePhone(s) {
        const digits = (s || "").replace(/\D/g, "");
        return digits.length >= 4 && digits.length / Math.max(1, s.length) > 0.7;
      }
      async function search(q) {
        closeAc();
        if (!q || q.length < 2) return;
        let list = null;
        try { list = await api(`/api/patients?q=${encodeURIComponent(q)}`); } catch {}
        acList = ce("div", { class: "nv2-ac-list" });
        if (!list || !list.length) {
          // No match → just say so. The doctor can keep typing and use the
          // always-visible meta fields below to add this as a new patient.
          acList.appendChild(ce("div", { class: "ac-item",
            style: { color: "var(--ink-mute)", fontStyle: "italic" } },
            L(`No patients match “${q}” — fill the fields below to add as new.`,
              `“${q}” মেলে না — নিচে তথ্য পূরণ করে নতুন রোগী যোগ করুন।`)));
          ac.appendChild(acList);
          return;
        }
        acItems = list.slice(0, 10);
        acItems.forEach((p2, i) => {
          const node = ce("div", { class: "ac-item" + (i === acIdx ? " active" : "") },
            ce("span", {}, p2.name || ""),
            ce("span", { class: "meta" },
              [p2.sex, p2.age_text || ageDisplay(p2), p2.phone].filter(Boolean).join(" · ")),
          );
          node.addEventListener("mousedown", (e) => { e.preventDefault(); pickPatient(p2); });
          acList.appendChild(node);
        });
        ac.appendChild(acList);
      }
      async function pickPatient(p2) {
        state.selectedPatientId = p2.id;
        data.patient_id = p2.id;
        try { setPatient(await api(`/api/patients/${p2.id}`)); }
        catch { setPatient(p2); }
        if (nameInputEl) nameInputEl.value = (patientCtx.patient.name || p2.name || "");
        // setPatient already re-seeded patientEditDraft from the picked
        // record. Push those values into the on-paper inputs + allergy chip
        // and clear the duplicate-suspect strip (the patient IS now bound).
        syncInfoBandFromDraft();
        refreshMetaDupHint();
        refreshOtherPatientRows();
        refreshBanners();
        refreshCtx();
        refreshDock();
        closeAc();
        // Smart focus → vitals (the next thing the doctor reaches for is weight).
        try {
          const w = sheetEl && sheetEl.querySelector(".nv2-vitals input");
          if (w) { w.focus(); w.select && w.select(); }
        } catch {}
      }
      nameInputEl.addEventListener("input", () => {
        // If the doctor typed AWAY from the picked patient's name, drop the
        // binding AND reset the meta draft (so the new patient doesn't
        // inherit the old patient's sex/age/phone). The typed name carries
        // forward so the doctor can keep going.
        if (patientCtx.patient
            && nameInputEl.value.trim().toLowerCase() !== (patientCtx.patient.name || "").toLowerCase()) {
          patientCtx.patient = null;
          patientCtx.allergyKeywords = [];
          data.patient_id = null;
          state.selectedPatientId = null;
          fillDraftFromPatient(null);
          // Wipe the on-paper meta inputs so the new patient doesn't inherit
          // the previous patient's age / phone / etc.
          syncInfoBandFromDraft();
          refreshOtherPatientRows();
          refreshBanners();
          refreshCtx();
          refreshDock();
        }
        // Single source of truth: the name input ALWAYS owns draft.name.
        patientEditDraft.name = nameInputEl.value;
        refreshMetaSaveBtn();
        refreshMetaDupHint();
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => search(nameInputEl.value.trim()), 180);
      });
      nameInputEl.addEventListener("keydown", (e) => {
        if (!acList) return;
        const nodes = Array.from(acList.querySelectorAll(".ac-item"));
        if (e.key === "ArrowDown") { e.preventDefault(); acIdx = Math.min(nodes.length - 1, acIdx + 1); paint(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); acIdx = Math.max(0, acIdx - 1); paint(); }
        else if (e.key === "Enter" && acIdx >= 0 && acItems[acIdx]) {
          e.preventDefault(); pickPatient(acItems[acIdx]);
        } else if (e.key === "Escape") closeAc();
        function paint() {
          nodes.forEach((n, i) => n.classList.toggle("active", i === acIdx));
          if (nodes[acIdx]) nodes[acIdx].scrollIntoView({ block: "nearest" });
        }
      });
      nameInputEl.addEventListener("blur", () => setTimeout(closeAc, 150));
      // Auto-focus when the page mounts with no patient yet — frictionless
      // first action. The doctor lands on NV2 and can immediately type a name
      // without first hunting for the input. Guarded against edit/repeat
      // (those already have a patient), and silently no-ops if focus shifts
      // before the timer fires.
      if (!isEdit && !isRepeat && !patientCtx.patient) {
        setTimeout(() => { try { nameInputEl.focus(); } catch {} }, 60);
      }
    }
    ptRows.appendChild(nameRow);

    // The remaining meta rows are torn down + rebuilt in place when the
    // selected patient changes (so we don't have to re-render the whole paper).
    const otherPtRowsHost = ce("div", { class: "nv2-pt-other" });
    ptRows.appendChild(otherPtRowsHost);
    function refreshOtherPatientRows() {
      otherPtRowsHost.innerHTML = "";
      // The patient block on the paper now carries ONLY the name +
      // history affordances. Sex / Age / Phone / Address / Allergies are
      // entered in the combined info-and-vitals strip below (alongside
      // Wt / Ht / Temp / BP) — see `renderInfoVitals` further down. This
      // function still surfaces last-visit + repeat + history pills for
      // returning patients.
      const pp = patientCtx.patient;
      if (pp && !isEdit && !isRepeat) {
        const visits = pp.visits || [];
        const lastVisit = visits[0];
        // GLANCEABLE LAST-VISIT LINE — always visible when there's a prior
        // visit. Lets the doctor recall this patient's recent history at a
        // glance (diagnosis + top 2-3 meds), without opening History or
        // clicking Repeat. Faded so it stays clearly editor-chrome and never
        // competes with print content.
        if (lastVisit) {
          const days = daysSince(lastVisit.visit_date);
          const ago = days != null
            ? (days === 0 ? "today" : (days === 1 ? "yesterday" : `${days}d ago`))
            : "earlier";
          const dxBits = [];
          if (lastVisit.diagnosis) dxBits.push(lastVisit.diagnosis.split("\n")[0].slice(0, 60));
          const medNames = (lastVisit.items || []).slice(0, 3)
            .map(it => (it.medicine || "").split(" ")[0]).filter(Boolean);
          if (medNames.length) {
            const extra = (lastVisit.items || []).length - medNames.length;
            dxBits.push(medNames.join(", ") + (extra > 0 ? ` + ${extra}` : ""));
          }
          const summaryTxt = dxBits.length ? dxBits.join("  ·  ") : "no notes recorded";
          const summary = ce("div", { class: "nv2-last-visit" },
            ce("span", { class: "lbl" }, "Last visit · "),
            ce("span", { class: "ago" }, ago),
            ce("span", { class: "sep" }, "  ·  "),
            ce("span", { class: "dx" }, summaryTxt),
          );
          otherPtRowsHost.appendChild(summary);
        }
        // Action pills — hover-revealed (handled by CSS) so they don't compete
        // with the at-a-glance summary above when the doctor first looks.
        const row = ce("div", { class: "nv2-pt-actions" });
        if (lastVisit) {
          const daysAgo = daysSince(lastVisit.visit_date);
          const repeatBtn = ce("button", { class: "nv2-repeat-last" },
            "↻ Repeat this visit",
            ce("span", { class: "meta" }, daysAgo != null ? ` · ${daysAgo}d` : ""),
          );
          repeatBtn.addEventListener("click", () => doRepeatLast(lastVisit));
          row.appendChild(repeatBtn);
        }
        if (visits.length) {
          const histBtn = ce("button", { class: "nv2-history-btn" },
            `History (${visits.length})`);
          histBtn.addEventListener("click", () => openHistoryDrawer());
          row.appendChild(histBtn);
        }
        if (row.children.length) otherPtRowsHost.appendChild(row);
      }
    }
    refreshOtherPatientRows();
    ptGrid.appendChild(ptRows);

    // "Repeat last visit" — carries over clinical notes, advice, follow-up,
    // and items from the patient's most recent visit. Vitals are NOT carried
    // (those are fresh per-visit). Today's date is stamped. Save then creates
    // a fresh rx number (regular POST, not PUT — this is a NEW prescription).
    async function doRepeatLast(lastVisit) {
      if (!lastVisit) return;
      const confirm = await confirmDialog({
        title: "Repeat last visit?",
        message: "Carries over Complaints, History, Examination, Diagnosis, Investigations, Advice, Follow-up and all medicines from this patient's last visit. Today's date is stamped and a new prescription number is generated on save. Existing typed content will be REPLACED.",
        confirmLabel: "Repeat",
      });
      if (!confirm) return;
      // Pull full prior rx by id so we get items[] cleanly.
      let prior = lastVisit;
      try {
        if (lastVisit.id) prior = await api(`/api/prescriptions/${lastVisit.id}`);
      } catch {}
      // Overwrite narrative + items + advice/follow-up; preserve patient + lang.
      data.chief_complaints  = prior.chief_complaints  || "";
      data.history           = prior.history           || "";
      data.examination       = prior.examination       || "";
      data.diagnosis         = prior.diagnosis         || "";
      data.investigations    = prior.investigations    || "";
      data.advice            = prior.advice            || "";
      data.follow_up         = prior.follow_up         || "";
      data.items = (prior.items || []).map(it => ({
        medicine: it.medicine || "", form: it.form || "",
        strength: it.strength || "", dose: it.dose || "",
      }));
      data.visit_date = todayISO();
      // Resolve med refs against medCache so dose-rule lookup + allergy chips work.
      data.items.forEach(it => {
        const m = (state.medCache || []).find(x => x.name === it.medicine);
        if (m) it._medRef = m;
      });
      refreshPaper();
      try { toast(`Repeated from ${prior.rx_number || "last visit"} — review and save`, "success"); } catch {}
    }

    const ptRight = ce("div", { class: "nv2-pt-meta-right" });
    // Date row — inline click-to-edit. Displays formatted date as text;
    // clicking opens the native date picker. Single source of truth now that
    // the topbar Date input is gone.
    const dateRow = ce("div", { class: "nv2-pt-row" });
    dateRow.appendChild(ce("span", { class: "nv2-pt-lbl" }, L("Date","তারিখ")));
    const dateWrap = ce("span", { class: "nv2-pt-val normal nv2-date-cell" });
    const dateText = ce("span", { class: "nv2-date-text" }, fmtDate(data.visit_date) || data.visit_date);
    const dateInputPaper = ce("input", {
      type: "date", class: "nv2-date-input",
      value: data.visit_date || todayISO(),
      title: L("Click to change visit date","তারিখ পরিবর্তন করতে ক্লিক করুন"),
    });
    dateInputPaper.addEventListener("change", () => {
      data.visit_date = dateInputPaper.value || todayISO();
      dateText.textContent = fmtDate(data.visit_date) || data.visit_date;
    });
    dateWrap.appendChild(dateText);
    dateWrap.appendChild(dateInputPaper);
    dateRow.appendChild(dateWrap);
    ptRight.appendChild(dateRow);
    if (isEdit || isRepeat || preset?.rx_number) {
      const rxRow = ce("div", { class: "nv2-pt-row" });
      rxRow.appendChild(ce("span", { class: "nv2-pt-lbl" }, L("Rx No.","রেজিস্ট্রেশন")));
      rxRow.appendChild(ce("span", { class: "nv2-pt-val normal" }, preset?.rx_number || "—"));
      ptRight.appendChild(rxRow);
    }
    ptGrid.appendChild(ptRight);
    pt.appendChild(ptGrid);
    sheetEl.appendChild(pt);
    sheetEl.appendChild(ce("hr", { class: "hr" }));

    // ── Identity band ──
    // One clean row carrying the patient's identifying meta — separate from
    // the visit's vitals (which carry numbers, not identity). No "Phone:"
    // "Address:" labels — placeholders carry their job; labels only surface
    // once the field has a value (mirrors how the vitals row treats labels).
    const info = ce("div", { class: "nv2-info" });
    const infoRefs = {};       // input element refs keyed by field name
    let sexSegEl = null;
    if (!isEdit && !isRepeat) {
      // Sex first — a single primitive control, no label needed; the M / F /
      // O chips are self-evident.
      const sexWrap = ce("span", { class: "info-item info-sex" });
      sexSegEl = ce("span", { class: "nv2-newpt-seg" });
      [["Male", L("M","ছেলে")],["Female", L("F","মেয়ে")],["Other", L("O","অন্য")]]
        .forEach(([v, lbl]) => {
          const b = ce("button", {
            type: "button",
            class: "nv2-newpt-seg-b" + (patientEditDraft.sex === v ? " on" : ""),
            title: v,
            dataset: { sex: v },
          }, lbl);
          b.addEventListener("click", () => {
            patientEditDraft.sex = v;
            sexSegEl.querySelectorAll("button").forEach(x => x.classList.remove("on"));
            b.classList.add("on");
            refreshMetaSaveBtn();
          });
          sexSegEl.appendChild(b);
        });
      sexWrap.appendChild(sexSegEl);
      info.appendChild(sexWrap);

      function infoInput(key, lab, labBn, placeholder, width) {
        const wrap = ce("span", { class: "info-item" });
        // Label fades away when the field is empty (placeholder carries the
        // hint) and brightens once filled (so the doctor knows what the
        // value IS). Same rhythm as the vitals row.
        const labEl = ce("span", { class: "info-lab" }, L(lab, labBn));
        const inp = ce("input", {
          class: "e nv2-info-input",
          value: patientEditDraft[key] || "",
          placeholder: placeholder || "",
          style: width ? { width } : undefined,
        });
        inp.addEventListener("input", () => {
          patientEditDraft[key] = inp.value;
          refreshMetaSaveBtn();
        });
        infoRefs[key] = inp;
        wrap.appendChild(labEl);
        wrap.appendChild(inp);
        return wrap;
      }
      info.appendChild(infoInput("age_text",  "Age",       "বয়স",    "2y 5mo",      "62pt"));
      info.appendChild(infoInput("phone",     "Phone",     "ফোন",    "98765 43210", "100pt"));
      info.appendChild(infoInput("address",   "Address",   "ঠিকানা",  "address",     "140pt"));
      info.appendChild(infoInput("allergies", "Allergies", "এলার্জি", "none",        "140pt"));

      // Push values from the draft back into the rendered inputs / chips.
      // Called whenever a patient is picked, cleared, or the draft is
      // re-seeded from outside (e.g. dropdown click).
      syncInfoBandFromDraft = () => {
        for (const k of ["age_text","phone","address","allergies"]) {
          if (infoRefs[k]) infoRefs[k].value = patientEditDraft[k] || "";
        }
        if (sexSegEl) {
          sexSegEl.querySelectorAll("button").forEach(b =>
            b.classList.toggle("on", b.dataset.sex === patientEditDraft.sex));
        }
        refreshMetaSaveBtn();
      };
    }
    sheetEl.appendChild(info);

    // ── Vitals row ──
    const vit = ce("div", { class: "nv2-vitals" });
    function vitField(lab, key, units, unitClinicKey) {
      const wrap = ce("span", { class: "vit" });
      wrap.appendChild(ce("span", { class: "lab" }, lab + ":"));
      // Pre-parse stored "12.2 kg" → value 12.2 + unit kg. Default unit comes
      // from the clinic-wide preference (state.clinic.unit_weight etc.) so
      // NV1 + NV2 share the same persistent unit memory.
      let val = data[key] || ""; let unit = "";
      const clinicUnit = unitClinicKey && state.clinic
        ? state.clinic[unitClinicKey] : null;
      if (units) {
        const m = String(val).match(/^([^\s]+)\s+(.+)$/);
        if (m) { val = m[1]; unit = m[2]; }
        else if (clinicUnit && units.indexOf(clinicUnit) >= 0) { unit = clinicUnit; }
        else { unit = units[0]; }
      }
      // Non-empty placeholder (single dash) — the "Wt:" / "Ht:" label is
      // already visible next to the input so we don't repeat it as a hint,
      // but `:placeholder-shown` (used to fade the label when the field is
      // empty) only matches when a placeholder is present.
      const inp = ce("input", { class: "e", value: val, placeholder: " " });
      const flush = () => {
        const v = inp.value.trim();
        if (!v) { data[key] = ""; }
        else if (units) {
          const u = unitSel ? unitSel.value : units[0];
          data[key] = v + " " + u;
        } else {
          data[key] = v;
        }
        if (key === "weight") {
          patientCtx.weightKg = parseWeightKg(data[key]);
          refreshAllCalcs(); refreshCtx();
        }
      };
      inp.addEventListener("input", flush);
      inp.addEventListener("blur", flush);
      wrap.appendChild(inp);
      let unitSel = null;
      if (units) {
        // tabindex=-1: doctor tabs through values quickly (Wt → Ht → Temp → BP …)
        // without getting trapped on unit dropdowns they rarely change. Still
        // clickable to swap unit when needed.
        unitSel = ce("select", { class: "nv2-vit-unit", tabIndex: -1 });
        units.forEach(u => unitSel.appendChild(ce("option", { value: u, selected: u === unit }, u)));
        unitSel.addEventListener("change", () => {
          flush();
          // Persist clinic-wide unit preference — fire-and-forget; matches
          // NV1 behavior so switching unit on either page sticks for both.
          if (unitClinicKey) {
            try {
              const patch = { ...(state.clinic || {}) };
              patch[unitClinicKey] = unitSel.value;
              api("/api/clinic", { method: "POST", body: patch })
                .then(c => { state.clinic = c; })
                .catch(() => {});
            } catch {}
          }
        });
        wrap.appendChild(unitSel);
      }
      return wrap;
    }
    // Unit lists mirror NV1's (weight g/kg, height cm/m/ft, temp °F/°C) so
    // the clinic-wide unit preference is interchangeable across both pages.
    vit.appendChild(vitField(L("Wt","ওজন"),      "weight",      ["kg","g"],        "unit_weight"));
    vit.appendChild(vitField(L("Ht","উচ্চতা"),   "height",      ["cm","m","ft"],   "unit_height"));
    vit.appendChild(vitField(L("Temp","তাপ"),     "temperature", ["°F","°C"],       "unit_temp"));
    vit.appendChild(vitField("BP",                 "bp",          null));
    vit.appendChild(vitField(L("Pulse","পালস"),   "pulse",       null));
    vit.appendChild(vitField("SpO₂",              "spo2",        null));

    // Save button for patient-meta edits — appended at the right end of
    // the same strip so it sits next to the fields it persists. Visible
    // only when the draft is dirty. POSTs for a new patient (no id yet),
    // PUTs for an existing one.
    let metaSaveBtn = null, metaDupHint = null;
    if (!isEdit && !isRepeat) {
      metaSaveBtn = ce("button", { class: "nv2-meta-save" }, "");
      // Park the Save button at the right end of the IDENTITY band so it
      // sits next to the fields it persists, not next to the vitals.
      info.appendChild(metaSaveBtn);
      metaSaveBtn.addEventListener("click", async () => {
        const pp = patientCtx.patient;
        if (nameInputEl) patientEditDraft.name = nameInputEl.value;
        if (!patientEditDraft.name.trim()) {
          toast("Name is required", "error"); return;
        }
        const phoneErr = (typeof validatePhone === "function")
          ? validatePhone(patientEditDraft.phone) : null;
        if (phoneErr) { toast(phoneErr, "error"); return; }
        const ageErr = (typeof validateAge === "function")
          ? validateAge(patientEditDraft.age_text) : null;
        if (ageErr) { toast(ageErr, "error"); return; }
        metaSaveBtn.disabled = true;
        try {
          if (!pp) {
            const saved = await api("/api/patients",
              { method: "POST", body: patientEditDraft });
            toast(L("Patient saved","রোগী সেভ হয়েছে"), "success");
            state.selectedPatientId = saved.id;
            data.patient_id = saved.id;
            try { setPatient(await api(`/api/patients/${saved.id}`)); }
            catch { setPatient(saved); }
            refreshPaper(); refreshBanners(); refreshCtx(); refreshDock();
          } else {
            const id = patientEditDraft.id || pp.id;
            const body = {
              ...patientEditDraft,
              dob: pp.dob || "",
              notes: pp.notes || "",
              preferred_lang: pp.preferred_lang || undefined,
            };
            const updated = await api(`/api/patients/${id}`,
              { method: "PUT", body });
            toast(L("Saved","সেভ হয়েছে"), "success");
            try { setPatient(await api(`/api/patients/${id}`)); }
            catch { setPatient(updated); }
            refreshPaper(); refreshBanners(); refreshCtx(); refreshDock();
          }
        } catch (e) {
          toast(e.message, "error");
          metaSaveBtn.disabled = false;
        }
      });
      refreshMetaSaveBtn = () => {
        const dirty = patientDraftDirty();
        metaSaveBtn.style.display = dirty ? "" : "none";
        metaSaveBtn.textContent = patientCtx.patient
          ? L("Save changes","পরিবর্তন সেভ করুন")
          : L("Save patient","রোগী সেভ করুন");
      };
      refreshMetaSaveBtn();
    }
    sheetEl.appendChild(vit);

    // Duplicate-suspect strip — slim, sits under the identity band so the
    // doctor sees it while filling new meta.
    if (!isEdit && !isRepeat) {
      metaDupHint = ce("div", { class: "nv2-newpt-dup nv2-meta-dup" });
      sheetEl.insertBefore(metaDupHint, vit);
      refreshMetaDupHint = async () => {
        metaDupHint.innerHTML = "";
        if (patientCtx.patient) return;
        const q = (patientEditDraft.name || "").trim();
        if (q.length < 2) return;
        try {
          const list = await api(`/api/patients?q=${encodeURIComponent(q)}`);
          if (!list || !list.length) return;
          metaDupHint.appendChild(ce("span", { class: "nv2-newpt-dup-lbl" },
            L("Possible duplicates:","সম্ভাব্য নকল:")));
          list.slice(0, 3).forEach((p2, i) => {
            if (i > 0) metaDupHint.appendChild(ce("span", { class: "sep" }, " · "));
            const a = ce("a", { href: "#", class: "nv2-newpt-dup-link" },
              p2.name + (p2.phone ? ` (${p2.phone})` : ""));
            a.addEventListener("click", async (e) => {
              e.preventDefault();
              await pickPatient(p2);
            });
            metaDupHint.appendChild(a);
          });
        } catch {}
      };
      refreshMetaDupHint();
    }
    // Growth deltas line — editor-only chrome under the vitals row. Computed
    // from patient.visits[0] (most recent prior visit) when patient is set.
    const deltaLine = ce("div", { class: "nv2-vitals-delta" });
    sheetEl.appendChild(deltaLine);
    function refreshDeltas() {
      deltaLine.innerHTML = "";
      const pp = patientCtx.patient;
      const lastVisit = pp && (pp.visits || [])[0];
      if (!lastVisit) return;
      const days = daysSince(lastVisit.visit_date);
      function delta(label, key, parse, unit) {
        const cur = parse(data[key]);
        const prev = parse(lastVisit[key]);
        if (cur == null || prev == null) return;
        const diff = Math.round((cur - prev) * 100) / 100;
        if (diff === 0) return;
        const sign = diff > 0 ? "+" : "";
        const arrow = diff > 0 ? "↑" : "↓";
        const cls = diff > 0 ? "up" : "down";
        const node = ce("span", { class: "delta " + cls },
          ce("span", { class: "arrow" }, arrow),
          ` ${label} ${sign}${diff} ${unit}`,
          ce("span", { class: "from" },
            `  ·  was ${prev} ${unit}${days != null ? `, ${days}d ago` : ""}`),
        );
        deltaLine.appendChild(node);
      }
      delta(L("Wt","ওজন"), "weight", parseWeightKg, "kg");
      delta(L("Ht","উচ্চতা"), "height", v => {
        if (!v) return null;
        const m = String(v).match(/(\d+(?:\.\d+)?)/);
        return m ? parseFloat(m[1]) : null;
      }, "cm");
    }
    refreshDeltas();
    // Re-run when weight/height inputs change.
    vit.addEventListener("input", refreshDeltas);
    sheetEl.appendChild(ce("hr", { class: "hr" }));

    // ── Body split: 30% clinical | 70% rx ──
    const body = ce("div", { class: "nv2-body" });
    bodyContainer = body;

    // LEFT — clinical narrative
    const left = ce("div", { class: "nv2-clinical" });
    const NARR = [
      ["chief_complaints", L("Chief Complaints","অভিযোগ")],
      ["history",          L("History","ইতিহাস")],
      ["examination",      L("Examination","পরীক্ষা")],
      ["diagnosis",        L("Diagnosis","রোগ নির্ণয়")],
      ["investigations",   L("Investigations","পরীক্ষা-নিরীক্ষা")],
    ];
    NARR.forEach(([key, label]) => {
      const sect = ce("div", { class: "nv2-sect" });
      const lbl = ce("div", { class: "nv2-sect-lbl" }, label, snippetActions(key));
      sect.appendChild(lbl);
      const val = ce("div", {
        class: "nv2-sect-val e",
        contentEditable: "true",
        dataset: { placeholder: label.toLowerCase() + "…" },
      });
      val.textContent = data[key] || "";
      val.addEventListener("input", () => {
        data[key] = val.innerText;
        refreshSectVisibility();
        refreshDock();
      });
      attachBnIfNeeded(val);
      attachDictation(val);
      sect.appendChild(val);
      noteEls[key] = val;
      left.appendChild(sect);
    });
    body.appendChild(left);

    // RIGHT — Rx table + Advice + Follow-up
    const right = ce("div", { class: "nv2-rx" });

    const tbl = ce("table", { class: "nv2-rx-tbl" });
    const thead = ce("thead", {}, ce("tr", {},
      ce("th", { class: "th-rx" }, "℞"),
      ce("th", { class: "th-num" }, "#"),
      ce("th", { class: "th-med" }, L("Medicine","ওষুধ")),
      ce("th", { class: "th-dur" }, L("Dose / Duration","মাত্রা / সময়কাল")),
    ));
    tbl.appendChild(thead);
    rxBody = ce("tbody", {});
    tbl.appendChild(rxBody);
    right.appendChild(tbl);

    // Trailing "add medicine" row with shortcut hint + show-all toggle.
    const addRow = ce("div", { class: "nv2-rx-add" });
    addRow.appendChild(ce("span", { class: "plus" }, "+"));
    rxAddInput = ce("input", { placeholder: L("Type medicine…","ওষুধের নাম লিখুন…") });
    addRow.appendChild(rxAddInput);
    addRow.appendChild(ce("span", { class: "kbd-tip" },
      "press ",
      ce("span", { class: "k" }, "/"),
      " to jump here",
    ));
    // "Show all medicines" toggle — by default the autocomplete shows what
    // the doctor has prescribed before (recent + for-this-patient). Toggle on
    // to search the full library.
    const showAllWrap = ce("label", { class: "nv2-show-all" });
    const showAllChk = ce("input", { type: "checkbox" });
    showAllChk.checked = !!state.showAllMedicines;
    showAllChk.addEventListener("change", async () => {
      state.showAllMedicines = showAllChk.checked;
      if (showAllChk.checked
          && (!state.allMedCache || !state.allMedCache.length)
          && typeof loadAllMedicines === "function") {
        try { await loadAllMedicines(); } catch {}
      }
      try { toast(showAllChk.checked
        ? `Searching all ${(state.allMedCache || state.medCache || []).length} medicines`
        : `Searching recent + prior only`, "info"); } catch {}
    });
    showAllWrap.appendChild(showAllChk);
    showAllWrap.appendChild(ce("span", {}, "Show all medicines"));
    addRow.appendChild(showAllWrap);
    rxAddInput.addEventListener("focus", () => {
      const newItem = { medicine: "", form: "", strength: "", dose: "" };
      data.items.push(newItem);
      const built = buildRxRow(newItem);
      rxBody.appendChild(built.tr);
      rowRefs.push(built);
      renumber();
      setTimeout(() => { try { built.nameInput.focus(); } catch {} }, 0);
      rxAddInput.value = "";
      refreshOverflowHint();
    });
    right.appendChild(addRow);

    // A5-overflow guidance — A5 fits ~7 meds; beyond that the print page
    // wraps. Surfaces silently until the doctor crosses the threshold so
    // it's a helpful nudge, not noise. Mirrors NV1's `.rx-overflow-hint`.
    const overflowHint = ce("div", { class: "nv2-rx-overflow", style: { display: "none" } });
    right.appendChild(overflowHint);
    function refreshOverflowHint() {
      const filled = (data.items || []).filter(it => (it.medicine || "").trim()).length;
      if (filled <= 7) {
        overflowHint.style.display = "none";
        overflowHint.innerHTML = "";
        return;
      }
      overflowHint.innerHTML = "";
      overflowHint.appendChild(ce("span", { class: "ic" }, "📄"));
      overflowHint.appendChild(ce("span", {},
        ce("b", {}, `${filled} medicines `),
        "may overflow A5. Switch paper to A4 in ⋯ if it does."));
      overflowHint.style.display = "flex";
    }
    // Expose so other callsites (template apply, row remove) can refresh it.
    refreshPaperOverflow = refreshOverflowHint;

    // Advice
    const adv = ce("div", { class: "nv2-advice" });
    adv.appendChild(ce("div", { class: "nv2-advice-lbl" }, L("Advice","পরামর্শ"), snippetActions("advice")));
    const advVal = ce("div", {
      class: "nv2-advice-val e", contentEditable: "true",
      dataset: { placeholder: "advice…" },
    });
    advVal.textContent = data.advice || "";
    advVal.addEventListener("input", () => { data.advice = advVal.innerText; });
    attachBnIfNeeded(advVal);
    attachDictation(advVal);
    adv.appendChild(advVal);
    noteEls.advice = advVal;
    right.appendChild(adv);

    // Follow-up (no snippet — follow_up isn't in SNIPPET_FIELD_LABELS in app.js)
    const fu = ce("div", { class: "nv2-advice" });
    fu.appendChild(ce("div", { class: "nv2-advice-lbl" }, L("Follow-up","ফলো-আপ")));
    const fuVal = ce("div", {
      class: "nv2-advice-val e", contentEditable: "true",
      dataset: { placeholder: "follow-up…" },
    });
    fuVal.textContent = data.follow_up || "";
    fuVal.addEventListener("input", () => { data.follow_up = fuVal.innerText; });
    attachBnIfNeeded(fuVal);
    attachDictation(fuVal);
    fu.appendChild(fuVal);
    noteEls.follow_up = fuVal;
    right.appendChild(fu);

    body.appendChild(right);
    sheetEl.appendChild(body);

    // ── Signature — leave actual physical signing room above the line.
    //   ┌ hr-dash (cut-here rule, full width) ──┐
    //   │  ~ blank ~ 60pt of signing space      │
    //   │                       _______________ │  ← sig-line
    //   │                       Doctor          │  ← sig-name
    //   └────────────────────────────────────────┘
    const sigArea = ce("div", { class: "nv2-sig" });
    sigArea.appendChild(ce("hr", { class: "hr-dash" }));
    sigArea.appendChild(ce("div", { class: "sig-space" }));
    const sigRight = ce("div", { class: "sig-right" });
    if (c.signature_filename) {
      const sigWrap = ce("div", {
        style: { width: "100%", display: "flex", flexDirection: "column",
                 alignItems: "stretch" }
      });
      sigWrap.appendChild(ce("img", {
        src: `/clinic_signature?t=${Date.now()}`, alt: "Signature",
        style: { display: "block", width: "100%", maxHeight: "62pt",
                 objectFit: "contain", margin: "0 0 -8pt 0" }
      }));
      sigWrap.appendChild(ce("div", { class: "sig-line",
        style: { width: "100%" }}));
      sigWrap.appendChild(ce("div", { class: "sig-name",
        style: { textAlign: "center" }},
        c.doctor_name || L("Doctor","ডাক্তার")));
      sigRight.appendChild(sigWrap);
    } else {
      sigRight.appendChild(ce("div", { class: "sig-line" }));
      sigRight.appendChild(ce("div", { class: "sig-name" },
        c.doctor_name || L("Doctor","ডাক্তার")));
    }
    sigArea.appendChild(sigRight);
    sheetEl.appendChild(sigArea);

    if (c.footer_note) sheetEl.appendChild(ce("div", { class: "nv2-footer-note" }, c.footer_note));

    // Build rows from existing data.items
    for (const it of data.items) {
      const built = buildRxRow(it);
      rxBody.appendChild(built.tr);
      rowRefs.push(built);
    }
    refreshSectVisibility();

    // Smart initial focus:
    //   • patient already set  →  weight input (the next thing the doctor needs)
    //   • no patient yet       →  the inline patient picker on the paper
    setTimeout(() => {
      if (document.activeElement !== document.body) return;
      try {
        if (data.patient_id) {
          const wInp = vit.querySelector("input");
          if (wInp) { wInp.focus(); wInp.select && wInp.select(); }
        } else if (nameInputEl) {
          nameInputEl.focus();
        }
      } catch {}
    }, 30);
  }

  // ── Med row builder ──
  function buildRxRow(item) {
    const tr = ce("tr", {});
    if (findAllergyMatch(item.medicine)) tr.classList.add("is-allergy");

    tr.appendChild(ce("td", { class: "td-rx" }));   // empty cell where ℞ glyph sits in header
    const numTd = ce("td", { class: "td-num" }, "");
    tr.appendChild(numTd);

    const medTd = ce("td", { class: "td-med" });
    const nameAc = ce("div", { class: "nv2-ac" });
    const nameInput = ce("input", { class: "e", value: item.medicine || "", placeholder: "medicine…" });
    nameAc.appendChild(nameInput);
    medTd.appendChild(nameAc);
    const doseLine = ce("div", { class: "med-dose" });
    // dose lives in the duration column per print template (.td-dur). But the
    // visible "med-dose" line under the name is reserved for form/strength
    // glance text. Keep it empty unless we have form info.
    const detailLine = ce("div", { class: "med-dose" });
    medTd.appendChild(detailLine);
    tr.appendChild(medTd);

    const durTd = ce("td", { class: "td-dur" });
    // Dose is a contentEditable so long entries ("1 sachet in 1 L water; sip
    // throughout the day") wrap to multiple lines instead of clipping at
    // the column edge. Behaves like an input for the rest of the wiring
    // via a thin .value shim below.
    const doseInput = ce("div", {
      class: "e nv2-dose-ce",
      contentEditable: "true",
      dataset: { placeholder: "dose…" },
    });
    doseInput.textContent = item.dose || "";
    Object.defineProperty(doseInput, "value", {
      configurable: true,
      get() { return this.innerText || ""; },
      set(v) { this.innerText = v == null ? "" : String(v); },
    });
    doseInput.select = function () { /* no-op for CE — caret handling differs */ };
    durTd.appendChild(doseInput);
    // remove button — editor-only, never printed
    const rm = ce("button", { class: "row-rm", title: "Remove" }, "×");
    rm.addEventListener("click", () => {
      const idx = data.items.indexOf(item);
      if (idx >= 0) data.items.splice(idx, 1);
      // The auto-calc helper row is a sibling `tr.nv2-calc-row` inserted
      // right after this row — tear it down too, otherwise the warning
      // pill ("Auto-calc needs: …") survives the deletion.
      const next = tr.nextSibling;
      if (next && next.classList && next.classList.contains("nv2-calc-row")) {
        next.remove();
      }
      tr.remove();
      const ri = rowRefs.findIndex(r => r.item === item);
      if (ri >= 0) rowRefs.splice(ri, 1);
      renumber(); refreshSectVisibility();
      refreshPaperOverflow();
    });
    durTd.appendChild(rm);
    tr.appendChild(durTd);

    function refreshDetail() {
      const bits = [];
      if (item.form) bits.push(item.form);
      if (item.strength) bits.push(item.strength);
      detailLine.textContent = bits.join(" · ");
    }
    refreshDetail();

    // Autocomplete dropdown
    let acList = null; let acIdx = -1; let acItems = [];
    function closeAc() { if (acList) { acList.remove(); acList = null; acItems = []; acIdx = -1; } }
    function openAc(q) {
      closeAc();
      if (!q) return;
      const lc = q.toLowerCase();
      // Pool: full library when "Show all" is on, else the doctor's normal cache.
      const cache = (state.showAllMedicines && state.allMedCache && state.allMedCache.length)
        ? state.allMedCache
        : (typeof currentRxMedicineCache === "function"
            ? currentRxMedicineCache()
            : (state.medCache || []));
      let priority = [], other = [];
      cache.forEach(m => {
        const name = (m.name || "").toLowerCase();
        if (!name.includes(lc)) return;
        if (patientCtx.prescribedMeds.has(name)) priority.push(m); else other.push(m);
      });
      const items = [...priority, ...other].slice(0, 10);
      if (!items.length) return;
      acList = ce("div", { class: "nv2-ac-list" });
      if (priority.length) acList.appendChild(ce("div", { class: "ac-group" }, "For this patient"));
      items.forEach((m, i) => {
        const isPrior = (patientCtx.prescribedMeds.has((m.name||"").toLowerCase()));
        const node = ce("div", { class: "ac-item" },
          ce("span", {}, m.name || ""),
          ce("span", { class: "meta" }, [m.form, m.strength].filter(Boolean).join(" · ")),
          isPrior ? ce("span", { class: "for-pt" }, "for this patient") : null,
        );
        node.addEventListener("mousedown", (e) => { e.preventDefault(); pick(m); });
        acList.appendChild(node);
      });
      nameAc.appendChild(acList);
    }
    function pick(m) {
      item.medicine = m.name || "";
      item.form = m.form || "";
      item.strength = m.strength || "";
      item._medRef = m;
      item._suggested = false;
      nameInput.value = item.medicine;
      refreshDetail();
      if (m.dose_rule && (patientCtx.weightKg != null || patientCtx.ageMonths != null)) {
        const r = calcDose(m.dose_rule, patientCtx.weightKg, patientCtx.ageMonths);
        if (r && r.text) {
          item.dose = bnFmtCalc(r.text);
          doseInput.value = item.dose;
          item._suggested = true;
        }
      } else if (!item.dose && m.default_dose) {
        item.dose = (data.lang === "bn" ? (m.default_dose_bn || m.default_dose) : m.default_dose);
        doseInput.value = item.dose;
        item._suggested = true;
      }
      markSuggested();
      refreshChips();
      refreshCalcPanel();
      closeAc();
      ensureTrailingEmptyRow();
      try { doseInput.focus(); doseInput.select && doseInput.select(); } catch {}
    }
    // Tiny × button to clear an auto-filled dose. Visible only after pick().
    const clearSuggestedBtn = ce("button", {
      class: "nv2-clear-suggested",
      title: "Clear auto-filled dose",
      type: "button",
    }, "×");
    clearSuggestedBtn.style.display = "none";
    clearSuggestedBtn.addEventListener("click", (e) => {
      e.preventDefault();
      item.dose = ""; item._suggested = false;
      doseInput.value = "";
      markSuggested();
      refreshCalcPanel();
      try { doseInput.focus(); } catch {}
    });
    durTd.appendChild(clearSuggestedBtn);
    function markSuggested() {
      doseInput.classList.toggle("nv2-suggested", !!item._suggested);
      clearSuggestedBtn.style.display = item._suggested ? "" : "none";
    }
    nameInput.addEventListener("input", () => {
      item.medicine = nameInput.value;
      item._medRef = null;
      openAc(nameInput.value.trim());
      refreshChips();
      refreshPaperOverflow();
    });
    nameInput.addEventListener("keydown", (e) => {
      if (!acList) return;
      const nodes = Array.from(acList.querySelectorAll(".ac-item"));
      if (e.key === "ArrowDown") { e.preventDefault(); acIdx = Math.min(nodes.length - 1, acIdx + 1); paint(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); acIdx = Math.max(0, acIdx - 1); paint(); }
      else if (e.key === "Enter" && acIdx >= 0) { e.preventDefault(); pick(acItems[acIdx] || (state.medCache || []).find(m => (m.name||"").toLowerCase().includes(nameInput.value.toLowerCase()))); }
      else if (e.key === "Escape") closeAc();
      function paint() {
        nodes.forEach((n, i) => n.classList.toggle("active", i === acIdx));
        if (nodes[acIdx]) nodes[acIdx].scrollIntoView({ block: "nearest" });
      }
    });
    nameInput.addEventListener("blur", () => setTimeout(closeAc, 150));

    doseInput.addEventListener("input", () => {
      item.dose = doseInput.value;
      if (item._suggested) { item._suggested = false; markSuggested(); }
    });
    // Enter on the dose input advances to the next medicine row — the most
    // natural OPD typing flow (med name → dose → next med → dose → …).
    // Shift+Enter inserts a newline so long doses can wrap manually.
    doseInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        ensureTrailingEmptyRow();
        const inputs = Array.from(rxBody.querySelectorAll(".td-med input"));
        const idx = inputs.findIndex(inp => inp === nameInput);
        const next = inputs[idx + 1];
        if (next) { try { next.focus(); } catch {} }
      }
    });

    function refreshChips() {
      tr.classList.toggle("is-allergy", !!findAllergyMatch(item.medicine));
    }
    refreshChips();

    // Per-row dose-calc detail panel — shows the auto-calculated dose math
    // when a medicine has a dose_rule + weight/age in scope. Lets the doctor
    // compare the typed dose against the calculation. "Apply" overwrites
    // the typed dose with the calc; "Matches calc" if they already agree.
    function refreshCalcPanel() {
      const existing = tr.nextSibling;
      if (existing && existing.classList && existing.classList.contains("nv2-calc-row")) existing.remove();
      const m = item._medRef;
      if (!m || !m.dose_rule) return;
      const c = calcDose(m.dose_rule, patientCtx.weightKg, patientCtx.ageMonths);
      if (!c) return;
      const tr2 = ce("tr", { class: "nv2-calc-row" });
      tr2.appendChild(ce("td", {}));   // align under th-rx
      tr2.appendChild(ce("td", {}));   // align under td-num
      const td = ce("td", { colSpan: 2, class: "nv2-calc-cell" });
      if (!c.computed) {
        const need = (c.warnings && c.warnings[0]) || "missing context";
        td.appendChild(ce("span", { class: "calc-pill warn" }, `Auto-calc needs: ${need}`));
      } else {
        const calcText = bnFmtCalc(c.text);
        const typed = (item.dose || "").trim();
        const same = typed && typed.replace(/\s+/g," ") === calcText.replace(/\s+/g," ");
        const wrap = ce("span", { class: "calc-row" });
        if (same) {
          wrap.appendChild(ce("span", { class: "calc-pill matches" }, "✓ Matches auto-calc"));
        } else {
          const apply = ce("span", { class: "calc-pill", title: "Click to overwrite the typed dose" },
            ce("span", { class: "ico" }, "▸"),
            ` Apply auto-calc: `,
            ce("b", {}, calcText),
          );
          apply.addEventListener("click", () => {
            item.dose = calcText; doseInput.value = calcText;
            refreshCalcPanel();
          });
          wrap.appendChild(apply);
        }
        // Show the dose-rule math (e.g. "15 mg/kg × 12.2 kg ÷ 50 mg/ml = 3.66 ml")
        // so the doctor can verify the calc before applying it. Mono font for
        // numbers; muted color so it never competes with the apply pill.
        if (c.detail) {
          wrap.appendChild(ce("span", { class: "calc-detail mono" }, c.detail));
        }
        if (c.warnings && c.warnings.length) {
          c.warnings.forEach(w => wrap.appendChild(
            ce("span", { class: "calc-warning" }, "⚠ ", w)));
        }
        td.appendChild(wrap);
      }
      tr2.appendChild(td);
      if (tr.parentNode) tr.parentNode.insertBefore(tr2, tr.nextSibling);
    }

    function recalc() {
      if (item._medRef && item._medRef.dose_rule) {
        const r = calcDose(item._medRef.dose_rule, patientCtx.weightKg, patientCtx.ageMonths);
        if (r && r.text && !item.dose.trim()) {
          item.dose = bnFmtCalc(r.text); doseInput.value = item.dose;
        }
      }
      refreshCalcPanel();
    }

    // Update the calc panel as the doctor types into the dose field.
    doseInput.addEventListener("input", () => { refreshCalcPanel(); });
    // Initial render once the row mounts.
    setTimeout(refreshCalcPanel, 0);

    return { item, tr, recalc, refreshChips, refreshCalcPanel, nameInput, doseInput, refreshDetail };
  }
  function renumber() {
    if (!rxBody) return;
    // The body interleaves med rows with nv2-calc-row helpers. Only the med
    // rows have a .td-num, and they're the only ones that should carry a
    // visible index — otherwise the calc-row's empty slot makes the
    // sequence read "1, [gap], 3".
    let n = 0;
    Array.from(rxBody.querySelectorAll("tr")).forEach((tr) => {
      const numTd = tr.querySelector(".td-num");
      if (numTd) { n++; numTd.textContent = n + "."; }
    });
  }
  // Always keep one blank trailing row so the doctor can keep typing without
  // reaching for "+ Type medicine…". Called whenever a row gets a name+dose,
  // and after Enter on the dose input.
  function ensureTrailingEmptyRow() {
    if (!rxBody) return;
    const allItems = data.items;
    const last = allItems[allItems.length - 1];
    if (last && ((last.medicine || "").trim() || (last.dose || "").trim())) {
      const newItem = { medicine: "", form: "", strength: "", dose: "" };
      data.items.push(newItem);
      const built = buildRxRow(newItem);
      rxBody.appendChild(built.tr);
      rowRefs.push(built);
      renumber();
    }
  }
  function refreshAllCalcs() { rowRefs.forEach(r => r.recalc && r.recalc()); }
  function refreshSectVisibility() {
    // EDITOR always shows the clinical column so the doctor has labelled
    // slots to type into. PRINT (server-side) handles the no-notes collapse
    // based on saved data. Without the labels visible here the doctor
    // wouldn't know those fields exist — that's the friction the goal
    // explicitly forbids.
    if (!bodyContainer) return;
    bodyContainer.classList.remove("no-notes");
    renumber();
  }
  function refreshPaper() {
    if (!sheetEl) return;
    // For the toggles that change labels (EN/BN), we rebuild the paper to
    // refresh every label in one pass. State (data, rowRefs) is preserved
    // because we don't touch `data` or the closures.
    rowRefs.length = 0; sheetEl.remove(); sheetEl = null; renderPaper();
  }

  function renderPickerOrPaper() {
    // No more modal picker — the paper itself carries the inline patient
    // autocomplete on the Patient row. Always render the paper.
    if (pickerEl) { pickerEl.remove(); pickerEl = null; }
    renderPaper();
    refreshDock();
  }

  // ────────────────────────────────────────────────────────────────────────
  // Templates rail (slide-in from right edge)
  // ────────────────────────────────────────────────────────────────────────
  let tplRailEl = null, tplBackdropEl = null;
  function tplUseCounts() {
    try { return JSON.parse(localStorage.getItem("clinic.tplUseCounts") || "{}") || {}; }
    catch { return {}; }
  }
  function bumpTplCount(id) {
    try {
      const c = tplUseCounts(); c[String(id)] = (c[String(id)] || 0) + 1;
      localStorage.setItem("clinic.tplUseCounts", JSON.stringify(c));
    } catch {}
  }
  function toggleTemplatesRail() {
    if (tplRailEl && tplRailEl.classList.contains("open")) {
      tplRailEl.classList.remove("open"); tplBackdropEl && tplBackdropEl.classList.remove("open");
      return;
    }
    if (!tplRailEl) renderTemplatesRail();
    tplRailEl.classList.add("open"); tplBackdropEl && tplBackdropEl.classList.add("open");
    const s = tplRailEl.querySelector(".search");
    if (s) setTimeout(() => { try { s.focus(); } catch {} }, 120);
  }
  function renderTemplatesRail() {
    tplBackdropEl = ce("div", { class: "nv2-tplrail-bd" });
    tplBackdropEl.addEventListener("click", () => toggleTemplatesRail());
    document.body.appendChild(tplBackdropEl);
    tplRailEl = ce("div", { class: "nv2-tplrail" });
    const hd = ce("div", { class: "hd" });
    hd.appendChild(ce("div", { class: "title" }, "Templates"));
    const closeBtn = ce("button", { class: "close", "aria-label": "Close" }, "✕");
    closeBtn.addEventListener("click", () => toggleTemplatesRail());
    hd.appendChild(closeBtn);
    tplRailEl.appendChild(hd);
    const search = ce("input", { class: "search", placeholder: "Search templates…" });
    tplRailEl.appendChild(search);
    const listHost = ce("div", { class: "list" });
    tplRailEl.appendChild(listHost);
    document.body.appendChild(tplRailEl);

    function paint(filter = "") {
      listHost.innerHTML = "";
      const templates = (state.templates || []);
      const counts = tplUseCounts();
      const f = filter.toLowerCase().trim();
      const matches = (t) => {
        if (!f) return true;
        return [t.name, t.category, t.diagnosis, t.chief_complaints]
          .some(s => String(s || "").toLowerCase().includes(f));
      };
      const filtered = templates.filter(matches);
      // Frequently used = top 6 by usage count, only if no filter active.
      if (!f) {
        const ranked = filtered.slice()
          .map(t => ({ t, c: counts[String(t.id)] || 0 }))
          .sort((a, b) => b.c - a.c)
          .filter(x => x.c > 0)
          .slice(0, 6)
          .map(x => x.t);
        if (ranked.length) {
          listHost.appendChild(ce("div", { class: "group" }, "Frequently used"));
          ranked.forEach(t => listHost.appendChild(tplRow(t, counts[String(t.id)])));
        }
      }
      // Group remaining by category
      const byCat = {};
      filtered.forEach(t => {
        const cat = t.category || "Other";
        (byCat[cat] = byCat[cat] || []).push(t);
      });
      const cats = Object.keys(byCat).sort();
      cats.forEach(cat => {
        listHost.appendChild(ce("div", { class: "group" }, cat));
        byCat[cat].forEach(t => listHost.appendChild(tplRow(t, counts[String(t.id)])));
      });
      if (!filtered.length) {
        listHost.appendChild(ce("div", { style: { padding: "12px", color: "#888", fontSize: "12px", fontStyle: "italic" } },
          "No templates match. Add new in the Templates tab."));
      }
    }
    function tplRow(t, count) {
      const row = ce("div", { class: "tpl" });
      row.appendChild(ce("div", {}, t.name || ""));
      const meta = ce("div", { class: "meta" });
      meta.appendChild(ce("span", {}, [t.category, t.items && t.items.length ? `${t.items.length} med` : null]
        .filter(Boolean).join(" · ")));
      if (count) meta.appendChild(ce("span", {}, `×${count}`));
      row.appendChild(meta);
      row.addEventListener("click", () => {
        applyTemplate(t);
        toggleTemplatesRail();
      });
      return row;
    }
    paint();
    search.addEventListener("input", () => paint(search.value));
  }

  function applyTemplate(t) {
    bumpTplCount(t.id);
    const isBn = (data.lang || state.lang) === "bn";
    const xlate = (en, bn) => isBn ? (bn || en) : en;
    let appended = 0;
    const fill = (key, val) => {
      if (!val) return;
      const cur = data[key] || "";
      const sep = cur && !cur.endsWith("\n") ? "\n" : "";
      data[key] = cur ? (cur + sep + val) : val;
      if (noteEls[key]) noteEls[key].textContent = data[key];
      appended++;
    };
    fill("chief_complaints", xlate(t.chief_complaints, t.chief_complaints_bn));
    fill("diagnosis",        xlate(t.diagnosis,        t.diagnosis_bn));
    fill("investigations",   xlate(t.investigations,   t.investigations_bn));
    fill("advice",           xlate(t.advice,           t.advice_bn));

    const itemsSrc = isBn
      ? (t.items_bn && t.items_bn.length ? t.items_bn : t.items)
      : t.items;
    let calcApplied = 0;
    for (const it of (itemsSrc || [])) {
      const m = (state.medCache || []).find(x => x.name === it.medicine);
      let chosenDose = it.dose || "";
      let medRef = m || null;
      if (m && m.dose_rule) {
        const c = calcDose(m.dose_rule, patientCtx.weightKg, patientCtx.ageMonths);
        if (c && c.computed && c.text) { chosenDose = bnFmtCalc(c.text); calcApplied++; }
      }
      if (!chosenDose && m) {
        chosenDose = (isBn ? (m.default_dose_bn || m.default_dose) : m.default_dose) || "";
      }
      const newItem = {
        medicine: it.medicine || "",
        form: (m && m.form) || it.form || "",
        strength: (m && m.strength) || it.strength || "",
        dose: chosenDose,
        _medRef: medRef,
      };
      data.items.push(newItem);
      if (rxBody) {
        const built = buildRxRow(newItem);
        rxBody.appendChild(built.tr);
        rowRefs.push(built);
      }
    }
    try {
      toast(calcApplied > 0
        ? `Applied: ${t.name} · ${calcApplied} dose${calcApplied === 1 ? "" : "s"} auto-calculated`
        : `Applied: ${t.name}`,
        "success");
    } catch {}
    refreshSectVisibility();
    refreshDock();
    refreshPaperOverflow();
    // Bump-count visibility — repaint the side rail so the ×N badge updates
    // without waiting for a re-render.
    try { paintSideTemplates(sideSearchInput && sideSearchInput.value || ""); } catch {}
  }

  // ────────────────────────────────────────────────────────────────────────
  // Patient-history drawer (slide-in from right)
  // Mirrors the Templates rail visual pattern so both feel like sibling
  // affordances. Each row = one visit; click "Repeat" to clone it as today's
  // fresh prescription.
  // ────────────────────────────────────────────────────────────────────────
  let histRailEl = null, histBackdropEl = null;
  function openHistoryDrawer() {
    if (histRailEl && histRailEl.classList.contains("open")) {
      histRailEl.classList.remove("open");
      histBackdropEl && histBackdropEl.classList.remove("open");
      return;
    }
    if (!histRailEl) buildHistoryDrawer();
    paintHistoryDrawer();
    histRailEl.classList.add("open");
    histBackdropEl && histBackdropEl.classList.add("open");
  }
  function buildHistoryDrawer() {
    histBackdropEl = ce("div", { class: "nv2-tplrail-bd" });
    histBackdropEl.addEventListener("click", () => openHistoryDrawer());
    document.body.appendChild(histBackdropEl);
    histRailEl = ce("div", { class: "nv2-tplrail nv2-histrail" });
    const hd = ce("div", { class: "hd" });
    hd.appendChild(ce("div", { class: "title" }, "Previous visits"));
    const closeBtn = ce("button", { class: "close", "aria-label": "Close" }, "✕");
    closeBtn.addEventListener("click", () => openHistoryDrawer());
    hd.appendChild(closeBtn);
    histRailEl.appendChild(hd);
    histRailEl.appendChild(ce("div", { class: "list", id: "nv2-hist-list" }));
    document.body.appendChild(histRailEl);
  }
  function paintHistoryDrawer() {
    if (!histRailEl) return;
    const listHost = histRailEl.querySelector(".list");
    listHost.innerHTML = "";
    const visits = (patientCtx.patient && patientCtx.patient.visits) || [];
    if (!visits.length) {
      listHost.appendChild(ce("div", {
        style: { padding: "16px", color: "var(--ink-mute)", fontStyle: "italic", fontSize: "12.5px" },
      }, "No previous visits."));
      return;
    }
    visits.forEach(v => {
      const card = ce("div", { class: "nv2-hist-card" });
      const head = ce("div", { class: "head" });
      const days = daysSince(v.visit_date);
      head.appendChild(ce("div", { class: "when" },
        v.visit_date ? fmtDate(v.visit_date) : "",
        ce("span", { class: "ago" }, days != null ? ` · ${days}d ago` : ""),
      ));
      head.appendChild(ce("div", { class: "rxn mono" }, v.rx_number || ""));
      card.appendChild(head);
      // Quick diagnostic summary
      if (v.diagnosis) {
        card.appendChild(ce("div", { class: "diag" }, v.diagnosis));
      }
      // Medicines list (compact)
      const items = v.items || [];
      if (items.length) {
        const meds = ce("ul", { class: "meds" });
        items.slice(0, 8).forEach(it => {
          const li = ce("li", {},
            ce("span", { class: "name" }, it.medicine || ""),
            it.dose ? ce("span", { class: "dose mono" }, " · " + it.dose) : null,
          );
          meds.appendChild(li);
        });
        if (items.length > 8) meds.appendChild(ce("li", { class: "more" }, `+ ${items.length - 8} more`));
        card.appendChild(meds);
      }
      // Actions
      const acts = ce("div", { class: "acts" });
      const repeat = ce("button", { class: "btn primary btn-sm" }, "↻ Repeat this");
      repeat.addEventListener("click", () => {
        openHistoryDrawer();
        doRepeatLast(v);
      });
      const view = ce("button", { class: "btn ghost btn-sm" }, "View print");
      view.addEventListener("click", () => {
        if (v.id) window.open(`/print/${v.id}`, "_blank");
      });
      acts.appendChild(repeat);
      acts.appendChild(view);
      card.appendChild(acts);
      listHost.appendChild(card);
    });
  }

  // ────────────────────────────────────────────────────────────────────────
  // Save + cancel
  // ────────────────────────────────────────────────────────────────────────
  async function save(action) {
    if (!data.patient_id) { try { toast("Pick a patient first", "error"); } catch {} return; }
    const payload = {
      patient_id: data.patient_id, visit_date: data.visit_date || todayISO(),
      weight: data.weight || "", height: data.height || "",
      temperature: data.temperature || "", bp: data.bp || "",
      pulse: data.pulse || "", spo2: data.spo2 || "",
      chief_complaints: data.chief_complaints || "", history: data.history || "",
      examination: data.examination || "", diagnosis: data.diagnosis || "",
      investigations: data.investigations || "", advice: data.advice || "",
      follow_up: data.follow_up || "",
      items: (data.items || [])
        .map(({ medicine, form, strength, dose }) => ({ medicine, form, strength, dose }))
        .filter(x => (x.medicine || "").trim() && (x.dose || "").trim()),
      lang: data.lang || "en",
    };
    try {
      let rx;
      if (isEdit) {
        rx = await api(`/api/prescriptions/${state.editingRxId}`, { method: "PUT", body: payload });
        try { toast(`Updated ${rx.rx_number}`, "success"); } catch {}
      } else {
        rx = await api("/api/prescriptions", { method: "POST", body: payload });
        try { toast(`Saved ${rx.rx_number}`, "success"); } catch {}
      }
      if (action === "print" || action === "next_print") window.open(`/print/${rx.id}`, "_blank");
      clearDraft();
      if (window.__nv2DraftTimer) { clearInterval(window.__nv2DraftTimer); window.__nv2DraftTimer = null; }
      // Tactile feedback — pulse the dock green so the doctor feels the save
      // landed even if the toast scrolled past their attention.
      try {
        dock.classList.add("flash-ok");
        setTimeout(() => dock.classList.remove("flash-ok"), 800);
      } catch {}
      const wasEdit = isEdit;
      // OPD continuous flow: any save in fresh-new or repeat mode lands the
      // doctor back on NV2 with a clean form, ready for the next patient.
      // Edit mode goes back to /prescriptions (where Edit was launched from).
      const nextView = wasEdit ? "prescriptions" : "new_visit_2";
      navigate({ view: nextView, editingRxId: null, repeatFromRxId: null,
        selectedPatientId: null });
    } catch (e) { try { toast(e.message || "Save failed", "error"); } catch {} }
  }

  function cancelEdit() {
    navigate({
      view: (isEdit || isRepeat) ? (isEdit ? "prescriptions" : "patients") : "dashboard",
      editingRxId: null, repeatFromRxId: null, selectedPatientId: null,
    });
  }

  // ────────────────────────────────────────────────────────────────────────
  // Keyboard shortcuts (document-level — same set as renderNewVisit's)
  // ────────────────────────────────────────────────────────────────────────
  const keyHandler = (e) => {
    if (state.view !== "new_visit_2") return;
    const meta = e.metaKey || e.ctrlKey;
    if (meta && (e.key === "s" || e.key === "S")) { e.preventDefault(); save("none"); }
    else if (meta && e.shiftKey && (e.key === "p" || e.key === "P")) { e.preventDefault(); save("next_print"); }
    else if (meta && (e.key === "p" || e.key === "P")) { e.preventDefault(); save("print"); }
    else if (meta && e.shiftKey && e.key === "Enter") { e.preventDefault(); save("next"); }
    else if (meta && e.key === "Enter") { e.preventDefault(); save("none"); }
    else if (e.key === "Escape" && !document.querySelector(".modal-backdrop")) {
      // Esc closes any open popover (⋯ menu, etc) — never nukes the visit.
      // The explicit "Reset draft" / "Cancel visit" controls are the only way
      // to drop work, so a stray Esc can't ever cost the doctor a draft.
      if (dockMenuEl) { e.preventDefault(); dockMenuEl.remove(); dockMenuEl = null; }
    } else if (e.key === "/" && !meta && !e.altKey) {
      const t = e.target; const tag = (t && t.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || (t && t.isContentEditable)) return;
      e.preventDefault();
      if (rxAddInput) rxAddInput.focus();
    }
  };
  if (window.__nv2KeyHandler) document.removeEventListener("keydown", window.__nv2KeyHandler);
  window.__nv2KeyHandler = keyHandler;
  document.addEventListener("keydown", keyHandler);

  // ────────────────────────────────────────────────────────────────────────
  // Draft autosave (fresh-new only; edit/repeat already loaded from saved rx)
  // ────────────────────────────────────────────────────────────────────────
  if (!isEdit && !isRepeat) {
    if (window.__nv2DraftTimer) clearInterval(window.__nv2DraftTimer);
    window.__nv2DraftTimer = setInterval(() => {
      if (state.view !== "new_visit_2") return;
      saveDraft(data);
      lastDraftTs = Date.now();
      refreshSaveStatus();
    }, 1500);
    // Save-on-close — covers tab close, refresh, and OS shutdown so the
    // 1.5 s timer never loses the last keystroke before exit.
    if (window.__nv2DraftBeforeUnload) {
      window.removeEventListener("beforeunload", window.__nv2DraftBeforeUnload);
    }
    window.__nv2DraftBeforeUnload = () => saveDraft(data);
    window.addEventListener("beforeunload", window.__nv2DraftBeforeUnload);
  }

  // ────────────────────────────────────────────────────────────────────────
  // Bootstrap
  // ────────────────────────────────────────────────────────────────────────
  renderPickerOrPaper();
}

window.renderNewVisit2 = renderNewVisit2;

})();
