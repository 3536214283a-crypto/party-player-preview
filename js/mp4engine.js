'use strict';
/* ============ MP4 播放引擎：mp4box 解封装 + WebCodecs 解码 + Canvas 渲染 ============ */
(function () {
  var MP4_RE = /\.(mp4|m4v|mov)([?#]|$)/i;
  var WEBCODECS = typeof window.VideoDecoder === 'function' && typeof window.EncodedVideoChunk === 'function';
  var MAX_BACKING = 1920;
  var MAX_BUFFER = 24;
  var REORDER_LOOKAHEAD = 24;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function pathFromFileUrl(src) {
    try {
      if (/^file:\/\/\//i.test(src)) {
        var rest = src.slice(8);
        if (/^[A-Za-z]:/.test(rest)) return decodeURIComponent(rest);
        return decodeURIComponent('/' + rest);
      }
      return decodeURIComponent(src.slice(7));
    } catch (e) { return src.slice(7); }
  }

  function rotationFromMatrix(mat) {
    if (!mat) return 0;
    var a = Number(mat[0] != null ? mat[0] : 65536) / 65536;
    var b = Number(mat[1] != null ? mat[1] : 0) / 65536;
    if (!a && !b) return 0;
    var deg = Math.round(Math.atan2(b, a) * 180 / Math.PI);
    deg = ((deg % 360) + 360) % 360;
    return (deg === 90 || deg === 180 || deg === 270) ? deg : 0;
  }

  class MP4Engine {
    constructor(opts) {
      var self = this;
      this.__isVideoEngine = true;
      this.native = opts.video;
      this.canvas = opts.canvas;
      this.container = opts.container;
      this.audio = new Audio();
      this.audio.preload = 'auto';
      this.audio.playsInline = true;

      this._listeners = Object.create(null);
      this._mode = 'idle';
      this._src = '';
      this._gen = 0;
      this._decoderGen = 0;
      this._paused = true;
      this._ended = false;
      this._wantPlay = false;
      this._duration = NaN;
      this._time = 0;
      this._hasAudio = false;
      this._audioSeeking = false;
      this._audioSeekTarget = null;
      this._seekAt = 0;
      this._clockAnchor = null;
      this._wallBase = null;
      this._loopOn = false;
      this._muted = false;
      this._volume = 1;
      this._fallingBack = false;
      this._nativeReady = false;
      this._nativeProbeTimer = 0;
      this._customFallbackTried = false;
      this._loading = null;
      this._samples = null;
      this._tsUs = null;
      this._config = null;
      this._videoTrack = null;
      this._rotation = 0;
      this._feedIndex = 0;
      this._pausedLimit = -1;
      this._forceNext = false;
      this._frames = [];
      this._shownFrame = null;
      this._shownTs = -1;
      this._decoder = null;
      this._ctx2d = null;
      this._raf = 0;
      this._lastTu = 0;
      this.__fileType = '';
      this.__onmode = null;

      // 画布内联样式：不动 style.css，放进 .video-player 里和 <video> 同样参与 3D 变换
      var cs = this.canvas.style;
      cs.flex = '1 1 0%';
      cs.minHeight = '0';
      cs.width = '100%';
      cs.background = '#000';
      cs.cursor = 'pointer';
      cs.display = 'none';

      // 原生 video 事件转发（原生模式 / 兜底）
      ['play', 'pause', 'ended', 'timeupdate'].forEach(function (t) {
        self.native.addEventListener(t, function (e) { if (self._mode === 'native') self._emit(t, e); });
      });
      // 原生能真正解出画面就用原生（硬解/低内存），解不出再交给 WebCodecs
      this.native.addEventListener('loadedmetadata', function (e) {
        if (self._mode !== 'native') return;
        if (self.native.videoWidth > 0) {
          self._nativeReady = true;
          clearTimeout(self._nativeProbeTimer);
          self._emit('loadedmetadata', e);
        } else {
          self._fallbackToCustom('原生不支持此视频编码');
        }
      });
      ['click', 'dblclick', 'mousemove'].forEach(function (t) {
        self.native.addEventListener(t, function (e) { if (self._mode === 'native') self._emit(t, e); });
        self.canvas.addEventListener(t, function (e) { if (self._mode === 'webcodecs') self._emit(t, e); });
      });
      this.native.addEventListener('error', function () {
        if (self._mode !== 'native') return;
        self._emit('error');
        self._fallbackToCustom('原生播放出错');
      });

      // 隐藏 audio 作为声音与时钟
      this.audio.addEventListener('seeked', function () {
        if (self._mode !== 'webcodecs') return;
        self._audioSeeking = false;
        self._clockAnchor = { a: self.audio.currentTime || 0, wall: performance.now() };
      });
      this.audio.addEventListener('ended', function () {
        if (self._mode === 'webcodecs') self._handleEnded();
      });
      this.audio.addEventListener('loadedmetadata', function () {
        if (self._mode !== 'webcodecs') return;
        if (self.audio.readyState < 1) return;
        var target = self._audioSeekTarget;
        if (target == null && self._audioSeeking) target = self._time;
        if (target == null) return;
        self._audioSeekTarget = null;
        try { self.audio.currentTime = target; } catch (e) {}
        if (self.audio.seeking) {
          self._audioSeeking = true;
          self._seekAt = performance.now();
          self._clockAnchor = null;
        } else {
          self._audioSeeking = false;
          self._clockAnchor = { a: self.audio.currentTime || target, wall: performance.now() };
        }
      });
      this.audio.addEventListener('error', function () {
        if (self._mode === 'webcodecs') self._fallbackNative('音频播放失败');
      });

      if (window.ResizeObserver) {
        this._ro = new ResizeObserver(function () { self._resizeCanvas(); });
        this._ro.observe(this.canvas);
      }
      document.addEventListener('fullscreenchange', function () {
        if (self._mode !== 'webcodecs') return;
        var fsEl = document.fullscreenElement;
        var isFs = fsEl === self.canvas || (self.container && fsEl === self.container);
        if (isFs) { self.canvas.style.width = '100%'; self.canvas.style.height = '100%'; }
        else { self.canvas.style.width = '100%'; self.canvas.style.height = ''; }
        setTimeout(function () { self._resizeCanvas(); }, 60);
      });
    }

    /* ---------- 事件 ---------- */
    addEventListener(type, fn) {
      if (typeof fn !== 'function') return;
      var set = this._listeners[type] || (this._listeners[type] = new Set());
      set.add(fn);
    }
    removeEventListener(type, fn) {
      var set = this._listeners[type];
      if (set) set.delete(fn);
    }
    _emit(type, ev) {
      var set = this._listeners[type];
      if (!set || !set.size) return;
      var e = ev || { type: type, target: this, currentTarget: this };
      var arr = Array.from(set);
      for (var i = 0; i < arr.length; i++) {
        try { arr[i].call(this, e); } catch (err) { console.error(err); }
      }
    }

    /* ---------- 兼容 HTMLVideoElement 接口 ---------- */
    get src() { return this._src; }
    set src(v) {
      v = v == null ? '' : String(v);
      if (!v) { this._reset(); return; }
      if (v === this._src && this._mode !== 'idle') return;
      this._reset();
      this._src = v;
      this._beginLoad(v);
    }
    get paused() {
      if (this._mode === 'native') return this.native.paused;
      if (this._mode === 'webcodecs') return this._paused;
      return true;
    }
    get duration() {
      if (this._mode === 'native') return this.native.duration;
      if (this._mode === 'webcodecs') return this._duration;
      return NaN;
    }
    get currentTime() {
      if (this._mode === 'native') return this.native.currentTime || 0;
      if (this._mode === 'webcodecs') return clamp(this._nowSec(), 0, this._duration > 0 ? this._duration : 1e9);
      return this._time || 0;
    }
    set currentTime(v) {
      v = Number(v);
      if (!isFinite(v)) return;
      if (this._mode === 'native') { try { this.native.currentTime = v; } catch (e) {} return; }
      if (this._mode !== 'webcodecs') { this._time = Math.max(0, v); return; }
      var t = clamp(v, 0, this._duration > 0 ? this._duration : v);
      this._seekInternal(t);
      this._emit('timeupdate');
    }
    get ended() {
      if (this._mode === 'native') return this.native.ended;
      if (this._mode === 'webcodecs') return this._ended;
      return false;
    }
    get muted() {
      if (this._mode === 'native') return this.native.muted;
      return this._muted;
    }
    set muted(v) {
      v = !!v;
      this._muted = v;
      this.audio.muted = v;
      try { this.native.muted = v; } catch (e) {}
    }
    get volume() {
      if (this._mode === 'native') return this.native.volume;
      return this._volume;
    }
    set volume(v) {
      v = clamp(Number(v) || 0, 0, 1);
      this._volume = v;
      this.audio.volume = v;
      try { this.native.volume = v; } catch (e) {}
    }
    get loop() {
      if (this._mode === 'native') return this.native.loop;
      return this._loopOn;
    }
    set loop(v) {
      this._loopOn = !!v;
      try { this.native.loop = !!v; } catch (e) {}
    }
    get classList() {
      return { contains: function () { return false; }, add: function () {}, remove: function () {} };
    }
    get readyState() {
      if (this._mode === 'native') return this.native.readyState;
      if (this._mode === 'webcodecs') return 4;
      return 0;
    }
    load() {
      if (this._mode === 'native') { try { this.native.load(); } catch (e) {} return; }
      if (this._mode === 'idle') this._clearCanvas();
    }
    removeAttribute(name) {
      if (name === 'src') this._reset();
    }
    getAttribute(name) {
      if (name === 'src') return this._src || null;
      return null;
    }
    requestFullscreen() {
      var target = this._mode === 'webcodecs' ? (this.container || this.canvas) : this.native;
      if (target && target.requestFullscreen) return target.requestFullscreen();
      return Promise.reject(new Error('当前环境不支持全屏'));
    }

    play() {
      var self = this;
      if (this._mode === 'native') {
        this._wantPlay = true;
        var p;
        try { p = this.native.play(); } catch (e) { p = Promise.reject(e); }
        if (p && p.catch) {
          return p.catch(function (err) {
            var name = err && err.name;
            if (name === 'AbortError' || name === 'NotAllowedError') throw err;
            self._fallbackToCustom('原生播放失败：' + (name || err));
            if (self._mode === 'loading' && self._loading) {
              return self._loading.then(function () {
                if (self._mode === 'webcodecs' && self._wantPlay) return self._startPlayback();
              });
            }
          });
        }
        return p;
      }
      if (!this._src) return Promise.reject(new Error('没有视频源'));
      this._wantPlay = true;
      if (this._mode === 'loading' && this._loading) {
        return this._loading.then(function () {
          if (self._mode === 'native') return self._wantPlay ? self.native.play() : undefined;
          if (self._mode !== 'webcodecs') throw new Error('视频未就绪');
          if (!self._wantPlay) return;
          return self._startPlayback();
        });
      }
      if (this._mode === 'webcodecs') return this._startPlayback();
      return Promise.reject(new Error('视频未就绪'));
    }
    pause() {
      if (this._mode === 'native') { this._wantPlay = false; try { this.native.pause(); } catch (e) {} return; }
      if (this._mode === 'loading') { this._wantPlay = false; return; }
      if (this._mode !== 'webcodecs') return;
      this._wantPlay = false;
      if (this._paused) return;
      var t = this._nowSec();
      if (this._hasAudio) this._time = t;
      else this._time = t;
      this._paused = true;
      this._pausedLimit = this._pausedLimitFor(Math.round(t * 1e6));
      if (this._hasAudio) { try { this.audio.pause(); } catch (e) {} }
      this._emit('pause');
    }

    /* ---------- 给 app.js 的音频图接入钩子 ---------- */
    __attachGraph(ctx, master) {
      this._graph = { ctx: ctx, master: master };
      this._attachCurrent();
    }
    _attachGraphNode(el) {
      if (!this._graph || !el || el.__ppSrcNode) return;
      try {
        var node = this._graph.ctx.createMediaElementSource(el);
        node.connect(this._graph.master);
        el.__ppSrcNode = node;
        el.__attached = true;
      } catch (e) { /* 已连接过 */ }
    }
    _attachCurrent() {
      if (this._mode === 'webcodecs') this._attachGraphNode(this.audio);
      else if (this._mode === 'native') this._attachGraphNode(this.native);
    }

    /* ---------- 载入与模式选择 ---------- */
    _isMp4Like(src) {
      if (MP4_RE.test(src)) return true;
      if (/^blob:/i.test(src)) {
        var hint = this.__fileType || '';
        if (!hint) return true;
        return /mp4|m4v|quicktime|mov/i.test(hint);
      }
      if (/^data:video\/(mp4|quicktime)/i.test(src)) return true;
      return false;
    }
    _canCustom(src) {
      var MP = window.MP4Box;
      if (!WEBCODECS || !MP || !MP.createFile) return false;
      if (!this._isMp4Like(src)) return false;
      if (/^file:/i.test(src) && !(window.api && window.api.readMediaFile)) return false;
      return true;
    }
    _beginLoad(src) {
      var self = this;
      this._gen += 1;
      this._mode = 'loading';
      this._paused = true;
      this._ended = false;
      this._wantPlay = false;
      this._duration = NaN;
      this._time = 0;
      this._hasAudio = false;
      this._customFallbackTried = false;
      // 先走原生硬解（内存小、性能好），解不出/超时再切 WebCodecs
      this._useNative(src);
      if (!this._canCustom(src)) return;
      clearTimeout(this._nativeProbeTimer);
      this._nativeProbeTimer = setTimeout(function () {
        if (self._mode === 'native' && !self._nativeReady) {
          console.warn('[MP4引擎] 原生解码超时，尝试 WebCodecs');
          self._fallbackToCustom('原生加载超时');
        }
      }, 3500);
    }
    _useNative(src) {
      this._mode = 'native';
      this._paused = true;
      this._ended = false;
      this._wantPlay = false;
      this._nativeReady = false;
      this._showNative(true);
      this._attachCurrent();
      try { this.native.muted = this._muted; this.native.loop = this._loopOn; this.native.volume = this._volume; } catch (e) {}
      try { this.native.src = src; } catch (e) {}
      if (typeof this.__onmode === 'function') { try { this.__onmode('native'); } catch (e) {} }
    }
    _fallbackToCustom(reason) {
      var self = this;
      if (this._mode !== 'native' || this._customFallbackTried) return;
      this._customFallbackTried = true;
      clearTimeout(this._nativeProbeTimer);
      var src = this._src;
      var time = 0;
      try { time = this.native.currentTime || 0; } catch (e) {}
      var wasPlaying = this._wantPlay || !this.native.paused;
      if (!this._canCustom(src)) {
        console.warn('[MP4引擎] 原生不可用且无 WebCodecs 兜底：', reason);
        return;
      }
      this._mode = 'loading';
      this._paused = true;
      this._wantPlay = wasPlaying;
      this._gen += 1;
      var gen = this._gen;
      this._showNative(false);
      this._clearCanvas();
      if (typeof this.__onmode === 'function') { try { this.__onmode('webcodecs-loading'); } catch (e) {} }
      this._loading = this._loadCustom(src, gen).then(function (state) {
        if (gen !== self._gen || self._src !== src || self._mode !== 'loading') return false;
        self._activateCustom(state);
        if (time > 0.05 && self._duration > 0) self._seekInternal(Math.min(time, self._duration));
        if (self._wantPlay) {
          self._wantPlay = true;
          self._startPlayback().catch(function () {});
        }
        return true;
      }).catch(function (err) {
        if (gen !== self._gen || self._src !== src) return false;
        console.warn('[MP4引擎] WebCodecs 兜底失败：', (err && err.message) || err);
        self._mode = 'native';
        self._nativeReady = false;
        self._showNative(true);
        self._attachCurrent();
        try { self.native.load(); if (self._wantPlay) self.native.play().catch(function () {}); } catch (e) {}
        if (typeof self.__onmode === 'function') { try { self.__onmode('native'); } catch (e) {} }
        return false;
      });
    }
    _activateCustom(state) {
      this._mode = 'webcodecs';
      this._samples = state.samples;
      this._tsUs = state.tsUs;
      this._videoTrack = state.track;
      this._config = state.config;
      this._duration = state.duration;
      this._rotation = state.rotation;
      this._hasAudio = !!state.hasAudio;
      this._paused = true;
      this._ended = false;
      this._time = 0;
      this._audioSeeking = false;
      this._audioSeekTarget = null;
      this._clockAnchor = null;
      this._wallBase = null;
      this._feedIndex = 0;
      this._pausedLimit = -1;
      this._forceNext = false;
      this._lastTu = 0;
      this._frames = [];
      this._shownFrame = null;
      this._shownTs = -1;
      this._ctx2d = null;
      this._showNative(false);
      this._attachCurrent();
      try { this.audio.muted = this._muted; this.audio.volume = this._volume; } catch (e) {}
      this._startLoop();
      var gen = this._gen;
      this._resetDecoder(0, 1, gen);
      if (this._mode !== 'webcodecs' || gen !== this._gen) return;
      this._resizeCanvas();
      this._emit('loadedmetadata');
      if (typeof this.__onmode === 'function') { try { this.__onmode('webcodecs'); } catch (e) {} }
      try { this._emit('timeupdate'); } catch (e) {}
      if (this._wantPlay) {
        this._wantPlay = true;
        this._startPlayback().catch(function () {});
      }
    }
    _reset() {
      this._mode = 'idle';
      this._gen += 1;
      this._decoderGen += 1;
      clearTimeout(this._nativeProbeTimer);
      this._nativeProbeTimer = 0;
      this._nativeReady = false;
      this._customFallbackTried = false;
      this._teardownCustom();
      try { this.native.pause(); } catch (e) {}
      try {
        if (this.native.getAttribute('src')) { this.native.removeAttribute('src'); this.native.load(); }
      } catch (e) {}
      this._src = '';
      this._paused = true;
      this._ended = false;
      this._wantPlay = false;
      this._duration = NaN;
      this._time = 0;
      this._hasAudio = false;
      this._loading = null;
      this._showNative(true);
      this._clearCanvas();
    }
    _teardownCustom() {
      if (this._decoder) { try { this._decoder.close(); } catch (e) {} this._decoder = null; }
      this._closeFrames(true);
      try { this.audio.pause(); } catch (e) {}
      try {
        if (this.audio.getAttribute('src')) { this.audio.removeAttribute('src'); this.audio.load(); }
      } catch (e) {}
      this._samples = null;
      this._tsUs = null;
      this._config = null;
      this._feedIndex = 0;
      this._pausedLimit = -1;
      this._audioSeeking = false;
      this._audioSeekTarget = null;
      this._clockAnchor = null;
      this._wallBase = null;
      this._forceNext = false;
      this._stopLoop();
    }
    _fallbackNative(reason) {
      if (this._mode === 'native' || this._mode === 'idle' || this._fallingBack) return;
      this._fallingBack = true;
      var self = this;
      var wasPlaying = false;
      var time = 0;
      if (this._mode === 'webcodecs') {
        try { time = this._nowSec(); } catch (e) {}
        wasPlaying = !this._paused && this._wantPlay;
      }
      var src = this._src;
      this._mode = 'native';
      this._gen += 1;
      this._teardownCustom();
      this._paused = true;
      this._ended = false;
      this._hasAudio = false;
      this._showNative(true);
      this._attachCurrent();
      try { this.native.muted = this._muted; this.native.loop = this._loopOn; this.native.volume = this._volume; } catch (e) {}
      try { this.native.src = src; } catch (e) {}
      if (time > 0.05) {
        var applyTime = function () { try { self.native.currentTime = Math.min(time, self.native.duration || time); } catch (e) {} };
        if (this.native.readyState >= 1) applyTime();
        else this.native.addEventListener('loadedmetadata', applyTime, { once: true });
      }
      if (wasPlaying) this._emit('pause');
      if (wasPlaying) {
        try { var p = this.native.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
      }
      if (typeof this.__onmode === 'function') { try { this.__onmode('native'); } catch (e) {} }
      if (reason) console.warn('[MP4引擎] 回退原生：', reason);
      this._fallingBack = false;
    }

    /* ---------- 读取与解析 ---------- */
    async _readSource(src) {
      if (/^file:/i.test(src)) {
        var p = pathFromFileUrl(src);
        if (!p || !(window.api && window.api.readMediaFile)) throw new Error('缺少文件读取接口');
        var buf = await window.api.readMediaFile(p);
        if (!buf) throw new Error('读取文件失败');
        if (buf instanceof ArrayBuffer) return buf;
        if (ArrayBuffer.isView(buf)) return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        throw new Error('文件内容无效');
      }
      var res = await fetch(src);
      if (!res.ok) throw new Error('读取失败 HTTP ' + res.status);
      return await res.arrayBuffer();
    }
    async _loadCustom(src, gen) {
      var MP = window.MP4Box;
      var self = this;
      var ab = await this._readSource(src);
      if (gen !== this._gen) throw new Error('已取消');
      var f = MP.createFile();
      var samples = [];
      var lastSampleAt = 0;
      var info = await new Promise(function (resolve, reject) {
        var done = false;
        var timer = setTimeout(function () { if (!done) { done = true; reject(new Error('解析超时')); } }, 15000);
        f.onReady = function (i) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          try {
            var vt0 = i.videoTracks && i.videoTracks[0];
            if (!vt0) { reject(new Error('没有视频轨道')); return; }
            f.onSamples = function (id, user, s) {
              if (!s || !s.length) return;
              if (id !== vt0.id) return;
              for (var k = 0; k < s.length; k++) samples.push(s[k]);
              lastSampleAt = performance.now();
            };
            f.setExtractionOptions(vt0.id, null, { nbSamples: vt0.nb_samples || 1000000 });
            f.start();
          } catch (err) { reject(err); return; }
          resolve(i);
        };
        f.onError = function (e) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(new Error('MP4 解析失败：' + e));
        };
        try {
          ab.fileStart = 0;
          f.appendBuffer(ab);
          f.flush();
        } catch (e) { done = true; clearTimeout(timer); reject(e); }
      });
      if (gen !== this._gen) throw new Error('已取消');
      if (!info || info.isFragmented) throw new Error('分片 MP4');
      var vt = info.videoTracks[0];
      var w = vt.track_width || (vt.video && vt.video.width) || 0;
      var h = vt.track_height || (vt.video && vt.video.height) || 0;
      if (!w || !h) throw new Error('视频尺寸未知');
      var expected = vt.nb_samples || 0;
      await new Promise(function (resolve, reject) {
        var startAt = performance.now();
        var timer = setInterval(function () {
          if (gen !== self._gen) { clearInterval(timer); reject(new Error('已取消')); return; }
          var now = performance.now();
          var ok = expected > 0 ? samples.length >= expected : (samples.length > 0 && now - lastSampleAt > 200);
          if (ok) { clearInterval(timer); resolve(); }
          else if (now - startAt > 15000) { clearInterval(timer); reject(new Error('读取轨道超时')); }
        }, 10);
      });
      if (!samples.length) throw new Error('没有视频样本');
      var hasAudio = !!(info.audioTracks && info.audioTracks.length);
      if (hasAudio) {
        try { this.audio.src = src; this._attachGraphNode(this.audio); } catch (e) {}
      }
      // 时间戳与时长
      var tsUs = new Array(samples.length);
      var maxEnd = 0;
      var timescale = vt.timescale || info.timescale || 1000;
      for (var i = 0; i < samples.length; i++) {
        var s = samples[i];
        var ts = s.cts != null ? s.cts : s.dts;
        var us = Math.round((ts || 0) * 1e6 / (s.timescale || timescale));
        tsUs[i] = us;
        var end = us + Math.round((s.duration || 0) * 1e6 / (s.timescale || timescale));
        if (end > maxEnd) maxEnd = end;
      }
      var duration = (info.duration && info.timescale) ? info.duration / info.timescale : 0;
      if (!(duration > 0)) duration = maxEnd / 1e6;
      if (!(duration > 0)) throw new Error('时长无效');
      // 解码配置（avcC/hvcC 描述）
      var desc = null;
      try {
        var trak = f.getTrackById(vt.id);
        var minf = trak && trak.mdia && trak.mdia.minf;
        var stsd = minf && minf.stbl && minf.stbl.stsd;
        var entry = stsd && stsd.entries && stsd.entries[0];
        var box = entry && (entry.avcC || entry.hvcC);
        if (box) {
          var ds = new MP.DataStream(undefined, 0, MP.DataStream.BIG_ENDIAN);
          box.write(ds);
          desc = new Uint8Array(ds.buffer.slice(8, ds.byteLength));
        }
      } catch (e) { /* 没有描述也能试 */ }
      var base = { codec: vt.codec, codedWidth: w, codedHeight: h };
      if (desc && /^(avc1|avc3|hvc1|hev1)/i.test(vt.codec)) base.description = desc;
      var config = null;
      var hwPrefs = ['prefer-hardware', 'no-preference', 'prefer-software'];
      for (var hi = 0; hi < hwPrefs.length; hi++) {
        var cand = { codec: base.codec, codedWidth: base.codedWidth, codedHeight: base.codedHeight, hardwareAcceleration: hwPrefs[hi] };
        if (base.description) cand.description = base.description;
        try {
          var sup = await VideoDecoder.isConfigSupported(cand);
          if (sup && sup.supported) { config = cand; break; }
        } catch (e) {}
        if (gen !== this._gen) throw new Error('已取消');
      }
      if (!config) config = base;
      return {
        samples: samples,
        tsUs: tsUs,
        track: vt,
        config: config,
        duration: duration,
        rotation: rotationFromMatrix(vt.matrix),
        hasAudio: hasAudio
      };
    }

    /* ---------- 解码与渲染 ---------- */
    _startLoop() {
      if (this._raf) return;
      var self = this;
      var tick = function () {
        self._raf = 0;
        if (self._mode !== 'webcodecs') return;
        try { self._tick(); } catch (e) { console.error('[MP4引擎]', e); }
        if (self._mode === 'webcodecs') self._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    }
    _stopLoop() {
      if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
    }
    _tick() {
      if (this._mode !== 'webcodecs') return;
      // 音频 seek 兜底：万一 seeked 没来，别让时钟卡住
      if (this._audioSeeking && !this._paused) {
        if (performance.now() - this._seekAt > 500 && this.audio && this.audio.readyState >= 1 && !this.audio.seeking) {
          this._audioSeeking = false;
          this._clockAnchor = { a: this.audio.currentTime || this._time || 0, wall: performance.now() };
        }
      }
      this._pump();
      var t = this._nowSec();
      if (this._hasAudio && !this._paused && this.audio && this.audio.ended) { this._handleEnded(); return; }
      if (!this._hasAudio && !this._paused && this._duration > 0 && t >= this._duration - 0.01) {
        this._renderAt(t);
        this._handleEnded();
        return;
      }
      // 解码跟不上播放时钟时，跳到最近的关键帧重新解码，避免画面越拖越后
      if (!this._paused && this._shownTs >= 0 && t - this._shownTs / 1e6 > 0.8) {
        var rnow = performance.now();
        if (rnow - (this._lastResync || 0) > 2000) {
          this._lastResync = rnow;
          this._forceNext = true;
          this._resetDecoder(Math.round(t * 1e6), -1, this._gen);
        }
      }
      this._renderAt(t);
      if (!this._paused) {
        var now = performance.now();
        if (now - this._lastTu >= 250) { this._lastTu = now; this._emit('timeupdate'); }
      }
    }
    _nowSec() {
      if (this._mode === 'native') return this.native.currentTime || 0;
      if (this._mode !== 'webcodecs') return this._time;
      var dur = this._duration > 0 ? this._duration : 1e9;
      if (this._hasAudio) {
        if (this._audioSeeking) return clamp(this._time, 0, dur);
        var a = 0;
        try { a = this.audio.currentTime || 0; } catch (e) {}
        if (!this.audio || this.audio.readyState < 1) return clamp(this._time, 0, dur);
        var now = performance.now();
        if (!this._clockAnchor) {
          this._clockAnchor = { a: a, wall: now };
          return clamp(a, 0, dur);
        }
        var t = this._clockAnchor.a + (now - this._clockAnchor.wall) / 1000;
        var err = a - t;
        if (!this._paused && this.audio && !this.audio.paused) {
          if (Math.abs(err) > 0.5 || err < -0.15) {
            this._clockAnchor = { a: a, wall: now };
            t = a;
          } else if (Math.abs(err) > 0.015) {
            this._clockAnchor.a += err * 0.12;
            t += err * 0.12;
          }
        } else {
          this._clockAnchor = { a: a, wall: now };
          t = a;
        }
        return clamp(t, 0, dur);
      }
      if (this._paused) return clamp(this._time, 0, dur);
      if (this._wallBase) {
        var w = this._wallBase.time + (performance.now() - this._wallBase.wall) / 1000;
        return clamp(w, 0, dur);
      }
      return clamp(this._time, 0, dur);
    }
    _startPlayback() {
      if (this._mode !== 'webcodecs') return Promise.reject(new Error('视频未就绪'));
      var self = this;
      this._wantPlay = true;
      var wasPaused = this._paused;
      if (this._ended || (this._duration > 0 && this._time >= this._duration - 0.02)) {
        this._seekInternal(0);
      }
      this._ended = false;
      if (wasPaused) {
        var at = this._nowSec();
        this._paused = false;
        this._wallBase = { time: at, wall: performance.now() };
        this._pausedLimit = -1;
        this._pump();
        this._emit('play');
      }
      if (!this._hasAudio) return Promise.resolve();
      if (!this.audio.paused && !this._audioSeeking) return Promise.resolve();
      var p;
      try { p = this.audio.play(); } catch (e) { p = Promise.reject(e); }
      return p.catch(function (err) {
        if (self._mode === 'webcodecs' && self._wantPlay) {
          // 音频无法播放时不要停住画面：改为无声播放，画面时钟改用墙钟
          console.warn('[MP4引擎] 音频播放失败，改为无声播放：', (err && err.message) || err);
          var at = self._time;
          try { at = self._nowSec(); } catch (e) {}
          self._hasAudio = false;
          self._audioSeeking = false;
          self._audioSeekTarget = null;
          self._clockAnchor = null;
          self._wallBase = { time: at, wall: performance.now() };
          try { self.audio.pause(); } catch (e) {}
          self._paused = false;
          self._pump();
          return;
        }
        if (self._mode !== 'webcodecs') return;
        throw err;
      });
    }
    _seekInternal(t) {
      if (this._mode !== 'webcodecs') return;
      t = clamp(t, 0, this._duration > 0 ? this._duration : t);
      this._time = t;
      this._ended = false;
      this._seekAt = performance.now();
      if (this._hasAudio) {
        this._audioSeeking = false;
        this._audioSeekTarget = t;
        this._clockAnchor = null;
        try {
          if (this.audio.readyState >= 1) {
            this.audio.currentTime = t;
            this._audioSeekTarget = null;
            if (this.audio.seeking) {
              this._audioSeeking = true;
            } else {
              this._clockAnchor = { a: this.audio.currentTime || t, wall: performance.now() };
            }
          } else {
            this._audioSeeking = true;
          }
        } catch (e) {
          this._audioSeeking = false;
          this._audioSeekTarget = null;
          this._clockAnchor = { a: t, wall: performance.now() };
        }
        if (!this._paused && this._wantPlay) {
          try { var p = this.audio.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
        }
      } else {
        this._wallBase = { time: t, wall: performance.now() };
      }
      var tUs = Math.round(t * 1e6);
      var limit = this._paused ? this._pausedLimitFor(tUs) : -1;
      this._forceNext = true;
      this._lastResync = 0;
      this._resetDecoder(tUs, limit, this._gen);
    }
    _pausedLimitFor(targetUs) {
      var ts = this._tsUs;
      if (!ts) return -1;
      var last = -1;
      for (var i = 0; i < ts.length; i++) {
        if (ts[i] <= targetUs) last = i;
      }
      // 目标帧在 decode order 里可能早于“最后一个展示时间 <= target”的样本；
      // 多喂若干后续参考帧，B 帧解码器才能把目标帧重排输出。
      if (last < 0) return Math.min(ts.length, 1 + REORDER_LOOKAHEAD);
      return Math.min(ts.length, last + 1 + REORDER_LOOKAHEAD);
    }
    _keyframeIndexFor(targetUs) {
      var samples = this._samples;
      var ts = this._tsUs;
      if (!samples || !samples.length) return 0;
      var best = -1;
      var firstSync = -1;
      for (var i = 0; i < samples.length; i++) {
        if (!samples[i].is_sync) continue;
        if (firstSync < 0) firstSync = i;
        if (ts[i] <= targetUs + 1000) best = i;
      }
      if (best >= 0) return best;
      return firstSync >= 0 ? firstSync : 0;
    }
    _resetDecoder(startUs, pausedLimit, gen) {
      if (this._mode !== 'webcodecs') return;
      this._decoderGen += 1;
      var dgen = this._decoderGen;
      if (this._decoder) { try { this._decoder.close(); } catch (e) {} this._decoder = null; }
      this._closeFrames(false);
      var samples = this._samples;
      if (!samples || !samples.length) return;
      var keyIdx = this._keyframeIndexFor(startUs);
      if (pausedLimit != null && pausedLimit >= 0 && pausedLimit < keyIdx + 1) pausedLimit = keyIdx + 1;
      this._feedIndex = keyIdx;
      this._pausedLimit = pausedLimit == null ? -1 : pausedLimit;
      var self = this;
      var decoder;
      try {
        decoder = new VideoDecoder({
          output: function (frame) { self._onFrame(frame, dgen); },
          error: function (e) { if (dgen === self._decoderGen) self._onDecodeError(e); }
        });
        decoder.configure(this._config);
      } catch (e) {
        if (decoder) { try { decoder.close(); } catch (e2) {} }
        this._decoder = null;
        this._fallbackNative('解码器初始化失败');
        return;
      }
      this._decoder = decoder;
      this._pump();
    }
    _pump() {
      if (this._mode !== 'webcodecs' || !this._decoder || !this._samples) return;
      if (this._feedIndex >= this._samples.length) return;
      var guard = 0;
      var maxFrames = (this._paused && this._forceNext) ? (MAX_BUFFER + REORDER_LOOKAHEAD) : MAX_BUFFER;
      while (this._feedIndex < this._samples.length && guard++ < 48) {
        if (this._paused && this._pausedLimit >= 0 && this._feedIndex >= this._pausedLimit) break;
        if (this._frames.length + this._decoder.decodeQueueSize >= maxFrames) break;
        var s = this._samples[this._feedIndex++];
        var ts = this._tsUs[this._feedIndex - 1];
        var dur = Math.round((s.duration || 0) * 1e6 / (s.timescale || 1000));
        var data = s.data;
        if (data instanceof ArrayBuffer) data = new Uint8Array(data);
        try {
          var chunk = new EncodedVideoChunk({
            type: s.is_sync ? 'key' : 'delta',
            timestamp: Math.max(0, ts),
            duration: dur > 0 ? dur : undefined,
            data: data
          });
          this._decoder.decode(chunk);
        } catch (e) {
          this._onDecodeError(e);
          break;
        }
      }
    }
    _onFrame(frame, dgen) {
      if (dgen !== this._decoderGen || this._mode !== 'webcodecs') { this._closeFrameSafe(frame); return; }
      var arr = this._frames;
      if (!arr.length || arr[arr.length - 1].timestamp <= frame.timestamp) arr.push(frame);
      else {
        var i = arr.length - 1;
        while (i >= 0 && arr[i].timestamp > frame.timestamp) i--;
        arr.splice(i + 1, 0, frame);
      }
    }
    _onDecodeError(e) {
      if (this._mode !== 'webcodecs') return;
      console.warn('[MP4引擎] 解码失败：', (e && e.message) || e);
      this._fallbackNative('解码失败');
    }
    _pickFrameIndex(tUs) {
      var arr = this._frames;
      if (!arr.length) return -1;
      var pick = -1;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].timestamp <= tUs) pick = i; else break;
      }
      if (pick < 0) {
        if (this._shownFrame && !this._forceNext) return -1;
        pick = 0;
      }
      return pick;
    }
    _renderAt(t) {
      var arr = this._frames;
      if (!arr.length) return;
      var tUs = Math.round(Math.max(0, t) * 1e6);
      var pick = this._pickFrameIndex(tUs);
      if (pick < 0) return;
      var f = arr[pick];
      if (f.timestamp !== this._shownTs) {
        for (var i = 0; i < pick; i++) this._closeFrameSafe(arr[i]);
        arr.splice(0, pick + 1);
        this._forceNext = false;
        this._showFrame(f);
      } else {
        // 当前已显示该帧，丢掉它之前的旧帧
        if (pick > 0) {
          for (var j = 0; j < pick; j++) this._closeFrameSafe(arr[j]);
          arr.splice(0, pick);
        }
      }
    }
    _showFrame(f) {
      var old = this._shownFrame;
      this._shownFrame = f;
      this._shownTs = f.timestamp;
      this._drawFrame(f);
      if (old && old !== f) this._closeFrameSafe(old);
    }
    _drawFrame(frame) {
      var canvas = this.canvas;
      var ctx2d = this._ctx2d;
      if (!ctx2d) {
        try { ctx2d = this._ctx2d = canvas.getContext('2d', { alpha: false }); } catch (e) { ctx2d = null; }
        if (!ctx2d) return;
      }
      if (!canvas.width || !canvas.height) { this._resizeCanvas(); }
      var cw = canvas.width, ch = canvas.height;
      if (!cw || !ch) return;
      var fw = frame.displayWidth || frame.codedWidth || 1;
      var fh = frame.displayHeight || frame.codedHeight || 1;
      var rot = this._rotation || 0;
      var vw = (rot % 180) ? fh : fw;
      var vh = (rot % 180) ? fw : fh;
      var scale = Math.min(cw / vw, ch / vh);
      var w = vw * scale, h = vh * scale;
      var x = (cw - w) / 2, y = (ch - h) / 2;
      ctx2d.fillStyle = '#000';
      ctx2d.fillRect(0, 0, cw, ch);
      ctx2d.save();
      ctx2d.translate(x + w / 2, y + h / 2);
      if (rot) ctx2d.rotate(rot * Math.PI / 180);
      var dw = fw * scale, dh = fh * scale;
      try { ctx2d.drawImage(frame, -dw / 2, -dh / 2, dw, dh); } catch (e) {}
      ctx2d.restore();
    }
    _resizeCanvas() {
      if (this._mode !== 'webcodecs') return;
      // clientWidth/clientHeight 不受 CSS transform 缩放影响，避免按变换后的尺寸设 backing store
      var cw = Math.round(this.canvas.clientWidth || 0), ch = Math.round(this.canvas.clientHeight || 0);
      if (cw < 2 || ch < 2) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var bw = Math.max(2, Math.round(cw * dpr)), bh = Math.max(2, Math.round(ch * dpr));
      var m = Math.max(bw, bh);
      if (m > MAX_BACKING) { var k = MAX_BACKING / m; bw = Math.max(2, Math.round(bw * k)); bh = Math.max(2, Math.round(bh * k)); }
      if (bw === this.canvas.width && bh === this.canvas.height) { this._redraw(); return; }
      this.canvas.width = bw;
      this.canvas.height = bh;
      this._ctx2d = null;
      this._redraw();
    }
    _redraw() {
      if (this._shownFrame) this._drawFrame(this._shownFrame);
    }
    _clearCanvas() {
      this._ctx2d = null;
      try {
        var ctx2d = this.canvas.getContext('2d');
        if (ctx2d) { ctx2d.fillStyle = '#000'; ctx2d.fillRect(0, 0, this.canvas.width, this.canvas.height); }
      } catch (e) {}
    }
    _closeFrameSafe(f) {
      if (!f) return;
      try { f.close(); } catch (e) {}
    }
    _closeFrames(includeShown) {
      var arr = this._frames || [];
      for (var i = 0; i < arr.length; i++) this._closeFrameSafe(arr[i]);
      this._frames = [];
      if (includeShown) {
        if (this._shownFrame) this._closeFrameSafe(this._shownFrame);
        this._shownFrame = null;
        this._shownTs = -1;
      }
    }
    _showNative(flag) {
      this.canvas.style.display = flag ? 'none' : 'block';
      this.native.style.display = flag ? '' : 'none';
    }
    _handleEnded() {
      if (this._mode !== 'webcodecs' || this._ended) return;
      if (this._loopOn) {
        this._seekInternal(0);
        this._time = 0;
        if (this._hasAudio) {
          try { this.audio.currentTime = 0; if (!this._paused) { var p = this.audio.play(); if (p && p.catch) p.catch(function () {}); } } catch (e) {}
        } else {
          this._wallBase = { time: 0, wall: performance.now() };
        }
        return;
      }
      this._paused = true;
      this._ended = true;
      this._wantPlay = false;
      var dur = this._duration || 0;
      this._time = dur;
      if (this._hasAudio) { try { this.audio.pause(); } catch (e) {} }
      this._pausedLimit = -1;
      this._renderAt(dur);
      this._emit('timeupdate');
      this._emit('ended');
    }
  }

  window.MP4Engine = MP4Engine;
  window.__MP4_ENGINE_READY = true;
})();
