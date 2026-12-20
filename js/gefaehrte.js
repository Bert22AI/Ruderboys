// Aufblasbare Gefährte. Der Ruderer sitzt wie im Einer bei z = 0 und blickt nach +Z.
// Die Tiere sind hier mit dem Kopf nach +Z gebaut; boat.js dreht sie in Fahrtrichtung (-Z).
import * as THREE from 'three';

export const CRAFTS = { einer: 'Rennboot', ente: 'Gummiente', matratze: 'Luftmatratze', einhorn: 'Einhorn' };
export const craftKey = (k) => (Object.hasOwn(CRAFTS, k) ? k : 'einer');

const rubber = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.28 });
const RAINBOW = ['#f0527a', '#f79a3e', '#f9d84a', '#5cc98a', '#4aa8e0', '#9a6fd6'];

class Oval extends THREE.Curve {
  constructor(a, b, y) { super(); this.a = a; this.b = b; this.y = y; }
  getPoint(t, out = new THREE.Vector3()) { const w = t * Math.PI * 2; return out.set(Math.cos(w) * this.a, this.y, Math.sin(w) * this.b); }
}

// mesh(geometrie, material) hängt ein Teil an das Boot und gibt es zurück.
export function buildCraft(key, color, add) {
  let front = 0; // Hals und Kopf rücken nach vorn, damit der Bordcomputer davor Platz hat
  const mesh = (geo, mat) => add(front ? geo.translate(0, 0, front) : geo, mat);
  const team = rubber(color);
  const ball = (mat, x, y, z, sx, sy = sx, sz = sx) => { const m = add(new THREE.SphereGeometry(1, 28, 20), mat); m.position.set(x, y, z + front); m.scale.set(sx, sy, sz); return m; };
  const tube = (mat, pts, r) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 24, r, 16), mat);
  const ring = (mat, floor) => {
    mesh(new THREE.TubeGeometry(new Oval(0.6, 1.3, 0.07), 72, 0.225, 18, true), mat);
    const f = mesh(new THREE.CircleGeometry(1, 44).rotateX(-Math.PI / 2), floor); f.scale.set(0.52, 1, 1.22); f.position.y = 0.045;
  };
  const eye = (x, y, z, r) => { ball(black, x, y, z, r); ball(white, x * 1.06, y + r * 0.45, z + r * 0.6, r * 0.38); };
  const black = rubber('#1c2024'), white = rubber('#fffdf8');

  if (key === 'ente') {
    const yellow = rubber('#ffd21f'), beak = rubber('#f5821f');
    ring(yellow, rubber('#ffe474'));
    front = 0.25;
    ball(yellow, 0, 0.24, 1.38, 0.36, 0.32, 0.34);
    ball(yellow, 0, 0.66, 1.52, 0.27, 0.26, 0.27);
    const band = add(new THREE.TorusGeometry(0.225, 0.045, 12, 32), team); band.position.set(0, 0.44, 1.47 + front); band.rotation.x = Math.PI / 2 - 0.2;
    ball(beak, 0, 0.64, 1.82, 0.15, 0.045, 0.14); ball(beak, 0, 0.585, 1.79, 0.12, 0.035, 0.11);
    for (const s of [-1, 1]) { eye(s * 0.14, 0.74, 1.72, 0.045); const w = ball(yellow, s * 0.74, 0.16, -0.5 - front, 0.13, 0.17, 0.4); w.rotation.x = 0.2; }
    const tail = add(new THREE.ConeGeometry(0.2, 0.5, 20), yellow); tail.position.set(0, 0.36, -1.46); tail.rotation.x = -0.75;
  } else if (key === 'einhorn') {
    const pink = rubber('#ffc3dc'), gold = new THREE.MeshStandardMaterial({ color: '#ffc93c', roughness: 0.25, metalness: 0.35 }), mane = RAINBOW.map(rubber);
    ring(white, pink);
    front = 0.25;
    ball(white, 0, 0.2, 1.3, 0.34, 0.28, 0.32);
    tube(white, [[0, 0.15, 1.3], [0, 0.45, 1.5], [0, 0.78, 1.56]], 0.17);
    const head = ball(white, 0, 0.84, 1.68, 0.185, 0.19, 0.28); head.rotation.x = 0.35;
    ball(pink, 0, 0.75, 1.88, 0.145, 0.135, 0.14);
    const horn = add(new THREE.ConeGeometry(0.055, 0.42, 16), gold); horn.position.set(0, 1.18, 1.76 + front); horn.rotation.x = 0.35;
    for (const s of [-1, 1]) {
      const ear = add(new THREE.ConeGeometry(0.06, 0.17, 12), white); ear.position.set(s * 0.125, 1.04, 1.6 + front); ear.rotation.z = -s * 0.3;
      eye(s * 0.155, 0.88, 1.77, 0.036);
      const wing = ball(team, s * 0.74, 0.16, -0.5 - front, 0.12, 0.17, 0.4); wing.rotation.x = 0.2;
    }
    // Regenbogenmähne auf der Seite zum Ruderer, dazu der Schweif
    [[1.03, 1.6], [0.93, 1.47], [0.8, 1.4], [0.66, 1.37], [0.52, 1.31], [0.39, 1.22]].forEach(([y, z], i) => ball(mane[i], i % 2 ? 0.035 : -0.035, y, z, 0.105));
    front = -0.1;
    mane.forEach((m, i) => { const x = (i - 2.5) * 0.06; tube(m, [[x, 0.2, -1.3], [x * 1.5, 0.48, -1.5], [x * 2.1, 0.36, -1.72], [x * 2.6, 0.08, -1.8]], 0.04); });
  } else {
    // Luftmatratze: Längsschläuche in Bootsfarbe und Weiß, Kopfkissen hinter dem Rücken
    for (let i = -3; i <= 3; i++) { const m = mesh(new THREE.CapsuleGeometry(0.1, 2.55, 6, 16), i % 2 ? white : team); m.rotation.x = Math.PI / 2; m.position.set(i * 0.165, 0.015, 0); }
    const edge = mesh(new THREE.CapsuleGeometry(0.1, 0.86, 8, 18), white); edge.rotation.z = Math.PI / 2; edge.position.set(0, 0.17, -1.22); edge.scale.set(1.15, 1, 1.9);
    const valve = mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.05, 12), black); valve.position.set(0.33, 0.13, 1.2);
  }
}
