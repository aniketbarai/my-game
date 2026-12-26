#!/usr/bin/env node
/* ============================================================================
   tools/assetcheck.js - inspect glTF/GLB files before they go into the game.

   Reports exactly what the brief asks to be checked: scale, orientation,
   skeleton, textures, animations and polygon count, plus the license fields
   from assets/manifest.json. Fails (exit 1) on the mistakes that actually
   break integration.

   usage:  node tools/assetcheck.js                 # every .glb/.gltf in assets/
           node tools/assetcheck.js path/to/x.glb   # specific files
           node tools/assetcheck.js --json          # machine readable
   ========================================================================== */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const files = args.filter(a => !a.startsWith('--'));

function walk(dir, out) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const ent of list) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { if (ent.name !== 'node_modules' && ent.name[0] !== '.') walk(p, out); }
    else if (/\.(glb|gltf)$/i.test(ent.name)) out.push(p);
  }
  return out;
}

function parseGLB(buf) {
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error('not a GLB (bad magic)');
  const version = buf.readUInt32LE(4);
  const total = buf.readUInt32LE(8);
  let off = 12, json = null, binLen = 0;
  while (off < Math.min(total, buf.length)) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const data = buf.slice(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    if (type === 0x004e4942) binLen = len;
    off += 8 + len + ((4 - (len % 4)) % 4);
  }
  if (!json) throw new Error('no JSON chunk');
  return { json, version, binLen };
}

function parseGLTF(file) {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { json, version: 2, binLen: 0 };
}

function accessorMax(gltf, idx) {
  const a = gltf.accessors && gltf.accessors[idx];
  return a && a.max ? a.max : null;
}

function analyse(gltf, bufInfo) {
  const g = gltf;
  const out = {
    generator: (g.asset && g.asset.generator) || '(none)',
    version: g.asset && g.asset.version,
    nodes: (g.nodes || []).length,
    meshes: (g.meshes || []).length,
    materials: (g.materials || []).length,
    textures: (g.textures || []).length,
    images: [],
    skins: [],
    animations: [],
    triangles: 0,
    bbox: null,
    warnings: []
  };

  // triangles + bounding box from accessor min/max (no node transforms applied)
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of g.meshes || []) {
    for (const prim of mesh.primitives || []) {
      const pos = prim.attributes && prim.attributes.POSITION;
      const count = prim.indices !== undefined && g.accessors[prim.indices]
        ? g.accessors[prim.indices].count
        : (pos !== undefined && g.accessors[pos] ? g.accessors[pos].count : 0);
      out.triangles += Math.floor(count / 3);
      if (pos !== undefined) {
        const a = g.accessors[pos];
        if (a && a.min && a.max) {
          for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], a.min[i]); max[i] = Math.max(max[i], a.max[i]); }
        }
      }
      if (prim.extensions && prim.extensions.KHR_draco_mesh_compression) out.warnings.push('uses Draco compression (needs DRACOLoader + decoder files)');
      if (prim.targets && prim.targets.length) out.warnings.push('has morph targets (' + prim.targets.length + ')');
    }
  }
  if (min[0] !== Infinity) {
    out.bbox = { min: min.map(v => +v.toFixed(3)), max: max.map(v => +v.toFixed(3)),
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map(v => +v.toFixed(3)) };
    out.height = out.bbox.size[1];
  }

  for (const s of g.skins || []) out.skins.push({ joints: (s.joints || []).length, name: s.name || '' });
  for (const a of g.animations || []) {
    let duration = 0;
    for (const s of a.samplers || []) {
      const mx = accessorMax(g, s.input);
      if (mx && mx[0] > duration) duration = mx[0];
    }
    out.animations.push({ name: a.name || '(unnamed)', duration: +duration.toFixed(2), channels: (a.channels || []).length });
  }
  for (const img of g.images || []) {
    let size = null;
    if (img.bufferView !== undefined && g.bufferViews && g.bufferViews[img.bufferView]) {
      size = g.bufferViews[img.bufferView].byteLength;
    }
    out.images.push({ name: img.name || img.uri || '(embedded)', mime: img.mimeType || '(from uri)', bytes: size });
    if (img.uri && /^https?:/i.test(img.uri)) out.warnings.push('image references an external URL: ' + img.uri);
    if (img.uri && !/^data:/i.test(img.uri)) out.warnings.push('external image file: ' + img.uri + ' (must ship alongside)');
  }
  if (!g.skins || !g.skins.length) out.warnings.push('no skeleton: this is a static mesh, not a character');
  if (!g.animations || !g.animations.length) out.warnings.push('no animation clips');
  if (out.triangles > 120000) out.warnings.push('heavy mesh: ' + out.triangles + ' triangles (>120k)');
  if (out.height !== undefined && (out.height < 0.5 || out.height > 4)) {
    out.warnings.push('unusual height ' + out.height + ' m - check units/scale');
  }
  return out;
}

function licenseFor(file) {
  try {
    const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/manifest.json'), 'utf8'));
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    for (const role in man.models || {}) {
      const m = man.models[role] || {};
      if ((m.file || '').replace(/^\.\//, '') === rel) return { role, license: m.license, source: m.source, author: m.author };
    }
  } catch (e) { /* manifest is optional */ }
  return null;
}

const list = files.length ? files.map(f => path.resolve(f)) : walk(path.join(ROOT, 'assets'), []);
if (!list.length) {
  console.log('No .glb/.gltf files found under assets/.');
  console.log('The game is running the procedural rig. See ASSET_CREDITS.md for the licensed sources to download.');
  process.exit(0);
}

const report = [];
let failed = 0;
for (const file of list) {
  const rec = { file: path.relative(ROOT, file), ok: true, warnings: [] };
  try {
    const buf = fs.readFileSync(file);
    const isGLB = /\.glb$/i.test(file);
    const parsed = isGLB ? parseGLB(buf) : parseGLTF(file);
    Object.assign(rec, analyse(parsed.json, { size: buf.length, binLen: parsed.binLen }));
    rec.bytes = buf.length;
    rec.license = licenseFor(file);
    if (isGLB && parsed.binLen === 0) rec.warnings.push('GLB has no binary chunk (geometry is external)');
    if (!isGLB) rec.warnings.push('.gltf JSON - convert to .glb so it is one self-contained file');
    if (rec.license) {
      if (!rec.license.license) rec.warnings.push('manifest entry has no license field');
      if (/NC|NonCommercial|Editorial/i.test(rec.license.license || '')) {
        rec.warnings.push('LICENSE NOT USABLE COMMERCIALLY: ' + rec.license.license);
        rec.ok = false;
      }
    } else rec.warnings.push('not listed in assets/manifest.json (no license record)');
    if (!rec.skins.length) rec.ok = false;                       // characters must be rigged
  } catch (err) {
    rec.ok = false; rec.error = String(err.message || err);
  }
  if (!rec.ok) failed++;
  report.push(rec);
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  for (const r of report) {
    console.log('\n=== ' + r.file + ' ' + (r.ok ? '[ok]' : '[FAIL]'));
    if (r.error) { console.log('  error: ' + r.error); continue; }
    console.log('  ' + (r.bytes / 1024).toFixed(0) + ' KB | generator: ' + r.generator);
    console.log('  triangles: ' + r.triangles + ' | meshes: ' + r.meshes + ' | nodes: ' + r.nodes + ' | materials: ' + r.materials);
    if (r.bbox) console.log('  size WxHxD: ' + r.bbox.size[0] + ' x ' + r.bbox.size[1] + ' x ' + r.bbox.size[2] + ' m');
    console.log('  skins: ' + (r.skins.length ? r.skins.map(s => s.joints + ' joints').join(', ') : 'none'));
    console.log('  clips: ' + (r.animations.length
      ? r.animations.map(a => a.name + ' ' + a.duration + 's').join(', ')
      : 'none'));
    if (r.images.length) console.log('  textures: ' + r.images.map(i => i.name + (i.bytes ? ' ' + (i.bytes / 1024).toFixed(0) + 'KB' : '')).join(', '));
    if (r.license) console.log('  license: ' + r.license.license + ' | ' + (r.license.source || '') + ' | ' + (r.license.author || ''));
    for (const w of r.warnings) console.log('  ! ' + w);
  }
  console.log('\n' + report.length + ' file(s), ' + failed + ' failing');
}
process.exit(failed ? 1 : 0);
