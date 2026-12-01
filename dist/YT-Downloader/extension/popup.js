const { api, h, getPrefs, setPrefs, isActive, jobRow, errorText } = YTDL;
const $ = (id) => document.getElementById(id);
let timer = null, online = false;

function flash(el, text, ok) {
  el.textContent = text;
  el.classList.toggle("ok", !!ok);
  if (ok) setTimeout(() => { if (el.textContent === text) el.textContent = ""; }, 2500);
}

// ---- status + jobs -------------------------------------------------------------
async function refresh() {
  clearTimeout(timer);
  const health = await api("/health");
  online = !health.error;
  $("dot").className = "dot " + (online ? "on" : "off");
  $("offline").hidden = online;
  $("list").hidden = !online;
  if (!online) { timer = setTimeout(refresh, 3000); return; }

  $("ver").textContent = `yt-dlp ${health.yt_dlp}` + (health.ffmpeg ? "" : " · ffmpeg missing!");
  const c = health.config;
  for (const [id, v] of [["sDir", c.download_dir], ["sCookies", c.cookies_browser]]) {
    if (document.activeElement !== $(id)) $(id).value = v;
  }
  $("sNotify").checked = c.notify;

  const { jobs } = await api("/jobs");
  $("jobs").replaceChildren(...(jobs || []).map((j) => jobRow(j, { onChange: refresh })));
  $("empty").hidden = !!(jobs && jobs.length);
  timer = setTimeout(refresh, (jobs || []).some(isActive) ? 800 : 2500);
}

// ---- current tab quick actions -------------------------------------------------
async function setupTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https:\/\/(www\.|m\.|music\.)?youtube\.com\/(watch|shorts)/.test(tab.url || "")) return;
  $("tab").hidden = false;
  $("tabTitle").textContent = (tab.title || "").replace(/ - YouTube( Music)?$/, "");
  const go = async (kind) => {
    const p = await getPrefs();
    const body = kind === "audio"
      ? { url: tab.url, mode: "audio", audio_format: p.audio_format, bitrate: p.bitrate, metadata: p.metadata, sponsorblock: p.sponsorblock }
      : { url: tab.url, mode: "video", height: p.height, metadata: p.metadata, sponsorblock: p.sponsorblock };
    const r = await api("/download", { ...body, title: $("tabTitle").textContent });
    if (r.error) flash($("qMsg"), errorText(r.error));
    else { $("qMsg").textContent = ""; refresh(); }
  };
  $("qAudio").onclick = () => go("audio");
  $("qVideo").onclick = () => go("video");
}

// ---- settings --------------------------------------------------------------------
async function setupSettings() {
  const p = await getPrefs();
  $("sHeight").value = p.height; $("sFormat").value = p.audio_format; $("sBitrate").value = p.bitrate;
  $("sSponsor").checked = p.sponsorblock; $("sMeta").checked = p.metadata;
  const save = () => setPrefs({
    height: +$("sHeight").value, audio_format: $("sFormat").value, bitrate: $("sBitrate").value,
    sponsorblock: $("sSponsor").checked, metadata: $("sMeta").checked,
  });
  for (const id of ["sHeight", "sFormat", "sBitrate", "sSponsor", "sMeta"]) $(id).onchange = save;

  $("gear").onclick = () => { $("settings").hidden = !$("settings").hidden; };
  $("sSaveDir").onclick = async () => {
    const r = await api("/config", { download_dir: $("sDir").value });
    r.error ? flash($("sMsg"), r.error) : flash($("sMsg"), "Saved", true);
  };
  $("sNotify").onchange = () => api("/config", { notify: $("sNotify").checked });
  $("sCookies").onchange = async () => {
    const r = await api("/config", { cookies_browser: $("sCookies").value });
    r.error ? flash($("sMsg"), r.error) : flash($("sMsg"), $("sCookies").value ? "Using that browser's cookies for YouTube requests" : "Cookies off", true);
  };
  $("update").onclick = async () => {
    $("update").disabled = true;
    flash($("sMsg"), "Updating the downloader engine…", true);
    const r = await api("/update", {});
    if (r.error && r.error !== "offline") flash($("sMsg"), r.error);
    else if (r.version) flash($("sMsg"), `Up to date (${r.version})`, true);
    $("update").disabled = false;
    setTimeout(refresh, 2500);
  };
}

$("retry").onclick = refresh;
$("folder").onclick = () => api("/open-folder", {});
$("clear").onclick = async () => { await api("/clear", {}); refresh(); };

setupTab();
setupSettings();
refresh();
