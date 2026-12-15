import React from 'react';
import { Eye } from 'lucide-react';
import { MECHANISM_LIST } from '../engine/mechanisms';
import { MechanismId, STEREO_FEATURE_KEYS } from '../engine/types';

interface MechanismsViewProps {
  onPreviewSolo: (id: MechanismId) => void;
}

export const MechanismsView: React.FC<MechanismsViewProps> = ({ onPreviewSolo }) => {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1E2736] pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Novel Mixed-Stereo Visualization Mechanisms
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-400">
            Seven non-generic procedural mechanisms driven strictly by mixed stereo observables.
            Each specification defines exact signal-to-parameter equations, explicit state/memory
            rules, and measurable clipping, visual noise saturation, and static-freeze failure conditions.
          </p>
        </div>
        <div className="font-mono text-xs tabular-nums text-slate-400">
          {MECHANISM_LIST.length} mechanisms · 3 depth roles · 3 timescales
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {MECHANISM_LIST.map((mech, index) => {
          const activeWeights = STEREO_FEATURE_KEYS.filter((k) => mech.featureWeights[k] > 0);
          return (
            <article
              key={mech.id}
              className="flex flex-col justify-between border border-[#1E2736] bg-[#10151E] p-5"
            >
              <div>
                {/* Header Row */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-xs text-slate-400">
                      0{index + 1}. {mech.id}
                    </div>
                    <h2 className="mt-0.5 text-lg font-semibold text-slate-100">{mech.name}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPreviewSolo(mech.id)}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 border border-[#273347] bg-[#0B0F16] px-3 py-1.5 text-xs font-medium text-cyan-300 transition-colors hover:border-cyan-500/60 hover:bg-cyan-500/10 whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Preview Solo
                  </button>
                </div>

                {/* Unboxed Metadata Line (Zero-Pill Discipline) */}
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-slate-400">
                  <span>Role: {mech.role}</span>
                  <span aria-hidden="true">·</span>
                  <span>Blend: {mech.blendMode}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Timescale: {mech.timescale} (τ = {mech.timeConstantSec}s)
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Grammar: {mech.grammar}</span>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-slate-300">{mech.summary}</p>

                {/* Feature Sensitivity Vector */}
                <div className="mt-4 border-t border-[#1A2230] pt-3">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200">Mixed-Stereo Feature Sensitivity</span>
                    <span className="font-mono text-[11px] text-cyan-300">
                      Dominant: {mech.dominantFeature}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {activeWeights.map((k) => {
                      const pct = Math.round(mech.featureWeights[k] * 100);
                      return (
                        <div key={k} className="grid grid-cols-[180px_1fr_40px] items-center gap-2 font-mono text-xs">
                          <span className="truncate text-slate-400">{k}</span>
                          <div className="h-1.5 bg-[#0B0F16]">
                            <div
                              className={
                                k === mech.dominantFeature ? 'h-full bg-cyan-400' : 'h-full bg-slate-500'
                              }
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-right tabular-nums text-slate-300">{pct}%</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Exact Equations */}
                <div className="mt-4 border-t border-[#1A2230] pt-3">
                  <h3 className="mb-2 text-xs font-semibold text-slate-200">
                    Exact Signal-to-Parameter Equations
                  </h3>
                  <div className="space-y-1.5">
                    {mech.equations.map((eq) => (
                      <div
                        key={eq.parameter}
                        className="border border-[#1A2230] bg-[#0B0F16] px-3 py-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-200">{eq.parameter}</span>
                          <span className="font-mono text-[11px] text-slate-400">{eq.range}</span>
                        </div>
                        <div className="mt-1 font-mono text-xs text-cyan-200">{eq.formula}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* State & Memory Rules */}
                <div className="mt-4 border-t border-[#1A2230] pt-3">
                  <h3 className="mb-1.5 text-xs font-semibold text-slate-200">
                    Explicit State & Memory Rules
                  </h3>
                  <ul className="space-y-1 text-xs leading-relaxed text-slate-300">
                    {mech.stateMemoryRules.map((rule, idx) => (
                      <li key={idx} className="flex gap-2">
                        <span className="font-mono text-slate-500">–</span>
                        <span>{rule}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Failure Conditions */}
                <div className="mt-4 border-t border-[#1A2230] pt-3">
                  <h3 className="mb-2 text-xs font-semibold text-slate-200">
                    Failure Conditions & Guards
                  </h3>
                  <dl className="space-y-1.5 text-xs leading-relaxed">
                    <div className="grid grid-cols-[118px_1fr] gap-2">
                      <dt className="font-mono text-rose-400">Clipping</dt>
                      <dd className="text-slate-300">{mech.failureConditions.clipping}</dd>
                    </div>
                    <div className="grid grid-cols-[118px_1fr] gap-2">
                      <dt className="font-mono text-amber-400">Noise Saturation</dt>
                      <dd className="text-slate-300">{mech.failureConditions.noise_saturation}</dd>
                    </div>
                    <div className="grid grid-cols-[118px_1fr] gap-2">
                      <dt className="font-mono text-slate-400">Static Freeze</dt>
                      <dd className="text-slate-300">{mech.failureConditions.static_freeze}</dd>
                    </div>
                  </dl>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
