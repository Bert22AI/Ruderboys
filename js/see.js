// Echte Seen aus Kartendaten: Gelände, Wald, Häuser, Stege und ein Rundkurs entlang des Ufers.
// Koordinaten in Metern, x nach Osten, z nach Süden. Ein Boot mit Drehung 0 fährt nach Norden (-z).
import * as THREE from 'three';
import { LAKES } from './seen-daten.js';
import { C, hash, fbm, random, box, signTexture, flat } from './formen.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// inset: Abstand der Kursmitte vom Ufer, tightest: engster Kurvenradius, start: Start und Ziel liegen auf Höhe dieses Punktes, hills: Höhe der Hügel am Horizont
const SETUP = {
  woog: { inset: 30, start: [-110, 40], hills: 0.22 },
  steinbruecker: { inset: 22, tightest: 12, start: [47, 125], hills: 0.2 },
  niedernberg: { inset: 34, start: [-260, -290], hills: 0.42 },
};
export const LAKE_LANE = 6;
const STEP = 5, MARGIN = 220;

const points = (flatList) => { const r = []; for (let i = 0; i < flatList.length; i += 2) r.push([flatList[i], flatList[i + 1]]); return r; };
const segment = (x, z, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
  const t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
  return Math.hypot(a[0] + t * dx - x, a[1] + t * dz - z);
};
const area = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

// ---------- Abstand zum Ufer auf einem Raster: innen negativ, an Land positiv ----------
function distanceField(rings, box4) {
  const [x0, z0, x1, z1] = box4, nx = Math.ceil((x1 - x0) / STEP) + 1, nz = Math.ceil((z1 - z0) / STEP) + 1;
  const edges = rings.flatMap((r) => r.slice(1).map((b, i) => [r[i], b]));
  const data = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * STEP, z = z0 + j * STEP;
    let d = 1e9, inside = false;
    for (const [a, b] of edges) {
      d = Math.min(d, segment(x, z, a, b));
      if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    data[j * nx + i] = inside ? -d : d;
  }
  const at = (x, z) => {
    const u = Math.max(0, Math.min(nx - 1.001, (x - x0) / STEP)), v = Math.max(0, Math.min(nz - 1.001, (z - z0) / STEP));
    const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, o = j * nx + i;
    return (data[o] * (1 - f) + data[o + 1] * f) * (1 - g) + (data[o + nx] * (1 - f) + data[o + nx + 1] * f) * g;
  };
  return { at, nx, nz, x0, z0, data };
}

// Längste geschlossene Höhenlinie (Marching Squares)
function contour({ nx, nz, x0, z0 }, value, level) {
  const links = new Map(), spot = new Map();
  const link = (a, b) => { for (const [p, q] of [[a, b], [b, a]]) { if (!links.has(p)) links.set(p, []); links.get(p).push(q); } };
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], v = c.map(([a, b]) => value[b * nx + a] - level), hits = [];
    for (let e = 0; e < 4; e++) {
      const p = v[e], q = v[(e + 1) % 4];
      if ((p > 0) === (q > 0)) continue;
      const [a, b] = [c[e], c[(e + 1) % 4]], key = [`${a}`, `${b}`].sort().join('|'), t = p / (p - q);
      spot.set(key, [x0 + (a[0] + (b[0] - a[0]) * t) * STEP, z0 + (a[1] + (b[1] - a[1]) * t) * STEP]);
      hits.push(key);
    }
    for (let h = 0; h + 1 < hits.length; h += 2) link(hits[h], hits[h + 1]);
  }
  let best = [];
  const seen = new Set();
  for (const first of links.keys()) {
    if (seen.has(first)) continue;
    const loop = [];
    for (let k = first; k && !seen.has(k); k = links.get(k).find((n) => !seen.has(n))) { seen.add(k); loop.push(spot.get(k)); }
    if (loop.length > 8 && Math.abs(area(loop)) > Math.abs(area(best))) best = loop;
  }
  return best;
}

function resample(loop, step) {
  const len = loop.map((p, i) => { const q = loop[(i + 1) % loop.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); });
  const total = len.reduce((a, b) => a + b, 0), n = Math.max(8, Math.round(total / step)), out = [];
  for (let k = 0, i = 0, gone = 0; k < n; k++) {
    const d = (k * total) / n;
    while (gone + len[i] < d && i < loop.length - 1) gone += len[i++];
    const t = len[i] ? (d - gone) / len[i] : 0, a = loop[i], b = loop[(i + 1) % loop.length];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return { out, total };
}
const blur = (list, times, mix) => { for (let k = 0; k < times; k++) list = list.map((p, i) => mix(list[(i || list.length) - 1], p, list[(i + 1) % list.length])); return list; };
const blurPoints = (l, n) => blur(l, n, (a, b, c) => [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4]);

function course(field, piers, { inset, start, tightest = 24 }) {
  // Freiraum: Abstand zu Ufer und Stegen
  const segs = piers.flatMap((p) => p.slice(1).map((b, i) => [p[i], b]));
  const value = field.data.map((d, o) => {
    const x = field.x0 + (o % field.nx) * STEP, z = field.z0 + Math.floor(o / field.nx) * STEP;
    return Math.min(-d, ...segs.map(([a, b]) => segment(x, z, a, b) + 4));
  });
  const room = (x, z) => Math.min(-field.at(x, z), ...segs.map(([a, b]) => segment(x, z, a, b)));
  let line = resample(contour(field, value, inset), 2).out;
  for (let k = 0; k < 8; k++) { // glätten und dabei genug Abstand zum Ufer halten
    line = blurPoints(line, k ? 14 : 60);
    line = resample(line.map(([x, z]) => {
      const r = room(x, z), want = inset * 0.8;
      if (r >= want) return [x, z];
      const gx = room(x + 3, z) - room(x - 3, z), gz = room(x, z + 3) - room(x, z - 3), l = Math.hypot(gx, gz) || 1;
      return [x + (gx / l) * (want - r), z + (gz / l) * (want - r)];
    }), 2).out;
  }
  line = blurPoints(line, 25);
  // Zu enge Kurven so lange runden, bis auch die inneren Bahnen noch vorankommen.
  for (let k = 0; k < 400; k++) {
    const n = line.length, soft = new Uint8Array(n);
    let tight = false;
    for (let i = 0; i < n; i++) {
      const a = line[(i + n - 4) % n], b = line[i], c = line[(i + 4) % n];
      let turn = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
      if (Math.abs(turn) > 8 / tightest) { tight = true; for (let j = -14; j <= 14; j++) soft[(i + j + n) % n] = 1; }
    }
    if (!tight) break;
    for (let r = 0; r < 8; r++) { const s = blurPoints(line, 1); line = line.map((q, i) => (soft[i] ? s[i] : q)); }
    line = resample(line, 2).out;
  }
  line = blurPoints(line, 6);
  if (area(line) > 0) line.reverse(); // gegen den Uhrzeigersinn, das Ufer liegt rechts in Fahrtrichtung
  const near = line.reduce((b, p, i) => (Math.hypot(p[0] - start[0], p[1] - start[1]) < Math.hypot(line[b][0] - start[0], line[b][1] - start[1]) ? i : b), 0);
  const { out, total } = resample([...line.slice(near), ...line.slice(0, near)], 1), n = out.length;
  const dir = out.map((p, i) => { const a = out[(i + n - 2) % n], b = out[(i + 2) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
  // Wo es eng oder kurvig wird, rücken die Bahnen zusammen.
  let width = out.map((p, i) => {
    const [tx, tz] = dir[i], far = dir[(i + 6) % n], bend = Math.abs(tx * far[1] - tz * far[0]) / 6;
    let free = Math.min(4 * LAKE_LANE, bend > 1e-4 ? 0.62 / bend : 99);
    for (const s of [-1, 1]) for (let o = 3; o < free; o += 1.5) if (room(p[0] - tz * s * o, p[1] + tx * s * o) < 5) { free = o; break; }
    return Math.max(0.45, free / (4 * LAKE_LANE));
  });
  width = width.map((_, i) => { let m = 1; for (let k = -18; k <= 18; k += 3) m = Math.min(m, width[(i + k + n) % n]); return m; });
  width = blur(width, 120, (a, b, c) => (a + 2 * b + c) / 4);
  return { line: out, dir, width, lap: total };
}

// ---------- Boden als gemalte Karte ----------
const CODE = { free: 0, wood: 40, scrub: 80, field: 120, grass: 160, beach: 200, solid: 240 };

function paintGround(data, rings, [x0, z0, x1, z1]) {
  const make = (size, opt) => {
    const c = document.createElement('canvas'), k = size / Math.max(x1 - x0, z1 - z0);
    c.width = Math.ceil((x1 - x0) * k); c.height = Math.ceil((z1 - z0) * k);
    const g = c.getContext('2d', opt); g.scale(k, k); g.translate(-x0, -z0); g.lineJoin = g.lineCap = 'round';
    return { c, g, k };
  };
  const trace = (g, list) => { g.beginPath(); list.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); };
  const view = make(2048), mask = make(Math.max(x1 - x0, z1 - z0), { willReadFrequently: true });
  const rnd = random(3), W = x1 - x0, H = z1 - z0;
  const fill = (key, color, code) => data[key].forEach((r) => { const p = points(r); trace(view.g, p); view.g.fillStyle = color; view.g.fill(); trace(mask.g, p); mask.g.fillStyle = `rgb(${code},0,0)`; mask.g.fill(); });
  view.g.fillStyle = '#7d9650'; view.g.fillRect(x0, z0, W, H); mask.g.fillStyle = '#000'; mask.g.fillRect(x0, z0, W, H);
  fill('field', '#b3ab62', CODE.field); fill('grass', '#86a552', CODE.grass); fill('wood', '#52683a', CODE.wood); fill('scrub', '#677f42', CODE.scrub);
  for (let i = 0; i < 5000; i++) { view.g.fillStyle = rnd() < 0.5 ? 'rgba(40,60,20,.10)' : 'rgba(230,225,150,.08)'; view.g.beginPath(); view.g.arc(x0 + rnd() * W, z0 + rnd() * H, 1 + rnd() * 7, 0, 7); view.g.fill(); }
  view.g.strokeStyle = '#a3936a'; view.g.lineWidth = 5; rings.forEach((r) => { trace(view.g, r); view.g.stroke(); });
  fill('beach', '#ead9ab', CODE.beach);
  for (const [w, paved, , line] of data.road) {
    const p = points(line);
    trace(view.g, p); view.g.lineWidth = w; view.g.strokeStyle = paved ? '#8c8b88' : '#c6b28a'; view.g.stroke();
    trace(mask.g, p); mask.g.lineWidth = w + 3; mask.g.strokeStyle = `rgb(${CODE.solid},0,0)`; mask.g.stroke();
  }
  for (const [, r] of data.building) { const p = points(r); trace(mask.g, p); mask.g.lineWidth = 5; mask.g.fillStyle = mask.g.strokeStyle = `rgb(${CODE.solid},0,0)`; mask.g.fill(); mask.g.stroke(); }
  // Einfarbiger Rand, damit sich außerhalb der Karte keine Streifen ziehen
  view.g.strokeStyle = '#6f8a48'; view.g.lineWidth = 8; view.g.strokeRect(x0, z0, W, H);
  const map = new THREE.CanvasTexture(view.c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const px = mask.g.getImageData(0, 0, mask.c.width, mask.c.height).data;
  const code = (x, z) => { const i = Math.floor((x - x0) * mask.k), j = Math.floor((z - z0) * mask.k); return i < 0 || j < 0 || i >= mask.c.width || j >= mask.c.height ? CODE.solid : px[(j * mask.c.width + i) * 4]; };
  return { map, code };
}

// ---------- Flächen mit Eckenfarben sammeln ----------
class Faces {
  pos = []; col = [];
  tri(a, b, c, color) { const k = C(color); for (const p of [a, b, c]) { this.pos.push(...p); this.col.push(k.r, k.g, k.b); } }
  quad(a, b, c, d, color) { this.tri(a, b, c, color); this.tri(a, c, d, color); }
  cap(ring, y, color) { for (const t of THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(...p)), [])) this.tri(...t.map((i) => [ring[i][0], y, ring[i][1]]), color); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals(); return g;
  }
}
const WALLS = ['#e9dfcc', '#d9c7a8', '#e6d6c0', '#c9b9a5', '#f0e9db', '#d0a683'], ROOFS = ['#8e4a37', '#7a4334', '#5b5552', '#9a5a41'];

function house(f, h, ring, ground, near) {
  const p = ring.slice(0, -1), n = p.length, seed = hash(p[0][0], p[0][1]);
  if (n < 3) return;
  const mid = p.reduce((a, b) => [a[0] + b[0] / n, a[1] + b[1] / n], [0, 0]), size = Math.abs(area(p)), turn = Math.sign(area(p)) || 1;
  const base = Math.min(...p.map((q) => ground(...q))) - 0.4, top = ground(...mid) + h;
  const wall = WALLS[Math.floor(seed * WALLS.length)], roof = ROOFS[Math.floor(seed * 97) % ROOFS.length];
  const at = (q, y) => [q[0], y, q[1]];
  p.forEach((a, i) => {
    const b = p[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    f.quad(at(a, base), at(b, base), at(b, top), at(a, top), wall);
    if (!near || len < 3.5 || size < 40) return;
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len, ox = uz * 0.06 * turn, oz = -ux * 0.06 * turn;
    const count = Math.floor(len / 3.2), gap = len / count;
    for (let y = top - h + 1; y + 1.4 < top; y += 3) for (let k = 0; k < count; k++) {
      const m = (k + 0.5) * gap, q = (d, yy) => [a[0] + ux * (m + d) + ox, yy, a[1] + uz * (m + d) + oz];
      f.quad(q(-0.55, y), q(0.55, y), q(0.55, y + 1.35), q(-0.55, y + 1.35), hash(seed * 50 + k, y + i) < 0.3 ? '#ffe3a0' : '#566d78');
    }
  });
  if (n === 4 && size < 700) { // Satteldach längs der langen Seite
    const long = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) >= Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]);
    const [a, b, c, d] = long ? p : [p[1], p[2], p[3], p[0]], half = (u, v) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
    const up = top + Math.min(4.2, Math.hypot(c[0] - b[0], c[1] - b[1]) * 0.42), e = at(half(b, c), up), g = at(half(d, a), up);
    f.quad(at(a, top), at(b, top), e, g, roof); f.quad(at(c, top), at(d, top), g, e, roof);
    f.tri(at(b, top), at(c, top), e, wall); f.tri(at(d, top), at(a, top), g, wall);
  } else if (size < 450 && size > 45) { // Walmdach mit flacher Kuppe
    const inner = p.map((q) => [q[0] + (mid[0] - q[0]) * 0.55, q[1] + (mid[1] - q[1]) * 0.55]), up = top + 2.4;
    p.forEach((a, i) => f.quad(at(a, top), at(p[(i + 1) % n], top), at(inner[(i + 1) % n], up), at(inner[i], up), roof));
    f.cap(inner, up, roof);
  } else f.cap(p, top, '#8d8a85');
}

function pier(f, closed, line) {
  const y = 0.55, wood = '#a58a66', side = '#7a6249', post = '#5e4c38';
  const rings = closed ? [line.slice(0, -1)] : line.slice(1).map((b, i) => {
    const a = line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ox = (-(b[1] - a[1]) / l) * 1.1, oz = ((b[0] - a[0]) / l) * 1.1;
    return [[a[0] + ox, a[1] + oz], [b[0] + ox, b[1] + oz], [b[0] - ox, b[1] - oz], [a[0] - ox, a[1] - oz]];
  });
  for (const r of rings) {
    if (r.length < 3) continue;
    f.cap(r, y, wood);
    r.forEach((a, i) => {
      const b = r[(i + 1) % r.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      f.quad([a[0], y - 0.22, a[1]], [b[0], y - 0.22, b[1]], [b[0], y, b[1]], [a[0], y, a[1]], side);
      for (let d = 0; d < len; d += 4) {
        const x = a[0] + ((b[0] - a[0]) * d) / len, z = a[1] + ((b[1] - a[1]) * d) / len, w = 0.1;
        f.quad([x - w, -1, z], [x + w, -1, z], [x + w, y + 0.06, z], [x - w, y + 0.06, z], post); f.quad([x, -1, z - w], [x, -1, z + w], [x, y + 0.06, z + w], [x, y + 0.06, z - w], post);
      }
    });
  }
}

// ---------- Übersicht für Startseite und Karte ----------
export const lakeInfo = Object.fromEntries(Object.entries(LAKES).map(([key, l]) => [key, { name: l.name, ort: l.ort, shore: points(l.water[0]) }]));

export class Lake {
  group = new THREE.Group();
  #own = [];

  constructor(key, trees) {
    const data = LAKES[key], setup = SETUP[key];
    this.key = key; this.hills = setup.hills; this.trees = trees;
    this.rings = data.water.map(points);
    this.piers = data.pier.map(([closed, l]) => [closed, points(l)]);
    const xs = this.rings[0].map((p) => p[0]), zs = this.rings[0].map((p) => p[1]);
    this.box = [Math.min(...xs) - MARGIN, Math.min(...zs) - MARGIN, Math.max(...xs) + MARGIN, Math.max(...zs) + MARGIN];
    this.field = distanceField(this.rings, this.box);
    Object.assign(this, course(this.field, this.piers.map((p) => p[1]), setup));
    const { map, code } = paintGround(data, this.rings, this.box);
    this.code = code; this.map = map; this.#own.push(map);
    this.mat = flat(THREE.DoubleSide); this.#own.push(this.mat);

    this.#terrain(); this.#forest(data); this.#buildings(data); this.#buoys();
    SCENERY[key]?.(this, (geo) => this.#add(geo));
  }

  #add(geo, mat = this.mat) { const m = new THREE.Mesh(geo, mat); this.group.add(m); this.#own.push(geo); return m; }

  ground(x, z) {
    const s = this.field.at(x, z);
    if (s <= 0) return Math.max(s * 0.35, -2);
    const bank = 0.75 + Math.min(Math.max(s - 2.5, 0), 80) * 0.012;
    return Math.min(s * (this.code(x, z) === CODE.beach ? 0.07 : 0.3), bank) + (fbm(x / 90 + 7, z / 90 + 3) - 0.25) * Math.min(Math.max(s - 6, 0) / 90, 1) * 6;
  }

  #terrain() {
    const [x0, z0, x1, z1] = this.box, skirt = [20, 60, 150, 400, 900, 1600];
    const axis = (a, b) => { const l = skirt.map((s) => a - s).reverse(); for (let v = a; v < b; v += STEP) l.push(v); l.push(b, ...skirt.map((s) => b + s)); return l; };
    const X = axis(x0, x1), Z = axis(z0, z1), pos = [], uv = [], idx = [], low = [];
    for (const z of Z) for (const x of X) {
      pos.push(x, this.ground(x, z), z); low.push(this.field.at(x, z) < -STEP * 1.6);
      uv.push((x - x0) / (x1 - x0), 1 - (z - z0) / (z1 - z0));
    }
    for (let j = 0; j < Z.length - 1; j++) for (let i = 0; i < X.length - 1; i++) {
      const a = j * X.length + i, b = a + X.length;
      if (!(low[a] && low[a + 1] && low[b] && low[b + 1])) idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ map: this.map }); this.#own.push(mat);
    this.#add(g, mat);
  }

  #forest(data) {
    const rnd = random(11), cells = new Map(), tint = new THREE.Color(), o = new THREE.Object3D();
    const put = (kind, x, z, size) => {
      const far = this.field.at(x, z) > 45 && kind !== 'reed';
      const key = `${far && kind === 'leafy' ? 'leafyFar' : kind}|${Math.floor(x / 200)}|${Math.floor(z / 200)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push([x, z, size]);
    };
    const free = (x, z) => this.field.at(x, z) > 1.5 && this.code(x, z) !== CODE.solid;
    for (const [x, z] of points(data.trees)) if (this.field.at(x, z) > 0.5) put('leafy', x, z, 1.3 + rnd() * 0.7);
    for (const row of data.rows.map(points)) for (let i = 1; i < row.length; i++) {
      const [a, b] = [row[i - 1], row[i]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let d = 3; d < len; d += 8) { const x = a[0] + ((b[0] - a[0]) * d) / len, z = a[1] + ((b[1] - a[1]) * d) / len; if (free(x, z)) put('leafy', x, z, 1.3 + rnd() * 0.6); }
    }
    const [x0, z0, x1, z1] = this.box;
    for (let z = z0; z < z1; z += 7) for (let x = x0; x < x1; x += 7) {
      const px = x + rnd() * 7, pz = z + rnd() * 7, s = this.field.at(px, pz), luck = rnd(), kind = rnd() < 0.22 ? 'conifer' : 'leafy', size = rnd();
      if (!free(px, pz)) continue;
      const code = this.code(px, pz);
      if (code === CODE.wood) { if (luck < (s < 45 ? 1 : s < 110 ? 0.5 : 0.22)) put(kind, px, pz, kind === 'leafy' ? 1.4 + size * 1.1 : 1.2 + size * 0.9); }
      else if (code === CODE.scrub) { if (luck < 0.6) put('leafy', px, pz, 0.45 + size * 0.45); }
      else if (code === CODE.free) { if (luck < (s < 14 ? 0.1 : 0.035)) put('leafy', px, pz, 0.7 + size); }
    }
    // Schilf in Gruppen am Ufer, nicht am Strand, an Wegen oder Stegen
    for (const r of this.rings) for (let i = 1; i < r.length; i++) {
      const [a, b] = [r[i - 1], r[i]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let d = 0; d < len; d += 1.3) {
        const x = a[0] + ((b[0] - a[0]) * d) / len + (rnd() - 0.5) * 2, z = a[1] + ((b[1] - a[1]) * d) / len + (rnd() - 0.5) * 2, c = this.code(x, z);
        if (c === CODE.solid || [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]].some(([u, v]) => this.code(x + u, z + v) === CODE.beach) || fbm(x / 16, z / 16) < 0.52 || this.piers.some(([, l]) => l.some((p) => Math.hypot(p[0] - x, p[1] - z) < 9))) continue;
        put('reed', x, z, 0.7 + rnd() * 0.7);
      }
    }
    this.treeCount = 0;
    for (const [key, list] of cells) {
      const kind = key.split('|')[0], m = new THREE.InstancedMesh(this.trees[kind], this.trees.mat, list.length);
      list.forEach(([x, z, size], i) => {
        o.position.set(x, this.ground(x, z) - 0.15, z); o.rotation.set(0, rnd() * 6.3, 0); o.scale.setScalar(size); o.scale.y *= 0.88 + rnd() * 0.3;
        o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, tint.setHSL(0.16 + rnd() * 0.12, 0.25, 0.72 + rnd() * 0.24));
      });
      if (kind === 'reed') m.layers.set(this.trees.detailLayer); else this.treeCount += list.length;
      this.group.add(m); this.#own.push(m);
    }
  }

  #buildings(data) {
    const f = new Faces(), ground = (x, z) => this.ground(x, z);
    for (const [h, r] of data.building) { const ring = points(r); house(f, h, ring, ground, this.field.at(...ring[0]) < 130); }
    for (const [closed, line] of this.piers) pier(f, closed, line);
    if (f.pos.length) this.#add(f.geometry());
  }

  // Bojen begrenzen das Bahnenfeld, alle 250 m steht eine Tafel im Wasser.
  #buoys() {
    const gap = 15, n = Math.floor(this.lap / gap), p = { x: 0, z: 0, yaw: 0 }, geo = new THREE.SphereGeometry(0.16, 10, 8), mat = new THREE.MeshLambertMaterial({ emissive: '#5a4a3c' });
    const m = new THREE.InstancedMesh(geo, mat, n * 2), o = new THREE.Matrix4();
    for (let i = 0; i < n; i++) [-0.5, 7.5].forEach((lane, s) => { this.pose(i * gap, lane, p); m.setMatrixAt(i * 2 + s, o.makeTranslation(p.x, 0.04, p.z)); m.setColorAt(i * 2 + s, C(s ? '#f25b2a' : '#fdf6e6')); });
    this.group.add(m); this.#own.push(geo, mat, m);
    const plate = new THREE.PlaneGeometry(2.8, 1.4), post = box(0.12, 2.6, 0.1, 0, 0.5, 0, '#f4f2ec'); this.#own.push(plate, post);
    for (let d = 250; d < this.lap - 60; d += 250) {
      const tex = signTexture(`${d} m`), face = new THREE.MeshBasicMaterial({ map: tex }), g = new THREE.Group(); this.#own.push(tex, face);
      for (const r of [0, Math.PI]) { const q = new THREE.Mesh(plate, face); q.rotation.y = r; q.position.set(0, 2, r ? -0.06 : 0.06); g.add(q); }
      g.add(new THREE.Mesh(post, this.mat)); this.pose(d, 7.9, p); g.position.set(p.x, 0, p.z); g.rotation.y = p.yaw; this.group.add(g);
    }
  }

  // Ort und Drehung auf dem Rundkurs. Alle Bahnen zählen gleich viele Meter.
  pose(d, lane, out) {
    const n = this.line.length, u = ((((d / this.lap) % 1) + 1) % 1) * n, i = Math.floor(u) % n, j = (i + 1) % n, f = u - Math.floor(u);
    const mix = (a, b) => a + (b - a) * f, tx = mix(this.dir[i][0], this.dir[j][0]), tz = mix(this.dir[i][1], this.dir[j][1]);
    const off = ((lane ?? 3) - 3.5) * LAKE_LANE * mix(this.width[i], this.width[j]);
    out.x = mix(this.line[i][0], this.line[j][0]) - tz * off; out.z = mix(this.line[i][1], this.line[j][1]) + tx * off;
    out.yaw = Math.atan2(-tx, -tz); return out;
  }
  widthAt(d) { const n = this.line.length; return this.width[Math.floor(((((d / this.lap) % 1) + 1) % 1) * n) % n] * LAKE_LANE * 8; }

  dispose() { this.group.removeFromParent(); this.#own.forEach((x) => x.dispose()); }
}

// ---------- Markante Punkte, stilisiert ----------
const SCENERY = {
  // Sprungturm auf der Steganlage
  woog(lake, add) {
    const [x, z] = [-123.3, 81.1], parts = [], grey = '#d9d6cd', rail = '#f4f2ec';
    for (const px of [-1.6, 1.6]) for (const pz of [-1.3, 1.3]) parts.push(box(0.45, 13.4, 0.45, px, 4.7, pz, '#c4c0b5'));
    for (const [y, out] of [[3, 3.2], [5, 4], [7.5, 4.6], [10, 5.4]]) {
      parts.push(box(3.8 + out, 0.28, 2.6, out / 2, y, 0, grey));
      for (const s of [-1.25, 1.25]) parts.push(box(3.6 + out * 0.5, 0.07, 0.07, out * 0.25, y + 1.1, s, rail), box(3.6 + out * 0.5, 0.07, 0.07, out * 0.25, y + 0.65, s, rail));
      parts.push(box(0.07, 0.07, 2.5, -1.8, y + 1.1, 0, rail));
    }
    for (let i = 0; i < 26; i++) parts.push(box(0.5, 0.07, 0.9, -2.3, 0.7 + i * 0.38, 0, '#8a8f92')); // Leiter
    parts.push(box(6.4, 0.3, 5, -0.5, 0.5, 0, '#a58a66'));
    const m = add(mergeGeometries(parts)); m.position.set(x, 0, z); m.rotation.y = 0.17;
  },
  // Sandstrand mit Strandbar, Schirmen und Liegen
  niedernberg(lake, add) {
    const bar = [], top = (r, h, y, color, sides = 8) => { const g = new THREE.ConeGeometry(r, h, sides).translate(0, y, 0).toNonIndexed(); g.deleteAttribute('uv'); paint(g, color); return g; };
    bar.push(box(9, 1.1, 5, 0, 0.6, 0, '#8a6a48'), box(9.4, 0.12, 5.4, 0, 1.2, 0, '#c9a878'));
    for (const x of [-4.2, 4.2]) for (const z of [-2.2, 2.2]) bar.push(box(0.2, 3.2, 0.2, x, 1.6, z, '#6b5640'));
    bar.push(top(7.4, 2.6, 4.3, '#c2a25e', 4).rotateY(Math.PI / 4).scale(1, 1, 0.75));
    const hut = add(mergeGeometries(bar)); hut.position.set(-358.9, lake.ground(-358.9, -313.3), -313.3); hut.rotation.y = -0.5;
    const rnd = random(23), parts = [], colors = ['#e4572e', '#fbf7ee', '#f2b134', '#2b7fc4'];
    for (let i = 0, n = 0; i < 900 && n < 26; i++) {
      const x = -300 + rnd() * 112, z = -321 + rnd() * 56, s = lake.field.at(x, z);
      if (lake.code(x, z) !== CODE.beach || s < 4 || parts.some((q) => Math.hypot(q.x - x, q.z - z) < 6)) continue;
      const y = lake.ground(x, z), turn = rnd() * 0.8 - 0.4, color = colors[n++ % colors.length];
      const g = mergeGeometries([box(0.07, 2.4, 0.07, 0, 1.2, 0, '#f4f2ec'), top(1.6, 0.55, 2.45, color), ...[-1, 1].flatMap((k) => [box(0.65, 0.12, 1.5, k * 0.9, 0.35, 0.3, '#fbf7ee'), box(0.65, 0.6, 0.12, k * 0.9, 0.6, -0.5, '#fbf7ee'), box(0.5, 0.3, 1.2, k * 0.9, 0.15, 0.3, '#8a6a48')])]);
      parts.push({ x, z, g: g.rotateY(turn).translate(x, y, z) });
    }
    if (parts.length) add(mergeGeometries(parts.map((p) => p.g)));
  },
  // Leihboote vor dem Steg
  steinbruecker(lake, add) {
    const parts = [], colors = ['#f2b134', '#2b7fc4', '#e4572e', '#fbf7ee', '#2a9d74'];
    // vom Steg aus zur Seemitte gehen, bis genug Wasser da ist
    let [x, z] = [49.4, 123], k = 0;
    while (lake.field.at(x, z) > -5 && k++ < 40) { const gx = lake.field.at(x + 3, z) - lake.field.at(x - 3, z), gz = lake.field.at(x, z + 3) - lake.field.at(x, z - 3), l = Math.hypot(gx, gz) || 1; x -= gx / l; z -= gz / l; }
    for (let i = 0; i < 5; i++) {
      const bx = x + (i - 2) * 1.2, bz = z + (i - 2) * 2.6;
      if (lake.field.at(bx, bz) > -1.5) continue;
      const c = colors[i];
      parts.push(mergeGeometries([box(0.5, 0.45, 2.7, -0.65, 0.1, 0, c), box(0.5, 0.45, 2.7, 0.65, 0.1, 0, c), box(1.5, 0.12, 2, 0, 0.35, 0.1, '#fbf7ee'), box(1.3, 0.55, 0.15, 0, 0.7, 0.75, c), box(1.3, 0.12, 0.5, 0, 0.5, 0.5, c)]).rotateY(1.2 + i * 0.07).translate(bx, 0, bz));
    }
    if (parts.length) add(mergeGeometries(parts));
  },
};
function paint(g, color) { const c = C(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
