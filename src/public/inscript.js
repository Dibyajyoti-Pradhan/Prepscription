// ============================================================================
// inscript.js — Bengali InScript typing engine
// ----------------------------------------------------------------------------
// The InScript layout (Indian Government standard) maps every QWERTY key to a
// specific Devanagari/Bengali character based on phonetic position. We
// intercept keydown events on Bengali-tagged fields and substitute the typed
// character for its Bengali equivalent.
//
// Key responsibilities:
//   1. KEY_MAP_BN              — physical key -> Bengali character.
//   2. attachInScript(el)      — start intercepting keystrokes on `el`.
//   3. detachInScript(el)      — stop intercepting (English mode).
//   4. typeBengaliChar(el, ch) — public helper used by the on-screen
//                                virtual keyboard to "click-type" a char.
//
// Compound characters (যুক্তাক্ষর like ক্ত, ম্ম) work naturally because
// InScript exposes the halant (্, U+09CD) on the `d` key — typing "k" + "d" +
// "t" produces ক্ত. So we don't need extra conjunct logic; the engine just
// inserts whatever Unicode codepoint the keymap returns.
//
// Vowel signs (matras like া ি ু) live on the home row and apply naturally
// after a consonant.
// ============================================================================

// ---------------------------------------------------------------------------
// Government-standard Bengali InScript layout. Two characters per key:
// unshifted (lowercase entry) and shifted (uppercase entry).
//
// Reference: https://en.wikipedia.org/wiki/InScript_keyboard (Bengali variant)
// ---------------------------------------------------------------------------
// HYBRID NUMERALS RULE: number keys produce LATIN digits on both
// unshifted and shifted (rather than InScript's default Bengali numerals).
// The hybrid layout matches what's printed on the prescription PDF —
// "5 মিলি দিনে 2 বার 5 দিন" — so doctor and patient see consistent digits.
const KEY_MAP_BN = {
  // ---- Number row ----
  "`":  ["`", "~"],
  "1":  ["1", "!"],
  "2":  ["2", "@"],
  "3":  ["3", "#"],
  "4":  ["4", "$"],
  "5":  ["5", "%"],
  "6":  ["6", "^"],
  "7":  ["7", "&"],
  "8":  ["8", "*"],
  "9":  ["9", "("],
  "0":  ["0", ")"],
  "-":  ["-", "ঃ"],
  "=":  ["ৃ", "ৠ"],

  // ---- Top row (qwerty) ----
  "q":  ["ৌ", "ঔ"],
  "w":  ["ৈ", "ঐ"],
  "e":  ["া", "আ"],
  "r":  ["ী", "ঈ"],
  "t":  ["ূ", "ঊ"],
  "y":  ["ব", "ভ"],
  "u":  ["হ", "ঙ"],
  "i":  ["গ", "ঘ"],
  "o":  ["দ", "ধ"],
  "p":  ["জ", "ঝ"],
  "[":  ["ড", "ঢ"],
  "]":  ["়", "ঞ"],
  "\\": ["\\", "|"],

  // ---- Home row (asdf) ----
  "a":  ["ো", "ও"],
  "s":  ["ে", "এ"],
  "d":  ["্", "অ"],
  "f":  ["ি", "ই"],
  "g":  ["ু", "উ"],
  "h":  ["প", "ফ"],
  "j":  ["র", "ৰ"],
  "k":  ["ক", "খ"],
  "l":  ["ত", "থ"],
  ";":  ["চ", "ছ"],
  "'":  ["ট", "ঠ"],

  // ---- Bottom row (zxcv) ----
  "z":  ["ং", "ঋ"],
  "x":  ["ঁ", "ঁ"],
  "c":  ["ম", "ণ"],
  "v":  ["ন", "ন"],
  "b":  ["ভ", "ব"],
  "n":  ["ল", "ল"],
  "m":  ["স", "শ"],
  ",":  [",", "ষ"],
  ".":  [".", "।"],   // shift+. = Bengali full-stop (দাঁড়ি)
  "/":  ["য", "য়"],
};

// Second layer ("More") — exposes characters not on the main InScript
// layout: Bengali numerals (০-৯), khanda-ta (ৎ), avagraha (ঽ), the
// au-length mark (ৗ), the rare vocalic-l vowels (ঌ ৡ ৢ ৣ), the alternate
// Bengali wa (ৱ), Bengali rupee mark (৳), and a few common punctuation
// shortcuts. Activated via the on-screen "আরও / More" key — when on,
// every key shows its More-layer character instead.
const KEY_MAP_BN_MORE = {
  // Number row → Bengali numerals (unshifted) + rare extras (shifted).
  "`":  ["ৎ", "ঽ"],          // khanda-ta / avagraha
  "1":  ["১", "ঌ"],
  "2":  ["২", "ৡ"],
  "3":  ["৩", "ৢ"],
  "4":  ["৪", "ৣ"],
  "5":  ["৫", "৵"],          // Bengali fraction one quarter
  "6":  ["৬", "৶"],          // one half
  "7":  ["৭", "৷"],          // three quarters
  "8":  ["৮", "৸"],          // currency rupee mark
  "9":  ["৯", "৹"],
  "0":  ["০", "৺"],          // isshar
  "-":  ["—", "–"],          // em-dash / en-dash
  "=":  ["ৗ", "৳"],          // au-length mark / Bengali rupee
  // Top row → diacritics, halant, Bengali brackets / punctuation.
  "q":  ["ৢ", "ৣ"],          // vocalic l matras
  "w":  ["ৄ", "ৄ"],          // alt vocalic-r matra
  "e":  ["“", "”"],          // smart quotes
  "r":  ["‘", "’"],
  "t":  ["…", "…"],          // ellipsis
  "y":  ["৵", "৶"],
  "u":  ["—", "–"],
  "i":  ["ৱ", "ৱ"],          // alt wa
  "o":  ["ৠ", "ৠ"],
  "p":  ["ঽ", "ঽ"],          // avagraha
  "[":  ["[", "{"],
  "]":  ["]", "}"],
  "\\": ["\\", "|"],
  // Home row → math / common symbols + extras
  "a":  ["±", "÷"],
  "s":  ["×", "÷"],
  "d":  ["÷", "×"],
  "f":  ["°", "′"],
  "g":  ["™", "©"],
  "h":  ["≈", "≠"],
  "j":  ["≤", "≥"],
  "k":  ["±", "∞"],
  "l":  ["α", "β"],
  ";":  [":", ";"],
  "'":  ["'", "\""],
  // Bottom row
  "z":  ["ৎ", "ঌ"],          // khanda-ta / vocalic L
  "x":  ["ৗ", "ৗ"],
  "c":  ["©", "©"],
  "v":  ["✓", "✗"],
  "b":  ["•", "·"],
  "n":  ["№", "₹"],
  "m":  ["Ⓜ", "₹"],
  ",":  ["“", "”"],
  ".":  ["।", "॥"],          // single + double danda
  "/":  ["÷", "÷"],
};

// Some users' physical keyboards are Mac/UK; we map the most common
// punctuation aliases too.
const ALIASES = {
  // none required for now — Bengali script doesn't need the punctuation
  // layer to differ between Mac/PC.
};

// ---------------------------------------------------------------------------
// State: every input element we attach to gets a small bookkeeping record.
// ---------------------------------------------------------------------------
const ATTACHED = new WeakMap();   // element -> { handler, kbdLink? }

/**
 * Attach the InScript interceptor to a textarea or text input. Pressing any
 * mapped key types the Bengali character instead of the Latin one. Backspace,
 * arrow keys, copy/paste, etc. all work normally.
 */
function attachInScript(el) {
  if (!el || ATTACHED.has(el)) return;
  // contentEditable divs are supported too — NV2's rich Rx fields use them.
  const isCE = el && el.isContentEditable === true;
  if (!isCE && !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;

  const handler = (e) => {
    // Modifier combos (Cmd/Ctrl/Alt) — let the browser handle (copy, paste,
    // select-all, etc.). We only intercept plain keypresses (with optional
    // Shift).
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    // Ignore non-printable keys (arrows, function keys, Tab, Enter, etc.)
    if (e.key.length !== 1) return;

    // Resolve Bengali character.
    const lower = e.key.toLowerCase();
    const isShift = e.shiftKey || (e.key !== lower);
    let entry = KEY_MAP_BN[lower] || ALIASES[lower];
    if (!entry) {
      // Unmapped key — pass through (digits like 0-9 are mapped, but
      // punctuation like () [] etc may not be in our partial map).
      return;
    }
    const ch = entry[isShift ? 1 : 0];
    if (!ch) return;

    e.preventDefault();
    insertText(el, ch);
  };

  el.addEventListener("keydown", handler);
  el.dataset.inscript = "on";
  ATTACHED.set(el, { handler });
}

/** Stop intercepting on this element — it goes back to plain English typing. */
function detachInScript(el) {
  const rec = ATTACHED.get(el);
  if (!rec) return;
  el.removeEventListener("keydown", rec.handler);
  delete el.dataset.inscript;
  ATTACHED.delete(el);
}

/**
 * Public: insert a Bengali character into `el` at the caret. The on-screen
 * virtual keyboard uses this when dad clicks a key with the mouse.
 */
function typeBengaliChar(el, ch) {
  if (!el || !ch) return;
  el.focus();
  insertText(el, ch);
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

/** Insert `text` at the current caret position, replacing any selection.
 *  Fires an `input` event so any reactive code (form state, autosave, etc.)
 *  picks up the change. */
function insertText(el, text) {
  // contentEditable elements have no .value / .selectionStart — execCommand
  // ("insertText") works for both, and is the right path for CE anyway.
  const ce = el && el.isContentEditable === true;
  const ok = document.execCommand && document.execCommand("insertText", false, text);
  if (!ok && !ce) {
    const start = el.selectionStart ?? el.value.length;
    const end   = el.selectionEnd   ?? el.value.length;
    const before = el.value.slice(0, start);
    const after  = el.value.slice(end);
    el.value = before + text + after;
    el.selectionStart = el.selectionEnd = start + text.length;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

// ---------------------------------------------------------------------------
// Expose
// ---------------------------------------------------------------------------
window.InScript = {
  KEY_MAP_BN,
  KEY_MAP_BN_MORE,
  attach: attachInScript,
  detach: detachInScript,
  typeChar: typeBengaliChar,
};
