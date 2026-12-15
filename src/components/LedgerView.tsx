import React, { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { serializeLedgerToJsonl } from '../engine/experiments';
import { ExperimentRun } from '../engine/types';

interface LedgerViewProps {
  experiments: ExperimentRun[];
  activeRunId: string;
  onInspectRun: (runId: string) => void;
}

function statusMeta(status: ExperimentRun['record']['status']): { label: string; color: string; stroke: string } {
  if (status === 'promoted') {
    return { label: '● Promoted', color: 'text-emerald-400', stroke: '#10B981' };
  }
  if (status === 'iterated') {
    return { label: '▲ Iterated', color: 'text-amber-400', stroke: '#F59E0B' };
  }
  return { label: '✖ Pruned', color: 'text-rose-400', stroke: '#F43F5E' };
}

export const LedgerView: React.FC<LedgerViewProps> = ({
  experiments,
  activeRunId,
  onInspectRun,
}) => {
  const [copied, setCopied] = useState(false);

  const jsonl = useMemo(() => serializeLedgerToJsonl(experiments), [experiments]);

  const validLineCount = useMemo(() => {
    return jsonl.split('\n').filter((line) => {
      try {
        const obj = JSON.parse(line);
        return Boolean(obj && obj.run_id && obj.quality_score);
      } catch {
        return false;
      }
    }).length;
  }, [jsonl]);

  // Compute lineage tree layout coordinates (depth by parent chain)
  const lineageLayout = useMemo(() => {
    const byId = new Map(experiments.map((e) => [e.record.run_id, e]));
    const depthCache = new Map<string, number>();

    const getDepth = (id: string, guard = 0): number => {
      if (depthCache.has(id)) return depthCache.get(id)!;
      if (guard > 12) return 0;
      const run = byId.get(id);
      if (!run || !run.record.parent_id || !byId.has(run.record.parent_id)) {
        depthCache.set(id, 0);
        return 0;
      }
      const d = getDepth(run.record.parent_id, guard + 1) + 1;
      depthCache.set(id, d);
      return d;
    };

    const columns = new Map<number, ExperimentRun[]>();
    for (const run of experiments) {
      const d = getDepth(run.record.run_id);
      const list = columns.get(d) ?? [];
      list.push(run);
      columns.set(d, list);
    }

    const maxDepth = Math.max(0, ...Array.from(columns.keys()));
    const maxRows = Math.max(1, ...Array.from(columns.values()).map((c) => c.length));

    const colW = 236;
    const rowH = 74;
    const padX = 24;
    const padY = 26;

    const nodes: Array<{
      run: ExperimentRun;
      x: number;
      y: number;
    }> = [];
    const posMap = new Map<string, { x: number; y: number }>();

    for (let d = 0; d <= maxDepth; d++) {
      const col = columns.get(d) ?? [];
      col.forEach((run, idx) => {
        const x = padX + d * colW;
        const y = padY + idx * rowH + ((maxRows - col.length) * rowH) / 2;
        nodes.push({ run, x, y });
        posMap.set(run.record.run_id, { x, y });
      });
    }

    const width = Math.max(820, padX * 2 + (maxDepth + 1) * colW - 32);
    const height = Math.max(220, padY * 2 + maxRows * rowH - 14);
    return { nodes, posMap, width, height };
  }, [experiments]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(jsonl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback copy unavailable in restricted sandbox
    }
  };

  const handleDownload = () => {
    const blob = new Blob([jsonl + '\n'], { type: 'application/x-ndjson;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sonograph-experiment-ledger.jsonl';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1E2736] pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Experiment Lineage & Strict JSONL Quality Ledger
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-400">
            Full parent-child mutation tree across explore, combine, mutate, and invert/perturb
            operations, backed by synthetic probe checks and validated one-object-per-line JSONL output.
          </p>
        </div>
        <div className="font-mono text-xs tabular-nums text-emerald-400">
          ● {validLineCount}/{experiments.length} valid JSONL records
        </div>
      </div>

      {/* Lineage Tree Visualization */}
      <section className="border border-[#1E2736] bg-[#10151E] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Parent-Child Mutation Lineage
          </h2>
          <span className="font-mono text-xs text-slate-400">
            Click any run node to load on Stage
          </span>
        </div>

        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${lineageLayout.width} ${lineageLayout.height}`}
            className="h-auto min-w-[780px] w-full"
            role="img"
            aria-label="Experiment parent-child lineage diagram"
          >
            {/* Parent-child edges */}
            {lineageLayout.nodes.map(({ run, x, y }) => {
              const pid = run.record.parent_id;
              if (!pid) return null;
              const pPos = lineageLayout.posMap.get(pid);
              if (!pPos) return null;
              const x1 = pPos.x + 186;
              const y1 = pPos.y + 26;
              const x2 = x;
              const y2 = y + 26;
              const midX = (x1 + x2) / 2;
              return (
                <path
                  key={`${pid}->${run.record.run_id}`}
                  d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke="#334561"
                  strokeWidth="1.4"
                />
              );
            })}

            {/* Experiment nodes */}
            {lineageLayout.nodes.map(({ run, x, y }) => {
              const st = statusMeta(run.record.status);
              const isSelected = run.record.run_id === activeRunId;
              return (
                <g
                  key={run.record.run_id}
                  transform={`translate(${x}, ${y})`}
                  onClick={() => onInspectRun(run.record.run_id)}
                  className="cursor-pointer"
                >
                  <rect
                    width="186"
                    height="52"
                    fill={isSelected ? '#122636' : '#0B0F16'}
                    stroke={isSelected ? '#22D3EE' : st.stroke}
                    strokeWidth={isSelected ? '1.8' : '1'}
                  />
                  <text
                    x="10"
                    y="19"
                    fill="#E6EDF6"
                    fontSize="11"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono"
                  >
                    {run.record.run_id} · {run.record.operation}
                  </text>
                  <text
                    x="10"
                    y="38"
                    fill="#94A3B8"
                    fontSize="10.5"
                    fontFamily="IBM Plex Mono"
                  >
                    Chem {run.record.chemistry_score.toFixed(1)} · Q {run.record.quality_score.total}
                    {run.isHighRiskMutation ? ' · HR' : ''}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* Compact Comparison Table */}
      <section className="border border-[#1E2736] bg-[#10151E]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2736] px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-100">
            Compact Experiment Comparison Table
          </h2>
          <span className="font-mono text-xs text-slate-400">
            Quality 0–100 = Novelty(25) + Audio Fit(25) + Suite Chem(25) + Legibility(25)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left font-mono text-xs tabular-nums">
            <thead>
              <tr className="border-b border-[#1E2736] bg-[#0B0F16] text-[11px] text-slate-400">
                <th className="px-3 py-2.5 font-medium">run_id</th>
                <th className="px-3 py-2.5 font-medium">parent</th>
                <th className="px-3 py-2.5 font-medium">operation</th>
                <th className="px-3 py-2.5 font-medium">suite</th>
                <th className="px-3 py-2.5 text-right font-medium">chem</th>
                <th className="px-3 py-2.5 text-right font-medium">nov</th>
                <th className="px-3 py-2.5 text-right font-medium">fit</th>
                <th className="px-3 py-2.5 text-right font-medium">s.chem</th>
                <th className="px-3 py-2.5 text-right font-medium">leg</th>
                <th className="px-3 py-2.5 text-right font-medium">total</th>
                <th className="px-3 py-2.5 font-medium">status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A2230]">
              {experiments.map((run) => {
                const r = run.record;
                const st = statusMeta(r.status);
                const selected = r.run_id === activeRunId;
                return (
                  <tr
                    key={r.run_id}
                    className={`transition-colors ${
                      selected ? 'bg-cyan-500/10' : 'hover:bg-[#141B26]'
                    }`}
                  >
                    <td className="px-3 py-2.5 font-semibold text-slate-100">
                      <button
                        type="button"
                        onClick={() => onInspectRun(r.run_id)}
                        className="text-left underline-offset-2 hover:text-cyan-300 hover:underline focus-visible:outline-2 focus-visible:outline-cyan-400"
                      >
                        {r.run_id}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-slate-400">{r.parent_id ?? 'null'}</td>
                    <td className="px-3 py-2.5 text-slate-300 whitespace-nowrap">
                      {r.operation}
                      {run.isHighRiskMutation ? ' *' : ''}
                    </td>
                    <td className="max-w-[280px] truncate px-3 py-2.5 text-slate-300" title={r.suite.join(', ')}>
                      {r.suite.join(', ')}
                    </td>
                    <td className="px-3 py-2.5 text-right text-cyan-300">
                      {r.chemistry_score.toFixed(1)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-300">{r.quality_score.novelty}</td>
                    <td className="px-3 py-2.5 text-right text-slate-300">{r.quality_score.audio_fit}</td>
                    <td className="px-3 py-2.5 text-right text-slate-300">
                      {r.quality_score.suite_chemistry}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-300">{r.quality_score.legibility}</td>
                    <td className="px-3 py-2.5 text-right font-semibold text-slate-100">
                      {r.quality_score.total}
                    </td>
                    <td className={`px-3 py-2.5 whitespace-nowrap ${st.color}`}>{st.label}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="border-t border-[#1A2230] px-4 py-2 font-mono text-[11px] text-slate-500">
          * Denotes high-risk / unconventional mutation or polarity/timescale inversion run.
        </div>
      </section>

      {/* Strict Valid JSONL Records Output */}
      <section className="border border-[#1E2736] bg-[#10151E]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2736] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Strict JSONL Ledger Records (One JSON Object Per Experiment)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Schema-validated with all required fields: run_id, parent_id, operation, suite,
              feature_mappings, chemistry_score, failure_modes, trade_offs, quality_score, status.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex min-h-[38px] items-center gap-1.5 border border-[#273347] bg-[#0B0F16] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/60 hover:text-white whitespace-nowrap"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
              )}
              {copied ? 'Copied' : 'Copy JSONL'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex min-h-[38px] items-center gap-1.5 bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download .jsonl
            </button>
          </div>
        </div>

        <pre
          data-testid="jsonl-ledger-output"
          className="max-h-[380px] overflow-x-auto overflow-y-auto bg-[#080B10] p-4 font-mono text-[11.5px] leading-relaxed text-slate-300"
        >
          {jsonl}
        </pre>
      </section>
    </div>
  );
};
