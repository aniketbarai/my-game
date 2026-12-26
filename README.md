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
| Attack | `J` |
| Block | hold `K` (tap just before impact to **parry**) |
| Dash Strike | `L` |
| Pause | `P`, `Esc` or the ⏸ button (top right) |
| Exit to home | the ✕ button (top right) or Pause → Exit — asks for confirmation first |

Mobile: on-screen buttons appear automatically.

## Features

- **Realistic human fighters** — 1.87 m tall, real human proportions with smooth lathed anatomy,
  a modelled face (eyes, brow, nose, mouth, ears), topknot, hands with fingers and a full kimono,
  sash and wide trousers. Cloth, skin and steel use physically-based materials with soft shadows
- **Full-body sword animation** — a coil-and-cut motion driven from the hips and spine: the blade
  is raised over the shoulder, the hips fire first, then the torso twists and the arms whip through
  with a visible cutting arc. The other hand grips the hilt through real two-bone IK, so both hands
  stay on the sword
- **Physical feel** — acceleration lean, landing crouch with dust, knockback with friction, hakama
  that swings with movement, head tracking the opponent, KO falls with rotation
- **Blood system** — spray bursts on every clean hit, blood trail on the blade during swings,
  persistent ground splatter that stains the arena, growing wound decals, drips when wounded,
  KO blood bursts, and a red screen vignette as your HP drops
- **Blood toggle** — 🩸 button (top right) turns gore on/off
- **Cinematic camera** — eye-level 44° lens, auto-fits both fighters at any aspect ratio
- **Japanese-style environment** — Mt. Fuji with a snow cap, five-storey pagoda, castle keep,
  torii gate, cherry trees dropping petals, bamboo grove, stone lanterns with warm light,
  cloth banners with a family crest, stone path, raked-gravel ground, hazy hills, sunset sky
- Player vs AI with 3 difficulties (Easy / Normal / Hard)
- Block, parry (staggers attacker), dash thrust, stamina system, combos
- Best-of-3 rounds, 60 s timer, KO slow-mo, screen shake, hit-stop
- Synthesized sound effects (WebAudio, no audio files)
- Career wins/losses saved locally
- Responsive layout + touch controls; camera auto-fits on any screen shape
- Home screen with a cinematic camera; press Enter to start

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
