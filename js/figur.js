// Varianten der Anime-Figur: Farbe des Trainingsanzugs, Haarfarbe, Frisur.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Bild einer Textur Pixel für Pixel umfärben und als neue Textur zurückgeben.
function repaint(tex, fn) {
  const img = tex.image, c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data, hsl = {}, col = new THREE.Color();
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue;
    col.setRGB(p[i] / 255, p[i + 1] / 255, p[i + 2] / 255).getHSL(hsl);
    if (!fn(hsl, col)) continue;
    p[i] = col.r * 255; p[i + 1] = col.g * 255; p[i + 2] = col.b * 255;
  }
  g.putImageData(d, 0, 0);
  const t = tex.clone(); t.image = c; t.needsUpdate = true;
  return t;
}

// Alle Bildtexturen eines Materials mit derselben Regel umfärben.
function repaintMaterial(m, fn) {
  if (fn.measure && m.map?.image) { repaint(m.map, fn); fn.measure = false; }
  const done = new Map();
  for (const key of ['map', 'shadeMultiplyTexture']) {
    const t = m[key]; if (!t?.image) continue;
    if (!done.has(t)) done.set(t, repaint(t, fn));
    m[key] = done.get(t);
  }
  m.needsUpdate = true;
}

// Kräftig gefärbte Teile (die blaue Jacke) auf einen neuen Farbton drehen; Weiß und Streifen bleiben.
const suit = (hue, sat = 1, light = 1) => (h, c) => {
  if (h.s < 0.3 || h.l < 0.06 || h.l > 0.9) return false;
  c.setHSL(hue, Math.min(1, h.s * sat), Math.min(0.95, h.l * light)); return true;
};
// Helligkeit relativ zum Mittelwert der Textur, damit helle und dunkle Vorlagen gleich wirken.
const hairTint = (base) => {
  const t = new THREE.Color().setHex(parseInt(base.slice(1), 16), THREE.LinearSRGBColorSpace); let avg = 0, n = 0;
  const fn = (h, c) => {
    if (fn.measure) { avg += h.l; n++; return false; }
    const f = Math.min(1.5, h.l / Math.max(0.05, avg / n));
    c.setRGB(Math.min(1, t.r * f), Math.min(1, t.g * f), Math.min(1, t.b * f)); return true;
  };
  fn.measure = true; return fn;
};

export const LOOKS = {
  blau: {},
  rot: { suit: [0.0, 1, 1.05], hair: '#2a1a12' },
  gruen: { suit: [0.36, 0.9, 1], hair: '#5e5e62', frisur: 'laenger' },
  orange: { suit: [0.07, 1.1, 1.15], hair: '#1a1a1e', hut: 'kappe', hutFarbe: '#2f5fc4' },
  lila: { suit: [0.78, 0.9, 1.1], hair: '#68686c' },
  tuerkis: { suit: [0.5, 1, 1.1], hair: '#3b2414', frisur: 'locken' },
};

export function applyLook(vrm, look, headLayer) {
  if (!look) return;
  const mats = [], meshes = [];
  vrm.scene.traverse((o) => { if (o.isMesh) { meshes.push(o); for (const m of [].concat(o.material)) mats.push(m); } });
  const named = (part) => mats.filter((m) => m.name.includes(part));
  if (look.suit) for (const m of named('Tops_')) repaintMaterial(m, suit(...look.suit));
  const ownHair = meshes.filter((o) => [].concat(o.material).every((m) => m.name.includes('_HAIR') && !m.name.includes('HairBack')));
  const head = vrm.humanoid.getRawBoneNode('head');

  const F = headFrame(vrm, head, ownHair, headLayer);
  if (look.frisur === 'laenger') longer(ownHair, F);
  if (look.frisur === 'locken') { addCurls(F, look.hair || '#3b2414'); hide(ownHair); }
  if (look.hut === 'kappe') { addCap(F, look.hutFarbe); hide(ownHair); }
  if (look.hair) for (const m of [...named('Hair_00'), ...named('HairBack')]) if (!m.userData.tinted) { repaintMaterial(m, hairTint(look.hair)); m.userData.tinted = true; }
}

// Eigene Haare ausblenden (über das Material, weil die Ego-Sicht Kopien der Meshes anlegt)
function hide(list) {
  const off = (m) => { const c = m.clone(); c.visible = false; return c; };
  for (const o of list) o.material = Array.isArray(o.material) ? o.material.map(off) : off(o.material);
}

// Maße des Kopfes aus den eigenen Haaren und Hilfsfunktion zum Anhängen an den Kopfknochen
function headFrame(vrm, head, ownHair, headLayer) {
  vrm.scene.updateMatrixWorld(true);
  const box = new THREE.Box3(); for (const o of ownHair) box.expandByObject(o);
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const r = size.x * 0.53 / vrm.scene.scale.x;
  const put = (g, x, y, z) => { // Punkt in Weltkoordinaten der Ruhehaltung
    g.traverse((m) => { if (m.isMesh) { m.layers.set(headLayer); m.castShadow = true; } });
    g.position.copy(head.worldToLocal(new THREE.Vector3(x, y, z)));
    g.scale.setScalar(vrm.scene.scale.x / head.getWorldScale(new THREE.Vector3()).x);
    head.add(g);
  };
  return { box, size, center, r, put };
}
const toon = (c) => new THREE.MeshToonMaterial({ color: new THREE.Color().setStyle(c, THREE.SRGBColorSpace), side: THREE.DoubleSide });

// Ruderkappe mit Schirm
function addCap(F, color) {
  const { r, box, size, center } = F, mat = toon(color), cap = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), mat);
  dome.scale.set(1, 0.85, 1.1);
  const visor = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.95, r * 0.95, r * 0.05, 24, 1, false, -Math.PI * 0.42, Math.PI * 0.84), mat);
  visor.scale.z = 1.6; visor.position.set(0, r * 0.02, r * 0.35); visor.rotation.x = 0.12;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.005, r * 1.005, r * 0.12, 24, 1, true), toon('#f2f2f2'));
  band.scale.z = 1.1; band.position.y = r * 0.06;
  cap.add(dome, visor, band);
  F.put(cap, center.x, box.max.y - size.x * 0.5 * 0.92, center.z - size.z * 0.03);
}

// Längere Haare: hinten und an den Seiten nach unten verlängern, der Pony bleibt wie er ist
function longer(ownHair, F, k = 0.5) {
  const { box, size, center } = F, top = box.max.y, ss = THREE.MathUtils.smoothstep;
  for (const o of ownHair) {
    const g = o.geometry = o.geometry.clone(), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const kz = (p.getZ(i) - center.z) / (size.z / 2), depth = (top - p.getY(i)) / size.y;
      const w = (1 - ss(kz, -0.1, 0.5)) * ss(depth, 0.25, 0.6);
      p.setY(i, p.getY(i) - w * k * (depth - 0.25) * size.y);
      p.setX(i, center.x + (p.getX(i) - center.x) * (1 + 0.05 * w)); p.setZ(i, p.getZ(i) - 0.04 * w * size.z);
    }
    g.computeVertexNormals();
  }
}

// Wuschellocken: viele kleine Kugeln auf der Kopfform, Gesicht bleibt frei
function addCurls(F, color, seed = 7) {
  const { r, center, size } = F, geos = [];
  let rnd = seed; const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const rx = size.x * 0.47, ry = size.y * 0.5, rz = size.z * 0.5;
  for (let i = 0; i < 260; i++) {
    const u = rand() * 2 - 1, a = rand() * Math.PI * 2, q = Math.sqrt(1 - u * u);
    const d = new THREE.Vector3(q * Math.cos(a), u, q * Math.sin(a));
    if (d.y < -0.45 || (d.z > 0.25 && d.y < 0.3) || (d.y < -0.1 && d.z > -0.2 && Math.abs(d.x) > 0.6 && d.z > 0)) continue;
    const s = r * (0.16 + rand() * 0.12);
    const g = new THREE.IcosahedronGeometry(s, 1);
    g.translate(center.x + d.x * rx * (0.95 + rand() * 0.15), center.y + 0.04 * size.y + d.y * ry * (0.9 + rand() * 0.15), center.z - 0.03 * size.z + d.z * rz * (0.95 + rand() * 0.15));
    geos.push(g);
  }
  const mesh = new THREE.Mesh(mergeGeometries(geos), toon(color)), g = new THREE.Group(); g.add(mesh);
  F.put(g, 0, 0, 0);
}
