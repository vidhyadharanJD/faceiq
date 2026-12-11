/* All saved faces, kept in memory so a scan is compared with everyone in milliseconds. Oracle is only the safe store. */
const db = require('../db');
const { decrypt } = require('../util');

const MODEL = 'sface-2021dec';
let people = new Map();      // person id -> { name, code, vecs: [Float32Array] }

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
function mean(vs) {
  const o = new Float32Array(vs[0].length); for (const v of vs) for (let i = 0; i < o.length; i++) o[i] += v[i];
  const n = Math.sqrt(dot(o, o)) || 1; for (let i = 0; i < o.length; i++) o[i] /= n; return o;
}
const toBuf = (v) => Buffer.from(Float32Array.from(v).buffer);
function fromBuf(b) { const c = Buffer.from(b); return new Float32Array(c.buffer.slice(c.byteOffset, c.byteOffset + c.length)); }

async function reload() {
  const rows = await db.read((c) => c.query(`SELECT p.id, p.name, p.person_code, p.login_user, t.vec_enc FROM people p JOIN face_templates t ON t.person_id = p.id
                                             WHERE t.model_name = :m`, { m: MODEL }));
  const next = new Map();
  for (const r of rows) {
    if (!next.has(r.id)) next.set(r.id, { name: r.name, code: r.person_code, login: r.login_user, vecs: [] });
    next.get(r.id).vecs.push(fromBuf(decrypt(r.vec_enc)));
  }
  people = next;
}

/* Best and second-best person for a face. Names a person only when clearly better than everyone else. */
function find(vec, min, gap = 0.05) {
  let a = null, b = null;
  for (const [id, p] of people) {
    let s = -1; for (const v of p.vecs) s = Math.max(s, dot(v, vec));
    const r = { id, name: p.name, code: p.code, login: p.login, score: s };
    if (!a || s > a.score) { b = a; a = r; } else if (!b || s > b.score) b = r;
  }
  const ok = !!a && a.score >= min && (!b || a.score - b.score >= gap);
  return { ok, best: a, score: a ? a.score : 0 };
}
module.exports = { MODEL, reload, find, dot, mean, toBuf, get size() { return people.size; } };
