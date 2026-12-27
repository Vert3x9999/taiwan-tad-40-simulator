# AGENTS.md — Taiwan TAD 40-Scenario Simulator Autonomous QA & Engineering Protocol

> This repository enforces a **Self-Learning Closed-Loop QA Protocol**. Every coding agent operating in this workspace MUST follow the rules below without exception.

---

## 1. Mandatory Pre-Work Reading (Before Touching Any Code)
Before planning or editing any 3D scene, road geometry, physics solver, trajectory, or frontend UI file, you **MUST** read:
1. [`docs/QA_REGRESSION_LEDGER.md`](./docs/QA_REGRESSION_LEDGER.md) (`REG-001` through latest `REG-NNN` in **新增回歸紀錄（Self-Learned）**)
2. [`docs/TW_ROAD_ENGINEERING_SPEC.md`](./docs/TW_ROAD_ENGINEERING_SPEC.md) (10 Non-Negotiable Taiwan Road Engineering Rules + 2025 Tesla Model Y `4.79m × 1.92m × 1.62m` 1:1 metric anchor)
3. [`docs/CURRENT_40_AUDIT.md`](./docs/CURRENT_40_AUDIT.md) (latest 40-scenario baseline/regression audit report, when present)

---

## 2. Hard Prohibitions (Zero Tolerance — Violation = Immediate Fail)
- **NO single-case hacks / overfitting**: Never hardcode special-case bypasses to make one scenario pass while leaving the underlying root cause broken.
- **NO deleting or weakening assertions**: Never remove checks, comment out gates, widen tolerances, or lower thresholds in `scripts/verify_all_40.py` or `web/scripts/qa_all_40_autoloop.mjs` to force a green build.
- **NO faking data or screenshots**: Never hardcode fake metrics, mock outputs, or reuse stale screenshots. Missing required fields MUST be reported honestly as `FAIL` or `WARN`.
- **NO touching `main` without explicit authorization**: Always work on the designated feature branch (e.g. `feat/polish-sprint-1-4`). Never pass `--prod` to Vercel unless explicitly instructed.

---

## 3. Mandatory Verification Pipeline (After Any Code/Data Change)
After making any change to physics, data, 3D scene, or UI, you **MUST** execute the full 4-stage pipeline in order:

```powershell
# 1. Backend 40-scenario metric physics, road-engineering & ledger gate (outputs reports/verify_all_40.json)
d:\TAD\.venv\Scripts\python.exe d:\TAD\scripts\verify_all_40.py

# 2. Frontend TypeScript check & production build
Set-Location d:\TAD\web; npx.cmd tsc --noEmit; npm.cmd run build

# 3. Headless Playwright 40-scenario DOM/Runtime/Scene audit & mid+end captures (outputs reports/qa_all_40_dom.json)
Set-Location d:\TAD; node web\scripts\qa_all_40_autoloop.mjs

# 4. Generate 5 labeled 4x2 Contact Sheets (sheet_01_S01_S08.jpg .. sheet_05_S33_S40.jpg)
d:\TAD\.venv\Scripts\python.exe d:\TAD\scripts\make_contact_sheets.py
```

---

## 4. Mandatory Visual Self-Review (5 Contact Sheets + Targeted Close-Ups)
1. Visually inspect **ALL 5** generated `4×2` Contact Sheets (`reports/contact_sheets/sheet_01_S01_S08.jpg` through `sheet_05_S33_S40.jpg`) cell-by-cell (`mid` and `end` frames for all 40 scenarios).
2. For any cell showing a suspicious visual artifact (marking misalignment, wrong traffic light, clipping, lighting mismatch, floating prop, truncated UI, unfinished ego), immediately capture a **high-resolution close-up** of that specific scenario (`--only=SXX --hires`) and inspect it closely before deciding the fix.

---

## 5. Bounded Self-Repair Loop (Maximum 3 Iterations Per Request)
- Within a single user request, run at most **3 automated repair-and-reverify iterations**:
  - After each iteration that resolves defects and improves/passes verification, create a clean incremental `git commit` on the feature branch.
  - If any defect remains unresolved after iteration 3, **STOP** — never spin indefinitely. Honestly report every remaining failure, its evidence, and recommended next steps in the final summary and `docs/CURRENT_40_AUDIT.md`.

---

## 6. Self-Learning Ledger Rule (`REG-027+`)
Whenever the visual review, DOM check, or physics verifier discovers a **new** defect class not already covered by `REG-001`–`REG-026`:
1. Immediately append a new row (`REG-027`, `REG-028`, …) under `## 新增回歸紀錄（Self-Learned）` in [`docs/QA_REGRESSION_LEDGER.md`](./docs/QA_REGRESSION_LEDGER.md) documenting the symptom, root cause, permanent invariant rule, and automated check.
2. Add a corresponding programmatic assertion to `scripts/verify_all_40.py` and/or `web/scripts/qa_all_40_autoloop.mjs` so that defect class can never silently regress in future iterations.
