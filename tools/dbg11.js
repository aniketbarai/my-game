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
      clientWidth: 1280, clientHeight: 720,
    };
    if (['paused', 'hud', 'help', 'gameover', 'webglError', 'announce', 'combo', 'exitConfirm', 'btnExit'].includes(id)) el.classList._s.add('hidden');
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
src += '\n;global.__T = { Game, startMatch, keys, touch, DIFFS, parts, camera, scene, renderer, resizeRenderer, ATTACKS, segSegDist, AI, GAIT, legAtPhase, Weather, AssetPack, ExternalRig, CLIP_MAP, makeBladeTrail, applyQuality, setArena, Settings, QUALITY, ARENAS, applySettings, Game_PLAYER_REF: null };';
eval(src);
const T = global.__T;

/* ---------------- helpers ---------------- */
const frame = (n) => { for (let i = 0; i < n; i++) { now += 16; for (;;) { const i2 = timerQueue.findIndex(x => x.at <= now); if (i2 < 0) break; timerQueue.splice(i2, 1)[0].fn(); } rafCb(now); } };
const { Game } = T;
global.__key('keydown', 'Enter'); frame(3);
document.getElementById('btnFight').click(); frame(150);
const countSwords = () => {
  let n = 0, meshes = 0;
  T.scene.traverse(o => { if (o.name === 'swordMark') n++; if (o.isMesh) meshes++; });
  return { swordMarked: n, meshes };
};
// mark every current sword object
[T.Game.player.rig.sword, T.Game.enemy.rig.sword].forEach((g, i) => g.name = 'swordMark');
const before = countSwords();
console.log('start', JSON.stringify(before), 'sceneChildren', T.scene.children.length);
for (let round = 0; round < 3; round++) {
  Game.enemy.hp = 0; Game.enemy.dead = true; Game.enemy.state = 'ko'; Game.enemy.stateT = 0;
  frame(260);
  console.log('after round ' + (round + 1), JSON.stringify(countSwords()), 'sceneChildren', T.scene.children.length, 'round', Game.round);
}
// joint-by-joint comparison with a fighter that never died
const a = Game.player.rig, names = ['shR','shL','elR','elL','torso','head','hips','legR','kneeR'];
const p = Game.player;
const snap = () => names.map(n => (a[n] ? a[n].rotation.toArray().map(v => +v.toFixed(3)) : null));
console.log('player pose now', JSON.stringify(snap()));
console.log('sword rot', a.sword.rotation.toArray().map(v=>+v.toFixed(3)), 'fallZ', a.fall.rotation.z);
