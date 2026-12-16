import { readFileSync } from 'node:fs';
const m = JSON.parse(readFileSync('assets/manifest.json', 'utf8'));
const cats = ['character','monster','prop','landmark','vegetation','rock','weapon','texture','sky']; const rigs = ['humanoid','quadruped','none'];
let bad = 0; const ids = new Set(); const err = (a, s) => { console.error(`[${a.id}] ${s}`); bad++; };
for (const a of m.assets) {
  if (ids.has(a.id)) err(a, 'duplicate'); ids.add(a.id);
  if (!/^[a-z0-9_]+$/.test(a.id)) err(a, 'id not snake_case');
  if (!cats.includes(a.category)) err(a, 'bad category'); if (![1,2,3].includes(a.priority)) err(a, 'bad priority');
  if (!a.concept_prompt || a.concept_prompt.length < 80) err(a, 'prompt too short'); if (!a.negative_prompt) err(a, 'no negative');
  if (!Array.isArray(a.tri_budget)) err(a, 'tri_budget'); if (typeof a.needs_rig !== 'boolean') err(a, 'needs_rig'); if (!rigs.includes(a.rig_type)) err(a, 'rig_type');
  if (!Array.isArray(a.animations)) err(a, 'animations'); if (typeof a.real_world_height_m !== 'number') err(a, 'height'); if (!a.texture_res) err(a, 'texture_res');
}
console.log(`${m.assets.length} assets, ${bad} problems`); process.exit(bad ? 1 : 0);
