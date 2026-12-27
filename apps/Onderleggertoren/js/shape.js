/* 2D: van getekende vorm naar afstandsveld.
 *
 * Elke laag wordt een raster met per punt de afstand tot de rand van de vorm
 * (negatief = binnen, positief = buiten). Twee van die velden kun je gewoon
 * mengen, en dan vloeit de ene vorm in de andere over. Dat werkt voor elke
 * vorm: hol, met gaten, of in losse stukken.
 */
const Shape = (() => {
  const SIZE = 120;            // tekenvlak in mm
  const MASK = 480;            // pixels van het getekende masker
  const N = 240;               // cellen van het veld (0,5 mm)
  const N1 = N + 1;
  const CELL = SIZE / N;
  const EDGE = SIZE / 2 - 1.5; // niets komt verder dan dit van het midden
  const MIN_OVERLAP = 10;      // straal (mm) van het contactvlak tussen twee lagen
  const BRIDGE = 5;            // halve breedte (mm) van een automatisch bruggetje

  const pos = i => i * CELL - SIZE / 2;

  // Exacte euclidische afstand (Felzenszwalb), in pixels in het kwadraat.
  function edt(grid, n) {
    const f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    const pass = (off, step) => {
      for (let q = 0; q < n; q++) f[q] = grid[off + q * step];
      let k = 0;
      v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < n; q++) {
        let s;
        do {
          const p = v[k];
          s = (f[q] + q * q - f[p] - p * p) / (2 * (q - p));
        } while (s <= z[k] && --k > -1);
        k++;
        v[k] = q; z[k] = s; z[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < n; q++) {
        while (z[k + 1] < q) k++;
        const d = q - v[k];
        grid[off + q * step] = d * d + f[v[k]];
      }
    };
    for (let x = 0; x < n; x++) pass(x, n);
    for (let y = 0; y < n; y++) pass(y * n, 1);
    return grid;
  }

  function blur(src, sigma) {
    const r = Math.ceil(sigma * 3);
    const k = [];
    let sum = 0;
    for (let i = -r; i <= r; i++) { const w = Math.exp(-i * i / (2 * sigma * sigma)); k.push(w); sum += w; }
    const run = (a, dx, dy) => {
      const out = new Float32Array(a.length);
      for (let y = 0; y < N1; y++) for (let x = 0; x < N1; x++) {
        let s = 0;
        for (let i = -r; i <= r; i++) {
          const xx = Math.min(N, Math.max(0, x + i * dx)), yy = Math.min(N, Math.max(0, y + i * dy));
          s += a[yy * N1 + xx] * k[i + r];
        }
        out[y * N1 + x] = s / sum;
      }
      return out;
    };
    return run(run(src, 1, 0), 0, 1);
  }

  // alpha: MASK x MASK, rij 0 bovenaan. Geeft null terug als er niets staat.
  // In het veld ligt rij 0 onderaan, zodat y in 3D gewoon omhoog wijst.
  function distance(alpha) {
    const len = MASK * MASK, toIn = new Float64Array(len), toOut = new Float64Array(len);
    let any = false;
    for (let i = 0; i < len; i++) {
      const inside = alpha[i] > 127;
      any = any || inside;
      toIn[i] = inside ? 0 : 1e9;
      toOut[i] = inside ? 1e9 : 0;
    }
    if (!any) return null;
    edt(toIn, MASK); edt(toOut, MASK);
    const px = SIZE / MASK, sd = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const a = Math.min(200, Math.sqrt(toIn[i]) * px), b = Math.min(200, Math.sqrt(toOut[i]) * px);
      sd[i] = a > 0 ? a - px / 2 : px / 2 - b;
    }
    const out = new Float32Array(N1 * N1);
    for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) {
      const x = Math.min(MASK - 1.001, Math.max(0, i * MASK / N - .5));
      const y = Math.min(MASK - 1.001, Math.max(0, (N - j) * MASK / N - .5));
      const x0 = x | 0, y0 = y | 0, u = x - x0, v = y - y0, o = y0 * MASK + x0;
      out[j * N1 + i] = (sd[o] * (1 - u) + sd[o + 1] * u) * (1 - v) + (sd[o + MASK] * (1 - u) + sd[o + MASK + 1] * u) * v;
    }
    return out;
  }
  const soften = (f, mm) => blur(f, Math.max(.5, mm) / CELL);
  const fromAlpha = (alpha, mm) => { const f = distance(alpha); return f && soften(f, mm); };

  // Dezelfde vorm, s keer zo groot rond het midden.
  function resize(f, s) {
    if (s === 1) return f;
    const out = new Float32Array(f.length), half = N / 2;
    for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) {
      const wx = (i - half) / s + half, wy = (j - half) / s + half;
      const x = Math.min(N - .001, Math.max(0, wx)), y = Math.min(N - .001, Math.max(0, wy));
      const x0 = x | 0, y0 = y | 0, u = x - x0, v = y - y0, o = y0 * N1 + x0;
      const d = (f[o] * (1 - u) + f[o + 1] * u) * (1 - v) + (f[o + N1] * (1 - u) + f[o + N1 + 1] * u) * v;
      out[j * N1 + i] = s * (d + Math.hypot(wx - x, wy - y) * CELL);
    }
    return out;
  }
  // Oppervlakte in mm² en verste punt vanaf het midden in mm, op het tekenvlak.
  function area(f) {
    let sum = 0;
    for (let o = 0; o < f.length; o++) sum += Math.min(1, Math.max(0, .5 - f[o] / CELL));
    return sum * CELL * CELL;
  }
  function extent(f) {
    let e = 0;
    for (let o = 0; o < f.length; o++) if (f[o] < 0) e = Math.max(e, Math.abs(pos(o % N1)), Math.abs(pos(o / N1 | 0)));
    return e;
  }

  // Vloeiend samenvoegen, zodat bruggetjes met een zachte bocht aansluiten.
  const smin = (a, b, k) => {
    const h = Math.max(0, k - Math.abs(a - b)) / k;
    return Math.min(a, b) - h * h * k / 4;
  };

  function addCapsule(f, ax, ay, bx, by, r, k) {
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) {
      const px = pos(i) - ax, py = pos(j) - ay;
      const t = L ? Math.min(1, Math.max(0, (px * dx + py * dy) / L)) : 0;
      const o = j * N1 + i;
      f[o] = smin(f[o], Math.hypot(px - t * dx, py - t * dy) - r, k);
    }
  }

  // Losse stukken van een veld, grootste eerst.
  function pieces(f, n1 = N1) {
    const label = new Int32Array(f.length), stack = [], list = [];
    for (let s = 0; s < f.length; s++) {
      if (f[s] >= 0 || label[s]) continue;
      const id = list.length + 1, nodes = [];
      stack.push(s); label[s] = id;
      while (stack.length) {
        const o = stack.pop(), x = o % n1;
        nodes.push(o);
        const visit = p => { if (p >= 0 && p < f.length && f[p] < 0 && !label[p]) { label[p] = id; stack.push(p); } };
        if (x > 0) visit(o - 1);
        if (x < n1 - 1) visit(o + 1);
        visit(o - n1); visit(o + n1);
      }
      list.push(nodes);
    }
    return list.sort((a, b) => b.length - a.length);
  }

  // scale: hoeveel echte mm een mm op het tekenvlak is.
  function joinPieces(f, scale) {
    let bridges = 0;
    for (let guard = 0; guard < 24; guard++) {
      const parts = pieces(f);
      if (parts.length < 2) break;
      // Kruimels vallen weg; bij een drukke foto na 23 bruggetjes ook de rest.
      const least = guard === 23 ? Infinity : Math.max(12 / (CELL * scale) ** 2, parts[0].length * .004);
      const small = parts.filter((p, i) => i && p.length < least);
      if (small.length) { for (const p of small) for (const o of p) f[o] = .05; continue; }
      const rim = p => p.filter(o => f[o - 1] >= 0 || f[o + 1] >= 0 || f[o - N1] >= 0 || f[o + N1] >= 0);
      const A = rim(parts[0]);
      let best = Infinity, pa = 0, pb = 0;
      for (let k = 1; k < parts.length; k++) for (const b of rim(parts[k])) {
        const bx = b % N1, by = b / N1 | 0;
        for (let q = 0; q < A.length; q += 2) {
          const dx = A[q] % N1 - bx, dy = (A[q] / N1 | 0) - by, d = dx * dx + dy * dy;
          if (d < best) { best = d; pa = A[q]; pb = b; }
        }
      }
      addCapsule(f, pos(pa % N1), pos(pa / N1 | 0), pos(pb % N1), pos(pb / N1 | 0), BRIDGE / scale, 6 / scale);
      bridges++;
    }
    return bridges;
  }

  // Vult lege lagen in en zorgt dat elke laag heel is en zijn buren raakt.
  // sizes: extra vergroting voor lagen die zelf leeg zijn.
  // spike: { field, collar } is een paal waar alle lagen op schuiven. Rond die paal houdt
  // elke laag minstens `collar` mm materiaal, zodat er altijd plaats is voor het gat.
  function connect(raw, scale = 1, sizes = [], spike = null) {
    const overlap = Math.min(EDGE / 2, MIN_OVERLAP / scale);
    const drawn = raw.map((f, i) => f ? i : -1).filter(i => i >= 0);
    if (!drawn.length) return null;
    const fields = raw.map((f, i) => {
      if (f) return f.slice();
      return resize(between(i), sizes[i] || 1);
    });
    function between(i) {
      const lo = drawn.filter(d => d < i).pop(), hi = drawn.find(d => d > i);
      if (lo === undefined) return raw[hi].slice();
      if (hi === undefined) return raw[lo].slice();
      const t = (i - lo) / (hi - lo), a = raw[lo], b = raw[hi];
      return a.map((v, o) => v * (1 - t) + b[o] * t);
    }
    const helped = fields.map(() => 0);
    let pole = null;
    if (spike) {
      const lim = EDGE - (spike.collar + 3) / scale;
      pole = spike.field.map((v, o) => Math.max(v, Math.abs(pos(o % N1)) - lim, Math.abs(pos(o / N1 | 0)) - lim));
      fields.forEach((f, i) => {
        let grew = 0;
        for (let o = 0; o < f.length; o++) {
          const v = smin(f[o], pole[o] - spike.collar / scale, 6 / scale);
          if (v < 0 && f[o] >= 0) grew++;
          f[o] = v;
        }
        if (grew * (CELL * scale) ** 2 > 20) helped[i]++;
      });
    }
    for (let i = 0; i + 1 < fields.length; i++) {
      const a = fields[i], b = fields[i + 1];
      let best = Infinity, at = 0;
      for (let o = 0; o < a.length; o++) { const m = Math.max(a[o], b[o]); if (m < best) { best = m; at = o; } }
      if (best <= -overlap) continue;
      const lim = EDGE - overlap, cl = v => Math.max(-lim, Math.min(lim, v));
      const x = cl(pos(at % N1)), y = cl(pos(at / N1 | 0));
      addCapsule(a, x, y, x, y, overlap, 6 / scale); addCapsule(b, x, y, x, y, overlap, 6 / scale);
      helped[i]++; helped[i + 1]++;
    }
    fields.forEach((f, i) => {
      helped[i] += joinPieces(f, scale);
      for (let j = 0; j < N1; j++) for (let k = 0; k < N1; k++) {
        const o = j * N1 + k;
        f[o] = Math.max(f[o], Math.abs(pos(k)) - EDGE, Math.abs(pos(j)) - EDGE);
      }
    });
    return { fields, helped, pole };
  }

  // Omtrek als losse lijnstukjes [x1,y1,x2,y2,...] in mm.
  function outline(f) {
    const out = [];
    const tri = (a, b, c) => {
      const p = [];
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        if ((f[u] < 0) === (f[v] < 0)) continue;
        const t = f[u] / (f[u] - f[v]);
        p.push(pos(u % N1) * (1 - t) + pos(v % N1) * t, pos(u / N1 | 0) * (1 - t) + pos(v / N1 | 0) * t);
      }
      if (p.length === 4) out.push(...p);
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const o = j * N1 + i;
      const s = (f[o] < 0) + (f[o + 1] < 0) + (f[o + N1] < 0) + (f[o + N1 + 1] < 0);
      if (s === 0 || s === 4) continue;
      tri(o, o + 1, o + N1 + 1); tri(o, o + N1 + 1, o + N1);
    }
    return out;
  }

  return { SIZE, MASK, N, N1, CELL, EDGE, resize, area, extent, distance, soften, fromAlpha, connect, outline, pieces };
})();
if (typeof module !== 'undefined') module.exports = Shape;
