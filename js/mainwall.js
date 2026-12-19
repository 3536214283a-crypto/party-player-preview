/*!
 * MainWall · 元旦晚会 2027 主界面动态壁纸
 * ------------------------------------------------------------------
 * 主界面专属：深空紫红夜空 + 旋转光幕 + 流动金红绸带 + 星云 + 星点 +
 * 上升金屑 + 流星 + 自动烟花；HTML 标题「元旦联欢晚会」逐字显现。
 * 接口：new MainWall(canvas)、start()、stop()、resize()、destroy()
 * 单 rAF 循环；页面隐藏自动暂停；prefers-reduced-motion 自动减量；
 * 全部资源内联，无外链、无 eval（符合页面 CSP）。
 * ------------------------------------------------------------------
 */
(function () {
  'use strict';

  var TAU = Math.PI * 2;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function rndInt(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }

  /* 预渲染光斑贴图：比每帧 shadowBlur 快很多 */
  function makeSprite(rgb, core) {
    var size = 96;
    var c = document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d');
    var grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    if (core) grd.addColorStop(0, 'rgba(255,255,255,.96)');
    else grd.addColorStop(0, 'rgba(' + rgb + ',.86)');
    grd.addColorStop(.2, 'rgba(' + rgb + ',.62)');
    grd.addColorStop(.52, 'rgba(' + rgb + ',.22)');
    grd.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, size, size);
    return c;
  }

  var SPR = {
    gold: makeSprite('255,196,96', false),
    spark: makeSprite('255,228,170', true),
    ember: makeSprite('255,178,74', true),
    orange: makeSprite('255,126,56', true),
    red: makeSprite('255,72,66', true),
    pink: makeSprite('255,118,178', true),
    blue: makeSprite('118,166,255', true),
    violet: makeSprite('178,128,255', true),
    white: makeSprite('255,246,224', true),
    nebGold: makeSprite('255,148,66', false),
    nebViolet: makeSprite('132,88,255', false),
    nebBlue: makeSprite('64,112,255', false),
    nebRed: makeSprite('255,56,88', false),
    nebTeal: makeSprite('58,198,198', false)
  };

  var FW_COLORS = [
    { spr: 'gold', color: '#ffd36b' },
    { spr: 'orange', color: '#ff9a3c' },
    { spr: 'red', color: '#ff5a4a' },
    { spr: 'pink', color: '#ff7fb0' },
    { spr: 'blue', color: '#9ec5ff' },
    { spr: 'violet', color: '#c39bff' },
    { spr: 'white', color: '#fff3c4' }
  ];

  function MainWall(canvas) {
    if (!canvas) throw new Error('MainWall: canvas required');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = 1; this.H = 1; this.dpr = 1; this._scale = 1;
    this._wantRun = false;
    this._running = false;
    this._raf = 0;
    this._last = 0;
    this._time = 0;
    this._reduced = false;
    try {
      this._reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { this._reduced = false; }
    this._frame = this._frame.bind(this);
    this._onVis = this._onVis.bind(this);
    this._onResize = this._onResize.bind(this);
    this._seed();
    this.resize();
    document.addEventListener('visibilitychange', this._onVis);
    window.addEventListener('resize', this._onResize);
    if (window.ResizeObserver) {
      this._ro = new ResizeObserver(this._onResize);
      this._ro.observe(canvas);
    }
  }

  MainWall.prototype._seed = function () {
    var i;
    this.stars = [];
    var starCount = this._reduced ? 90 : 170;
    for (i = 0; i < starCount; i++) {
      this.stars.push({
        x: Math.random(),
        y: Math.random() * .86,
        r: rnd(.6, 1.8),
        ph: rnd(0, TAU),
        sp: rnd(.5, 2.2),
        a: rnd(.35, .95),
        big: Math.random() < .08
      });
    }
    this.embers = [];
    var emberCount = this._reduced ? 26 : 64;
    for (i = 0; i < emberCount; i++) {
      this.embers.push({
        x: rnd(-.02, 1.02),
        y: rnd(-.05, 1.05),
        vy: rnd(.012, .045),
        ph: rnd(0, TAU),
        sw: rnd(.4, 1.1),
        size: rnd(2, 7),
        a: rnd(.25, .8)
      });
    }
    this.nebulae = [
      { x: .15, y: .22, r: .55, sp: .15, ax: .10, ay: .06, ph: .2, spr: 'nebViolet', a: .20 },
      { x: .82, y: .18, r: .50, sp: .12, ax: .08, ay: .07, ph: 1.4, spr: 'nebGold', a: .16 },
      { x: .50, y: .62, r: .62, sp: .10, ax: .12, ay: .05, ph: 2.6, spr: 'nebRed', a: .12 },
      { x: .28, y: .80, r: .48, sp: .17, ax: .07, ay: .05, ph: 3.8, spr: 'nebBlue', a: .14 },
      { x: .75, y: .72, r: .52, sp: .14, ax: .09, ay: .06, ph: 5.0, spr: 'nebTeal', a: .09 }
    ];
    this.ribbons = [
      { y: .58, amp: .075, freq: 1.35, speed: .30, ph: .3, thick: 18, c1: 'rgba(255,110,60,.085)', c2: 'rgba(255,200,110,.32)', c3: 'rgba(255,246,214,.72)' },
      { y: .68, amp: .060, freq: 1.05, speed: -.24, ph: 1.7, thick: 14, c1: 'rgba(120,90,255,.07)', c2: 'rgba(190,150,255,.24)', c3: 'rgba(240,220,255,.60)' },
      { y: .78, amp: .085, freq: 1.70, speed: .20, ph: 3.1, thick: 22, c1: 'rgba(255,80,120,.07)', c2: 'rgba(255,160,150,.26)', c3: 'rgba(255,230,190,.65)' },
      { y: .47, amp: .050, freq: 2.10, speed: .38, ph: 4.4, thick: 10, c1: 'rgba(255,180,70,.07)', c2: 'rgba(255,225,150,.28)', c3: 'rgba(255,252,235,.75)' }
    ];
    this.meteors = [];
    this.rockets = [];
    this.particles = [];
    this.flashes = [];
    this._meteorIn = 1.6;
    this._rocketIn = .55;
    this._rayCount = 9;
  };

  MainWall.prototype.resize = function () {
    var canvas = this.canvas;
    var W = canvas.clientWidth || (canvas.parentElement && canvas.parentElement.clientWidth) || 0;
    var H = canvas.clientHeight || (canvas.parentElement && canvas.parentElement.clientHeight) || 0;
    if (W < 2 || H < 2) return;
    // 与 wall.js 同策略：普通屏 1.25、大屏 1.0，控制像素量以保证动画流畅
    var bigScreen = Math.max(W, H) >= 1900 || (W * H) >= 2.2e6;
    var dpr = Math.min(window.devicePixelRatio || 1, bigScreen ? 1.0 : 1.25);
    this.W = W;
    this.H = H;
    this.dpr = dpr;
    this._scale = clamp(Math.min(W, H) / 900, .7, 1.7);
    var pw = Math.max(1, Math.round(W * dpr));
    var ph = Math.max(1, Math.round(H * dpr));
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._buildGradients();
  };

  MainWall.prototype._buildGradients = function () {
    var W = this.W, H = this.H, ctx = this.ctx, i;
    var bg = ctx.createLinearGradient(0, 0, W * .15, H);
    bg.addColorStop(0, '#130a2c');
    bg.addColorStop(.32, '#23103a');
    bg.addColorStop(.58, '#2e0d2a');
    bg.addColorStop(.82, '#22081a');
    bg.addColorStop(1, '#0b0410');
    this._bg = bg;
    var top = ctx.createRadialGradient(W * .5, -H * .05, 0, W * .5, -H * .05, Math.max(W, H) * .9);
    top.addColorStop(0, 'rgba(120,90,255,.30)');
    top.addColorStop(.45, 'rgba(100,50,160,.10)');
    top.addColorStop(1, 'rgba(60,20,90,0)');
    this._topGlow = top;
    var bottom = ctx.createRadialGradient(W * .5, H * 1.02, 0, W * .5, H * 1.02, Math.max(W, H) * .85);
    bottom.addColorStop(0, 'rgba(255,90,50,.26)');
    bottom.addColorStop(.5, 'rgba(200,50,60,.08)');
    bottom.addColorStop(1, 'rgba(120,20,40,0)');
    this._bottomGlow = bottom;
    var vig = ctx.createRadialGradient(W * .5, H * .46, Math.min(W, H) * .30, W * .5, H * .46, Math.max(W, H) * .78);
    vig.addColorStop(0, 'rgba(4,2,12,0)');
    vig.addColorStop(.65, 'rgba(4,2,12,.28)');
    vig.addColorStop(1, 'rgba(4,2,12,.78)');
    this._vignette = vig;
    this._rayGrads = [];
    var len = Math.max(W, H) * 1.2;
    for (i = 0; i < this._rayCount; i++) {
      var a = i / this._rayCount * TAU;
      var g = ctx.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
      g.addColorStop(0, 'rgba(255,225,160,0)');
      g.addColorStop(.14, 'rgba(255,205,130,.085)');
      g.addColorStop(.52, 'rgba(255,120,80,.055)');
      g.addColorStop(1, 'rgba(255,70,60,0)');
      this._rayGrads.push(g);
    }
  };

  MainWall.prototype.start = function () {
    this._wantRun = true;
    if (this._running) return;
    if (document.hidden) return;
    if (this.W < 2 || this.H < 2) this.resize();
    this._running = true;
    this._last = performance.now();
    this._raf = requestAnimationFrame(this._frame);
  };

  MainWall.prototype.stop = function () {
    this._wantRun = false;
    this._running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  };

  MainWall.prototype._onResize = function () {
    this.resize();
  };

  MainWall.prototype._onVis = function () {
    if (document.hidden) {
      if (this._running) {
        this._running = false;
        if (this._raf) cancelAnimationFrame(this._raf);
        this._raf = 0;
      }
    } else if (this._wantRun && !this._running) {
      this._running = true;
      this._last = performance.now();
      this._raf = requestAnimationFrame(this._frame);
    }
  };

  MainWall.prototype.destroy = function () {
    this.stop();
    document.removeEventListener('visibilitychange', this._onVis);
    window.removeEventListener('resize', this._onResize);
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
  };

  MainWall.prototype._frame = function (now) {
    if (!this._running) return;
    var dt = (now - this._last) / 1000;
    this._last = now;
    if (!(dt > 0)) dt = 1 / 60;
    if (dt > .05) dt = .05;
    this._time += dt;
    this._draw(this._time, dt);
    this._raf = requestAnimationFrame(this._frame);
  };

  MainWall.prototype._spawnMeteor = function () {
    var W = this.W, H = this.H;
    var sp = rnd(520, 820) * clamp(Math.min(W, H) / 900, .7, 1.4);
    var ang = rnd(2.55, 2.95);
    var life = rnd(.65, .95);
    this.meteors.push({
      x: rnd(.55, 1.05) * W,
      y: rnd(-.05, .25) * H,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      life: life,
      max: life
    });
  };

  MainWall.prototype._spawnRocket = function () {
    var W = this.W, H = this.H;
    var c = FW_COLORS[rndInt(0, FW_COLORS.length - 1)];
    var sx = rnd(.16, .84) * W;
    var tx = sx + rnd(-.10, .10) * W;
    var ty = rnd(.10, .38) * H;
    this.rockets.push({
      sx: sx, sy: H + 12, tx: tx, ty: ty,
      x: sx, y: H + 12, px: sx, py: H + 12,
      vx: 0, vy: -1,
      t: 0, dur: rnd(.85, 1.25), wob: rnd(0, TAU), color: c
    });
  };

  MainWall.prototype._explode = function (x, y, c) {
    var sc = this._scale;
    var n = this._reduced ? 14 : rndInt(30, 46);
    var i;
    for (i = 0; i < n; i++) {
      var a = rnd(0, TAU);
      var sp = rnd(70, 290) * sc;
      if (Math.random() < .22) sp *= .5;
      var life = rnd(.85, 1.65);
      this.particles.push({
        x: x, y: y, px: x, py: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - rnd(0, 30) * sc,
        life: life, max: life,
        size: rnd(8, 18) * sc,
        spr: c.spr, color: c.color
      });
    }
    var goldN = this._reduced ? 4 : 10;
    for (i = 0; i < goldN; i++) {
      var ga = rnd(0, TAU);
      var gs = rnd(20, 90) * sc;
      var gl = rnd(1.2, 2.1);
      this.particles.push({
        x: x, y: y, px: x, py: y,
        vx: Math.cos(ga) * gs,
        vy: Math.sin(ga) * gs - rnd(0, 20) * sc,
        life: gl, max: gl,
        size: rnd(6, 11) * sc,
        spr: 'gold', color: '#ffd36b'
      });
    }
    this.flashes.push({ x: x, y: y, r: rnd(90, 150) * sc, life: .38, max: .38 });
  };

  MainWall.prototype._update = function (t, dt) {
    var i;
    // 流星
    this._meteorIn -= dt;
    if (this._meteorIn <= 0) {
      this._meteorIn = this._reduced ? 9 : rnd(2.6, 5.5);
      if (!this._reduced) this._spawnMeteor();
    }
    for (i = this.meteors.length - 1; i >= 0; i--) {
      var m = this.meteors[i];
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.life -= dt;
      if (m.life <= 0) this.meteors.splice(i, 1);
    }
    // 烟花火箭
    this._rocketIn -= dt;
    if (this._rocketIn <= 0) {
      this._rocketIn = this._reduced ? 7 : rnd(1.1, 2.2);
      if (!this._reduced && this.rockets.length < 3 && this.particles.length < 190) this._spawnRocket();
    }
    for (i = this.rockets.length - 1; i >= 0; i--) {
      var r = this.rockets[i];
      r.px = r.x; r.py = r.y;
      r.t += dt;
      var rp = Math.min(1, r.t / r.dur);
      r.x = r.sx + (r.tx - r.sx) * rp + Math.sin(rp * 9 + r.wob) * 8;
      r.y = r.sy + (r.ty - r.sy) * (1 - Math.pow(1 - rp, 2.2));
      r.vx = (r.x - r.px) / dt;
      r.vy = (r.y - r.py) / dt;
      if (r.t >= r.dur) {
        this._explode(r.x, r.y, r.color);
        this.rockets.splice(i, 1);
      }
    }
    // 金屑
    for (i = 0; i < this.embers.length; i++) {
      var e = this.embers[i];
      e.y -= e.vy * dt;
      if (e.y < -.03) { e.y = 1.03; e.x = rnd(-.02, 1.02); }
    }
    // 烟花粒子
    for (i = this.particles.length - 1; i >= 0; i--) {
      var p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.px = p.x; p.py = p.y;
      p.vx *= Math.pow(.22, dt);
      p.vy = p.vy * Math.pow(.35, dt) + 80 * this._scale * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (i = this.flashes.length - 1; i >= 0; i--) {
      var f = this.flashes[i];
      f.life -= dt;
      if (f.life <= 0) this.flashes.splice(i, 1);
    }
  };

  MainWall.prototype._draw = function (t, dt) {
    var ctx = this.ctx, W = this.W, H = this.H, i, k;
    if (W < 2 || H < 2) return;
    this._update(t, dt);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = this._bg;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = this._topGlow;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = this._bottomGlow;
    ctx.fillRect(0, 0, W, H);

    var minS = Math.min(W, H);
    var sc = this._scale;

    // 星云
    ctx.globalCompositeOperation = 'lighter';
    for (i = 0; i < this.nebulae.length; i++) {
      var n = this.nebulae[i];
      var nx = n.x + Math.sin(t * n.sp + n.ph) * n.ax;
      var ny = n.y + Math.cos(t * n.sp * .8 + n.ph * 1.3) * n.ay;
      var nr = n.r * minS * (1 + Math.sin(t * n.sp * .6 + n.ph) * .06);
      ctx.globalAlpha = n.a * (.8 + .2 * Math.sin(t * .5 + n.ph));
      ctx.drawImage(SPR[n.spr], nx * W - nr, ny * H - nr, nr * 2, nr * 2);
    }

    // 星点
    ctx.fillStyle = '#fff3d6';
    for (i = 0; i < this.stars.length; i++) {
      var st = this.stars[i];
      var tw = .5 + .5 * Math.sin(t * st.sp + st.ph);
      var sa = st.a * (.35 + .65 * tw);
      if (st.big) {
        var ss = st.r * 9;
        ctx.globalAlpha = sa * .85;
        ctx.drawImage(SPR.spark, st.x * W - ss / 2, st.y * H - ss / 2, ss, ss);
      } else {
        ctx.globalAlpha = sa;
        var sr = st.r * .8;
        ctx.fillRect(st.x * W, st.y * H, sr, sr);
      }
    }

    // 旋转光幕
    ctx.save();
    ctx.translate(W * .5, H * .42);
    ctx.rotate(t * .045);
    ctx.globalCompositeOperation = 'lighter';
    var len = Math.max(W, H) * 1.2;
    for (i = 0; i < this._rayCount; i++) {
      var ang = i / this._rayCount * TAU;
      var hw = .045 + .016 * Math.sin(t * .35 + i * 1.7);
      ctx.globalAlpha = .85;
      ctx.fillStyle = this._rayGrads[i];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang - hw) * len, Math.sin(ang - hw) * len);
      ctx.lineTo(Math.cos(ang + hw) * len, Math.sin(ang + hw) * len);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 标题背后的暖色光晕
    ctx.globalCompositeOperation = 'lighter';
    var cr = minS * .62 * (1 + .06 * Math.sin(t * 1.3));
    ctx.globalAlpha = .16 + .05 * Math.sin(t * 1.1);
    ctx.drawImage(SPR.nebGold, W * .5 - cr, H * .42 - cr, cr * 2, cr * 2);

    // 流动绸带
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (i = 0; i < this.ribbons.length; i++) {
      var rb = this.ribbons[i];
      ctx.beginPath();
      var steps = 46;
      for (k = 0; k <= steps; k++) {
        var u = -.06 + 1.12 * k / steps;
        var yy = rb.y
          + Math.sin(u * rb.freq * TAU + t * rb.speed + rb.ph) * rb.amp
          + Math.sin(u * rb.freq * 1.7 * TAU - t * rb.speed * .65 + rb.ph * 1.7) * rb.amp * .42;
        var bx = u * W, by = yy * H;
        if (k === 0) ctx.moveTo(bx, by); else ctx.lineTo(bx, by);
      }
      ctx.globalAlpha = 1;
      ctx.lineWidth = rb.thick * sc;
      ctx.strokeStyle = rb.c1;
      ctx.stroke();
      ctx.lineWidth = rb.thick * .52 * sc;
      ctx.strokeStyle = rb.c2;
      ctx.stroke();
      ctx.lineWidth = rb.thick * .17 * sc;
      ctx.strokeStyle = rb.c3;
      ctx.stroke();
    }

    // 上升金屑
    for (i = 0; i < this.embers.length; i++) {
      var e = this.embers[i];
      var ex = (e.x + Math.sin(t * e.sw + e.ph) * .012) * W;
      var ey = e.y * H;
      var es = e.size * sc * 4;
      ctx.globalAlpha = e.a * (.55 + .45 * Math.sin(t * e.sw * 2 + e.ph));
      ctx.drawImage(SPR.ember, ex - es / 2, ey - es / 2, es, es);
    }

    // 流星
    ctx.lineCap = 'round';
    for (i = 0; i < this.meteors.length; i++) {
      var m = this.meteors[i];
      var ma = clamp(m.life / m.max, 0, 1);
      var tx = m.x - m.vx * .16;
      var ty = m.y - m.vy * .16;
      ctx.globalAlpha = ma * .28;
      ctx.strokeStyle = '#ffe7b0';
      ctx.lineWidth = 4 * sc;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(m.x, m.y);
      ctx.stroke();
      ctx.globalAlpha = ma;
      ctx.lineWidth = 1.4 * sc;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(m.x, m.y);
      ctx.stroke();
      ctx.globalAlpha = ma * .8;
      var ms = 22 * sc;
      ctx.drawImage(SPR.spark, m.x - ms / 2, m.y - ms / 2, ms, ms);
    }

    // 升空烟花
    for (i = 0; i < this.rockets.length; i++) {
      var r = this.rockets[i];
      var tailX = r.x - r.vx * .06;
      var tailY = r.y - r.vy * .06;
      ctx.globalAlpha = .3;
      ctx.strokeStyle = r.color.color;
      ctx.lineWidth = 4 * sc;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(r.x, r.y);
      ctx.stroke();
      ctx.globalAlpha = .9;
      ctx.lineWidth = 1.5 * sc;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(r.x, r.y);
      ctx.stroke();
      ctx.globalAlpha = .9;
      var rs = 26 * sc;
      ctx.drawImage(SPR[r.color.spr], r.x - rs / 2, r.y - rs / 2, rs, rs);
    }

    // 烟花爆炸粒子
    for (i = 0; i < this.particles.length; i++) {
      var p = this.particles[i];
      var pa = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = pa * pa * .85;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1, p.size * .16);
      ctx.beginPath();
      ctx.moveTo(p.px, p.py);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.globalAlpha = pa;
      var ps = p.size * (.6 + .4 * pa);
      ctx.drawImage(SPR[p.spr], p.x - ps / 2, p.y - ps / 2, ps, ps);
    }

    // 爆炸闪光
    for (i = 0; i < this.flashes.length; i++) {
      var f = this.flashes[i];
      var fa = f.life / f.max;
      ctx.globalAlpha = fa * .5;
      ctx.drawImage(SPR.spark, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
    }

    // 暗角，保证标题可读
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = this._vignette;
    ctx.fillRect(0, 0, W, H);
  };

  window.MainWall = MainWall;
})();
