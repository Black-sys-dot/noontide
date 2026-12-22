/** The survey: landmarks, hidden supply spots, the ten Rules of the Light (GDD section 8) and the upgrades the survey earns. Pure data and maths. */
export const SURVEY_SEC = 2.5;
/** `props`: names of placed props that count (the nearest one is used); `point`: a fixed spot. `reach` is measured from the centre. */
export const LANDMARKS = [
  { id: 'camp', name: 'Camp Zero', props: ['tent', 'theodolite'], reach: 6 },
  { id: 'cairns', name: 'The cairns', props: ['cairn0', 'cairn1', 'cairn2', 'cairn3', 'cairn4', 'cairn5', 'cairn6', 'cairn7', 'cairnCamp', 'kingCairn'], reach: 3.5 },
  { id: 'gnomon', name: 'The First Gnomon', props: ['monolith'], reach: 7.5 },
  { id: 'fallen', name: 'The fallen monolith', props: ['fallen'], reach: 6 },
  { id: 'sign', name: 'The Yellow Sign stone', props: ['sign'], reach: 4.5 },
  { id: 'skull', name: 'The giant\u2019s skull', props: ['skull'], reach: 14 },
  { id: 'ribs', name: 'The ribcage', props: ['ribs', 'ribs2'], reach: 13 },
  { id: 'ridge', name: 'The King\u2019s ridge', point: { x: 394, z: -590 }, reach: 9 },
];

export const RULES = [
  'In the hours of the high sun, keep to the shade.',
  'Birds are your clock. When they stop, you have until the wheat moves.',
  'The Lady asks once. Answer once. Never run.',
  'The saints walk where you are lit.',
  'A lens will show you what the eye is spared.',
  'Do not look away from the sun. Do not look at it either.',
  'If your shadow is gone, do not turn around.',
  'Bells that ring at noon ring for you.',
  '[torn] ...the Surveyor who walks behind...',
  '[burned] If you have seen the Yellow Sign, say nothing, and watch the sky.',
];

/** Hidden supplies: offset from a prop (`at`) or a world point. `rule` is the page inside (index into RULES + 1). */
export const SPOTS = [
  { id: 's1', at: 'cairn1', off: [-1.6, 0.7], rule: 4 },
  { id: 's2', at: 'cairn4', off: [1.7, 0.5], rule: 1 },
  { id: 's3', point: [354.9, -412.5], rule: 2 },
  { id: 's4', at: 'bo0', off: [1.7, 1.2], rule: 3 },
  { id: 's5', point: [344.8, -470], rule: 5 },
  { id: 's6', at: 'cairnCamp', off: [1.6, 0.6], rule: 6 },
  { id: 's7', point: [487.4, -474.4], rule: 7 },
  { id: 's8', at: 'bo3', off: [1.7, 1.1], rule: 8 },
  { id: 's9', at: 'bo5', off: [1.7, 0.9], rule: 9 },
  { id: 's10', at: 'kingBo2', off: [1.5, -0.9], rule: 10 },
];

export const REWARDS = [
  { at: 25, name: 'A deeper satchel', text: 'You can carry one more tonic.' },
  { at: 50, name: 'Practised hands', text: 'The pistol reloads faster.' },
  { at: 75, name: 'A surveyor\u2019s eye', text: 'Your aim is steadier and the pistol kicks less.' },
  { at: 100, name: 'The whole map', text: 'A fifth tonic, and each one restores more.' },
];
export const surveyPct = (done) => Math.round((100 * LANDMARKS.filter((l) => done.includes(l.id)).length) / LANDMARKS.length);
export function perksFor(pct) {
  return { tonicMax: 3 + (pct >= 25 ? 1 : 0) + (pct >= 100 ? 1 : 0), reload: pct >= 50 ? 1.4 : 1, aim: pct >= 75 ? 0.55 : 1, heal: pct >= 100 ? 55 : 35 };
}
/** Rewards newly earned when the survey goes from `before` to `after` percent. */
export const newRewards = (before, after) => REWARDS.filter((r) => before < r.at && after >= r.at);
