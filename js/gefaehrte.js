// Aufblasbare Gefährte. Der Ruderer sitzt wie im Einer bei z = 0 und blickt nach +Z.
// Die Tiere sind hier mit dem Kopf nach +Z gebaut; boat.js dreht sie in Fahrtrichtung (-Z).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CRAFTS = { einer: 'Rennboot', ente: 'Gummiente', matratze: 'Luftmatratze', einhorn: 'Einhorn' };
export const craftKey = (k) => (Object.hasOwn(CRAFTS, k) ? k : 'einer');
export const isAnimal = (k) => k === 'ente' || k === 'einhorn';

const rubber = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.28 });
const RAINBOW = ['#f0527a', '#f79a3e', '#f9d84a', '#5cc98a', '#4aa8e0', '#9a6fd6'];

class Oval extends THREE.Curve {
  constructor(a, b, y) { super(); this.a = a; this.b = b; this.y = y; }
  getPoint(t, out = new THREE.Vector3()) { const w = t * Math.PI * 2; return out.set(Math.cos(w) * this.a, this.y, Math.sin(w) * this.b); }
}

// add(geometrie, material) hängt ein Teil an das Boot. Alle Teile einer Farbe werden zu einem zusammengefasst.
export function buildCraft(key, color, add) {
  const parts = new Map(), dummy = new THREE.Object3D();
  const put = (geo, mat, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], [sx, sy, sz] = [1, 1, 1]) => {
    dummy.position.set(x, y, z); dummy.rotation.set(rx, ry, rz); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
    if (!parts.has(mat)) parts.set(mat, []);
    parts.get(mat).push(geo.applyMatrix4(dummy.matrix));
  };
  const team = rubber(color), black = rubber('#1c2024'), white = rubber('#fffdf8'), blush = rubber('#ff9fb0');
  const ball = (mat, pos, size, rot) => { const fine = Math.max(...size) > 0.15; put(new THREE.SphereGeometry(1, fine ? 30 : 16, fine ? 22 : 12), mat, pos, rot, size); };
  const tube = (mat, pts, r) => put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 20, r, 14), mat);
  const cone = (mat, r, h, pos, rot) => put(new THREE.ConeGeometry(r, h, 18), mat, pos, rot);
  // Fast runder, dicker Schwimmring
  const ring = (mat, floor) => {
    put(new THREE.TubeGeometry(new Oval(0.66, 0.98, 0.07), 72, 0.27, 20, true), mat);
    put(new THREE.CircleGeometry(1, 44), floor, [0, 0.045, 0], [-Math.PI / 2, 0, 0], [0.55, 0.86, 1]);
  };
  // Punkt auf der Oberfläche eines Kopfes, seitlich (Grad) und nach oben (Grad) von der Nase aus
  const on = ([cx, cy, cz], [sx, sy, sz], side, up, out = 1) => {
    const a = THREE.MathUtils.degToRad(side), b = THREE.MathUtils.degToRad(up);
    return [cx + Math.sin(a) * Math.cos(b) * sx * out, cy + Math.sin(b) * sy * out, cz + Math.cos(a) * Math.cos(b) * sz * out];
  };
  const eye = (head, size, side, up, r) => {
    const turn = [0, THREE.MathUtils.degToRad(side), 0], p = on(head, size, side, up, 0.97);
    ball(black, p, [r, r * 1.3, r * 0.55], turn);
    ball(white, on(p, [r, r * 1.3, r * 0.55], side - 22, 34, 0.86), [r * 0.36, r * 0.4, r * 0.3], turn);
  };
  // Angelegter Flügel mit drei Federn
  const wing = (mat, tip, s) => {
    ball(mat, [s * 0.86, 0.22, -0.22], [0.13, 0.19, 0.34], [0.25, 0, s * -0.15]);
    [[0.29, -0.48, 0.18], [0.2, -0.52, 0.18], [0.11, -0.48, 0.15]].forEach(([y, z, l], i) => ball(i ? mat : tip, [s * 0.87, y, z], [0.07, 0.08, l], [0.32 - i * 0.12, 0, 0]));
  };

  if (key === 'ente') {
    const yellow = rubber('#ffd21f'), beak = rubber('#f5821f');
    const head = [0, 0.84, 1.2], size = [0.34, 0.33, 0.34];
    ring(yellow, rubber('#ffe474'));
    ball(yellow, [0, 0.27, 1.04], [0.46, 0.36, 0.34]);
    ball(yellow, head, size);
    put(new THREE.TorusGeometry(0.265, 0.055, 12, 36), team, [0, 0.555, 1.14], [Math.PI / 2 - 0.12, 0, 0]);
    for (const s of [-1, 1]) ball(team, [s * 0.1, 0.5, 1.43], [0.1, 0.075, 0.045], [0, s * 0.25, s * 0.35]); // Schleife
    ball(team, [0, 0.5, 1.45], [0.04, 0.045, 0.045]);
    ball(beak, [0, 0.82, 1.56], [0.175, 0.05, 0.16], [-0.16, 0, 0]);
    ball(beak, [0, 0.76, 1.52], [0.135, 0.04, 0.13], [0.12, 0, 0]);
    for (const s of [-1, 1]) {
      eye(head, size, s * 36, 20, 0.058);
      ball(blush, on(head, size, s * 52, -10, 0.94), [0.06, 0.045, 0.035], [0, s * 0.9, 0]);
      wing(yellow, team, s);
    }
    // Schopf und Bürzel
    tube(yellow, [[0, 1.13, 1.2], [0, 1.25, 1.16], [0, 1.27, 1.06]], 0.035); ball(yellow, [0, 1.27, 1.06], [0.037, 0.037, 0.037]);
    tube(yellow, [[0.05, 1.13, 1.2], [0.08, 1.21, 1.17], [0.1, 1.22, 1.1]], 0.028); ball(yellow, [0.1, 1.22, 1.1], [0.03, 0.03, 0.03]);
    ball(yellow, [0, 0.27, -1.12], [0.3, 0.2, 0.26], [0.5, 0, 0]);
    for (const s of [-1, 0, 1]) ball(yellow, [s * 0.09, s ? 0.42 : 0.46, -1.31], [0.085, s ? 0.17 : 0.21, 0.08], [-0.65, 0, -s * 0.35]);
  } else if (key === 'einhorn') {
    const pink = rubber('#ffc3dc'), gold = new THREE.MeshStandardMaterial({ color: '#ffc93c', roughness: 0.25, metalness: 0.35 }), mane = RAINBOW.map(rubber);
    const head = [0, 0.93, 1.2], size = [0.265, 0.27, 0.3];
    ring(white, pink);
    ball(white, [0, 0.25, 1.04], [0.42, 0.34, 0.33]);
    tube(white, [[0, 0.2, 1.04], [0, 0.5, 1.08], [0, 0.85, 1.16]], 0.215);
    ball(white, head, size, [0.2, 0, 0]);
    ball(pink, [0, 0.83, 1.44], [0.2, 0.165, 0.17]);
    put(new THREE.TorusGeometry(0.235, 0.04, 12, 36), team, [0, 0.52, 1.085], [Math.PI / 2 - 0.15, 0, 0]);
    ball(gold, [0, 0.46, 1.34], [0.055, 0.055, 0.055]); // Glöckchen
    // Horn mit Rillen
    cone(gold, 0.065, 0.36, [0, 1.34, 1.33], [0.35, 0, 0]);
    for (let i = 0; i < 4; i++) put(new THREE.TorusGeometry(0.056 - i * 0.012, 0.011, 8, 20), gold, [0, 1.215 + i * 0.07, 1.285 + i * 0.0255], [Math.PI / 2 + 0.35, 0, 0]);
    for (const s of [-1, 1]) {
      cone(white, 0.085, 0.2, [s * 0.19, 1.2, 1.12], [-0.1, 0, -s * 0.4]);
      cone(pink, 0.05, 0.14, [s * 0.188, 1.19, 1.16], [-0.1, 0, -s * 0.4]);
      eye(head, size, s * 50, 14, 0.052);
      ball(black, [s * 0.075, 0.87, 1.595], [0.017, 0.022, 0.014]);
      ball(blush, on(head, size, s * 66, -18, 0.95), [0.055, 0.04, 0.03], [0, s * 1.15, 0]);
      wing(white, team, s);
    }
    // Regenbogenmähne auf der Seite zum Ruderer, Stirnlocken und Schweif
    [[1.19, 1.1], [1.1, 0.98], [0.95, 0.93], [0.79, 0.92], [0.63, 0.91], [0.48, 0.88]].forEach(([y, z], i) => ball(mane[i], [i % 2 ? 0.05 : -0.05, y, z], [0.14, 0.115, 0.105]));
    [[-0.085, 1.16, 1.3], [0.085, 1.17, 1.29], [0, 1.2, 1.2]].forEach((p, i) => ball(mane[i * 2], p, [0.08, 0.065, 0.085]));
    mane.forEach((m, i) => {
      const x = (i - 2.5) * 0.055, end = [x * 2.4, 0.17 + Math.abs(i - 2.5) * 0.03, -1.5];
      tube(m, [[x * 0.6, 0.25, -1.1], [x * 1.4, 0.5, -1.23], [x * 2.1, 0.44, -1.42], end], 0.055); ball(m, end, [0.058, 0.058, 0.058]);
    });
  } else {
    // Luftmatratze: Längsschläuche in Bootsfarbe und Weiß, Kopfkissen hinter dem Rücken
    for (let i = -3; i <= 3; i++) put(new THREE.CapsuleGeometry(0.1, 2.55, 6, 16), i % 2 ? white : team, [i * 0.165, 0.015, 0], [Math.PI / 2, 0, 0]);
    put(new THREE.CapsuleGeometry(0.1, 0.86, 8, 18), white, [0, 0.17, -1.22], [0, 0, Math.PI / 2], [1.15, 1, 1.9]);
    put(new THREE.CylinderGeometry(0.022, 0.026, 0.05, 12), black, [0.33, 0.13, 1.2]);
  }
  for (const [mat, list] of parts) add(mergeGeometries(list), mat);
}
