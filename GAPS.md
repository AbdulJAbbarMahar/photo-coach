# What Photo Coach is missing

Checked on 2026-12-29 against the tools in Lightroom and Photoshop and what retouching guides teach.
The tool lists came from search summaries of Adobe's help pages and retouching sites, plus general knowledge, so a rare tool may be missing.
**Tested** means it was tried in the app. **Code** means the code was read and the tool is not there.

**Done on 2026-12-29:** 1 to 17, 19 to 21, 25, 26, 28 to 35 and 37. **Done on 2026-12-30:** 22, 23, 24 and 36. They stay in the tables to show what was wrong.

**Still missing:**

- 18, sharpening shaken photos: the free model found is 272 MB, too big for a web page.
- 27, stray hairs and glare on glasses: paint over them with the eraser.
- Scratches that run over hair, flowers or other busy parts are not found. Paint over them. Red eye was only tested on made-up pictures.
- Colour for black and white photos is a guess: skies, grass and skin are good, clothes can be wrong.
- Joined photos are at most 12 megapixels. Things that moved between the photos can show twice.
- It is still careful with dark photos.
- Not tested on a real phone, in Safari or in Firefox.

## Ideas from other projects

Looked at on 2026-12-30.

| Project | Licence | Taken over | Left out |
| --- | --- | --- | --- |
| [PhotoCraft](https://github.com/storytold/photocraft) | MIT or Apache 2.0 | Joining photos: the same published methods, written new with OpenCV | Layers, brushes, vectors, Photoshop files: tools for people who edit by hand |
| [OpenCut](https://github.com/opencut-app/opencut-classic), [Concat](https://github.com/jub0t/Concat) | MIT, AGPL 3.0 | Nothing here, they are for video | See Video Coach |

## A. Problems found by testing

| # | Problem | What happened |
| --- | --- | --- |
| 1 | iPhone photos (HEIC) do not open | **Tested** in the built-in Chromium browser: "That file could not be opened" |
| 2 | Big photos freeze the page | **Tested**: 12 megapixels froze for 8.3 seconds, 3 megapixels for 1.2 |
| 3 | Saving drops the date, place and camera details | **Tested**: the saved JPG has no camera data |
| 4 | Darkening the sky also darkens trees and mountains | **Tested**: a tree at the top went from 100 to 89, there is no sky mask |
| 5 | Smooth areas can show bands after strong brightening | **Tested**: jumps of 4 brightness levels in a smooth gradient |
| 6 | The first photo is slow | **Tested**: 52 to 90 seconds. The scene recogniser alone is 89 MB |
| 7 | Many controls are small for a finger | **Tested** at phone size: 40 controls under 36 px high |

## B. Masks and colour (**Code**)

| # | Missing | What it is for |
| --- | --- | --- |
| 8 | Sky, plants, water, ground, mountain and building masks | Edit each part of a landscape on its own |
| 9 | Tap an object to select it | Change the colour or light of only that thing |
| 10 | Brush, circle and line masks | Fix any area by hand. Only lighten and darken brushes exist |
| 11 | Masks by brightness, colour or distance | Edit only the bright parts, only the blues, or only the far hills |
| 12 | Tone curve | Fine control of contrast |
| 13 | Pick one exact colour and change it | The mixer only knows 8 colour families |
| 14 | Colour grading for the middle tones | Only shadows and highlights exist |
| 15 | Black and white mixer | Choose how light each colour becomes. Now colour is only removed |
| 16 | Copy the look of another photo | "Make mine look like this one" |

## C. Repair and quality (**Code**)

| # | Missing | What it is for |
| --- | --- | --- |
| 17 | AI noise removal | Night and indoor phone photos. The current one is a simple blur |
| 18 | AI deblur | Slightly shaken photos |
| 19 | AI enlarge | Small photos for print |
| 20 | Leaning buildings and lens bending | Straight walls and lines |
| 21 | Purple and green edges | Colour fringes around branches and roofs |
| 22 | Dust spots, red eye | Small automatic repairs |
| 23 | Old photo repair | Scratches, fading, adding colour |
| 24 | RAW camera files | Much more detail in bright and dark areas |

## D. People (**Code**)

| # | Missing | What it is for |
| --- | --- | --- |
| 25 | Shiny skin | Calm bright patches on forehead and nose |
| 26 | Dodge and burn done automatically | Even out light on a face, the main professional method |
| 27 | Stray hairs, glare on glasses | Common portrait clean-up |
| 28 | Hair, lips and clothes as separate areas | Edit each one on its own |

Changing the shape of a face or body is left out on purpose.

## E. Background and effects (**Code**)

| # | Missing | What it is for |
| --- | --- | --- |
| 29 | Remove or replace the background | Product and profile photos. The cut-out exists, the button does not |
| 30 | Real sky replacement | Now it is only a colour gradient |
| 31 | Blur that grows with distance | Looks like a real lens. Now it is the same blur everywhere |
| 32 | Glow and film grain | Finishing looks |

## F. Working with photos (**Code**)

| # | Missing | What it is for |
| --- | --- | --- |
| 33 | Many photos at once | A whole trip or event |
| 34 | Save your own look | Use the same style again |
| 35 | Continue an edit later | Closing the page loses it now |
| 36 | Join photos: HDR, panorama, focus | Several shots into one |
| 37 | Works without internet, installs like an app | After the first visit |

## G. Not realistic in a free app that runs in the browser

- Adding new things that were never in the photo, or extending the picture, at Photoshop's quality. Those models are many gigabytes and need paid servers.
- Full layers, print colour (CMYK) and heavy compositing.

## Free AI parts

| For | Model | Licence on its page | Size | Used |
| --- | --- | --- | --- | --- |
| Tap to select | SlimSAM | Apache 2.0 | 14 MB | yes |
| Distance | Depth Anything V2 Small (only Small is free for all uses) | Apache 2.0 | 27 MB | yes |
| Noise and enlarging | Real-ESRGAN general x4v3 | BSD 3-Clause | 5 MB | yes |
| Hair, skin, clothes | MediaPipe selfie multiclass | Apache 2.0 | 16 MB | yes |
| Landscape areas | PP-MobileSeg | Apache 2.0 | 24 MB | yes |
| Colour for old photos | DDColor tiny | Apache 2.0 | 135 MB | yes |
| Shaken photos | NAFNet GoPro | MIT | 272 MB | no, too big |

Landscape areas: SegFormer may only be used for research, and DETR panoptic marked nearly the whole picture as one area. PP-MobileSeg was right on real landscapes, but makes things up on close-ups and objects, so the app only trusts it outdoors.
