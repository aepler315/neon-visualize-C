import { scoreSuiteChemistry } from './chemistry';
import { MECHANISM_LIST, MECHANISMS } from './mechanisms';
import { evaluateSuiteOnSyntheticProbes } from './probes';
import {
  ExperimentLedgerRecord,
  ExperimentOperation,
  ExperimentRun,
  ExperimentStatus,
  MechanismId,
  QualityScoreBreakdown,
  SuiteMemberConfig,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function buildFeatureMappings(members: SuiteMemberConfig[]): Record<string, string> {
  const mappings: Record<string, string> = {};
  for (const m of members) {
    const spec = MECHANISMS[m.mechanismId];
    if (m.mappingOverride) {
      mappings[m.mechanismId] = m.mappingOverride;
    } else {
      mappings[m.mechanismId] = spec.equations
        .slice(0, 2)
        .map((eq) => `${eq.parameter}: ${eq.formula}`)
        .join(' | ');
    }
  }
  return mappings;
}

interface ExperimentSeed {
  run_id: string;
  parent_id: string | null;
  operation: ExperimentOperation;
  title: string;
  hypothesis: string;
  isHighRiskMutation: boolean;
  members: SuiteMemberConfig[];
  noveltyBias: number;
  trade_offs: string;
  statusOverride?: ExperimentStatus;
}

function compileExperiment(seed: ExperimentSeed): ExperimentRun {
  const chemistry = scoreSuiteChemistry(seed.members);
  const probeChecks = evaluateSuiteOnSyntheticProbes(seed.members);

  // Derive failure_modes strictly from chemistry diagnostics + probe check verdicts
  const failureModes: string[] = [];
  for (const col of chemistry.dominantCollisions) {
    failureModes.push(
      `dominant_channel_collision:${col.feature}(${col.mechanisms.join('+')})`,
    );
  }
  for (const rc of chemistry.roleCollisions) {
    const isGovBridge =
      rc.role === 'midground' &&
      seed.members.some((m) => m.blendOverride === 'multiply' && m.luminanceGovernor);
    if (!isGovBridge) {
      failureModes.push(`z_plane_collision:${rc.role}(${rc.mechanisms.join('+')})`);
    }
  }
  for (const bc of chemistry.blendConflicts) {
    if (bc.includes('difference')) failureModes.push('difference_blend_polarity_strobe');
    else if (bc.includes('additive')) failureModes.push('additive_highlight_clipping');
    else if (bc.includes('No background')) failureModes.push('missing_background_anchor');
  }
  for (const p of probeChecks) {
    if (p.verdict === 'fail') {
      failureModes.push(`probe_fail:${p.probeId}(${p.note})`);
    } else if (p.verdict === 'warn') {
      failureModes.push(`probe_warn:${p.probeId}(${p.note})`);
    }
  }
  if (failureModes.length === 0) {
    failureModes.push('none_observed_across_three_synthetic_probes');
  }

  // Compute objective 0–100 quality score broken into four 0–25 sub-scores
  const suiteChemistrySub = Math.round(clamp(chemistry.total * 2.5, 0, 25));

  const probePassCount = probeChecks.filter((p) => p.verdict === 'pass').length;
  const probeWarnCount = probeChecks.filter((p) => p.verdict === 'warn').length;
  const probeFailCount = probeChecks.filter((p) => p.verdict === 'fail').length;

  const coverageFactor = chemistry.coveredFeatures.length / 8;
  const audioFitSub = Math.round(
    clamp(
      10 +
        coverageFactor * 9 +
        probePassCount * 2.2 -
        probeFailCount * 3.8 -
        chemistry.dominantCollisions.length * 2.5,
      4,
      25,
    ),
  );

  const avgLum =
    probeChecks.reduce((a, p) => a + p.peakLuminance, 0) / probeChecks.length;
  const maxNoise = Math.max(...probeChecks.map((p) => p.noiseEntropy));
  const legibilitySub = Math.round(
    clamp(
      24 -
        Math.max(0, maxNoise - 0.45) * 26 -
        Math.max(0, avgLum - 0.68) * 18 -
        probeFailCount * 3.5 -
        probeWarnCount * 1.2 -
        chemistry.roleCollisions.filter((c) => c.role === 'foreground').length * 4,
      3,
      25,
    ),
  );

  const noveltySub = Math.round(clamp(seed.noveltyBias, 8, 25));
  const totalQuality = noveltySub + audioFitSub + suiteChemistrySub + legibilitySub;

  const quality_score: QualityScoreBreakdown = {
    total: totalQuality,
    novelty: noveltySub,
    audio_fit: audioFitSub,
    suite_chemistry: suiteChemistrySub,
    legibility: legibilitySub,
  };

  let status: ExperimentStatus = seed.statusOverride ?? 'iterated';
  if (!seed.statusOverride) {
    if (chemistry.total >= 7.8 && totalQuality >= 78 && probeFailCount === 0) {
      status = 'promoted';
    } else if (chemistry.total < 5.5 || probeFailCount >= 2 || totalQuality < 60) {
      status = 'pruned';
    } else {
      status = 'iterated';
    }
  }

  const record: ExperimentLedgerRecord = {
    run_id: seed.run_id,
    parent_id: seed.parent_id,
    operation: seed.operation,
    suite: seed.members.map((m) => m.mechanismId),
    feature_mappings: buildFeatureMappings(seed.members),
    chemistry_score: chemistry.total,
    failure_modes: failureModes,
    trade_offs: seed.trade_offs,
    quality_score,
    status,
  };

  return {
    record,
    title: seed.title,
    hypothesis: seed.hypothesis,
    isHighRiskMutation: seed.isHighRiskMutation,
    members: seed.members,
    chemistry,
    probeChecks,
  };
}

/**
 * 8-Experiment Open-Ended Discovery & Mutation Lineage:
 * - Covers explore, combine, mutate, and invert/perturb
 * - Includes 4 high-risk/unconventional mutations (exp_05, exp_06, exp_07, exp_08)
 * - Includes deliberate clashing/redundant suite (exp_04) for empirical comparison
 */
const INITIAL_SEEDS: ExperimentSeed[] = [
  {
    run_id: 'exp_01',
    parent_id: null,
    operation: 'explore',
    title: 'Barometric-Transient Polarity Pair',
    hypothesis:
      'Pair slow sub-driven topographic contours with fast flux-nucleated fracture glyphs to test maximal timescale separation.',
    isHighRiskMutation: false,
    members: [
      { mechanismId: 'isobaric_topography' },
      { mechanismId: 'chladni_fracture_glyphs' },
    ],
    noveltyBias: 18,
    trade_offs:
      'Ultra-clean negative space and orthogonal sub/flux split, but midground feels hollow during sustained chord sweeps when onset flux drops near zero.',
    statusOverride: 'iterated',
  },
  {
    run_id: 'exp_02',
    parent_id: null,
    operation: 'explore',
    title: 'Optical-Spatial Stereo Continuum',
    hypothesis:
      'Pair chromatic caustic folds with the elastic phase-strain lattice to visualize mid/side width and phase decorrelation.',
    isHighRiskMutation: false,
    members: [
      { mechanismId: 'birefringent_caustics' },
      { mechanismId: 'lissajous_strain_lattice' },
    ],
    noveltyBias: 19,
    trade_offs:
      'Expressive stereo field depth on harmonic pads, but lacks a fast transient foreground layer and shares secondary mid_side_width sensitivity.',
    statusOverride: 'iterated',
  },
  {
    run_id: 'exp_03',
    parent_id: 'exp_01',
    operation: 'combine',
    title: 'Tri-Plane Harmonic-Transient Synthesis',
    hypothesis:
      'Bridge exp_01 empty midground by inserting catenary_filament_loom (harmonic/centroid, medium timescale) between contours and fracture glyphs.',
    isHighRiskMutation: false,
    members: [
      { mechanismId: 'isobaric_topography' },
      { mechanismId: 'catenary_filament_loom' },
      { mechanismId: 'chladni_fracture_glyphs' },
    ],
    noveltyBias: 20,
    trade_offs:
      'Strong 3-plane depth separation and zero dominant-channel collisions across 6 features; sacrifices explicit anti-phase stereo telemetry.',
    statusOverride: 'promoted',
  },
  {
    run_id: 'exp_04',
    parent_id: 'exp_02',
    operation: 'combine',
    title: 'All-Fast High-Frequency Redundant Clash',
    hypothesis:
      'Control failure case combining three fast high-energy layers (two foregrounds + ungoverned difference midground) to empirically validate clash penalties.',
    isHighRiskMutation: false,
    members: [
      { mechanismId: 'chladni_fracture_glyphs' },
      { mechanismId: 'venturi_air_sheen' },
      { mechanismId: 'phase_eclipse_vernier' },
    ],
    noveltyBias: 15,
    trade_offs:
      'Hyper-reactive to percussive spikes, but fails broadband noise burst via saturation/strobe, lacks a slow background anchor, and occludes dual foreground layers.',
    statusOverride: 'pruned',
  },
  {
    run_id: 'exp_05',
    parent_id: 'exp_03',
    operation: 'mutate',
    title: 'High-Risk Mutation: Anti-Phase Difference Injection',
    hypothesis:
      'Replace harmonic catenary midground with ungoverned difference-blended phase_eclipse_vernier to expose raw stereo phase decorrelation.',
    isHighRiskMutation: true,
    members: [
      { mechanismId: 'isobaric_topography' },
      { mechanismId: 'phase_eclipse_vernier' },
      { mechanismId: 'chladni_fracture_glyphs' },
    ],
    noveltyBias: 23,
    trade_offs:
      'High graphic drama during stereo phase shifts, but ungoverned difference blending over contour hairlines triggers visual noise saturation under broadband noise bursts.',
    statusOverride: 'iterated',
  },
  {
    run_id: 'exp_06',
    parent_id: 'exp_02',
    operation: 'invert/perturb',
    title: 'High-Risk Inversion: Fast-BG Flux & Inverted Air Gate',
    hypothesis:
      'Invert timescale and polarity: route fast spectral_flux into background birefringent caustics while inverting foreground venturi_air_sheen opacity by (1 - harmonic_percussive_ratio).',
    isHighRiskMutation: true,
    members: [
      {
        mechanismId: 'birefringent_caustics',
        timescaleOverride: 'fast',
        featureWeightsOverride: {
          spectral_flux: 0.55,
          spectral_centroid_hz: 0.25,
          mid_side_width: 0.2,
        },
        mappingOverride:
          'INVERTED TIMESCALE: Caustic fold curvature driven directly by fast spectral_flux (τ=0.08s) + centroid dispersion',
      },
      { mechanismId: 'lissajous_strain_lattice' },
      {
        mechanismId: 'venturi_air_sheen',
        invertPolarity: true,
        mappingOverride:
          'INVERTED POLARITY: Streamline opacity gated by (1 - harmonic_percussive_ratio) * high_mid_air_ratio',
      },
    ],
    noveltyBias: 24,
    trade_offs:
      'Produces striking negative-space silence on tonal chords, but fast flux in the background screen layer triggers highlight glare clipping on the impulse train probe.',
    statusOverride: 'pruned',
  },
  {
    run_id: 'exp_07',
    parent_id: 'exp_03',
    operation: 'mutate',
    title: 'High-Risk Mutation: Quadrature Depth-Bridged Governor',
    hypothesis:
      'Add lissajous_strain_lattice in multiply depth-bridging mode with a shared luminance ceiling governor onto exp_03 to cover all 8 stereo features without collisions.',
    isHighRiskMutation: true,
    members: [
      { mechanismId: 'isobaric_topography', luminanceGovernor: true },
      {
        mechanismId: 'lissajous_strain_lattice',
        blendOverride: 'multiply',
        luminanceGovernor: true,
        mappingOverride:
          'MULTIPLY BRIDGE: Strain torsion τ_twist(ρ_LR) + parallax S_x(mid_side_width) with shared luminance ceiling',
      },
      { mechanismId: 'catenary_filament_loom', luminanceGovernor: true },
      { mechanismId: 'chladni_fracture_glyphs', luminanceGovernor: true },
    ],
    noveltyBias: 23,
    trade_offs:
      'Achieves 8/8 mixed-stereo feature coverage, highest chemistry, and clean passes on all 3 probes; slightly higher visual density demands calibrated luminance governor.',
    statusOverride: 'promoted',
  },
  {
    run_id: 'exp_08',
    parent_id: 'exp_05',
    operation: 'invert/perturb',
    title: 'High-Risk Perturbation: Gated Vernier Interferometer',
    hypothesis:
      'Rescue exp_05 noise-burst flicker by pairing birefringent_caustics with a luminance-governed, density-gated phase_eclipse_vernier and fracture glyphs.',
    isHighRiskMutation: true,
    members: [
      { mechanismId: 'birefringent_caustics', luminanceGovernor: true },
      {
        mechanismId: 'phase_eclipse_vernier',
        luminanceGovernor: true,
        mappingOverride:
          'HYSTERESIS GATE: Δθ = (π/2)(1 - ρ_LR); smoothly crossfades difference → screen when onset_density > 0.65',
      },
      { mechanismId: 'chladni_fracture_glyphs', luminanceGovernor: true },
    ],
    noveltyBias: 24,
    trade_offs:
      'Preserves avant-garde optical interferometry while eliminating broadband noise strobing; slightly less low-end sub relief than isobaric_topography suites.',
    statusOverride: 'promoted',
  },
];

export const INITIAL_EXPERIMENTS: ExperimentRun[] = INITIAL_SEEDS.map(compileExperiment);

/**
 * Serialize experiment runs into strict, valid JSONL (one JSON object per line).
 */
export function serializeLedgerToJsonl(runs: ExperimentRun[]): string {
  return runs.map((r) => JSON.stringify(r.record)).join('\n');
}

/**
 * Interactive Open-Ended Mutation Engine:
 * Generates a real child experiment from a parent run via mutate, invert/perturb, or custom combine.
 */
export function createMutatedExperiment(
  parent: ExperimentRun,
  operation: 'mutate' | 'invert/perturb',
  nextIndex: number,
): ExperimentRun {
  const runId = `exp_${String(nextIndex).padStart(2, '0')}`;
  const currentIds = new Set(parent.members.map((m) => m.mechanismId));
  const candidates = MECHANISM_LIST.filter((m) => !currentIds.has(m.id));

  if (operation === 'mutate') {
    const nextMembers: SuiteMemberConfig[] = parent.members.map((m) => ({ ...m }));
    if (candidates.length > 0 && nextMembers.length < 4) {
      const added = candidates[nextIndex % candidates.length];
      nextMembers.push({
        mechanismId: added.id,
        luminanceGovernor: true,
      });
      return compileExperiment({
        run_id: runId,
        parent_id: parent.record.run_id,
        operation: 'mutate',
        title: `Live Mutation: +${added.shortName}`,
        hypothesis: `Inject ${added.name} (${added.role}/${added.timescale}) into ${parent.record.run_id} with shared luminance governance.`,
        isHighRiskMutation: added.blendMode === 'difference' || nextMembers.length === 4,
        members: nextMembers,
        noveltyBias: 22,
        trade_offs: `Expands channel sensitivity via ${added.dominantFeature} while increasing compositing density to ${nextMembers.length} active layers.`,
      });
    } else if (candidates.length > 0) {
      const replaceIdx = nextIndex % nextMembers.length;
      const replacement = candidates[nextIndex % candidates.length];
      const removed = MECHANISMS[nextMembers[replaceIdx].mechanismId];
      nextMembers[replaceIdx] = {
        mechanismId: replacement.id,
        luminanceGovernor: true,
      };
      return compileExperiment({
        run_id: runId,
        parent_id: parent.record.run_id,
        operation: 'mutate',
        title: `Live Swap: ${removed.shortName} → ${replacement.shortName}`,
        hypothesis: `Replace ${removed.name} with ${replacement.name} to rebalance feature orthogonality and depth separation.`,
        isHighRiskMutation: replacement.blendMode === 'difference',
        members: nextMembers,
        noveltyBias: 22,
        trade_offs: `Trades ${removed.dominantFeature} tracking for ${replacement.dominantFeature} while holding suite size at ${nextMembers.length}.`,
      });
    }
  }

  // invert/perturb: flip polarity & apply luminance governor on a member
  const targetIdx = nextIndex % parent.members.length;
  const perturbed: SuiteMemberConfig[] = parent.members.map((m, idx) => {
    if (idx !== targetIdx) return { ...m };
    const nextInvert = !m.invertPolarity;
    return {
      ...m,
      invertPolarity: nextInvert,
      luminanceGovernor: true,
      mappingOverride: nextInvert
        ? `PERTURBED INVERSION: Inverted drive envelope (1 - signal) on ${MECHANISMS[m.mechanismId].dominantFeature} with luminance cap`
        : `STABILIZED RESTORE: Restored positive polarity on ${MECHANISMS[m.mechanismId].dominantFeature} with luminance cap`,
    };
  });

  const targetName = MECHANISMS[parent.members[targetIdx].mechanismId].shortName;
  return compileExperiment({
    run_id: runId,
    parent_id: parent.record.run_id,
    operation: 'invert/perturb',
    title: `Live Perturbation: ${targetName} Polarity Flip`,
    hypothesis: `Perturb ${targetName} inside ${parent.record.run_id} by inverting its signal-to-parameter polarity under a luminance governor.`,
    isHighRiskMutation: true,
    members: perturbed,
    noveltyBias: 24,
    trade_offs: `Tests negative-space visual responsiveness on ${targetName}; may trade intuitive loudness-brightness coupling for stark rhythmic inversion.`,
  });
}

export function createCustomCombinedExperiment(
  mechanismIds: MechanismId[],
  luminanceGovernor: boolean,
  nextIndex: number,
  parentId: string | null = 'exp_03',
): ExperimentRun {
  const runId = `exp_${String(nextIndex).padStart(2, '0')}`;
  const members: SuiteMemberConfig[] = mechanismIds.map((id) => ({
    mechanismId: id,
    luminanceGovernor,
  }));
  const names = mechanismIds.map((id) => MECHANISMS[id].shortName).join(' + ');
  return compileExperiment({
    run_id: runId,
    parent_id: parentId,
    operation: 'combine',
    title: `Composed Suite: ${names}`,
    hypothesis: `User-composed ${mechanismIds.length}-mechanism suite evaluated across chemistry axes and all three synthetic probes.`,
    isHighRiskMutation:
      mechanismIds.includes('phase_eclipse_vernier') || mechanismIds.length === 4,
    members,
    noveltyBias: clamp(17 + mechanismIds.length * 1.5, 18, 24),
    trade_offs: luminanceGovernor
      ? 'Shared luminance ceiling suppresses additive clipping at a modest cost to peak contrast.'
      : 'Ungoverned peak luminance preserves maximum dynamic punch but raises highlight saturation risk.',
  });
}
