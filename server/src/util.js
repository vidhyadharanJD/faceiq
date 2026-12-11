/* Shared helpers: errors, validation, audit log, encryption. */
const crypto = require('crypto');
const config = require('./config');

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const bad = (msg) => new HttpError(400, msg);
const forbidden = (msg = 'Your role does not have permission for this.') => new HttpError(403, msg);
const notFound = (msg = 'Not found.') => new HttpError(404, msg);
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const now = () => new Date();
function str(v, max = 4000) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

const THEMES = ['prowess', 'dark', 'ocean', 'forest', 'royal'];   // must match client/src/themes.js

/* Settings an admin can change on the Settings page. [default, min, max] */
const SETTINGS = { match_min: [0.5, 0.35, 0.8], real_min: [1.5, -2, 8], turn_check: [0, 0, 1] };   // turn_check 0 = one look, no head turn (faster)
async function settings(c) {
  const out = { company_theme: 'prowess', login_back: '' };
  for (const [k, d] of Object.entries(SETTINGS)) out[k] = d[0];
  for (const r of await c.query('SELECT setting_key, setting_value FROM app_settings')) {
    if (SETTINGS[r.setting_key]) out[r.setting_key] = Number(r.setting_value);
    else if (r.setting_key === 'login_back') out.login_back = r.setting_value || '';
    else if (r.setting_key === 'company_theme' && THEMES.includes(r.setting_value)) out.company_theme = r.setting_value;
  }
  return out;
}
async function saveSetting(c, k, v) {
  const r = await c.exec('UPDATE app_settings SET setting_value = :v WHERE setting_key = :k', { k, v: String(v) });
  if (!r.rowsAffected) await c.exec('INSERT INTO app_settings (setting_key, setting_value) VALUES (:k, :v)', { k, v: String(v) });
}

/* Secret shared with the APEX app to sign one-time login passes. Made on first use. */
async function loginSecret(c) {
  const r = await c.one("SELECT setting_value FROM app_settings WHERE setting_key = 'login_secret'");
  if (r && r.setting_value) return r.setting_value;
  const s = crypto.randomBytes(24).toString('hex');
  await saveSetting(c, 'login_secret', s);
  return s;
}

async function log(c, user, entityType, entityId, action, details) {
  await c.exec(`INSERT INTO activity (entity_type, entity_id, user_id, action, details, created_at)
                VALUES (:et, :eid, :u, :action, :details, :at)`,
  { et: entityType, eid: entityId, u: user ? user.id : null, action: action.slice(0, 200), details: details ? String(details).slice(0, 4000) : null, at: now() });
}

/* AES-256-GCM, result is base64 text */
const key = () => Buffer.from(config.faceKey, 'hex');
function encrypt(buf) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
function decrypt(text) {
  const b = Buffer.from(text, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

module.exports = { HttpError, bad, forbidden, notFound, h, now, str, THEMES, SETTINGS, settings, saveSetting, loginSecret, log, encrypt, decrypt };
