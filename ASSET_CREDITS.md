# ASSET_CREDITS

Every asset that is used by, or required from, The Last War — with source, author, license,
commercial-use status and attribution requirement.

## Status summary (read this first)

| Fact | Value |
|---|---|
| Commercial character/weapon/environment assets bundled in this repo | **none** |
| What the game renders today | 100% original procedural geometry in `game.js` |
| Third-party files shipped | `three.min.js` + 3 loader scripts (MIT), 1 test fixture (CC BY 4.0, not rendered) |
| Asset pack slots ready to receive files | `assets/manifest.json` (characters, weapon, environment) |
| Downloads performed by the build | **none** — nothing is fetched at build or runtime except the optional local manifest |

**Why nothing is bundled:** the sandbox this repo was prepared in has outbound access to
`registry.npmjs.org`, `github.com` and `api.github.com` only. Poly Haven, ambientCG, Mixamo,
Kenney and Quaternius are all unreachable from it (`HTTP 000`), so no asset could be downloaded,
license-checked and committed honestly. Rather than ship a low-quality stand-in or invent an asset,
this repo ships the **pipeline** (loader, retargeting, clip mapping, validator, fallbacks) and this
verified download list.

## Shipped files

| Asset name | Source URL | Author | License | Commercial use allowed | Attribution required |
|---|---|---|---|---|---|
| three.js r128 (`three.min.js`) | https://registry.npmjs.org/three/-/three-0.128.0.tgz | three.js authors | MIT | Yes | Yes — copyright notice, kept in `licenses/three.js-MIT.txt` |
| GLTFLoader.js / DRACOLoader.js / SkeletonUtils.js (`vendor/`) | same npm tarball, `examples/js/…` | three.js authors | MIT | Yes | Yes — as above |
| CesiumMan.glb (`tools/fixtures/`, test fixture only) | https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMan | © 2017 Cesium | CC BY 4.0 | Yes | Yes — `licenses/CesiumMan-CC-BY-4.0.txt`; **not rendered in the game** |
| World, characters, katana, cloth, weather, particles | written in this repo (`game.js`) | original work | No third-party rights | Yes | No |
| **Game logo / crest (`assets/branding/*`)** | supplied by the project owner | project owner | **All rights reserved** (not CC, not public domain) | Yes — by the owner only | n/a |
| Game name "The Last War" and wordmark | project owner | project owner | **All rights reserved** | Yes — by the owner only | n/a |

### Brand assets are not open-licensed

The crest, icons and the name "The Last War" belong to the project owner. They are committed here so the
game can ship them, and they are explicitly **excluded** from any CC0/CC-BY claim made elsewhere in this file.

## Assets to download (required slots, not yet installed)

For each slot: what to fetch, the approved source, the format the pipeline expects, and the
license to prefer. Deep links are **deliberately not invented** — the source sites were
unreachable from the build sandbox, so open the source, confirm the license line on the asset page,
and record the final URL here when you download.

| Slot | Asset needed | Source (approved) | Format | Preferred license | Commercial use | Attribution |
|---|---|---|---|---|---|---|
| `rigs.player` | Rigged samurai warrior, ~1.75–1.85 m, humanoid | Mixamo character library (search "samurai", "Yakuza", "Ronin") — https://www.mixamo.com/#/?page=1&type=Character · or Quaternius humanoid packs — https://quaternius.com/ | GLB with skin + clips, or FBX → Blender → GLB | Mixamo royalty-free terms · CC0 | Yes (Mixamo: within a project, not as a redistributed rig pack) | Mixamo: not required but record the character; CC0: no |
| `rigs.enemy` | Ronin / bandit enemy, same skeleton style | As above | GLB | As above | Yes | As above |
| `models.katana` | Katana + saya, real-world scale (~1.0 m blade, 0.72 m cutting edge) | Poly Haven props — https://polyhaven.com/models (filter *props/weapons*) · Quaternius — https://quaternius.com/ · Kenney — https://kenney.nl/assets | GLB, PBR metal maps | CC0 | Yes | No (CC0), but record author |
| `anim.*` | Idle, walk, run, draw, light/heavy/combo attacks, block, parry, dodge, hit, stagger, death, victory | Mixamo animation library — https://www.mixamo.com/#/ (search "sword", "slash", "blocking", "dodge", "death") | FBX → Blender → one GLB per character | Mixamo royalty-free · CC0 (Quaternius / Kenney "Animations" packs) | Yes | Mixamo: no; CC0: no |
| `env.temple` | Japanese temple / dojo building | Quaternius — https://quaternius.com/ · Kenney — https://kenney.nl/assets · Poly Haven models | GLB, modular | CC0 | Yes | No |
| `env.bamboo` | Bamboo grove | Poly Haven models · Quaternius "Nature" packs | GLB | CC0 | Yes | No |
| `env.blossom` | Cherry-blossom trees | Quaternius · Poly Haven | GLB | CC0 | Yes | No |
| `env.rocks` | Rocks, stone path, gravel | Poly Haven models · ambientCG (https://ambientcg.com/) | GLB / PBR material sets | CC0 | Yes | No |
| `env.props` | Lanterns, torii, fences, barrels, tatami | Poly Haven · Kenney · Quaternius | GLB | CC0 | Yes | No |
| `mat.*` | Stone, wood, metal, dirt, grass, moss, cloth PBR sets | ambientCG — https://ambientcg.com/ · Poly Haven textures — https://polyhaven.com/textures | 2K PNG/JPG albedo+normal+roughness (+AO), or `KHR_materials_*` in GLB | CC0 | Yes | No |
| `hdri.*` | Overcast sky HDRI for IBL | Poly Haven HDRIs — https://polyhaven.com/hdris · ambientCG HDRIs | `.hdr` / `.exr`, 1–2K for web | CC0 | Yes | No |
| `sfx.*` | Sword swing, metal clash, footsteps, wind, rain, ambience | Freesound **CC0-filtered only** — https://freesound.org/browse/tags/?f=license:%22Creative+Commons+0%22 · Kenney "Audio" packs — https://kenney.nl/assets | OGG/MP3, mono for spatial | CC0 | Yes | No (CC0); Freesound CC-BY items require credit |

### Excluded by policy

- Anything tagged **NonCommercial (NC)**, **Editorial use only**, or "personal use".
- Sketchfab downloads without an explicit CC0/CC-BY license line.
- Mixamo *rig packs* re-exported as a library — Mixamo permits use inside a project, not
  redistribution of its characters/animations as an asset pack.
- Assets whose licence is unclear, or that carry a trademarked character/logo (e.g. branded
  samurai from a film or game).

## Attribution requirements in the shipped game

If you add CC BY material, credit it in-game (Settings → Credits / the end screen) as:
`"<asset name>" by <author>, licensed CC BY 4.0, source: <url>`.
CC0 material needs no credit, but the row must still exist here so the provenance is auditable.

## Recording a download

1. Download from the approved source, keep the original filename.
2. Save its licence file into `licenses/` unchanged.
3. Add a row to *Shipped files* above with source URL, author, licence and attribution.
4. Add the model to `assets/manifest.json` (with `license`, `source`, `author` fields — the validator
   refuses entries licensed NC/Editorial and warns when the fields are missing).
5. Run `node tools/assetcheck.js` — it prints scale, skeleton, clips, triangle counts, texture sizes
   and fails on a non-commercial or unlisted asset.
