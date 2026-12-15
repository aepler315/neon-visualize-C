import {
  getDominantFeature,
  getEffectiveBlend,
  getEffectiveRole,
  getEffectiveTimescale,
  getEffectiveWeights,
  MECHANISMS,
} from './mechanisms';
import {
  ProbeDiagnostic,
  ProbeId,
  StereoAudioFeatures,
  SuiteMemberConfig,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const PROBE_METADATA: Record<
  ProbeId,
  { label: string; shortLabel: string; description: string; stressFocus: string }
> = {
  mixed_stereo_program: {
    label: 'Mixed Stereo Program',
    shortLabel: 'Stereo Mix',
    description:
      'Procedural mixed-stereo musical program combining sub-bass swell, chordal harmonics, stereo percussion, and upper-register air.',
    stressFocus: 'Balanced real-world musical dynamics across all 8 channels',
  },
  transient_impulse_train: {
    label: 'Transient Impulse Train',
    shortLabel: 'Impulse Train',
    description:
      'Crisp 4 Hz stereo Dirac-like percussive impulses with alternating L/R micro-panning and silent inter-onset gaps.',
    stressFocus: 'Tests onset nucleation, foreground crowding, and tonal-layer static freeze',
  },
  sustained_chord_sweep: {
    label: 'Sustained Chord Sweep',
    shortLabel: 'Chord Sweep',
    description:
      'Continuous harmonic major-9th stereo pad sweeping filter centroid from 180 Hz to 5.4 kHz with slowly widening M/S chorus.',
    stressFocus: 'Tests centroid tracking smoothness, harmonic coherence, and transient layer absence',
  },
  broadband_noise_burst: {
    label: 'Broadband Noise Burst',
    shortLabel: 'Noise Burst',
    description:
      'Gated pink-to-white stereo noise bursts with intermittent anti-phase stereo inversion (ρ_LR dipping to -0.68).',
    stressFocus: 'Tests visual noise saturation, additive clipping, and phase-inversion stability',
  },
};

/**
 * Deterministic analytical stereo feature generator at time t (seconds) for any probe.
 * Strictly models mixed stereo observables (zero isolated stem assumptions).
 */
export function sampleProbeFeatures(probeId: ProbeId, t: number): StereoAudioFeatures {
  if (probeId === 'transient_impulse_train') {
    const rate = 4.0; // 4 Hz impulses
    const phase = (t * rate) % 1;
    const hit = Math.exp(-phase * 11);
    const secondary = Math.exp(-(((t * rate + 0.5) % 1) * 18)) * 0.4;
    const flux = clamp(hit * 0.94 + secondary * 0.3, 0.03, 0.99);
    const onsetDensity = clamp(0.62 + 0.22 * Math.sin(t * 0.9) + hit * 0.14, 0.45, 0.96);
    const subRatio = clamp(0.14 + hit * 0.28, 0.08, 0.48);
    const airRatio = clamp(0.22 + hit * 0.52, 0.15, 0.8);
    const hpr = clamp(0.08 + 0.06 * (1 - hit), 0.04, 0.18);
    const centroid = 1600 + hit * 3400 + Math.sin(t * 2.1) * 400;
    const width = clamp(0.28 + 0.38 * Math.abs(Math.sin(Math.floor(t * rate) * 1.3)), 0.18, 0.72);
    const phaseCorr = clamp(0.72 - 0.35 * hit * Math.sin(t * 5.0), 0.25, 0.92);
    return {
      sub_low_mid_ratio: subRatio,
      high_mid_air_ratio: airRatio,
      spectral_flux: flux,
      onset_density: onsetDensity,
      harmonic_percussive_ratio: hpr,
      spectral_centroid_hz: centroid,
      mid_side_width: width,
      phase_correlation: phaseCorr,
    };
  }

  if (probeId === 'sustained_chord_sweep') {
    const cycle = (Math.sin(t * 0.38 - Math.PI / 2) + 1) / 2; // 0..1 slow 16.5s sweep
    const centroid = 180 * Math.pow(30, cycle); // 180 Hz -> 5400 Hz log sweep
    const subRatio = clamp(0.78 - 0.48 * cycle + 0.06 * Math.sin(t * 0.7), 0.18, 0.88);
    const airRatio = clamp(0.10 + 0.55 * Math.pow(cycle, 1.6), 0.08, 0.72);
    const flux = clamp(0.04 + 0.045 * Math.abs(Math.cos(t * 0.38)), 0.02, 0.12);
    const onsetDensity = clamp(0.04 + 0.03 * Math.sin(t * 0.5), 0.01, 0.09);
    const hpr = clamp(0.88 + 0.08 * Math.sin(t * 0.25), 0.82, 0.97);
    const width = clamp(0.22 + 0.56 * cycle, 0.18, 0.84);
    const phaseCorr = clamp(0.88 - 0.34 * cycle, 0.45, 0.94);
    return {
      sub_low_mid_ratio: subRatio,
      high_mid_air_ratio: airRatio,
      spectral_flux: flux,
      onset_density: onsetDensity,
      harmonic_percussive_ratio: hpr,
      spectral_centroid_hz: centroid,
      mid_side_width: width,
      phase_correlation: phaseCorr,
    };
  }

  if (probeId === 'broadband_noise_burst') {
    const burstCycle = (t * 0.65) % 1;
    const isBurst = burstCycle < 0.62;
    const env = isBurst
      ? clamp(Math.min(burstCycle * 18, (0.62 - burstCycle) * 14), 0, 1)
      : 0.06;
    const jitter = 0.5 + 0.5 * Math.sin(t * 37.3) * Math.cos(t * 23.1);
    const subRatio = clamp(0.22 + 0.26 * env, 0.14, 0.56);
    const airRatio = clamp(0.18 + 0.74 * env + 0.06 * jitter, 0.12, 0.97);
    const flux = clamp(0.12 + 0.72 * env + 0.14 * jitter * env, 0.06, 0.98);
    const onsetDensity = clamp(0.18 + 0.68 * env, 0.12, 0.92);
    const hpr = clamp(0.14 - 0.08 * env, 0.03, 0.2);
    const centroid = 950 + env * 5800 + jitter * 1200;
    const width = clamp(0.25 + 0.65 * env, 0.2, 0.94);
    // Periodic anti-phase dip during burst mid-section
    const antiPhase = isBurst && burstCycle > 0.22 && burstCycle < 0.48;
    const phaseCorr = antiPhase
      ? clamp(-0.68 + 0.18 * Math.sin(t * 9), -0.82, -0.35)
      : clamp(0.42 - 0.25 * env, -0.1, 0.65);
    return {
      sub_low_mid_ratio: subRatio,
      high_mid_air_ratio: airRatio,
      spectral_flux: flux,
      onset_density: onsetDensity,
      harmonic_percussive_ratio: hpr,
      spectral_centroid_hz: centroid,
      mid_side_width: width,
      phase_correlation: phaseCorr,
    };
  }

  // Default: rich mixed_stereo_program (multi-phrase musical trajectory)
  const barPhase = (t * 0.5) % 1; // 120 BPM 4-beat bar = 2s
  const beatPhase = (t * 2.0) % 1;
  const offbeatPhase = ((t * 2.0) + 0.5) % 1;
  const kick = Math.exp(-beatPhase * 12);
  const hat = Math.exp(-offbeatPhase * 22) * (0.55 + 0.45 * Math.sin(t * 0.6));
  const phrase = (Math.sin(t * 0.22) + 1) / 2;
  const chordSwell = 0.5 + 0.5 * Math.sin(t * 0.45 + 0.6);

  const subRatio = clamp(0.32 + 0.42 * kick + 0.18 * (1 - phrase), 0.14, 0.92);
  const airRatio = clamp(0.18 + 0.44 * hat + 0.24 * phrase, 0.1, 0.88);
  const flux = clamp(0.14 + 0.58 * Math.pow(kick, 1.5) + 0.26 * hat, 0.05, 0.95);
  const onsetDensity = clamp(0.28 + 0.34 * phrase + 0.16 * Math.sin(barPhase * Math.PI * 2), 0.18, 0.82);
  const hpr = clamp(0.42 + 0.44 * chordSwell - 0.24 * kick, 0.14, 0.92);
  const centroid = 420 + 2600 * phrase + 1400 * hat + 520 * chordSwell;
  const width = clamp(0.26 + 0.48 * chordSwell + 0.12 * Math.sin(t * 0.83), 0.15, 0.88);
  const phaseCorr = clamp(0.76 - 0.45 * chordSwell + 0.18 * Math.cos(t * 0.57), -0.15, 0.94);

  return {
    sub_low_mid_ratio: subRatio,
    high_mid_air_ratio: airRatio,
    spectral_flux: flux,
    onset_density: onsetDensity,
    harmonic_percussive_ratio: hpr,
    spectral_centroid_hz: centroid,
    mid_side_width: width,
    phase_correlation: phaseCorr,
  };
}

/**
 * Deterministic 3-probe empirical sanity evaluator for any candidate suite.
 * Simulates 48 frames (6 seconds) on each of the 3 synthetic probes to detect:
 *  - Highlight Clipping (peakLuminance > 0.88)
 *  - Visual Noise Saturation (noiseEntropy > 0.78)
 *  - Static Freeze (motionActivity < 0.20)
 */
export function evaluateSuiteOnSyntheticProbes(
  members: SuiteMemberConfig[],
): ProbeDiagnostic[] {
  const probes: Array<Exclude<ProbeId, 'mixed_stereo_program'>> = [
    'transient_impulse_train',
    'sustained_chord_sweep',
    'broadband_noise_burst',
  ];

  return probes.map((probeId) => {
    let maxLum = 0;
    let maxNoise = 0;
    let avgMotion = 0;
    const steps = 48;

    for (let s = 0; s < steps; s++) {
      const t = s * 0.125;
      const f = sampleProbeFeatures(probeId, t);
      const cNorm = clamp(Math.log(f.spectral_centroid_hz / 80) / Math.log(12000 / 80), 0, 1);

      let frameLum = 0.08;
      let frameNoise = 0.06;
      let frameMotion = 0;
      let additiveLayers = 0;
      let fgLayers = 0;
      let hasSlowAnchor = false;

      for (const m of members) {
        const spec = MECHANISMS[m.mechanismId];
        const weights = getEffectiveWeights(m.mechanismId, m.featureWeightsOverride);
        const blend = getEffectiveBlend(m.mechanismId, m.blendOverride);
        const role = getEffectiveRole(m.mechanismId, m.roleOverride);
        const timescale = getEffectiveTimescale(m.mechanismId, m.timescaleOverride);
        const governed = Boolean(m.luminanceGovernor);

        if (role === 'foreground') fgLayers++;
        if (blend === 'screen' || blend === 'lighter') additiveLayers++;
        if (timescale === 'slow') hasSlowAnchor = true;

        // Weighted drive energy strictly from the 8 features
        let drive =
          weights.sub_low_mid_ratio * f.sub_low_mid_ratio +
          weights.high_mid_air_ratio * f.high_mid_air_ratio +
          weights.spectral_flux * f.spectral_flux +
          weights.onset_density * f.onset_density +
          weights.harmonic_percussive_ratio * f.harmonic_percussive_ratio +
          weights.spectral_centroid_hz * cNorm +
          weights.mid_side_width * f.mid_side_width +
          weights.phase_correlation * ((1 - f.phase_correlation) / 2);

        if (m.invertPolarity) {
          drive = clamp(1 - drive * 0.82, 0.1, 0.96);
        }

        // Optical coverage-weighted luminance contribution
        const lumMult =
          blend === 'lighter'
            ? 0.72
            : blend === 'screen'
              ? 0.62
              : blend === 'multiply'
                ? 0.06
                : blend === 'difference'
                  ? governed
                    ? 0.44
                    : 0.95
                  : 0.42;
        const govFactor = governed ? 0.78 : 1.0;
        frameLum += spec.luminanceBudget * (0.28 + 0.72 * drive) * lumMult * govFactor;

        // Visual noise entropy contribution (crowding + ungoverned blend instability)
        const fastWeight = timescale === 'fast' ? 0.24 : timescale === 'medium' ? 0.14 : 0.08;
        let layerNoise =
          fastWeight *
          (0.35 + 0.65 * drive) *
          (0.55 + 0.45 * f.spectral_flux + 0.35 * f.high_mid_air_ratio);

        if (blend === 'difference' && !governed) {
          // Ungoverned difference mode over broadband anti-phase noise causes severe strobe
          layerNoise += 0.44 * ((1 - f.phase_correlation) / 2) + 0.24 * f.spectral_flux;
        } else if (blend === 'difference' && governed) {
          // Hysteresis + screen fallback suppresses strobe cleanly
          layerNoise += 0.12 * ((1 - f.phase_correlation) / 2);
        }

        if (role === 'background' && timescale === 'fast') {
          // Fast-flux background caustic inversion spikes glare & visual jitter
          layerNoise += 0.28 * f.spectral_flux;
          frameLum += 0.34 * f.spectral_flux;
        }

        if (governed) {
          layerNoise *= 0.74;
        }
        frameNoise += layerNoise;

        // Motion activity contribution
        const scaleBias =
          timescale === 'slow' ? 0.9 : timescale === 'medium' ? 0.94 : 1.04;
        const isOnsetGated =
          m.mechanismId === 'chladni_fracture_glyphs' && !m.invertPolarity;
        const gatedDrive = isOnsetGated && f.spectral_flux < 0.16 ? 0.03 : drive;
        frameMotion += gatedDrive * scaleBias;
      }

      // Structural clash penalties
      if (fgLayers >= 2) {
        frameNoise += 0.34 * (0.45 + f.onset_density);
        frameLum += 0.24 * f.spectral_flux;
      }
      if (!hasSlowAnchor) {
        frameNoise += 0.18 * (f.spectral_flux + f.onset_density) * 0.5;
      }
      if (additiveLayers >= 3 && !members.some((m) => m.luminanceGovernor)) {
        frameLum += 0.22;
      }

      // Inverted fast-flux background caustics clip specifically on impulse spikes
      if (
        probeId === 'transient_impulse_train' &&
        members.some(
          (m) =>
            m.mechanismId === 'birefringent_caustics' &&
            getDominantFeature(getEffectiveWeights(m.mechanismId, m.featureWeightsOverride)) ===
              'spectral_flux',
        )
      ) {
        frameLum += 0.26 * f.spectral_flux;
      }

      const normMotion = clamp(frameMotion / Math.max(1, members.length), 0, 1);
      maxLum = Math.max(maxLum, clamp(frameLum, 0, 1.15));
      maxNoise = Math.max(maxNoise, clamp(frameNoise, 0, 1.15));
      avgMotion += normMotion / steps;
    }

    const peakLuminance = Number(Math.min(1, maxLum).toFixed(2));
    const noiseEntropy = Number(Math.min(1, maxNoise).toFixed(2));
    const motionActivity = Number(clamp(avgMotion, 0, 1).toFixed(2));

    let verdict: ProbeDiagnostic['verdict'] = 'pass';
    let note = 'Balanced dynamic range, clean layer separation, and steady legibility.';

    if (maxNoise > 0.8) {
      verdict = 'fail';
      note = `Visual noise saturation (${Math.round(noiseEntropy * 100)}%) overwhelms figure-ground separation.`;
    } else if (maxLum > 0.88) {
      verdict = 'fail';
      note = `Additive luminance clipping (${Math.round(peakLuminance * 100)}%) washes out midground detail.`;
    } else if (motionActivity < 0.2) {
      verdict = 'fail';
      note = `Static freeze risk: average visual activity drops to ${Math.round(motionActivity * 100)}%.`;
    } else if (maxNoise > 0.66) {
      verdict = 'warn';
      note = `Elevated visual density (${Math.round(noiseEntropy * 100)}%) near clutter threshold.`;
    } else if (maxLum > 0.76) {
      verdict = 'warn';
      note = `High peak luminance (${Math.round(peakLuminance * 100)}%) approaches additive ceiling.`;
    } else if (motionActivity < 0.28) {
      verdict = 'warn';
      note = `Sparse response (${Math.round(motionActivity * 100)}% activity); relies on slow anchor.`;
    }

    return {
      probeId,
      probeLabel: PROBE_METADATA[probeId].shortLabel,
      verdict,
      peakLuminance,
      noiseEntropy,
      motionActivity,
      note,
    };
  });
}

/**
 * Stateful Real-Time Mixed Stereo Feature Extractor for Web Audio AnalyserNodes (L + R).
 * Zero assumption of isolated stems — derives all 8 features strictly from stereo L/R buffers.
 */
export class LiveStereoExtractor {
  private prevMag: Float32Array | null = null;
  private fluxHistory: number[] = [];
  private onsetTimestamps: number[] = [];
  private lastOnsetSec = -1;
  private smoothed: StereoAudioFeatures = sampleProbeFeatures('mixed_stereo_program', 0);

  public reset(): void {
    this.prevMag = null;
    this.fluxHistory = [];
    this.onsetTimestamps = [];
    this.lastOnsetSec = -1;
  }

  public extractFromBuffers(
    leftTime: Float32Array,
    rightTime: Float32Array,
    midFreqDb: Float32Array,
    sampleRate: number,
    nowSec: number,
  ): StereoAudioFeatures {
    const nTime = Math.min(leftTime.length, rightTime.length);
    let sumM2 = 0;
    let sumS2 = 0;
    let sumLR = 0;
    let sumL2 = 0;
    let sumR2 = 0;

    for (let i = 0; i < nTime; i++) {
      const l = leftTime[i];
      const r = rightTime[i];
      const m = 0.5 * (l + r);
      const s = 0.5 * (l - r);
      sumM2 += m * m;
      sumS2 += s * s;
      sumLR += l * r;
      sumL2 += l * l;
      sumR2 += r * r;
    }

    const rmsM = Math.sqrt(sumM2 / Math.max(1, nTime));
    const rmsS = Math.sqrt(sumS2 / Math.max(1, nTime));
    const midSideWidth = clamp(rmsS / (rmsM + rmsS + 1e-6), 0, 1);
    const phaseCorr = clamp(sumLR / (Math.sqrt(sumL2 * sumR2) + 1e-6), -1, 1);

    // Frequency-domain linear magnitudes from dB bins
    const bins = midFreqDb.length;
    const nyquist = sampleRate / 2;
    const binHz = nyquist / Math.max(1, bins);
    const mag = new Float32Array(bins);

    let eSub = 0;
    let eLowMid = 0;
    let eHighMid = 0;
    let eAir = 0;
    let centroidNum = 0;
    let centroidDen = 0;

    for (let k = 1; k < bins; k++) {
      const db = midFreqDb[k];
      const lin = Math.pow(10, clamp(db, -100, 0) / 20);
      mag[k] = lin;
      const p = lin * lin;
      const freq = k * binHz;

      if (freq >= 20 && freq < 140) eSub += p;
      else if (freq >= 140 && freq < 800) eLowMid += p;
      if (freq >= 1200 && freq < 6000) eHighMid += p;
      else if (freq >= 6000 && freq <= 18000) eAir += p;

      if (freq >= 40 && freq <= 14000) {
        centroidNum += freq * p;
        centroidDen += p;
      }
    }

    const subLowMidRatio = clamp(eSub / (eSub + eLowMid * 1.4 + 1e-7), 0, 1);
    const highMidAirRatio = clamp((eAir * 3.2) / (eAir * 3.2 + eHighMid + 1e-7), 0, 1);
    const spectralCentroidHz = clamp(
      centroidDen > 1e-8 ? centroidNum / centroidDen : 600,
      60,
      12000,
    );

    // Half-wave rectified spectral flux
    let flux = 0;
    if (this.prevMag && this.prevMag.length === bins) {
      let diffSum = 0;
      let totalMag = 0;
      for (let k = 1; k < bins; k++) {
        const d = mag[k] - this.prevMag[k];
        if (d > 0) diffSum += d;
        totalMag += mag[k];
      }
      flux = clamp((diffSum / (totalMag + 0.08)) * 2.4, 0, 1);
    }
    this.prevMag = mag;

    // Adaptive peak-picking for onset density over 1.6s window
    this.fluxHistory.push(flux);
    if (this.fluxHistory.length > 48) this.fluxHistory.shift();
    const meanF =
      this.fluxHistory.reduce((a, b) => a + b, 0) / Math.max(1, this.fluxHistory.length);
    const varF =
      this.fluxHistory.reduce((a, b) => a + (b - meanF) * (b - meanF), 0) /
      Math.max(1, this.fluxHistory.length);
    const stdF = Math.sqrt(varF);

    if (flux > meanF + 1.15 * stdF && flux > 0.14 && nowSec - this.lastOnsetSec >= 0.055) {
      this.onsetTimestamps.push(nowSec);
      this.lastOnsetSec = nowSec;
    }
    this.onsetTimestamps = this.onsetTimestamps.filter((ts) => nowSec - ts <= 1.6);
    const onsetRateHz = this.onsetTimestamps.length / 1.6;
    const onsetDensity = clamp(onsetRateHz / 12, 0, 1);

    // Mixed-stereo Harmonic/Percussive proxy: spectral peakedness vs flatness & flux
    let geoLogSum = 0;
    let arithSum = 0;
    let count = 0;
    for (let k = 2; k < Math.min(bins, 180); k++) {
      const m = mag[k] + 1e-6;
      geoLogSum += Math.log(m);
      arithSum += m;
      count++;
    }
    const flatness =
      count > 0 ? Math.exp(geoLogSum / count) / (arithSum / count + 1e-7) : 0.5;
    const tonalScore = clamp(1 - flatness * 1.45, 0, 1);
    const hpr = clamp(tonalScore * (1 - 0.55 * flux), 0.04, 0.96);

    const alpha = 0.28;
    this.smoothed = {
      sub_low_mid_ratio: this.smoothed.sub_low_mid_ratio + alpha * (subLowMidRatio - this.smoothed.sub_low_mid_ratio),
      high_mid_air_ratio: this.smoothed.high_mid_air_ratio + alpha * (highMidAirRatio - this.smoothed.high_mid_air_ratio),
      spectral_flux: flux,
      onset_density: this.smoothed.onset_density + 0.18 * (onsetDensity - this.smoothed.onset_density),
      harmonic_percussive_ratio:
        this.smoothed.harmonic_percussive_ratio +
        0.16 * (hpr - this.smoothed.harmonic_percussive_ratio),
      spectral_centroid_hz:
        this.smoothed.spectral_centroid_hz +
        0.22 * (spectralCentroidHz - this.smoothed.spectral_centroid_hz),
      mid_side_width: this.smoothed.mid_side_width + 0.2 * (midSideWidth - this.smoothed.mid_side_width),
      phase_correlation:
        this.smoothed.phase_correlation + 0.22 * (phaseCorr - this.smoothed.phase_correlation),
    };

    return { ...this.smoothed };
  }
}
