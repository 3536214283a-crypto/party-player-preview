/* ============ 背景粒子 + 动态烟花（音乐卡点升级版） ============ */
(function () {
  let DPR = Math.min(window.devicePixelRatio || 1, 1.5);
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  let MAX_SPARKS = 2200;
  // 烟花造型目录（200+ 种）在调色板之后统一注册，这里不再写死旧列表
  const TEXT_WORDS = ['新年快乐', '2027', '元旦快乐', '❤', '羊年大吉'];
  const SHOW_MS = 50000;

  function fitCanvas(canvas) {
    // body 上有等比 zoom 缩放，fixed 画布会跟着缩；这里换算回缩放前的尺寸，保证铺满整个屏幕
    const z = parseFloat(document.body.style.zoom) || 1;
    const vv = window.visualViewport;
    const vw = (vv && vv.width) || window.innerWidth || 1;
    const vh = (vv && vv.height) || window.innerHeight || 1;
    const w = Math.max(1, vw / z), h = Math.max(1, vh / z);
    canvas.width = Math.floor(w * DPR);
    canvas.height = Math.floor(h * DPR);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    return { w, h, ctx };
  }

  /* ---------------- 背景氛围粒子 · 羊年动态壁纸 ---------------- */
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  }

  // 把 emoji 羊渲染成统一的黄金剪影 + 光晕，跨系统都一样
  function goldSheepSprite(char, baseSize) {
    const ss = 2;
    const pad = Math.round(baseSize * 0.4);
    const total = (baseSize + pad * 2) * ss;
    const tmp = makeCanvas(total, total);
    const t = tmp.getContext('2d');
    t.textAlign = 'center';
    t.textBaseline = 'middle';
    t.font = Math.round(baseSize * ss * 0.86) + 'px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
    t.fillStyle = '#fff';
    t.fillText(char, total / 2, total / 2 + baseSize * ss * 0.03);
    t.globalCompositeOperation = 'source-in';
    const gold = t.createLinearGradient(0, 0, 0, total);
    gold.addColorStop(0, '#fff8dc');
    gold.addColorStop(0.4, '#ffd76a');
    gold.addColorStop(0.75, '#ffb23e');
    gold.addColorStop(1, '#d98212');
    t.fillStyle = gold;
    t.fillRect(0, 0, total, total);
    const spr = makeCanvas(total, total);
    const x = spr.getContext('2d');
    const cx = total / 2, cy = total / 2;
    const halo = x.createRadialGradient(cx, cy, baseSize * ss * 0.1, cx, cy, total * 0.48);
    halo.addColorStop(0, 'rgba(255,205,100,.30)');
    halo.addColorStop(0.45, 'rgba(255,150,50,.11)');
    halo.addColorStop(1, 'rgba(255,150,50,0)');
    x.fillStyle = halo;
    x.beginPath(); x.arc(cx, cy, total * 0.48, 0, Math.PI * 2); x.fill();
    x.strokeStyle = 'rgba(255,225,150,.32)';
    x.lineWidth = ss;
    x.beginPath(); x.arc(cx, cy, baseSize * ss * 0.61, 0, Math.PI * 2); x.stroke();
    x.setLineDash([ss * 2, ss * 7]);
    x.strokeStyle = 'rgba(255,240,190,.28)';
    x.beginPath(); x.arc(cx, cy, baseSize * ss * 0.7, 0, Math.PI * 2); x.stroke();
    x.setLineDash([]);
    x.save();
    x.shadowColor = 'rgba(255,180,60,.75)';
    x.shadowBlur = baseSize * ss * 0.14;
    x.drawImage(tmp, 0, 0);
    x.restore();
    return { canvas: spr, logical: total / ss, size: baseSize };
  }

  // 金色水印字（预渲染，避免每帧大字号阴影拖慢帧率）
  function waterSprite(text, px, family, weight, spacing) {
    const ss = 2;
    const font = weight + ' ' + Math.round(px * ss) + 'px ' + family;
    const meas = makeCanvas(8, 8).getContext('2d');
    meas.font = font;
    if (spacing && 'letterSpacing' in meas) meas.letterSpacing = Math.round(spacing * ss) + 'px';
    const tw = Math.max(meas.measureText(text).width, px * ss * 0.4);
    const pad = px * ss * 0.12;
    const cw = tw + pad * 2;
    const ch = px * ss * 1.28 + pad * 2;
    const c = makeCanvas(cw, ch);
    const x = c.getContext('2d');
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = font;
    if (spacing && 'letterSpacing' in x) x.letterSpacing = Math.round(spacing * ss) + 'px';
    const g = x.createLinearGradient(0, pad, 0, ch - pad);
    g.addColorStop(0, '#fff9e0');
    g.addColorStop(0.3, '#ffd76a');
    g.addColorStop(0.58, '#ffb22e');
    g.addColorStop(0.8, '#ff6b3c');
    g.addColorStop(1, '#ffe08a');
    x.shadowColor = 'rgba(255,170,40,.55)';
    x.shadowBlur = ss * px * 0.1;
    x.fillStyle = g;
    x.fillText(text, cw / 2, ch / 2);
    x.shadowBlur = 0;
    x.lineWidth = Math.max(1, ss * 1.2);
    x.strokeStyle = 'rgba(255,242,200,.45)';
    x.strokeText(text, cw / 2, ch / 2);
    return { canvas: c, w: cw / ss, h: ch / ss };
  }

  class BackgroundFX {
    constructor(canvas) {
      this.canvas = canvas;
      const f = fitCanvas(canvas);
      this.ctx = f.ctx; this.w = f.w; this.h = f.h;
      this.t = 0;
      this.lastNow = 0;
      this.dots = []; this.snow = []; this.embers = []; this.confetti = [];
      this.meteors = []; this.ribbons = []; this.sheep = []; this.rings = [];
      this.sheepSprites = null;
      this.wmYear = null; this.wmSheep = null;
      this.init();
      window.addEventListener('resize', () => this.resize());
      this.loop = this.loop.bind(this);
      requestAnimationFrame(this.loop);
    }

    resize() {
      const f = fitCanvas(this.canvas);
      this.ctx = f.ctx; this.w = f.w; this.h = f.h;
      this.init();
    }

    init() {
      const { w, h } = this;
      const r = (a, b) => a + Math.random() * (b - a);
      const TAU = Math.PI * 2;
      this.t = 0;
      this.dots = Array.from({ length: Math.round(w / 13) }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        r: r(0.7, 2.4), sp: r(5, 18), ph: r(0, TAU), a: r(0.26, 0.78),
        c: Math.random() < 0.22 ? 'rgba(255,120,90,1)' : (Math.random() < 0.2 ? 'rgba(255,245,210,1)' : 'rgba(255,205,110,1)')
      }));
      this.snow = Array.from({ length: Math.round(w / 26) }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        r: r(0.8, 2.6), sp: r(14, 42), drift: r(-12, 12), ph: r(0, TAU)
      }));
      this.embers = Array.from({ length: Math.round(w / 32) + 12 }, () => ({
        x: Math.random() * w, y: h + Math.random() * h * 0.5,
        r: r(0.8, 2.8), sp: r(18, 58), ph: r(0, TAU)
      }));
      const cCols = ['rgba(255,205,90,', 'rgba(255,110,110,', 'rgba(255,150,60,', 'rgba(255,235,190,'];
      this.confetti = Array.from({ length: Math.round(w / 48) + 12 }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        w: r(4, 8), h: r(2.5, 5), rot: r(0, TAU), vr: r(-2.4, 2.4),
        sp: r(16, 40), drift: r(-18, 18), ph: r(0, TAU),
        c: cCols[Math.floor(Math.random() * cCols.length)]
      }));
      this.meteors = [];
      // 横贯全屏的流光祥云带
      this.ribbons = [
        { y: 0.27, amp: 0.075, k: 1.22, sp: 0.26, ph: 0.2, w: 2.4, a: 0.32, c: [255, 214, 120] },
        { y: 0.52, amp: 0.055, k: 1.68, sp: -0.2, ph: 2.1, w: 1.6, a: 0.25, c: [255, 160, 90] },
        { y: 0.74, amp: 0.07, k: 1.05, sp: 0.18, ph: 4.0, w: 2.0, a: 0.27, c: [255, 120, 110] },
        { y: 0.88, amp: 0.045, k: 2.05, sp: 0.3, ph: 1.2, w: 1.4, a: 0.22, c: [255, 235, 180] }
      ];
      // 飘浮的黄金羊
      if (!this.sheepSprites) {
        const chars = ['🐑', '🐏', '🐐'];
        this.sheepSprites = {};
        for (const ch of chars) {
          try { this.sheepSprites[ch] = goldSheepSprite(ch, 180); } catch (e) { this.sheepSprites[ch] = null; }
        }
      }
      const chars2 = ['🐑', '🐏', '🐐'];
      this.sheep = Array.from({ length: 10 }, (_, i) => {
        const ch = chars2[i % chars2.length];
        return {
          sprite: this.sheepSprites[ch] || this.sheepSprites['🐑'] || null,
          x: (i + 0.5) / 10 * w + r(-w * 0.07, w * 0.07),
          y: r(h * 0.12, h * 0.9),
          size: r(64, 112) * (i % 3 === 0 ? 1.4 : 1),
          vx: r(-17, 17) || 8,
          vy: r(-3, 3),
          bob: r(10, 26), bp: r(0.4, 0.95), ph: r(0, TAU),
          rot: r(-0.16, 0.16), rs: r(-0.09, 0.09),
          alpha: r(0.22, 0.42)
        };
      });
      this.rings = [];
      this.ringTimer = 0.6;
      // 巨型水印：2027 与 羊
      const base = Math.min(w, h);
      this.wmYear = waterSprite('2027', base * 0.27, '"Segoe UI","Arial Black","Microsoft YaHei",sans-serif', 900, 8);
      this.wmSheep = waterSprite('羊', base * 0.5, '"STKaiti","KaiTi","Noto Serif CJK SC","Songti SC",serif', 900, 0);
    }

    loop(now) {
      if (now == null) now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      let dt = this.lastNow ? (now - this.lastNow) / 1000 : 0.016;
      this.lastNow = now;
      if (dt < 0.001) dt = 0.001;
      if (dt > 0.06) dt = 0.06;
      this.t += dt;
      const step = dt * 60;
      const { ctx, w, h } = this;
      const base = Math.min(w, h);
      ctx.clearRect(0, 0, w, h);

      // 会呼吸的中央金光
      let g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(255, 120, 40, 0.065)');
      g.addColorStop(0.5, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(255, 60, 20, 0.08)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const pulse = 0.5 + 0.5 * Math.sin(this.t * 0.7);
      const rg = ctx.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.42, Math.max(w, h) * 0.68);
      rg.addColorStop(0, 'rgba(255,175,80,' + (0.065 + 0.045 * pulse).toFixed(3) + ')');
      rg.addColorStop(0.45, 'rgba(255,90,40,0.035)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);

      // 巨型 2027 水印
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.translate(w * 0.5 + Math.sin(this.t * 0.31) * 12, h * 0.27 + Math.cos(this.t * 0.27) * 8);
      ctx.rotate(-0.05 + Math.sin(this.t * 0.4) * 0.014);
      const ys = 1 + 0.028 * Math.sin(this.t * 0.9);
      ctx.scale(ys, ys);
      ctx.globalAlpha = 0.16 + 0.04 * Math.sin(this.t * 0.7);
      ctx.drawImage(this.wmYear.canvas, -this.wmYear.w / 2, -this.wmYear.h / 2, this.wmYear.w, this.wmYear.h);
      ctx.restore();

      // 巨型 羊 水印 + 旋转光环
      ctx.save();
      ctx.translate(w * 0.5 + Math.sin(this.t * 0.23) * 16, h * 0.55 + Math.cos(this.t * 0.19) * 10);
      ctx.rotate(-0.06 + Math.sin(this.t * 0.27) * 0.025);
      ctx.globalCompositeOperation = 'screen';
      const pul2 = 1 + 0.03 * Math.sin(this.t * 0.8);
      ctx.scale(pul2, pul2);
      ctx.globalAlpha = 0.13 + 0.035 * Math.sin(this.t * 0.6 + 1.2);
      ctx.strokeStyle = 'rgba(255,215,120,.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(0, 0, base * 0.36, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([6, 16]);
      ctx.lineDashOffset = -this.t * 16;
      ctx.strokeStyle = 'rgba(255,230,170,.4)';
      ctx.beginPath(); ctx.arc(0, 0, base * 0.42, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.drawImage(this.wmSheep.canvas, -this.wmSheep.w / 2, -this.wmSheep.h / 2, this.wmSheep.w, this.wmSheep.h);
      ctx.restore();

      // 脉冲光环
      this.ringTimer -= dt;
      if (this.ringTimer <= 0 && this.rings.length < 5) {
        this.rings.push({ life: 0, max: 4 + Math.random() * 1.8, reach: 0.45 + Math.random() * 0.3 });
        this.ringTimer = 1.2 + Math.random() * 1.1;
      }
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const ring = this.rings[i];
        ring.life += dt;
        const p = ring.life / ring.max;
        if (p >= 1) { this.rings.splice(i, 1); continue; }
        const radius = base * 0.08 + p * Math.max(w, h) * ring.reach;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = (1 - p) * 0.3;
        ctx.strokeStyle = 'rgba(255,215,130,.9)';
        ctx.lineWidth = 1.2 + (1 - p) * 1.6;
        ctx.beginPath(); ctx.arc(w * 0.5, h * 0.44, radius, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([10, 18]);
        ctx.lineDashOffset = (this.t * 26) % 28;
        ctx.strokeStyle = 'rgba(255,240,190,.55)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(w * 0.5, h * 0.44, radius * 0.93, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }

      // 流光祥云带（4 条正弦光带 + 沿光带滑行的金色光珠）
      ctx.save();
      for (const rb of this.ribbons) {
        const yBase = rb.y * h;
        const amp = rb.amp * h;
        const pts = [];
        for (let x = -30; x <= w + 30; x += 24) {
          const nx = x / w;
          const y = yBase
            + Math.sin(nx * Math.PI * 2 * rb.k + rb.ph + this.t * rb.sp) * amp
            + Math.sin(nx * Math.PI * 2 * rb.k * 2.1 - this.t * rb.sp * 0.6) * amp * 0.35
            + Math.sin(this.t * 0.5 + rb.ph) * 8;
          pts.push([x, y]);
        }
        const [cr, cg, cb] = rb.c;
        const grad = ctx.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, 'rgba(' + cr + ',' + cg + ',' + cb + ',0)');
        grad.addColorStop(0.2, 'rgba(' + cr + ',' + cg + ',' + cb + ',' + (rb.a * 0.65).toFixed(3) + ')');
        grad.addColorStop(0.5, 'rgba(' + cr + ',' + cg + ',' + cb + ',' + rb.a + ')');
        grad.addColorStop(0.8, 'rgba(' + cr + ',' + cg + ',' + cb + ',' + (rb.a * 0.65).toFixed(3) + ')');
        grad.addColorStop(1, 'rgba(' + cr + ',' + cg + ',' + cb + ',0)');
        ctx.globalCompositeOperation = 'lighter';
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) { if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]); else ctx.lineTo(pts[i][0], pts[i][1]); }
        ctx.strokeStyle = grad;
        ctx.lineCap = 'round';
        ctx.globalAlpha = 0.16;
        ctx.lineWidth = rb.w * 7;
        ctx.stroke();
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = rb.w;
        ctx.stroke();
        // 光珠
        ctx.fillStyle = 'rgba(255,242,205,.85)';
        for (let k = 0; k < 4; k++) {
          const bx = ((this.t * rb.sp * 0.11 + k / 4 + rb.ph * 0.13) % 1 + 1) % 1 * w;
          const idx = Math.max(0, Math.min(pts.length - 2, Math.floor((bx + 30) / 24)));
          const px = pts[idx][0], py = pts[idx][1];
          ctx.globalAlpha = 0.32 + 0.32 * Math.sin(this.t * 2 + k + rb.ph);
          ctx.beginPath(); ctx.arc(px, py, 2.4, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();

      // 黄金羊在水印之上缓缓游走
      for (const it of this.sheep) {
        it.x += it.vx * dt;
        it.y += it.vy * dt;
        if (it.x < -it.size) it.x = w + it.size;
        else if (it.x > w + it.size) it.x = -it.size;
        if (it.y < -it.size) it.y = h + it.size;
        else if (it.y > h + it.size) it.y = -it.size;
        if (!it.sprite) continue;
        const bob = Math.sin(this.t * it.bp + it.ph) * it.bob;
        const rot = it.rot + Math.sin(this.t * it.rs + it.ph) * 0.1;
        const dw = it.size / it.sprite.size * it.sprite.logical;
        ctx.save();
        ctx.translate(it.x, it.y + bob);
        ctx.rotate(rot);
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = it.alpha * (0.72 + 0.28 * Math.sin(this.t * 1.1 + it.ph));
        ctx.drawImage(it.sprite.canvas, -dw / 2, -dw / 2, dw, dw);
        ctx.restore();
      }

      // 金色光点
      ctx.globalCompositeOperation = 'lighter';
      for (const d of this.dots) {
        d.y -= d.sp * dt;
        if (d.y < -10) { d.y = h + 10; d.x = Math.random() * w; }
        const tw = 0.5 + 0.5 * Math.sin(this.t * 2.2 + d.ph);
        const rr = d.r * (0.8 + 0.4 * tw);
        ctx.globalAlpha = d.a * (0.5 + 0.5 * tw);
        ctx.fillStyle = d.c;
        ctx.beginPath();
        ctx.arc(d.x + Math.sin(this.t * 0.8 + d.ph) * 6, d.y, rr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 上升的火星
      for (const e of this.embers) {
        e.y -= e.sp * dt;
        e.x += Math.sin(this.t * 1.2 + e.ph) * 0.6 * step;
        if (e.y < -20) { e.y = h + 20; e.x = Math.random() * w; }
        const a = 0.3 + 0.35 * Math.sin(this.t * 3 + e.ph);
        ctx.fillStyle = 'rgba(255, 150, 60, ' + a.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2); ctx.fill();
      }

      // 彩纸屑
      ctx.globalCompositeOperation = 'source-over';
      for (const c of this.confetti) {
        c.y += c.sp * dt;
        c.x += (Math.sin(this.t * 0.8 + c.ph) * 14 + c.drift) * dt;
        c.rot += c.vr * dt;
        if (c.y > h + 12) { c.y = -12; c.x = Math.random() * w; }
        if (c.x < -12) c.x = w + 12; else if (c.x > w + 12) c.x = -12;
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.globalAlpha = 0.26 + 0.16 * Math.sin(this.t * 1.3 + c.ph);
        ctx.fillStyle = c.c + '1)';
        ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h * (0.55 + 0.45 * Math.abs(Math.sin(c.rot))));
        ctx.restore();
      }

      // 雪花
      for (const s of this.snow) {
        s.y += s.sp * dt;
        s.x += (Math.sin(this.t * 0.8 + s.ph) * 14 + s.drift) * dt;
        if (s.y > h + 6) { s.y = -6; s.x = Math.random() * w; }
        if (s.x < -6) s.x = w + 6; else if (s.x > w + 6) s.x = -6;
        ctx.beginPath();
        ctx.fillStyle = 'rgba(255, 245, 225, ' + (0.18 + 0.12 * Math.sin(this.t + s.ph)).toFixed(3) + ')';
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 流星
      ctx.globalCompositeOperation = 'lighter';
      if (Math.random() < dt * 0.5 && this.meteors.length < 3) {
        this.meteors.push({
          x: Math.random() * w * 0.7 + w * 0.2,
          y: Math.random() * h * 0.3,
          vx: -(Math.random() * 90 + 70),
          vy: Math.random() * 40 + 32,
          life: 1
        });
      }
      for (let i = this.meteors.length - 1; i >= 0; i--) {
        const m = this.meteors[i];
        m.x += m.vx * dt; m.y += m.vy * dt; m.life -= dt * 0.75;
        if (m.life <= 0) { this.meteors.splice(i, 1); continue; }
        const grad = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * 0.16, m.y - m.vy * 0.16);
        grad.addColorStop(0, 'rgba(255, 230, 180, ' + m.life.toFixed(3) + ')');
        grad.addColorStop(1, 'rgba(255, 200, 120, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(m.x - m.vx * 0.16, m.y - m.vy * 0.16);
        ctx.stroke();
      }

      // 斜向扫光
      const cyc = this.t % 10;
      if (cyc < 3.2) {
        const sx = -w * 0.28 + (cyc / 3.2) * (w * 1.35);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const sg = ctx.createLinearGradient(sx - 120, 0, sx + 160, h * 0.3);
        sg.addColorStop(0, 'rgba(255,230,170,0)');
        sg.addColorStop(0.5, 'rgba(255,230,170,.07)');
        sg.addColorStop(1, 'rgba(255,230,170,0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(sx - 150, 0);
        ctx.lineTo(sx + 90, 0);
        ctx.lineTo(sx - 120, h);
        ctx.lineTo(sx - 360, h);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      ctx.globalCompositeOperation = 'source-over';
      requestAnimationFrame(this.loop);
    }
  }

  /* ---------------- 调色板 ---------------- */
  const PALETTES = [
    ['#ffd76a', '#ffb300', '#fff2c4'],
    ['#ff5a5a', '#ff9d2e', '#ffd76a'],
    ['#ff7ab8', '#ff4d8d', '#ffe0f0'],
    ['#7ef0ff', '#4dc9ff', '#e0fbff'],
    ['#9dff8a', '#4dff8a', '#e0ffe0'],
    ['#c39bff', '#8a5cff', '#efe4ff'],
    ['#ffffff', '#ffe9a8', '#ffd76a'],
    ['#ff4d4d', '#ffd93b', '#4dff9e', '#4dc9ff', '#b46bff', '#ff6bd6'],
    ['#00f5d4', '#00bbf9', '#fee440'],
    ['#ffb3c7', '#ffd700', '#ff6b8b'],
    // ---- 以下为新增的 10 组高饱和渐变调色板（索引 10-19，保留原有 0-9 不变） ----
    ['#00ffa3', '#00d4ff', '#7b2cff', '#ff4dd2'], // 极光
    ['#ff2d2d', '#ff6a00', '#ffd000', '#fff3b0'], // 烈焰
    ['#ff00e5', '#00e5ff', '#faff00', '#39ff14'], // 霓虹
    ['#ff3d81', '#ff7e5f', '#feb47b', '#ffe29a'], // 晚霞
    ['#00c9a7', '#92fe9d', '#00f5d4', '#c8ffdf'], // 翡翠
    ['#6a5cff', '#a78bfa', '#f0abfc', '#67e8f9'], // 星河
    ['#ff8fab', '#ffc2d1', '#ff5d8f', '#ffe5ec'], // 蜜桃
    ['#00e1ff', '#0066ff', '#ff00cc', '#ffffff'], // 电光
    ['#e63946', '#ffb703', '#fb8500', '#8ecae6'], // 国潮
    ['#c77dff', '#ff9e00', '#4cc9f0', '#f72585']  // 梦幻
  ];

  /* ==================== 烟花造型目录（251 种造型 · 20 个生成家族） ==================== */
  // 设计思路：统一由「家族生成器 + 参数配置表」在模块加载时注册，运行时不拼字符串、不建大数组。
  // 每个造型 = 一个唯一 id + 中文名 + 家族 + 一组能明显改变形状/层数/颜色/运动的参数。
  const SHAPE_REGISTRY = [];
  const SHAPE_MAP = Object.create(null);
  const SHAPE_NAMES = Object.create(null);

  // 颜色选择：ci 可为 数字（调色板下标）/ 数组（按序号轮换）/ 'grad'（沿序号渐变）/ 空（随机）
  function ciPick(p, ci, i, N) {
    if (ci == null) return p[Math.floor(Math.random() * p.length)];
    if (ci === 'grad') {
      const f = N > 1 ? i / N : 0;
      return p[Math.min(p.length - 1, Math.floor(f * p.length))];
    }
    if (typeof ci === 'number') return p[((ci % p.length) + p.length) % p.length];
    return p[((ci[i % ci.length] % p.length) + p.length) % p.length];
  }
  function randCol(p) { return p[Math.floor(Math.random() * p.length)]; }

  // 统一运动参数：家族默认值 → 造型配置 → 层覆盖
  function shapeMotion(c, extra) {
    const e = extra || {};
    const val = (v) => (Array.isArray(v) ? rnd(v[0], v[1]) : v);
    const get = (k, def) => val(e[k] != null ? e[k] : (c[k] != null ? c[k] : def));
    let tw;
    if (e.twinkle != null) tw = e.twinkle;
    else if (e.twinkleRate != null) tw = Math.random() < e.twinkleRate;
    else if (c.twinkle != null) tw = c.twinkle;
    else if (c.twinkleRate != null) tw = Math.random() < c.twinkleRate;
    else tw = Math.random() < 0.35;
    return {
      decay: get('decay', [0.008, 0.014]),
      grav: get('grav', 0.035),
      drag: get('drag', 0.972),
      streak: get('streak', 1.8),
      size: get('size', [0.9, 2.1]),
      life: get('life', 1),
      twinkle: tw
    };
  }

  // 极坐标星形半径：points 个角，内径比 inner
  function starRadiusAt(a, points, inner) {
    const seg = TAU / points;
    const m = ((a % seg) + seg) % seg;
    const half = seg / 2;
    if (m <= half) return 1 + (inner - 1) * (m / half);
    return inner + (1 - inner) * ((m - half) / half);
  }

  // 通用点列工具（模块初始化时预计算造型点集）
  function pushSeg(arr, x1, y1, x2, y2, n) {
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0;
      arr.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]);
    }
  }
  function pushEllipsePts(arr, cx, cy, rx, ry, rot, n) {
    const cr = Math.cos(rot), sr = Math.sin(rot);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
      arr.push([cx + x * cr - y * sr, cy + x * sr + y * cr]);
    }
  }
  function pushQuadPts(arr, x1, y1, cx, cy, x2, y2, n) {
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0;
      const u = 1 - t;
      arr.push([u * u * x1 + 2 * u * t * cx + t * t * x2, u * u * y1 + 2 * u * t * cy + t * t * y2]);
    }
  }
  function normalizePts(pts) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i];
      if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0];
      if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const s = Math.max(x1 - x0, y1 - y0) / 2 || 1;
    const out = new Array(pts.length);
    for (let i = 0; i < pts.length; i++) out[i] = [(pts[i][0] - cx) / s, (pts[i][1] - cy) / s];
    return out;
  }

  /* ---------- 预计算固定造型点集（模块初始化时一次性构建） ---------- */
  // 蝴蝶曲线（经典极坐标蝴蝶）
  const BUTTERFLY_PTS = (function () {
    const raw = [];
    const M = 180;
    for (let i = 0; i < M; i++) {
      const t = (i / M) * TAU;
      const r = Math.exp(Math.sin(t)) - 2 * Math.cos(4 * t) + Math.pow(Math.sin((2 * t - Math.PI) / 24), 5);
      raw.push([r * Math.cos(t), r * Math.sin(t)]);
    }
    return normalizePts(raw);
  })();

  // 音符点集：单音符 / 双连音符 / 三连音
  const NOTE_PTS = (function () {
    // 单音符
    const s = [];
    pushEllipsePts(s, -0.25, 0.55, 0.3, 0.2, -0.35, 40);
    pushSeg(s, 0, 0.45, 0, -0.8, 30);
    pushQuadPts(s, 0, -0.8, 0.45, -0.62, 0.35, -0.2, 30);
    // 双连音符
    const d = [];
    pushEllipsePts(d, -0.55, 0.55, 0.26, 0.18, -0.35, 26);
    pushEllipsePts(d, 0.25, 0.45, 0.26, 0.18, -0.35, 26);
    pushSeg(d, -0.34, 0.45, -0.34, -0.7, 20);
    pushSeg(d, 0.46, 0.35, 0.46, -0.8, 20);
    pushSeg(d, -0.34, -0.7, 0.46, -0.8, 18);
    // 三连音
    const t = [];
    pushEllipsePts(t, -0.65, 0.58, 0.22, 0.16, -0.35, 20);
    pushEllipsePts(t, 0.0, 0.5, 0.22, 0.16, -0.35, 20);
    pushEllipsePts(t, 0.65, 0.42, 0.22, 0.16, -0.35, 20);
    pushSeg(t, -0.46, 0.5, -0.46, -0.62, 16);
    pushSeg(t, 0.19, 0.42, 0.19, -0.7, 16);
    pushSeg(t, 0.84, 0.34, 0.84, -0.78, 16);
    pushSeg(t, -0.46, -0.62, 0.84, -0.78, 20);
    return { single: normalizePts(s), double: normalizePts(d), triple: normalizePts(t) };
  })();

  // 云朵预置：若干圆弧鼓包 + 平底
  function buildCloudPreset(puffs, bottom, arcN) {
    const outline = [];
    const n = arcN || 22;
    for (let p = 0; p < puffs.length; p++) {
      const pf = puffs[p];
      for (let i = 0; i < n; i++) {
        const a = Math.PI * 0.85 + (i / (n - 1)) * Math.PI * 1.3;
        outline.push([pf[0] + Math.cos(a) * pf[2], pf[1] + Math.sin(a) * pf[2]]);
      }
    }
    let minX = 1e9, maxX = -1e9;
    for (let p = 0; p < puffs.length; p++) {
      minX = Math.min(minX, puffs[p][0] - puffs[p][2]);
      maxX = Math.max(maxX, puffs[p][0] + puffs[p][2]);
    }
    minX = Math.max(minX, -0.92); maxX = Math.min(maxX, 0.92);
    for (let i = 0; i < 24; i++) outline.push([minX + (maxX - minX) * (i / 23), bottom]);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < outline.length; i++) {
      const q = outline[i];
      if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0];
      if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const sc = Math.max(x1 - x0, y1 - y0) / 2 || 1;
    const outPts = new Array(outline.length);
    for (let i = 0; i < outline.length; i++) outPts[i] = [(outline[i][0] - cx) / sc, (outline[i][1] - cy) / sc];
    const fill = new Array(puffs.length);
    for (let i = 0; i < puffs.length; i++) {
      fill[i] = [(puffs[i][0] - cx) / sc, (puffs[i][1] - cy) / sc, puffs[i][2] / sc];
    }
    return { outline: outPts, fill: fill, bottom: (bottom - cy) / sc };
  }
  const CLOUD_PRESETS = {
    classic: buildCloudPreset([[-0.55, 0.08, 0.32], [-0.22, -0.16, 0.38], [0.15, -0.2, 0.4], [0.5, -0.04, 0.33], [0.74, 0.14, 0.22]], 0.4, 22),
    tall: buildCloudPreset([[-0.42, 0.1, 0.3], [-0.1, -0.25, 0.36], [0.28, -0.15, 0.34], [0.5, 0.12, 0.26]], 0.42, 24),
    wide: buildCloudPreset([[-0.7, 0.14, 0.24], [-0.45, -0.02, 0.3], [-0.08, -0.18, 0.34], [0.3, -0.12, 0.32], [0.6, 0.02, 0.26], [0.82, 0.18, 0.18]], 0.4, 20)
  };

  // 中国结（菱形盘长结 + 顶环 + 流苏）
  const KNOT_PTS = (function () {
    const a = [];
    const od = [[0, -0.8], [0.8, 0], [0, 0.8], [-0.8, 0]];
    for (let s = 0; s < 4; s++) pushSeg(a, od[s][0], od[s][1], od[(s + 1) % 4][0], od[(s + 1) % 4][1], 16);
    const id = [[0, -0.32], [0.32, 0], [0, 0.32], [-0.32, 0]];
    for (let s = 0; s < 4; s++) pushSeg(a, id[s][0], id[s][1], id[(s + 1) % 4][0], id[(s + 1) % 4][1], 10);
    for (let s = 0; s < 4; s++) pushSeg(a, od[s][0], od[s][1], id[s][0], id[s][1], 8);
    for (let i = 0; i < 18; i++) { const t = (i / 18) * TAU; a.push([Math.cos(t) * 0.18, -0.98 + Math.sin(t) * 0.2]); }
    const tassel = [-0.14, 0, 0.14];
    for (let j = 0; j < tassel.length; j++) pushSeg(a, tassel[j], 0.8, tassel[j], 1.18, 6);
    return normalizePts(a);
  })();

  // 祥云（左右如意卷 + 中云头 + 云尾）
  const XIANGYUN_PTS = (function () {
    const a = [];
    for (let i = 0; i < 40; i++) {
      const t = i / 39, r = 0.05 + 0.36 * t, ang = t * 3.6 * Math.PI + Math.PI;
      a.push([-0.42 + Math.cos(ang) * r, Math.sin(ang) * r]);
    }
    for (let i = 0; i < 40; i++) {
      const t = i / 39, r = 0.05 + 0.36 * t, ang = -t * 3.6 * Math.PI;
      a.push([0.42 + Math.cos(ang) * r, Math.sin(ang) * r]);
    }
    for (let i = 0; i < 24; i++) { const ang = Math.PI + (i / 23) * Math.PI; a.push([Math.cos(ang) * 0.3, -0.32 + Math.sin(ang) * 0.26]); }
    for (let i = 0; i < 30; i++) { const x = -0.85 + 1.7 * i / 29; a.push([x, 0.38 + 0.07 * Math.sin(x * 7)]); }
    for (let i = 0; i < 14; i++) { const t = i / 13, ang = Math.PI * 0.1 + t * Math.PI * 1.1; a.push([-0.72 + Math.cos(ang) * 0.16, 0.52 + Math.sin(ang) * 0.16]); }
    for (let i = 0; i < 14; i++) { const t = i / 13, ang = Math.PI * 0.1 + t * Math.PI * 1.1; a.push([0.72 - Math.cos(ang) * 0.16, 0.52 + Math.sin(ang) * 0.16]); }
    return normalizePts(a);
  })();

  // 锦鲤点集（按配置生成，注册时预计算）
  function buildFish(cfg) {
    const pts = [];
    const rx = cfg.bodyRx != null ? cfg.bodyRx : 0.52;
    const ry = cfg.bodyRy != null ? cfg.bodyRy : 0.3;
    const tailLen = cfg.tailLen != null ? cfg.tailLen : 0.5;
    const tailSpread = cfg.tailSpread != null ? cfg.tailSpread : 0.42;
    const tailStart = -rx * 0.86;
    const tailX = -rx - tailLen;
    const bodyN = 44;
    for (let i = 0; i < bodyN; i++) {
      const a = (i / bodyN) * TAU;
      const x = Math.cos(a) * rx;
      const y = Math.sin(a) * ry * (1 + 0.12 * Math.cos(a));
      pts.push([x, y, clamp((x + rx) / (rx * 2), 0, 1)]);
    }
    if (cfg.fill) {
      for (let i = 0; i < 44; i++) {
        const a = rnd(0, TAU), rr = Math.sqrt(Math.random());
        const x = Math.cos(a) * rx * rr, y = Math.sin(a) * ry * rr;
        pts.push([x, y, clamp((x + rx) / (rx * 2), 0, 1)]);
      }
    }
    const tpts = [];
    pushQuadPts(tpts, tailStart, 0, tailX * 0.55, -tailSpread * 0.3, tailX, -tailSpread, 14);
    pushQuadPts(tpts, tailStart, 0, tailX * 0.55, tailSpread * 0.3, tailX, tailSpread, 14);
    pushSeg(tpts, tailStart, 0, tailX * 0.82, 0, 10);
    for (let i = 0; i < tpts.length; i++) pts.push([tpts[i][0], tpts[i][1], 0.08]);
    const dpts = [];
    pushQuadPts(dpts, -rx * 0.1, -ry * 0.9, rx * 0.15, -ry * 1.9, rx * 0.42, -ry * 0.8, 14);
    for (let i = 0; i < dpts.length; i++) pts.push([dpts[i][0], dpts[i][1], 0.55]);
    const fpts = [];
    pushQuadPts(fpts, rx * 0.05, ry * 0.85, rx * 0.3, ry * 1.55, rx * 0.48, ry * 0.65, 12);
    for (let i = 0; i < fpts.length; i++) pts.push([fpts[i][0], fpts[i][1], 0.7]);
    for (let i = 0; i < 4; i++) pts.push([rx * 0.62, -ry * 0.22, 1]);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i];
      if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0];
      if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const sc = Math.max(x1 - x0, y1 - y0) / 2 || 1;
    const out = new Array(pts.length);
    for (let i = 0; i < pts.length; i++) out[i] = [(pts[i][0] - cx) / sc, (pts[i][1] - cy) / sc, pts[i][2]];
    return out;
  }

  /* ---------- 造型生成家族 ---------- */
  // 辅助：追加一圈光环（供螺旋/菊花等叠加使用）
  function emitRing(c, E, R) {
    const add = E.add, p = E.p, power = E.power, mul = E.mul;
    const N = Math.round((R.n || 60) * mul);
    const base = power * (R.ratio != null ? R.ratio : 1.15);
    for (let i = 0; i < N; i++) {
      const ang = (i / N) * TAU + (R.off || 0);
      const o = shapeMotion(c, R.m);
      o.color = ciPick(p, R.ci, i, N);
      add(ang, base * rnd(0.97, 1.03), o);
    }
  }
  // 辅助：追加中心核（随机小火花）
  function emitCore(c, E, n, ci, extra) {
    const add = E.add, p = E.p, power = E.power, mul = E.mul;
    const N = Math.round((n || 20) * mul);
    for (let i = 0; i < N; i++) {
      const o = shapeMotion(c, extra || { size: 1.3, twinkle: true, decay: 0.014 });
      o.color = ciPick(p, ci != null ? ci : 2, i, N);
      add(rnd(0, TAU), rnd(0.05, 0.32) * power, o);
    }
  }

  // 1. 牡丹 / 圆形类：花瓣数调制 + 多层速度 + 可选切向旋转/漂移
  function genPeony(c, E) {
    const add = E.add, p = E.p, power = E.power, wpow = E.wpow, mul = E.mul;
    if (c.classic) {
      const N = Math.round(86 * mul);
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * TAU + rnd(-0.05, 0.05);
        const sp = power * (0.35 + 0.8 * Math.sqrt(Math.random()));
        add(ang, sp, { color: randCol(p), decay: rnd(0.008, 0.014), grav: 0.035, drag: 0.972, streak: 1.8, size: rnd(0.9, 2.3), life: 1, twinkle: Math.random() < 0.35 });
      }
      return;
    }
    const petals = c.petals || 0;
    const amp = c.petalAmp || 0;
    const drift = c.drift || null;
    const layers = c.layers;
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const N = Math.round((L.n || 80) * mul);
      const off = L.off || 0;
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * TAU + off + rnd(-0.035, 0.035);
        const mod = petals > 0 ? 1 + amp * Math.cos(petals * ang + (L.ph || 0)) : 1;
        const f = rnd(L.rMin != null ? L.rMin : 0.25, L.rMax != null ? L.rMax : 1.05);
        const sp = wpow * (L.ratio != null ? L.ratio : 1) * f * mod * (c.speed || 1);
        let vx = 0, vy = 0;
        if (L.twist) {
          const ta = ang + Math.PI / 2;
          vx += Math.cos(ta) * wpow * L.twist * f;
          vy += Math.sin(ta) * wpow * L.twist * f;
        }
        if (drift) { vx += drift[0] * wpow; vy += drift[1] * wpow; }
        const o = shapeMotion(c, L.m);
        o.color = ciPick(p, L.ci, i, N);
        o.vx = vx; o.vy = vy;
        add(ang, sp, o);
      }
    }
    if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2);
  }

  // 2. 环类：圆环 / 椭圆环 / 多边形环 / 虚线珠链环 / 螺旋环 / 十字环 + 多环叠加
  function genRing(c, E) {
    const add = E.add, p = E.p, power = E.power, wpow = E.wpow, mul = E.mul;
    if (c.classic) {
      const N = Math.round(86 * mul);
      const base = power * 1.12;
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * TAU + rnd(-0.02, 0.02);
        add(ang, base * rnd(0.96, 1.04), { color: randCol(p), decay: rnd(0.009, 0.014), grav: 0.03, drag: 0.974, streak: 1.8, size: rnd(0.9, 2.3), life: 1, twinkle: Math.random() < 0.35 });
      }
      for (let i = 0; i < Math.round(22 * mul); i++) {
        add(rnd(0, TAU), rnd(0.25, 0.6) * power, { color: p[2], size: 1.3, twinkle: true, decay: 0.012, grav: 0.035, drag: 0.972, streak: 1.8, life: 1 });
      }
      return;
    }
    if (c.legacyDouble) {
      const N = Math.round(98 * mul);
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * TAU + rnd(-0.04, 0.04);
        const outer = i % 2 === 0;
        add(ang, outer ? power * 1.25 : power * 0.58, { color: outer ? p[0] : p[1], decay: rnd(0.008, 0.013), size: outer ? 1.8 : 1.4, grav: 0.035, drag: 0.972, streak: 1.8, life: 1, twinkle: Math.random() < 0.35 });
      }
      return;
    }
    const layers = c.layers;
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const mode = L.mode || 'ring';
      const rot = L.rot || 0, cr = Math.cos(rot), sr = Math.sin(rot);
      const rx = L.rx != null ? L.rx : 1, ry = L.ry != null ? L.ry : 1;
      const baseSp = wpow * (L.ratio != null ? L.ratio : 1.5) * (c.speed || 1);
      const emit = (ux, uy, r, color) => {
        const vx = ux * r * rx, vy = uy * r * ry;
        const o = shapeMotion(c, L.m);
        o.color = color;
        o.vx = vx * cr - vy * sr;
        o.vy = vx * sr + vy * cr;
        add(0, 0, o);
      };
      if (mode === 'poly') {
        const sides = L.sides || 4;
        const per = Math.max(2, Math.round((L.perSide || 8) * mul));
        for (let s = 0; s < sides; s++) {
          const a0 = (s / sides) * TAU + (L.off || 0), a1 = ((s + 1) / sides) * TAU + (L.off || 0);
          const x0 = Math.cos(a0), y0 = Math.sin(a0), x1 = Math.cos(a1), y1 = Math.sin(a1);
          const col = ciPick(p, L.ci != null ? L.ci : 'grad', s, sides);
          for (let k = 0; k < per; k++) {
            const t = k / per;
            emit(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, baseSp * rnd(0.98, 1.02), col);
          }
        }
      } else if (mode === 'cross') {
        const N = Math.round((L.n || 90) * mul);
        for (let i = 0; i < N; i++) {
          const ang = (i / N) * TAU + (L.off || 0) + rnd(-0.02, 0.02);
          emit(Math.cos(ang), Math.sin(ang), baseSp * rnd(0.97, 1.03), ciPick(p, L.ci, i, N));
        }
        const arms = 4, per = Math.max(2, Math.round(10 * mul));
        for (let a = 0; a < arms; a++) {
          const ang = (a / arms) * TAU + rot + Math.PI / 4;
          for (let k = 0; k < per; k++) {
            const f = (k + 1) / per;
            const o = shapeMotion(c, L.m);
            o.color = ciPick(p, L.rayCi != null ? L.rayCi : 1, k, per);
            o.vx = Math.cos(ang) * baseSp * (0.35 + 0.8 * f);
            o.vy = Math.sin(ang) * baseSp * (0.35 + 0.8 * f);
            add(0, 0, o);
          }
        }
      } else if (mode === 'dashed') {
        const N = Math.round((L.n || 120) * mul);
        const period = L.period || 10, gap = L.gap || 4;
        for (let i = 0; i < N; i++) {
          if (i % period < gap) continue;
          const ang = (i / N) * TAU + (L.off || 0);
          emit(Math.cos(ang), Math.sin(ang), baseSp * rnd(0.97, 1.03), ciPick(p, L.ci, i, N));
        }
      } else {
        const N = Math.round((L.n || 90) * mul);
        for (let i = 0; i < N; i++) {
          const ang = (i / N) * TAU + (L.off || 0) + rnd(-0.02, 0.02);
          let rr = baseSp * rnd(0.97, 1.03);
          if (L.spiral) {
            const sm = L.spiralMin != null ? L.spiralMin : 0.35;
            rr *= sm + (1 - sm) * (i / N);
          }
          emit(Math.cos(ang), Math.sin(ang), rr, ciPick(p, L.ci, i, N));
        }
      }
    }
    if (c.sparkle) {
      const S = c.sparkle;
      const N = Math.round((S.n || 24) * mul);
      for (let i = 0; i < N; i++) {
        const o = shapeMotion(c, { size: 1.3, twinkle: true, decay: 0.014 });
        o.color = ciPick(p, S.ci != null ? S.ci : 2, i, N);
        add(rnd(0, TAU), rnd(S.rMin != null ? S.rMin : 0.15, S.rMax != null ? S.rMax : 0.55) * power, o);
      }
    }
  }

  // 3. 心形类：经典心形曲线 + 描边/填充/双层/倾斜/双心/拉伸
  function genHeart(c, E) {
    const add = E.add, p = E.p, power = E.power, wpow = E.wpow, mul = E.mul, x = E.x, y = E.y, scale = E.scale;
    if (c.classic) {
      const N = Math.round(96 * mul);
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU;
        const hx = 16 * Math.pow(Math.sin(a), 3);
        const hy = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
        const ang = Math.atan2(-hy, hx);
        const sp = wpow * 1.28 * Math.hypot(hx, hy) / 16;
        add(ang, sp, { color: randCol(p), decay: rnd(0.007, 0.012), grav: 0.03, drag: 0.975, streak: 1.9, size: rnd(0.9, 2.3), life: 1, twinkle: Math.random() < 0.35 });
      }
      for (let i = 0; i < Math.round(20 * mul); i++) {
        add(rnd(0, TAU), rnd(0.2, 0.9) * power * 0.35, { size: 1.4, color: p[2], twinkle: true, decay: 0.014, grav: 0.035, drag: 0.972, streak: 1.8, life: 1 });
      }
      return;
    }
    const drift = c.drift || null;
    const layers = c.layers;
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const N = Math.round((L.n || 100) * mul);
      const rot = L.rot || 0, cr = Math.cos(rot), sr = Math.sin(rot);
      const rx = L.rx != null ? L.rx : 1, ry = L.ry != null ? L.ry : 1;
      const sc = (L.scale != null ? L.scale : 1) * wpow * 1.28 / 16;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU + (L.off || 0);
        let hx = 16 * Math.pow(Math.sin(a), 3);
        let hy = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
        let k = 1;
        if (L.fill) k = L.fill === 'outline' ? rnd(0.96, 1.02) : (0.15 + 0.85 * Math.sqrt(Math.random()));
        else if (L.jitter) k = rnd(1 - L.jitter, 1 + L.jitter);
        hx *= k * rx; hy *= k * ry;
        let vx = hx * sc, vy = -hy * sc;
        if (drift) { vx += drift[0] * wpow; vy += drift[1] * wpow; }
        const o = shapeMotion(c, L.m);
        o.color = ciPick(p, L.ci, i, N);
        o.vx = vx * cr - vy * sr;
        o.vy = vx * sr + vy * cr;
        if (L.ox || L.oy) { o.x = x + (L.ox || 0) * wpow * 60; o.y = y + (L.oy || 0) * wpow * 60; }
        add(0, 0, o);
      }
    }
    if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2);
  }

  // 4. 星形类：极坐标星形 + 多角数/填充/双层/双星/倾斜
  function genStar(c, E) {
    const add = E.add, p = E.p, power = E.power, wpow = E.wpow, mul = E.mul, x = E.x, y = E.y, scale = E.scale;
    if (c.classic) {
      const N = Math.round(100 * mul);
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU;
        const rr = 1 + 0.55 * Math.cos(5 * a);
        add(a, wpow * rr * 1.15, { color: randCol(p), decay: rnd(0.008, 0.013), grav: 0.035, drag: 0.972, streak: 1.8, size: rnd(0.9, 2.3), life: 1, twinkle: Math.random() < 0.35 });
      }
      for (let i = 0; i < Math.round(16 * mul); i++) {
        add(rnd(0, TAU), rnd(0.15, 0.6) * power * 0.5, { size: 1.3, color: p[2], twinkle: true, decay: rnd(0.008, 0.015), grav: 0.035, drag: 0.972, streak: 1.8, life: 1 });
      }
      return;
    }
    const layers = c.layers;
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const drift = L.drift || c.drift || null;
      const N = Math.round((L.n || 100) * mul);
      const rot = L.rot || 0, cr = Math.cos(rot), sr = Math.sin(rot);
      const rx = L.rx != null ? L.rx : 1, ry = L.ry != null ? L.ry : 1;
      const points = L.points || 5;
      const inner = L.inner != null ? L.inner : 0.45;
      const sc = wpow * (L.scale != null ? L.scale : 1.2);
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU + (L.off || 0);
        let r = starRadiusAt(a, points, inner);
        if (L.fill) r *= 0.2 + 0.8 * Math.sqrt(Math.random());
        else if (L.jitter) r *= rnd(1 - L.jitter, 1 + L.jitter);
        let vx = Math.cos(a) * r * sc * rx, vy = Math.sin(a) * r * sc * ry;
        if (drift) { vx += drift[0] * wpow; vy += drift[1] * wpow; }
        const o = shapeMotion(c, L.m);
        o.color = ciPick(p, L.ci, i, N);
        o.vx = vx * cr - vy * sr;
        o.vy = vx * sr + vy * cr;
        if (L.ox || L.oy) { o.x = x + (L.ox || 0) * wpow * 60; o.y = y + (L.oy || 0) * wpow * 60; }
        add(0, 0, o);
      }
    }
    if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2);
  }

  // 5. 螺旋 / 玫瑰线 / 星系类
  function genSpiral(c, E) {
    const add = E.add, p = E.p, power = E.power, mul = E.mul;
    if (c.classic) {
      const arms = 3;
      const per = Math.round(28 * mul);
      for (let a = 0; a < arms; a++) {
        for (let k = 0; k < per; k++) {
          const f = k / (per - 1);
          const ang = (a / arms) * TAU + f * 2.2 + rnd(-0.03, 0.03);
          add(ang, power * (0.25 + 0.85 * f), { color: p[k % p.length], decay: rnd(0.008, 0.012), grav: 0.035, drag: 0.972, streak: 2.0, size: rnd(0.9, 2.3), life: 1, twinkle: Math.random() < 0.35 });
        }
      }
      return;
    }
    const mode = c.mode || 'spiral';
    if (mode === 'rose') {
      const N = Math.round((c.n || 120) * mul);
      const petals = c.petals || 5;
      const rot = c.rot || 0;
      const phase = c.phase || 0;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU;
        const r = Math.abs(Math.cos(petals * 0.5 * (a - rot) + phase));
        const rr = power * (c.ratio != null ? c.ratio : 1.15) * (c.fill ? 0.25 + 0.75 * r : r) * rnd(0.94, 1.03);
        const o = shapeMotion(c);
        o.color = ciPick(p, c.ci, i, N);
        add(a + rot, rr, o);
      }
    } else if (mode === 'galaxy') {
      const arms = c.arms || 2;
      const per = Math.round((c.perArm || 40) * mul);
      const twist = c.twist != null ? c.twist : 4.2;
      const rMin = c.rMin != null ? c.rMin : 0.08, rMax = c.rMax != null ? c.rMax : 1.15;
      for (let a = 0; a < arms; a++) {
        for (let k = 0; k < per; k++) {
          const f = k / (per - 1);
          const ang = (a / arms) * TAU + f * twist + rnd(-0.04, 0.04);
          const sp = power * (rMin + (rMax - rMin) * Math.pow(f, 0.85)) * rnd(0.95, 1.05);
          const o = shapeMotion(c);
          o.color = ciPick(p, c.ci, k, per);
          add(ang, sp, o);
        }
      }
      if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2);
    } else {
      const arms = c.arms || 3;
      const per = Math.round((c.perArm || 26) * mul);
      const twist = c.twist != null ? c.twist : 2.2;
      const rMin = c.rMin != null ? c.rMin : 0.25, rMax = c.rMax != null ? c.rMax : 1.1;
      const cw = c.cw === -1 ? -1 : 1;
      for (let a = 0; a < arms; a++) {
        for (let k = 0; k < per; k++) {
          const f = k / (per - 1);
          const ang = (a / arms) * TAU + cw * f * twist + rnd(-0.03, 0.03);
          const sp = power * (rMin + (rMax - rMin) * f);
          const o = shapeMotion(c);
          o.color = ciPick(p, c.ci, k, per);
          add(ang, sp, o);
        }
      }
    }
    if (c.ring) emitRing(c, E, c.ring);
  }

  // 6. 菊花射线类：射线数 × 每射线火花数 + 多层/卷曲/垂珠/叠加环
  function genChrysanthemum(c, E) {
    const add = E.add, p = E.p, power = E.power, mul = E.mul;
    if (c.classic) {
      const N = Math.round(116 * mul);
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * TAU + rnd(-0.05, 0.05);
        const sp = power * rnd(0.35, 1.05);
        add(ang, sp, { color: randCol(p), decay: rnd(0.0055, 0.0095), grav: 0.05, drag: 0.976, streak: 2.7, size: rnd(1.1, 2.2), life: 1, twinkle: Math.random() < 0.15 });
      }
      return;
    }
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const rays = L.rays || 30;
      const perRay = L.perRay || 4;
      const rMin = L.rMin != null ? L.rMin : 0.3, rMax = L.rMax != null ? L.rMax : 1.05;
      const curl = L.curl || 0;
      const off = L.off || 0;
      const jit = L.jit != null ? L.jit : 0.05;
      const tip = L.tip || 0;
      for (let j = 0; j < rays; j++) {
        const ang = (j / rays) * TAU + off + rnd(-jit, jit);
        const col = ciPick(p, L.ci, j, rays);
        for (let k = 0; k < perRay; k++) {
          const f = (k + 0.7) / perRay;
          const sp = power * (rMin + (rMax - rMin) * f) * rnd(0.96, 1.04);
          const o = shapeMotion(c, L.m);
          o.color = col;
          if (curl) {
            const ta = ang + Math.PI / 2;
            o.vx = Math.cos(ta) * power * curl * f;
            o.vy = Math.sin(ta) * power * curl * f;
          }
          if (tip && k === perRay - 1) o.size = (o.size || 1.5) + tip;
          add(ang, sp, o);
        }
      }
    }
    if (c.ring) emitRing(c, E, c.ring);
  }

  // 7. 垂柳类：长拖尾 + 高重力 + 低阻力
  function genWillow(c, E) {
    const add = E.add, p = E.p, power = E.power, mul = E.mul;
    if (c.classic) {
      const N = Math.round(84 * mul);
      const cmax = Math.min(2, p.length);
      for (let i = 0; i < N; i++) {
        const ang = rnd(0, TAU);
        const sp = power * rnd(0.3, 0.85) * 0.85;
        add(ang, sp, { decay: rnd(0.0042, 0.0075), grav: 0.06, drag: 0.985, streak: 3.2, twinkle: Math.random() < 0.2, size: rnd(1.0, 2.1), color: p[Math.floor(Math.random() * cmax)], life: 1 });
      }
      return;
    }
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const N = Math.round((L.n || 100) * mul);
      const rMin = L.rMin != null ? L.rMin : 0.25, rMax = L.rMax != null ? L.rMax : 0.85;
      for (let i = 0; i < N; i++) {
        const ang = (L.even ? (i / N) * TAU : rnd(0, TAU)) + (L.off || 0);
        const sp = power * rnd(rMin, rMax) * (c.speed || 1);
        const o = shapeMotion(c, L.m);
        o.color = ciPick(p, L.ci, i, N);
        add(ang, sp, o);
      }
    }
  }

  // 8. 棕榈类：若干条弧形叶脉，每条由内向外逐渐变长
  function genPalm(c, E) {
    const add = E.add, p = E.p, power = E.power, mul = E.mul;
    if (c.classic) {
      const arms = 9 + Math.floor(Math.random() * 3);
      const perArm = 9;
      for (let a = 0; a < arms; a++) {
        const baseAng = (a / arms) * TAU + rnd(-0.08, 0.08);
        const len = rnd(0.9, 1.15);
        for (let k = 0; k < perArm; k++) {
          const f = (k + 1) / perArm;
          add(baseAng + rnd(-0.025, 0.025), power * len * (0.35 + 0.75 * f), { color: k % 2 ? p[0] : p[1], size: 2.4, life: 1.15, decay: rnd(0.006, 0.009), grav: 0.06, drag: 0.978, streak: 3.2, twinkle: false });
        }
      }
      return;
    }
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const arms = L.arms || 8;
      const perArm = L.perArm || 8;
      const lenMin = L.lenMin != null ? L.lenMin : 0.85, lenMax = L.lenMax != null ? L.lenMax : 1.15;
      const fMin = L.fMin != null ? L.fMin : 0.3, fMax = L.fMax != null ? L.fMax : 1.1;
      const curve = L.curve || 0;
      const off = L.off || 0;
      for (let a = 0; a < arms; a++) {
        const baseAng = (a / arms) * TAU + off + rnd(-0.05, 0.05);
        const len = rnd(lenMin, lenMax);
        for (let k = 0; k < perArm; k++) {
          const f = (k + 0.7) / perArm;
          const ang = baseAng + curve * f * f;
          const sp = power * len * (fMin + (fMax - fMin) * f);
          const o = shapeMotion(c, L.m);
          o.color = L.ciByArm ? ciPick(p, L.ci, a, arms) : ciPick(p, L.ci, k, perArm);
          add(ang, sp, o);
        }
      }
    }
    if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2);
  }

  // 9. 十字分裂类：母星飞行途中分裂成 N 颗小彗星
  function genCrossette(c, E) {
    const add = E.add, p = E.p, power = E.power, mul = E.mul;
    if (c.classic) {
      const N = Math.round(20 * mul);
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * TAU + rnd(-0.03, 0.03);
        add(ang, power * rnd(0.9, 1.05), { color: p[i % 2], size: 2.0, decay: 0.011, grav: 0.028, drag: 0.979, streak: 2.6, life: 1, twinkle: Math.random() < 0.35, split: { at: 0.58, n: 4, color: p[(i + 1) % p.length] } });
      }
      for (let i = 0; i < Math.round(60 * mul); i++) {
        const o = shapeMotion(c, { size: 1.2, twinkle: true, decay: 0.018 });
        o.color = p[2];
        add(rnd(0, TAU), rnd(0.15, 0.5) * power, o);
      }
      return;
    }
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const N = Math.round((L.n || 30) * mul);
      const rMin = L.rMin != null ? L.rMin : 0.85, rMax = L.rMax != null ? L.rMax : 1.05;
      const jit = L.jit != null ? L.jit : 0.04;
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * TAU + (L.off || 0) + rnd(-jit, jit);
        const lm = L.size != null ? Object.assign({}, L.m || {}, { size: L.size }) : L.m;
        const o = shapeMotion(c, lm);
        o.color = ciPick(p, L.ci, i, N);
        o.split = {
          at: L.splitAt != null ? L.splitAt : 0.58,
          n: L.splitN || 4,
          color: ciPick(p, L.splitCi != null ? L.splitCi : ((i + 1) % 2), i, N),
          speed: L.splitSpeed || null,
          decay: L.splitDecay || null,
          size: L.splitSize || null
        };
        add(ang, power * rnd(rMin, rMax), o);
      }
    }
    if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2);
  }

  // 10. 土星类：行星核 + 一圈或多圈倾斜椭圆星环
  function genSaturn(c, E) {
    const add = E.add, p = E.p, power = E.power, wpow = E.wpow, mul = E.mul;
    if (c.classic) {
      const N = Math.round(82 * mul);
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * TAU + rnd(-0.03, 0.03);
        add(ang, power * 1.2 * rnd(0.95, 1.04), { color: p[0], decay: rnd(0.008, 0.013), grav: 0.03, drag: 0.974, streak: 1.8, size: rnd(0.9, 2.3), life: 1, twinkle: Math.random() < 0.35 });
      }
      for (let i = 0; i < Math.round(32 * mul); i++) {
        add(rnd(0, TAU), power * rnd(0.12, 0.5), { color: p[1], size: 1.5, decay: rnd(0.012, 0.02), grav: 0.035, drag: 0.972, streak: 1.8, life: 1, twinkle: Math.random() < 0.35 });
      }
      for (let i = 0; i < 8; i++) {
        add(rnd(0, TAU), power * 0.05, { color: '#fff', size: 2, decay: 0.02, grav: 0.035, drag: 0.972, streak: 1.8, life: 1, twinkle: Math.random() < 0.35 });
      }
      return;
    }
    const layers = c.layers || [];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const N = Math.round((L.n || 80) * mul);
      const rot = L.rot || 0, cr = Math.cos(rot), sr = Math.sin(rot);
      const rx = L.rx != null ? L.rx : 1, ry = L.ry != null ? L.ry : 1;
      const base = wpow * (L.ratio != null ? L.ratio : 1.9);
      const jit = L.jitter != null ? L.jitter : 0.03;
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * TAU + (L.off || 0) + rnd(-0.03, 0.03);
        const r = base * rnd(1 - jit, 1 + jit);
        const vx = Math.cos(ang) * r * rx, vy = Math.sin(ang) * r * ry;
        const o = shapeMotion(c, L.m);
        o.color = ciPick(p, L.ci, i, N);
        o.vx = vx * cr - vy * sr;
        o.vy = vx * sr + vy * cr;
        add(0, 0, o);
      }
    }
    if (c.planet) {
      const P = c.planet;
      const N = Math.round((P.n || 30) * mul);
      for (let i = 0; i < N; i++) {
        const o = shapeMotion(c, { size: P.size != null ? P.size : 1.5, decay: P.decay != null ? P.decay : [0.012, 0.02], grav: P.grav != null ? P.grav : 0.035 });
        o.color = ciPick(p, P.ci != null ? P.ci : 1, i, N);
        add(rnd(0, TAU), power * rnd(P.rMin != null ? P.rMin : 0.12, P.rMax != null ? P.rMax : 0.5), o);
      }
    }
    if (c.core) {
      for (let i = 0; i < c.core; i++) {
        const o = shapeMotion(c, { size: 2, decay: 0.02, grav: 0.035 });
        o.color = '#fff';
        add(rnd(0, TAU), power * 0.05, o);
      }
    }
  }

  // 11. 频闪类：全部闪烁火花，支持随机/环/网格/十字/星形/脉冲
  function genStrobe(c, E) {
    const add = E.add, p = E.p, power = E.power, wpow = E.wpow, mul = E.mul;
    if (c.classic) {
      const N = Math.round(94 * mul);
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * TAU + rnd(-0.1, 0.1);
        add(ang, power * rnd(0.2, 1.0), { twinkle: true, decay: rnd(0.014, 0.022), grav: 0.02, drag: 0.962, size: 1.5, streak: 1.2, life: 1, color: randCol(p) });
      }
      return;
    }
    const mode = c.mode || 'random';
    const N = Math.round((c.n || 100) * mul);
    const rMin = c.rMin != null ? c.rMin : 0.2, rMax = c.rMax != null ? c.rMax : 1.0;
    const ratio = c.ratio != null ? c.ratio : 1;
    const mk = (ang, sp, color) => {
      const o = shapeMotion(c, c.m || null);
      o.twinkle = true;
      o.color = color;
      add(ang, sp, o);
    };
    if (mode === 'ring') {
      for (let i = 0; i < N; i++) mk((i / N) * TAU + rnd(-0.03, 0.03), power * ratio * rnd(0.95, 1.05), ciPick(p, c.ci, i, N));
    } else if (mode === 'grid') {
      const gn = c.gridN || 10;
      const total = gn * gn;
      let idx = 0;
      for (let gy = 0; gy < gn; gy++) {
        for (let gx = 0; gx < gn; gx++) {
          const ux = (gx / (gn - 1)) * 2 - 1;
          const uy = (gy / (gn - 1)) * 2 - 1;
          const dist = Math.hypot(ux, uy);
          if (c.round && dist > 1.04) continue;
          const ang = Math.atan2(uy, ux);
          const sp = wpow * ratio * dist * 1.55 * rnd(0.96, 1.04);
          mk(ang, sp, ciPick(p, c.ci, idx, total));
          idx++;
        }
      }
    } else if (mode === 'cross') {
      const arms = c.arms || 4;
      const per = Math.max(1, Math.round(N / arms));
      let idx = 0;
      for (let a = 0; a < arms; a++) {
        const ang = (a / arms) * TAU + (c.rot || 0);
        for (let k = 0; k < per; k++) {
          const f = (k + 0.5) / per;
          mk(ang + rnd(-0.03, 0.03), power * ratio * (rMin + (rMax - rMin) * f), ciPick(p, c.ci, idx, N));
          idx++;
        }
      }
    } else if (mode === 'star') {
      const points = c.points || 5;
      const inner = c.inner != null ? c.inner : 0.45;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU;
        const r = starRadiusAt(a, points, inner) * wpow * ratio * 1.2;
        mk(a, r, ciPick(p, c.ci, i, N));
      }
    } else if (mode === 'pulse') {
      const n1 = Math.round(N * 0.55), n2 = N - n1;
      for (let i = 0; i < n1; i++) mk((i / n1) * TAU + rnd(-0.03, 0.03), power * ratio * rnd(0.95, 1.05), p[0]);
      for (let i = 0; i < n2; i++) mk((i / n2) * TAU + rnd(-0.03, 0.03), power * ratio * rnd(0.5, 0.6), p[1]);
    } else {
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * TAU + rnd(-0.1, 0.1);
        mk(ang, power * rnd(rMin, rMax), ciPick(p, c.ci, i, N));
      }
    }
  }

  // 12. 花环类：环上若干花朵节点 + 月桂叶 + 珠串
  function genWreath(c, E) {
    const add = E.add, p = E.p, power = E.power, mul = E.mul;
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const nodes = L.nodes || 12;
      const petals = L.petals != null ? L.petals : 6;
      const ringR = L.ringR != null ? L.ringR : 1.05;
      const petalR = L.petalR != null ? L.petalR : 0.12;
      const rot = L.rot != null ? L.rot : (L.off || 0);
      const rx = L.rx != null ? L.rx : 1, ry = L.ry != null ? L.ry : 1;
      for (let j = 0; j < nodes; j++) {
        const A = (j / nodes) * TAU + rot;
        const cx = Math.cos(A) * ringR * power * rx;
        const cy = Math.sin(A) * ringR * power * ry;
        const col = ciPick(p, L.ci, j, nodes);
        if (L.star) {
          const sn = L.starN || 10;
          for (let k = 0; k < sn; k++) {
            const B = (k / sn) * TAU;
            const rr = starRadiusAt(B, L.star, 0.45) * petalR * power;
            const o = shapeMotion(c, L.m);
            o.color = col;
            o.vx = cx + Math.cos(B) * rr;
            o.vy = cy + Math.sin(B) * rr;
            add(0, 0, o);
          }
        } else {
          for (let k = 0; k < petals; k++) {
            const B = (k / petals) * TAU + j * 0.7;
            const rr = petalR * power * rnd(0.85, 1.12);
            const o = shapeMotion(c, L.m);
            o.color = col;
            o.vx = cx + Math.cos(B) * rr;
            o.vy = cy + Math.sin(B) * rr;
            add(0, 0, o);
          }
        }
      }
      if (L.leaves) {
        const pairs = L.leaves === true ? nodes : L.leaves;
        const leafR = L.leafR != null ? L.leafR : 0.1;
        const leafCi = L.leafCi != null ? L.leafCi : 2;
        for (let j = 0; j < pairs; j++) {
          const A = (j / pairs) * TAU + rot + Math.PI / pairs;
          for (let side = -1; side <= 1; side += 2) {
            const rr = (ringR + side * leafR) * power;
            const o = shapeMotion(c, L.leafM);
            o.color = ciPick(p, leafCi, j, pairs);
            o.vx = Math.cos(A) * rr * rx;
            o.vy = Math.sin(A) * rr * ry;
            add(0, 0, o);
          }
        }
      }
      if (L.extra) {
        const ex = L.extra;
        const en = ex.n || 30;
        const er = (ex.ringR != null ? ex.ringR : 0.55) * power;
        for (let i = 0; i < en; i++) {
          const A = (i / en) * TAU + rot;
          const o = shapeMotion(c, L.m);
          o.color = ciPick(p, ex.ci, i, en);
          o.vx = Math.cos(A) * er;
          o.vy = Math.sin(A) * er;
          add(0, 0, o);
        }
      }
    }
  }

  // 13. 蝴蝶 / 双翼类：经典极坐标蝴蝶曲线 + 拉伸/旋转/双蝶/四翼
  function genButterfly(c, E) {
    const add = E.add, p = E.p, wpow = E.wpow, mul = E.mul, x = E.x, y = E.y, scale = E.scale;
    const layers = c.layers || [c];
    const pts = BUTTERFLY_PTS;
    const M = pts.length;
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const N = Math.round((L.n || 110) * mul);
      const rot = L.rot || 0, cr = Math.cos(rot), sr = Math.sin(rot);
      const rx = L.rx != null ? L.rx : 1, ry = L.ry != null ? L.ry : 1;
      const sc = wpow * (L.scale != null ? L.scale : 1.25);
      const off = L.off || 0;
      for (let i = 0; i < N; i++) {
        const idx = Math.floor(((i + off) / N) * M) % M;
        const q = pts[idx];
        const vx = q[0] * sc * rx, vy = q[1] * sc * ry;
        const o = shapeMotion(c, L.m);
        o.color = ciPick(p, L.ci, i, N);
        o.vx = vx * cr - vy * sr;
        o.vy = vx * sr + vy * cr;
        if (L.ox || L.oy) { o.x = x + (L.ox || 0) * wpow * 60; o.y = y + (L.oy || 0) * wpow * 60; }
        add(0, 0, o);
      }
    }
    if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2);
  }

  // 14. 雪花类：N 条主晶臂 + 分叉枝晶 + 菱形晶体
  function genSnowflake(c, E) {
    const add = E.add, p = E.p, wpow = E.wpow, mul = E.mul;
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const arms = L.arms || 6;
      const mainN = L.mainN || 8;
      const branchN = L.branchN || 3;
      const armLen = L.armLen != null ? L.armLen : 1.15;
      const branches = L.branches || [0.45, 0.72];
      const branchLen = L.branchLen != null ? L.branchLen : 0.42;
      const branchAngle = L.branchAngle != null ? L.branchAngle : 0.9;
      const rot = L.rot || 0;
      const sc = wpow * (L.scale != null ? L.scale : 1.2);
      const off = L.off || 0;
      for (let a = 0; a < arms; a++) {
        const armAng = (a / arms) * TAU + rot + off;
        const ax = Math.cos(armAng), ay = Math.sin(armAng);
        const col = ciPick(p, L.ci, a, arms);
        for (let k = 0; k < mainN; k++) {
          const f = (k + 0.5) / mainN;
          const o = shapeMotion(c, L.m);
          o.color = col;
          add(armAng, sc * armLen * f, o);
        }
        for (let bi = 0; bi < branches.length; bi++) {
          const bf = branches[bi];
          const baseSp = sc * armLen * bf;
          const blen = sc * armLen * branchLen * (1 - bf * 0.7);
          for (let side = -1; side <= 1; side += 2) {
            const bAng = armAng + side * branchAngle;
            const bx = Math.cos(bAng), by = Math.sin(bAng);
            for (let k = 0; k < branchN; k++) {
              const f2 = (k + 1) / branchN;
              const o = shapeMotion(c, L.m);
              o.color = L.ci2 != null ? ciPick(p, L.ci2, k, branchN) : col;
              o.vx = ax * baseSp + bx * blen * f2;
              o.vy = ay * baseSp + by * blen * f2;
              add(0, 0, o);
            }
          }
        }
        if (L.crystal) {
          const cx = ax * sc * armLen * 0.5, cy = ay * sc * armLen * 0.5;
          const cr2 = sc * 0.12;
          for (let k = 0; k < 4; k++) {
            const B = armAng + k * Math.PI / 2 + Math.PI / 4;
            const o = shapeMotion(c, L.m);
            o.color = ciPick(p, L.ci2 != null ? L.ci2 : 2, k, 4);
            o.vx = cx + Math.cos(B) * cr2;
            o.vy = cy + Math.sin(B) * cr2;
            add(0, 0, o);
          }
        }
      }
    }
    if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2, { size: 1.5, twinkle: true, decay: 0.016 });
  }

  // 15. 音符类：单音符 / 双连音符 / 三连音点集
  function genNote(c, E) {
    const add = E.add, p = E.p, wpow = E.wpow, mul = E.mul, x = E.x, y = E.y, scale = E.scale;
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const pts = NOTE_PTS[L.kind || c.kind || 'single'];
      const M = pts.length;
      const N = Math.round((L.n || 100) * mul);
      const rot = L.rot || 0, cr = Math.cos(rot), sr = Math.sin(rot);
      const rx = L.rx != null ? L.rx : 1, ry = L.ry != null ? L.ry : 1;
      const sc = wpow * (L.scale != null ? L.scale : 1.35);
      for (let i = 0; i < N; i++) {
        const idx = Math.floor((i / N) * M) % M;
        const q = pts[idx];
        const vx = q[0] * sc * rx, vy = q[1] * sc * ry;
        const o = shapeMotion(c, L.m);
        o.color = ciPick(p, L.ci, i, N);
        o.vx = vx * cr - vy * sr;
        o.vy = vx * sr + vy * cr;
        if (L.ox || L.oy) { o.x = x + (L.ox || 0) * wpow * 60; o.y = y + (L.oy || 0) * wpow * 60; }
        add(0, 0, o);
      }
    }
    if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2);
  }

  // 16. 云朵类：预置云朵轮廓（描边）或云团填充，支持双云/渐变
  function genCloud(c, E) {
    const add = E.add, p = E.p, wpow = E.wpow, mul = E.mul, x = E.x, y = E.y, scale = E.scale;
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const preset = CLOUD_PRESETS[L.preset || c.preset || 'classic'];
      const N = Math.round((L.n || 110) * mul);
      const rot = L.rot || 0, cr = Math.cos(rot), sr = Math.sin(rot);
      const rx = L.rx != null ? L.rx : 1, ry = L.ry != null ? L.ry : 1;
      const sc = wpow * (L.scale != null ? L.scale : 1.25);
      const fill = L.fill != null ? L.fill : c.fill;
      const gradX = L.ci === 'gradX' || c.ci === 'gradX';
      for (let i = 0; i < N; i++) {
        let qx, qy;
        if (fill) {
          const pf = preset.fill[Math.floor(Math.random() * preset.fill.length)];
          const a = rnd(0, TAU), rr = Math.sqrt(Math.random()) * pf[2];
          qx = pf[0] + Math.cos(a) * rr;
          qy = Math.min(preset.bottom, pf[1] + Math.sin(a) * rr * 0.85);
        } else {
          const pts = preset.outline;
          const idx = Math.floor((i / N) * pts.length) % pts.length;
          qx = pts[idx][0]; qy = pts[idx][1];
        }
        const vx = qx * sc * rx, vy = qy * sc * ry;
        const o = shapeMotion(c, L.m);
        if (gradX) o.color = p[Math.min(p.length - 1, Math.floor(clamp((qx + 0.85) / 1.7, 0, 0.999) * p.length))];
        else o.color = ciPick(p, L.ci, i, N);
        o.vx = vx * cr - vy * sr;
        o.vy = vx * sr + vy * cr;
        if (L.ox || L.oy) { o.x = x + (L.ox || 0) * wpow * 60; o.y = y + (L.oy || 0) * wpow * 60; }
        add(0, 0, o);
      }
    }
    if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2);
  }

  // 17. 锦鲤 / 鱼形类：鱼身 + 分叉尾鳍 + 背鳍/腹鳍，支持双鱼/渐变
  function genKoi(c, E) {
    const add = E.add, p = E.p, wpow = E.wpow, mul = E.mul, x = E.x, y = E.y, scale = E.scale;
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const pts = L._pts;
      const M = pts.length;
      const N = Math.max(1, Math.min(M, Math.round((L.n || M) * mul)));
      const rot = L.rot || 0, cr = Math.cos(rot), sr = Math.sin(rot);
      const rx = L.rx != null ? L.rx : 1, ry = L.ry != null ? L.ry : 1;
      const sc = wpow * (L.scale != null ? L.scale : 1.2);
      const grad = L.ci === 'grad' || c.ci === 'grad';
      for (let i = 0; i < N; i++) {
        const idx = N === M ? i : Math.floor((i / N) * M);
        const q = pts[idx];
        const vx = q[0] * sc * rx, vy = q[1] * sc * ry;
        const o = shapeMotion(c, L.m);
        if (grad) o.color = p[Math.min(p.length - 1, Math.floor(q[2] * p.length))];
        else o.color = ciPick(p, L.ci, i, N);
        o.vx = vx * cr - vy * sr;
        o.vy = vx * sr + vy * cr;
        if (L.ox || L.oy) { o.x = x + (L.ox || 0) * wpow * 60; o.y = y + (L.oy || 0) * wpow * 60; }
        add(0, 0, o);
      }
    }
    if (c.sparkle) {
      const S = c.sparkle;
      const N = Math.round((S.n || 20) * mul);
      for (let i = 0; i < N; i++) {
        const o = shapeMotion(c, { size: 1.3, twinkle: true, decay: 0.016 });
        o.color = ciPick(p, S.ci != null ? S.ci : 2, i, N);
        add(rnd(0, TAU), rnd(0.15, 0.65) * wpow * 1.2, o);
      }
    }
    if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2);
  }

  // 18. 祥云 / 中国结类：菱形盘长结与如意祥云点集
  function genKnot(c, E) {
    const add = E.add, p = E.p, wpow = E.wpow, mul = E.mul, x = E.x, y = E.y, scale = E.scale;
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const xiangyun = L.kind === 'xiangyun' || (!L.kind && c.kind === 'xiangyun');
      const pts = xiangyun ? XIANGYUN_PTS : KNOT_PTS;
      const M = pts.length;
      const N = Math.max(1, Math.min(M, Math.round((L.n || M) * mul)));
      const rot = L.rot || 0, cr = Math.cos(rot), sr = Math.sin(rot);
      const rx = L.rx != null ? L.rx : 1, ry = L.ry != null ? L.ry : 1;
      const sc = wpow * (L.scale != null ? L.scale : 1.15);
      for (let i = 0; i < N; i++) {
        const idx = N === M ? i : Math.floor((i / N) * M);
        const q = pts[idx];
        const vx = q[0] * sc * rx, vy = q[1] * sc * ry;
        const o = shapeMotion(c, L.m);
        o.color = ciPick(p, L.ci, i, N);
        o.vx = vx * cr - vy * sr;
        o.vy = vx * sr + vy * cr;
        if (L.ox || L.oy) { o.x = x + (L.ox || 0) * wpow * 60; o.y = y + (L.oy || 0) * wpow * 60; }
        add(0, 0, o);
      }
    }
    if (c.core) emitCore(c, E, c.core, c.coreCi != null ? c.coreCi : 2);
  }

  // 19. 彩虹拱类：多条同心圆弧色带 + 虹脚垂落火星 + 星点
  function genRainbow(c, E) {
    const add = E.add, p = E.p, wpow = E.wpow, mul = E.mul, x = E.x, y = E.y, scale = E.scale;
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const bands = L.bands || 6;
      const perBand = Math.max(2, Math.round((L.n || 18) * mul));
      const rMin = L.rMin != null ? L.rMin : 0.55, rMax = L.rMax != null ? L.rMax : 1.15;
      const a0 = L.a0 != null ? L.a0 : Math.PI, a1 = L.a1 != null ? L.a1 : TAU;
      const ys = L.yScale != null ? L.yScale : 1, xs = L.xScale != null ? L.xScale : 1;
      const rot = L.rot || 0, cr = Math.cos(rot), sr = Math.sin(rot);
      for (let b = 0; b < bands; b++) {
        const f = bands > 1 ? b / (bands - 1) : 0;
        const r = wpow * (rMin + (rMax - rMin) * f);
        const col = ciPick(p, L.ci != null ? L.ci : 'grad', b, bands);
        for (let i = 0; i < perBand; i++) {
          const a = a0 + (a1 - a0) * ((i + rnd(-0.25, 0.25)) / perBand);
          const vx = Math.cos(a) * r * xs, vy = Math.sin(a) * r * ys;
          const o = shapeMotion(c, L.m);
          o.color = col;
          o.vx = vx * cr - vy * sr;
          o.vy = vx * sr + vy * cr;
          if (L.ox || L.oy) { o.x = x + (L.ox || 0) * wpow * 60; o.y = y + (L.oy || 0) * wpow * 60; }
          add(0, 0, o);
        }
      }
    }
    if (c.drops) {
      const D = c.drops;
      const N = Math.round((D.n || 16) * mul);
      const L0 = (c.layers && c.layers[0]) || c;
      const rMax0 = L0.rMax != null ? L0.rMax : 1.15;
      const rEnd = wpow * rMax0;
      for (let side = -1; side <= 1; side += 2) {
        for (let i = 0; i < Math.round(N / 2); i++) {
          const o = shapeMotion(c, { grav: 0.09, decay: 0.012, streak: 2.6, size: [1.0, 2.0] });
          o.color = ciPick(p, D.ci != null ? D.ci : 0, i, N);
          o.x = x + side * rEnd * 40;
          o.y = y + rnd(-4, 6) * scale;
          o.vx = side * rnd(0.05, 0.35);
          o.vy = rnd(-0.2, 0.5);
          add(0, 0, o);
        }
      }
    }
    if (c.sparkle) {
      const S = c.sparkle;
      const N = Math.round((S.n || 24) * mul);
      for (let i = 0; i < N; i++) {
        const a = rnd(Math.PI, TAU);
        const rr = wpow * rnd(S.rMin != null ? S.rMin : 0.3, S.rMax != null ? S.rMax : 1.25);
        const o = shapeMotion(c, { size: 1.3, twinkle: true, decay: 0.016 });
        o.color = ciPick(p, S.ci != null ? S.ci : 2, i, N);
        add(a, rr, o);
      }
    }
  }

  // 20. 烟花瀑布类：沿水平线/拱线抛洒火花，高重力长拖尾下垂
  function genWaterfall(c, E) {
    const add = E.add, p = E.p, power = E.power, mul = E.mul, x = E.x, y = E.y, scale = E.scale;
    const layers = c.layers || [c];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const N = Math.round((L.n || 120) * mul);
      const width = (L.width != null ? L.width : 200) * scale;
      const spreadX = L.spreadX != null ? L.spreadX : 0.18;
      const upMin = L.upMin != null ? L.upMin : 0.25, upMax = L.upMax != null ? L.upMax : 0.65;
      const arc = L.arc != null ? L.arc : 0;
      const topY = (L.topY != null ? L.topY : -10) * scale;
      const gradX = L.ci === 'gradX' || c.ci === 'gradX';
      for (let i = 0; i < N; i++) {
        const u = N > 1 ? (i / (N - 1)) * 2 - 1 : 0;
        const ux = clamp(u + rnd(-0.04, 0.04), -1.05, 1.05);
        const o = shapeMotion(c, L.m);
        o.x = x + ux * width + rnd(-2, 2);
        o.y = y + topY - (arc ? Math.cos(clamp(ux, -1, 1) * Math.PI / 2) * arc * scale : 0) + rnd(-3, 3);
        o.vx = ux * spreadX * power * rnd(0.55, 1.0);
        o.vy = -power * rnd(upMin, upMax);
        if (gradX) o.color = p[Math.min(p.length - 1, Math.floor(clamp((ux + 1) / 2, 0, 0.999) * p.length))];
        else o.color = ciPick(p, L.ci, i, N);
        add(0, 0, o);
      }
    }
    if (c.sparkle) {
      const S = c.sparkle;
      const N = Math.round((S.n || 20) * mul);
      for (let i = 0; i < N; i++) {
        const o = shapeMotion(c, { size: 1.4, twinkle: true, decay: 0.016 });
        o.color = ciPick(p, S.ci != null ? S.ci : 2, i, N);
        o.x = x + rnd(-90, 90) * scale;
        o.y = y + rnd(-30, 30) * scale;
        o.vx = rnd(-0.3, 0.3); o.vy = rnd(-0.4, 0.3);
        add(0, 0, o);
      }
    }
  }

  /* ---------- 注册表：家族默认运动参数 + 每个造型的独有参数 ---------- */
  function registerShapes(family, list, gen, defaults) {
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (SHAPE_MAP[item.id]) throw new Error('重复的烟花造型 id: ' + item.id);
      const cfg = Object.assign({}, defaults, item, { family: family, gen: gen });
      SHAPE_REGISTRY.push(cfg);
      SHAPE_MAP[item.id] = cfg;
      SHAPE_NAMES[item.id] = item.name;
    }
  }

  // 1. 牡丹 / 圆形类（18）
  registerShapes('peony', [
    { id: 'circle', name: '经典牡丹', classic: true },
    { id: 'peony-gold', name: '金玉满堂', petals: 5, petalAmp: 0.22, layers: [{ n: 110, ratio: 1.55, rMin: 0.3, rMax: 1.05, ci: [0, 1, 2] }], core: 18, coreCi: 2 },
    { id: 'peony-crimson', name: '赤焰牡丹', petals: 7, petalAmp: 0.26, layers: [{ n: 116, ratio: 1.65, rMin: 0.25, rMax: 1.1, ci: [1, 0, 1] }], core: 16, coreCi: 0 },
    { id: 'peony-rose', name: '粉黛牡丹', petals: 6, petalAmp: 0.2, layers: [{ n: 104, ratio: 1.45, rMin: 0.28, rMax: 1.0, ci: [2, 1, 2] }], core: 20, coreCi: 2 },
    { id: 'peony-jade', name: '翠玉牡丹', petals: 8, petalAmp: 0.24, layers: [{ n: 112, ratio: 1.5, rMin: 0.3, rMax: 1.02, ci: [1, 2, 0] }], core: 14, coreCi: 1 },
    { id: 'peony-azure', name: '青蓝牡丹', petals: 5, petalAmp: 0.28, layers: [{ n: 108, ratio: 1.6, rMin: 0.26, rMax: 1.06, ci: [0, 2, 1] }], core: 18, coreCi: 2 },
    { id: 'peony-violet', name: '紫霞牡丹', petals: 9, petalAmp: 0.2, layers: [{ n: 118, ratio: 1.4, rMin: 0.24, rMax: 1.08, ci: [1, 2, 0] }], core: 16, coreCi: 2 },
    { id: 'peony-snow', name: '雪绒牡丹', petals: 6, petalAmp: 0.16, layers: [{ n: 120, ratio: 1.35, rMin: 0.2, rMax: 1.0, ci: [2, 0, 2], m: { grav: 0.018, drag: 0.982, decay: [0.006, 0.011] } }], core: 20, coreCi: 2 },
    { id: 'peony-rainbow', name: '七彩牡丹', petals: 7, petalAmp: 0.22, layers: [{ n: 126, ratio: 1.55, rMin: 0.26, rMax: 1.05, ci: 'grad' }], core: 16, coreCi: 2 },
    { id: 'peony-double', name: '重瓣牡丹', petals: 5, petalAmp: 0.2, layers: [{ n: 78, ratio: 1.62, rMin: 0.35, rMax: 1.05, ci: [0, 1] }, { n: 58, ratio: 0.95, rMin: 0.3, rMax: 0.85, ci: [1, 2], off: 0.4 }], core: 14, coreCi: 2 },
    { id: 'peony-triple', name: '三叠牡丹', petals: 6, petalAmp: 0.24, layers: [{ n: 64, ratio: 1.7, rMin: 0.4, rMax: 1.1, ci: [0, 1] }, { n: 50, ratio: 1.15, rMin: 0.35, rMax: 0.9, ci: [1, 2], off: 0.3 }, { n: 40, ratio: 0.65, rMin: 0.25, rMax: 0.75, ci: [2, 0], off: 0.6 }], core: 12, coreCi: 2 },
    { id: 'peony-swirl', name: '旋瓣牡丹', petals: 5, petalAmp: 0.18, layers: [{ n: 112, ratio: 1.55, rMin: 0.25, rMax: 1.05, ci: [0, 1, 2], twist: 0.55 }], core: 16, coreCi: 2 },
    { id: 'peony-wide', name: '满天星牡丹', petals: 0, layers: [{ n: 120, ratio: 1.9, rMin: 0.12, rMax: 1.28, ci: [0, 1, 2], m: { decay: [0.006, 0.01], drag: 0.985, streak: 2.2, size: [0.8, 1.8] } }] },
    { id: 'peony-dense', name: '锦簇牡丹', petals: 10, petalAmp: 0.3, layers: [{ n: 132, ratio: 1.1, rMin: 0.2, rMax: 0.72, ci: [0, 2, 1], m: { decay: [0.01, 0.016], size: [1.0, 2.2] } }], core: 24, coreCi: 2 },
    { id: 'peony-core', name: '金心牡丹', petals: 6, petalAmp: 0.2, layers: [{ n: 96, ratio: 1.5, rMin: 0.35, rMax: 1.0, ci: [0, 1] }], core: 40, coreCi: 0 },
    { id: 'peony-tilt', name: '斜风牡丹', petals: 4, petalAmp: 0.3, drift: [0.42, -0.2], layers: [{ n: 110, ratio: 1.55, rMin: 0.26, rMax: 1.04, ci: [0, 1, 2] }], core: 16, coreCi: 2 },
    { id: 'peony-fall', name: '落英牡丹', petals: 7, petalAmp: 0.24, layers: [{ n: 108, ratio: 1.5, rMin: 0.3, rMax: 1.0, ci: [1, 2, 0], m: { grav: 0.078, decay: [0.009, 0.014], drag: 0.97 } }], core: 12, coreCi: 1 },
    { id: 'peony-ice', name: '冰晶牡丹', petals: 8, petalAmp: 0.16, layers: [{ n: 114, ratio: 1.45, rMin: 0.22, rMax: 1.0, ci: [2, 0, 1], m: { grav: 0.015, drag: 0.985, decay: [0.006, 0.01], streak: 2.4, twinkle: true } }], core: 18, coreCi: 2 },
  ], genPeony, { decay: [0.008, 0.014], grav: 0.035, drag: 0.974, streak: 1.9, size: [0.9, 2.2], twinkleRate: 0.35 });

  // 2. 环类（17）
  registerShapes('ring', [
    { id: 'ring', name: '经典光环', classic: true, ringFlash: true },
    { id: 'double', name: '双环', legacyDouble: true, ringFlash: true },
    { id: 'ring-ellipse', name: '椭圆光环', layers: [{ n: 104, ratio: 1.55, rx: 1.18, ry: 0.72, ci: [0, 1, 2] }], sparkle: { n: 20, ci: 2 } },
    { id: 'ring-thin', name: '银丝环', layers: [{ n: 96, ratio: 1.5, ci: 2, m: { size: [0.8, 1.3], streak: 2.4, decay: [0.008, 0.012] } }], sparkle: { n: 20, ci: 0 } },
    { id: 'ring-thick', name: '光带环', layers: [{ n: 70, ratio: 1.56, ci: [0, 1] }, { n: 70, ratio: 1.42, ci: [1, 2] }], sparkle: { n: 16, ci: 2 } },
    { id: 'ring-dashed', name: '珠链环', layers: [{ n: 140, ratio: 1.5, mode: 'dashed', period: 10, gap: 4, ci: [0, 1, 2] }], sparkle: { n: 16, ci: 2 } },
    { id: 'ring-double-gold', name: '双金环', layers: [{ n: 84, ratio: 1.55, ci: 0 }, { n: 68, ratio: 1.05, ci: 1, off: 0.3 }], sparkle: { n: 20, ci: 2 } },
    { id: 'ring-triple', name: '三色环', layers: [{ n: 60, ratio: 1.62, ci: 0 }, { n: 54, ratio: 1.3, ci: 1, off: 0.2 }, { n: 46, ratio: 0.98, ci: 2, off: 0.4 }], sparkle: { n: 14, ci: 2 } },
    { id: 'ring-tilt', name: '斜月环', layers: [{ n: 104, ratio: 1.58, rx: 1.22, ry: 0.5, rot: -0.6, ci: [0, 1, 2] }], sparkle: { n: 18, ci: 2 } },
    { id: 'ring-diamond', name: '菱形环', layers: [{ n: 112, ratio: 1.55, mode: 'poly', sides: 4, perSide: 28, ci: [0, 1] }], sparkle: { n: 18, ci: 2 } },
    { id: 'ring-hex', name: '六角环', layers: [{ n: 120, ratio: 1.5, mode: 'poly', sides: 6, perSide: 20, ci: 'grad' }], sparkle: { n: 16, ci: 2 } },
    { id: 'ring-oct', name: '八角环', layers: [{ n: 120, ratio: 1.5, mode: 'poly', sides: 8, perSide: 15, ci: [0, 1, 2] }], sparkle: { n: 16, ci: 0 } },
    { id: 'ring-spiral', name: '涡旋环', layers: [{ n: 110, ratio: 1.6, spiral: true, spiralMin: 0.3, ci: 'grad' }], sparkle: { n: 16, ci: 2 } },
    { id: 'ring-breath', name: '呼吸环', layers: [{ n: 80, ratio: 1.45, ci: [0, 1] }, { n: 80, ratio: 1.28, ci: [1, 2], off: 0.15 }], sparkle: { n: 14, ci: 2 } },
    { id: 'ring-wide', name: '大光轮', layers: [{ n: 116, ratio: 1.95, ci: [0, 1, 2] }], sparkle: { n: 18, ci: 2 } },
    { id: 'ring-rainbow', name: '彩练环', layers: [{ n: 126, ratio: 1.55, ci: 'grad' }], sparkle: { n: 14, ci: 2 } },
    { id: 'ring-cross', name: '十字环', layers: [{ n: 96, ratio: 1.5, mode: 'cross', ci: [0, 1, 2], rayCi: 1 }], sparkle: { n: 14, ci: 2 } },
  ], genRing, { decay: [0.009, 0.014], grav: 0.03, drag: 0.974, streak: 1.9, size: [0.9, 2.2], twinkleRate: 0.35, ringFlash: true });

  // 3. 心形类（13）
  registerShapes('heart', [
    { id: 'heart', name: '经典爱心', classic: true },
    { id: 'heart-double', name: '双层爱心', layers: [{ n: 96, scale: 1.08, ci: [0, 1] }, { n: 64, scale: 0.62, ci: [1, 2], off: 0.2 }], core: 16, coreCi: 2 },
    { id: 'heart-outline', name: '描边爱心', layers: [{ n: 118, scale: 1.12, ci: [0, 1, 2], jitter: 0.025, m: { size: [0.8, 1.5], streak: 2.4 } }], core: 12, coreCi: 2 },
    { id: 'heart-filled', name: '实心爱心', layers: [{ n: 128, scale: 1.1, fill: true, ci: 'grad' }], core: 12, coreCi: 2 },
    { id: 'heart-grad', name: '渐变爱心', layers: [{ n: 110, scale: 1.1, ci: 'grad', jitter: 0.03 }], core: 14, coreCi: 2 },
    { id: 'heart-rainbow', name: '彩虹爱心', layers: [{ n: 114, scale: 1.08, fill: true, ci: 'grad' }, { n: 46, scale: 0.55, ci: [2, 0], fill: true }], core: 10, coreCi: 2 },
    { id: 'heart-tilt', name: '倾斜爱心', layers: [{ n: 110, scale: 1.1, rot: 0.55, ci: [0, 1, 2], jitter: 0.03 }], core: 14, coreCi: 2 },
    { id: 'heart-wide', name: '宽幅爱心', layers: [{ n: 112, scale: 1.05, rx: 1.32, ry: 0.86, ci: [1, 0, 2], jitter: 0.03 }], core: 14, coreCi: 2 },
    { id: 'heart-twin', name: '双心并蒂', layers: [{ n: 80, scale: 0.72, ox: -0.62, oy: -0.08, ci: [0, 1, 2] }, { n: 80, scale: 0.72, ox: 0.62, oy: 0.08, ci: [2, 1, 0], rot: 0.15 }], core: 12, coreCi: 2 },
    { id: 'heart-big', name: '大爱心', layers: [{ n: 140, scale: 1.42, ci: [0, 1, 2], jitter: 0.035, m: { decay: [0.006, 0.011] } }], core: 16, coreCi: 2 },
    { id: 'heart-small', name: '小心心', layers: [{ n: 118, scale: 0.72, ci: [2, 1, 0], fill: true }], core: 24, coreCi: 2 },
    { id: 'heart-glow', name: '心动光晕', layers: [{ n: 100, scale: 1.08, ci: [0, 1, 2], jitter: 0.04, m: { twinkle: true, decay: [0.006, 0.01] } }], core: 34, coreCi: 2 },
    { id: 'heart-rose', name: '玫瑰心语', layers: [{ n: 70, scale: 1.14, ci: [2, 1] }, { n: 56, scale: 0.82, ci: [1, 0], off: 0.2, rot: -0.15 }, { n: 40, scale: 0.5, ci: [0, 2], off: 0.4 }], core: 12, coreCi: 2 },
  ], genHeart, { decay: [0.007, 0.012], grav: 0.03, drag: 0.975, streak: 1.9, size: [0.9, 2.2], twinkleRate: 0.35, ringFlash: true });

  // 4. 星形类（15）
  registerShapes('star', [
    { id: 'star', name: '经典五角星', classic: true },
    { id: 'star-six', name: '六芒星', layers: [{ n: 110, points: 6, inner: 0.48, scale: 1.3, ci: [0, 1, 2] }], core: 14, coreCi: 2 },
    { id: 'star-seven', name: '七芒星', layers: [{ n: 112, points: 7, inner: 0.5, scale: 1.28, ci: 'grad' }], core: 14, coreCi: 2 },
    { id: 'star-eight', name: '八芒星', layers: [{ n: 116, points: 8, inner: 0.52, scale: 1.28, ci: [1, 2, 0] }], core: 14, coreCi: 2 },
    { id: 'star-four', name: '四角星', layers: [{ n: 104, points: 4, inner: 0.34, scale: 1.42, ci: [0, 1, 2] }], core: 18, coreCi: 2 },
    { id: 'star-double', name: '双层星', layers: [{ n: 92, points: 5, inner: 0.45, scale: 1.3, ci: [0, 1] }, { n: 64, points: 5, inner: 0.45, scale: 0.68, ci: [1, 2], off: Math.PI / 5 }], core: 14, coreCi: 2 },
    { id: 'star-outline', name: '空心星', layers: [{ n: 124, points: 5, inner: 0.42, scale: 1.32, ci: [0, 1, 2], jitter: 0.02, m: { size: [0.8, 1.5], streak: 2.4 } }], core: 10, coreCi: 2 },
    { id: 'star-filled', name: '实心星', layers: [{ n: 130, points: 5, inner: 0.45, scale: 1.28, fill: true, ci: 'grad' }], core: 12, coreCi: 2 },
    { id: 'star-gold', name: '金星闪耀', layers: [{ n: 112, points: 5, inner: 0.46, scale: 1.34, ci: [0, 1, 2], m: { twinkle: true } }], core: 22, coreCi: 0 },
    { id: 'star-cyan', name: '冰晶星', layers: [{ n: 108, points: 6, inner: 0.4, scale: 1.34, ci: [2, 0, 1], m: { twinkle: true, grav: 0.02, drag: 0.98 } }], core: 22, coreCi: 2 },
    { id: 'star-rose', name: '玫瑰星', layers: [{ n: 116, points: 5, inner: 0.5, scale: 1.26, fill: true, ci: [2, 1, 0], jitter: 0.05 }], core: 16, coreCi: 2 },
    { id: 'star-tilt', name: '斜辉星', layers: [{ n: 110, points: 5, inner: 0.45, scale: 1.32, rot: 0.35, drift: [0.3, -0.18], ci: [0, 1, 2] }], core: 14, coreCi: 2 },
    { id: 'star-twin', name: '双子星', layers: [{ n: 80, points: 5, inner: 0.45, scale: 0.82, ox: -0.58, oy: -0.15, ci: [0, 1, 2] }, { n: 80, points: 5, inner: 0.45, scale: 0.82, ox: 0.58, oy: 0.15, rot: 0.3, ci: [2, 1, 0] }], core: 12, coreCi: 2 },
    { id: 'star-core', name: '星核', layers: [{ n: 96, points: 5, inner: 0.44, scale: 1.3, ci: [0, 1] }], core: 46, coreCi: 2 },
    { id: 'star-rainbow', name: '彩虹星', layers: [{ n: 126, points: 8, inner: 0.5, scale: 1.3, ci: 'grad' }], core: 12, coreCi: 2 },
  ], genStar, { decay: [0.008, 0.013], grav: 0.035, drag: 0.972, streak: 1.8, size: [0.9, 2.3], twinkleRate: 0.35 });

  // 5. 螺旋 / 玫瑰线 / 星系类（18）
  registerShapes('spiral', [
    { id: 'spiral', name: '三臂螺旋', classic: true },
    { id: 'spiral-four', name: '四臂螺旋', mode: 'spiral', arms: 4, perArm: 28, twist: 2.4, rMin: 0.22, rMax: 1.05, ci: [0, 1, 2], grav: 0.028 },
    { id: 'spiral-five', name: '五臂螺旋', mode: 'spiral', arms: 5, perArm: 24, twist: 2.0, rMin: 0.2, rMax: 1.0, ci: [1, 2, 0], grav: 0.028 },
    { id: 'spiral-six', name: '六臂螺旋', mode: 'spiral', arms: 6, perArm: 22, twist: 1.7, rMin: 0.18, rMax: 0.98, ci: [0, 1, 2], grav: 0.028 },
    { id: 'rose-2', name: '玫瑰线·双瓣', mode: 'rose', petals: 2, n: 120, ratio: 1.2, ci: [0, 1, 2], grav: 0.025 },
    { id: 'rose-3', name: '玫瑰线·三瓣', mode: 'rose', petals: 3, n: 126, ratio: 1.2, ci: 'grad', grav: 0.025 },
    { id: 'rose-4', name: '玫瑰线·四瓣', mode: 'rose', petals: 4, n: 128, ratio: 1.2, ci: [1, 2, 0], grav: 0.025 },
    { id: 'rose-5', name: '玫瑰线·五瓣', mode: 'rose', petals: 5, n: 130, ratio: 1.2, ci: 'grad', rot: 0.2, grav: 0.025 },
    { id: 'rose-6', name: '玫瑰线·六瓣', mode: 'rose', petals: 6, n: 132, ratio: 1.22, ci: [0, 2, 1], grav: 0.025 },
    { id: 'rose-7', name: '玫瑰线·七瓣', mode: 'rose', petals: 7, n: 134, ratio: 1.22, ci: 'grad', rot: 0.15, grav: 0.025 },
    { id: 'rose-8', name: '玫瑰线·八瓣', mode: 'rose', petals: 8, n: 136, ratio: 1.25, ci: [2, 1, 0], grav: 0.025 },
    { id: 'galaxy', name: '星河漩涡', mode: 'galaxy', arms: 2, perArm: 62, twist: 4.2, rMin: 0.08, rMax: 1.15, ci: 'grad', core: 20, coreCi: 2, grav: 0.02 },
    { id: 'galaxy-four', name: '四臂星系', mode: 'galaxy', arms: 4, perArm: 34, twist: 3.4, rMin: 0.1, rMax: 1.12, ci: 'grad', core: 16, coreCi: 2, grav: 0.02 },
    { id: 'vortex', name: '时空涡旋', mode: 'galaxy', arms: 2, perArm: 64, twist: 5.4, rMin: 0.05, rMax: 1.05, ci: [0, 1, 2], grav: 0.015, drag: 0.985, decay: [0.006, 0.01] },
    { id: 'pinwheel', name: '四叶风车', mode: 'spiral', arms: 4, perArm: 28, twist: 0.55, rMin: 0.16, rMax: 1.12, ci: [0, 1, 2], grav: 0.028 },
    { id: 'pinwheel-gold', name: '金风车', mode: 'spiral', arms: 6, perArm: 22, twist: 0.35, rMin: 0.14, rMax: 1.05, ci: [0, 1, 0], grav: 0.028 },
    { id: 'spiral-rainbow', name: '七彩螺旋', mode: 'spiral', arms: 4, perArm: 32, twist: 2.8, rMin: 0.18, rMax: 1.1, ci: 'grad', grav: 0.028 },
    { id: 'spiral-ring', name: '螺旋光环', mode: 'spiral', arms: 3, perArm: 24, twist: 2.2, rMin: 0.22, rMax: 0.9, ci: [0, 1], ring: { n: 56, ratio: 1.16, ci: 'grad' }, grav: 0.028 },
  ], genSpiral, { decay: [0.008, 0.012], grav: 0.035, drag: 0.972, streak: 2.0, size: [0.9, 2.3], twinkleRate: 0.35 });

  // 6. 菊花射线类（14）
  registerShapes('chrysanthemum', [
    { id: 'chrysanthemum', name: '经典金菊', classic: true },
    { id: 'chrysanthemum-gold', name: '金菊·九重', rays: 36, perRay: 4, rMin: 0.3, rMax: 1.05, ci: [0, 1, 2], jit: 0.04 },
    { id: 'chrysanthemum-silver', name: '银菊·流霜', rays: 32, perRay: 4, rMin: 0.28, rMax: 1.0, ci: [2, 0, 1], m: { size: [0.9, 1.8], streak: 2.4, twinkleRate: 0.4 } },
    { id: 'chrysanthemum-red', name: '赤菊·烈焰', rays: 34, perRay: 4, rMin: 0.32, rMax: 1.1, ci: [1, 0, 1], m: { grav: 0.07 } },
    { id: 'chrysanthemum-cyan', name: '青菊·冰魄', rays: 30, perRay: 4, rMin: 0.25, rMax: 1.05, ci: [2, 1, 0], m: { grav: 0.03, drag: 0.982, twinkle: true } },
    { id: 'chrysanthemum-rainbow', name: '彩菊·霓裳', rays: 40, perRay: 3, rMin: 0.3, rMax: 1.08, ci: 'grad' },
    { id: 'chrysanthemum-double', name: '重瓣菊', layers: [{ rays: 22, perRay: 4, rMin: 0.35, rMax: 1.1, ci: [0, 1] }, { rays: 18, perRay: 3, rMin: 0.2, rMax: 0.72, ci: [1, 2], off: 0.12 }] },
    { id: 'chrysanthemum-triple', name: '三层菊', layers: [{ rays: 18, perRay: 3, rMin: 0.45, rMax: 1.12, ci: [0, 1] }, { rays: 16, perRay: 3, rMin: 0.3, rMax: 0.85, ci: [1, 2], off: 0.1 }, { rays: 14, perRay: 2, rMin: 0.2, rMax: 0.6, ci: [2, 0], off: 0.2 }] },
    { id: 'chrysanthemum-dense', name: '密菊·繁星', rays: 46, perRay: 3, rMin: 0.32, rMax: 1.05, ci: [0, 1, 2], jit: 0.03 },
    { id: 'chrysanthemum-sparse', name: '疏菊·长芒', rays: 22, perRay: 5, rMin: 0.3, rMax: 1.28, ci: [0, 1, 2], jit: 0.02, m: { streak: 3.4, decay: [0.0045, 0.008] } },
    { id: 'chrysanthemum-curl', name: '卷瓣菊', rays: 32, perRay: 4, rMin: 0.28, rMax: 1.05, ci: 'grad', curl: 0.5 },
    { id: 'chrysanthemum-burst', name: '爆裂菊', rays: 38, perRay: 3, rMin: 0.35, rMax: 1.08, ci: [1, 2, 0], m: { grav: 0.085, decay: [0.009, 0.014], drag: 0.968 } },
    { id: 'chrysanthemum-ring', name: '菊环', rays: 30, perRay: 3, rMin: 0.3, rMax: 0.95, ci: [0, 1, 2], ring: { n: 46, ratio: 1.25, ci: 'grad' } },
    { id: 'chrysanthemum-tip', name: '垂珠菊', rays: 30, perRay: 4, rMin: 0.28, rMax: 1.05, ci: [0, 1, 0], tip: 0.8, m: { grav: 0.06 } },
  ], genChrysanthemum, { decay: [0.0055, 0.0095], grav: 0.05, drag: 0.976, streak: 2.7, size: [1.1, 2.2], twinkleRate: 0.15 });

  // 7. 垂柳类（12）
  registerShapes('willow', [
    { id: 'willow', name: '经典垂柳', classic: true },
    { id: 'willow-gold', name: '金柳垂丝', layers: [{ n: 110, rMin: 0.28, rMax: 0.88, ci: [0, 1, 2] }] },
    { id: 'willow-silver', name: '银柳飞雪', layers: [{ n: 100, rMin: 0.25, rMax: 0.82, ci: [2, 0, 2], m: { size: [0.9, 1.8], twinkle: true } }] },
    { id: 'willow-crimson', name: '红柳染霞', layers: [{ n: 104, rMin: 0.3, rMax: 0.9, ci: [1, 0, 1] }] },
    { id: 'willow-emerald', name: '绿柳含烟', layers: [{ n: 108, rMin: 0.26, rMax: 0.86, ci: [1, 2, 0], m: { grav: 0.05, drag: 0.988 } }] },
    { id: 'willow-violet', name: '紫柳凝雾', layers: [{ n: 106, rMin: 0.25, rMax: 0.84, ci: [1, 2, 0], m: { grav: 0.068, drag: 0.982 } }] },
    { id: 'willow-double', name: '双层垂柳', layers: [{ n: 68, rMin: 0.45, rMax: 0.92, ci: [0, 1] }, { n: 56, rMin: 0.2, rMax: 0.55, ci: [1, 2] }] },
    { id: 'willow-long', name: '长柳垂丝', layers: [{ n: 96, rMin: 0.3, rMax: 0.9, ci: [0, 1, 2], m: { life: 1.4, grav: 0.075, streak: 4.0, decay: [0.0032, 0.0055], drag: 0.988 } }] },
    { id: 'willow-short', name: '短柳飞絮', layers: [{ n: 112, rMin: 0.25, rMax: 0.78, ci: [0, 2, 1], m: { life: 0.8, grav: 0.085, decay: [0.008, 0.012], streak: 2.4 } }] },
    { id: 'willow-wide', name: '漫天柳', layers: [{ n: 120, rMin: 0.18, rMax: 1.15, ci: [0, 1, 2], m: { grav: 0.055 } }] },
    { id: 'willow-rain', name: '流星柳雨', layers: [{ n: 114, rMin: 0.22, rMax: 0.8, ci: [0, 1, 2], m: { grav: 0.105, decay: [0.0075, 0.011], streak: 4.2, drag: 0.988 } }] },
    { id: 'willow-fountain', name: '柳瀑', layers: [{ n: 124, rMin: 0.15, rMax: 0.72, ci: 'grad', m: { grav: 0.08, streak: 3.6, decay: [0.0045, 0.0075] } }] },
  ], genWillow, { decay: [0.0042, 0.0075], grav: 0.06, drag: 0.985, streak: 3.2, size: [1.0, 2.1], twinkleRate: 0.2 });

  // 8. 棕榈类（12）
  registerShapes('palm', [
    { id: 'palm', name: '经典棕榈', classic: true },
    { id: 'palm-six', name: '六叶棕榈', arms: 6, perArm: 14, lenMin: 0.95, lenMax: 1.18, ci: [0, 1, 2] },
    { id: 'palm-eight', name: '八叶棕榈', arms: 8, perArm: 11, lenMin: 0.9, lenMax: 1.12, ci: [0, 1] },
    { id: 'palm-ten', name: '十叶棕榈', arms: 10, perArm: 9, lenMin: 0.85, lenMax: 1.08, ci: [1, 2, 0] },
    { id: 'palm-twelve', name: '十二叶棕榈', arms: 12, perArm: 8, lenMin: 0.8, lenMax: 1.0, ci: [0, 1, 2] },
    { id: 'palm-gold', name: '金棕榈', arms: 8, perArm: 10, lenMin: 1.0, lenMax: 1.22, ci: [0, 1, 2], curve: 0.15, core: 20, coreCi: 2 },
    { id: 'palm-silver', name: '银棕榈', arms: 10, perArm: 8, lenMin: 0.82, lenMax: 1.02, ci: [2, 0, 1], curve: -0.12 },
    { id: 'palm-red', name: '火棕榈', arms: 7, perArm: 12, lenMin: 1.05, lenMax: 1.3, ci: [1, 0, 2], curve: 0.28, grav: 0.075 },
    { id: 'palm-cyan', name: '蓝棕榈', arms: 12, perArm: 7, lenMin: 0.78, lenMax: 0.98, ci: [2, 1, 0], curve: -0.22 },
    { id: 'palm-curve', name: '弯叶棕榈', arms: 9, perArm: 10, lenMin: 0.9, lenMax: 1.15, ci: [0, 1, 2], curve: 0.55 },
    { id: 'palm-double', name: '双层棕榈', layers: [{ arms: 8, perArm: 8, lenMin: 0.95, lenMax: 1.15, ci: [0, 1], curve: 0.2 }, { arms: 8, perArm: 6, lenMin: 0.5, lenMax: 0.7, ci: [1, 2], curve: -0.15, off: 0.2 }] },
    { id: 'palm-core', name: '棕榈之心', arms: 9, perArm: 9, lenMin: 0.88, lenMax: 1.1, ci: [0, 1, 2], core: 34, coreCi: 2 },
  ], genPalm, { decay: [0.006, 0.009], grav: 0.06, drag: 0.978, streak: 3.2, size: 2.4, life: 1.15, twinkle: false });

  // 9. 十字分裂类（12）
  registerShapes('crossette', [
    { id: 'crossette', name: '经典十字分裂', classic: true },
    { id: 'crossette-eight', name: '八向分裂', layers: [{ n: 28, rMin: 0.85, rMax: 1.05, ci: [0, 1, 2], splitN: 8, splitAt: 0.56, splitCi: [1, 2, 0], splitSpeed: [1.2, 2.0] }], core: 52, coreCi: 2 },
    { id: 'crossette-six', name: '六向分裂', layers: [{ n: 32, rMin: 0.86, rMax: 1.04, ci: [0, 1, 2], splitN: 6, splitAt: 0.6, splitCi: [1, 0, 2], splitSpeed: [1.4, 2.3] }], core: 48, coreCi: 2 },
    { id: 'crossette-double', name: '双层分裂', layers: [{ n: 26, rMin: 0.95, rMax: 1.08, ci: [0, 1], splitN: 4, splitAt: 0.58, splitCi: [1, 0] }, { n: 26, rMin: 0.55, rMax: 0.68, ci: [1, 2], splitN: 4, splitAt: 0.5, splitCi: [2, 1], off: 0.12 }], core: 28, coreCi: 2 },
    { id: 'crossette-triple', name: '三重分裂', layers: [{ n: 20, rMin: 1.0, rMax: 1.12, ci: [0, 1], splitN: 4, splitAt: 0.6, splitCi: [1, 0] }, { n: 18, rMin: 0.68, rMax: 0.78, ci: [1, 2], splitN: 4, splitAt: 0.54, splitCi: [2, 1], off: 0.15 }, { n: 16, rMin: 0.4, rMax: 0.5, ci: [2, 0], splitN: 4, splitAt: 0.48, splitCi: [0, 2], off: 0.3 }], core: 28, coreCi: 2 },
    { id: 'crossette-gold', name: '金十字', layers: [{ n: 34, rMin: 0.9, rMax: 1.06, ci: [0, 1, 2], splitN: 4, splitAt: 0.52, splitCi: [2, 1, 0], splitSpeed: [1.6, 2.6], size: [1.8, 2.6] }], core: 48, coreCi: 2 },
    { id: 'crossette-cyan', name: '冰十字', layers: [{ n: 30, rMin: 0.88, rMax: 1.05, ci: [2, 0, 1], splitN: 4, splitAt: 0.62, splitCi: [2, 1, 0], splitSpeed: [1.8, 2.8], splitDecay: [0.02, 0.03] }], core: 52, coreCi: 2 },
    { id: 'crossette-pink', name: '粉十字', layers: [{ n: 28, rMin: 0.86, rMax: 1.04, ci: [2, 1, 0], splitN: 6, splitAt: 0.62, splitCi: [2, 0, 1], splitSpeed: [1.3, 2.2] }], core: 52, coreCi: 2 },
    { id: 'crossette-rainbow', name: '彩虹十字', layers: [{ n: 34, rMin: 0.88, rMax: 1.06, ci: 'grad', splitN: 4, splitAt: 0.56, splitCi: 'grad', splitSpeed: [1.4, 2.4] }], core: 46, coreCi: 2 },
    { id: 'crossette-wide', name: '满天十字', layers: [{ n: 38, rMin: 0.75, rMax: 1.2, ci: [0, 1, 2], splitN: 4, splitAt: 0.55, splitCi: [1, 2, 0], splitSpeed: [1.4, 2.4] }], core: 44, coreCi: 2 },
    { id: 'crossette-dense', name: '密雨十字', layers: [{ n: 40, rMin: 0.88, rMax: 1.04, ci: [0, 1, 2], splitN: 4, splitAt: 0.5, splitCi: [1, 2, 0], splitSpeed: [1.2, 2.0], m: { decay: [0.009, 0.013] } }], core: 42, coreCi: 2 },
    { id: 'crossette-star', name: '星芒分裂', layers: [{ n: 26, rMin: 0.9, rMax: 1.06, ci: [0, 1, 2], splitN: 8, splitAt: 0.55, splitCi: [2, 1, 0], splitSpeed: [2.0, 3.0], splitDecay: [0.022, 0.03], splitSize: [1.2, 1.8] }], core: 56, coreCi: 2 },
  ], genCrossette, { decay: 0.011, grav: 0.028, drag: 0.979, streak: 2.6, size: 2.0, twinkleRate: 0.35 });

  // 10. 土星类（12）
  registerShapes('saturn', [
    { id: 'saturn', name: '经典土星', classic: true },
    { id: 'saturn-tilt', name: '斜环土星', layers: [{ n: 96, ratio: 1.95, rx: 1.3, ry: 0.55, rot: 0.55, ci: [0, 1] }], planet: { n: 30, rMin: 0.12, rMax: 0.5, ci: 1 }, core: 8 },
    { id: 'saturn-vertical', name: '竖环土星', layers: [{ n: 96, ratio: 1.9, rx: 0.5, ry: 1.28, rot: 0, ci: [0, 2] }], planet: { n: 30, rMin: 0.12, rMax: 0.48, ci: 1 }, core: 8 },
    { id: 'saturn-double', name: '双环土星', layers: [{ n: 74, ratio: 1.95, ci: [0, 1] }, { n: 54, ratio: 1.45, ci: [1, 2], off: 0.1 }], planet: { n: 28, rMin: 0.12, rMax: 0.5, ci: 2 }, core: 8 },
    { id: 'saturn-triple', name: '三环土星', layers: [{ n: 58, ratio: 2.05, ci: 0 }, { n: 48, ratio: 1.7, ci: 1, off: 0.15 }, { n: 40, ratio: 1.35, ci: 2, off: 0.3 }], planet: { n: 24, rMin: 0.1, rMax: 0.45, ci: 1 }, core: 8 },
    { id: 'saturn-gold', name: '黄金土星', layers: [{ n: 96, ratio: 1.95, rx: 1.15, ry: 0.72, rot: -0.25, ci: [0, 1, 2] }], planet: { n: 34, rMin: 0.15, rMax: 0.55, ci: 0 }, core: 10 },
    { id: 'saturn-cyan', name: '冰蓝土星', layers: [{ n: 94, ratio: 1.9, rx: 1.22, ry: 0.62, rot: 0.2, ci: [2, 0, 1], m: { twinkle: true, grav: 0.02, drag: 0.982 } }], planet: { n: 32, rMin: 0.12, rMax: 0.5, ci: 2 }, core: 10 },
    { id: 'saturn-rose', name: '玫瑰土星', layers: [{ n: 98, ratio: 1.95, rx: 1.1, ry: 0.8, rot: -0.4, ci: [2, 1, 0] }], planet: { n: 30, rMin: 0.12, rMax: 0.52, ci: 2 }, core: 8 },
    { id: 'saturn-rainbow', name: '彩虹土星', layers: [{ n: 104, ratio: 1.95, ci: 'grad' }], planet: { n: 32, rMin: 0.12, rMax: 0.5, ci: 'grad' }, core: 8 },
    { id: 'saturn-dense', name: '密环土星', layers: [{ n: 72, ratio: 1.98, ci: [0, 1] }, { n: 52, ratio: 1.62, ci: [1, 2], off: 0.12 }], planet: { n: 36, rMin: 0.1, rMax: 0.52, ci: 2 }, core: 8 },
    { id: 'saturn-mini', name: '迷你土星', layers: [{ n: 78, ratio: 1.55, rx: 1.1, ry: 0.65, ci: [0, 1, 2] }], planet: { n: 24, rMin: 0.08, rMax: 0.34, ci: 1 }, core: 8 },
    { id: 'saturn-core', name: '巨核土星', layers: [{ n: 86, ratio: 2.0, rx: 1.2, ry: 0.6, rot: 0.35, ci: [0, 1, 2] }], planet: { n: 52, rMin: 0.15, rMax: 0.68, ci: 1 }, core: 12 },
  ], genSaturn, { decay: [0.008, 0.013], grav: 0.035, drag: 0.972, streak: 1.8, size: [0.9, 2.3], twinkleRate: 0.35, ringFlash: true });

  // 11. 频闪类（12）
  registerShapes('strobe', [
    { id: 'strobe', name: '经典频闪', classic: true },
    { id: 'strobe-ring', name: '环状频闪', mode: 'ring', n: 110, ratio: 1.5, ci: [0, 1, 2] },
    { id: 'strobe-grid', name: '网格频闪', mode: 'grid', gridN: 10, ratio: 1.1, ci: [0, 1, 2] },
    { id: 'strobe-cross', name: '十字频闪', mode: 'cross', n: 104, arms: 4, ratio: 1.25, rMin: 0.02, rMax: 1.05, ci: [0, 1, 2] },
    { id: 'strobe-gold', name: '金色频闪', mode: 'random', n: 104, ci: [0, 1], rMin: 0.25, rMax: 1.0 },
    { id: 'strobe-cyan', name: '冰蓝频闪', mode: 'ring', n: 100, ratio: 1.35, ci: [2, 0, 1], m: { decay: [0.016, 0.024] } },
    { id: 'strobe-rose', name: '玫红频闪', mode: 'random', n: 112, ci: [2, 1], rMin: 0.2, rMax: 1.05 },
    { id: 'strobe-rainbow', name: '彩虹频闪', mode: 'grid', gridN: 11, ratio: 1.1, ci: 'grad', round: true },
    { id: 'strobe-dense', name: '密集频闪', mode: 'random', n: 142, rMin: 0.15, rMax: 1.0, ci: [0, 1, 2] },
    { id: 'strobe-wide', name: '漫天频闪', mode: 'random', n: 122, rMin: 0.35, rMax: 1.25, ci: [0, 2, 1], m: { drag: 0.972, decay: [0.012, 0.018] } },
    { id: 'strobe-star', name: '星形频闪', mode: 'star', n: 116, points: 5, inner: 0.42, ratio: 1.55, ci: 'grad' },
    { id: 'strobe-pulse', name: '脉冲频闪', mode: 'pulse', n: 112, ratio: 1.5 },
  ], genStrobe, { decay: [0.014, 0.022], grav: 0.02, drag: 0.962, streak: 1.2, size: 1.5, twinkle: true });

  // 12. 花环类（12）
  registerShapes('wreath', [
    { id: 'wreath-gold', name: '金桂花环', nodes: 12, petals: 6, ringR: 1.05, petalR: 0.13, ci: [0, 1, 2], leaves: true, leafR: 0.12, leafCi: 1 },
    { id: 'wreath-rose', name: '玫瑰花花环', nodes: 10, petals: 8, ringR: 1.02, petalR: 0.15, ci: [2, 1, 0], leaves: true, leafR: 0.11, leafCi: 2 },
    { id: 'wreath-rainbow', name: '彩虹花环', nodes: 12, petals: 6, ringR: 1.05, petalR: 0.13, ci: 'grad', leaves: true, leafR: 0.12, leafCi: 'grad' },
    { id: 'wreath-double', name: '双圈花环', layers: [{ nodes: 12, petals: 5, ringR: 1.1, petalR: 0.12, ci: [0, 1, 2], leaves: true, leafR: 0.1 }, { nodes: 8, petals: 5, ringR: 0.62, petalR: 0.1, ci: [1, 2, 0], off: 0.25 }] },
    { id: 'wreath-triple', name: '三圈花环', layers: [{ nodes: 10, petals: 4, ringR: 1.12, petalR: 0.1, ci: [0, 1] }, { nodes: 8, petals: 4, ringR: 0.78, petalR: 0.09, ci: [1, 2], off: 0.2 }, { nodes: 6, petals: 4, ringR: 0.46, petalR: 0.08, ci: [2, 0], off: 0.4 }] },
    { id: 'wreath-leaf', name: '月桂叶环', layers: [{ nodes: 16, petals: 3, ringR: 1.05, petalR: 0.09, ci: [1, 2], leaves: 32, leafR: 0.12, leafCi: [0, 1] }] },
    { id: 'wreath-petal', name: '花瓣环', nodes: 8, petals: 10, ringR: 1.02, petalR: 0.16, ci: 'grad', leaves: true, leafR: 0.1, leafCi: 2 },
    { id: 'wreath-garland', name: '彩带花环', layers: [{ nodes: 10, petals: 4, ringR: 1.02, petalR: 0.12, ci: 'grad', extra: { n: 48, ringR: 0.86, ci: [0, 1, 2] } }] },
    { id: 'wreath-star', name: '星星花环', nodes: 12, petals: 6, ringR: 1.05, petalR: 0.16, star: 5, starN: 10, ci: 'grad', leaves: true, leafR: 0.1, leafCi: 2 },
    { id: 'wreath-dotted', name: '珠串花环', layers: [{ nodes: 8, petals: 5, ringR: 1.02, petalR: 0.12, ci: [0, 1, 2] }, { nodes: 44, petals: 1, ringR: 0.86, petalR: 0.03, ci: [2, 0, 1], off: 0.1 }] },
    { id: 'wreath-bloom', name: '繁花花环', nodes: 16, petals: 5, ringR: 1.06, petalR: 0.12, ci: [0, 2, 1], leaves: 24, leafR: 0.1, leafCi: 2 },
    { id: 'wreath-snow', name: '霜雪花环', nodes: 12, petals: 6, ringR: 1.02, petalR: 0.12, ci: [2, 0, 1], star: 6, starN: 10, leaves: true, leafR: 0.11, leafCi: 2, m: { twinkle: true, grav: 0.02, drag: 0.982 } },
  ], genWreath, { decay: [0.009, 0.014], grav: 0.035, drag: 0.974, streak: 1.9, size: [0.9, 2.0], twinkleRate: 0.25 });

  // 13. 蝴蝶 / 双翼类（12）
  registerShapes('butterfly', [
    { id: 'butterfly-gold', name: '金翼蝴蝶', n: 124, scale: 1.28, ci: [0, 1, 2] },
    { id: 'butterfly-blue', name: '蓝闪蝶', n: 116, scale: 1.24, rot: 0.12, ci: [2, 0, 1] },
    { id: 'butterfly-rose', name: '粉蝶', n: 112, scale: 1.18, ci: [2, 1, 0], ry: 0.92 },
    { id: 'butterfly-jade', name: '翠蝶', n: 120, scale: 1.22, ci: [1, 0, 2], ry: 1.12, rx: 0.95 },
    { id: 'butterfly-violet', name: '紫蝶', n: 114, scale: 1.22, ci: [1, 2, 0], rx: 1.12 },
    { id: 'butterfly-rainbow', name: '七彩蝶', n: 132, scale: 1.28, ci: 'grad' },
    { id: 'butterfly-double', name: '双蝶', layers: [{ n: 78, scale: 0.82, ox: -0.6, oy: -0.34, rot: 0.2, ci: [0, 1, 2] }, { n: 78, scale: 0.82, ox: 0.6, oy: 0.34, rot: -0.2, ci: [2, 1, 0] }], core: 12, coreCi: 2 },
    { id: 'butterfly-wide', name: '大翼蝶', n: 126, scale: 1.26, rx: 1.36, ry: 0.9, ci: [0, 1, 2] },
    { id: 'butterfly-tall', name: '高翼蝶', n: 126, scale: 1.26, rx: 0.88, ry: 1.3, ci: [1, 2, 0] },
    { id: 'butterfly-core', name: '蝶恋花', n: 116, scale: 1.26, ci: 'grad', core: 34, coreCi: 2 },
    { id: 'butterfly-flutter', name: '翩跹蝶', layers: [{ n: 72, scale: 0.84, ox: -0.45, oy: -0.4, rot: 0.38, ci: [0, 1] }, { n: 72, scale: 0.84, ox: 0.45, oy: 0.4, rot: -0.38, ci: [1, 2] }], core: 12, coreCi: 2 },
    { id: 'butterfly-four', name: '四翼蝶', layers: [{ n: 86, scale: 1.22, ci: [0, 1, 2] }, { n: 62, scale: 0.62, rot: Math.PI, ci: [2, 1, 0], off: 20 }], core: 12, coreCi: 2 },
  ], genButterfly, { decay: [0.008, 0.013], grav: 0.03, drag: 0.975, streak: 1.9, size: [0.9, 2.1], twinkleRate: 0.2 });

  // 14. 雪花类（12）
  registerShapes('snowflake', [
    { id: 'snow-six', name: '六出雪花', arms: 6, mainN: 8, branches: [0.45, 0.72], branchLen: 0.42, branchAngle: 0.9, ci: [0, 1, 2], core: 8 },
    { id: 'snow-eight', name: '八出雪花', arms: 8, mainN: 7, branches: [0.5, 0.75], branchLen: 0.4, branchAngle: 0.85, ci: 'grad', core: 8 },
    { id: 'snow-twelve', name: '十二出雪花', arms: 12, mainN: 5, branchN: 2, branches: [0.5, 0.78], branchLen: 0.36, branchAngle: 0.8, ci: [2, 0, 1], core: 8 },
    { id: 'snow-branch', name: '枝晶雪花', arms: 6, mainN: 8, branches: [0.35, 0.6, 0.8], branchN: 3, branchLen: 0.5, branchAngle: 1.0, ci: [0, 1, 2], core: 6 },
    { id: 'snow-crystal', name: '冰晶雪花', arms: 6, mainN: 7, branches: [0.5], branchN: 3, branchLen: 0.55, branchAngle: 0.95, crystal: true, ci: [2, 0, 1], core: 8 },
    { id: 'snow-double', name: '双层雪花', layers: [{ arms: 6, mainN: 6, branches: [0.5], branchN: 2, branchLen: 0.4, branchAngle: 0.9, ci: [0, 1] }, { arms: 6, mainN: 5, branches: [0.55], branchN: 2, branchLen: 0.36, branchAngle: 0.9, ci: [1, 2], rot: Math.PI / 6, scale: 0.62 }], core: 8 },
    { id: 'snow-rainbow', name: '彩虹雪花', arms: 6, mainN: 8, branches: [0.45, 0.72], branchLen: 0.42, branchAngle: 0.9, ci: 'grad', core: 8 },
    { id: 'snow-gold', name: '金雪花', arms: 8, mainN: 7, branches: [0.4, 0.68], branchLen: 0.46, branchAngle: 0.95, ci: [0, 1, 2], core: 10 },
    { id: 'snow-cyan', name: '冰蓝雪花', arms: 6, mainN: 8, branches: [0.4, 0.7], branchLen: 0.45, branchAngle: 0.85, ci: [2, 0, 1], m: { twinkle: true, grav: 0.018, drag: 0.984 } },
    { id: 'snow-rose', name: '粉雪花', arms: 6, mainN: 8, branches: [0.5, 0.76], branchLen: 0.4, branchAngle: 0.9, ci: [2, 1, 0], rot: 0.3 },
    { id: 'snow-dense', name: '繁晶雪花', arms: 6, mainN: 10, branches: [0.35, 0.55, 0.75], branchN: 3, branchLen: 0.4, branchAngle: 0.9, ci: [0, 1, 2], core: 8 },
    { id: 'snow-star', name: '星芒雪花', arms: 6, mainN: 8, branches: [0.5], branchN: 3, branchLen: 0.65, branchAngle: 0.5, ci: 'grad', core: 10 },
  ], genSnowflake, { decay: [0.008, 0.013], grav: 0.025, drag: 0.976, streak: 2.0, size: [0.9, 2.1], twinkleRate: 0.25 });

  // 15. 音符类（10）
  registerShapes('note', [
    { id: 'note-single', name: '单音符', kind: 'single', n: 104, scale: 1.38, ci: [0, 1, 2] },
    { id: 'note-double', name: '双音符', kind: 'double', n: 112, scale: 1.34, ci: [0, 1, 2] },
    { id: 'note-triple', name: '三连音', kind: 'triple', n: 122, scale: 1.32, ci: [0, 1, 2] },
    { id: 'note-gold', name: '金色音符', kind: 'single', n: 110, scale: 1.42, ci: [0, 1, 0] },
    { id: 'note-blue', name: '蓝色音符', kind: 'single', n: 100, scale: 1.36, rot: -0.22, ci: [2, 0, 1] },
    { id: 'note-rose', name: '粉色音符', kind: 'double', n: 108, scale: 1.3, rot: 0.15, ci: [2, 1, 0] },
    { id: 'note-rainbow', name: '彩虹音符', kind: 'triple', n: 128, scale: 1.32, ci: 'grad' },
    { id: 'note-duet', name: '双声部音符', kind: 'double', layers: [{ n: 88, scale: 1.3, ci: [0, 1] }, { n: 68, scale: 0.74, rot: -0.25, ox: 0.35, oy: 0.3, ci: [1, 2] }], core: 8, coreCi: 2 },
    { id: 'note-wide', name: '大音符', kind: 'single', n: 120, scale: 1.62, rx: 1.15, ci: [0, 2, 1] },
    { id: 'note-tilt', name: '斜音符', kind: 'double', n: 112, scale: 1.34, rot: 0.4, ci: 'grad' },
  ], genNote, { decay: [0.008, 0.013], grav: 0.03, drag: 0.975, streak: 2.0, size: [0.9, 2.1], twinkleRate: 0.2 });

  // 16. 云朵类（10）
  registerShapes('cloud', [
    { id: 'cloud-gold', name: '金云', preset: 'classic', n: 116, scale: 1.3, ci: [0, 1, 2] },
    { id: 'cloud-white', name: '白云', preset: 'classic', n: 108, scale: 1.26, ci: [2, 0, 2], m: { size: [0.8, 1.6], twinkle: true } },
    { id: 'cloud-pink', name: '粉云', preset: 'classic', n: 132, scale: 1.28, fill: true, ci: [2, 1, 0] },
    { id: 'cloud-cyan', name: '青云', preset: 'tall', n: 112, scale: 1.34, ci: [2, 0, 1] },
    { id: 'cloud-violet', name: '紫云', preset: 'wide', n: 136, scale: 1.26, fill: true, ci: [1, 2, 0] },
    { id: 'cloud-rainbow', name: '彩云', preset: 'classic', n: 134, scale: 1.3, fill: true, ci: 'gradX' },
    { id: 'cloud-double', name: '双云', preset: 'classic', layers: [{ n: 72, scale: 0.86, ox: -0.56, oy: -0.18, ci: [0, 1, 2] }, { n: 72, scale: 0.78, ox: 0.56, oy: 0.22, ci: [2, 1, 0] }], core: 10, coreCi: 2 },
    { id: 'cloud-outline', name: '描边云', preset: 'wide', n: 126, scale: 1.3, ci: [0, 1, 2], m: { size: [0.85, 1.6], streak: 2.3 } },
    { id: 'cloud-filled', name: '实心云', preset: 'classic', n: 144, scale: 1.3, fill: true, ci: 'gradX' },
    { id: 'cloud-puff', name: '云团', preset: 'tall', n: 138, scale: 1.3, fill: true, rx: 1.22, ry: 1.08, ci: [0, 1, 2] },
  ], genCloud, { decay: [0.008, 0.013], grav: 0.03, drag: 0.975, streak: 1.9, size: [0.9, 2.1], twinkleRate: 0.25 });

  // 17. 锦鲤 / 鱼形类（10）
  registerShapes('koi', [
    { id: 'koi-gold', name: '金鳞锦鲤', scale: 1.26, fill: true, ci: [0, 1, 2] },
    { id: 'koi-red', name: '红锦鲤', scale: 1.2, fill: true, rot: 0.2, ci: [1, 0, 2] },
    { id: 'koi-white', name: '白锦鲤', scale: 1.16, fill: true, rot: -0.15, ci: [2, 0, 1] },
    { id: 'koi-rainbow', name: '彩锦鲤', scale: 1.26, fill: true, ci: 'grad' },
    { id: 'koi-twin', name: '双鱼戏水', layers: [{ scale: 0.78, fill: true, n: 76, oy: -0.66, rot: 0.22, ci: [0, 1, 2] }, { scale: 0.78, fill: true, n: 76, oy: 0.66, rot: -0.22, ci: [2, 1, 0] }], sparkle: { n: 16, ci: 2 } },
    { id: 'koi-big', name: '大锦鲤', scale: 1.55, fill: true, ci: [0, 1, 2] },
    { id: 'koi-small', name: '小锦鲤', scale: 0.86, fill: true, n: 88, ci: [2, 1, 0], sparkle: { n: 18, ci: 2 } },
    { id: 'koi-tail', name: '摆尾锦鲤', scale: 1.26, fill: true, tailLen: 0.62, tailSpread: 0.56, ci: [0, 2, 1] },
    { id: 'koi-cyan', name: '青锦鲤', scale: 1.32, fill: true, rot: -0.28, ci: [2, 0, 1] },
    { id: 'koi-rose', name: '花锦鲤', scale: 1.24, fill: false, n: 96, ci: [2, 1, 0], sparkle: { n: 20, ci: 1 } },
  ], genKoi, { decay: [0.008, 0.013], grav: 0.03, drag: 0.976, streak: 2.0, size: [0.9, 2.1], twinkleRate: 0.2 });

  // 18. 祥云 / 中国结类（10）
  registerShapes('knot', [
    { id: 'knot-gold', name: '中国结·金', kind: 'knot', scale: 1.12, ci: [0, 1, 2] },
    { id: 'knot-red', name: '中国结·红', kind: 'knot', scale: 1.18, ci: [1, 0, 2] },
    { id: 'knot-double', name: '双联结', kind: 'knot', layers: [{ scale: 0.72, n: 78, ox: -0.55, oy: -0.12, rot: 0.15, ci: [0, 1] }, { scale: 0.72, n: 78, ox: 0.55, oy: 0.12, rot: -0.15, ci: [1, 2] }], core: 12, coreCi: 2 },
    { id: 'knot-xiangyun', name: '祥云', kind: 'xiangyun', scale: 1.16, ci: [0, 1, 2] },
    { id: 'knot-xiangyun-gold', name: '金祥云', kind: 'xiangyun', scale: 1.22, ci: [0, 1, 2], m: { streak: 2.3, size: [0.9, 2.0] } },
    { id: 'knot-xiangyun-pink', name: '粉祥云', kind: 'xiangyun', scale: 1.16, rx: 1.16, ci: [2, 1, 0] },
    { id: 'knot-lattice', name: '回纹结', kind: 'knot', scale: 1.14, rx: 1.12, ry: 0.94, ci: [1, 2, 0], m: { twinkle: true } },
    { id: 'knot-rose', name: '玫红结', kind: 'knot', scale: 1.1, rot: 0.25, ci: [2, 1, 0] },
    { id: 'knot-cyan', name: '冰蓝结', kind: 'knot', scale: 1.0, ci: [2, 0, 1], m: { grav: 0.02, drag: 0.982 } },
    { id: 'knot-rainbow', name: '彩结', kind: 'knot', scale: 1.14, ci: 'grad' },
  ], genKnot, { decay: [0.008, 0.013], grav: 0.03, drag: 0.975, streak: 2.0, size: [0.9, 2.1], twinkleRate: 0.2 });

  // 19. 彩虹拱类（10）
  registerShapes('rainbow', [
    { id: 'rainbow', name: '七彩彩虹拱', bands: 6, n: 18, rMin: 0.55, rMax: 1.15, ci: 'grad', ringFlash: true },
    { id: 'rainbow-double', name: '双彩虹', layers: [{ bands: 6, n: 14, rMin: 0.65, rMax: 1.18, ci: 'grad' }, { bands: 4, n: 12, rMin: 0.28, rMax: 0.5, ci: [2, 1, 0, 1] }], ringFlash: true },
    { id: 'rainbow-triple', name: '三彩虹', layers: [{ bands: 6, n: 12, rMin: 0.8, rMax: 1.2, ci: 'grad' }, { bands: 4, n: 10, rMin: 0.45, rMax: 0.68, ci: [1, 2, 0, 2] }, { bands: 3, n: 10, rMin: 0.18, rMax: 0.34, ci: [2, 0, 1] }], ringFlash: true },
    { id: 'rainbow-wide', name: '宽幅彩虹', bands: 7, n: 16, rMin: 0.55, rMax: 1.15, xScale: 1.35, ci: 'grad' },
    { id: 'rainbow-tall', name: '高拱彩虹', bands: 6, n: 18, rMin: 0.55, rMax: 1.18, yScale: 1.34, ci: 'grad' },
    { id: 'rainbow-flat', name: '低拱彩虹', bands: 6, n: 20, rMin: 0.55, rMax: 1.18, yScale: 0.68, xScale: 1.2, ci: 'grad' },
    { id: 'rainbow-arc', name: '环抱彩虹', bands: 6, n: 22, rMin: 0.55, rMax: 1.12, a0: Math.PI * 0.8, a1: Math.PI * 2.2, ci: 'grad' },
    { id: 'rainbow-bridge', name: '虹桥', bands: 6, n: 17, rMin: 0.55, rMax: 1.15, ci: 'grad', drops: { n: 22, ci: [0, 1, 2] } },
    { id: 'rainbow-sparkle', name: '星点彩虹', bands: 6, n: 15, rMin: 0.55, rMax: 1.15, ci: 'grad', sparkle: { n: 32, ci: 2 } },
    { id: 'rainbow-gold', name: '金彩虹', bands: 6, n: 20, rMin: 0.55, rMax: 1.16, yScale: 1.12, ci: [0, 1, 0, 1, 2, 0] },
  ], genRainbow, { decay: [0.008, 0.013], grav: 0.03, drag: 0.975, streak: 2.0, size: [0.9, 2.1], twinkleRate: 0.25 });

  // 20. 烟花瀑布类（10）
  registerShapes('waterfall', [
    { id: 'waterfall-gold', name: '金色瀑布', n: 132, width: 200, spreadX: 0.16, upMin: 0.25, upMax: 0.62, ci: 'gradX' },
    { id: 'waterfall-silver', name: '银色瀑布', n: 118, width: 160, spreadX: 0.14, upMin: 0.2, upMax: 0.55, ci: [2, 0, 1], m: { grav: 0.16 } },
    { id: 'waterfall-rainbow', name: '彩虹瀑布', n: 146, width: 240, spreadX: 0.2, upMin: 0.3, upMax: 0.72, ci: 'gradX' },
    { id: 'waterfall-wide', name: '宽幅瀑布', n: 152, width: 320, spreadX: 0.24, upMin: 0.22, upMax: 0.58, ci: [0, 1, 2] },
    { id: 'waterfall-narrow', name: '窄幅瀑布', n: 112, width: 100, spreadX: 0.1, upMin: 0.35, upMax: 0.8, ci: [2, 1, 0], m: { grav: 0.15 } },
    { id: 'waterfall-curtain', name: '双层瀑布', layers: [{ n: 76, width: 220, spreadX: 0.18, upMin: 0.25, upMax: 0.62, ci: [0, 1, 2] }, { n: 64, width: 150, spreadX: 0.12, upMin: 0.4, upMax: 0.85, ci: [2, 1, 0], m: { grav: 0.12, decay: [0.005, 0.008] } }] },
    { id: 'waterfall-arc', name: '拱形瀑布', n: 136, width: 240, spreadX: 0.15, upMin: 0.3, upMax: 0.68, arc: 46, ci: 'gradX' },
    { id: 'waterfall-sparkle', name: '星光瀑布', n: 140, width: 210, spreadX: 0.18, upMin: 0.25, upMax: 0.66, ci: 'gradX', m: { twinkle: true, size: [0.9, 1.8] } },
    { id: 'waterfall-rose', name: '玫瑰瀑布', n: 126, width: 180, spreadX: 0.22, upMin: 0.28, upMax: 0.7, ci: [2, 1, 0] },
    { id: 'waterfall-cyan', name: '冰蓝瀑布', n: 130, width: 200, spreadX: 0.17, upMin: 0.38, upMax: 0.78, ci: [2, 0, 1], m: { grav: 0.12, drag: 0.994 } },
  ], genWaterfall, { decay: [0.004, 0.007], grav: 0.14, drag: 0.992, streak: 3.2, size: [1.0, 2.0], life: 1.25, twinkleRate: 0.2 });

  // 锦鲤点集按各层参数在注册时预计算
  for (let i = 0; i < SHAPE_REGISTRY.length; i++) {
    const cfg = SHAPE_REGISTRY[i];
    if (cfg.family !== 'koi') continue;
    const layers = cfg.layers || [cfg];
    for (let j = 0; j < layers.length; j++) {
      const L = layers[j];
      L._pts = buildFish({
        fill: L.fill != null ? L.fill : cfg.fill,
        tailLen: L.tailLen != null ? L.tailLen : cfg.tailLen,
        tailSpread: L.tailSpread != null ? L.tailSpread : cfg.tailSpread,
        bodyRx: L.bodyRx != null ? L.bodyRx : cfg.bodyRx,
        bodyRy: L.bodyRy != null ? L.bodyRy : cfg.bodyRy
      });
    }
  }

  const SHAPES = SHAPE_REGISTRY.map(function (c) { return c.id; });
  // 节拍/烟花秀使用的精选造型（全部来自新目录，含大量新造型）
  const HEAVY_SHAPES = ['circle', 'ring', 'heart', 'star', 'double', 'willow', 'chrysanthemum', 'palm', 'crossette', 'spiral', 'saturn', 'strobe', 'peony-triple', 'peony-rainbow', 'rose-5', 'rose-8', 'galaxy', 'galaxy-four', 'butterfly-gold', 'butterfly-rainbow', 'snow-six', 'rainbow', 'rainbow-double', 'knot-gold', 'knot-xiangyun', 'koi-gold', 'wreath-gold', 'cloud-gold', 'note-double', 'waterfall-gold', 'waterfall-rainbow', 'heart-twin', 'star-twin', 'chrysanthemum-double', 'palm-double', 'crossette-eight', 'saturn-double', 'willow-long', 'wreath-star'];
  const BEAT_SHAPES = ['circle', 'ring', 'star', 'double', 'chrysanthemum', 'saturn', 'peony-double', 'rose-6', 'galaxy', 'heart-double', 'snow-eight', 'butterfly-rainbow', 'rainbow', 'crossette-six', 'strobe-star', 'palm-eight', 'wreath-rainbow', 'note-single', 'cloud-rainbow'];
  const SMALL_SHAPES = ['circle', 'ring', 'star', 'double', 'spiral', 'saturn', 'rose-4', 'peony-gold', 'heart-double', 'ring-diamond', 'snow-six', 'note-single', 'butterfly-rose', 'cloud-gold', 'star-six'];
  const WILLOW_SHAPES = ['willow', 'willow-long', 'willow-gold', 'willow-fountain'];



  /* ---------------- 节拍检测 ---------------- */
  class BeatDetector {
    constructor() { this.reset(); }
    reset() {
      this.hist = [];
      this.prev = 0;
      this.lastBeat = -1e9;
      this.energy = 0; this.bass = 0; this.mid = 0; this.high = 0;
      this.pulse = 0; this.avg = 0;
      this.bpm = 0;
      this.ivals = [];
      this.beatCount = 0;
      this.freq = null;
    }
    pause() {
      if (this.hist.length) { this.hist.length = 0; this.prev = 0; }
    }
    update(analyser, now) {
      const n = analyser.frequencyBinCount;
      if (!this.freq || this.freq.length !== n) this.freq = new Uint8Array(n);
      analyser.getByteFrequencyData(this.freq);
      const f = this.freq;
      const sr = (analyser.context && analyser.context.sampleRate) || 44100;
      const fft = analyser.fftSize || 1024;
      const binHz = sr / fft;
      const idx = (hz) => clamp(Math.round(hz / binHz), 1, n - 1);
      const b2 = idx(170), m2 = idx(2200), h2 = idx(9000);
      let s = 0, c = 0;
      for (let i = 1; i <= b2; i++) { s += f[i]; c++; }
      const bass = c ? s / c / 255 : 0;
      s = 0; c = 0;
      for (let i = b2 + 1; i <= m2; i++) { s += f[i]; c++; }
      const mid = c ? s / c / 255 : 0;
      s = 0; c = 0;
      for (let i = m2 + 1; i <= h2; i++) { s += f[i]; c++; }
      const high = c ? s / c / 255 : 0;
      const energy = bass * 0.55 + mid * 0.3 + high * 0.15;
      const pulse = bass * 0.62 + energy * 0.38;
      this.energy = energy; this.bass = bass; this.mid = mid; this.high = high; this.pulse = pulse;

      const hist = this.hist;
      let avg = 0;
      if (hist.length) {
        let sum = 0;
        for (let i = 0; i < hist.length; i++) sum += hist[i];
        avg = sum / hist.length;
      }
      this.avg = avg;
      let beat = false, strength = 0;
      if (hist.length >= 7 && pulse > 0.08 && energy > 0.055) {
        // 鼓点要「突然跳起来」才算数：按当前响度设一个相对跳变门槛，避免长音里的抖动重复触发
        const jump = pulse - this.prev;
        const rising = jump > Math.max(0.018, this.prev * 0.075);
        const above = pulse > avg * 1.15 + 0.012;
        // 最小间隔固定 160ms：不能拿当前估算的 bpm 做门槛，估低一次就会把正常拍子挡在门外，越挡越不准
        const minGap = 160;
        if (rising && above && now - this.lastBeat > minGap) {
          beat = true;
          strength = clamp(0.32 + (pulse / Math.max(0.02, avg) - 1.18) * 0.42 + bass * 0.55, 0, 1);
          const iv = now - this.lastBeat;
          if (this.lastBeat > 0 && iv > 180 && iv < 1400) {
            this.ivals.push(iv);
            if (this.ivals.length > 8) this.ivals.shift();
            const sorted = this.ivals.slice().sort((a, b) => a - b);
            const med = sorted[Math.floor(sorted.length / 2)];
            const good = sorted.filter((x) => Math.abs(x - med) <= med * 0.25);
            let mean = med;
            if (good.length) mean = good.reduce((a, b) => a + b, 0) / good.length;
            this.bpm = clamp(Math.round(60000 / mean), 40, 220);
          }
          this.lastBeat = now;
          this.beatCount++;
        }
      }
      hist.push(pulse);
      if (hist.length > 43) hist.shift();
      this.prev = pulse;
      return { beat, strength, energy, bass, mid, high };
    }
  }

  /* ---------------- 烟花 ---------------- */
  class Fireworks {
    constructor(canvas) {
      this.canvas = canvas;
      const f = fitCanvas(canvas);
      this.ctx = f.ctx; this.w = f.w; this.h = f.h;
      this.rockets = [];
      this.sparks = [];
      this.flashes = [];
      this.rings = [];
      this.fountains = [];
      this.screenPulse = 0;
      this.autoTimer = 0;
      this.autoOn = true;
      this.last = performance.now();
      this.burstCount = 0;
      this.lastBeat = 0;
      this.analyser = null;
      this.isActiveFn = null;
      this.reactive = true;
      this.audioActive = false;
      this.detector = new BeatDetector();
      this._beatTimer = null;
      this.textCache = new Map();
      this.textCanvas = null;
      this.textCtx = null;
      this.showRunning = false;
      this.showTitle = '';
      this.showStart = 0;
      this.showTimers = [];
      this.showEmit = null;
      this.lastShowBeat = 0;
      this.lastQuietShell = 0;
      this.shapeCount = SHAPES.length;
      this.lastShape = '';
      this.lastShapeName = '';
      this._perfLast = 0;
      this._perfAcc = 0;
      this._perfFrames = 0;
      this._perfSlow = 0;
      this._perfFast = 0;
      this._dprStart = DPR;
      this._sparkStart = MAX_SPARKS;
      this.resize = () => {
        const r = fitCanvas(this.canvas);
        this.ctx = r.ctx; this.w = r.w; this.h = r.h;
      };
      window.addEventListener('resize', this.resize);
      if (window.visualViewport) window.visualViewport.addEventListener('resize', this.resize);
      this.loop = this.loop.bind(this);
      requestAnimationFrame(this.loop);
    }

    // 帧率自适应：掉帧时降渲染分辨率与粒子上限，流畅后慢慢恢复，避免整页发卡
    _adaptPerf(now) {
      if (!this._perfLast) { this._perfLast = now; return; }
      const el = now - this._perfLast;
      if (el <= 0 || el > 1000) { this._perfLast = now; return; }
      this._perfAcc += el;
      this._perfFrames++;
      if (this._perfAcc < 1500) return;
      const fps = this._perfFrames * 1000 / this._perfAcc;
      this._perfAcc = 0;
      this._perfFrames = 0;
      if (fps < 40) {
        this._perfSlow++;
        this._perfFast = 0;
      } else if (fps > 55) {
        this._perfFast++;
        this._perfSlow = 0;
      } else {
        this._perfSlow = 0;
        this._perfFast = 0;
      }
      if (this._perfSlow >= 1) {
        let changed = false;
        if (DPR > 0.72) {
          DPR = Math.max(0.72, DPR * 0.82);
          changed = true;
        }
        if (MAX_SPARKS > 1000) MAX_SPARKS = Math.max(1000, Math.round(MAX_SPARKS * 0.82));
        if (changed) this.resize();
        this._perfSlow = 0;
      } else if (this._perfFast >= 8) {
        let changed = false;
        if (DPR < this._dprStart) {
          DPR = Math.min(this._dprStart, DPR * 1.12);
          changed = true;
        }
        if (MAX_SPARKS < this._sparkStart) MAX_SPARKS = Math.min(this._sparkStart, Math.round(MAX_SPARKS * 1.1));
        if (changed) this.resize();
        this._perfFast = 0;
      }
      this._perfLast = now;
    }

    setAudio(analyser, isActive) {
      this.analyser = analyser || null;
      this.isActiveFn = typeof isActive === 'function' ? isActive : null;
      this.detector.reset();
      this.lastQuietShell = 0;
      // 节拍单独用约 30ms 的定时器采样，别让低帧率画面把鼓点漏掉
      if (this._beatTimer) clearInterval(this._beatTimer);
      this._beatTimer = setInterval(() => this._sampleBeat(), 28);
    }

    _sampleBeat() {
      if (!this.analyser || typeof this.isActiveFn !== 'function') return;
      const now = performance.now();
      let active = false;
      try { active = !!this.isActiveFn(); } catch (e) { active = false; }
      this.audioActive = active;
      if (!active) { this.detector.pause(); return; }
      const info = this.detector.update(this.analyser, now);
      if (info && info.beat) this._onBeat(info, now);
    }

    getBeatState() {
      const d = this.detector;
      return {
        active: this.audioActive,
        beatCount: d.beatCount,
        bpm: d.bpm,
        energy: +d.energy.toFixed(3),
        bass: +d.bass.toFixed(3),
        pulse: +d.pulse.toFixed(3),
        avg: +d.avg.toFixed(3),
        sparks: this.sparks.length,
        rockets: this.rockets.length,
        bursts: this.burstCount,
        showRunning: this.showRunning,
        showTitle: this.showTitle,
        lastBeat: d.lastBeat,
        shapeCount: this.shapeCount,
        lastShape: this.lastShape,
        lastShapeName: this.lastShapeName
      };
    }

    /* 火箭：opts { shape, palette, scale, frames } */
    launch(x, y, opts) {
      opts = opts || {};
      const sx = x != null ? x : this.w * (0.12 + Math.random() * 0.76);
      const targetY = y != null ? y : this.h * (0.12 + Math.random() * 0.34);
      const frames = opts.frames || (46 + Math.random() * 20);
      const grav = Math.max(0.045, 2 * (this.h + 10 - targetY) / (frames * frames));
      this.rockets.push({
        x: sx,
        y: this.h + 10,
        vx: opts.vx != null ? opts.vx : 0,
        vy: -grav * frames,
        grav: grav,
        targetY: targetY,
        color: opts.palette || pick(PALETTES),
        shape: opts.shape || null,
        scale: opts.scale || 1,
        trailT: 0
      });
    }

    /* 爆炸：opts { scale, count, silentSecond, palette }；造型从注册表统一生成 */
    burst(x, y, palette, shape, opts) {
      opts = opts || {};
      const p = palette || pick(PALETTES);
      let type = shape || (Math.random() < 0.3 ? 'willow' : 'circle');
      if (type === 'text') type = 'circle';
      const cfg = SHAPE_MAP[type] || SHAPE_MAP.circle;
      type = cfg.id;
      this.lastShape = type;
      this.lastShapeName = cfg.name;
      const scale = opts.scale || 1;
      const mul = (opts.count || 1) * Math.sqrt(scale);
      const power = (2.7 + Math.random() * 1.6) * Math.sqrt(scale);
      const wpow = power * 0.62;
      const sparks = this.sparks;
      const kSize = Math.min(1.5, Math.sqrt(scale));
      this.burstCount++;
      const add = (ang, sp, o) => {
        if (sparks.length >= MAX_SPARKS) return;
        o = o || {};
        const life = o.life != null ? o.life : 1;
        const sx = o.x != null ? o.x : x;
        const sy = o.y != null ? o.y : y;
        sparks.push({
          x: sx, y: sy, px: sx, py: sy,
          vx: Math.cos(ang) * sp + (o.vx || 0),
          vy: Math.sin(ang) * sp + (o.vy || 0),
          life: life, maxLife: life,
          decay: o.decay != null ? o.decay : rnd(0.008, 0.015),
          color: o.color || p[Math.floor(Math.random() * p.length)],
          size: (o.size != null ? o.size : rnd(0.9, 2.3)) * kSize,
          grav: o.grav != null ? o.grav : 0.035,
          drag: o.drag != null ? o.drag : 0.972,
          twinkle: o.twinkle != null ? o.twinkle : Math.random() < 0.35,
          streak: o.streak != null ? o.streak : 1.8,
          split: o.split || null,
          didSplit: false
        });
      };

      // 统一走注册表：每个造型 id 对应一套生成参数（同家族不同变体在层数/瓣数/颜色/运动上都有差异）
      const env = { add: add, p: p, x: x, y: y, scale: scale, power: power, wpow: wpow, mul: mul, w: this.w, h: this.h };
      try {
        cfg.gen(cfg, env);
      } catch (e) {
        // 兜底：任何造型出错都退回经典牡丹，保证烟花秀不中断
        if (type !== 'circle') {
          this.lastShape = 'circle';
          this.lastShapeName = SHAPE_MAP.circle.name;
          SHAPE_MAP.circle.gen(SHAPE_MAP.circle, env);
        }
      }

      // 中心闪光 + 屏幕微亮
      this.flashes.push({ x: x, y: y, r: 8 * scale, life: 1, color: p[0] });
      if (this.flashes.length > 14) this.flashes.shift();
      this.screenPulse = Math.min(0.6, this.screenPulse + 0.055 * scale);
      if (scale >= 1 && cfg.ringFlash) {
        this.rings.push({ x: x, y: y, r: 10, maxR: 130 * scale, life: 1, color: p[0] });
      }
      // 二次小爆炸
      if (!opts.silentSecond) {
        if (Math.random() < 0.3) {
          const dx = rnd(-1, 1) * 90 * scale;
          const dy = rnd(-1, 1) * 70 * scale;
          const self = this;
          setTimeout(function () {
            self.burst(x + dx, y + dy, pick(PALETTES), pick(SHAPES), { scale: scale * 0.55, silentSecond: true });
          }, 220 + Math.random() * 260);
        }
        if (Math.random() < 0.35) {
          const self = this;
          setTimeout(function () { self._crackle(x, y, p, scale); }, 160 + Math.random() * 220);
        }
      }
    }

    _crackle(x, y, p, scale) {
      scale = scale || 1;
      const n = Math.round(26 * Math.sqrt(scale));
      for (let i = 0; i < n; i++) {
        if (this.sparks.length >= MAX_SPARKS) break;
        const ang = rnd(0, TAU);
        const sp = rnd(0.2, 1.5) * Math.sqrt(scale);
        this.sparks.push({
          x: x, y: y, px: x, py: y,
          vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
          life: 1, maxLife: 1, decay: rnd(0.02, 0.04),
          color: Math.random() < 0.6 ? '#fff' : p[Math.floor(Math.random() * p.length)],
          size: rnd(0.8, 1.6), grav: 0.025, drag: 0.94, twinkle: true, streak: 1.0,
          split: null, didSplit: false
        });
      }
      this.flashes.push({ x: x, y: y, r: 4, life: 0.6, color: '#fff' });
      if (this.flashes.length > 14) this.flashes.shift();
    }

    /* 文字烟花采样 */
    _textPoints(text) {
      const key = text + '|' + Math.round(this.w);
      if (this.textCache.has(key)) return this.textCache.get(key);
      if (!this.textCanvas) {
        this.textCanvas = document.createElement('canvas');
        this.textCtx = this.textCanvas.getContext('2d');
      }
      const c = this.textCanvas, cx = this.textCtx;
      const fontStack = 'Microsoft YaHei, PingFang SC, Noto Sans CJK SC, Noto Sans SC, WenQuanYi Micro Hei, Heiti SC, sans-serif';
      let size = 150;
      const maxW = Math.min(this.w * 0.56, 900);
      cx.font = '900 ' + size + 'px ' + fontStack;
      let mw = cx.measureText(text).width || 1;
      if (mw > maxW) size = Math.max(36, Math.floor(size * maxW / mw));
      cx.font = '900 ' + size + 'px ' + fontStack;
      mw = cx.measureText(text).width || 1;
      const pad = Math.ceil(size * 0.2);
      c.width = Math.ceil(mw + pad * 2);
      c.height = Math.ceil(size * 1.5);
      cx.font = '900 ' + size + 'px ' + fontStack;
      cx.textAlign = 'center';
      cx.textBaseline = 'middle';
      cx.fillStyle = '#fff';
      cx.clearRect(0, 0, c.width, c.height);
      cx.fillText(text, c.width / 2, c.height / 2);
      const data = cx.getImageData(0, 0, c.width, c.height).data;
      const raw = [];
      const step = Math.max(2, Math.round(size / 28));
      for (let y = 0; y < c.height; y += step) {
        for (let x = 0; x < c.width; x += step) {
          if (data[(y * c.width + x) * 4 + 3] > 128) raw.push([x - c.width / 2, y - c.height / 2]);
        }
      }
      const target = 240;
      let pts = raw;
      if (raw.length > target) {
        const stride = Math.ceil(raw.length / target);
        pts = raw.filter((_, i) => i % stride === 0);
      }
      const res = { pts: pts, w: c.width, h: c.height };
      this.textCache.set(key, res);
      if (this.textCache.size > 12) this.textCache.delete(this.textCache.keys().next().value);
      return res;
    }

    textBurst(text, x, y, palette, opts) {
      text = String(text || '').trim();
      if (!text) return;
      opts = opts || {};
      const p = palette || pick(PALETTES);
      const info = this._textPoints(text);
      if (!info.pts.length) return;
      // 文字烟花优先：粒子池满了先清掉最老的非文字火花，给文字腾位置，别让文字烟花放不出来
      if (this.sparks.length + info.pts.length > MAX_SPARKS) {
        const need = this.sparks.length + info.pts.length - MAX_SPARKS;
        const kept = [];
        let removed = 0;
        for (let i = 0; i < this.sparks.length; i++) {
          const s = this.sparks[i];
          if (removed < need && s.kind !== 'text') { removed++; continue; }
          kept.push(s);
        }
        this.sparks = kept;
      }
      const cx = x != null ? x : this.w / 2;
      const cy = y != null ? y : this.h * 0.26;
      const total = 3.4;
      for (let i = 0; i < info.pts.length; i++) {
        if (this.sparks.length >= MAX_SPARKS) break;
        const px = info.pts[i][0], py = info.pts[i][1];
        const ci = clamp(Math.floor((px / info.w + 0.5) * p.length), 0, p.length - 1);
        this.sparks.push({
          kind: 'text',
          x: cx, y: cy, px: cx, py: cy,
          cx: cx, cy: cy,
          tx: cx + px, ty: cy + py,
          age: 0, dur: 0.55, hold: 2.0, fade: 0.85, total: total,
          color: p[ci], size: 1.9, ph: Math.random() * TAU
        });
      }
      this.flashes.push({ x: cx, y: cy, r: 12, life: 1, color: p[0] });
      if (this.flashes.length > 14) this.flashes.shift();
      this.rings.push({ x: cx, y: cy, r: 12, maxR: Math.min(this.w * 0.42, 460), life: 1, color: p[0] });
      this.screenPulse = Math.min(0.6, this.screenPulse + 0.08);
    }

    /* 地面喷泉 */
    fountain(x, opts) {
      opts = opts || {};
      const pal = opts.palette || pick(PALETTES);
      this.fountains.push({
        x: x != null ? x : this.w * 0.5,
        y: opts.y != null ? opts.y : this.h + 2,
        t: 0, life: opts.life || 80, rate: opts.rate || 1.6, acc: 0,
        power: opts.power || 1,
        angle: opts.angle != null ? opts.angle : -Math.PI / 2,
        spread: opts.spread != null ? opts.spread : 0.22,
        palette: pal
      });
      if (this.fountains.length > 10) this.fountains.shift();
    }

    volley(n, opts) {
      const count = n || (3 + Math.floor(Math.random() * 3));
      opts = opts || {};
      for (let i = 0; i < count; i++) {
        const self = this;
        setTimeout(function () {
          self.launch(undefined, undefined, {
            shape: opts.shape || pick(SHAPES),
            palette: opts.palette || pick(PALETTES),
            scale: opts.scale || 1
          });
        }, i * (opts.gap || 160) + Math.random() * 90);
      }
    }

    /* 音乐卡点：检测到一拍就放一朵 */
    _onBeat(info, now) {
      this.lastBeat = now;
      const count = this.detector.beatCount;
      const strength = info.strength || 0;
      const energy = info.energy || 0;
      if (this.showRunning) {
        // 烟花秀进行中只补强拍，避免盖过编排好的烟花
        if (strength >= 0.66 && now - this.lastShowBeat > 300) {
          this.lastShowBeat = now;
          this.burst(this.w * rnd(0.2, 0.8), this.h * rnd(0.16, 0.34), pick(PALETTES), pick(BEAT_SHAPES), { scale: 0.9 + strength * 0.3, silentSecond: true });
        }
        return;
      }
      const heavy = HEAVY_SHAPES;
      const big = strength >= 0.62 || count % 4 === 0;
      if (big) {
        if (count % 16 === 0 && strength > 0.7) {
          const word = TEXT_WORDS[((count / 16) | 0) % TEXT_WORDS.length];
          this.textBurst(word, this.w * rnd(0.42, 0.58), this.h * rnd(0.2, 0.3), pick(PALETTES));
        }
        this.burst(this.w * rnd(0.16, 0.84), this.h * rnd(0.14, 0.38), pick(PALETTES), pick(heavy), { scale: 0.85 + strength * 0.4, silentSecond: Math.random() < 0.7 });
        if (strength > 0.78) {
          this.fountain(this.w * 0.07, { life: 46, power: 0.95, rate: 1.8 });
          this.fountain(this.w * 0.93, { life: 46, power: 0.95, rate: 1.8 });
          if (Math.random() < 0.55) this.burst(this.w * rnd(0.25, 0.75), this.h * rnd(0.18, 0.3), PALETTES[0], pick(WILLOW_SHAPES), { scale: 1.05, silentSecond: true });
        }
      } else if (Math.random() < 0.6) {
        this.burst(this.w * rnd(0.2, 0.8), this.h * rnd(0.16, 0.34), pick(PALETTES), pick(SMALL_SHAPES), { scale: 0.6 + strength * 0.25, count: 0.75, silentSecond: true });
      } else {
        this.launch(undefined, undefined, { shape: pick(SHAPES), palette: pick(PALETTES), scale: 0.85 });
      }
      if (count % 4 === 0) {
        const self = this;
        for (let i = 0; i < 2; i++) {
          setTimeout(function () {
            self.launch(undefined, undefined, { shape: pick(SHAPES), palette: pick(PALETTES), scale: 0.9 });
          }, 150 + i * 170 + Math.random() * 60);
        }
      }
    }

    /* 道别烟花秀（约 50 秒，五幕；优先跟着道别音乐的节奏走） */
    playShow(onEvent) {
      if (this.showRunning) return false;
      this.showRunning = true;
      this.showStart = performance.now();
      this.showTitle = '第一幕 · 启幕';
      this.showTimers = [];
      this.showEmit = typeof onEvent === 'function' ? onEvent : null;
      const self = this;
      const timers = this.showTimers;
      const emit = (ev) => { if (self.showEmit) { try { self.showEmit(ev); } catch (e) {} } };
      const P = window.FIREWORK_PALETTES || PALETTES;
      const np = P.length;
      const at = (ms, fn) => {
        const id = setTimeout(function () {
          if (!self.showRunning) return;
          try { fn(); } catch (e) {}
        }, ms);
        timers.push(id);
      };
      const W = () => self.w, H = () => self.h;
      const shell = (ms, x, y, shape, pi, opts) => at(ms, function () {
        self.burst(W() * x, H() * y, P[pi % np], shape, opts || {});
      });
      const rocket = (ms, x, y, shape, pi, opts) => at(ms, function () {
        self.launch(W() * x, H() * y, Object.assign({ shape: shape || null, palette: P[pi % np] }, opts || {}));
      });
      const fount = (ms, x, opts) => at(ms, function () {
        self.fountain(W() * x, Object.assign({}, opts || {}));
      });
      const text = (ms, str, x, y, pi) => at(ms, function () {
        self.textBurst(str, W() * x, H() * y, P[pi % np]);
      });
      const act = (ms, title) => at(ms, function () {
        self.showTitle = title;
        emit({ type: 'act', title: title, duration: SHOW_MS });
      });
      emit({ type: 'start', title: this.showTitle, duration: SHOW_MS });

      /* 第一幕 · 启幕（0-8s） */
      act(0, '第一幕 · 启幕');
      fount(100, 0.08, { life: 100, power: 1.25, rate: 2.0 });
      fount(100, 0.92, { life: 100, power: 1.25, rate: 2.0 });
      shell(250, 0.5, 0.28, 'chrysanthemum', 0, { scale: 1.15 });
      const act1Shapes = ['circle', 'ring', 'star', 'double', 'heart', 'chrysanthemum', 'palm', 'saturn', 'spiral', 'crossette', 'willow', 'peony-gold', 'rose-5', 'galaxy', 'snow-six'];
      for (let i = 0; i < 15; i++) {
        rocket(450 + i * 500, rnd(0.16, 0.84), rnd(0.13, 0.38), act1Shapes[i], i % np, { scale: 0.95 + (i % 3) * 0.06 });
      }
      fount(7600, 0.1, { life: 90, power: 1.1, rate: 1.8 });
      fount(7600, 0.9, { life: 90, power: 1.1, rate: 1.8 });

      /* 第二幕 · 花火（8-16s）：一个个形状轮番亮相 */
      act(8000, '第二幕 · 花火');
      const showcase = [
        [8050, 0.5, 0.28, 'saturn-double', 3, 1.05],
        [8650, 0.28, 0.30, 'heart-double', 2, 1.0],
        [9250, 0.72, 0.26, 'ring-rainbow', 0, 1.0],
        [9850, 0.30, 0.24, 'galaxy', 5, 1.05],
        [10450, 0.70, 0.30, 'star-eight', 4, 1.0],
        [11050, 0.5, 0.22, 'crossette-six', 1, 1.1],
        [11650, 0.25, 0.30, 'palm-gold', 0, 1.05],
        [12250, 0.75, 0.25, 'chrysanthemum-rainbow', 3, 1.0],
        [12850, 0.5, 0.30, 'butterfly-gold', 2, 1.0],
        [13450, 0.32, 0.22, 'willow-long', 0, 1.0],
        [14050, 0.68, 0.22, 'heart-twin', 1, 1.0],
        [14650, 0.5, 0.28, 'snow-six', 6, 1.0]
      ];
      for (const row of showcase) shell(row[0], row[1], row[2], row[3], row[4], { scale: row[5], silentSecond: true });
      shell(15150, 0.30, 0.18, 'ring', 7, { scale: 1.15, silentSecond: true });
      shell(15300, 0.70, 0.20, 'ring', 7, { scale: 1.15, silentSecond: true });
      const a2Shapes = ['peony-double', 'ring-rainbow', 'star-six', 'spiral-rainbow', 'chrysanthemum-gold', 'palm-eight', 'crossette-eight', 'saturn-tilt', 'heart-rainbow', 'willow-gold'];
      for (let i = 0; i < 12; i++) {
        rocket(8300 + i * 620, rnd(0.16, 0.84), rnd(0.13, 0.34), a2Shapes[i % a2Shapes.length], (i + 3) % np, { scale: 0.9 });
      }
      fount(9900, 0.09, { life: 70, power: 1.0, rate: 1.6 });
      fount(9900, 0.91, { life: 70, power: 1.0, rate: 1.6 });
      fount(13700, 0.09, { life: 70, power: 1.0, rate: 1.6 });
      fount(13700, 0.91, { life: 70, power: 1.0, rate: 1.6 });

      /* 第三幕 · 华彩（16-30s）：文字烟花 + 两翼贺岁 */
      act(16000, '第三幕 · 华彩');
      fount(16000, 0.08, { life: 100, power: 1.2, rate: 1.8 });
      fount(16000, 0.92, { life: 100, power: 1.2, rate: 1.8 });
      shell(16100, 0.5, 0.30, 'double', 3, { scale: 1.0 });
      text(17000, '2027', 0.5, 0.26, 0);
      const act3 = [
        [16600, 0.22, 0.28, 'palm-twelve', 0],
        [16600, 0.78, 0.24, 'ring-diamond', 1],
        [17600, 0.14, 0.30, 'heart-rainbow', 2],
        [18400, 0.86, 0.26, 'chrysanthemum-double', 4],
        [19200, 0.16, 0.36, 'star-gold', 0],
        [20000, 0.84, 0.32, 'ring-double-gold', 3],
        [20800, 0.5, 0.24, 'crossette-eight', 7],
        [22300, 0.14, 0.28, 'saturn-gold', 3],
        [23100, 0.86, 0.26, 'spiral-four', 5],
        [23900, 0.16, 0.34, 'palm-double', 0],
        [24700, 0.84, 0.30, 'heart-twin', 2],
        [25400, 0.5, 0.28, 'willow-rain', 0],
        [26900, 0.14, 0.28, 'ring-rainbow', 4],
        [27700, 0.86, 0.26, 'chrysanthemum-ring', 3],
        [28500, 0.16, 0.32, 'strobe-rainbow', 6],
        [29300, 0.84, 0.30, 'knot-gold', 2],
        [29900, 0.5, 0.22, 'rainbow', 7]
      ];
      for (const row of act3) shell(row[0], row[1], row[2], row[3], row[4], { scale: 1.0 });
      text(21600, '新年快乐', 0.5, 0.26, 7);
      text(26200, '元旦快乐', 0.5, 0.25, 0);
      const a3Shapes = ['peony-rainbow', 'ring-hex', 'heart-rainbow', 'star-rainbow', 'chrysanthemum-gold', 'palm-ten', 'crossette-eight', 'rose-5', 'saturn-tilt', 'butterfly-rainbow', 'willow-gold', 'strobe-star'];
      for (let i = 0; i < 26; i++) {
        const rx = i % 2 === 0 ? rnd(0.1, 0.2) : rnd(0.8, 0.9);
        rocket(16300 + i * 520, rx, rnd(0.15, 0.32), a3Shapes[i % a3Shapes.length], i % np, { scale: 0.85 });
      }
      fount(21100, 0.08, { life: 80, power: 1.15, rate: 1.8 });
      fount(21100, 0.92, { life: 80, power: 1.15, rate: 1.8 });
      fount(25200, 0.08, { life: 80, power: 1.15, rate: 1.8 });
      fount(25200, 0.92, { life: 80, power: 1.15, rate: 1.8 });
      fount(29200, 0.08, { life: 80, power: 1.15, rate: 1.8 });
      fount(29200, 0.92, { life: 80, power: 1.15, rate: 1.8 });

      /* 第四幕 · 欢腾（30-40s）：连珠炮似的热闹段 */
      act(30000, '第四幕 · 欢腾');
      fount(30000, 0.06, { life: 100, power: 1.3, rate: 2.0 });
      fount(30000, 0.94, { life: 100, power: 1.3, rate: 2.0 });
      const a4Shapes = ['peony-gold', 'ring-rainbow', 'star-eight', 'double', 'chrysanthemum-gold', 'galaxy', 'crossette-six', 'palm-gold', 'strobe-star', 'saturn-double', 'heart-rainbow'];
      for (let k = 0, t = 30200; t < 39600; t += 410, k++) {
        const ax = [0.24, 0.5, 0.76, 0.36][k % 4] + rnd(-0.04, 0.04);
        const ay = 0.14 + ((k * 7) % 5) * 0.045;
        shell(t, ax, ay, a4Shapes[k % a4Shapes.length], (k * 3 + 1) % np, { scale: 0.95 + (k % 3) * 0.07, silentSecond: true });
      }
      for (let k = 0, t = 30350; t < 39700; t += 680, k++) {
        rocket(t, 0.15 + ((k * 0.23) % 0.7), 0.14 + ((k * 0.17) % 0.26), a4Shapes[(k + 4) % a4Shapes.length], (k + 2) % np, { scale: 0.9 });
      }
      fount(34500, 0.06, { life: 90, power: 1.25, rate: 2.0 });
      fount(34500, 0.94, { life: 90, power: 1.25, rate: 2.0 });
      fount(38200, 0.06, { life: 90, power: 1.25, rate: 2.0 });
      fount(38200, 0.94, { life: 90, power: 1.25, rate: 2.0 });
      shell(33000, 0.32, 0.20, 'double', 7, { scale: 1.3, silentSecond: true });
      shell(33000, 0.68, 0.20, 'double', 7, { scale: 1.3, silentSecond: true });
      shell(35000, 0.5, 0.28, 'heart', 2, { scale: 1.2, silentSecond: true });
      shell(36500, 0.5, 0.24, 'ring', 0, { scale: 1.3, silentSecond: true });
      shell(36500, 0.5, 0.24, 'chrysanthemum', 6, { scale: 1.15, silentSecond: true });
      text(37300, '❤', 0.5, 0.26, 2);
      shell(39500, 0.5, 0.22, 'ring', 7, { scale: 1.35, silentSecond: true });

      /* 终章 · 万家灯火（40-50s） */
      act(40000, '终章 · 万家灯火');
      fount(40000, 0.07, { life: 130, power: 1.45, rate: 2.2 });
      fount(40000, 0.93, { life: 130, power: 1.45, rate: 2.2 });
      shell(40200, 0.25, 0.28, 'ring', 0, { scale: 1.2, silentSecond: true });
      shell(40200, 0.75, 0.28, 'ring', 0, { scale: 1.2, silentSecond: true });
      text(40500, '新年快乐', 0.5, 0.27, 0);
      shell(41200, 0.5, 0.25, 'double', 7, { scale: 1.35, silentSecond: true });
      rocket(41400, 0.2, 0.22, 'chrysanthemum', 4, { scale: 1.1 });
      rocket(41450, 0.5, 0.20, 'palm', 0, { scale: 1.1 });
      rocket(41500, 0.8, 0.22, 'chrysanthemum', 3, { scale: 1.1 });
      shell(42000, 0.22, 0.28, 'chrysanthemum', 4, { scale: 1.15, silentSecond: true });
      shell(42000, 0.78, 0.28, 'chrysanthemum', 3, { scale: 1.15, silentSecond: true });
      text(42500, '2027', 0.5, 0.26, 7);
      shell(43300, 0.2, 0.26, 'willow', 0, { scale: 1.2, silentSecond: true });
      shell(43300, 0.5, 0.22, 'willow', 0, { scale: 1.2, silentSecond: true });
      shell(43300, 0.8, 0.26, 'willow', 0, { scale: 1.2, silentSecond: true });
      shell(44000, 0.3, 0.26, 'crossette', 1, { scale: 1.1, silentSecond: true });
      shell(44100, 0.7, 0.26, 'crossette', 2, { scale: 1.1, silentSecond: true });
      const finShapes = ['heart-filled', 'star-rainbow', 'ring-rainbow', 'palm-twelve', 'chrysanthemum-gold'];
      for (let k = 0; k < 5; k++) {
        rocket(44500 + k * 90, 0.12 + k * 0.19, 0.16 + (k % 2) * 0.1, finShapes[k], (k + 5) % np, { scale: 1.0 });
      }
      shell(45000, 0.5, 0.30, 'heart', 2, { scale: 1.3, silentSecond: true });
      shell(45300, 0.25, 0.24, 'ring', 7, { scale: 1.15, silentSecond: true });
      shell(45300, 0.75, 0.24, 'ring', 7, { scale: 1.15, silentSecond: true });
      shell(45800, 0.25, 0.24, 'chrysanthemum', 0, { scale: 1.15, silentSecond: true });
      shell(45800, 0.75, 0.24, 'chrysanthemum', 0, { scale: 1.15, silentSecond: true });
      for (let k = 0, t = 46300; t < 47950; t += 180, k++) {
        const fx = 0.15 + ((k * 0.37) % 0.7);
        const fy = 0.16 + ((k * 0.23) % 0.26);
        shell(t, fx, fy, a4Shapes[(k * 2 + 3) % a4Shapes.length], (k * 3) % np, { scale: 1.05 + (k % 2) * 0.15, silentSecond: true });
      }
      fount(47850, 0.06, { life: 120, power: 1.5, rate: 2.4 });
      fount(47850, 0.94, { life: 120, power: 1.5, rate: 2.4 });
      shell(48000, 0.5, 0.24, 'chrysanthemum', 0, { scale: 1.4, silentSecond: true });
      shell(48300, 0.32, 0.28, 'chrysanthemum', 7, { scale: 1.3, silentSecond: true });
      shell(48600, 0.68, 0.28, 'chrysanthemum', 0, { scale: 1.3, silentSecond: true });
      shell(48800, 0.2, 0.24, 'willow', 0, { scale: 1.2, silentSecond: true });
      shell(48800, 0.8, 0.24, 'willow', 0, { scale: 1.2, silentSecond: true });
      shell(49000, 0.5, 0.22, 'ring', 6, { scale: 1.35, silentSecond: true });
      shell(49150, 0.5, 0.22, 'strobe', 6, { scale: 1.2, silentSecond: true });
      at(SHOW_MS, function () {
        self.showRunning = false;
        self.showTitle = '';
        self.showTimers = [];
        const e = self.showEmit;
        self.showEmit = null;
        if (e) { try { e({ type: 'end', duration: SHOW_MS }); } catch (err) {} }
      });
      return true;
    }

    stopShow(silent) {
      if (!this.showRunning) return;
      this.showRunning = false;
      this.showTitle = '';
      for (const id of this.showTimers) clearTimeout(id);
      this.showTimers = [];
      const e = this.showEmit;
      this.showEmit = null;
      if (e && !silent) { try { e({ type: 'stop' }); } catch (err) {} }
    }

    loop(now) {
      const dt = Math.min(2, (now - this.last) / 16.67) || 1;
      this.last = now;
      this._adaptPerf(now);
      const { ctx, w, h } = this;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';

      /* 音乐卡点 */
      const active = this.audioActive;
      if (active) {
        // 曲子太安静、长时间没鼓点时，隔一会儿补一发，别让画面冷下来
        if (!this.showRunning && this.detector.hist.length >= 7 && now - this.detector.lastBeat > 1100 && this.detector.energy > 0.18 && now - this.lastQuietShell > 1300) {
          this.lastQuietShell = now;
          this.launch(undefined, undefined, { shape: pick(SHAPES), palette: pick(PALETTES) });
        }
      } else {
        this.detector.pause();
        if (this.autoOn && !this.showRunning) {
          this.autoTimer -= dt;
          if (this.autoTimer <= 0) {
            this.autoTimer = 95 + Math.random() * 140;
            this.launch();
          }
        }
      }

      /* 地面喷泉 */
      for (let i = this.fountains.length - 1; i >= 0; i--) {
        const ft = this.fountains[i];
        ft.t += dt; ft.life -= dt;
        if (ft.life <= 0) { this.fountains.splice(i, 1); continue; }
        ft.acc += ft.rate * dt;
        while (ft.acc >= 1) {
          ft.acc -= 1;
          const ang = ft.angle + rnd(-1, 1) * ft.spread;
          const sp = rnd(5.5, 9.5) * ft.power;
          const col = ft.palette[Math.floor(Math.random() * ft.palette.length)];
          if (this.sparks.length < MAX_SPARKS) {
            this.sparks.push({
              x: ft.x + rnd(-2, 2), y: ft.y, px: ft.x, py: ft.y,
              vx: Math.cos(ang) * sp + rnd(-0.4, 0.4), vy: Math.sin(ang) * sp,
              life: rnd(0.6, 1.0), maxLife: 1, decay: rnd(0.012, 0.02),
              color: col, size: rnd(1.1, 1.9), grav: 0.085, drag: 0.985,
              twinkle: Math.random() < 0.25, streak: 1.7, split: null, didSplit: false
            });
          }
        }
        const gg = ctx.createRadialGradient(ft.x, ft.y, 0, ft.x, ft.y, 34);
        gg.addColorStop(0, 'rgba(255, 230, 170, 0.14)');
        gg.addColorStop(1, 'rgba(255, 180, 80, 0)');
        ctx.globalAlpha = 1;
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.arc(ft.x, ft.y, 34, 0, TAU);
        ctx.fill();
      }

      /* 中心闪光 */
      for (let i = this.flashes.length - 1; i >= 0; i--) {
        const f = this.flashes[i];
        f.life -= 0.07 * dt;
        f.r += 18 * dt;
        if (f.life <= 0) { this.flashes.splice(i, 1); continue; }
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
        g.addColorStop(0, 'rgba(255,255,255,' + (0.35 * Math.min(1, f.life)) + ')');
        g.addColorStop(0.3, 'rgba(255,220,150,' + (0.22 * Math.min(1, f.life)) + ')');
        g.addColorStop(1, 'rgba(255,180,80,0)');
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, TAU);
        ctx.fill();
      }

      /* 扩散光环 */
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const rg = this.rings[i];
        rg.life -= 0.028 * dt;
        rg.r += (rg.maxR - rg.r) * 0.09 * dt + 2 * dt;
        if (rg.life <= 0) { this.rings.splice(i, 1); continue; }
        ctx.globalAlpha = rg.life * 0.35;
        ctx.strokeStyle = rg.color;
        ctx.lineWidth = 1.5 + rg.life * 1.5;
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.r, 0, TAU);
        ctx.stroke();
      }

      /* 火箭 */
      for (let i = this.rockets.length - 1; i >= 0; i--) {
        const r = this.rockets[i];
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.vy += r.grav * dt;
        r.trailT += dt;
        if (r.trailT >= 1.5) {
          r.trailT = 0;
          if (this.sparks.length < MAX_SPARKS) {
            this.sparks.push({
              x: r.x + rnd(-1.5, 1.5), y: r.y + rnd(0, 6), px: r.x, py: r.y,
              vx: rnd(-0.35, 0.35), vy: rnd(0.6, 1.4) - r.vy * 0.08,
              life: 1, maxLife: 1, decay: rnd(0.05, 0.08),
              color: Math.random() < 0.5 ? '#ffd76a' : r.color[0],
              size: rnd(0.9, 1.6), grav: 0.01, drag: 0.94,
              twinkle: Math.random() < 0.5, streak: 1.2, split: null, didSplit: false
            });
          }
        }
        ctx.globalAlpha = 1;
        const tailX = r.x - r.vx * 1.8;
        const tailY = r.y - r.vy * 1.8;
        const tg = ctx.createLinearGradient(r.x, r.y, tailX, tailY);
        tg.addColorStop(0, 'rgba(255, 235, 190, .85)');
        tg.addColorStop(1, 'rgba(255, 150, 60, 0)');
        ctx.strokeStyle = tg;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 245, 220, .95)';
        ctx.beginPath();
        ctx.arc(r.x, r.y, 2.4, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 200, 120, .35)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 4.5, 0, TAU);
        ctx.stroke();
        if (r.vy >= -0.2 || r.y <= r.targetY) {
          this.burst(r.x, r.y, r.color, r.shape || undefined, { scale: r.scale });
          this.rockets.splice(i, 1);
        }
      }

      /* 爆炸粒子 */
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const s = this.sparks[i];
        if (s.kind === 'text') {
          s.age += dt / 60;
          if (s.age >= s.total) { this.sparks.splice(i, 1); continue; }
          const k = Math.min(1, s.age / s.dur);
          const e = 1 - Math.pow(1 - k, 3);
          s.x = s.cx + (s.tx - s.cx) * e;
          s.y = s.cy + (s.ty - s.cy) * e;
          const fade = s.age > s.dur + s.hold ? Math.max(0, 1 - (s.age - s.dur - s.hold) / s.fade) : 1;
          const tw = 0.72 + 0.28 * Math.sin(now / 65 + s.ph);
          ctx.globalAlpha = clamp(fade * tw, 0, 1);
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.size, 0, TAU);
          ctx.fill();
          continue;
        }
        s.px = s.x; s.py = s.y;
        s.vx *= Math.pow(s.drag, dt);
        s.vy *= Math.pow(s.drag, dt);
        s.vy += s.grav * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= s.decay * dt;
        // crossette 分裂成四颗小彗星
        if (s.split && !s.didSplit && s.life <= s.split.at) {
          s.didSplit = true;
          const base = Math.atan2(s.vy, s.vx);
          // 分裂颗数、速度、寿命、大小均可由造型参数指定，缺省保持旧的四向分裂
          const sn = s.split.n || 4;
          const ssp = s.split.speed || null;
          const sdec = s.split.decay || null;
          const ssz = s.split.size || null;
          for (let k = 0; k < sn; k++) {
            if (this.sparks.length >= MAX_SPARKS) break;
            const a = base + k * TAU / sn + rnd(-0.3, 0.3);
            const sp = ssp ? rnd(ssp[0], ssp[1]) : rnd(1.4, 2.4);
            this.sparks.push({
              x: s.x, y: s.y, px: s.x, py: s.y,
              vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
              life: 1, maxLife: 1, decay: sdec ? rnd(sdec[0], sdec[1]) : rnd(0.016, 0.024),
              color: s.split.color, size: ssz ? rnd(ssz[0], ssz[1]) : rnd(1.1, 1.8), grav: 0.03, drag: 0.975,
              twinkle: true, streak: 1.4, split: null, didSplit: false
            });
          }
        }
        if (s.life <= 0) { this.sparks.splice(i, 1); continue; }
        if (s.y > this.h + 40) { this.sparks.splice(i, 1); continue; }
        const lifeA = Math.min(1, s.life / Math.min(1, s.maxLife));
        const tw = 0.5 + 0.5 * Math.sin(now / 42 + i * 1.7);
        const a = s.twinkle ? lifeA * (0.25 + 0.75 * tw * tw) : lifeA;
        if (a <= 0.01) continue;
        ctx.globalAlpha = clamp(a, 0, 1);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.size;
        ctx.beginPath();
        const k = s.streak || 1.6;
        ctx.moveTo(s.x - s.vx * k, s.y - s.vy * k);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();
        if (s.size >= 1.9) {
          ctx.globalAlpha = clamp(a * 0.55, 0, 1);
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.size * 0.42, 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      /* 整屏微亮 */
      if (this.screenPulse > 0.01) {
        ctx.fillStyle = 'rgba(255, 236, 200, ' + (this.screenPulse * 0.09).toFixed(3) + ')';
        ctx.fillRect(0, 0, w, h);
        this.screenPulse *= Math.pow(0.9, dt);
      } else {
        this.screenPulse = 0;
      }
      ctx.globalCompositeOperation = 'source-over';
      requestAnimationFrame(this.loop);
    }
  }

  window.BackgroundFX = BackgroundFX;
  window.Fireworks = Fireworks;
  window.FIREWORK_PALETTES = PALETTES;
  window.BeatDetector = BeatDetector;
  window.FIREWORK_SHAPES = SHAPES;
  window.FIREWORK_SHAPE_COUNT = SHAPES.length;
  window.FIREWORK_SHAPE_NAMES = SHAPE_NAMES;
  // 造型目录：返回 [{ id, name, family }]，供界面显示中文名与分类
  window.getShapeCatalog = function () {
    const out = [];
    for (let i = 0; i < SHAPE_REGISTRY.length; i++) {
      const c = SHAPE_REGISTRY[i];
      out.push({ id: c.id, name: c.name, family: c.family });
    }
    return out;
  };
})();
