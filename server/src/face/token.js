/* One-time login pass for an APEX app:   fiq.<username as hex>.<unix seconds>.<random>.<HMAC-SHA256 hex>
 * The APEX side (apex/faceiq_login.sql) checks the signature, the age (90 s) and that it was never used before. */
const crypto = require('crypto');

function make(username, secret, t = Math.floor(Date.now() / 1000)) {
  const body = `fiq.${Buffer.from(username.toUpperCase(), 'utf8').toString('hex')}.${t}.${crypto.randomBytes(12).toString('hex')}`;
  return `${body}.${crypto.createHmac('sha256', Buffer.from(secret, 'utf8')).update(body).digest('hex')}`;
}

/* Only send people back to an address the admin allowed (Settings), so FaceIQ cannot be used to send passes elsewhere. */
function cleanBack(back, allowed) {
  if (!back) return null;
  back = String(back).trim();
  for (let i = 0; i < 2 && /^https?%3A/i.test(back); i++) { try { back = decodeURIComponent(back); } catch (e) { break; } }   // encoded twice by the caller
  let u;
  try { u = new URL(String(back)); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  u.hash = ''; u.searchParams.delete('session');
  const href = u.toString();
  const ok = String(allowed || '').split(/[\s,]+/).filter((p) => /^https:\/\/[^/]+\//.test(p)).some((p) => href.startsWith(p));
  return ok ? href : null;
}
const ITEM = /^p\d{1,5}_[a-z0-9_]{1,40}$/i;

function redirect(back, item, token) {
  const u = new URL(back); u.searchParams.set(item.toLowerCase(), token); return u.toString();
}
module.exports = { make, cleanBack, redirect, ITEM };
