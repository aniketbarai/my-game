# ⚔️ BLADE DUEL — Sword Fight Browser Game

A 2D sword-fighting game that runs entirely in the browser. Duel an AI samurai (Ronin / Shogun),
block, parry, dash-strike and win best-of-3 rounds. No build step, no assets — pure HTML/CSS/JS + Canvas.

## Play locally

```bash
# any static server works, e.g.
python3 -m http.server 8000
# open http://localhost:8000
```

Or just open `index.html` in a browser.

## Controls

| Action | Keys |
|---|---|
| Move | `A` / `D` or `←` / `→` |
| Jump | `W` / `↑` |
| Attack | `J` |
| Block | hold `K` (tap just before impact to **parry**) |
| Dash Strike | `L` |
| Pause | `P` |

Mobile: on-screen buttons appear automatically.

## Deploy to Vercel (free)

**Option A — drag & drop (fastest):**
1. Go to [vercel.com](https://vercel.com) → sign in
2. **Add New → Project** → drag this folder (or import the GitHub repo)
3. Framework preset: **Other** → Deploy. Done — you get a live URL like `my-game.vercel.app`

**Option B — Vercel CLI:**
```bash
npm i -g vercel
vercel        # first time: link the project
vercel --prod # deploy to production
```

**Option C — GitHub import:**
Push this repo to GitHub, then in Vercel choose **Import Git Repository** → select it → Deploy.
Every `git push` will auto-deploy a new version.

> No build command or output directory needed — it's a static site (`vercel.json` is included).

## Features

- Player vs AI with 3 difficulties (Easy / Normal / Hard)
- Block, parry (staggers attacker), dash strike, stamina system, combos
- Best-of-3 rounds, 60s timer, KO slow-mo, screen shake, hit-stop, particles
- Synthesized sound effects (WebAudio, no audio files)
- Career wins/losses saved in `localStorage`
- Responsive + touch controls for mobile

## Files

```
index.html   — UI, HUD, menus
style.css    — neon dojo styling
game.js      — game engine (fighters, AI, combat, rendering, sound)
vercel.json  — Vercel config (headers + caching)
```
