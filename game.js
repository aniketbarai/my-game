/* BLADE DUEL — 2D sword fighting game (player vs AI)
   Pure Canvas + WebAudio. No assets, no build step. Vercel-ready static site. */
'use strict';

const W = 960, H = 540, GROUND = 462;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

/* ---------- Audio (synthesized, no files) ---------- */
const Sound = {
  ctx: null, muted: false,
  ensure() { if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch(e){} } if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },
  tone(freq, dur, type, vol, slideTo) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || 'square'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol || 0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.ctx.destination); o.start(t); o.stop(t + dur);
  },
  noise(dur, vol, freq, q) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime, len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 1200; f.Q.value = q || 1;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol || 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.ctx.destination); src.start(t);
  },
  whoosh() { this.noise(0.16, 0.25, 900, 0.7); },
  clang() { this.tone(2200, 0.12, 'square', 0.12, 1400); this.noise(0.08, 0.2, 3200, 2); },
  parry() { this.tone(3400, 0.25, 'sine', 0.2, 2600); this.tone(1700, 0.3, 'triangle', 0.15); },
  hit() { this.noise(0.12, 0.3, 500, 0.8); this.tone(160, 0.12, 'sine', 0.25, 70); },
  ko() { this.tone(90, 0.6, 'sawtooth', 0.3, 40); this.noise(0.5, 0.3, 300, 0.5); },
  jump() { this.tone(300, 0.12, 'sine', 0.08, 520); },
  click() { this.tone(700, 0.06, 'square', 0.08); }
};

/* ---------- Helpers ---------- */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const $ = id => document.getElementById(id);

/* ---------- Fighter ---------- */
class Fighter {
  constructor(x, facing, colors, name) {
    this.x = x; this.y = GROUND; this.vx = 0; this.vy = 0;
    this.facing = facing; this.colors = colors; this.name = name;
    this.w = 34; this.h = 82;
    this.hp = 100; this.maxHp = 100; this.stamina = 100;
    this.state = 'idle'; this.stateT = 0; this.walkT = 0;
    this.onGround = true; this.hasHit = false;
    this.blockStart = -9; this.blocking = false;
    this.flash = 0; this.koRot = 0; this.dead = false;
    this.combo = 0; this.comboT = 0;
    this.attackCd = 0; this.dashCd = 0;
    this.isAI = false; this.ai = null;
  }
  get cx() { return this.x; }
  get top() { return this.y - this.h; }
  reset(x, facing) {
    this.x = x; this.y = GROUND; this.vx = 0; this.vy = 0; this.facing = facing;
    this.hp = this.maxHp; this.stamina = 100; this.state = 'idle'; this.stateT = 0;
    this.hasHit = false; this.blocking = false; this.flash = 0; this.koRot = 0; this.dead = false;
    this.combo = 0; this.comboT = 0; this.attackCd = 0; this.dashCd = 0;
  }
  canAct() { return !this.dead && (this.state === 'idle' || this.state === 'walk' || this.state === 'jump' || this.state === 'block'); }
  startAttack() {
    if (!this.canAct() || this.attackCd > 0 || this.stamina < 14) return false;
    this.state = 'attack'; this.stateT = 0; this.hasHit = false; this.blocking = false;
    this.stamina -= 14; this.attackCd = 0.42; Sound.whoosh(); return true;
  }
  startDash() {
    if (!this.canAct() || this.dashCd > 0 || this.stamina < 30 || !this.onGround) return false;
    this.state = 'dash'; this.stateT = 0; this.hasHit = false; this.blocking = false;
    this.stamina -= 30; this.dashCd = 0.9; this.vx = this.facing * 620; Sound.whoosh(); return true;
  }
  setBlock(on) {
    if (this.dead) return;
    if (on && this.canAct() && this.stamina > 4) {
      if (!this.blocking) this.blockStart = Game.time;
      this.blocking = true; if (this.state !== 'jump') this.state = 'block';
    } else if (!on && this.blocking) { this.blocking = false; if (this.state === 'block') this.state = 'idle'; }
  }
  takeHit(dmg, attacker, isDash) {
    if (this.dead) return { result: 'none' };
    const parried = this.blocking && (Game.time - this.blockStart) < 0.22;
    if (this.blocking && this.stamina > 0) {
      this.stamina = Math.max(0, this.stamina - (isDash ? 26 : 14));
      this.vx = attacker.facing * (isDash ? 260 : 140);
      if (parried) {
        Sound.parry(); spawnSparks(this.cx + this.facing * -26, this.y - 52, '#fbbf24', 22);
        // Attacker staggers — free punish window
        attacker.state = 'hit'; attacker.stateT = 0; attacker.vx = attacker.facing * -180;
        Game.shake(5); Game.hitstop(0.09); Game.stats.parries++;
        showCombo('PARRY! COUNTER NOW!', '#fbbf24');
        return { result: 'parry', dmg: 0 };
      }
      Sound.clang(); spawnSparks(this.cx + this.facing * -26, this.y - 52, '#e5e7eb', 12);
      Game.shake(3); Game.hitstop(0.04);
      this.hp = Math.max(0, this.hp - dmg * 0.15);
      return { result: 'blocked', dmg: dmg * 0.15 };
    }
    // Clean hit
    this.hp = Math.max(0, this.hp - dmg);
    this.flash = 0.14; this.blocking = false;
    this.state = 'hit'; this.stateT = 0;
    this.vx = attacker.facing * (isDash ? 340 : 200);
    if (!this.onGround) this.vy = -140;
    Sound.hit(); spawnSparks(this.cx + attacker.facing * 22, this.y - 52, this.colors.main, 16);
    spawnSparks(this.cx, this.y - 52, '#ffffff', 8);
    Game.shake(isDash ? 9 : 6); Game.hitstop(isDash ? 0.09 : 0.06);
    attacker.combo++; attacker.comboT = 1.4;
    if (attacker.combo >= 2) showCombo(attacker.combo + ' HIT COMBO!', '#22d3ee');
    if (this.hp <= 0) { this.dead = true; this.state = 'ko'; this.stateT = 0; this.vy = -260; this.vx = attacker.facing * 160; Sound.ko(); Game.shake(14); }
    return { result: 'hit', dmg };
  }
  update(dt, opp) {
    this.stateT += dt; this.flash = Math.max(0, this.flash - dt);
    this.attackCd = Math.max(0, this.attackCd - dt); this.dashCd = Math.max(0, this.dashCd - dt);
    this.comboT -= dt; if (this.comboT <= 0) this.combo = 0;

    // Stamina regen
    const regen = this.blocking ? 6 : (this.state === 'attack' || this.state === 'dash' ? 4 : 20);
    this.stamina = clamp(this.stamina + regen * dt, 0, 100);

    // Face opponent when free
    if (this.canAct() && this.state !== 'block') this.facing = opp.cx >= this.cx ? 1 : -1;

    switch (this.state) {
      case 'idle': case 'walk': break;
      case 'block': this.vx *= 0.8; break;
      case 'attack': {
        const t = this.stateT;
        if (t > 0.10 && t < 0.20 && !this.hasHit) {
          const reach = 78, hx = this.cx + this.facing * reach;
          if (Math.abs(hx - opp.cx) < 52 && Math.abs((this.y - 50) - (opp.y - 50)) < 70 && !opp.dead) {
            this.hasHit = true;
            const r = opp.takeHit(rand(9, 13), this, false);
            if (r.result === 'hit') Game.stats.hits++;
          }
        }
        if (t > 0.38) this.state = 'idle';
        break;
      }
      case 'dash': {
        if (this.stateT > 0.06 && this.stateT < 0.22 && !this.hasHit) {
          if (Math.abs(this.cx - opp.cx) < 56 && Math.abs(this.y - opp.y) < 60 && !opp.dead) {
            this.hasHit = true;
            const r = opp.takeHit(rand(14, 19), this, true);
            if (r.result === 'hit') Game.stats.hits++;
          }
        }
        if (this.stateT > 0.26) { this.state = 'idle'; this.vx *= 0.4; }
        break;
      }
      case 'hit': if (this.stateT > 0.28 && this.onGround) this.state = 'idle'; break;
      case 'ko': this.koRot = clamp(this.koRot + dt * 3.2, 0, Math.PI / 2); break;
    }

    // Gravity
    if (!this.onGround || this.y < GROUND) {
      this.vy += 1500 * dt; this.y += this.vy * dt;
      if (this.y >= GROUND) { this.y = GROUND; this.vy = 0; this.onGround = true; if (this.state === 'jump') this.state = 'idle'; spawnDust(this.cx, GROUND, 6); }
    }
    // Integrate horizontal (player/AI set vx directly when walking)
    if (this.state !== 'dash') this.x += this.vx * dt; else this.x += this.vx * dt;
    this.x = clamp(this.x, 50, W - 50);
    if (this.state === 'walk') this.walkT += dt * 10;
    // Friction for knockback
    if (this.state === 'hit' || this.state === 'ko' || this.state === 'block') this.vx *= Math.pow(0.0015, dt);
    if (Math.abs(this.vx) < 4 && this.state !== 'walk' && this.state !== 'dash') this.vx = 0;
  }
  jump() {
    if (this.canAct() && this.onGround && this.state !== 'block') {
      this.vy = -640; this.onGround = false; this.state = 'jump'; Sound.jump(); spawnDust(this.cx, GROUND, 5);
    }
  }
}

/* ---------- Particles ---------- */
const particles = [];
function spawnSparks(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), s = rand(120, 420);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: rand(0.25, 0.55), t: 0, color, size: rand(1.5, 3.5), type: 'spark' });
  }
}
function spawnDust(x, y, n) {
  for (let i = 0; i < n; i++) particles.push({ x: x + rand(-16, 16), y: y - rand(0, 4), vx: rand(-60, 60), vy: rand(-50, -10), life: rand(0.3, 0.6), t: 0, color: 'rgba(200,190,170,', size: rand(3, 7), type: 'dust' });
}
const petals = [];
for (let i = 0; i < 26; i++) petals.push({ x: rand(0, W), y: rand(0, H), s: rand(0.4, 1), ph: rand(0, 6.28) });

/* ---------- AI ---------- */
const DIFFS = {
  easy:   { react: 0.55, aggro: 0.35, blockChance: 0.25, dmgMul: 0.8,  dashChance: 0.08, name: 'RONIN' },
  normal: { react: 0.38, aggro: 0.55, blockChance: 0.45, dmgMul: 1.0,  dashChance: 0.16, name: 'RONIN' },
  hard:   { react: 0.22, aggro: 0.75, blockChance: 0.65, dmgMul: 1.15, dashChance: 0.28, name: 'SHOGUN' }
};
class AI {
  constructor(fighter, diff) { this.f = fighter; this.d = DIFFS[diff]; this.think = 0; this.moveDir = 0; this.plan = 'approach'; }
  update(dt, opp) {
    const f = this.f; if (f.dead || !Game.fighting) { f.setBlock(false); f.vx = 0; return; }
    this.think -= dt;
    const dist = Math.abs(opp.cx - f.cx);
    const oppAttacking = opp.state === 'attack' || opp.state === 'dash';

    if (this.think <= 0) {
      this.think = this.d.react * rand(0.7, 1.3);
      // Defensive reaction
      if (oppAttacking && dist < 130 && Math.random() < this.d.blockChance) { this.plan = 'block'; this.think = rand(0.25, 0.5); }
      else if (dist > 95) this.plan = Math.random() < this.d.dashChance && f.stamina > 35 ? 'dash' : 'approach';
      else if (dist < 55 && Math.random() < 0.3) this.plan = 'retreat';
      else this.plan = Math.random() < this.d.aggro ? 'attack' : (Math.random() < 0.5 ? 'approach' : 'retreat');
      if (Math.random() < 0.06 && f.onGround) f.jump();
    }

    f.setBlock(this.plan === 'block' && f.stamina > 6);
    if (this.plan === 'block') { f.vx = 0; return; }

    if (this.plan === 'attack' && dist < 105) { f.vx = 0; f.startAttack(); this.plan = 'approach'; }
    else if (this.plan === 'dash' && dist > 90 && dist < 340) { f.startDash(); this.plan = 'approach'; }
    else if (this.plan === 'retreat') { f.vx = (f.cx > opp.cx ? 1 : -1) * 150; if (dist > 170) this.plan = 'approach'; }
    else { // approach
      const dir = opp.cx > f.cx ? 1 : -1;
      f.vx = dir * (dist > 80 ? 190 : 90);
      if (dist < 92 && Math.random() < this.d.aggro * 0.5) { f.vx = 0; f.startAttack(); }
    }
    if (f.state === 'idle' && Math.abs(f.vx) > 0) f.state = 'walk';
    else if (f.state === 'walk' && Math.abs(f.vx) === 0) f.state = 'idle';
  }
}

/* ---------- Game state ---------- */
const Game = {
  time: 0, mode: 'menu', // menu | intro | fight | roundEnd | over
  player: new Fighter(280, 1, { main: '#22d3ee', dark: '#0e7490', skin: '#fcd9b8', cloth: '#164e63' }, 'YOU'),
  enemy: new Fighter(680, -1, { main: '#f43f5e', dark: '#9f1239', skin: '#e8b98a', cloth: '#4c0519' }, 'RONIN'),
  ai: null, diff: 'normal',
  pWins: 0, eWins: 0, round: 1, timer: 60, timerAcc: 0,
  shakeMag: 0, hitstopT: 0, slowmo: 1,
  stats: { hits: 0, parries: 0 },
  shake(m) { this.shakeMag = Math.max(this.shakeMag, m); },
  hitstop(t) { this.hitstopT = Math.max(this.hitstopT, t); }
};
Game.ai = new AI(Game.enemy, 'normal');

/* ---------- Input ---------- */
const keys = {};
const touch = { left: false, right: false, jump: false, attack: false, block: false, dash: false };
let attackQueued = false, dashQueued = false, jumpQueued = false;

window.addEventListener('keydown', e => {
  if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' '].includes(e.key)) e.preventDefault();
  const k = e.key.toLowerCase();
  if (e.repeat) return;
  keys[k] = true;
  Sound.ensure();
  if (k === 'j' || k === 'f') attackQueued = true;
  if (k === 'l' || k === 'h') dashQueued = true;
  if (k === 'w' || k === 'arrowup') jumpQueued = true;
  if (k === 'p' || k === 'escape') togglePause();
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

function bindTouch() {
  document.querySelectorAll('.tc-btn').forEach(btn => {
    const key = btn.dataset.key;
    const on = e => { e.preventDefault(); Sound.ensure(); touch[key] = true;
      if (key === 'attack') attackQueued = true; if (key === 'dash') dashQueued = true; if (key === 'jump') jumpQueued = true; };
    const off = e => { e.preventDefault(); touch[key] = false; };
    btn.addEventListener('pointerdown', on); btn.addEventListener('pointerup', off);
    btn.addEventListener('pointerleave', off); btn.addEventListener('pointercancel', off);
  });
}
bindTouch();

function readPlayerInput(dt) {
  const p = Game.player;
  if (Game.mode !== 'fight' || p.dead) { p.vx = 0; p.setBlock(false); return; }
  const left = keys['a'] || keys['arrowleft'] || touch.left;
  const right = keys['d'] || keys['arrowright'] || touch.right;
  const block = keys['k'] || keys['g'] || touch.block;
  const speed = 215;
  if (p.canAct() && !p.blocking) {
    if (left && !right) { p.vx = -speed; p.state = p.onGround ? 'walk' : p.state; }
    else if (right && !left) { p.vx = speed; p.state = p.onGround ? 'walk' : p.state; }
    else { p.vx = 0; if (p.state === 'walk') p.state = 'idle'; }
  } else if (p.blocking) p.vx = 0;
  p.setBlock(!!block);
  if (jumpQueued) { p.jump(); jumpQueued = false; }
  if (attackQueued) { p.startAttack(); attackQueued = false; }
  if (dashQueued) { p.startDash(); dashQueued = false; }
}

/* ---------- Flow ---------- */
const hud = $('hud'), menu = $('menu'), help = $('help'), over = $('gameover'), announceEl = $('announce'), comboEl = $('combo');
let announceTimer = null, comboTimer = null, paused = false;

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
  Sound.ensure(); Sound.click();
  Game.pWins = 0; Game.eWins = 0; Game.round = 1; Game.stats = { hits: 0, parries: 0 };
  Game.ai = new AI(Game.enemy, Game.diff);
  $('enemyName').textContent = DIFFS[Game.diff].name;
  menu.classList.add('hidden'); over.classList.add('hidden'); hud.classList.remove('hidden');
  updateWins(); startRound();
}
function startRound() {
  Game.player.reset(280, 1); Game.enemy.reset(680, -1);
  Game.timer = 60; Game.timerAcc = 0; Game.mode = 'intro'; Game.fighting = false;
  $('roundLabel').textContent = 'ROUND ' + Game.round;
  announce('ROUND ' + Game.round, '', 1000);
  setTimeout(() => { if (Game.mode === 'intro') { announce('FIGHT!', '', 700); Game.mode = 'fight'; Game.fighting = true; } }, 1100);
}
function endRound(winner) {
  Game.mode = 'roundEnd'; Game.fighting = false;
  if (winner === 'player') Game.pWins++; else Game.eWins++;
  updateWins();
  announce(winner === 'player' ? 'ROUND WON!' : 'ROUND LOST', winner === 'player' ? '' : 'ko', 1400);
  setTimeout(() => {
    if (Game.pWins >= 2 || Game.eWins >= 2) endMatch();
    else { Game.round++; startRound(); }
  }, 1900);
}
function endMatch() {
  Game.mode = 'over';
  const won = Game.pWins >= 2;
  const rec = JSON.parse(localStorage.getItem('bladeDuel') || '{"w":0,"l":0}');
  if (won) rec.w++; else rec.l++; localStorage.setItem('bladeDuel', JSON.stringify(rec));
  $('goBadge').textContent = 'MATCH RESULT';
  $('goTitle').innerHTML = won ? 'VICTORY' : 'DEFEAT';
  $('goTitle').style.color = won ? '#22d3ee' : '#f43f5e';
  $('goSub').textContent = won ? 'The ' + DIFFS[Game.diff].name + ' bows to your blade.' : 'Your blade rests... for now. Train and return!';
  $('goStats').innerHTML =
    `<div><b>${Game.stats.hits}</b><span>HITS LANDED</span></div>` +
    `<div><b>${Game.stats.parries}</b><span>PARRIES</span></div>` +
    `<div><b>${rec.w}W / ${rec.l}L</b><span>CAREER</span></div>`;
  over.classList.remove('hidden');
}
function togglePause() {
  if (Game.mode !== 'fight' && !paused) return;
  paused = !paused; $('paused').classList.toggle('hidden', !paused);
}

/* ---------- UI wiring ---------- */
document.querySelectorAll('.diff-btn').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.diff-btn').forEach(x => x.classList.remove('active'));
  b.classList.add('active'); Game.diff = b.dataset.diff; Sound.ensure(); Sound.click();
}));
$('btnFight').addEventListener('click', startMatch);
$('btnRematch').addEventListener('click', startMatch);
$('btnMenu').addEventListener('click', () => { Sound.click(); over.classList.add('hidden'); hud.classList.add('hidden'); menu.classList.remove('hidden'); Game.mode = 'menu'; Game.player.reset(280, 1); Game.enemy.reset(680, -1); });
$('btnHelp').addEventListener('click', () => { Sound.ensure(); Sound.click(); help.classList.remove('hidden'); });
$('btnCloseHelp').addEventListener('click', () => { Sound.click(); help.classList.add('hidden'); });
$('btnSound').addEventListener('click', () => {
  Sound.muted = !Sound.muted; $('btnSound').textContent = Sound.muted ? '🔇' : '🔊';
  if (!Sound.muted) { Sound.ensure(); Sound.click(); }
});
(function showStats() {
  const rec = JSON.parse(localStorage.getItem('bladeDuel') || '{"w":0,"l":0}');
  if (rec.w + rec.l > 0) $('statsLine').textContent = `Career record: ${rec.w} wins / ${rec.l} losses`;
})();

/* ---------- Rendering ---------- */
function drawBackground(t) {
  // Sky
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#1a1033'); sky.addColorStop(0.45, '#3b1d5a'); sky.addColorStop(0.75, '#7c2d4e'); sky.addColorStop(1, '#c2410c');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // Sun
  const sun = ctx.createRadialGradient(W / 2, 300, 10, W / 2, 300, 150);
  sun.addColorStop(0, 'rgba(251,191,36,0.9)'); sun.addColorStop(0.25, 'rgba(249,115,22,0.55)'); sun.addColorStop(1, 'rgba(249,115,22,0)');
  ctx.fillStyle = sun; ctx.beginPath(); ctx.arc(W / 2, 300, 150, 0, 7); ctx.fill();
  ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(W / 2, 300, 52, 0, 7); ctx.fill();
  // Mountains
  ctx.fillStyle = '#2a1745';
  ctx.beginPath(); ctx.moveTo(0, GROUND);
  [[0,340],[120,240],[240,330],[360,210],[480,320],[600,230],[720,330],[840,250],[960,340]].forEach(p => ctx.lineTo(p[0], p[1]));
  ctx.lineTo(W, GROUND); ctx.closePath(); ctx.fill();
  // Torii gate silhouette
  ctx.fillStyle = '#170b28';
  ctx.fillRect(150, 250, 16, GROUND - 250); ctx.fillRect(330, 250, 16, GROUND - 250);
  ctx.fillRect(120, 232, 260, 16); ctx.fillRect(140, 272, 220, 10);
  ctx.fillRect(228, 248, 40, 24);
  // Bamboo
  ctx.strokeStyle = '#0f2a1d'; ctx.lineWidth = 7;
  for (let i = 0; i < 6; i++) { const bx = 60 + i * 170 + (i % 2) * 30; ctx.beginPath(); ctx.moveTo(bx, GROUND); ctx.lineTo(bx + 14, 300 - (i % 3) * 24); ctx.stroke(); }
  // Ground
  const g = ctx.createLinearGradient(0, GROUND, 0, H);
  g.addColorStop(0, '#3f2a1a'); g.addColorStop(0.15, '#2a1c12'); g.addColorStop(1, '#120b07');
  ctx.fillStyle = g; ctx.fillRect(0, GROUND, W, H - GROUND);
  ctx.fillStyle = 'rgba(251,191,36,0.10)'; ctx.fillRect(0, GROUND, W, 3);
  // Ground texture lines
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1;
  for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.moveTo(0, GROUND + 14 + i * 9); ctx.lineTo(W, GROUND + 14 + i * 9); ctx.stroke(); }
  // Petals
  ctx.fillStyle = 'rgba(251,113,133,0.75)';
  petals.forEach(p => {
    p.y += 0.5 * p.s; p.x += Math.sin(t * 0.001 + p.ph) * 0.6;
    if (p.y > H) { p.y = -6; p.x = rand(0, W); }
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(t * 0.001 + p.ph);
    ctx.beginPath(); ctx.ellipse(0, 0, 5 * p.s, 2.6 * p.s, 0, 0, 7); ctx.fill(); ctx.restore();
  });
}

function drawFighter(f, t) {
  ctx.save();
  ctx.translate(f.cx, f.y);
  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(0, 4, 30, 7, 0, 0, 7); ctx.fill();
  if (f.state === 'ko') ctx.rotate(-f.koRot * f.facing * 0 + f.koRot * (f.facing > 0 ? 1 : -1) * 0 + f.koRot * 1);
  ctx.scale(f.facing, 1);
  if (f.state === 'ko') ctx.rotate(f.koRot);

  const c = f.colors, flash = f.flash > 0;
  const body = flash ? '#ffffff' : c.cloth;
  const accent = flash ? '#ffffff' : c.main;
  const skin = flash ? '#ffffff' : c.skin;
  const bob = (f.state === 'walk') ? Math.sin(f.walkT) * 2.5 : Math.sin(t * 0.004 + f.cx) * 1.2;
  const crouch = f.state === 'block' ? 5 : 0;

  // Legs
  ctx.strokeStyle = flash ? '#fff' : '#1f2937'; ctx.lineWidth = 9; ctx.lineCap = 'round';
  const legSwing = f.state === 'walk' ? Math.sin(f.walkT) * 14 : 6;
  ctx.beginPath(); ctx.moveTo(0, -38 + bob + crouch); ctx.lineTo(-10 + legSwing, -2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -38 + bob + crouch); ctx.lineTo(12 - legSwing, -2); ctx.stroke();
  // Hakama / skirt
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.moveTo(-14, -52 + bob + crouch); ctx.lineTo(14, -52 + bob + crouch); ctx.lineTo(18, -30 + bob + crouch); ctx.lineTo(-18, -30 + bob + crouch); ctx.closePath(); ctx.fill();
  // Torso (gi)
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.moveTo(-13, -52 + bob + crouch); ctx.lineTo(13, -52 + bob + crouch); ctx.lineTo(10, -74 + bob + crouch); ctx.lineTo(-10, -74 + bob + crouch); ctx.closePath(); ctx.fill();
  // Belt
  ctx.fillStyle = accent; ctx.fillRect(-12, -56 + bob + crouch, 24, 5);
  // Head
  ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(2, -82 + bob + crouch, 10, 0, 7); ctx.fill();
  // Topknot + headband
  ctx.fillStyle = flash ? '#fff' : '#111827';
  ctx.beginPath(); ctx.arc(0, -90 + bob + crouch, 4.5, 0, 7); ctx.fill();
  ctx.fillStyle = accent; ctx.fillRect(-8, -86 + bob + crouch, 20, 4);
  // Eye
  ctx.fillStyle = '#111'; ctx.fillRect(6, -83 + bob + crouch, 3, 2);

  // Sword arm + katana — angle by state
  let ang = -0.5 + Math.sin(t * 0.004) * 0.06; // idle guard
  if (f.state === 'attack') {
    const at = f.stateT;
    if (at < 0.10) ang = -2.2 + at * 6;            // windup (raised back)
    else if (at < 0.20) ang = -2.2 + (at - 0.10) * 34; // slash down-forward
    else ang = 1.0 - (at - 0.20) * 2;
  } else if (f.state === 'dash') ang = 0.15;
  else if (f.state === 'block') ang = -1.35; // vertical guard
  else if (f.state === 'hit') ang = 0.9;
  else if (f.state === 'ko') ang = 1.4;

  const sx = 8, sy = -64 + bob + crouch;
  const handX = sx + Math.cos(ang) * 16, handY = sy + Math.sin(ang) * 16;
  // Rear arm
  ctx.strokeStyle = skin; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(-4, -68 + bob + crouch); ctx.lineTo(-12, -52 + bob + crouch); ctx.stroke();
  // Sword arm
  ctx.beginPath(); ctx.moveTo(4, -68 + bob + crouch); ctx.lineTo(handX, handY); ctx.stroke();
  // Katana
  const tipX = handX + Math.cos(ang) * 52, tipY = handY + Math.sin(ang) * 52;
  // Slash arc effect
  if (f.state === 'attack' && f.stateT > 0.08 && f.stateT < 0.22) {
    ctx.strokeStyle = accent; ctx.globalAlpha = 0.55; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(sx, sy, 52, ang - 1.1, ang + 0.15); ctx.stroke(); ctx.globalAlpha = 1;
  }
  if (f.state === 'dash') {
    ctx.strokeStyle = accent; ctx.globalAlpha = 0.4; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(handX - 30, handY); ctx.lineTo(handX, handY); ctx.stroke(); ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = '#d1d5db'; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.moveTo(handX, handY); ctx.lineTo(tipX, tipY); ctx.stroke();
  ctx.strokeStyle = '#111827'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(handX - Math.cos(ang) * 8, handY - Math.sin(ang) * 8); ctx.lineTo(handX, handY); ctx.stroke();
  // Block glow
  if (f.blocking) {
    ctx.strokeStyle = 'rgba(251,191,36,0.8)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(sx + 10, sy, 34, -1.2, 1.2); ctx.stroke();
  }
  ctx.restore();
}

function drawParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.t += dt;
    if (p.t >= p.life) { particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.type === 'spark') p.vy += 500 * dt;
    const a = 1 - p.t / p.life;
    if (p.type === 'spark') { ctx.globalAlpha = a; ctx.fillStyle = p.color; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); }
    else { ctx.globalAlpha = a * 0.5; ctx.fillStyle = p.color + a + ')'; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}

function updateHUD() {
  const p = Game.player, e = Game.enemy;
  $('pHp').style.width = (p.hp / p.maxHp * 100) + '%';
  $('eHp').style.width = (e.hp / e.maxHp * 100) + '%';
  $('pHpGhost').style.width = (p.hp / p.maxHp * 100) + '%';
  $('eHpGhost').style.width = (e.hp / e.maxHp * 100) + '%';
  $('pSt').style.width = p.stamina + '%';
  $('eSt').style.width = e.stamina + '%';
  const timerEl = $('timer');
  timerEl.textContent = Math.ceil(Game.timer);
  timerEl.classList.toggle('low', Game.timer <= 10 && Game.mode === 'fight');
}

/* ---------- Main loop ---------- */
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  let dt = Math.min(0.033, (now - last) / 1000); last = now;
  if (paused) { drawBackground(now); drawFighter(Game.player, now); drawFighter(Game.enemy, now); return; }

  Game.time += dt;
  if (Game.hitstopT > 0) { Game.hitstopT -= dt; drawScene(now, dt); return; }
  const sdt = dt * Game.slowmo;

  if (Game.mode === 'fight' || Game.mode === 'intro' || Game.mode === 'roundEnd') {
    readPlayerInput(sdt);
    Game.ai.update(sdt, Game.player);
    Game.player.update(sdt, Game.enemy);
    Game.enemy.update(sdt, Game.player);
    // Keep fighters from overlapping
    if (Math.abs(Game.player.cx - Game.enemy.cx) < 30 && !Game.player.dead && !Game.enemy.dead) {
      const push = (30 - Math.abs(Game.player.cx - Game.enemy.cx)) / 2;
      const dir = Game.player.cx < Game.enemy.cx ? -1 : 1;
      Game.player.x = clamp(Game.player.x + dir * push, 50, W - 50);
      Game.enemy.x = clamp(Game.enemy.x - dir * push, 50, W - 50);
    }
    // Round end checks
    if (Game.mode === 'fight') {
      if (Game.enemy.dead) endRound('player');
      else if (Game.player.dead) endRound('enemy');
      else {
        Game.timerAcc += sdt;
        if (Game.timerAcc >= 1) { Game.timerAcc -= 1; Game.timer--; if (Game.timer <= 0) endRound(Game.player.hp >= Game.enemy.hp ? 'player' : 'enemy'); }
      }
    }
  } else if (Game.mode === 'menu' || Game.mode === 'over') {
    // Idle attract mode: fighters breathe
    Game.player.stateT += sdt; Game.enemy.stateT += sdt;
  }

  drawScene(now, sdt);
  updateHUD();
}
function drawScene(now, dt) {
  ctx.save();
  if (Game.shakeMag > 0.3) { ctx.translate(rand(-Game.shakeMag, Game.shakeMag), rand(-Game.shakeMag, Game.shakeMag)); Game.shakeMag *= 0.88; }
  drawBackground(now);
  drawFighter(Game.player, now);
  drawFighter(Game.enemy, now);
  drawParticles(dt);
  ctx.restore();
}
requestAnimationFrame(loop);
