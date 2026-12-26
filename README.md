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

## Controls

| Action | Keys |
|---|---|
| Move | `A` / `D` or `←` / `→` |
| Jump | `W` / `↑` |
| Attack | `J` |
| Block | hold `K` (tap just before impact to **parry**) |
| Dash Strike | `L` |
| Pause | `P` or the ⏸ button (top right) |

Mobile: on-screen buttons appear automatically.

## Features

- **Real 3D** — procedural samurai rigs (armor plates, hakama, topknot, katana) with PBR materials,
  directional sun + soft shadows, fog, torii gate, bamboo, stone lanterns, mountains, sunset sky
- **Blood system** — spray bursts on every clean hit, blood trail on the blade during swings,
  persistent ground splatter & pools that stain the arena, growing wound decals on fighters,
  blood drips when wounded, KO blood bursts, and a red screen vignette as your HP drops
- **Blood toggle** — 🩸 button (top right) turns gore on/off
- Player vs AI with 3 difficulties (Easy / Normal / Hard)
- Block, parry (staggers attacker), dash strike, stamina system, combos
- Best-of-3 rounds, 60s timer, KO slow-mo, screen shake, hit-stop
- Synthesized sound effects (WebAudio, no audio files)
- Career wins/losses saved in `localStorage`
- Responsive + touch controls for mobile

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
game.js        — 3D engine (world, fighters, AI, combat, blood, sound)
three.min.js   — Three.js r128 (vendored, MIT license)
vercel.json    — Vercel config (headers + caching)
```
