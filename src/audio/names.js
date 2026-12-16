/** Event names the audio module consumes/emits. Canonical ones come from core EV (resolved lazily); extras are audio-owned string names. */
import { EV } from '../core/events.js';
export const AEV = {
  // consumed, not (yet) in core/events.js - other modules may emit them:
  STEP: EV.PLAYER_FOOTSTEP,            // {surface:'wheat'|'chalk'|'leaf'|'dust', run, crouch, pos}
  RELOAD: EV.WEAPON_RELOAD,        // {weapon, phase:'start'|'insert'|'end'}
  CHARGE: EV.WEAPON_CHARGE,        // {weapon, on:bool, level:0..1}
  LEVER: 'combat:lever',          // {weapon}
  RADIO_POWER: 'radio:power',     // {on:bool}
  RADIO_TUNE: 'radio:tune',       // {freq:0..1}
  RADIO_BROADCAST: 'radio:broadcast', // {id:'numbers_noon'|'coords', on:bool}
  AUDIO_SETTINGS: 'audio:settings', // {master?,sfx?,ambience?,music?,voice?} 0..1
  AUDIO_PLAY: 'audio:play',       // {id,pos?,gain?}
  AUDIO_SPEAK: 'audio:speak',     // {line, kind?:'noonwife'|'king'|'radio'}
  AUDIO_STINGER: 'audio:stinger', // {kind:'clue'|'solve'|'page'|'sign'|'photo'}
  PERFORMANCE: 'yellow:performance', // {phase:'start'|'end'}
  // emitted by audio:
  BELL: 'audio:bell',             // {n, of, kind}
  READY: 'audio:ready',           // {}
  SPEAK_DONE: 'audio:speakdone',  // {line}
};
export { EV };
