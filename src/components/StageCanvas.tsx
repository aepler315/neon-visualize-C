import React, { useEffect, useRef, useState } from 'react';
import { SuiteStageRenderer } from '../engine/renderer';
import {
  LiveFailureTelemetry,
  StereoAudioFeatures,
  SuiteMemberConfig,
} from '../engine/types';

interface StageCanvasProps {
  members: SuiteMemberConfig[];
  featuresRef: React.MutableRefObject<StereoAudioFeatures>;
  elapsedRef: React.MutableRefObject<number>;
  heightClass?: string;
  testId?: string;
  showAxes?: boolean;
  showCrosshairCoords?: boolean;
  frameIntervalMs?: number;
  onTelemetry?: (telemetry: LiveFailureTelemetry) => void;
  ariaLabel?: string;
}

export const StageCanvas: React.FC<StageCanvasProps> = ({
  members,
  featuresRef,
  elapsedRef,
  heightClass = 'h-[350px] lg:h-[375px]',
  testId = 'av-stage-canvas',
  showAxes = true,
  showCrosshairCoords = true,
  frameIntervalMs = 38,
  onTelemetry,
  ariaLabel = 'Real-time mixed-stereo audio-visual stage',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<SuiteStageRenderer | null>(null);
  const membersRef = useRef<SuiteMemberConfig[]>(members);
  const onTelemetryRef = useRef(onTelemetry);
  const showAxesRef = useRef(showAxes);
  const frameIntervalRef = useRef(frameIntervalMs);

  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);

  membersRef.current = members;
  onTelemetryRef.current = onTelemetry;
  showAxesRef.current = showAxes;
  frameIntervalRef.current = frameIntervalMs;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!rendererRef.current) {
      rendererRef.current = new SuiteStageRenderer();
    }

    let rafId = 0;
    let lastDrawMs = 0;
    let lastHudUpdate = 0;
    let width = 640;
    let height = 360;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(240, Math.floor(rect.width));
      height = Math.max(180, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lastDrawMs = 0;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const frame = (nowMs: number) => {
      if (nowMs - lastDrawMs >= frameIntervalRef.current) {
        lastDrawMs = nowMs;
        const renderer = rendererRef.current;
        if (renderer) {
          const telemetry = renderer.render(
            ctx,
            width,
            height,
            featuresRef.current,
            membersRef.current,
            elapsedRef.current,
            showAxesRef.current,
          );
          if (onTelemetryRef.current && nowMs - lastHudUpdate > 240) {
            lastHudUpdate = nowMs;
            onTelemetryRef.current(telemetry);
          }
        }
      }
      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [featuresRef, elapsedRef]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!showCrosshairCoords || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
    const ny = (0.5 - (e.clientY - rect.top) / Math.max(1, rect.height)) * 2;
    setCoords({ x: Number(nx.toFixed(2)), y: Number(ny.toFixed(2)) });
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setCoords(null)}
      className={`relative w-full overflow-hidden border border-[#1E2736] bg-[#080B10] ${
        showCrosshairCoords ? 'cursor-crosshair' : ''
      } ${heightClass}`}
    >
      <canvas
        ref={canvasRef}
        data-testid={testId}
        aria-label={ariaLabel}
        className="block h-full w-full"
      />
      {showCrosshairCoords && coords && (
        <div className="pointer-events-none absolute right-3 bottom-2.5 bg-[#090C11]/85 px-2 py-0.5 font-mono text-[11px] tabular-nums text-slate-400">
          x {coords.x >= 0 ? `+${coords.x.toFixed(2)}` : coords.x.toFixed(2)} · y{' '}
          {coords.y >= 0 ? `+${coords.y.toFixed(2)}` : coords.y.toFixed(2)}
        </div>
      )}
    </div>
  );
};
