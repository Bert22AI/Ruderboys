// Lustige Kleinigkeiten am Wasser, nur im Anime-Stil zu sehen:
// ein Angler im Kahn, der über die Störung schimpft, treibende Bierkisten und schräge Schilder am Ufer.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, tinted, hash } from './formen.js';
import { ANIME } from './anime.js';

const INK = '#1d1611';
const ball = (r, x, y, z, color, sx = 1, sy = 1, sz = 1) => tinted(new THREE.SphereGeometry(r, 12, 9).scale(sx, sy, sz).translate(x, y, z), color);
const stick = (r, len, color) => tinted(new THREE.CylinderGeometry(r, r, len, 6), color);

// Kahn mit Angler. Der Angler schaut nach −X, dorthin hängt auch die Angel.
function anglerGeometry() {
  const rodLen = 3.4, tilt = 1.0, hand = new THREE.Vector3(-0.45, 0.95, 0.18);
  const tip = hand.clone().add(new THREE.Vector3(-Math.sin(tilt), Math.cos(tilt), 0).multiplyScalar(rodLen));
  const parts = [
    // Kahn
    box(1.5, 0.42, 3.0, 0, 0.08, 0, '#9a6236'), box(1.1, 0.4, 0.6, 0, 0.1, 1.75, '#9a6236'), box(1.1, 0.4, 0.6, 0, 0.1, -1.75, '#9a6236'),
    box(0.1, 0.12, 3.0, 0.72, 0.32, 0, '#6b3f1f'), box(0.1, 0.12, 3.0, -0.72, 0.32, 0, '#6b3f1f'), box(1.4, 0.1, 0.3, 0, 0.3, 0, '#c8a070'),
    box(0.06, 0.06, 1.8, 0.5, 0.36, -0.4, '#c8a070'), // Ruder liegt quer im Boot
    // Angler: dicker Bauch, dicker Kopf, Knollennase
    ball(0.45, 0, 0.78, 0, '#56763c', 1, 1.1, 0.95), ball(0.17, -0.3, 0.45, -0.2, '#3d4a5c', 1.6, 0.8, 1), ball(0.17, -0.3, 0.45, 0.2, '#3d4a5c', 1.6, 0.8, 1),
    ball(0.15, -0.62, 0.33, -0.2, '#2b2b2b', 1.5, 0.7, 1), ball(0.15, -0.62, 0.33, 0.2, '#2b2b2b', 1.5, 0.7, 1), // Gummistiefel
    ball(0.11, hand.x, hand.y, hand.z, '#efc09c'), ball(0.11, -0.4, 0.9, -0.28, '#efc09c'),
    ball(0.33, -0.02, 1.45, 0, '#efc09c'),
    ball(0.18, -0.36, 1.38, 0, '#e78670', 1.15, 0.95, 1),                         // Nase
    ball(0.08, -0.27, 1.56, -0.12, '#ffffff'), ball(0.08, -0.27, 1.56, 0.12, '#ffffff'),
    ball(0.035, -0.34, 1.55, -0.11, INK), ball(0.035, -0.34, 1.55, 0.11, INK),
    box(0.05, 0.035, 0.16, -0.3, 1.66, -0.12, INK), box(0.05, 0.035, 0.16, -0.3, 1.66, 0.12, INK), // grimmige Brauen
    tinted(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 14).translate(-0.02, 1.68, 0), '#7a7440'),
    tinted(new THREE.CylinderGeometry(0.24, 0.3, 0.26, 12).translate(-0.02, 1.82, 0), '#7a7440'),
    // Angel, Schnur, Pose
    stick(0.025, rodLen, '#3a2a1a').rotateZ(tilt).translate((hand.x + tip.x) / 2, (hand.y + tip.y) / 2, hand.z),
    stick(0.008, tip.y, '#e8e8e8').translate(tip.x, tip.y / 2, hand.z),
    ball(0.1, tip.x, 0.08, hand.z, '#e23b2e', 1, 1.3, 1), ball(0.07, tip.x, 0.2, hand.z, '#ffffff'),
    // Bierflasche auf der Bank
    tinted(new THREE.CylinderGeometry(0.07, 0.07, 0.24, 8).translate(0.35, 0.47, 0.75), '#6b3a12'),
    tinted(new THREE.CylinderGeometry(0.025, 0.05, 0.12, 8).translate(0.35, 0.65, 0.75), '#6b3a12'),
  ];
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

// Bierkiste mit Flaschenhälsen, treibt halb im Wasser
function crateGeometry() {
  const parts = [box(0.72, 0.42, 0.5, 0, 0, 0, '#d1392c'), box(0.74, 0.08, 0.52, 0, 0.18, 0, '#f2c230')];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    const x = -0.26 + i * 0.173, z = -0.15 + j * 0.15;
    if (hash(i, j) < 0.25) continue; // ein paar sind schon leer getrunken
    parts.push(tinted(new THREE.CylinderGeometry(0.025, 0.04, 0.2, 6).translate(x, 0.3, z), '#5a3412'), tinted(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 6).translate(x, 0.41, z), '#f2c230'));
  }
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

const SAYINGS = [
  'Ey! Ihr verscheucht\nmir die Fische!', 'Leise! Die beißen\ngerade so schön!', 'Rudern? Bei DEM\nWetter? Spinner!',
  'Geht das nicht\nein bisschen leiser?', 'Hier ist\nAngelrevier!', 'Mach mal Pause,\nJunge!',
];
const SIGNS = [
  'Füttern der Ruderer\nverboten!', 'Achtung!\nFreilaufende Enten', 'Kiosk 2 km\nNur noch Fanta', 'Wer rudert,\nsündigt nicht',
  'Bitte nicht\ndie Fische ärgern', 'Langsam!\nHier spielen Frösche', 'Rudern auf\neigene Gefahr', 'Baden nur\nmit Badekappe',
];

// Text erst zeichnen, wenn die Comic-Schrift geladen ist
function whenFont(draw) { draw(); document.fonts?.load('40px Bangers').then(draw, () => {}); }

function signTexture(text) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  whenFont(() => {
    const g = c.getContext('2d');
    g.fillStyle = '#fff3c4'; g.fillRect(0, 0, 512, 256);
    g.lineWidth = 14; g.strokeStyle = INK; g.strokeRect(7, 7, 498, 242);
    g.fillStyle = INK; g.font = '64px Bangers, "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const lines = text.split('\n');
    lines.forEach((l, i) => g.fillText(l, 256, 128 + (i - (lines.length - 1) / 2) * 76));
    t.needsUpdate = true;
  });
  return t;
}

// Sprechblase auf eine Zeichenfläche malen
function bubbleTexture(text, w = 512, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.font = `${Math.round(h * 0.26)}px Bangers, "Barlow Condensed", sans-serif`;
  const lines = text.split('\n'), tw = Math.min(w - 40, Math.max(...lines.map((l) => g.measureText(l).width)) + 56), th = h * 0.28 * lines.length + 34;
  const x = (w - tw) / 2, y = 8;
  g.lineWidth = 9; g.strokeStyle = '#1d1611'; g.fillStyle = '#fffdf3'; g.lineJoin = 'round';
  g.beginPath(); g.ellipse(w / 2, y + th / 2, tw / 2, th / 2, 0, 0, Math.PI * 2);
  g.moveTo(w / 2 - 22, y + th - 6); g.lineTo(w / 2 - 34, h - 8); g.lineTo(w / 2 + 14, y + th - 4);
  g.stroke(); g.fill();
  g.fillStyle = '#1d1611'; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, w / 2, y + th / 2 + (i - (lines.length - 1) / 2) * h * 0.27));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const bubbles = new Map();
function bubble(text) {
  if (!bubbles.has(text)) {
    let tex;
    whenFont(() => { const fresh = bubbleTexture(text); if (!tex) tex = fresh; else { tex.image = fresh.image; tex.needsUpdate = true; } });
    bubbles.set(text, new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false }));
  }
  return bubbles.get(text);
}

export class Gags {
  items = [];
  #geo = null;
  constructor(mat, layer) { this.mat = mat; this.layer = layer; }
  get geo() { return (this.#geo ??= { angler: anglerGeometry(), crate: crateGeometry() }); }

  // Alle drei hängen eine Gruppe an home und geben sie zurück. own sammelt, was später weg muss.
  angler(seed, home) {
    const g = new THREE.Group(), m = new THREE.Mesh(this.geo.angler, this.mat);
    m.scale.setScalar(1.5); // alles etwas größer als im echten Leben
    const say = new THREE.Sprite(bubble(SAYINGS[Math.floor(hash(seed, 3) * SAYINGS.length)]));
    say.center.set(0.35, 0); say.scale.set(7, 3.5, 1); say.position.set(-0.6, 3.3, 0); say.visible = false; say.layers.set(this.layer);
    g.add(m, say);
    home.add(g); this.items.push({ g, home, body: m, say, bob: hash(seed) * 6, kind: 'angler' });
    return g;
  }
  crate(seed, home) {
    const g = new THREE.Group(), m = new THREE.Mesh(this.geo.crate, this.mat);
    m.scale.setScalar(2); g.add(m);
    home.add(g); this.items.push({ g, home, body: m, bob: hash(seed) * 6, kind: 'crate' });
    return g;
  }
  sign(seed, home, own) {
    const g = new THREE.Group(), tex = signTexture(SIGNS[Math.floor(hash(seed, 5) * SIGNS.length)]);
    const face = new THREE.MeshBasicMaterial({ map: tex }), plate = new THREE.PlaneGeometry(3.6, 1.8), post = box(0.16, 3.2, 0.12, 0, 1.2, 0, '#8a6a48');
    own.push(tex, face, plate, post);
    for (const r of [0, Math.PI]) { const p = new THREE.Mesh(plate, face); p.rotation.y = r; p.position.set(0, 2.6, r ? -0.08 : 0.08); g.add(p); }
    g.add(new THREE.Mesh(post, this.mat));
    home.add(g); this.items.push({ g, home, kind: 'sign' });
    return g;
  }

  // at: Ort des eigenen Bootes in Weltkoordinaten
  update(time, at) {
    const on = !!ANIME.value, p = new THREE.Vector3();
    this.items = this.items.filter((i) => i.home.parent); // weggeräumte Uferabschnitte und Seen vergessen
    for (const i of this.items) {
      i.g.visible = on;
      if (!on || !i.body) continue;
      const t = time * 1.6 + i.bob;
      i.body.position.y = i.kind === 'crate' ? -0.16 + Math.sin(t) * 0.07 : Math.sin(t) * 0.04;
      i.body.rotation.set(Math.sin(t * 0.8) * 0.06, i.kind === 'crate' ? time * 0.1 + i.bob : 0, Math.cos(t * 0.9) * 0.05);
      if (i.say) { i.g.getWorldPosition(p); i.say.visible = Math.hypot(p.x - at.x, p.z - at.z) < 60; }
    }
  }
}
