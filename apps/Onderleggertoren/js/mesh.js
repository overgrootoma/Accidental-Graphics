/* 3D: van afstandsvelden naar een gesloten model.
 *
 * Een onderlegger is een stapel horizontale vlakken met op elk vlak een veld.
 * Tussen twee vlakken wordt de wand opgebouwd uit tetraeders; de vlakke stukken
 * gebruiken exact dezelfde randpunten. Daardoor is het model altijd waterdicht.
 */
const Tower = (() => {
  const S = typeof Shape !== 'undefined' ? Shape : require('./shape.js');
  const EPS = 1e-3;
  const CHAMFER = .5;
  const GAP = .2;    // ruimte onder de voet, zodat de rand draagt

  const nudge = f => { for (let i = 0; i < f.length; i++) if (Math.abs(f[i]) < EPS) f[i] = f[i] < 0 ? -EPS : EPS; return f; };
  const smooth = t => t * t * (3 - 2 * t);

  // Hoeveel van de buurlaag zit er in de vorm op hoogte u (0..1)? Halverwege
  // de laag niets, op de naad precies de helft; dus sluiten buren altijd aan.
  function weight(u, trans) {
    const s = Math.abs(u - .5) * 2;
    return smooth(Math.max(0, (s - 1 + trans) / trans) / 2);
  }

  function heights(h, trans, extra) {
    const zs = [0, h, ...extra], half = h / 2 * trans, steps = trans > .3 ? 7 : 4;
    for (let i = 0; i <= steps; i++) zs.push(half * i / steps, h - half * i / steps);
    const fixed = new Set([0, h, ...extra]);
    zs.sort((a, b) => a - b);
    const out = [];
    for (const z of zs) {
      const last = out[out.length - 1];
      if (last === undefined || z - last > .04) out.push(z);
      else if (fixed.has(z) && !fixed.has(last)) out[out.length - 1] = z;
    }
    return out;
  }

  // Verwijdert zwevende brokken: alles wat niet aan het grootste stuk vastzit.
  function dropFloating(planes, n1) {
    const A = n1 * n1, seen = planes.map(() => new Int32Array(A)), sizes = [0];
    for (let k0 = 0; k0 < planes.length; k0++) for (let s = 0; s < A; s++) {
      if (planes[k0][s] >= 0 || seen[k0][s]) continue;
      const id = sizes.length, stack = [k0 * A + s];
      let size = 0;
      seen[k0][s] = id;
      while (stack.length) {
        const g = stack.pop(), k = g / A | 0, o = g - k * A;
        size++;
        for (let d = 0; d < 6; d++) {
          const kk = d === 4 ? k - 1 : d === 5 ? k + 1 : k;
          const p = d === 0 ? o - 1 : d === 1 ? o + 1 : d === 2 ? o - n1 : d === 3 ? o + n1 : o;
          if (kk < 0 || kk >= planes.length || p < 0 || p >= A) continue;
          if (planes[kk][p] < 0 && !seen[kk][p]) { seen[kk][p] = id; stack.push(kk * A + p); }
        }
      }
      sizes.push(size);
    }
    if (sizes.length <= 2) return;
    const main = sizes.indexOf(Math.max(...sizes));
    planes.forEach((f, k) => { for (let o = 0; o < A; o++) if (seen[k][o] && seen[k][o] !== main) f[o] = .05; });
  }

  // Zes tetraeders per cel, allemaal rechtsdraaiend.
  const TETS = [[0, 1, 3, 7], [0, 1, 7, 5], [0, 2, 7, 3], [0, 2, 6, 7], [0, 4, 5, 7], [0, 4, 7, 6]];
  const ONE = [[0, 1, 2, 3], [1, 0, 3, 2], [2, 0, 1, 3], [3, 0, 2, 1]];
  const TWO = { 3: [0, 1, 2, 3], 5: [0, 2, 3, 1], 9: [0, 3, 1, 2], 6: [1, 2, 0, 3], 10: [1, 3, 2, 0], 12: [2, 3, 0, 1] };

  function Builder(n, scale) {
    const n1 = n + 1, A = n1 * n1, size = S.SIZE * scale, cell = size / n;
    const wp = [], wi = [], cp = [], cn = [];
    const X = o => (o % n1) * cell - size / 2, Y = o => (o / n1 | 0) * cell - size / 2;

    // Wand door een reeks vlakken. flip = materiaal zit aan de buitenkant (bakje).
    function wall(zs, planes, flip) {
      const cache = new Map(), M = A * zs.length;
      const vert = (a, b) => {
        if (a > b) { const t = a; a = b; b = t; }
        const key = a * M + b;
        let id = cache.get(key);
        if (id !== undefined) return id;
        const ka = a / A | 0, kb = b / A | 0, oa = a - ka * A, ob = b - kb * A;
        const fa = planes[ka][oa], fb = planes[kb][ob], t = fa / (fa - fb);
        id = wp.length / 3;
        wp.push(X(oa) + (X(ob) - X(oa)) * t, Y(oa) + (Y(ob) - Y(oa)) * t, zs[ka] + (zs[kb] - zs[ka]) * t);
        cache.set(key, id);
        return id;
      };
      const tri = (a, b, c) => flip ? wi.push(a, c, b) : wi.push(a, b, c);
      const g = new Array(8), inn = new Array(8);
      for (let k = 0; k + 1 < zs.length; k++) {
        const p = planes[k], q = planes[k + 1];
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          const o = j * n1 + i;
          const c = (p[o] < 0) + (p[o + 1] < 0) + (p[o + n1] < 0) + (p[o + n1 + 1] < 0)
                  + (q[o] < 0) + (q[o + 1] < 0) + (q[o + n1] < 0) + (q[o + n1 + 1] < 0);
          if (c === 0 || c === 8) continue;
          for (let v = 0; v < 8; v++) {
            const oo = o + (v & 1) + (v & 2 ? n1 : 0), kk = k + (v >> 2);
            g[v] = kk * A + oo; inn[v] = planes[kk][oo] < 0;
          }
          for (const T of TETS) {
            const m = inn[T[0]] | inn[T[1]] << 1 | inn[T[2]] << 2 | inn[T[3]] << 3;
            if (m === 0 || m === 15) continue;
            const two = TWO[m];
            if (two) {
              const [a, b, c2, d] = two.map(x => g[T[x]]);
              const ac = vert(a, c2), ad = vert(a, d), bd = vert(b, d), bc = vert(b, c2);
              tri(ac, ad, bd); tri(ac, bd, bc);
            } else {
              const single = m === 1 || m === 2 || m === 4 || m === 8, bit = single ? m : 15 - m;
              const [a, b, c2, d] = ONE[Math.log2(bit)].map(x => g[T[x]]);
              const ab = vert(a, b), ac = vert(a, c2), ad = vert(a, d);
              single ? tri(ab, ac, ad) : tri(ab, ad, ac);
            }
          }
        }
      }
    }

    // Horizontaal vlak: het gebied binnen `f` en buiten alle `holes`.
    function cap(z, f, holes, up) {
      const B = 4, nb = n / B, full = new Uint8Array(nb * nb);
      const inside = o => f[o] < 0 && holes.every(h => h[o] > 0);
      const emit = (a, b, c) => {
        if (!up) { const t = b; b = c; c = t; }
        cp.push(a[0], a[1], z, b[0], b[1], z, c[0], c[1], z);
        for (let i = 0; i < 3; i++) cn.push(0, 0, up ? 1 : -1);
      };
      const node = o => [X(o), Y(o)];
      for (let J = 0; J < nb; J++) for (let I = 0; I < nb; I++) {
        let ok = 1;
        for (let j = 0; j <= B && ok; j++) for (let i = 0; i <= B; i++) if (!inside((J * B + j) * n1 + I * B + i)) { ok = 0; break; }
        full[J * nb + I] = ok;
      }
      const isFull = (I, J) => I >= 0 && J >= 0 && I < nb && J < nb && full[J * nb + I];

      // Snijpunt op een rasterlijn a-b, exact zoals wall() het berekent.
      const cross = (a, b, fld) => {
        if (a > b) { const t = a; a = b; b = t; }
        const t = fld[a] / (fld[a] - fld[b]);
        return { a, b, xy: [X(a) + (X(b) - X(a)) * t, Y(a) + (Y(b) - Y(a)) * t], t };
      };
      const at = (p, fld) => p.a === p.b ? fld[p.a] : fld[p.a] + (fld[p.b] - fld[p.a]) * p.t;
      const clip = (poly, fld, sign) => {
        const out = [];
        for (let i = 0; i < poly.length; i++) {
          const p = poly[i], q = poly[(i + 1) % poly.length];
          const pi = at(p, fld) * sign < 0, qi = at(q, fld) * sign < 0;
          if (pi) out.push(p);
          if (pi !== qi) {
            const ids = [...new Set([p.a, p.b, q.a, q.b])];
            out.push(cross(ids[0], ids[1], fld));
          }
        }
        return out;
      };
      const small = (a, b, c) => {
        let poly = [a, b, c].map(o => ({ a: o, b: o, t: 0, xy: node(o) }));
        poly = clip(poly, f, 1);
        for (const h of holes) if (poly.length) poly = clip(poly, h, -1);
        for (let i = 1; i + 1 < poly.length; i++) emit(poly[0].xy, poly[i].xy, poly[i + 1].xy);
      };

      for (let J = 0; J < nb; J++) for (let I = 0; I < nb; I++) {
        const o = J * B * n1 + I * B;
        if (full[J * nb + I]) {
          const ring = [];
          const side = (start, step, neighbour) => { for (let s = 0; s < B; s += neighbour ? B : 1) ring.push(start + s * step); };
          side(o, 1, isFull(I, J - 1));
          side(o + B, n1, isFull(I + 1, J));
          side(o + B + B * n1, -1, isFull(I, J + 1));
          side(o + B * n1, -n1, isFull(I - 1, J));
          const mid = node(o + B / 2 * (n1 + 1));
          ring.forEach((r, i) => emit(mid, node(r), node(ring[(i + 1) % ring.length])));
        } else {
          for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
            const q = o + j * n1 + i;
            if (!(f[q] < 0 || f[q + 1] < 0 || f[q + n1] < 0 || f[q + n1 + 1] < 0)) continue;
            small(q, q + 1, q + n1 + 1); small(q, q + n1 + 1, q + n1);
          }
        }
      }
    }

    return { wall, cap, done: () => ({ wallPos: new Float32Array(wp), wallIdx: new Uint32Array(wi), capPos: new Float32Array(cp), capNor: new Float32Array(cn) }) };
  }

  /* fields: velden van Shape.connect, opt: { heights[], mode: 'stack'|'flat'|'solid',
   * trans 0..1, rim, depth, clear, topTray, n, scale }
   * pole: { field, margin, rise }: paal op het onderste stuk en een passend gat in alle andere.
   * margin is de speling per kant, rise hoeveel de paal boven de stapel uitsteekt.
   * scale vergroot alleen in het vlak; rand, speling en afschuining blijven echte mm.
   * Geeft per stuk { z, h, foot, tray, ...mesh }; z is de hoogte in de toren. */
  function build(fields, opt) {
    const scale = opt.scale || 1, n = opt.n, n1 = n + 1, stride = S.N / n, count = fields.length;
    const thin = f => {
      if (stride === 1) return f;
      const out = new Float32Array(n1 * n1);
      for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) out[j * n1 + i] = f[j * stride * S.N1 + i * stride];
      return out;
    };
    const coarse = fields.map(thin);
    const trans = Math.max(.06, opt.trans), solid = opt.mode === 'solid';
    const pole = opt.pole && !solid && count > 1 ? nudge(Float32Array.from(thin(opt.pole.field))) : null;
    const depthOf = h => Math.min(opt.depth, h * .45);

    const parts = coarse.map((own, i) => {
      const h = opt.heights[i], d = depthOf(h);
      const cutBottom = !solid || i === 0, cutTop = !solid || i === count - 1;
      const zs = heights(h, trans, [CHAMFER, h - CHAMFER, h - d]);
      const planes = zs.map(z => {
        const u = z / h, other = coarse[u < .5 ? i - 1 : i + 1], w = other ? weight(u, trans) : 0;
        const c = Math.max(0, cutBottom ? CHAMFER - z : 0, cutTop ? z - h + CHAMFER : 0) / scale;
        const f = new Float32Array(own.length);
        for (let o = 0; o < f.length; o++) f[o] = (w ? own[o] * (1 - w) + other[o] * w : own[o]) + c;
        // Het gat krijgt boven en onder dezelfde afschuining, zodat de laag makkelijk op de paal gaat.
        if (pole && i) for (let o = 0; o < f.length; o++) f[o] = Math.max(f[o], opt.pole.margin / scale + c - pole[o]);
        return nudge(f);
      });
      return { h, d, zs, planes };
    });

    let bodies = parts;
    if (solid) {
      const zs = [], planes = [];
      let z0 = 0;
      parts.forEach((p, i) => {
        p.zs.forEach((z, k) => { if (i && !k) return; zs.push(z0 + z); planes.push(p.planes[k]); });
        z0 += p.h;
      });
      bodies = [{ h: z0, d: parts[count - 1].d, zs, planes }];
    }
    bodies.forEach(b => dropFloating(b.planes, n1));

    // Bakje bovenin, en de voet van de volgende die daarin past.
    const area = (S.SIZE * scale / n) ** 2;
    const trays = bodies.map((b, i) => {
      const last = i === bodies.length - 1;
      if (last ? !opt.topTray : opt.mode !== 'stack') return null;
      const over = b.planes.filter((_, k) => b.zs[k] >= b.h - b.d - 1e-6);
      if (!last) over.push(bodies[i + 1].planes[0]);
      const r = new Float32Array(n1 * n1).fill(-Infinity);
      for (const f of over) for (let o = 0; o < r.length; o++) if (f[o] > r[o]) r[o] = f[o];
      for (let o = 0; o < r.length; o++) r[o] += opt.rim / scale;
      nudge(r);
      const list = S.pieces(r, n1);
      let kept = 0;
      for (const p of list) if (p.length * area < 30) for (const o of p) r[o] = .05; else kept++;
      return kept ? r : null;
    });

    let base = 0;
    return bodies.map((b, i) => {
      const m = Builder(n, scale), tray = trays[i], below = i ? trays[i - 1] : null;
      const last = b.zs.length - 1, floor = b.h - b.d;
      m.wall(b.zs, b.planes, false);
      const spike = pole && i === 0;
      m.cap(b.h, b.planes[last], [tray, spike && pole].filter(Boolean), true);
      if (tray) { m.wall([floor, b.h], [tray, tray], true); m.cap(floor, tray, [], true); }
      let foot = 0, F = null;
      if (below) {
        F = nudge(below.map(v => v + opt.clear / scale));
        if (F.some(v => v < 0)) {
          foot = bodies[i - 1].d - Math.min(GAP, bodies[i - 1].d / 2);
          m.wall([-foot, 0], [F, F], false);
          m.cap(-foot, F, [], false);
        } else F = null;
      }
      m.cap(0, b.planes[0], F ? [F] : [], false);
      let top = b.h;
      if (spike) {
        const all = bodies.reduce((t, x) => t + x.h, 0), end = bodies[bodies.length - 1];
        // Zit er bovenaan een bakje, dan stopt de paal onder de bodem daarvan.
        top = Math.max(b.h + 3, all + opt.pole.rise - (trays[bodies.length - 1] && opt.pole.rise <= 0 ? end.d : 0));
        const tip = nudge(pole.map(v => v + 1 / scale));
        m.wall([b.h, top - 1, top], [pole, pole, tip], false);
        m.cap(top, tip, [], true);
      }
      const out = { z: base, h: b.h, top, foot, tray: !!tray, ...m.done() };
      base += b.h;
      return out;
    });
  }

  // Alle driehoeken van een stuk, verschoven met (dx,dy,dz).
  function triangles(p, dx = 0, dy = 0, dz = 0) {
    const out = new Float32Array(p.wallIdx.length * 3 + p.capPos.length), o = [dx, dy, dz];
    let k = 0;
    for (const v of p.wallIdx) for (let c = 0; c < 3; c++) out[k++] = p.wallPos[v * 3 + c] + o[c];
    for (let i = 0; i < p.capPos.length; i++) out[k++] = p.capPos[i] + o[i % 3];
    return out;
  }

  function stl(chunks) {
    const count = chunks.reduce((s, c) => s + c.length / 9, 0);
    const buf = new ArrayBuffer(84 + count * 50), v = new DataView(buf);
    v.setUint32(80, count, true);
    let p = 84;
    for (const c of chunks) for (let i = 0; i < c.length; i += 9) {
      const ux = c[i + 3] - c[i], uy = c[i + 4] - c[i + 1], uz = c[i + 5] - c[i + 2];
      const wx = c[i + 6] - c[i], wy = c[i + 7] - c[i + 1], wz = c[i + 8] - c[i + 2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, L = Math.hypot(nx, ny, nz) || 1;
      v.setFloat32(p, nx / L, true); v.setFloat32(p + 4, ny / L, true); v.setFloat32(p + 8, nz / L, true);
      for (let k = 0; k < 9; k++) v.setFloat32(p + 12 + k * 4, c[i + k], true);
      p += 50;
    }
    return buf;
  }

  return { build, triangles, stl };
})();
if (typeof module !== 'undefined') module.exports = Tower;
