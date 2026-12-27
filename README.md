# ⚔️ THE LAST WAR — Realistic Samurai Combat in the Browser

A **3D** sword-fighting game that runs entirely in the browser (Three.js, vendored locally — no CDN needed).
Duel an AI samurai (Ronin / Shogun) in a sunset dojo with realistic lighting, shadows and **blood effects**.
No build step, no asset files — everything is procedural.

## Play locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Or just open `index.html` in a browser (WebGL required — Chrome/Edge/Firefox/Safari).

## Desktop only

A katana duel needs a keyboard and a mouse, so phones and tablets are **not** supported: they get a card with the
crest, the title and the developer credit instead of the arena, and the render loop does no work while it is up.
Append `?gate=1` to the URL on a desktop to preview that card.

## Flow

1. **Home page** — sunset dojo behind the title card, pick Easy / Normal / Hard.
2. Press **FIGHT** (or `Enter`) — the camera swings into the arena, "ROUND 1 … FIGHT!". There is a
   how-to-play card in the bottom-right corner while you decide.
3. Win **2 rounds** to take the match. From the result screen: rematch, or back to home.

## Beginner tutorial

**Beginner tutorial** on the home screen teaches move, attack, block, parry and heavy attack on the practice dummy.

## Controls

Pick **Simple** (default) or **Classic** under Settings → Controls. The pause menu lists the active keys.

| Action | Simple | Classic |
|---|---|---|
| Move / jump / crouch | `A` `D` / `W` / `S` | same |
| Attack | left click or `J` | `J`, `F` or left click |
| Heavy attack | `Shift` + click or `U` | `U` |
| Overhead / low sweep | `W` + `J` / `S` + `J` | same |
| Block, tap to parry | right click or `K` | same |
| Dodge / dash | `Space` / double-tap `A` `D` | same |
| Sprint | keep holding a direction | `Shift` |
| Kick | `F` (pommel up close) | `E` |
| Pommel / feint | – | `R` / `C` |
| Throw kunai | `E` or `T` | `T` |
| Slow motion / pause | `Q` / `P` | same |

Mobile: on-screen buttons appear automatically (attack / heavy / block / dash plus movement).

## Combat system

Every move is wind-up → cut → recovery, and **the katana is the hitbox**: each frame the
blade's own segment (hilt → tip) and the arc it swept since the last frame are tested
against the opponent's body capsule, so reach comes from the animation, not a constant.
Measured in the harness (`node tools/probe.js`):

| Move | Connects | Whiffs |
|---|---|---|
| Light cut | 0.9 – 1.3 m | beyond 1.5 m |
| Heavy slash | 0.9 – 1.5 m | beyond 1.8 m |
| Overhead / sweep | 0.9 – 1.1 m | beyond 1.3 m |
| Dash thrust | 0.9 – 1.3 m | beyond 1.5 m |

- **High / low guards** — an overhead beats a low guard, a sweep beats a high guard, mid cuts
  are stopped by both. Choosing the wrong guard means eating the hit.
- **Perfect parry** — block within 180 ms of impact: the attacker staggers and you get a
  1.1 s counter window at 1.6× damage.
- **Guard break** — a heavy on a drained guard knocks the arms open for a free hit.
- **Stamina** — every attack, dash and dodge costs; run dry and you are exhausted and open.
- **Hit reactions** — flinch, stagger, knockback, blood, weapon trail, impact flash, hitstop.
- **Input buffering** — a press during recovery fires the moment you can act (0.26 s window).

## Combat AI

The ronin is not a random-number generator. It runs a reaction-delayed policy:

- reads the **height** of your last cut and adapts the stance it holds to your habits,
- blocks, parries or dodges each swing — with a difficulty-dependent chance of misreading it,
- **punishes** whiffs, recovery frames and drained stamina (hard lands counters on 28 of 34
  attacks, easy on 3 of 15 in the balance harness),
- holds spacing instead of charging, and stops attacking while a threat is unanswered,
- Easy / Normal / Hard scale reaction time, defence mix, punish rate and mistake rate.

Verified with `node tools/sim.js` (5 simulated duels per difficulty, scripted opponent).

## Graphics

- Filmic **ACES tone mapping**, sRGB output, PCF soft shadows, exponential-fog haze.
- Physically-based materials: lacquered torii, weathered stone, steel with metalness + a
  bright cutting edge, cloth weave, wood grain — all procedural, generated at load.
- Sun + hemisphere + rim + bounce + lantern point light, sakura petals, floating embers,
  drifting dust, contact shadows under the fighters.
- **Painted sky dome** — each arena gets its own 1024x512 equirect sky: a sunset band placed
  above the dome horizon (where it is actually visible), a directional glow under the sun,
  backlit cloud streaks, and at night a star field, a milky way and a moon.
- **Layered distance** — four fogged ridgelines receding into the valley, a valley floor under
  the dojo, soft painted cloud sheets drifting in two depth layers, and low sheets of mist
  gliding behind the treeline. Lamps carry additive bloom cards.
- **Two-sided crowd** — thirty spectators in three stepped rows behind a rope barrier, with
  robes, obi, kasa hats, paper fans (about a third of them), a child in each front row, and a
  lantern on a pole over each stand. Shared materials, no shadow casting, and the stands sway,
  bounce and fan-wave according to who is winning.
- Film grade overlay and animated grain on top of the 3D layer.
- **Three lighting moods** — Sunset, Day and Night (picked as *Arena* on the home screen).
- **Quality presets** (Low / Medium / High) change pixel ratio, shadow-map resolution,
  particle density and ember count; effects are also thinned automatically on low.
- Camera: damped follow, push-in while blades are moving, KO slow-motion orbit finisher,
  shake on heavy impacts (switchable off).

## Sound

All synthesised at runtime with WebAudio, with no audio files to license. Sword swings that rise and fall, steel
clashes and parry rings, body hits, footsteps by surface, sheathing, a crowd that claps and roars, birds by day,
crickets at night, wind and rain. A repeating taiko and koto melody speeds up when either fighter is below 35 HP.
Effects share a light courtyard echo, and everything runs through a compressor. Volumes are adjustable and saved.

## Features

- **Realistic human fighters** — 1.87 m tall, real human proportions with smooth lathed anatomy,
  a modelled face (eyes, brow, nose, mouth, ears), topknot, hands with fingers and a full kimono,
  sash and wide trousers. Cloth, skin and steel use physically-based materials with soft shadows.
- **Real sword motion** — two-hand grip solved with 2-bone IK, per-move swing poses with a
  wrist channel so the blade points through the target, blood trail on the blade, ribbon trail.
- **Best-of-3 duel** with round score, 60 s rounds, KO finishes and a slow-motion finisher camera.
- **Training mode** — infinite timer, respawning dummy, perfect for learning the chains.
- **Settings** — graphics quality, arena, camera shake, three volume mixers (saved locally).
- **Career stats** — wins/losses plus per-match hits, parries, counters, guard breaks, best combo.
- **Mobile support** — touch buttons, responsive HUD, portrait and landscape framing.
- **No console errors, no external assets, no build step.** `node tools/smoke.js` runs 70
  checks against the real game code in a stubbed WebGL environment.

## Survival, final-blow replay and the Armoury

- **Survival** (*Mode* on the home screen): challengers never stop. Your wounds carry over, you recover
  30 HP after each win, and the opponent gets harder every third kill. The best run is saved.
- **Watch the final blow**: after a match ends in a knockout, the result card replays the recorded
  finishing cut in slow motion. `Space` changes the camera (shoulder, ground, overhead), `Esc` returns.
- **Armoury**: katanas, outfits and the Winter arena unlock through duel wins and survival runs.
  They change looks only, never damage or health. Progress is saved on this device.

## Development tools

```bash
node tools/smoke.js   # 283 automated checks: combat, AI, camera, UI, arenas, quality, atmosphere
node tools/sim.js     # AI balance: 5 scripted duels per difficulty
node tools/probe.js   # blade reach per move vs distance (the table above)
```

## Deploy to Vercel (free)

**Option A — GitHub import (recommended):**
1. Push this repo to GitHub
2. Go to [vercel.com](https://vercel.com) → **Add New → Project** → import the repo
3. Framework preset: **Other** → Deploy. Done — live URL like `my-game.vercel.app`

**Option B — drag & drop:** Vercel dashboard → Add New → Project → drag this folder in.

**Option C — Vercel CLI:**
```bash
npm i -g vercel
vercel        # first time: link the project
vercel --prod # deploy to production
```

> No build command or output directory needed — it's a static site (`vercel.json` included).
> `three.min.js` is vendored locally, so the game works even without CDN access.

## Latest fidelity pass (in progress)

Milestones are being landed one at a time, each with smoke coverage in `tools/`.

**Motion quality** — the walk cycle is driven by distance travelled, not wall clock time, so the
stance foot holds its ground position (measured slip: ~5% of stride, down from ~100%). Turns cost a
beat and lean into the new facing; there is an iaido draw and a victory pose; the eyes track the
opponent. Measured with `node tools/footprobe.js`.

**Sword physics** — the katana is the hitbox and it must really be travelling: `bladeContact()`
finds where the edge meets the body along a vertical sampling of the torso, `cutPower()` refuses to
cut below 2.4 m/s of tip speed and scales damage with speed, tip contact and body part (head cuts hit
harder and stagger longer, leg cuts stagger differently). The blade whips past the end of the cut
before settling. No hit is a button-triggered ray.

**Living weather** — a wind/gust model bends bamboo and leaves, an automatic weather cycle brings
rain with slanted streaks, splash particles, thunder, thickened fog, and a ground that darkens and
turns glossy with standing puddles. Settings → Weather (Auto / Clear / Rain) pins or frees it.

**Sky IBL** — a small equirect canvas painted from the arena palette is baked through PMREM into
`scene.environment`, so armour, lacquer and wet stone reflect the arena instead of a grey void.

**Atmosphere** — the dome is UV-mapped with the horizon at the middle of the canvas, so every
gradient stop that matters has to live in the top half; the old sky put its warm bands below the
horizon, under the ground plane, which is why sunset read as flat purple overhead. The horizon
glow is now directional (painted as 256 vertical strips, brightest under the sun or moon) rather
than one stripe wrapped round the whole dome, and one pass of noise over the canvas kills 8-bit
banding. The far distance is four silhouette ridgelines left to the fog instead of eight grey
domes, so the haze does the aerial perspective. Nothing here touches gameplay: the arena is pure
scenery, and the fighters, physics and combat code are untouched.

## Rapier debris and depth of field

- Splintered barrels are rigid bodies simulated by Rapier (`vendor/rapier.min.js`, Apache-2.0). Blade hit
  detection and fighter movement are unchanged. Check with `node tools/rapier.js`.
- Scenery behind the fighters is softly blurred on Medium and High quality (WebGL2 only).

## Branding

| File | Use |
|---|---|
| `assets/branding/logo.png` | master artwork (1024², transparent) |
| `assets/branding/hero-logo.png` | home-screen crest, soft radial fade baked in |
| `assets/branding/icon-512.png`, `icon-192.png` | install icons (web manifest) |
| `assets/branding/apple-touch-icon.png` | iOS home screen |
| `assets/branding/favicon.ico`, `favicon-32.png`, `favicon-16.png` | browser tab |

Title, description, `og:`/Twitter cards, theme colour and the web manifest all read
"The Last War". The mark is original artwork supplied by the project owner — see
`ASSET_CREDITS.md`; it is not CC-licensed and must not be reused outside this game.

## Round flow, HUD and controls (latest pass)

- **Clean round transitions.** `Fighter.resetRigPose()` writes the neutral guard straight into the
  skeleton (blend factor 1, not a lerp) and clears the trail, arc, wound decal and fall rotation, so a
  fighter killed mid-swing comes back in a proper guard instead of holding the corpse pose. The scene
  object count is asserted constant across rounds.
- **Iaido round intro.** Both fighters draw the katana on the "ROUND N" beat and the winner salutes with
  the victory pose when the round ends — the draw/victory animations that already existed are now wired.
- **Health as numbers.** HUD shows HP 100 → 0 per fighter, colour-coded (white → amber at 50% → red at
  25%) and punched on every hit.
- **Focus (`Q`).** The world drops to 42% speed for 2.4 s; costs 28 stamina, 11 s cooldown, with its own
  HUD meter. It cooperates with the finishing-blow slow motion instead of fighting it for `timeScale`.
- **Floating damage numbers** at the contact point (gold for head cuts, blue for chip damage through a
  guard) and **combo ranks** (C/B/A/S) on the combo banner.
- **Easier controls.** Left click cuts, hold right click guards, middle click jumps; double-tap `A`/`D`
  lunges that way, `Space` dodges, and the attack input buffer is 0.32 s.
- **Menu fix.** Difficulty, arena and mode buttons all looked like `.diff-btn`; picking a mode or arena
  cleared the difficulty selection and left `Game.diff` undefined. Each group is now scoped to its own
  container, the selection logic is a testable `pickDifficulty()` / `pickMode()` pair, and `startMatch()`
  can no longer build an AI from a missing preset.
- **Look.** Soft contact shadows under both fighters (they no longer float), tiled + anisotropic ground
  texture (a 1024px map stretched over 80 m read as mush), 90 sakura petals, and a blade that judders
  when a blow lands on the guard.

## External asset pipeline (glTF / GLB)

The game ships on its **procedural rig** and always runs; real assets are optional drop-ins.

```
assets/manifest.json   # declares models + which rigs they fill; empty by default
assets/README.md       # what a character/weapon must provide, budgets
ASSET_CREDITS.md       # source | author | license | commercial use | attribution for everything
licenses/              # license texts (three.js MIT, CC BY 4.0 notice, canonical URLs)
vendor/                # GLTFLoader / DRACOLoader / SkeletonUtils from three r128 (MIT)
tools/assetcheck.js    # validator: scale, skeleton, clips, tris, textures, license fields
tools/fixtures/        # one CC BY 4.0 skinned GLB used only to test the loader path
```

`bootAssets()` loads the manifest, normalises each character to 1.78 m with its feet on y = 0,
rotates it to the game's facing, builds an `AnimationMixer`, matches clip names loosely
(`WalkForward` → `walk`, `SwordSlash2` → `light2`) and hands the rig to the fighter — the physics
body, hitboxes and blade sweep stay in game code. Missing clips and missing models are reported in
Settings → **Asset pack** and by `node tools/assetcheck.js`, never silently faked.

Run `node tools/assetcheck.js` before adding anything: it refuses non-commercial licences and
unlisted files, and prints height, joints, clip list, triangle count and texture sizes.

> **Engine note.** The brief for this pass named Babylon.js as the renderer. The running game is
> three.js r128 with 106 headless checks and a live deployment; swapping engines is a rewrite of the
> renderer, not a dependency change, so it is staged separately rather than done in place. The asset
> pipeline above is engine-agnostic (glTF + PBR + clip names), so it carries over unchanged.

## Files

```
index.html     — UI, HUD, menus
style.css      — styling + blood vignette
game.js        — 3D engine (world, human rig, animation, AI, combat, blood, sound)
tools/smoke.js — Node smoke test (runs the real game code headlessly)
tools/sim.js   — AI vs AI damage/punish balance runs
tools/probe.js — blade reach per attack
tools/footprobe.js — planted-foot slip measurement
tools/assetcheck.js — glTF/GLB validator (scale, skeleton, clips, license)
assets/        — drop-in folder for licensed models (empty by default)
vendor/        — glTF loaders from three r128 (MIT)
three.min.js   — Three.js r128 (vendored, MIT license)
vercel.json    — Vercel config (headers + caching)
```
