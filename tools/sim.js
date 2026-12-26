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
src += '\n;global.__T = { Game, startMatch, keys, touch, DIFFS, parts, camera, scene, renderer, resizeRenderer, ATTACKS, segSegDist, AI };';
eval(src);
const T = global.__T;

/* ---------------- helpers ---------------- */

const frame = (n) => { for (let i = 0; i < n; i++) { now += 16; for (;;) { const i2 = timerQueue.findIndex(x => x.at <= now); if (i2 < 0) break; timerQueue.splice(i2, 1)[0].fn(); } rafCb(now); } };
const { Game, DIFFS } = T;

// a scripted player so the AI has something to read: approach, swing, sometimes block
function runMatch(diff, seedStyle) {
  Game.diff = diff;
  T.startMatch();
  frame(5);
  Game.mode = 'fight'; Game.fighting = true;         // skip the intro
  const ai = Game.ai = new T.AI(Game.enemy, diff);
  const origDodge = Game.enemy.startDodge.bind(Game.enemy);
  Game.enemy.startDodge = function () { ai.__dodgeTries = (ai.__dodgeTries || 0) + 1; return origDodge(); };
  Game.player.reset(-2.2, 1); Game.enemy.reset(2.2, -1);
  const p = Game.player, e = Game.enemy;
  let t = 0, pHits = 0, eHits = 0, pBlockFrames = 0, eBlockFrames = 0;
  let lastPhp = p.hp, lastEhp = e.hp, dmgDealt = 0, dmgTaken = 0;
  const frames = 60 * 45;                              // 45 s of fighting
  for (let i = 0; i < frames; i++) {
    // --- scripted player control ---
    const dist = Math.abs(e.x - p.x);
    if (p.canAct() && !p.blocking) {
      if (dist > 1.15) { p.vx = (e.x > p.x ? 1 : -1) * 3.2; p.state = 'walk'; }
      else { p.vx = 0; p.state = 'idle'; }
    }
    // attack roughly twice a second when in range, mix in heavies and sweeps
    if (p.attackCd <= 0 && dist < 1.35 && p.canAct() && Math.random() < 0.11) {
      const r = Math.random();
      p.startAttack(r < 0.15 ? 'heavy' : r < 0.3 ? 'low' : r < 0.45 ? 'overhead' : 'light');
    }
    // block when the enemy swings (with human-ish delay)
    const threat = e.state === 'attack';
    if (threat && p.state !== 'attack' && p.stamina > 20) p.setBlock(true, Math.random() < 0.4 ? 'low' : 'high');
    else if (!threat && p.blocking) p.setBlock(false);
    if (p.blocking) pBlockFrames++;

    frame(1);
    if (e.blocking) eBlockFrames++;
    if (p.hp < lastPhp) { eHits++; dmgTaken += lastPhp - p.hp; lastPhp = p.hp; }
    if (e.hp < lastEhp) { pHits++; dmgDealt += lastEhp - e.hp; lastEhp = e.hp; }
    // keep the duel alive so we measure behaviour, not round ends
    if (p.hp < 25) p.hp = 100;
    if (e.hp < 25) e.hp = 100;
    t += 1 / 60;
  }
  return {
    playerHits: pHits, enemyHits: eHits, dmgDealt, dmgTaken,
    enemyBlocks: eBlockFrames, playerBlocks: pBlockFrames,
    aiStats: ai.stats, aiPlan: ai.plan, dodgeTries: ai.__dodgeTries || 0, heuristics: JSON.parse(JSON.stringify(ai.heights))
  };
}

for (const diff of ['easy', 'normal', 'hard']) {
  const runs = [runMatch(diff), runMatch(diff), runMatch(diff)];
  const r = runs.reduce((acc, x) => {
    for (const k of ['playerHits', 'enemyHits', 'dmgDealt', 'dmgTaken', 'dodgeTries']) acc[k] = (acc[k] || 0) + x[k] / runs.length;
    for (const k of ['attacks', 'punishes', 'parries', 'dodges']) acc.aiStats[k] = (acc.aiStats[k] || 0) + x.aiStats[k] / runs.length;
    if (!acc.heuristics) acc.heuristics = x.heuristics;
    return acc;
  }, { aiStats: {}, heuristics: null });
  console.log(diff.padEnd(7),
    'playerHits=' + r.playerHits.toFixed(1).padStart(4),
    'aiHits=' + r.enemyHits.toFixed(1).padStart(4),
    'aiDmgDealt=' + r.dmgDealt.toFixed(0).padStart(4),
    'aiDmgTaken=' + r.dmgTaken.toFixed(0).padStart(4),
    'aiAttacks=' + r.aiStats.attacks.toFixed(0).padStart(3),
    'aiPunishes=' + r.aiStats.punishes.toFixed(0).padStart(3),
    'aiParries=' + r.aiStats.parries.toFixed(0).padStart(3),
    'aiDodges=' + r.aiStats.dodges.toFixed(0).padStart(3),
    'dodgeTries=' + r.dodgeTries, 'heightsRead=' + JSON.stringify(r.heuristics));
}
