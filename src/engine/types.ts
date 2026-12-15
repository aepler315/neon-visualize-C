/**
 * Core domain types for Sonograph Lab:
 * strictly mixed-stereo audio features, novel visual mechanisms,
 * suite chemistry scoring, synthetic probes, and JSONL experiment ledger.
 */

export const STEREO_FEATURE_KEYS = [
  'sub_low_mid_ratio',
  'high_mid_air_ratio',
  'spectral_flux',
  'onset_density',
  'harmonic_percussive_ratio',
  'spectral_centroid_hz',
  'mid_side_width',
  'phase_correlation',
] as const;

export type StereoFeatureKey = (typeof STEREO_FEATURE_KEYS)[number];

export interface StereoAudioFeatures {
  /** E[20..140Hz] / E[140..800Hz], normalized [0, 1] */
  sub_low_mid_ratio: number;
  /** E[6k..18kHz] / E[1.2k..6kHz], normalized [0, 1] */
  high_mid_air_ratio: number;
  /** Half-wave rectified frame-to-frame spectral magnitude delta [0, 1] */
  spectral_flux: number;
  /** Adaptive-threshold onset event rate mapped [0, 1] (0..16 Hz) */
  onset_density: number;
  /** Mixed-stereo harmonic vs percussive energy ratio [0, 1] */
  harmonic_percussive_ratio: number;
  /** Power-weighted spectral centroid in Hz [60, 12000] */
  spectral_centroid_hz: number;
  /** RMS(Side) / (RMS(Mid) + RMS(Side)) in [0, 1] */
  mid_side_width: number;
  /** Zero-lag L/R Pearson correlation in [-1, 1] */
  phase_correlation: number;
}

export type DepthRole = 'background' | 'midground' | 'foreground';
export type BlendModeRule = 'source-over' | 'screen' | 'multiply' | 'lighter' | 'difference';
export type TimescaleClass = 'slow' | 'medium' | 'fast';
export type GrammarFamily =
  | 'topographic-field'
  | 'architectural-optics'
  | 'phase-interferometry';

export type MechanismId =
  | 'isobaric_topography'
  | 'birefringent_caustics'
  | 'lissajous_strain_lattice'
  | 'catenary_filament_loom'
  | 'chladni_fracture_glyphs'
  | 'venturi_air_sheen'
  | 'phase_eclipse_vernier';

export interface SignalEquation {
  parameter: string;
  formula: string;
  features: StereoFeatureKey[];
  range: string;
}

export interface FailureSpec {
  clipping: string;
  noise_saturation: string;
  static_freeze: string;
}

export interface MechanismSpec {
  id: MechanismId;
  name: string;
  shortName: string;
  summary: string;
  role: DepthRole;
  blendMode: BlendModeRule;
  timescale: TimescaleClass;
  timeConstantSec: number;
  grammar: GrammarFamily;
  /** Normalized sensitivity weights across the 8 mixed stereo features (sum = 1.0) */
  featureWeights: Record<StereoFeatureKey, number>;
  dominantFeature: StereoFeatureKey;
  equations: SignalEquation[];
  stateMemoryRules: string[];
  failureConditions: FailureSpec;
  /** Peak luminance contribution budget [0, 1] for compositing conflict modeling */
  luminanceBudget: number;
}

export interface SuiteMemberConfig {
  mechanismId: MechanismId;
  roleOverride?: DepthRole;
  blendOverride?: BlendModeRule;
  invertPolarity?: boolean;
  luminanceGovernor?: boolean;
  timescaleOverride?: TimescaleClass;
  /** Custom mapping override note for mutations / inversions */
  mappingOverride?: string;
  /** Optional custom feature weight override for inversions/perturbations */
  featureWeightsOverride?: Partial<Record<StereoFeatureKey, number>>;
}

export interface ChemistryBreakdown {
  orthogonality: number; // 0..10
  depthSeparation: number; // 0..10
  timescaleContrast: number; // 0..10
  grammarCoherence: number; // 0..10
  total: number; // 0..10
  dominantCollisions: Array<{
    feature: StereoFeatureKey;
    mechanisms: MechanismId[];
  }>;
  roleCollisions: Array<{
    role: DepthRole;
    mechanisms: MechanismId[];
  }>;
  blendConflicts: string[];
  coveredFeatures: StereoFeatureKey[];
  diagnostics: string[];
}

export type ProbeId =
  | 'mixed_stereo_program'
  | 'transient_impulse_train'
  | 'sustained_chord_sweep'
  | 'broadband_noise_burst';

export interface ProbeDiagnostic {
  probeId: Exclude<ProbeId, 'mixed_stereo_program'>;
  probeLabel: string;
  verdict: 'pass' | 'warn' | 'fail';
  peakLuminance: number;
  noiseEntropy: number;
  motionActivity: number;
  note: string;
}

export type ExperimentOperation = 'explore' | 'combine' | 'mutate' | 'invert/perturb';
export type ExperimentStatus = 'promoted' | 'iterated' | 'pruned';

export interface QualityScoreBreakdown {
  total: number; // 0..100
  novelty: number; // 0..25
  audio_fit: number; // 0..25
  suite_chemistry: number; // 0..25
  legibility: number; // 0..25
}

/**
 * Exact JSONL ledger schema requested by the user prompt.
 * Every record serializes to one valid JSON object line with zero omitted fields.
 */
export interface ExperimentLedgerRecord {
  run_id: string;
  parent_id: string | null;
  operation: ExperimentOperation;
  suite: MechanismId[];
  feature_mappings: Record<string, string>;
  chemistry_score: number;
  failure_modes: string[];
  trade_offs: string;
  quality_score: QualityScoreBreakdown;
  status: ExperimentStatus;
}

/** Full UI + analytical experiment bundle wrapping the strict JSONL record */
export interface ExperimentRun {
  record: ExperimentLedgerRecord;
  title: string;
  hypothesis: string;
  isHighRiskMutation: boolean;
  members: SuiteMemberConfig[];
  chemistry: ChemistryBreakdown;
  probeChecks: ProbeDiagnostic[];
}

export interface LiveFailureTelemetry {
  clippingRisk: number; // 0..1
  saturationRisk: number; // 0..1
  freezeRisk: number; // 0..1
  activeGlyphs: number;
  peakLuminance: number;
  overallState: 'Nominal' | 'Clipping Risk' | 'Saturation Risk' | 'Freeze Risk';
}
