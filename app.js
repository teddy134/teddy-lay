(() => {
'use strict';

/* ================= helpers ================= */

const TAU = Math.PI * 2;
const r1 = n => Math.round(n * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const P = p => `${r1(p[0])},${r1(p[1])}`;

// Small seeded PRNG so a variation stays put while its colours are tweaked.
function mulberry32(a) {
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgbToHex = c => '#' + c.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(A.map((v, i) => v + (B[i] - v) * clamp(t, 0, 1)));
};
function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return rgbToHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}

// Catmull-Rom spline through pts as cubic Béziers. Returns "x,y C…" (no leading M).
function curve(pts, closed, t = 1 / 6) {
  const n = pts.length;
  const at = i => (closed ? pts[((i % n) + n) % n] : pts[clamp(i, 0, n - 1)]);
  let d = P(pts[0]);
  for (let i = 0, segs = closed ? n : n - 1; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    d += ` C${P([p1[0] + (p2[0] - p0[0]) * t, p1[1] + (p2[1] - p0[1]) * t])}`
       + ` ${P([p2[0] - (p3[0] - p1[0]) * t, p2[1] - (p3[1] - p1[1]) * t])} ${P(p2)}`;
  }
  return d;
}

function blobPath(rng, cx, cy, r, k, contrast) {
  const pts = [];
  for (let i = 0; i < k; i++) {
    const a = ((i + (rng() - 0.5) * 0.5) / k) * TAU;
    const rad = r * (1 - contrast * 0.65 * rng());
    pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
  }
  // Handle length that makes an undistorted k-gon come out circular.
  const t = ((4 / 3) * Math.tan(Math.PI / (2 * k))) / (2 * Math.sin(TAU / k));
  return `M${curve(pts, true, t)}Z`;
}

/* ================= control definitions ================= */

const color = (key, label, def) => ({ type: 'color', key, label, def });
const range = (key, label, min, max, def, unit = '') => ({ type: 'range', key, label, min, max, def, unit });
const select = (key, label, options, def) => ({ type: 'select', key, label, options, def });

const SIDES = [['bottom', 'Bottom'], ['top', 'Top'], ['left', 'Left'], ['right', 'Right']];

/* ================= generators ================= */

function edgeLayers(style) {
  return (p, { W, H, rng }) => {
    const horiz = p.side === 'bottom' || p.side === 'top';
    const L = horiz ? W : H, D = horiz ? H : W;
    // u runs along the chosen edge, v is the distance away from it.
    const map = {
      bottom: (u, v) => [u, D - v],
      top: (u, v) => [u, v],
      left: (u, v) => [v, u],
      right: (u, v) => [D - v, u],
    }[p.side];
    const n = p.layers, k = p.complexity;
    const cover = (D * p.coverage) / 100;
    const amp = D * 0.14 * (p.contrast / 100);
    let out = '';
    for (let i = 0; i < n; i++) {
      const base = cover * (1 - (i + 0.5) / n);
      const level = () => clamp(base + (rng() * 2 - 1) * amp, 2, D);
      const us = [0];
      for (let j = 1; j < k; j++) us.push((L * (j + (rng() - 0.5) * 0.6)) / k);
      us.push(L);
      let d = `M${P(map(0, 0))} L`;
      if (style === 'steps') {
        const vs = Array.from({ length: k }, level);
        const pts = [];
        for (let j = 0; j < k; j++) pts.push(map(us[j], vs[j]), map(us[j + 1], vs[j]));
        d += pts.map(P).join(' L');
      } else {
        const pts = us.map(u => map(u, level()));
        d += style === 'smooth' ? curve(pts, false) : pts.map(P).join(' L');
      }
      d += ` L${P(map(L, 0))}Z`;
      out += `<path d="${d}" fill="${mix(p.from, p.to, n > 1 ? i / (n - 1) : 0)}"/>`;
    }
    return out;
  };
}

const edgeControls = complexity => [
  color('bg', 'Background', '#101935'),
  color('from', 'First colour', '#f4a259'),
  color('to', 'Last colour', '#bc4b51'),
  range('layers', 'Layers', 1, 10, 4),
  range('complexity', 'Complexity', 2, 24, complexity),
  range('contrast', 'Contrast', 0, 100, 50, '%'),
  range('coverage', 'Coverage', 10, 100, 55, '%'),
  select('side', 'Anchor', SIDES, 'bottom'),
];

function scatter(polygons) {
  return (p, { W, H, rng }) => {
    const m = Math.min(W, H);
    const lo = Math.min(p.min, p.max), hi = Math.max(p.min, p.max);
    const placed = [];
    let out = '';
    for (let i = 0; i < p.count; i++) {
      const r = (m * (lo + rng() * (hi - lo))) / 200;
      let x, y;
      // A few attempts at a free spot keeps the layout airy without ever stalling.
      for (let tries = 0; tries < 25; tries++) {
        x = rng() * W; y = rng() * H;
        if (!placed.some(q => Math.hypot(q[0] - x, q[1] - y) < q[2] + r + m * 0.01)) break;
      }
      placed.push([x, y, r]);
      const c = mix(p.from, p.to, rng());
      const paint = p.style === 'outline'
        ? `fill="none" stroke="${c}" stroke-width="${r1(Math.max(1, m * 0.006))}"`
        : `fill="${c}"`;
      if (polygons) {
        const rot = rng() * TAU;
        const pts = Array.from({ length: p.sides }, (_, j) => {
          const a = rot + (j / p.sides) * TAU;
          return P([x + Math.cos(a) * r, y + Math.sin(a) * r]);
        });
        out += `<polygon points="${pts.join(' ')}" ${paint}/>`;
      } else {
        out += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" ${paint}/>`;
      }
    }
    return `<g opacity="${p.opacity / 100}">${out}</g>`;
  };
}

const scatterControls = extra => [
  color('bg', 'Background', '#14213d'),
  color('from', 'First colour', '#fca311'),
  color('to', 'Second colour', '#e5e5e5'),
  range('count', 'Count', 1, 120, 28),
  ...extra,
  range('min', 'Smallest', 1, 40, 3, '%'),
  range('max', 'Largest', 1, 40, 14, '%'),
  range('opacity', 'Opacity', 10, 100, 100, '%'),
  select('style', 'Style', [['fill', 'Filled'], ['outline', 'Outline']], 'fill'),
];

const GENERATORS = [
  { id: 'waves', name: 'Waves', controls: edgeControls(6), draw: edgeLayers('smooth') },
  { id: 'peaks', name: 'Peaks', controls: edgeControls(11), draw: edgeLayers('sharp') },
  { id: 'steps', name: 'Steps', controls: edgeControls(8), draw: edgeLayers('steps') },
  {
    id: 'blob', name: 'Blob',
    controls: [
      color('bg', 'Background', '#f7f3e9'),
      color('fill', 'Colour', '#e4572e'),
      range('complexity', 'Complexity', 3, 16, 7),
      range('contrast', 'Contrast', 0, 100, 45, '%'),
      range('size', 'Size', 15, 100, 70, '%'),
      select('style', 'Style', [['fill', 'Filled'], ['outline', 'Outline']], 'fill'),
      range('stroke', 'Outline width', 1, 40, 6, 'px'),
    ],
    draw(p, { W, H, rng }) {
      const d = blobPath(rng, W / 2, H / 2, (Math.min(W, H) / 2) * (p.size / 100), p.complexity, p.contrast / 100);
      return p.style === 'outline'
        ? `<path d="${d}" fill="none" stroke="${p.fill}" stroke-width="${p.stroke}" stroke-linejoin="round"/>`
        : `<path d="${d}" fill="${p.fill}"/>`;
    },
  },
  {
    id: 'blobs', name: 'Blob scene',
    controls: [
      color('bg', 'Background', '#1b1b3a'),
      color('from', 'First colour', '#ff6b6b'),
      color('to', 'Second colour', '#ffd93d'),
      range('count', 'Blobs', 1, 16, 6),
      range('size', 'Size', 10, 80, 38, '%'),
      range('complexity', 'Complexity', 3, 14, 6),
      range('contrast', 'Contrast', 0, 100, 40, '%'),
      range('opacity', 'Opacity', 10, 100, 85, '%'),
    ],
    draw(p, { W, H, rng }) {
      const m = Math.min(W, H);
      const blobs = Array.from({ length: p.count }, () => ({
        x: rng() * W, y: rng() * H, r: m * (p.size / 100) * (0.35 + rng() * 0.65), t: rng(),
      })).sort((a, b) => b.r - a.r);
      return `<g opacity="${p.opacity / 100}">` + blobs.map(b =>
        `<path d="${blobPath(rng, b.x, b.y, b.r, p.complexity, p.contrast / 100)}" fill="${mix(p.from, p.to, b.t)}"/>`
      ).join('') + '</g>';
    },
  },
  {
    id: 'corners', name: 'Corners',
    controls: [
      color('bg', 'Background', '#0b132b'),
      color('from', 'Outer colour', '#3a506b'),
      color('to', 'Inner colour', '#6fffe9'),
      range('layers', 'Layers', 1, 8, 3),
      range('complexity', 'Complexity', 2, 10, 4),
      range('contrast', 'Contrast', 0, 100, 40, '%'),
      range('size', 'Size', 10, 120, 60, '%'),
      select('corners', 'Corners', [
        ['tl-br', 'Top left + bottom right'], ['tr-bl', 'Top right + bottom left'],
        ['all', 'All four'], ['tl', 'Top left only'], ['br', 'Bottom right only'],
      ], 'tl-br'),
      select('style', 'Style', [['smooth', 'Smooth'], ['sharp', 'Sharp']], 'smooth'),
    ],
    draw(p, { W, H, rng }) {
      const all = { tl: [0, 0, 1, 1], tr: [W, 0, -1, 1], bl: [0, H, 1, -1], br: [W, H, -1, -1] };
      const picked = p.corners === 'all' ? Object.keys(all) : p.corners.split('-');
      const R = Math.min(W, H) * (p.size / 100), n = p.layers, k = p.complexity;
      let out = '';
      for (const name of picked) {
        const [cx, cy, sx, sy] = all[name];
        for (let i = 0; i < n; i++) {
          const pts = [];
          for (let j = 0; j <= k; j++) {
            const a = (Math.PI / 2) * (j / k);
            const rad = R * (1 - i / n) * (1 + (rng() - 0.5) * (p.contrast / 100) * 0.8);
            pts.push([cx + sx * rad * Math.cos(a), cy + sy * rad * Math.sin(a)]);
          }
          const line = p.style === 'smooth' ? curve(pts, false) : pts.map(P).join(' L');
          out += `<path d="M${P([cx, cy])} L${line}Z" fill="${mix(p.from, p.to, n > 1 ? i / (n - 1) : 0)}"/>`;
        }
      }
      return out;
    },
  },
  { id: 'circles', name: 'Circle scatter', controls: scatterControls([]), draw: scatter(false) },
  {
    id: 'polygons', name: 'Polygon scatter',
    controls: scatterControls([range('sides', 'Sides', 3, 8, 3)]),
    draw: scatter(true),
  },
  {
    id: 'glow', name: 'Blurry gradient',
    controls: [
      color('bg', 'Background', '#2d1e6b'),
      color('c1', 'Colour 1', '#ff3d81'),
      color('c2', 'Colour 2', '#ffb347'),
      color('c3', 'Colour 3', '#23c9ff'),
      range('count', 'Spots', 2, 14, 6),
      range('size', 'Spot size', 10, 90, 45, '%'),
      range('blur', 'Blur', 1, 30, 13, '%'),
    ],
    draw(p, { W, H, rng, id }) {
      const m = Math.min(W, H), cols = [p.c1, p.c2, p.c3];
      let out = '';
      for (let i = 0; i < p.count; i++) {
        const r = (m * (p.size / 100) * (0.4 + rng() * 0.6)) / 2;
        out += `<circle cx="${r1(rng() * W)}" cy="${r1(rng() * H)}" r="${r1(r)}" fill="${cols[i % 3]}"/>`;
      }
      return `<defs><filter id="blur-${id}" x="-50%" y="-50%" width="200%" height="200%">`
        + `<feGaussianBlur stdDeviation="${r1((m * p.blur) / 100)}"/></filter></defs>`
        + `<g filter="url(#blur-${id})">${out}</g>`;
    },
  },
  {
    id: 'lowpoly', name: 'Low poly',
    controls: [
      color('bg', 'Background', '#0f172a'),
      color('from', 'First colour', '#1e3a8a'),
      color('to', 'Second colour', '#38bdf8'),
      range('density', 'Columns', 2, 32, 9),
      range('variance', 'Variance', 0, 100, 70, '%'),
      range('contrast', 'Contrast', 0, 100, 35, '%'),
      select('dir', 'Gradient', [['diag', 'Diagonal'], ['horiz', 'Horizontal'], ['vert', 'Vertical']], 'diag'),
    ],
    draw(p, { W, H, rng }) {
      const cols = p.density, cell = W / cols, rows = Math.ceil(H / cell);
      const jit = cell * (p.variance / 100) * 0.45;
      // One extra ring of points outside the canvas so jitter never exposes the background.
      const grid = [];
      for (let y = -1; y <= rows + 1; y++) {
        const row = [];
        for (let x = -1; x <= cols + 1; x++) {
          row.push([x * cell + (rng() * 2 - 1) * jit, y * cell + (rng() * 2 - 1) * jit]);
        }
        grid.push(row);
      }
      const [dx, dy] = { diag: [1, 1], horiz: [1, 0], vert: [0, 1] }[p.dir];
      let out = '';
      const tri = (a, b, c) => {
        const gx = (a[0] + b[0] + c[0]) / 3 / W, gy = (a[1] + b[1] + c[1]) / 3 / H;
        const t = (gx * dx + gy * dy) / (dx + dy) + (rng() - 0.5) * (p.contrast / 100);
        const f = mix(p.from, p.to, t);
        out += `<path d="M${P(a)} L${P(b)} L${P(c)}Z" fill="${f}" stroke="${f}"/>`;
      };
      for (let y = 0; y < grid.length - 1; y++) {
        for (let x = 0; x < grid[y].length - 1; x++) {
          const a = grid[y][x], b = grid[y][x + 1], c = grid[y + 1][x + 1], d = grid[y + 1][x];
          if (rng() < 0.5) { tri(a, b, c); tri(a, c, d); } else { tri(a, b, d); tri(b, c, d); }
        }
      }
      return `<g stroke-width="1" stroke-linejoin="round">${out}</g>`;
    },
  },
];

const byId = id => GENERATORS.find(g => g.id === id);
const defaults = gen => Object.fromEntries(gen.controls.map(c => [c.key, c.def]));

function buildSVG(gen, params, W, H, seed, id = 'main') {
  const body = gen.draw(params, { W, H, rng: mulberry32(seed), id });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
    + `<rect width="${W}" height="${H}" fill="${params.bg}"/>${body}</svg>`;
}

/* ================= state ================= */

const STORE = 'shapefield-state-v1';
const newSeed = () => (Math.random() * 2 ** 32) >>> 0;

const state = { gen: 'waves', W: 900, H: 600, seed: newSeed(), params: {} };
try {
  const saved = JSON.parse(localStorage.getItem(STORE));
  if (saved && byId(saved.gen)) Object.assign(state, saved);
} catch { /* storage unavailable or empty – start fresh */ }
for (const g of GENERATORS) state.params[g.id] = { ...defaults(g), ...state.params[g.id] };

const save = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* ignore */ } };
const history = [];

/* ================= UI ================= */

const $ = id => document.getElementById(id);
const preview = $('preview');
let currentSVG = '';

function render() {
  const gen = byId(state.gen);
  currentSVG = buildSVG(gen, state.params[gen.id], state.W, state.H, state.seed);
  preview.innerHTML = currentSVG;
  fit();
  save();
}

function fit() {
  const svg = preview.firstElementChild;
  if (!svg) return;
  const s = Math.min(preview.clientWidth / state.W, preview.clientHeight / state.H);
  svg.style.width = Math.floor(state.W * s) + 'px';
  svg.style.height = Math.floor(state.H * s) + 'px';
}
new ResizeObserver(fit).observe(preview);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function buildGeneratorList() {
  const nav = $('gens');
  GENERATORS.forEach((g, i) => {
    const btn = el('button', { className: 'gen', type: 'button' });
    btn.innerHTML = buildSVG(g, defaults(g), 240, 160, 7 + i * 13, 'thumb-' + g.id);
    btn.firstElementChild.removeAttribute('width');
    btn.firstElementChild.removeAttribute('height');
    btn.append(el('span', { textContent: g.name }));
    btn.addEventListener('click', () => { state.gen = g.id; syncGenerator(); render(); });
    btn.dataset.id = g.id;
    nav.append(btn);
  });
}

function syncGenerator() {
  for (const b of $('gens').children) b.setAttribute('aria-current', b.dataset.id === state.gen);
  const gen = byId(state.gen);
  $('gen-title').textContent = gen.name;
  buildControls(gen);
}

function buildControls(gen) {
  const box = $('controls');
  const params = state.params[gen.id];
  box.replaceChildren();
  const set = (key, value) => { params[key] = value; render(); };

  for (const c of gen.controls) {
    const id = 'ctl-' + c.key;
    const row = el('div', { className: 'row' });
    if (c.type === 'range') {
      const out = el('output', { textContent: params[c.key] + c.unit });
      const input = el('input', { id, type: 'range', min: c.min, max: c.max, step: 1, value: params[c.key] });
      input.addEventListener('input', () => {
        out.textContent = input.value + c.unit;
        set(c.key, +input.value);
      });
      row.append(el('label', { htmlFor: id }, c.label, out), input);
    } else if (c.type === 'color') {
      const swatch = el('input', { type: 'color', value: params[c.key], ariaLabel: c.label + ' picker' });
      const text = el('input', { id, type: 'text', value: params[c.key], maxLength: 7, spellcheck: false });
      swatch.addEventListener('input', () => { text.value = swatch.value; set(c.key, swatch.value); });
      text.addEventListener('input', () => {
        let v = text.value.trim();
        if (/^#?[0-9a-f]{3}$/i.test(v)) v = '#' + v.replace('#', '').replace(/./g, ch => ch + ch);
        if (/^#?[0-9a-f]{6}$/i.test(v)) {
          v = ('#' + v.replace('#', '')).toLowerCase();
          swatch.value = v;
          set(c.key, v);
        }
      });
      text.addEventListener('blur', () => { text.value = params[c.key]; });
      row.append(el('label', { htmlFor: id }, c.label), el('div', { className: 'colour' }, swatch, text));
    } else {
      const input = el('select', { id });
      for (const [value, label] of c.options) input.append(el('option', { value, textContent: label }));
      input.value = params[c.key];
      input.addEventListener('change', () => set(c.key, input.value));
      row.append(el('label', { htmlFor: id }, c.label), input);
    }
    box.append(row);
  }
}

/* ----- canvas size ----- */

function syncSize() {
  $('width').value = state.W;
  $('height').value = state.H;
  const key = `${state.W}x${state.H}`;
  $('preset').value = [...$('preset').options].some(o => o.value === key) ? key : 'custom';
}
$('preset').addEventListener('change', e => {
  if (e.target.value === 'custom') return;
  [state.W, state.H] = e.target.value.split('x').map(Number);
  syncSize();
  render();
});
for (const [id, key] of [['width', 'W'], ['height', 'H']]) {
  $(id).addEventListener('change', e => {
    state[key] = clamp(Math.round(+e.target.value) || 100, 50, 6000);
    syncSize();
    render();
  });
}

/* ----- actions ----- */

function randomise() {
  history.push(state.seed);
  if (history.length > 100) history.shift();
  $('btn-prev').disabled = false;
  state.seed = newSeed();
  render();
}

function previous() {
  if (!history.length) return;
  state.seed = history.pop();
  $('btn-prev').disabled = !history.length;
  render();
}

function randomColours() {
  const gen = byId(state.gen), params = state.params[gen.id];
  const hue = Math.random() * 360, dark = Math.random() < 0.6;
  const spread = 25 + Math.random() * 50;
  let i = 0;
  for (const c of gen.controls) {
    if (c.type !== 'color') continue;
    params[c.key] = c.key === 'bg'
      ? hsl(hue, 30 + Math.random() * 25, dark ? 9 + Math.random() * 8 : 91 + Math.random() * 6)
      : hsl(hue + 20 + i * spread, 65 + Math.random() * 25, (dark ? 64 : 58) - i++ * 9);
  }
  buildControls(gen);
  render();
}

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1600);
}

function download(blob, ext) {
  const a = el('a', { href: URL.createObjectURL(blob), download: `${state.gen}-${state.seed}.${ext}` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const svgBlob = () => new Blob([currentSVG], { type: 'image/svg+xml' });

async function copySVG() {
  try {
    await navigator.clipboard.writeText(currentSVG);
  } catch {
    const ta = el('textarea', { value: currentSVG });
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast('SVG copied');
}

function downloadPNG() {
  const url = URL.createObjectURL(svgBlob());
  const img = new Image();
  img.onload = () => {
    const canvas = el('canvas', { width: state.W, height: state.H });
    canvas.getContext('2d').drawImage(img, 0, 0, state.W, state.H);
    URL.revokeObjectURL(url);
    canvas.toBlob(blob => download(blob, 'png'), 'image/png');
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast('PNG export failed'); };
  img.src = url;
}

$('btn-random').addEventListener('click', randomise);
$('btn-prev').addEventListener('click', previous);
$('btn-colours').addEventListener('click', randomColours);
$('btn-copy').addEventListener('click', copySVG);
$('btn-svg').addEventListener('click', () => download(svgBlob(), 'svg'));
$('btn-png').addEventListener('click', downloadPNG);
$('btn-reset').addEventListener('click', () => {
  const gen = byId(state.gen);
  state.params[gen.id] = defaults(gen);
  buildControls(gen);
  render();
});

document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) return;
  if (e.code === 'Space') { e.preventDefault(); randomise(); }
  else if (e.key === 'c') randomColours();
});

/* ----- boot ----- */

buildGeneratorList();
syncGenerator();
syncSize();
render();

})();
