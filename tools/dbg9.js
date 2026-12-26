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
src += '\n;global.__T = { Game, startMatch, keys, touch, DIFFS, parts, camera, scene, renderer, resizeRenderer, ATTACKS, segSegDist, AI, GAIT, legAtPhase, applyQuality, setArena, Settings, QUALITY, ARENAS, applySettings, Game_PLAYER_REF: null };';
eval(src);
const T = global.__T;

/* ---------------- helpers ---------------- */
const frame = (n) => { for (let i = 0; i < n; i++) { now += 16; for (;;) { const i2 = timerQueue.findIndex(x => x.at <= now); if (i2 < 0) break; timerQueue.splice(i2, 1)[0].fn(); } rafCb(now); } };
const { Game } = T;
global.__key('keydown', 'Enter'); frame(3);
document.getElementById('btnFight').click(); frame(140);
const p = Game.player, e = Game.enemy;
Game.ai.dummy = true;
p.reset(-1.05, 1); e.reset(6.5, -1);
p.startAttack('heavy');
const a = T.ATTACKS.heavy, cEnd = a.wind + a.cut;
let prev = null;
for (let i = 0; i < 40; i++) {
  frame(1);
  const t = p.curTip;
  const d = prev ? Math.hypot(t.x - prev.x, t.y - prev.y) : 0;
  console.log(i, 'stateT=' + p.stateT.toFixed(3), 'cEnd=' + cEnd.toFixed(3), p.state,
    'tip=' + t.x.toFixed(2) + ',' + t.y.toFixed(2), 'step=' + d.toFixed(3), 'spd=' + (p.bladeSpeed||0).toFixed(1));
  prev = { x: t.x, y: t.y };
  if (p.stateT > cEnd + 0.2) break;
}
console.log('--- joint trace ---');
p.reset(-1.05, 1); e.reset(6.5, -1); p.startAttack('heavy');
for (let i = 0; i < 26; i++) {
  frame(1);
  if (p.stateT > cEnd - 0.08) {
    const r = p.rig;
    console.log(i, 't=' + p.stateT.toFixed(3),
      'shRz=' + r.shR.rotation.z.toFixed(2), 'elRz=' + r.elR.rotation.z.toFixed(2),
      'swordZ=' + r.sword.rotation.z.toFixed(2), 'swordY=' + r.sword.rotation.y.toFixed(2),
      'torY=' + r.torso.rotation.y.toFixed(2), 'arcRot');
  }
  if (p.stateT > cEnd + 0.08) break;
}
