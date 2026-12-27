// Packs the output of export_weights.py into extension/model/. Usage: node build_model.mjs EXPORT_DIR
import fs from "node:fs";
import { hash } from "../extension/classifier.js";
const dir = process.argv[2], out = new URL("../extension/model/", import.meta.url);
const f64 = (f) => { const b = fs.readFileSync(`${dir}/${f}`); return new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const meta = { source: "wizard-boxer v0.3.1 v3_r1_bow", ...JSON.parse(fs.readFileSync(`${dir}/i.json`)) };
const bufs = []; let offset = 0;
for (const name of ["word", "char"]) {
  const terms = JSON.parse(fs.readFileSync(`${dir}/${name}.json`)), coef = f64(`${name}.coef`), idf = f64(`${name}.idf`), n = terms.length;
  const k = new Float64Array(n), h = new Uint32Array(n), c = new Uint16Array(n);
  for (let i = 0; i < n; i++) { const [a, b] = hash(terms[i]); h[i] = a; c[i] = b; k[i] = a * 65536 + b; }
  const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => k[a] - k[b]);
  let dup = 0; for (let i = 1; i < n; i++) if (k[order[i]] === k[order[i - 1]]) dup++;
  const coefScale = coef.reduce((m, x) => Math.max(m, Math.abs(x)), 0) / 32767, idfScale = idf.reduce((m, x) => Math.max(m, x), 0) / 65535;
  for (const a of [Uint32Array.from(order, (i) => h[i]), Int16Array.from(order, (i) => Math.round(coef[i] / coefScale)), Uint16Array.from(order, (i) => Math.round(idf[i] / idfScale)), Uint16Array.from(order, (i) => c[i])]) bufs.push(Buffer.from(a.buffer));
  let len = 10 * n; const pad = (4 - (len % 4)) % 4; bufs.push(Buffer.alloc(pad));
  meta[name] = { n, offset, coefScale, idfScale }; offset += len + pad;
  console.log(name, n, "fingerprint collisions:", dup);
}
fs.writeFileSync(new URL("weights.bin", out), Buffer.concat(bufs));
fs.writeFileSync(new URL("meta.json", out), JSON.stringify(meta, null, 1));
