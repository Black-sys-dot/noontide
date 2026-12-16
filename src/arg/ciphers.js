/** Pure cipher helpers for the ARG (Caesar, Vigenere, NATO). Non-letters pass through; the Vigenere key advances on letters only. */
const A = 65;
const isL = (c) => c >= 'A' && c <= 'Z';
export function caesar(text, shift) {
  return String(text).toUpperCase().replace(/[A-Z]/g, (c) => String.fromCharCode(A + ((((c.charCodeAt(0) - A + shift) % 26) + 26) % 26)));
}
export function vigenere(text, key, decrypt = false) {
  const k = String(key).toUpperCase().replace(/[^A-Z]/g, ''); let i = 0;
  return String(text).toUpperCase().replace(/[A-Z]/g, (c) => {
    const s = k.charCodeAt(i++ % k.length) - A; return String.fromCharCode(A + ((((c.charCodeAt(0) - A + (decrypt ? -s : s)) % 26) + 26) % 26));
  });
}
export const NATO = Object.freeze({ A: 'ALPHA', B: 'BRAVO', C: 'CHARLIE', D: 'DELTA', E: 'ECHO', F: 'FOXTROT', G: 'GOLF', H: 'HOTEL', I: 'INDIA', J: 'JULIET', K: 'KILO', L: 'LIMA', M: 'MIKE', N: 'NOVEMBER', O: 'OSCAR', P: 'PAPA', Q: 'QUEBEC', R: 'ROMEO', S: 'SIERRA', T: 'TANGO', U: 'UNIFORM', V: 'VICTOR', W: 'WHISKEY', X: 'XRAY', Y: 'YANKEE', Z: 'ZULU', 0: 'ZERO', 1: 'ONE', 2: 'TWO', 3: 'THREE', 4: 'FOUR', 5: 'FIVE', 6: 'SIX', 7: 'SEVEN', 8: 'EIGHT', 9: 'NINER' });
const NATO_REV = Object.fromEntries(Object.entries(NATO).map(([k, v]) => [v, k]));
NATO_REV.NINE = '9'; NATO_REV.X_RAY = 'X';
/** 'THE SHADOWS' -> ['TANGO HOTEL ECHO','SIERRA ...'] */
export function natoSpell(text) { return String(text).toUpperCase().split(/\s+/).filter(Boolean).map((w) => [...w].filter((c) => NATO[c]).map((c) => NATO[c]).join(' ')); }
export function natoDecode(str) { return String(str).toUpperCase().split('/').map((w) => w.trim().split(/\s+/).filter(Boolean).map((x) => NATO_REV[x] ?? '?').join('')).join(' '); }
export const normPhrase = (s) => String(s).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
export const lettersOnly = (s) => String(s).toUpperCase().replace(/[^A-Z]/g, '');
export { isL };
