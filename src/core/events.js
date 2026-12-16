/** Canonical event names. Payload shapes documented in docs/TECH.md section 4. Add new events here ONLY. */
export const EV = Object.freeze({
  BOOT_DONE: 'boot:done',
  STATE_CHANGE: 'state:change',            // {path, value, prev}
  QUALITY_CHANGE: 'quality:change',        // {preset, settings}
  CAMERA_MODE: 'camera:mode',              // {mode:'first'|'third'}
  TIME_HOUR: 'time:hour',                  // {hour:int, day:int}
  SUNWEIGHT_BAND: 'sun:band',              // {band:'calm'|'tense'|'dread'|'zenith', prev}
  TRUE_NOON: 'time:truenoon',              // {day}
  PLAYER_HURT: 'player:hurt',              // {amount, source, hp}
  PLAYER_DIED: 'player:died',              // {source}
  WEAPON_FIRED: 'combat:fired',            // {weapon, origin:Vector3, dir:Vector3}
  HIT: 'combat:hit',                       // {targetId, weapon, damage, point:Vector3}
  MONSTER_SPAWN: 'monster:spawn',          // {id, kind, position}
  MONSTER_DESPAWN: 'monster:despawn',      // {id, kind, reason}
  MONSTER_STATE: 'monster:state',          // {id, kind, from, to}
  RIDDLE_START: 'riddle:start',            // {id, riddleId}
  RIDDLE_ANSWER: 'riddle:answer',          // {id, riddleId, answerId, correct}
  SHADE_BUBBLE: 'shade:bubble',            // {position, radius, ttl}
  GEAR_TOGGLE: 'gear:toggle',              // {gear:'goggles'|'compass'|'camera'|'lantern', on}
  PHOTO_TAKEN: 'camera:photo',             // {id, revealed:[monsterIds], glyphs:[ids]}
  ARG_CLUE: 'arg:clue',                    // {clueId}
  ARG_SOLVED: 'arg:solved',                // {puzzleId}
  JOURNAL_READ: 'arg:journal',             // {journalId}
  YELLOW_PAGE: 'yellow:page',              // {pageId, act:1|2}
  YELLOW_SIGN_SEEN: 'yellow:sign',         // {where, count}
  YELLOW_TIER: 'yellow:tier',              // {tier:0..3}  (Carcosa layer intensity)
  SAVE: 'save:write',                      // {}
  TOAST: 'ui:toast',                       // {text, ms}
  // --- added by player/combat ---
  PLAYER_FOOTSTEP: 'player:footstep',      // {foot:0|1, pos:Vector3, speed, loudness:0..1, surface:'wheat'|'chalk'|'leaf'|'dust', crouch:bool, run:bool}
  PLAYER_JUMP: 'player:jump',              // {}
  PLAYER_LAND: 'player:land',              // {speed}
  PLAYER_HEAL: 'player:heal',              // {amount, hp}
  PLAYER_DREAD: 'player:dread',            // {value:0..100, prev, stage:0..3, maxed:bool}  (also state.player.dread every frame)
  PLAYER_BLEACH: 'player:bleach',          // {phase:'begin'|'wake', pos:Vector3}  forced blackout at dread 100 for 8 s
  PLAYER_RESPAWN: 'player:respawn',        // {pos:Vector3}
  WEAPON_SWITCH: 'combat:switch',          // {weapon:'revolver'|'carbine'|'grenade'|null}
  WEAPON_RELOAD: 'combat:reload',          // {weapon, phase:'start'|'round'|'end'|'cancel', mag}
  WEAPON_CHARGE: 'combat:charge',          // {weapon, on:bool, level:0..1}  carbine rune-charge hold (combat -> audio)
  WEAPON_DRY: 'combat:dry',                // {weapon}  (empty click)
  COMBAT_IMPACT: 'combat:impact',          // {point:Vector3, normal:Vector3, surface:'soil'|'chalk'|'stone'|'wood'|'flesh'|'none', targetId}
  RUNE_FLASH: 'combat:runeflash',          // {position:Vector3, until:number(sec, performance clock), radius}  reveals Glarekin ~2 s
  GRENADE_THROWN: 'combat:grenade',        // {position:Vector3, velocity:Vector3}
  COMPASS_SCRUB: 'compass:scrub',          // {hour, bearingDeg, scrubsLeft}
  PHOTO_RENDER: 'camera:photorender',      // {phase:'begin'|'end', camera, frustum, revealed:[], glyphs:[], tags:[]}  begin: listeners may push into arrays / toggle photo-only visuals
  ASSET_FALLBACK: 'assets:fallback',       // {id, reason}
  // --- monsters module (additive) ---
  MONSTER_SPOTTED: 'monster:spotted',      // {id, kind, distance}  monster noticed the player / player first sees it
  MONSTER_HUNTING: 'monster:hunting',      // {id, kind, on:bool}
  MONSTER_FROZEN: 'monster:frozen',        // {id, kind, frozen:bool, cause:'shade'|'lantern'|'bubble'|'sun'}
  MONSTER_VANISHED: 'monster:vanished',    // {id, kind, reason:'gaze'|'answered'|'dissolve'|'timeout'|'shade'|'shattered'|...}
  MONSTER_SOUND: 'monster:sound',          // {id, kind, sound:'grind'|'step'|'sickle'|'cloth'|'applause'|..., position:Vector3, gain}
  MONSTER_ECHO: 'monster:echo',            // {id, position:Vector3, delay}  Echo Stag footstep mimic (feature-flagged)
  RIDDLE_CHOOSE: 'riddle:choose',          // {answerId|text}  UI -> monsters (or call payload.respond(answerId) from riddle:start)
  RIDDLE_END: 'riddle:end',                // {id, riddleId, result:'correct'|'wrong'|'timeout'|'fled'}
  OFFERING: 'monster:offering',            // {id, kind, item, amount, position}
  SHADOW_LOST: 'shadow:lost',              // {lost:bool}  player shadow vanished (true-noon window)
  FINALE_SHADOW: 'finale:shadow',          // {position?:[x,y,z], distance?:40}  ARG -> monsters: spawn "your shadow, back turned"
  SHADOW_APPROACH: 'shadow:approached',    // {id, distance}  player walked up to the standing shadow (M3 mirror sequence hook)
  KING_PERFORM: 'king:perform',            // {position:[x,y,z], ttl?:s, line?:string}  ARG -> monsters: staged King performance
  // --- added by the ARG/UI layer (additive) ---
  ARG_BELL: 'arg:bell',                    // {kind:'noon_open'}  real-world local noon bell once at load
  ARG_CACHE: 'arg:cache',                  // {id, state:'revealed'|'hidden'|'found', pos:[x,z]}
  ARG_PERFORMANCE: 'yellow:performance',   // {phase:'start'|'end', id, pos:[x,z]}  (same string audio listens to; ONLY start/end are emitted)
  ARG_EYE: 'arg:eye',                      // {state:'armed'|'wrong'|'open'|'exit'}
  SUBTITLE: 'ui:subtitle',                 // {text, ms, who}  anyone may emit; ui renders
  UI_PAUSE: 'ui:pause',                    // {paused, why}
  UI_OPEN: 'ui:open',                      // {screen:'journal'|'map'|'pause'|'settings'|'title'|'doc'|'riddle'|'phrase'|null}
  SETTINGS_CHANGE: 'settings:change',      // {key, value}
  // --- added by monsters-behaviour (additive) ---
  MONSTER_ATTACK: 'monster:attack',        // {id, kind, phase:'windup'|'lunge'|'pounce'|'strike'|'recover', damage?:number}
  MONSTER_DREAD: 'monster:dread',          // {id, kind, distance, intensity:0..1, delta}  proximity dread from King in Yellow
  AUDIO_DISTORT: 'audio:distort',          // {id, kind, distance, intensity:0..1, active:bool}  audio distortion cue
});
