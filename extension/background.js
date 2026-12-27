import { Classifier } from "./classifier.js";

// Chrome stops idle service workers, so the model (25 MB) is loaded on demand and shared by all tabs.
let loading;
function model() {
  loading ??= (async () => {
    const [meta, buf] = await Promise.all([
      fetch("model/meta.json").then((r) => r.json()),
      fetch("model/weights.bin").then((r) => r.arrayBuffer()),
    ]);
    return new Classifier(meta, buf);
  })().catch((e) => { loading = undefined; throw e; });
  return loading;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === "score") {
    model().then((m) => reply({ results: msg.texts.map((t) => m.score(t)) }), (e) => reply({ error: String(e) }));
    return true;
  }
  if (msg.type === "badge" && sender.tab) {
    const tabId = sender.tab.id;
    chrome.action.setBadgeBackgroundColor({ tabId, color: msg.likely ? "#c2410c" : "#a16207" });
    chrome.action.setBadgeText({ tabId, text: msg.count ? String(msg.count) : "" });
  }
});
