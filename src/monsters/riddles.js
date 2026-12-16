/** Noonwife riddle pool (verbatim from GDD 7.1). Options are 3 glyph/word choices; `answer` is the correct id. */
export const RIDDLES = [
  { id: 'shadow', text: 'I walk before you at dawn and behind you at dusk. At noon I hide beneath your feet. What am I?', answer: 'SHADOW', decoys: ['ECHO', 'SHEPHERD'] },
  { id: 'sun', text: 'I rise without wings and set without sleep. I make the hour, but never keep it.', answer: 'SUN', decoys: ['MOON', 'BELL'] },
  { id: 'wheat', text: 'Cut me and I do not bleed. Bind me and I stand. I bow to the wind and to you at the harvest.', answer: 'WHEAT', decoys: ['WATER', 'WOOL'] },
  { id: 'clock', text: 'I have a face and two hands and nobody to hold. I tell the Lady when to come.', answer: 'CLOCK', decoys: ['MIRROR', 'MASK'] },
  { id: 'noon', text: 'I am the lightest hour of the day and the heaviest to bear. What am I?', answer: 'NOON', decoys: ['DAWN', 'DUSK'] },
];
/** Pick a riddle id that differs from `lastId` and build shuffled options. rng() in [0,1). */
export function pickRiddle(lastId, rng = Math.random) {
  const pool = RIDDLES.filter((r) => r.id !== lastId); const r = pool[Math.floor(rng() * pool.length) % pool.length];
  const words = [r.answer, ...r.decoys];
  for (let i = words.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [words[i], words[j]] = [words[j], words[i]]; }
  return { riddleId: r.id, text: r.text, correct: r.answer.toLowerCase(), options: words.map((w) => ({ id: w.toLowerCase(), label: w, glyph: w })) };
}
export function matchAnswer(riddle, input) {
  if (input == null) return null; const s = String(input).trim().toLowerCase();
  const o = riddle.options.find((x) => x.id === s || x.label.toLowerCase() === s); return o ? o.id : (s ? s : null);
}
