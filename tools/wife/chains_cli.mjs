// node chains_cli.mjs wifeChains.js in.json out.json : runs the game's chain step over the Blender animation
import { readFileSync, writeFileSync } from 'node:fs';
const [mod, src, dst] = process.argv.slice(2);
const { createChains } = await import(mod);
const d = JSON.parse(readFileSync(src));
const sim = createChains(d.defs, { rings: d.rings, up: 2 });
const out = d.frames.map((f) => { sim.step(1 / d.fps, f); return sim.chains.map((c) => Array.from(c.p, (v) => Math.round(v * 1e5) / 1e5)); });
writeFileSync(dst, JSON.stringify(out));
