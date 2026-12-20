// Datenquellen: echtes Concept2 (PM5 per Web Bluetooth) und eine Simulation.
// Beide liefern dieselbe Schnittstelle:
//   .data            aktuelle Werte
//   'sample'         neue Distanz liegt vor
//   'catch'          ein Schlag beginnt
//   'force'          Kraftkurve des letzten Schlags
//   'status'         verbunden / getrennt / verbindet neu

const uuid = (n) => `ce06${n}-43e5-11e4-916c-0800200c9a66`;

const u16 = (v, o) => v.getUint16(o, true);
const u24 = (v, o) => v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getUint8(o + 2) << 16);

// Aufbau laut "PM5 Bluetooth Smart Interface Definition" von Concept2.
export const decoders = {
  '0031': (v) => ({
    elapsed: u24(v, 0) / 100,
    dist: u24(v, 3) / 10,
    workoutState: v.getUint8(8),
    active: v.getUint8(9) === 1,
    strokeState: v.getUint8(10),
    drag: v.byteLength > 18 ? v.getUint8(18) : 0,
  }),
  '0032': (v) => ({
    speed: u16(v, 3) / 1000,
    spm: v.getUint8(5) === 255 ? 0 : v.getUint8(5),
    hr: v.getUint8(6) === 255 ? 0 : v.getUint8(6),
  }),
  '0035': (v) => ({
    driveTime: v.getUint8(7) / 100,
    recoveryTime: u16(v, 8) / 100,
    strokeCount: v.byteLength > 19 ? u16(v, 18) : 0,
  }),
  '0036': (v) => ({ watts: u16(v, 3) }),
};

// Die Kraftkurve kommt in mehreren Paketen:
// Byte 0 = Paketzahl (oben) und Werte in diesem Paket (unten), Byte 1 = laufende Nummer.
export class ForceCurve {
  parts = [];
  add(v) {
    const total = v.getUint8(0) >> 4;
    const words = v.getUint8(0) & 15;
    const seq = v.getUint8(1);
    if (seq === 0) this.parts = [];
    const values = [];
    for (let i = 0; i < words && 3 + i * 2 < v.byteLength; i++) values.push(v.getInt16(2 + i * 2, true));
    this.parts[seq] = values;
    if (seq !== total - 1) return null;
    const complete = this.parts.length === total && !this.parts.includes(undefined);
    return complete ? this.parts.flat() : null;
  }
}

class Erg extends EventTarget {
  data = { dist: 0, elapsed: 0, speed: 0, spm: 0, hr: 0, watts: 0, active: false, driveTime: 0, recoveryTime: 0 };
  rowed = 0; // fortlaufende Meter, auch wenn am Monitor ein neues Training beginnt
  strokes = 0;
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}

export class PM5 extends Erg {
  kind = 'pm5';
  #last = null;
  #strokeState = 0;
  #closed = false;
  #idle = true;       // seit einer Weile kein Schlag mehr
  #strokeAt = -1e9;
  #movedAt = 0;       // letzte Meldung mit mehr Distanz
  #reportedSpm = 0;   // Schlagzahl laut Monitor, bleibt nach dem Aufhören stehen
  #monitorStrokes = null;
  #watch = null;
  #curve = new ForceCurve();

  static get supported() { return !!navigator.bluetooth; }

  async connect() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'PM5' }],
      optionalServices: [uuid('0030')],
    });
    this.name = this.device.name || 'PM5';
    this.device.addEventListener('gattserverdisconnected', () => this.#reconnect());
    await this.#open();
    this.#watch = setInterval(() => this.#checkIdle(), 250);
  }

  #stroke() {
    if (performance.now() - this.#strokeAt < 700) return; // derselbe Schlag, doppelt gemeldet
    this.#strokeAt = performance.now();
    this.#idle = false;
    this.data.spm = this.#reportedSpm;
    this.strokes++;
    this.emit('catch');
  }

  // Der PM5 meldet Schlagzahl und Tempo nach dem letzten Schlag noch länger weiter.
  // Bleibt der nächste Schlag deutlich aus, gilt das als Pause.
  #checkIdle() {
    const now = performance.now(), period = this.#reportedSpm ? 60000 / this.#reportedSpm : 2500;
    if (now - this.#strokeAt > Math.min(6000, Math.max(3000, period * 1.6))) this.#idle = true;
    if (this.#idle) this.data.spm = this.data.watts = 0;
    if (this.#idle && now - this.#movedAt > 1200) this.data.speed = 0; // Boot ist ausgerollt
  }

  async #open() {
    const server = await this.device.gatt.connect();
    const service = await server.getPrimaryService(uuid('0030'));
    // Distanz und Status sind Pflicht, der Rest darf auf älteren Monitoren fehlen.
    await this.#listen(service, '0031');
    for (const id of ['0032', '0035', '0036', '003d']) {
      try { await this.#listen(service, id); } catch (e) { console.warn('PM5-Merkmal fehlt:', id, e); }
    }
    try {
      const rate = await service.getCharacteristic(uuid('0034'));
      await rate.writeValue(Uint8Array.of(3)); // alle 100 ms
    } catch (e) { console.warn('Abtastrate nicht gesetzt', e); }
    this.emit('status', 'connected');
  }

  async #listen(service, id) {
    const c = await service.getCharacteristic(uuid(id));
    c.addEventListener('characteristicvaluechanged', (e) => this.receive(id, e.target.value));
    await c.startNotifications();
  }

  receive(id, view) {
    if (id === '003d') {
      const curve = this.#curve.add(view);
      if (curve) this.emit('force', curve);
      return;
    }
    const values = decoders[id](view);
    if (id === '0032') this.#reportedSpm = values.spm;
    Object.assign(this.data, values);
    if (id === '0035') {
      // Ersatz, falls der Beginn eines Durchzugs zwischen zwei Meldungen verloren ging.
      const isNew = this.#monitorStrokes !== null && values.strokeCount > this.#monitorStrokes;
      this.#monitorStrokes = values.strokeCount;
      if (isNew && performance.now() - this.#strokeAt > 2500) this.#stroke();
    }
    this.#checkIdle();
    if (id !== '0031') return;

    const d = this.data;
    if (this.#last !== null && d.dist > this.#last) { this.rowed += d.dist - this.#last; this.#movedAt = performance.now(); }
    this.#last = d.dist;
    if (!d.active) d.speed = d.spm = d.watts = 0;
    if (d.strokeState === 2 && this.#strokeState !== 2) this.#stroke();
    this.#strokeState = d.strokeState;
    this.emit('sample');
  }

  async #reconnect() {
    if (this.#closed) return;
    Object.assign(this.data, { speed: 0, spm: 0, watts: 0, active: false });
    this.emit('status', 'reconnecting');
    for (let i = 0; i < 20 && !this.#closed; i++) {
      await new Promise((r) => setTimeout(r, Math.min(1000 + i * 500, 5000)));
      if (this.#closed) return;
      try { await this.#open(); return; } catch { /* nächster Versuch */ }
    }
    if (!this.#closed) this.emit('status', 'lost');
  }

  close() { this.#closed = true; clearInterval(this.#watch); this.device?.gatt?.disconnect(); }
}

export const paceToSpeed = (sec) => 500 / sec;
export const speedToWatts = (v) => 2.8 * v ** 3;

// Simuliertes Ruderergometer, auch Grundlage der Tempoboote.
export class SimErg extends Erg {
  kind = 'sim';
  name = 'Probefahrt';
  #phase = 0.9;
  #t = performance.now();
  constructor(pace = 135, spm = 24) {
    super();
    this.pace = pace;
    this.data.spm = spm;
    this.spm = spm;
    this.paused = false;
    this.timer = setInterval(() => this.#tick(), 100);
  }
  #tick() {
    const now = performance.now();
    const dt = Math.min((now - this.#t) / 1000, 2);
    this.#t = now;
    const d = this.data;
    const target = this.paused ? 0 : paceToSpeed(this.pace);
    d.speed += (target - d.speed) * (1 - Math.exp(-dt / 1.6));
    if (d.speed < 0.05) d.speed = 0;
    d.spm = this.paused ? 0 : this.spm;
    d.watts = this.paused ? 0 : Math.round(speedToWatts(d.speed));
    d.active = !this.paused;
    this.rowed += d.speed * dt;
    if (!this.paused) {
      d.elapsed += dt;
      this.#phase += (dt * this.spm) / 60;
      if (this.#phase >= 1) {
        this.#phase %= 1;
        this.strokes++;
        this.emit('catch');
        const peak = 60 + d.watts * 0.55;
        this.emit('force', Array.from({ length: 32 }, (_, i) => {
          const x = i / 31;
          return peak * Math.sin(Math.PI * x ** 0.8) * (1 + 0.05 * Math.sin(x * 9 + this.strokes));
        }));
      }
    }
    this.emit('sample');
  }
  restart() { this.data.speed = 0; this.paused = false; this.#phase = 0.95; }
  close() { clearInterval(this.timer); }
}
