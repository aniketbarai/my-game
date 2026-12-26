# ⚔️ BLADE DUEL 3D — Realistic Sword Fighting Browser Game

A **3D** sword-fighting game that runs entirely in the browser (Three.js, vendored locally — no CDN needed).
Duel an AI samurai (Ronin / Shogun) in a sunset dojo with realistic lighting, shadows and **blood effects**.
No build step, no asset files — everything is procedural.

## Play locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Or just open `index.html` in a browser (WebGL required — Chrome/Edge/Firefox/Safari).

## Flow

1. **Home page** — sunset dojo behind the title card, pick Easy / Normal / Hard.
2. Press **START THE DUEL** (or `Enter`) — the camera swings into the arena, "ROUND 1 … FIGHT!".
3. Win **2 rounds** to take the match. From the result screen: rematch, or back to home.

## Controls

| Action | Keys |
|---|---|
| Move | `A` / `D` or `←` / `→` |
| Jump | `W` / `↑` |
| Light chain | `J` — three different cuts, press again during a swing to chain |
| Heavy slash | `U` — slow, breaks guards |
| Overhead cut | `W` + `J` — beats a low guard |
| Low sweep | `S` + `J` — beats a high guard |
| Block | hold `K` — tap it just before impact for a **perfect parry** → free counter |
| Low guard | `S` + `K` — stops sweeps, loses to overheads |
| Dash strike | `L` |
| Dodge | `S` + `L` — backstep with brief invulnerability |
| Pause / settings | `P`, `Esc`, ⏸ or ⚙ (top right) |
| Exit to home | ✕ (top right) or Pause → Exit — asks first |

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
- Film grade overlay and animated grain on top of the 3D layer.
- **Three arenas** — Sunset Dojo, Bamboo Grove (daylight), Moonlit Castle (night).
- **Quality presets** (Low / Medium / High) change pixel ratio, shadow-map resolution,
  particle density and ember count; effects are also thinned automatically on low.
- Camera: damped follow, push-in while blades are moving, KO slow-motion orbit finisher,
  shake on heavy impacts (switchable off).

## Sound

All synthesised at runtime with WebAudio — no audio files, nothing to license: per-move
sword swings, steel clashes, parry ring, guard break, blood hits, footsteps, armour rustle,
landings, wind ambience with a slow LFO, a sparse taiko + koto bed, and victory/defeat
stingers. Master / music / effects volumes are adjustable and persisted.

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

## Development tools

```bash
node tools/smoke.js   # 70 automated checks: combat, AI, camera, UI, arenas, quality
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

## Files

```
index.html     — UI, HUD, menus
style.css      — styling + blood vignette
game.js        — 3D engine (world, human rig, animation, AI, combat, blood, sound)
tools/smoke.js — Node smoke test (runs the real game code headlessly)
three.min.js   — Three.js r128 (vendored, MIT license)
vercel.json    — Vercel config (headers + caching)
```
