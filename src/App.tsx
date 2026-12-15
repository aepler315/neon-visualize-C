import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { ChemistryView } from './components/ChemistryView';
import { LedgerView } from './components/LedgerView';
import { MechanismsView } from './components/MechanismsView';
import { StageView } from './components/StageView';
import { StereoProbeAudioEngine } from './engine/audioSynth';
import {
  createCustomCombinedExperiment,
  createMutatedExperiment,
  INITIAL_EXPERIMENTS,
} from './engine/experiments';
import { sampleProbeFeatures } from './engine/probes';
import {
  ExperimentRun,
  MechanismId,
  ProbeId,
  StereoAudioFeatures,
} from './engine/types';

type ActiveTab = 'stage' | 'mechanisms' | 'chemistry' | 'ledger';

const NAV_TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'stage', label: 'Stage' },
  { id: 'mechanisms', label: 'Mechanisms' },
  { id: 'chemistry', label: 'Chemistry' },
  { id: 'ledger', label: 'Ledger' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('stage');
  const [experiments, setExperiments] = useState<ExperimentRun[]>(INITIAL_EXPERIMENTS);
  const [activeRunId, setActiveRunId] = useState<string>('exp_07');
  const [soloMechanismId, setSoloMechanismId] = useState<MechanismId | null>(null);
  const [activeProbe, setActiveProbe] = useState<ProbeId>('mixed_stereo_program');
  const [audioActive, setAudioActive] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [displayFeatures, setDisplayFeatures] = useState<StereoAudioFeatures>(() =>
    sampleProbeFeatures('mixed_stereo_program', 0),
  );

  const featuresRef = useRef<StereoAudioFeatures>(sampleProbeFeatures('mixed_stereo_program', 0));
  const elapsedRef = useRef<number>(0);
  const activeProbeRef = useRef<ProbeId>(activeProbe);
  const audioEngineRef = useRef<StereoProbeAudioEngine | null>(null);
  const audioActiveRef = useRef<boolean>(false);

  activeProbeRef.current = activeProbe;
  audioActiveRef.current = audioActive;

  // Shared 60Hz signal clock driving all live canvases and throttled 12Hz meter UI
  useEffect(() => {
    let rafId = 0;
    let startMs = performance.now();
    let lastUiSync = 0;

    const tick = (nowMs: number) => {
      const elapsedSec = (nowMs - startMs) / 1000;
      elapsedRef.current = elapsedSec;

      let nextFeatures: StereoAudioFeatures | null = null;
      if (audioActiveRef.current && audioEngineRef.current) {
        nextFeatures = audioEngineRef.current.sampleLiveFeatures();
      }
      if (!nextFeatures) {
        nextFeatures = sampleProbeFeatures(activeProbeRef.current, elapsedSec);
      }

      featuresRef.current = nextFeatures;

      if (nowMs - lastUiSync > 180) {
        lastUiSync = nowMs;
        setDisplayFeatures(nextFeatures);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      audioEngineRef.current?.stop();
    };
  }, []);

  const ensureAudioEngine = () => {
    if (!audioEngineRef.current) {
      audioEngineRef.current = new StereoProbeAudioEngine();
    }
    return audioEngineRef.current;
  };

  const handleToggleAudio = useCallback(async () => {
    setAudioError(null);
    const engine = ensureAudioEngine();
    if (audioActive) {
      engine.stop();
      setAudioActive(false);
    } else {
      try {
        await engine.start(activeProbeRef.current);
        setAudioActive(true);
      } catch {
        setAudioError('Browser audio playback was blocked; running synthetic DSP stream.');
        setAudioActive(false);
      }
    }
  }, [audioActive]);

  const handleSelectProbe = useCallback((probe: ProbeId) => {
    setActiveProbe(probe);
    setUploadedFileName(null);
    if (audioEngineRef.current && audioActiveRef.current) {
      audioEngineRef.current.setProbe(probe);
    }
  }, []);

  const handleUploadAudioFile = useCallback(async (file: File) => {
    setAudioError(null);
    const engine = ensureAudioEngine();
    try {
      const name = await engine.loadUserAudioFile(file);
      setUploadedFileName(name);
      setAudioActive(true);
    } catch {
      setAudioError('Could not decode audio file. Please select a standard stereo WAV, MP3, or OGG track.');
    }
  }, []);

  const handleMutateActive = useCallback(() => {
    setSoloMechanismId(null);
    setExperiments((prev) => {
      const parent = prev.find((e) => e.record.run_id === activeRunId) ?? prev[0];
      const nextRun = createMutatedExperiment(parent, 'mutate', prev.length + 1);
      setActiveRunId(nextRun.record.run_id);
      return [...prev, nextRun];
    });
  }, [activeRunId]);

  const handleInvertActive = useCallback(() => {
    setSoloMechanismId(null);
    setExperiments((prev) => {
      const parent = prev.find((e) => e.record.run_id === activeRunId) ?? prev[0];
      const nextRun = createMutatedExperiment(parent, 'invert/perturb', prev.length + 1);
      setActiveRunId(nextRun.record.run_id);
      return [...prev, nextRun];
    });
  }, [activeRunId]);

  const handleSaveComposedSuite = useCallback(
    (mechanismIds: MechanismId[], governed: boolean) => {
      setSoloMechanismId(null);
      setExperiments((prev) => {
        const nextRun = createCustomCombinedExperiment(
          mechanismIds,
          governed,
          prev.length + 1,
          activeRunId,
        );
        setActiveRunId(nextRun.record.run_id);
        return [...prev, nextRun];
      });
    },
    [activeRunId],
  );

  const handlePreviewSolo = useCallback((id: MechanismId) => {
    setSoloMechanismId(id);
    setActiveTab('stage');
  }, []);

  const handleInspectRun = useCallback((runId: string) => {
    setSoloMechanismId(null);
    setActiveRunId(runId);
    setActiveTab('stage');
  }, []);

  return (
    <div
      className="min-h-screen bg-[#090C11] text-[#E6EDF6]"
      data-active-tab={activeTab}
      data-active-run={activeRunId}
      data-active-probe={activeProbe}
    >
      {/* Top Bar Contract: Single Row, Strictly 3 Zones separated by gap-8 on desktop */}
      <header className="sticky top-0 z-30 border-b border-[#1E2736] bg-[#090C11]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 md:gap-8 sm:px-6">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#stage"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('stage');
            }}
            className="font-display text-base font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-400"
          >
            Sonograph Lab
          </a>

          {/* Zone 2: 4 clean single-line text navigation tabs (desktop) */}
          <nav
            aria-label="Primary workspace navigation"
            className="hidden items-center gap-7 md:flex"
          >
            {NAV_TABS.map((tab) => {
              const isCurrent = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={isCurrent ? 'page' : undefined}
                  className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                    isCurrent ? 'text-cyan-300' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                  {isCurrent && (
                    <span
                      className="absolute right-0 bottom-0 left-0 h-[2px] bg-cyan-400"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary CTA action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleToggleAudio}
              aria-pressed={audioActive}
              className={`inline-flex min-h-[38px] items-center gap-2 px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 sm:px-4 focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                audioActive
                  ? 'border border-cyan-400/60 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                  : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
              }`}
            >
              {audioActive ? (
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {audioActive ? 'Pause Audio' : 'Start Audio'}
            </button>
          </div>
        </div>

        {/* Compact mobile-only tab strip (total sticky height 94px = 11.1% of 844px) */}
        <nav
          aria-label="Mobile workspace navigation"
          className="flex items-center justify-around border-t border-[#1A2230] px-2 md:hidden"
        >
          {NAV_TABS.map((tab) => {
            const isCurrent = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={isCurrent ? 'page' : undefined}
                className={`relative min-h-[40px] px-2 py-2 text-xs font-medium whitespace-nowrap shrink-0 ${
                  isCurrent ? 'text-cyan-300' : 'text-slate-400'
                }`}
              >
                {tab.label}
                {isCurrent && (
                  <span
                    className="absolute right-1 bottom-0 left-1 h-[2px] bg-cyan-400"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {audioError && (
        <div
          role="alert"
          className="mx-auto mt-3 max-w-[1440px] px-4 sm:px-6"
        >
          <div className="border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
            {audioError}
          </div>
        </div>
      )}

      {/* Main Laboratory Workspace */}
      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 sm:py-6">
        {activeTab === 'stage' && (
          <StageView
            experiments={experiments}
            activeRunId={activeRunId}
            soloMechanismId={soloMechanismId}
            onSelectRun={setActiveRunId}
            onClearSolo={() => setSoloMechanismId(null)}
            activeProbe={activeProbe}
            onSelectProbe={handleSelectProbe}
            audioActive={audioActive}
            uploadedFileName={uploadedFileName}
            onUploadAudioFile={handleUploadAudioFile}
            featuresRef={featuresRef}
            elapsedRef={elapsedRef}
            displayFeatures={displayFeatures}
            onMutateActive={handleMutateActive}
            onInvertActive={handleInvertActive}
          />
        )}

        {activeTab === 'mechanisms' && (
          <MechanismsView onPreviewSolo={handlePreviewSolo} />
        )}

        {activeTab === 'chemistry' && (
          <ChemistryView
            experiments={experiments}
            activeProbe={activeProbe}
            onSelectProbe={handleSelectProbe}
            featuresRef={featuresRef}
            elapsedRef={elapsedRef}
            onSaveComposedSuite={handleSaveComposedSuite}
          />
        )}

        {activeTab === 'ledger' && (
          <LedgerView
            experiments={experiments}
            activeRunId={activeRunId}
            onInspectRun={handleInspectRun}
          />
        )}
      </main>
    </div>
  );
}
