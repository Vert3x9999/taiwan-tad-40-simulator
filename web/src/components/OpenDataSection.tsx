import { useMemo, useRef, useState } from 'react';
import type { PolicyId, SampleResultRow } from '../types/tad';

interface OpenDataSectionProps {
  runs: SampleResultRow[];
  disclaimer?: string;
  onInspectRun: (code: string, policy: PolicyId) => void;
}

interface ParsedEvidenceRow {
  scenarioCode: string;
  policy: string;
  observedDeadlock?: number;
  observedRecovery?: number;
  notes?: string;
}

interface ReconciliationResult {
  fileName: string;
  totalRows: number;
  matchedCount: number;
  meanDeadlockDelta: number | null;
  meanRecoveryDelta: number | null;
  details: {
    code: string;
    policy: string;
    simDeadlock: number | null;
    obsDeadlock: number | null;
    simRecovery: number | null;
    obsRecovery: number | null;
    status: 'matched' | 'unmatched';
  }[];
}

const DOWNLOADS = [
  {
    label: 'sample_results.json',
    href: '/data/sample_results.json',
    meta: '160 benchmark runs',
  },
  {
    label: 'metrics.csv',
    href: '/data/metrics.csv',
    meta: 'Tabular KPI export',
  },
  {
    label: 'predictions_freeze.json',
    href: '/data/predictions_freeze.json',
    meta: 'Pre-registered hypotheses',
  },
  {
    label: 'evidence_log.template.csv',
    href: '/data/evidence_log.template.csv',
    meta: 'Sim-to-Real template',
  },
  {
    label: 'TAD_40_Scenarios_GPU_AutoOpt.ipynb',
    href: '/data/TAD_40_Scenarios_GPU_AutoOpt.ipynb',
    meta: 'Colab H100/A100/L4/T4',
  },
];

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function parseEvidenceCsv(text: string): ParsedEvidenceRow[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());

  const findIdx = (candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const codeIdx = findIdx(['scenario_code', 'scenario', 'code']);
  const policyIdx = findIdx(['policy', 'strategy']);
  const deadlockIdx = findIdx(['deadlock', 'stall_rate']);
  const recoveryIdx = findIdx(['recovery', 'wait_sec', 'delay']);
  const notesIdx = findIdx(['note', 'observation', 'source']);

  const parsed: ParsedEvidenceRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const rawCode = (codeIdx >= 0 ? cols[codeIdx] : cols[0]) ?? '';
    const matchCode = rawCode.toUpperCase().match(/S\d{2}/)?.[0] ?? rawCode.toUpperCase();
    if (!matchCode) continue;

    const policy = (policyIdx >= 0 ? cols[policyIdx] : '') || 'ehmi_intent';
    const dVal = deadlockIdx >= 0 ? parseFloat(cols[deadlockIdx]) : NaN;
    const rVal = recoveryIdx >= 0 ? parseFloat(cols[recoveryIdx]) : NaN;

    parsed.push({
      scenarioCode: matchCode,
      policy: policy.trim(),
      observedDeadlock: Number.isFinite(dVal) ? dVal : undefined,
      observedRecovery: Number.isFinite(rVal) ? rVal : undefined,
      notes: notesIdx >= 0 ? cols[notesIdx] : undefined,
    });
  }
  return parsed;
}

export function OpenDataSection({
  runs,
  disclaimer,
  onInspectRun,
}: OpenDataSectionProps) {
  const [query, setQuery] = useState('');
  const [policyFilter, setPolicyFilter] = useState<'all' | PolicyId>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'official' | 'research'>('all');

  const [dragActive, setDragActive] = useState(false);
  const [reconciliation, setReconciliation] = useState<ReconciliationResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredRuns = useMemo(() => {
    const q = query.trim().toLowerCase();
    return runs.filter((r) => {
      if (policyFilter !== 'all' && r.policy !== policyFilter) return false;
      if (scopeFilter === 'official' && !r.is_official_scope) return false;
      if (scopeFilter === 'research' && r.is_official_scope) return false;
      if (q) {
        const hay = `${r.code} ${r.name} ${r.template_id} ${r.policy}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [runs, query, policyFilter, scopeFilter]);

  const reconcileCsvText = (fileName: string, text: string) => {
    try {
      const parsed = parseEvidenceCsv(text);
      if (parsed.length === 0) {
        setParseError('No valid evidence rows found in CSV.');
        setReconciliation(null);
        return;
      }
      setParseError(null);

      let matchedCount = 0;
      const deadlockDeltas: number[] = [];
      const recoveryDeltas: number[] = [];

      const details = parsed.map((row) => {
        const match =
          runs.find(
            (r) =>
              r.code.toUpperCase() === row.scenarioCode &&
              r.policy.toLowerCase() === row.policy.toLowerCase()
          ) ?? runs.find((r) => r.code.toUpperCase() === row.scenarioCode);

        if (match) {
          matchedCount++;
          if (typeof row.observedDeadlock === 'number') {
            deadlockDeltas.push(Math.abs(row.observedDeadlock - match.deadlock_rate));
          }
          if (typeof row.observedRecovery === 'number') {
            recoveryDeltas.push(Math.abs(row.observedRecovery - match.mean_recovery_sec));
          }
          return {
            code: row.scenarioCode,
            policy: match.policy,
            simDeadlock: match.deadlock_rate,
            obsDeadlock: row.observedDeadlock ?? null,
            simRecovery: match.mean_recovery_sec,
            obsRecovery: row.observedRecovery ?? null,
            status: 'matched' as const,
          };
        }

        return {
          code: row.scenarioCode,
          policy: row.policy,
          simDeadlock: null,
          obsDeadlock: row.observedDeadlock ?? null,
          simRecovery: null,
          obsRecovery: row.observedRecovery ?? null,
          status: 'unmatched' as const,
        };
      });

      const avg = (arr: number[]) =>
        arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

      setReconciliation({
        fileName,
        totalRows: parsed.length,
        matchedCount,
        meanDeadlockDelta: avg(deadlockDeltas),
        meanRecoveryDelta: avg(recoveryDeltas),
        details,
      });
    } catch {
      setParseError('Failed to parse CSV file.');
    }
  };

  const handleFiles = (files: FileList | null) => {
    if (!files || !files[0]) return;
    const file = files[0];
    const reader = new FileReader();
    reader.onload = () => {
      reconcileCsvText(file.name, String(reader.result ?? ''));
    };
    reader.readAsText(file);
  };

  const handleLoadTemplatePreview = async () => {
    try {
      const res = await fetch('/data/evidence_log.template.csv');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      reconcileCsvText('evidence_log.template.csv', text);
    } catch {
      setParseError('Could not load evidence_log.template.csv.');
    }
  };

  return (
    <section id="open-data" className="py-28 lg:py-36">
      <div className="max-w-[1440px] mx-auto px-6 lg:px-10">
        {/* Header */}
        <div className="pb-10 border-b border-[var(--border)] flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <div className="font-mono-tech text-[11px] tracking-[0.18em] text-[var(--text-muted)] uppercase">
              OPEN DATA // REPRODUCIBLE BENCHMARK
            </div>
            <h2 className="font-display text-[clamp(2rem,3.6vw,3.1rem)] text-[var(--text)] mt-3">
              Open Telemetry &amp; Sim-to-Real Verification
            </h2>
          </div>

          <div className="font-mono-tech text-[11px] text-[var(--text-muted)] tabular-nums">
            {runs.length} BENCHMARK RUNS · SHAPELY OBB VERIFIED
          </div>
        </div>

        {/* One-Click Downloads Strip */}
        <div className="py-8 border-b border-[var(--border)]">
          <div className="font-mono-tech text-[10px] tracking-[0.16em] text-[var(--text-muted)] uppercase mb-4">
            DIRECT ARTIFACT DOWNLOADS
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {DOWNLOADS.map((dl) => (
              <a
                key={dl.label}
                href={dl.href}
                download
                className="group border border-[var(--border)] hover:border-[var(--border-strong)] bg-[var(--surface)] p-4 flex flex-col justify-between transition-colors"
              >
                <div className="font-mono-tech text-[11px] text-[var(--text)] break-all leading-relaxed flex items-start justify-between gap-2">
                  <span>{dl.label}</span>
                  <span className="shrink-0 opacity-60 group-hover:opacity-100">↗</span>
                </div>
                <div className="font-mono-tech text-[10px] text-[var(--text-muted)] mt-3">
                  {dl.meta}
                </div>
              </a>
            ))}
          </div>
        </div>

        {/* Filterable 160-Run Table */}
        <div className="py-12 border-b border-[var(--border)]">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
            <div className="flex flex-wrap items-center gap-4 font-mono-tech text-[11px]">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter code / scenario / template..."
                aria-label="Filter benchmark runs"
                className="w-60 bg-transparent border-b border-[var(--border-strong)] py-1 text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--text)]"
              />

              <div className="flex items-center gap-2">
                {(
                  [
                    'all',
                    'fixed_priority',
                    'conservative_wait',
                    'cost_backoff',
                    'ehmi_intent',
                  ] as const
                ).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPolicyFilter(p)}
                    className={`cursor-pointer pb-0.5 border-b transition-colors ${
                      policyFilter === p
                        ? 'text-[var(--text)] border-[var(--text)]'
                        : 'text-[var(--text-muted)] border-transparent hover:text-[var(--text)]'
                    }`}
                  >
                    {p === 'all' ? 'all policies' : p}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {(['all', 'official', 'research'] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setScopeFilter(sc)}
                    className={`cursor-pointer pb-0.5 border-b transition-colors ${
                      scopeFilter === sc
                        ? 'text-[var(--text)] border-[var(--text)]'
                        : 'text-[var(--text-muted)] border-transparent hover:text-[var(--text)]'
                    }`}
                  >
                    {sc === 'all' ? 'all scope' : sc}
                  </button>
                ))}
              </div>
            </div>

            <div className="font-mono-tech text-[11px] text-[var(--text-muted)] tabular-nums">
              SHOWING {filteredRuns.length} / {runs.length} RUNS
            </div>
          </div>

          <div
            data-lenis-prevent
            className="border border-[var(--border)] bg-[var(--surface)] max-h-[460px] overflow-auto tad-scroll"
          >
            <table className="w-full text-left border-collapse font-mono-tech text-[11px] tabular-nums">
              <thead className="sticky top-0 bg-[var(--bg)] border-b border-[var(--border)] text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                <tr>
                  <th className="py-3 px-4 font-normal">CODE</th>
                  <th className="py-3 px-4 font-normal">SCENARIO</th>
                  <th className="py-3 px-4 font-normal">POLICY</th>
                  <th className="py-3 px-4 font-normal text-right">DEADLOCK</th>
                  <th className="py-3 px-4 font-normal text-right">RECOVERY</th>
                  <th className="py-3 px-4 font-normal text-right">P95 WAIT</th>
                  <th className="py-3 px-4 font-normal text-right">MIN TTC</th>
                  <th className="py-3 px-4 font-normal text-right">OVLP / OFF</th>
                </tr>
              </thead>
              <tbody>
                {filteredRuns.map((row) => (
                  <tr
                    key={`${row.code}-${row.policy}-${row.ehmi_enabled ? '1' : '0'}`}
                    onClick={() => onInspectRun(row.code, row.policy)}
                    className="border-b border-[var(--border)] hover:bg-[var(--border)] transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 px-4 text-[var(--text)] whitespace-nowrap">
                      {row.code}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text)] font-sans text-[12px] max-w-[300px] truncate">
                      {row.name}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text-muted)] whitespace-nowrap">
                      {row.policy}
                    </td>
                    <td
                      className="py-2.5 px-4 text-right whitespace-nowrap"
                      style={{
                        color:
                          row.deadlock_rate >= 20 ? 'var(--alert)' : 'var(--text)',
                      }}
                    >
                      {row.deadlock_rate.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 text-right text-[var(--text)] whitespace-nowrap">
                      {row.mean_recovery_sec.toFixed(2)}s
                    </td>
                    <td className="py-2.5 px-4 text-right text-[var(--text)] whitespace-nowrap">
                      {row.p95_wait_sec.toFixed(2)}s
                    </td>
                    <td className="py-2.5 px-4 text-right text-[var(--text)] whitespace-nowrap">
                      {row.min_ttc_sec.toFixed(2)}s
                    </td>
                    <td className="py-2.5 px-4 text-right text-[var(--text-muted)] whitespace-nowrap">
                      {row.overlap_count ?? 0} / {row.off_road_count ?? 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Sim-to-Real CSV Reconciliation Dropzone + Methodology Data Card */}
        <div className="pt-12 grid grid-cols-1 lg:grid-cols-12 gap-10">
          {/* Drag-and-Drop Reconciliation */}
          <div className="lg:col-span-7">
            <div className="flex items-center justify-between mb-4">
              <div className="font-mono-tech text-[10px] tracking-[0.16em] text-[var(--text-muted)] uppercase">
                SIM-TO-REAL RECONCILIATION // EVIDENCE_LOG.CSV
              </div>
              <button
                type="button"
                onClick={handleLoadTemplatePreview}
                className="font-mono-tech text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                [ load template preview ]
              </button>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                handleFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border border-dashed p-8 text-center cursor-pointer transition-colors ${
                dragActive
                  ? 'border-[var(--text)] bg-[var(--surface)]'
                  : 'border-[var(--border-strong)] hover:border-[var(--text)]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
              <div className="font-mono-tech text-[12px] text-[var(--text)]">
                Drop <span className="underline">evidence_log.csv</span> here or click to browse
              </div>
              <div className="font-mono-tech text-[10px] text-[var(--text-muted)] mt-2">
                Parsed 100% client-side · matches scenario_code &amp; policy against simulated KPIs
              </div>
            </div>

            {parseError && (
              <div
                className="mt-3 font-mono-tech text-[11px]"
                style={{ color: 'var(--alert)' }}
              >
                {parseError}
              </div>
            )}

            {reconciliation && (
              <div className="mt-5 border border-[var(--border)] bg-[var(--surface)] p-4 font-mono-tech text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
                  <span className="text-[var(--text)]">
                    FILE: {reconciliation.fileName}
                  </span>
                  <span className="text-[var(--text-muted)] tabular-nums">
                    MATCHED {reconciliation.matchedCount} / {reconciliation.totalRows} ROWS
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-4 py-3 border-b border-[var(--border)]">
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      MEAN DEADLOCK Δ
                    </div>
                    <div className="text-[14px] text-[var(--text)] tabular-nums mt-0.5">
                      {reconciliation.meanDeadlockDelta !== null
                        ? `${reconciliation.meanDeadlockDelta.toFixed(2)}%`
                        : 'N/A'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      MEAN RECOVERY Δ
                    </div>
                    <div className="text-[14px] text-[var(--text)] tabular-nums mt-0.5">
                      {reconciliation.meanRecoveryDelta !== null
                        ? `${reconciliation.meanRecoveryDelta.toFixed(2)}s`
                        : 'N/A'}
                    </div>
                  </div>
                </div>
                <div className="mt-3 max-h-40 overflow-y-auto tad-scroll space-y-1.5">
                  {reconciliation.details.slice(0, 12).map((d, i) => (
                    <div
                      key={`${d.code}-${i}`}
                      className="flex items-center justify-between text-[10px] tabular-nums"
                    >
                      <span className="text-[var(--text)]">
                        {d.code} · {d.policy}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        sim {d.simDeadlock !== null ? `${d.simDeadlock.toFixed(1)}%` : '—'} vs obs{' '}
                        {d.obsDeadlock !== null ? `${d.obsDeadlock.toFixed(1)}%` : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Concise Data Card Methodology & Disclaimer */}
          <div className="lg:col-span-5 space-y-5">
            <div className="font-mono-tech text-[10px] tracking-[0.16em] text-[var(--text-muted)] uppercase">
              DATA CARD // METHODOLOGY &amp; PROVENANCE
            </div>

            <div className="border-t border-[var(--border)] pt-4 space-y-3 text-[13px] text-[var(--text-muted)] leading-relaxed font-light">
              <p>
                <strong className="font-normal text-[var(--text)]">
                  1:1 Metric Physics Engine:
                </strong>{' '}
                All 40 scenarios execute at 10 Hz using Kinematic Bicycle dynamics, IDM
                car-following, Social Force pedestrian/scooter avoidance, and Shapely OBB
                Control Barrier Functions enforcing zero collisions and zero off-road or
                forbidden-zone encroachments across all 160 runs.
              </p>
              <p>
                <strong className="font-normal text-[var(--text)]">
                  Provenance &amp; Non-Official Disclaimer:
                </strong>{' '}
                {disclaimer ??
                  '本平台所有物理軌跡、死鎖率與 eHMI 成效指標皆為開源研究模擬數據（Simulated Synthetic Benchmark），非台灣交通部、車安中心（VSCC）或 Tesla 官方實測遙測數據。30 項核心維度與 10 項研究延伸情境均已明確標示並附可查證之公開來源連結。'}
              </p>
            </div>

            <div className="pt-4 border-t border-[var(--border)] flex items-center justify-between font-mono-tech text-[10px] text-[var(--text-muted)]">
              <span>TAD // TW-40 WORKBENCH</span>
              <span>METRIC 1:1 · MIT OPEN RESEARCH</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
