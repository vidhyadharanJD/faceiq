const { parentPort } = require('worker_threads');
const E = require('./engine');
const ready = E.load();
ready.then((kind) => parentPort.postMessage({ ready: kind }), (e) => { throw e; });
parentPort.on('message', async ({ id, op, buf, box }) => {
  try { await ready; parentPort.postMessage({ id, out: op === 'thumb' ? E.thumb(Buffer.from(buf), box) : await E.analyse(Buffer.from(buf)) }); }
  catch (e) { parentPort.postMessage({ id, err: e.message }); }
});
