/* ============================================================================
   Clinic — frontend SPA
   Apple-inspired, vanilla JS, no framework, no build step.
   ============================================================================ */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const ce = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else el[k] = v;
  }
  for (const k of kids.flat()) {
    if (k == null || k === false) continue;
    el.appendChild(typeof k === "string" || typeof k === "number"
      ? document.createTextNode(String(k)) : k);
  }
  return el;
};

// ----------------------------------------------------------------------------
// New Visit draft cache.
// ----------------------------------------------------------------------------
// The doctor often pivots mid-prescription — looks something up in
// Templates, scrolls Patients to verify a phone number, etc. Without
// persistence, switching tabs would wipe everything they've typed.
//
// We auto-save the New Visit form state to localStorage on a steady
// 1.5-second interval and restore it whenever the user returns to the
// New Visit tab (or refreshes the page). The draft is cleared on a
// successful save and via the Reset button in the topbar.
//
// Drafts only apply to brand-new prescriptions — Edit and Repeat modes
// load from the prescription itself, so we deliberately skip the
// restore + auto-save in those flows.
// ----------------------------------------------------------------------------
const DRAFT_KEY = "clinic.newVisitDraft";
const DRAFT_TTL_MS = 24 * 3600 * 1000;       // discard drafts > 24h old

function saveNewVisitDraft(data) {
  if (!data) return;
  try {
    // Strip the per-row _medRef back-pointer — it's a runtime cache that
    // the autocomplete refills via name lookup; persisting it would
    // bloat the JSON and risk circular references when we revisit.
    const items = (data.items || []).map(it => ({
      medicine: it.medicine || "", form: it.form || "",
      strength: it.strength || "", dose: it.dose || "",
    }));
    const payload = {
      ts: Date.now(),
      patient_id: data.patient_id || null,
      visit_date: data.visit_date || "",
      weight: data.weight || "", height: data.height || "",
      temperature: data.temperature || "", bp: data.bp || "",
      pulse: data.pulse || "", spo2: data.spo2 || "",
      chief_complaints: data.chief_complaints || "",
      history: data.history || "",
      examination: data.examination || "",
      diagnosis: data.diagnosis || "",
      investigations: data.investigations || "",
      items,
      advice: data.advice || "",
      follow_up: data.follow_up || "",
      lang: data.lang || "en",
    };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
  } catch {}
}

function loadNewVisitDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    // Stale drafts (>24h) are silently discarded — assume the doctor
    // moved on and the half-finished prescription is no longer valid.
    if (d.ts && Date.now() - d.ts > DRAFT_TTL_MS) {
      localStorage.removeItem(DRAFT_KEY);
      return null;
    }
    return d;
  } catch { return null; }
}

function clearNewVisitDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch {}
}

/** A draft is "meaningful" only if it has at least one filled-in field
 *  beyond the empty defaults. Stops a stale empty record from showing
 *  the "draft restored" banner. */
function draftHasContent(d) {
  if (!d) return false;
  if (d.patient_id) return true;
  if ((d.items || []).some(it =>
      (it.medicine || "").trim() || (it.dose || "").trim())) return true;
  const fields = ["chief_complaints", "history", "examination",
                  "diagnosis", "investigations", "advice", "follow_up",
                  "weight", "height", "temperature", "bp", "pulse", "spo2"];
  return fields.some(k => ((d[k] || "")).trim());
}

// ----------------------------------------------------------------------------
// Bengali-capable input/textarea factory.
//
// Use anywhere dad types free-form text that should be Bengali when the app
// is in Bengali mode. Sets data-bengali="on" by default, attaches the
// InScript engine, and renders a small EN|বাং chip beside the field so dad
// can override per-field (e.g., type one English line in an otherwise-BN
// note).
//
//   bnInput("textarea", { class: "input", value: "...", oninput: ... },
//           { lang: state.lang })
//
// `opts.lang` is the initial language for THIS field — defaults to
// state.lang. `opts.label` (optional) renders a label with the chip.
// `opts.skipBengali` forces English-only (used for medicine names, phones,
// numeric IDs).
// ----------------------------------------------------------------------------
function bnInput(tag, props = {}, opts = {}) {
  const initial = opts.skipBengali ? "en" : (opts.lang || state.lang || "en");
  const el = ce(tag, props);
  // Attach immediately if Bengali; the engine is idempotent.
  if (initial === "bn" && !opts.skipBengali) {
    el.dataset.bengali = "on";
    el.setAttribute("inputmode", "none");
    if (window.InScript) window.InScript.attach(el);
  }
  return el;
}

// ----------------------------------------------------------------------------
// Browser-native dictation (Web Speech API).
//
// Wraps SpeechRecognition with a per-textarea controller that the doctor
// can toggle from a small mic button. Inserts only FINAL transcripts at the
// caret (or appends to the end if the field isn't focused), never overwrites
// typed text, and never auto-submits anything. Only one recognizer runs at
// a time across the page — starting another stops the previous.
//
//   const ctrl = makeDictation(textarea, () => "bn"); // or "en"
//   ctrl.toggle();   // start/stop
//   ctrl.stop();     // forced stop
//   ctrl.isActive(); // boolean
//
// `getLang` is a function so the recognizer picks up the latest per-Rx
// language at start-time (the prescription's lang chip can flip).
//
// Returns null if the browser doesn't expose SpeechRecognition — callers
// should hide the mic button in that case.
// ----------------------------------------------------------------------------
const _dictation = { current: null };

function dictationSupported() {
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

function makeDictation(textarea, getLang) {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) return null;

  let rec = null;
  let active = false;
  const listeners = new Set();

  // BCP-47 language tag for SpeechRecognition. Indian English / Bangla
  // (India) are the closest match for this clinic's users; "bn-BD" also
  // works in some Chrome builds but bn-IN is more widely supported.
  function langTag() {
    const l = (typeof getLang === "function" ? getLang() : getLang) || "en";
    return l === "bn" ? "bn-IN" : "en-IN";
  }

  // Insert text at the textarea's current caret position (or append to
  // the end if the field isn't focused). Mirrors the value into the
  // associated data object via a fresh `input` event so existing
  // oninput handlers (data binding, refreshSaveStatus) still fire.
  function insertText(chunk) {
    if (!chunk) return;
    const cur = textarea.value || "";
    const focused = (document.activeElement === textarea);
    let start, end;
    if (focused && typeof textarea.selectionStart === "number") {
      start = textarea.selectionStart;
      end = textarea.selectionEnd;
    } else {
      start = end = cur.length;
    }
    const before = cur.slice(0, start);
    const after  = cur.slice(end);
    // Add a leading space when joining onto existing words; trim a leading
    // space the recognizer sometimes emits.
    let piece = chunk.replace(/^\s+/, "");
    if (before && !/\s$/.test(before) && !/^[,.;:!?)]/.test(piece)) {
      piece = " " + piece;
    }
    const next = before + piece + after;
    textarea.value = next;
    const caret = (before + piece).length;
    try { textarea.setSelectionRange(caret, caret); } catch {}
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function notify() { listeners.forEach(fn => { try { fn(active); } catch {} }); }

  async function ensureMicPermission() {
    // SpeechRecognition permission UX is inconsistent on mobile browsers. Some
    // builds fail with `not-allowed` without showing a prompt. A short
    // getUserMedia probe is the reliable host/browser permission request; we
    // immediately stop the stream because actual audio capture is handled by
    // SpeechRecognition.
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return true;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(t => { try { t.stop(); } catch {} });
      return true;
    } catch (err) {
      const name = err && err.name;
      const msg = (name === "NotAllowedError" || name === "PermissionDeniedError")
        ? "Microphone blocked. Tap the browser/site lock and allow Microphone for this clinic."
        : "Microphone permission is needed for voice input.";
      try { toast(msg, "error"); } catch {}
      return false;
    }
  }

  function buildRec() {
    const r = new Rec();
    r.continuous = true;
    r.interimResults = false;
    r.lang = langTag();
    r.onresult = (ev) => {
      let finalChunk = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res.isFinal) finalChunk += res[0].transcript;
      }
      if (finalChunk) insertText(finalChunk);
    };
    r.onend = () => {
      // Some browsers stop the recognizer after a short silence even when
      // continuous=true. If the user hasn't toggled off, restart it.
      if (active && rec === r) {
        try { r.start(); return; } catch {}
      }
      if (rec === r) {
        active = false;
        if (_dictation.current === ctrl) _dictation.current = null;
        notify();
      }
    };
    r.onerror = (ev) => {
      const code = ev && ev.error;
      // 'no-speech' and 'aborted' are routine — don't surface them.
      if (code && code !== "no-speech" && code !== "aborted") {
        const msg = (code === "not-allowed" || code === "service-not-allowed")
          ? "Microphone permission denied."
          : (code === "audio-capture")
            ? "No microphone detected."
            : `Dictation error: ${code}`;
        try { toast(msg, "error"); } catch {}
      }
    };
    return r;
  }

  const ctrl = {
    isActive: () => active,
    async start() {
      if (active) return;
      const allowed = await ensureMicPermission();
      if (!allowed) return;
      // Stop any other recognizer first — the underlying API only supports
      // one active session per page anyway.
      if (_dictation.current && _dictation.current !== ctrl) {
        try { _dictation.current.stop(); } catch {}
      }
      rec = buildRec();
      try { rec.start(); }
      catch (e) {
        try { toast("Could not start dictation. Allow microphone permission and try again.", "error"); } catch {}
        return;
      }
      active = true;
      _dictation.current = ctrl;
      notify();
    },
    stop() {
      active = false;
      if (rec) { try { rec.stop(); } catch {} }
      if (_dictation.current === ctrl) _dictation.current = null;
      notify();
    },
    toggle() { return active ? ctrl.stop() : ctrl.start(); },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  return ctrl;
}

// Registry: field element → getLang fn. Populated by registerDictationTarget;
// consumed by the single floating mic FAB in initFloatingMic().
const _dictationRegistry = new WeakMap();

function registerDictationTarget(el, getLang) {
  if (dictationSupported()) _dictationRegistry.set(el, getLang);
}

function initFloatingMic() {
  if (!dictationSupported()) return;
  const btn = ce("button", {
    id: "floating-mic",
    class: "floating-mic-btn",
    type: "button",
    title: "Dictate — click to start",
    "aria-label": "Voice input",
    "aria-pressed": "false",
  }, Icon("mic", 22));
  document.body.appendChild(btn);

  let activeCtrl = null;

  function bindTo(el) {
    if (activeCtrl) { try { activeCtrl.stop(); } catch {} activeCtrl = null; }
    const getLang = _dictationRegistry.get(el);
    if (!getLang) return;
    activeCtrl = makeDictation(el, getLang);
    if (!activeCtrl) return;
    let savedInputMode = null;
    let savedInputModeSet = false;
    activeCtrl.onChange((on) => {
      btn.classList.toggle("recording", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.title = on ? "Listening… click to stop." : "Dictate — click to start";
      if (on) {
        savedInputMode = el.getAttribute("inputmode");
        savedInputModeSet = true;
        el.setAttribute("inputmode", "none");
      } else if (savedInputModeSet) {
        if (savedInputMode !== null) el.setAttribute("inputmode", savedInputMode);
        else el.removeAttribute("inputmode");
        savedInputMode = null;
        savedInputModeSet = false;
      }
    });
    // Wire to the vkbd panel's inline mic button.
    if (window.VKbd && window.VKbd.bindMic) window.VKbd.bindMic(activeCtrl);
  }

  // mousedown + preventDefault keeps cursor in the textarea (no focus steal).
  btn.addEventListener("mousedown", (e) => { e.preventDefault(); });
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    if (activeCtrl) activeCtrl.toggle();
  });

  document.addEventListener("focusin", (e) => {
    const el = e.target;
    // Auto-register Bengali fields that weren't explicitly tagged voice:true.
    if (el.dataset && el.dataset.bengali === "on" && !_dictationRegistry.has(el)) {
      _dictationRegistry.set(el, () => (typeof state !== "undefined" ? state.lang : null) || "bn");
    }
    if (!_dictationRegistry.has(el)) return;
    bindTo(el);
    // FAB only shown for non-Bengali fields — Bengali fields get mic in the panel.
    if (!(el.dataset && el.dataset.bengali === "on")) {
      btn.classList.add("visible");
    }
  });

  document.addEventListener("focusout", () => {
    setTimeout(() => {
      const focused = document.activeElement;
      if (focused && _dictationRegistry.has(focused)) return;
      if (activeCtrl && activeCtrl.isActive()) return;
      btn.classList.remove("visible", "recording");
      btn.setAttribute("aria-pressed", "false");
      btn.title = "Dictate — click to start";
      if (activeCtrl) { try { activeCtrl.stop(); } catch {} activeCtrl = null; }
      // Clear panel mic binding when no dictation-enabled field is active.
      if (window.VKbd && window.VKbd.bindMic) window.VKbd.bindMic(null);
    }, 150);
  });
}


const api = async (path, opts = {}) => {
  const o = { headers: { "Content-Type": "application/json" }, ...opts };
  if (o.body && typeof o.body !== "string") o.body = JSON.stringify(o.body);
  const r = await fetch(path, o);
  if (r.status === 401) {
    // Session expired or never authenticated — bounce to login.
    location.href = "/login?next=" + encodeURIComponent(location.pathname);
    throw new Error("unauthenticated");
  }
  if (!r.ok) {
    let msg = `${r.status}`;
    try { msg = (await r.json()).error || msg; } catch {}
    throw new Error(msg);
  }
  const data = await r.json();
  // Mutations on /api/* affect sidebar counts. Refresh in the background
  // so the badges stay accurate. Skip for /api/counts itself (no recursion)
  // and for /api/audit_log/* (logs don't influence the visible counts).
  const method = (opts.method || "GET").toUpperCase();
  if (method !== "GET"
      && path.startsWith("/api/")
      && !path.startsWith("/api/counts")
      && !path.startsWith("/api/audit_log")
      && !path.startsWith("/api/auth")) {
    refreshCounts();    // fire-and-forget; updates state.counts
  }
  return data;
};

const toast = (msg, kind = "") => {
  const t = ce("div", { class: `toast ${kind}` }, msg);
  document.body.appendChild(t);
  setTimeout(() => { t.style.opacity = "0"; t.style.transition = "opacity .2s"; }, 2000);
  setTimeout(() => t.remove(), 2400);
};

const fmtDate = (d) => {
  if (!d) return "";
  const dt = typeof d === "string" ? new Date(d.replace(" ", "T")) : d;
  if (isNaN(dt)) return d;
  return dt.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
};
const todayISO = () => new Date().toISOString().slice(0, 10);

// Parse "12 kg", "12.5kg", "12" → 12
const parseWeightKg = (s) => {
  if (!s) return null;
  const m = String(s).match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : null;
};

// Phone validator: international-friendly. Accepts an optional leading '+',
// digits, spaces, hyphens, and parentheses. Total digit count 7-15 (E.164
// allows up to 15 incl. country code). Empty string is allowed (the field
// is optional). Returns null when valid, an error message otherwise.
function validatePhone(s) {
  if (!s || !String(s).trim()) return null;
  const v = String(s).trim();
  // Reject obviously malformed strings — anything other than the allowed chars
  if (!/^\+?[0-9 ()\-]+$/.test(v)) {
    return "Phone has invalid characters. Use digits, spaces, +, -, () only.";
  }
  const digits = v.replace(/\D/g, "");
  if (digits.length < 7)  return "Phone is too short (need at least 7 digits).";
  if (digits.length > 15) return "Phone is too long (E.164 allows up to 15 digits).";
  return null;
}

// Age validator: accepts plain number or number + unit (yrs/yr/y/mo/m/days/d/weeks/w).
// Empty allowed. Returns null when valid, an error message otherwise.
function validateAge(s) {
  if (!s || !String(s).trim()) return null;
  const v = String(s).trim().toLowerCase();
  // Match "12", "12y", "12 yrs", "5 mo", "20 days", "3w", etc.
  const m = v.match(/^(\d+(?:\.\d+)?)\s*(y|yr|yrs|year|years|mo|m|month|months|d|day|days|w|wk|wks|week|weeks)?$/);
  if (!m) return "Age must be a number, optionally followed by yrs / mo / days / weeks.";
  const n = parseFloat(m[1]);
  if (n <= 0)   return "Age must be greater than 0.";
  if (n > 200)  return "Age looks unrealistic — please re-check.";
  return null;
}

// Parse age display text like "20 mo", "2 yrs", "30 days" → months
const ageMonthsFromDisplay = (s) => {
  if (!s) return null;
  const str = String(s).toLowerCase();
  let total = 0, matched = false;
  // Accept short ("5y 2m"), medium ("5yr 2mo"), and long ("5 years 2 months")
  // tokens. ageDisplay() prints "5y 2m" so this must cover that exact shape.
  for (const m of str.matchAll(/(\d+(?:\.\d+)?)\s*(?:years?|yrs?|y)\b/g)) {
    total += parseFloat(m[1]) * 12; matched = true;
  }
  for (const m of str.matchAll(/(\d+(?:\.\d+)?)\s*(?:months?|mos?|m)\b/g)) {
    total += parseFloat(m[1]); matched = true;
  }
  for (const m of str.matchAll(/(\d+(?:\.\d+)?)\s*(?:days?|d)\b/g)) {
    total += parseFloat(m[1]) / 30; matched = true;
  }
  return matched ? Math.round(total) : null;
};

// File-size humanizer
const fmtBytes = (b) => {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b/1024).toFixed(1)} KB`;
  return `${(b/1024/1024).toFixed(1)} MB`;
};

// Translate calc-result text to Bengali when the prescription is in BN
// mode. Pure pass-through in EN mode. Used by every place that surfaces
// a calculated dose to the user (autocomplete dropdown, per-row calc
// panel, applyTemplate prefill). Keeps medicine names untouched.
function isMac() {
  const p = (navigator.platform || "") + " " + (navigator.userAgent || "");
  return /Mac|iPhone|iPad|iPod/i.test(p);
}

// Returns `mac` string on Mac/iOS, `win` string on everything else.
function shortcut(mac, win) { return isMac() ? mac : win; }

function bnFmtCalc(text) {
  if (!text) return text;
  const lang = (window.state && window.state.lang) || "en";
  if (lang !== "bn" || typeof window.translateDoseBN !== "function") return text;
  return window.translateDoseBN(text);
}

// Local dose calculator (mirrors the Python one) so autocomplete is instant
function calcDose(rule, weightKg, ageMonths) {
  if (!rule) return null;
  const warnings = [];
  if (rule.min_age_months != null && ageMonths != null && ageMonths < rule.min_age_months)
    warnings.push(`Min age ${rule.min_age_months} mo`);
  if (rule.max_age_months != null && ageMonths != null && ageMonths > rule.max_age_months)
    warnings.push(`Max age ${rule.max_age_months} mo`);
  if (rule.min_weight_kg != null && weightKg != null && weightKg < rule.min_weight_kg)
    warnings.push(`Min weight ${rule.min_weight_kg} kg`);

  const round = (v, step) => step > 0 ? Math.round(v / step) * step : v;
  const fmt = (n) => (Math.round(n * 100) / 100).toString();

  if (rule.type === "fixed") {
    return { text: rule.default || "", warnings, computed: true };
  }
  if (rule.type === "age") {
    if (ageMonths == null) return { text: "", warnings: ["Patient age required"], computed: false };
    for (const slot of (rule.age_doses || [])) {
      if (ageMonths <= slot.max_months) {
        return { text: `${slot.dose} ${slot.freq || ""}`.trim(), warnings, computed: true };
      }
    }
    return { text: "", warnings: ["No age slot matches"], computed: false };
  }
  if (rule.type === "weight") {
    if (weightKg == null) return { text: "", warnings: ["Patient weight required"], computed: false };
    let mg = rule.mg_per_kg_per_dose * weightKg;
    if (rule.max_mg_per_dose) mg = Math.min(mg, rule.max_mg_per_dose);
    if (rule.max_mg_per_day && rule.freq_per_day) {
      const daily = mg * rule.freq_per_day;
      if (daily > rule.max_mg_per_day) {
        mg = rule.max_mg_per_day / rule.freq_per_day;
        warnings.push("Capped at daily max");
      }
    }
    const freq = rule.freq_text || "";
    const dur = rule.duration || "";
    if (rule.tab_strength_mg) {
      let tabs = mg / rule.tab_strength_mg;
      tabs = Math.max(rule.round_tab || 0.5, round(tabs, rule.round_tab || 0.5));
      return {
        text: `${fmt(tabs)} Tab ${freq} ${dur}`.replace(/\s+/g, " ").trim(),
        warnings, computed: true,
        detail: `${rule.mg_per_kg_per_dose} mg/kg × ${weightKg} kg ≈ ${fmt(mg)} mg`,
      };
    }
    if (rule.concentration_mg_per_ml) {
      let ml = mg / rule.concentration_mg_per_ml;
      ml = Math.max(rule.round_ml || 0.5, round(ml, rule.round_ml || 0.5));
      return {
        text: `${fmt(ml)} ml ${freq} ${dur}`.replace(/\s+/g, " ").trim(),
        warnings, computed: true,
        detail: `${rule.mg_per_kg_per_dose} mg/kg × ${weightKg} kg ÷ ${rule.concentration_mg_per_ml} mg/ml ≈ ${fmt(ml)} ml`,
      };
    }
    return { text: `${fmt(mg)} mg ${freq} ${dur}`.replace(/\s+/g, " ").trim(), warnings, computed: true };
  }
  return null;
}

// ----------------------------------------------------------------------------
// SVG icon library (refined, stroke-based — no emoji)
// ----------------------------------------------------------------------------
const Icon = (name, size = 16) => {
  const paths = {
    home:    `<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9"/>`,
    plus:    `<path d="M12 5v14M5 12h14"/>`,
    edit:    `<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/>`,
    user:    `<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/>`,
    users:   `<circle cx="9" cy="8" r="4"/><path d="M2 21c0-3.9 3.1-7 7-7s7 3.1 7 7"/><circle cx="17" cy="9" r="3"/><path d="M22 19c0-2.5-2-4.5-4.5-4.5"/>`,
    file:    `<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>`,
    files:   `<path d="M16 4h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-2"/><path d="M14 2H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>`,
    pill:    `<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7"/><path d="m8.5 8.5 7 7"/>`,
    settings:`<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>`,
    print:   `<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/>`,
    save:    `<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>`,
    download:`<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>`,
    rx_paper:`<path d="M6 3h9l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v6h6"/><path d="M9 13h1.5a1.5 1.5 0 1 1 0 3H9v3M9 16l3 3"/>`,
    upload:  `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/>`,
    arrow_l: `<path d="M19 12H5M12 19l-7-7 7-7"/>`,
    bookmark:`<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>`,
    star:    `<path d="m12 2 3 7 7 .5-5.5 4.5L18 21l-6-3.5L6 21l1.5-7L2 9.5 9 9z"/>`,
    search:  `<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>`,
    mic:     `<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M9 21h6"/>`,
  };
  const wrap = ce("span", { class: "icon" });
  wrap.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${paths[name] || ""}</svg>`;
  return wrap;
};

// ----------------------------------------------------------------------------
// Global state
// ----------------------------------------------------------------------------
const state = {
  view: "dashboard",
  clinic: null,
  envInfo: null,            // {env, auth_enabled, user, app_name}
  counts: {},               // { patients, prescriptions, templates, medicines, snippets }
  medCache: [],             // default Rx autocomplete cache (hidden medicines excluded)
  allMedCache: null,        // full library, fetched lazily for template/library surfaces
  showAllMedicines: false,  // Rx autocomplete toggle state
  recentMeds: [],           // doctor's most-used medicines (last 90 days)
  templates: [],
  selectedPatientId: null,
  editingRxId: null,        // when set, NewVisit edits this Rx instead of creating
  repeatFromRxId: null,     // when set, NewVisit pre-fills from this Rx as a NEW visit
  // Bilingual support: 'en' or 'bn'. Persisted in localStorage so the
  // language survives reloads. Auto-flips per-patient when opening a
  // returning Bengali patient (see selectPatientFull).
  lang: (localStorage.getItem("clinic.lang") === "bn") ? "bn" : "en",
};
window.state = state;

// ----------------------------------------------------------------------------
// Display-layer Title Case for ALL-CAPS medicine names.
// ----------------------------------------------------------------------------
// The seed library stores brand names in uppercase ("CANDID MOUTH PAINT" etc.)
// because that's how Indian doctors write them on hand prescriptions. On the
// printed Rx that's the right register, but on the dashboard / quick-glance
// surfaces it reads as shouting. titleCaseMed() converts ALL-CAPS tokens to
// Title Case while preserving medical abbreviations and unit acronyms in their
// canonical uppercase form. Mixed-case input is returned unchanged.
// ----------------------------------------------------------------------------
const _MED_KEEP_UPPER = new Set([
  // Forms
  "SYP","TAB","CAP","DROP","INJ","INH","OINT","CRM","GEL","POW","SACH","SAC",
  "EAR","EYE","NASAL","RESP","NEB","EXPT","LOTION","LOZ","AMP","SUSP",
  // Release-modifier acronyms
  "MR","DT","HFA","XR","SR","LA","CR","XL","CD","CV","XP","OZ","DS","HS",
  // Units
  "MG","ML","MCG","UG","IU","MIU","KG",
  // Frequency / route abbreviations
  "OD","BD","TDS","QDS","QID","TID","BID","SOS","PRN","STAT","IM","IV","SC","PO","PR",
  // Vitamin / formulation indicators
  "B12","D3","K","Z","N",
]);
function titleCaseMed(name) {
  if (!name || typeof name !== "string") return name;
  // Already mixed-case — designer-friendly input — leave alone.
  if (name !== name.toUpperCase()) return name;
  return name.split(/(\s+)/).map(tok => {
    if (/^\s+$/.test(tok)) return tok;
    if (_MED_KEEP_UPPER.has(tok)) return tok;
    if (/^[0-9]/.test(tok)) return tok;       // "250", "10mg" stay as-is
    if (tok.length === 1) return tok;          // single letter — leave
    return tok.charAt(0) + tok.slice(1).toLowerCase();
  }).join("");
}
window.titleCaseMed = titleCaseMed;

async function loadAllMedicines() {
  if (!state.allMedCache) state.allMedCache = await api("/api/medicines?all=1");
  return state.allMedCache;
}

function currentRxMedicineCache() {
  return state.showAllMedicines ? (state.allMedCache || state.medCache) : state.medCache;
}

/** Switch global UI language. Re-renders the active view and replays the
 *  document body class so CSS rules keyed off `lang-bn` activate. */
function setLang(lang) {
  if (lang !== "en" && lang !== "bn") return;
  if (state.lang === lang) return;
  state.lang = lang;
  try { localStorage.setItem("clinic.lang", lang); } catch {}
  document.body.classList.toggle("lang-bn", lang === "bn");
  document.documentElement.setAttribute("lang", lang);
  if (typeof renderApp === "function") renderApp();
}
window.setLang = setLang;

// Sidebar-badge counts. Refreshed automatically after any non-GET API call
// (debounced) so deletes/adds reflect quickly.
let _countsLastFetched = 0;
async function refreshCounts(force = false) {
  if (!force && Date.now() - _countsLastFetched < 400) return;
  try {
    const r = await fetch("/api/counts", { credentials: "include" });
    if (r.ok) state.counts = await r.json();
    _countsLastFetched = Date.now();
  } catch {}
}

// ----------------------------------------------------------------------------
// Bootstrap
// ----------------------------------------------------------------------------
async function boot() {
  // Apply persisted language to <body> as the very first thing — Hind
  // Siliguri then renders everything from the moment the app paints.
  document.body.classList.toggle("lang-bn", state.lang === "bn");
  document.documentElement.setAttribute("lang", state.lang);
  initFloatingMic();

  // ⌘K / Ctrl+K opens the quick switcher from anywhere. Registered once at
  // boot — capture-phase so it wins over any input-level handlers, and we
  // skip when the user is mid-typing in the switcher itself.
  document.addEventListener("keydown", (e) => {
    const k = e.key && e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && k === "k") {
      e.preventDefault();
      if (!document.querySelector(".qsw-backdrop")) openQuickSwitcher();
    }
  });

  // Load env info first (cheap; tells us if auth is enabled, current user)
  state.envInfo = await api("/api/env").catch(() => ({ env: "qa", auth_enabled: false }));
  // Super-admin status — drives the "View as" sidebar control + the
  // impersonation banner. Failure-tolerant; non-admin gets a default.
  state.admin = await api("/api/admin/me")
    .catch(() => ({ super_admin: false, impersonating: false }));
  state.clinic = await api("/api/clinic");
  // The platform-admin tenant has no clinic_settings — they shouldn't
  // be sent through the doctor setup wizard. Skip the wizard for them.
  if (!state.clinic.setup_complete && !(state.admin && state.admin.super_admin)) {
    return renderSetup();
  }

  const [meds, tpls, recents] = await Promise.all([
    api("/api/medicines"),
    api("/api/templates"),
    api("/api/medicines/recent").catch(() => []),
    refreshCounts(true),     // populate sidebar badges
  ]);
  state.medCache = meds;
  state.templates = tpls;
  state.recentMeds = recents;

  // Resolve initial view from URL — real paths (history.pushState) replace
  // the older ?view= / ?edit_rx= query-string scheme. Legacy params still
  // work (deep links from already-printed prescriptions etc.) and rewrite
  // to the canonical path before the first render.
  resolveViewFromLocation();

  renderApp();
}

// ----------------------------------------------------------------------------
// URL routing — vanilla History API, no React. Each top-level view has a real
// path (`/patients`, `/new-visit-2`, …) so deep links, refresh, and the
// browser back button just work. The route table is the single source of
// truth; everything else (sidebar, mobile tabs, command palette) calls
// navigate(view) and never touches `state.view` directly.
// ----------------------------------------------------------------------------
const VIEW_PATHS = {
  dashboard:       "/",
  new_visit:       "/new-visit",
  new_visit_2:     "/new-visit-2",
  patients:        "/patients",
  prescriptions:   "/prescriptions",
  templates:       "/templates",
  medicines:       "/medicines",
  snippets:        "/snippets",
  settings:        "/settings",
  updates:         "/updates",
  admin_feedback:  "/admin/feedback",
};
const PATH_VIEWS = Object.fromEntries(
  Object.entries(VIEW_PATHS).map(([v, p]) => [p, v]));

function pathForView(view, opts = {}) {
  // Special case: editing an Rx is a sub-path of new-visit so deep-link
  // refresh keeps the doctor on the same prescription.
  if (view === "new_visit" && opts.editingRxId) {
    return `/rx/${opts.editingRxId}/edit`;
  }
  return VIEW_PATHS[view] || "/";
}

function resolveViewFromLocation() {
  const path = location.pathname || "/";
  const params = new URLSearchParams(location.search);
  // Legacy ?view= / ?edit_rx= — checked FIRST so a stale link like
  // "/?view=patients" rewrites to "/patients" instead of being absorbed by
  // the "/" → dashboard match below.
  if (params.get("edit_rx")) {
    state.editingRxId = parseInt(params.get("edit_rx"), 10);
    state.view = "new_visit";
    history.replaceState({ view: state.view, editingRxId: state.editingRxId },
      "", pathForView("new_visit", { editingRxId: state.editingRxId }));
    return;
  }
  if (params.get("view")) {
    state.view = params.get("view");
    history.replaceState({ view: state.view }, "", pathForView(state.view));
    return;
  }
  // /rx/<id>/edit — open the Edit Rx flow under New Visit.
  const m = /^\/rx\/(\d+)\/edit\/?$/.exec(path);
  if (m) {
    state.editingRxId = parseInt(m[1], 10);
    state.view = "new_visit";
    return;
  }
  // Path-based routes.
  const view = PATH_VIEWS[path];
  if (view) { state.view = view; return; }
  // Unknown path → land on dashboard. Replace so the bad URL doesn't sit
  // in history.
  state.view = "dashboard";
  history.replaceState({ view: "dashboard" }, "", "/");
}

// Single entry-point for view changes. Pass either a view key or one of the
// shortcut shapes: navigate("patients"), navigate({view: "new_visit",
// editingRxId: 42}), navigate({view: "new_visit", selectedPatientId: 7}).
// Caller does NOT call renderApp() separately — navigate handles it.
function navigate(viewOrOpts) {
  const opts = typeof viewOrOpts === "string" ? { view: viewOrOpts } : (viewOrOpts || {});
  const view = opts.view || state.view || "dashboard";
  // Apply requested state changes BEFORE pushing — popstate handler reads
  // these back when the user navigates with the browser buttons.
  state.view = view;
  if ("editingRxId" in opts) state.editingRxId = opts.editingRxId;
  if ("selectedPatientId" in opts) state.selectedPatientId = opts.selectedPatientId;
  if ("repeatFromRxId" in opts) state.repeatFromRxId = opts.repeatFromRxId;
  const target = pathForView(view, { editingRxId: state.editingRxId });
  if (location.pathname !== target) {
    history.pushState({
      view: state.view,
      editingRxId: state.editingRxId || null,
      selectedPatientId: state.selectedPatientId || null,
      repeatFromRxId: state.repeatFromRxId || null,
    }, "", target);
  }
  renderApp();
}

window.addEventListener("popstate", (e) => {
  // Browser back/forward — restore from the saved history state when we
  // have one; otherwise re-resolve from the new pathname.
  const s = e.state || null;
  if (s && s.view) {
    state.view = s.view;
    state.editingRxId = s.editingRxId || null;
    state.selectedPatientId = s.selectedPatientId || null;
    state.repeatFromRxId = s.repeatFromRxId || null;
  } else {
    resolveViewFromLocation();
  }
  renderApp();
});

// ----------------------------------------------------------------------------
// Setup wizard
// ----------------------------------------------------------------------------
function renderSetup() {
  const root = $("#root");
  root.innerHTML = "";

  const fields = [
    ["doctor_name",     "Doctor's name *",      ""],
    ["qualifications",  "Qualifications",       "MBBS, DCH"],
    ["specialty",       "Specialty",            "Consultant Pediatrician"],
    ["registration_no", "Medical registration", ""],
    ["clinic_name",     "Clinic / hospital name",      ""],
    ["clinic_address",  "Address",              ""],
    ["clinic_phone",    "Phone",                ""],
    ["clinic_email",    "Email",                ""],
    ["consult_timings", "Consultation timings", ""],
    ["footer_note",     "Footer note (optional)", ""],
  ];

  const card = ce("div", { class: "setup-card" });
  card.appendChild(ce("h1", {}, "Set up your clinic"));
  card.appendChild(ce("p", { class: "lead" },
    "These details appear on every prescription you print. " +
    "We've pre-filled what we know — adjust anything, then continue. You can edit again later in Settings."));

  const inputs = {};
  for (const [name, label, ph] of fields) {
    const f = ce("div", { class: "field" });
    f.appendChild(ce("label", {}, label));
    const inp = ce("input", { type: "text", placeholder: ph, value: state.clinic[name] || "" });
    inputs[name] = inp;
    f.appendChild(inp);
    card.appendChild(f);
  }

  const saveBtn = ce("button", {
    class: "btn primary lg",
    style: { width: "100%", justifyContent: "center", marginTop: "8px" },
    onclick: async () => {
      const data = {};
      for (const [k, el] of Object.entries(inputs)) data[k] = el.value.trim();
      if (!data.doctor_name) { toast("Doctor's name is required", "error"); return; }
      saveBtn.disabled = true;
      try {
        state.clinic = await api("/api/clinic", { method: "POST", body: data });
        toast("Setup complete", "success");
        boot();
      } catch (e) { toast(e.message, "error"); saveBtn.disabled = false; }
    },
  }, "Continue");
  card.appendChild(saveBtn);

  // "Skip for now" — accepts whatever defaults exist (incl. just the
  // pre-filled doctor name) so the user can start using the app immediately
  // and fill clinic details later in Settings.
  const skipBtn = ce("button", {
    style: {
      width: "100%", marginTop: "12px", padding: "10px",
      background: "transparent", border: "none",
      color: "var(--ink-3)", fontSize: "13px", cursor: "pointer",
      textAlign: "center",
    },
    onclick: async () => {
      const data = {};
      for (const [k, el] of Object.entries(inputs)) data[k] = el.value.trim();
      if (!data.doctor_name) {
        // Use a generic placeholder so the wizard can be skipped before any name is filled
        data.doctor_name = "Doctor";
      }
      try {
        state.clinic = await api("/api/clinic", { method: "POST", body: data });
        toast("You can update these later in Settings", "success");
        boot();
      } catch (e) { toast(e.message, "error"); }
    },
  }, "Skip for now — fill in Settings later");
  card.appendChild(skipBtn);

  root.appendChild(ce("div", { class: "setup-wrap" }, card));
}

// ----------------------------------------------------------------------------
// Mobile chrome — Naadi mobile layer.
//
// On phones (<= 768px) the desktop sidebar is replaced by:
//   • a top brand bar (clinic name + ⌘K-style search button)
//   • a fixed bottom tab bar (Home / New visit / Patients / Rxs / More)
// The drawer/hamburger pattern is kept hidden in the DOM as a graceful fallback
// for tablet sizes that fall through the media query, but it's never shown on
// phones — mobile.css hides .menu-btn and .sidebar entirely on data-mobile="1".
//
// All DOM nodes are idempotent: ensureMobileChrome() runs on every renderApp
// and only inserts what isn't already there, then refreshes the active tab.
// ----------------------------------------------------------------------------
const MOB_TABS = [
  ["dashboard",     "Home",       "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"],
  ["new_visit",     "New visit",  "M12 5v14M5 12h14"],
  ["patients",      "Patients",   "M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21a8 8 0 0 1 16 0"],
  ["prescriptions", "Rxs",        "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 13h6M9 17h4"],
  ["__more",        "More",       "M4 6h16M4 12h16M4 18h16"],
];

function isMobileViewport() {
  return window.matchMedia && window.matchMedia("(max-width: 768px)").matches;
}

function syncMobileBodyAttrs() {
  document.body.setAttribute("data-mobile", isMobileViewport() ? "1" : "0");
  if (state && state.view) document.body.setAttribute("data-view", state.view);
}

function ensureMobileChrome() {
  // Legacy backdrop (kept so any rogue tablet code that toggles .sidebar-open
  // still has a click target). Hidden on phones via mobile.css.
  if (!document.querySelector(".sidebar-backdrop")) {
    document.body.appendChild(ce("div", {
      class: "sidebar-backdrop",
      onclick: () => document.body.classList.remove("sidebar-open"),
    }));
  }
  // Legacy hamburger — hidden on phones, present for fallback tablet width.
  if (!document.querySelector(".menu-btn")) {
    const btn = ce("button", {
      class: "menu-btn", title: "Menu",
      "aria-label": "Open navigation",
      onclick: () => document.body.classList.toggle("sidebar-open"),
    });
    btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>`;
    document.body.appendChild(btn);
  }

  // Top brand bar (mobile only).
  let brandbar = document.querySelector(".mob-brandbar");
  if (!brandbar) {
    brandbar = ce("div", { class: "mob-brandbar", role: "banner" });
    document.body.appendChild(brandbar);
  }
  brandbar.innerHTML = "";
  const clinicName = (state.clinic && state.clinic.clinic_name) || "Clinic";
  const docName = (state.clinic && state.clinic.doctor_name) || "";
  brandbar.appendChild(ce("div", { class: "mob-brand" },
    clinicName,
    docName ? ce("small", {}, docName) : null,
  ));
  const searchBtn = ce("button", {
    class: "mob-brand-search",
    "aria-label": "Search",
    onclick: () => { try { openQuickSwitcher(); } catch {} },
  });
  searchBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>`;
  brandbar.appendChild(searchBtn);

  // Bottom tab bar (mobile only).
  let tabbar = document.querySelector(".mob-tabbar");
  if (!tabbar) {
    tabbar = ce("div", { class: "mob-tabbar", role: "navigation",
                         "aria-label": "Primary" });
    document.body.appendChild(tabbar);
  }
  tabbar.innerHTML = "";
  const goTab = (key) => {
    if (key === "__more") {
      // "More" opens the legacy drawer so doctors can still reach Templates,
      // Medicines, Snippets, Settings, Updates, etc. from one tap.
      document.body.classList.add("sidebar-open");
      return;
    }
    if (key !== "new_visit") {
      state.editingRxId = null;
      state.repeatFromRxId = null;
      state.selectedPatientId = null;
    }
    closeMobileSidebar();
    navigate(key);
  };
  for (const [key, label, path] of MOB_TABS) {
    const isActive = key === state.view ||
      (key === "__more" && !["dashboard", "new_visit", "patients",
                              "prescriptions"].includes(state.view));
    const isPrimary = key === "new_visit";
    const tab = ce("button", {
      class: "mob-tab" + (isActive ? " active" : "") +
             (isPrimary ? " mob-tab--primary" : ""),
      "aria-label": label,
      onclick: () => goTab(key),
    });
    if (isPrimary) {
      // The doctor's primary daily action gets a raised circular accent —
      // visually unmissable in the tabbar (Twitter-compose / Apple-Health
      // pattern). The label sits below the disc so the IA still reads.
      tab.innerHTML = `<span class="mob-tab-disc"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg></span><span>${label}</span>`;
    } else {
      tab.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg><span>${label}</span>`;
    }
    tabbar.appendChild(tab);
  }

  syncMobileBodyAttrs();
}
function closeMobileSidebar() {
  document.body.classList.remove("sidebar-open");
}

// Keep data-mobile in sync with viewport changes (rotate, resize). Only set
// up once — guarded so re-renders don't stack listeners.
if (!window.__mobBodySync) {
  window.__mobBodySync = true;
  window.addEventListener("resize", () => {
    try { syncMobileBodyAttrs(); } catch {}
  }, { passive: true });
}

// ----------------------------------------------------------------------------
// App shell
// ----------------------------------------------------------------------------
function renderApp() {
  const root = $("#root");
  root.innerHTML = "";
  // Set body[data-env="qa"] etc. so CSS can paint an environment stripe.
  // Stored in state.envName so the sidebar block below can re-use it without
  // re-declaring (which would shadow this).
  state.envName = (state.envInfo && state.envInfo.env) || "qa";
  document.body.setAttribute("data-env", state.envName);

  // Make sure the mobile hamburger + backdrop exist (idempotent).
  ensureMobileChrome();

  // 4th element is the key in state.counts to surface as a badge (or null).
  const NAV = [
    ["dashboard",    "Dashboard",   "home",     null],
    ["new_visit",    "New visit",   "plus",     null],
    ["new_visit_2",  "New visit 2", "rx_paper", null],
    ["patients",     "Patients",    "users",    "patients"],
    ["prescriptions","Prescriptions","files",   "prescriptions"],
    ["templates",    "Templates",   "file",     "templates"],
    ["medicines",    "Medicines",   "pill",     "medicines"],
    ["snippets",     "Snippets",    "bookmark", "snippets"],
    ["settings",     "Settings",    "settings", null],
    // Single "Updates" entry hosts three sub-tabs: What's New, Send Feedback,
    // Developer log. The "updates_unread" count key surfaces a red badge in
    // the sidebar when the doctor has unseen product updates.
    ["updates",      "Updates",     "star",     "updates_unread"],
  ];
  // Super-admin only — triage queue across every tenant. Lives at the
  // bottom of the sidebar so it doesn't crowd the doctor's daily nav.
  if (state.admin && state.admin.super_admin) {
    NAV.push(["admin_feedback", "All feedback", "files", null]);
  }

  const sidebar = ce("div", { class: "sidebar" });
  const brand = ce("div", { class: "brand" });
  brand.appendChild(ce("div", { class: "clinic-name" }, state.clinic.clinic_name || "Clinic"));
  brand.appendChild(ce("div", { class: "doctor-name" }, state.clinic.doctor_name || ""));
  if (state.envName !== "prod") {
    brand.appendChild(ce("div", { class: `env-badge ${state.envName}`,
      style: { marginTop: "8px" } }, state.envName));
  }
  // Super-admin "View as" control — only shown to platform-admin users.
  // When NOT impersonating it's a button that opens a tenant picker.
  // When already impersonating, this slot just shows the current
  // tenant's name (the impersonation banner above main carries the Exit
  // affordance, so the sidebar stays uncluttered).
  if (state.admin && state.admin.super_admin) {
    if (state.admin.impersonating && state.admin.current_tenant) {
      brand.appendChild(ce("div", { class: "impersonate-pill",
        style: { marginTop: "10px" }},
        "Viewing: ", ce("b", {}, state.admin.current_tenant.display_name)));
    } else {
      brand.appendChild(ce("button", { class: "btn ghost view-as-btn",
        style: { marginTop: "10px", width: "100%" },
        onclick: () => openImpersonationPicker() },
        Icon("users", 12), "View as a doctor"));
    }
  }
  sidebar.appendChild(brand);
  for (const [key, label, ic, countKey] of NAV) {
    const count = countKey ? state.counts[countKey] : null;
    // updates_unread is an attention badge: hide entirely when zero, render
    // in red when > 0. Other count badges stay muted as before.
    const isUnreadBadge = countKey === "updates_unread";
    let badge = null;
    if (count != null && Number.isFinite(count)) {
      if (isUnreadBadge) {
        if (count > 0) {
          badge = ce("span", {
            class: "nav-count",
            style: { background: "#dc2626", color: "#fff" },
          }, String(count));
        }
      } else {
        badge = ce("span", { class: "nav-count" }, String(count));
      }
    }
    sidebar.appendChild(ce("div", {
      class: `nav-item ${state.view === key ? "active" : ""}`,
      onclick: () => {
        // Preserve patient context across both new-visit tabs so the doctor
        // can swap layouts mid-flow without losing who they're prescribing for.
        if (key !== "new_visit" && key !== "new_visit_2") {
          state.editingRxId = null;
          state.repeatFromRxId = null;
          state.selectedPatientId = null;
        }
        closeMobileSidebar();         // collapse drawer on mobile after pick
        navigate(key);
      },
    },
      Icon(ic),
      ce("span", { class: "nav-label" }, label),
      badge,
    ));
  }
  // Footer: user + sign out (only when auth is enabled)
  const footer = ce("div", { class: "sidebar-footer" });
  if (state.envInfo && state.envInfo.auth_enabled && state.envInfo.user) {
    footer.appendChild(ce("div", { style: { marginBottom: "6px", color: "var(--ink-3)" }},
      "Signed in as ", ce("b", {}, state.envInfo.user.username)));
    footer.appendChild(ce("a", { href: "/change-password",
      style: { color: "var(--ink-3)", textDecoration: "none", fontSize: "11px",
               display: "inline-block", marginRight: "10px" }},
      "Change password"));
    footer.appendChild(ce("a", { href: "/logout",
      style: { color: "var(--ink-3)", textDecoration: "none", fontSize: "11px" }},
      "Sign out"));
  } else {
    footer.appendChild(ce("span", {}, "Clinic v1.2"));
  }
  sidebar.appendChild(footer);

  const main = ce("div", { class: "main" });
  // Impersonation banner — pinned at the top of `main` whenever a
  // super-admin is viewing another tenant. Red so it's never invisible.
  if (state.admin && state.admin.impersonating && state.admin.current_tenant) {
    main.appendChild(ce("div", { class: "impersonate-banner",
      role: "alert" },
      ce("span", {},
        "Viewing as ",
        ce("b", {}, state.admin.current_tenant.display_name),
        " — every action you take here is being recorded as super-admin activity."),
      ce("button", { class: "btn ghost sm",
        onclick: async () => {
          await api("/api/admin/exit_impersonation", { method: "POST" });
          // Reload to pick up the new tenant context cleanly.
          location.reload();
        }}, "Exit"),
    ));
  }
  root.appendChild(ce("div", { class: "app" }, sidebar, main));

  switch (state.view) {
    case "dashboard":     renderDashboard(main); break;
    case "new_visit":     renderNewVisit(main); break;
    case "new_visit_2":   renderNewVisit2(main); break;
    case "patients":      renderPatients(main); break;
    case "prescriptions": renderPrescriptions(main); break;
    case "templates":     renderTemplates(main); break;
    case "medicines":     renderMedicines(main); break;
    case "snippets":      renderSnippets(main); break;
    case "settings":      renderSettings(main); break;
    case "updates":       renderUpdatesHub(main); break;
    case "admin_feedback": renderAdminFeedback(main); break;
  }
}

// ----------------------------------------------------------------------------
// Dashboard
// ----------------------------------------------------------------------------
async function renderDashboard(main) {
  main.classList.add("dashboard-main");

  // Greeting-first topbar — the doctor's name carries more warmth than
  // the word "Dashboard". The date sits as the subtitle so the page
  // feels grounded in time, not in IA.
  const today = new Date();
  const dayLabel = today.toLocaleDateString(undefined,
    { weekday: "long", month: "long", day: "numeric" });
  const docName = (state.clinic.doctor_name || "")
    .replace(/^Dr\.?\s*/i, "Dr. ").trim();
  topbar(main,
    "Ready for your next patient",
    docName ? `${dayLabel} · ${docName}` : dayLabel, [
    ce("button", { class: "btn primary",
      onclick: () => navigate({ view: "new_visit", selectedPatientId: null, editingRxId: null })},
      Icon("plus"), "New visit"),
  ], { hideLangToggle: true });

  // ----- Backup reminder — soft nudge when the last download is stale.
  // Patient data is irreplaceable; a polite banner is much cheaper than a
  // dead hard drive. Threshold 14 days, dismissible per session via the
  // close button (which only suppresses for the current page load — the
  // banner returns next visit until they actually back up).
  (function backupReminder() {
    let lastAt = 0;
    try { lastAt = parseInt(localStorage.getItem("clinic.lastBackupAt") || "0", 10); } catch {}
    const days = Math.floor((Date.now() - lastAt) / 86400000);
    const stale = !lastAt || days >= 14;
    if (!stale) return;
    if (sessionStorage.getItem("clinic.backupBannerDismissed") === "1") return;
    const msg = !lastAt
      ? "No backup yet. Protect patient data."
      : `Last backup ${days} days ago. Refresh it today.`;
    const banner = ce("div", { class: "backup-reminder" });
    banner.appendChild(ce("span", { class: "br-icon" }, "💾"));
    banner.appendChild(ce("span", { class: "br-msg" }, msg));
    banner.appendChild(ce("button", {
      class: "btn secondary sm",
      onclick: () => navigate("settings")},
      "Backup"));
    banner.appendChild(ce("button", {
      class: "icon-btn br-dismiss",
      title: "Hide for this session",
      onclick: () => {
        try { sessionStorage.setItem("clinic.backupBannerDismissed", "1"); } catch {}
        banner.remove();
      }}, "×"));
    main.appendChild(banner);
  })();

  // ----- Hero search — the gravitational center.
  // Clicking anywhere in the row opens the ⌘K quick switcher, which is
  // the same surface a power-user reaches via keyboard. One affordance,
  // two ways in. -----
  const heroSearch = ce("div", {
    class: "hero-search",
    onclick: () => openQuickSwitcher(),
  },
    ce("span", { class: "search-icon" }, Icon("search", 22)),
    ce("input", {
      readOnly: true,
      placeholder: "Search patient, medicine, template…",
      onfocus: (e) => { e.target.blur(); openQuickSwitcher(); },
    }),
    ce("span", { class: "kbd" }, shortcut("⌘K", "Ctrl+K")),
  );
  main.appendChild(heroSearch);

  // ----- At-a-glance numbers — context, not the headline. Eyebrow label
  // sets a calm tone; the stats themselves are smaller in the UX pass. -----
  main.appendChild(ce("div", { class: "section-eyebrow" },
    ce("span", { class: "title" }, "Today"),
    ce("span", { class: "hint" }, "clinic pulse"),
  ));
  const stats = ce("div", { class: "grid grid-4 mb-6" });
  main.appendChild(stats);

  // Top-Diagnoses + Top-Medicines side by side. Last 7 days. Tells the
  // doctor "what's going around" and "what am I prescribing most".
  const insights = ce("div", { class: "grid grid-2 mb-6" });
  // Card-head pattern: title + caption-muted subtitle stacked on the left,
  // no right-side count (we don't have a "total visits this period" denominator
  // that maps cleanly to the API; "last 7 days" alone reads as the period).
  const dxCard = ce("div", { class: "card" });
  dxCard.appendChild(ce("div", { class: "card-head" },
    ce("div", {},
      ce("h2", {}, "Top diagnoses"),
      ce("div", { class: "caption muted" }, "last 7 days"),
    ),
  ));
  const dxBody = ce("div", { style: { padding: "10px 18px 14px" }});
  dxCard.appendChild(dxBody);

  const medCard = ce("div", { class: "card" });
  medCard.appendChild(ce("div", { class: "card-head" },
    ce("div", {},
      ce("h2", {}, "Top medicines"),
      ce("div", { class: "caption muted" }, "last 7 days"),
    ),
  ));
  const medBody = ce("div", { style: { padding: "10px 18px 14px" }});
  medCard.appendChild(medBody);

  insights.append(dxCard, medCard);
  main.appendChild(insights);

  // Recent prescriptions feed. The "Today · N visits" subtitle lives in the
  // card-head (matches the designer's spec); the "Earlier" eyebrow stays as a
  // section break inside the card body when a previous-day spillover exists.
  const recent = ce("div", { class: "card" });
  const recentHead = ce("div", { class: "card-head" });
  const recentTitle = ce("div", {},
    ce("h2", {}, "Recent prescriptions"),
    ce("div", { class: "caption muted recent-subtitle" }, "—"),
  );
  recentHead.appendChild(recentTitle);
  recent.appendChild(recentHead);
  const recentBody = ce("div");
  recent.appendChild(recentBody);
  main.appendChild(recent);

  try {
    const data = await api("/api/dashboard");

    const tiles = [
      ["Today's visits",    data.today_rx,           "accent"],
      ["This week",         data.week_rx,            ""],
      ["New patients",      data.new_patients,       ""],
      ["Returning",         data.returning_patients, ""],
    ];
    for (const [label, value, cls] of tiles) {
      stats.appendChild(ce("div", { class: `stat ${cls}` },
        ce("div", { class: "label" }, label),
        ce("div", { class: "value" }, String(value)),
      ));
    }

    // -- Top diagnoses --
    if (!data.top_diagnoses?.length) {
      dxBody.appendChild(ce("div", { class: "empty" },
        "No diagnoses recorded this week."));
    } else {
      const max = data.top_diagnoses[0].count || 1;
      for (const item of data.top_diagnoses) {
        const row = ce("div", { class: "rank-row" });
        row.appendChild(ce("div", { class: "rank-label" }, item.label));
        row.appendChild(ce("div", { class: "rank-bar-wrap" },
          ce("div", { class: "rank-bar",
            style: { width: `${Math.max(6, (item.count / max) * 100)}%` } })));
        row.appendChild(ce("div", { class: "rank-count" }, String(item.count)));
        dxBody.appendChild(row);
      }
    }

    // -- Top medicines --
    if (!data.top_medicines?.length) {
      medBody.appendChild(ce("div", { class: "empty" },
        "No medicines prescribed this week."));
    } else {
      const max = data.top_medicines[0].count || 1;
      for (const item of data.top_medicines) {
        const row = ce("div", { class: "rank-row" });
        // Title-case for display so seed brand names like "CANDID MOUTH PAINT"
        // don't shout on the dashboard. The DB record stays as-is — only the
        // display string is softened.
        row.appendChild(ce("div", { class: "rank-label" }, titleCaseMed(item.name)));
        row.appendChild(ce("div", { class: "rank-bar-wrap" },
          ce("div", { class: "rank-bar accent",
            style: { width: `${Math.max(6, (item.count / max) * 100)}%` } })));
        row.appendChild(ce("div", { class: "rank-count" }, String(item.count)));
        medBody.appendChild(row);
      }
    }

    // -- Recent feed --
    // Split into "Today" and "Earlier" groups so the doctor can scan
    // today's queue at a glance — a follow-up is usually needed for
    // someone they just saw, and grouping makes that trivial to spot.
    if (!data.recent.length) {
      recentBody.appendChild(ce("div", { class: "empty" },
        ce("div", { class: "empty-title" }, "No prescriptions yet"),
        "Click 'New visit' to write your first prescription."));
    } else {
      const todayIso = todayISO();
      const todays = data.recent.filter(r => r.visit_date === todayIso);
      const earlier = data.recent.filter(r => r.visit_date !== todayIso);

      const renderRxTable = (rows, includeDate) => {
        const tbl = ce("table", { class: "tbl rx-recent-tbl" });
        tbl.appendChild(ce("thead", {}, ce("tr", {},
          includeDate ? ce("th", {}, "Date") : null,
          ce("th", {}, "Rx no."),
          ce("th", {}, "Patient"), ce("th", {}, "Diagnosis"),
          ce("th", { class: "right" }, ""),
        )));
        const tb = ce("tbody");
        for (const r of rows) {
          // Whole row opens the printable Rx — Mail-app-style. Inner
          // patient link still navigates to the patient detail (with
          // stopPropagation so the row's open doesn't fire over it).
          tb.appendChild(ce("tr", {
              class: "clickable",
              onclick: () => window.open(`/print/${r.id}`, "_blank"),
            },
            includeDate ? ce("td", {}, fmtDate(r.visit_date)) : null,
            ce("td", { class: "muted" }, r.rx_number),
            ce("td", { class: "bold" },
              r.patient_id
                ? ce("a", { href: "javascript:void(0)",
                    class: "patient-link",
                    onclick: (e) => { e.preventDefault(); e.stopPropagation();
                                      openPatientDetail(r.patient_id); }},
                    r.patient_name)
                : r.patient_name),
            ce("td", {}, r.diagnosis || ce("span", { class: "muted" }, "—")),
            ce("td", { class: "right" },
              ce("button", { class: "btn sm secondary",
                onclick: (e) => { e.stopPropagation();
                                  window.open(`/print/${r.id}`, "_blank"); }},
                "Open"))));
        }
        tbl.appendChild(tb);
        return tbl;
      };

      // Card-head subtitle reflects the today-count (matches the designer's
      // spec); the section-eyebrow above the today table — which used to
      // render "Today · N visits" in tracked uppercase with a digit in the
      // middle — is gone.
      const subtitle = recent.querySelector(".recent-subtitle");
      if (subtitle) {
        const total = data.recent.length;
        const todayN = todays.length;
        if (todayN === total) {
          subtitle.textContent = `Today · ${todayN} ${todayN === 1 ? "visit" : "visits"}`;
        } else if (todayN > 0) {
          subtitle.textContent =
            `Today · ${todayN} ${todayN === 1 ? "visit" : "visits"} · `
            + `${total - todayN} earlier`;
        } else {
          subtitle.textContent = `${total} recent ${total === 1 ? "visit" : "visits"}`;
        }
      }

      if (todays.length) {
        recentBody.appendChild(renderRxTable(todays, false));
      }
      if (earlier.length) {
        // "Earlier" stays as an eyebrow section break inside the card body,
        // with a top hairline when the today-table sits above it (matches the
        // designer's "thin separator inside one card" pattern).
        const earlierEyebrow = ce("div", {
          class: "section-eyebrow",
          style: {
            margin: todays.length ? "0" : "0 0 10px",
            padding: todays.length ? "12px 18px 10px" : "0 18px 10px",
            borderTop: todays.length ? "1px solid var(--rule-soft)" : "none",
          },
        }, ce("span", { class: "title" }, "Earlier"));
        recentBody.appendChild(earlierEyebrow);
        recentBody.appendChild(renderRxTable(earlier, true));
      }
    }
  } catch (e) { toast(e.message, "error"); }
}

function greetSlot() {
  const h = new Date().getHours();
  if (h < 12) return "morning";
  if (h < 17) return "afternoon";
  return "evening";
}

// ----------------------------------------------------------------------------
// Patients
// ----------------------------------------------------------------------------
async function renderPatients(main) {
  topbar(main, "Patients", "Search and manage patient records", [
    ce("button", { class: "btn primary", onclick: () => openPatientForm() }, Icon("plus"), "Add patient"),
  ], { hideLangToggle: true });

  const searchBox = ce("div", { class: "search mb-4" },
    ce("input", { placeholder: "Search by name or phone…", id: "patientSearch" }));
  main.appendChild(searchBox);

  const listWrap = ce("div");
  main.appendChild(listWrap);

  const refresh = async (q = "") => {
    listWrap.innerHTML = "";
    const patients = await api("/api/patients" + (q ? `?q=${encodeURIComponent(q)}` : ""));
    if (!patients.length) {
      listWrap.appendChild(ce("div", { class: "empty card" },
        ce("div", { class: "empty-title" }, "No patients found"),
        "Try a different search, or add a new patient."));
      return;
    }
    const tbl = ce("table", { class: "tbl" });
    tbl.appendChild(ce("thead", {}, ce("tr", {},
      ce("th", {}, "Name"), ce("th", {}, "Sex"), ce("th", {}, "Age"),
      ce("th", {}, "Phone"), ce("th", {}, "Last visit"),
      ce("th", { class: "right" }, "Quick Actions"),
    )));
    const tb = ce("tbody");
    for (const p of patients) {
      tb.appendChild(ce("tr", { class: "clickable",
        onclick: (e) => { if (!e.target.closest("button")) openPatientDetail(p.id); }},
        ce("td", { class: "bold" }, p.name),
        ce("td", {}, p.sex || "—"),
        ce("td", {}, p.age_display || "—"),
        ce("td", {}, p.phone || "—"),
        ce("td", { class: "muted" }, fmtDate(p.updated_at)),
        ce("td", { class: "right" }, ce("span", { class: "actions" },
          ce("button", { class: "btn sm primary",
            onclick: () => navigate({ view: "new_visit", selectedPatientId: p.id, editingRxId: null })},
            "New Rx"),
          ce("button", { class: "btn sm secondary",
            onclick: () => openPatientDetail(p.id) }, "View History"),
          ce("button", { class: "btn sm secondary", onclick: () => openPatientForm(p) }, "Edit"),
        )),
      ));
    }
    tbl.appendChild(tb);
    listWrap.appendChild(tbl);
  };

  let timer;
  $("#patientSearch", searchBox).oninput = (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => refresh(e.target.value.trim()), 200);
  };
  refresh();
}

function openPatientForm(patient = null, onCreated = null) {
  const isEdit = !!patient && patient.id;
  // Defaults — applied when the field is missing in `patient`. This handles
  // BOTH `null` (called with no args) and `{}` (called from New Visit).
  const defaults = {
    name: "", sex: "Male", dob: "", age_text: "",
    phone: "", address: "", allergies: "", notes: "",
  };
  const data = { ...defaults, ...(patient || {}) };
  // Make sure dropdown defaults are non-empty (avoid undefined → "")
  if (!data.sex) data.sex = "Male";

  // Language for this modal. Defaults to the patient's preferred_lang if
  // known, else the global toggle. The Patients tab hides the topbar
  // toggle, so this modal carries its own EN | বাং chip in the header so
  // dad can flip languages without leaving the form. Phone, email, and
  // DOB stay numeric / Latin in both modes.
  const patLang = (patient && patient.preferred_lang) || state.lang || "en";
  const isBn = patLang === "bn";

  // ---- Modal-local language toggle ----
  // Re-renders the modal (preserving typed data) so labels and Sex
  // options swap to the chosen language. Also sets the global lang so
  // the next form opens consistently.
  const langPill = ce("div", { class: "modal-lang-toggle",
    style: { display: "flex", justifyContent: "flex-end",
             marginBottom: "10px" } });
  const mkLangBtn = (val, label) => ce("button", {
    type: "button",
    class: "lang-btn" + (patLang === val ? " active" : ""),
    onclick: () => {
      if (val === patLang) return;
      // Persist & re-render with the typed-so-far data preserved.
      state.lang = val;
      try { localStorage.setItem("clinic.lang", val); } catch {}
      document.body.classList.toggle("lang-bn", val === "bn");
      // Close current modal and reopen with the in-progress data.
      document.querySelectorAll(".modal-backdrop").forEach(b => b.remove());
      // Pass the working data as the patient arg so the rebuild keeps
      // every typed value. preferred_lang nudges the new modal to the
      // chosen language without losing the row's id (for edit mode).
      const carry = { ...data, preferred_lang: val };
      if (isEdit && patient && patient.id) carry.id = patient.id;
      openPatientForm(carry, onCreated);
    },
  }, label);
  const langWrap = ce("div", { class: "lang-toggle" },
    mkLangBtn("en", "EN"), mkLangBtn("bn", "বাংলা"));
  langPill.appendChild(langWrap);

  const body = ce("div");
  body.appendChild(langPill);
  const make = (label, key, opts = {}) => {
    const f = ce("div", { class: "field" });
    let inp;
    if (opts.type === "select") {
      inp = ce("select");
      for (const o of opts.options) inp.appendChild(ce("option", { value: o.value || o },
        o.label || o));
      const initial = data[key] || (opts.options[0].value || opts.options[0]);
      inp.value = initial;
      data[key] = initial;
    } else if (opts.type === "textarea") {
      inp = bnInput("textarea", { value: data[key] || "" },
        { lang: opts.skipBn ? "en" : patLang, skipBengali: opts.skipBn });
    } else {
      inp = bnInput("input", { type: opts.type || "text",
        value: data[key] || "" },
        { lang: opts.skipBn ? "en" : patLang, skipBengali: opts.skipBn });
    }
    inp.oninput = (e) => data[key] = e.target.value;
    inp.onchange = (e) => data[key] = e.target.value;
    if (opts.voice) registerDictationTarget(inp, () => patLang);
    f.appendChild(ce("label", {}, label));
    f.appendChild(inp);
    if (opts.hint) f.appendChild(ce("div", { class: "hint" }, opts.hint));
    return f;
  };

  // Field labels — swap to Bengali when the modal language is BN.
  // (Stored DB values stay in English regardless — Sex value remains
  // "Male" / "Female" / "Other" for downstream code, only the label
  // text in the dropdown gets translated.)
  // Pediatric clinic — "ছেলে / মেয়ে" reads more natural than the formal
  // "পুরুষ / মহিলা" for child patients (DB value still stored as English
  // "Male" / "Female" for downstream compatibility).
  const L = isBn
    ? { name: "নাম *", sex: "লিঙ্গ",
        male: "ছেলে", female: "মেয়ে", other: "অন্যান্য",
        dob: "জন্ম তারিখ",
        dob_hint: "DOB দিলে বয়স নিজে থেকেই বের হবে",
        age: "বয়স (লিখুন)",
        age_hint: "যেমন 2y 5mo (DOB জানা না থাকলে)",
        phone: "ফোন", address: "ঠিকানা",
        allergies: "এলার্জি (যদি থাকে)",
        allergies_hint: "প্রেসক্রিপশনে সতর্কতা হিসেবে দেখানো হবে।",
        notes: "নোট" }
    : { name: "Name *", sex: "Sex", male: "Male", female: "Female", other: "Other",
        dob: "Date of birth", dob_hint: "Used to compute age automatically",
        age: "Age (free text)", age_hint: "e.g. 2y 5mo (use if DOB is unknown)",
        phone: "Phone", address: "Address",
        allergies: "Known allergies",
        allergies_hint: "Will appear with a warning on prescriptions.",
        notes: "Notes" };

  body.append(
    ce("div", { class: "form-row cols-2" },
      make(L.name, "name"),
      make(L.sex, "sex", { type: "select",
        options: [
          { value: "Male",   label: L.male   },
          { value: "Female", label: L.female },
          { value: "Other",  label: L.other  },
        ], skipBn: true })),
    ce("div", { class: "form-row cols-2" },
      make(L.dob, "dob", { type: "date", skipBn: true, hint: L.dob_hint }),
      make(L.age, "age_text", { skipBn: true, hint: L.age_hint })),
    ce("div", { class: "form-row cols-2" },
      make(L.phone, "phone", { skipBn: true }),
      make(L.address, "address")),
    ce("div", { class: "form-row" },
      make(L.allergies, "allergies", { type: "textarea", hint: L.allergies_hint })),
    ce("div", { class: "form-row" }, make(L.notes, "notes", { type: "textarea", voice: true })),
  );

  // Plain everyday Bengali — "রোগীর তথ্য পরিবর্তন" reads more
  // natural than the heavy-formal "সম্পাদনা". "সেভ করুন" is what doctors
  // actually say; "সংরক্ষণ" is a textbook word.
  const modalTitle = isBn
    ? (isEdit ? "রোগীর তথ্য পরিবর্তন" : "নতুন রোগী যোগ করুন")
    : (isEdit ? "Edit patient" : "Add new patient");
  const primaryLabel = isBn
    ? (isEdit ? "সেভ করুন" : "রোগী যোগ করুন")
    : (isEdit ? "Save changes" : "Add patient");

  openModal({
    title: modalTitle,
    body,
    primary: { label: primaryLabel, onclick: async (close) => {
      if (!data.name.trim()) { toast("Name is required", "error"); return; }
      const phoneErr = validatePhone(data.phone);
      if (phoneErr) { toast(phoneErr, "error"); return; }
      const ageErr = validateAge(data.age_text);
      if (ageErr) { toast(ageErr, "error"); return; }
      try {
        const saved = isEdit
          ? await api(`/api/patients/${patient.id}`, { method: "PUT", body: data })
          : await api("/api/patients", { method: "POST", body: data });
        toast("Saved", "success");
        close();
        if (onCreated) onCreated(saved);
        else renderApp();
      } catch (e) { toast(e.message, "error"); }
    }},
    secondary: isEdit ? { label: isBn ? "মুছে ফেলুন" : "Delete", danger: true, onclick: async (close) => {
      if (!(await confirmDialog({
        title: "Delete patient?",
        message: `This permanently removes ${patient.name || "this patient"} and all their prescriptions. This cannot be undone.`,
        confirmLabel: "Delete patient",
        danger: true,
      }))) return;
      await api(`/api/patients/${patient.id}`, { method: "DELETE" });
      toast("Deleted", "success");
      close(); renderApp();
    }} : null,
  });
}

// ----------------------------------------------------------------------------
// Visit-history list — a reusable expandable accordion.
//
//   visits  : array from /api/patients/<id>.visits  (newest first)
//   patient : the parent patient (used for state when the user "Repeats" a row)
//   options.onRepeat(rxId)   : if provided, called instead of the default
//                              renderApp jump (useful when the New Visit page
//                              wants to confirm before overwriting).
//   options.startExpandedId  : id of a single row to start expanded
//
// Returns a DOM element to be appended where the list should appear.
// ----------------------------------------------------------------------------
function renderVisitHistory(visits, patient, options = {}) {
  const wrap = ce("div", { class: "visit-history" });

  if (!visits || !visits.length) {
    wrap.appendChild(ce("div", { class: "empty" }, "No visits yet."));
    return wrap;
  }

  const expanded = new Set(
    options.startExpandedId ? [options.startExpandedId] : []);

  function paint() {
    wrap.innerHTML = "";
    visits.forEach((v) => {
      const isOpen = expanded.has(v.id);
      const row = ce("div", {
        class: "vh-row" + (isOpen ? " open" : ""),
      });

      // ---- Summary line (always visible) ----
      const summary = ce("div", { class: "vh-summary" });
      summary.appendChild(ce("div", { class: "vh-date" }, fmtDate(v.visit_date)));
      summary.appendChild(ce("div", { class: "vh-rxno" }, v.rx_number));
      summary.appendChild(ce("div", { class: "vh-dx" },
        v.diagnosis || ce("span", { class: "muted" }, "no diagnosis")));
      const medSummary = (v.items || []).slice(0, 3).map(i => i.medicine).join(", ")
        + (v.items && v.items.length > 3 ? ", …" : "");
      summary.appendChild(ce("div", { class: "vh-meds muted" }, medSummary || "—"));

      // Right-side actions: Open + Repeat + Expand toggle
      const acts = ce("div", { class: "vh-actions" });
      acts.appendChild(ce("button", { class: "btn ghost sm",
        onclick: (e) => { e.stopPropagation();
          window.open(`/print/${v.id}`, "_blank"); }},
        "Open"));
      acts.appendChild(ce("button", { class: "btn primary sm",
        title: "Start a new visit pre-filled with this prescription's medicines & notes",
        onclick: (e) => {
          e.stopPropagation();
          if (options.onRepeat) {
            options.onRepeat(v.id);
            return;
          }
          // Default behaviour — used from the Patient Detail modal
          document.querySelector(".modal-backdrop")?.remove();
          navigate({ view: "new_visit", selectedPatientId: patient.id,
            editingRxId: null, repeatFromRxId: v.id });
        }},
        Icon("plus", 12), "Repeat"));
      acts.appendChild(ce("button", {
        class: "vh-toggle",
        title: isOpen ? "Collapse" : "Expand",
        onclick: (e) => {
          e.stopPropagation();
          if (isOpen) expanded.delete(v.id); else expanded.add(v.id);
          paint();
        },
      }, isOpen ? "▴" : "▾"));
      summary.appendChild(acts);

      // The whole summary row toggles too (except buttons)
      summary.addEventListener("click", () => {
        if (isOpen) expanded.delete(v.id); else expanded.add(v.id);
        paint();
      });
      row.appendChild(summary);

      // ---- Expanded body ----
      if (isOpen) {
        const body = ce("div", { class: "vh-body" });

        // Vitals strip
        const vitals = [];
        if (v.weight)      vitals.push(["Wt",   v.weight]);
        if (v.height)      vitals.push(["Ht",   v.height]);
        if (v.temperature) vitals.push(["Temp", v.temperature]);
        if (v.bp)          vitals.push(["BP",   v.bp]);
        if (v.pulse)       vitals.push(["Pulse", v.pulse]);
        if (v.spo2)        vitals.push(["SpO₂", v.spo2]);
        if (vitals.length) {
          const vRow = ce("div", { class: "vh-vitals" });
          for (const [k, val] of vitals) {
            vRow.appendChild(ce("span", {},
              ce("b", {}, k + ":"), " ", val));
          }
          body.appendChild(vRow);
        }

        // Clinical-note sections — show only fields with content
        const sect = (label, txt) => {
          if (!txt) return null;
          return ce("div", { class: "vh-sect" },
            ce("div", { class: "vh-sect-label" }, label),
            ce("div", { class: "vh-sect-body" }, txt),
          );
        };
        const grid = ce("div", { class: "vh-grid" });
        [
          ["Chief complaints", v.chief_complaints],
          ["History",          v.history],
          ["Examination",      v.examination],
          ["Diagnosis",         v.diagnosis],
          ["Investigations",   v.investigations],
        ].forEach(([l, t]) => { const el = sect(l, t); if (el) grid.appendChild(el); });
        if (grid.children.length) body.appendChild(grid);

        // Medicines table
        if (v.items && v.items.length) {
          const tbl = ce("table", { class: "vh-meds-table" });
          tbl.appendChild(ce("thead", {}, ce("tr", {},
            ce("th", {}, "#"), ce("th", {}, "Medicine"),
            ce("th", {}, "Dose / Duration"))));
          const tb = ce("tbody");
          v.items.forEach((it, i) => {
            const medCell = ce("td", { class: "bold" }, it.medicine || "");
            if (it.strength) {
              medCell.appendChild(ce("span", { class: "muted text-sm" },
                ` · ${it.strength}`));
            }
            tb.appendChild(ce("tr", {},
              ce("td", { class: "muted" }, String(i + 1)),
              medCell,
              ce("td", {}, it.dose || "—")));
          });
          tbl.appendChild(tb);
          body.appendChild(tbl);
        }

        // Advice + follow-up at the bottom
        if (v.advice) {
          body.appendChild(ce("div", { class: "vh-sect" },
            ce("div", { class: "vh-sect-label" }, "Advice"),
            ce("div", { class: "vh-sect-body" }, v.advice)));
        }
        if (v.follow_up) {
          body.appendChild(ce("div", { class: "vh-followup" },
            ce("b", {}, "Follow-up: "), v.follow_up));
        }

        row.appendChild(body);
      }

      wrap.appendChild(row);
    });
  }

  paint();
  return wrap;
}


async function openPatientDetail(pid) {
  const p = await api(`/api/patients/${pid}`);
  const body = ce("div");
  const item = (l, v) => ce("div", {},
    ce("div", { class: "muted text-sm" }, l), ce("div", { class: "bold" }, v || "—"));
  body.appendChild(ce("div", { class: "form-row cols-4" },
    item("Name", p.name), item("Sex", p.sex), item("Age", p.age_display), item("Phone", p.phone)));
  if (p.address) body.appendChild(ce("div", { class: "mb-3" }, ce("b", {}, "Address: "), p.address));
  const _allergyNullSentinels = ['n/a','none','nil','no','na','-','—'];
  const _allergyTrimmed = (p.allergies || "").trim();
  if (_allergyTrimmed && !_allergyNullSentinels.includes(_allergyTrimmed.toLowerCase())) {
    body.appendChild(ce("div", {
      class: "card mb-3",
      style: { background: "var(--red-soft)", borderColor: "rgba(255,59,48,0.25)", padding: "12px 16px" } },
      ce("b", { style: { color: "var(--red)" } }, "Allergy: "), _allergyTrimmed));
  }
  if (p.notes) body.appendChild(ce("div", { class: "muted mb-3" }, p.notes));

  // ── Recent Visits quick-summary panel ─────────────────────────────────────
  // Shows the last 3 visits as a compact table (date · complaint · medicines)
  // above the full visit history. Skipped when the patient has 3 or fewer
  // visits total — the Visit history list right below shows the same data,
  // and the doctor doesn't need to read it twice.
  const recentVisits = (p.visits || []).slice(0, 3);
  if ((p.visits || []).length > 3) {
    let panelOpen = true;
    const panelBody = ce("div", { class: "rv-panel-body" });
    recentVisits.forEach((v) => {
      const meds = (v.items || [])
        .map(it => it.medicine).filter(Boolean).slice(0, 3).join(", ") || "—";
      const complaint = (v.chief_complaints || "").split("\n")[0].trim() || "—";
      panelBody.appendChild(ce("div", { class: "rv-row" },
        ce("span", { class: "rv-date" }, v.visit_date || ""),
        ce("span", { class: "rv-complaint" }, complaint),
        ce("span", { class: "rv-meds" }, meds),
      ));
    });

    const toggleBtn = ce("button", { class: "rv-toggle",
      onclick: () => {
        panelOpen = !panelOpen;
        panelBody.style.display = panelOpen ? "" : "none";
        toggleBtn.textContent = panelOpen ? "▾ Recent Visits" : "▸ Recent Visits";
      },
    }, "▾ Recent Visits");

    const panel = ce("div", { class: "rv-panel mb-3" }, toggleBtn, panelBody);
    body.appendChild(panel);
  }
  // ── End Recent Visits panel ────────────────────────────────────────────────

  body.appendChild(ce("h3", { style: { marginTop: "20px", marginBottom: "12px" } },
    `Visit history (${p.visits.length})`));

  // Reusable expandable visit list — click any row to expand the full
  // prescription detail inline; "Open" prints, "Repeat" starts a new visit
  // pre-filled. All rows start collapsed so the doctor sees a clean
  // chronological summary, and expands only the visits they care about.
  body.appendChild(renderVisitHistory(p.visits, p, {}));

  openModal({
    title: p.name, body, large: true,
    primary: { label: "+ New prescription", onclick: (close) => {
      close();
      navigate({ view: "new_visit", selectedPatientId: p.id, editingRxId: null });
    }},
    secondary: { label: "Edit patient", onclick: (close) => { close(); openPatientForm(p); } },
  });
}

// ----------------------------------------------------------------------------
// New Visit / Prescription Builder (with edit mode + snippets)
// ----------------------------------------------------------------------------
async function renderNewVisit(main) {
  const isEdit = !!state.editingRxId;
  const isRepeat = !isEdit && !!state.repeatFromRxId;
  let preset = null;
  if (isEdit) {
    preset = await api(`/api/prescriptions/${state.editingRxId}`);
    state.selectedPatientId = preset.patient_id;
  } else if (isRepeat) {
    // Pre-fill from a prior visit but write as a NEW prescription.
    preset = await api(`/api/prescriptions/${state.repeatFromRxId}`);
    state.selectedPatientId = preset.patient_id;
  }

  // patientCtx.weightKg / ageMonths drive the dose calculator everywhere.
  // Updated whenever vitals or selected patient changes.
  const patientCtx = { weightKg: null, ageMonths: null };

  // Set of medicine names this patient has been prescribed before, lower-
  // cased for case-insensitive lookup. Lets the rx-row autocomplete flag
  // continuity-of-care matches with a "for this patient" badge.
  const patientPrescribedMeds = new Set();
  function rebuildPatientMeds(p) {
    patientPrescribedMeds.clear();
    if (!p || !Array.isArray(p.visits)) return;
    for (const v of p.visits) {
      for (const it of (v.items || [])) {
        const n = (it.medicine || "").trim().toLowerCase();
        if (n) patientPrescribedMeds.add(n);
      }
    }
  }

  // Allergy keywords parsed from the patient's `allergies` free-text. Used
  // by every rx-row to flash a safety warning when a typed medicine name
  // contains any of these keywords. Free-form allergies are split on
  // common separators (commas, slashes, semicolons, ampersands) and
  // de-noised — short tokens (< 3 chars) are dropped to avoid noise like
  // "no" or "or". This is a SAFETY surface so we err on the side of
  // surfacing a warning; the doctor can always click through.
  const patientAllergyKeywords = [];
  function rebuildAllergyKeywords(p) {
    patientAllergyKeywords.length = 0;
    const raw = (p && p.allergies || "").trim();
    if (!raw) return;
    const tokens = raw.split(/[,;/&]+|\band\b|\bor\b/i)
      .map(s => s.trim().toLowerCase())
      .filter(s => s.length >= 3);
    for (const t of tokens) patientAllergyKeywords.push(t);
  }
  function findAllergyMatch(medName) {
    if (!medName) return null;
    const n = medName.toLowerCase();
    for (const kw of patientAllergyKeywords) {
      if (n.includes(kw)) return kw;
    }
    return null;
  }

  // Visit-date input lives in the topbar (top-right) so it's out of the way.
  const visitDateInTopbar = ce("input", { type: "date", class: "input",
    style: { padding: "7px 10px", height: "34px" } });

  // Reset-draft button — only meaningful when we're authoring a brand-
  // new prescription (Edit/Repeat already loads from the saved Rx and
  // doesn't touch the draft cache). Clears localStorage + resets state
  // + re-renders, so dad gets a clean slate without a page reload.
  const resetDraftBtn = (!isEdit && !isRepeat)
    ? ce("button", {
        class: "btn ghost nv-reset-draft",
        title: "Clear all the fields and start over",
        onclick: async () => {
          if (!(await confirmDialog({
            title: "Reset this draft?",
            message: "This clears every field on the New Visit page, including any patient you've selected. It does NOT delete saved prescriptions.",
            confirmLabel: "Reset",
            danger: true,
          }))) return;
          clearNewVisitDraft();
          state.selectedPatientId = null;
          state.editingRxId = null;
          state.repeatFromRxId = null;
          renderApp();
        },
      }, Icon("edit", 12), "Reset draft")
    : null;

  topbar(main,
    isEdit ? "Edit prescription" : "New visit",
    isEdit ? `Editing ${preset.rx_number}`
      : (isRepeat ? `Repeating from ${preset.rx_number} — will create a NEW prescription`
                  : null),
    [
      ce("div", { class: "row", style: { gap: "8px", alignItems: "center" } },
        ce("span", { class: "muted text-sm" }, "Date"),
        visitDateInTopbar,
      ),
      resetDraftBtn,
      (isEdit || isRepeat)
        ? ce("button", { class: "btn ghost",
            onclick: () => navigate({ view: isEdit ? "prescriptions" : "patients",
              editingRxId: null, repeatFromRxId: null })},
            Icon("arrow_l"), "Back")
        : null,
    ].filter(Boolean));

  const data = preset ? {
    patient_id: preset.patient_id,
    // Repeat = today's visit; Edit = preserve original date
    visit_date: isRepeat ? todayISO() : preset.visit_date,
    weight: preset.weight || "", height: preset.height || "",
    temperature: preset.temperature || "", bp: preset.bp || "",
    pulse: preset.pulse || "", spo2: preset.spo2 || "",
    chief_complaints: preset.chief_complaints || "", history: preset.history || "",
    examination: preset.examination || "", diagnosis: preset.diagnosis || "",
    investigations: preset.investigations || "", advice: preset.advice || "",
    follow_up: preset.follow_up || "",
    items: preset.items.map(i => ({ ...i })),
    // Edit mode: keep the prescription's original lang. Repeat = new
    // prescription, so default to whatever the global toggle is set to.
    lang: isEdit ? (preset.lang || "en") : (state.lang || "en"),
  } : {
    patient_id: state.selectedPatientId || null, visit_date: todayISO(),
    weight: "", height: "", temperature: "", bp: "", pulse: "", spo2: "",
    chief_complaints: "", history: "", examination: "", diagnosis: "",
    investigations: "", advice: "", follow_up: "",
    items: [],
    lang: state.lang || "en",
  };

  // ----- Draft restore (brand-new prescription only) ---------------------
  // Pulls the last in-progress draft from localStorage and overlays it
  // onto `data` so every typed value re-appears across tab switches and
  // page reloads. Skipped in edit / repeat mode (those load from a saved
  // prescription).
  let draftRestored = false;
  if (!isEdit && !isRepeat) {
    const draft = loadNewVisitDraft();
    if (draft && draftHasContent(draft)) {
      // Don't overwrite visit_date with a stale one — always default to today
      // for a fresh visit unless the draft explicitly preserved today's date.
      const todaysDate = todayISO();
      Object.assign(data, draft);
      // If the saved draft predates today, bump visit_date forward.
      if (draft.visit_date && draft.visit_date !== todaysDate) {
        data.visit_date = todaysDate;
      }
      // Reflect the draft's patient onto state so the picker loads it.
      if (draft.patient_id) state.selectedPatientId = draft.patient_id;
      draftRestored = true;
    }
  }

  // Wire the topbar date input to data
  visitDateInTopbar.value = data.visit_date;
  visitDateInTopbar.oninput = (e) => data.visit_date = e.target.value;

  // ----- Auto-save the in-progress draft ---------------------------------
  // Runs on a single global interval. Each renderNewVisit clears the
  // previous interval first so we never stack timers across renders.
  // Track most-recent draft save so the save bar can render a soft
  // "saved Ns ago" reassurance. Updated whenever saveNewVisitDraft runs
  // and a separate ticker repaints the timestamp every 5 seconds so
  // "5s ago" doesn't go stale silently.
  let lastDraftSavedAt = 0;
  if (window.__draftAutoSaveTimer) clearInterval(window.__draftAutoSaveTimer);
  if (window.__draftSavedTicker) clearInterval(window.__draftSavedTicker);
  if (!isEdit && !isRepeat) {
    window.__draftAutoSaveTimer = setInterval(() => {
      // Bail if the user navigated away — they'll come back via a fresh
      // renderNewVisit which sets up its own timer with its own `data`.
      if (state.view !== "new_visit") return;
      // Only stamp when there's actually something to save, so a blank
      // form doesn't show "saved just now" misleadingly.
      if (draftHasContent(data)) {
        saveNewVisitDraft(data);
        lastDraftSavedAt = Date.now();
        try { refreshSaveStatus(); } catch {}
      }
    }, 1500);
    // Repaint the "Ns ago" label every 5s so the timestamp stays honest.
    window.__draftSavedTicker = setInterval(() => {
      if (state.view !== "new_visit") return;
      try { refreshSaveStatus(); } catch {}
    }, 5000);
    // Save on tab close / refresh too, so nothing is lost mid-edit.
    if (window.__draftBeforeUnload) {
      window.removeEventListener("beforeunload", window.__draftBeforeUnload);
    }
    window.__draftBeforeUnload = () => saveNewVisitDraft(data);
    window.addEventListener("beforeunload", window.__draftBeforeUnload);
  }

  // Two-column layout: nv-main (left) + nv-sidebar (right, templates)
  const nvLayout = ce("div", { class: "nv-layout" });
  const nvMain = ce("div", { class: "nv-main" });

  // ---------------- Draft-restored banner ----
  // Shows once at the top when we picked up an in-progress draft from
  // localStorage. Subtle, dismissable via the topbar Reset button.
  if (draftRestored) {
    nvMain.appendChild(ce("div", {
      class: "draft-banner",
      style: {
        display: "flex", alignItems: "center", gap: "10px",
        padding: "10px 14px", marginBottom: "12px",
        borderRadius: "var(--r)",
        background: "var(--accent-soft)",
        color: "var(--accent-ink)",
        border: "1px solid rgba(0, 113, 227, 0.18)",
        fontSize: "13px",
      },
    },
      ce("span", { style: { fontSize: "15px" } }, "↻"),
      ce("span", {},
        ce("b", {}, "Draft restored. "),
        "Carrying over what you typed earlier. Hit ",
        ce("b", {}, "Reset draft"),
        " in the top bar to start over."),
    ));
  }

  // ---------------- Sticky context bar — pinned summary ----
  // Compact strip that follows the doctor as they scroll: "{name} · 18mo
  // · 11 kg · ⚠ Penicillin". The dose calculator runs on weight, and a
  // doctor 7 medicines deep loses sight of the input — this strip means
  // they never have to scroll back up to verify.
  const contextBar = ce("div", { class: "rx-context-bar",
    style: { display: "none" }});
  nvMain.appendChild(contextBar);
  function refreshContextBar() {
    const pid = data.patient_id;
    if (!pid) { contextBar.style.display = "none"; contextBar.innerHTML = ""; return; }
    contextBar.innerHTML = "";
    // Name pulled from the rendered patient pill (avoids storing a
    // duplicate copy of the patient record). Falls back to "Patient" if
    // the pill hasn't drawn yet.
    const pillName = patientSlot.querySelector(".bold");
    const name = pillName ? pillName.textContent : "Patient";
    contextBar.appendChild(ce("span", { class: "rcb-name" }, name));
    const weightTxt = (data.weight || "").trim();
    if (weightTxt) {
      contextBar.appendChild(ce("span", { class: "rcb-sep" }, "·"));
      contextBar.appendChild(ce("span", { class: "rcb-vital" }, weightTxt));
    }
    if (patientCtx.ageMonths != null) {
      const m = patientCtx.ageMonths;
      const ageStr = m < 24 ? `${m} mo` : `${Math.floor(m / 12)} y`;
      contextBar.appendChild(ce("span", { class: "rcb-sep" }, "·"));
      contextBar.appendChild(ce("span", { class: "rcb-vital" }, ageStr));
    }
    if (patientAllergyKeywords.length) {
      contextBar.appendChild(ce("span", { class: "rcb-sep" }, "·"));
      contextBar.appendChild(ce("span", { class: "rcb-allergy" },
        "⚠ ", patientAllergyKeywords.slice(0, 2).join(", "),
        patientAllergyKeywords.length > 2 ? ` +${patientAllergyKeywords.length - 2}` : ""));
    }
    contextBar.style.display = "flex";
  }

  // ---------------- Allergy banner — patient safety ----
  // A full-width red stripe pinned at the top of the form whenever the
  // selected patient has any recorded allergy. Screams louder than an
  // inline pill and is impossible to miss while prescribing. Updates
  // whenever the patient changes (renderSelected populates it).
  const allergyBanner = ce("div", { class: "allergy-banner",
    style: { display: "none" } });
  nvMain.appendChild(allergyBanner);

  function setAllergyBanner(text) {
    const _nullSentinels = ['n/a','none','nil','no','na','-','—'];
    const _trimmed = (text || "").trim();
    if (!_trimmed || _nullSentinels.includes(_trimmed.toLowerCase())) {
      allergyBanner.style.display = "none";
      allergyBanner.innerHTML = "";
      return;
    }
    allergyBanner.innerHTML = "";
    allergyBanner.appendChild(ce("span", { class: "allergy-icon" }, "⚠"));
    allergyBanner.appendChild(ce("span", { class: "allergy-text" },
      ce("b", {}, "Allergy: "), text));
    allergyBanner.style.display = "flex";
  }

  // ---------------- Patient card (smart picker — single field, full width) ----
  const patientCard = ce("div", { class: "card mb-3" });
  const patientHeader = ce("div", { class: "card-head" },
    ce("h2", {}, "Patient"),
    !isEdit ? ce("button", { class: "btn ghost sm",
      onclick: () => renderNewPatientForm({}) },
      Icon("plus", 12), "Add new patient") : null,
  );
  patientCard.appendChild(patientHeader);

  // patientSlot has three render modes:
  //   1. renderSearch()         — text input + autocomplete (no patient yet)
  //   2. renderSelected(p)      — locked pill once a patient is picked
  //   3. renderNewPatientForm() — inline form WITHIN the Patient card; fields
  //                               match the prescription's patient meta
  //                               (name/sex/age/phone/address/allergies) +
  //                               Save. No modal, no second card.
  const patientSlot = ce("div", { class: "autocomplete" });
  patientCard.appendChild(patientSlot);

  nvMain.appendChild(patientCard);

  // ---- The two render modes for the slot ----
  function renderSearch() {
    patientSlot.innerHTML = "";
    const inp = ce("input", { class: "input",
      placeholder: "Search by name or phone…",
      autocomplete: "off",
      style: { width: "100%" } });
    const acList = ce("div", { class: "ac-list", style: { display: "none" } });
    patientSlot.append(inp, acList);
    inp.focus();

    let pTimer;
    inp.oninput = () => {
      clearTimeout(pTimer);
      pTimer = setTimeout(async () => {
        const q = inp.value.trim();
        if (!q) { acList.style.display = "none"; return; }
        const list = await api(`/api/patients?q=${encodeURIComponent(q)}`);
        acList.innerHTML = "";
        if (!list.length) {
          // No-match → switch the Patient card itself into a new-patient
          // form (still inside this card — no modal, no extra panel). The
          // typed query is pre-filled either as the name or the phone.
          acList.style.display = "block";
          acList.appendChild(ce("div", {
            class: "ac-item",
            style: { color: "var(--accent-ink)", fontWeight: "500" },
            onmousedown: (e) => {
              e.preventDefault();
              const digits = (q || "").replace(/\D/g, "");
              const looksPhone = digits.length >= 4 && digits.length / Math.max(1, q.length) > 0.7;
              renderNewPatientForm(looksPhone ? { phone: q } : { name: q });
            },
          },
            ce("div", { class: "name" }, `+ Add as new patient: "${q}"`),
            ce("div", { class: "meta" }, "Fill the patient details right here")));
          return;
        }
        for (const p of list.slice(0, 8)) {
          acList.appendChild(ce("div", { class: "ac-item",
            onmousedown: (e) => {
              e.preventDefault();
              data.patient_id = p.id;
              // selectPatientFull fetches the full record and updates BOTH
              // the selected-patient pill AND the previous-visits panel.
              selectPatientFull(p.id);
            }},
            ce("div", { class: "name" }, p.name),
            ce("div", { class: "meta" },
              [p.sex, p.age_display, p.phone].filter(Boolean).join(" • "))));
        }
        acList.style.display = "block";
      }, 180);
    };
    inp.addEventListener("blur", () => setTimeout(() => {
      acList.style.display = "none";
      // If the doctor typed but never picked (or "+ Add as new") and just
      // tabbed away, the input sits there reading like a saved value. That
      // tricks the eye into thinking a patient was selected — until Cmd+S
      // pops "Please pick or create a patient first". Clear the orphan
      // text on blur so the empty placeholder reasserts the truth.
      if (!data.patient_id && inp.value) inp.value = "";
    }, 150));
    // Enter commits the first autocomplete match — saves a click on every
    // single returning patient. If no list is showing, do nothing (the
    // form has no other Enter handler at this point).
    inp.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      if (acList.style.display === "none") return;
      const firstPick = acList.querySelector(".ac-item[onmousedown], .ac-item.clickable")
        || Array.from(acList.querySelectorAll(".ac-item")).find(el => el.onmousedown);
      if (firstPick && firstPick.onmousedown) {
        e.preventDefault();
        firstPick.onmousedown({ preventDefault: () => {} });
      }
    });
  }

  // ---- Render-mode #3: inline new-patient form, lives INSIDE the Patient
  // card so the doctor never leaves the prescription. Fields mirror what
  // the prescription already shows for a selected patient
  // (name/sex/age/phone/address/allergies). Single Save button. No modal.
  function renderNewPatientForm(preset) {
    patientSlot.innerHTML = "";
    const draft = {
      name: "", sex: "Male", dob: "", age_text: "",
      phone: "", address: "", allergies: "",
      ...(preset || {}),
    };
    if (!draft.sex) draft.sex = "Male";

    const wrap = ce("div", {
      style: { display: "flex", flexDirection: "column", gap: "8px" },
    });

    // Reusable single-line field. style "narrow" stacks label-on-top to keep
    // the row dense, matching the patient pill's visual density.
    const fld = (lbl, key, opts = {}) => {
      const f = ce("div", { class: "field",
        style: { flex: opts.flex || "1", minWidth: opts.minWidth || "120px" } });
      f.appendChild(ce("label", {}, lbl));
      let inp;
      if (opts.type === "select") {
        inp = ce("select");
        for (const o of opts.options) inp.appendChild(ce("option", { value: o.value }, o.label));
        inp.value = draft[key] || opts.options[0].value;
      } else {
        inp = ce("input", { type: opts.type || "text", value: draft[key] || "",
                            placeholder: opts.placeholder || "" });
      }
      inp.oninput = (e) => draft[key] = e.target.value;
      inp.onchange = (e) => draft[key] = e.target.value;
      f.appendChild(inp);
      if (opts.hint) f.appendChild(ce("div", { class: "hint" }, opts.hint));
      return f;
    };

    // Name row — wide, autocomplete on the prescription's own search drives
    // this. While typing here we ALSO fuzzy-search existing patients so the
    // doctor doesn't accidentally create a duplicate.
    const nameField = fld("Name *", "name", { flex: "1 1 100%" });
    const nameInp = nameField.querySelector("input");
    const dupHint = ce("div", { class: "hint",
      style: { color: "var(--accent-ink)", display: "none" } });
    nameField.appendChild(dupHint);
    let dupTimer;
    nameInp.addEventListener("input", () => {
      clearTimeout(dupTimer);
      dupTimer = setTimeout(async () => {
        const q = nameInp.value.trim();
        if (q.length < 2) { dupHint.style.display = "none"; return; }
        try {
          const list = await api(`/api/patients?q=${encodeURIComponent(q)}`);
          if (!list || !list.length) { dupHint.style.display = "none"; return; }
          dupHint.innerHTML = "";
          dupHint.appendChild(ce("span", {}, `Possible duplicates: `));
          list.slice(0, 3).forEach((p, i) => {
            if (i > 0) dupHint.appendChild(ce("span", {}, " · "));
            const a = ce("a", { href: "#",
              style: { color: "var(--accent-ink)", textDecoration: "underline" } },
              p.name + (p.phone ? ` (${p.phone})` : ""));
            a.addEventListener("click", (e) => {
              e.preventDefault();
              data.patient_id = p.id;
              selectPatientFull(p.id);
            });
            dupHint.appendChild(a);
          });
          dupHint.style.display = "block";
        } catch { dupHint.style.display = "none"; }
      }, 250);
    });
    wrap.appendChild(nameField);

    // Two-up rows so the inline form stays compact. DOB is intentionally
    // NOT shown here — it lives on the Patients tab edit page. The
    // prescription itself only needs Age (free text), like a vitals field.
    const row1 = ce("div", { style: { display: "flex", gap: "10px", flexWrap: "wrap" } });
    row1.appendChild(fld("Sex", "sex", { type: "select", flex: "0 0 140px",
      options: [
        { value: "Male", label: "Male" },
        { value: "Female", label: "Female" },
        { value: "Other", label: "Other" },
      ]}));
    row1.appendChild(fld("Age", "age_text",
      { flex: "1 1 200px", placeholder: "e.g. 2y 5mo" }));
    wrap.appendChild(row1);

    const row2 = ce("div", { style: { display: "flex", gap: "10px", flexWrap: "wrap" } });
    row2.appendChild(fld("Phone", "phone", { flex: "0 0 180px" }));
    row2.appendChild(fld("Address", "address", { flex: "1 1 220px" }));
    wrap.appendChild(row2);

    wrap.appendChild(fld("Allergies", "allergies",
      { flex: "1 1 100%", placeholder: "(leave blank if none)" }));

    // Actions — Save + tiny "back to search" link. No Cancel button; the
    // doctor can switch back to search any time without state loss.
    const btnRow = ce("div", {
      style: { display: "flex", alignItems: "center", gap: "10px", marginTop: "4px" },
    });
    const saveBtn = ce("button", { class: "btn primary" },
      Icon("save", 12), "Save patient");
    saveBtn.addEventListener("click", async () => {
      if (!draft.name.trim()) { toast("Name is required", "error"); return; }
      const phoneErr = validatePhone(draft.phone);
      if (phoneErr) { toast(phoneErr, "error"); return; }
      const ageErr = validateAge(draft.age_text);
      if (ageErr) { toast(ageErr, "error"); return; }
      saveBtn.disabled = true;
      try {
        const saved = await api("/api/patients", { method: "POST", body: draft });
        toast("Patient saved", "success");
        data.patient_id = saved.id;
        selectPatientFull(saved.id);
      } catch (e) {
        toast(e.message, "error");
        saveBtn.disabled = false;
      }
    });
    const backLink = ce("a", { href: "#",
      style: { color: "var(--muted)", fontSize: "12px" } }, "← Search instead");
    backLink.addEventListener("click", (e) => { e.preventDefault(); renderSearch(); });
    btnRow.appendChild(saveBtn);
    btnRow.appendChild(backLink);
    wrap.appendChild(btnRow);

    patientSlot.appendChild(wrap);
    setTimeout(() => { try { nameInp.focus(); nameInp.select && nameInp.select(); } catch {} }, 20);
  }

  function renderSelected(p) {
    if (p && p.age_display) patientCtx.ageMonths = ageMonthsFromDisplay(p.age_display);
    rebuildPatientMeds(p);
    rebuildAllergyKeywords(p);
    setTimeout(() => { try { refreshContextBar(); } catch {} }, 0);
    // Existing rows need a re-check the moment a new patient is picked —
    // an old typed medicine might match the new patient's allergies.
    if (typeof refreshAllAllergyChecks === "function") {
      setTimeout(refreshAllAllergyChecks, 0);
    }
    // Patient changed → every rx-row's calculator may now have new context.
    if (typeof refreshAllCalcs === "function") setTimeout(refreshAllCalcs, 0);
    patientSlot.innerHTML = "";
    const card = ce("div", {
      style: {
        padding: "10px 14px",
        border: "1px solid var(--hairline-2)",
        borderRadius: "var(--r)",
        background: "var(--panel-soft)",
        display: "flex",
        alignItems: "flex-start",
        gap: "10px",
      },
    });
    const left = ce("div", { style: { flex: "1", minWidth: "0" } },
      ce("div", { class: "bold" }, p.name),
      ce("div", { class: "muted text-sm mt-1" },
        [p.sex, p.age_display, p.phone].filter(Boolean).join(" • ")));
    // Update the top-of-page allergy banner — safer place for this signal
    // than a small badge tucked inside the patient pill.
    setAllergyBanner(p.allergies || "");

    // Last-visit context strip — for returning patients, surface the most
    // recent diagnosis + top medicines + how long ago. Saves the doctor
    // from expanding "Previous visits" in the 80% of cases where they
    // just want a quick glance. Skipped in edit/repeat (already pre-filled).
    const lastV = (p.visits || []).find(v => v && v.id);
    if (lastV && !isEdit && !isRepeat) {
      let agoStrip = "";
      if (lastV.visit_date) {
        const d = new Date(lastV.visit_date);
        if (!isNaN(d)) {
          const days = Math.max(0, Math.round((Date.now() - d.getTime()) / 86400000));
          agoStrip = days === 0 ? "today"
                  : days === 1 ? "1 day ago"
                  : days < 31  ? `${days} days ago`
                                : `${Math.floor(days / 30)} mo ago`;
        }
      }
      const items = lastV.items || [];
      // Show first 2 medicine names, with "+N more" if there are more —
      // keeps the strip scannable and doesn't wrap on small viewports.
      const medNames = items.map(it => (it.medicine || "").trim()).filter(Boolean);
      const shownMeds = medNames.slice(0, 2).join(", ");
      const extraMeds = medNames.length > 2 ? ` +${medNames.length - 2} more` : "";
      const dx = (lastV.diagnosis || "").trim();
      const bits = [];
      if (dx) bits.push(dx);
      if (shownMeds) bits.push(shownMeds + extraMeds);
      if (agoStrip) bits.push(agoStrip);
      if (bits.length) {
        const strip = ce("div", { class: "last-visit-strip" },
          ce("span", { class: "lvs-label" }, "Last:"),
          ce("span", { class: "lvs-body" }, bits.join("  ·  ")),
        );
        left.appendChild(strip);
      }
    }
    // Repeat-last-visit CTA — for returning patients with at least one prior
    // Rx, surface a one-click repeat right on the patient pill. Doctors
    // routinely write the same prescription again with small tweaks; this
    // is the single most expensive workflow shortcut to *not* surface.
    // Hidden in edit mode (we're already editing one Rx) and in repeat mode
    // (we've already pre-filled from one). Pediatric clinics also use it
    // for follow-ups where the regimen continues unchanged.
    const lastVisit = (p.visits || []).find(v => v && v.id);
    const showRepeat = !isEdit && !isRepeat && lastVisit;
    const right = ce("div", { style: { display: "flex", gap: "8px",
                                       alignItems: "flex-start" }});
    if (showRepeat) {
      let agoLabel = "";
      if (lastVisit.visit_date) {
        const d = new Date(lastVisit.visit_date);
        if (!isNaN(d)) {
          const days = Math.max(0, Math.round((Date.now() - d.getTime()) / 86400000));
          agoLabel = days === 0 ? "today"
                  : days === 1 ? "1d"
                  : days < 31  ? `${days}d`
                                : `${Math.floor(days / 30)}mo`;
        }
      }
      right.appendChild(ce("button", {
        class: "btn secondary sm",
        title: "Pre-fill this visit with the patient's most recent prescription",
        onclick: async () => {
          const hasUnsaved = (data.items || []).some(it => (it.medicine || "").trim())
            || (data.diagnosis || "").trim()
            || (data.chief_complaints || "").trim();
          if (hasUnsaved && !(await confirmDialog({
            title: "Replace current visit?",
            message: "This will overwrite what you've typed with the patient's last prescription. You'll still be able to edit before saving.",
            confirmLabel: "Replace",
          }))) {
            return;
          }
          navigate({ view: "new_visit", editingRxId: null,
            repeatFromRxId: lastVisit.id, selectedPatientId: data.patient_id });
        },
      }, Icon("files", 12), agoLabel ? `Repeat last (${agoLabel})` : "Repeat last visit"));
    }
    const clearBtn = ce("button", { class: "icon-btn", title: "Change patient",
      onclick: () => {
        if (isEdit) {
          toast("Patient cannot be changed when editing a prescription", "error");
          return;
        }
        data.patient_id = null;
        try { updateVitalsHint(null); } catch {}
        try { setAllergyBanner(""); } catch {}
        try { rebuildAllergyKeywords(null); } catch {}
        try { refreshContextBar(); } catch {}
        renderSearch();
        try { refreshSaveStatus(); } catch {}
      }}, "×");
    right.appendChild(clearBtn);
    card.append(left, right);
    patientSlot.appendChild(card);

    // Last-visit context strip — saves the doctor from expanding the full
    // Previous Visits panel in the common case. Shows: how long ago the
    // last visit was, the diagnosis, and the medicines prescribed. One
    // line, scannable, muted — designed to glance, not to read.
    if (lastVisit && !isEdit) {
      const ago = (() => {
        if (!lastVisit.visit_date) return "";
        const d = new Date(lastVisit.visit_date);
        if (isNaN(d)) return "";
        const days = Math.max(0, Math.round((Date.now() - d.getTime()) / 86400000));
        return days === 0 ? "today"
            : days === 1 ? "1 day ago"
            : days < 31  ? `${days} days ago`
                          : `${Math.floor(days / 30)} mo ago`;
      })();
      const dx = (lastVisit.diagnosis || "").trim();
      const meds = (lastVisit.items || [])
        .map(it => (it.medicine || "").trim())
        .filter(Boolean)
        .slice(0, 4);
      // Only show the strip if there's actually content to surface.
      if (ago || dx || meds.length) {
        const strip = ce("div", { class: "last-visit-strip" });
        if (ago) strip.appendChild(ce("span", { class: "lv-when" }, "Last " + ago));
        if (dx) {
          if (ago) strip.appendChild(ce("span", { class: "lv-sep" }, "·"));
          strip.appendChild(ce("span", { class: "lv-dx" }, dx));
        }
        if (meds.length) {
          strip.appendChild(ce("span", { class: "lv-sep" }, "·"));
          const more = (lastVisit.items || []).length - meds.length;
          strip.appendChild(ce("span", { class: "lv-meds" },
            meds.join(", ") + (more > 0 ? `  +${more} more` : "")));
        }
        patientSlot.appendChild(strip);
      }
    }

    // If the full record (with prior visits) was passed in, surface the
    // last-visit vitals hint. Calls a no-op for objects that lack visits.
    try { updateVitalsHint(p); } catch { /* hint may not be ready yet */ }
    try { refreshSaveStatus(); } catch {}
  }

  // ---------------- Previous visits panel (collapsible) ----------------
  // Only meaningful for returning patients in CREATE mode. Hidden in edit
  // mode (the user is fixing one Rx, not reviewing prior ones) and in
  // repeat mode (we already pre-filled from a chosen prior visit).
  const prevCard = ce("div", { class: "card mb-3 prev-visits-card",
    style: { display: "none" } });
  nvMain.appendChild(prevCard);

  function renderPreviousVisits(p) {
    if (isEdit || isRepeat) return;
    const visits = (p && p.visits) || [];
    if (!visits.length) {
      prevCard.style.display = "none";
      return;
    }
    prevCard.style.display = "";
    prevCard.innerHTML = "";

    // Header row: count + last-visit relative date + chevron toggle
    const last = visits[0];
    let lastAgo = "";
    if (last && last.visit_date) {
      const d = new Date(last.visit_date);
      if (!isNaN(d)) {
        const days = Math.max(0, Math.round((Date.now() - d.getTime()) / 86400000));
        lastAgo = days === 0 ? "today"
                : days === 1 ? "1 day ago"
                : days < 31  ? `${days} days ago`
                              : `${Math.floor(days / 30)} mo ago`;
      }
    }

    let expanded = false;
    const head = ce("div", { class: "row prev-visits-head",
      style: { cursor: "pointer", justifyContent: "space-between",
               alignItems: "center" }});
    const left = ce("div", { class: "row", style: { gap: "10px" } },
      ce("h2", { style: { margin: 0, fontSize: "14px" } },
        `Previous visits (${visits.length})`),
      ce("span", { class: "muted text-sm" },
        lastAgo ? `Last visit · ${lastAgo}` : ""),
      // Last diagnosis as a hint chip — useful glance
      last.diagnosis ? ce("span", { class: "badge" }, last.diagnosis) : null,
    );
    const arrow = ce("span", { class: "muted",
      style: { fontSize: "16px", transition: "transform .15s",
               marginLeft: "12px" } }, "▾");
    head.append(left, arrow);
    prevCard.appendChild(head);

    const bodyEl = ce("div", { style: { display: "none", marginTop: "10px" } });
    prevCard.appendChild(bodyEl);

    // The reusable component, with onRepeat overridden so we can confirm
    // before nuking the form data the doctor may have already typed.
    bodyEl.appendChild(renderVisitHistory(visits, p, {
      startExpandedId: last.id,
      onRepeat: async (rxId) => {
        const hasUnsaved = (data.items || []).some(it => (it.medicine || "").trim())
          || (data.diagnosis || "").trim()
          || (data.chief_complaints || "").trim();
        if (hasUnsaved && !(await confirmDialog({
          title: "Replace current visit?",
          message: "This will overwrite what you've typed in this New Visit with the content of the selected previous prescription. You'll still be able to edit it before saving.",
          confirmLabel: "Replace",
        }))) {
          return;
        }
        navigate({ view: "new_visit", editingRxId: null,
          repeatFromRxId: rxId, selectedPatientId: data.patient_id });
      },
    }));

    head.onclick = () => {
      expanded = !expanded;
      bodyEl.style.display = expanded ? "block" : "none";
      arrow.style.transform = expanded ? "rotate(180deg)" : "rotate(0)";
    };
  }

  // Single helper: fetch the FULL patient (with visits[]) and update both the
  // selected-patient card and the Previous Visits panel. Use this everywhere
  // a patient becomes selected.
  function selectPatientFull(idOrPatient) {
    const id = typeof idOrPatient === "object" ? idOrPatient.id : idOrPatient;
    if (!id) { prevCard.style.display = "none"; return; }
    return api(`/api/patients/${id}`)
      .then(p => {
        // Auto-flip the global UI language to whatever this patient's
        // last prescription was authored in. Only triggers on returning
        // patients (those with at least one prior visit) AND only when
        // we're CREATING a new visit (not editing/repeating where the
        // language is already locked from preset).
        if (!isEdit && !isRepeat && p.preferred_lang && p.preferred_lang !== state.lang) {
          if ((p.visits || []).length > 0) {
            // Don't recurse via setLang() (which calls renderApp) — flip
            // body class + state and let the form re-render naturally on
            // next render. Instead, just sync the data.lang for this
            // form so its fields default correctly.
            state.lang = p.preferred_lang;
            try { localStorage.setItem("clinic.lang", state.lang); } catch {}
            document.body.classList.toggle("lang-bn", state.lang === "bn");
            data.lang = state.lang;
            // Re-render the whole New Visit page so every field picks
            // up the new language defaults.
            renderApp();
            return;
          }
        }
        renderSelected(p);
        renderPreviousVisits(p);
      })
      .catch(() => {});
  }

  // Initial state
  if (data.patient_id) {
    selectPatientFull(data.patient_id);
  } else {
    renderSearch();
  }

  // ---------------- Vitals ----------------
  const vitalsCard = ce("div", { class: "card mb-4" });
  vitalsCard.appendChild(ce("div", { class: "card-head" }, ce("h2", {}, "Vitals")));

  // Hint that surfaces the patient's vitals from their most recent prior
  // visit. Helps the doctor track growth and spot a stale weight before
  // a dose is calculated. Hidden until a patient with prior vitals is
  // selected. Suppressed in edit/repeat modes (data is already pre-filled).
  const vitalsHint = ce("div", {
    class: "muted text-sm mb-3",
    style: { display: "none", lineHeight: "1.45" },
  });
  vitalsCard.appendChild(vitalsHint);

  // Per-field delta state — populated whenever updateVitalsHint runs, read
  // by refreshDeltaHints to paint "+0.8 kg from 11.2 kg · 30d ago" under
  // Weight / Height. Pediatric clinics live or die on growth deltas.
  const lastVitalForDelta = { weightKg: null, heightCm: null, ago: null };

  function parseHeightCm(s) {
    if (!s) return null;
    const m = String(s).match(/^([\d.]+)\s*(cm|m|ft|inch|in)?/i);
    if (!m) return null;
    const v = parseFloat(m[1]);
    if (!isFinite(v)) return null;
    const u = (m[2] || "cm").toLowerCase();
    if (u === "m") return v * 100;
    if (u === "ft") return v * 30.48;
    if (u === "inch" || u === "in") return v * 2.54;
    return v;
  }

  function fmtNum(n, decimals = 2) {
    if (n == null || !isFinite(n)) return "";
    return Number(n).toFixed(decimals).replace(/\.?0+$/, "");
  }

  function refreshDeltaHints() {
    for (const f of [weightField, heightField]) {
      if (!f || !f._deltaHint) continue;
      const hint = f._deltaHint;
      const kind = f._deltaKind;
      const prev = kind === "weight" ? lastVitalForDelta.weightKg : lastVitalForDelta.heightCm;
      const unit = kind === "weight" ? "kg" : "cm";
      if (prev == null) { hint.style.display = "none"; hint.innerHTML = ""; continue; }
      const prevLabel = `${fmtNum(prev, kind === "weight" ? 2 : 1)} ${unit}`;
      const cur = kind === "weight" ? parseWeightKg(data.weight) : parseHeightCm(data.height);
      hint.innerHTML = "";
      if (cur == null) {
        hint.appendChild(ce("span", { class: "vd-label" }, "Last:"));
        hint.appendChild(ce("span", { class: "vd-prev" },
          ` ${prevLabel}${lastVitalForDelta.ago ? ` · ${lastVitalForDelta.ago}` : ""}`));
      } else {
        const delta = cur - prev;
        // Tolerate float noise — anything within 0.05 unit is "same".
        const eps = kind === "weight" ? 0.05 : 0.2;
        const tone = Math.abs(delta) < eps ? "flat" : (delta > 0 ? "up" : "down");
        const sign = delta > 0 ? "+" : (delta < 0 ? "−" : "");
        const dispDelta = `${sign}${fmtNum(Math.abs(delta), kind === "weight" ? 2 : 1)} ${unit}`;
        hint.appendChild(ce("span", { class: `vd-delta ${tone}` }, dispDelta));
        hint.appendChild(ce("span", { class: "vd-context" },
          ` from ${prevLabel}${lastVitalForDelta.ago ? ` · ${lastVitalForDelta.ago}` : ""}`));
      }
      hint.style.display = "flex";
    }
  }

  function updateVitalsHint(fullPatient) {
    if (isEdit || isRepeat) { vitalsHint.style.display = "none"; return; }
    if (!fullPatient || !Array.isArray(fullPatient.visits)) {
      vitalsHint.style.display = "none"; return;
    }
    // Pick the most recent visit that has at least one vital recorded.
    const last = fullPatient.visits.find(v =>
      v && (v.weight || v.height || v.temperature || v.bp || v.pulse || v.spo2));
    if (!last) { vitalsHint.style.display = "none"; return; }
    const parts = [];
    if (last.weight)      parts.push("Wt " + last.weight);
    if (last.height)      parts.push("Ht " + last.height);
    if (last.temperature) parts.push("Temp " + last.temperature);
    if (last.bp)          parts.push("BP " + last.bp);
    if (last.pulse)       parts.push("Pulse " + last.pulse);
    if (last.spo2)        parts.push("SpO₂ " + last.spo2);
    // Days-ago calculation; falls back gracefully on malformed dates.
    let ago = "";
    if (last.visit_date) {
      const d = new Date(last.visit_date);
      if (!isNaN(d)) {
        const days = Math.max(0, Math.round((Date.now() - d.getTime()) / 86400000));
        ago = days === 0 ? "today" : (days === 1 ? "1 day ago" : `${days} days ago`);
      }
    }
    vitalsHint.innerHTML = "";
    vitalsHint.append(
      ce("span", { style: { fontWeight: "500", color: "var(--ink-3)" } },
         "Last visit" + (ago ? ` (${ago})` : "") + ": "),
      parts.join("  ·  "));
    vitalsHint.style.display = "block";

    // Latch the parsed previous values so per-field deltas can paint.
    lastVitalForDelta.weightKg = parseWeightKg(last.weight);
    lastVitalForDelta.heightCm = parseHeightCm(last.height);
    lastVitalForDelta.ago = ago || null;
    try { refreshDeltaHints(); } catch {}
  }

  // Persistent unit choices come from clinic_settings (saved per doctor).
  // Defaults applied if the column is missing or empty.
  const units = {
    weight: state.clinic.unit_weight || "kg",
    height: state.clinic.unit_height || "cm",
    temp:   state.clinic.unit_temp   || "°F",
  };
  // Helper: parse the numeric prefix out of a stored vital ("70 kg" → "70").
  const numFromVital = (s) => {
    if (!s) return "";
    const m = String(s).match(/^[\s]*(\d+(?:\.\d+)?)/);
    return m ? m[1] : "";
  };

  // Build a vital field.
  //  • Unit-bearing vitals (Wt/Ht/Temp) put input + unit dropdown inside ONE
  //    bordered control via .input-with-unit. The unit feels attached to
  //    the value, not floating above as a label adornment.
  //  • Free-form vitals (BP/Pulse/SpO₂) save verbatim — the unit is just a
  //    placeholder hint.
  function vitalField({ key, label, unitKey, unitOptions, hint }) {
    const f = ce("div", { class: "field" });
    f.appendChild(ce("label", { class: "field-label" }, label));

    let inp;
    if (unitKey) {
      // Combined input + unit pill
      const wrap = ce("div", { class: "input-with-unit" });
      inp = ce("input", {
        placeholder: hint,
        value: numFromVital(data[key]),
        oninput: (e) => {
          const v = e.target.value.trim();
          data[key] = v === "" ? "" : `${v} ${units[unitKey]}`;
          if (key === "weight") {
            patientCtx.weightKg = parseWeightKg(data[key]);
            // Live calc — every rx-row's calculated-dose suggestion
            // updates as the doctor types the new weight.
            if (typeof refreshAllCalcs === "function") refreshAllCalcs();
          }
        },
      });
      const sel = ce("select", {
        onchange: (e) => {
          units[unitKey] = e.target.value;
          // Re-stamp the stored value with the new unit
          const cur = numFromVital(data[key]);
          data[key] = cur ? `${cur} ${units[unitKey]}` : "";
          if (key === "weight") {
            patientCtx.weightKg = parseWeightKg(data[key]);
            if (typeof refreshAllCalcs === "function") refreshAllCalcs();
          }
          // Persist preference (fire-and-forget)
          api("/api/clinic", { method: "POST", body: { ...state.clinic,
            unit_weight: units.weight, unit_height: units.height, unit_temp: units.temp,
          }}).then(c => state.clinic = c).catch(() => {});
        },
      });
      for (const o of unitOptions) sel.appendChild(ce("option", { value: o }, o));
      sel.value = units[unitKey];
      wrap.append(inp, sel);
      f.appendChild(wrap);
      if (key === "weight") patientCtx.weightKg = parseWeightKg(data.weight);
    } else {
      inp = ce("input", {
        placeholder: hint,
        value: data[key] || "",
        oninput: (e) => { data[key] = e.target.value.trim(); },
      });
      f.appendChild(inp);
    }
    return f;
  }

  const vRow = ce("div", { class: "form-row cols-6" });
  // Build the weight field with a hook so we can auto-focus it for
  // returning patients (the doctor's next-most-likely action after the
  // patient pill is already populated).
  const weightField = vitalField({ key: "weight", label: "Weight",
    unitKey: "weight", unitOptions: ["kg", "g"], hint: "0" });
  // Attach a per-field growth delta below the input — pediatric weight is
  // the single most useful number to track over time.
  weightField._deltaKind = "weight";
  weightField._deltaHint = ce("div", { class: "vital-delta",
    style: { display: "none" }});
  weightField.appendChild(weightField._deltaHint);
  weightField.querySelector("input").addEventListener("input",
    () => {
      try { refreshDeltaHints(); } catch {}
      try { refreshContextBar(); } catch {}
    });
  vRow.appendChild(weightField);

  const heightField = vitalField({ key: "height", label: "Height",
    unitKey: "height", unitOptions: ["cm", "m", "ft"], hint: "0" });
  heightField._deltaKind = "height";
  heightField._deltaHint = ce("div", { class: "vital-delta",
    style: { display: "none" }});
  heightField.appendChild(heightField._deltaHint);
  heightField.querySelector("input").addEventListener("input",
    () => { try { refreshDeltaHints(); } catch {} });
  vRow.appendChild(heightField);
  vRow.appendChild(vitalField({ key: "temperature", label: "Temp",
    unitKey: "temp", unitOptions: ["°F", "°C"], hint: "0" }));
  vRow.appendChild(vitalField({ key: "bp", label: "BP",
    hint: "120/80 mmHg" }));
  vRow.appendChild(vitalField({ key: "pulse", label: "Pulse",
    hint: "84 /min" }));
  vRow.appendChild(vitalField({ key: "spo2", label: "SpO₂",
    hint: "98 %" }));
  vitalsCard.appendChild(vRow);
  // Defensive: when a returning patient was pre-selected before the
  // vitals card existed, the earlier refreshDeltaHints call was a no-op
  // because weightField/heightField didn't exist yet. Run it again now
  // that the DOM is in place so "Last: 11.2 kg · 30d ago" actually paints.
  try { refreshDeltaHints(); } catch {}
  nvMain.appendChild(vitalsCard);

  // ---------------- Templates right sidebar ----------------
  if (!isEdit && state.templates && state.templates.length) {
    const nvSidebar = ce("div", { class: "nv-sidebar" });

    const tplCounts = (function () {
      try { return JSON.parse(localStorage.getItem("clinic.tplUseCounts") || "{}") || {}; }
      catch { return {}; }
    })();
    const tplRanked = state.templates.slice().sort((a, b) => {
      const ca = tplCounts[String(a.id)] || 0;
      const cb = tplCounts[String(b.id)] || 0;
      if (ca !== cb) return cb - ca;
      return (a.name || "").localeCompare(b.name || "");
    });
    const freqUsed = tplRanked.slice(0, 6);

    // Search input
    const nvTplSearch = ce("input", {
      class: "nv-tpl-search",
      placeholder: "Search templates…",
    });
    nvSidebar.appendChild(nvTplSearch);

    // Frequently used section
    const freqSection = ce("div");
    freqSection.appendChild(ce("div", { class: "nv-tpl-heading" }, "Frequently used"));
    const freqList = ce("ul", { class: "nv-tpl-list" });
    freqSection.appendChild(freqList);
    nvSidebar.appendChild(freqSection);

    // Divider
    nvSidebar.appendChild(ce("div", { class: "nv-tpl-divider" }));

    // All templates section
    nvSidebar.appendChild(ce("div", { class: "nv-tpl-heading" }, "All templates"));
    const allList = ce("ul", { class: "nv-tpl-list" });
    nvSidebar.appendChild(allList);

    function renderSidebarTemplates(filter) {
      const ft = (filter || "").toLowerCase();
      freqList.innerHTML = "";
      allList.innerHTML = "";

      const matchFreq = ft
        ? freqUsed.filter(t => (t.name + " " + (t.category || "") + " " + (t.diagnosis || "")).toLowerCase().includes(ft))
        : freqUsed;
      freqSection.style.display = matchFreq.length ? "" : "none";
      for (const t of matchFreq) {
        const usage = tplCounts[String(t.id)] || 0;
        const li = ce("li", { class: "nv-tpl-item", onclick: () => applyTemplate(t) },
          ce("span", {}, t.name),
          usage > 0 ? ce("span", { class: "nv-tpl-badge" }, `×${usage}`) : null,
        );
        freqList.appendChild(li);
      }

      const grouped = {};
      for (const t of state.templates) {
        if (ft && !(t.name + " " + (t.category || "") + " " + (t.diagnosis || "")).toLowerCase().includes(ft)) continue;
        const cat = t.category || "Other";
        (grouped[cat] = grouped[cat] || []).push(t);
      }
      for (const [cat, items] of Object.entries(grouped)) {
        allList.appendChild(ce("li", { class: "nv-tpl-cat" }, cat));
        for (const t of items) {
          allList.appendChild(ce("li", { class: "nv-tpl-item", onclick: () => applyTemplate(t) }, t.name));
        }
      }
    }

    nvTplSearch.oninput = () => renderSidebarTemplates(nvTplSearch.value);
    renderSidebarTemplates();

    nvLayout.append(nvMain, nvSidebar);

    // Mobile floating button to reveal sidebar
    const tplFab = ce("button", {
      class: "nv-tpl-fab",
      title: "Templates",
      onclick: () => document.body.classList.toggle("tpl-sidebar-open"),
    }, "📋");
    main.appendChild(tplFab);
  } else {
    nvLayout.appendChild(nvMain);
  }
  main.appendChild(nvLayout);

  // ---------------- Clinical notes (3-column dense grid, with snippets) ----
  const clinCard = ce("div", { class: "card mb-3" });
  clinCard.appendChild(ce("div", { class: "card-head" }, ce("h2", {}, "Clinical notes")));

  // UI labels stay English (the doctor reads English fluently). Only the
  // CONTENT typed into these fields is bilingual — the inline EN|বাং chip
  // beside each label switches the InScript engine on for that field.
  const NOTES = [
    ["chief_complaints", "Chief complaints"],
    ["history",          "History"],
    ["examination",      "Examination"],
    ["diagnosis",        "Diagnosis"],
    ["investigations",   "Investigations"],
    ["advice",           "Advice"],
  ];

  // Map of textareas keyed by field for programmatic updates
  const noteEls = {};
  const grid = ce("div", { class: "form-row cols-3" });
  // The prescription's lang determines whether the seven free-text fields
  // default to Bengali typing. data.lang is initialised below from the
  // global state.lang; per-field chip allows fine-grained override.
  const rxLang = data.lang || state.lang || "en";
  for (const [key, label] of NOTES) {
    const f = ce("div", { class: "field" });
    const ta = bnInput("textarea", { value: data[key] || "",
      style: { minHeight: "54px" },
      oninput: (e) => {
        data[key] = e.target.value;
        // Diagnosis / chief_complaints / advice change the readiness pill.
        // Other fields don't, but refreshing is cheap so we skip the branch.
        try { refreshSaveStatus(); } catch {}
      } }, { lang: rxLang });
    registerDictationTarget(ta, () => data.lang || state.lang || "en");
    const controls = ce("div", { class: "snippet-controls" });
    controls.appendChild(
      ce("button", { class: "snippet-btn", title: "Insert from snippets",
        onclick: () => openSnippetPicker(key, (text) => {
          const cur = data[key] || "";
          const sep = cur && !cur.endsWith("\n") ? "\n" : "";
          data[key] = cur + sep + text;
          ta.value = data[key];
          ta.focus();
        })},
        Icon("bookmark", 12)));
    controls.appendChild(
      ce("button", { class: "snippet-btn", title: "Save current text as a snippet",
        onclick: () => openSnippetSave(key, data[key] || "")},
        Icon("save", 12)));
    const head = ce("div", { class: "field-with-snippet" },
      ce("label", { class: "field-label" }, label),
      controls);
    f.appendChild(head);
    f.appendChild(ta);
    noteEls[key] = ta;
    grid.appendChild(f);
  }
  clinCard.appendChild(grid);

  // Follow-up — compact, on same card
  const followRow = ce("div", { class: "form-row mt-2" });
  const followField = ce("div", { class: "field" });
  const followInp = bnInput("input", { placeholder: "e.g. Review after 5 days, or SOS",
    value: data.follow_up || "", oninput: (e) => data.follow_up = e.target.value },
    { lang: rxLang });
  followField.appendChild(ce("label", {}, "Follow-up"));
  followField.appendChild(followInp);
  followRow.appendChild(followField);
  clinCard.appendChild(followRow);
  nvMain.appendChild(clinCard);

  // ---------------- Rx items ----------------
  const rxCard = ce("div", { class: "card mb-4" });
  const rxShowAllBtn = ce("button", { class: "btn secondary sm",
    onclick: async () => {
      state.showAllMedicines = !state.showAllMedicines;
      if (state.showAllMedicines) await loadAllMedicines();
      rxShowAllBtn.textContent = state.showAllMedicines ? "Show fewer" : "＋ Show all medicines";
      toast(state.showAllMedicines ? "Showing all medicines" : "Showing commonly-used medicines", "info");
      // Refresh any focused medicine input so the dropdown updates immediately
      const focused = document.activeElement;
      if (focused && focused.classList.contains("rx-med-inp")) focused.dispatchEvent(new Event("input"));
    }}, state.showAllMedicines ? "Show fewer" : "＋ Show all medicines");
  rxCard.appendChild(ce("div", { class: "card-head" },
    ce("h2", {}, "Medicines"),
    ce("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap" }},
      rxShowAllBtn,
      ce("button", { class: "btn secondary sm",
        onclick: () => addRxRow() }, Icon("plus"), "Add medicine")),
  ));
  const rxList = ce("div");
  rxCard.appendChild(rxList);
  rxCard.appendChild(ce("div", { class: "muted text-sm mt-3" },
    "Click to see recently-used medicines, or type to search the full library. Default doses fill in automatically."));
  // Page-overflow hint — A5 fits ~7 meds comfortably; beyond that the
  // prescription wraps to a second page. Surfaces silently until the
  // doctor crosses the threshold so it's a helpful nudge, not noise.
  const overflowHint = ce("div", { class: "rx-overflow-hint",
    style: { display: "none" }});
  rxCard.appendChild(overflowHint);
  function refreshOverflowHint() {
    const filled = (data.items || []).filter(it => (it.medicine || "").trim()).length;
    if (filled <= 7) {
      overflowHint.style.display = "none";
      overflowHint.innerHTML = "";
      return;
    }
    overflowHint.innerHTML = "";
    overflowHint.appendChild(ce("span", { class: "rx-of-icon" }, "📄"));
    overflowHint.appendChild(ce("span", {},
      ce("b", {}, `${filled} medicines `),
      "may overflow A5. Switch to A4 in the print preview if it does."));
    overflowHint.style.display = "flex";
  }
  nvMain.appendChild(rxCard);

  // Active rows so vitals updates can refresh every medicine's live
  // calc indicator. Each entry has { row, item, refreshCalc } where
  // refreshCalc() repaints the per-row dose-calc breakdown using the
  // current patientCtx. Removed when the row's "×" is clicked.
  const rxRowRefs = [];

  function addRxRow(item = { medicine: "", form: "", strength: "", dose: "" }) {
    data.items.push(item);
    const built = buildRxRow(item, () => {
      data.items = data.items.filter(x => x !== item);
      const i = rxRowRefs.findIndex(r => r.item === item);
      if (i >= 0) rxRowRefs.splice(i, 1);
      try { refreshSaveStatus(); } catch {}
      try { refreshOverflowHint(); } catch {}
    });
    rxRowRefs.push(built.ref);
    rxList.appendChild(built.row);
    try { refreshSaveStatus(); } catch {}
    try { refreshOverflowHint(); } catch {}
    return built;
  }

  // Auto-add an empty trailing row whenever the last row gets a medicine.
  // Saves a click on every medicine after the first — and in pediatric
  // practice that's 3–5 clicks per visit × dozens of visits per day.
  // Idempotent: bails if the trailing row is already empty.
  function ensureTrailingEmptyRow() {
    if (!data.items.length) return;
    const last = data.items[data.items.length - 1];
    if (!(last.medicine || "").trim()) return;
    addRxRow();
  }

  // Walk every active row and refresh its dose-calc indicator. Called
  // whenever patient weight or age changes so the suggestion stays alive.
  function refreshAllCalcs() {
    for (const ref of rxRowRefs) {
      try { ref.refreshCalc(); } catch {}
    }
  }

  function buildRxRow(item, onRemove) {
    const row = ce("div", { class: "rx-row" });
    const medWrap = ce("div", { class: "autocomplete" });
    const medInp = ce("input", { class: "rx-med-inp", placeholder: "Medicine name (focus to see frequently-used)",
      value: item.medicine, autocomplete: "off" });
    const acList = ce("div", { class: "ac-list", style: { display: "none" } });
    medWrap.append(medInp, acList);
    let acIdx = -1, acItems = [];
    const closeAc = () => { acList.style.display = "none"; acIdx = -1; acItems = []; };

    // Build the autocomplete row for a medicine + optional badge ("recent"
    // or "for this patient" — continuity-of-care surface).
    function renderAcItem(m, isRecent) {
      const calc = m.dose_rule ? calcDose(m.dose_rule, patientCtx.weightKg, patientCtx.ageMonths) : null;
      // Don't repeat the form if the medicine name already ends with it
      // (e.g. "CALPOL SYP" — drop the "SYP" badge from meta).
      const showForm = m.form && !m.name.toUpperCase().endsWith(m.form.toUpperCase());
      const meta = [showForm ? m.form : null, m.strength, m.default_dose]
        .filter(Boolean).join(" · ");
      const isForPatient = patientPrescribedMeds.has((m.name || "").toLowerCase());
      const nameRow = ce("div", { class: "name", style: { display: "flex", alignItems: "center", gap: "6px" }},
        m.name,
        isForPatient ? ce("span", { class: "badge",
          style: { fontSize: "10px", padding: "1px 6px",
                   background: "#dcfce7", color: "#166534" }},
          "for this patient") : null,
        isRecent ? ce("span", { class: "badge accent",
          style: { fontSize: "10px", padding: "1px 6px" }},
          m.use_count ? `recent · ${m.use_count}×` : "recent") : null);
      const lines = [nameRow, ce("div", { class: "meta" }, meta)];
      if (calc && calc.computed && calc.text) {
        lines.push(ce("div", { class: "meta",
          style: { color: "var(--accent-ink)", fontWeight: "500", marginTop: "2px" }},
          "▸ Calculated: ", bnFmtCalc(calc.text),
          calc.warnings.length
            ? ce("span", { style: { color: "var(--amber)", marginLeft: "6px" }},
                "(" + calc.warnings.join("; ") + ")")
            : null));
      } else if (m.dose_rule && (!calc || !calc.computed)) {
        const need = !patientCtx.weightKg && m.dose_rule.type === "weight"
          ? "weight" : (!patientCtx.ageMonths && m.dose_rule.type === "age" ? "age" : null);
        if (need) {
          lines.push(ce("div", { class: "meta",
            style: { color: "var(--ink-4)", fontStyle: "italic", marginTop: "2px" }},
            `▸ Enter ${need} to auto-calculate`));
        }
      }
      return ce("div", { class: "ac-item",
        onmousedown: (e) => { e.preventDefault(); pickMed(m, calc); }}, ...lines);
    }

    function showRecents() {
      acList.innerHTML = "";
      if (state.showAllMedicines) {
        const all = currentRxMedicineCache();
        if (!all || !all.length) return;
        acItems = all.slice(0, 50);
        const header = ce("div", { class: "ac-item",
          style: { cursor: "default", padding: "4px 12px",
                   color: "var(--ink-3)", fontSize: "10.5px",
                   textTransform: "uppercase", letterSpacing: "0.05em",
                   borderBottom: "1px solid var(--hairline)", background: "var(--panel-soft)" }},
          "All medicines");
        acList.appendChild(header);
        for (const m of acItems) acList.appendChild(renderAcItem(m, false));
      } else {
        if (!state.recentMeds || !state.recentMeds.length) return;
        acItems = state.recentMeds.slice(0, 8);
        const header = ce("div", { class: "ac-item",
          style: { cursor: "default", padding: "4px 12px",
                   color: "var(--ink-3)", fontSize: "10.5px",
                   textTransform: "uppercase", letterSpacing: "0.05em",
                   borderBottom: "1px solid var(--hairline)", background: "var(--panel-soft)" }},
          "Frequently used");
        acList.appendChild(header);
        for (const m of acItems) acList.appendChild(renderAcItem(m, true));
      }
      acList.style.display = "block";
      acIdx = -1;
    }

    medInp.addEventListener("focus", () => {
      if (!medInp.value.trim()) showRecents();
    });

    medInp.addEventListener("input", () => {
      item.medicine = medInp.value;
      const q = medInp.value.trim().toLowerCase();
      if (q.length === 0) { showRecents(); return; }
      if (q.length < 1) { closeAc(); return; }
      // Three-tier ranking: meds prescribed for THIS patient first
      // (continuity), then doctor-wide recents, then the full library.
      // De-dup by id across tiers so a single med never appears twice.
      const matches = currentRxMedicineCache().filter(m => m.name.toLowerCase().includes(q));
      const forPatient = matches.filter(m =>
        patientPrescribedMeds.has((m.name || "").toLowerCase()));
      const forPatientIds = new Set(forPatient.map(m => m.id));
      const recents = (state.recentMeds || []).filter(m =>
        m.name.toLowerCase().includes(q) && !forPatientIds.has(m.id));
      const recentIds = new Set(recents.map(m => m.id));
      const others = matches.filter(m =>
        !forPatientIds.has(m.id) && !recentIds.has(m.id));
      acItems = [
        ...forPatient.slice(0, 3),
        ...recents.slice(0, 4),
        ...others,
      ].slice(0, 10);
      if (!acItems.length) { closeAc(); return; }
      acList.innerHTML = "";
      const recentSet = new Set(recents.map(m => m.id));
      acItems.forEach((m) => acList.appendChild(renderAcItem(m, recentSet.has(m.id))));
      acList.style.display = "block";
    });
    medInp.addEventListener("keydown", (e) => {
      if (acList.style.display === "none") return;
      if (e.key === "ArrowDown") { acIdx = Math.min(acIdx + 1, acItems.length - 1); paintAc(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { acIdx = Math.max(acIdx - 1, 0); paintAc(); e.preventDefault(); }
      else if (e.key === "Enter" && acIdx >= 0) { pickMed(acItems[acIdx]); e.preventDefault(); }
      else if (e.key === "Escape") closeAc();
    });
    medInp.addEventListener("blur", () => setTimeout(closeAc, 120));
    function paintAc() {
      // Account for the "Frequently used" header which is the first child when shown
      const items = $$(".ac-item", acList).filter(el => el.onmousedown);
      items.forEach((el, i) => el.classList.toggle("active", i === acIdx));
    }
    // Holds the "× clear" button created after doseInp; declared here so
    // pickMed can reference it via closure before the element is built.
    let clearSuggestedBtn;

    function pickMed(m, calcResult) {
      item.medicine = m.name; item.form = m.form; item.strength = m.strength;
      // Cache a reference to the matched medicine on the item so the live
      // calc panel can recompute as the patient's vitals change.
      item._medRef = m;
      let chosen = "";
      if (calcResult && calcResult.computed && calcResult.text) chosen = bnFmtCalc(calcResult.text);
      else {
        // Pick the dose in the prescription's current language. Falls back
        // to the other language if BN is empty (e.g. doctor onboarded a
        // medicine without filling the BN dose).
        const isBn = (data.lang || state.lang) === "bn";
        chosen = (isBn ? (m.default_dose_bn || m.default_dose) : m.default_dose) || "";
      }
      if (!doseInp.value && chosen) {
        item.dose = chosen; doseInp.value = chosen;
        // Mark the auto-filled dose as "suggested" so the doctor can see
        // it came from the calculator or medicine default, not their own
        // typing. The clear button lets them blank it with one click.
        doseInp.classList.add("rx-suggested");
        if (clearSuggestedBtn) clearSuggestedBtn.style.display = "";
      }
      medInp.value = m.name; closeAc(); doseInp.focus();
      refreshCalc();
      try { ensureTrailingEmptyRow(); } catch {}
      try { refreshSaveStatus(); } catch {}
    }
    // Dose column is Bengali-capable per the agreed scope. Medicine name
    // (medInp) is hard-locked to English regardless.
    const doseInp = bnInput("input", {
      placeholder: "Dose / Duration (e.g. 5 ml 2 Times Daily x 5 Days)",
      value: item.dose, oninput: (e) => {
        item.dose = e.target.value;
        // Any manual keystroke cancels the "suggested" state — the doctor
        // has taken ownership of the value.
        doseInp.classList.remove("rx-suggested");
        if (clearSuggestedBtn) clearSuggestedBtn.style.display = "none";
        refreshCalc();
      } },
      { lang: data.lang || state.lang || "en" });
    // Enter on dose advances to the NEXT medicine row's input — and adds
    // a fresh row if this is the last one. Lets a doctor blast through
    // 5 medicines without ever leaving the keyboard.
    doseInp.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      const myIdx = rxRowRefs.findIndex(r => r.item === item);
      let nextRef = myIdx >= 0 ? rxRowRefs[myIdx + 1] : null;
      if (!nextRef) {
        const built = addRxRow();
        nextRef = built && built.ref;
      }
      const nextInp = nextRef && nextRef.row && nextRef.row.querySelector(".autocomplete input");
      if (nextInp) {
        nextInp.focus();
        nextInp.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    });
    // Wrapper holds dose input + "× clear" chip (shown only for auto-suggested
    // doses). Lives inside the 3fr grid column so the chip doesn't shift layout.
    const doseWrap = ce("div", { class: "rx-dose-wrap" });
    clearSuggestedBtn = ce("button", {
      class: "rx-dose-clear",
      title: "Clear suggested dose",
      style: { display: "none" },
      onclick: (e) => {
        e.preventDefault();
        item.dose = ""; doseInp.value = "";
        doseInp.classList.remove("rx-suggested");
        clearSuggestedBtn.style.display = "none";
        doseInp.focus();
        refreshCalc();
      },
    }, "× clear");
    doseWrap.append(doseInp, clearSuggestedBtn);

    const removeBtn = ce("button", { class: "remove", title: "Remove",
      onclick: () => { row.remove(); onRemove(); }}, "×");
    row.append(medWrap, doseWrap, removeBtn);

    // ----- Allergy safety warning ------------------------------------
    // A patient-safety surface: if the typed medicine name contains any
    // keyword from the patient's recorded allergies, paint a loud red
    // banner under the row. Recomputed on every medicine name change.
    const allergyWarn = ce("div", { class: "rx-allergy-warn",
      style: { display: "none" }});
    row.appendChild(allergyWarn);
    function refreshAllergyCheck() {
      const match = findAllergyMatch(item.medicine || "");
      if (!match) {
        allergyWarn.style.display = "none";
        allergyWarn.innerHTML = "";
        return;
      }
      allergyWarn.innerHTML = "";
      allergyWarn.appendChild(ce("span", { class: "raw-icon" }, "⚠"));
      allergyWarn.appendChild(ce("span", { class: "raw-text" },
        ce("b", {}, "Allergy match: "),
        `patient is allergic to "${match}"`));
      allergyWarn.style.display = "flex";
    }
    medInp.addEventListener("input", refreshAllergyCheck);
    refreshAllergyCheck();

    // ----- Live dose-calc panel ---------------------------------------
    // Sits beneath the row. Shows the per-patient calculated dose with
    // its breakdown (mg/kg × kg ÷ mg/ml ≈ ml), warnings, and a 1-click
    // "Use" button. Recomputed on weight / age / medicine change.
    const calcPanel = ce("div", { class: "rx-calc" });
    row.appendChild(calcPanel);

    function findMedRef() {
      // Item already has a cached _medRef from pickMed/repeat/template.
      if (item._medRef) return item._medRef;
      // Fall back to looking up by name from the cache.
      if (item.medicine) {
        const m = (currentRxMedicineCache() || []).find(x => x.name === item.medicine);
        if (m) { item._medRef = m; return m; }
      }
      return null;
    }

    function refreshCalc() {
      calcPanel.innerHTML = "";
      const m = findMedRef();
      if (!m || !m.dose_rule) {
        // No rule attached → nothing to show. Keep panel empty to keep
        // the row visually quiet for medicines without a calculator.
        calcPanel.classList.remove("show");
        return;
      }
      const calc = calcDose(m.dose_rule, patientCtx.weightKg, patientCtx.ageMonths);
      calcPanel.classList.add("show");

      // 1. Successfully computed — show breakdown + Use button.
      if (calc && calc.computed && calc.text) {
        // Auto-translate the calc text when the prescription is BN.
        const calcText = bnFmtCalc(calc.text);
        const matchesTyped = ((item.dose || "").trim() === calcText.trim());
        const head = ce("span", { class: "rx-calc-head" + (matchesTyped ? " match" : "") },
          matchesTyped ? "✓ Matches calc" : "▸ Calc");
        const body = ce("span", { class: "rx-calc-body" },
          calcText + (calc.detail ? `  (${calc.detail})` : ""));
        calcPanel.append(head, body);
        if (!matchesTyped) {
          calcPanel.appendChild(ce("button", {
            class: "rx-calc-apply",
            title: "Use this calculated dose",
            onclick: (e) => {
              e.preventDefault();
              item.dose = calcText;
              doseInp.value = calcText;
              refreshCalc();
            },
          }, "Use"));
        }
        if (calc.warnings && calc.warnings.length) {
          calcPanel.appendChild(ce("span", { class: "rx-calc-warn" },
            "⚠ " + calc.warnings.join("; ")));
        }
        return;
      }

      // 2. Has a rule but missing patient data → coach the doctor about
      // exactly which vital is needed.
      const need = !patientCtx.weightKg && m.dose_rule.type === "weight"
        ? "weight"
        : (!patientCtx.ageMonths && m.dose_rule.type === "age"
            ? "age" : null);
      if (need) {
        calcPanel.append(
          ce("span", { class: "rx-calc-head dim" }, "▸ Calc"),
          ce("span", { class: "rx-calc-body dim" },
            `Enter patient ${need} above to auto-calculate this dose.`));
        return;
      }

      // 3. Rule is non-fixed but no result (e.g. no age slot matches) —
      // surface the warning so the doctor isn't left wondering why the
      // calculator stayed silent.
      if (calc && calc.warnings && calc.warnings.length) {
        calcPanel.append(
          ce("span", { class: "rx-calc-head warn" }, "▸ Calc"),
          ce("span", { class: "rx-calc-body dim" }, calc.warnings.join("; ")));
        return;
      }
      calcPanel.classList.remove("show");
    }

    // Initial paint (covers edit / repeat where a medicine is already set).
    refreshCalc();

    return { row, ref: { row, item, refreshCalc, refreshAllergyCheck } };
  }

  // Walk every row and re-run allergy checks. Called when the patient
  // changes (rebuildAllergyKeywords just updated the keyword list).
  function refreshAllAllergyChecks() {
    for (const ref of rxRowRefs) {
      try { ref.refreshAllergyCheck && ref.refreshAllergyCheck(); } catch {}
    }
  }

  function applyTemplate(t) {
    // Bump the usage counter regardless of which surface launched the
    // template (pinned chip OR the collapsible browse-all list). The
    // pinned-templates ranker reads this counter to float popular ones up
    // — without bumping here, the ranker would only learn from pinned
    // clicks, which is exactly the wrong signal.
    try {
      const counts = JSON.parse(localStorage.getItem("clinic.tplUseCounts") || "{}") || {};
      counts[String(t.id)] = (counts[String(t.id)] || 0) + 1;
      localStorage.setItem("clinic.tplUseCounts", JSON.stringify(counts));
    } catch {}
    // Append (don't overwrite) so multiple templates can be combined.
    // Pick the right language version of every field — falls back to EN
    // if BN is missing.
    const isBn = (data.lang || state.lang) === "bn";
    const xlate = (en, bn) => isBn ? (bn || en) : en;
    const fill = (k, v) => {
      if (!v) return;
      const cur = data[k] || "";
      const sep = cur && !cur.endsWith("\n") ? "\n" : "";
      data[k] = cur ? (cur + sep + v) : v;
      if (noteEls[k]) noteEls[k].value = data[k];
    };
    fill("chief_complaints", xlate(t.chief_complaints, t.chief_complaints_bn));
    fill("diagnosis",        xlate(t.diagnosis,        t.diagnosis_bn));
    fill("investigations",   xlate(t.investigations,   t.investigations_bn));
    fill("advice",           xlate(t.advice,           t.advice_bn));

    // Items_bn carries the same medicines with translated doses; pick by
    // language.
    const itemsSrc = isBn ? (t.items_bn && t.items_bn.length ? t.items_bn : t.items)
                          : t.items;
    let calcAppliedCount = 0;
    for (const it of (itemsSrc || [])) {
      const m = state.medCache.find(x => x.name === it.medicine);
      // If the medicine has a calculator AND we have the patient's
      // context, prefer the calculated dose over the template's literal
      // dose. Templates carry generic doses; the calculated one is
      // tailored to this patient and that's almost always what the
      // doctor wants. We still keep the template dose as a fallback.
      let chosenDose = it.dose || "";
      let medRef = m || null;
      if (m && m.dose_rule) {
        const c = calcDose(m.dose_rule, patientCtx.weightKg, patientCtx.ageMonths);
        if (c && c.computed && c.text) {
          chosenDose = bnFmtCalc(c.text);
          calcAppliedCount += 1;
        }
      }
      // Final fallback to language-aware default dose if still empty.
      if (!chosenDose && m) {
        chosenDose = (isBn ? (m.default_dose_bn || m.default_dose) : m.default_dose) || "";
      }
      addRxRow({
        medicine: it.medicine, form: m?.form || "", strength: m?.strength || "",
        dose: chosenDose,
        _medRef: medRef,
      });
    }
    toast(
      calcAppliedCount > 0
        ? `Applied: ${t.name}  ·  ${calcAppliedCount} dose${calcAppliedCount === 1 ? "" : "s"} auto-calculated`
        : `Applied: ${t.name}`,
      "success");
    // Refresh in case patient context arrived after the rows were built.
    if (typeof refreshAllCalcs === "function") setTimeout(refreshAllCalcs, 0);
  }

  // Default empty row in create mode
  if (!isEdit) addRxRow();
  else for (const it of data.items) {
    const built = buildRxRow(it, () => {
      data.items = data.items.filter(x => x !== it);
      const i = rxRowRefs.findIndex(r => r.item === it);
      if (i >= 0) rxRowRefs.splice(i, 1);
    });
    rxRowRefs.push(built.ref);
    rxList.appendChild(built.row);
  }

  // (Attachments feature deferred — will return in a later release.)

  // ---------------- Save bar ----------------
  // Status is recomputed live (see refreshSaveStatus) so the doctor knows
  // at a glance whether the visit is ready or what's still missing —
  // without needing to scroll the form.
  const saveBar = ce("div", { class: "save-bar" });
  const saveInfo = ce("div", { class: "info" });
  const saveStatusDot = ce("span", { class: "save-status-dot" });
  const saveStatusText = ce("span", { class: "save-status-text" });
  const saveHint = ce("span", { class: "save-hint" });
  saveInfo.append(saveStatusDot, saveStatusText, saveHint);
  saveBar.appendChild(saveInfo);
  saveBar.appendChild(ce("button", { class: "btn ghost", onclick: () => cancelEdit() }, "Cancel"));
  saveBar.appendChild(ce("button", { class: "btn secondary",
    onclick: () => save("none") }, Icon("save"), "Save"));
  // "Save & Next" is OPD-mode: save the Rx and immediately jump back to a
  // blank New Visit. Hidden in edit mode (you can't "edit & next" — the
  // doctor is fixing one specific prescription). The Save & Print button
  // remains primary for the typical flow.
  if (!isEdit) {
    saveBar.appendChild(ce("button", { class: "btn secondary",
      title: "Save this prescription and start a fresh visit (no print)",
      onclick: () => save("next") }, Icon("plus"), "Save & Next"));
  }
  saveBar.appendChild(ce("button", { class: "btn primary",
    onclick: () => save("print") }, Icon("print"), "Save & Print"));
  nvMain.appendChild(saveBar);

  // Recompute the save bar's status pill from current `data` state.
  // Visible status > "(saving with these caveats…)" because:
  //   • A doctor scanning the page wants instant readiness feedback.
  //   • Listing what's *missing* is more useful than listing what's done —
  //     a quick visit can save with just patient + medicines.
  // Returns truthiness used by save() if we ever want hard-blocking later.
  function refreshSaveStatus() {
    const filledMeds = (data.items || []).filter(it =>
      (it.medicine || "").trim() && (it.dose || "").trim()).length;
    const missing = [];
    if (!data.patient_id) missing.push("patient");
    if (!filledMeds && !(data.diagnosis || "").trim() && !(data.advice || "").trim()) {
      missing.push("medicines, diagnosis, or advice");
    }
    const ready = !missing.length;

    saveStatusDot.classList.toggle("ready", ready);
    saveStatusDot.classList.toggle("warn", !ready);

    if (isEdit) {
      saveStatusText.textContent = `Editing ${preset.rx_number}`;
    } else if (!ready) {
      saveStatusText.textContent = `Missing ${missing.join(", ")}`;
    } else {
      const bits = [];
      bits.push(`${filledMeds} medicine${filledMeds === 1 ? "" : "s"}`);
      if ((data.diagnosis || "").trim()) bits.push("diagnosis set");
      saveStatusText.textContent = `Ready · ${bits.join(" · ")}`;
    }

    saveHint.textContent = shortcut(
      "  ⌘S save · ⌘P save & print · ⌘⇧↵ save & next · / focus medicines",
      "  Ctrl+S save · Ctrl+P save & print · Ctrl+Shift+↵ save & next · / focus medicines",
    );
    return ready;
  }
  refreshSaveStatus();

  function cancelEdit() {
    navigate({
      view: (isEdit || isRepeat) ? (isEdit ? "prescriptions" : "patients") : "dashboard",
      editingRxId: null, repeatFromRxId: null, selectedPatientId: null,
    });
  }

  async function save(action) {
    if (!data.patient_id) { toast("Please pick or create a patient first", "error"); return; }
    data.items = data.items.filter(x => (x.medicine || "").trim() && (x.dose || "").trim());
    try {
      let rx;
      if (isEdit) {
        rx = await api(`/api/prescriptions/${state.editingRxId}`, { method: "PUT", body: data });
        toast(`Updated ${rx.rx_number}`, "success");
      } else {
        // Both fresh-new AND repeat go through POST (repeat creates a NEW Rx number)
        rx = await api("/api/prescriptions", { method: "POST", body: data });
        toast(`Saved ${rx.rx_number}`, "success");
      }
      if (action === "print" || action === "next_print") {
        window.open(`/print/${rx.id}`, "_blank");
      }
      // Successful save → the draft has been promoted to a real
      // prescription, so clear it. Only meaningful for fresh-new Rxs;
      // edit/repeat already skip the draft cache, but clearing here is
      // safe and idempotent.
      clearNewVisitDraft();
      if (window.__draftAutoSaveTimer) {
        clearInterval(window.__draftAutoSaveTimer);
        window.__draftAutoSaveTimer = null;
      }
      // OPD ergonomics: "next" actions stay on the New Visit page with a
      // freshly-reset form so the doctor can start the next patient
      // without navigating. Other actions go back to the dashboard.
      const nextView = (action === "next" || action === "next_print")
        ? "new_visit" : "dashboard";
      navigate({ view: nextView, editingRxId: null, repeatFromRxId: null,
        selectedPatientId: null });
    } catch (e) { toast(e.message, "error"); }
  }

  // ---------------- Keyboard shortcuts (⌘S save, ⌘P save & print, Esc cancel) ----
  // Attached at the document level so they work no matter where focus is.
  // `/` (when not already typing) jumps focus to the first empty medicine
  // input — and creates one if every row is full. Matches the muscle
  // memory doctors build using ⌘K everywhere else in the app.
  const keyHandler = (e) => {
    if (state.view !== "new_visit") return;
    const meta = e.metaKey || e.ctrlKey;
    if (meta && (e.key === "s" || e.key === "S")) {
      e.preventDefault(); save("none");
    } else if (meta && (e.key === "p" || e.key === "P")) {
      e.preventDefault(); save("print");
    } else if (meta && e.shiftKey && e.key === "Enter") {
      // ⌘⇧↵ — save and immediately start the next visit (OPD mode).
      e.preventDefault(); save("next");
    } else if (meta && e.key === "Enter") {
      e.preventDefault(); save("none");
    } else if (e.key === "Escape" && !document.querySelector(".modal-backdrop")) {
      // Esc only cancels when no modal is open (modals already handle their own Esc)
      e.preventDefault();
      // Safety: if the doctor has typed anything, prompt before nuking
      // it. An empty form Esc still cancels straight away — no nag.
      const hasContent = (data.items || []).some(it =>
        (it.medicine || "").trim() || (it.dose || "").trim())
        || (data.diagnosis || "").trim()
        || (data.chief_complaints || "").trim()
        || (data.history || "").trim()
        || (data.examination || "").trim()
        || (data.investigations || "").trim()
        || (data.advice || "").trim()
        || (data.weight || "").trim();
      if (!hasContent) { cancelEdit(); return; }
      confirmDialog({
        title: "Discard this visit?",
        message: "You've started typing this prescription. Cancelling will lose it. The auto-saved draft is also cleared.",
        confirmLabel: "Discard",
        cancelLabel: "Keep working",
        danger: true,
      }).then(ok => { if (ok) cancelEdit(); });
    } else if (e.key === "/" && !meta && !e.altKey) {
      // Skip when the user is mid-typing — they probably mean a literal slash.
      const t = e.target;
      const tag = (t && t.tagName) || "";
      const editable = tag === "INPUT" || tag === "TEXTAREA"
        || (t && t.isContentEditable);
      if (editable) return;
      e.preventDefault();
      // Find the first empty medicine row's input. If none exists, append
      // an empty row first so the shortcut is reliable.
      let target = rxList.querySelector(".rx-row .autocomplete input");
      const inputs = rxList.querySelectorAll(".rx-row .autocomplete input");
      target = Array.from(inputs).find(inp => !inp.value.trim()) || target;
      if (!target) {
        addRxRow();
        target = rxList.querySelector(".rx-row:last-child .autocomplete input");
      }
      if (target) {
        target.focus();
        target.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    }
  };
  // Remove any prior handler before attaching a new one (we re-render frequently)
  if (window.__rxKeyHandler) document.removeEventListener("keydown", window.__rxKeyHandler);
  window.__rxKeyHandler = keyHandler;
  document.addEventListener("keydown", keyHandler);

  // Smart initial focus — when the doctor lands on this page with a
  // patient already chosen (draft restore, repeat, edit), the next thing
  // they reach for is the scale. Focus the Weight input so they can just
  // start typing. Skipped when the patient picker is still showing.
  if (data.patient_id) {
    const wInp = weightField && weightField.querySelector("input");
    if (wInp && document.activeElement === document.body) {
      setTimeout(() => { try { wInp.focus(); wInp.select && wInp.select(); } catch {} }, 30);
    }
  }
}

// ============================================================================
// New Visit 2 — WYSIWYG editor (the editor IS the print preview).
// Implementation lives in static/new_visit_2.js to keep this file lean.
// That script attaches `window.renderNewVisit2` at load time, which the view
// dispatch (case "new_visit_2") above calls.
// ============================================================================

// ----------------------------------------------------------------------------
// Snippets — picker + saver
// ----------------------------------------------------------------------------
const SNIPPET_FIELD_LABELS = {
  chief_complaints: "Chief Complaints",
  history: "History",
  examination: "Examination",
  diagnosis: "Diagnosis",
  investigations: "Investigations",
  advice: "Advice",
};

// Map snippet field → corresponding template column. Used when offering the
// doctor "snippets from templates" automatically.
const SNIPPET_FIELD_TO_TEMPLATE_KEY = {
  chief_complaints: "chief_complaints",
  diagnosis:        "diagnosis",
  investigations:   "investigations",
  advice:           "advice",
};

async function openSnippetPicker(field, onPick) {
  // Apple-style picker: search at top, scannable two-line rows, full row is
  // the click target, hairlines instead of cards. ⏎ inserts the highlighted
  // row, Esc cancels.
  const saved = await api(`/api/snippets?field=${field}`);
  const tplKey = SNIPPET_FIELD_TO_TEMPLATE_KEY[field];
  // Pick the right language version of each snippet field. Saved snippets
  // store title/body in English and title_bn/body_bn separately. Templates
  // store *_bn parallel fields. When BN content is missing for a row we
  // fall back to the EN version so the picker never shows a blank entry.
  const isBn = state.lang === "bn";
  const pick = (en, bn) => (isBn && bn ? bn : en);
  const tplDerived = (state.templates || [])
    .filter(t => {
      if (!tplKey) return false;
      const en = (t[tplKey] || "").trim();
      const bn = (t[tplKey + "_bn"] || "").trim();
      return (isBn ? (bn || en) : en);
    })
    .map(t => ({
      kind: "template",
      title: t.name,
      category: t.category || "",
      // Defensive `|| ""` — guards against templates that have neither
      // EN nor BN populated for this field (rare but happens for sparse
      // rows like history / examination).
      body: (pick(t[tplKey], t[tplKey + "_bn"]) || "").trim(),
    }));
  const savedItems = saved.map(s => ({
    kind: "saved",
    id: s.id,
    title: pick(s.title, s.title_bn) || "",
    use_count: s.use_count,
    body:  pick(s.body,  s.body_bn)  || "",
  }));

  // Build a single combined list to drive the body. A `group` field controls
  // section headers and styling.
  const items = [
    ...savedItems.map(x => ({ ...x, group: "saved" })),
    ...tplDerived.map(x => ({ ...x, group: "template" })),
  ];

  const body = ce("div", { class: "snippet-picker" });

  // --- Search box ---
  const searchWrap = ce("div", { class: "snippet-picker-search" });
  const searchInp = ce("input", {
    placeholder: `Search ${SNIPPET_FIELD_LABELS[field].toLowerCase()} snippets…`,
    autocomplete: "off",
  });
  searchWrap.appendChild(searchInp);
  body.appendChild(searchWrap);

  // --- List container (gets repainted on filter input) ---
  const listWrap = ce("div", { class: "snippet-picker-list" });
  body.appendChild(listWrap);

  let visible = []; // currently-rendered items (post-filter)
  let activeIdx = 0;

  function pickItem(it) {
    if (it.kind === "saved") {
      // bump use count fire-and-forget
      api(`/api/snippets/${it.id}/use`, { method: "POST" }).catch(() => {});
    }
    onPick(it.body);
    document.querySelector(".modal-backdrop")?.remove();
  }

  async function deleteSaved(it) {
    if (!(await confirmDialog({
      title: "Delete snippet?",
      message: "Remove this snippet from your saved library? This cannot be undone.",
      confirmLabel: "Delete",
      danger: true,
    }))) return;
    await api(`/api/snippets/${it.id}`, { method: "DELETE" });
    document.querySelector(".modal-backdrop")?.remove();
    openSnippetPicker(field, onPick);
  }

  function paint(filter = "") {
    listWrap.innerHTML = "";
    const f = filter.trim().toLowerCase();
    visible = !f ? items : items.filter(it =>
      (it.title + " " + (it.body || "") + " " + (it.category || ""))
        .toLowerCase().includes(f));
    activeIdx = visible.length ? 0 : -1;

    if (!visible.length) {
      listWrap.appendChild(ce("div", { class: "snippet-picker-empty" },
        items.length
          ? "No snippets match that search."
          : "No snippets for this field yet. Save one or add it to a template."));
      return;
    }

    // Group consecutive items by their group (saved → template), with a
    // small header before each group transition.
    let lastGroup = null;
    visible.forEach((it, i) => {
      if (it.group !== lastGroup) {
        listWrap.appendChild(ce("div", { class: "snippet-picker-section" },
          it.group === "saved" ? "Saved" : "From templates"));
        lastGroup = it.group;
      }
      const row = ce("div", {
        class: "snippet-row" + (i === activeIdx ? " active" : ""),
        onclick: () => pickItem(it),
      });
      const main = ce("div", { class: "snippet-row-main" });
      main.appendChild(ce("div", { class: "snippet-row-title" }, it.title));
      // First-line preview, ellipsised at one line
      main.appendChild(ce("div", { class: "snippet-row-preview" },
        (it.body || "").replace(/\s+/g, " ").trim()));
      row.appendChild(main);

      // Right-side metadata
      const right = ce("div", { class: "snippet-row-meta" });
      if (it.kind === "saved") {
        if (it.use_count) {
          right.appendChild(ce("span", { class: "muted snippet-row-count" },
            `Used ${it.use_count}×`));
        }
        right.appendChild(ce("button", {
          class: "snippet-row-del", title: "Delete this snippet",
          onclick: (e) => { e.stopPropagation(); deleteSaved(it); },
        }, "×"));
      } else if (it.category) {
        right.appendChild(ce("span", { class: "badge" }, it.category));
      }
      row.appendChild(right);
      listWrap.appendChild(row);
    });
  }

  function highlight(idx) {
    activeIdx = Math.max(0, Math.min(idx, visible.length - 1));
    Array.from(listWrap.querySelectorAll(".snippet-row"))
      .forEach((el, i) => el.classList.toggle("active", i === activeIdx));
    // Scroll active into view
    const active = listWrap.querySelector(".snippet-row.active");
    if (active) active.scrollIntoView({ block: "nearest" });
  }

  searchInp.addEventListener("input", () => paint(searchInp.value));
  searchInp.addEventListener("keydown", (e) => {
    if (!visible.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); highlight(activeIdx + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); highlight(activeIdx - 1); }
    else if (e.key === "Enter") { e.preventDefault(); pickItem(visible[activeIdx]); }
  });

  paint();
  // Focus search shortly after the modal mounts so it's ready to type.
  setTimeout(() => searchInp.focus(), 60);

  openModal({ title: `${SNIPPET_FIELD_LABELS[field]} snippets`, body });
}

function openSnippetSave(field, currentText) {
  const isBn = state.lang === "bn";
  const langTag = isBn ? " (বাংলা)" : "";
  const body = ce("div");
  body.appendChild(ce("p", { class: "muted text-sm mb-3" },
    isBn
      ? `Saving a Bengali snippet for '${SNIPPET_FIELD_LABELS[field]}'.`
      : `Save the current text in '${SNIPPET_FIELD_LABELS[field]}' as a reusable snippet.`));

  const titleField = ce("div", { class: "field mb-3" },
    ce("label", {}, "Title (short label)" + langTag));
  const titleInp = isBn
    ? bnInput("input", { placeholder: "e.g. সাধারণ জ্বরের পরামর্শ" }, { lang: "bn" })
    : ce("input", { placeholder: "e.g. Standard fever advice" });
  titleField.appendChild(titleInp);

  const textField = ce("div", { class: "field" },
    ce("label", {}, "Body" + langTag));
  const textArea = isBn
    ? bnInput("textarea",
        { value: currentText, style: { minHeight: "140px" } }, { lang: "bn" })
    : ce("textarea", { value: currentText, style: { minHeight: "140px" } });
  textField.appendChild(textArea);

  body.append(titleField, textField);

  openModal({
    title: `Save snippet — ${SNIPPET_FIELD_LABELS[field]}`, body,
    primary: { label: "Save snippet", onclick: async (close) => {
      const title = titleInp.value.trim();
      const text  = textArea.value.trim();
      if (!title) { toast("Title required", "error"); return; }
      if (!text)  { toast("Snippet body cannot be empty", "error"); return; }
      // Save in the column matching the active toggle. The other column
      // is left empty — the picker falls back gracefully.
      const payload = { field };
      if (isBn) {
        payload.title = title; payload.body = text;
        payload.title_bn = title; payload.body_bn = text;
        payload.lang = "bn";
      } else {
        payload.title = title; payload.body = text;
        payload.lang = "en";
      }
      try {
        await api("/api/snippets", { method: "POST", body: payload });
        toast("Snippet saved", "success");
        close();
      } catch (e) { toast(e.message, "error"); }
    }},
  });
}

// Standalone "create snippet" — same as openSnippetSave but with a field
// dropdown so the doctor can pick which note column the snippet belongs to.
// Used by the Snippets tab "+ New snippet" action.
function openSnippetNew(defaultField) {
  const FIELDS = [
    "chief_complaints", "history", "examination",
    "diagnosis", "investigations", "advice",
  ];

  const body = ce("div");
  body.appendChild(ce("p", { class: "muted text-sm mb-3" },
    "Save reusable text for any clinical-note field. Pick which field, " +
    "give it a short title, then the body."));

  const fieldField = ce("div", { class: "field mb-3" },
    ce("label", {}, "Field"));
  const fieldSel = ce("select");
  for (const f of FIELDS) {
    fieldSel.appendChild(ce("option", { value: f }, SNIPPET_FIELD_LABELS[f]));
  }
  fieldSel.value = defaultField || "chief_complaints";
  fieldField.appendChild(fieldSel);

  const isBn = state.lang === "bn";
  const langTag = isBn ? " (বাংলা)" : "";

  const titleField = ce("div", { class: "field mb-3" },
    ce("label", {}, "Title (short label)" + langTag));
  const titleInp = isBn
    ? bnInput("input", { placeholder: "e.g. সাধারণ জ্বরের পরামর্শ" }, { lang: "bn" })
    : ce("input", { placeholder: "e.g. Standard fever advice" });
  titleField.appendChild(titleInp);

  const textField = ce("div", { class: "field" },
    ce("label", {}, "Body" + langTag));
  const textArea = isBn
    ? bnInput("textarea", {
        placeholder: "এই স্নিপেট বেছে নিলে যে লেখা ঢুকবে।",
        style: { minHeight: "160px" } }, { lang: "bn" })
    : ce("textarea", {
        placeholder: "The text to insert when this snippet is selected.",
        style: { minHeight: "160px" } });
  textField.appendChild(textArea);

  body.append(fieldField, titleField, textField);

  openModal({
    title: "New snippet", body,
    primary: { label: "Save snippet", onclick: async (close) => {
      const field = fieldSel.value;
      const title = titleInp.value.trim();
      const text  = textArea.value.trim();
      if (!title) { toast("Title required", "error"); return; }
      if (!text)  { toast("Snippet body cannot be empty", "error"); return; }
      try {
        // Save in the column matching the active toggle. Mirror the
        // text into the matching column so the snippet picker shows it
        // regardless of the doctor's current toggle state.
        const payload = { field, title, body: text, lang: isBn ? "bn" : "en" };
        if (isBn) { payload.title_bn = title; payload.body_bn = text; }
        await api("/api/snippets", { method: "POST", body: payload });
        toast("Snippet saved", "success");
        // Switch to the tab matching the new snippet's field so the user
        // sees what they just created.
        state.snippetActiveField = field;
        close();
        renderApp();
      } catch (e) { toast(e.message, "error"); }
    }},
  });
}

// ----------------------------------------------------------------------------
// Snippets management page
// ----------------------------------------------------------------------------
async function renderSnippets(main) {
  topbar(main, "Snippets",
    "Reusable text for clinical-note fields. Saved snippets sit alongside " +
    "snippets auto-derived from your condition templates.", [
    ce("button", { class: "btn primary",
      onclick: () => openSnippetNew(state.snippetActiveField || "chief_complaints") },
      Icon("plus"), "New snippet"),
  ]);

  const list = await api("/api/snippets");
  const isBn = state.lang === "bn";
  const pickL = (en, bn) => (isBn ? (bn || en) : en);

  // Field order matches the New Visit form so tabs read top-down naturally.
  const FIELD_ORDER = [
    "chief_complaints", "history", "examination",
    "diagnosis", "investigations", "advice",
  ];

  // Manual snippets — group by field. Each row carries title/body in the
  // language matching the active toggle (parallel _bn columns).
  const manualByField = {};
  for (const s of list) {
    (manualByField[s.field] = manualByField[s.field] || []).push({
      ...s,
      title: pickL(s.title, s.title_bn),
      body:  pickL(s.body,  s.body_bn),
    });
  }

  // Template-derived "virtual" snippets — built from state.templates.
  // Pull the matching language's text for each field. Guard against
  // both EN and BN being undefined (happens for fields like `history`
  // / `examination` that some templates don't populate at all) — the
  // unguarded `.trim()` was crashing the whole page.
  const tplByField = {};
  for (const t of (state.templates || [])) {
    for (const f of FIELD_ORDER) {
      const body = (pickL(t[f], t[f + "_bn"]) || "").trim();
      if (!body) continue;
      (tplByField[f] = tplByField[f] || []).push({
        title: t.name, category: t.category || "", body,
      });
    }
  }

  if (!list.length && !Object.keys(tplByField).length) {
    main.appendChild(ce("div", { class: "empty card" },
      ce("div", { class: "empty-title" }, "No snippets yet"),
      "Save a snippet from any clinical-note field, or create a template — " +
      "both will appear here."));
    return;
  }

  // ---- Tab bar ----
  // Remember the active tab between renders within a session so you don't
  // get bounced back to "Chief Complaints" every time you delete a snippet.
  if (!state.snippetActiveField) state.snippetActiveField = "chief_complaints";

  const tabBar = ce("div", { class: "tabs mb-4" });
  for (const field of FIELD_ORDER) {
    const manualN = (manualByField[field] || []).length;
    const tplN    = (tplByField[field] || []).length;
    const total   = manualN + tplN;
    const isActive = state.snippetActiveField === field;
    tabBar.appendChild(ce("button", {
      class: "tab" + (isActive ? " active" : ""),
      onclick: () => {
        state.snippetActiveField = field;
        // Re-render this view in place; we don't need to refetch.
        renderApp();
      },
    },
      SNIPPET_FIELD_LABELS[field] || field,
      total ? ce("span", { class: "tab-count" }, total) : null,
    ));
  }
  main.appendChild(tabBar);

  // ---- Body of the active tab ----
  const field = state.snippetActiveField;
  const manual = manualByField[field] || [];
  const tpl = tplByField[field] || [];

  if (!manual.length && !tpl.length) {
    main.appendChild(ce("div", { class: "empty card" },
      ce("div", { class: "empty-title" },
        `No snippets for ${SNIPPET_FIELD_LABELS[field]}`),
      "Save one from a prescription's field, or add this text to a template."));
    return;
  }

  // 1. Manually saved snippets (editable / deletable)
  if (manual.length) {
    const card = ce("div", { class: "card mb-4" });
    card.appendChild(ce("div", { class: "card-head" },
      ce("h2", {}, "Your saved snippets"),
      ce("span", { class: "badge" }, `${manual.length}`),
    ));
    for (const s of manual) {
      const item = ce("div", { class: "card",
        style: { padding: "12px 14px", marginBottom: "8px",
                 background: "var(--panel-soft)", boxShadow: "none" } });
      item.appendChild(ce("div", { class: "row" },
        ce("div", { class: "bold" }, s.title),
        ce("div", { class: "spacer" }),
        ce("span", { class: "muted text-sm" }, `Used ${s.use_count}×`),
        ce("button", { class: "btn ghost sm", onclick: async () => {
          if (!(await confirmDialog({
            title: "Delete snippet?",
            message: `Remove "${s.title}" from your saved snippets? This cannot be undone.`,
            confirmLabel: "Delete",
            danger: true,
          }))) return;
          await api(`/api/snippets/${s.id}`, { method: "DELETE" });
          renderApp();
        }}, "Delete"),
      ));
      item.appendChild(ce("div", { class: "muted text-sm mt-2",
        style: { whiteSpace: "pre-wrap" } }, s.body));
      card.appendChild(item);
    }
    main.appendChild(card);
  }

  // 2. Template-derived snippets (read-only — edit the template instead)
  if (tpl.length) {
    const card = ce("div", { class: "card mb-4" });
    card.appendChild(ce("div", { class: "card-head" },
      ce("h2", {}, "From your templates"),
      ce("span", { class: "badge" }, `${tpl.length}`),
    ));
    for (const s of tpl) {
      const item = ce("div", { class: "card",
        style: { padding: "12px 14px", marginBottom: "8px",
                 background: "var(--paper-deep)", boxShadow: "none",
                 borderColor: "var(--rule-soft)",
                 borderLeft: "2px solid var(--teal)" } });
      item.appendChild(ce("div", { class: "row" },
        ce("div", { class: "bold" }, s.title),
        ce("div", { class: "spacer" }),
        s.category ? ce("span", { class: "badge" }, s.category) : null,
        ce("button", { class: "btn ghost sm",
          title: "Open the template that owns this text",
          onclick: () => {
            const t = (state.templates || []).find(x => x.name === s.title);
            if (t) openTemplateForm(t);
          }}, "Edit template"),
      ));
      item.appendChild(ce("div", { class: "muted text-sm mt-2",
        style: { whiteSpace: "pre-wrap" } }, s.body));
      card.appendChild(item);
    }
    main.appendChild(card);
  }
}

// ----------------------------------------------------------------------------
// Prescriptions list — with month-view calendar
// ----------------------------------------------------------------------------
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
                     "July", "August", "September", "October", "November", "December"];
const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

async function renderPrescriptions(main) {
  topbar(main, "Prescriptions", "Browse by day, or search across all", [], { hideLangToggle: true });

  const today = new Date();
  // currentSelected starts as today; cursor is the month being viewed
  let selectedISO = todayISO();
  let cursor = { year: today.getFullYear(), month: today.getMonth() + 1 };

  // ---------------- Cross-prescription search ----------------
  // Searches every prescription by patient name, diagnosis, complaints,
  // any medicine name (substring on items_json), or Rx number. When the
  // search box has text, the calendar hides and a flat results list
  // takes over. Empty query restores the calendar view.
  const searchCard = ce("div", { class: "search mb-3" });
  const searchInput = ce("input", {
    placeholder: "Search by patient, diagnosis, medicine, or Rx number…",
    autocomplete: "off",
    id: "rxSearch",
  });
  searchCard.appendChild(searchInput);
  main.appendChild(searchCard);

  // ---------------- Calendar ----------------
  const calCard = ce("div", { class: "cal" });
  const calHead = ce("div", { class: "cal-head" });

  // Quick-jump month / year selects so you don't click 12 times to go back a year.
  const monthSel = ce("select", { class: "cal-jump",
    onchange: () => { cursor.month = parseInt(monthSel.value, 10); paintCalendar(); }});
  for (let i = 0; i < 12; i++) {
    monthSel.appendChild(ce("option", { value: String(i + 1) }, MONTH_NAMES[i]));
  }
  const yearSel = ce("select", { class: "cal-jump",
    onchange: () => { cursor.year = parseInt(yearSel.value, 10); paintCalendar(); }});
  // Year range: current year ± 50 (covers everything from old patients to upcoming)
  const thisYear = new Date().getFullYear();
  for (let y = thisYear - 50; y <= thisYear + 5; y++) {
    yearSel.appendChild(ce("option", { value: String(y) }, String(y)));
  }
  const monthYearGroup = ce("div", { class: "cal-jump-group" }, monthSel, yearSel);

  const prevBtn = ce("button", { class: "nav-btn", title: "Previous month",
    onclick: () => { cursor = stepMonth(cursor, -1); paintCalendar(); }},
    iconChevron("left"));
  const nextBtn = ce("button", { class: "nav-btn", title: "Next month",
    onclick: () => { cursor = stepMonth(cursor, +1); paintCalendar(); }},
    iconChevron("right"));
  const todayBtn = ce("button", { class: "today-btn",
    onclick: () => {
      cursor = { year: today.getFullYear(), month: today.getMonth() + 1 };
      selectedISO = todayISO();
      paintCalendar(); refresh();
    }}, "Today");
  calHead.append(prevBtn, monthYearGroup, ce("div", { class: "spacer" }), todayBtn, nextBtn);
  calCard.appendChild(calHead);

  const weekdays = ce("div", { class: "cal-weekdays" });
  for (const d of WEEKDAY_NAMES) weekdays.appendChild(ce("div", {}, d));
  calCard.appendChild(weekdays);

  const calGrid = ce("div", { class: "cal-grid" });
  calCard.appendChild(calGrid);
  main.appendChild(calCard);

  // ---------------- List for selected day ----------------
  const dayHeading = ce("h2", { style: { marginBottom: "10px" } });
  main.appendChild(dayHeading);

  const listWrap = ce("div");
  main.appendChild(listWrap);

  // ---------- helpers ----------
  function stepMonth({year, month}, delta) {
    let m = month + delta;
    let y = year;
    while (m < 1) { m += 12; y -= 1; }
    while (m > 12) { m -= 12; y += 1; }
    return { year: y, month: m };
  }

  function iconChevron(dir) {
    const wrap = ce("span", { class: "icon" });
    const d = dir === "left" ? "M15 18 9 12l6-6" : "M9 6l6 6-6 6";
    wrap.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
    return wrap;
  }

  function fmtSelectedHeading(iso) {
    const d = new Date(iso + "T12:00:00");
    return d.toLocaleDateString(undefined, {
      weekday: "long", year: "numeric", month: "long", day: "numeric",
    });
  }

  async function paintCalendar() {
    monthSel.value = String(cursor.month);
    yearSel.value = String(cursor.year);
    calGrid.innerHTML = "";

    const counts = (await api(`/api/prescriptions/by_month?year=${cursor.year}&month=${cursor.month}`)).counts || {};
    const firstDow = new Date(cursor.year, cursor.month - 1, 1).getDay(); // 0 = Sun
    const daysInMonth = new Date(cursor.year, cursor.month, 0).getDate();
    const prevMonthDays = new Date(cursor.year, cursor.month - 1, 0).getDate();
    const todayISOStr = todayISO();

    // Leading days from previous month
    for (let i = firstDow - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      calGrid.appendChild(ce("div", { class: "cal-day muted" },
        ce("div", { class: "num" }, String(d))));
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${cursor.year}-${String(cursor.month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const dow = new Date(cursor.year, cursor.month - 1, d).getDay();
      const c = counts[iso] || 0;
      const classes = ["cal-day"];
      if (iso === todayISOStr) classes.push("today");
      if (iso === selectedISO) classes.push("selected");
      if (c > 0) classes.push("has-rx");
      if (dow === 0 || dow === 6) classes.push("weekend");
      const cell = ce("div", { class: classes.join(" "),
        onclick: () => { selectedISO = iso; paintCalendar(); refresh(); }},
        ce("div", { class: "num" }, String(d)));
      if (c > 0) {
        cell.appendChild(ce("div", { class: "count" },
          c === 1 ? "1 visit" : `${c} visits`));
      }
      calGrid.appendChild(cell);
    }

    // Trailing days to fill the last row
    const totalCells = firstDow + daysInMonth;
    const trailing = (7 - (totalCells % 7)) % 7;
    for (let d = 1; d <= trailing; d++) {
      calGrid.appendChild(ce("div", { class: "cal-day muted" },
        ce("div", { class: "num" }, String(d))));
    }
  }

  async function refresh() {
    listWrap.innerHTML = "";
    // Search mode: query takes precedence over the calendar's date pick.
    // Calendar stays visible (the doctor can still click a date) but the
    // result list reflects the search hits across the whole history.
    const q = (searchInput.value || "").trim();
    const isSearch = q.length > 0;
    if (isSearch) {
      dayHeading.textContent = `Results for "${q}"`;
    } else {
      dayHeading.textContent = fmtSelectedHeading(selectedISO);
    }
    const list = await api(isSearch
      ? `/api/prescriptions?q=${encodeURIComponent(q)}`
      : `/api/prescriptions?date=${selectedISO}`);
    if (!list.length) {
      listWrap.appendChild(ce("div", { class: "empty card" },
        ce("div", { class: "empty-title" },
          isSearch ? "No prescriptions match" : "No prescriptions on this day"),
        isSearch
          ? "Try a different name, medicine, diagnosis, or Rx number."
          : "Pick another day from the calendar above."));
      return;
    }
    const tbl = ce("table", { class: "tbl" });
    tbl.appendChild(ce("thead", {}, ce("tr", {},
      isSearch ? ce("th", {}, "Date") : null,
      ce("th", {}, "Rx no."), ce("th", {}, "Patient"),
      ce("th", {}, "Diagnosis"), ce("th", {}, "Medicines"),
      ce("th", { class: "right" }, ""),
    )));
    const tb = ce("tbody");
    for (const r of list) {
      const meds = r.items.slice(0, 3).map(i => i.medicine).join(", ") + (r.items.length > 3 ? ", …" : "");
      tb.appendChild(ce("tr", {},
        isSearch ? ce("td", { class: "muted text-sm" }, fmtDate(r.visit_date)) : null,
        ce("td", { class: "muted" }, r.rx_number),
        ce("td", { class: "bold" },
          ce("a", { href: "javascript:void(0)",
            class: "patient-link",
            onclick: (e) => { e.preventDefault(); e.stopPropagation();
                              openPatientDetail(r.patient_id); }},
            r.patient_name)),
        ce("td", {}, r.diagnosis || "—"),
        ce("td", { class: "muted text-sm" }, meds),
        ce("td", { class: "right" }, ce("span", { class: "actions" },
          ce("button", { class: "btn sm secondary",
            onclick: () => window.open(`/print/${r.id}`, "_blank") }, "Open"),
          ce("button", { class: "btn sm primary", onclick: () =>
            navigate({ view: "new_visit", editingRxId: r.id })
          }, Icon("edit", 12), "Edit"),
          ce("button", { class: "btn sm danger", onclick: async () => {
            if (!(await confirmDialog({
              title: "Delete prescription?",
              message: `This permanently removes prescription ${r.rx_number} for ${r.patient_name}. This cannot be undone.`,
              confirmLabel: "Delete",
              danger: true,
            }))) return;
            await api(`/api/prescriptions/${r.id}`, { method: "DELETE" });
            paintCalendar(); refresh();
          }}, "Delete"),
        )),
      ));
    }
    tbl.appendChild(tb);
    listWrap.appendChild(tbl);
  }

  // Boot
  paintCalendar();
  // Debounced cross-prescription search — refresh on every keystroke
  // after a short settle so a 4-letter query doesn't fan out into 4 API
  // hits. Empty query reverts to the calendar's date pick.
  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => refresh(), 200);
  });
  refresh();
}

// ----------------------------------------------------------------------------
// Templates management
// ----------------------------------------------------------------------------
async function renderTemplates(main) {
  topbar(main, "Templates", "Edit or add condition templates", [
    ce("button", { class: "btn primary", onclick: () => openTemplateForm() },
      Icon("plus"), "New template"),
  ]);

  const allTpls = await api("/api/templates");
  state.templates = allTpls;
  if (!allTpls.length) { main.appendChild(ce("div", { class: "empty card" }, "No templates yet.")); return; }

  // Search box matches name, category, diagnosis, OR any contained medicine name.
  const searchBox = ce("div", { class: "search mb-4" },
    ce("input", { placeholder: "Search by name, category, diagnosis, or medicine…",
      id: "tplSearch" }));
  main.appendChild(searchBox);

  const listWrap = ce("div");
  main.appendChild(listWrap);

  function paint(filter = "") {
    listWrap.innerHTML = "";
    const f = filter.trim().toLowerCase();
    const filtered = !f ? allTpls : allTpls.filter(t => {
      // Combine the searchable fields into one haystack so the user can type
      // any keyword: condition name, category, diagnosis text, or even a
      // medicine ("zifi" finds every template containing ZIFI…).
      const meds = (t.items || []).map(i => i.medicine).join(" ");
      const hay = [t.name, t.category, t.diagnosis, t.chief_complaints, meds]
        .filter(Boolean).join(" ").toLowerCase();
      return hay.includes(f);
    });

    if (!filtered.length) {
      listWrap.appendChild(ce("div", { class: "empty card" },
        ce("div", { class: "empty-title" }, "No templates match"),
        "Try a different keyword, or remove the search."));
      return;
    }

    const tbl = ce("table", { class: "tbl" });
    tbl.appendChild(ce("thead", {}, ce("tr", {},
      ce("th", {}, "Category"), ce("th", {}, "Name"),
      ce("th", {}, "Diagnosis"), ce("th", {}, "Items"),
      ce("th", { class: "right" }, ""),
    )));
    const tb = ce("tbody");
    // Show diagnosis in the language matching the toggle. Falls back to
    // English if BN diagnosis is empty.
    const isBn = state.lang === "bn";
    for (const t of filtered) {
      const dxDisplay = isBn
        ? (t.diagnosis_bn || t.diagnosis || "—")
        : (t.diagnosis || "—");
      tb.appendChild(ce("tr", {},
        ce("td", {}, ce("span", { class: "badge" }, t.category || "—")),
        ce("td", { class: "bold" }, t.name),
        ce("td", { class: "muted" }, dxDisplay),
        ce("td", {}, String((t.items || []).length)),
        ce("td", { class: "right" }, ce("span", { class: "actions" },
          ce("button", { class: "btn sm secondary", onclick: () => openTemplateForm(t) }, "Edit"),
          ce("button", { class: "btn sm danger", onclick: async () => {
            if (!(await confirmDialog({
              title: "Delete template?",
              message: `Remove the "${t.name}" template from your library? Existing prescriptions are unaffected.`,
              confirmLabel: "Delete",
              danger: true,
            }))) return;
            await api(`/api/templates/${t.id}`, { method: "DELETE" });
            renderApp();
          }}, "Delete"),
        )),
      ));
    }
    tbl.appendChild(tb);
    listWrap.appendChild(tbl);
  }

  let timer;
  $("#tplSearch", searchBox).oninput = (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => paint(e.target.value), 120);
  };
  paint();
}

async function openTemplateForm(tpl = null) {
  const templateMedCache = await loadAllMedicines();
  const isEdit = !!tpl;
  // IMPORTANT: addItem() below pushes into data.items, so start with EMPTY array
  // and feed the existing items in via the loop. Otherwise edits double the list.
  const data = tpl ? { ...tpl, items: [] } : {
    name: "", category: "", chief_complaints: "", diagnosis: "",
    investigations: "", advice: "", items: [],
    chief_complaints_bn: "", diagnosis_bn: "",
    investigations_bn: "", advice_bn: "",
  };
  const seedItems = tpl ? [...(tpl.items || [])] : [];

  const body = ce("div");
  // Plain English maker — used for non-bilingual fields (Name, Category).
  const make = (label, key, type = "input") => {
    const f = ce("div", { class: "field" });
    f.appendChild(ce("label", {}, label));
    const inp = type === "textarea"
      ? ce("textarea", { value: data[key] || "" })
      : ce("input", { value: data[key] || "" });
    inp.oninput = (e) => data[key] = e.target.value;
    f.appendChild(inp);
    return f;
  };
  // Language-aware maker — picks _bn or English column based on the
  // global toggle, so the form shows ONE language at a time.
  const isBn = state.lang === "bn";
  const langSuffix = isBn ? "_bn" : "";
  const langTag = isBn ? " (বাংলা)" : "";
  const makeLang = (label, baseKey, type = "input") => {
    const f = ce("div", { class: "field" });
    f.appendChild(ce("label", {}, label + langTag));
    const storeKey = baseKey + langSuffix;
    const inp = isBn
      ? bnInput(type === "textarea" ? "textarea" : "input",
          { value: data[storeKey] || "",
            oninput: (e) => data[storeKey] = e.target.value }, { lang: "bn" })
      : (type === "textarea"
          ? ce("textarea", { value: data[storeKey] || "",
              oninput: (e) => data[storeKey] = e.target.value })
          : ce("input", { value: data[storeKey] || "",
              oninput: (e) => data[storeKey] = e.target.value }));
    f.appendChild(inp);
    return f;
  };

  body.append(
    ce("div", { class: "form-row cols-2" }, make("Name *", "name"), make("Category", "category")),
    ce("div", { class: "form-row cols-2" },
      makeLang("Chief complaints", "chief_complaints", "textarea"),
      makeLang("Diagnosis",        "diagnosis",        "textarea")),
    ce("div", { class: "form-row cols-2" },
      makeLang("Investigations",   "investigations",   "textarea"),
      makeLang("Advice",            "advice",           "textarea")),
  );

  body.appendChild(ce("h3", { style: { margin: "16px 0 8px" } }, "Medicines"));
  const itemsWrap = ce("div");
  body.appendChild(itemsWrap);
  body.appendChild(ce("button", { class: "btn secondary mt-2",
    onclick: () => addItem() }, Icon("plus"), "Add medicine"));

  function addItem(it = { medicine: "", dose: "" }) {
    data.items.push(it);
    const row = ce("div", { class: "rx-row" });
    const medWrap = ce("div", { class: "autocomplete" });
    const medInp = ce("input", { placeholder: "Medicine name", value: it.medicine, autocomplete: "off" });
    const acList = ce("div", { class: "ac-list", style: { display: "none" } });
    medWrap.append(medInp, acList);
    medInp.addEventListener("input", () => {
      it.medicine = medInp.value;
      const q = medInp.value.trim().toLowerCase();
      if (q.length < 1) { acList.style.display = "none"; return; }
      const items = templateMedCache.filter(m => m.name.toLowerCase().includes(q)).slice(0, 8);
      if (!items.length) { acList.style.display = "none"; return; }
      acList.innerHTML = "";
      items.forEach((m) => {
        acList.appendChild(ce("div", { class: "ac-item",
          onmousedown: (e) => {
            e.preventDefault();
            it.medicine = m.name; medInp.value = m.name;
            if (!doseInp.value && m.default_dose) { it.dose = m.default_dose; doseInp.value = m.default_dose; }
            acList.style.display = "none";
          }},
          ce("div", { class: "name" }, m.name),
          ce("div", { class: "meta" }, (() => {
            const showForm = m.form && !m.name.toUpperCase().endsWith(m.form.toUpperCase());
            return [showForm ? m.form : null, m.strength, m.default_dose]
              .filter(Boolean).join(" · ");
          })())));
      });
      acList.style.display = "block";
    });
    medInp.addEventListener("blur", () => setTimeout(() => acList.style.display = "none", 150));
    const doseInp = ce("input", {
      placeholder: "Default dose (editable per patient)", value: it.dose,
      oninput: (e) => it.dose = e.target.value });
    const rm = ce("button", { class: "remove",
      onclick: () => { data.items = data.items.filter(x => x !== it); row.remove(); }}, "×");
    row.append(medWrap, doseInp, rm);
    itemsWrap.appendChild(row);
  }
  for (const it of seedItems) addItem(it);
  if (data.items.length === 0) addItem();

  openModal({
    title: isEdit ? "Edit template" : "New template", body, large: true,
    primary: { label: isEdit ? "Save" : "Create", onclick: async (close) => {
      if (!data.name.trim()) { toast("Name required", "error"); return; }
      data.items = data.items.filter(x => (x.medicine || "").trim());
      try {
        if (isEdit) await api(`/api/templates/${tpl.id}`, { method: "PUT", body: data });
        else await api("/api/templates", { method: "POST", body: data });
        state.templates = await api("/api/templates");
        toast("Saved", "success");
        close(); renderApp();
      } catch (e) { toast(e.message, "error"); }
    }},
  });
}

// ----------------------------------------------------------------------------
// Medicines management
// ----------------------------------------------------------------------------
async function renderMedicines(main) {
  topbar(main, "Medicines", "Library used for autocomplete", [
    ce("button", { class: "btn primary", onclick: () => openMedicineForm() },
      Icon("plus"), "Add medicine"),
  ]);

  const searchBox = ce("div", { class: "search mb-4" },
    ce("input", { placeholder: "Search medicines…", id: "medSearch" }));
  main.appendChild(searchBox);

  const listWrap = ce("div");
  main.appendChild(listWrap);

  // Sort state per page-render. `key` = column to sort on, `dir` = asc | desc.
  const sortState = { key: "name", dir: "asc" };
  // Map: MEDICINE_NAME (uppercase) → [template names]
  let templatesIndex = {};

  const refresh = async (q = "") => {
    listWrap.innerHTML = "";
    const [meds, idx] = await Promise.all([
      api("/api/medicines" + (q ? `?q=${encodeURIComponent(q)}&all=1` : "?all=1")),
      api("/api/medicines/templates_index").catch(() => ({})),
    ]);
    state.allMedCache = await api("/api/medicines?all=1");
    templatesIndex = idx;

    if (!meds.length) {
      // Distinguish "library is empty" (rare — only on a fresh non-seeded
      // DB) from "search returned 0 hits" (the common case for doctors
      // looking up a brand the library doesn't carry yet). The search-
      // miss state offers a one-click path to add the typed query as a
      // new medicine — the autocomplete picks it up everywhere from the
      // next visit onwards.
      const trimmed = (q || "").trim();
      const card = ce("div", { class: "empty card" });
      if (trimmed) {
        const upper = trimmed.toUpperCase();
        card.appendChild(ce("div", { class: "empty-title" },
          `No medicines match "${trimmed}"`));
        card.appendChild(ce("div", { class: "muted text-sm mb-2" },
          "Add it to your library so it appears in the autocomplete next time."));
        card.appendChild(ce("button", {
          class: "btn primary",
          onclick: () => openMedicineForm({ name: upper }, { prefill: true }),
        }, Icon("plus"), `Add "${upper}" as a new medicine`));
      } else {
        card.appendChild(ce("div", { class: "empty-title" }, "No medicines yet"));
        card.appendChild(ce("div", { class: "muted text-sm" },
          "Click 'Add medicine' above to start building your library."));
      }
      listWrap.appendChild(card);
      return;
    }

    // Apply current sort
    const sortVal = (m) => {
      switch (sortState.key) {
        case "name":         return (m.name || "").toLowerCase();
        case "form":         return (m.form || "").toLowerCase();
        case "strength":     return (m.strength || "").toLowerCase();
        case "default_dose": return (m.default_dose || "").toLowerCase();
        case "templates":    return (templatesIndex[m.name] || []).length;
        default:             return "";
      }
    };
    meds.sort((a, b) => {
      const av = sortVal(a), bv = sortVal(b);
      if (av < bv) return sortState.dir === "asc" ? -1 : 1;
      if (av > bv) return sortState.dir === "asc" ? 1 : -1;
      return 0;
    });

    const tbl = ce("table", { class: "tbl" });
    const sortHeader = (label, key, opts = {}) => {
      const arrow = sortState.key === key
        ? (sortState.dir === "asc" ? " ↑" : " ↓") : "";
      return ce("th", {
        class: opts.right ? "right" : "",
        style: { cursor: "pointer", userSelect: "none" },
        onclick: () => {
          if (sortState.key === key) sortState.dir = sortState.dir === "asc" ? "desc" : "asc";
          else { sortState.key = key; sortState.dir = "asc"; }
          refresh($("#medSearch", searchBox).value.trim());
        },
      }, label + arrow);
    };
    tbl.appendChild(ce("thead", {}, ce("tr", {},
      sortHeader("Name", "name"),
      sortHeader("Form", "form"),
      sortHeader("Strength", "strength"),
      sortHeader("Default dose", "default_dose"),
      sortHeader("Used in", "templates"),
      ce("th", { class: "right" }, ""),
    )));
    const tb = ce("tbody");
    for (const m of meds) {
      const tpls = templatesIndex[m.name] || [];
      let tplsCell;
      if (!tpls.length) {
        tplsCell = ce("span", { class: "muted text-sm" }, "—");
      } else {
        // Show first 2 names; tooltip + "+N more" for the rest.
        const shown = tpls.slice(0, 2).join(", ");
        const more = tpls.length > 2 ? ` +${tpls.length - 2} more` : "";
        tplsCell = ce("span", {
          class: "text-sm",
          title: tpls.join("\n"),
          style: { color: "var(--accent-ink)" },
        }, shown + more);
      }

      // Show a small badge next to the dose if this medicine has an
      // auto-calculator attached, plus the rule type ("weight", "age",
      // "fixed"). Makes the dose-calc presence visible at the library
      // level rather than buried in the edit modal.
      const ruleType = m.dose_rule && m.dose_rule.type;
      const ruleBadge = ruleType
        ? ce("span", {
            class: "badge accent",
            title: `Auto-dose calculator: ${ruleType}`,
            style: { fontSize: "10px", padding: "1px 7px",
                     marginLeft: "8px", verticalAlign: "middle" }
          }, `calc · ${ruleType}`)
        : null;
      // Show the dose in the language the global toggle is set to.
      // Falls back to English if BN dose is empty (e.g. doctor onboarded
      // a new medicine without filling the BN sibling yet).
      const isBn = state.lang === "bn";
      const displayDose = isBn
        ? (m.default_dose_bn || m.default_dose || "—")
        : (m.default_dose || "—");
      const doseCell = ce("td", { class: "muted" }, displayDose);
      if (ruleBadge) doseCell.appendChild(ruleBadge);

      tb.appendChild(ce("tr", {},
        ce("td", { class: "bold" }, m.name),
        ce("td", {}, ce("span", { class: "badge" }, m.form || "—")),
        ce("td", {}, m.strength || "—"),
        doseCell,
        ce("td", {}, tplsCell),
        ce("td", { class: "right" }, ce("span", { class: "actions" },
          ce("button", { class: "btn sm secondary", onclick: () => openMedicineForm(m) }, "Edit"),
          ce("button", { class: "btn sm danger", onclick: async () => {
            if (!(await confirmDialog({
              title: "Delete medicine?",
              message: `Remove "${m.name}" from your medicine library? Existing prescriptions are unaffected.`,
              confirmLabel: "Delete",
              danger: true,
            }))) return;
            await api(`/api/medicines/${m.id}`, { method: "DELETE" });
            refresh($("#medSearch", searchBox).value.trim());
          }}, "Delete"),
        )),
      ));
    }
    tbl.appendChild(tb);
    listWrap.appendChild(tbl);
  };
  let timer;
  $("#medSearch", searchBox).oninput = (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => refresh(e.target.value.trim()), 200);
  };
  refresh();
}

// Parse a strength like "250 mg/5ml" or "100 mg/ml" → mg/ml number, else null.
function parseConcentration(strengthText) {
  if (!strengthText) return null;
  const s = String(strengthText).toLowerCase().replace(/\s+/g, "");
  // patterns: 250mg/5ml  100mg/ml  25mcg/ml etc
  const m = s.match(/(\d+(?:\.\d+)?)\s*mg\s*\/\s*(\d+(?:\.\d+)?)?\s*ml/);
  if (m) {
    const mg = parseFloat(m[1]);
    const ml = m[2] ? parseFloat(m[2]) : 1;
    return ml > 0 ? mg / ml : null;
  }
  return null;
}

function openMedicineForm(med = null, opts = {}) {
  // When `opts.prefill` is set, treat `med` as a partial seed for a
  // brand-new medicine (e.g. the search empty-state passes the user's
  // typed query as `{name: "..."}`) rather than an existing record to
  // edit. We still want the dialog to read "Add medicine" → POST, not
  // "Edit medicine" → PUT undefined.
  const isPrefill = !!opts.prefill;
  const isEdit = !!med && !isPrefill;
  const baseEmpty = {
    name: "", form: "", strength: "", default_dose: "", notes: "",
    default_dose_bn: "", notes_bn: "",
    dose_rule: null,
  };
  const data = isEdit
    ? { ...med }
    : { ...baseEmpty, ...(isPrefill && med ? med : {}) };
  // Working copy of the dose rule (might be null for old medicines)
  let rule = data.dose_rule ? { ...data.dose_rule } : null;
  // age_doses needs to be a real array we can edit
  if (rule && rule.age_doses) rule.age_doses = rule.age_doses.map(s => ({ ...s }));

  const body = ce("div");
  const make = (label, key, ph = "", isSelect = false) => {
    const f = ce("div", { class: "field" });
    f.appendChild(ce("label", {}, label));
    let inp;
    if (isSelect) {
      inp = ce("select");
      const opts = ["", "SYP", "SUSP", "TAB", "CAP", "DROP", "INJ", "AMP", "OINT", "CRM", "GEL", "POW", "SACH",
                    "EAR DROP", "EYE DROP", "NASAL DROP", "INH", "EXPT", "RESP", "INF"];
      for (const o of opts) inp.appendChild(ce("option", { value: o }, o || "—"));
      inp.value = data[key] || "";
    } else {
      inp = ce("input", { placeholder: ph, value: data[key] || "" });
    }
    inp.oninput = (e) => { data[key] = e.target.value; if (key === "strength") onStrengthChange(); };
    inp.onchange = (e) => { data[key] = e.target.value; if (key === "strength") onStrengthChange(); };
    f.appendChild(inp);
    return f;
  };
  // Single-language form per the global toggle. When the toggle is on
  // EN the doctor edits the English dose / notes; flipping to বাংলা
  // swaps these inputs over to the parallel _bn columns. The other
  // language's stored values aren't shown here (and aren't wiped when
  // we save — see merge-with-existing in the save handler).
  const isBn = state.lang === "bn";
  const langSuffix = isBn ? "_bn" : "";
  const langTag = isBn ? " (বাংলা)" : "";
  // Override `make` for dose/notes so it edits the correct underlying key.
  const makeLangAware = (label, baseKey, ph = "") => {
    const f = ce("div", { class: "field" });
    f.appendChild(ce("label", {}, label + langTag));
    const storeKey = baseKey + langSuffix;
    const inp = isBn
      ? bnInput("input", { placeholder: ph,
          value: data[storeKey] || "",
          oninput: (e) => data[storeKey] = e.target.value }, { lang: "bn" })
      : ce("input", { placeholder: ph, value: data[storeKey] || "",
          oninput: (e) => data[storeKey] = e.target.value });
    f.appendChild(inp);
    return f;
  };

  body.append(
    ce("div", { class: "form-row cols-2" },
      make("Name *", "name", "e.g. CALPOL SYP"), make("Form", "form", "", true)),
    ce("div", { class: "form-row cols-2" },
      make("Strength", "strength", "e.g. 250 mg/5ml"),
      makeLangAware("Default dose", "default_dose",
        isBn ? "Optional — leave blank to auto-translate" : "e.g. 5 ml SOS")),
    ce("div", { class: "form-row" }, makeLangAware("Notes", "notes", "Optional")),
  );

  // ---------------- Dose-calculator section ----------------
  body.appendChild(ce("hr", { class: "divider" }));

  const calcHead = ce("div", { class: "row mb-3" },
    ce("div", { style: { flex: 1 }},
      ce("div", { class: "bold" }, "Auto-dose calculator"),
      ce("div", { class: "muted text-sm" },
        "Optional. Lets the app suggest a dose from patient weight or age.")),
    ce("div"),
  );
  body.appendChild(calcHead);

  // Type picker
  const typeWrap = ce("div", { class: "form-row cols-2 mb-2" });
  const typeField = ce("div", { class: "field" });
  typeField.appendChild(ce("label", {}, "Calculator type"));
  const typeSel = ce("select");
  for (const [v, l] of [
    ["", "— None (use the default dose text only) —"],
    ["weight", "Weight-based — mg per kg per dose"],
    ["age",    "Age-based — different dose per age band"],
    ["fixed",  "Fixed text — same dose for everyone"],
  ]) typeSel.appendChild(ce("option", { value: v }, l));
  typeSel.value = rule?.type || "";
  typeSel.onchange = () => {
    if (!typeSel.value) { rule = null; }
    else if (!rule || rule.type !== typeSel.value) {
      rule = { type: typeSel.value };
      if (typeSel.value === "weight") {
        const conc = parseConcentration(data.strength);
        if (conc) rule.concentration_mg_per_ml = conc;
        rule.freq_per_day = 2;
        rule.freq_text = "2 Times Daily";
        rule.duration = "x 5 Days";
      }
      if (typeSel.value === "age") {
        rule.age_doses = [
          { max_months: 24, dose: "2.5 ml", freq: "2 Times Daily" },
          { max_months: 999, dose: "5 ml", freq: "2 Times Daily" },
        ];
      }
      if (typeSel.value === "fixed") rule.default = data.default_dose || "";
    }
    paintRule();
  };
  typeField.appendChild(typeSel);
  typeWrap.appendChild(typeField);

  const drugField = ce("div", { class: "field" });
  drugField.appendChild(ce("label", {}, "Generic name (for reference)"));
  const drugInp = ce("input", { placeholder: "e.g. Paracetamol",
    value: rule?.drug || "",
    oninput: (e) => { if (rule) rule.drug = e.target.value; }});
  drugField.appendChild(drugInp);
  typeWrap.appendChild(drugField);
  body.appendChild(typeWrap);

  // Container for type-specific fields
  const ruleArea = ce("div");
  body.appendChild(ruleArea);

  // Live preview
  const previewWrap = ce("div", { class: "card", style: {
    background: "var(--accent-soft)", borderColor: "transparent",
    padding: "12px 14px", marginTop: "6px",
  }});
  body.appendChild(previewWrap);

  function onStrengthChange() {
    if (!rule || rule.type !== "weight") return;
    const conc = parseConcentration(data.strength);
    if (conc && !rule.concentration_mg_per_ml) {
      rule.concentration_mg_per_ml = conc;
      paintRule();
    }
  }

  function num(label, key, ph = "", step = "any") {
    const f = ce("div", { class: "field" });
    f.appendChild(ce("label", {}, label));
    const inp = ce("input", { type: "number", step, placeholder: ph,
      value: rule[key] != null ? rule[key] : "",
      oninput: (e) => {
        const v = e.target.value;
        if (v === "") delete rule[key];
        else rule[key] = parseFloat(v);
        paintPreview();
      }});
    f.appendChild(inp);
    return f;
  }
  function txt(label, key, ph = "") {
    const f = ce("div", { class: "field" });
    f.appendChild(ce("label", {}, label));
    const inp = ce("input", { placeholder: ph,
      value: rule[key] || "",
      oninput: (e) => { rule[key] = e.target.value; paintPreview(); }});
    f.appendChild(inp);
    return f;
  }

  function paintRule() {
    drugInp.disabled = !rule;
    if (!rule) drugInp.value = "";
    ruleArea.innerHTML = "";

    if (!rule) {
      previewWrap.style.display = "none";
      return;
    }
    previewWrap.style.display = "block";

    if (rule.type === "weight") {
      ruleArea.append(
        ce("div", { class: "form-row cols-3" },
          num("Dose per kg (mg/kg/dose)", "mg_per_kg_per_dose", "e.g. 15"),
          num("Concentration (mg/ml)", "concentration_mg_per_ml", "e.g. 50"),
          num("Tablet strength (mg)", "tab_strength_mg", "for tablets"),
        ),
        ce("div", { class: "form-row cols-3" },
          txt("Frequency text", "freq_text", "e.g. Q4-6H SOS"),
          num("Frequency / day", "freq_per_day", "e.g. 4"),
          txt("Duration suffix", "duration", "e.g. x 5 Days"),
        ),
        ce("div", { class: "form-row cols-4" },
          num("Max per dose (mg)", "max_mg_per_dose", "e.g. 1000"),
          num("Max per day (mg)", "max_mg_per_day", "e.g. 4000"),
          num("Round ml to", "round_ml", "0.5", "0.1"),
          num("Round tab to", "round_tab", "0.25", "0.05"),
        ),
        ce("div", { class: "form-row cols-3" },
          num("Min age (months)", "min_age_months", "e.g. 6"),
          num("Min weight (kg)", "min_weight_kg", "e.g. 3"),
          txt("Notes / source", "notes", "e.g. Nelson 21st ed."),
        ),
        ce("div", { class: "muted text-sm" },
          "Use either Concentration (for liquids) or Tablet strength (for tabs) — not both."),
      );
    }

    if (rule.type === "age") {
      const slotsWrap = ce("div");
      const renderSlots = () => {
        slotsWrap.innerHTML = "";
        slotsWrap.appendChild(ce("div", { class: "muted text-sm mb-2" },
          "Add age slots from youngest to oldest. The last slot's max-months should be ≥999 to catch all older children."));
        rule.age_doses.forEach((slot, i) => {
          const row = ce("div", { class: "form-row cols-4 mb-2" });
          row.appendChild((() => {
            const f = ce("div", { class: "field" });
            f.appendChild(ce("label", {}, i === 0 ? "Max age (months)" : ""));
            const inp = ce("input", { type: "number", value: slot.max_months,
              oninput: (e) => { slot.max_months = parseInt(e.target.value, 10) || 0; paintPreview(); }});
            f.appendChild(inp); return f;
          })());
          row.appendChild((() => {
            const f = ce("div", { class: "field" });
            f.appendChild(ce("label", {}, i === 0 ? "Dose" : ""));
            // Bengali-capable input — the InScript engine attaches when
            // the global toggle is BN. Otherwise types English. The
            // calculator auto-translates English doses at output time
            // (via bnFmtCalc), so leaving it English here is the
            // expected default.
            const inp = bnInput("input",
              { placeholder: "e.g. 2.5 ml", value: slot.dose,
                oninput: (e) => { slot.dose = e.target.value; paintPreview(); }});
            f.appendChild(inp); return f;
          })());
          row.appendChild((() => {
            const f = ce("div", { class: "field" });
            f.appendChild(ce("label", {}, i === 0 ? "Frequency" : ""));
            const inp = bnInput("input",
              { placeholder: "e.g. 2 Times Daily", value: slot.freq,
                oninput: (e) => { slot.freq = e.target.value; paintPreview(); }});
            f.appendChild(inp); return f;
          })());
          row.appendChild(ce("div", { class: "field", style: { justifyContent: "flex-end" }},
            ce("label", {}, i === 0 ? " " : ""),
            ce("button", { class: "btn ghost sm",
              onclick: () => { rule.age_doses.splice(i, 1); renderSlots(); paintPreview(); }}, "Remove")));
          slotsWrap.appendChild(row);
        });
        slotsWrap.appendChild(ce("button", { class: "btn ghost sm mt-2",
          onclick: () => {
            rule.age_doses.push({ max_months: 999, dose: "", freq: "" });
            renderSlots(); paintPreview();
          }}, Icon("plus", 12), "Add age slot"));
      };
      renderSlots();
      ruleArea.append(slotsWrap,
        ce("div", { class: "form-row cols-2 mt-3" },
          num("Min age (months) — safety floor", "min_age_months", "optional"),
          txt("Notes", "notes", "optional"),
        ));
    }

    if (rule.type === "fixed") {
      ruleArea.append(
        ce("div", { class: "form-row" },
          txt("Dose text", "default", "e.g. 1 Tab Once Daily x 7 Days")),
        ce("div", { class: "form-row cols-3" },
          num("Min age (months)", "min_age_months", "optional"),
          num("Min weight (kg)", "min_weight_kg", "optional"),
          txt("Notes / warning", "notes", "e.g. Adult-only formulation"),
        ),
      );
    }

    paintPreview();
  }

  function paintPreview() {
    if (!rule) return;
    previewWrap.innerHTML = "";
    previewWrap.appendChild(ce("div", { class: "text-xs", style: { color: "var(--accent-ink)" }},
      "LIVE PREVIEW · Tries weights 5 / 10 / 15 / 25 / 40 kg"));
    const weights = [5, 10, 15, 25, 40];
    const ages = [4, 18, 48, 108];
    for (const w of weights) {
      const r = calcDose(rule, w, ages[Math.min(weights.indexOf(w), ages.length - 1)]);
      if (!r) continue;
      previewWrap.appendChild(ce("div", { class: "text-sm",
        style: { display: "flex", gap: "10px", marginTop: "4px" }},
        ce("span", { style: { color: "var(--ink-3)", minWidth: "60px" }}, `${w} kg →`),
        ce("span", { class: "bold" }, r.text || "(insufficient data)"),
        r.warnings && r.warnings.length
          ? ce("span", { style: { color: "var(--amber)", fontSize: "11.5px" }},
              "⚠ " + r.warnings.join("; "))
          : null,
      ));
    }
  }

  paintRule();

  openModal({
    title: isEdit ? "Edit medicine" : "Add medicine", body, large: true,
    primary: { label: isEdit ? "Save" : "Add", onclick: async (close) => {
      if (!data.name.trim()) { toast("Name required", "error"); return; }
      const payload = { ...data, dose_rule: rule };
      try {
        if (isEdit) await api(`/api/medicines/${med.id}`, { method: "PUT", body: payload });
        else await api("/api/medicines", { method: "POST", body: payload });
        state.medCache = await api("/api/medicines");
        state.allMedCache = await api("/api/medicines?all=1");
        toast("Saved", "success");
        close(); renderApp();
      } catch (e) { toast(e.message, "error"); }
    }},
  });
}

// ----------------------------------------------------------------------------
// Settings
// ----------------------------------------------------------------------------
// ----------------------------------------------------------------------------
// Developer page — audit log + diagnostic info
// ----------------------------------------------------------------------------
async function renderDeveloper(main, opts = {}) {
  // The Updates hub renders its own topbar with sub-tab strip, so when
  // it embeds the Developer view it passes embedded:true and we skip
  // installing our own. Standalone mode keeps the original layout.
  const clearLogBtn = ce("button", { class: "btn ghost",
    onclick: async () => {
      if (!(await confirmDialog({
        title: "Clear audit log?",
        message: "This removes all audit-log entries. Patient and prescription data is unaffected. Use this only for cleanup.",
        confirmLabel: "Clear log",
        danger: true,
      }))) return;
      await api("/api/audit_log/clear", { method: "POST" });
      renderApp();
    }}, "Clear log");
  if (!opts.embedded) {
    topbar(main, "Developer", "Audit log (kept 7 days) for support / debugging",
      [clearLogBtn], { hideLangToggle: true });
  } else {
    // Embedded mode: place the Clear-log button inline above the diag panel.
    main.appendChild(ce("div", {
      style: { display: "flex", justifyContent: "flex-end", marginBottom: "8px" },
    }, clearLogBtn));
  }

  // Diagnostic header — useful to copy-paste when reporting an issue.
  const diag = ce("div", { class: "card mb-3", style: { padding: "12px 16px",
    background: "var(--panel-soft)", fontSize: "12.5px",
    fontFamily: "var(--font-mono)" } });
  const env = state.envInfo || {};
  diag.appendChild(ce("div", {}, ce("b", {}, "Environment: "),
    `${env.env || "?"} · auth=${env.auth_enabled ? "on" : "off"}` +
    (env.user ? ` · user=${env.user.username}` : "") +
    ` · time=${new Date().toISOString()}`));
  main.appendChild(diag);

  // Filter chips
  const filterRow = ce("div", { class: "row mb-3", style: { gap: "6px" } });
  let currentLevel = "";
  const filterBtn = (label, level) => ce("button", {
    class: "btn " + (currentLevel === level ? "" : "ghost") + " sm",
    onclick: () => { currentLevel = level; load(); paintFilters(); },
  }, label);
  function paintFilters() {
    filterRow.innerHTML = "";
    filterRow.append(
      filterBtn("All", ""),
      filterBtn("Info", "info"),
      filterBtn("Warn", "warn"),
      filterBtn("Errors", "error"),
    );
  }
  paintFilters();
  main.appendChild(filterRow);

  const listWrap = ce("div");
  main.appendChild(listWrap);

  async function load() {
    listWrap.innerHTML = "";
    const url = "/api/audit_log" + (currentLevel ? `?level=${currentLevel}` : "");
    const rows = await api(url);
    if (!rows.length) {
      listWrap.appendChild(ce("div", { class: "empty card" },
        ce("div", { class: "empty-title" }, "Audit log is empty"),
        "Recent activity will appear here within seconds."));
      return;
    }
    const tbl = ce("table", { class: "tbl" });
    tbl.appendChild(ce("thead", {}, ce("tr", {},
      ce("th", {}, "When (UTC)"), ce("th", {}, "Level"),
      ce("th", {}, "Category"),   ce("th", {}, "Message"),
      ce("th", {}, "User"),
    )));
    const tb = ce("tbody");
    for (const r of rows) {
      const levelBadge = ce("span", {
        class: "badge " + (r.level === "error" ? "red"
                          : r.level === "warn" ? "amber" : ""),
      }, r.level);
      const msgCell = ce("td", {}, r.message);
      if (r.details) {
        msgCell.appendChild(ce("details", { style: { marginTop: "4px" } },
          ce("summary", { style: { color: "var(--ink-3)", fontSize: "11.5px",
            cursor: "pointer" } }, "details"),
          ce("pre", { style: { whiteSpace: "pre-wrap", fontSize: "11.5px",
            color: "var(--ink-3)", margin: "4px 0 0",
            fontFamily: "var(--font-mono)" } }, r.details),
        ));
      }
      tb.appendChild(ce("tr", {},
        ce("td", { class: "muted text-sm",
          style: { fontFamily: "var(--font-mono)", whiteSpace: "nowrap" } },
          (r.created_at || "").replace("T", " ").slice(0, 19)),
        ce("td", {}, levelBadge),
        ce("td", {}, ce("span", { class: "badge" }, r.category)),
        msgCell,
        ce("td", { class: "muted" }, r.username || "—"),
      ));
    }
    tbl.appendChild(tb);
    listWrap.appendChild(tbl);
  }
  load();
}


// Track whether the user has already verified their password in this session.
// Settings is gated until they do — but we don't re-prompt on every render.
let settingsUnlocked = false;

function renderSettingsLockedView(onUnlock) {
  // Centred card asking for the password. Posts to /api/auth/verify_password.
  const card = ce("div", { class: "card",
    style: { maxWidth: "440px", margin: "30px auto", padding: "32px" } });
  card.appendChild(ce("h2", { style: { marginBottom: "6px" } }, "Settings is locked"));
  card.appendChild(ce("p", { class: "muted",
    style: { fontSize: "13.5px", margin: "0 0 18px" } },
    "Please confirm your password to view or change clinic settings."));

  const errBox = ce("div", { class: "muted text-sm",
    style: { color: "var(--red)", display: "none", marginTop: "8px" } });

  const pwField = ce("div", { class: "field" },
    ce("label", {}, "Password"),
    ce("input", { type: "password", id: "settings_pw_input", autocomplete: "current-password" }));
  card.appendChild(pwField);

  const submit = async () => {
    const pw = $("#settings_pw_input", card).value;
    errBox.style.display = "none";
    try {
      await api("/api/auth/verify_password", { method: "POST", body: { password: pw } });
      onUnlock();
    } catch (e) {
      errBox.textContent = "Wrong password.";
      errBox.style.display = "block";
    }
  };
  $("#settings_pw_input", card).addEventListener("keydown", (e) => {
    if (e.key === "Enter") submit();
  });

  card.appendChild(errBox);
  card.appendChild(ce("button", {
    class: "btn primary mt-3",
    style: { width: "100%", justifyContent: "center" },
    onclick: submit,
  }, "Unlock"));

  return card;
}

async function renderSettings(main) {
  topbar(main, "Settings", "Clinic information & data backup", []);

  // Settings page is sensitive (lets you change clinic info, logo, backups
  // etc.). Re-confirm the password the first time we enter Settings in this
  // browser session. If auth is disabled (laptop QA), skip the gate.
  if (state.envInfo && state.envInfo.auth_enabled && !settingsUnlocked) {
    main.appendChild(renderSettingsLockedView(() => {
      settingsUnlocked = true;
      renderApp();
    }));
    return;
  }

  const card = ce("div", { class: "card mb-4" });
  card.appendChild(ce("div", { class: "card-head" }, ce("h2", {}, "Doctor / Clinic info")));
  const isBn = state.lang === "bn";
  card.appendChild(ce("p", { class: "muted text-sm",
    style: { padding: "0 18px", margin: "-6px 0 12px" }},
    isBn
      ? "Editing the Bengali clinic profile. Switch the topbar toggle to EN to fill the English version."
      : "Editing the English clinic profile. Switch the topbar toggle to বাংলা to fill the Bengali version. Phone, email, and registration number stay numeric / Latin in both."));

  // Single-language form — the topbar toggle picks which side we're
  // editing. Bilingual fields below have parallel _bn columns; we render
  // whichever set matches the toggle so the doctor only sees one
  // language at a time, with the toggle as the single source of truth.
  // Each row is [storeKey, EN label, BN label, optional opts].
  // opts.multiline=true → renders a <textarea> instead of <input>; the value
  // is stored verbatim and the print template uses white-space: pre-line so
  // line breaks appear on the letterhead.
  const BILINGUAL = [
    ["doctor_name",    "Doctor's name *",         "ডাক্তারের নাম *"],
    ["qualifications", "Qualifications",          "যোগ্যতা"],
    ["position",       "Position (e.g. RMO, Consultant)", "পদ (যেমন RMO, পরামর্শদাতা)"],
    ["specialty",      "Specialty",               "বিশেষত্ব"],
    ["clinic_name",    "Clinic / hospital name",  "ক্লিনিক / হাসপাতাল নাম",
                       { multiline: true, rows: 2 }],
    ["clinic_address", "Address",                 "ঠিকানা",
                       { multiline: true, rows: 3 }],
    ["consult_timings", "Consultation timings",   "পরামর্শ সময়"],
    ["footer_note",    "Footer note",             "ফুটার নোট"],
  ];
  const ENGLISH_ONLY = [
    ["registration_no", "Registration no."],
    ["clinic_phone",    "Phone"],
    ["clinic_email",    "Email"],
  ];
  // Print-only, language-neutral — top whitespace reserved on the printed
  // page when using "Plain" layout (for pre-printed letterhead pads).
  // Doctor measures the pad's masthead height (mm) and types it here once.
  const PRINT_NUMERIC = [
    ["letterhead_reserve_mm",
      "Letterhead reserve (mm)",
      "Top space kept blank in Plain layout, for pre-printed letterhead pads. Typical: 35–50 mm.",
      { min: 0, max: 120, step: 1, default: 40 }],
  ];
  const inputs = {};
  for (let i = 0; i < BILINGUAL.length; i += 2) {
    const row = ce("div", { class: "form-row cols-2",
      style: { padding: "0 18px", marginBottom: "12px" } });
    [BILINGUAL[i], BILINGUAL[i + 1]].forEach((entry) => {
      if (!entry) { row.appendChild(ce("div")); return; }
      const [name, labelEn, labelBn, opts] = entry;
      const storeKey = isBn ? (name + "_bn") : name;
      const label    = isBn ? labelBn : labelEn;
      const f = ce("div", { class: "field" });
      f.appendChild(ce("label", {}, label));
      const tag = (opts && opts.multiline) ? "textarea" : "input";
      const props = { value: state.clinic[storeKey] || "" };
      if (opts && opts.rows) props.rows = opts.rows;
      const inp = isBn
        ? bnInput(tag, props, { lang: "bn" })
        : ce(tag, props);
      // <textarea> needs its content set via .value AFTER creation in some
      // browsers when using cE() — guard by setting it explicitly.
      if (tag === "textarea") inp.value = state.clinic[storeKey] || "";
      inputs[storeKey] = inp;
      f.appendChild(inp);
      row.appendChild(f);
    });
    card.appendChild(row);
  }
  // English-only fields (registration, phone, email) are language-neutral
  // and shown regardless of the toggle.
  const enRow = ce("div", { class: "form-row cols-3",
    style: { padding: "0 18px", marginBottom: "12px" } });
  for (const [name, label] of ENGLISH_ONLY) {
    const f = ce("div", { class: "field" });
    f.appendChild(ce("label", {}, label));
    const inp = ce("input", { value: state.clinic[name] || "" });
    inputs[name] = inp;
    f.appendChild(inp);
    enRow.appendChild(f);
  }
  card.appendChild(enRow);

  // Numeric print-layout settings (language-neutral).
  const printRow = ce("div", { class: "form-row cols-2",
    style: { padding: "0 18px", marginBottom: "12px" } });
  for (const [name, label, hint, opts] of PRINT_NUMERIC) {
    const f = ce("div", { class: "field" });
    f.appendChild(ce("label", {}, label));
    const cur = state.clinic[name];
    const v = (cur === "" || cur == null) ? (opts.default ?? "") : cur;
    const inp = ce("input", {
      type: "number",
      min: opts.min, max: opts.max, step: opts.step,
      value: String(v),
      style: { maxWidth: "140px" },
    });
    inputs[name] = inp;
    f.appendChild(inp);
    if (hint) f.appendChild(ce("div", { class: "hint" }, hint));
    printRow.appendChild(f);
  }
  // Pad the row so the single field doesn't stretch full width.
  printRow.appendChild(ce("div"));
  card.appendChild(printRow);

  card.appendChild(ce("button", { class: "btn primary mt-3",
    style: { margin: "0 18px 18px" },
    onclick: async () => {
      // Merge over the existing clinic so the OTHER language's saved
      // values aren't wiped — only the inputs currently rendered get
      // overwritten.
      const body = { ...state.clinic };
      for (const [k, el] of Object.entries(inputs)) body[k] = el.value.trim();
      state.clinic = await api("/api/clinic", { method: "POST", body });
      toast("Settings saved", "success");
      renderApp();
    }}, Icon("save"), "Save settings"));
  main.appendChild(card);

  // --- Specialty pack picker ---
  // Lets a doctor switch their starter library between specialties
  // (Pediatrician / GP / Orthopedic). Backend (/api/specialty POST) does
  // the heavy lifting: removes system-managed items from the old pack,
  // installs the new pack's items, refreshes any system rows that overlap,
  // and leaves the doctor's edited items + patient/Rx data untouched.
  main.appendChild(await buildSpecialtyCard());

  // --- Clinic logo upload (designer's letterhead-logo card) ---
  // 84×84 paper-pure box on the left holds the actual logo (or a serif ℞
  // placeholder when none is set). To the right: caption-mono filename
  // + Replace / Remove buttons.
  const logoCard = ce("div", { class: "card" });
  logoCard.appendChild(ce("div", { class: "card-head" },
    ce("h2", {}, "Letterhead logo")));

  const logoBody = ce("div", {
    class: "card-body",
    style: { display: "flex", gap: "14px", alignItems: "center" },
  });
  // Logo box — 84×84, paper-pure, hairline border, rounded
  const logoBox = ce("div", {
    style: {
      width: "84px", height: "84px", flex: "0 0 84px",
      borderRadius: "var(--r-2)",
      border: "1px solid var(--rule)",
      background: "var(--paper-pure)",
      display: "grid", placeItems: "center",
      overflow: "hidden",
    },
  });
  if (state.clinic.logo_filename) {
    logoBox.appendChild(ce("img", {
      src: `/clinic_logo?t=${Date.now()}`, alt: "Logo",
      style: { maxWidth: "100%", maxHeight: "100%", objectFit: "contain" },
    }));
  } else {
    // Italic serif ℞ placeholder mirrors the designer's spec.
    logoBox.appendChild(ce("span", {
      style: {
        fontFamily: "var(--serif)",
        fontStyle: "italic",
        fontSize: "32px",
        color: "var(--ink-faint)",
      },
    }, "℞"));
  }
  logoBody.appendChild(logoBox);

  // Right side — caption + buttons
  const logoMeta = ce("div", { style: { flex: "1", minWidth: "0" }});
  // TODO: when /api/clinic/logo POST returns file_size_bytes, append " · X KB"
  //       to the caption — see designer audit item 13.
  const logoCaption = ce("div", { class: "caption" });
  if (state.clinic.logo_filename) {
    logoCaption.appendChild(ce("span", {}, "Currently: "));
    logoCaption.appendChild(ce("span", {
      class: "mono",
      style: { color: "var(--ink-2)" },
    }, state.clinic.logo_filename));
  } else {
    logoCaption.appendChild(ce("span", { class: "muted" },
      "Optional. Prints on the left side of every prescription. PNG / JPG / SVG."));
  }
  logoMeta.appendChild(logoCaption);

  const logoBtns = ce("div", {
    class: "row",
    style: { gap: "6px", marginTop: "8px" },
  });
  const fileInp = ce("input", {
    type: "file",
    accept: ".png,.jpg,.jpeg,.gif,.webp,.svg",
    style: { display: "none" },
  });
  const uploadBtn = ce("button", {
    class: "btn secondary sm",
    onclick: () => fileInp.click(),
  }, state.clinic.logo_filename ? "Replace" : Icon("plus"),
     state.clinic.logo_filename ? null : "Upload logo");
  logoBtns.appendChild(uploadBtn);
  if (state.clinic.logo_filename) {
    logoBtns.appendChild(ce("button", {
      class: "btn ghost sm",
      style: { color: "var(--danger)" },
      onclick: async () => {
        if (!(await confirmDialog({
          title: "Remove clinic logo?",
          message: "The current logo will be deleted from the letterhead. You can upload a new one anytime.",
          confirmLabel: "Remove",
          danger: true,
        }))) return;
        await api("/api/clinic/logo", { method: "DELETE" });
        state.clinic = await api("/api/clinic");
        toast("Logo removed", "success");
        renderApp();
      },
    }, "Remove"));
  }
  logoBtns.appendChild(fileInp);
  logoMeta.appendChild(logoBtns);
  logoBody.appendChild(logoMeta);
  logoCard.appendChild(logoBody);
  fileInp.addEventListener("change", async () => {
    const f = fileInp.files[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    uploadBtn.disabled = true;
    try {
      const r = await fetch("/api/clinic/logo", { method: "POST", body: fd });
      if (!r.ok) throw new Error((await r.json()).error || r.status);
      state.clinic = await api("/api/clinic");
      toast("Logo uploaded", "success");
      renderApp();
    } catch (e) { toast(e.message, "error"); }
    finally { uploadBtn.disabled = false; }
  });

  // --- Doctor signature upload (rendered on every prescription) ---
  const sigCard = ce("div", { class: "card" });
  sigCard.appendChild(ce("div", { class: "card-head" },
    ce("h2", {}, "Doctor signature")));
  const sigBody = ce("div", {
    class: "card-body",
    style: { display: "flex", gap: "14px", alignItems: "center" },
  });
  const sigBox = ce("div", {
    style: {
      width: "168px", height: "84px", flex: "0 0 168px",
      borderRadius: "var(--r-2)",
      border: "1px solid var(--rule)",
      background: "var(--paper-pure)",
      display: "grid", placeItems: "center",
      overflow: "hidden",
    },
  });
  if (state.clinic.signature_filename) {
    sigBox.appendChild(ce("img", {
      src: `/clinic_signature?t=${Date.now()}`, alt: "Signature",
      style: { maxWidth: "100%", maxHeight: "100%", objectFit: "contain" },
    }));
  } else {
    sigBox.appendChild(ce("span", {
      style: {
        fontFamily: "var(--serif)",
        fontStyle: "italic",
        fontSize: "20px",
        color: "var(--ink-faint)",
      },
    }, "Sign here"));
  }
  sigBody.appendChild(sigBox);
  const sigMeta = ce("div", { style: { flex: "1", minWidth: "0" }});
  const sigCaption = ce("div", { class: "caption" });
  if (state.clinic.signature_filename) {
    sigCaption.appendChild(ce("span", {}, "Currently: "));
    sigCaption.appendChild(ce("span", {
      class: "mono",
      style: { color: "var(--ink-2)" },
    }, state.clinic.signature_filename));
  } else {
    sigCaption.appendChild(ce("span", { class: "muted" },
      "Optional. Appears above the signature line on every prescription. PNG / JPG / SVG with a transparent background looks best."));
  }
  sigMeta.appendChild(sigCaption);
  const sigBtns = ce("div", {
    class: "row",
    style: { gap: "6px", marginTop: "8px" },
  });
  const sigFileInp = ce("input", {
    type: "file",
    accept: ".png,.jpg,.jpeg,.gif,.webp,.svg",
    style: { display: "none" },
  });
  const sigUploadBtn = ce("button", {
    class: "btn secondary sm",
    onclick: () => sigFileInp.click(),
  }, state.clinic.signature_filename ? "Replace" : Icon("plus"),
     state.clinic.signature_filename ? null : "Upload signature");
  sigBtns.appendChild(sigUploadBtn);
  if (state.clinic.signature_filename) {
    sigBtns.appendChild(ce("button", {
      class: "btn ghost sm",
      style: { color: "var(--danger)" },
      onclick: async () => {
        if (!(await confirmDialog({
          title: "Remove signature?",
          message: "The current signature will be deleted. You can upload a new one anytime.",
          confirmLabel: "Remove",
          danger: true,
        }))) return;
        await api("/api/clinic/signature", { method: "DELETE" });
        state.clinic = await api("/api/clinic");
        toast("Signature removed", "success");
        renderApp();
      },
    }, "Remove"));
  }
  sigBtns.appendChild(sigFileInp);
  sigMeta.appendChild(sigBtns);
  sigBody.appendChild(sigMeta);
  sigCard.appendChild(sigBody);
  sigFileInp.addEventListener("change", async () => {
    const f = sigFileInp.files[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    sigUploadBtn.disabled = true;
    try {
      const r = await fetch("/api/clinic/signature", { method: "POST", body: fd });
      if (!r.ok) throw new Error((await r.json()).error || r.status);
      state.clinic = await api("/api/clinic");
      toast("Signature uploaded", "success");
      renderApp();
    } catch (e) { toast(e.message, "error"); }
    finally { sigUploadBtn.disabled = false; }
  });

  // Per-tenant backup card — visible to every doctor. Backs up only THIS
  // clinic's patients and prescriptions (not the library, since it
  // re-seeds from the specialty pack). Format is JSON.
  // Logo + backup sit side-by-side in a 2-up grid (1fr 1fr, gap 14px).
  const cardGrid = ce("div", {
    style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px",
             marginBottom: "14px" }
  });
  cardGrid.appendChild(logoCard);
  cardGrid.appendChild(sigCard);
  main.appendChild(cardGrid);
  main.appendChild(buildMyBackupCard());

  // Whole-DB backup + restore — super-admin only. Operates across every
  // tenant on the platform; not appropriate for individual doctors.
  if (state.admin && state.admin.super_admin) {
    main.appendChild(buildWholeDBCard());
    main.appendChild(buildRestoreCard());
  }
}

// ----------------------------------------------------------------------------
// Specialty pack picker (visible to every doctor)
// ----------------------------------------------------------------------------
async function buildSpecialtyCard() {
  const card = ce("div", { class: "card mb-4" });
  card.appendChild(ce("div", { class: "card-head" },
    ce("h2", {}, "Specialty & starter library")));

  let info;
  try {
    info = await api("/api/specialty");
  } catch (e) {
    card.appendChild(ce("p", { class: "muted",
      style: { padding: "0 18px 18px" }},
      "Couldn't load specialty info: " + e.message));
    return card;
  }

  const current = info.current || "";
  const available = info.available || [];
  const currentLabel = (available.find((s) => s.id === current) || {}).label
                       || current || "Not set";

  card.appendChild(ce("p", { class: "muted",
    style: { padding: "0 18px", margin: "-4px 0 14px",
             fontSize: "13.5px", lineHeight: "1.55" }},
    "Your specialty determines the medicines, templates, and snippets you " +
    "start with. Current: ", ce("b", {}, currentLabel), "."));

  // Picker row
  const row = ce("div", { class: "form-row cols-2",
    style: { padding: "0 18px", marginBottom: "8px", alignItems: "end" }});

  const field = ce("div", { class: "field" });
  field.appendChild(ce("label", {}, "Switch to"));
  const sel = ce("select");
  for (const sp of available) {
    const opt = ce("option", { value: sp.id }, sp.label);
    if (sp.id === current) opt.selected = true;
    sel.appendChild(opt);
  }
  field.appendChild(sel);
  row.appendChild(field);

  const btnWrap = ce("div", { class: "field",
    style: { display: "flex", alignItems: "end" }});
  const btn = ce("button", { class: "btn primary" },
    Icon("save"), "Switch specialty");
  btnWrap.appendChild(btn);
  row.appendChild(btnWrap);
  card.appendChild(row);

  // Disclaimer (shown always so the doctor reads it BEFORE picking)
  card.appendChild(ce("div", {
    style: {
      margin: "12px 18px 18px", padding: "12px 14px",
      background: "#fef3c7", color: "#92400e",
      borderRadius: "8px", fontSize: "13px", lineHeight: "1.55",
    },
  },
    ce("b", {}, "What happens when you switch:"),
    ce("ul", { style: { margin: "6px 0 0", paddingLeft: "18px" }},
      ce("li", {},
        ce("b", {}, "System-provided "), "medicines, templates and snippets ",
        "from your old specialty are ", ce("b", {}, "removed"),
        " and replaced with ones for the new specialty."),
      ce("li", {},
        ce("b", {}, "Anything you've edited or added yourself is kept "),
        "(your edits to a system item, plus any custom items you created)."),
      ce("li", {},
        "Your ", ce("b", {}, "patients and prescriptions are not touched"),
        " — only the starter library changes."),
    ),
  ));

  btn.addEventListener("click", async () => {
    const next = sel.value;
    if (!next || next === current) {
      toast("That's already your specialty.", "info");
      return;
    }
    const nextLabel = (available.find((s) => s.id === next) || {}).label || next;
    const ok = await confirmDialog({
      title: "Switch specialty?",
      message:
        "This will replace your starter library with the " + nextLabel + " " +
        "pack. System items from your current specialty will be removed; new " +
        "ones will be added. Anything you've edited or created yourself is " +
        "preserved. Patients and prescriptions are untouched. Continue?",
      confirmLabel: "Switch to " + nextLabel,
      cancelLabel: "Cancel",
      danger: true,
    });
    if (!ok) return;

    btn.disabled = true;
    const oldText = btn.textContent;
    btn.textContent = "Switching…";
    try {
      const r = await api("/api/specialty", { method: "POST",
        body: { specialty: next } });
      const s = r.summary || {};
      const parts = [];
      if (s.meds_added)     parts.push(`+${s.meds_added} medicines`);
      if (s.meds_deleted)   parts.push(`−${s.meds_deleted} medicines`);
      if (s.meds_refreshed) parts.push(`${s.meds_refreshed} medicines refreshed`);
      if (s.tpls_added)     parts.push(`+${s.tpls_added} templates`);
      if (s.tpls_deleted)   parts.push(`−${s.tpls_deleted} templates`);
      if (s.tpls_refreshed) parts.push(`${s.tpls_refreshed} templates refreshed`);
      if (s.snps_added)     parts.push(`+${s.snps_added} snippets`);
      const detail = parts.length ? " — " + parts.join(", ") : "";
      toast("Switched to " + nextLabel + detail, "success");
      // Reload so medicine/template/snippet caches are rebuilt and the
      // header reflects the new specialty.
      setTimeout(() => window.location.reload(), 1100);
    } catch (e) {
      toast(e.message, "error");
      btn.disabled = false;
      btn.textContent = "";
      btn.appendChild(Icon("save"));
      btn.appendChild(document.createTextNode(" Switch specialty"));
    }
  });

  return card;
}

// ----------------------------------------------------------------------------
// Per-tenant backup / restore (visible to every doctor)
// ----------------------------------------------------------------------------
function buildMyBackupCard() {
  const card = ce("div", { class: "card" });
  card.appendChild(ce("div", { class: "card-head" },
    ce("h2", {}, "Backup my clinic")));

  card.appendChild(ce("p", { class: "muted",
    style: { lineHeight: "1.5", margin: "0 0 8px" } },
    ce("b", {}, "Patient records and prescriptions are stored permanently."),
    " They are never auto-deleted. Audit logs are kept for 7 days then pruned."));
  card.appendChild(ce("p", { class: "muted",
    style: { lineHeight: "1.5", margin: "0 0 12px" } },
    "Download a JSON copy of every patient and prescription in your clinic. " +
    "Save it somewhere safe (USB drive, cloud storage) at least once a week. " +
    "Your medicine library, templates, and snippets aren't included — those " +
    "always come from the specialty pack."));

  card.appendChild(ce("a", {
    class: "btn secondary mt-2", href: "/api/my_backup",
    onclick: () => {
      // Stamp the moment a backup is requested. The dashboard reads this
      // to suppress the "back up soon" banner once the doctor acts on it.
      try { localStorage.setItem("clinic.lastBackupAt", String(Date.now())); } catch {}
    },
  }, Icon("download"), "Download my clinic backup"));

  // Restore section
  const restore = ce("div", {
    style: {
      marginTop: "20px", paddingTop: "16px",
      borderTop: "1px solid var(--ink-7)",
    },
  });
  restore.appendChild(ce("h3", { style: { fontSize: "14px", margin: "0 0 6px" }},
    "Restore from a backup file"));
  restore.appendChild(ce("p", { class: "muted",
    style: { lineHeight: "1.5", margin: "0 0 12px", fontSize: "13px" }},
    ce("b", { style: { color: "#dc2626" }}, "Destructive."),
    " Uploading a backup replaces every patient and prescription in your " +
    "clinic with what's in the file. Other doctors are unaffected. " +
    "Library data is left as-is."));

  const fileField = ce("div", { class: "field", style: { marginBottom: "12px" }});
  fileField.appendChild(ce("label", {}, "Backup file (.json)"));
  const fileInp = ce("input", { type: "file", accept: ".json,application/json" });
  fileField.appendChild(fileInp);
  restore.appendChild(fileField);

  const pwField = ce("div", { class: "field", style: { marginBottom: "12px" }});
  pwField.appendChild(ce("label", {}, "Your password"));
  const pwInp = ce("input", {
    type: "password", autocomplete: "current-password",
    placeholder: "Re-enter to confirm",
  });
  pwField.appendChild(pwInp);
  restore.appendChild(pwField);

  const btn = ce("button", { class: "btn danger solid mt-2" },
    Icon("upload"), "Restore my clinic data");
  btn.addEventListener("click", async () => {
    const f = fileInp.files && fileInp.files[0];
    const pw = pwInp.value || "";
    if (!f) { toast("Pick a backup file first.", "error"); return; }
    if (!pw) { toast("Enter your password.", "error"); return; }

    const ok = await confirmDialog({
      title: "Restore clinic data?",
      message:
        "This will delete every current patient and prescription in your " +
        "clinic and replace them with what's in " + f.name + ". " +
        "Other doctors on the platform are unaffected. This isn't undoable " +
        "from inside the app — make sure you've already downloaded a fresh " +
        "backup as a rollback. Continue?",
      confirmLabel: "Yes, restore",
      cancelLabel: "Cancel",
      danger: true,
    });
    if (!ok) return;

    const fd = new FormData();
    fd.append("file", f);
    fd.append("password", pw);
    btn.disabled = true;
    btn.textContent = "Restoring…";
    try {
      const r = await fetch("/api/my_restore", { method: "POST", body: fd });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `Restore failed (${r.status})`);
      let msg = `Restored ${data.patients_restored} patients, ` +
                `${data.prescriptions_restored} prescriptions.`;
      if (data.prescriptions_skipped) {
        msg += ` (${data.prescriptions_skipped} orphaned Rx skipped.)`;
      }
      toast(msg, "success");
      // Reload so the dashboard, patient list, and counts reflect the restore.
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) {
      toast(e.message, "error");
      btn.disabled = false;
      btn.textContent = "";
      btn.appendChild(Icon("upload"));
      btn.appendChild(document.createTextNode(" Restore my clinic data"));
    }
  });
  restore.appendChild(btn);
  card.appendChild(restore);

  return card;
}

// ----------------------------------------------------------------------------
// Whole-DB backup card (super-admin only)
// ----------------------------------------------------------------------------
function buildWholeDBCard() {
  const card = ce("div", { class: "card" });
  card.appendChild(ce("div", { class: "card-head" },
    ce("h2", {}, "Whole-DB backup (platform)"),
    ce("span", {
      style: {
        marginLeft: "10px", padding: "2px 8px", borderRadius: "999px",
        background: "#fef3c7", color: "#92400e",
        fontSize: "11px", fontWeight: "600", letterSpacing: "0.04em",
      },
    }, "SUPER-ADMIN")));
  card.appendChild(ce("p", { class: "muted",
    style: { lineHeight: "1.5", margin: "0 0 12px" } },
    "Download the entire SQLite database — every tenant, every patient, " +
    "every prescription. Use this for full-platform disaster recovery. " +
    "Individual doctors should use ", ce("b", {}, "Backup my clinic"),
    " above instead."));
  card.appendChild(ce("a", {
    class: "btn secondary mt-2", href: "/api/backup",
  }, Icon("download"), "Download whole-DB backup"));
  return card;
}

// ----------------------------------------------------------------------------
// Restore-from-backup card (super-admin only)
// ----------------------------------------------------------------------------
function buildRestoreCard() {
  const card = ce("div", { class: "card" });
  card.appendChild(ce("div", { class: "card-head" },
    ce("h2", {}, "Restore whole-DB backup (platform)"),
    ce("span", {
      style: {
        marginLeft: "10px", padding: "2px 8px", borderRadius: "999px",
        background: "#fef2f2", color: "#dc2626",
        fontSize: "11px", fontWeight: "600", letterSpacing: "0.04em",
      },
    }, "DESTRUCTIVE")));

  card.appendChild(ce("p", { class: "muted",
    style: { lineHeight: "1.5", margin: "0 0 8px" } },
    ce("b", {}, "This replaces the entire database — every tenant, every patient, every prescription."),
    " Use only when recovering from a real failure. We'll auto-snapshot the current DB before swapping, so a mistake is recoverable from the host's filesystem."));

  card.appendChild(ce("p", { class: "muted",
    style: { lineHeight: "1.5", margin: "0 0 12px" } },
    "Tip: download a fresh backup first (button above) so you have a clean rollback point."));

  // File picker
  const fileField = ce("div", { class: "field", style: { marginBottom: "12px" }});
  fileField.appendChild(ce("label", {}, "Backup file (.db)"));
  const fileInp = ce("input", {
    type: "file", accept: ".db,application/octet-stream,application/x-sqlite3",
  });
  fileField.appendChild(fileInp);
  card.appendChild(fileField);

  // Password
  const pwField = ce("div", { class: "field", style: { marginBottom: "12px" }});
  pwField.appendChild(ce("label", {}, "Your super-admin password"));
  const pwInp = ce("input", {
    type: "password", autocomplete: "current-password",
    placeholder: "Re-enter to confirm",
  });
  pwField.appendChild(pwInp);
  card.appendChild(pwField);

  const btn = ce("button", { class: "btn danger solid mt-2" },
    Icon("upload"), "Restore database");
  btn.addEventListener("click", async () => {
    const f = fileInp.files && fileInp.files[0];
    const pw = pwInp.value || "";
    if (!f) { toast("Pick a backup file first.", "error"); return; }
    if (!pw) { toast("Enter your password.", "error"); return; }

    const ok = await confirmDialog({
      title: "Restore from backup?",
      message:
        "This will overwrite the live database with " + f.name +
        ". Every current tenant's data will be replaced by what's in the file. " +
        "We'll save a snapshot of the current DB on disk first, but this is " +
        "not undoable from inside the app. Continue?",
      confirmLabel: "Yes, restore",
      cancelLabel: "Cancel",
      danger: true,
    });
    if (!ok) return;

    const fd = new FormData();
    fd.append("file", f);
    fd.append("password", pw);
    btn.disabled = true;
    btn.textContent = "Restoring…";
    try {
      const r = await fetch("/api/restore_backup", { method: "POST", body: fd });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `Restore failed (${r.status})`);
      toast(`Restored. ${data.tenants_restored} tenants in the new database. ` +
            "Logging you out…", "success");
      // The session belongs to the OLD database — force re-login against
      // the restored one. Small delay so the toast is readable.
      setTimeout(() => { window.location.href = "/logout"; }, 1500);
    } catch (e) {
      toast(e.message, "error");
      btn.disabled = false;
      btn.textContent = "";
      btn.appendChild(Icon("upload"));
      btn.appendChild(document.createTextNode(" Restore database"));
    }
  });
  card.appendChild(btn);

  return card;
}

// ----------------------------------------------------------------------------
// Feedback — doctor view (submit + see my tenant's submissions)
// ----------------------------------------------------------------------------
const FEEDBACK_STATUS_LABELS = {
  open: "Open",
  planned: "Planned",
  in_progress: "In progress",
  done: "Done",
  wont_fix: "Won't fix",
};
const FEEDBACK_STATUS_TONE = {
  open:        { bg: "#f4f4f5", fg: "#52525b" },
  planned:     { bg: "#dbeafe", fg: "#1e40af" },
  in_progress: { bg: "#fef3c7", fg: "#92400e" },
  done:        { bg: "#dcfce7", fg: "#166534" },
  wont_fix:    { bg: "#fee2e2", fg: "#991b1b" },
};
const FEEDBACK_KIND_LABELS = {
  bug:     "Bug",
  feature: "Feature request",
  other:   "Other",
};

function statusPill(status) {
  const tone = FEEDBACK_STATUS_TONE[status] || FEEDBACK_STATUS_TONE.open;
  return ce("span", {
    style: {
      display: "inline-block", padding: "2px 9px", borderRadius: "999px",
      background: tone.bg, color: tone.fg,
      fontSize: "11px", fontWeight: "600", letterSpacing: "0.02em",
    },
  }, FEEDBACK_STATUS_LABELS[status] || status);
}

function kindChip(kind) {
  const map = {
    bug:     { bg: "#fef2f2", fg: "#dc2626" },
    feature: { bg: "#eff6ff", fg: "#2563eb" },
    other:   { bg: "#f4f4f5", fg: "#52525b" },
  };
  const t = map[kind] || map.other;
  return ce("span", {
    style: {
      display: "inline-block", padding: "2px 9px", borderRadius: "6px",
      background: t.bg, color: t.fg,
      fontSize: "11px", fontWeight: "600",
    },
  }, FEEDBACK_KIND_LABELS[kind] || kind);
}

// ----------------------------------------------------------------------------
// Updates hub — single sidebar entry hosting three sub-tabs:
//   - "What's New" (product updates feed; super-admin authors entries)
//   - "Send feedback" (existing renderFeedback)
//   - "Developer" (existing renderDeveloper — audit log + diagnostics)
// State for the active sub-tab lives in state.updatesSubTab and survives
// across re-renders within a session (lost on hard reload — fine).
// ----------------------------------------------------------------------------
async function renderUpdatesHub(main) {
  if (!state.updatesSubTab) state.updatesSubTab = "whats_new";

  const SUBTABS = [
    { key: "whats_new",  label: "What's New",    render: renderProductUpdates },
    { key: "feedback",   label: "Send feedback", render: renderFeedback },
    { key: "developer",  label: "Developer",     render: renderDeveloper },
  ];
  const active = SUBTABS.find((t) => t.key === state.updatesSubTab) || SUBTABS[0];

  topbar(main, "Updates",
    "What's new in the app, send feedback, and view the audit log.",
    [], { hideLangToggle: true });

  // Sub-tab strip
  const strip = ce("div", {
    style: {
      display: "flex", gap: "4px", borderBottom: "1px solid var(--hairline)",
      marginBottom: "16px",
    },
  });
  for (const t of SUBTABS) {
    const isActive = t.key === active.key;
    const btn = ce("button", {
      class: "btn ghost",
      style: {
        borderRadius: "0", padding: "10px 16px",
        borderBottom: isActive ? "2px solid var(--accent)" : "2px solid transparent",
        marginBottom: "-1px",
        color: isActive ? "var(--ink-1)" : "var(--ink-3)",
        fontWeight: isActive ? "600" : "500",
        background: "transparent",
      },
      onclick: () => {
        state.updatesSubTab = t.key;
        renderApp();
      },
    }, t.label);
    strip.appendChild(btn);
  }
  main.appendChild(strip);

  const content = ce("div");
  main.appendChild(content);
  await active.render(content, { embedded: true });
}


// ----------------------------------------------------------------------------
// What's New — product updates feed
// ----------------------------------------------------------------------------
const PRODUCT_UPDATE_KIND_LABELS = {
  feature: "Feature", fix: "Fix", announcement: "Announcement",
};
const PRODUCT_UPDATE_KIND_TONE = {
  feature:      { bg: "#ecfdf5", fg: "#047857" },
  fix:          { bg: "#eff6ff", fg: "#2563eb" },
  announcement: { bg: "#fef3c7", fg: "#92400e" },
};

function productUpdateKindChip(kind) {
  const t = PRODUCT_UPDATE_KIND_TONE[kind] || PRODUCT_UPDATE_KIND_TONE.feature;
  return ce("span", {
    style: {
      display: "inline-block", padding: "2px 9px", borderRadius: "6px",
      background: t.bg, color: t.fg,
      fontSize: "11px", fontWeight: "600",
    },
  }, PRODUCT_UPDATE_KIND_LABELS[kind] || kind);
}

async function renderProductUpdates(main, opts = {}) {
  // Mark all currently-published updates as seen as soon as the doctor
  // opens this view — clears the sidebar badge.
  api("/api/product_updates/mark_seen", { method: "POST" })
    .then(() => refreshCounts(true))
    .catch(() => {});

  const isSuper = !!(state.admin && state.admin.super_admin);

  // Author panel — super-admin only
  if (isSuper) {
    const authorCard = ce("div", { class: "card mb-3" });
    authorCard.appendChild(ce("div", { class: "card-head" },
      ce("h2", {}, "Post a new update")));

    const row1 = ce("div", { class: "form-row cols-2",
      style: { padding: "0 18px", marginBottom: "10px" }});
    const kindField = ce("div", { class: "field" });
    kindField.appendChild(ce("label", {}, "Kind"));
    const kindSel = ce("select",
      ce("option", { value: "feature" }, "Feature"),
      ce("option", { value: "fix" }, "Fix"),
      ce("option", { value: "announcement" }, "Announcement"));
    kindField.appendChild(kindSel);
    row1.appendChild(kindField);

    const titleField = ce("div", { class: "field" });
    titleField.appendChild(ce("label", {}, "Title"));
    const titleInp = ce("input", {
      placeholder: "Short headline, e.g. \"Restore-from-backup added\"",
      maxLength: 200,
    });
    titleField.appendChild(titleInp);
    row1.appendChild(titleField);
    authorCard.appendChild(row1);

    const bodyField = ce("div", { class: "field",
      style: { padding: "0 18px", marginBottom: "10px" }});
    bodyField.appendChild(ce("label", {}, "Details"));
    const bodyInp = ce("textarea", {
      rows: 5, maxLength: 8000,
      placeholder: "What changed and why doctors should care. Plain text; line breaks preserved.",
    });
    bodyField.appendChild(bodyInp);
    authorCard.appendChild(bodyField);

    const postBtn = ce("button", {
      class: "btn primary",
      style: { margin: "0 18px 18px" },
    }, Icon("save"), "Post update");
    postBtn.addEventListener("click", async () => {
      const title = (titleInp.value || "").trim();
      const body = (bodyInp.value || "").trim();
      if (!title) { toast("Title is required.", "error"); return; }
      if (!body) { toast("Details required.", "error"); return; }
      postBtn.disabled = true;
      try {
        await api("/api/product_updates", { method: "POST",
          body: { kind: kindSel.value, title, body } });
        toast("Posted.", "success");
        titleInp.value = ""; bodyInp.value = ""; kindSel.value = "feature";
        refreshList();
      } catch (e) {
        toast(e.message, "error");
      } finally { postBtn.disabled = false; }
    });
    authorCard.appendChild(postBtn);
    main.appendChild(authorCard);
  }

  // Updates list
  const listCard = ce("div", { class: "card" });
  listCard.appendChild(ce("div", { class: "card-head" },
    ce("h2", {}, "What's new")));
  const listBody = ce("div", { style: { padding: "0 18px 18px" }});
  listCard.appendChild(listBody);
  main.appendChild(listCard);

  async function refreshList() {
    listBody.innerHTML = "";
    let resp;
    try {
      resp = await api("/api/product_updates");
    } catch (e) {
      listBody.appendChild(ce("p", { class: "muted" },
        "Couldn't load: " + e.message));
      return;
    }
    const items = resp.updates || [];
    if (!items.length) {
      listBody.appendChild(ce("p", { class: "muted text-sm",
        style: { padding: "16px 0" }},
        isSuper
          ? "No updates yet. Use the form above to post the first one."
          : "Nothing new yet — check back soon."));
      return;
    }
    const lastSeen = resp.last_seen_update_id || 0;
    for (const it of items) {
      const isUnread = it.id > lastSeen;
      listBody.appendChild(productUpdateRow(it, isSuper, isUnread, refreshList));
    }
  }
  refreshList();
}

function productUpdateRow(it, isSuper, isUnread, reload) {
  const row = ce("div", {
    style: {
      padding: "14px 0", borderBottom: "1px solid var(--hairline)",
    },
  });
  row.appendChild(ce("div", {
    style: { display: "flex", gap: "10px", alignItems: "center",
             marginBottom: "6px", flexWrap: "wrap" },
  },
    productUpdateKindChip(it.kind),
    ce("span", { style: { fontWeight: "600" }}, it.title),
    isUnread ? ce("span", {
      style: {
        background: "#dc2626", color: "#fff", padding: "1px 7px",
        borderRadius: "999px", fontSize: "10px", fontWeight: "600",
        letterSpacing: "0.04em",
      },
    }, "NEW") : null,
    ce("span", { class: "muted text-sm",
      style: { marginLeft: "auto" }},
      formatLocalDateTime(it.published_at))));
  row.appendChild(ce("div", {
    class: "muted text-sm",
    style: { whiteSpace: "pre-wrap", lineHeight: "1.6" },
  }, it.body));

  if (isSuper) {
    const actions = ce("div", {
      style: { display: "flex", gap: "8px", marginTop: "10px" },
    });
    actions.appendChild(ce("button", {
      class: "btn ghost text-sm",
      onclick: () => openEditUpdateModal(it, reload),
    }, "Edit"));
    actions.appendChild(ce("button", {
      class: "btn ghost text-sm",
      style: { color: "#dc2626" },
      onclick: async () => {
        if (!(await confirmDialog({
          title: "Delete this update?",
          message: "It will disappear for every doctor who hasn't seen it yet.",
          confirmLabel: "Delete", danger: true,
        }))) return;
        try {
          await api(`/api/product_updates/${it.id}`, { method: "DELETE" });
          toast("Deleted.", "success");
          reload();
        } catch (e) { toast(e.message, "error"); }
      },
    }, "Delete"));
    row.appendChild(actions);
  }

  return row;
}

function openEditUpdateModal(it, reload) {
  const body = ce("div");
  const kindSel = ce("select",
    ce("option", { value: "feature" }, "Feature"),
    ce("option", { value: "fix" }, "Fix"),
    ce("option", { value: "announcement" }, "Announcement"));
  kindSel.value = it.kind;
  body.appendChild(ce("div", { class: "field",
    style: { marginBottom: "12px" }},
    ce("label", {}, "Kind"), kindSel));

  const titleInp = ce("input", { value: it.title, maxLength: 200 });
  body.appendChild(ce("div", { class: "field",
    style: { marginBottom: "12px" }},
    ce("label", {}, "Title"), titleInp));

  const bodyInp = ce("textarea", { rows: 6, maxLength: 8000 });
  bodyInp.value = it.body;
  body.appendChild(ce("div", { class: "field",
    style: { marginBottom: "12px" }},
    ce("label", {}, "Details"), bodyInp));

  openModal({
    title: `Edit update #${it.id}`,
    body, large: true,
    primary: { label: "Save", onclick: async (close) => {
      const title = titleInp.value.trim();
      const newBody = bodyInp.value.trim();
      if (!title || !newBody) { toast("Title and body are required.", "error"); return; }
      try {
        await api(`/api/product_updates/${it.id}`, { method: "PATCH",
          body: { kind: kindSel.value, title, body: newBody }});
        toast("Saved.", "success");
        close();
        reload();
      } catch (e) { toast(e.message, "error"); }
    }},
  });
}


// ----------------------------------------------------------------------------
// renderFeedback runs inside the Updates hub as the "Send feedback" sub-tab.
// When the hub calls it with {embedded:true}, the topbar is suppressed so
// only the hub's parent topbar shows.
async function renderFeedback(main, opts = {}) {
  if (!opts.embedded) {
    // Standalone (kept for any direct routing, but the sidebar now goes
    // through the hub).
    topbar(main, "Feedback",
      "Report a bug or suggest a feature. The platform admin reviews these.",
      [], { hideLangToggle: true });
  }

  // ----- Submit form ---------------------------------------------------------
  const card = ce("div", { class: "card mb-4" });
  card.appendChild(ce("div", { class: "card-head" },
    ce("h2", {}, "Submit feedback")));

  const row1 = ce("div", { class: "form-row cols-2",
    style: { padding: "0 18px", marginBottom: "12px" }});
  const kindField = ce("div", { class: "field" });
  kindField.appendChild(ce("label", {}, "Kind"));
  const kindSel = ce("select",
    ce("option", { value: "bug" }, "Bug"),
    ce("option", { value: "feature" }, "Feature request"),
    ce("option", { value: "other" }, "Other"));
  kindField.appendChild(kindSel);
  row1.appendChild(kindField);

  const titleField = ce("div", { class: "field" });
  titleField.appendChild(ce("label", {}, "Title"));
  const titleInp = ce("input", {
    placeholder: "Short summary, e.g. \"Vitals don't save in °C\"",
    maxLength: 200,
  });
  titleField.appendChild(titleInp);
  row1.appendChild(titleField);
  card.appendChild(row1);

  const bodyField = ce("div", { class: "field",
    style: { padding: "0 18px", marginBottom: "12px" }});
  bodyField.appendChild(ce("label", {}, "Description"));
  const bodyInp = ce("textarea", {
    rows: 6, maxLength: 8000,
    placeholder: "What happened, what you expected, steps to reproduce. " +
                 "For feature requests: what you'd like and why.",
  });
  bodyField.appendChild(bodyInp);
  card.appendChild(bodyField);

  const submitBtn = ce("button", {
    class: "btn primary",
    style: { margin: "0 18px 18px" },
  }, Icon("save"), "Submit feedback");
  card.appendChild(submitBtn);
  main.appendChild(card);

  // ----- My submissions ------------------------------------------------------
  const list = ce("div", { class: "card" });
  list.appendChild(ce("div", { class: "card-head" },
    ce("h2", {}, "My submissions")));
  const listBody = ce("div", { style: { padding: "0 18px 18px" }});
  list.appendChild(listBody);
  main.appendChild(list);

  async function reload() {
    listBody.innerHTML = "";
    let resp;
    try {
      resp = await api("/api/feedback");
    } catch (e) {
      listBody.appendChild(ce("p", { class: "muted" }, "Couldn't load: " + e.message));
      return;
    }
    const items = resp.feedback || [];
    if (!items.length) {
      listBody.appendChild(ce("p", { class: "muted text-sm",
        style: { padding: "12px 0" }},
        "No submissions yet. Use the form above to report a bug or request a feature."));
      return;
    }
    for (const it of items) {
      const card = ce("div", {
        style: {
          padding: "14px 0", borderBottom: "1px solid var(--hairline)",
        },
      });
      card.appendChild(ce("div", {
        style: { display: "flex", gap: "8px", alignItems: "center",
                 marginBottom: "6px", flexWrap: "wrap" },
      }, kindChip(it.kind), statusPill(it.status),
         ce("span", { class: "muted text-sm",
           style: { marginLeft: "auto" }},
           formatLocalDateTime(it.created_at))));
      card.appendChild(ce("div", {
        style: { fontWeight: "600", marginBottom: "4px" },
      }, it.title));
      card.appendChild(ce("div", {
        class: "muted text-sm",
        style: { whiteSpace: "pre-wrap", lineHeight: "1.55" },
      }, it.body));
      if (it.admin_reply) {
        card.appendChild(ce("div", {
          style: {
            marginTop: "10px", padding: "10px 12px",
            background: "#eff6ff", borderRadius: "8px",
            borderLeft: "3px solid #2563eb",
          },
        },
          ce("div", { class: "text-sm bold",
            style: { color: "#1e40af", marginBottom: "4px" }},
            "Reply from platform admin"),
          ce("div", { class: "text-sm",
            style: { whiteSpace: "pre-wrap", lineHeight: "1.55" }},
            it.admin_reply)));
      }
      listBody.appendChild(card);
    }
  }

  submitBtn.addEventListener("click", async () => {
    const kind = kindSel.value;
    const title = (titleInp.value || "").trim();
    const body = (bodyInp.value || "").trim();
    if (!title) { toast("Please add a title.", "error"); return; }
    if (!body)  { toast("Please add a description.", "error"); return; }
    submitBtn.disabled = true;
    try {
      await api("/api/feedback", { method: "POST",
        body: { kind, title, body } });
      toast("Thanks — submitted.", "success");
      titleInp.value = ""; bodyInp.value = ""; kindSel.value = "bug";
      reload();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      submitBtn.disabled = false;
    }
  });

  reload();
}

// Best-effort local-time formatter — falls back to raw if Date can't parse.
function formatLocalDateTime(iso) {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  } catch { return iso; }
}

// ----------------------------------------------------------------------------
// Feedback — super-admin triage queue
// ----------------------------------------------------------------------------
async function renderAdminFeedback(main) {
  // Super-admin triage queue — always English (matches the doctor's
  // submission page).
  topbar(main, "All feedback",
    "Triage queue across every tenant. You're the only one who sees this.",
    [], { hideLangToggle: true });

  if (!(state.admin && state.admin.super_admin)) {
    main.appendChild(ce("p", { class: "muted",
      style: { padding: "20px" }}, "Super-admin only."));
    return;
  }

  // Counts header
  const countsCard = ce("div", { class: "card mb-3" });
  const countsRow = ce("div", {
    style: { display: "flex", gap: "16px", flexWrap: "wrap",
             padding: "16px 18px" },
  });
  countsCard.appendChild(countsRow);
  main.appendChild(countsCard);

  // Filter controls
  const filterCard = ce("div", { class: "card mb-3" });
  const filterRow = ce("div", { class: "form-row cols-3",
    style: { padding: "16px 18px", alignItems: "end" }});

  const statusField = ce("div", { class: "field" });
  statusField.appendChild(ce("label", {}, "Status"));
  const statusSel = ce("select", ce("option", { value: "" }, "All statuses"));
  ["open","planned","in_progress","done","wont_fix"].forEach((s) =>
    statusSel.appendChild(ce("option", { value: s }, FEEDBACK_STATUS_LABELS[s])));
  statusField.appendChild(statusSel);
  filterRow.appendChild(statusField);

  const kindField = ce("div", { class: "field" });
  kindField.appendChild(ce("label", {}, "Kind"));
  const kindSel = ce("select",
    ce("option", { value: "" }, "All kinds"),
    ce("option", { value: "bug" }, "Bug"),
    ce("option", { value: "feature" }, "Feature request"),
    ce("option", { value: "other" }, "Other"));
  kindField.appendChild(kindSel);
  filterRow.appendChild(kindField);

  const refreshBtn = ce("button", { class: "btn secondary" },
    Icon("save"), "Refresh");
  filterRow.appendChild(ce("div", { class: "field" }, refreshBtn));
  filterCard.appendChild(filterRow);
  main.appendChild(filterCard);

  // List
  const listCard = ce("div", { class: "card" });
  const listBody = ce("div", { style: { padding: "0 18px 18px" }});
  listCard.appendChild(listBody);
  main.appendChild(listCard);

  async function reload() {
    listBody.innerHTML = "";
    countsRow.innerHTML = "";

    const params = new URLSearchParams();
    if (statusSel.value) params.set("status", statusSel.value);
    if (kindSel.value) params.set("kind", kindSel.value);
    const url = "/api/admin/feedback" + (params.toString() ? "?" + params : "");

    let resp;
    try {
      resp = await api(url);
    } catch (e) {
      listBody.appendChild(ce("p", { class: "muted" }, "Couldn't load: " + e.message));
      return;
    }

    // Counts header
    const counts = resp.counts || {};
    const tot = Object.values(counts).reduce((a, b) => a + b, 0);
    countsRow.appendChild(ce("div", {
      style: { fontSize: "13px", color: "var(--ink-3)" }},
      ce("div", { class: "bold",
        style: { fontSize: "22px", color: "var(--ink-1)" }}, String(tot)),
      "Total"));
    for (const s of ["open","planned","in_progress","done","wont_fix"]) {
      const tone = FEEDBACK_STATUS_TONE[s];
      countsRow.appendChild(ce("div", {
        style: { fontSize: "13px", color: tone.fg }},
        ce("div", { class: "bold",
          style: { fontSize: "22px" }}, String(counts[s] || 0)),
        FEEDBACK_STATUS_LABELS[s]));
    }

    const items = resp.feedback || [];
    if (!items.length) {
      listBody.appendChild(ce("p", { class: "muted text-sm",
        style: { padding: "16px 0" }},
        "No feedback matching this filter."));
      return;
    }
    for (const it of items) {
      listBody.appendChild(adminFeedbackRow(it, reload));
    }
  }

  statusSel.addEventListener("change", reload);
  kindSel.addEventListener("change", reload);
  refreshBtn.addEventListener("click", reload);
  reload();
}

function adminFeedbackRow(it, reload) {
  const row = ce("div", {
    style: {
      padding: "14px 0", borderBottom: "1px solid var(--hairline)",
    },
  });
  row.appendChild(ce("div", {
    style: { display: "flex", gap: "8px", alignItems: "center",
             marginBottom: "6px", flexWrap: "wrap" },
  },
    kindChip(it.kind),
    statusPill(it.status),
    ce("span", { class: "muted text-sm" },
      ce("b", {}, it.tenant_display_name || it.tenant_slug || "?"),
      it.tenant_specialty ? ` · ${it.tenant_specialty}` : "",
      it.user_username ? ` · ${it.user_username}` : ""),
    ce("span", { class: "muted text-sm",
      style: { marginLeft: "auto" }},
      formatLocalDateTime(it.created_at))));
  row.appendChild(ce("div", {
    style: { fontWeight: "600", marginBottom: "4px" },
  }, it.title));
  row.appendChild(ce("div", {
    class: "muted text-sm",
    style: { whiteSpace: "pre-wrap", lineHeight: "1.55", marginBottom: "10px" },
  }, it.body));

  // Triage controls
  const controls = ce("div", {
    style: { display: "flex", gap: "8px", flexWrap: "wrap",
             alignItems: "end", marginTop: "8px" },
  });
  const sStatus = ce("select");
  ["open","planned","in_progress","done","wont_fix"].forEach((s) => {
    const opt = ce("option", { value: s }, FEEDBACK_STATUS_LABELS[s]);
    if (s === it.status) opt.selected = true;
    sStatus.appendChild(opt);
  });
  controls.appendChild(ce("div", { class: "field",
    style: { minWidth: "150px" }},
    ce("label", { style: { fontSize: "11px" }}, "Status"), sStatus));

  const reply = ce("textarea", {
    rows: 2, placeholder: "Reply visible to the doctor (optional)",
  });
  reply.value = it.admin_reply || "";
  controls.appendChild(ce("div", { class: "field",
    style: { flex: 1, minWidth: "240px" }},
    ce("label", { style: { fontSize: "11px" }}, "Reply"), reply));

  const saveBtn = ce("button", { class: "btn primary" }, "Save");
  saveBtn.addEventListener("click", async () => {
    saveBtn.disabled = true;
    try {
      const body = {};
      if (sStatus.value !== it.status) body.status = sStatus.value;
      if ((reply.value || "") !== (it.admin_reply || "")) {
        body.admin_reply = reply.value;
      }
      if (!Object.keys(body).length) { toast("Nothing changed.", "info"); return; }
      await api(`/api/admin/feedback/${it.id}`, { method: "PATCH", body });
      toast("Updated.", "success");
      reload();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      saveBtn.disabled = false;
    }
  });
  controls.appendChild(ce("div", { class: "field" }, saveBtn));
  row.appendChild(controls);

  return row;
}

// ----------------------------------------------------------------------------
// Shared helpers (topbar, modal)
// ----------------------------------------------------------------------------
function topbar(main, title, subtitle, actions, opts = {}) {
  const tb = ce("div", { class: "topbar" });
  tb.appendChild(ce("div", {},
    ce("h1", {}, title),
    subtitle ? ce("div", { class: "subtitle" }, subtitle) : null));
  // The global language toggle sits as the FIRST action in topbars where
  // language matters (forms, single-doc views). It's hidden on listing
  // pages that already show both languages inline (Snippets, Medicines,
  // Prescriptions) — the toggle would be confusing there.
  const allActions = opts.hideLangToggle
    ? (actions || []).filter(Boolean)
    : [langToggle(), ...(actions || []).filter(Boolean)];
  tb.appendChild(ce("div", { class: "topbar-actions" }, ...allActions));
  main.appendChild(tb);
}

// Apple-style segmented control: EN | বাংলা. Persists immediately and
// re-renders the active view via setLang().
function langToggle() {
  const wrap = ce("div", { class: "lang-toggle",
    title: "Switch language / ভাষা পরিবর্তন" });
  const mkBtn = (val, label) => ce("button", {
    class: "lang-btn" + (state.lang === val ? " active" : ""),
    onclick: () => setLang(val),
  }, label);
  wrap.appendChild(mkBtn("en", "EN"));
  wrap.appendChild(mkBtn("bn", "বাংলা"));
  return wrap;
}

// ----------------------------------------------------------------------------
// Super-admin impersonation picker — modal for switching into another
// tenant's clinic. Lists every tenant on the platform and asks the
// super-admin to re-enter their own password before switching (extra
// friction for a sensitive action).
// ----------------------------------------------------------------------------
async function openImpersonationPicker() {
  let resp;
  try {
    resp = await api("/api/admin/tenants");
  } catch (e) {
    toast(e.message, "error");
    return;
  }
  const tenants = resp.tenants || [];
  if (!tenants.length) {
    toast("No tenants on the platform yet.", "info");
    return;
  }

  const body = ce("div", { class: "impersonate-picker" });
  body.appendChild(ce("p", { class: "muted text-sm",
    style: { marginBottom: "16px" }},
    "Pick a doctor to view as. Re-enter your own password to confirm — " +
    "every action is logged in the audit trail."));

  // Platform capacity — surface so the super-admin knows when we're
  // approaching the signup cap (set via CLINIC_MAX_TENANTS).
  const cap = resp.capacity;
  if (cap && typeof cap.max === "number") {
    const nearCap = cap.used >= Math.floor(cap.max * 0.8);
    const atCap = cap.at_cap;
    const tone = atCap ? "#dc2626" : (nearCap ? "#92400e" : "var(--ink-3)");
    body.appendChild(ce("div", {
      class: "text-sm",
      style: {
        marginBottom: "16px",
        padding: "8px 12px",
        borderRadius: "8px",
        background: atCap ? "#fef2f2" : (nearCap ? "#fef3c7" : "#f4f4f5"),
        color: tone,
        fontWeight: atCap ? "600" : "400",
      },
    }, atCap
      ? `Platform at capacity — ${cap.used} of ${cap.max} clinics. Sign-ups paused.`
      : `Platform usage — ${cap.used} of ${cap.max} clinics (${cap.remaining} remaining).`));
  }

  // Tenant list — radio-style; click selects.
  let selectedTid = null;
  const list = ce("div", { class: "impersonate-tenant-list" });
  for (const t of tenants) {
    const row = ce("div", {
      class: "impersonate-tenant-row",
      onclick: () => {
        selectedTid = t.id;
        Array.from(list.children).forEach((el) =>
          el.classList.toggle("active", el.dataset.tid === String(t.id)));
      },
      dataset: { tid: String(t.id) },
    },
      ce("div", {},
        ce("div", { class: "bold" }, t.display_name || t.slug),
        ce("div", { class: "muted text-sm" },
          (t.specialty ? `${t.specialty} · ` : "") +
          `${t.patient_count} patients · ${t.rx_count} prescriptions` +
          (t.owner_username ? ` · login: ${t.owner_username}` : "")),
      ),
    );
    list.appendChild(row);
  }
  body.appendChild(list);

  // Password field
  const pwField = ce("div", { class: "field",
    style: { marginTop: "16px" }});
  pwField.appendChild(ce("label", {}, "Your password"));
  const pwInp = ce("input", {
    type: "password", autocomplete: "current-password",
    placeholder: "Confirm with your super-admin password",
  });
  pwField.appendChild(pwInp);
  body.appendChild(pwField);

  openModal({
    title: "View another doctor's clinic",
    body, large: false,
    primary: { label: "Switch", onclick: async (close) => {
      if (!selectedTid) { toast("Pick a doctor first.", "error"); return; }
      const password = pwInp.value;
      if (!password) { toast("Password required.", "error"); return; }
      try {
        await api("/api/admin/impersonate", {
          method: "POST",
          body: { tenant_id: selectedTid, password },
        });
        // Hard reload so every cached state (medCache, templates, counts,
        // sidebar branding) is fresh from the impersonated tenant.
        location.reload();
      } catch (e) {
        toast(e.message || "Could not switch.", "error");
      }
    }},
  });

  // Auto-focus password if a tenant is already pre-selected
  setTimeout(() => list.querySelector(".impersonate-tenant-row")?.click(), 0);
}


// In-app replacement for the browser's native window.confirm. Returns a
// Promise that resolves to true (confirmed) or false (cancelled / dismissed).
//
// Usage:
//   if (!(await confirmDialog({ title: "Delete patient?",
//                               message: "This also removes all prescriptions.",
//                               confirmLabel: "Delete", danger: true })))
//     return;
function confirmDialog({
  title = "Are you sure?",
  message = "",
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    let resolved = false;
    const finish = (val) => { if (!resolved) { resolved = true; close(); resolve(val); } };

    const back = ce("div", { class: "modal-backdrop confirm-backdrop",
      onclick: (e) => { if (e.target === back) finish(false); }});
    const modal = ce("div", { class: "modal confirm-modal" });

    modal.appendChild(ce("div", { class: "modal-head" },
      ce("h3", {}, title),
      ce("button", { class: "icon-btn", onclick: () => finish(false) }, "×")));

    if (message) {
      modal.appendChild(ce("div", { class: "modal-body" },
        ce("p", { style: { margin: 0, color: "var(--ink-2)",
                           fontSize: "13px", lineHeight: "1.55" }},
          message)));
    }

    const foot = ce("div", { class: "modal-foot" });
    foot.appendChild(ce("button", { class: "btn ghost",
      onclick: () => finish(false) }, cancelLabel));
    foot.appendChild(ce("button", {
      class: `btn ${danger ? "danger solid" : "primary"}`,
      onclick: () => finish(true),
    }, confirmLabel));
    modal.appendChild(foot);

    back.appendChild(modal);
    document.body.appendChild(back);

    // Esc cancels, Enter confirms (after a tick so a stray Enter from the
    // previous focus doesn't auto-confirm).
    function onKey(e) {
      if (e.key === "Escape") { e.preventDefault(); finish(false); }
      else if (e.key === "Enter") { e.preventDefault(); finish(true); }
    }
    setTimeout(() => document.addEventListener("keydown", onKey), 50);
    function close() {
      document.removeEventListener("keydown", onKey);
      back.remove();
    }
  });
}


// ----------------------------------------------------------------------------
// Quick Switcher (⌘K) — Spotlight for the clinic.
// One surface to find a patient, jump to a medicine, or open a template
// from anywhere in the app. Patients are searched live against the API
// (capped server-side at 200); medicines and templates are filtered
// in-memory from state.medCache / state.templates which are already
// preloaded at boot.
// ----------------------------------------------------------------------------
async function openQuickSwitcher() {
  const back = ce("div", { class: "qsw-backdrop",
    onclick: (e) => { if (e.target === back) close(); }});
  const panel = ce("div", { class: "qsw" });
  const inputWrap = ce("div", { class: "qsw-input-wrap" });
  inputWrap.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>`;
  const input = ce("input", {
    class: "qsw-input",
    placeholder: "Find a patient, medicine, or template…",
    autocomplete: "off",
    spellcheck: "false",
  });
  inputWrap.appendChild(input);
  const list = ce("div", { class: "qsw-list" });
  const foot = ce("div", { class: "qsw-foot" },
    ce("span", {}, ce("span", { class: "kbd" }, "↑↓"), "navigate"),
    ce("span", {}, ce("span", { class: "kbd" }, "↵"), "open"),
    ce("span", {}, ce("span", { class: "kbd" }, "esc"), "close"),
  );
  panel.append(inputWrap, list, foot);
  back.appendChild(panel);
  document.body.appendChild(back);
  setTimeout(() => input.focus(), 0);

  let activeIdx = 0;
  let rows = [];           // [{ kind, label, sub, action }]
  let searchSeq = 0;       // monotonic to ignore stale API responses

  // -- Always-on actions: even with empty query, surface the high-value
  // verbs (start a new visit, jump to patients/library). Reads more like
  // a launcher than a search box. --
  function staticActions() {
    return [
      { kind: "Action", label: "Start a new visit", sub: "Blank prescription",
        icon: "plus",
        action: () => navigate({ view: "new_visit", selectedPatientId: null, editingRxId: null })},
      { kind: "Go to", label: "Patients", sub: "Search and manage records",
        icon: "users",
        action: () => navigate("patients") },
      { kind: "Go to", label: "Prescriptions", sub: "All past Rx",
        icon: "files",
        action: () => navigate("prescriptions") },
      { kind: "Go to", label: "Medicines", sub: "Library",
        icon: "pill",
        action: () => navigate("medicines") },
      { kind: "Go to", label: "Templates", sub: "Condition templates",
        icon: "file",
        action: () => navigate("templates") },
      { kind: "Go to", label: "Settings", sub: "Clinic, letterhead, backup",
        icon: "settings",
        action: () => navigate("settings") },
    ];
  }

  function render() {
    list.innerHTML = "";
    if (!rows.length) {
      list.appendChild(ce("div", { class: "qsw-empty" },
        "No results. Try a name, phone, medicine, or condition."));
      return;
    }
    // Group rows by `kind` with section labels for visual rhythm.
    let lastKind = null;
    rows.forEach((r, i) => {
      if (r.kind !== lastKind) {
        list.appendChild(ce("div", { class: "qsw-section-label" }, r.kind));
        lastKind = r.kind;
      }
      const row = ce("div", {
        class: "qsw-row" + (i === activeIdx ? " active" : ""),
        onclick: () => { commit(i); },
        onmouseenter: () => { activeIdx = i; updateActive(); },
      },
        ce("span", { class: "qsw-icon" }, Icon(r.icon || "search", 16)),
        ce("div", { class: "qsw-main" },
          ce("div", { class: "qsw-title" }, r.label),
          r.sub ? ce("div", { class: "qsw-sub" }, r.sub) : null,
        ),
        ce("span", { class: "qsw-kind" }, r.kind),
      );
      row.dataset.idx = String(i);
      list.appendChild(row);
    });
  }

  function updateActive() {
    Array.from(list.querySelectorAll(".qsw-row")).forEach((el) => {
      el.classList.toggle("active", Number(el.dataset.idx) === activeIdx);
    });
    const cur = list.querySelector(".qsw-row.active");
    if (cur) cur.scrollIntoView({ block: "nearest" });
  }

  function commit(idx) {
    const r = rows[idx];
    if (!r) return;
    close();
    try { r.action(); } catch (e) { toast(e.message || "Could not open.", "error"); }
  }

  async function refresh() {
    const q = input.value.trim().toLowerCase();
    activeIdx = 0;
    if (!q) {
      rows = staticActions();
      render();
      return;
    }
    const seq = ++searchSeq;
    // Patient search hits the server; medicine + template filter locally.
    const meds = (state.medCache || []).filter((m) =>
      (m.name || "").toLowerCase().includes(q) ||
      (m.form || "").toLowerCase().includes(q)).slice(0, 8);
    const tpls = (state.templates || []).filter((t) =>
      (t.name || "").toLowerCase().includes(q) ||
      (t.category || "").toLowerCase().includes(q)).slice(0, 6);

    let patients = [];
    try {
      patients = await api(`/api/patients?q=${encodeURIComponent(q)}`);
      patients = (patients || []).slice(0, 8);
    } catch {
      patients = [];
    }
    if (seq !== searchSeq) return;     // a newer query has overtaken us

    rows = [];
    for (const p of patients) {
      const subBits = [];
      if (p.age_display) subBits.push(p.age_display);
      if (p.sex) subBits.push(p.sex);
      if (p.phone) subBits.push(p.phone);
      rows.push({
        kind: "Patient",
        label: p.name,
        sub: subBits.join(" · "),
        icon: "user",
        action: () => openPatientDetail(p.id),
      });
    }
    for (const m of meds) {
      const subBits = [];
      if (m.form) subBits.push(m.form);
      if (m.strength) subBits.push(m.strength);
      rows.push({
        kind: "Medicine",
        label: m.name,
        sub: subBits.join(" · "),
        icon: "pill",
        action: () => navigate("medicines"),
      });
    }
    for (const t of tpls) {
      rows.push({
        kind: "Template",
        label: t.name,
        sub: t.category || "",
        icon: "file",
        action: () => navigate("templates"),
      });
    }
    if (!rows.length) {
      // Fall back to "start a new visit with this name" — turns a no-match
      // into a useful next step instead of a dead end.
      rows.push({
        kind: "Action",
        label: `Start a new visit`,
        sub: `for "${input.value.trim()}"`,
        icon: "plus",
        action: () => {
          state.qswPrefilledName = input.value.trim();   // optional read by NewVisit
          navigate({ view: "new_visit", selectedPatientId: null, editingRxId: null });
        },
      });
    }
    render();
  }

  // Debounce input to avoid hammering /api/patients on every keystroke.
  let debounceT = null;
  input.addEventListener("input", () => {
    clearTimeout(debounceT);
    debounceT = setTimeout(refresh, 110);
  });

  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (rows.length) { activeIdx = (activeIdx + 1) % rows.length; updateActive(); }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (rows.length) { activeIdx = (activeIdx - 1 + rows.length) % rows.length; updateActive(); }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      commit(activeIdx);
      return;
    }
  }
  document.addEventListener("keydown", onKey);

  function close() {
    document.removeEventListener("keydown", onKey);
    back.remove();
  }

  // First paint: show the launcher actions so the surface never feels empty.
  rows = staticActions();
  render();
}


function openModal({ title, body, primary, secondary, large = false }) {
  const back = ce("div", { class: "modal-backdrop", onclick: (e) => { if (e.target === back) close(); }});
  const modal = ce("div", { class: `modal ${large ? "lg" : ""}` });
  const head = ce("div", { class: "modal-head" },
    ce("h3", {}, title),
    ce("button", { class: "icon-btn", onclick: () => close() }, "×"));
  const bodyWrap = ce("div", { class: "modal-body" }, body);
  const foot = ce("div", { class: "modal-foot" });
  if (secondary) {
    foot.appendChild(ce("button", {
      class: `btn ${secondary.danger ? "danger solid" : "secondary"}`,
      onclick: () => secondary.onclick(close) }, secondary.label));
  }
  foot.appendChild(ce("button", { class: "btn ghost", onclick: () => close() }, "Cancel"));
  if (primary) {
    foot.appendChild(ce("button", { class: "btn primary",
      onclick: () => primary.onclick(close) }, primary.label));
  }
  modal.append(head, bodyWrap, foot);
  back.appendChild(modal);
  document.body.appendChild(back);
  // Esc-to-close — only the topmost modal closes per Esc press, so a stack of
  // modals (e.g. detail → edit) peels off one at a time.
  function onKey(e) {
    if (e.key !== "Escape") return;
    const all = document.querySelectorAll(".modal-backdrop");
    if (all[all.length - 1] !== back) return;
    e.preventDefault(); e.stopPropagation();
    close();
  }
  document.addEventListener("keydown", onKey, true);
  function close() { document.removeEventListener("keydown", onKey, true); back.remove(); }
  return close;
}

boot();
