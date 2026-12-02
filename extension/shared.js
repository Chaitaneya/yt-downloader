// Helpers shared by the in-page panel (content script) and the toolbar popup.
// Everything talks to the local helper through the background service worker,
// because only the extension's own origin is allowed to reach it.
const YTDL = (() => {
  const DEFAULT_PREFS = { height: 0, audio_format: "mp3", bitrate: "192", sponsorblock: false, metadata: true };

  function api(path, body) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "api", path, body }, (r) => {
          if (chrome.runtime.lastError) return resolve({ error: "offline" });
          resolve(r || { error: "offline" });
        });
      } catch (e) {
        resolve({ error: "reload" }); // extension was reloaded; page needs a refresh
      }
    });
  }

  async function getPrefs() {
    try {
      const { prefs } = await chrome.storage.sync.get("prefs");
      return { ...DEFAULT_PREFS, ...(prefs || {}) };
    } catch (e) {
      return { ...DEFAULT_PREFS };
    }
  }
  const setPrefs = (p) => chrome.storage.sync.set({ prefs: p }).catch(() => {});

  // tiny DOM builder: h("div", {class:"x", onclick:fn}, "text", child)
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  function fmtSize(b) {
    if (!b) return "";
    const u = ["B", "KB", "MB", "GB"];
    let i = 0;
    while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
    return (i > 1 ? b.toFixed(1) : Math.round(b)) + " " + u[i];
  }

  function fmtTime(s) {
    if (s == null || isNaN(s)) return "";
    s = Math.max(0, Math.round(s));
    const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    const p = (n) => String(n).padStart(2, "0");
    return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
  }

  // "1:02:03" | "2:03" | "93" | "93.5" -> seconds, or null for empty, NaN for garbage
  function parseTime(str) {
    str = (str || "").trim();
    if (!str) return null;
    if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(str)) return NaN;
    return str.split(":").reduce((acc, p) => acc * 60 + parseFloat(p), 0);
  }

  // "MP4 · 1080p", "MP3 · 192 kbps", ... for a /download request body
  function labelFor(b) {
    if (b.mode === "video") return "MP4 · " + (b.height ? `${b.height}p` : "best") + (b.start != null || b.end != null ? " (clip)" : "");
    if (b.mode === "audio") {
      const f = (b.audio_format || "mp3").toLowerCase();
      return f.toUpperCase() + (f === "mp3" ? ` · ${b.bitrate || 192} kbps` : "") + (b.start != null || b.end != null ? " (clip)" : "");
    }
    return b.mode === "subs" ? "Subtitles" : "Thumbnail";
  }

  const isActive = (j) => ["queued", "downloading", "processing"].includes(j.status);

  function jobStatusText(j) {
    switch (j.status) {
      case "queued": return "Waiting…";
      case "downloading": {
        const bits = [Math.floor(j.progress) + "%"];
        if (j.speed) bits.push(fmtSize(j.speed) + "/s");
        if (j.eta != null) bits.push(fmtTime(j.eta) + " left");
        return bits.join(" · ");
      }
      case "processing": return "Converting…";
      case "done": return "Saved";
      case "cancelled": return "Cancelled";
      default: return j.error || "Failed";
    }
  }

  // One row in a download list.
  function jobRow(j, { onChange } = {}) {
    const act = async (path) => { await api(path, { id: j.id }); onChange && onChange(); };
    const btn = (label, title, fn) => h("button", { class: "mini", title, onclick: fn }, label);
    return h("div", { class: `job ${j.status}` },
      h("div", { class: "job-top" },
        h("div", { class: "job-title", title: j.title }, j.title),
        h("span", { class: "chip" }, j.label)),
      isActive(j) && h("div", { class: "bar" }, h("i", { style: `width:${j.status === "processing" ? 100 : j.progress}%` })),
      h("div", { class: "job-bottom" },
        h("span", { class: "job-status", title: j.status === "error" ? j.error : "" }, jobStatusText(j)),
        h("span", { class: "job-actions" },
          isActive(j) && btn("Cancel", "Cancel download", () => act("/cancel")),
          j.status === "done" && btn("Show", "Show in Finder / Explorer", () => act("/reveal")),
          !isActive(j) && btn("✕", "Remove from list", () => act("/remove")))));
  }

  const errorText = (e) =>
    e === "offline" ? "The YT Downloader helper isn't running. Run its installer (or restart your computer), then try again."
    : e === "reload" ? "Extension was updated — refresh this page."
    : e;

  return { api, labelFor, getPrefs, setPrefs, h, fmtSize, fmtTime, parseTime, isActive, jobRow, jobStatusText, errorText, DEFAULT_PREFS };
})();
