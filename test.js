const assert = require('node:assert');
const C = require('./coach.js');
const { inpaint } = require('./fill.js');

const W = 40, H = 40;
const image = (fn) => {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set([...fn(x, y), 255], (y * W + x) * 4);
  return px;
};
const ramp = (from, to, t = [1, 1, 1]) => image((x, y) => t.map((k) => (from + ((to - from) * (y * W + x)) / (W * H - 1)) * k));
const auto = (px) => {
  const p = C.defaults();
  for (const s of C.suggest(px, W, H)) if (s.auto) Object.assign(p, s.set);
  return p;
};
const fixed = (px) => C.stats(C.render(px, W, H, auto(px)), W, H);

const mixed = image((x, y) => [(x * 37 + y * 11) % 256, (x * 5 + y * 53) % 256, (x + y) % 256]);
assert.deepStrictEqual(C.render(mixed, W, H, C.defaults()), mixed, 'default settings change nothing');

const hazy = ramp(80, 170), before = C.stats(hazy, W, H);
assert.ok(fixed(hazy).high - fixed(hazy).low > 1.4 * (before.high - before.low), 'haze gets a wider range');
const dark = image((x, y) => Array(3).fill(((y * W + x) / 1599) ** 2.5 * 255));
assert.ok(fixed(dark).mid > C.stats(dark, W, H).mid);
const blue = ramp(20, 200, [0.8, 0.9, 1.2]);
assert.ok(fixed(blue).mean[2] - fixed(blue).mean[0] < C.stats(blue, W, H).mean[2] - C.stats(blue, W, H).mean[0]);
assert.ok(!C.suggest(image(() => [9, 9, 9]), W, H).some((s) => s.auto && s.set.gamma), 'flat image is left alone');
assert.deepStrictEqual(C.suggest(new Uint8ClampedArray(16), 2, 2), []);

// Mask: only the background gets darker.
const grey = image(() => [128, 128, 128]);
const mask = { w: W, h: H, data: Float32Array.from({ length: W * H }, (_, i) => (i % W < W / 2 ? 1 : 0)) };
const local = C.render(grey, W, H, { ...C.defaults(), backgroundLight: -50 }, { mask });
assert.strictEqual(local[0], 128);
assert.ok(local[(W - 1) * 4] < 100);

const objects = [{ label: 'person', score: 0.9, x: 0.35, y: 0.2, w: 0.3, h: 0.7 }, { label: 'bottle', score: 0.6, x: 0.02, y: 0.8, w: 0.08, h: 0.15 }];
assert.deepStrictEqual(C.distractions(objects).map((o) => o.label), ['bottle']);
const crop = C.thirdsCrop(objects[0]);
assert.ok(Math.abs((0.5 - crop.x) / crop.w - 1 / 3) < 0.01, 'subject lands on a third');

// Fill: a red square on stripes disappears and the stripes come back.
const stripes = (x) => (x % 8 < 4 ? [40, 40, 40] : [200, 200, 200]);
const dirty = image((x, y) => (x > 15 && x < 25 && y > 15 && y < 25 ? [255, 0, 0] : stripes(x)));
const hole = Uint8Array.from({ length: W * H }, (_, i) => (i % W > 15 && i % W < 25 && i / W >= 16 && i / W < 25 ? 1 : 0));
const clean = inpaint(dirty, hole, W, H);
let error = 0, n = 0;
for (let i = 0; i < W * H; i++) if (hole[i]) { error += Math.abs(clean[i * 4] - stripes(i % W)[0]); n++; assert.ok(Math.abs(clean[i * 4] - clean[i * 4 + 1]) < 30, 'red is gone'); }
assert.ok(error / n < 45, `fill follows the stripes (error ${(error / n).toFixed(0)})`);
const P = (over) => ({ ...C.defaults(), ...over });
const flat = (c) => image(() => c);
assert.ok(C.render(flat([40, 60, 200]), W, H, P({ hsl: { blue: [0, -100, 0] } }))[0] > 80, 'mixer desaturates blue');
assert.deepStrictEqual(C.render(flat([200, 40, 40]), W, H, P({ hsl: { blue: [50, -100, 20] } })), flat([200, 40, 40]), 'mixer leaves red alone');
const dodge = { w: W, h: H, data: new Float32Array(W * H).fill(1) };
assert.ok(C.render(flat([100, 100, 100]), W, H, C.defaults(), { light: dodge })[0] > 130);
const speckle = image((x, y) => Array(3).fill(128 + ((x * 7 + y * 13) % 5) * 4 - 8));
const spread = (px) => { let t = 0; for (let i = 4; i < px.length; i += 4) t += Math.abs(px[i] - px[i - 4]); return t; };
assert.ok(spread(C.render(speckle, W, H, P({ noise: 100 }))) < spread(speckle) * 0.6, 'grain is smoothed');
const land = image((x, y) => (y < 20 ? [235, 236, 240] : [60, 90, 40]));
assert.strictEqual(C.skyMask(land, W, H).share, 0.5);
const newSky = C.render(land, W, H, P({ newSky: 100 }));
assert.ok(newSky[2] > newSky[0] + 50, 'sky turns blue');
assert.deepStrictEqual([...newSky.slice(-4)], [60, 90, 40, 255], 'ground is untouched');
// An anti-aliased edge falling 4 degrees to the right.
const SW = 200, SH = 100, slope = new Uint8ClampedArray(SW * SH * 4);
for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
  const above = Math.max(0, Math.min(1, 50 + (x - 100) * Math.tan((4 * Math.PI) / 180) - y + 0.5));
  slope.set([...Array(3).fill(30 + 190 * above), 255], (y * SW + x) * 4);
}
assert.strictEqual(C.tilt(land, W, H), 0);
assert.strictEqual(C.tilt(slope, SW, SH), -4, 'a line falling to the right is rotated back');

// Autopilot.
const A = require('./autopilot.js');
const busy = (r, g, b) => image((x, y) => { const v = 40 + ((x * 31 + y * 17) % 160); return [v * r, v * g, v * b]; });
const tinted = busy(1.1, 0.95, 0.6), auto2 = (px, scene = {}) => { const { list, facts } = A.versions(px, W, H, scene, null); return { list, facts, best: list[A.choose(list)] }; };
const warm = (px) => { const s = C.stats(px, W, H); return s.mean[0] - s.mean[2]; };
assert.ok(warm(auto2(tinted).best.image) < warm(tinted) * 0.5, 'a strong orange tint is mostly removed');
assert.strictEqual(auto2(tinted, { kind: 'sunset' }).best.p.temp, 0, 'sunset warmth is kept');
const veil = image((x, y) => Array(3).fill(100 + ((x * 31 + y * 17) % 60)));
const cured = auto2(veil).best;
assert.ok(cured.why.some(([title]) => title === 'Removed the grey veil') && cured.cost < 0.05);
for (const v of auto2(veil).list) for (const [, , keys] of v.why) for (const k of keys) assert.ok(k in C.defaults(), `${k} is a real slider`);
const { temp, tint } = A.balance(0.165, -0.427), gains = C.whiteBalance(temp, tint), light2 = [Math.exp(0.165), 1, Math.exp(-0.427)].map((v, i) => v * gains[i]);
assert.ok(Math.max(...light2) / Math.min(...light2) < 1.03, 'balance cancels the colour of the light');
for (const tone of [[245, 205, 180], [198, 134, 100], [95, 60, 45]]) assert.ok(Math.abs(A.skinHue(tone)) < 12, 'light, medium and deep skin sit on the same line');
const big = { label: 'person', w: 0.4, h: 0.8 };
assert.strictEqual(A.sceneKind({ product: 0.3, water: 0.2 }, 0.3, [big]), 'portrait', 'a large person is not a product');
assert.strictEqual(A.sceneKind({ product: 0.2, water: 0.3 }, 0.3, [big]), 'water', 'a person at the sea stays a water scene');
assert.strictEqual(A.sceneKind({ product: 0.3, water: 0.2 }, 0.3, [{ ...big, w: 0.1 }]), 'product');
assert.strictEqual(A.sceneKind({ document: 0.3, water: 0.2 }, 0.6), 'other', 'a colourful photo is never a document');
assert.strictEqual(A.sceneKind(Object.fromEntries('abcdef'.split('').map((k) => [k, 0.2])), 0.3), 'other', 'an unsure guess is not used');
assert.strictEqual(A.measure(busy(1, 0.75, 0.6), W, H, { mask: { w: 1, h: 1, data: [1] } }).skin, null, 'skin-coloured things without a face are not skin');
const over = { ...auto2(veil).facts, white: 0.2, vivid: 0.4 };
assert.ok(A.check(auto2(veil).facts, over).cost > 0.5, 'blown highlights and neon colours fail the check');

// A cut-out that is off by a few pixels snaps to the real edge.
const EW = 900, EH = 60, edge = new Uint8ClampedArray(EW * EH * 4).map((_, i) => (i % 4 === 3 ? 255 : (i >> 2) % EW < 450 ? 40 : 220));
const snapped = C.refineMask(edge, EW, EH, { w: EW, h: EH, data: Float32Array.from({ length: EW * EH }, (_, i) => (i % EW < 458 ? 1 : 0)) });
assert.ok(snapped.data[30 * EW + 449] > 0.75 && snapped.data[30 * EW + 451] < 0.4, 'mask follows the edge');

// Healing: the red spot goes, the brown mole and the rosy cheek stay, and texture outside is untouched.
const F = 240, face = new Uint8ClampedArray(F * F * 4), full = { w: 2, h: 2, data: new Float32Array(4).fill(1) };
for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) face.set(Math.hypot(x - 80, y - 120) < 4 ? [215, 105, 95, 255] : Math.hypot(x - 120, y - 180) < 9 ? [215, 125, 110, 255] : Math.hypot(x - 160, y - 120) < 6 ? [105, 75, 60, 255] : [205, 160, 140, 255], (y * F + x) * 4);
const spots = C.blemishes(face, F, F, full, 1), healed = C.render(face, F, F, P({ spots: 100 }), { face: { skin: full, spots } });
assert.strictEqual(spots.spots.length, 1);
assert.ok(healed[(120 * F + 80) * 4 + 1] > 145, 'red spot is healed');
assert.strictEqual(healed[(120 * F + 160) * 4 + 1], 75, 'mole is left alone');
assert.strictEqual(healed[(180 * F + 120) * 4 + 1], 125, 'a rosy cheek is not a spot');
assert.ok(C.softness(C.render(mixed, W, H, P({ backgroundBlur: 100 }), { mask: { w: 1, h: 1, data: [0] } }), W, H) >= C.softness(mixed, W, H));

// Learned colour table: an identity table changes nothing.
const id = { size: 33, data: new Float32Array(3 * 33 ** 3) };
for (let b = 0, j = 0; b < 33; b++) for (let g = 0; g < 33; g++) for (let r = 0; r < 33; r++, j++) [r, g, b].forEach((v, c) => { id.data[c * 33 ** 3 + j] = (v * 255) / 32; });
const same = C.render(mixed, W, H, P({ expert: 100 }), { expert: id });
assert.ok(mixed.every((v, i) => Math.abs(v - same[i]) <= 1), 'identity table is neutral and channels are not swapped');
// White stays white when bright areas are calmed, several people do not give identical buttons, and black things stay black.
assert.strictEqual(C.render(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1, P({ highlights: -30 }))[0], 255, 'white does not turn grey');
const crowd = [{ label: 'person', x: 0.3, y: 0.2, w: 0.4, h: 0.8, score: 1 }, ...[0, 0.06, 0.12, 0.85].map((x) => ({ label: 'person', x, y: 0.1, w: 0.04, h: 0.2, score: 0.8 }))];
assert.deepStrictEqual(C.suggest(mixed, W, H, null, crowd).filter((s) => s.remove).map((s) => s.title), ['Remove the person on the left?', 'Remove the person on the right?']);
const lens = A.versions(image((x) => (x < W / 6 ? [235, 235, 235] : [8 + (x % 5), 8 + (x % 5), 8 + (x % 5)])), W, H, { kind: 'flower' }, null).list[2];
assert.ok(lens.p.gamma > 1 && lens.p.gamma < 1.6, 'a black object is not turned grey');

const screen = image((x) => (x < W / 3 ? [255, 255, 255] : [20 + (x % 9), 20 + (x % 9), 20 + (x % 9)])), shot = A.versions(screen, W, H, { kind: 'product', mask: { w: 3, h: 1, data: [0, 1, 1] } }, null).list[2];
assert.ok(shot.p.gamma === 1 && !shot.p.subjectLight, 'a black product on white stays black');

// Coloured light: a blue night sky is the scene, a blue room is a fault.
const blueLight = { rg: 0.19, bg: 0.4, sure: 0.35 };
assert.ok(A.tintRepair(blueLight, A.SCENES.night.wb) < 0.2 && A.tintRepair(blueLight, A.SCENES.interior.wb) > 0.8, 'blue is kept at night');
assert.ok(A.tintRepair({ rg: 0.2, bg: -0.4, sure: 0.3 }, A.SCENES.night.wb) > 0.8, 'orange street lamps are still corrected at night');
// Orange lamps on a face are cooled, even when the rest of the photo is only a little warm. Deep skin in neutral light is not touched.
const lampFace = { ...Object.fromEntries(['skin', 'eyes', 'teeth', 'under'].map((k) => [k, full])), skin: { w: 2, h: 1, data: [1, 0] }, width: 0.5, spots: { ...full, data: new Float32Array(4), spots: [] } };
const faceIn = (skin, around) => A.versions(image((x, y) => { const v = 40 + ((x * 31 + y * 17) % 160); return (x < W / 2 ? skin : around).map((c) => v * c); }), W, H, { kind: 'portrait', face: lampFace }, null);
const lamp = faceIn([1.1, 0.62, 0.33], [1, 0.98, 0.88]), deep = faceIn([0.6, 0.36, 0.22], [1, 1, 1]), cooled = (r) => r.list[2].why.some(([, text]) => text.includes('Orange lamps'));
assert.ok(cooled(lamp) && lamp.list[2].p.temp < -5, 'orange lamps are corrected');
assert.ok(!cooled(deep), 'deep skin is not mistaken for orange light');

// Landscape areas: scores become masks, each area changes alone, and only outdoor scenes are edited this way.
const N2 = 8, scores = new Float32Array(150 * N2 * N2);
for (let j = 0; j < N2 * N2; j++) scores[(j < 32 ? 2 : 4) * N2 * N2 + j] = 9; // sky above, trees below
const found = C.areaMasks(scores, N2);
assert.deepStrictEqual(Object.keys(found), ['sky', 'plants']);
assert.ok(found.sky.data[0] > 0.99 && found.sky.data[15] < 0.01 && Math.abs(found.sky.share - 0.5) < 0.01);
assert.deepStrictEqual(C.areaMasks(new Float32Array(150 * N2 * N2), N2), {}, 'a clueless model gives no areas');
const scenery = image((x, y) => (y < 20 ? [150, 175, 200] : [70, 80, 55])), areas = { sky: found.sky, plants: found.plants };
const bluer = C.render(scenery, W, H, P({ skyColour: 60, skyLight: -20 }), { areas });
assert.ok(bluer[2] - bluer[0] > 60 && bluer[0] < 140, 'the sky gets deeper');
assert.deepStrictEqual([...bluer.slice(-4)], [70, 80, 55, 255], 'the trees do not change with the sky');
assert.deepStrictEqual([...C.render(scenery, W, H, P({ sky: 50 }), { areas: { plants: found.plants } }).slice(0, 4)], [150, 175, 200, 255], 'no top gradient when no sky was found');
assert.strictEqual(C.render(image(() => [255, 255, 255]), W, H, P({ skyLight: -60 }), { areas })[0], 255, 'white clouds stay white');
const titles = (kind) => A.versions(scenery, W, H, { kind, areas }, null).list[2].why.map(([t]) => t);
assert.ok(titles('landscape').includes('Deepened the sky') && titles('landscape').includes('Freshened the plants'));
assert.ok(titles('vehicle').includes('Deepened the sky'), 'a car under a clear sky gets a sky edit');
const tower = image((x, y) => (y < 20 ? [130, 165, 195] : (x + y) % 2 ? [90, 90, 90] : [130, 130, 130]));
const lightOf = (px, kind) => A.measure(px, W, H, { kind, areas }).light, rocks = image((x, y) => (y < 20 ? [130, 165, 195] : (x + y) % 2 ? [150, 90, 60] : [180, 120, 85]));
assert.ok(A.lightColour(tower, W, H).bg > 0.05 && Math.abs(lightOf(tower, 'city').bg) < 0.01, 'a blue sky is not blue light');
assert.deepStrictEqual(lightOf(rocks, 'landscape'), A.lightColour(rocks, W, H), 'red rocks are not orange light');
assert.strictEqual(A.measure(tower, W, H, { kind: 'product', areas }).kind, 'other', 'a mast against the sky is not a product');
assert.ok(!titles('interior').some((t) => /sky|plants/.test(t)), 'areas are not trusted indoors');

assert.deepStrictEqual([...A.greyLight(Uint8ClampedArray.from([200, 100, 60, 255]))], [120, 120, 120, 255], 'a colour cast is taken out for the second look');

// Photo details: kept, turned upright, new size, place removed unless asked for, thumbnail dropped.
const X = require('./exif.js');
for (const le of [true, false]) {
  const t = new Uint8Array(300), v = new DataView(t.buffer), text = (at, q) => [...q].forEach((c, i) => { t[at + i] = c.charCodeAt(0); });
  const entry = (at, tag, type, count, value) => { v.setUint16(at, tag, le); v.setUint16(at + 2, type, le); v.setUint32(at + 4, count, le); if (type === 3) v.setUint16(at + 8, value, le); else v.setUint32(at + 8, value, le); };
  text(0, le ? 'II' : 'MM'); v.setUint16(2, 42, le); v.setUint32(4, 8, le);
  v.setUint16(8, 4, le); entry(10, 0x0110, 2, 8, 70); entry(22, 0x0112, 3, 1, 6); entry(34, 0x8769, 4, 1, 80); entry(46, 0x8825, 4, 1, 120); v.setUint32(58, 170, le);
  text(70, 'MyPhone\0');
  v.setUint16(80, 1, le); entry(82, 0xa002, 4, 1, 4000);
  v.setUint16(120, 1, le); entry(122, 2, 5, 3, 140); text(140, 'SECRETPLACE');
  v.setUint16(170, 2, le); entry(172, 0x0201, 4, 1, 220); entry(184, 0x0202, 4, 1, 50); text(220, 'THUMBNAIL');
  const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9]), saved = X.insert(jpg, t), kept = X.find(saved);
  assert.deepStrictEqual([...kept], [...t], 'details are found again');
  assert.deepStrictEqual([...saved.slice(-8)], [...jpg.slice(2)], 'the picture itself is untouched');
  const c = X.clean(kept, 800, 600, false), words = Buffer.from(c).toString('latin1'), out = new DataView(c.buffer);
  assert.ok(words.includes('MyPhone') && !words.includes('SECRET') && !words.includes('THUMB'));
  assert.strictEqual(out.getUint16(30, le), 1); assert.strictEqual(out.getUint32(90, le), 800); assert.strictEqual(out.getUint32(58, le), 0);
  assert.ok(Buffer.from(X.clean(kept, 800, 600, true)).toString('latin1').includes('SECRETPLACE'));
}
assert.strictEqual(X.find(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])), null);

// Masks people make: shapes, colours, joining.
{
  const px = image((x) => (x < 20 ? [200, 40, 40] : [60, 60, 160])), at = (m, x, y) => m.data[y * W + x];
  const circle = C.partMask(px, W, H, 'circle', { x: 20, y: 20 }, { x: 30, y: 20 }), line = C.partMask(px, W, H, 'line', { x: 0, y: 5 }, { x: 0, y: 35 }), red = C.partMask(px, W, H, 'colour', { x: 5, y: 5 });
  assert.ok(at(circle, 20, 20) === 1 && at(circle, 35, 20) === 0 && at(line, 9, 0) === 1 && at(line, 9, 39) === 0);
  assert.ok(at(red, 3, 30) > 0.95 && at(red, 30, 3) < 0.05, 'same colour is found anywhere');
  assert.ok(at(C.joinMask(red, circle, 'take'), 19, 20) < 0.01 && at(C.joinMask(red, circle, 'keep'), 3, 3) < 0.01 && at(C.joinMask(null, circle, 'add'), 20, 20) === 1);
  const own = { part1: red }, turned = C.render(px, W, H, { ...C.defaults(), part1Hue: 66 }, { own });
  assert.ok(turned[1] > turned[0] + 40, 'a red thing becomes green'); assert.deepStrictEqual([...turned.slice(-4)], [60, 60, 160, 255], 'the rest keeps its colour');
}
// Curve, black and white, glow, grain, look of another photo, warp.
{
  const flat = image(() => [100, 100, 100]), colour = image((x) => (x < 20 ? [200, 60, 60] : [60, 60, 200])), one = (px, p, extra) => C.render(px, W, H, P(p), extra);
  assert.ok(C.toneCurve(P({})).every((v, i) => Math.abs(v - i) < 0.01), 'an untouched curve changes nothing');
  assert.ok(C.toneCurve(P({ curve1: 100, curve3: -100 })).every((v, i, a) => !i || v >= a[i - 1] - 1e-3), 'a curve never folds back');
  assert.ok(one(flat, { curve1: 40 })[0] > 105 && one(flat, { curve4: -40 })[0] >= 99);
  const bw = one(colour, { bw: 100, bwRed: 80, bwBlue: -80 });
  assert.ok(bw[0] === bw[1] && bw[1] === bw[2] && bw[0] > bw[(W - 1) * 4] + 60, 'reds light, blues dark');
  const grain = one(flat, { grain: 50 }), mean = grain.reduce((a, v, i) => a + (i % 4 === 0 ? v : 0), 0) / (W * H);
  assert.ok(new Set(grain).size > 8 && Math.abs(mean - 100) < 2, 'grain does not change the brightness');
  assert.deepStrictEqual([...one(flat, { grain: 50 })], [...grain], 'grain stays still');
  assert.ok(one(image((x) => (x < 20 ? [230, 230, 230] : [100, 100, 100])), { glow: 60 })[21 * 4] > 105, 'light spills over');
  const from = C.lookOf(colour), warm = C.lookOf(image((x) => (x < 20 ? [220, 170, 90] : [120, 80, 40]))), like = C.lookOf(one(colour, { match: 100 }, { match: C.copyLook(from, warm) }));
  assert.ok(Math.abs(like.r - warm.r) < Math.abs(from.r - warm.r) / 2 && Math.abs(like.b - warm.b) < Math.abs(from.b - warm.b) / 2, 'colours move to the other photo');
  const lines = image((x) => (x % 8 < 4 ? [0, 0, 0] : [255, 255, 255]));
  assert.strictEqual(C.warp(lines, W, H, {}), lines);
  for (const how of [{ vertical: 60 }, { horizontal: -60 }, { bend: 80 }, { bend: -80 }]) { const o = C.warp(image(() => [9, 9, 9]), W, H, how); assert.ok(o.every((v, i) => v === (i % 4 === 3 ? 255 : 9)), 'no empty corners'); }
  const leaning = (o, y) => { let first = -1; for (let x = 0; x < W; x++) if (o[(y * W + x) * 4] > 128) { first = x; break; } return first; }, lean = C.warp(image((x) => (x < 10 ? [0, 0, 0] : [255, 255, 255])), W, H, { vertical: 60 });
  assert.notStrictEqual(leaning(lean, 2), leaning(lean, H - 3), 'walls change their slant');
}
// Even skin: patches go, fine texture and the shape of the face stay.
{
  const all = { w: 1, h: 1, data: new Float32Array([1]) }, none = { w: 1, h: 1, data: new Float32Array([0]) }, face = { width: 1, eyes: none, teeth: none, under: none, skin: all, spots: none }, l = (px, x) => px[(20 * W + x) * 4];
  const patches = image((x) => { const v = 150 + 8 * Math.sin(x * 0.8); return [v, v, v]; }), even = C.render(patches, W, H, P({ even: 100 }), { face }), swing = (px) => { const v = Array.from({ length: 24 }, (_, x) => l(px, x + 8)); return Math.max(...v) - Math.min(...v); };
  assert.ok(swing(even) < swing(patches) * 0.7);
  const shape = image((x) => [100 + x * 2, 100 + x * 2, 100 + x * 2]), kept = C.render(shape, W, H, P({ even: 100 }), { face });
  assert.ok(Math.abs(l(kept, 30) - l(kept, 10) - 40) < 4, 'light across the face stays');
  const spot = (x, y) => Math.hypot(x - 20, y - 20) < 2, oily = image((x, y) => (spot(x, y) ? [235, 225, 220] : [190, 140, 115])), lit = image((x) => (x < 20 ? [240, 190, 165] : [150, 105, 85]));
  assert.ok(l(C.render(oily, W, H, P({ shine: 100 }), { face: { ...face, width: 0.8 } }), 20) < 225, 'a pale shiny spot is calmed');
  assert.ok(Math.abs(l(C.render(lit, W, H, P({ shine: 100 }), { face: { ...face, width: 0.8 } }), 16) - 240) < 3, 'a face lit from one side stays lit');
}
// Lens fringes go, a purple flower stays. Red eyes go, brown eyes stay.
{
  const edge = image((x) => (x < 19 ? [250, 250, 250] : x < 21 ? [150, 60, 200] : [20, 20, 20])), i = (20 * W + 19) * 4, fixed = C.render(edge, W, H, P({ fringe: 100 }));
  assert.ok(Math.min(fixed[i], fixed[i + 2]) - fixed[i + 1] < 45);
  const flower = image(() => [150, 60, 200]);
  assert.deepStrictEqual([...C.render(flower, W, H, P({ fringe: 100 }))], [...flower]);
  const all = { w: 1, h: 1, data: new Float32Array([1]) }, none = { w: 1, h: 1, data: new Float32Array([0]) }, face = { eyes: all, teeth: none, under: none, skin: none, spots: none };
  assert.ok(C.render(image(() => [190, 40, 40]), W, H, P({ redEye: 100 }), { face })[0] < 60);
  assert.strictEqual(C.render(image(() => [110, 70, 45]), W, H, P({ redEye: 100 }), { face })[0], 110);
}
// Distance blur leaves the subject's distance sharp. A sky picture fills only the sky.
{
  const checks = image((x, y) => ((x + y) % 2 ? [40, 40, 40] : [200, 200, 200])), m = { w: 2, h: 1, data: new Float32Array([1, 0]) }, depth = { w: 2, h: 1, data: new Float32Array([1, 0]) };
  const o = C.render(checks, W, H, P({ backgroundBlur: 100 }), { mask: { w: 40, h: 1, data: Float32Array.from({ length: 40 }, (_, x) => (x < 10 ? 1 : 0)) }, depth: { w: 40, h: 1, data: Float32Array.from({ length: 40 }, (_, x) => (x < 20 ? 1 : 0)) } }), step = (x) => Math.abs(o[(20 * W + x) * 4] - o[(20 * W + x + 1) * 4]);
  assert.ok(step(4) === 160 && step(14) > 150 && step(36) < 80, 'only far things get soft');
  const lit = C.render(image((x) => (x < 20 ? [250, 250, 250] : [40, 40, 40])), W, H, P({ backgroundBlur: 100 }), { mask: { w: 40, h: 1, data: Float32Array.from({ length: 40 }, (_, x) => (x < 20 ? 1 : 0)) } });
  assert.ok(lit[(20 * W + 21) * 4] < 48, 'a bright subject leaves no halo');
  const photo = { w: 1, h: 1, data: Uint8ClampedArray.from([10, 20, 220, 255]) }, n = C.render(image(() => [180, 180, 180]), W, H, P({ newSky: 100, skyMatch: 0 }), { areas: { sky: { w: 1, h: 40, data: Float32Array.from({ length: 40 }, (_, y) => (y < 10 ? 1 : 0)) } }, skyPhoto: photo });
  assert.deepStrictEqual([...n.slice(0, 3), ...n.slice(-4, -1)], [10, 20, 220, 180, 180, 180]);
  // A new background takes on the subject's light when asked, and the subject itself never changes.
  const half = { w: 40, h: 1, data: Float32Array.from({ length: 40 }, (_, x) => (x < 20 ? 1 : 0)) }, swap = (backMatch) => C.backdrop(image(() => [90, 60, 40]), W, H, half, { back: 'picture', backMatch, backSoft: 40 }, photo);
  assert.deepStrictEqual([...swap(0).slice(-4, -1)], [10, 20, 220]);
  assert.ok(swap(100)[(W - 1) * 4 + 2] < 100, 'a cold background gets warmer behind a warm subject');
  assert.deepStrictEqual([...swap(100).slice(0, 3)], [90, 60, 40]);
}

// Old photos: colour is added without touching the light, scratches are found, texture is not.
{
  const grey = ramp(10, 245), light = C.toLight(grey), ab = new Float32Array(2 * 4 * 4).fill(20), out = grey.slice();
  C.addColour(out, W, H, ab, 4);
  assert.ok(C.toLight(out).every((v, i) => Math.abs(v - light[i]) < 0.03 || light[i] < 0.12 || light[i] > 0.9), 'same light, new colour'); assert.ok(out[W * H * 2] > out[W * H * 2 + 1] + 15);
  assert.ok(C.colourless(grey) && C.colourless(ramp(20, 200, [1.1, 1, 0.8])) && !C.colourless(mixed));
  const S = 200, photo = (f) => { const px = new Uint8ClampedArray(S * S * 4).fill(255); for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i += 4) px[i] = px[i + 1] = px[i + 2] = f(x, y); return px; };
  const scratched = C.marks(photo((x, y) => (Math.abs(x - 60 - y * 0.1) < 0.8 ? 235 : Math.hypot(x - 150, y - 150) < 1.8 ? 20 : 110 + 20 * Math.sin(x / 30))), S, S).spots;
  assert.ok(scratched[100 * S + 70] && scratched[150 * S + 150] && !scratched[50 * S + 150], 'a scratch and a speck');
  assert.ok(C.marks(photo((x, y) => ((x + (y >> 3)) % 5 < 2 ? 200 : 60)), S, S).spots.reduce((a, b) => a + b, 0) < S, 'stripes of a shirt are no scratches');
  const print = (seed) => C.fingerprint(Uint8ClampedArray.from({ length: 1024 }, (_, i) => 128 + 100 * Math.sin(i * seed))), one = print(0.37), two = print(0.91);
  assert.deepStrictEqual(C.nearCopies([{ print: one, soft: 0.5, shut: 0 }, { print: one, soft: 0.1, shut: 0 }, { print: one, soft: 0.05, shut: 0.9 }, { print: two, soft: 0.9, shut: 0 }]), [1, -1, 1, -1]);
}

// Joining photos: the largest box without empty corners.
import('./merge.js').then(({ largest }) => { const full = Uint8Array.from({ length: 100 * 60 }, (_, j) => +(j % 100 >= 10 && j >= 500 && !(j % 100 > 80 && j < 3000))); const [x, y, w, h] = largest(full, 100, 60); assert.deepStrictEqual([x, y, w, h], [10, 5, 71, 55]); });

console.log('all checks passed, fill error', (error / n).toFixed(0));
