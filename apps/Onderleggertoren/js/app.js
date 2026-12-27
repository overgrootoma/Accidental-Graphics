(() => {
  const $ = id => document.getElementById(id);
  const { SIZE, MASK, N1 } = Shape;
  const PX = MASK / SIZE;                 // maskerpixels per mm
  const MAX = 24, STORE = 'onderleggertoren';
  const nl = v => v.toLocaleString('nl-BE', { maximumFractionDigits: 2 });

  const GMIN = .25, GMAX = 2.5;           // grenzen van het tekenvlak: 30 tot 300 mm

  const set = { trans: 100, round: 2, mode: 'stack', tray: false, rim: 3, depth: 1.6, clear: .3, brush: 14, explode: 0, sym: 1, glass: false, exp: 'plate', spike: false, margin: .4, rise: 0, big: false };
  const mmText = v => nl(v) + ' mm';
  const units = { trans: v => v === 0 ? 'trap' : v === 100 ? 'vloeiend' : v + '%', round: mmText, rim: mmText, depth: mmText, clear: mmText, brush: mmText, explode: mmText, margin: mmText,
    rise: v => v === 0 ? 'gelijk' : (v > 0 ? '+' : '−') + mmText(Math.abs(v)) };
  // Laag: { mask: canvas of null (leeg), h: dikte in mm, s: vergroting, src: ingevoegd beeld of null }.
  // Een masker wordt nooit aangepast maar vervangen, dus ongedaan maken is de oude lijst terugzetten.
  // `board` is hoeveel echte mm een mm op het tekenvlak (120 x 120) is.
  // `pole` is de paal van de houder, met dezelfde velden als een laag. Hij is gekozen als sel = -1.
  let layers = [], pole = { mask: null, h: 0, s: 1, src: null }, sel = 0, tool = 'new', model = null, board = 1;
  const undo = [];
  let ready = null; // STL die nog op een tik wacht
  const spiked = () => set.spike && set.mode !== 'solid' && layers.length > 1;
  const low = () => spiked() ? -1 : 0;
  const at = i => i < 0 ? pole : layers[i];
  const nameOf = i => i < 0 ? 'paal' : i === 0 && spiked() ? 'houder' : `laag ${i + 1}`;
  const Name = i => { const t = nameOf(i); return t[0].toUpperCase() + t.slice(1); };

  /* ---------- maskers ---------- */
  function canvas(from) {
    const c = document.createElement('canvas');
    c.width = c.height = MASK;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (from) g.drawImage(from, 0, 0);
    g.setTransform(PX, 0, 0, PX, MASK / 2, MASK / 2); // mm, midden = 0
    return [c, g];
  }
  function alphaOf(c) {
    const d = c.getContext('2d').getImageData(0, 0, MASK, MASK).data, a = new Uint8Array(MASK * MASK);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
    return a;
  }
  const raws = new WeakMap(); // masker -> afstandsveld en de laatst afgeronde versie
  function rawOf(l) {
    if (!l.mask) return null;
    let hit = raws.get(l.mask);
    if (!hit) raws.set(l.mask, hit = { sharp: Shape.distance(alphaOf(l.mask)) });
    const round = set.round / (board * l.s), key = round.toFixed(3) + '|' + l.s;
    if (hit.key !== key) { hit.key = key; hit.f = Shape.resize(Shape.soften(hit.sharp, round), l.s); }
    return hit.f;
  }
  function polar(g, r, steps = 240) {
    g.beginPath();
    for (let i = 0; i < steps; i++) {
      const t = i / steps * Math.PI * 2, q = r(t);
      g.lineTo(q * Math.sin(t), -q * Math.cos(t));
    }
    g.closePath();
  }
  const ngon = (n, R) => t => { const a = Math.PI * 2 / n, x = ((t + a / 2) % a) - a / 2; return R * Math.cos(a / 2) / Math.cos(Math.PI / n - Math.abs(x)); };
  const stamps = {
    Cirkel: g => polar(g, () => 45),
    Vierkant: g => { g.beginPath(); g.rect(-40, -40, 80, 80); },
    Driehoek: g => polar(g, ngon(3, 57)),
    Ster: g => { g.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 29 : 56, a = i * Math.PI / 5; g.lineTo(r * Math.sin(a), -r * Math.cos(a)); } g.closePath(); },
    Bloem: g => polar(g, t => 43 + 11 * Math.cos(6 * t)),
    Boon: g => polar(g, t => 42 + 9 * Math.cos(2 * t + .6) - 7 * Math.sin(t) + 3 * Math.cos(3 * t)),
  };
  function maskFrom(path, k = 1) { const [c, g] = canvas(); g.scale(k, k); path(g); g.fill('evenodd'); return c; }
  function moved(mask, turn, scale) {
    const [c, g] = canvas();
    g.rotate(turn); g.scale(scale, scale);
    g.drawImage(mask, -SIZE / 2, -SIZE / 2, SIZE, SIZE);
    return c;
  }

  // Het masker zoals het nu op het tekenvlak staat, dus met de vergroting erin.
  const baked = l => !l.mask || l.s === 1 ? l.mask : moved(l.mask, 0, l.s);

  /* ---------- grootte ---------- */
  const cm2 = i => (i < 0 ? model.poleArea : model.areas[i]) * model.board ** 2 / 100;
  // Past een laag niet meer op het tekenvlak, dan groeit het tekenvlak en krimpt de rest mee.
  function fit(l, extent) {
    const over = extent / (Shape.EDGE - 1.5);
    if (over <= 1) return;
    const k = Math.min(over, GMAX / board);
    board *= k;
    for (const o of [...layers, pole]) if (o.mask) o.s /= k;
    if (over > k) l.s *= k / over;
  }
  function setArea(i, target) {
    const l = at(i);
    if (!l.mask) {
      if (!model || i < 0) return;
      const k = Math.sqrt(target / cm2(i));
      l.s = model.sizes[i] * k;
      fit(l, Shape.extent(model.fields[i]) * k);
      return;
    }
    for (let n = 0; n < 4; n++) {
      const now = Shape.area(rawOf(l)) * board ** 2 / 100;
      l.s = Math.min(20, Math.max(.05, l.s * (now > .05 ? Math.sqrt(target / now) : 1.5)));
      if (Math.abs(now / target - 1) < .003) break;
      fit(l, Shape.extent(rawOf(l)));
    }
  }
  const setWide = mm => { board = Math.min(GMAX, Math.max(GMIN, mm * model.board / model.size)); };

  /* ---------- geschiedenis en opslag ---------- */
  const snapshot = () => ({ layers: layers.map(l => ({ ...l })), pole: { ...pole }, sel, board });
  function change(fn) {
    undo.push(snapshot());
    if (undo.length > 80) undo.shift();
    fn();
    sel = Math.max(low(), sel);
    refresh();
  }
  function doUndo() {
    const u = undo.pop();
    if (u) { ({ layers, pole, sel, board } = u); refresh(); }
  }
  let saveTimer;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const data = keep => JSON.stringify({ v: 2, set, sel, board, layers: [...layers, pole].map(l => ({
        h: l.h, s: l.s, png: l.mask && l.mask.toDataURL(),
        src: keep && l.src ? { ...l.src, img: l.src.alpha ? l.src.img.toDataURL() : l.src.img.toDataURL('image/jpeg', .85) } : null,
      })) });
      // Te vol door veel foto's: dan bewaren we alleen de vormen zelf.
      try { localStorage.setItem(STORE, data(true)); }
      catch (e) { try { localStorage.setItem(STORE, data(false)); } catch (e2) { console.warn('Opslaan in de browser lukt niet', e2); } }
    }, 400);
  }
  async function toCanvas(url) {
    const im = new Image(); im.src = url; await im.decode();
    const c = document.createElement('canvas'); c.width = c.height = MASK;
    c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0);
    return c;
  }
  async function load() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE));
      if (!d || !d.layers.length) return false;
      if (!d.v) d.layers.push({ h: 0 });
      const got = await Promise.all(d.layers.map(async l => ({
        h: l.h, s: l.s || 1, mask: l.png ? await toCanvas(l.png) : null,
        src: l.src ? { ...l.src, img: await toCanvas(l.src.img) } : null,
      })));
      for (const k of Object.keys(set)) if (typeof d.set[k] === typeof set[k]) set[k] = d.set[k];
      if (set.mode === 'flat') set.mode = 'stack';
      pole = got.pop(); layers = got; board = d.board || 1; sel = Math.max(low(), Math.min(d.sel, got.length - 1));
      return true;
    } catch (e) { return false; }
  }

  /* ---------- tekenvlak ---------- */
  const pad = $('pad'), pg = pad.getContext('2d');
  let stroke = null, cursor = null;

  function tint(field, grey, strength = 1, edge = .5) {
    const c = document.createElement('canvas'); c.width = c.height = N1;
    const g = c.getContext('2d'), im = g.createImageData(N1, N1);
    for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) {
      const o = ((N1 - 1 - j) * N1 + i) * 4;
      im.data[o] = im.data[o + 1] = im.data[o + 2] = grey;
      im.data[o + 3] = 255 * strength * Math.min(1, Math.max(0, edge - field[j * N1 + i] * 2));
    }
    g.putImageData(im, 0, 0);
    return c;
  }
  function trace(g, pts) { g.beginPath(); pts.forEach(p => g.lineTo(p[0], p[1])); }
  function eachTurn(g, fn) {
    for (let i = 0; i < set.sym; i++) { g.save(); g.rotate(i * 2 * Math.PI / set.sym); fn(); g.restore(); }
  }
  function paintStroke(g, live) {
    const free = tool === 'brush' || tool === 'erase';
    eachTurn(g, () => {
      trace(g, stroke);
      if (free) {
        g.lineWidth = set.brush / board; g.lineCap = g.lineJoin = 'round';
        if (stroke.length === 1) g.lineTo(stroke[0][0] + .01, stroke[0][1]);
        g.stroke();
      } else { g.closePath(); g.fill(); if (live) g.stroke(); }
    });
  }
  function drawPad() {
    const w = pad.clientWidth, dpr = devicePixelRatio || 1;
    if (!w) return;
    if (pad.width !== Math.round(w * dpr)) pad.width = pad.height = Math.round(w * dpr);
    const s = pad.width / SIZE, g = pg;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, pad.width, pad.height);
    g.setTransform(s, 0, 0, s, pad.width / 2, pad.width / 2);
    const hair = dpr / s, step = 10 / board; // een vak is 1 cm
    g.lineWidth = hair;
    for (let i = -Math.floor(60 / step); i * step <= 60; i++) {
      g.strokeStyle = i ? 'rgba(255,255,255,.13)' : 'rgba(255,255,255,.34)';
      g.beginPath(); g.moveTo(i * step, -60); g.lineTo(i * step, 60); g.moveTo(-60, i * step); g.lineTo(60, i * step); g.stroke();
    }
    const img = c => g.drawImage(c, -SIZE / 2, -SIZE / 2, SIZE, SIZE);
    const outline = i => {
      const L = model.line(i);
      g.beginPath();
      for (let k = 0; k < L.length; k += 4) { g.moveTo(L[k], -L[k + 1]); g.lineTo(L[k + 2], -L[k + 3]); }
      g.stroke();
    };
    if (model) {
      if (!(stroke && tool === 'new')) img(model.fill(sel));
      g.strokeStyle = '#fff'; g.lineWidth = 1.5 * hair; outline(sel);
    }
    // Hulplijnen keren om: wit op zwart en zwart op wit.
    g.globalCompositeOperation = 'difference';
    g.lineWidth = hair; g.strokeStyle = '#8c8c8c';
    if (model && sel > 0) outline(sel - 1);
    if (model && sel < 0) outline(0);
    if (model && model.pole && sel === 0) outline(-1);
    g.setLineDash([4 * hair, 4 * hair]); g.strokeStyle = '#aaa';
    g.beginPath(); g.arc(0, 0, 35 / board, 0, 7); g.stroke(); g.setLineDash([]);
    if (stroke) {
      const cut = tool === 'cut' || tool === 'erase';
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = cut ? 'rgba(0,0,0,.75)' : 'rgba(255,255,255,.75)';
      g.strokeStyle = tool === 'erase' ? 'rgba(0,0,0,.75)' : tool === 'brush' ? 'rgba(255,255,255,.75)' : '#fff';
      g.lineWidth = 1.5 * hair;
      paintStroke(g, true);
      if (tool === 'erase') { g.globalCompositeOperation = 'difference'; g.strokeStyle = '#fff'; dot(stroke[stroke.length - 1]); }
    } else if (cursor && (tool === 'brush' || tool === 'erase')) { g.strokeStyle = '#fff'; dot(cursor); }
    g.globalCompositeOperation = 'source-over';
    function dot(p) { g.lineWidth = hair; eachTurn(g, () => { g.beginPath(); g.arc(p[0], p[1], set.brush / board / 2, 0, 7); g.stroke(); }); }
  }
  const mm = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * SIZE - SIZE / 2, (e.clientY - r.top) / r.height * SIZE - SIZE / 2]; };
  // Eén aanraking tekent. Zodra er een Pencil gebruikt is, telt een vinger of handpalm niet meer mee.
  let finger = null, pencil = false;
  pad.addEventListener('pointerdown', e => {
    pencil = pencil || e.pointerType === 'pen';
    if (e.button || (pencil && e.pointerType === 'touch') || (stroke && e.pointerType !== 'pen')) return;
    e.preventDefault();
    pad.setPointerCapture(e.pointerId); finger = e.pointerId; stroke = [mm(e)]; drawPad();
  });
  pad.addEventListener('pointermove', e => {
    if (stroke ? e.pointerId !== finger : e.pointerType === 'touch') return;
    cursor = mm(e);
    if (stroke) for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) stroke.push(mm(c));
    drawPad();
  });
  pad.addEventListener('pointerleave', () => { cursor = null; drawPad(); });
  pad.addEventListener('pointercancel', e => { if (e.pointerId !== finger) return; stroke = null; drawPad(); });
  pad.addEventListener('pointerup', e => {
    if (!stroke || e.pointerId !== finger) return;
    if (e.pointerType !== 'mouse') cursor = null;
    const free = tool === 'brush' || tool === 'erase';
    const xs = stroke.map(p => p[0]), ys = stroke.map(p => p[1]);
    const big = Math.max(...xs) - Math.min(...xs) > 4 && Math.max(...ys) - Math.min(...ys) > 4;
    const old = at(sel).mask, cut = tool === 'cut' || tool === 'erase';
    if ((free || big) && !(cut && !old)) {
      const [c, g] = canvas(tool === 'new' ? null : baked(at(sel)));
      if (cut) g.globalCompositeOperation = 'destination-out';
      paintStroke(g, false);
      stroke = null;
      put(c);
    } else { stroke = null; drawPad(); }
  });
  const put = (mask, s = 1) => change(() => { Object.assign(at(sel), { mask: mask && alphaOf(mask).some(a => a > 127) ? mask : null, s, src: null }); });

  /* ---------- 3D ---------- */
  const view = $('view');
  const renderer = new THREE.WebGLRenderer({ canvas: view, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 5, 4000);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new THREE.RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .32;
  const sun = new THREE.DirectionalLight(0xffffff, 2.6);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .6; sun.shadow.radius = 5;
  scene.add(sun, sun.target);
  const tower = new THREE.Group(); tower.rotation.x = -Math.PI / 2; scene.add(tower);
  const glass = new THREE.Mesh(
    new THREE.LatheGeometry([[0, 0], [33, 0], [35, 2], [38, 95], [36.6, 95], [33.4, 6], [0, 6]].map(p => new THREE.Vector2(...p)), 72),
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: .2, roughness: .05, side: THREE.DoubleSide, depthWrite: false }));
  scene.add(glass);
  const orbit = new THREE.OrbitControls(cam, view);
  orbit.enableDamping = true; orbit.maxPolarAngle = Math.PI * .97; orbit.minDistance = 40; orbit.maxDistance = 2500;
  cam.position.set(150, 150, 270);

  let queued = false, fitted = 0;
  function draw3d() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (orbit.update()) draw3d(); renderer.render(scene, cam); }); } }
  orbit.addEventListener('change', draw3d);

  function place() {
    if (!model) return;
    const gap = set.mode === 'solid' ? 0 : set.explode;
    tower.children.forEach((m, i) => {
      m.position.z = model.parts[i].z + i * gap;
      const on = set.mode !== 'solid' && i === Math.max(0, sel);
      m.material.color.set(on ? 0xffffff : set.mode === 'solid' ? 0xd8d8d8 : 0x9c9c9c);
    });
    const top = model.total + gap * (model.parts.length - 1);
    const tray = model.parts[model.parts.length - 1].tray ? Math.min(set.depth, layers[layers.length - 1].h * .45) : 0;
    glass.visible = set.glass; glass.position.y = Math.max(top - tray, model.poleTop) + .3;
    const tall = Math.max(top, model.poleTop) + (set.glass ? 95 : 0), reach = Math.hypot(model.wide * 1.1, tall);
    if (Math.abs(reach - fitted) > .5) {
      // Kijkrichting behouden, afstand laten meeschalen met de toren.
      const dir = cam.position.clone().sub(orbit.target);
      const dist = fitted ? dir.length() * reach / fitted : reach * 2.15 / Math.min(1, cam.aspect * 1.05);
      orbit.target.set(0, tall / 2, 0);
      cam.position.copy(orbit.target).add(dir.setLength(dist));
      fitted = reach;
      sun.position.set(110, tall + 190, 130); sun.target.position.set(0, tall / 2, 0);
      const r = reach * .85, c = sun.shadow.camera;
      c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = 700 + tall * 2; c.updateProjectionMatrix();
    }
    draw3d();
  }
  function show() {
    tower.children.forEach(m => { m.geometry.dispose(); m.material.dispose(); });
    tower.clear();
    $('empty').hidden = !!model; glass.visible = false;
    if (!model) { draw3d(); return; }
    for (const p of model.parts) {
      const walls = new THREE.BufferGeometry();
      walls.setAttribute('position', new THREE.BufferAttribute(p.wallPos, 3));
      walls.setIndex(new THREE.BufferAttribute(p.wallIdx, 1));
      walls.computeVertexNormals();
      const W = p.wallPos.length, w = W / 3, C = p.capPos.length;
      const pos = new Float32Array(W + C), nor = new Float32Array(W + C);
      pos.set(p.wallPos); pos.set(p.capPos, W);
      nor.set(walls.attributes.normal.array); nor.set(p.capNor, W);
      const idx = new Uint32Array(p.wallIdx.length + C / 3);
      idx.set(p.wallIdx);
      for (let i = 0; i < C / 3; i++) idx[p.wallIdx.length + i] = w + i;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ roughness: .62 }));
      mesh.castShadow = mesh.receiveShadow = true;
      tower.add(mesh);
    }
    place();
  }
  new ResizeObserver(() => {
    const w = view.clientWidth, h = view.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); draw3d();
  }).observe(view);
  new ResizeObserver(drawPad).observe(pad);

  // Klik op een onderlegger om die laag te kiezen (slepen draait de toren).
  let down = null;
  view.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  view.addEventListener('pointerup', e => {
    if (!down || !model || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const r = view.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cam);
    const hit = ray.intersectObjects(tower.children)[0];
    if (!hit) return;
    let i = tower.children.indexOf(hit.object);
    if (set.mode === 'solid') { let z = hit.point.y; i = 0; while (i < layers.length - 1 && z > layers[i].h) z -= layers[i++].h; }
    pick(i);
  });

  /* ---------- berekenen ---------- */
  const spikeOf = P => P && { field: P, margin: set.margin, rise: set.rise };
  const options = (n, P) => ({ pole: spikeOf(P), n, scale: board, mode: set.mode === 'solid' ? 'solid' : set.tray ? 'stack' : 'flat', trans: set.trans / 100, heights: layers.map(l => l.h), rim: set.rim, depth: set.depth, clear: set.clear, topTray: set.tray });
  function compute(cells = 120) {
    const con = Shape.connect(layers.map(rawOf), board, layers.map(l => l.s), spiked() && pole.mask ? { field: rawOf(pole), collar: set.margin + 4 } : null);
    if (!con) { model = null; return; }
    const memo = fn => { const m = []; return i => m[i] || (m[i] = fn(i)); };
    const parts = Tower.build(con.fields, options(cells, con.pole));
    const lo = [0, 0], hi = [0, 0];
    for (const p of parts) for (let i = 0; i < p.wallPos.length; i += 3) for (let k = 0; k < 2; k++) {
      const v = p.wallPos[i + k];
      if (v < lo[k]) lo[k] = v; else if (v > hi[k]) hi[k] = v;
    }
    // Wat je op het tekenvlak ziet: de laag met het gat voor de paal er al uit.
    const seen = memo(i => i < 0 ? con.pole || con.fields[0].map(() => 99)
      : i && con.pole ? con.fields[i].map((v, o) => Math.max(v, set.margin / board - con.pole[o])) : con.fields[i]);
    model = {
      ...con, poleThick: con.pole ? -2 * board * con.pole.reduce((m, v) => Math.min(m, v), 0) : 0, parts, board, sizes: layers.map(l => l.s), areas: con.fields.map(Shape.area),
      poleArea: con.pole ? Shape.area(con.pole) : 0, poleTop: con.pole ? parts[0].top : 0,
      dims: [hi[0] - lo[0], hi[1] - lo[1]], size: Math.max(hi[0] - lo[0], hi[1] - lo[1]), wide: 2 * Math.max(-lo[0], -lo[1], hi[0], hi[1]), total: layers.reduce((s, l) => s + l.h, 0),
      fill: memo(i => tint(seen(i), 255, at(i).mask ? 1 : .3, 1)), // tot onder de omtreklijn
      thumb: memo(i => tint(seen(i), 255, at(i).mask ? 1 : .4)),
      line: memo(i => Shape.outline(seen(i))),
    };
  }

  /* ---------- bediening ---------- */
  const press = (box, key, val) => box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset[key] === String(val))));
  const hints = {
    new: 'Teken een omtrek. Die vervangt de vorm van deze laag.', add: 'Teken een omtrek om er een stuk bij te zetten.',
    cut: 'Teken een omtrek om er een stuk uit te snijden.', brush: 'Schilder materiaal erbij.', erase: 'Gum materiaal weg.',
  };
  const modeText = () => set.mode === 'solid'
    ? 'De hele toren is één massief stuk.' + (set.tray ? ' Bovenaan zit een bakje voor je glas.' : ' De bovenkant is vlak.')
    : set.tray ? 'Elke onderlegger heeft een bakje bovenaan en een voet onderaan die in het bakje eronder past.'
      : 'Alles is vlak. De lagen passen in vorm op elkaar, maar niets houdt ze op hun plaats.';
  function layout() {
    document.body.classList.toggle('big', set.big);
    $('swap').textContent = set.big ? 'Groot model' : 'Groot tekenen';
  }
  const busy = el => document.activeElement === el;
  function sync() {
    const n = layers.length, L = at(sel), isPole = sel < 0;
    $('count').textContent = n; $('less').disabled = n <= 1; $('more').disabled = n >= MAX;
    $('undo').disabled = !undo.length; $('copy').disabled = sel <= 0; $('clear').disabled = $('rot').disabled = !L.mask;
    const box = $('layers'), keep = box.contains(document.activeElement);
    box.textContent = '';
    for (let i = n - 1; i >= low(); i--) {
      const b = document.createElement('button'), num = document.createElement('span'), c = document.createElement('canvas');
      b.className = 'layer'; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(i === sel));
      b.setAttribute('aria-label', Name(i) + (at(i).mask ? '' : i < 0 ? ', leeg' : ', automatisch'));
      num.textContent = i < 0 ? 'Paal' : i + 1; c.width = c.height = 80;
      if (model) c.getContext('2d').drawImage(model.thumb(i), 0, 0, 80, 80);
      b.append(num, c); b.onclick = () => pick(i); box.append(b);
      if (i === sel) {
        requestAnimationFrame(() => { box.scrollTop = Math.max(0, Math.min(box.scrollTop, b.offsetTop - box.offsetTop - 4), b.offsetTop - box.offsetTop + b.offsetHeight - box.clientHeight + 4); });
        if (keep) b.focus({ preventScroll: true });
      }
    }
    press($('tools'), 'tool', tool); press($('mode'), 'mode', set.mode); press($('sym'), 'sym', set.sym);
    press($('exp'), 'exp', set.mode === 'solid' ? 'tower' : set.exp);
    let hint = `${Name(sel)}. ${hints[tool]}`;
    if (isPole) hint = L.mask ? `Paal. Teken het silhouet. Alle lagen krijgen een gat in deze vorm${set.margin ? `, rondom ${mmText(set.margin)} ruimer` : ''}.` : 'De paal is nog leeg. Teken het silhouet waar de lagen op schuiven.';
    else if (model && !L.mask) hint = `${Name(sel)} is leeg en krijgt automatisch een tussenvorm. Teken om die te vervangen.`;
    else if (model && sel >= 0 && model.helped[sel]) hint = `${Name(sel)}. Er is automatisch materiaal toegevoegd, zodat alles aan elkaar vastzit.`;
    $('hint').textContent = hint;
    $('brushRow').hidden = tool !== 'brush' && tool !== 'erase';
    $('shapeTitle').textContent = `Vorm van ${sel <= 0 && spiked() ? 'de ' : ''}${nameOf(sel)}`;
    $('source').hidden = !L.src;
    if (L.src) {
      press($('srcMode'), 'src', L.src.mode);
      $('srcMode').querySelector('[data-src=shape]').disabled = !L.src.alpha;
      $('thr').value = L.src.thr; $('thr').previousElementSibling.querySelector('output').textContent = L.src.thr + '%';
      $('fill').checked = L.src.fill;
    }
    $('tray').checked = set.tray; $('joint').hidden = !set.tray; $('clearRow').hidden = set.mode === 'solid';
    $('modeInfo').textContent = modeText(); $('explodeRow').hidden = set.mode === 'solid'; $('glass').checked = set.glass;
    const show = (el, v, text) => { el.value = v; const o = el.parentNode.querySelector('output'); if (o) o.textContent = text; };
    document.querySelectorAll('[data-key]').forEach(el => { const k = el.dataset.key; show(el, set[k], units[k](set[k])); });
    show($('hAll'), layers[0].h, layers.every(l => l.h === layers[0].h) ? mmText(layers[0].h) : 'gemengd');
    $('hOneRow').hidden = isPole; show($('hOne'), L.h, mmText(L.h)); $('hOneLabel').textContent = `Dikte ${nameOf(sel)}`;
    $('areaLabel').textContent = `Oppervlakte ${nameOf(sel)}`;
    $('spikeGroup').hidden = set.mode === 'solid'; $('spike').checked = set.spike; $('spike').disabled = n < 2; $('spikeSet').hidden = !spiked();
    $('thin').hidden = !(model && model.poleArea && model.poleThick < 8);
    for (const [id, v] of [['area', model && cm2(sel)], ['wide', model && model.size]]) {
      $(id).disabled = $(id + 'Num').disabled = !model;
      if (!model) continue;
      if (!busy($(id))) $(id).value = v;
      if (!busy($(id + 'Num'))) $(id + 'Num').value = id === 'area' ? v.toFixed(1) : Math.round(v);
    }
    $('sameArea').hidden = isPole; $('sameArea').disabled = !model || n < 2;
    $('export').disabled = !model; $('export').textContent = ready ? 'Bewaar STL' : 'Exporteer STL';
    $('exp').querySelectorAll('button').forEach(b => { b.disabled = set.mode === 'solid' && b.dataset.exp !== 'tower'; });
    const facts = model ? [['Lagen', spiked() ? `${n - 1} + houder` : n], ['Hoogte', mmText(Math.max(model.total, model.poleTop))], ['Breedte', `${Math.round(model.dims[0])} × ${Math.round(model.dims[1])} mm`], [Name(sel), `${nl(Math.round(cm2(sel) * 10) / 10)} cm²`]] : [];
    $('facts').replaceChildren(...facts.flatMap(([a, b]) => { const t = document.createElement('dt'), d = document.createElement('dd'); t.textContent = a; d.textContent = b; return [t, d]; }));
  }
  function refresh(cells) { ready = null; compute(cells); sync(); drawPad(); show(); save(); }
  // Tijdens het schuiven een grover model, even later het fijne.
  let soonId = 0, fineId = 0;
  function soon() {
    clearTimeout(fineId);
    if (!soonId) soonId = requestAnimationFrame(() => {
      soonId = 0; refresh(layers.length > 5 ? 60 : 120);
      if (layers.length > 5) { clearTimeout(fineId); fineId = setTimeout(refresh, 200); }
    });
  }
  function pick(i) { ready = null; sel = Math.max(low(), i); sync(); drawPad(); place(); save(); }

  // Een paal begint een stuk kleiner dan een onderlegger.
  const startSize = i => Math.min(1, 1 / board) * (i < 0 ? .3 : 1);
  for (const name of Object.keys(stamps)) {
    const b = document.createElement('button'); b.textContent = name; b.onclick = () => put(maskFrom(stamps[name]), startSize(sel)); $('stamps').append(b);
  }
  for (const n of [1, 2, 3, 4, 5, 6, 8]) {
    const b = document.createElement('button'); b.textContent = n === 1 ? 'Uit' : n + '×'; b.dataset.sym = n;
    b.onclick = () => { set.sym = n; sync(); drawPad(); save(); }; $('sym').append(b);
  }
  const blank = () => ({ mask: null, h: layers[layers.length - 1].h, s: 1, src: null });
  $('tools').onclick = e => { const t = e.target.dataset.tool; if (t) { tool = t; sync(); drawPad(); } };
  $('mode').onclick = e => { const m = e.target.dataset.mode; if (m) { set.mode = m; sel = Math.max(low(), sel); refresh(); } };
  $('undo').onclick = doUndo;
  $('swap').onclick = () => { set.big = !set.big; layout(); save(); };
  $('less').onclick = () => change(() => { layers.pop(); sel = Math.min(sel, layers.length - 1); });
  $('more').onclick = () => change(() => { layers.push(blank()); sel = layers.length - 1; });
  $('copy').onclick = () => {
    const from = layers[sel - 1];
    if (from.mask) change(() => { Object.assign(layers[sel], { mask: from.mask, s: from.s, src: from.src }); });
    else if (model) put(maskFromField(model.fields[sel - 1]));
  };
  function maskFromField(f) { const [c, g] = canvas(); g.drawImage(tint(f, 0), -SIZE / 2, -SIZE / 2, SIZE, SIZE); return c; }
  $('rot').onclick = () => put(moved(baked(at(sel)), Math.PI / 12, 1));
  $('clear').onclick = () => put(null);
  $('random').onclick = () => change(() => {
    const lobes = 2 + Math.floor(Math.random() * 5), amp = 6 + Math.random() * 8, twist = (Math.random() - .5) * 1.4;
    const a = Math.random() * 6, b = Math.random() * 6;
    layers.forEach((l, i) => {
      const t = i / Math.max(1, layers.length - 1), R = 40 + 5 * Math.sin(a + t * 5), A = amp * (.35 + .65 * Math.sin(b + t * 4) ** 2);
      l.mask = maskFrom(g => polar(g, q => R + A * Math.cos(lobes * q + i * twist) + 4 * Math.sin(q + a + i * .5))); l.s = 1; l.src = null;
    });
  });
  document.querySelectorAll('[data-key]').forEach(el => el.addEventListener('input', () => {
    const k = el.dataset.key; set[k] = +el.value;
    if (k === 'explode') { sync(); place(); save(); } else if (k === 'brush') { sync(); drawPad(); save(); } else soon();
  }));
  // Schuif of getalveld dat lagen of tekenvlak verandert: één stap per sleepbeweging in ongedaan maken.
  const edit = (el, apply, live = true) => {
    let before = null;
    const run = () => { const v = parseFloat(el.value); if (Number.isFinite(v)) { before = before || snapshot(); apply(v); soon(); } };
    if (live) el.addEventListener('input', run);
    el.addEventListener('change', () => { if (!live) { run(); el.blur(); } if (before) undo.push(before); before = null; sync(); });
  };
  const clamp = (v, el) => Math.min(+el.max, Math.max(+el.min, v));
  edit($('hAll'), v => layers.forEach(l => { l.h = v; }));
  edit($('hOne'), v => { layers[sel].h = v; });
  edit($('area'), v => setArea(sel, v)); edit($('areaNum'), v => setArea(sel, clamp(v, $('areaNum'))), false);
  edit($('wide'), setWide); edit($('wideNum'), v => setWide(clamp(v, $('wideNum'))), false);
  for (const id of ['areaNum', 'wideNum']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  $('sameArea').onclick = () => change(() => {
    // Getekende lagen eerst: de lege lagen volgen daaruit.
    const goal = cm2(sel);
    layers.forEach((l, i) => { if (l.mask) setArea(i, goal); });
    if (layers.some(l => !l.mask)) { compute(60); layers.forEach((l, i) => { if (!l.mask) setArea(i, goal); }); }
  });
  $('spike').onchange = e => {
    set.spike = e.target.checked;
    if (set.spike && !pole.mask) pole = { ...pole, mask: maskFrom(stamps.Boon), s: startSize(-1), src: null };
    sel = set.spike ? low() : Math.max(0, sel);
    refresh();
  };
  $('drawPole').onclick = () => { pick(-1); pad.scrollIntoView({ block: 'nearest' }); };
  $('tray').onchange = e => { set.tray = e.target.checked; refresh(); };
  $('glass').onchange = e => { set.glass = e.target.checked; place(); save(); };
  $('exp').onclick = e => { if (e.target.dataset.exp) { ready = null; set.exp = e.target.dataset.exp; sync(); save(); } };

  /* ---------- afbeeldingen ---------- */
  async function importFiles(list) {
    const files = [...list], got = [], bad = [];
    if (!files.length) return;
    $('importInfo').textContent = 'Bezig met invoegen…';
    for (const f of files) {
      try { const src = await Import.read(f); got.push({ src, mask: Import.mask(src) }); }
      catch (e) { bad.push(f.name); }
    }
    if (got.length) change(() => {
      got.slice(0, MAX - sel).forEach((g, k) => {
        if (!at(sel + k)) layers.push(blank());
        Object.assign(at(sel + k), { mask: g.mask, src: g.src, s: startSize(sel + k) });
      });
    });
    const left = got.length - (MAX - sel);
    $('importInfo').textContent = bad.length ? `Niet gelukt: ${bad.join(', ')}. Gebruik PNG, JPG of SVG. Een PDF of AI-bestand bewaar je eerst als SVG.`
      : left > 0 ? `${left} bestanden pasten er niet meer bij: ${MAX} lagen is het maximum.`
      : 'Regel de vorm met de drempel. Zodra je erin tekent of gumt, ligt de drempel vast.';
  }
  $('importBtn').onclick = () => $('file').click();
  $('file').onchange = e => { importFiles(e.target.files); e.target.value = ''; };
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); pad.classList.add('drop'); } });
  addEventListener('dragleave', e => { if (!e.relatedTarget) pad.classList.remove('drop'); });
  addEventListener('drop', e => { if (hasFiles(e)) { e.preventDefault(); pad.classList.remove('drop'); importFiles(e.dataTransfer.files); } });
  const reSource = part => { const l = at(sel); l.src = { ...l.src, ...part }; l.mask = Import.mask(l.src); };
  edit($('thr'), v => reSource({ thr: v }));
  $('fill').onchange = e => change(() => reSource({ fill: e.target.checked }));
  $('srcMode').onclick = e => {
    const mode = e.target.dataset.src, old = at(sel).src.mode;
    if (!mode || mode === old) return;
    // Donker en licht zijn elkaars omgekeerde, dus de drempel klapt mee om.
    change(() => reSource({ mode, thr: mode === 'shape' || old === 'shape' ? 50 : 100 - at(sel).src.thr }));
  };
  addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.target.type !== 'number' && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
    if (e.target.closest?.('#layers') && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault(); pick(Math.max(low(), Math.min(layers.length - 1, sel + (e.key === 'ArrowUp' ? 1 : -1))));
    }
  });

  /* ---------- export ---------- */
  async function exportStl(kind) {
    const parts = Tower.build(model.fields, options(240, model.pole)), T = Tower.triangles;
    let chunks, name;
    if (kind === 'tower') { chunks = parts.map(p => T(p, 0, 0, p.z)); name = 'toren'; }
    else if (kind === 'one') { const p = parts[Math.max(0, sel)]; chunks = [T(p, 0, 0, p.foot)]; name = nameOf(Math.max(0, sel)).replace(' ', '-'); }
    else {
      const cols = Math.ceil(Math.sqrt(parts.length)), step = Math.ceil(model.wide) + 6;
      chunks = parts.map((p, i) => T(p, (i % cols) * step, Math.floor(i / cols) * step, p.foot)); name = 'onderleggers';
    }
    const blob = new Blob([Tower.stl(chunks)], { type: 'model/stl' });
    name += '.stl';
    // Als Claude-pagina bewaart de app het bestand; in een gewone browser is het een download.
    const saver = window.claude ? await window.claude.use('downloads') : null;
    if (saver) { await saver.save({ filename: name, data: blob }); return; }
    // Op een iPad of telefoon: het deelmenu, met daarin Bewaar in Bestanden en AirDrop.
    const file = new File([blob], name, { type: 'model/stl' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) { await share(file); return; }
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  // Duurt het rekenen te lang, dan wil iOS een nieuwe tik voor het deelmenu. Het bestand ligt dan klaar.
  async function share(file) {
    ready = null;
    try { await navigator.share({ files: [file] }); }
    catch (err) {
      if (err.name === 'AbortError') return;
      if (err.name !== 'NotAllowedError') throw err;
      ready = file;
      $('exportInfo').textContent = 'Je STL is klaar. Tik nog eens op de knop om hem te bewaren.';
    }
  }
  $('export').onclick = e => {
    if (ready) { $('exportInfo').textContent = ''; share(ready).then(sync, () => { $('exportInfo').textContent = 'Bewaren is niet gelukt. Probeer het opnieuw.'; sync(); }); return; }
    const b = e.target, text = 'Exporteer STL'; b.textContent = 'Bezig…'; b.disabled = true;
    $('exportInfo').textContent = '';
    setTimeout(async () => {
      try { await exportStl(set.mode === 'solid' ? 'tower' : set.exp); }
      catch (err) { if (err.code !== 'declined') $('exportInfo').textContent = 'Bewaren is hier niet gelukt. Probeer het opnieuw, of open de app in een gewone browser.'; }
      finally { b.textContent = ready ? 'Bewaar STL' : text; b.disabled = false; }
    }, 30);
  };

  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !window.claude) navigator.serviceWorker.register('sw.js').catch(() => {});

  load().then(ok => {
    if (!ok) {
      const demo = ['Vierkant', null, 'Bloem', null, 'Driehoek', 'Cirkel'];
      layers = demo.map(n => ({ h: 10, s: 1, src: null, mask: n && maskFrom(stamps[n]) })); sel = 2;
    }
    layout(); refresh(); $('panel').inert = false;
  });
})();
