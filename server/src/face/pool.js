/* Runs the face engine in background threads so the web server never freezes while a face is being read. */
const path = require('path');
const { Worker } = require('worker_threads');
const config = require('../config');

const workers = [], queue = [], jobs = new Map();
let seq = 0, kind = null, fake = null;

function spawn() {
  const w = new Worker(path.join(__dirname, 'worker.js'));
  const slot = { w, busy: null, ready: false };
  w.on('message', (m) => {
    if (m.ready) { slot.ready = true; kind = m.ready; pump(); return; }
    const j = jobs.get(m.id); jobs.delete(m.id); slot.busy = null;
    if (j) { if (m.err) j.no(new Error(m.err)); else j.ok(m.out); }
    pump();
  });
  w.on('error', (e) => {
    console.error('Face worker stopped:', e.message);
    const j = jobs.get(slot.busy); jobs.delete(slot.busy); if (j) j.no(new Error('face engine restarted'));
    workers.splice(workers.indexOf(slot), 1);
    setTimeout(spawn, 2000).unref();
  });
  workers.push(slot);
}
function pump() {
  for (const s of workers) {
    if (!queue.length) return;
    if (s.busy !== null || !s.ready) continue;
    const j = queue.shift(); s.busy = j.msg.id; s.w.postMessage(j.msg);
  }
}
function run(op, buf, box) {
  if (fake) return Promise.resolve(fake(op, buf, box));
  if (queue.length > 60) return Promise.reject(new Error('busy'));
  return new Promise((ok, no) => { const id = ++seq; jobs.set(id, { ok, no }); queue.push({ msg: { id, op, buf, box } }); pump(); });
}
module.exports = {
  start() { for (let i = 0; i < config.faceWorkers; i++) spawn(); },
  stop() { return Promise.all(workers.map((s) => s.w.terminate())); },
  analyse: (buf) => run('analyse', buf),
  thumb: (buf, box) => run('thumb', buf, box),
  useFake(fn) { fake = fn; kind = 'test'; },             // tests only
  get status() { return kind || 'loading'; },
};
