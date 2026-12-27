// Die Ruderstrecke: Himmel, Wasser, Berge und Ufer.
// Bergsee: Das eigene Boot bleibt bei z = 0, die Welt zieht vorbei. Streckenmeter D liegt bei z = -(D - eigene Position).
// Echte Seen (see.js): Die Welt steht fest, die Boote fahren auf einem Rundkurs. Orte liefert immer pose().
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Gags } from './gags.js';
import { C, hash, noise, fbm, random, tinted, box, rough, signTexture, flat } from './formen.js';
import { Lake, lakeInfo } from './see.js';
import { ANIME } from './anime.js';

export const THEMES = {
  morgen: {
    name: 'Morgen', top: '#3d6ea8', mid: '#f0a98c', horizon: '#ffd9ae', sun: '#ffd08a', cloud: '#ffc2a4',
    sunDir: [0.42, 0.17, 1], light: 3.1, sky: '#b9cdea', ground: '#6b5a44', ambient: 1.5, water: '#123b46', rock: '#6d6f8e', fog: 0.00125, exposure: 0.95,
  },
  tag: {
    name: 'Tag', top: '#1c66b8', mid: '#7db9e4', horizon: '#d8ebf2', sun: '#fff4da', cloud: '#ffffff',
    sunDir: [0.55, 0.75, 0.6], light: 3.2, sky: '#cfe6ff', ground: '#6f7a55', ambient: 1.7, water: '#0d4a57', rock: '#75879a', fog: 0.0009, exposure: 0.85,
  },
  abend: {
    name: 'Abend', top: '#1b2350', mid: '#a44f6d', horizon: '#ff9a5a', sun: '#ff8a4a', cloud: '#e0637a',
    sunDir: [-0.4, 0.1, 1], light: 2.7, sky: '#8d8fca', ground: '#4a3a44', ambient: 1.5, water: '#14243f', rock: '#4b4468', fog: 0.0013, exposure: 1.0,
  },
};

export const DETAIL_LAYER = 3; // Schilf: nur in der Hauptansicht, nicht in Spiegelungen
// Auf echten Seen steht die Sonne dort, wo sie hingehört: x = Osten, z = Süden.
const LAKE_SUN = { morgen: [1, 0.2, 0.35], tag: [0.25, 0.8, 0.6], abend: [-1, 0.13, 0.2] };
const CHUNK = 250, SIGHT = 4;
const shore = (d, s) => 54 + 22 * noise(d / 90 + s * 50, s * 7) + 5 * noise(d / 17, s * 3 + 9);
const height = (d, s, q) => {
  if (q < 4) return -0.8 + q * 0.28;
  return 0.32 + (q - 4) * 0.035 + (fbm(d / 110 + s * 40, q / 110) - 0.3) * Math.min(q / 70, 1.6) * 24 * (q > 8 ? 1 : 0.5);
};

function treeGeometries() {
  const trunk = tinted(new THREE.CylinderGeometry(0.16, 0.26, 2.4, 6).translate(0, 1.1, 0), '#5a4330');
  const layers = [[2.3, 3.6, 3.1], [1.85, 3.2, 5], [1.35, 2.9, 6.8], [0.8, 2.3, 8.4]].map(([r, h, y], i) =>
    tinted(rough(new THREE.ConeGeometry(r, h, 9), 0.2).translate(0, y, 0), ['#2d5638', '#33613d', '#3b6d43', '#467a4b'][i], (c, vy) => c.multiplyScalar(0.8 + (vy - y + h / 2) / h * 0.35)));
  const blob = (r, x, y, z, color) => tinted(rough(new THREE.IcosahedronGeometry(r, 1), 0.22).translate(x, y, z), color, (c, vy) => c.multiplyScalar(0.72 + (vy - y + r) / (2 * r) * 0.5));
  return {
    conifer: mergeGeometries([trunk, ...layers]),
    leafy: mergeGeometries([
      tinted(new THREE.CylinderGeometry(0.16, 0.28, 3.4, 6).translate(0, 1.6, 0), '#6b5640'),
      blob(1.9, 0, 4.6, 0, '#6f8f3f'), blob(1.4, 1.2, 4, 0.4, '#64853a'), blob(1.3, -1.1, 4.2, -0.5, '#7b9a45'), blob(1.2, 0.2, 6, -0.2, '#86a54c'),
    ]),
    reed: mergeGeometries(Array.from({ length: 9 }, (_, i) =>
      tinted(new THREE.ConeGeometry(0.045, 1.2 + hash(i) * 0.9, 3).rotateZ((hash(i, 2) - 0.5) * 0.4).translate((hash(i, 3) - 0.5) * 1.1, 0.6, (hash(i, 4) - 0.5) * 1.1), '#9a9a55'))),
  };
}

function houseGeometry() {
  const roof = new THREE.CylinderGeometry(0.01, 4.6, 2.6, 4, 1).rotateY(Math.PI / 4);
  const parts = [
    box(7, 3.2, 5.4, 0, 1.9, 0, '#a3472f'), box(7.1, 0.4, 5.5, 0, 0.3, 0, '#8d8a84'),
    tinted(roof.scale(1.28, 1, 1.02).translate(0, 4.8, 0), '#3c3a3d'), box(0.7, 1.6, 0.7, 1.8, 5.2, 0.6, '#77655a'),
    box(0.12, 2.3, 2.6, -3.55, 1.4, 0, '#f1e8d8'),
    ...[-1.7, 1.7].map((x) => box(1.1, 1.1, 0.1, x, 2.2, 2.74, '#ffe3a0')), ...[-1.7, 1.7].map((x) => box(1.1, 1.1, 0.1, x, 2.2, -2.74, '#ffe3a0')),
    box(13, 0.18, 2, -9.5, 0.55, 0, '#8f7556'), // Steg
    ...[-15, -11, -7].flatMap((x) => [-0.8, 0.8].map((z) => box(0.18, 2.4, 0.18, x, -0.3, z, '#5e4c38'))),
  ];
  return mergeGeometries(parts);
}

function bridgeGeometry() {
  const parts = [box(220, 1.1, 6.5, 0, 10.2, 0, '#b9aa92'), box(220, 0.9, 0.35, 0, 11.2, 3.1, '#cdbfa7'), box(220, 0.9, 0.35, 0, 11.2, -3.1, '#cdbfa7')];
  const piers = [-84, -40, 40, 84];
  for (const x of piers) parts.push(box(3.6, 13, 6.2, x, 4, 0, '#a89a83'), box(4.6, 1.6, 7.4, x, 0.2, 0, '#8f836f'));
  // Bögen aus keilförmigen Segmenten
  for (const [a, b] of [[-84, -40], [-40, 40], [40, 84]]) {
    const n = 22;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n * 2 - 1, x = (a + b) / 2 + t * (b - a) / 2, drop = 0.25 + 5.6 * Math.abs(t) ** 2.4;
      parts.push(box((b - a) / n + 0.05, drop, 5.6, x, 9.7 - drop / 2, 0, '#b09f86'));
    }
  }
  return mergeGeometries(parts);
}

function waterNormals() {
  const n = 256, data = new Uint8Array(n * n * 4), waves = [];
  const rnd = random(7);
  for (let i = 0; i < 46; i++) {
    const k = 1 + Math.floor(rnd() ** 1.7 * 15), a = rnd() * 7;
    const kx = Math.round(k * Math.cos(a)), ky = Math.round(k * Math.sin(a));
    if (kx || ky) waves.push([kx, ky, rnd() * 7, 0.52 / Math.hypot(kx, ky) ** 0.75]);
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let dx = 0, dy = 0;
    for (const [kx, ky, ph, amp] of waves) {
      const c = Math.cos(((kx * x + ky * y) / n) * Math.PI * 2 + ph) * amp;
      const l = Math.hypot(kx, ky); dx += (c * kx) / l; dy += (c * ky) / l;
    }
    const inv = 1 / Math.hypot(dx * 0.5, dy * 0.5, 1), o = (y * n + x) * 4;
    data[o] = (dx * 0.5 * inv * 0.5 + 0.5) * 255; data[o + 1] = (dy * 0.5 * inv * 0.5 + 0.5) * 255; data[o + 2] = (inv * 0.5 + 0.5) * 255; data[o + 3] = 255;
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

function bannerTexture(label, checker) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = checker ? '#16303a' : '#e4572e'; g.fillRect(0, 0, 2048, 96);
  if (checker) for (let x = 0; x < 2048; x += 24) for (let y = 0; y < 4; y++) if ((x / 24 + y) % 2 && (x < 780 || x > 1268)) { g.fillStyle = '#fff'; g.fillRect(x, y * 24, 24, 24); }
  g.fillStyle = '#fff'; g.font = '700 84px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillText(label, 1024, 78);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class World {
  chunks = new Map();
  lake = null;        // null = Bergsee
  origin = { x: 0, z: 0, yaw: 0 };
  puddles = [];
  #time = 0;

  constructor(scene) {
    this.scene = scene;
    this.hemi = new THREE.HemisphereLight();
    this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 60 });
    this.sun.shadow.bias = -0.0008; this.sun.shadow.normalBias = 0.05;
    scene.add(this.hemi, this.sun, this.sun.target);
    scene.fog = new THREE.FogExp2();

    this.#sky(); this.#water(); this.#mountains(); this.#buoys(); this.#birds(); this.#effects();
    this.geo = { ...treeGeometries(), house: houseGeometry(), bridge: bridgeGeometry() };
    this.mat = flat();
    const crown = (r, x, y, z, color) => tinted(rough(new THREE.IcosahedronGeometry(r, 0), 0.25).translate(x, y, z), color, (c, vy) => c.multiplyScalar(0.72 + (vy - y + r) / (2 * r) * 0.5));
    this.geo.leafyFar = mergeGeometries([tinted(new THREE.CylinderGeometry(0.16, 0.28, 3.4, 4).translate(0, 1.6, 0), '#6b5640'), crown(2.3, 0, 4.5, 0, '#6f8f3f'), crown(1.6, 0.6, 5.9, 0.3, '#7f9f48')]);
    this.trees = { ...this.geo, mat: this.mat, detailLayer: DETAIL_LAYER };
    this.gags = new Gags(this.mat, DETAIL_LAYER);
    this.start = this.#banner('START', false); this.finish = this.#banner('ZIEL', true);
    this.setRace(null);
  }

  #sky() {
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: C() }, mid: { value: C() }, horizon: { value: C() }, sunColor: { value: C() }, cloud: { value: C() }, sunDir: { value: new THREE.Vector3() }, time: { value: 0 }, anime: ANIME },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 d; uniform vec3 top, mid, horizon, sunColor, cloud, sunDir; uniform float time, anime;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ float a=0.5,s=0.0; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+17.0; a*=0.5; } return s; }
        void main(){
          vec3 v = normalize(d); float y = max(v.y, 0.0);
          float s = max(dot(v, sunDir), 0.0);
          vec3 c = mix(horizon, mid, smoothstep(0.0, 0.20, y)); c = mix(c, top, smoothstep(0.12, 0.62, y));
          c += sunColor * (pow(s, 6.0) * 0.16 + pow(s, 60.0) * 0.35);
          vec2 p = v.xz / (y + 0.16);
          float band = fbm(p * vec2(0.75, 1.5) + time * 0.004);
          float a = smoothstep(0.50, 0.80, band) * smoothstep(0.03, 0.22, y) * 0.8;
          c = mix(c, mix(cloud, sunColor, pow(s, 4.0) * 0.7) * (0.82 + 0.3 * band), a);
          c += sunColor * smoothstep(0.99935, 0.99965, s) * 5.0 * (1.0 - a * 0.7);
          if (anime > 0.5) {
            // Anime: kräftiges Blau, oben tief, am Horizont hell und dunstig
            vec3 deep = mix(top, vec3(0.01, 0.07, 0.42), 0.6), hz = mix(horizon, vec3(0.85, 0.93, 1.0), 0.3);
            vec3 k = mix(hz, mid, smoothstep(0.0, 0.15, y)); k = mix(k, deep, smoothstep(0.08, 0.6, y));
            // große Quellwolken als Türme über dem Horizont (Winkel rundum, Höhe), oben flache Felder
            float az = atan(v.z, v.x);
            vec2 tp = vec2(az * 1.6 + time * 0.002, y * 3.2);
            float sunAz = atan(sunDir.z, sunDir.x), side = sin(sunAz - az) > 0.0 ? -1.0 : 1.0;
            float tw = fbm(tp) + 0.4 * fbm(tp * 2.6 + 3.0) + 0.18 * fbm(tp * 7.0 + 9.0);
            float tower = tw - 0.6 - y * 0.95 + 0.12 * (1.0 - smoothstep(0.0, 0.1, y));
            vec2 cp = v.xz / (y + 0.22) * 0.9 + vec2(time * 0.003, 0.0);
            float f = fbm(cp * 0.9) + 0.35 * fbm(cp * 2.7 + 5.0);
            float sheet = f - 0.95 - y * 0.2;
            float heap = max(tower, sheet);
            float body = smoothstep(0.0, 0.03, heap) * smoothstep(0.0, 0.03, y);
            // beleuchtet, wo es zur Sonne hin (seitlich und nach oben) dünner wird
            vec2 o = vec2(side * 0.12, 0.25);
            float tw2 = fbm(tp + o) + 0.4 * fbm((tp + o) * 2.6 + 3.0) + 0.18 * fbm((tp + o) * 7.0 + 9.0);
            float lit = tower > sheet ? clamp((tw - tw2) * 6.0 + 0.45, 0.0, 1.0) : 0.8;
            lit = smoothstep(0.0, 1.0, lit); lit = mix(lit, floor(lit * 3.0 + 0.5) / 3.0, 0.75);       // gemalte Stufen
            vec3 shade = mix(vec3(0.42, 0.48, 0.74), mid, 0.25), light = mix(vec3(1.0, 0.98, 0.95), sunColor, 0.35) * 1.15;
            vec3 cc = mix(shade, light, lit);
            cc = mix(cc, mix(sunColor, vec3(1.0, 0.72, 0.7), 0.45) * 1.15, (1.0 - smoothstep(0.0, 0.05, heap)) * 0.55); // warmer Saum
            k = mix(k, cc, body);
            // kleine Schäfchenwolken weit oben
            float fleck = smoothstep(0.72, 0.76, fbm(cp * 6.0 + 11.0)) * smoothstep(0.25, 0.5, y) * (1.0 - body);
            k = mix(k, vec3(1.0), fleck * 0.85);
            // Sonnenstern mit Strahlen
            vec3 tx = normalize(cross(sunDir, vec3(0.0, 1.0, 0.0)) + 1e-4), ty = cross(tx, sunDir);
            float ang = atan(dot(v, ty), dot(v, tx)), dist = acos(clamp(s, -1.0, 1.0));
            float rays = pow(abs(cos(ang * 3.0)), 60.0) * exp(-dist * 7.0) + pow(abs(cos(ang * 3.0 + 0.52)), 90.0) * exp(-dist * 12.0) * 0.6;
            k += sunColor * (exp(-dist * 40.0) * 2.5 + exp(-dist * 9.0) * 0.35 + rays * 1.4) * (1.0 - body * 0.8);
            c = k;
          }
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    // Kleiner Radius: die Spiegelkamera des Wassers schneidet weit entfernte Flächen ab.
    const dome = this.dome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20), this.skyMat);
    dome.frustumCulled = false; dome.renderOrder = -10;
    this.scene.add(dome);
  }

  #water() {
    this.water = new Water(new THREE.PlaneGeometry(7000, 7000), {
      textureWidth: 512, textureHeight: 512, waterNormals: waterNormals(),
      sunDirection: new THREE.Vector3(), sunColor: 0xffffff, waterColor: 0x0, distortionScale: 0.75, fog: true,
    });
    const m = this.water.material;
    m.uniforms.size.value = 13;
    m.uniforms.offset = { value: new THREE.Vector2() }; m.uniforms.anime = ANIME;
    m.fragmentShader = 'uniform vec2 offset;\n' + m.fragmentShader.replace('worldPosition.xz * size', '( worldPosition.xz + offset ) * size')
      .replace('( 0.001 + 1.0 / distance )', '( 0.004 + 1.0 / ( distance + 7.0 ) )')
      // Große, langsame Wellen würden das ganze Spiegelbild vom Boot wegschieben. Nur die kleinen kräuseln es.
      .replace('vec4 getNoise(', 'vec2 slowTilt;\n vec4 getNoise(')
      .replace(/vec4 noise = texture2D\( normalSampler, uv0 \)[\s\S]*?uv3 \);/, 'vec4 slow = texture2D( normalSampler, uv2 ) + texture2D( normalSampler, uv3 ); slowTilt = slow.xy * 0.5 - 0.5; vec4 noise = texture2D( normalSampler, uv0 ) + texture2D( normalSampler, uv1 ) + slow;')
      .replace('distortion = surfaceNormal.xz *', 'distortion = ( surfaceNormal.xz - slowTilt * 1.5 ) *')
      .replace('uniform vec3 waterColor;', 'uniform vec3 waterColor; uniform float anime;')
      // Anime: klares, leuchtendes Wasser mit Glitzerpunkten in Richtung Sonne
      .replace('vec3 outgoingLight = albedo;', `vec3 outgoingLight = albedo;
        if (anime > 0.5) {
          outgoingLight = mix(albedo, reflectionSample, 0.25) * 1.05 + waterColor * 0.6;
          float glint = pow(max(dot(eyeDirection, normalize(reflect(-sunDirection, surfaceNormal))), 0.0), 600.0);
          outgoingLight += sunColor * smoothstep(0.25, 0.6, glint) * 3.0;
        }`);
    this.water.rotation.x = -Math.PI / 2;
    this.scene.add(this.water);
  }

  #mountains() {
    this.ridges = [[3300, 620, 5, 0.62], [2500, 330, 8, 0.45], [1750, 150, 13, 0.25]].map(([radius, top, freq, haze], k) => {
      const seg = 170, rows = 7, pos = [], idx = [];
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2, t = j / rows;
        const nx = Math.cos(a) * freq + 40 + k * 9, ny = Math.sin(a) * freq + 40;
        const valley = 0.35 + 0.65 * Math.abs(Math.cos(a)) ** 0.8;
        const ridge = (1 - Math.abs(2 * noise(nx, ny) - 1)) * 0.6 + fbm(nx * 2.3, ny * 2.3) * 0.55;
        const jag = i === seg ? 0 : (hash(i % seg, j + k * 11) - 0.5) * (j && j < rows ? 0.12 : 0.03);
        const r = radius - (1 - t) * radius * 0.2 + jag * 900;
        pos.push(Math.cos(a) * r, -12 + top * ridge * valley * (t + jag * 0.6), Math.sin(a) * r);
      }
      for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
      let g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      g = g.toNonIndexed(); g.computeVertexNormals();
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
      m.frustumCulled = false; m.renderOrder = -9 + k; this.scene.add(m);
      return { g, m, haze, top };
    });
  }

  #paintMountains(t) {
    const sun = this.sunDir, n = new THREE.Vector3();
    const rock = C(t.rock), snow = C('#ffffff').lerp(C(t.sun), 0.25), haze = C(t.horizon).lerp(C(t.mid), 0.35), c = new THREE.Color();
    for (const { g, haze: amount, top } of this.ridges) {
      const p = g.attributes.position, nn = g.attributes.normal, col = g.attributes.color;
      for (let i = 0; i < p.count; i += 3) {
        n.fromBufferAttribute(nn, i);
        if (n.y < 0) n.negate();
        const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
        const lit = 0.5 + 0.75 * Math.max(0, n.dot(sun));
        c.copy(rock); if (top > 500 && y > 215 + (hash(i) - 0.5) * 70) c.copy(snow);
        c.multiplyScalar(lit);
        for (let j = 0; j < 3; j++) {
          const f = Math.min(1, amount + 0.75 * Math.exp(-Math.max(p.getY(i + j), 0) / (top * 0.16)));
          col.setXYZ(i + j, c.r + (haze.r - c.r) * f, c.g + (haze.g - c.g) * f, c.b + (haze.b - c.b) * f);
        }
      }
      col.needsUpdate = true;
    }
  }

  #buoys() {
    const lines = 9, per = 64;
    this.buoys = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshLambertMaterial({ emissive: '#5a4a3c' }), lines * per);
    const m = new THREE.Matrix4();
    for (let l = 0, i = 0; l < lines; l++) for (let k = 0; k < per; k++, i++) {
      this.buoys.setMatrixAt(i, m.makeTranslation((l - 4) * LANE, 0.03, (k - per / 2) * 10));
      this.buoys.setColorAt(i, C(l === 0 || l === 8 ? '#f25b2a' : '#fdf6e6'));
    }
    this.buoys.frustumCulled = false;
    this.scene.add(this.buoys);
  }

  #birds() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.25, 0, 0, 0.25, -1, 0.1, 0.05, 0, 0, 0.25, 0, 0, -0.25, 1, 0.1, 0.05], 3));
    this.birds = Array.from({ length: 7 }, (_, i) => {
      const b = new THREE.Mesh(g.clone(), new THREE.MeshBasicMaterial({ color: '#3a3d48', side: THREE.DoubleSide }));
      b.userData = { r: 45 + i * 11, h: 20 + hash(i) * 16, v: 0.1 + hash(i, 1) * 0.05, o: i * 0.5 };
      this.scene.add(b); return b;
    });
  }

  #effects() {
    // Wirbel, die die Blätter im Wasser hinterlassen
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.strokeStyle = '#fff';
    for (const [r, a, w] of [[54, 0.35, 5], [40, 0.6, 4], [26, 0.45, 5], [12, 0.7, 7]]) { g.globalAlpha = a; g.lineWidth = w; g.beginPath(); g.ellipse(64, 64, r, r * 0.88, r, 0.4, 5.9); g.stroke(); }
    const tex = new THREE.CanvasTexture(c), geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
      m.visible = false; m.renderOrder = 3; this.scene.add(m);
      this.puddles.push({ m, age: 99, d: 0 });
    }
    // Spritzer
    this.drops = { n: 260, next: 0, vel: new Float32Array(260 * 3), life: new Float32Array(260) };
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(260 * 3).fill(-50), 3));
    this.spray = new THREE.Points(pg, new THREE.PointsMaterial({ color: '#ffffff', size: 0.035, transparent: true, opacity: 0.85, depthWrite: false }));
    this.spray.frustumCulled = false; this.scene.add(this.spray);
  }

  splash(x, z, inDrive, power = 1) {
    if (!inDrive) {
      const p = this.puddles.reduce((a, b) => (b.age > a.age ? b : a));
      p.age = 0; p.m.position.set(x, 0.03, z); p.m.rotation.y = Math.random() * 6; p.m.visible = true;
    }
    const D = this.drops, pos = this.spray.geometry.attributes.position;
    for (let i = 0; i < (inDrive ? 16 : 9); i++) {
      const k = D.next++ % D.n;
      pos.setXYZ(k, x + (Math.random() - 0.5) * 0.4, 0.03, z + (Math.random() - 0.5) * 0.2);
      D.vel.set([(Math.random() - 0.5) * 1.1, (0.7 + Math.random() * 1.3) * power, (Math.random() - 0.5) * 1.2], k * 3);
      D.life[k] = 1;
    }
  }

  #banner(label, checker) {
    const g = new THREE.Group(), tex = bannerTexture(label, checker);
    const mat = new THREE.MeshBasicMaterial({ map: tex });
    for (const r of [0, Math.PI]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(74, 3.4), mat); p.rotation.y = r; p.position.set(0, 7.5, r ? -0.06 : 0.06); g.add(p); }
    for (const x of [-37, 37]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 10.5, 10), new THREE.MeshLambertMaterial({ color: '#f4f2ec' })); p.position.set(x, 4.2, 0); g.add(p); }
    this.scene.add(g); return g;
  }
  setRace(dist) { this.raceDist = dist; this.start.visible = this.finish.visible = dist != null; }

  // key: ein See aus see.js oder sonst der Bergsee
  setLake(key) {
    if ((this.lake?.key ?? 'bergsee') === key) return;
    this.lake?.dispose(); this.lake = null; this.lakeOwn?.forEach((o) => o.dispose()); this.lakeOwn = null;
    for (const c of this.chunks.values()) { c.group.removeFromParent(); c.own.forEach((o) => o.dispose()); }
    this.chunks.clear(); this.lastMe = null;
    if (lakeInfo[key]) { this.lake = new Lake(key, this.trees); this.scene.add(this.lake.group); this.#lakeGags(this.lake); }
    const l = this.lake;
    this.buoys.visible = !l;
    this.ridges.forEach((r, i) => { r.m.visible = !l || i > 0; r.m.scale.y = l ? l.hills * [0, 1, 1.3][i] : 1; r.m.position.set(0, 0, 0); });
    for (const b of [this.start, this.finish]) { b.position.set(0, 0, 0); b.rotation.y = 0; b.scale.setScalar(1); }
    for (const p of this.puddles) p.m.visible = false;
    if (this.themeKey) this.setTheme(this.themeKey);
  }

  // Späße auf echten Seen, nur dort, wo genug Wasser oder Ufer ist
  #lakeGags(l) {
    const p = { x: 0, z: 0, yaw: 0 }, own = [], wet = (lane, d) => (l.pose(d, lane, p), l.field.at(p.x, p.z) < -4);
    const step = Math.max(150, Math.min(330, l.lap / 4));
    for (let d = 100, i = 0; d < l.lap - 100; d += step, i++) {
      const side = hash(i, 1) < 0.5 ? -1 : 1, out = side > 0 ? 7.5 : -0.5;
      if (i % 2 === 0) {
        const lane = [1.6, 1.1, 0.7].map((k) => out + side * k).find((x) => wet(x, d));
        if (lane != null && wet(lane, d)) { const a = this.gags.angler(i, l.group); a.position.set(p.x, 0, p.z); a.rotation.y = p.yaw + (side > 0 ? 0 : Math.PI); }
      } else if (wet(out + side * 0.6, d + 60)) this.gags.crate(i, l.group).position.set(p.x, 0, p.z);
      for (let k = 1; k < 30; k++) { // Schild: erste trockene Stelle neben dem Kurs
        l.pose(d + 150, out + side * k * 0.5, p);
        const f = l.field.at(p.x, p.z);
        if (f > 1 && f < 5) { const sg = this.gags.sign(i * 7 + 2, l.group, own); sg.position.set(p.x, l.ground(p.x, p.z) - 0.2, p.z); sg.rotation.y = p.yaw - side * Math.PI / 4; break; }
        if (f > 5) break;
      }
    }
    this.lakeOwn = own;
  }

  // Ort eines Bootes: Streckenmeter d, Bahn lane, eigene Position me
  pose(d, lane, me, out) {
    if (this.lake) return this.lake.pose(d, lane, out);
    out.x = laneX(lane); out.z = -(d - me); out.yaw = 0; return out;
  }

  setTheme(key) {
    const t = (this.theme = THEMES[key] || THEMES.morgen), dir = new THREE.Vector3(...(this.lake ? LAKE_SUN[key] || LAKE_SUN.morgen : t.sunDir)).normalize();
    this.themeKey = key;
    const u = this.skyMat.uniforms;
    u.top.value.set(t.top); u.mid.value.set(t.mid); u.horizon.value.set(t.horizon); u.sunColor.value.set(t.sun); u.cloud.value.set(t.cloud); u.sunDir.value.copy(dir);
    this.scene.fog.color.copy(C(t.horizon).lerp(C(t.mid), 0.35)); this.scene.fog.density = t.fog;
    this.hemi.color.set(t.sky); this.hemi.groundColor.set(t.ground); this.hemi.intensity = t.ambient;
    this.sun.color.set(t.sun); this.sun.intensity = t.light; this.sunDir = dir;
    const w = this.water.material.uniforms;
    w.sunDirection.value.copy(dir); w.sunColor.value.set(t.sun); w.waterColor.value.set(t.water);
    this.#paintMountains(t);
  }

  // ---------- Uferabschnitte ----------
  #build(k) {
    const group = new THREE.Group(), base = k * CHUNK, rnd = random(Math.abs(k * 7919 + 13) + (k < 0 ? 5e5 : 0));
    const own = [];
    const add = (geo, mat = this.mat) => { const m = new THREE.Mesh(geo, mat); group.add(m); return m; };
    for (const s of [-1, 1]) {
      const nx = 18, nz = 25, pos = [], col = [], idx = [], c = new THREE.Color();
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const d = base + (j / nz) * CHUNK, q = (i / nx) ** 1.9 * 420, y = height(d, s, q);
        pos.push(s * (shore(d, s) + q), y, -(d - base));
        const v = noise(d / 14, q / 14 + s * 20);
        if (q < 5) c.set('#b9a67c'); else c.set('#7f9448').lerp(C('#4d7040'), Math.min(1, q / 60) * 0.7 + v * 0.3);
        c.multiplyScalar(0.85 + v * 0.3); col.push(c.r, c.g, c.b);
      }
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + nx + 1;
        s > 0 ? idx.push(a, a + 1, b, b, a + 1, b + 1) : idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx); g.computeVertexNormals(); add(g); own.push(g);

      const houseAt = rnd() < 0.45 ? base + 40 + rnd() * 170 : null;
      const plant = (geo, n, place) => {
        const m = new THREE.InstancedMesh(geo, this.mat, n), o = new THREE.Object3D(), tint = new THREE.Color();
        for (let i = 0; i < n; i++) {
          const { d, q, size } = place();
          const clear = houseAt != null && Math.abs(d - houseAt) < 11 && q < 26;
          o.position.set(s * (shore(d, s) + q), height(d, s, q) - 0.15, -(d - base));
          o.rotation.set(0, rnd() * 6.3, 0); o.scale.setScalar(clear ? 0 : size); o.scale.y *= 0.88 + rnd() * 0.3;
          o.updateMatrix(); m.setMatrixAt(i, o.matrix);
          m.setColorAt(i, tint.setHSL(0.16 + rnd() * 0.12, 0.25, 0.74 + rnd() * 0.22));
        }
        if (geo === this.geo.reed) m.layers.set(DETAIL_LAYER);
        group.add(m); own.push(m);
      };
      const dz = () => base + rnd() * CHUNK;
      plant(this.geo.conifer, 95, () => ({ d: dz(), q: 14 + rnd() ** 1.5 * 230, size: 0.8 + rnd() * 1.1 }));
      plant(this.geo.leafy, 46, () => ({ d: dz(), q: 7 + rnd() ** 1.6 * 110, size: 0.7 + rnd() * 0.8 }));
      let clump = dz();
      plant(this.geo.reed, 60, () => { if (rnd() < 0.12) clump = dz(); return { d: THREE.MathUtils.clamp(clump + (rnd() - 0.5) * 12, base, base + CHUNK), q: 1.5 + rnd() * 2.5, size: 0.7 + rnd() * 0.7 }; });

      if (houseAt != null) {
        const h = add(this.geo.house); // Steg zeigt immer zum Wasser
        h.position.set(s * (shore(houseAt, s) + 13), height(houseAt, s, 13) * 0.5, -(houseAt - base)); if (s < 0) h.rotation.y = Math.PI;
      }
      if (k > 0) {
        const tex = signTexture(`${(base).toLocaleString('de-DE')} m`), mat = new THREE.MeshBasicMaterial({ map: tex }); own.push(tex, mat);
        const pg = new THREE.PlaneGeometry(4.4, 2.2); own.push(pg);
        for (const r of [0, Math.PI]) { const p = add(pg, mat); p.position.set(s * 38, 2.7, r ? -0.02 : 0.02); p.rotation.y = r; }
        const post = add(box(0.18, 3.4, 0.14, 0, 0, 0, '#f4f2ec')); post.position.set(s * 38, 0.6, 0); own.push(post.geometry);
      }
    }
    if (((k % 6) + 6) % 6 === 3) add(this.geo.bridge).position.z = -125;
    // Späße: Angler im Kahn, treibende Bierkiste, Schild am Ufer
    if (k >= 0) {
      const s = rnd() < 0.5 ? -1 : 1, d = base + 30 + rnd() * 190;
      if (rnd() < 0.55) { const a = this.gags.angler(k, group); a.position.set(s * (37 + rnd() * 2), 0, -(d - base)); a.rotation.y = s > 0 ? 0 : Math.PI; }
      if (rnd() < 0.5) this.gags.crate(k * 3 + 1, group).position.set(-s * (31 + rnd() * 2), 0, -(rnd() * CHUNK));
      if (rnd() < 0.45) {
        const sd = base + 20 + rnd() * 210, side = rnd() < 0.5 ? -1 : 1, sg = this.gags.sign(k * 7 + 2, group, own);
        sg.position.set(side * (shore(sd, side) + 1.5), height(sd, side, 1.5) - 0.2, -(sd - base)); sg.rotation.y = -side * Math.PI / 4;
      }
    }
    this.scene.add(group);
    return { group, own };
  }

  // at: eigenes Boot { x, z, yaw }
  update(dt, me, at) {
    this.me = me; this.#time += dt; this.origin = at;
    const w = this.water.material.uniforms;
    if (this.lake) this.#lakeFrame(me, at); else this.#straightFrame(me, w);
    const drift = this.lake ? 0 : me - (this.lastMe ?? me); // um so viel rückt die Welt am Boot vorbei
    this.lastMe = me;

    this.dome.position.set(at.x, 0, at.z);
    w.time.value = this.#time * 0.45;
    this.skyMat.uniforms.time.value = this.#time;
    this.sun.target.position.set(at.x, 0, at.z + 0.5); this.sun.position.copy(this.sunDir).multiplyScalar(30).add(this.sun.target.position);
    this.gags.update(this.#time, at);
    this.birds.forEach((b, i) => {
      const u = b.userData, a = this.#time * u.v + u.o, p = b.geometry.attributes.position;
      b.position.set(Math.cos(a) * u.r, u.h, Math.sin(a) * u.r + 50); b.rotation.y = -a + Math.PI;
      if (this.lake) { b.position.x += at.x; b.position.z += at.z - 50; }
      const flap = Math.sin(this.#time * 7 + i) * 0.4; p.setY(2, flap); p.setY(5, flap); p.needsUpdate = true;
    });

    for (const p of this.puddles) {
      if (!p.m.visible) continue;
      p.age += dt; p.m.position.z += drift;
      p.m.scale.setScalar(0.55 + p.age * 0.28); p.m.rotation.y += dt * (1.4 / (1 + p.age));
      p.m.material.opacity = 0.5 * Math.exp(-p.age * 0.42); if (p.age > 8) p.m.visible = false;
    }
    const D = this.drops, pos = this.spray.geometry.attributes.position;
    for (let k = 0; k < D.n; k++) {
      if (D.life[k] <= 0) continue;
      D.vel[k * 3 + 1] -= 9.8 * dt;
      pos.setXYZ(k, pos.getX(k) + D.vel[k * 3] * dt, pos.getY(k) + D.vel[k * 3 + 1] * dt, pos.getZ(k) + D.vel[k * 3 + 2] * dt + drift);
      if (pos.getY(k) < -0.05) { D.life[k] = 0; pos.setY(k, -50); }
    }
    pos.needsUpdate = true;
  }

  #straightFrame(me, w) {
    const here = Math.floor(me / CHUNK);
    for (const [k, c] of this.chunks) if (Math.abs(k - here) > SIGHT) { c.group.removeFromParent(); c.own.forEach((o) => o.dispose()); this.chunks.delete(k); }
    let built = 0;
    for (let r = 0; r <= SIGHT; r++) for (const k of [here + r, here - r])
      if (!this.chunks.has(k) && (built < 1 || this.chunks.size < SIGHT * 2)) { this.chunks.set(k, this.#build(k)); built++; }
    for (const [k, c] of this.chunks) c.group.position.z = -(k * CHUNK - me);
    this.buoys.position.z = ((me % 10) + 10) % 10;
    w.offset.value.set(0, -me);
    if (this.raceDist != null) { this.start.position.z = me + 4; this.finish.position.z = me - this.raceDist; }
  }

  #lakeFrame(me, at) {
    const l = this.lake;
    this.water.material.uniforms.offset.value.set(0, 0);
    for (const r of this.ridges) r.m.position.set(at.x, 0, at.z);
    if (this.raceDist == null) return;
    // Das Zieltor steht erst auf der letzten Runde, das Starttor nur am Anfang.
    for (const [gate, d, show] of [[this.start, -4, me < l.lap * 0.4 && (me < 30 || this.raceDist % l.lap > 25)], [this.finish, this.raceDist, me > this.raceDist - l.lap * 0.8]]) {
      l.pose(d, 3.5, gate.position); gate.rotation.y = gate.position.yaw;
      const size = (l.widthAt(d) + 4) / 74; gate.scale.set(size, 0.8, 0.8); gate.visible = show;
    }
  }
}

export const LANE = 8;
export const laneX = (lane) => ((lane ?? 3) - 3.5) * LANE;
