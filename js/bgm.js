/* ============ 内置年味 BGM：Web Audio 实时合成的喜庆锣鼓 ============ */
(function () {
  const BASE = { '1': 60, '2': 62, '3': 64, '4': 65, '5': 67, '6': 69, '7': 71 };

  function midiFromToken(tok) {
    if (!tok || tok === '-' || tok === '0') return null;
    let oct = 0;
    if (tok.endsWith("'")) { oct = 12; tok = tok.slice(0, -1); }
    else if (tok.endsWith(',')) { oct = -12; tok = tok.slice(0, -1); }
    const base = BASE[tok[0]];
    return base == null ? null : base + oct;
  }

  // 简谱：每小节 8 个 token = 4 拍（半拍一 token），'-' 为延长，'|' 为小节线
  const STYLES = {
    festive: {
      bpm: 132,
      score: `
    5' 3' 2' 3'  5' 3' 5' -  |  2' 1' 6 1'  2' - - -  |
    3' 5' 6' 5'  3' 2' 1' 2'  |  3' - 2' -  1' - - -  |
    6' 5' 3' 5'  6' - 5' -    |  3' 2' 1' 6  1' - - -  |
    2' 3' 5' 6'  5' 3' 2' 3'  |  1' - 6 -    5 - - -   |
      `
    },
    chinax: {
      bpm: 128,
      score: `
    3' 5' 6' 5'  3' 2' 1' 2'  |  5' 6' 1' 6'  5' 3' 2' -  |
    1' 2' 3' 5'  6' 5' 3' 2'  |  1' - 6 -  5 - - -  |
    3' 5' 6' 1'  2' 1' 6 5    |  3' 5' 3' 2'  1' - - -  |
    6' 5' 3' 5'  6' 1' 2' 3'  |  5' - 3' -  2' - 1' -  |
      `
    }
  };

  function parseScore(src) {
    const tokens = src.replace(/\n/g, ' ').split(/\s+/).filter(Boolean);
    const notes = [];
    let beat = 0;
    for (const t of tokens) {
      if (t === '|') { beat = Math.ceil(beat / 4) * 4; continue; }
      if (t === '-' || t === '0') {
        if (notes.length) notes[notes.length - 1].dur += 0.5;
        beat += 0.5;
        continue;
      }
      const midi = midiFromToken(t);
      if (midi != null) notes.push({ midi, start: beat, dur: 0.5 });
      beat += 0.5;
    }
    return { notes, totalBeats: Math.max(beat, 32) };
  }

  class FestiveBGM {
    constructor(ctx, dest, style = 'festive') {
      this.ctx = ctx;
      // 单独一路输出增益：stop() 时快速淡出，已经排好的音符不会继续响在新音乐上
      this.out = ctx.createGain();
      this.out.connect(dest);
      this.dest = this.out;
      this.playing = false;
      this.timer = null;
      this.style = STYLES[style] ? style : 'festive';
      const cfg = STYLES[this.style];
      this.bpm = cfg.bpm;
      this.beatDur = 60 / this.bpm;
      const parsed = parseScore(cfg.score);
      this.notes = parsed.notes;
      this.loopBeats = Math.ceil(parsed.totalBeats / 4) * 4;
      this.byBeat = new Map();
      for (const n of this.notes) {
        const k = n.start % this.loopBeats;
        if (!this.byBeat.has(k)) this.byBeat.set(k, []);
        this.byBeat.get(k).push(n);
      }
      this.noise = this._makeNoise();
      this.schedBeat = 0;
      this.startAt = 0;
    }

    _makeNoise() {
      const len = this.ctx.sampleRate * 1.2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return buf;
    }

    _tone(time, midi, dur, opts = {}) {
      const { type = 'sawtooth', vol = 0.13, filter = 2800, detune = 0 } = opts;
      const ctx = this.ctx;
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const g = ctx.createGain();
      const a = 0.006;
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(vol, time + a);
      g.gain.exponentialRampToValueAtTime(vol * 0.55, time + a + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(dur, 0.12));
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = filter;
      lp.Q.value = 0.7;
      osc.connect(lp).connect(g).connect(this.dest);
      osc.start(time);
      osc.stop(time + dur + 0.12);
    }

    _gong(time, vol = 0.16) {
      const ctx = this.ctx;
      const base = [98, 147, 196, 294, 441];
      for (let i = 0; i < base.length; i++) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = base[i] * (1 + (Math.random() - .5) * 0.01);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, time);
        g.gain.linearRampToValueAtTime(vol / (i + 1.4), time + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, time + 1.6 - i * 0.2);
        osc.connect(g).connect(this.dest);
        osc.start(time);
        osc.stop(time + 1.8);
      }
    }

    _drum(time, vol = 0.3, pitch = 130) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(pitch, time);
      osc.frequency.exponentialRampToValueAtTime(48, time + 0.14);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, time);
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.2);
      osc.connect(g).connect(this.dest);
      osc.start(time);
      osc.stop(time + 0.25);
    }

    _noiseHit(time, dur, vol, freq, type = 'highpass') {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const bp = ctx.createBiquadFilter();
      bp.type = type;
      bp.frequency.value = freq;
      bp.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, time);
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
      src.connect(bp).connect(g).connect(this.dest);
      src.start(time);
      src.stop(time + dur + 0.02);
    }

    _scheduleBeat(b, time) {
      if (this.style === 'chinax') return this._scheduleChinaX(b, time);
      const notes = this.byBeat.get(b);
      if (notes) {
        for (const n of notes) {
          this._tone(time, n.midi, Math.max(0.14, n.dur * this.beatDur * 0.95), { type: 'sawtooth', vol: 0.1, filter: 3200 });
          this._tone(time, n.midi + 12, Math.max(0.12, n.dur * this.beatDur * 0.8), { type: 'square', vol: 0.028, filter: 5200, detune: 6 });
        }
      }
      const bar = b % 4;
      if (bar === 0) {
        this._gong(time, 0.15);
        this._drum(time, 0.34, 120);
        this._tone(time, 48, 0.35, { type: 'triangle', vol: 0.1, filter: 700 });
      } else if (bar === 2) {
        this._drum(time, 0.26, 150);
        this._noiseHit(time, 0.16, 0.05, 5200);
      } else {
        this._drum(time, 0.14, 170);
      }
      if (bar === 3) this._noiseHit(time, 0.1, 0.035, 7200);
    }

    _scheduleChinaX(b, time) {
      const notes = this.byBeat.get(b);
      const beatInBar = b % 4;
      const barIdx = Math.floor(b / 4) % 4;
      // 主旋律：明亮的电子音色
      if (notes) {
        for (const n of notes) {
          this._tone(time, n.midi, Math.max(0.16, n.dur * this.beatDur * 0.9), { type: 'square', vol: 0.075, filter: 4600 });
          this._tone(time, n.midi + 12, Math.max(0.1, n.dur * this.beatDur * 0.6), { type: 'sine', vol: 0.05, filter: 6000, detune: 4 });
        }
      }
      // 电子鼓：kick 每拍，snare 2/4 拍，hihat 八分
      this._drum(time, beatInBar % 2 === 0 ? 0.4 : 0.28, 55);
      if (beatInBar === 1 || beatInBar === 3) this._noiseHit(time, 0.12, 0.07, 2200, 'bandpass');
      this._noiseHit(time, 0.03, 0.02, 9000);
      // 贝斯：根音长音
      if (beatInBar === 0) {
        const root = [48, 45, 43, 41][barIdx];
        this._tone(time, root, this.beatDur * 3.6, { type: 'sawtooth', vol: 0.075, filter: 420 });
      }
      // pad 和声：每两拍换一个
      if (beatInBar === 0 || beatInBar === 2) {
        const chord = [[60, 64, 67], [57, 60, 64], [55, 59, 62], [53, 57, 60]][barIdx];
        for (const m of chord) this._tone(time, m, this.beatDur * 2.4, { type: 'triangle', vol: 0.028, filter: 1800 });
      }
      // 镲片点缀
      if (beatInBar === 0 && barIdx === 0) this._gong(time, 0.06);
    }

    start() {
      if (this.playing) return;
      const ctx = this.ctx;
      if (ctx.state === 'suspended') ctx.resume();
      this.playing = true;
      if (this.out) {
        const g = this.out.gain;
        g.cancelScheduledValues(ctx.currentTime);
        g.setValueAtTime(1, ctx.currentTime);
      }
      this.schedBeat = 0;
      this.startAt = ctx.currentTime + 0.15;
      this.timer = setInterval(() => this._tick(), 25);
    }

    _tick() {
      const now = this.ctx.currentTime;
      const horizon = now + 0.22;
      while (this.startAt + this.schedBeat * this.beatDur < horizon) {
        const b = this.schedBeat % this.loopBeats;
        const t = this.startAt + this.schedBeat * this.beatDur;
        this._scheduleBeat(b, t);
        this.schedBeat++;
        if (this.schedBeat > 1e7) this.schedBeat = 0;
      }
    }

    stop() {
      this.playing = false;
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      // 淡出：合成器一次会提前排 0.2s 的音，长音（pad / 锣）还会拖 1s+，
      // 不淡出的话切歌瞬间会和新音乐叠在一起响
      if (this.out) {
        const t = this.ctx.currentTime;
        const g = this.out.gain;
        try {
          if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
          else g.cancelScheduledValues(t);
          g.setTargetAtTime(0, t, 0.04);
        } catch (e) {}
      }
    }

    get elapsed() {
      if (!this.playing) return 0;
      return Math.max(0, this.ctx.currentTime - this.startAt);
    }
  }

  window.FestiveBGM = FestiveBGM;
})();
