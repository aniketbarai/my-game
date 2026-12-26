# Asset drop-in folder

Nothing in this folder is downloaded by the build. The game runs on its procedural rig
until a licensed pack is added here, and it never fails when the folder is empty.

## How the swap works

1. Put files in `assets/` (GLB strongly preferred — one self-contained binary).
2. List each one in `manifest.json` under `models`, then point `rigs.player` / `rigs.enemy`
   at the role names you used.
3. Reload. `bootAssets()` in `game.js` loads them with `GLTFLoader`, normalises the height to
   1.78 m, drops the feet onto y = 0, and hands the character to the fighter. Physics, hitboxes
   and the blade sweep stay in game code — only the visuals and the pose source change.
4. Settings → **Asset pack** reports what was actually loaded (or that it is running procedural).

## What a character must provide

- One skinned humanoid, **T-pose or A-pose**, floor at y = 0, facing +Z (`yaw: -1.5707963`
  rotates it to the game's +X facing; override per model if it differs).
- Bone names are matched loosely, so Mixamo (`mixamorig:RightHand`), Rigify, Blender and
  Unreal-style names all resolve. The right hand bone is what carries the katana.
- Clip names are matched loosely too (case and punctuation ignored). Recognised states:
  `idle, walk, run, jump, draw, block, dodge, hit, stagger, ko/death, victory,
  attack/light1/light2/light3/heavy/overhead/low/dash`.
  Anything missing is listed by `tools/assetcheck.js` so you know what to add.

## Weapon

If the character GLB already has the katana skinned to the right hand, nothing else is needed.
A separate weapon model uses the `weapon` block: `slot` names the hand bone, `bladeLength` sets
the tip used for collision and the trail.

## Budgets (target 60 FPS desktop)

| Item | Target |
|---|---|
| Character triangles | 25k–80k |
| Texture size | 2048² max per material (1024² for mobile) |
| Rigid prop triangles | < 15k |
| Animation clips | one GLB per character is enough |
| Total pack size | < 40 MB, lazy-loaded |

Run `node tools/assetcheck.js` on anything before it goes in — it reports scale, skeleton,
clips, triangle counts, texture sizes and license fields, and fails on the usual mistakes.
