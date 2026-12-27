# Licenses

License texts and notices for everything in this repository, and the canonical pointer for
each license that governs a downloadable asset (the full legal text is always fetched from the
license steward rather than retyped here).

## Shipped in this repository

| File | Covers | License |
|---|---|---|
| `three.js-MIT.txt` | `three.min.js`, `vendor/GLTFLoader.js`, `vendor/DRACOLoader.js`, `vendor/SkeletonUtils.js` | MIT — three.js authors (r128) |
| `rapier-Apache-2.0.txt` | `vendor/rapier.min.js` (@dimforge/rapier3d-compat 0.21.0) | Apache-2.0 — Dimforge |
| `CesiumMan-CC-BY-4.0.txt` | `tools/fixtures/CesiumMan.glb` — **test fixture only**, never rendered in the game | CC BY 4.0 — © 2017 Cesium |

Everything else the game draws (world, characters, katana, weather, particles) is original
procedural geometry generated in `game.js` and carries no third-party rights.

## Canonical license URLs for asset packs you download

| License | Commercial use | Attribution | Text |
|---|---|---|---|
| CC0 1.0 Universal | yes | no (but record the author anyway) | https://creativecommons.org/publicdomain/zero/1.0/legalcode |
| CC BY 4.0 | yes | yes, in a credits screen or file | https://creativecommons.org/licenses/by/4.0/legalcode |
| CC BY-SA 4.0 | yes | yes, and derivatives must stay share-alike | https://creativecommons.org/licenses/by-sa/4.0/legalcode |
| CC BY-NC 4.0 | **no** — excluded by this project | — | https://creativecommons.org/licenses/by-nc/4.0/legalcode |
| MIT | yes | yes (copyright line) | https://opensource.org/licenses/MIT |
| Apache 2.0 | yes | yes + NOTICE file | https://www.apache.org/licenses/LICENSE-2.0 |

When you add a pack, save its original license file into this folder unchanged (keep the
filename it shipped with) and add a row to `ASSET_CREDITS.md`.
