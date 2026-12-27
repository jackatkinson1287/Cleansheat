/* Importoro: reads the words in a photo of a receipt, in a background thread of the browser. Nothing is sent
   anywhere. One small model finds the lines of print, a second reads each line (PP-OCRv5, Apache 2.0,
   run by ONNX Runtime Web, MIT). See assets/vendor/receipt-ocr. */
'use strict';
const BASE = '/assets/vendor/receipt-ocr/';
importScripts(BASE + 'ort.wasm.min.js');
ort.env.wasm.wasmPaths = BASE;
ort.env.wasm.numThreads = 1; // more threads need special page headers

let ready = null;
function load() {
  return ready || (ready = Promise.all([
    ort.InferenceSession.create(BASE + 'det.onnx', { logSeverityLevel: 3 }), ort.InferenceSession.create(BASE + 'rec.onnx', { logSeverityLevel: 3 }),
    fetch(BASE + 'letters.json').then((r) => { if (!r.ok) throw new Error('letters'); return r.json(); })
  ]).then(([det, rec, letters]) => ({ det, rec, letters })).catch((e) => { ready = null; throw e; }));
}
const canvas = (w, h) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; return [c, g]; };
// The models expect blue, green, red, each scaled its own way.
function tensor(g, w, h, mean, std) {
  const d = g.getImageData(0, 0, w, h).data, n = w * h, out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[c * n + i] = (d[i * 4 + 2 - c] / 255 - mean[c]) / std[c];
  return new ort.Tensor('float32', out, [1, 3, h, w]);
}

// Lines of print, each as a tilted box: centre, length, height and angle, in the photo's own pixels.
async function findLines(det, img) {
  const small = Math.min(img.width, img.height), long = Math.max(img.width, img.height);
  const scale = Math.min(small < 736 ? 736 / small : Math.max(736 / small, 960 / long), 2400 / long);
  const w = Math.max(32, Math.round(img.width * scale / 32) * 32), h = Math.max(32, Math.round(img.height * scale / 32) * 32);
  const [, g] = canvas(w, h); g.drawImage(img, 0, 0, w, h);
  const map = Object.values(await det.run({ [det.inputNames[0]]: tensor(g, w, h, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) }))[0].data;
  const seen = new Uint8Array(w * h), stack = [], boxes = [];
  for (let s = 0; s < map.length; s++) {
    if (seen[s] || map[s] <= 0.3) continue;
    const px = []; let sum = 0, mx = 0, my = 0;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p - x) / w;
      px.push(p); sum += map[p]; mx += x; my += y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, q = ny * w + nx;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && !seen[q] && map[q] > 0.3) { seen[q] = 1; stack.push(q); }
      }
    }
    const n = px.length;
    if (n < 12 || sum / n < 0.55) continue;
    mx /= n; my /= n;
    let xx = 0, yy = 0, xy = 0;
    px.forEach((p) => { const x = p % w - mx, y = (p - p % w) / w - my; xx += x * x; yy += y * y; xy += x * y; });
    // Short words have no clear direction of their own, so they're taken as level.
    let a = 0.5 * Math.atan2(2 * xy, xx - yy);
    if (xx < yy * 6 || Math.abs(a) > 0.6) a = 0;
    const cos = Math.cos(a), sin = Math.sin(a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    px.forEach((p) => { const x = p % w - mx, y = (p - p % w) / w - my, u = x * cos + y * sin, v = y * cos - x * sin; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; });
    const len = u1 - u0 + 1, tall = v1 - v0 + 1, grow = 1.5 * len * tall / (2 * (len + tall)); // the model marks the core of each line only
    if (tall < 3) continue;
    const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
    boxes.push({ x: (mx + u * cos - v * sin) * img.width / w, y: (my + u * sin + v * cos) * img.height / h, len: (len + 2 * grow) * img.width / w, tall: (tall + 2 * grow) * img.height / h, a });
  }
  return boxes;
}

async function readLine(rec, letters, img, b) {
  const h = 48, w = Math.min(2400, Math.max(48, Math.ceil(b.len * h / b.tall / 8) * 8)), pad = Math.max(w, 320);
  const [, g] = canvas(pad, h);
  g.fillStyle = '#808080'; g.fillRect(0, 0, pad, h); // grey is "nothing here" to the model
  g.setTransform(w / b.len, 0, 0, h / b.tall, w / 2, h / 2); g.rotate(-b.a); g.drawImage(img, -b.x, -b.y);
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#808080'; if (pad > w) g.fillRect(w, 0, pad - w, h);
  const out = Object.values(await rec.run({ [rec.inputNames[0]]: tensor(g, pad, h, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]) }))[0], [, steps, size] = out.dims;
  let text = '', last = 0, sure = 0, n = 0;
  for (let t = 0; t < steps; t++) {
    let k = 0, best = -1;
    for (let c = 0; c < size; c++) { const v = out.data[t * size + c]; if (v > best) { best = v; k = c; } }
    if (k && k !== last) { text += k - 1 < letters.length ? letters[k - 1] : ' '; sure += best; n++; }
    last = k;
  }
  return n && sure / n >= 0.5 ? text.trim() : '';
}

/* Words on the same printed line go together, left to right, so "TOTAL" and its figure stay side by side. */
function layOut(words) {
  const angles = words.filter((b) => b.len > b.tall * 4).map((b) => b.a).sort((a, b) => a - b), tilt = angles.length ? angles[angles.length >> 1] : 0;
  const at = words.map((b) => ({ x: b.x * Math.cos(tilt) + b.y * Math.sin(tilt) - b.len / 2, y: b.y * Math.cos(tilt) - b.x * Math.sin(tilt), tall: b.tall, text: b.text })).sort((a, b) => a.y - b.y);
  const lines = [];
  at.forEach((b) => {
    const l = lines[lines.length - 1], y = l && l.reduce((s, o) => s + o.y, 0) / l.length;
    if (l && b.y - y < Math.min(b.tall, l[0].tall) * 0.5) l.push(b); else lines.push([b]);
  });
  return lines.map((l) => l.sort((a, b) => a.x - b.x).map((b) => b.text).join('  ')).join('\n');
}

self.onmessage = async (e) => {
  const { id, img } = e.data;
  try {
    const { det, rec, letters } = await load();
    const boxes = await findLines(det, img), words = [];
    for (const [i, b] of boxes.entries()) {
      const text = await readLine(rec, letters, img, b);
      if (text) words.push(Object.assign(b, { text }));
      if (i % 5 === 0) self.postMessage({ id, progress: (i + 1) / boxes.length });
    }
    self.postMessage({ id, text: layOut(words) });
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); } finally { img.close(); }
};
