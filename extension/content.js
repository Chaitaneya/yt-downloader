// Adds a "Download" button to YouTube watch pages and shorts, and the panel it opens.
(() => {
  if (window.__ytdlLoaded) return;
  window.__ytdlLoaded = true;
  const { api, labelFor, h, getPrefs, setPrefs, fmtSize, fmtTime, parseTime, isActive, jobRow, errorText } = YTDL;

  // Where the button goes on the watch page (YouTube changes this markup now and then).
  // If none match we fall back to a floating button, so it always works.
  const ROW_SELECTORS = [
    "ytd-watch-metadata #actions #top-level-buttons-computed",
    "ytd-watch-metadata #actions yt-flexible-actions-view-model",
    "#actions #top-level-buttons-computed",
    "#actions-inner #top-level-buttons-computed",
    "ytm-slim-video-action-bar-renderer",
  ];

  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: Roboto, "Segoe UI", system-ui, sans-serif; }
  .theme { --bg:#fff; --fg:#0f0f0f; --muted:#606060; --line:rgba(0,0,0,.12); --field:rgba(0,0,0,.05); --accent:#4f5df0; --accent-fg:#fff; --pill:rgba(0,0,0,.05); --pill-h:rgba(0,0,0,.1); }
  .theme.dark { --bg:#212121; --fg:#f1f1f1; --muted:#aaa; --line:rgba(255,255,255,.15); --field:rgba(255,255,255,.08); --pill:rgba(255,255,255,.1); --pill-h:rgba(255,255,255,.2); --accent:#7b88ff; --accent-fg:#101010; }
  [hidden] { display:none !important; }
  button { font: inherit; cursor: pointer; border: 0; color: inherit; }
  .pill { display:inline-flex; align-items:center; gap:6px; height:36px; padding:0 16px; border-radius:18px; background:var(--pill); color:var(--fg); font-size:14px; font-weight:500; margin-left:8px; white-space:nowrap; }
  .pill:hover { background:var(--pill-h); }
  .pill svg { width:18px; height:18px; fill:currentColor; }
  .pill.float { position:fixed; right:20px; bottom:20px; z-index:2147483000; height:44px; padding:0 20px; background:var(--accent); color:var(--accent-fg); margin:0; box-shadow:0 4px 16px rgba(0,0,0,.35); }
  .pill.float:hover { background:var(--accent); filter:brightness(1.1); }
  .panel { position:fixed; z-index:2147483001; width:384px; max-height:calc(100vh - 24px); overflow:auto; background:var(--bg); color:var(--fg); border:1px solid var(--line); border-radius:14px; box-shadow:0 12px 40px rgba(0,0,0,.4); padding:14px; font-size:13px; line-height:1.35; }
  .panel[hidden] { display:none; }
  .head { display:flex; gap:10px; align-items:flex-start; }
  .head img { width:84px; height:47px; object-fit:cover; border-radius:6px; background:var(--field); flex:none; }
  .head .meta { flex:1; min-width:0; }
  .title { font-weight:600; font-size:13px; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .sub { color:var(--muted); font-size:12px; margin-top:2px; }
  .close { background:none; font-size:18px; line-height:1; color:var(--muted); padding:0 2px; }
  .notice { margin-top:10px; padding:9px 10px; border-radius:8px; background:var(--field); font-size:12px; }
  .notice.err { background:rgba(217,48,37,.15); }
  .notice code { background:var(--field); padding:1px 4px; border-radius:4px; }
  .seg { display:flex; margin:12px 0 10px; background:var(--field); border-radius:9px; padding:3px; }
  .seg button { flex:1; background:none; padding:6px 0; border-radius:7px; font-weight:500; color:var(--muted); }
  .seg button.on { background:var(--bg); color:var(--fg); box-shadow:0 1px 3px rgba(0,0,0,.2); }
  .row { display:flex; gap:8px; align-items:center; margin-top:8px; }
  .row > label.k { width:62px; color:var(--muted); font-size:12px; flex:none; }
  select, input[type=text] { flex:1; min-width:0; height:32px; padding:0 8px; border-radius:8px; border:1px solid var(--line); background:var(--field); color:var(--fg); font:inherit; }
  select option { background:var(--bg); color:var(--fg); }
  input[type=text].bad { border-color:#d93025; }
  .mini { background:var(--pill); border-radius:7px; padding:5px 8px; font-size:11px; }
  .mini:hover { background:var(--pill-h); }
  .check { display:flex; gap:8px; align-items:center; margin-top:8px; cursor:pointer; }
  .check small { color:var(--muted); }
  .go { width:100%; margin-top:14px; height:42px; border-radius:10px; background:var(--accent); color:var(--accent-fg); font-weight:600; font-size:14px; }
  .go:disabled { opacity:.5; cursor:default; }
  .more { display:flex; gap:8px; margin-top:8px; }
  .more .mini { flex:1; padding:8px; }
  .msg { margin-top:8px; font-size:12px; color:#d93025; min-height:0; }
  .jobs { margin-top:10px; display:grid; grid-template-columns:minmax(0,1fr); gap:8px; }
  .job { background:var(--field); border-radius:9px; padding:8px 10px; }
  .job-top, .job-bottom { display:flex; align-items:center; gap:8px; justify-content:space-between; }
  .job-title { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:500; }
  .chip { flex:none; font-size:11px; padding:1px 7px; border-radius:9px; background:var(--pill-h); }
  .bar { height:4px; border-radius:2px; background:var(--line); margin:7px 0 5px; overflow:hidden; }
  .bar i { display:block; height:100%; background:var(--accent); transition:width .4s; }
  .job-status { min-width:0; color:var(--muted); font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .job.error .job-status { color:#d93025; }
  .job.done .job-status { color:#2e9d57; }
  .job-actions { display:flex; gap:6px; flex:none; margin-top:4px; }
  .job-bottom { margin-top:2px; }
  `;

  function makeIcon() {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", "M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z");
    svg.append(path);
    return h("span", { style: "display:flex" }, svg);
  }

  const S = {
    video: null,       // {id, url, list, shorts}
    info: null,        // from /info
    infoFor: null,
    mode: "video",     // or "audio"
    prefs: null,
    open: false,
    poll: null,
    mine: new Set(),   // job ids started from this page
    btnHost: null,
    panelHost: null,
    refs: {},
  };

  // ---- toast ("Download started") --------------------------------------------------
  let toastTimer = null;
  function showToast(title, text, kind = "ok") {
    let host = document.getElementById("ytdl-toast-host");
    if (!host) {
      host = h("div", { id: "ytdl-toast-host" });
      host.attachShadow({ mode: "open" }).append(
        h("style", { text: `
          .toast { position:fixed; left:24px; bottom:24px; z-index:2147483647; max-width:360px; padding:12px 16px 12px 14px;
            display:flex; gap:12px; align-items:center; border-radius:12px; background:#212121; color:#f1f1f1;
            font:13px/1.35 Roboto,"Segoe UI",system-ui,sans-serif; box-shadow:0 6px 24px rgba(0,0,0,.45);
            border:1px solid rgba(255,255,255,.12); transition:opacity .25s, transform .25s; }
          .toast.hide { opacity:0; transform:translateY(8px); }
          .dot { flex:none; width:28px; height:28px; border-radius:50%; display:grid; place-items:center; font-size:15px; font-weight:700; background:#2e7d32; }
          .toast.error .dot { background:#d93025; }
          b { display:block; font-size:14px; }
          span { color:#bbb; display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:280px; }
        ` }),
        h("div", { class: "toast hide" }, h("div", { class: "dot" }), h("div", {}, h("b"), h("span"))));
      document.body.append(host);
    }
    const root = host.shadowRoot, box = root.querySelector(".toast");
    root.querySelector(".dot").textContent = kind === "error" ? "!" : "↓";
    root.querySelector("b").textContent = title;
    root.querySelector("span").textContent = text || "";
    box.classList.toggle("error", kind === "error");
    requestAnimationFrame(() => box.classList.remove("hide"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.add("hide"), kind === "error" ? 6000 : 3800);
  }

  try {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === "toast") showToast(msg.title, msg.text, msg.kind);
    });
  } catch (e) { /* extension was reloaded; page needs a refresh */ }

  // ---- which video are we on? ------------------------------------------------
  function currentVideo() {
    const u = new URL(location.href);
    let id = null;
    if (u.pathname.startsWith("/shorts/")) id = u.pathname.split("/")[2];
    else if (u.pathname === "/watch") id = u.searchParams.get("v");
    if (!id) return null;
    const list = u.searchParams.get("list");
    return {
      id,
      shorts: u.pathname.startsWith("/shorts/"),
      list: list && !list.startsWith("RD") ? list : null, // skip auto-generated mixes
    };
  }

  function downloadUrl(v, wholePlaylist) {
    if (v.shorts) return `https://www.youtube.com/shorts/${v.id}`;
    return `https://www.youtube.com/watch?v=${v.id}` + (wholePlaylist && v.list ? `&list=${v.list}` : "");
  }

  const isDark = () => document.documentElement.hasAttribute("dark") || matchMedia("(prefers-color-scheme: dark)").matches && !document.documentElement.hasAttribute("light");

  // ---- button ------------------------------------------------------------------
  function mountButton() {
    const v = currentVideo();
    if (!v) { unmountButton(); closePanel(); return; }
    const row = ROW_SELECTORS.map((s) => document.querySelector(s)).find((el) => el && el.offsetParent !== null);
    const wantFloat = !row || S.forceFloat === v.id;
    const host = S.btnHost;
    if (host && host.isConnected && host.dataset.float === String(wantFloat) && (wantFloat || host.parentElement === row)) return;
    unmountButton();

    const hostEl = h("span", { id: "ytdl-btn-host", "data-float": String(wantFloat) });
    const root = hostEl.attachShadow({ mode: "open" });
    const wrap = h("div", { class: "theme" + (isDark() ? " dark" : "") });
    wrap.append(
      h("style", { text: CSS }),
      h("button", { class: "pill" + (wantFloat ? " float" : ""), title: "Download this video", onclick: togglePanel },
        makeIcon(), "Download"));
    root.append(wrap);
    (wantFloat ? document.body : row).append(hostEl);
    S.btnHost = hostEl;
    if (!wantFloat) setTimeout(() => verifyVisible(v.id), 600);
  }

  // YouTube hides action buttons it doesn't know about when the row is tight (narrow window).
  // If ours can't actually be seen/clicked, use the floating button instead.
  function verifyVisible(videoId) {
    const el = S.btnHost;
    if (!el || !el.isConnected || el.dataset.float === "true") return;
    // layout isn't meaningful in a background tab or a zero-size window; re-check when it's shown
    if (document.visibilityState !== "visible" || !innerWidth || !innerHeight) return;
    const r = el.getBoundingClientRect();
    const hit = r.width > 0 ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    const clipped = r.width === 0 || r.right > innerWidth || r.left < 0 || (hit !== el && !el.contains(hit));
    if (clipped && S.forceFloat !== videoId) {
      S.forceFloat = videoId;
      mountButton();
    }
  }
  function onNavigate() {
    mountButton();
    if (S.open) loadInfo(); // panel left open while moving to another video
  }

  function unmountButton() {
    S.btnHost && S.btnHost.remove();
    S.btnHost = null;
  }

  // ---- panel -------------------------------------------------------------------
  function buildPanel() {
    const R = S.refs = {};
    const sel = (cls, ...kids) => h("select", { class: cls }, ...kids);
    const opt = (v, t, selected) => h("option", { value: v, selected }, t);

    R.thumb = h("img", { alt: "" });
    R.title = h("div", { class: "title" }, "Loading…");
    R.sub = h("div", { class: "sub" });
    R.notice = h("div", { class: "notice", hidden: true });

    R.tabVideo = h("button", { onclick: () => setMode("video") }, "Video · MP4");
    R.tabAudio = h("button", { onclick: () => setMode("audio") }, "Audio");

    R.quality = sel("quality");
    R.rowVideo = h("div", { class: "row" }, h("label", { class: "k" }, "Quality"), R.quality);

    R.format = sel("format",
      ...[["mp3", "MP3"], ["m4a", "M4A (AAC)"], ["opus", "Opus"], ["flac", "FLAC (lossless)"], ["wav", "WAV (lossless)"]].map(([v, t]) => opt(v, t)));
    R.bitrate = sel("bitrate", ...["128", "192", "256", "320"].map((b) => opt(b, b + " kbps")));
    R.rowAudio = h("div", { class: "row" }, h("label", { class: "k" }, "Format"), R.format, R.bitrate);

    R.start = h("input", { type: "text", placeholder: "start", "aria-label": "Clip start" });
    R.end = h("input", { type: "text", placeholder: "end", "aria-label": "Clip end" });
    R.chapters = sel("chapters", opt("", "Chapters…"));
    R.rowClip = h("div", { class: "row" }, h("label", { class: "k" }, "Clip"),
      R.start, h("button", { class: "mini", title: "Use current playback time", onclick: () => nowInto(R.start) }, "Now"),
      R.end, h("button", { class: "mini", title: "Use current playback time", onclick: () => nowInto(R.end) }, "Now"));
    R.rowChapters = h("div", { class: "row", hidden: true }, h("label", { class: "k" }), R.chapters);

    R.subs = sel("subs", opt("", "None"));
    R.rowSubs = h("div", { class: "row" }, h("label", { class: "k" }, "Subtitles"), R.subs);

    const check = (key, label, hint) => {
      const input = h("input", { type: "checkbox" });
      return Object.assign(h("label", { class: "check" }, input, label, hint && h("small", {}, hint)), { input });
    };
    R.cSponsor = check("sponsorblock", "Cut sponsor segments", "(SponsorBlock)");
    R.cMeta = check("metadata", "Embed title, cover art & chapters");
    R.cPlaylist = check("playlist", "Download the whole playlist");
    R.cPlaylist.hidden = true;

    R.go = h("button", { class: "go", onclick: () => start(S.mode) }, "Download");
    R.msg = h("div", { class: "msg" });
    R.moreRow = h("div", { class: "more" },
      h("button", { class: "mini", onclick: () => start("thumb") }, "Save thumbnail"),
      h("button", { class: "mini", onclick: () => start("subs") }, "Subtitles only (.srt)"));
    R.jobs = h("div", { class: "jobs" });

    const panel = h("div", { class: "panel", hidden: true },
      h("div", { class: "head" }, R.thumb, h("div", { class: "meta" }, R.title, R.sub),
        h("button", { class: "close", title: "Close", onclick: closePanel }, "×")),
      R.notice,
      h("div", { class: "seg" }, R.tabVideo, R.tabAudio),
      R.rowVideo, R.rowAudio, R.rowClip, R.rowChapters, R.rowSubs,
      R.cSponsor, R.cMeta, R.cPlaylist,
      R.go, R.moreRow, R.msg, R.jobs);
    R.panel = panel;

    for (const el of [R.quality, R.format, R.bitrate, R.subs, R.cSponsor.input, R.cMeta.input, R.cPlaylist.input]) {
      el.addEventListener("change", refreshLabel);
    }
    R.chapters.addEventListener("change", () => {
      const c = S.info && S.info.chapters[+R.chapters.value];
      if (c) { R.start.value = fmtTime(c.start); R.end.value = c.end ? fmtTime(c.end) : ""; }
      refreshLabel();
    });
    for (const el of [R.start, R.end]) el.addEventListener("input", refreshLabel);

    const hostEl = h("div", { id: "ytdl-panel-host" });
    const wrap = h("div", { class: "theme" }, h("style", { text: CSS }), panel);
    hostEl.attachShadow({ mode: "open" }).append(wrap);
    S.panelHost = hostEl;
    S.themeEl = wrap;
    document.body.append(hostEl);
  }

  function nowInto(input) {
    const vid = document.querySelector("video");
    if (vid) { input.value = fmtTime(vid.currentTime); refreshLabel(); }
  }

  function setMode(m) {
    S.mode = m;
    refreshLabel();
  }

  function clip() {
    const R = S.refs;
    const start = parseTime(R.start.value), end = parseTime(R.end.value);
    const bad = Number.isNaN(start) || Number.isNaN(end) || (end != null && end <= (start || 0));
    R.start.classList.toggle("bad", Number.isNaN(start) || bad);
    R.end.classList.toggle("bad", Number.isNaN(end) || bad);
    return { start, end, bad };
  }

  function qualitySize() {
    const q = S.info && S.info.qualities.find((x) => String(x.height) === S.refs.quality.value);
    return q ? q.size : 0;
  }

  function refreshLabel() {
    const R = S.refs, video = S.mode === "video";
    R.tabVideo.classList.toggle("on", video);
    R.tabAudio.classList.toggle("on", !video);
    R.rowVideo.hidden = !video;
    R.rowAudio.hidden = video;
    R.bitrate.hidden = R.format.value !== "mp3";
    const { start, end, bad } = clip();
    const clipped = start != null || end != null;
    R.rowSubs.hidden = !video || R.subs.options.length <= 1;
    let text = video
      ? `Download MP4 · ${R.quality.value === "0" ? "best" : R.quality.value + "p"}`
      : `Download ${R.format.options[R.format.selectedIndex].text.split(" ")[0]}` + (R.format.value === "mp3" ? ` · ${R.bitrate.value} kbps` : "");
    if (clipped) text += " · clip";
    else if (video) { const s = qualitySize(); if (s) text += ` · ~${fmtSize(s)}`; }
    R.go.textContent = text;
    R.go.disabled = bad || !S.info;
  }

  function fillInfo(info) {
    const R = S.refs, p = S.prefs;
    S.info = info;
    R.thumb.src = info.thumbnail || "";
    R.title.textContent = info.title || "";
    R.sub.textContent = [info.channel, fmtTime(info.duration)].filter(Boolean).join(" · ");
    const notice = (msg, err) => { R.notice.hidden = !msg; R.notice.textContent = msg || ""; R.notice.classList.toggle("err", !!err); };
    notice(info.is_live ? "Live streams can't be downloaded until they finish." : "", true);

    R.quality.replaceChildren(
      h("option", { value: "0" }, "Best available"),
      ...info.qualities.map((q) => h("option", { value: q.height }, `${q.height}p` + (q.size ? `  ·  ~${fmtSize(q.size)}` : ""))));
    // restore preferred quality (closest available at or below it)
    const want = p.height && info.qualities.find((q) => q.height <= p.height);
    R.quality.value = want ? String(want.height) : "0";

    R.subs.replaceChildren(h("option", { value: "" }, "None"),
      ...info.subtitles.map((l) => h("option", { value: l }, l)),
      ...info.auto_subtitles.map((l) => h("option", { value: l }, `${l} (auto)`)));

    R.chapters.replaceChildren(h("option", { value: "" }, "Chapters…"),
      ...info.chapters.map((c, i) => h("option", { value: i }, `${fmtTime(c.start)}  ${c.title}`)));
    R.rowChapters.hidden = !info.chapters.length;
    R.start.value = R.end.value = "";
    refreshLabel();
  }

  async function loadInfo() {
    const v = currentVideo();
    if (!v) return;
    const R = S.refs;
    if (S.infoFor === v.id && S.info) return refreshLabel();
    S.info = null; S.infoFor = v.id;
    R.title.textContent = "Loading…"; R.sub.textContent = ""; R.thumb.removeAttribute("src");
    R.msg.textContent = ""; R.go.disabled = true;
    R.cPlaylist.hidden = !v.list;
    R.cPlaylist.input.checked = false;
    const info = await api("/info", { url: downloadUrl(v, false) });
    if (S.infoFor !== v.id) return; // user navigated away meanwhile
    if (info.error) {
      S.infoFor = null;
      R.title.textContent = "Couldn't load video details";
      R.msg.textContent = errorText(info.error);
      if (info.error === "offline") R.msg.append(h("div", {}, "Then reopen this panel."));
      return;
    }
    fillInfo(info);
  }

  async function start(mode) {
    const R = S.refs, v = currentVideo();
    if (!v) return;
    const { start: s, end: e, bad } = clip();
    if (bad && (mode === "video" || mode === "audio")) return;
    R.msg.textContent = "";
    const prefs = {
      ...S.prefs,
      height: +R.quality.value || 0,
      audio_format: R.format.value, bitrate: R.bitrate.value,
      sponsorblock: R.cSponsor.input.checked, metadata: R.cMeta.input.checked,
    };
    S.prefs = prefs;
    setPrefs(prefs);
    const body = {
      url: downloadUrl(v, R.cPlaylist.input.checked),
      title: S.info ? S.info.title : "",
      mode,
      height: prefs.height, audio_format: prefs.audio_format, bitrate: prefs.bitrate,
      start: s, end: e,
      sponsorblock: prefs.sponsorblock, metadata: prefs.metadata,
      playlist: R.cPlaylist.input.checked,
      sub_lang: R.subs.value || (mode === "subs" ? defaultSubLang() : ""),
    };
    const r = await api("/download", body);
    if (r.error) {
      R.msg.textContent = errorText(r.error);
      showToast("Couldn't start the download", errorText(r.error), "error");
      return;
    }
    S.mine.add(r.id);
    showToast("Download started", `${labelFor(body)} · ${body.title || "YouTube video"}`);
    pollJobs();
  }

  function defaultSubLang() {
    const i = S.info;
    return (i && (i.subtitles[0] || i.auto_subtitles[0])) || "en";
  }

  async function pollJobs() {
    clearTimeout(S.poll);
    if (!S.open) return;
    const r = await api("/jobs");
    if (r.jobs) {
      const mine = r.jobs.filter((j) => S.mine.has(j.id));
      S.refs.jobs.replaceChildren(...mine.map((j) => jobRow(j, { onChange: pollJobs })));
      if (mine.some(isActive)) S.poll = setTimeout(pollJobs, 800);
    }
  }

  async function openPanel() {
    if (!S.panelHost) buildPanel();
    S.prefs = await getPrefs();
    const R = S.refs, p = S.prefs;
    R.format.value = p.audio_format; R.bitrate.value = p.bitrate;
    R.cSponsor.input.checked = p.sponsorblock; R.cMeta.input.checked = p.metadata;
    S.themeEl.classList.toggle("dark", isDark());
    positionPanel();
    R.panel.hidden = false;
    S.open = true;
    refreshLabel();
    pollJobs();
    loadInfo();
  }

  function positionPanel() {
    const btn = S.btnHost && S.btnHost.getBoundingClientRect();
    const st = S.refs.panel.style, W = 384;
    if (!btn || S.btnHost.dataset.float === "true") {
      st.top = "auto"; st.left = "auto"; st.right = "20px"; st.bottom = "76px";
      return;
    }
    const left = Math.max(12, Math.min(btn.right - W, innerWidth - W - 12));
    st.bottom = "auto"; st.right = "auto"; st.left = left + "px";
    st.top = Math.max(12, Math.min(btn.bottom + 8, innerHeight - 200)) + "px";
  }

  function closePanel() {
    if (!S.refs.panel) return;
    S.refs.panel.hidden = true;
    S.open = false;
    clearTimeout(S.poll);
  }

  const togglePanel = () => (S.open ? closePanel() : openPanel());

  // click outside / Esc closes
  document.addEventListener("mousedown", (e) => {
    if (!S.open) return;
    const path = e.composedPath();
    if (!path.includes(S.panelHost) && !path.includes(S.btnHost)) closePanel();
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && S.open) closePanel(); }, true);
  document.addEventListener("visibilitychange", () => {
    const v = currentVideo();
    if (v && document.visibilityState === "visible") setTimeout(() => verifyVisible(v.id), 600);
  });
  addEventListener("resize", () => {
    if (S.open) positionPanel();
    const v = currentVideo();
    if (v) verifyVisible(v.id);
  });

  // ---- keep the button alive across YouTube's SPA navigation ---------------------
  let timer = null;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(onNavigate, 250); };
  document.addEventListener("yt-navigate-finish", schedule);
  document.addEventListener("yt-page-data-updated", schedule);
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  onNavigate();
})();
