// The AI side: finds the subject, objects, faces and kind of scene, and fills in removed areas.
// Everything runs in the browser. Models are downloaded once and kept; the photo is never uploaded.
const TASKS = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const HUB = 'https://huggingface.co/', PIPE = HUB + 'litert-community/MediaPipe-';
const FILES = {
  detector: PIPE + 'ObjectDetector-EfficientDet-Lite0/resolve/main/efficientdet_lite0_float32.tflite',
  segmenter: PIPE + 'ImageSegmenter-DeepLab-V3/resolve/main/deeplab_v3.tflite',
  faces: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  scene: HUB + 'rub-1/TinyCLIP-ViT-8M-16-image-encoder-ONNX/resolve/2cf4bbbf7a1e30e05f54b2cf1d5e4340bd1bb73d/onnx/vision_model_quantized.onnx',
  areas: HUB + 'srom5/pp-mobileseg-base-ade20k-onnx/resolve/3d2263fef56e6e9ad46292c76df5bde354ff9261/pp-mobileseg-base.onnx',
  person: HUB + 'Xenova/modnet/resolve/main/onnx/model_quantized.onnx',
  selectImage: HUB + 'Xenova/slimsam-77-uniform/resolve/5850ab45f587c112167512ffef949107115e26a0/onnx/vision_encoder_quantized.onnx',
  selectPoint: HUB + 'Xenova/slimsam-77-uniform/resolve/5850ab45f587c112167512ffef949107115e26a0/onnx/prompt_encoder_mask_decoder_quantized.onnx',
  depth: HUB + 'onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx',
  people: PIPE + 'ImageSegmenter-Selfie-Multiclass/resolve/c7b7e9e0f1e73c10a12114379077b5257e60c25c/selfie_multiclass_256x256.tflite',
  improve: HUB + 'techycoder/realesrgan-general-x4v3/resolve/ec6f6298b4a0c6d9afcc01dca1aee8c1873f0e07/realesr-general-x4v3-dn50.onnx',
  colour: HUB + 'edgetools/ddcolor/resolve/4755ae9f1f7a35a9e7693b96c2a88f3432cb6ab0/ddcolor-tiny-fp16.onnx',
  eraser: HUB + 'othytenk/lama-int4-int8/resolve/main/lama_int4_int8_r4.onnx',
};

// Load each thing once; a failed load can be tried again later.
const loaded = {};
const once = (key, make) => (loaded[key] ??= make().catch((error) => { delete loaded[key]; throw error; }));

async function download(url) {
  const store = await globalThis.caches?.open('photo-coach-models').catch(() => null);
  let reply = await store?.match(url);
  if (!reply) {
    reply = await fetch(url);
    if (!reply.ok) throw new Error(`${url} answered ${reply.status}`);
    await store?.put(url, reply.clone()).catch(() => {}); // a full disk only means downloading again next time
  }
  return new Uint8Array(await reply.arrayBuffer());
}

const vision = () => once('vision', async () => {
  const lib = await import(TASKS + '/vision_bundle.mjs');
  return { lib, files: await lib.FilesetResolver.forVisionTasks(TASKS + '/wasm') };
});
const task = (key, type, options) => once(key, async () => {
  const [{ lib, files }, modelAssetBuffer] = await Promise.all([vision(), download(FILES[key])]);
  return lib[type].createFromOptions(files, { baseOptions: { modelAssetBuffer }, runningMode: 'IMAGE', ...options });
});
// The version that can use the graphics card is twice as big, so it is only loaded for the eraser, which needs it.
const runtime = (kind = 'wasm') => once('runtime-' + kind, async () => {
  const ort = await import(`${ORT}ort.${kind}.min.mjs`);
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(8, navigator.hardwareConcurrency >> 1 || 1) : 1; // sw.js makes more than one possible
  if (kind === 'wasm') ort.env.wasm.proxy = true; // work in the background, so the page does not freeze
  return ort;
});
const session = (key, options, kind) => once(key, async () => {
  const [ort, file] = await Promise.all([runtime(kind), download(FILES[key])]);
  return ort.InferenceSession.create(file, options);
});

function draw(source, w, h, crop = [0, 0, source.width, source.height]) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, ...crop, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}
function tensor(ort, px, w, h, mean, std) {
  const data = new Float32Array(3 * w * h);
  for (let j = 0; j < w * h; j++) for (let c = 0; c < 3; c++) data[c * w * h + j] = (px[j * 4 + c] / 255 - mean[c]) / std[c];
  return new ort.Tensor('float32', data, [1, 3, h, w]);
}

async function findObjects(canvas) {
  const detector = await task('detector', 'ObjectDetector', { scoreThreshold: 0.35, maxResults: 10 });
  return detector.detect(canvas).detections.map(({ boundingBox: b, categories: [c] }) => ({
    label: c.categoryName, score: c.score,
    x: b.originX / canvas.width, y: b.originY / canvas.height, w: b.width / canvas.width, h: b.height / canvas.height,
  }));
}

async function findSubject(canvas) {
  const segmenter = await task('segmenter', 'ImageSegmenter', { outputCategoryMask: true, outputConfidenceMasks: false });
  let mask;
  segmenter.segment(canvas, (result) => {
    const m = result.categoryMask, background = Math.max(0, segmenter.getLabels().indexOf('background'));
    mask = { w: m.width, h: m.height, data: Float32Array.from(m.getAsUint8Array(), (v) => (v === background ? 0 : 1)) };
  });
  return mask;
}

// Similarity of the photo to each scene description. scenes.json holds the descriptions, already turned into vectors.
async function sceneScores(canvas) {
  const [ort, model, scenes] = await Promise.all([runtime(), session('scene'), once('scenes', async () => (await fetch('scenes.json')).json())]);
  const side = Math.min(canvas.width, canvas.height), crop = [(canvas.width - side) / 2, (canvas.height - side) / 2, side, side];
  const px = draw(canvas, 224, 224, crop), look = async (pixels) => {
    const input = tensor(ort, pixels, 224, 224, [0.48145466, 0.4578275, 0.40821073], [0.26862954, 0.26130258, 0.27577711]);
    const { image_embeds } = await model.run({ pixel_values: input }), v = image_embeds.data, n = Math.hypot(...v);
    return Object.fromEntries(Object.entries(scenes).map(([k, words]) => [k, words.reduce((a, x, i) => a + (x * v[i]) / n, 0)]));
  };
  const first = await look(px);
  // An orange colour cast looks like a sunset. A real sunset still looks like one when the cast is taken out.
  return first.sunset === Math.max(...Object.values(first)) ? look(globalThis.Autopilot.greyLight(px)) : first;
}

// Soft masks of sky, plants, water, ground, mountains and buildings. Coach.areaMasks turns the model's scores into masks.
export async function landscapeAreas(canvas) {
  const [ort, model] = await Promise.all([runtime(), session('areas')]), n = 512;
  const out = await model.run({ [model.inputNames[0]]: tensor(ort, draw(canvas, n, n), n, n, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) });
  return globalThis.Coach.areaMasks(out[model.outputNames[0]].data, n);
}

// A finer cut-out of people, including hair.
export async function personMask(canvas) {
  const [ort, model] = await Promise.all([runtime(), session('person')]);
  const k = 512 / Math.min(canvas.width, canvas.height), w = Math.round((canvas.width * k) / 32) * 32, h = Math.round((canvas.height * k) / 32) * 32;
  const out = await model.run({ [model.inputNames[0]]: tensor(ort, draw(canvas, w, h), w, h, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]) });
  return { w, h, data: Float32Array.from(out[model.outputNames[0]].data) };
}

// Tap to select. Looking at the photo takes some seconds and is done once; every tap after that is quick.
let looked = {};
async function lookToSelect(canvas) {
  if (looked.canvas !== canvas) looked = { canvas, result: (async () => {
    const [ort, model] = await Promise.all([runtime(), session('selectImage')]), n = 1024, k = n / Math.max(canvas.width, canvas.height), w = Math.round(canvas.width * k), h = Math.round(canvas.height * k);
    const px = draw(canvas, w, h), data = new Float32Array(3 * n * n), mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) data[c * n * n + y * n + x] = (px[(y * w + x) * 4 + c] / 255 - mean[c]) / std[c];
    const out = await model.run({ pixel_values: new ort.Tensor('float32', data, [1, 3, n, n]) });
    return { w, h, maps: Object.fromEntries(Object.entries(out).map(([key, t]) => [key, { data: t.data, dims: t.dims }])) };
  })().catch((error) => { looked = {}; throw error; }) };
  return looked.result;
}
// points = [x, y] pairs from 0 to 1, all on the same thing. Up to three answers for one tap (a wheel, or the whole car), small to large. `best` is the largest one the model believes in: people who tap a car mean the car, not its bumper.
export async function selectAt(canvas, ...points) {
  const [ort, model, { w, h, maps }] = await Promise.all([runtime(), session('selectPoint'), lookToSelect(canvas)]);
  const given = Object.fromEntries(Object.entries(maps).map(([key, t]) => [key, new ort.Tensor('float32', t.data.slice(), t.dims)])); // copies, because running hands the data over
  const { iou_scores: trust, pred_masks: masks } = await model.run({ ...given, input_points: new ort.Tensor('float32', points.flatMap(([u, v]) => [u * w, v * h]), [1, 1, points.length, 2]), input_labels: new ort.Tensor('int64', points.map(() => 1n), [1, 1, points.length]) });
  const n = masks.dims.at(-1), mw = Math.round((n * w) / 1024), mh = Math.round((n * h) / 1024);
  const all = [0, 1, 2].map((i) => {
    const data = new Float32Array(mw * mh);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) data[y * mw + x] = 1 / (1 + Math.exp(-masks.data[(i * n + y) * n + x]));
    return { w: mw, h: mh, data, trust: trust.data[i], share: data.reduce((a, b) => a + b, 0) / data.length };
  }).sort((a, b) => a.share - b.share);
  const sure = all.findLastIndex((m) => m.trust > 0.6);
  return { all, best: sure < 0 ? all.reduce((b, m, i) => (m.trust > all[b].trust ? i : b), 0) : sure };
}

// How near everything is: 1 = nearest, 0 = farthest.
export async function distances(canvas) {
  const [ort, model] = await Promise.all([runtime(), session('depth')]), k = 392 / Math.min(canvas.width, canvas.height), w = Math.round((canvas.width * k) / 14) * 14, h = Math.round((canvas.height * k) / 14) * 14;
  const { predicted_depth: out } = await model.run({ pixel_values: tensor(ort, draw(canvas, w, h), w, h, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) });
  let lo = Infinity, hi = -Infinity;
  for (const v of out.data) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return { w: out.dims.at(-1), h: out.dims.at(-2), data: Float32Array.from(out.data, (v) => (v - lo) / (hi - lo || 1)) };
}

// Hair, skin and clothes of the people in the photo.
export async function peopleParts(canvas) {
  const segmenter = await task('people', 'ImageSegmenter', { outputCategoryMask: false, outputConfidenceMasks: true }), out = {};
  segmenter.segment(canvas, ({ confidenceMasks: m }) => {
    const take = (...ids) => { const parts = ids.map((i) => m[i].getAsFloat32Array()); return { w: m[0].width, h: m[0].height, data: Float32Array.from(parts[0], (_, j) => Math.min(1, parts.reduce((a, q) => a + q[j], 0))) }; };
    Object.assign(out, { hair: take(1), skin: take(2, 3), clothes: take(4) });
  });
  for (const key of Object.keys(out)) if (out[key].data.reduce((a, b) => a + b, 0) / out[key].data.length < 0.005) delete out[key];
  return out;
}

// Landmark numbers in MediaPipe's 478-point face map.
const POINTS = {
  oval: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
  eyes: [[33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]],
  brows: [[70, 63, 105, 66, 107, 55, 65, 52, 53, 46], [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]],
  lips: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185],
  mouth: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191],
  under: [[25, 110, 24, 23, 22, 26, 112, 233, 232, 231, 230, 229, 228, 31], [255, 339, 254, 253, 252, 256, 341, 453, 452, 451, 450, 449, 448, 261]],
};

// Soft maps of skin, eyes, teeth and under-eyes for every face big enough to retouch.
async function findFaces(canvas) {
  const finder = await task('faces', 'FaceLandmarker', { numFaces: 8, outputFaceBlendshapes: true }), { width: w, height: h } = canvas;
  const faces = finder.detect(canvas).faceLandmarks.map((p) => ({ p, width: Math.hypot((p[454].x - p[234].x) * w, (p[454].y - p[234].y) * h) / w })).filter((f) => f.width > 0.05);
  if (!faces.length) return null;
  const map = (fill) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), ctx = c.getContext('2d', { willReadFrequently: true });
    for (const { p, width } of faces) {
      const shape = (points, feather, cut, grow = 0) => {
        ctx.globalCompositeOperation = cut ? 'destination-out' : 'source-over';
        ctx.filter = `blur(${Math.max(0.5, feather * width * w)}px)`;
        ctx.beginPath();
        for (const i of points) ctx.lineTo(p[i].x * w, p[i].y * h);
        ctx.closePath(); ctx.fill();
        if (grow) { ctx.lineWidth = grow * width * w; ctx.lineJoin = 'round'; ctx.stroke(); }
      };
      fill(shape, p, width);
    }
    const px = ctx.getImageData(0, 0, w, h).data;
    return { w, h, data: Float32Array.from({ length: w * h }, (_, i) => px[i * 4 + 3] / 255) };
  };
  return {
    width: faces.reduce((a, f) => a + f.width, 0) / faces.length,
    boxes: faces.map(({ p }) => { const x = p.map((q) => q.x), y = p.map((q) => q.y); return { x: Math.min(...x), y: Math.min(...y), w: Math.max(...x) - Math.min(...x), h: Math.max(...y) - Math.min(...y) }; }),
    skin: map((shape) => { shape(POINTS.oval, 0.02); for (const part of [...POINTS.eyes, ...POINTS.brows, POINTS.lips]) shape(part, 0.012, true, 0.05); }),
    lips: map((shape) => { shape(POINTS.lips, 0.012); shape(POINTS.mouth, 0.006, true); }),
    eyes: map((shape) => POINTS.eyes.forEach((e) => shape(e, 0.006))),
    under: map((shape) => POINTS.under.forEach((e) => shape(e, 0.02))),
    // Only when the mouth is open enough to show teeth.
    teeth: map((shape, p, width) => { if (Math.hypot((p[13].x - p[14].x) * w, (p[13].y - p[14].y) * h) > 0.035 * width * w) shape(POINTS.mouth, 0.006); }),
  };
}

// Look at the photo in every way at once. A part that fails is simply missing; `failed` says which.
export async function analyze(canvas) {
  const parts = { objects: findObjects, mask: findSubject, face: findFaces, scores: sceneScores }, failed = [];
  const found = Object.fromEntries(await Promise.all(Object.entries(parts).map(async ([key, look]) => {
    try { return [key, await look(canvas)]; } catch (error) { console.error(key, error); failed.push(key); return [key, undefined]; }
  })));
  return { ...found, objects: found.objects ?? [], failed };
}

// Several photos into one. photos = pictures as openPhoto gives them. Returns { photo, kind, used }, or null when they do not fit together.
export async function joinPhotos(photos, progress = () => {}) {
  const most = photos.length > 4 ? 2000 : 2800; // shortcut: smaller than the originals, because a phone's memory would not be enough otherwise
  const sent = photos.map((p) => { const k = Math.min(1, most / Math.max(p.width, p.height)), c = new OffscreenCanvas(Math.round(p.width * k), Math.round(p.height * k)), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(p, 0, 0, c.width, c.height); return x.getImageData(0, 0, c.width, c.height); });
  const worker = new Worker('merge.js', { type: 'module' });
  try {
    return await new Promise((done, fail) => {
      worker.onmessage = ({ data }) => { if (data.error) fail(new Error(data.error)); else if ('part' in data) progress(data.part); else done(data.done); };
      worker.onerror = (e) => fail(new Error(e.message || 'The part that joins photos did not load.'));
      worker.postMessage(sent, sent.map((x) => x.data.buffer));
    });
  } finally { worker.terminate(); }
}

export const RAW = /\.(dng|cr2|cr3|crw|nef|nrw|arw|srf|sr2|raf|orf|rw2|pef|srw|3fr|iiq)$/i;
async function openRaw(bytes) {
  if (!globalThis.crossOriginIsolated) throw new Error('Reload the page once, then this RAW photo can be opened.'); // sw.js is needed for LibRaw's helpers
  const worker = new Worker('raw.js', { type: 'module' });
  try {
    const { width, height, px, error } = await new Promise((done, fail) => { worker.onmessage = (e) => done(e.data); worker.onerror = (e) => fail(new Error(e.message || 'The RAW opener did not load.')); worker.postMessage(bytes); });
    if (error) throw new Error(error);
    return createImageBitmap(new ImageData(px, width, height));
  } finally { worker.terminate(); }
}
// Open a photo. iPhone photos (HEIC) and RAW files are decoded here, because browsers cannot do it.
export async function openPhoto(file, bytes) {
  if (RAW.test(file.name ?? '')) return openRaw(bytes);
  try { return await createImageBitmap(file); } catch (error) {
    if (!globalThis.Exif.isHeic(bytes)) throw error;
    const { default: start } = await import('https://cdn.jsdelivr.net/npm/libheif-js@1.19.8/libheif-wasm/libheif-bundle.mjs');
    const [image] = new (await start()).HeifDecoder().decode(bytes);
    if (!image) throw error;
    const picture = new ImageData(image.get_width(), image.get_height());
    await new Promise((done, fail) => image.display(picture, (ok) => (ok ? done() : fail(error))));
    return createImageBitmap(picture);
  }
}

// Redraw a photo without grain and with crisper detail, `scale` times larger. Works in small squares that overlap, so no seams show.
export async function improve(photo, scale, progress) {
  const kind = (await navigator.gpu?.requestAdapter()) ? 'webgpu' : 'wasm'; // a graphics card is about twice as fast
  const [ort, model] = await Promise.all([runtime(kind), session('improve', { executionProviders: [kind] }, kind)]), size = 224, edge = 12, step = size - 2 * edge, { width: w, height: h } = photo;
  const out = Object.assign(document.createElement('canvas'), { width: w * scale, height: h * scale }), ctx = out.getContext('2d'), cols = Math.ceil(w / step), rows = Math.ceil(h / step);
  ctx.imageSmoothingQuality = 'high';
  const tile = Object.assign(document.createElement('canvas'), { width: size * 4, height: size * 4 }), tileCtx = tile.getContext('2d');
  const source = Object.assign(document.createElement('canvas'), { width: size, height: size }), sourceCtx = source.getContext('2d', { willReadFrequently: true });
  sourceCtx.drawImage(photo, 0, 0, size, size); // something to stand on beyond the edge of a tiny photo
  for (let n = 0; n < cols * rows; n++) {
    if (await progress(n / (cols * rows)) === false) return null;
    const x = (n % cols) * step, y = Math.floor(n / cols) * step;
    const sx = Math.max(0, Math.min(x - edge, w - size)), sy = Math.max(0, Math.min(y - edge, h - size));
    sourceCtx.drawImage(photo, sx, sy, Math.min(size, w), Math.min(size, h), 0, 0, Math.min(size, w), Math.min(size, h));
    const { output } = await model.run({ input: tensor(ort, sourceCtx.getImageData(0, 0, size, size).data, size, size, [0, 0, 0], [1, 1, 1]) }), v = await output.getData(), N = size * 4, px = new ImageData(N, N);
    for (let j = 0; j < N * N; j++) { for (let c = 0; c < 3; c++) px.data[j * 4 + c] = v[c * N * N + j] * 255; px.data[j * 4 + 3] = 255; }
    tileCtx.putImageData(px, 0, 0);
    const cw = Math.min(step, w - x), ch = Math.min(step, h - y);
    ctx.drawImage(tile, (x - sx) * 4, (y - sy) * 4, cw * 4, ch * 4, x * scale, y * scale, cw * scale, ch * scale);
  }
  // A little of the original keeps natural texture, so the result does not look painted.
  ctx.globalAlpha = 0.15;
  ctx.drawImage(photo, 0, 0, out.width, out.height);
  return out;
}

// Give a black-and-white photo colours. The AI only guesses colours, at 512 by 512; every bit of light and detail stays the photo's own.
export async function colourIn(photo) {
  const [ort, model] = await Promise.all([runtime(), session('colour')]), n = 512, small = globalThis.Coach.toLight(draw(photo, n, n)), input = new Float32Array(3 * n * n);
  for (let c = 0; c < 3; c++) input.set(small, c * n * n);
  const out = await model.run({ [model.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, n, n]) }), { width: w, height: h } = photo;
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), px = new ImageData(draw(photo, w, h), w, h);
  globalThis.Coach.addColour(px.data, w, h, out[model.outputNames[0]].data, n);
  c.getContext('2d', { willReadFrequently: true }).putImageData(px, 0, 0);
  return c;
}

// How a photo compares with others of the same moment: { print: what is where, soft: 0 sharp to 1 blurred, shut: 0 eyes open to 1 closed }.
export async function glance(canvas) {
  const px = draw(canvas, canvas.width, canvas.height), print = globalThis.Coach.fingerprint(draw(canvas, 16, 16));
  const finder = await task('faces', 'FaceLandmarker', { numFaces: 8, outputFaceBlendshapes: true }).catch(() => null);
  const eyes = (finder?.detect(canvas).faceBlendshapes ?? []).map((f) => { const all = Object.fromEntries(f.categories.map((c) => [c.categoryName, c.score])); return Math.min(all.eyeBlinkLeft ?? 0, all.eyeBlinkRight ?? 0); }); // both, or it is a wink
  return { print, soft: globalThis.Coach.softness(px, canvas.width, canvas.height), shut: Math.max(0, ...eyes) };
}

// Fill the hole in a square picture. Both canvases are 512 by 512; any painted pixel in `holes` counts.
export async function erase(picture, holes) {
  const [ort, model] = await Promise.all([runtime('webgpu'), session('eraser', { executionProviders: navigator.gpu ? ['webgpu', 'wasm'] : ['wasm'], extra: { session: { disable_quant_qdq: '1' } } }, 'webgpu')]);
  const n = 512, painted = draw(holes, n, n), mask = Float32Array.from({ length: n * n }, (_, i) => (painted[i * 4 + 3] > 0 ? 1 : 0));
  const { output } = await model.run({ image: tensor(ort, draw(picture, n, n), n, n, [0, 0, 0], [1, 1, 1]), mask: new ort.Tensor('float32', mask, [1, 1, n, n]) });
  const v = await output.getData(), out = new ImageData(n, n);
  for (let i = 0; i < n * n; i++) { for (let c = 0; c < 3; c++) out.data[i * 4 + c] = v[c * n * n + i]; out.data[i * 4 + 3] = 255; }
  return out;
}
