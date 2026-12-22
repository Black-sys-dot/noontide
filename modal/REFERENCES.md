# Making assets from your own reference images

## What a good reference looks like (all types)
- One subject, whole, not cut off by the frame, filling most of it. 1024 px or more on the longest side.
- Plain, flat background that contrasts with the subject, or a transparent PNG/WEBP (its alpha is used as is).
- Soft even light. Shadows, rim light and glows get painted into the texture for good.
- No text, labels, arrows, ground, pedestal, hands holding it, or second object. Loose particles and thin floating parts come out badly.
- A slight three-quarter front view shows the most shape. The back and hidden sides are invented by the model.

| type (`--category`) | tips |
|---|---|
| character, monster | full body with both feet, standing, A-pose with arms clear of the body, legs apart, empty hands (give weapons as separate references) |
| weapon | full side profile or slight 3/4 showing the whole silhouette, barrel/blade not foreshortened, no hand |
| prop | 3/4 view from slightly above; thin parts (ropes, wires, antennae) should be thickened in the art |
| rock, structure, landmark, bone | 3/4 view, clear big forms; openings and arches seen at an angle so depth is readable |
| plant, cloth | solid clumps work, single thin leaves and strands do not |

Texture, sky, decal and billboard assets are not supported by this route.

## Commands (run from the project root)
Existing manifest id (size and budget come from `assets/manifest.json`):

    .venv/bin/python modal/run.py ref --id brass_revolver --image ~/refs/revolver.png
    .venv/bin/python modal/run.py start --ids brass_revolver --stages matte,mesh,finish --cap <$>

New id (stored in `modal/ref_assets.json`; `--height` in metres is required):

    .venv/bin/python modal/run.py ref --id old_lantern --image lantern.jpg --category prop --height 0.4 --tris 8000
    .venv/bin/python modal/run.py start --ids old_lantern --stages matte,mesh,finish --cap <$>

One view cut out of a sheet (`--crop x,y,w,h`, pixels of the upright image):

    .venv/bin/python modal/run.py ref --id old_lantern --image sheet.png --crop 0,0,1024,1536

Several views (only `front` is used, the model is single-view; the others are just stored):

    .venv/bin/python modal/run.py ref --id old_lantern --image f.png b.png --views front,back

Then:

    .venv/bin/python modal/run.py status
    .venv/bin/python modal/run.py sync --ids old_lantern        # -> public/assets/old_lantern/  (--out DIR for elsewhere)

## Notes
- `--cap` is cumulative project spend: take the number from `run.py spend` and add about $0.40 per asset
  (the guard wants that headroom; the real cost is about $0.15).
- Always keep `matte` before `mesh` in `--stages`, also for transparent images (it is a no-op for them).
- A new reference automatically rebuilds mesh and finish; no `--force-stage` needed.
  To retry the same reference with another seed: add `--seed 7 --force-stage mesh --force-stage finish`.
- To go back to a text concept: `start --ids X --stages concept,matte,mesh,finish --force-stage concept`.
- Wrong facing: `--stages finish --force-stage finish --overrides f.json` with `{"X": {"yaw_deg": 0}}`.
- character, monster and landmark get at least 60k/20k/6k triangles and 2048 textures. Nothing is rigged for new ids.
- After changing anything in `modal/nt/`, run `run.py deploy` first.
