# NOONTIDE

Open-world mythic exploration with a daylight-dread twist and an ARG mystery layer. Three.js + Vite.

## Run
```
npm install        # also copies the KTX2 transcoder to public/basis
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm run assets:validate   # checks assets/manifest.json
```
Controls: click to capture mouse; WASD move, Shift run, Space jump, V toggle first/third person, hold ` (backtick) to fast-forward time. Full map in `docs/TECH.md` section 7.

## Play NOONTIDE (current playable build)
```
npm install
./play.sh demo     # or: npm run dev, then open http://localhost:5173/demo.html
```
From the title screen choose New game (or Continue). Day 1 is the guided story and ends at dusk; "Stay the night", go back to camp and sleep in the tent to start the free days: survey the eight landmarks, find the ten hidden caches, live through each noon until dusk. Progress saves in the browser at every checkpoint and on sleeping.

| Key | Action |
|---|---|
| W A S D | Walk |
| Shift | Sprint |
| C | Crouch |
| Space | Jump |
| Left click | Fire |
| Right click | Aim |
| R | Reload (also automatic when empty) |
| E | Interact; hold to survey a landmark |
| Q | Field tonic |
| J | Field book (goals, notes, survey, rules) |
| V | First / third person |
| Esc | Pause (settings, last checkpoint, quit to title) |

The saints walk while you are in sunlight and stop when you stand in shade. Shoot them or outrun them. The Noonwife cannot be killed: hold the shade until she leaves.

URL switches: `?debug` shows the fps read-out; `?dev` enables the cheats (1-5 viewpoints, F swap weapon, T run the clock, H hide hints, [ ] move the hour); `?autostart` skips the title; `?mute` silences.

Plan and scope: `docs/PLAN.md`. Asset credits: `public/assets/*/CREDITS.md` (CC0 sources), fonts under OFL.

## Docs
- `docs/GDD.md` game design, Sunweight rules, monsters, ARG chains (incl. the Yellow Thread).
- `docs/ART_BIBLE.md` palette, lighting, sky/cloud spec, post stack, asset concepts.
- `docs/TECH.md` architecture, module contracts, performance budgets.
- `assets/manifest.json` every asset to generate (concept prompts, budgets). Generated files go to `public/assets/<id>/<id>_lod<N>.glb`; missing files fall back to placeholders so the game always runs.

## Layout
`src/core` bus/state/input/save/sun maths, `src/render` sky+clouds+post, `src/world` terrain, `src/player`, `src/combat`, `src/monsters`, `src/arg`, `src/audio`, `src/ui`. Add a module by creating a factory and listing it in `src/modules.js`.
