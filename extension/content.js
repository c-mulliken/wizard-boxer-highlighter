(() => {
  // Published with the model: ~0.01% false positives on whole documents. Orange at or above this, yellow below.
  const LIKELY = 0.9123534;
  const MIN_WORDS = 50;     // the model never saw anything shorter
  const TARGET_WORDS = 100; // merge neighbouring paragraphs up to this size
  const MAX_WORDS = 1500;   // nor anything longer
  const BLOCKS = "p, li, blockquote, dd, h1, h2, h3, h4, h5, h6, div, section, td";
  const SKIP = "nav, header, footer, aside, form, button, select, textarea, pre, code, figure, script, style, noscript, svg, math, dialog, " +
    "[contenteditable]:not([contenteditable=false]), [role=navigation], [role=banner], [role=contentinfo], [role=complementary], [role=textbox], [role=dialog], [aria-hidden=true]";
  const DISCUSSION = /(^|[-_\s])(comments?|repl(y|ies)|responses?|discussion|thread)([-_\s]|$)/i;
  const ENGLISH = new Set("the of and to in a is that it for on was with as are be this have not but you at from or by they we an his her i he she my if so all what can".split(" "));

  // threshold: lowest score to highlight, set by the popup slider. Keep the default in step with popup.js.
  let settings = { auto: true, threshold: 0.6575582 };
  let state = { status: "idle", scored: 0, words: 0, flaggedWords: 0, likely: 0, skipped: 0 };
  let flagged = [];           // [{els, p, reasons, level}]
  const byEl = new WeakMap(); // element -> flagged passage
  const cache = new Map();    // passage text -> score
  let manual = false, running = false, again = false, generation = 0;

  const active = () => settings.auto || manual;
  const wordCount = (s) => (s.match(/\S+/g) || []).length;

  // ---- Finding passages -------------------------------------------------

  // A text block is an element that holds inline text itself, rather than only wrapping other blocks.
  function textBlocks() {
    const out = [], whole = new Set();
    for (const el of document.body.querySelectorAll(BLOCKS)) {
      if (el.closest(SKIP) || whole.has(el.parentElement)) continue;
      if (el.querySelector("li, blockquote, dd, div, section, h1, h2, h3, h4, h5, h6, table")) continue;
      if (el.querySelector("p, pre")) {
        // Loose text followed by <p>s (Hacker News comments): one unit. Otherwise the <p>s speak for themselves.
        const loose = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.data).join(" ");
        if (wordCount(loose) < 6) continue;
        whole.add(el);
      }
      const heading = /^H[1-6]$/.test(el.tagName);
      if (el.textContent.trim().length < (heading ? 1 : 15) || !el.checkVisibility()) continue;
      if (heading) { out.push({ el, heading }); continue; }
      const text = el.innerText.trim();
      const words = wordCount(text);
      if (words < 6) continue;
      // Menus and link lists are not prose.
      let linked = 0;
      for (const a of el.querySelectorAll("a")) linked += a.textContent.length;
      if (linked > text.length * 0.6) continue;
      out.push({ el, text, words });
    }
    return out;
  }

  // Which author's text does this block belong to? Blocks are only merged within one group.
  function groupOf(el, article) {
    const quote = el.closest("blockquote");
    if (quote) return quote;
    if (el.tagName === "TD") return el;
    if (article && article.contains(el)) {
      for (let n = el; n !== article; n = n.parentElement) {
        if (DISCUSSION.test(`${n.id} ${n.getAttribute("class") || ""}`)) return listParent(el);
      }
      return article;
    }
    return listParent(el);
  }
  const listParent = (el) => (el.tagName === "LI" ? el.parentElement.parentElement : el.parentElement);

  // The one container holding most of the page's prose, if there is one.
  function mainArticle(blocks) {
    const total = blocks.reduce((n, b) => n + (b.words || 0), 0);
    for (const sel of ["article", "main, [role=main]"]) {
      for (const c of document.querySelectorAll(sel)) {
        const own = blocks.filter((b) => c.contains(b.el));
        // A container of several articles is a feed or thread, not an article.
        if (c.querySelectorAll("article, [role=article]").length > 1) continue;
        // Unlabelled threads look like prose split over many parents; articles keep most of it in a few.
        const parents = new Map();
        for (const b of own) parents.set(listParent(b.el), (parents.get(listParent(b.el)) || 0) + (b.words || 0));
        const words = own.reduce((n, b) => n + (b.words || 0), 0);
        const top = Math.max(0, ...parents.values());
        if (words > total * 0.5 && (sel === "article" || top > words * 0.4)) return c;
      }
    }
    return null;
  }

  function passages() {
    const blocks = textBlocks();
    const article = mainArticle(blocks);
    const done = [];
    let skipped = 0, group = null, run = [];
    const flush = () => {
      const chunks = [];
      let cur = { els: [], text: "", words: 0 };
      const close = () => {
        const prev = chunks[chunks.length - 1];
        if (cur.words >= MIN_WORDS) chunks.push(cur);
        else if (prev && cur.words) { prev.els.push(...cur.els); prev.text += "\n\n" + cur.text; prev.words += cur.words; }
        else return; // too short to stand alone: carry on into the next section
        cur = { els: [], text: "", words: 0 };
      };
      for (const b of run) {
        if (b.heading) { close(); continue; }
        cur.els.push(b.el);
        cur.text += (cur.text && "\n\n") + b.text;
        cur.words += b.words;
        if (cur.words >= TARGET_WORDS) { chunks.push(cur); cur = { els: [], text: "", words: 0 }; }
      }
      close();
      if (cur.words) chunks.push(cur);
      for (const c of chunks) (c.words >= MIN_WORDS && c.words <= MAX_WORDS && isEnglish(c.text)) ? done.push(c) : skipped++;
      run = [];
    };
    for (const b of blocks) {
      const g = groupOf(b.el, article);
      if (g !== group) { flush(); group = g; }
      run.push(b);
    }
    flush();
    return { done, skipped };
  }

  function isEnglish(text) {
    const w = text.toLowerCase().match(/[\p{L}']+/gu) || [];
    return w.filter((x) => ENGLISH.has(x)).length > w.length * 0.15;
  }

  // ---- Scoring and marking ------------------------------------------------

  async function scan() {
    if (!active() || !document.body) return;
    if (running) { again = true; return; }
    running = true;
    const gen = generation;
    try {
      const { done, skipped } = passages();
      const todo = done.filter((c) => !cache.has(c.text));
      for (let i = 0; i < todo.length; i += 25) {
        const batch = todo.slice(i, i + 25);
        const r = await chrome.runtime.sendMessage({ type: "score", texts: batch.map((c) => c.text) });
        if (!r || r.error) throw new Error(r ? r.error : "no reply from the classifier");
        batch.forEach((c, j) => cache.set(c.text, r.results[j]));
      }
      if (gen === generation) mark(done, skipped);
    } catch (e) {
      state = { ...state, status: "error", error: String(e.message || e) };
    } finally {
      running = false;
      if (again) { again = false; schedule(); }
    }
  }

  function clearMarks() {
    for (const el of document.querySelectorAll("[data-wbx]")) { el.removeAttribute("data-wbx"); byEl.delete(el); }
    flagged = [];
  }

  function mark(done, skipped) {
    clearMarks();
    state = { status: "done", scored: done.length, words: 0, flaggedWords: 0, likely: 0, skipped };
    for (const c of done) {
      const { p, reasons } = cache.get(c.text);
      state.words += c.words;
      if (p < settings.threshold) continue;
      const level = p >= LIKELY ? "likely" : "possible";
      if (level === "likely") state.likely++;
      state.flaggedWords += c.words;
      const f = { els: c.els, p, reasons, level };
      flagged.push(f);
      for (const el of c.els) { el.setAttribute("data-wbx", level); byEl.set(el, f); }
    }
    badge();
  }

  function badge() {
    if (window !== top) return;
    chrome.runtime.sendMessage({ type: "badge", count: flagged.length, likely: state.likely > 0 }).catch(() => {});
  }

  // ---- Tooltip --------------------------------------------------------------

  let tip;
  function tooltip() {
    if (tip?.host.isConnected) return tip;
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;z-index:2147483647;left:0;top:0;pointer-events:none";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>
      div{display:none;box-sizing:border-box;width:270px;padding:9px 11px;border-radius:7px;background:#1f2328;color:#f3f4f6;font:12.5px/1.45 system-ui,sans-serif;box-shadow:0 4px 16px #0005}
      b{display:block;font-size:13px} span{color:#b6bcc4}</style><div><b></b><span></span></div>`;
    document.documentElement.append(host);
    return (tip = { host, box: root.querySelector("div"), title: root.querySelector("b"), body: root.querySelector("span") });
  }
  let shown = null;
  document.addEventListener("mousemove", (e) => {
    const el = flagged.length && e.target.closest?.("[data-wbx]");
    const f = el && byEl.get(el);
    if (!f) { if (shown) { tooltip().box.style.display = "none"; shown = null; } return; }
    const t = tooltip();
    if (shown !== f) {
      shown = f;
      t.title.textContent = `${f.level === "likely" ? "Likely" : "Possibly"} AI-generated · score ${f.p.toFixed(2)}`;
      t.body.textContent = f.reasons.length ? `Wording that raised the score: ${f.reasons.map((r) => `“${r}”`).join(", ")}` : "";
      t.box.style.display = "block";
    }
    const h = t.box.offsetHeight;
    t.host.style.left = `${Math.max(4, Math.min(e.clientX + 14, innerWidth - 280))}px`;
    t.host.style.top = `${e.clientY + 18 + h > innerHeight ? Math.max(4, e.clientY - h - 12) : e.clientY + 18}px`;
  }, { passive: true });

  // ---- Lifecycle --------------------------------------------------------------

  let timer;
  function schedule(ms = 1200) { clearTimeout(timer); timer = setTimeout(scan, ms); }

  let last = -1;
  function jump() {
    flagged = flagged.filter((f) => f.els[0].isConnected);
    if (!flagged.length) return;
    last = (last + 1) % flagged.length;
    flagged[last].els[0].scrollIntoView({ behavior: "smooth", block: "center" });
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg.type === "status") reply({ ...state, active: active(), flagged: flagged.length });
    if (msg.type === "scan") { manual = true; state = { ...state, status: "scanning" }; schedule(0); reply({}); }
    if (msg.type === "next") { jump(); reply({}); }
  });

  chrome.storage.onChanged.addListener((ch) => {
    for (const k of Object.keys(settings)) if (ch[k]) settings[k] = ch[k].newValue;
    if (active()) schedule(0);
    else { generation++; clearMarks(); state = { ...state, status: "idle" }; badge(); }
  });

  // Our own marks are attributes, so this only fires for real content changes.
  new MutationObserver(() => { if (active()) schedule(); })
    .observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  chrome.storage.local.get(settings).then((s) => { settings = s; schedule(300); });
})();
