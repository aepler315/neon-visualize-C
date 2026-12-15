import { getEffectiveBlend, getEffectiveRole, getEffectiveTimescale } from './mechanisms';
import {
  LiveFailureTelemetry,
  StereoAudioFeatures,
  SuiteMemberConfig,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

interface FractureGlyph {
  x: number;
  y: number;
  radius: number;
  angle: number;
  sparks: number;
  age: number;
  decaySec: number;
  hue: number;
  strength: number;
}

interface StreamlineAgent {
  x: number;
  y: number;
  vx: number;
  vy: number;
  seed: number;
}

interface LatticeNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * Stateful real-time procedural renderer for all 7 novel mixed-stereo mechanisms.
 * Strictly respects each mechanism's equations, memory rules, depth roles, and compositing blend rules.
 */
export class SuiteStageRenderer {
  // Isobaric topography state
  private subSmooth = 0.4;
  private hprSmooth = 0.5;
  private rhoSmooth = 0.6;
  private topoPhase = 0;

  // Birefringent caustics 2nd-order critically damped spring
  private cSpring = 0.35;
  private cVel = 0;
  private widthSmooth = 0.4;
  private causticHistory: Array<{ c: number; w: number; h: number; t: number }> = [];

  // Strain lattice Verlet memory (7x5 grid = 35 nodes)
  private readonly gridCols = 7;
  private readonly gridRows = 5;
  private latticeNodes: LatticeNode[] = [];
  private rhoRing: number[] = [];

  // Catenary loom phase-continuous oscillators
  private catenaryPhases: number[] = Array.from({ length: 12 }, (_, i) => i * 0.52);
  private qEnv = 0.5;
  private airSmooth = 0.3;

  // Chladni fracture glyph bounded 28-slot ring pool
  private glyphs: FractureGlyph[] = [];
  private fluxRing: number[] = [];
  private refractorySec = 0;
  private glyphSeed = 1;

  // Venturi streamline toroidal agents (68 agents)
  private streamlines: StreamlineAgent[] = [];
  private airVelSmooth = 60;

  // Anti-phase vernier hysteresis state
  private vernierPhase = 0;
  private vernierDiffMix = 0;
  private vernierSchmittHigh = false;

  // Frame telemetry trackers
  private lastTime = 0;
  private lowMotionAccum = 0;

  constructor() {
    for (let r = 0; r < this.gridRows; r++) {
      for (let c = 0; c < this.gridCols; c++) {
        this.latticeNodes.push({
          x: (c + 0.5) / this.gridCols,
          y: (r + 0.5) / this.gridRows,
          vx: 0,
          vy: 0,
        });
      }
    }
    for (let i = 0; i < 68; i++) {
      // Deterministic golden-ratio initial distribution
      const gx = ((i * 0.61803398875) % 1);
      const gy = ((i * 0.38196601125 + 0.17) % 1);
      this.streamlines.push({
        x: gx,
        y: gy,
        vx: 0.15,
        vy: 0,
        seed: i * 1.37,
      });
    }
  }

  public reset(): void {
    this.glyphs = [];
    this.causticHistory = [];
    this.fluxRing = [];
    this.rhoRing = [];
    this.refractorySec = 0;
    this.lowMotionAccum = 0;
  }

  private nextRand(): number {
    this.glyphSeed = (this.glyphSeed * 1664525 + 1013904223) >>> 0;
    return this.glyphSeed / 4294967296;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    features: StereoAudioFeatures,
    members: SuiteMemberConfig[],
    elapsedSec: number,
    showAxes = true,
  ): LiveFailureTelemetry {
    const dt = clamp(this.lastTime === 0 ? 1 / 60 : elapsedSec - this.lastTime, 0.004, 0.05);
    this.lastTime = elapsedSec;

    const cNorm = clamp(
      Math.log(Math.max(60, features.spectral_centroid_hz) / 80) / Math.log(12000 / 80),
      0,
      1,
    );

    // Update shared memory integrators
    this.subSmooth += (1 - Math.exp(-dt / 1.6)) * (features.sub_low_mid_ratio - this.subSmooth);
    this.hprSmooth +=
      (1 - Math.exp(-dt / 2.2)) * (features.harmonic_percussive_ratio - this.hprSmooth);
    this.rhoSmooth += (1 - Math.exp(-dt / 1.2)) * (features.phase_correlation - this.rhoSmooth);
    this.widthSmooth += (1 - Math.exp(-dt / 0.85)) * (features.mid_side_width - this.widthSmooth);
    this.airSmooth += (1 - Math.exp(-dt / 0.18)) * (features.high_mid_air_ratio - this.airSmooth);

    // Critically damped spring for centroid (ω_0 = 2.4, ζ = 0.92)
    const omega0 = 2.4;
    const zeta = 0.92;
    const cAcc = omega0 * omega0 * (cNorm - this.cSpring) - 2 * zeta * omega0 * this.cVel;
    this.cVel += cAcc * dt;
    this.cSpring = clamp(this.cSpring + this.cVel * dt, 0, 1);

    // Asymmetric envelope for catenary coherence Q
    const tauQ = features.harmonic_percussive_ratio > this.qEnv ? 0.09 : 0.75;
    this.qEnv += (1 - Math.exp(-dt / tauQ)) * (features.harmonic_percussive_ratio - this.qEnv);

    // Rolling rings
    this.fluxRing.push(features.spectral_flux);
    if (this.fluxRing.length > 90) this.fluxRing.shift();
    this.rhoRing.push(features.phase_correlation);
    if (this.rhoRing.length > 32) this.rhoRing.shift();

    // Base obsidian optical-bench canvas fill
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#080B10';
    ctx.fillRect(0, 0, width, height);

    // Subtle scientific coordinate graticule
    if (showAxes) {
      this.drawCoordinateGrid(ctx, width, height);
    }

    // Sort active layers cleanly by effective Z-plane: background -> midground -> foreground
    const roleOrder = { background: 0, midground: 1, foreground: 2 };
    const ordered = [...members].sort(
      (a, b) =>
        roleOrder[getEffectiveRole(a.mechanismId, a.roleOverride)] -
        roleOrder[getEffectiveRole(b.mechanismId, b.roleOverride)],
    );

    const anyGovernor = members.some((m) => m.luminanceGovernor);
    let estLum = 0.08;
    let estNoise = 0;

    for (const member of ordered) {
      const blend = getEffectiveBlend(member.mechanismId, member.blendOverride);
      const govScale = member.luminanceGovernor ? 0.76 : 1.0;

      ctx.save();
      ctx.globalCompositeOperation = blend;

      switch (member.mechanismId) {
        case 'isobaric_topography':
          estLum +=
            this.drawIsobaricTopography(ctx, width, height, features, member, dt, govScale) *
            0.28;
          break;
        case 'birefringent_caustics':
          estLum +=
            this.drawBirefringentCaustics(
              ctx,
              width,
              height,
              features,
              cNorm,
              member,
              elapsedSec,
              govScale,
            ) * 0.42;
          break;
        case 'lissajous_strain_lattice':
          estLum +=
            this.drawStrainLattice(ctx, width, height, features, member, dt, govScale) * 0.3;
          break;
        case 'catenary_filament_loom':
          estLum +=
            this.drawCatenaryLoom(
              ctx,
              width,
              height,
              features,
              cNorm,
              member,
              dt,
              elapsedSec,
              govScale,
            ) * 0.34;
          break;
        case 'chladni_fracture_glyphs':
          {
            const gMetric = this.drawFractureGlyphs(
              ctx,
              width,
              height,
              features,
              cNorm,
              member,
              dt,
              govScale,
            );
            estLum += gMetric.lum * 0.42;
            estNoise += gMetric.noise;
          }
          break;
        case 'venturi_air_sheen':
          {
            const vMetric = this.drawVenturiAirSheen(
              ctx,
              width,
              height,
              features,
              member,
              dt,
              elapsedSec,
              govScale,
            );
            estLum += vMetric.lum * 0.3;
            estNoise += vMetric.noise;
          }
          break;
        case 'phase_eclipse_vernier':
          {
            const pMetric = this.drawPhaseVernier(
              ctx,
              width,
              height,
              features,
              cNorm,
              member,
              dt,
              govScale,
            );
            estLum += pMetric.lum * 0.45;
            estNoise += pMetric.noise;
          }
          break;
      }

      ctx.restore();
    }

    // Shared luminance ceiling governor subtle optical veil if active
    if (anyGovernor && estLum > 0.78) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = `rgba(8, 11, 16, ${clamp((estLum - 0.78) * 0.55, 0, 0.28)})`;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
      estLum = Math.min(estLum, 0.82);
    }

    ctx.restore();

    // Compute live failure telemetry
    const motionSignal =
      features.spectral_flux * 0.35 +
      features.mid_side_width * 0.25 +
      Math.abs(1 - features.phase_correlation) * 0.2 +
      features.sub_low_mid_ratio * 0.2;
    if (motionSignal < 0.16) {
      this.lowMotionAccum = Math.min(5, this.lowMotionAccum + dt);
    } else {
      this.lowMotionAccum = Math.max(0, this.lowMotionAccum - dt * 2);
    }

    const clippingRisk = clamp((estLum - 0.58) / 0.42, 0, 1);
    const saturationRisk = clamp(
      estNoise +
        (members.filter((m) => getEffectiveRole(m.mechanismId, m.roleOverride) === 'foreground')
          .length >= 2
          ? 0.28 * features.onset_density
          : 0),
      0,
      1,
    );
    const freezeRisk = clamp(this.lowMotionAccum / 3.0, 0, 1);

    let overallState: LiveFailureTelemetry['overallState'] = 'Nominal';
    if (clippingRisk > 0.74) overallState = 'Clipping Risk';
    else if (saturationRisk > 0.72) overallState = 'Saturation Risk';
    else if (freezeRisk > 0.65) overallState = 'Freeze Risk';

    return {
      clippingRisk: Number(clippingRisk.toFixed(2)),
      saturationRisk: Number(saturationRisk.toFixed(2)),
      freezeRisk: Number(freezeRisk.toFixed(2)),
      activeGlyphs: this.glyphs.length,
      peakLuminance: Number(clamp(estLum, 0, 1).toFixed(2)),
      overallState,
    };
  }

  private drawCoordinateGrid(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.065)';
    ctx.lineWidth = 1;
    const stepX = Math.max(64, Math.floor(w / 10));
    const stepY = Math.max(56, Math.floor(h / 6));
    ctx.beginPath();
    for (let x = stepX; x < w; x += stepX) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = stepY; y < h; y += stepY) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();

    // Center cross reticle
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.beginPath();
    ctx.moveTo(w / 2 - 14, h / 2);
    ctx.lineTo(w / 2 + 14, h / 2);
    ctx.moveTo(w / 2, h / 2 - 14);
    ctx.lineTo(w / 2, h / 2 + 14);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * 1. Isobaric Pressure Topography (Marching-squares barometric contour lines)
   */
  private drawIsobaricTopography(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    features: StereoAudioFeatures,
    member: SuiteMemberConfig,
    dt: number,
    govScale: number,
  ): number {
    const b = member.invertPolarity ? 1 - this.subSmooth : this.subSmooth;
    const hpr = this.hprSmooth;
    const gainA = 0.25 + 1.45 * b;
    const contourLevels = clamp(Math.round(6 + 10 * hpr), 6, 16);
    const shearTheta = (Math.PI / 4) * (1 - this.rhoSmooth);
    const phiDot = 0.08 + 0.32 * b * (0.4 + 0.6 * hpr);
    this.topoPhase = (this.topoPhase + phiDot * dt) % (Math.PI * 200);

    const cols = 26;
    const rows = 16;
    const cellW = w / cols;
    const cellH = h / rows;

    const cosT = Math.cos(shearTheta);
    const sinT = Math.sin(shearTheta);
    const field: number[][] = new Array(rows + 1);

    for (let r = 0; r <= rows; r++) {
      field[r] = new Array(cols + 1);
      const ny = (r / rows - 0.5) * 3.1;
      for (let c = 0; c <= cols; c++) {
        const nx = (c / cols - 0.5) * 4.4;
        const rx = nx * cosT - ny * sinT;
        const ry = nx * sinT + ny * cosT;
        const v1 = Math.sin(rx * 1.25 + this.topoPhase) * Math.cos(ry * 1.15 - this.topoPhase * 0.6);
        const v2 =
          0.55 *
          Math.sin(
            Math.hypot(rx - 0.7 * Math.cos(this.topoPhase * 0.4), ry + 0.4) * 2.1 -
              this.topoPhase * 0.85,
          );
        const v3 = 0.32 * Math.cos(rx * 2.1 - ry * 1.7 + this.topoPhase * 0.5);
        field[r][c] = (v1 + v2 + v3) * gainA * 0.62;
      }
    }

    // Subtle bathymetric atmospheric underglow
    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.52,
      10,
      w * 0.5,
      h * 0.52,
      Math.max(w, h) * 0.65,
    );
    grad.addColorStop(0, `rgba(14, 116, 144, ${0.14 * b * govScale})`);
    grad.addColorStop(1, 'rgba(8, 11, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Marching squares contour extraction
    for (let lvl = 0; lvl < contourLevels; lvl++) {
      const iso = -0.95 + (1.9 * lvl) / Math.max(1, contourLevels - 1);
      const isMajor = lvl % 3 === 0;
      const depthAlpha = (isMajor ? 0.36 : 0.17) * (0.55 + 0.45 * b) * govScale;
      ctx.strokeStyle =
        iso > 0.15
          ? `rgba(56, 189, 248, ${depthAlpha})`
          : `rgba(100, 116, 139, ${depthAlpha * 0.9})`;
      ctx.lineWidth = isMajor ? 1.25 : 0.75;
      ctx.beginPath();

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const tl = field[r][c];
          const tr = field[r][c + 1];
          const br = field[r + 1][c + 1];
          const bl = field[r + 1][c];

          const pts: Array<[number, number]> = [];
          const interp = (a: number, bVal: number) =>
            Math.abs(bVal - a) < 1e-5 ? 0.5 : (iso - a) / (bVal - a);

          if ((tl < iso) !== (tr < iso)) {
            pts.push([(c + interp(tl, tr)) * cellW, r * cellH]);
          }
          if ((tr < iso) !== (br < iso)) {
            pts.push([(c + 1) * cellW, (r + interp(tr, br)) * cellH]);
          }
          if ((br < iso) !== (bl < iso)) {
            pts.push([(c + 1 - interp(br, bl)) * cellW, (r + 1) * cellH]);
          }
          if ((bl < iso) !== (tl < iso)) {
            pts.push([c * cellW, (r + 1 - interp(bl, tl)) * cellH]);
          }

          if (pts.length >= 2) {
            ctx.moveTo(pts[0][0], pts[0][1]);
            ctx.lineTo(pts[1][0], pts[1][1]);
            if (pts.length === 4) {
              ctx.moveTo(pts[2][0], pts[2][1]);
              ctx.lineTo(pts[3][0], pts[3][1]);
            }
          }
        }
      }
      ctx.stroke();
    }

    return clamp(0.35 + 0.55 * features.sub_low_mid_ratio, 0, 1);
  }

  /**
   * 2. Birefringent Chromatic Caustics (Dual O/E ray Snell interference folds)
   */
  private drawBirefringentCaustics(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    features: StereoAudioFeatures,
    cNorm: number,
    member: SuiteMemberConfig,
    t: number,
    govScale: number,
  ): number {
    const fastInverted = getEffectiveTimescale(member.mechanismId, member.timescaleOverride) === 'fast';
    const cDrive = fastInverted
      ? clamp(features.spectral_flux * 0.72 + cNorm * 0.28, 0, 1)
      : this.cSpring;
    const wDrive = member.invertPolarity ? 1 - this.widthSmooth : this.widthSmooth;
    const hDrive = this.hprSmooth;

    this.causticHistory.push({ c: cDrive, w: wDrive, h: hDrive, t });
    if (this.causticHistory.length > 4) this.causticHistory.shift();

    const baseHue = 32 + 162 * cDrive; // calibrated amber (32) -> phosphor cyan (194)
    const deltaN = 0.02 + 0.24 * wDrive;
    const sharpness = 1.2 + 3.8 * hDrive;

    const layers = this.causticHistory.length;
    for (let li = 0; li < layers; li++) {
      const snap = this.causticHistory[li];
      const trailFade = Math.pow(0.84, layers - 1 - li);
      const raySplitPx = deltaN * w * 0.22;

      // Render Ordinary (O) and Extraordinary (E) refractive caustic ribbons
      for (const ray of [-1, 1]) {
        const hue = ray === -1 ? baseHue : clamp(baseHue + 28 * ray, 24, 208);
        const alpha = (0.08 + 0.18 * trailFade * (0.4 + 0.6 * snap.h)) * govScale;
        ctx.strokeStyle = `hsla(${hue}, 78%, ${54 + 12 * snap.c}%, ${alpha})`;
        ctx.lineWidth = (1.1 + (1.8 / sharpness)) * (ray === -1 ? 1.1 : 0.85);

        const curves = 5;
        for (let k = 0; k < curves; k++) {
          const vRatio = (k + 0.5) / curves;
          const yBase = h * (0.14 + 0.72 * vRatio);
          ctx.beginPath();
          const steps = 32;
          for (let s = 0; s <= steps; s++) {
            const u = s / steps;
            const x = u * w;
            const envelope = Math.sin(u * Math.PI);
            const foldA = Math.sin(u * Math.PI * (2.2 + 2.4 * snap.c) + snap.t * (0.45 + 0.6 * snap.c) + k * 0.65);
            const foldB = Math.cos(u * Math.PI * (3.5 + ray * 0.7) - snap.t * 0.35 + k * 1.1);
            const cusp = Math.sign(foldA) * Math.pow(Math.abs(foldA), 1 / (0.65 + 0.35 * sharpness));
            const y =
              yBase +
              envelope *
                (cusp * (26 + 44 * snap.c) + foldB * 18 + ray * raySplitPx * 0.16 * Math.sin(u * Math.PI * 2));
            if (s === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
    }

    return clamp(0.45 + 0.5 * cDrive + (fastInverted ? 0.25 * features.spectral_flux : 0), 0, 1);
  }

  /**
   * 3. Phase-Locked Strain Lattice (Verlet elastic geodesic mesh)
   */
  private drawStrainLattice(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    features: StereoAudioFeatures,
    member: SuiteMemberConfig,
    dt: number,
    govScale: number,
  ): number {
    const sx = 0.55 + 0.85 * this.widthSmooth;
    const rawTwist = 0.95 * ((1 - features.phase_correlation) / 2);
    const twist = member.invertPolarity ? 0.95 - rawTwist : rawTwist;
    const ky = 1.0 + 0.42 * this.subSmooth;

    // Phase variance across 32-frame ring buffer
    const meanRho =
      this.rhoRing.reduce((a, b) => a + b, 0) / Math.max(1, this.rhoRing.length);
    const varRho =
      this.rhoRing.reduce((a, b) => a + (b - meanRho) * (b - meanRho), 0) /
      Math.max(1, this.rhoRing.length);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const spanX = w * 0.38 * sx;
    const spanY = h * 0.34 * ky;

    // Update Verlet nodes toward strained target coordinates
    const ks = 18.0;
    for (let r = 0; r < this.gridRows; r++) {
      for (let c = 0; c < this.gridCols; c++) {
        const idx = r * this.gridCols + c;
        const node = this.latticeNodes[idx];
        const u = (c / (this.gridCols - 1)) * 2 - 1;
        const v = (r / (this.gridRows - 1)) * 2 - 1;
        const dist = Math.hypot(u, v);
        const angle = twist * dist * 0.85;
        const tx =
          (cx + (u * Math.cos(angle) - v * Math.sin(angle)) * spanX) / w;
        const ty =
          (cy + (u * Math.sin(angle) + v * Math.cos(angle)) * spanY) / h;

        node.vx = 0.86 * node.vx + ks * (tx - node.x) * dt;
        node.vy = 0.86 * node.vy + ks * (ty - node.y) * dt;
        node.x += node.vx;
        node.y += node.vy;
      }
    }

    const isMultiply = getEffectiveBlend(member.mechanismId, member.blendOverride) === 'multiply';

    // Draw strained struts and diagonal shear trusses
    for (let r = 0; r < this.gridRows; r++) {
      for (let c = 0; c < this.gridCols; c++) {
        const idx = r * this.gridCols + c;
        const n0 = this.latticeNodes[idx];
        const x0 = n0.x * w;
        const y0 = n0.y * h;

        const neighbors: number[] = [];
        if (c + 1 < this.gridCols) neighbors.push(idx + 1);
        if (r + 1 < this.gridRows) neighbors.push(idx + this.gridCols);
        if (c + 1 < this.gridCols && r + 1 < this.gridRows) {
          neighbors.push(idx + this.gridCols + 1);
        }

        for (const nIdx of neighbors) {
          const n1 = this.latticeNodes[nIdx];
          const x1 = n1.x * w;
          const y1 = n1.y * h;
          const isDiag = nIdx === idx + this.gridCols + 1;
          const strain = clamp(Math.hypot(n0.vx - n1.vx, n0.vy - n1.vy) * 45 + twist * 0.65, 0, 1);
          const alpha =
            clamp(0.16 + 0.68 * strain, 0.12, 0.84) *
            (isDiag ? clamp(0.2 + varRho * 8, 0.15, 0.7) : 1) *
            govScale;

          if (isMultiply) {
            // Multiply depth-bridging attenuates background peaks while calibrated hairline struts keep phase torsion legible
            ctx.save();
            ctx.globalCompositeOperation = 'source-over';
            ctx.strokeStyle =
              features.phase_correlation < 0.15
                ? `rgba(245, 158, 11, ${clamp(alpha * 0.48, 0.12, 0.42)})`
                : `rgba(125, 168, 212, ${clamp(alpha * 0.42, 0.1, 0.36)})`;
            ctx.lineWidth = isDiag ? 0.65 : 1.0;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.stroke();
            ctx.restore();
          } else {
            ctx.strokeStyle =
              features.phase_correlation < 0.15
                ? `rgba(245, 158, 11, ${alpha})`
                : `rgba(148, 197, 232, ${alpha})`;
            ctx.lineWidth = isDiag ? 0.75 : 1.15;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.stroke();
          }
        }

        // Calibration node tick
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = `rgba(226, 232, 240, ${(isMultiply ? 0.28 : 0.42) * govScale})`;
        ctx.fillRect(x0 - 1.5, y0 - 1.5, 3, 3);
        ctx.restore();
      }
    }

    return clamp(0.28 + 0.45 * twist + 0.2 * this.widthSmooth, 0, 1);
  }

  /**
   * 4. Harmonic Catenary Filament Loom (Fractional standing-wave suspension threads)
   */
  private drawCatenaryLoom(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    features: StereoAudioFeatures,
    cNorm: number,
    member: SuiteMemberConfig,
    dt: number,
    t: number,
    govScale: number,
  ): number {
    const modeM = 1.0 + 5.0 * cNorm;
    const rawQ = 0.15 + 0.85 * this.qEnv;
    const Q = member.invertPolarity ? clamp(1.15 - rawQ, 0.15, 1) : rawQ;
    const deltaAir = 0.04 + 0.34 * this.airSmooth;

    const filamentCount = this.catenaryPhases.length;
    const marginY = h * 0.16;
    const usableH = h - marginY * 2;
    const laneSpacing = usableH / Math.max(1, filamentCount - 1);

    for (let k = 0; k < filamentCount; k++) {
      const omega = 0.7 + k * 0.14 + cNorm * 1.1;
      this.catenaryPhases[k] = (this.catenaryPhases[k] + omega * dt) % (Math.PI * 200);
      const y0 = marginY + k * laneSpacing;
      const amp = Math.min(laneSpacing * 0.82, 42) * Q;
      const centerWeight = 1 - Math.abs((k / (filamentCount - 1)) * 2 - 1) * 0.45;
      const hue = 178 + (k / filamentCount) * 34 - cNorm * 18;
      const alpha = (0.2 + 0.48 * Q * centerWeight) * govScale;

      ctx.strokeStyle = `hsla(${hue}, 74%, 64%, ${alpha})`;
      ctx.lineWidth = k % 3 === 0 ? 1.45 : 0.9;
      ctx.beginPath();

      const steps = 64;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const x = u * w;
        const catenaryPin = Math.sin(u * Math.PI);
        const standing =
          amp *
          Math.sin(modeM * Math.PI * u + this.catenaryPhases[k] * 0.35) *
          Math.cos(this.catenaryPhases[k]);
        const shimmer = deltaAir * 18 * Math.sin(19 * Math.PI * u + t * 3.2 + k);
        const y = y0 + catenaryPin * (standing + shimmer);
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    return clamp(0.32 + 0.48 * Q + 0.2 * features.high_mid_air_ratio, 0, 1);
  }

  /**
   * 5. Transient Fracture Glyphs (Adaptive flux-nucleated ballistic fissures)
   */
  private drawFractureGlyphs(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    features: StereoAudioFeatures,
    cNorm: number,
    member: SuiteMemberConfig,
    dt: number,
    govScale: number,
  ): { lum: number; noise: number } {
    this.refractorySec += dt;

    // Adaptive rolling mean & std over 1.5s flux history
    const meanF =
      this.fluxRing.reduce((a, b) => a + b, 0) / Math.max(1, this.fluxRing.length);
    const varF =
      this.fluxRing.reduce((a, b) => a + (b - meanF) * (b - meanF), 0) /
      Math.max(1, this.fluxRing.length);
    const stdF = Math.sqrt(varF);

    const fluxDrive = member.invertPolarity
      ? 1 - features.spectral_flux
      : features.spectral_flux;
    const threshold = meanF + 1.1 * stdF;

    if (
      (fluxDrive > Math.max(0.24, threshold) || (fluxDrive > 0.52 && this.refractorySec > 0.14)) &&
      this.refractorySec >= 0.055
    ) {
      this.refractorySec = 0;
      const decaySec = 0.52 / (1 + 2.4 * features.onset_density);
      const radius = 18 + 92 * clamp(fluxDrive, 0, 1);
      const sparks = clamp(Math.round(2 + 8 * features.high_mid_air_ratio), 2, 10);
      // Stereo width spreads nucleation laterally; phase tilts angle
      const spreadX = 0.18 + 0.64 * (0.5 + (this.nextRand() - 0.5) * (0.4 + 0.6 * features.mid_side_width));
      const spreadY = 0.18 + 0.64 * this.nextRand();
      const angle = (1 - features.phase_correlation) * 0.9 + this.nextRand() * Math.PI;

      this.glyphs.push({
        x: spreadX * w,
        y: spreadY * h,
        radius,
        angle,
        sparks,
        age: 0,
        decaySec,
        hue: 34 + 160 * cNorm,
        strength: fluxDrive,
      });
      if (this.glyphs.length > 28) {
        this.glyphs.shift();
      }
    }

    // Age & render active fracture glyphs
    const alive: FractureGlyph[] = [];
    for (const g of this.glyphs) {
      g.age += dt;
      const life = Math.exp(-g.age / Math.max(0.08, g.decaySec));
      if (life < 0.04) continue;
      alive.push(g);

      const alpha = life * 0.82 * govScale;
      const rNow = g.radius * (0.65 + 0.55 * (1 - life));

      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.angle);

      // Calibrated outer shock arc
      ctx.strokeStyle = `hsla(${g.hue}, 88%, 68%, ${alpha * 0.72})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(0, 0, rNow, -0.85, 0.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, rNow * 0.62, Math.PI - 0.65, Math.PI + 0.65);
      ctx.stroke();

      // Ballistic fracture vectors
      ctx.strokeStyle = `rgba(248, 250, 252, ${alpha * 0.85})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < g.sparks; i++) {
        const a = (i / g.sparks) * Math.PI * 2 + g.strength;
        const inner = rNow * 0.25;
        const outer = rNow * (0.85 + (i % 2) * 0.35);
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
      }
      ctx.stroke();

      // Precision center reticle tick
      ctx.strokeStyle = `hsla(38, 92%, 62%, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.lineTo(6, 0);
      ctx.moveTo(0, -6);
      ctx.lineTo(0, 6);
      ctx.stroke();

      ctx.restore();
    }
    this.glyphs = alive;

    const crowding = this.glyphs.length / 28;
    return {
      lum: clamp(crowding * 0.9 + features.spectral_flux * 0.35, 0, 1),
      noise: clamp(crowding * 0.65 * (0.5 + features.onset_density), 0, 0.9),
    };
  }

  /**
   * 6. Venturi High-Air Micro-Shear (Directional laminar streamline needles)
   */
  private drawVenturiAirSheen(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    features: StereoAudioFeatures,
    member: SuiteMemberConfig,
    dt: number,
    t: number,
    govScale: number,
  ): { lum: number; noise: number } {
    const a = features.high_mid_air_ratio;
    const flux = features.spectral_flux;
    const density = features.onset_density;

    // Inverted polarity gates opacity by (1 - harmonic_percussive_ratio)
    const invertGate = member.invertPolarity
      ? clamp(1.0 - features.harmonic_percussive_ratio * 0.9, 0.08, 1)
      : 1.0;

    const targetVel = 24 + 260 * a * (0.35 + 0.65 * flux);
    this.airVelSmooth += (1 - Math.exp(-dt / 0.07)) * (targetVel - this.airVelSmooth);

    const needleLen = 8 + 46 * clamp(a * (1 - 0.35 * density), 0, 1);
    const activeCount = clamp(Math.round(14 + 54 * clamp(0.65 * a + 0.35 * density, 0, 1)), 14, 68);
    const opacityThrottle = (0.58 / (1 + 1.15 * density * flux)) * invertGate * govScale;

    ctx.strokeStyle = `rgba(165, 243, 252, ${opacityThrottle})`;
    ctx.lineWidth = 1.05;
    ctx.beginPath();

    for (let i = 0; i < activeCount; i++) {
      const ag = this.streamlines[i];
      // Aerodynamic shear flow angle curved gently around viewport mid-axis
      const shear = Math.sin(ag.y * Math.PI * 2 + t * 0.55 + ag.seed * 0.2) * 0.34;
      const speedNormX = (this.airVelSmooth / Math.max(320, w)) * (0.75 + (i % 5) * 0.14);
      ag.x = (ag.x + speedNormX * dt) % 1;
      ag.y = (ag.y + shear * speedNormX * dt * 0.5 + 1) % 1;

      const px = ag.x * w;
      const py = ag.y * h;
      const dx = Math.cos(shear) * needleLen;
      const dy = Math.sin(shear) * needleLen;

      ctx.moveTo(px - dx * 0.5, py - dy * 0.5);
      ctx.lineTo(px + dx * 0.5, py + dy * 0.5);
    }
    ctx.stroke();

    return {
      lum: clamp(opacityThrottle * 1.15, 0, 1),
      noise: clamp((activeCount / 68) * a * flux * 0.85, 0, 0.85),
    };
  }

  /**
   * 7. Anti-Phase Vernier Interferometer (Counter-rotating optical dials with Schmitt hysteresis)
   */
  private drawPhaseVernier(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    features: StereoAudioFeatures,
    cNorm: number,
    member: SuiteMemberConfig,
    dt: number,
    govScale: number,
  ): { lum: number; noise: number } {
    const rho = features.phase_correlation;
    const governed = Boolean(member.luminanceGovernor);

    // Schmitt trigger hysteresis on rho < 0.25 (release > 0.40)
    if (!this.vernierSchmittHigh && rho < 0.25) this.vernierSchmittHigh = true;
    else if (this.vernierSchmittHigh && rho > 0.4) this.vernierSchmittHigh = false;

    const targetMix = this.vernierSchmittHigh ? 1 : 0.28;
    this.vernierDiffMix += (1 - Math.exp(-dt / 0.18)) * (targetMix - this.vernierDiffMix);
    this.vernierPhase += dt * (0.22 + 0.9 * (1 - rho) * 0.5);

    // When governed and onset_density > 0.65, crossfade difference -> screen to suppress strobe
    if (governed && features.onset_density > 0.65) {
      ctx.globalCompositeOperation = 'screen';
    }

    const deltaTheta = (Math.PI / 2) * (1 - rho);
    const ticks = clamp(Math.round(12 + 36 * cNorm), 12, 48);
    const rPulse = 1.0 + 0.28 * features.onset_density;
    const baseR = Math.min(w, h) * 0.28 * rPulse;

    const cx = w * 0.5;
    const cy = h * 0.5;
    const alpha = clamp(0.24 + 0.56 * this.vernierDiffMix, 0.16, 0.82) * govScale;

    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.vernierPhase * dir + (dir === 1 ? deltaTheta * 0.5 : -deltaTheta * 0.5));

      ctx.strokeStyle =
        dir === -1
          ? `rgba(226, 232, 240, ${alpha})`
          : `rgba(56, 189, 248, ${alpha * 0.9})`;
      ctx.lineWidth = dir === -1 ? 1.4 : 1.05;

      // Calibrated vernier ring
      ctx.beginPath();
      ctx.arc(0, 0, baseR * (dir === -1 ? 1.0 : 0.92), 0, Math.PI * 2);
      ctx.stroke();

      // Vernier interference ticks
      ctx.beginPath();
      for (let i = 0; i < ticks; i++) {
        const a = (i / ticks) * Math.PI * 2;
        const inner = baseR * (dir === -1 ? 0.84 : 0.74);
        const outer = baseR * (dir === -1 ? 1.04 : 0.95);
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
      }
      ctx.stroke();
      ctx.restore();
    }

    const ungovStrobe = !governed && rho < 0.2 ? 0.42 * (1 - rho) : 0.1;
    return {
      lum: clamp(0.3 + alpha * 0.6, 0, 1),
      noise: clamp(ungovStrobe + features.onset_density * 0.25, 0, 0.9),
    };
  }
}
