import React, { useMemo, useState } from 'react';
import { PlusCircle } from 'lucide-react';
import { scoreSuiteChemistry } from '../engine/chemistry';
import { MECHANISM_LIST, MECHANISMS } from '../engine/mechanisms';
import { evaluateSuiteOnSyntheticProbes, PROBE_METADATA } from '../engine/probes';
import {
  ChemistryBreakdown,
  ExperimentRun,
  MechanismId,
  ProbeId,
  StereoAudioFeatures,
  SuiteMemberConfig,
} from '../engine/types';
import { StageCanvas } from './StageCanvas';

interface ChemistryViewProps {
  experiments: ExperimentRun[];
  activeProbe: ProbeId;
  onSelectProbe: (probe: ProbeId) => void;
  featuresRef: React.MutableRefObject<StereoAudioFeatures>;
  elapsedRef: React.MutableRefObject<number>;
  onSaveComposedSuite: (mechanismIds: MechanismId[], governed: boolean) => void;
}

interface RadarProps {
  primary: ChemistryBreakdown;
  secondary?: ChemistryBreakdown;
  primaryLabel: string;
  secondaryLabel?: string;
}

const ChemistryRadar: React.FC<RadarProps> = ({
  primary,
  secondary,
  primaryLabel,
  secondaryLabel,
}) => {
  const cx = 135;
  const cy = 122;
  const maxR = 76;

  const axes = [
    { label: 'ORTHOGONALITY', angle: -Math.PI / 2, p: primary.orthogonality, s: secondary?.orthogonality },
    { label: 'DEPTH & BLEND', angle: 0, p: primary.depthSeparation, s: secondary?.depthSeparation },
    { label: 'TIMESCALE', angle: Math.PI / 2, p: primary.timescaleContrast, s: secondary?.timescaleContrast },
    { label: 'GRAMMAR', angle: Math.PI, p: primary.grammarCoherence, s: secondary?.grammarCoherence },
  ];

  const toPoints = (vals: number[]) =>
    vals
      .map((v, i) => {
        const r = (v / 10) * maxR;
        const a = axes[i].angle;
        return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
      })
      .join(' ');

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox="0 0 270 245"
        className="w-full max-w-[270px]"
        role="img"
        aria-label={`Four-axis suite chemistry radar for ${primaryLabel}`}
      >
        {[0.25, 0.5, 0.75, 1].map((scale) => (
          <polygon
            key={scale}
            points={toPoints([scale * 10, scale * 10, scale * 10, scale * 10])}
            fill="none"
            stroke="#243146"
            strokeWidth="1"
          />
        ))}
        {axes.map((ax) => {
          const x2 = cx + Math.cos(ax.angle) * maxR;
          const y2 = cy + Math.sin(ax.angle) * maxR;
          return (
            <line
              key={ax.label}
              x1={cx}
              y1={cy}
              x2={x2}
              y2={y2}
              stroke="#243146"
              strokeWidth="1"
            />
          );
        })}

        {secondary && (
          <polygon
            points={toPoints([
              secondary.orthogonality,
              secondary.depthSeparation,
              secondary.timescaleContrast,
              secondary.grammarCoherence,
            ])}
            fill="rgba(244, 63, 94, 0.16)"
            stroke="#F43F5E"
            strokeWidth="1.75"
            strokeDasharray="4 3"
          />
        )}

        <polygon
          points={toPoints([
            primary.orthogonality,
            primary.depthSeparation,
            primary.timescaleContrast,
            primary.grammarCoherence,
          ])}
          fill="rgba(6, 182, 212, 0.22)"
          stroke="#22D3EE"
          strokeWidth="2"
        />

        {/* Axis labels */}
        <text x={cx} y={24} textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="IBM Plex Mono">
          ORTHOGONALITY
        </text>
        <text x={cx + maxR + 10} y={cy + 3} textAnchor="start" fill="#94A3B8" fontSize="9.5" fontFamily="IBM Plex Mono">
          DEPTH
        </text>
        <text x={cx} y={cy + maxR + 20} textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="IBM Plex Mono">
          TIMESCALE
        </text>
        <text x={cx - maxR - 10} y={cy + 3} textAnchor="end" fill="#94A3B8" fontSize="9.5" fontFamily="IBM Plex Mono">
          GRAMMAR
        </text>
      </svg>

      <div className="mt-1 flex flex-wrap items-center justify-center gap-4 font-mono text-[11px] text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-3 bg-cyan-400" aria-hidden="true" />
          {primaryLabel} ({primary.total.toFixed(1)})
        </span>
        {secondary && secondaryLabel && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-3 bg-rose-500" aria-hidden="true" />
            {secondaryLabel} ({secondary.total.toFixed(1)})
          </span>
        )}
      </div>
    </div>
  );
};

export const ChemistryView: React.FC<ChemistryViewProps> = ({
  experiments,
  activeProbe,
  onSelectProbe,
  featuresRef,
  elapsedRef,
  onSaveComposedSuite,
}) => {
  const highChemRun = useMemo(
    () => experiments.find((e) => e.record.run_id === 'exp_07') ?? experiments[0],
    [experiments],
  );
  const clashingRun = useMemo(
    () => experiments.find((e) => e.record.run_id === 'exp_04') ?? experiments[3] ?? experiments[0],
    [experiments],
  );

  // Interactive Suite Composer State
  const [selectedIds, setSelectedIds] = useState<MechanismId[]>([
    'isobaric_topography',
    'catenary_filament_loom',
    'chladni_fracture_glyphs',
  ]);
  const [useGovernor, setUseGovernor] = useState(true);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const composedMembers: SuiteMemberConfig[] = useMemo(
    () => selectedIds.map((id) => ({ mechanismId: id, luminanceGovernor: useGovernor })),
    [selectedIds, useGovernor],
  );
  const composedChem = useMemo(() => scoreSuiteChemistry(composedMembers), [composedMembers]);
  const composedProbes = useMemo(
    () => evaluateSuiteOnSyntheticProbes(composedMembers),
    [composedMembers],
  );

  const toggleComposerMechanism = (id: MechanismId) => {
    setSaveMessage(null);
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 2) return prev; // suite requires 2-4 mechanisms
        return prev.filter((x) => x !== id);
      }
      if (prev.length >= 4) return prev;
      return [...prev, id];
    });
  };

  const handleSaveSuite = () => {
    if (selectedIds.length < 2 || selectedIds.length > 4) return;
    onSaveComposedSuite(selectedIds, useGovernor);
    setSaveMessage('Saved to experiment ledger and activated on Stage.');
  };

  return (
    <div className="space-y-8">
      {/* Header & Scoring Formula Overview */}
      <section className="border-b border-[#1E2736] pb-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
              Suite Chemistry Model & Clash Comparison
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-400">
              Deterministic four-axis scoring model (0.0–10.0) rewarding orthogonal stereo channels,
              clean Z-plane compositing, slow-vs-fast timescale contrast, and optical grammar
              coherence.
            </p>
          </div>
          <div className="flex items-center gap-1.5" role="group" aria-label="Comparison probe selector">
            {(['mixed_stereo_program', 'transient_impulse_train', 'sustained_chord_sweep', 'broadband_noise_burst'] as ProbeId[]).map(
              (p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={activeProbe === p}
                  onClick={() => onSelectProbe(p)}
                  className={`min-h-[36px] border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    activeProbe === p
                      ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                      : 'border-[#1E2736] bg-[#10151E] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {PROBE_METADATA[p].shortLabel}
                </button>
              ),
            )}
          </div>
        </div>

        {/* 4 Scoring Axes */}
        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="border border-[#1E2736] bg-[#10151E] p-3.5">
            <div className="font-mono text-xs text-cyan-300">01. Feature Orthogonality · 30%</div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Penalizes cosine overlap and applies a −48% collision penalty whenever two mechanisms
              share the same dominant stereo channel.
            </p>
          </div>
          <div className="border border-[#1E2736] bg-[#10151E] p-3.5">
            <div className="font-mono text-xs text-cyan-300">02. Depth & Compositing · 25%</div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Requires distinct background, midground, and foreground Z-planes with non-clipping
              blend budgets (source-over / multiply / screen / lighter).
            </p>
          </div>
          <div className="border border-[#1E2736] bg-[#10151E] p-3.5">
            <div className="font-mono text-xs text-cyan-300">03. Timescale Contrast · 25%</div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Scores temporal hierarchy between slow harmonic/phrase drift (τ ≥ 1.2s) and fast
              transient impulse punctuation (τ ≤ 0.1s).
            </p>
          </div>
          <div className="border border-[#1E2736] bg-[#10151E] p-3.5">
            <div className="font-mono text-xs text-cyan-300">04. Aesthetic Grammar · 20%</div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Evaluates visual language compatibility across topographic, optical, and
              interferometric families plus difference-blend governance.
            </p>
          </div>
        </div>
      </section>

      {/* Live Side-by-Side Comparison: High-Chemistry vs Clashing/Redundant */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-100">
            Empirical Comparison: High-Chemistry Suite vs. Clashing Suite
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            Synchronized live render on {PROBE_METADATA[activeProbe].label}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_290px_1fr]">
          {/* High-Chemistry Panel */}
          <div className="border border-[#1E2736] bg-[#10151E] p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs text-emerald-400">
                  ● High-Chemistry Reference · {highChemRun.record.run_id}
                </div>
                <h3 className="mt-0.5 text-base font-semibold text-slate-100">
                  {highChemRun.title}
                </h3>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-xl font-semibold text-cyan-300">
                  {highChemRun.chemistry.total.toFixed(1)}
                </div>
                <div className="text-[11px] text-slate-400">/ 10.0</div>
              </div>
            </div>

            <div className="mt-3">
              <StageCanvas
                members={highChemRun.members}
                featuresRef={featuresRef}
                elapsedRef={elapsedRef}
                heightClass="h-[230px]"
                frameIntervalMs={75}
                testId="compare-high-chem-canvas"
                showCrosshairCoords={false}
                ariaLabel="High-chemistry suite live render"
              />
            </div>

            <div className="mt-3 grid grid-cols-4 gap-2 border-b border-[#1A2230] pb-3 font-mono text-xs tabular-nums">
              <div>
                <div className="text-[10px] text-slate-400">ORTH</div>
                <div className="text-slate-100">{highChemRun.chemistry.orthogonality.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">DEPTH</div>
                <div className="text-slate-100">{highChemRun.chemistry.depthSeparation.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">TIME</div>
                <div className="text-slate-100">{highChemRun.chemistry.timescaleContrast.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">GRAM</div>
                <div className="text-slate-100">{highChemRun.chemistry.grammarCoherence.toFixed(1)}</div>
              </div>
            </div>

            <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-slate-300">
              {highChemRun.chemistry.diagnostics.map((d, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-mono text-emerald-400">+</span>
                  <span>{d}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Center Comparative Radar */}
          <div className="flex flex-col justify-between border border-[#1E2736] bg-[#10151E] p-4">
            <div>
              <h3 className="text-center text-xs font-semibold text-slate-200">
                4-Axis Chemistry Delta
              </h3>
              <div className="mt-2">
                <ChemistryRadar
                  primary={highChemRun.chemistry}
                  secondary={clashingRun.chemistry}
                  primaryLabel={highChemRun.record.run_id}
                  secondaryLabel={clashingRun.record.run_id}
                />
              </div>
            </div>

            <div className="mt-4 border-t border-[#1A2230] pt-3">
              <div className="text-xs font-semibold text-slate-200">Why the Clash Occurs</div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                <strong className="font-medium text-slate-200">{clashingRun.record.run_id}</strong>{' '}
                stacks two fast foreground layers (fracture glyphs + air streamlines) over an
                ungoverned difference-mode vernier. All three fire on high-frequency flux/onset
                spikes, leaving zero slow tonal anchor and creating dual-foreground occlusion plus
                strobe saturation during broadband noise bursts.
              </p>
            </div>
          </div>

          {/* Clashing Suite Panel */}
          <div className="border border-[#1E2736] bg-[#10151E] p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs text-rose-400">
                  ✖ Clashing / Redundant · {clashingRun.record.run_id}
                </div>
                <h3 className="mt-0.5 text-base font-semibold text-slate-100">
                  {clashingRun.title}
                </h3>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-xl font-semibold text-rose-400">
                  {clashingRun.chemistry.total.toFixed(1)}
                </div>
                <div className="text-[11px] text-slate-400">/ 10.0</div>
              </div>
            </div>

            <div className="mt-3">
              <StageCanvas
                members={clashingRun.members}
                featuresRef={featuresRef}
                elapsedRef={elapsedRef}
                heightClass="h-[230px]"
                frameIntervalMs={75}
                testId="compare-clashing-canvas"
                showCrosshairCoords={false}
                ariaLabel="Clashing suite live render"
              />
            </div>

            <div className="mt-3 grid grid-cols-4 gap-2 border-b border-[#1A2230] pb-3 font-mono text-xs tabular-nums">
              <div>
                <div className="text-[10px] text-slate-400">ORTH</div>
                <div className="text-slate-100">{clashingRun.chemistry.orthogonality.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">DEPTH</div>
                <div className="text-rose-300">{clashingRun.chemistry.depthSeparation.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">TIME</div>
                <div className="text-rose-300">{clashingRun.chemistry.timescaleContrast.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">GRAM</div>
                <div className="text-amber-300">{clashingRun.chemistry.grammarCoherence.toFixed(1)}</div>
              </div>
            </div>

            <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-slate-300">
              {clashingRun.chemistry.diagnostics.map((d, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-mono text-rose-400">!</span>
                  <span>{d}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Interactive Candidate Suite Composer */}
      <section className="border border-[#1E2736] bg-[#10151E] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1A2230] pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Interactive Suite Composer (Select 2–4 Mechanisms)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Test arbitrary mechanism combinations against the live chemistry model and synthetic
              probe evaluator, then commit promising suites to the experiment ledger.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={useGovernor}
                onChange={(e) => setUseGovernor(e.target.checked)}
                className="h-4 w-4 accent-cyan-400"
              />
              Shared Luminance Governor
            </label>
            <button
              type="button"
              onClick={handleSaveSuite}
              className="inline-flex min-h-[40px] items-center gap-1.5 bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap"
            >
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              Save to Ledger
            </button>
          </div>
        </div>

        {saveMessage && (
          <div className="mt-3 font-mono text-xs text-emerald-400" role="status">
            ● {saveMessage}
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[1.2fr_1fr]">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {MECHANISM_LIST.map((mech) => {
              const active = selectedIds.includes(mech.id);
              return (
                <button
                  key={mech.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleComposerMechanism(mech.id)}
                  className={`border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                    active
                      ? 'border-cyan-500/60 bg-cyan-500/10'
                      : 'border-[#1B2331] bg-[#0B0F16] hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">{mech.name}</span>
                    <span className="font-mono text-[11px] text-cyan-300">
                      {active ? 'Selected' : 'Add'}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">
                    {mech.role} · {mech.blendMode} · {mech.timescale} · {mech.dominantFeature}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="border border-[#1B2331] bg-[#0B0F16] p-4">
            <div className="flex items-baseline justify-between gap-2 border-b border-[#1A2230] pb-3">
              <div>
                <div className="text-xs font-semibold text-slate-200">
                  Live Candidate Chemistry ({selectedIds.length} members)
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                  {selectedIds.map((id) => MECHANISMS[id].shortName).join(' + ')}
                </div>
              </div>
              <div className="font-mono text-2xl font-semibold tabular-nums text-cyan-300">
                {composedChem.total.toFixed(1)}
                <span className="text-xs text-slate-500">/10</span>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-4 gap-2 font-mono text-xs tabular-nums">
              <div>
                <div className="text-[10px] text-slate-400">ORTH</div>
                <div className="text-slate-100">{composedChem.orthogonality.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">DEPTH</div>
                <div className="text-slate-100">{composedChem.depthSeparation.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">TIME</div>
                <div className="text-slate-100">{composedChem.timescaleContrast.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">GRAM</div>
                <div className="text-slate-100">{composedChem.grammarCoherence.toFixed(1)}</div>
              </div>
            </div>

            <div className="mt-3 space-y-1 text-xs text-slate-300">
              {composedChem.diagnostics.map((line, i) => (
                <div key={i} className="flex gap-2">
                  <span className="font-mono text-slate-500">–</span>
                  <span>{line}</span>
                </div>
              ))}
            </div>

            <div className="mt-3 border-t border-[#1A2230] pt-3">
              <div className="mb-1.5 font-mono text-[11px] text-slate-400">
                3-Probe Empirical Preview
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                {composedProbes.map((p) => (
                  <div key={p.probeId} className="border border-[#1A2230] bg-[#10151E] px-2 py-1.5">
                    <div className="truncate text-slate-300">{p.probeLabel}</div>
                    <div
                      className={
                        p.verdict === 'pass'
                          ? 'text-emerald-400'
                          : p.verdict === 'warn'
                            ? 'text-amber-400'
                            : 'text-rose-400'
                      }
                    >
                      {p.verdict === 'pass' ? '● Pass' : p.verdict === 'warn' ? '▲ Warn' : '✖ Fail'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
