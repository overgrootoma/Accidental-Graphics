/* Afbeeldingen en SVG's omzetten naar een vorm.
 *
 * Een bron is { img, alpha, mode, thr, fill }: het ingepaste beeld in grijs, of er
 * doorzichtige delen zijn, welk deel de vorm wordt, de drempel (1-99) en of gaten dicht
 * moeten. Het masker wordt daar telkens opnieuw uit berekend.
 */
const Import = (() => {
  const M = Shape.MASK, FIT = .82; // langste zijde, als deel van het tekenvlak

  const make = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };
  const isSvg = file => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);

  // Een SVG zonder vaste maat krijgt die van zijn viewBox, groot genoeg voor scherpe randen.
  async function svgBlob(file) {
    const doc = new DOMParser().parseFromString(await file.text(), 'image/svg+xml'), svg = doc.documentElement;
    if (svg.nodeName !== 'svg' || doc.querySelector('parsererror')) throw new Error('geen geldige SVG');
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    // Zonder viewBox tellen de coördinaten in px, ook als de maat in mm of inch staat.
    const PER = { '': 1, px: 1, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, pt: 96 / 72, pc: 16 };
    const size = name => { const m = /^\s*([\d.]+)\s*([a-z]*)\s*$/i.exec(svg.getAttribute(name) || ''); return m ? m[1] * PER[m[2].toLowerCase()] : NaN; };
    let w = size('width'), h = size('height');
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) { w = vb[2]; h = vb[3]; }
    else if (w > 0 && h > 0) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    else { w = 300; h = 150; svg.setAttribute('viewBox', '0 0 300 150'); }
    const k = 1600 / Math.max(w, h);
    svg.setAttribute('width', w * k); svg.setAttribute('height', h * k);
    return new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' });
  }

  async function read(file) {
    const url = URL.createObjectURL(isSvg(file) ? await svgBlob(file) : file);
    try {
      const im = new Image();
      im.src = url;
      await im.decode();
      const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
      const w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
      const [big, g] = make(w, h);
      g.drawImage(im, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data;
      let x0 = w, y0 = h, x1 = -1, y1 = -1, clear = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] < 128) { clear++; continue; }
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 < 0) throw new Error('het beeld is leeg');
      const alpha = clear > w * h * .01;
      if (!alpha) { x0 = y0 = 0; x1 = w - 1; y1 = h - 1; }
      const cw = x1 - x0 + 1, ch = y1 - y0 + 1, s = M * FIT / Math.max(cw, ch);
      const [img, q] = make(M, M);
      q.imageSmoothingQuality = 'high';
      q.drawImage(big, x0, y0, cw, ch, (M - cw * s) / 2, (M - ch * s) / 2, cw * s, ch * s);
      const im2 = q.getImageData(0, 0, M, M), p = im2.data, hist = new Float64Array(256);
      let rim = 0, rimN = 0;
      const bx = (M - cw * s) / 2 + 4, by = (M - ch * s) / 2 + 4;
      for (let i = 0; i < p.length; i += 4) {
        const v = Math.round(.2126 * p[i] + .7152 * p[i + 1] + .0722 * p[i + 2]);
        p[i] = p[i + 1] = p[i + 2] = v;
        if (p[i + 3] < 128) continue;
        hist[v]++;
        const x = i / 4 % M, y = i / 4 / M | 0;
        if (x < bx || y < by || x > M - bx || y > M - by) { rim += v; rimN++; }
      }
      q.putImageData(im2, 0, 0);
      const cut = otsu(hist);
      // De rand is meestal achtergrond: is die donker, dan is het lichte deel de vorm.
      const mode = alpha ? 'shape' : rimN && rim / rimN < cut ? 'light' : 'dark';
      const t = mode === 'shape' ? .5 : mode === 'dark' ? cut / 255 : 1 - cut / 255;
      return { img, alpha, mode, thr: Math.min(99, Math.max(1, Math.round(t * 100))), fill: false };
    } finally { URL.revokeObjectURL(url); }
  }

  // Beste scheiding tussen donker en licht (Otsu).
  function otsu(hist) {
    let total = 0, sum = 0;
    hist.forEach((n, v) => { total += n; sum += n * v; });
    let nB = 0, sB = 0, best = -1, lo = 127, hi = 127;
    for (let v = 0; v < 256; v++) {
      nB += hist[v]; sB += v * hist[v];
      if (!nB || nB === total) continue;
      const diff = sB / nB - (sum - sB) / (total - nB), score = nB * (total - nB) * diff * diff;
      if (score > best * (1 + 1e-9)) { best = score; lo = hi = v; } else if (score >= best * (1 - 1e-9)) hi = v;
    }
    return (lo + hi) / 2 + .5;
  }

  function soften(a) {
    const r = 2, tmp = new Float32Array(a.length);
    for (const [step, line] of [[1, M], [M, 1]]) {
      for (let k = 0; k < M; k++) for (let i = 0; i < M; i++) {
        let s = 0;
        for (let q = -r; q <= r; q++) s += a[k * line + Math.min(M - 1, Math.max(0, i + q)) * step];
        tmp[k * line + i * step] = s / (2 * r + 1);
      }
      a.set(tmp);
    }
    return a;
  }

  // Bron -> masker, of null als er niets overblijft.
  function mask(src) {
    const d = src.img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, M, M).data, val = new Float32Array(M * M);
    for (let i = 0; i < val.length; i++) {
      const a = d[i * 4 + 3] / 255, v = d[i * 4] / 255;
      val[i] = src.mode === 'shape' ? a : a * (src.mode === 'dark' ? 1 - v : v);
    }
    if (src.mode !== 'shape') soften(val); // korrel in foto's
    const need = 1 - src.thr / 100, on = new Uint8Array(M * M);
    let any = false;
    for (let i = 0; i < on.length; i++) if (val[i] > need) { on[i] = 1; any = true; }
    if (!any) return null;
    if (src.fill) {
      // Alles wat je vanaf de rand niet kunt bereiken, hoort erbij.
      const out = new Uint8Array(M * M), stack = [];
      const visit = o => { if (!on[o] && !out[o]) { out[o] = 1; stack.push(o); } };
      for (let i = 0; i < M; i++) { visit(i); visit((M - 1) * M + i); visit(i * M); visit(i * M + M - 1); }
      while (stack.length) {
        const o = stack.pop(), x = o % M;
        if (x) visit(o - 1); if (x < M - 1) visit(o + 1);
        if (o >= M) visit(o - M); if (o < M * (M - 1)) visit(o + M);
      }
      for (let i = 0; i < on.length; i++) on[i] = out[i] ? 0 : 1;
    }
    const [c, g] = make(M, M), im = g.createImageData(M, M);
    for (let i = 0; i < on.length; i++) im.data[i * 4 + 3] = on[i] * 255;
    g.putImageData(im, 0, 0);
    return c;
  }

  return { read, mask };
})();
