/* People, logs and settings (ADMIN). */
const router = require('express').Router();
const db = require('../db');
const G = require('../face/gallery');
const pool = require('../face/pool');
const { h, bad, notFound, str, settings, saveSetting, loginSecret, SETTINGS, log, decrypt } = require('../util');

router.get('/people', h(async (req, res) => {
  res.json(await db.read((c) => c.query('SELECT id, name, person_code, login_user, created_at, last_seen FROM people ORDER BY LOWER(name)')));
}));
router.get('/people/:id/photo', h(async (req, res) => {
  const p = await db.tx(async (c) => {
    const x = await c.one('SELECT name, photo_enc FROM people WHERE id = :id', { id: Number(req.params.id) });
    if (x) await log(c, req.user, 'person', Number(req.params.id), 'Photo viewed', x.name);
    return x;
  });
  if (!p || !p.photo_enc) throw notFound();
  res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }).send(decrypt(p.photo_enc));
}));
router.put('/people/:id', h(async (req, res) => {
  const name = str(req.body.name, 150); if (!name) throw bad('Please type the name.');
  const login = str(req.body.login_user, 100);
  if (login && !/^[A-Za-z0-9._@-]+$/.test(login)) throw bad('The APEX username can have letters, numbers and . _ @ - only.');
  await db.tx(async (c) => {
    const r = await c.exec('UPDATE people SET name = :n, person_code = :k, login_user = :l WHERE id = :id', { n: name, k: str(req.body.person_code, 40), l: login, id: Number(req.params.id) });
    if (!r.rowsAffected) throw notFound();
    await log(c, req.user, 'person', Number(req.params.id), 'Details changed', name);
  });
  await G.reload(); res.json({ ok: true });
}));
router.delete('/people/:id', h(async (req, res) => {
  await db.tx(async (c) => {
    const p = await c.one('SELECT name FROM people WHERE id = :id', { id: Number(req.params.id) });
    if (!p) throw notFound();
    await c.exec('DELETE FROM people WHERE id = :id', { id: Number(req.params.id) });        // photo and face numbers go with it
    await log(c, req.user, 'person', Number(req.params.id), 'Person and face data deleted', p.name);
  });
  await G.reload(); res.json({ ok: true });
}));

router.get('/logs', h(async (req, res) => {
  res.json(await db.read(async (c) => ({
    scans: await c.query(`SELECT s.id, s.result, s.match_score, s.real_score, s.seconds, s.device, s.created_at, p.name FROM scan_log s
                          LEFT JOIN people p ON p.id = s.person_id ORDER BY s.id DESC FETCH FIRST 100 ROWS ONLY`),
    activity: await c.query(`SELECT a.id, a.action, a.details, a.created_at, u.name FROM activity a LEFT JOIN users u ON u.id = a.user_id
                             ORDER BY a.id DESC FETCH FIRST 100 ROWS ONLY`),
  })));
}));

router.get('/settings', h(async (req, res) => {
  res.json({ settings: await db.read(settings), limits: SETTINGS, faces: G.size, engine: pool.status });
}));
router.get('/settings/login-secret', h(async (req, res) => {
  res.json({ secret: await db.tx(async (c) => { await log(c, req.user, 'settings', 0, 'APEX login secret viewed'); return loginSecret(c); }) });
}));
router.put('/settings', h(async (req, res) => {
  await db.tx(async (c) => {
    for (const [k, [, min, max]] of Object.entries(SETTINGS)) {
      if (req.body[k] === undefined) continue;
      const v = Number(req.body[k]);
      if (!Number.isFinite(v) || v < min || v > max) throw bad(`${k} must be between ${min} and ${max}.`);
      await saveSetting(c, k, v);
      await log(c, req.user, 'settings', 0, `Setting ${k} changed`, v);
    }
    if (req.body.login_back !== undefined) {
      const v = String(req.body.login_back || '').trim().slice(0, 500);
      for (const p of v.split(/[\s,]+/).filter(Boolean)) if (!/^https:\/\/[^/]+\/./.test(p)) throw bad(`Not a full https address: ${p}`);
      await saveSetting(c, 'login_back', v);
      await log(c, req.user, 'settings', 0, 'Allowed APEX login addresses changed', v);
    }
  });
  res.json(await db.read(settings));
}));
module.exports = router;
