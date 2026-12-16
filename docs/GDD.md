# NOONTIDE — Game Design Document (v1)

Working title: **NOONTIDE**. Tagline: *"The sun is not your friend."*
Coordinates: 1 unit = 1 m, +Y up, **north = -Z, east = +X**. M1 world = 2000 x 2000 m, origin at centre (x,z in [-1000,1000]).

## 1. Pillars
1. **Daylight Dread.** Danger scales with sun height. Dawn tense, **noon worst**, dusk relief, night calm. Shade is safety.
2. **Rules, not stats.** Every monster obeys discoverable rules (ARG "Rules of the Light"). Knowing beats shooting.
3. **Mythic scale, uncanny beauty.** Landscapes are corpses of gods; the world is too bright and slightly wrong. Thriller/mystery, never gore.
4. **The world remembers.** Persistence across sessions; the game addresses the player; real-world local noon matters.
5. **Freedom with a thread.** Open exploration (Minecraft-style freedom, no cities); ARG chains reward curiosity, never gate the map.

Tone refs: folklore of the noonday demon / Slavic Lady Midday; Chambers' *The King in Yellow* (1895, public domain) as a long-running homage (section 9). All else original.

## 2. Core loop
Wake at dawn at a camp -> plan route by the sun (compass, map, theodolite) -> explore/survey (fill the Survey Map with landmarks, photos, glyphs) -> as the Sunweight rises, **hunt shade**: tree lines, cliffs, monolith shadows, shade grenades -> survive noon (hide, answer, or fight what can be fought) -> dusk relief: scavenge, read journals, solve puzzles by star/shadow -> night: safe, calm, the ARG layer comes alive (radio, strange camps) -> sleep to dawn, save. Progress = Survey Completion % + ARG clue web + gear upgrades (silver, rune charges, oil).

## 3. Day cycle and Sunweight
- 24 real minutes = 24 game hours (1 game hour = 60 s). Start 08:00 day 1. Fixed max sun elevation 70 degrees in M1 (no seasons).
- Sun azimuth (compass deg, 0=N): `az(h) = 90 + 15*(h-6)`; sunrise E 06:00, noon S 12:00, sunset W 18:00. **Shadow bearing = az + 180.**
- Elevation `el(h) = 70deg * sin(pi*(h-6)/12)`.
- **Global Sunweight** `W(h) = smoothstep((sin(el)/sin70 - 0.15)/0.85)^1.6` (implemented in `src/core/sun.js`).
- **Player Exposure** `E in [0,1]`: 1 in direct sun; 0.35 in thin cloud shadow; 0 in full shade (sun ray to head blocked by terrain/tree canopy/monolith shadow/shade bubble/cloud shadow >0.8 opacity). Smoothed over 0.4 s.
- **Effective Sunweight** `S = W * (0.15 + 0.85*E)` for monsters' aggression; shaded players still feel the world's W (visual glare, audio) but monsters key off S.
- Bands (global W): **calm <0.25** (night, deep dusk; no hostile spawns; ambient), **tense 0.25-0.6** (dawn/late afternoon; Glarekin may stalk at W>0.35), **dread 0.6-0.9**, **zenith >=0.9 ("true noon", approx 11:20-12:40)**. Exact true noon = 12:00; "true noon window" for puzzles = 12:00 +/- 4 minutes game time (+/- 4 s real).
- Noon world effects (scale with W): exposure bloom, bleached desaturation to 55%, heat shimmer distortion, short shadows, birds go silent at W>0.75, wind drops to dead calm at 0.95, a thin high-pitched tone fades in. At **true noon the player's shadow vanishes** (state flag `shadowLost`), Yellow tier effects intensify.
- Sun damage? **No direct HP loss from sun.** Instead **Dread meter** (0-100, HUD as a trembling sun ring): rises with S above 0.6 while in direct sun (+4/s at zenith), falls in shade (-8/s). At 100: vision whites out, aim sway, whispers, and monsters gain +50% detection. At 100 for 8 s: forced "bleach out" (blackout, wake in nearest shade with -10% supplies). Dread is the soft timer that pushes players to shelter.
- Sleeping: at camp (bedroll) skips to dawn; costs nothing but unfreezes nothing (ARG clocks keyed to real time continue).
- Debug: hold backtick to fast-forward time.

## 4. Regions (M1 vertical slice, 2x2 km)
Layout (x east, z south): Steppe = south and centre; Wood = west/north-west (x<-150); Ridge = north-east uplift (x>250, z<-150).
Camp Zero (spawn) at (0, 700).

### 4.1 Golden Steppe  (centre and south)
Endless wind-swept wheat in rolling swells; wind is a visible wave. Sparse stands of stone cairns, abandoned carts. **At noon something moves against the wind.** Safe lanes: trampled "reaper paths" (Noonwife cannot spawn on them but can cross).
Landmarks: Camp Zero (0,700); **Monolith A "First Gnomon"** (120,140); Windbreak Barrow (-60,380) (shade refuge, stone mound with a doorway); the Hanging Scarecrows (300,500) (13 scarecrows facing the sun, decor/ARG); **Hidden Monolith Y "Unlisted Gnomon"** (612,345); Silo Ruin (-210,560).
### 4.2 Whitebirch Wood  (west/north-west)
Pale birches with watching black knots; footsteps echo yours a beat late (audio-only in M1; Echo Stag in M2). Canopy gives partial shade (E ~0.25) - the safe zone, and therefore the trap: noise attracts.
Landmarks: **Monolith B "Gnomon of Whispers"** (-380,-210); the Surveyors' Tent Ring (-300,-120); the Hollow Birch (-455,-330) (hide cache); a Fallen Saint field (-250,-400) (Hollow Saint dormant cluster).
### 4.3 Chalk Giants' Ridge  (north-east)
White cliffs, colossal bones, a 160 m **hill-figure of a radiant sun-giant** carved into the slope; the figure's central **Eye** (pupil) is the M1 finale site. Chalk reflects sun: extreme glare (Glarekin heaven), but eye-socket caves are shade refuge.
Landmarks: **Monolith C "Gnomon of Noon"** (410,-460); **Giant Skull** (520,-560) (enterable eye-socket cave); **Ribcage Arches** (640,-420); **Sun-Giant Hill-Figure**, Eye gate at (640,-720); Cairn Row (330,-300).
### 4.4 M2+ regions (design only)
Mirror Flats (salt flats; reflection that is a different sky), Drowned Chapel Lake (sunken cathedral, bells only at noon; Lake of Hali echo), further Sundial Monoliths everywhere.

## 5. The Surveyor and kit
Persona: 1890s cartographer; laconic journal voice. Never speaks in-game except journal entries and a few muttered lines. HP 100 (no regen, heal with tonic or rest), stamina 100 (run drains 15/s), walk 3.2 m/s, run 6.0, crouch 1.6, jump 1.1 m.
Camera: over-shoulder third person (default, offset 0.45 right, 0.25 up, 3.2 m back, collides with terrain) and first person; **V** toggles. Aiming (RMB) zooms and shifts shoulder.
Gear (toggles):
- **Smoked goggles (G).** Cuts glare (exposure x0.55, reduces bloom/shimmer), reveals Glarekin as dark silhouettes, **but** darkens Noonwife's veil glow (hard to see her) and hides sun-compass dial (flare). Battery-less; drawback: -20% peripheral awareness (vignette).
- **Sun-compass (Q).** Shows heading, in-game hour (from the sun), and **projects a "ghost shadow" from any monolith** for a chosen hour (scrub with wheel; limited to 3 scrubs per day until upgrade) - sundial puzzle tool.
- **Field camera (F).** 12 plates (inventory 'plates'). Photos reveal what eyes cannot: Glarekin always visible, ghost graffiti, edited chunks (see ARG), the Yellow Thread's robed figure (photograph it = clue). Photo saved to journal gallery (stored as small data URIs, max 24).
- **Theodolite** (back-mounted; set up with X-hold): measure bearing between two landmarks (puzzle verification, fills the map).
- **Satchel/Survey Map (M).** Hand-drawn style map; fogged until surveyed; player pins; **markers you didn't place** appear (Other Surveyor).

## 6. Weapons (numbers are M1 targets; all tunable in `src/combat/weapons.json` owned by combat)
| Weapon | Slot | Mag/Reserve | Dmg | RoF | Reload | Range | Notes |
|---|---|---|---|---|---|---|---|
| Brass Revolver | 1 | 6 / 24 | 25 (silver 40) | 2.5/s | 2.8 s (speed-loader) | 80 m | Silver rounds (reserve 'silver' 12) x1.6 vs Glarekin/Saints; spread 0.8 deg |
| Rune Carbine (lever) | 2 | 8 / 16 | 55; **charged 110 piercing** | 1.3/s; charge hold 1.2 s | 0.6 s per round | 200 m | Runes glow as you chain hits (3 hits = charged shot ready). Rune glow reveals Glarekin briefly |
| Shade Grenade | 3 | carry 3 | none | throw 1/s | cooldown 40 s per use | arc 25 m | Bubble radius 9 m, 25 s; inside, Exposure=0 (monsters treat as shade); stationary until it expires |
| Umbral Lantern | 4 | oil 90 s | none | toggle | refuel 1 oil each 6 s | cone 30 m, half-angle 35 deg | Cone is shade: freezes Hollow Saints, repels Glarekin, **Noonwife cannot cross the cone's lit edge**. Burns oil only while on. Own dread reduction: -4/s |
Bullets pass through the Noonwife (hit marker shows "no effect") and the Second Sun. Silver rune rounds craftable at M2.

## 7. Monsters (M1: Noonwife, Hollow Saints, Glarekin). Each has a *rule*, *behaviour*, *counterplay*, *lore tell*.
### 7.1 The Noonwife
- **Rule:** she hunts only in tall wheat at W>=0.85 (approx 10:40-13:20). She asks one riddle; **bullets do nothing**; answers only. "Answer once. She does not forgive an answer twice." (Rule 3.)
- **Spawn:** Steppe, S>=0.7, player in wheat >=80 m from any monolith/shade; max one per day-noon; 60% chance per noon, 100% on day 1 first noon (scripted tutorial, with warning journal).
- **States:** *Omen* (45-60 s: birds stop, wheat parts in a line toward player, tone rises) -> *Sighting* (white figure at 90-120 m, motionless in the wheat, veil glow) -> *Approach* (walks 1.1 m/s straight, wheat bows; stops at 6 m) -> *Riddle* (time scale 0.25 for 20 s real; 3 glyph-labelled answer options; riddle spoken in distorted voice + subtitle; you may also type the answer in the journal field for ARG purists) -> *Resolved* or *Hunt*.
- **Correct:** she bows and dissolves; leaves an **Offering** (silver rounds x6 or a journal page); noon truce (no spawns) for 1 hour; first ever correct answer unlocks journal entry "She is not a monster. She is a toll."
- **Wrong, or you run/aim at her/leave wheat during Approach (<20 m):** **Hunt**: she moves 7 m/s in wheat, 3 m/s on bare ground, sickle reach 2.2 m, damage 35 (3 hits = death), tracks sound. **Escape:** reach shade (any E=0 area), **she will not enter shade; she circles at its edge for 20 s then leaves**; a shade grenade bubble works; lantern cone works. Hunt ends if she loses you for 12 s or at W<0.7.
- **Riddles** (answer set; options are 3 glyph/word choices; M1 pool of 5, one asked per encounter, never the same twice in a row):
  1. "I walk before you at dawn and behind you at dusk. At noon I hide beneath your feet. What am I?" -> **SHADOW** (decoys: ECHO, SHEPHERD)
  2. "I rise without wings and set without sleep. I make the hour, but never keep it." -> **SUN** (decoys: MOON, BELL)
  3. "Cut me and I do not bleed. Bind me and I stand. I bow to the wind and to you at the harvest." -> **WHEAT** (decoys: WATER, WOOL)
  4. "I have a face and two hands and nobody to hold. I tell the Lady when to come." -> **CLOCK** (decoys: MIRROR, MASK)
  5. "I am the lightest hour of the day and the heaviest to bear. What am I?" -> **NOON** (decoys: DAWN, DUSK)
  Hints are in the Expedition journals (they list "answers she accepted").
### 7.2 Hollow Saints
- **Rule:** they move only while **sunlight is on you** (E>0.35). Shade/lantern cone/shade bubble freezes them mid-step (stone pose). "The saints walk where you are lit." (Rule 4.)
- **Stats:** HP 400 (stone), speed 2.5 m/s lurching (4 m per lurch, 0.6 s pause pattern), grab reach 1.6 m, damage 40 + knockdown. Weak point: eye crack (x2.5). Silver revolver 40 dmg, carbine charged 110.
- **Placement:** dormant clusters of 3-7 in the Fallen Saint field, Ridge, Steppe barrows. Standing statues are just statues until the player's E>0.35 within 60 m at W>0.5.
- **Counterplay:** keep to shade lanes and zig-zag between shade; freeze then shoot weak point; lead them into each other; lure into the Wood canopy and walk away. Look-away does not matter (not a weeping-angel clone: light is the trigger, not sight). **Shattered saints leave a Halo Shard** (upgrade for lantern).
### 7.3 Glarekin
- **Rule:** visible only in lens glare (looking within 20 degrees of the sun, or camera flare) or through goggles/photo; **otherwise a heat-haze ripple only**. "Do not look away from the sun. Do not look at it either." (Rule 6.)
- **Stats:** HP 30, speed 9 m/s, leap 6 m, bite 15 dmg, packs of 3, active W>=0.35, vanish at W<0.3 (dissolve). Silver x1.6. Fear shade (will not enter E=0 within 3 m of edge) but flank.
- **Counterplay:** goggles on and fire the revolver; back to a wall/cliff; carbine rune flash reveals them 2 s; lantern cone repels.
### 7.4 Designed for M2/M3 (not built in M1)
- **Echo Stag (M2):** Wood. Copies your footsteps a beat late; if you stop and the sounds do not, it is near. Rule: "Do not walk to match it." Only visible in photos. Harmless unless you answer its steps (turn around).
- **Your Own Shadow (M3, teased end of M1):** at true noon your shadow vanishes; later it is found standing somewhere (stationary, back to you); approaching it triggers a mirror-flats sequence.
- **The Second Sun (M3):** a second pale sun grows during ARG events (Yellow tier 3); it **is Carcosa's twin sun** (section 9). Bullets irrelevant; shelter in the umbra of monoliths; see section 9.
- **The King in Yellow (M1 cameo, M3 finale):** stagecraft apparition (section 9); not hostile in the usual sense.

## 8. Rules of the Light (lore; appears on the camp board in handwriting, 10 rules, partially torn)
1. In the hours of the high sun, keep to the shade.
2. Birds are your clock. When they stop, you have until the wheat moves.
3. The Lady asks once. Answer once. Never run.
4. The saints walk where you are lit.
5. A lens will show you what the eye is spared.
6. Do not look away from the sun. Do not look at it either.
7. If your shadow is gone, do not turn around.
8. Bells that ring at noon ring for you.
9. [torn] ...the Surveyor who walks behind...
10. [burned, only visible in a photo] *If you have seen the Yellow Sign, say nothing, and watch the sky.* (Yellow Thread breadcrumb)

## 9. ARG layer
### 9.1 The glyph alphabet ("Sunscript")
Each character is a **ring with five slots** at angles `-90 + 72*i` degrees (i=0 top, clockwise). Slot i holds a **ray** (line from r=1.0 to r=1.6) for bit 1 or a **dot** (radius 0.12 at r=1.3) for bit 0. **Slot 0 = most significant bit.** Value `A=1, B=2 ... Z=26`. Digits 0-9: same ring plus a **filled centre dot**, value = digit. Space = a small crescent. Code **31 (11111)** without centre dot is **reserved: the Sign** (section 9.4; rendered specially).
Reference (bits slot0..slot4): A 00001, B 00010, C 00011, D 00100, E 00101, F 00110, G 00111, H 01000, I 01001, J 01010, K 01011, L 01100, M 01101, N 01110, O 01111, P 10000, Q 10001, R 10010, S 10011, T 10100, U 10101, V 10110, W 10111, X 11000, Y 11001, Z 11010.
Implementation: `src/arg/glyphs.js` encode/decode + SVG/canvas renderer + font atlas export. The ring is also used decoratively for sundial hour marks.
### 9.2 Chain 1 (M1 core): The Three Gnomons -> The Eye
Lost Expedition journals (found in order; each is a readable item with a physical prop): **J1 "Camp Zero logbook"** at spawn (rules + intro; plain text; mentions "the Gnomons tell hours, hours tell places"). Also lists the Noonwife accepted answers (SHADOW, SUN...). **J2** Windbreak Barrow (ride notes on glare/goggles). **J3** Tent Ring (Wood) (echo footsteps; "BELLS I CAN'T FIND"). **J4** Giant Skull cave (Ridge; "the Eye opens for the one without a shadow, and it wants three words").
**Monolith puzzle rule:** a cache is **revealed** (glinting, interactable) only while the monolith's real shadow tip-line points at it within **4 degrees** of bearing, and the player is within 6 m of the spot; once found it stays found. The glyph band on each monolith (ring glyphs) reads `HOUR` then `PACES`.
Bearing formula (compass): `shadowBearing(h) = (az(h)+180) mod 360`, `az(h)=90+15*(h-6)` (code: `sunAzimuthDeg`, `shadowBearingDeg` in `src/core/sun.js`). Spot = monolith + `PACES*(sin b, -cos b)` (x,z).
| Monolith | Pos (x,z) | Inscription (glyph text) | Hour | Shadow bearing | Paces | **Cache position** | Contents |
|---|---|---|---|---|---|---|---|
| A First Gnomon (Steppe) | (120, 140) | TEN / SIXTY | 10:00 | 330 | 60 | **(90.0, 88.0)** | Fragment F1 (Caesar) + photo plate "Eye on the hill" |
| B Gnomon of Whispers (Wood) | (-380,-210) | FIFTEEN / EIGHTY | 15:00 | 45 | 80 | **(-323.4,-266.6)** | Fragment F2 (glyph) + field-recording wax cylinder |
| C Gnomon of Noon (Ridge) | (410,-460) | TWELVE / FORTYFOUR | 12:00 (true noon window) | 0 | 44 | **(410.0,-504.0)** | Fragment F3 (Vigenère) + **Play page 7 (Act II, optional, flagged "DO NOT READ")** + Other Surveyor's note |
Cache C is dug at true noon (the player must reach it in the zenith: shade grenade/lantern plan; Noonwife-free zone but Saints/Glarekin nearby).
**Fragments (the ciphertext shown to the player is what appears in the cache note):**
- **F1 (Caesar +3)** note says "Dear Caesar, three paces behind the sun." Ciphertext: `WKH ILUVW ZRUG LV VKDGRZ. WKH VXQ WDNHV LW DW QRRQ.` -> "THE FIRST WORD IS SHADOW. THE SUN TAKES IT AT NOON."
- **F2 (Sunscript glyphs)** glyph line decodes (bits per char): `10011 00101 00011 01111 01110 00100 | 10111 01111 10010 00100 | 01001 10011 | 10011 10100 00001 01110 00100 10011` -> "SECOND WORD IS STANDS".
- **F3 (Vigenere, key = the hour word "NOON")**, tip on the note: "the hour is the key to the third". Ciphertext: `GVWEQ KCEQ WG NYCBR. FOM VG OH GUS SLR.` -> "THIRD WORD IS ALONE. SAY IT AT THE EYE."
**Final phrase: `SHADOW STANDS ALONE`.**
**The Eye (finale of M1):** At the hill-figure's Eye (640,-720) there is a ring of 3 dial-locks (glyph dials, 26 positions each, one per word 'slot'; implemented as a phrase input accepting glyphs or text). Enter the phrase **at true noon with your shadow gone** (the shadow disappears exactly at noon anyway). The Eye opens: a chalk stair into the hill; at the bottom: the Surveyor's **Last Survey Table**: maps with markers in the player's own handwriting (!) dated tomorrow, a note "You have been here before. Haven't you?", and a **radio** that starts the numbers station. Walking out, the player's shadow is standing 40 m away on the slope, back turned (Your Own Shadow teaser). M1 ends; sets `flags.m1_complete`.
### 9.3 The Other Surveyor (original presence)
Evidence escalates with **ARG clues found + days survived** and never appears in full:
1. Day 1+: freshly abandoned camps (fire still warm, tea on a tripod), **map markers you did not place** (a small sun glyph), hat on a cairn.
2. Notes addressed to you ("You walk like a man who does not look up").
3. Corrupted/"edited" chunks: 10x10 m patches where terrain is slightly wrong (inverted heights, shadows pointing at the wrong bearing, wheat white or yellow); **photo mode reveals a hidden message in the patch** (text overlay: glyphs).
4. M2: heard, footsteps in the Wood that are not echoes. M3: confrontation. **Identity:** a previous expedition member who read the play's Act II (see 9.4).
### 9.4 The Yellow Thread (homage to *The King in Yellow*) — long-running second ARG thread
**Premise.** *The King in Yellow* is a cursed **play** circulating among the Lost Expedition. **Act I is harmless; Act II changes the reader.** NOONTIDE's world is the play's stage-set: **Carcosa's twin suns ARE the Second Sun;** the Lake of Hali = Mirror Flats + Drowned Chapel Lake (cloud-waves, a reflection that is a different sky); **black stars** appear in the noon sky during events; **yellow** is the dominant noon colour, so the King's colour and the sun's colour become one. The King's court wears tattered yellow. The Pallid Mask appears everywhere.
**Public-domain quotes** (Chambers 1895; used sparingly, verbatim from "Cassilda's Song"): "Along the shore the cloud waves break, / The twin suns sink behind the lake, / The shadows lengthen / In Carcosa." and "Strange is the night where black stars rise". Do **not** import from any later derivative works. Names allowed: Cassilda, Camilla, Carcosa, Hali, the Pallid Mask, the Yellow Sign (original rendition below), "The King in Yellow", "Have you seen the Yellow Sign?" (a line from the 1895 stories).
**The play as a collectible script (12 pages, `src/arg/yellow.js`).** Pages: Act I P1-P6 harmless/mundane; Act II P7-P12 unlock the **Carcosa layer**. Each page is a prop (`play_script_book` loose page) with a readable text.
| Page | Act | Where | Notes |
|---|---|---|---|
| P1 | I | Camp Zero (0,700), under the journal | Cassilda & Camilla dialogue; harmless |
| P2 | I | Windbreak Barrow | harmless |
| P3 | I | Cache A (90,88) | **Stage-direction cipher -> hidden monolith Y** |
| P4 | I | Wood Tent Ring | harmless; margin: "Have you seen the Yellow Sign?" |
| P5 | I | Giant Skull cave | harmless |
| P6 | I | Last Survey Table (M1 finale) | tells "Act II is in the other camps" |
| P7 | II | Cache C (410,-504) | **"DO NOT READ" optional**; tier 1 |
| P8 | II | Hollow Birch (-455,-330) | back of page: **Vigenere margin note**; tier 1/2 |
| P9 | II | **Hidden Monolith Y reward** | tier 2 |
| P10 | II | M2: Drowned Chapel altar | tier 3 |
| P11 | II | M2: Other Surveyor's last camp | tier 3 |
| P12 | II | M3 finale | the end of the play; reading it is a choice |
**Reading Act II (state `yellow.act2Read`)** drives the **Carcosa tiers** (persisted in `noontide.yellow`, survives New Game):
- **Tier 0 (none):** normal.
- **Tier 1 (1 Act II page):** the sky's yellow shifts +6%, a soft whisper bed, one "wrong" bird call at noon, the in-game clock sometimes shows 13:00.
- **Tier 2 (3 pages):** **a robed figure in tattered yellow with a Pallid Mask** is seen at the edge of vision at noon (max once per game day; vanishes when looked at directly; photographable = clue). Performances at monoliths: at true noon at Monolith Y a stage, an unseen audience applauding, a voice reciting a quoted line.
- **Tier 3 (6 pages, M2/M3):** **Carcosa layer**: black stars in the noon sky, twin suns (the Second Sun) during events, reflection-sky on water/Mirror Flats, cloud-wave sea in distant fog, NPC-less performances staged at all monoliths.
M1 max tier: **2** (pages P7-P9 reachable).
**The Yellow Sign.** An **original** glyph built from Sunscript (ART_BIBLE s9.2 geometry): **two overlapping rings (twin suns)** offset horizontally, with **all five outward rays** of code 31 (11111) arranged at the Sunscript slot angles on the left ring, **plus one ray pointing inward from slot 0** — "the sixth ray". Never use or imitate the well-known modern designs. It is the **reserved letter 31, "the letter that is not a letter"**.
**Seeing the Sign = persistent state** (`yellow.signsSeen`, `yellow.firstSignAt`), stored in a separate key `noontide.yellow` so even New Game remembers. Effects after first sighting: a small yellow mark appears in the title screen corner; at 3, the title text subtly changes ("NOONTIDE" -> "NOONTIDE" with doubled letter shimmer); the console message and save-file note change; at 7 the game saves a one-line note on the save: `"you saw it on day N"`.
**Motif "Have you seen the Yellow Sign?"** appears in: Wood Tent journal margin (J3/P4), photograph-only line in the Rules board (#10), carved around the Yellow Sign Stone, corrupted chunk graffiti, dev-console message, numbers-station broadcast, save-file `_note`, the loading screen after tier 1.
**Puzzle chain (multi-session):**
- **Y1 Stage directions -> Hidden Monolith.** Page P3's six stage directions have word counts 6,1,2,3,4,5:
  `[CASSILDA enters, carrying an unlit lamp.]`(6) `[Pause.]`(1) `[Distant bells.]`(2) `[She lights it.]`(3) `[Both suns set together.]`(4) `[CAMILLA turns toward the audience.]`(5).
  A header says "Act I, Scene ii. Stage right is east. Stage front is south. Measure in tens." Counts read as **x = 612 east**, **z = 345 south** -> **Monolith Y at (612, 345)**; (the first three counts = x digits, the last three = z digits; the player must spot "Measure" and "Stage right/front" direction hints). Intended solve: the player counts words; P3 says "three and three".
- **Y2 Numbers station -> Cassilda.** The radio (found at the Eye, M1 finale; also tunable from the Surveyor's kit after) broadcasts at **local noon of the real clock ±1 min** and at each in-game true noon when Yellow tier>=1: a female voice reads the **NATO spelling**: *"Tango Hotel Echo / Sierra Hotel Alpha Delta Oscar Whiskey Sierra / Lima Echo November Golf Tango Hotel Echo November"* = **"THE SHADOWS LENGTHEN"** (the line from the song). The last word **LENGTHEN** is the key for Y3.
  Hidden in the broadcast's spectrogram: the **Yellow Sign** (visible with the in-game spectrum tool or by real analysis of the WAV, `public/audio/numbers_noon.wav`).
- **Y3 Act II margin note (P8, Hollow Birch).** Vigenere, key **LENGTHEN**: ciphertext `ELR YBNR VD XJU LBRF LRQ GES JVGI EGRZ. XUP PRZMLV GSEG OL USG L PRZMLV.` -> "THE SIGN IS TWO SUNS AND ALL FIVE RAYS. THE LETTER THAT IS NOT A LETTER." (teaches: glyph 11111 + twin ring.) The player then **draws/enters the Sign** (glyph input, `arg.enterGlyph`) on the **Yellow Sign Stone** to open the Monolith Y performance (M1) and the Drowned Chapel door (M2).
- **Y4 Hidden Monolith Y, true noon, tier>=2, Sign entered:** a **performance** begins: ghost audience applause, the King's robed figure seen across the monolith's ring, the voice recites two public-domain lines; reward **P9** + a coordinates hint to the lake: grid read in the glyph digits on the monolith: `2417 / 1092` -> **M2 Mirror Flats beacon at (2417, 1092)**. The same digits are read aloud in the numbers station after M1 completes.
- **Y5 (M2).** Drowned Chapel bells ring only at noon: **12 tolls**; on tier>=2 days there is a **13th toll**; stand on the correct tile at the 13th (tile = digits from the Y4 grid, reading position). Reward P10. The lake shows a different sky in the reflection: the twin suns, black stars. Mirror Flats: your reflection lags, then wears yellow robes.
- **Y6 (M3).** The Other Surveyor's last camp (P11), his journal reveals he read Act II; the Second Sun event; final choice at P12: **read** (the player becomes the next King's performer: epilogue) or **burn** the pages in the monolith shade (ending where the sun sets for good).
**Meta/secrets for the thread:** console message `Have you seen the Yellow Sign?` after the Sign is first seen; save `_note`; title screen change; local-noon radio; tab title flicker to `NOONTIDE - ?` at real 12:00 for tier>=1.
### 9.5 Other meta secrets (all milestones)
- **Dev console:** on load `console.log` a styled banner "SURVEY OFFICE - FILE 0001" and an unsolved hint; typing `noontide.help()` prints "the Office has no such command"; `noontide.rules()` prints the Rules; `noontide.shadow()` reports the player's shadow state.
- **Data hidden in textures:** the `tex_carved_stone_glyphs` PNG has LSB steganography containing the F2 glyph line (pipeline adds it); `sky_cirrus_atlas` hidden watermark = "LOOK UP".
- **Spectrogram:** `numbers_noon.wav` (see Y2) and `bells_noon.wav` (Sign at 8-12 kHz).
- **Persistence:** (a) visit count modifies the title screen (day-1 = calm dawn; visit 5 = a camp on the horizon; visit 10 = a figure) (b) entities reference past actions ("you answered SHADOW") (c) the Other Surveyor remembers a destroyed camp (d) **real-world local noon trigger:** if the player opens the game within 10 min of real local noon, a bell tolls once and the sky is at 12:00 for 30 s.
- **Companion website:** fictional only ("Survey Office of the Meridian Society"), never imitating real organizations. Design stub in M3.

## 10. Scope
**M1 (vertical slice, ~2x2 km):** Steppe + Wood + Ridge; Surveyor controller w/ 1st/3rd; day cycle, Sunweight, Exposure, Dread; sky/clouds/post stack; revolver + carbine + grenade + lantern; goggles/compass/camera; Noonwife, Hollow Saints, Glarekin; the Three Gnomons chain + Eye finale; Yellow Thread breadcrumbs (P1-P9, Tier 0-2, Y1-Y4); saves + persistence.
**M2:** Mirror Flats + Drowned Chapel Lake; Echo Stag; Y5; Echo footsteps; Other Surveyor sightings; tier 3; crafting/silver; larger world (6x6 km) w/ chunk streaming; audio/spectrogram ARG; companion site stub.
**M3:** Your Own Shadow; The Second Sun events; King in Yellow finale; Other Surveyor payoff; Y6; companion site; New Game+.
