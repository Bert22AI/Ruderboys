// Verbindung zum Concept2-Logbuch. Läuft bei Netlify, weil das Geheimnis nicht in den Browser darf.
// Einstellungen bei Netlify (Environment variables):
//   C2_CLIENT_ID, C2_CLIENT_SECRET   von Concept2
//   C2_LOGBUCH                       "echt" nach der Freigabe, sonst gilt die Testumgebung
// Es gibt keine Datenbank: Die Anmeldung liegt verschlüsselt in einem Cookie des jeweiligen Browsers.

export const config = { path: '/logbuch/*' };

const SCOPE = 'user:read,results:write';
const JAHR = 31536000;
const env = () => {
  const { C2_CLIENT_ID: id, C2_CLIENT_SECRET: secret, C2_LOGBUCH } = process.env, echt = C2_LOGBUCH === 'echt';
  return { id, secret, echt, server: echt ? 'https://log.concept2.com' : 'https://log-dev.concept2.com' };
};

// ---------- Cookies ----------
const cookie = (name, value, age) => ['Set-Cookie', `${name}=${value}; Path=/logbuch; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`];
const readCookie = (req, name) => (req.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(name + '='))?.slice(name.length + 1) || '';
const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const unb64 = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
async function cipherKey({ secret, server }) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`bootshaus|${server}|${secret}`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(e, login) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cipherKey(e), new TextEncoder().encode(JSON.stringify(login)));
  return cookie('logbuch', b64(new Uint8Array([...iv, ...new Uint8Array(data)])), JAHR);
}
async function unseal(e, req) {
  try {
    const all = unb64(readCookie(req, 'logbuch'));
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await cipherKey(e), all.slice(12))));
  } catch { return null; }
}

// ---------- Antworten ----------
const json = (data, status = 200, cookies = []) => new Response(JSON.stringify(data), { status, headers: [['Content-Type', 'application/json; charset=utf-8'], ['Cache-Control', 'no-store'], ...cookies] });
// Schließt das Anmeldefenster und sagt der App Bescheid. Ohne eigenes Fenster geht es zurück zur Startseite.
const page = (text, cookies = []) => new Response(`<!DOCTYPE html><html lang="de"><meta charset="utf-8"><title>Bootshaus</title>
<body style="font:18px sans-serif;padding:2em"><p>${text}</p><p><a href="/">Zurück zum Bootshaus</a></p>
<script>try{localStorage.setItem('rudern.logbuchAt',Date.now())}catch{}
setTimeout(()=>{window.close();setTimeout(()=>{let h='';try{h=sessionStorage.getItem('rudern.hash')||''}catch{}location.replace('/'+h)},300)},1200)</script>`,
{ headers: [['Content-Type', 'text/html; charset=utf-8'], ['Cache-Control', 'no-store'], ...cookies] });

// ---------- Concept2 ----------
const call = (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
async function fetchLogin(e, fields) {
  const r = await call(`${e.server}/oauth/access_token`, { method: 'POST', body: new URLSearchParams({ client_id: e.id, client_secret: e.secret, scope: SCOPE, ...fields }) });
  if (!r.ok) { console.error('Anmeldung bei Concept2 abgelehnt:', r.status); return null; }
  const t = await r.json();
  return t.access_token ? { a: t.access_token, r: t.refresh_token, e: Date.now() + (t.expires_in || 3600) * 1000 } : null;
}
const api = (e, login, path, options = {}) => call(`${e.server}/api/${path}`, { ...options, headers: { Accept: 'application/vnd.c2logbook.v1+json', 'Content-Type': 'application/json', Authorization: `Bearer ${login.a}` } });

// Nur bekannte Felder in sinnvollen Grenzen weitergeben.
const int = (v, min, max) => (Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : undefined);
const heart = (v) => (int(v, 20, 250) ? { average: int(v, 20, 250) } : undefined);
export function cleanWorkout(w) {
  const distance = int(w?.distance, 1, 1e6), time = int(w?.time, 1, 1e7);
  if (!distance || !time || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(w.date)) return null;
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  const splits = list(w.splits, 500).map((s) => ({ distance: int(s?.distance, 0, 1e6), time: int(s?.time, 1, 1e7), stroke_rate: int(s?.stroke_rate, 0, 99), heart_rate: heart(s?.heart) })).filter((s) => s.distance != null && s.time);
  const strokes = list(w.strokes, 30000).map((s) => ({ t: int(s?.t, 0, 1e7), d: int(s?.d, 0, 1e7), p: int(s?.p, 1, 1e4), spm: int(s?.spm, 0, 99), hr: int(s?.hr, 20, 250) })).filter((s) => s.t != null && s.d != null);
  return {
    type: 'rower', workout_type: 'JustRow', date: w.date, distance, time,
    timezone: /^[A-Za-z0-9_+\-/]{1,60}$/.test(w.timezone) ? w.timezone : undefined,
    weight_class: w.weight_class === 'L' ? 'L' : 'H',
    comments: String(w.comments || '').replace(/[\x00-\x1f<>]/g, '').slice(0, 200) || undefined,
    stroke_rate: int(w.stroke_rate, 0, 99), stroke_count: int(w.stroke_count, 0, 1e5), drag_factor: int(w.drag_factor, 1, 255), heart_rate: heart(w.heart),
    workout: splits.length ? { splits } : undefined,
    stroke_data: strokes.length ? strokes : undefined,
    metadata: { pm_version: 5, client_version: '1.0', device: 'Browser', other: 'Web Bluetooth' },
  };
}

async function upload(e, req) {
  let login = await unseal(e, req);
  if (!login) return json({ fehler: 'anmelden' }, 401);
  const text = await req.text();
  if (text.length > 4e6) return json({ fehler: 'zu gross' }, 413);
  let workout = null;
  try { workout = cleanWorkout(JSON.parse(text)); } catch { /* bleibt null */ }
  if (!workout) return json({ fehler: 'ungueltig' }, 400);

  let cookies = [];
  const renew = async () => {
    const next = await fetchLogin(e, { grant_type: 'refresh_token', refresh_token: login.r });
    if (!next) return false;
    login = { ...next, r: next.r || login.r, n: login.n }; cookies = [await seal(e, login)];
    return true;
  };
  const send = () => api(e, login, 'users/me/results', { method: 'POST', body: JSON.stringify(workout) });
  try {
    if (login.e < Date.now() + 60000 && !(await renew())) return json({ fehler: 'anmelden' }, 401);
    let r = await send();
    if (r.status === 401) {
      if (cookies.length || !(await renew())) return json({ fehler: 'anmelden' }, 401, cookies);
      r = await send();
    }
    if (r.ok) return json({ ok: true }, 200, cookies);
    if (r.status === 409) return json({ ok: true, doppelt: true }, 200, cookies);
    console.error('Concept2 hat das Training abgelehnt:', r.status, (await r.text()).slice(0, 500));
    return json({ fehler: r.status === 401 || r.status === 403 ? 'anmelden' : 'abgelehnt' }, r.status === 401 || r.status === 403 ? 401 : 502, cookies);
  } catch (err) {
    console.error('Concept2 nicht erreichbar:', err.name);
    return json({ fehler: 'nicht erreichbar' }, 502, cookies);
  }
}

async function callback(e, req, url) {
  const state = readCookie(req, 'logbuch_state'), clear = cookie('logbuch_state', '', 0), code = url.searchParams.get('code');
  if (!code || !state || url.searchParams.get('state') !== state) return page('Das Logbuch wurde nicht verbunden.', [clear]);
  try {
    const login = await fetchLogin(e, { grant_type: 'authorization_code', code, redirect_uri: `${url.origin}/logbuch/fertig` });
    if (!login) return page('Concept2 hat die Anmeldung nicht angenommen. Bitte versuche es noch einmal.', [clear]);
    const user = await api(e, login, 'users/me').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    login.n = String(user?.data?.username || '').slice(0, 40);
    return page('Dein Concept2-Logbuch ist verbunden.', [clear, await seal(e, login)]);
  } catch { return page('Concept2 ist gerade nicht erreichbar. Bitte versuche es später noch einmal.', [clear]); }
}

export default async (req) => {
  const url = new URL(req.url), path = url.pathname.replace(/^\/logbuch\//, ''), e = env(), bereit = !!(e.id && e.secret);
  if (req.method === 'GET' && path === 'status') {
    const login = bereit ? await unseal(e, req) : null;
    return json({ bereit, test: !e.echt, verbunden: !!login, name: login?.n || '' });
  }
  if (!bereit) return json({ fehler: 'nicht eingerichtet' }, 503);
  if (req.method === 'GET' && path === 'verbinden') {
    const state = b64(crypto.getRandomValues(new Uint8Array(24)));
    const q = new URLSearchParams({ client_id: e.id, scope: SCOPE, response_type: 'code', redirect_uri: `${url.origin}/logbuch/fertig`, state });
    return new Response(null, { status: 302, headers: [['Location', `${e.server}/oauth/authorize?${q}`], ['Cache-Control', 'no-store'], cookie('logbuch_state', state, 600)] });
  }
  if (req.method === 'GET' && path === 'fertig') return callback(e, req, url);
  if (req.method === 'POST') {
    if (req.headers.get('origin') !== url.origin) return json({ fehler: 'fremde Seite' }, 403);
    if (path === 'training') return upload(e, req);
    if (path === 'trennen') return json({ ok: true }, 200, [cookie('logbuch', '', 0)]);
  }
  return json({ fehler: 'unbekannt' }, 404);
};
