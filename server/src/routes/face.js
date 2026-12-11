/* Scan (public) and Create user (ADMIN). */
const router = require('express').Router();
const raw = require('express').raw({ type: 'image/jpeg', limit: '1mb' });
const db = require('../db');
const pool = require('../face/pool');
const G = require('../face/gallery');
const S = require('../face/session');
const T = require('../face/token');
const { h, bad, HttpError, str, now, settings, loginSecret, log, encrypt } = require('../util');

/* at most 60 new sessions a minute from one address */
const hits = new Map();
setInterval(() => hits.clear(), 60000).unref();
function limit(req) {
  const n = (hits.get(req.ip) || 0) + 1; hits.set(req.ip, n);
  if (n > 60) throw new HttpError(429, 'Too many scans. Please wait a minute.');
}
const begin = (s) => { if (!s) throw new HttpError(503, 'Busy. Please try again in a moment.'); return { id: s.id, steps: s.steps.length, hint: S.ASK.straight, step: 'straight', at: 0, total: s.steps.length }; };

router.post('/scan/start', h(async (req, res) => {
  limit(req);
  const set = await db.read(settings);
  if (!G.size) throw bad('No faces are saved yet. Ask an admin to create a user first.');
  let back = null, item = 'p9999_face';
  if (req.body.back) {                               // opened from an APEX login page
    back = T.cleanBack(req.body.back, set.login_back);
    if (!back) {
      const got = String(req.body.back).slice(0, 300), allowed = set.login_back || '(nothing saved yet)';
      throw bad(`This login address is not allowed. FaceIQ received: ${got}  —  Allowed in Settings: ${allowed}`);
    }
    if (req.body.item) { if (!T.ITEM.test(req.body.item)) throw bad('Wrong item name.'); item = String(req.body.item); }
  }
  res.json(begin(S.create('scan', set, { back, item })));
}));

router.post('/enrol/start', h(async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Please sign in.');
  limit(req);
  const name = str(req.body.name, 150), code = str(req.body.code, 40), login = str(req.body.login, 100);
  if (login && !/^[A-Za-z0-9._@-]+$/.test(login)) throw bad('The APEX username can have letters, numbers and . _ @ - only.');
  if (!name || name.length < 2) throw bad('Please type the person\'s name.');
  if (req.body.consent !== true) throw bad('The person must agree before their face is saved.');
  const set = await db.read(settings);
  res.json(begin(S.create('enrol', set, { uid: req.user.id, name, code, login })));
}));

router.post('/face/:id/frame', raw, h(async (req, res) => {
  const s = S.get(req.params.id);
  if (!s || s.done) throw new HttpError(410, 'This scan has ended. Please start again.');
  if (s.mode === 'enrol' && (!req.user || req.user.id !== s.uid)) throw new HttpError(401, 'Please sign in.');
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad('No picture received.');
  if (s.busy) throw new HttpError(409, 'Still reading the last picture.');
  s.busy = true;
  try {
    let r;
    try { r = await pool.analyse(req.body); } catch (e) {
      if (e.message === 'busy' || /engine/.test(e.message)) throw new HttpError(503, 'Busy. Please try again.');
      throw bad('The picture could not be read.');
    }
    const out = S.feed(s, r, req.body);
    if (!s.done) return res.json(out);
    S.end(s.id);
    if (s.mode === 'scan') return res.json(await finishScan(req, s, out));
    return res.json(await finishEnrol(req, s, out));
  } finally { s.busy = false; }
}));

async function finishScan(req, s, out) {
  let result = s.done, m = null;
  if (s.done === 'OK') { m = G.find(s.got.FRONT, s.set.match_min); result = m.ok ? 'MATCH' : 'UNKNOWN'; }
  const person = result === 'MATCH' ? m.best : null;
  const seconds = Math.round(s.ms / 100) / 10;
  await db.tx(async (c) => {
    await c.exec(`INSERT INTO scan_log (person_id, result, match_score, real_score, seconds, ip, device, created_at)
                  VALUES (:p, :r, :m, :l, :s, :ip, :d, :at)`,
    { p: person ? person.id : null, r: result, m: m ? Math.round(m.score * 100) / 100 : null, l: Math.round(S.realAvg(s) * 100) / 100, s: seconds, ip: str(req.ip, 60), d: str(req.get('user-agent'), 300), at: now() });
    if (person) await c.exec('UPDATE people SET last_seen = :t WHERE id = :id', { t: now(), id: person.id });
  });
  const extra = s.back ? { back: s.back } : {};
  if (person && s.back) {
    if (!person.login) return { done: true, result: 'NO_LOGIN', name: person.name, seconds, ...extra, message: 'Your face is saved, but no APEX username is linked to it. Ask an admin.' };
    const token = T.make(person.login, await db.tx(loginSecret));
    return { done: true, result, name: person.name, code: person.code, score: Math.round(m.score * 100) / 100, seconds, redirect: T.redirect(s.back, s.item, token) };
  }
  if (person) return { done: true, result, name: person.name, code: person.code, score: Math.round(m.score * 100) / 100, seconds };
  return { done: true, result, seconds, ...extra, message: out.message || 'This face is not saved yet.' };
}

async function finishEnrol(req, s, out) {
  if (s.done !== 'OK') return out;
  const dup = G.find(s.got.FRONT, s.set.match_min, 0);
  if (dup.ok) return { done: true, result: 'DUPLICATE', message: `This face is already saved as "${dup.best.name}".` };
  const thumb = Buffer.from(await pool.thumb(s.photo.buf, s.photo.box));
  const id = await db.tx(async (c) => {
    const pid = await c.insert('people', { name: s.name, person_code: s.code, login_user: s.login, photo_enc: encrypt(thumb), consent_at: new Date(s.started), created_by: req.user.id, created_at: now() });
    for (const [k, v] of Object.entries(s.got)) {
      await c.insert('face_templates', { person_id: pid, angle: k.replace('2', ''), model_name: G.MODEL, vec_enc: encrypt(G.toBuf(v)), created_at: now() });
    }
    await log(c, req.user, 'person', pid, 'Face saved', s.name);
    return pid;
  });
  await G.reload();
  return { done: true, result: 'SAVED', id, name: s.name, seconds: Math.round(s.ms / 100) / 10 };
}
module.exports = router;
