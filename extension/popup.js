const $ = (id) => document.getElementById(id);
const DEFAULTS = { auto: true, threshold: 0.6575582 }; // keep in step with content.js

// Slider stops: [lowest score highlighted, AI passages caught (%), human passages flagged per 1,000].
// Measured on 100-word passages: 44 AI-written, 4,002 from pre-2022 Hacker News comments. Rough, especially the first.
const STOPS = [
  [0.98, 32, 0], [0.95, 45, 0], [0.9123534, 57, 0], [0.85, 70, 0.5], [0.75, 77, 1],
  [0.6575582, 82, 2], [0.5, 86, 5], [0.4, 86, 8], [0.3, 86, 14],
];
function showStop([t, caught, wrong]) {
  $("effect").textContent = `Highlights scores of ${t.toFixed(2)} and up. In short passages, roughly ${caught}% of AI text caught and ` +
    `${wrong >= 1 ? wrong : "under 1"} in 1,000 human passages wrongly flagged.`;
}
let tabId;
const send = (type) => chrome.tabs.sendMessage(tabId, { type }, { frameId: 0 });
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

async function refresh() {
  let s;
  try { s = await send("status"); } catch {
    $("head").textContent = "Can’t read this page";
    $("sub").textContent = "Browser pages and the Web Store are off limits. If the page was open before the extension was installed, reload it.";
    $("scan").hidden = $("next").hidden = true;
    return;
  }
  $("next").hidden = !s.flagged;
  if (s.status === "error") { $("head").textContent = "Scan failed"; $("sub").textContent = s.error; }
  else if (!s.active) { $("head").textContent = "Not scanned"; $("sub").textContent = "Automatic scanning is off."; }
  else if (s.status !== "done") { $("head").textContent = "Scanning…"; $("sub").textContent = ""; }
  else if (!s.scored) { $("head").textContent = "Nothing to score"; $("sub").textContent = "No readable English passages of 50–1,500 words found."; }
  else {
    $("head").textContent = s.flagged ? `${plural(s.flagged, "passage")} flagged` : "Nothing flagged";
    $("sub").textContent = `${Math.round(100 * s.flaggedWords / s.words)}% of ${s.words.toLocaleString()} words, in ${plural(s.scored, "passage")} checked`;
  }
}

(async () => {
  [{ id: tabId }] = await chrome.tabs.query({ active: true, currentWindow: true });
  const settings = await chrome.storage.local.get(DEFAULTS);
  $("auto").checked = settings.auto;
  $("auto").onchange = () => chrome.storage.local.set({ auto: $("auto").checked });
  $("level").max = STOPS.length - 1;
  $("level").value = Math.max(0, STOPS.findIndex((s) => s[0] === settings.threshold));
  showStop(STOPS[$("level").value]);
  $("level").oninput = () => {
    const stop = STOPS[$("level").value];
    showStop(stop);
    chrome.storage.local.set({ threshold: stop[0] });
  };
  $("scan").onclick = () => send("scan").then(refresh);
  $("next").onclick = () => send("next");
  refresh();
  setInterval(refresh, 500);
})();
