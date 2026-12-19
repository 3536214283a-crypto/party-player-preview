/* 自动歌词对齐 v2：人声起音检测 → 逐行起唱校准 → 逐字起音分配 → 按曲目缓存 */
(function (global) {
  'use strict';

  const TARGET_SR = 8000;
  const FRAME_MS = 5;
  const N_BANDS = 8;
  const BAND_FC = [250, 360, 520, 750, 1080, 1550, 2200, 3100];
  const BAND_Q = 2.2;
  const ENERGY_SCALE = 2000;
  const PEAK_PCT = 0.75;
  const PEAK_MIN = 0.12;
  const PEAK_GAP = 0.060;
  const ONSET_BIAS = 0.009;    // 滤波器起振 + 帧窗口带来的固定滞后（秒）
  const LINE_WIN = 0.26;
  const LINE_SIGMA = 0.10;
  const LINE_MIN_REL = 0.22;
  const MAX_LINE_SHIFT = 0.26;
  const CHAR_SIGMA = 0.13;
  const CHAR_ALPHA = 1.3;
  const CHAR_SKIP = 0.85;
  const MIN_CHAR_GAP = 0.075;
  const CHAR_PRIOR_W = 0.8;
  const CHAR_PRIOR_SIGMA = 0.10;
  const PASS1_WIN = 0.30;
  const PASS1_SIGMA = 0.14;
  const PASS2_WIN = 0.16;
  const PASS2_SIGMA = 0.07;
  const SPACING_SIGMA = 0.18;
  const SKIP_PEN = 1.0;
  const MATCH_ALPHA = 1.6;
  const MAX_CHAR_GAP = 1.35;
  const CHUNK_RE = /[A-Za-z0-9'’]+|\s+|[\s\S]/gu;
  const FILLER_RE = /^[\s\p{P}\p{S}]+$/u;
  const MIN_LINES = 4;

  const CREDIT_WORD_RE = /(作词|作曲|编曲|填词|制作人|制作|混音|母带|录音|配唱|和声|演唱|原唱|发行|专辑|出品|监制|OP|SP|词曲|音乐|伴奏|后期|唢呐|二胡|吉他|钢琴|弦乐|贝斯|鼓手|键盘|笛子|箫|策划|统筹|封面|设计|鸣谢|版权|乐器|原属)/;
  const CREDIT_RE = /^(?:[\u4e00-\u9fa5A-Za-z\s·]{1,12})?(作词|作曲|编曲|填词|制作人|制作|混音|母带|录音|配唱|和声|演唱|原唱|发行|专辑|出品|监制|OP|SP|词曲|音乐|伴奏|后期|唢呐|二胡|吉他|钢琴|弦乐|贝斯|鼓手|键盘|笛子|箫|策划|统筹|封面|设计|鸣谢|版权|乐器|词|曲|唱)[:：\s]/;
  const TITLE_RE = /^[^\-\u2014]{1,24}\s*[\-\u2014]\s*[^\-\u2014]{1,24}$/;

  function isCredit(t) {
    if (CREDIT_RE.test(t)) return true;
    if (/[:：]/.test(t) && CREDIT_WORD_RE.test(t)) return true;
    if (/(版权公司|未经许可|本作品经过)/.test(t)) return true;
    return false;
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function percentile(arr, p) {
    const a = Array.from(arr).sort((x, y) => x - y);
    if (!a.length) return 0;
    const idx = Math.min(a.length - 1, Math.max(0, Math.floor((a.length - 1) * p)));
    return a[idx];
  }

  function usableLines(lines) {
    return (lines || []).filter((l) => {
      if (!l || !isFinite(l.time) || l.time < 0) return false;
      const t = String(l.text || '').trim();
      if (!t) return false;
      if (isCredit(t)) return false;
      if (l.time < 3 && TITLE_RE.test(t)) return false;
      return true;
    });
  }

  function hasWordTags(l) {
    if (!l || !Array.isArray(l.words) || l.words.length < 2) return false;
    let n = 0;
    for (const w of l.words) { if (w && isFinite(w.t) && w.t >= 0 && String(w.text || '').trim()) n++; }
    return n >= 2;
  }

  /* ---------- 解码：任意采样率 → 单声道 8k（线性下采样足够起音检测） ---------- */
  function decodeArrayBuffer(ab, ctx) {
    const AC = global.AudioContext || global.webkitAudioContext;
    const OC = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    let c = ctx || new AC();
    // 用 8k 单声道离线上下文解码：浏览器原生完成重采样与混单，省掉整曲 JS 循环
    if (OC) { try { c = new OC(1, 1, TARGET_SR); } catch (e) {} }
    const copy = ab.slice(0);
    return new Promise((resolve, reject) => {
      let done = false;
      const ok = (buf) => { if (done) return; done = true; resolve(buf); };
      const bad = (e) => { if (done) return; done = true; reject(e instanceof Error ? e : new Error(String(e || '音频解码失败'))); };
      let p;
      try { p = c.decodeAudioData(copy, ok, bad); } catch (e) { bad(e); return; }
      if (p && typeof p.then === 'function') p.then(ok, (e) => {
        if (done) return;
        if (global.MP4Box && global.AudioDecoder) {
          decodeMp4Aac(ab).then((r) => ok(r), bad);
        } else bad(e);
      });
    });
  }

  async function decodeMp4Aac(ab) {
    if (!global.MP4Box || !global.AudioDecoder) throw new Error('浏览器不支持 AAC 解码');
    const file = global.MP4Box.createFile();
    const samples = [];
    let info = null, track = null;
    await new Promise((resolve, reject) => {
      let done = false;
      const finish = (err) => { if (done) return; done = true; if (err) reject(err); else resolve(); };
      file.onError = (e) => finish(new Error('MP4 解析失败：' + e));
      file.onReady = (i) => {
        try {
          info = i;
          track = i.audioTracks && i.audioTracks[0];
          if (!track) { finish(new Error('没有音频轨')); return; }
          file.setExtractionOptions(track.id, null, { nbSamples: 5000 });
          file.start();
          file.flush();
          finish();
        } catch (e) { finish(e); }
      };
      file.onSamples = (id, user, list) => { for (let i = 0; i < list.length; i++) samples.push(list[i]); };
      try {
        const buf = ab.slice(0);
        buf.fileStart = 0;
        file.appendBuffer(buf);
        file.flush();
      } catch (e) { finish(e); }
    });
    if (!samples.length) throw new Error('没有解码出音频样本');
    let desc;
    try {
      const tr = file.getTrackById(track.id);
      const entry = tr.mdia.minf.stbl.stsd.entries[0];
      desc = entry.esds && entry.esds.esd && entry.esds.esd.descs[0].descs[0].data;
    } catch (e) {}
    const config = {
      codec: track.codec,
      sampleRate: track.audio.sample_rate,
      numberOfChannels: track.audio.channel_count
    };
    if (desc) config.description = desc;
    const chunks = [];
    let frames = 0;
    const decoder = new global.AudioDecoder({
      output: (ad) => {
        try {
          const n = ad.numberOfFrames, ch = ad.numberOfChannels;
          const planes = [];
          for (let c = 0; c < ch; c++) {
            const tmp = new Float32Array(n);
            ad.copyTo(tmp, { planeIndex: c, format: 'f32-planar' });
            planes.push(tmp);
          }
          chunks.push({ planes, n, ch });
          frames += n;
        } finally { ad.close(); }
      },
      error: (e) => { try { decoder.close(); } catch (_) {} }
    });
    decoder.configure(config);
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const ts = Math.round(s.cts / s.timescale * 1e6);
      const dur = Math.round(s.duration / s.timescale * 1e6);
      decoder.decode(new global.EncodedAudioChunk({ type: 'key', timestamp: ts, duration: dur, data: s.data }));
    }
    await decoder.flush();
    decoder.close();
    const sr = track.audio.sample_rate;
    const ch = track.audio.channel_count;
    const out = new Float32Array(frames);
    let off = 0;
    for (const c of chunks) {
      for (let i = 0; i < c.n; i++) {
        let sum = 0;
        for (let k = 0; k < c.ch; k++) sum += c.planes[k][i];
        out[off + i] = sum / c.ch;
      }
      off += c.n;
    }
    return { mono: out.subarray(0, off), sampleRate: sr };
  }

  function toMonoTarget(decoded, targetSr) {
    let src, sr;
    if (decoded && decoded.mono) { src = decoded.mono; sr = decoded.sampleRate; }
    else {
      sr = decoded.sampleRate;
      const ch = decoded.numberOfChannels, len = decoded.length;
      src = new Float32Array(len);
      for (let c = 0; c < ch; c++) {
        const d = decoded.getChannelData(c);
        for (let i = 0; i < len; i++) src[i] += d[i];
      }
      for (let i = 0; i < len; i++) src[i] /= ch;
    }
    if (sr === targetSr) return src;
    const ratio = sr / targetSr;
    const outLen = Math.floor(src.length / ratio);
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const x = i * ratio, i0 = Math.floor(x), f = x - i0;
      const a = src[i0] || 0, b = src[i0 + 1] || a;
      out[i] = a + (b - a) * f;
    }
    return out;
  }

  /* ---------- 8 带滤波器组：逐帧能量 + 谱通量峰值 ---------- */
  function biquads(sr) {
    const out = [];
    for (let k = 0; k < N_BANDS; k++) {
      const w0 = 2 * Math.PI * BAND_FC[k] / sr;
      const c = Math.cos(w0);
      const alpha = Math.sin(w0) / (2 * BAND_Q);
      const a0 = 1 + alpha;
      out.push({ b0: alpha / a0, b2: -alpha / a0, a1: -2 * c / a0, a2: (1 - alpha) / a0 });
    }
    return out;
  }

  function extractPeaks(samples, sr) {
    const hop = Math.max(1, Math.round(sr * FRAME_MS / 1000));
    const nFrames = Math.floor(samples.length / hop);
    const bands = biquads(sr);
    const z1 = new Float32Array(N_BANDS), z2 = new Float32Array(N_BANDS);
    const prevLog = new Float32Array(N_BANDS);
    const flux = new Float32Array(nFrames);
    const eng = new Float32Array(nFrames);
    const b0 = new Float32Array(N_BANDS), b2 = new Float32Array(N_BANDS);
    const a1 = new Float32Array(N_BANDS), a2 = new Float32Array(N_BANDS);
    for (let b = 0; b < N_BANDS; b++) { b0[b] = bands[b].b0; b2[b] = bands[b].b2; a1[b] = bands[b].a1; a2[b] = bands[b].a2; }
    for (let f = 0; f < nFrames; f++) {
      const base = f * hop;
      let fl = 0, es = 0;
      for (let b = 0; b < N_BANDS; b++) {
        let q1 = z1[b], q2 = z2[b];
        const B0 = b0[b], B2 = b2[b], A1 = a1[b], A2 = a2[b];
        let e = 0;
        for (let i = 0; i < hop; i++) {
          const x = samples[base + i];
          const y = B0 * x + q1;
          q1 = -A1 * y + q2;
          q2 = B2 * x - A2 * y;
          e += y * y;
        }
        z1[b] = q1; z2[b] = q2;
        es += e;
        const lg = Math.log1p(e * ENERGY_SCALE);
        if (f > 1) { const d = lg - prevLog[b]; if (d > 0) fl += d; }
        prevLog[b] = lg;
      }
      flux[f] = fl;
      eng[f] = es;
    }
    // 3 帧平滑
    const sm = new Float32Array(nFrames);
    for (let f = 0; f < nFrames; f++) {
      let s = 0, c = 0;
      for (let k = -1; k <= 1; k++) { const j = f + k; if (j >= 0 && j < nFrames) { s += flux[j]; c++; } }
      sm[f] = s / c;
    }
    const th = Math.max(percentile(sm, PEAK_PCT), PEAK_MIN);
    const peaks = [];
    const minGapFrames = Math.max(1, Math.round(PEAK_GAP * sr / hop));
    for (let f = 1; f < nFrames - 1; f++) {
      const s = sm[f];
      if (s < th) continue;
      if (!(s >= sm[f - 1] && s > sm[f + 1])) continue;
      const y0 = sm[f - 1], y1 = s, y2 = sm[f + 1];
      const den = y0 - 2 * y1 + y2;
      const d = Math.abs(den) > 1e-12 ? 0.5 * (y0 - y2) / den : 0;
      const t = (f + 0.5 + clamp(d, -0.5, 0.5)) * hop / sr;
      const last = peaks[peaks.length - 1];
      if (last && f - last.i < minGapFrames) {
        if (s > last.s) { last.i = f; last.s = s; last.t = t; }
        continue;
      }
      peaks.push({ i: f, t, s });
    }
    return { peaks, flux: sm, frameE: eng, frameDur: hop / sr, threshold: th };
  }

  /* ---------- 区间查找 ---------- */
  function lowerBound(peaks, t) {
    let lo = 0, hi = peaks.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (peaks[m].t < t) lo = m + 1; else hi = m; }
    return lo;
  }

  /* ---------- 逐字起音分配（DP） ---------- */
  function chainAssign(aligned, spacing, K, cand, maxS) {
    const C = cand.length, INF = 1e9;
    const dp = new Float64Array((K + 1) * C); dp.fill(INF);
    const par = new Int32Array((K + 1) * C); par.fill(-1);
    let bestCost = SKIP_PEN * K, bestState = -1;
    const gapCost = (gap, dk) => {
      const mu = dk * spacing;
      const z = (gap - mu) / (SPACING_SIGMA * Math.sqrt(dk));
      return Math.min(12, z * z) + (gap < MIN_CHAR_GAP * dk ? 20 : 0);
    };
    for (let k = 1; k <= K; k++) {
      const off = k * C;
      for (let j = 0; j < C; j++) {
        const cj = cand[j];
        const reward = MATCH_ALPHA * (cj.s / maxS);
        const gap0 = cj.t - aligned;
        if (gap0 <= MAX_CHAR_GAP * k) {
          const c0 = gapCost(gap0, k) + SKIP_PEN * (k - 1) - reward;
          if (c0 < dp[off + j]) { dp[off + j] = c0; par[off + j] = -2; }
        }
        for (let k0 = 1; k0 < k; k0++) {
          const dk = k - k0;
          const pOff = k0 * C;
          for (let i = 0; i < j; i++) {
            const base = dp[pOff + i]; if (base >= INF) continue;
            const gap = cj.t - cand[i].t;
            if (gap > MAX_CHAR_GAP * dk) continue;
            const c = base + gapCost(gap, dk) + SKIP_PEN * (dk - 1) - reward;
            if (c < dp[off + j]) { dp[off + j] = c; par[off + j] = pOff + i; }
          }
        }
        const total = dp[off + j] + SKIP_PEN * (K - k);
        if (total < bestCost) { bestCost = total; bestState = off + j; }
      }
    }
    const chosen = new Array(K + 1).fill(-1);
    let st = bestState;
    while (st >= 0) {
      const k = Math.floor(st / C), j = st % C;
      chosen[k] = j;
      const p = par[st];
      if (p === -2) break;
      st = p;
    }
    return { cost: bestCost, chosen };
  }

  function assignCharsAuto(aligned, spTyp, rAvail, m, peaks, lo, hi, maxS, bias) {
    const K = m - 1;
    const times = new Array(m);
    for (let k = 0; k < m; k++) times[k] = aligned + k * spTyp;
    if (K <= 0 || !maxS || hi <= lo) return { times, matched: 0, spacing: spTyp };
    const cand = [];
    for (let idx = lo; idx < hi; idx++) {
      const p = peaks[idx]; const t = p.t - bias;
      if (t <= aligned + 0.04) continue;
      cand.push({ t, s: p.s });
    }
    const C = cand.length;
    if (!C) return { times, matched: 0, spacing: spTyp };
    const maxSp = Math.min(0.58, Math.max(0.24, rAvail * 1.25));
    const minSp = 0.16;
    const candsSp = [];
    for (let sp = minSp; sp <= maxSp + 1e-9; sp += 0.02) candsSp.push(sp);
    if (spTyp >= minSp && spTyp <= maxSp) candsSp.push(spTyp);
    // 去重
    candsSp.sort((x, y) => x - y);
    let best = null, bestTotal = 1e9, bestSp = spTyp;
    for (const sp of candsSp) {
      const res = chainAssign(aligned, sp, K, cand, maxS);
      const prior = CHAR_PRIOR_W * Math.pow((sp - spTyp) / CHAR_PRIOR_SIGMA, 2);
      const total = res.cost + prior;
      if (total < bestTotal) { bestTotal = total; best = res; bestSp = sp; }
    }
    const chosen = best.chosen;
    let matched = 0;
    for (let k = 1; k < m; k++) if (chosen[k] >= 0) { times[k] = cand[chosen[k]].t; matched++; }
    let prev = 0;
    for (let k = 1; k < m; k++) {
      if (chosen[k] >= 0) {
        if (k - prev > 1) {
          const t0 = times[prev], t1 = times[k];
          for (let q = prev + 1; q < k; q++) times[q] = t0 + (t1 - t0) * (q - prev) / (k - prev);
        }
        prev = k;
      }
    }
    if (prev < m - 1) for (let k = prev + 1; k < m; k++) times[k] = times[prev] + (k - prev) * bestSp;
    for (let k = 1; k < m; k++) if (times[k] < times[k - 1] + 0.006) times[k] = times[k - 1] + 0.006;
    return { times, matched, spacing: bestSp };
  }

  /* ---------- 主分析 ---------- */
  async function analyze(samples, sampleRate, lines, onProgress) {
    const sr = sampleRate || TARGET_SR;
    lines = lines || [];
    const n = lines.length;
    const result = {
      version: 6, offsetMs: 0, stdMs: 0, reliable: false, matched: 0, total: 0,
      confidence: 0, peaks: 0, duration: samples.length / sr, mode: 'line+char',
      lineTimes: new Array(n), lineOffsetsMs: new Array(n).fill(0),
      chunkStarts: new Array(n).fill(null), autoEnds: new Array(n).fill(null)
    };
    for (let i = 0; i < n; i++) { const l = lines[i]; result.lineTimes[i] = l && isFinite(l.time) ? +l.time : -1; }
    const entries = []; let wordLocked = 0;
    for (let i = 0; i < n; i++) {
      const l = lines[i]; if (!l || !isFinite(l.time) || l.time < 0) continue;
      const text = String(l.text || '').trim(); if (!text) continue;
      if (isCredit(text)) continue;
      if (l.time < 3 && TITLE_RE.test(text)) continue;
      if (hasWordTags(l)) { wordLocked++; continue; }
      const chunks = text.match(CHUNK_RE) || [text];
      const voiced = []; for (let c = 0; c < chunks.length; c++) if (!FILLER_RE.test(chunks[c])) voiced.push(c);
      entries.push({ i, orig: +l.time, text, chunks, voiced });
    }
    entries.sort((a, b) => a.orig - b.orig || a.i - b.i);
    result.total = entries.length; result.wordLocked = wordLocked;
    if (!entries.length) return result;
    const feat = extractPeaks(samples, sr);
    if (onProgress) onProgress(0.55);
    const peaks = feat.peaks; result.peaks = peaks.length; result._threshold = feat.threshold;
    await new Promise((r) => setTimeout(r, 0));
    // ---- 逐行起唱：以原始 LRC 时间为锚，先宽窗找峰，再按全曲共识精修 ----
    function alignPass(centerShift, win, sig, minRel) {
      const starts = new Array(entries.length); const ds = new Array(entries.length).fill(null);
      let prevA = -1;
      for (let k = 0; k < entries.length; k++) {
        const e = entries[k]; const center = e.orig + centerShift;
        const lo = lowerBound(peaks, center - win), hi = lowerBound(peaks, center + win);
        let best = null, bestScore = 0, maxS = 0;
        for (let idx = lo; idx < hi; idx++) {
          const p = peaks[idx]; const t = p.t - ONSET_BIAS; const dd = t - center;
          if (dd < -win || dd > win) continue;
          if (p.s > maxS) maxS = p.s;
          const sc = p.s * Math.exp(-0.5 * (dd / sig) * (dd / sig));
          if (sc > bestScore) { bestScore = sc; best = p; }
        }
        let t = e.orig;
        if (best && best.s >= maxS * minRel) {
          let d = best.t - ONSET_BIAS - center;
          if (d > win) d = win; if (d < -win) d = -win;
          const cand = center + d;
          if (!(prevA >= 0) || cand > prevA + 0.05) { t = cand; ds[k] = { d: t - e.orig, w: bestScore }; }
        } else if (centerShift) { t = center; }
        starts[k] = t; if (t > prevA) prevA = t;
      }
      return { starts, ds };
    }
    function wMedian(list) {
      const v = list.filter(Boolean).sort((x, y) => x.d - y.d);
      if (!v.length) return { med: 0, std: 0, n: 0 };
      let tw = 0; for (const x of v) tw += x.w; let acc = 0, med = v[0].d;
      for (const x of v) { acc += x.w; if (acc >= tw / 2) { med = x.d; break; } }
      let vr = 0; for (const x of v) vr += x.w * (x.d - med) * (x.d - med);
      return { med, std: Math.sqrt(vr / (tw || 1)), n: v.length };
    }
    const pass1 = alignPass(0, 0.30, 0.14, 0.25);
    const wm1 = wMedian(pass1.ds);
    const pass2 = alignPass(wm1.n >= Math.max(3, Math.ceil(entries.length * 0.4)) ? wm1.med : 0, 0.16, 0.07, 0.30);
    const wm2 = wMedian(pass2.ds);
    let startTimes = pass2.starts, deltas = pass2.ds;
    let med = wm2.n ? wm2.med : wm1.med, std = wm2.n ? wm2.std : wm1.std;
    if (wm2.n < 3) { startTimes = pass1.starts; deltas = pass1.ds; med = wm1.med; std = wm1.std; }
    const validDeltas = deltas.filter(Boolean);
    const matched = validDeltas.length;
    const reliable = matched >= Math.max(3, Math.ceil(entries.length * 0.5)) && std <= 0.16;
    result.matched = matched; result.stdMs = Math.round(std * 100000) / 100;
    result.offsetMs = Math.round(med * 100000) / 100; result.reliable = reliable;
    result.confidence = entries.length ? matched / entries.length : 0;
    result._shift = med;
    if (!reliable) { for (let k = 0; k < entries.length; k++) startTimes[k] = entries[k].orig; }
    if (onProgress) onProgress(0.68);
    // 应用逐行偏移
    const finalTimes = new Array(entries.length);
    for (let k = 0; k < entries.length; k++) {
      const e = entries[k]; finalTimes[k] = startTimes[k];
      result.lineTimes[e.i] = Math.round(finalTimes[k] * 1000000) / 1000000;
      result.lineOffsetsMs[e.i] = Math.round((finalTimes[k] - e.orig) * 100000) / 100;
    }
    // 估计本曲平均每字时长
    const rList = [];
    for (let k = 0; k < entries.length; k++) {
      const e = entries[k]; const m = e.voiced.length; if (m < 2) continue;
      let ns = result.duration > finalTimes[k] + 0.2 ? result.duration : finalTimes[k] + 4;
      for (let j = k + 1; j < entries.length; j++) { if (entries[j].orig > e.orig + 0.001) { ns = finalTimes[j]; break; } }
      const rr = (ns - finalTimes[k]) / m;
      if (rr > 0.08 && rr < 1.4) rList.push(rr);
    }
    const spTyp = clamp(percentile(rList, 0.4) || 0.35, 0.16, 0.55);
    result._spTyp = spTyp;
    // ---- 逐字起音分配（自动节奏网格 DP；失败按 spTyp 均匀） ----
    let charLines = 0, charMatched = 0;
    for (let k = 0; k < entries.length; k++) {
      const e = entries[k]; if (!reliable) break; if (!e.voiced.length) continue;
      const s = finalTimes[k]; let nextStart = result.duration > s + 0.2 ? result.duration : s + 4;
      for (let j = k + 1; j < entries.length; j++) { if (entries[j].orig > e.orig + 0.001) { nextStart = finalTimes[j]; break; } }
      if (!(nextStart > s + 0.12)) nextStart = s + 0.6;
      const m = e.voiced.length; const avail = nextStart - s; const r = avail / m;
      const maxSp = Math.min(0.58, Math.max(0.24, r * 1.25));
      const hor = Math.min(nextStart - 0.02, s + (m - 1) * maxSp + 0.65);
      const loT = s + 0.045, hiT = Math.max(loT, hor);
      const lo = lowerBound(peaks, loT), hi = lowerBound(peaks, hiT + 0.02);
      let maxS = 0; for (let idx = lo; idx < hi; idx++) if (peaks[idx].s > maxS) maxS = peaks[idx].s;
      const asg = assignCharsAuto(s, spTyp, r, m, peaks, lo, hi, maxS, ONSET_BIAS);
      const tvo = asg.times; const spLine = asg.spacing;
      // 行尾：连续唱到下一行；明显间奏则末尾字只保留一拍左右
      const expected = (m - 1) * spLine;
      const tailAllow = Math.max(0.45, spLine * 1.25);
      let end;
      if (avail > expected + tailAllow + 0.25) end = Math.min(nextStart - 0.02, tvo[m - 1] + Math.max(0.35, spLine * 0.95));
      else end = nextStart - 0.02;
      if (!(end > tvo[m - 1] + 0.05)) end = tvo[m - 1] + 0.12;
      if (end > result.duration && result.duration > 0) end = Math.max(tvo[m - 1] + 0.05, result.duration);
      const chunks = e.chunks; const cs = new Array(chunks.length); let vp = 0;
      for (let q = 0; q < chunks.length; q++) if (!FILLER_RE.test(chunks[q])) cs[q] = tvo[vp++];
      let firstV = 0; while (firstV < chunks.length && cs[firstV] == null) firstV++;
      for (let q = 0; q < firstV; q++) cs[q] = s;
      let q = firstV;
      while (q < chunks.length) {
        if (cs[q] != null) { q++; continue; }
        let rr = q; while (rr < chunks.length && cs[rr] == null) rr++;
        const qty = rr - q;
        if (rr < chunks.length) {
          const prevT = cs[q - 1], nextT = cs[rr]; const span = Math.max(0.002, nextT - prevT);
          const tail = Math.min(0.03, Math.max(0.004, span * 0.08));
          for (let z = 0; z < qty; z++) cs[q + z] = nextT - tail + (tail * 0.8 * z / qty);
        } else {
          const prevT = cs[q - 1]; const remain = Math.max(0.02, end - prevT);
          const tail = Math.min(0.04, Math.max(0.01, remain * 0.2));
          for (let z = 0; z < qty; z++) cs[q + z] = end - tail + (tail * 0.8 * z / qty);
        }
        q = rr;
      }
      for (let z = 0; z < cs.length; z++) {
        if (!isFinite(cs[z])) cs[z] = s; if (cs[z] < s - 0.0001) cs[z] = s;
        if (z > 0 && cs[z] < cs[z - 1] + 0.0005) cs[z] = cs[z - 1] + 0.0005;
        if (cs[z] > end - 0.001) cs[z] = Math.max(s, end - 0.001 - (cs.length - 1 - z) * 0.0005);
      }
      for (let z = 1; z < cs.length; z++) if (cs[z] <= cs[z - 1]) cs[z] = cs[z - 1] + 0.0005;
      for (let z = 0; z < cs.length; z++) cs[z] = Math.round(cs[z] * 10000) / 10000;
      result.chunkStarts[e.i] = cs; result.autoEnds[e.i] = Math.round(end * 10000) / 10000;
      charLines++; charMatched += asg.matched;
      if ((k & 15) === 0 && onProgress) onProgress(0.70 + 0.28 * k / entries.length);
    }
    result.charLines = charLines; result.charMatched = charMatched;
    if (onProgress) onProgress(1);
    return result;
  }

  async function decodeSource(source, ctx) {
    let ab = null;
    if (source instanceof ArrayBuffer) ab = source;
    else if (ArrayBuffer.isView(source)) ab = source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
    else if (typeof source === 'string') {
      const r = await fetch(source);
      if (!r.ok) throw new Error('读取媒体失败：' + r.status);
      ab = await r.arrayBuffer();
    }
    if (!ab) throw new Error('没有媒体数据');
    const decoded = await decodeArrayBuffer(ab, ctx);
    return toMonoTarget(decoded, TARGET_SR);
  }

  async function alignMedia(source, lines, opts) {
    opts = opts || {};
    const nowMs = () => (global.performance && global.performance.now ? global.performance.now() : Date.now());
    const t0 = nowMs();
    if (opts.onProgress) opts.onProgress(0.02);
    if (opts.onStage) opts.onStage('decode');
    const samples = await decodeSource(source, opts.ctx);
    const t1 = nowMs();
    if (opts.onProgress) opts.onProgress(0.2);
    if (opts.onStage) opts.onStage('analyze');
    const res = await analyze(samples, TARGET_SR, lines, opts.onProgress);
    res._decodeMs = Math.round(t1 - t0);
    res._analyzeMs = Math.round(nowMs() - t1);
    return res;
  }

  global.AutoLyricSync = {
    alignMedia, analyze, decodeSource, usableLines, extractPeaks,
    _params: { TARGET_SR, ONSET_BIAS, PASS1_WIN, PASS1_SIGMA, PASS2_WIN, PASS2_SIGMA, SPACING_SIGMA, SKIP_PEN, MATCH_ALPHA, MAX_CHAR_GAP, MIN_CHAR_GAP, CHAR_PRIOR_W, CHAR_PRIOR_SIGMA }
  };
})(typeof window !== 'undefined' ? window : globalThis);
