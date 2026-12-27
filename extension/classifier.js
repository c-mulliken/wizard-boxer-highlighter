// JavaScript port of Wizard Boxer's bag-of-words model (v0.3.1, `v3_r1_bow`):
//   word 1-2gram TF-IDF + char_wb 3-5gram TF-IDF -> logistic regression.
// Mirrors normalize_text() from the repo and scikit-learn's TfidfVectorizer.

// Python's str.split()/\s whitespace set (JS \s differs slightly).
const WS = "[\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
const WS_RUN = new RegExp(`${WS}+`, "g");
const HYPHEN_NL = new RegExp(`([A-Za-z])-${WS}*\\n${WS}*([a-z])`, "g");
const FOOTNOTE = new RegExp(`(?<=[A-Za-z)"'])([.?!,;])(\\p{Nd}{1,3})(?=${WS}+[A-Z]|${WS}|$)`, "gu");
const TOKEN = /[\p{L}\p{N}_]+/gu;

export function normalizeText(s) {
  return s
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(HYPHEN_NL, "$1$2")
    .replace(FOOTNOTE, "$1")
    .replace(/([a-z])\.([A-Z][a-z])/g, "$1. $2")
    .replace(/``|''/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\p{Nd}+(?:[.,]\p{Nd}+)*/gu, "0")
    .replace(WS_RUN, " ")
    .replace(/^ | $/g, "");
}

export function wordNgrams(text) {
  const t = text.toLowerCase().match(TOKEN) || [];
  const out = t.slice();
  for (let i = 0; i + 1 < t.length; i++) out.push(t[i] + " " + t[i + 1]);
  return out;
}

export function charNgrams(text) {
  const out = [];
  for (const word of text.split(" ")) {
    if (!word) continue;
    const c = Array.from(` ${word} `); // code points, as in Python
    for (let n = 3; n <= 5; n++) {
      if (c.length <= n) { out.push(c.join("")); break; }
      for (let i = 0; i + n <= c.length; i++) out.push(c.slice(i, i + n).join(""));
    }
  }
  return out;
}

// 48-bit fingerprint of an n-gram: 32 bits to search on, 16 to confirm.
let lo = 0, check = 0;
export function hash(s) {
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  a ^= a >>> 16; a = Math.imul(a, 0x85ebca6b); a ^= a >>> 13;
  b = Math.imul(b, 0xc2b2ae35);
  lo = a >>> 0;
  check = b >>> 16;
  return [lo, check];
}

class Table {
  constructor(buf, spec) {
    const n = (this.n = spec.n);
    let o = spec.offset;
    this.keys = new Uint32Array(buf, o, n); o += 4 * n;
    this.coef = new Int16Array(buf, o, n); o += 2 * n;
    this.idf = new Uint16Array(buf, o, n); o += 2 * n;
    this.check = new Uint16Array(buf, o, n);
    this.coefScale = spec.coefScale;
    this.idfScale = spec.idfScale;
  }

  find(term) {
    hash(term);
    let l = 0, r = this.n;
    while (l < r) {
      const m = (l + r) >>> 1;
      if (this.keys[m] < lo) l = m + 1; else r = m;
    }
    for (; l < this.n && this.keys[l] === lo; l++) if (this.check[l] === check) return l;
    return -1;
  }

  // Returns this block's logit contribution, and per-term contributions if asked.
  score(terms, detail) {
    const tf = new Map();
    for (const t of terms) tf.set(t, (tf.get(t) || 0) + 1);
    let norm = 0, dot = 0;
    const parts = [];
    for (const [t, n] of tf) {
      const i = this.find(t);
      if (i < 0) continue;
      const v = (1 + Math.log(n)) * this.idf[i] * this.idfScale;
      const c = v * this.coef[i] * this.coefScale;
      norm += v * v;
      dot += c;
      if (detail) parts.push([t, c]);
    }
    norm = Math.sqrt(norm) || 1;
    return { logit: dot / norm, parts: parts.map(([t, c]) => [t, c / norm]) };
  }
}

export class Classifier {
  constructor(meta, buf) {
    this.intercept = meta.intercept;
    this.word = new Table(buf, meta.word);
    this.char = new Table(buf, meta.char);
  }

  score(raw) {
    const text = normalizeText(raw);
    const w = this.word.score(wordNgrams(text), true);
    const c = this.char.score(charNgrams(text), false);
    const p = 1 / (1 + Math.exp(-(this.intercept + w.logit + c.logit)));
    const reasons = w.parts.sort((a, b) => b[1] - a[1]).slice(0, 6).filter((x) => x[1] > 0).map((x) => x[0]);
    return { p, reasons };
  }
}
