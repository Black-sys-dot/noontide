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

## Docs
- `docs/GDD.md` game design, Sunweight rules, monsters, ARG chains (incl. the Yellow Thread).
- `docs/ART_BIBLE.md` palette, lighting, sky/cloud spec, post stack, asset concepts.
- `docs/TECH.md` architecture, module contracts, performance budgets.
- `assets/manifest.json` every asset to generate (concept prompts, budgets). Generated files go to `public/assets/<id>/<id>_lod<N>.glb`; missing files fall back to placeholders so the game always runs.

## Layout
`src/core` bus/state/input/save/sun maths, `src/render` sky+clouds+post, `src/world` terrain, `src/player`, `src/combat`, `src/monsters`, `src/arg`, `src/audio`, `src/ui`. Add a module by creating a factory and listing it in `src/modules.js`.
