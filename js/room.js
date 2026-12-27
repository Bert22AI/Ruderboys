// Gemeinsamer Raum ohne eigenen Server: Die Browser verbinden sich per WebRTC.
// Wer den Raum zuerst betritt, vermittelt zwischen allen. Fällt dieser Browser weg,
// übernimmt automatisch ein anderer, weil alle erneut enter() durchlaufen.

const PREFIX = 'bootshaus-rudern-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const MAX_BOATS = 8;
// Gemeinsamer Treffpunkt für alle. Beim Ausprobieren am eigenen PC ein anderer, damit Tests niemanden stören.
export const MAIN_ROOM = /^(localhost|127\.|\[::1\])/.test(location.hostname) ? 'TREFFPUNKT-TEST' : 'TREFFPUNKT';
export const FIGURES = ['blau', 'rot', 'gruen', 'orange', 'lila', 'tuerkis']; // Anime-Figuren, jede im Raum nur einmal

export const newCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHABET[b % ALPHABET.length]).join('');
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
export const newId = () => crypto.randomUUID().slice(0, 13);

const num = (x, lo, hi) => { const n = Number(x); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 0; };
const text = (x, n) => String(x ?? '').slice(0, n);

// Alles, was von anderen Browsern kommt, wird auf bekannte Felder und Bereiche reduziert.
const cleanMember = (m) => ({
  id: text(m?.id, 20),
  name: text(m?.name, 18) || 'Gast',
  color: /^#[0-9a-f]{6}$/i.test(m?.color) ? m.color : '#e4572e',
  lane: m?.lane == null ? null : Math.round(num(m.lane, 0, MAX_BOATS - 1)),
  craft: text(m?.craft, 12),
  figur: FIGURES.includes(m?.figur) ? m.figur : '',
  bot: !!m?.bot,
  demo: !!m?.demo,
  pos: num(m?.pos, -1e6, 1e6),
  v: num(m?.v, 0, 12),
});
const cleanState = (s) => ({
  t: 's', id: text(s.id, 20),
  p: num(s.p, -1e6, 1e6), v: num(s.v, 0, 12), r: num(s.r, 0, 80),
  w: num(s.w, 0, 3000), k: num(s.k, 0, 1e7),
});
const cleanRace = (r) => r && ({
  id: text(r.id, 20), dist: num(r.dist, 100, 50000), el: num(r.el, -20000, 1e8),
  results: Array.isArray(r.results)
    ? r.results.slice(0, 20).map((x) => ({ id: text(x?.id, 20), name: text(x?.name, 18), ms: num(x?.ms, 0, 1e8) })) : [],
});

export class Room extends EventTarget {
  members = new Map();
  #conns = new Map(); // nur beim Vermittler: Verbindung -> { ids, seen, watch }
  #uplink = null;
  #peer = null;
  #left = false;
  #gen = 0;
  #getRace;
  #getLake;

  constructor(me, getRace, getLake) {
    super();
    this.me = me;
    this.#getRace = getRace;
    this.#getLake = getLake;
    this.mine = new Map([[me.id, me]]); // eigenes Boot und eigene Tempoboote
    this.timer = setInterval(() => this.#heartbeat(), 2000);
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  solo() {
    this.isHost = true;
    this.#claimOwn();
    this.emit('status', 'solo');
  }

  enter(code) {
    this.code = code;
    if (!window.Peer) { this.solo(); this.emit('status', 'offline'); return; }
    this.#attempt();
  }

  #attempt() {
    if (this.#left) return;
    const gen = ++this.#gen;
    this.#peer?.destroy();
    this.#uplink = null;
    this.#conns.clear();
    this.emit('status', 'connecting');

    const peer = (this.#peer = new window.Peer(PREFIX + this.code));
    const stale = () => gen !== this.#gen || this.#left;
    peer.on('open', () => {
      if (stale() || this.isHost) return; // erneutes 'open' nach kurzem Netzausfall
      this.isHost = true;
      // Nach einer Übernahme bleiben nur eigene Boote, die anderen melden sich neu an.
      for (const id of [...this.members.keys()]) if (!this.mine.has(id)) this.#remove(id);
      this.#claimOwn();
      this.emit('status', 'connected');
    });
    peer.on('connection', (c) => this.#accept(c));
    peer.on('disconnected', () => { if (!stale() && !peer.destroyed) setTimeout(() => !stale() && !peer.destroyed && peer.reconnect(), 2000); });
    peer.on('error', (e) => {
      if (stale()) return;
      if (e.type === 'unavailable-id' && !this.isHost) this.#join(gen);
      else if (this.isHost && e.type !== 'unavailable-id') console.warn('Raum:', e.type);
      else { this.isHost = false; this.#retry(gen, e.type); }
    });
  }

  #join(gen) {
    this.#peer.destroy();
    const peer = (this.#peer = new window.Peer());
    const stale = () => gen !== this.#gen || this.#left;
    const timeout = setTimeout(() => !stale() && !this.#uplink && this.#retry(gen, 'timeout'), 15000);
    peer.on('error', (e) => { clearTimeout(timeout); if (!stale() && !this.#uplink?.open) this.#retry(gen, e.type); });
    peer.on('open', () => {
      if (stale()) return;
      const c = peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
      c.on('open', () => {
        clearTimeout(timeout);
        if (stale()) return;
        this.#uplink = c;
        this.seen = performance.now();
        c.send({ t: 'hello', list: [...this.mine.values()] });
      });
      c.on('data', (msg) => { if (!stale()) { this.seen = performance.now(); this.#fromHost(msg); } });
      c.on('close', () => !stale() && this.#retry(gen, 'host-left'));
    });
  }

  #retry(gen, why) {
    if (gen !== this.#gen || this.#left) return;
    console.info('Raum verbindet neu:', why);
    this.isHost = false;
    this.#gen++;
    const next = this.#gen;
    this.emit('status', 'reconnecting');
    setTimeout(() => next === this.#gen && this.#attempt(), 400 + Math.random() * 2200);
  }

  #heartbeat() {
    const now = performance.now();
    if (this.isHost) {
      for (const [c, info] of this.#conns) {
        if (now - info.seen > 15000) { c.close(); this.#drop(c); } else if (c.open) c.send(info.watch ? this.#welcome() : { t: 'ping' });
      }
    } else if (this.#uplink && now - this.seen > 15000) this.#retry(this.#gen, 'host-silent');
  }

  // ---------- Vermittler ----------
  #freeLane() {
    const used = new Set([...this.members.values()].map((m) => m.lane));
    return [3, 4, 2, 5, 1, 6, 0, 7].find((l) => !used.has(l)) ?? null;
  }

  // Menschen bekommen ihre Wunschfigur, wenn kein anderer Mensch sie hat; sonst die erste freie.
  // Tempoboote nehmen, was noch übrig ist.
  #freeFigure(m) {
    const others = [...this.members.values()].filter((o) => o.id !== m.id);
    const people = new Set(others.filter((o) => !o.bot).map((o) => o.figur)), all = new Set(others.map((o) => o.figur));
    if (!m.bot && m.figur && !people.has(m.figur)) return m.figur;
    return FIGURES.find((f) => !all.has(f)) ?? FIGURES.find((f) => !people.has(f)) ?? FIGURES[others.length % FIGURES.length];
  }

  #claimOwn() { for (const m of this.mine.values()) this.#seat(m); }

  #seat(raw, wish = raw.lane) {
    const m = cleanMember(raw);
    const known = this.members.get(m.id);
    if (!known && this.members.size >= MAX_BOATS) return null;
    const taken = [...this.members.values()].some((o) => o.lane === wish && o.id !== m.id);
    m.lane = known ? known.lane : wish != null && !taken ? wish : this.#freeLane();
    m.figur = known?.figur || this.#freeFigure(m);
    this.#upsert(m);
    return m;
  }

  #accept(c) {
    c.on('open', () => this.#conns.set(c, { ids: new Set(), seen: performance.now() }));
    c.on('data', (msg) => this.#fromClient(c, msg));
    c.on('close', () => this.#drop(c));
    c.on('error', () => this.#drop(c));
  }

  #drop(c) {
    const info = this.#conns.get(c);
    if (!info) return;
    this.#conns.delete(c);
    for (const id of info.ids) { this.#remove(id); this.#broadcast({ t: 'bye', id }); }
  }

  #fromClient(c, msg) {
    const info = this.#conns.get(c);
    if (!info || !msg) return;
    info.seen = performance.now();
    const owns = (id) => info.ids.has(text(id, 20));
    const add = (raw) => {
      const id = text(raw?.id, 20);
      // Eine Kennung gehört immer nur einer Verbindung.
      if (!id || this.mine.has(id)) return;
      for (const [o, oi] of this.#conns) if (o !== c && oi.ids.has(id)) { oi.ids.delete(id); }
      const m = this.#seat(raw);
      if (!m) { c.send({ t: 'full', id }); return; }
      info.ids.add(id);
      this.#broadcast({ t: 'member', m }, c);
      return m;
    };
    switch (msg.t) {
      case 'hello': {
        info.watch = !!msg.watch; // schaut nur von der Startseite aus zu
        if (!info.watch && Array.isArray(msg.list)) msg.list.slice(0, MAX_BOATS).forEach(add);
        c.send(this.#welcome());
        break;
      }
      case 'add': { const m = add(msg.m); if (m) c.send({ t: 'member', m }); break; }
      case 'bye':
        if (owns(msg.id)) { info.ids.delete(msg.id); this.#remove(msg.id); this.#broadcast({ t: 'bye', id: msg.id }, c); }
        break;
      case 's': case 'finish':
        if (owns(msg.id)) this.#relay(msg, c);
        break;
      case 'race': if (info.ids.size) this.#relay(msg, c); break;
    }
  }

  #relay(msg, from) { const clean = this.#apply(msg); if (clean) this.#broadcast(clean, from); }
  #broadcast(msg, except) { for (const [c, info] of this.#conns) if (c !== except && c.open && !info.watch) c.send(msg); }
  #welcome() { return { t: 'welcome', members: [...this.members.values()].map((m) => ({ ...m, pos: this.mine.get(m.id)?.pos ?? m.pos })), race: this.#getRace(), lake: this.#getLake() }; }

  // ---------- Teilnehmer ----------
  #fromHost(msg) {
    switch (msg?.t) {
      case 'welcome': {
        const list = (Array.isArray(msg.members) ? msg.members : []).slice(0, MAX_BOATS).map(cleanMember);
        const ids = new Set(list.map((m) => m.id));
        for (const id of [...this.members.keys()]) if (!ids.has(id)) this.#remove(id);
        const first = !this.members.has(this.me.id);
        list.forEach((m) => this.#upsert(m));
        this.emit('status', 'connected');
        this.emit('welcome', { race: cleanRace(msg.race), lake: text(msg.lake, 20), first });
        break;
      }
      case 'member': this.#upsert(cleanMember(msg.m)); break;
      case 'bye': this.#remove(text(msg.id, 20)); break;
      case 'full':
        if (msg.id === this.me.id) { this.leave(); this.emit('status', 'full'); } else { this.mine.delete(msg.id); this.emit('botfull', msg.id); }
        break;
      case 's': case 'race': case 'finish': this.#apply(msg); break;
    }
  }

  // ---------- gemeinsam ----------
  #upsert(m) {
    if (!m.id) return;
    this.members.set(m.id, m);
    if (this.mine.has(m.id)) Object.assign(this.mine.get(m.id), { lane: m.lane, figur: m.figur });
    this.emit('member', m);
  }
  #remove(id) { if (this.members.delete(id)) this.emit('bye', id); }

  #apply(msg) {
    if (msg.t === 's') { const s = cleanState(msg), m = this.members.get(s.id); if (m) { m.pos = s.p; m.v = s.v; } this.emit('state', s); return s; }
    if (msg.t === 'finish') {
      const f = { t: 'finish', id: text(msg.id, 20), race: text(msg.race, 20), ms: num(msg.ms, 0, 1e8) };
      this.emit('finish', f); return f;
    }
    if (msg.t === 'race') {
      const r = { t: 'race', race: cleanRace(msg.race) || null };
      this.emit('race', r.race); return r;
    }
  }

  #send(msg) { if (this.isHost) this.#broadcast(msg); else if (this.#uplink?.open) this.#uplink.send(msg); }

  sendState(s) { const m = this.members.get(s.id); if (m) m.v = s.v; this.#send({ t: 's', ...s }); }
  sendFinish(f) { this.#send({ t: 'finish', ...f }); }
  sendRace(race) { this.#send({ t: 'race', race }); this.emit('race', race); }

  updateMe(patch) {
    Object.assign(this.me, patch);
    if (this.isHost) { const m = this.#seat(this.me); if (m) this.#broadcast({ t: 'member', m }); } else this.#send({ t: 'add', m: this.me });
  }
  addBot(m) {
    if (this.members.size >= MAX_BOATS) return false;
    this.mine.set(m.id, m);
    if (this.isHost) { const seated = this.#seat(m); this.#broadcast({ t: 'member', m: seated }); } else this.#send({ t: 'add', m });
    return true;
  }
  removeBot(id) { this.mine.delete(id); this.#remove(id); this.#send({ t: 'bye', id }); }

  leave() {
    this.#left = true;
    clearInterval(this.timer);
    this.#peer?.destroy();
  }
}

// Zuschauer für die Startseite: zeigt, wer im Raum ist, ohne selbst mitzufahren.
// show bekommt { members, race, lake } oder null, wenn der Raum nicht erreichbar ist.
export class Watch {
  #peer = null;
  #conn = null;
  #timer = null;
  #due = 0;        // spätestens dann neu nachsehen
  #trying = false;

  constructor(code, show) { this.code = code; this.show = show; }

  start() {
    if (this.#timer) return;
    this.#timer = setInterval(() => { if (!document.hidden && performance.now() > this.#due) this.#look(); }, 1000);
    this.#look();
  }
  stop() {
    clearInterval(this.#timer); this.#timer = null; this.#trying = false;
    const p = this.#peer; this.#peer = this.#conn = null; p?.destroy();
  }

  #wait(ms) { this.#due = performance.now() + ms; }
  #look() {
    if (!window.Peer) { this.#wait(8000); this.show(null); return; }
    if (this.#trying) this.show(null); // letzter Versuch blieb ohne Antwort
    this.#trying = true; this.#wait(15000);
    const old = this.#conn; this.#conn = null; old?.close();
    let peer = this.#peer;
    if (peer && !peer.destroyed) {
      if (peer.disconnected) peer.reconnect(); else if (peer.open) this.#connect(peer);
      return;
    }
    peer = this.#peer = new window.Peer();
    peer.on('open', () => { if (peer === this.#peer && !this.#conn?.open) this.#connect(peer); });
    peer.on('error', (e) => {
      if (peer !== this.#peer || this.#conn?.open) return;
      this.#trying = false; this.#wait(8000);
      if (e.type === 'peer-unavailable') this.show({ members: [], race: null, lake: '' }); // niemand da
      else { this.#peer = null; peer.destroy(); this.show(null); }
    });
  }
  #connect(peer) {
    const c = (this.#conn = peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' }));
    c.on('open', () => c.send({ t: 'hello', watch: true, list: [] }));
    c.on('data', (msg) => {
      if (c !== this.#conn || msg?.t !== 'welcome') return;
      this.#trying = false; this.#wait(12000);
      c.send({ t: 'ping' }); // sonst hält uns der Vermittler für verschwunden
      this.show({ members: (Array.isArray(msg.members) ? msg.members : []).slice(0, MAX_BOATS).map(cleanMember), race: cleanRace(msg.race) || null, lake: text(msg.lake, 20) });
    });
    // Der Vermittler ist weg. Den anderen kurz Zeit lassen, zu übernehmen.
    c.on('close', () => { if (c === this.#conn) { this.#conn = null; this.#trying = false; this.#wait(4000); } });
  }
}