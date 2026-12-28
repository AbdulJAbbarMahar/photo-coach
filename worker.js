// Draws the full-size photo in the background, so the page keeps responding.
importScripts('coach.js');
onmessage = ({ data: { px, w, h, p, extra } }) => { const out = Coach.render(px, w, h, p, extra); postMessage(out, [out.buffer]); };
