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
  scene.fog = new THREE.Fog(0x9b5f52, 24, 115); // warm evening haze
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
  grad.addColorStop(0, '#3b3326'); grad.addColorStop(0.45, '#2f281c'); grad.addColorStop(1, '#211a12');
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 512);
  // raked gravel rows
  for (let y = 0; y < 512; y += 7) {
    g.strokeStyle = 'rgba(230,215,185,' + rand(0.02, 0.07).toFixed(3) + ')';
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(0, y); g.lineTo(1024, y); g.stroke();
  }
  // grit
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.2)' : 'rgba(240,225,195,0.08)';
    g.fillRect(rand(0, 1024), rand(0, 512), rand(1, 3), rand(1, 3));
  }
  // moss / grass at the edges
  for (let i = 0; i < 1400; i++) {
    const edge = Math.random() < 0.5;
    const y = edge ? rand(0, 70) : rand(440, 512);
    g.fillStyle = 'rgba(' + Math.floor(rand(55, 95)) + ',' + Math.floor(rand(95, 140)) + ',' + Math.floor(rand(45, 70)) + ',' + rand(0.25, 0.6).toFixed(2) + ')';
    g.fillRect(rand(0, 1024), y, rand(1, 3), rand(3, 9));
  }
  // packed-earth dohyo circle
  g.fillStyle = 'rgba(214,186,140,0.2)';
  g.beginPath(); g.ellipse(512, 256, 310, 132, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(240,220,180,0.4)'; g.lineWidth = 5;
  g.beginPath(); g.ellipse(512, 256, 310, 132, 0, 0, 7); g.stroke();
  g.strokeStyle = 'rgba(200,180,150,0.22)'; g.lineWidth = 2;
  g.beginPath(); g.ellipse(512, 256, 292, 122, 0, 0, 7); g.stroke();
  // scattered fallen leaves
  for (let i = 0; i < 260; i++) {
    g.fillStyle = 'rgba(' + Math.floor(rand(180, 240)) + ',' + Math.floor(rand(90, 150)) + ',' + Math.floor(rand(110, 160)) + ',' + rand(0.3, 0.75).toFixed(2) + ')';
    g.beginPath(); g.ellipse(rand(0, 1024), rand(0, 512), rand(1.5, 4), rand(1, 2.4), rand(0, 3), 0, 7); g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}
function makeSkyTexture() {
  const c = document.createElement('canvas'); c.width = 8; c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.00, '#070515');
  grad.addColorStop(0.22, '#191036');
  grad.addColorStop(0.42, '#3d1c4e');
  grad.addColorStop(0.58, '#7a2a45');
  grad.addColorStop(0.70, '#a8391f');
  grad.addColorStop(0.80, '#d9661d');
  grad.addColorStop(0.90, '#f2a83a');
  grad.addColorStop(1.00, '#ffe6b8');
  g.fillStyle = grad; g.fillRect(0, 0, 8, 512);
  // faint stars in the high sky
  for (let i = 0; i < 90; i++) {
    g.fillStyle = 'rgba(255,255,255,' + rand(0.1, 0.55).toFixed(2) + ')';
    g.fillRect(rand(0, 8), rand(2, 130), 1, 1);
  }
  // warm horizon haze
  const hz = g.createLinearGradient(0, 360, 0, 512);
  hz.addColorStop(0, 'rgba(255,205,150,0)');
  hz.addColorStop(1, 'rgba(255,216,166,0.5)');
  g.fillStyle = hz; g.fillRect(0, 360, 8, 152);
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}
function mat(color, rough, metal) { return new THREE.MeshStandardMaterial({ color, roughness: rough == null ? 0.85 : rough, metalness: metal || 0 }); }

/* ---------- procedural material textures (canvas) ---------- */
function cssHex(n) { return '#' + (n >>> 0).toString(16).padStart(6, '0'); }

function weaveTexture(hex, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = hex; g.fillRect(0, 0, 128, 128);
  // woven threads
  g.globalAlpha = 0.13; g.strokeStyle = '#000'; g.lineWidth = 1;
  for (let i = 0; i < 128; i += 4) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke();
  }
  // fibre noise + wear
  for (let i = 0; i < 900; i++) {
    g.globalAlpha = rand(0.02, 0.1);
    g.fillStyle = Math.random() < 0.5 ? '#000' : '#fff';
    g.fillRect(rand(0, 128), rand(0, 128), 1, rand(1, 4));
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat || 2, repeat || 2);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function woodTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8a6242'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {              // grain lines
    g.strokeStyle = 'rgba(60,38,22,' + rand(0.06, 0.22).toFixed(2) + ')';
    g.lineWidth = rand(0.6, 2.4);
    g.beginPath();
    const y = rand(0, 256);
    g.moveTo(0, y);
    for (let x = 0; x <= 256; x += 24) g.lineTo(x, y + Math.sin(x * 0.05 + i) * rand(1, 5));
    g.stroke();
  }
  for (let i = 0; i < 12; i++) {              // knots
    g.strokeStyle = 'rgba(45,28,16,0.35)'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(rand(0, 256), rand(0, 256), rand(3, 8), rand(2, 5), rand(0, 3), 0, 7); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function stoneTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#9aa0a4'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3200; i++) {            // aggregate speckle
    g.fillStyle = 'rgba(' + Math.floor(rand(60, 200)) + ',' + Math.floor(rand(60, 200)) + ',' + Math.floor(rand(60, 200)) + ',' + rand(0.05, 0.25).toFixed(2) + ')';
    g.fillRect(rand(0, 256), rand(0, 256), rand(1, 3), rand(1, 3));
  }
  for (let i = 0; i < 40; i++) {              // weather stains
    g.fillStyle = 'rgba(70,80,60,' + rand(0.03, 0.1).toFixed(2) + ')';
    g.beginPath(); g.ellipse(rand(0, 256), rand(0, 256), rand(6, 26), rand(4, 16), rand(0, 3), 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function bannerTexture(glyph) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#3a0b10'); grad.addColorStop(0.5, '#7f1620'); grad.addColorStop(1, '#3a0b10');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 256);
  g.strokeStyle = 'rgba(255,220,180,0.25)'; g.lineWidth = 3;
  g.strokeRect(8, 8, 112, 240);
  // vertical stitching
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1;
  for (let x = 0; x < 128; x += 6) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); }
  g.fillStyle = '#f8e9d2';
  g.font = 'bold 86px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(glyph || '武', 64, 120);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function buildWorld() {
  /* ================= materials ================= */
  const woodM = new THREE.MeshStandardMaterial({ map: woodTexture(), color: 0x9a6a45, roughness: 0.9 });
  const darkWood = new THREE.MeshStandardMaterial({ map: woodTexture(), color: 0x4a2f22, roughness: 0.92 });
  const redLacquer = new THREE.MeshStandardMaterial({ color: 0xb31d24, roughness: 0.42, metalness: 0.12 });
  const stoneM = new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0x9aa0a6, roughness: 0.95 });
  const plaster = mat(0xefe6d6, 0.92);
  const roofM = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.72, metalness: 0.18 });
  const goldM = new THREE.MeshStandardMaterial({ color: 0xd7a93a, roughness: 0.32, metalness: 0.9 });
  const barkM = new THREE.MeshStandardMaterial({ map: woodTexture(), color: 0x5b4034, roughness: 0.95 });

  /* ================= sky ================= */
  const sky = new THREE.Mesh(new THREE.SphereGeometry(120, 32, 20),
    new THREE.MeshBasicMaterial({ map: makeSkyTexture(), side: THREE.BackSide, fog: false }));
  scene.add(sky);

  // setting sun + halo
  const sun = new THREE.Mesh(new THREE.CircleGeometry(5.4, 40), new THREE.MeshBasicMaterial({ color: 0xffe9b0, fog: false }));
  sun.position.set(15, 13, -78); scene.add(sun);
  const halo = new THREE.Mesh(new THREE.CircleGeometry(14, 40),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.2, fog: false }));
  halo.position.set(15, 13, -79); scene.add(halo);

  // long evening clouds
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffd3a8, transparent: true, opacity: 0.2, fog: false });
  for (let i = 0; i < 10; i++) {
    const cl = new THREE.Mesh(new THREE.SphereGeometry(rand(3, 7), 12, 8), cloudMat);
    cl.scale.set(rand(1.8, 3.4), rand(0.09, 0.18), 1);
    cl.position.set(rand(-70, 70), rand(9, 21), rand(-84, -46));
    scene.add(cl);
  }

  /* ================= lighting ================= */
  scene.add(new THREE.HemisphereLight(0xb9c4f0, 0x4e3a2b, 0.8));
  scene.add(new THREE.AmbientLight(0xffe6c8, 0.18));
  const fill = new THREE.DirectionalLight(0xbfd4ff, 0.5);   // front fill so fighters pop
  fill.position.set(-2, 5, 12); scene.add(fill);
  const sunLight = new THREE.DirectionalLight(0xffcf9a, 1.35);
  sunLight.position.set(12, 14, 7);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -14; sunLight.shadow.camera.right = 14;
  sunLight.shadow.camera.top = 11; sunLight.shadow.camera.bottom = -7;
  sunLight.shadow.camera.far = 46; sunLight.shadow.bias = -0.0004;
  scene.add(sunLight);
  const bounce = new THREE.DirectionalLight(0xff9a5c, 0.22); // warm ground bounce
  bounce.position.set(-7, 1, -5); scene.add(bounce);

  /* ================= ground ================= */
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 60),
    new THREE.MeshStandardMaterial({ map: makeGroundTexture(), roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  // Blood splatter layer (dynamic canvas texture, world x in [-14,14], z in [-4,4])
  const sc = document.createElement('canvas'); sc.width = 1024; sc.height = 256;
  splatCtx = sc.getContext('2d');
  splatTex = new THREE.CanvasTexture(sc);
  const splat = new THREE.Mesh(new THREE.PlaneGeometry(28, 8),
    new THREE.MeshBasicMaterial({ map: splatTex, transparent: true, depthWrite: false }));
  splat.rotation.x = -Math.PI / 2; splat.position.y = 0.012; scene.add(splat);

  /* ================= distant landscape ================= */
  // Mt. Fuji with snow cap
  const fuji = new THREE.Group();
  const fujiBody = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 27, 17, 44, 1), mat(0x3d4d68, 1));
  fujiBody.position.y = 8.5; fuji.add(fujiBody);
  const fujiSnow = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 4.4, 4.6, 44, 1), mat(0xeef3fa, 0.95));
  fujiSnow.position.y = 14.9; fuji.add(fujiSnow);
  fuji.position.set(-24, 0, -88); scene.add(fuji);

  // layered hazy hills for depth
  for (let i = 0; i < 8; i++) {
    const hill = new THREE.Mesh(new THREE.SphereGeometry(rand(16, 30), 16, 10), mat(0x5d4a72, 1));
    hill.scale.y = rand(0.22, 0.42);
    hill.position.set(rand(-80, 80), -3, rand(-76, -52));
    scene.add(hill);
  }

  /* ---- five-storey pagoda ---- */
  (function pagoda(px, pz, s) {
    const g = new THREE.Group(); g.position.set(px, 0, pz); g.scale.setScalar(s);
    const base = new THREE.Mesh(new THREE.BoxGeometry(9.5, 1.2, 9.5), stoneM);
    base.position.y = 0.6; base.receiveShadow = true; g.add(base);
    for (let i = 0; i < 5; i++) {
      const w = 6.6 - i * 0.95, y = 1.2 + i * 2.3;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.9, w), plaster);
      wall.position.y = y + 0.95; wall.castShadow = true; g.add(wall);
      // timber window band
      const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.5, w + 0.04), darkWood);
      band.position.y = y + 1.5; g.add(band);
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.52, w * 1.06, 1.0, 4, 1), roofM);
      roof.rotation.y = Math.PI / 4; roof.position.y = y + 2.0; roof.castShadow = true; g.add(roof);
      const eave = new THREE.Mesh(new THREE.BoxGeometry(w * 1.42, 0.1, w * 1.42), roofM);
      eave.position.y = y + 1.56; g.add(eave);
    }
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.16, 3.6, 8), goldM);
    spire.position.y = 1.2 + 5 * 2.3 + 1.2; g.add(spire);
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22 - i * 0.03, 0.03, 6, 14), goldM);
      ring.rotation.x = Math.PI / 2; ring.position.y = 1.2 + 5 * 2.3 + 0.8 + i * 0.32; g.add(ring);
    }
    scene.add(g);
  })(-18, -32, 1);

  /* ---- castle keep (Himeji style) ---- */
  (function castle(px, pz, s) {
    const g = new THREE.Group(); g.position.set(px, 0, pz); g.scale.setScalar(s);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(8, 11.5, 4.5, 6), stoneM);
    base.position.y = 2.2; base.castShadow = true; g.add(base);
    for (let i = 0; i < 3; i++) {
      const w = 9 - i * 2.1, y = 4.4 + i * 2.9;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 2.5, w * 0.82), plaster);
      wall.position.y = y; wall.castShadow = true; g.add(wall);
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.5, w * 0.98, 0.95, 4, 1), roofM);
      roof.rotation.y = Math.PI / 4; roof.position.y = y + 1.6; roof.castShadow = true; g.add(roof);
    }
    // golden shachihoko on the ridge
    [-0.9, 0.9].forEach(x => {
      const fish = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.6, 6), goldM);
      fish.position.set(x, 4.4 + 3 * 2.9 + 0.4, 0); g.add(fish);
    });
    scene.add(g);
  })(21, -36, 1);

  /* ---- torii gate ---- */
  (function torii(px, pz, s) {
    const g = new THREE.Group(); g.position.set(px, 0, pz); g.scale.setScalar(s);
    [-2.7, 2.7].forEach(x => {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.31, 5.2, 14), redLacquer);
      pillar.position.set(x, 2.6, 0); pillar.castShadow = true; g.add(pillar);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.47, 0.42, 14), stoneM);
      foot.position.set(x, 0.21, 0); g.add(foot);
    });
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(6.7, 0.26, 0.36), redLacquer);
    nuki.position.y = 4.0; g.add(nuki);
    const gakuzuka = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.05, 0.34), redLacquer);
    gakuzuka.position.y = 4.6; g.add(gakuzuka);
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.84, 0.1), goldM);
    plaque.position.set(0, 4.6, 0.22); g.add(plaque);
    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.34, 0.5), redLacquer);
    kasagi.position.y = 5.2; kasagi.castShadow = true; g.add(kasagi);
    const shimaki = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.2, 0.64), darkWood);
    shimaki.position.y = 5.5; g.add(shimaki);
    scene.add(g);
  })(0, -13, 1);

  /* ---- sakura trees ---- */
  const blossomTones = [0xf9a8d4, 0xfbcfe8, 0xf472b6, 0xfda4af, 0xf9c6dd];
  function sakura(px, pz, s) {
    const g = new THREE.Group(); g.position.set(px, 0, pz); g.scale.setScalar(s);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.33, 3.3, 10), barkM);
    trunk.position.y = 1.65; trunk.rotation.z = rand(-0.07, 0.07); trunk.castShadow = true; g.add(trunk);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rand(-0.35, 0.35);
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.12, 1.7, 7), barkM);
      br.position.set(Math.cos(a) * 0.55, 2.85 + rand(-0.25, 0.4), Math.sin(a) * 0.55);
      br.rotation.z = Math.cos(a) * 0.75; br.rotation.x = -Math.sin(a) * 0.75;
      br.castShadow = true; g.add(br);
    }
    for (let i = 0; i < 12; i++) {
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.5, 0.95), 0), mat(blossomTones[i % blossomTones.length], 0.95));
      b.position.set(rand(-1.7, 1.7), rand(3.0, 4.3), rand(-1.7, 1.7));
      b.castShadow = true; g.add(b);
    }
    scene.add(g);
  }
  sakura(-8.6, -6.5, 1.05); sakura(9.2, -7.8, 0.95);
  sakura(-15, -14, 1.25); sakura(16, -15, 1.15);

  /* ---- bamboo grove ---- */
  const bambooMat = mat(0x3f7d43, 0.8);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x4f9a52, side: THREE.DoubleSide, roughness: 0.9 });
  for (let i = 0; i < 22; i++) {
    const bx = rand(-26, 26), bz = rand(-24, -16), h = rand(5, 8.5);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(rand(0.05, 0.08), rand(0.07, 0.11), h, 7), bambooMat);
    stalk.position.set(bx, h / 2, bz); stalk.rotation.z = rand(-0.05, 0.05);
    stalk.castShadow = true; scene.add(stalk);
    for (let j = 0; j < 2; j++) {
      const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.22), leafMat);
      leaf.position.set(bx + rand(-0.5, 0.5), h - rand(0.3, 1.6), bz + rand(-0.4, 0.4));
      leaf.rotation.set(rand(-0.4, 0.4), rand(0, 3.14), rand(-0.5, 0.5));
      leaf.castShadow = true; scene.add(leaf);
    }
  }

  /* ---- stone lanterns (toro) with warm light ---- */
  function toro(px, pz, s) {
    const g = new THREE.Group(); g.position.set(px, 0, pz); g.scale.setScalar(s);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.28, 9), stoneM);
    base.position.y = 0.14; base.castShadow = true; g.add(base);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.92, 9), stoneM);
    shaft.position.y = 0.74; shaft.castShadow = true; g.add(shaft);
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.27, 0.16, 9), stoneM);
    plat.position.y = 1.27; g.add(plat);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.36, 0.34),
      new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffa64d, emissiveIntensity: 1.5 }));
    lamp.position.y = 1.53; g.add(lamp);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.36, 6), stoneM);
    cap.position.y = 1.89; cap.castShadow = true; g.add(cap);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), stoneM);
    knob.position.y = 2.1; g.add(knob);
    const pl = new THREE.PointLight(0xffa54d, 0.45, 8, 2); pl.position.y = 1.53; g.add(pl);
    scene.add(g);
  }
  toro(-6.8, -3.6, 1); toro(6.8, -3.6, 1);
  toro(-12, -9, 0.9); toro(12, -9, 0.9);

  /* ---- noren banner ---- */
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 3.4),
    new THREE.MeshStandardMaterial({ map: bannerTexture('武'), side: THREE.DoubleSide, roughness: 0.92 }));
  banner.position.set(-12.5, 2.9, -19); banner.rotation.y = 0.5; scene.add(banner);
  const banner2 = banner.clone(); banner2.position.set(13, 2.7, -20); banner2.rotation.y = -0.55; scene.add(banner2);

  /* ---- stone path to the torii ---- */
  for (let i = 0; i < 13; i++) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(rand(0.5, 0.78), rand(0.6, 0.86), 0.09, 9), stoneM);
    p.position.set(Math.sin(i * 0.55) * 0.75, 0.045, -3.2 - i * 0.82);
    p.receiveShadow = true; scene.add(p);
  }

  /* ---- rocks & grass ---- */
  const rockMat = mat(0x6b7280, 1);
  for (let i = 0; i < 10; i++) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(0.25, 0.7), 0), rockMat);
    const side = i % 2 ? 1 : -1;
    rock.position.set(side * rand(9.5, 13), 0.15, rand(-4, 3));
    rock.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
    rock.castShadow = true; scene.add(rock);
  }
  const grassMat = mat(0x4d7c3a, 1);
  for (let i = 0; i < 60; i++) {
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.07, rand(0.18, 0.34), 5), grassMat);
    const side = Math.random() < 0.5 ? -1 : 1;
    tuft.position.set(side * rand(9, 16), 0.1, rand(-6, 5));
    scene.add(tuft);
  }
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
/* ================= 3D samurai rig ================= */
function buildFighter(colors) {
  const group = new THREE.Group();          // world position + facing
  group.scale.setScalar(1.3);               // keep the fighters clearly readable
  const fall = new THREE.Group();           // KO fall rotation
  group.add(fall); scene.add(group);

  // Team ring under the fighter (instantly readable, subtle)
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.52, 40),
    new THREE.MeshBasicMaterial({ color: colors.ring || colors.main, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; group.add(ring);

  const rig = { group, fall, ring };

  /* ---------- materials ---------- */
  const skin = new THREE.MeshStandardMaterial({ color: colors.skin, roughness: 0.62, metalness: 0.02 });
  const clothMat = new THREE.MeshStandardMaterial({ map: weaveTexture(cssHex(colors.cloth), 2), roughness: 0.96 });
  const hakamaMat = new THREE.MeshStandardMaterial({ map: weaveTexture(cssHex(colors.hakama || colors.cloth), 3), roughness: 0.97 });
  const lacquer = new THREE.MeshStandardMaterial({ color: colors.main, roughness: 0.34, metalness: 0.4 });
  const trim = new THREE.MeshStandardMaterial({ color: colors.trim || 0xc9a227, roughness: 0.3, metalness: 0.92 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xcdd6e0, roughness: 0.16, metalness: 1.0 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.5, metalness: 0.85 });
  const cordMat = new THREE.MeshStandardMaterial({ color: colors.trim || 0xc9a227, roughness: 0.8 });

  const mk = (geo, m) => { const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; return mesh; };

  /* ---------- hips / hakama / obi ---------- */
  const hips = new THREE.Group(); hips.position.y = 0.92; fall.add(hips); rig.hips = hips;

  const skirt = mk(new THREE.CylinderGeometry(0.185, 0.3, 0.42, 16, 1, true), hakamaMat);
  skirt.position.y = -0.09; hips.add(skirt);
  // hakama pleats
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const pleat = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.4, 0.012), hakamaMat);
    pleat.position.set(Math.cos(a) * 0.243, -0.09, Math.sin(a) * 0.243);
    pleat.rotation.y = -a; hips.add(pleat);
  }
  // obi (sash) + knot
  const obi = mk(new THREE.CylinderGeometry(0.195, 0.2, 0.12, 18), clothMat);
  obi.position.y = 0.13; hips.add(obi);
  const obiKnot = mk(new THREE.BoxGeometry(0.17, 0.13, 0.07), clothMat);
  obiKnot.position.set(-0.17, 0.13, 0); obiKnot.rotation.z = 0.2; hips.add(obiKnot);
  // kusazuri (armoured skirt plates)
  for (let i = 0; i < 7; i++) {
    const a = -1.1 + i * 0.36;
    const plate = mk(new THREE.BoxGeometry(0.15, 0.27, 0.028), lacquer);
    plate.position.set(Math.sin(a) * 0.205, 0.0, Math.cos(a) * 0.205);
    plate.rotation.y = a; hips.add(plate);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.014, 0.032), trim);
    edge.position.copy(plate.position); edge.position.y -= 0.125; edge.rotation.y = a; hips.add(edge);
  }

  /* ---------- torso / do (cuirass) ---------- */
  const torso = new THREE.Group(); torso.position.y = 0.16; hips.add(torso); rig.torso = torso;

  const robe = mk(new THREE.CylinderGeometry(0.2, 0.205, 0.52, 16), clothMat);
  robe.position.y = 0.25; torso.add(robe);

  // lames of the do
  for (let i = 0; i < 4; i++) {
    const rTop = 0.212 - i * 0.004, rBot = 0.218 - i * 0.004;
    const lame = mk(new THREE.CylinderGeometry(rTop, rBot, 0.1, 18, 1, true), lacquer);
    lame.position.y = 0.1 + i * 0.105; torso.add(lame);
    const lace = new THREE.Mesh(new THREE.TorusGeometry(0.213 - i * 0.004, 0.0075, 6, 24), trim);
    lace.rotation.x = Math.PI / 2; lace.position.y = 0.152 + i * 0.105; torso.add(lace);
  }
  // chest cords
  [-0.07, 0.07].forEach(z => {
    const cord = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.42, 0.012), cordMat);
    cord.position.set(0.19, 0.3, z); torso.add(cord);
  });
  // shoulder straps (watagami)
  [-0.11, 0.11].forEach(z => {
    const strap = mk(new THREE.BoxGeometry(0.14, 0.05, 0.07), lacquer);
    strap.position.set(0.02, 0.5, z); torso.add(strap);
  });

  /* ---------- head: kabuto, menpo, face ---------- */
  const head = new THREE.Group(); head.position.y = 0.62; torso.add(head); rig.head = head;

  const neck = mk(new THREE.CylinderGeometry(0.052, 0.058, 0.1, 10), skin);
  neck.position.y = -0.05; head.add(neck);

  const face = mk(new THREE.SphereGeometry(0.1, 18, 14), skin);
  face.scale.set(0.94, 1.06, 0.92); face.position.y = 0.07; head.add(face);

  // menpo (face mask) covering nose and jaw
  const menpo = mk(new THREE.BoxGeometry(0.062, 0.09, 0.152), iron);
  menpo.position.set(0.072, 0.03, 0); head.add(menpo);
  const mustache = mk(new THREE.BoxGeometry(0.02, 0.022, 0.1), mat(0x1a1a1a, 1));
  mustache.position.set(0.093, 0.052, 0); head.add(mustache);
  // eye slits + eyes
  [-0.042, 0.042].forEach(z => {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, 0.028), mat(0x120f10, 0.9));
    eye.position.set(0.097, 0.082, z); head.add(eye);
  });

  // kabuto helmet bowl
  const kabuto = mk(new THREE.SphereGeometry(0.118, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), iron);
  kabuto.position.y = 0.115; head.add(kabuto);
  // helmet brim (mabizashi)
  const brim = mk(new THREE.CylinderGeometry(0.126, 0.14, 0.022, 22, 1, true), iron);
  brim.position.y = 0.1; head.add(brim);
  // shikoro (neck guard) — three stacked lames
  for (let i = 0; i < 3; i++) {
    const sh = mk(new THREE.CylinderGeometry(0.118 + i * 0.014, 0.132 + i * 0.016, 0.042, 20, 1, true), lacquer);
    sh.position.y = 0.052 - i * 0.044; head.add(sh);
  }
  // maedate crest (gold kuwagata horns)
  [-0.3, 0.3].forEach(tilt => {
    const horn = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.17, 0.032), trim);
    horn.position.set(0.02, 0.208, 0); horn.rotation.z = tilt; head.add(horn);
  });
  const crestBase = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), trim);
  crestBase.position.y = 0.228; head.add(crestBase);

  /* ---------- arms ---------- */
  function arm(side) {
    const sh = new THREE.Group(); sh.position.set(0, 0.46, side * 0.19); torso.add(sh);
    // sode (shoulder guard slats)
    for (let i = 0; i < 3; i++) {
      const slat = mk(new THREE.BoxGeometry(0.15, 0.072, 0.2 - i * 0.022), lacquer);
      slat.position.set(0.015, -0.02 - i * 0.068, side * 0.035);
      sh.add(slat);
    }
    const upper = mk(new THREE.CylinderGeometry(0.052, 0.045, 0.26, 10), clothMat);
    upper.position.y = -0.15; sh.add(upper);

    const el = new THREE.Group(); el.position.y = -0.28; sh.add(el);
    const elbow = mk(new THREE.SphereGeometry(0.046, 10, 8), clothMat); el.add(elbow);
    const fore = mk(new THREE.CylinderGeometry(0.045, 0.037, 0.24, 10), skin);
    fore.position.y = -0.13; el.add(fore);
    // kote (forearm armour strips)
    for (let i = 0; i < 3; i++) {
      const strip = mk(new THREE.BoxGeometry(0.078, 0.036, 0.088), iron);
      strip.position.set(0.012, -0.05 - i * 0.056, 0); el.add(strip);
    }
    const hand = new THREE.Group(); hand.position.y = -0.27; el.add(hand);
    const palm = mk(new THREE.BoxGeometry(0.075, 0.062, 0.075), skin); hand.add(palm);
    for (let i = 0; i < 4; i++) {
      const finger = mk(new THREE.BoxGeometry(0.055, 0.018, 0.016), skin);
      finger.position.set(0.022, -0.028, -0.026 + i * 0.017); hand.add(finger);
    }
    const thumb = mk(new THREE.BoxGeometry(0.045, 0.02, 0.02), skin);
    thumb.position.set(0.005, 0.012, -0.046); thumb.rotation.z = 0.55; hand.add(thumb);
    return { sh, el, hand };
  }
  const armR = arm(1), armL = arm(-1);
  rig.shR = armR.sh; rig.elR = armR.el; rig.handR = armR.hand;
  rig.shL = armL.sh; rig.elL = armL.el; rig.handL = armL.hand;

  /* ---------- katana ---------- */
  const sword = new THREE.Group(); armR.hand.add(sword); rig.sword = sword;
  const tsuka = mk(new THREE.CylinderGeometry(0.0175, 0.0175, 0.25, 10), mat(0x14161a, 0.92));
  tsuka.rotation.z = Math.PI / 2; tsuka.position.x = -0.005; sword.add(tsuka);
  // ito wrap diamonds
  for (let i = 0; i < 6; i++) {
    const wrap = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.028, 0.028), cordMat);
    wrap.position.set(-0.095 + i * 0.037, 0, 0); wrap.rotation.x = Math.PI / 4; sword.add(wrap);
  }
  const kashira = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.022, 10), trim);
  kashira.rotation.z = Math.PI / 2; kashira.position.x = -0.135; sword.add(kashira);
  const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.013, 18), iron);
  tsuba.rotation.z = Math.PI / 2; tsuba.position.x = 0.132; sword.add(tsuba);
  const habaki = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.022), trim);
  habaki.position.x = 0.155; sword.add(habaki);

  // curved blade built from a chain of groups
  let bladePivot = sword;
  for (let i = 0; i < 7; i++) {
    const seg = new THREE.Group();
    seg.position.x = i === 0 ? 0.168 : 0.093;
    seg.rotation.z = 0.028;                       // gentle sori (curve)
    bladePivot.add(seg);
    const len = 0.095, w = 0.03 - i * 0.0016;
    const plate = mk(new THREE.BoxGeometry(len, 0.011, w), steel);
    plate.position.x = len / 2; seg.add(plate);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(len, 0.006, 0.004), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 1, emissive: 0x9ad7ff, emissiveIntensity: 0.25 }));
    edge.position.set(len / 2, 0.008, w / 2 - 0.002); seg.add(edge);
    bladePivot = seg;
  }
  const kissaki = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.09, 4), steel);
  kissaki.rotation.z = -Math.PI / 2; kissaki.position.x = 0.055; bladePivot.add(kissaki);
  const tip = new THREE.Object3D(); tip.position.x = 0.09; bladePivot.add(tip); rig.swordTip = tip;
  armR.hand.rotation.z = -0.35;

  // wakizashi tucked in the obi
  const wak = new THREE.Group(); wak.position.set(-0.02, 0.14, 0.2); wak.rotation.z = 0.35; hips.add(wak);
  const saya = mk(new THREE.BoxGeometry(0.3, 0.028, 0.05), mat(0x101216, 0.6));
  saya.position.x = 0.1; wak.add(saya);
  const wakTsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 12), trim);
  wakTsuba.rotation.z = Math.PI / 2; wakTsuba.position.x = -0.06; wak.add(wakTsuba);

  /* ---------- legs ---------- */
  function leg(side) {
    const hip = new THREE.Group(); hip.position.set(0, -0.02, side * 0.095); hips.add(hip);
    const thigh = mk(new THREE.CylinderGeometry(0.078, 0.062, 0.42, 12), hakamaMat);
    thigh.position.y = -0.21; hip.add(thigh);

    const knee = new THREE.Group(); knee.position.y = -0.44; hip.add(knee);
    const kneeCap = mk(new THREE.SphereGeometry(0.055, 10, 8), hakamaMat); knee.add(kneeCap);
    const shin = mk(new THREE.CylinderGeometry(0.056, 0.044, 0.4, 12), hakamaMat);
    shin.position.y = -0.21; knee.add(shin);
    // suneate (shin guard)
    const guard = mk(new THREE.BoxGeometry(0.078, 0.29, 0.072), iron);
    guard.position.set(0.028, -0.21, 0); knee.add(guard);
    // waraji sandal + foot
    const foot = mk(new THREE.BoxGeometry(0.205, 0.05, 0.088), mat(0x2b2118, 1));
    foot.position.set(0.05, -0.43, 0); knee.add(foot);
    const ties = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.09), cordMat);
    ties.position.set(0.08, -0.415, 0); knee.add(ties);
    return { hip, knee };
  }
  const legR = leg(1), legL = leg(-1);
  rig.legR = legR.hip; rig.kneeR = legR.knee; rig.legL = legL.hip; rig.kneeL = legL.knee;

  /* ---------- wound decal (grows with damage) ---------- */
  const wound = new THREE.Mesh(new THREE.CircleGeometry(0.1, 14),
    new THREE.MeshBasicMaterial({ color: 0x6d0a0a, transparent: true, opacity: 0.92, depthWrite: false }));
  wound.position.set(0.215, 0.3, 0); wound.rotation.y = Math.PI / 2; wound.scale.setScalar(0.001);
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
  Game.player = new Fighter(-2.2, 1, { main: 0x1d2740, trim: 0xc9a227, cloth: 0x2a3a5c,
  hakama: 0x1b2233, skin: 0xe3b490, ring: 0x22d3ee }, 'YOU');
  Game.enemy = new Fighter(2.2, -1, { main: 0x3b1319, trim: 0xd8a13a, cloth: 0x6d1a24,
  hakama: 0x2a1014, skin: 0xd6a077, ring: 0xf43f5e }, 'RONIN');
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
  // Enter starts the duel from the home page (and rematches from the result screen)
  if (k === 'enter') {
    if (Game.mode === 'menu') startMatch();
    else if (Game.mode === 'over') startMatch();
  }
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

  // Home page / match over: slow cinematic drift across the dojo
  if (Game.mode === 'menu' || Game.mode === 'over') {
    const aspect = camera.aspect || 16 / 9;
    const wide = aspect > 1.25;
    // Wide screens: keep the whole dojo in the right half, clear of the title card.
    // Portrait: centre it.
    const halfW = wide ? 7.9 : 3.2;
    const homeDist = clamp(halfW / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect), wide ? 9 : 7.2, 22);
    const lookX = wide ? -halfW * 0.5 : 0;
    const sway = Math.sin(now * 0.00016) * (wide ? 2.1 : 1.2);
    camera.position.set(lookX + sway, 2.45 + Math.sin(now * 0.00021) * 0.1, homeDist);
    camera.lookAt(lookX, 1.2, -1.2);
    renderer.render(scene, camera);
    framesRendered++;
    updateHUD();
    return;
  }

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
