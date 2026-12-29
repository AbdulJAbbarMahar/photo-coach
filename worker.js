// Draws the full-size photo in the background, so the page keeps responding.
importScripts('coach.js');
onmessage = ({ data }) => { const out = Coach.develop(data); postMessage(out, [out.buffer]); };
