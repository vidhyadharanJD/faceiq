/**
 * FaceIQ data model — single source of truth.
 * scripts/gen-ddl.js turns this into Oracle 26ai DDL (db/02_tables.sql); tests use it to build a local SQLite copy.
 *
 * Column type shorthands:
 *   id        identity primary key            int     NUMBER(10)          num   NUMBER(12,2)
 *   s:N       VARCHAR2(N CHAR)                text    CLOB                bool  NUMBER(1) 0/1
 *   ts        TIMESTAMP (local server time)   day     VARCHAR2(10) 'YYYY-MM-DD' (calendar date, no time zone issues)
 *   fk:table  NUMBER(10) referencing table(id)
 * Options after '|':  nn (not null)  uq (unique)  d=<default>  del=cascade|null  ck=<check sql>
 */
const T = {};

T.users = {                        // people who can sign in to manage FaceIQ (not the faces)
  id: 'id', name: 's:150|nn', email: 's:200|nn uq', password_hash: 's:200|nn',
  role_code: "s:5|nn d=ADMIN ck=role_code IN ('ADMIN')", is_active: 'bool|nn d=1', must_change_pw: 'bool|nn d=1',
  last_login: 'ts', created_at: 'ts|nn', theme: 's:20',
};
T.people = {                       // people whose face is saved
  id: 'id', name: 's:150|nn', person_code: 's:40', login_user: 's:100', photo_enc: 'text',     // photo_enc: encrypted face photo
  consent_at: 'ts|nn', created_by: 'fk:users|del=null', created_at: 'ts|nn', last_seen: 'ts',
};
T.face_templates = {               // encrypted face numbers, one row per angle
  id: 'id', person_id: 'fk:people|nn del=cascade', angle: "s:10|nn ck=angle IN ('FRONT','LEFT','RIGHT')", model_name: 's:30|nn',
  vec_enc: 's:4000|nn', created_at: 'ts|nn',
};
T.scan_log = {
  id: 'id', person_id: 'fk:people|del=null', result: "s:12|nn ck=result IN ('MATCH','UNKNOWN','PHOTO','TIMEOUT')",
  match_score: 'num', real_score: 'num', seconds: 'num', ip: 's:60', device: 's:300', created_at: 'ts|nn',
};
T.app_settings = { setting_key: 's:60|nn', setting_value: 's:500', _pk: ['setting_key'] };
T.activity = {
  id: 'id', entity_type: 's:20|nn', entity_id: 'int|nn', user_id: 'fk:users|del=null', action: 's:200|nn', details: 's:4000',
  created_at: 'ts|nn',
};

const INDEXES = [['face_templates', ['person_id']], ['scan_log', ['created_at']], ['activity', ['created_at']]];

function parseCol(spec) {
  const [type, opts = ''] = spec.split('|');
  const o = { type, nn: false, uq: false, def: undefined, del: undefined, ck: undefined };
  // check constraint may contain spaces: take everything after 'ck='
  let rest = opts;
  const ckAt = rest.indexOf('ck=');
  if (ckAt >= 0) { o.ck = rest.slice(ckAt + 3).trim(); rest = rest.slice(0, ckAt); }
  for (const t of rest.split(/\s+/).filter(Boolean)) {
    if (t === 'nn') o.nn = true;
    else if (t === 'uq') o.uq = true;
    else if (t.startsWith('d=')) o.def = t.slice(2);
    else if (t.startsWith('del=')) o.del = t.slice(4);
  }
  return o;
}

module.exports = { TABLES: T, INDEXES, parseCol };
