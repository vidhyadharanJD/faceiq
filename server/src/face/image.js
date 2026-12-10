/* Small image helpers on {data: RGBA Uint8, width, height}. Pure JavaScript: no native image library to install. */
const jpeg = require('jpeg-js');

function decode(buf) {
  if (!buf || buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('not a JPEG image');
  return jpeg.decode(buf, { useTArray: true, maxResolutionInMP: 4, maxMemoryUsageInMB: 128 });
}

/* Copy the image into a size x size square (scaled down to fit, black padding right/bottom). Returns planar BGR floats. */
function letterboxBGR(img, size) {
  const s = Math.min(1, size / Math.max(img.width, img.height));
  const w = Math.round(img.width * s), h = Math.round(img.height * s);
  const out = new Float32Array(3 * size * size), n = size * size, d = img.data;
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, (y + 0.5) / s - 0.5), y0 = Math.max(0, Math.floor(sy)), y1 = Math.min(img.height - 1, y0 + 1), fy = Math.max(0, sy - y0);
    for (let x = 0; x < w; x++) {
      const o = y * size + x;
      if (s === 1) { const p = (y * img.width + x) * 4; out[o] = d[p + 2]; out[o + n] = d[p + 1]; out[o + 2 * n] = d[p]; continue; }
      const sx = Math.min(img.width - 1, (x + 0.5) / s - 0.5), x0 = Math.max(0, Math.floor(sx)), x1 = Math.min(img.width - 1, x0 + 1), fx = Math.max(0, sx - x0);
      const a = (y0 * img.width + x0) * 4, b = (y0 * img.width + x1) * 4, c = (y1 * img.width + x0) * 4, e = (y1 * img.width + x1) * 4;
      for (let k = 0; k < 3; k++) {
        const v = (d[a + k] * (1 - fx) + d[b + k] * fx) * (1 - fy) + (d[c + k] * (1 - fx) + d[e + k] * fx) * fy;
        out[o + (2 - k) * n] = v;
      }
    }
  }
  return { data: out, scale: s };
}

/* Standard positions of eyes, nose and mouth corners in a 112x112 face. */
const REF = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];

/* Least-squares rotate+scale+shift from REF to the detected points (so output pixels can look up input pixels). */
function similarity(pts) {
  let mx = 0, my = 0, ux = 0, uy = 0;
  for (let i = 0; i < 5; i++) { mx += REF[i][0] / 5; my += REF[i][1] / 5; ux += pts[i][0] / 5; uy += pts[i][1] / 5; }
  let a = 0, b = 0, v = 0;
  for (let i = 0; i < 5; i++) {
    const x = REF[i][0] - mx, y = REF[i][1] - my, X = pts[i][0] - ux, Y = pts[i][1] - uy;
    a += x * X + y * Y; b += x * Y - y * X; v += x * x + y * y;
  }
  a /= v; b /= v;
  return [a, -b, ux - a * mx + b * my, b, a, uy - b * mx - a * my];
}

/* Straightened 112x112 face as planar RGB floats (0-255), optionally mirrored. */
function alignedRGB(img, pts, flip) {
  const [a, b, c, d, e, f] = similarity(pts), S = 112, n = S * S, out = new Float32Array(3 * n), px = img.data, W = img.width, H = img.height;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const sx = a * x + b * y + c, sy = d * x + e * y + f, x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
    const o = y * S + (flip ? S - 1 - x : x);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const X = x0 + i, Y = y0 + j;
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const w = (i ? fx : 1 - fx) * (j ? fy : 1 - fy), p = (Y * W + X) * 4;
      out[o] += px[p] * w; out[o + n] += px[p + 1] * w; out[o + 2 * n] += px[p + 2] * w;
    }
  }
  return out;
}

/* Square crop around the face box (with surroundings), resized to size x size, RGB 0..1. Edges are mirrored. */
function cropRGB(img, box, expand, size) {
  const side = Math.max(box[2], box[3]) * expand, x0 = box[0] + box[2] / 2 - side / 2, y0 = box[1] + box[3] / 2 - side / 2;
  const n = size * size, out = new Float32Array(3 * n), px = img.data, W = img.width, H = img.height;
  const ref = (v, m) => { const p = 2 * (m - 1); let t = ((v % p) + p) % p; if (t >= m) t = p - t; return t; };
  const step = side / size, k = Math.max(1, Math.round(step));          // average k x k source pixels when shrinking
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
      const X = ref(Math.floor(x0 + (x + (i + 0.5) / k) * step), W), Y = ref(Math.floor(y0 + (y + (j + 0.5) / k) * step), H), p = (Y * W + X) * 4;
      r += px[p]; g += px[p + 1]; b += px[p + 2];
    }
    const o = y * size + x, q = k * k * 255;
    out[o] = r / q; out[o + n] = g / q; out[o + 2 * n] = b / q;
  }
  return out;
}

/* Brightness (0-255), left/right light difference and sharpness of an aligned face. */
function quality(rgb) {
  const S = 112, n = S * S, g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = 0.299 * rgb[i] + 0.587 * rgb[i + n] + 0.114 * rgb[i + 2 * n];
  let sum = 0, c = 0, L = 0, R = 0, m = 0, m2 = 0, q = 0, bright = 0;
  for (let y = 22; y < 100; y++) for (let x = 20; x < 92; x++) {
    const i = y * S + x, v = g[i]; sum += v; c++; if (v > 245) bright++;
    if (x < 56) L += v; else R += v;
    const l = 4 * v - g[i - 1] - g[i + 1] - g[i - S] - g[i + S]; m += l; m2 += l * l; q++;
  }
  const mean = sum / c;
  return { bright: mean, burnt: bright / c, side: Math.abs(L - R) / (L + R), sharp: (m2 / q - (m / q) ** 2) / Math.max(1, mean / 100) ** 2 };
}

module.exports = { decode, letterboxBGR, alignedRGB, cropRGB, quality };
