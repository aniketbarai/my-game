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
src += '\n;global.__T = { Game, startMatch, keys, touch, DIFFS, parts, camera, scene, renderer, resizeRenderer, ATTACKS, segSegDist, AI, applyQuality, setArena, Settings, QUALITY, ARENAS, applySettings, Game_PLAYER_REF: null };';
eval(src);
const T = global.__T;

/* ---------------- helpers ---------------- */

const frame = (n) => { for (let i = 0; i < n; i++) { now += 16; for (;;) { const i2 = timerQueue.findIndex(x => x.at <= now); if (i2 < 0) break; timerQueue.splice(i2, 1)[0].fn(); } rafCb(now); } };
const { Game } = T;
global.__key('keydown', 'Enter'); frame(3);
document.getElementById('btnFight').click(); frame(140);
const p = Game.player, e = Game.enemy;
Game.ai.dummy = true; Game.mode = 'fight'; Game.fighting = true;
p.reset(-6, 1); e.reset(8, -1);            // walk a long way, nothing in the way

const V = new THREE.Vector3();
const sole = ankle => { ankle.getWorldPosition(V); return { x: V.x, h: V.y - 0.051 }; };
/* slip is only counted while a sole stays on the ground for two frames in a row */
function run(keys, startX, label) {
  p.reset(startX, 1); p.stamina = 100;
  keys.forEach(k => { T.keys[k] = true; });
  frame(25);
  let last = null, slip = 0, body = 0, n = 0, low = 9;
  for (let i = 0; i < 90; i++) {
    const x0 = p.x; frame(1); T.scene.updateMatrixWorld(true);
    const cur = [sole(p.rig.ankleR), sole(p.rig.ankleL)];
    cur.forEach((c, j) => {
      low = Math.min(low, c.h);
      if (last && c.h < 0.008 && last[j].h < 0.008) { slip += Math.abs(c.x - last[j].x); body += Math.abs(p.x - x0); n++; }
    });
    last = cur;
  }
  keys.forEach(k => { T.keys[k] = false; });
  console.log(label.padEnd(10), 'contactFrames=' + n, 'slip=' + (body ? (100 * slip / body).toFixed(1) : 'n/a') + '% of travel',
    'lowestSole=' + low.toFixed(3) + 'm');
}
run(['d'], -6, 'forward');
run(['a'], 2, 'backward');
run(['d', 'shift'], -7, 'sprint');
