// ============================================================================
// vkbd.js — Bengali input panel: mic orb + InScript virtual keyboard.
// ----------------------------------------------------------------------------
// Default view: mic orb (large gradient circle, tap to dictate). Header
// toggle (⌨) switches to keyboard view. Keyboard view shows a quick-insert
// conjunct strip above the key rows so common যুক্তাক্ষর are one tap away.
//
// All panel buttons use mousedown + e.preventDefault() so focus never leaves
// the target textarea — the cursor stays blinking in the right place.
// ============================================================================

(function () {
  // -------------------------------------------------------------------------
  // Layout — physical keys that map to InScript Bengali characters.
  // -------------------------------------------------------------------------
  const ROW_KEYS = [
    ["`", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="],
    ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p", "[", "]"],
    ["a", "s", "d", "f", "g", "h", "j", "k", "l", ";", "'"],
    ["z", "x", "c", "v", "b", "n", "m", ",", ".", "/"],
  ];

  const FALLBACK_BN = {
    "`":  ["`","~"],  "1":["1","!"], "2":["2","@"], "3":["3","#"], "4":["4","$"],
    "5":["5","%"],    "6":["6","^"], "7":["7","&"], "8":["8","*"], "9":["9","("],
    "0":["0",")"],    "-":["-","ঃ"], "=":["ৃ","ৠ"],
    "q":["ৌ","ঔ"],   "w":["ৈ","ঐ"], "e":["া","আ"], "r":["ী","ঈ"], "t":["ূ","ঊ"],
    "y":["ব","ভ"],   "u":["হ","ঙ"], "i":["গ","ঘ"], "o":["দ","ধ"], "p":["জ","ঝ"],
    "[":["ড","ঢ"],   "]":["়","ঞ"],
    "a":["ো","ও"],   "s":["ে","এ"], "d":["্","অ"], "f":["ি","ই"], "g":["ু","উ"],
    "h":["প","ফ"],   "j":["র","ৰ"], "k":["ক","খ"], "l":["ত","থ"], ";":["চ","ছ"], "'":["ট","ঠ"],
    "z":["ং","ঋ"],   "x":["ঁ","ঁ"], "c":["ম","ণ"], "v":["ন","ন"], "b":["ভ","ব"],
    "n":["ল","ল"],   "m":["স","শ"], ",":[",","ষ"], ".":[".","।"], "/":["য","য়"],
  };
  const FALLBACK_BN_MORE = {
    "`":["ৎ","ঽ"],   "1":["১","ঌ"], "2":["২","ৡ"], "3":["৩","ৢ"], "4":["৪","ৣ"],
    "5":["৫","৵"],   "6":["৬","৶"], "7":["৭","৷"], "8":["৮","৸"], "9":["৯","৹"],
    "0":["০","৺"],   "-":["—","–"], "=":["ৗ","৳"],
    "q":["ৢ","ৣ"],   "w":["ৄ","ৄ"], "e":["“","”"], "r":["‘","’"], "t":["…","…"],
    "a":["±","÷"],   "s":["×","÷"], "d":["÷","×"], "f":["°","′"], "g":["™","©"],
    "h":["≈","≠"],   "j":["≤","≥"], "k":["±","∞"], "l":["α","β"], ";":[":",";"], "'":["'","\""],
    "z":["ৎ","ঌ"],   "x":["ৗ","ৗ"], "c":["©","©"], "v":["✓","✗"], "b":["•","·"],
    "n":["№","₹"],   "m":["Ⓜ","₹"], ",":["“","”"], ".":["।","॥"], "/":["÷","÷"],
  };

  const HINTS = {
    d: "halant", e: "ā", f: "i", r: "ī", g: "u", t: "ū",
    "=": "ṛ", s: "e", w: "ai", a: "o", q: "au",
    z: "anusvara", x: "chandrabindu", "]": "nukta",
  };

  // -------------------------------------------------------------------------
  // Quick conjunct strip — one-tap insert for common যুক্তাক্ষর.
  // char is the Unicode sequence (consonant + halant + consonant).
  // -------------------------------------------------------------------------
  const CONJUNCTS = [
    { char: "ক্ত", tip: "শক্তি"    },
    { char: "প্র", tip: "প্রথম"    },
    { char: "ন্ত", tip: "অন্ত"     },
    { char: "স্ব", tip: "স্বাস্থ্য" },
    { char: "গ্র", tip: "গ্রাম"    },
    { char: "ত্র", tip: "তিনত্র"   },
    { char: "ষ্ট", tip: "কষ্ট"     },
    { char: "ক্ষ", tip: "শিক্ষা"   },
  ];

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------
  let panel      = null;
  let target     = null;
  let blurTimer  = null;
  let physShift  = false;
  let stickyShift = false;
  let moreLayer  = false;
  const keyEls   = new Map();
  let shiftBtn   = null;
  let moreBtn    = null;

  let micMode      = true;
  let micCtrl      = null;
  let micUnsub     = null;
  let inlineMicBtn = null;
  let micStatusEl  = null;
  let micWrap      = null;
  let kbdWrap      = null;
  let modToggleBtn = null;

  // -------------------------------------------------------------------------
  // Inline SVG (loads before app.js — can't use Icon())
  // -------------------------------------------------------------------------
  function svgMic(sz) {
    return `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>`;
  }
  function svgKbd(sz) {
    return `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.001"/><path d="M10 8h.001"/><path d="M14 8h.001"/><path d="M18 8h.001"/><path d="M8 12h.001"/><path d="M12 12h.001"/><path d="M16 12h.001"/><path d="M7 16h10"/></svg>`;
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
  function esc(s) {
    return String(s).replace(/[&<>"']/g, c =>
      ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[c]));
  }

  function safeType(el, ch) {
    if (!el || !ch) return;
    // contentEditable elements have a shimmed .value (set by callers) for
    // dictation, but typing characters must go through execCommand so the
    // caret is preserved. InScript.typeChar only knows input/textarea, so
    // skip it for contentEditable and use execCommand directly.
    const ce = el.isContentEditable === true;
    if (!ce && window.InScript && typeof window.InScript.typeChar === "function") {
      window.InScript.typeChar(el, ch); return;
    }
    el.focus();
    const ok = document.execCommand && document.execCommand("insertText", false, ch);
    if (!ok && !ce) {
      const s = el.selectionStart ?? el.value.length;
      const e = el.selectionEnd   ?? el.value.length;
      el.value = el.value.slice(0, s) + ch + el.value.slice(e);
      el.selectionStart = el.selectionEnd = s + ch.length;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function activeMap() {
    const x = window.InScript || {};
    return moreLayer ? (x.KEY_MAP_BN_MORE || FALLBACK_BN_MORE) : (x.KEY_MAP_BN || FALLBACK_BN);
  }
  function isShifted() { return physShift || stickyShift; }
  function labelFor(key) {
    const e = activeMap()[key];
    if (!e) return key;
    return e[isShifted() ? 1 : 0] || e[0] || key;
  }

  // -------------------------------------------------------------------------
  // Mode switching
  // -------------------------------------------------------------------------
  function toggleMode() { micMode = !micMode; applyMode(); }

  function applyMode() {
    if (!panel) return;
    if (micWrap) micWrap.style.display  = micMode ? "" : "none";
    if (kbdWrap) kbdWrap.style.display  = micMode ? "none" : "";
    if (modToggleBtn) {
      modToggleBtn.innerHTML = micMode ? svgKbd(16) : svgMic(16);
      modToggleBtn.title     = micMode ? "Open keyboard" : "Switch to mic";
      modToggleBtn.classList.toggle("vkbd-toggle-kbd", micMode);
      modToggleBtn.classList.toggle("vkbd-toggle-mic", !micMode);
    }
  }

  function updateMicUI() {
    if (!inlineMicBtn) return;
    const on  = !!(micCtrl && micCtrl.isActive());
    const has = !!micCtrl;
    inlineMicBtn.classList.toggle("recording", on);
    inlineMicBtn.disabled = !has;
    if (micStatusEl) micStatusEl.textContent = on ? "Listening…" : has ? "Tap to speak" : "No mic";
  }

  // -------------------------------------------------------------------------
  // Build the panel (once).
  // -------------------------------------------------------------------------
  function ensurePanel() {
    if (panel) return panel;

    panel = document.createElement("div");
    panel.id = "vkbd-panel";
    panel.className = "vkbd-panel";
    panel.setAttribute("aria-hidden", "true");

    // ── Header ──────────────────────────────────────────────────────────────
    const head = document.createElement("div");
    head.className = "vkbd-head";

    const badge = document.createElement("span");
    badge.className = "vkbd-lang-badge";
    badge.textContent = "বাং";

    const headTitle = document.createElement("span");
    headTitle.className = "vkbd-head-title";
    headTitle.textContent = "InScript";

    modToggleBtn = document.createElement("button");
    modToggleBtn.type = "button";
    modToggleBtn.className = "vkbd-mode-toggle vkbd-toggle-kbd";
    modToggleBtn.title = "Open keyboard";
    modToggleBtn.innerHTML = svgKbd(16);
    modToggleBtn.addEventListener("mousedown", e => { e.preventDefault(); toggleMode(); });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "vkbd-close";
    closeBtn.setAttribute("aria-label", "Hide");
    closeBtn.textContent = "×";
    closeBtn.addEventListener("mousedown", e => { e.preventDefault(); hide(); });

    const headRight = document.createElement("div");
    headRight.className = "vkbd-head-right";
    headRight.append(modToggleBtn, closeBtn);

    head.append(badge, headTitle, headRight);
    panel.appendChild(head);

    // ── Mic panel (default) ─────────────────────────────────────────────────
    micWrap = document.createElement("div");
    micWrap.className = "vkbd-mic-wrap";

    // Outer ring (animated when recording)
    const orbWrap = document.createElement("div");
    orbWrap.className = "vkbd-orb-wrap";

    inlineMicBtn = document.createElement("button");
    inlineMicBtn.type = "button";
    inlineMicBtn.className = "vkbd-orb";
    inlineMicBtn.setAttribute("aria-label", "Dictate");
    inlineMicBtn.innerHTML = svgMic(30);
    inlineMicBtn.addEventListener("mousedown", e => {
      e.preventDefault();
      if (!micCtrl) return;
      micCtrl.toggle();
      updateMicUI();
      if (target) target.focus();
    });

    micStatusEl = document.createElement("div");
    micStatusEl.className = "vkbd-mic-status";
    micStatusEl.textContent = "Tap to speak";

    const micSub = document.createElement("div");
    micSub.className = "vkbd-mic-sub";
    micSub.textContent = "Bengali · English";

    orbWrap.appendChild(inlineMicBtn);
    micWrap.append(orbWrap, micStatusEl, micSub);
    panel.appendChild(micWrap);

    // ── Keyboard panel ──────────────────────────────────────────────────────
    kbdWrap = document.createElement("div");
    kbdWrap.className = "vkbd-kbd-wrap";
    kbdWrap.style.display = "none";

    // Conjunct quick-insert strip
    const strip = document.createElement("div");
    strip.className = "vkbd-conjunct-strip";

    const stripLabel = document.createElement("span");
    stripLabel.className = "vkbd-strip-label";
    stripLabel.textContent = "যুক্তাক্ষর";
    strip.appendChild(stripLabel);

    CONJUNCTS.forEach(({ char, tip }) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "vkbd-conjunct-chip";
      chip.textContent = char;
      chip.title = tip;
      chip.addEventListener("mousedown", e => {
        e.preventDefault();
        if (target) { safeType(target, char); target.focus(); }
      });
      strip.appendChild(chip);
    });
    kbdWrap.appendChild(strip);

    // Character rows
    const rows = document.createElement("div");
    rows.className = "vkbd-rows";

    ROW_KEYS.forEach((row, i) => {
      const r = document.createElement("div");
      r.className = "vkbd-row vkbd-row-" + i;
      row.forEach(key => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "vkbd-key";
        b.dataset.key = key;
        const en = key.length === 1 && /[a-z]/.test(key) ? key.toUpperCase() : key;
        const hint = HINTS[key];
        b.innerHTML =
          `<span class="vkbd-key-en">${esc(en)}</span>` +
          `<span class="vkbd-key-bn">${esc(labelFor(key))}</span>` +
          (hint ? `<span class="vkbd-key-hint">${esc(hint)}</span>` : "");
        b.addEventListener("mousedown", e => {
          e.preventDefault();
          if (target) {
            const ch = labelFor(key);
            if (ch) safeType(target, ch);
            flashKey(key);
            if (stickyShift) { stickyShift = false; refreshLabels(); }
          }
        });
        keyEls.set(key, b);
        r.appendChild(b);
      });
      rows.appendChild(r);
    });

    // Function row
    const fn = document.createElement("div");
    fn.className = "vkbd-fnrow";

    shiftBtn = makeFn("⇧", "vkbd-fn-shift", () => { stickyShift = !stickyShift; refreshLabels(); });
    const back = makeFn("⌫", "vkbd-fn-back", () => {
      if (!target) return;
      target.focus();
      const ok = document.execCommand && document.execCommand("delete", false);
      if (!ok && !target.isContentEditable) {
        const s = target.selectionStart ?? target.value.length;
        const e = target.selectionEnd   ?? target.value.length;
        if (s === e && s === 0) return;
        const c = s === e ? s - 1 : s;
        target.value = target.value.slice(0, c) + target.value.slice(e);
        target.selectionStart = target.selectionEnd = c;
        target.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    moreBtn = makeFn("আরও", "vkbd-fn-more", () => { moreLayer = !moreLayer; refreshLabels(); });
    const space = makeFn("", "vkbd-fn-space", () => { if (target) safeType(target, " "); });
    const micBack = makeFn("", "vkbd-fn-mic", () => toggleMode());
    micBack.innerHTML = svgMic(15);
    const enter = makeFn("⏎", "vkbd-fn-enter", () => {
      if (!target) return;
      const multiline = (target instanceof HTMLTextAreaElement) || target.isContentEditable;
      multiline ? safeType(target, "\n") : target.blur();
    });
    const hide_ = makeFn("Hide", "vkbd-fn-hide", () => hide());

    fn.append(shiftBtn, back, moreBtn, space, micBack, enter, hide_);
    rows.appendChild(fn);
    kbdWrap.appendChild(rows);
    panel.appendChild(kbdWrap);

    document.body.appendChild(panel);
    document.addEventListener("keydown", onKeydown);
    document.addEventListener("keyup",   onKeyup);
    return panel;
  }

  function makeFn(label, cls, cb) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "vkbd-fn " + cls;
    b.textContent = label;
    b.addEventListener("mousedown", e => { e.preventDefault(); cb(); });
    return b;
  }

  // -------------------------------------------------------------------------
  // Labels & flash
  // -------------------------------------------------------------------------
  function refreshLabels() {
    for (const [key, el] of keyEls) {
      const bn = el.querySelector(".vkbd-key-bn");
      if (bn) bn.textContent = labelFor(key);
    }
    if (panel) {
      panel.classList.toggle("shift", isShifted());
      panel.classList.toggle("more", moreLayer);
    }
    if (shiftBtn) shiftBtn.classList.toggle("active", isShifted());
    if (moreBtn)  moreBtn.classList.toggle("active",  moreLayer);
  }

  function onKeydown(e) {
    if (!panel || !panel.classList.contains("show")) return;
    if (e.key === "Shift" && !physShift) { physShift = true; refreshLabels(); return; }
    flashKey((e.key || "").toLowerCase());
  }
  function onKeyup(e) {
    if (e.key === "Shift" && physShift) { physShift = false; refreshLabels(); }
  }
  function flashKey(k) {
    const b = keyEls.get(k);
    if (!b) return;
    b.classList.add("flash");
    setTimeout(() => b.classList.remove("flash"), 130);
  }

  // -------------------------------------------------------------------------
  // Show / hide
  // -------------------------------------------------------------------------
  function show(el) {
    target = el;
    ensurePanel();
    clearTimeout(blurTimer); blurTimer = null;
    el.setAttribute("inputmode", "none");
    panel.classList.add("show");
    panel.setAttribute("aria-hidden", "false");
    document.body.classList.add("vkbd-open");
    applyMode();
    updateMicUI();
    refreshLabels();
  }

  function hide() {
    if (!panel) return;
    panel.classList.remove("show");
    panel.setAttribute("aria-hidden", "true");
    document.body.classList.remove("vkbd-open");
    if (target) target.removeAttribute("inputmode");
    target = null;
    stickyShift = false;
    moreLayer = false;
  }

  // -------------------------------------------------------------------------
  // Auto-wire
  //
  // We accept inputs, textareas, AND contentEditable elements — NV2 builds
  // its rich Rx form out of contentEditable divs (the doctor's notes scroll
  // visually on the paper), and dad needs the same on-screen kbd + mic there.
  // -------------------------------------------------------------------------
  function _isBnTarget(el) {
    if (!el || !el.dataset || el.dataset.bengali !== "on") return false;
    return (el instanceof HTMLInputElement)
        || (el instanceof HTMLTextAreaElement)
        || (el.isContentEditable === true);
  }
  document.addEventListener("focusin", e => {
    const el = e.target;
    if (_isBnTarget(el)) show(el);
  });
  document.addEventListener("focusout", e => {
    const el = e.target;
    if (_isBnTarget(el)) {
      blurTimer = setTimeout(() => {
        const a = document.activeElement;
        if (!_isBnTarget(a)) hide();
      }, 180);
    }
  });

  // -------------------------------------------------------------------------
  // API
  // -------------------------------------------------------------------------
  window.VKbd = {
    show, hide,
    bindMic(ctrl) {
      if (micUnsub) { try { micUnsub(); } catch {} micUnsub = null; }
      micCtrl = ctrl;
      if (ctrl) micUnsub = ctrl.onChange(updateMicUI) || null;
      updateMicUI();
    },
  };
})();
