#!/usr/bin/env node
/* FaceIQ setup: check DB, create the first ADMIN.
 *   node scripts/setup.js check                    test the Oracle connection and list tables
 *   node scripts/setup.js create-admin "Name" email   create the first ADMIN login (asks for password)
 *   node scripts/setup.js reset-password email     print a temporary password
 *   node scripts/setup.js create-user              (ATP) create the FACEIQ user, connecting once as ADMIN
 *   node scripts/setup.js ddl                      create / add missing tables from db/02_tables.sql
 */
const readline = require('readline');
const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const db = require('../src/db');
const A = require('../src/auth');
const { TABLES } = require('../src/schema');

function ask(q, hidden) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => { if (s.includes(q)) rl.output.write(s); };
    }
    rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a); });
  });
}

async function check() {
  if (config.db.driver === 'sqlite') { console.log('SQLite (test database): OK'); return; }
  const rows = await db.read((c) => c.query("SELECT LOWER(table_name) AS t FROM user_tables"));
  const have = new Set(rows.map((r) => r.t));
  const missing = Object.keys(TABLES).filter((t) => !have.has(t));
  const ver = await db.read((c) => c.one('SELECT banner_full AS v FROM v$version FETCH FIRST 1 ROWS ONLY').catch(() => ({ v: '?' })));
  console.log('Connected:', (ver && ver.v ? ver.v.split('\n')[0] : 'ok'));
  console.log(`Tables: ${Object.keys(TABLES).length - missing.length}/${Object.keys(TABLES).length} present`);
  if (missing.length) { console.log('Missing:', missing.join(', ')); process.exitCode = 2; }
}

async function createAdmin(name, email) {
  if (!name || !email) throw new Error('usage: create-admin "Full Name" email@company.com');
  const pw = await ask('Password (min 8, letters+numbers): ', true);
  const p = A.passwordProblem(pw); if (p) throw new Error(p);
  if (pw !== await ask('Confirm password: ', true)) throw new Error('Passwords do not match');
  await db.tx(async (c) => {
    if (await c.one('SELECT id FROM users WHERE email = :e', { e: email.toLowerCase() })) throw new Error('User already exists');
    await c.insert('users', { name, email: email.toLowerCase(), password_hash: await A.hashPassword(pw), role_code: 'ADMIN', is_active: 1, must_change_pw: 0, created_at: new Date() });
  });
  console.log(`Created ADMIN ${email}`);
}

/* Splits db/02_tables.sql into statements (skips SQL*Plus commands). */
function ddlStatements() {
  const f = path.join(__dirname, '..', '..', 'db', '02_tables.sql');
  const body = fs.readFileSync(f, 'utf8').split('\n')
    .filter((l) => !/^\s*(--|SET |WHENEVER |PROMPT|EXIT)/i.test(l)).join('\n');
  return body.split(/;\s*\n/).map((x) => x.trim()).filter((x) => /^CREATE /i.test(x));
}

async function ddl() {
  if (config.db.driver === 'sqlite') { console.log('SQLite: tables are created automatically - nothing to do.'); return; }
  const stmts = ddlStatements();
  let n = 0;
  await db.read(async (c) => {
    for (const st of stmts) {
      try { await c.exec(st); n += 1; } catch (e) {
        if (e.errorNum === 955 || e.errorNum === 1408) continue;   // already exists
        throw new Error(`${e.message}\n  while running: ${st.slice(0, 120)}…`);
      }
    }
  });
  console.log(`Schema objects checked/created: ${n}/${stmts.length}`);
  await addMissingColumns();
}

/* Columns added to schema.js after a table already exists: CREATE TABLE IF NOT EXISTS won't add them, so
   compare with user_tab_columns and ALTER TABLE ... ADD what is missing. Re-runnable; never drops anything. */
async function addMissingColumns() {
  const { parseCol } = require('../src/schema');
  const { oraColType } = require('./gen-ddl');
  const have = new Set((await db.read((c) => c.query('SELECT LOWER(table_name) AS t, LOWER(column_name) AS c FROM user_tab_columns')))
    .map((r) => `${r.t}.${r.c}`));
  let added = 0;
  for (const [t, cols] of Object.entries(TABLES)) {
    if (![...have].some((k) => k.startsWith(`${t}.`))) continue;          // table itself was just created
    for (const [col, spec] of Object.entries(cols)) {
      if (col.startsWith('_') || have.has(`${t}.${col}`)) continue;
      const o = parseCol(spec);
      if (o.type === 'id') continue;
      if (o.nn && o.def === undefined) { console.log(`  SKIPPED ${t}.${col}: NOT NULL without a default cannot be added to existing rows.`); continue; }
      let sql = `ALTER TABLE ${t} ADD (${col} ${oraColType(o)}`;
      if (o.type === 'bool') sql += ` CHECK (${col} IN (0,1))`;
      if (o.ck) sql += ` CHECK (${o.ck})`;
      if (o.type.startsWith('fk:')) sql += ` REFERENCES ${o.type.slice(3)}(id)${o.del === 'cascade' ? ' ON DELETE CASCADE' : o.del === 'null' ? ' ON DELETE SET NULL' : ''}`;
      sql += ')';
      await db.read((c) => c.exec(sql));
      console.log(`  Added column ${t}.${col}`);
      added += 1;
    }
  }
  console.log(added ? `New columns added: ${added}` : 'All columns present.');
}

/* ATP: create the application user once, using the ADMIN account (password is not stored). */
async function createAppUser() {
  const oracledb = require('oracledb');
  const pw = config.db.password;
  if (!pw || /["']/.test(pw) || pw.length < 12 || !/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/\d/.test(pw)) {
    throw new Error('DB_PASSWORD for FACEIQ must be 12-30 chars with upper, lower case and a number, and no quotes (Autonomous Database rule).');
  }
  const adminPw = process.env.ADMIN_PASSWORD || await ask('ADMIN password of the Autonomous Database (used once, not saved): ', true);
  const c = await oracledb.getConnection({ user: 'ADMIN', password: adminPw, connectString: config.db.connectString, ...db.walletOpts() });
  try {
    const u = config.db.user.toUpperCase();
    const exists = (await c.execute('SELECT COUNT(*) AS N FROM dba_users WHERE username = :u', { u }, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0].N;
    if (!exists) await c.execute(`CREATE USER ${u} IDENTIFIED BY "${pw}" QUOTA UNLIMITED ON DATA`);
    else await c.execute(`ALTER USER ${u} IDENTIFIED BY "${pw}" ACCOUNT UNLOCK`);
    await c.execute(`GRANT CREATE SESSION, CREATE TABLE, CREATE VIEW, CREATE SEQUENCE, CREATE PROCEDURE, CREATE TRIGGER, CREATE TYPE TO ${u}`);
    console.log(exists ? `User ${u} already existed - password refreshed, grants checked.` : `User ${u} created.`);
  } finally { await c.close(); }
}

async function resetPassword(email) {
  const t = A.tempPassword();
  const n = await db.tx(async (c) => (await c.exec('UPDATE users SET password_hash = :h, must_change_pw = 1, is_active = 1 WHERE email = :e',
    { h: await A.hashPassword(t), e: String(email).toLowerCase() })).rowsAffected);
  console.log(n ? `Temporary password for ${email}: ${t}` : 'No such user');
}

/* Set a login's password from a bcrypt hash made elsewhere (the password itself never reaches the server or Git).
   The person must choose a new password at the next sign-in. Creates the ADMIN login if it does not exist. */
async function setPasswordHash(email, hash, name) {
  if (!email || !/^\$2[aby]\$\d\d\$.{53}$/.test(hash || '')) throw new Error('usage: set-password-hash email bcrypt-hash ["Name"]');
  const e = String(email).toLowerCase();
  await db.tx(async (c) => {
    const n = (await c.exec('UPDATE users SET password_hash = :h, must_change_pw = 1, is_active = 1 WHERE email = :e', { h: hash, e })).rowsAffected;
    if (n) { console.log(`Password reset for ${e} (must change it at next sign-in)`); return; }
    await c.insert('users', { name: name || e.split('@')[0], email: e, password_hash: hash, role_code: 'ADMIN', is_active: 1, must_change_pw: 1, created_at: new Date() });
    console.log(`Created ADMIN ${e} (must change the password at first sign-in)`);
  });
}

(async () => {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === 'create-user') {
    try { await createAppUser(); } catch (e) { console.error('ERROR:', e.message); process.exitCode = 1; }
    return;
  }
  await db.init();
  try {
    if (cmd === 'check') await check();
    else if (cmd === 'create-admin') await createAdmin(a, b);
    else if (cmd === 'users') console.log((await db.read((c) => c.one('SELECT COUNT(*) AS n FROM users'))).n);
    else if (cmd === 'reset-password') await resetPassword(a);
    else if (cmd === 'set-password-hash') await setPasswordHash(a, b, process.argv[5]);
    else if (cmd === 'ddl') await ddl();
    else console.log('commands: check | ddl | create-admin "Name" email | reset-password email | users');
  } catch (e) { console.error('ERROR:', e.message); process.exitCode = 1; }
  await db.close();
})();
