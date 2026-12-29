// Turns a camera RAW file into a picture, in the background. LibRaw is loaded from its own package the first time.
import start from 'https://cdn.jsdelivr.net/npm/libraw-wasm@1.6.0/dist/libraw.js';
onmessage = async ({ data }) => {
  try {
    // LibRaw starts helpers of its own, and a browser only starts those from a file of this site.
    const { LibRaw } = await start({ mainScriptUrlOrBlob: new Blob(["import 'https://cdn.jsdelivr.net/npm/libraw-wasm@1.6.0/dist/libraw.js'"], { type: 'text/javascript' }) }), raw = new LibRaw();
    raw.open(data, { useCameraWb: true, highlight: 2, autoBrightThr: 0.003 }); // the camera's white, and as much of the bright parts as there is
    const { width, height, data: rgb } = raw.imageData(), px = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) { px[j] = rgb[i]; px[j + 1] = rgb[i + 1]; px[j + 2] = rgb[i + 2]; }
    postMessage({ width, height, px }, [px.buffer]);
  } catch (error) { postMessage({ error: String(error?.message ?? error) }); }
};
