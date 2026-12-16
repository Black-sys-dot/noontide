import { EV } from '../core/events.js';
/** Event-name table with literal fallbacks, so monsters keep working if core/events.js is replaced by a version without the additive names. */
export const E = {
  SPAWN: EV.MONSTER_SPAWN ?? 'monster:spawn', DESPAWN: EV.MONSTER_DESPAWN ?? 'monster:despawn', STATE: EV.MONSTER_STATE ?? 'monster:state',
  SPOTTED: EV.MONSTER_SPOTTED ?? 'monster:spotted', HUNTING: EV.MONSTER_HUNTING ?? 'monster:hunting', FROZEN: EV.MONSTER_FROZEN ?? 'monster:frozen',
  VANISHED: EV.MONSTER_VANISHED ?? 'monster:vanished', SOUND: EV.MONSTER_SOUND ?? 'monster:sound', ECHO: EV.MONSTER_ECHO ?? 'monster:echo',
  RIDDLE_START: EV.RIDDLE_START ?? 'riddle:start', RIDDLE_ANSWER: EV.RIDDLE_ANSWER ?? 'riddle:answer', RIDDLE_CHOOSE: EV.RIDDLE_CHOOSE ?? 'riddle:choose', RIDDLE_END: EV.RIDDLE_END ?? 'riddle:end',
  OFFERING: EV.OFFERING ?? 'monster:offering', SHADOW_LOST: EV.SHADOW_LOST ?? 'shadow:lost', FINALE_SHADOW: EV.FINALE_SHADOW ?? 'finale:shadow',
  SHADOW_APPROACH: EV.SHADOW_APPROACH ?? 'shadow:approached', KING_PERFORM: EV.KING_PERFORM ?? 'king:perform', FOOTSTEP: EV.PLAYER_FOOTSTEP ?? 'player:footstep',
  BAND: EV.SUNWEIGHT_BAND ?? 'sun:band', TRUE_NOON: EV.TRUE_NOON ?? 'time:truenoon', HIT: EV.HIT ?? 'combat:hit', FIRED: EV.WEAPON_FIRED ?? 'combat:fired',
  PHOTO: EV.PHOTO_TAKEN ?? 'camera:photo', YELLOW_TIER: EV.YELLOW_TIER ?? 'yellow:tier', TOAST: EV.TOAST ?? 'ui:toast', CLUE: EV.ARG_CLUE ?? 'arg:clue',
  PLAYER_DIED: EV.PLAYER_DIED ?? 'player:died', GEAR: EV.GEAR_TOGGLE ?? 'gear:toggle',
  ATTACK: EV.MONSTER_ATTACK ?? 'monster:attack', DREAD: EV.MONSTER_DREAD ?? 'monster:dread', AUDIO_DISTORT: EV.AUDIO_DISTORT ?? 'audio:distort',
};
