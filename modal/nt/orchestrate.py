"""Cloud-side batch orchestrator: runs entirely inside Modal so the laptop can disconnect.
Writes progress to /out/_status/<run_id>.json and a per-asset cost ledger to /out/_ledger.jsonl (both committed)."""
import json
import os
import time

import modal

from .common import VOLS, app, jread, jwrite, out_vol

orch_image = modal.Image.debian_slim(python_version="3.12").add_local_python_source("nt")

TEXTURE_CATS = {"texture", "ground", "material", "tileable"}
PLAIN_CATS = {"sky", "decal"}  # image-only, no tiling/3D (decal: single untiled image + chalk alpha mask)
EST = {"concept": 0.04, "matte": 0.01, "mesh": 0.25, "finish": 0.05}  # per-asset guard estimates ($)


def ledger_rows():
    rows = []
    try:
        for l in open("/out/_ledger.jsonl"):
            rows.append(json.loads(l))
    except FileNotFoundError:
        pass
    return rows


def ledger_add(run_id, stage, aid, cost, secs, gpu):
    with open("/out/_ledger.jsonl", "a") as f:
        f.write(json.dumps({"ts": time.strftime("%Y-%m-%d %H:%M:%S"), "run": run_id, "stage": stage, "id": aid,
                            "gpu": gpu, "seconds": round(secs), "cost_usd": round(cost, 4)}) + "\n")


@app.function(image=orch_image, volumes=VOLS, timeout=4 * 3600, cpu=0.25, memory=512)
def pipeline_batch(run_id: str, assets: list, opts: dict):
    """assets: normalized manifest dicts. opts: stages, variants, concept_model, seed, force(list), cap_usd, chunk"""
    from . import concept, finish, mesh, textures  # registered functions (same deployed app)

    stages = opts.get("stages", ["concept", "matte", "mesh", "finish"])
    force = set(opts.get("force", []))
    cap = float(opts.get("cap_usd", 5.0))
    chunk = int(opts.get("chunk", 5))
    st = {"run_id": run_id, "state": "running", "started": time.strftime("%Y-%m-%d %H:%M:%S"),
          "stages": stages, "assets": {a["id"]: {} for a in assets}, "run_cost_usd": 0.0}

    def push(**kw):
        st.update(kw)
        st["updated"] = time.strftime("%Y-%m-%d %H:%M:%S")
        jwrite(f"/out/_status/{run_id}.json", st)
        out_vol.commit()

    def total():
        return sum(r["cost_usd"] for r in ledger_rows())

    def guard(stage, n):
        need = EST[stage] * n
        if total() + need > cap:
            push(state="aborted_budget", note=f"ledger ${total():.2f} + est ${need:.2f} would exceed cap ${cap:.2f} before {stage}")
            return False
        return True

    def book(stage, res, ids, gpu):
        per = res.get("results", {})
        secs = {i: (per.get(i) or {}).get("seconds", 0) for i in ids}
        ssum = sum(secs.values())
        for i in ids:
            share = (secs[i] / ssum) if ssum > 0 else 1.0 / len(ids)
            c = res["cost_usd"] * share
            ledger_add(run_id, stage, i, c, res.get("billed_s_est", 0) * share, gpu)
            st["assets"][i][stage] = "error: " + per[i]["error"] if (per.get(i) or {}).get("error") else "done"
            st["assets"][i][stage + "_usd"] = round(c, 4)
            st["run_cost_usd"] = round(st["run_cost_usd"] + c, 4)
        out_vol.commit()

    is_plain = lambda a: a["category"] in PLAIN_CATS or a["id"].startswith(("decal_", "sky_"))  # noqa: E731
    cards = [a for a in assets if a["category"] == "billboard"]   # concept+matte only -> RGBA card atlas (no mesh)
    objs = [a for a in assets if a["category"] not in TEXTURE_CATS | PLAIN_CATS | {"billboard"} and not is_plain(a)]
    texs = [a for a in assets if a["category"] in TEXTURE_CATS and not is_plain(a)]
    plain = [a for a in assets if is_plain(a)]
    try:
        push()
        if "concept" in stages:
            jobs = [{"id": a["id"], "prompt": a["concept_prompt"], "negative_prompt": a["negative_prompt"],
                     "n": opts.get("variants", 4), "seed": opts.get("seed", 1234), "suffix": ""} for a in objs + cards]
            jobs += [{"id": a["id"], "prompt": a["concept_prompt"], "negative_prompt": a["negative_prompt"], "n": 1,
                      "seed": opts.get("seed", 1234), "suffix": "",
                      "size": 2048 if a["texture_res"] >= 2048 else 1024} for a in texs + plain]
            for i in range(0, len(jobs), chunk):
                part = jobs[i:i + chunk]
                if not guard("concept", len(part)):
                    return st
                r = concept.concept_batch.remote(part, opts.get("concept_model", "turbo"), "concept" in force)
                book("concept", r, [j["id"] for j in part], "L40S")
                push()
            if texs or plain:
                if guard("matte", len(texs + plain)):
                    r = textures.texture_post.remote([a["id"] for a in texs + plain], "concept" in force,
                                                     [a["id"] for a in plain])
                    book("finish", r | {"results": {}}, [a["id"] for a in texs + plain], "cpu")
                    push()
        ids = [a["id"] for a in objs]
        cids = [a["id"] for a in cards]
        if "matte" in stages and cids:
            r = concept.matte_batch.remote(cids, "matte" in force)
            book("matte", r, cids, "cpu")
            r = textures.card_post.remote(cids, "matte" in force or "finish" in force)
            book("finish", r | {"results": {}}, cids, "cpu")
            push()
        if "matte" in stages and ids:
            if not guard("matte", len(ids)):
                return st
            parts = [ids[i:i + 3] for i in range(0, len(ids), 3)]  # parallel chunks: one call per 3 assets stays well under the 900s timeout
            for part, r in zip(parts, concept.matte_batch.map(parts, kwargs={"force": "matte" in force})):
                book("matte", r, part, "cpu")
            push()
        if "mesh" in stages and ids:
            ready = [i for i in ids if "error" not in str(st["assets"][i].get("concept", ""))]
            for i in range(0, len(ready), chunk):
                part = ready[i:i + chunk]
                if not guard("mesh", len(part)):
                    return st
                r = mesh.mesh_batch.remote([{"id": x, "seed": opts.get("seed", 1234)} for x in part],
                                           "mesh" in force, not opts.get("no_texture", False))
                book("mesh", r, part, "L40S")
                push()
        if "finish" in stages and ids:
            out_vol.reload()
            ready = [a for a in objs if os.path.exists(f"/out/{a['id']}/mesh/done.json")]
            if ready and guard("finish", len(ready)):
                for a in ready:
                    a["overrides"] = opts.get("overrides", {}).get(a["id"], {})
                for r in finish.finish_asset.map(ready, kwargs={"force": "finish" in force}, return_exceptions=True):
                    if isinstance(r, Exception):
                        st["assets"].setdefault("_errors", {})["finish"] = repr(r)
                        continue
                    if r.get("skipped"):
                        st["assets"][r["id"]]["finish"] = "skipped"
                        continue
                    ledger_add(run_id, "finish", r["id"], r["cost_usd"], r["billed_s_est"], "cpu")
                    st["assets"][r["id"]]["finish"] = "done" + (" (rigged)" if r.get("rigged") else "")
                    st["assets"][r["id"]]["finish_usd"] = round(r["cost_usd"], 4)
                    st["run_cost_usd"] = round(st["run_cost_usd"] + r["cost_usd"], 4)
                    push()
        push(state="complete", ledger_total_usd=round(total(), 4))
    except Exception as ex:
        push(state="failed", error=repr(ex))
        raise
    return st
