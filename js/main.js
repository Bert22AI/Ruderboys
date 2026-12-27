import * as THREE from 'three';
import { ANIME, AnimePass } from './anime.js';
import { PM5, SimErg, speedToWatts } from './erg.js';
import { Room, Watch, MAIN_ROOM, MAX_BOATS, newCode, cleanCode, newId, FIGURES } from './room.js';
import { Boat, HEAD_LAYER, EGO_LAYER, loadRider } from './boat.js';
import { LOOKS } from './figur.js';
const lookFor = (m, seed) => LOOKS[m.figur] || LOOKS[FIGURES[seed % FIGURES.length]];
const FIGURE_NAMES = { blau: 'Blau', rot: 'Rot', gruen: 'Grün', orange: 'Orange mit Kappe', lila: 'Lila', tuerkis: 'Türkis mit Locken' };
import { CRAFTS, craftKey, isAnimal } from './gefaehrte.js';
import { World, THEMES, DETAIL_LAYER } from './world.js';
import { lakeInfo } from './see.js';
import { Recorder, setupLogbook } from './logbuch.js';

const $ = (id) => document.getElementById(id);
const COLORS = ['#e4572e', '#f2b134', '#2a9d74', '#2b7fc4', '#8a4fbf', '#d6336c'];
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('rudern.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('rudern.' + k, JSON.stringify(v)); } catch { /* privates Fenster */ } },
};

// ---------- Formate ----------
const clock = (sec, tenths = false) => {
  const t = tenths ? Math.round(sec * 10) / 10 : Math.floor(sec + 1e-6);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const ss = tenths ? s.toFixed(1).padStart(4, '0').replace('.', ',') : String(Math.floor(s)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const pace = (v) => (v > 0.8 ? clock(Math.round(500 / v)) : '–:––');
const metres = (m) => Math.max(0, Math.floor(m + 0.001)).toLocaleString('de-DE');

// ---------- 3D-Grundlage ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('scene'), antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false; // einmal pro Bild genügt, siehe frame()
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, 1, 0.06, 6000);
const mirrorCam = new THREE.PerspectiveCamera(30, 3.4, 0.3, 6000);
mirrorCam.layers.enable(HEAD_LAYER);
const TAG_LAYER = 2; // Namensschilder: nicht in der Wasserspiegelung
camera.layers.enable(TAG_LAYER); camera.layers.enable(DETAIL_LAYER); mirrorCam.layers.enable(TAG_LAYER);
const world = new World(scene);
const animePass = new AnimePass();
// Leise zeichnet weniger Bilder und Bildpunkte, damit der Lüfter ruhig bleibt.
const POWER = { leise: { name: 'Leise', fps: 30, sharp: 1.25, slow: 1 / 24 }, fluessig: { name: 'Flüssig', fps: 60, sharp: 1.75, slow: 1 / 38 } };
let power = store.get('power', 'leise'); if (!Object.hasOwn(POWER, power)) power = 'leise';
let quality = Math.min(devicePixelRatio, POWER[power].sharp);

const mirrorRT = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 4 });
const mirrorScene = new THREE.Scene(), mirrorOrtho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const mirrorMat = new THREE.ShaderMaterial({
  transparent: true, depthTest: false,
  uniforms: { map: { value: mirrorRT.texture }, size: { value: new THREE.Vector2() }, r: { value: 16 } },
  vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  // Wie ein echter Spiegel: links und rechts vertauscht, runde Ecken.
  fragmentShader: `varying vec2 u; uniform sampler2D map; uniform vec2 size; uniform float r;
    void main(){ vec2 q = abs(u - 0.5) * size - size * 0.5 + r;
      float d = length(max(q, 0.0)) - r;
      gl_FragColor = vec4(texture2D(map, vec2(1.0 - u.x, u.y)).rgb, 1.0 - smoothstep(-1.0, 0.5, d));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
mirrorScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mirrorMat));

let mirrorRect = null;
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(quality);
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const m = $('mirror').getBoundingClientRect();
  mirrorRect = m.width ? m : null;
  if (mirrorRect) {
    mirrorRT.setSize(Math.round(m.width * quality), Math.round(m.height * quality));
    mirrorMat.uniforms.size.value.set(m.width, m.height);
    mirrorCam.aspect = m.width / m.height; mirrorCam.updateProjectionMatrix();
  }
}
addEventListener('resize', resize);

// ---------- Boote ----------
// Glättet die Meldungen eines Bootes zu einer durchgehenden Bewegung.
class Track {
  pos = 0; target = 0; v = 0; at = 0;
  set(p, v) { this.target = p; this.v = v; this.at = performance.now(); }
  jump(p) { this.pos = this.target = p; this.v = 0; this.at = performance.now(); }
  update(dt) {
    const age = Math.min((performance.now() - this.at) / 1000, 1.5);
    const goal = this.target + this.v * age;
    if (Math.abs(goal - this.pos) > 25) this.pos = goal;
    else this.pos += this.v * dt * (age < 1.5 ? 1 : 0) + (goal - this.pos) * (1 - Math.exp(-dt * 3));
  }
}

const origin = new THREE.Vector3(), splashAt = new THREE.Vector3(), spot = { x: 0, z: 0, yaw: 0 }, home = { x: 0, z: 0, yaw: 0 };
const boats = new Map(); // id -> { member, track, model, tag, stats }

function makeTag(member) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 144;
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = THREE.RepeatWrapping;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false, toneMapped: false }));
  sprite.renderOrder = 20; sprite.scale.set(0.2, 0.056, 1); sprite.center.set(0.5, 0); sprite.layers.set(TAG_LAYER);
  scene.add(sprite);
  return { sprite, map, text: '', draw(gap) {
    const label = `${member().name}|${member().color}|${gap}`;
    if (label === this.text) return;
    this.text = label;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 512, 144);
    g.font = '600 56px "Barlow Condensed", sans-serif';
    const w = Math.min(500, g.measureText(member().name).width + g.measureText(gap).width + 74);
    const x = 256 - w / 2;
    g.fillStyle = 'rgba(13,38,47,.86)'; g.beginPath(); g.roundRect(x, 16, w, 82, 16); g.fill();
    g.beginPath(); g.moveTo(240, 97); g.lineTo(272, 97); g.lineTo(256, 122); g.fill();
    g.fillStyle = member().color; g.beginPath(); g.roundRect(x, 16, 14, 82, [16, 0, 0, 16]); g.fill();
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#fff'; g.fillText(member().name, x + 28, 59);
    g.textAlign = 'right'; g.fillStyle = '#ffd9ae'; g.fillText(gap, x + w - 18, 59);
    map.needsUpdate = true;
  } };
}

function upsertBoat(m) {
  let b = boats.get(m.id);
  if (!b) {
    b = { member: m, track: new Track(), stats: { r: 0, w: 0, k: 0 } };
    b.track.jump(m.pos || 0);
    boats.set(m.id, b);
    if (m.id !== me.id) b.tag = makeTag(() => b.member);
  }
  const recolor = !b.model || b.member.color !== m.color || b.model.craft !== craftKey(m.craft) || (b.member.figur || '') !== (m.figur || '');
  b.member = m;
  if (recolor) {
    b.model?.dispose();
    const seed = [...m.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    b.model = new Boat(m.color, seed, m.craft, lookFor(m, seed));
    b.model.own = m.id === me.id;
    b.model.onSplash = (drive, blades) => {
      const g = b.model.group;
      if (g.position.distanceTo(origin) > 120) return;
      blades.forEach((p) => { splashAt.copy(p).applyQuaternion(g.quaternion).add(g.position); world.splash(splashAt.x, splashAt.z, drive); });
      if (m.id === me.id && drive) sound.stroke();
    };
    scene.add(b.model.group);
  }
  return b;
}
function removeBoat(id) {
  const b = boats.get(id);
  if (!b) return;
  b.model.dispose(); b.tag?.sprite.removeFromParent(); b.tag?.map.dispose(); b.tag?.sprite.material.dispose();
  boats.delete(id);
}

// ---------- Ton ----------
const sound = {
  on: store.get('sound', false), ctx: null,
  ready() { if (!this.on) return null; this.ctx ??= new AudioContext(); this.ctx.resume(); return this.ctx; },
  beep(f, len) {
    const c = this.ready(); if (!c) return;
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.value = f; g.gain.setValueAtTime(0.18, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + len);
    o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + len);
  },
  stroke() {
    const c = this.ready(); if (!c) return;
    if (!this.noise) { this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
    s.buffer = this.noise; f.type = 'bandpass'; f.Q.value = 0.7; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1500, t + 0.5);
    g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(0.13, t + 0.08); g.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
    s.connect(f).connect(g).connect(c.destination); s.start(); s.stop(t + 0.9);
  },
};

// ---------- Zustand ----------
const me = { id: store.get('id', null) || newId(), name: store.get('name', ''), color: store.get('color', COLORS[0]), craft: craftKey(store.get('craft', 'einer')), figur: FIGURES.includes(store.get('figur', '')) ? store.get('figur', '') : 'blau', lane: null, demo: false, bot: false, pos: 0 };
// Zwei Fenster im selben Browser dürfen nicht dieselbe Kennung haben.
me.id = (() => { try { const s = sessionStorage.getItem('rudern.id') || newId(); sessionStorage.setItem('rudern.id', s); return s; } catch { return me.id; } })();

let erg = null, room = null, lobby = true;
let race = null;             // { id, dist, goAt, going, results: Map, mine }
const bots = new Map();      // eigene Tempoboote: id -> { m, sim, base, offset, finished }
const self = { base: 0, offset: 0, prev: null }; // Weltposition = offset + (gerudert - base)
const rowedStart = { at: 0 };
const recorder = new Recorder(); // Training für das Concept2-Logbuch

// ---------- Trainingsziel ----------
// Vor dem Start gewählt: eine Strecke, eine Zeit oder frei. Zählt nur für dich, nicht für den Raum.
const KM = [2, 5, 10, 21.1], MINUTES = [15, 20, 30, 45, 60];
const goal = { kind: 'frei', km: 5, min: 30, ...store.get('goal', {}) };
if (!['strecke', 'zeit', 'frei'].includes(goal.kind)) goal.kind = 'frei';
if (!(goal.km >= 0.1 && goal.km <= 100)) goal.km = 5;
if (!(goal.min >= 1 && goal.min <= 300)) goal.min = 30;
const train = { dist: 0, time: 0, last: null, done: false }; // seit dem Betreten gerudert
const kmText = (km) => km.toLocaleString('de-DE', { maximumFractionDigits: 2 });
const goalName = () => (goal.kind === 'strecke' ? `${kmText(goal.km)} km` : `${goal.min} ${goal.min === 1 ? 'Minute' : 'Minuten'}`);
const goalOn = () => goal.kind !== 'frei' && !train.done;
const goalLeft = () => (goal.kind === 'strecke' ? goal.km * 1000 - train.dist : goal.min * 60 - train.time);

const waiting = () => race && !race.going;
const myPos = () => (waiting() || !erg ? (waiting() ? 0 : self.offset) : self.offset + erg.rowed - self.base);

// ---------- Rudergerät ----------
function useErg(next) {
  const keep = erg ? myPos() : self.offset;
  erg?.close();
  erg = next;
  self.offset = keep; self.base = erg.rowed; self.prev = null;
  rowedStart.at = erg.rowed;
  me.demo = erg.kind === 'sim'; recorder.attach(erg);
  erg.addEventListener('sample', onSample);
  erg.addEventListener('catch', () => { if (erg !== next) return; boats.get(me.id)?.model.catch(); if (!lobby) recorder.stroke(erg); });
  erg.addEventListener('force', (e) => erg === next && drawCurve(e.detail));
  erg.addEventListener('status', (e) => {
    if (erg !== next) return;
    if (e.detail === 'reconnecting') toast('Verbindung zum Concept2 unterbrochen. Ich verbinde neu …', 6000);
    if (e.detail === 'connected') toast('Concept2 verbunden');
    if (e.detail === 'lost') toast('Concept2 nicht erreichbar. Bitte neu verbinden.', 8000);
    showDevice();
  });
  room?.updateMe({ demo: me.demo });
  showDevice();
}

function onSample() {
  if (lobby || !erg) return;
  recorder.sample(erg);
  countTraining();
  const now = performance.now(), p = myPos(), v = waiting() ? 0 : erg.data.speed;
  boats.get(me.id)?.track.set(p, v);
  if (race?.going && !race.mine) {
    const ms = crossing(self.prev, now, p);
    if (ms != null) { race.mine = ms; finish(me, ms); }
  }
  self.prev = { t: now, p };
}

// Meter und Zeit fürs Trainingsziel. Die Zeit läuft ab dem ersten Meter, solange sich das Boot bewegt.
function countTraining() {
  const now = performance.now(), last = train.last;
  train.last = { erg, rowed: erg.rowed, t: now };
  if (!last || last.erg !== erg) return; // anderes Gerät: ab hier weiterzählen
  const m = Math.max(0, erg.rowed - last.rowed);
  train.dist += m;
  if (train.dist > 0 && (m > 0 || erg.data.speed > 0)) train.time += Math.min((now - last.t) / 1000, 1);
  if (goalOn() && goalLeft() <= 0) reachGoal();
}
function reachGoal() {
  train.done = true;
  sound.beep(780, 0.5);
  const text = `${metres(train.dist)} m in ${clock(train.time)}, im Schnitt ${clock((train.time / Math.max(train.dist, 1)) * 500, true)} /500 m.`;
  if (race || document.querySelector('dialog[open]')) { toast(`Ziel erreicht: ${goalName()}! ${text}`, 8000); return; }
  $('goalTitle').textContent = `${goalName()} geschafft!`;
  $('goalText').textContent = `${text} Du kannst weiterrudern oder das Training beenden.`;
  $('goalDlg').showModal();
}

// Zeitpunkt des Zieldurchgangs zwischen zwei Meldungen, auf die Distanz interpoliert.
function crossing(prev, t, p) {
  if (p < race.dist) return null;
  const f = prev && p > prev.p && prev.p < race.dist ? (race.dist - prev.p) / (p - prev.p) : 1;
  return Math.round((prev ? prev.t + (t - prev.t) * f : t) - race.goAt);
}

async function connectPM5() {
  if (!PM5.supported) {
    showError('Dieser Browser kann kein Bluetooth. Nimm Chrome oder Edge (PC, Mac, Android), auf dem iPhone die App „Bluefy“.');
    return;
  }
  const next = new PM5();
  try {
    setDevice('Suche läuft …', 'Wähle im Browserfenster deinen PM5 aus.', true);
    await next.connect();
    useErg(next);
    showError('');
  } catch (e) {
    next.close();
    showDevice();
    if (e.name === 'NotFoundError') showError('Kein PM5 ausgewählt. Tippe am Monitor auf „Connect“ und versuche es noch einmal.');
    else { console.error(e); showError('Verbindung fehlgeschlagen. Schließe ErgData oder andere verbundene Apps und versuche es noch einmal.'); }
  }
}
function setDevice(title, text, busy = false) {
  $('deviceTitle').textContent = title; $('deviceText').textContent = text;
  $('connect').disabled = $('bErg').disabled = busy;
}
function showDevice() {
  const live = erg?.kind === 'pm5';
  $('device').classList.toggle('ready', !!erg);
  if (live) setDevice(`${erg.name} verbunden`, 'Du kannst loslegen.');
  else if (erg) setDevice('Probefahrt gewählt', 'Dein Boot rudert von selbst, das Tempo stellst du ein.');
  else setDevice('Concept2 verbinden', 'Am PM5 „Connect“ antippen, dann hier verbinden.');
  $('connect').textContent = live ? 'Wechseln' : 'Verbinden';
  $('bErg').hidden = live; $('demoCtl').hidden = erg?.kind !== 'sim';
  if (erg?.kind === 'sim') { $('demoPace').textContent = `${clock(erg.pace)} /500 m`; $('demoPause').textContent = erg.paused ? 'Weiter' : 'Pause'; }
}
function showError(t) { if (lobby) $('lobbyError').textContent = t; else if (t) toast(t, 8000); }

// ---------- Raum ----------
function enter(code) {
  me.name = $('name').value.trim() || 'Gast';
  store.set('name', me.name); store.set('color', me.color); store.set('figur', me.figur); wantedFigure = me.figur;
  for (const id of [...boats.keys()]) removeBoat(id);
  lobby = false; race = null; world.setRace(null); watch.stop();
  self.offset = 0; self.base = erg?.rowed ?? 0; self.prev = null; rowedStart.at = erg?.rowed ?? 0;
  me.lane = null; me.pos = 0; wake(); recorder.reset();
  Object.assign(train, { dist: 0, time: 0, last: null, done: false });
  document.body.classList.remove('in-lobby'); $('hud').hidden = false;
  upsertBoat({ ...me, lane: 3 });

  room = new Room(me, () => race && { id: race.id, dist: race.dist, el: performance.now() - race.goAt, results: [...race.results.values()] }, () => lake);
  const r = room;
  const on = (type, fn) => r.addEventListener(type, (e) => room === r && fn(e.detail));
  on('member', (m) => {
    const isNew = !boats.has(m.id); upsertBoat(m); if (isNew && !bots.has(m.id) && m.id !== me.id) toast(`${m.name} ist dabei`);
    if (m.id === me.id && m.figur && m.figur !== wantedFigure) { wantedFigure = m.figur; toast(`Deine Figur hat schon jemand. Du ruderst als ${FIGURE_NAMES[m.figur]}.`, 6000); }
  });
  on('bye', (id) => { if (id === me.id) return; const b = boats.get(id); if (b && !b.member.bot) toast(`${b.member.name} ist raus`); removeBoat(id); });
  on('state', (s) => {
    const b = boats.get(s.id);
    if (!b || s.id === me.id || bots.has(s.id)) return;
    b.track.set(s.p, s.v); b.model.spm = s.r;
    if (b.stats.k !== s.k) b.model.catch();
    b.stats = s;
  });
  on('welcome', ({ race: running, lake: theirs, first }) => {
    if (first && useLake(theirs)) toast(`Dieser Raum rudert hier: ${LAKE_NAMES[lake]}`, 5000);
    if (first) {
      // Neu dazugekommen: neben dem hintersten Ruderer einsetzen statt weit dahinter.
      const others = [...boats.values()].filter((b) => b.member.id !== me.id);
      const people = others.filter((b) => !b.member.bot);
      const at = (people.length ? people : others).map((b) => b.member.pos || b.track.target);
      if (at.length && !erg?.data.active) place(Math.min(...at));
      else if (at.length) place(Math.max(myPos(), Math.min(...at)));
      if (running && !race) { race = { id: running.id, dist: running.dist, goAt: performance.now() - running.el, going: running.el >= 0, guest: running.el >= 0, mine: running.el >= 0 ? -1 : null, results: new Map(running.results.map((x) => [x.id, x])) }; world.setRace(race.dist); if (!race.going) place(0); }
    }
  });
  on('race', beginRace);
  on('finish', (f) => { if (race && f.race === race.id && !race.results.has(f.id)) addResult(f.id, boats.get(f.id)?.member.name || '?', f.ms); });
  on('botfull', (id) => { bots.get(id)?.sim.close(); bots.delete(id); toast('Alle acht Bahnen sind belegt'); });
  on('status', showStatus);

  // Der gemeinsame Treffpunkt braucht keinen Code im Link, die normale Adresse genügt.
  history.replaceState(null, '', code && code !== MAIN_ROOM ? '#' + code : location.pathname);
  $('roomCode').textContent = !code ? 'Allein' : code === MAIN_ROOM ? 'Treffpunkt' : code; $('copy').hidden = !code;
  if (code) room.enter(code); else room.solo();
  resize(); keepAwake();
  if (goal.kind !== 'frei') toast(`Dein Ziel: ${goalName()}. Viel Spaß!`);
}

let status = '';
function showStatus(s) {
  status = s;
  if (s === 'full') { leave(); showError('Alle acht Bahnen sind belegt. Versuche es später noch einmal oder öffne einen eigenen Raum.'); }
}
function statusText() {
  if (status === 'solo') return 'Nur du und deine Tempoboote';
  if (status === 'offline') return 'Keine Internetverbindung, du ruderst allein';
  if (status === 'connecting') return 'Raum wird verbunden …';
  if (status === 'reconnecting') return 'Verbindung weg, ich verbinde neu …';
  const n = [...boats.values()].filter((b) => !b.member.bot).length;
  return n > 1 ? `${n} Ruderer online` : 'Noch niemand da. Schick deinen Freunden den Link.';
}

function leave() {
  keepTraining();
  room?.leave(); room = null;
  for (const b of bots.values()) b.sim.close();
  bots.clear(); race = null; world.setRace(null);
  for (const id of [...boats.keys()]) removeBoat(id);
  lobby = true; $('hud').hidden = true; $('countdown').hidden = true; $('goalDlg').close();
  document.body.classList.add('in-lobby'); useLake(store.get('lake', 'bergsee')); lobbyScene(); showDevice(); logbook.offer(); showOnline(undefined); watch.start();
}

function place(p) { self.offset = p; self.base = erg?.rowed ?? 0; self.prev = null; me.pos = p; boats.get(me.id)?.track.jump(p); }

// Regelmäßig senden, auch wenn das Fenster verdeckt ist.
setInterval(() => {
  if (!room || lobby) return;
  tickRace(performance.now()); // verdeckte Fenster zeichnen keine Bilder, sollen den Start aber nicht verpassen
  me.pos = myPos();
  room.sendState({ id: me.id, p: myPos(), v: waiting() ? 0 : erg?.data.speed || 0, r: erg?.data.spm || 0, w: erg?.data.watts || 0, k: erg?.strokes || 0 });
  for (const b of bots.values()) { b.m.pos = botPos(b); room.sendState({ id: b.m.id, p: botPos(b), v: waiting() ? 0 : b.sim.data.speed, r: b.sim.data.spm, w: b.sim.data.watts, k: b.sim.strokes }); }
}, 160);

// ---------- Tempoboote ----------
const botPos = (b) => (waiting() ? 0 : b.offset + b.sim.rowed - b.base);
function addPacer(sec) {
  const m = { id: newId(), name: `Tempo ${clock(sec)}`, color: '#f4f2ec', lane: null, bot: true, demo: false, pos: myPos() };
  const b = { m, sim: new SimErg(sec, sec < 115 ? 28 : sec < 140 ? 24 : 20), base: 0, offset: myPos(), done: true };
  bots.set(m.id, b);
  if (!room.addBot(m)) { b.sim.close(); bots.delete(m.id); toast('Alle acht Bahnen sind belegt'); return; }
  if (waiting()) b.sim.paused = true;
  b.sim.addEventListener('catch', () => boats.get(m.id)?.model.catch());
  b.sim.addEventListener('sample', () => {
    const boat = boats.get(m.id); if (!boat) return;
    const now = performance.now(), p = botPos(b);
    boat.track.set(p, waiting() ? 0 : b.sim.data.speed);
    boat.model.spm = b.sim.data.spm; boat.stats = { r: b.sim.data.spm, w: b.sim.data.watts };
    if (race?.going && !b.done) { const ms = crossing(b.prev, now, p); if (ms != null) { b.done = true; finish(m, ms); } }
    b.prev = { t: now, p };
  });
}
function removePacers() { for (const [id, b] of bots) { b.sim.close(); bots.delete(id); room.removeBot(id); } }

// ---------- Rennen ----------
function startRace(dist) {
  room.sendRace({ id: newId(), dist, el: -6000, results: [] });
}
function beginRace(r) {
  $('resultDlg').close();
  if (!r) { race = null; world.setRace(null); return; }
  race = { id: r.id, dist: r.dist, goAt: performance.now() - r.el, going: false, results: new Map(), mine: null };
  world.setRace(r.dist);
  for (const b of boats.values()) b.track.jump(0);
  if (erg?.kind === 'sim') erg.paused = true;
  for (const b of bots.values()) b.sim.paused = true;
  self.prev = null;
}
let lastCount = null;
function tickRace(now) {
  const box = $('countdown');
  if (!race) { box.hidden = true; return; }
  const left = (race.goAt - now) / 1000;
  if (!race.going) {
    const n = Math.ceil(left);
    if (n !== lastCount) { lastCount = n; box.textContent = n > 3 ? 'Bereit' : n; box.hidden = false; if (n <= 3 && n > 0) sound.beep(520, 0.18); }
    if (left <= 0) {
      race.going = true; lastCount = null; box.textContent = 'Los!'; sound.beep(1040, 0.6);
      place(0);
      if (erg?.kind === 'sim') erg.restart();
      for (const b of bots.values()) { b.sim.restart(); b.base = b.sim.rowed; b.offset = 0; b.done = false; b.prev = null; }
      self.prev = { t: race.goAt, p: 0 };
      showDevice();
    }
  } else box.hidden = left < -1.2;
}
function finish(m, ms) {
  room.sendFinish({ id: m.id, race: race.id, ms });
  addResult(m.id, m.name, ms);
}
function addResult(id, name, ms) {
  race.results.set(id, { id, name, ms });
  if (id === me.id) { sound.beep(780, 0.5); $('resultDlg').showModal(); } else if (!race.guest) toast(`${name} im Ziel: ${clock(ms / 1000, true)}`);
  drawResults();
}
function drawResults() {
  const list = [...race.results.values()].sort((a, b) => a.ms - b.ms);
  const mine = list.findIndex((x) => x.id === me.id);
  $('resultTitle').textContent = mine === 0 ? 'Gewonnen!' : mine > 0 ? `Platz ${mine + 1} über ${metres(race.dist)} m` : `${metres(race.dist)} m`;
  $('results').replaceChildren(...list.map((x, i) => {
    const li = document.createElement('li'), c = document.createElement('i'), n = document.createElement('span'), s = document.createElement('small'), t = document.createElement('b');
    c.style.background = boats.get(x.id)?.member.color || '#888';
    n.textContent = x.name; s.textContent = `${clock((x.ms / 1000 / race.dist) * 500, true)} /500 m`; n.append(s);
    t.textContent = clock(x.ms / 1000, true);
    li.append(`${i + 1}.`, c, n, t);
    return li;
  }));
}

// ---------- Anzeige ----------
let toastTimer;
function toast(t, ms = 3500) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => ($('toast').hidden = true), ms); }

// Sprechblase, die kurz aufploppt (alle 500 m mit der Zeit für die letzten 500 m)
let sprechTimer;
function say(text, ms = 4500) {
  const b = $('sprech'); b.textContent = text; b.hidden = false;
  b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
  clearTimeout(sprechTimer); sprechTimer = setTimeout(() => (b.hidden = true), ms);
}
const QUIPS = ['Da staunt der Hecht!', 'Läuft wie geschmiert!', 'Nicht nachlassen, Keule!', 'Mehr Dampf auf die Riemen!', 'Die Enten gucken schon neidisch.', 'Hui, das zieht!', 'Weiter so, du Wasserratte!', 'Schaum vorm Bug!'];
const split = { mark: 0, at: 0 };

function gapText(g) {
  if (Math.abs(g) < 1) return 'gleichauf';
  return `${g > 0 ? '+' : '−'}${Math.abs(g) < 1000 ? Math.round(Math.abs(g)) + ' m' : (Math.abs(g) / 1000).toFixed(1).replace('.', ',') + ' km'}`;
}

function drawCurve(f) {
  const c = $('curve'), g = c.getContext('2d'), max = Math.max(...f, 1) * 1.08;
  g.clearRect(0, 0, c.width, c.height);
  g.beginPath(); g.moveTo(0, c.height);
  f.forEach((v, i) => g.lineTo((i / (f.length - 1)) * c.width, c.height - (Math.max(v, 0) / max) * (c.height - 4)));
  g.lineTo(c.width, c.height); g.fillStyle = 'rgba(228,87,46,.5)'; g.fill(); g.strokeStyle = '#ffb199'; g.lineWidth = 4; g.stroke();
}

const rows = new Map();
function drawHud() {
  const d = erg?.data, v = d?.speed || 0, mine = boats.get(me.id), pos = mine.track.pos;
  $('mPace').textContent = pace(v); $('mSpm').textContent = d?.spm || 0; $('mWatts').textContent = d?.watts || (v > 0.8 ? Math.round(speedToWatts(v)) : 0);
  const racing = race && race.mine == null;
  const rowed = erg ? erg.rowed - rowedStart.at : 0;
  const toGo = !racing && goalOn() && goal.kind === 'strecke';
  const dist = racing ? race.dist - Math.max(pos, 0) : toGo ? Math.ceil(goalLeft()) : rowed;
  $('mDist').textContent = metres(dist);
  const mark = Math.floor(Math.max(rowed, 0) / 500);
  if (mark !== split.mark) {
    const time = d?.elapsed || 0;
    if (mark === split.mark + 1 && ANIME.value && time > split.at) say(`${metres(mark * 500)} m! Die letzten 500 in ${clock(Math.round(time - split.at))}. ${QUIPS[Math.floor(Math.random() * QUIPS.length)]}`);
    split.mark = mark; split.at = time;
  }
  $('mDistLabel').textContent = racing ? 'Meter bis ins Ziel' : toGo ? `Meter bis ${goalName()}` : 'Meter';
  const raceClock = race?.going && !race.guest, timeLeft = !raceClock && goalOn() && goal.kind === 'zeit';
  const t = raceClock ? (race.mine ?? performance.now() - race.goAt) / 1000 : timeLeft ? Math.ceil(goalLeft()) : waiting() ? 0 : d?.elapsed || 0;
  $('mTime').textContent = clock(t);
  $('mTimeLabel').textContent = timeLeft ? `Restzeit von ${goal.min} Min.` : 'Zeit';
  $('hrBox').hidden = !d?.hr; $('mHr').textContent = d?.hr || 0;
  mine.model.drawScreen(pace(v), `${d?.spm || 0}/min`, `${metres(dist)} m`);
  $('roomStatus').textContent = statusText();
  $('bRace').textContent = race ? 'Rennen beenden' : 'Rennen';

  const list = [...boats.values()].sort((a, b) => b.track.pos - a.track.pos);
  for (const [id, r] of rows) if (!boats.has(id)) { r.li.remove(); rows.delete(id); }
  list.forEach((b, i) => {
    let r = rows.get(b.member.id);
    if (!r) {
      const li = document.createElement('li'), c = document.createElement('i'), n = document.createElement('span'), name = document.createElement('span'), s = document.createElement('small'), g = document.createElement('span');
      n.className = 'n'; g.className = 'g'; n.append(name, s); li.append(c, n, g);
      rows.set(b.member.id, (r = { li, c, name, s, g }));
    }
    const isMe = b === mine;
    r.li.className = isMe ? 'me' : '';
    r.c.style.background = b.member.color;
    r.name.textContent = b.member.name + (isMe ? ' (du)' : '');
    const sp = isMe ? d?.spm || 0 : b.stats.r, speed = isMe ? v : b.track.v;
    r.s.textContent = speed > 0.8 ? `${pace(speed)} /500 m, ${Math.round(sp)} S/min${b.member.demo ? ', Demo' : ''}` : 'pausiert';
    r.g.textContent = isMe ? '' : gapText(b.track.pos - pos);
    if ($('boats').children[i] !== r.li) $('boats').insertBefore(r.li, $('boats').children[i] || null);
    b.tag?.draw(gapText(b.track.pos - pos));
  });
  const ahead = Math.max(...list.filter((b) => b !== mine && !b.member.bot).map((b) => b.track.pos), -Infinity);
  $('catchUp').hidden = !!race || !(ahead - pos > 60);
}

// ---------- Kamera ----------
const VIEWS = { ego: 'Ego', hinten: 'Verfolger', ufer: 'Begleitboot' };
let view = store.get('view', 'ego'); if (!VIEWS[view]) view = 'ego';
let theme = store.get('theme', 'morgen'); if (!THEMES[theme]) theme = 'morgen';
const look = { yaw: 0, pitch: 0 }, eye = new THREE.Vector3(), aim = new THREE.Vector3(), headSmooth = new THREE.Vector3(0, 1, -0.2);
let drag = null;
$('scene').addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, ...look }; $('scene').setPointerCapture(e.pointerId); });
$('scene').addEventListener('pointermove', (e) => { if (drag) { look.yaw = drag.yaw + (e.clientX - drag.x) * 0.004; look.pitch = THREE.MathUtils.clamp(drag.pitch + (e.clientY - drag.y) * 0.003, -0.7, 0.8); } });
$('scene').addEventListener('pointerup', () => (drag = null));
$('scene').addEventListener('dblclick', () => (look.yaw = look.pitch = 0));

const UP = new THREE.Vector3(0, 1, 0);
function aimCamera(dt, time, model) {
  const x = 0, tall = camera.aspect < 1;
  let dir;
  if (lobby) {
    const a = 0.75 + Math.sin(time * 0.05) * 0.2;
    eye.set(x + Math.sin(a) * 6.2, 1.5, Math.cos(a) * 6.2); aim.set(x - 1.9, 0.75, 0); camera.fov = 48;
  } else if (view === 'ego') {
    // Der Blick bewegt sich mit dem Schlag, so wie dein Kopf auf dem Rollsitz.
    const h = model.head.position;
    headSmooth.lerp(aim.set(0, 0.62 + h.y * 0.45, h.z * 0.92), 1 - Math.exp(-dt * 16));
    eye.set(x, headSmooth.y + 0.04, headSmooth.z + 0.06); aim.set(x, eye.y - 1.12, eye.z + 3); camera.fov = tall ? 92 : 80;
  } else if (view === 'hinten') { eye.set(x, 2.5, 7.6); aim.set(x, 0.7, -5); camera.fov = tall ? 75 : 52; }
  else { eye.set(x + 6.4, 1.9, -4.4); aim.set(x, 0.55, 0.3); camera.fov = tall ? 70 : 46; }
  dir = aim.clone().sub(eye);
  if (!lobby) {
    const s = new THREE.Spherical().setFromVector3(dir);
    s.theta += look.yaw; s.phi = THREE.MathUtils.clamp(s.phi - look.pitch, 0.3, 2.7);
    if (view !== 'ego') { // um das Boot kreisen
      const o = new THREE.Vector3(eye.x - x, eye.y - 0.6, eye.z), so = new THREE.Spherical().setFromVector3(o);
      so.theta += look.yaw; so.phi = THREE.MathUtils.clamp(so.phi - look.pitch, 0.15, 1.6); o.setFromSpherical(so); eye.set(x + o.x, o.y + 0.6, o.z);
    }
    dir.setFromSpherical(s);
  }
  // Gerechnet wird relativ zum Boot, danach mitgedreht und an seinen Ort geschoben.
  eye.applyAxisAngle(UP, home.yaw).add(origin); dir.applyAxisAngle(UP, home.yaw);
  camera.position.copy(eye); camera.lookAt(aim.copy(eye).add(dir));
  const ego = view === 'ego' && !lobby;
  camera.layers[ego ? 'disable' : 'enable'](HEAD_LAYER); camera.layers[ego ? 'enable' : 'disable'](EGO_LAYER);
  camera.updateProjectionMatrix();
}

// ---------- Bildschleife ----------
let last = performance.now(), hudAt = 0, mirrorTurn = false, slow = 0, frames = 0, lobbyMe = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (now - last < 1000 / POWER[power].fps - 4) return; // schnelle Bildschirme melden sich öfter, als wir zeichnen wollen
  const raw = (now - last) / 1000, dt = Math.min(raw, 0.1); last = now;
  const time = now / 1000;
  const mine = boats.get(me.id) || boats.values().next().value;
  if (!mine) return;
  if (lobby) { lobbyMe += 3.6 * dt; mine.track.pos = lobbyMe; mine.model.spm = 21; } else { tickRace(now); for (const b of boats.values()) b.track.update(dt); mine.model.spm = waiting() ? 0 : erg?.data.spm || 0; }

  const pos = mine.track.pos;
  world.pose(pos, mine.member.lane, pos, home); origin.set(home.x, 0, home.z);
  for (const b of boats.values()) {
    const g = b.model.group;
    world.pose(b.track.pos, b.member.lane, pos, spot);
    g.position.set(spot.x, 0, spot.z); g.rotation.y = spot.yaw;
    const gap = g.position.distanceTo(origin); g.visible = !!world.lake || gap < 700; b.model.setDistance(b === mine ? 0 : gap);
    b.model.update(dt, lobby ? 3.6 : b.track.v, time + (b.member.lane ?? 0));
    if (b.tag) b.tag.sprite.position.copy(g.position).sub(origin).clampLength(0, 700).add(origin).setY(1.75 + Math.min(gap, 700) * 0.012);
  }
  world.update(dt, pos, home);
  aimCamera(dt, time, mine.model);
  const tagSize = 0.42 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)); // gleiche Schildgröße in jeder Ansicht
  for (const b of boats.values()) b.tag?.sprite.scale.set(tagSize, tagSize * 0.28, 1);
  if (now - hudAt > 200 && !lobby) { hudAt = now; drawHud(); drawMap(); }

  renderer.shadowMap.needsUpdate = true;
  if (ANIME.value) animePass.render(renderer, scene, camera);
  else { renderer.setRenderTarget(null); renderer.render(scene, camera); }

  const showMirror = !lobby && view === 'ego' && mirrorRect;
  if (showMirror) {
    if ((mirrorTurn = !mirrorTurn)) { // der Spiegel kommt mit jedem zweiten Bild aus
    const tier = isAnimal(me.craft); // höher und weiter hinten, damit der Tierkopf im Spiegel zu sehen ist
    mirrorCam.position.set(0, tier ? 1.6 : 1.55, tier ? 1 : -1.1).applyAxisAngle(UP, home.yaw).add(origin); mirrorCam.lookAt(aim.set(0, tier ? -4.4 : 0.9, -40).applyAxisAngle(UP, home.yaw).add(origin));
    const flip = (on) => { for (const b of boats.values()) if (b.tag) { b.tag.map.repeat.x = on ? -1 : 1; b.tag.map.offset.x = on ? 1 : 0; if (on) b.tag.sprite.scale.set(0.3, 0.084, 1); } };
    flip(true);
    renderer.setRenderTarget(mirrorRT); renderer.render(scene, mirrorCam); renderer.setRenderTarget(null);
    flip(false);
    }
    const m = mirrorRect;
    renderer.autoClear = false;
    renderer.setViewport(m.left, innerHeight - m.bottom, m.width, m.height);
    renderer.render(mirrorScene, mirrorOrtho);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    renderer.autoClear = true;
  }

  // Bei zu wenig Bildern pro Sekunde die Auflösung senken.
  if (raw < 0.12) { slow += raw; if (++frames === 90) { if (slow / 90 > POWER[power].slow && quality > 0.7) { quality = Math.max(0.7, quality * 0.8); resize(); } slow = frames = 0; } }
}

function lobbyScene() {
  for (const id of [...boats.keys()]) removeBoat(id);
  const m = upsertBoat({ ...me, lane: 3 }); m.track.pos = lobbyMe; m.model.free = true;
}

// ---------- Seen ----------
const LAKE_NAMES = { bergsee: 'Bergsee', ...Object.fromEntries(Object.entries(lakeInfo).map(([k, l]) => [k, l.name])) };
let lake = store.get('lake', 'bergsee'); if (!Object.hasOwn(LAKE_NAMES, lake)) lake = 'bergsee';

// Umriss passend in ein Feld einer Zeichenfläche legen
function fit(ring, w, h, pad) {
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const k = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (z1 - z0));
  return ([x, z]) => [w / 2 + (x - (x0 + x1) / 2) * k, h / 2 + (z - (z0 + z1) / 2) * k];
}
const outline = (g, ring, to) => { g.beginPath(); ring.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...to(p))); g.closePath(); };

// Gibt true zurück, wenn der See gewechselt hat.
function useLake(key) {
  if (!Object.hasOwn(LAKE_NAMES, key)) key = 'bergsee';
  const changed = key !== lake;
  lake = key; world.setLake(key); applyTheme();
  $('mapBox').hidden = !world.lake; $('osm').hidden = !world.lake;
  if (world.lake) prepareMap();
  for (const o of $('lakes').querySelectorAll('input')) o.checked = o.value === key;
  showPicks();
  return changed;
}

let mapBase = null, mapTo = null;
function prepareMap() {
  const c = $('map'), l = world.lake, ring = l.rings[0];
  mapTo = fit(ring, c.width, c.height, 16);
  mapBase = document.createElement('canvas'); mapBase.width = c.width; mapBase.height = c.height;
  const g = mapBase.getContext('2d');
  l.rings.forEach((r) => { outline(g, r, mapTo); g.globalCompositeOperation = r === ring ? 'source-over' : 'destination-out'; g.fillStyle = '#2f7f95'; g.fill(); });
  g.globalCompositeOperation = 'source-over';
  outline(g, ring, mapTo); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 3; g.stroke();
  outline(g, l.line, mapTo); g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 2; g.setLineDash([5, 6]); g.stroke(); g.setLineDash([]);
  const s = {}, a = (l.pose(0, -0.5, s), mapTo([s.x, s.z])), b = (l.pose(0, 7.5, s), mapTo([s.x, s.z]));
  g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.strokeStyle = '#e4572e'; g.lineWidth = 5; g.stroke();
}
function drawMap() {
  const l = world.lake; if (!l) return;
  const c = $('map'), g = c.getContext('2d'), s = {}, list = [...boats.values()].sort((a, b) => (a.member.id === me.id) - (b.member.id === me.id));
  g.clearRect(0, 0, c.width, c.height); g.drawImage(mapBase, 0, 0);
  for (const b of list) {
    const mine = b.member.id === me.id, [x, y] = (l.pose(b.track.pos, b.member.lane, s), mapTo([s.x, s.z]));
    g.beginPath(); g.arc(x, y, mine ? 11 : 8, 0, 7); g.fillStyle = b.member.color; g.fill(); g.strokeStyle = mine ? '#fff' : 'rgba(13,38,47,.9)'; g.lineWidth = mine ? 4 : 2; g.stroke();
  }
  const pos = boats.get(me.id).track.pos, total = race ? Math.ceil(race.dist / l.lap) : 0, lap = Math.max(1, Math.floor(pos / l.lap) + 1);
  $('lap').textContent = `Runde ${total ? `${Math.min(lap, total)} von ${total}` : lap}`;
  $('lapLeft').textContent = `${metres(l.lap)} m pro Runde`;
}
$('lakes').append(...Object.entries(LAKE_NAMES).map(([key, name]) => {
  const label = document.createElement('label'), input = document.createElement('input'), c = document.createElement('canvas'), text = document.createElement('span'), small = document.createElement('small');
  input.type = 'radio'; input.name = 'lake'; input.value = key; input.dataset.name = name; c.width = 132; c.height = 96;
  text.textContent = name; small.textContent = lakeInfo[key]?.ort || 'Erfunden, endlos geradeaus'; text.append(small);
  const g = c.getContext('2d'), ring = lakeInfo[key]?.shore;
  if (ring) outline(g, ring, fit(ring, 132, 96, 6)); else { g.beginPath(); g.moveTo(8, 88); g.lineTo(46, 20); g.lineTo(64, 50); g.lineTo(84, 30); g.lineTo(124, 88); g.closePath(); }
  g.fillStyle = ring ? '#58a9bd' : '#8fa3b5'; g.fill();
  input.onchange = () => { useLake(key); store.set('lake', key); };
  label.append(input, c, text); return label;
}));

function applyView() { $('bView').textContent = `Ansicht: ${VIEWS[view]}`; $('mirror').hidden = view !== 'ego'; look.yaw = look.pitch = 0; store.set('view', view); resize(); }
const STYLES = { anime: 'Anime', natur: 'Natur' };
let style = store.get('style', 'anime'); if (!STYLES[style]) style = 'anime';
function applyStyle() { ANIME.value = style === 'anime' ? 1 : 0; $('bStyle').textContent = `Stil: ${STYLES[style]}`; store.set('style', style); }
function applyPower() {
  quality = Math.min(devicePixelRatio, POWER[power].sharp); slow = frames = 0; resize();
  $('bPower').textContent = `Grafik: ${POWER[power].name}`; store.set('power', power);
}
function applyTheme() { world.setTheme(theme); renderer.toneMappingExposure = world.theme.exposure; $('bTheme').textContent = `Licht: ${THEMES[theme].name}`; store.set('theme', theme); }
function applySound() { $('bSound').textContent = sound.on ? 'Ton an' : 'Ton aus'; $('bSound').setAttribute('aria-pressed', sound.on); store.set('sound', sound.on); }
const cycle = (obj, key) => { const k = Object.keys(obj); return k[(k.indexOf(key) + 1) % k.length]; };

let wakeLock;
async function keepAwake() { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* nicht erlaubt */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && !lobby) keepAwake(); });

// ---------- Concept2-Logbuch ----------
const logbook = setupLogbook({
  $, store, idle: () => lobby,
  describe: (w) => `${metres(w.distance)} m in ${clock(w.time / 10)}, ${clock((w.time / 10 / w.distance) * 500, true)} /500 m, beendet am ${w.date.slice(8, 10)}.${w.date.slice(5, 7)}. um ${w.date.slice(11, 16)} Uhr`,
});
function keepTraining() { if (!lobby) logbook.keep(recorder.workout(LAKE_NAMES[lake])); }
setInterval(keepTraining, 20000); // falls das Fenster unerwartet zugeht

// ---------- Bedienung ----------
$('name').value = me.name;
$('colors').append(...COLORS.map((c, i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.style.background = c; b.setAttribute('aria-label', ['Orange', 'Gelb', 'Grün', 'Blau', 'Violett', 'Pink'][i]); b.setAttribute('aria-pressed', c === me.color);
  b.onclick = () => { me.color = c; [...$('colors').children].forEach((o) => o.setAttribute('aria-pressed', o === b)); drawCrafts(); lobbyScene(); };
  return b;
}));
let wantedFigure = me.figur;
$('figures').append(...FIGURES.map((f) => {
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('aria-label', FIGURE_NAMES[f]); b.title = FIGURE_NAMES[f]; b.setAttribute('aria-pressed', f === me.figur);
  const img = document.createElement('img'); img.src = `models/figuren/${f}.png`; img.alt = ''; b.append(img);
  b.onclick = () => { me.figur = f; [...$('figures').children].forEach((o) => o.setAttribute('aria-pressed', o === b)); store.set('figur', f); lobbyScene(); };
  return b;
}));
// ---------- Aufklappfelder ----------
// Zugeklappt steht die aktuelle Wahl mit Bild im Feld. Neue Einträge in CRAFTS oder lakeInfo erscheinen von selbst.
function showPicks() {
  for (const box of document.querySelectorAll('.pick')) {
    const o = box.querySelector('input:checked'), c = box.querySelector('summary canvas'); if (!o) continue;
    const from = o.parentNode.querySelector('canvas'), g = c.getContext('2d');
    c.width = from.width; c.height = from.height; g.drawImage(from, 0, 0);
    box.querySelector('summary b').textContent = o.dataset.name;
  }
}
for (const box of document.querySelectorAll('.pick')) {
  const close = () => { box.open = false; box.querySelector('summary').focus({ preventScroll: true }); };
  // Antippen wählt und klappt zu. Mit den Pfeiltasten bleibt die Liste offen, Enter oder Esc schließt sie.
  box.addEventListener('click', (e) => { if (e.detail && e.target.closest('label')) setTimeout(close); });
  box.addEventListener('keydown', (e) => { if (box.open && (e.key === 'Escape' || (e.key === 'Enter' && e.target.matches('input')))) { e.preventDefault(); close(); } });
}
// ---------- Gefährt ----------
$('crafts').append(...Object.entries(CRAFTS).map(([key, name]) => {
  const label = document.createElement('label'), input = document.createElement('input'), c = document.createElement('canvas');
  input.type = 'radio'; input.name = 'craft'; input.value = key; input.dataset.name = name; c.width = 220; c.height = 150;
  input.onchange = () => setCraft(key);
  label.append(input, c, name); return label;
}));
function setCraft(key) {
  me.craft = craftKey(key); store.set('craft', me.craft);
  for (const o of $('crafts').querySelectorAll('input')) o.checked = o.value === me.craft;
  showPicks();
  $('bCraft').textContent = `Gefährt: ${CRAFTS[me.craft]}`;
  if (lobby) { lobbyScene(); return; }
  const b = boats.get(me.id); upsertBoat({ ...b.member, craft: me.craft });
  room?.updateMe({ craft: me.craft });
}
// Vorschaubilder mit den echten Modellen in der gewählten Bootsfarbe
function drawCrafts() {
  const s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 220 / 150, 0.1, 50), sun = new THREE.DirectionalLight('#fff4da', 3);
  s.background = new THREE.Color('#2f7f95'); sun.position.set(4, 6, 5); s.add(sun, new THREE.HemisphereLight('#dff1ff', '#3f7f90', 2.2));
  cam.position.set(4.3, 2.5, 5.4); cam.lookAt(0, 0.42, 0.15); cam.layers.enable(HEAD_LAYER);
  renderer.setPixelRatio(1); renderer.setSize(220, 150, false);
  for (const o of $('crafts').querySelectorAll('input')) {
    const b = new Boat(me.color, 7, o.value, LOOKS[me.figur]); b.wake.visible = false; b.phase = 0.62; b.pose(); s.add(b.group);
    const animal = isAnimal(o.value); // Tiere von schräg vorn zeigen
    cam.position.set(animal ? 5.6 : 4.3, 2.5, animal ? -4 : 5.4); cam.lookAt(0, 0.42, animal ? -0.2 : 0.15);
    cam.zoom = o.value === 'einer' ? 1 : 1.5; cam.updateProjectionMatrix();
    renderer.setRenderTarget(null); renderer.render(s, cam);
    o.nextSibling.getContext('2d').drawImage(renderer.domElement, 0, 0);
    b.dispose();
  }
  resize(); showPicks();
}

// ---------- Trainingsart ----------
function showGoal() {
  for (const o of $('goalKinds').querySelectorAll('input')) o.checked = o.value === goal.kind;
  for (const [box, input, on] of [['goalKmBox', 'goalKm', goal.kind === 'strecke'], ['goalMinBox', 'goalMin', goal.kind === 'zeit']]) {
    $(box).hidden = !on; $(input).disabled = !on; // ausgeblendete Felder nicht prüfen
  }
  for (const q of document.querySelectorAll('.quick')) for (const b of q.children) b.setAttribute('aria-pressed', Number(b.dataset.v) === (q.dataset.for === 'goalKm' ? goal.km : goal.min));
}
function setGoal(change) { Object.assign(goal, change); store.set('goal', goal); showGoal(); }
for (const o of $('goalKinds').querySelectorAll('input')) o.onchange = () => setGoal({ kind: o.value });
$('goalKm').value = goal.km; $('goalMin').value = goal.min;
$('goalKm').oninput = () => { const v = $('goalKm').valueAsNumber; if (v >= 0.1 && v <= 100) setGoal({ km: v }); };
$('goalMin').oninput = () => { const v = $('goalMin').valueAsNumber; if (v >= 1 && v <= 300) setGoal({ min: Math.round(v) }); };
for (const q of document.querySelectorAll('.quick')) {
  const km = q.dataset.for === 'goalKm';
  q.append(...(km ? KM : MINUTES).map((v) => {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.v = v; b.textContent = km ? kmText(v) : v; b.setAttribute('aria-label', `${km ? kmText(v) : v} ${q.dataset.unit}`);
    b.onclick = () => { $(q.dataset.for).value = v; setGoal(km ? { km: v } : { min: v }); };
    return b;
  }));
}
showGoal();
$('goalEnd').onclick = () => { $('goalDlg').close(); leave(); };

// ---------- Wer ist online? ----------
// now: undefined = sehe noch nach, null = nicht erreichbar, sonst { members, race, lake }
const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; }; // Vorlesegeräte nur bei Änderungen stören
function showOnline(now) {
  const people = (now?.members || []).filter((m) => !m.bot && m.id !== me.id), n = people.length;
  setText($('onlineTitle'), n ? (n === 1 ? '1 Person auf dem Wasser' : `${n} Leute auf dem Wasser`) : 'Wer ist auf dem Wasser?');
  setText($('onlineText'), now === undefined ? 'Ich sehe nach …'
    : now === null ? 'Das lässt sich gerade nicht feststellen. Losrudern kannst du trotzdem.'
    : !n ? 'Gerade niemand. Fahr los, dann sehen dich die anderen hier.'
    : `${Object.hasOwn(LAKE_NAMES, now.lake) ? `Gewässer: ${LAKE_NAMES[now.lake]}. ` : ''}${now.members.length >= MAX_BOATS ? 'Alle acht Bahnen sind belegt.' : now.race ? 'Gerade läuft ein Rennen.' : 'Du kannst einfach mitfahren.'}`);
  $('onlineList').replaceChildren(...people.map((m) => {
    const li = document.createElement('li'), img = document.createElement('img'), n = document.createElement('span'), s = document.createElement('small');
    img.src = `models/figuren/${m.figur || FIGURES[0]}.png`; img.alt = ''; img.style.borderColor = m.color;
    s.textContent = `${CRAFTS[craftKey(m.craft)]}, ${m.v > 0.8 ? `${pace(m.v)} /500 m` : 'macht Pause'}${m.demo ? ', Demo' : ''}`;
    n.append(m.name, s); li.append(img, n); return li;
  }));
  updateEnter();
}
const watch = new Watch(MAIN_ROOM, (now) => { if (lobby) showOnline(now); });

// Zugeklappt geht es zum gemeinsamen Treffpunkt, aufgeklappt in einen eigenen Raum.
function updateEnter() {
  const own = $('ownRoom').open;
  $('online').hidden = own;
  $('enter').textContent = own ? (cleanCode($('code').value) ? 'Raum betreten' : 'Raum öffnen') : $('onlineList').children.length ? 'Mitrudern' : 'Losrudern';
}
function readHash() { const c = cleanCode(location.hash); $('code').value = c; $('ownRoom').open = !!c; updateEnter(); }
$('code').oninput = $('ownRoom').ontoggle = updateEnter; readHash();
addEventListener('hashchange', () => { if (lobby) readHash(); });
$('connect').onclick = $('bErg').onclick = connectPM5;
$('demo').onclick = () => useErg(new SimErg());
$('joinForm').onsubmit = (e) => {
  e.preventDefault();
  if (!$('ownRoom').open) { showError(''); enter(MAIN_ROOM); return; }
  const typed = cleanCode($('code').value);
  if (typed && typed.length < 4) { showError('Ein Raumcode hat mindestens vier Zeichen.'); return; }
  showError(''); enter(typed || newCode());
};
$('solo').onclick = () => { if ($('joinForm').reportValidity()) { showError(''); enter(null); } };
$('copy').onclick = async () => {
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  try { await navigator.clipboard.writeText(location.href); toast(local ? 'Kopiert. Achtung: Dieser Link funktioniert nur auf diesem PC, solange die App nicht im Internet liegt.' : 'Link kopiert', local ? 8000 : 3000); } catch { toast('Kopieren nicht möglich. Nimm den Link aus der Adresszeile.'); }
};
$('bView').onclick = () => { view = cycle(VIEWS, view); applyView(); };
$('bStyle').onclick = () => { style = cycle(STYLES, style); applyStyle(); };
$('bPower').onclick = () => { power = cycle(POWER, power); applyPower(); };
$('bCraft').onclick = () => setCraft(cycle(CRAFTS, me.craft));
$('bTheme').onclick = () => { theme = cycle(THEMES, theme); applyTheme(); };
$('bSound').onclick = () => { sound.on = !sound.on; applySound(); sound.beep(660, 0.15); };
$('bLeave').onclick = leave;
$('catchUp').onclick = () => { const a = [...boats.values()].filter((b) => b.member.id !== me.id && !b.member.bot).map((b) => b.track.pos); if (a.length) place(Math.max(...a)); };
$('bRace').onclick = () => (race ? room.sendRace(null) : $('raceDlg').showModal());
$('distances').append(...[250, 500, 1000, 2000, 5000, 10000].map((d) => { const b = document.createElement('button'); b.textContent = `${d.toLocaleString('de-DE')} m`; b.onclick = () => startRace(d); return b; }));
$('bPacer').onclick = () => { $('pacerRemove').hidden = !bots.size; $('pacerDlg').showModal(); };
$('paces').append(...[100, 110, 115, 120, 125, 130, 140, 150, 165].map((p) => { const b = document.createElement('button'); b.textContent = clock(p); b.onclick = () => addPacer(p); return b; }));
$('pacerRemove').onclick = () => { removePacers(); $('pacerDlg').close(); };
$('again').onclick = () => { $('resultDlg').close(); $('raceDlg').showModal(); };
$('slower').onclick = () => { erg.pace = Math.min(240, erg.pace + 5); showDevice(); };
$('faster').onclick = () => { erg.pace = Math.max(80, erg.pace - 5); showDevice(); };
$('demoPause').onclick = () => { erg.paused = !erg.paused; showDevice(); };
addEventListener('keydown', (e) => {
  if (lobby || e.target.matches('input') || document.querySelector('dialog[open]')) return;
  if (e.key === 'v') $('bView').click();
  if (e.key === 'l') $('bTheme').click();
  if (e.key === 's') $('bStyle').click();
  if (e.key === 'g') $('bPower').click();
});
// Knöpfe ausblenden, solange niemand die Maus oder den Bildschirm berührt.
let idleTimer;
const wake = () => { document.body.classList.remove('idle'); clearTimeout(idleTimer); idleTimer = setTimeout(() => document.body.classList.add('idle'), 6000); };
for (const t of ['pointermove', 'pointerdown', 'keydown', 'focusin']) addEventListener(t, wake);
addEventListener('pagehide', () => { keepTraining(); room?.leave(); watch.stop(); });
addEventListener('pageshow', (e) => { if (e.persisted && lobby) watch.start(); });
showOnline(undefined); watch.start();

await loadRider('models/ernie.vrm');
applyStyle(); applyPower(); applyTheme(); applyView(); applySound(); showDevice(); useLake(lake); setCraft(me.craft); drawCrafts();
document.fonts?.load('700 20px "Barlow Condensed"');
requestAnimationFrame(frame);
