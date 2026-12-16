SHELL RULES (headless; any other shell command is auto-denied and ENDS your run):
- Use your built-in file tools for all reading and editing. You may VIEW the PNG screenshots.
- The ONLY shell commands allowed, exactly as written, alone, in the foreground:
  `npm run build`
  `node src/fps/enemies/enemies.test.mjs`
  `node scripts/shot.mjs --views none --t 12 --out tools/agy/shots --batch tools/agy/refine_batch.json`
- Your quota is limited: be efficient, make focused edits, and run at most 3 capture rounds.

PROJECT: NOONTIDE, a Three.js r187 + Vite FPS: demo.html; src/demo/demo.js; src/fps/ (fps.js, hud.js, fx.js, config.js); fonts in public/fonts. The style is a sun-bleached "field book": parchment cards, Cormorant Garamond and Courier Prime. Read docs/INTEGRATION.md sections "FPS micro v1", "FPS polish (agy)" and "FPS pose (agy)" first.
Do NOT edit: public/assets/*, tools/* (except writing screenshots into tools/agy/shots), modal/*, src/player/*, the gun's pose numbers in config.js (they were just tuned), or enemy behaviour and damage values. Do not run git.

TASKS (in priority order):
1. TONIC HUD ICON + HEAL EFFECT (the user asked for this). The tonic already exists: Q heals +35 with a 5 s cooldown; see tonic() in src/fps/fps.js and S.tonic for the remaining cooldown.
   - Add a round icon (~56 px) next to the VIGOUR bar, bottom left, in the field-book style:
     - a small glass-vial glyph drawn in inline SVG (warm amber liquid)
     - a "Q" key hint
     - a radial cooldown sweep: a conic-gradient dark overlay shrinking clockwise as the cooldown runs, with the remaining seconds in small Courier text
     - when it becomes ready: a brief golden ring pulse; ready state has a subtle steady glow; while cooling it is dimmed
     - at full vigour, show it ready but muted (no glow)
   - On use:
     - a warm golden-amber edge glow pulse (like the hurt vignette, but soft gold, ~0.6 s)
     - small golden motes rising briefly from the bottom of the screen (CSS or canvas, lightweight)
     - the vigour bar animates its fill up smoothly (~0.4 s) with a brief bright highlight
     - a soft chime via the existing WebAudio sfx helpers if available, otherwise skip
   - Remove the text toast for the tonic, keeping only the "already full" case.
2. VIGOUR BAR: smooth fill animation for damage and heal (lerp). Below 30% vigour, a subtle heartbeat pulse on the bar and a faint pulsing edge darkening.
3. Remove the floating world-space "Shattered" text label that appears over shattered Saints (it looks cheap). Keep the dust and chunks.
4. CROSSHAIR: a small dot with a thin ring that expands slightly on fire and recovers. Hidden in ADS. Keep the existing hit markers.
5. VIEWMODEL LIFE: subtle idle breathing sway, a walk/sprint bob synced to movement speed, a small landing dip. Keep it subtle so it never feels floaty. Don't change the base pose numbers; add on top.
6. SUNWEIGHT METER: add a tiny sun glyph that slowly brightens toward noon, and a gentle pulse while the Noonwife is active.
DEBUG STATES: add `?fpsdbg=tonic` (the tonic just used, ~2.5 s of cooldown left, heal glow visible) and `?fpsdbg=lowhp` (vigour at 20%) to the existing fpsdbg system.
VERIFY: run the capture command and VIEW every PNG in tools/agy/shots (hip, tonic, lowhp, flash, saintshatter, hurt). Fix anything that looks cheap, misaligned, overlapping or broken. Then npm run build and the enemies test must pass. Append a concise file-by-file log to docs/INTEGRATION.md under "FPS refine (agy)".
