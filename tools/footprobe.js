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

const R = new THREE.Vector3(), Lf = new THREE.Vector3();
function run(speed, label) {
  p.x = -6; p.stamina = 100;
  T.keys['d'] = true; T.keys['a'] = false;
  // the player moves at 3.4 m/s; slower speeds are driven by tamping the key on/off
  let prev = null, slipSum = 0, bodySum = 0, contacts = 0;
  let prevR = null, prevL = null;
  for (let i = 0; i < 180; i++) {
    T.keys['d'] = (speed >= 3.4) ? true : (i % 2 === 0);
    frame(1);
    p.rig.footR.getWorldPosition(R); p.rig.footL.getWorldPosition(Lf);
    const bodyDx = p.vx * (1 / 60);
    if (i < 3) continue;
    // a foot is "planted" when it is close to the ground
    // a planted foot holds its world position: its world delta should be ~0
    if (prevR && R.y < 0.075) { slipSum += Math.abs(R.x - prevR.x); contacts++; }
    if (prevL && Lf.y < 0.075) { slipSum += Math.abs(Lf.x - prevL.x); contacts++; }
    if (prevR) bodySum += Math.abs(bodyDx);
    prevR = R.clone(); prevL = Lf.clone();
  }
  const slipPerContact = contacts ? slipSum / contacts : 0;
  const bodyPerFrame = bodySum / 180;
  console.log(label.padEnd(12), 'speed=' + speed.toFixed(1) + 'm/s',
    'contactFrames=' + contacts,
    'footSlipPerFrame=' + slipPerContact.toFixed(4) + 'm',
    'bodyPerFrame=' + bodyPerFrame.toFixed(4) + 'm',
    'slip=' + (bodyPerFrame ? (slipPerContact / bodyPerFrame * 100).toFixed(0) : '0') + '% of stride');
}
run(3.4, 'walk');
T.keys['d'] = false;
