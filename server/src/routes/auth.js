const router = require('express').Router();
const db = require('../db');
const A = require('../auth');
const { h, bad, HttpError, now, THEMES, settings, saveSetting, log } = require('../util');

async function profile(c, u) {
  return { id: u.id, name: u.name, email: u.email, role: u.role_code, role_label: 'Administrator', must_change_pw: !!u.must_change_pw, theme: u.theme || null, company_theme: (await settings(c)).company_theme };
}

router.post('/login', h(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const key = `${email}|${req.ip}`;
  if (A.throttled(key)) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
  const u = await db.read((c) => c.one('SELECT * FROM users WHERE email = :e', { e: email }));
  if (!u || !u.is_active || !(await A.checkPassword(req.body.password, u.password_hash))) {
    A.failed(key);
    throw new HttpError(401, 'Invalid email or password, or the account is inactive.');
  }
  A.cleared(key);
  await db.tx((c) => c.exec('UPDATE users SET last_login = :t WHERE id = :id', { t: now(), id: u.id }));
  A.setCookie(res, A.sign(u));
  res.json({ user: await db.read((c) => profile(c, u)) });
}));
router.post('/logout', (req, res) => { res.clearCookie(A.COOKIE, { path: '/' }); res.json({ ok: true }); });
router.get('/me', h(async (req, res) => res.json({ user: req.user ? await db.read((c) => profile(c, req.user)) : null })));

router.post('/password', h(async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Please sign in.');
  const full = await db.read((c) => c.one('SELECT password_hash FROM users WHERE id = :id', { id: req.user.id }));
  if (!(await A.checkPassword(req.body.current, full.password_hash))) throw bad('Current password is incorrect.');
  const p = A.passwordProblem(req.body.new);
  if (p) throw bad(p);
  if (req.body.new !== req.body.confirm) throw bad('New password and confirmation do not match.');
  const hash = await A.hashPassword(req.body.new);
  await db.tx((c) => c.exec('UPDATE users SET password_hash = :h, must_change_pw = 0 WHERE id = :id', { h: hash, id: req.user.id }));
  A.setCookie(res, A.sign({ id: req.user.id, password_hash: hash }));
  res.json({ ok: true });
}));

router.get('/theme', h(async (req, res) => res.json({ company_theme: (await db.read(settings)).company_theme })));
router.post('/theme', h(async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Please sign in.');
  const t = req.body.theme ? String(req.body.theme) : null;
  if (t && !THEMES.includes(t)) throw bad('Unknown theme.');
  await db.tx((c) => c.exec('UPDATE users SET theme = :t WHERE id = :id', { t, id: req.user.id }));
  res.json({ ok: true, theme: t });
}));
router.post('/company-theme', h(async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Please sign in.');
  const t = String(req.body.theme || '');
  if (!THEMES.includes(t)) throw bad('Unknown theme.');
  await db.tx(async (c) => { await saveSetting(c, 'company_theme', t); await log(c, req.user, 'settings', 0, `Company theme set to ${t}`); });
  res.json({ ok: true });
}));
module.exports = { router };
