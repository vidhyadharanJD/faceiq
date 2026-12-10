/* One guided camera session. The browser only sends pictures; every decision is made here, on the server.
 *   scan  : look straight -> turn to a random side -> who is it?
 *   enrol : look straight -> left -> right -> straight -> save */
const crypto = require('crypto');
const G = require('./gallery');

const TURN = 0.15;          // how far the nose must move across the face: a real head turn of about 20-25 degrees
const tooNarrow = (d, w) => w < 0.9 - 0.55 * d;   // a flat photo must be tilted until it looks far narrower than a really turned face -> not accepted
const LIFE = { scan: 30000, enrol: 90000 };
const sessions = new Map();

function create(mode, set, extra = {}) {
  const t = Date.now();
  for (const [k, s] of sessions) if (t - s.started > 120000) sessions.delete(k);
  if (sessions.size > 300) return null;
  const s = { id: crypto.randomBytes(16).toString('hex'), mode, set, started: t, first: 0, n: 0, spoof: 0, real: [], front: [], base: 0, prev: null, wrong: 0, busy: false, got: {}, ...extra };
  s.steps = mode === 'enrol' ? ['straight', 'left', 'right', 'back'] : set.turn_check ? ['straight', crypto.randomInt(2) ? 'left' : 'right'] : ['straight'];
  s.at = 0; sessions.set(s.id, s);
  return s;
}
const get = (id) => sessions.get(id);
const end = (id) => sessions.delete(id);

const ASK = { straight: 'Look straight at the camera', back: 'Look straight again', left: 'Slowly turn your head to the LEFT', right: 'Slowly turn your head to the RIGHT' };

/* Picture good enough? Returns a hint for the person, or null when good. */
function problem(r, turning) {
  if (!r.faces) return 'Show your face in the circle';
  if (r.second > 0.2) return 'Only one person, please';
  const side = Math.min(r.w, r.h), size = r.box[2] / side;
  if (size < 0.24) return 'Come closer';
  if (size > 0.85) return 'Move back a little';
  const cx = (r.box[0] + r.box[2] / 2) / r.w, cy = (r.box[1] + r.box[3] / 2) / r.h;
  if (Math.abs(cx - 0.5) > 0.25 || Math.abs(cy - 0.5) > 0.28) return 'Keep your face in the circle';
  if (!r.vec) return 'Come closer';
  if (r.bright < 55) return 'Too dark - find more light';
  if (r.bright > 225 || r.burnt > 0.35) return 'Too bright - turn away from the light';
  if (Math.abs(r.roll) > 25) return 'Keep your head upright';
  if (r.sharp < (turning ? 8 : 25)) return 'Hold still - the picture is not clear';
  return null;
}

/* Feed one analysed picture. Returns what the browser should show. `s.done` is set when finished. */
function feed(s, r, buf) {
  const t = Date.now();
  if (!s.first && r.faces) s.first = t;
  if (t - s.started > LIFE[s.mode]) return fail(s, 'TIMEOUT', 'Time is up. Please try again.');
  if (++s.n > 600) return fail(s, 'TIMEOUT', 'Please try again.');
  const step = s.steps[s.at], turning = step === 'left' || step === 'right';
  const hint = problem(r, turning);
  if (hint) return show(s, hint);

  // the face must stay the same person during the whole session
  if (s.ref && G.dot(s.ref, r.vec) < (turning ? 0.3 : 0.45)) {
    if (++s.changed > 2) { restart(s); return show(s, 'A different face appeared. Starting again.'); }
    return show(s, null);
  }
  s.changed = 0;

  // real face or photo / screen?
  s.real.push(r.real); if (s.real.length > 40) s.real.shift();
  if (r.real < (turning ? -4 : s.set.real_min - 3)) s.spoof += 1; else s.spoof = Math.max(0, s.spoof - 0.5);
  if (s.spoof >= 4) return fail(s, 'PHOTO', 'This looks like a photo or a screen. Please show your real face.');

  if (!turning) {
    if (Math.abs(r.yaw) > 0.13) { if (step === 'straight') s.front = []; return show(s, ASK[step]); }
    if (r.real < s.set.real_min) return show(s, 'Checking - hold still, look at the camera');
    s.front.push({ vec: r.vec, yaw: r.yaw, wide: r.wide });
    if (!s.photo || r.sharp > s.photo.sharp) s.photo = { buf, box: r.box, sharp: r.sharp };
    if (s.front.length < (s.mode === 'enrol' ? 3 : 2)) return show(s, ASK[step]);
    const v = G.mean(s.front.map((f) => f.vec));
    if (step === 'straight') { s.ref = v; s.base = s.front.reduce((a, f) => a + f.yaw, 0) / s.front.length; s.wide = s.front.reduce((a, f) => a + f.wide, 0) / s.front.length; s.got.FRONT = v; } else s.got.FRONT2 = v;
    s.front = []; return next(s);
  }

  const d = (r.yaw - s.base) * (step === 'left' ? 1 : -1);        // + = turned the way we asked
  if (d >= TURN && tooNarrow(d, r.wide / s.wide)) return show(s, 'Too far - turn back a little');
  if (d >= TURN && Math.abs(r.yaw) < 0.6) {
    s.got[step === 'left' ? 'LEFT' : 'RIGHT'] = r.vec;
    return next(s);
  }
  if (d <= -TURN && s.mode === 'scan') {                           // turned the other way: ask again, with a new random side
    if (!s.away) { s.away = true; if (++s.wrong >= 3) return fail(s, 'PHOTO', 'The head did not turn the way we asked. Please try again.'); }
    return show(s, ASK[step]);
  }
  if (s.away && Math.abs(d) < 0.08) { s.away = false; s.steps[s.at] = crypto.randomInt(2) ? 'left' : 'right'; }
  return show(s, ASK[s.steps[s.at]]);
}
function restart(s) { s.at = 0; s.front = []; s.ref = null; s.changed = 0; s.got = {}; s.photo = null; s.real = []; s.spoof = 0; }
function next(s) { s.at += 1; if (s.at >= s.steps.length) { s.done = 'OK'; s.ms = Date.now() - s.first; } return show(s, s.done ? 'Done' : ASK[s.steps[s.at]]); }
function fail(s, code, message) { s.done = code; s.ms = s.first ? Date.now() - s.first : 0; return { done: true, result: code, message }; }
function show(s, hint) { return { step: s.steps[s.at] || 'done', at: s.at, total: s.steps.length, hint: hint || ASK[s.steps[s.at]], ask: ASK[s.steps[s.at]] }; }
const realAvg = (s) => (s.real.length ? s.real.reduce((a, b) => a + b, 0) / s.real.length : 0);

module.exports = { create, get, end, feed, realAvg, ASK };
