#!/usr/bin/env python3
"""
Taiwan TAD Colab Results Validator & Atomic Sync Tool.

Supports:
  --input <dir>  : Source directory containing Colab outputs (sample_results.json,
                   metrics.csv, and optionally scenarios_40.json, scenarios_index.json,
                   road_geometries.json, trajectories/S01..S40.json).
  --dry-run      : Validates current web/public/data/ (or --input <dir> if given)
                   WITHOUT mutating any repository files.

Hard gates enforced before any atomic overwrite:
  1. JSON/CSV schema validation across all 40 scenarios (S01..S40) x 4 policies (160 runs)
  2. Strict ZERO NaN / Inf / -Inf scan across all numeric values in JSON & CSV
  3. Strict ZERO CJK characters in any *_en field
  4. overlap_count == 0 and off_road_count == 0 across all 160 runs
  5. Double-check via scripts/verify_all_40.py (atomic rollback if live sync fails verification)
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(r"d:\TAD")
DATA_DIR = ROOT / "data"
WEB_DATA_DIR = ROOT / "web" / "public" / "data"
VERIFY_SCRIPT = ROOT / "scripts" / "verify_all_40.py"

EXPECTED_CODES = {f"S{i:02d}" for i in range(1, 41)}
EXPECTED_POLICIES = {"fixed_priority", "conservative_wait", "cost_backoff", "ehmi_intent"}
REQUIRED_RUN_KEYS = {
    "code",
    "policy",
    "deadlock_rate",
    "mean_recovery_sec",
    "p95_wait_sec",
    "min_ttc_sec",
    "overlap_count",
    "off_road_count",
}
REQUIRED_CSV_COLUMNS = {
    "code",
    "policy",
    "deadlock_rate",
    "mean_recovery_sec",
    "p95_wait_sec",
    "min_ttc_sec",
    "overlap_count",
    "off_road_count",
}
NUMERIC_CSV_COLUMNS = {
    "signal_detect_rate",
    "signal_misread_rate",
    "deadlock_rate",
    "mean_recovery_sec",
    "p95_wait_sec",
    "min_ttc_sec",
    "episodes",
    "overlap_count",
    "off_road_count",
}
OPTIONAL_SYNC_FILES = [
    "scenarios_40.json",
    "scenarios_index.json",
    "road_geometries.json",
]
CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")


def scan_json_finite_and_cjk(obj: Any, label: str, path: str = "") -> tuple[int, list[str]]:
    """Verify every float/int is finite (no NaN/Inf) and every *_en field has zero CJK."""
    checked_nums = 0
    errors: list[str] = []
    if isinstance(obj, bool):
        return 0, errors
    if isinstance(obj, (int, float)):
        checked_nums += 1
        if not math.isfinite(float(obj)):
            errors.append(f"{label}:{path} non-finite numeric value: {obj!r}")
    elif isinstance(obj, dict):
        for k, v in obj.items():
            sub = f"{path}.{k}" if path else str(k)
            if isinstance(k, str) and k.endswith("_en") and isinstance(v, str):
                m = CJK_RE.search(v)
                if m:
                    errors.append(f"{label}:{sub} contains CJK '{m.group(0)}' in {v!r}")
            c, e = scan_json_finite_and_cjk(v, label, sub)
            checked_nums += c
            errors.extend(e)
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            c, e = scan_json_finite_and_cjk(item, label, f"{path}[{idx}]")
            checked_nums += c
            errors.extend(e)
    return checked_nums, errors


def load_strict_json(path: Path) -> Any:
    def _reject_const(tok: str) -> Any:
        raise ValueError(f"Invalid non-finite JSON token '{tok}' in {path}")

    with path.open("r", encoding="utf-8") as f:
        return json.load(f, parse_constant=_reject_const)


def validate_sample_results(json_path: Path) -> tuple[int, int, list[str]]:
    errors: list[str] = []
    if not json_path.exists():
        return 0, 0, [f"Missing required file: {json_path}"]
    try:
        data = load_strict_json(json_path)
    except Exception as exc:
        return 0, 0, [f"Failed to parse {json_path}: {exc}"]

    if not isinstance(data, dict) or not isinstance(data.get("runs"), list):
        return 0, 0, [f"{json_path}: top-level object must contain list 'runs'"]

    num_cnt, scan_errs = scan_json_finite_and_cjk(data, json_path.name)
    errors.extend(scan_errs[:20])

    runs = data["runs"]
    pairs_seen: set[tuple[str, str]] = set()
    for idx, row in enumerate(runs):
        if not isinstance(row, dict):
            errors.append(f"{json_path.name}: runs[{idx}] is not an object")
            continue
        missing = REQUIRED_RUN_KEYS - set(row.keys())
        if missing:
            errors.append(f"{json_path.name}: runs[{idx}] missing keys {sorted(missing)}")
            continue
        code = str(row["code"])
        pol = str(row["policy"])
        pairs_seen.add((code, pol))
        if int(row.get("overlap_count", 0)) != 0:
            errors.append(f"{json_path.name}: {code}/{pol} overlap_count={row['overlap_count']} != 0")
        if int(row.get("off_road_count", 0)) != 0:
            errors.append(f"{json_path.name}: {code}/{pol} off_road_count={row['off_road_count']} != 0")

    expected_pairs = {(c, p) for c in EXPECTED_CODES for p in EXPECTED_POLICIES}
    missing_pairs = sorted(expected_pairs - pairs_seen)
    if missing_pairs:
        errors.append(
            f"{json_path.name}: missing {len(missing_pairs)} (code, policy) pairs, e.g. {missing_pairs[:5]}"
        )
    return len(runs), num_cnt, errors


def validate_metrics_csv(csv_path: Path) -> tuple[int, int, list[str]]:
    errors: list[str] = []
    if not csv_path.exists():
        return 0, 0, [f"Missing required file: {csv_path}"]

    rows_count = 0
    num_checked = 0
    pairs_seen: set[tuple[str, str]] = set()

    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        fieldnames = set(reader.fieldnames or [])
        missing_cols = REQUIRED_CSV_COLUMNS - fieldnames
        if missing_cols:
            return 0, 0, [f"{csv_path.name}: missing CSV columns {sorted(missing_cols)}"]

        for r_idx, row in enumerate(reader, start=2):
            rows_count += 1
            code = str(row.get("code", "")).strip()
            pol = str(row.get("policy", "")).strip()
            pairs_seen.add((code, pol))

            for col in NUMERIC_CSV_COLUMNS:
                if col in row and row[col] not in (None, ""):
                    try:
                        val = float(row[col])
                        num_checked += 1
                        if not math.isfinite(val):
                            errors.append(f"{csv_path.name}: line {r_idx} col '{col}' non-finite: {row[col]!r}")
                    except ValueError:
                        errors.append(f"{csv_path.name}: line {r_idx} col '{col}' non-numeric: {row[col]!r}")

            for col, val in row.items():
                if isinstance(col, str) and col.endswith("_en") and isinstance(val, str):
                    m = CJK_RE.search(val)
                    if m:
                        errors.append(f"{csv_path.name}: line {r_idx} col '{col}' contains CJK '{m.group(0)}'")

            try:
                if int(float(row.get("overlap_count", "0"))) != 0:
                    errors.append(f"{csv_path.name}: line {r_idx} {code}/{pol} overlap_count != 0")
                if int(float(row.get("off_road_count", "0"))) != 0:
                    errors.append(f"{csv_path.name}: line {r_idx} {code}/{pol} off_road_count != 0")
            except ValueError:
                pass

    expected_pairs = {(c, p) for c in EXPECTED_CODES for p in EXPECTED_POLICIES}
    missing_pairs = sorted(expected_pairs - pairs_seen)
    if missing_pairs:
        errors.append(
            f"{csv_path.name}: missing {len(missing_pairs)} (code, policy) rows, e.g. {missing_pairs[:5]}"
        )
    return rows_count, num_checked, errors


def atomic_copy_file(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".sync_tmp")
    shutil.copy2(src, tmp)
    os.replace(tmp, dst)


def run_verify_all_40() -> tuple[int, str]:
    proc = subprocess.run(
        [sys.executable, str(VERIFY_SCRIPT)],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
    )
    out = (proc.stdout or "") + ("\n" + proc.stderr if proc.stderr else "")
    return proc.returncode, out


def backup_targets(backup_dir: Path, rel_files: list[Path]) -> None:
    for root_name, base_dir in (("data", DATA_DIR), ("web_public_data", WEB_DATA_DIR)):
        for rel in rel_files:
            src = base_dir / rel
            if src.exists():
                dst = backup_dir / root_name / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)


def restore_backup(backup_dir: Path, rel_files: list[Path]) -> None:
    for root_name, base_dir in (("data", DATA_DIR), ("web_public_data", WEB_DATA_DIR)):
        for rel in rel_files:
            bak = backup_dir / root_name / rel
            if bak.exists():
                atomic_copy_file(bak, base_dir / rel)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Validate Colab simulation outputs (40/40, zero NaN/Inf) and atomically sync to data/ & web/public/data/."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=None,
        help="Input directory containing Colab outputs (defaults to web/public/data in --dry-run mode).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate target files and run scripts/verify_all_40.py without mutating any files.",
    )
    parser.add_argument(
        "--backup-dir",
        type=Path,
        default=None,
        help="Optional backup directory path for live sync rollback safety.",
    )
    args = parser.parse_args()

    if args.input is None:
        if args.dry_run:
            input_dir = WEB_DATA_DIR
        else:
            print("ERROR: --input <dir> is required unless --dry-run is specified.")
            return 2
    else:
        input_dir = args.input.resolve()

    if not input_dir.exists() or not input_dir.is_dir():
        print(f"ERROR: Input directory does not exist: {input_dir}")
        return 1

    print("=" * 88)
    print(f"TAD COLAB RESULTS SYNC & VALIDATOR ({'DRY-RUN' if args.dry_run else 'LIVE SYNC'})")
    print(f"Input directory : {input_dir}")
    print("=" * 88)

    all_errors: list[str] = []

    # 1. Validate sample_results.json
    sr_path = input_dir / "sample_results.json"
    sr_runs, sr_nums, sr_errs = validate_sample_results(sr_path)
    all_errors.extend(sr_errs)
    print(f"[CHECK] sample_results.json : runs={sr_runs}/160, finite_nums={sr_nums}, errors={len(sr_errs)}")

    # 2. Validate metrics.csv
    csv_path = input_dir / "metrics.csv"
    csv_rows, csv_nums, csv_errs = validate_metrics_csv(csv_path)
    all_errors.extend(csv_errs)
    print(f"[CHECK] metrics.csv         : rows={csv_rows}/160, finite_nums={csv_nums}, errors={len(csv_errs)}")

    # 3. Validate any optional JSON/trajectory files present in input_dir
    rel_sync_files: list[Path] = [Path("sample_results.json"), Path("metrics.csv")]
    for fname in OPTIONAL_SYNC_FILES:
        opt_p = input_dir / fname
        if opt_p.exists():
            try:
                payload = load_strict_json(opt_p)
                c_num, c_err = scan_json_finite_and_cjk(payload, fname)
                all_errors.extend(c_err[:15])
                print(f"[CHECK] {fname:<20}: finite_nums={c_num}, errors={len(c_err)}")
                rel_sync_files.append(Path(fname))
            except Exception as exc:
                all_errors.append(f"{fname}: parse error: {exc}")

    traj_dir = input_dir / "trajectories"
    if traj_dir.exists() and traj_dir.is_dir():
        traj_checked = 0
        traj_nums = 0
        traj_errs: list[str] = []
        for idx in range(1, 41):
            code = f"S{idx:02d}"
            tp = traj_dir / f"{code}.json"
            if tp.exists():
                try:
                    t_payload = load_strict_json(tp)
                    tn, te = scan_json_finite_and_cjk(t_payload, f"trajectories/{code}.json")
                    traj_nums += tn
                    traj_errs.extend(te[:5])
                    traj_checked += 1
                    rel_sync_files.append(Path("trajectories") / f"{code}.json")
                except Exception as exc:
                    traj_errs.append(f"trajectories/{code}.json: parse error: {exc}")
        all_errors.extend(traj_errs[:20])
        print(f"[CHECK] trajectories/*.json : files={traj_checked}/40, finite_nums={traj_nums}, errors={len(traj_errs)}")

    if all_errors:
        print("\n[VALIDATION ERRORS]")
        for err in all_errors[:25]:
            print(f"  - {err}")
        print("RESULT: VALIDATION FAILED (no files modified)")
        return 1

    # 4. Dry-run: invoke verify_all_40.py without modifying any files
    if args.dry_run:
        print("[VERIFY] Running scripts/verify_all_40.py (read-only dry-run)...")
        rc, out = run_verify_all_40()
        tail_lines = [ln for ln in out.strip().splitlines() if ln.strip()][-12:]
        for ln in tail_lines:
            print(f"  | {ln}")
        if rc != 0:
            print("RESULT: DRY-RUN FAILED (verify_all_40.py returned non-zero)")
            return rc
        print("RESULT: DRY-RUN PASS (0 NaN/Inf, 40/40 schema & verify_all_40.py PASS, 0 files mutated)")
        return 0

    # 5. Live atomic sync with backup & rollback
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    backup_dir = args.backup_dir.resolve() if args.backup_dir else (DATA_DIR / "_backups" / f"backup_{ts}")
    print(f"[BACKUP] Saving backup to {backup_dir} ...")
    backup_targets(backup_dir, rel_sync_files)

    print(f"[SYNC] Atomically writing {len(rel_sync_files)} file(s) to data/ and web/public/data/ ...")
    for rel in rel_sync_files:
        src = input_dir / rel
        atomic_copy_file(src, DATA_DIR / rel)
        atomic_copy_file(src, WEB_DATA_DIR / rel)

    print("[VERIFY] Running scripts/verify_all_40.py to double-check synced repository state...")
    rc, out = run_verify_all_40()
    tail_lines = [ln for ln in out.strip().splitlines() if ln.strip()][-12:]
    for ln in tail_lines:
        print(f"  | {ln}")

    if rc != 0:
        print("[ROLLBACK] verify_all_40.py failed! Restoring previous files from backup...")
        restore_backup(backup_dir, rel_sync_files)
        print("RESULT: LIVE SYNC FAILED & ROLLED BACK")
        return rc

    print(f"RESULT: LIVE SYNC PASS ({len(rel_sync_files)} files synced to data/ & web/public/data/, backup at {backup_dir})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
