# Photo Coach

Drop a photo in. It gets edited for you, start to finish, and tells you when it is done. Free, open source, no account. Your photo never leaves your computer.

![Four photos before and after. The app made every edit itself.](examples.jpg)

Every edit above was made by the app alone. Photo sources are listed under Credits.

## Try it

**[Open Photo Coach in your browser](https://abduljabbarmahar.github.io/photo-coach/)**. Nothing to install. Use Chrome or Edge.

## What it does

- Recognises the kind of photo (portrait, food, sunset, night and more) and edits it to suit.
- Fixes colour, brightness, contrast, haze and grain by measuring the photo.
- Finds sky, plants, water, ground, mountains and buildings in outdoor photos and edits each on its own.
- Opens iPhone photos (HEIC) and RAW files from cameras (DNG, CR2, CR3, NEF, ARW and more). Keeps the date and camera details when you save. The place is only kept if you tick a box.
- Retouches faces gently: skin, eyes, teeth, under-eye shadows, red spots. Moles and scars stay. Face shape is never changed.
- Makes several versions, checks each for over-editing, and picks one.
- Lists every step with the reason. Untick a step to undo it.
- Says so when a photo cannot be saved, for example when it is out of focus.
- Removes things or people you paint over.
- Changes one part only: tap a thing, paint, or pick by colour, brightness or distance. Finds hair, skin and clothes by itself.
- Removes or replaces the background, and puts in a sky from another picture.
- Redraws grainy or small photos with AI, up to twice as large.
- Copies the look of another photo, and saves your own looks.
- Repairs scratches and dust on old photos, and gives black and white photos colour.
- Joins 2 to 8 photos: side by side into one wide photo, darker and brighter ones into one with good light, near and far focus into one that is sharp.
- Edits many photos at once: choose several and each one is downloaded. Of photos that are nearly the same, it picks the sharpest one with open eyes.
- Remembers your last photo in the browser, so you can continue later. Works without internet after the first visit, and can be installed like an app.
- Sliders, curve, colour mixer, black and white mixer, leaning walls, crop, text, glow and film grain are there if you want them.

[GUIDE.md](GUIDE.md) holds the editing research behind it, with sources, test results and limits.

## Run it on your own computer

Download it with the green **Code** button, then **Download ZIP**, and unzip it.

On Windows, double-click `start.bat`. It needs [Python](https://www.python.org/downloads/).

Anywhere else, run a small web server in this folder (browsers block AI models on double-clicked files):

```
python -m http.server 5288 --bind 127.0.0.1
```

Then open http://127.0.0.1:5288 in Chrome or Edge.

The first photo downloads 60 to 100 MB of AI models, and some tools download more when you first use them: colour for old photos 135 MB, removing things 65 MB, distance 27 MB, hair and clothes 16 MB, tap to select 14 MB, grain and enlarging 5 MB, joining photos 3 MB, RAW files 1.4 MB. They are kept in the browser, and what was downloaded works without internet.

## Limits

- It can be too careful with dark photos, and it can call an edit finished when the original was better. Compare before you save.
- It can mistake the kind of photo, and a strong orange tint can pass for a sunset. Untick a step or pick another version.
- Colour for black and white photos is a guess. Scratches over hair or flowers have to be painted over.
- It cannot bring back detail from a blurred photo.
- Removing grain from a large photo takes minutes, and very small faces can come out wrong. Look at them afterwards.
- A new sky or background is matched to your photo's light, but only partly, so pick one that suits it. A new sky replaces your real clouds; there is a button to bring those out instead.
- Tested in Chrome-based browsers only, not in Firefox or Safari.

## Files

- `autopilot.js` decides what a photo needs
- `coach.js` measures and edits pixels
- `expert.js`, `expert.bin` colour learned from a professional retoucher
- `ai.js`, `scenes.json` the AI models
- `exif.js` keeps the photo details, `worker.js` saves big photos without freezing the page
- `raw.js` opens RAW files, `merge.js` joins photos
- `sw.js`, `manifest.webmanifest` make it work without internet and faster
- `fill.js` removal without AI, used as a backup
- `test.js` run with `node test.js`

## Credits

- [Image-Adaptive 3D LUT](https://github.com/HuiZeng/Image-Adaptive-3DLUT), Apache-2.0. `expert.bin` is its sRGB model, converted to plain numbers.
- [LaMa](https://huggingface.co/othytenk/lama-int4-int8), Apache-2.0
- [TinyCLIP](https://huggingface.co/rub-1/TinyCLIP-ViT-8M-16-image-encoder-ONNX), MIT
- [PP-MobileSeg](https://huggingface.co/srom5/pp-mobileseg-base-ade20k-onnx), Apache-2.0
- [SlimSAM](https://huggingface.co/Xenova/slimsam-77-uniform), Apache-2.0
- [Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small), Apache-2.0
- [Real-ESRGAN general x4v3](https://huggingface.co/techycoder/realesrgan-general-x4v3), BSD-3-Clause
- [libheif-js](https://github.com/catdad-experiments/libheif-js), LGPL-3.0, loaded from its own site only for iPhone photos
- [LibRaw](https://www.libraw.org) through [libraw-wasm](https://github.com/ybouane/LibRaw-Wasm), LGPL-2.1 or CDDL-1.0, loaded from its own site only for RAW files
- [DDColor](https://huggingface.co/edgetools/ddcolor), Apache-2.0
- [OpenCV](https://opencv.org) through [opencv-js](https://github.com/TechStark/opencv-js), Apache-2.0. The way photos are joined follows [PhotoCraft](https://github.com/storytold/photocraft)'s description of the published methods.
- [MODNet](https://huggingface.co/Xenova/modnet), Apache-2.0
- [MediaPipe](https://github.com/google-ai-edge/mediapipe), Apache-2.0
- [ONNX Runtime](https://github.com/microsoft/onnxruntime), MIT
- Example photos, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/), cropped and edited by Photo Coach: ["The Mild Enthusiast (L)"](https://www.flickr.com/photos/djkeino/6966986463) by Kazuhiro Keino, [untitled dog](https://www.flickr.com/photos/cambalache/2526291303) by Iván Santiesteban, [IMG_2161](https://www.flickr.com/photos/23522410@N08/3469217709) by missvancamp, [Cessna 150 lands at Santa Barbara](https://www.flickr.com/photos/n28307/13926951257) by Glenn Beltz

## License

MIT, except `expert.bin`, which is Apache-2.0 (see [LICENSE-APACHE.txt](LICENSE-APACHE.txt)), and the example photos.
