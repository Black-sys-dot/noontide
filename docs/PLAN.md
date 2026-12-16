# NOONTIDE: Overall Plan and Micro v1 Scope

*Written 2026-12-15. The full design lives in `docs/GDD.md`, the look in `docs/ART_BIBLE.md` and the tech in `docs/TECH.md`. This file decides **what we build first**, and what we don't.*

---

## 1. The game in one paragraph

An open-world mythic fantasy where **daylight is the danger**. You are the Surveyor, mapping a sun-bleached steppe littered with the bones of dead gods. As the sun rises, things that obey strange rules come out. You survive by knowing the rules (shade, riddles, not looking) more than by shooting. An ARG layer (glyphs, ciphers, shadow puzzles, a numbers-station radio) and a long-running *King in Yellow* thread reward curiosity.

## 2. Everything the full game needs

| Area | What it needs |
|---|---|
| World | 3 regions (Steppe, Whitebirch Wood, Chalk Ridge), later 6x6 km with streaming; landmarks (god bones, monoliths, the hill-figure Eye) |
| Sky and light | Day cycle, sun-driven shadows, "Sunweight" danger meter, shade zones |
| Player | Rig-ready character; walk, jog, sprint, crouch, aim, reload; 1st and 3rd person; kit (compass, goggles, camera, map) |
| Combat | Revolver, carbine, grenade, lantern; hit reactions; ammo |
| Monsters | Noonwife, Hollow Saints, Glarekin (M1); Echo Stag, Your Own Shadow, King in Yellow (later); each needs real animation |
| ARG | Sunscript glyphs, 3 Gnomon shadow puzzles, journals, ciphers, the Eye finale, radio, Yellow Thread breadcrumbs, companion website |
| UI | HUD, field-book journal, map, menus, settings |
| Audio | Wind, footsteps, weapons, monster cues, radio, music stingers |
| Saves | Persistence, flags, real-world noon hooks |

This is **far too much to make good at once**, and the last two days proved it: we spread wide, and nothing reached the quality bar.

## 3. Where we are (honest status)

| Thing | Status |
|---|---|
| Steppe terrain, grass, ground detail, sky, clouds, lighting | ✅ **Good.** The user liked the long shots; close-up ground was improved |
| Landmarks: giant skull, ribs, King in Yellow statue | ✅ **Good** models; placement and lighting need polish |
| Player character | 🔄 **Being rebuilt** on a rig-ready CC0 base (the AI mesh could not deform) |
| Movement feel and camera | 🔄 Being tuned with the rebuild; **unverified with live input** |
| Revolver | ✅ Model OK |
| Carbine | ⚠️ Model OK, oversized when aiming down sights |
| Noonwife, Hollow Saints | ⚠️ Behaviour code works; visuals and motion unverified in play |
| Glarekin | ❌ **Cut from the demo**: no animation |
| ARG code (glyphs, ciphers, sundial, journals) | ⚠️ Code and tests exist; never played end-to-end |
| UI fonts and field-book style | ⚠️ Exists; unverified in play |
| Audio | ❓ Unverified |
| Main game (`index.html`) vs demo (`demo.html`) | Two separate builds; the demo is the better-looking one |

## 4. MICRO v1: the only thing we build next

**Goal:** a **10–15 minute** playable piece, in **one small area**, where every single thing on screen is finished and polished. If it isn't in this list, it isn't in micro v1.

### The experience
1. **Dawn.** You wake at a small camp on the Golden Steppe, in the demo area we already have. You find **Journal 1**, which gives the rules: shade is safety; if she asks, answer.
2. **Morning.** You walk to the **First Gnomon**, a monolith. Its glyph band says *TEN / SIXTY*.
3. **The puzzle.** At 10:00 in game, the monolith's real shadow points at a hidden cache 60 paces away. You find it: **Fragment F1** (Caesar cipher), which decodes to *"THE FIRST WORD IS SHADOW."*
4. **Noon.** The Sunweight rises and the **Noonwife** comes. Survive by reaching shade (the skull, the ribs, the monolith's shadow) or by answering her riddle. You have a revolver, but it only staggers her.
5. **Dusk.** It's safe. On the ridge, the **King in Yellow** stands where nothing stood before. Then the end card: *"The first word is SHADOW."*

### IN scope (and nothing else)
- **Area:** the existing demo zone, about a 300 m radius of the Steppe, bounded naturally (haze, rising ground).
- **Player:** the new base-character Surveyor, **3rd person only**. Walk, jog, sprint, crouch, aim, shoot, reload. Revolver only.
- **Day:** a compressed day of about 12 minutes from dawn to dusk, with a working Sunweight meter and shade detection.
- **Monster:** the **Noonwife only**. She glides by design and has one rule plus counterplay.
- **ARG:** one Gnomon, one cache, one cipher fragment, Journal 1, and the King glimpse as the ending hook.
- **UI:** minimal HUD (Sunweight, ammo), a journal and note reader, pause and settings, the end card.
- **Audio:** wind, footsteps, revolver, Noonwife cue and riddle voice or text, a dusk stinger.
- **Save:** none, beyond remembering that you finished it (localStorage flag).

### OUT of scope for micro v1 (parked, not deleted)
Carbine, grenade, lantern · 1st-person mode · Hollow Saints · Glarekin · Echo Stag · Whitebirch Wood and Chalk Ridge · Gnomons 2 and 3 · the Eye finale · radio and numbers station · Yellow Thread beyond the glimpse · the Other Surveyor · map and camera tools · crafting · the full save system · the companion website · the main `index.html` build (micro v1 grows out of `demo.html`).

### Quality bar (definition of done)
Every item must pass all of these before it ships, verified by the lead personally:
- **Nothing unfinished on screen:** no static creature sliding around, no placeholder art.
- **Characters:** checked from the front, side and 3/4 in every state; no stretching, clipping or floating props.
- **Movement:** feels good with live keyboard and mouse; no foot sliding; smooth camera.
- **Performance:** steady 60 fps on the RTX 4050 at the high tier.
- **A clean playthrough:** start to end card, with no bugs.

## 5. Order of work for micro v1

| # | Step | Gate |
|---|---|---|
| 1 | Player rebuild on the rig-ready base, plus movement feel | **User plays it and approves** |
| 2 | Day cycle compressed, Sunweight meter, shade detection | Captures at dawn, noon and dusk |
| 3 | Noonwife: polish visuals and motion, the riddle encounter, revolver stagger | User plays the encounter |
| 4 | First Gnomon, cache and Fragment F1, Journal 1 and the note reader | The puzzle solved in a test run |
| 5 | Camp at the spawn, King glimpse at dusk, end card | — |
| 6 | Audio pass and minimal HUD | — |
| 7 | Full playthrough, fps check, bug fixing | **User plays the whole micro v1** |

Only after the user approves micro v1 do we pick **v2**, probably one more monster (Hollow Saints) plus the second Gnomon, or the Wood region. Each version adds **one** new thing, made good.

## 6. Rules we work by (learned the hard way)
- **AI-generated 3D meshes** are for things that don't bend: statues, bones, props, rigid accessories. **Anything that animates** gets a rig-ready base mesh.
- **Nothing goes into the game unfinished.** It ships properly or it waits.
- **Verify before handover:** front, side and 3/4 captures, plus live-input feel, before the user sees anything.
- **Modal** is used only for offline asset generation; outputs are saved to Modal Volumes, jobs run detached; the budget ceiling is $20 (spent so far: about $3.40).
- Keep the user's GPU idle when not testing. Never close the user's Firefox: kill only processes we started.

---

## 7. Pivot (2026-12-15, user request): FIRST PERSON for micro v1
- The weekly usage limit is close, so the smallest playable version comes first.
- **Micro v1 is now first person**: no player body on screen. The third-person body rebuild continues in the background and returns later.
- **Gun:** the old AI revolver is replaced with a clean hard-surface revolver modelled in Blender (moving hammer, trigger, cylinder and loading gate; PBR steel, brass and walnut).
- **Shooting:** hitscan, 6 rounds, animated reload, recoil, muzzle flash, impacts, hit markers, ammo HUD.
- **Monsters worth shooting:**
  - **Hollow Saints:** statues that move only when you look away; bullets chip them and they **shatter** into pieces.
  - **Noonwife:** at noon she can only be **staggered**, never killed; get into shade.
- **Loop:** HP, a compressed ~8-minute day with the Sunweight meter, death and retry, and the King at dusk plus the end card.
