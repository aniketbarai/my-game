/* BLADE DUEL 3D — realistic 3D sword fighting game (player vs AI)
   Three.js (vendored locally) + WebAudio. Blood effects, dynamic ground splatter,
   procedural 3D samurai rigs. No build step. Vercel-ready static site. */
'use strict';

/* Storage that can never throw: localStorage is blocked inside sandboxed
   iframes and private mode, and an uncaught throw here used to stop the
   whole script before the 3D render loop was ever scheduled (empty arena). */
const store = {
  get(key, dflt) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : dflt; }
    catch (e) { return dflt; }
  },
  set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
};

/* ================= Renderer / Scene ================= */
const canvas = document.getElementById('game');
let renderer, scene, camera, webglOK = true;
try {
  if (!window.THREE) throw new Error('three.js failed to load');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (e) {
  webglOK = false;
  document.getElementById('webglError').classList.remove('hidden');
}
if (webglOK) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x3b1d5a, 16, 52);
  camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 200);
  camera.position.set(0, 2.5, 9);
}
function frameCamera() {
  // Keep both fighters visible at any aspect ratio (portrait phones pull back / widen FOV)
  const aspect = camera.aspect || 16 / 9;
  camera.fov = aspect < 1 ? 68 : 50;
  const halfW = 4.6; // meters of arena width to keep on screen
  const dist = clamp(halfW / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect), 6.8, 21);
  camera.userData.dist = dist;
  camera.updateProjectionMatrix();
}
function resizeRenderer() {
  if (!webglOK) return;
  const w = canvas.clientWidth || window.innerWidth || 960, h = canvas.clientHeight || window.innerHeight || 540;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  frameCamera();
}
window.addEventListener('resize', resizeRenderer);
window.addEventListener('load', resizeRenderer);

/* ================= Audio (synthesized) ================= */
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
  bloodHit() { this.noise(0.18, 0.35, 350, 0.6); this.tone(120, 0.16, 'sine', 0.3, 55); this.noise(0.1, 0.15, 1800, 1.5); },
  ko() { this.tone(90, 0.6, 'sawtooth', 0.3, 40); this.noise(0.5, 0.3, 300, 0.5); },
  jump() { this.tone(300, 0.12, 'sine', 0.08, 520); },
  click() { this.tone(700, 0.06, 'square', 0.08); }
};

/* ================= Helpers ================= */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
const $ = id => document.getElementById(id);
let bloodOn = true;

/* ================= World ================= */
let splatCtx, splatTex;
function makeGroundTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#4a3520'); grad.addColorStop(0.5, '#3d2c1a'); grad.addColorStop(1, '#2c1f12');
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 512);
  // dirt speckles
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,220,170,0.07)';
    g.fillRect(rand(0, 1024), rand(0, 512), rand(1, 3.5), rand(1, 3.5));
  }
  // arena circle (lighter packed dirt)
  g.fillStyle = 'rgba(210,180,130,0.16)';
  g.beginPath(); g.ellipse(512, 256, 300, 130, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(230,200,150,0.35)'; g.lineWidth = 4;
  g.beginPath(); g.ellipse(512, 256, 300, 130, 0, 0, 7); g.stroke();
  // grass tint at edges
  g.fillStyle = 'rgba(60,90,40,0.35)';
  g.fillRect(0, 0, 1024, 60); g.fillRect(0, 452, 1024, 60);
  for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(90,140,60,0.5)'; g.fillRect(rand(0, 1024), Math.random() < 0.5 ? rand(0, 60) : rand(452, 512), 2, rand(3, 8)); }
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}
function makeSkyTexture() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#12082b'); grad.addColorStop(0.45, '#3b1d5a');
  grad.addColorStop(0.72, '#7c2d4e'); grad.addColorStop(0.92, '#c2410c'); grad.addColorStop(1, '#f59e0b');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}
function mat(color, rough, metal) { return new THREE.MeshStandardMaterial({ color, roughness: rough == null ? 0.85 : rough, metalness: metal || 0 }); }

function buildWorld() {
  // Sky dome
  const sky = new THREE.Mesh(new THREE.SphereGeometry(80, 24, 16), new THREE.MeshBasicMaterial({ map: makeSkyTexture(), side: THREE.BackSide, fog: false }));
  scene.add(sky);
  // Sun
  const sun = new THREE.Mesh(new THREE.CircleGeometry(4.5, 32), new THREE.MeshBasicMaterial({ color: 0xfde68a, fog: false }));
  sun.position.set(10, 11, -45); scene.add(sun);
  const glow = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.25, fog: false }));
  glow.position.set(10, 11, -46); scene.add(glow);
  // Clouds
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, fog: false });
  for (let i = 0; i < 6; i++) {
    const cl = new THREE.Mesh(new THREE.SphereGeometry(rand(2, 4), 10, 8), cloudMat);
    cl.scale.y = 0.28; cl.position.set(rand(-30, 30), rand(11, 17), rand(-40, -25)); scene.add(cl);
  }
  // Lights
  scene.add(new THREE.HemisphereLight(0xbfb0e8, 0x4a3826, 0.85));
  scene.add(new THREE.AmbientLight(0xffffff, 0.22));
  const fill = new THREE.DirectionalLight(0xbfd4ff, 0.45); // front fill so fighters pop
  fill.position.set(0, 4, 12); scene.add(fill);
  const sunLight = new THREE.DirectionalLight(0xffd9a0, 1.15);
  sunLight.position.set(9, 13, 7); sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -13; sunLight.shadow.camera.right = 13;
  sunLight.shadow.camera.top = 10; sunLight.shadow.camera.bottom = -6;
  sunLight.shadow.camera.far = 40; sunLight.shadow.bias = -0.0004;
  scene.add(sunLight);
  // Ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(44, 26), new THREE.MeshStandardMaterial({ map: makeGroundTexture(), roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  // Blood splatter layer (dynamic canvas texture, world x∈[-14,14], z∈[-4,4])
  const sc = document.createElement('canvas'); sc.width = 1024; sc.height = 256;
  splatCtx = sc.getContext('2d');
  splatTex = new THREE.CanvasTexture(sc);
  const splat = new THREE.Mesh(new THREE.PlaneGeometry(28, 8), new THREE.MeshBasicMaterial({ map: splatTex, transparent: true, depthWrite: false }));
  splat.rotation.x = -Math.PI / 2; splat.position.y = 0.012; scene.add(splat);
  // Mountains
  const mMat = mat(0x2a1745, 1);
  [[-22, -30, 14, 9], [-8, -34, 18, 12], [8, -32, 16, 10], [22, -30, 13, 8]].forEach(m => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(m[2], m[3], 5), mMat);
    cone.position.set(m[0], m[3] / 2 - 0.5, m[1]); scene.add(cone);
  });
  // Torii gate
  const toriiMat = mat(0xb91c1c, 0.55);
  const torii = new THREE.Group(); torii.position.set(0, 0, -7.5);
  [[-2.2], [2.2]].forEach(p => {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 4.6, 10), toriiMat);
    pillar.position.set(p[0], 2.3, 0); pillar.castShadow = true; torii.add(pillar);
  });
  const beam1 = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.35, 0.4), toriiMat); beam1.position.y = 4.7; beam1.castShadow = true; torii.add(beam1);
  const beam2 = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.28, 0.32), toriiMat); beam2.position.y = 3.9; torii.add(beam2);
  const center = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.9, 0.3), toriiMat); center.position.y = 4.25; torii.add(center);
  scene.add(torii);
  // Bamboo
  const bambooMat = mat(0x2f7a3d, 0.7), leafMat = mat(0x3f9e4d, 0.8);
  for (let i = 0; i < 12; i++) {
    const bx = -13 + i * 2.4 + rand(-0.5, 0.5), bz = rand(-9, -6.5);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, rand(4, 6), 6), bambooMat);
    stalk.position.set(bx, 2.4, bz); stalk.rotation.z = rand(-0.05, 0.05); stalk.castShadow = true; scene.add(stalk);
    for (let j = 0; j < 3; j++) {
      const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.16), new THREE.MeshStandardMaterial({ color: 0x3f9e4d, side: THREE.DoubleSide, roughness: 0.9 }));
      leaf.position.set(bx + rand(-0.3, 0.3), rand(3.4, 5.2), bz + rand(-0.2, 0.2));
      leaf.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3)); scene.add(leaf);
    }
  }
  // Rocks
  const rockMat = mat(0x6b7280, 1);
  for (let i = 0; i < 9; i++) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(0.25, 0.7), 0), rockMat);
    const side = i % 2 ? 1 : -1;
    rock.position.set(side * rand(9.5, 13), 0.15, rand(-4, 3)); rock.castShadow = true; scene.add(rock);
  }
  // Grass tufts
  const grassMat = mat(0x4d7c3a, 1);
  for (let i = 0; i < 70; i++) {
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.07, rand(0.18, 0.34), 5), grassMat);
    const side = Math.random() < 0.5 ? -1 : 1;
    tuft.position.set(side * rand(9, 15), 0.1, rand(-5, 5)); scene.add(tuft);
  }
  // Stone lanterns with warm light
  [[-5.5, -3.2], [5.5, -3.2]].forEach(p => {
    const g = new THREE.Group(); g.position.set(p[0], 0, p[1]);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.5), rockMat); base.position.y = 0.45; base.castShadow = true; g.add(base);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.34), new THREE.MeshStandardMaterial({ color: 0xffb45e, emissive: 0xff9a3c, emissiveIntensity: 0.9 }));
    lamp.position.y = 1.05; g.add(lamp);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.3, 4), rockMat); cap.position.y = 1.35; g.add(cap);
    const pl = new THREE.PointLight(0xff9a3c, 0.55, 9); pl.position.y = 1.1; g.add(pl);
    scene.add(g);
  });
}
function splat(x, z, rMeters) {
  if (!bloodOn || !splatCtx) return;
  const u = (x + 14) / 28 * 1024, v = (z + 4) / 8 * 256, r = rMeters * 36.6;
  const g = splatCtx.createRadialGradient(u, v, 0, u, v, r);
  g.addColorStop(0, 'rgba(130,8,8,0.9)'); g.addColorStop(0.55, 'rgba(95,5,5,0.55)'); g.addColorStop(1, 'rgba(80,4,4,0)');
  splatCtx.fillStyle = g; splatCtx.beginPath(); splatCtx.arc(u, v, r, 0, 7); splatCtx.fill();
  splatTex.needsUpdate = true;
}
function clearSplat() { if (splatCtx) { splatCtx.clearRect(0, 0, 1024, 256); splatTex.needsUpdate = true; } }

/* ================= Particles (blood + sparks) ================= */
const MAXP = 2600;
let pGeo, pPos, pCol, parts = [];
function initParticles() {
  pGeo = new THREE.BufferGeometry();
  pPos = new Float32Array(MAXP * 3); pCol = new Float32Array(MAXP * 3);
  for (let i = 0; i < MAXP; i++) { pPos[i * 3 + 1] = -999; parts.push({ alive: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, t: 0, life: 1, blood: true }); }
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3).setUsage(THREE.DynamicDrawUsage));
  const pts = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.08, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
  pts.frustumCulled = false; scene.add(pts);
}
function spawnP(x, y, z, vx, vy, vz, life, r, g, b, blood) {
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i];
    if (!p.alive) {
      p.alive = true; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.t = 0; p.life = life; p.blood = blood;
      pCol[i * 3] = r; pCol[i * 3 + 1] = g; pCol[i * 3 + 2] = b;
      return;
    }
  }
}
function spawnBlood(x, y, z, dirX, count, power) {
  if (!bloodOn) { spawnSparks(x, y, z, Math.floor(count / 3)); return; }
  for (let i = 0; i < count; i++) {
    const a = rand(-0.9, 0.9), up = rand(0.2, 1.4);
    const sp = rand(0.4, 1) * power;
    const bright = Math.random() < 0.4;
    spawnP(x, y, z,
      dirX * sp * rand(0.5, 1.3) + rand(-0.8, 0.8),
      up * sp * 0.7,
      rand(-1.1, 1.1),
      rand(0.5, 1.4),
      bright ? 0.78 : 0.45, bright ? 0.1 : 0.04, bright ? 0.08 : 0.03, true);
  }
}
function spawnSparks(x, y, z, count) {
  for (let i = 0; i < count; i++) {
    const a = rand(0, Math.PI * 2), sp = rand(1.5, 5);
    spawnP(x, y, z, Math.cos(a) * sp, Math.abs(Math.sin(a)) * sp * 0.7 + 0.5, rand(-1.5, 1.5), rand(0.2, 0.5), 1, 0.85, 0.4, false);
  }
}
function updateParticles(dt) {
  for (let i = 0; i < MAXP; i++) {
    const p = parts[i];
    if (!p.alive) continue;
    p.t += dt;
    if (p.t >= p.life) { p.alive = false; pPos[i * 3 + 1] = -999; continue; }
    p.vy -= 13 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y < 0.03) {
      p.y = 0.03;
      if (p.blood && Math.random() < 0.35) splat(p.x, p.z, rand(0.06, 0.2));
      p.alive = false; pPos[i * 3 + 1] = -999; continue;
    }
    pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.y; pPos[i * 3 + 2] = p.z;
  }
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.color.needsUpdate = true;
}
/* Falling petals */
let petalGeo, petalPos, petals = [];
function initPetals() {
  petalGeo = new THREE.BufferGeometry();
  petalPos = new Float32Array(40 * 3);
  for (let i = 0; i < 40; i++) { petals.push({ x: rand(-14, 14), y: rand(0, 8), z: rand(-6, 3), ph: rand(0, 6.28), s: rand(0.4, 1) }); }
  petalGeo.setAttribute('position', new THREE.BufferAttribute(petalPos, 3).setUsage(THREE.DynamicDrawUsage));
  const pts = new THREE.Points(petalGeo, new THREE.PointsMaterial({ color: 0xfb7185, size: 0.09, transparent: true, opacity: 0.8 }));
  pts.frustumCulled = false; scene.add(pts);
}
function updatePetals(t, dt) {
  for (let i = 0; i < 40; i++) {
    const p = petals[i];
    p.y -= 0.45 * p.s * dt * 3; p.x += Math.sin(t * 0.001 + p.ph) * dt * 0.8;
    if (p.y < 0) { p.y = rand(6, 8); p.x = rand(-14, 14); }
    petalPos[i * 3] = p.x; petalPos[i * 3 + 1] = p.y; petalPos[i * 3 + 2] = p.z;
  }
  petalGeo.attributes.position.needsUpdate = true;
}

/* ================= Fighter 3D rig ================= */
function buildFighter(colors) {
  const group = new THREE.Group();          // world position + facing
  group.scale.setScalar(1.3);               // big, clearly visible fighters
  const fall = new THREE.Group();           // KO fall rotation
  group.add(fall); scene.add(group);
  // Team ring under the fighter (instantly visible)
  const ring = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24),
    new THREE.MeshBasicMaterial({ color: colors.main, transparent: true, opacity: 0.45, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; group.add(ring);
  const rig = { group, fall };
  const skin = mat(colors.skin, 0.55), cloth = mat(colors.cloth, 0.9),
        accent = mat(colors.main, 0.45, 0.25), dark = mat(0x1f2937, 0.9);
  accent.emissive = new THREE.Color(colors.main); accent.emissiveIntensity = 0.3; // glowing trim

  const hips = new THREE.Group(); hips.position.y = 0.92; fall.add(hips); rig.hips = hips;
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.25, 0.36, 10, 1, true), cloth);
  skirt.position.y = -0.06; skirt.castShadow = true; hips.add(skirt);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.08, 10), accent);
  belt.position.y = 0.12; hips.add(belt);

  const torso = new THREE.Group(); torso.position.y = 0.14; hips.add(torso); rig.torso = torso;
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.46, 0.2), cloth);
  chest.position.y = 0.26; chest.castShadow = true; torso.add(chest);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.26), accent);
  plate.position.set(0.16, 0.28, 0); torso.add(plate);
  const plateB = plate.clone(); plateB.position.x = -0.16; torso.add(plateB);
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.24), accent);
  collar.position.y = 0.5; torso.add(collar);

  const head = new THREE.Group(); head.position.y = 0.58; torso.add(head); rig.head = head;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), skin);
  skull.position.y = 0.09; skull.castShadow = true; head.add(skull);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), dark);
  knot.position.set(-0.03, 0.2, 0); head.add(knot);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.018, 8, 20), accent);
  band.rotation.x = Math.PI / 2; band.position.y = 0.11; head.add(band);
  const eye = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, 0.022), dark);
  eye.position.set(0.1, 0.1, 0.045); head.add(eye);
  const eye2 = eye.clone(); eye2.position.z = -0.045; head.add(eye2);

  function arm(side) {
    const sh = new THREE.Group(); sh.position.set(0, 0.44, side * 0.2); torso.add(sh);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.28, 8), cloth);
    upper.position.y = -0.14; upper.castShadow = true; sh.add(upper);
    const el = new THREE.Group(); el.position.y = -0.28; sh.add(el);
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.26, 8), skin);
    fore.position.y = -0.13; fore.castShadow = true; el.add(fore);
    const hand = new THREE.Group(); hand.position.y = -0.28; el.add(hand);
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), skin); hand.add(fist);
    return { sh, el, hand };
  }
  const armR = arm(1), armL = arm(-1);
  rig.shR = armR.sh; rig.elR = armR.el; rig.handR = armR.hand;
  rig.shL = armL.sh; rig.elL = armL.el; rig.handL = armL.hand;

  const sword = new THREE.Group(); armR.hand.add(sword);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.22, 8), dark);
  handle.rotation.z = Math.PI / 2; handle.position.x = 0.02; sword.add(handle);
  const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.015, 12), accent);
  guard.rotation.z = Math.PI / 2; guard.position.x = 0.14; sword.add(guard);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.008, 0.035), mat(0xdfe6ee, 0.22, 0.9));
  blade.position.x = 0.46; blade.castShadow = true; sword.add(blade);
  const tip = new THREE.Object3D(); tip.position.x = 0.8; sword.add(tip); rig.swordTip = tip;
  armR.hand.rotation.z = -0.35;

  function leg(side) {
    const hip = new THREE.Group(); hip.position.set(0, -0.02, side * 0.09); hips.add(hip);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.42, 8), dark);
    thigh.position.y = -0.21; thigh.castShadow = true; hip.add(thigh);
    const knee = new THREE.Group(); knee.position.y = -0.44; hip.add(knee);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.42, 8), skin);
    shin.position.y = -0.21; shin.castShadow = true; knee.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.09), dark);
    foot.position.set(0.05, -0.44, 0); knee.add(foot);
    return { hip, knee };
  }
  const legR = leg(1), legL = leg(-1);
  rig.legR = legR.hip; rig.kneeR = legR.knee; rig.legL = legL.hip; rig.kneeL = legL.knee;

  // Wound decal (grows with damage)
  const wound = new THREE.Mesh(new THREE.CircleGeometry(0.1, 14),
    new THREE.MeshBasicMaterial({ color: 0x6d0a0a, transparent: true, opacity: 0.92 }));
  wound.position.set(0.175, 0.3, 0); wound.rotation.y = Math.PI / 2; wound.scale.setScalar(0.001);
  torso.add(wound); rig.wound = wound;
  return rig;
}

/* ================= Fighter logic ================= */
class Fighter {
  constructor(x, facing, colors, name) {
    this.x = x; this.y = 0; this.vx = 0; this.vy = 0; this.facing = facing;
    this.colors = colors; this.name = name;
    this.hp = 100; this.maxHp = 100; this.stamina = 100;
    this.state = 'idle'; this.stateT = 0; this.walkT = 0;
    this.onGround = true; this.hasHit = false;
    this.blockStart = -9; this.blocking = false;
    this.koRot = 0; this.dead = false;
    this.combo = 0; this.comboT = 0; this.attackCd = 0; this.dashCd = 0;
    this.dripT = 0;
    this.rig = webglOK ? buildFighter(colors) : null;
    this.syncRig();
  }
  syncRig() {
    if (!this.rig) return;
    this.rig.group.position.set(this.x, this.y, 0);
    this.rig.group.rotation.y = this.facing > 0 ? 0 : Math.PI;
  }
  reset(x, facing) {
    this.x = x; this.y = 0; this.vx = 0; this.vy = 0; this.facing = facing;
    this.hp = this.maxHp; this.stamina = 100; this.state = 'idle'; this.stateT = 0;
    this.hasHit = false; this.blocking = false; this.koRot = 0; this.dead = false;
    this.combo = 0; this.comboT = 0; this.attackCd = 0; this.dashCd = 0;
    if (this.rig) { this.rig.fall.rotation.z = 0; this.rig.wound.scale.setScalar(0.001); this.rig.wound.visible = true; }
    this.syncRig();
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
    this.stamina -= 30; this.dashCd = 0.9; this.vx = this.facing * 10; Sound.whoosh(); return true;
  }
  setBlock(on) {
    if (this.dead) return;
    if (on && this.canAct() && this.stamina > 4) {
      if (!this.blocking) this.blockStart = Game.time;
      this.blocking = true; if (this.state !== 'jump') this.state = 'block';
    } else if (!on && this.blocking) { this.blocking = false; if (this.state === 'block') this.state = 'idle'; }
  }
  woundPos(out) { if (this.rig) this.rig.wound.getWorldPosition(out); else out.set(this.x, 1.2, 0); return out; }
  takeHit(dmg, attacker, isDash) {
    if (this.dead) return { result: 'none' };
    const wp = new THREE.Vector3(); this.woundPos(wp);
    const parried = this.blocking && (Game.time - this.blockStart) < 0.22;
    if (this.blocking && this.stamina > 0) {
      this.stamina = Math.max(0, this.stamina - (isDash ? 26 : 14));
      this.vx = attacker.facing * (isDash ? 3 : 1.6);
      if (parried) {
        Sound.parry(); spawnSparks(wp.x, wp.y, wp.z, 22);
        attacker.state = 'hit'; attacker.stateT = 0; attacker.vx = attacker.facing * -2.2;
        Game.shake(0.06); Game.hitstop(0.09); Game.stats.parries++;
        showCombo('PARRY! COUNTER NOW!', '#fbbf24');
        return { result: 'parry', dmg: 0 };
      }
      Sound.clang(); spawnSparks(wp.x, wp.y, wp.z, 12);
      Game.shake(0.04); Game.hitstop(0.04);
      this.hp = Math.max(0, this.hp - dmg * 0.15);
      return { result: 'blocked', dmg: dmg * 0.15 };
    }
    // Clean hit — BLOOD
    this.hp = Math.max(0, this.hp - dmg);
    this.blocking = false;
    this.state = 'hit'; this.stateT = 0;
    this.vx = attacker.facing * (isDash ? 4.2 : 2.6);
    if (!this.onGround) this.vy = 2;
    Sound.bloodHit();
    spawnBlood(wp.x, wp.y, wp.z, attacker.facing, isDash ? 60 : 38, isDash ? 5 : 3.6);
    splat(this.x + attacker.facing * 0.4, rand(-0.3, 0.3), rand(0.25, 0.5));
    Game.shake(isDash ? 0.14 : 0.09); Game.hitstop(isDash ? 0.09 : 0.06);
    if (this.rig) this.rig.wound.scale.setScalar(0.25 + (1 - this.hp / this.maxHp) * 1.5);
    attacker.combo++; attacker.comboT = 1.4;
    if (attacker.combo >= 2) showCombo(attacker.combo + ' HIT COMBO!', '#22d3ee');
    if (this.hp <= 0) {
      this.dead = true; this.state = 'ko'; this.stateT = 0; this.vy = 3.2; this.vx = attacker.facing * 2;
      Sound.ko(); Game.shake(0.22);
      spawnBlood(this.x, 1.0, 0, attacker.facing, 130, 6);
      splat(this.x + attacker.facing * 0.8, 0, 1.1); splat(this.x - attacker.facing * 0.5, rand(-0.6, 0.6), 0.7);
    }
    return { result: 'hit', dmg };
  }
  update(dt, opp) {
    this.stateT += dt;
    this.attackCd = Math.max(0, this.attackCd - dt); this.dashCd = Math.max(0, this.dashCd - dt);
    this.comboT -= dt; if (this.comboT <= 0) this.combo = 0;
    const regen = this.blocking ? 6 : (this.state === 'attack' || this.state === 'dash' ? 4 : 20);
    this.stamina = clamp(this.stamina + regen * dt, 0, 100);
    if (this.canAct() && this.state !== 'block') this.facing = opp.x >= this.x ? 1 : -1;

    switch (this.state) {
      case 'attack': {
        const t = this.stateT;
        // Bloody blade trail during the swing
        if (this.rig && t > 0.08 && t < 0.22 && bloodOn) {
          const tp = new THREE.Vector3(); this.rig.swordTip.getWorldPosition(tp);
          spawnP(tp.x, tp.y, tp.z, rand(-0.3, 0.3), rand(-0.5, 0.2), rand(-0.3, 0.3), 0.35, 0.55, 0.05, 0.04, true);
        }
        if (t > 0.10 && t < 0.20 && !this.hasHit) {
          if (Math.abs(opp.x - this.x) < 1.15 && Math.abs(opp.y - this.y) < 1.3 && !opp.dead) {
            this.hasHit = true;
            const r = opp.takeHit(rand(9, 13), this, false);
            if (r.result === 'hit') Game.stats.hits++;
          }
        }
        if (t > 0.38) this.state = 'idle';
        break;
      }
      case 'dash': {
        if (this.stateT > 0.05 && this.stateT < 0.22 && !this.hasHit) {
          if (Math.abs(opp.x - this.x) < 1.0 && Math.abs(opp.y - this.y) < 1.1 && !opp.dead) {
            this.hasHit = true;
            const r = opp.takeHit(rand(14, 19), this, true);
            if (r.result === 'hit') Game.stats.hits++;
          }
        }
        if (this.stateT > 0.26) { this.state = 'idle'; this.vx *= 0.4; }
        break;
      }
      case 'hit': if (this.stateT > 0.28 && this.onGround) this.state = 'idle'; break;
      case 'ko': this.koRot = clamp(this.koRot + dt * 2.6, 0, Math.PI / 2 - 0.08); break;
    }
    // Gravity / jump
    if (!this.onGround || this.y > 0) {
      this.vy -= 20 * dt; this.y += this.vy * dt;
      if (this.y <= 0) { this.y = 0; this.vy = 0; this.onGround = true; if (this.state === 'jump') this.state = 'idle'; }
    }
    this.x += this.vx * dt;
    this.x = clamp(this.x, -8.5, 8.5);
    if (this.state === 'walk') this.walkT += dt * 9;
    if (this.state === 'hit' || this.state === 'ko' || this.state === 'block') this.vx -= this.vx * Math.min(1, 8 * dt);
    if (Math.abs(this.vx) < 0.05 && this.state !== 'walk' && this.state !== 'dash') this.vx = 0;
    // Blood drips when badly wounded
    this.dripT -= dt;
    if (bloodOn && !this.dead && this.hp < 55 && this.dripT <= 0) {
      this.dripT = rand(0.25, 0.6);
      const wp = new THREE.Vector3(); this.woundPos(wp);
      spawnP(wp.x, wp.y - 0.1, wp.z, rand(-0.2, 0.2), rand(-0.6, -0.2), rand(-0.2, 0.2), 0.8, 0.5, 0.05, 0.04, true);
    }
    this.syncRig();
  }
  jump() {
    if (this.canAct() && this.onGround && this.state !== 'block') {
      this.vy = 7.2; this.onGround = false; this.state = 'jump'; Sound.jump();
    }
  }
}

/* ================= AI ================= */
const DIFFS = {
  easy:   { react: 0.55, aggro: 0.35, blockChance: 0.25, dashChance: 0.08, name: 'RONIN' },
  normal: { react: 0.38, aggro: 0.55, blockChance: 0.45, dashChance: 0.16, name: 'RONIN' },
  hard:   { react: 0.22, aggro: 0.75, blockChance: 0.65, dashChance: 0.28, name: 'SHOGUN' }
};
class AI {
  constructor(fighter, diff) { this.f = fighter; this.d = DIFFS[diff]; this.think = 0; this.plan = 'approach'; }
  update(dt, opp) {
    const f = this.f; if (f.dead || !Game.fighting) { f.setBlock(false); f.vx = 0; return; }
    this.think -= dt;
    const dist = Math.abs(opp.x - f.x);
    const oppAttacking = opp.state === 'attack' || opp.state === 'dash';
    if (this.think <= 0) {
      this.think = this.d.react * rand(0.7, 1.3);
      if (oppAttacking && dist < 2.4 && Math.random() < this.d.blockChance) { this.plan = 'block'; this.think = rand(0.25, 0.5); }
      else if (dist > 1.6) this.plan = Math.random() < this.d.dashChance && f.stamina > 35 ? 'dash' : 'approach';
      else if (dist < 0.9 && Math.random() < 0.3) this.plan = 'retreat';
      else this.plan = Math.random() < this.d.aggro ? 'attack' : (Math.random() < 0.5 ? 'approach' : 'retreat');
      if (Math.random() < 0.06 && f.onGround) f.jump();
    }
    f.setBlock(this.plan === 'block' && f.stamina > 6);
    if (this.plan === 'block') { f.vx = 0; return; }
    if (this.plan === 'attack' && dist < 1.25) { f.vx = 0; f.startAttack(); this.plan = 'approach'; }
    else if (this.plan === 'dash' && dist > 1.4 && dist < 5.5) { f.startDash(); this.plan = 'approach'; }
    else if (this.plan === 'retreat') { f.vx = (f.x > opp.x ? 1 : -1) * 2.2; if (dist > 2.8) this.plan = 'approach'; }
    else {
      const dir = opp.x > f.x ? 1 : -1;
      f.vx = dir * (dist > 1.1 ? 3.0 : 1.4);
      if (dist < 1.2 && Math.random() < this.d.aggro * 0.5) { f.vx = 0; f.startAttack(); }
    }
    if (f.state === 'idle' && Math.abs(f.vx) > 0) f.state = 'walk';
    else if (f.state === 'walk' && Math.abs(f.vx) === 0) f.state = 'idle';
  }
}

/* ================= Game state ================= */
const Game = {
  time: 0, mode: 'menu', fighting: false,
  player: null, enemy: null, ai: null, diff: 'normal',
  pWins: 0, eWins: 0, round: 1, timer: 60, timerAcc: 0,
  shakeMag: 0, hitstopT: 0,
  stats: { hits: 0, parries: 0 },
  shake(m) { this.shakeMag = Math.max(this.shakeMag, m); },
  hitstop(t) { this.hitstopT = Math.max(this.hitstopT, t); }
};
if (webglOK) {
  buildWorld(); initParticles(); initPetals();
  Game.player = new Fighter(-2.2, 1, { main: 0x22d3ee, skin: 0xfcd9b8, cloth: 0x0891b2 }, 'YOU');
  Game.enemy = new Fighter(2.2, -1, { main: 0xf43f5e, skin: 0xe8b98a, cloth: 0xbe123c }, 'RONIN');
  Game.ai = new AI(Game.enemy, 'normal');
  resizeRenderer();
}

/* ================= Input ================= */
const keys = {};
const touch = { left: false, right: false, jump: false, attack: false, block: false, dash: false };
let attackQueued = false, dashQueued = false, jumpQueued = false;
window.addEventListener('keydown', e => {
  if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' '].includes(e.key)) e.preventDefault();
  const k = e.key.toLowerCase();
  if (e.repeat) return;
  keys[k] = true; Sound.ensure();
  if (k === 'j' || k === 'f') attackQueued = true;
  if (k === 'l' || k === 'h') dashQueued = true;
  if (k === 'w' || k === 'arrowup') jumpQueued = true;
  if (k === 'p' || k === 'escape') togglePause();
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
document.querySelectorAll('.tc-btn').forEach(btn => {
  const key = btn.dataset.key;
  const on = e => { e.preventDefault(); Sound.ensure(); touch[key] = true;
    if (key === 'attack') attackQueued = true; if (key === 'dash') dashQueued = true; if (key === 'jump') jumpQueued = true; };
  const off = e => { e.preventDefault(); touch[key] = false; };
  btn.addEventListener('pointerdown', on); btn.addEventListener('pointerup', off);
  btn.addEventListener('pointerleave', off); btn.addEventListener('pointercancel', off);
});
function readPlayerInput() {
  const p = Game.player; if (!p) return;
  if (Game.mode !== 'fight' || p.dead) { p.vx = 0; p.setBlock(false); return; }
  const left = keys['a'] || keys['arrowleft'] || touch.left;
  const right = keys['d'] || keys['arrowright'] || touch.right;
  const block = keys['k'] || keys['g'] || touch.block;
  const speed = 3.4;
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

/* ================= Flow ================= */
const hud = $('hud'), menu = $('menu'), help = $('help'), over = $('gameover'),
      announceEl = $('announce'), comboEl = $('combo'), vignette = $('bloodVignette');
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
  clearSplat();
  menu.classList.add('hidden'); over.classList.add('hidden'); hud.classList.remove('hidden');
  updateWins(); startRound();
}
function startRound() {
  Game.player.reset(-2.2, 1); Game.enemy.reset(2.2, -1);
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
  const rec = store.get('bladeDuel', { w: 0, l: 0 });
  if (won) rec.w++; else rec.l++; store.set('bladeDuel', rec);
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
  const b = $('btnPause'); if (b) b.textContent = paused ? '▶' : '⏸';
}

/* ================= UI wiring ================= */
document.querySelectorAll('.diff-btn').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.diff-btn').forEach(x => x.classList.remove('active'));
  b.classList.add('active'); Game.diff = b.dataset.diff; Sound.ensure(); Sound.click();
}));
$('btnFight').addEventListener('click', startMatch);
$('btnRematch').addEventListener('click', startMatch);
$('btnMenu').addEventListener('click', () => { Sound.click(); over.classList.add('hidden'); hud.classList.add('hidden'); menu.classList.remove('hidden'); Game.mode = 'menu'; Game.player.reset(-2.2, 1); Game.enemy.reset(2.2, -1); });
$('btnHelp').addEventListener('click', () => { Sound.ensure(); Sound.click(); help.classList.remove('hidden'); });
$('btnCloseHelp').addEventListener('click', () => { Sound.click(); help.classList.add('hidden'); });
$('btnPause').addEventListener('click', () => { Sound.ensure(); togglePause(); });
$('btnSound').addEventListener('click', () => {
  Sound.muted = !Sound.muted; $('btnSound').textContent = Sound.muted ? '🔇' : '🔊';
  if (!Sound.muted) { Sound.ensure(); Sound.click(); }
});
$('btnBlood').addEventListener('click', () => {
  bloodOn = !bloodOn; $('btnBlood').classList.toggle('off', !bloodOn);
  if (!bloodOn) vignette.style.opacity = 0;
  Sound.ensure(); Sound.click();
});
function showStats() {
  const rec = store.get('bladeDuel', { w: 0, l: 0 });
  if (rec && (rec.w + rec.l) > 0) $('statsLine').textContent = `Career record: ${rec.w} wins / ${rec.l} losses`;
}
try { showStats(); } catch (e) { console.warn('stats unavailable', e); }

/* ================= Pose / animation ================= */
function poseFighter(f, t, dt) {
  if (!f.rig) return;
  const r = f.rig, k = Math.min(1, dt * 14);
  const breathe = Math.sin(t * 0.0022 + f.x) * 0.03;
  // Defaults (idle guard)
  let shR = 1.1, elR = 0.55, shL = 0.65, elL = 0.85, torsoY = 0, torsoZ = 0,
      legR = 0.06, legL = -0.06, kneeR = -0.08, kneeL = -0.08, hipsY = 0.92, headY = 0, fallZ = 0;

  if (f.state === 'walk') {
    const s = Math.sin(f.walkT);
    legR = s * 0.55; legL = -s * 0.55;
    kneeR = -Math.max(0, -s) * 0.7; kneeL = -Math.max(0, s) * 0.7;
    hipsY = 0.92 + Math.abs(Math.cos(f.walkT)) * 0.025;
    shL = 0.65 + s * 0.25;
  } else if (f.state === 'jump') {
    legR = 0.35; legL = -0.25; kneeR = -0.7; kneeL = -0.5; shR = 1.5; shL = 0.3;
  } else if (f.state === 'block') {
    shR = 1.45; elR = 0.25; shL = 0.9; elL = 1.1; hipsY = 0.86; kneeR = -0.35; kneeL = -0.35; legR = 0.18; legL = -0.18;
  } else if (f.state === 'attack') {
    const at = f.stateT;
    if (at < 0.10) { const q = at / 0.10; shR = lerp(1.1, -2.0, q); elR = lerp(0.55, 0.9, q); torsoY = lerp(0, -0.55, q); }
    else if (at < 0.20) { const q = (at - 0.10) / 0.10; shR = lerp(-2.0, 1.7, q); elR = lerp(0.9, 0.05, q); torsoY = lerp(-0.55, 0.6, q); }
    else { const q = (at - 0.20) / 0.18; shR = lerp(1.7, 1.1, q); elR = lerp(0.05, 0.55, q); torsoY = lerp(0.6, 0, q); }
    legR = 0.3; legL = -0.3; kneeR = -0.25; kneeL = -0.25;
  } else if (f.state === 'dash') {
    shR = 0.9; elR = 0.15; torsoY = 0.35; fallZ = -0.32; legR = 0.6; legL = -0.5; kneeR = -0.2; kneeL = -0.9;
  } else if (f.state === 'hit') {
    torsoZ = 0.22; shR = 0.4; shL = 0.2; headY = -0.3;
  } else if (f.state === 'ko') {
    fallZ = f.koRot; shR = 0.6; shL = 0.4; legR = 0.15; legL = -0.1;
  }

  r.shR.rotation.z = lerp(r.shR.rotation.z, shR, k);
  r.elR.rotation.z = lerp(r.elR.rotation.z, elR, k);
  r.shL.rotation.z = lerp(r.shL.rotation.z, shL, k);
  r.elL.rotation.z = lerp(r.elL.rotation.z, elL, k);
  r.torso.rotation.y = lerp(r.torso.rotation.y, torsoY, k);
  r.torso.rotation.z = lerp(r.torso.rotation.z, torsoZ + breathe * 0.4, k);
  r.legR.rotation.z = lerp(r.legR.rotation.z, legR, k);
  r.legL.rotation.z = lerp(r.legL.rotation.z, legL, k);
  r.kneeR.rotation.z = lerp(r.kneeR.rotation.z, kneeR, k);
  r.kneeL.rotation.z = lerp(r.kneeL.rotation.z, kneeL, k);
  r.hips.position.y = lerp(r.hips.position.y, hipsY, k);
  r.head.rotation.y = lerp(r.head.rotation.y, headY, k);
  r.fall.rotation.z = f.state === 'ko' ? fallZ : lerp(r.fall.rotation.z, fallZ, k);
  // Wound visibility
  r.wound.visible = bloodOn && f.hp < 100;
}

/* ================= HUD ================= */
function updateHUD() {
  const p = Game.player, e = Game.enemy; if (!p) return;
  $('pHp').style.width = (p.hp / p.maxHp * 100) + '%';
  $('eHp').style.width = (e.hp / e.maxHp * 100) + '%';
  $('pHpGhost').style.width = (p.hp / p.maxHp * 100) + '%';
  $('eHpGhost').style.width = (e.hp / e.maxHp * 100) + '%';
  $('pSt').style.width = p.stamina + '%';
  $('eSt').style.width = e.stamina + '%';
  const timerEl = $('timer');
  timerEl.textContent = Math.ceil(Game.timer);
  timerEl.classList.toggle('low', Game.timer <= 10 && Game.mode === 'fight');
  if (bloodOn) vignette.style.opacity = String(clamp((1 - p.hp / p.maxHp) * 0.85, 0, 0.85));
}

/* ================= Main loop ================= */
let last = performance.now();
let camDist = 9; // smoothed camera distance (auto-fit)
function loop(now) {
  requestAnimationFrame(loop);
  if (!webglOK) return;
  let dt = Math.min(0.033, Math.max(0, (now - last) / 1000)); last = now; // never negative/huge
  if (paused) { renderer.render(scene, camera); return; }
  Game.time += dt;
  if (Game.hitstopT > 0) { Game.hitstopT -= dt; renderer.render(scene, camera); return; }

  if (Game.mode === 'fight' || Game.mode === 'intro' || Game.mode === 'roundEnd') {
    readPlayerInput();
    Game.ai.update(dt, Game.player);
    Game.player.update(dt, Game.enemy);
    Game.enemy.update(dt, Game.player);
    if (Math.abs(Game.player.x - Game.enemy.x) < 0.55 && !Game.player.dead && !Game.enemy.dead) {
      const push = (0.55 - Math.abs(Game.player.x - Game.enemy.x)) / 2;
      const dir = Game.player.x < Game.enemy.x ? -1 : 1;
      Game.player.x = clamp(Game.player.x + dir * push, -8.5, 8.5);
      Game.enemy.x = clamp(Game.enemy.x - dir * push, -8.5, 8.5);
      Game.player.syncRig(); Game.enemy.syncRig();
    }
    if (Game.mode === 'fight') {
      if (Game.enemy.dead) endRound('player');
      else if (Game.player.dead) endRound('enemy');
      else {
        Game.timerAcc += dt;
        if (Game.timerAcc >= 1) { Game.timerAcc -= 1; Game.timer--; if (Game.timer <= 0) endRound(Game.player.hp >= Game.enemy.hp ? 'player' : 'enemy'); }
      }
    }
  } else {
    Game.player.stateT += dt; Game.enemy.stateT += dt;
  }

  poseFighter(Game.player, now, dt);
  poseFighter(Game.enemy, now, dt);
  updateParticles(dt);
  updatePetals(now, dt);

  // Camera follow + shake
  const midX = (Game.player.x + Game.enemy.x) / 2;
  // Auto-fit: distance is derived from how far apart the fighters are, so both
  // are always inside the frame no matter the window aspect ratio.
  const spread = Math.abs(Game.player.x - Game.enemy.x) / 2 + 1.6;
  const needed = clamp(spread / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.aspect || 16 / 9)), 6.8, 21);
  camDist += (needed - camDist) * Math.min(1, dt * 4); // smooth dolly, no snapping
  let cx = midX * 0.9, cy = 2.6, cz = camDist;
  if (Game.shakeMag > 0.002) {
    cx += rand(-Game.shakeMag, Game.shakeMag); cy += rand(-Game.shakeMag, Game.shakeMag) * 0.6;
    Game.shakeMag *= Math.pow(0.001, dt);
  }
  camera.position.set(cx, cy, cz);
  camera.lookAt(midX * 0.9, 1.0, 0);

  renderer.render(scene, camera);
  framesRendered++;
  updateHUD();
}
/* ---- Boot: nothing may prevent the render loop from starting ---- */
let framesRendered = 0;
function boot() {
  try { resizeRenderer(); } catch (e) { console.warn('resize failed', e); }
  if (!webglOK) return;
  try { frameCamera(); } catch (e) {}
  requestAnimationFrame(loop);
}
// Keep the canvas correctly sized inside iframes / on mobile URL-bar changes
if (window.ResizeObserver) {
  try { new ResizeObserver(() => resizeRenderer()).observe(canvas); } catch (e) {}
}
window.addEventListener('error', (ev) => {
  if (framesRendered > 0) return; // game is running fine, don't cover it
  const box = document.getElementById('webglError');
  if (box) {
    box.classList.remove('hidden');
    box.textContent = '⚠️ Game error: ' + (ev.message || 'unknown') + ' — please reload the page.';
  }
});
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot);
else boot();

// Watchdog: if nothing rendered shortly after load, say so instead of showing an empty arena
setTimeout(() => {
  if (framesRendered > 0 || !webglOK) return;
  const box = document.getElementById('webglError');
  if (box) {
    box.classList.remove('hidden');
    box.textContent = '⚠️ The 3D arena could not start (render loop did not run). Please reload, or try another browser.';
  }
}, 1500);
