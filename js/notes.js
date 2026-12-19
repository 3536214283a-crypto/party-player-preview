/* ============ v4.0 浮动音符（跟随节拍与能量） ============ */
(function () {
  if (window.MusicNotes) return;
  const COLORS = ['#ffd76a', '#ffe9a8', '#ffb347', '#ff8a4c', '#fff3d0', '#ffc2d4', '#a8e6ff'];
  const NOTE_GLYPHS = ['♪', '♫', '♬', '♩', '♭', '♮'];
  const SPARK_GLYPHS = ['✦', '✧'];

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];

  class MusicNotes {
    constructor() {
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'music-notes-canvas';
      this.canvas.setAttribute('aria-hidden', 'true');
      document.body.appendChild(this.canvas);
      this.ctx = this.canvas.getContext('2d');
      this.dpr = 1;
      this.w = 0;
      this.h = 0;
      this.notes = [];
      this.sprites = new Map();
      this.lastBeat = -1;
      this.lastSpawn = 0;
      this.lastNow = 0;
      this.active = false;
      this.energy = 0;
      this.bass = 0;
      this.pulse = 1;
      this.visible = true;
      this.raf = 0;
      this.reduced = false;
      this._drawn = false;
      try {
        this.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      } catch (_) {}
      this._onResize = () => this.resize();
      window.addEventListener('resize', this._onResize);
      document.addEventListener('visibilitychange', () => {
        this.visible = !document.hidden;
        if (this.visible) {
          this.lastNow = 0;
          if (this._shouldRun()) this._start();
        } else {
          this._stop();
        }
      });
      // 只在音乐模式下运行 rAF：切到其他模式后等已有音符飘完就停掉，切回音乐再启动
      try {
        if (window.MutationObserver) {
          this._mo = new MutationObserver(() => {
            if (this._modeOf() === 'music') {
              this._start();
            } else if (!this.notes.length) {
              this._stop();
            }
          });
          this._mo.observe(document.body, { attributes: true, attributeFilter: ['data-mode'] });
        }
      } catch (_) {}
      this.resize();
      if (!this.reduced && this._shouldRun()) this._start();
    }

    _modeOf() {
      return document.body && document.body.dataset ? document.body.dataset.mode : '';
    }
    _shouldRun() {
      return !this.reduced && this.visible && (this._modeOf() === 'music' || this.notes.length > 0);
    }

    resize() {
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 720;
      const scale = Math.min(1.5, window.devicePixelRatio || 1, 1600 / Math.max(1, w), 900 / Math.max(1, h));
      this.dpr = Math.max(0.5, scale);
      this.w = w;
      this.h = h;
      const cw = Math.round(w * this.dpr);
      const ch = Math.round(h * this.dpr);
      if (this.canvas.width !== cw) this.canvas.width = cw;
      if (this.canvas.height !== ch) this.canvas.height = ch;
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    _sprite(glyph, color, size) {
      const key = glyph + '|' + color + '|' + size;
      let sp = this.sprites.get(key);
      if (sp) return sp;
      const pad = Math.ceil(size * 0.85);
      const box = Math.ceil(size + pad * 2);
      const c = document.createElement('canvas');
      c.width = Math.ceil(box * 2);
      c.height = Math.ceil(box * 2);
      const g = c.getContext('2d');
      g.scale(2, 2);
      g.font = '700 ' + size + 'px "Segoe UI Symbol", "Apple Symbols", "Noto Sans Symbols 2", "Noto Sans CJK SC", "PingFang SC", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = color;
      g.shadowBlur = size * 0.55;
      g.fillStyle = color;
      g.fillText(glyph, box / 2, box / 2 + size * 0.04);
      g.shadowBlur = size * 0.18;
      g.fillStyle = 'rgba(255,255,255,.72)';
      g.fillText(glyph, box / 2, box / 2 + size * 0.04);
      sp = { canvas: c, half: box / 2, size };
      this.sprites.set(key, sp);
      return sp;
    }

    spawn(n, opts) {
      opts = opts || {};
      const spark = !!opts.spark;
      if (this.notes.length > 70) return;
      const w = this.w, h = this.h;
      for (let i = 0; i < n; i++) {
        const glyph = spark ? pick(SPARK_GLYPHS) : pick(NOTE_GLYPHS);
        const color = pick(COLORS);
        const size = spark ? rand(11, 19) : rand(19, 36) * (opts.boost || 1);
        const sprite = this._sprite(glyph, color, Math.round(size));
        const baseX = rand(w * 0.03, w * 0.97);
        const life = spark ? rand(1.4, 2.8) : rand(4.8, 8.8);
        this.notes.push({
          sprite,
          x: baseX,
          y: opts.y != null ? opts.y : rand(h * 0.78, h * 1.02),
          vy: spark ? rand(16, 34) : rand(40, 92) * (0.8 + (this.energy || 0) * 0.45),
          sway: spark ? rand(4, 12) : rand(14, 42),
          swaySpeed: rand(0.55, 1.45),
          phase: rand(0, Math.PI * 2),
          rot: rand(-0.32, 0.32),
          spin: rand(-0.28, 0.28),
          age: 0,
          life,
          alpha: spark ? rand(0.55, 0.95) : rand(0.5, 0.92),
          pulse: Math.random() < 0.35 ? rand(0.04, 0.12) : 0,
        });
      }
    }

    _start() {
      if (this.raf || this.reduced || !this._shouldRun()) return;
      this.raf = requestAnimationFrame((t) => this.tick(t));
    }
    _stop() {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
    }

    tick(now) {
      this.raf = requestAnimationFrame((t) => this.tick(t));
      const ctx = this.ctx;
      if (!ctx) return;
      const mode = this._modeOf();
      if (mode !== 'music' && this.notes.length === 0) {
        if (this._drawn) {
          ctx.clearRect(0, 0, this.w, this.h);
          this._drawn = false;
        }
        this._stop();
        return;
      }
      let dt = this.lastNow ? (now - this.lastNow) / 1000 : 0.016;
      this.lastNow = now;
      if (dt > 0.06) dt = 0.06;
      if (dt <= 0) dt = 0.016;

      let st = null;
      if (mode === 'music') {
        try { st = window.__fwBeat ? window.__fwBeat() : null; } catch (_) {}
      }
      const active = !!(st && st.active);
      this.active = active;
      this.energy = st ? (st.energy || 0) : 0;
      this.bass = st ? (st.bass || 0) : 0;
      const targetPulse = 1 + Math.min(0.18, (this.bass || 0) * 0.22 + (st && st.pulse ? st.pulse * 0.25 : 0));
      this.pulse += (targetPulse - this.pulse) * Math.min(1, dt * 9);

      if (mode === 'music' && active) {
        const beatCount = st && typeof st.beatCount === 'number' ? st.beatCount : 0;
        if (beatCount !== this.lastBeat) {
          const first = this.lastBeat < 0;
          this.lastBeat = beatCount;
          if (!first && beatCount > 0) {
            const strength = st && typeof st.strength === 'number' ? st.strength : 0.6;
            const n = 1 + Math.round((strength || 0.6) * 2.1);
            this.spawn(n, { boost: 1 + (strength || 0) * 0.22 });
            if ((this.bass || 0) > 0.42 || strength > 0.88) this.spawn(2 + ((Math.random() * 2) | 0), { spark: true, y: rand(this.h * 0.45, this.h * 0.95) });
          }
        }
        const gap = 560 - Math.min(200, (this.energy || 0) * 260);
        if (now - this.lastSpawn > gap) {
          this.lastSpawn = now;
          this.spawn(1 + ((Math.random() * 2) | 0), {});
        }
      } else if (mode !== 'music') {
        this.lastBeat = -1;
      }

      if (this._drawn) ctx.clearRect(0, 0, this.w, this.h);
      this._drawn = false;
      if (!this.notes.length) return;
      this._drawn = true;
      ctx.globalCompositeOperation = 'screen';
      const arr = this.notes;
      for (let i = arr.length - 1; i >= 0; i--) {
        const n = arr[i];
        n.age += dt;
        if (n.age >= n.life || n.y < -90) {
          arr.splice(i, 1);
          continue;
        }
        const k = n.age / n.life;
        const fadeIn = Math.min(1, n.age / 0.45);
        const fadeOut = k > 0.68 ? 1 - (k - 0.68) / 0.32 : 1;
        const alpha = Math.max(0, n.alpha * fadeIn * fadeOut);
        const x = n.x + Math.sin(n.phase + n.age * n.swaySpeed) * n.sway;
        const y = n.y - n.vy * n.age - (this.active ? Math.min(30, this.energy * 44) * k : 0);
        const rot = n.rot + Math.sin(n.phase + n.age * n.swaySpeed * 0.7) * 0.3 + n.spin * Math.sin(n.age * 0.7);
        const scale = (0.82 + 0.18 * fadeIn) * (1 + n.pulse * Math.sin(n.age * 3.1)) * this.pulse;
        const sp = n.sprite;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.scale(scale, scale);
        ctx.drawImage(sp.canvas, -sp.half, -sp.half, sp.half * 2, sp.half * 2);
        ctx.restore();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function boot() {
    if (!document.body) return;
    try {
      window.__notes = new MusicNotes();
    } catch (err) {
      if (window.console && console.warn) console.warn('[MusicNotes] init failed', err);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.MusicNotes = MusicNotes;
})();
