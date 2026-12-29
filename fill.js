// Content-aware fill (a small PatchMatch): rebuilds the pixels where hole[i] is 1 from patches found elsewhere.
(function (root) {
  const R = 3; // patches are 7x7

  function shrink(px, hole, w, h) {
    const nw = w >> 1, nh = h >> 1, p = new Float32Array(nw * nh * 4), m = new Uint8Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let n = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const s = (y * 2 + dy) * w + x * 2 + dx;
        if (hole[s]) { m[y * nw + x] = 1; continue; }
        for (let c = 0; c < 4; c++) p[(y * nw + x) * 4 + c] += px[s * 4 + c];
        n++;
      }
      for (let c = 0; c < 4; c++) p[(y * nw + x) * 4 + c] /= n || 1;
    }
    return { p, m, w: nw, h: nh };
  }

  // Fill the hole inwards from its edge with neighbouring averages: the starting guess.
  function smear(px, hole, w, h) {
    const todo = Uint8Array.from(hole);
    let left = todo.reduce((a, b) => a + b, 0);
    while (left) {
      const done = [];
      for (let i = 0; i < w * h; i++) {
        if (!todo[i]) continue;
        const x = i % w, y = (i / w) | 0, sum = [0, 0, 0];
        let n = 0;
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || todo[ny * w + nx]) continue;
          for (let c = 0; c < 3; c++) sum[c] += px[(ny * w + nx) * 4 + c];
          n++;
        }
        if (n) { for (let c = 0; c < 3; c++) px[i * 4 + c] = sum[c] / n; done.push(i); }
      }
      if (!done.length) return;
      for (const i of done) todo[i] = 0;
      left -= done.length;
    }
  }

  function match(px, hole, w, h, rounds) {
    // Source patches must lie fully inside the picture and outside the hole.
    const ok = new Uint8Array(w * h), sources = [];
    for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) {
      let clean = true;
      for (let dy = -R; dy <= R && clean; dy++) for (let dx = -R; dx <= R; dx++) if (hole[(y + dy) * w + x + dx]) { clean = false; break; }
      if (clean) { ok[y * w + x] = 1; sources.push(y * w + x); }
    }
    const targets = [];
    for (let i = 0; i < w * h; i++) if (hole[i]) targets.push(i);
    if (!sources.length || !targets.length) return;
    let seed = 1;
    const rand = (n) => (seed = (seed * 48271) % 2147483647) % n;
    const dist = (t, s, best) => {
      const tx = t % w, ty = (t / w) | 0;
      let d = 0, n = 0;
      for (let dy = -R; dy <= R; dy++) {
        if (ty + dy < 0 || ty + dy >= h) continue;
        for (let dx = -R; dx <= R; dx++) {
          if (tx + dx < 0 || tx + dx >= w) continue;
          const a = (t + dy * w + dx) * 4, b = (s + dy * w + dx) * 4;
          d += (px[a] - px[b]) ** 2 + (px[a + 1] - px[b + 1]) ** 2 + (px[a + 2] - px[b + 2]) ** 2;
          n++;
        }
        if (d / 49 > best) return Infinity;
      }
      return d / n;
    };
    const near = new Int32Array(w * h).fill(-1), score = new Float64Array(w * h);
    for (const t of targets) near[t] = sources[rand(sources.length)];
    for (let round = 0; round < rounds; round++) {
      for (const t of targets) score[t] = dist(t, near[t], Infinity);
      const step = round % 2 ? -1 : 1;
      for (let k = step > 0 ? 0 : targets.length - 1; k >= 0 && k < targets.length; k += step) {
        const t = targets[k];
        const attempt = (s) => {
          if (s < 0 || s >= w * h || !ok[s]) return;
          const d = dist(t, s, score[t]);
          if (d < score[t]) { score[t] = d; near[t] = s; }
        };
        for (const off of [step, step * w]) if (near[t - off] >= 0) attempt(near[t - off] + off);
        for (let r = Math.max(w, h); r >= 1; r >>= 1) {
          const x = (near[t] % w) + rand(2 * r + 1) - r, y = ((near[t] / w) | 0) + rand(2 * r + 1) - r;
          if (x >= 0 && x < w && y >= 0 && y < h) attempt(y * w + x);
        }
      }
      // Each hole pixel takes the average of what the patches covering it propose, favouring good matches.
      for (const t of targets) {
        const tx = t % w, ty = (t / w) | 0, sum = [0, 0, 0];
        let total = 0;
        for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
          if (tx + dx < 0 || tx + dx >= w || ty + dy < 0 || ty + dy >= h) continue;
          const q = t + dy * w + dx;
          if (near[q] < 0) continue;
          const s = near[q] - dy * w - dx, weight = 1 / (1 + score[q]);
          for (let c = 0; c < 3; c++) sum[c] += weight * px[s * 4 + c];
          total += weight;
        }
        if (total) for (let c = 0; c < 3; c++) px[t * 4 + c] = sum[c] / total;
      }
    }
  }

  function inpaint(rgba, hole, w, h) {
    const levels = [{ p: Float32Array.from(rgba), m: hole, w, h }];
    while (Math.min(levels.at(-1).w, levels.at(-1).h) > 40) {
      const l = levels.at(-1);
      levels.push(shrink(l.p, l.m, l.w, l.h));
    }
    for (let i = levels.length - 1; i >= 0; i--) {
      const l = levels[i], coarse = levels[i + 1];
      if (!coarse) smear(l.p, l.m, l.w, l.h);
      else for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) {
        if (!l.m[y * l.w + x]) continue;
        const s = Math.min(y >> 1, coarse.h - 1) * coarse.w + Math.min(x >> 1, coarse.w - 1);
        for (let c = 0; c < 3; c++) l.p[(y * l.w + x) * 4 + c] = coarse.p[s * 4 + c];
      }
      match(l.p, l.m, l.w, l.h, i ? 6 : 3);
    }
    return new Uint8ClampedArray(levels[0].p);
  }

  const api = { smear, inpaint };
  if (typeof module !== 'undefined') module.exports = api; else root.Fill = api;
})(this);
