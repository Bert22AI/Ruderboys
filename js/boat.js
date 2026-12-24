// Ein Einer mit animiertem Ruderer. Fahrtrichtung ist -Z, der Ruderer blickt nach +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { buildCraft, craftKey, isAnimal } from './gefaehrte.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { applyLook } from './figur.js';
import { ANIME } from './anime.js';

// ---------- Anime-Figur aus VRoid (VRM) ----------
// Die Datei wird einmal geladen; jedes Boot baut daraus seine eigene Figur.
let riderFile = null;
export async function loadRider(url) { try { riderFile = await (await fetch(url)).arrayBuffer(); } catch { riderFile = null; } }
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];

// Haut unter der Kleidung weglassen: Bei stark gebeugten Knien und Hüften schaut sie sonst durch die Hose.
// Sichtbar bleiben nur Hände, Hals und Kopf.
function hideCoveredSkin(vrm) {
  const keep = new Set();
  for (const name of Object.keys(vrm.humanoid.humanBones)) if (/Hand|Thumb|Index|Middle|Ring|Little|neck|head/.test(name)) keep.add(vrm.humanoid.getRawBoneNode(name));
  vrm.scene.traverse((o) => {
    if (!o.isSkinnedMesh || ![].concat(o.material).some((m) => /Body_\d+_SKIN/.test(m.name)) || !o.geometry.index) return;
    const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, idx = g.index.array, bones = o.skeleton.bones;
    const main = (v) => { let best = 0; for (let k = 1; k < 4; k++) if (sw.getComponent(v, k) > sw.getComponent(v, best)) best = k; return bones[si.getComponent(v, best)]; };
    const out = [];
    for (let t = 0; t < idx.length; t += 3) if (keep.has(main(idx[t])) || keep.has(main(idx[t + 1])) || keep.has(main(idx[t + 2]))) out.push(idx[t], idx[t + 1], idx[t + 2]);
    g.setIndex(out); const n = g.groups.length; g.clearGroups(); for (let k = 0; k < n; k++) g.addGroup(0, out.length, k); // Haut und Umriss
  });
}

export const HEAD_LAYER = 1; // Kopf: in der Ego-Sicht ausgeblendet
export const EGO_LAYER = 9;  // Körper der eigenen Anime-Figur ohne Kopf: nur in der Ego-Sicht
const HOLD = 0.97;           // Auslage, kurz vor dem Wasserfassen
const DRIVE = 0.38;          // Anteil des Durchzugs am Schlag
const UP = new THREE.Vector3(0, 1, 0);
const DRV = { bq: new THREE.Quaternion(), pq: new THREE.Quaternion(), q: new THREE.Quaternion(), d: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), m: new THREE.Matrix4(),
  up: new THREE.Vector3(0, 1, 0), down: new THREE.Vector3(0, -1, 0), lean: new THREE.Vector3(), o: new THREE.Vector3(), e: new THREE.Vector3(), nk: new THREE.Vector3(0, 0.6, 0.15), hd: new THREE.Vector3(0, 1, 0.12), ax: new THREE.Vector3(1, 0, 0) };
const FOOT_A = new THREE.Vector3(0, Math.cos(0.7), Math.sin(0.7)), FOOT_N = new THREE.Vector3(0, Math.sin(0.7), -Math.cos(0.7)); // Stemmbrett
const GRIP_IN = 0.035; // Hand so weit vor, dass der Griff mitten in der Faust liegt
const PALM0 = new THREE.Vector3(0.07, -0.02, 0);
const INBOARD = 0.72; // Ruder innen kurz genug, dass sich die Griffe nicht überkreuzen
const ss = THREE.MathUtils.smoothstep;
const mix = THREE.MathUtils.lerp;

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.65, ...o });
const SKIN = ['#e8b48e', '#c98d62', '#8d5a3a', '#f0c6a4'];
const HAIR = ['#3a2718', '#171310', '#a8743a', '#5b3a22'];

const shared = {
  dark: std('#20262b', { roughness: 0.5 }),
  carbon: std('#2b2f33', { roughness: 0.35, metalness: 0.3 }),
  metal: std('#c9d0d4', { roughness: 0.3, metalness: 0.7 }),
  white: std('#f4f2ec'),
  grip: std('#3b6fb5', { roughness: 0.9 }),
};

const halfWidth = (z) => 0.27 * Math.cos((Math.min(Math.abs(z) / 4, 1) * Math.PI) / 2) ** 0.8;
const gunwale = (z) => 0.17 + 0.05 * (z / 4) ** 2;

function strip(zs, cols, point, color) {
  const pos = [], col = [], idx = [];
  const c = new THREE.Color();
  zs.forEach((z) => {
    for (let j = 0; j <= cols; j++) {
      pos.push(...point(z, j / cols), z);
      c.set(color(z, j / cols)); col.push(c.r, c.g, c.b);
    }
  });
  const w = cols + 1;
  for (let i = 0; i < zs.length - 1; i++)
    for (let j = 0; j < cols; j++) {
      const a = i * w + j, b = a + w;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

function hullGeometry(team) {
  const hull = strip(range(-4, 4, 48), 14, (z, u) => {
    const a = Math.PI * u, w = halfWidth(z), keel = -0.11 * (1 - (z / 4) ** 4);
    return [w * Math.cos(a), gunwale(z) - (gunwale(z) - keel) * Math.sin(a) ** 0.8];
  }, (z, u) => (Math.sin(Math.PI * u) > 0.62 ? '#f4f2ec' : team));
  const deck = (from, to) => strip(range(from, to, 20), 8, (z, u) => {
    const x = 1 - 2 * u;
    return [-x * halfWidth(z), gunwale(z) + 0.045 * (1 - x * x)];
  }, (z, u) => (Math.abs(u - 0.5) < 0.14 ? team : '#f4f2ec'));
  const floor = strip(range(-1, 1.15, 6), 4, (z, u) => [(2 * u - 1) * halfWidth(z) * 0.95, 0.03], () => '#c9c4b8');
  return mergeGeometries([hull, deck(-4, -1), deck(1.15, 4), floor]);
}

const limbGeo = (r, len) => new THREE.CapsuleGeometry(r, len, 4, 12);
const tmp = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), m: new THREE.Matrix4() };
function between(mesh, a, b) {
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, tmp.a.subVectors(b, a).normalize());
}
// Gelenkpunkt zweier gleich langer Glieder zwischen a und b, gebeugt in Richtung pole.
function joint(out, a, b, len, pole) {
  const dir = tmp.b.subVectors(b, a);
  const d = Math.min(dir.length(), len * 1.999);
  dir.normalize();
  const side = tmp.c.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  return out.copy(a).addScaledVector(dir, d / 2).addScaledVector(side, Math.sqrt(len * len - (d * d) / 4));
}

export class Boat {
  group = new THREE.Group();
  phase = 0.9;
  spm = 0;
  effort = 0; // 0 = Ruhe, 1 = rudert
  hip = new THREE.Vector3();
  neck = new THREE.Vector3();
  blades = [new THREE.Vector3(), new THREE.Vector3()];
  onSplash = null;
  shade = true;   // wirft Schatten
  far = false;    // zu weit weg für die Anime-Figur
  free = false;   // rudert ohne Schlagmeldungen weiter (nur Startseite)
  #pending = 0;
  #go = false;    // Schlag gemeldet, Auslage darf in den Durchzug übergehen
  #wasDrive = false;

  constructor(color, seed = 0, craft = 'einer', look = null) {
    this.look = look;
    this.craft = craftKey(craft);
    this.float = this.craft === 'einer' ? 1 : 2.6; // Aufblasbares schaukelt mehr
    this.sway = (seed % 63) / 10;
    this.body = new THREE.Group();
    this.group.add(this.body);
    const mesh = (geo, mat, parent = this.body) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    this.teamMat = std(color);
    const skin = std(SKIN[seed % SKIN.length], { roughness: 0.75 });
    const hair = std(HAIR[(seed >>> 2) % HAIR.length], { roughness: 0.95 });

    if (this.craft === 'einer') this.hull = mesh(hullGeometry(color), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, side: THREE.DoubleSide }));
    else {
      const animal = new THREE.Group(); animal.rotation.y = isAnimal(this.craft) ? Math.PI : 0;
      this.body.add(animal);
      buildCraft(this.craft, color, (geo, mat) => mesh(geo, mat, animal));
    }

    // Ausleger, Rollschienen, Stemmbrett
    const rod = (a, b, r, mat) => { const m = mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8), mat); between(m, a, b); return m; };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    for (const s of [-1, 1]) {
      if (isAnimal(this.craft)) rod(V(s * 0.74, 0.2, 0), V(s * 0.8, 0.34, 0), 0.03, shared.carbon); // Dolle direkt auf dem Schlauch
      else if (this.craft === 'badewanne') rod(V(s * 0.6, 0.31, 0), V(s * 0.8, 0.34, 0), 0.025, shared.metal); // Dolle am Wannenrand
      else {
        rod(V(s * 0.24, 0.19, 0.28), V(s * 0.8, 0.34, 0), 0.014, shared.carbon);
        rod(V(s * 0.24, 0.19, -0.3), V(s * 0.8, 0.34, 0), 0.014, shared.carbon);
      }
      rod(V(s * 0.8, 0.31, 0), V(s * 0.8, 0.43, 0), 0.011, shared.metal);
      rod(V(s * 0.1, 0.085, -0.55), V(s * 0.1, 0.085, 0.3), 0.01, shared.metal);
    }
    const board = mesh(new THREE.BoxGeometry(0.36, 0.3, 0.02), shared.carbon);
    board.position.set(0, 0.17, 0.61); board.rotation.x = 0.7;
    this.seat = mesh(new THREE.BoxGeometry(0.3, 0.035, 0.22), shared.dark);

    // Bordcomputer im Blickfeld der Ego-Sicht
    this.screen = document.createElement('canvas');
    this.screen.width = 320; this.screen.height = 200;
    this.screenTex = new THREE.CanvasTexture(this.screen);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    const unit = new THREE.Group();
    const short = isAnimal(this.craft) || this.craft === 'badewanne', unitZ = short ? 0.94 : 1.12;
    unit.position.set(0, this.craft === 'einer' ? 0.36 : short ? 0.47 : 0.43, unitZ); unit.rotation.set(-0.35, Math.PI, 0);
    this.body.add(unit);
    mesh(new THREE.BoxGeometry(0.25, 0.17, 0.035), shared.dark, unit);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.224, 0.14), new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }));
    face.position.z = 0.0185; unit.add(face);
    rod(V(0, 0.15, unitZ + 0.04), V(0, unit.position.y - 0.075, unitZ + 0.03), 0.012, shared.carbon);

    // Skulls
    this.oars = [-1, 1].map((s) => {
      const g = new THREE.Group();
      const shaft = mesh(new THREE.CylinderGeometry(0.019, 0.023, 2.48, 10), shared.carbon, g);
      shaft.rotation.z = Math.PI / 2; shaft.position.x = 0.51;
      const grip = mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.15, 10), shared.grip, g);
      grip.rotation.z = Math.PI / 2; grip.position.x = -INBOARD;
      const blade = mesh(new THREE.BoxGeometry(0.46, 0.2, 0.014), this.teamMat, g);
      blade.position.set(1.93, -0.01, 0);
      const tip = mesh(new THREE.BoxGeometry(0.09, 0.201, 0.016), shared.white, g);
      tip.position.set(2.12, -0.01, 0);
      g.position.set(s * 0.8, 0.385 + (s > 0 ? 0.015 : 0), 0);
      this.body.add(g);
      return { g, s };
    });

    // Körper
    const part = (r, total, mat) => mesh(limbGeo(r, total - r), mat);
    this.torso = mesh(new THREE.CapsuleGeometry(0.135, 0.34, 6, 18), this.teamMat);
    this.torso.scale.set(1.28, 1, 0.82);
    this.pelvis = mesh(new THREE.SphereGeometry(0.15, 16, 12), shared.dark);
    this.pelvis.scale.set(1.15, 0.75, 0.95);
    this.neckMesh = mesh(new THREE.CylinderGeometry(0.048, 0.055, 0.13, 12), skin);
    this.head = new THREE.Group();
    this.body.add(this.head);
    const skull = mesh(new THREE.SphereGeometry(0.105, 20, 16), skin, this.head); skull.scale.set(0.92, 1.18, 1);
    const cut = mesh(new THREE.SphereGeometry(0.112, 20, 12, 0, 7, 0, 1.55), seed % 3 ? hair : this.teamMat, this.head);
    cut.position.set(0, 0.022, -0.012); cut.scale.set(0.95, 1.12, 1.02);
    if (seed % 3 === 0) { // Schirmmütze
      const visor = mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.01, 20, 1, false, -1.57, 3.14), this.teamMat, this.head);
      visor.position.set(0, 0.045, 0.06); visor.scale.z = 1.3;
    }
    const shades = mesh(new THREE.BoxGeometry(0.165, 0.035, 0.03), shared.dark, this.head); shades.position.set(0, 0.015, 0.088);
    const nose = mesh(new THREE.SphereGeometry(0.018, 8, 8), skin, this.head); nose.position.set(0, -0.015, 0.105);
    for (const m of [this.neckMesh, ...this.head.children]) m.layers.set(HEAD_LAYER);

    this.limbs = [-1, 1].map((s) => ({
      s,
      thigh: part(0.076, 0.46, shared.dark), shin: part(0.05, 0.46, skin), knee: mesh(new THREE.SphereGeometry(0.062, 12, 10), skin),
      upper: part(0.044, 0.3, skin), fore: part(0.036, 0.3, skin), cap: mesh(new THREE.SphereGeometry(0.066, 12, 10), this.teamMat),
      hand: mesh(new THREE.SphereGeometry(0.046, 12, 10), skin),
      shoe: mesh(new THREE.CapsuleGeometry(0.045, 0.15, 4, 10), shared.white),
    }));
    for (const l of this.limbs) {
      l.hand.scale.set(1.1, 0.8, 1.2);
      l.shoe.position.set(l.s * 0.1, 0.17, 0.57); l.shoe.rotation.x = -0.75;
    }

    this.wake = new THREE.Mesh(new THREE.PlaneGeometry(9, 26, 1, 1).rotateX(-Math.PI / 2), wakeMaterial.clone());
    this.wake.position.set(0, 0.025, 12); this.wake.renderOrder = 2;
    this.group.add(this.wake);
    this.pose();
    if (riderFile) this.#addRider();
  }

  async #addRider() {
    const loader = new GLTFLoader().register((p) => new VRMLoaderPlugin(p));
    const vrm = (await loader.parseAsync(riderFile.slice(0), '')).userData.vrm; VRMUtils.rotateVRM0(vrm);
    if (this.disposed) { VRMUtils.deepDispose(vrm.scene); return; }
    vrm.scene.updateMatrixWorld(true);
    applyLook(vrm, this.look, this.own ? HEAD_LAYER : 0);
    hideCoveredSkin(vrm);
    // Nur im eigenen Boot: in der Ego-Sicht Gesicht und Haare weglassen, Arme und Hände bleiben
    if (this.own) vrm.firstPerson?.setup({ firstPersonOnlyLayer: EGO_LAYER, thirdPersonOnlyLayer: HEAD_LAYER });
    vrm.scene.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = this.shade; } });
    const bone = (n) => vrm.humanoid.getNormalizedBoneNode(n), wp = (n) => bone(n).getWorldPosition(new THREE.Vector3());
    vrm.scene.updateMatrixWorld(true);
    const leg = wp('leftUpperLeg').distanceTo(wp('leftLowerLeg')) + wp('leftLowerLeg').distanceTo(wp('leftFoot'));
    vrm.scene.scale.setScalar(0.91 / leg); // Beinlänge passend zu Rollsitz und Stemmbrett
    const ankleH = wp('leftFoot').y, handL = wp('leftHand').distanceTo(wp('leftMiddleProximal')); // in Ruhehaltung, schon skaliert
    this.body.add(vrm.scene);
    // Rumpf und Arme auf Ruderer-Maße strecken (Anime-Figuren haben kurze Oberkörper und lange Beine)
    const raw = (n) => vrm.humanoid.getRawBoneNode(n), s0 = vrm.scene.scale.x;
    vrm.scene.updateMatrixWorld(true);
    const torso = wp('hips').distanceTo(wp('neck')), kt = THREE.MathUtils.clamp(0.5 / torso, 1, 2);
    for (const n of ['spine', 'chest', 'upperChest', 'neck']) raw(n)?.position.multiplyScalar(kt);
    const armL = (wp('leftUpperArm').distanceTo(wp('leftLowerArm')) + wp('leftLowerArm').distanceTo(wp('leftHand'))), ka = THREE.MathUtils.clamp(0.56 / armL, 1, 1.6);
    for (const side of ['left', 'right']) for (const n of ['LowerArm', 'Hand']) raw(side + n).position.multiplyScalar(ka);
    vrm.scene.updateMatrixWorld(true);
    const rp = (n) => raw(n).getWorldPosition(new THREE.Vector3()), len = (a, b) => rp(a).distanceTo(rp(b)) / vrm.scene.scale.x;
    const lens = {}; for (const side of ['left', 'right']) lens[side] = { upper: len(side + 'UpperArm', side + 'LowerArm'), fore: len(side + 'LowerArm', side + 'Hand'), thigh: len(side + 'UpperLeg', side + 'LowerLeg'), shin: len(side + 'LowerLeg', side + 'Foot') };
    vrm.springBoneManager?.setInitState?.();
    this.simple = [this.torso, this.pelvis, this.neckMesh, this.head, ...this.limbs.flatMap((l) => [l.thigh, l.shin, l.knee, l.upper, l.fore, l.cap, l.hand, l.shoe])];
    // Hände zur Faust um den Griff
    for (const side of ['left', 'right']) for (const f of FINGERS) for (const j of ['Proximal', 'Intermediate', 'Distal']) {
      const n = bone(side + f + (f === 'Thumb' && j === 'Proximal' ? 'Metacarpal' : j)); if (!n) continue;
      n.rotation.set(0, f === 'Thumb' ? (side === 'left' ? -0.5 : 0.5) : 0, (f === 'Thumb' ? 0.3 : j === 'Distal' ? 0.7 : j === 'Intermediate' ? 1.25 : 1.05) * (side === 'left' ? -1 : 1));
    }
    this.rider = { vrm, bone, wp, raw, lens, ankleH, handL };
    this.#showRider();
    this.pose();
  }

  // Abstand zum eigenen Boot: Weit weg genügt die einfache Figur, und Schatten sind nur ganz in der Nähe zu sehen.
  setDistance(gap) {
    this.far = gap > (this.far ? 85 : 95);
    const shade = gap < 14;
    if (shade !== this.shade) { this.shade = shade; this.body.traverse((o) => { if (o.isMesh) o.castShadow = shade; }); }
  }

  // Anime-Stil: VRoid-Figur, sonst die einfache Figur aus Grundformen
  #showRider() {
    const on = !!ANIME.value && !this.far;
    if (!this.rider || this.rider.shown === on) return;
    this.rider.shown = on; this.rider.vrm.scene.visible = on;
    for (const m of this.simple) m.visible = !on;
  }

  #drive() { // Knochen der Figur nach der berechneten Ruderhaltung ausrichten
    const { vrm, bone, wp, raw, lens, ankleH } = this.rider, J = this.joints, T = DRV, bq = this.body.getWorldQuaternion(T.bq), pq = T.pq, q = T.q;
    // getWorldQuaternion/-Position rechnen nur die Eltern neu: kein teures Durchrechnen ganzer Teilbäume pro Knochen
    const aim = (name, from, to, rest) => {
      const n = bone(name); n.parent.getWorldQuaternion(pq);
      q.setFromUnitVectors(rest, T.d.subVectors(to, from).normalize()).premultiply(bq); // im Boot rechnen, dann mit dem Boot drehen
      n.quaternion.copy(pq.invert().multiply(q));
    };
    const orient = (name, X, Y) => { // Knochen komplett ausrichten: lokale x- und y-Achse in Bootskoordinaten
      const x = T.x.copy(X).normalize(), y = T.y.copy(Y).addScaledVector(x, -Y.dot(x)).normalize(), z = T.z.crossVectors(x, y);
      const n = bone(name); n.parent.getWorldQuaternion(pq);
      q.setFromRotationMatrix(T.m.makeBasis(x, y, z)).premultiply(bq);
      n.quaternion.copy(pq.invert().multiply(q));
    };
    vrm.scene.position.set(0, 0, 0);
    const h0 = this.body.worldToLocal(wp('hips'));
    vrm.scene.position.copy(J.hip).setX(0).sub(h0); vrm.scene.position.y += 0.03;
    const up = T.up, down = T.down, lean = T.lean.subVectors(J.neck, J.hip).normalize();
    aim('spine', J.hip, J.neck, up); aim('chest', J.hip, J.neck, up);
    aim('neck', T.o, T.e.copy(lean).add(T.nk), up); aim('head', T.o, T.hd, up);
    vrm.humanoid.update();
    const sc = vrm.scene.scale.x, loc = (n, v = new THREE.Vector3()) => this.body.worldToLocal(raw(n).getWorldPosition(v));
    const ik = (a, b, l1, l2, pole) => { // Gelenk zwischen a und b mit festen Knochenlängen
      const dir = b.clone().sub(a), d = Math.min(dir.length(), (l1 + l2) * 0.999); dir.normalize();
      const x = (d * d + l1 * l1 - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
      const side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
      return a.clone().addScaledVector(dir, x).addScaledVector(side, h);
    };
    const palmOf = (side) => loc(side + 'MiddleProximal').add(loc(side + 'MiddleIntermediate')).add(loc(side + 'MiddleDistal')).multiplyScalar(1 / 3);
    const hands = [];
    J.limbs.forEach((l, i) => {
      const side = i === 0 ? 'right' : 'left', s = i === 0 ? -1 : 1, arm = V3(s, 0, 0), L = lens[side];
      // Fuß flach aufs Stemmbrett: Sohle zeigt aufs Brett, Zehen am Brett entlang nach oben
      const ankle = V3(s * 0.1, 0.17, 0.61).addScaledVector(FOOT_N, 0.012 + ankleH).addScaledVector(FOOT_A, -0.05);
      const hipP = loc(side + 'UpperLeg'), knee = ik(hipP, ankle, L.thigh * sc, L.shin * sc, V3(s * 0.75, 1, 0.3)); // Knie leicht nach außen, damit sie in der Auslage neben den Bauch kommen
      aim(side + 'UpperLeg', hipP, knee, down); aim(side + 'LowerLeg', knee, ankle, down);
      orient(side + 'Foot', T.ax, FOOT_N);
      // Hand von oben um den Griff: Handrücken oben, Finger nach vorn und um den Griff gekrümmt.
      // Die Faust sitzt genau auf dem Griff: Abstand Handgelenk-Faust ist in Handrichtung immer gleich.
      const sh = loc(side + 'UpperArm'), grip = l.hand, fwd = grip.clone().sub(sh).setY(0).normalize(), cr = fwd.clone().cross(up);
      const o = this.rider.palm?.[side] ?? PALM0, wrist = grip.clone().addScaledVector(fwd, GRIP_IN - o.x).addScaledVector(up, -o.y).addScaledVector(cr, -o.z);
      const elbow = ik(sh, wrist, L.upper * sc, L.fore * sc, V3(s * 0.8, -0.7, -0.4));
      aim(side + 'UpperArm', sh, elbow, arm); aim(side + 'LowerArm', elbow, wrist, arm);
      orient(side + 'Hand', fwd.clone().multiplyScalar(s), up);
      hands.push([side, fwd, cr]);
    });
    vrm.humanoid.update();
    if (!this.rider.palm) { // einmalig messen, wo die Faust relativ zum Handgelenk liegt
      this.rider.palm = {};
      for (const [side, fwd, cr] of hands) { const d = palmOf(side).sub(loc(side + 'Hand')); this.rider.palm[side] = V3(d.dot(fwd), d.dot(up), d.dot(cr)); }
      this.#drive();
    }
  }

  // Ein Schlag hat begonnen: Animation sanft auf den Schlagbeginn ziehen.
  catch() {
    let err = -this.phase;
    if (err < -0.5) err += 1;
    this.#go = err > 0;
    this.#pending = err;
  }

  update(dt, speed, time) {
    const rowing = this.spm > 5;
    this.effort += ((rowing ? 1 : 0) - this.effort) * (1 - Math.exp(-dt * 3));
    if (rowing) {
      const fix = this.#pending * (1 - Math.exp(-dt * 9));
      this.#pending -= fix;
      // In der Auslage warten, bis wirklich der nächste Schlag kommt.
      const step = (dt * this.spm) / 60, wait = !this.free && !this.#go;
      let next = this.phase + (wait ? Math.min(step, Math.max(0, HOLD - this.phase)) : step) + fix;
      if (next >= 1) this.#go = false;
      this.phase = (next + 1) % 1;
    } else {
      // Ruheposition: sitzt aufrecht in der Auslage zurückgelehnt
      this.phase += (0.62 - this.phase) * (1 - Math.exp(-dt * 2));
    }
    this.pose();
    if (this.rider?.shown) this.rider.vrm.update(dt);
    const inDrive = this.phase > 0.02 && this.phase < DRIVE;
    if (rowing && inDrive !== this.#wasDrive) this.onSplash?.(inDrive, this.blades);
    this.#wasDrive = inDrive;

    const surge = Math.sin(this.phase * Math.PI * 2) * this.effort;
    this.body.position.y = Math.sin(time * 1.3 + this.sway) * 0.012 * this.float + surge * 0.012;
    this.body.rotation.x = surge * 0.006 * this.float;
    this.body.rotation.z = Math.sin(time * 0.9 + this.sway * 2) * 0.008 * this.float;
    const u = this.wake.material.uniforms;
    u.uStrength.value = Math.min(speed / 4.5, 1.2);
    u.uTravel.value = (u.uTravel.value + speed * dt) % 1000;
  }

  pose() {
    const p = this.phase, drive = p < DRIVE;
    const u = drive ? p / DRIVE : (p - DRIVE) / (1 - DRIVE);
    const legs = drive ? ss(u, 0, 0.7) : 1 - ss(u, 0.35, 1);
    const back = drive ? ss(u, 0.3, 0.9) : 1 - ss(u, 0.15, 0.5);
    const arms = drive ? ss(u, 0.55, 1) : 1 - ss(u, 0, 0.3);
    const wet = drive ? ss(u, 0, 0.08) * (1 - ss(u, 0.92, 1)) : 0;
    const feather = drive ? 0 : ss(u, 0, 0.12) * (1 - ss(u, 0.75, 0.95));

    const hipZ = mix(this.rider ? 0 : 0.06, -0.34, legs); // Anime-Figur: Oberschenkel länger, nicht ganz so weit vorrollen
    const lean = mix(0.42, -0.36, back);
    this.hip.set(0, 0.2, hipZ);
    this.neck.set(0, 0.2 + 0.56 * Math.cos(lean), hipZ + 0.56 * Math.sin(lean));
    this.seat.position.set(0, 0.115, hipZ);
    this.pelvis.position.set(0, 0.215, hipZ);
    between(this.torso, this.hip, this.neck);
    this.torso.scale.set(1.28, 1, 0.82);
    this.neckMesh.position.set(0, this.neck.y + 0.06, this.neck.z + Math.sin(lean) * 0.06);
    this.head.position.set(0, this.neck.y + 0.2, this.neck.z + Math.sin(lean) * 0.13 + 0.015);

    const handleZ = this.neck.z + mix(0.5, this.rider ? 0.25 : 0.13, arms); // Anime-Figur hat einen dickeren Oberkörper
    const z = handleZ / (INBOARD + 0.03), sin = z > 0 ? 0.92 * Math.tanh(z / 0.92) : -0.7 * Math.tanh(-z / 0.7), cos = Math.sqrt(1 - sin * sin);
    const bladeY = mix(0.13, -0.1, wet);
    const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
    const hands = this.oars.map(({ g, s }, i) => {
      const tilt = (bladeY - g.position.y) / 2, flat = Math.sqrt(1 - tilt * tilt);
      X.set(s * cos * flat, tilt, -sin * flat);
      Z.crossVectors(X, UP).normalize();
      Y.crossVectors(Z, X);
      g.quaternion.setFromRotationMatrix(tmp.m.makeBasis(X, Y, Z));
      g.rotateX(s * feather * 1.45);
      this.blades[i].copy(g.position).addScaledVector(X, 1.95);
      return new THREE.Vector3().copy(g.position).addScaledVector(X, -INBOARD);
    });

    const shoulder = new THREE.Vector3(), elbow = new THREE.Vector3(), knee = new THREE.Vector3();
    const hipJ = new THREE.Vector3(), foot = new THREE.Vector3(), pole = new THREE.Vector3();
    this.limbs.forEach((l, i) => {
      shoulder.set(l.s * 0.185, this.neck.y - 0.045, this.neck.z);
      joint(elbow, shoulder, hands[i], 0.305, pole.set(l.s * 0.8, -0.7, -0.4));
      between(l.upper, shoulder, elbow); between(l.fore, elbow, hands[i]);
      l.cap.position.copy(shoulder); l.hand.position.copy(hands[i]);
      hipJ.set(l.s * 0.09, 0.22, hipZ); foot.set(l.s * 0.1, 0.19, 0.53);
      joint(knee, hipJ, foot, 0.455, pole.set(l.s * 0.22, 1, 0));
      between(l.thigh, hipJ, knee); between(l.shin, knee, foot);
      l.knee.position.copy(knee);
      (this.joints ??= { limbs: [{}, {}] }).limbs[i] = { shoulder: shoulder.clone(), elbow: elbow.clone(), hand: hands[i].clone(), hip: hipJ.clone(), knee: knee.clone(), foot: foot.clone() };
    });
    this.joints.hip = this.hip.clone(); this.joints.neck = this.neck.clone();
    if (this.rider) { this.#showRider(); if (this.rider.shown) this.#drive(); }
  }

  drawScreen(pace, spm, dist) {
    const g = this.screen.getContext('2d');
    g.fillStyle = '#d5dccb'; g.fillRect(0, 0, 320, 200);
    g.fillStyle = '#1a211c'; g.textBaseline = 'alphabetic';
    g.font = '700 104px "Barlow Condensed", sans-serif'; g.textAlign = 'center';
    g.fillText(pace, 160, 98, 290);
    g.fillRect(14, 114, 292, 3);
    g.font = '600 58px "Barlow Condensed", sans-serif';
    g.textAlign = 'left'; g.fillText(spm, 18, 176, 130);
    g.textAlign = 'right'; g.fillText(dist, 302, 176, 150);
    this.screenTex.needsUpdate = true;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => o.geometry?.dispose());
    this.screenTex.dispose();
    if (this.rider) VRMUtils.deepDispose(this.rider.vrm.scene);
    this.disposed = true;
  }
}

const wakeMaterial = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uStrength: { value: 0 }, uTravel: { value: 0 } },
  vertexShader: `varying vec2 p; void main(){ p = vec2(position.x, position.z + 13.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying vec2 p; uniform float uStrength, uTravel;
    void main(){
      float z = p.y, x = abs(p.x);
      float arm = 0.25 + z * 0.15;
      float crest = exp(-pow((x - arm) / (0.10 + z * 0.02), 2.0));
      float ripple = 0.55 + 0.45 * sin(z * 5.0 - x * 7.0 + uTravel * 0.6);
      float trail = exp(-pow(x / (0.16 + z * 0.02), 2.0)) * (0.5 + 0.5 * sin(z * 9.0 + sin(x * 20.0))) * exp(-z * 0.22);
      float a = (crest * ripple * exp(-z * 0.12) * 0.42 + trail * 0.3) * uStrength * smoothstep(0.0, 2.5, z) * smoothstep(26.0, 14.0, z);
      gl_FragColor = vec4(1.0, 0.98, 0.95, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
