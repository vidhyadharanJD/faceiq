/* API tests with an in-memory SQLite database and a pretend face engine.  Run: npm test */
process.env.DB_DRIVER = 'sqlite';
process.env.CLIENT_DIST = '/nonexistent';
process.env.FACE_KEY = 'ab'.repeat(32);
const test = require('node:test');
const assert = require('node:assert');
const db = require('../src/db');
const A = require('../src/auth');
const pool = require('../src/face/pool');
const G = require('../src/face/gallery');
const { createApp } = require('../src');

/* the pretend engine reads the picture as JSON: {p: person number, yaw, real, ...} */
const vecOf = (p) => { const v = new Float32Array(128); v[p] = 1; return v; };
pool.useFake((op, buf) => {
  if (op === 'thumb') return Buffer.from('JPEGPHOTO');
  const f = JSON.parse(buf.toString());
  if (f.none) return { w: 560, h: 560, faces: 0 };
  return { w: 560, h: 560, faces: f.faces || 1, second: f.second || 0, box: f.box || [180, 160, 200, 240], score: 0.9, yaw: f.yaw || 0, pitch: 0.6, wide: f.wide || 1, roll: 0, bright: f.bright || 140, burnt: 0, side: 0, sharp: f.sharp || 300, real: f.real ?? 8, vec: vecOf(f.p || 0) };
});

let base, server; const jars = {};
async function call(who, method, path, body, type = 'application/json', hdr = { 'X-FIQ': '1' }) {
  const headers = { 'Content-Type': type, ...hdr };
  if (jars[who]) headers.Cookie = jars[who];
  const r = await fetch(base + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) jars[who] = sc.split(';')[0];
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}
const frame = async (who, id, f) => (await call(who, 'POST', `/face/${id}/frame`, f, 'image/jpeg')).data;
const YAW = { straight: 0, back: 0, left: 0.25, right: -0.25 };
/* a real person: does what the screen asks */
async function person(who, start, f, body) {
  const s = await call(who, 'POST', start, body); assert.equal(s.status, 200, JSON.stringify(s.data));
  let step = 'straight', r;
  for (let i = 0; i < 20; i++) { r = await frame(who, s.data.id, { ...f, yaw: YAW[step] }); if (r.done) return r; step = r.step; }
  return r;
}
const enrol = (name, p) => person('ad', '/enrol/start', { p }, { name, consent: true });
const scan = (p, body) => person('x', '/scan/start', { p }, body);

test.before(async () => {
  await db.init();
  await db.tx(async (c) => c.insert('users', { name: 'Admin', email: 'a@x.com', password_hash: await A.hashPassword('Welcome@123'), role_code: 'ADMIN', is_active: 1, must_change_pw: 0, created_at: new Date() }));
  await db.tx((c) => require('../src/util').saveSetting(c, 'turn_check', 1));   // the photo tests below need the head turn
  await G.reload();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test('sign in and protection', async () => {
  assert.equal((await call('x', 'GET', '/people')).status, 401);
  assert.equal((await call('x', 'POST', '/enrol/start', { name: 'A', consent: true })).status, 401);
  assert.equal((await call('x', 'POST', '/scan/start', {}, 'application/json', {})).status, 403, 'CSRF header needed');
  assert.equal((await call('ad', 'POST', '/auth/login', { email: 'a@x.com', password: 'no' })).status, 401);
  assert.equal((await call('ad', 'POST', '/auth/login', { email: 'A@x.com', password: 'Welcome@123' })).status, 200);
});
test('scan before anyone is saved', async () => { assert.equal((await call('x', 'POST', '/scan/start')).status, 400); });
test('create user needs a name and consent', async () => {
  assert.equal((await call('ad', 'POST', '/enrol/start', { name: '', consent: true })).status, 400);
  assert.equal((await call('ad', 'POST', '/enrol/start', { name: 'JD' })).status, 400);
});
test('create user, then scan says who', async () => {
  const r = await enrol('JD', 1); assert.equal(r.result, 'SAVED');
  const s = await scan(1); assert.equal(s.result, 'MATCH'); assert.equal(s.name, 'JD');
});
test('unknown face is not named', async () => { const s = await scan(9); assert.equal(s.result, 'UNKNOWN'); assert.equal(s.name, undefined); });
test('same face cannot be saved twice', async () => { const r = await enrol('Other name', 1); assert.equal(r.result, 'DUPLICATE'); });
test('two people are told apart', async () => { await enrol('Priya', 2); assert.equal((await scan(2)).name, 'Priya'); assert.equal((await scan(1)).name, 'JD'); });

test('photo / screen score is rejected', async () => {
  const s = await call('x', 'POST', '/scan/start'); let r;
  for (let i = 0; i < 10; i++) { r = await frame('x', s.data.id, { p: 1, real: -9 }); if (r.done) break; }
  assert.equal(r.result, 'PHOTO');
});
test('photo that fools the score but cannot turn never matches', async () => {
  const s = await call('x', 'POST', '/scan/start'); let r;
  for (let i = 0; i < 30; i++) r = await frame('x', s.data.id, { p: 1, yaw: 0.03 });
  assert.ok(!r.done); assert.match(r.hint, /turn your head/);
});
test('tilting a flat photo does not count as a head turn', async () => {
  const s = await call('x', 'POST', '/scan/start'); let r = { step: 'straight' };
  for (let i = 0; i < 12; i++) r = await frame('x', s.data.id, { p: 1, yaw: YAW[r.step], wide: r.step === 'straight' ? 1 : 0.6 });
  assert.ok(!r.done);
});
test('turning the wrong way every time is rejected', async () => {
  const s = await call('x', 'POST', '/scan/start'); let r, step = 'straight';
  for (let i = 0; i < 30; i++) { const y = step === 'straight' ? 0 : i % 2 ? 0 : step === 'left' ? -0.3 : 0.3; r = await frame('x', s.data.id, { p: 1, yaw: y }); if (r.done) break; step = r.step; }
  assert.equal(r.result, 'PHOTO');
});
test('swapping to another face half-way does not pass', async () => {
  const s = await call('x', 'POST', '/scan/start'); let r = { step: 'straight' };
  for (let i = 0; i < 4 && r.step === 'straight'; i++) r = await frame('x', s.data.id, { p: 5 });
  for (let i = 0; i < 3; i++) r = await frame('x', s.data.id, { p: 1, yaw: YAW[r.step] });
  assert.ok(!r.done); assert.equal(r.step, 'straight');
});
test('bad pictures get clear help', async () => {
  const s = await call('x', 'POST', '/scan/start'); const ask = async (f) => (await frame('x', s.data.id, f)).hint;
  assert.match(await ask({ none: 1 }), /Show your face/); assert.match(await ask({ bright: 20 }), /dark/);
  assert.match(await ask({ sharp: 2 }), /Hold still/); assert.match(await ask({ box: [250, 250, 60, 60] }), /closer/);
  assert.match(await ask({ second: 0.5 }), /one person/);
});
test('only the admin who started can send create-user pictures', async () => {
  const s = await call('ad', 'POST', '/enrol/start', { name: 'ZZ', consent: true });
  assert.equal((await call('x', 'POST', `/face/${s.data.id}/frame`, { p: 7 }, 'image/jpeg')).status, 401);
  assert.equal((await call('x', 'POST', '/face/nope/frame', { p: 7 }, 'image/jpeg')).status, 410);
});
test('face data is encrypted in the database', async () => {
  const p = await db.read((c) => c.one('SELECT photo_enc FROM people WHERE name = :n', { n: 'JD' }));
  assert.ok(!Buffer.from(p.photo_enc, 'base64').includes('JPEGPHOTO'));
  const id = (await call('ad', 'GET', '/people')).data.find((x) => x.name === 'JD').id;
  const r = await fetch(`${base}/api/people/${id}/photo`, { headers: { Cookie: jars.ad } });
  assert.equal(await r.text(), 'JPEGPHOTO');
  assert.equal((await fetch(`${base}/api/people/${id}/photo`)).status, 401);
});
test('delete removes the face for good', async () => {
  const id = (await call('ad', 'GET', '/people')).data.find((x) => x.name === 'JD').id;
  assert.equal((await call('ad', 'DELETE', `/people/${id}`)).status, 200);
  assert.equal((await scan(1)).result, 'UNKNOWN');
  assert.equal((await db.read((c) => c.one('SELECT COUNT(*) AS n FROM face_templates WHERE person_id = :id', { id }))).n, 0);
});
test('settings and logs', async () => {
  assert.equal((await call('ad', 'PUT', '/settings', { match_min: 5 })).status, 400);
  assert.equal((await call('ad', 'PUT', '/settings', { match_min: 0.55, turn_check: 0 })).data.match_min, 0.55);
  assert.equal((await scan(2)).name, 'Priya');
  const l = (await call('ad', 'GET', '/logs')).data; assert.ok(l.scans.length >= 5); assert.ok(l.activity.some((a) => a.action === 'Person and face data deleted'));
});

test('one look is enough when the head turn is off', async () => {
  const s = await call('x', 'POST', '/scan/start'); assert.equal(s.data.total, 1);
});
test('APEX login: only allowed addresses', async () => {
  const back = 'https://pos.example.com/ords/r/ws/pos/login?session=123';
  assert.equal((await call('x', 'POST', '/scan/start', { back })).status, 400, 'not allowed yet');
  assert.equal((await call('ad', 'PUT', '/settings', { login_back: 'http://pos.example.com/' })).status, 400);
  assert.equal((await call('ad', 'PUT', '/settings', { login_back: 'https://pos.example.com/ords/r/ws/pos/' })).status, 200);
  assert.equal((await call('x', 'POST', '/scan/start', { back: 'https://evil.example.com/ords/r/ws/pos/login' })).status, 400);
  assert.equal((await call('x', 'POST', '/scan/start', { back: 'https://pos.example.com.evil.com/x' })).status, 400);
  assert.equal((await call('x', 'POST', '/scan/start', { back, item: 'x; drop' })).status, 400);
  assert.equal((await call('x', 'POST', '/scan/start', { back: encodeURIComponent(back) })).status, 200, 'encoded twice is fine');
  assert.match((await call('x', 'POST', '/scan/start', { back: 'https://other.example.com/x' })).data.error, /received: https:\/\/other\.example\.com\/x/);
});
test('APEX login: a face with an APEX username gets a signed one-time pass', async () => {
  const back = 'https://pos.example.com/ords/r/ws/pos/login?session=123';
  const priya = (await call('ad', 'GET', '/people')).data.find((x) => x.name === 'Priya');
  assert.equal((await call('ad', 'PUT', `/people/${priya.id}`, { name: 'Priya', login_user: 'bad name!' })).status, 400);
  await call('ad', 'PUT', `/people/${priya.id}`, { name: 'Priya', login_user: 'PRIYA.K' });
  const r = await scan(2, { back, item: 'P9999_FACE' });
  assert.equal(r.result, 'MATCH');
  const u = new URL(r.redirect);
  assert.equal(u.origin + u.pathname, 'https://pos.example.com/ords/r/ws/pos/login'); assert.equal(u.searchParams.get('session'), null);
  const t = u.searchParams.get('p9999_face').split('.');
  assert.equal(t[0], 'fiq'); assert.equal(Buffer.from(t[1], 'hex').toString(), 'PRIYA.K');
  assert.ok(Math.abs(Date.now() / 1000 - Number(t[2])) < 5);
  const secret = (await call('ad', 'GET', '/settings/login-secret')).data.secret;
  const sig = require('crypto').createHmac('sha256', secret).update(t.slice(0, 4).join('.')).digest('hex');
  assert.equal(t[4], sig);
  assert.equal((await call('x', 'GET', '/settings/login-secret')).status, 401);
});
test('APEX login: no pass for unknown faces or faces without an APEX username', async () => {
  const back = 'https://pos.example.com/ords/r/ws/pos/login';
  const u = await scan(9, { back }); assert.equal(u.result, 'UNKNOWN'); assert.equal(u.redirect, undefined); assert.equal(u.back, back);
  await enrol('Ravi', 3);
  const n = await scan(3, { back }); assert.equal(n.result, 'NO_LOGIN'); assert.equal(n.redirect, undefined);
});
