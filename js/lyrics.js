/* ============ 歌词：LRC 解析（逐字标签 / offset）与节拍对齐渲染 ============ */
(function () {
  const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,9}))?\]/g;
  const WORD_SRC = '<(\\d{1,3}):(\\d{1,2})(?:[.:](\\d{1,9}))?>';
  const WORD_TAG = new RegExp(WORD_SRC, 'g');
  const WORD_TEST = new RegExp(WORD_SRC);
  const META_TAG = /^\[(ar|ti|al|by|offset|re|ve|kana|language|length|id|au|lr|tools|#\w+):/i;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  function toSec(min, sec, frac) {
    // 任意小数位都按真实小数解析，不再截断到毫秒（支持 0.01ms 甚至更高精度）
    const fracSec = frac ? parseFloat('0.' + frac) : 0;
    return parseInt(min, 10) * 60 + parseInt(sec, 10) + (isFinite(fracSec) ? fracSec : 0);
  }

  // 行内逐字标签：<mm:ss.xx>字<mm:ss.xx>字
  function parseWords(content) {
    if (!WORD_TEST.test(content)) return null;
    const words = [];
    WORD_TAG.lastIndex = 0;
    let curT = null, last = 0, m;
    while ((m = WORD_TAG.exec(content)) !== null) {
      const txt = content.slice(last, m.index);
      if (txt) words.push({ t: curT, text: txt });
      curT = toSec(m[1], m[2], m[3]);
      last = WORD_TAG.lastIndex;
    }
    const rest = content.slice(last);
    if (rest) words.push({ t: curT, text: rest });
    return words.length ? words : null;
  }

  function parseLRC(text) {
    const src = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    const rawLines = src.split(/\r?\n/);
    // 先找 [offset:xx]（毫秒；正值整体提前，负值延后）
    let offset = 0;
    for (const raw of rawLines) {
      const s = raw.trim();
      if (!s) continue;
      const om = s.match(/^\[offset:\s*([+-]?\d+(?:\.\d+)?)\s*\]$/i);
      if (om) offset = (parseFloat(om[1]) || 0) / 1000;
    }

    const lines = [];
    const plain = [];
    let hasTime = false;

    for (const raw of rawLines) {
      const line = raw.trim();
      if (!line) continue;
      if (META_TAG.test(line)) continue;

      const times = [];
      TIME_TAG.lastIndex = 0;
      let m;
      while ((m = TIME_TAG.exec(line)) !== null) times.push(toSec(m[1], m[2], m[3]));
      let content = line.replace(TIME_TAG, '').trim();
      let words = parseWords(content);
      if (words) {
        while (words.length && !words[0].text.trim()) words.shift();
        if (words.length) {
          words[0].text = words[0].text.replace(/^\s+/, '');
          words[words.length - 1].text = words[words.length - 1].text.replace(/\s+$/, '');
        }
        words = words.filter((w) => w.text);
        content = words.map((w) => w.text).join('');
        if (!words.length) words = null;
      }

      if (times.length) {
        hasTime = true;
        for (const rawT of times) {
          const t = Math.max(0, rawT - offset);
          let w2;
          if (words) {
            w2 = words.map((w) => ({
              t: Math.max(0, (w.t == null ? rawT : w.t) - offset),
              text: w.text
            }));
          }
          lines.push({ time: t, text: content, words: w2 });
        }
      } else if (content) {
        plain.push(content);
      }
    }

    if (hasTime) {
      lines.sort((a, b) => a.time - b.time);
      return { timed: true, lines };
    }
    return { timed: false, lines: plain.map((text, i) => ({ time: i, text })) };
  }

  class LyricsView {
    constructor(trackEl, viewportEl) {
      this.track = trackEl;
      this.viewport = viewportEl;
      this.lines = [];
      this.timed = false;
      this.duration = 0;
      this.current = -1;
      this.nodes = [];
      this.offset = 0;
      this._pKey = '';
      this._activeKey = '';
      this._plans = [];
      this._groupFrom = [];
      this._groupTo = [];
      this._lastTime = null;
      // 节拍网格（由 app 把烟花的鼓点喂进来）
      this.beats = [];
      this.beatAnchor = null;
      this.beatInterval = null;
      this.bpm = 0;
      this._lastBeatT = null;
    }

    clear() {
      this.track.innerHTML = '';
      this.lines = [];
      this.nodes = [];
      this.current = -1;
      this._pKey = '';
      this._activeKey = '';
      this._plans = [];
      this._groupFrom = [];
      this._groupTo = [];
      this._lastTime = null;
      this.beats = [];
      this.beatAnchor = null;
      this.beatInterval = null;
      this.bpm = 0;
      this._lastBeatT = null;
      this.track.style.transform = 'translateY(0)';
    }

    setPoem(list) {
      this.clear();
      this.timed = false;
      this.lines = list.map((text) => ({ time: 0, text }));
      this._build();
    }

    setLines(lines, timed, duration) {
      this.clear();
      this.lines = lines;
      this.timed = !!timed;
      this.duration = duration || 0;
      this._build();
    }

    setDuration(d) {
      this.duration = d || 0;
    }

    onSeek() {
      // 手动拖动进度：清掉旧节拍锚点，下一帧按新位置重排当前行
      this.beats = [];
      this.beatAnchor = null;
      this._lastBeatT = null;
      this._lastTime = null;
      this._activeKey = '';
    }

    onBeat(t, info) {
      if (!isFinite(t) || t < 0) return;
      if (this._lastBeatT != null && t < this._lastBeatT - 0.25) this.beats = [];
      this._lastBeatT = t;
      const infoBpm = info && Number(info.bpm);
      if (infoBpm >= 45 && infoBpm <= 220) this.bpm = infoBpm;
      this.beatAnchor = t;
      this.beats.push(t);
      if (this.beats.length > 12) this.beats.shift();
      // 用媒体时间轴上的真实拍间隔中位数（比检测器 bpm 更贴近这首歌）
      if (this.beats.length >= 3) {
        const diffs = [];
        for (let i = 1; i < this.beats.length; i++) {
          const d = this.beats[i] - this.beats[i - 1];
          if (d >= 0.2 && d <= 1.6) diffs.push(d);
        }
        if (diffs.length >= 2) {
          diffs.sort((a, b) => a - b);
          const med = diffs[Math.floor(diffs.length / 2)];
          if (med >= 0.24 && med <= 1.5) this.beatInterval = med;
        }
      } else if (this.bpm) {
        this.beatInterval = 60 / this.bpm;
      }
    }

    _build() {
      this.track.innerHTML = '';
      this.nodes = [];
      this._activeKey = '';
      this._plans = [];
      const frag = document.createDocumentFragment();
      this.lines.forEach((l, i) => {
        // 逐字切分：中文一字一块，英文/数字按整词切
        const text = l.text || '♪';
        const chunks = text.match(/[A-Za-z0-9'’]+|\s+|[\s\S]/gu) || [text];
        l.__chunkStarts = this._chunkStartsFor(l, text, chunks, i);
        const div = document.createElement('div');
        div.className = 'lyric-line';
        div.dataset.idx = String(i);
        chunks.forEach((ch, ci) => {
          const sp = document.createElement('span');
          sp.className = 'lc' + (/^\s+$/.test(ch) ? ' lc-sp' : '');
          sp.textContent = ch;
          sp.style.setProperty('--i', String(ci));
          sp.style.setProperty('--f', '100%');
          div.appendChild(sp);
        });
        div.style.setProperty('--n', String(chunks.length));
        frag.appendChild(div);
        this.nodes.push(div);
      });
      this._buildGroups();
      this._pKey = '';
      this.track.appendChild(frag);
      this.current = -1;
      this._center(0, true);
    }

  _lineEndAt(idx) {
    const l = this.lines[idx];
    if (!l) return 0;
    const start = l.time;
    let next = 0;
    for (let j = idx + 1; j < this.lines.length; j++) {
      if (this.lines[j].time > start + 0.00001) { next = this.lines[j].time; break; }
    }
    if (l.__autoEnd > start + 0.05 && (!next || l.__autoEnd < next)) return l.__autoEnd;
    if (next) return next;
    if (this.duration > start && this.duration - start <= 12) return this.duration;
    return start + 4;
  }

    // 把逐字标签时间换算成每个 chunk 的起始时间（与 spans 一一对应）
  _chunkStartsFor(line, text, chunks, idx) {
    if (line && Array.isArray(line.__autoChunkStarts) && line.__autoChunkStarts.length === chunks.length) {
      return line.__autoChunkStarts.slice();
    }
    const words = line && line.words;
      if (!words || !words.length || !this.timed) return null;
      const chars = Array.from(text);
      const cpStarts = [];
      let ci = 0;
      for (const ch of chunks) { cpStarts.push(ci); ci += Array.from(ch).length; }
      const wordCp = words.map((w) => Array.from(w.text || ''));
      let total = 0;
      for (const a of wordCp) total += a.length;
      if (total !== chars.length) return null;
      const start = line.time;
      const end = this._lineEndAt(idx);
      const charTimes = new Array(chars.length);
      let pos = 0;
      for (let wi = 0; wi < words.length; wi++) {
        const L = wordCp[wi].length;
        if (!L) continue;
        const t0 = words[wi].t != null ? words[wi].t : start;
        let j = wi + 1;
        while (j < words.length && words[j].t <= t0 + 0.0005) j++;
        let t1 = j < words.length ? words[j].t : (end > t0 ? end : t0 + Math.max(0.25, 0.12 * L));
        if (!(t1 > t0)) t1 = t0 + 0.12 * L;
        if (t1 > end && end > t0) t1 = end;
        for (let k = 0; k < L; k++) charTimes[pos + k] = t0 + (t1 - t0) * (k / L);
        pos += L;
      }
      return cpStarts.map((i) => Math.max(0, charTimes[i] == null ? start : charTimes[i]));
    }

    _buildGroups() {
      const n = this.lines.length;
      this._groupFrom = new Array(n);
      this._groupTo = new Array(n);
      if (!this.timed) {
        for (let i = 0; i < n; i++) { this._groupFrom[i] = i; this._groupTo[i] = i; }
        return;
      }
      let i = 0;
      while (i < n) {
        let j = i + 1;
        while (j < n && Math.abs(this.lines[j].time - this.lines[i].time) < 0.00001) j++;
        for (let k = i; k < j; k++) { this._groupFrom[k] = i; this._groupTo[k] = j - 1; }
        i = j;
      }
    }

    _center(index, instant) {
      const node = this.nodes[index];
      if (!node) return;
      const vh = this.viewport.clientHeight;
      const target = node.offsetTop + node.offsetHeight / 2 - vh / 2;
      this.offset = target;
      this.track.style.transition = instant ? 'none' : '';
      this.track.style.transform = `translateY(${-target}px)`;
    }

    _softSeek() {
      this.beats = [];
      this.beatAnchor = null;
      this.beatInterval = null;
      this.bpm = 0;
      this._lastBeatT = null;
      this._activeKey = '';
    }

    setTime(t) {
      if (!this.lines.length || !isFinite(t)) return;
      if (!this.timed) {
        if (this.duration > 0) {
          const slice = this.duration / this.lines.length;
          const idx = Math.min(this.lines.length - 1, Math.max(0, Math.floor(t / slice)));
          this._activate(idx);
          this._progress(idx, clamp01((t - idx * slice) / slice));
        }
        return;
      }
      if (this._lastTime != null) {
        const d = t - this._lastTime;
        if (d < -0.35 || d > 1.5) this._softSeek();
      }
      this._lastTime = t;
      let idx = -1;
      for (let i = 0; i < this.lines.length; i++) {
        if (t + 0.00001 >= this.lines[i].time) idx = i;
        else break;
      }
      if (idx < 0) {
        if (this._activeKey !== 'none') {
          this._activeKey = 'none';
          this.current = -1;
          this._plans = [];
          this.nodes.forEach((n) => n.classList.remove('active', 'near'));
        }
        return;
      }
      const from = this._groupFrom[idx], to = this._groupTo[idx];
      const start = this.lines[from].time;
      let end = to + 1 < this.lines.length ? this.lines[to + 1].time : 0;
      if (!(end > start)) end = (this.duration > start && this.duration - start <= 12) ? this.duration : start + 4;
      const ae = this.lines[to] && this.lines[to].__autoEnd;
      if (ae > start + 0.05 && ae < end) end = ae;
      const key = from + ':' + to;
      if (key !== this._activeKey) this._activateTimed(from, to, idx, start, end);
      this._progressTimed(t);
    }

    _activateTimed(from, to, idx, start, end) {
      this._activeKey = from + ':' + to;
      this.current = idx;
      this._pKey = '';
      this._plans = [];
      for (let i = 0; i < this.nodes.length; i++) {
        const n = this.nodes[i];
        n.classList.toggle('active', i >= from && i <= to);
        n.classList.toggle('near', i === from - 1 || i === to + 1);
      }
      for (let i = from; i <= to; i++) {
        const node = this.nodes[i];
        node.style.setProperty('--p', '0%');
        const spans = Array.from(node.children);
        for (const sp of spans) sp.style.setProperty('--f', '0%');
        const starts = this._planStarts(i, start, end, spans.length);
        this._plans.push({
          node, spans, starts,
          lastF: new Array(spans.length).fill(-1),
          lastP: -1
        });
      }
      this._center(Math.round((from + to) / 2), false);
    }

    // 每个字的起止时间：有逐字标签用标签时间，否则均匀铺开并按节拍网格吸附
    _planStarts(idx, start, end, n) {
      const starts = new Array(n + 1);
      starts[0] = start;
      starts[n] = end;
      if (n <= 1) return starts;
      const line = this.lines[idx];
      const cs = line && line.__chunkStarts;
      if (cs && cs.length === n) {
        for (let k = 1; k < n; k++) starts[k] = cs[k];
      } else {
        for (let k = 1; k < n; k++) starts[k] = start + (end - start) * k / n;
        const I = this.beatInterval, A = this.beatAnchor;
        if (I && A != null && I >= 0.24 && I <= 1.6 && end - start > 0.25) {
          const beats = (end - start) / I;
          const sub = Math.max(1, Math.min(4, Math.ceil(n / Math.max(0.5, beats))));
          const step = I / sub;
          if (step >= 0.1) {
            for (let k = 1; k < n; k++) {
              const x = start + (end - start) * k / n;
              const s = A + Math.round((x - A) / step) * step;
              if (Math.abs(s - x) <= step * 0.48) starts[k] = clamp(s, start + 0.02, end - 0.02);
            }
          }
        }
      }
      for (let k = 1; k < n; k++) {
        if (starts[k] <= starts[k - 1] + 0.00001) starts[k] = Math.min(end - 0.00001, starts[k - 1] + 0.00001);
      }
      if (starts[n - 1] >= end) {
        starts[n - 1] = end - 0.00001;
        for (let k = n - 2; k >= 1; k--) {
          if (starts[k] >= starts[k + 1] - 0.00001) starts[k] = Math.max(start + 0.00001, starts[k + 1] - 0.00001);
        }
      }
      starts[n] = end;
      return starts;
    }

    _progressTimed(t) {
      if (!this._plans.length) return;
      for (const plan of this._plans) {
        const { node, spans, starts, lastF } = plan;
        const n = spans.length;
        if (!n) continue;
        const start = starts[0], end = starts[n];
        if (!(end > start)) continue;
        const p = clamp01((t - start) / (end - start));
        const pi = Math.round(p * 500);
        if (pi !== plan.lastP) {
          plan.lastP = pi;
          node.style.setProperty('--p', (p * 100).toFixed(3) + '%');
        }
        for (let k = 0; k < n; k++) {
          const s0 = starts[k], s1 = starts[k + 1];
          let f;
          if (t <= s0) f = 0;
          else if (t >= s1) f = 1;
          else f = s1 > s0 ? (t - s0) / (s1 - s0) : 1;
          if (Math.abs(f - lastF[k]) > 0.0005 || (f === 0 && lastF[k] !== 0) || (f === 1 && lastF[k] !== 1)) {
            lastF[k] = f;
            spans[k].style.setProperty('--f', (f * 100).toFixed(3) + '%');
          }
        }
      }
    }

    _activate(idx) {
      if (idx === this.current) return;
      if (idx >= this.lines.length) idx = this.lines.length - 1;
      this.current = idx;
      this._activeKey = 'untimed:' + idx;
      this._plans = [];
      this._pKey = '';
      this.nodes.forEach((n, i) => {
        const on = i === idx;
        n.classList.toggle('active', on);
        n.classList.toggle('near', Math.abs(i - idx) === 1);
        if (on) {
          n.style.setProperty('--p', '0%');
          const spans = n.children;
          const timed = this.timed || this.duration > 0;
          for (let k = 0; k < spans.length; k++) spans[k].style.setProperty('--f', timed ? '0%' : '100%');
        }
      });
      if (idx >= 0) this._center(idx, false);
    }

    _progress(idx, p) {
      if (idx < 0 || idx >= this.nodes.length) return;
      const key = idx + ':' + Math.round(p * 240);
      if (key === this._pKey) return;
      this._pKey = key;
      const node = this.nodes[idx];
      node.style.setProperty('--p', (p * 100).toFixed(3) + '%');
      const spans = node.children;
      const n = spans.length || 1;
      for (let k = 0; k < n; k++) {
        const f = Math.max(0, Math.min(1, p * n - k));
        spans[k].style.setProperty('--f', (f * 100).toFixed(1) + '%');
      }
    }

    tick(now) {
      // 纯展示模式下的自动滚动
      if (this.timed || !this.lines.length) return;
      const idx = Math.floor(now / 3.2) % this.lines.length;
      this._activate(idx);
    }

    getSyncState() {
      return {
        beatInterval: this.beatInterval,
        beatAnchor: this.beatAnchor,
        bpm: this.bpm,
        activeKey: this._activeKey,
        current: this.current,
        activePlans: this._plans.length
      };
    }
  }

  window.parseLRC = parseLRC;
  window.LyricsView = LyricsView;
})();
