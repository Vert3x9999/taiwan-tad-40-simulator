# `sim_colab/` — Taiwan TAD 40-Scenario Metric Physics & Hardware-Adaptive GPU Solver

## 1. Key Modules
- **`gpu_physics_solver.py` (v4.0 · Hardware-Adaptive GPU Solver & Hyperparameter Optimizer)**:
  - **Automatic Colab Hardware Hierarchy**: **`H100 > A100 > L4 > V100 > T4 > CPU`** — inspects `torch.cuda.get_device_name(0)`, total VRAM, and Compute Capability (`get_device_capability(0)`).
  - **Dynamic Execution Profile Table**:
    | Tier | VRAM & Compute Capability | `batch_size` | `dtype` | `torch.compile` |
    | :--- | :--- | :---: | :---: | :---: |
    | `H100` | `>= 75 GB`, `CC >= 9.0` | `2048` | `bf16` | `True` |
    | `A100` | `>= 38 GB`, `CC >= 8.0` | `1024` | `bf16` | `True` |
    | `L4` | `>= 20 GB`, `CC >= 8.9` | `512` | `bf16` | `True` |
    | `V100` | `>= 14 GB`, `CC >= 7.0` | `256` | `fp16` | `False` |
    | `T4` | `>= 12 GB`, `CC >= 7.5` | `128` | `fp16` | `False` |
    | `CPU` | Vectorized NumPy fallback | `32` | `fp32` | `False` |
  - **Auto OOM Backoff**: Catches `torch.cuda.OutOfMemoryError` and CUDA OOM `RuntimeError`, calls `torch.cuda.empty_cache()`, halves `batch_size` (`max(16, batch_size // 2)`), logs each backoff event, and retries cleanly.
  - **1:1 Metric Integration**: Reads `constants/dimensions.json` and `data/scenarios_40.json` and integrates with `sim_colab/metric_physics.py`.
  - **Two-Stage eHMI & Backoff Hyperparameter Optimization**: Coarse Grid + Gaussian-RBF Surrogate Bayesian refinement over `ehmi_lead_time`, `backoff_jitter`, and `cbf_margin` (`>= 0.08m` hard CBF floor guaranteeing `overlap_count == 0` and `off_road_count == 0`).
  - **Atomic Google Drive Checkpointing**: Persists `checkpoint_progress.json` under `--checkpoint_dir` for seamless resume after Colab disconnects.
- **`TAD_40_Scenarios_GPU_AutoOpt.ipynb`** (synced to `web/public/data/TAD_40_Scenarios_GPU_AutoOpt.ipynb`):
  - Ready-to-upload `nbformat 4` Google Colab notebook with 7 cells:
    1. Overview & 3-step Colab guide
    2. Google Drive mount (`drive.mount('/content/drive')`) & workspace directory setup
    3. Auto dependency check & `pip install -r requirements_colab.txt`
    4. Hardware auto-detection report (`H100/A100/L4/V100/T4/CPU`, VRAM, CC, `batch_size`, `dtype`, `torch.compile`)
    5. Full 40-scenario GPU batch physics sweep + eHMI hyperparameter optimization with Auto OOM Backoff & Drive checkpoint resume
    6. Shapely zero-collision audit summary (`scripts/verify_all_40.py` + inline metric gate)
    7. Export compressed `sample_results.json`, `metrics.csv`, `opt_summary.json`, and Matplotlib comparison chart directly to Google Drive
- **`metric_physics.py`**: 1:1 metric Kinematic Bicycle + IDM + Shapely OBB/CBF trajectory generator for all 40 Taiwan scenarios (`S01`–`S40`).
- **`requirements_colab.txt`**: Colab / local dependency pins (`torch`, `shapely`, `numpy`, `scipy`, `pandas`, `matplotlib`, `tqdm`).

---

## 2. Google Colab 3-Step Execution Guide
1. Open [Google Colab](https://colab.research.google.com/) and upload `sim_colab/TAD_40_Scenarios_GPU_AutoOpt.ipynb` (also downloadable from the web workbench's Open Data section).
2. Choose **Runtime -> Change runtime type -> GPU** (`H100`, `A100`, `L4`, `V100`, or `T4`; CPU-only runtimes automatically fall back to vectorized NumPy).
3. Run Cells 2–7 in order. Outputs (`sample_results.json`, `metrics.csv`, `opt_summary.json`, and `gpu_autoopt_comparison.png`) and checkpoints (`checkpoint_progress.json`) are saved directly to Google Drive under `/content/drive/MyDrive/tad_40_gpu_autoopt/`.

---

## 3. Local CLI Usage (Windows PowerShell 5.1)

### 3.1 Fast Local `--dry_run` Verification (CPU without PyTorch, < 10s)
Runs hardware detection, Auto OOM Backoff self-test, compact hyperparameter optimization, and a 40-scenario × 4-policy zero-collision rollout without modifying `data/sample_results.json` or `web/public/data/sample_results.json`:
```powershell
d:\TAD\.venv\Scripts\python.exe sim_colab\gpu_physics_solver.py --dry_run
```

### 3.2 Full Hardware-Adaptive Sweep with Checkpointing
```powershell
d:\TAD\.venv\Scripts\python.exe sim_colab\gpu_physics_solver.py `
  --episodes 1024 `
  --seed 42 `
  --checkpoint_dir sim_colab\checkpoints `
  --output_dir sim_colab\outputs_gpu_opt
```

### 3.3 Explicit Web Data Export (Preserving 0-Collision Schema)
Only overwrites `data/sample_results.json`, `data/metrics.csv`, and `web/public/data/*` when `--export_web` is explicitly passed:
```powershell
d:\TAD\.venv\Scripts\python.exe sim_colab\gpu_physics_solver.py `
  --episodes 1024 `
  --seed 42 `
  --checkpoint_dir sim_colab\checkpoints `
  --output_dir sim_colab\outputs_gpu_opt `
  --export_web
```
