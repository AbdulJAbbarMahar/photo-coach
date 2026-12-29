// Several photos into one, in a worker: a wide picture from overlapping photos, or one well-lit or sharp picture from photos of the same view.
// The steps follow Brown and Lowe (2007) for wide pictures and Mertens (2007) for light, as PhotoCraft does (Apache 2.0). OpenCV does the heavy work.
const LIBRARY = 'https://cdn.jsdelivr.net/npm/@techstark/opencv-js@5.0.0-release.1/dist/opencv.js';
const FEATURES = 1000, LARGEST = 12e6; // features are found at this size; shortcut: joined pictures stay under 12 megapixels, more needs more memory than phones give
let cv;
async function library() {
  if (cv) return;
  await import(LIBRARY); let c = await globalThis.cv;
  if (!c.Mat) await new Promise((done) => { c.onRuntimeInitialized = done; });
  cv = c;
}

// ---- 3 by 3 matrices as plain lists.
const times = (a, b) => Array.from({ length: 9 }, (_, i) => { const r = Math.floor(i / 3) * 3, c = i % 3; return a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]; });
const inverse = (m) => { const [a, b, c, d, e, f, g, h, i] = m, k = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((x) => x / k); };
const go = (m, x, y) => { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; };

function features(photo) {
  const k = Math.min(1, FEATURES / Math.max(photo.width, photo.height)), full = cv.matFromImageData(photo), grey = new cv.Mat(), small = new cv.Mat(), points = new cv.KeyPointVector(), marks = new cv.Mat(), none = new cv.Mat(), orb = new cv.ORB(3000);
  cv.cvtColor(full, grey, cv.COLOR_RGBA2GRAY); cv.resize(grey, small, new cv.Size(Math.round(photo.width * k), Math.round(photo.height * k)), 0, 0, cv.INTER_AREA);
  const mean = cv.mean(small)[0]; cv.equalizeHist(small, small); // so darker and brighter photos can be compared
  orb.detectAndCompute(small, none, points, marks);
  // Measured from the middle of the photo, in its own pixels.
  const at = Array.from({ length: points.size() }, (_, i) => { const { pt } = points.get(i); return [pt.x / k - photo.width / 2, pt.y / k - photo.height / 2]; });
  for (const x of [full, grey, small, points, none, orb]) x.delete();
  return { at, marks, mean };
}
// How photo b lies on photo a, or null if they do not show the same thing.
function fit(from, to, reach) {
  const flat = (list) => cv.matFromArray(list.length, 1, cv.CV_32FC2, list.flat()), a = flat(from), b = flat(to), good = new cv.Mat(), found = cv.findHomography(a, b, cv.RANSAC, reach, good);
  const m = found.rows ? [...found.data64F] : null, inside = [...good.data]; for (const x of [a, b, good, found]) x.delete();
  return m && m.every(Number.isFinite) ? { m, inside, count: inside.filter(Boolean).length } : null;
}
function pair(a, b, side) {
  if (a.marks.rows < 20 || b.marks.rows < 20) return null;
  const matcher = new cv.BFMatcher(cv.NORM_HAMMING, false), list = new cv.DMatchVectorVector(), from = [], to = [];
  matcher.knnMatch(b.marks, a.marks, list, 2);
  for (let i = 0; i < list.size(); i++) { const two = list.get(i); if (two.size() > 1 && two.get(0).distance < 0.78 * two.get(1).distance) { from.push(b.at[two.get(0).queryIdx]); to.push(a.at[two.get(0).trainIdx]); } two.delete(); }
  matcher.delete(); list.delete();
  const found = from.length > 8 && fit(from, to, side / 300);
  if (!found || found.count <= 8 + 0.3 * from.length) return null; // Brown and Lowe's test for a true match
  return { ...found, from: from.filter((_, i) => found.inside[i]), to: to.filter((_, i) => found.inside[i]) };
}
// The lens, from how one photo turns into the next when the camera is only turned (Shum and Szeliski).
function lens(m) {
  const out = [], [a, b, , d, e, , g, h] = m;
  const one = -(a * b + d * e) / (g * h), two = (a * a + d * d - b * b - e * e) / (h * h - g * g);
  for (const x of [one, two]) if (Number.isFinite(x) && x > 0) out.push(Math.sqrt(x));
  return out;
}

const toMat = (photo) => { const a = cv.matFromImageData(photo), b = new cv.Mat(); cv.cvtColor(a, b, cv.COLOR_RGBA2RGB); a.delete(); return b; };
function toPhoto(rgb, box = [0, 0, rgb.cols, rgb.rows]) {
  const part = rgb.roi(new cv.Rect(...box)), out = new cv.Mat(); cv.cvtColor(part, out, cv.COLOR_RGB2RGBA);
  const photo = new ImageData(new Uint8ClampedArray(out.data), out.cols, out.rows); part.delete(); out.delete(); return photo;
}

// ---- The same view several times: take the well-lit parts of each, or, if the light is the same, the sharp parts.
function sameView(photos, seen, links, main) {
  const { width: w, height: h } = photos[main], list = new cv.MatVector(), used = photos.map((_, i) => i).filter((i) => i === main || links[i]), box = [0, 0, w, h];
  for (const i of used) {
    const rgb = toMat(photos[i]);
    if (i !== main) {
      const half = (p, sign) => [1, 0, (sign * p.width) / 2, 0, 1, (sign * p.height) / 2, 0, 0, 1], move = times(half(photos[main], 1), times(links[i].m, half(photos[i], -1)));
      const m = cv.matFromArray(3, 3, cv.CV_64F, move); cv.warpPerspective(rgb, rgb, m, new cv.Size(w, h), cv.INTER_LINEAR, cv.BORDER_REPLICATE); m.delete();
      for (const [x, y] of [[0, 0], [photos[i].width, 0], [0, photos[i].height], [photos[i].width, photos[i].height]]) { const [u, v] = go(move, x, y); if (x) box[2] = Math.min(box[2], u); else box[0] = Math.max(box[0], u); if (y) box[3] = Math.min(box[3], v); else box[1] = Math.max(box[1], v); }
    }
    list.push_back(rgb); rgb.delete();
  }
  const means = used.map((i) => seen[i].mean), light = Math.max(...means) - Math.min(...means) > 18, merge = new cv.MergeMertens(1, light ? 1 : 0, light ? 1 : 0), out = new cv.Mat(), done = new cv.Mat();
  merge.process1(list, out); out.convertTo(done, cv.CV_8U, 255);
  const [x0, y0, x1, y1] = [Math.ceil(box[0]), Math.ceil(box[1]), Math.floor(box[2]), Math.floor(box[3])], photo = toPhoto(done, [x0, y0, x1 - x0, y1 - y0]);
  for (const x of [list, merge, out, done]) x.delete();
  return { photo, kind: light ? 'light' : 'sharp', used };
}

// ---- Overlapping photos: put each in its place on a flat sheet, or on a ball when they reach too far around.
function wide(photos, seen, links, main, tell) {
  const used = photos.map((_, i) => i).filter((i) => links[i]);
  const flat = used.map((i) => { const { width: w, height: h } = photos[i], c = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => go(links[i].m, x, y)); return Math.abs(c.reduce((sum, [x, y], n) => { const [u, v] = c[(n + 1) % 4]; return sum + x * v - u * y; }, 0) / 2 / (w * h)); });
  const guesses = used.flatMap((i) => links[i].steps.flatMap((s) => lens(s))).sort((a, b) => a - b), side = Math.max(photos[main].width, photos[main].height), guess = guesses[guesses.length >> 1];
  const f = guess > side * 0.4 && guess < side * 5 ? guess : side * 0.9, ball = flat.some((x) => x > 1.8 || x < 0.4);
  const bend = (x, y) => (ball ? [f * Math.atan2(x, f), f * Math.atan2(y, Math.hypot(x, f))] : [x, y]);
  const place = photos.map(() => null); place[main] = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (const i of used.filter((i) => i !== main).sort((a, b) => links[a].steps.length - links[b].steps.length)) {
    const { over, match } = links[i], again = ball && fit(match.from.map((p) => bend(...p)), match.to.map((p) => bend(...p)), side / 150);
    place[i] = times(place[over], again ? again.m : match.m);
  }
  const edge = (i) => { const { width: w, height: h } = photos[i], out = []; for (let k = 0; k <= 20; k++) for (const [x, y] of [[k / 20, 0], [k / 20, 1], [0, k / 20], [1, k / 20]]) out.push(go(place[i], ...bend((x - 0.5) * w, (y - 0.5) * h))); return out; };
  const all = used.flatMap(edge), x0 = Math.min(...all.map((p) => p[0])), y0 = Math.min(...all.map((p) => p[1])), W0 = Math.max(...all.map((p) => p[0])) - x0, H0 = Math.max(...all.map((p) => p[1])) - y0;
  if (!(W0 * H0 < side * side * 40)) return null; // the photos were put together wrongly
  const k = Math.min(1, Math.sqrt(LARGEST / (W0 * H0))), W = Math.floor(W0 * k), H = Math.floor(H0 * k), levels = 5, sheets = [];
  // Every photo in its place, with how far each spot is from that photo's edge.
  const laid = used.map((i, n) => {
    tell(0.35 + (0.35 * n) / used.length);
    const { width: w, height: h } = photos[i], back = inverse(place[i]), mx = new cv.Mat(H, W, cv.CV_32F), my = new cv.Mat(H, W, cv.CV_32F), deep = new Float32Array(W * H), X = mx.data32F, Y = my.data32F;
    for (let y = 0, j = 0; y < H; y++) for (let x = 0; x < W; x++, j++) {
      let [u, v] = go(back, x / k + x0, y / k + y0); let ok = true;
      if (ball) { const a = u / f, b = v / f; ok = Math.abs(a) < 1.5 && Math.abs(b) < 1.5; u = f * Math.tan(a); v = (f * Math.tan(b)) / Math.cos(a); }
      u += w / 2; v += h / 2; X[j] = u - 0.5; Y[j] = v - 0.5; if (ok) deep[j] = Math.max(0, Math.min(u, v, w - u, h - v));
    }
    const rgb = toMat(photos[i]), out = new cv.Mat(); cv.remap(rgb, out, mx, my, cv.INTER_LINEAR, cv.BORDER_REPLICATE); for (const m of [rgb, mx, my]) m.delete();
    return { out, deep, gain: [1, 1, 1] };
  });
  // Give all photos the light of the main one, going outwards from it.
  const order = [used.indexOf(main)];
  while (order.length < used.length) {
    let best = null;
    laid.forEach((b, n) => { if (order.includes(n)) return; const sum = [0, 0, 0, 0, 0, 0]; let count = 0;
      for (let j = 0; j < W * H; j += 37) { if (!b.deep[j]) continue; const o = order.find((q) => laid[q].deep[j]); if (o === undefined) continue; const a = laid[o].out.data, c = b.out.data; if (Math.max(a[j * 3], a[j * 3 + 1], a[j * 3 + 2], c[j * 3], c[j * 3 + 1], c[j * 3 + 2]) > 245) continue; for (let q = 0; q < 3; q++) { sum[q] += a[j * 3 + q] * laid[o].gain[q]; sum[q + 3] += c[j * 3 + q]; } count++; }
      if (!best || count > best.count) best = { n, count, gain: [0, 1, 2].map((q) => (count > 50 ? Math.min(2.5, Math.max(0.4, (sum[q] + 1) / (sum[q + 3] + 1))) : 1)) }; });
    laid[best.n].gain = best.gain; order.push(best.n);
  }
  // Each spot comes from the photo it lies deepest in. Fine detail changes over sharply, broad light softly (Burt and Adelson).
  const owner = new Uint8Array(W * H); for (let j = 0; j < W * H; j++) { let top = 0; laid.forEach((p, n) => { if (p.deep[j] > top) { top = p.deep[j]; owner[j] = n + 1; } }); }
  laid.forEach((p, n) => {
    tell(0.72 + (0.2 * n) / laid.length);
    let now = new cv.Mat(), mask = new cv.Mat(H, W, cv.CV_32F); p.out.convertTo(now, cv.CV_32F); p.out.delete();
    const m = mask.data32F, d = now.data32F; for (let j = 0; j < W * H; j++) { m[j] = owner[j] === n + 1 ? 1 : 0; for (let q = 0; q < 3; q++) d[j * 3 + q] *= p.gain[q]; }
    for (let l = 0; l <= levels; l++) {
      const small = new cv.Mat(), less = new cv.Mat();
      if (l < levels) { const up = new cv.Mat(); cv.pyrDown(now, small); cv.pyrDown(mask, less); cv.pyrUp(small, up, new cv.Size(now.cols, now.rows)); cv.subtract(now, up, now); up.delete(); }
      const sheet = (sheets[l] ??= { sum: new cv.Mat(now.rows, now.cols, cv.CV_32FC3, new cv.Scalar(0, 0, 0, 0)), weight: new Float32Array(now.rows * now.cols) }), s = sheet.sum.data32F, a = now.data32F, b = mask.data32F;
      for (let j = 0; j < b.length; j++) { sheet.weight[j] += b[j]; for (let q = 0; q < 3; q++) s[j * 3 + q] += a[j * 3 + q] * b[j]; }
      now.delete(); mask.delete(); now = small; mask = less;
    }
    now.delete(); mask.delete();
  });
  let whole = null;
  for (let l = levels; l >= 0; l--) {
    const { sum, weight } = sheets[l], s = sum.data32F; for (let j = 0; j < weight.length; j++) if (weight[j] > 1e-4) for (let q = 0; q < 3; q++) s[j * 3 + q] /= weight[j];
    if (whole) { const up = new cv.Mat(); cv.pyrUp(whole, up, new cv.Size(sum.cols, sum.rows)); cv.add(sum, up, sum); up.delete(); whole.delete(); }
    whole = sum;
  }
  const done = new cv.Mat(); whole.convertTo(done, cv.CV_8U); whole.delete();
  const photo = toPhoto(done, largest(owner, W, H)); done.delete();
  return { photo, kind: 'wide', used };
}
// The largest box without empty corners.
export function largest(full, W, H) {
  const step = Math.max(1, Math.floor(Math.max(W, H) / 500)), w = Math.floor(W / step), h = Math.floor(H / step), high = new Array(w + 1).fill(0); let best = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) high[x] = full[Math.min(H - 1, y * step) * W + x * step] && full[Math.min(H - 1, (y + 1) * step - 1) * W + Math.min(W - 1, (x + 1) * step - 1)] ? high[x] + 1 : 0;
    const open = [];
    for (let x = 0; x <= w; x++) { let from = x; while (open.length && open.at(-1)[1] >= high[x]) { const [a, tall] = open.pop(); if (tall * (x - a) > best[2] * best[3]) best = [a, y - tall + 1, x - a, tall]; from = a; } open.push([from, high[x]]); }
  }
  return best.map((x) => x * step);
}

async function join(photos, tell) {
  await library(); tell(0.1);
  const seen = photos.map((p, i) => { tell(0.1 + (0.15 * i) / photos.length); return features(p); }), side = Math.max(photos[0].width, photos[0].height), match = photos.map(() => []);
  for (let a = 0; a < photos.length; a++) for (let b = 0; b < photos.length; b++) if (a !== b) match[a][b] = pair(seen[a], seen[b], side);
  tell(0.33);
  // From each photo, reach the others over the strongest matches. The main photo is the one that reaches the most in the fewest steps.
  const reach = (main) => {
    const links = photos.map(() => null); links[main] = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], steps: [] };
    for (;;) { let best = null; links.forEach((l, a) => { if (l) match[a].forEach((x, b) => { if (x && !links[b] && x.count > (best?.x.count ?? 0)) best = { a, b, x }; }); }); if (!best) return links; const { a, b, x } = best; links[b] = { m: times(links[a].m, x.m), steps: [...links[a].steps, x.m], over: a, match: x }; }
  };
  const score = (l) => l.filter(Boolean).length * 100 - l.reduce((sum, x) => sum + (x ? x.steps.length : 0), 0), options = photos.map((_, i) => reach(i)), means = seen.map((x) => x.mean);
  let main = options.reduce((top, l, i) => { const d = score(l) - score(options[top]); return d > 0 || (d === 0 && Math.abs(means[i] - 118) < Math.abs(means[top] - 118)) ? i : top; }, 0);
  const links = options[main]; for (const x of seen) x.marks.delete();
  if (links.filter(Boolean).length < 2) return null;
  const { width: w, height: h } = photos[main], still = links.every((l, i) => !l || (photos[i].width === w && [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([x, y]) => { const [u, v] = go(l.m, (x * w) / 2, (y * h) / 2); return Math.hypot(u - (x * w) / 2, v - (y * h) / 2) < 0.1 * Math.hypot(w, h); })));
  return still ? sameView(photos, seen, links, main) : wide(photos, seen, links, main, tell);
}
if (typeof self !== 'undefined' && typeof document === 'undefined') self.onmessage = async ({ data }) => {
  try { const done = await join(data, (part) => self.postMessage({ part })); self.postMessage({ done }, done ? [done.photo.data.buffer] : []); }
  catch (error) { self.postMessage({ error: typeof error === 'number' ? cv.exceptionFromPtr(error).msg : String(error?.message ?? error) }); }
};
