/* FESTA DE ANIVERSÁRIO · TEODORO
   Raw WebGL1 point sprites + a CPU particle sim. Each particle is one glyph from
   a canvas-built atlas; photos are sampled on a character grid (colour, alpha,
   luminance) and every particle springs toward its cell. No libraries. */
(() => {
'use strict';

const EVENT_UTC = Date.UTC(2027, 0, 2, 16, 0, 0); // 02/01/2027 13:00 America/Sao_Paulo (UTC-3)
const SHARE_TEXT = 'FESTA DE ANIVERSÁRIO · TEODORO\n02/01/2027 · 13:00 · LOTE\nTRAGA SEU COOLER';
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- countdown ---------- */
const pad = (n) => String(n).padStart(2, '0');
function tick() {
  const ms = EVENT_UTC - Date.now();
  if (ms <= 0) { $('countdown').classList.add('over'); return; }
  const s = Math.floor(ms / 1000);
  $('cd-d').textContent = pad(Math.floor(s / 86400));
  $('cd-h').textContent = pad(Math.floor(s / 3600) % 24);
  $('cd-m').textContent = pad(Math.floor(s / 60) % 60);
  $('cd-s').textContent = pad(s % 60);
}
tick(); setInterval(tick, 1000);

/* ---------- controls ---------- */
const toast = (msg) => { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2200); };
$('cal-google').href = 'https://calendar.google.com/calendar/render?action=TEMPLATE'
  + '&text=' + encodeURIComponent('FESTA DE ANIVERSÁRIO · TEODORO')
  + '&dates=20270102T160000Z/20270102T160000Z&location=LOTE&details=' + encodeURIComponent('TRAGA SEU COOLER\n' + location.href.split('#')[0]);
$('btn-cal').addEventListener('click', (e) => {
  e.stopPropagation();
  const m = $('cal-menu'); m.hidden = !m.hidden; $('btn-cal').setAttribute('aria-expanded', String(!m.hidden));
});
document.addEventListener('click', () => { $('cal-menu').hidden = true; $('btn-cal').setAttribute('aria-expanded', 'false'); });
$('btn-share').addEventListener('click', async (e) => {
  e.stopPropagation();
  const url = location.href.split('#')[0];
  if (navigator.share) { try { await navigator.share({ title: 'FESTA DE ANIVERSÁRIO · TEODORO', text: SHARE_TEXT, url }); } catch (_) {} return; }
  try { await navigator.clipboard.writeText(SHARE_TEXT + '\n' + url); toast('LINK COPIADO'); }
  catch (_) { location.href = 'https://wa.me/?text=' + encodeURIComponent(SHARE_TEXT + '\n' + url); }
});
const showInfo = () => { root.classList.add('show'); $('info').classList.add('show'); };
const showControls = () => { $('ctl-row').classList.add('on'); $('btn-skip').classList.add('gone'); };

/* ---------- WebGL ---------- */
const canvas = $('gl');
const glOpts = { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false };
let gl = canvas.getContext('webgl', glOpts) || canvas.getContext('experimental-webgl', glOpts);
// no WebGL (some in-app browsers, old phones): same show, drawn on a 2D canvas with fewer particles
const ctx2 = gl ? null : canvas.getContext('2d');
if (!gl && !ctx2) { root.classList.add('nogl'); showInfo(); showControls(); return; }

const coarse = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
const weak = (navigator.deviceMemory || 4) <= 2 || (navigator.hardwareConcurrency || 4) < 4;
const N = !gl ? (coarse ? 7000 : 11000) : coarse ? (weak ? 18000 : 30000) : 52000;   // photo/text particles (spare ones become dust)
const NC = coarse ? 420 : 800;                        // confetti
const T = N + NC;
let dpr = Math.min(devicePixelRatio || 1, coarse ? 1.75 : 2);

/* glyph atlas */
const RAMP_SRC = ".,:;'-~+=*^<>/\\|()[]{}!?01357aeosxz%#&$@";
const LETTERS = 'TEODR';
const CODE = '{}<>/;=01()[]*+#$';
const CONF = '*+xo';
const ALL = Array.from(new Set((RAMP_SRC + LETTERS + CODE + CONF).split('')));
const AN = 8, CELL = 64;            // 8x8 atlas, 64 cells max
const gi = (ch) => ALL.indexOf(ch);
let RAMP = [];                       // glyph indices sorted by ink coverage
const CODE_I = CODE.split('').map(gi), CONF_I = CONF.split('').map(gi), LET_I = 'TEODORO'.split('').map(gi);
function buildAtlas() {
  const c = document.createElement('canvas'); c.width = c.height = AN * CELL;
  const x = c.getContext('2d');
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff';
  x.font = '600 50px Mono, ui-monospace, Menlo, Consolas, monospace';
  const ink = [];
  ALL.forEach((ch, i) => {
    const cx = (i % AN) * CELL + CELL / 2, cy = Math.floor(i / AN) * CELL + CELL / 2 + 2;
    x.shadowColor = 'rgba(255,255,255,.8)'; x.shadowBlur = 3; x.fillText(ch, cx, cy);
    x.shadowBlur = 0; x.fillText(ch, cx, cy);
    const d = x.getImageData(cx - CELL / 2, cy - 2 - CELL / 2, CELL, CELL).data; let s = 0;
    for (let k = 3; k < d.length; k += 4) s += d[k];
    ink.push(s);
  });
  RAMP = RAMP_SRC.split('').map(gi).sort((a, b) => ink[a] - ink[b]);
  return c;
}

const VS = `
attribute vec3 aPos; attribute vec4 aCol; attribute vec2 aMisc;
uniform mat4 uMV, uP; uniform float uScale, uFocus, uMaxPt;
varying vec4 vCol; varying vec2 vCell; varying float vBlur; varying float vFill;
void main(){
  vec4 mv = uMV * vec4(aPos, 1.0);
  gl_Position = uP * mv;
  float dist = max(-mv.z, 0.1);
  float blur = clamp(abs(dist - uFocus) * 0.045 - 0.05, 0.0, 1.0);
  float sz = abs(aMisc.x) * uScale / dist * (1.0 + blur * 1.8);
  vFill = step(0.0, aMisc.x) * smoothstep(0.35, 0.6, aCol.a); // photo/text cells only, not dust or confetti
  gl_PointSize = clamp(sz, 1.0, uMaxPt);
  vCell = vec2(mod(aMisc.y, 8.0), floor(aMisc.y / 8.0));
  vBlur = blur;
  vCol = aCol;
  vCol.a *= (1.0 - blur * 0.55) * clamp(sz / 2.0, 0.35, 1.0);
}`;
const FS = `
precision mediump float;
uniform sampler2D uAtlas;
varying vec4 vCol; varying vec2 vCell; varying float vBlur; varying float vFill;
void main(){
  vec2 pc = gl_PointCoord;
  float g = texture2D(uAtlas, (vCell + pc) / 8.0).a;
  vec2 q = abs(pc - 0.5); g = max(g, 0.34 * vFill * (1.0 - smoothstep(0.40, 0.5, max(q.x, q.y))));
  float disc = (1.0 - smoothstep(0.12, 0.5, length(pc - 0.5))) * 0.5;
  float a = mix(g, disc, vBlur) * vCol.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vCol.rgb * a, a * 0.82);
}`;

let prog, uni = {}, bufPos, bufCol, bufMisc, tex, maxPt = 64, atlasCanvas = null;
function initGL() {
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.bindAttribLocation(prog, 0, 'aPos'); gl.bindAttribLocation(prog, 1, 'aCol'); gl.bindAttribLocation(prog, 2, 'aMisc');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  ['uMV', 'uP', 'uScale', 'uFocus', 'uMaxPt', 'uAtlas'].forEach((n) => { uni[n] = gl.getUniformLocation(prog, n); });
  maxPt = Math.min(gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] || 64, 128);
  gl.uniform1f(uni.uMaxPt, maxPt);
  const mk = (loc, size, type, norm, data) => {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0); return b;
  };
  bufPos = mk(0, 3, gl.FLOAT, false, P);
  bufCol = mk(1, 4, gl.UNSIGNED_BYTE, true, CB);
  bufMisc = mk(2, 2, gl.FLOAT, false, MISC);
  tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(uni.uAtlas, 0);
  gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 1);
}

/* ---------- particle state ---------- */
const P = new Float32Array(T * 3), V = new Float32Array(T * 3), TG = new Float32Array(N * 3);
const C = new Float32Array(T * 4), TC = new Float32Array(N * 4), CB = new Uint8Array(T * 4);
const MISC = new Float32Array(T * 2), TS = new Float32Array(N), TGL = new Uint8Array(N), DUST = new Uint8Array(N);
const GO = new Float32Array(N), SEED = new Float32Array(T);
let swirl = 0, swirlC = [0, 0];

/* ---------- camera / maths ---------- */
const FOV = 40 * Math.PI / 180, VH = 10, D = (VH / 2) / Math.tan(FOV / 2);
let W = 1, H = 1, aspect = 1, VW = 10;
const cam = { x: 0, y: 0, z: D * 2.2, tx: 0, ty: 0, yaw: 0 }, camGoal = { x: 0, y: 0, z: D, tx: 0, ty: 0 };
const ptr = { x: 0, y: 0, nx: 0, ny: 0, on: false, px: 0, py: 0 };
function perspective(out, f, a, n, fa) { const t = 1 / Math.tan(f / 2); out.fill(0); out[0] = t / a; out[5] = t; out[10] = (fa + n) / (n - fa); out[11] = -1; out[14] = 2 * fa * n / (n - fa); return out; }
const mul = (a, b) => { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let v = 0; for (let k = 0; k < 4; k++) v += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = v; } return o; };
// view · T(c) · Ry(yaw) · Rx(pitch) · T(-c): the scene turns around the look target
function lookAtYaw(out, ex, ey, ez, cx, cy, cz, yaw, pitch) {
  let zx = ex - cx, zy = ey - cy, zz = ez - cz; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
  let xx = zz, xz = -zx; l = Math.hypot(xx, xz) || 1; xx /= l; xz /= l; const xy = 0;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  const view = [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * ex + xy * ey + xz * ez), -(yx * ex + yy * ey + yz * ez), -(zx * ex + zy * ey + zz * ez), 1];
  const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const Ry = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1], Rx = [1, 0, 0, 0, 0, cp, sp, 0, 0, -sp, cp, 0, 0, 0, 0, 1];
  const Tc = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, cx, cy, cz, 1], Tn = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -cx, -cy, -cz, 1];
  out.set(mul(mul(view, Tc), mul(mul(Ry, Rx), Tn)));
  return out;
}
const PM = new Float32Array(16), MV = new Float32Array(16);

/* ---------- assets ---------- */
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = rej; i.src = src; });
const IMG = {};
// face centre in each cut-out (u,v of the cropped image), used to aim the close-ups
const FACE = { t1: [0.33, 0.19], t2: [0.37, 0.37], t3: [0.45, 0.2] };

/* sample a picture on a character grid → cells in world space */
function gridSample(img, cols, rect, opts = {}) {
  const rows = Math.max(1, Math.round(cols * (img.height / img.width)));
  const c = document.createElement('canvas'); c.width = cols; c.height = rows;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, cols, rows);
  const d = x.getImageData(0, 0, cols, rows).data;
  let m = null;
  if (opts.mask) { const mc = document.createElement('canvas'); mc.width = cols; mc.height = rows; const mx = mc.getContext('2d', { willReadFrequently: true }); mx.drawImage(opts.mask, 0, 0, cols, rows); m = mx.getImageData(0, 0, cols, rows).data; }
  const cw = rect.w / cols, ch = rect.h / rows, out = [];
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    const k = (r * cols + q) * 4, a = d[k + 3] / 255;
    if (a < 0.45) continue;
    let R = d[k] / 255, G = d[k + 1] / 255, B = d[k + 2] / 255;
    const lum = 0.299 * R + 0.587 * G + 0.114 * B;
    // lift shadows so dark curls still read on black, keep hue
    R = Math.pow(R, 0.72); G = Math.pow(G, 0.72); B = Math.pow(B, 0.72);
    const u = (q + 0.5) / cols, v = (r + 0.5) / rows;
    const ex = (u - 0.5) * 2, ey = (v - 0.45) * 2;
    const bulge = Math.max(0, 1 - (ex * ex * 0.9 + ey * ey * 0.6));
    out.push({
      x: rect.x - rect.w / 2 + u * rect.w,
      y: rect.y + rect.h / 2 - v * rect.h,
      z: bulge * rect.h * 0.06 + (lum - 0.45) * cw * 2,
      r: R, g: G, b: B, a: 0.82 + 0.18 * a, lum, s: cw, fig: m ? m[k] > 110 : true,
    });
  }
  return out;
}
function fitRect(img, cx, cy, h, maxW) { let w = h * img.width / img.height; if (maxW && w > maxW) { h *= maxW / w; w = maxW; } return { x: cx, y: cy, w, h }; }
// choose a grid so that roughly `budget` cells land inside the picture
function colsFor(img, budget, rect) {
  const probe = gridSample(img, 48, rect).length / (48 * Math.round(48 * img.height / img.width));
  const fill = Math.max(probe, 0.05), ratio = img.height / img.width;
  return Math.max(24, Math.floor(Math.sqrt(budget / (fill * ratio))));
}

function textCells(lines, budget) {
  // lines: [{text, cx, cy, w, weight, color(u,v)->[r,g,b]}]; glyph boxes from real font metrics
  const font = (px) => `800 ${px}px Unb, "Arial Black", Impact, sans-serif`;
  const meas = document.createElement('canvas').getContext('2d'); meas.font = font(200);
  const shapes = lines.map((L) => {
    const m = meas.measureText(L.text);
    const left = m.actualBoundingBoxLeft || 0, tw = (m.actualBoundingBoxRight || m.width) + left;
    const asc = m.actualBoundingBoxAscent || 150, desc = m.actualBoundingBoxDescent || 10;
    const ratio = (asc + desc) / tw;
    return { L, left, tw, asc, ratio, area: L.w * L.w * ratio * L.weight };
  });
  const areaSum = shapes.reduce((s, q) => s + q.area, 0), all = [];
  shapes.forEach(({ L, left, tw, asc, ratio, area }) => {
    const b = budget * area / areaSum;
    const cols = Math.max(40, Math.floor(Math.sqrt(b / (0.5 * ratio))));
    const rows = Math.max(5, Math.round(cols * ratio));
    const k = cols / tw;
    const c = document.createElement('canvas'); c.width = cols; c.height = rows;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.textBaseline = 'alphabetic'; x.textAlign = 'left'; x.font = font(200 * k);
    x.fillText(L.text, left * k, asc * k);
    const d = x.getImageData(0, 0, cols, rows).data;
    const H2 = L.w * ratio, cw = L.w / cols;
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
      const a = d[(r * cols + q) * 4 + 3] / 255; if (a < 0.4) continue;
      const u = (q + 0.5) / cols, v = (r + 0.5) / rows, col = L.color(u, v);
      all.push({ x: L.cx - L.w / 2 + u * L.w, y: L.cy + H2 / 2 - v * H2, z: Math.sin(u * 9 + v * 3) * cw * 1.5, r: col[0], g: col[1], b: col[2], a: 0.72 + 0.28 * a, lum: 0.9, s: cw, letter: LET_I[(q + r) % 7] });
    }
  });
  return all;
}
const mix = (a, b, t) => a + (b - a) * t;
const RED = [1, 0.18, 0.3], BLUE = [0.24, 0.48, 1], WHITE = [0.96, 0.94, 0.9];
const nameColor = (u) => {
  const e = Math.max(0, Math.abs(u - 0.5) * 2 - 0.25) / 0.75;
  const side = u < 0.5 ? RED : BLUE; return [mix(WHITE[0], side[0], e), mix(WHITE[1], side[1], e), mix(WHITE[2], side[2], e)];
};
const kickerColor = () => [0.82, 0.82, 0.86];

/* ---------- layout & phases ---------- */
const portrait = () => aspect < 0.95;
function layout() {
  const L = {};
  if (portrait()) {
    L.fig = (img) => fitRect(img, 0, 0.35, 7.0, VW * 0.94);
        L.title = { kicker: { cx: 0, cy: 1.45, w: VW * 0.84 }, name: { cx: 0, cy: 0.0, w: VW * 0.94 } };
    const gh = Math.min(3.75, VW * 0.8);
    L.final = { trio: [{ key: 't1', x: -VW * 0.235, y: 3.0, h: gh * 0.95 }, { key: 't2', x: VW * 0.22, y: 3.12, h: gh * 0.95 }, { key: 't3', x: -VW * 0.02, y: 2.45, h: gh }],
      kicker: { cx: 0, cy: 0.05, w: VW * 0.8 }, name: { cx: 0, cy: -1.15, w: VW * 0.94 } };
  } else {
    const short = innerHeight < 520;
    L.fig = (img) => fitRect(img, 0, 0.2, 8.0, VW * 0.8);
        const tw = Math.min(VW * 0.82, 13);
    L.title = { kicker: { cx: 0, cy: short ? 2.2 : 1.6, w: tw * 0.72 }, name: { cx: 0, cy: short ? 0.9 : 0.35, w: tw } };
    const nw = Math.min(VW * 0.44, 9.5);
    const gh = short ? 6.4 : 4.9, gx = -VW * 0.24, gy = short ? 0.2 : 1.55;
    L.final = { trio: [{ key: 't1', x: gx - gh * 0.36, y: gy + 0.4, h: gh }, { key: 't2', x: gx + gh * 0.36, y: gy + 0.5, h: gh * 0.95 }, { key: 't3', x: gx, y: gy - 0.35, h: gh }], kicker: { cx: VW * 0.22, cy: short ? 3.0 : 1.9, w: nw * 0.78 }, name: { cx: VW * 0.22, cy: short ? 1.8 : 0.95, w: nw } };
  }
  return L;
}

// Phase list. `at` = seconds on the show clock; built lazily (needs images + layout).
const PH = [
  // opening: code galaxy → all three photos together → collapse into one point → burst into the first photo
  { at: 0.0, style: 'converge', need: [], build: () => galaxy(), cam: { z: 1.15 } },
  { at: 1.3, style: 'spiral', need: ['t1', 't2', 't3'], build: (L) => introTrio(L), cam: { z: 1.0 }, revealIn: 1.0 },
  { at: 4.0, style: 'collapse', need: [], build: () => singularity(), cam: { z: 0.9 } },
  { at: 4.55, style: 'explode', need: ['t1'], build: (L) => figure('t1', L.fig(IMG.t1), 0.9), cam: { z: 1.0 }, closeAt: 1.4, close: 't1', revealIn: 1.1 },
  { at: 7.0, style: 'wave', need: ['t3'], build: (L) => figure('t3', L.fig(IMG.t3), 0.9), cam: { z: 1.0 }, revealIn: 1.0 },
  { at: 9.2, style: 'spiral', need: ['t2'], build: (L) => figure('t2', L.fig(IMG.t2), 0.9), cam: { z: 1.0 }, closeAt: 1.2, close: 't2', revealIn: 1.0 },
  { at: 11.6, style: 'explode', need: [], build: (L) => title(L), cam: { z: 1.0 }, info: 1.0 },
  { at: 14.3, style: 'burst', need: ['t1', 't2', 't3'], build: (L) => finale(L), cam: { z: 1.0 }, final: true },
];

function figure(key, rect, share) { return pack(capCells(gridSample(IMG[key], colsFor(IMG[key], N * share, rect), rect), N * share), { face: faceWorld(key, rect), cx: rect.x, cy: rect.y, rects: [{ key, ...rect }] }); }
function faceWorld(key, rect) { const f = FACE[key]; return [rect.x - rect.w / 2 + f[0] * rect.w, rect.y + rect.h / 2 - f[1] * rect.h]; }
function galaxy() {
  const cells = [], n = N * 0.82, arms = 3, R = Math.min(VW, VH) * 0.46;
  for (let i = 0; i < n; i++) {
    const arm = i % arms, rr = Math.pow(Math.random(), 0.7) * R, a = arm * Math.PI * 2 / arms + rr * 1.5 + (Math.random() - 0.5) * 0.5 / (0.4 + rr);
    const c = arm === 0 ? RED : arm === 1 ? BLUE : WHITE, core = Math.max(0, 1 - rr / (R * 0.25));
    const sp = (0.12 + rr * 0.22) * (Math.random() + Math.random() - 1); // fuller arms
    cells.push({ x: Math.cos(a) * rr + Math.cos(a + 1.57) * sp, y: (Math.sin(a) * rr + Math.sin(a + 1.57) * sp) * 0.62, z: (Math.random() - 0.5) * 0.6, r: mix(c[0], 1, core), g: mix(c[1], 1, core), b: mix(c[2], 1, core), a: 0.55 + 0.45 * core, lum: 0.4 + 0.6 * core, s: 0.07 + core * 0.05, letter: CODE_I[i % CODE_I.length] });
  }
  return pack(cells, { cx: 0, cy: 0 });
}
function introTrio(L) {
  // the same group as the finale, centred on screen and a little larger
  const rs0 = trioRects(L), cy = rs0.reduce((a, r) => a + r.y, 0) / rs0.length, cx = rs0.reduce((a, r) => a + r.x, 0) / rs0.length;
  const k = portrait() ? 1.15 : 1.1, rs = rs0.map((r) => ({ key: r.key, x: (r.x - cx) * k, y: (r.y - cy) * k + 0.3, w: r.w * k, h: r.h * k }));
  const area = rs.reduce((a, r) => a + r.w * r.h, 0);
  const cells = [].concat(...rs.map((r) => { const b = N * 0.85 * r.w * r.h / area; return capCells(gridSample(IMG[r.key], colsFor(IMG[r.key], b, r), r), b); }));
  return pack(cells, { cx: 0, cy: 0.3, rects: rs });
}
function singularity() {
  const cells = [];
  for (let i = 0; i < N * 0.82; i++) { const a = Math.random() * 6.283, r = Math.pow(Math.random(), 3) * 0.35; cells.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, z: 0, r: 1, g: 0.97, b: 0.92, a: 0.9, lum: 1, s: 0.05 }); }
  return pack(cells, { cx: 0, cy: 0 });
}
function kicker(k) {
  if (!portrait()) return [{ text: 'FESTA DE ANIVERSÁRIO', ...k, weight: 0.5, color: kickerColor }];
  const lh = k.w * 0.1; // two short lines read far better than one thin line on a phone
  return [{ text: 'FESTA DE', cx: k.cx, cy: k.cy + lh * 0.62, w: k.w * 0.55, weight: 0.45, color: kickerColor },
    { text: 'ANIVERSÁRIO', cx: k.cx, cy: k.cy - lh * 0.62, w: k.w * 0.8, weight: 0.55, color: kickerColor }];
}
function title(L) {
  const cells = textCells([
    ...kicker(L.title.kicker),
    { text: 'TEODORO', ...L.title.name, weight: 1.6, color: nameColor },
  ], N * 0.88);
  return pack(capCells(cells, N * 0.9), { cx: 0, cy: L.title.name.cy });
}
function trioRects(L) { return L.final.trio.map((p) => ({ key: p.key, ...fitRect(IMG[p.key], p.x, p.y, p.h) })); }
function finale(L) {
  const rs = trioRects(L), area = rs.reduce((a, r) => a + r.w * r.h, 0);
  const fig = [].concat(...rs.map((r) => { const b = N * 0.52 * r.w * r.h / area; return capCells(gridSample(IMG[r.key], colsFor(IMG[r.key], b, r), r), b); }));
  const txt = capCells(textCells([
    ...kicker(L.final.kicker),
    { text: 'TEODORO', ...L.final.name, weight: 1.6, color: nameColor },
  ], N * 0.34), N * 0.36);
  // text first and in fixed order, so the name holds still while the photo morphs between cycles
  return pack(txt.concat(shuffle(fig)), { cx: L.final.name.cx, cy: L.final.name.cy, keepOrder: true, figFrom: txt.length, figTo: txt.length + fig.length, rects: rs });
}
function capCells(cells, max) {
  if (cells.length <= max) return cells;
  // deterministic thinning: same input → same subset (keeps the name stable between cycles)
  const out = [], step = cells.length / max; for (let f = 0; f < cells.length && out.length < max; f += step) out.push(cells[f | 0]); return out;
}
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
const hash = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
/* turn cells into full-length target arrays; spare particles become drifting dust */
function pack(cells, meta) {
  const t = { x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N), c: new Float32Array(N * 4), s: new Float32Array(N), g: new Uint8Array(N), dust: new Uint8Array(N), ...meta };
  const order = meta.keepOrder ? cells.map((_, i) => i) : shuffle(cells.map((_, i) => i));
  let minX = 1e9, maxX = -1e9;
  for (let i = 0; i < N; i++) {
    const cell = i < cells.length ? cells[order[i]] : null;
    if (cell) {
      t.x[i] = cell.x; t.y[i] = cell.y; t.z[i] = cell.z;
      t.c[i * 4] = cell.r; t.c[i * 4 + 1] = cell.g; t.c[i * 4 + 2] = cell.b; t.c[i * 4 + 3] = cell.a;
      t.s[i] = cell.s * (1.28 + Math.random() * 0.12);
      const ri = Math.min(RAMP.length - 1, Math.max(0, Math.floor((0.3 + 0.7 * cell.lum) * RAMP.length + (Math.random() - 0.5) * 3)));
      t.g[i] = cell.letter !== undefined ? cell.letter : RAMP[ri];
      minX = Math.min(minX, cell.x); maxX = Math.max(maxX, cell.x);
    } else {
      // dust: a deep, sparse field of dim characters (the "snow" of the reference)
      // fixed per particle, so dust stays put when a phase changes
      const zz = -14 + hash(i + 0.1) * 16, spread = 1 + (D - zz) / D;
      t.x[i] = (hash(i + 0.2) - 0.5) * VW * 1.25 * spread; t.y[i] = (hash(i + 0.3) - 0.5) * VH * 1.2 * spread; t.z[i] = zz;
      const w = 0.55 + hash(i + 0.4) * 0.4; t.c[i * 4] = w; t.c[i * 4 + 1] = w; t.c[i * 4 + 2] = w + 0.08; t.c[i * 4 + 3] = 0.08 + hash(i + 0.5) * 0.22;
      t.s[i] = 0.05 + hash(i + 0.6) * 0.07; t.g[i] = RAMP[(hash(i + 0.7) * 10) | 0]; t.dust[i] = 1;
    }
  }
  t.minX = minX; t.maxX = maxX; return t;
}

/* ---------- show state ---------- */
let lag = 0, clock = 0, phase = -1, built = {}, revealAt = Infinity, infoAt = Infinity, burstAt = -1, closeAt = Infinity, closeKey = null, running = true, curT = null, lastFace = null;

function scatter() {
  for (let i = 0; i < T; i++) {
    const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = 6 + Math.random() * 16;
    const s = Math.sqrt(1 - u * u);
    P[i * 3] = Math.cos(th) * s * r; P[i * 3 + 1] = Math.sin(th) * s * r * 0.8; P[i * 3 + 2] = u * r - 4;
    V[i * 3] = V[i * 3 + 1] = V[i * 3 + 2] = 0;
    C[i * 4] = C[i * 4 + 1] = C[i * 4 + 2] = 0.85; C[i * 4 + 3] = i < N ? 0.25 : 0;
    MISC[i * 2] = 0.08; MISC[i * 2 + 1] = CODE_I[(Math.random() * CODE_I.length) | 0];
    SEED[i] = Math.random() * 100;
    if (i < N) GO[i] = 1e9;
  }
}

function getTargets(idx) {
  if (built[idx]) return built[idx];
  const ph = PH[idx];
  if (!ph.need.every((k) => IMG[k])) return null;
  built[idx] = ph.build(layout());
  return built[idx];
}

function enterPhase(idx, styleOverride) {
  const t = getTargets(idx); if (!t) return false;
  if (ovOn && curT) { for (let i = 0; i < N; i++) if (!DUST[i]) C[i * 4 + 3] = curT.c[i * 4 + 3]; ovOn = false; }
  phase = idx; curT = t;
  const ph = PH[idx], style = styleOverride || ph.style, now = clock;
  ovSet(t.rects || []); $('trio').classList.toggle('final', !!ph.final);
  revealAt = t.rects ? now + (style === 'instant' ? 0 : ph.final ? (style === 'burst' ? 1.5 : 0.6) : ph.revealIn) : Infinity;
  TG.set(interleave(t)); TC.set(t.c); TS.set(t.s); TGL.set(t.g); DUST.set(t.dust);
  swirl = 0; swirlC = [t.cx || 0, t.cy || 0];
  const span = Math.max(0.001, t.maxX - t.minX);
  for (let i = 0; i < N; i++) {
    const i3 = i * 3, tx = TG[i3], ty = TG[i3 + 1], r = Math.random();
    let d = 0;
    switch (style) {
      case 'converge': d = 0.02 + r * 0.45; break;
      case 'wave': d = 0.03 + ((tx - t.minX) / span) * 0.5 + r * 0.08; { V[i3 + 2] += 2 + r * 3; } break;
      case 'collapse': d = Math.random() * 0.15; swirl = 4.5; break;
      case 'spiral': { const rr = Math.hypot(tx - swirlC[0], ty - swirlC[1]); d = 0.06 + Math.min(1, rr / 4) * 0.4 + r * 0.06; swirl = 3.6; } break;
      case 'explode': { const dx = P[i3] - swirlC[0], dy = P[i3 + 1] - swirlC[1], l = Math.hypot(dx, dy) || 1, k = 2 + r * 7; V[i3] += dx / l * k; V[i3 + 1] += dy / l * k; V[i3 + 2] += (r - 0.3) * 9; d = 0.15 + Math.random() * 0.35; swirl = 1.4; } break;
      case 'burst': { const dx = P[i3] - swirlC[0], dy = P[i3 + 1] - swirlC[1], l = Math.hypot(dx, dy) || 1, k = 1 + r * 4; V[i3] += dx / l * k; V[i3 + 1] += dy / l * k; V[i3 + 2] += r * 6; d = 0.15 + Math.random() * 0.5; } break;
      case 'instant': d = 0; P[i3] = tx; P[i3 + 1] = TG[i3 + 1]; P[i3 + 2] = TG[i3 + 2]; V[i3] = V[i3 + 1] = V[i3 + 2] = 0; C.set(TC.subarray(i * 4, i * 4 + 4), i * 4); MISC[i * 2] = TS[i]; MISC[i * 2 + 1] = TGL[i]; break;
      default: d = r * 0.4; // morph
    }
    GO[i] = now + d;
  }
  // camera
  camGoal.z = D * (ph.cam.z || 1); camGoal.tx = 0; camGoal.ty = 0; camGoal.x = 0; camGoal.y = 0;
  closeAt = ph.closeAt != null && style !== 'instant' ? now + ph.closeAt : Infinity; lastFace = t.face || null;
  if (ph.info != null) infoAt = now + ph.info;
  if (ph.final) {
    infoAt = Math.min(infoAt, now + 0.2); showControls();
    if (style === 'burst') burstAt = now + 0.35;
  }
  return true;
}
function interleave(t) { const a = new Float32Array(N * 3); for (let i = 0; i < N; i++) { a[i * 3] = t.x[i]; a[i * 3 + 1] = t.y[i]; a[i * 3 + 2] = t.z[i]; } return a; }

/* HTML photo overlays that follow the camera, so the sharp photo sits exactly on its particles */
const OV = {}; let ovRects = [], ovOn = false;
function ovSet(rects) {
  ovRects = rects; const kRef = innerHeight / VH;
  ['t1', 't2', 't3'].forEach((k) => { OV[k] = OV[k] || $('ph-' + k); OV[k].classList.remove('on'); });
  rects.forEach((r) => { const st = OV[r.key].style; st.width = (r.w * kRef) + 'px'; st.zIndex = r.key === 't3' ? 3 : 1; });
  if (rects.length) { const cx = rects.reduce((a, r) => a + r.x, 0) / rects.length, cy = rects.reduce((a, r) => a + r.y, 0) / rects.length;
    $('trio').style.setProperty('--gx', (50 + cx * kRef / innerWidth * 100).toFixed(1) + '%'); $('trio').style.setProperty('--gy', (50 - cy * 10).toFixed(1) + '%'); }
}
function ovPlace() {
  if (!ovRects.length) return;
  const f = innerHeight / (2 * Math.tan(FOV / 2)), kRef = innerHeight / VH, m = MV;
  for (const r of ovRects) {
    const vz = m[2] * r.x + m[6] * r.y + m[14]; if (vz > -0.2) continue;
    const k = f / -vz, sx = innerWidth / 2 + (m[0] * r.x + m[4] * r.y + m[12]) * k, sy = innerHeight / 2 - (m[1] * r.x + m[5] * r.y + m[13]) * k;
    OV[r.key].style.transform = `translate3d(${(sx - r.w * k / 2).toFixed(1)}px,${(sy - r.h * k / 2).toFixed(1)}px,0) scale(${(k / kRef).toFixed(4)})`;
  }
}
function reveal() {
  ovRects.forEach((r) => OV[r.key].classList.add('on')); ovOn = true; $('trio').classList.toggle('lit', phase === PH.length - 1);
  // the character figure dissolves under the sharp photo; the name (final) stays in particles
  const from = curT.figFrom || 0, to = curT.figTo || N;
  for (let i = from; i < to; i++) if (!DUST[i]) TC[i * 4 + 3] = 0;
}

function burst() {
  const cx = curT.cx || 0, cy = curT.cy || 0;
  const pal = [RED, BLUE, WHITE, [1, 0.8, 0.35]];
  for (let i = N; i < T; i++) {
    const i3 = i * 3, i4 = i * 4, a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 9;
    P[i3] = cx + (Math.random() - 0.5) * 2; P[i3 + 1] = cy + (Math.random() - 0.5); P[i3 + 2] = Math.random() * 2;
    V[i3] = Math.cos(a) * sp; V[i3 + 1] = Math.abs(Math.sin(a)) * sp * 1.1 + 2; V[i3 + 2] = (Math.random() - 0.3) * 8;
    const c = pal[(Math.random() * pal.length) | 0]; C[i4] = c[0]; C[i4 + 1] = c[1]; C[i4 + 2] = c[2]; C[i4 + 3] = 0.95;
    MISC[i * 2] = -(0.1 + Math.random() * 0.14); // negative = no cell fill MISC[i * 2 + 1] = CONF_I[(Math.random() * CONF_I.length) | 0];
  }
}

/* ---------- simulation ---------- */
function step(dt) {
  const now = clock, ptrOn = ptr.on, prx = ptr.px, pry = ptr.py;
  const sw = swirl, scx = swirlC[0], scy = swirlC[1];
  const lerpC = 1 - Math.exp(-dt * 6);
  for (let i = 0; i < N; i++) {
    const i3 = i * 3, i4 = i * 4, age = now - GO[i], s = SEED[i];
    let px = P[i3], py = P[i3 + 1], pz = P[i3 + 2];
    const dx = TG[i3] - px, dy = TG[i3 + 1] - py, dz = TG[i3 + 2] - pz;
    const far = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
    const settle = age < 0 ? 0 : (age > 0.5 ? 1 : (age / 0.5) * (age / 0.5));
    const amp = DUST[i] ? 0.35 : (age < 0 ? 2.2 : 0.012 + 2.0 * Math.max(0, 1 - age / 0.55));
    let ax = Math.sin(py * 1.3 + now * 0.7 + s) * amp;
    let ay = Math.sin(pz * 1.1 - now * 0.6 + s * 1.3) * amp;
    let az = Math.sin(px * 1.2 + now * 0.5 + s * 0.7) * amp;
    if (settle > 0) { const k = 85 * settle; ax += dx * k; ay += dy * k; az += dz * k; }
    if (sw > 0 && age < 0.9) { const f = sw * (age < 0 ? 1 : 1 - age / 0.9), ox = px - scx, oy = py - scy; ax += -oy * f; ay += ox * f; }
    if (ptrOn) {
      const qx = px - prx, qy = py - pry, d2 = qx * qx + qy * qy;
      if (d2 < 1.6) { const d = Math.sqrt(d2) || 0.01, f = (1 - d / 1.265) * 70; ax += qx / d * f; ay += qy / d * f; az += f * 0.35; }
    }
    const damp = Math.exp(-dt * (settle > 0 ? 8 + 9 * settle : 1.1));
    let vx = (V[i3] + ax * dt) * damp, vy = (V[i3 + 1] + ay * dt) * damp, vz = (V[i3 + 2] + az * dt) * damp;
    V[i3] = vx; V[i3 + 1] = vy; V[i3 + 2] = vz;
    P[i3] = px + vx * dt; P[i3 + 1] = py + vy * dt; P[i3 + 2] = pz + vz * dt;
    // colour / size / glyph
    if (age >= 0) {
      C[i4] += (TC[i4] - C[i4]) * lerpC; C[i4 + 1] += (TC[i4 + 1] - C[i4 + 1]) * lerpC;
      C[i4 + 2] += (TC[i4 + 2] - C[i4 + 2]) * lerpC; C[i4 + 3] += (TC[i4 + 3] - C[i4 + 3]) * lerpC;
      MISC[i * 2] += (TS[i] - MISC[i * 2]) * lerpC;
    }
    if (far > 0.35 && !DUST[i]) { if (Math.random() < 0.12) MISC[i * 2 + 1] = CODE_I[(Math.random() * CODE_I.length) | 0]; }
    else if (Math.random() < 0.0006) MISC[i * 2 + 1] = RAMP[Math.max(0, Math.min(RAMP.length - 1, RAMP.indexOf(TGL[i]) + ((Math.random() * 3) | 0) - 1))];
    else if (MISC[i * 2 + 1] !== TGL[i] && Math.random() < 0.2) MISC[i * 2 + 1] = TGL[i];
  }
  // confetti: fall slowly, sway, wrap around → keeps drifting forever
  if (burstAt >= 0) {
    for (let i = N; i < T; i++) {
      const i3 = i * 3, s = SEED[i];
      V[i3 + 1] -= 3.2 * dt; V[i3] += Math.sin(now * 1.3 + s) * 1.2 * dt;
      const k = Math.exp(-dt * 1.6); V[i3] *= k; V[i3 + 1] *= k; V[i3 + 2] *= k;
      if (V[i3 + 1] < -0.7) V[i3 + 1] = -0.7 - Math.sin(s) * 0.15;
      P[i3] += V[i3] * dt; P[i3 + 1] += V[i3 + 1] * dt; P[i3 + 2] += V[i3 + 2] * dt;
      if (P[i3 + 1] < -VH * 0.75) { P[i3 + 1] = VH * 0.75; P[i3] = (Math.random() - 0.5) * VW * 1.3; P[i3 + 2] = -3 + Math.random() * 5; C[i * 4 + 3] = 0.55; }
    }
  }
  if (!ctx2) for (let i = 0; i < T * 4; i++) CB[i] = Math.min(255, C[i] * 255) | 0;
}

/* ---------- frame ---------- */
let last = 0, frames = 0, slowAcc = 0;
let img2 = null, MASKS = null; const MS = [2, 3, 4, 6, 8, 11, 15, 20];
function init2d() {
  // tiny alpha stamps of every glyph at a few pixel sizes
  MASKS = MS.map((sz) => ALL.map((_, gidx) => {
    const c = document.createElement('canvas'); c.width = c.height = sz; const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(atlasCanvas, (gidx % AN) * CELL, Math.floor(gidx / AN) * CELL, CELL, CELL, 0, 0, sz, sz);
    const d = x.getImageData(0, 0, sz, sz).data, m = new Uint8Array(sz * sz); for (let k = 0; k < m.length; k++) m[k] = d[k * 4 + 3]; return m;
  }));
}
const fillOf = (m) => m.map((v) => Math.max(v, 86));
let MASKF = null;
function draw2d() {
  MASKF = MASKF || MASKS.map((set) => set.map(fillOf));
  const d = img2.data, w = img2.width, h = img2.height, f = h / (2 * Math.tan(FOV / 2)), m = MV;
  new Uint32Array(d.buffer).fill(0xff000000);
  for (let i = 0; i < T; i++) {
    const a = C[i * 4 + 3]; if (a < 0.02) continue;
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    const vz = m[2] * x + m[6] * y + m[10] * z + m[14]; if (vz > -0.2) continue;
    const inv = f / -vz, sx = w / 2 + (m[0] * x + m[4] * y + m[8] * z + m[12]) * inv, sy = h / 2 - (m[1] * x + m[5] * y + m[9] * z + m[13]) * inv;
    const raw = MISC[i * 2], sz = Math.abs(raw) * inv; let mi = 0; while (mi < MS.length - 1 && MS[mi + 1] <= sz) mi++;
    const S = MS[mi], x0 = (sx - S / 2) | 0, y0 = (sy - S / 2) | 0; if (x0 < 0 || y0 < 0 || x0 + S >= w || y0 + S >= h) continue;
    const blur = Math.min(1, Math.max(0, Math.abs(-vz - cam.z) * 0.045 - 0.05)), k = a * (1 - blur * 0.55) / 255;
    const r = C[i * 4] * 255 * k, g = C[i * 4 + 1] * 255 * k, b = C[i * 4 + 2] * 255 * k, mask = (raw > 0 && a > 0.5 ? MASKF : MASKS)[mi][MISC[i * 2 + 1] | 0];
    for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) { const mv = mask[yy * S + xx]; if (!mv) continue; const o = ((y0 + yy) * w + x0 + xx) * 4; d[o] += r * mv; d[o + 1] += g * mv; d[o + 2] += b * mv; }
  }
  ctx2.putImageData(img2, 0, 0);
}
function resize() {
  if (ctx2) { canvas.width = innerWidth; canvas.height = innerHeight; aspect = innerWidth / innerHeight; VW = VH * aspect; img2 = ctx2.createImageData(innerWidth, innerHeight); return; }
  const w = innerWidth, h = innerHeight;
  W = Math.max(1, Math.round(w * dpr)); H = Math.max(1, Math.round(h * dpr));
  canvas.width = W; canvas.height = H; aspect = w / h; VW = VH * aspect;
  gl.viewport(0, 0, W, H);
  perspective(PM, FOV, aspect, 0.1, 80);
  gl.uniformMatrix4fv(uni.uP, false, PM);
  gl.uniform1f(uni.uScale, H / (2 * Math.tan(FOV / 2)));
}
let resizeT = 0;
addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    const oldAspect = aspect; resize();
    if (Math.abs(oldAspect - aspect) < 0.02) return;
    built = {}; // layouts depend on aspect
    if (phase >= 0) enterPhase(phase, 'morph');
  }, 180);
});

function frame(ts) {
  if (!running) return;
  requestAnimationFrame(frame);
  const t = ts / 1000; let dt = last ? t - last : 1 / 60; last = t; dt = Math.min(dt, 1 / 30);
  // adapt resolution if the device struggles
  frames++; slowAcc += dt;
  if (frames === 90) { const avg = slowAcc / 90; if (!ctx2 && avg > 0.026 && dpr > 1) { dpr = Math.max(1, dpr * 0.7); resize(); } frames = 0; slowAcc = 0; }

  clock += dt;
  // advance the show
  const nextIdx = phase + 1;
  if (nextIdx < PH.length && clock - lag >= PH[nextIdx].at && !enterPhase(nextIdx)) lag += dt; // asset still loading: hold the timeline
  if (clock >= infoAt) { showInfo(); infoAt = Infinity; }
  if (burstAt >= 0 && clock >= burstAt && burstAt < 1e8) { burst(); burstAt = 1e9; }
  if (clock >= revealAt) { revealAt = Infinity; reveal(); }
  if (clock >= closeAt && lastFace) { camGoal.tx = lastFace[0]; camGoal.ty = lastFace[1] - 0.15; camGoal.x = lastFace[0]; camGoal.y = lastFace[1]; camGoal.z = D * 0.58; closeAt = Infinity; }

  step(dt);

  // camera: ease toward goal, plus pointer parallax and a slow breathing orbit
  const e = 1 - Math.exp(-dt * 2.2);
  cam.x += (camGoal.x - cam.x) * e; cam.y += (camGoal.y - cam.y) * e; cam.z += (camGoal.z - cam.z) * e;
  cam.tx += (camGoal.tx - cam.tx) * e; cam.ty += (camGoal.ty - cam.ty) * e;
  ptr.x += (ptr.nx - ptr.x) * (1 - Math.exp(-dt * 3)); ptr.y += (ptr.ny - ptr.y) * (1 - Math.exp(-dt * 3));
  const amb = reduceMotion ? 0 : phase === PH.length - 1 ? 0.2 : 1;
  const yaw = (Math.sin(clock * 0.21) * 0.16 * amb) + ptr.x * 0.28;
  const pitch = (Math.sin(clock * 0.17) * 0.05 * amb) - ptr.y * 0.16;
  lookAtYaw(MV, cam.x, cam.y, cam.z, cam.tx, cam.ty, 0, yaw, pitch);
  ovPlace();
  if (ctx2) { draw2d(); return; }
  gl.uniformMatrix4fv(uni.uMV, false, MV);
  gl.uniform1f(uni.uFocus, cam.z);

  gl.bindBuffer(gl.ARRAY_BUFFER, bufPos); gl.bufferSubData(gl.ARRAY_BUFFER, 0, P);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufCol); gl.bufferSubData(gl.ARRAY_BUFFER, 0, CB);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufMisc); gl.bufferSubData(gl.ARRAY_BUFFER, 0, MISC);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.POINTS, 0, T);
}

/* ---------- input ---------- */
function setPtr(e) {
  const nx = (e.clientX / innerWidth) * 2 - 1, ny = -((e.clientY / innerHeight) * 2 - 1);
  ptr.nx = nx; ptr.ny = ny;
  const dist = Math.max(1, cam.z), hh = dist * Math.tan(FOV / 2);
  ptr.px = cam.tx + nx * hh * aspect; ptr.py = cam.ty + ny * hh; ptr.on = true;
}
addEventListener('pointermove', setPtr, { passive: true });
addEventListener('pointerdown', setPtr, { passive: true });
addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') { ptr.on = false; ptr.nx = ptr.ny = 0; } }, { passive: true });
addEventListener('pointercancel', () => { ptr.on = false; ptr.nx = ptr.ny = 0; }, { passive: true });
document.addEventListener('pointerleave', () => { ptr.on = false; ptr.nx = ptr.ny = 0; });

function skipToEnd() {
  if (phase === PH.length - 1) return;
  const idx = PH.length - 1;
  if (!getTargets(idx)) return; // assets not ready yet; the button just waits
  enterPhase(idx, reduceMotion ? 'instant' : undefined); showInfo();
}
$('btn-skip').addEventListener('click', (e) => { e.stopPropagation(); skipToEnd(); });
$('btn-replay').addEventListener('click', (e) => {
  e.stopPropagation(); lag = 0; phase = -1; GO.fill(1e9); clock = 0; burstAt = -1; infoAt = Infinity; closeAt = Infinity; revealAt = Infinity; ovSet([]); ovOn = false;
  $('info').classList.remove('show'); root.classList.remove('show'); $('ctl-row').classList.remove('on'); $('btn-skip').classList.remove('gone');
  cam.z = D * 2.2; cam.x = cam.y = cam.tx = cam.ty = 0; built = {}; scatter();
});

/* ---------- context loss ---------- */
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); running = false; }, false);
canvas.addEventListener('webglcontextrestored', () => { initGL(); resize(); running = true; last = 0; requestAnimationFrame(frame); }, false);

window.__dbg = () => ({ clock, phase, dpr, N });

/* ---------- boot ---------- */
(async () => {
  try { await Promise.race([Promise.all([document.fonts.load('600 50px Mono'), document.fonts.load('800 100px Unb')]), new Promise((r) => setTimeout(r, 1500))]); } catch (_) {}
  atlasCanvas = buildAtlas();
  scatter();
  try { if (ctx2) init2d(); else initGL(); } catch (err) { console.error(err); root.classList.add('nogl'); showInfo(); showControls(); return; }
  resize();
  const files = { t1: 'assets/img/t1.webp', t3: 'assets/img/t3.webp', t2: 'assets/img/t2.webp' };
  for (const [k, src] of Object.entries(files)) loadImg(src).then((img) => { IMG[k] = img; }).catch(() => {});
  if (reduceMotion) {
    // no cinematic sequence: wait for the final assets, then show the composition still
    const wait = () => (getTargets(PH.length - 1) ? (enterPhase(PH.length - 1, 'instant'), showInfo()) : setTimeout(wait, 100));
    phase = PH.length - 2; wait();
  }
  requestAnimationFrame(frame);
  // safety net: if something stalls, the event info still appears
  setTimeout(() => { if (!root.classList.contains('show') && clock < 1) { showInfo(); showControls(); } }, 9000);
})();
})();
