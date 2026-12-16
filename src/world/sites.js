/**
 * Authored world sites (GDD section 4 + 9). Pure data, shared by heightfield (terrain stamps), placement
 * (exclusion zones), landmarks (meshes/colliders) and the registry exposed to ARG/monsters.
 * Coordinates: x east, z south (north = -z), metres. `flat:[r0,r1]` = terrain plateau radius / blend radius.
 */
export const SITES = [
  { id: 'camp_zero', name: 'Camp Zero', kind: 'camp', region: 'steppe', x: 0, z: 700, flat: [24, 52] },
  { id: 'monolith_a', name: 'Monolith A "First Gnomon"', kind: 'monolith', region: 'steppe', x: 120, z: 140, flat: [15, 42], monolith: 'A', hidden: false },
  { id: 'monolith_b', name: 'Monolith B "Gnomon of Whispers"', kind: 'monolith', region: 'wood', x: -380, z: -210, flat: [15, 42], monolith: 'B', hidden: false },
  { id: 'monolith_c', name: 'Monolith C "Gnomon of Noon"', kind: 'monolith', region: 'ridge', x: 410, z: -460, flat: [18, 46], monolith: 'C', hidden: false },
  { id: 'monolith_y', name: 'Hidden Monolith Y "Unlisted Gnomon"', kind: 'monolith', region: 'steppe', x: 612, z: 345, flat: [14, 38], monolith: 'Y', hidden: true },
  { id: 'yellow_sign_stone', name: 'Yellow Sign Stone', kind: 'sign_stone', region: 'steppe', x: 603, z: 331, yaw: 0.65, radius: 1.2 },
  { id: 'windbreak_barrow', name: 'Windbreak Barrow', kind: 'barrow', region: 'steppe', x: -60, z: 380, flat: [15, 30] },
  { id: 'hanging_scarecrows', name: 'The Hanging Scarecrows', kind: 'scarecrows', region: 'steppe', x: 300, z: 500, radius: 40 },
  { id: 'silo_ruin', name: 'Silo Ruin', kind: 'ruin', region: 'steppe', x: -210, z: 560, flat: [12, 26] },
  { id: 'tent_ring', name: "Surveyors' Tent Ring", kind: 'camp', region: 'wood', x: -300, z: -120, flat: [18, 34] },
  { id: 'hollow_birch', name: 'The Hollow Birch', kind: 'tree', region: 'wood', x: -455, z: -330, radius: 3 },
  { id: 'fallen_saint_field', name: 'Fallen Saint Field', kind: 'field', region: 'wood', x: -250, z: -400, radius: 45 },
  { id: 'cairn_row', name: 'Cairn Row', kind: 'cairns', region: 'ridge', x: 330, z: -300, radius: 40 },
  { id: 'giant_skull', name: "Chalk Giant's Skull", kind: 'skull', region: 'ridge', x: 520, z: -560, yaw: 0, flat: [24, 50] },
  { id: 'ribcage_arches', name: 'Ribcage Arches', kind: 'ribs', region: 'ridge', x: 640, z: -420, yaw: 0, flat: [34, 66] },
  { id: 'hillfigure', name: 'Sun-Giant Hill-Figure', kind: 'hillfigure', region: 'ridge', x: 640, z: -720, radius: 80 },
  { id: 'eye_gate', name: 'The Eye (M1 gate)', kind: 'gate', region: 'ridge', x: 640, z: -720, radius: 4 },
];
export const SITE = Object.fromEntries(SITES.map((s) => [s.id, s]));

export const HILLFIGURE = { x: 640, z: -720, size: 160 };

/** Reaper paths: trampled lanes through the wheat (Noonwife cannot spawn on them). Polylines of [x,z]. */
export const REAPER_PATHS = [
  [[0, 700], [-20, 610], [-45, 500], [-60, 395], [-20, 300], [60, 220], [120, 150], [180, 60], [250, -40], [300, -130], [330, -290]],
  [[0, 700], [90, 640], [200, 570], [300, 515], [420, 440], [540, 390], [612, 345]],
  [[-60, 380], [-130, 400], [-190, 470], [-210, 560]],
  [[120, 140], [20, 100], [-90, 40], [-190, -20], [-290, -110]],
];

/** Stone cairns on the steppe + the Cairn Row on the ridge foot. */
export function cairnSites() {
  const out = [];
  for (let i = 0; i < 7; i++) out.push({ x: 300 + i * 11, z: -318 + Math.sin(i * 1.7) * 9 + i * 3.1, s: 0.9 + 0.25 * ((i * 37) % 5) / 4 });
  [[-140, 250], [210, 310], [385, 38], [-18, 520], [150, 622], [455, 205], [-300, 430], [525, 585], [-95, 120], [260, 120], [-420, 330], [60, 360]].forEach(([x, z], i) => out.push({ x, z, s: 0.8 + (i % 3) * 0.2 }));
  return out;
}

export const TENTS = {
  camp_zero: [[-7, -4, 0.5], [6, -6, -0.4], [-1, 8, 3.14]],
  tent_ring: Array.from({ length: 6 }, (_, i) => [Math.cos(i / 6 * Math.PI * 2) * 10, Math.sin(i / 6 * Math.PI * 2) * 10, i / 6 * Math.PI * 2 + 1.57]),
};
export const SCARECROWS = Array.from({ length: 13 }, (_, i) => ({ x: 300 + (i - 6) * 6.2, z: 500 + Math.sin(i * 2.3) * 3.5 + Math.abs(i - 6) * 0.9, yaw: Math.sin(i * 1.3) * 0.12 }));
