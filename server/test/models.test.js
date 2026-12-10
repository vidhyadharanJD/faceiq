/* The real engine must load and answer on this machine (so a deploy stops if it cannot). */
const test = require('node:test');
const assert = require('node:assert');
const jpeg = require('jpeg-js');
const E = require('../src/face/engine');
test('face engine loads and finds no face in a blank picture', async () => {
  const kind = await E.load(); console.log('engine:', kind);
  const d = Buffer.alloc(320 * 320 * 4, 120);
  assert.equal((await E.analyse(jpeg.encode({ data: d, width: 320, height: 320 }, 80).data)).faces, 0);
  await assert.rejects(() => E.analyse(Buffer.from('hello this is not a picture at all ..........................................................................')));
});
