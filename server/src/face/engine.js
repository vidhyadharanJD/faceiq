/* Face engine (runs inside a worker thread, see pool.js): JPEG -> face position, head turn, quality, real/photo score, 128 numbers.
 *   yunet.onnx      finds the face and 5 points (eyes, nose, mouth corners)       OpenCV Zoo, MIT
 *   antispoof.onnx  real face or photo / screen                                   MiniFASNet (suriAI), Apache-2.0
 *   sface.onnx      turns a face into 128 numbers that identify the person        OpenCV Zoo, Apache-2.0 */
const path = require('path');
const fs = require('fs');
const jpeg = require('jpeg-js');
const I = require('./image');

const MODELS = path.join(__dirname, '..', '..', 'models');
const DET = 640;
let ort, native, det, spoof, rec;

async function load() {
  try { ort = require('onnxruntime-node'); native = true; } catch (e) { ort = require('onnxruntime-web'); native = false; }   // fast build, else portable build
  const o = { graphOptimizationLevel: 'all', logSeverityLevel: 3, intraOpNumThreads: 1 };
  if (!native) { ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error'; o.executionProviders = ['wasm']; }
  const open = (f) => ort.InferenceSession.create(fs.readFileSync(path.join(MODELS, f)), o);
  det = await open('yunet.onnx'); spoof = await open('antispoof.onnx'); rec = await open('sface.onnx');
  return native ? 'native' : 'portable';
}

async function detect(img) {
  const { data, scale } = I.letterboxBGR(img, DET);
  const r = await det.run({ input: new ort.Tensor('float32', data, [1, 3, DET, DET]) });
  const c = [];
  for (const s of [8, 16, 32]) {
    const cols = DET / s, cls = r[`cls_${s}`].data, obj = r[`obj_${s}`].data, bb = r[`bbox_${s}`].data, kp = r[`kps_${s}`].data;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(Math.max(0, Math.min(1, cls[i])) * Math.max(0, Math.min(1, obj[i])));
      if (score < 0.7) continue;
      const col = i % cols, row = (i - col) / cols, w = Math.exp(bb[i * 4 + 2]) * s, h = Math.exp(bb[i * 4 + 3]) * s;
      const x = (col + bb[i * 4]) * s - w / 2, y = (row + bb[i * 4 + 1]) * s - h / 2, pts = [];
      for (let k = 0; k < 5; k++) pts.push([(col + kp[i * 10 + 2 * k]) * s / scale, (row + kp[i * 10 + 2 * k + 1]) * s / scale]);
      c.push({ score, box: [x / scale, y / scale, w / scale, h / scale], pts });
    }
  }
  c.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const f of c) if (!keep.some((k) => iou(k.box, f.box) > 0.3)) keep.push(f);
  return keep.sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]);
}
function iou(a, b) {
  const x = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])), y = Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  return x * y / (a[2] * a[3] + b[2] * b[3] - x * y);
}

/* Head direction from the 5 points. yaw: 0 = straight, + = nose moved to the RIGHT side of the picture (the person's own left).
 * Measured inside the eye-mouth frame, so sliding a flat photo does not change it. `wide` = eye distance / eye-to-mouth distance:
 * a photo must be tilted very far (and becomes much narrower) to fake a turn, so both are checked in session.js. */
function pose(p) {
  const ex = (p[0][0] + p[1][0]) / 2, ey = (p[0][1] + p[1][1]) / 2, mx = (p[3][0] + p[4][0]) / 2, my = (p[3][1] + p[4][1]) / 2;
  const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], bx = mx - ex, by = my - ey, nx = p[2][0] - ex, ny = p[2][1] - ey;
  const D = ax * by - ay * bx || 1e-6;                         // nose = eyes middle + u*(eye line) + v*(eyes->mouth)
  const u = (nx * by - ny * bx) / D, v = (ax * ny - ay * nx) / D;
  return { yaw: u, pitch: v, wide: Math.hypot(ax, ay) / (Math.hypot(bx, by) || 1), roll: Math.atan2(ay, ax) * 180 / Math.PI };
}

async function embed(img, pts) {
  const out = new Float32Array(128);
  for (const flip of [false, true]) {
    const r = await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', I.alignedRGB(img, pts, flip), [1, 3, 112, 112]) });
    const v = r[rec.outputNames[0]].data; let n = 0;
    for (let i = 0; i < 128; i++) n += v[i] * v[i];
    n = Math.sqrt(n); for (let i = 0; i < 128; i++) out[i] += v[i] / n;
  }
  let n = 0; for (const x of out) n += x * x; n = Math.sqrt(n);
  for (let i = 0; i < 128; i++) out[i] /= n;
  return out;
}

/* real (> 0) or photo / screen (< 0) */
async function realScore(img, box) {
  const r = await spoof.run({ [spoof.inputNames[0]]: new ort.Tensor('float32', I.cropRGB(img, box, 1.5, 128), [1, 3, 128, 128]) });
  const l = r[spoof.outputNames[0]].data;
  return l[0] - l[1];
}

/* A 240x240 JPEG of the face, kept as the person's photo. */
function thumb(buf, box) {
  const img = I.decode(buf), n = 240 * 240, rgb = I.cropRGB(img, box, 1.7, 240), d = Buffer.alloc(n * 4, 255);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) d[i * 4 + k] = rgb[i + k * n] * 255;
  return jpeg.encode({ data: d, width: 240, height: 240 }, 85).data;
}

async function analyse(buf) {
  const img = I.decode(buf);
  const faces = await detect(img);
  const res = { w: img.width, h: img.height, faces: faces.length };
  if (!faces.length) return res;
  const f = faces[0];
  res.second = faces[1] ? (faces[1].box[2] * faces[1].box[3]) / (f.box[2] * f.box[3]) : 0;
  Object.assign(res, { box: f.box, score: f.score, ...pose(f.pts) });
  if (f.box[2] < 60) return res;
  Object.assign(res, I.quality(I.alignedRGB(img, f.pts, false)));
  res.real = await realScore(img, f.box);
  res.vec = await embed(img, f.pts);
  return res;
}

module.exports = { load, analyse, thumb };
