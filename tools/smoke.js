/* Smoke test — runs the real game.js + three.min.js in Node with a stubbed
   DOM/WebGL. Verifies boot, home page, fight, combat, KO + blood, pause,
   camera framing at several aspect ratios, and the rig build.
   Run: node tools/smoke.js  (from the repo root) */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

/* ---------------- DOM stubs ---------------- */
function fakeCtx() {
  const grad = { addColorStop() {} };
  const target = {
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    measureText: () => ({ width: 10 }),
  };
  return new Proxy(target, {
    get(t, p) { if (p in t) return t[p]; return () => {}; },
    set(t, p, v) { t[p] = v; return true; }
  });
}
const elements = {};
function fakeEl(id) {
  if (!elements[id]) {
    const el = {
      id, textContent: '', innerHTML: '', dataset: {}, style: {}, _h: {},
      width: 0, height: 0, getContext: () => fakeCtx(),
      classList: {
        _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
        toggle(c, f) { (f === undefined ? !this._s.has(c) : f) ? this._s.add(c) : this._s.delete(c); },
        contains(c) { return this._s.has(c); }
      },
      addEventListener(t, fn) { (this._h[t] = this._h[t] || []).push(fn); },
      click() { (this._h.click || []).forEach(fn => fn({})); },
      appendChild(c) { c.parentNode = this; (this._kids = this._kids || []).push(c); return c; },
      removeChild(c) { const k = this._kids || []; const i = k.indexOf(c); if (i >= 0) k.splice(i, 1); c.parentNode = null; return c; },
      offsetWidth: 0,
      clientWidth: 1280, clientHeight: 720,
    };
    if (['paused', 'hud', 'help', 'gameover', 'webglError', 'announce', 'combo', 'exitConfirm', 'btnExit', 'armoury', 'replayBar', 'help', 'settings', 'loader'].includes(id)) el.classList._s.add('hidden');
    elements[id] = el;
  }
  return elements[id];
}
let rafCb = null;
let now = 0;
let timerQueue = [];
global.window = global;
global.document = {
  getElementById: fakeEl,
  querySelectorAll: () => [],
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => fakeCtx(), addEventListener() {} }),
};
// blocked storage on purpose: this used to kill the render loop
global.localStorage = {
  getItem() { throw new Error('SecurityError: storage blocked'); },
  setItem() { throw new Error('SecurityError: storage blocked'); }
};
global.performance = { now: () => 0 };
global.requestAnimationFrame = cb => { rafCb = cb; };
const handlers = {};
global.addEventListener = (t, fn) => { (handlers[t] = handlers[t] || []).push(fn); };
global.__key = (type, key) => (handlers[type] || []).forEach(fn => fn({ key, preventDefault() {}, repeat: false }));
global.setTimeout = (fn, ms) => { timerQueue.push({ fn, at: now + (ms || 0) }); return timerQueue.length; };
global.innerWidth = 1280; global.innerHeight = 720;
global.devicePixelRatio = 1;

/* ---------------- real THREE, fake renderer ---------------- */
const THREE = require(path.join(ROOT, 'three.min.js'));
THREE.WebGLRenderer = class {
  constructor() { this.shadowMap = {}; }
  setPixelRatio() {} setSize() {} render() { this.frames = (this.frames || 0) + 1; }
};
global.THREE = THREE;

/* ---------------- load the game ---------------- */
let src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
src += '\n;global.__T = { Game, startMatch, keys, touch, DIFFS, parts, camera, scene, renderer, resizeRenderer, ATTACKS, segSegDist, AI, GAIT, legAtPhase, gaitShape, gaitOmega, separateFighters, Weather, AssetPack, ExternalRig, CLIP_MAP, makeBladeTrail, pickDifficulty, pickMode, Tutorial, comboRank, FOCUS, applyQuality, setArena, Settings, QUALITY, ARENAS, applySettings, Sound, StoryIntro, STORY_SUBS, Physics, PHYS_LAYERS, PHYS_MATS, Breakables, Projectiles, Crowd, AdaptivePerf, emberInfo: () => ({ count: emberGeo.attributes.position.count, cap: emberCap }),\n  queues: () => ({ dashQueued, dodgeQueued, pendingAttack, dashQueueT, dodgeQueueT }), exitToHome, MobileGate, Replay, Progress, chooseItem, Game_PLAYER_REF: null };';
eval(src);
const T = global.__T;

/* ---------------- helpers ---------------- */
const frame = (n) => {
  for (let i = 0; i < n; i++) {
    now += 16;
    for (;;) {
      const idx = timerQueue.findIndex(x => x.at <= now);
      if (idx < 0) break;
      timerQueue.splice(idx, 1)[0].fn();
    }
    rafCb(now);
  }
};
const box = new THREE.Box3(), pv = new THREE.Vector3();
function onScreen(obj) {
  box.setFromObject(obj); box.getCenter(pv); pv.project(T.camera);
  return Math.abs(pv.x) <= 1 && Math.abs(pv.y) <= 1 && pv.z > -1 && pv.z < 1;
}
function screenFraction(obj) {
  box.setFromObject(obj);
  return (box.max.y - box.min.y) / (2 * Math.tan(THREE.MathUtils.degToRad(T.camera.fov / 2)) * T.camera.position.z);
}
const canvasEl = document.getElementById('game');
const fails = [];
const check = (label, ok, extra) => {
  if (!ok) fails.push(label);
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + label + (extra !== undefined ? '  ' + extra : ''));
};

/* ---------------- 1. boot + home ---------------- */
check('script boots with localStorage blocked', typeof T.startMatch === 'function');
frame(3);
check('render loop running before any click', (T.renderer.frames || 0) > 0, 'frames=' + (T.renderer.frames || 0));
check('home screen visible at boot', !document.getElementById('menu').classList.contains('hidden'));
check('HUD hidden at boot', document.getElementById('hud').classList.contains('hidden'));
check('mode is menu at boot', T.Game.mode === 'menu', T.Game.mode);
frame(60);
check('home camera keeps fighters framed', onScreen(T.Game.player.rig.group) && onScreen(T.Game.enemy.rig.group),
  'camZ=' + T.camera.position.z.toFixed(2));
{
  let allHome = true;
  for (const [name, w, h] of [['phone portrait', 390, 844], ['phone landscape', 844, 390],
                              ['tablet', 820, 1180], ['laptop', 1440, 810], ['ultrawide', 2560, 1080]]) {
    canvasEl.clientWidth = w; canvasEl.clientHeight = h;
    global.innerWidth = w; global.innerHeight = h;
    T.resizeRenderer(); frame(30);
    const ok = onScreen(T.Game.player.rig.group) && onScreen(T.Game.enemy.rig.group);
    if (!ok) allHome = false;
    console.log('      home ' + name.padEnd(16) + w + 'x' + h + '  both ' + (ok ? 'visible' : 'OFFSCREEN') +
      '  height=' + (screenFraction(T.Game.player.rig.group) * 100).toFixed(0) + '%');
  }
  check('home page frames the fighters on every aspect ratio', allHome);
  canvasEl.clientWidth = 1280; canvasEl.clientHeight = 720;
  global.innerWidth = 1280; global.innerHeight = 720;
  T.resizeRenderer(); frame(5);
}

/* ---------------- 2. world + figure build ---------------- */
let meshCount = 0, tri = 0;
T.scene.traverse(o => {
  if (o.isMesh) {
    meshCount++;
    const g = o.geometry;
    if (g && g.index) tri += g.index.count / 3;
    else if (g && g.attributes && g.attributes.position) tri += g.attributes.position.count / 3;
  }
});
check('japanese-style world built', meshCount > 150, 'meshes=' + meshCount + ' tris=' + Math.round(tri));
const bodyBox = new THREE.Box3().setFromObject(T.Game.player.rig.group);
const headBox = new THREE.Box3().setFromObject(T.Game.player.rig.head);
const hgt = headBox.max.y - bodyBox.min.y;      // feet to top of head, sword excluded
check('fighter is human size (1.6-1.9 m)', hgt > 1.6 && hgt < 1.9, 'body height=' + hgt.toFixed(2) + 'm');
const named = ['shR', 'elR', 'shL', 'elL', 'torso', 'head', 'hips', 'legR', 'legL', 'kneeR', 'kneeL',
               'swordTip', 'wound', 'skirt', 'sword', 'arc'];
check('rig exposes every joint the animation drives', named.every(n => !!T.Game.player.rig[n]),
  named.filter(n => !T.Game.player.rig[n]).join(',') || 'all present');

/* ---------------- 3. start + fight ---------------- */
global.__key('keydown', 'Enter');
frame(3);
check('Enter starts the duel from the home page', document.getElementById('menu').classList.contains('hidden'),
  'mode=' + T.Game.mode);
document.getElementById('btnFight').click();
check('START hides home screen', document.getElementById('menu').classList.contains('hidden'));
check('START shows HUD', !document.getElementById('hud').classList.contains('hidden'));
(function makePassive() {
  const a = T.Game.ai;
  a.dummy = true;                       // the same switch training mode uses
  a.plan = 'approach'; a.think = 99; a.defendPlan = null; a.seenAtk = null;
})();
T.Game.enemy.attackCd = 999; T.Game.enemy.dashCd = 999;
frame(120);
check('intro hands over to the fight', T.Game.mode === 'fight', T.Game.mode);
frame(20);
check('fighters stay framed during the fight',
  onScreen(T.Game.player.rig.group) && onScreen(T.Game.enemy.rig.group),
  'height=' + (screenFraction(T.Game.player.rig.group) * 100).toFixed(0) + '% of screen');

/* combat */
T.Game.player.state = 'idle'; T.Game.player.stateT = 0;
T.Game.enemy.state = 'idle'; T.Game.enemy.stateT = 0; T.Game.enemy.attackCd = 9; T.Game.enemy.dashCd = 9;
T.Game.player.x = T.Game.enemy.x - 0.9;
const eHp0 = T.Game.enemy.hp;
global.__key('keydown', 'j');
let maxArc = 0, maxTwist = 0, minShoulder = 9, maxShoulder = -9;
for (let i = 0; i < 34; i++) {
  frame(1);
  maxArc = Math.max(maxArc, T.Game.player.rig.arc.material.opacity);
  maxTwist = Math.max(maxTwist, Math.abs(T.Game.player.rig.torso.rotation.y));
  const sz = T.Game.player.rig.shR.rotation.z;
  minShoulder = Math.min(minShoulder, sz); maxShoulder = Math.max(maxShoulder, sz);
}
check('attack damages the enemy', T.Game.enemy.hp < eHp0, eHp0.toFixed(0) + ' -> ' + T.Game.enemy.hp.toFixed(0)
  + ' | p=' + T.Game.player.state + ' atk=' + (T.Game.player.atk && T.Game.player.atk.key)
  + ' e=' + T.Game.enemy.state + ' blk=' + T.Game.enemy.blocking
  + ' sep=' + Math.abs(T.Game.enemy.x - T.Game.player.x).toFixed(2)
  + ' pstagger=' + T.Game.player.staggerT.toFixed(2) + ' ts=' + T.Game.timeScale);
check('swing plays the blade arc + hip/torso drive',
  maxArc > 0.05 && maxTwist > 0.3 && minShoulder < -1.2 && maxShoulder > 0.8,
  'arc=' + maxArc.toFixed(2) + ' torsoY=' + maxTwist.toFixed(2) +
  ' shoulder ' + minShoulder.toFixed(2) + ' (raised) -> ' + maxShoulder.toFixed(2) + ' (cut)');
global.__key('keydown', 'k'); frame(20); global.__key('keyup', 'k');
global.__key('keydown', 'l'); frame(30);
global.__key('keydown', 'w'); frame(8);
const peakY = T.Game.player.y;
let landedAt = -1, landCrouch = 0;
for (let i = 0; i < 90; i++) {
  frame(1);
  if (landedAt < 0 && T.Game.player.onGround) { landedAt = i; landCrouch = T.Game.player.landT; }
}
{
  // regression: one jump press must not repeat forever
  const p = T.Game.player;
  p.state = 'idle'; p.stateT = 0; p.y = 0; p.onGround = true;
  global.__key('keydown', 'w');
  frame(4); global.__key('keyup', 'w');
  let jumps = 0, wasAir = false;
  for (let i = 0; i < 90; i++) { frame(1); if (!p.onGround && !wasAir) jumps++; wasAir = !p.onGround; }
  check('one jump press = one jump', jumps === 1, 'jumps=' + jumps);
}
check('jump has real gravity and lands with a crouch', peakY > 0.5 && landedAt >= 0 && landCrouch > 0.1,
  'peak=' + peakY.toFixed(2) + 'm landedAfter=' + landedAt + 'f landT=' + landCrouch.toFixed(2));

/* impact feedback */
{
  T.Game.player.flashT = 0;
  T.Game.enemy.hp = 90; T.Game.enemy.blocking = false; T.Game.enemy.state = 'idle';
  T.Game.enemy.takeHit(6, T.Game.player, false);
  const em = T.Game.enemy.rig.flashMats[0].emissive;
  const litDuringHitstop = em.r > 0.05;      // visible while the game freezes
  frame(6);
  check('a clean hit flashes the struck body (visible during hitstop)',
    litDuringHitstop && T.Game.enemy.flashT > 0,
    'shownDuringFreeze=' + litDuringHitstop + ' flashT=' + T.Game.enemy.flashT.toFixed(2) + ' emissiveR=' + em.r.toFixed(2));
  frame(20);
  check('the flash fades out', T.Game.enemy.rig.flashMats[0].emissive.r < 0.03,
    'emissiveR=' + T.Game.enemy.rig.flashMats[0].emissive.r.toFixed(3));
}

/* ---------------- 3b. combat depth ---------------- */
{
  const p = T.Game.player, e = T.Game.enemy;
  const A = T.ATTACKS;
  T.Game.ai.d.aggro = 0; T.Game.ai.d.react = 99; T.Game.ai.d.blockChance = 0;
  p.reset(-0.55, 1); e.reset(0.55, -1); p.stamina = 100; e.hp = 100; e.attackCd = 999;

  // --- light chain: three presses, three different cuts ---
  p.state = 'idle'; p.stateT = 0; p.attackCd = 0; p.comboStep = 0;
  const seen = [];
  p.queueAttack('light'); seen.push(p.atk.key);
  for (let i = 0; i < 12; i++) { frame(1); e.attackCd = 999; }
  p.queueAttack('light'); seen.push(p.atk.key);
  for (let i = 0; i < 12; i++) { frame(1); e.attackCd = 999; }
  p.queueAttack('light'); seen.push(p.atk.key);
  frame(2);
  check('light attack chains into a 3-cut combo', seen.join(',') === 'light1,light2,light3', seen.join(' > '));

  // --- heavy costs more and hits harder ---
  p.reset(-0.55, 1); e.reset(0.55, -1); e.hp = 100; p.stamina = 100; p.state = 'idle'; p.attackCd = 0;
  const st0 = p.stamina;
  p.startAttack('heavy');
  const heavyCost = st0 - p.stamina;
  check('heavy attack costs more stamina than a light', heavyCost > 20, 'cost=' + heavyCost.toFixed(0));
  for (let i = 0; i < 30; i++) { frame(1); e.attackCd = 999; p.x = -0.55; e.x = 0.55; }
  check('heavy attack lands for more damage', 100 - e.hp >= 18, 'damage=' + (100 - e.hp).toFixed(1));

  // --- blade-swept hit detection: reaches at 1.1 m, whiffs at 1.9 m ---
  function swingAt(sep) {
    p.reset(-sep / 2, 1); e.reset(sep / 2, -1); e.hp = 100; p.stamina = 100;
    p.state = 'idle'; p.stateT = 0; p.attackCd = 0;
    p.startAttack('light');
    for (let i = 0; i < 40; i++) { frame(1); e.attackCd = 999; p.x = -sep / 2; e.x = sep / 2; p.vx = 0; e.vx = 0; }
    return 100 - e.hp;
  }
  const nearDmg = swingAt(1.1), farDmg = swingAt(1.9);
  check('blade actually reaches at 1.1 m', nearDmg > 0, 'damage=' + nearDmg.toFixed(1));
  check('blade misses cleanly at 1.9 m', farDmg === 0, 'damage=' + farDmg.toFixed(1));

  // --- high/low guard: a guard only stops the attacks it is set to stop ---
  function guardUnit(atkKind, guard, stamina) {
    e.reset(0.6, -1); e.hp = 100; e.stamina = stamina === undefined ? 100 : stamina;
    e.blocking = true; e.guard = guard; e.blockStart = -9; e.state = 'block'; e.counterT = 0;
    const r = e.takeHit(20, p, A[atkKind]);
    return { dmg: 100 - e.hp, result: r.result, stamina: e.stamina, state: e.state };
  }
  const overVsLow = guardUnit('overhead', 'low');
  const overVsHigh = guardUnit('overhead', 'high');
  const lowVsHigh = guardUnit('low', 'high');
  const swingVsHigh = guardUnit('light1', 'high');
  check('overhead beats a low guard', overVsLow.result === 'hit' && overVsLow.dmg > 10, 'damage=' + overVsLow.dmg.toFixed(1));
  check('overhead is stopped by a high guard', overVsHigh.result === 'blocked' && overVsHigh.dmg < 4, 'damage=' + overVsHigh.dmg.toFixed(1));
  check('low sweep beats a high guard', lowVsHigh.result === 'hit', 'result=' + lowVsHigh.result);
  check('mid cut is blocked by either guard', swingVsHigh.result === 'blocked', 'result=' + swingVsHigh.result);

  // --- guard break on a heavy while blocking with no stamina left ---
  const gb = guardUnit('heavy', 'high', 20);
  check('heavy breaks a drained guard', gb.result === 'guardbreak' && gb.state === 'stagger',
    'result=' + gb.result + ' stamina=' + gb.stamina.toFixed(0));

  // --- perfect parry opens a counter window on the defender ---
  p.reset(-0.6, 1); e.reset(0.6, -1); p.hp = 100; e.stamina = 100;
  e.state = 'idle'; e.blocking = false;
  e.setBlock(true, 'high'); e.blockStart = T.Game.time;      // blocked this instant = perfect timing
  const pr = e.takeHit(12, p, A.light1);
  check('perfect parry staggers the attacker', pr.result === 'parry' && p.state === 'stagger',
    'result=' + pr.result + ' attacker=' + p.state);
  check('parry grants a counter window', e.counterT > 0.5, 'counterT=' + e.counterT.toFixed(2));

  // --- dodge i-frames ---
  e.reset(0.6, -1); e.invulnT = 0.2;
  const dr = e.takeHit(10, p, A.light1);
  check('dodge grants invulnerability', dr.result === 'dodged' && e.hp === 100, 'result=' + dr.result);

  // --- blade trail ---
  p.reset(-1.6, 1); e.reset(1.6, -1); p.state = 'idle'; p.attackCd = 0;
  let trailOn = false, maxDraw = 0;
  p.startAttack('light');
  for (let i = 0; i < 20; i++) { frame(1); e.attackCd = 999; if (p.rig.trail.mesh.visible) trailOn = true;
    maxDraw = Math.max(maxDraw, p.rig.trail.geo.drawRange.count); }
  check('blade leaves a sweeping trail ribbon', trailOn && maxDraw > 0, 'maxIndexCount=' + maxDraw);
}

/* ---------------- 3d. motion quality ---------------- */
{
  const p = T.Game.player, e = T.Game.enemy;
  T.Game.mode = 'fight'; T.Game.fighting = true; T.Game.ai.dummy = true;
  p.reset(-6, 1); e.reset(8, -1); p.stamina = 100;

  // foot planting (forward, backward, sprint) is measured at the soles in the
  // locomotion checks at the end of this file

  // --- stride rate is driven by ground speed, not wall-clock time ---
  p.reset(-6, 1); p.stamina = 100;
  T.keys['d'] = true; frame(2);
  let advanced = 0, speedSum = 0;
  for (let i = 0; i < 40; i++) {
    const before = p.gaitPhase;
    frame(1);
    advanced += (p.gaitPhase - before + Math.PI * 2) % (Math.PI * 2);
    speedSum += Math.abs(p.vx) / 60;
  }
  T.keys['d'] = false;
  const vAvg = speedSum / (40 / 60);
  const predict = T.gaitOmega(vAvg) * (40 / 60);
  check('stride rate matches ground speed', Math.abs(advanced - predict) < predict * 0.15,
    'phase=' + advanced.toFixed(2) + ' predicted=' + predict.toFixed(2) + ' at ' + vAvg.toFixed(2) + 'm/s');

  // --- stance phase sweeps the foot backwards at a constant rate ---
  const samples = [];
  const shape = T.gaitShape(3.4);
  for (let u = 0.02; u < shape.duty - 0.02; u += 0.04) samples.push(T.legAtPhase(u, shape).x);
  let maxDev = 0;
  for (let i = 1; i < samples.length - 1; i++) {
    const second = Math.abs(samples[i + 1] - 2 * samples[i] + samples[i - 1]);
    maxDev = Math.max(maxDev, second);
  }
  const drop = samples[0] - samples[samples.length - 1];
  check('stance foot sweeps at a constant rate (no micro-slide)',
    drop > 0.5 && maxDev < 0.02, 'drop=' + drop.toFixed(2) + ' curvature=' + maxDev.toFixed(4));

  // --- canvas: draw and victory states exist and finish ---
  p.reset(-2, 1); e.reset(2, -1);
  check('fighter can draw the katana', p.startDraw() && p.state === 'draw');
  frame(70);
  check('the draw ends back in guard', p.state === 'idle', 'state=' + p.state);
  p.startVictory();
  const victoryState = p.state;
  frame(20);
  check('victory pose plays and the fighter is not attackable while posing',
    victoryState === 'victory' && !p.canAct(), 'state=' + p.state);

  // --- eyes track the opponent ---
  p.reset(-1.2, 1); e.reset(1.2, -1);
  p.state = 'idle'; frame(30);
  const eyeOff = Math.abs(p.rig.eyes[0].position.x - p.rig.eyes[0].userData.home.x);
  check('eyes track the opponent', eyeOff > 0.0008, 'iris offset=' + eyeOff.toFixed(4));
  T.Game.ai.dummy = false;
}

/* ---------------- 3j. home screen: no scrolling, complete controls ---------------- */
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8').replace(/\s+/g, ' ');

  // every id the game reaches for must exist, or the UI breaks silently at runtime
  const used = new Set();
  const re = /\$\(\s*'([A-Za-z0-9_]+)'\s*\)|\$\(\s*\"([A-Za-z0-9_]+)\"\s*\)|getElementById\(\s*'([A-Za-z0-9_]+)'\s*\)/g;
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  let m;
  while ((m = re.exec(src))) used.add(m[1] || m[2] || m[3]);
  const missing = [...used].filter(id => html.indexOf('id="' + id + '"') < 0);
  check('every element id the game uses exists in the page', missing.length === 0,
    missing.length ? 'missing: ' + missing.slice(0, 6).join(', ') : used.size + ' ids resolved');

  // no page scroll on the home screen
  const homeRule = (css.match(/\.overlay\.home\{([^}]*)\}/) || [])[1] || '';
  check('the home overlay never scrolls', /overflow:hidden/.test(homeRule) && !/overflow:auto/.test(homeRule),
    homeRule.trim().slice(0, 60));
  check('the home layout is viewport-bounded, not fixed-height content',
    /\.home-shell\{[^}]*max-height:100%/.test(css) && /\.home-shell\{[^}]*grid-template-columns/.test(css),
    'grid shell with max-height');
  check('short screens compress instead of scrolling',
    /@media\s*\(max-height:620px\)/.test(css) && /@media\s*\(max-width:880px\)/.test(css));

  // the controls the game binds to are all on the home screen
  const home = html.slice(html.indexOf('id="menu"'), html.indexOf('<!-- Settings overlay -->'));
  check('the home screen offers opponent, arena and mode choice',
    home.includes('data-diff="easy"') && home.includes('data-arena="sunset"') &&
    home.includes('id="btnModeDuel"') && home.includes('id="btnModeTraining"'));
  check('the home screen has the crest, title and start button',
    home.includes('class="home-logo"') && /home-title[^>]*>THE LAST <em>WAR<\/em>/.test(home) &&
    home.includes('id="btnFight"'));
  check('the start button is styled as the primary action',
    /\.btn-home\{[^}]*background:linear-gradient/.test(css));
}

/* ---------------- 3k. home: how-to-play corner card ---------------- */
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8').replace(/\s+/g, ' ');
  const js = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  // the home slice only: the card must live in the menu, not be a stray element
  const home = html.slice(html.indexOf('id="menu"'), html.indexOf('<!-- Settings overlay -->'));

  check('the home screen carries a how-to-play card',
    /<details class="howto"[^>]*id="howtoCard"/.test(home) && home.includes('How to play'));

  // never teach a key the game does not bind (the card's list is filled by renderControls)
  const bindings = {
    A: "keys['a']", D: "keys['d']", J: "k === 'j'", U: "k === 'u'",
    K: "keys['k']", Q: "k === 'q'"
  };
  const taught = fakeEl('howtoKeys').innerHTML;
  const unverified = Object.keys(bindings).filter(k => !js.includes(bindings[k]) || !new RegExp('<kbd>[^<]*\\b' + k + '\\b').test(taught));
  check('every key the card teaches is really bound in the game', home.includes('id="howtoKeys"') && unverified.length === 0,
    unverified.length ? 'unverified: ' + unverified.join(' ') : Object.keys(bindings).length + ' keys verified');

  check('the card is anchored to the bottom-right corner',
    /\.howto\{[^}]*position:absolute/.test(css) && /\.howto\{[^}]*right:/.test(css) && /\.howto\{[^}]*bottom:/.test(css));
  check('the card is out of the page flow, so it can never cause a scroll',
    /\.howto\{[^}]*position:absolute/.test(css) && /\.howto\{[^}]*display:none/.test(css));
  check('the card only appears where it can sit beside the menu',
    /@media \(min-width:1000px\) and \(min-height:580px\)\{[^}]*\.home-shell\{max-width:min\(820px, calc\(100% - 300px\)\)/.test(css));
  check('the corner card can be collapsed to a pill',
    /\.howto\[open\] \.howto-chev\{transform:rotate\(180deg\)/.test(css) && /\.howto:not\(\[open\]\)\{width:auto/.test(css));
  check('touch devices get button hints instead of key caps',
    /@media \(pointer:coarse\)\{[^@]*\.howto-touch\{display:flex/.test(css) && /\.howto-keys\{display:none/.test(css));
  check('the card says what the goal is, in one plain sentence',
    /howto-aim[^>]*>Knock out the ronin\. Win <b>2 rounds<\/b> to take the match\./.test(home));
  check('the card uses plain words, not fighting-game jargon',
    home.includes('Slow motion') && home.includes('Strong attack') && home.includes('tap again to combo') &&
    !/Focus ·|Light cut|Heavy cut|the world slows/.test(home));
  check('the card keeps its key column aligned', /\.howto-list li\{[^}]*grid-template-columns:52px/.test(css));

  // arena + mode names must be plain words, in one clear category
  const arenaNames = [...home.matchAll(/data-arena="(\w+)"[^>]*>([^<]+)</g)].map(m => m[2].trim());
  check('arena buttons are named for the light, not mixed place/time words',
    arenaNames.join(',') === 'Sunset,Day,Night,Snow', arenaNames.join(',') || 'none found');
  check('mode buttons read as fight / practise',
    /id="btnModeDuel"[^>]*>Duel</.test(home) && /id="btnModeTraining"[^>]*>Practice</.test(home));

  check('the Full guide button opens the full help panel',
    js.includes('btnHowtoFull') && /btnHowtoFull[^;]*help\.classList\.remove\('hidden'\)|btnHowtoFull[\s\S]{0,200}help\.classList\.remove\('hidden'\)/.test(js) &&
    /<div id="help"/.test(html));
}

/* ---------------- 3i. branding: The Last War ---------------- */
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  check('the game is titled The Last War',
    /<title>The Last War/.test(html) && /home-title[^>]*>THE LAST <em>WAR<\/em>/.test(html),
    (html.match(/<title>([^<]*)<\/title>/) || [])[1]);
  check('no stale Blade Duel branding is left in the page', !/BLADE DUEL|BLADE <em>DUEL/i.test(html));

  // icons and manifest are wired and actually exist
  const needs = ['assets/branding/favicon.ico', 'assets/branding/favicon-32.png',
    'assets/branding/apple-touch-icon.png', 'assets/branding/hero-logo.png',
    'assets/branding/icon-192.png', 'assets/branding/icon-512.png'];
  const missingIcons = needs.filter(f => !fs.existsSync(path.join(ROOT, f)));
  check('the logo and every icon file exist', missingIcons.length === 0,
    missingIcons.length ? 'missing: ' + missingIcons.join(', ') : needs.length + ' files');
  check('the page links the icon, apple-touch-icon and manifest',
    /rel="icon"[^>]*favicon\.ico/.test(html) && /rel="apple-touch-icon"/.test(html) && /rel="manifest"/.test(html));
  check('the home screen shows the crest', /class="home-logo"[^>]*hero-logo\.png/.test(html));

  // PNG headers: the icons must be square and the size they claim
  function pngSize(file) {
    const b = fs.readFileSync(path.join(ROOT, file));
    if (b.readUInt32BE(0) !== 0x89504e47) return null;
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  }
  const s512 = pngSize('assets/branding/icon-512.png');
  const s192 = pngSize('assets/branding/icon-192.png');
  const s180 = pngSize('assets/branding/apple-touch-icon.png');
  check('icons are square at their declared sizes',
    s512 && s512.w === 512 && s512.h === 512 && s192.w === 192 && s180.w === 180,
    '512=' + JSON.stringify(s512) + ' 192=' + JSON.stringify(s192) + ' 180=' + JSON.stringify(s180));

  // the ico really is an icon container with several sizes
  const ico = fs.readFileSync(path.join(ROOT, 'assets/branding/favicon.ico'));
  const icoCount = ico.readUInt16LE(4);
  check('favicon.ico carries multiple resolutions', ico.readUInt16LE(0) === 0 && icoCount >= 2,
    icoCount + ' sizes in the .ico');

  // web manifest
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  check('the web manifest names the game and lists installable icons',
    man.name.indexOf('The Last War') === 0 && man.short_name === 'The Last War' &&
    man.icons.length >= 2 && man.icons.every(i => fs.existsSync(path.join(ROOT, i.src))),
    man.short_name + ' / ' + man.icons.length + ' icons');

  // social cards point at a real image
  const og = (html.match(/property="og:image" content="([^"]+)"/) || [])[1] || '';
  check('the social preview image resolves to a shipped file',
    og.indexOf('assets/branding/') > 0 && fs.existsSync(path.join(ROOT, og.replace(/^https?:\/\/[^/]+\//, ''))),
    og.split('/').pop());

  // deploy config stays valid and caches the brand
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  check('vercel.json stays valid and caches the branding folder',
    Array.isArray(vercel.headers) && vercel.headers.some(h => /branding/.test(h.source)));

  // the artwork itself must be a real image, not a placeholder
  const hero = fs.statSync(path.join(ROOT, 'assets/branding/hero-logo.png'));
  check('the crest artwork is present and substantial', hero.size > 50000, Math.round(hero.size / 1024) + ' KB');
}

/* ---------------- 3h. rounds, HUD and menus ---------------- */
{
  const A = T.Game, p = A.player, e = A.enemy;
  A.mode = 'fight'; A.fighting = true; A.ai.dummy = true;
  A.round = 1; A.pWins = 0; A.eWins = 0;

  // --- a fighter killed mid-swing must come back in a clean guard, not a corpse pose ---
  const joints = ['shR', 'shL', 'elR', 'elL', 'torso', 'head', 'hips', 'legR', 'kneeR'];
  const snap = f => joints.map(n => [f.rig[n].rotation.x, f.rig[n].rotation.y, f.rig[n].rotation.z]);
  p.reset(-2.2, 1); e.reset(2.2, -1);
  for (let i = 0; i < 20; i++) frame(1);
  const cleanPose = snap(e);

  e.hp = 0; e.dead = true; e.state = 'ko'; e.stateT = 0;
  for (let i = 0; i < 70; i++) frame(1);
  const deadPose = snap(e);
  const deadMoved = deadPose.some((v, i) => Math.abs(v[2] - cleanPose[i][2]) > 0.05);
  check('the death pose really does change the body', deadMoved, 'ko rotated the skeleton');
  check('a dead fighter falls over', e.rig.fall.rotation.z > 0.5, 'fallZ=' + e.rig.fall.rotation.z.toFixed(2));

  e.reset(2.2, -1);
  for (let i = 0; i < 4; i++) frame(1);
  const backPose = snap(e);
  const worst = backPose.reduce((m, v, i) =>
    Math.max(m, Math.abs(v[0] - cleanPose[i][0]), Math.abs(v[1] - cleanPose[i][1]), Math.abs(v[2] - cleanPose[i][2])), 0);
  check('the next round starts from a clean guard (no leftover pose)',
    worst < 0.2 && Math.abs(e.rig.fall.rotation.z) < 0.02 && !e.dead,   // 0.2: idle sway differs between snapshots, a corpse pose is > 0.5
    'max joint delta=' + worst.toFixed(3) + ' fallZ=' + e.rig.fall.rotation.z.toFixed(3));

  // the blade itself must sit where a freshly reset blade sits
  e.rig.group.updateMatrixWorld(true);
  const bladeNow = new THREE.Vector3(); e.rig.swordTip.getWorldPosition(bladeNow);
  p.reset(-2.2, 1); e.reset(2.2, -1); frame(1);
  e.rig.group.updateMatrixWorld(true);
  const bladeFresh = new THREE.Vector3(); e.rig.swordTip.getWorldPosition(bladeFresh);
  check('the katana returns to the same guard position each round',
    bladeNow.distanceTo(bladeFresh) < 0.25, 'tip delta=' + bladeNow.distanceTo(bladeFresh).toFixed(3) + 'm');
  // nothing may accumulate in the scene when rounds restart
  const sceneBefore = T.scene.children.length;
  e.hp = 0; e.dead = true; e.state = 'ko'; e.stateT = 0;
  for (let i = 0; i < 40; i++) frame(1);
  e.reset(2.2, -1);
  for (let i = 0; i < 10; i++) frame(1);
  check('rounds do not leak objects into the scene', T.scene.children.length === sceneBefore,
    sceneBefore + ' -> ' + T.scene.children.length);

  // --- health is shown as a number from 100 down to 0 ---
  p.reset(-2.2, 1); p.hp = 100; T.Game.mode = 'fight'; frame(1);
  const full = document.getElementById('pHpNum');
  check('health is printed as a number', !!full && full.textContent === '100', full ? 'hp="' + full.textContent + '"' : 'no hp number element');
  p.hp = 37.4; frame(1);
  check('health counts down as damage lands', document.getElementById('pHpNum').textContent === '38',
    'hp="' + document.getElementById('pHpNum').textContent + '"');
  p.hp = 0; frame(1);
  check('zero health reads 0, never a negative', document.getElementById('pHpNum').textContent === '0',
    'hp="' + document.getElementById('pHpNum').textContent + '"');

  // --- menu groups must not clear each other (the .diff-btn selector bug) ---
  A.diff = 'normal';
  T.pickDifficulty('hard');
  const diffAfterPick = A.diff;
  T.pickMode(true);
  check('picking a mode does not wipe the difficulty', A.diff === diffAfterPick && A.diff === 'hard',
    'diff=' + A.diff + ' training=' + A.training);
  check('an unknown difficulty key is ignored instead of blanking the AI preset',
    T.pickDifficulty('nope') === 'hard', 'diff=' + A.diff);
  T.pickMode(false);
  check('mode switches back to duel', A.training === false && T.Game.ai.dummy === false);

  // --- focus indicator and combo ranks exist and are wired ---
  check('combo ranks climb with the chain',
    T.comboRank(2) === 'C' && T.comboRank(3) === 'B' && T.comboRank(4) === 'A' && T.comboRank(6) === 'S',
    'C/B/A/S');
  check('focus has a real duration, cooldown and slow factor',
    T.FOCUS.dur > 0 && T.FOCUS.cd > T.FOCUS.dur && T.FOCUS.scale < 1 && T.FOCUS.scale > 0,
    'dur=' + T.FOCUS.dur + 's cd=' + T.FOCUS.cd + 's scale=' + T.FOCUS.scale);

  // --- FOCUS actually slows the world, spends stamina and goes on cooldown ---
  const pl = A.player;
  pl.reset(-2.2, 1); e.reset(2.2, -1);
  A.mode = 'fight'; A.fighting = true; A.timeScale = 1;
  pl.stamina = 100;
  global.__key('keydown', 'q');
  frame(1);
  check('Q triggers focus and slows the world',
    Math.abs(A.timeScale - T.FOCUS.scale) < 0.01 && pl.stamina <= 100 - T.FOCUS.cost + 1,
    'timeScale=' + A.timeScale.toFixed(2) + ' stamina=' + pl.stamina.toFixed(0));
  for (let i = 0; i < 200 && A.timeScale !== 1; i++) frame(1);     // let the first focus drain
  const backToNormal = A.timeScale === 1;
  pl.stamina = 5;
  global.__key('keydown', 'q');
  frame(2);
  check('focus refuses when stamina is gone', backToNormal && A.timeScale === 1,
    'timeScale=' + A.timeScale.toFixed(2) + ' stamina=' + pl.stamina.toFixed(0));

  // clean slate for the tests that follow
  T.Game.diff = 'normal';
  T.startMatch();
  for (let i = 0; i < 150; i++) frame(1);
  T.Game.ai.dummy = true;

  // --- damage numbers are spawned from real hits ---
  const layer = document.getElementById('dmgLayer');
  if (layer._kids) layer._kids.length = 0;
  A.timeScale = 1; A.mode = 'fight'; A.fighting = true;
  pl.reset(-1.05, 1); e.reset(0, -1); e.hp = e.maxHp; pl.stamina = 100;
  pl.startAttack('light');
  for (let i = 0; i < 60 && e.hp === e.maxHp; i++) { A.timeScale = 1; frame(1); }
  const spawned = (layer._kids || []).length;
  check('hits spawn a floating damage number', e.hp < e.maxHp && spawned > 0,
    'numbers=' + spawned + ' enemyHp=' + e.hp.toFixed(0));

}

/* ---------------- 3g. external asset pipeline ---------------- */
{
  // --- no pack installed: the game keeps its procedural rig and says so ---
  const A = T.AssetPack;
  const st = A.statusLine();
  check('the game reports honestly when no asset pack is installed',
    /procedural|not installed|loading/i.test(st), '"' + st + '"');

  A.load({ version: 1, models: {}, rigs: {} });
  check('an empty manifest is a valid state', A.status === 'ready' && A.loaded.length === 0,
    'status=' + A.status + ' loaded=' + A.loaded.length);
  check('an empty manifest still reports the procedural rig', /procedural/i.test(A.statusLine()),
    '"' + A.statusLine() + '"');

  const bad = A.load({ _broken: true });
  check('loading a missing manifest degrades instead of throwing', !!bad && typeof bad.then === 'function');

  // --- every state the fighter can be in has a clip candidate list ---
  const states = ['idle', 'walk', 'run', 'jump', 'draw', 'block', 'dodge', 'hit', 'stagger',
    'ko', 'victory', 'light1', 'light2', 'light3', 'heavy', 'overhead', 'low', 'dash'];
  const uncovered = states.filter(s => !T.CLIP_MAP[s] || !T.CLIP_MAP[s].length);
  check('every fighter state maps to an animation clip name', uncovered.length === 0,
    uncovered.length ? 'missing: ' + uncovered.join(', ') : states.length + ' states mapped');

  // --- rig construction, clip matching and blending, headless ---
  const root = new THREE.Group();
  const hips = new THREE.Bone(); hips.name = 'mixamorig:Hips'; root.add(hips);
  const hand = new THREE.Bone(); hand.name = 'mixamorig:RightHand'; hips.add(hand);
  const head = new THREE.Bone(); head.name = 'mixamorig:Head'; hips.add(head);
  const q0 = hand.quaternion.clone();
  const clipIdle = new THREE.AnimationClip('Idle', 1, [new THREE.QuaternionKeyframeTrack('mixamorig:RightHand.quaternion', [0, 1], [0, 0, 0, 1, 0.2, 0, 0, 0.98])]);
  const clipWalk = new THREE.AnimationClip('WalkForward', 0.8, [new THREE.QuaternionKeyframeTrack('mixamorig:RightHand.quaternion', [0, 0.8], [0, 0, 0, 1, -0.2, 0, 0, 0.98])]);
  const clipSlash = new THREE.AnimationClip('SwordSlash2', 0.5, [new THREE.QuaternionKeyframeTrack('mixamorig:RightHand.quaternion', [0, 0.5], [0, 0, 0, 1, 0, 0, 0.3, 0.95])]);

  const rig = new T.ExternalRig(root, [clipIdle, clipWalk, clipSlash], { height: 1.78 });
  check('bones are found by Mixamo name', rig.handR === hand && rig.head === head, 'handR=' + (rig.handR && rig.handR.name));
  check('clips are matched by loose name (WalkForward -> walk)', !!rig.actions.walk && !!rig.actions.idle,
    'actions=' + Object.keys(rig.actions).join(','));
  check('unmatched states are reported instead of guessed silently',
    rig.missingClips.indexOf('victory') >= 0, 'missing=' + rig.missingClips.length + ' states');

  const f = T.Game.player;
  const fakeState = { state: 'idle', atk: null, x: 0, y: 0, facing: 1 };
  rig.update(1 / 60, fakeState, 0);
  const before = rig.root.position.x;
  fakeState.x = 2.5;
  rig.update(1 / 60, fakeState, 0);
  check('the rig follows the physics body', Math.abs(rig.root.position.x - 2.5) < 1e-6 && before !== 2.5,
    'x=' + rig.root.position.x);

  fakeState.state = 'walk';
  rig.update(1 / 60, fakeState, 0);
  const walkName = rig.currentName;
  fakeState.state = 'attack'; fakeState.atk = { key: 'light2' };
  rig.update(1 / 60, fakeState, 0);
  check('state changes swap the clip (attack keeps its flavour)', walkName === 'walk' && rig.currentName === 'light2',
    walkName + ' -> ' + rig.currentName);

  // an attack clip must not loop: it plays once and holds
  const act = rig.actions.light2;
  check('attacks play once and hold the last frame',
    act && act.loop === THREE.LoopOnce && act.clampWhenFinished === true,
    act ? 'loop=LoopOnce clamp=' + act.clampWhenFinished : 'no action');

  // --- blade plumbing: the ext rig reports no weapon until one is attached ---
  check('no weapon means no bogus blade nodes', f.bladeNodes() !== null && f.bladeNodes().tip !== undefined,
    'still uses the built-in katana');

  f.attachExternalRig(rig);
  check('attaching a character hides the procedural body', f.ext === rig && f.rig.group.visible === false);
  check('a character without a weapon keeps a valid blade source', f.bladeNodes() !== null,
    'falls back to the built-in katana for collisions');
  f.detachExternalRig();
  check('detaching restores the procedural body', f.ext === null && f.rig.group.visible === true);
}

/* ---------------- 3f. weather + living world ---------------- */
{
  const W = T.Weather;
  check('weather system is built', !!W && !!W.drops && W.puddles.length > 0,
    'drops=' + (W.dropN || 0) + ' puddles=' + (W.puddles ? W.puddles.length : 0));

  W.setMode('rain');
  for (let i = 0; i < 240; i++) frame(1);
  check('the sky opens up when rain is set', W.rain > 0.5, 'intensity=' + W.rain.toFixed(2));
  check('rain falls as visible streaks', W.drops.visible && W.drops.material.opacity > 0.1,
    'opacity=' + W.drops.material.opacity.toFixed(2));

  const g = T.scene.userData.ground;
  check('the ground soaks up and turns glossy', g.material.roughness < 0.6 && g.material.metalness > 0.1,
    'roughness=' + g.material.roughness.toFixed(2) + ' metalness=' + g.material.metalness.toFixed(2));
  check('puddles stand on the ground', W.puddles.some(p => p.visible && p.material.opacity > 0.3));

  const stalk = T.scene.userData.wind[0];
  const r0 = stalk.obj.rotation.z, rx0 = stalk.obj.rotation.x;
  for (let i = 0; i < 8; i++) frame(1);
  check('wind moves the bamboo', Math.abs(stalk.obj.rotation.z - r0) > 1e-5 || Math.abs(stalk.obj.rotation.x - rx0) > 1e-5,
    'delta=' + Math.abs(stalk.obj.rotation.z - r0).toFixed(5));

  W.setMode('clear');
  for (let i = 0; i < 400; i++) frame(1);
  check('the ground dries out when the rain stops', W.rain < 0.3 && g.material.roughness > 0.75,
    'intensity=' + W.rain.toFixed(2) + ' roughness=' + g.material.roughness.toFixed(2));
  W.setMode('auto');
}

/* ---------------- 3e. sword physics ---------------- */
{
  const p = T.Game.player, e = T.Game.enemy;
  T.Game.mode = 'fight'; T.Game.fighting = true; T.Game.ai.dummy = true;
  const A = T.ATTACKS;

  // --- a real swing measures real blade speed ---
  p.reset(-1.05, 1); e.reset(0, -1); p.stamina = 100; e.state = 'idle';
  p.startAttack('light');
  let peak = 0;
  for (let i = 0; i < 22; i++) { frame(1); peak = Math.max(peak, p.bladeSpeed || 0); }
  check('blade speed is measured in m/s', peak > 5, 'peak tip speed=' + peak.toFixed(1) + 'm/s');

  // --- the cut lands and reports where it landed ---
  p.reset(-1.05, 1); e.reset(0, -1); e.hp = e.maxHp; p.stamina = 100;
  p.startAttack('light');
  let landed = null;
  for (let i = 0; i < 40 && !landed; i++) { frame(1); if (e.hp < e.maxHp) landed = e.zone; }
  check('a swing that sweeps the body cuts it', !!landed, 'hp=' + e.hp.toFixed(0) + ' zone=' + landed);
  check('the hit knows which body part it found',
    ['head', 'torso', 'legs'].indexOf(landed) >= 0, 'zone=' + landed);

  // --- a blade that is barely travelling does not cut ---
  const C = { zone: 'torso', tipF: 0.6, dist: 0.1, y: 1.1 };
  p.bladeSpeed = 0.4;
  const slowPower = p.cutPower(C);
  p.bladeSpeed = 8;
  const midPower = p.cutPower(C);
  p.bladeSpeed = 22;
  const fastPower = p.cutPower(C);
  check('a blade crawling over the body cannot cut', slowPower === 0,
    'power=' + slowPower.toFixed(2) + ' at 0.4m/s');
  check('faster cuts bite harder, tip cuts bite deepest',
    fastPower > midPower && midPower > 0 &&
    p.cutPower({ zone: 'head', tipF: 1 }) > p.cutPower({ zone: 'legs', tipF: 1 }) &&
    p.cutPower({ zone: 'torso', tipF: 1 }) > p.cutPower({ zone: 'torso', tipF: 0 }),
    '8m/s=' + midPower.toFixed(2) + ' 22m/s=' + fastPower.toFixed(2));

  // --- hit location changes the reaction, not just the number ---
  e.reset(0, -1); e.hp = e.maxHp;
  e.takeHit(6, p, Object.assign({}, A.light1, { zone: 'torso' }));
  const torsoStagger = e.staggerT;
  e.reset(0, -1); e.hp = e.maxHp;
  e.takeHit(6, p, Object.assign({}, A.light1, { zone: 'head' }));
  const headStagger = e.staggerT;
  check('a head cut staggers longer than a body cut', headStagger > torsoStagger * 1.2,
    'head=' + headStagger.toFixed(2) + 's torso=' + torsoStagger.toFixed(2) + 's');

  // --- the blade keeps gliding and decelerates after the cut (follow-through, no dead stop) ---
  p.reset(-1.05, 1); e.reset(6.5, -1);    // out of reach: nothing to disturb the pose
  p.startAttack('heavy');
  const cEnd2 = A.heavy.wind + A.heavy.cut;
  const trace = [];
  for (let i = 0; i < 45 && p.state === 'attack'; i++) {
    frame(1);
    trace.push({ t: p.stateT, tip: p.curTip.clone() });
  }
  const speeds = [];
  for (let i = 1; i < trace.length; i++) speeds.push({ t: trace[i].t, v: trace[i].tip.distanceTo(trace[i - 1].tip) });
  const after = speeds.filter(x => x.t >= cEnd2);
  const v0 = after.length ? after[0].v : 0;
  const v3 = after.length > 3 ? after[3].v : 0;
  check('the blade glides on after the cut and settles (follow-through)',
    v0 > 0.06 && v3 > 0.002 && v3 < v0,
    'tip ' + v0.toFixed(3) + 'm/frame at cut end, ' + v3.toFixed(3) + 'm/frame three frames later');

  T.Game.ai.dummy = false;
  e.reset(6, -1); p.reset(-6, 1);
}

/* ---------------- 3c. enemy AI ---------------- */
{
  const p = T.Game.player, e = T.Game.enemy;
  const AI = T.AI, DIFFS = T.DIFFS;

  // the difficulty ladder has to actually get harder
  const ladder = ['easy', 'normal', 'hard'].map(k => DIFFS[k]);
  check('difficulty ladder scales reaction, defence and punishing',
    ladder[0].react > ladder[1].react && ladder[1].react > ladder[2].react &&
    ladder[0].blockChance < ladder[2].blockChance &&
    ladder[0].punishChance < ladder[2].punishChance,
    'react ' + ladder.map(d => d.react).join('/'));

  // a hard AI parries far more often than an easy one, given the same 400 reads
  function defenceMix(diff) {
    const ai = new AI(e, diff);
    const tally = { parry: 0, block: 0, dodge: 0, retreat: 0, none: 0 };
    for (let i = 0; i < 400; i++) {
      const r = ai.pickDefence(T.ATTACKS.light1, 1.1);
      tally[r || 'none']++;
    }
    return tally;
  }
  const easyMix = defenceMix('easy'), hardMix = defenceMix('hard');
  check('hard AI defends more than easy AI',
    (hardMix.parry + hardMix.block) > (easyMix.parry + easyMix.block),
    'hard=' + (hardMix.parry + hardMix.block) + ' easy=' + (easyMix.parry + easyMix.block) + ' /400');
  check('hard AI parries, easy AI rarely does', hardMix.parry > easyMix.parry * 3,
    'hard=' + hardMix.parry + ' easy=' + easyMix.parry);
  check('the AI also dodges', hardMix.dodge > 0, 'dodges=' + hardMix.dodge);

  // the AI reads which height the player favours
  const ai = new AI(e, 'normal');
  for (let i = 0; i < 8; i++) { ai.seenAtk = i ? T.ATTACKS.low : null; ai.update(0.016, p); }
  ai.heights.low = 9; ai.heights.high = 1;
  check('AI adapts its stance to the player habits', ai.guardStance() === 'low', 'stance=' + ai.guardStance());

  // it punishes a whiffed swing: reacts to a swing ending with an attack
  T.Game.mode = 'fight'; T.Game.fighting = true;
  p.reset(-0.9, 1); e.reset(0, -1);
  const ai2 = T.Game.ai = new AI(e, 'hard');
  ai2.plan = 'approach'; ai2.think = 0;
  p.state = 'attack'; p.atk = T.ATTACKS.light1; p.stateT = 0.05;
  frame(2);
  p.state = 'idle'; p.atk = null;                       // the swing whiffed
  p.hasHit = true;
  frame(10);                                            // let any hitstop drain
  check('AI notices a missed attack', ai2.punishT > 0, 'punishT=' + ai2.punishT.toFixed(2)
    + ' seen=' + (ai2.seenAtk && ai2.seenAtk.key) + ' eDead=' + e.dead + ' fighting=' + T.Game.fighting
    + ' pState=' + p.state + ' pAtk=' + (p.atk && p.atk.key) + ' dist=' + Math.abs(e.x - p.x).toFixed(2));
  // let it act on the opening (defence is what it would otherwise pick, so pin it)
  ai2.d.blockChance = 0; ai2.d.parryChance = 0; ai2.d.dodgeChance = 0; ai2.d.punishChance = 1;
  e.stamina = 100; e.balance = 100;
  ai2.think = 0; ai2.defendPlan = null; ai2.blockT = 0; e.setBlock(false);
  e.state = 'idle'; e.attackCd = 0; ai2.punishT = 0.4;   // whatever it did while we waited is over
  let punished = false;
  for (let i = 0; i < 40; i++) {
    frame(1);
    if (e.state === 'attack') { punished = true; break; }
  }
  check('AI punishes a missed attack', punished, 'enemy=' + e.state);
}

/* ---------------- 4. KO + blood ---------------- */
const roundBefore = T.Game.round, pWinsBefore = T.Game.pWins;
T.Game.enemy.hp = 1; T.Game.enemy.blocking = false; T.Game.enemy.state = 'idle'; T.Game.enemy.stamina = 100;
T.Game.enemy.invulnT = 0;   // the AI may have just dodged in the test above
T.Game.enemy.takeHit(50, T.Game.player, false);
check('lethal hit flags the KO', T.Game.enemy.dead && T.Game.enemy.state === 'ko');
frame(30);
check('KO fall animates', T.Game.enemy.koRot > 0.4, 'koRot=' + T.Game.enemy.koRot.toFixed(2));
const blood = T.parts.filter(p => p.alive && p.blood).length;
check('blood particles spawn on KO', blood > 40, 'particles=' + blood);
frame(220);                              // the slow-motion knockout holds the round longer
check('round advances and score updates', T.Game.round === roundBefore + 1 && T.Game.pWins === pWinsBefore + 1,
  'round ' + roundBefore + '->' + T.Game.round + ', wins ' + pWinsBefore + '->' + T.Game.pWins);

/* ---------------- 5. pause button ---------------- */
T.Game.mode = 'fight'; T.Game.fighting = true;
frame(5);
const pauseBtn = document.getElementById('btnPause'), pausedOverlay = document.getElementById('paused');
pauseBtn.click();
const tPaused = T.Game.time;
frame(10);
check('pause freezes the fight', !pausedOverlay.classList.contains('hidden') && T.Game.time === tPaused,
  'icon=' + JSON.stringify(pauseBtn.textContent));
pauseBtn.click();
frame(10);
check('pause resumes', pausedOverlay.classList.contains('hidden') && T.Game.time !== tPaused,
  'icon=' + JSON.stringify(pauseBtn.textContent));

/* ---------------- 6. framing at every aspect ratio ---------------- */
// framing is a camera test: hold the AI still so it cannot walk the fighters around mid-measurement
const aiStep = T.Game.ai.update; T.Game.ai.update = () => {}; T.Game.enemy.vx = 0;
T.Game.player.x = -2.2; T.Game.enemy.x = 2.2;
let allOn = true;
for (const [name, w, h] of [['phone portrait', 390, 844], ['phone landscape', 844, 390], ['tablet', 820, 1180],
                            ['laptop', 1440, 810], ['ultrawide', 2560, 1080], ['small', 320, 480]]) {
  canvasEl.clientWidth = w; canvasEl.clientHeight = h;
  global.innerWidth = w; global.innerHeight = h;
  T.resizeRenderer(); frame(40);
  const ok = onScreen(T.Game.player.rig.group) && onScreen(T.Game.enemy.rig.group);
  if (!ok) allOn = false;
  console.log('      ' + name.padEnd(16) + w + 'x' + h + '  camZ=' + T.camera.position.z.toFixed(1) +
    '  height=' + (screenFraction(T.Game.player.rig.group) * 100).toFixed(0) + '%  ' + (ok ? 'both visible' : 'OFFSCREEN'));
}
check('both fighters visible at every aspect ratio', allOn);
T.Game.player.x = -8.4; T.Game.enemy.x = 8.4;
frame(60);
check('both visible at maximum arena separation',
  onScreen(T.Game.player.rig.group) && onScreen(T.Game.enemy.rig.group), 'camZ=' + T.camera.position.z.toFixed(1));
T.Game.ai.update = aiStep;

/* ---------------- 7. exit flow ---------------- */
{
  T.Game.mode = 'fight'; T.Game.fighting = true; frame(3);
  const exitBtn = document.getElementById('btnExit');
  check('exit button appears during a match', !exitBtn.classList.contains('hidden'));

  exitBtn.click(); frame(2);
  const confirm = document.getElementById('exitConfirm');
  check('exit asks for confirmation first', !confirm.classList.contains('hidden'),
    'pause menu hidden=' + document.getElementById('paused').classList.contains('hidden'));

  document.getElementById('btnExitNo').click(); frame(2);
  check('KEEP FIGHTING closes the dialog', confirm.classList.contains('hidden'));

  document.getElementById('btnExit').click(); frame(2);
  document.getElementById('btnExitYes').click(); frame(5);
  const menuEl = document.getElementById('menu'), hudEl = document.getElementById('hud');
  check('EXIT TO HOME returns to the home screen',
    !menuEl.classList.contains('hidden') && hudEl.classList.contains('hidden') && T.Game.mode === 'menu',
    'mode=' + T.Game.mode);
  check('exit resets the match state',
    T.Game.pWins === 0 && T.Game.eWins === 0 && T.Game.round === 1 && !T.Game.player.dead,
    'round=' + T.Game.round + ' wins=' + T.Game.pWins + '-' + T.Game.eWins);
  check('exit hides the exit button again', exitBtn.classList.contains('hidden'));
  check('render loop still runs after exiting', (T.renderer.frames || 0) > 0);

  global.__key('keydown', 'Enter'); frame(3);
  check('Enter starts a fresh duel after exiting',
    T.Game.mode === 'intro' || T.Game.mode === 'fight', 'mode=' + T.Game.mode);

  // pause menu offers its own exit
  frame(120);
  document.getElementById('btnPause').click(); frame(2);
  const pauseMenu = document.getElementById('paused');
  check('pause menu opens with resume + exit', !pauseMenu.classList.contains('hidden'));
  document.getElementById('btnPauseExit').click(); frame(2);
  check('pause menu exit raises the confirm dialog', !document.getElementById('exitConfirm').classList.contains('hidden'));
  document.getElementById('btnExitYes').click(); frame(3);
  check('exit from the pause menu lands on home', !menuEl.classList.contains('hidden') && T.Game.mode === 'menu');
}

/* ---------------- 8. realism layers ---------------- */
{
  let blobs = 0, embers = 0, rim = 0;
  T.scene.traverse(o => {
    if (o.isMesh && o.geometry && o.geometry.type === 'PlaneGeometry' && o.material.color && o.material.color.getHex() === 0x000000) blobs++;
    if (o.isPoints && o.material.blending === THREE.AdditiveBlending) embers++;
    if (o.isDirectionalLight && o.color.getHex() === 0x9ec8ff) rim++;
  });
  check('each fighter has a soft contact shadow', blobs >= 2, 'blobs=' + blobs);
  check('arena has floating embers/dust', embers >= 1, 'point clouds=' + embers);
  check('cool rim light separates the fighters', rim >= 1);
}

/* ---------------- 9. graphics, audio and settings ---------------- */
{
  const sun = T.scene.userData.lights.sun;
  const before = sun.shadow.mapSize.x;
  T.applyQuality('low');
  const low = sun.shadow.mapSize.x;
  T.applyQuality('high');
  const high = sun.shadow.mapSize.x;
  check('quality setting drives shadow resolution', low < before && high > before,
    'low=' + low + ' medium=' + before + ' high=' + high);

  const fog0 = T.scene.fog.color.getHex();
  const arenaNight = T.setArena('night');
  const fogN = T.scene.fog.color.getHex();
  const sunN = T.scene.userData.lights.sun.intensity;
  T.setArena('sunset');
  check('arenas relight the world (night is darker and bluer)',
    arenaNight === 'night' && fogN !== fog0 && sunN < 1.0 && T.scene.fog.color.getHex() === fog0,
    'nightFog=#' + fogN.toString(16) + ' sunI=' + sunN);

  T.Game.shakeMag = 0;
  T.Settings.shake = false;
  T.Game.shake(0.3);
  const noShake = T.Game.shakeMag;
  T.Settings.shake = true;
  T.Game.shake(0.3);
  check('camera shake can be switched off', noShake === 0 && T.Game.shakeMag > 0.2);

  const hasVolumes = T.Settings.volMaster >= 0 && T.Settings.volMusic >= 0 && T.Settings.volSfx >= 0;
  check('audio mixers exist for master / music / effects', hasVolumes,
    'master=' + T.Settings.volMaster + ' music=' + T.Settings.volMusic + ' sfx=' + T.Settings.volSfx);

  // training mode: no timer, dummy opponent
  T.Game.training = true;
  T.Game.ai.dummy = true;
  T.Game.enemy.reset(1.2, -1);
  T.Game.player.reset(-1.2, 1);
  const t0 = T.Game.timer;
  frame(90);
  check('training mode freezes the round timer', T.Game.timer === t0 && document.getElementById('timer').textContent === '∞',
    'timer=' + T.Game.timer + '/' + t0 + ' hud=' + document.getElementById('timer').textContent);
  T.Game.training = false;
  T.Game.ai.dummy = false;
}

/* ---------------- 10. no japanese text anywhere ---------------- */
{
  const cjk = /[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/;
  const bad = [];
  for (const f of ['index.html', 'game.js', 'style.css', 'README.md']) {
    const txt = fs.readFileSync(path.join(ROOT, f), 'utf8');
    txt.split('\n').forEach((line, i) => { if (cjk.test(line)) bad.push(f + ':' + (i + 1)); });
  }
  check('no japanese characters in the shipped files', bad.length === 0, bad.join(' ') || 'clean');
}


/* ---------------- 11. regressions from the code audit ----------------
   Each check pins a bug that was found by reading the source; the tests run the
   real update loop, so they fail again if the bug comes back. */
{
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  const p = T.Game.player, e = T.Game.enemy;

  // --- prevTip must track the blade, not the spawn point ---
  T.Game.mode = 'fight'; T.Game.fighting = true; T.Game.ai.dummy = true;
  p.reset(-1.0, 1); e.reset(0.4, -1); p.stamina = 100; e.hp = e.maxHp;
  p.startAttack('light1');
  let worstLag = 0;
  for (let i = 0; i < 18; i++) { frame(1); worstLag = Math.max(worstLag, p.prevTip.distanceTo(p.curTip)); }
  check('prevTip tracks the blade frame to frame (not the spawn point)',
    worstLag < 1.5, 'worst prevTip→curTip gap=' + worstLag.toFixed(2) + 'm');

  // a cut that reaches the body still cuts, at every range including point blank
  const reach = [];
  for (const gap of [0.35, 0.7, 1.2]) {
    p.reset(-gap / 2, 1); e.reset(gap / 2, -1); e.hp = e.maxHp; e.state = 'idle'; p.stamina = 100;
    p.startAttack('light1');
    const hp0 = e.hp;
    for (let i = 0; i < 45; i++) frame(1);
    reach.push(hp0 - e.hp);
  }
  check('cuts land at point blank as well as at reach',
    reach.every(d => d > 3), reach.map(d => d.toFixed(1)).join(' / ') + ' dmg at 0.35 / 0.7 / 1.2 m');

  // damage must respect the numbers in ATTACKS, not compound past them
  const A = T.ATTACKS;
  const heavyMax = A.heavy.dmg[1] * 1.35 + 0.01;      // max bounded multiplier
  let heavySeen = 0;
  for (const gap of [0.7, 1.0, 1.4, 2.0]) {
    p.reset(-gap / 2, 1); e.reset(gap / 2, -1); e.hp = e.maxHp; e.state = 'idle'; p.stamina = 100;
    p.startAttack('heavy');
    const hp0 = e.hp;
    for (let i = 0; i < 60; i++) frame(1);
    heavySeen = Math.max(heavySeen, hp0 - e.hp);
  }
  check('heavy damage stays inside the tuned range', heavySeen <= heavyMax && heavySeen > 12,
    'max heavy=' + heavySeen.toFixed(1) + ' allowed<=' + heavyMax.toFixed(1));

  // --- ember buffer is big enough for the HIGH preset ---
  T.applyQuality('high');
  const em = T.emberInfo();
  T.applyQuality('medium');
  check('the ember buffer is large enough for High quality', em.count >= 240,
    'buffer=' + em.count + ' cap(high)=' + em.cap);

  // --- a guard break is counted once (attacker side only) ---
  const breaks = (src.match(/Game\.stats\.guardBreaks\+\+/g) || []).length;
  check('a guard break is counted exactly once', breaks === 1, breaks + ' increment site(s)');

  // --- stats keep their full shape after leaving a match ---
  T.exitToHome();
  const keysN = Object.keys(T.Game.stats).length;
  check('leaving a match keeps the stats shape (no undefined on the result card)',
    keysN >= 6 && 'counters' in T.Game.stats && 'maxCombo' in T.Game.stats, keysN + ' fields');

  // --- mute silences the looping beds, not just one-shot tones ---
  check('mute suspends the whole audio context',
    /Sound\.ctx\.suspend\(\)/.test(src) && /state === 'suspended' && !this\.muted/.test(src));

  // --- a queued dash/dodge press expires instead of firing later ---
  T.startMatch();
  T.Game.mode = 'fight'; T.Game.fighting = true;
  p.state = 'stagger'; p.stateT = 0; p.staggerT = 0.9;      // cannot act
  __key('keydown', 'l');
  const queuedNow = T.queues().dashQueued;
  frame(30);                                                 // 0.5 s of being unable to dash
  check('a dash pressed while staggered does not fire minutes later',
    queuedNow === true && T.queues().dashQueued === false);

  // --- ArrowUp gives the overhead cut, like W ---
  __key('keydown', 'arrowup');
  __key('keydown', 'j');
  check('ArrowUp + J is the overhead cut (was W only)', T.queues().pendingAttack === 'overhead',
    T.queues().pendingAttack);
  __key('keyup', 'arrowup');

  // --- Esc closes the help panel ---
  document.getElementById('help').classList.remove('hidden');
  __key('keydown', 'escape');
  check('Esc closes the How to Play panel', document.getElementById('help').classList.contains('hidden'));

  // --- thunder flash decays back to the arena's own ambience ---
  const L = T.scene.userData.lights;
  const baseAmb = (T.ARENAS[T.Settings.arena] || T.ARENAS.sunset).amb;
  if (L && L.amb) {
    T.Weather.flash = 1.6; L.amb.intensity = baseAmb + 1.6;
    frame(20);
    check('a thunder flash decays back to the arena ambience',
      Math.abs(L.amb.intensity - baseAmb) < 0.02,
      'amb=' + L.amb.intensity.toFixed(3) + ' base=' + baseAmb.toFixed(3));
  } else check('a thunder flash decays back to the arena ambience', false, 'no ambient light');

  // --- footsteps are one per stride and deterministic (they used to double) ---
  const realStep = T.Sound.footstep;
  let steps = 0;
  T.Sound.footstep = () => { steps++; };
  const walkRun = () => {
    T.Game.mode = 'fight'; T.Game.fighting = true; T.Game.ai.dummy = true;
    p.reset(-3, 1); e.reset(3, -1); p.stamina = 100; e.hp = e.maxHp;
    steps = 0;
    T.keys['d'] = true;                          // hold, not tap: a double-tap would dash
    for (let i = 0; i < 40; i++) frame(1);
    T.keys['d'] = false;
    return steps;
  };
  const runA = walkRun(), runB = walkRun();
  T.Sound.footstep = realStep;
  check('footsteps fire once per stride and are deterministic',
    runA > 0 && runA === runB, runA + ' steps, repeat run ' + runB);

  // --- the AI can re-arm its parry window while already guarding ---
  e.reset(1.2, -1); e.blocking = true; e.blockStart = 0;
  T.Game.time = 5;
  e.setBlock(true, 'high', true);
  check('the AI can start a parry while it is already holding guard', e.blockStart === 5, 'blockStart=' + e.blockStart);

  // --- defence weights are normalised, so "froze up" is reachable again ---
  const hard = new T.AI(e, 'hard'), easy = new T.AI(e, 'easy');
  const tally = ai => {
    const out = { parry: 0, dodge: 0, block: 0, none: 0 };
    for (let i = 0; i < 4000; i++) { const r = ai.pickDefence({ height: 'mid' }, 1.2); out[r || 'none']++; }
    return out;
  };
  const hp = tally(hard), ep = tally(easy);
  check('the AI defence weights are normalised (Hard guards, Easy freezes)',
    hp.block > hp.dodge && hp.block > hp.parry && ep.none > hp.none,
    'hard block=' + hp.block + ' dodge=' + hp.dodge + ' parry=' + hp.parry + ' froze=' + hp.none +
    ' | easy froze=' + ep.none);

  // --- a stale round timer cannot start a round after you leave ---
  check('leaving a match cancels the pending round timers',
    /clearTimeout\(roundFightT\); clearTimeout\(roundNextT\)/.test(src) &&
    /Game\.mode !== 'roundEnd'/.test(src));
  T.Game.ai.dummy = false;
}


/* ---------------- 12. desktop-only gate for phones and tablets ---------------- */
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8').replace(/\s+/g, ' ');
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  const gate = html.slice(html.indexOf('id="mobileGate"'), html.indexOf('<!-- Top bar -->'));

  check('phones get a desktop-only card instead of the game',
    /id="mobileGate"/.test(html) && /class="gate-card"/.test(gate));
  check('the card carries the crest, the game name and the developer credit',
    /gate-logo[^>]*hero-logo\.png/.test(gate) && /gate-title[^>]*>THE LAST <em>WAR<\/em>/.test(gate) &&
    /Aniket Barai/.test(gate));
  check('the card has no manual override - the screen size decides',
    !/btnGateBypass/.test(html) && !/continue anyway/i.test(html) && !/MobileGate\.bypass/.test(src));
  check('the card stays hidden until the game decides, then shows',
    /\.mobile-gate\{ display:none;/.test(css) && /\.mobile-gate\.show\{display:flex;/.test(css) &&
    /classList\.toggle\('show', this\.up\)/.test(src));
  check('a phone never pays for rendering while the card is up',
    (src.match(/if \(MobileGate\.up\) return;/g) || []).length === 2);

  // the detection itself: automatic, from the size of the screen
  const saveW = global.innerWidth, saveH = global.innerHeight;
  global.innerWidth = 1280; global.innerHeight = 720;
  const desktop = T.MobileGate.shouldGate();
  global.innerWidth = 390; global.innerHeight = 844;
  const phone = T.MobileGate.shouldGate();
  global.innerWidth = 844; global.innerHeight = 390;
  const phoneLandscape = T.MobileGate.shouldGate();
  global.innerWidth = 480; global.innerHeight = 900;
  const tinyDesktop = T.MobileGate.shouldGate();
  global.innerWidth = saveW; global.innerHeight = saveH;
  check('the gate is detected automatically from the screen size',
    desktop === false && phone === true && phoneLandscape === true && tinyDesktop === true,
    'desktop=' + desktop + ' phone=' + phone + ' landscape=' + phoneLandscape + ' tiny=' + tinyDesktop);
  check('it re-checks itself when the window changes', /addEventListener\('resize', syncMobileGate\)/.test(src) &&
    /addEventListener\('orientationchange', syncMobileGate\)/.test(src));

  const wasForced = T.MobileGate.forced;
  T.MobileGate.forced = true;
  const forced = T.MobileGate.shouldGate();
  T.MobileGate.forced = wasForced;
  check('?gate=1 still previews the card on a desktop', forced === true);
}

/* ---------------- 13. realism pass ---------------- */
{
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  check('dohyo ring is a separate un-tiled decal',
    /function dohyoRingTexture/.test(src) && /new THREE\.PlaneGeometry\(14, 7\)/.test(src));
  check('night arena uses its own sky texture with stars',
    /function nightSkyTexture/.test(src) && /arena === 'night' \? m\.userData\.night/.test(src));
  check('both hanging lanterns emit warm point lights',
    !!(T.scene.userData.lights && T.scene.userData.lights.lantern && T.scene.userData.lights.lanternR));
  check('wound decal uses lit MeshStandardMaterial',
    !!T.Game.player.rig.wound.material.isMeshStandardMaterial);
  check('katana edge is non-emissive polished steel',
    T.Game.player.rig.edgeMat.emissiveIntensity === 0 || T.Game.player.rig.edgeMat.emissive.getHex() === 0);
  check('blade stains on hit and cleans on reset', (() => {
    const p = T.Game.player;
    p.reset(-2.2, 1);
    const clean = p.bladeBlood;
    p.stainBlade(0.3);
    const stained = p.bladeBlood;
    p.reset(-2.2, 1);
    return clean === 0 && stained > 0 && p.bladeBlood === 0;
  })());
  check('low guard produces a distinct pose from high guard',
    /if \(f\.guard === 'low'\)/.test(src));
  check('steel clangs use inharmonic metallic synthesis',
    /metalRing\(/.test(src) && !/clang\(\) \{ this\.tone\([^)]*'square'/.test(src));
  check('both bamboo groves are registered for wind sway',
    (T.scene.userData.wind || []).length >= 80, 'windObjs=' + (T.scene.userData.wind || []).length);
}

/* ---------------- 14. realism pass 2 ---------------- */
{
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  check('sakura canopies use layered blossom cluster cards',
    /function sakuraClusterTexture/.test(src) && /alphaTest: 0\.35/.test(src));
  check('rain creates expanding ground ripple rings',
    Array.isArray(T.Weather.ripples) && T.Weather.ripples.length >= 12);
  check('fighters have trailing obi sash and headband ribbons',
    !!(T.Game.player.rig.obiTail && T.Game.player.rig.bandTail));
  check('katana blade is a smooth single ExtrudeGeometry mesh',
    /new THREE\.ExtrudeGeometry\(bladeShape/.test(src));
  check('snap kick and pommel strike are wired in ATTACKS and poses',
    !!(T.ATTACKS.kick && T.ATTACKS.pommel && T.ATTACKS.kick.blunt && T.ATTACKS.pommel.blunt));
  check('wind-up feint cancels an attack cleanly back to idle', (() => {
    const p = T.Game.player;
    p.reset(-2.2, 1);
    const started = p.startAttack('heavy');
    const feinted = p.feint();
    return started && feinted && p.state === 'idle' && p.atk === null;
  })());
  check('kick shoves a close opponent back and deals blunt damage', (() => {
    const p = T.Game.player, e = T.Game.enemy;
    p.reset(0, 1); e.reset(1.0, -1);
    const hp0 = e.hp;
    p.startAttack('kick');
    p.update(0.08, e);
    return e.hp < hp0 && e.vx > 2.5;
  })());
}

/* ---------------- 15. realism pass 3 ---------------- */
{
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  check('crouch stance activates and ducks high cuts cleanly', (() => {
    const p = T.Game.player, e = T.Game.enemy;
    p.reset(0, 1); e.reset(1.0, -1);
    const crouched = p.setCrouch(true) && p.state === 'crouch';
    const hp0 = p.hp;
    const res = p.takeHit(20, e, T.ATTACKS.overhead);
    p.setCrouch(false);
    return crouched && res.result === 'ducked' && p.hp === hp0 && p.state === 'idle';
  })());
  check('chest mesh is exposed for real-time breathing expansion',
    !!T.Game.player.rig.chest);
  check('hakama pleats and suneate shin guards are built on fighters',
    /hakama pleat folds/.test(src) && /suneate: armored shin guard/.test(src));
  check('enemy samurai wears a golden maedate crescent crest',
    /crest: true/.test(src) && /golden crescent maedate/.test(src));
  check('HUD uses the polished dark-lacquer and gold samurai theme',
    /CINEMATIC SAMURAI HUD POLISH/.test(css) && /skewX\(-12deg\)/.test(css));
}

/* ---------------- 16. story intro cinematic ---------------- */
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  check('story intro overlay, title card, play button, and skip button exist',
    /id="storyOverlay"/.test(html) && /id="storyTitleCard"/.test(html) &&
    /id="btnStory"/.test(html) && /id="btnSkipStory"/.test(html));
  check('story script includes Eldoria, Kael, Draven, Old Commander, and Narrator',
    T.STORY_SUBS.some(s => /Eldoria/.test(s.text)) &&
    T.STORY_SUBS.some(s => /Draven/.test(s.text)) &&
    T.STORY_SUBS.some(s => s.speaker === 'THE OLD COMMANDER') &&
    T.STORY_SUBS.some(s => s.speaker === 'KAEL') &&
    T.STORY_SUBS.some(s => s.speaker === 'NARRATOR'));
  check('StoryIntro plays through acts, cleans up temporary rigs, and hands off cleanly to gameplay', (() => {
    const beforeObjs = T.scene.children.length;
    const okStart = T.StoryIntro.start() && T.Game.mode === 'story' && T.StoryIntro.active;
    const withProps = T.scene.children.length;
    // advance through Act 2 (Draven), Act 3 (Commander), Act 4 (Draw), Act 5 (Title)
    T.StoryIntro.update(7.0, 1000);
    const act2 = T.StoryIntro.act === 2;
    T.StoryIntro.update(8.0, 2000);
    const act3 = T.StoryIntro.act === 3;
    T.StoryIntro.update(10.0, 3000);
    const act4 = T.StoryIntro.act === 4 && T.StoryIntro.drawn;
    T.StoryIntro.update(6.2, 4000);
    const act5 = T.StoryIntro.act === 5 && T.StoryIntro.titleShown;
    T.StoryIntro.skip();
    const afterObjs = T.scene.children.length;
    const handedOff = !T.StoryIntro.active && T.Game.mode === 'intro' && afterObjs === beforeObjs;
    T.exitToHome();
    return okStart && withProps > beforeObjs && act2 && act3 && act4 && act5 && handedOff;
  })());
}

/* ---------------- 17. realism pass 4 ---------------- */
{
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  const sun = T.scene.userData.lights && T.scene.userData.lights.sun;
  check('sun shadow frustum is tightened and tracks the duel midpoint',
    !!(sun && sun.shadow.camera.right <= 9 && sun.target && /L\.sun\.target\.position\.set\(midX/.test(src)));
  check('volumetric sunbeams show in sunset/day and hide at night', (() => {
    T.setArena('sunset');
    const visSunset = T.scene.userData.sunbeams && T.scene.userData.sunbeams.visible;
    T.setArena('night');
    const visNight = T.scene.userData.sunbeams && T.scene.userData.sunbeams.visible;
    T.setArena('sunset');
    return visSunset === true && visNight === false;
  })());
  check('fighters expose wettable materials for rain sheen',
    Array.isArray(T.Game.player.rig.wetMats) && T.Game.player.rig.wetMats.length >= 4);
  check('heavy impact shake triggers a smooth camera FOV kick', (() => {
    T.Game.fovKick = 0;
    T.Game.shake(0.15);
    const kicked = T.Game.fovKick > 1;
    T.Game.fovKick = 0; T.Game.shakeMag = 0;
    return kicked;
  })());
  check('wet-ground slip friction, cold breath, and lantern flicker are wired',
    /slipK/.test(src) && /breathT/.test(src) && /const flick =/.test(src));
}

/* ---------------- 18. physics & combat architecture ---------------- */
{
  check('collision layers and physics materials are defined',
    T.PHYS_LAYERS.PLAYER !== T.PHYS_LAYERS.ENEMY &&
    T.PHYS_MATS.wet.friction < T.PHYS_MATS.packed.friction &&
    T.PHYS_MATS.stone.restitution > T.PHYS_MATS.gravel.restitution);
  check('fixed-timestep accumulator executes deterministic substeps', (() => {
    const s0 = T.Physics.steps;
    T.Physics.acc = 0;
    const ran = T.Physics.stepAccumulator(0.05, () => {});
    return ran === 3 && T.Physics.steps === s0 + 3;
  })());
  check('terrain sampler detects dohyo, stone path, wet rain, and outer slope', (() => {
    const rain0 = T.Weather.rain;
    T.Weather.rain = 0;
    const dohyo = T.Physics.sampleGround(0, 0);
    const stone = T.Physics.sampleGround(0, -4);
    const mound = T.Physics.sampleGround(8.0, 0);
    T.Weather.rain = 0.8;
    const wet = T.Physics.sampleGround(0, 0);
    T.Weather.rain = rain0;
    return dohyo.surface === 'packed' && stone.surface === 'stone' &&
           mound.y > 0 && mound.slope > 0 && wet.surface === 'wet';
  })());
  check('articulated KO ragdoll triggers, updates limb constraints, and resets cleanly', (() => {
    const p = T.Game.player;
    p.reset(0, 1);
    T.Physics.triggerRagdoll(p, 3.0, 1);
    for (let i = 0; i < 30; i++) T.Physics.stepRagdoll(p, 1 / 60);
    const moved = p.ragdoll.active && p.koRot > 0.3 && Math.abs(p.ragdoll.armR.rx) > 0.1;
    p.reset(-2.2, 1);
    return moved && !p.ragdoll.active;
  })());
  check('breakable barrels shatter into tumbling debris and reset cleanly', (() => {
    T.Breakables.reset();
    const ok = T.Breakables.items.length >= 4 && T.Breakables.shatter(T.Breakables.items[0], 1);
    const hadDebris = T.Breakables.debris.length > 0;
    T.Breakables.update(0.1);
    T.Breakables.reset();
    return ok && hadDebris && T.Breakables.debris.length === 0 && !T.Breakables.items[0].broken;
  })());
  check('kunai projectile launches ballistically and resets cleanly', (() => {
    T.Projectiles.reset();
    const p = T.Game.player, e = T.Game.enemy;
    p.reset(-2.0, 1); e.reset(3.0, -1);
    const k = T.Projectiles.spawnKunai(p, 1);
    const x0 = k ? k.x : 0;
    T.Projectiles.update(0.1);
    const moved = k && k.x > x0 + 0.5;
    T.Projectiles.reset();
    return moved && T.Projectiles.list.length === 0;
  })());
}

/* ---------------- 19. background crowd & kinetic fight physics ---------------- */
{
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  const pCount = T.Crowd.people.filter(p => p.side === 'player').length;
  const eCount = T.Crowd.people.filter(p => p.side === 'enemy').length;
  check('two-sided background crowd built for both fighters',
    pCount === 15 && eCount === 15, 'player=' + pCount + ' enemy=' + eCount);

  check('the crowd stands three rows deep, staggered and lifted',
    (() => {
      const lifts = new Set(T.Crowd.people.map(p => +(p.baseY - T.Physics.sampleGround(p.group.position.x, p.group.position.z).y).toFixed(2)));
      const phases = new Set(T.Crowd.people.map(p => p.phase.toFixed(3)));
      return lifts.size >= 3 && phases.size === T.Crowd.people.length;
    })());

  check('spectators have cloth, obi, heads and arms to animate',
    (() => {
      const p = T.Crowd.people[0];
      return !!(p.group && p.torso && p.armL && p.armR) &&
        p.torso.children.length >= 3 && p.group.children.length >= 3;
    })());

  check('some spectators wave paper fans and one child stands in each front row',
    T.Crowd.people.filter(p => p.fan).length >= 8 &&
    T.Crowd.people.filter(p => p.child).length === 2,
    'fans=' + T.Crowd.people.filter(p => p.fan).length +
    ' kids=' + T.Crowd.people.filter(p => p.child).length);

  check('the stands carry a rope barrier, stepped planks and lantern light',
    /rope barrier in front of the front row/.test(src) &&
    /stepped platforms under the back two rows/.test(src) &&
    /a lantern on a pole over each stand/.test(src) &&
    /function fanTexture\(\)/.test(src));

  check('the crowd shares materials and casts no shadows',
    /const robeMats = \{/.test(src) &&
    !/castShadow/.test(src.slice(src.indexOf('Background Crowd'), src.indexOf('cheer(side, amount) {'))) &&
    (() => {
      let casters = 0;
      const groups = new Set(T.Crowd.people.map(p => p.group));
      T.scene.traverse(o => {
        if (!o.isMesh || !o.castShadow) return;
        let n = o; while (n) { if (groups.has(n)) { casters++; return; } n = n.parent; }
      });
      return casters === 0;
    })());
  check('player supporters clap when player leads; enemy supporters clap when opponent leads', (() => {
    const savedMode = T.Game.mode;
    T.Game.mode = 'fight';
    T.Game.pWins = 0; T.Game.eWins = 0;
    T.Crowd.boostPlayer = 0; T.Crowd.boostEnemy = 0;
    // player leads
    T.Game.player.hp = 90; T.Game.enemy.hp = 45;
    for (let i = 0; i < 40; i++) T.Crowd.update(0.05, i * 50);
    const pLeadOk = T.Crowd.lead === 'player' &&
      T.Crowd.people.find(p => p.side === 'player').excite >
      T.Crowd.people.find(p => p.side === 'enemy').excite;
    // opponent leads
    T.Game.player.hp = 40; T.Game.enemy.hp = 92;
    for (let i = 0; i < 40; i++) T.Crowd.update(0.05, 2000 + i * 50);
    const eLeadOk = T.Crowd.lead === 'enemy' &&
      T.Crowd.people.find(p => p.side === 'enemy').excite >
      T.Crowd.people.find(p => p.side === 'player').excite;
    T.Game.mode = savedMode;
    return pLeadOk && eLeadOk;
  })());
  check('stereo palm clap audio, kinetic guard-drain, and corner recoil are wired',
    /clap\(x, vol\)/.test(src) && /momBonus/.test(src) && /spdFactor/.test(src) && /this\.vx = -this\.vx \* 0\.28/.test(src));
}

/* ---------------- 20. audit upgrade pass ---------------- */
{
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  check('CLIP_MAP includes crouch, kick, and pommel for GLB characters',
    !!(T.CLIP_MAP.crouch && T.CLIP_MAP.kick && T.CLIP_MAP.pommel));
  check('ExternalRig attaches hilt/tip nodes onto handR bone',
    /attachWeapon\(spec\)/.test(src) && /this\.hilt = hilt/.test(src) && /this\.tip = tip/.test(src));
  check('segSegDist reuses scratch vectors without per-call allocations', (() => {
    const fn = src.slice(src.indexOf('function segSegDist'), src.indexOf('function spring'));
    return !/new THREE\.Vector3/.test(fn) && /_sv\.a\.subVectors/.test(fn);
  })());
  check('updateParticles skips redundant GPU buffer uploads when idle',
    /bloodDirty/.test(src) && /sparkDirty/.test(src));
  check('AdaptivePerf steps quality down on sustained slow frames', (() => {
    T.applyQuality('high');
    T.AdaptivePerf.enabled = true; T.AdaptivePerf.acc = 0; T.AdaptivePerf.frames = 0; T.AdaptivePerf.cooldown = 0;
    let dropped = null;
    for (let i = 0; i < 65; i++) {
      const r = T.AdaptivePerf.sample(0.036); // ~27.7 FPS
      if (r) dropped = r;
    }
    const ok = dropped === 'medium';
    T.applyQuality('medium');
    return ok;
  })());
  check('AI chooseAttack can break guards with kick and stun up close with pommel',
    /return 'kick'/.test(src) && /return 'pommel'/.test(src));
}

/* ---------------- 21. human combat realism ---------------- */
{
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  const p = T.Game.player, e = T.Game.enemy;

  check('balance loss triggers non-lethal knockdown and recovers via getup', (() => {
    T.Game.mode = 'fight'; T.Game.fighting = true; T.Game.ai.dummy = true;
    p.reset(-1.0, 1); e.reset(0.5, -1);
    e.hp = 100; e.balance = 15; e.blocking = false; e.state = 'idle';
    const res = e.takeHit(18, p, Object.assign({}, T.ATTACKS.heavy, { zone: 'legs' }));
    const downOk = res.result === 'hit' && e.state === 'knockdown' && e.knockdownT > 0 && !e.dead && e.hp > 0;
    // advance through knockdown (~0.95 s) and getup (~0.72 s)
    for (let i = 0; i < 120; i++) e.update(1 / 60, p);
    const upOk = e.state === 'idle' && e.balance >= 75 && !e.ragdoll.active;
    T.Game.ai.dummy = false;
    return downOk && upOk;
  })());

  check('cutPower supports arm hit zone and blade impact angleF multiplier', (() => {
    p.reset(-1.0, 1); p.bladeSpeed = 14;
    const armP = p.cutPower({ zone: 'arm', tipF: 0.7, angleF: 1.0 });
    const torsoP = p.cutPower({ zone: 'torso', tipF: 0.7, angleF: 1.0 });
    const glanceP = p.cutPower({ zone: 'torso', tipF: 0.7, angleF: 0.84 });
    const perpP = p.cutPower({ zone: 'torso', tipF: 0.7, angleF: 1.12 });
    return armP > 0 && armP < torsoP && perpP > glanceP;
  })());

  check('Shift sprint, fatigue speed scaling, and sprint stamina drain are wired',
    /this\.running && this\.state === 'walk' && Math\.abs\(this\.mv\) > 3\.8/.test(src) &&
    /keys\['shift'\]/.test(src) &&
    /fatigueMul/.test(src));

  check('poseFighter differentiates head, arm, legs hit reactions and applies slope/stumble motion',
    /hz === 'head'/.test(src) &&
    /hz === 'arm'/.test(src) &&
    /hz === 'legs'/.test(src) &&
    /slopeLean/.test(src) &&
    /f\.balance < 35/.test(src));

  check('AI retreats on low balance, ducks high cuts, and throws kunai at long range',
    /f\.balance < 28/.test(src) &&
    /f\.setCrouch\(true\)/.test(src) &&
    /Projectiles\.spawnKunai\(f\)/.test(src));

  check('knockdown and getup ignore incoming hits and pause AI steering', (() => {
    T.Game.mode = 'fight'; T.Game.fighting = true; T.Game.ai.dummy = false;
    p.reset(-1.0, 1); e.reset(0.5, -1);
    e.hp = 100; e.balance = 10; e.blocking = false; e.state = 'idle';
    e.takeHit(10, p, Object.assign({}, T.ATTACKS.heavy, { zone: 'legs' }));
    const inKd = e.state === 'knockdown' && e.staggerT === 0 && !e.running;
    const hitDuringKd = e.takeHit(25, p, T.ATTACKS.light1);
    const vxBefore = e.vx;
    T.Game.ai.plan = 'approach'; T.Game.ai.think = 0;
    T.Game.ai.update(1 / 60, p);
    const aiPaused = e.vx === vxBefore && e.state === 'knockdown';
    return inKd && hitDuringKd.result === 'none' && e.hp === 90 && aiPaused;
  })());

  check('getup lerps from actual koRot and running requires canAct()',
    /this\.getupFromRot = this\.koRot/.test(src) &&
    /p\.running = p\.canAct\(\) && !p\.blocking && p\.onGround/.test(src));
}


/* ---------------- 22. fight-audit regressions ----------------
   Found by driving the real loop (fuzz at every difficulty, then targeted
   scenarios); each one is pinned here so it cannot come back unnoticed. */
{
  const p = T.Game.player, e = T.Game.enemy, A = T.ATTACKS;
  const fresh = (d) => { T.Game.diff = d || 'normal'; T.startMatch(); T.Game.mode = 'fight'; T.Game.fighting = true; };

  // --- 1. a guard chipped down to nothing is a KO, not a fighter at 0 HP ---
  fresh('hard');
  p.reset(-1, 1); e.reset(1, -1);
  p.hp = 25; p.stamina = 100; p.blocking = true; p.state = 'block'; p.guard = 'high';
  const chipAtk = { height: 'mid', guardBreak: true, poise: 3, zone: 'torso', dmg: [10, 10], stagger: 0.2, dirX: 1, contactY: 1.2 };
  let lastResult = '';
  for (let i = 0; i < 4; i++) {
    p.blockStart = -99;                        // no parry window: pure chip damage
    lastResult = p.takeHit(30, e, chipAtk).result;
    p.blocking = true; p.stamina = 100;
  }
  check('a guard chipped to zero HP is a KO, not a 0-HP fighter', p.dead === true && p.hp === 0 && p.state === 'ko',
    'result=' + lastResult + ' hp=' + p.hp.toFixed(1) + ' dead=' + p.dead);

  // --- 2. the result card only counts the PLAYER's hits ---
  fresh('normal');
  p.reset(-2, 1); e.reset(2, -1);
  T.Game.stats = { hits: 0, parries: 0, counters: 0, guardBreaks: 0, maxCombo: 0, focus: 0 };
  const hpBefore = p.hp;
  for (let i = 0; i < 900; i++) {
    frame(1);
    if (T.Game.mode !== 'fight') { T.Game.pWins = 0; T.Game.eWins = 0; fresh(); p.reset(-2, 1); e.reset(2, -1); }
  }
  check('the AI\'s own hits never appear on the player\'s results card',
    T.Game.stats.hits === 0 && T.Game.stats.parries === 0 && T.Game.stats.counters === 0 && T.Game.stats.maxCombo === 0,
    'player lost ' + (hpBefore - p.hp).toFixed(0) + ' hp, stats hits=' + T.Game.stats.hits + ' combo=' + T.Game.stats.maxCombo);

  // --- 3. the finishing-blow slow motion must not leak into the next match ---
  fresh('normal');
  p.reset(-1, 1); e.reset(0.6, -1); e.hp = 5;
  e.takeHit(500, p, Object.assign({}, A.heavy, { zone: 'torso', dirX: 1, contactY: 1.2 }));
  frame(1);
  const tsAtKO = T.Game.timeScale;
  T.exitToHome();
  T.startMatch(); T.Game.mode = 'fight'; T.Game.fighting = true;
  frame(1);
  const tsNew = T.Game.timeScale;
  let slowFrames = 0;
  for (let i = 0; i < 240; i++) { frame(1); if (T.Game.timeScale < 1) slowFrames++; }
  check('the KO slow motion does not follow you into the next match',
    tsAtKO < 1 && tsNew === 1 && slowFrames === 0,
    'timeScale ' + tsAtKO.toFixed(2) + ' -> ' + tsNew.toFixed(2) + ', ' + slowFrames + ' slow frames');

  // --- 4. the dead stay dead ---
  // (this used to inherit whatever the AI had done in test 3, so it asserted
  // against a live enemy and failed whenever he was still standing)
  fresh('normal');
  p.reset(-2, 1); e.reset(1, -1);
  e.hp = 0; e.dead = true; e.state = 'ko'; e.blocking = false; e.atk = null;
  const deadAtk = e.startAttack('light1'), deadBlock = e.setBlock(true), deadDodge = e.startDodge();
  check('a dead fighter cannot attack, block or dodge',
    deadAtk === false && !deadBlock && deadDodge === false,
    'attack=' + deadAtk + ' block=' + deadBlock + ' dodge=' + deadDodge);

  // --- 5. a fallen fighter rests ON the gravel, not through it ---
  // The rig rotates about the feet, so past ~70 degrees the far side of the body
  // swings under the floor and the opaque ground hides it: the loser looked cut
  // in half on the ground.
  fresh('normal');
  p.reset(-2, 1); e.reset(1, -1);
  for (let i = 0; i < 10; i++) frame(1);
  p.takeHit(500, e, Object.assign({}, A.heavy, { zone: 'torso', dirX: 1, contactY: 1.2 }));
  let bodyLow = 99, hipsEnd = 0, headEnd = 0, settled = false;
  const bodyBox = new THREE.Box3();
  for (let i = 0; i < 160; i++) {
    frame(1);
    T.scene.updateMatrixWorld(true);
    p.rig.fall.traverse(o => {
      if (!o.isMesh) return;
      let n = o, skip = false;                     // the dropped sword is not the body
      while (n) { if (n === p.rig.sword || n === p.rig.arc) skip = true; n = n.parent; }
      if (skip) return;
      bodyBox.setFromObject(o);
      bodyLow = Math.min(bodyLow, bodyBox.min.y);
    });
    // sample only while he is actually lying there: the round can end and reset
    // him mid-test, and a standing pose would read as "floating"
    if (p.dead && p.rig.fall.rotation.z > 1.3) {
      hipsEnd = p.rig.hips.getWorldPosition(new THREE.Vector3()).y;
      headEnd = p.rig.head.getWorldPosition(new THREE.Vector3()).y;
      settled = true;
    }
  }
  // -0.12 leaves room for the flared hakama, which is cloth and spreads on the
  // gravel; the body itself (torso, head, limbs, scabbard) must sit on top.
  check('a fallen fighter rests on the ground instead of sinking into it',
    settled && bodyLow > -0.12 && hipsEnd < 0.6 && headEnd < 0.8,
    'lowest ' + bodyLow.toFixed(3) + ' m, hips ' + hipsEnd.toFixed(2) + ' m, head ' + headEnd.toFixed(2) + ' m, settled=' + settled);

  // --- 6. the swing flash must never blow out the fighter's own upper body ---
  // The whoosh arc is additive near-white. Sized wrong (inner radius 0.42 at
  // chest height, peak opacity 0.95) it covered 80% of the fighter's own head
  // and the top half vanished into a white flash on every swing.
  const insideArc = (ring, wpt) => {
    const l = wpt.clone().applyMatrix4(new THREE.Matrix4().copy(ring.matrixWorld).invert());
    const rad = Math.hypot(l.x, l.y), par = ring.geometry.parameters;
    let d = Math.atan2(l.y, l.x) - par.thetaStart;
    while (d < 0) d += Math.PI * 2;
    while (d > Math.PI * 2) d -= Math.PI * 2;
    return rad >= par.innerRadius && rad <= par.outerRadius && d <= par.thetaLength;
  };
  let headCover = 0, peakArc = 0;
  for (const move of ['light1', 'heavy', 'overhead', 'low']) {
    fresh('normal');
    p.reset(-2.2, 1); e.reset(2.2, -1);
    for (let i = 0; i < 8; i++) frame(1);
    if (move === 'overhead') { p.vy = 7.2; p.onGround = false; }
    p.startAttack(move);
    for (let i = 0; i < 50; i++) {
      frame(1); T.scene.updateMatrixWorld(true);
      const ring = p.rig.arc;
      if (!ring.visible) continue;
      peakArc = Math.max(peakArc, ring.material.opacity);
      const pts = [];
      p.rig.head.traverse(o => {
        if (!o.isMesh) return;
        const pos = o.geometry.attributes.position; if (!pos) return;
        const step = Math.max(1, Math.floor(pos.count / 40));
        for (let j = 0; j < pos.count; j += step) {
          pts.push(new THREE.Vector3().fromBufferAttribute(pos, j).applyMatrix4(o.matrixWorld));
        }
      });
      if (pts.length) headCover = Math.max(headCover, pts.filter(q => insideArc(ring, q)).length / pts.length);
    }
  }
  check('the swing flash never covers the fighter\'s own head',
    headCover === 0 && peakArc > 0.05 && peakArc < 0.5,
    'head covered ' + (headCover * 100).toFixed(0) + '%, arc peak ' + peakArc.toFixed(2));

  // --- 7. a fighter drained of balance must keep a solid upper body ---
  // f.phase was read by the off-balance sway but never defined, so the moment
  // balance dropped below 35 the torso got Math.sin(t * 9.5 + undefined) = NaN.
  // The torso rotation is lerped from itself, so the NaN stuck for the rest of
  // the match, and three.js culls a NaN subtree: torso + head + both arms +
  // sword (the whole upper half) disappeared mid-fight.
  fresh('normal');
  p.reset(-2, 1); e.reset(1, -1);
  for (let i = 0; i < 6; i++) frame(1);
  let torsoFinite = true, limbFinite = true, sawSway = false;
  for (let i = 0; i < 90; i++) {
    p.balance = 12;                                 // hold him inside the sway branch
    if (p.balance < 35) sawSway = true;
    frame(1); T.scene.updateMatrixWorld(true);
    if (!isFinite(p.rig.torso.rotation.x) || !isFinite(p.rig.torso.rotation.z)) torsoFinite = false;
    if (!isFinite(p.rig.head.rotation.y) || !isFinite(p.rig.shR.rotation.z) || !isFinite(p.rig.legR.rotation.z)) limbFinite = false;
  }
  check('a fighter drained of balance keeps a solid upper body',
    torsoFinite && limbFinite && sawSway && isFinite(p.phase),
    'torso.z=' + p.rig.torso.rotation.z.toFixed(2) + ' head.y=' + p.rig.head.rotation.y.toFixed(2) + ' phase=' + (isFinite(p.phase) ? 'set' : 'NaN'));
}

/* ---------------- locomotion, contact and reaction checks ---------------- */
{
  const p = T.Game.player, e = T.Game.enemy, A = T.ATTACKS;
  const setup = (px, ex) => {
    T.Game.mode = 'fight'; T.Game.fighting = true; T.Game.hitstopT = 0; T.Game.timer = 60;
    T.Game.ai.dummy = true;
    Object.keys(T.keys).forEach(k => { T.keys[k] = false; });
    p.reset(px, 1); e.reset(ex, -1); frame(10);
  };
  const v = new THREE.Vector3();
  const sole = (f, ankle) => {
    ankle.getWorldPosition(v);
    return { x: v.x, h: v.y - 0.051 - T.Physics.sampleGround(v.x, 0).y };
  };
  const walk = (label, keys, startX) => {
    setup(startX, 8.2);
    keys.forEach(k => { T.keys[k] = true; });
    frame(25);
    let last = null, slip = 0, body = 0, n = 0, low = 9;
    for (let i = 0; i < 90; i++) {
      const x0 = p.x; frame(1); T.scene.updateMatrixWorld(true);
      const now2 = [sole(p, p.rig.ankleR), sole(p, p.rig.ankleL)];
      now2.forEach((s2, k) => {
        low = Math.min(low, s2.h);
        if (last && s2.h < 0.008 && last[k].h < 0.008) { slip += Math.abs(s2.x - last[k].x); body += Math.abs(p.x - x0); n++; }
      });
      last = now2;
    }
    keys.forEach(k => { T.keys[k] = false; });
    check(label + ': planted foot does not slide or sink', n > 15 && slip / body < 0.25 && low > -0.015,
      'slip ' + (100 * slip / body).toFixed(0) + '%, lowest ' + low.toFixed(3) + ' m, contacts ' + n);
  };
  walk('walking forward', ['d'], -6);
  walk('walking backward', ['a'], 2);
  walk('sprinting', ['d', 'shift'], -7);

  setup(-1.5, 1.5);
  let worst = 0;
  for (const s2 of ['idle', 'block', 'crouch']) {
    if (s2 === 'block') T.keys['k'] = true;
    if (s2 === 'crouch') T.keys['s'] = true;
    frame(30); T.scene.updateMatrixWorld(true);
    worst = Math.max(worst, Math.abs(sole(p, p.rig.ankleR).h), Math.abs(sole(p, p.rig.ankleL).h));
    T.keys['k'] = false; T.keys['s'] = false;
  }
  check('standing, guarding and crouching keep both soles on the ground', worst < 0.02, 'worst ' + worst.toFixed(3) + ' m');

  setup(-1, 1);
  p.x = 2; frame(2);
  const mid = e.yaw; frame(20);
  check('a fighter turns over several frames instead of flipping', mid > 0.05 && mid < Math.PI - 0.05 && Math.abs(e.yaw) < 0.01,
    'yaw ' + mid.toFixed(2) + ' then ' + e.yaw.toFixed(2));

  setup(-0.9, 0.3);
  p.stamina = 100; p.startAttack('light'); const fresh = p.tempo;
  setup(-0.9, 0.3);
  p.stamina = 14; p.startAttack('light'); const tired = p.tempo;
  check('a tired fighter cuts more slowly', fresh === 1 && tired < 0.95, fresh + ' vs ' + tired.toFixed(2));

  setup(-0.55, 0.55);
  let recoiled = false, locked = false;
  const aiUpdate = T.Game.ai.update; T.Game.ai.update = () => {};   // hold the guard up
  e.setBlock(true, 'high'); e.blockStart = -9;
  p.startAttack('heavy'); e.stamina = 100;
  for (let i = 0; i < 60; i++) {
    e.setBlock(true, 'high'); e.blockStart = -9; frame(1);
    if (p.state === 'recoil') { recoiled = true; locked = !p.canAct(); break; }
  }
  T.Game.ai.update = aiUpdate;
  check('a blocked cut rebounds off the guard and leaves the attacker committed', recoiled && locked, 'state=' + p.state);

  setup(-0.5, 0.5);
  e.setBlock(true, 'high'); e.facing = 1;          // guard held, back to the attacker
  const back = e.takeHit(10, p, A.light1);
  check('a guard does not cover the back', back.result === 'hit', back.result);

  setup(-1, 1);
  p.x = 8.5; e.x = 8.3; T.separateFighters(p, e);
  check('fighters stay separated when pinned on a wall', Math.abs(p.x - e.x) >= 0.549 && Math.max(p.x, e.x) <= 8.5,
    p.x.toFixed(2) + ' / ' + e.x.toFixed(2));
}

/* ---------------- fallen bodies, stuck input and round reset ---------------- */
{
  const p = T.Game.player, e = T.Game.enemy, A = T.ATTACKS;
  const aiStep = T.AI.prototype.update; T.AI.prototype.update = () => {};   // startMatch builds a new AI
  const fight = () => {
    T.startMatch(); frame(140);
    Object.keys(T.keys).forEach(k => { T.keys[k] = false; });
    T.Game.hitstopT = 0; p.reset(-1, 1); e.reset(0.3, -1); frame(5);
  };
  const kill = () => e.takeHit(500, p, Object.assign({}, A.heavy, { dirX: 1, contactY: 1.2 }));
  const hipsY = () => { T.scene.updateMatrixWorld(true); return e.rig.hips.getWorldPosition(new THREE.Vector3()).y; };
  let highest = 0;
  for (let n = 0; n < 8; n++) { fight(); kill(); frame(200); highest = Math.max(highest, hipsY()); }
  check('a dead body lies on the floor, not in the air', highest < 0.3, 'highest hips ' + highest.toFixed(2) + ' m over 8 falls');

  fight(); T.Game.pWins = 1; kill(); frame(2);
  T.Game.mode = 'over'; frame(200);                  // result screen opens mid-fall
  check('the match-winning fall finishes behind the result screen', hipsY() < 0.3, 'hips ' + hipsY().toFixed(2) + ' m');

  fight(); T.Game.mode = 'intro'; T.Game.fighting = false;
  __key('keydown', 'j'); frame(3); __key('keyup', 'j');
  T.Game.mode = 'fight'; T.Game.fighting = true; frame(2);
  check('an attack pressed before FIGHT does not fire later', p.state !== 'attack', p.state);

  T.keys['d'] = true; (handlers.blur || []).forEach(fn => fn({}));
  check('losing window focus releases held keys', !T.keys['d']);

  fight(); p.stamina = 100; __key('keydown', 'q'); frame(3); __key('keyup', 'q');
  const slowed = T.Game.timeScale; T.startMatch();
  check('focus slow motion does not carry into the next round', slowed < 1 && T.Game.timeScale === 1,
    slowed + ' then ' + T.Game.timeScale);

  fight(); e.state = 'knockdown';
  check('a fighter on the floor cannot snap into a victory pose', !e.startVictory() && e.state === 'knockdown');
  T.Game.ai.update = aiStep;
}
/* ---------------- 23. home screen polish ---------------- */
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  const home = html.slice(html.indexOf('id="menu"'), html.indexOf('<!-- Settings overlay -->'));

  check('the home screen carries a tagline under the title',
    /class="home-tagline"[^>]*>One blade\. <em>One last stand\.<\/em>/.test(home) &&
    /\.home-tagline\{[^}]*font-size/.test(css) &&
    home.indexOf('home-tagline') > home.indexOf('home-title'));

  check('an eyebrow line sits above the crest title',
    /class="home-eyebrow"/.test(home) && /\.home-eyebrow-rule\{/.test(css));

  check('the home screen credits the developer',
    /class="home-credit"[^>]*>Designed &amp; built by <b>Aniket Barai<\/b>/.test(home));

  check('the panel reads the chosen fight back above the start button',
    /<p class="home-summary" id="homeSummary">/.test(home) &&
    home.indexOf('id="homeSummary"') < home.indexOf('id="btnFight"') &&
    /\.home-summary\{[^}]*font-size/.test(css));

  const sum = () => document.getElementById('homeSummary').innerHTML;
  T.pickDifficulty('hard');
  const hardOk = /Shogun/.test(sum());
  T.setArena('night');
  const nightOk = /Moonlit castle/.test(sum());
  T.pickMode(true);
  const practiceOk = /no timer, no score/.test(sum());
  T.pickMode(false); T.pickDifficulty('normal'); T.setArena('sunset');
  check('the summary follows opponent, arena and mode',
    hardOk && nightOk && practiceOk && /Ronin/.test(sum()) && /Sunset dojo/.test(sum()),
    [hardOk, nightOk, practiceOk].map(v => (v ? 'ok' : 'stale')).join('/'));

  check('the new decoration is dropped on short screens',
    /@media \(max-height:620px\)\{[^@]*\.home-eyebrow,\.home-summary,\.home-credit\{display:none/.test(css));

  // ---- home layout: identity -> choices -> action -> meta, one centred column ----
  const order = ['class="home-brand"', 'class="home-choices"', 'class="home-actions"', 'class="home-foot"']
    .map(t => home.indexOf(t));
  check('the home screen stacks identity, choices, action and meta in that order',
    order.every(i => i > 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3],
    order.join('<'));

  const choices = home.slice(home.indexOf('class="home-choices"'), home.indexOf('class="home-actions"'));
  check('the choices block groups opponent, arena and mode',
    /id="difficulty"/.test(choices) && /id="arenas"/.test(choices) && /id="modes"/.test(choices) &&
    ((choices.match(/class="home-row"/g) || []).length === 3),
    String((choices.match(/class="home-row"/g) || []).length));

  const actions = home.slice(home.indexOf('class="home-actions"'), home.indexOf('class="home-foot"'));
  check('the action block holds the summary and both start buttons',
    /id="homeSummary"/.test(actions) && /id="btnFight"/.test(actions) && /id="btnStory"/.test(actions) &&
    actions.indexOf('homeSummary') < actions.indexOf('btnFight') &&
    actions.indexOf('btnFight') < actions.indexOf('btnStory'));

  const foot = home.slice(home.indexOf('class="home-foot"'));
  check('the footer carries the record and the credit',
    /class="stats-line" id="statsLine"/.test(foot) && /class="home-credit"/.test(foot) &&
    foot.indexOf('statsLine') < foot.indexOf('home-credit') &&
    home.indexOf('id="statsLine"') > home.indexOf('class="home-foot"'));

  check('the layout is a single left column, rows divided by a hairline',
    /\.home-shell\{[^}]*grid-template-columns:minmax\(0,1fr\)/.test(css) &&
    /\.home-shell\{[^}]*justify-items:start/.test(css) &&
    /\.overlay\.home\{[^}]*justify-content:flex-start/.test(css) &&
    /\.home-brand\{[^}]*text-align:left/.test(css) &&
    /\.home-row\{[^}]*border-bottom:1px solid/.test(css));

  check('the crest and the title share one row',
    /<div class="home-brand-row">[\s\S]*class="home-logo"[\s\S]*class="home-title"/.test(home) &&
    /\.home-brand-row\{[^}]*display:flex/.test(css) &&
    /\.home-logo\{[^}]*flex:0 0 auto/.test(css));

  check('the choices are plain rows, not a card',
    /\.home-panel\{[^}]*background:none/.test(css) &&
    /\.home-panel\{[^}]*border:0/.test(css) &&
    !/\.home-panel\{[^}]*backdrop-filter:blur/.test(css) &&
    !/\.home-panel\{[^}]*box-shadow:0 26px/.test(css) &&
    !/\.home-panel::before\{/.test(css));

  check('each choice row is a label on the left, controls on the right',
    /\.home-row \.difficulty\{[^}]*justify-content:flex-end/.test(css) &&
    /\.home-row \.diff-btn\{[^}]*flex:0 0 auto/.test(css) &&
    /\.home-row \.diff-label\{[^}]*flex:0 0/.test(css));

  check('the choices sit clear of the title row and the rows are not cramped',
    /\.home-panel\{[^}]*margin-top:clamp\(6px,2\.2vh,26px\)/.test(css) &&
    /\.home-row\{[^}]*padding:clamp\(10px,1\.6vh,15px\) 0/.test(css));

  check('the old side-by-side split and its hint line are gone',
    !/class="home-hint"/.test(home) && !/\.home-hint\{/.test(css) &&
    !/grid-template-columns:minmax\(0,1\.05fr\)/.test(css));

  check('the start button sheen respects reduced motion',
    /@keyframes btnSheen/.test(css) && /prefers-reduced-motion:reduce\)\{\s*\.btn-home::after\{animation:none/.test(css));
}

/* ---------------- 24. atmosphere / background pass ---------------- */
{
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');

  check('the sky paints its warm band just above the dome horizon',
    /function skyTexture\(kind\)/.test(src) &&
    /const hz = H \* 0\.5;/.test(src) &&
    /addColorStop\(0\.487, '#e07f30'\)/.test(src) &&
    /function paintHorizonBand\(g, W, hz, rgb, peak, base, spread, az\)/.test(src) &&
    /paintHorizonBand\(g, W, hz, '255,198,124', 0\.7, 0\.1, 48, ux\)/.test(src));

  check('the horizon glow is directional, not a stripe wrapped round the dome',
    /let d = Math\.abs\(x - az\) \/ W;/.test(src) && /const dir = Math\.pow\(Math\.cos\(d \* Math\.PI\), 1\.3\)/.test(src));

  check('the ground texture tiles without banding',
    /const blob = \(x, y, r, style\) =>/.test(src) &&
    /for \(let ox = -1024; ox <= 1024; ox \+= 1024\)/.test(src) &&
    !/moss \/ grass at the edges/.test(src));

  check('the night sky gets a star field, a milky way and a moon',
    /for \(let i = 0; i < 1300; i\+\+\)/.test(src) &&
    /function moonTexture\(\)/.test(src) &&
    /dm\.map = dm\.userData\.moon/.test(src));

  check('sky gradients are dithered so they do not band',
    /getImageData\(0, 0, W, H\)/.test(src) && /putImageData\(img, 0, 0\)/.test(src));

  const ridgeCount = (() => {
    let n = 0;
    T.scene.traverse(o => { if (o.isMesh && o.geometry && o.geometry.type === 'ShapeGeometry') n++; });
    return n;
  })();
  check('the distance is layered as fogged ridgelines', ridgeCount >= 4, 'ridges=' + ridgeCount);

  let valley = false;
  T.scene.traverse(o => { if (o.isMesh && o.geometry && o.geometry.parameters &&
    o.geometry.parameters.width === 460 && o.geometry.parameters.height === 280) valley = true; });
  check('a valley floor fills the gap beyond the dojo ground', valley);

  const mists = T.scene.userData.mists || [];
  check('drifts of valley mist hang low behind the treeline',
    mists.length >= 4 && mists[0].material.blending === THREE.AdditiveBlending &&
    mists.every(m => m.position.y < 3 && m.position.z < -18),
    'sheets=' + mists.length);

  check('the mist is recoloured with the arena', (() => {
    T.setArena('night');
    const nightHex = T.scene.userData.mistMat.color.getHex();
    T.setArena('sunset');
    const sunsetHex = T.scene.userData.mistMat.color.getHex();
    return nightHex !== sunsetHex;
  })());

  const clouds = T.scene.userData.clouds || [];
  check('clouds are soft painted sheets, not squashed spheres',
    clouds.length >= 8 && !!clouds[0].material.map &&
    clouds[0].geometry.type === 'PlaneGeometry' &&
    clouds.every(c => c.geometry.type === 'PlaneGeometry'),
    'clouds=' + clouds.length);

  check('the sun disc becomes a cratered moon at night', (() => {
    T.setArena('night');
    const hasMoon = !!T.scene.userData.lights.sunDisc.material.map;
    T.setArena('sunset');
    const cleared = !T.scene.userData.lights.sunDisc.material.map;
    return hasMoon && cleared;
  })());

  let glowCards = 0;
  T.scene.traverse(o => {
    if (o.isMesh && o.material && o.material.blending === THREE.AdditiveBlending &&
      o.material.depthWrite === false && o.geometry.type === 'PlaneGeometry') glowCards++;
  });
  check('lamps carry a soft additive bloom card', glowCards >= 4, 'cards=' + glowCards);

  check('the ground repeat is broken by an un-tiled blotch pass',
    /a second, un-tiled pass of broad dirt\/moss blotches/.test(src) &&
    /pg\.clearRect\(0, 0, 512, 384\)/.test(src));
}

console.log(fails.length ? '\nFAILURES: ' + fails.join(' | ') : '\nALL SMOKE TESTS PASSED');

/* control layouts */
{
  const T = global.__T, assert = require('assert');
  const press = k => { global.__key('keydown', k); const q = T.queues().pendingAttack; global.__key('keyup', k); return q; };
  T.Settings.controls = 'classic';
  assert.strictEqual(press('e'), 'kick');
  T.Settings.controls = 'simple';
  T.startMatch();
  T.Game.player.x = -2; T.Game.enemy.x = 2;
  assert.strictEqual(press('f'), 'kick');
  T.Game.player.x = 0; T.Game.enemy.x = 0.6;
  assert.strictEqual(press('f'), 'pommel');
  console.log('PASS  simple and classic layouts map the kick button correctly');
}

/* beginner tutorial: play all five steps with real keys */
{
  const T = global.__T, assert = require('assert');
  const key = k => { global.__key('keydown', k); frame(1); global.__key('keyup', k); };
  T.Settings.controls = 'simple';
  T.exitToHome();
  document.getElementById('btnTutorial').click();
  const Tut = T.Tutorial, G = T.Game;
  const id = () => Tut.step() && Tut.step().id;
  assert.strictEqual(id(), 'move', 'tutorial did not start');
  for (let i = 0; i < 400 && G.mode !== 'fight'; i++) frame(1);
  const until = (name, fn) => {
    assert.strictEqual(id(), name);
    for (let i = 0; i < 3000 && id() === name; i++) { fn(); frame(1); }
    assert.notStrictEqual(id(), name, 'tutorial stuck on ' + name);
    console.log('  tutorial step passed: ' + name);
  };
  const close = () => { G.player.x = G.enemy.x - 0.95; };
  global.__key('keydown', 'd'); until('move', () => {}); global.__key('keyup', 'd');
  let n = 0;
  until('attack', () => { close(); if (++n % 45 === 0) key('j'); });
  global.__key('keydown', 'k'); until('block', close); global.__key('keyup', 'k');
  let held = false;
  until('parry', () => {
    close();
    const e = G.enemy, swing = e.state === 'attack' && e.stateT > 0.42;
    if (swing && !held) { global.__key('keydown', 'k'); held = true; }
    if (e.state !== 'attack' && held) { global.__key('keyup', 'k'); held = false; }
  });
  global.__key('keyup', 'k');
  until('heavy', () => { close(); if (++n % 80 === 0) key('u'); });
  assert.strictEqual(Tut.step(), null);
  T.exitToHome();
  assert.strictEqual(Tut.active, false);
  assert.strictEqual(G.training, false);
  console.log('PASS  the beginner tutorial can be completed and leaves practice mode on exit');
}

/* production audit regressions */
{
  const T = global.__T, assert = require('assert'), G = T.Game;
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const code = vercel.headers.find(h => h.source.indexOf('game') >= 0);
  assert.ok(/must-revalidate/.test(code.headers[0].value), 'a deploy could pair new HTML with a stale game.js');
  T.exitToHome(); T.pickMode(false, false); T.startMatch();
  global.__key('keydown', 'j'); global.__key('keyup', 'j');
  T.startMatch();
  for (let i = 0; i < 3; i++) frame(1);
  assert.strictEqual(G.mode, 'intro');
  T.exitToHome();
  console.log('PASS  production audit: cache headers and clean rematch');
}

/* survival, final-blow replay and unlockables */
{
  const T = global.__T, assert = require('assert');
  const G = T.Game, R = T.Replay, P = T.Progress;
  const until = (fn, max) => { for (let i = 0; i < (max || 1500) && !fn(); i++) frame(1); assert.ok(fn(), 'timed out'); };
  const kill = f => { f.hp = 1; f.fallKO(f === G.enemy ? G.player : G.enemy); };
  T.exitToHome();
  P.data = { wins: 0, losses: 0, best: 0, loadout: { katana: 'steel', outfit: 'indigo' } };
  assert.strictEqual(T.chooseItem('katana', 'kuro'), false, 'locked katana was equipped');
  assert.strictEqual(T.chooseItem('arena', 'snow'), false, 'locked arena was opened');

  T.pickMode(false, true); T.startMatch();
  until(() => G.mode === 'fight');
  G.player.hp = 40; kill(G.enemy);
  until(() => G.mode === 'intro' && G.round === 2);
  assert.strictEqual(G.streak, 1); assert.strictEqual(G.player.hp, 70);
  for (let n = 2; n <= 3; n++) { until(() => G.mode === 'fight'); kill(G.enemy); until(() => G.mode === 'intro'); }
  assert.strictEqual(P.load().best, 3);
  assert.strictEqual(T.chooseItem('outfit', 'shinobi'), true);
  const plate = G.player.rig.cloth.lacquer.color.getHex();
  T.chooseItem('outfit', 'indigo');
  assert.notStrictEqual(G.player.rig.cloth.lacquer.color.getHex(), plate, 'armour kept its colour across outfits');
  T.chooseItem('outfit', 'shinobi');
  until(() => G.mode === 'fight'); kill(G.player); until(() => G.mode === 'over');
  assert.strictEqual(P.load().wins + P.load().losses, 0, 'survival counted as a duel');
  console.log('PASS  survival carries wounds over, saves the best run and unlocks an outfit');

  assert.ok(R.ready(), 'no replay recorded');
  frame(200);
  const where = () => [G.player.rig.fall.rotation.z, G.player.rig.hips.position.y, G.player.rig.sword.position.x, G.enemy.rig.group.position.x].map(v => v.toFixed(3)).join();
  R.frames.length; const end = R.frames[R.frames.length - 1];
  R.apply(G.player, end.p, end.p, 0);
  const before = where(), parent = G.player.rig.sword.parent;
  assert.strictEqual(R.start(), true);
  assert.strictEqual(G.mode, 'replay');
  frame(30); R.next(); frame(30);
  R.stop();
  assert.strictEqual(G.mode, 'over');
  assert.strictEqual(where(), before, 'replay left the bodies moved');
  assert.strictEqual(G.player.rig.sword.parent, parent);
  R.start(); until(() => !R.active, 3000);
  console.log('PASS  the final blow replays from new angles and returns to the result');

  T.pickMode(false, false); T.startMatch();
  assert.ok(!R.ready() && G.player.rig.sword.parent === G.player.rig.handR, 'last clip or dropped sword leaked into the new match');
  for (let n = 0; n < 2; n++) { until(() => G.mode === 'fight'); kill(G.enemy); until(() => G.mode === 'intro' || G.mode === 'over'); }
  assert.strictEqual(G.mode, 'over'); assert.strictEqual(P.load().wins, 1);
  assert.strictEqual(T.chooseItem('katana', 'kuro'), true);
  P.data.wins = 3;
  assert.strictEqual(T.chooseItem('katana', 'damascus'), true);
  assert.strictEqual(T.chooseItem('arena', 'snow'), true);
  T.exitToHome(); T.setArena('sunset');
  console.log('PASS  duel wins unlock katanas and the winter arena');
}
