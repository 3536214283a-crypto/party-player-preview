/* ============ 元旦晚会 · 主逻辑 ============ */
(function () {
  'use strict';

  /* 快捷键面板：按钮点击 + C 键开关 + Esc 关闭（capture 委托，独立于后续代码） */
  (function initKbdModal() {
    function bind() {
      const m = document.getElementById('kbdModal');
      if (!m) return;
      const close = () => m.classList.remove('open');
      const c = document.getElementById('kbdClose');
      if (c) c.addEventListener('click', close);
      m.addEventListener('click', (e) => { if (e.target === m) close(); });
      window.__kbdClose = close;
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bind);
    } else {
      bind();
    }
    document.addEventListener('click', function (e) {
      const t = e.target && e.target.closest ? e.target.closest('#btnKbd, #btnKbd2, .kbd-tip-btn') : null;
      if (!t) return;
      const m = document.getElementById('kbdModal');
      if (m) m.classList.toggle('open');
    }, true);
    document.addEventListener('keydown', function (e) {
      const k = e.key;
      const m = document.getElementById('kbdModal');
      if (!m) return;
      const tag = ((e.target && e.target.tagName) || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || e.isComposing) return;
      if (k === 'c' || k === 'C' || k === '?') {
        e.preventDefault();
        m.classList.toggle('open');
      } else if (k === 'Escape' && m.classList.contains('open')) {
        e.stopPropagation();
        m.classList.remove('open');
      }
    }, true);
  })();

  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 带快捷键角标的按钮：只换开头文字，别用 textContent 把 <kbd> 一起清掉
  function setBtnLabel(el, text) {
    if (!el) return;
    if (el.firstChild && el.firstChild.nodeType === 3) el.firstChild.nodeValue = text;
    else el.insertBefore(document.createTextNode(text), el.firstChild);
  }
  const fmt = (s) => {
    if (!isFinite(s) || s < 0) s = 0;
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  /* ---------- 基础元素 ---------- */
  const body = document.body;
  // v4.0 炫彩动态壁纸：WebGL 版 VividWall 优先，异常时回退旧 Canvas 壁纸
  let bgFx;
  try {
    bgFx = (window.VividWall ? new VividWall($('bgFx')) : new BackgroundFX($('bgFx')));
  } catch (e) {
    bgFx = new BackgroundFX($('bgFx'));
  }
  const fw = new Fireworks($('fwFx'));
  // 主界面模式动态壁纸（独立 Canvas，按需启停）
  let mainWall = null;
  try {
    if (window.MainWall && $('mainWall')) mainWall = new MainWall($('mainWall'));
  } catch (e) { mainWall = null; }

  const audioEl = new Audio();
  audioEl.preload = 'metadata';
  // 小品模式独立 BGM 播放器：与播放器 BGM 完全分离，互不干扰
  const skAudioEl = new Audio();
  skAudioEl.preload = 'metadata';
  // MP4 播放引擎：WebCodecs 解码 + canvas 渲染（不支持时自动回退原生 video）
  let videoEl = $('musicVideo');
  if (!videoEl.__isVideoEngine && window.MP4Engine) {
    const oldVideo = videoEl;
    const canvas = document.createElement('canvas');
    canvas.id = 'musicVideoCanvas';
    oldVideo.parentElement.insertBefore(canvas, oldVideo.nextSibling);
    const engine = new MP4Engine({ video: oldVideo, canvas, container: oldVideo.parentElement });
    videoEl = engine;
  }

  const state = {
    showIdx: -1,
    mode: 'main',
    source: 'bgm',
    playing: false,
    volume: 0.72,
    muted: false,
    duration: 0,
    title: '新年喜庆背景乐',
    sub: '内置 · 锣鼓喧天 · 自动循环',
    lyricKey: '',
    lyricsLoaded: false
  };
  // 进道别前主播放器在放什么（audio / bgm），返回时接回来
  let farewellPaused = null;

  /* ---------- 音频总线 ---------- */
  let ctx = null, master = null, analyser = null, beatAnalyser = null, bgm = null;
  const freqData = new Uint8Array(128);
  const timeData = new Uint8Array(256);

  function ensureAudio() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.8;
    // 专门给烟花卡点用的分析器：频段更细、响应更快，挂在音量之后不打扰原来的频谱显示
    beatAnalyser = ctx.createAnalyser();
    beatAnalyser.fftSize = 1024;
    beatAnalyser.smoothingTimeConstant = 0.55;
    master.gain.value = state.volume;
    master.connect(analyser);
    analyser.connect(beatAnalyser);
    beatAnalyser.connect(ctx.destination);
    bgm = new FestiveBGM(ctx, master);
    if (fw && fw.setAudio) fw.setAudio(beatAnalyser, isAudioActive);
  }

  function attach(el) {
    if (!el || !ctx) return;
    if (el.__isVideoEngine && el.__attachGraph) {
      try { el.__attachGraph(ctx, master); } catch (e) { /* 图标未就绪 */ }
      return;
    }
    if (el.__attached) return;
    try {
      const src = ctx.createMediaElementSource(el);
      src.connect(master);
      el.__attached = true;
    } catch (e) { /* 已连接过 */ }
  }

  function setVolume(v) {
    state.volume = v;
    if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
    try { localStorage.setItem('ny-volume', String(v)); } catch (e) {}
  }

  try {
    const saved = parseFloat(localStorage.getItem('ny-volume'));
    if (!isNaN(saved)) state.volume = clamp(saved, 0, 1);
  } catch (e) {}

  /* ---------- Toast ---------- */
  let toastTimer = null;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  /* ---------- 歌词 ---------- */
  const lyricsView = new LyricsView($('lyricsTrack'), $('lyricsViewport'));
  const DEFAULT_POEM = [
    '爆竹声中一岁除',
    '春风送暖入屠苏',
    '千门万户曈曈日',
    '总把新桃换旧符',
    '—— 王安石《元日》',
    '',
    '🏮 恭贺新禧 · 万事如意 🏮'
  ];
  lyricsView.setPoem(DEFAULT_POEM);

  // 恢复内置歌词与标题（音乐停止 / 播完时用）
  /* ---------- 歌词逐帧同步：高精度媒体时钟 + 0.01ms 微调 + 烟花鼓点节拍 ---------- */
  let lyricLastBeat = -1;
  const AUTO_OFFSET_KEY = 'ny-auto-lyric-offsets';
  let autoOffsets = {};
  try {
    const rawOffsets = JSON.parse(localStorage.getItem(AUTO_OFFSET_KEY) || '{}');
    if (rawOffsets && typeof rawOffsets === 'object') autoOffsets = rawOffsets;
  } catch (e) {}
  // 旧的手动微调数据已废弃，清掉避免误导
  try {
    localStorage.removeItem('ny-lyric-offsets');
    localStorage.removeItem('ny-subtitle-offsets');
  } catch (e) {}
  let lyricOffsetMs = 0;
  let lyricKey = '';
  let subtitleEnabled = true;
  try { subtitleEnabled = localStorage.getItem('ny-subtitle-enabled') !== '0'; } catch (e) {}
  let autoAlignToken = 0;
  let autoAlign = { state: 'idle', offsetMs: 0, stdMs: 0, matched: 0, total: 0, charLines: 0, charMatched: 0, wordLocked: 0, reliable: false, message: '自动对齐待命' };
  const AUTO_ALIGN_CACHE_KEY = 'ny-auto-lyric-align-v6';
  let autoAlignCache = {};
  try {
    const rawAlignCache = JSON.parse(localStorage.getItem(AUTO_ALIGN_CACHE_KEY) || '{}');
    if (rawAlignCache && typeof rawAlignCache === 'object') autoAlignCache = rawAlignCache;
  } catch (e) {}
  // v4.5 以 LRC 原始时间为锚逐行逐字对齐：旧版遗留的全局偏移一次性清空，避免暂时错位
  try {
    if (!localStorage.getItem('ny-auto-lyric-v6-migrated')) {
      autoOffsets = {};
      localStorage.setItem(AUTO_OFFSET_KEY, '{}');
      localStorage.setItem('ny-auto-lyric-v6-migrated', '1');
    }
  } catch (e) {}
  const lyricClock = {
    el: null, source: '', paused: true, rate: 1,
    media: 0, perf: 0, lastRaw: null, err: 0
  };

  function lyricLatency() {
    // 媒体元素的 currentTime 已由 Chromium 按音频输出时钟推进；再把 WebAudio 的
    // baseLatency / outputLatency 加一次会让歌词提前，之前的“对不上”主要来自这里。
    return 0;
  }

  function lyricAnchor(el, raw, now) {
    lyricClock.el = el;
    lyricClock.source = state.source;
    lyricClock.media = raw;
    lyricClock.perf = now;
    lyricClock.lastRaw = raw;
    lyricClock.err = 0;
    lyricClock.paused = !!el.paused;
    lyricClock.rate = el.playbackRate || 1;
  }

  function lyricResetClock() {
    lyricClock.el = null;
    lyricClock.source = '';
    lyricClock.lastRaw = null;
    lyricClock.err = 0;
  }

  function lyricRawTime() {
    if (state.source !== 'audio' && state.source !== 'video') return null;
    const el = state.source === 'video' ? videoEl : audioEl;
    let raw;
    try { raw = el.currentTime; } catch (e) { return null; }
    if (!isFinite(raw)) return null;
    const now = performance.now();
    const paused = !!el.paused || !!el.seeking;
    const rate = el.playbackRate || 1;
    if (paused) {
      lyricAnchor(el, raw, now);
      lyricClock.paused = true;
      return raw;
    }
    if (!lyricClock.el || lyricClock.el !== el || lyricClock.source !== state.source ||
        lyricClock.paused || lyricClock.rate !== rate) {
      lyricAnchor(el, raw, now);
      lyricClock.paused = false;
      return raw;
    }
    let est = lyricClock.media + (now - lyricClock.perf) / 1000 * rate;
    if (raw !== lyricClock.lastRaw) {
      const err = raw - est;
      lyricClock.lastRaw = raw;
      if (Math.abs(err) > 0.6 || raw < lyricClock.media - 0.2) {
        lyricAnchor(el, raw, now);
        lyricClock.paused = false;
        est = raw;
      } else {
        // Chromium 的 currentTime 约 250ms 才跳一次；用慢速 PLL 吸收真实漂移，
        // 不跟着量化台阶抖动，让逐字进度保持高精度平滑。
        lyricClock.err = lyricClock.err * 0.9 + err * 0.1;
        if (Math.abs(lyricClock.err) > 0.015) {
          lyricClock.media += lyricClock.err * 0.35;
          lyricClock.perf = now;
          lyricClock.err *= 0.7;
          est = lyricClock.media;
        }
      }
    }
    const d = el.duration;
    if (isFinite(d) && d > 0) est = Math.min(est, d);
    return Math.max(0, est);
  }

  function lyricDisplayTime() {
    const t = lyricRawTime();
    if (t == null) return null;
    return t - lyricLatency() - lyricOffsetMs / 1000;
  }

  function lyricLineAtTime(t) {
    const lines = lyricsView && lyricsView.lines;
    if (!lines || !lines.length || !lyricsView.timed) return '';
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (t + 0.00001 >= lines[i].time) idx = i;
      else break;
    }
    if (idx < 0) return '';
    const base = lines[idx].time;
    let text = lines[idx].text || '';
    for (let j = idx + 1; j < lines.length; j++) {
      if (Math.abs(lines[j].time - base) < 0.00001) text += (text ? ' / ' : '') + (lines[j].text || '');
      else break;
    }
    return text;
  }

  function updateVideoSubtitle() {
    const el = $('videoSubtitle');
    if (!el) return;
    if (!body.classList.contains('video-mode') || !subtitleEnabled || !state.lyricsLoaded || !lyricsView || !lyricsView.timed) {
      el.classList.remove('show');
      el.textContent = '';
      return;
    }
    const raw = lyricRawTime();
    if (raw == null) { el.classList.remove('show'); return; }
    const text = lyricLineAtTime(raw - lyricOffsetMs / 1000);
    if (text) {
      el.textContent = text;
      el.classList.add('show');
    } else {
      el.textContent = '';
      el.classList.remove('show');
    }
  }

  function updateSubtitleUI() {
    const cb = $('calibSubEnabled');
    if (cb) cb.checked = subtitleEnabled;
  }

  function syncLyricsNow() {
    if (!lyricsView || !state.lyricsLoaded) return;
    const t = lyricDisplayTime();
    if (t == null) return;
    if (lyricsView.setTime) lyricsView.setTime(t);
    updateVideoSubtitle();
  }

  function updateLyricsFrame() {
    if (!lyricsView || !state.lyricsLoaded) return;
    const t = lyricDisplayTime();
    if (t == null) return;
    try {
      if (fw && fw.getBeatState) {
        const bs = fw.getBeatState();
        if (bs && bs.beatCount !== lyricLastBeat) {
          const first = lyricLastBeat < 0;
          lyricLastBeat = bs.beatCount;
          if (!first && bs.active && lyricsView.onBeat) {
            lyricsView.onBeat(t, { bpm: bs.bpm, energy: bs.energy });
          }
        }
      }
    } catch (e) {}
    if (lyricsView.setTime) lyricsView.setTime(t);
    updateVideoSubtitle();
  }

  function lyricSeeked() {
    lyricResetClock();
    if (lyricsView && lyricsView.onSeek) lyricsView.onSeek();
    lyricLastBeat = -1;
    syncLyricsNow();
  }

  /* ---------- 自动歌词对齐：分析音频 / 视频人声起音，逐行 + 逐字对齐并缓存 ---------- */
  function currentLyricKey() {
    return state.lyricKey || state.title || '';
  }

  function autoAlignText() {
    if (autoAlign.state === 'working') return autoAlign.message || '正在自动对齐歌词…';
    if (autoAlign.state === 'error') return '自动对齐失败：' + (autoAlign.message || '未知错误');
    if (autoAlign.state === 'done') {
      if (autoAlign.reliable) {
        let out = '自动对齐';
        if (autoAlign.total > 0) out += ' · 行 ' + autoAlign.matched + '/' + autoAlign.total;
        if (autoAlign.charLines > 0) out += ' · 逐字 ' + autoAlign.charLines + ' 行';
        return out;
      }
      return '自动对齐：未找到稳定偏差，保持原时间';
    }
    return autoAlign.message || '自动对齐待命';
  }

  function updateAutoAlignUI(info) {
    if (info) autoAlign = Object.assign({}, autoAlign, info);
    const txt = $('lyricAutoText');
    if (txt) txt.textContent = autoAlignText();
    const box = $('lyricAuto');
    if (box) box.classList.toggle('working', autoAlign.state === 'working');
    const st = $('calibAutoStatus');
    if (st) st.textContent = autoAlignText();
    const cbox = $('calibAutoBox');
    if (cbox) cbox.classList.toggle('working', autoAlign.state === 'working');
  }

  function applyAutoOffset(ms, key) {
    lyricOffsetMs = clamp(Math.round(Number(ms) * 100) / 100, -60000, 60000);
    if (!key) return;
    if (Math.abs(lyricOffsetMs) < 0.0001) delete autoOffsets[key];
    else autoOffsets[key] = lyricOffsetMs;
    try { localStorage.setItem(AUTO_OFFSET_KEY, JSON.stringify(autoOffsets)); } catch (e) {}
  }

  function autoCacheKey(rawLines) {
    const name = currentLyricKey() || state.title || '';
    let h = 5381;
    for (let i = 0; i < rawLines.length; i++) {
      const l = rawLines[i];
      const s = (isFinite(l.time) ? l.time : -1).toFixed(3) + '|' + (l.text || '');
      for (let j = 0; j < s.length; j++) h = ((h * 33) ^ s.charCodeAt(j)) >>> 0;
    }
    return name + ':' + rawLines.length + ':' + h.toString(36);
  }

  function saveAutoCache(key, r) {
    if (!key || !r || r.version < 6) return;
    autoAlignCache[key] = {
      t: Date.now(), version: r.version || 6,
      lineTimes: r.lineTimes || [], chunkStarts: r.chunkStarts || [], autoEnds: r.autoEnds || [],
      reliable: !!r.reliable, offsetMs: r.offsetMs || 0, stdMs: r.stdMs || 0,
      matched: r.matched || 0, total: r.total || 0, charLines: r.charLines || 0,
      charMatched: r.charMatched || 0, wordLocked: r.wordLocked || 0,
      duration: r.duration || state.duration || 0
    };
    const prune = (max) => {
      const keys = Object.keys(autoAlignCache);
      if (keys.length <= max) return;
      keys.sort((a, b) => ((autoAlignCache[a] && autoAlignCache[a].t) || 0) - ((autoAlignCache[b] && autoAlignCache[b].t) || 0));
      for (let i = 0; i < keys.length - max; i++) delete autoAlignCache[keys[i]];
    };
    try {
      prune(32);
      localStorage.setItem(AUTO_ALIGN_CACHE_KEY, JSON.stringify(autoAlignCache));
    } catch (e) {
      try {
        prune(12);
        localStorage.setItem(AUTO_ALIGN_CACHE_KEY, JSON.stringify(autoAlignCache));
      } catch (e2) {}
    }
  }

  function autoAlignDetail(r) {
    return {
      state: 'done', reliable: !!r.reliable, offsetMs: 0, message: '',
      stdMs: r.stdMs || 0, matched: r.matched || 0, total: r.total || 0,
      charLines: r.charLines || 0, charMatched: r.charMatched || 0, wordLocked: r.wordLocked || 0
    };
  }

  // 把逐行起唱时间、逐字起音、行尾时间写回歌词行（原始时间保存在 __rawTime）
  function applyAutoAlignResult(lines, rawLines, r) {
    if (!lines || !rawLines) return false;
    const reliable = !!(r && r.version >= 6 && r.reliable);
    const lt = (r && r.lineTimes) || [], cs = (r && r.chunkStarts) || [], ae = (r && r.autoEnds) || [];
    let prev = -1;
    let dirty = reliable;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i], rawLine = rawLines[i];
      if (!line) continue;
      const base = rawLine && isFinite(rawLine.time) ? +rawLine.time : (isFinite(line.time) ? +line.time : 0);
      if (!reliable) {
        if (line.__autoChunkStarts || line.__autoEnd) dirty = true;
        line.time = base;
        line.__autoChunkStarts = null;
        line.__autoEnd = null;
        continue;
      }
      let engineT = Number(lt[i]);
      if (!isFinite(engineT) || engineT < 0) engineT = base;
      let t = engineT;
      if (t <= prev + 0.0005) t = Math.max(0, prev + 0.0005);
      const shift = t - engineT;   // 仅在单调修正时才有非零值；引擎的逐字/行尾已在同一时间轴上
      if (Array.isArray(cs[i]) && cs[i].length) {
        line.__autoChunkStarts = cs[i].map((v) => (isFinite(v) ? v + shift : t));
      } else {
        line.__autoChunkStarts = null;
      }
      const end = Number(ae[i]);
      line.__autoEnd = isFinite(end) && end > 0 ? end + shift : null;
      line.time = Math.round(t * 1000000) / 1000000;
      prev = line.time;
    }
    return dirty;
  }

  async function startAutoAlign(media, lines) {
    if (!window.AutoLyricSync || !window.AutoLyricSync.alignMedia) return;
    if (!lines || !lines.length) return;
    const startedAt = performance.now();
    // 记住 LRC 原始时间：引擎始终以原始时间为锚，重复分析也不会叠加偏移
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l && l.__rawTime == null && isFinite(l.time)) l.__rawTime = +l.time;
    }
    const rawLines = lines.map((l) => ({
      time: l && l.__rawTime != null ? l.__rawTime : (l ? l.time : -1),
      text: l ? l.text : '',
      words: l ? l.words : undefined
    }));
    const usable = window.AutoLyricSync.usableLines ? window.AutoLyricSync.usableLines(rawLines) : rawLines;
    const total = usable.length;
    const key = currentLyricKey();
    const ck = autoCacheKey(rawLines);
    if (total < 4) {
      updateAutoAlignUI({ state: 'done', reliable: false, offsetMs: 0, matched: 0, total: total, stdMs: 0, charLines: 0, charMatched: 0, wordLocked: 0 });
      return;
    }
    const token = ++autoAlignToken;
    const finish = (r, fromCache) => {
      if (token !== autoAlignToken) return;
      const changed = applyAutoAlignResult(lines, rawLines, r);
      // v5 已把偏移写进逐行时间，全局偏移归零，避免二次平移
      applyAutoOffset(0, key);
      updateAutoAlignUI(Object.assign(autoAlignDetail(r || {}), {
        tookMs: Math.round(performance.now() - startedAt),
        decodeMs: (r && r._decodeMs) || 0, analyzeMs: (r && r._analyzeMs) || 0
      }));
      if (changed || fromCache) {
        if (lyricsView && lyricsView.setLines) lyricsView.setLines(lines, true, state.duration || (r && r.duration) || 0);
      }
      lyricResetClock();
      syncLyricsNow();
    };
    updateAutoAlignUI({ state: 'working', message: '正在自动对齐歌词…', offsetMs: 0, reliable: false, matched: 0, total: total, stdMs: 0, charLines: 0, charMatched: 0, wordLocked: 0 });
    const cached = autoAlignCache[ck];
    if (cached && cached.version >= 6) {
      finish(Object.assign({ version: 6 }, cached), true);
      return;
    }
    try {
      let source = null;
      if (media && media.__ppFile && media.__ppFile.arrayBuffer) source = await media.__ppFile.arrayBuffer();
      else if (media && media.__ppMediaName && window.api && window.api.readMediaFile) source = await window.api.readMediaFile(media.__ppMediaName);
      else if (media && (media.currentSrc || media.src)) source = media.currentSrc || media.src;
      if (!source) throw new Error('没有可分析的媒体');
      let stage = 'decode';
      const progressText = (p) => {
        if (stage === 'analyze') {
          const q = Math.max(0, Math.min(1, (p - 0.55) / 0.45));
          return '正在分析人声起音… ' + Math.round((0.2 + 0.8 * q) * 100) + '%';
        }
        return '正在解码音频… ' + Math.min(20, Math.round(p * 100)) + '%';
      };
      const r = await window.AutoLyricSync.alignMedia(source, rawLines, {
        ctx: ctx,
        onStage: (s) => {
          if (token !== autoAlignToken) return;
          stage = s;
          updateAutoAlignUI({ state: 'working', message: s === 'analyze' ? '正在分析人声起音…' : '正在解码音频…' });
        },
        onProgress: (p) => {
          if (token !== autoAlignToken) return;
          const label = progressText(p);
          const t = $('lyricAutoText');
          if (t) t.textContent = label;
          const st = $('calibAutoStatus');
          if (st) st.textContent = label;
        }
      });
      if (token !== autoAlignToken) return;
      if (r && r.version >= 6) saveAutoCache(ck, r);
      finish(r, false);
    } catch (e) {
      if (token !== autoAlignToken) return;
      updateAutoAlignUI({ state: 'error', reliable: false, message: (e && e.message) || String(e) });
    }
  }

  function loadLyricOffset() {
    lyricKey = currentLyricKey();
    const v = autoOffsets[lyricKey];
    lyricOffsetMs = isFinite(v) ? Number(v) : 0;
    if (isFinite(v)) {
      updateAutoAlignUI({ state: 'done', reliable: true, offsetMs: lyricOffsetMs, message: '', matched: 0, total: 0 });
    } else {
      updateAutoAlignUI({ state: 'idle', reliable: false, offsetMs: 0, matched: 0, total: 0, message: '自动对齐待命' });
    }
    updateSubtitleUI();
    lyricResetClock();
    syncLyricsNow();
  }

  let bgmLyricsShown = false;
  let bgmUiStep = -1;   // 背景乐进度条上一次刷新的 20fps 步进
  function resetLyricsPanel() {
    bgmLyricsShown = false;
    const n = $('lyricsName');
    if (n) n.textContent = '♪ 歌 词';
    lyricsView.setPoem(DEFAULT_POEM);
    const tip = $('lyricsTip');
    if (tip) tip.textContent = '拖入 .lrc 文件即可同步歌词';
    state.lyricsLoaded = false;
    lyricLastBeat = -1;
  }

  function loadLyricsText(text, name) {
    const parsed = parseLRC(text);
    if (!parsed.lines.length) { toast('歌词文件是空的'); return; }
    lyricsView.setLines(parsed.lines, parsed.timed, state.duration);
    state.lyricsLoaded = true;
    syncLyricsNow();
    if (parsed.timed && (state.source === 'audio' || state.source === 'video')) {
      startAutoAlign(state.source === 'video' ? videoEl : audioEl, parsed.lines);
    }
    $('lyricsTip').textContent = `已载入 ${name || '歌词'} · ${parsed.lines.length} 行${parsed.timed ? ' · 已同步' : ' · 未带时间轴'}`;
    toast('歌词已载入');
  }

  /* ---------- 播放控制 ---------- */
  function setTrack(title, sub) {
    state.title = title;
    state.sub = sub;
    const t = $('trackTitle'), s = $('trackSub');
    if (t) { t.textContent = title; t.classList.remove('idle'); }
    if (s) { s.textContent = sub; s.classList.remove('idle'); }
  }

  function clearTrack() {
    state.title = '未在播放';
    state.sub = '点 ▶ 开始';
    const t = $('trackTitle'), s = $('trackSub');
    if (t) { t.textContent = '未在播放'; t.classList.add('idle'); }
    if (s) { s.textContent = '点 ▶ 开始'; s.classList.add('idle'); }
  }

  function stopOthers(keep) {
    // 有新的播放源接管时，道别模式那份「回来接回原来那首」的记忆就作废了
    farewellPaused = null;
    // 音频抢占视频时，把视频界面整个收掉，避免暂停帧留在舞台上
    if (keep !== 'video' && document.body.classList.contains('video-mode')) closeVideo();
    if (keep !== 'audio') { try { audioEl.pause(); } catch (e) {} }
    if (keep !== 'video') { try { videoEl.pause(); } catch (e) {} }
    if (keep !== 'bgm' && bgm && bgm.playing) { bgmAutoPaused = true; bgm.stop(); }
  }

  async function togglePlay() {
    // 道别模式不共用主播放器：空格/按钮都不应该把 BGM 或歌曲重新拉起来
    if (state.mode === 'farewell') return;
    // 小品模式用自己独立的一套 BGM，空格交给小品 BGM，不碰播放器
    if (state.mode === 'sketch') { toast('🎭 小品模式请用空格播放小品 BGM'); return; }
    // 主界面模式：空格只负责背景乐；之前停在节目音乐/视频上时，先切回 BGM
    if (state.mode === 'main' && (state.source === 'audio' || state.source === 'video')) {
      const it = BGMS.find((x) => x.id === currentBgm) || BGMS[0];
      if (!it) { toast('没有可用的 BGM，先导入一个吧'); syncPlayUI(); return; }
      playBgmItem(it);
      syncPlayUI();
      return;
    }
    // 节目音乐 / 视频只在音乐模式（播放器）里用，别的模式不许把暂停的歌重新拉起
    if (state.mode !== 'music' && (state.source === 'audio' || state.source === 'video')) {
      toast('🎵 节目音乐只在音乐模式播放，按 3 切回去');
      return;
    }
    ensureAudio();
    // 不在 user gesture 里 await 音频上下文，否则首次点击可能被浏览器挂起、要按两次才出声
    if (ctx.state === 'suspended') { try { ctx.resume().catch(() => {}); } catch (e) {} }

    if (state.source === 'bgm') {
      if (bgmPlaying()) {
        stopAllBgm();
        state.source = 'none';
      } else {
        const it = BGMS.find((x) => x.id === currentBgm) || BGMS[0];
        if (!it) { toast('没有可用的 BGM，先导入一个吧'); state.source = 'none'; syncPlayUI(); return; }
        playBgmItem(it);
      }
    } else if (state.source === 'audio') {
      if (audioEl.paused) {
        stopOthers('audio');
        try { await audioEl.play(); } catch (e) { toast('无法播放：' + (e.message || e)); }
      } else audioEl.pause();
    } else if (state.source === 'video') {
      if (videoEl.paused) {
        stopOthers('video');
        try { await videoEl.play(); } catch (e) { toast('无法播放：' + (e.message || e)); }
      } else videoEl.pause();
    } else {
      // 停在“没有播放源”（用 ▶ 关掉背景乐、或关掉视频）时，再按播放要能重新拉起背景乐
      const it = BGMS.find((x) => x.id === currentBgm) || BGMS[0];
      if (!it) { toast('没有可播放的内容，先导入音乐或 BGM 吧'); syncPlayUI(); return; }
      playBgmItem(it);
    }
    syncPlayUI();
  }

  function layoutNeedle() {
    const n = document.querySelector('.deck-needle');
    const disc = $('disc');
    if (!n || !disc) return;
    const deck = n.parentElement;
    // 用 offset 系列（布局坐标，不受 body 缩放和卡片 3D 倾斜影响）
    const dw = disc.offsetWidth;
    if (dw < 10) return;
    const R = dw / 2;
    const cx = disc.offsetLeft - deck.clientLeft + R;
    const cy = disc.offsetTop - deck.clientTop + R;
    const label = disc.querySelector('.disc-label');
    const rLabel = label ? label.offsetWidth / 2 : R * 0.67;
    const px = deck.clientWidth - 35;
    const py = 12;
    const dx = px - cx, dy = cy - py;
    const d = Math.hypot(dx, dy);
    const t = Math.min(R * 0.9, Math.max(rLabel + 6, (rLabel + R) / 2));
    const len = Math.max(40, d - t);
    const ang = Math.atan2(dx, dy) * 180 / Math.PI;
    n._playAng = ang;
    n._restAng = ang - 68;
    if (n._dispAng == null) n._dispAng = n._restAng;
    const sig = [(px - 5).toFixed(1), py, len.toFixed(1), ang.toFixed(1)].join(',');
    if (n._needleSig === sig) return;
    n._needleSig = sig;
    n.style.left = (px - 5) + 'px';
    n.style.top = py + 'px';
    n.style.setProperty('--needle-len', len.toFixed(1) + 'px');
  }

  // 唱针角度用逐帧缓动：落针/抬针是平滑的转动，节目单让位时也能跟着几何变化顺过去
  function smoothNeedle(now, down) {
    const n = document.querySelector('.deck-needle');
    if (!n || n._playAng == null) return;
    const target = down ? n._playAng : n._restAng;
    const last = n._lastNow == null ? now : n._lastNow;
    n._lastNow = now;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    if (n._dispAng == null) n._dispAng = n._restAng;
    n._dispAng += (target - n._dispAng) * (1 - Math.exp(-dt / 0.11));
    if (Math.abs(target - n._dispAng) < 0.05) n._dispAng = target;
    n.style.transform = 'rotate(' + n._dispAng.toFixed(2) + 'deg)';
  }

  function syncPlayUI() {
    const playing = state.source === 'bgm'
      ? ((bgm && bgm.playing) || (!audioEl.paused && !!audioEl.__bgmId))
      : (state.source === 'audio' ? !audioEl.paused : !videoEl.paused);

    state.playing = playing;
    if ($('btnPlay').firstChild) $('btnPlay').firstChild.nodeValue = playing ? '❚❚' : '▶';
    $('btnPlay').classList.toggle('playing', playing);
    $('disc').classList.toggle('spinning', playing);
    const needle = document.querySelector('.deck-needle');
    if (needle) needle.classList.toggle('down', playing);
    $('needle').classList.toggle('down', playing);
    if (typeof updateBgmToggle === 'function') updateBgmToggle();
  }

  /* ---------- 载入文件 ---------- */
  function loadAudioFile(file) {
    bgmLyricsShown = false;
    lyricLastBeat = -1;
    if (lyricsView && lyricsView.onSeek) lyricsView.onSeek();
    if (!file) return;
    ensureAudio();
    if (ctx.state === 'suspended') ctx.resume();
    attach(audioEl);
    if (audioEl.__url) URL.revokeObjectURL(audioEl.__url);
    audioEl.__url = URL.createObjectURL(file);
    audioEl.src = audioEl.__url;
    audioEl.loop = false;
    audioEl.__bgmId = null;
    audioEl.__ppFile = file;
    audioEl.__ppMediaName = null;
    state.source = 'audio';
    state.duration = 0;
    stopOthers('audio');   // 播放音乐时自动停掉内置背景乐
    setTrack(file.name.replace(/\.[^.]+$/, ''), '本地音频 · ' + (file.type || '音频'));
    state.lyricKey = file.name.replace(/\.[^.]+$/, '');
    loadLyricOffset();
    lyricsView.setPoem(['♪ 正在识别歌词…']);
    const ln = $('lyricsName');
    if (ln) ln.textContent = '♪ ' + file.name.replace(/\.[^.]+$/, '');
    state.lyricsLoaded = false;
    $('lyricsTip').textContent = '正在自动识别歌词…';
    autoLyric(file);
    audioEl.play().then(() => syncPlayUI()).catch(() => {});
    if (state.mode !== 'music') setMode('music');
    toast('已载入：' + file.name);
  }

  /* 自动识别歌词：同名 .lrc → 音频内嵌歌词 → 新年祝福词兜底 */
  async function autoLyric(file, boundName, el) {
    const tip = $('lyricsTip');
    const media = el || audioEl;
    let p = typeof file === 'string' ? file : (file && file.path);
    if (!p && window.api && window.api.getFilePath) {
      try {
        p = window.api.getFilePath(file);
      } catch (e) {
        p = null;
      }
    }
    if (!p || !window.api || !window.api.readLyric) {
      tip.textContent = '拖入 .lrc 文件即可同步歌词';
      return;
    }
    let r = null;
    try {
      r = await window.api.readLyric(p);
    } catch (e) {
      r = null;
    }
    if (!r) {
      tip.textContent = boundName ? '绑定歌词读取失败 · 显示新年祝福词' : '未找到歌词 · 显示新年祝福词';
      lyricsView.setPoem(DEFAULT_POEM);
      return;
    }
    if (r.type === 'lrc') {
      const parsed = parseLRC(r.text);
      if (parsed.lines.length) {
        lyricsView.setLines(parsed.lines, parsed.timed, state.duration);
        state.lyricsLoaded = true;
        syncLyricsNow();
        if (parsed.timed) startAutoAlign(media, parsed.lines);
        tip.textContent = (boundName ? '已载入绑定歌词' : '自动识别到同名歌词') + ` · ${parsed.lines.length} 行${parsed.timed ? ' · 已同步' : ''}`;
        toast(boundName ? '已载入绑定歌词 ✓' : '自动识别到歌词 ✓');
        return;
      }
    }
    if (r.type === 'sync' && r.items && r.items.length) {
      const syncLines = r.items.map((it) => ({ time: it.time, text: it.text }));
      lyricsView.setLines(syncLines, true, state.duration);
      state.lyricsLoaded = true;
      syncLyricsNow();
      startAutoAlign(media, syncLines);
      tip.textContent = (boundName ? '已载入绑定歌词' : '自动识别到内嵌同步歌词') + ` · ${r.items.length} 行`;
      toast(boundName ? '已载入绑定歌词 ✓' : '自动识别到内嵌歌词 ✓');
      return;
    }
    if (r.type === 'plain' && r.text) {
      const lines = r.text.split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
      if (lines.length) {
        const mapped = lines.map((t) => ({ time: -1, text: t }));
        lyricsView.setLines(mapped, false, 0);
        state.lyricsLoaded = true;
        syncLyricsNow();
        tip.textContent = (boundName ? '已载入绑定歌词' : '自动识别到内嵌歌词') + ' · 按播放时长滚动';
        const assign = () => {
          const d = media.duration;
          if (!d || !isFinite(d)) return;
          const per = d / mapped.length;
          mapped.forEach((l, i) => { l.time = i * per; });
          syncLyricsNow();
        };
        if (media.duration && isFinite(media.duration)) assign();
        else media.addEventListener('loadedmetadata', assign, { once: true });
        toast(boundName ? '已载入绑定歌词 ✓' : '自动识别到内嵌歌词 ✓');
        return;
      }
    }
    tip.textContent = '歌词格式无法识别 · 显示新年祝福词';
  }

  function loadVideoFile(file) {
    if (!file) return;
    if (videoEl.__url) URL.revokeObjectURL(videoEl.__url);
    videoEl.__fileType = file.type || '';
    videoEl.__ppFile = file;
    videoEl.__ppMediaName = null;
    videoEl.__url = URL.createObjectURL(file);
    openVideoPlayer(videoEl.__url, file.name.replace(/\.[^.]+$/, ''));
  }

  function pickFile(input) { input.value = ''; input.click(); }

  function loadBgmFile(file) {
    if (!file) return;
    loadAudioFile(file);
    audioEl.loop = true;
    $('trackSub').textContent = '自定义背景音乐 · 循环播放';
    toast('背景音乐已导入 · 循环播放');
  }

  $('btnOpenAudio').addEventListener('click', (e) => {
    e.stopPropagation();
    $('mp3Menu').classList.toggle('open');
    $('bgmMenu').classList.remove('open');
  });
  $('btnAudioPick').addEventListener('click', () => {
    $('mp3Menu').classList.remove('open');
    pickFile($('fileAudio'));
  });
  $('btnLrcPick').addEventListener('click', () => {
    $('mp3Menu').classList.remove('open');
    pickFile($('fileLrc'));
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.mp3-wrap')) $('mp3Menu').classList.remove('open');
  });
  
  $('btnOpenVideo').addEventListener('click', () => pickFile($('fileVideo')));
  

  $('fileAudio').addEventListener('change', (e) => loadAudioFile(e.target.files[0]));
  $('fileVideo').addEventListener('change', (e) => loadVideoFile(e.target.files[0]));
  $('fileLrc').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const text = await f.text();
    loadLyricsText(text, f.name);
    e.target.value = '';
  });

  /* ---------- 拖放 ---------- */
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    body.classList.add('dragging');
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    if (--dragDepth <= 0) { dragDepth = 0; body.classList.remove('dragging'); }
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    body.classList.remove('dragging');
    const files = Array.from(e.dataTransfer.files || []);
    for (const f of files) {
      if (/\.lrc$/i.test(f.name)) f.text().then((t) => loadLyricsText(t, f.name));
      else if (f.type.startsWith('audio/') || /\.(mp3|m4a|wav|flac|ogg|aac)$/i.test(f.name)) loadAudioFile(f);
      else if (f.type.startsWith('video/') || /\.(mp4|webm|mkv|mov|avi)$/i.test(f.name)) loadVideoFile(f);
    }
  });

  /* ---------- 播放按钮 ---------- */
  $('btnPlay').addEventListener('click', togglePlay);

  $('btnPrev').addEventListener('click', () => switchShow(-1));
  $('btnNext').addEventListener('click', () => switchShow(1));

  /* ---------- 多 BGM 管理 ---------- */
  let BGMS = null;
  let currentBgm = '';
  const BGM_OFF_KEY = 'ny-bgm-off';   // 用户删掉了正在放的那首 -> 下次打开也不再自动响
  const BGM_CUR_KEY = 'ny-bgm-cur';   // 上次选中的是哪首 -> 重启后接着放它，而不是永远回到内置锣鼓
  /* ---------- 小品模式独立 BGM 状态（与播放器 BGM 互不干扰） ---------- */
  let SKBGMS = null;                    // 小品模式自己的 BGM 列表
  let skCurrentBgm = '';                // 小品模式上次选中的 BGM
  let skSynth = null;                   // 小品内置 BGM 合成器（独立实例）
  let skSource = 'none';                // 'bgm' | 'none'
  let skResumeOnEnter = false;          // 离开小品时小品 BGM 正在响 -> 再进小品时接着响
  let playerBgmPausedBySketch = false;  // 进小品时播放器 BGM 被暂停 -> 离开小品时接回来
  let bgmImportTarget = 'player';       // 导入目标：'player' 播放器 BGM / 'sketch' 小品 BGM
  const SK_BGM_LIST_KEY = 'ny-sk-bgms';
  const SK_BGM_OFF_KEY = 'ny-sk-bgm-off';
  const SK_BGM_CUR_KEY = 'ny-sk-bgm-cur';
  function defaultBgms() {
    return [
      { id: 'builtin', name: '新年锣鼓', builtin: true, style: 'festive' },
      { id: 'chinax', name: 'China-X', builtin: true, style: 'chinax' }
    ];
  }
  function loadBgms() {
    let stored = null;
    try {
      const raw = localStorage.getItem('ny-bgms');
      if (raw !== null) stored = JSON.parse(raw);
    } catch (e) { stored = null; }
    // 存过档（哪怕是空数组）就以存档为准：删掉的条目重启后不会自己回来
    BGMS = Array.isArray(stored) ? stored : defaultBgms();
    // 老版本存下来的内置条目可能没带 style，用默认表补上：否则「China-X」会按锣鼓的谱子响
    const defaults = defaultBgms();
    BGMS.forEach((it) => {
      const d = defaults.find((x) => x.id === it.id);
      if (d && it.builtin && !it.style) it.style = d.style;
    });
    // 恢复上次选中的那首（还在列表里才算数）
    let savedCur = '';
    try { savedCur = localStorage.getItem(BGM_CUR_KEY) || ''; } catch (e) {}
    currentBgm = savedCur && BGMS.some((x) => x.id === savedCur) ? savedCur : '';
    return BGMS;
  }
  function saveBgms() {
    try { localStorage.setItem('ny-bgms', JSON.stringify(BGMS)); } catch (e) {}
  }
  function bgmPlaying() {
    if (state.source !== 'bgm') return false;
    if (bgm && bgm.playing) return true;
    return !audioEl.paused && !!audioEl.src && audioEl.loop;
  }

  function makeBgmRow(it) {
    const row = document.createElement('div');
    row.className = 'bgm-row' + (it.id === currentBgm ? ' on' : '');
    const play = document.createElement('button');
    play.className = 'bgm-name';
    play.textContent = (it.id === currentBgm ? '▶ ' : '♪ ') + it.name;
    play.onclick = () => { playBgmItem(it); };
    const del = document.createElement('button');
    del.className = 'bgm-del';
    del.title = '删除';
    del.textContent = '🗑';
    del.onclick = (e) => { e.stopPropagation(); delBgm(it.id); };
    row.appendChild(play);
    row.appendChild(del);
    return row;
  }

  function renderBgmListInto(box) {
    if (!box) return;
    box.innerHTML = '';
    if (!BGMS || !BGMS.length) {
      const empty = document.createElement('div');
      empty.className = 'bgm-empty';
      empty.textContent = '还没有 BGM，点「添加 BGM」导入';
      box.appendChild(empty);
      return;
    }
    BGMS.forEach((it) => box.appendChild(makeBgmRow(it)));
  }

  function sketchBgmHidden() {
    return body.classList.contains('sk-bgm-hidden');
  }

  function updateSketchBgmUI() {
    const on = skBgmPlaying();
    const icon = $('skBgmPlayIcon'), text = $('skBgmPlayText');
    if (icon) icon.textContent = on ? '❚❚' : '▶';
    if (text) text.textContent = on ? '暂停' : '播放';
    const btn = $('skBgmPlay');
    if (btn) btn.classList.toggle('playing', on);
    const cur = SKBGMS && (SKBGMS.find((x) => x.id === skCurrentBgm) || SKBGMS[0]);
    const now = $('skBgmNow');
    if (now) now.textContent = cur ? 'BGM：' + cur.name : 'BGM：未选择';
    const toggle = $('skBgmToggleText');
    if (toggle) toggle.textContent = sketchBgmHidden() ? '显示 BGM' : '隐藏 BGM';
  }

  function renderBgms() {
    renderBgmListInto($('bgmList'));
    updateSketchBgmUI();
  }
  function renderSkBgms() {
    renderSkBgmList();
    updateSketchBgmUI();
  }
  function playBgmItem(it) {
    // 背景乐只在前三个模式生效，道别模式不共用
    if (state.mode === 'farewell') { toast('🌙 道别模式不放背景乐'); return; }
    if (state.mode === 'sketch') { toast('🎭 小品模式使用独立 BGM，按空格播放小品 BGM'); return; }
    ensureAudio();
    if (ctx.state === 'suspended') ctx.resume();
    currentBgm = it.id;
    try { localStorage.setItem(BGM_CUR_KEY, it.id); } catch (e) {}
    if (it.builtin) {
      stopOthers('bgm');
      state.source = 'bgm';
      const isCx = it.style === 'chinax';
      setTrack(it.name, isCx ? '内置 · 电子国风 · 自动循环' : '内置 · 锣鼓喧天 · 自动循环');
      lyricsView.setPoem([isCx ? '🎧 China-X · 电子国风' : '🔔 新年锣鼓正在播放']);
      state.lyricsLoaded = false;
      if (bgm && bgm.playing) bgm.stop();
      audioEl.__bgmId = null;
      bgm = new FestiveBGM(ctx, master, it.style || 'festive');
      bgm.start();
      try { localStorage.removeItem(BGM_OFF_KEY); } catch (e) {}
      syncPlayUI();
    } else {
      if (!(window.api && window.api.mediaPath)) { toast('网页预览版不能播放本地 BGM'); return; }
      window.api.mediaPath(it.file).then((p) => {
        // 取路径期间可能已经被删除 / 被切走，别把删掉的那首又放出来
        if (currentBgm !== it.id || !BGMS.some((x) => x.id === it.id)) return;
        if (state.mode === 'sketch' || state.mode === 'farewell') return;
        if (!p) { toast('文件找不到了：' + it.file); return; }
        attach(audioEl);
        if (audioEl.__url) { URL.revokeObjectURL(audioEl.__url); audioEl.__url = null; }
        audioEl.src = 'file://' + String(p).replace(/\\/g, '/');
        audioEl.loop = true;
        audioEl.__bgmId = it.id;
        state.source = 'bgm';
        // 从内置合成器切到本地 BGM 时，先把还在响的合成器停掉，避免两首一起放
        if (bgm && bgm.playing) bgm.stop();
        stopOthers('bgm');
        try { localStorage.removeItem(BGM_OFF_KEY); } catch (e) {}
        audioEl.play().then(() => syncPlayUI()).catch(() => {});
        setTrack(it.name, '自定义 BGM · 循环');
        lyricsView.setPoem(['🎵 ' + it.name]);
        state.lyricsLoaded = false;
        syncPlayUI();
      });
    }
    renderBgms();
    updateBgmToggle();
    $('bgmMenu').classList.remove('open');
  }
  function delBgm(id) {
    const removed = BGMS.find((x) => x.id === id);
    const wasCurrent = currentBgm === id;
    // 判断「要删的这首」是不是正在出声：内置合成器看 bgm.playing，本地文件看 audioEl.__bgmId
    // 开机自动播放的内置年味 currentBgm 还是空的，只按 currentBgm 判断会漏掉（删了还在响）
    const playingSynth = !!(removed && removed.builtin && bgm && bgm.playing &&
      (wasCurrent || !currentBgm || currentBgm === id));
    const playingFile = !!(removed && !removed.builtin && audioEl.__bgmId === id && !audioEl.paused);
    const wasPlaying = state.source === 'bgm' && (playingSynth || playingFile || wasCurrent);

    BGMS = BGMS.filter((x) => x.id !== id);

    if (wasPlaying) {
      if (bgm && bgm.playing) bgm.stop();
      bgmAutoPaused = false;
      try { audioEl.pause(); } catch (e) {}
      if (audioEl.__bgmId === id) audioEl.__bgmId = null;
      state.source = 'none';
      state.playing = false;
      currentBgm = '';
      try { localStorage.removeItem(BGM_CUR_KEY); } catch (e) {}
      clearTrack();
      resetLyricsPanel();
      $('timeTotal').textContent = '循环';
      $('timeNow').textContent = '00:00';
      $('progressFill').style.width = '0%';
      $('progressDot').style.left = '0%';
      try { localStorage.setItem(BGM_OFF_KEY, '1'); } catch (e) {}
      toast('🗑 已删除该 BGM，并停止播放');
    } else {
      if (wasCurrent) {
        currentBgm = '';
        try { localStorage.removeItem(BGM_CUR_KEY); } catch (e) {}
        bgmAutoPaused = false;
        // 这首歌可能正给别人让位（自动暂停中），标记住，别等节目放完又把它接回来
        try { localStorage.setItem(BGM_OFF_KEY, '1'); } catch (e) {}
      }
      toast('已删除该 BGM');
    }

    saveBgms();
    renderBgms();
    updateBgmToggle();
    syncPlayUI();
  }
  function stopAllBgm() {
    if (bgm && bgm.playing) bgm.stop();
    bgmAutoPaused = false;
    if (state.source === 'bgm') {
      try { audioEl.pause(); } catch (e) {}
      audioEl.__bgmId = null;
      state.source = 'none';
      state.playing = false;
    }
    syncPlayUI();
  }
  function updateBgmToggle() {
    const on = bgmPlaying();
    const t = $('bgmToggleText');
    if (t) t.textContent = on ? '关闭背景乐' : '开启背景乐';
    const sp = document.querySelector('#btnBgmToggle span');
    if (sp) sp.textContent = on ? '⏸' : '▶';
    updateSketchBgmUI();
  }

  /* ---------- 小品模式 BGM 控制（独立列表 + 独立播放器，与播放器 BGM 互不干扰） ---------- */
  function loadSkBgms() {
    let stored = null;
    try {
      const raw = localStorage.getItem(SK_BGM_LIST_KEY);
      if (raw !== null) stored = JSON.parse(raw);
    } catch (e) { stored = null; }
    SKBGMS = Array.isArray(stored) ? stored : defaultBgms();
    const defaults = defaultBgms();
    SKBGMS.forEach((it) => {
      const d = defaults.find((x) => x.id === it.id);
      if (d && it.builtin && !it.style) it.style = d.style;
    });
    let savedCur = '';
    try { savedCur = localStorage.getItem(SK_BGM_CUR_KEY) || ''; } catch (e) {}
    skCurrentBgm = savedCur && SKBGMS.some((x) => x.id === savedCur) ? savedCur : '';
    return SKBGMS;
  }
  function saveSkBgms() {
    try { localStorage.setItem(SK_BGM_LIST_KEY, JSON.stringify(SKBGMS)); } catch (e) {}
  }
  function skBgmPlaying() {
    if (skSource !== 'bgm') return false;
    if (skSynth && skSynth.playing) return true;
    return !skAudioEl.paused && !!skAudioEl.src && skAudioEl.loop;
  }
  function makeSkBgmRow(it) {
    const row = document.createElement('div');
    row.className = 'bgm-row' + (it.id === skCurrentBgm ? ' on' : '');
    const play = document.createElement('button');
    play.className = 'bgm-name';
    play.textContent = (it.id === skCurrentBgm ? '▶ ' : '♪ ') + it.name;
    play.onclick = () => { playSkBgmItem(it); };
    const del = document.createElement('button');
    del.className = 'bgm-del';
    del.title = '删除';
    del.textContent = '🗑';
    del.onclick = (e) => { e.stopPropagation(); delSkBgm(it.id); };
    row.appendChild(play);
    row.appendChild(del);
    return row;
  }
  function renderSkBgmList() {
    const box = $('skBgmList');
    if (!box) return;
    box.innerHTML = '';
    if (!SKBGMS || !SKBGMS.length) {
      const empty = document.createElement('div');
      empty.className = 'bgm-empty';
      empty.textContent = '还没有小品 BGM，点「添加 BGM」导入';
      box.appendChild(empty);
      return;
    }
    SKBGMS.forEach((it) => box.appendChild(makeSkBgmRow(it)));
  }
  function stopSkBgm(markOff) {
    if (skSynth && skSynth.playing) { try { skSynth.stop(); } catch (e) {} }
    try { skAudioEl.pause(); } catch (e) {}
    skAudioEl.__skBgmId = null;
    skSource = 'none';
    if (markOff) {
      try { localStorage.setItem(SK_BGM_OFF_KEY, '1'); } catch (e) {}
    }
    updateSketchBgmUI();
  }
  function playSkBgmItem(it) {
    if (!it || state.mode !== 'sketch') return;
    ensureAudio();
    if (ctx && ctx.state === 'suspended') { try { ctx.resume().catch(() => {}); } catch (e) {} }
    skCurrentBgm = it.id;
    try { localStorage.setItem(SK_BGM_CUR_KEY, it.id); } catch (e) {}
    try { localStorage.removeItem(SK_BGM_OFF_KEY); } catch (e) {}
    if (it.builtin) {
      if (skSynth && skSynth.playing) skSynth.stop();
      try { skAudioEl.pause(); } catch (e) {}
      skAudioEl.__skBgmId = null;
      skSource = 'bgm';
      skSynth = new FestiveBGM(ctx, master, it.style || 'festive');
      skSynth.start();
      renderSkBgms();
      toast('▶ 小品 BGM 播放：' + it.name);
    } else {
      if (!(window.api && window.api.mediaPath)) { toast('网页预览版不能播放本地 BGM'); return; }
      const wantId = it.id;
      window.api.mediaPath(it.file).then((p) => {
        // 取路径期间可能已经离开小品 / 被删除 / 换了别的 BGM
        if (state.mode !== 'sketch' || skCurrentBgm !== wantId || !SKBGMS.some((x) => x.id === wantId)) return;
        if (!p) { toast('文件找不到了：' + it.file); return; }
        if (skSynth && skSynth.playing) skSynth.stop();
        attach(skAudioEl);
        if (skAudioEl.__url) { URL.revokeObjectURL(skAudioEl.__url); skAudioEl.__url = null; }
        skAudioEl.src = 'file://' + String(p).replace(/\\/g, '/');
        skAudioEl.loop = true;
        skAudioEl.__skBgmId = wantId;
        skSource = 'bgm';
        skAudioEl.play().then(() => updateSketchBgmUI()).catch(() => {});
        renderSkBgms();
        toast('▶ 小品 BGM 播放：' + it.name);
      });
    }
  }
  function delSkBgm(id) {
    const it = SKBGMS.find((x) => x.id === id);
    if (!it) return;
    const wasCurrent = skCurrentBgm === id;
    const wasPlaying = wasCurrent && skBgmPlaying();
    SKBGMS = SKBGMS.filter((x) => x.id !== id);
    if (wasCurrent) {
      stopSkBgm(false);
      skCurrentBgm = '';
      try { localStorage.removeItem(SK_BGM_CUR_KEY); } catch (e) {}
    }
    saveSkBgms();
    renderSkBgms();
    toast(wasPlaying ? '🗑 已删除小品 BGM，并停止播放' : '已删除该小品 BGM');
  }
  function toggleSketchBgm() {
    if (state.mode !== 'sketch') return;
    ensureAudio();
    if (ctx && ctx.state === 'suspended') { try { ctx.resume().catch(() => {}); } catch (e) {} }
    if (skBgmPlaying()) {
      stopSkBgm(true);
      toast('⏸ 小品 BGM 已暂停');
      return;
    }
    const it = (SKBGMS && (SKBGMS.find((x) => x.id === skCurrentBgm) || SKBGMS[0])) || null;
    if (!it) { toast('还没有小品 BGM，点「添加 BGM」导入一首'); return; }
    playSkBgmItem(it);
  }

  function setSketchBgmList(open) {
    const list = $('skBgmList');
    if (!list) return;
    const want = typeof open === 'boolean' ? open : !list.classList.contains('open');
    if (want && sketchBgmHidden()) {
      body.classList.remove('sk-bgm-hidden');
      updateSketchBgmUI();
    }
    list.classList.toggle('open', want);
    if (want) renderSkBgmList();
  }

  function setSketchBgmHidden(hidden) {
    body.classList.toggle('sk-bgm-hidden', !!hidden);
    if (hidden) {
      const list = $('skBgmList');
      if (list) list.classList.remove('open');
    }
    updateSketchBgmUI();
  }

  function deleteCurrentBgm() {
    const id = skCurrentBgm || (SKBGMS && SKBGMS[0] && SKBGMS[0].id);
    if (!id || !SKBGMS || !SKBGMS.some((x) => x.id === id)) {
      toast('还没有可删除的 BGM，先添加一首吧');
      return;
    }
    delSkBgm(id);
  }

  function toggleSketchBgmHidden() {
    const hidden = !sketchBgmHidden();
    setSketchBgmHidden(hidden);
    toast(hidden ? '🙈 小品 BGM 按钮已隐藏 · 按 H 或点左上角恢复' : '👀 小品 BGM 按钮已显示');
  }
  $('btnBgm').addEventListener('click', (e) => {
    e.stopPropagation();
    if (state.mode === 'farewell') { toast('🌙 道别模式不放背景乐'); return; }
    if (state.mode === 'sketch') { setSketchBgmList(); return; }
    $('bgmMenu').classList.toggle('open');
    if ($('bgmMenu').classList.contains('open')) renderBgms();
  });
  $('btnBgmPick').addEventListener('click', (e) => {
    e.stopPropagation();
    const list = $('bgmList');
    const on = list.classList.toggle('open');
    const chev = $('bgmChev');
    if (chev) { chev.classList.toggle('open', on); chev.textContent = on ? '▾' : '▸'; }
  });
  $('btnBgmToggle').addEventListener('click', () => {
    ensureAudio();
    if (ctx.state === 'suspended') ctx.resume();
    if (bgmPlaying()) {
      stopAllBgm();
      state.source = 'none';
      syncPlayUI();
      updateBgmToggle();
      $('bgmMenu').classList.remove('open');
      toast('🔕 背景乐已关闭');
      return;
    }
    const it = BGMS.find((x) => x.id === currentBgm) || BGMS[0];
    if (!it) { toast('没有可用的 BGM，先导入一个吧'); return; }
    playBgmItem(it);
    toast('🔔 背景乐已开启');
  });
  $('btnBgmImport').addEventListener('click', () => {
    bgmImportTarget = 'player';
    $('bgmMenu').classList.remove('open');
    pickFile($('fileBgm'));
  });
  $('fileBgm').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    if (!(window.api && window.api.mediaImport)) { toast('网页预览版不能保存 BGM'); return; }
    const target = bgmImportTarget;
    bgmImportTarget = 'player';
    const list = target === 'sketch' ? SKBGMS : BGMS;
    const added = [];
    let firstIt = null;
    for (const f of files) {
      const p = window.api.getFilePath ? window.api.getFilePath(f) : null;
      if (!p) continue;
      let name = '';
      try { name = await window.api.mediaImport(p); } catch (err) { name = ''; }
      if (!name) continue;
      const id = 'file:' + name;
      let it = list.find((x) => x.id === id);
      if (!it) {
        it = { id, name: f.name.replace(/\.[^.]+$/, ''), file: name };
        list.push(it);
        added.push(it);
      }
      if (!firstIt) firstIt = it;
    }
    if (!firstIt) { toast('导入失败'); return; }
    if (target === 'sketch') {
      saveSkBgms();
      renderSkBgms();
      if (state.mode === 'sketch') playSkBgmItem(firstIt);
      toast(added.length > 1
        ? `🎭 已导入 ${added.length} 首小品 BGM，正在播放：${firstIt.name}`
        : '🎭 已导入小品 BGM：' + firstIt.name);
    } else {
      saveBgms();
      renderBgms();
      playBgmItem(firstIt);
      toast(added.length > 1
        ? `🎵 已导入 ${added.length} 首 BGM，正在播放：${firstIt.name}`
        : '🎵 已导入并播放：' + firstIt.name);
    }
  });

  /* 小品模式 BGM 按钮 */
  $('skBgmPlay').addEventListener('click', toggleSketchBgm);
  $('skBgmPick').addEventListener('click', (e) => {
    e.stopPropagation();
    setSketchBgmList();
  });
  $('skBgmImport').addEventListener('click', (e) => {
    e.stopPropagation();
    bgmImportTarget = 'sketch';
    pickFile($('fileBgm'));
  });
  $('skBgmDel').addEventListener('click', (e) => {
    e.stopPropagation();
    deleteCurrentBgm();
  });
  $('skBgmToggle').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleSketchBgmHidden();
  });
  loadBgms();
  loadSkBgms();
  renderBgms();
  renderSkBgms();
  updateBgmToggle();
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.bgm-wrap')) $('bgmMenu').classList.remove('open');
    if (!e.target.closest('#skBgm')) {
      const skList = $('skBgmList');
      if (skList) skList.classList.remove('open');
    }
  });
  const volEl = $('volume');
  volEl.value = String(Math.round(state.volume * 100));
  volEl.addEventListener('input', () => {
    ensureAudio();
    const v = volEl.value / 100;
    state.muted = false;
    setVolume(v);
    if ($('btnMute').firstChild) $('btnMute').firstChild.nodeValue = v === 0 ? '🔇' : '🔊';
  });
  $('btnMute').addEventListener('click', () => {
    ensureAudio();
    state.muted = !state.muted;
    if (master) master.gain.setTargetAtTime(state.muted ? 0 : state.volume, ctx.currentTime, 0.05);
    if ($('btnMute').firstChild) $('btnMute').firstChild.nodeValue = state.muted ? '🔇' : '🔊';
  });

  /* ---------- 进度条 ---------- */
  function seekTo(ratio) {
    if (state.source === 'video' && videoEl.duration) videoEl.currentTime = videoEl.duration * ratio;
    else if ((state.source === 'audio' || state.source === 'bgm') && audioEl.duration) audioEl.currentTime = audioEl.duration * ratio;
    lyricSeeked();
  }
  function bindSeek(bar) {
    let dragging = false;
    const seekAt = (e) => {
      const r = bar.getBoundingClientRect();
      const ratio = clamp((e.clientX - r.left) / r.width, 0, 1);
      seekTo(ratio);
    };
    bar.addEventListener('pointerdown', (e) => {
      dragging = true;
      bar.classList.add('dragging');
      try { bar.setPointerCapture(e.pointerId); } catch (_) {}
      seekAt(e);
    });
    bar.addEventListener('pointermove', (e) => { if (dragging) seekAt(e); });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      bar.classList.remove('dragging');
    };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
    bar.addEventListener('pointerleave', end);
  }
  bindSeek($('progressBar'));

  /* ---------- 音频事件 ---------- */
  audioEl.addEventListener('loadedmetadata', () => {
    state.duration = audioEl.duration || 0;
    $('timeTotal').textContent = fmt(state.duration);
    if (lyricsView && lyricsView.setDuration) lyricsView.setDuration(state.duration);
  });
  audioEl.addEventListener('timeupdate', () => {
    if (state.source !== 'audio' && state.source !== 'bgm') return;
    const d = audioEl.duration || 0;
    const r = d ? audioEl.currentTime / d : 0;
    $('progressFill').style.width = (r * 100) + '%';
    $('progressDot').style.left = (r * 100) + '%';
    $('timeNow').textContent = fmt(audioEl.currentTime);
  });
  audioEl.addEventListener('seeked', () => { lyricSeeked(); });
  // 播放器 / MP4 与背景乐联动：播放器开始 -> 背景乐让位；播放器停下 -> 背景乐接回来
  let bgmAutoPaused = false;
  let bgmResumeTimer = null;
  function mediaStart() {
    clearTimeout(bgmResumeTimer);
    if (bgm && bgm.playing) { bgmAutoPaused = true; bgm.stop(); }
    syncPlayUI();
  }
  function resumeBgm() {
    bgmAutoPaused = false;
    // 小品模式用独立 BGM，播放器 BGM 不在这里接回
    if (state.mode === 'sketch') { syncPlayUI(); return; }
    // 背景乐被删掉过 -> 结束后不再自己冒出来
    if (localStorage.getItem(BGM_OFF_KEY) === '1') { syncPlayUI(); return; }
    const it = BGMS.find((x) => x.id === currentBgm) || BGMS[0];
    if (!it) { syncPlayUI(); return; }
    // 按「当初在放的那首」接回来：内置锣鼓/China-X 或本地文件都不会错位
    playBgmItem(it);
  }
  // 音乐/视频自然播完 -> 自动接回背景音乐（无条件）；MP4 播完立刻收起画面
  function onMediaEnded() {
    if (state.mode === 'farewell' || state.mode === 'sketch') return;
    const stamp = Date.now();
    if (onMediaEnded.last && stamp - onMediaEnded.last < 800) return;
    onMediaEnded.last = stamp;
    resetLyricsPanel();
    // 播完：歌词名和字幕回到内置背景音乐
    bgmLyricsShown = true;
    const ln = $('lyricsName');
    if (ln) ln.textContent = '♪ 背景音乐';
    lyricsView.setPoem(['背景音乐']);
    bgmAutoPaused = false;
    const wasVideo = state.source === 'video';
    if (wasVideo && document.body.classList.contains('video-mode')) closeVideo();
    clearTimeout(bgmResumeTimer);
    bgmResumeTimer = setTimeout(() => {
      if (audioEl.paused && videoEl.paused) resumeBgm();
    }, 260);
  }
  // 暂停 / 切歌 -> 只有「被打断过的背景乐」才接回，且确认真的停了
  function mediaStop() {
    syncPlayUI();
    if (state.mode === 'farewell' || state.mode === 'sketch') { bgmAutoPaused = false; return; }
    if (!bgmAutoPaused) return;
    clearTimeout(bgmResumeTimer);
    bgmResumeTimer = setTimeout(() => {
      if (audioEl.paused && videoEl.paused) resumeBgm();
    }, 380);
  }
  audioEl.addEventListener('play', mediaStart);
  audioEl.addEventListener('pause', () => { if (state.source === 'audio' || state.source === 'bgm') syncPlayUI(); });
  // 暂停不切回内置音乐：只有整首播完（ended）才恢复
  audioEl.addEventListener('ended', () => { onMediaEnded(); fw.volley(); });
  audioEl.addEventListener('error', () => toast('音频加载失败，换个文件试试'));
  skAudioEl.addEventListener('error', () => toast('小品 BGM 加载失败，换个文件试试'));

  videoEl.addEventListener('timeupdate', () => {
    if (state.source === 'video' && videoEl.classList.contains('live')) syncPlayUI();
  });
  videoEl.addEventListener('play', mediaStart);
  videoEl.addEventListener('play', () => { videoNaturallyPlaying = true; });
  videoEl.addEventListener('pause', () => { videoNaturallyPlaying = false; });
  videoEl.addEventListener('seeked', () => { if (videoEl.paused) videoNaturallyPlaying = false; });
  // 视频暂停也不切回内置音乐（只有播完才恢复）
  videoEl.addEventListener('ended', () => { onMediaEnded(); fw.volley(); });

  let skFsBusy = 0;
  $('skFs').addEventListener('click', async () => {
    const now = Date.now();
    if (now - skFsBusy < 700) return;
    skFsBusy = now;
    const on = body.classList.contains('sketch-fs');
    if (!on) {
      body.classList.add('sketch-fs');
      await toggleFullscreen(true);
      toast('⛶ 小品全屏 · 再按一次退出');
    } else {
      body.classList.remove('sketch-fs');
      await toggleFullscreen(false);
      toast('已退出小品全屏');
    }
  });
  // 关闭视频按钮统一走 closeVideo（下方绑定），这里不再重复绑定，避免 source 被提前改坏

  /* ---------- 模式切换 ---------- */
  const modeBtns = Array.from(document.querySelectorAll('.mode-btn'));
  const glider = document.querySelector('.mode-glider');

  function moveGlider() {
    const active = document.querySelector('.mode-btn.active');
    if (!active || !glider) return;
    glider.style.left = active.offsetLeft + 'px';
    glider.style.width = active.offsetWidth + 'px';
  }

  let sketchFireTimer = null;
  function startSketchFire() {
    if (sketchFireTimer) return;
    fw.volley();
    sketchFireTimer = setInterval(() => fw.volley(), 3200);
  }
  function stopSketchFire() {
    clearInterval(sketchFireTimer);
    sketchFireTimer = null;
  }

  const MODE_LABELS = { main: '主界面模式', music: '音乐模式', sketch: '小品模式', other: '其他节目', farewell: '道别', opening: '开幕模式' };

  /* 节目类型 → 模式 */
  function modeOf(kind) {
    if (/小品|相声|戏剧|情景|脱口秀/.test(kind)) return 'sketch';
    if (/道别|谢幕|结束|终场/.test(kind)) return 'farewell';
    if (/魔术|舞蹈|杂技|朗诵|乐器|武术|游戏|互动|抽奖|歌舞|开场/.test(kind)) return 'other';
    return 'music';
  }

  let farewellFireTimer = null;
  function startFarewellFire() {
    if (farewellFireTimer) return;
    fw.volley();
    // 烟花秀上演时让它专心演戏，别让这排背景烟花抢戏
    farewellFireTimer = setInterval(() => { if (!fw.showRunning) fw.volley(); }, 2600);
  }
  function stopFarewellFire() {
    clearInterval(farewellFireTimer);
    farewellFireTimer = null;
  }

  function setMode(m) {
    const prevMode = state.mode;
    state.mode = m;
    body.dataset.mode = m;
    modeBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
    $('modeBadge').textContent = MODE_LABELS[m] || '主界面模式';
    moveGlider();
    // 主界面动态壁纸：只在主界面模式运行
    if (mainWall) {
      try { if (m === 'main') mainWall.start(); else mainWall.stop(); } catch (e) {}
    }
    // 小品 BGM 与播放器 BGM 是两套独立机制：进小品暂停播放器 BGM，离开小品暂停小品 BGM
    if (m === 'sketch' && prevMode !== 'sketch') {
      if (bgmPlaying()) playerBgmPausedBySketch = true;
      if (bgm && bgm.playing) { try { bgm.stop(); } catch (e) {} }
      try { audioEl.pause(); } catch (e) {}
      if (!skBgmPlaying() && skResumeOnEnter && localStorage.getItem(SK_BGM_OFF_KEY) !== '1') {
        const it = (SKBGMS && (SKBGMS.find((x) => x.id === skCurrentBgm) || SKBGMS[0])) || null;
        if (it) playSkBgmItem(it);
      }
    } else if (m !== 'sketch' && prevMode === 'sketch') {
      skResumeOnEnter = skBgmPlaying();
      if (skSynth && skSynth.playing) { try { skSynth.stop(); } catch (e) {} }
      try { skAudioEl.pause(); } catch (e) {}
      skAudioEl.__skBgmId = null;
      skSource = 'none';
      updateSketchBgmUI();
    }
    if (m === 'sketch') {
      closeVideo();
      try { audioEl.pause(); } catch (e) {}
      if (!videoEl.paused) videoEl.pause();
      startSketchFire();
    } else {
      stopSketchFire();
    }
    // 音乐互斥：主界面与音乐模式共用背景乐，切走时停掉别的模式的音乐
    if (m !== 'music') {
      // 导入的 BGM 文件在 main / music 都要响；切小品/其他时别把它停了；道别模式一律停
      if (m === 'farewell' || !audioEl.__bgmId) audioEl.pause();
      if (!videoEl.paused) videoEl.pause();
      closeVideo();
    }
    // 背景乐只在非道别模式生效，道别模式不共用
    if (m === 'farewell' && bgm && bgm.playing) bgm.stop();
    // 进道别：记住主播放器在放什么（歌 / 背景乐），返回时接回来；道别模式本身不碰主播放器
    if (m === 'farewell') {
      if (state.playing && (state.source === 'audio' || state.source === 'bgm')) farewellPaused = state.source;
      audioEl.pause();
      state.playing = false;
      const bm = document.getElementById('bgmMenu');
      if (bm) bm.classList.remove('open');
    } else if (farewellPaused) {
      const s = farewellPaused;
      farewellPaused = null;
      // 节目音乐只在音乐模式接回；切到小品/其他时只接回 BGM
      if (s === 'audio' && m === 'music' && audioEl.src) { audioEl.play().catch(() => {}); state.playing = true; }
      else if (s === 'bgm') {
        if (m === 'sketch') {
          // 小品模式不接回播放器 BGM；等离开小品再恢复
          playerBgmPausedBySketch = true;
        } else if (localStorage.getItem(BGM_OFF_KEY) === '1') {
          // 回来时接回「当初那首」；已经被删掉/删过背景乐的就不要再自己响
          state.source = 'none';
        } else {
          const it = BGMS.find((x) => x.id === currentBgm) || BGMS[0];
          if (it) playBgmItem(it);
          else state.source = 'none';
        }
      }
    }
    if (m !== 'farewell' && window.__fwAudio && !window.__fwAudio.paused) window.__fwAudio.pause();
    // 其他模式（v4.0 抽奖舞台）：切入播放、切走收起
    const OM = window.OtherMode;
    if (OM) {
      try {
        if (m === 'other') { if (OM.onShow) OM.onShow(); else if (OM.refresh) OM.refresh(); }
        else if (OM.onHide) OM.onHide();
      } catch (e) {}
    }
    if (m === 'farewell') {
      startFarewellFire();
      body.classList.add('fw-btns-hidden');
      syncFwToggle();
      if (window.__fwAudio && window.__fwAudio.src && window.__fwAudio.paused) window.__fwPlay && window.__fwPlay();
    }
    else {
      stopFarewellFire();
      // 离开道别模式时把还在演戏的烟花秀一并收掉
      if (fw.stopShow) fw.stopShow();
    }
    // 小品全屏的遗留状态：切到别的模式时一并收掉，否则节目单会一直消失
    if (m !== 'sketch' && body.classList.contains('sketch-fs')) {
      body.classList.remove('sketch-fs');
      if (body.classList.contains('is-fullscreen')) toggleFullscreen(false);
    }
    // 开幕模式：切进来时按当前设置刷新倒计时界面，按钮默认显示
    if (m === 'opening') {
      body.classList.remove('op-btns-hidden');
      if (typeof opSyncToggle === 'function') opSyncToggle();
      if (typeof opEnter === 'function') opEnter();
    }
    // 离开小品去主界面/音乐/其他：接回之前被小品暂停的播放器 BGM
    if (m !== 'sketch' && m !== 'farewell' && playerBgmPausedBySketch) {
      playerBgmPausedBySketch = false;
      if (!bgmPlaying() && localStorage.getItem(BGM_OFF_KEY) !== '1') {
        const it = BGMS.find((x) => x.id === currentBgm) || BGMS[0];
        if (it) playBgmItem(it);
      }
    }
    // 音乐模式：进入时按当前视口重新测量三卡 3D 透视偏移，保证视觉等距
    if (m === 'music') updateMusicEq();
    syncPlayUI();
    requestAnimationFrame(moveGlider);
  }
  modeBtns.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  window.addEventListener('resize', moveGlider);

  /* ---------- 全屏 ---------- */
  async function toggleFullscreen(force) {
    const want = typeof force === 'boolean' ? force : !(await isFs());
    if (window.api && window.api.isElectron) {
      const cur = await window.api.isFullscreen();
      if (cur !== want) await window.api.toggleFullscreen();
      applyFs(want);
    } else if (want) {
      try { await document.documentElement.requestFullscreen(); applyFs(true); }
      catch (e) { applyFs(false); }
    } else {
      try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) {}
      applyFs(false);
    }
  }
  async function isFs() {
    if (window.api && window.api.isElectron) return window.api.isFullscreen();
    return !!document.fullscreenElement;
  }
  function applyFs(on) {
    body.classList.toggle('is-fullscreen', on);
    if (!on) body.classList.remove('sketch-fs');
    $('btnFullscreen').classList.toggle('on', on);
    $('btnFullscreen').querySelector('em').textContent = on ? '退出全屏' : '全屏';
    if (!on) body.classList.remove('immersive');
    if (on) scheduleImmersive();
  }
  $('btnFullscreen').addEventListener('click', () => toggleFullscreen());

  /* 全部隐藏：播放器向左、歌词向右跑出，只剩背景 */
  const btnHideAll = $('btnHideAll');
  function setHideAll(on) {
    body.classList.toggle('hide-all', !!on);
    if (btnHideAll) btnHideAll.classList.toggle('active', !!on);
    if (on) toast('全部隐藏：只剩背景，再按 G 或点按钮恢复');
  }
  if (btnHideAll) btnHideAll.addEventListener('click', () => setHideAll(!body.classList.contains('hide-all')));


  if (window.api && window.api.onFullscreen) {
    window.api.onFullscreen((v) => applyFs(v));
  }

  /* ---------- 沉浸模式 ---------- */
  let immTimer = null;
  function scheduleImmersive() {
    clearTimeout(immTimer);
    body.classList.remove('immersive');
    if (!body.classList.contains('is-fullscreen')) return;
    immTimer = setTimeout(() => {
      if (!document.querySelector('.modal.open')) body.classList.add('immersive');
    }, 2800);
  }
  window.addEventListener('mousemove', scheduleImmersive);

  /* ---------- 窗口控制 ---------- */
  const api = window.api || {};
  $('winMin').addEventListener('click', () => api.minimize && api.minimize());
  $('winMax').addEventListener('click', () => api.maximize && api.maximize());
  $('winClose').addEventListener('click', () => api.close && api.close());

  /* ---------- 烟花 ---------- */
  $('btnFireworks').addEventListener('click', () => {
    fw.volley();
    toast('🎆 新年烟花，为你绽放');
  });
  document.querySelector('.stage').addEventListener('click', (e) => {
    if (e.target.closest('button, input, video, .show-item, .lyrics-panel')) return;
    const z = parseFloat(document.body.style.zoom) || 1;
    fw.launch(e.clientX / z, e.clientY / z);
  });

  /* ---------- 风俗弹窗 ---------- */
  const CUSTOMS = [
    { icon: '🧧', name: '贴春联', desc: '红纸金字，辞旧迎新。上联下联，写满一年的期盼。' },
    { icon: '🏮', name: '挂灯笼', desc: '大红灯笼高高挂，照亮归家的路，也照亮来年。' },
    { icon: '🧨', name: '放鞭炮', desc: '爆竹声中一岁除，噼里啪啦赶走旧岁的晦气。' },
    { icon: '🥟', name: '吃饺子', desc: '更岁交子，团圆美满。包进一枚硬币，谁吃到谁有福。' },
    { icon: '🐉', name: '舞龙舞狮', desc: '锣鼓喧天，瑞兽起舞，把好彩头一路送到家门口。' },
    { icon: '✂️', name: '剪窗花', desc: '巧手裁红纸，喜鹊登梅、连年有余，窗上开出花。' },
    { icon: '🧧', name: '压岁钱', desc: '长辈的红包压住邪祟，护着孩子平平安安又一年。' },
    { icon: '🎆', name: '守岁烟花', desc: '一夜连双岁，五更分二年。烟火升空，新旧交替。' },
    { icon: '🏮', name: '逛庙会', desc: '糖画、糖葫芦、捏面人，人山人海里全是年味。' },
    { icon: '👘', name: '穿新衣', desc: '新年新气象，从头到脚焕然一新，讨个好彩头。' },
    { icon: '🥢', name: '年夜饭', desc: '一桌团圆饭，鱼是年年有余，鸡是大吉大利。' },
    { icon: '🎊', name: '拜大年', desc: '恭喜发财，万事如意。一句祝福，暖一整年。' }
  ];

  const grid = $('customsGrid');
  CUSTOMS.forEach((c) => {
    const card = document.createElement('div');
    card.className = 'custom-card';
    card.innerHTML = `<div class="cc-icon">${c.icon}</div><div class="cc-name">${c.name}</div><div class="cc-desc">${c.desc}</div>`;
    grid.appendChild(card);
  });

  const modal = $('customsModal');
  $('btnCustoms').addEventListener('click', () => modal.classList.add('open'));
  $('closeCustoms').addEventListener('click', () => modal.classList.remove('open'));
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.remove('open'); });

  /* ---------- 节目单 ---------- */
  const DEFAULT_SHOWS = [
    { name: '开场舞《盛世欢歌》', kind: '歌舞 · 开场' },
    { name: '小品《回家过年》', kind: '小品 · 温情' },
    { name: '歌曲《恭喜发财》', kind: '歌曲 · 喜庆' },
    { name: '相声《新年新事》', kind: '相声 · 欢乐' },
    { name: '魔术《花开富贵》', kind: '魔术 · 惊喜' },
    { name: '舞蹈《龙腾虎跃》', kind: '舞蹈 · 热闹' },
    { name: '小品《团圆饭》', kind: '小品 · 搞笑' },
    { name: '合唱《难忘今宵》', kind: '歌曲 · 压轴' }
  ];
  let SHOWS = DEFAULT_SHOWS.map((x) => ({ name: x.name, kind: x.kind, media: '', mediaType: '' }));

  function saveShows() {
    if (window.api && window.api.storeSave) {
      window.api.storeSave(SHOWS);
    } else {
      // 网页预览版没有 Electron 存储，用 localStorage 记住节目单
      try { localStorage.setItem('ny-shows-web', JSON.stringify(SHOWS)); } catch (err) {}
    }
  }

  const listBody = $('playlistBody');
  let activeShow = -1;
  let dragShowFrom = -1;

  /* 停掉节目单里正在放的音频 / 视频（删节目、删绑定、删歌词时用） */
  function stopShowPlayback() {
    if (state.source === 'video') {
      closeVideo();
      return;
    }
    if (state.source === 'audio') {
      try { audioEl.pause(); } catch (err) {}
      audioEl.__bgmId = null;
      state.source = 'none';
      state.playing = false;
      setTrack('未在播放', '点 ▶ 开始');
      resetLyricsPanel();
    }
    syncPlayUI();
  }

  /* 删除节目二次确认：避免点节目单上的 ✕ 或按 Delete 时误删 */
  let pendingDeleteShow = -1;
  function closeDeleteConfirm() {
    pendingDeleteShow = -1;
    const m = $('confirmModal');
    if (m) {
      m.classList.remove('open');
      m.setAttribute('aria-hidden', 'true');
    }
  }
  function confirmDeleteShow(i) {
    if (i < 0 || i >= SHOWS.length) return;
    pendingDeleteShow = i;
    const m = $('confirmModal');
    if (!m) { removeShow(i); return; }
    const name = SHOWS[i].name || '未命名节目';
    const t = $('confirmTitle');
    const x = $('confirmText');
    if (t) t.textContent = '确认删除这个节目？';
    if (x) x.innerHTML = '节目：<b>' + escHtml(name) + '</b><br />删除后不可恢复，节目单里绑定的音乐 / 视频 / 歌词也会一起解除。';
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
    const cancel = $('confirmCancel');
    if (cancel) setTimeout(() => cancel.focus(), 30);
  }
  function confirmDeleteOk() {
    const i = pendingDeleteShow;
    closeDeleteConfirm();
    if (i >= 0) removeShow(i);
  }
  (function initDeleteConfirm() {
    const m = $('confirmModal');
    if (!m) return;
    const cancel = $('confirmCancel');
    const ok = $('confirmOk');
    if (cancel) cancel.addEventListener('click', closeDeleteConfirm);
    if (ok) ok.addEventListener('click', confirmDeleteOk);
    m.addEventListener('click', (e) => { if (e.target === m) closeDeleteConfirm(); });
  })();

  function removeShow(i) {
    if (i < 0 || i >= SHOWS.length) return;
    const removed = SHOWS[i];
    const wasPlaying = i === state.showIdx && (state.source === 'audio' || state.source === 'video');
    SHOWS.splice(i, 1);
    if (wasPlaying) stopShowPlayback();
    if (i < activeShow) activeShow--;
    if (activeShow >= SHOWS.length) activeShow = SHOWS.length - 1;
    if (i < state.showIdx) state.showIdx--;
    else if (i === state.showIdx) state.showIdx = -1;
    saveShows();
    renderShows();
    toast('🗑 已删除节目：' + removed.name);
  }

  /* 删除节目绑定的音乐 / 视频（只解除绑定，不删媒体库里的文件） */
  function clearMedia(i) {
    const s = SHOWS[i];
    if (!s) return;
    if (!s.media) { toast('这个节目还没绑定音乐 / 视频'); return; }
    const wasPlaying = i === state.showIdx && (state.source === 'audio' || state.source === 'video');
    const name = s.media;
    s.media = '';
    s.mediaType = '';
    if (wasPlaying) stopShowPlayback();
    saveShows();
    renderShows();
    toast('🗑 已删除绑定的音乐 / 视频：' + name);
  }

  /* 删除节目绑定的歌词 */
  function clearLyric(i) {
    const s = SHOWS[i];
    if (!s) return;
    if (!s.lyric) { toast('这个节目还没绑定歌词'); return; }
    const name = s.lyric;
    s.lyric = '';
    saveShows();
    renderShows();
    // 正在放这个节目：把歌词换回自动识别 / 内置祝福词
    if (state.showIdx === i && (state.source === 'audio' || state.source === 'video')) {
      if (window.api && window.api.mediaPath && s.media) {
        window.api.mediaPath(s.media).then((mp) => {
          if (mp) autoLyric(mp, s.media, state.source === 'video' ? videoEl : audioEl);
        }).catch(() => {});
      } else {
        resetLyricsPanel();
      }
    }
    toast('🗑 已删除绑定的歌词：' + name);
  }

  /* 调整节目顺序：把 from 移到 to（activeShow / state.showIdx 跟着走） */
  function moveShow(from, to) {
    if (from === to || from < 0 || to < 0 || from >= SHOWS.length || to >= SHOWS.length) return false;
    const moved = SHOWS.splice(from, 1)[0];
    SHOWS.splice(to, 0, moved);
    const remap = (idx) => {
      if (idx === from) return to;
      if (from < to && idx > from && idx <= to) return idx - 1;
      if (from > to && idx >= to && idx < from) return idx + 1;
      return idx;
    };
    activeShow = remap(activeShow);
    if (state.showIdx >= 0) state.showIdx = remap(state.showIdx);
    saveShows();
    return true;
  }

  function moveActiveShow(dir) {
    if (!SHOWS.length) { toast('节目单是空的'); return; }
    let i = activeShow;
    if (i < 0 || i >= SHOWS.length) {
      if (state.showIdx >= 0 && state.showIdx < SHOWS.length) i = state.showIdx;
      else { toast('先点一下要移动的节目'); return; }
    }
    const to = i + dir;
    if (to < 0) { toast('已经在最上面了'); return; }
    if (to >= SHOWS.length) { toast('已经在最下面了'); return; }
    if (!moveShow(i, to)) return;
    activeShow = to;
    renderShows();
    const el = listBody.querySelectorAll('.show-item')[to];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    toast((dir < 0 ? '⬆ 上移：' : '⬇ 下移：') + SHOWS[to].name + ' → 第 ' + (to + 1) + ' 个');
  }

  /* 双击节目名 / F2：行内改名 */
  function startRenameShow(i) {
    if (i < 0 || i >= SHOWS.length) { toast('先点一下要改名的节目'); return; }
    const item = listBody.querySelectorAll('.show-item')[i];
    const nameEl = item && item.querySelector('.show-name');
    if (!item || !nameEl || item.querySelector('.show-rename')) return;
    const inp = document.createElement('input');
    inp.className = 'show-rename';
    inp.value = SHOWS[i].name;
    inp.maxLength = 40;
    inp.placeholder = '节目名称';
    nameEl.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = (commit) => {
      if (done) return;
      done = true;
      const v = inp.value.trim();
      if (commit && v) { SHOWS[i].name = v; saveShows(); }
      renderShows();
      if (commit && v) toast('✏ 已改名：' + v);
    };
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('dblclick', (e) => e.stopPropagation());
  }

  function renderShows() {
    listBody.innerHTML = '';
    SHOWS.forEach((s, i) => {
      const item = document.createElement('div');
      item.className = 'show-item' + (i === activeShow ? ' active' : '') + (s.media ? ' has-media' : '') + (s.lyric ? ' has-lyric' : '');
      const mediaIcon = s.mediaType === 'video' ? '🎬' : '🎵';
      item.innerHTML = `
        <span class="show-num" title="拖动序号可排序">${i + 1}</span>
        <span class="show-info">
          <span class="show-name" title="双击改名">${escHtml(s.name)}</span>
          <span class="show-kind">${escHtml(s.kind)}</span>
          ${s.media ? `<span class="show-media" title="${escHtml(s.media)}"><span class="sm-text">${mediaIcon} ${escHtml(s.media)}</span><button class="unbind unbind-media" title="删除绑定的音乐 / 视频（Shift+I）">✕</button></span>` : ''}
          ${s.lyric ? `<span class="show-media show-lyric" title="${escHtml(s.lyric)}"><span class="sm-text">📝 ${escHtml(s.lyric)}</span><button class="unbind unbind-lyric" title="删除绑定的歌词（Shift+T）">✕</button></span>` : ''}
        </span>
        <span class="show-order">
          <button class="mv up" title="上移（Alt+↑）"${i === 0 ? ' disabled' : ''}>▲</button>
          <button class="mv down" title="下移（Alt+↓）"${i === SHOWS.length - 1 ? ' disabled' : ''}>▼</button>
        </span>
        <button class="bind" title="绑定音乐 / 视频（I）">🎵<kbd>I</kbd></button>
        <button class="bindl" title="绑定歌词（T）">📝<kbd>T</kbd></button>
        <button class="del" title="删除节目（Delete）">✕<kbd>Del</kbd></button>`;
      item.addEventListener('click', (e) => {
        if (e.target.closest('.del')) { e.stopPropagation(); confirmDeleteShow(i); return; }
        if (e.target.closest('.unbind-media')) { e.stopPropagation(); clearMedia(i); return; }
        if (e.target.closest('.unbind-lyric')) { e.stopPropagation(); clearLyric(i); return; }
        if (e.target.closest('.mv')) {
          e.stopPropagation();
          activeShow = i;
          moveActiveShow(e.target.closest('.mv').classList.contains('up') ? -1 : 1);
          return;
        }
        if (e.target.closest('.bindl')) { e.stopPropagation(); bindLyricTo(i); return; }
        if (e.target.closest('.bind')) { e.stopPropagation(); bindMediaTo(i); return; }
        if (e.target.closest('.show-rename')) return;
        activeShow = i;
        renderShows();
        // 绑了音乐/视频的节目 = 要放它，节目音乐只在播放器模式，所以直接进音乐模式；
        // 没绑媒体的才按节目类型切到小品 / 其他 / 道别的视觉模式
        const m = s.media ? 'music' : modeOf(s.kind);
        setMode(m);
        if (m === 'other') {
          if (window.OtherMode && window.OtherMode.resetTitle) {
            window.OtherMode.resetTitle('其他节目');
          } else {
            const wn = $('wrName');
            if (wn) wn.textContent = '惊喜';
            const ws = $('wrSub');
            if (ws) ws.textContent = '其他节目';
          }
        } else if (m !== 'farewell') {
          renderPosterTitle(s.name, true);
          $('posterSub').textContent = s.kind;
          $('posterShows').style.display = 'none';
        }
        toast((m === 'sketch' ? '🎭 ' : m === 'other' ? '🎪 ' : m === 'farewell' ? '🌙 ' : '🎵 ') + s.name);
        fw.volley();
        if (s.media) playShowMedia(i);
        else toast('这个节目还没绑定音乐，点右侧 🎵 绑定');
      });
      item.addEventListener('dblclick', (e) => {
        if (e.target.closest('button') || e.target.closest('.show-rename')) return;
        if (e.target.closest('.show-name')) { e.stopPropagation(); startRenameShow(i); }
      });

      /* 拖动序号排序 */
      const numEl = item.querySelector('.show-num');
      numEl.addEventListener('mousedown', () => { item.draggable = true; });
      item.addEventListener('mouseup', () => { item.draggable = false; });
      item.addEventListener('dragstart', (e) => {
        if (!item.draggable) { e.preventDefault(); return; }
        dragShowFrom = i;
        item.classList.add('dragging');
        try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); } catch (err) {}
      });
      item.addEventListener('dragend', () => {
        item.draggable = false;
        item.classList.remove('dragging');
        dragShowFrom = -1;
        listBody.querySelectorAll('.drop-before, .drop-after').forEach((el) => el.classList.remove('drop-before', 'drop-after'));
      });
      item.addEventListener('dragover', (e) => {
        if (dragShowFrom < 0 || dragShowFrom === i) return;
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'move'; } catch (err) {}
        const r = item.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        item.classList.toggle('drop-after', after);
        item.classList.toggle('drop-before', !after);
      });
      item.addEventListener('dragleave', () => item.classList.remove('drop-before', 'drop-after'));
      item.addEventListener('drop', (e) => {
        if (dragShowFrom < 0 || dragShowFrom === i) return;
        e.preventDefault();
        const r = item.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        const from = dragShowFrom;
        const insert = after ? i + 1 : i;
        const to = from < insert ? insert - 1 : insert;
        item.classList.remove('drop-before', 'drop-after');
        dragShowFrom = -1;
        if (to === from) return;
        if (!moveShow(from, to)) return;
        activeShow = to;
        renderShows();
        toast('↕ 已把「' + SHOWS[to].name + '」移到第 ' + (to + 1) + ' 个');
      });
      listBody.appendChild(item);
    });
    const pv = $('posterShows');
    if (pv) pv.innerHTML = SHOWS.slice(0, 6).map((x) => `<b>${escHtml(x.name)}</b>`).join('');
  }

  function renderPosterTitle(text, single) {
    const el = $('posterTitle');
    if (!el) return;
    el.classList.toggle('single', !!single);
    el.textContent = '';
    String(text).split('').filter((c) => c.trim()).forEach((c) => {
      const sp = document.createElement('span');
      sp.textContent = c;
      el.appendChild(sp);
    });
  }
  renderPosterTitle('小品专场', false);
  $('poster').addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    renderPosterTitle('小品专场', false);
    $('posterSub').textContent = '喜气洋洋 · 笑满堂';
    $('posterShows').style.display = '';
  });
  renderShows();

  $('btnAddShow').addEventListener('click', () => {
    const row = document.createElement('div');
    row.className = 'show-item';
    row.innerHTML = `<input type="text" placeholder="节目名称，回车添加" style="flex:1;background:rgba(0,0,0,.35);border:1px solid rgba(255,200,90,.3);border-radius:8px;color:#ffe9c8;padding:7px 10px;font-family:inherit;font-size:12px;outline:none" />`;
    listBody.appendChild(row);
    const input = row.querySelector('input');
    input.focus();
    if (row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
    let committed = false;
    const commit = () => {
      if (committed) return;
      committed = true;
      const v = input.value.trim();
      if (v) {
        SHOWS.push({ name: v, kind: '自定义 · 节目' });
        saveShows();
        renderShows();
      } else row.remove();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') commit();
      if (e.key === 'Escape') { committed = true; row.remove(); }
    });
    input.addEventListener('blur', () => setTimeout(commit, 120));
  });

  /* ---------- 倒计时 ---------- */
  const TARGET = new Date('2027-01-01T00:00:00+08:00').getTime();
  let celebrated = false;

  const cdLast = { D: '', H: '', M: '', S: '' };
  function setCdDigit(id, key, val) {
    if (cdLast[key] === val) return;
    cdLast[key] = val;
    const el = $(id);
    if (!el) return;
    el.textContent = val;
    const cell = el.closest ? el.closest('.cd-cell') : null;
    if (cell) {
      cell.classList.remove('tick');
      void cell.offsetWidth;
      cell.classList.add('tick');
      setTimeout(() => cell.classList.remove('tick'), 520);
    }
  }
  function tickCountdown() {
    const now = Date.now();
    let diff = TARGET - now;
    if (diff <= 0) {
      if (!celebrated) {
        celebrated = true;
        const label = document.querySelector('.cd-label');
        if (label) label.textContent = '新年来啦';
        $('wish').textContent = '🎉 2027 新年快乐 · 岁岁常欢愉 · 万事皆胜意 🎉';
        fw.volley();
        setTimeout(() => fw.volley(), 900);
        setTimeout(() => fw.volley(), 1900);
      }
      diff = 0;
    }
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    setCdDigit('cdD', 'D', String(d).padStart(2, '0'));
    setCdDigit('cdH', 'H', String(h).padStart(2, '0'));
    setCdDigit('cdM', 'M', String(m).padStart(2, '0'));
    setCdDigit('cdS', 'S', String(s).padStart(2, '0'));
  }
  tickCountdown();
  setInterval(tickCountdown, 1000);

  /* ---------- 开幕模式：年会倒计时（可自定义） ---------- */
  const OP_KEY = 'ny2027_opening';
  const OP_MAX = 99 * 3600 + 59 * 60 + 59;
  const op = {
    kind: 'duration',              // duration：计时时长；target：到指定时刻
    duration: 10 * 60,             // 设定的时长（秒）
    target: '2027-01-01T19:00',    // 指定时刻（datetime-local 格式）
    remain: 10 * 60000,            // 时长模式剩余（毫秒）
    endAt: 0,                      // 运行中的结束时间戳
    running: false,
    finished: false,
    celebrated: false
  };
  let opUiKey = '';
  let opDraftKind = 'duration';

  function opLoad() {
    try {
      const raw = localStorage.getItem(OP_KEY);
      if (raw) {
        const o = JSON.parse(raw);
        if (o && typeof o === 'object') {
          if (o.kind === 'target' || o.kind === 'duration') op.kind = o.kind;
          if (isFinite(o.duration) && o.duration > 0) op.duration = Math.min(OP_MAX, Math.round(o.duration));
          if (typeof o.target === 'string' && o.target) op.target = o.target;
        }
      }
    } catch (e) {}
    op.remain = op.duration * 1000;
  }
  function opSave() {
    try { localStorage.setItem(OP_KEY, JSON.stringify({ kind: op.kind, duration: op.duration, target: op.target })); } catch (e) {}
  }
  const opPad = (n) => String(n).padStart(2, '0');
  function opFmtDur(sec) {
    return opPad(Math.floor(sec / 3600)) + ':' + opPad(Math.floor((sec % 3600) / 60)) + ':' + opPad(sec % 60);
  }
  function opTargetLabel() {
    const t = new Date(op.target);
    if (!isFinite(t.getTime())) return '—';
    return t.getFullYear() + '-' + opPad(t.getMonth() + 1) + '-' + opPad(t.getDate()) + ' ' +
      opPad(t.getHours()) + ':' + opPad(t.getMinutes()) + ':' + opPad(t.getSeconds());
  }

  function opEnter() { opUiKey = ''; opTick(); }

  function opPaint(left) {
    const total = Math.max(0, Math.ceil(left / 1000));
    const finished = left <= 0;
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    $('opD').textContent = opPad(d);
    $('opH').textContent = opPad(h);
    $('opM').textContent = opPad(m);
    $('opS').textContent = opPad(s);
    const daysCell = $('opDays');
    if (daysCell) daysCell.style.display = d > 0 ? '' : 'none';

    let key, title, sub;
    if (finished) { key = 'done'; title = '现在开幕'; sub = '🎉 新年快乐 · 晚会正式开始'; }
    else if (op.kind === 'target' || op.running) { key = 'run'; title = '年会即将开始'; sub = '距离开幕还有'; }
    else if (op.remain >= op.duration * 1000) { key = 'ready'; title = '年会即将开始'; sub = '按 空格 开始倒计时'; }
    else { key = 'pause'; title = '年会即将开始'; sub = '⏸ 倒计时暂停 · 按 空格 继续'; }
    if (key !== opUiKey) {
      opUiKey = key;
      $('opTitle').textContent = title;
      $('opSub').textContent = sub;
    }

    const showCtrl = op.kind !== 'target';
    $('opStart').style.display = showCtrl ? '' : 'none';
    $('opReset').style.display = showCtrl ? '' : 'none';
    const startLabel = op.running ? '⏸ 暂停' : '▶ 开始';
    if ($('opStart').firstChild && $('opStart').firstChild.nodeValue !== startLabel) setBtnLabel($('opStart'), startLabel);

    const info = op.kind === 'target'
      ? '目标时刻 ' + opTargetLabel() + (finished ? ' · 已到点' : ' · 到点自动开幕')
      : '倒计时时长 ' + opFmtDur(op.duration) + (finished ? ' · 已结束（空格重新开始）' : op.running ? ' · 进行中（空格暂停）' : ' · 空格开始');
    if ($('opTarget').textContent !== info) $('opTarget').textContent = info;

    if (finished && !op.celebrated && state.mode === 'opening') {
      op.celebrated = true;
      fw.volley();
      setTimeout(() => fw.volley(), 700);
      setTimeout(() => fw.volley(), 1500);
      toast('🎆 开幕啦！2027 新年快乐');
    }
  }

  function opTick() {
    let left;
    if (op.kind === 'target') {
      const t = new Date(op.target).getTime();
      left = isFinite(t) ? Math.max(0, t - Date.now()) : 0;
      op.finished = left <= 0;
      op.running = left > 0;
      op.remain = 0;
    } else if (op.running) {
      left = op.endAt - Date.now();
      if (left <= 0) {
        left = 0;
        op.remain = 0;
        op.running = false;
        op.finished = true;
      } else {
        op.remain = left;
      }
    } else {
      left = Math.max(0, op.remain);
      if (left <= 0) op.finished = true;
    }
    opPaint(left);
  }

  function opToggle() {
    if (op.kind === 'target') { toast('当前是“到指定时刻”倒计时，到点自动开幕'); return; }
    if (op.running) {
      op.remain = Math.max(0, op.endAt - Date.now());
      op.running = false;
    } else {
      if (op.remain <= 0) { op.remain = op.duration * 1000; op.finished = false; op.celebrated = false; }
      op.endAt = Date.now() + op.remain;
      op.running = true;
      op.finished = false;
    }
    opUiKey = '';
    opTick();
  }

  function opReset() {
    if (op.kind === 'target') { toast('当前是“到指定时刻”倒计时，无需重置'); return; }
    op.running = false;
    op.remain = op.duration * 1000;
    op.finished = false;
    op.celebrated = false;
    opUiKey = '';
    toast('↺ 倒计时已重置为 ' + opFmtDur(op.duration));
    opTick();
  }

  function opSyncSeg() {
    document.querySelectorAll('#opModeSeg .op-seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.kind === opDraftKind);
    });
    const ft = $('opFieldTarget');
    const fd = $('opFieldDuration');
    if (ft) ft.style.display = opDraftKind === 'target' ? '' : 'none';
    if (fd) fd.style.display = opDraftKind === 'duration' ? '' : 'none';
  }

  function opOpenSettings() {
    const m = $('opModal');
    if (!m) return;
    opDraftKind = op.kind;
    $('opTargetInput').value = op.target || '';
    $('opDurH').value = String(Math.floor(op.duration / 3600));
    $('opDurM').value = String(Math.floor((op.duration % 3600) / 60));
    $('opDurS').value = String(op.duration % 60);
    opSyncSeg();
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
  }
  function opCloseSettings() {
    const m = $('opModal');
    if (!m) return;
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
  }
  function opSaveSettings() {
    if (opDraftKind === 'target') {
      const v = $('opTargetInput').value;
      if (!v || !isFinite(new Date(v).getTime())) { toast('请选择一个有效的开始时间'); return; }
      op.kind = 'target';
      op.target = v;
    } else {
      const h = parseInt($('opDurH').value, 10) || 0;
      const mi = parseInt($('opDurM').value, 10) || 0;
      const se = parseInt($('opDurS').value, 10) || 0;
      const total = clamp(h, 0, 99) * 3600 + clamp(mi, 0, 59) * 60 + clamp(se, 0, 59);
      if (total <= 0) { toast('倒计时时长要大于 0 秒'); return; }
      op.kind = 'duration';
      op.duration = total;
      op.remain = total * 1000;
      op.running = false;
    }
    op.finished = false;
    op.celebrated = false;
    opUiKey = '';
    opSave();
    opCloseSettings();
    opTick();
    toast('⏱ 倒计时已更新');
  }

  opLoad();

  /* 开幕模式四个按钮的隐藏 / 显示开关 */
  function opSyncToggle() {
    const b = document.getElementById('btnOpToggle');
    if (!b) return;
    const hidden = body.classList.contains('op-btns-hidden');
    const label = b.querySelector('.op-toggle-text');
    if (label) label.textContent = hidden ? '显示按钮' : '隐藏按钮';
    b.title = hidden ? '显示开幕模式的四个按钮（H）' : '隐藏开幕模式的四个按钮（H）';
  }
  function opToggleBtns() {
    const hidden = body.classList.toggle('op-btns-hidden');
    opSyncToggle();
    toast(hidden ? '🙈 开幕按钮已隐藏 · 按 H 或点左上方「显示按钮」回来' : '👀 开幕按钮已显示');
  }

  // 自定义弹窗在 <script> 之后，等 DOM 解析完再绑定事件
  function opBindUI() {
    if ($('opStart')) $('opStart').addEventListener('click', opToggle);
    if ($('opReset')) $('opReset').addEventListener('click', opReset);
    if ($('opSet')) $('opSet').addEventListener('click', opOpenSettings);
    if ($('opFire')) $('opFire').addEventListener('click', () => { fw.volley(); toast('🎆 新年快乐'); });
    if ($('btnOpToggle')) $('btnOpToggle').addEventListener('click', opToggleBtns);
    opSyncToggle();
    if ($('opSave')) $('opSave').addEventListener('click', opSaveSettings);
    if ($('opCancel')) $('opCancel').addEventListener('click', opCloseSettings);
    if ($('opClose')) $('opClose').addEventListener('click', opCloseSettings);
    if ($('opModal')) $('opModal').addEventListener('click', (e) => { if (e.target === $('opModal')) opCloseSettings(); });
    document.querySelectorAll('#opModeSeg .op-seg-btn').forEach((b) => {
      b.addEventListener('click', () => { opDraftKind = b.dataset.kind === 'target' ? 'target' : 'duration'; opSyncSeg(); });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', opBindUI);
  else opBindUI();
  opTick();
  setInterval(opTick, 200);

  /* ---------- 祝福语轮播 ---------- */
  const WISHES = [
    '恭贺新禧 · 岁岁平安 · 万事如意',
    '愿新年胜旧年 · 所愿皆成真',
    '爆竹声中一岁除 · 春风送暖入屠苏',
    '龙腾虎跃 · 福气满堂',
    '新年新气象 · 年年有余',
    '一家和和睦睦 · 一年开开心心',
    '心想事成 · 步步高升',
    '辞旧迎新 · 喜乐安宁'
  ];
  let wishIdx = 0;
  setInterval(() => {
    const el = $('wish');
    el.style.opacity = '0';
    setTimeout(() => {
      wishIdx = (wishIdx + 1) % WISHES.length;
      el.textContent = WISHES[wishIdx];
      el.style.opacity = '1';
    }, 600);
  }, 8000);


  /* ---------- 频谱可视化 ---------- */
  const eqCanvas = $('eqRing');
  const eqCtx = eqCanvas.getContext('2d');
  const waveWrap = $('waveBar');
  const waveCanvas = document.createElement('canvas');
  waveCanvas.style.width = '100%';
  waveCanvas.style.height = '100%';
  waveCanvas.style.display = 'block';
  waveWrap.appendChild(waveCanvas);
  const waveCtx = waveCanvas.getContext('2d');

  /* 频谱柱可视化 */
  const vizWrap = $('viz');
  const vizCanvas = $('vizCanvas');
  const vizCtx = vizCanvas.getContext('2d');

  let eqSize = 332;
  function sizeCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    eqSize = eqCanvas.clientWidth || 332;
    eqCanvas.width = Math.floor(eqSize * dpr);
    eqCanvas.height = Math.floor(eqSize * dpr);
    eqCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const r = waveWrap.getBoundingClientRect();
    waveCanvas.width = Math.floor(r.width * dpr);
    waveCanvas.height = Math.floor(r.height * dpr);
    waveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const vr = vizWrap.getBoundingClientRect();
    vizCanvas.width = Math.floor(vr.width * dpr);
    vizCanvas.height = Math.floor(vr.height * dpr);
    vizCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  sizeCanvases();
  window.addEventListener('resize', sizeCanvases);
  setTimeout(sizeCanvases, 300);

  // 统一判断「现在有没有声音在响」：内置合成器 / 本地 BGM 文件 / 歌曲 / 视频都算
  function isAudioActive() {
    if (window.__fwAudio && !window.__fwAudio.paused && !window.__fwAudio.ended) return true;
    if (state.source === 'bgm') {
      if (bgm && bgm.playing) return true;
      return !audioEl.paused && !!audioEl.__bgmId;
    }
    if (state.source === 'audio') return !!(audioEl.src && !audioEl.paused);
    if (state.source === 'video') return !!(videoEl.src && !videoEl.paused);
    return false;
  }

  // 画布尺寸保险：布局过渡（节目单收放 / 切模式 / 缩放）后自动补一次尺寸，
  // 不然画布缓冲区还是旧尺寸，画面会停在旧帧上不动
  function canvasMismatched(c, cw, ch) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!cw || !ch) return false; // 隐藏时不动，等可见了下一轮再补
    return Math.abs(c.width - Math.floor(cw * dpr)) > 2 ||
           Math.abs(c.height - Math.floor(ch * dpr)) > 2;
  }
  function syncCanvasSizes() {
    const wr = waveWrap.getBoundingClientRect();
    const vr = vizWrap.getBoundingClientRect();
    const need = canvasMismatched(eqCanvas, eqCanvas.clientWidth, eqCanvas.clientWidth) ||
                 canvasMismatched(waveCanvas, wr.width, wr.height) ||
                 canvasMismatched(vizCanvas, vr.width, vr.height);
    if (need) sizeCanvases();
  }

  function drawEq() {
    const w = eqSize, h = eqSize;
    const cx = w / 2, cy = h / 2;
    eqCtx.clearRect(0, 0, w, h);

    const active = isAudioActive();
    let hasData = false;
    if (analyser && active) {
      analyser.getByteFrequencyData(freqData);
      for (let i = 0; i < freqData.length; i++) if (freqData[i] > 4) { hasData = true; break; }
    }

    const bars = 96;
    // 从黑胶边缘往外画，画布比唱片大一圈，长条不会被画布边界截断
    const discEl = $('disc');
    const discR = (discEl && discEl.clientWidth ? discEl.clientWidth : w - 128) / 2;
    const baseR = discR - 2;
    const ts = Date.now();
    for (let i = 0; i < bars; i++) {
      const idx = Math.floor((i / bars) * (freqData.length * 0.62));
      // 有声音用真实频谱；声音间隙 / 暂停时也给一段连续的合成律动，不再呆住不动
      const v = hasData ? freqData[idx] / 255
        : active
          ? 0.16 + 0.14 * Math.abs(Math.sin(ts / 310 + i * 0.33) * Math.sin(ts / 690 + i * 0.11))
          : 0.06 + 0.04 * Math.sin(ts / 420 + i * 0.3);
      const len = 8 + v * 52;
      const ang = (i / bars) * Math.PI * 2 - Math.PI / 2;
      const x1 = cx + Math.cos(ang) * baseR;
      const y1 = cy + Math.sin(ang) * baseR;
      const x2 = cx + Math.cos(ang) * (baseR + len);
      const y2 = cy + Math.sin(ang) * (baseR + len);

      const grad = eqCtx.createLinearGradient(x1, y1, x2, y2);
      grad.addColorStop(0, 'rgba(255, 190, 60, .15)');
      grad.addColorStop(1, `rgba(255, ${170 + v * 60 | 0}, 90, ${0.45 + v * 0.55})`);
      eqCtx.strokeStyle = grad;
      eqCtx.lineWidth = 3;
      eqCtx.lineCap = 'round';
      eqCtx.beginPath();
      eqCtx.moveTo(x1, y1);
      eqCtx.lineTo(x2, y2);
      eqCtx.stroke();
    }
  }

  function drawWave() {
    const r = waveWrap.getBoundingClientRect();
    const w = r.width, h = r.height;
    if (!w || !h) return;
    waveCtx.clearRect(0, 0, w, h);

    const playing = isAudioActive();
    const time = performance.now() / 1000;
    let data = null;
    if (analyser) {
      analyser.getByteTimeDomainData(timeData);
      data = timeData;
    }

    // 用真实音量峰值调制合成波形：既有动感，又保证一定可见
    let amp = playing ? 0.55 : 0.22;
    if (data && playing) {
      let peak = 0;
      for (let i = 0; i < data.length; i += 4) {
        peak = Math.max(peak, Math.abs(data[i] / 128 - 1));
      }
      amp = 0.35 + Math.min(1.5, peak * 6);
    }
    waveCtx.beginPath();
    for (let i = 0; i < w; i++) {
      const synth = Math.sin(i * 0.05 + time * 3.4) * 0.55 +
                    Math.sin(i * 0.13 - time * 2.2) * 0.3 +
                    Math.sin(i * 0.021 + time * 1.1) * 0.15;
      const t = synth * amp;
      const y = h / 2 + t * h * 0.46;
      i === 0 ? waveCtx.moveTo(i, y) : waveCtx.lineTo(i, y);
    }
    const g = waveCtx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(255, 180, 60, .18)');
    g.addColorStop(0.5, 'rgba(255, 228, 145, .92)');
    g.addColorStop(1, 'rgba(255, 180, 60, .18)');
    waveCtx.strokeStyle = g;
    waveCtx.lineWidth = 2.6;
    waveCtx.stroke();
  }

  /* ---------- 频谱柱 ---------- */
  function drawViz() {
    const r = vizWrap.getBoundingClientRect();
    const w = r.width, h = r.height;
    if (!w || !h) return;
    vizCtx.clearRect(0, 0, w, h);

    const playing = isAudioActive();
    let data = null;
    if (analyser && playing) {
      analyser.getByteFrequencyData(freqData);
      data = freqData;
    }
    const n = 44;
    const gap = 3;
    const bw = (w - gap * (n - 1)) / n;
    const t = performance.now() / 1000;
    for (let i = 0; i < n; i++) {
      let v;
      if (data && playing) {
        const idx = Math.floor((i / n) * (data.length * 0.7));
        v = data[idx] / 255;
        // 声音间隙（频谱接近 0）时用合成律动顶上，柱子不再僵在同一个高度
        if (v < 0.08) v = 0.14 + 0.12 * Math.abs(Math.sin(t * 2.4 + i * 0.5));
      } else {
        v = playing ? 0.3 + 0.2 * Math.abs(Math.sin(t * 2.2 + i * 0.5)) : 0.06;
      }
      // 播放时放大跳动
      const amp = playing ? Math.min(1, 0.22 + v * 1.15) : 0.1;
      const bh = Math.max(4, amp * (h - 8));
      const x = i * (bw + gap);
      const y = h - bh - 4;
      const g = vizCtx.createLinearGradient(0, y, 0, h);
      g.addColorStop(0, 'rgba(255, 236, 170, ' + (playing ? 0.95 : 0.3) + ')');
      g.addColorStop(0.55, 'rgba(255, 186, 70, ' + (playing ? 0.85 : 0.25) + ')');
      g.addColorStop(1, 'rgba(255, 120, 40, ' + (playing ? 0.55 : 0.15) + ')');
      vizCtx.fillStyle = g;
      vizCtx.beginPath();
      if (vizCtx.roundRect) vizCtx.roundRect(x, y, bw, bh, bw / 2);
      else vizCtx.rect(x, y, bw, bh);
      vizCtx.fill();
    }
  }

  /* ---------- 主循环 ---------- */
  let poemT = 0;
  let frameCount = 0;
  function frame(now) {
    // 每 20 帧对一次画布尺寸：节目单收放 / 切模式 / 改缩放后自动补，防止画面停帧
    if ((frameCount++ % 20) === 0) syncCanvasSizes();
    try {
      drawEq();
      drawWave();
      drawViz();
    } catch (e) { /* 单帧绘制出错不能让整个动画循环断掉 */ }

    // 同步保险：UI 与真实播放状态不一致时自动纠正
    if (state.source === 'audio' && audioEl.src) {
      const real = !audioEl.paused;
      if (real !== state.playing) syncPlayUI();
    }
    // 唱针：每帧按真实播放状态同步（停止抬起、播放落黑胶）
    const playingNow = isAudioActive();
    const nEl = document.querySelector('.deck-needle');
    if (nEl) {
      layoutNeedle();
      nEl.classList.toggle('down', playingNow);
      smoothNeedle(now, playingNow);
    }

    if (!state.lyricsLoaded) {
      poemT += 1 / 60;
      lyricsView.tick(poemT);
    } else {
      updateLyricsFrame();
    }

    if (state.source === 'bgm' && bgm && bgm.playing) {
      if (!bgmLyricsShown) {
        bgmLyricsShown = true;
        const n = $('lyricsName');
        if (n) n.textContent = '♪ 背景音乐';
        lyricsView.setPoem(['背景音乐']);
      }
      const loop = (bgm.loopBeats * bgm.beatDur) || 14.5;
      const e = bgm.elapsed % loop;
      // 进度条 20fps 就够顺滑，别每帧都写 DOM 触发重排
      const step = Math.floor(e * 20);
      if (step !== bgmUiStep) {
        bgmUiStep = step;
        const r = e / loop;
        $('progressFill').style.width = (r * 100) + '%';
        $('progressDot').style.left = (r * 100) + '%';
        $('timeNow').textContent = fmt(e);
        $('timeTotal').textContent = '循环';
      }
    }

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* ---------- 启动 ---------- */
  setMode('main');
  setTimeout(moveGlider, 60);
  applyFs(false);
  $('timeTotal').textContent = '循环';


  // 启动即响起年味背景乐（可随时暂停；删掉之后就不再自作主张地响）
  function startAutoBgm() {
    if (state.mode === 'sketch') return;
    if (localStorage.getItem(BGM_OFF_KEY) === '1') { state.source = 'none'; syncPlayUI(); return; }
    if (state.source !== 'bgm') return;
    if (bgm && bgm.playing) return;
    // 放上次选的那首（默认新年锣鼓），别把用户换过的 BGM 又换回内置
    const it = BGMS.find((x) => x.id === currentBgm) || BGMS[0];
    if (it) playBgmItem(it);
    else state.source = 'none';
  }
  setTimeout(() => {
    try {
      if (localStorage.getItem(BGM_OFF_KEY) === '1') { state.source = 'none'; syncPlayUI(); return; }
      ensureAudio();
      if (ctx.state === 'suspended') {
        // 浏览器自动播放被拦：先别起调度，等首次交互解锁；否则第一次点播放会变成“关掉背景乐”
        ctx.resume().then(() => { if (ctx.state === 'running') startAutoBgm(); }).catch(() => {});
        return;
      }
      startAutoBgm();
    } catch (e) { /* 忽略自动播放限制 */ }
  }, 900);

  // 首次交互后解锁音频
  const unlock = () => {
    ensureAudio();
    if (ctx.state === 'suspended') {
      ctx.resume().then(() => {
        // 首次交互解锁音频后把被自动播放策略拦下的背景乐接上（若此时没有别的播放源接管）
        if (ctx.state === 'running' && state.source === 'bgm' && !bgmPlaying() && state.mode !== 'farewell' && state.mode !== 'sketch') startAutoBgm();
      }).catch(() => {});
    }
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  /* ---------- 节目单持久化 ---------- */
  if (window.api && window.api.storeLoad) {
    window.api.storeLoad().then((saved) => {
      if (Array.isArray(saved)) {
        SHOWS = saved.map((x) => ({
          name: x.name || '未命名节目',
          kind: x.kind || '自定义 · 节目',
          media: x.media || '',
          mediaType: x.mediaType || '',
          lyric: x.lyric || ''
        }));
        activeShow = -1;
        renderShows();
        if (SHOWS.length) toast('已恢复上次节目单 · ' + SHOWS.length + ' 个节目');
      }
    }).catch(() => {});
  } else {
    // 网页预览版：从 localStorage 恢复节目单
    try {
      const raw = localStorage.getItem('ny-shows-web');
      const saved = raw ? JSON.parse(raw) : null;
      if (Array.isArray(saved)) {
        SHOWS = saved.map((x) => ({
          name: x.name || '未命名节目',
          kind: x.kind || '自定义 · 节目',
          media: x.media || '',
          mediaType: x.mediaType || '',
          lyric: x.lyric || ''
        }));
        activeShow = -1;
        renderShows();
        if (SHOWS.length) toast('已恢复上次节目单 · ' + SHOWS.length + ' 个节目');
      }
    } catch (err) {}
  }

  /* ---------- 绑定音乐 / 一键导入 ---------- */
  let bindTarget = -1;

  function bindMediaTo(i) {
    if (!(window.api && window.api.mediaImport)) {
      toast('网页预览版不支持保存绑定，请用 EXE 版');
      return;
    }
    bindTarget = i;
    pickFile($('fileBind'));
  }

  $('fileBind').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || bindTarget < 0) return;
    const i = bindTarget;
    bindTarget = -1;
    const p = window.api.getFilePath ? window.api.getFilePath(f) : null;
    if (!p) { toast('读不到文件路径'); return; }
    const name = await window.api.mediaImport(p);
    if (!name) { toast('导入失败'); return; }
    SHOWS[i].media = name;
    SHOWS[i].mediaType = (f.type && f.type.startsWith('video')) || /\.(mp4|webm|mkv|mov|avi)$/i.test(name) ? 'video' : 'audio';
    saveShows();
    renderShows();
    toast('已绑定：' + name);
    playShowMedia(i);
  });

  let lyricTarget = -1;

  function bindLyricTo(i) {
    if (!(window.api && window.api.mediaImport)) {
      toast('网页预览版不支持保存绑定，请用 EXE 版');
      return;
    }
    lyricTarget = i;
    pickFile($('fileLyric'));
  }

  $('fileLyric').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || lyricTarget < 0) return;
    const i = lyricTarget;
    lyricTarget = -1;
    if (!/\.(lrc|txt)$/i.test(f.name)) { toast('歌词要 .lrc 或 .txt 文件'); return; }
    const p = window.api.getFilePath ? window.api.getFilePath(f) : null;
    if (!p) { toast('读不到文件路径'); return; }
    const name = await window.api.mediaImport(p);
    if (!name) { toast('导入失败'); return; }
    SHOWS[i].lyric = name;
    saveShows();
    renderShows();
    toast('已绑定歌词：' + name);
    // 正在放这个节目的话，立刻把歌词换上
    if (state.showIdx === i && (state.source === 'audio' || state.source === 'video')) {
      window.api.mediaPath(name).then((lp) => { if (lp) autoLyric(lp, name, state.source === 'video' ? videoEl : audioEl); }).catch(() => {});
    }
  });

  $('btnImportMedia').addEventListener('click', () => {
    if (activeShow < 0 || activeShow >= SHOWS.length) {
      toast('先点一下要绑定的节目，再点这里导入');
      return;
    }
    bindMediaTo(activeShow);
  });

  function switchShow(dir) {
    // 上一首/下一首是播放器功能，在别的模式按了先回音乐模式
    if (state.mode !== 'music') setMode('music');
    const list = [];
    SHOWS.forEach((s, i) => { if (s && s.media) list.push(i); });
    if (!list.length) { toast('节目单里还没有绑定音乐'); return; }
    let cur = list.indexOf(state.showIdx);
    if (cur < 0) cur = dir > 0 ? -1 : 0;
    const ni = list[(cur + dir + list.length) % list.length];
    playShowMedia(ni);
  }

  async function playShowMedia(i) {
    const s = SHOWS[i];
    if (!s || !s.media) return;
    // 节目配乐 / 视频只在音乐模式里放；小品、其他、道别模式下点了也只提示，不偷着响
    if (state.mode !== 'music') { toast('🎵 节目音乐只在音乐模式播放，按 3 切回去'); return; }
    state.showIdx = i;
    if (activeShow !== i) { activeShow = i; renderShows(); }
    if (!(window.api && window.api.mediaPath)) { toast('网页预览版不能播放本地绑定'); return; }
    const p = await window.api.mediaPath(s.media);
    if (!p) { toast('文件找不到了：' + s.media + '，请重新导入'); return; }
    const url = 'file://' + String(p).replace(/\\/g, '/');
    if (s.mediaType === 'video') {
      if (body.classList.contains('video-mode')) closeVideo();
      videoEl.__ppFile = null;
      videoEl.__ppMediaName = s.media;
      openVideoPlayer(url, s.name, s.lyric);
    } else {
      ensureAudio();
      if (ctx.state === 'suspended') ctx.resume();
      attach(audioEl);
      if (audioEl.__url) { URL.revokeObjectURL(audioEl.__url); audioEl.__url = null; }
      audioEl.src = url;
      audioEl.loop = false;
      audioEl.__bgmId = null;
      audioEl.__ppFile = null;
      audioEl.__ppMediaName = s.media;
      state.source = 'audio';
      stopOthers('audio');
      audioEl.play().then(() => syncPlayUI()).catch(() => {});
      setTrack(s.name, '节目配乐 · ' + s.kind);
      state.lyricKey = s.name;
      loadLyricOffset();
      if (s.lyric && window.api && window.api.mediaPath) {
        const lp = await window.api.mediaPath(s.lyric);
        if (lp) autoLyric(lp, s.lyric); else autoLyric(p);
      } else autoLyric(p);
    }
  }

  /* ---------- 视频播放器控制 ---------- */
  const vpBar = document.querySelector('.vp-bar');
  let vpHideTimer = null;

  function vpPlayIcon(icon) {
    setBtnLabel($('vpPlay'), icon);
  }
  function vpShowBar() {
    if (!vpBar) return;
    vpBar.classList.remove('hide');
    clearTimeout(vpHideTimer);
    vpHideTimer = setTimeout(() => { if (!videoEl.paused) vpBar.classList.add('hide'); }, 2600);
  }

  function fmtT(t) {
    if (!isFinite(t) || t < 0) t = 0;
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function vpUpdate() {
    if (!videoEl.src) return;
    const d = videoEl.duration || 0;
    const c = videoEl.currentTime || 0;
    const r = d ? c / d : 0;
    $('vpFill').style.width = (r * 100) + '%';
    $('vpDot').style.left = (r * 100) + '%';
    $('vpTime').textContent = fmtT(c) + ' / ' + fmtT(d);
    if (lyricsView && lyricsView.setDuration) lyricsView.setDuration(d);
    syncLyricsNow();
    updateVideoSubtitle();
    // 主进度条同步视频进度（否则播放器时间条和画面不同步）
    if (state.source === 'video') {
      $('progressFill').style.width = (r * 100) + '%';
      $('progressDot').style.left = (r * 100) + '%';
      $('timeNow').textContent = fmtT(c);
      $('timeTotal').textContent = fmtT(d);
    }
  }

  (function bindVpSeek() {
    const t = $('vpTrack');
    if (!t) return;
    let drag = false;
    const seek = (e) => {
      const r = t.getBoundingClientRect();
      const ratio = clamp((e.clientX - r.left) / r.width, 0, 1);
      if (videoEl.duration) videoEl.currentTime = videoEl.duration * ratio;
      lyricSeeked();
    };
    t.addEventListener('pointerdown', (e) => { drag = true; t.classList.add('dragging'); try { t.setPointerCapture(e.pointerId); } catch (_) {} seek(e); });
    t.addEventListener('pointermove', (e) => { if (drag) seek(e); });
    const end = () => { drag = false; t.classList.remove('dragging'); };
    t.addEventListener('pointerup', end);
    t.addEventListener('pointercancel', end);
  })();
  videoEl.addEventListener('timeupdate', vpUpdate);
  videoEl.addEventListener('loadedmetadata', vpUpdate);
  videoEl.addEventListener('play', () => { vpPlayIcon('⏸'); vpShowBar(); });
  videoEl.addEventListener('pause', () => { vpPlayIcon('▶'); if (vpBar) vpBar.classList.remove('hide'); });
  let videoNaturallyPlaying = false;
  videoEl.addEventListener('click', () => { if (videoEl.paused) videoEl.play().catch(() => {}); else videoEl.pause(); });
  videoEl.addEventListener('mousemove', vpShowBar);

  $('vpPlay').addEventListener('click', () => { if (videoEl.paused) videoEl.play().catch(() => {}); else videoEl.pause(); });
  $('vpMute').addEventListener('click', () => {
    videoEl.muted = !videoEl.muted;
    if ($('vpMute').firstChild) $('vpMute').firstChild.nodeValue = videoEl.muted ? '🔇' : '🔊';
  });
  $('vpFull').addEventListener('click', () => {
    const el = $('videoPlayer');
    // 只有视频自己在全屏时才退出；窗口全屏时点它应该进视频全屏
    if (document.fullscreenElement === el) {
      document.exitFullscreen().catch(() => {});
    } else if (el && el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  });
  $('btnCloseVideo').addEventListener('click', () => { closeVideo(); toast('已关闭视频，回到唱片'); });
  videoEl.addEventListener('dblclick', () => {
    // 统一以整个视频卡片（含控制条）作为全屏目标，和 vpFull 按钮一致
    const el = $('videoPlayer');
    if (document.fullscreenElement === el) document.exitFullscreen().catch(() => {});
    else if (el && el.requestFullscreen) el.requestFullscreen().catch(() => {});
  });
  $('vpTrack').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    if (videoEl.duration) videoEl.currentTime = videoEl.duration * x;
    lyricSeeked();
  });

  function openVideoPlayer(src, title, lyricName) {
    bgmLyricsShown = false;
    videoNaturallyPlaying = false;
    lyricLastBeat = -1;
    if (lyricsView && lyricsView.onSeek) lyricsView.onSeek();
    ensureAudio();
    if (ctx.state === 'suspended') ctx.resume();
    attach(videoEl);
    videoEl.src = src;
    body.classList.add('video-mode');
    state.source = 'video';
    stopOthers('video');
    if (state.mode !== 'music') setMode('music');
    else updateMusicEq();
    videoEl.play().then(() => syncPlayUI()).catch((e) => { toast('无法播放：' + ((e && e.message) || e)); });
    vpPlayIcon('⏸');
    setTrack(title || '本地视频', '本地视频 · MP4 播放');
    state.lyricKey = title || '本地视频';
    state.lyricsLoaded = false;
    lyricsView.setPoem(DEFAULT_POEM);
    updateVideoSubtitle();
    loadLyricOffset();
    const vln = $('lyricsName');
    if (vln) vln.textContent = '♪ ' + (title || '本地视频');
    // 节目单里给这个 MP4 绑了歌词 -> 边放视频边滚歌词
    if (lyricName && window.api && window.api.mediaPath) {
      window.api.mediaPath(lyricName).then((lp) => { if (lp) autoLyric(lp, lyricName, videoEl); }).catch(() => {});
    }
    toast('正在播放：' + (title || '视频'));
  }

  // 兜底：视频播完（ended 事件没触发时）也收起画面并切回默认歌词
  setInterval(() => {
    if (!document.body.classList.contains('video-mode')) return;
    // 只看真正的 ended 状态：暂停在片尾、暂停拖到片尾、循环暂停都不能被误判成播完
    if (videoEl.ended) {
      onMediaEnded();
    }
  }, 600);
  document.addEventListener('fullscreenchange', () => {
    if (document.body.classList.contains('video-mode')) {
      if (!document.fullscreenElement && videoEl.ended) closeVideo();
      return;
    }
    // 网页版：Esc / 系统退出全屏时同步按钮和 is-fullscreen，别让 UI 卡在「退出全屏」
    if (!(window.api && window.api.isElectron)) applyFs(!!document.fullscreenElement);
  });

  function closeVideo() {
    if (!body.classList.contains('video-mode')) return;
    try { videoEl.pause(); } catch (e) {}
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (videoEl.__url) { URL.revokeObjectURL(videoEl.__url); videoEl.__url = null; }
    videoEl.removeAttribute('src');
    try { videoEl.load(); } catch (e) {}
    body.classList.remove('video-mode');
    document.body.classList.remove('video-fs');
    if (body.dataset.mode === 'music') updateMusicEq();
    $('progressFill').style.width = '0%';
    $('progressDot').style.left = '0%';
    $('timeNow').textContent = '00:00';
    $('timeTotal').textContent = '00:00';
    resetLyricsPanel();
    updateVideoSubtitle();
    if (vpBar) vpBar.classList.remove('hide');
    clearTimeout(vpHideTimer);
    vpPlayIcon('▶');
    if (state.source === 'video') state.source = 'none';
    syncPlayUI();
  }

  /* ---------- 节目单 显示 / 隐藏 ---------- */
  function togglePlaylist(force) {
    const hidden = typeof force === 'boolean' ? force : !body.classList.contains('playlist-hidden');
    body.classList.toggle('playlist-hidden', hidden);
    try { localStorage.setItem('ny-playlist-hidden', hidden ? '1' : '0'); } catch (e) {}
    toast(hidden ? '📋 节目单已隐藏 · 按 P 或点顶部「节目单」再打开' : '📋 节目单已显示');
  }
  $('btnPlaylist').addEventListener('click', () => {
    togglePlaylist();
    // 窄屏抽屉：节目单隐藏时点击改为全屏抽屉
    if (window.innerWidth <= 760) document.body.classList.toggle('show-playlist');
  });
  try {
    if (localStorage.getItem('ny-playlist-hidden') === '1') body.classList.add('playlist-hidden');
  } catch (e) {}

  /* ---------- 全端等比缩放：电脑 / 手机横屏按 1350 设计稿，平板横屏按 1920 桌面稿纯等比缩放 ---------- */
  const DESIGN_W = 1350;
  const TABLET_DESIGN_W = 1920;
  function viewportSize() {
    const vv = window.visualViewport;
    return {
      w: Math.max(1, (vv && vv.width) || window.innerWidth || 1),
      h: Math.max(1, (vv && vv.height) || window.innerHeight || 1)
    };
  }
  function isTabletLandscape(v) {
    return v.w >= 1000 && v.w <= 1600 && v.h >= 540 && v.w > v.h;
  }
  // 音乐模式三卡等距：按实际排版测量三张卡（播放器 / 歌词或视频 / 节目单）的 3D 投影边缘，
  // 写入 translate 补偿量，使“看得见的”外间距和卡片间距全部相等（节目单更窄、播放器/歌词更宽）。
  function updateMusicEq() {
    const bodyEl = document.body;
    if (bodyEl.dataset.mode !== 'music') return;
    if (!window.matchMedia || !window.matchMedia('(orientation: landscape)').matches) return;
    if (bodyEl.classList.contains('video-fs')) return;
    const stage = document.querySelector('.music-stage');
    const deck = stage && stage.querySelector(':scope > .deck');
    const lyr = stage && stage.querySelector(bodyEl.classList.contains('video-mode') ? ':scope > .video-player' : ':scope > .lyrics-panel');
    const pl = document.querySelector('.playlist');
    if (!stage || !deck || !lyr || !pl) return;
    const z = parseFloat(bodyEl.style.zoom) || 1;
    const keys = ['--pp-eq-td', '--pp-eq-tl', '--pp-eq-tp', '--pp-eq-htd', '--pp-eq-htl'];
    const prev = {};
    for (const k of keys) prev[k] = bodyEl.style.getPropertyValue(k);
    const wasHidden = bodyEl.classList.contains('playlist-hidden');
    const wasHideAll = bodyEl.classList.contains('hide-all');
    bodyEl.classList.add('eq-measuring');
    try {
      for (const k of keys) bodyEl.style.setProperty(k, '0px');
      if (wasHideAll) bodyEl.classList.remove('hide-all');
      if (wasHidden) bodyEl.classList.remove('playlist-hidden');
      void bodyEl.offsetWidth;
      const br = bodyEl.getBoundingClientRect();
      const x0 = br.left / z;
      const W = br.width / z;
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return { l: r.left / z - x0, r: r.right / z - x0, w: r.width / z };
      };
      const d = box(deck), l = box(lyr), p = box(pl);
      const g = (W - d.w - l.w - p.w) / 4;
      const td = g - d.l;
      const tl = td + g - (l.l - d.r);
      const tp = tl + g - (p.l - l.r);
      bodyEl.classList.add('playlist-hidden');
      void bodyEl.offsetWidth;
      const dh = box(deck), lh = box(lyr);
      const gh = (W - dh.w - lh.w) / 3;
      const htd = gh - dh.l;
      const htl = htd + gh - (lh.l - dh.r);
      const eq = {
        '--pp-eq-td': td.toFixed(2) + 'px',
        '--pp-eq-tl': tl.toFixed(2) + 'px',
        '--pp-eq-tp': tp.toFixed(2) + 'px',
        '--pp-eq-htd': htd.toFixed(2) + 'px',
        '--pp-eq-htl': htl.toFixed(2) + 'px'
      };
      for (const k in eq) bodyEl.style.setProperty(k, eq[k]);
      void bodyEl.offsetWidth;
      if (!wasHidden) bodyEl.classList.remove('playlist-hidden');
      if (wasHideAll) bodyEl.classList.add('hide-all');
    } catch (e) {
      if (wasHidden) bodyEl.classList.add('playlist-hidden'); else bodyEl.classList.remove('playlist-hidden');
      if (wasHideAll) bodyEl.classList.add('hide-all');
      for (const k in prev) { if (prev[k]) bodyEl.style.setProperty(k, prev[k]); else bodyEl.style.removeProperty(k); }
    } finally {
      // 等最终位置在关闭过渡的状态下提交一帧后再恢复过渡，避免测量切换 class 时触发让位动画
      if (bodyEl.__eqRaf) cancelAnimationFrame(bodyEl.__eqRaf);
      bodyEl.__eqRaf = requestAnimationFrame(() => {
        bodyEl.__eqRaf = requestAnimationFrame(() => {
          bodyEl.__eqRaf = 0;
          bodyEl.classList.remove('eq-measuring');
        });
      });
    }
  }
  function applyZoom() {
    const v = viewportSize();
    const tabletLandscape = isTabletLandscape(v);
    document.documentElement.classList.toggle('tablet-landscape', tabletLandscape);
    const z = Math.min(1, v.w / (tabletLandscape ? TABLET_DESIGN_W : DESIGN_W));
    document.body.style.zoom = z;
    // 音乐模式三卡等距：把“缩放还原后的设计宽度”交给 CSS（vw 在 zoom 下不可靠）
    const designW = v.w / z;
    document.documentElement.style.setProperty('--pp-eq-w', designW.toFixed(2) + 'px');
    // 三卡随屏幕加宽：播放器/歌词占设计宽度 28%（390~640px），节目单收窄为 82%（340~520px）
    const cardW = Math.max(390, Math.min(designW * 0.28, 640));
    const listW = Math.max(340, Math.min(cardW * 0.82, 520));
    document.body.style.setProperty('--pp-card-w', cardW.toFixed(2) + 'px');
    document.body.style.setProperty('--pp-list-w', listW.toFixed(2) + 'px');
    if (document.body.dataset.mode === 'music') updateMusicEq();
    // 浏览器里地址栏收放、平板分屏会改变可视高度：按真实可视高度撑满，避免底部栏被裁掉
    if (window.__PP_WEB) document.body.style.height = Math.round(v.h / z) + 'px';
    if (typeof bgFx !== 'undefined' && bgFx && bgFx.resize) bgFx.resize();
    if (typeof fw !== 'undefined' && fw && fw.resize) fw.resize();
    if (mainWall && mainWall.resize) mainWall.resize();
  }
  applyZoom();
  window.addEventListener('resize', applyZoom);
  window.addEventListener('orientationchange', () => setTimeout(applyZoom, 160));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', applyZoom);

  /* ---------- 键盘快捷键 ---------- */
  function seekMedia(sec) {
    const el = state.source === 'video' ? videoEl : audioEl;
    if (!el || !isFinite(el.duration) || el.duration <= 0) return;
    el.currentTime = clamp(el.currentTime + sec, 0, el.duration);
    if (lyricsView && lyricsView.onSeek) lyricsView.onSeek();
    syncLyricsNow();
    if (state.source === 'video') toast((sec > 0 ? '⏩ +' : '⏪ ') + Math.abs(sec) + ' 秒');
  }

  function bumpVolume(d) {
    ensureAudio();
    const v = clamp(state.volume + d, 0, 1);
    state.muted = false;
    setVolume(v);
    if (volEl) volEl.value = String(Math.round(v * 100));
    setBtnLabel($('btnMute'), v === 0 ? '🔇' : '🔊');
    toast('🔊 音量 ' + Math.round(v * 100) + '%');
  }

  document.addEventListener('keydown', (e) => {
    const tag = ((e.target && e.target.tagName) || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.isComposing) return;
    const k = e.key;
    const inVideo = body.classList.contains('video-mode');

    // 校准面板打开时：只响应 Esc 关闭，其余快捷键不响应
    const calibModalEl = document.getElementById('calibModal');
    if (calibModalEl && calibModalEl.classList.contains('open')) {
      if (k === 'Escape') { e.preventDefault(); closeCalib(); }
      return;
    }

    // 删除确认弹窗打开时：只响应 Esc 取消，其余快捷键不响应
    const cfModal = document.getElementById('confirmModal');
    if (cfModal && cfModal.classList.contains('open')) {
      if (k === 'Escape') { e.preventDefault(); closeDeleteConfirm(); }
      return;
    }

    // 自定义倒计时弹窗打开时：只响应 Esc 关闭，其余快捷键不响应
    const opModalEl = document.getElementById('opModal');
    if (opModalEl && opModalEl.classList.contains('open')) {
      if (k === 'Escape') { e.preventDefault(); opCloseSettings(); }
      return;
    }

    if (k === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
    if (k === 'f' || k === 'F') {
      e.preventDefault();
      if (inVideo) $('vpFull').click();
      else toggleFullscreen();
      return;
    }
    if (k === 'v' || k === 'V') {
      e.preventDefault();
      if (inVideo) $('vpFull').click();
      else document.getElementById('btnOpenVideo').click();
      return;
    }
    if (k === 's' || k === 'S') {
      if (state.mode === 'sketch') { e.preventDefault(); const b = document.getElementById('skFs'); if (b) b.click(); return; }
    }
    if (k === 'Escape') {
      if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
      const cm = document.getElementById('customsModal');
      if (cm && cm.classList.contains('open')) { cm.classList.remove('open'); return; }
      const cr = document.getElementById('creditsModal');
      if (cr && cr.classList.contains('open')) { cr.classList.remove('open'); return; }
      if (inVideo) { closeVideo(); return; }
      // Electron 的窗口全屏是 BrowserWindow.setFullScreen，不是 HTML 全屏，单独收一下
      if (body.classList.contains('is-fullscreen')) { toggleFullscreen(false); return; }
      return;
    }
    if (k === ' ' || k === 'Spacebar') {
      e.preventDefault();
      if (state.mode === 'opening') opToggle();
      else if (inVideo) { if (videoEl.paused) videoEl.play().catch(() => {}); else videoEl.pause(); }
      else if (state.mode === 'other') { if (window.OtherMode && window.OtherMode.spin) window.OtherMode.spin(); }
      else if (state.mode === 'sketch') toggleSketchBgm();
      else togglePlay();
      return;
    }
    if (k === 'ArrowUp') {
      e.preventDefault();
      if (e.altKey) { moveActiveShow(-1); return; }
      bumpVolume(0.08);
      return;
    }
    if (k === 'ArrowDown') {
      e.preventDefault();
      if (e.altKey) { moveActiveShow(1); return; }
      bumpVolume(-0.08);
      return;
    }
    if (k === 'ArrowRight') {
      e.preventDefault();
      if (e.shiftKey || inVideo) seekMedia(5);
      else { const b = $('btnNext'); if (b) b.click(); }
      return;
    }
    if (k === 'ArrowLeft') {
      e.preventDefault();
      if (e.shiftKey || inVideo) seekMedia(-5);
      else { const b = $('btnPrev'); if (b) b.click(); }
      return;
    }
    if (k === 'm' || k === 'M') {
      e.preventDefault();
      if (inVideo) $('vpMute').click();
      else $('btnMute').click();
      return;
    }
    if (k === '1') { setMode('opening'); return; }
    if (k === 'g' || k === 'G') { setHideAll(!body.classList.contains('hide-all')); return; }
    if (k === '2') { setMode('main'); return; }
    if (k === '3') { setMode('music'); return; }
    if (k === '4') { setMode('sketch'); return; }
    if (k === '5') { setMode('other'); return; }
    if (k === '6') { setMode('farewell'); return; }
    if (k === 'h' || k === 'H') {
      if (state.mode === 'sketch') { e.preventDefault(); toggleSketchBgmHidden(); return; }
      if (state.mode === 'other') { e.preventDefault(); if (window.OtherMode) { if (window.OtherMode.toggleHide) window.OtherMode.toggleHide(); else document.getElementById('btnWheelHide').click(); } return; }
      if (state.mode === 'farewell') {
        e.preventDefault();
        const b = document.getElementById('btnFwToggle');
        if (b) b.click();
        return;
      }
      if (state.mode === 'opening') {
        e.preventDefault();
        const b = document.getElementById('btnOpToggle');
        if (b) b.click();
        return;
      }
    }
    if ((k === 'e' || k === 'E') && state.mode === 'other') { e.preventDefault(); if (window.OtherMode) { if (window.OtherMode.openEdit) window.OtherMode.openEdit(); else document.getElementById('btnWheelEdit').click(); } return; }
    if ((k === 'q' || k === 'Q') && state.mode === 'other') { e.preventDefault(); if (window.OtherMode) { if (window.OtherMode.toggleLabels) window.OtherMode.toggleLabels(); else document.getElementById('btnWheelLabels').click(); } return; }
    if (k === 'o' || k === 'O') { e.preventDefault(); document.getElementById('btnAudioPick').click(); return; }
    if (k === 'b' || k === 'B') {
      e.preventDefault();
      if (state.mode === 'sketch') setSketchBgmList();
      else document.getElementById('btnBgm').click();
      return;
    }
    if (k === 'p' || k === 'P') { e.preventDefault(); togglePlaylist(); return; }
    if (k === 'x' || k === 'X') { e.preventDefault(); const b = document.getElementById('btnCustoms'); if (b) b.click(); return; }
    if (k === 'Delete') {
      e.preventDefault();
      if (activeShow < 0) { toast('先点一下节目单里要删除的节目'); return; }
      confirmDeleteShow(activeShow);
      return;
    }
    if (k === 'F2') {
      e.preventDefault();
      if (activeShow < 0) { toast('先点一下节目单里要改名的节目'); return; }
      startRenameShow(activeShow);
      return;
    }
    if (k === 'a' || k === 'A') { e.preventDefault(); const b = document.getElementById('btnAddShow'); if (b) b.click(); return; }
    if (k === 'i' || k === 'I') {
      e.preventDefault();
      if (activeShow < 0) { toast('先点一下节目单里的节目，再按 ' + (e.shiftKey ? 'Shift+I 删绑定' : 'I 绑音乐 / 视频')); return; }
      if (e.shiftKey) { clearMedia(activeShow); return; }
      bindMediaTo(activeShow);
      return;
    }
    if (k === 't' || k === 'T') {
      e.preventDefault();
      if (state.mode === 'opening' && !e.shiftKey) { opOpenSettings(); return; }
      if (activeShow < 0) { toast('先点一下节目单里的节目，再按 ' + (e.shiftKey ? 'Shift+T 删歌词' : 'T 绑歌词')); return; }
      if (e.shiftKey) { clearLyric(activeShow); return; }
      bindLyricTo(activeShow);
      return;
    }
    if (k === 'r' || k === 'R') {
      e.preventDefault();
      if (state.mode === 'opening') { opReset(); return; }
      if (state.mode !== 'music') setMode('music');
      const playable = [];
      SHOWS.forEach((s, i) => { if (s && s.media) playable.push(i); });
      if (!playable.length) { toast('节目单里还没有绑定音乐 / 视频'); return; }
      const pick = playable[Math.floor(Math.random() * playable.length)];
      activeShow = pick;
      renderShows();
      playShowMedia(pick);
      toast('🎲 随机播放：' + SHOWS[pick].name);
      return;
    }
    if (k === 'l' || k === 'L') {
      e.preventDefault();
      if (state.source === 'video') {
        videoEl.loop = !videoEl.loop;
        toast(videoEl.loop ? '🔁 视频循环：开' : '➡️ 视频循环：关');
      } else if (state.source === 'audio') {
        audioEl.loop = !audioEl.loop;
        toast(audioEl.loop ? '🔁 单曲循环：开' : '➡️ 单曲循环：关');
      } else if (state.source === 'bgm') {
        toast('🔁 背景乐本来就是循环播放的');
      } else {
        toast('先放一首歌，再按 L 循环');
      }
      return;
    }
    if (k === 'n' || k === 'N') { e.preventDefault(); switchShow(1); return; }
    if (k === 'Enter' && state.mode === 'farewell') {
      e.preventDefault();
      const b = document.getElementById('btnFwToggle');
      if (b) b.click();
      return;
    }
    if (k === 'y' || k === 'Y') { fw.volley(); toast('🎆 新年快乐'); return; }
    if ((k === 'j' || k === 'J') && state.mode === 'farewell') {
      e.preventDefault();
      const b = document.getElementById('btnFwMusic');
      if (b) b.click();
      return;
    }
    if (k === 'd' || k === 'D') {
      if (state.mode === 'farewell') {
        e.preventDefault();
        const b = document.getElementById('btnFwMusicDel');
        if (b) b.click();
        return;
      }
      if (state.mode === 'sketch') { e.preventDefault(); deleteCurrentBgm(); return; }
    }
    if (k === 'u' || k === 'U') {
      if (state.mode === 'farewell') {
        e.preventDefault();
        const b = document.getElementById('btnFwCredits');
        if (b) b.click();
        return;
      }
      if (state.mode === 'sketch') { e.preventDefault(); bgmImportTarget = 'sketch'; pickFile($('fileBgm')); return; }
    }
    if ((k === 'k' || k === 'K') && state.mode === 'farewell') {
      e.preventDefault();
      runFwShow();
      return;
    }
    if ((k === 'z' || k === 'Z') && document.body.classList.contains('video-mode')) {
      e.preventDefault();
      const b = document.getElementById('vpFull');
      if (b) b.click();
      return;
    }
  });


  /* ---------- 其他模式：抽奖舞台（v4.0，逻辑在 js/other.js） ---------- */
  const OtherBridge = window.OtherMode || null;
  if (OtherBridge && typeof OtherBridge.init === 'function') {
    try { OtherBridge.init(); } catch (e) { /* 初始化失败不影响播放器 */ }
  }
  // 兼容旧调用名
  function spinWheel() {
    if (OtherBridge && typeof OtherBridge.spin === 'function') OtherBridge.spin();
  }
  window.__other = OtherBridge;

  /* ---------- 道别模式：春风十里报新年 ---------- */
  const fwAudio = new Audio();
  fwAudio.loop = true;
  fwAudio.volume = 0.7;
  const FW_KEY = 'ny2027_fw_music';
  const btnFwMusic = document.getElementById('btnFwMusic');
  const fwHintEl = document.getElementById('fwMusicHint');
  const fileFwMusic = document.getElementById('fileFwMusic');
  function fwHint(t) { if (fwHintEl) fwHintEl.textContent = t; }
  function fwBtnState() {
    if (btnFwMusic) btnFwMusic.classList.toggle('playing', !fwAudio.paused);
  }
  function fwPlay() {
    // 道别音乐只在道别模式响
    if (state.mode !== 'farewell') return;
    // 把道别音乐也接到音频总线上，烟花才能跟着它的鼓点卡点
    try {
      ensureAudio();
      if (ctx.state === 'suspended') ctx.resume();
      attach(fwAudio);
      // 接进总线后音量会和主音量叠加，稍微补一点回来，听感跟以前差不多
      fwAudio.volume = fwAudio.__attached ? 0.95 : 0.7;
    } catch (e) {}
    fwAudio.play().then(() => { fwHint('♪ 正在播放 · 点按钮暂停'); fwBtnState(); }).catch(() => {});
  }
  fwAudio.addEventListener('pause', fwBtnState);
  fwAudio.addEventListener('play', fwBtnState);
  window.__fwAudio = fwAudio;

  /* 自定义演出表 */
  const btnFwCredits = document.getElementById('btnFwCredits');
  const fwCreditsEl = document.getElementById('fwCredits');
  const CREDITS_KEY = 'ny-credits';
  function renderCredits(lines) {
    fwCreditsEl.innerHTML = lines.map((t, i) =>
      `<div class="${i === lines.length - 1 ? 'fw-final' : ''}">${String(t).replace(/[<>&]/g, (c) => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]))}</div>`
    ).join('');
  }
  try { const saved = JSON.parse(localStorage.getItem(CREDITS_KEY) || 'null'); if (saved && saved.length) renderCredits(saved); } catch (e) {}
  let creditsModal = null;
  function openCreditsEditor() {
    if (!creditsModal) {
      creditsModal = document.createElement('div');
      creditsModal.className = 'wheel-modal';
      creditsModal.id = 'creditsModal';
      creditsModal.innerHTML = `
        <div class="wm-box">
          <h3>📝 自定义演出表</h3>
          <p class="wm-tip">每行一条，最后一行会作为结尾金句。</p>
          <textarea class="credits-text" spellcheck="false"></textarea>
          <div class="credits-actions">
            <button type="button" class="wm-btn" data-act="cancel">取消</button>
            <button type="button" class="wm-btn wm-save" data-act="save">保存</button>
          </div>
        </div>`;
      document.body.appendChild(creditsModal);
      const ta = creditsModal.querySelector('.credits-text');
      creditsModal.addEventListener('click', (e) => {
        if (e.target === creditsModal || e.target.closest('[data-act="cancel"]')) {
          creditsModal.classList.remove('open');
          return;
        }
        if (e.target.closest('[data-act="save"]')) {
          const lines = ta.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
          if (!lines.length) { toast('演出表不能为空'); return; }
          renderCredits(lines);
          try { localStorage.setItem(CREDITS_KEY, JSON.stringify(lines)); } catch (err) {}
          creditsModal.classList.remove('open');
          toast('📝 演出表已更新');
        }
      });
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); creditsModal.classList.remove('open'); }
      });
    }
    const ta = creditsModal.querySelector('.credits-text');
    ta.value = [...fwCreditsEl.querySelectorAll('div')].map((d) => d.textContent).join('\n');
    creditsModal.classList.add('open');
    setTimeout(() => ta.focus(), 30);
  }
  if (btnFwCredits) btnFwCredits.addEventListener('click', openCreditsEditor);
  window.__fwPlay = fwPlay;
  if (btnFwMusic) {
    btnFwMusic.addEventListener('click', () => {
      if (!fwAudio.src) { if (fileFwMusic) fileFwMusic.click(); return; }
      if (fwAudio.paused) fwPlay();
      else { fwAudio.pause(); fwHint('⏸ 已暂停 · 点按钮继续'); }
    });
  }
  if (fileFwMusic) {
    fileFwMusic.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      e.target.value = '';
      let src = '';
      let saved = '';
      if (window.api && api.getFilePath && api.mediaImport) {
        try {
          const p = api.getFilePath(file);
          if (p) {
            const name = await api.mediaImport(p);
            if (name) {
              saved = name;
              const abs = await api.mediaPath(name);
              if (abs) src = 'file://' + String(abs).replace(/\\/g, '/');
            }
          }
        } catch (err) {}
      }
      if (!src) { src = URL.createObjectURL(file); fwAudio.__url = src; }
      fwAudio.src = src;
      if (saved) { try { localStorage.setItem(FW_KEY, saved); } catch (err) {} }
      const nice = file.name.replace(/\.[^.]+$/, '');
      setBtnLabel(btnFwMusic, '🎵 ' + nice);
      fwPlay();
      fwHint('♪ ' + nice + ' · 点按钮暂停 / 继续');
    });
  }
  /* 删除道别音乐 */
  const btnFwMusicDel = document.getElementById('btnFwMusicDel');
  function fwDeleteMusic() {
    try { fwAudio.pause(); } catch (err) {}
    if (fwAudio.__url) { URL.revokeObjectURL(fwAudio.__url); fwAudio.__url = null; }
    fwAudio.removeAttribute('src');
    try { fwAudio.load(); } catch (err) {}
    try { localStorage.removeItem(FW_KEY); } catch (err) {}
    setBtnLabel(btnFwMusic, '🎵 导入道别音乐');
    if (btnFwMusic) btnFwMusic.classList.remove('playing');
    fwHint('已删除道别音乐 · 点按钮重新导入');
    toast('🗑 道别音乐已删除');
  }
  if (btnFwMusicDel) btnFwMusicDel.addEventListener('click', fwDeleteMusic);
  (async () => {
    try {
      const saved = localStorage.getItem(FW_KEY);
      if (saved && window.api && api.mediaPath) {
        const abs = await api.mediaPath(saved);
        if (abs) {
          fwAudio.src = 'file://' + String(abs).replace(/\\/g, '/');
          setBtnLabel(btnFwMusic, '🎵 ' + saved.replace(/\.[^.]+$/, ''));
          fwHint('♪ 已就绪 · 点一下播放');
        }
      }
    } catch (err) {}
  })();

  /* ---------- 道别按钮隐蔽开关 ---------- */
  function syncFwToggle() {
    const b = document.getElementById('btnFwToggle');
    if (!b) return;
    const hidden = body.classList.contains('fw-btns-hidden');
    const label = b.querySelector('.fw-toggle-text');
    if (label) label.textContent = hidden ? '显示按钮' : '隐藏按钮';
    b.title = hidden ? '显示道别模式的按钮（Enter）' : '隐藏道别模式的按钮（Enter）';
  }
  const btnFwToggle = document.getElementById('btnFwToggle');
  if (btnFwToggle) {
    btnFwToggle.addEventListener('click', () => {
      const hidden = body.classList.toggle('fw-btns-hidden');
      syncFwToggle();
      toast(hidden ? '🙈 按钮已隐藏 · 点左上方「显示按钮」回来' : '👀 道别按钮已显示');
    });
    syncFwToggle();
  }

  /* ---------- 道别烟花秀 ---------- */
  const btnFwShow = document.getElementById('btnFwShow');
  const fwShowHint = document.getElementById('fwShowHint');
  const FW_SHOW_HINT = '点一下 · 约 50 秒音乐烟花秀';
  let fwShowRunning = false;
  function runFwShow() {
    if (fwShowRunning || fw.showRunning) {
      toast('🎆 烟花秀正在上演');
      return;
    }
    fwShowRunning = true;
    if (btnFwShow) btnFwShow.classList.add('active');
    if (fwShowHint) fwShowHint.textContent = '🎆 烟花秀 · 第一幕 · 启幕';
    const ok = fw.playShow((ev) => {
      if (ev.type === 'act') {
        if (fwShowHint) fwShowHint.textContent = '🎆 ' + ev.title;
      } else if (ev.type === 'end' || ev.type === 'stop') {
        fwShowRunning = false;
        if (btnFwShow) btnFwShow.classList.remove('active');
        if (fwShowHint) fwShowHint.textContent = FW_SHOW_HINT;
      }
    });
    if (!ok) {
      fwShowRunning = false;
      if (btnFwShow) btnFwShow.classList.remove('active');
      if (fwShowHint) fwShowHint.textContent = FW_SHOW_HINT;
    }
  }
  if (btnFwShow) btnFwShow.addEventListener('click', runFwShow);

  // 拖拽提示样式
  const style = document.createElement('style');
  style.textContent = `body.dragging::after{content:"松开即可载入音频 / 视频 / 歌词";position:fixed;inset:16px;z-index:200;display:grid;place-items:center;border:2px dashed rgba(255,200,90,.6);border-radius:24px;background:rgba(30,2,4,.55);backdrop-filter:blur(4px);color:#ffe9a8;font-size:20px;letter-spacing:3px;pointer-events:none}`;
  document.head.appendChild(style);

  /* ---------- 校准面板：歌词 / 字幕 / 图片 ---------- */
  const PIC_CALIB_KEY = 'ny-pic-calib';
  const picCalib = { video: { zoom: 100, x: 0, y: 0 }, poster: { zoom: 100, x: 0, y: 0 } };
  try {
    const rawPic = JSON.parse(localStorage.getItem(PIC_CALIB_KEY) || '{}');
    if (rawPic && typeof rawPic === 'object') {
      ['video', 'poster'].forEach((k) => {
        if (rawPic[k] && typeof rawPic[k] === 'object') {
          picCalib[k].zoom = clamp(Number(rawPic[k].zoom) || 100, 50, 200);
          picCalib[k].x = clamp(Number(rawPic[k].x) || 0, -50, 50);
          picCalib[k].y = clamp(Number(rawPic[k].y) || 0, -50, 50);
        }
      });
    }
  } catch (e) {}
  let calibImgTarget = 'video';

  function applyPicCalib() {
    const vp = $('videoPlayer');
    if (vp) {
      vp.style.setProperty('--pic-zoom', (picCalib.video.zoom / 100).toFixed(3));
      vp.style.setProperty('--pic-x', picCalib.video.x + '%');
      vp.style.setProperty('--pic-y', picCalib.video.y + '%');
    }
    const poster = $('poster');
    if (poster) {
      poster.style.setProperty('--poster-zoom', (picCalib.poster.zoom / 100).toFixed(3));
      poster.style.setProperty('--poster-x', picCalib.poster.x + '%');
      poster.style.setProperty('--poster-y', picCalib.poster.y + '%');
    }
  }

  function savePicCalib() {
    try { localStorage.setItem(PIC_CALIB_KEY, JSON.stringify(picCalib)); } catch (e) {}
  }

  function updatePicUI() {
    const c = picCalib[calibImgTarget];
    const sel = $('calibImgTarget');
    if (sel) sel.value = calibImgTarget;
    const z = $('calibImgZoom'), x = $('calibImgX'), y = $('calibImgY');
    if (z) z.value = c.zoom;
    if (x) x.value = c.x;
    if (y) y.value = c.y;
    const zv = $('calibImgZoomVal'), xv = $('calibImgXVal'), yv = $('calibImgYVal');
    if (zv) zv.textContent = c.zoom + '%';
    if (xv) xv.textContent = c.x + '%';
    if (yv) yv.textContent = c.y + '%';
  }

  function setPicCalib(target, key, value) {
    if (!picCalib[target]) return;
    const lim = key === 'zoom' ? [50, 200] : [-50, 50];
    const num = Number(value);
    picCalib[target][key] = clamp(isFinite(num) ? num : 0, lim[0], lim[1]);
    applyPicCalib();
    savePicCalib();
    updatePicUI();
  }

  function switchCalibTab(tab) {
    const m = $('calibModal');
    if (!m) return;
    m.querySelectorAll('.calib-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    m.querySelectorAll('.calib-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === tab));
  }

  function openCalib(tab) {
    const m = $('calibModal');
    if (!m) return;
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
    if (tab) switchCalibTab(tab);
    updateSubtitleUI();
    updateAutoAlignUI();
    updatePicUI();
  }

  function closeCalib() {
    const m = $('calibModal');
    if (!m) return;
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
  }

  (function initCalibUI() {
    const m = $('calibModal');
    if (!m) return;
    const btn = $('btnCalib');
    if (btn) btn.addEventListener('click', () => openCalib());
    const close = $('calibClose');
    if (close) close.addEventListener('click', closeCalib);
    m.addEventListener('click', (e) => { if (e.target === m) closeCalib(); });
    m.querySelectorAll('.calib-tab').forEach((b) => {
      b.addEventListener('click', () => switchCalibTab(b.dataset.tab));
    });

    const subCb = $('calibSubEnabled');
    if (subCb) {
      subCb.checked = subtitleEnabled;
      subCb.addEventListener('change', () => {
        subtitleEnabled = !!subCb.checked;
        try { localStorage.setItem('ny-subtitle-enabled', subtitleEnabled ? '1' : '0'); } catch (e) {}
        updateVideoSubtitle();
      });
    }

    const sel = $('calibImgTarget');
    if (sel) sel.addEventListener('change', () => { calibImgTarget = sel.value === 'poster' ? 'poster' : 'video'; updatePicUI(); });
    const z = $('calibImgZoom'), x = $('calibImgX'), y = $('calibImgY');
    if (z) z.addEventListener('input', () => setPicCalib(calibImgTarget, 'zoom', z.value));
    if (x) x.addEventListener('input', () => setPicCalib(calibImgTarget, 'x', x.value));
    if (y) y.addEventListener('input', () => setPicCalib(calibImgTarget, 'y', y.value));
    const ir = $('calibImgReset');
    if (ir) ir.addEventListener('click', () => {
      picCalib[calibImgTarget] = { zoom: 100, x: 0, y: 0 };
      applyPicCalib();
      savePicCalib();
      updatePicUI();
    });

    applyPicCalib();
    updatePicUI();
    updateSubtitleUI();
  })();

  /* 调试接口：背景乐状态（供自动化测试用） */
  window.__fw = fw;
  window.__fwBeat = () => fw.getBeatState();
  window.__lyrics = lyricsView;
  window.__bgFx = bgFx;
  window.__wall = bgFx;
  window.__videoEl = videoEl;
  window.__fwShow = () => runFwShow();
  window.__bgmState = () => (bgm ? bgm.playing : null);
  window.__mediaBgm = () => ({ mode: state.mode, source: state.source, auto: bgmAutoPaused });
  window.__ppAudio = () => ({ paused: audioEl.paused, currentTime: audioEl.currentTime, duration: audioEl.duration, src: audioEl.src, mode: state.mode, source: state.source, videoPaused: videoEl.paused });
  window.__ppAudioEl = audioEl;
  window.__autoAlign = () => Object.assign({}, autoAlign, { offsetMs: lyricOffsetMs });

  /* ---------- 播放器 / 歌词面板：动态配色（紫 → 玫红 → 橙 → 青 轮转，跟着节拍呼吸） ---------- */
  (function startThemeTicker() {
    const root = document.documentElement;
    let lastBeat = -1;
    let pulse = 0;
    let last = 0;
    setInterval(() => {
      const now = performance.now();
      if (now - last < 210) return;
      last = now;
      const t = now / 1000;
      // 青蓝 205° → 紫 270° → 玫红 335° 来回流动，辅色在蓝紫和青蓝之间呼应（不经过土黄/草绿）
      const sway = 0.5 - 0.5 * Math.cos(t * 0.34);
      const h1 = 205 + sway * 130;
      const h2 = (h1 + 26 + Math.sin(t * 0.6) * 10 + 360) % 360;
      const h3 = 190 + (1 - sway) * 112;
      let beat = null;
      try { beat = window.__fwBeat ? window.__fwBeat() : null; } catch (e) {}
      if (beat && beat.active) {
        if (beat.beatCount !== lastBeat) {
          lastBeat = beat.beatCount;
          pulse = 0.6 + (beat.strength || 0) * 0.4;
        } else {
          pulse *= 0.82;
        }
      } else {
        pulse *= 0.7;
      }
      if (pulse < 0.02) pulse = 0;
      root.style.setProperty('--pp-h1', h1.toFixed(1));
      root.style.setProperty('--pp-h2', h2.toFixed(1));
      root.style.setProperty('--pp-h3', h3.toFixed(1));
      root.style.setProperty('--pp-pulse', pulse.toFixed(2));
    }, 250);
  })();
})();
