// Compares the JS port with scikit-learn. Usage: node parity.mjs ref.json   ({texts:[], p:[]})
import fs from "node:fs"; import { clf } from "./load.mjs";
const { texts, p } = JSON.parse(fs.readFileSync(process.argv[2]));
let max = 0, words = 0; const bad = [], t0 = performance.now();
texts.forEach((t, i) => { const d = Math.abs(clf.score(t).p - p[i]); words += t.split(/\s+/).length; max = Math.max(max, d); if (d > 0.002) bad.push([d, t.slice(0, 80)]); });
console.log({ texts: texts.length, maxAbsDiff: max, msPer1000Words: (performance.now() - t0) / words * 1000 }, bad.slice(0, 5));
process.exit(bad.length ? 1 : 0);
