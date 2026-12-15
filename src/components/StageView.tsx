import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GitBranch, RefreshCw, SlidersHorizontal, Upload } from 'lucide-react';
import { getEffectiveBlend, getEffectiveRole, getEffectiveTimescale, MECHANISMS } from '../engine/mechanisms';
import { PROBE_METADATA } from '../engine/probes';
import {
  ExperimentRun,
  LiveFailureTelemetry,
  MechanismId,
  ProbeId,
  STEREO_FEATURE_KEYS,
  StereoAudioFeatures,
  StereoFeatureKey,
  SuiteMemberConfig,
} from '../engine/types';
import { StageCanvas } from './StageCanvas';

interface StageViewProps {
  experiments: ExperimentRun[];
  activeRunId: string;
  soloMechanismId: MechanismId | null;
  onSelectRun: (runId: string) => void;
  onClearSolo: () => void;
  activeProbe: ProbeId;
  onSelectProbe: (probe: ProbeId) => void;
  audioActive: boolean;
  uploadedFileName: string | null;
  onUploadAudioFile: (file: File) => void;
  featuresRef: React.MutableRefObject<StereoAudioFeatures>;
  elapsedRef: React.MutableRefObject<number>;
  displayFeatures: StereoAudioFeatures;
  onMutateActive: () => void;
  onInvertActive: () => void;
}

const FEATURE_META: Record<
  StereoFeatureKey,
  { label: string; unit: string; format: (v: number) => string; norm: (v: number) => number; tone: 'cyan' | 'amber' | 'slate' }
> = {
  sub_low_mid_ratio: {
    label: 'sub_low_mid_ratio',
    unit: 'ratio',
    format: (v) => v.toFixed(2),
    norm: (v) => v,
    tone: 'cyan',
  },
  high_mid_air_ratio: {
    label: 'high_mid_air_ratio',
    unit: 'ratio',
    format: (v) => v.toFixed(2),
    norm: (v) => v,
    tone: 'cyan',
  },
  spectral_flux: {
    label: 'spectral_flux',
    unit: 'Δmag',
    format: (v) => v.toFixed(2),
    norm: (v) => v,
    tone: 'amber',
  },
  onset_density: {
    label: 'onset_density',
    unit: 'norm',
    format: (v) => v.toFixed(2),
    norm: (v) => v,
    tone: 'amber',
  },
  harmonic_percussive_ratio: {
    label: 'harmonic_percussive_ratio',
    unit: 'H/P',
    format: (v) => v.toFixed(2),
    norm: (v) => v,
    tone: 'cyan',
  },
  spectral_centroid_hz: {
    label: 'spectral_centroid_hz',
    unit: 'Hz',
    format: (v) => `${Math.round(v)}`,
    norm: (v) => Math.max(0, Math.min(1, Math.log(Math.max(60, v) / 80) / Math.log(12000 / 80))),
    tone: 'slate',
  },
  mid_side_width: {
    label: 'mid_side_width',
    unit: 'S/(M+S)',
    format: (v) => v.toFixed(2),
    norm: (v) => v,
    tone: 'slate',
  },
  phase_correlation: {
    label: 'phase_correlation',
    unit: 'ρ_LR',
    format: (v) => (v >= 0 ? `+${v.toFixed(2)}` : v.toFixed(2)),
    norm: (v) => (v + 1) / 2,
    tone: 'amber',
  },
};

function statusGlyph(status: ExperimentRun['record']['status']): { text: string; className: string } {
  if (status === 'promoted') return { text: '● Promoted', className: 'text-emerald-400' };
  if (status === 'iterated') return { text: '▲ Iterated', className: 'text-amber-400' };
  return { text: '✖ Pruned', className: 'text-rose-400' };
}

function verdictStyle(verdict: 'pass' | 'warn' | 'fail'): { label: string; className: string } {
  if (verdict === 'pass') return { label: '● Pass', className: 'text-emerald-400' };
  if (verdict === 'warn') return { label: '▲ Warn', className: 'text-amber-400' };
  return { label: '✖ Fail', className: 'text-rose-400' };
}

export const StageView: React.FC<StageViewProps> = ({
  experiments,
  activeRunId,
  soloMechanismId,
  onSelectRun,
  onClearSolo,
  activeProbe,
  onSelectProbe,
  audioActive,
  uploadedFileName,
  onUploadAudioFile,
  featuresRef,
  elapsedRef,
  displayFeatures,
  onMutateActive,
  onInvertActive,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const runRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [disabledLayers, setDisabledLayers] = useState<Record<string, boolean>>({});
  const [showAxes, setShowAxes] = useState(true);
  const [telemetry, setTelemetry] = useState<LiveFailureTelemetry>({
    clippingRisk: 0,
    saturationRisk: 0,
    freezeRisk: 0,
    activeGlyphs: 0,
    peakLuminance: 0.3,
    overallState: 'Nominal',
  });

  useEffect(() => {
    const el = runRefs.current[activeRunId];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeRunId, experiments.length]);

  const activeRun = useMemo(
    () => experiments.find((e) => e.record.run_id === activeRunId) ?? experiments[0],
    [experiments, activeRunId],
  );

  const effectiveMembers: SuiteMemberConfig[] = useMemo(() => {
    if (soloMechanismId) {
      return [{ mechanismId: soloMechanismId }];
    }
    return activeRun.members.filter((m) => !disabledLayers[`${activeRun.record.run_id}:${m.mechanismId}`]);
  }, [activeRun, disabledLayers, soloMechanismId]);

  const toggleLayer = (mechId: MechanismId) => {
    const key = `${activeRun.record.run_id}:${mechId}`;
    setDisabledLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadAudioFile(file);
    }
    e.target.value = '';
  };

  const runStatus = statusGlyph(activeRun.record.status);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[336px_minmax(0,1fr)]">
      {/* Left Control & Experiment Column */}
      <aside className="flex flex-col gap-5">
        {/* Synthetic Probes & Audio Source */}
        <section className="border border-[#1E2736] bg-[#10151E] p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">Stereo Signal Source</h2>
            <span className="font-mono text-xs text-slate-400">
              {audioActive ? (uploadedFileName ? 'Live File DSP' : 'Web Audio Live') : 'Synthetic DSP'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Select stereo audio probe">
            {(['mixed_stereo_program', 'transient_impulse_train', 'sustained_chord_sweep', 'broadband_noise_burst'] as ProbeId[]).map(
              (probeId) => {
                const selected = activeProbe === probeId && !uploadedFileName;
                return (
                  <button
                    key={probeId}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelectProbe(probeId)}
                    className={`min-h-[40px] px-2.5 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap truncate focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                      selected
                        ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/50'
                        : 'bg-[#0B0F16] text-slate-300 border border-[#1E2736] hover:border-slate-600 hover:text-white'
                    }`}
                  >
                    {PROBE_METADATA[probeId].shortLabel}
                  </button>
                );
              },
            )}
          </div>

          <p className="mt-3 text-xs leading-relaxed text-slate-400">
            {uploadedFileName
              ? `Analyzing mixed stereo file: ${uploadedFileName} (no isolated stems).`
              : PROBE_METADATA[activeProbe].description}
          </p>

          <div className="mt-3 flex items-center justify-between border-t border-[#1E2736] pt-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              onChange={handleFileChange}
              className="hidden"
              aria-label="Upload local stereo audio file"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[38px] items-center gap-2 border border-[#273347] bg-[#0B0F16] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/60 hover:text-white whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
              Load Stereo Track
            </button>
            <button
              type="button"
              onClick={() => setShowAxes((v) => !v)}
              aria-pressed={showAxes}
              className="inline-flex min-h-[38px] items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-slate-200 whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              {showAxes ? 'Hide Grid' : 'Show Grid'}
            </button>
          </div>
        </section>

        {/* Lineage Experiment Selector */}
        <section className="border border-[#1E2736] bg-[#10151E] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Experiment Lineage</h2>
            <span className="font-mono text-xs tabular-nums text-slate-400">
              {experiments.length} runs
            </span>
          </div>

          <div className="max-h-[280px] space-y-1.5 overflow-y-auto pr-1" role="listbox" aria-label="Experiment runs">
            {experiments.map((run) => {
              const selected = !soloMechanismId && run.record.run_id === activeRun.record.run_id;
              const st = statusGlyph(run.record.status);
              return (
                <button
                  key={run.record.run_id}
                  ref={(node) => {
                    runRefs.current[run.record.run_id] = node;
                  }}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onClearSolo();
                    onSelectRun(run.record.run_id);
                  }}
                  className={`w-full border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                    selected
                      ? 'border-cyan-500/60 bg-cyan-500/10'
                      : 'border-[#1B2331] bg-[#0B0F16] hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-100">
                      {run.record.run_id}
                    </span>
                    <span className={`font-mono text-[11px] font-medium ${st.className}`}>
                      {st.text}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-300">{run.title}</div>
                  <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-slate-400">
                    <span>{run.record.operation}</span>
                    <span aria-hidden="true">·</span>
                    <span>Chem {run.record.chemistry_score.toFixed(1)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Q {run.record.quality_score.total}/100</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Open-Ended Mutation Loop Controls */}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#1E2736] pt-3">
            <button
              type="button"
              onClick={onMutateActive}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 border border-cyan-500/50 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 whitespace-nowrap"
            >
              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
              Mutate Suite
            </button>
            <button
              type="button"
              onClick={onInvertActive}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/20 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Invert Mapping
            </button>
          </div>
        </section>

        {/* Active Suite Layer Stack */}
        <section className="border border-[#1E2736] bg-[#10151E] p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              {soloMechanismId ? 'Solo Mechanism Preview' : 'Active Compositing Stack'}
            </h2>
            {soloMechanismId && (
              <button
                type="button"
                onClick={onClearSolo}
                className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
              >
                Return to Suite
              </button>
            )}
          </div>

          <div className="space-y-2">
            {(soloMechanismId ? [{ mechanismId: soloMechanismId }] : activeRun.members).map((member) => {
              const spec = MECHANISMS[member.mechanismId];
              const key = `${activeRun.record.run_id}:${member.mechanismId}`;
              const enabled = soloMechanismId ? true : !disabledLayers[key];
              const role = getEffectiveRole(member.mechanismId, member.roleOverride);
              const blend = getEffectiveBlend(member.mechanismId, member.blendOverride);
              const ts = getEffectiveTimescale(member.mechanismId, member.timescaleOverride);
              return (
                <div
                  key={member.mechanismId}
                  className="flex items-start justify-between gap-2 border-b border-[#1A2230] pb-2 last:border-b-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-200">{spec.name}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {role} · {blend} · {ts}
                      {member.invertPolarity ? ' · inverted' : ''}
                      {member.luminanceGovernor ? ' · governed' : ''}
                    </div>
                  </div>
                  {!soloMechanismId && (
                    <button
                      type="button"
                      onClick={() => toggleLayer(member.mechanismId)}
                      aria-pressed={enabled}
                      aria-label={`Toggle ${spec.name} layer`}
                      className={`min-h-[30px] shrink-0 border px-2 text-[11px] font-mono transition-colors ${
                        enabled
                          ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                          : 'border-[#243043] bg-[#0B0F16] text-slate-500'
                      }`}
                    >
                      {enabled ? 'On' : 'Off'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </aside>

      {/* Main Optical Stage & Mixed Stereo Telemetry */}
      <div className="flex min-w-0 flex-col gap-5">
        {/* Stage Header Strip */}
        <section className="border border-[#1E2736] bg-[#10151E]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2736] px-4 py-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h1 className="text-base font-semibold text-slate-100">
                  {soloMechanismId
                    ? MECHANISMS[soloMechanismId].name
                    : `${activeRun.record.run_id} — ${activeRun.title}`}
                </h1>
                {!soloMechanismId && (
                  <span className={`font-mono text-xs ${runStatus.className}`}>
                    {runStatus.text}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                {soloMechanismId ? MECHANISMS[soloMechanismId].summary : activeRun.hypothesis}
              </p>
            </div>

            {!soloMechanismId && (
              <div className="flex items-center gap-5 font-mono text-xs tabular-nums">
                <div>
                  <span className="text-slate-400">Chemistry </span>
                  <span className="text-base font-semibold text-cyan-300">
                    {activeRun.record.chemistry_score.toFixed(1)}
                  </span>
                  <span className="text-slate-500">/10</span>
                </div>
                <div>
                  <span className="text-slate-400">Quality </span>
                  <span className="text-base font-semibold text-slate-100">
                    {activeRun.record.quality_score.total}
                  </span>
                  <span className="text-slate-500">/100</span>
                </div>
              </div>
            )}
          </div>

          {/* Real-Time Canvas Viewport */}
          <div className="relative p-3">
            <StageCanvas
              members={effectiveMembers}
              featuresRef={featuresRef}
              elapsedRef={elapsedRef}
              showAxes={showAxes}
              onTelemetry={setTelemetry}
              testId="av-stage-canvas"
            />
            {/* Compact Live Failure Guard Readout */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 font-mono text-xs tabular-nums text-slate-400">
              <div className="flex flex-wrap items-center gap-4">
                <span>
                  Guard:{' '}
                  <strong
                    className={
                      telemetry.overallState === 'Nominal'
                        ? 'font-medium text-emerald-400'
                        : 'font-medium text-amber-400'
                    }
                  >
                    {telemetry.overallState}
                  </strong>
                </span>
                <span>Peak Lum {(telemetry.peakLuminance * 100).toFixed(0)}%</span>
                <span>Clip Risk {(telemetry.clippingRisk * 100).toFixed(0)}%</span>
                <span>Noise Sat {(telemetry.saturationRisk * 100).toFixed(0)}%</span>
                <span>Freeze {(telemetry.freezeRisk * 100).toFixed(0)}%</span>
              </div>
              <span className="text-slate-500">
                Probe: {uploadedFileName ?? PROBE_METADATA[activeProbe].label}
              </span>
            </div>
          </div>
        </section>

        {/* 8-Channel Mixed Stereo Feature Analyzer Strip */}
        <section className="border border-[#1E2736] bg-[#10151E] p-4" aria-label="Mixed stereo audio features">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              Mixed Stereo Feature Vector (8 Channels, Zero Stems)
            </h2>
            <span className="font-mono text-xs text-slate-400">
              L/R Mid-Side + STFT Observables
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {STEREO_FEATURE_KEYS.map((key) => {
              const meta = FEATURE_META[key];
              const rawVal = displayFeatures[key];
              const pct = Math.round(Math.max(0, Math.min(1, meta.norm(rawVal))) * 100);
              const barColor =
                meta.tone === 'amber'
                  ? 'bg-amber-400'
                  : meta.tone === 'cyan'
                    ? 'bg-cyan-400'
                    : 'bg-slate-300';
              return (
                <div
                  key={key}
                  className="border border-[#1B2331] bg-[#0B0F16] px-3 py-2.5"
                >
                  <div className="truncate font-mono text-[11px] text-slate-400" title={meta.label}>
                    {meta.label}
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <span className="font-mono text-lg font-semibold tabular-nums text-slate-100">
                      {meta.format(rawVal)}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">{meta.unit}</span>
                  </div>
                  <div className="mt-2 h-1 w-full bg-[#192231]">
                    <div
                      className={`h-full ${barColor}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 3 Synthetic Probes Sanity Verification Strip */}
        {!soloMechanismId && (
          <section className="border border-[#1E2736] bg-[#10151E] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">
                Synthetic Probe Sanity Check ({activeRun.record.run_id})
              </h2>
              <span className="font-mono text-xs text-slate-400">
                Click a probe card to audition live
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {activeRun.probeChecks.map((check) => {
                const v = verdictStyle(check.verdict);
                const isSelected = activeProbe === check.probeId && !uploadedFileName;
                return (
                  <button
                    key={check.probeId}
                    type="button"
                    onClick={() => onSelectProbe(check.probeId)}
                    className={`border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                      isSelected
                        ? 'border-cyan-500/60 bg-cyan-500/10'
                        : 'border-[#1B2331] bg-[#0B0F16] hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100">
                        {check.probeLabel}
                      </span>
                      <span className={`font-mono text-xs font-medium ${v.className}`}>
                        {v.label}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{check.note}</p>
                    <div className="mt-2.5 flex items-center gap-3 font-mono text-[11px] tabular-nums text-slate-400">
                      <span>Lum {Math.round(check.peakLuminance * 100)}%</span>
                      <span>·</span>
                      <span>Sat {Math.round(check.noiseEntropy * 100)}%</span>
                      <span>·</span>
                      <span>Act {Math.round(check.motionActivity * 100)}%</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
