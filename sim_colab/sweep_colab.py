#!/usr/bin/env python3
"""
Google Colab Batch Sweep Runner with 600-Compute-Unit Protection & Drive Checkpointing (v2.0).

Supports both `deadlock_4way` and high-pressure `market_occlusion` (`normal` / `peak` / custom
pedestrian, scooter, and stall encroachment parameters), with extreme-density `--dry_run` guard
and atomic Google Drive JSONL checkpointing.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import sys
import time
from typing import Any, Dict, List, Optional, Sequence, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from simulator import (  # noqa: E402
    MARKET_PROFILES,
    POLICIES,
    SCENARIOS,
    build_dataset_document,
    make_run_id,
    run_condition,
    save_outputs,
    validate_run_record,
)

TaskSpec = Tuple[str, str, float, float, bool, int, int, float, float, float]


def _worker(task: TaskSpec) -> Dict[str, Any]:
    sc, pol, d_rate, m_rate, ehmi, episodes, seed, pd, sd, se = task
    return run_condition(
        scenario_type=sc,
        policy=pol,
        signal_detect_rate=d_rate,
        signal_misread_rate=m_rate,
        ehmi_enabled=ehmi,
        episodes=episodes,
        seed=seed,
        ped_density=pd,
        scooter_density=sd,
        stall_encroachment=se,
    )


def load_checkpoint(ckpt_path: str) -> Dict[str, Dict[str, Any]]:
    completed: Dict[str, Dict[str, Any]] = {}
    if not os.path.exists(ckpt_path):
        return completed
    with open(ckpt_path, "r", encoding="utf-8") as f:
        for line_no, raw in enumerate(f, start=1):
            raw = raw.strip()
            if not raw:
                continue
            try:
                rec = json.loads(raw)
                validate_run_record(rec)
                completed[rec["run_id"]] = rec
            except Exception as exc:
                print(f"[WARN] Skipping corrupt checkpoint line {line_no}: {exc}")
    return completed


def append_checkpoint(ckpt_path: str, rec: Dict[str, Any]) -> None:
    with open(ckpt_path, "a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n")
        f.flush()
        os.fsync(f.fileno())


def parse_float_list(raw: str) -> List[float]:
    return [round(float(x.strip()), 2) for x in raw.split(",") if x.strip()]


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Resumable Colab Parameter Sweep with 600-Unit Budget & Extreme-Density Guard"
    )
    p.add_argument("--scenario", choices=list(SCENARIOS) + ["all"], default="all")
    p.add_argument("--policy", choices=list(POLICIES) + ["all"], default="all")
    p.add_argument("--market_profile", choices=["normal", "peak", "both"], default="both")
    p.add_argument("--detect_rates", type=str, default="0.30,0.60,0.90")
    p.add_argument("--misread_rates", type=str, default="0.05,0.20,0.35")
    p.add_argument("--ehmi", choices=["0", "1", "both"], default="both")
    p.add_argument("--episodes", type=int, default=100)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument(
        "--dry_run",
        action="store_true",
        help="Run 10 episodes across 4 extreme-stress configs (including 1.0/1.0/1.0 market density)",
    )
    p.add_argument("--checkpoint_dir", type=str, default="./checkpoints")
    p.add_argument("--out_dir", type=str, default="./outputs")
    p.add_argument("--save_every", type=int, default=6)
    p.add_argument("--max_wall_minutes", type=float, default=45.0)
    p.add_argument("--workers", type=int, default=0, help="0 = auto CPU count")
    return p.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = parse_args(argv)
    os.makedirs(args.checkpoint_dir, exist_ok=True)
    os.makedirs(args.out_dir, exist_ok=True)

    scenarios = list(SCENARIOS) if args.scenario == "all" else [args.scenario]
    policies = list(POLICIES) if args.policy == "all" else [args.policy]
    detect_grid = parse_float_list(args.detect_rates)
    misread_grid = parse_float_list(args.misread_rates)
    ehmi_grid = [False, True] if args.ehmi == "both" else [args.ehmi == "1"]
    market_profiles = ["normal", "peak"] if args.market_profile == "both" else [args.market_profile]

    full_tasks: List[TaskSpec] = []
    for sc in scenarios:
        cfgs = [MARKET_PROFILES[m] for m in market_profiles] if sc == "market_occlusion" else [(0.0, 0.0, 0.0)]
        for pd, sd, se in cfgs:
            for pol in policies:
                for d in detect_grid:
                    for m in misread_grid:
                        for ehmi in ehmi_grid:
                            full_tasks.append((sc, pol, d, m, ehmi, max(1, args.episodes), args.seed, pd, sd, se))

    if args.dry_run:
        episodes = 10
        tasks: List[TaskSpec] = [
            ("deadlock_4way", "conservative_wait", 0.30, 0.35, False, episodes, args.seed, 0.0, 0.0, 0.0),
            ("deadlock_4way", "ehmi_intent", 0.30, 0.35, True, episodes, args.seed, 0.0, 0.0, 0.0),
            ("market_occlusion", "conservative_wait", 0.30, 0.35, False, episodes, args.seed, 1.0, 1.0, 1.0),
            ("market_occlusion", "ehmi_intent", 0.30, 0.35, True, episodes, args.seed, 1.0, 1.0, 1.0),
        ]
    else:
        episodes = max(1, args.episodes)
        tasks = full_tasks

    ckpt_path = os.path.join(args.checkpoint_dir, "checkpoint_runs.jsonl")
    completed = load_checkpoint(ckpt_path)

    pending: List[TaskSpec] = []
    for task in tasks:
        rid = make_run_id(task[0], task[1], task[2], task[3], task[4], task[7], task[8], task[9])
        if rid not in completed:
            pending.append(task)

    workers = args.workers if args.workers > 0 else max(1, min(os.cpu_count() or 2, 8))
    print(
        f"[SWEEP] Mode={'DRY_RUN (extreme 1.0/1.0/1.0)' if args.dry_run else 'FULL'} | "
        f"Total={len(tasks)} | Resumed={len(tasks) - len(pending)} | "
        f"Pending={len(pending)} | Episodes/run={episodes} | Workers={workers}"
    )

    t0 = time.monotonic()
    max_wall_sec = max(60.0, args.max_wall_minutes * 60.0)
    newly_done = 0
    stopped_early = False

    out_json = os.path.join(args.out_dir, "results.json")
    out_csv = os.path.join(args.out_dir, "metrics.csv")

    if pending:
        if workers == 1 or len(pending) <= 2:
            for task in pending:
                if (time.monotonic() - t0) >= max_wall_sec:
                    stopped_early = True
                    break
                rec = _worker(task)
                append_checkpoint(ckpt_path, rec)
                completed[rec["run_id"]] = rec
                newly_done += 1
                if newly_done % args.save_every == 0:
                    doc = build_dataset_document(list(completed.values()), episodes=episodes, seed=args.seed)
                    save_outputs(doc, out_json=out_json, out_csv=out_csv)
                    print(f"  [CKPT] Flushed {len(completed)}/{len(tasks)} runs -> {out_json}")
        else:
            with concurrent.futures.ProcessPoolExecutor(max_workers=workers) as ex:
                future_map = {ex.submit(_worker, task): task for task in pending}
                for fut in concurrent.futures.as_completed(future_map):
                    rec = fut.result()
                    append_checkpoint(ckpt_path, rec)
                    completed[rec["run_id"]] = rec
                    newly_done += 1
                    if newly_done % args.save_every == 0:
                        doc = build_dataset_document(list(completed.values()), episodes=episodes, seed=args.seed)
                        save_outputs(doc, out_json=out_json, out_csv=out_csv)
                        print(
                            f"  [CKPT] {len(completed)}/{len(tasks)} runs done "
                            f"({time.monotonic() - t0:.1f}s elapsed)"
                        )
                    if (time.monotonic() - t0) >= max_wall_sec:
                        stopped_early = True
                        for rem in future_map:
                            rem.cancel()
                        break

    ordered_runs = []
    for task in tasks:
        rid = make_run_id(task[0], task[1], task[2], task[3], task[4], task[7], task[8], task[9])
        if rid in completed:
            ordered_runs.append(completed[rid])

    if ordered_runs:
        doc = build_dataset_document(ordered_runs, episodes=episodes, seed=args.seed)
        save_outputs(doc, out_json=out_json, out_csv=out_csv)

    elapsed = time.monotonic() - t0
    print(
        f"[DONE] Finished {newly_done} new runs ({len(ordered_runs)}/{len(tasks)} total) "
        f"in {elapsed:.2f}s. Output: {out_json} & {out_csv}"
    )

    if args.dry_run and newly_done > 0:
        sec_per_ep = elapsed / max(1, newly_done * episodes)
        est_full_min = (sec_per_ep * len(full_tasks) * args.episodes) / 60.0
        print(
            f"[ESTIMATE] Full grid ({len(full_tasks)} configs x {args.episodes} eps) "
            f"projected ~{est_full_min:.1f} min on this runtime."
        )
    if stopped_early:
        print("[BUDGET GUARD] Reached --max_wall_minutes. Re-run the exact command to resume.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
