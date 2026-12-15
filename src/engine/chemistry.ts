import {
  getDominantFeature,
  getEffectiveBlend,
  getEffectiveRole,
  getEffectiveTimescale,
  getEffectiveWeights,
  MECHANISMS,
} from './mechanisms';
import {
  ChemistryBreakdown,
  DepthRole,
  GrammarFamily,
  MechanismId,
  STEREO_FEATURE_KEYS,
  StereoFeatureKey,
  SuiteMemberConfig,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function cosineSimilarity(
  a: Record<StereoFeatureKey, number>,
  b: Record<StereoFeatureKey, number>,
): number {
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (const key of STEREO_FEATURE_KEYS) {
    dot += a[key] * b[key];
    magA += a[key] * a[key];
    magB += b[key] * b[key];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

const GRAMMAR_COMPAT: Record<GrammarFamily, Record<GrammarFamily, number>> = {
  'topographic-field': {
    'topographic-field': 0.92,
    'architectural-optics': 0.95,
    'phase-interferometry': 0.88,
  },
  'architectural-optics': {
    'topographic-field': 0.95,
    'architectural-optics': 0.9,
    'phase-interferometry': 0.91,
  },
  'phase-interferometry': {
    'topographic-field': 0.88,
    'architectural-optics': 0.91,
    'phase-interferometry': 0.84,
  },
};

/**
 * Deterministic Suite Chemistry Scoring Model (0.0 – 10.0)
 * Evaluates candidate suites (2–4 mechanisms) across:
 *   (a) Feature Orthogonality (0.30) — cosine separation + dominant-channel collision penalty
 *   (b) Depth & Compositing Separation (0.25) — Z-plane role diversity + blend compatibility
 *   (c) Timescale Contrast (0.25) — slow phrase/harmonic drift vs fast transient punch
 *   (d) Aesthetic Grammar Coherence (0.20) — visual language cohesion & difference-blend governance
 */
export function scoreSuiteChemistry(members: SuiteMemberConfig[]): ChemistryBreakdown {
  const n = members.length;
  if (n === 0) {
    return {
      orthogonality: 0,
      depthSeparation: 0,
      timescaleContrast: 0,
      grammarCoherence: 0,
      total: 0,
      dominantCollisions: [],
      roleCollisions: [],
      blendConflicts: [],
      coveredFeatures: [],
      diagnostics: ['Empty suite cannot be scored.'],
    };
  }

  const effective = members.map((m) => {
    const spec = MECHANISMS[m.mechanismId];
    const weights = getEffectiveWeights(m.mechanismId, m.featureWeightsOverride);
    const dominant = getDominantFeature(weights);
    const role = getEffectiveRole(m.mechanismId, m.roleOverride);
    const blend = getEffectiveBlend(m.mechanismId, m.blendOverride);
    const timescale = getEffectiveTimescale(m.mechanismId, m.timescaleOverride);
    return {
      config: m,
      spec,
      weights,
      dominant,
      role,
      blend,
      timescale,
    };
  });

  // ---------------------------------------------------------------------------
  // (a) Feature Orthogonality (0..10)
  // ---------------------------------------------------------------------------
  const pairCount = (n * (n - 1)) / 2;
  let cosSum = 0;
  let domCollisionPairs = 0;

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      cosSum += cosineSimilarity(effective[i].weights, effective[j].weights);
      if (effective[i].dominant === effective[j].dominant) {
        domCollisionPairs++;
      }
    }
  }

  const avgCosine = pairCount > 0 ? cosSum / pairCount : 0;

  // Group dominant collisions for diagnostics
  const domMap = new Map<StereoFeatureKey, MechanismId[]>();
  for (const item of effective) {
    const list = domMap.get(item.dominant) ?? [];
    list.push(item.spec.id);
    domMap.set(item.dominant, list);
  }
  const dominantCollisions = Array.from(domMap.entries())
    .filter(([, list]) => list.length > 1)
    .map(([feature, mechanisms]) => ({ feature, mechanisms }));

  // Total unique features driven meaningfully (weight >= 0.15)
  const coveredSet = new Set<StereoFeatureKey>();
  for (const item of effective) {
    for (const key of STEREO_FEATURE_KEYS) {
      if (item.weights[key] >= 0.14) coveredSet.add(key);
    }
  }
  const coveredFeatures = Array.from(coveredSet);
  const coverageRatio = coveredFeatures.length / STEREO_FEATURE_KEYS.length;

  const collisionRate = pairCount > 0 ? domCollisionPairs / pairCount : 0;
  const rawOrth = 1 - avgCosine * 0.85 - collisionRate * 0.48 + coverageRatio * 0.16;
  const orthogonality = round1(clamp(rawOrth * 10, 0.5, 10));

  // ---------------------------------------------------------------------------
  // (b) Depth & Compositing Separation (0..10)
  // ---------------------------------------------------------------------------
  const roleMap = new Map<DepthRole, MechanismId[]>();
  for (const item of effective) {
    const list = roleMap.get(item.role) ?? [];
    list.push(item.spec.id);
    roleMap.set(item.role, list);
  }
  const roleCollisions = Array.from(roleMap.entries())
    .filter(([, list]) => list.length > 1)
    .map(([role, mechanisms]) => ({ role, mechanisms }));

  const hasBg = roleMap.has('background');
  const hasMg = roleMap.has('midground');
  const hasFg = roleMap.has('foreground');
  const uniqueRoles = roleMap.size;

  let depthScore = 0;
  if (uniqueRoles === 3) depthScore = 9.4;
  else if (uniqueRoles === 2 && hasBg && hasFg) depthScore = 7.8;
  else if (uniqueRoles === 2 && hasBg && hasMg) depthScore = 7.4;
  else if (uniqueRoles === 2 && hasMg && hasFg) depthScore = 5.4;
  else depthScore = 2.6;

  // Penalize role collisions unless mitigated by multiply/governor on a 4-layer quadrature suite
  const blendConflicts: string[] = [];
  for (const col of roleCollisions) {
    const colMembers = effective.filter((e) => e.role === col.role);
    const hasMultiplyBridge = colMembers.some((e) => e.blend === 'multiply');
    const allGoverned = colMembers.some((e) => e.config.luminanceGovernor);
    if (col.role === 'midground' && hasMultiplyBridge && allGoverned) {
      depthScore -= 0.4; // controlled quadrature depth-bridging
    } else if (col.role === 'foreground') {
      depthScore -= 2.8;
      blendConflicts.push(
        `Dual foreground Z-plane collision (${col.mechanisms.join(' + ')}) causes mutual occlusion.`,
      );
    } else {
      depthScore -= 1.9;
      blendConflicts.push(
        `Shared ${col.role} depth slot (${col.mechanisms.join(' + ')}) weakens figure-ground separation.`,
      );
    }
  }

  // Evaluate additive luminance stack & blend conflicts
  const additiveCount = effective.filter(
    (e) => e.blend === 'screen' || e.blend === 'lighter',
  ).length;
  const totalLumBudget = effective.reduce(
    (acc, e) => acc + e.spec.luminanceBudget * (e.config.luminanceGovernor ? 0.72 : 1.0),
    0,
  );
  if (additiveCount >= 3 && totalLumBudget > 1.15) {
    depthScore -= 1.8;
    blendConflicts.push(
      `Excessive additive blend stacking (${additiveCount} screen/lighter layers) risks highlight clipping.`,
    );
  }
  const hasDiff = effective.some((e) => e.blend === 'difference');
  const diffGoverned = effective.some(
    (e) => e.blend === 'difference' && e.config.luminanceGovernor,
  );
  if (hasDiff && !diffGoverned) {
    depthScore -= 1.2;
    blendConflicts.push(
      'Ungoverned difference compositing creates polarity inversion clashes over textured backgrounds.',
    );
  }
  if (!hasBg) {
    depthScore -= 1.5;
    blendConflicts.push('No background spatial anchor layer; foreground floats without tonal reference.');
  }
  if (effective.some((e) => e.config.luminanceGovernor) && uniqueRoles >= 3) {
    depthScore += 0.4;
  }

  const depthSeparation = round1(clamp(depthScore, 0.8, 10));

  // ---------------------------------------------------------------------------
  // (c) Timescale Contrast (0..10)
  // ---------------------------------------------------------------------------
  const hasSlow = effective.some((e) => e.timescale === 'slow');
  const hasMed = effective.some((e) => e.timescale === 'medium');
  const hasFast = effective.some((e) => e.timescale === 'fast');

  let timeScore = 3.0;
  if (hasSlow && hasMed && hasFast) timeScore = 9.6;
  else if (hasSlow && hasFast) timeScore = 8.6;
  else if (hasSlow && hasMed) timeScore = 6.2;
  else if (hasMed && hasFast) timeScore = 5.4;
  else if (hasFast && !hasSlow && !hasMed) timeScore = 1.8;
  else timeScore = 2.8;

  // Check if a timescale inversion perturbation was applied cleanly or destructively
  const invertedBgFast = effective.some(
    (e) => e.role === 'background' && e.timescale === 'fast',
  );
  if (invertedBgFast) {
    timeScore -= 2.0;
  }

  const timescaleContrast = round1(clamp(timeScore, 0.8, 10));

  // ---------------------------------------------------------------------------
  // (d) Aesthetic Grammar Coherence (0..10)
  // ---------------------------------------------------------------------------
  let compatSum = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      compatSum += GRAMMAR_COMPAT[effective[i].spec.grammar][effective[j].spec.grammar];
    }
  }
  let grammarBase = pairCount > 0 ? (compatSum / pairCount) * 10 : 8.5;

  // Penalize ungoverned difference blend or polarity inversions that break optical cohesion
  if (hasDiff && !diffGoverned && effective.some((e) => e.spec.grammar === 'topographic-field')) {
    grammarBase -= 2.1;
  }
  if (hasDiff && diffGoverned) {
    grammarBase -= 0.4; // controlled bold contrast
  }
  const hasPolarityInvert = effective.some((e) => e.config.invertPolarity);
  if (hasPolarityInvert && !effective.some((e) => e.config.luminanceGovernor)) {
    grammarBase -= 1.4;
  }
  if (roleCollisions.some((c) => c.role === 'foreground')) {
    grammarBase -= 1.8;
  }
  if (uniqueRoles === 3 && dominantCollisions.length === 0 && !blendConflicts.length) {
    grammarBase += 0.5;
  }

  const grammarCoherence = round1(clamp(grammarBase, 1.0, 10));

  // Weighted composite (0.0 – 10.0)
  const total = round1(
    clamp(
      orthogonality * 0.3 +
        depthSeparation * 0.25 +
        timescaleContrast * 0.25 +
        grammarCoherence * 0.2,
      0,
      10,
    ),
  );

  // Human-readable empirical diagnostics
  const diagnostics: string[] = [];
  if (dominantCollisions.length === 0) {
    diagnostics.push(
      `Zero dominant-channel collisions across ${coveredFeatures.length}/8 mixed stereo features.`,
    );
  } else {
    for (const c of dominantCollisions) {
      diagnostics.push(
        `Dominant-channel clash on ${c.feature}: ${c.mechanisms.join(' & ')} compete for identical audio dynamics.`,
      );
    }
  }
  if (hasSlow && hasFast) {
    diagnostics.push(
      hasMed
        ? 'Full 3-tier timescale hierarchy (slow harmonic drift + medium spatial weave + fast transient bite).'
        : 'Strong slow/fast timescale polarity anchors phrase drift against transient punctuation.',
    );
  } else if (!hasSlow) {
    diagnostics.push(
      'Missing slow timescale anchor: all active layers react rapidly, inducing visual fatigue.',
    );
  } else if (!hasFast) {
    diagnostics.push(
      'Missing fast transient responder: rhythmic impulses feel sluggish or visually delayed.',
    );
  }
  for (const bc of blendConflicts) {
    diagnostics.push(bc);
  }

  return {
    orthogonality,
    depthSeparation,
    timescaleContrast,
    grammarCoherence,
    total,
    dominantCollisions,
    roleCollisions,
    blendConflicts,
    coveredFeatures,
    diagnostics,
  };
}
