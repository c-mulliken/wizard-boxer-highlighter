import fs from "node:fs";
import { Classifier } from "../extension/classifier.js";
const m = new URL("../extension/model/", import.meta.url);
const b = fs.readFileSync(new URL("weights.bin", m));
export const clf = new Classifier(JSON.parse(fs.readFileSync(new URL("meta.json", m))), b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
