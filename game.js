/* THE LAST WAR — realistic 3D samurai combat game (player vs AI)
   Three.js (vendored locally) + WebAudio. Blood effects, dynamic ground splatter,
   procedural 3D samurai rigs. No build step. Vercel-ready static site. */
'use strict';

/* Storage that can never throw: localStorage is blocked inside sandboxed
   iframes and private mode, and an uncaught throw here used to stop the
   whole script before the 3D render loop was ever scheduled (empty arena). */
const store = {
  get(key, dflt) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : dflt; }
    catch (e) { return dflt; }
  },
  set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
};

/* ---- Boot loader ----
   Progress reflects real startup milestones (script parsed, world built,
   physics ready, first frames rendered) with eased motion toward each target,
   never a fake timer. Compositor-only CSS animation, so it stays smooth even
   while the main thread is busy parsing the bundle. */
const Loader = {
  el: null, fill: null, pct: null, tipEl: null,
  value: 0, target: 0.06, raf: 0, tipTimer: 0, tipI: 0, startedAt: 0, phase: 'loading', lastTick: 0,
  tips: [
    'Tap the block button as the blade lands to parry — a last-instant parry is a counter.',
    'Empty stamina means you cannot block.',
    'Double-tap A / D to dash straight through a cut.',
    'The ronin reads your habits. Never cut the same way three times.',
    'Duels won unlock the Blackened steel, Wandering ronin and more.',
    'A low sweep beats a jumper. A high cut beats a croucher.'
  ],
  init() {
    this.el = document.getElementById('loader');
    if (!this.el) return;
    this.fill = document.getElementById('loaderFill');
    this.pct = document.getElementById('loaderPct');
    this.tipEl = document.getElementById('loaderTip');
    this.startedAt = performance.now();
    this.setTarget(0.18);
    let ti = 0;
    this.tipTimer = setInterval(() => {
      if (!this.tipEl) return;
      ti = (ti + 1) % this.tips.length;
      const el = this.tipEl;
      el.classList.add('loader-tip-out');
      setTimeout(() => { el.textContent = Loader.tips[ti]; el.classList.remove('loader-tip-out'); }, 230);
    }, 3400);
    this.lastTick = performance.now();
    const tick = () => {
      // time-based easing: convergence speed must not depend on the frame rate
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.lastTick) / 1000);
      this.lastTick = now;
      const prev = this.value;
      this.value += (this.target - this.value) * (1 - Math.exp(-dt * 6));
      if (Math.abs(this.target - this.value) < 0.002) this.value = this.target;
      if (prev !== this.value) {
        if (this.fill) this.fill.style.transform = 'scaleX(' + this.value.toFixed(4) + ')';
        if (this.pct) this.pct.textContent = Math.round(this.value * 100) + '%';
      }
      if (this.phase === 'finishing' && this.value >= 0.985) { this.finish(); return; }
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  },
  setTarget(v) { this.target = Math.max(this.target, Math.min(1, v)); },
  /* ease to 100%, brief beat so the player sees it complete, then fade */
  hide() {
    if (this.phase !== 'loading') return;
    this.phase = 'finishing';
    this.setTarget(1);
    clearInterval(this.tipTimer);
  },
  finish() {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.value = 1; cancelAnimationFrame(this.raf); clearInterval(this.tipTimer);
    if (this.fill) this.fill.style.transform = 'scaleX(1)';
    if (this.pct) this.pct.textContent = '100%';
    if (!this.el) return;
    // avoid a jarring flash on very fast loads, never hold a slow one
    const wait = Math.max(0, 600 - (performance.now() - this.startedAt));
    setTimeout(() => {
      this.el.classList.add('loader-done');
      setTimeout(() => { if (this.el) this.el.classList.add('hidden'); }, 620);
    }, wait);
  }
};
Loader.init();

/* ================= Unlockables =================
   Nothing extra to lose: unlocks are worked out from the career record and the
   best survival run, so wins earned before this update already count. Kept in
   memory too, so blocked storage still works for the length of a visit. */
const UNLOCKS = {
  katana: [
    { id: 'steel', name: 'Polished steel', how: 'Yours from the start', wins: 0,
      blade: 0xd3dbe4, edge: 0xeef3f8, rough: 0.14, wrap: null, fitting: 0x2b2f36, grip: 0x14161a },
    { id: 'kuro', name: 'Blackened steel', how: 'Win 1 duel', wins: 1,
      blade: 0x3a3f49, edge: 0xdfe6ee, rough: 0.34, wrap: 0x23252b, fitting: 0x17181c, grip: 0xd8cfc0 },
    { id: 'damascus', name: 'Folded Damascus', how: 'Win 3 duels', wins: 3,
      blade: 0xffffff, edge: 0xf2f6fa, rough: 0.24, wrap: 0x1f3a5f, fitting: 0x4a4038, grip: 0xe9e2d0, folded: true },
    { id: 'shogun', name: "Shogun's gift", how: 'Defeat 5 challengers in one survival run', best: 5,
      blade: 0xe6e9ee, edge: 0xffffff, rough: 0.08, wrap: 0x8a1420, fitting: 0xd7a93a, grip: 0xf1e9da }
  ],
  outfit: [
    { id: 'indigo', name: 'Indigo keikogi', how: 'Yours from the start', wins: 0, kimono: 0x233149, hakama: 0x1a2233, obi: 0xb08d3f, armor: 0x1a2233 },
    { id: 'hemp', name: 'Wandering ronin', how: 'Win 2 duels', wins: 2, kimono: 0x8a7f6a, hakama: 0x3d352b, obi: 0x4a3426, armor: 0x3f2a18 },
    { id: 'shinobi', name: 'Night shinobi', how: 'Defeat 3 challengers in one survival run', best: 3, kimono: 0x15161b, hakama: 0x0e0f13, obi: 0x5a1620, armor: 0x101116 },
    { id: 'daimyo', name: 'White daimyo', how: 'Win 5 duels', wins: 5, kimono: 0xd9d4c8, hakama: 0x6e1218, obi: 0xd7a93a, armor: 0x7a141a }
  ],
  arena: [{ id: 'snow', name: 'Winter courtyard', how: 'Win 3 duels', wins: 3 }]
};
const Progress = {
  data: null,
  load() {
    if (!this.data) {
      const rec = store.get('bladeDuel', { w: 0, l: 0 });
      this.data = { wins: rec.w || 0, losses: rec.l || 0, best: store.get('bladeSurvival', 0) || 0,
        loadout: Object.assign({ katana: 'steel', outfit: 'indigo' }, store.get('bladeLoadout', {})) };
    }
    return this.data;
  },
  has(item) { const d = this.load(); return item.best ? d.best >= item.best : d.wins >= (item.wins || 0); },
  unlocked() {
    const out = [];
    Object.keys(UNLOCKS).forEach(k => UNLOCKS[k].forEach(it => { if (this.has(it)) out.push(it.name); }));
    return out;
  },
  recordDuel(won) {
    const d = this.load();
    if (won) d.wins++; else d.losses++;
    store.set('bladeDuel', { w: d.wins, l: d.losses });
  },
  recordSurvival(n) { const d = this.load(); if (n > d.best) { d.best = n; store.set('bladeSurvival', n); } },
  equipped(kind) {
    const it = UNLOCKS[kind].find(x => x.id === this.load().loadout[kind]);
    return it && this.has(it) ? it : UNLOCKS[kind][0];
  },
  equip(kind, id) {
    const it = (UNLOCKS[kind] || []).find(x => x.id === id);
    if (!it || !this.has(it)) return false;
    this.load().loadout[kind] = id; store.set('bladeLoadout', this.data.loadout);
    return true;
  }
};

/* ================= Final-blow replay =================
   Remembers every joint of both fighters for a couple of seconds either side of
   the killing cut, then plays exactly that back from a different camera. It is a
   recording of what happened, not a second simulation. */
const Replay = {
  BEFORE: 2.0, AFTER: 1.9,
  frames: [], koT: -1, koX: 0, facing: 1, winX: 0,
  active: false, t: 0, angle: 0, orbit: 0, bled: false, hold: 0,
  ANGLES: ['Over the shoulder', 'From the gravel', 'From above'],
  clear() { this.frames.length = 0; this.koT = -1; },
  mark(x, facing, winX) { if (this.koT < 0) { this.koT = Game.time; this.koX = x; this.facing = facing || 1; this.winX = winX; } },
  ready() { return this.koT >= 0 && this.frames.length > 10; },
  nodes(f) {
    const r = f.rig, root = f.ext ? f.ext.root : r.group;
    if (!f.replayNodes || f.replayRoot !== root) {
      const list = [];
      root.traverse(o => list.push(o));
      if (!f.ext && r.sword && list.indexOf(r.sword) < 0) r.sword.traverse(o => list.push(o));
      if (r.contact) list.push(r.contact);
      f.replayNodes = list; f.replayRoot = root;
    }
    return f.replayNodes;
  },
  shot(f) {
    const list = this.nodes(f), v = new Float32Array(list.length * 10), vis = new Uint8Array(list.length);
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      o.position.toArray(v, i * 10); o.quaternion.toArray(v, i * 10 + 3); o.scale.toArray(v, i * 10 + 7);
      vis[i] = o.visible ? 1 : 0;
    }
    const tr = (f.ext && f.ext.trail) || f.rig.trail;
    return { v, vis, loose: !!f.rig.drop, x: f.x,
      trail: tr && tr.mesh.visible ? { pos: tr.geo.attributes.position.array.slice(), count: tr.geo.drawRange.count } : null };
  },
  record() {
    if (this.active || !Game.player.rig) return;
    if (this.koT >= 0 && Game.time > this.koT + this.AFTER) return;    // clip is complete
    this.frames.push({ t: Game.time, p: this.shot(Game.player), e: this.shot(Game.enemy) });
    if (this.koT < 0) while (this.frames.length && this.frames[0].t < Game.time - this.BEFORE) this.frames.shift();
  },
  apply(f, a, b, k) {
    const list = this.nodes(f), r = f.rig, q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v2 = new THREE.Vector3();
    if (r.sword) {
      const want = a.loose ? scene : r.handR;
      if (r.sword.parent !== want) want.add(r.sword);
      if (a.loose !== b.loose) k = 0;                  // different spaces: don't blend across the drop
    }
    const n = Math.min(list.length, a.vis.length);
    for (let i = 0; i < n; i++) {
      const o = list[i], j = i * 10;
      o.position.fromArray(a.v, j).lerp(v2.fromArray(b.v, j), k);
      q.fromArray(a.v, j + 3).slerp(q2.fromArray(b.v, j + 3), k); o.quaternion.copy(q);
      o.scale.fromArray(a.v, j + 7).lerp(v2.fromArray(b.v, j + 7), k);
      o.visible = !!a.vis[i];
    }
    const tr = (f.ext && f.ext.trail) || r.trail;
    if (tr) {
      tr.mesh.visible = !!a.trail;
      if (a.trail) {
        tr.geo.attributes.position.array.set(a.trail.pos); tr.geo.attributes.position.needsUpdate = true;
        tr.geo.setDrawRange(0, a.trail.count);
      }
    }
  },
  seek(t) {
    const fr = this.frames;
    let i = 0;
    while (i < fr.length - 2 && fr[i + 1].t <= t) i++;
    const a = fr[i], b = fr[Math.min(i + 1, fr.length - 1)];
    const k = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
    this.apply(Game.player, a.p, b.p, k);
    this.apply(Game.enemy, a.e, b.e, k);
  },
  rewind() { this.t = this.frames[0].t; this.bled = false; this.hold = 0; this.orbit = 0; this.seek(this.t); },
  start() {
    if (this.active || !this.ready() || Game.mode !== 'over') return false;
    this.active = true; this.angle = 0; Game.mode = 'replay';
    $('gameover').classList.add('hidden'); $('hud').classList.add('hidden');
    $('replayBar').classList.remove('hidden');
    this.paint(); this.rewind();
    return true;
  },
  next() { if (!this.active) return; this.angle = (this.angle + 1) % this.ANGLES.length; this.paint(); this.rewind(); },
  paint() { $('replayAngle').textContent = this.ANGLES[this.angle]; },
  stop() {
    if (!this.active) return;
    const last = this.frames[this.frames.length - 1];
    this.apply(Game.player, last.p, last.p, 0); this.apply(Game.enemy, last.e, last.e, 0);
    this.active = false; Game.mode = 'over'; Lens.focusAt = 0; camState.init = false;
    $('replayBar').classList.add('hidden'); $('gameover').classList.remove('hidden'); $('hud').classList.remove('hidden');
  },
  /* one rendered frame: advance the clip (slowest around the cut) and aim the camera */
  update(dt) {
    const end = this.frames[this.frames.length - 1].t;
    const near = Math.abs(this.t - this.koT) < 0.3;
    const rate = near ? 0.18 : 0.7;
    if (this.t < end) {
      this.t = Math.min(end, this.t + dt * rate);
      this.seek(this.t);
    } else if ((this.hold += dt) > 1.4) { this.stop(); return 0; }
    this.orbit += dt;
    if (!this.bled && this.t >= this.koT) {
      this.bled = true;
      spawnBlood(this.koX, 1.15, 0, this.facing, 110, 5);
      Sound.ko();
    }
    const after = Math.max(0, Math.min(1, (this.t - this.koT) / 1.2));
    const bodyX = this.koX + this.facing * 0.45 * after, f = this.facing;
    let lx = bodyX, ly = 1.1 - 0.75 * after, x, y, z;
    if (this.angle === 0) {            // behind the winner's shoulder
      x = this.winX - f * (2.1 + 0.6 * after); y = 1.9 + 0.35 * after; z = 1.7 + 1.3 * after + this.orbit * 0.04;
      lx = bodyX - f * 0.45 * after; ly = 1.1 - 0.6 * after;
    } else if (this.angle === 1) {     // ankle height, circling the fall
      const a = f * (1.05 - this.orbit * 0.12);
      x = bodyX + Math.sin(a) * 3.2; y = 0.32; z = Math.cos(a) * 3.2; ly = 0.95 - 0.7 * after;
    } else {                           // crane shot
      const a = -0.9 + this.orbit * 0.16;
      x = bodyX + Math.sin(a) * 2.8; y = 3.7; z = Math.cos(a) * 2.8; ly = 0.5 - 0.3 * after;
    }
    camera.position.set(x, y, z); camera.lookAt(lx, ly, 0);
    Lens.focusAt = Math.hypot(x - lx, y - ly, z);
    return dt * rate;
  }
};

/* ================= Renderer / Scene ================= */
const canvas = document.getElementById('game');
let renderer, scene, camera, webglOK = true;
try {
  if (!window.THREE) throw new Error('three.js failed to load');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (e) {
  webglOK = false;
  document.getElementById('webglError').classList.remove('hidden');
}
if (webglOK) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  // filmic response: highlights roll off instead of clipping to white
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x9b5f52, 24, 115); // warm evening haze
  camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 200);
  camera.position.set(0, 2.5, 9);
}
function frameCamera() {
  // Keep both fighters visible at any aspect ratio (portrait phones pull back / widen FOV)
  const aspect = camera.aspect || 16 / 9;
  camera.fov = aspect < 1 ? 58 : 44;   // longer lens: flatter, less "gamey" perspective
  const halfW = 4.4; // meters of arena width to keep on screen
  const dist = clamp(halfW / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect), 5.9, 21);
  camera.userData.dist = dist;
  camera.updateProjectionMatrix();
}
function resizeRenderer() {
  if (!webglOK) return;
  const w = canvas.clientWidth || window.innerWidth || 960, h = canvas.clientHeight || window.innerHeight || 540;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  frameCamera();
}
window.addEventListener('resize', resizeRenderer);
window.addEventListener('load', resizeRenderer);

/* ================= Audio (synthesized) ================= */
const Sound = {
  ctx: null, muted: false,
  ensure() { if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch(e){} } if (this.ctx && this.ctx.state === 'suspended' && !this.muted) this.ctx.resume(); },
  tone(freq, dur, type, vol, slideTo) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || 'square'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol || 0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.bus('sfx') || this.ctx.destination); o.start(t); o.stop(t + dur);
  },
  noise(dur, vol, freq, q) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime, len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 1200; f.Q.value = q || 1;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol || 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.bus('sfx') || this.ctx.destination); src.start(t);
  },
  panner(x) {
    if (!this.ctx || typeof this.ctx.createStereoPanner !== 'function') return null;
    try { const p = this.ctx.createStereoPanner(); p.pan.value = clamp((x || 0) / 6, -0.75, 0.75); return p; }
    catch (e) { return null; }
  },
  destFor(x, kind) {
    const bus = this.bus(kind || 'sfx') || (this.ctx && this.ctx.destination);
    const pan = (x !== undefined) ? this.panner(x) : null;
    if (pan && bus) { pan.connect(bus); return pan; }
    return bus;
  },
  metalRing(baseFreq, dur, vol, x) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const dest = this.destFor(x, 'sfx');
    if (!dest) return;
    // forged steel resonates with inharmonic partials rather than a square wave
    const ratios = [1.0, 2.756, 5.404, 8.933];
    const gains = [0.42, 0.30, 0.18, 0.10];
    const decays = [1.0, 0.72, 0.48, 0.32];
    const jitter = rand(0.96, 1.04);
    for (let i = 0; i < ratios.length; i++) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = i % 2 === 0 ? 'sine' : 'triangle';
      o.frequency.setValueAtTime(baseFreq * ratios[i] * jitter, t);
      g.gain.setValueAtTime(Math.max(0.001, (vol || 0.18) * gains[i]), t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + dur * decays[i]);
      o.connect(g).connect(dest);
      o.start(t); o.stop(t + dur * decays[i] + 0.02);
    }
    this.noise(0.045, (vol || 0.18) * 0.75, baseFreq * 3.4, 2.4);
  },
  /* air cut by a passing blade: swells, peaks in pitch, then falls away */
  sweep(dur, vol, low, high, q) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime, len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q || 1.6;
    f.frequency.setValueAtTime(low, t);
    f.frequency.exponentialRampToValueAtTime(high, t + dur * 0.55);
    f.frequency.exponentialRampToValueAtTime(low * 0.8, t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.bus('sfx') || this.ctx.destination); src.start(t);
  },
  clang(x) { this.metalRing(rand(1180, 1460), 0.26, 0.22, x); this.tone(rand(150, 180), 0.09, 'sine', 0.18, 70); },
  parry(x) { this.metalRing(rand(1680, 1860), 0.58, 0.30, x); this.noise(0.06, 0.16, 4200, 2.8); },
  hit(x) { this.tone(78, 0.18, 'sine', 0.22, 38); this.noise(0.12, 0.3, rand(420, 620), 0.8); this.tone(rand(135, 175), 0.12, 'sine', 0.25, 65); if (x !== undefined) this.noise(0.07, 0.09, 260, 0.6); },
  bloodHit(x) { this.noise(0.18, 0.35, rand(310, 420), 0.6); this.tone(rand(108, 132), 0.16, 'sine', 0.3, 52); this.noise(0.1, 0.16, rand(1500, 2100), 1.5); },
  ko() { this.tone(90, 0.6, 'sawtooth', 0.3, 40); this.noise(0.5, 0.3, 300, 0.5); },
  jump() { this.tone(300, 0.12, 'sine', 0.08, 520); },
  click() { this.tone(rand(660, 740), 0.045, 'triangle', 0.07, 520); },
  /* --- combat --- */
  swing(kind) {
    if (kind === 'heavy' || kind === 'overhead') { this.sweep(0.36, 0.5, 180, 900, 1.3); this.tone(150, 0.22, 'triangle', 0.05, 90); }
    else if (kind === 'dash') this.sweep(0.24, 0.42, 600, 2600);
    else if (kind === 'low') this.sweep(0.22, 0.4, 260, 1300);
    else this.sweep(0.19, 0.38, rand(420, 520), rand(1700, 2100));
  },
  whiff() { this.noise(0.12, 0.1, rand(2000, 2400), 1.2); },
  fail() { this.tone(220, 0.09, 'triangle', 0.06, 150); },
  dodge() { this.noise(0.14, 0.14, 700, 1.1); this.tone(420, 0.1, 'sine', 0.05, 260); },
  exhaust() { this.noise(0.35, 0.12, 520, 0.5); },
  guardBreak(x) { this.metalRing(rand(680, 780), 0.48, 0.32, x); this.noise(0.28, 0.26, 1100, 1.2); },
  counter() { this.metalRing(2100, 0.36, 0.2, 0); },
  bloodHeavy(x) { this.bloodHit(x); this.tone(70, 0.34, 'sine', 0.26, 40); this.noise(0.25, 0.28, 260, 0.5); },
  footstep(land, surface) {
    const s = surface || 'gravel';
    if (s === 'wet') {
      this.noise(land ? 0.14 : 0.08, land ? 0.2 : 0.09, rand(2200, 3200), 0.7);
      this.noise(land ? 0.1 : 0.055, land ? 0.14 : 0.06, rand(420, 620), 0.9);
    } else if (s === 'stone') {
      this.noise(land ? 0.08 : 0.04, land ? 0.18 : 0.07, rand(1400, 2100), 1.8);
      if (land) this.tone(190, 0.06, 'triangle', 0.08, 95);
    } else if (s === 'wood') {
      this.tone(rand(115, 145), land ? 0.11 : 0.07, 'triangle', land ? 0.16 : 0.08, 65);
      this.noise(0.05, 0.06, rand(520, 740), 1.2);
    } else if (s === 'packed') {
      this.noise(land ? 0.11 : 0.06, land ? 0.17 : 0.06, rand(480, 760), 0.95);
    } else {
      if (land) this.noise(0.1, 0.16, rand(260, 340), 0.7);
      else this.noise(0.055, rand(0.045, 0.065), rand(650, 1180), rand(1.1, 1.6));
    }
  },
  /* a crowd "ohh": several detuned voices through two vowel formants */
  cheer(x, strength) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (t - (this._cheerAt || -9) < 0.8) return;        // one roar at a time
    this._cheerAt = t;
    const dest = this.destFor(x, 'sfx'); if (!dest) return;
    const dur = 0.7 + 0.4 * (strength || 1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.09 * (strength || 1), t + 0.16);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    g.connect(dest);
    const mouth = [620, 1050].map(hz => {
      const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = 4;
      f.connect(g); return f;
    });
    for (let i = 0; i < 7; i++) {
      const o = this.ctx.createOscillator(), hz = rand(130, 290);
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(hz, t);
      o.frequency.linearRampToValueAtTime(hz * rand(1.1, 1.3), t + dur * 0.35);
      o.frequency.linearRampToValueAtTime(hz * 0.85, t + dur);
      mouth.forEach(f => o.connect(f));
      o.start(t + rand(0, 0.08)); o.stop(t + dur);
    }
  },
  chirp() {
    const f = rand(2600, 3600), x = rand(-6, 6);
    [0, 0.11, 0.2].forEach(d => this.note(f * rand(0.9, 1.15), d, 0.07, 'sine', 0.035, f * 1.35, x));
  },
  crow() { const x = rand(-6, 6); [0, 0.3].forEach(d => this.note(620, d, 0.2, 'sawtooth', 0.03, 430, x)); },
  cricket() {
    const x = rand(-6, 6), f = rand(4100, 4700);
    for (let i = 0; i < 4; i++) this.note(f, i * 0.055, 0.03, 'sine', 0.02, f, x);
  },
  /* one short pitched note, scheduled on the audio clock and placed left/right */
  note(freq, delay, dur, type, vol, slideTo, x) {
    if (!this.ctx || this.muted) return;
    const dest = this.destFor(x, 'sfx'); if (!dest) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.02);
  },
  // realistic layered palm clap for cheering crowd supporters
  clap(x, vol) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const dest = this.destFor(x, 'sfx');
    if (!dest) return;
    const dur = 0.055;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 2.2);
      d[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = rand(1050, 1650); bp.Q.value = rand(1.1, 1.8);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol || 0.06, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bp).connect(g).connect(dest);
    src.start(t);
  },
  armor() { this.noise(0.07, 0.05, rand(2100, 2700), 2.2); },
  // saya (scabbard) mouth: the blade slides out, then rings free
  draw() {
    this.noise(0.30, 0.16, 2600, 1.6);
    this.tone(1500, 0.22, 'sine', 0.06, 3400);
    this.timer(0.26, () => this.tone(4200, 0.30, 'sine', 0.10, 2900));
  },
  sheathe() { this.noise(0.26, 0.12, 1800, 2.2); this.tone(900, 0.16, 'triangle', 0.07, 520); },
  // a continuous rain bed: filtered noise through a gain we ride with the weather
  rainLevel(v) {
    if (v > 0.02) this.startRain();
    if (!this._rainGain) return;
    const t = this.ctx ? this.ctx.currentTime : 0;
    this._rainGain.gain.setTargetAtTime(v * 0.16, t, 0.4);
  },
  startRain() {
    if (this._rain || !this.ctx) return;
    try {
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.6;
      const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const lp = this.ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = 2400; lp.Q.value = 0.5;
      const gain = this.ctx.createGain(); gain.gain.value = 0;
      src.connect(lp); lp.connect(gain);
      gain.connect(this.bus('sfx'));
      src.start();
      this._rain = src; this._rainGain = gain;
    } catch (e) {}
  },
  thunder() {
    if (!this.ctx) return;
    this.noise(1.2, 0.16, 180, 0.4);
    this.tone(48, 1.6, 'sine', 0.12, 26);
  },
  timer(delay, fn) { if (this.ctx) setTimeout(fn, delay * 1000); },

  /* --- mix --- */
  volumes: { master: 0.9, sfx: 0.9, music: 0.5 },
  /* everything ends in one compressor, so stacked hits never distort */
  output() {
    if (this._out) return this._out;
    if (typeof this.ctx.createDynamicsCompressor !== 'function') return this.ctx.destination;
    const c = this.ctx.createDynamicsCompressor();
    c.threshold.value = -14; c.knee.value = 8; c.ratio.value = 6; c.attack.value = 0.003; c.release.value = 0.22;
    c.connect(this.ctx.destination);
    return (this._out = c);
  },
  /* a short, dull echo off the courtyard walls */
  addEcho(from) {
    if (typeof this.ctx.createConvolver !== 'function') return;
    const rate = this.ctx.sampleRate, len = Math.floor(rate * 0.9);
    const ir = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let soft = 0;
      for (let i = Math.floor(rate * 0.018); i < len; i++) {
        soft = soft * 0.55 + (Math.random() * 2 - 1) * 0.45;
        d[i] = soft * Math.pow(1 - i / len, 3);
      }
    }
    const room = this.ctx.createConvolver(), wet = this.ctx.createGain();
    room.buffer = ir; wet.gain.value = 0.22;
    from.connect(room); room.connect(wet); wet.connect(this.output());
  },
  bus(kind) {
    if (!this.ctx) return null;
    if (!this._bus) this._bus = {};
    if (!this._bus[kind]) {
      const g = this.ctx.createGain();
      g.gain.value = kind === 'music' ? this.volumes.music * this.volumes.master
                  : kind === 'amb' ? 0.35 * this.volumes.master
                  : this.volumes.sfx * this.volumes.master;
      g.connect(this.output());
      if (kind === 'sfx') this.addEcho(g);
      this._bus[kind] = g;
    }
    return this._bus[kind];
  },
  applyVolumes() {
    if (!this._bus) return;
    const v = this.volumes;
    if (this._bus.music) this._bus.music.gain.value = v.music * v.master;
    if (this._bus.sfx) this._bus.sfx.gain.value = v.sfx * v.master;
    if (this._bus.amb) this._bus.amb.gain.value = 0.35 * v.master;
  },
  /* --- ambience: wind, distant crows, a low drone --- */
  startAmbience() {
    if (!this.ctx || this._amb) return;
    const ctx = this.ctx, bus = this.bus('amb'); if (!bus) return;
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last * 0.96 + (Math.random() * 2 - 1) * 0.04); d[i] = last * 3; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 640;
    const g = ctx.createGain(); g.gain.value = 0.22;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.12;
    lfo.connect(lfoG).connect(g.gain);
    src.connect(lp).connect(g).connect(bus);
    src.start(); lfo.start();
    this._amb = { src, g, lfo };
  },
  stopAmbience() { if (this._amb) { try { this._amb.src.stop(); this._amb.lfo.stop(); } catch (e) {} this._amb = null; } },
  /* --- sparse taiko + koto bed, scheduled, no assets --- */
  startMusic() {
    if (!this.ctx || this._music) return;
    const bus = this.bus('music'); if (!bus) return;
    // two four-bar phrases in a Japanese-flavoured scale; 0 is a rest
    const A = 220, Bb = 233.08, D = 293.66, E = 329.63, F = 349.23, a = 440;
    const tune = [A,0,D,E, F,E,D,0, E,0,Bb,A, D,0,0,0,  a,0,F,E, F,E,D,Bb, A,Bb,D,0, A,0,0,0];
    const taiko = (t, vol) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(96, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.22);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      o.connect(g).connect(bus); o.start(t); o.stop(t + 0.36);
    };
    const koto = (t, f, vol) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain(), bp = this.ctx.createBiquadFilter();
      o.type = 'triangle'; o.frequency.value = f;
      bp.type = 'bandpass'; bp.frequency.value = f * 2; bp.Q.value = 6;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      o.connect(bp).connect(g).connect(bus); o.start(t); o.stop(t + 1.7);
    };
    let beat = 0;
    const step = () => {
      if (!this._music || !this.ctx) return;
      const t = this.ctx.currentTime + 0.05;
      const p = Game.player, e = Game.enemy;
      const tense = Game.mode === 'fight' && !Game.training && p && e && Math.min(p.hp, e.hp) < 35;
      if (beat % 4 === 0) taiko(t, 0.5);
      if (beat % 8 === 6) taiko(t + 0.18, 0.25);
      if (tense && beat % 2 === 0) taiko(t + 0.2, 0.3);
      const f = tune[beat % tune.length];
      if (f) koto(t, f, 0.18);
      beat++;
      this._musicTimer = setTimeout(step, tense ? 310 : 420);
    };
    this._music = true; step();
  },
  stopMusic() { this._music = false; clearTimeout(this._musicTimer); },
  /* --- orchestral story intro score: warm strings pad, brass swells, taiko --- */
  startStoryScore() {
    this.stopMusic();
    this.stopStoryScore();
    if (!this.ctx || this.muted) return;
    const bus = this.bus('music'); if (!bus) return;
    const t = this.ctx.currentTime;
    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.0001, t);
    master.gain.exponentialRampToValueAtTime(0.55, t + 1.8);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 540;
    master.connect(lp).connect(bus);
    // low string drone (D2 + A2)
    const oscs = [];
    [73.42, 110.0, 146.83].forEach((freq, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = i === 0 ? 'sawtooth' : 'triangle';
      o.frequency.setValueAtTime(freq, t);
      o.detune.value = (i - 1) * 5;
      g.gain.value = i === 0 ? 0.22 : 0.14;
      o.connect(g).connect(master); o.start(t);
      oscs.push(o);
    });
    this._storyAudio = { master, lp, oscs };
  },
  storyBrass(freq, dur, vol) {
    if (!this.ctx || this.muted) return;
    const bus = this.bus('music'); if (!bus) return;
    const t = this.ctx.currentTime;
    const f = freq || 110;
    const d = dur || 2.8;
    const v = vol || 0.22;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, t);
    lp.frequency.exponentialRampToValueAtTime(1150, t + d * 0.35);
    lp.frequency.exponentialRampToValueAtTime(280, t + d);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + d * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    lp.connect(g).connect(bus);
    [f, f * 1.5].forEach((hz, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(hz, t);
      o.detune.value = i ? 4 : -4;
      o.connect(lp); o.start(t); o.stop(t + d + 0.05);
    });
  },
  storyTaiko() {
    if (!this.ctx || this.muted) return;
    const bus = this.bus('sfx') || this.ctx.destination;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(36, t + 0.55);
    g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(g).connect(bus); o.start(t); o.stop(t + 0.95);
    this.noise(0.18, 0.24, 240, 0.6);
  },
  stopStoryScore() {
    if (!this._storyAudio) return;
    const s = this._storyAudio;
    this._storyAudio = null;
    try {
      if (this.ctx) {
        const t = this.ctx.currentTime;
        s.master.gain.setTargetAtTime(0.0001, t, 0.25);
        setTimeout(() => { s.oscs.forEach(o => { try { o.stop(); } catch (e) {} }); }, 500);
      } else {
        s.oscs.forEach(o => { try { o.stop(); } catch (e) {} });
      }
    } catch (e) {}
  },
  victory() {
    [0, 0.12, 0.26, 0.42].forEach((dt, i) => setTimeout(() => this.tone([392, 494, 587, 784][i], 0.5, 'triangle', 0.14), dt * 1000));
  },
  defeat() {
    [0, 0.16, 0.36].forEach((dt, i) => setTimeout(() => this.tone([330, 262, 196][i], 0.8, 'sine', 0.16, [262, 196, 147][i]), dt * 1000));
  },
};

/* ================= Helpers ================= */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
const $ = id => document.getElementById(id);
let bloodOn = true;

/* ================= settings ================= */
const Settings = { quality: 'medium', arena: 'sunset', shake: true, volMaster: 90, volMusic: 50, volSfx: 90, weather: 'auto', controls: 'simple' };
function loadSettings() {
  const s = store.get('bladeSettings', null);
  if (s && typeof s === 'object') Object.assign(Settings, s);
}
function saveSettings() { store.set('bladeSettings', Settings); }
function applySettings() {
  applyQuality(Settings.quality);
  setArena(Settings.arena);
  Weather.setMode(Settings.weather);
  Sound.volumes.master = Settings.volMaster / 100;
  Sound.volumes.music = Settings.volMusic / 100;
  Sound.volumes.sfx = Settings.volSfx / 100;
  Sound.applyVolumes();
}

/* ================= quality + arenas ================= */
const QUALITY = {
  low:    { label: 'Low',    pixelRatio: 1.0, shadow: 1024, particles: 0.45, embers: 60,  fill: 0.35, film: false },
  medium: { label: 'Medium', pixelRatio: 1.5, shadow: 2048, particles: 1.0,  embers: 160, fill: 0.5,  film: true },
  high:   { label: 'High',   pixelRatio: 2.0, shadow: 3072, particles: 1.35, embers: 240, fill: 0.6,  film: true }
};
let quality = 'medium';
function applyQuality(q) {
  quality = QUALITY[q] ? q : 'medium';
  const preset = QUALITY[quality];
  if (!webglOK) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatio));
  const L = scene.userData.lights;
  if (L && L.sun) {
    const sh = L.sun.shadow;
    if (sh.mapSize.x !== preset.shadow) {
      sh.mapSize.set(preset.shadow, preset.shadow);
      if (sh.map) { sh.map.dispose(); sh.map = null; }     // force a new shadow map
    }
    sh.radius = quality === 'high' ? 2.5 : 1.2;
  }
  if (L && L.fill) L.fill.intensity = preset.fill;
  const grain = document.getElementById('grain'), grade = document.getElementById('grade');
  if (grain) grain.style.display = preset.film ? '' : 'none';
  if (grade) grade.style.display = preset.film ? '' : 'none';
  particleBudget = preset.particles;
  emberCap = preset.embers;
  if (scene.userData.embers) scene.userData.embers.geometry.setDrawRange(0, emberCap);
  resizeRenderer();
}
let particleBudget = 1, emberCap = 160;
/* Adaptive quality governor: steps down high -> medium -> low if sustained frame time exceeds 28 ms */
const AdaptivePerf = {
  enabled: true, acc: 0, frames: 0, cooldown: 0, avgMs: 16.6, drops: 0,
  sample(dt) {
    if (!this.enabled || dt <= 0 || dt > 0.25) return null;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.acc += dt; this.frames++;
    if (this.acc < 2.0) return null;
    this.avgMs = (this.acc / this.frames) * 1000;
    this.acc = 0; this.frames = 0;
    if (this.cooldown <= 0 && this.avgMs > 28) {
      const next = quality === 'high' ? 'medium' : (quality === 'medium' ? 'low' : null);
      if (next) {
        applyQuality(next);
        this.drops++;
        this.cooldown = 6.0;
        return next;
      }
    }
    return null;
  }
};

const ARENAS = {
  sunset: { label: 'Sunset', sun: 0xffcf9a, sunI: 1.75, hemiSky: 0xaab6e0, hemiI: 0.62, amb: 0.14,
            fog: 0x9b5f52, fogNear: 24, fogFar: 115, sky: 0xffffff, exposure: 1.05, lantern: 1.5, sunDisc: 0xffe9b0 },
  day:    { label: 'Daylight', sun: 0xfff4dc, sunI: 1.85, hemiSky: 0xcfe4ff, hemiI: 1.05, amb: 0.3,
            fog: 0xa9c3bb, fogNear: 34, fogFar: 150, sky: 0xffffff, exposure: 1.0, lantern: 0.35, sunDisc: 0xffffff },
  night:  { label: 'Night', sun: 0x9db8ff, sunI: 0.5, hemiSky: 0x36436b, hemiI: 0.42, amb: 0.1,
            fog: 0x0b1220, fogNear: 16, fogFar: 88, sky: 0x35405e, exposure: 1.25, lantern: 2.4, sunDisc: 0xdfe8ff },
  snow:   { label: 'Winter', sun: 0xdfe8f5, sunI: 0.9, hemiSky: 0xc2d2ea, hemiI: 0.68, amb: 0.18,
            fog: 0xb4c0cf, fogNear: 20, fogFar: 96, sky: 0xaab5c6, exposure: 0.86, lantern: 1.7, sunDisc: 0xf4f7ff }
};
let arena = 'sunset';
/* swap the gravel for trodden snow and the falling petals for flakes */
let snowTex = null;
function makeSnowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#bcc6d4'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.55)' : 'rgba(128,146,172,0.22)';
    g.fillRect(rand(0, 256), rand(0, 256), rand(1, 3), rand(1, 3));
  }
  for (let i = 0; i < 26; i++) {                       // old footprints
    g.fillStyle = 'rgba(105,122,150,0.2)';
    g.beginPath(); g.ellipse(rand(10, 246), rand(10, 246), 6, 3, rand(0, 3.14), 0, 6.3); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(8, 6); t.encoding = THREE.sRGBEncoding;
  return t;
}
function dressForSeason(winter) {
  const u = scene.userData, ground = u.ground;
  if (!ground) return;
  if (ground.userData.gravel === undefined) ground.userData.gravel = ground.material.map;
  if (winter && !snowTex) snowTex = makeSnowTexture();
  ground.material.map = winter ? snowTex : ground.userData.gravel;
  ground.material.needsUpdate = true;
  ground.material.color.setScalar(winter ? 0.62 : 1);   // snow under open sky must not burn out
  if (u.patches) u.patches.visible = !winter;
  if (u.dohyo) u.dohyo.material.opacity = winter ? 0.35 : 1;
  if (u.petals) {
    u.petals.material.color.setHex(winter ? 0xffffff : 0xfb7185).convertSRGBToLinear();
    u.petals.material.size = winter ? 0.085 : 0.12;
  }
}
function setArena(key) {
  const a = ARENAS[key] || ARENAS.sunset;
  arena = ARENAS[key] ? key : 'sunset';
  updateHomeSummary();                    // hoisted: keeps the home panel honest
  if (!webglOK || !scene) return arena;
  const L = scene.userData.lights;
  if (scene.fog) { scene.fog.color.setHex(a.fog); scene.fog.near = a.fogNear; scene.fog.far = a.fogFar; }
  if (L) {
    L.sun.color.setHex(a.sun); L.sun.intensity = a.sunI;
    L.hemi.color.setHex(a.hemiSky); L.hemi.intensity = a.hemiI;
    L.amb.intensity = a.amb;
    if (L.lantern) L.lantern.intensity = a.lantern;
    if (scene.userData.windowMat) scene.userData.windowMat.emissiveIntensity = arena === 'night' ? 1.3 : 0.15;
    if (L.lanternR) L.lanternR.intensity = a.lantern;
    if (L.sunDisc) L.sunDisc.material.color.setHex(a.sunDisc).convertSRGBToLinear();
  }
  if (scene.userData.sky) {
    const m = scene.userData.sky.material;
    if (!m.userData.evening) {
      m.userData.evening = m.map;
      m.userData.day = daySkyTexture();
      m.userData.night = nightSkyTexture();
    }
    m.map = (arena === 'day' || arena === 'snow') ? m.userData.day : (arena === 'night' ? m.userData.night : m.userData.evening);
    m.color.setHex(arena === 'night' ? 0xffffff : a.sky).convertSRGBToLinear();
    m.needsUpdate = true;
  }
  dressForSeason(arena === 'snow');
  if (scene.userData.cloudMat) {
    const cc = arena === 'snow' ? 0xc9d2de : arena === 'day' ? 0xf8fbff : (arena === 'night' ? 0x2c3c5c : 0xffd3a8);
    scene.userData.cloudMat.color.setHex(cc).convertSRGBToLinear();
    scene.userData.cloudMat.opacity = arena === 'night' ? 0.14 : (arena === 'day' ? 0.28 : 0.2);
  }
  if (L && L.halo) {
    L.halo.visible = arena !== 'day' && arena !== 'snow';
    L.halo.material.color.setHex(arena === 'night' ? 0x8fa8ff : 0xf59e0b).convertSRGBToLinear();
    L.halo.material.opacity = arena === 'night' ? 0.42 : 0.55;
  }
  // the same disc is the sun by day and a cratered moon at night
  if (L && L.sunDisc) {
    const dm = L.sunDisc.material;
    if (arena === 'night') {
      if (!dm.userData.moon) dm.userData.moon = moonTexture();
      dm.map = dm.userData.moon;
    } else if (dm.map) dm.map = null;
    dm.needsUpdate = true;
  }
  if (scene.userData.mistMat) {
    const mc = arena === 'night' ? 0x5b78b8 : (arena === 'day' ? 0xdfe8ee : 0xffc9a0);
    scene.userData.mistMat.color.setHex(mc).convertSRGBToLinear();
    scene.userData.mistMat.opacity = arena === 'night' ? 0.05 : (arena === 'day' ? 0.045 : 0.075);
  }
  if (scene.userData.sunbeams) {
    scene.userData.sunbeams.visible = arena !== 'night';
    if (scene.userData.beamMat) {
      scene.userData.beamMat.color.setHex(arena === 'day' ? 0xfff6e0 : 0xffcfa0).convertSRGBToLinear();
      scene.userData.beamMat.opacity = arena === 'day' ? 0.09 : 0.14;
    }
  }
  if (renderer) renderer.toneMappingExposure = a.exposure;
  refreshEnvironment();
  return arena;
}

/* ================= Scenery detail =================
   Repeated bits (blossoms, leaves, grass, pebbles) are instanced, so hundreds of
   them cost one draw call each batch. */
function scatter(geo, material, count, place) {
  const mesh = new THREE.InstancedMesh(geo, material, count), o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
    place(o, i); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
  }
  mesh.frustumCulled = false;          // r128 would cull by the single base shape
  return mesh;
}
/* a tiled roof: four concave slopes with upturned corners, base width w */
function curvedRoofGeometry(w, h) {
  const pos = [], idx = [], N = 10, R = 5, top = w * 0.18;
  for (let side = 0; side < 4; side++) {
    const start = pos.length / 3, c = Math.cos(side * Math.PI / 2), sn = Math.sin(side * Math.PI / 2);
    for (let r = 0; r <= R; r++) {
      const v = r / R, half = (w / 2) * (1 - v) + (top / 2) * v;
      for (let i = 0; i <= N; i++) {
        const u = i / N * 2 - 1;
        const x = u * half, z = half, y = h * Math.pow(v, 1.8) + Math.pow(Math.abs(u), 3) * (1 - v) * h * 0.38;
        pos.push(x * c + z * sn, y, -x * sn + z * c);
      }
    }
    for (let r = 0; r < R; r++) for (let i = 0; i < N; i++) {
      const a = start + r * (N + 1) + i, b = a + N + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/* Fuji: concave flanks, broken ridges and a ragged snow line painted per vertex */
function mountainGeometry(radius, height) {
  const pts = [];
  for (let i = 0; i <= 28; i++) {
    const v = i / 28;
    pts.push(new THREE.Vector2(1.7 + (radius - 1.7) * Math.pow(1 - v, 1.75), v * height));
  }
  const g = new THREE.LatheGeometry(pts, 72), p = g.attributes.position, col = [];
  const rock = new THREE.Color(0x3d4d68).convertSRGBToLinear(), snow = new THREE.Color(0xeef3fa).convertSRGBToLinear();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(x, z);
    const rough = 1 + (Math.sin(a * 7 + y * 0.6) + Math.sin(a * 17 - y * 1.3) * 0.6) * 0.03;
    p.setXYZ(i, x * rough, y, z * rough);
    const line = height * (0.68 + 0.06 * Math.sin(a * 9) + 0.04 * Math.sin(a * 23));
    const c = y > line ? snow : rock;
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
/* birds by day, fireflies at night, flickering lamps */
const Ambience = {
  birds: [], flies: null, seeds: [], t: 0,
  init() {
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.14, 0.7, 0, 0, 0, 0, -0.14], 3));
    const dark = new THREE.MeshBasicMaterial({ color: 0x1c2230, side: THREE.DoubleSide });
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Group(), l = new THREE.Mesh(wing, dark), r = new THREE.Mesh(wing, dark);
      l.scale.x = -1; g.add(l, r);
      g.userData = { l, r, x: rand(-30, 30), y: rand(7.5, 12), z: rand(-34, -22), speed: rand(1.4, 2.6), ph: rand(0, 6.28) };
      g.visible = false; scene.add(g); this.birds.push(g);
    }
    const n = 45, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) this.seeds.push([rand(-12, 12), rand(0.3, 2.8), rand(-10, -1), rand(0, 6.28)]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.flies = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xd8ff7a, map: dotTexture(), size: 0.24,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.flies.frustumCulled = false; this.flies.visible = false;
    scene.add(this.flies);
  },
  update(dt) {
    if (!this.flies) return;
    const t = (this.t += dt);
    this.birds.forEach(b => {
      const u = b.userData;
      b.visible = arena === 'day';
      u.x += u.speed * dt; if (u.x > 34) u.x = -34;
      b.position.set(u.x, u.y + Math.sin(t * 0.7 + u.ph) * 0.5, u.z);
      const flap = Math.sin(t * 7 + u.ph) * 0.6;
      u.l.rotation.z = -flap; u.r.rotation.z = flap;
    });
    this.flies.visible = arena === 'night';
    if (this.flies.visible) {
      const p = this.flies.geometry.attributes.position;
      this.seeds.forEach(([x, y, z, ph], i) => p.setXYZ(i,
        x + Math.sin(t * 0.4 + ph) * 0.8, y + Math.sin(t * 0.9 + ph * 2) * 0.3, z + Math.cos(t * 0.3 + ph) * 0.6));
      p.needsUpdate = true;
    }
    // wildlife, only while a match is running
    this.call = (this.call === undefined ? 2 : this.call) - dt;
    if (this.call <= 0 && Game.mode === 'fight') {
      if (arena === 'day') { if (Math.random() < 0.8) Sound.chirp(); else Sound.crow(); this.call = rand(1.5, 5); }
      else if (arena === 'night') { Sound.cricket(); this.call = rand(0.4, 1.4); }
      else { Sound.crow(); this.call = rand(7, 16); }
    }
    const L = scene.userData.lights, base = (ARENAS[arena] || ARENAS.sunset).lantern;
    if (L && L.lantern) L.lantern.intensity = base * (1 + 0.07 * Math.sin(t * 11) + 0.05 * Math.sin(t * 23.7));
    if (L && L.lanternR) L.lanternR.intensity = base * (1 + 0.07 * Math.sin(t * 13 + 2) + 0.05 * Math.sin(t * 19.3));
  }
};

/* ================= World ================= */
let splatCtx, splatTex;
function makeGroundTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#3a3226'; g.fillRect(0, 0, 1024, 512);

  // large, wrapped mottles of damp earth and moss. Wrapping the copies keeps the
  // 6x4 tile seamless, so the floor does not repeat as stripes across the arena.
  const blob = (x, y, r, style) => {
    for (let ox = -1024; ox <= 1024; ox += 1024) {
      for (let oy = -512; oy <= 512; oy += 512) {
        if (x + ox < -r || x + ox > 1024 + r || y + oy < -r || y + oy > 512 + r) continue;
        const rg = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        rg.addColorStop(0, style);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = rg; g.beginPath(); g.arc(x + ox, y + oy, r, 0, 7); g.fill();
      }
    }
  };
  for (let i = 0; i < 46; i++) {
    blob(rand(0, 1024), rand(0, 512), rand(60, 190),
      'rgba(' + Math.floor(rand(52, 78)) + ',' + Math.floor(rand(56, 74)) + ',' + Math.floor(rand(34, 50)) + ',' + rand(0.18, 0.4).toFixed(2) + ')');
  }
  for (let i = 0; i < 22; i++) {                       // dry, paler patches
    blob(rand(0, 1024), rand(0, 512), rand(50, 150), 'rgba(150,132,96,' + rand(0.06, 0.16).toFixed(2) + ')');
  }
  // raked gravel rows: fine, low contrast, so they read as surface not as stripes
  for (let y = 0; y < 512; y += 7) {
    g.strokeStyle = 'rgba(230,215,185,' + rand(0.015, 0.05).toFixed(3) + ')';
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(0, y); g.lineTo(1024, y); g.stroke();
  }
  // grit and small stones
  for (let i = 0; i < 12000; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.22)' : 'rgba(244,230,200,0.09)';
    g.fillRect(rand(0, 1024), rand(0, 512), rand(1, 3), rand(1, 3));
  }
  for (let i = 0; i < 320; i++) {
    const v = Math.floor(rand(96, 168));
    g.fillStyle = 'rgba(' + v + ',' + Math.floor(v * 0.94) + ',' + Math.floor(v * 0.82) + ',' + rand(0.2, 0.5).toFixed(2) + ')';
    g.beginPath(); g.ellipse(rand(0, 1024), rand(0, 512), rand(1.5, 4.5), rand(1.2, 3.4), rand(0, 3), 0, 7); g.fill();
  }
  // sparse moss tufts (scattered, never as full-width bands — those tiled visibly)
  for (let i = 0; i < 420; i++) {
    g.fillStyle = 'rgba(' + Math.floor(rand(55, 92)) + ',' + Math.floor(rand(92, 136)) + ',' + Math.floor(rand(44, 68)) + ',' + rand(0.18, 0.45).toFixed(2) + ')';
    g.fillRect(rand(0, 1024), rand(0, 512), rand(1, 3), rand(3, 8));
  }
  // a few fallen petals, kept sparse so they do not repeat as confetti
  for (let i = 0; i < 90; i++) {
    g.fillStyle = 'rgba(' + Math.floor(rand(200, 245)) + ',' + Math.floor(rand(120, 165)) + ',' + Math.floor(rand(135, 175)) + ',' + rand(0.2, 0.5).toFixed(2) + ')';
    g.beginPath(); g.ellipse(rand(0, 1024), rand(0, 512), rand(1.4, 3.4), rand(1, 2), rand(0, 3), 0, 7); g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}
function dohyoRingTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 1024, 512);
  // single packed-earth ring centered in the arena
  const rad = g.createRadialGradient(512, 256, 60, 512, 256, 360);
  rad.addColorStop(0, 'rgba(214,186,140,0.22)');
  rad.addColorStop(0.78, 'rgba(196,166,122,0.16)');
  rad.addColorStop(1, 'rgba(180,150,110,0)');
  g.fillStyle = rad;
  g.beginPath(); g.ellipse(512, 256, 355, 165, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(240,220,180,0.34)'; g.lineWidth = 6;
  g.beginPath(); g.ellipse(512, 256, 315, 142, 0, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(200,180,150,0.18)'; g.lineWidth = 2.5;
  g.beginPath(); g.ellipse(512, 256, 294, 130, 0, 0, Math.PI * 2); g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}
function makeBumpTexture(kind, repeatX, repeatY) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
  if (kind === 'weave') {
    for (let i = 0; i < 256; i += 4) {
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(i, 0, 2, 256);
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, i, 256, 1.5);
    }
  } else if (kind === 'wood') {
    for (let i = 0; i < 80; i++) {
      g.strokeStyle = i % 2 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.22)';
      g.lineWidth = rand(0.8, 2.6);
      g.beginPath();
      const y = rand(0, 256); g.moveTo(0, y);
      for (let x = 0; x <= 256; x += 24) g.lineTo(x, y + Math.sin(x * 0.05 + i) * rand(1, 4));
      g.stroke();
    }
  } else {
    // stone / gravel micro-relief
    for (let i = 0; i < 3600; i++) {
      const v = Math.floor(rand(70, 210));
      g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      g.fillRect(rand(0, 256), rand(0, 256), rand(1, 3.5), rand(1, 3.5));
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX || 2, repeatY || 2);
  return t;
}
/* ================= SKY =================
   SphereGeometry maps uv.y = 1 to the zenith and 0 to the nadir, so the horizon
   sits exactly halfway down the canvas: everything the player can see is the top
   half. The old gradient painted its warm bands at 0.58-1.0, i.e. under the
   ground plane, which is why the sunset arena read as flat purple overhead.
   Colours now live where they are actually visible, the sun/moon bloom is baked
   in at the right azimuth (u 0.72 = the direction the camera faces), and one
   pass of noise kills the 8-bit banding across a 120 m dome. */
/* a directional haze band sitting on the horizon: hottest under the sun or moon,
   fading away to either side. A single bright gradient stop reads as a neon
   laser line wrapped around the whole dome, which is what this replaces. */
function paintHorizonBand(g, W, hz, rgb, peak, base, spread, az) {
  for (let x = 0; x < W; x += 4) {
    let d = Math.abs(x - az) / W;
    if (d > 0.5) d = 1 - d;                                  // shortest way round
    const dir = Math.pow(Math.cos(d * Math.PI), 1.3);         // 1 at the sun, 0 opposite
    const a = base + (peak - base) * Math.max(0, dir);
    if (a <= 0.004) continue;
    const top = hz - spread, bot = hz + spread * 0.5;
    const gr = g.createLinearGradient(0, top, 0, bot);
    gr.addColorStop(0, 'rgba(' + rgb + ',0)');
    gr.addColorStop(0.72, 'rgba(' + rgb + ',' + (a * 0.42).toFixed(3) + ')');
    gr.addColorStop(1, 'rgba(' + rgb + ',' + a.toFixed(3) + ')');
    g.fillStyle = gr;
    g.fillRect(x, top, 4, bot - top);
  }
}

function skyTexture(kind) {
  const W = 1024, H = 512;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const hz = H * 0.5;                       // horizon line
  const ux = W * 0.72;                      // azimuth of the sun / moon
  const grad = g.createLinearGradient(0, 0, 0, H);

  if (kind === 'night') {
    grad.addColorStop(0.00, '#010208');
    grad.addColorStop(0.18, '#040817');
    grad.addColorStop(0.32, '#070d20');
    grad.addColorStop(0.42, '#0c1730');
    grad.addColorStop(0.47, '#132342');
    grad.addColorStop(0.50, '#182b4a');
    grad.addColorStop(0.55, '#0c1424');
    grad.addColorStop(1.00, '#04060c');
  } else if (kind === 'day') {
    grad.addColorStop(0.00, '#1c5aa3');
    grad.addColorStop(0.20, '#2f78c2');
    grad.addColorStop(0.34, '#5d9bda');
    grad.addColorStop(0.44, '#8fbce4');
    grad.addColorStop(0.475, '#b2d2ea');
    grad.addColorStop(0.50, '#bcd8ec');
    grad.addColorStop(0.55, '#8aa7ba');
    grad.addColorStop(0.70, '#556d7c');
    grad.addColorStop(1.00, '#2b3944');
  } else {
    grad.addColorStop(0.00, '#080513');
    grad.addColorStop(0.14, '#180d30');
    grad.addColorStop(0.26, '#33143f');
    grad.addColorStop(0.36, '#5c1e3d');
    grad.addColorStop(0.43, '#8d2f33');
    grad.addColorStop(0.465, '#bf5629');
    grad.addColorStop(0.487, '#e07f30');
    grad.addColorStop(0.50, '#ef9a4c');
    grad.addColorStop(0.53, '#c96a30');
    grad.addColorStop(0.62, '#5e2618');
    grad.addColorStop(1.00, '#120a08');
  }
  g.fillStyle = grad; g.fillRect(0, 0, W, H);

  if (kind === 'night') {
    // stars thin out towards the horizon haze
    for (let i = 0; i < 1300; i++) {
      const y = Math.pow(Math.random(), 1.3) * hz * 0.93;
      const fade = 1 - (y / hz) * 0.72;
      g.fillStyle = 'rgba(226,238,255,' + (rand(0.18, 1) * fade).toFixed(2) + ')';
      const r = Math.random() < 0.05 ? rand(1.1, 1.9) : rand(0.4, 0.85);
      g.beginPath(); g.arc(rand(0, W), y, r, 0, 7); g.fill();
    }
    // milky way: one soft band (a rotated gradient) seeded with fine dust stars,
    // rather than a pile of hard ellipses
    g.save();
    g.translate(W * 0.34, hz * 0.46); g.rotate(-0.62);
    const band = g.createLinearGradient(0, -130, 0, 130);
    band.addColorStop(0.00, 'rgba(150,175,235,0)');
    band.addColorStop(0.42, 'rgba(166,190,240,0.05)');
    band.addColorStop(0.50, 'rgba(188,208,248,0.1)');
    band.addColorStop(0.58, 'rgba(166,190,240,0.05)');
    band.addColorStop(1.00, 'rgba(150,175,235,0)');
    g.fillStyle = band; g.fillRect(-W * 0.6, -130, W * 1.2, 260);
    for (let i = 0; i < 260; i++) {
      const bx = rand(-W * 0.58, W * 0.58);
      const by = (Math.random() - 0.5) * (Math.random() - 0.5) * 420;   // denser at the core
      g.fillStyle = 'rgba(226,236,255,' + rand(0.15, 0.6).toFixed(2) + ')';
      g.beginPath(); g.arc(bx, by, rand(0.3, 0.9), 0, 7); g.fill();
    }
    g.restore();
    paintHorizonBand(g, W, hz, '122,152,208', 0.2, 0.05, 30, ux);
    // moon halo, where the moon disc actually hangs (9.5 deg above the horizon)
    const mg = g.createRadialGradient(ux, hz - 26, 3, ux, hz - 26, W * 0.2);
    mg.addColorStop(0.00, 'rgba(240,246,255,0.92)');
    mg.addColorStop(0.05, 'rgba(206,224,255,0.5)');
    mg.addColorStop(0.26, 'rgba(150,180,240,0.14)');
    mg.addColorStop(1.00, 'rgba(110,140,220,0)');
    g.fillStyle = mg; g.fillRect(0, 0, W, H);
  } else if (kind === 'day') {
    // soft fair-weather cloud banks, denser towards the top of the dome
    for (let i = 0; i < 96; i++) {
      const y = hz - Math.pow(Math.random(), 0.8) * hz * 0.9;
      const x = rand(-40, W + 40);
      const r = rand(26, 104);
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(255,255,255,' + rand(0.08, 0.18).toFixed(2) + ')');
      rg.addColorStop(0.6, 'rgba(255,255,255,' + rand(0.02, 0.07).toFixed(2) + ')');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg;
      g.beginPath(); g.ellipse(x, y, r, r * rand(0.14, 0.26), 0, 0, 7); g.fill();
    }
    paintHorizonBand(g, W, hz, '255,255,247', 0.34, 0.1, 26, ux);
  } else {
    // backlit cloud streaks: warmer the closer they sit to the sun
    for (let i = 0; i < 52; i++) {
      const y = hz - rand(24, hz * 0.94);
      const t = clamp(1 - Math.abs(y - (hz - 34)) / (hz * 0.85), 0, 1);
      const warm = Math.random() < 0.55;
      g.fillStyle = warm
        ? 'rgba(255,' + Math.floor(128 + t * 94) + ',' + Math.floor(74 + t * 62) + ',' + rand(0.05, 0.17).toFixed(2) + ')'
        : 'rgba(' + Math.floor(118 + t * 92) + ',' + Math.floor(76 + t * 52) + ',' + Math.floor(112 + t * 58) + ',' + rand(0.05, 0.14).toFixed(2) + ')';
      g.beginPath(); g.ellipse(rand(-40, W + 40), y, rand(60, 240), rand(3, 9), 0, 0, 7); g.fill();
    }
    paintHorizonBand(g, W, hz, '255,198,124', 0.7, 0.1, 48, ux);
    // the low sun: hot core, wide bloom climbing the sky
    const bloom = g.createRadialGradient(ux, hz - 26, 2, ux, hz - 26, W * 0.3);
    bloom.addColorStop(0.00, 'rgba(255,247,224,1)');
    bloom.addColorStop(0.08, 'rgba(255,214,150,0.8)');
    bloom.addColorStop(0.22, 'rgba(255,150,74,0.34)');
    bloom.addColorStop(0.5, 'rgba(214,84,52,0.12)');
    bloom.addColorStop(1.00, 'rgba(180,60,40,0)');
    g.fillStyle = bloom; g.fillRect(0, 0, W, H);
  }

  // one pass of fine noise: an 8-bit ramp across a 120 m dome bands badly.
  // Wrapped, because a stubbed canvas (tests) may not implement pixel access.
  try {
    const img = g.getImageData(0, 0, W, H), px = img.data;
    for (let i = 0; i < px.length; i += 4) {
      const n = (Math.random() - 0.5) * 5;
      px[i] += n; px[i + 1] += n; px[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
  } catch (e) { /* no pixel access: the gradient still stands, just banded */ }

  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}

function makeSkyTexture() { return skyTexture('sunset'); }

/* Hex colours are authored in sRGB, but the renderer lights in linear space.
   Without this conversion every surface comes out pale and washed. */
function linearizeColors(root) {
  const done = new Set();
  root.traverse(o => {
    [].concat(o.material || []).forEach(m => {
      if (done.has(m)) return;
      done.add(m);
      if (m.color) m.color.convertSRGBToLinear();
      if (m.emissive) m.emissive.convertSRGBToLinear();
    });
  });
}
/* soft round sprite, so motes and petals are not hard squares */
function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.5, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
/* soft cumulus sprite: overlapping feathered lobes, so a cloud plane reads as
   vapour instead of a squashed sphere */
function cloudTexture() {
  const S = 256;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  for (let i = 0; i < 30; i++) {
    const x = 128 + rand(-78, 78), y = 134 + rand(-34, 30), r = rand(26, 62);
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(255,255,255,' + rand(0.1, 0.24).toFixed(2) + ')');
    rg.addColorStop(0.55, 'rgba(255,255,255,' + rand(0.03, 0.1).toFixed(2) + ')');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg;
    g.beginPath(); g.ellipse(x, y, r, r * rand(0.4, 0.68), 0, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}
/* a long, soft band with eroded ends — one sheet of valley mist */
function mistTexture() {
  const W = 256, H = 64;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const v = g.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, 'rgba(255,255,255,0)');
  v.addColorStop(0.5, 'rgba(255,255,255,0.6)');
  v.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = v; g.fillRect(0, 0, W, H);
  const h = g.createLinearGradient(0, 0, W, 0);
  h.addColorStop(0, 'rgba(0,0,0,1)'); h.addColorStop(0.26, 'rgba(0,0,0,0)');
  h.addColorStop(0.74, 'rgba(0,0,0,0)'); h.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = h; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}
/* a cratered moon disc, swapped onto the sun mesh at night */
function moonTexture() {
  const S = 256;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const disc = g.createRadialGradient(128, 128, 12, 128, 128, 124);
  disc.addColorStop(0, 'rgba(255,255,255,1)');
  disc.addColorStop(0.84, 'rgba(246,249,255,1)');
  disc.addColorStop(0.97, 'rgba(226,236,255,0.55)');
  disc.addColorStop(1, 'rgba(220,232,255,0)');
  g.fillStyle = disc; g.beginPath(); g.arc(128, 128, 124, 0, 7); g.fill();
  for (let i = 0; i < 30; i++) {                    // maria + craters
    const a = rand(0, Math.PI * 2), rr = Math.sqrt(Math.random()) * 104;
    g.fillStyle = 'rgba(150,166,196,' + rand(0.05, 0.19).toFixed(2) + ')';
    g.beginPath(); g.ellipse(128 + Math.cos(a) * rr, 128 + Math.sin(a) * rr, rand(6, 26), rand(5, 20), rand(0, 3), 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}
/* a paper fan for the spectators: cream paper, red sun, bamboo ribs */
function fanTexture() {
  const W = 64, H = 96;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#f4ead2'; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(196,30,44,0.9)';
  g.beginPath(); g.arc(W / 2, H * 0.42, W * 0.24, 0, 7); g.fill();
  g.strokeStyle = 'rgba(120,96,64,0.55)'; g.lineWidth = 1.5;
  for (let x = 6; x < W; x += 11) { g.beginPath(); g.moveTo(x, 6); g.lineTo(x, H - 6); g.stroke(); }
  g.strokeStyle = 'rgba(90,64,40,0.8)'; g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, W - 3, H - 3);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

/* A ridgeline as a filled silhouette. Layered at increasing distance and left
   to the fog, it gives the valley real aerial perspective; the old domes read
   as a row of grey hills no matter how far back they were pushed. */
function ridgeGeometry(width, height, seed) {
  const N = 46;
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, -26);
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const h = height * (0.34
      + 0.30 * Math.sin(t * 7.3 + seed)
      + 0.22 * Math.sin(t * 13.7 + seed * 2.1)
      + 0.14 * Math.sin(t * 27.1 + seed * 3.7));
    shape.lineTo(-width / 2 + t * width, Math.max(0.6, h));
  }
  shape.lineTo(width / 2, -26);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

function daySkyTexture() { return skyTexture('day'); }
function nightSkyTexture() { return skyTexture('night'); }
/* a soft additive card behind a light source: reads as bloom without a post pass */
let glowTex = null;
function glowSprite(size, color, opacity) {
  if (!glowTex) glowTex = dotTexture();
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map: glowTex, color, transparent: true, opacity,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  m.renderOrder = 3;
  return m;
}
function mat(color, rough, metal) { return new THREE.MeshStandardMaterial({ color, roughness: rough == null ? 0.85 : rough, metalness: metal || 0 }); }

/* ---------- procedural material textures (canvas) ---------- */
function cssHex(n) { return '#' + (n >>> 0).toString(16).padStart(6, '0'); }

function weaveTexture(hex, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = hex; g.fillRect(0, 0, 128, 128);
  // woven threads
  g.globalAlpha = 0.13; g.strokeStyle = '#000'; g.lineWidth = 1;
  for (let i = 0; i < 128; i += 4) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke();
  }
  // fibre noise + wear
  for (let i = 0; i < 900; i++) {
    g.globalAlpha = rand(0.02, 0.1);
    g.fillStyle = Math.random() < 0.5 ? '#000' : '#fff';
    g.fillRect(rand(0, 128), rand(0, 128), 1, rand(1, 4));
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat || 2, repeat || 2);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function woodTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8a6242'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {              // grain lines
    g.strokeStyle = 'rgba(60,38,22,' + rand(0.06, 0.22).toFixed(2) + ')';
    g.lineWidth = rand(0.6, 2.4);
    g.beginPath();
    const y = rand(0, 256);
    g.moveTo(0, y);
    for (let x = 0; x <= 256; x += 24) g.lineTo(x, y + Math.sin(x * 0.05 + i) * rand(1, 5));
    g.stroke();
  }
  for (let i = 0; i < 12; i++) {              // knots
    g.strokeStyle = 'rgba(45,28,16,0.35)'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(rand(0, 256), rand(0, 256), rand(3, 8), rand(2, 5), rand(0, 3), 0, 7); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function stoneTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#9aa0a4'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3200; i++) {            // aggregate speckle
    g.fillStyle = 'rgba(' + Math.floor(rand(60, 200)) + ',' + Math.floor(rand(60, 200)) + ',' + Math.floor(rand(60, 200)) + ',' + rand(0.05, 0.25).toFixed(2) + ')';
    g.fillRect(rand(0, 256), rand(0, 256), rand(1, 3), rand(1, 3));
  }
  for (let i = 0; i < 40; i++) {              // weather stains
    g.fillStyle = 'rgba(70,80,60,' + rand(0.03, 0.1).toFixed(2) + ')';
    g.beginPath(); g.ellipse(rand(0, 256), rand(0, 256), rand(6, 26), rand(4, 16), rand(0, 3), 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function contactShadowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.85)');
  grad.addColorStop(0.45, 'rgba(0,0,0,0.42)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function bloodStainTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  // main blotch
  const core = g.createRadialGradient(64, 62, 4, 64, 62, 46);
  core.addColorStop(0, 'rgba(120,8,10,0.98)');
  core.addColorStop(0.55, 'rgba(96,6,8,0.92)');
  core.addColorStop(1, 'rgba(70,4,6,0)');
  g.fillStyle = core;
  g.beginPath(); g.ellipse(64, 62, 46, 40, 0, 0, Math.PI * 2); g.fill();
  // irregular satellite splats
  for (let i = 0; i < 26; i++) {
    const a = rand(0, Math.PI * 2), r = rand(26, 58);
    g.fillStyle = 'rgba(' + Math.floor(rand(80, 130)) + ',' + Math.floor(rand(3, 12)) + ',' + Math.floor(rand(4, 12)) + ',' + rand(0.5, 0.95).toFixed(2) + ')';
    g.beginPath();
    g.ellipse(64 + Math.cos(a) * r, 62 + Math.sin(a) * r * 0.9, rand(1.5, 7), rand(1.5, 6), rand(0, 3), 0, Math.PI * 2);
    g.fill();
  }
  // gravity drips
  for (let i = 0; i < 5; i++) {
    const x = 64 + rand(-22, 22);
    g.strokeStyle = 'rgba(90,6,8,0.85)'; g.lineWidth = rand(1.5, 4);
    g.beginPath(); g.moveTo(x, 70); g.lineTo(x + rand(-2, 2), 70 + rand(18, 44)); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function bannerTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#3a0b10'); grad.addColorStop(0.5, '#7f1620'); grad.addColorStop(1, '#3a0b10');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 256);
  g.strokeStyle = 'rgba(255,220,180,0.25)'; g.lineWidth = 3;
  g.strokeRect(8, 8, 112, 240);
  // vertical stitching
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1;
  for (let x = 0; x < 128; x += 6) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); }
  // family crest (mon) instead of lettering: ring, diamond and three leaves
  g.strokeStyle = '#f8e9d2'; g.lineWidth = 7;
  g.beginPath(); g.arc(64, 110, 44, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#f8e9d2';
  g.beginPath(); g.moveTo(64, 78); g.lineTo(90, 110); g.lineTo(64, 142); g.lineTo(38, 110); g.closePath(); g.fill();
  g.globalAlpha = 0.9;
  [0, 1, 2].forEach(i => {
    const a = -Math.PI / 2 + i * (Math.PI * 2 / 3);
    g.beginPath(); g.arc(64 + Math.cos(a) * 58, 110 + Math.sin(a) * 58, 9, 0, Math.PI * 2); g.fill();
  });
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function buildWorld() {
  /* ================= materials ================= */
  const woodBump = makeBumpTexture('wood', 3, 3);
  const stoneBump = makeBumpTexture('stone', 2, 2);
  const woodM = new THREE.MeshStandardMaterial({ map: woodTexture(), bumpMap: woodBump, bumpScale: 0.03, color: 0x9a6a45, roughness: 0.9 });
  const darkWood = new THREE.MeshStandardMaterial({ map: woodTexture(), bumpMap: woodBump, bumpScale: 0.035, color: 0x4a2f22, roughness: 0.92 });
  const redLacquer = new THREE.MeshStandardMaterial({ color: 0x8c2a22, roughness: 0.55, metalness: 0.08, map: woodTexture(), bumpMap: woodBump, bumpScale: 0.02 });
  const stoneM = new THREE.MeshStandardMaterial({ map: stoneTexture(), bumpMap: stoneBump, bumpScale: 0.045, color: 0x9aa0a6, roughness: 0.95 });
  const plaster = mat(0xefe6d6, 0.92);
  const roofM = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.72, metalness: 0.18 });
  const goldM = new THREE.MeshStandardMaterial({ color: 0xd7a93a, roughness: 0.32, metalness: 0.9 });
  const barkM = new THREE.MeshStandardMaterial({ map: woodTexture(), bumpMap: woodBump, bumpScale: 0.05, color: 0x5b4034, roughness: 0.95 });

  const tileM = roofM.clone(); tileM.side = THREE.DoubleSide;
  const windowM = new THREE.MeshStandardMaterial({ color: 0x2a211c, emissive: 0xffb45a, emissiveIntensity: 0.15, roughness: 0.7 });
  scene.userData.windowMat = windowM;

  /* ================= sky ================= */
  const sky = new THREE.Mesh(new THREE.SphereGeometry(120, 48, 32),
    new THREE.MeshBasicMaterial({ map: makeSkyTexture(), side: THREE.BackSide, fog: false }));
  scene.add(sky);

  // setting sun + halo
  const sun = new THREE.Mesh(new THREE.CircleGeometry(5.4, 40), new THREE.MeshBasicMaterial({ color: 0xffe9b0, fog: false }));
  sun.position.set(15, 13, -78); scene.add(sun);
  const halo = new THREE.Mesh(new THREE.CircleGeometry(18, 40),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, map: dotTexture(), transparent: true, opacity: 0.55,
      depthWrite: false, fog: false }));
  halo.position.set(15, 13, -79); scene.add(halo);

  // long evening clouds: soft painted sheets in two depth layers, so they read
  // as vapour drifting behind the treeline rather than as flattened spheres
  const cloudMat = new THREE.MeshBasicMaterial({
    map: cloudTexture(), color: 0xffd3a8, transparent: true, opacity: 0.2,
    depthWrite: false, fog: false, side: THREE.DoubleSide
  });
  const clouds = [];
  [[-70, 1.0, 0.55], [-96, 1.7, 0.32]].forEach(([cz, sizeK, driftK]) => {
    for (let i = 0; i < 8; i++) {
      const cl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cloudMat);
      const w = rand(34, 62) * sizeK;
      cl.scale.set(w, w * rand(0.14, 0.24), 1);
      cl.position.set(rand(-95, 95), rand(11, 24) + (sizeK > 1 ? 7 : 0), cz + rand(-7, 7));
      cl.userData.drift = rand(0.35, 0.95) * driftK;
      cl.renderOrder = -1;
      scene.add(cl);
      clouds.push(cl);
    }
  });
  scene.userData.cloudMat = cloudMat;
  scene.userData.clouds = clouds;

  /* ================= lighting ================= */
  const amb = new THREE.AmbientLight(0xffe6c8, 0.18); scene.add(amb);
  const fill = new THREE.DirectionalLight(0xbfd4ff, 0.5);   // front fill so fighters pop
  fill.position.set(-2, 5, 12); scene.add(fill);
  const hemi = new THREE.HemisphereLight(0xb9c4f0, 0x4e3a2b, 0.8); scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xffcf9a, 1.35);
  sunLight.position.set(12, 14, 7);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  // tighter frustum centered on the duel target nearly doubles shadow crispness on armor & blades
  sunLight.shadow.camera.left = -8.5; sunLight.shadow.camera.right = 8.5;
  sunLight.shadow.camera.top = 7.5; sunLight.shadow.camera.bottom = -4.5;
  sunLight.shadow.camera.far = 42; sunLight.shadow.bias = -0.00035;
  scene.add(sunLight);
  scene.add(sunLight.target);
  const bounce = new THREE.DirectionalLight(0xff9a5c, 0.22); // warm ground bounce
  bounce.position.set(-7, 1, -5); scene.add(bounce);
  // cool rim light from behind: carves the silhouettes out of the warm backdrop
  const rim = new THREE.DirectionalLight(0x9ec8ff, 0.6);
  rim.position.set(-6, 8, -16); scene.add(rim);

  // subtle volumetric sunbeams streaming past the torii gate (sunset & day)
  const beamGroup = new THREE.Group();
  const beamTex = (function () {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, 'rgba(255,220,170,0)');
    gr.addColorStop(0.28, 'rgba(255,220,170,0.45)');
    gr.addColorStop(1, 'rgba(255,220,170,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
    const gx = g.createLinearGradient(0, 0, 64, 0);
    gx.addColorStop(0, 'rgba(0,0,0,1)'); gx.addColorStop(0.5, 'rgba(0,0,0,0)'); gx.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = gx; g.fillRect(0, 0, 64, 256);
    return new THREE.CanvasTexture(c);
  })();
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffd7a0, map: beamTex, transparent: true, opacity: 0.14,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false
  });
  [[-6.2, 5.4, -12.4, 1.5], [-3.8, 5.2, -10.5, 2.8], [0.4, 5.6, -11.2, 3.4],
   [2.6, 5.4, -12.8, 1.8], [4.2, 5.0, -10.2, 2.6]].forEach(([bx, by, bz, w]) => {
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(w, 12.5), beamMat);
    beam.position.set(bx, by, bz);
    beam.rotation.z = -0.36;
    beamGroup.add(beam);
  });
  scene.add(beamGroup);
  scene.userData.sunbeams = beamGroup;
  scene.userData.beamMat = beamMat;

  // handles for the quality/time-of-day systems
  scene.userData.lights = { sun: sunLight, hemi, amb, fill, bounce, rim, sunDisc: sun, halo };
  scene.userData.sky = sky;

  /* ================= bamboo, hanging lanterns ================= */
  scene.userData.wind = scene.userData.wind || [];      // anything that bends in the wind
  (function bambooGrove() {
    const caneM = new THREE.MeshStandardMaterial({ color: 0x646e3c, roughness: 0.8 });
    const leafM = new THREE.MeshStandardMaterial({ color: 0x3f5f28, roughness: 0.85, side: THREE.DoubleSide });
    for (let c = 0; c < 3; c++) {
      const bx = c === 0 ? -17 : c === 1 ? 18 : -21, bz = c === 0 ? -6 : c === 1 ? -8 : 6;
      const group = new THREE.Group();
      for (let i = 0; i < 9; i++) {
        const h = rand(5, 9);
        const pivot = new THREE.Group();
        pivot.position.set(rand(-1.6, 1.6), 0, rand(-1.4, 1.4));
        pivot.rotation.z = rand(-0.06, 0.06);
        const cane = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, h, 6), caneM);
        cane.position.y = h / 2;
        cane.castShadow = true;
        pivot.add(cane);
        for (let l = 0; l < 3; l++) {
          const leaf = new THREE.Mesh(new THREE.PlaneGeometry(rand(0.5, 0.9), rand(0.3, 0.5)), leafM);
          leaf.position.set(rand(-0.4, 0.4), h - rand(0.2, 1.6), rand(-0.4, 0.4));
          leaf.rotation.set(rand(-0.6, 0.6), rand(0, 3), rand(-0.5, 0.5));
          pivot.add(leaf);
          scene.userData.wind.push({ obj: leaf, ph: rand(0, 6.28), rz: leaf.rotation.z, rx: leaf.rotation.x, amp: rand(0.8, 1.5), leaf: true });
        }
        group.add(pivot);
        scene.userData.wind.push({ obj: pivot, ph: rand(0, 6.28), rz: pivot.rotation.z, amp: rand(0.6, 1.3), leaf: false });
      }
      group.position.set(bx, 0, bz); scene.add(group);
    }
  })();
  (function hangingLanterns() {
    const paper = new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xff9a3c, emissiveIntensity: 1.1, roughness: 0.8 });
    const poleM = new THREE.MeshStandardMaterial({ color: 0x2a1f18, roughness: 0.9 });
    const spots = [[-6.5, -3.2], [6.5, -3.2]];
    spots.forEach(([x, z], i) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.1, 8), poleM);
      pole.position.set(x, 1.55, z); pole.castShadow = true; scene.add(pole);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.7, 6), poleM);
      arm.rotation.z = Math.PI / 2; arm.position.set(x + (x < 0 ? 0.32 : -0.32), 3.05, z); scene.add(arm);
      const lx = x + (x < 0 ? 0.62 : -0.62);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.34, 10), paper);
      lamp.position.set(lx, 2.78, z); scene.add(lamp);
      const bloomCard = glowSprite(1.7, 0xffb066, 0.5);
      bloomCard.position.set(lx, 2.78, z + 0.05); scene.add(bloomCard);
      const glow = new THREE.PointLight(0xffb066, 1.5, 9, 2);
      glow.position.set(lx, 2.7, z); scene.add(glow);
      if (i === 0) scene.userData.lights.lantern = glow;
      else scene.userData.lights.lanternR = glow;
    });
  })();

  /* ================= valley mist ================= */
  // wide, additive sheets drifting low behind the treeline: the cheap trick that
  // makes a lit scene feel like it has air in it
  const mistMat = new THREE.MeshBasicMaterial({
    map: mistTexture(), color: 0xffc9a0, transparent: true, opacity: 0.075,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide
  });
  const mists = [];
  for (let i = 0; i < 5; i++) {
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(130, rand(9, 17)), mistMat);
    sheet.position.set(rand(-45, 45), rand(0.5, 2.6), -24 - i * 9 + rand(-3, 3));
    sheet.rotation.x = -0.05;
    sheet.userData.drift = rand(0.3, 0.9);
    sheet.renderOrder = 2;
    scene.add(sheet);
    mists.push(sheet);
  }
  scene.userData.mists = mists;
  scene.userData.mistMat = mistMat;

  /* ================= ground ================= */
  const groundTex = makeGroundTexture();
  // a single 1024px map stretched over 80 m is mush: tile it so the gravel reads
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(6, 4);
  if (renderer && renderer.capabilities && renderer.capabilities.getMaxAnisotropy) {
    groundTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }
  const groundBump = makeBumpTexture('stone', 6, 4);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 60),
    new THREE.MeshStandardMaterial({ map: groundTex, bumpMap: groundBump, bumpScale: 0.04, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  scene.userData.ground = ground;

  // a second, un-tiled pass of broad dirt/moss blotches to break the 6x4 repeat
  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = 512; patchCanvas.height = 384;
  const pg = patchCanvas.getContext('2d');
  pg.clearRect(0, 0, 512, 384);          // transparent base: only the blotches show
  for (let i = 0; i < 200; i++) {
    const r = rand(18, 96);
    const x = rand(-40, 552), y = rand(-40, 424);
    const moss = Math.random() < 0.34;
    const rg = pg.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, (moss ? 'rgba(74,92,58,' : 'rgba(58,46,38,') + rand(0.12, 0.3).toFixed(2) + ')');
    rg.addColorStop(0.6, (moss ? 'rgba(74,92,58,' : 'rgba(58,46,38,') + rand(0.04, 0.12).toFixed(2) + ')');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    pg.fillStyle = rg; pg.beginPath(); pg.arc(x, y, r, 0, 7); pg.fill();
  }
  const patchTex = new THREE.CanvasTexture(patchCanvas);
  patchTex.encoding = THREE.sRGBEncoding;
  const patches = new THREE.Mesh(new THREE.PlaneGeometry(80, 60),
    new THREE.MeshBasicMaterial({ map: patchTex, transparent: true, opacity: 1,
      depthWrite: false, fog: true }));
  patches.rotation.x = -Math.PI / 2;
  patches.position.y = 0.002;
  patches.renderOrder = 0;
  scene.add(patches); scene.userData.patches = patches;

  // Single un-tiled packed-earth dohyo fighting ring (decoupled from tiled gravel)
  const dohyo = new THREE.Mesh(new THREE.PlaneGeometry(14, 7),
    new THREE.MeshStandardMaterial({ map: dohyoRingTexture(), transparent: true, depthWrite: false, roughness: 0.96 }));
  dohyo.rotation.x = -Math.PI / 2; dohyo.position.y = 0.004; dohyo.receiveShadow = true;
  dohyo.renderOrder = 1;                  // above the ground blotches, below the blood
  scene.add(dohyo); scene.userData.dohyo = dohyo;

  // Blood splatter layer (dynamic canvas texture, world x in [-14,14], z in [-4,4])
  // Lit standard material with low roughness so wet blood darkens at night and catches specular sheen
  const sc = document.createElement('canvas'); sc.width = 1024; sc.height = 256;
  splatCtx = sc.getContext('2d');
  splatTex = new THREE.CanvasTexture(sc);
  splatTex.encoding = THREE.sRGBEncoding;
  const splat = new THREE.Mesh(new THREE.PlaneGeometry(28, 8),
    new THREE.MeshStandardMaterial({ map: splatTex, transparent: true, depthWrite: false, roughness: 0.22, metalness: 0.12 }));
  splat.rotation.x = -Math.PI / 2; splat.position.y = 0.012; splat.receiveShadow = true;
  splat.renderOrder = 2;
  scene.add(splat);

  /* ================= distant landscape ================= */
  // Mt. Fuji with snow cap
  const fuji = new THREE.Group();
  fuji.add(new THREE.Mesh(mountainGeometry(27, 17),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));
  fuji.position.set(-36, 0, -70); fuji.scale.setScalar(1.55); scene.add(fuji);

  for (let i = 0; i < 6; i++) {          // mist lying round the foot of the mountain
    const puff = glowSprite(1, 0xd9c6d0, 0.16);
    puff.scale.set(rand(24, 34), rand(4, 7), 1);
    puff.position.set(-60 + i * 9, rand(1, 3.5), -54);
    scene.add(puff);
  }

  // layered hazy ridges for depth: four silhouettes, each further back and
  // lighter, so the fog does the aerial perspective instead of hiding everything
  [
    { z: -58, w: 300, h: 20, c: 0x39324e, s: 1.7 },
    { z: -72, w: 340, h: 27, c: 0x49416a, s: 3.1 },
    { z: -88, w: 380, h: 34, c: 0x5b5379, s: 5.4 },
    { z: -106, w: 420, h: 42, c: 0x6d6688, s: 7.9 }
  ].forEach(r => {
    const ridge = new THREE.Mesh(ridgeGeometry(r.w, r.h, r.s),
      new THREE.MeshBasicMaterial({ color: r.c, fog: true }));
    ridge.position.set(0, 0, r.z);
    scene.add(ridge);
  });
  // the valley floor, tucked under the dojo ground so nothing floats over a void
  const valley = new THREE.Mesh(new THREE.PlaneGeometry(460, 280),
    new THREE.MeshBasicMaterial({ color: 0x241f2c, fog: true }));
  valley.rotation.x = -Math.PI / 2;
  valley.position.set(0, -0.05, -130);   // just under the dojo ground, so nothing floats
  scene.add(valley);

  /* ---- five-storey pagoda ---- */
  (function pagoda(px, pz, s) {
    const g = new THREE.Group(); g.position.set(px, 0, pz); g.scale.setScalar(s);
    const base = new THREE.Mesh(new THREE.BoxGeometry(9.5, 1.2, 9.5), stoneM);
    base.position.y = 0.6; base.receiveShadow = true; g.add(base);
    for (let i = 0; i < 5; i++) {
      const w = 6.6 - i * 0.95, y = 1.2 + i * 2.3;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.9, w), plaster);
      wall.position.y = y + 0.95; wall.castShadow = true; g.add(wall);
      // timber window band
      const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.5, w + 0.04), darkWood);
      band.position.y = y + 1.5; g.add(band);
      const roof = new THREE.Mesh(curvedRoofGeometry(w * 1.55, 1.15), tileM);
      roof.position.y = y + 1.6; roof.castShadow = true; g.add(roof);
      [-0.22, 0.22].forEach(k => {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.16, 0.55), windowM);
        win.position.set(k * w, y + 0.8, w / 2 + 0.02); g.add(win);
      });
    }
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.16, 3.6, 8), goldM);
    spire.position.y = 1.2 + 5 * 2.3 + 1.2; g.add(spire);
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22 - i * 0.03, 0.03, 6, 14), goldM);
      ring.rotation.x = Math.PI / 2; ring.position.y = 1.2 + 5 * 2.3 + 0.8 + i * 0.32; g.add(ring);
    }
    scene.add(g);
  })(-18, -32, 1);

  /* ---- castle keep (Himeji style) ---- */
  (function castle(px, pz, s) {
    const g = new THREE.Group(); g.position.set(px, 0, pz); g.scale.setScalar(s);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(8, 11.5, 4.5, 6), stoneM);
    base.position.y = 2.2; base.castShadow = true; g.add(base);
    for (let i = 0; i < 3; i++) {
      const w = 9 - i * 2.1, y = 4.4 + i * 2.9;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 2.5, w * 0.82), plaster);
      wall.position.y = y; wall.castShadow = true; g.add(wall);
      const roof = new THREE.Mesh(curvedRoofGeometry(w * 1.45, 1.2), tileM);
      roof.position.y = y + 1.15; roof.castShadow = true; g.add(roof);
      [-0.25, 0, 0.25].forEach(k => {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.1, 0.7), windowM);
        win.position.set(k * w, y, w * 0.41 + 0.02); g.add(win);
      });
    }
    // golden shachihoko on the ridge
    [-0.9, 0.9].forEach(x => {
      const fish = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.6, 6), goldM);
      fish.position.set(x, 4.4 + 3 * 2.9 + 0.4, 0); g.add(fish);
    });
    scene.add(g);
  })(21, -36, 1);

  /* ---- torii gate ---- */
  (function torii(px, pz, s) {
    const g = new THREE.Group(); g.position.set(px, 0, pz); g.scale.setScalar(s);
    [-2.7, 2.7].forEach(x => {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.31, 5.2, 14), redLacquer);
      pillar.position.set(x, 2.6, 0); pillar.castShadow = true; g.add(pillar);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.47, 0.42, 14), stoneM);
      foot.position.set(x, 0.21, 0); g.add(foot);
    });
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(6.7, 0.26, 0.36), redLacquer);
    nuki.position.y = 4.0; g.add(nuki);
    const gakuzuka = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.05, 0.34), redLacquer);
    gakuzuka.position.y = 4.6; g.add(gakuzuka);
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.84, 0.1), goldM);
    plaque.position.set(0, 4.6, 0.22); g.add(plaque);
    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.34, 0.5), redLacquer);
    kasagi.position.y = 5.2; kasagi.castShadow = true; g.add(kasagi);
    const shimaki = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.2, 0.64), darkWood);
    shimaki.position.y = 5.5; g.add(shimaki);
    scene.add(g);
  })(0, -13, 1);

  /* ---- sakura trees ---- */
  function sakuraClusterTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    const cols = ['#fbcfe8', '#f9a8d4', '#f472b6', '#fda4af', '#ffe4e6'];
    for (let i = 0; i < 48; i++) {
      const a = rand(0, Math.PI * 2), r = Math.pow(Math.random(), 0.7) * 46;
      g.fillStyle = cols[i % cols.length];
      g.globalAlpha = rand(0.75, 0.98);
      g.beginPath();
      g.ellipse(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, rand(7, 15), rand(5, 11), rand(0, Math.PI), 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    return t;
  }
  const sakuraTex = sakuraClusterTexture();
  const blossomMats = [0xfbcfe8, 0xf9a8d4, 0xfda4af].map(c =>
    new THREE.MeshStandardMaterial({ map: sakuraTex, color: c, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.88 }));
  function sakura(px, pz, s) {
    const g = new THREE.Group(); g.position.set(px, 0, pz); g.scale.setScalar(s);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.33, 3.3, 12), barkM);
    trunk.position.y = 1.65; trunk.rotation.z = rand(-0.07, 0.07); trunk.castShadow = true; g.add(trunk);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rand(-0.35, 0.35);
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 1.85, 8), barkM);
      br.position.set(Math.cos(a) * 0.62, 2.85 + rand(-0.2, 0.4), Math.sin(a) * 0.62);
      br.rotation.z = Math.cos(a) * 0.78; br.rotation.x = -Math.sin(a) * 0.78;
      br.castShadow = true; g.add(br);
    }
    // many small blossom sprays, in a few batches so each can sway on its own
    const spray = new THREE.PlaneGeometry(1, 1);
    for (let b = 0; b < 6; b++) {
      const a = (b / 6) * Math.PI * 2;
      const cx = Math.cos(a) * 1.05, cy = 3.55 + rand(-0.35, 0.55), cz = Math.sin(a) * 1.05;
      const clump = new THREE.Group(); clump.position.set(cx, cy, cz);
      const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.05, 1.2, 5), barkM);
      twig.position.set(-cx * 0.2, -0.3, -cz * 0.2); twig.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
      clump.add(twig);
      clump.add(scatter(spray, blossomMats[b % blossomMats.length], 34, o => {
        o.position.set(rand(-0.95, 0.95), rand(-0.6, 0.75), rand(-0.95, 0.95));
        o.rotation.set(rand(-1, 1), rand(0, Math.PI), rand(-1, 1));
        o.scale.setScalar(rand(0.32, 0.6));
      }));
      g.add(clump);
      scene.userData.wind.push({ obj: clump, ph: rand(0, 6.28), rz: 0, rx: 0, amp: rand(0.25, 0.5), leaf: true });
    }
    const petal = new THREE.CircleGeometry(0.045, 5);     // fallen petals under the tree
    g.add(scatter(petal, blossomMats[0], 130, o => {
      const a = rand(0, 6.28), r = Math.sqrt(Math.random()) * 2.6;
      o.position.set(Math.cos(a) * r, 0.015, Math.sin(a) * r);
      o.rotation.set(-Math.PI / 2, 0, rand(0, 6.28));
    }));
    scene.add(g);
  }
  sakura(-8.6, -6.5, 1.05); sakura(9.2, -7.8, 0.95);
  sakura(-15, -14, 1.25); sakura(16, -15, 1.15);

  /* ---- bamboo grove ---- */
  const bambooMat = mat(0x4c5a34, 0.85);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x55693a, side: THREE.DoubleSide, roughness: 0.9 });
  const nodeGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.045, 7);
  const nodeMat = mat(0x8a8a58, 0.8);
  const bladeGeo = new THREE.CircleGeometry(0.3, 6); bladeGeo.scale(1, 0.18, 1);
  for (let i = 0; i < 34; i++) {
    const bx = rand(-26, 26), bz = rand(-24, -16), h = rand(5, 8.5);
    const pivot = new THREE.Group();
    pivot.position.set(bx, 0, bz);
    pivot.rotation.z = rand(-0.05, 0.05);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(rand(0.05, 0.08), rand(0.07, 0.11), h, 7), bambooMat);
    stalk.position.y = h / 2;
    stalk.castShadow = true; pivot.add(stalk);
    pivot.add(scatter(nodeGeo, nodeMat, Math.floor(h / 0.8), (o, n) => { o.position.y = (n + 1) * 0.78; }));
    pivot.add(scatter(bladeGeo, leafMat, 38, o => {
      o.position.set(rand(-0.6, 0.6), h - rand(-0.2, 2.6), rand(-0.45, 0.45));
      o.rotation.set(rand(-0.6, 0.6), rand(0, 3.14), rand(-0.9, 0.9));
      o.scale.setScalar(rand(0.55, 1.1));
    }));
    for (let j = 0; j < 2; j++) {
      const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.22), leafMat);
      leaf.position.set(rand(-0.5, 0.5), h - rand(0.3, 1.6), rand(-0.4, 0.4));
      leaf.rotation.set(rand(-0.4, 0.4), rand(0, 3.14), rand(-0.5, 0.5));
      leaf.castShadow = true; pivot.add(leaf);
      scene.userData.wind.push({ obj: leaf, ph: rand(0, 6.28), rz: leaf.rotation.z, rx: leaf.rotation.x,
        amp: rand(0.8, 1.6), leaf: true });
    }
    scene.add(pivot);
    // pivot sits at the base (y = 0) so only the top sways in the wind
    scene.userData.wind.push({ obj: pivot, ph: rand(0, 6.28), rz: pivot.rotation.z, amp: rand(0.6, 1.4), leaf: false });
  }

  /* ---- stone lanterns (toro) with warm light ---- */
  function toro(px, pz, s) {
    const g = new THREE.Group(); g.position.set(px, 0, pz); g.scale.setScalar(s);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.28, 9), stoneM);
    base.position.y = 0.14; base.castShadow = true; g.add(base);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.92, 9), stoneM);
    shaft.position.y = 0.74; shaft.castShadow = true; g.add(shaft);
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.27, 0.16, 9), stoneM);
    plat.position.y = 1.27; g.add(plat);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.36, 0.34),
      new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffa64d, emissiveIntensity: 1.5 }));
    lamp.position.y = 1.53; g.add(lamp);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.36, 6), stoneM);
    cap.position.y = 1.89; cap.castShadow = true; g.add(cap);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), stoneM);
    knob.position.y = 2.1; g.add(knob);
    const pl = new THREE.PointLight(0xffa54d, 0.45, 8, 2); pl.position.y = 1.53; g.add(pl);
    const bloom = glowSprite(1.15, 0xffa54d, 0.42);
    bloom.position.y = 1.53; g.add(bloom);
    scene.add(g);
  }
  toro(-6.8, -3.6, 1); toro(6.8, -3.6, 1);
  toro(-12, -9, 0.9); toro(12, -9, 0.9);

  /* ---- noren banner (pivots from top rod in the breeze) ---- */
  const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTexture(), side: THREE.DoubleSide, roughness: 0.92 });
  const makeBanner = (bx, by, bz, ry) => {
    const pv = new THREE.Group();
    pv.position.set(bx, by + 1.7, bz);
    pv.rotation.y = ry;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 3.4), bannerMat);
    mesh.position.y = -1.7;
    pv.add(mesh);
    scene.add(pv);
    scene.userData.wind.push({ obj: pv, ph: rand(0, 6.28), rz: 0, rx: 0, amp: 1.2, leaf: true });
  };
  makeBanner(-12.5, 2.9, -19, 0.5);
  makeBanner(13, 2.7, -20, -0.55);

  /* ---- stepping stones to the torii ---- */
  const flagM = new THREE.MeshStandardMaterial({ map: stoneTexture(), bumpMap: stoneBump, bumpScale: 0.05, color: 0x5f6266, roughness: 1 });
  const mossM = mat(0x44502c, 1);
  for (let i = 0; i < 12; i++) {
    const x = Math.sin(i * 0.55) * 0.55, z = -3.5 - i * 0.82;
    const stone = new THREE.Mesh(new THREE.CylinderGeometry(rand(0.3, 0.4), rand(0.36, 0.46), 0.06, 7), flagM);
    stone.position.set(x + rand(-0.08, 0.08), 0.03, z);
    stone.scale.set(rand(1.05, 1.4), 1, rand(0.65, 0.85));
    stone.rotation.y = rand(-0.5, 0.5);
    stone.receiveShadow = true; scene.add(stone);
    scene.add(scatter(new THREE.ConeGeometry(0.06, 0.07, 4), mossM, 9, o => {
      const a = rand(0, 6.28);
      o.position.set(x + Math.cos(a) * 0.55, 0.025, z + Math.sin(a) * 0.34);
    }));
  }

  /* ---- tufts, pebbles and worn earth around the ring ---- */
  const outsideRing = o => {
    let x, z;
    do { x = rand(-15, 15); z = rand(-11, 2.5); } while ((x * x) / 49 + (z * z) / 12 < 1.05 || (Math.abs(x) < 1.2 && z < -3));
    o.position.set(x, Physics.sampleGround(x, z).y, z);
    o.rotation.y = rand(0, 6.28);
  };
  scene.add(scatter(new THREE.ConeGeometry(0.025, 0.24, 3), mat(0x5d6b38, 1), 900, o => {
    outsideRing(o); o.position.y += 0.08; o.rotation.z = rand(-0.4, 0.4); o.scale.setScalar(rand(0.5, 1.2));
  }));
  scene.add(scatter(new THREE.DodecahedronGeometry(0.06, 0), mat(0x77726b, 1), 260, o => {
    outsideRing(o); o.scale.set(rand(0.4, 1.3), rand(0.25, 0.6), rand(0.4, 1.3));
  }));

  /* ---- rocks & grass ---- */
  const rockMat = mat(0x6b7280, 1);
  for (let i = 0; i < 10; i++) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(0.25, 0.7), 0), rockMat);
    const side = i % 2 ? 1 : -1;
    rock.position.set(side * rand(9.5, 13), 0.15, rand(-4, 3));
    rock.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
    rock.castShadow = true; scene.add(rock);
  }
  const grassMat = mat(0x4d7c3a, 1);
  for (let i = 0; i < 60; i++) {
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.07, rand(0.18, 0.34), 5), grassMat);
    const side = Math.random() < 0.5 ? -1 : 1;
    tuft.position.set(side * rand(9, 16), 0.1, rand(-6, 5));
    scene.add(tuft);
  }
}
function splat(x, z, rMeters) {
  if (!bloodOn || !splatCtx) return;
  const u = (x + 14) / 28 * 1024, v = (z + 4) / 8 * 256, r = rMeters * 36.6;
  const g = splatCtx.createRadialGradient(u, v, 0, u, v, r);
  g.addColorStop(0, 'rgba(130,8,8,0.9)'); g.addColorStop(0.55, 'rgba(95,5,5,0.55)'); g.addColorStop(1, 'rgba(80,4,4,0)');
  splatCtx.fillStyle = g; splatCtx.beginPath(); splatCtx.arc(u, v, r, 0, 7); splatCtx.fill();
  splatTex.needsUpdate = true;
}
function clearSplat() { if (splatCtx) { splatCtx.clearRect(0, 0, 1024, 256); splatTex.needsUpdate = true; } }

/* ================= Particles (blood + sparks) ================= */
const MAXP = 2600;
let pGeo, pPos, pCol, sGeo, sPos, sCol, parts = [];
function initParticles() {
  const sprite = dotTexture();
  pGeo = new THREE.BufferGeometry();
  pPos = new Float32Array(MAXP * 3); pCol = new Float32Array(MAXP * 3);
  sGeo = new THREE.BufferGeometry();
  sPos = new Float32Array(MAXP * 3); sCol = new Float32Array(MAXP * 3);
  for (let i = 0; i < MAXP; i++) {
    pPos[i * 3 + 1] = -999;
    sPos[i * 3 + 1] = -999;
    parts.push({ alive: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, t: 0, life: 1, blood: true });
  }
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3).setUsage(THREE.DynamicDrawUsage));
  const bloodPts = new THREE.Points(pGeo, new THREE.PointsMaterial({
    size: 0.11, map: sprite, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false
  }));
  bloodPts.frustumCulled = false; scene.add(bloodPts);

  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3).setUsage(THREE.DynamicDrawUsage));
  sGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3).setUsage(THREE.DynamicDrawUsage));
  const sparkPts = new THREE.Points(sGeo, new THREE.PointsMaterial({
    size: 0.13, map: sprite, vertexColors: true, transparent: true, opacity: 0.95,
    depthWrite: false, blending: THREE.AdditiveBlending
  }));
  sparkPts.frustumCulled = false; scene.add(sparkPts);
}
let particleSkip = 0;
function spawnP(x, y, z, vx, vy, vz, life, r, g, b, blood) {
  if (particleBudget < 1) {                       // low quality: thin the effects out
    particleSkip = (particleSkip + particleBudget) % 1;
    if (particleSkip > particleBudget) return;
  }
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i];
    if (!p.alive) {
      p.alive = true; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.t = 0; p.life = life; p.blood = blood;
      if (blood) {
        pCol[i * 3] = r; pCol[i * 3 + 1] = g; pCol[i * 3 + 2] = b;
        sPos[i * 3 + 1] = -999;
      } else {
        sCol[i * 3] = r; sCol[i * 3 + 1] = g; sCol[i * 3 + 2] = b;
        pPos[i * 3 + 1] = -999;
      }
      return;
    }
  }
}
function spawnBlood(x, y, z, dirX, count, power) {
  if (!bloodOn) { spawnSparks(x, y, z, Math.floor(count / 3)); return; }
  for (let i = 0; i < count; i++) {
    const a = rand(-0.9, 0.9), up = rand(0.2, 1.4);
    const sp = rand(0.4, 1) * power;
    const bright = Math.random() < 0.4;
    spawnP(x, y, z,
      dirX * sp * rand(0.5, 1.3) + rand(-0.8, 0.8),
      up * sp * 0.7,
      rand(-1.1, 1.1),
      rand(0.5, 1.4),
      bright ? 0.62 : 0.34, bright ? 0.06 : 0.025, bright ? 0.05 : 0.02, true);
  }
}
function spawnSparks(x, y, z, count) {
  for (let i = 0; i < count; i++) {
    const a = rand(0, Math.PI * 2), sp = rand(1.5, 5);
    spawnP(x, y, z, Math.cos(a) * sp, Math.abs(Math.sin(a)) * sp * 0.7 + 0.5, rand(-1.5, 1.5), rand(0.2, 0.5), 1, 0.85, 0.4, false);
  }
}
function updateParticles(dt) {
  let bloodDirty = false, sparkDirty = false;
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i];
    if (!p.alive) continue;
    p.t += dt;
    if (p.t >= p.life) {
      p.alive = false;
      pPos[i * 3 + 1] = -999;
      if (sPos) sPos[i * 3 + 1] = -999;
      if (p.blood) bloodDirty = true; else sparkDirty = true;
      continue;
    }
    p.vy -= 13 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y < 0.03) {
      p.y = 0.03;
      if (p.blood && Math.random() < 0.35) splat(p.x, p.z, rand(0.06, 0.2));
      p.alive = false;
      pPos[i * 3 + 1] = -999;
      if (sPos) sPos[i * 3 + 1] = -999;
      if (p.blood) bloodDirty = true; else sparkDirty = true;
      continue;
    }
    if (p.blood) {
      pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.y; pPos[i * 3 + 2] = p.z;
      bloodDirty = true;
    } else if (sPos) {
      sPos[i * 3] = p.x; sPos[i * 3 + 1] = p.y; sPos[i * 3 + 2] = p.z;
      sparkDirty = true;
    }
  }
  if (bloodDirty) {
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.color.needsUpdate = true;
  }
  if (sparkDirty && sGeo) {
    sGeo.attributes.position.needsUpdate = true;
    sGeo.attributes.color.needsUpdate = true;
  }
}
/* Floating embers + dust motes drifting through the arena light */
let emberGeo, emberPos, embers = [];
const EMBER_MAX = 240;   // == QUALITY.high.embers, the largest cap
function initEmbers() {
  emberGeo = new THREE.BufferGeometry();
  // allocate for the HIGH preset (EMBER_MAX) and let drawRange pick how many
  // show, otherwise High asked the GPU to read vertices past the buffer end
  emberPos = new Float32Array(EMBER_MAX * 3);
  const colors = new Float32Array(EMBER_MAX * 3);
  for (let i = 0; i < EMBER_MAX; i++) {
    const x = rand(-14, 14), y = rand(0.1, 4.2), z = rand(-5, 4);
    emberPos[i * 3] = x; emberPos[i * 3 + 1] = y; emberPos[i * 3 + 2] = z;
    embers.push({ sp: rand(0.1, 0.4), ph: rand(0, 6.28), drift: rand(-0.25, 0.25) });
    const warm = Math.random() < 0.55;
    colors[i * 3] = warm ? 1.0 : 0.85;
    colors[i * 3 + 1] = warm ? 0.72 : 0.88;
    colors[i * 3 + 2] = warm ? 0.42 : 1.0;
  }
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  emberGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const m = new THREE.PointsMaterial({ size: 0.06, map: dotTexture(), vertexColors: true, transparent: true,
    opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending });
  const pts = new THREE.Points(emberGeo, m);
  pts.frustumCulled = false; scene.add(pts);
  pts.geometry.setDrawRange(0, emberCap); scene.userData.embers = pts;
}
function updateEmbers(dt, t) {
  if (!emberGeo) return;
  for (let i = 0; i < embers.length; i++) {
    const e = embers[i];
    emberPos[i * 3 + 1] += e.sp * dt;
    emberPos[i * 3] += Math.sin(t * 0.0007 + e.ph) * e.drift * dt;
    if (emberPos[i * 3 + 1] > 4.4) { emberPos[i * 3 + 1] = 0.1; emberPos[i * 3] = rand(-14, 14); }
  }
  emberGeo.attributes.position.needsUpdate = true;
}

/* Falling petals */
let petalGeo, petalPos, petals = [];
function initPetals() {
  petalGeo = new THREE.BufferGeometry();
  petalPos = new Float32Array(90 * 3);
  for (let i = 0; i < 90; i++) { petals.push({ x: rand(-14, 14), y: rand(0, 8), z: rand(-6, 3), ph: rand(0, 6.28), s: rand(0.4, 1) }); }
  petalGeo.setAttribute('position', new THREE.BufferAttribute(petalPos, 3).setUsage(THREE.DynamicDrawUsage));
  const pts = new THREE.Points(petalGeo, new THREE.PointsMaterial({ color: 0xfb7185, map: dotTexture(), size: 0.12, depthWrite: false, transparent: true, opacity: 0.8 }));
  pts.frustumCulled = false; scene.add(pts); scene.userData.petals = pts;
}
function updatePetals(t, dt) {
  for (let i = 0; i < 90; i++) {
    const p = petals[i];
    p.y -= 0.45 * p.s * dt * 3; p.x += Math.sin(t * 0.001 + p.ph) * dt * 0.8;
    if (p.y < 0) { p.y = rand(6, 8); p.x = rand(-14, 14); }
    petalPos[i * 3] = p.x; petalPos[i * 3 + 1] = p.y; petalPos[i * 3 + 2] = p.z;
  }
  petalGeo.attributes.position.needsUpdate = true;
}

/* soft contact shadow so the fighters sit on the ground instead of hovering */
let contactTex = null;
function makeContactShadow() {
  if (!contactTex) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g2 = c.getContext('2d');
    const rg = g2.createRadialGradient(64, 64, 4, 64, 64, 62);
    rg.addColorStop(0, 'rgba(0,0,0,0.62)');
    rg.addColorStop(0.55, 'rgba(0,0,0,0.28)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g2.fillStyle = rg; g2.fillRect(0, 0, 128, 128);
    contactTex = new THREE.CanvasTexture(c);
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.0),
    new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, opacity: 0.85,
      depthWrite: false, color: 0x000000 }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.012;
  mesh.renderOrder = 3;
  if (webglOK) scene.add(mesh);
  return mesh;
}

/* ================= sky environment (PBR reflections) ================= */
/* three r128 core has no HDR sky, so the IBL is painted into a small equirect
   canvas from the arena palette and baked through PMREM. Metal, lacquer and wet
   stone then reflect the real arena colours instead of a grey void. */
const envCache = {};
function refreshEnvironment() {
  if (!webglOK || !renderer || typeof renderer.getContext !== 'function' || !THREE.PMREMGenerator) return false;
  const a = ARENAS[arena] || ARENAS.sunset;
  const key = arena;
  if (envCache[key]) { scene.environment = envCache[key]; return true; }
  try {
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const g = c.getContext('2d');
    const sky = '#' + new THREE.Color(a.hemiSky).getHexString();
    const fog = '#' + new THREE.Color(a.fog).getHexString();
    const sun = '#' + new THREE.Color(a.sunDisc || a.sun).getHexString();
    const grad = g.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, sky); grad.addColorStop(0.45, fog);
    grad.addColorStop(0.52, fog); grad.addColorStop(1, '#0b0a09');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 64);
    // the sun sits low on the horizon: a hot spot for blades and puddles to catch
    const rg = g.createRadialGradient(96, 30, 0, 96, 30, 16);
    rg.addColorStop(0, sun); rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 128, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const env = pmrem.fromEquirectangular(tex).texture;
    pmrem.dispose(); tex.dispose();
    envCache[key] = env;
    scene.environment = env;
    return true;
  } catch (e) { return false; }
}

/* ================= weather: wind, rain, wet ground ================= */
const Weather = {
  mode: 'auto',                 // auto | clear | rain
  wind: 0.55, gust: 1, rain: 0, rainTarget: 0, next: 40, thunderT: 12, flash: 0,
  drops: null, dropPos: null, dropN: 0, drop: [],
  puddles: [],
  setMode(m) {
    this.mode = (m === 'rain' || m === 'clear') ? m : 'auto';
    if (this.mode === 'rain') this.rainTarget = 1;
    else if (this.mode === 'clear') this.rainTarget = 0;
    else this.next = 30;        // auto: re-decide in half a minute
    return this.mode;
  },
  init() {
    if (!webglOK || !scene) return;
    const cap = quality === 'high' ? 1100 : quality === 'medium' ? 700 : 320;
    this.dropN = cap;
    const pos = new Float32Array(cap * 6);
    for (let i = 0; i < cap; i++) {
      this.drop.push({ x: rand(-16, 16), y: rand(0, 14), z: rand(-7, 4), v: rand(11, 17) });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.LineBasicMaterial({ color: 0xbcd4e8, transparent: true, opacity: 0.0, depthWrite: false });
    this.drops = new THREE.LineSegments(geo, mat);
    this.drops.frustumCulled = false; this.drops.visible = false;
    scene.add(this.drops);
    this.dropPos = pos;

    // standing water: feathered glossy pools that only exist while it is raining
    const puddleMask = dotTexture();
    const pm = new THREE.MeshStandardMaterial({ color: 0x202a36, metalness: 0.78, roughness: 0.08,
      alphaMap: puddleMask, transparent: true, opacity: 0, depthWrite: false });
    for (let i = 0; i < 7; i++) {
      const geo2 = new THREE.PlaneGeometry(rand(1.4, 3.2), rand(1.1, 2.4));
      const pud = new THREE.Mesh(geo2, pm.clone());
      pud.rotation.x = -Math.PI / 2;
      pud.rotation.z = rand(0, Math.PI);
      pud.position.set(rand(-9, 9), 0.006, rand(-3.2, 2.4));
      pud.visible = false; pud.receiveShadow = true;
      scene.add(pud); this.puddles.push(pud);
    }
    // expanding raindrop ripple rings on wet ground & puddles
    this.ripples = [];
    const rGeo = new THREE.RingGeometry(0.14, 0.19, 20);
    for (let i = 0; i < 18; i++) {
      const rm = new THREE.MeshBasicMaterial({ color: 0xcbe3f6, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(rGeo, rm);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(rand(-9, 9), 0.014, rand(-3.5, 2.5));
      ring.visible = false;
      ring.userData = { t: rand(0, 1), dur: rand(0.55, 0.95) };
      scene.add(ring);
      this.ripples.push(ring);
    }
  },
  update(dt, t) {
    if (!webglOK || !scene) return;
    // ---- wind gusts ----
    this.gust = 0.75 + Math.sin(t * 0.00031) * 0.35 + Math.sin(t * 0.00127) * 0.2;
    const wind = scene.userData.wind;
    if (wind) {
      for (let i = 0; i < wind.length; i++) {
        const w = wind[i];
        const sw = Math.sin(t * 0.0009 + w.ph) * 0.6 + Math.sin(t * 0.0023 + w.ph * 1.7) * 0.4;
        const amp = 0.03 * this.gust * w.amp * (0.6 + this.rain * 0.9);
        w.obj.rotation.z = w.rz + sw * amp;
        if (w.leaf) w.obj.rotation.x = w.rx + sw * amp * 3.2;
      }
    }
    // ---- auto weather cycle ----
    if (this.mode === 'auto') {
      this.next -= dt;
      if (this.next <= 0) {
        this.rainTarget = this.rain > 0.3 ? 0 : (Math.random() < 0.55 ? 1 : 0);
        this.next = 32 + Math.random() * 26;
      }
    }
    this.rain = clamp(this.rain + (this.rainTarget - this.rain) * Math.min(1, dt * 0.5), 0, 1);
    const wet = this.rain;

    // ---- rain streaks ----
    if (this.drops) {
      const on = wet > 0.02;
      this.drops.visible = on;
      if (on) {
        this.drops.material.opacity = 0.5 * wet;
        const p = this.dropPos;
        for (let i = 0; i < this.dropN; i++) {
          const d = this.drop[i];
          d.y -= d.v * dt; d.x += this.wind * this.gust * 2.6 * dt;
          if (d.y < 0) {
            if (Math.random() < 0.25 && wet > 0.4) {
              spawnP(d.x, 0.02, d.z, rand(-0.3, 0.3), rand(0.4, 1.1), rand(-0.3, 0.3), 0.5, 0.7, 0.85, 1.0, false);   // cool rain, not yellow-green
            }
            d.y = rand(9, 14); d.x = rand(-16, 16); d.z = rand(-7, 4);
          }
          const i6 = i * 6;
          p[i6] = d.x; p[i6 + 1] = d.y; p[i6 + 2] = d.z;
          p[i6 + 3] = d.x - this.wind * this.gust * 0.09; p[i6 + 4] = d.y + 0.5; p[i6 + 5] = d.z;
        }
        this.drops.geometry.attributes.position.needsUpdate = true;
      }
    }

    // ---- the world gets wet: stone goes dark, glossy, and puddles appear ----
    const g = scene.userData.ground;
    if (g && g.material) {
      const m = g.material;
      m.roughness = lerp(1, 0.28, wet);
      m.metalness = lerp(0.0, 0.35, wet);
      if (!m.userData || m.userData.dry === undefined) m.userData = { dry: m.color.clone() };
      m.color.copy(m.userData.dry).multiplyScalar(lerp(1, 0.62, wet));
    }
    for (let i = 0; i < this.puddles.length; i++) {
      const pud = this.puddles[i];
      pud.visible = wet > 0.06;
      pud.material.opacity = 0.92 * wet;
    }
    if (this.ripples) {
      const showRip = wet > 0.14;
      for (let i = 0; i < this.ripples.length; i++) {
        const ring = this.ripples[i];
        ring.visible = showRip;
        if (!showRip) continue;
        ring.userData.t += dt;
        if (ring.userData.t >= ring.userData.dur) {
          ring.userData.t = 0;
          ring.userData.dur = rand(0.5, 0.95);
          ring.position.set(rand(-9.5, 9.5), 0.014, rand(-3.5, 2.5));
        }
        const k = ring.userData.t / ring.userData.dur;
        ring.scale.setScalar(0.3 + k * 2.2);
        ring.material.opacity = (1 - k) * 0.36 * wet;
      }
    }

    // ---- rain thickens the air ----
    if (scene.fog) {
      const a = ARENAS[arena] || ARENAS.sunset;
      scene.fog.near = lerp(a.fogNear, a.fogNear * 0.45, wet);
      scene.fog.far = lerp(a.fogFar, a.fogFar * 0.42, wet);
    }
    // ---- thunder ----
    if (wet > 0.55) {
      this.thunderT -= dt;
      if (this.thunderT <= 0) {
        this.thunderT = 9 + Math.random() * 16;
        Sound.thunder();
        this.flash = 1.6 * wet;              // decays in update(); a timer here would
                                             // restore a value captured mid-flash
      }
    }
    // ---- thunder flash: decays from the arena's own ambient value, so a second
    // strike or an arena switch can never leave the world permanently bright ----
    const LL = scene.userData.lights;
    if (LL && LL.amb) {
      const base = (ARENAS[arena] || ARENAS.sunset).amb;
      this.flash = Math.max(0, (this.flash || 0) - dt * 22);
      LL.amb.intensity = base + this.flash;
    }
    Sound.rainLevel(wet);
  }
};


/* ============================================================================
   EXTERNAL ASSET PIPELINE  (glTF/GLB + skinned humanoids + animation clips)

   The game ships with a fully procedural rig, so it always runs. When a real
   asset pack is dropped into /assets (see ASSET_CREDITS.md and assets/README.md)
   this layer swaps the character, weapon and clips in without touching gameplay:
   every fighter keeps its physics body, colliders and blade sweep, only the
   visuals and the pose source change.
   ========================================================================== */
const ASSET_MANIFEST_URL = 'assets/manifest.json';

/* which clip answers each game state; first hit wins, so list most specific first */
const CLIP_MAP = {
  idle:     ['idle', 'Idle', 'idle_sword', 'SwordIdle', 'CombatIdle', 'sword and shield idle', 'unarmed idle'],
  walk:     ['walk', 'Walk', 'walking', 'walk_fwd', 'WalkForward', 'walking (1)'],
  run:      ['run', 'Run', 'running', 'jog', 'RunForward'],
  jump:     ['jump', 'Jump', 'jump_up', 'JumpUp'],
  draw:     ['draw', 'Draw', 'draw_sword', 'SwordDraw', 'sword draw', 'Sheath'],
  block:    ['block', 'Block', 'blocking', 'block_idle', 'SwordBlock', 'guard'],
  dodge:    ['dodge', 'Dodge', 'roll', 'Roll', 'dodge_roll', 'backflip', 'sidestep'],
  hit:      ['hit', 'Hit', 'hit_reaction', 'HitReaction', 'take_damage', 'recieve hit', 'receive hit'],
  stagger:  ['stagger', 'Stagger', 'staggered', 'stumble', 'Stunned'],
  ko:       ['death', 'Death', 'die', 'Dying', 'death_forward'],
  victory:  ['victory', 'Victory', 'taunt', 'cheer', 'VictoryIdle'],
  attack:   ['attack', 'Attack', 'slash', 'Slash', 'sword_slash', 'SwordSlash', 'attack1'],
  light1:   ['light1', 'attack_light_1', 'slash_1', 'SwordSlash1', 'attack_1', 'slash'],
  light2:   ['light2', 'attack_light_2', 'slash_2', 'SwordSlash2', 'attack_2'],
  light3:   ['light3', 'attack_light_3', 'slash_3', 'SwordSlash3', 'attack_3'],
  heavy:    ['heavy', 'attack_heavy', 'slash_heavy', 'SwordSlashHeavy', 'heavy_attack', 'Smash'],
  overhead: ['overhead', 'attack_overhead', 'slash_down', 'OverheadSlash'],
  low:      ['low', 'attack_low', 'slash_low', 'LowSweep'],
  dash:     ['dash', 'attack_dash', 'thrust', 'Lunge', 'Stinger'],
  crouch:   ['crouch', 'Crouch', 'crouch_idle', 'CrouchIdle', 'duck'],
  kick:     ['kick', 'Kick', 'front_kick', 'FrontKick', 'mma kick'],
  pommel:   ['pommel', 'Pommel', 'elbow', 'bash', 'strike']
};

/* states that must not loop: they play once and hold their last frame */
const ONE_SHOT = { draw: 1, dodge: 1, hit: 1, stagger: 1, ko: 1, victory: 1,
  attack: 1, light1: 1, light2: 1, light3: 1, heavy: 1, overhead: 1, low: 1, dash: 1 };

function normName(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

/* attachment points we look for on a humanoid skeleton, Mixamo names included */
const BONE_ALIASES = {
  handR: ['mixamorigrighthand', 'righthand', 'handr', 'handright', 'rhand', 'bip01righthand'],
  handL: ['mixamoriglefthand', 'lefthand', 'handl', 'handleft', 'lhand', 'bip01lefthand'],
  hips:  ['mixamorighips', 'hips', 'pelvis', 'root', 'bip01pelvis'],
  head:  ['mixamorighead', 'head', 'bip01head'],
  spine: ['mixamorigspine2', 'spine2', 'spine1', 'chest', 'spine']
};

function findBone(root, keys) {
  const want = keys.map(normName);
  let hit = null;
  root.traverse(o => {
    if (hit || !o.isBone) return;
    const n = normName(o.name);
    if (want.indexOf(n) >= 0) hit = o;
  });
  if (hit) return hit;
  // looser pass: name contains the keyword (mixamorig:RightHand_01 etc.)
  root.traverse(o => {
    if (hit || !o.isBone) return;
    const n = normName(o.name);
    for (let i = 0; i < want.length; i++) if (n.indexOf(want[i]) >= 0) { hit = o; return; }
  });
  return hit;
}

const AssetPack = {
  status: 'idle',            // idle | loading | ready | missing | error
  error: '', manifest: null,
  loaded: [], missing: [], clips: {},

  /* read the manifest, then every glb it points at */
  load(override) {
    const self = this;
    if (override && typeof override === 'object') {          // tests and offline use
      this.manifest = override; this.status = 'ready';
      this.indexSlots();
      return Promise.resolve(this);
    }
    this.status = 'loading';
    if (typeof fetch !== 'function') { this.status = 'missing'; return Promise.resolve(this); }
    return fetch(ASSET_MANIFEST_URL, { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(json => {
        self.manifest = json; self.status = 'ready'; self.indexSlots();
        return self.loadModels();
      })
      .catch(err => {
        self.status = 'missing'; self.error = String(err && err.message || err);
        console.warn('[assets] no pack installed (' + self.error + ') - using the procedural rig');
        return self;
      });
  },

  /* every model the manifest asks for, grouped by role */
  indexSlots() {
    const m = this.manifest || {};
    this.slots = m.models || {};
    this.loaded = []; this.missing = [];
    for (const role in this.slots) {
      const spec = this.slots[role];
      if (!spec || !spec.file) continue;
      this.missing.push(role);
    }
  },

  loadModels() {
    const self = this;
    if (!THREE.GLTFLoader) { console.warn('[assets] GLTFLoader not loaded - procedural rig stays'); return Promise.resolve(this); }
    const roles = this.missing.slice();
    const loader = new THREE.GLTFLoader();
    const jobs = roles.map(role => new Promise(resolve => {
      const spec = self.slots[role];
      loader.load(spec.file,
        gltf => {
          self.clips[role] = gltf;
          const i = self.loaded.indexOf(role); if (i < 0) self.loaded.push(role);
          const j = self.missing.indexOf(role); if (j >= 0) self.missing.splice(j, 1);
          console.log('[assets] ' + role + ' <- ' + spec.file + ' ' + JSON.stringify(self.inspect(gltf)));
          resolve();
        },
        undefined,
        () => { console.warn('[assets] could not load ' + spec.file + ' for ' + role); resolve(); });
    }));
    return Promise.all(jobs).then(() => self);
  },

  /* scale, skeleton, clip and triangle facts - the same numbers tools/assetcheck.js prints */
  inspect(gltf) {
    const out = { height: 0, triangles: 0, bones: 0, skinned: false, clips: [] };
    if (!gltf || !gltf.scene) return out;
    const box = new THREE.Box3().setFromObject(gltf.scene);
    out.height = +(box.max.y - box.min.y).toFixed(3);
    out.width = +(box.max.x - box.min.x).toFixed(3);
    out.depth = +(box.max.z - box.min.z).toFixed(3);
    gltf.scene.traverse(o => {
      if (o.isSkinnedMesh) out.skinned = true;
      if (o.isBone) out.bones++;
      if (o.isMesh && o.geometry) {
        const g = o.geometry;
        const n = g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0);
        out.triangles += Math.floor(n / 3);
      }
    });
    out.clips = (gltf.animations || []).map(a => a.name + ' (' + a.duration.toFixed(2) + 's)');
    return out;
  },

  /* turn a loaded gltf into a rig we can drive from game state */
  makeRig(gltf, opts) {
    if (!gltf || !gltf.scene) return null;
    const root = THREE.SkeletonUtils ? THREE.SkeletonUtils.clone(gltf.scene) : gltf.scene.clone(true);
    return new ExternalRig(root, gltf.animations || [], opts || {});
  },

  statusLine() {
    if (this.status === 'ready' && this.loaded.length) return 'Asset pack: ' + this.loaded.length + ' model(s)';
    if (this.status === 'missing') return 'Asset pack: not installed (procedural rig)';
    if (this.status === 'error') return 'Asset pack: error (' + this.error + ')';
    if (this.status === 'loading') return 'Asset pack: loading…';
    return 'Asset pack: procedural rig';
  }
};

/* ---- a skinned character driven by the game's state machine ---- */
class ExternalRig {
  constructor(root, clips, opts) {
    this.root = root;
    this.opts = opts || {};
    this.actions = {};
    this.missingClips = [];
    this.current = null;
    this.currentName = '';
    this.finished = false;
    this.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

    // normalise scale: the game expects a ~1.78 m human standing on y = 0
    const box = new THREE.Box3().setFromObject(root);
    const h = Math.max(0.01, box.max.y - box.min.y);
    const target = this.opts.height || 1.78;
    const k = target / h;
    if (Math.abs(k - 1) > 0.02) root.scale.multiplyScalar(k);
    const box2 = new THREE.Box3().setFromObject(root);
    root.position.y -= box2.min.y;                      // feet on the ground plane
    this.height = target;

    // the game's fighters face +x; most glTF characters face +z
    if (this.opts.yaw !== undefined) root.rotation.y = this.opts.yaw;
    else root.rotation.y = -Math.PI / 2;

    this.mixer = new THREE.AnimationMixer(root);
    const names = [];
    for (let i = 0; i < clips.length; i++) names.push({ clip: clips[i], n: normName(clips[i].name) });
    for (const state in CLIP_MAP) {
      const want = CLIP_MAP[state].map(normName);
      let found = null;
      for (let w = 0; w < want.length && !found; w++) {
        for (let i = 0; i < names.length; i++) if (names[i].n === want[w]) { found = names[i]; break; }
      }
      if (!found) {
        for (let w = 0; w < want.length && !found; w++) {
          for (let i = 0; i < names.length; i++) if (names[i].n.indexOf(want[w]) >= 0) { found = names[i]; break; }
        }
      }
      if (found) {
        const a = this.mixer.clipAction(found.clip);
        if (ONE_SHOT[state]) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        this.actions[state] = a;
      } else this.missingClips.push(state);
    }
    // the walk cycle is the single most important loop; fall back to run if needed
    if (!this.actions.walk && this.actions.run) this.actions.walk = this.actions.run;

    this.handR = findBone(root, BONE_ALIASES.handR);
    this.handL = findBone(root, BONE_ALIASES.handL);
    this.hips = findBone(root, BONE_ALIASES.hips);
    this.head = findBone(root, BONE_ALIASES.head);
    this.trail = makeBladeTrail();
    // mount hilt + tip tracking nodes onto the right hand bone so swept sword physics work on GLB rigs
    if (this.handR) this.attachWeapon(this.opts.weapon || {});
  }

  attachWeapon(spec) {
    if (!this.handR) return false;
    const len = (spec && spec.bladeLength) || 0.78;
    const off = (spec && spec.hiltOffset) || [0, 0, 0];
    const hilt = new THREE.Object3D();
    hilt.position.set(off[0] || 0, off[1] || 0, off[2] || 0);
    if (spec && spec.mesh) hilt.add(spec.mesh);
    const tip = new THREE.Object3D();
    tip.position.set(0, len, 0);
    hilt.add(tip);
    this.handR.add(hilt);
    this.hilt = hilt;
    this.tip = tip;
    return true;
  }

  play(state, opts) {
    const a = this.actions[state];
    if (!a || this.currentName === state) return false;
    const fade = (opts && opts.fade !== undefined) ? opts.fade : 0.16;
    const prev = this.current;
    a.reset();
    a.enabled = true;
    a.setEffectiveTimeScale((opts && opts.speed) || 1);
    a.setEffectiveWeight(1);
    a.play();
    if (prev && prev !== a) a.crossFadeFrom(prev, fade, false);
    this.current = a; this.currentName = state;
    return true;
  }

  /* map the fighter's state machine onto clips, with attack flavour by move key */
  setState(f) {
    let state = f.state;
    if (state === 'attack') state = (f.atk && this.actions[f.atk.key]) ? f.atk.key : 'attack';
    if (!this.actions[state]) state = 'idle';
    if (state === 'idle' && this.currentName === 'idle') return;
    this.play(state);
  }

  update(dt, f, t) {
    this.mixer.update(dt);
    this.setState(f);
    // follow the physics body; the character itself is only visual
    this.root.position.x = f.x;
    this.root.position.y = f.y;
    this.root.position.z = 0;
    this.root.rotation.y = (f.facing > 0 ? 0 : Math.PI) + (this.opts.yaw !== undefined ? this.opts.yaw : -Math.PI / 2);
    if (this.opts.flip) this.root.scale.z = -Math.abs(this.root.scale.z);
  }

  stopAll() {
    if (this.mixer) this.mixer.stopAllAction();
    this.current = null; this.currentName = '';
  }
  dispose() {
    if (this.mixer) this.mixer.stopAllAction();
    if (this.root.parent) this.root.parent.remove(this.root);
    if (this.trail && this.trail.mesh.parent) this.trail.mesh.parent.remove(this.trail.mesh);
  }
}

/* separate ribbon so an external weapon still gets a synced trail */
function makeBladeTrail() {
  const TB = 16;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TB * 2 * 3), 3));
  const idx = [];
  for (let i = 0; i < TB - 1; i++) {
    const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
    idx.push(a, b, c, b, d, c);
  }
  geo.setIndex(idx); geo.setDrawRange(0, 0);
  const mat = new THREE.MeshBasicMaterial({ color: 0xcfe9ff, transparent: true, opacity: 0.3,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.visible = false;
  if (webglOK) scene.add(mesh);
  return { mesh: mesh, geo: geo, mat: mat };
}

/* ================= Fighter 3D rig ================= */
/* ================= 3D samurai rig ================= */
/* ================= realistic human swordsman rig =================
   Real-world proportions (~1.78 m), smooth lathed anatomy, kimono/hakama cloth,
   two-bone limb chains for the animation, and a fully built katana.
   Fighter faces +x; body width runs along z. */
function buildFighter(colors) {
  const group = new THREE.Group();          // world position + facing
  group.scale.setScalar(1.0);               // true human scale in metres
  const fall = new THREE.Group();           // KO fall rotation
  group.add(fall); scene.add(group);

  // subtle floor marker so the fighter reads cleanly without breaking realism
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.44, 40),
    new THREE.MeshBasicMaterial({ color: colors.ring || 0x22d3ee, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.015; group.add(ring);

  const rig = { group, fall, ring, ikGrip: new THREE.Vector3() };

  // soft contact shadow so the feet sit on the ground instead of floating
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.62),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: 0.55,
      depthWrite: false, color: 0x000000 }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.008; group.add(blob);
  rig.blob = blob;

  /* ---------------- materials ---------------- */
  const weaveBump = makeBumpTexture('weave', 3, 3);
  const skin = new THREE.MeshStandardMaterial({ color: colors.skin, roughness: 0.62, metalness: 0.0 });
  const skinShadow = new THREE.MeshStandardMaterial({ color: colors.skin, roughness: 0.7, metalness: 0.0 });
  skinShadow.color.multiplyScalar(0.86);
  const hair = new THREE.MeshStandardMaterial({ color: colors.hair || 0x14100e, roughness: 0.78 });
  const kimono = new THREE.MeshStandardMaterial({ map: weaveTexture(cssHex(colors.kimono), 2), bumpMap: weaveBump, bumpScale: 0.012, roughness: 0.95 });
  const hakama = new THREE.MeshStandardMaterial({ map: weaveTexture(cssHex(colors.hakama || colors.kimono), 3), bumpMap: weaveBump, bumpScale: 0.014, roughness: 0.96 });
  const obi = new THREE.MeshStandardMaterial({ map: weaveTexture(cssHex(colors.obi || 0xb08d3f), 2), bumpMap: weaveBump, bumpScale: 0.01, roughness: 0.9 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x2a1d15, roughness: 0.8 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xd3dbe4, roughness: 0.14, metalness: 1.0 });
  const bladeEdgeMat = new THREE.MeshStandardMaterial({ color: 0xeef3f8, roughness: 0.06, metalness: 1.0 });
  rig.bladeMat = steel;
  rig.edgeMat = bladeEdgeMat;
  const iron = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.45, metalness: 0.85 });
  const lacquer = new THREE.MeshStandardMaterial({ color: colors.armor || colors.hakama || 0x1b1d24, roughness: 0.28, metalness: 0.28 });
  rig.cloth = { kimono, hakama, obi, lacquer };
  const gold = new THREE.MeshStandardMaterial({ color: 0xd7a93a, roughness: 0.3, metalness: 0.9 });
  const eyeWhite = new THREE.MeshStandardMaterial({ color: 0xf6f1ea, roughness: 0.35 });
  const eyeDark = new THREE.MeshStandardMaterial({ color: 0x241a14, roughness: 0.25 });

  const mk = (geo, m) => { const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; return mesh; };
  const at = (parent, geo, m, x, y, z) => { const mesh = mk(geo, m); mesh.position.set(x, y, z); parent.add(mesh); return mesh; };
  // points must run bottom-to-top, or the surface faces inward and renders inside-out
  const lathe = (pts, seg) => new THREE.LatheGeometry(
    (pts[0][1] > pts[pts.length - 1][1] ? pts.slice().reverse() : pts).map(p => new THREE.Vector2(p[0], p[1])), seg || 22);

  /* ---------------- pelvis + hakama ---------------- */
  const hips = new THREE.Group(); hips.position.y = 0.95; fall.add(hips); rig.hips = hips;

  const pelvis = mk(lathe([[0.145, -0.14], [0.163, -0.05], [0.168, 0.04], [0.152, 0.11]], 24), hakama);
  pelvis.scale.set(0.68, 1, 1.06); hips.add(pelvis);

  // hakama skirt (hangs from the waist, swings with the hips)
  const skirt = new THREE.Group(); hips.add(skirt); rig.skirt = skirt;
  const skirtMesh = mk(lathe([[0.185, 0.04], [0.215, -0.1], [0.25, -0.26], [0.275, -0.4]], 28), hakama);
  skirtMesh.scale.set(0.78, 1, 1.06); skirt.add(skirtMesh);
  // hakama pleat folds so the trousers read as real folded cloth rather than a smooth bell
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    const pleat = mk(new THREE.BoxGeometry(0.022, 0.42, 0.028), hakama);
    pleat.position.set(Math.cos(a) * 0.175, -0.18, Math.sin(a) * 0.235);
    pleat.rotation.z = Math.cos(a) * 0.18;
    pleat.rotation.x = -Math.sin(a) * 0.18;
    skirt.add(pleat);
  }
  // kusazuri: layered lacquered armor tassets over the thighs
  for (let i = 0; i < 3; i++) {
    const tasset = mk(new THREE.BoxGeometry(0.024, 0.085, 0.19), lacquer);
    tasset.position.set(0, -0.03 - i * 0.082, 0.185 + i * 0.012);
    tasset.rotation.x = -0.14;
    skirt.add(tasset);
    const tasset2 = tasset.clone();
    tasset2.position.z = -tasset.position.z;
    tasset2.rotation.x = 0.14;
    skirt.add(tasset2);
  }
  // obi (sash) with knot and trailing tail at the back
  const sash = mk(lathe([[0.17, 0.0], [0.178, 0.05], [0.172, 0.11]], 24), obi);
  sash.scale.set(0.72, 1, 1.04); sash.position.y = 0.14; hips.add(sash);
  const knot = mk(new THREE.BoxGeometry(0.1, 0.12, 0.15), obi);
  knot.position.set(-0.15, 0.16, 0); knot.rotation.x = 0.2; hips.add(knot);
  const obiTail = new THREE.Group();
  obiTail.position.set(-0.18, 0.13, 0);
  hips.add(obiTail); rig.obiTail = obiTail;
  const tailA = mk(new THREE.BoxGeometry(0.022, 0.28, 0.075), obi);
  tailA.position.set(-0.02, -0.13, 0.028); tailA.rotation.z = -0.18; obiTail.add(tailA);
  const tailB = mk(new THREE.BoxGeometry(0.022, 0.22, 0.065), obi);
  tailB.position.set(-0.035, -0.1, -0.028); tailB.rotation.z = -0.26; obiTail.add(tailB);

  /* ---------------- torso ---------------- */
  const torso = new THREE.Group(); torso.position.y = 0.1; hips.add(torso); rig.torso = torso;

  const chest = mk(lathe([[0.155, 0], [0.172, 0.1], [0.185, 0.2], [0.19, 0.3], [0.178, 0.38], [0.155, 0.44]], 28), kimono);
  chest.scale.set(0.7, 1, 1.12); torso.add(chest); rig.chest = chest;

  // do: layered lacquered chest cuirass plates with subtle lacing trim
  for (let i = 0; i < 4; i++) {
    const r = 0.172 + (i === 2 ? 0.012 : i === 1 ? 0.008 : 0);
    const band = mk(new THREE.CylinderGeometry(r + 0.008, r + 0.012, 0.068, 22, 1, true), lacquer);
    band.position.y = 0.095 + i * 0.072;
    band.scale.set(0.74, 1, 1.16);
    torso.add(band);
    const cord = new THREE.Mesh(new THREE.TorusGeometry(r + 0.012, 0.0045, 6, 22), obi);
    cord.rotation.x = Math.PI / 2;
    cord.position.y = 0.064 + i * 0.072;
    cord.scale.set(0.74, 1.16, 1);
    torso.add(cord);
  }

  // crossed kimono collar (V neck)
  [-1, 1].forEach(s => {
    const lapel = mk(new THREE.BoxGeometry(0.03, 0.3, 0.055), kimono);
    lapel.position.set(0.098, 0.3, s * 0.045);
    lapel.rotation.x = s * 0.34;
    torso.add(lapel);
  });
  const collarBand = mk(new THREE.CylinderGeometry(0.075, 0.08, 0.05, 18, 1, true), obi);
  collarBand.position.y = 0.45; collarBand.scale.set(0.8, 1, 1.1); torso.add(collarBand);

  // kataginu: stiff winged shoulder armor frame
  [-1, 1].forEach(s => {
    const wing = mk(new THREE.CylinderGeometry(0.05, 0.11, 0.17, 6, 1), lacquer);
    wing.scale.set(1.15, 1, 0.55);
    wing.position.set(0, 0.405, s * 0.19);
    wing.rotation.set(s * 1.2, Math.PI / 4, 0);
    torso.add(wing);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.012, 0.12), gold);
    trim.position.set(0, 0.425, s * 0.215);
    trim.rotation.set(s * 0.22, 0, 0);
    torso.add(trim);
  });

  /* ---------------- head ---------------- */
  const head = new THREE.Group(); head.position.y = 0.52; torso.add(head); rig.head = head;

  const neck = mk(new THREE.CylinderGeometry(0.05, 0.058, 0.11, 14), skin);
  neck.position.y = -0.05; head.add(neck);

  const skull = mk(new THREE.SphereGeometry(0.099, 26, 20), skin);
  skull.scale.set(0.95, 1.06, 0.9); skull.position.set(0.005, 0.085, 0); head.add(skull);
  const jaw = mk(new THREE.SphereGeometry(0.074, 22, 16), skin);
  jaw.scale.set(0.96, 0.82, 0.86); jaw.position.set(0.022, 0.03, 0); head.add(jaw);
  const chin = mk(new THREE.SphereGeometry(0.031, 14, 12), skin);
  chin.scale.set(1.05, 0.88, 1.08); chin.position.set(0.068, 0.008, 0); head.add(chin);

  // sculpted face features (rounded brow, bridge nose, cheekbones, subtle lips)
  const brow = at(head, new THREE.SphereGeometry(0.06, 16, 10), skinShadow, 0.056, 0.106, 0);
  brow.scale.set(0.55, 0.22, 1.08);
  const noseBridge = mk(new THREE.CylinderGeometry(0.009, 0.014, 0.044, 10), skin);
  noseBridge.position.set(0.094, 0.074, 0); noseBridge.rotation.z = 0.22; head.add(noseBridge);
  const noseTip = mk(new THREE.SphereGeometry(0.014, 10, 8), skin);
  noseTip.scale.set(1.15, 0.82, 0.95); noseTip.position.set(0.104, 0.057, 0); head.add(noseTip);
  const lips = at(head, new THREE.SphereGeometry(0.026, 12, 8), skinShadow, 0.089, 0.028, 0);
  lips.scale.set(0.45, 0.34, 1.02);
  [-0.037, 0.037].forEach(z => {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), skin);
    cheek.scale.set(0.75, 0.65, 1.05); cheek.position.set(0.072, 0.056, z * 1.15); head.add(cheek);
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.0175, 12, 10), eyeWhite);
    white.scale.set(0.85, 0.9, 1); white.position.set(0.079, 0.086, z); head.add(white);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0095, 10, 8), eyeDark);
    iris.position.set(0.09, 0.086, z); iris.userData.home = { x: 0.09, y: 0.086, z: z }; head.add(iris);
    if (!rig.eyes) rig.eyes = [];
    rig.eyes.push(iris);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.008, 12, 1, false, 0, Math.PI), skinShadow);
    lid.rotation.set(0, Math.PI / 2, Math.PI / 2);
    lid.position.set(0.082, 0.095, z); head.add(lid);
    // curved eyebrow
    const eb = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.044, 8), hair);
    eb.position.set(0.089, 0.109, z);
    eb.rotation.set(Math.PI / 2 + (z > 0 ? 0.12 : -0.12), 0, 0);
    head.add(eb);
  });
  [-1, 1].forEach(s => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), skin);
    ear.scale.set(0.45, 1, 0.72); ear.position.set(-0.005, 0.075, s * 0.093); head.add(ear);
  });

  // hair: cap + chonmage topknot + trailing headband ribbon
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.103, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), hair);
  hairCap.scale.set(0.97, 1.04, 0.93); hairCap.position.set(-0.008, 0.09, 0); hairCap.rotation.z = 0.5; head.add(hairCap);
  const topknot = mk(new THREE.CylinderGeometry(0.018, 0.024, 0.07, 10), hair);
  topknot.position.set(-0.03, 0.185, 0); topknot.rotation.z = 0.5; head.add(topknot);
  const topknotEnd = mk(new THREE.SphereGeometry(0.022, 10, 8), hair);
  topknotEnd.position.set(-0.055, 0.2, 0); head.add(topknotEnd);
  const headband = new THREE.Mesh(new THREE.TorusGeometry(0.099, 0.0085, 8, 24), obi);
  headband.rotation.x = Math.PI / 2;
  headband.position.set(0.004, 0.142, 0); headband.scale.set(1, 0.9, 1); head.add(headband);
  if (colors.crest) {
    // golden crescent maedate crest for the Ronin / Shogun silhouette
    const crest = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.007, 8, 20, Math.PI * 1.15), gold);
    crest.position.set(0.095, 0.175, 0);
    crest.rotation.set(0, Math.PI / 2, Math.PI * 0.92);
    head.add(crest);
  }
  const bandTail = new THREE.Group();
  bandTail.position.set(-0.096, 0.138, 0);
  head.add(bandTail); rig.bandTail = bandTail;
  const bt1 = mk(new THREE.BoxGeometry(0.012, 0.19, 0.026), obi);
  bt1.position.set(-0.03, -0.085, 0.014); bt1.rotation.z = -0.32; bandTail.add(bt1);
  const bt2 = mk(new THREE.BoxGeometry(0.012, 0.14, 0.022), obi);
  bt2.position.set(-0.04, -0.06, -0.014); bt2.rotation.z = -0.45; bandTail.add(bt2);

  /* ---------------- arms ---------------- */
  function arm(side) {
    const sh = new THREE.Group(); sh.position.set(0, 0.4, side * 0.185); torso.add(sh);
    const deltoid = mk(new THREE.SphereGeometry(0.062, 14, 12), kimono);
    deltoid.scale.set(0.95, 0.9, 1); sh.add(deltoid);
    // kimono sleeve (wide, hangs from the shoulder)
    const sleeve = mk(lathe([[0.064, 0.01], [0.074, -0.1], [0.072, -0.22], [0.056, -0.3]], 18), kimono);
    sleeve.scale.set(0.9, 1, 1); sh.add(sleeve);
    const upper = mk(new THREE.CylinderGeometry(0.047, 0.041, 0.28, 12), skin);
    upper.position.y = -0.15; sh.add(upper);

    // sode: layered curved lacquered shoulder armor plates
    const sode = new THREE.Group(); sode.position.y = -0.17; sh.add(sode);
    const drape = mk(lathe([[0.05, 0.03], [0.068, -0.07], [0.06, -0.15], [0.004, -0.17]], 16), kimono);
    drape.scale.set(0.9, 1, 0.6); sode.add(drape);
    for (let i = 0; i < 3; i++) {
      const plate = mk(new THREE.BoxGeometry(0.115, 0.048, 0.018), lacquer);
      plate.position.set(0, 0.13 - i * 0.052, side * (0.068 + i * 0.006));
      plate.rotation.x = side * 0.1;
      sode.add(plate);
    }

    const el = new THREE.Group(); el.position.y = -0.3; sh.add(el);
    const elbow = mk(new THREE.SphereGeometry(0.042, 12, 10), skin); el.add(elbow);
    const fore = mk(lathe([[0.045, 0.02], [0.049, -0.06], [0.036, -0.2], [0.031, -0.26]], 14), skin);
    el.add(fore);
    const tekko = mk(new THREE.CylinderGeometry(0.043, 0.037, 0.13, 14), leather);
    tekko.position.y = -0.18; el.add(tekko);
    // kote metallic splint plate
    const kotePlate = mk(new THREE.BoxGeometry(0.026, 0.125, 0.014), iron);
    kotePlate.position.set(0, -0.18, side * 0.04); el.add(kotePlate);

    const hand = new THREE.Group(); hand.position.y = -0.275; el.add(hand);
    const palm = mk(new THREE.BoxGeometry(0.085, 0.075, 0.028), skin); hand.add(palm);
    // four fingers + thumb
    for (let i = 0; i < 4; i++) {
      const len = 0.052 - Math.abs(i - 1.2) * 0.006;
      const f1 = mk(new THREE.BoxGeometry(0.028, len, 0.017), skin);
      f1.position.set(0.006, -0.036 - len / 2, -0.028 + i * 0.019); hand.add(f1);
    }
    const thumb = mk(new THREE.BoxGeometry(0.04, 0.022, 0.02), skin);
    thumb.position.set(0.03, -0.012, -0.038); thumb.rotation.z = 0.4; hand.add(thumb);
    return { sh, el, hand, sode };
  }
  const armR = arm(1), armL = arm(-1);
  rig.shR = armR.sh; rig.elR = armR.el; rig.handR = armR.hand;
  rig.sodeR = armR.sode; rig.sodeL = armL.sode;
  rig.shL = armL.sh; rig.elL = armL.el; rig.handL = armL.hand;

  /* ---------------- katana ---------------- */
  const sword = new THREE.Group(); armR.hand.add(sword); rig.sword = sword;
  const gripMat = mat(0x14161a, 0.9), wrapMat = obi.clone(), fittingMat = iron.clone();
  rig.katanaMats = { grip: gripMat, wrap: wrapMat, fitting: fittingMat };
  const tsuka = mk(new THREE.CylinderGeometry(0.016, 0.017, 0.24, 12), gripMat);
  tsuka.rotation.z = Math.PI / 2; tsuka.position.x = -0.01; sword.add(tsuka);
  for (let i = 0; i < 6; i++) {
    const wrap = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.026, 0.026), wrapMat);
    wrap.position.set(-0.09 + i * 0.036, 0, 0); wrap.rotation.x = Math.PI / 4; sword.add(wrap);
  }
  const kashira = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.02, 12), fittingMat);
  kashira.rotation.z = Math.PI / 2; kashira.position.x = -0.128; sword.add(kashira);
  const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.054, 0.011, 20), fittingMat);
  tsuba.rotation.z = Math.PI / 2; tsuba.position.x = 0.125; sword.add(tsuba);
  const habaki = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.03, 0.02), gold);
  habaki.position.x = 0.145; sword.add(habaki);

  // smooth single-mesh curved katana blade (sori) + polished cutting edge strip
  const bladeLen = 0.78, sori = 0.085, N = 16;
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, -0.015);
  for (let i = 1; i <= N; i++) {
    const q = i / N;
    const x = q * bladeLen;
    const yOff = sori * q * q;
    const h = (0.015 - q * 0.0055) * (q > 0.88 ? (1 - (q - 0.88) / 0.12) : 1);
    bladeShape.lineTo(x, yOff - h);
  }
  // kissaki point
  bladeShape.lineTo(bladeLen + 0.055, sori * 1.13);
  for (let i = N; i >= 0; i--) {
    const q = i / N;
    const x = q * bladeLen;
    const yOff = sori * q * q;
    const h = (0.015 - q * 0.0045) * (q > 0.9 ? 1 - (q - 0.9) * 0.5 : 1);
    bladeShape.lineTo(x, yOff + h);
  }
  bladeShape.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.0018, bevelSize: 0.0015, bevelSegments: 2 });
  bladeGeo.translate(0.155, 0, -0.003);
  const bladeMesh = mk(bladeGeo, steel);
  sword.add(bladeMesh);

  // narrow polished ha (cutting edge) ribbon curving cleanly along the lower belly
  const edgeShape = new THREE.Shape();
  edgeShape.moveTo(0, -0.016);
  for (let i = 1; i <= N; i++) {
    const q = i / N;
    const x = q * bladeLen;
    const yOff = sori * q * q;
    const h = (0.016 - q * 0.0055) * (q > 0.88 ? (1 - (q - 0.88) / 0.12) : 1);
    edgeShape.lineTo(x, yOff - h - 0.001);
  }
  edgeShape.lineTo(bladeLen + 0.055, sori * 1.13);
  for (let i = N; i >= 0; i--) {
    const q = i / N;
    const x = q * bladeLen;
    const yOff = sori * q * q;
    const h = (0.011 - q * 0.0045) * (q > 0.88 ? (1 - (q - 0.88) / 0.12) : 1);
    edgeShape.lineTo(x, yOff - h);
  }
  edgeShape.closePath();
  const edgeGeo = new THREE.ExtrudeGeometry(edgeShape, { depth: 0.0022, bevelEnabled: false });
  edgeGeo.translate(0.155, 0, -0.0011);
  const edgeMesh = new THREE.Mesh(edgeGeo, bladeEdgeMat);
  sword.add(edgeMesh);

  const tip = new THREE.Object3D();
  tip.position.set(0.155 + bladeLen + 0.055, sori * 1.13, 0);
  sword.add(tip);
  rig.swordTip = tip;

  // ---- blade trail ribbon (16 samples = one whoosh) ----
  const TB = 16;
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TB * 2 * 3), 3));
  const tIdx = [];
  for (let i = 0; i < TB - 1; i++) {
    const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
    tIdx.push(a, b, c, b, d, c);
  }
  trailGeo.setIndex(tIdx);
  trailGeo.setDrawRange(0, 0);
  const trailMat = new THREE.MeshBasicMaterial({ color: 0xcfe9ff, transparent: true, opacity: 0.3,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.frustumCulled = false; trailMesh.visible = false;
  scene.add(trailMesh);
  rig.trail = { mesh: trailMesh, geo: trailGeo, mat: trailMat };
  armR.hand.rotation.z = -0.3;

  // saya (scabbard) worn in the obi
  const saya = mk(new THREE.BoxGeometry(0.62, 0.032, 0.045), mat(0x131417, 0.55));
  saya.position.set(-0.26, 0.1, 0.02); saya.rotation.z = -0.28; hips.add(saya);
  rig.saya = saya; rig.sayaHome = { x: -0.26, y: 0.1, rz: -0.28 };
  const koiguchi = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 12), gold);
  koiguchi.rotation.z = Math.PI / 2; koiguchi.position.set(0.05, 0.19, 0.02); hips.add(koiguchi);

  /* ---------------- legs ---------------- */
  function leg(side) {
    const hip = new THREE.Group(); hip.position.set(0, -0.07, side * 0.095); hips.add(hip);
    const thigh = mk(lathe([[0.084, 0.03], [0.106, -0.12], [0.104, -0.28], [0.092, -0.47]], 14), hakama);
    hip.add(thigh);

    const knee = new THREE.Group(); knee.position.y = -0.46; hip.add(knee);
    const kneeCap = mk(new THREE.SphereGeometry(0.075, 14, 12), hakama); knee.add(kneeCap);
    const shin = mk(lathe([[0.09, 0.01], [0.096, -0.12], [0.108, -0.25], [0.114, -0.33], [0.04, -0.34], [0.038, -0.41]], 14), hakama);
    knee.add(shin);
    // suneate: armored shin guard plates strapped over the lower leg
    const suneate = mk(new THREE.BoxGeometry(0.018, 0.24, 0.072), lacquer);
    suneate.position.set(0.088, -0.2, 0); knee.add(suneate);
    const shinBand = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.064, 0.02, 12), leather);
    shinBand.position.y = -0.14; shinBand.scale.set(1.25, 1, 1.0); knee.add(shinBand);
    const shinBand2 = shinBand.clone(); shinBand2.position.y = -0.26; knee.add(shinBand2);
    // tabi + waraji sandal on an ankle joint, so the sole can stay flat
    const ankle = new THREE.Group(); ankle.position.y = -0.39; knee.add(ankle);
    const foot = mk(new THREE.BoxGeometry(0.17, 0.052, 0.088), leather);
    foot.position.set(0.045, -0.025, 0); ankle.add(foot);
    const toe = mk(new THREE.SphereGeometry(0.044, 12, 8), leather);
    toe.scale.set(1.1, 0.55, 1); toe.position.set(0.13, -0.028, 0); ankle.add(toe);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.09), obi);
    strap.position.set(0.085, 0.004, 0); ankle.add(strap);
    return { hip, knee, foot, toe, ankle };
  }
  const legR = leg(1), legL = leg(-1);
  rig.legR = legR.hip; rig.kneeR = legR.knee; rig.legL = legL.hip; rig.kneeL = legL.knee;
  rig.ankleR = legR.ankle; rig.ankleL = legL.ankle;
  rig.footR = legR.foot; rig.footL = legL.foot; rig.toeR = legR.toe; rig.toeL = legL.toe;

  /* ---------------- blade arc (whoosh) ---------------- */
  // The ring starts outside the body (inner radius 0.68 > head centre 0.52 +
  // skull 0.10): an additive near-white band over the head blew the whole upper
  // body out to white on every swing, which read as the top half vanishing.
  const arc = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.98, 30, 1, -0.5, 1.0),
    new THREE.MeshBasicMaterial({ color: 0xdbeeff, transparent: true, opacity: 0, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending }));
  arc.position.set(0.06, 1.2, 0);
  fall.add(arc); rig.arc = arc;

  /* ---------------- wound decal ---------------- */
  const wound = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26),
    new THREE.MeshStandardMaterial({ map: bloodStainTexture(), transparent: true, opacity: 0.95,
      depthWrite: false, side: THREE.DoubleSide, roughness: 0.25, metalness: 0.08 }));
  wound.position.set(0.137, 0.29, 0.01); wound.rotation.y = Math.PI / 2; wound.scale.setScalar(0.001);
  wound.userData.homeY = 0.29;                       // decal slides to where the blade landed
  torso.add(wound); rig.wound = wound;

  // materials that light up when this fighter takes a hit
  rig.flashMats = [skin, skinShadow, hair, kimono, hakama, obi, leather];
  // materials that darken and turn glossy when soaked by rain
  rig.wetMats = [
    { m: kimono, dry: 0.95 }, { m: hakama, dry: 0.96 },
    { m: obi, dry: 0.9 }, { m: lacquer, dry: 0.28 }, { m: leather, dry: 0.8 }
  ];
  rig.contact = makeContactShadow();
  // body landmarks + how far the flesh reaches from each: used to rest a fallen
  // fighter on the ground instead of letting the floor swallow half of him.
  // The sword is deliberately absent - it is dropped on a KO and a blade lying
  // on the ground must not hold the body up.
  rig.fallCore = [[head, 0.12], [torso, 0.20], [hips, 0.20]];
  rig.fallLimbs = [
    { joint: armR.sh, points: [[armR.el, 0.07], [armR.hand, 0.06]] },
    { joint: armL.sh, points: [[armL.el, 0.07], [armL.hand, 0.06]] },
    { joint: legR.hip, points: [[legR.knee, 0.09], [legR.ankle, 0.09], [legR.foot, 0.06]] },
    { joint: legL.hip, points: [[legL.knee, 0.09], [legL.ankle, 0.09], [legL.foot, 0.06]] }
  ];

  return rig;
}

/* ================= Fighter logic ================= */
/* ================= combat data =================
   Every move has a wind-up, a cut and a recovery. The cut is the only part
   that can connect, and connection is decided by the blade itself (see
   bladeCheck) rather than by a distance number. */
const ATTACKS = {
  light1:  { key: 'light1',  label: 'Diagonal cut',  pose: 'light',    height: 'mid',
             wind: 0.085, cut: 0.085, rec: 0.16, dmg: [7, 10],  cost: 10, cd: 0.24, stagger: 0.18, poise: 1,
             chain: 'light2' },
  light2:  { key: 'light2',  label: 'Back cut',      pose: 'light2',   height: 'mid',
             wind: 0.070, cut: 0.085, rec: 0.16, dmg: [8, 11],  cost: 10, cd: 0.24, stagger: 0.18, poise: 1,
             chain: 'light3' },
  light3:  { key: 'light3',  label: 'Finishing cut', pose: 'light3',   height: 'mid',
             wind: 0.110, cut: 0.095, rec: 0.25, dmg: [12, 16], cost: 14, cd: 0.40, stagger: 0.30, poise: 2,
             chain: null },
  heavy:   { key: 'heavy',   label: 'Heavy slash',   pose: 'heavy',    height: 'mid',
             wind: 0.215, cut: 0.115, rec: 0.30, dmg: [19, 26], cost: 26, cd: 0.68, stagger: 0.46, poise: 3,
             guardBreak: true, chain: null },
  overhead:{ key: 'overhead',label: 'Overhead cut',  pose: 'overhead', height: 'high',
             wind: 0.155, cut: 0.100, rec: 0.24, dmg: [15, 20], cost: 18, cd: 0.52, stagger: 0.34, poise: 2,
             chain: null },
  low:     { key: 'low',     label: 'Low sweep',     pose: 'low',      height: 'low',
             wind: 0.115, cut: 0.095, rec: 0.22, dmg: [9, 13],  cost: 15, cd: 0.45, stagger: 0.30, poise: 1,
             chain: null },
  dash:    { key: 'dash',    label: 'Lunging thrust',pose: 'dash',     height: 'mid',
             wind: 0.055, cut: 0.140, rec: 0.16, dmg: [14, 19], cost: 30, cd: 0.85, stagger: 0.34, poise: 2,
             chain: null },
  kick:    { key: 'kick',    label: 'Snap kick',     pose: 'kick',     height: 'mid',
             wind: 0.075, cut: 0.095, rec: 0.18, dmg: [4, 6],   cost: 16, cd: 0.50, stagger: 0.44, poise: 3,
             guardBreak: true, blunt: true, push: 5.2, chain: null },
  pommel:  { key: 'pommel',  label: 'Pommel strike', pose: 'pommel',   height: 'high',
             wind: 0.055, cut: 0.075, rec: 0.14, dmg: [5, 8],   cost: 11, cd: 0.34, stagger: 0.38, poise: 2,
             blunt: true, push: 3.1, chain: 'light1' }
};
for (const k in ATTACKS) {
  const a = ATTACKS[k];
  a.end = a.wind + a.cut + a.rec;
  // the blade is a real swept volume: it can connect from the start of the
  // wind-up release all the way through the follow-through, but only once
  a.hit = [a.wind * 0.8, a.end];
  if (!a.height) a.height = 'mid';
}

/* subtle gravel footwork dust puff */
function spawnDust(x, count, power) {
  const p = power || 1;
  for (let i = 0; i < (count || 6); i++) {
    spawnP(x + rand(-0.22, 0.22), 0.04, rand(-0.18, 0.18),
      rand(-1.1, 1.1) * p, rand(0.25, 0.85) * p, rand(-0.5, 0.5) * p,
      rand(0.32, 0.55), 0.46, 0.40, 0.31, false);
  }
}

/* closest distance between two 3D segments (px-pq and rx-rq) */
const CUT_MIN_SPEED = 2.4;   // m/s the kissaki must travel before an edge bites
const _sv = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3() };
function pointSegDist(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  const t = len2 < 1e-9 ? 0 : clamp((apx * abx + apy * aby + apz * abz) / len2, 0, 1);
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
function segSegDist(p1, q1, p2, q2) {
  const u = _sv.a.subVectors(q1, p1);
  const v = _sv.b.subVectors(q2, p2);
  const w = _sv.c.subVectors(p1, p2);
  const a = u.dot(u), b = u.dot(v), c = v.dot(v), d = u.dot(w), e = v.dot(w);
  const D = a * c - b * b;
  let sc, tc;
  if (D < 1e-8) { sc = 0; tc = (b > c ? d / b : e / c); }
  else { sc = (b * e - c * d) / D; tc = (a * e - b * d) / D; }
  sc = clamp(sc, 0, 1); tc = clamp(tc, 0, 1);
  // one refinement pass after clamping
  const d1 = _sv.d.copy(w).addScaledVector(u, sc).addScaledVector(v, -tc);
  return d1.length();
}

/* damped spring: overshoots and settles the way a real mass does */
function spring(s, target, stiff, damp, dt) {
  s.v += ((target - s.x) * stiff - s.v * damp) * dt;
  s.x += s.v * dt;
  return s.x;
}
/* never let a non-finite pose angle reach the skeleton: every one of these is
   lerped from its own previous value, so a single NaN sticks for the rest of the
   match - and three.js culls the NaN subtree, which is how a fighter's whole
   upper half (torso + head + both arms + sword) could vanish mid-fight. */
const fin = (v) => (isFinite(v) ? v : 0);
function newSprings() {
  return { lean: { x: 0, v: 0 }, side: { x: 0, v: 0 }, neck: { x: 0, v: 0 },
    cloth: { x: 0, v: 0 }, drapeR: { x: 0, v: 0 }, drapeL: { x: 0, v: 0 },
    obiTail: { x: 0, v: 0 }, bandTail: { x: 0, v: 0 }, fall: { x: 0, v: 0 } };
}

/* ================= Physics Architecture (Three.js r128 native) =================
   Fixed-timestep accumulator, collision layer bitmasks, terrain surface/slope
   sampling, multi-body articulated KO ragdoll constraints, destructible props
   with tumbling debris, and ballistic kunai projectiles. */
const PHYS_LAYERS = {
  WORLD:      1 << 0,
  PLAYER:     1 << 1,
  ENEMY:      1 << 2,
  BLADE:      1 << 3,
  PROJECTILE: 1 << 4,
  DEBRIS:     1 << 5,
  BREAKABLE:  1 << 6
};
const PHYS_MATS = {
  gravel: { name: 'gravel', friction: 0.82, restitution: 0.08 },
  packed: { name: 'packed', friction: 0.90, restitution: 0.12 },
  stone:  { name: 'stone',  friction: 0.72, restitution: 0.24 },
  wet:    { name: 'wet',    friction: 0.52, restitution: 0.05 },
  wood:   { name: 'wood',   friction: 0.68, restitution: 0.28 },
  steel:  { name: 'steel',  friction: 0.22, restitution: 0.45 },
  flesh:  { name: 'flesh',  friction: 0.78, restitution: 0.10 }
};
const Physics = {
  FIXED_DT: 1 / 60,
  MAX_SUBSTEPS: 3,
  GRAVITY: 20,
  acc: 0,
  steps: 0,
  canCollide(maskA, maskB) { return !!(maskA & maskB); },
  /* returns ground height, slope dy/dx, surface type, and material properties */
  sampleGround(x, z) {
    const zz = z || 0;
    // subtle raised packed-earth mound outside the dohyo edge so slope physics are tangible
    const absX = Math.abs(x);
    let y = 0, slope = 0;
    if (absX > 6.6) {
      const dx = absX - 6.6;
      y = dx * dx * 0.045;
      slope = Math.sign(x) * dx * 0.09;
    }
    // terrain material classification
    let surface = 'gravel';
    const inRain = (typeof Weather !== 'undefined' && Weather.rain > 0.32);
    if (inRain) surface = 'wet';
    else if (absX < 1.35 && zz < -2.4) surface = 'stone';
    else if (absX <= 5.2 && Math.abs(zz) <= 2.4) surface = 'packed';
    return { y, slope, surface, mat: PHYS_MATS[surface] || PHYS_MATS.gravel };
  },
  stepAccumulator(dt, fn) {
    this.acc += Math.min(0.05, Math.max(0, dt));
    let n = 0;
    while (this.acc >= this.FIXED_DT && n < this.MAX_SUBSTEPS) {
      fn(this.FIXED_DT);
      this.acc -= this.FIXED_DT;
      this.steps++;
      n++;
    }
    return n;
  },
  /* articulated multi-body constraint state for KO / heavy knockdown ragdoll */
  newRagdoll() {
    return {
      active: false, settled: false, t: 0,
      pelvis: { y: 0, vy: 0, rz: 0, vrz: 0 },
      torso:  { rx: 0, vrx: 0, rz: 0, vrz: 0 },
      head:   { rx: 0, vrx: 0, rz: 0, vrz: 0 },
      armR:   { rx: 0, vrx: 0, rz: 0, vrz: 0 },
      armL:   { rx: 0, vrx: 0, rz: 0, vrz: 0 },
      legR:   { rz: 0, vrz: 0, krz: 0 },
      legL:   { rz: 0, vrz: 0, krz: 0 }
    };
  },
  triggerRagdoll(f, impulseX, dir) {
    const rd = f.ragdoll || (f.ragdoll = this.newRagdoll());
    const sign = dir || 1;
    rd.active = true; rd.settled = false; rd.t = 0;
    rd.pelvis.vrz = 1.9 + Math.min(2.2, Math.abs(impulseX) * 0.35);
    rd.torso.vrz = -sign * rand(1.4, 2.8);
    rd.torso.vrx = rand(-1.2, 1.2);
    rd.head.vrx = rand(2.2, 4.6);
    rd.head.vrz = rand(-2.4, 2.4);
    rd.armR.vrx = -rand(2.5, 4.5);
    rd.armL.vrx = rand(2.0, 4.0);
    rd.armR.vrz = rand(-2.0, 1.5);
    rd.armL.vrz = rand(-1.5, 2.0);
    rd.legR.vrz = rand(0.8, 2.2);
    rd.legL.vrz = -rand(0.4, 1.6);
  },
  stepRagdoll(f, dt) {
    const rd = f.ragdoll;
    if (!rd || !rd.active) return;
    rd.t += dt;
    const g = this.sampleGround(f.x, 0);
    const floorRot = Math.PI / 2 - 0.08;
    // pelvis angular gravity + bounce restitution from terrain material
    rd.pelvis.vrz += (1.1 + 9.2 * Math.sin(f.koRot)) * dt;
    f.koRot += rd.pelvis.vrz * dt;
    if (f.koRot >= floorRot) {
      f.koRot = floorRot;
      if (rd.pelvis.vrz > 1.1) {
        rd.pelvis.vrz = -rd.pelvis.vrz * Math.max(0.18, g.mat.restitution + 0.14);
        spawnDust(f.x - f.facing * 0.55, 5, 0.85);
        Sound.footstep(true, g.surface);
      } else {
        rd.pelvis.vrz = 0;
      }
    }
    // damped joint constraints for head, torso, and limbs
    const damp = Math.exp(-5.2 * dt);
    const dampLimb = Math.exp(-3.8 * dt);
    const integrate = (j, min, max, d) => {
      j.vrz = (j.vrz || 0) * d;
      j.rz = clamp((j.rz || 0) + j.vrz * dt, min, max);
      if (j.rz === min || j.rz === max) j.vrz *= -0.25;
      if (j.vrx !== undefined) {
        j.vrx *= d;
        j.rx = clamp((j.rx || 0) + j.vrx * dt, min, max);
        if (j.rx === min || j.rx === max) j.vrx *= -0.25;
      }
    };
    integrate(rd.torso, -0.45, 0.45, damp);
    integrate(rd.head, -0.75, 0.75, damp);
    integrate(rd.armR, -1.45, 1.45, dampLimb);
    integrate(rd.armL, -1.45, 1.45, dampLimb);
    integrate(rd.legR, -0.55, 0.85, dampLimb);
    integrate(rd.legL, -0.55, 0.85, dampLimb);
    if (rd.t > 2.2 && Math.abs(rd.pelvis.vrz) < 0.05) rd.settled = true;
  }
};

/* ================= Rapier rigid bodies for debris =================
   Only the splintered barrel pieces are simulated here; blade hit detection and
   fighter movement stay in game code. If the library is missing or fails to
   start, Breakables falls back to its own simple integrator. */
const RapierWorld = {
  world: null, fighters: [], acc: 0,
  init() {
    const R = (typeof window !== 'undefined') && window.RAPIER;
    if (!R || this.world) return Promise.resolve(!!this.world);
    return R.init().then(() => {
      const world = new R.World({ x: 0, y: -Physics.GRAVITY * 0.6, z: 0 });
      world.timestep = Physics.FIXED_DT;
      // ground mesh follows the same height function the fighters walk on
      const verts = [], tris = [], N = 64;
      for (let i = 0; i <= N; i++) {
        const x = -16 + i * 0.5, y = Physics.sampleGround(x, 0).y;
        verts.push(x, y, -12, x, y, 12);
        if (i < N) { const a = i * 2; tris.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
      }
      world.createCollider(R.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(tris))
        .setFriction(0.85));
      // one kinematic capsule per fighter, so feet and falling bodies shove the wreckage
      this.fighters = [0, 1].map(() => {
        const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -20, 0));
        world.createCollider(R.ColliderDesc.capsule(0.55, 0.24), body);
        return body;
      });
      this.world = world;
      return true;
    }).catch(e => { console.warn('[physics] Rapier unavailable', e); return false; });
  },
  addPiece(d, size) {
    const R = window.RAPIER;
    const body = this.world.createRigidBody(R.RigidBodyDesc.dynamic()
      .setTranslation(d.x, d.y, d.z)
      .setLinvel(d.vx, d.vy, d.vz)
      .setAngvel({ x: d.vrx, y: d.vry, z: d.vrx * 0.5 })
      .setCcdEnabled(true));
    this.world.createCollider(R.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2)
      .setRestitution(PHYS_MATS.wood.restitution).setFriction(PHYS_MATS.wood.friction).setDensity(0.7), body);
    return body;
  },
  remove(body) { if (this.world && body) this.world.removeRigidBody(body); },
  step(dt) {
    if (!this.world) return;
    this.acc = Math.min(0.1, this.acc + dt);
    while (this.acc >= Physics.FIXED_DT - 1e-6) {
      [Game.player, Game.enemy].forEach((f, i) => {
        if (!f) return;
        const down = f.dead || f.state === 'knockdown';
        this.fighters[i].setNextKinematicTranslation({ x: f.x, y: down ? f.y + 0.2 : f.y + 0.82, z: 0 });
      });
      this.world.step();
      this.acc -= Physics.FIXED_DT;
    }
  }
};

/* ================= Breakable Environmental Props & Debris ================= */
const Breakables = {
  items: [],
  debris: [],
  spots: [[-5.6, -1.35], [-6.2, 1.15], [5.6, -1.35], [6.2, 1.15]],
  init() {
    if (!webglOK || !scene) return;
    const barrelMat = new THREE.MeshStandardMaterial({ map: woodTexture(), color: 0x7c4f2b, roughness: 0.88 });
    const hoopMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.48, metalness: 0.82 });
    const geo = new THREE.CylinderGeometry(0.28, 0.26, 0.68, 12);
    const hoopGeo = new THREE.TorusGeometry(0.275, 0.016, 6, 14);
    this.items = this.spots.map(([x, z], i) => {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(geo, barrelMat);
      body.position.y = 0.34; body.castShadow = true; body.receiveShadow = true;
      grp.add(body);
      [0.16, 0.52].forEach(hy => {
        const hoop = new THREE.Mesh(hoopGeo, hoopMat);
        hoop.rotation.x = Math.PI / 2; hoop.position.y = hy;
        grp.add(hoop);
      });
      grp.position.set(x, 0, z);
      scene.add(grp);
      return { id: i, x, z, radius: 0.38, hp: 1, broken: false, mesh: grp, layer: PHYS_LAYERS.BREAKABLE };
    });
  },
  reset() {
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      it.broken = false; it.hp = 1;
      if (it.mesh) it.mesh.visible = true;
    }
    for (let i = 0; i < this.debris.length; i++) {
      const d = this.debris[i];
      if (d.mesh && d.mesh.parent) d.mesh.parent.remove(d.mesh);
      RapierWorld.remove(d.body);
    }
    this.debris.length = 0;
  },
  shatter(item, dirX) {
    if (!item || item.broken) return false;
    item.broken = true;
    if (item.mesh) item.mesh.visible = false;
    Sound.footstep(true, 'wood');
    Sound.noise(0.18, 0.24, 340, 0.8);
    spawnDust(item.x, 10, 1.1);
    const chunkMat = new THREE.MeshStandardMaterial({ color: 0x6e4423, roughness: 0.9 });
    const count = RapierWorld.world ? 16 : 8;
    for (let i = 0; i < count; i++) {
      const d = {
        x: item.x + rand(-0.18, 0.18), y: rand(0.18, 0.62), z: item.z + rand(-0.18, 0.18),
        vx: (dirX || 1) * rand(1.4, 4.2) + rand(-1.4, 1.4),
        vy: rand(2.2, 5.4),
        vz: rand(-1.8, 1.8),
        rx: rand(0, 6.28), ry: rand(0, 6.28),
        vrx: rand(-9, 9), vry: rand(-9, 9),
        life: 6.5, mesh: null, layer: PHYS_LAYERS.DEBRIS
      };
      const size = [rand(0.08, 0.22), rand(0.04, 0.11), rand(0.18, 0.36)];
      if (RapierWorld.world) d.body = RapierWorld.addPiece(d, size);
      if (webglOK && scene) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), chunkMat);
        m.position.set(d.x, d.y, d.z); m.castShadow = true;
        scene.add(m); d.mesh = m;
      }
      this.debris.push(d);
    }
    return true;
  },
  testImpact(x, y, radius, dirX) {
    let hit = false;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (it.broken) continue;
      if (Math.abs(it.x - x) < it.radius + (radius || 0.35) && y < 1.35) {
        if (this.shatter(it, dirX)) hit = true;
      }
    }
    return hit;
  },
  update(dt) {
    RapierWorld.step(dt);
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        if (d.mesh && d.mesh.parent) d.mesh.parent.remove(d.mesh);
        RapierWorld.remove(d.body);
        this.debris.splice(i, 1);
        continue;
      }
      if (d.body) {
        const t = d.body.translation(), q = d.body.rotation();
        d.x = t.x; d.y = t.y; d.z = t.z;
        if (d.mesh) { d.mesh.position.set(t.x, t.y, t.z); d.mesh.quaternion.set(q.x, q.y, q.z, q.w); }
        continue;
      }
      const g = Physics.sampleGround(d.x, d.z);
      d.vy -= Physics.GRAVITY * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      d.rx += d.vrx * dt; d.ry += d.vry * dt;
      if (d.y < g.y + 0.04) {
        d.y = g.y + 0.04;
        if (Math.abs(d.vy) > 0.9) {
          d.vy = -d.vy * PHYS_MATS.wood.restitution;
          d.vx *= 0.68; d.vz *= 0.68; d.vrx *= 0.55; d.vry *= 0.55;
        } else {
          d.vy = 0; d.vx *= 0.86; d.vz *= 0.86; d.vrx *= 0.8; d.vry *= 0.8;
        }
      }
      if (d.mesh) {
        d.mesh.position.set(d.x, d.y, d.z);
        d.mesh.rotation.set(d.rx, d.ry, 0);
      }
    }
  }
};

/* ================= Physical Ballistic Projectiles (Kunai) ================= */
const Projectiles = {
  list: [],
  spawnKunai(owner, dir) {
    if (!owner || owner.dead || owner.stamina < 12) return null;
    if ((owner.kunaiCd || 0) > 0) return null;
    owner.stamina -= 12;
    owner.kunaiCd = 1.1;
    const d = dir || owner.facing || 1;
    const p = {
      owner, dir: d, x: owner.x + d * 0.45, y: owner.y + (owner.state === 'crouch' ? 0.98 : 1.34), z: 0,
      vx: d * 13.5, vy: 1.45, stuck: false, life: 3.5, mesh: null,
      layer: PHYS_LAYERS.PROJECTILE
    };
    if (webglOK && scene) {
      const m = new THREE.Mesh(
        new THREE.ConeGeometry(0.028, 0.28, 4),
        new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.2, metalness: 0.95 })
      );
      m.rotation.z = d > 0 ? -Math.PI / 2 : Math.PI / 2;
      m.position.set(p.x, p.y, p.z); m.castShadow = true;
      scene.add(m); p.mesh = m;
    }
    this.list.push(p);
    Sound.whiff();
    return p;
  },
  reset() {
    for (let i = 0; i < this.list.length; i++) {
      const p = this.list[i];
      if (p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh);
    }
    this.list.length = 0;
  },
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life -= dt;
      if (p.life <= 0) {
        if (p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh);
        this.list.splice(i, 1);
        continue;
      }
      if (p.stuck) continue;
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.mesh) {
        p.mesh.position.set(p.x, p.y, p.z);
        p.mesh.rotation.z = Math.atan2(p.vy, p.vx) - Math.PI / 2;
      }
      // shatter breakable barrels in flight
      if (Breakables.testImpact(p.x, p.y, 0.16, p.dir)) {
        p.life = 0;
        continue;
      }
      // ground impact sticks into terrain
      const g = Physics.sampleGround(p.x, p.z);
      if (p.y <= g.y + 0.04) {
        p.y = g.y + 0.04; p.stuck = true; p.vx = 0; p.vy = 0;
        Sound.footstep(false, g.surface);
        spawnDust(p.x, 3, 0.5);
        continue;
      }
      // opponent hit / parry / deflection
      const opp = p.owner === Game.player ? Game.enemy : Game.player;
      if (opp && !opp.dead && Math.abs(opp.x - p.x) < 0.36 && p.y > opp.y + 0.35 && p.y < opp.y + (opp.state === 'crouch' ? 1.25 : 1.78)) {
        const hitInfo = {
          key: 'kunai', height: p.y > opp.y + 1.4 ? 'high' : 'mid',
          stagger: 0.22, poise: 1, contactX: p.x, contactY: p.y, dirX: p.dir,
          zone: p.y > opp.y + 1.48 ? 'head' : 'torso'
        };
        const r = opp.takeHit(rand(6, 9), p.owner, hitInfo);
        if (r.result === 'blocked' || r.result === 'parry') {
          p.dir = -p.dir; p.vx = -p.vx * 0.7; p.vy = 2.6;
          spawnSparks(p.x, p.y, 0, 14);
        } else if (r.result === 'hit') {
          if (p.owner === Game.player) Game.stats.hits++;   // the card is the PLAYER's scoreline
          p.life = 0;
        }
      }
    }
  }
};

/* ================= Background Crowd (Two-Sided Dynamic Supporters) =================
   Player supporters gather on the left (indigo/navy/gold). Opponent supporters
   gather on the right (crimson/charcoal/amber). Whoever holds the lead or lands
   a big parry/guard-break/KO gets enthusiastic clapping, bounce, and stereo applause.

   Three stepped rows per stand behind a rope barrier, with lanterns over the
   crowd so it reads as a viewing gallery rather than a line of figures. Shared
   materials and geometry keep ~30 spectators cheap, and nothing here casts
   shadows — they sit outside the tightened sun frustum anyway. */
const Crowd = {
  people: [],
  lead: 'even',         // 'player' | 'enemy' | 'even'
  boostPlayer: 0,
  boostEnemy: 0,
  clapT: 0,
  init() {
    if (!webglOK || !scene) return;
    const playerRobes = [0x18202e, 0x1f2939, 0x25303e, 0x131924, 0x2b3542];
    const enemyRobes  = [0x331a1c, 0x3d2220, 0x261819, 0x2e1a1b, 0x452823];
    const skinTones   = [0xb98f72, 0xab7f61, 0xc09a7e, 0x9f7357, 0x8c5f40];
    const obiColours  = [0xc29b4a, 0x9a5b32, 0x7b8a5a, 0x5d6a8c];

    // shared materials: thirty spectators out of a handful of them
    const robeMats = {
      player: playerRobes.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92 })),
      enemy: enemyRobes.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92 }))
    };
    const skinMats  = skinTones.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72 }));
    const obiMats   = obiColours.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.86 }));
    const hairMat   = new THREE.MeshStandardMaterial({ color: 0x161210, roughness: 0.85 });
    const hatMat    = new THREE.MeshStandardMaterial({ color: 0x9e7d47, roughness: 0.92 });
    const pantsMat  = new THREE.MeshStandardMaterial({ color: 0x1c1c22, roughness: 0.95 });
    const fanMat    = new THREE.MeshStandardMaterial({ map: fanTexture(), roughness: 0.9, side: THREE.DoubleSide });

    const geo = {
      legs:  new THREE.CylinderGeometry(0.145, 0.185, 0.52, 10),
      skirt: new THREE.ConeGeometry(0.235, 0.5, 12, 1, true),
      body:  new THREE.CylinderGeometry(0.15, 0.2, 0.5, 10),
      sash:  new THREE.CylinderGeometry(0.17, 0.178, 0.1, 10),
      head:  new THREE.SphereGeometry(0.115, 10, 8),
      hair:  new THREE.SphereGeometry(0.121, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      hat:   new THREE.ConeGeometry(0.3, 0.14, 12),
      arm:   new THREE.CylinderGeometry(0.036, 0.03, 0.36, 7),
      hand:  new THREE.SphereGeometry(0.04, 6, 5),
      fan:   new THREE.PlaneGeometry(0.22, 0.3),
      lamp:  new THREE.CylinderGeometry(0.19, 0.19, 0.36, 10),
      shoulder: new THREE.SphereGeometry(0.19, 10, 8),
      forearm:  new THREE.CylinderGeometry(0.03, 0.026, 0.24, 7),
      neck:     new THREE.CylinderGeometry(0.045, 0.05, 0.09, 7)
    };

    // the stands: three stepped rows, each a little higher and further back
    const rows = [
      { z: -4.55, lift: 0.00, n: 5, start: 1.95 },
      { z: -5.90, lift: 0.30, n: 5, start: 2.25 },
      { z: -7.25, lift: 0.60, n: 5, start: 2.55 }
    ];

    const spawnSide = (side, count) => {
      const robes = robeMats[side];
      const sign = side === 'player' ? -1 : 1;
      let made = 0;
      for (let r = 0; r < rows.length && made < count; r++) {
        const row = rows[r];
        for (let i = 0; i < row.n && made < count; i++, made++) {
          const baseX = sign * (row.start + i * 1.08 + rand(-0.14, 0.14));
          const baseZ = row.z + rand(-0.2, 0.2);
          const child = r === 0 && i === 1;                 // one kid per front row
          const scale = child ? rand(0.6, 0.68) : rand(0.94, 1.1);
          const g = new THREE.Group();
          const robeMat = robes[i % robes.length];
          const skinMat = skinMats[(i + r) % skinMats.length];
          const obiMat  = obiMats[(i + r * 2) % obiMats.length];

          const legs = new THREE.Mesh(geo.legs, pantsMat);
          legs.position.y = 0.26; g.add(legs);
          const skirt = new THREE.Mesh(geo.skirt, robeMat);
          skirt.position.y = 0.6; g.add(skirt);

          const torso = new THREE.Group(); torso.position.y = 0.72; g.add(torso);
          const body = new THREE.Mesh(geo.body, robeMat);
          body.position.y = 0.26; torso.add(body);
          const shoulders = new THREE.Mesh(geo.shoulder, robeMat);
          shoulders.position.y = 0.47; shoulders.scale.set(1.15, 0.55, 0.75); torso.add(shoulders);
          const neck = new THREE.Mesh(geo.neck, skinMat);
          neck.position.y = 0.6; torso.add(neck);
          const sash = new THREE.Mesh(geo.sash, obiMat);
          sash.position.y = 0.04; torso.add(sash);

          const head = new THREE.Mesh(geo.head, skinMat);
          head.position.y = 0.72; torso.add(head);
          const headwear = (i + r) % 4;
          if (headwear === 1) {
            const hat = new THREE.Mesh(geo.hat, hatMat);   // straw kasa
            hat.position.y = 0.82; torso.add(hat);
          } else {
            const hair = new THREE.Mesh(geo.hair, hairMat);
            hair.position.y = 0.735; torso.add(hair);
          }

          const makeArm = (sx) => {
            const pv = new THREE.Group();
            pv.position.set(sx * 0.175, 0.52, 0.03);
            const limb = new THREE.Mesh(geo.arm, robeMat);
            limb.position.y = -0.16; pv.add(limb);
            const elbow = new THREE.Group(); elbow.position.y = -0.34;
            elbow.rotation.x = -rand(0.25, 1.1);             // bent arms, each a little different
            const fore = new THREE.Mesh(geo.forearm, robeMat); fore.position.y = -0.1; elbow.add(fore);
            const hand = new THREE.Mesh(geo.hand, skinMat); hand.position.y = -0.24; elbow.add(hand);
            pv.add(elbow);
            torso.add(pv);
            return pv;
          };
          const armL = makeArm(-1), armR = makeArm(1);

          // roughly one in three waves a paper fan while the side is celebrating
          let fan = null;
          if ((i * 3 + r) % 3 === 0) {
            fan = new THREE.Mesh(geo.fan, fanMat);
            fan.position.set(0, -0.44, 0.02);
            fan.rotation.x = 0.2;
            armR.add(fan);
          }

          g.scale.set(scale * rand(0.92, 1.12), scale * rand(0.9, 1.08), scale);
          g.position.set(baseX, Physics.sampleGround(baseX, baseZ).y + row.lift, baseZ);
          g.rotation.y = Math.atan2(-baseX * 0.45, 5.2) + rand(-0.25, 0.25);
          scene.add(g);
          this.people.push({
            side, group: g, torso, armL, armR, fan, child,
            baseY: g.position.y, phase: rand(0, Math.PI * 2),
            tempo: rand(6.2, 9.6), sway: rand(0.4, 1.2), excite: 0
          });
        }
      }
    };
    this.people = [];
    spawnSide('player', 15);
    spawnSide('enemy', 15);

    /* ---- the stands themselves: stepped planks, a rope barrier and lanterns ---- */
    const plankMat = new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 0.95 });
    const postMat  = new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.9 });
    const ropeMat  = new THREE.MeshStandardMaterial({ color: 0xbfa06a, roughness: 0.95 });
    [-1, 1].forEach(sign => {
      // stepped platforms under the back two rows
      [[0.3, -5.90], [0.6, -7.25]].forEach(([h, z]) => {
        const deck = new THREE.Mesh(new THREE.BoxGeometry(6.0, h, 1.35), plankMat);
        deck.position.set(sign * 4.7, h / 2, z);
        deck.receiveShadow = true;
        scene.add(deck);
      });
      // rope barrier in front of the front row
      [[2.0], [8.6]].forEach(([px]) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 1.0, 8), postMat);
        post.position.set(sign * px, 0.5, -3.95);
        scene.add(post);
      });
      [0.82, 0.56].forEach(y => {
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 6.7, 6), ropeMat);
        rope.rotation.z = Math.PI / 2;
        rope.position.set(sign * 5.3, y, -3.95);
        scene.add(rope);
      });
      // a lantern on a pole over each stand, so the crowd is actually lit
      // the pole stands clear of the sakura canopies, arm reaching in over the seats
      const poleX = sign * 9.8, poleZ = -4.3;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.3, 8), postMat);
      pole.position.set(poleX, 1.65, poleZ); scene.add(pole);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), postMat);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(poleX - sign * 0.45, 3.25, poleZ); scene.add(arm);
      const shade = new THREE.Mesh(geo.lamp,
        new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xff9a3c, emissiveIntensity: 1.0, roughness: 0.8 }));
      shade.position.set(poleX - sign * 0.86, 3.0, poleZ); scene.add(shade);
      const glow = glowSprite(1.9, 0xffb066, 0.45);
      glow.position.set(poleX - sign * 0.86, 3.0, poleZ + 0.02); scene.add(glow);
    });
  },
  cheer(side, amount) {
    if (amount >= 0.9) Sound.cheer(side === 'player' ? -3.4 : 3.4, amount);
    if (side === 'player') this.boostPlayer = Math.max(this.boostPlayer, amount || 1.0);
    else if (side === 'enemy') this.boostEnemy = Math.max(this.boostEnemy, amount || 1.0);
  },
  computeLead() {
    const p = Game.player, e = Game.enemy;
    if (!p || !e) return 'even';
    const scoreP = p.hp + (Game.pWins || 0) * 18 + (this.boostPlayer * 22);
    const scoreE = e.hp + (Game.eWins || 0) * 18 + (this.boostEnemy * 22);
    const diff = scoreP - scoreE;
    if (diff > 6) return 'player';
    if (diff < -6) return 'enemy';
    return 'even';
  },
  update(dt, now) {
    if (!this.people.length) return;
    this.boostPlayer = Math.max(0, this.boostPlayer - dt * 0.55);
    this.boostEnemy  = Math.max(0, this.boostEnemy - dt * 0.55);
    const live = Game.mode === 'fight' || Game.mode === 'roundEnd' || Game.mode === 'over';
    this.lead = live ? this.computeLead() : 'even';

    const tSec = now * 0.001;
    for (let i = 0; i < this.people.length; i++) {
      const sp = this.people[i];
      const boost = sp.side === 'player' ? this.boostPlayer : this.boostEnemy;
      const isLeading = this.lead === sp.side;
      const target = !live ? 0.06 : isLeading ? clamp(0.85 + boost * 0.4, 0, 1.25) : (this.lead === 'even' ? 0.22 : 0.04) + boost * 0.6;
      sp.excite += (target - sp.excite) * Math.min(1, dt * 4.5);

      const clapWave = Math.sin(tSec * sp.tempo * (0.75 + sp.excite * 0.5) + sp.phase);
      const clapAmt  = Math.max(0, clapWave) * clamp(sp.excite, 0, 1);

      // raise arms forward and bring hands together to clap
      sp.armL.rotation.x = lerp(-0.12, -1.22, Math.min(1, sp.excite * 1.15));
      sp.armR.rotation.x = lerp(-0.12, -1.22, Math.min(1, sp.excite * 1.15));
      sp.armL.rotation.z = lerp(-0.08, -0.52 + clapAmt * 0.50, Math.min(1, sp.excite * 1.1));
      sp.armR.rotation.z = lerp(0.08,   0.52 - clapAmt * 0.50, Math.min(1, sp.excite * 1.1));

      // energetic torso bounce + forward lean when the supporting side leads
      const bounce = Math.abs(Math.sin(tSec * sp.tempo * 0.5 + sp.phase)) * (sp.child ? 0.085 : 0.055) * sp.excite;
      sp.group.position.y = sp.baseY + bounce;
      sp.torso.rotation.x = 0.05 * Math.sin(tSec * 1.6 + sp.phase) + 0.14 * clamp(sp.excite, 0, 1);
      // quiet weight shift while nothing is happening, so the stands are never statues
      const idle = 1 - clamp(sp.excite, 0, 1) * 0.6;
      sp.torso.rotation.z = 0.035 * Math.sin(tSec * 0.7 * sp.sway + sp.phase) * idle;
      sp.group.rotation.y += Math.sin(tSec * 0.5 * sp.sway + sp.phase) * 0.0006 * idle;
      sp.group.position.x += Math.sin(tSec * 0.6 * sp.sway + sp.phase * 1.7) * 0.0009 * idle;
      // paper fans get waved once the stand is celebrating
      if (sp.fan) {
        sp.fan.rotation.z = Math.sin(tSec * sp.tempo * 1.35 + sp.phase) * 0.55 * clamp(sp.excite, 0, 1);
        sp.fan.rotation.x = 0.2 + Math.sin(tSec * 2.1 + sp.phase) * 0.12 * clamp(sp.excite, 0, 1);
      }
    }

    // subtle stereo-panned crowd clapping audio during active lead / cheers
    if (live && this.lead !== 'even') {
      this.clapT -= dt;
      if (this.clapT <= 0) {
        const boost = this.lead === 'player' ? this.boostPlayer : this.boostEnemy;
        this.clapT = rand(0.09, 0.19) / (1 + Math.min(0.6, boost * 0.4));
        const panX = this.lead === 'player' ? -3.4 : 3.4;
        Sound.clap(panX + rand(-0.8, 0.8), 0.045 + Math.min(0.05, boost * 0.04));
      }
    }
  }
};

class Fighter {
  constructor(x, facing, colors, name) {
    this.x = x; this.y = 0; this.vx = 0; this.vy = 0; this.facing = facing;
    this.yaw = facing > 0 ? 0 : Math.PI; this.tempo = 1; this.walkBlend = 0;
    this.colors = colors; this.name = name;
    this.hp = 100; this.maxHp = 100; this.stamina = 100;
    this.state = 'idle'; this.stateT = 0; this.walkT = 0;
    this.onGround = true; this.hasHit = false;
    this.blockStart = -9; this.blocking = false; this.guard = 'high';
    this.koRot = 0; this.dead = false;
    this.combo = 0; this.comboT = 0; this.attackCd = 0; this.dashCd = 0;
    this.dripT = 0; this.landT = 0; this.flashT = 0;
    this.atk = null; this.comboStep = 0; this.buffer = null; this.bufferT = 0;
    this.staggerT = 0; this.dodgeT = 0; this.invulnT = 0;
    this.counterT = 0; this.exhaustT = 0; this.stepPhase = 0; this.blockShakeT = 0;
    this.gaitPhase = 0; this.lastFacing = facing; this.turnT = 0;
    this.drawT = 0; this.eyeYaw = 0; this.eyePitch = 0;
    this.mv = 0; this.sp = newSprings();
    this.prevTip = new THREE.Vector3(); this.curTip = new THREE.Vector3();
    this.curHilt = new THREE.Vector3(); this.trailPts = [];
    this.bladeVel = new THREE.Vector3(); this.bladeSpeed = 0; this.tipInit = false;
    this.bladeBlood = 0;
    this.balance = 100;
    this.running = false;
    this.knockdownT = 0;
    this.hitZone = 'torso';
    this.hitDir = 1;
    this.ragdoll = Physics.newRagdoll();
    this.kunaiCd = 0;
    this.phase = rand(0, Math.PI * 2);   // off-balance sway offset (read by the pose code)
    this.rig = webglOK ? buildFighter(colors) : null;
    this.ext = null;
    this.syncRig();
  }
  stainBlade(amt) {
    if (!bloodOn) return;
    this.bladeBlood = clamp((this.bladeBlood || 0) + (amt || 0.28), 0, 1);
    this.paintBlade();
  }
  /* clean steel colour (whichever katana is equipped), reddened by the stain */
  paintBlade() {
    const r = this.rig; if (!r || !r.bladeMat || !r.edgeMat) return;
    const k = this.bladeBlood || 0, red = new THREE.Color(0.45, 0.06, 0.06);
    r.edgeMat.color.setHex(r.edgeHex || 0xeef3f8).convertSRGBToLinear().lerp(red, k);
    r.bladeMat.color.setHex(r.bladeHex || 0xd3dbe4).convertSRGBToLinear().lerp(red, k * 0.6);
  }
  syncRig() {
    if (this.ext) { this.ext.update(0, this); return; }
    if (!this.rig) return;
    this.rig.group.position.set(this.x, this.y, 0);
    let rot = this.yaw;
    // Armoury turntable: rotate only the player's rig, only while the preview is engaged
    if (this === Game.player && Game.mode === 'menu' && ArmouryPreview.blend > 0.001) {
      const b = ArmouryPreview.blend, e = b * b * (3 - 2 * b);
      rot += ArmouryPreview.spin * e;
    }
    this.rig.group.rotation.y = rot;
  }
  /* a downloaded skinned character replaces the procedural body, not the physics */
  attachExternalRig(ext) {
    if (!ext) return false;
    if (this.ext) this.ext.dispose();
    this.ext = ext;
    if (this.rig && this.rig.group) this.rig.group.visible = false;
    if (scene && ext.root.parent !== scene) scene.add(ext.root);
    this.syncRig();
    return true;
  }
  detachExternalRig() {
    if (this.ext) this.ext.dispose();
    this.ext = null;
    if (this.rig && this.rig.group) this.rig.group.visible = true;
  }
  /* hilt/tip in the world, from the asset weapon if there is one, else the built-in katana */
  bladeNodes() {
    if (this.ext && this.ext.tip && this.ext.hilt) return { hilt: this.ext.hilt, tip: this.ext.tip, root: this.ext.root };
    if (this.rig && this.rig.sword && this.rig.swordTip) return { hilt: this.rig.sword, tip: this.rig.swordTip, root: this.rig.group };
    return null;
  }
  reset(x, facing) {
    this.x = x; this.y = 0; this.vx = 0; this.vy = 0; this.facing = facing;
    this.yaw = facing > 0 ? 0 : Math.PI; this.tempo = 1; this.walkBlend = 0;
    this.hp = this.maxHp; this.stamina = 100; this.state = 'idle'; this.stateT = 0;
    this.hasHit = false; this.blocking = false; this.guard = 'high';
    this.koRot = 0; this.dead = false;
    this.combo = 0; this.comboT = 0; this.attackCd = 0; this.dashCd = 0;
    this.landT = 0; this.flashT = 0; this.atk = null; this.comboStep = 0; this.buffer = null; this.bufferT = 0;
    this.staggerT = 0; this.dodgeT = 0; this.invulnT = 0; this.counterT = 0; this.exhaustT = 0;
    this.gaitPhase = 0; this.lastFacing = facing; this.turnT = 0; this.drawT = 0;
    this.mv = 0; this.sp = newSprings();
    this.trailPts.length = 0; this.bladeSpeed = 0; this.tipInit = false; this.bladeVel.set(0, 0, 0);
    this.bladeBlood = 0;
    this.balance = 100;
    this.running = false;
    this.knockdownT = 0;
    this.hitZone = 'torso';
    this.hitDir = 1;
    this.ragdoll = Physics.newRagdoll();
    this.kunaiCd = 0;
    this.paintBlade();
    this.zone = null;
    returnSword(this.rig);
    if (this.rig) { this.rig.fall.position.y = 0; this.rig.fall.rotation.z = 0; this.rig.wound.scale.setScalar(0.001); this.rig.wound.visible = true; }
    this.phase = rand(0, Math.PI * 2);
    this.resetRigPose();
    this.syncRig();
  }
  /* nothing from the previous round may survive: a fighter that died with the
     blade flung out must come back in a clean guard, not holding a corpse pose */
  resetRigPose() {
    if (this.ext) {
      this.ext.stopAll();
      this.ext.play('idle', { fade: 0 });
    }
    if (!this.rig) return;
    const r = this.rig;
    if (r.fall) { r.fall.rotation.set(0, 0, 0); r.fall.position.y = 0; }
    if (r.arc) { r.arc.material.opacity = 0; r.arc.visible = false; }
    if (r.trail) { r.trail.mesh.visible = false; r.trail.geo.setDrawRange(0, 0); }
    this.trailPts.length = 0;
    this.legPose = null;
    // dt = 1 makes every blend factor 1, so the neutral guard is written instantly
    poseFighter(this, 0, 1);
    if (r.group) r.group.visible = true;
  }
  canAct() {
    return !this.dead && this.staggerT <= 0 && this.exhaustT <= 0 &&
      (this.state === 'idle' || this.state === 'walk' || this.state === 'crouch' || this.state === 'jump' || this.state === 'block');
  }
  isBusy() { return this.state === 'draw' || this.state === 'victory' || this.state === 'ko' || this.state === 'knockdown' || this.state === 'getup'; }
  /* bend down low to duck high cuts and recover stamina faster */
  setCrouch(on) {
    if (this.dead || !this.onGround || this.blocking || this.staggerT > 0 || this.exhaustT > 0) return false;
    if (on && (this.state === 'idle' || this.state === 'walk')) {
      this.state = 'crouch'; this.stateT = 0; this.vx *= 0.25;
      this.sp.lean.v += 1.4;
      Sound.armor();
      return true;
    }
    if (!on && this.state === 'crouch') {
      this.state = 'idle'; this.stateT = 0;
      this.sp.lean.v -= 0.8;
      return true;
    }
    return false;
  }
  /* a tired arm swings slower (which also costs blade speed, so damage) */
  tempoFor(stamina) { return stamina < 30 ? 0.8 + 0.2 * Math.max(0, stamina) / 30 : 1; }
  /* the blade bounces off a guard: no follow-through, briefly open */
  startRecoil(spec) {
    this.state = 'recoil'; this.stateT = 0; this.recoilT = spec.rec + 0.06;
    this.atk = null; this.comboStep = 0; this.buffer = null; this.trailPts.length = 0;
  }
  /* queue an attack; a second press during a swing chains the next cut */
  queueAttack(kind) {
    this.buffer = kind || 'light';
    this.bufferT = 0.32;                 // forgiving window, like a real fighting game
    const ok = this.startAttack(this.buffer);
    if (ok) { this.buffer = null; this.bufferT = 0; }
    return ok;
  }
  startAttack(kind) {
    if (this.dead) return false;
    kind = kind || 'light';
    const chaining = this.state === 'attack' && this.atk &&
      this.stateT >= this.atk.wind + this.atk.cut * 0.6;
    if (!chaining && (!this.canAct() || this.attackCd > 0)) return false;
    let spec, step = this.comboStep;
    if (kind === 'heavy') spec = ATTACKS.heavy;
    else if (kind === 'overhead') spec = ATTACKS.overhead;
    else if (kind === 'low') spec = ATTACKS.low;
    else if (kind === 'kick') spec = ATTACKS.kick;
    else if (kind === 'pommel') spec = ATTACKS.pommel;
    else if (kind === 'coach') spec = ATTACKS.coach;
    else {
      step = chaining ? Math.min(2, this.comboStep + 1) : 0;
      spec = [ATTACKS.light1, ATTACKS.light2, ATTACKS.light3][step];
    }
    if (this.stamina < spec.cost) { if (this === Game.player) Sound.fail(); return false; }   // don't beep for the ronin's stamina
    this.tempo = this.tempoFor(this.stamina);
    this.stamina -= spec.cost;
    this.comboStep = step;
    this.state = 'attack'; this.stateT = 0; this.hasHit = false; this.blocking = false;
    this.atk = spec; this.attackCd = spec.cd; this.buffer = null; this.bufferT = 0;
    this.trailPts.length = 0;
    // heavy, sweeping and kick moves step into the target — weight goes forward
    if (spec.pose === 'heavy') { this.vx = this.facing * 1.4; spawnDust(this.x, 7, 1.0); }
    else if (spec.pose === 'low') { this.vx = this.facing * 3.2; spawnDust(this.x, 8, 1.15); }
    else if (spec.pose === 'overhead') this.vx = this.facing * 1.0;
    else if (spec.pose === 'kick') { this.vx = this.facing * 2.1; spawnDust(this.x, 6, 0.9); }
    else if (spec.pose === 'pommel') this.vx = this.facing * 2.4;
    if (spec.blunt) Sound.dodge();
    else Sound.swing(spec.key);
    return true;
  }
  /* cancel an attack's wind-up back into stance to bait a parry or dodge */
  feint() {
    if (this.dead || this.state !== 'attack' || !this.atk) return false;
    if (this.stateT > this.atk.wind * 1.15 || this.stamina < 6) return false;
    this.stamina -= 6;
    this.state = 'idle'; this.stateT = 0; this.atk = null; this.hasHit = false;
    this.attackCd = 0.08; this.trailPts.length = 0;
    this.vx = -this.facing * 1.1;
    this.sp.lean.v += 1.8;
    Sound.armor();
    return true;
  }
  startDash(dir) {
    if (!this.canAct() || this.dashCd > 0 || this.stamina < ATTACKS.dash.cost || !this.onGround) return false;
    const d = (dir === 1 || dir === -1) ? dir : this.facing;
    this.tempo = this.tempoFor(this.stamina);
    this.stamina -= ATTACKS.dash.cost; this.dashCd = ATTACKS.dash.cd;
    this.state = 'attack'; this.stateT = 0; this.hasHit = false; this.blocking = false;
    this.atk = ATTACKS.dash; this.attackCd = ATTACKS.dash.cd; this.comboStep = 0;
    this.facing = d;                     // the lunge follows the blade
    this.vx = d * 9.5; this.trailPts.length = 0;
    spawnDust(this.x, 10, 1.35);
    Sound.swing('dash');
    return true;
  }
  /* backstep with a short invulnerability window */
  /* draw the katana from the saya — used for the round intro and the finisher */
  startDraw() {
    if (this.dead) return false;
    this.state = 'draw'; this.stateT = 0; this.drawT = 0.9;
    this.blocking = false; this.vx = 0;
    Sound.draw();
    return true;
  }
  /* sheathe after a victory */
  startVictory() {
    if (this.dead || this.state === 'knockdown' || this.state === 'getup') return false;
    this.state = 'victory'; this.stateT = 0; this.blocking = false; this.vx = 0;
    Sound.sheathe();
    return true;
  }
  startDodge() {
    if (!this.canAct() || this.dashCd > 0 || this.stamina < 18 || !this.onGround) return false;
    this.stamina -= 18; this.dashCd = 0.55;
    this.state = 'dodge'; this.stateT = 0; this.dodgeT = 0.34; this.invulnT = 0.2;
    this.vx = -this.facing * 7.5; this.blocking = false;
    spawnDust(this.x, 8, 1.1);
    Sound.dodge();
    return true;
  }
  setBlock(on, guard, fresh) {
    if (this.dead) return;
    if (on && this.canAct() && this.stamina > 4) {
      // `fresh` re-arms the parry window: the AI often asks for a parry while it
      // is already holding guard, and without this it could never parry at all
      if (!this.blocking || fresh) this.blockStart = Game.time;
      this.blocking = true;
      this.guard = guard === 'low' ? 'low' : 'high';
      if (this.state !== 'jump') this.state = 'block';
    } else if (!on && this.blocking) {
      this.blocking = false;
      if (this.state === 'block') this.state = 'idle';
    }
  }
  woundPos(out) { if (this.rig) this.rig.wound.getWorldPosition(out); else out.set(this.x, 1.2, 0); return out; }

  /* the blade is the hitbox: it must actually sweep through the opponent */
  sampleBlade(dt) {
    const nodes = this.bladeNodes();
    if (!nodes) return false;
    nodes.root.updateMatrixWorld(true);
    nodes.hilt.getWorldPosition(this.curHilt);
    nodes.tip.getWorldPosition(this.curTip);
    if (!this.tipInit) { this.prevTip.copy(this.curTip); this.tipInit = true; }
    if (dt > 1e-4) {
      // how fast the kissaki is actually travelling, in m/s
      const tipSpeed = this.curTip.distanceTo(this.prevTip) / dt;
      // a katana tip tops out near 26 m/s; anything above that is a pose snap, not a cut
      this.bladeSpeed = lerp(this.bladeSpeed || 0, Math.min(tipSpeed, 26), 0.6);
      this.bladeVel.subVectors(this.curTip, this.prevTip).divideScalar(dt);
    }
    return true;
  }
  /* the blade is a real sweeping line: where does it meet the body, and how fast is it moving? */
  bladeContact(opp) {
    if (!this.bladeNodes() || !(opp.rig || opp.ext)) return null;
    const P = _sv.c;
    let best = null;
    const N = 7;
    for (let i = 0; i < N; i++) {
      const y = 0.55 + (1.74 - 0.55) * (i / (N - 1));
      P.set(opp.x, y, 0);
      const dNow = pointSegDist(P, this.curHilt, this.curTip);
      const dSweep = pointSegDist(P, this.prevTip, this.curTip);
      const d = Math.min(dNow, dSweep);
      if (!best || d < best.dist) best = { dist: d, y: y, swept: dSweep < dNow };
    }
    if (!best || best.dist > 0.38) return null;    // 0.38 = blade radius + body radius
    // where along the blade did it land? the kissaki cuts deeper than the habaki
    const hx = this.curTip.x - this.curHilt.x, hy = this.curTip.y - this.curHilt.y;
    const px = opp.x - this.curHilt.x, py = best.y - this.curHilt.y;
    const len2 = hx * hx + hy * hy || 1e-6;
    best.tipF = clamp((px * hx + py * hy) / len2, 0, 1);
    const armHit = best.y >= 1.12 && best.y <= 1.48 && best.dist > 0.21 && opp.state === 'attack';
    best.zone = best.y > 1.50 ? 'head' : (best.y < 0.92 ? 'legs' : (armHit ? 'arm' : 'torso'));
    // impact angle: perpendicular edge velocity bites deeper than a flat glancing slide
    const bLen = Math.sqrt(len2);
    const vLen = this.bladeVel.length() || 1e-6;
    const cosA = Math.abs((hx * this.bladeVel.x + hy * this.bladeVel.y) / (bLen * vLen));
    best.angleF = lerp(0.84, 1.12, Math.sqrt(Math.max(0, 1 - cosA * cosA)));
    return best;
  }
  bladeCheck(opp) { return !!this.bladeContact(opp); }
  /* a cut only lands if the edge is really travelling, and the body part decides the rest */
  cutPower(contact) {
    if (!contact) return 0;
    const spd = this.bladeSpeed || 0;
    if (spd <= CUT_MIN_SPEED) return 0;
    const speedF = clamp((spd - CUT_MIN_SPEED) / 7, 0.35, 1.0);
    const tipF = 0.78 + contact.tipF * 0.45;             // the kissaki cuts deepest
    const zoneMul = contact.zone === 'head' ? 1.35 : (contact.zone === 'legs' ? 0.78 : (contact.zone === 'arm' ? 0.86 : 1));
    const angleF = contact.angleF || 1;
    // Bounded, so ATTACKS.dmg stays truthful while blade geometry & angle meaningfully shape damage.
    return clamp(speedF * tipF * zoneMul * angleF, 0.3, 1.35);
  }

  takeHit(dmg, attacker, atk) {
    const out = this.resolveHit(dmg, attacker, atk);
    Tutorial.hit(this, out.result, atk);
    return out;
  }
  resolveHit(dmg, attacker, atk) {
    if (this.dead) return { result: 'none' };
    if (this.state === 'knockdown' || this.state === 'getup') return { result: 'none', dmg: 0 };
    atk = atk || ATTACKS.light1;
    const wp = new THREE.Vector3(); this.woundPos(wp);
    const sx = atk.contactX !== undefined ? atk.contactX : wp.x;
    const sy = atk.contactY !== undefined ? atk.contactY : wp.y;
    const sz = wp.z;
    if (this.invulnT > 0) { Sound.whiff(); return { result: 'dodged', dmg: 0 }; }
    const height = atk.height || 'mid';
    // bending low lets high cuts (overhead / pommel) whistle right over your head
    if (this.state === 'crouch' && height === 'high') {
      Sound.whiff();
      showCombo('DUCKED!', '#e2e8f0');
      this.sp.lean.v += 1.2;
      return { result: 'ducked', dmg: 0 };
    }
    // high guard stops high + mid; low guard stops low + mid
    let guardMatchFront = this.guard === 'high' ? height !== 'low' : height !== 'high';
    if (attacker && (attacker.x - this.x) * this.facing < -0.1) guardMatchFront = false;
    const parried = this.blocking && guardMatchFront && (Game.time - this.blockStart) < 0.18;

    if (this.blocking && guardMatchFront && this.stamina > 0) {
      // real kinetic momentum: a charging/fast swing drains more guard stamina than a static tap
      const momBonus = Math.min(18, Math.abs(attacker.vx || 0) * 2.2 + ((atk.speed || 0) > 12 ? 6 : 0));
      this.stamina = Math.max(0, this.stamina - ((atk.guardBreak ? 42 : 15) + momBonus));
      this.vx = attacker.facing * ((atk.guardBreak ? 2.4 : 1.5) + momBonus * 0.08);
      if (this.stamina <= 0) {
        // GUARD BREAK — the arms give way and the body is wide open
        this.blocking = false; this.state = 'stagger'; this.stateT = 0; this.staggerT = 0.75;
        this.vx = attacker.facing * 3.4;
        Sound.guardBreak(sx); spawnSparks(sx, sy, sz, 34);
        Game.shake(0.16); Game.hitstop(0.1);
        Crowd.cheer(attacker === Game.player ? 'player' : 'enemy', 1.15);
        // counted once, by the attacker in Fighter.update - see there
        showCombo('GUARD BREAK!', '#f43f5e');
        return { result: 'guardbreak', dmg: 0 };
      }
      this.sp.lean.v -= atk.guardBreak ? 3 : 1.6;
      attacker.sp.lean.v -= parried ? 3.5 : 1.2;
      if (parried) {
        // PERFECT PARRY — the attacker is thrown off balance, you get a free window
        Sound.parry(sx); spawnSparks(sx, sy, sz, 26);
        attacker.state = 'stagger'; attacker.stateT = 0; attacker.staggerT = 0.5;
        attacker.vx = attacker.facing * -2.0; attacker.atk = null; attacker.blocking = false;
        Game.shake(0.07); Game.hitstop(0.11);
        this.counterT = 1.1;
        if (this === Game.player) Game.stats.parries++;   // results card: player's only
        Crowd.cheer(this === Game.player ? 'player' : 'enemy', 1.2);
        if (this === Game.enemy && Game.ai && Game.ai.stats) Game.ai.stats.parries++;   // a real parry, not an attempt
        showCombo('PERFECT PARRY — COUNTER!', '#fbbf24');
        return { result: 'parry', dmg: 0 };
      }
      Sound.clang(sx); spawnSparks(sx, sy, sz, 12);
      Game.shake(0.04); Game.hitstop(0.04);
      this.blockShakeT = 0.2;                 // the blade rings against the blow
      // a blocked heavy still hurts: guards wear down under committed blows
      const chip = dmg * (atk.guardBreak ? 0.3 : 0.15);
      this.hp = Math.max(0, this.hp - chip);
      if (chip >= 0.5) floatDamage(this.x, 1.35, chip, 'block');
      // a guard worn down to nothing is a KO, not a fighter standing at 0 HP
      if (this.hp <= 0) { this.fallKO(attacker); return { result: 'guardbreak', dmg: chip }; }
      return { result: 'blocked', dmg: chip };
    }

    /* clean hit — BLOOD */
    const zone = atk.zone || 'torso';
    this.zone = zone;
    this.hitZone = zone;
    this.hitDir = atk.dirX === undefined ? attacker.facing : atk.dirX;
    this.contactY = atk.contactY || 1.2;
    this.hp = Math.max(0, this.hp - dmg);
    this.blocking = false;
    this.state = 'hit'; this.stateT = 0;
    this.atk = null; this.comboStep = 0;
    // where it lands decides how the body answers: head snaps the spine, legs buckle it
    const zoneStagger = zone === 'head' ? 1.4 : (zone === 'legs' ? 1.2 : (zone === 'arm' ? 0.95 : 1));
    this.staggerT = (atk.stagger || 0.2) * zoneStagger;
    if (zone === 'legs') this.stepPhase += Math.PI;         // the knee gives
    // drain centre-of-mass balance; hitting 0 while alive causes a non-lethal knockdown
    const balLoss = (atk.poise >= 3 ? 44 : atk.poise >= 2 ? 26 : 16) * (zone === 'legs' ? 1.35 : (zone === 'head' ? 1.2 : 1));
    this.balance = Math.max(0, (this.balance === undefined ? 100 : this.balance) - balLoss);
    // kinetic energy transfer: fast sweeping blades impart stronger knockback & recoil
    const spdFactor = atk.speed ? clamp(atk.speed / 11, 0.75, 1.45) : 1;
    this.vx = this.hitDir * (atk.push || (atk.poise >= 3 ? 4.2 : 2.6)) * spdFactor;
    if (!this.onGround) this.vy = 2;
    this.flashT = 0.16;
    const force = (atk.poise >= 3 ? 1.6 : 1) * spdFactor;
    this.sp.lean.v -= (zone === 'legs' ? -2 : (zone === 'arm' ? 1.8 : 3.2)) * force;
    this.sp.side.v += (zone === 'arm' ? 4.8 : 2.2) * force;
    this.sp.neck.v -= (zone === 'head' ? 9 : 4) * force;
    if (this.hp > 0 && this.balance <= 0 && !this.dead) {
      this.state = 'knockdown'; this.stateT = 0; this.knockdownT = 0.95;
      this.staggerT = 0; this.running = false;
      this.vy = 1.9; this.vx = this.hitDir * 3.1;
      Physics.triggerRagdoll(this, this.vx, this.hitDir);
      showCombo('KNOCKDOWN!', '#f59e0b');
    }
    if (this.rig && this.rig.flashMats) {
      for (let i = 0; i < this.rig.flashMats.length; i++) this.rig.flashMats[i].emissive.setRGB(0.55, 0.06, 0.04);
    }
    if (impactFlash) {
      impactFlash.classList.remove('on'); void impactFlash.offsetWidth; impactFlash.classList.add('on');
    }
    const heavyHit = atk.poise >= 3 || zone === 'head';
    if (heavyHit) Crowd.cheer(attacker === Game.player ? 'player' : 'enemy', 0.9);
    if (atk.blunt) {
      Sound.hit(sx);
      spawnDust(this.x, 12, 1.25);
      floatDamage(this.x, this.contactY || 1.15, dmg, '');
      Game.shake(0.11); Game.hitstop(0.075);
    } else {
      if (heavyHit) Sound.bloodHeavy(sx); else Sound.bloodHit(sx);
      if (attacker && attacker.stainBlade) attacker.stainBlade(heavyHit ? 0.34 : 0.2);
      floatDamage(this.x, this.contactY || 1.2, dmg, zone === 'head' ? 'head' : '');
      const bloodN = Math.round((atk.poise >= 3 ? 62 : 38) * (zone === 'head' ? 1.3 : (zone === 'legs' ? 0.7 : 1)));
      spawnBlood(wp.x, wp.y, wp.z, attacker.facing, bloodN, atk.poise >= 3 ? 5 : 3.6);
      splat(this.x + attacker.facing * 0.4, rand(-0.3, 0.3), rand(0.25, 0.5));
      Game.shake(atk.poise >= 3 ? 0.15 : 0.09); Game.hitstop(atk.poise >= 3 ? 0.1 : 0.06);
      if (this.rig) {
        this.rig.wound.scale.setScalar(0.25 + (1 - this.hp / this.maxHp) * 1.5);
        const homeY = this.rig.wound.userData.homeY;
        if (homeY !== undefined) {
          this.rig.wound.position.y = homeY + clamp((this.contactY - 1.25) * 0.85, -0.5, 0.45);
        }
      }
    }
    attacker.combo++; attacker.comboT = 1.5;
    if (attacker === Game.player) Game.stats.maxCombo = Math.max(Game.stats.maxCombo, attacker.combo);
    if (attacker.combo >= 2) showCombo(comboRank(attacker.combo) + ' RANK · ' + attacker.combo + ' HIT', attacker.combo >= 4 ? '#fbbf24' : '#22d3ee');
    if (this.hp <= 0) this.fallKO(attacker);
    return { result: 'hit', dmg };
  }

  /* the body gives out: shared by a clean cut and by a guard that is chipped
     away to nothing, so both end with a KO instead of a 0-HP fighter stuck
     standing there blocking */
  fallKO(attacker) {
    if (this.dead) return;
    this.hp = 0; this.dead = true; this.state = 'ko'; this.stateT = 0;
    this.blocking = false; this.atk = null; this.comboStep = 0;
    const dir = attacker ? attacker.facing : 1;
    this.sp.fall.v = 2.6; this.vy = 3.2; this.vx = dir * 2;
    if (typeof Physics !== 'undefined') Physics.triggerRagdoll(this, this.vx, dir);
    Sound.ko(); Game.shake(0.22);
    startCinematic('ko', this.x, this.facing);
    spawnBlood(this.x, 1.0, 0, dir, 130, 6);
    splat(this.x + dir * 0.8, 0, 1.1); splat(this.x - dir * 0.5, rand(-0.6, 0.6), 0.7);
  }

  update(dt, opp) {
    let rate = 1;
    if (this.state === 'attack' && this.atk) {
      rate = this.tempo;
      // nothing stopped the blade: a missed power cut is slower to recover
      if (!this.hasHit && this.atk.poise >= 2 && this.stateT > this.atk.wind + this.atk.cut) rate *= 0.8;
    }
    this.stateT += dt * rate;
    this.landT = Math.max(0, this.landT - dt);
    this.flashT = Math.max(0, this.flashT - dt);
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.staggerT = Math.max(0, this.staggerT - dt);
    this.dodgeT = Math.max(0, this.dodgeT - dt);
    this.invulnT = Math.max(0, this.invulnT - dt);
    this.counterT = Math.max(0, this.counterT - dt);
    this.exhaustT = Math.max(0, this.exhaustT - dt);
    this.comboT -= dt; if (this.comboT <= 0) this.combo = 0;

    const regen = this.exhaustT > 0 ? 26 : (this.blocking ? 7 : (this.state === 'attack' ? 4 : (this.state === 'crouch' ? 24 : (this.state === 'walk' ? 15 : 20))));
    this.stamina = clamp(this.stamina + regen * dt, 0, 100);
    if (this.stamina <= 0.5 && this.exhaustT <= 0 && this.state !== 'attack') {
      this.exhaustT = 0.85; this.blocking = false; Sound.exhaust();
    }
    if (this.canAct() && this.state !== 'block') {
      const want = opp.x >= this.x ? 1 : -1;
      if (want !== this.facing) this.turnT = 0.22;          // a real turn costs a beat
      this.facing = want;
    }
    this.turnT = Math.max(0, this.turnT - dt);
    // the body swings round over a few frames; a committed cut squares up faster
    const yawGoal = this.facing > 0 ? 0 : Math.PI;
    const yawStep = dt * Math.PI / (this.state === 'attack' ? 0.06 : 0.18);
    this.yaw += clamp(yawGoal - this.yaw, -yawStep, yawStep);
    this.blockShakeT = Math.max(0, (this.blockShakeT || 0) - dt);

    // a queued press fires as soon as the fighter can act again
    if (this.buffer) {
      this.bufferT = (this.bufferT || 0) - dt;
      if (this.bufferT <= 0) this.buffer = null;
      else if (this.state !== 'attack' && this.canAct()) {
        const b = this.buffer;
        if (this.startAttack(b)) this.buffer = null;
      }
    }

    switch (this.state) {
      case 'attack': {
        const a = this.atk; if (!a) { this.state = 'idle'; break; }
        const t = this.stateT;
        if (t > a.wind + a.cut) this.vx -= this.vx * Math.min(1, 8 * dt);
        this.sampleBlade(dt);
        // blood on the blade while it is inside the cut
        if (this.rig && t > a.wind && t < a.wind + a.cut && bloodOn) {
          const tp = this.curTip;
          spawnP(tp.x, tp.y, tp.z, rand(-0.3, 0.3), rand(-0.5, 0.2), rand(-0.3, 0.3), 0.32, 0.55, 0.05, 0.04, true);
        }
        if (t >= a.hit[0] && t <= a.hit[1] && !this.hasHit && !opp.dead) {
          // blunt close-quarters strikes (kick / pommel) connect by body reach instead of blade edge
          if (a.blunt) {
            const dBody = Math.abs(opp.x - this.x);
            const reach = a.key === 'kick' ? 1.42 : 1.18;
            const inFront = (opp.x - this.x) * this.facing >= -0.15;
            if (t >= a.wind && t <= a.wind + a.cut && dBody <= reach && inFront) {
              this.hasHit = true;
              const dmg = rand(a.dmg[0], a.dmg[1]);
              const hitInfo = Object.assign({}, a, {
                zone: a.key === 'kick' ? 'torso' : 'head',
                contactX: opp.x - this.facing * 0.16,
                contactY: a.key === 'kick' ? 0.96 : 1.52,
                dirX: this.facing
              });
              const r = opp.takeHit(dmg, this, hitInfo);
              if (r.result === 'hit') {
                if (this === Game.player) Game.stats.hits++;   // the card is the PLAYER's scoreline
                showCombo(a.key === 'kick' ? 'GUARD SHOVE!' : 'POMMEL STUN!', '#fbbf24');
              }
            }
            break;
          }
          // mutual blade-on-blade clash when both swords sweep across each other
          const oa = opp.atk;
          if (opp.state === 'attack' && oa && !opp.hasHit && opp.stateT >= oa.hit[0] && opp.stateT <= oa.hit[1] &&
              this.bladeNodes() && opp.bladeNodes() &&
              segSegDist(this.curHilt, this.curTip, opp.curHilt, opp.curTip) < 0.28) {
            const cx = (this.curTip.x + opp.curTip.x) * 0.5;
            const cy = (this.curTip.y + opp.curTip.y) * 0.5;
            const cz = (this.curTip.z + opp.curTip.z) * 0.5;
            this.hasHit = true; opp.hasHit = true;
            this.vx = -this.facing * 2.2; opp.vx = -opp.facing * 2.2;
            this.sp.lean.v -= 2.2; opp.sp.lean.v -= 2.2;
            this.blockShakeT = 0.24; opp.blockShakeT = 0.24;
            Sound.parry(cx); spawnSparks(cx, cy, cz, 28);
            Game.shake(0.08); Game.hitstop(0.08);
            showCombo('BLADE CLASH!', '#e2e8f0');
            break;
          }
          const contact = this.bladeContact(opp);
          const spd = this.bladeSpeed || 0;
          const power = this.cutPower(contact);
          // a blade that is barely travelling is resting on the body, not cutting it
          if (power > 0) {
            this.hasHit = true;
            const countering = this.counterT > 0;
            const dmg = rand(a.dmg[0], a.dmg[1]) * (countering ? 1.6 : 1) * power;
            const contactX = lerp(this.curHilt.x, this.curTip.x, contact.tipF || 0.7);
            const hitInfo = Object.assign({}, a, {
              zone: contact.zone, tip: contact.tipF, speed: spd, contactX: contactX, contactY: contact.y,
              dirX: Math.sign(this.bladeVel.x) || this.facing
            });
            if (countering) Object.assign(hitInfo, { guardBreak: true, poise: 3 });
            else if (contact.zone === 'head') hitInfo.poise = Math.max(hitInfo.poise || 1, 2);
            const r = opp.takeHit(dmg, this, hitInfo);
            if (r.result === 'hit') {
              if (this === Game.player) Game.stats.hits++;   // the card is the PLAYER's scoreline
              if (contact.zone === 'head' && !countering) showCombo('HEAD CUT', '#f43f5e');
              if (countering) { if (this === Game.player) Game.stats.counters++; showCombo('COUNTER ' + Math.round(dmg), '#f59e0b'); Sound.counter(); this.counterT = 0; }
            }
            // "GUARD BREAKS" on the results card means breaks the PLAYER caused
            if (r.result === 'guardbreak' && this === Game.player) Game.stats.guardBreaks++;
            if (r.result === 'blocked') { this.startRecoil(a); break; }
          }
        }
        // cancel the recovery into the next cut of the chain
        if (this.buffer && t >= a.wind + a.cut * 0.6) {
          const next = this.buffer; this.buffer = null;
          if (this.startAttack(next)) break;
        }
        if (t >= a.end) { this.state = 'idle'; this.atk = null; this.buffer = null; if (opp.dead) this.vx *= 0.2; }
        break;
      }
      case 'recoil':
        if (this.stateT > this.recoilT) this.state = 'idle';
        break;
      case 'hit':
        if (this.stateT > Math.max(0.2, this.staggerT * 0.5) && this.onGround) this.state = 'idle';
        break;
      case 'stagger':
        if (this.stateT > 0.55) this.state = 'idle';
        break;
      case 'dodge':
        if (this.stateT > 0.34) { this.state = 'idle'; this.vx *= 0.3; }
        break;
      case 'draw':
        if (this.stateT > 0.9) { this.state = 'idle'; this.stateT = 0; }
        break;
      case 'victory':
        if (this.stateT > 2.2) { this.state = 'idle'; this.stateT = 0; }
        break;
      case 'knockdown':
        this.knockdownT -= dt;
        this.running = false;
        if (this.ragdoll && this.ragdoll.active) Physics.stepRagdoll(this, dt);
        if (this.knockdownT <= 0 && !this.dead) {
          this.getupFromRot = this.koRot;
          this.state = 'getup'; this.stateT = 0; this.vx = 0;
          if (this.ragdoll) this.ragdoll.active = false;
        }
        break;
      case 'getup': {
        this.running = false;
        const q = clamp(this.stateT / 0.72, 0, 1);
        const startRot = this.getupFromRot !== undefined ? this.getupFromRot : (Math.PI / 2 - 0.08);
        this.koRot = lerp(startRot, 0, q * q * (3 - 2 * q));
        if (this.stateT >= 0.72) {
          this.koRot = 0; this.balance = 75; this.state = 'idle'; this.stateT = 0;
          this.invulnT = 0.22; // brief get-up grace window
        }
        break;
      }
      case 'ko': {
        if (this.ragdoll && this.ragdoll.active) {
          Physics.stepRagdoll(this, dt);
        } else {
          const f = this.sp.fall, floor = Math.PI / 2 - 0.08;
          f.v += (1 + 9 * Math.sin(this.koRot)) * dt;
          this.koRot += f.v * dt;
          if (this.koRot >= floor) { this.koRot = floor; f.v = f.v > 1.2 ? -f.v * 0.22 : 0; }
        }
        break;
      }
    }

    // continuous sprint stamina drain & passive balance recovery
    if (this.running && this.state === 'walk' && Math.abs(this.mv) > 3.8) {
      this.stamina = Math.max(0, this.stamina - 14 * dt);
      if (this.stamina < 8) this.running = false;
    }
    if (!this.dead && (this.state === 'idle' || this.state === 'crouch' || this.state === 'walk')) {
      const balRegen = this.state === 'crouch' ? 28 : (this.state === 'idle' ? 22 : 14);
      this.balance = clamp((this.balance === undefined ? 100 : this.balance) + balRegen * dt, 0, 100);
    }

    this.kunaiCd = Math.max(0, (this.kunaiCd || 0) - dt);
    const groundInfo = Physics.sampleGround(this.x, 0);

    // Gravity / jump (respects terrain elevation & slope)
    if (!this.onGround || this.y > groundInfo.y) {
      this.vy -= Physics.GRAVITY * dt; this.y += this.vy * dt;
      if (this.y <= groundInfo.y) {
        this.sp.lean.v += Math.min(2.5, -this.vy * 0.3); this.sp.cloth.v += 3;
        this.y = groundInfo.y; this.vy = 0; this.onGround = true; this.landT = 0.22;
        for (let i = 0; i < 10; i++) {
          spawnP(this.x + rand(-0.18, 0.18), groundInfo.y + 0.03, rand(-0.16, 0.16),
            rand(-0.9, 0.9), rand(0.15, 0.8), rand(-0.5, 0.5), 0.45, 0.42, 0.36, 0.28, false);
        }
        Sound.footstep(true, groundInfo.surface);
        if (this.state === 'jump') this.state = 'idle';
      }
    } else {
      this.y = groundInfo.y;
    }
    if ((this.state === 'walk' || this.state === 'idle') && this.onGround) {
      const accel = this.vx ? 14 * groundInfo.mat.friction : 22 * groundInfo.mat.friction;
      const tired = (this !== Game.player && this.stamina < 30) ? 0.72 + 0.28 * this.stamina / 30 : 1;
      this.mv += (this.vx * tired - this.mv) * Math.min(1, dt * accel);
      // subtle uphill/downhill slope force along the outer raised mound
      if (Math.abs(groundInfo.slope) > 0.005) this.mv -= groundInfo.slope * 4.5 * dt;
    } else this.mv = this.vx;
    this.x += this.mv * dt;
    if (this.x > 8.5) {
      this.x = 8.5;
      if (this.vx > 1.8) { this.vx = -this.vx * 0.28; this.sp.lean.v += 1.6; spawnDust(8.35, 5, 0.8); }
    } else if (this.x < -8.5) {
      this.x = -8.5;
      if (this.vx < -1.8) { this.vx = -this.vx * 0.28; this.sp.lean.v += 1.6; spawnDust(-8.35, 5, 0.8); }
    }
    // shatter wooden barrels on heavy swings, lunges, or knockbacks
    if (this.state === 'attack' || Math.abs(this.mv) > 3.6) {
      Breakables.testImpact(this.x + this.facing * 0.45, this.y + 0.7, 0.42, this.facing);
    }
    // ---- gait ----
    // The stride phase advances with the distance actually covered, and the leg
    // swing amplitude is fixed. That combination is what keeps the planted foot
    // stationary on the ground instead of skating: at 3.4 m/s the phase rate is
    // v / (legLength * amplitude) rad/s, so one step always covers one step.
    if (this.state === 'walk') {
      const speed = Math.abs(this.mv);
      if (speed > 0.05) {
        // backing away runs the cycle in reverse, otherwise the feet moonwalk
        const omega = gaitOmega(speed) * (this.mv * this.facing < 0 ? -1 : 1);
        const wasPhase = this.gaitPhase;
        this.gaitPhase = (this.gaitPhase + omega * dt + Math.PI * 2) % (Math.PI * 2);
        this.walkT = this.gaitPhase;
        // one footfall per half stride, locked to the phase that plants the foot
        if (Math.floor(wasPhase / Math.PI) !== Math.floor(this.gaitPhase / Math.PI) && this.onGround) {
          Sound.footstep(false, groundInfo.surface);
        }
      } else {
        // settle to a neutral stance when standing still
        const u = (this.gaitPhase / (Math.PI * 2)) % 1;
        const nearest = u < 0.5 ? 0 : Math.PI * 2;
        this.gaitPhase += (nearest - this.gaitPhase) * Math.min(1, dt * 9);
      }
      this.stepPhase = this.gaitPhase;
    }
    if (this.state === 'hit' || this.state === 'ko' || this.state === 'block' ||
        this.state === 'stagger' || this.state === 'dodge' || this.state === 'recoil') {
      // wet gravel in heavy rain lets hard knockbacks and stops slide slightly farther
      const slipK = (typeof Weather !== 'undefined' && Weather.rain > 0.3) ? lerp(8, 5.4, Weather.rain) : 8;
      this.vx -= this.vx * Math.min(1, slipK * dt);
    }
    if (this.onGround && Math.abs(this.mv) > 4.2 && Math.random() < 0.35) {
      spawnDust(this.x - Math.sign(this.mv) * 0.14, 1, 0.55);
    }
    if (Math.abs(this.vx) < 0.05 && this.state !== 'walk' && this.state !== 'attack') this.vx = 0;
    if (this.state !== 'attack') this.sampleBlade();

    // Cold exhaled breath wisps at night or in rain (more frequent when tired)
    this.breathT = (this.breathT || 0) - dt;
    if (!this.dead && this.rig && (arena === 'night' || (typeof Weather !== 'undefined' && Weather.rain > 0.35)) && this.breathT <= 0) {
      this.breathT = this.stamina < 35 ? rand(0.55, 0.9) : rand(1.4, 2.3);
      spawnP(this.x + this.facing * 0.14, this.y + (this.state === 'crouch' ? 1.24 : 1.56), 0,
        this.facing * rand(0.22, 0.45), rand(0.28, 0.55), rand(-0.08, 0.08),
        rand(0.65, 1.0), 0.85, 0.90, 0.96, false);
    }

    // Blood drips when badly wounded
    this.dripT -= dt;
    if (bloodOn && !this.dead && this.hp < 55 && this.dripT <= 0) {
      this.dripT = rand(0.25, 0.6);
      const wp = new THREE.Vector3(); this.woundPos(wp);
      spawnP(wp.x, wp.y - 0.1, wp.z, rand(-0.2, 0.2), rand(-0.6, -0.2), rand(-0.2, 0.2), 0.8, 0.5, 0.05, 0.04, true);
    }
    this.syncRig();
    /* The swept hitbox and the tip-speed gate both need LAST frame's tip. This
       copy used to happen only once (while tipInit was false), so prevTip stayed
       at the spawn point: every sweep segment stretched back to where the fighter
       started, and tip speed read as "teleported across the arena" (clamped to
       26 m/s), which switched the speed-gated cutting off entirely. */
    if (this.tipInit) this.prevTip.copy(this.curTip);
  }
  jump() {
    if (this.canAct() && this.onGround && this.state !== 'block') {
      this.vy = 7.2; this.onGround = false; this.state = 'jump'; Sound.jump();
      return true;
    }
    return false;
  }
}

/* ================= AI =================
   The ronin watches: it reads the height of your last cut, how often you swing
   and what you leave open, then answers with the counter it thinks will land.
   Every answer goes through a reaction delay, so it can be beaten. */
const DIFFS = {
  easy:   { react: 0.55, aggro: 0.46, blockChance: 0.22, parryChance: 0.02, dodgeChance: 0.06,
            punishChance: 0.18, spacing: 1.48, mistake: 0.55, name: 'RONIN' },
  normal: { react: 0.30, aggro: 0.56, blockChance: 0.55, parryChance: 0.16, dodgeChance: 0.20,
            punishChance: 0.55, spacing: 1.18, mistake: 0.15, name: 'RONIN' },
  hard:   { react: 0.16, aggro: 0.58, blockChance: 0.80, parryChance: 0.34, dodgeChance: 0.36,
            punishChance: 0.90, spacing: 1.06, mistake: 0.03, name: 'SHOGUN' }
};
class AI {
  constructor(fighter, diff) {
    this.f = fighter; this.diff = diff || 'normal';
    this.d = Object.assign({}, DIFFS[this.diff]);   // per-instance, tuning never leaks
    this.think = 0; this.plan = 'approach';
    this.seenAtk = null; this.reactT = 0; this.punishT = 0; this.blockT = 0;
    this.guard = 'high'; this.defendPlan = null;
    this.heights = { high: 0, mid: 0, low: 0 };   // what the player actually throws
    this.oppAttackCount = 0; this.aggroT = 0;
    this.stats = { attacks: 0, blocks: 0, parries: 0, dodges: 0, punishes: 0 };
    this.dummy = false;          // training mode: no attacks, no guard
  }
  /* stance held while waiting: reads the player's habits, not the future */
  guardStance() {
    return this.heights.low > this.heights.high ? 'low' : 'high';
  }
  /* guard height chosen against a cut that has already started — the AI has to
     read it, so weak opponents guess wrong far more often */
  guardFor(atk) {
    const h = atk && atk.height ? atk.height : 'mid';
    if (Math.random() < this.d.mistake * 1.8) return this.guardStance() === 'low' ? 'high' : 'low';
    if (h === 'high') return 'high';
    if (h === 'low') return 'low';
    return this.guardStance();
  }
  pickDefence(oppAtk, dist) {
    const d = this.d, f = this.f;
    if (f.stamina < 22) return Math.random() < 0.6 ? 'retreat' : null;
    const h = oppAtk && oppAtk.height ? oppAtk.height : 'mid';
    const guardRight = (h === 'mid') || (h === 'high' ? this.guardFor(oppAtk) === 'high' : this.guardFor(oppAtk) === 'low');
    const heavy = oppAtk && oppAtk.guardBreak;
    // a guard that does not match gets you hit, so dodge instead
    if (!guardRight && Math.random() < d.dodgeChance + 0.3) return 'dodge';
    if (heavy && Math.random() < d.dodgeChance + 0.15) return 'dodge';
    // weighted choice so each difficulty really has its own character
    // the same cut over and over gets read (Ronin on easy never learns)
    const learn = this.diff === 'easy' ? 0 : clamp(((this.repeats || 0) - 2) * 0.1, 0, 0.25);
    const pParry = d.parryChance * (1 + learn * 2);
    const pDodge = d.dodgeChance * (heavy ? 1.4 : 1);
    const pBlock = (d.blockChance + learn) * (guardRight ? 1 : 0.2);
    // Normalise: the raw weights sum to 1.5 on Hard, which made the "froze up"
    // branch dead code and silently cut blocking to 30% instead of 80%.
    const total = pParry + pDodge + pBlock;
    const scale = total > 1 ? 1 / total : 1;
    const roll = Math.random();
    if (roll > total * scale) return Math.random() < 0.45 ? 'retreat' : null;   // froze up
    if (roll < pParry * scale) return 'parry';
    if (roll < (pParry + pDodge) * scale) return 'dodge';
    return 'block';
  }
  chooseAttack(dist) {
    const f = this.f, d = this.d;
    const p = Game.player;
    const tired = p && p.stamina < 30;
    const guarding = p && p.blocking;
    const r = Math.random();
    if (guarding && dist < 1.38 && f.stamina > 18 && r < 0.36) return 'kick';    // break turtling guards
    if (dist < 1.0 && f.stamina > 12 && r < 0.14) return 'pommel';              // quick close-range stun
    if (tired && f.stamina > 26 && r < 0.45) return 'heavy';                    // punish stamina
    if (dist < 1.05 && r < 0.22) return 'low';                                  // sweep up close
    if (dist > 1.15 && dist < 1.6 && r < 0.3 && f.stamina > 20) return 'overhead';
    if (r < 0.16 && f.stamina > 28) return 'heavy';
    return 'light';
  }
  update(dt, opp) {
    const f = this.f, d = this.d;
    if (f.dead || !Game.fighting) { f.setBlock(false); f.vx = 0; return; }
    if (f.state === 'knockdown' || f.state === 'getup') { f.setBlock(false); this.defendPlan = null; return; }
    if (this.dummy || Game.training) {          // training dummy: holds ground, no guard
      f.setBlock(false); f.vx = 0;
      if (f.state === 'walk') f.state = 'idle';
      return;
    }
    const dist = Math.abs(opp.x - f.x);
    const oppAtk = (opp.state === 'attack') ? opp.atk : null;

    /* ---- observe ---- */
    if (oppAtk && oppAtk !== this.seenAtk) {
      this.seenAtk = oppAtk;
      this.heights[oppAtk.height || 'mid'] += 1;
      this.oppAttackCount++; this.aggroT = 1.6;
      this.repeats = oppAtk.key === this.lastKey ? (this.repeats || 1) + 1 : 1;
      this.lastKey = oppAtk.key;
      this.reactT = d.react * rand(0.7, 1.35);          // never instant
      this.defendPlan = Math.random() < d.mistake ? null : this.pickDefence(oppAtk, dist);
    }
    if (!oppAtk && this.seenAtk) {                        // swing ended: recovery
      // how long the opponent is still stuck in recovery, from the swing's own
      // data (this used to test `opp.stateT` for truthiness, which is always
      // true mid-fight, so every difficulty punished for exactly 0.55 s)
      const rec = this.seenAtk.rec || 0.16;
      this.seenAtk = null;
      this.punishT = Math.max(0.4, rec * 1.5);
    }
    this.reactT = Math.max(0, this.reactT - dt);
    this.punishT = Math.max(0, this.punishT - dt);
    this.blockT = Math.max(0, this.blockT - dt);
    this.aggroT = Math.max(0, this.aggroT - dt);
    this.think -= dt;

    /* ---- answer the swing ---- */
    if (this.defendPlan && this.reactT <= 0 && dist < 2.2) {
      const plan = this.defendPlan; this.defendPlan = null;
      if (plan === 'parry') { f.setBlock(true, this.guardFor(oppAtk), true); this.blockT = 0.14; }   // counted when it actually parries
      else if (plan === 'block') { f.setBlock(true, this.guardFor(oppAtk)); this.blockT = 0.42; this.stats.blocks++; }
      else if (plan === 'dodge') {
        if (oppAtk && oppAtk.height === 'high' && this.diff !== 'easy' && Math.random() < 0.35 && f.setCrouch(true)) {
          this.blockT = 0.34;
          this.stats.dodges++;
        } else if (f.startDodge()) this.stats.dodges++;
      }
      else if (plan === 'retreat') { f.vx = (f.x > opp.x ? 1 : -1) * 3.2; }
    }

    /* ---- guard / crouch lifecycle: hold while committed, drop after ---- */
    if (this.blockT > 0 && (f.blocking || f.state === 'crouch')) { f.vx = 0; return; }
    if (f.blocking && this.blockT <= 0) f.setBlock(false);
    if (f.state === 'crouch' && this.blockT <= 0) f.setCrouch(false);

    /* ---- decide ---- */
    // never start a swing while a threat still needs an answer
    const answering = (this.defendPlan !== null) || (oppAtk && this.reactT > 0 && dist < 1.9);
    if (this.think <= 0 && !answering) {
      this.think = d.react * rand(0.9, 1.7) + 0.05;
      const punish = this.punishT > 0 && dist < 1.5;
      const spam = this.oppAttackCount > 4 && this.aggroT > 0;   // player mashing
      if (punish && Math.random() < d.punishChance) this.plan = 'punish';
      else if (f.balance < 28) this.plan = dist > 1.3 ? 'spacing' : 'retreat';
      else if (f.stamina < 20) this.plan = dist > 1.1 ? 'spacing' : 'retreat';
      else if (dist > 3.8 && this.diff !== 'easy' && f.stamina > 24 && Math.random() < (this.diff === 'hard' ? 0.28 : 0.16) && Projectiles.spawnKunai(f)) {
        this.plan = 'spacing';
      }
      else if (dist > d.spacing + 0.6) this.plan = (Math.random() < 0.32 && f.dashCd <= 0 && f.stamina > 34) ? 'dash' : 'approach';
      else if (dist < 0.78) this.plan = Math.random() < 0.55 ? 'attack' : 'spacing';
      else this.plan = Math.random() < (spam ? d.aggro * 0.5 : d.aggro) ? 'attack' : (Math.random() < 0.5 ? 'spacing' : 'approach');
    }

    /* ---- act ---- */
    const canAttack = f.canAct() && f.attackCd <= 0 && !answering;
    if (this.plan === 'punish') {
      if (dist < 1.5 && canAttack && f.stamina > 16) {
        const kind = (f.stamina > 26 && Math.random() < 0.6) ? 'heavy' : 'light';
        if (f.startAttack(kind)) { this.stats.attacks++; this.stats.punishes++; this.plan = 'spacing'; }
      } else if (dist >= 1.5) { f.vx = (opp.x > f.x ? 1 : -1) * 3.4; }
    } else if (this.plan === 'attack') {
      if (dist < 1.4 && canAttack) {
        if (f.startAttack(this.chooseAttack(dist))) { this.stats.attacks++; this.plan = 'spacing'; }
      } else if (dist < 2.0) f.vx = (opp.x > f.x ? 1 : -1) * 2.6;
      else this.plan = 'approach';
    } else if (this.plan === 'dash') {
      if (dist > 1.3 && dist < 5.5 && f.dashCd <= 0) { f.startDash(); this.stats.attacks++; this.plan = 'spacing'; }
      else this.plan = 'approach';
    } else if (this.plan === 'approach') {
      const dir = opp.x > f.x ? 1 : -1;
      f.vx = dir * (dist > d.spacing ? 3.2 : 1.5);
      if (dist < d.spacing + 0.15) this.plan = 'spacing';
    } else if (this.plan === 'retreat') {
      f.vx = (f.x > opp.x ? 1 : -1) * 2.6;
      if (dist > 2.6) this.plan = 'approach';
    } else { /* spacing: hold the distance behind a guard, look for an opening */
      const dir = opp.x > f.x ? 1 : -1;
      const err = dist - d.spacing;
      if (dist < 1.75 && this.punishT <= 0 && f.state !== 'block' && f.stamina > 14) { f.setBlock(true, this.guardStance()); this.blockT = 0.2; }
      else f.vx = Math.abs(err) > 0.25 ? dir * clamp(err * 3, -2.6, 2.6) : 0;
      if (f.blocking) f.vx = 0;
    }
    if (f.state === 'idle' && Math.abs(f.vx) > 0.05) f.state = 'walk';
    else if (f.state === 'walk' && Math.abs(f.vx) <= 0.05) f.state = 'idle';
  }
}

/* ================= Game state ================= */
const Game = {
  time: 0, mode: 'menu', fighting: false,
  player: null, enemy: null, ai: null, diff: 'normal',
  survival: false, streak: 0,
  pWins: 0, eWins: 0, round: 1, timer: 60, timerAcc: 0,
  shakeMag: 0, hitstopT: 0, timeScale: 1, fovKick: 0,
  stats: { hits: 0, parries: 0, counters: 0, guardBreaks: 0, maxCombo: 0 },
  shake(m) {
    if (!Settings.shake) return;
    this.shakeMag = Math.max(this.shakeMag, m);
    if (m >= 0.08) this.fovKick = Math.max(this.fovKick, Math.min(4.2, m * 24));
  },
  training: false,
  hitstop(t) { this.hitstopT = Math.max(this.hitstopT, t); }
};
/* Armoury live preview: pull the camera in close on the player fighter and
   rotate him slowly (turntable) while the panel is open, so the equipped
   katana/outfit can be seen from every side. `blend` eases 0→1 on open and
   back on close so the camera never pops. */
const ArmouryPreview = {
  active: false, blend: 0, spin: 0,
  pos: new THREE.Vector3(), look: new THREE.Vector3(),
  homePos: new THREE.Vector3(), homeLook: new THREE.Vector3()
};
if (webglOK) {
  buildWorld(); initParticles(); initPetals(); initEmbers(); Weather.init(); Breakables.init(); Crowd.init(); refreshEnvironment();
  Ambience.init();
  bootAssets();
  Game.player = new Fighter(-2.2, 1, { skin: 0xe8b48c, kimono: 0x233149, hakama: 0x1a2233,
  obi: 0xb08d3f, hair: 0x14100e, ring: 0x22d3ee }, 'YOU');
  Game.enemy = new Fighter(2.2, -1, { skin: 0xd9a273, kimono: 0x5a1219, hakama: 0x2b1216,
  obi: 0x8f7a4a, hair: 0x100c0a, ring: 0xf43f5e, armor: 0x1e1416, crest: true }, 'RONIN');
  Game.ai = new AI(Game.enemy, 'normal');
  linearizeColors(scene);
  resizeRenderer();
}
Loader.setTarget(0.52);   // world, rigs and environment are built

/* ================= Beginner tutorial =================
   Runs on the practice dummy: move, attack, block, parry, heavy. The dummy only
   swings during the two defence steps, with a slow cut that is easy to read. */
ATTACKS.coach = Object.assign({}, ATTACKS.light1, { key: 'coach', wind: 0.5, cost: 0, chain: null });
ATTACKS.coach.end = ATTACKS.coach.wind + ATTACKS.coach.cut + ATTACKS.coach.rec;
ATTACKS.coach.hit = [ATTACKS.coach.wind * 0.8, ATTACKS.coach.end];   // nothing connects during the long wind-up
const Tutorial = {
  active: false, i: 0, count: 0, timer: 0, lastX: 0, cued: false,
  steps: [
    { id: 'move', need: 2.5, title: 'Move', text: () => 'Walk left and right with A and D.' },
    { id: 'attack', need: 3, title: 'Attack', text: () => (isSimple() ? 'Walk up to the dummy and left click (or J).' : 'Walk up to the dummy and press J.') },
    { id: 'block', need: 2, title: 'Block', text: () => 'Stay close. Hold right click (or K) to stop the cut.' },
    { id: 'parry', need: 1, title: 'Parry', text: () => 'Let go, then press right click (or K) when you see NOW.' },
    { id: 'heavy', need: 2, title: 'Heavy attack', text: () => (isSimple() ? 'Shift + click (or U). Heavy cuts break guards.' : 'Press U. Heavy cuts break guards.') }
  ],
  step() { return (this.active && this.steps[this.i]) || null; },
  start() {
    pickMode(true);
    startMatch();
    if (Game.mode === 'menu') return;            // the desktop-only gate refused
    this.active = true; this.i = 0; this.count = 0; this.timer = 1.5; this.cued = false;
    this.lastX = Game.player.x;
    $('tutorial').classList.remove('hidden');
    this.paint();
  },
  stop() {
    if (!this.active) return;
    this.active = false;
    $('tutorial').classList.add('hidden');
    pickMode(false);
  },
  paint(cue) {
    const st = this.step();
    $('tutorialTitle').textContent = st ? 'Step ' + (this.i + 1) + ' of ' + this.steps.length + ' · ' + st.title : 'Tutorial complete';
    $('tutorialText').textContent = st ? st.text() : 'You are ready. Exit with ✕, or keep practising here.';
    $('tutorialCount').textContent = cue || (st && st.id !== 'move' ? this.count + ' / ' + st.need : '');
  },
  progress(n) {
    const st = this.step(); if (!st) return;
    this.count += n;
    if (this.count >= st.need) {
      this.i++; this.count = 0; this.timer = 1.5; this.cued = false;
      showCombo('WELL DONE!', '#fbbf24');
    }
    this.paint();
  },
  /* called with the outcome of every blow that reaches a fighter */
  hit(victim, result, atk) {
    const st = this.step(); if (!st) return;
    if (victim === Game.player) {
      if (st.id === 'block' && (result === 'blocked' || result === 'parry')) this.progress(1);
      else if (st.id === 'parry' && result === 'parry') this.progress(1);
    } else if (result === 'hit') {
      if (st.id === 'attack') this.progress(1);
      else if (st.id === 'heavy' && atk && atk.key === 'heavy') this.progress(1);
    }
  },
  update(dt) {
    if (!this.active || Game.mode !== 'fight') return;
    const p = Game.player, e = Game.enemy, st = this.step();
    // nobody can lose or run dry while learning
    p.hp = e.hp = 100; p.stamina = e.stamina = 100;
    if (!st) return;
    if (st.id === 'move') {
      const d = Math.abs(p.x - this.lastX); this.lastX = p.x;
      if (d > 0) { this.count += d; if (this.count >= st.need) this.progress(0); }
      return;
    }
    if (st.id !== 'block' && st.id !== 'parry') return;
    if (e.state === 'attack') {
      if (st.id === 'parry' && !this.cued && e.stateT >= 0.2) { this.cued = true; this.paint('NOW!'); }
      return;
    }
    if (Math.abs(p.x - e.x) > 1.15) {
      if (e.canAct()) { e.vx = e.facing * 1.8; e.state = 'walk'; }
      this.timer = 1.2;
      return;
    }
    if (e.state === 'walk') { e.vx = 0; e.state = 'idle'; }
    this.timer -= dt;
    if (this.timer <= 0 && e.queueAttack('coach')) {
      this.timer = 2.2; this.cued = false;
      this.paint();
    }
  }
};

/* ================= Input ================= */
/* Two layouts: 'simple' (WASD + mouse) and 'classic' (the original keys).
   J / U / K / L keep working in both. */
const SPRINT_AFTER = 1.0;      // simple: seconds of holding a direction before sprinting
const POMMEL_RANGE = 0.85;     // simple: this close, the kick button strikes with the pommel
let moveHeld = 0, moveDir = 0;
const isSimple = () => Settings.controls !== 'classic';
function kickKind() {
  const p = Game.player, e = Game.enemy;
  return isSimple() && p && e && Math.abs(e.x - p.x) < POMMEL_RANGE ? 'pommel' : 'kick';
}
/* one list drives the pause menu, the home card, the full guide and the bottom hint */
function controlList() {
  const s = isSimple();
  return [
    ['Move / jump / crouch', 'A D / W / S'],
    ['Attack', s ? 'Left click or J' : 'J, F or left click'],
    ['Heavy attack', s ? 'Shift + click or U' : 'U'],
    ['Overhead / low sweep', 'W + J / S + J'],
    ['Block (tap to parry)', 'Right click or K'],
    ['Dodge', 'Space'],
    ['Dash', 'Double-tap A or D'],
    ['Sprint', s ? 'Keep holding A or D' : 'Shift'],
    ['Kick', s ? 'F (pommel up close)' : 'E'],
    ['Pommel / feint', s ? null : 'R / C'],
    ['Throw kunai', s ? 'E' : 'T'],
    ['Slow motion', 'Q']
  ].filter(r => r[1]);
}
function renderControls() {
  const rows = controlList().map(([a, k]) => '<li><span>' + a + '</span><kbd>' + k + '</kbd></li>').join('');
  ['pauseControls', 'howtoKeys', 'helpKeys'].forEach(id => { const el = $(id); if (el) el.innerHTML = rows; });
  const hint = $('footerHint');
  if (hint) hint.textContent = (isSimple() ? 'Left click attack' : 'J attack') + '  ·  Right click block  ·  Space dodge  ·  P pause';
  document.querySelectorAll('#setControls button').forEach(b => b.classList.toggle('active', (b.dataset.controls === 'classic') !== isSimple()));
}
const keys = {};
const touch = { left: false, right: false, jump: false, attack: false, block: false, dash: false };
let attackQueued = false, heavyQueued = false, dashQueued = false, dodgeQueued = false, jumpQueued = false;
let dashQueueT = 0, dodgeQueueT = 0;          // stale presses expire, the way jump already did
let pendingAttack = 'light';
let jumpHold = 0;
window.addEventListener('keydown', e => {
  if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' '].includes(e.key)) e.preventDefault();
  const k = e.key.toLowerCase();
  if (e.repeat) return;
  keys[k] = true; Sound.ensure();
  if (k === 'j' || (k === 'f' && !isSimple())) {
    attackQueued = true;
    pendingAttack = (keys['w'] || keys['arrowup']) ? 'overhead' : (keys['s'] || keys['arrowdown']) ? 'low' : 'light';
  }
  if (k === 'u' || k === 'i') {
    if (keys['s'] || keys['arrowdown']) { attackQueued = true; pendingAttack = 'kick'; }
    else heavyQueued = true;
  }
  if (k === (isSimple() ? 'f' : 'e')) { attackQueued = true; pendingAttack = kickKind(); }  // guard-break kick
  if (k === 'r' && !isSimple()) { attackQueued = true; pendingAttack = 'pommel'; }     // close-range pommel strike
  if (k === 'c' && !isSimple() && Game.player) Game.player.feint();                    // cancel wind-up (feint)
  if ((k === 't' || (k === 'e' && isSimple())) && Game.mode === 'fight' && Game.player) Projectiles.spawnKunai(Game.player);
  if (k === 'l' || k === 'h') { if (keys['s'] || keys['arrowdown']) { dodgeQueued = true; dodgeQueueT = QUEUE_LIFE; } else { dashQueued = true; dashQueueT = QUEUE_LIFE; } }
  if (k === 'w' || k === 'arrowup') jumpQueued = true;
  if (k === ' ') { dodgeQueued = true; dodgeQueueT = QUEUE_LIFE; return; }   // space = dodge
  if (k === 'q') focusQueued = true;                             // Q = focus (slow motion)
  // double-tap A / D to dash that way
  if (k === 'a' || k === 'arrowleft' || k === 'd' || k === 'arrowright') {
    const dir = (k === 'a' || k === 'arrowleft') ? -1 : 1;
    const t = performance.now();
    if (tapDir === dir && t - tapAt < 260) { dashDir = dir; dashQueued = true; dashQueueT = QUEUE_LIFE; tapDir = 0; }
    else { tapDir = dir; tapAt = t; }
  }
  if (Replay.active) {
    if (k === 'escape' || k === 'enter') { e.preventDefault(); Replay.stop(); }
    else if (k === ' ') Replay.next();
    return;
  }
  if (k === 'escape') {
    if (!$('armoury').classList.contains('hidden')) { closeArmoury(); return; }
    if (typeof StoryIntro !== 'undefined' && StoryIntro.active) { StoryIntro.skip(); return; }
    if (!$('help').classList.contains('hidden')) { Sound.click(); $('help').classList.add('hidden'); return; }
    if (!$('settings').classList.contains('hidden')) { closeSettings(); return; }
    if (!$('exitConfirm').classList.contains('hidden')) {
      Sound.click(); $('exitConfirm').classList.add('hidden'); paused = false; $('btnPause').textContent = '⏸';
    } else togglePause();
    return;
  }
  if (k === 'p') togglePause();
  // Enter starts the duel from the home page (and rematches from the result screen)
  if (k === 'enter') {
    // Enter on the how-to-play card must fold it, not start a fight
    const el = document.activeElement;
    if (el && el.closest && el.closest('.howto')) return;
    if (!$('armoury').classList.contains('hidden')) return;   // Enter belongs to the armoury, not the fight button
    // ...or to whatever panel is up, or to the button the keyboard is on
    if (!$('help').classList.contains('hidden') || !$('settings').classList.contains('hidden')) return;
    if (Loader.el && !Loader.el.classList.contains('hidden')) return;
    if (el && el.tagName === 'BUTTON' && el.matches && el.matches(':focus-visible')) return;
    if (Game.mode === 'menu') startMatch();
    else if (Game.mode === 'over') startMatch();
  }
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
if (document.addEventListener) document.addEventListener('visibilitychange', () => { if (document.hidden) holdGame(); });
// a key released while another window has focus never sends keyup
window.addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
  for (const k in touch) touch[k] = false;
});

/* mouse: left click cuts, right button holds guard - the same actions as the keys */
if (renderer && renderer.domElement) {
  renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
  renderer.domElement.addEventListener('pointerdown', e => {
    Sound.ensure();
    if (e.button === 2) { keys['k'] = true; return; }
    if (e.button === 1) { jumpQueued = true; return; }
    if (e.shiftKey && isSimple()) { heavyQueued = true; return; }
    attackQueued = true; pendingAttack = 'light';
  });
  window.addEventListener('pointerup', e => { if (e.button === 2) keys['k'] = false; });
}
document.querySelectorAll('.tc-btn').forEach(btn => {
  const key = btn.dataset.key;
  const on = e => { e.preventDefault(); Sound.ensure(); touch[key] = true;
    if (key === 'attack') { attackQueued = true; pendingAttack = 'light'; }
    if (key === 'heavy') heavyQueued = true;
    if (key === 'dash') { dashQueued = true; dashQueueT = QUEUE_LIFE; }
    if (key === 'jump') jumpQueued = true;
    if (key === 'focus') focusQueued = true; };
  const off = e => { e.preventDefault(); touch[key] = false; };
  btn.addEventListener('pointerdown', on); btn.addEventListener('pointerup', off);
  btn.addEventListener('pointerleave', off); btn.addEventListener('pointercancel', off);
});
function readPlayerInput() {
  const p = Game.player; if (!p) return;
  // Buffered presses expire here, BEFORE the "cannot act" early-out - otherwise
  // a dash/dodge pressed while staggered waited in the queue indefinitely and
  // fired the moment the fighter could act again.
  if (dashQueued) { dashQueueT -= 1 / 60; if (dashQueueT <= 0) dashQueued = false; }
  if (dodgeQueued) { dodgeQueueT -= 1 / 60; if (dodgeQueueT <= 0) dodgeQueued = false; }
  if (Game.mode !== 'fight' || p.dead) {
    attackQueued = heavyQueued = jumpQueued = dashQueued = dodgeQueued = focusQueued = false;
    pendingAttack = 'light'; dashDir = 0;
    p.vx = 0; p.setBlock(false); return;
  }
  const left = keys['a'] || keys['arrowleft'] || touch.left;
  const right = keys['d'] || keys['arrowright'] || touch.right;
  const block = keys['k'] || keys['g'] || touch.block;
  const down = keys['s'] || keys['arrowdown'] || touch.low;
  const dir = left && !right ? -1 : right && !left ? 1 : 0;
  moveHeld = dir && dir === moveDir && !block && p.canAct() ? moveHeld + 1 / 60 : 0;
  moveDir = dir;
  const sprint = (isSimple() ? moveHeld >= SPRINT_AFTER : !!keys['shift']) && p.stamina > 12;
  const fatigueMul = p.stamina < 30 ? (0.72 + 0.28 * (p.stamina / 30)) : 1;
  const speed = (sprint ? 5.1 : 3.4) * fatigueMul;
  p.running = p.canAct() && !p.blocking && p.onGround && sprint && ((left && !right) || (right && !left));
  if (p.canAct() && !p.blocking) {
    if (left && !right) { p.vx = -speed; p.state = p.onGround ? 'walk' : p.state; }
    else if (right && !left) { p.vx = speed; p.state = p.onGround ? 'walk' : p.state; }
    else if (down && p.onGround) { p.vx = 0; p.running = false; p.setCrouch(true); }
    else {
      p.vx = 0; p.running = false;
      if (p.state === 'walk') p.state = 'idle';
      else if (p.state === 'crouch') p.setCrouch(false);
    }
  } else if (p.blocking) { p.vx = 0; p.running = false; }
  p.setBlock(!!block, down ? 'low' : 'high');
  if (jumpQueued) {
    if (p.jump()) { jumpQueued = false; jumpHold = 0; }
    else { jumpHold += 1 / 60; if (jumpHold > 0.16) { jumpQueued = false; jumpHold = 0; } }  // stale presses expire
  } else jumpHold = 0;
  if (attackQueued) { p.queueAttack(pendingAttack); attackQueued = false; pendingAttack = 'light'; }
  if (heavyQueued) { p.queueAttack('heavy'); heavyQueued = false; }
  if (dodgeQueued) { if (p.startDodge()) dodgeQueued = false; }
  if (dashQueued) {
    // double-tapping left/right dashes that way; otherwise dash toward the opponent
    const dir = dashDir || p.facing;
    dashDir = 0;
    if (p.startDash(dir)) dashQueued = false;
  }
}

/* ================= Flow ================= */
const hud = $('hud'), menu = $('menu'), help = $('help'), over = $('gameover'),
      announceEl = $('announce'), comboEl = $('combo'), vignette = $('bloodVignette'),
      impactFlash = $('impactFlash');
let announceTimer = null, comboTimer = null, paused = false;
let focusQueued = false, focusT = 0, focusCd = 0, tapDir = 0, tapAt = 0, dashDir = 0;
const QUEUE_LIFE = 0.18;          // how long a dash/dodge press stays buffered
const FOCUS = { dur: 2.4, cd: 11, scale: 0.42, cost: 28 };

/* FOCUS: the world slows, you do not. Costs stamina, has a cooldown, shown in the HUD. */
function updateFocus(realDt) {
  focusCd = Math.max(0, focusCd - realDt);
  if (focusQueued) {
    focusQueued = false;
    const p = Game.player;
    const ok = p && !p.dead && Game.mode === 'fight' && focusCd <= 0 && focusT <= 0 && p.stamina >= FOCUS.cost;
    if (ok) {
      focusT = FOCUS.dur; focusCd = FOCUS.cd; p.stamina -= FOCUS.cost;
      Sound.counter(); announce('FOCUS', 'focus', 700); Game.stats.focus = (Game.stats.focus || 0) + 1;
    } else Sound.fail();
  }
  if (focusT > 0) focusT = Math.max(0, focusT - realDt);
  // the finishing-blow slow motion owns the clock while it runs; focus fills in around it
  if (focusT > 0) { if (!cinematic) Game.timeScale = FOCUS.scale; }
  else if (!cinematic && Game.timeScale !== 1) Game.timeScale = 1;
  const fill = $('focusFill');
  if (fill) {
    fill.style.width = (focusT > 0 ? (focusT / FOCUS.dur) * 100 : (1 - focusCd / FOCUS.cd) * 100) + '%';
    fill.className = 'fill' + (focusT > 0 ? ' active' : focusCd <= 0 ? ' ready' : '');
  }
}

/* ---- floating damage numbers: world position -> screen ---- */
let dmgLayer = null;
function floatDamage(worldX, worldY, amount, kind) {
  if (!webglOK || !camera) return;
  if (!dmgLayer) dmgLayer = document.getElementById('dmgLayer');
  if (!dmgLayer || typeof dmgLayer.appendChild !== 'function') return;
  const v = _sv.a.set(worldX, worldY, 0).project(camera);
  if (v.z > 1) return;
  const el = document.createElement('div');
  el.className = 'dmg' + (kind ? ' ' + kind : '');
  el.textContent = (kind === 'block' ? '-' : '') + Math.round(amount);
  el.style.left = ((v.x * 0.5 + 0.5) * 100) + '%';
  el.style.top = ((-v.y * 0.5 + 0.5) * 100) + '%';
  dmgLayer.appendChild(el);
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 900);
}

/* combo rank: the longer the chain, the higher the letter */
function comboRank(n) {
  return n >= 5 ? 'S' : n >= 4 ? 'A' : n >= 3 ? 'B' : n >= 2 ? 'C' : 'D';
}
function announce(text, cls, ms) {
  announceEl.textContent = text; announceEl.className = 'announce' + (cls ? ' ' + cls : '');
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => announceEl.classList.add('hidden'), ms || 1100);
}
function showCombo(text, color) {
  comboEl.textContent = text; comboEl.style.color = color || '#fbbf24'; comboEl.classList.remove('hidden');
  clearTimeout(comboTimer); comboTimer = setTimeout(() => comboEl.classList.add('hidden'), 900);
}
function updateWins() {
  $('pWins').textContent = '●'.repeat(Game.pWins) + '○'.repeat(Math.max(0, 2 - Game.pWins));
  $('eWins').textContent = '○'.repeat(Math.max(0, 2 - Game.eWins)) + '●'.repeat(Game.eWins);
}
function startMatch() {
  if (MobileGate.up) return;          // the card is a wall, not a suggestion
  Tutorial.stop();
  Sound.ensure(); Sound.click();
  clearTimeout(roundFightT); clearTimeout(roundNextT);   // no stale round from the last match
  // leave no trace of the last match's finishing-blow slow motion: it used to
  // survive exitToHome() and run the first 3.5 s of the NEW match at 35% speed
  cinematic = null; Game.timeScale = 1; Game.hitstopT = 0;
  if (typeof ArmouryPreview !== 'undefined') {
    ArmouryPreview.active = false; ArmouryPreview.blend = 0;
    $('armoury').classList.add('hidden');
    const fh = $('footerHint'); if (fh) fh.classList.remove('hidden');
  }
  if (!DIFFS[Game.diff]) Game.diff = 'normal';        // never build an AI from a missing preset
  Game.pWins = 0; Game.eWins = 0; Game.round = 1;
  Game.stats = { hits: 0, parries: 0, counters: 0, guardBreaks: 0, maxCombo: 0, focus: 0 };
  Replay.stop(); Game.streak = 0;
  Game.ai = new AI(Game.enemy, Game.diff);
  $('enemyName').textContent = DIFFS[Game.diff].name;
  applyLoadout();
  clearSplat();
  menu.classList.add('hidden'); over.classList.add('hidden'); hud.classList.remove('hidden');
  $('btnExit').classList.remove('hidden');
  Sound.ensure(); Sound.startAmbience(); Sound.startMusic();
  Game.ai.dummy = !!Game.training;
  updateWins(); startRound();
}
let roundFightT = 0, roundNextT = 0;      // so leaving the match can cancel them
function startRound() {
  Game.player.reset(-2.2, 1); Game.enemy.reset(2.2, -1);
  attackQueued = heavyQueued = jumpQueued = dashQueued = dodgeQueued = focusQueued = false;
  Breakables.reset(); Projectiles.reset(); Replay.clear();
  // iaido draw on the "ROUND N" beat, so the blades are out exactly as FIGHT! lands
  Game.player.startDraw(); Game.enemy.startDraw();
  focusT = 0; focusCd = 0; focusQueued = false; Game.timeScale = 1; cinematic = null;
  Game.timer = 60; Game.timerAcc = 0; Game.mode = 'intro'; Game.fighting = false;
  const label = (Game.survival ? 'CHALLENGER ' : 'ROUND ') + Game.round;
  $('roundLabel').textContent = label;
  announce(label, '', 1000);
  clearTimeout(roundFightT);
  roundFightT = setTimeout(() => { if (Game.mode === 'intro') { announce('FIGHT!', '', 700); Game.mode = 'fight'; Game.fighting = true; } }, 1100);
}
function endRound(winner) {
  Game.mode = 'roundEnd'; Game.fighting = false;
  const champ = winner === 'player' ? Game.player : Game.enemy;
  const loser = winner === 'player' ? Game.enemy : Game.player;
  if (champ && !champ.dead && !loser.dead) champ.startVictory();
  if (winner === 'player') Game.pWins++; else Game.eWins++;
  Crowd.cheer(winner, 1.5);
  updateWins();
  const ko = Game.player.dead || Game.enemy.dead;
  const say = () => announce(winner === 'player' ? 'ROUND WON!' : 'ROUND LOST', winner === 'player' ? '' : 'ko', 1400);
  if (ko) setTimeout(() => { if (Game.mode === 'roundEnd') say(); }, 2200); else say();
  clearTimeout(roundNextT);
  if (Game.survival && winner === 'player') {
    const had = Progress.unlocked();
    Game.streak++; Progress.recordSurvival(Game.streak);
    const fresh = Progress.unlocked().filter(n => had.indexOf(n) < 0);
    if (fresh.length) showCombo('UNLOCKED: ' + fresh.join(', '), '#fbbf24');
    roundNextT = setTimeout(() => { if (Game.mode === 'roundEnd') nextChallenger(); }, ko ? 3600 : 1900);
    return;
  }
  roundNextT = setTimeout(() => {
    if (Game.mode !== 'roundEnd') return;            // left the match meanwhile: drop it
    if (Game.survival || Game.pWins >= 2 || Game.eWins >= 2) endMatch();
    else { Game.round++; startRound(); }
  }, ko ? 3600 : 1900);
}
/* Survival: your wounds carry over (you catch your breath and recover 30), and
   the challengers get better every third kill. */
function nextChallenger() {
  const hp = Math.min(Game.player.maxHp, Math.max(0, Game.player.hp) + 30);
  const order = ['easy', 'normal', 'hard'];
  const key = order[Math.min(2, Math.max(0, order.indexOf(Game.diff)) + Math.floor(Game.streak / 3))];
  Game.ai = new AI(Game.enemy, key);
  $('enemyName').textContent = DIFFS[key].name;
  Game.pWins = 0; Game.eWins = 0; Game.round = Game.streak + 1;
  updateWins(); clearSplat(); startRound();
  Game.player.hp = hp;
}
function endMatch() {
  Game.mode = 'over';
  if (Game.training) { startRound(); return; }
  const survival = Game.survival, had = Progress.unlocked();
  const won = !survival && Game.pWins >= 2;
  if (survival) Progress.recordSurvival(Game.streak); else Progress.recordDuel(won);
  const rec = { w: Progress.load().wins, l: Progress.load().losses };
  const fresh = Progress.unlocked().filter(n => had.indexOf(n) < 0);
  $('goBadge').textContent = survival ? 'SURVIVAL' : 'MATCH RESULT';
  $('goTitle').innerHTML = survival ? Game.streak + ' DEFEATED' : (won ? 'VICTORY' : 'DEFEAT');
  $('goTitle').style.color = won ? '#22d3ee' : '#f43f5e';
  $('goSub').textContent = survival ? 'Best run: ' + Progress.load().best
    : won ? 'The ' + DIFFS[Game.diff].name + ' bows to your blade.' : 'Your blade rests... for now. Train and return!';
  $('goUnlock').textContent = fresh.length ? '🔓 Unlocked: ' + fresh.join(', ') + ' — see the Armoury' : '';
  $('btnReplay').classList.toggle('hidden', !Replay.ready());
  $('btnRematch').innerHTML = survival ? '⚔️ &nbsp;TRY AGAIN' : '⚔️ &nbsp;REMATCH';
  syncUnlockUI();
  $('goStats').innerHTML =
    `<div><b>${Game.stats.hits}</b><span>HITS LANDED</span></div>` +
    `<div><b>${Game.stats.parries}</b><span>PARRIES</span></div>` +
    `<div><b>${Game.stats.counters}</b><span>COUNTERS</span></div>` +
    `<div><b>${Game.stats.guardBreaks}</b><span>GUARD BREAKS</span></div>` +
    `<div><b>${Game.stats.maxCombo}</b><span>BEST COMBO</span></div>` +
    `<div><b>${rec.w}W / ${rec.l}L</b><span>CAREER</span></div>`;
  over.classList.remove('hidden');
  if (won) Sound.victory(); else Sound.defeat();
  $('btnExit').classList.add('hidden');
  paused = false;
  $('paused').classList.add('hidden');
}
/* reading a panel (or leaving the tab) must never cost you the round */
function holdGame() {
  if (paused || (Game.mode !== 'fight' && Game.mode !== 'intro')) return;
  togglePause();
}
function togglePause() {
  if (Game.mode !== 'fight' && Game.mode !== 'intro' && !paused) return;
  paused = !paused; $('paused').classList.toggle('hidden', !paused);
  const b = $('btnPause'); if (b) b.textContent = paused ? '▶' : '⏸';
}

/* Leave the match and go back to the home screen */
function exitToHome() {
  Replay.stop(); Replay.clear(); Game.streak = 0;
  Tutorial.stop();
  Sound.click();
  if (typeof StoryIntro !== 'undefined' && StoryIntro.active) StoryIntro.cleanup();
  clearTimeout(roundFightT); clearTimeout(roundNextT);
  cinematic = null; Game.timeScale = 1; Game.hitstopT = 0;   // no slow-motion menu
  paused = false;
  Game.mode = 'menu'; Game.fighting = false;
  Game.pWins = 0; Game.eWins = 0; Game.round = 1; Game.timer = 60; Game.timerAcc = 0;
  Game.stats = { hits: 0, parries: 0, counters: 0, guardBreaks: 0, maxCombo: 0, focus: 0 };
  Game.player.reset(-2.2, 1); Game.enemy.reset(2.2, -1);
  Game.ai = new AI(Game.enemy, Game.diff);
  clearSplat();
  updateWins();
  $('paused').classList.add('hidden');
  $('exitConfirm').classList.add('hidden');
  over.classList.add('hidden');
  hud.classList.add('hidden');
  $('announce').classList.add('hidden');
  $('combo').classList.add('hidden');
  menu.classList.remove('hidden');
  $('btnExit').classList.add('hidden');
  $('btnPause').textContent = '⏸';
  Sound.stopMusic(); Sound.stopAmbience();
  if (vignette) vignette.style.opacity = '0';
  $('roundLabel').textContent = 'ROUND 1';
}

/* Ask before throwing a match away */
function askExit() {
  if (Game.mode !== 'fight' && Game.mode !== 'intro' && Game.mode !== 'roundEnd') return;
  Sound.click();
  if (!paused) { paused = true; $('btnPause').textContent = '▶'; }
  $('paused').classList.add('hidden');       // the confirm panel replaces the pause menu
  $('exitConfirm').classList.remove('hidden');
}

/* ================= UI wiring ================= */
/* difficulty, arena and mode buttons all share the .diff-btn look, so each group
   is scoped to its own container - otherwise picking MODE wiped the difficulty
   selection and left Game.diff undefined (which crashed the AI builder). */
const diffBtns = document.querySelectorAll('#difficulty .diff-btn');

/* The home panel reads the three choices back to the player right above FIGHT,
   in the same plain words as the buttons they came from. */
const ARENA_LABEL = { sunset: 'Sunset dojo', day: 'Bamboo grove', night: 'Moonlit castle', snow: 'Winter courtyard' };
function updateHomeSummary() {
  const el = $('homeSummary');
  if (!el) return;
  const diff = DIFFS[Game.diff] || DIFFS.normal;
  const who = diff.name.charAt(0) + diff.name.slice(1).toLowerCase();
  const where = ARENA_LABEL[arena] || ARENA_LABEL.sunset;
  const rules = Game.training ? 'no timer, no score'
    : Game.survival ? 'endless challengers, best ' + Progress.load().best : 'first to 2 rounds';
  el.innerHTML = 'You versus the <b>' + who + '</b> &nbsp;·&nbsp; ' + where + ' &nbsp;·&nbsp; ' + rules;
}

function pickDifficulty(key) {
  if (DIFFS[key]) Game.diff = key;
  syncDiffButtons();
  return Game.diff;
}
diffBtns.forEach(b => b.addEventListener('click', () => {
  if (!b.dataset.diff) return;
  pickDifficulty(b.dataset.diff);
  Sound.ensure(); Sound.click();
}));
function syncDiffButtons() {
  diffBtns.forEach(b => b.classList.toggle('active', b.dataset.diff === Game.diff));
  updateHomeSummary();
}
$('btnFight').addEventListener('click', startMatch);
$('btnRematch').addEventListener('click', startMatch);
$('btnMenu').addEventListener('click', exitToHome);
$('btnHelp').addEventListener('click', () => { Sound.ensure(); Sound.click(); holdGame(); help.classList.remove('hidden'); });
$('btnCloseHelp').addEventListener('click', () => { Sound.click(); help.classList.add('hidden'); });
/* the corner "Full guide" link on the home card opens the same How to Play panel */
const btnHowtoFull = $('btnHowtoFull');
if (btnHowtoFull) btnHowtoFull.addEventListener('click', e => {
  e.preventDefault(); e.stopPropagation();
  Sound.ensure(); Sound.click(); help.classList.remove('hidden');
});
$('btnPause').addEventListener('click', () => { Sound.ensure(); togglePause(); });

/* ---- settings panel ---- */
function openSettings() {
  Sound.ensure(); Sound.click();
  holdGame();
  $('settings').classList.remove('hidden');
}
function closeSettings() { Sound.click(); $('settings').classList.add('hidden'); }
$('btnSettings').addEventListener('click', openSettings);
$('btnCloseSettings').addEventListener('click', closeSettings);
document.querySelectorAll('#setQuality button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('#setQuality button').forEach(x => x.classList.remove('active'));
  b.classList.add('active'); Settings.quality = b.dataset.q; applyQuality(Settings.quality); saveSettings(); Sound.click();
}));
function syncArenaButtons(key) {
  document.querySelectorAll('[data-arena]').forEach(b => b.classList.toggle('active', b.dataset.arena === key));
  updateHomeSummary();
}
document.querySelectorAll('#setArena button, #arenas button').forEach(b => b.addEventListener('click', () => {
  if (!arenaOpen(b.dataset.arena)) { Sound.click(); openArmoury(); return; }
  Settings.arena = b.dataset.arena; setArena(Settings.arena); syncArenaButtons(Settings.arena); saveSettings(); Sound.click();
}));
$('volMaster').addEventListener('input', e => { Settings.volMaster = +e.target.value; applySettings(); saveSettings(); });
$('volMusic').addEventListener('input', e => { Settings.volMusic = +e.target.value; applySettings(); saveSettings(); });
$('volSfx').addEventListener('input', e => { Settings.volSfx = +e.target.value; applySettings(); saveSettings(); Sound.click(); });
document.querySelectorAll('#setWeather button').forEach(b => b.addEventListener('click', () => {
  Settings.weather = b.dataset.weather; Weather.setMode(Settings.weather); syncSettingsUI(); saveSettings(); Sound.click();
}));
$('btnTutorial').addEventListener('click', () => Tutorial.start());
document.querySelectorAll('#setControls button').forEach(b => b.addEventListener('click', () => {
  Settings.controls = b.dataset.controls; saveSettings(); renderControls(); if (Tutorial.active) Tutorial.paint(); Sound.click();
}));
document.querySelectorAll('#setShake button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('#setShake button').forEach(x => x.classList.remove('active'));
  b.classList.add('active'); Settings.shake = b.dataset.shake === 'on'; saveSettings(); Sound.click();
}));
function syncSettingsUI() {
  document.querySelectorAll('#setQuality button').forEach(b => b.classList.toggle('active', b.dataset.q === Settings.quality));
  document.querySelectorAll('#setShake button').forEach(b => b.classList.toggle('active', (b.dataset.shake === 'on') === Settings.shake));
  $('volMaster').value = Settings.volMaster; $('volMusic').value = Settings.volMusic; $('volSfx').value = Settings.volSfx;
  document.querySelectorAll('#setWeather button').forEach(b => b.classList.toggle('active', b.dataset.weather === (Settings.weather || 'auto')));
  syncArenaButtons(Settings.arena);
  renderControls();
}

/* ---- modes: duel, survival, training ---- */
function pickMode(training, survival) {
  Game.training = !!training;
  Game.survival = !!survival && !training;
  if (Game.ai) Game.ai.dummy = !!training;
  syncModeButtons();
  return Game.training;
}
function setMode(training, survival) { pickMode(training, survival); Sound.click(); }
function syncModeButtons() {
  $('btnModeDuel').classList.toggle('active', !Game.training && !Game.survival);
  $('btnModeSurvival').classList.toggle('active', !!Game.survival);
  $('btnModeTraining').classList.toggle('active', !!Game.training);
  updateHomeSummary();
}
$('btnModeDuel').addEventListener('click', () => setMode(false));
$('btnModeSurvival').addEventListener('click', () => setMode(false, true));
$('btnModeTraining').addEventListener('click', () => setMode(true));

/* ---- armoury: equip what you have won ---- */
function arenaOpen(key) {
  const it = UNLOCKS.arena.find(x => x.id === key);
  return !it || Progress.has(it);
}
/* put the chosen katana and outfit on the player's fighter */
function applyLoadout() {
  const f = Game.player, r = f && f.rig;
  if (!r || !r.cloth) return;
  const k = Progress.equipped('katana'), o = Progress.equipped('outfit');
  const tint = (m, hex) => m.color.setHex(hex).convertSRGBToLinear();
  if (r.wearing !== o.id) {
    r.wearing = o.id;
    [['kimono', 2], ['hakama', 3], ['obi', 2]].forEach(p => {
      const m = r.cloth[p[0]];
      if (m.map && m.map.dispose) m.map.dispose();
      m.map = weaveTexture(cssHex(o[p[0]]), p[1]); m.needsUpdate = true;
    });
  }
  tint(r.cloth.lacquer, o.armor);                    // the armour plates belong to the outfit too
  r.bladeHex = k.blade; r.edgeHex = k.edge;
  r.bladeMat.roughness = k.rough;
  r.bladeMat.map = k.folded ? (r.foldTex || (r.foldTex = foldedSteelTexture())) : null;
  r.bladeMat.needsUpdate = true;
  const km = r.katanaMats;
  if (r.wrapHex !== (k.wrap || o.obi)) {             // only when it changes, and free the old one
    r.wrapHex = k.wrap || o.obi;
    // the first map is shared with the obi, which disposes of it itself
    if (r.ownWrap) km.wrap.map.dispose();
    km.wrap.map = r.ownWrap = weaveTexture(cssHex(r.wrapHex), 2); km.wrap.needsUpdate = true;
  }
  tint(km.fitting, k.fitting); tint(km.grip, k.grip);
  f.paintBlade();
}
/* the flowing layers of pattern-welded steel */
function foldedSteelTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#aab2bd'; g.fillRect(0, 0, 512, 64);
  for (let n = 0; n < 22; n++) {
    g.strokeStyle = n % 2 ? '#eef2f7' : '#545c69'; g.lineWidth = rand(1, 2.4);
    const y = n * 3, ph = rand(0, 6.28);
    g.beginPath();
    for (let x = 0; x <= 512; x += 4) g.lineTo(x, y + Math.sin(x * 0.045 + ph) * 3 + Math.sin(x * 0.11 + n) * 1.6);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.3, 24); t.encoding = THREE.sRGBEncoding;
  return t;
}
function syncUnlockUI() {
  ['katana', 'outfit', 'arena'].forEach(kind => {
    const box = $('arm-' + kind);
    if (!box) return;
    box.innerHTML = UNLOCKS[kind].map(it => {
      const open = Progress.has(it);
      const on = kind === 'arena' ? arena === it.id : Progress.equipped(kind).id === it.id;
      return `<button type="button" class="arm-item${on ? ' active' : ''}${open ? '' : ' locked'}" data-kind="${kind}" data-id="${it.id}"${open ? '' : ' disabled'}>` +
        `<b>${open ? '' : '🔒 '}${it.name}</b><small>${open ? (on ? 'Equipped' : 'Tap to use') : it.how}</small></button>`;
    }).join('');
  });
  document.querySelectorAll('[data-arena]').forEach(b => b.classList.toggle('locked', !arenaOpen(b.dataset.arena)));
  const rec = $('armRecord');
  if (rec) rec.textContent = 'Duels won: ' + Progress.load().wins + '  ·  Best survival run: ' + Progress.load().best;
  const eq = $('armEquipped');
  if (eq) {
    const k = Progress.equipped('katana'), o = Progress.equipped('outfit');
    eq.innerHTML = 'Outfit <b>' + o.name + '</b> &nbsp;·&nbsp; Katana <b>' + k.name + '</b>';
  }
}
function chooseItem(kind, id) {
  if (kind === 'arena') {
    if (!arenaOpen(id)) return false;
    Settings.arena = id; setArena(id); syncArenaButtons(id); saveSettings();
  } else {
    if (!Progress.equip(kind, id)) return false;
    applyLoadout();
  }
  syncUnlockUI();
  return true;
}
function openArmoury() {
  Sound.ensure();
  ArmouryPreview.active = true;
  ArmouryPreview.spin = 0;
  // clear the home chrome out of the shot so only the fighter and the dojo remain
  const m = $('menu'); if (m) m.classList.add('hidden');
  const fh = $('footerHint'); if (fh) fh.classList.add('hidden');
  syncUnlockUI();
  $('armoury').classList.remove('hidden');
}
function closeArmoury() {
  Sound.click();
  ArmouryPreview.active = false;   // loop eases the camera back to the home view
  $('armoury').classList.add('hidden');
  if (Game.mode === 'menu') {
    const m = $('menu'); if (m) m.classList.remove('hidden');
    const fh = $('footerHint'); if (fh) fh.classList.remove('hidden');
  }
}
$('btnArmoury').addEventListener('click', () => { Sound.click(); openArmoury(); });
$('btnCloseArmoury').addEventListener('click', () => closeArmoury());
$('armoury').addEventListener('click', e => {
  const b = e && e.target && e.target.closest && e.target.closest('.arm-item');
  if (b && chooseItem(b.dataset.kind, b.dataset.id)) Sound.click();
});
$('btnReplay').addEventListener('click', () => { Sound.ensure(); Sound.click(); Replay.start(); });
$('btnReplayAngle').addEventListener('click', () => { Sound.click(); Replay.next(); });
$('btnReplayDone').addEventListener('click', () => { Sound.click(); Replay.stop(); });
if (webglOK) applyLoadout();
syncUnlockUI();
$('btnExit').addEventListener('click', askExit);
$('btnPauseExit').addEventListener('click', askExit);
$('btnExitYes').addEventListener('click', exitToHome);
$('btnExitNo').addEventListener('click', () => {
  Sound.click();
  $('exitConfirm').classList.add('hidden');
  paused = false; $('btnPause').textContent = '⏸';
});
$('btnResume').addEventListener('click', () => { Sound.ensure(); if (paused) togglePause(); });
$('btnSound').addEventListener('click', () => {
  Sound.muted = !Sound.muted; $('btnSound').textContent = Sound.muted ? '🔇' : '🔊';
  /* Suspend the whole context: the looping wind / rain beds and the music
     scheduler never go through tone()/noise(), so a flag alone left them playing. */
  if (Sound.ctx) { try { Sound.muted ? Sound.ctx.suspend() : Sound.ctx.resume(); } catch (e) {} }
  if (!Sound.muted) { Sound.ensure(); Sound.click(); }
});
/* ---- desktop-only gate: copy the link, or step past it ---- */
const btnGateCopy = $('btnGateCopy');
if (btnGateCopy) btnGateCopy.addEventListener('click', () => {
  const url = (typeof location !== 'undefined' && location.href) || 'https://agamez.vercel.app/';
  const done = () => { btnGateCopy.textContent = '✓ Link copied'; btnGateCopy.classList.add('done'); };
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done, () => { btnGateCopy.textContent = url; });
  } else {
    btnGateCopy.textContent = url;      // no clipboard API: show it so it can be selected
  }
});
function showStats() {
  const rec = store.get('bladeDuel', { w: 0, l: 0 });
  if (rec && (rec.w + rec.l) > 0) $('statsLine').textContent = `Career record: ${rec.w} wins / ${rec.l} losses`;
}
try { showStats(); } catch (e) { console.warn('stats unavailable', e); }
try { updateHomeSummary(); } catch (e) { console.warn('home summary unavailable', e); }
try { loadSettings(); applySettings(); } catch (e) { console.warn('settings load', e); }
try { syncSettingsUI(); } catch (e) { console.warn('settings ui', e); }

/* ================= Pose / animation =================
   full-body animation
   Rotations: z swings a limb in the cut plane (+ = forward), x swings it
   sideways, y twists. Values are eased between key poses each frame so the
   motion carries weight instead of snapping. */
/* ================= gait =================
   A walking figure plants one foot and lets the ground move past it. A sine
   swing cannot do that (the foot is only still at one instant), so the stride
   uses a linear stance: the planted foot travels backwards at exactly ground
   speed, and the swing phase snaps it forward with the knee lifted. */
const GAIT = { THIGH: 0.46, SHIN: 0.39, REACH: 0.849, SOLE: 0.051, HIP_DROP: 0.07 };
/* Stride shape for a ground speed. A walk keeps a foot down most of the cycle
   (duty > 0.5); a run has a flight phase and a longer stride. */
function gaitShape(speed) {
  const t = clamp((speed - 1.2) / 2.2, 0, 1);
  const sprint = clamp((speed - 3.4) / 1.7, 0, 1);
  return { duty: lerp(0.62, 0.38, t), ax: lerp(0.28, 0.40, t) + sprint * 0.05 };
}
/* radians of gait phase per second: the planted foot travels 2*ax while the
   body covers exactly that distance, so it stays still in the world */
function gaitOmega(speed) {
  const g = gaitShape(speed);
  return Math.PI * speed * g.duty / g.ax;
}
/* ankle target for one leg: x ahead of the hip, lift above the planted height */
function legAtPhase(u, shape) {
  const g = shape || gaitShape(3.4);
  if (u < g.duty) {                     // stance: constant velocity, heel rises at toe-off
    const p = u / g.duty;
    const heel = Math.max(0, (p - 0.7) / 0.3);
    return { x: g.ax * (1 - 2 * p), lift: 0.06 * heel * heel, stance: true };
  }
  const p = (u - g.duty) / (1 - g.duty); // swing: foot clears the ground and returns
  const e = p * p * (3 - 2 * p);
  return { x: g.ax * (-1 + 2 * e), lift: 0.06 * (1 - p) + 0.13 * Math.sin(Math.PI * p), stance: false };
}
/* two-bone leg IK: ankle x ahead of and drop below the hip joint */
function legIK(x, drop) {
  const L1 = GAIT.THIGH, L2 = GAIT.SHIN;
  const d = clamp(Math.hypot(x, drop), 0.25, GAIT.REACH);
  const bend = Math.acos(clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1));
  return { rz: Math.atan2(x, drop) + Math.atan2(L2 * Math.sin(bend), L1 + L2 * Math.cos(bend)), knee: -bend };
}
/* ground height under a foot, relative to the fighter's own ground height */
function footGround(f, x) {
  const wx = f.x + x * f.facing;
  return Physics.sampleGround(wx, 0).y - Physics.sampleGround(f.x, 0).y;
}
/* Any standing pose: keep its stance width but put both soles on the ground.
   A deliberately raised leg (a kick) is left alone. */
function plantFeet(f, r) {
  const legs = [[r.legR, r.kneeR], [r.legL, r.kneeL]];
  const L1 = GAIT.THIGH, L2 = GAIT.SHIN;
  let joint = r.hips.position.y - GAIT.HIP_DROP;
  const xs = [null, null], gs = [0, 0];
  for (let i = 0; i < 2; i++) {
    const a = legs[i][0].rotation.z, b = a + legs[i][1].rotation.z;
    const kicking = f.state === 'attack' && f.atk && f.atk.pose === 'kick';
    if (kicking && joint - (L1 * Math.cos(a) + L2 * Math.cos(b)) - GAIT.SOLE > 0.14) continue;
    const x = clamp(L1 * Math.sin(a) + L2 * Math.sin(b), -0.52, 0.52);
    xs[i] = x; gs[i] = footGround(f, x);
    // too wide a stance for this hip height: sink the hips rather than float a foot
    joint = Math.min(joint, gs[i] + GAIT.SOLE + Math.sqrt(GAIT.REACH * GAIT.REACH - x * x));
  }
  r.hips.position.y = joint + GAIT.HIP_DROP;
  for (let i = 0; i < 2; i++) {
    if (xs[i] === null) continue;
    const k = legIK(xs[i], joint - GAIT.SOLE - gs[i]);
    legs[i][0].rotation.z = k.rz; legs[i][1].rotation.z = k.knee;
  }
}

/* swing pose tables: every move is neutral -> wind-up -> cut -> neutral.
   Only the channels that differ from the neutral guard are listed. */
const SWING_NEUTRAL = {
  hipY: 0.95, hipTwist: 0, torX: 0.03, torY: 0, torZ: 0, headX: 0, headY: 0,
  shRx: 0.06, shRz: 1.02, elRz: 0.55, shLx: 0.02, shLz: 0.66, elLz: 0.95,
  legRz: 0.1, legLz: -0.08, kneeRz: -0.16, kneeLz: -0.12, legRx: 0.05, legLx: -0.05,
  swordSpin: 0, wrist: 0, skirtX: 0
};
const SWING_POSES = {
  light: {
    wind: { shRz: -2.2, shRx: -0.42, elRz: 1.05, shLz: 0.42, elLz: 1.3, hipTwist: -0.38, wrist: -0.15,
            torY: -0.85, torZ: -0.1, torX: -0.08, hipY: 0.9, legRz: 0.34, legLz: -0.3,
            kneeRz: -0.36, kneeLz: -0.3, headY: 0.14, headX: 0.02 },
    cut:  { shRz: 1.34, shRx: 0.16, elRz: 0.02, wrist: -0.55, shLz: 0.95, elLz: 0.45, hipTwist: 0.5,
            torY: 0.95, torZ: 0.2, torX: 0.16, hipY: 0.87, legRz: 0.5, legLz: -0.44,
            kneeRz: -0.2, kneeLz: -0.14, headY: 0.02, headX: 0.08, swordSpin: -0.35 },
    arcFrom: 1.45, arcTo: -1.25
  },
  light2: {
    wind: { shRz: -1.62, shRx: 0.6, elRz: 1.2, shLz: 0.5, elLz: 1.2, hipTwist: 0.34, wrist: -0.2,
            torY: 0.7, torZ: 0.12, torX: -0.06, hipY: 0.91, legRz: -0.05, legLz: 0.25,
            kneeRz: -0.3, kneeLz: -0.3, headY: -0.12 },
    cut:  { shRz: 1.3, shRx: -0.1, elRz: 0.08, wrist: -0.55, shLz: 0.8, elLz: 0.5, hipTwist: -0.45,
            torY: -0.9, torZ: -0.16, torX: 0.14, hipY: 0.88, legRz: 0.3, legLz: -0.35,
            kneeRz: -0.2, kneeLz: -0.2, headY: 0.1, swordSpin: 0.3 },
    arcFrom: -1.4, arcTo: 1.3
  },
  light3: {
    wind: { shRz: -2.45, shRx: -0.2, elRz: 0.85, shLz: 0.4, elLz: 1.25, hipTwist: -0.28, wrist: -0.1,
            torY: -0.55, torX: -0.14, hipY: 0.93, legRz: 0.2, legLz: -0.24, kneeRz: -0.3,
            kneeLz: -0.26, headX: -0.06 },
    cut:  { shRz: 1.12, shRx: 0.3, elRz: 0.0, wrist: -0.5, shLz: 0.9, elLz: 0.4, hipTwist: 0.55,
            torY: 0.75, torX: 0.3, hipY: 0.82, legRz: 0.62, legLz: -0.5, kneeRz: -0.45,
            kneeLz: -0.3, headX: 0.16, swordSpin: -0.5, skirtX: 0.1 },
    arcFrom: 1.2, arcTo: -1.5
  },
  heavy: {
    wind: { shRz: -2.6, shRx: -0.6, elRz: 1.35, shLz: 0.3, elLz: 1.45, hipTwist: -0.55, wrist: -0.25,
            torY: -1.05, torZ: -0.18, torX: -0.16, hipY: 0.87, legRz: 0.3, legLz: -0.36,
            kneeRz: -0.45, kneeLz: -0.4, headY: 0.2, headX: -0.05 },
    cut:  { shRz: 1.42, shRx: 0.2, elRz: -0.02, wrist: -0.6, shLz: 1.0, elLz: 0.4, hipTwist: 0.72,
            torY: 1.15, torZ: 0.28, torX: 0.28, hipY: 0.8, legRz: 0.66, legLz: -0.6,
            kneeRz: -0.55, kneeLz: -0.35, headY: 0.0, headX: 0.2, swordSpin: -0.6, skirtX: 0.16 },
    arcFrom: 1.5, arcTo: -1.45
  },
  overhead: {
    wind: { shRz: -2.9, shRx: 0.0, elRz: 0.5, shLz: -2.6, elLz: 0.5, hipTwist: -0.2, wrist: -0.05,
            torY: -0.3, torX: -0.2, hipY: 0.96, headX: -0.12, legRz: 0.16, legLz: -0.14 },
    cut:  { shRz: 1.55, shRx: 0.55, elRz: 0.0, wrist: -0.45, shLz: -0.4, elLz: 0.8, hipTwist: 0.35,
            torY: 0.5, torX: 0.34, hipY: 0.84, legRz: 0.5, legLz: -0.45, kneeRz: -0.5,
            kneeLz: -0.3, headX: 0.22, swordSpin: -0.2 },
    arcFrom: 0.2, arcTo: -1.7
  },
  low: {
    wind: { shRz: -1.2, shRx: 0.3, elRz: 1.0, shLz: 0.4, elLz: 1.2, hipTwist: -0.3, wrist: -0.15,
            torY: -0.5, torX: -0.12, hipY: 0.72, legRz: 0.75, legLz: -0.55,
            kneeRz: -1.0, kneeLz: -0.85, headX: 0.1 },
    cut:  { shRz: 1.72, shRx: 0.12, elRz: 0.05, wrist: -0.5, shLz: 0.9, elLz: 0.7, hipTwist: 0.5,
            torY: 0.9, torX: 0.3, hipY: 0.66, legRz: 0.85, legLz: -0.6, kneeRz: -1.15,
            kneeLz: -0.9, headX: 0.2, swordSpin: 0.2 },
    arcFrom: 1.9, arcTo: 1.1
  },
  dash: {
    wind: { shRz: 0.3, shRx: 0.15, elRz: 0.9, shLz: 0.5, elLz: 1.1, hipTwist: 0.05,
            torY: 0.1, torX: 0.12, hipY: 0.9, legRz: 0.4, legLz: -0.3, kneeRz: -0.25, kneeLz: -0.3 },
    cut:  { shRz: 0.62, shRx: 0.22, elRz: -0.08, wrist: -0.45, shLx: 0.1, hipTwist: 0.22, torY: 0.4,
            torX: 0.22, torZ: -0.12, hipY: 0.87, legRz: 0.72, legLz: -0.55, kneeRz: -0.4,
            kneeLz: -0.62, legRx: 0.1, legLx: -0.06, headX: 0.08, headY: 0.04, skirtX: 0.16 },
    arcFrom: 0.9, arcTo: 0.1
  },
  kick: {
    wind: { shRz: 1.25, shRx: -0.15, elRz: 0.8, shLz: 0.9, elLz: 1.0, hipTwist: -0.12,
            torX: -0.08, hipY: 0.93, legRz: 1.1, kneeRz: -1.65, legLz: -0.16, kneeLz: -0.22,
            headX: 0.04, skirtX: 0.18 },
    cut:  { shRz: 1.38, shRx: -0.22, elRz: 0.95, shLz: 1.05, elLz: 0.9, hipTwist: 0.22,
            torX: -0.16, torY: 0.18, hipY: 0.91, legRz: 1.48, kneeRz: -0.08, legLz: -0.28, kneeLz: -0.26,
            headX: 0.12, skirtX: 0.3 },
    arcFrom: 0, arcTo: 0
  },
  pommel: {
    wind: { shRz: 0.45, shRx: -0.35, elRz: 1.3, shLz: 0.65, elLz: 1.1, hipTwist: -0.28,
            torY: -0.55, torX: 0.08, hipY: 0.91, legRz: 0.28, legLz: -0.24, kneeRz: -0.3, kneeLz: -0.24,
            wrist: -0.3 },
    cut:  { shRz: 1.45, shRx: 0.05, elRz: 0.22, shLz: 1.15, elLz: 0.48, hipTwist: 0.42,
            torY: 0.65, torX: 0.18, hipY: 0.88, legRz: 0.5, legLz: -0.4, kneeRz: -0.3, kneeLz: -0.24,
            wrist: 0.65, headX: 0.06 },
    arcFrom: 0, arcTo: 0
  }
};
function mixPose(a, b, q) {
  const out = {};
  for (const k in SWING_NEUTRAL) {
    const av = a[k] === undefined ? SWING_NEUTRAL[k] : a[k];
    const bv = b[k] === undefined ? SWING_NEUTRAL[k] : b[k];
    out[k] = av + (bv - av) * q;
  }
  return out;
}
/* the hand opens as the body goes down: the katana falls on its own */
function dropSword(f, down, dt) {
  const r = f.rig, sw = r.sword;
  if (!r.drop) {
    if (down < 0.3) return;
    r.group.updateMatrixWorld(true);
    r.drop = { pos: sw.position.clone(), quat: sw.quaternion.clone(), vy: 0.6, vx: -f.facing * 0.5, landed: false,
      flat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand(-0.6, 0.6) + (f.facing > 0 ? 0 : Math.PI), 0)) };
    scene.attach(sw);
  }
  const d = r.drop;
  if (d.landed) return;
  d.vy -= 9.8 * dt;
  sw.position.y += d.vy * dt; sw.position.x += d.vx * dt;
  sw.position.z += (0.55 - sw.position.z) * Math.min(1, dt * 3);   // lands beside the body
  sw.quaternion.slerp(d.flat, Math.min(1, dt * 5));
  if (sw.position.y <= 0.04) {
    sw.position.y = 0.04;
    if (d.vy < -1.2) { d.vy = -d.vy * 0.25; d.vx *= 0.5; Sound.clang(); }
    else { d.landed = true; sw.quaternion.copy(d.flat); }
  }
}
function returnSword(r) {
  if (!r || !r.drop) return;
  r.handR.add(r.sword);
  r.sword.position.copy(r.drop.pos); r.sword.quaternion.copy(r.drop.quat);
  r.drop = null;
}

/* ribbon trail that follows the blade through the cut */
function updateTrail(f, dt) {
  const tr = (f.ext && f.ext.trail) || (f.rig && f.rig.trail); if (!tr) return;
  for (let i = 0; i < f.trailPts.length; i++) f.trailPts[i].life -= dt;
  while (f.trailPts.length && f.trailPts[0].life <= 0) f.trailPts.shift();
  const n = f.trailPts.length;
  if (n < 2) { tr.mesh.visible = false; return; }
  const pos = tr.geo.attributes.position;
  for (let i = 0; i < n; i++) {
    const p = f.trailPts[i];
    const k = i / (n - 1);                 // 0 = oldest, 1 = newest
    const taper = 0.2 + 0.8 * k;           // narrow tail, full width at the blade
    pos.setXYZ(i * 2, p.h.x, p.h.y, p.h.z);
    pos.setXYZ(i * 2 + 1, p.h.x + (p.t.x - p.h.x) * taper,
                        p.h.y + (p.t.y - p.h.y) * taper,
                        p.h.z + (p.t.z - p.h.z) * taper);
  }
  pos.needsUpdate = true;
  tr.geo.setDrawRange(0, (n - 1) * 6);
  tr.mesh.visible = true;
  tr.mat.opacity = 0.1 + 0.3 * Math.min(1, n / 10);
}

/* the trail follows whichever blade is actually on screen */
function feedBladeTrail(f, dt) {
  const nodes = f.bladeNodes();
  if (f.trailPts && nodes) {
    const a = f.atk;
    const cutting = f.state === 'attack' && a && f.stateT > a.wind * 0.8 && f.stateT < a.wind + a.cut + 0.03;
    if (cutting) {
      nodes.root.updateMatrixWorld(true);
      const tp = new THREE.Vector3(), hp = new THREE.Vector3();
      nodes.tip.getWorldPosition(tp); nodes.hilt.getWorldPosition(hp);
      f.trailPts.push({ t: tp, h: hp, life: 0.18 });
      if (f.trailPts.length > 16) f.trailPts.shift();
    }
    updateTrail(f, dt);
  }
}

const FALL_PT = new THREE.Vector3();     // scratch point for the KO ground clamp

/* world height of the lowest point among [object, flesh radius] landmarks */
function lowestContact(points) {
  let low = Infinity;
  for (let i = 0; i < points.length; i++) {
    points[i][0].getWorldPosition(FALL_PT);
    low = Math.min(low, FALL_PT.y - points[i][1]);
  }
  return low;
}
function poseFighter(f, t, dt) {
  if (f.ext) { f.ext.update(dt, f, t); feedBladeTrail(f, dt); return; }
  if (!f.rig) return;
  const r = f.rig;
  const k = Math.min(1, dt * 16);
  const opp = (f === Game.player) ? Game.enemy : Game.player;
  const breathe = Math.sin(t * 0.0021 + f.x * 2.3);
  const idleSway = Math.sin(t * 0.0013 + f.x);

  /* ---------- neutral two-handed guard ---------- */
  let hipY = 0.95, hipTwist = 0,
      torX = 0.03, torY = 0, torZ = 0, headY = 0, headX = 0,
      shRx = 0.06, shRz = 1.02, elRz = 0.55,
      shLx = 0.02, shLz = 0.66, elLz = 0.95,
      legRz = 0.1, legLz = -0.08, kneeRz = -0.16, kneeLz = -0.12,
      legRx = 0.05, legLx = -0.05,
      fallZ = 0, arc = 0, arcRot = 1.1, swordSpin = 0, skirtX = 0, wristZ = SWING_NEUTRAL.wrist;

  const easeOut = q => 1 - Math.pow(1 - q, 3);
  const easeIn = q => q * q * q;
  const seg = (v, a, b) => clamp((v - a) / (b - a), 0, 1);

  /* ---------- states ---------- */
  if (f.state === 'walk') {
    /* stride from the gait model: the legs themselves are solved by IK below */
    const u = ((f.gaitPhase || 0) / (Math.PI * 2)) % 1;
    const speed = Math.abs(f.mv);
    const g = gaitShape(speed);
    const speedK = clamp(speed / 3.4, 0, 1);
    const swing = Math.sin(u * Math.PI * 2);
    // highest the hips can ride while the stance leg still reaches the ground
    const joint = Math.min(0.89, GAIT.SOLE + 0.06 + Math.sqrt(GAIT.REACH * GAIT.REACH - g.ax * g.ax));
    hipY = joint + GAIT.HIP_DROP - 0.045 - 0.012 * Math.abs(Math.cos(u * Math.PI * 2));
    hipTwist = swing * 0.05;
    torY = swing * 0.1;
    torX = 0.06 + speedK * 0.06;                                // lean into the run
    shRz = 1.02 - swing * 0.16;
    shLz = 0.66 + swing * 0.28;
    headX = -0.02;
    skirtX = -swing * 0.06;
  } else if (f.state === 'jump') {
    legRz = 0.5; legLz = -0.3; kneeRz = -0.95; kneeLz = -0.55;
    shRz = 1.25; shLz = 0.45; elLz = 1.1;
    torX = 0.1; hipY = 0.95; skirtX = 0.12;
  } else if (f.state === 'crouch') {
    // deep low bend: drops head under high swings, keeps blade coiled and ready to counter
    hipY = 0.62 + breathe * 0.008;
    hipTwist = -0.14;
    torX = 0.28 + breathe * 0.01; torY = 0.12; torZ = -0.04;
    headX = -0.22; headY = -0.04;
    legRz = 0.92; legLz = -0.78; kneeRz = -1.32; kneeLz = -1.18;
    legRx = 0.12; legLx = -0.12;
    shRz = 1.48; shRx = 0.18; elRz = 0.82; wristZ = -0.28;
    shLz = 1.22; shLx = 0.1; elLz = 1.05;
    skirtX = 0.22;
  } else if (f.state === 'block') {
    if (f.guard === 'low') {
      // low diagonal guard: drop the hips and angle the blade across the legs
      shRz = 1.98; shRx = 0.22; elRz = 0.62; wristZ = -0.35;
      shLz = 1.56; shLx = 0.16; elLz = 0.85;
      hipY = 0.78; hipTwist = -0.18;
      legRz = 0.48; legLz = -0.44; kneeRz = -0.68; kneeLz = -0.58;
      legRx = 0.1; legLx = -0.1;
      torY = 0.2; torX = 0.14; torZ = -0.06; headX = 0.12;
      skirtX = 0.1;
    } else {
      // high two-handed guard, weight on the back foot
      shRz = 1.62; shRx = -0.3; elRz = 0.95;
      shLz = 1.42; shLx = -0.28; elLz = 1.15;
      hipY = 0.9; hipTwist = -0.12;
      legRz = 0.3; legLz = -0.34; kneeRz = -0.34; kneeLz = -0.28;
      legRx = 0.09; legLx = -0.09;
      torY = 0.16; torX = -0.02; torZ = -0.05; headX = 0.06;
    }
  } else if (f.state === 'attack') {
    const a = f.atk || ATTACKS.light1;
    const at = f.stateT;
    const P = SWING_POSES[a.pose] || SWING_POSES.light;
    const wEnd = Math.max(0.01, a.wind), cEnd = a.wind + a.cut;
    let ch;
    if (at < wEnd) ch = mixPose({}, P.wind, easeOut(seg(at, 0, wEnd)));
    // the cut itself is near constant velocity: the acceleration belongs to the wind-up,
    // and a hard ease-in here makes the edge lurch at the last frame of the cut
    else if (at < cEnd) ch = mixPose(P.wind, P.cut, seg(at, wEnd, cEnd));
    else ch = mixPose(P.cut, {}, easeOut(seg(at, cEnd, a.end)));
    hipY = ch.hipY; hipTwist = ch.hipTwist; torX = ch.torX; torY = ch.torY; torZ = ch.torZ;
    headX = ch.headX; headY = ch.headY;
    shRx = ch.shRx; shRz = ch.shRz; elRz = ch.elRz;
    shLx = ch.shLx; shLz = ch.shLz; elLz = ch.elLz;
    legRz = ch.legRz; legLz = ch.legLz; kneeRz = ch.kneeRz; kneeLz = ch.kneeLz;
    legRx = ch.legRx; legLx = ch.legLx;
    swordSpin = ch.swordSpin; skirtX = ch.skirtX; wristZ = ch.wrist;
    const cq = seg(at, wEnd, cEnd);
    arc = (at > wEnd && at < cEnd) ? Math.sin(Math.PI * cq) * 0.35 : 0;
    arcRot = lerp(P.arcFrom === undefined ? 1.45 : P.arcFrom,
                  P.arcTo === undefined ? -1.25 : P.arcTo, cq);
    // follow-through: mass carries the blade past the end of the cut, then it settles
    if (at > cEnd) {
      const fq = seg(at, cEnd, Math.max(cEnd + 0.06, Math.min(a.end, cEnd + 0.3)));
      // rises over a couple of frames (no snap at the cut boundary), then decays
      const whip = Math.min(1, fq / 0.08) * Math.exp(-fq * 3.2);
      const nv2 = SWING_NEUTRAL;
      const cutW = P.cut.wrist === undefined ? nv2.wrist : P.cut.wrist;
      const windW = P.wind.wrist === undefined ? nv2.wrist : P.wind.wrist;
      const cutY = P.cut.torY === undefined ? nv2.torY : P.cut.torY;
      const windY = P.wind.torY === undefined ? nv2.torY : P.wind.torY;
      const dirW = Math.sign(cutW - windW) || 1;
      const dirY = Math.sign(cutY - windY) || 1;
      wristZ += 0.44 * whip * dirW;
      torY += 0.2 * whip * dirY;
      hipTwist += 0.12 * whip * dirY;
      headY += 0.06 * whip * dirY;
    }
  } else if (f.state === 'recoil') {
    // arms driven back off the guard, weight rocked onto the rear foot
    const q = easeOut(seg(f.stateT, 0, 0.09));
    shRz = lerp(1.02, 1.45, q); elRz = lerp(0.55, 1.05, q); wristZ = lerp(wristZ, 0.25, q);
    torX = lerp(0.03, -0.14, q); torY = lerp(0, -0.24, q); headX = -0.06 * q;
    legRz = 0.24; legLz = -0.26; kneeRz = -0.3; kneeLz = -0.26; hipY = 0.91;
  } else if (f.state === 'dash') {
    // lunging thrust: low stance, blade driven forward
    shRz = 0.62; shRx = 0.22; elRz = -0.08;
    shLz = 0.32; shLx = 0.1; elLz = 1.25;
    hipTwist = 0.22; torY = 0.4; torX = 0.22; torZ = -0.12;
    hipY = 0.87;
    legRz = 0.72; legLz = -0.55; kneeRz = -0.4; kneeLz = -0.62;
    legRx = 0.1; legLx = -0.06;
    headX = 0.08; headY = 0.04;
    skirtX = 0.16;
  } else if (f.state === 'hit') {
    // distinct physical reaction by hit location: head, arm, legs, or torso
    const q = easeOut(seg(f.stateT, 0, 0.12));
    const hz = f.hitZone || 'torso';
    if (hz === 'head') {
      torX = lerp(0, -0.34, q); torZ = lerp(0, 0.24, q); torY = lerp(0, -0.36, q);
      headX = lerp(0, -0.58, q); headY = lerp(0, -0.45, q);
      shRz = lerp(1.02, 0.48, q); shLz = lerp(0.66, 0.35, q); elLz = lerp(0.95, 1.35, q);
      legRz = lerp(0.1, -0.26, q); legLz = lerp(-0.08, 0.22, q);
      hipY = lerp(0.95, 0.9, q);
    } else if (hz === 'arm') {
      // weapon arm snaps wide and torso twists away
      torX = lerp(0, -0.1, q); torY = lerp(0, -0.52, q); torZ = lerp(0, 0.18, q);
      headX = lerp(0, -0.12, q); headY = lerp(0, 0.24, q);
      shRz = lerp(1.02, 0.12, q); shRx = lerp(0.06, -0.68, q); elRz = lerp(0.55, 1.15, q);
      shLz = lerp(0.66, 0.85, q); elLz = lerp(0.95, 1.1, q);
      hipY = lerp(0.95, 0.92, q);
    } else if (hz === 'legs') {
      // knee buckles under weight, hips drop sharply
      torX = lerp(0, 0.26, q); torZ = lerp(0, -0.16, q); torY = lerp(0, -0.18, q);
      headX = lerp(0, 0.18, q);
      legRz = lerp(0.1, 0.56, q); legLz = lerp(-0.08, -0.42, q);
      kneeRz = lerp(-0.16, -0.95, q); kneeLz = lerp(-0.12, -0.65, q);
      hipY = lerp(0.95, 0.72, q);
    } else {
      torX = lerp(0, -0.26, q); torZ = lerp(0, 0.3, q); torY = lerp(0, -0.22, q);
      headX = lerp(0, -0.3, q); headY = lerp(0, -0.22, q);
      shRz = lerp(1.02, 0.55, q); shLz = lerp(0.66, 0.3, q); elLz = lerp(0.95, 1.25, q);
      legRz = lerp(0.1, -0.22, q); legLz = lerp(-0.08, 0.18, q);
      kneeRz = lerp(-0.16, -0.3, q);
      hipY = lerp(0.95, 0.91, q);
    }
  } else if (f.state === 'knockdown') {
    // non-lethal knockdown fall driven by articulated ragdoll angles
    fallZ = f.koRot;
    const p = clamp(f.koRot / (Math.PI / 2 - 0.08), 0, 1);
    const buckle = Math.sin(Math.PI * p);
    const rest = p * p;
    hipY = 0.95 - 0.32 * buckle;
    torX = 0.1 * rest; torZ = -0.3 * buckle;
    headX = 0.42 * rest; headY = 0.32 * rest;
    shRx = -0.9 * rest; shLx = 0.7 * rest;
    shRz = lerp(1.02, -0.05, rest); shLz = lerp(0.66, 0.0, rest);
    legRz = 0.42 * rest; kneeRz = -0.82 * rest;
    legLz = -0.08 * rest; kneeLz = -0.45 * rest;
    if (f.ragdoll && f.ragdoll.active) {
      const rd = f.ragdoll;
      torX += rd.torso.rx || 0; torZ += rd.torso.rz || 0;
      headX += rd.head.rx || 0; headY += (rd.head.rz || 0) * 0.5;
      shRx += rd.armR.rx || 0; shLx += rd.armL.rx || 0;
    }
    wristZ = 0;
  } else if (f.state === 'getup') {
    // push up from the ground onto a bent knee, then rise back to guard
    const q = clamp(f.stateT / 0.72, 0, 1);
    fallZ = f.koRot;
    const knee = Math.sin(Math.PI * q);
    hipY = lerp(0.62, 0.95, easeOut(q));
    torX = 0.32 * knee; torZ = -0.1 * knee;
    headX = -0.16 * knee;
    legRz = lerp(0.75, 0.1, q); kneeRz = lerp(-1.15, -0.16, q);
    legLz = lerp(-0.45, -0.08, q); kneeLz = lerp(-0.65, -0.12, q);
    shRz = lerp(0.45, 1.02, q); shLz = lerp(0.35, 0.66, q);
  } else if (f.state === 'draw') {
    /* iaido: the right hand crosses to the saya, then sweeps the blade free */
    const t0 = f.stateT;
    if (t0 < 0.42) {
      const q = easeOut(seg(t0, 0, 0.42));
      shRz = lerp(1.02, -0.35, q); shRx = lerp(0.06, 0.95, q); elRz = lerp(0.55, 1.35, q);
      shLz = lerp(0.66, 0.5, q); elLz = lerp(0.95, 1.2, q);
      torY = lerp(0, 0.4, q); torX = lerp(0.03, 0.1, q);
      hipTwist = lerp(0, 0.12, q); hipY = lerp(0.95, 0.9, q);
      legRz = lerp(0.1, 0.26, q); legLz = lerp(-0.08, -0.22, q);
      headX = 0.08; headY = 0.1;
      wristZ = lerp(0, -0.3, q);
    } else {
      const q = easeIn(seg(t0, 0.42, 0.9));
      shRz = lerp(-0.35, 1.02, q); shRx = lerp(0.95, 0.06, q); elRz = lerp(1.35, 0.55, q);
      shLz = lerp(0.5, 0.66, q); elLz = lerp(1.2, 0.95, q);
      torY = lerp(0.4, 0, q); torX = lerp(0.1, 0.03, q);
      hipTwist = lerp(0.12, 0, q); hipY = lerp(0.9, 0.95, q);
      legRz = lerp(0.26, 0.1, q); legLz = lerp(-0.22, -0.08, q);
      headX = lerp(0.08, 0, q);
      wristZ = lerp(-0.3, 0, q);
      arc = Math.sin(Math.PI * q) * 0.5; arcRot = lerp(-0.4, 1.1, q);
    }
  } else if (f.state === 'victory') {
    /* sheathe, then stand tall with the blade returned to the saya */
    const q = easeOut(seg(f.stateT, 0, 0.7));
    shRz = lerp(1.02, 0.28, q); shRx = lerp(0.06, 0.42, q); elRz = lerp(0.55, 0.75, q);
    shLz = lerp(0.66, 0.22, q); elLz = lerp(0.95, 0.5, q);
    torX = lerp(0.03, -0.06, q); torY = lerp(0, 0.16, q); torZ = lerp(0, -0.03, q);
    hipY = lerp(0.95, 0.97, q); hipTwist = lerp(0, -0.08, q);
    headX = lerp(0, -0.08, q); headY = lerp(0, 0.1, q);
    legRz = lerp(0.1, 0.16, q); legLz = lerp(-0.08, -0.16, q);
  } else if (f.state === 'stagger') {
    // guard broken / parried: arms fly open, heels catch the weight
    const q = easeOut(seg(f.stateT, 0, 0.1));
    torX = lerp(0, -0.3, q); torZ = lerp(0, 0.34, q); torY = lerp(0, -0.3, q);
    headX = lerp(0, -0.34, q); headY = lerp(0, -0.26, q);
    shRz = lerp(1.02, 0.35, q); shRx = lerp(0.06, 0.5, q); elRz = lerp(0.55, 0.9, q);
    shLz = lerp(0.66, 0.2, q); elLz = lerp(0.95, 1.3, q);
    legRz = lerp(0.1, -0.3, q); legLz = lerp(-0.08, 0.24, q);
    kneeRz = lerp(-0.16, -0.35, q); kneeLz = lerp(-0.12, -0.2, q);
    hipY = lerp(0.95, 0.9, q);
  } else if (f.state === 'dodge') {
    // backstep: weight thrown backwards, blade kept high
    const q = easeOut(seg(f.stateT, 0, 0.08));
    torX = lerp(0.03, -0.18, q); torZ = lerp(0, 0.1, q);
    hipY = lerp(0.95, 0.92, q);
    legRz = lerp(0.1, -0.35, q); legLz = lerp(-0.08, 0.3, q);
    kneeRz = lerp(-0.16, -0.5, q); kneeLz = lerp(-0.12, -0.2, q);
    shRz = lerp(1.02, 1.3, q); shLz = lerp(0.66, 1.1, q); elLz = lerp(0.95, 1.2, q);
  } else if (f.state === 'ko') {
    /* collapse: knees give way first, then the body lands on its back and
       the limbs sprawl. p = how far the fall has got, 0..1 */
    fallZ = f.koRot;
    const p = clamp(f.koRot / (Math.PI / 2 - 0.08), 0, 1);
    const buckle = Math.sin(Math.PI * p);              // peaks mid-fall
    const rest = p * p;
    hipY = 0.95 - 0.3 * buckle;
    torX = 0; torY = 0.12 * rest; torZ = -0.35 * buckle;
    headX = 0.55 * rest; headY = 0.5 * rest;           // head rolls to one side
    shRx = -1.15 * rest; shLx = 0.85 * rest;           // arms fall open
    shRz = lerp(1.02, -0.12, rest) + 0.4 * buckle; shLz = lerp(0.66, -0.1, rest) + 0.6 * buckle;
    elRz = lerp(0.55, 0.08, rest); elLz = lerp(0.95, 0.15, rest);
    legRz = 0.36 * rest + 0.5 * buckle; kneeRz = -0.75 * rest - 0.8 * buckle;   // one knee stays bent
    legLz = -0.06 * rest + 0.3 * buckle; kneeLz = -0.08 * rest - 1.0 * buckle;
    legRx = 0.16 * rest; legLx = -0.2 * rest;
    if (f.ragdoll && f.ragdoll.active) {
      const rd = f.ragdoll;
      torX += rd.torso.rx || 0; torZ += rd.torso.rz || 0;
      headX += rd.head.rx || 0; headY += (rd.head.rz || 0) * 0.65;
      shRx += rd.armR.rx || 0; shRz += rd.armR.rz || 0;
      shLx += rd.armL.rx || 0; shLz += rd.armL.rz || 0;
      legRz += rd.legR.rz || 0; legLz += rd.legL.rz || 0;
    }
    wristZ = 0;
  } else {
    /* ---------- idle: settle, breathe, shift weight ---------- */
    hipY = 0.95 + breathe * 0.006;
    hipTwist = idleSway * 0.03;
    torZ = idleSway * 0.035;
    torX = 0.03 + breathe * 0.008;
    shRz = 1.02 + breathe * 0.025;
    elRz = 0.55 + breathe * 0.02;
    shLz = 0.66 - breathe * 0.02;
    headY = idleSway * 0.1;
  }

  /* ---------- physics-ish secondary motion ---------- */
  const fwd = f.vx * f.facing;
  const gInfo = (typeof Physics !== 'undefined') ? Physics.sampleGround(f.x, 0) : null;
  const slopeLean = (gInfo && gInfo.slope) ? clamp(Math.sign(f.x) * f.facing * gInfo.slope * 0.65, -0.14, 0.14) : 0;
  torX += clamp(fwd * 0.022, -0.14, 0.14) + slopeLean;        // lean into motion and terrain slope
  if (f.running && Math.abs(fwd) > 3.8) {                     // sprint drive: deeper forward pitch + lower hips
    torX += 0.12;
    hipY -= 0.035;
  } else if (fwd < -0.1) {                                    // backward walk: cautious upright posture
    torX += 0.05;
  }
  if (!f.dead && f.balance < 35 && f.state !== 'knockdown' && f.state !== 'getup') {
    const wob = (35 - f.balance) / 35;
    torZ += Math.sin(t * 9.5 + f.phase) * 0.12 * wob;         // unsteady stumble sway when off-balance
    hipY -= 0.025 * wob;
  }
  skirtX += clamp(-fwd * 0.05, -0.16, 0.16);                  // hakama drag
  if (f.landT > 0) {                                          // landing crouch
    const l = f.landT / 0.22;
    hipY -= 0.07 * Math.sin(Math.PI * l);
    kneeRz -= 0.4 * Math.sin(Math.PI * l);
    kneeLz -= 0.4 * Math.sin(Math.PI * l);
  }
  // turning costs a beat: the hips lead, the shoulders follow
  if (f.turnT > 0) {
    const q = f.turnT / 0.22;
    hipTwist += (f.facing > 0 ? 1 : -1) * 0.22 * q * (1 - q) * 4;
    hipY -= 0.03 * Math.sin(Math.PI * q);
    torZ += 0.1 * Math.sin(Math.PI * q);
  }

  // keep the face on the opponent
  if (opp && !f.dead) {
    const d = clamp((opp.x - f.x) * f.facing, -2, 2);
    headY += clamp(d * 0.12, -0.25, 0.25);
    headX += clamp((1.0 - opp.y) * 0.12 * f.facing, -0.12, 0.12);
  }

  /* ---------- eyes ---------- */
  if (r.eyes && !f.dead) {
    const eyeTarget = opp ? clamp((opp.x - f.x) * f.facing * 0.6, -1, 1) : 0;
    const eyeVert = opp ? clamp((1.15 - opp.y) * 0.4, -0.6, 0.6) : 0;
    f.eyeYaw += (eyeTarget - f.eyeYaw) * Math.min(1, dt * 6);
    f.eyePitch += (eyeVert - f.eyePitch) * Math.min(1, dt * 6);
    for (let i = 0; i < r.eyes.length; i++) {
      const e = r.eyes[i], home = e.userData.home;
      e.position.x = lerp(e.position.x, home.x + f.eyeYaw * 0.006, Math.min(1, dt * 12));
      e.position.y = lerp(e.position.y, home.y + f.eyePitch * 0.005, Math.min(1, dt * 12));
    }
  }

  /* ---------- spring-driven follow-through ---------- */
  const h = Math.min(dt, 1 / 60);
  const lean = spring(f.sp.lean, 0, 120, 13, h);
  const sideS = spring(f.sp.side, 0, 110, 11, h);
  const neckS = spring(f.sp.neck, 0, 160, 12, h);
  torX += clamp(lean, -0.3, 0.3); torZ -= clamp(lean * 0.6, -0.2, 0.2);
  torY += clamp(sideS, -0.2, 0.2);
  headX += clamp(neckS, -0.45, 0.45);

  /* ---------- drive the skeleton ---------- */
  torX = fin(torX); torY = fin(torY); torZ = fin(torZ);
  headX = fin(headX); headY = fin(headY); hipY = fin(hipY); hipTwist = fin(hipTwist);
  shRz = fin(shRz); shRx = fin(shRx); elRz = fin(elRz);
  shLz = fin(shLz); shLx = fin(shLx); elLz = fin(elLz);
  legRz = fin(legRz); legLz = fin(legLz); legRx = fin(legRx); legLx = fin(legLx);
  kneeRz = fin(kneeRz); kneeLz = fin(kneeLz);
  swordSpin = fin(swordSpin); wristZ = fin(wristZ); skirtX = fin(skirtX);
  fallZ = fin(fallZ); arcRot = fin(arcRot); arc = fin(arc);
  const HIP_LIFT = 0.045;   // soles sit exactly on the ground plane
  const lp = f.legPose || (f.legPose = { hip: hipY + HIP_LIFT, rR: legRz, rL: legLz, kR: kneeRz, kL: kneeLz });
  lp.hip = lerp(lp.hip, hipY + HIP_LIFT, k);
  r.hips.position.y = lp.hip;
  r.hips.rotation.y = lerp(r.hips.rotation.y, hipTwist, k);
  r.torso.rotation.x = lerp(r.torso.rotation.x, torX, k);
  r.torso.rotation.y = lerp(r.torso.rotation.y, torY, k);
  r.torso.rotation.z = lerp(r.torso.rotation.z, torZ, k);
  r.head.rotation.x = lerp(r.head.rotation.x, headX, k);
  r.head.rotation.y = lerp(r.head.rotation.y, headY, k);

  const kAtk = f.state === 'attack' ? Math.min(1, dt * 62) : k;   // a cut is fast: the arm must arrive inside the cut
  r.shR.rotation.z = lerp(r.shR.rotation.z, shRz, kAtk);
  r.shR.rotation.x = lerp(r.shR.rotation.x, shRx, kAtk);
  r.elR.rotation.z = lerp(r.elR.rotation.z, elRz, kAtk);
  /* the free hand holds the hilt: solve the arm for real instead of guessing.
     Torso space, 2-bone IK aimed at a grip point on the tsuka. */
  const twoHanded = f.state === 'idle' || f.state === 'walk' || f.state === 'crouch' || f.state === 'attack' ||
                    f.state === 'block' || f.state === 'dash' || f.state === 'recoil';
  if (twoHanded && r.ikGrip) {
    r.torso.updateMatrixWorld(true);                    // so the sword is where we just posed it
    const grip = r.ikGrip.set(-0.085, 0, 0).applyMatrix4(r.sword.matrixWorld);
    r.torso.worldToLocal(grip);
    const S = r.shL.position;                           // shoulder, torso space
    const dx = grip.x - S.x, dy = grip.y - S.y, dz = grip.z - S.z;
    const L1 = 0.30, L2 = 0.275;
    const reach = Math.hypot(dx, dy, dz);
    const d = clamp(reach, 0.12, L1 + L2 - 0.02);
    const cosE = (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2);
    const e = Math.acos(clamp(cosE, -1, 1));
    const bend = -(Math.PI - e);                        // elbow curls backwards
    const phi = Math.atan2(L2 * Math.sin(bend), L1 + L2 * Math.cos(bend));
    // swing the chain's plane so its reach vector points at the grip, then tilt it
    const psi = Math.atan2(dx, Math.hypot(dy, dz));
    const aimZ = psi - phi;
    const aimX = Math.atan2(-dz, -dy);
    const kIK = Math.min(1, dt * 45);   // grip must keep up with the blade
    r.shL.rotation.z = lerp(r.shL.rotation.z, aimZ, kIK);
    r.shL.rotation.x = lerp(r.shL.rotation.x, aimX, kIK);
    r.elL.rotation.z = lerp(r.elL.rotation.z, bend, kIK);
  } else {
    r.shL.rotation.z = lerp(r.shL.rotation.z, shLz, k);
    r.shL.rotation.x = lerp(r.shL.rotation.x, shLx, k);
    r.elL.rotation.z = lerp(r.elL.rotation.z, elLz, k);
  }

  // Walking legs are solved from foot targets. They blend in over a few frames
  // (no snap out of the guard stance) and are then exact, so the foot stays put.
  f.walkBlend = f.state === 'walk' ? Math.min(1, (f.walkBlend || 0) + dt * 9) : 0;
  lp.rR = lerp(lp.rR, legRz, kAtk); lp.rL = lerp(lp.rL, legLz, kAtk);
  r.legR.rotation.z = lp.rR; r.legL.rotation.z = lp.rL;
  r.legR.rotation.x = lerp(r.legR.rotation.x, legRx, k);
  r.legL.rotation.x = lerp(r.legL.rotation.x, legLx, k);
  lp.kR = lerp(lp.kR, kneeRz, kAtk); lp.kL = lerp(lp.kL, kneeLz, kAtk);
  r.kneeR.rotation.z = lp.kR; r.kneeL.rotation.z = lp.kL;
  if (f.state === 'walk' && f.onGround) {
    const u = ((f.gaitPhase || 0) / (Math.PI * 2)) % 1;
    const g = gaitShape(Math.abs(f.mv));
    const joint = r.hips.position.y - GAIT.HIP_DROP;
    const w = f.walkBlend;
    const pairs = [[r.legR, r.kneeR, u], [r.legL, r.kneeL, (u + 0.5) % 1]];
    for (let i = 0; i < 2; i++) {
      const t = legAtPhase(pairs[i][2], g);
      const k = legIK(t.x, joint - GAIT.SOLE - t.lift - footGround(f, t.x));
      pairs[i][0].rotation.z = lerp(pairs[i][0].rotation.z, k.rz, w);
      pairs[i][1].rotation.z = lerp(pairs[i][1].rotation.z, k.knee, w);
    }
    // stopping or attacking out of a stride blends on from the stride pose
    lp.rR = r.legR.rotation.z; lp.rL = r.legL.rotation.z;
    lp.kR = r.kneeR.rotation.z; lp.kL = r.kneeL.rotation.z;
  } else if (f.onGround && f.state !== 'ko' && f.state !== 'knockdown' && f.state !== 'getup' && f.state !== 'jump') {
    plantFeet(f, r);
  }

  // hakama, sleeves, obi sash tail, and headband ribbon swing on their own springs
  r.skirt.rotation.x = spring(f.sp.cloth, skirtX, 90, 7, h);
  r.skirt.rotation.z = clamp(-(f.mv || 0) * f.facing * 0.05 + f.sp.lean.v * 0.02, -0.22, 0.22);
  if (r.sodeR) {
    r.sodeR.rotation.z = spring(f.sp.drapeR, -r.shR.rotation.z * 0.75, 110, 8, h);
    r.sodeL.rotation.z = spring(f.sp.drapeL, -r.shL.rotation.z * 0.75, 110, 8, h);
  }
  const windPush = (Weather.wind || 0.4) * (Weather.gust || 1) * 0.14;
  const tailTarget = clamp(-(f.mv || 0) * f.facing * 0.14 - windPush - Math.sin(t * 0.004 + f.x) * 0.08, -0.65, 0.35);
  if (r.obiTail) r.obiTail.rotation.z = spring(f.sp.obiTail, tailTarget, 75, 5.5, h);
  if (r.bandTail) r.bandTail.rotation.z = spring(f.sp.bandTail, tailTarget * 1.25 - 0.1, 88, 5.0, h);
  // real-time ribcage breathing expansion (stronger when low on stamina)
  if (r.chest && !f.dead) {
    const breathAmp = f.stamina < 35 ? 0.032 : 0.014;
    const bx = 1 + breathe * breathAmp;
    r.chest.scale.set(0.7 * bx, 1, 1.12 * (1 + breathe * breathAmp * 0.8));
  }
  // visible fatigue breathing & shoulder slump when stamina runs low
  if (!f.dead && f.stamina < 35 && f.state !== 'attack') {
    const tired = (35 - f.stamina) / 35;
    const gasp = Math.sin(t * 0.0075 + f.x) * tired;
    r.torso.rotation.x += 0.08 * tired + gasp * 0.04;
    r.head.rotation.x += 0.07 * tired + gasp * 0.03;
  }
  // soles stay parallel to the ground while the foot bears weight
  if (r.ankleR) {
    const grounded = f.onGround && f.state !== 'ko';
    r.ankleR.rotation.z = grounded ? -(r.legR.rotation.z + r.kneeR.rotation.z) : 0.2;
    r.ankleL.rotation.z = grounded ? -(r.legL.rotation.z + r.kneeL.rotation.z) : 0.2;
  }
  // a blocked blow makes the blade judder for a moment
  if (f.blockShakeT > 0) wristZ += Math.sin(t * 0.09) * 0.22 * (f.blockShakeT / 0.2);
  if (!r.drop) r.sword.rotation.x = lerp(r.sword.rotation.x, swordSpin, Math.min(1, dt * 22));
  if (!r.drop) r.sword.rotation.z = lerp(r.sword.rotation.z, wristZ, f.state === 'attack' ? kAtk : Math.min(1, dt * 20));
  //
  //

  r.fall.rotation.z = f.state === 'ko' ? fallZ : lerp(r.fall.rotation.z, fallZ, k);
  // Rest the body ON the gravel instead of sinking into it.
  // The rig is rotated rigidly about the feet, so past ~70 degrees the far side
  // of the body (back, shoulder, the back of the skull) swings below y=0 and the
  // opaque floor hides it — the loser looks sliced in half on the ground. A
  // fixed lift can never match every pose, so lift by what the pose actually
  // needs: the lowest body landmark (never the sword, which is dropped and would
  // otherwise hold the whole corpse up in the air) is rested on y=0.
  const down = clamp(fallZ / (Math.PI / 2 - 0.08), 0, 1);
  r.fall.position.y = 0;
  if (down > 0.02) {
    const floor = Physics.sampleGround(f.x, 0).y;
    r.group.updateMatrixWorld(true);
    // only the trunk carries the weight; limbs never prop it up
    const low = lowestContact(r.fallCore) - floor;
    if (low < 0 && isFinite(low)) r.fall.position.y = -low;
    // a limb that would go into the ground is turned at its joint until it lies on it
    if (down > 0.15) {
      for (let i = 0; i < r.fallLimbs.length; i++) {
        const limb = r.fallLimbs[i];
        for (let n = 0; n < 24; n++) {
          limb.joint.updateMatrixWorld(true);
          if (lowestContact(limb.points) >= floor - 0.04) break;
          limb.joint.rotation.z += 0.07;
        }
      }
    }
  }
  // The scabbard is worn through the obi and sticks out behind the hip, so
  // lying down drives its far end through the gravel. Let it swing flat and ride
  // on the hip; done every frame so it returns to the obi when the fighter gets
  // up (up is 0 at rest, which restores the worn position exactly).
  if (r.saya) {
    const th = r.fall.rotation.z, home = r.sayaHome;
    r.saya.rotation.z = lerp(home.rz, home.rz - down * 0.95, down);
    const up = down * 0.19;
    r.saya.position.set(home.x + up * Math.sin(th), home.y + up * Math.cos(th), 0.02);
  }
  r.blob.position.x = -0.85 * down; r.blob.scale.x = 1 + down;
  r.ring.visible = !f.dead;
  if (f.dead) dropSword(f, down, dt);

  // blade whoosh arc
  if (r.arc) {
    r.arc.material.opacity = lerp(r.arc.material.opacity, arc, Math.min(1, dt * 55));
    r.arc.rotation.z = arcRot;
    r.arc.visible = r.arc.material.opacity > 0.01;
  }

  // blade trail ribbon: feed it while the blade is inside the cut
  feedBladeTrail(f, dt);

  r.wound.visible = bloodOn && f.hp < 100;

  // contact shadow follows the body and fades as the fighter leaves the ground
  if (r.contact) {
    r.contact.position.x = f.x;
    const air = clamp(f.y / 1.6, 0, 1);
    r.contact.scale.setScalar(1 - air * 0.35);
    r.contact.material.opacity = 0.8 * (1 - air * 0.65);
  }

  // impact flash: the struck body lights up red for a split second
  if (r.flashMats) {
    const fl = f.flashT > 0 ? Math.pow(f.flashT / 0.16, 1.6) : 0;
    for (let i = 0; i < r.flashMats.length; i++) {
      r.flashMats[i].emissive.setRGB(fl * 0.62, fl * 0.07, fl * 0.05);
    }
  }
  // wet armor and cloth sheen when caught in rain
  if (r.wetMats && typeof Weather !== 'undefined') {
    const wet = Weather.rain || 0;
    for (let i = 0; i < r.wetMats.length; i++) {
      const wm = r.wetMats[i];
      wm.m.roughness = lerp(wm.dry, Math.min(wm.dry, 0.22), wet * 0.72);
    }
  }
}

/* ================= asset pack boot ================= */
/* loads assets/manifest.json, swaps in whatever licensed models it finds, and
   reports the result in Settings. Nothing here is required for the game to run. */
function bootAssets() {
  const el = document.getElementById('assetStatus');
  const paint = () => {
    if (!el) return;
    el.textContent = AssetPack.statusLine();
    el.className = 'asset-status ' + (AssetPack.status === 'ready' && AssetPack.loaded.length ? 'ok'
      : AssetPack.status === 'loading' ? '' : 'warn');
  };
  paint();
  AssetPack.load().then(() => {
    paint();
    const slots = AssetPack.manifest && AssetPack.manifest.models || {};
    const rigs = AssetPack.manifest && AssetPack.manifest.rigs || {};
    ['player', 'enemy'].forEach(who => {
      const role = rigs[who];
      const gltf = role && AssetPack.clips[role];
      const f = Game[who];
      if (!gltf || !f) return;
      const ext = AssetPack.makeRig(gltf, { height: 1.78, yaw: (slots[role] && slots[role].yaw) });
      if (ext && f.attachExternalRig(ext)) console.log('[assets] ' + who + ' now uses ' + role);
    });
  });
}

/* ================= HUD ================= */
function setHpNumber(el, f) {
  if (!el) return;
  const v = Math.max(0, Math.ceil(f.hp));
  const txt = String(v);
  if (el.textContent !== txt) {
    el.textContent = txt;
    el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit');
  }
  const frac = f.hp / (f.maxHp || 100);
  el.classList.toggle('low', frac <= 0.25);
  el.classList.toggle('mid', frac > 0.25 && frac <= 0.5);
}

function updateHUD() {
  const p = Game.player, e = Game.enemy; if (!p) return;
  $('pHp').style.width = (p.hp / p.maxHp * 100) + '%';
  $('eHp').style.width = (e.hp / e.maxHp * 100) + '%';
  $('pHpGhost').style.width = (p.hp / p.maxHp * 100) + '%';
  $('eHpGhost').style.width = (e.hp / e.maxHp * 100) + '%';
  const pBar = $('pHp').parentElement, eBar = $('eHp').parentElement;
  if (pBar) pBar.classList.toggle('low', p.hp / p.maxHp < 0.3);
  if (eBar) eBar.classList.toggle('low', e.hp / e.maxHp < 0.3);
  // health printed as a number: 100 -> 0, colour-coded, punched on damage
  setHpNumber($('pHpNum'), p);
  setHpNumber($('eHpNum'), e);
  $('pSt').style.width = p.stamina + '%';
  $('eSt').style.width = e.stamina + '%';
  const timerEl = $('timer');
  timerEl.textContent = Game.training ? '∞' : Math.ceil(Game.timer);
  timerEl.classList.toggle('low', !Game.training && Game.timer <= 10 && Game.mode === 'fight');
  // red edges only when health is very low (30% or less), beating faster near death
  const danger = clamp((0.3 - p.hp / p.maxHp) / 0.3, 0, 1);
  const beat = Math.sin(performance.now() * (0.005 + danger * 0.004));
  vignette.style.opacity = p.hp <= p.maxHp * 0.3 ? String(clamp(0.45 + danger * 0.45 + beat * 0.1, 0, 1)) : '0';
}

/* ================= Main loop ================= */
let last = performance.now();
let camDist = 7; // smoothed camera distance (auto-fit)
/* damped camera state so nothing snaps: position + look target */
const camState = { x: 0, y: 1.62, z: 9, lx: 0, ly: 1.02, init: false };
let cinematic = null;          // { t, dur, focus, kind }
function startCinematic(kind, focusX, facing) {
  if (kind === 'ko') {
    const winner = Game.player.dead ? Game.enemy : Game.player;
    Replay.mark(focusX, facing, winner.x);
  }
  cinematic = { t: 0, dur: kind === 'ko' ? 3.4 : 1.0, focus: focusX, facing: facing || 1, kind };
  Game.timeScale = 0.35;       // slow motion on the finishing blow
  Game.hitstopT = 0;           // the slow motion replaces the freeze-frame
}
function updateCinematic(dt) {
  if (!cinematic) return;
  cinematic.t += dt;                       // dt here is real time, not slowed time
  if (cinematic.t >= cinematic.dur) { cinematic = null; Game.timeScale = 1; }
}
/* ================= Desktop-only gate =================
   The screen decides, not the player: a touch device, or a viewport too small to
   hold the arena, gets the card; anything bigger gets the game. There is no
   manual override, and while the card is up the render loop does no work at all. */
const MobileGate = {
  MIN_SIDE: 520,          // below this, no device has room for a duel
  MAX_TOUCH_SIDE: 1100,   // a touch device up to this size is a phone/tablet
  up: false, forced: false,
  shouldGate() {
    if (this.forced) return true;
    const w = window.innerWidth || 0, h = window.innerHeight || 0;
    const shortSide = Math.min(w, h);
    if (shortSide < this.MIN_SIDE) return true;        // a tiny window is no arena
    const touch = (typeof window.matchMedia === 'function')
      ? window.matchMedia('(pointer: coarse)').matches : false;
    return touch && shortSide < this.MAX_TOUCH_SIDE;
  },
  evaluate() {
    this.up = this.shouldGate();
    const el = $('mobileGate');
    if (el) el.classList.toggle('show', this.up);
    return this.up;
  }
};
function syncMobileGate() {
  const was = MobileGate.up;
  const up = MobileGate.evaluate();
  if (up && !was && Game.mode !== 'menu') exitToHome();   // shrank mid-fight: leave the match
  if (up) { Sound.stopMusic(); Sound.stopAmbience(); }
  return up;
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('resize', syncMobileGate);
  window.addEventListener('orientationchange', syncMobileGate);
}
/* ?gate=1 previews the card on a desktop, so it can be checked in a browser */
if (typeof location !== 'undefined' && /[?&]gate=1\b/.test(location.search || '')) MobileGate.forced = true;
try { syncMobileGate(); } catch (e) {}

/* ================= Story Intro Cinematic (Chapter 1: The Last Guardian) ================= */
const STORY_DURATION = 36.0;
const STORY_SUBS = [
  { a: 0.4,  b: 3.1,  speaker: '',                  text: 'For generations, the Kingdom of Eldoria lived in peace.' },
  { a: 3.2,  b: 5.9,  speaker: '',                  text: 'Among its finest warriors stood Kael — sworn to protect it, no matter the cost.' },
  { a: 6.5,  b: 9.6,  speaker: '',                  text: 'One night, the ruthless warlord Draven invaded Eldoria.' },
  { a: 9.7,  b: 12.8, speaker: '',                  text: 'Villages burned. Castles fell. And the king was captured.' },
  { a: 13.5, b: 17.2, speaker: 'THE OLD COMMANDER', text: '“The kingdom may fall, but its spirit must never die.”' },
  { a: 17.3, b: 21.1, speaker: 'THE OLD COMMANDER', text: '“You are our last hope. Protect those who cannot protect themselves.”' },
  { a: 22.0, b: 27.4, speaker: 'KAEL',              text: '“They have taken our homes. They have taken our people. But they will never take our honor.”' },
  { a: 28.0, b: 30.8, speaker: 'NARRATOR',          text: '“When kingdoms fall, legends rise. When hope disappears, one warrior remains.”' }
];
const StoryIntro = {
  active: false, t: 0, act: 0, savedArena: 'sunset', savedWeather: 'auto',
  commander: null, fireLight: null, subIdx: -1, drawn: false, titleShown: false,
  start() {
    if (MobileGate.up) return false;
    Sound.ensure(); Sound.click();
    clearTimeout(roundFightT); clearTimeout(roundNextT);
    this.active = true; this.t = 0; this.act = 0; this.subIdx = -1;
    this.drawn = false; this.titleShown = false;
    this.savedArena = arena || Settings.arena || 'sunset';
    this.savedWeather = Weather.mode || Settings.weather || 'auto';
    Game.mode = 'story'; Game.fighting = false; Game.training = false;
    paused = false;
    if (menu) menu.classList.add('hidden');
    if (over) over.classList.add('hidden');
    if (hud) hud.classList.add('hidden');
    $('btnExit').classList.add('hidden');
    $('paused').classList.add('hidden');
    const ov = $('storyOverlay');
    if (ov) { ov.classList.remove('hidden'); ov.classList.remove('retract'); }
    const tc = $('storyTitleCard'); if (tc) tc.classList.add('hidden');
    const sw = $('storySubWrap'); if (sw) sw.classList.add('hidden');
    const fd = $('storyFade'); if (fd) fd.classList.remove('black');
    const pf = $('storyProgressFill'); if (pf) pf.style.width = '0%';
    clearSplat();

    // Act 1 starts in peaceful daylight Eldoria
    setArena('day');
    Weather.setMode('clear');
    if (Game.player) {
      Game.player.reset(-1.8, 1);
      Game.player.state = 'idle';
    }
    if (Game.enemy) {
      Game.enemy.reset(5.4, -1);
      Game.enemy.state = 'idle';
      if (Game.enemy.rig) Game.enemy.rig.group.visible = false;
    }
    // spawn temporary Old Commander rig for Act 3 (removed on finish/skip)
    if (webglOK && scene && !this.commander) {
      this.commander = buildFighter({
        skin: 0xdab090, kimono: 0x3b3532, hakama: 0x26211f, obi: 0xc4a462,
        hair: 0xb8b8be, ring: 0xd7a93a, armor: 0x332b26, crest: false
      });
      this.commander.group.position.set(-0.55, 0, 0.35);
      this.commander.group.rotation.y = Math.PI;
      this.commander.group.visible = false;
      this.commander.fall.rotation.z = Math.PI / 2 - 0.14;
      this.commander.fall.position.y = 0.16;
      if (this.commander.ring) this.commander.ring.visible = false;
      scene.add(this.commander.group);
    }
    if (webglOK && scene && !this.fireLight) {
      this.fireLight = new THREE.PointLight(0xff5a1f, 0, 26, 1.4);
      this.fireLight.position.set(2.5, 4.2, -11);
      scene.add(this.fireLight);
    }
    Sound.startAmbience();
    Sound.startStoryScore();
    return true;
  },
  cleanup() {
    this.active = false;
    Sound.stopStoryScore();
    if (this.commander) {
      if (this.commander.group && this.commander.group.parent) this.commander.group.parent.remove(this.commander.group);
      if (this.commander.contact && this.commander.contact.parent) this.commander.contact.parent.remove(this.commander.contact);
      if (this.commander.trail && this.commander.trail.mesh && this.commander.trail.mesh.parent) {
        this.commander.trail.mesh.parent.remove(this.commander.trail.mesh);
      }
    }
    this.commander = null;
    if (this.fireLight && this.fireLight.parent) {
      this.fireLight.parent.remove(this.fireLight);
    }
    this.fireLight = null;
    if (Game.enemy && Game.enemy.rig) Game.enemy.rig.group.visible = true;
    const ov = $('storyOverlay');
    if (ov) { ov.classList.add('hidden'); ov.classList.remove('retract'); }
    const fd = $('storyFade'); if (fd) fd.classList.remove('black');
    const tc = $('storyTitleCard'); if (tc) tc.classList.add('hidden');
    const sw = $('storySubWrap'); if (sw) sw.classList.add('hidden');
    setArena(this.savedArena);
    Weather.setMode(this.savedWeather);
  },
  skip() {
    if (!this.active) return;
    this.cleanup();
    startMatch();
  },
  finish() {
    if (!this.active) return;
    this.cleanup();
    startMatch();
  },
  update(dt, now) {
    if (!this.active) return;
    this.t += dt;
    const t = this.t;
    const pf = $('storyProgressFill');
    if (pf) pf.style.width = clamp((t / STORY_DURATION) * 100, 0, 100) + '%';

    // Dip-to-black transitions between acts
    const fd = $('storyFade');
    if (fd) {
      const dark = (t > 5.85 && t < 6.45) || (t > 12.8 && t < 13.45) || (t > 21.1 && t < 21.75) || (t > 34.8);
      fd.classList.toggle('black', dark);
    }

    // Subtitles
    let idx = -1;
    for (let i = 0; i < STORY_SUBS.length; i++) {
      if (t >= STORY_SUBS[i].a && t <= STORY_SUBS[i].b) { idx = i; break; }
    }
    if (idx !== this.subIdx) {
      this.subIdx = idx;
      const sw = $('storySubWrap'), sp = $('storySpeaker'), tx = $('storySubText');
      if (sw && sp && tx) {
        if (idx < 0) sw.classList.add('hidden');
        else {
          sp.textContent = STORY_SUBS[idx].speaker;
          sp.style.display = STORY_SUBS[idx].speaker ? '' : 'none';
          tx.textContent = STORY_SUBS[idx].text;
          sw.classList.remove('hidden');
        }
      }
    }

    const p = Game.player, e = Game.enemy;
    // Act 1 (0–6s): Peaceful Eldoria
    if (t < 6.2) {
      if (this.act !== 1) { this.act = 1; }
      const q = clamp(t / 6.2, 0, 1);
      if (camera) {
        camera.position.set(lerp(-5.8, -1.2, q), lerp(3.1, 1.85, q), lerp(14.5, 8.6, q));
        camera.lookAt(lerp(0, -1.6, q), lerp(1.9, 1.15, q), lerp(-10, -2, q));
      }
    }
    // Act 2 (6.2–13.1s): Draven's invasion & burning kingdom
    else if (t < 13.1) {
      if (this.act !== 2) {
        this.act = 2;
        setArena('sunset');
        Sound.storyBrass(82.4, 3.6, 0.25);
        Sound.thunder();
        if (e) { e.reset(3.2, -1); if (e.rig) e.rig.group.visible = true; e.state = 'walk'; e.vx = -0.35; }
        if (p && p.rig) p.rig.group.visible = false;
      }
      const q = clamp((t - 6.2) / 6.9, 0, 1);
      if (this.fireLight) this.fireLight.intensity = 2.6 + Math.sin(now * 0.011) * 0.7;
      if (Math.random() < 0.45) {
        spawnP(rand(-10, 10), 0.3, rand(-14, -4), rand(-0.6, 0.6), rand(1.4, 3.2), rand(-0.4, 0.4), rand(0.9, 1.8), 1.0, rand(0.32, 0.65), 0.08, false);
      }
      if (camera) {
        camera.position.set(lerp(4.6, 1.2, q) + Math.sin(now * 0.004) * 0.04, lerp(2.2, 1.45, q), lerp(10.5, 5.4, q));
        camera.lookAt(e ? e.x : 2.2, 1.15, -1.5);
      }
    }
    // Act 3 (13.1–21.4s): Ruins & The Old Commander's final words
    else if (t < 21.4) {
      if (this.act !== 3) {
        this.act = 3;
        setArena('night');
        Weather.setMode('rain');
        Sound.storyBrass(110, 2.4, 0.14);
        if (p) { p.reset(-2.0, 1); p.state = 'crouch'; if (p.rig) p.rig.group.visible = true; }
        if (e && e.rig) e.rig.group.visible = false;
        if (this.commander) this.commander.group.visible = true;
      }
      const q = clamp((t - 13.1) / 8.3, 0, 1);
      if (this.fireLight) this.fireLight.intensity = 1.6 + Math.sin(now * 0.009) * 0.4;
      if (camera) {
        camera.position.set(lerp(-3.2, -1.1, q), lerp(1.6, 1.05, q), lerp(4.8, 3.1, q));
        camera.lookAt(-1.25, 0.72, 0.15);
      }
    }
    // Act 4 (21.4–27.7s): Kael rises, draws royal katana & swears his oath
    else if (t < 27.7) {
      if (this.act !== 4) {
        this.act = 4;
        setArena('sunset');
        Weather.setMode('clear');
        if (this.commander) this.commander.group.visible = false;
        if (p) { p.reset(-1.8, 1); p.state = 'idle'; if (p.rig) p.rig.group.visible = true; }
        if (e) { e.reset(2.8, -1); if (e.rig) e.rig.group.visible = true; e.state = 'idle'; }
        Sound.storyBrass(146.83, 3.2, 0.22);
      }
      if (!this.drawn && t > 24.4 && p) {
        this.drawn = true;
        p.startDraw();
      }
      const q = clamp((t - 21.4) / 6.3, 0, 1);
      if (this.fireLight) this.fireLight.intensity = 2.2 + Math.sin(now * 0.01) * 0.55;
      if (Math.random() < 0.35) {
        spawnP(rand(-7, 7), 0.2, rand(-9, 1), rand(-0.4, 0.4), rand(1.1, 2.6), rand(-0.3, 0.3), rand(0.9, 1.7), 1.0, rand(0.4, 0.72), 0.14, false);
      }
      if (camera) {
        const ang = lerp(-0.85, 0.35, q);
        const rad = lerp(3.6, 2.9, q);
        camera.position.set(-1.8 + Math.sin(ang) * rad, lerp(1.05, 1.38, q), Math.cos(ang) * rad);
        camera.lookAt(-1.8, 1.15, 0);
      }
    }
    // Act 5 (27.7–33.6s): Narrator + THE LAST WAR Title Reveal
    else if (t < 33.6) {
      if (this.act !== 5) {
        this.act = 5;
        Sound.storyTaiko();
        Sound.storyBrass(73.42, 4.2, 0.28);
      }
      if (!this.titleShown && t > 30.8) {
        this.titleShown = true;
        Sound.storyTaiko();
        const tc = $('storyTitleCard'); if (tc) tc.classList.remove('hidden');
      }
      const q = clamp((t - 27.7) / 5.9, 0, 1);
      if (camera) {
        camera.position.set(0.3 + Math.sin(q * Math.PI) * 0.35, 1.55, lerp(8.4, 6.8, q));
        camera.lookAt(0.3, 1.15, 0);
      }
    }
    // Act 6 (33.6–36.0s): Letterbox retracts, smooth handoff into duel
    else {
      if (this.act !== 6) {
        this.act = 6;
        const ov = $('storyOverlay'); if (ov) ov.classList.add('retract');
        const tc = $('storyTitleCard'); if (tc) tc.classList.add('hidden');
      }
      const q = clamp((t - 33.6) / 2.4, 0, 1);
      if (camera) {
        camera.position.set(lerp(0.3, 0, q), lerp(1.55, 1.62, q), lerp(6.8, 7.6, q));
        camera.lookAt(0, lerp(1.15, 1.02, q), 0);
      }
    }

    if (t >= STORY_DURATION) this.finish();
  }
};
const btnStory = $('btnStory');
if (btnStory) btnStory.addEventListener('click', () => StoryIntro.start());
const btnSkipStory = $('btnSkipStory');
if (btnSkipStory) btnSkipStory.addEventListener('click', () => StoryIntro.skip());

/* bodies are solid; if one is pinned on a wall the other takes all of the push */
function separateFighters(a, b) {
  if (a.dead || b.dead || Math.abs(a.x - b.x) >= 0.55) return;
  const dir = a.x < b.x ? -1 : 1;
  const push = (0.55 - Math.abs(a.x - b.x)) / 2;
  a.x = clamp(a.x + dir * push, -8.5, 8.5);
  b.x = clamp(a.x - dir * 0.55, -8.5, 8.5);
  a.x = clamp(b.x + dir * 0.55, -8.5, 8.5);
  a.syncRig(); b.syncRig();
}
function loop(now) {
  requestAnimationFrame(loop);
  if (framesRendered >= 3 && Loader.phase === 'loading') Loader.hide();   // a few real frames, then reveal the dojo
  if (MobileGate.up) return;          // phones/tablets: no rendering at all
  if (!webglOK) return;
  let dt = Math.min(0.033, Math.max(0, (now - last) / 1000)); last = now; // never negative/huge
  const realDt = dt;
  if (Game.timeScale && Game.timeScale !== 1) dt *= Game.timeScale;
  updateCinematic(realDt);
  if (!paused) Ambience.update(realDt);
  if (Game.mode === 'replay') {
    cinematic = null; Game.timeScale = 1; Game.hitstopT = 0;
    const step = Replay.update(realDt);
    if (Replay.active) {
      updateParticles(step); updatePetals(now, step); updateEmbers(step, now); Weather.update(step, now);
      Lens.render(); framesRendered++;
      return;
    }
  }
  updateFocus(realDt);
  if (typeof AdaptivePerf !== 'undefined') AdaptivePerf.sample(realDt);
  if (paused) { Lens.render(); return; }
  Game.time += dt;
  if (Game.hitstopT > 0) { Game.hitstopT -= dt; Lens.render(); return; }

  if (Game.mode === 'fight' || Game.mode === 'intro' || Game.mode === 'roundEnd') {
    readPlayerInput();
    Physics.stepAccumulator(dt, fdt => {
      Game.ai.update(fdt, Game.player);
      Tutorial.update(fdt);
      Game.player.update(fdt, Game.enemy);
      Game.enemy.update(fdt, Game.player);
      Breakables.update(fdt);
      Projectiles.update(fdt);
      separateFighters(Game.player, Game.enemy);
    });
    if (Game.mode === 'fight') {
      if (Game.enemy.dead) endRound('player');
      else if (Game.player.dead) endRound('enemy');
      else {
        Game.timerAcc += dt;
        if (Game.timerAcc >= 1) { Game.timerAcc -= 1; Game.timer--; if (Game.timer <= 0) endRound(Game.player.hp >= Game.enemy.hp ? 'player' : 'enemy'); }
      }
    }
  } else if (Game.mode === 'over') {
    // the result card is up, but a falling body still has to reach the ground
    Game.player.vx = 0; Game.enemy.vx = 0;
    Physics.stepAccumulator(dt, fdt => {
      Game.player.update(fdt, Game.enemy);
      Game.enemy.update(fdt, Game.player);
    });
    Breakables.update(dt);
    Projectiles.update(dt);
  } else {
    Game.player.stateT += dt; Game.enemy.stateT += dt;
    Breakables.update(dt);
    Projectiles.update(dt);
  }

  poseFighter(Game.player, now, dt);
  poseFighter(Game.enemy, now, dt);
  if (Game.mode === 'fight' || Game.mode === 'roundEnd' || Game.mode === 'over') Replay.record();
  updateParticles(dt);
  updatePetals(now, dt);
  updateEmbers(dt, now);
  Weather.update(dt, now);
  Crowd.update(dt, now);
  if (scene.userData.clouds) {
    const breeze = (Weather.wind || 0.5) * (Weather.gust || 1);
    for (let i = 0; i < scene.userData.clouds.length; i++) {
      const cl = scene.userData.clouds[i];
      cl.position.x += (cl.userData.drift || 0.4) * breeze * dt;
      if (cl.position.x > 95) cl.position.x = -95;
    }
    // the valley mist creeps along with the cloud shadow, only much slower
    const mists = scene.userData.mists;
    if (mists) {
      for (let i = 0; i < mists.length; i++) {
        const mi = mists[i];
        mi.position.x += (mi.userData.drift || 0.5) * breeze * 0.35 * dt;
        if (mi.position.x > 66) mi.position.x = -66;
      }
    }
  }

  // Cinematic Story Intro (Chapter 1: The Last Guardian)
  if (Game.mode === 'story' && StoryIntro.active) {
    StoryIntro.update(realDt, now);
    camState.init = false; cinematic = null; Game.timeScale = 1;
    Lens.render();
    framesRendered++;
    return;
  }

  // Home page / match over: slow cinematic drift across the dojo
  if (Game.mode === 'menu' || Game.mode === 'over') {
    const aspect = camera.aspect || 16 / 9;
    const wide = aspect > 1.25;
    // Wide screens: keep the whole dojo in the right half, clear of the title card.
    // Portrait: centre it.
    const halfW = wide ? 6.8 : 3.0;
    const homeDist = clamp(halfW / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect), wide ? 8 : 6.6, 22);
    const lookX = wide ? -halfW * 0.5 : 0;
    const sway = Math.sin(now * 0.00016) * (wide ? 2.1 : 1.2);
    const pv = ArmouryPreview;
    // Ease the close-up in/out so the camera never pops when the Armoury opens/closes
    pv.blend += ((pv.active ? 1 : 0) - pv.blend) * Math.min(1, realDt * 4);
    if (pv.blend <= 0.001 && !pv.active) {
      camera.position.set(lookX + sway, 1.72 + Math.sin(now * 0.00021) * 0.09, homeDist);
      camera.lookAt(lookX, 1.12, -1.2);
    } else {
      pv.spin += realDt * 0.55 * pv.blend;   // slow turntable
      const px = (Game.player && Game.player.x) || -2.2;
      // Shift both the camera and its target sideways so the fighter renders clear of the docked panel
      const pan = aspect > 1.7 ? 1.35 : (aspect > 1.25 ? 1.0 : 0);
      pv.homePos.set(lookX + sway, 1.72 + Math.sin(now * 0.00021) * 0.09, homeDist);
      pv.homeLook.set(lookX, 1.12, -1.2);
      pv.pos.set(px + pan + Math.sin(now * 0.00042) * 0.05, 1.42 + Math.sin(now * 0.00021) * 0.03, 3.05);
      pv.look.set(px + pan, 1.02, 0);
      const e = pv.blend * pv.blend * (3 - 2 * pv.blend);   // smoothstep
      pv.homePos.lerp(pv.pos, e);
      pv.homeLook.lerp(pv.look, e);
      camera.position.copy(pv.homePos);
      camera.lookAt(pv.homeLook);
    }
    if (Game.player) Game.player.syncRig();   // applies the turntable rotation to the rig
    if (Game.enemy) Game.enemy.syncRig();
    camState.init = false; cinematic = null; Game.timeScale = 1;
    Lens.render();
    framesRendered++;
    updateHUD();
    return;
  }

  // Camera follow + shake
  const midX = (Game.player.x + Game.enemy.x) / 2;
  // Auto-fit: distance is derived from how far apart the fighters are, so both
  // are always inside the frame no matter the window aspect ratio.
  const spread = Math.abs(Game.player.x - Game.enemy.x) / 2 + 1.6;
  const needed = clamp(spread / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.aspect || 16 / 9)), 5.9, 30);   // 30: a narrow window at full arena separation
  camDist += (needed - camDist) * Math.min(1, dt * 4); // smooth dolly, no snapping
  let cx = midX * 0.9, cy = 1.62, cz = camDist;   // eye level
  let lookX = midX * 0.9, lookY = 1.02;
  cx += Math.sin(now * 0.00071) * 0.022;            // slight handheld drift
  cy += Math.sin(now * 0.00113 + 1.3) * 0.016;

  // push in while a blade is moving, pull back the rest of the time
  const anyAttacking = Game.player.state === 'attack' || Game.enemy.state === 'attack';
  const dist2 = Math.abs(Game.player.x - Game.enemy.x);
  const push = anyAttacking ? 0.85 : 0;
  const spreadBoost = clamp((dist2 - 1.6) * 0.6, 0, 2.4);
  cz = clamp(cz - push + spreadBoost, 5.4, 30);

  // finisher: camera drops to the ground and watches the body come down
  if (cinematic) {
    const k = clamp(cinematic.t / cinematic.dur, 0, 1);
    const narrow = (camera.aspect || 1.78) < 1;
    const ang = -0.42 + k * 0.5;
    const rad = (narrow ? 5.2 : 3.1) - k * 0.35;
    const bodyX = cinematic.focus - cinematic.facing * 0.7 * Math.min(1, k * 2.2);
    cx = bodyX + Math.sin(ang) * rad;
    cz = Math.cos(ang) * rad;
    cy = 0.3 + k * 0.12;                        // just above the gravel
    lookX = bodyX; lookY = 0.75 - 0.5 * Math.min(1, k * 2);
  }

  if (Game.shakeMag > 0.002) {
    cx += rand(-Game.shakeMag, Game.shakeMag); cy += rand(-Game.shakeMag, Game.shakeMag) * 0.6;
    Game.shakeMag *= Math.pow(0.001, dt);
  }

  // damped follow (critically damped, frame-rate independent)
  const follow = cinematic ? 1 : 1 - Math.exp(-8 * dt);
  if (!camState.init) { camState.x = cx; camState.y = cy; camState.z = cz; camState.lx = lookX; camState.ly = lookY; camState.init = true; }
  camState.x += (cx - camState.x) * follow;
  camState.y += (cy - camState.y) * follow;
  camState.z += (cz - camState.z) * follow;
  camState.lx += (lookX - camState.lx) * (cinematic ? 1 : 1 - Math.exp(-10 * dt));
  camState.ly += (lookY - camState.ly) * (cinematic ? 1 : 1 - Math.exp(-10 * dt));
  camera.position.set(camState.x, camState.y, camState.z);
  camera.lookAt(camState.lx, camState.ly, 0);

  // smooth camera FOV punch on heavy impacts, parries, clashes, and KO blows
  const baseFov = (camera.aspect || 16 / 9) < 1 ? 58 : 44;
  if (Game.fovKick > 0.01) {
    Game.fovKick *= Math.pow(0.002, realDt);
    camera.fov = baseFov - Game.fovKick;
    camera.updateProjectionMatrix();
  } else if (Math.abs(camera.fov - baseFov) > 0.05) {
    Game.fovKick = 0;
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
  }

  // keep the tightened shadow frustum centered on both fighters + subtle candle flicker on lanterns
  const L = scene.userData.lights;
  if (L) {
    if (L.sun && L.sun.target) {
      L.sun.target.position.set(midX, 0.8, 0);
      L.sun.position.set(midX + 12, 14, 7);
    }
    const baseL = (ARENAS[arena] || ARENAS.sunset).lantern || 1.0;
    const flick = 1 + Math.sin(now * 0.009) * 0.07 + Math.sin(now * 0.023 + 1.4) * 0.04;
    if (L.lantern) L.lantern.intensity = baseL * flick;
    if (L.lanternR) L.lanternR.intensity = baseL * (1 + Math.sin(now * 0.011 + 2.2) * 0.07 + Math.sin(now * 0.021) * 0.04);
  }

  Lens.render();
  framesRendered++;
  updateHUD();
}
/* ================= Depth of field =================
   Softens whatever is behind the fighters, like a camera lens, so they stand out
   from the crowd and scenery. Skipped on Low quality and without WebGL2. */
const Lens = {
  focusAt: 0,
  target: null, quad: null, cam: null, size: null,
  init() {
    if (!renderer.capabilities || !renderer.capabilities.isWebGL2) return false;
    this.size = new THREE.Vector2();
    this.target = new THREE.WebGLRenderTarget(4, 4);
    this.target.texture.encoding = THREE.sRGBEncoding;   // tone-mapped, display-ready pixels
    this.target.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    const mat = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: this.target.texture }, tDepth: { value: this.target.depthTexture },
        texel: { value: new THREE.Vector2() }, near: { value: 0.1 }, far: { value: 200 },
        focus: { value: 8 }, radius: { value: 4 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: [
        'uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 texel;',
        'uniform float near, far, focus, radius; varying vec2 vUv;',
        'float blurAt(vec2 uv){ float d = texture2D(tDepth, uv).x;',
        '  float z = (near * far) / (far - d * (far - near));',
        '  return smoothstep(focus + 2.0, focus + 14.0, z); }',
        'void main(){',
        '  float b = blurAt(vUv); vec3 sum = texture2D(tColor, vUv).rgb; float n = 1.0;',
        '  for (int i = 1; i <= 16; i++) {',
        '    float a = float(i) * 2.39996; float r = sqrt(float(i) / 16.0) * radius * b;',
        '    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * texel;',
        '    float w = blurAt(uv);',   // sharp foreground must not bleed into the blur
        '    sum += texture2D(tColor, uv).rgb * w; n += w; }',
        '  gl_FragColor = vec4(sum / n, 1.0); }'
      ].join('\n'),
      depthTest: false, depthWrite: false
    });
    this.quad = new THREE.Scene();
    this.quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
    this.mat = mat;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    return true;
  },
  render() {
    if (quality === 'low' || (!this.target && !this.init())) { renderer.render(scene, camera); return; }
    renderer.getDrawingBufferSize(this.size);
    const w = Math.round(this.size.x * 1.25), h = Math.round(this.size.y * 1.25);  // supersample for clean edges
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    const u = this.mat.uniforms;
    u.texel.value.set(1 / w, 1 / h);
    u.radius.value = h * 0.006;
    u.near.value = camera.near; u.far.value = camera.far;
    u.focus.value = this.focusAt || Math.hypot(camera.position.z, camera.position.x - (Game.player && Game.enemy ? (Game.player.x + Game.enemy.x) / 2 : 0));
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.cam);
  }
};

/* ---- Boot: nothing may prevent the render loop from starting ---- */
let framesRendered = 0;
function boot() {
  try { resizeRenderer(); } catch (e) { console.warn('resize failed', e); }
  if (!webglOK || MobileGate.up) { Loader.finish(); return; }
  Loader.setTarget(0.68);   // entering the render loop
  try { frameCamera(); } catch (e) {}
  try { RapierWorld.init().then(() => Loader.setTarget(0.82)); } catch (e) { Loader.setTarget(0.82); }
  requestAnimationFrame(loop);
}
// Keep the canvas correctly sized inside iframes / on mobile URL-bar changes
if (window.ResizeObserver) {
  try { new ResizeObserver(() => resizeRenderer()).observe(canvas); } catch (e) {}
}
window.addEventListener('error', (ev) => {
  if (framesRendered > 0) return; // game is running fine, don't cover it
  if (typeof Loader !== 'undefined') Loader.finish();   // let the error card be seen
  const box = document.getElementById('webglError');
  if (box) {
    box.classList.remove('hidden');
    box.textContent = '⚠️ Game error: ' + (ev.message || 'unknown') + ' — please reload the page.';
  }
});
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot);
else boot();

// Watchdog: if nothing rendered shortly after load, say so instead of showing an empty arena
setTimeout(() => {
  if (framesRendered > 0 || !webglOK) return;
  if (typeof Loader !== 'undefined') Loader.finish();   // let the watchdog card be seen
  const box = document.getElementById('webglError');
  if (box) {
    box.classList.remove('hidden');
    box.textContent = '⚠️ The 3D arena could not start (render loop did not run). Please reload, or try another browser.';
  }
}, 1500);
window.lastWarReady = true;   // tells the page's failsafe that the script arrived and ran
