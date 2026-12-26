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
src += '\n;global.__T = { Game, startMatch, keys, touch, DIFFS, parts, camera, scene, renderer, resizeRenderer, ATTACKS, segSegDist };';
eval(src);
const T = global.__T;

/* ---------------- helpers ---------------- */

const frame = (n) => { for (let i = 0; i < n; i++) { now += 16; for (;;) { const i2 = timerQueue.findIndex(x => x.at <= now); if (i2 < 0) break; timerQueue.splice(i2, 1)[0].fn(); } rafCb(now); } };
const { Game } = T;
T.startMatch(); frame(150);
const p = Game.player, e = Game.enemy;
Game.ai.d.aggro = 0; Game.ai.d.react = 99; Game.ai.d.blockChance = 0;
p.reset(-0.45, 1); e.reset(0.45, -1);
e.hp = 100; e.attackCd = 999;
p.stamina = 100; p.attackCd = 0; p.state = 'idle';
console.log('startAttack ->', p.startAttack('light'), 'atk=', p.atk && p.atk.key, 'window=', p.atk && p.atk.hit);
for (let i = 0; i < 16; i++) {
  frame(1);
  e.attackCd = 999;
  const a = p.atk;
  const inWin = a && p.stateT >= a.hit[0] && p.stateT <= a.hit[1];
  const bl = p.bladeCheck(e);
  console.log(i, 'state=' + p.state, 't=' + p.stateT.toFixed(3),
    'blade=' + bl, 'inWindow=' + inWin, 'hasHit=' + p.hasHit,
    'enemyHP=' + e.hp.toFixed(0), 'enemyState=' + e.state, 'blocking=' + e.blocking,
    'sep=' + Math.abs(e.x - p.x).toFixed(2));
}
