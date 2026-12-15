import { LiveStereoExtractor } from './probes';
import { ProbeId, StereoAudioFeatures } from './types';

/**
 * Real-Time Mixed Stereo Web Audio Synthesizer & Dual-Channel Analyser.
 * Generates genuine stereo audio for all 3 synthetic probes + mixed stereo musical program,
 * or decodes a user-selected local audio file, and extracts all 8 mixed stereo features
 * strictly from stereo L/R time-domain + mid-channel FFT buffers (zero stems).
 */
export class StereoProbeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private leftAnalyser: AnalyserNode | null = null;
  private rightAnalyser: AnalyserNode | null = null;
  private midAnalyser: AnalyserNode | null = null;

  private leftTimeBuf = new Float32Array(1024);
  private rightTimeBuf = new Float32Array(1024);
  private midFreqBuf = new Float32Array(512);

  private extractor = new LiveStereoExtractor();
  private activeProbe: ProbeId = 'mixed_stereo_program';
  private schedulerId: number | null = null;
  private continuousNodes: AudioNode[] = [];
  private fileSource: AudioBufferSourceNode | null = null;
  private decodedUserBuffer: AudioBuffer | null = null;
  private usingUserFile = false;
  private stepCount = 0;
  private running = false;

  public isRunning(): boolean {
    return this.running;
  }

  public isUsingUserFile(): boolean {
    return this.usingUserFile;
  }

  public async start(probe: ProbeId): Promise<void> {
    this.activeProbe = probe;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.26;

      this.splitter = this.ctx.createChannelSplitter(2);
      this.leftAnalyser = this.ctx.createAnalyser();
      this.rightAnalyser = this.ctx.createAnalyser();
      this.midAnalyser = this.ctx.createAnalyser();

      this.leftAnalyser.fftSize = 1024;
      this.rightAnalyser.fftSize = 1024;
      this.midAnalyser.fftSize = 1024;
      this.midAnalyser.smoothingTimeConstant = 0.65;

      this.leftTimeBuf = new Float32Array(this.leftAnalyser.fftSize);
      this.rightTimeBuf = new Float32Array(this.rightAnalyser.fftSize);
      this.midFreqBuf = new Float32Array(this.midAnalyser.frequencyBinCount);

      this.masterGain.connect(this.splitter);
      this.splitter.connect(this.leftAnalyser, 0);
      this.splitter.connect(this.rightAnalyser, 1);
      this.masterGain.connect(this.midAnalyser);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.running = true;
    this.extractor.reset();

    if (this.usingUserFile && this.decodedUserBuffer) {
      this.playDecodedBuffer();
    } else {
      this.configureProbe(probe);
    }
  }

  public stop(): void {
    this.running = false;
    this.clearGenerators();
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend();
    }
  }

  public setProbe(probe: ProbeId): void {
    this.activeProbe = probe;
    this.usingUserFile = false;
    if (this.running) {
      this.configureProbe(probe);
    }
  }

  public async loadUserAudioFile(file: File): Promise<string> {
    if (!this.ctx) {
      await this.start(this.activeProbe);
    }
    if (!this.ctx) throw new Error('AudioContext unavailable');
    const arrayBuffer = await file.arrayBuffer();
    this.decodedUserBuffer = await this.ctx.decodeAudioData(arrayBuffer);
    this.usingUserFile = true;
    this.running = true;
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    this.playDecodedBuffer();
    return file.name;
  }

  public sampleLiveFeatures(): StereoAudioFeatures | null {
    if (!this.running || !this.ctx || !this.leftAnalyser || !this.rightAnalyser || !this.midAnalyser) {
      return null;
    }
    this.leftAnalyser.getFloatTimeDomainData(this.leftTimeBuf);
    this.rightAnalyser.getFloatTimeDomainData(this.rightTimeBuf);
    this.midAnalyser.getFloatFrequencyData(this.midFreqBuf);
    return this.extractor.extractFromBuffers(
      this.leftTimeBuf,
      this.rightTimeBuf,
      this.midFreqBuf,
      this.ctx.sampleRate,
      this.ctx.currentTime,
    );
  }

  private clearGenerators(): void {
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    if (this.fileSource) {
      try {
        this.fileSource.stop();
        this.fileSource.disconnect();
      } catch {
        // already stopped
      }
      this.fileSource = null;
    }
    for (const node of this.continuousNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // ignore cleanup error
      }
    }
    this.continuousNodes = [];
  }

  private playDecodedBuffer(): void {
    this.clearGenerators();
    if (!this.ctx || !this.masterGain || !this.decodedUserBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.decodedUserBuffer;
    src.loop = true;
    src.connect(this.masterGain);
    src.start();
    this.fileSource = src;
  }

  private configureProbe(probe: ProbeId): void {
    this.clearGenerators();
    if (!this.ctx || !this.masterGain) return;
    this.stepCount = 0;

    if (probe === 'transient_impulse_train') {
      this.triggerImpulse();
      this.schedulerId = window.setInterval(() => this.triggerImpulse(), 250); // 4 Hz
      return;
    }

    if (probe === 'sustained_chord_sweep') {
      this.startChordSweep();
      return;
    }

    if (probe === 'broadband_noise_burst') {
      this.triggerNoiseBurst();
      this.schedulerId = window.setInterval(() => this.triggerNoiseBurst(), 1550);
      return;
    }

    // mixed_stereo_program: rich 120 BPM procedural mixed-stereo track
    this.startMixedProgram();
  }

  private triggerImpulse(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = this.stepCount % 2 === 0 ? -0.45 : 0.45;
    this.stepCount++;

    // Crisp transient click + metallic snap
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1400, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.045);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.9, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(g);
    g.connect(pan);
    pan.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  private startChordSweep(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 3.2;
    filter.frequency.value = 800;

    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.075; // ~13.3s sweep
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 2100;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start(now);

    const freqs = [110, 164.81, 220, 277.18, 329.63, 493.88]; // A maj9
    const pans = [-0.6, 0.55, -0.25, 0.35, -0.75, 0.72];

    freqs.forEach((f, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = idx < 2 ? 'sine' : 'sawtooth';
      osc.frequency.value = f;
      osc.detune.value = (idx - 2.5) * 4.5;

      const g = this.ctx.createGain();
      g.gain.value = idx < 2 ? 0.22 : 0.08;

      const pan = this.ctx.createStereoPanner();
      pan.pan.value = pans[idx];

      osc.connect(g);
      g.connect(pan);
      pan.connect(filter);
      osc.start(now);
      this.continuousNodes.push(osc, g, pan);
    });

    filter.connect(this.masterGain);
    this.continuousNodes.push(filter, lfo, lfoGain);
  }

  private triggerNoiseBurst(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dur = 0.92;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    const chL = buf.getChannelData(0);
    const chR = buf.getChannelData(1);

    for (let i = 0; i < len; i++) {
      const nL = Math.random() * 2 - 1;
      const nR = Math.random() * 2 - 1;
      const frac = i / len;
      // Middle band introduces anti-phase correlation inversion
      const antiPhase = frac > 0.3 && frac < 0.7;
      chL[i] = nL * 0.65;
      chR[i] = antiPhase ? -nL * 0.58 + nR * 0.22 : nR * 0.65;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.42, now + 0.04);
    g.gain.setValueAtTime(0.42, now + dur - 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  private startMixedProgram(): void {
    if (!this.ctx || !this.masterGain) return;
    // Continuous warm stereo harmonic bed + rhythmic sub/hat pulses
    const now = this.ctx.currentTime;
    const padFilter = this.ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 1100;
    const padLfo = this.ctx.createOscillator();
    padLfo.frequency.value = 0.11;
    const padLfoGain = this.ctx.createGain();
    padLfoGain.gain.value = 720;
    padLfo.connect(padLfoGain);
    padLfoGain.connect(padFilter.frequency);
    padLfo.start(now);

    [130.81, 196.0, 246.94, 293.66].forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = (i - 1.5) * 6;
      const g = this.ctx.createGain();
      g.gain.value = i === 0 ? 0.12 : 0.05;
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = i % 2 === 0 ? -0.52 : 0.52;
      osc.connect(g);
      g.connect(pan);
      pan.connect(padFilter);
      osc.start(now);
      this.continuousNodes.push(osc, g, pan);
    });
    padFilter.connect(this.masterGain);
    this.continuousNodes.push(padFilter, padLfo, padLfoGain);

    const pulse = () => {
      if (!this.ctx || !this.masterGain) return;
      const t = this.ctx.currentTime;
      const beat = this.stepCount % 8;
      this.stepCount++;

      // Sub kick on beats 0, 4
      if (beat === 0 || beat === 4) {
        const kick = this.ctx.createOscillator();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(118, t);
        kick.frequency.exponentialRampToValueAtTime(42, t + 0.14);
        const kg = this.ctx.createGain();
        kg.gain.setValueAtTime(0.65, t);
        kg.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
        kick.connect(kg);
        kg.connect(this.masterGain);
        kick.start(t);
        kick.stop(t + 0.26);
      }

      // Airy stereo hi-hat shimmer on off-beats
      if (beat % 2 === 1) {
        const nLen = Math.floor(this.ctx.sampleRate * 0.07);
        const nBuf = this.ctx.createBuffer(1, nLen, this.ctx.sampleRate);
        const d = nBuf.getChannelData(0);
        for (let i = 0; i < nLen; i++) d[i] = Math.random() * 2 - 1;
        const ns = this.ctx.createBufferSource();
        ns.buffer = nBuf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 6800;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.18, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
        const pan = this.ctx.createStereoPanner();
        pan.pan.value = beat === 3 ? -0.6 : 0.6;
        ns.connect(hp);
        hp.connect(ng);
        ng.connect(pan);
        pan.connect(this.masterGain);
        ns.start(t);
      }
    };

    pulse();
    this.schedulerId = window.setInterval(pulse, 250);
  }
}
