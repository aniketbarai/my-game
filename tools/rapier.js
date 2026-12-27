/* Checks barrel debris under Rapier in the real game code. Run: node tools/rapier.js */
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
global.window = global;
require(path.join(ROOT, 'vendor/rapier.min.js'));
const code = cut('const PHYS_LAYERS', '/* ================= Physical Ballistic');
const stubs = `const webglOK = false, scene = null, Weather = undefined, Game = { player: null, enemy: null };
  const rand = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const THREE = { MeshStandardMaterial: function () {} };
  const Sound = { footstep() {}, noise() {} }, spawnDust = () => {};`;
const { Physics, Breakables, RapierWorld } = new Function(stubs + code + 'return { Physics, Breakables, RapierWorld };')();
RapierWorld.init().then(ok => {
  assert(ok, 'Rapier did not start');
  const item = { x: 6.2, z: 0, broken: false };
  Breakables.shatter(item, 1);
  assert.strictEqual(Breakables.debris.length, 16);
  for (let i = 0; i < 300; i++) Breakables.update(Physics.FIXED_DT);
  Breakables.debris.forEach(d => assert(d.body && d.y > -0.05 && d.y < 1.5, 'piece not resting on ground: ' + d.y));
  Breakables.reset();
  assert.strictEqual(RapierWorld.world.bodies.len(), 2, 'debris bodies leaked');
  console.log('PASS  Rapier debris lands, rests and is cleaned up');
}).catch(e => { console.error(e); process.exit(1); });
