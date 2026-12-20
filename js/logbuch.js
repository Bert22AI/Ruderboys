// Training aufzeichnen und ins Concept2-Logbuch eintragen.
// Der Serverteil liegt in netlify/functions/logbuch.mjs. Fehlt er (zum Beispiel lokal)
// oder ist er nicht eingerichtet, bleibt hier alles unsichtbar.

const SPLIT = 300;       // Abschnitte von fünf Minuten
const MIN_METRES = 100;  // kürzere Fahrten nicht anbieten
const two = (n) => String(n).padStart(2, '0');
const localTime = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`; };

// Zählt nur, was der PM5 meldet. Beginnt am Monitor ein neues Training, läuft die Aufzeichnung weiter.
export class Recorder {
  constructor() { this.reset(); }
  reset() {
    this.id = Date.now(); this.dist = this.time = 0; this.end = 0; this.drag = 0; this.count = 0;
    this.strokes = []; this.marks = []; this.hr = [0, 0]; this.part = { count: 0, hr: [0, 0] };
    this.last = null;
  }
  attach(erg) { this.last = { rowed: erg.rowed, elapsed: erg.data.elapsed }; }
  sample(erg) {
    if (erg.kind !== 'pm5') return;
    const d = erg.data;
    if (!this.last) { this.attach(erg); return; }
    const metres = erg.rowed - this.last.rowed, sec = Math.max(0, d.elapsed - this.last.elapsed);
    this.last = { rowed: erg.rowed, elapsed: d.elapsed };
    if (!this.dist && metres <= 0) return; // Zeit zählt erst ab dem ersten Meter
    this.dist += metres; this.time += sec;
    if (metres > 0) this.end = Date.now();
    if (d.drag) this.drag = d.drag;
    if (d.hr && sec) for (const h of [this.hr, this.part.hr]) { h[0] += d.hr * sec; h[1] += sec; }
    if (this.time >= (this.marks.length + 1) * SPLIT) this.marks.push(this.mark());
  }
  mark() {
    const { count, hr } = this.part;
    this.part = { count: 0, hr: [0, 0] };
    return { d: Math.round(this.dist), t: Math.round(this.time * 10), count, heart: hr[1] ? Math.round(hr[0] / hr[1]) : 0 };
  }
  stroke(erg) {
    if (erg.kind !== 'pm5') return;
    const d = erg.data;
    this.count++; this.part.count++;
    if (d.speed > 0.8) this.strokes.push({ t: Math.round(this.time * 10), d: Math.round(this.dist * 10), p: Math.round(5000 / d.speed), spm: d.spm, hr: d.hr || undefined });
  }
  // Fertiges Training, so wie es der Serverteil erwartet; null, wenn es zu kurz ist.
  workout(place) {
    const distance = Math.round(this.dist), time = Math.round(this.time * 10);
    if (distance < MIN_METRES || time < 100) return null;
    const open = { ...this.part, hr: [...this.part.hr] }, marks = [...this.marks, this.mark()];
    this.part = open; // der laufende Abschnitt geht weiter
    let d = 0, t = 0;
    const splits = marks.map((m) => {
      const s = { distance: m.d - d, time: m.t - t, heart: m.heart || undefined };
      s.stroke_rate = s.time ? Math.round((m.count * 600) / s.time) : 0;
      d = m.d; t = m.t;
      return s;
    }).filter((s) => s.time > 0);
    return {
      id: this.id, date: localTime(this.end), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      distance, time, stroke_count: this.count, stroke_rate: Math.round((this.count * 600) / time),
      drag_factor: this.drag || undefined, heart: this.hr[1] ? Math.round(this.hr[0] / this.hr[1]) : undefined,
      comments: `Gerudert im Bootshaus: ${place}`, splits, strokes: this.strokes,
    };
  }
}

const ERRORS = {
  anmelden: 'Deine Anmeldung bei Concept2 gilt nicht mehr. Verbinde das Logbuch neu und trage das Training dann ein.',
  abgelehnt: 'Concept2 hat das Training nicht angenommen.',
  'nicht erreichbar': 'Concept2 ist gerade nicht erreichbar. Versuche es später noch einmal, das Training bleibt gespeichert.',
};

export function setupLogbook({ $, store, idle, describe }) {
  let state = { bereit: false, verbunden: false }, current = null;
  // Noch nicht eingetragene Trainings bleiben im Browser, auch wenn das Fenster zugeht.
  const open = () => store.get('trainings', []);
  const drop = (id) => store.set('trainings', open().filter((w) => w.id !== id));
  const keep = (w) => { if (w && state.verbunden) store.set('trainings', [...open().filter((o) => o.id !== w.id), w].slice(-5)); };

  function draw() {
    $('logbook').hidden = !state.bereit;
    $('logbook').classList.toggle('ready', state.verbunden);
    // Bis Concept2 die App freigibt, verbindet sich nur, wer die Seite mit ?logbuchtest öffnet.
    const soon = state.test && !state.verbunden, as = state.name ? ` als ${state.name}` : '';
    $('logbookTitle').textContent = soon ? 'Concept2-Logbuch: kommt noch' : `Concept2-Logbuch${state.test ? ' (nur Test)' : ''}`;
    $('logbookText').textContent = soon ? 'Noch ohne Funktion. Die Anfrage bei Concept2 läuft, erst nach der Freigabe kannst du hier Trainings eintragen.'
      : !state.verbunden ? 'Nach dem Rudern dein Training eintragen.'
      : state.test ? `Verbunden${as}. Trainings landen nur im Testlogbuch, nicht in deinem echten.`
      : `Verbunden${as}. Nach dem Rudern kannst du dein Training eintragen.`;
    $('logbookBtn').hidden = soon && !new URLSearchParams(location.search).has('logbuchtest');
    $('saveTitle').textContent = state.test ? 'Training ins Testlogbuch?' : 'Training ins Logbuch?';
    $('logbookBtn').textContent = state.verbunden ? 'Trennen' : 'Verbinden';
    $('saveConnect').hidden = state.verbunden;
  }
  async function refresh() {
    try {
      const r = await fetch('/logbuch/status', { cache: 'no-store' });
      state = r.ok ? await r.json() : { bereit: false, verbunden: false };
    } catch { state = { bereit: false, verbunden: false }; }
    draw();
    if (state.verbunden) { if ($('saveDlg').open) $('saveError').textContent = ''; else offer(); }
  }
  // In einem eigenen Fenster, damit die Verbindung zum Rudergerät bestehen bleibt.
  function connect() {
    try { sessionStorage.setItem('rudern.hash', location.hash); } catch { /* privates Fenster */ }
    if (!window.open('/logbuch/verbinden', 'logbuch', 'width=520,height=720')) location.href = '/logbuch/verbinden';
  }
  function offer() {
    if (!state.verbunden || !idle() || document.querySelector('dialog[open]')) return;
    current = open()[0];
    if (!current) return;
    $('saveText').textContent = describe(current);
    $('saveError').textContent = '';
    $('weight').value = store.get('weight', 'H');
    $('saveDlg').showModal();
  }
  function done(id) { drop(id); $('saveDlg').close(); offer(); }

  $('logbookBtn').onclick = async () => {
    if (!state.verbunden) { connect(); return; }
    try { await fetch('/logbuch/trennen', { method: 'POST' }); } catch { /* Status zeigt es gleich */ }
    refresh();
  };
  $('saveConnect').onclick = connect;
  $('weight').onchange = () => store.set('weight', $('weight').value);
  $('saveNo').onclick = () => done(current.id);
  $('saveForm').onsubmit = async (e) => {
    e.preventDefault();
    const { id, ...workout } = current;
    $('saveYes').disabled = $('saveNo').disabled = true; $('saveError').textContent = 'Wird eingetragen …';
    let answer;
    try {
      const r = await fetch('/logbuch/training', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...workout, weight_class: $('weight').value }) });
      answer = await r.json();
    } catch { answer = { fehler: 'nicht erreichbar' }; }
    $('saveYes').disabled = $('saveNo').disabled = false;
    if (answer.ok) { done(id); $('logbookText').textContent = answer.doppelt ? 'Das Training stand schon im Logbuch.' : 'Training eingetragen.'; return; }
    $('saveError').textContent = ERRORS[answer.fehler] || 'Das hat nicht geklappt. Das Training bleibt gespeichert.';
    if (answer.fehler === 'anmelden') { state.verbunden = false; draw(); }
  };
  addEventListener('storage', (e) => { if (e.key === 'rudern.logbuchAt') refresh(); });
  refresh();
  return { keep, offer };
}
