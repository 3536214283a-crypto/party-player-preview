/*!
 * VividWall · 元旦晚会 2027 炫彩动态壁纸
 * ------------------------------------------------------------------
 * 主层：WebGL2/WebGL1 全屏 shader（极光丝带 + 星云流体 + 金色星屑 + 心跳光晕）
 * 叠加层：#bgArt 2D canvas（金色巨幅 2027、金色羊群、祥云、金屑光粒、流星、心跳光环）
 * 回退：WebGL 不可用 / 上下文丢失 / 编译失败时自动改为纯 2D canvas 动态壁纸
 * 接口：new VividWall(canvas)、resize()、destroy()、pause()、resume()
 *       this.mode = 'webgl' | '2d'；this.fallbackReason（回退原因）
 * 特性：单 rAF 循环；document.hidden 自动暂停；低帧率自动降渲染倍率；
 *       兼容 body.style.zoom；全部资源内联，无 eval、无外链（符合页面 CSP）。
 * ------------------------------------------------------------------
 */
(function () {
  'use strict';

  var TAU = Math.PI * 2;
  var BPM = 92; // 心跳节拍（BPM）

  // ================= 基础工具 =================
  function fract(x) { return x - Math.floor(x); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  }

  // 双峰“咚-嗒”心跳包络：phase ∈ [0,1)
  function beatAt(t, bpm) {
    var ph = fract((t * bpm) / 60);
    var g1 = (ph - 0.07) / 0.060;
    var g2 = (ph - 0.255) / 0.052;
    var a = Math.exp(-g1 * g1);
    var b = 0.72 * Math.exp(-g2 * g2);
    return a > b ? a : b;
  }

  // ================= 着色器 =================
  var VERT_SRC = [
    'attribute vec2 aPos;',
    'void main() {',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}'
  ].join('\n');

  var FRAG_SRC = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    '',
    '// 软件渲染（SwiftShader / llvmpipe）下启用轻量噪声，避免软件光栅化过慢导致上下文丢失',
    '#ifdef LITE',
    '#define FBM2N 1',
    '#define FBM4N 2',
    '#else',
    '#define FBM2N 2',
    '#define FBM4N 4',
    '#endif',
    '',
    'uniform vec2 u_res;',
    'uniform float u_time;',
    'uniform float u_beat;',
    '',
    'float hash21(vec2 p) {',
    '  p = fract(p * vec2(127.1, 311.7));',
    '  p += dot(p, p + 34.56);',
    '  return fract(p.x * p.y);',
    '}',
    '',
    'float vnoise(vec2 p) {',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  vec2 u = f * f * (3.0 - 2.0 * f);',
    '  float a = hash21(i);',
    '  float b = hash21(i + vec2(1.0, 0.0));',
    '  float c = hash21(i + vec2(0.0, 1.0));',
    '  float d = hash21(i + vec2(1.0, 1.0));',
    '  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);',
    '}',
    '',
    'float fbm2(vec2 p) {',
    '  float s = 0.0;',
    '  float a = 0.56;',
    '  mat2 m = mat2(0.80, 0.60, -0.60, 0.80);',
    '  for (int i = 0; i < FBM2N; i++) {',
    '    s += a * vnoise(p);',
    '    p = m * p * 2.07 + vec2(5.2, 1.3);',
    '    a *= 0.5;',
    '  }',
    '  return s;',
    '}',
    '',
    'float fbm4(vec2 p) {',
    '  float s = 0.0;',
    '  float a = 0.52;',
    '  mat2 m = mat2(0.80, 0.60, -0.60, 0.80);',
    '  for (int i = 0; i < FBM4N; i++) {',
    '    s += a * vnoise(p);',
    '    p = m * p * 2.03 + vec2(7.3, 3.1);',
    '    a *= 0.5;',
    '  }',
    '  return s;',
    '}',
    '',
    '// 虹彩调色板：玫红 → 紫 → 电光蓝 → 青 → 金 → 橙 → 玫红（高饱和撞色）',
    'vec3 irid(float x) {',
    '  x = fract(x);',
    '  vec3 c = vec3(1.00, 0.14, 0.58);',
    '  c = mix(c, vec3(0.62, 0.20, 1.00), smoothstep(0.00, 0.16, x));',
    '  c = mix(c, vec3(0.14, 0.40, 1.00), smoothstep(0.16, 0.32, x));',
    '  c = mix(c, vec3(0.02, 0.90, 1.00), smoothstep(0.32, 0.48, x));',
    '  c = mix(c, vec3(1.00, 0.84, 0.26), smoothstep(0.48, 0.64, x));',
    '  c = mix(c, vec3(1.00, 0.36, 0.10), smoothstep(0.64, 0.80, x));',
    '  c = mix(c, vec3(1.00, 0.14, 0.58), smoothstep(0.80, 1.00, x));',
    '  return c;',
    '}',
    '',
    'vec2 rot2(vec2 p, float a) {',
    '  float c = cos(a), s = sin(a);',
    '  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);',
    '}',
    '',
    'float fall(float x, float e) { return 1.0 - smoothstep(0.0, e, x); }',
    '',
    'void main() {',
    '  vec2 R = u_res;',
    '  float asp = R.x / max(R.y, 1.0);',
    '  vec2 uv = gl_FragCoord.xy / R;',
    '  vec2 p = (uv - 0.5) * vec2(asp, 1.0);',
    '  float t = u_time;',
    '  float beat = u_beat;',
    '  float r = length(p);',
    '',
    '  // ---- 镜头：缓慢旋转 + 呼吸缩放 + 节拍微推 ----',
    '  float camA = t * 0.055 + 0.20 * sin(t * 0.13);',
    '  float zoom = 1.0 + 0.11 * sin(t * 0.21) + 0.035 * beat;',
    '  vec2 q = rot2(p, camA) / zoom;',
    '',
    '  // ---- 深空底色：紫黑 → 酒红 → 深蓝 ----',
    '  float bgMix = smoothstep(-0.55, 0.65, q.y + 0.30 * q.x);',
    '  vec3 col = mix(vec3(0.045, 0.012, 0.150), vec3(0.230, 0.018, 0.130), bgMix);',
    '  col = mix(col, vec3(0.035, 0.055, 0.220), 1.0 - smoothstep(-0.65, 0.45, q.y + 0.18 * q.x));',
    '',
    '  // ---- 星云流体：双层域扭曲 ----',
    '  vec2 wp = q * 1.30 + vec2(t * 0.055, -t * 0.032);',
    '  vec2 warp = vec2(fbm2(wp + vec2(1.7, 9.2)), fbm2(wp + vec2(8.3, 2.8)));',
    '  float n1 = fbm4(q * 1.45 + warp * 2.4 + vec2(t * 0.10, t * 0.045));',
    '  float n2 = fbm4(q * 2.35 - warp * 1.8 + vec2(-t * 0.11, t * 0.075) + n1 * 1.4);',
    '  float dens = smoothstep(0.24, 0.72, n1 * 0.72 + n2 * 0.55);',
    '  float hue = q.x * 0.24 - q.y * 0.34 + n1 * 0.9 + n2 * 0.42 + t * 0.05 + 0.07 * beat;',
    '  col += irid(hue) * dens * (0.66 + 0.50 * beat);',
    '  col += irid(hue + 0.10) * pow(dens, 3.0) * 0.60;',
    '',
    '  // ---- 极光丝带 A：玫红-紫-青，斜贯画面 ----',
    '  {',
    '    vec2 a = rot2(q, -0.44);',
    '    float c = 0.10 + 0.17 * sin(a.x * 2.7 + t * 0.72) + 0.075 * sin(a.x * 5.4 - t * 0.55 + 1.3);',
    '    c += 0.05 * (warp.x - 0.45);',
    '    float d = abs(a.y - c);',
    '    float core = exp(-d * 15.0);',
    '    float halo = exp(-d * 4.2);',
    '    float stri = 0.60 + 0.40 * sin(a.x * 12.0 + 2.4 * sin(a.x * 1.9 + t * 0.45) + t * 1.25);',
    '    float env = 1.0 - smoothstep(0.25, 1.05, abs(a.x));',
    '    float rib = (core * 0.90 + halo * 0.36) * (0.55 + 0.45 * stri) * env;',
    '    vec3 cA = mix(vec3(1.00, 0.16, 0.60), vec3(0.58, 0.22, 1.00), smoothstep(-0.80, -0.10, a.x + 0.25 * sin(t * 0.40)));',
    '    cA = mix(cA, vec3(0.10, 0.86, 1.00), smoothstep(-0.05, 0.70, a.x - 0.15 * sin(t * 0.33)));',
    '    col += cA * rib * (0.95 + 0.35 * beat);',
    '  }',
    '',
    '  // ---- 极光丝带 B：金-橙-红，位于下侧 ----',
    '  {',
    '    vec2 a = rot2(q, 0.58);',
    '    float c = -0.16 + 0.14 * sin(a.x * 3.1 - t * 0.62 + 0.6) + 0.06 * sin(a.x * 6.3 + t * 0.50);',
    '    float d = abs(a.y - c);',
    '    float core = exp(-d * 18.0);',
    '    float halo = exp(-d * 5.0);',
    '    float stri = 0.58 + 0.42 * sin(a.x * 14.0 + 2.0 * sin(a.x * 2.2 - t * 0.40) + t * 1.05);',
    '    float env = 1.0 - smoothstep(0.25, 1.08, abs(a.x));',
    '    float rib = (core * 0.95 + halo * 0.42) * (0.55 + 0.45 * stri) * env;',
    '    vec3 cB = mix(vec3(1.00, 0.86, 0.32), vec3(1.00, 0.38, 0.12), smoothstep(-0.70, 0.10, a.x));',
    '    cB = mix(cB, vec3(1.00, 0.14, 0.36), smoothstep(0.00, 0.75, a.x));',
    '    col += cB * rib * (0.82 + 0.30 * beat);',
    '  }',
    '',
    '  // ---- 极光丝带 C：青-蓝-紫，陡峭斜带 ----',
    '  {',
    '    vec2 a = rot2(q, 1.16);',
    '    float c = 0.20 + 0.12 * sin(a.x * 2.4 - t * 0.50 + 2.0) + 0.05 * sin(a.x * 5.1 + t * 0.70);',
    '    float d = abs(a.y - c);',
    '    float core = exp(-d * 20.0);',
    '    float halo = exp(-d * 6.0);',
    '    float stri = 0.55 + 0.45 * sin(a.x * 16.0 + 1.6 * sin(a.x * 1.7 + t * 0.5) - t * 0.90);',
    '    float env = 1.0 - smoothstep(0.20, 1.00, abs(a.x));',
    '    float rib = (core * 0.80 + halo * 0.34) * (0.55 + 0.45 * stri) * env;',
    '    vec3 cC = mix(vec3(0.10, 0.90, 1.00), vec3(0.15, 0.42, 1.00), smoothstep(-0.70, 0.00, a.x + 0.15 * sin(t * 0.30)));',
    '    cC = mix(cC, vec3(0.66, 0.22, 1.00), smoothstep(0.00, 0.70, a.x));',
    '    col += cC * rib * (0.78 + 0.28 * beat);',
    '  }',
    '',
    '  // ---- 流体丝绸：域扭曲细条纹，随镜头流动 ----',
    '  float silkPhase = (q.x * 1.5 + warp.x * 1.9) * 2.6 + (q.y * 0.95 + warp.y * 1.5) * 1.9 + t * 0.50 + beat * 0.60;',
    '  float silk = pow(0.5 + 0.5 * sin(silkPhase), 5.0);',
    '  col += irid(hue + 0.36 + 0.10 * sin(t * 0.37)) * silk * (0.30 + 0.18 * dens);',
    '',
    '  // ---- 金色星屑：两组漂移星点 ----',
    '  vec3 gold = vec3(1.00, 0.82, 0.36);',
    '  float sp = 0.0;',
    '  {',
    '    vec2 g = rot2(q, 0.22) * 10.0 + vec2(t * 0.36, -t * 0.22);',
    '    vec2 id = floor(g);',
    '    vec2 f = fract(g) - 0.5;',
    '    float rnd = hash21(id + 3.7);',
    '    vec2 off = (vec2(hash21(id + 1.3), hash21(id + 7.1)) - 0.5) * 0.66;',
    '    vec2 dv = f - off;',
    '    float dd = length(dv);',
    '    float tw = pow(max(0.0, 0.5 + 0.5 * sin(t * (1.1 + 2.2 * rnd) + rnd * 40.0)), 6.0);',
    '    float star = fall(dd, 0.075) + 0.55 * (fall(abs(dv.x), 0.17) * fall(abs(dv.y), 0.018) + fall(abs(dv.y), 0.17) * fall(abs(dv.x), 0.018));',
    '    sp += star * tw * step(0.40, rnd);',
    '  }',
    '  #ifndef LITE',
    '  {',
    '    vec2 g = rot2(q, -0.30) * 17.0 + vec2(-t * 0.28, t * 0.17) + 3.3;',
    '    vec2 id = floor(g);',
    '    vec2 f = fract(g) - 0.5;',
    '    float rnd = hash21(id + 9.1);',
    '    vec2 off = (vec2(hash21(id + 2.7), hash21(id + 5.3)) - 0.5) * 0.60;',
    '    float dd = length(f - off);',
    '    float tw = pow(max(0.0, 0.5 + 0.5 * sin(t * (1.6 + 2.8 * rnd) + rnd * 55.0)), 8.0);',
    '    sp += fall(dd, 0.055) * tw * step(0.52, rnd);',
    '  }',
    '  #endif',
    '',
    '  // ---- 心跳脉动光晕：位于画面中上 ----',
    '  vec2 bp = (uv - vec2(0.5, 0.46)) * vec2(asp, 1.0);',
    '  float br = length(bp * vec2(0.82, 1.0));',
    '  float glow = exp(-br * br * 7.0);',
    '  col += mix(vec3(1.00, 0.26, 0.30), vec3(1.00, 0.82, 0.40), 1.0 - smoothstep(0.0, 0.34, br)) * glow * (0.22 + 0.60 * beat) * 0.85;',
    '  float rr = (br - (0.30 + 0.10 * beat)) * 8.5;',
    '  float ring = exp(-rr * rr) * (0.10 + 0.42 * beat);',
    '  col += vec3(1.00, 0.50, 0.34) * ring * 0.55;',
    '',
    '  col += gold * sp * (0.85 + 0.35 * beat);',
    '',
    '  // ---- 可读性：暗角 + 中下部柔纱（保证前景文字清晰） ----',
    '  float vig = 1.0 - smoothstep(0.22, 0.98, r);',
    '  col *= mix(0.34, 1.0, vig);',
    '  vec2 vc = (uv - vec2(0.5, 0.63)) * vec2(0.95, 1.35);',
    '  float veil = 1.0 - smoothstep(0.16, 0.74, length(vc));',
    '  col *= 1.0 - 0.27 * veil;',
    '',
    '  // ---- 色调映射 + 饱和度提升 + 抖动 ----',
    '  col = 1.0 - exp(-col * 1.38);',
    '  col = pow(col, vec3(0.93));',
    '  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));',
    '  col = mix(vec3(lum), col, 1.20);',
    '  col += (hash21(gl_FragCoord.xy + floor(t * 24.0)) - 0.5) * (1.0 / 255.0);',
    '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  // ================= 2D 精灵生成（全部只在初始化/尺寸变化时执行） =================

  // 金色金属质感年份文字（带外发光、高光与底部玫红反光）
  function makeYearSprite(text, fontPx, ss) {
    var font = '900 ' + Math.max(8, Math.round(fontPx * ss)) + 'px "Arial Black","Segoe UI Black","Helvetica Neue","DejaVu Sans","Noto Sans CJK SC","Microsoft YaHei",sans-serif';
    var m = makeCanvas(8, 8).getContext('2d');
    m.font = font;
    var hasLS = ('letterSpacing' in m);
    var ls = hasLS ? Math.round(fontPx * ss * 0.055) + 'px' : '0px';
    if (hasLS) m.letterSpacing = ls;
    var tw = m.measureText(text).width;
    var pad = Math.round(fontPx * ss * 0.26);
    var cw = Math.max(2, Math.ceil(tw + pad * 2));
    var ch = Math.max(2, Math.ceil(fontPx * ss * 1.18 + pad * 2));
    var c = makeCanvas(cw, ch);
    var x = c.getContext('2d');
    x.font = font;
    if (hasLS) x.letterSpacing = ls;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    var cx = cw / 2;
    var cy = ch / 2 + fontPx * ss * 0.03;
    // 1) 外层暖金辉光
    x.save();
    x.shadowColor = 'rgba(255, 150, 40, 0.85)';
    x.shadowBlur = fontPx * ss * 0.20;
    x.fillStyle = 'rgba(255, 180, 60, 0.9)';
    x.fillText(text, cx, cy);
    x.restore();
    // 2) 主体金属渐变字
    var g = x.createLinearGradient(0, cy - fontPx * ss * 0.50, 0, cy + fontPx * ss * 0.50);
    g.addColorStop(0.00, '#fffbe6');
    g.addColorStop(0.18, '#ffeaa0');
    g.addColorStop(0.40, '#ffc84e');
    g.addColorStop(0.58, '#ff9a2e');
    g.addColorStop(0.74, '#ff5f3c');
    g.addColorStop(0.88, '#ffd063');
    g.addColorStop(1.00, '#fff1b8');
    x.fillStyle = g;
    x.fillText(text, cx, cy);
    // 3) 玻璃高光 + 底部玫红反光（只作用在字形区域）
    x.save();
    x.globalCompositeOperation = 'source-atop';
    var hl = x.createLinearGradient(0, cy - fontPx * ss * 0.52, 0, cy + fontPx * ss * 0.02);
    hl.addColorStop(0, 'rgba(255, 255, 246, 0.62)');
    hl.addColorStop(0.45, 'rgba(255, 255, 246, 0.10)');
    hl.addColorStop(1, 'rgba(255, 255, 246, 0)');
    x.fillStyle = hl;
    x.fillRect(0, 0, cw, ch);
    var bl = x.createLinearGradient(0, cy + fontPx * ss * 0.02, 0, cy + fontPx * ss * 0.56);
    bl.addColorStop(0, 'rgba(255, 40, 110, 0)');
    bl.addColorStop(1, 'rgba(255, 30, 105, 0.42)');
    x.fillStyle = bl;
    x.fillRect(0, 0, cw, ch);
    x.restore();
    return { canvas: c, w: cw / ss, h: ch / ss };
  }

  // 金色旋转光环（variant 0：放射金线；variant 1：虚线圈 + 菱形点）
  function makeHaloSprite(ss, variant) {
    var S = 512;
    var c = makeCanvas(S * ss, S * ss);
    var x = c.getContext('2d');
    x.scale(ss, ss);
    x.translate(S / 2, S / 2);
    // 中心柔光
    var g = x.createRadialGradient(0, 0, 0, 0, 0, S * 0.34);
    g.addColorStop(0, 'rgba(255, 226, 170, 0.30)');
    g.addColorStop(0.5, 'rgba(255, 150, 80, 0.10)');
    g.addColorStop(1, 'rgba(255, 110, 60, 0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(0, 0, S * 0.34, 0, TAU);
    x.fill();
    x.save();
    x.globalCompositeOperation = 'lighter';
    // 放射金线
    if (variant === 0) {
      x.lineCap = 'round';
      var rays = 84;
      for (var i = 0; i < rays; i++) {
        var a = (i / rays) * TAU;
        var k = i % 6;
        var r0 = S * (k === 0 ? 0.235 : k === 2 ? 0.275 : 0.315);
        var r1 = S * (k === 0 ? 0.495 : k === 2 ? 0.455 : 0.405);
        var ca = Math.cos(a);
        var sa = Math.sin(a);
        var grd = x.createLinearGradient(ca * r0, sa * r0, ca * r1, sa * r1);
        var al = k === 0 ? 0.70 : k === 2 ? 0.42 : 0.24;
        grd.addColorStop(0, 'rgba(255, 236, 170, ' + al + ')');
        grd.addColorStop(1, 'rgba(255, 130, 50, 0)');
        x.strokeStyle = grd;
        x.lineWidth = k === 0 ? 2.4 : k === 2 ? 1.5 : 0.9;
        x.beginPath();
        x.moveTo(ca * r0, sa * r0);
        x.lineTo(ca * r1, sa * r1);
        x.stroke();
      }
    }
    // 虚线圆环
    x.strokeStyle = 'rgba(255, 224, 150, ' + (variant === 0 ? 0.42 : 0.55) + ')';
    x.lineWidth = variant === 0 ? 2.2 : 2.6;
    x.setLineDash(variant === 0 ? [10, 16] : [18, 12]);
    x.beginPath();
    x.arc(0, 0, S * 0.335, 0, TAU);
    x.stroke();
    x.setLineDash([4, 13]);
    x.strokeStyle = 'rgba(255, 190, 100, 0.50)';
    x.lineWidth = 1.6;
    x.beginPath();
    x.arc(0, 0, S * 0.455, 0, TAU);
    x.stroke();
    x.setLineDash([]);
    // 菱形金点
    x.fillStyle = 'rgba(255, 232, 170, 0.80)';
    var dots = variant === 0 ? 28 : 36;
    for (var j = 0; j < dots; j++) {
      var aa = (j / dots) * TAU + 0.1;
      var rr = S * (variant === 0 ? 0.40 : 0.385);
      var ds = j % 3 === 0 ? 4.5 : 2.4;
      x.save();
      x.translate(Math.cos(aa) * rr, Math.sin(aa) * rr);
      x.rotate(aa + Math.PI / 4);
      x.fillRect(-ds / 2, -ds / 2, ds, ds);
      x.restore();
    }
    x.restore();
    return { canvas: c, w: S, h: S };
  }

  // 金色羊精灵（羊年剪影，两姿态用于行走动画；头部朝右）
  function makeSheepSprite(pose, ss) {
    var S = 320, H = 240;
    var c = makeCanvas(S * ss, H * ss);
    var x = c.getContext('2d');
    x.scale(ss, ss);
    x.lineCap = 'round';
    x.lineJoin = 'round';
    var bodyX = 132, bodyY = 122;

    x.save();
    x.shadowColor = 'rgba(255, 150, 40, 0.85)';
    x.shadowBlur = 15;
    // 腿（先画，位于身体后面，带行走摆动）
    var swing = pose === 0 ? 1 : -1;
    var legs = [
      [104, 172, 106 + 6 * swing, 212],
      [122, 176, 121 - 6 * swing, 214],
      [156, 172, 158 - 6 * swing, 212],
      [174, 176, 173 + 6 * swing, 214]
    ];
    x.strokeStyle = '#eea02a';
    x.lineWidth = 10;
    for (var i = 0; i < legs.length; i++) {
      x.beginPath();
      x.moveTo(legs[i][0], legs[i][1]);
      x.lineTo(legs[i][2], legs[i][3]);
      x.stroke();
    }
    // 尾巴
    x.fillStyle = '#ffd76a';
    x.beginPath();
    x.arc(66, 124, 13, 0, TAU);
    x.fill();
    // 身体：中心 + 一圈蓬松绒球
    var grad = x.createLinearGradient(0, 66, 0, 176);
    grad.addColorStop(0.00, '#fff6cf');
    grad.addColorStop(0.28, '#ffe08a');
    grad.addColorStop(0.58, '#ffc24a');
    grad.addColorStop(0.82, '#ff9a2c');
    grad.addColorStop(1.00, '#e96a1c');
    x.fillStyle = grad;
    x.beginPath();
    x.ellipse(bodyX, bodyY + 6, 68, 44, 0, 0, TAU);
    x.fill();
    var puffs = [
      [-62, -8, 24], [-44, -30, 26], [-14, -40, 27], [18, -38, 26], [46, -28, 25],
      [64, -4, 22], [50, 22, 22], [22, 34, 24], [-10, 36, 24], [-40, 28, 24], [-60, 16, 20]
    ];
    for (var p = 0; p < puffs.length; p++) {
      x.beginPath();
      x.arc(bodyX + puffs[p][0], bodyY + puffs[p][1], puffs[p][2], 0, TAU);
      x.fill();
    }
    x.restore();

    // 头部与卷角
    x.save();
    x.shadowColor = 'rgba(255, 140, 40, 0.80)';
    x.shadowBlur = 12;
    // 后角（稍暗）
    x.strokeStyle = 'rgba(214, 122, 28, 0.90)';
    x.lineWidth = 10;
    x.beginPath();
    x.arc(198, 86, 25, -0.5, 4.7);
    x.stroke();
    // 头
    var hg = x.createLinearGradient(190, 74, 236, 134);
    hg.addColorStop(0, '#fff0b8');
    hg.addColorStop(0.5, '#ffc64e');
    hg.addColorStop(1, '#f08a24');
    x.fillStyle = hg;
    x.beginPath();
    x.ellipse(214, 112, 28, 32, 0.07, 0, TAU);
    x.fill();
    // 口鼻（浅金）
    x.fillStyle = '#ffe29a';
    x.beginPath();
    x.ellipse(234, 124, 14, 11, 0.12, 0, TAU);
    x.fill();
    // 耳朵
    x.fillStyle = '#ffd36a';
    x.beginPath();
    x.ellipse(226, 88, 13, 6.5, 0.55, 0, TAU);
    x.fill();
    // 前角（金色卷曲）
    var hg2 = x.createLinearGradient(0, 50, 0, 104);
    hg2.addColorStop(0, '#fff0b0');
    hg2.addColorStop(1, '#ffb034');
    x.strokeStyle = hg2;
    x.lineWidth = 11;
    x.beginPath();
    x.arc(204, 78, 26, -0.65, 4.55);
    x.stroke();
    x.restore();
    // 眼睛（一点深琥珀，让羊有神）
    x.fillStyle = 'rgba(96, 42, 8, 0.82)';
    x.beginPath();
    x.arc(219, 108, 3.2, 0, TAU);
    x.fill();
    return { canvas: c, w: S, h: H };
  }

  // 金色祥云（卷云纹样）
  function makeCloudSprite(ss) {
    var W = 360, H = 160;
    var c = makeCanvas(W * ss, H * ss);
    var x = c.getContext('2d');
    x.scale(ss, ss);
    x.lineCap = 'round';
    x.lineJoin = 'round';
    x.shadowColor = 'rgba(255, 180, 70, 0.90)';
    x.shadowBlur = 10;
    var grad = x.createLinearGradient(0, 30, 0, 140);
    grad.addColorStop(0, 'rgba(255, 240, 180, 0.95)');
    grad.addColorStop(0.55, 'rgba(255, 190, 90, 0.90)');
    grad.addColorStop(1, 'rgba(255, 120, 45, 0.75)');
    x.strokeStyle = grad;
    x.lineWidth = 5;
    x.beginPath();
    x.moveTo(26, 112);
    x.bezierCurveTo(60, 124, 88, 122, 106, 108);
    x.stroke();
    var spirals = [[112, 82, 27, -0.2, 1.55], [158, 62, 24, 0.4, 1.62], [198, 86, 20, 0.1, 1.58]];
    for (var i = 0; i < spirals.length; i++) {
      var s = spirals[i];
      x.lineWidth = 5.5;
      x.beginPath();
      x.arc(s[0], s[1], s[2], s[3], s[3] + TAU * s[4]);
      x.arc(s[0] + 2, s[1] + 2, s[2] * 0.52, s[3] + TAU * s[4], s[3] + TAU * s[4] * 0.55, true);
      x.stroke();
    }
    x.lineWidth = 4.5;
    x.beginPath();
    x.moveTo(100, 112);
    x.bezierCurveTo(142, 128, 190, 124, 222, 108);
    x.stroke();
    x.beginPath();
    x.arc(236, 96, 13, 0.5, 5.2);
    x.stroke();
    return { canvas: c, w: W, h: H };
  }

  // 径向渐变光点
  function makeGlowSprite(size, c0, c1, c2, ss) {
    var S = size;
    var c = makeCanvas(S * ss, S * ss);
    var x = c.getContext('2d');
    x.scale(ss, ss);
    var g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, c0);
    g.addColorStop(0.28, c1);
    g.addColorStop(0.62, c2);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, S, S);
    return { canvas: c, w: S, h: S };
  }

  // 四角星芒
  function makeGlintSprite(ss) {
    var S = 96;
    var c = makeCanvas(S * ss, S * ss);
    var x = c.getContext('2d');
    x.scale(ss, ss);
    x.translate(S / 2, S / 2);
    x.globalCompositeOperation = 'lighter';
    var g = x.createRadialGradient(0, 0, 0, 0, 0, S * 0.5);
    g.addColorStop(0, 'rgba(255, 250, 230, 0.95)');
    g.addColorStop(0.18, 'rgba(255, 226, 150, 0.70)');
    g.addColorStop(0.5, 'rgba(255, 170, 70, 0.18)');
    g.addColorStop(1, 'rgba(255, 140, 50, 0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(0, 0, S * 0.5, 0, TAU);
    x.fill();
    x.fillStyle = 'rgba(255, 245, 215, 0.90)';
    for (var k = 0; k < 2; k++) {
      x.save();
      x.rotate(k * Math.PI / 2);
      x.beginPath();
      x.moveTo(0, -S * 0.44);
      x.quadraticCurveTo(S * 0.035, -S * 0.035, S * 0.44, 0);
      x.quadraticCurveTo(S * 0.035, S * 0.035, 0, S * 0.44);
      x.quadraticCurveTo(-S * 0.035, S * 0.035, -S * 0.44, 0);
      x.quadraticCurveTo(-S * 0.035, -S * 0.035, 0, -S * 0.44);
      x.fill();
      x.restore();
    }
    return { canvas: c, w: S, h: S };
  }

  // 心跳扩散圆环
  function makeRingSprite(ss) {
    var S = 512;
    var c = makeCanvas(S * ss, S * ss);
    var x = c.getContext('2d');
    x.scale(ss, ss);
    var cx = S / 2, cy = S / 2;
    x.globalCompositeOperation = 'lighter';
    var g = x.createRadialGradient(cx, cy, 0, cx, cy, S / 2);
    g.addColorStop(0.00, 'rgba(255, 180, 90, 0)');
    g.addColorStop(0.60, 'rgba(255, 190, 100, 0)');
    g.addColorStop(0.72, 'rgba(255, 222, 150, 0.50)');
    g.addColorStop(0.79, 'rgba(255, 180, 80, 0.28)');
    g.addColorStop(0.88, 'rgba(255, 140, 60, 0.06)');
    g.addColorStop(1.00, 'rgba(255, 120, 50, 0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(cx, cy, S / 2, 0, TAU);
    x.fill();
    x.strokeStyle = 'rgba(255, 238, 190, 0.55)';
    x.lineWidth = 5;
    x.beginPath();
    x.arc(cx, cy, S * 0.372, 0, TAU);
    x.stroke();
    return { canvas: c, w: S, h: S };
  }

  // 流星（头部在右端，尾部向左延伸）
  function makeMeteorSprite(ss, cr, cg, cb) {
    var W = 360, H = 44;
    var c = makeCanvas(W * ss, H * ss);
    var x = c.getContext('2d');
    x.scale(ss, ss);
    x.globalCompositeOperation = 'lighter';
    var cy = H / 2;
    var grad = x.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0.00, 'rgba(' + cr + ',' + cg + ',' + cb + ',0)');
    grad.addColorStop(0.55, 'rgba(' + cr + ',' + cg + ',' + cb + ',0.22)');
    grad.addColorStop(0.85, 'rgba(' + cr + ',' + cg + ',' + cb + ',0.75)');
    grad.addColorStop(1.00, 'rgba(255, 250, 235, 0.95)');
    x.fillStyle = grad;
    x.beginPath();
    x.moveTo(0, cy);
    x.quadraticCurveTo(W * 0.5, cy - 1.2, W * 0.86, cy - 4.5);
    x.lineTo(W * 0.86, cy + 4.5);
    x.quadraticCurveTo(W * 0.5, cy + 1.2, 0, cy);
    x.fill();
    var hg = x.createRadialGradient(W * 0.88, cy, 0, W * 0.88, cy, 18);
    hg.addColorStop(0, 'rgba(255, 255, 245, 0.98)');
    hg.addColorStop(0.3, 'rgba(' + cr + ',' + cg + ',' + cb + ',0.85)');
    hg.addColorStop(1, 'rgba(' + cr + ',' + cg + ',' + cb + ',0)');
    x.fillStyle = hg;
    x.beginPath();
    x.arc(W * 0.88, cy, 18, 0, TAU);
    x.fill();
    return { canvas: c, w: W, h: H };
  }

  // 2D 回退：大色块光晕
  function makeBlobSprite(rgb, ss) {
    var S = 256;
    var c = makeCanvas(S * ss, S * ss);
    var x = c.getContext('2d');
    x.scale(ss, ss);
    var g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0.00, 'rgba(' + rgb + ',0.92)');
    g.addColorStop(0.32, 'rgba(' + rgb + ',0.55)');
    g.addColorStop(0.62, 'rgba(' + rgb + ',0.18)');
    g.addColorStop(1.00, 'rgba(' + rgb + ',0)');
    x.fillStyle = g;
    x.fillRect(0, 0, S, S);
    return { canvas: c, w: S, h: S };
  }

  // 2D 回退：程序化星云噪声纹理（只在初始化时逐像素生成一次）
  function makeNoiseTexture(seed, colA, colB, ss) {
    var S = 256;
    var RS = Math.max(2, Math.round(S * ss));
    var c = makeCanvas(RS, RS);
    var x = c.getContext('2d');
    var img = x.createImageData(RS, RS);
    var data = img.data;
    function hash(ix, iy) {
      var h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
      h = ((h ^ (h >>> 13)) * 1274126177) | 0;
      h = h ^ (h >>> 16);
      return ((h >>> 0) % 10007) / 10007;
    }
    function vn(px, py) {
      var ix = Math.floor(px), iy = Math.floor(py);
      var fx = px - ix, fy = py - iy;
      fx = fx * fx * (3 - 2 * fx);
      fy = fy * fy * (3 - 2 * fy);
      var a = hash(ix, iy), b = hash(ix + 1, iy), d = hash(ix, iy + 1), e = hash(ix + 1, iy + 1);
      return a + (b - a) * fx + (d - a + (a - b + e - d) * fx) * fy;
    }
    for (var y = 0; y < RS; y++) {
      for (var px = 0; px < RS; px++) {
        var u = px / RS, v = y / RS;
        var n = 0, amp = 0.55, fx = u * 4.0 + seed * 1.7, fy = v * 4.0 + seed * 2.3;
        for (var o = 0; o < 3; o++) {
          n += amp * vn(fx, fy);
          fx = fx * 2.03 + 3.1;
          fy = fy * 2.03 + 1.7;
          amp *= 0.5;
        }
        n = clamp((n - 0.36) / 0.52, 0, 1);
        var dx = u - 0.5, dy = v - 0.5;
        var edge = 1 - clamp((Math.sqrt(dx * dx + dy * dy) - 0.28) / 0.22, 0, 1);
        var alpha = n * n * edge * 0.95;
        var m = clamp(vn(u * 6 + 9.2 + seed, v * 6 + 2.7) * 1.2, 0, 1);
        var r = colA[0] + (colB[0] - colA[0]) * m;
        var g = colA[1] + (colB[1] - colA[1]) * m;
        var b = colA[2] + (colB[2] - colA[2]) * m;
        var idx = (y * RS + px) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = alpha * 255;
      }
    }
    x.putImageData(img, 0, 0);
    return { canvas: c, w: S, h: S };
  }

  // 2D 回退：预渲染多层发光丝带（之后每帧只需一次 drawImage）
  function makeRibbonSprite(seed, cols, ss) {
    var W = 900, H = 320;
    var c = makeCanvas(W * ss, H * ss);
    var x = c.getContext('2d');
    x.scale(ss, ss);
    x.globalCompositeOperation = 'lighter';
    x.lineCap = 'round';
    x.lineJoin = 'round';
    var stops = cols.length;
    function colAt(tt) {
      var f = tt * (stops - 1);
      var i = Math.min(stops - 2, Math.floor(f));
      var k = f - i;
      return [
        Math.round(cols[i][0] + (cols[i + 1][0] - cols[i][0]) * k),
        Math.round(cols[i][1] + (cols[i + 1][1] - cols[i][1]) * k),
        Math.round(cols[i][2] + (cols[i + 1][2] - cols[i][2]) * k)
      ];
    }
    function mkGrad(alpha) {
      var g = x.createLinearGradient(0, 0, W, 0);
      for (var s = 0; s <= 10; s++) {
        var tt = s / 10;
        var cc = colAt(tt);
        var fade = Math.sin(Math.PI * tt);
        g.addColorStop(tt, 'rgba(' + cc[0] + ',' + cc[1] + ',' + cc[2] + ',' + (alpha * (0.15 + 0.85 * fade)) + ')');
      }
      return g;
    }
    for (var k = 0; k < 3; k++) {
      var pts = [];
      var y0 = H * (0.30 + 0.18 * k);
      var amp = 34 - 6 * k;
      var phase = seed * 1.7 + k * 2.1;
      for (var i = 0; i <= 16; i++) {
        var u = i / 16;
        var px = W * (0.03 + 0.94 * u);
        var py = y0 + amp * Math.sin(u * TAU * 1.15 + phase) * (0.5 + 0.5 * Math.sin(u * Math.PI)) + 14 * Math.sin(u * 13.0 + seed + k);
        pts.push([px, py]);
      }
      var path = new Path2D();
      path.moveTo(pts[0][0], pts[0][1]);
      for (var j = 1; j < pts.length - 1; j++) {
        var mx = (pts[j][0] + pts[j + 1][0]) / 2;
        var my = (pts[j][1] + pts[j + 1][1]) / 2;
        path.quadraticCurveTo(pts[j][0], pts[j][1], mx, my);
      }
      path.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      var passes = [[120, 0.05], [58, 0.09], [22, 0.20], [7, 0.62], [2.4, 0.75]];
      for (var p = 0; p < passes.length; p++) {
        x.strokeStyle = mkGrad(passes[p][1]);
        x.lineWidth = passes[p][0];
        x.stroke(path);
      }
    }
    return { canvas: c, w: W, h: H };
  }

  // ================= WebGL 辅助 =================
  function tryGetGL(canvas) {
    var attrs = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance'
    };
    var types = ['webgl2', 'webgl', 'experimental-webgl'];
    for (var i = 0; i < types.length; i++) {
      var gl = null;
      try { gl = canvas.getContext(types[i], attrs); } catch (e) { gl = null; }
      if (gl) return { gl: gl, v2: types[i] === 'webgl2' };
    }
    return null;
  }

  function compileShader(gl, type, src) {
    var sh = gl.createShader(type);
    if (!sh) throw new Error('createShader failed');
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(sh) || 'compile failed';
      gl.deleteShader(sh);
      throw new Error(log);
    }
    return sh;
  }

  // ================= 主类 =================
  function VividWall(canvas) {
    if (!(this instanceof VividWall)) return new VividWall(canvas);
    if (!canvas || typeof canvas.getContext !== 'function') {
      // 极端兜底：没有传入合法 canvas 时自建一个
      canvas = document.createElement('canvas');
      canvas.id = 'bgFx';
      if (document.body) document.body.appendChild(canvas);
      else document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(canvas); });
    }
    this.origCanvas = canvas;
    this.art = null;
    this.ctx2d = null;
    this.glCanvas = null;
    this._ownCanvas = null;
    this._gl = null;
    this._prog = null;
    this._buf = null;
    this._destroyed = false;
    this._paused = false;
    this._raf = 0;
    this._t = 0;
    this._last = 0;
    this._tick = 0;
    this._bpm = BPM;
    this._lastPhase = 0;
    this._nextMeteor = 0.4;
    this._qSteps = [0.86, 0.72, 0.6, 0.5, 0.4]; // 自适应降级档位（渲染倍率系数），默认就降一点保证流畅
    this._qIdx = 0;
    this._fps = 0;
    this._fpsFrames = 0;
    this._fpsLast = 0;
    this._fpsSkip = 0; // 立即参与帧率自适应，慢机一秒内就能降档
    this._lastDraw = 0;
    this._lowStreak = 0;
    this._highStreak = 0;
    this._rzTimer = 0;
    this._w = 1;
    this._h = 1;
    this._vw = 0;
    this._vh = 0;
    this._z = 1;
    this._rawDpr = 1;
    this._fitW = 0;
    this._fitH = 0;
    this._fitDpr = 0;
    this._fitZ = 0;
    this._ovScale = 1;
    this._minWH = 1;
    this._maxWH = 1;
    this._pScale = 1;
    this._spr = {};
    this._fallbackSprites = false;
    this._yearFontPx = 0;
    this._bgGrad = null;
    this._origVisibility = canvas.style ? canvas.style.visibility : '';
    this._origHiddenByUs = false;
    this.mode = '2d';
    this.fallbackReason = '';
    this.webglVersion = 0;

    this._initGL();
    this._createOverlay();
    this._buildSprites();
    this._initParticles();
    this._fit(true);
    if (this.mode !== 'webgl' && this.ctx2d) this._ensureFallbackSprites();
    this._bindEvents();

    // 对外方法绑定 this，方便被 setTimeout / 事件回调直接引用
    this.resize = this.resize.bind(this);
    this.destroy = this.destroy.bind(this);
    this.pause = this.pause.bind(this);
    this.resume = this.resume.bind(this);
    this._loop = this._loop.bind(this);

    // 首帧同步绘制（不等 rAF，避免闪黑）
    try { this._step(performance.now()); } catch (e) { /* 首帧失败不致命 */ }
    this._start();
  }

  VividWall.prototype._hideCanvas = function (c) {
    if (!c || !c.style) return;
    if (c === this.origCanvas && !this._origHiddenByUs) {
      this._origVisibility = c.style.visibility;
      this._origHiddenByUs = true;
    }
    c.style.visibility = 'hidden';
  };

  // 初始化 WebGL；优先使用传入 canvas，若其已被旧的 2D 壁纸占用上下文则自建 canvas
  VividWall.prototype._initGL = function () {
    var orig = this.origCanvas;
    var hit = tryGetGL(orig);
    var gl = hit && hit.gl;
    var v2 = hit && hit.v2;
    var canvas = orig;

    if (!gl) {
      var alt = null;
      try {
        alt = document.createElement('canvas');
        alt.id = 'bgVivid';
        alt.setAttribute('aria-hidden', 'true');
        var cs = window.getComputedStyle ? window.getComputedStyle(orig) : null;
        alt.style.cssText = 'position:fixed;left:0;top:0;display:block;pointer-events:none;';
        alt.style.zIndex = cs && cs.zIndex && cs.zIndex !== 'auto' ? cs.zIndex : '0';
        if (orig.parentNode) orig.parentNode.insertBefore(alt, orig.nextSibling);
        else if (document.body) document.body.appendChild(alt);
        var h2 = tryGetGL(alt);
        if (h2 && h2.gl) {
          gl = h2.gl;
          v2 = h2.v2;
          canvas = alt;
          this._ownCanvas = alt;
          this._hideCanvas(orig);
        } else {
          if (alt.parentNode) alt.parentNode.removeChild(alt);
          alt = null;
        }
      } catch (e) {
        gl = null;
        if (alt && alt.parentNode) alt.parentNode.removeChild(alt);
      }
    }

    this.glCanvas = canvas;
    if (!gl) {
      this.mode = '2d';
      this.fallbackReason = 'webgl-unavailable';
      return;
    }

    // 识别软件渲染器（SwiftShader / llvmpipe 等）：着色器走 LITE 分支并压缩渲染预算
    var renderer = '';
    try {
      var dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    } catch (eDbg) { renderer = ''; }
    this.renderer = renderer;
    this._lite = /swiftshader|llvmpipe|softpipe|software|swrast|basic render/i.test(renderer);
    this.lite = this._lite;
    var fragSrc = this._lite ? '#define LITE 1\n' + FRAG_SRC : FRAG_SRC;

    try {
      var vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      var fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
      var prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.bindAttribLocation(prog, 0, 'aPos');
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        var log = gl.getProgramInfoLog(prog) || 'link failed';
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        throw new Error(log);
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      var buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      // 一个全屏 quad（2 个三角形，TRIANGLE_STRIP）
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      var aPos = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.clearColor(0.02, 0.01, 0.06, 1);
      this._gl = gl;
      this._prog = prog;
      this._buf = buf;
      this._uRes = gl.getUniformLocation(prog, 'u_res');
      this._uTime = gl.getUniformLocation(prog, 'u_time');
      this._uBeat = gl.getUniformLocation(prog, 'u_beat');
      this.webglVersion = v2 ? 2 : 1;
      this.mode = 'webgl';
    } catch (err) {
      // 着色器编译 / 链接失败：释放 GL 并回退 2D
      this.fallbackReason = 'gl-init: ' + (err && err.message ? err.message : err);
      try {
        if (gl) {
          var lose = gl.getExtension('WEBGL_lose_context');
          if (lose) lose.loseContext();
        }
      } catch (e2) { /* ignore */ }
      this._gl = null;
      this._prog = null;
      this._buf = null;
      this.mode = '2d';
      if (this._ownCanvas) {
        if (this._ownCanvas.parentNode) this._ownCanvas.parentNode.removeChild(this._ownCanvas);
        this._ownCanvas = null;
        if (this._origHiddenByUs) {
          this.origCanvas.style.visibility = this._origVisibility || '';
          this._origHiddenByUs = false;
        }
      }
      this.glCanvas = this.origCanvas;
    }
  };

  // 创建 2D 叠加层 canvas#bgArt，紧邻 WebGL canvas 之后，z-index 1（在 UI 之下）
  VividWall.prototype._createOverlay = function () {
    try {
      var art = document.createElement('canvas');
      art.id = 'bgArt';
      art.setAttribute('aria-hidden', 'true');
      art.style.cssText = 'position:fixed;inset:0;display:block;pointer-events:none;z-index:1;';
      var ref = this.glCanvas || this.origCanvas;
      if (ref && ref.parentNode) ref.parentNode.insertBefore(art, ref.nextSibling);
      else if (document.body) document.body.appendChild(art);
      this.art = art;
      var ctx = null;
      try { ctx = art.getContext('2d'); } catch (e) { ctx = null; }
      this.ctx2d = ctx || null;
    } catch (e) {
      this.art = null;
      this.ctx2d = null;
    }
  };

  // 生成与屏幕尺寸无关的共享精灵（只在构造时执行一次）
  VividWall.prototype._buildSprites = function () {
    var S = this._spr;
    try {
      S.halo = makeHaloSprite(1.5, 0);
      S.haloInner = makeHaloSprite(1.5, 1);
      S.sheep0 = makeSheepSprite(0, 1.5);
      S.sheep1 = makeSheepSprite(1, 1.5);
      S.cloud = makeCloudSprite(1.5);
      S.glint = makeGlintSprite(1.4);
      S.ring = makeRingSprite(1.35);
      S.meteorA = makeMeteorSprite(1.3, 255, 196, 96);
      S.meteorB = makeMeteorSprite(1.3, 120, 222, 255);
      var dustCols = {
        dust_gold: ['rgba(255,252,235,1)', 'rgba(255,224,140,0.95)', 'rgba(255,166,56,0.38)'],
        dust_rose: ['rgba(255,240,246,1)', 'rgba(255,120,180,0.92)', 'rgba(255,50,130,0.36)'],
        dust_cyan: ['rgba(238,255,255,1)', 'rgba(120,232,255,0.92)', 'rgba(30,170,255,0.36)'],
        dust_violet: ['rgba(250,240,255,1)', 'rgba(196,140,255,0.92)', 'rgba(120,60,255,0.36)'],
        dust_orange: ['rgba(255,248,232,1)', 'rgba(255,168,90,0.95)', 'rgba(255,90,30,0.38)'],
        bk_gold: ['rgba(255,226,150,0.90)', 'rgba(255,180,80,0.55)', 'rgba(255,130,40,0.16)'],
        bk_rose: ['rgba(255,150,205,0.90)', 'rgba(255,80,160,0.50)', 'rgba(220,30,120,0.14)'],
        bk_cyan: ['rgba(150,240,255,0.90)', 'rgba(60,200,255,0.50)', 'rgba(20,110,255,0.14)'],
        bk_violet: ['rgba(205,165,255,0.90)', 'rgba(140,90,255,0.50)', 'rgba(80,30,220,0.14)'],
        bk_orange: ['rgba(255,190,130,0.90)', 'rgba(255,120,60,0.50)', 'rgba(230,60,20,0.14)']
      };
      for (var k in dustCols) {
        if (!Object.prototype.hasOwnProperty.call(dustCols, k)) continue;
        var col = dustCols[k];
        S[k] = makeGlowSprite(k.indexOf('bk_') === 0 ? 96 : 64, col[0], col[1], col[2], 1.25);
      }
    } catch (e) {
      // 精灵构建失败不应中断壁纸
    }
  };

  // 2D 回退所需精灵（首次用到时才构建，WebGL 模式下零开销）
  VividWall.prototype._ensureFallbackSprites = function () {
    if (this._fallbackSprites) return;
    this._fallbackSprites = true;
    var S = this._spr;
    try {
      S.blob_pink = makeBlobSprite('255, 45, 150', 1.15);
      S.blob_violet = makeBlobSprite('126, 52, 255', 1.15);
      S.blob_blue = makeBlobSprite('40, 92, 255', 1.15);
      S.blob_cyan = makeBlobSprite('0, 218, 255', 1.15);
      S.blob_orange = makeBlobSprite('255, 120, 26', 1.15);
      S.blob_gold = makeBlobSprite('255, 200, 84', 1.15);
      S.blob_red = makeBlobSprite('255, 28, 72', 1.15);
      S.noiseA = makeNoiseTexture(1.7, [255, 60, 170], [120, 40, 255], 1.25);
      S.noiseB = makeNoiseTexture(4.3, [0, 210, 255], [50, 80, 255], 1.25);
      S.noiseC = makeNoiseTexture(8.1, [255, 200, 80], [255, 70, 40], 1.25);
      S.rib_pink = makeRibbonSprite(1.3, [[255, 40, 150], [150, 60, 255], [0, 214, 255]], 1.15);
      S.rib_gold = makeRibbonSprite(2.6, [[255, 230, 130], [255, 150, 40], [255, 40, 70]], 1.15);
      S.rib_cyan = makeRibbonSprite(4.1, [[0, 214, 255], [60, 100, 255], [170, 60, 255]], 1.15);
    } catch (e) { /* ignore */ }
  };

  // 初始化粒子 / 羊群 / 祥云 / 流星 / 心跳环（全部使用归一化坐标，不随 resize 重建）
  VividWall.prototype._initParticles = function () {
    var i;
    this._dust = [];
    for (i = 0; i < 78; i++) {
      var roll = Math.random();
      this._dust.push({
        x: Math.random(), y: Math.random(),
        r: rnd(1.8, 5.6) * (Math.random() < 0.14 ? 1.65 : 1),
        vx: rnd(-0.016, 0.028), vy: rnd(-0.045, -0.010),
        sw: rnd(0.004, 0.018), sf: rnd(0.45, 1.5), ph: rnd(0, TAU),
        tw: rnd(0.9, 3.2), a: rnd(0.35, 0.95),
        spr: roll < 0.66 ? 'dust_gold' : roll < 0.80 ? 'dust_rose' : roll < 0.90 ? 'dust_cyan' : 'dust_orange'
      });
    }
    this._bokeh = [];
    var kinds = ['bk_gold', 'bk_rose', 'bk_cyan', 'bk_violet', 'bk_orange'];
    for (i = 0; i < 14; i++) {
      this._bokeh.push({
        x: Math.random(), y: Math.random(),
        r: rnd(0.022, 0.065),
        vx: rnd(-0.006, 0.010), vy: rnd(-0.012, -0.002),
        sw: rnd(0.010, 0.030), sf: rnd(0.20, 0.60), ph: rnd(0, TAU),
        tw: rnd(0.4, 1.2), a: rnd(0.07, 0.16),
        spr: kinds[i % kinds.length]
      });
    }
    this._glints = [];
    for (i = 0; i < 16; i++) {
      this._glints.push({
        x: rnd(0.02, 0.98), y: rnd(0.02, 0.72),
        r: rnd(8, 21), ph: rnd(0, TAU), tw: rnd(0.5, 1.4),
        rot: rnd(-0.3, 0.3), rs: rnd(-0.5, 0.5), a: rnd(0.60, 0.95)
      });
    }
    // 金色羊群：y 控制在画面上部，不压住底部文字
    this._sheeps = [
      { x0: 0.88, y: 0.20, sp: 0.040, sc: 0.92, ph: 0.3, bf: 0.9, a: 0.52 },
      { x0: 0.62, y: 0.31, sp: 0.052, sc: 0.58, ph: 1.8, bf: 1.2, a: 0.44 },
      { x0: 0.36, y: 0.13, sp: 0.032, sc: 0.48, ph: 3.1, bf: 0.8, a: 0.40 },
      { x0: 0.12, y: 0.27, sp: 0.060, sc: 0.68, ph: 4.4, bf: 1.1, a: 0.46 },
      { x0: 0.52, y: 0.41, sp: 0.044, sc: 0.42, ph: 5.5, bf: 1.3, a: 0.34 },
      { x0: 0.78, y: 0.08, sp: 0.036, sc: 0.36, ph: 0.9, bf: 1.0, a: 0.34 }
    ];
    this._clouds = [
      { x0: 0.05, y: 0.12, sc: 0.30, sp: 0.008, sf: 0.5, ph: 0.4, a: 0.20 },
      { x0: 0.42, y: 0.06, sc: 0.22, sp: 0.012, sf: 0.7, ph: 2.2, a: 0.15 },
      { x0: 0.72, y: 0.24, sc: 0.26, sp: 0.006, sf: 0.6, ph: 4.0, a: 0.14 }
    ];
    // 2D 回退：大色块光晕
    this._blobs = [
      { spr: 'blob_pink', x: 0.16, y: 0.24, r: 0.62, a: 0.55, fx: 0.23, fy: 0.31, px: 0.05, py: 0.06, ph: 0.0 },
      { spr: 'blob_violet', x: 0.78, y: 0.28, r: 0.66, a: 0.52, fx: 0.19, fy: 0.27, px: 0.06, py: 0.08, ph: 1.4 },
      { spr: 'blob_cyan', x: 0.10, y: 0.80, r: 0.52, a: 0.48, fx: 0.21, fy: 0.29, px: 0.06, py: 0.05, ph: 2.6 },
      { spr: 'blob_blue', x: 0.52, y: 0.12, r: 0.64, a: 0.50, fx: 0.17, fy: 0.24, px: 0.08, py: 0.05, ph: 3.9 },
      { spr: 'blob_orange', x: 0.90, y: 0.80, r: 0.58, a: 0.46, fx: 0.26, fy: 0.21, px: 0.04, py: 0.05, ph: 5.1 },
      { spr: 'blob_gold', x: 0.50, y: 0.52, r: 0.40, a: 0.34, fx: 0.13, fy: 0.19, px: 0.12, py: 0.05, ph: 0.7 },
      { spr: 'blob_red', x: 0.03, y: 0.50, r: 0.48, a: 0.42, fx: 0.20, fy: 0.30, px: 0.04, py: 0.06, ph: 4.4 }
    ];
    // 2D 回退：星云噪声层
    this._nebulae = [
      { spr: 'noiseA', x: 0.25, y: 0.30, size: 1.15, rot: 0.0, rs: 0.020, a: 0.62, ph: 0 },
      { spr: 'noiseB', x: 0.75, y: 0.60, size: 1.15, rot: 1.0, rs: -0.016, a: 0.58, ph: 2 },
      { spr: 'noiseC', x: 0.55, y: 0.22, size: 0.95, rot: 2.0, rs: 0.024, a: 0.46, ph: 4 }
    ];
    // 2D 回退：流体丝带
    this._ribbons2d = [
      { spr: 'rib_pink', x: 0.48, y: 0.34, rot: -0.34, scale: 1.08, a: 0.74, ph: 0.0 },
      { spr: 'rib_gold', x: 0.52, y: 0.66, rot: 0.42, scale: 1.00, a: 0.62, ph: 2.1 },
      { spr: 'rib_cyan', x: 0.78, y: 0.30, rot: 1.06, scale: 0.90, a: 0.62, ph: 4.2 }
    ];
    this._meteors = [];
    this._nextMeteor = 0.4;
    this._rings = [{ t0: 0, big: true }];
  };

  // 绑定事件：resize / visualViewport / orientationchange / visibilitychange / contextlost
  VividWall.prototype._bindEvents = function () {
    var self = this;
    this._onWinResize = function () {
      if (self._destroyed) return;
      self._fit(false);
      // body.style.zoom 由 app.js 的 applyZoom 稍后设置，延迟再量一次确保尺寸同步
      if (self._rzTimer) clearTimeout(self._rzTimer);
      self._rzTimer = setTimeout(function () {
        self._rzTimer = 0;
        if (!self._destroyed) self._fit(false);
      }, 100);
    };
    this._onVis = function () {
      if (self._destroyed) return;
      if (document.hidden) {
        if (self._raf) { cancelAnimationFrame(self._raf); self._raf = 0; }
      } else {
        self._last = 0;
        self._start();
      }
    };
    this._onLost = function (e) {
      if (e && e.preventDefault) e.preventDefault();
      if (self._destroyed || self.mode === '2d') return;
      // WebGL 上下文丢失：隐藏 GL 画布，改用 2D 叠加层绘制完整动态壁纸
      self.mode = '2d';
      self.fallbackReason = 'context-lost';
      self._gl = null;
      if (self.glCanvas) self._hideCanvas(self.glCanvas);
      self._ensureFallbackSprites();
      self._bgGrad = null;
    };
    window.addEventListener('resize', this._onWinResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', this._onWinResize);
    window.addEventListener('orientationchange', this._onWinResize);
    document.addEventListener('visibilitychange', this._onVis);
    if (this.mode === 'webgl' && this.glCanvas) {
      this.glCanvas.addEventListener('webglcontextlost', this._onLost, false);
    }
  };

  // ================= 尺寸与适配（兼容 body.style.zoom，参照 fireworks.js 的 fitCanvas） =================
  VividWall.prototype.resize = function () {
    if (this._destroyed) return;
    this._fit(false);
  };

  VividWall.prototype._fit = function (force) {
    if (this._destroyed) return;
    var z = parseFloat(document.body && document.body.style && document.body.style.zoom) || 1;
    var vv = window.visualViewport;
    var vw = Math.max(1, (vv && vv.width) || window.innerWidth || 1);
    var vh = Math.max(1, (vv && vv.height) || window.innerHeight || 1);
    var w = Math.max(1, vw / z);
    var h = Math.max(1, vh / z);
    var rawDpr = window.devicePixelRatio || 1;
    // DPR 上限：普通屏 1.5，大屏 1.25（控制着色器像素量）
    var bigScreen = Math.max(vw, vh) >= 1900 || (vw * vh) >= 2.2e6;
    var dprCap = bigScreen ? 1.0 : 1.25;
    var dpr = Math.min(rawDpr, dprCap);
    this._vw = vw;
    this._vh = vh;
    this._z = z;
    this._rawDpr = rawDpr;
    if (!force && this._fitW === w && this._fitH === h && this._fitDpr === dpr && this._fitZ === z) return;
    this._fitW = w;
    this._fitH = h;
    this._fitDpr = dpr;
    this._fitZ = z;
    this.w = w;
    this.h = h;
    this._w = w;
    this._h = h;

    var q = this._qSteps[this._qIdx];
    // WebGL 像素预算：真实 GPU 约 230 万像素；软件渲染器大幅降低（LITE 着色器也轻很多），
    // 这样在无 GPU 的环境（测试机 / 远程桌面）也能持续出帧而不是卡死或丢上下文
    var budget = this._lite ? 360000 : 1600000;
    var artBudget = this._lite ? 800000 : 1600000;
    var bw = Math.max(2, Math.round(w * dpr * q));
    var bh = Math.max(2, Math.round(h * dpr * q));
    if (bw * bh > budget) {
      var k = Math.sqrt(budget / (bw * bh));
      bw = Math.max(2, Math.round(bw * k));
      bh = Math.max(2, Math.round(bh * k));
    }
    var glc = this.glCanvas;
    if (glc) {
      if (glc.width !== bw) glc.width = bw;
      if (glc.height !== bh) glc.height = bh;
      glc.style.width = w + 'px';
      glc.style.height = h + 'px';
    }

    var art = this.art;
    if (art) {
      var oq = 0.72 + 0.28 * q;
      var ow = Math.max(2, Math.round(w * dpr * oq));
      var oh = Math.max(2, Math.round(h * dpr * oq));
      if (ow * oh > artBudget) {
        var k2 = Math.sqrt(artBudget / (ow * oh));
        ow = Math.max(2, Math.round(ow * k2));
        oh = Math.max(2, Math.round(oh * k2));
      }
      if (art.width !== ow) art.width = ow;
      if (art.height !== oh) art.height = oh;
      art.style.width = w + 'px';
      art.style.height = h + 'px';
      this._ovScale = ow / w;
    } else {
      this._ovScale = 1;
    }

    this._minWH = Math.min(w, h);
    this._maxWH = Math.max(w, h);
    this._pScale = clamp(this._maxWH / 1600, 0.55, 1.7);
    this._bgGrad = null;

    // 金色巨幅 2027：尺寸随视口变化时才重建精灵
    if (this.ctx2d) {
      var fontPx = Math.max(24, Math.round(Math.min(w * 0.19, h * 0.42) / 2) * 2);
      if (this._yearFontPx !== fontPx) {
        this._yearFontPx = fontPx;
        try {
          this._spr.year = makeYearSprite('2027', fontPx, 1.5);
        } catch (e) { /* ignore */ }
      }
    }
  };

  // 每 ~16 帧自检一次视口 / zoom / DPR，兜底兼容 app.js 的 applyZoom 时序
  VividWall.prototype._checkSize = function () {
    var z = parseFloat(document.body && document.body.style && document.body.style.zoom) || 1;
    var vv = window.visualViewport;
    var vw = (vv && vv.width) || window.innerWidth || 1;
    var vh = (vv && vv.height) || window.innerHeight || 1;
    var dpr = window.devicePixelRatio || 1;
    if (vw !== this._vw || vh !== this._vh || z !== this._z || dpr !== this._rawDpr) this._fit(false);
  };


  // ================= 主循环（单 rAF，页面隐藏时暂停） =================
  VividWall.prototype._start = function () {
    if (this._destroyed || this._paused || this._raf) return;
    if (document.hidden) return;
    this._last = 0;
    this._raf = requestAnimationFrame(this._loop);
  };

  VividWall.prototype._loop = function (now) {
    this._raf = 0;
    if (this._destroyed || this._paused || document.hidden) return;
    // 壁纸限到约 45fps：大幅省 GPU，观感仍然顺滑（时间按真实时钟推进，不会变慢）
    if (this._lastDraw && now - this._lastDraw < 21) {
      this._raf = requestAnimationFrame(this._loop);
      return;
    }
    this._lastDraw = now;
    this._step(now);
    if (this._destroyed || this._paused || document.hidden) return;
    this._raf = requestAnimationFrame(this._loop);
  };

  VividWall.prototype._step = function (now) {
    var dt = 0;
    if (this._last) dt = (now - this._last) / 1000;
    this._last = now;
    if (!(dt >= 0)) dt = 0.016;
    if (dt > 0.25) dt = 0.25; // 切后台回来 / 卡顿后避免时间跳跃
    this._t += dt;
    var tt = this._t + 0.7; // 初始偏移：首帧即处于动画中段，不会静态
    var beat = beatAt(tt, this._bpm);
    var ph = fract(tt * this._bpm / 60);
    if (ph < this._lastPhase) {
      // 每次心跳节拍生成扩散光环，每 4 拍来一个大的
      this._beatCount = (this._beatCount || 0) + 1;
      this._spawnRing((this._beatCount % 4) === 0);
    }
    this._lastPhase = ph;
    if (tt >= this._nextMeteor) {
      this._spawnMeteor();
      this._nextMeteor = tt + rnd(0.8, 1.9);
    }
    this._tick++;
    if ((this._tick & 15) === 0) this._checkSize();

    // 回收过期光环 / 流星（原地倒序删除，避免每帧分配新数组）
    var i;
    for (i = this._rings.length - 1; i >= 0; i--) {
      if (tt - this._rings[i].t0 > 1.7) this._rings.splice(i, 1);
    }
    for (i = this._meteors.length - 1; i >= 0; i--) {
      if (tt - this._meteors[i].t0 > this._meteors[i].life) this._meteors.splice(i, 1);
    }

    if (this.mode === 'webgl') this._drawGL(tt, beat);
    if (this.mode !== 'webgl') this._drawArt(tt, beat);
    this._updatePerf(now);
  };

  VividWall.prototype._spawnRing = function (big) {
    if (this._rings.length > 10) return;
    this._rings.push({ t0: this._t + 0.7, big: !!big });
  };

  VividWall.prototype._spawnMeteor = function () {
    if (this._meteors.length > 8) return;
    this._meteors.push({
      t0: this._t + 0.7,
      x0: rnd(0.50, 1.06),
      y0: rnd(-0.12, 0.16),
      vx: rnd(-0.85, -0.55),
      vy: rnd(0.30, 0.50),
      life: rnd(1.15, 1.55),
      len: rnd(0.14, 0.22),
      a: rnd(0.65, 0.95),
      col: Math.random() < 0.45 ? 'meteorB' : 'meteorA'
    });
  };

  // 帧率统计与自适应降级：一窗 <38fps 就降一档，持续 >55fps 多窗才升回一档
  VividWall.prototype._updatePerf = function (now) {
    this._fpsFrames++;
    if (!this._fpsLast) { this._fpsLast = now; return; }
    var el = now - this._fpsLast;
    if (el < 1200) return;
    var fps = this._fpsFrames * 1000 / el;
    this._fps = fps;
    this._fpsFrames = 0;
    this._fpsLast = now;
    if (this._fpsSkip > 0) { this._fpsSkip--; return; } // 跳过启动初期统计
    if (fps < 38) {
      this._lowStreak++;
      this._highStreak = 0;
    } else if (fps > 55) {
      this._highStreak++;
      this._lowStreak = 0;
    } else {
      this._lowStreak = 0;
      this._highStreak = 0;
    }
    if (this._lowStreak >= 1 && this._qIdx < this._qSteps.length - 1) {
      this._qIdx++;
      this._lowStreak = 0;
      this._highStreak = 0;
      this._fit(true); // 降一档渲染倍率
    } else if (this._highStreak >= 12 && this._qIdx > 0) {
      this._qIdx--;
      this._highStreak = 0;
      this._lowStreak = 0;
      this._fit(true);
    }
  };

  // ================= WebGL 绘制 =================
  VividWall.prototype._drawGL = function (tt, beat) {
    var gl = this._gl;
    if (!gl) return;
    try {
      var bw = gl.drawingBufferWidth || gl.canvas.width;
      var bh = gl.drawingBufferHeight || gl.canvas.height;
      gl.viewport(0, 0, bw, bh);
      gl.useProgram(this._prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, this._buf);
      gl.uniform2f(this._uRes, bw, bh);
      gl.uniform1f(this._uTime, tt);
      gl.uniform1f(this._uBeat, beat);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } catch (e) {
      // 绘制阶段异常（如上下文实际已失效）：静默降级到 2D，绝不抛出
      this.mode = '2d';
      this.fallbackReason = 'gl-draw: ' + (e && e.message ? e.message : e);
      this._gl = null;
      if (this.glCanvas) this._hideCanvas(this.glCanvas);
      this._ensureFallbackSprites();
      this._bgGrad = null;
    }
  };

  // ================= 2D 叠加层 & 回退绘制 =================
  // 以中心为基准绘制精灵（带旋转 / 透明度）；调用前应已设置 globalCompositeOperation
  VividWall.prototype._blit = function (spr, cx, cy, dw, dh, rot, alpha) {
    if (!spr || !spr.canvas || alpha <= 0.002) return;
    var ctx = this.ctx2d;
    ctx.save();
    ctx.globalAlpha = alpha > 1 ? 1 : alpha;
    ctx.translate(cx, cy);
    if (rot) ctx.rotate(rot);
    ctx.drawImage(spr.canvas, -dw * 0.5, -dh * 0.5, dw, dh);
    ctx.restore();
  };

  VividWall.prototype._ensureBgGrad = function () {
    if (this._bgGrad) return;
    var ctx = this.ctx2d;
    if (!ctx) return;
    try {
      var g = ctx.createLinearGradient(0, 0, this.w, this.h);
      g.addColorStop(0.00, '#170048');
      g.addColorStop(0.22, '#3c0a88');
      g.addColorStop(0.46, '#8c0f70');
      g.addColorStop(0.68, '#c4163e');
      g.addColorStop(0.86, '#56081e');
      g.addColorStop(1.00, '#160033');
      this._bgGrad = g;
    } catch (e) {
      this._bgGrad = '#1a0640';
    }
  };

  // 2D 回退的底层：渐变底 + 旋转光扇 + 流动色块 + 星云噪声 + 流体丝带（仍要鲜艳动态）
  VividWall.prototype._drawBackdrop2D = function (tt, beat) {
    var ctx = this.ctx2d;
    var w = this.w, h = this.h, i;
    if (!ctx || !(w > 1 && h > 1)) return;
    var maxWH = this._maxWH;
    this._ensureBgGrad();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = this._bgGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    var halo = this._spr.halo;
    if (halo) this._blit(halo, w * 0.5, h * 0.47, maxWH * 1.9, maxWH * 1.9, tt * 0.10, 0.30 + 0.10 * beat);

    // 流动大色块
    for (i = 0; i < this._blobs.length; i++) {
      var b = this._blobs[i];
      var bspr = this._spr[b.spr];
      if (!bspr) continue;
      var bx = (b.x + b.px * Math.sin(tt * b.fx + b.ph)) * w;
      var by = (b.y + b.py * Math.cos(tt * b.fy + b.ph * 1.3)) * h;
      var bd = maxWH * b.r * 1.15 * (1 + 0.06 * beat);
      this._blit(bspr, bx, by, bd, bd, 0, b.a * (0.82 + 0.20 * Math.sin(tt * 0.62 + b.ph * 0.7)) * (0.86 + 0.24 * beat));
    }
    // 星云噪声层（缓慢旋转 + 呼吸）
    for (i = 0; i < this._nebulae.length; i++) {
      var n = this._nebulae[i];
      var nspr = this._spr[n.spr];
      if (!nspr) continue;
      var nx = (n.x + 0.05 * Math.sin(tt * 0.31 + n.ph)) * w;
      var ny = (n.y + 0.04 * Math.cos(tt * 0.27 + n.ph * 1.4)) * h;
      var nd = maxWH * n.size * 1.05;
      this._blit(nspr, nx, ny, nd, nd, n.rot + tt * n.rs, n.a * (0.78 + 0.22 * Math.sin(tt * 0.5 + n.ph)));
    }
    // 流体丝带
    for (i = 0; i < this._ribbons2d.length; i++) {
      var rb = this._ribbons2d[i];
      var rspr = this._spr[rb.spr];
      if (!rspr) continue;
      var rx = (rb.x + 0.055 * Math.sin(tt * 0.33 + rb.ph)) * w;
      var ry = (rb.y + 0.045 * Math.cos(tt * 0.26 + rb.ph * 1.2)) * h;
      var rdw = maxWH * 0.86 * rb.scale;
      var rdh = rdw * (rspr.h / rspr.w);
      this._blit(rspr, rx, ry, rdw, rdh, rb.rot + 0.14 * Math.sin(tt * 0.21 + rb.ph), rb.a * (0.80 + 0.22 * beat));
    }
  };

  // 2D 叠加层：金环 / 金扇 / 巨幅 2027 / 祥云 / 羊群 / 金粉 / 光斑 / 十字星 / 流星
  VividWall.prototype._drawArt = function (tt, beat) {
    var ctx = this.ctx2d;
    if (!ctx) return;
    var w = this.w, h = this.h, i;
    if (!(w > 1 && h > 1)) return;
    ctx.setTransform(this._ovScale, 0, 0, this._ovScale, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);

    if (this.mode !== 'webgl') this._drawBackdrop2D(tt, beat);

    var S = this._spr;
    var minWH = this._minWH, ps = this._pScale;
    ctx.globalCompositeOperation = 'lighter';

    // 心跳扩散环：与 shader 心跳同拍，中心与 shader 心跳光晕对齐（约屏幕 54% 高度）
    var rcx = w * 0.5, rcy = h * 0.54;
    for (i = 0; i < this._rings.length; i++) {
      var r = this._rings[i];
      if (!S.ring) break;
      var age = tt - r.t0;
      if (age < 0 || age > 1.7) continue;
      var k = age / 1.7;
      var R = minWH * (r.big ? 0.98 : 0.62) * (0.10 + 0.90 * k);
      var ra = Math.pow(1 - k, 1.6) * (r.big ? 0.50 : 0.32) * (0.7 + 0.5 * beat);
      this._blit(S.ring, rcx, rcy, R * 2, R * 2, 0, ra);
    }

    // 旋转金色光扇（背景层，口径大、低透明度，营造放射动势）
    var hcx = w * 0.5, hcy = h * 0.49;
    if (S.halo) {
      var hd = minWH * 1.42 * (1 + 0.025 * beat);
      this._blit(S.halo, hcx, hcy, hd, hd, tt * 0.075, 0.30 + 0.06 * Math.sin(tt * 0.83) + 0.10 * beat);
    }
    if (S.haloInner) {
      var hid = minWH * 0.86 * (1 + 0.02 * beat);
      this._blit(S.haloInner, hcx, hcy, hid, hid, -tt * 0.11, 0.22 + 0.08 * beat);
    }

    // 金色巨幅「2027」：水印式铺在画面中央，随节拍略微放大脉动
    var yr = S.year;
    if (yr && yr.canvas) {
      var ys = 1 + 0.015 * beat;
      var yw = yr.w * ys, yh = yr.h * ys;
      var ycy = hcy + h * 0.004 * Math.sin(tt * 0.9);
      var ya = 0.42 + 0.10 * beat + 0.035 * Math.sin(tt * 1.25);
      this._blit(yr, hcx, ycy, yw, yh, 0, ya);
    }

    // 祥云（上部缓慢漂移）
    if (S.cloud) {
      for (i = 0; i < this._clouds.length; i++) {
        var c = this._clouds[i];
        var cxp = ((((c.x0 + c.sp * tt) % 1.18) + 1.18) % 1.18) - 0.09;
        var cyp = c.y + 0.012 * Math.sin(tt * c.sf + c.ph);
        var cdw = w * c.sc * 1.25;
        var cdh = cdw * (S.cloud.h / S.cloud.w);
        this._blit(S.cloud, cxp * w, cyp * h, cdw, cdh, 0, c.a * (0.85 + 0.20 * Math.sin(tt * c.sf * 1.4 + c.ph)));
      }
    }

    // 金色羊群（两帧奔跑姿态交替 + 上下起伏，位于上部区域）
    for (i = 0; i < this._sheeps.length; i++) {
      var s = this._sheeps[i];
      var pose = (Math.floor(tt * 2.5 + s.ph * 2.7) & 1);
      var sp = pose ? S.sheep1 : S.sheep0;
      if (!sp || !sp.canvas) continue;
      var sx = ((((s.x0 + s.sp * tt + 0.10) % 1.10) + 1.10) % 1.10) - 0.10;
      var sy = s.y + 0.012 * Math.sin(tt * s.bf + s.ph);
      var sdh = s.sc * h * 0.21 * (1 + 0.02 * beat);
      var sdw = sdh * (sp.w / sp.h);
      this._blit(sp, sx * w, sy * h, sdw, sdh, 0.02 * Math.sin(tt * s.bf * 0.8 + s.ph), s.a * (0.82 + 0.22 * Math.sin(tt * 0.95 + s.ph)));
    }

    // 光斑（大而虚的彩色散景）
    for (i = 0; i < this._bokeh.length; i++) {
      var bk = this._bokeh[i];
      var bs = S[bk.spr];
      if (!bs) continue;
      var bxp = fract(bk.x + bk.vx * tt + bk.sw * Math.sin(tt * bk.sf + bk.ph));
      var byp = fract(bk.y + bk.vy * tt);
      var bd2 = minWH * bk.r * 2.6;
      this._blit(bs, bxp * w, byp * h, bd2, bd2, 0, bk.a * (0.7 + 0.3 * Math.sin(tt * bk.tw + bk.ph)) * (0.85 + 0.3 * beat));
    }

    // 金粉 / 彩屑粒子（上升 + 横向摆动 + 闪烁）
    for (i = 0; i < this._dust.length; i++) {
      var p = this._dust[i];
      var ds = S[p.spr];
      if (!ds) continue;
      var px = fract(p.x + p.vx * tt + p.sw * Math.sin(tt * p.sf + p.ph));
      var py = fract(p.y + p.vy * tt);
      var flick = 0.55 + 0.45 * Math.sin(tt * p.tw + p.ph);
      var dd = p.r * 4.2 * ps;
      this._blit(ds, px * w, py * h, dd, dd, 0, p.a * (0.45 + 0.55 * flick) * (0.82 + 0.30 * beat));
    }

    // 四角十字星（闪烁 + 缓慢旋转）
    if (S.glint) {
      for (i = 0; i < this._glints.length; i++) {
        var g = this._glints[i];
        var gt = Math.pow(Math.max(0, 0.5 + 0.5 * Math.sin(tt * g.tw + g.ph)), 3);
        var gd = g.r * 2.6 * ps * (0.75 + 0.35 * gt);
        this._blit(S.glint, g.x * w, g.y * h, gd, gd, g.rot + g.rs * tt, g.a * gt * (0.8 + 0.35 * beat));
      }
    }

    // 流星（斜向划过，头亮尾淡）
    for (i = 0; i < this._meteors.length; i++) {
      var m = this._meteors[i];
      var ms = S[m.col];
      if (!ms) continue;
      var mage = tt - m.t0;
      var mk = mage / m.life;
      if (mk <= 0 || mk >= 1) continue;
      var mxx = (m.x0 + m.vx * mage) * w;
      var myy = (m.y0 + m.vy * mage) * h;
      var mw = (m.len * w) / 0.88;
      var mh = mw * (ms.h / ms.w);
      var mrot = Math.atan2(m.vy * h, m.vx * w);
      var fade = mk < 0.18 ? mk / 0.18 : (1 - mk) / 0.82;
      // 精灵头部位于宽度 0.88 处，相对中心偏移 0.38W
      var ox = mxx - 0.38 * mw * Math.cos(mrot);
      var oy = myy - 0.38 * mw * Math.sin(mrot);
      this._blit(ms, ox, oy, mw, mh, mrot, m.a * clamp(fade, 0, 1));
    }

    ctx.globalAlpha = 1;
  };

  // ================= 控制接口 =================
  VividWall.prototype.pause = function () {
    this._paused = true;
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
  };

  VividWall.prototype.resume = function () {
    if (this._destroyed) return;
    this._paused = false;
    this._last = 0;
    this._start();
  };

  VividWall.prototype.destroy = function () {
    if (this._destroyed) return;
    this._destroyed = true;
    this._paused = true;
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
    if (this._rzTimer) { clearTimeout(this._rzTimer); this._rzTimer = 0; }
    try {
      window.removeEventListener('resize', this._onWinResize);
      if (window.visualViewport) window.visualViewport.removeEventListener('resize', this._onWinResize);
      window.removeEventListener('orientationchange', this._onWinResize);
      document.removeEventListener('visibilitychange', this._onVis);
      if (this.glCanvas) this.glCanvas.removeEventListener('webglcontextlost', this._onLost, false);
    } catch (e) { /* ignore */ }
    try {
      var gl = this._gl;
      if (gl) {
        if (this._buf) gl.deleteBuffer(this._buf);
        if (this._prog) gl.deleteProgram(this._prog);
        var lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      }
    } catch (e) { /* ignore */ }
    this._gl = null;
    this._prog = null;
    this._buf = null;
    try {
      if (this.art && this.art.parentNode) this.art.parentNode.removeChild(this.art);
    } catch (e) { /* ignore */ }
    this.art = null;
    this.ctx2d = null;
    try {
      if (this._ownCanvas) {
        if (this._ownCanvas.parentNode) this._ownCanvas.parentNode.removeChild(this._ownCanvas);
        this._ownCanvas = null;
      }
      if (this._origHiddenByUs && this.origCanvas && this.origCanvas.style) {
        this.origCanvas.style.visibility = this._origVisibility || '';
        this._origHiddenByUs = false;
      }
    } catch (e) { /* ignore */ }
    this._rings.length = 0;
    this._meteors.length = 0;
  };

  // 导出到 window，不覆盖旧 BackgroundFX
  if (typeof window !== 'undefined') window.VividWall = VividWall;
})();
