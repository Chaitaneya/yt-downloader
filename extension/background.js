// Service worker: bridge to the local helper + right-click menus + keyboard shortcuts.
importScripts("shared.js"); // YTDL.labelFor / YTDL.errorText
const BASE = "http://127.0.0.1:9477";
const DEFAULT_PREFS = { height: 0, audio_format: "mp3", bitrate: "192", sponsorblock: false, metadata: true };

async function api(path, body) {
  try {
    const r = await fetch(BASE + path, body === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : { error: j.error || `HTTP ${r.status}` };
  } catch (e) {
    return { error: "offline" };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (msg && msg.type === "api") {
    // the page panel shows its own in-page toast, so only send the system notification for it
    const job = msg.path === "/download" && msg.body;
    (job ? startDownload(msg.body, sender.tab && sender.tab.id, { toast: false }) : api(msg.path, msg.body)).then(send);
    return true; // async response
  }
});

// ---- "download started" feedback -----------------------------------------------

function notify(title, message) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: chrome.runtime.getURL("icons/128.png"),
    title,
    message,
    silent: true,
  }).catch(() => {});
}

// Starts a download and tells the user: a system notification, plus a toast on the YouTube tab.
async function startDownload(body, tabId, { toast = true } = {}) {
  const r = await api("/download", body);
  const ok = !r.error;
  const title = ok ? "Download started" : "Couldn't start the download";
  const text = ok
    ? `${YTDL.labelFor(body)} · ${body.title || "YouTube video"}`
    : YTDL.errorText(r.error);
  notify(title, text);
  if (toast && tabId != null && tabId >= 0) {
    chrome.tabs.sendMessage(tabId, { type: "toast", title, text, kind: ok ? "ok" : "error" }).catch(() => {});
  }
  return r;
}

// ---- quick actions (context menu + shortcuts) ------------------------------

async function prefs() {
  const { prefs } = await chrome.storage.sync.get("prefs");
  return { ...DEFAULT_PREFS, ...(prefs || {}) };
}

function flash(tabId, text, color) {
  if (tabId == null || tabId < 0) return;
  chrome.action.setBadgeBackgroundColor({ color, tabId });
  chrome.action.setBadgeText({ text, tabId });
  setTimeout(() => chrome.action.setBadgeText({ text: "", tabId }).catch(() => {}), 2500);
}

async function quickDownload(url, kind, tabId) {
  const p = await prefs();
  const body = kind === "audio"
    ? { url, mode: "audio", audio_format: p.audio_format, bitrate: p.bitrate, metadata: p.metadata, sponsorblock: p.sponsorblock }
    : { url, mode: "video", height: p.height, metadata: p.metadata, sponsorblock: p.sponsorblock };
  const r = await startDownload(body, tabId);
  flash(tabId, r.error ? "!" : "↓", r.error ? "#d93025" : "#2e7d32");
}

const MENU = [
  { id: "audio", title: "Download audio" },
  { id: "video", title: "Download video" },
];
const YT_PATTERNS = ["https://www.youtube.com/*", "https://m.youtube.com/*", "https://music.youtube.com/*", "https://youtu.be/*"];

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    for (const m of MENU) {
      chrome.contextMenus.create({ id: `link-${m.id}`, title: m.title, contexts: ["link"], targetUrlPatterns: YT_PATTERNS });
      chrome.contextMenus.create({ id: `page-${m.id}`, title: m.title, contexts: ["page"], documentUrlPatterns: YT_PATTERNS });
    }
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const [where, kind] = info.menuItemId.split("-");
  const url = where === "link" ? info.linkUrl : info.pageUrl;
  if (url) quickDownload(url, kind, tab && tab.id);
});

chrome.commands.onCommand.addListener(async (cmd) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https:\/\/(www\.|m\.|music\.)?youtube\.com\/(watch|shorts)/.test(tab.url || "")) return;
  quickDownload(tab.url, cmd === "quick-audio" ? "audio" : "video", tab.id);
});
