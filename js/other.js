/* ============================================================
   元旦晚会播放器 · 其他节目模式 v4.0「2027 幸运抽奖之夜」
   文件：js/other.js（配合 css/other-upgrade.css）
   说明：
   - 本模块自管理 #otherStage 全部 DOM 与 #wheelModal 编辑弹窗，
     index.html 只需保留空的 <section class="other-stage" id="otherStage"></section>
   - 对外接口 window.OtherMode：init/refresh/onShow/onHide/resetTitle/
     spin/toggleHide/openEdit/toggleLabels/getState
   - 保留旧 localStorage 键 ny2027_wheel_shows；新增 ny2027_wheel_done_v2
     （已中记录，带节目单签名校验）与 ny2027_lucky_balls（号码池）
   - 原生 JS，无外链、无 eval，CSP 安全；音效由 WebAudio 现场合成
   ============================================================ */
(function () {
  'use strict';

  if (window.OtherMode && window.OtherMode.__v4) return;

  var TAU = Math.PI * 2;
  var WHEEL_KEY = 'ny2027_wheel_shows';
  var DONE_KEY = 'ny2027_wheel_done_v2';
  var BALL_KEY = 'ny2027_lucky_balls';
  var DEFAULT_SHOWS = ['跳舞', '唱歌', '小品', '魔术', '相声', '游戏', '才艺', '抽奖'];
  var SHOW_MIN = 2, SHOW_MAX = 12, SHOW_LEN = 10, BALL_MAX = 36;
  var SPIN_DUR = 4800, SPIN_TURNS = 7;
  var SECTOR_COLORS = ['#ff2e63', '#ff9f1c', '#ffd60a', '#2ec4b6', '#3a86ff', '#8338ec', '#ff006e', '#06d6a0', '#fb5607', '#118ab2', '#b5179e', '#ffbe0b'];
  var BALL_COLORS = ['#ff7aa8', '#ffd166', '#6ee7ff', '#b99cff', '#ffab4a', '#7cf2a6'];
  var DUST_COLORS = ['#ffe9a8', '#ff9bd8', '#8af2ff', '#ffffff', '#ffb347'];
  var CONFETTI_COLORS = ['#ff2e63', '#ffd60a', '#2ec4b6', '#3a86ff', '#8338ec', '#ff9f1c', '#ff8ad4', '#7af0ff', '#fff6cf'];
  var AWARDS = [
    { name: '特等奖', icon: '👑' },
    { name: '一等奖', icon: '🏆' },
    { name: '二等奖', icon: '🥈' },
    { name: '三等奖', icon: '🥉' },
    { name: '幸运奖', icon: '🍀' }
  ];
  var FORTUNES = [
    { name: '鸿运当头', stars: 5, tip: '手气拉满，大奖正在向你招手！' },
    { name: '吉星高照', stars: 5, tip: '好运连连，抽什么都合心意。' },
    { name: '喜气盈门', stars: 4, tip: '今晚喜气满满，放心大胆抽。' },
    { name: '福气满满', stars: 4, tip: '稳稳的好运，惊喜就在后头。' },
    { name: '蓄势待发', stars: 3, tip: '好运正在路上，先抽为敬！' }
  ];
  var LUCKY_COLORS = [
    { name: '鎏金', css: '#ffd35a' }, { name: '玫红', css: '#ff5fa2' },
    { name: '青蓝', css: '#5ff0ff' }, { name: '烈焰橙', css: '#ff8a1f' },
    { name: '星紫', css: '#b388ff' }, { name: '薄荷绿', css: '#2ec4b6' }
  ];

  /* ---------- 运行状态 ---------- */
  var S = {
    inited: false,
    active: false,
    shows: DEFAULT_SHOWS.slice(),
    done: new Set(),
    labelsPublic: false,
    hidden: false,
    spinning: false,
    lastResult: '',
    spins: 0,
    balls: [],
    currentBall: 0,
    rot: 0,
    spin: null,
    raf: 0,
    lastFrame: 0,
    lastWheelDraw: 0,
    fx: [],
    fxW: 0,
    fxH: 0,
    fxDpr: 1,
    modalOpen: false,
    draft: [],
    flick: null,
    toastTimer: 0,
    audio: null
  };
  var D = {};

  /* ---------- 小工具 ---------- */
  function byId(id) { return document.getElementById(id); }
  function on(el, ev, fn, opt) { if (el) el.addEventListener(ev, fn, opt || false); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function sigOf(arr) { return arr.join('|'); }
  function awardOf(num) { return AWARDS[(num * 7 + 3) % AWARDS.length]; }
  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }
  function removeKey(key) {
    try { localStorage.removeItem(key); } catch (e) {}
  }

  /* ---------- 提示条（模块自带，不依赖 app.js 的 toast） ---------- */
  function omToast(msg) {
    var el = D.toast;
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(S.toastTimer);
    S.toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  /* ---------- WebAudio 合成音效（首次用户手势时创建，静音/无音频设备也不报错） ---------- */
  function ensureAudio() {
    try {
      if (!S.audio) {
        var Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return null;
        S.audio = new Ctor();
      }
      if (S.audio.state === 'suspended' && S.audio.resume) {
        var pr = S.audio.resume();
        if (pr && pr.catch) pr.catch(function () {});
      }
      return S.audio;
    } catch (e) { return null; }
  }
  function blip(freq, endFreq, dur, type, vol, delay) {
    var ac = ensureAudio();
    if (!ac) return;
    try {
      var t0 = ac.currentTime + (delay || 0);
      var o = ac.createOscillator();
      var g = ac.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(freq, t0);
      if (endFreq && endFreq !== freq) o.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.08, t0 + Math.min(0.015, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      g.connect(ac.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.03);
    } catch (e) {}
  }
  function sfxTick() { blip(1250, 760, 0.055, 'square', 0.055); }
  function sfxWin() {
    var notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    for (var i = 0; i < notes.length; i++) blip(notes[i], notes[i], 0.42, 'triangle', 0.14, i * 0.085);
    blip(1568, 1568, 0.6, 'sine', 0.07, 0.42);
    blip(2093, 2093, 0.5, 'sine', 0.05, 0.5);
  }
  function sfxPop() { blip(520, 880, 0.1, 'triangle', 0.09); }
  function sfxBall() {
    blip(600, 900, 0.09, 'triangle', 0.1);
    blip(900, 1400, 0.12, 'triangle', 0.09, 0.09);
  }
  function sfxDenied() { blip(220, 150, 0.16, 'sawtooth', 0.06); }

  /* ---------- DOM 模板 ---------- */
  var STAGE_HTML = [
    '<div class="om-bg" aria-hidden="true">',
      '<div class="om-bg-beams om-bg-beams1"></div>',
      '<div class="om-bg-beams om-bg-beams2"></div>',
      '<div class="om-bg-grid"></div>',
      '<div class="om-bg-spot om-bg-spot1"></div>',
      '<div class="om-bg-spot om-bg-spot2"></div>',
      '<div class="om-bg-spot om-bg-spot3"></div>',
    '</div>',
    '<div class="om-year" aria-hidden="true">',
      '<span class="om-yd"><i>2</i></span>',
      '<span class="om-yd"><i>0</i></span>',
      '<span class="om-yd"><i>2</i></span>',
      '<span class="om-yd"><i>7</i></span>',
    '</div>',
    '<canvas class="om-fx" id="omFx" aria-hidden="true"></canvas>',
    '<div class="om-wrap">',
      '<header class="om-head">',
        '<div class="om-title">',
          '<span class="om-title-badge"><b>2027</b><i>🐑</i></span>',
          '<div class="om-title-txt">',
            '<h2>幸运抽奖之夜</h2>',
            '<p>LUCKY DRAW · 三羊开泰 · 抽到哪个演哪个</p>',
          '</div>',
        '</div>',
        '<div class="om-tools" id="omTools">',
          '<button class="om-tool" id="btnWheelHide" type="button" title="隐藏转盘 (H)" aria-pressed="false"><span class="om-tool-ic">⛶</span><span class="om-tool-tx">隐藏转盘</span><kbd>H</kbd></button>',
          '<button class="om-tool" id="btnWheelEdit" type="button" title="编辑节目 (E)"><span class="om-tool-ic">✎</span><span class="om-tool-tx">编辑节目</span><kbd>E</kbd></button>',
          '<button class="om-tool" id="btnWheelLabels" type="button" title="公开节目名 (Q)" aria-pressed="false"><span class="om-tool-ic">🙈</span><span class="om-tool-tx">公开节目名</span><kbd>Q</kbd></button>',
        '</div>',
      '</header>',
      '<div class="om-grid">',
        '<main class="om-center">',
          '<div class="om-marquee" aria-hidden="true">',
            '<div class="om-marquee-track">',
              '<span>🎁 特等奖</span><i>✦</i><span>🏆 一等奖</span><i>✦</i><span>🥈 二等奖</span><i>✦</i><span>🥉 三等奖</span><i>✦</i><span>🍀 幸运奖</span><i>✦</i>',
              '<span>🎁 特等奖</span><i>✦</i><span>🏆 一等奖</span><i>✦</i><span>🥈 二等奖</span><i>✦</i><span>🥉 三等奖</span><i>✦</i><span>🍀 幸运奖</span><i>✦</i>',
            '</div>',
          '</div>',
          '<div class="om-wheel-panel" id="omWheelPanel">',
            '<div class="om-wheel-halo" aria-hidden="true"></div>',
            '<div class="om-wheel-speed" aria-hidden="true"></div>',
            '<div class="om-wheel-stage" id="omWheelStage">',
              '<canvas id="wheelCanvas" width="760" height="760" aria-label="节目转盘"></canvas>',
              '<div class="om-pointer" id="omPointer" aria-hidden="true"></div>',
              '<button class="om-hub" id="btnSpin" type="button" title="转一下（空格）">',
                '<span class="om-hub-ring" aria-hidden="true"></span>',
                '<b class="om-hub-main">抽</b>',
                '<small class="om-hub-sub">SPACE ␣</small>',
              '</button>',
            '</div>',
          '</div>',
          '<div class="om-result wheel-result" id="omResult">',
            '<div class="om-result-kicker" id="omResultKicker">✦ 三羊开泰 · 今晚演什么 ✦</div>',
            '<h2 class="om-result-name wr-name" id="wrName">惊喜</h2>',
            '<p class="om-result-sub wr-sub" id="wrSub">点转盘或按空格开始</p>',
            '<button class="om-btn ghost result-spin" id="btnSpinAlt" type="button">🎡 抽一个节目 <kbd>␣</kbd></button>',
          '</div>',
        '</main>',
        '<aside class="om-side om-side-r">',
          '<section class="om-card om-fortune">',
            '<div class="om-card-head"><h3>🔮 今日运势</h3><span class="om-chip" id="omFortuneDate">--</span></div>',
            '<div class="om-fortune-main">',
              '<div class="om-fortune-name" id="omFortuneName">吉星高照</div>',
              '<div class="om-fortune-stars" id="omFortuneStars">★★★★★</div>',
            '</div>',
            '<p class="om-fortune-tip" id="omFortuneTip">今晚好运正在加载…</p>',
            '<div class="om-fortune-meta"><span>幸运色 <b id="omLuckyColor">鎏金</b></span><span>幸运号 <b id="omLuckyNum">01</b></span></div>',
            '<div class="om-stats">',
              '<div class="om-stat"><b id="omSpinCount">0</b><span>抽奖次数</span></div>',
              '<div class="om-stat"><b id="omDoneStat">0 / 8</b><span>已抽节目</span></div>',
            '</div>',
          '</section>',
          '<section class="om-card om-done">',
            '<div class="om-card-head"><h3>🏅 已中名单</h3><span class="om-chip" id="doneCount">0 / 8</span></div>',
            '<div class="om-done-list" id="doneList"></div>',
            '<button class="om-btn ghost small" id="btnResetDone" type="button">↺ 重置全部已中</button>',
          '</section>',
        '</aside>',
      '</div>',
    '</div>',
    '<div class="om-toast" id="omToast" role="status" aria-live="polite"></div>'
  ].join('');

  var MODAL_HTML = [
    '<div class="om-modal-box" role="document">',
      '<div class="om-modal-head">',
        '<div>',
          '<span class="om-modal-kicker">🎡 SPIN WHEEL LINE-UP</span>',
          '<h3>编辑转盘节目</h3>',
        '</div>',
        '<button class="om-modal-x" id="wmClose" type="button" title="关闭 (Esc)">✕</button>',
      '</div>',
      '<p class="om-modal-tip">抽到哪个，今晚就演哪个 · 最少 2 个、最多 12 个 · 保存后会清空「已中」记录</p>',
      '<div class="om-wm-list" id="wmList"></div>',
      '<button class="om-wm-add" id="wmAdd" type="button">＋ 添加一个节目 <span class="om-wm-count" id="wmCount">0 / 12</span></button>',
      '<div class="om-wm-actions">',
        '<button class="om-wm-btn ghost" id="wmCancel" type="button">取消</button>',
        '<button class="om-wm-btn save" id="wmSave" type="button">💾 保存节目单</button>',
      '</div>',
    '</div>'
  ].join('');

  /* ---------- 构建 DOM ---------- */
  function buildDOM() {
    var stage = byId('otherStage');
    if (!stage) {
      stage = document.createElement('section');
      stage.className = 'other-stage';
      stage.id = 'otherStage';
      document.body.appendChild(stage);
    }
    D.stage = stage;
    stage.innerHTML = STAGE_HTML;

    // 旧版 #wheelModal 若存在（lead 保留旧节点也没关系），这里移除后自建
    var oldModal = byId('wheelModal');
    if (oldModal && oldModal.parentNode) oldModal.parentNode.removeChild(oldModal);
    var modal = document.createElement('div');
    modal.className = 'om-modal';
    modal.id = 'wheelModal';
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', '编辑转盘节目');
    modal.innerHTML = MODAL_HTML;
    document.body.appendChild(modal);

    D.modal = modal;
    D.wheel = byId('wheelCanvas');
    D.ctx = D.wheel.getContext('2d');
    var px = Math.round(760 * Math.max(1, Math.min(1.6, window.devicePixelRatio || 1)));
    D.wheel.width = px;
    D.wheel.height = px;
    D.fx = byId('omFx');
    D.fxCtx = D.fx ? D.fx.getContext('2d') : null;
    D.wheelPanel = byId('omWheelPanel');
    D.wheelStage = byId('omWheelStage');
    D.pointer = byId('omPointer');
    D.spinBtn = byId('btnSpin');
    D.spinAlt = byId('btnSpinAlt');
    D.result = byId('omResult');
    D.wrName = byId('wrName');
    D.wrSub = byId('wrSub');
    D.resultKicker = byId('omResultKicker');
    D.btnHide = byId('btnWheelHide');
    D.btnEdit = byId('btnWheelEdit');
    D.btnLabels = byId('btnWheelLabels');
    D.btnResetDone = byId('btnResetDone');
    D.doneList = byId('doneList');
    D.doneCount = byId('doneCount');
    D.spinCount = byId('omSpinCount');
    D.doneStat = byId('omDoneStat');
    D.fortuneDate = byId('omFortuneDate');
    D.fortuneName = byId('omFortuneName');
    D.fortuneStars = byId('omFortuneStars');
    D.fortuneTip = byId('omFortuneTip');
    D.luckyColor = byId('omLuckyColor');
    D.luckyNum = byId('omLuckyNum');
    D.toast = byId('omToast');
    D.wmList = byId('wmList');
    D.wmAdd = byId('wmAdd');
    D.wmSave = byId('wmSave');
    D.wmCancel = byId('wmCancel');
    D.wmClose = byId('wmClose');
    D.wmCount = byId('wmCount');

  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    on(D.spinBtn, 'click', function () { spin(); });
    on(D.spinAlt, 'click', function () { spin(); });
    on(D.btnHide, 'click', function () { ensureAudio(); toggleHide(); });
    on(D.btnEdit, 'click', function () { ensureAudio(); openEdit(); });
    on(D.btnLabels, 'click', function () { ensureAudio(); toggleLabels(); });
    on(D.btnResetDone, 'click', function () { ensureAudio(); resetDone(); });
    on(D.wheel, 'click', onWheelClick);
    on(D.modal, 'click', function (e) { if (e.target === D.modal) closeModal(); });
    on(D.wmAdd, 'click', function () { ensureAudio(); addDraftRow(); });
    on(D.wmSave, 'click', function () { ensureAudio(); saveDraft(); });
    on(D.wmCancel, 'click', function () { ensureAudio(); closeModal(); });
    on(D.wmClose, 'click', function () { ensureAudio(); closeModal(); });

    // 弹窗内按键：留在弹窗内处理，避免触发 app.js 全局快捷键；Esc 关闭
    on(D.modal, 'keydown', function (e) {
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
        return;
      }
      e.stopPropagation();
    });
    // 舞台上聚焦按钮时，空格/回车交给按钮自身，避免与 app.js 的空格抽奖重复触发
    on(D.stage, 'keydown', function (e) {
      var t = e.target;
      if (t && t.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter' || e.key === 'Spacebar')) {
        e.stopPropagation();
      }
    });

    on(window, 'resize', function () {
      resizeFx();
      redrawNow();
    });
    on(window, 'orientationchange', function () {
      setTimeout(function () { resizeFx(); redrawNow(); }, 180);
    });
    on(document, 'visibilitychange', function () {
      S.lastFrame = performance.now();
      S.lastWheelDraw = 0;
      if (!document.hidden && S.active) ensureLoop();
    });
  }

  /* ---------- 读取 / 保存 localStorage ---------- */
  function readStorage() {
    var shows = DEFAULT_SHOWS.slice();
    var raw = loadJSON(WHEEL_KEY, null);
    if (Array.isArray(raw)) {
      var cleaned = raw.map(function (x) { return String(x == null ? '' : x).trim(); })
        .filter(function (x) { return !!x; })
        .slice(0, SHOW_MAX);
      if (cleaned.length >= SHOW_MIN) shows = cleaned;
    }
    S.shows = shows;

    S.done = new Set();
    var d = loadJSON(DONE_KEY, null);
    if (d && Array.isArray(d.idx) && d.sig === sigOf(S.shows)) {
      for (var i = 0; i < d.idx.length; i++) {
        var idx = d.idx[i];
        if (typeof idx === 'number' && idx >= 0 && idx < S.shows.length && Math.floor(idx) === idx) S.done.add(idx);
      }
    }

    S.balls = [];
    var b = loadJSON(BALL_KEY, null);
    if (Array.isArray(b)) {
      var seen = {};
      for (var k = 0; k < b.length; k++) {
        var n = Number(b[k]);
        if (Math.floor(n) === n && n >= 1 && n <= BALL_MAX && !seen[n]) {
          seen[n] = true;
          S.balls.push(n);
        }
      }
    }
    S.currentBall = S.balls.length ? S.balls[S.balls.length - 1] : 0;
  }
  function saveDone() {
    var idx = [];
    S.done.forEach(function (i) { idx.push(i); });
    idx.sort(function (a, b) { return a - b; });
    saveJSON(DONE_KEY, { sig: sigOf(S.shows), idx: idx });
  }
  function saveShows() {
    try { localStorage.setItem(WHEEL_KEY, JSON.stringify(S.shows)); } catch (e) {}
  }

  /* ---------- 状态渲染 ---------- */
  function updateHideBtn() {
    if (!D.btnHide) return;
    var h = !!S.hidden;
    D.btnHide.querySelector('.om-tool-ic').textContent = h ? '🎡' : '⛶';
    D.btnHide.querySelector('.om-tool-tx').textContent = h ? '显示转盘' : '隐藏转盘';
    D.btnHide.title = h ? '显示转盘 (H)' : '隐藏转盘 (H)';
    D.btnHide.setAttribute('aria-pressed', h ? 'true' : 'false');
  }
  function updateLabelsBtn() {
    if (!D.btnLabels) return;
    var pub = !!S.labelsPublic;
    D.btnLabels.querySelector('.om-tool-ic').textContent = pub ? '👁' : '🙈';
    D.btnLabels.querySelector('.om-tool-tx').textContent = pub ? '隐藏节目名' : '公开节目名';
    D.btnLabels.title = pub ? '隐藏节目名 (Q)' : '公开节目名 (Q)';
    D.btnLabels.setAttribute('aria-pressed', pub ? 'true' : 'false');
  }
  function updateStats() {
    var total = S.shows.length;
    var doneN = 0;
    S.done.forEach(function (i) { if (i >= 0 && i < total) doneN++; });
    if (D.spinCount) D.spinCount.textContent = String(S.spins);
    if (D.doneStat) D.doneStat.textContent = doneN + ' / ' + total;
    if (D.doneCount) D.doneCount.textContent = doneN + ' / ' + total;
    if (D.ballStat) D.ballStat.textContent = S.balls.length + ' / ' + BALL_MAX;
    if (D.btnResetDone) D.btnResetDone.disabled = doneN === 0;
  }
  function updateFortune() {
    if (!D.fortuneName) return;
    var d = new Date();
    var key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    var h = 2166136261;
    for (var i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    var f = FORTUNES[h % FORTUNES.length];
    var lc = LUCKY_COLORS[(h >>> 8) % LUCKY_COLORS.length];
    var ln = ((h >>> 16) % BALL_MAX) + 1;
    D.fortuneDate.textContent = (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
    D.fortuneName.textContent = f.name;
    D.fortuneStars.textContent = '★★★★★'.slice(0, f.stars) + '☆☆☆☆☆'.slice(0, 5 - f.stars);
    D.fortuneTip.textContent = f.tip;
    D.luckyColor.textContent = lc.name;
    D.luckyColor.style.color = lc.css;
    D.luckyNum.textContent = pad2(ln);
  }
  function renderBalls(pop) {
    if (!D.ballGrid) return;
    var drawn = {};
    for (var i = 0; i < S.balls.length; i++) drawn[S.balls[i]] = true;
    var cur = S.currentBall;
    D.ballCount.textContent = S.balls.length + ' / ' + BALL_MAX;
    D.ballNow.textContent = cur ? pad2(cur) : '--';
    D.ballNow.classList.toggle('empty', !cur);
    if (pop) {
      D.ballNow.classList.remove('pop');
      void D.ballNow.offsetWidth;
      D.ballNow.classList.add('pop');
    }
    if (cur) {
      var aw = awardOf(cur);
      D.ballAward.textContent = aw.icon + ' ' + aw.name;
      D.ballAward.classList.add('on');
    } else {
      D.ballAward.textContent = '等待开奖';
      D.ballAward.classList.remove('on');
    }
    for (var k = 0; k < D.ballEls.length; k++) {
      var n = k + 1;
      var el = D.ballEls[k];
      el.classList.toggle('drawn', !!drawn[n]);
      el.classList.toggle('current', n === cur);
    }
    D.ballHistory.innerHTML = '';
    var shown = S.balls.slice(-9).reverse();
    for (var j = 0; j < shown.length; j++) {
      var chip = document.createElement('span');
      chip.className = 'om-ball-chip' + (j === 0 ? ' latest' : '');
      chip.textContent = pad2(shown[j]);
      D.ballHistory.appendChild(chip);
    }
  }
  function renderDone() {
    if (!D.doneList) return;
    D.doneList.innerHTML = '';
    var items = [];
    S.done.forEach(function (i) { if (i >= 0 && i < S.shows.length) items.push(i); });
    items.sort(function (a, b) { return a - b; });
    if (!items.length) {
      var empty = document.createElement('div');
      empty.className = 'om-done-empty';
      empty.innerHTML = '还没有抽中的节目<br>转一下转盘试试手气吧';
      D.doneList.appendChild(empty);
      return;
    }
    for (var k = 0; k < items.length; k++) {
      (function (idx) {
        var row = document.createElement('button');
        row.type = 'button';
        row.className = 'om-done-item';
        row.setAttribute('data-idx', String(idx));
        row.title = '点击恢复「' + S.shows[idx] + '」，可再次抽取';
        var no = document.createElement('span');
        no.className = 'om-done-no';
        no.textContent = pad2(idx + 1);
        var nm = document.createElement('span');
        nm.className = 'om-done-name';
        nm.textContent = S.shows[idx];
        var rs = document.createElement('span');
        rs.className = 'om-done-restore';
        rs.textContent = '↩ 恢复';
        row.appendChild(no);
        row.appendChild(nm);
        row.appendChild(rs);
        row.addEventListener('click', function () { ensureAudio(); restoreShow(idx); });
        D.doneList.appendChild(row);
      })(items[k]);
    }
  }
  function renderAll() {
    updateFortune();
    renderDone();
    updateStats();
    updateHideBtn();
    updateLabelsBtn();
    drawWheel(performance.now());
  }

  /* ---------- 转盘绘制 ---------- */
  function drawWheel(now) {
    if (!D.ctx) return;
    var cv = D.wheel;
    var ctx = D.ctx;
    var W = cv.width, H = cv.height, cx = W / 2, cy = H / 2;
    var R = W / 2 - 4;
    var n = S.shows.length;
    if (!n) return;
    var t = now || performance.now();
    var rot = S.rot;
    var step = TAU / n;
    var secR = R * 0.845;
    var rimOut = R;

    ctx.clearRect(0, 0, W, H);

    // 1) 外圈金色边框
    ctx.beginPath();
    ctx.arc(cx, cy, rimOut, 0, TAU);
    var rg = ctx.createRadialGradient(cx, cy, secR, cx, cy, rimOut);
    rg.addColorStop(0, '#6a3410');
    rg.addColorStop(0.28, '#ffd35a');
    rg.addColorStop(0.55, '#fff6cf');
    rg.addColorStop(0.8, '#e39a2a');
    rg.addColorStop(1, '#7a3d10');
    ctx.fillStyle = rg;
    ctx.fill();

    // 2) 内圈暗底
    ctx.beginPath();
    ctx.arc(cx, cy, secR, 0, TAU);
    ctx.fillStyle = '#190730';
    ctx.fill();

    // 3) 扇区
    for (var i = 0; i < n; i++) {
      var a0 = rot + i * step - Math.PI / 2;
      var a1 = a0 + step;
      var done = S.done.has(i);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, secR, a0, a1);
      ctx.closePath();
      ctx.fillStyle = done ? '#2b2240' : SECTOR_COLORS[i % SECTOR_COLORS.length];
      ctx.fill();
      if (done) {
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = 'rgba(255,255,255,.07)';
        ctx.lineWidth = 6;
        for (var k = -secR; k < secR; k += 24) {
          ctx.beginPath();
          ctx.moveTo(cx + k, cy - secR);
          ctx.lineTo(cx + k + secR * 1.2, cy + secR);
          ctx.stroke();
        }
        ctx.restore();
      }
      // 扇区间的金线
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * secR, cy + Math.sin(a0) * secR);
      ctx.strokeStyle = 'rgba(255, 244, 214, .5)';
      ctx.lineWidth = Math.max(2, W * 0.0026);
      ctx.stroke();
    }

    // 4) 扇区整体立体光影
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, secR, 0, TAU);
    ctx.clip();
    var shade = ctx.createRadialGradient(cx, cy, secR * 0.28, cx, cy, secR);
    shade.addColorStop(0, 'rgba(255,255,255,.24)');
    shade.addColorStop(0.36, 'rgba(255,255,255,.05)');
    shade.addColorStop(0.72, 'rgba(0,0,0,.06)');
    shade.addColorStop(1, 'rgba(0,0,0,.44)');
    ctx.fillStyle = shade;
    ctx.fillRect(cx - secR, cy - secR, secR * 2, secR * 2);
    ctx.restore();

    // 5) 外圈跑马灯珠
    var bulbN = 24;
    var tPhase = Math.floor(t / (S.spinning ? 65 : 150));
    var bulbR = secR + (rimOut - secR) * 0.52;
    for (var b = 0; b < bulbN; b++) {
      var ang = b / bulbN * TAU - Math.PI / 2;
      var bx = cx + Math.cos(ang) * bulbR;
      var by = cy + Math.sin(ang) * bulbR;
      var bc = b % 3 === 0 ? '#fff3b8' : (b % 3 === 1 ? '#ff8ad4' : '#8af2ff');
      var isOn = ((b + tPhase) % 3 === 0);
      if (isOn) {
        ctx.globalAlpha = 0.38;
        ctx.fillStyle = bc;
        ctx.beginPath();
        ctx.arc(bx, by, W * 0.0145, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fffbe8';
        ctx.beginPath();
        ctx.arc(bx, by, W * 0.0062, 0, TAU);
        ctx.fill();
      } else {
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = '#5a2a0e';
        ctx.beginPath();
        ctx.arc(bx, by, W * 0.0048, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    // 6) 扇区文字
    var fsBase = R * Math.min(0.115, Math.max(0.075, 0.42 / n + 0.05));
    for (var j = 0; j < n; j++) {
      var mid = rot + (j + 0.5) * step - Math.PI / 2;
      var isDone = S.done.has(j);
      var label = (S.labelsPublic || isDone) ? String(S.shows[j]) : '?';
      if (label.length > 6) label = label.slice(0, 6) + '…';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(mid + Math.PI / 2);
      var d = secR * 0.655;
      var fs = fsBase;
      var maxW = 2 * d * Math.tan(step / 2) * 0.82;
      var fstr = '800 ' + Math.round(fs) + 'px "Noto Sans SC", "Microsoft YaHei", "PingFang SC", "Heiti SC", sans-serif';
      ctx.font = fstr;
      var tw = ctx.measureText(label).width;
      if (tw > maxW && tw > 0) {
        fs = Math.max(12, fs * maxW / tw);
        ctx.font = '800 ' + Math.round(fs) + 'px "Noto Sans SC", "Microsoft YaHei", "PingFang SC", "Heiti SC", sans-serif';
        tw = ctx.measureText(label).width;
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isDone ? 'rgba(224,218,238,.58)' : (label === '?' ? '#ffe9a8' : '#fffdf5');
      ctx.shadowColor = isDone ? 'rgba(0,0,0,.5)' : 'rgba(60, 10, 40, .8)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.fillText(label, 0, -d);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      if (isDone) {
        var lw = Math.max(tw * 0.55, fs * 1.2);
        ctx.beginPath();
        ctx.moveTo(-lw, -d);
        ctx.lineTo(lw, -d);
        ctx.strokeStyle = 'rgba(255, 245, 225, .55)';
        ctx.lineWidth = Math.max(2, fs * 0.075);
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      ctx.restore();
    }

    // 7) 中心金环底盘
    var hubR = R * 0.315;
    ctx.beginPath();
    ctx.arc(cx, cy, hubR, 0, TAU);
    var hg = ctx.createRadialGradient(cx - hubR * 0.3, cy - hubR * 0.35, hubR * 0.1, cx, cy, hubR);
    hg.addColorStop(0, '#fff2b0');
    hg.addColorStop(0.55, '#ffb02e');
    hg.addColorStop(1, '#b3123f');
    ctx.fillStyle = hg;
    ctx.fill();
    ctx.lineWidth = Math.max(3, R * 0.014);
    ctx.strokeStyle = '#fff3c4';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, hubR * 0.82, 0, TAU);
    ctx.fillStyle = 'rgba(30, 6, 48, .94)';
    ctx.fill();
    ctx.lineWidth = Math.max(2, R * 0.009);
    ctx.strokeStyle = 'rgba(255, 224, 150, .68)';
    ctx.stroke();

    // 8) 外缘描边
    ctx.beginPath();
    ctx.arc(cx, cy, rimOut - 1.5, 0, TAU);
    ctx.strokeStyle = '#fff6cf';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, secR + 1, 0, TAU);
    ctx.strokeStyle = 'rgba(255, 224, 150, .8)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  function redrawNow() {
    S.lastWheelDraw = 0;
    drawWheel(performance.now());
    if (D.fx && D.fxCtx) drawFx(performance.now());
  }

  /* ---------- 粒子 / 彩带 / 星光（单 canvas） ---------- */
  function resizeFx() {
    if (!D.fx) return;
    var w = D.stage.clientWidth || window.innerWidth || 1;
    var h = D.stage.clientHeight || window.innerHeight || 1;
    var dpr = Math.max(1, Math.min(1.5, window.devicePixelRatio || 1));
    D.fx.width = Math.max(1, Math.round(w * dpr));
    D.fx.height = Math.max(1, Math.round(h * dpr));
    S.fxW = w;
    S.fxH = h;
    S.fxDpr = dpr;
    // 移除越界环境污染后补足环境粒子
    S.fx = S.fx.filter(function (p) { return p.kind !== 'dust' || (p.x < w + 20 && p.y < h + 20); });
    seedAmbient();
  }
  function newDust() {
    var w = S.fxW || window.innerWidth || 1;
    var h = S.fxH || window.innerHeight || 1;
    return {
      kind: 'dust',
      x: Math.random() * w,
      y: h * (0.25 + Math.random() * 0.9),
      vx: (Math.random() - 0.5) * 0.22,
      vy: -(0.1 + Math.random() * 0.32),
      size: 1.2 + Math.random() * 2.1,
      color: DUST_COLORS[Math.floor(Math.random() * DUST_COLORS.length)],
      age: 0,
      ttl: 5000 + Math.random() * 6000,
      phase: Math.random() * TAU
    };
  }
  function seedAmbient() {
    var count = 0;
    for (var i = 0; i < S.fx.length; i++) if (S.fx[i].kind === 'dust') count++;
    while (count < 30) {
      S.fx.push(newDust());
      count++;
    }
  }
  function confettiBurst(cx, cy, n) {
    for (var i = 0; i < n; i++) {
      if (S.fx.length > 340) break;
      var ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5;
      var sp = 5 + Math.random() * 9;
      S.fx.push({
        kind: 'confetti',
        x: cx,
        y: cy,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 1.5,
        g: 0.16 + Math.random() * 0.07,
        w: 6 + Math.random() * 7,
        h: 9 + Math.random() * 10,
        rot: Math.random() * TAU,
        vr: (Math.random() - 0.5) * 0.45,
        color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
        age: 0,
        ttl: 1500 + Math.random() * 1600,
        wob: Math.random() * TAU
      });
    }
  }
  function sparkBurst(cx, cy, n, colors) {
    var pal = colors || ['#fff6cf', '#ffe07a', '#ff8ad4', '#7af0ff', '#ffffff'];
    for (var i = 0; i < n; i++) {
      if (S.fx.length > 340) break;
      var ang = Math.random() * TAU;
      var sp = 2.5 + Math.random() * 8.5;
      S.fx.push({
        kind: 'spark',
        x: cx,
        y: cy,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        g: 0.045,
        size: 1.6 + Math.random() * 2.6,
        color: pal[Math.floor(Math.random() * pal.length)],
        age: 0,
        ttl: 550 + Math.random() * 800,
        vr: 0
      });
    }
  }
  function coinBurst(cx, cy, n) {
    for (var i = 0; i < n; i++) {
      if (S.fx.length > 340) break;
      var ang = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
      var sp = 6 + Math.random() * 8;
      S.fx.push({
        kind: 'coin',
        x: cx,
        y: cy,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 2,
        g: 0.22,
        size: 5 + Math.random() * 4,
        color: Math.random() < 0.5 ? '#ffd35a' : '#ffe9a8',
        age: 0,
        ttl: 1300 + Math.random() * 700,
        rot: 0,
        vr: 0.18 + Math.random() * 0.22
      });
    }
  }
  function celebrate() {
    if (!D.stage) return;
    var sr = D.stage.getBoundingClientRect();
    var w = S.fxW || window.innerWidth || 1600;
    var h = S.fxH || window.innerHeight || 900;
    var cx = w / 2, cy = h * 0.52;
    if (D.wheelPanel && D.wheelPanel.offsetWidth) {
      var wr = D.wheelPanel.getBoundingClientRect();
      cx = wr.left - sr.left + wr.width / 2;
      cy = wr.top - sr.top + wr.height / 2;
    }
    if (!S.fxW) { S.fxW = w; S.fxH = h; }
    confettiBurst(cx, cy, 80);
    sparkBurst(cx, cy, 42);
    coinBurst(cx, cy, 16);
    // 从顶部飘落的彩带
    for (var i = 0; i < 46; i++) {
      if (S.fx.length > 340) break;
      S.fx.push({
        kind: 'confetti',
        x: Math.random() * w,
        y: -20 - Math.random() * h * 0.25,
        vx: (Math.random() - 0.5) * 1.6,
        vy: 2.2 + Math.random() * 3.2,
        g: 0.035,
        w: 6 + Math.random() * 7,
        h: 10 + Math.random() * 10,
        rot: Math.random() * TAU,
        vr: (Math.random() - 0.5) * 0.35,
        color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
        age: 0,
        ttl: 2400 + Math.random() * 1600,
        wob: Math.random() * TAU
      });
    }
    D.stage.classList.remove('om-celebrate');
    void D.stage.offsetWidth;
    D.stage.classList.add('om-celebrate');
    setTimeout(function () { if (D.stage) D.stage.classList.remove('om-celebrate'); }, 1000);
  }
  function updateFx(dt, now) {
    var f = Math.min(3.2, dt / 16.67);
    var fx = S.fx;
    for (var i = fx.length - 1; i >= 0; i--) {
      var p = fx[i];
      p.age += dt;
      if (p.kind === 'dust') {
        p.x += p.vx * f;
        p.y += p.vy * f;
        if (p.age > p.ttl || p.y < -12 || p.x < -12 || p.x > S.fxW + 12) { fx.splice(i, 1); continue; }
      } else if (p.kind === 'confetti') {
        p.vy += p.g * f;
        p.vx *= (1 - 0.012 * f);
        p.x += (p.vx + Math.sin(p.wob + p.age * 0.008) * 0.8) * f;
        p.y += p.vy * f;
        p.rot += p.vr * f;
        if (p.age > p.ttl || p.y > S.fxH + 40) fx.splice(i, 1);
      } else {
        p.vy += (p.g || 0.05) * f;
        p.vx *= (1 - 0.025 * f);
        p.x += p.vx * f;
        p.y += p.vy * f;
        p.rot += (p.vr || 0) * f;
        if (p.age > p.ttl || p.y > S.fxH + 40) fx.splice(i, 1);
      }
    }
    var dustN = 0;
    for (var k = 0; k < fx.length; k++) if (fx[k].kind === 'dust') dustN++;
    while (dustN < 30) { fx.push(newDust()); dustN++; }
    // 记录时间给闪烁用
    S.fxNow = now || 0;
  }
  function drawFx(now) {
    if (!D.fxCtx || !D.fx) return;
    var ctx = D.fxCtx;
    ctx.setTransform(S.fxDpr, 0, 0, S.fxDpr, 0, 0);
    ctx.clearRect(0, 0, S.fxW, S.fxH);
    var tNow = now || performance.now();
    var fx = S.fx;
    for (var i = 0; i < fx.length; i++) {
      var p = fx[i];
      var life = p.age / p.ttl;
      var alpha = life < 0.72 ? 1 : Math.max(0, (1 - life) / 0.28);
      if (p.kind === 'dust') {
        var tw = 0.5 + 0.5 * Math.sin(p.phase + tNow * 0.0022);
        var fadeIn = Math.min(1, p.age / 900) * Math.min(1, (p.ttl - p.age) / 1200);
        ctx.globalAlpha = Math.max(0, (0.28 + 0.5 * tw) * alpha * fadeIn);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.8 + 0.3 * tw), 0, TAU);
        ctx.fill();
      } else if (p.kind === 'confetti') {
        ctx.globalAlpha = alpha;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        var hh = p.h * (0.45 + 0.55 * Math.abs(Math.sin(p.wob + p.age * 0.007)));
        ctx.fillRect(-p.w / 2, -hh / 2, p.w, hh);
        ctx.restore();
      } else if (p.kind === 'coin') {
        ctx.globalAlpha = alpha;
        ctx.save();
        ctx.translate(p.x, p.y);
        var sx = Math.abs(Math.cos(p.rot));
        ctx.scale(Math.max(0.25, sx), 1);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(160, 90, 10, .75)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - life * 0.55), 0, TAU);
        ctx.fill();
        ctx.globalAlpha = alpha * 0.35;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 2.2 * (1 - life * 0.55), 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- 主动画循环 ---------- */
  function loop(now) {
    if (!S.active) { S.raf = 0; return; }
    S.raf = requestAnimationFrame(loop);
    if (document.hidden) { S.lastFrame = now; return; }
    var dt = Math.min(64, now - (S.lastFrame || now));
    S.lastFrame = now;
    if (S.spin) advanceSpin(now);
    if (now - S.lastWheelDraw > (S.spin ? 12 : 90)) {
      drawWheel(now);
      S.lastWheelDraw = now;
    }
    updateFx(dt, now);
    drawFx(now);
  }
  function ensureLoop() {
    if (!S.active) return;
    if (!S.raf) {
      S.lastFrame = performance.now();
      S.raf = requestAnimationFrame(loop);
    }
  }

  /* ---------- 转盘旋转 ---------- */
  function applyResult(name, sub, pop) {
    if (!D.wrName) return;
    name = String(name == null ? '' : name);
    D.wrName.textContent = name;
    D.wrSub.textContent = sub || '';
    var len = name.length;
    D.wrName.setAttribute('data-len', len > 8 ? 'xl' : (len > 5 ? 'long' : ''));
    var cls = pop ? 'pop' : 'swap';
    D.wrName.classList.remove('pop', 'swap');
    D.result.classList.remove('pop', 'swap');
    void D.wrName.offsetWidth;
    D.wrName.classList.add(cls);
    D.result.classList.add(cls);
  }
  function flickPointer(power) {
    var el = D.pointer;
    if (!el || !el.animate) return;
    try {
      if (S.flick) S.flick.cancel();
      var p = Math.max(0, Math.min(1, power));
      S.flick = el.animate([
        { transform: 'translateX(-50%) rotate(0deg)' },
        { transform: 'translateX(-50%) rotate(' + (-(5 + 15 * p)) + 'deg)' },
        { transform: 'translateX(-50%) rotate(0deg)' }
      ], { duration: 110 + 110 * p, easing: 'ease-out' });
    } catch (e) {}
  }
  function advanceSpin(now) {
    var sp = S.spin;
    if (!sp) return;
    var p = Math.min(1, (now - sp.t0) / sp.dur);
    var e = 1 - Math.pow(1 - p, 3.8);
    S.rot = sp.from + (sp.to - sp.from) * e;
    var rr = ((-S.rot % TAU) + TAU) % TAU;
    var sec = Math.floor(rr / sp.step) % sp.n;
    if (sec !== sp.lastSector) {
      sp.lastSector = sec;
      if (p > 0.1 && p < 0.985) {
        sfxTick();
        flickPointer((p - 0.1) / 0.885);
      }
    }
    if (!sp.blurOff && p > 0.72) {
      sp.blurOff = true;
      if (D.wheelPanel) D.wheelPanel.classList.remove('fast');
    }
    if (p >= 1) finishSpin(sp.target);
  }
  function finishSpin(target) {
    S.spin = null;
    S.rot = S.rot % TAU;
    if (S.rot < 0) S.rot += TAU;
    S.spinning = false;
    if (D.wheelPanel) D.wheelPanel.classList.remove('spinning', 'fast');
    if (D.spinBtn) D.spinBtn.disabled = false;
    var name = S.shows[target] || '惊喜';
    S.done.add(target);
    S.spins++;
    S.lastResult = name;
    saveDone();
    applyResult(name, '🎉 恭喜抽中 · 今晚就演「' + name + '」', true);
    renderDone();
    updateStats();
    drawWheel(performance.now());
    sfxWin();
    celebrate();
    omToast('🎉 抽中：' + name);
  }
  function abortSpin() {
    if (!S.spin) return;
    S.spin = null;
    S.spinning = false;
    S.rot = S.rot % TAU;
    if (S.rot < 0) S.rot += TAU;
    if (D.spinBtn) D.spinBtn.disabled = false;
    if (D.wheelPanel) D.wheelPanel.classList.remove('spinning', 'fast');
    if (D.wrName) {
      if (S.lastResult) applyResult(S.lastResult, '上次抽中 · 就演「' + S.lastResult + '」', false);
      else applyResult('惊喜', '点转盘或按空格开始', false);
    }
  }
  function spin() {
    if (!S.inited || S.spinning || S.spin) return;
    if (S.modalOpen) return;
    ensureAudio();
    var n = S.shows.length;
    if (!n) return;
    var avail = [];
    for (var i = 0; i < n; i++) if (!S.done.has(i)) avail.push(i);
    if (!avail.length) {
      sfxDenied();
      if (D.wrSub) D.wrSub.textContent = '节目都抽完啦 · 点右侧「已中名单」恢复节目';
      omToast('🎉 全部抽完 · 点右侧已中名单恢复节目');
      return;
    }
    var target = avail[Math.floor(Math.random() * avail.length)];
    var step = TAU / n;
    var targetRot = -((target + 0.5) * step);
    var cur = S.rot;
    var delta = (targetRot - cur) % TAU;
    if (delta < 0) delta += TAU;
    var to = cur + SPIN_TURNS * TAU + delta;
    S.spinning = true;
    S.spin = {
      from: cur,
      to: to,
      t0: performance.now(),
      dur: SPIN_DUR,
      target: target,
      n: n,
      step: step,
      lastSector: -1,
      blurOff: false
    };
    if (D.spinBtn) D.spinBtn.disabled = true;
    if (D.wheelPanel) {
      D.wheelPanel.classList.remove('settled');
      D.wheelPanel.classList.add('spinning', 'fast');
    }
    if (D.wrName) {
      D.wrName.textContent = '抽奖中';
      D.wrName.setAttribute('data-len', '');
      D.wrName.classList.remove('pop', 'swap');
      D.result.classList.remove('pop', 'swap');
      D.wrName.classList.add('spin-rolling');
    }
    if (D.wrSub) D.wrSub.textContent = '转盘转起来了 · 屏住呼吸…';
    updateStats();
    ensureLoop();
  }
  function restoreShow(idx) {
    if (!S.done || !S.done.has(idx)) return;
    if (S.spinning || S.spin) { omToast('转盘转动中，稍等再恢复'); return; }
    S.done.delete(idx);
    saveDone();
    renderDone();
    updateStats();
    drawWheel(performance.now());
    if (D.wrName) {
      var nm = D.wrName.textContent;
      if (nm === '抽奖中') applyResult(S.lastResult || '惊喜', '点转盘或按空格开始', false);
    }
    sfxPop();
    omToast('↩ 已恢复「' + S.shows[idx] + '」· 可以再抽一次');
  }
  function resetDone() {
    if (S.spinning || S.spin) { omToast('转盘转动中，稍等再重置'); return; }
    if (!S.done.size) { omToast('还没有已中节目'); return; }
    S.done.clear();
    saveDone();
    renderDone();
    updateStats();
    drawWheel(performance.now());
    sfxPop();
    omToast('↺ 已清空已中名单 · 所有节目都能再抽');
  }
  function onWheelClick(e) {
    if (S.spin || S.hidden || !D.wheel) return;
    var r = D.wheel.getBoundingClientRect();
    if (!r.width) return;
    var x = e.clientX - r.left - r.width / 2;
    var y = e.clientY - r.top - r.height / 2;
    var dist = Math.sqrt(x * x + y * y);
    if (dist < r.width * 0.15 || dist > r.width * 0.43) return;
    var ang = Math.atan2(y, x);
    var n = S.shows.length;
    if (!n) return;
    var step = TAU / n;
    var local = ((ang - S.rot + Math.PI / 2) % TAU + TAU) % TAU;
    var idx = Math.floor(local / step) % n;
    if (S.done.has(idx)) {
      ensureAudio();
      restoreShow(idx);
    }
  }

  /* ---------- 号码球池 ---------- */
  function pickBall() {
    ensureAudio();
    var left = [];
    for (var i = 1; i <= BALL_MAX; i++) if (S.balls.indexOf(i) < 0) left.push(i);
    if (!left.length) {
      sfxDenied();
      omToast('36 个号码都抽完啦 · 点「重置」再来一轮');
      return;
    }
    var num = left[Math.floor(Math.random() * left.length)];
    S.balls.push(num);
    S.currentBall = num;
    saveJSON(BALL_KEY, S.balls);
    renderBalls(true);
    updateStats();
    sfxBall();
    if (D.ballNow && D.stage) {
      var r = D.ballNow.getBoundingClientRect();
      var sr = D.stage.getBoundingClientRect();
      sparkBurst(r.left - sr.left + r.width / 2, r.top - sr.top + r.height / 2, 28, ['#ffe07a', '#ff8ad4', '#7af0ff', '#fffbe8']);
    }
    var aw = awardOf(num);
    omToast('🎱 幸运号码 ' + pad2(num) + ' · ' + aw.icon + ' ' + aw.name);
  }
  function resetBalls() {
    S.balls = [];
    S.currentBall = 0;
    removeKey(BALL_KEY);
    renderBalls(false);
    updateStats();
    sfxPop();
    omToast('↺ 幸运号码池已重置 · 36 个号码重新入池');
  }

  /* ---------- 编辑弹窗 ---------- */
  function renderDraft() {
    if (!D.wmList) return;
    D.wmList.innerHTML = '';
    for (var i = 0; i < S.draft.length; i++) {
      (function (idx) {
        var row = document.createElement('div');
        row.className = 'om-wm-item';
        var no = document.createElement('span');
        no.className = 'om-wm-no';
        no.textContent = pad2(idx + 1);
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.maxLength = SHOW_LEN;
        inp.value = S.draft[idx];
        inp.placeholder = '节目名（最多 10 字）';
        inp.setAttribute('aria-label', '第 ' + (idx + 1) + ' 个节目名');
        inp.addEventListener('input', function () { S.draft[idx] = inp.value; });
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            S.draft[idx] = inp.value;
            saveDraft();
          }
        });
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'om-wm-del';
        del.title = '删除这个节目';
        del.textContent = '✕';
        del.addEventListener('click', function () {
          if (S.draft.length <= SHOW_MIN) {
            sfxDenied();
            omToast('至少保留 2 个节目');
            return;
          }
          S.draft[idx] = inp.value;
          S.draft.splice(idx, 1);
          renderDraft();
          sfxPop();
        });
        row.appendChild(no);
        row.appendChild(inp);
        row.appendChild(del);
        D.wmList.appendChild(row);
      })(i);
    }
    if (D.wmCount) D.wmCount.textContent = S.draft.length + ' / ' + SHOW_MAX;
  }
  function addDraftRow() {
    if (!S.modalOpen) return;
    if (S.draft.length >= SHOW_MAX) {
      sfxDenied();
      omToast('最多 12 个节目');
      return;
    }
    S.draft.push('');
    renderDraft();
    var inputs = D.wmList ? D.wmList.querySelectorAll('input') : [];
    if (inputs.length) {
      try { inputs[inputs.length - 1].focus(); } catch (e) {}
    }
    if (D.wmList) D.wmList.scrollTop = D.wmList.scrollHeight;
  }
  function saveDraft() {
    var arr = [];
    for (var i = 0; i < S.draft.length; i++) {
      var v = String(S.draft[i] == null ? '' : S.draft[i]).trim();
      if (v) arr.push(v.slice(0, SHOW_LEN));
    }
    arr = arr.slice(0, SHOW_MAX);
    if (arr.length < SHOW_MIN) {
      sfxDenied();
      omToast('至少填 2 个节目名');
      return;
    }
    S.shows = arr;
    S.done.clear();
    saveShows();
    saveDone();
    S.lastResult = '';
    applyResult('惊喜', '节目单已更新 · 点转盘或按空格开始', false);
    closeModal();
    renderAll();
    sfxPop();
    omToast('✅ 转盘节目已保存 · 共 ' + S.shows.length + ' 个');
  }
  function openEdit() {
    if (!S.inited || S.modalOpen) return;
    S.draft = S.shows.slice();
    renderDraft();
    D.modal.classList.add('open');
    D.modal.setAttribute('aria-hidden', 'false');
    S.modalOpen = true;
    requestAnimationFrame(function () {
      if (!D.wmList) return;
      var first = D.wmList.querySelector('input');
      if (first) { try { first.focus(); first.select(); } catch (e) {} }
    });
  }
  function closeModal() {
    if (!D.modal) return;
    D.modal.classList.remove('open');
    D.modal.setAttribute('aria-hidden', 'true');
    S.modalOpen = false;
    S.draft = [];
  }
  function toggleHide() {
    S.hidden = !S.hidden;
    document.body.classList.toggle('wheel-hidden', S.hidden);
    updateHideBtn();
    if (S.hidden) omToast('🎡 转盘已隐藏 · 按 H 或点「显示转盘」再显示');
    else omToast('🎡 转盘回来了 · 按空格继续抽');
    S.lastWheelDraw = 0;
  }
  function toggleLabels() {
    S.labelsPublic = !S.labelsPublic;
    updateLabelsBtn();
    drawWheel(performance.now());
    omToast(S.labelsPublic ? '👁 节目名已全部公开' : '🙈 节目名已隐藏 · 抽中哪个才公开哪个');
  }
  function resetTitle(sub) {
    if (S.spinning || S.spin) return;
    applyResult('惊喜', sub || '其他节目', false);
  }
  function refresh() {
    if (!S.inited) { init(); return; }
    readStorage();
    S.hidden = document.body.classList.contains('wheel-hidden');
    renderAll();
    resizeFx();
  }
  function onShow() {
    if (!S.inited) init();
    refresh();
    S.active = true;
    S.lastFrame = performance.now();
    S.lastWheelDraw = 0;
    ensureLoop();
    drawWheel(performance.now());
  }
  function onHide() {
    S.active = false;
    if (S.raf) { cancelAnimationFrame(S.raf); S.raf = 0; }
    abortSpin();
    if (S.modalOpen) closeModal();
    S.fx = [];
  }
  function getState() {
    var total = S.shows.length;
    var doneIdx = [];
    S.done.forEach(function (i) { if (i >= 0 && i < total) doneIdx.push(i); });
    doneIdx.sort(function (a, b) { return a - b; });
    var doneNames = [];
    for (var i = 0; i < doneIdx.length; i++) doneNames.push(S.shows[doneIdx[i]]);
    var avail = [];
    for (var k = 0; k < total; k++) if (!S.done.has(k)) avail.push(S.shows[k]);
    return {
      shows: S.shows.slice(),
      done: doneIdx,
      doneNames: doneNames,
      available: avail,
      spinning: S.spinning,
      labelsPublic: S.labelsPublic,
      hidden: S.hidden,
      lastResult: S.lastResult,
      spins: S.spins,
      balls: S.balls.slice(),
      currentBall: S.currentBall,
      modalOpen: S.modalOpen,
      active: S.active
    };
  }
  function init() {
    if (S.inited) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', function () { init(); }, { once: true });
      return;
    }
    buildDOM();
    bindEvents();
    readStorage();
    S.inited = true;
    S.hidden = document.body.classList.contains('wheel-hidden');
    renderAll();
    S.active = true;
    resizeFx();
    if (document.body.getAttribute('data-mode') === 'other') {
      onShow();
    }
  }

  /* ---------- 对外接口 ---------- */
  var OtherMode = {
    __v4: true,
    init: init,
    refresh: refresh,
    onShow: onShow,
    onHide: onHide,
    resetTitle: resetTitle,
    spin: spin,
    toggleHide: toggleHide,
    openEdit: openEdit,
    toggleLabels: toggleLabels,
    getState: getState
  };
  window.OtherMode = OtherMode;
  window.__other = OtherMode;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { init(); }, { once: true });
  } else {
    init();
  }
})();
