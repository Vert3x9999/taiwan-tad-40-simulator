import { useMemo, useRef, useState } from 'react';
import { pickText, POLICY_LABELS, useT, type DictKey } from '../i18n/dict';
import type { PolicyId, SampleResultRow } from '../types/tad';

interface OpenDataSectionProps {
  runs: SampleResultRow[];
  disclaimer?: string;
  disclaimerEn?: string;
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

const DATA_BASE = `${import.meta.env.BASE_URL}data/`;

const DOWNLOADS: { label: string; file: string; metaKey: DictKey }[] = [
  {
    label: 'sample_results.json',
    file: 'sample_results.json',
    metaKey: 'dlSampleMeta',
  },
  {
    label: 'metrics.csv',
    file: 'metrics.csv',
    metaKey: 'dlMetricsMeta',
  },
  {
    label: 'predictions_freeze.json',
    file: 'predictions_freeze.json',
    metaKey: 'dlPredictionsMeta',
  },
  {
    label: 'evidence_log.template.csv',
    file: 'evidence_log.template.csv',
    metaKey: 'dlTemplateMeta',
  },
  {
    label: 'TAD_40_Scenarios_GPU_AutoOpt.ipynb',
    file: 'TAD_40_Scenarios_GPU_AutoOpt.ipynb',
    metaKey: 'dlNotebookMeta',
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
  disclaimerEn,
  onInspectRun,
}: OpenDataSectionProps) {
  const { t, locale } = useT();
  const [query, setQuery] = useState('');
  const [policyFilter, setPolicyFilter] = useState<'all' | PolicyId>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'official' | 'research'>('all');

  const [dragActive, setDragActive] = useState(false);
  const [reconciliation, setReconciliation] = useState<ReconciliationResult | null>(null);
  const [parseErrorKey, setParseErrorKey] = useState<DictKey | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredRuns = useMemo(() => {
    const q = query.trim().toLowerCase();
    return runs.filter((r) => {
      if (policyFilter !== 'all' && r.policy !== policyFilter) return false;
      if (scopeFilter === 'official' && !r.is_official_scope) return false;
      if (scopeFilter === 'research' && r.is_official_scope) return false;
      if (q) {
        const hay =
          `${r.code} ${r.name} ${r.name_en ?? ''} ${r.template_id} ${r.policy}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [runs, query, policyFilter, scopeFilter]);

  const reconcileCsvText = (fileName: string, text: string) => {
    try {
      const parsed = parseEvidenceCsv(text);
      if (parsed.length === 0) {
        setParseErrorKey('reconErrNoRows');
        setReconciliation(null);
        return;
      }
      setParseErrorKey(null);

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
      setParseErrorKey('reconErrParse');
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
      const res = await fetch(`${DATA_BASE}evidence_log.template.csv`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      reconcileCsvText('evidence_log.template.csv', text);
    } catch {
      setParseErrorKey('reconErrTemplate');
    }
  };

  const formatPolicy = (pid: string) => {
    const map = POLICY_LABELS[locale] as Record<string, { short: string; full: string }>;
    return map[pid]?.short ?? pid;
  };

  const resolvedDisclaimer = pickText(
    locale,
    disclaimerEn,
    disclaimer,
    t('dataCardDisclaimerFallback')
  );

  return (
    <section id="open-data" className="py-28 lg:py-36">
      <div className="max-w-[1440px] mx-auto px-6 lg:px-10">
        {/* Header */}
        <div className="pb-10 border-b border-[var(--border)] flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <div className="font-mono-tech text-[11px] tracking-[0.18em] text-[var(--text-muted)] uppercase">
              {t('openDataEyebrow')}
            </div>
            <h2 className="font-display text-[clamp(2rem,3.6vw,3.1rem)] text-[var(--text)] mt-3">
              {t('openDataHeading')}
            </h2>
          </div>

          <div className="font-mono-tech text-[11px] text-[var(--text-muted)] tabular-nums">
            {runs.length}
            {t('openDataRunsSuffix')}
          </div>
        </div>

        {/* One-Click Downloads Strip */}
        <div className="py-8 border-b border-[var(--border)]">
          <div className="font-mono-tech text-[10px] tracking-[0.16em] text-[var(--text-muted)] uppercase mb-4">
            {t('openDataDownloadsHeading')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {DOWNLOADS.map((dl) => (
              <a
                key={dl.label}
                href={`${DATA_BASE}${dl.file}`}
                download
                className="group rounded-[10px] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-surface-solid)] hover:bg-[var(--bg-elevated)]/60 p-4 flex flex-col justify-between active:scale-[0.98] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
              >
                <div className="font-mono-tech text-[11px] text-[var(--text-primary)] break-all leading-relaxed flex items-start justify-between gap-2">
                  <span>{dl.label}</span>
                  <span className="shrink-0 text-[var(--text-muted)] group-hover:text-[var(--accent)] transition-colors">↗</span>
                </div>
                <div className="font-mono-tech text-[10px] text-[var(--text-secondary)] mt-3">
                  {t(dl.metaKey)}
                </div>
              </a>
            ))}
          </div>
        </div>

        {/* Filterable 160-Run Table */}
        <div className="py-12 border-b border-[var(--border-hairline)]">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
            <div className="flex flex-wrap items-center gap-4 font-mono-tech text-[11px]">
              <input
                id="opendata-table-search"
                name="opendata-table-search"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('tableSearchPlaceholder')}
                aria-label={t('tableSearchAria')}
                className="w-60 rounded-[8px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-1.5 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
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
                    title={p === 'all' ? undefined : p}
                    onClick={() => setPolicyFilter(p)}
                    className={`cursor-pointer pb-0.5 border-b transition-colors ${
                      policyFilter === p
                        ? 'text-[var(--text)] border-[var(--text)]'
                        : 'text-[var(--text-muted)] border-transparent hover:text-[var(--text)]'
                    }`}
                  >
                    {p === 'all' ? t('tableAllPolicies') : formatPolicy(p)}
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
                    {sc === 'all'
                      ? t('tableAllScope')
                      : sc === 'official'
                      ? t('tableScopeOfficial')
                      : t('tableScopeResearch')}
                  </button>
                ))}
              </div>
            </div>

            <div className="font-mono-tech text-[11px] text-[var(--text-muted)] tabular-nums">
              {t('tableShowingPrefix')}
              {filteredRuns.length}
              {t('tableShowingMid')}
              {runs.length}
              {t('tableShowingSuffix')}
            </div>
          </div>

          <div
            data-lenis-prevent
            className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface-solid)] max-h-[460px] overflow-auto tad-scroll"
          >
            <table className="w-full text-left border-collapse font-mono-tech text-[11px] tabular-nums">
              <thead className="sticky top-0 bg-[var(--bg-elevated)] border-b border-[var(--border-hairline)] text-[10px] tracking-[0.12em] text-[var(--text-secondary)] uppercase">
                <tr>
                  <th className="py-3 px-4 font-normal">{t('thCode')}</th>
                  <th className="py-3 px-4 font-normal">{t('thScenario')}</th>
                  <th className="py-3 px-4 font-normal">{t('thPolicy')}</th>
                  <th className="py-3 px-4 font-normal text-right">{t('thDeadlock')}</th>
                  <th className="py-3 px-4 font-normal text-right">{t('thRecovery')}</th>
                  <th className="py-3 px-4 font-normal text-right">{t('thP95Wait')}</th>
                  <th className="py-3 px-4 font-normal text-right">{t('thMinTtc')}</th>
                  <th className="py-3 px-4 font-normal text-right">{t('thOvlpOff')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredRuns.map((row) => (
                  <tr
                    key={`${row.code}-${row.policy}-${row.ehmi_enabled ? '1' : '0'}`}
                    onClick={() => onInspectRun(row.code, row.policy)}
                    className="border-b border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 px-4 text-[var(--text-primary)] whitespace-nowrap">
                      {row.code}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text-primary)] font-sans text-[12px] max-w-[300px] truncate">
                      {pickText(locale, row.name_en, row.name, row.code)}
                    </td>
                    <td
                      className="py-2.5 px-4 text-[var(--text-secondary)] whitespace-nowrap"
                      title={row.policy}
                    >
                      {formatPolicy(row.policy)}
                    </td>
                    <td
                      className="py-2.5 px-4 text-right whitespace-nowrap"
                      style={{
                        color:
                          row.deadlock_rate >= 20 ? 'var(--status-danger)' : 'var(--text-primary)',
                      }}
                    >
                      {row.deadlock_rate.toFixed(1)}
                      <span className="text-[var(--text-muted)] text-[10px] ml-0.5">%</span>
                    </td>
                    <td className="py-2.5 px-4 text-right text-[var(--text-primary)] whitespace-nowrap">
                      {row.mean_recovery_sec.toFixed(2)}
                      <span className="text-[var(--text-muted)] text-[10px] ml-0.5">s</span>
                    </td>
                    <td className="py-2.5 px-4 text-right text-[var(--text-primary)] whitespace-nowrap">
                      {row.p95_wait_sec.toFixed(2)}
                      <span className="text-[var(--text-muted)] text-[10px] ml-0.5">s</span>
                    </td>
                    <td className="py-2.5 px-4 text-right text-[var(--text-primary)] whitespace-nowrap">
                      {row.min_ttc_sec.toFixed(2)}
                      <span className="text-[var(--text-muted)] text-[10px] ml-0.5">s</span>
                    </td>
                    <td className="py-2.5 px-4 text-right text-[var(--text-secondary)] whitespace-nowrap">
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
              <div className="font-mono-tech text-[10px] tracking-[0.16em] text-[var(--text-secondary)] uppercase">
                {t('reconHeading')}
              </div>
              <button
                type="button"
                onClick={handleLoadTemplatePreview}
                className="font-mono-tech text-[11px] text-[var(--accent)] hover:brightness-110 transition-all cursor-pointer"
              >
                {t('reconLoadTemplate')}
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
              className={`rounded-[12px] border border-dashed p-8 text-center cursor-pointer transition-colors ${
                dragActive
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:border-[var(--accent)]'
              }`}
            >
              <input
                ref={fileInputRef}
                id="opendata-evidence-csv"
                name="opendata-evidence-csv"
                aria-label={t('reconHeading')}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
              <div className="font-mono-tech text-[12px] text-[var(--text-primary)]">
                {t('reconDropPromptPrefix')}
                <span className="underline">evidence_log.csv</span>
                {t('reconDropPromptSuffix')}
              </div>
              <div className="font-mono-tech text-[10px] text-[var(--text-secondary)] mt-2">
                {t('reconDropSub')}
              </div>
            </div>

            {parseErrorKey && (
              <div
                className="mt-3 font-mono-tech text-[11px]"
                style={{ color: 'var(--status-danger)' }}
              >
                {t(parseErrorKey)}
              </div>
            )}

            {reconciliation && (
              <div className="mt-5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface-solid)] p-4 font-mono-tech text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
                  <span className="text-[var(--text)]">
                    {t('reconFilePrefix')}
                    {reconciliation.fileName}
                  </span>
                  <span className="text-[var(--text-muted)] tabular-nums">
                    {t('reconMatchedPrefix')}
                    {reconciliation.matchedCount}
                    {t('reconMatchedMid')}
                    {reconciliation.totalRows}
                    {t('reconMatchedSuffix')}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-4 py-3 border-b border-[var(--border)]">
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {t('reconMeanDeadlockDelta')}
                    </div>
                    <div className="text-[14px] text-[var(--text)] tabular-nums mt-0.5">
                      {reconciliation.meanDeadlockDelta !== null
                        ? `${reconciliation.meanDeadlockDelta.toFixed(2)}%`
                        : t('reconNa')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {t('reconMeanRecoveryDelta')}
                    </div>
                    <div className="text-[14px] text-[var(--text)] tabular-nums mt-0.5">
                      {reconciliation.meanRecoveryDelta !== null
                        ? `${reconciliation.meanRecoveryDelta.toFixed(2)}s`
                        : t('reconNa')}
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
                        {d.code} · {formatPolicy(d.policy)}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {t('reconSimPrefix')}
                        {d.simDeadlock !== null ? `${d.simDeadlock.toFixed(1)}%` : '—'}
                        {t('reconObsMid')}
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
              {t('dataCardHeading')}
            </div>

            <div className="border-t border-[var(--border-hairline)] pt-4 space-y-3 text-[13px] text-[var(--text-secondary)] leading-relaxed font-normal">
              <p>
                <strong className="font-semibold text-[var(--text)]">
                  {t('dataCardEngineTitle')}
                </strong>{' '}
                {t('dataCardEngineBody')}
              </p>
              <p>
                <strong className="font-semibold text-[var(--text)]">
                  {t('dataCardDisclaimerTitle')}
                </strong>{' '}
                {resolvedDisclaimer}
              </p>
              <p>
                <strong className="font-semibold text-[var(--text)]">
                  {t('dataCardAttributionTitle')}
                </strong>{' '}
                {t('dataCardAttributionBody')}{' '}
                <a
                  href={`${import.meta.env.BASE_URL}models/LICENSES.md`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono-tech text-[11px] text-[var(--text)] underline underline-offset-4 hover:opacity-75 transition-opacity"
                >
                  {t('dataCardAttributionLink')}
                </a>
              </p>
            </div>

            <div className="pt-4 border-t border-[var(--border)] flex items-center justify-between font-mono-tech text-[10px] text-[var(--text-muted)]">
              <span>{t('dataCardFooterLeft')}</span>
              <span>{t('dataCardFooterRight')}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
