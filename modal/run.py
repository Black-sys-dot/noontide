#!/usr/bin/env python
"""NOONTIDE asset factory CLI (run with .venv/bin/python modal/run.py <command>).

All work happens in Modal; every stage commits to the Volume `noontide-assets-out` as soon as an asset/stage
finishes. Batches run as a detached cloud job (deployed app + .spawn()), so closing the laptop is safe.

  deploy                        modal deploy (builds/caches images, registers functions)
  start --ids a,b | --priority N | --all   [--stages concept,matte] [--cap 5] [--pick id=k]
                                spawns a detached cloud batch and returns immediately
  status [--run RUN_ID]         progress (reads the Volume; costs nothing)
  sync [--ids a,b]              pull finished assets from the Volume into public/assets/ (re-runnable)
  fetch-concepts --ids a,b      pull concept variants/rgba + auto-pick scores into modal/_work/<id>/
  pick id=k [id=k ...]          choose concept variant (written straight to the Volume)
  spend                         cumulative spend: cloud ledger + modal billing
  stop                          KILL SWITCH: stops the app (all running containers/batches)
  prefetch | sky                one-off weight download | procedural sky HDRs
"""
import argparse
import io
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
MODAL = os.path.join(ROOT, ".venv", "bin", "modal")
APP = "noontide-assets"
VOLNAME = "noontide-assets-out"
HARD_CEILING = 20.0   # absolute project ceiling (account has ~$22)

import modal  # noqa: E402


def vol():
    return modal.Volume.from_name(VOLNAME, create_if_missing=True)


def vread(path):
    try:
        return b"".join(vol().read_file(path))
    except Exception:
        return None


def vjson(path, default=None):
    b = vread(path)
    return json.loads(b) if b else default


def vput(path, data: bytes):
    with vol().batch_upload(force=True) as b:
        b.put_file(io.BytesIO(data), path)


def isdir(e):
    return "DIR" in str(e.type).upper() or int(getattr(e.type, "value", e.type) if not isinstance(e.type, str) else -1) == 2


def dl_dir(remote, local, only_ext=None):
    os.makedirs(local, exist_ok=True)
    n = 0
    v = vol()
    for e in v.listdir(remote, recursive=True):
        if isdir(e):
            continue
        rel = os.path.relpath(e.path, remote.strip("/"))
        dst = os.path.join(local, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, "wb") as f:
            for chunk in v.read_file(e.path):
                f.write(chunk)
        n += 1
    return n


def norm(a):
    return {
        "id": a["id"], "category": a.get("category", ""), "priority": a.get("priority", 9),
        "concept_prompt": a.get("concept_prompt") or a.get("prompt") or a["id"],
        "negative_prompt": a.get("negative_prompt", ""),
        "tri_budget": a.get("tri_budget") or [20000, 6000, 1500],
        "texture_res": a.get("texture_res", 1024),
        "needs_rig": bool(a.get("needs_rig", False)), "rig_type": a.get("rig_type"),
        "animations": a.get("animations", []),
        "real_world_height_m": float(a.get("real_world_height_m") or 1.0),
        "notes": a.get("notes", ""),
    }


def load_assets(args):
    m = json.load(open(args.manifest))
    default_neg = (m.get("meta", {}) if isinstance(m, dict) else {}).get("default_negative", "")
    items = m["assets"] if isinstance(m, dict) else m
    assets = []
    for a in items:
        a = dict(a)
        a.setdefault("negative_prompt", default_neg)
        assets.append(norm(a))
    if args.ids:
        by = {a["id"]: a for a in assets}
        miss = [i for i in args.ids.split(",") if i not in by]
        if miss:
            sys.exit(f"ids not in manifest: {miss}")
        return [by[i] for i in args.ids.split(",")]
    if args.priority is not None:
        return [a for a in assets if a["priority"] <= args.priority]
    if args.all:
        return assets
    sys.exit("select assets with --ids, --priority or --all")


# ---- spend -------------------------------------------------------------------------------------------
def ledger_rows():
    b = vread("/_ledger.jsonl")
    return [json.loads(l) for l in b.decode().splitlines() if l.strip()] if b else []


def write_spend_md(rows):
    per = {}
    for r in rows:
        d = per.setdefault(r["id"], {})
        d[r["stage"]] = d.get(r["stage"], 0) + r["cost_usd"]
    stages = ["concept", "matte", "mesh", "finish"]
    lines = ["# Modal spend ledger", "",
             "Estimates = billed seconds x list price (GPU L40S $1.99/h, CPU $0.0473/core/h + $0.008/GiB/h), booked per asset by the cloud orchestrator.",
             "Authoritative: `modal billing report --for today`. Not included: image builds, Volume storage (free tier), pipeline-dev runs before the ledger existed (see Dev log).", "",
             "| asset | " + " | ".join(stages) + " | total $ |", "|---|" + "---|" * (len(stages) + 1)]
    for i, d in sorted(per.items()):
        lines.append(f"| {i} | " + " | ".join(f"{d.get(s, 0):.3f}" for s in stages) + f" | {sum(d.values()):.3f} |")
    tot = sum(r["cost_usd"] for r in rows)
    lines += ["", f"**Ledger total: ${tot:.2f}**  (project ceiling ${HARD_CEILING:.0f}; account ~$22)", ""]
    notes = os.path.join(HERE, "SPEND_NOTES.md")
    if os.path.exists(notes):
        lines.append(open(notes).read())
    open(os.path.join(HERE, "SPEND.md"), "w").write("\n".join(lines))
    return tot


def dev_spend():
    p = os.path.join(HERE, "SPEND_NOTES.md")
    if not os.path.exists(p):
        return 0.0
    for l in open(p):
        if l.startswith("DEV_TOTAL_USD="):
            return float(l.split("=")[1])
    return 0.0


def cumulative():
    return sum(r["cost_usd"] for r in ledger_rows()) + dev_spend()


# ---- commands --------------------------------------------------------------------------------------------
def sh(cmd):
    return subprocess.run(cmd, cwd=ROOT).returncode


def cmd_deploy(a):
    return sh([MODAL, "deploy", os.path.join(HERE, "deploy.py")])


def cmd_start(a):
    assets = load_assets(a)
    total = cumulative()
    cap = min(float(a.cap), HARD_CEILING)
    print(f"cumulative spend so far (ledger+dev): ${total:.2f}; cap for this batch: ${cap:.2f}; ceiling ${HARD_CEILING}")
    if total >= cap:
        sys.exit("refusing to start: cumulative spend already at/over the cap (raise --cap deliberately).")
    for p in a.pick:
        i, k = p.split("=")
        vput(f"/{i}/concept/pick.json", json.dumps({"k": int(k)}).encode())
    overrides = json.load(open(a.overrides)) if a.overrides else {}
    opts = {"stages": a.stages.split(","), "variants": a.variants, "concept_model": a.concept_model, "seed": a.seed,
            "force": a.force_stage + (["concept", "matte", "mesh", "finish"] if a.force else []),
            "cap_usd": cap, "chunk": a.chunk, "no_texture": a.no_texture, "overrides": overrides}
    run_id = time.strftime("run_%Y%m%d_%H%M%S")
    if a.dry_run:
        print(json.dumps({"run_id": run_id, "ids": [x["id"] for x in assets], "opts": opts}, indent=1))
        return 0
    fn = modal.Function.from_name(APP, "pipeline_batch")
    call = fn.spawn(run_id, assets, opts)
    print(f"spawned detached batch {run_id} ({len(assets)} assets): {[x['id'] for x in assets]}")
    print(f"function call id: {call.object_id}\nSafe to close the laptop. Check:  .venv/bin/python modal/run.py status --run {run_id}")
    return 0


def cmd_status(a):
    v = vol()
    names = sorted(e.path for e in v.listdir("/_status") if e.path.endswith(".json")) if True else []
    if not names:
        print("no runs yet")
        return 0
    path = f"/_status/{a.run}.json" if a.run else names[-1]
    st = vjson(path if path.startswith("/") else "/" + path)
    if not st:
        print("no such run", path)
        return 1
    print(f"{st['run_id']}  state={st['state']}  started={st['started']}  updated={st.get('updated')}  run_cost=${st['run_cost_usd']}")
    if st.get("note") or st.get("error"):
        print("  ", st.get("note") or st.get("error"))
    for i, d in st["assets"].items():
        if i.startswith("_"):
            print("  errors:", d)
            continue
        print(f"  {i:28s}", "  ".join(f"{k}={v}" for k, v in d.items() if not k.endswith("_usd")))
    print(f"cumulative spend (ledger+dev) ${cumulative():.2f}")
    return 0


def cmd_sync(a):
    v = vol()
    out = a.out
    ids = a.ids.split(",") if a.ids else [e.path.strip("/") for e in v.listdir("/") if isdir(e)
                                           and not os.path.basename(e.path).startswith("_")]
    n_tot = 0
    for i in ids:
        try:
            fin = [e for e in v.listdir(f"/{i}/final")]
        except Exception:
            continue
        if not fin:
            continue
        n = dl_dir(f"/{i}/final", os.path.join(out, i))
        n_tot += n
        print(f"synced {i}: {n} files -> {out}/{i}")
    dl = vol().listdir("/_sky") if False else []
    write_spend_md(ledger_rows())
    print("SPEND.md refreshed; total files:", n_tot)
    return 0


def cmd_fetch_concepts(a):
    for i in a.ids.split(","):
        n = dl_dir(f"/{i}/concept", os.path.join(HERE, "_work", i, "concept"))
        print(f"{i}: {n} files -> modal/_work/{i}/concept (v*.png, rgba_v*.png, pick_auto.json)")
    return 0


def cmd_pick(a):
    for p in a.picks:
        i, k = p.split("=")
        vput(f"/{i}/concept/pick.json", json.dumps({"k": int(k)}).encode())
        print("picked", i, k)
    return 0


def cmd_spend(a):
    rows = ledger_rows()
    tot = write_spend_md(rows)
    print(f"ledger ${tot:.2f} + dev ${dev_spend():.2f} = ${tot + dev_spend():.2f}  (ceiling ${HARD_CEILING})")
    sh([MODAL, "billing", "report", "--for", "today", "--resolution", "d"])
    return 0


def cmd_stop(a):
    print("stopping app", APP, "(kills running containers and batches; redeploy with `run.py deploy`)")
    rc = sh([MODAL, "app", "stop", "-y", APP])
    return rc


def cmd_prefetch(a):
    deploy = importlib_run("prefetch")
    return 0


def importlib_run(which):
    import importlib
    from nt.common import app
    if which == "prefetch":
        m = importlib.import_module("nt.prefetch")
        with modal.enable_output(), app.run():
            print(m.prefetch.remote(["zimage_turbo", "hunyuan3d", "dinov2", "birefnet"]))
    elif which == "sky":
        m = importlib.import_module("nt.sky")
        with modal.enable_output(), app.run():
            print(m.sky_batch.remote(["dawn", "noon", "dusk", "night"]))
    elif which == "check-mesh":
        m = importlib.import_module("nt.mesh")
        with modal.enable_output(), app.run():
            print(m.import_check.remote())


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)

    def sel(p):
        p.add_argument("--manifest", default=os.path.join(ROOT, "assets", "manifest.json"))
        p.add_argument("--ids")
        p.add_argument("--priority", type=int)
        p.add_argument("--all", action="store_true")

    sp.add_parser("deploy").set_defaults(f=cmd_deploy)
    p = sp.add_parser("start"); sel(p); p.set_defaults(f=cmd_start)
    p.add_argument("--stages", default="concept,matte,mesh,finish")
    p.add_argument("--variants", type=int, default=4)
    p.add_argument("--concept-model", default="turbo", choices=["turbo", "base"])
    p.add_argument("--seed", type=int, default=1234)
    p.add_argument("--pick", action="append", default=[])
    p.add_argument("--force", action="store_true")
    p.add_argument("--force-stage", action="append", default=[])
    p.add_argument("--overrides")
    p.add_argument("--cap", type=float, default=5.0, help="max cumulative $ (ledger+dev) for this batch; hard ceiling 20")
    p.add_argument("--chunk", type=int, default=5)
    p.add_argument("--no-texture", action="store_true")
    p.add_argument("--dry-run", action="store_true")
    p = sp.add_parser("status"); p.add_argument("--run"); p.set_defaults(f=cmd_status)
    p = sp.add_parser("sync"); p.add_argument("--ids"); p.add_argument("--out", default=os.path.join(ROOT, "public", "assets")); p.set_defaults(f=cmd_sync)
    p = sp.add_parser("fetch-concepts"); p.add_argument("--ids", required=True); p.set_defaults(f=cmd_fetch_concepts)
    p = sp.add_parser("pick"); p.add_argument("picks", nargs="+"); p.set_defaults(f=cmd_pick)
    sp.add_parser("spend").set_defaults(f=cmd_spend)
    sp.add_parser("stop").set_defaults(f=cmd_stop)
    sp.add_parser("prefetch").set_defaults(f=lambda a: importlib_run("prefetch") or 0)
    sp.add_parser("sky").set_defaults(f=lambda a: importlib_run("sky") or 0)
    sp.add_parser("check-mesh").set_defaults(f=lambda a: importlib_run("check-mesh") or 0)
    a = ap.parse_args()
    sys.exit(a.f(a))


if __name__ == "__main__":
    main()
