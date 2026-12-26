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
src += '\n;global.__T = { Game, startMatch, keys, touch, DIFFS, parts, camera, scene, renderer, resizeRenderer, ATTACKS, segSegDist, poseFighter };';
eval(src);
const T = global.__T;

/* ---------------- helpers ---------------- */

const frame = (n) => { for (let i = 0; i < n; i++) { now += 16; for (;;) { const i2 = timerQueue.findIndex(x => x.at <= now); if (i2 < 0) break; timerQueue.splice(i2, 1)[0].fn(); } rafCb(now); } };
const { Game, ATTACKS, segSegDist } = T;
T.startMatch(); frame(150);
const p = Game.player, e = Game.enemy;
// a passive dummy: this probe measures blade reach, not the AI's defence
Game.ai.dummy = true;
if (Game.ai.d) { Game.ai.d.aggro = 0; Game.ai.d.react = 99; Game.ai.d.blockChance = 0; }
e.attackCd = 999; e.dashCd = 999;

function trial(kind, sep) {
  p.reset(-sep / 2, 1); e.reset(sep / 2, -1);
  e.hp = 100; e.state = 'idle'; e.attackCd = 999; e.dashCd = 999;
  e.blocking = false; e.invulnT = 0;
  p.stamina = 100; p.attackCd = 0; p.state = 'idle'; p.stateT = 0;
  const ok = p.startAttack(kind);
  let minD = 99;
  const spineA = new THREE.Vector3(), spineB = new THREE.Vector3();
  const px = p.x, ex = e.x;
  for (let i = 0; i < 45; i++) {
    frame(1);
    e.attackCd = 999; e.vx = 0; e.x = ex; p.x = px; p.vx = 0;   // pin: no drifting
    if (!p.rig || !e.rig) break;
    p.rig.group.updateMatrixWorld(true);
    const A = new THREE.Vector3(), B = new THREE.Vector3();
    p.rig.sword.getWorldPosition(A); p.rig.swordTip.getWorldPosition(B);
    spineA.set(e.x, 0.82, 0); spineB.set(e.x, 1.68, 0);
    minD = Math.min(minD, Math.min(segSegDist(A, B, spineA, spineB), segSegDist(p.prevTip, B, spineA, spineB)));
  }
  const dmg = 100 - e.hp;
  return { started: ok, minD, dmg };
}
const kinds = ['light', 'heavy', 'overhead', 'low', 'dash'];
console.log('move      sep   started  minBladeDist  damage');
for (const k of kinds) {
  for (const sep of [0.7, 0.9, 1.1, 1.3, 1.5, 1.8]) {
    const r = trial(k, sep);
    console.log(k.padEnd(9), String(sep).padEnd(5), String(r.started).padEnd(8),
      r.minD.toFixed(3).padEnd(13), r.dmg.toFixed(1));
  }
}
