import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSuiteChemistry } from './chemistry';
import {
  createCustomCombinedExperiment,
  createMutatedExperiment,
  INITIAL_EXPERIMENTS,
  serializeLedgerToJsonl,
} from './experiments';
import { MECHANISM_LIST } from './mechanisms';
import { evaluateSuiteOnSyntheticProbes, sampleProbeFeatures } from './probes';
import { STEREO_FEATURE_KEYS } from './types';

test('defines at least 5 novel mechanisms with exact equations, state rules, and failure modes', () => {
  assert.ok(MECHANISM_LIST.length >= 5, 'Must define at least 5 novel mechanisms');
  for (const mech of MECHANISM_LIST) {
    assert.ok(mech.equations.length >= 3, `${mech.id} must define >= 3 exact equations`);
    assert.ok(mech.stateMemoryRules.length >= 2, `${mech.id} must define explicit state/memory rules`);
    assert.ok(mech.failureConditions.clipping.length > 10);
    assert.ok(mech.failureConditions.noise_saturation.length > 10);
    assert.ok(mech.failureConditions.static_freeze.length > 10);

    const sumWeights = STEREO_FEATURE_KEYS.reduce((acc, k) => acc + mech.featureWeights[k], 0);
    assert.ok(
      Math.abs(sumWeights - 1.0) < 0.01,
      `${mech.id} feature weights must sum to 1.0 (got ${sumWeights})`,
    );
  }
});

test('synthetic probes produce distinct, physically accurate mixed-stereo feature signatures', () => {
  const impulse = sampleProbeFeatures('transient_impulse_train', 0.005);
  const chord = sampleProbeFeatures('sustained_chord_sweep', 4.0);
  const noiseAntiPhase = sampleProbeFeatures('broadband_noise_burst', 0.55);

  // Impulse train: high flux & onset density, low harmonic ratio
  assert.ok(impulse.spectral_flux > 0.7, 'Impulse probe must peak spectral_flux');
  assert.ok(impulse.harmonic_percussive_ratio < 0.2, 'Impulse probe must be percussive');

  // Sustained chord sweep: high harmonic ratio, very low flux/onset density
  assert.ok(chord.harmonic_percussive_ratio > 0.8, 'Chord probe must be strongly harmonic');
  assert.ok(chord.onset_density < 0.12, 'Chord probe must have minimal onset density');

  // Broadband noise burst: high air ratio and negative phase correlation dip
  assert.ok(noiseAntiPhase.high_mid_air_ratio > 0.7, 'Noise probe must drive high_mid_air_ratio');
  assert.ok(noiseAntiPhase.phase_correlation < 0, 'Noise probe must test negative phase correlation');
});

test('suite chemistry model clearly separates high-chemistry suites from clashing/redundant suites', () => {
  const highChem = INITIAL_EXPERIMENTS.find((e) => e.record.run_id === 'exp_07')!;
  const triPlane = INITIAL_EXPERIMENTS.find((e) => e.record.run_id === 'exp_03')!;
  const clashing = INITIAL_EXPERIMENTS.find((e) => e.record.run_id === 'exp_04')!;

  assert.ok(
    highChem.chemistry.total >= 8.4,
    `High-chemistry suite exp_07 expected >= 8.4, got ${highChem.chemistry.total}`,
  );
  assert.ok(
    triPlane.chemistry.total >= 8.2,
    `Tri-plane suite exp_03 expected >= 8.2, got ${triPlane.chemistry.total}`,
  );
  assert.ok(
    clashing.chemistry.total <= 4.6,
    `Clashing suite exp_04 expected <= 4.6, got ${clashing.chemistry.total}`,
  );
  assert.ok(
    highChem.chemistry.total - clashing.chemistry.total >= 4.0,
    'Gap between high-chemistry and clashing suite must be decisive (>= 4.0)',
  );

  // Explicit dominant-channel collision penalty verification
  const duplicateDriverSuite = scoreSuiteChemistry([
    { mechanismId: 'chladni_fracture_glyphs' },
    { mechanismId: 'chladni_fracture_glyphs' },
  ]);
  assert.ok(duplicateDriverSuite.dominantCollisions.length >= 1);
  assert.ok(duplicateDriverSuite.orthogonality < 4.5);
});

test('all 8 initial experiments satisfy lineage, high-risk mutation, probe, and strict JSONL schema rules', () => {
  assert.equal(INITIAL_EXPERIMENTS.length, 8);

  const ops = new Set(INITIAL_EXPERIMENTS.map((e) => e.record.operation));
  assert.ok(ops.has('explore'));
  assert.ok(ops.has('combine'));
  assert.ok(ops.has('mutate'));
  assert.ok(ops.has('invert/perturb'));

  const highRiskCount = INITIAL_EXPERIMENTS.filter((e) => e.isHighRiskMutation).length;
  assert.ok(highRiskCount >= 3, `Expected >= 3 high-risk mutations, got ${highRiskCount}`);

  const jsonl = serializeLedgerToJsonl(INITIAL_EXPERIMENTS);
  const lines = jsonl.split('\n');
  assert.equal(lines.length, 8);

  const requiredKeys = [
    'run_id',
    'parent_id',
    'operation',
    'suite',
    'feature_mappings',
    'chemistry_score',
    'failure_modes',
    'trade_offs',
    'quality_score',
    'status',
  ];

  for (const line of lines) {
    const parsed = JSON.parse(line);
    for (const k of requiredKeys) {
      assert.ok(k in parsed, `Missing required JSONL field ${k} in ${parsed.run_id}`);
    }
    assert.ok(parsed.chemistry_score >= 0 && parsed.chemistry_score <= 10);
    assert.ok(parsed.suite.length >= 2 && parsed.suite.length <= 4);
    assert.ok(Object.keys(parsed.feature_mappings).length === parsed.suite.length);
    assert.ok(parsed.failure_modes.length >= 1);
    assert.ok(parsed.trade_offs.length > 15);
    assert.ok(['promoted', 'iterated', 'pruned'].includes(parsed.status));

    const q = parsed.quality_score;
    assert.equal(q.total, q.novelty + q.audio_fit + q.suite_chemistry + q.legibility);
    assert.ok(q.total >= 0 && q.total <= 100);
  }

  // Verify high-chemistry promoted suite passes all 3 synthetic probes while clashing fails at least one
  const exp07Probes = evaluateSuiteOnSyntheticProbes(
    INITIAL_EXPERIMENTS.find((e) => e.record.run_id === 'exp_07')!.members,
  );
  const exp04Probes = evaluateSuiteOnSyntheticProbes(
    INITIAL_EXPERIMENTS.find((e) => e.record.run_id === 'exp_04')!.members,
  );
  assert.ok(exp07Probes.every((p) => p.verdict === 'pass'), 'exp_07 should pass all 3 synthetic probes');
  assert.ok(exp04Probes.some((p) => p.verdict === 'fail'), 'exp_04 should fail at least one synthetic probe');
});

test('interactive mutation, inversion, and composition generate valid child runs', () => {
  const parent = INITIAL_EXPERIMENTS[2]; // exp_03
  const mutated = createMutatedExperiment(parent, 'mutate', 9);
  assert.equal(mutated.record.run_id, 'exp_09');
  assert.equal(mutated.record.parent_id, 'exp_03');
  assert.equal(mutated.record.operation, 'mutate');

  const inverted = createMutatedExperiment(parent, 'invert/perturb', 10);
  assert.equal(inverted.record.run_id, 'exp_10');
  assert.equal(inverted.record.operation, 'invert/perturb');

  const composed = createCustomCombinedExperiment(
    ['isobaric_topography', 'lissajous_strain_lattice', 'venturi_air_sheen'],
    true,
    11,
  );
  assert.equal(composed.record.run_id, 'exp_11');
  assert.equal(composed.record.suite.length, 3);
  assert.ok(composed.chemistry.total >= 7.5);
});
