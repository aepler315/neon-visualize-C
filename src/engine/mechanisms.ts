import { MechanismId, MechanismSpec, StereoFeatureKey } from './types';

function makeWeights(partial: Partial<Record<StereoFeatureKey, number>>): Record<StereoFeatureKey, number> {
  return {
    sub_low_mid_ratio: partial.sub_low_mid_ratio ?? 0,
    high_mid_air_ratio: partial.high_mid_air_ratio ?? 0,
    spectral_flux: partial.spectral_flux ?? 0,
    onset_density: partial.onset_density ?? 0,
    harmonic_percussive_ratio: partial.harmonic_percussive_ratio ?? 0,
    spectral_centroid_hz: partial.spectral_centroid_hz ?? 0,
    mid_side_width: partial.mid_side_width ?? 0,
    phase_correlation: partial.phase_correlation ?? 0,
  };
}

export const MECHANISMS: Record<MechanismId, MechanismSpec> = {
  isobaric_topography: {
    id: 'isobaric_topography',
    name: 'Isobaric Pressure Topography',
    shortName: 'Isobaric Topo',
    summary:
      'Marching-squares barometric contour field whose ridge relief, isoline spacing, and tectonic drift evolve slowly with low-frequency pressure and harmonic continuity.',
    role: 'background',
    blendMode: 'source-over',
    timescale: 'slow',
    timeConstantSec: 1.6,
    grammar: 'topographic-field',
    featureWeights: makeWeights({
      sub_low_mid_ratio: 0.55,
      harmonic_percussive_ratio: 0.3,
      phase_correlation: 0.15,
    }),
    dominantFeature: 'sub_low_mid_ratio',
    luminanceBudget: 0.28,
    equations: [
      {
        parameter: 'Ridge Elevation Gain A(t)',
        formula: 'A(t) = 0.25 + 1.45 * b_smooth(t)',
        features: ['sub_low_mid_ratio'],
        range: '[0.25, 1.70]',
      },
      {
        parameter: 'Isoline Count N_c(t)',
        formula: 'N_c(t) = round(6 + 10 * h_smooth(t))',
        features: ['harmonic_percussive_ratio'],
        range: '[6, 16] contours',
      },
      {
        parameter: 'Tectonic Shear Angle θ(t)',
        formula: 'θ(t) = (π / 4) * (1 - ρ_smooth(t))',
        features: ['phase_correlation'],
        range: '[0, π/2] rad',
      },
      {
        parameter: 'Advection Phase Velocity φ̇(t)',
        formula: 'φ̇(t) = 0.08 + 0.32 * b_smooth(t) * (0.4 + 0.6 * h_smooth(t))',
        features: ['sub_low_mid_ratio', 'harmonic_percussive_ratio'],
        range: '[0.08, 0.40] rad/s',
      },
    ],
    stateMemoryRules: [
      'Leaky first-order integrators on sub_low_mid_ratio (τ = 1.6s), harmonic_percussive_ratio (τ = 2.2s), and phase_correlation (τ = 1.2s).',
      'Continuous phase accumulator φ_t = (φ_{t-1} + φ̇_t * Δt) mod 2π prevents contour snapping during silent dropouts.',
    ],
    failureConditions: {
      clipping: 'Elevation gain A(t) > 1.85 saturates peaks beyond scalar field bounds [-1, 1], flattening crest contours.',
      noise_saturation: 'Isoline count N_c > 18 or spatial gradient |∇P| > 3.5 collapses adjacent contour hairlines into Moire aliasing.',
      static_freeze: 'Sustained sub_low_mid_ratio < 0.05 stalls contour drift if baseline advection floor (0.08 rad/s) is removed.',
    },
  },

  birefringent_caustics: {
    id: 'birefringent_caustics',
    name: 'Birefringent Chromatic Caustics',
    shortName: 'Birefringent Caustics',
    summary:
      'Dual-ray optical caustic fold sheets split into ordinary (O) and extraordinary (E) wavefronts by stereo width and refracted along a calibrated amber-cyan dispersion axis by spectral centroid.',
    role: 'background',
    blendMode: 'screen',
    timescale: 'slow',
    timeConstantSec: 1.35,
    grammar: 'architectural-optics',
    featureWeights: makeWeights({
      spectral_centroid_hz: 0.5,
      mid_side_width: 0.35,
      harmonic_percussive_ratio: 0.15,
    }),
    dominantFeature: 'spectral_centroid_hz',
    luminanceBudget: 0.44,
    equations: [
      {
        parameter: 'Normalized Log-Centroid c_n(t)',
        formula: 'c_n(t) = clamp(ln(f_c / 80) / ln(12000 / 80), 0, 1)',
        features: ['spectral_centroid_hz'],
        range: '[0, 1]',
      },
      {
        parameter: 'Birefringent Ray Split Δn(t)',
        formula: 'Δn(t) = 0.02 + 0.24 * w_smooth(t)',
        features: ['mid_side_width'],
        range: '[0.02, 0.26] rad',
      },
      {
        parameter: 'Dispersion Hue Axis λ(t)',
        formula: 'λ(t) = 32° + 162° * c_spring(t)',
        features: ['spectral_centroid_hz'],
        range: '[32°, 194°] (amber → cyan)',
      },
      {
        parameter: 'Caustic Cusp Sharpness κ(t)',
        formula: 'κ(t) = 1.2 + 3.8 * h_smooth(t)',
        features: ['harmonic_percussive_ratio'],
        range: '[1.2, 5.0]',
      },
    ],
    stateMemoryRules: [
      'Critically damped 2nd-order spring on c_n (ω_0 = 2.4 rad/s, ζ = 0.92) tracks chord sweeps smoothly without step ringing.',
      '8-frame damped fold-sheet ring buffer (decay α = 0.86) yields gossamer optical persistence without full-canvas mud.',
    ],
    failureConditions: {
      clipping: 'Additive screen fold overlap exceeding peak luminance 0.92 washes midground linework into white glare.',
      noise_saturation: 'Rapid centroid swings |ċ_n| > 2.5/s during broadband noise smear dispersion bands across the entire viewport.',
      static_freeze: 'Pure mono mixes (mid_side_width = 0) collapse O and E rays onto one caustic ridge unless Δn_min = 0.02 holds.',
    },
  },

  lissajous_strain_lattice: {
    id: 'lissajous_strain_lattice',
    name: 'Phase-Locked Strain Lattice',
    shortName: 'Strain Lattice',
    summary:
      'Coupled spring-mesh geodesic lattice whose struts store mechanical shear energy from stereo phase decorrelation while expanding laterally with mid/side width.',
    role: 'midground',
    blendMode: 'source-over',
    timescale: 'medium',
    timeConstantSec: 0.38,
    grammar: 'phase-interferometry',
    featureWeights: makeWeights({
      phase_correlation: 0.45,
      mid_side_width: 0.4,
      sub_low_mid_ratio: 0.15,
    }),
    dominantFeature: 'phase_correlation',
    luminanceBudget: 0.34,
    equations: [
      {
        parameter: 'Lateral Parallax Scale S_x(t)',
        formula: 'S_x(t) = 0.55 + 0.85 * w_smooth(t)',
        features: ['mid_side_width'],
        range: '[0.55, 1.40]',
      },
      {
        parameter: 'Shear Torsion Angle τ_twist(t)',
        formula: 'τ_twist(t) = 0.95 * (1 - ρ_LR(t)) / 2',
        features: ['phase_correlation'],
        range: '[0.0, 0.95] rad',
      },
      {
        parameter: 'Longitudinal Compression k_y(t)',
        formula: 'k_y(t) = 1.0 + 0.42 * b_smooth(t)',
        features: ['sub_low_mid_ratio'],
        range: '[1.0, 1.42]',
      },
      {
        parameter: 'Strut Strain Opacity α_ij(t)',
        formula: 'α_ij(t) = clamp(0.18 + 0.72 * |ε_ij(t)|, 0.12, 0.90)',
        features: ['phase_correlation', 'mid_side_width'],
        range: '[0.12, 0.90]',
      },
    ],
    stateMemoryRules: [
      'Verlet-damped elastic velocity per lattice node: v_i(t) = 0.88 * v_i(t-1) + k_s * (x_i* - x_i(t-1)) * Δt.',
      '32-frame rolling ring buffer of ρ_LR computes phase variance σ_ρ² to cross-fade diagonal shear trusses.',
    ],
    failureConditions: {
      clipping: 'Anti-phase stereo (ρ_LR → -1) at maximum width folds lattice cells over themselves if τ_twist > 1.15.',
      noise_saturation: 'Under-damped spring resonance (ζ < 0.3) excites chaotic mesh ringing on rapid rhythmic transients.',
      static_freeze: 'Locked mono signal (ρ_LR = +1, mid_side_width = 0) leaves lattice motionless at zero strain.',
    },
  },

  catenary_filament_loom: {
    id: 'catenary_filament_loom',
    name: 'Harmonic Catenary Filament Loom',
    shortName: 'Catenary Loom',
    summary:
      'Tensioned architectural suspension filaments whose fractional standing-wave harmonic mode and catenary coherence track tonal purity, centroid pitch, and upper-register air.',
    role: 'midground',
    blendMode: 'screen',
    timescale: 'medium',
    timeConstantSec: 0.42,
    grammar: 'architectural-optics',
    featureWeights: makeWeights({
      harmonic_percussive_ratio: 0.45,
      spectral_centroid_hz: 0.35,
      high_mid_air_ratio: 0.2,
    }),
    dominantFeature: 'harmonic_percussive_ratio',
    luminanceBudget: 0.38,
    equations: [
      {
        parameter: 'Fractional Harmonic Mode m(t)',
        formula: 'm(t) = 1.0 + 5.0 * c_n(t)',
        features: ['spectral_centroid_hz'],
        range: '[1.0, 6.0] harmonics',
      },
      {
        parameter: 'Catenary Coherence Q(t)',
        formula: 'Q(t) = 0.15 + 0.85 * h_env(t)',
        features: ['harmonic_percussive_ratio'],
        range: '[0.15, 1.0]',
      },
      {
        parameter: 'Air Micro-Shimmer δ_air(t)',
        formula: 'δ_air(t) = 0.04 + 0.34 * a_smooth(t)',
        features: ['high_mid_air_ratio'],
        range: '[0.04, 0.38]',
      },
      {
        parameter: 'Filament Displacement y_k(u,t)',
        formula: 'y_k = y_{0,k} + A_k * Q * sin(mπu + ψ_k) * cos(ω_k t) + δ_air * sin(19πu + 3t)',
        features: ['harmonic_percussive_ratio', 'spectral_centroid_hz', 'high_mid_air_ratio'],
        range: '±48 px per filament',
      },
    ],
    stateMemoryRules: [
      'Phase-continuous oscillator bank ψ_k(t) = ψ_k(t-1) + ω_k(t) * Δt prevents waveform discontinuities during sweeps.',
      'Asymmetric envelope follower on Q(t): fast attack (τ_a = 0.09s), slow harmonic release (τ_r = 0.75s).',
    ],
    failureConditions: {
      clipping: 'Standing excursion exceeding lane spacing merges adjacent luminous ribbons into a clipped horizontal band.',
      noise_saturation: 'Sustained high_mid_air_ratio > 0.85 under white noise vibrates all 14 filaments into unreadable static.',
      static_freeze: 'Pure impulse train (harmonic_percussive_ratio → 0) flattens filaments unless coherence floor Q_min = 0.15 holds.',
    },
  },

  chladni_fracture_glyphs: {
    id: 'chladni_fracture_glyphs',
    name: 'Transient Fracture Glyphs',
    shortName: 'Fracture Glyphs',
    summary:
      'Ballistic geometric fissure scars and calibrated vernier arcs nucleated exclusively by adaptive spectral-flux onsets, with density-governed decay half-lives.',
    role: 'foreground',
    blendMode: 'lighter',
    timescale: 'fast',
    timeConstantSec: 0.06,
    grammar: 'phase-interferometry',
    featureWeights: makeWeights({
      spectral_flux: 0.5,
      onset_density: 0.35,
      high_mid_air_ratio: 0.15,
    }),
    dominantFeature: 'spectral_flux',
    luminanceBudget: 0.42,
    equations: [
      {
        parameter: 'Onset Nucleation Trigger',
        formula: 'spawn iff F(t) > μ_F(t) + 1.35 * σ_F(t) and t_ref ≥ 0.055s',
        features: ['spectral_flux'],
        range: 'Boolean event',
      },
      {
        parameter: 'Fracture Radius R_g',
        formula: 'R_g = 18 + 92 * clamp(F(t), 0, 1)',
        features: ['spectral_flux'],
        range: '[18, 110] px',
      },
      {
        parameter: 'Crowding-Governed Decay τ_decay(t)',
        formula: 'τ_decay(t) = 0.52 / (1 + 2.4 * D_onset(t))',
        features: ['onset_density'],
        range: '[0.15, 0.52] s',
      },
      {
        parameter: 'Spark Reticle Count N_s',
        formula: 'N_s = round(2 + 8 * a(t))',
        features: ['high_mid_air_ratio'],
        range: '[2, 10] vectors',
      },
    ],
    stateMemoryRules: [
      'Bounded 28-slot ring pool of active glyphs (FIFO eviction on overflow) with exponential fade exp(-(t - t_0) / τ_decay).',
      '1.5-second rolling mean μ_F and std σ_F adapt nucleation threshold automatically across quiet and loud mixes.',
    ],
    failureConditions: {
      clipping: 'Additive lighter stacking of >6 co-located glyphs clips highlights to pure white.',
      noise_saturation: 'Broadband noise bursts or >12 Hz impulse trains flood foreground coverage (>40%) without τ_decay throttling.',
      static_freeze: 'Smooth sustained chord sweep yields zero onsets (empty foreground) — requires active BG/MG companions.',
    },
  },

  venturi_air_sheen: {
    id: 'venturi_air_sheen',
    name: 'Venturi High-Air Micro-Shear',
    shortName: 'Venturi Air Sheen',
    summary:
      'Directional laminar streamline needles concentrated along high-curvature optical shear zones, encoding upper-register air and flux velocity with an anti-saturation opacity governor.',
    role: 'foreground',
    blendMode: 'screen',
    timescale: 'fast',
    timeConstantSec: 0.075,
    grammar: 'topographic-field',
    featureWeights: makeWeights({
      high_mid_air_ratio: 0.5,
      spectral_flux: 0.3,
      onset_density: 0.2,
    }),
    dominantFeature: 'high_mid_air_ratio',
    luminanceBudget: 0.32,
    equations: [
      {
        parameter: 'Streamline Velocity v_air(t)',
        formula: 'v_air(t) = 24 + 260 * a(t) * (0.35 + 0.65 * F(t))',
        features: ['high_mid_air_ratio', 'spectral_flux'],
        range: '[24, 284] px/s',
      },
      {
        parameter: 'Needle Length L_air(t)',
        formula: 'L_air(t) = 8 + 46 * clamp(a(t) * (1 - 0.35 * D_onset(t)), 0, 1)',
        features: ['high_mid_air_ratio', 'onset_density'],
        range: '[8, 54] px',
      },
      {
        parameter: 'Active Streamline Count K(t)',
        formula: 'K(t) = round(14 + 54 * clamp(0.65 * a(t) + 0.35 * D_onset(t), 0, 1))',
        features: ['high_mid_air_ratio', 'onset_density'],
        range: '[14, 68] needles',
      },
      {
        parameter: 'Anti-Saturation Opacity α_air(t)',
        formula: 'α_air(t) = 0.58 / (1 + 1.15 * D_onset(t) * F(t))',
        features: ['onset_density', 'spectral_flux'],
        range: '[0.27, 0.58]',
      },
    ],
    stateMemoryRules: [
      '68 toroidal streamline agents carrying 4-point velocity tail buffers for curved aerodynamic shear arcs.',
      'Fast velocity low-pass filter (τ = 0.07s) prevents single-frame needle teleportation during noise spikes.',
    ],
    failureConditions: {
      clipping: 'Bright screen streaks crossing caustic cusps wash local legibility unless luminance-throttled.',
      noise_saturation: 'Broadband noise simultaneously maximizes a(t) and F(t), causing snow-like clutter without α_air throttling.',
      static_freeze: 'Sub-heavy low-passed mixes (a(t) < 0.08) shrink needles to minimal 8px drifting ticks.',
    },
  },

  phase_eclipse_vernier: {
    id: 'phase_eclipse_vernier',
    name: 'Anti-Phase Vernier Interferometer',
    shortName: 'Phase Vernier',
    summary:
      'Counter-rotating optical vernier dials composited via difference inversion; coherent mono collapses quietly into a calibrated horizon while stereo phase decorrelation reveals stark moire interference.',
    role: 'midground',
    blendMode: 'difference',
    timescale: 'fast',
    timeConstantSec: 0.11,
    grammar: 'phase-interferometry',
    featureWeights: makeWeights({
      phase_correlation: 0.5,
      onset_density: 0.3,
      spectral_centroid_hz: 0.2,
    }),
    dominantFeature: 'phase_correlation',
    luminanceBudget: 0.55,
    equations: [
      {
        parameter: 'Vernier Split Angle Δθ(t)',
        formula: 'Δθ(t) = (π / 2) * (1 - ρ_LR(t))',
        features: ['phase_correlation'],
        range: '[0, π] rad',
      },
      {
        parameter: 'Vernier Tick Count N_ticks(t)',
        formula: 'N_ticks(t) = round(12 + 36 * c_n(t))',
        features: ['spectral_centroid_hz'],
        range: '[12, 48] ticks',
      },
      {
        parameter: 'Radial Impulse Expansion r_pulse(t)',
        formula: 'r_pulse(t) = 1.0 + 0.28 * D_onset(t)',
        features: ['onset_density'],
        range: '[1.0, 1.28]',
      },
    ],
    stateMemoryRules: [
      'Schmitt trigger hysteresis on ρ_LR < 0.25 (release > 0.40) ramps difference polarity over 180ms to suppress 60Hz strobe.',
      'Smooth angular momentum integrator tracks counter-rotation drift continuously across phase zero-crossings.',
    ],
    failureConditions: {
      clipping: 'Rapid polarity inversion around ρ_LR ≈ 0 causes abrupt full-frame luminance polarity flips.',
      noise_saturation: 'Unbuffered difference blending over dense background contours induces high-frequency checkerboard strobe.',
      static_freeze: 'Pure mono signals (ρ_LR = +1) collapse Δθ = 0, leaving only a single neutral reticle ring.',
    },
  },
};

export const MECHANISM_LIST: MechanismSpec[] = Object.values(MECHANISMS);

export function getEffectiveRole(
  id: MechanismId,
  override?: MechanismSpec['role'],
): MechanismSpec['role'] {
  return override ?? MECHANISMS[id].role;
}

export function getEffectiveBlend(
  id: MechanismId,
  override?: MechanismSpec['blendMode'],
): MechanismSpec['blendMode'] {
  return override ?? MECHANISMS[id].blendMode;
}

export function getEffectiveTimescale(
  id: MechanismId,
  override?: MechanismSpec['timescale'],
): MechanismSpec['timescale'] {
  return override ?? MECHANISMS[id].timescale;
}

export function getEffectiveWeights(
  id: MechanismId,
  override?: Partial<Record<StereoFeatureKey, number>>,
): Record<StereoFeatureKey, number> {
  if (!override) return MECHANISMS[id].featureWeights;
  const merged = { ...MECHANISMS[id].featureWeights, ...override };
  const total = Object.values(merged).reduce((acc, v) => acc + Math.max(0, v), 0) || 1;
  const normalized = { ...merged };
  (Object.keys(normalized) as StereoFeatureKey[]).forEach((k) => {
    normalized[k] = Number((Math.max(0, normalized[k]) / total).toFixed(4));
  });
  return normalized;
}

export function getDominantFeature(weights: Record<StereoFeatureKey, number>): StereoFeatureKey {
  let bestKey: StereoFeatureKey = 'sub_low_mid_ratio';
  let bestVal = -1;
  (Object.keys(weights) as StereoFeatureKey[]).forEach((k) => {
    if (weights[k] > bestVal) {
      bestVal = weights[k];
      bestKey = k;
    }
  });
  return bestKey;
}
