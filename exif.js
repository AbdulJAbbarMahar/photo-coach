// Keeps the camera details (date, camera, settings) of a photo when it is saved again. No dependencies.
(function (root) {
  const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8], is = (b, at, text) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

  // The camera details block of a JPG or HEIC file, or null.
  function find(b) {
    const block = (at) => (is(b, at, 'Exif\0\0') && (is(b, at + 6, 'II*\0') || is(b, at + 6, 'MM\0*')) ? b.slice(at + 6, at + 65000) : null);
    if (b[0] === 0xff && b[1] === 0xd8) {
      for (let at = 2; b[at] === 0xff && b[at + 1] !== 0xda; at += 2 + b[at + 2] * 256 + b[at + 3]) if (b[at + 1] === 0xe1 && block(at + 4)) return block(at + 4).slice(0, b[at + 2] * 256 + b[at + 3] - 8);
      return null;
    }
    if (isHeic(b)) for (let at = b.indexOf(69); at >= 0; at = b.indexOf(69, at + 1)) if (block(at)) return block(at);
    return null;
  }

  const isHeic = (b) => is(b, 4, 'ftyp') && ['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].some((name) => is(b, 8, name));

  // Make the details fit the new picture: upright, new size, no old thumbnail, and no place unless asked for.
  function clean(tiff, width, height, keepPlace) {
    const t = tiff.slice(), v = new DataView(t.buffer), le = t[0] === 0x49;
    let end = 8;
    const walk = (ifd, each) => {
      const n = v.getUint16(ifd, le);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12, type = v.getUint16(e + 2, le), bytes = (SIZE[type] ?? 1) * v.getUint32(e + 4, le), at = bytes > 4 ? v.getUint32(e + 8, le) : e + 8;
        if (bytes > 4) end = Math.max(end, at + bytes);
        each(v.getUint16(e, le), e, at, bytes, type);
      }
      end = Math.max(end, ifd + 6 + n * 12);
      return ifd + 2 + n * 12;
    };
    const set = (e, type, value) => (type === 3 ? v.setUint16(e + 8, value, le) : v.setUint32(e + 8, value, le));
    const wipe = (ifd) => { const stop = walk(ifd, (tag, e, at, bytes) => t.fill(0, at, at + bytes)); t.fill(0, ifd, stop); };
    const next = walk(v.getUint32(4, le), (tag, e, at, bytes, type) => {
      if (tag === 0x0112) set(e, type, 1);
      if (tag === 0x8825 && !keepPlace) wipe(v.getUint32(e + 8, le));
      else if (tag === 0x8825) walk(v.getUint32(e + 8, le), () => {});
      if (tag === 0x8769) walk(v.getUint32(e + 8, le), (sub, s, a, b, kind) => { if (sub === 0xa002) set(s, kind, width); if (sub === 0xa003) set(s, kind, height); });
    });
    const second = v.getUint32(next, le);
    if (second) {
      const used = end;
      let from = 0, length = 0;
      walk(second, (tag, e) => { if (tag === 0x0201) from = v.getUint32(e + 8, le); if (tag === 0x0202) length = v.getUint32(e + 8, le); });
      end = used;
      t.fill(0, from, from + length);
      v.setUint32(next, 0, le);
    }
    return t.slice(0, end);
  }

  // Put the details into a freshly made JPG.
  function insert(jpg, tiff) {
    const size = tiff.length + 8, out = new Uint8Array(jpg.length + size + 2);
    if (size > 65535) return jpg;
    out.set([0xff, 0xd8, 0xff, 0xe1, size >> 8, size & 255, 69, 120, 105, 102, 0, 0]);
    out.set(tiff, 12); out.set(jpg.subarray(2), 12 + tiff.length);
    return out;
  }

  const api = { find, isHeic, clean, insert };
  if (typeof module !== 'undefined') module.exports = api; else root.Exif = api;
})(this);
