import React from 'react';
import {
  Compass,
  Gauge,
  Globe,
  Layers,
  MapPin,
  Mountain,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  TrainFront,
  Video,
  X,
} from 'lucide-react';
import type { ActiveTrainsSnapshot, LiveTelemetry, QuotaStatus, TrainDetail } from '../types';
import type { CameraMode } from './scene/Scene3D';
import { formatDuration } from '../utils/format';

interface LiveHUDProps {
  sidebarOpen: boolean;
  selectedTrain: TrainDetail | null;
  activeSnapshot: ActiveTrainsSnapshot | null;
  telemetry: LiveTelemetry | null;
  quota: QuotaStatus | null;
  refreshingLive: boolean;
  onRefreshLive: () => void;
  onCloseTrain: () => void;
  onRefreshActiveFleet: () => void;
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
  onResetView: () => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  simSpeed: number;
  onSimSpeedChange: (speed: number) => void;
  onScrub: (progress: number) => void;
}

const SPEED_OPTIONS = [1, 5, 20, 60];

function formatTimeShort(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const LiveHUD: React.FC<LiveHUDProps> = ({
  sidebarOpen,
  selectedTrain,
  activeSnapshot,
  telemetry,
  quota,
  refreshingLive,
  onRefreshLive,
  onCloseTrain,
  onRefreshActiveFleet,
  cameraMode,
  onCameraModeChange,
  onResetView,
  isPlaying,
  onTogglePlay,
  simSpeed,
  onSimSpeedChange,
  onScrub,
}) => {
  const accent = selectedTrain?.color || '#38bdf8';
  const lowQuota = quota !== null && quota.remainingBudget <= 60;

  return (
    <>
      {/* Top-Right Telemetry & Camera Controls */}
      <div className="fixed top-4 right-4 z-20 flex flex-col items-end gap-2.5 pointer-events-none">
        {/* DEFAULT OVERVIEW CARD: All Currently Active Trains Across India */}
        {!selectedTrain && activeSnapshot && (
          <div className="pointer-events-auto rounded-2xl bg-[#080d1a]/88 backdrop-blur-xl border border-slate-800/90 shadow-[0_8px_36px_rgba(0,0,0,0.65)] px-4 py-3 min-w-[244px]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                <Radio className="w-3.5 h-3.5 text-orange-400 animate-pulse" />
                Active India Network
              </div>
              <button
                onClick={onRefreshActiveFleet}
                title="Refresh active trains snapshot (0 API cost)"
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>

            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono text-white leading-none">
                {activeSnapshot.count}
              </span>
              <span className="text-xs text-slate-400">trains moving now</span>
            </div>

            <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-orange-400" />
                Scheduled Active
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-cyan-400" />
                {activeSnapshot.liveVerifiedCount} Live GPS
              </span>
            </div>

            <div className="mt-1.5 text-[9.5px] text-slate-500 flex items-center justify-between">
              <span className="flex items-center gap-1">
                <TrainFront className="w-3 h-3 text-sky-400" />
                Auto-refresh: 30m
              </span>
              <span>Hover any train</span>
            </div>
          </div>
        )}

        {/* Highlighted Current State Card (when a specific train is selected) */}
        {selectedTrain && telemetry && (
          <div className="pointer-events-auto rounded-2xl bg-[#080d1a]/88 backdrop-blur-xl border border-slate-800/90 shadow-[0_8px_36px_rgba(0,0,0,0.65)] px-4 py-3 min-w-[254px]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                <MapPin className="w-3.5 h-3.5" style={{ color: accent }} />
                Currently Moving Through
              </div>
              <div className="flex items-center gap-1">
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${
                    telemetry.delayMin > 5
                      ? 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                  }`}
                >
                  {telemetry.delayMin > 0 ? `+${telemetry.delayMin}m` : telemetry.status}
                </span>
                <button
                  onClick={onCloseTrain}
                  title="Close & return to all trains"
                  className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-1 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full animate-pulse shrink-0"
                  style={{ backgroundColor: accent, boxShadow: `0 0 14px ${accent}` }}
                />
                <span className="text-base font-bold text-white tracking-tight truncate">
                  {telemetry.currentState}
                </span>
              </div>
              <button
                onClick={onRefreshLive}
                disabled={refreshingLive}
                title="Refresh live GPS status (uses 1 API call)"
                className="px-2 py-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-[10px] font-medium text-sky-300 flex items-center gap-1 transition-colors disabled:opacity-50 shrink-0"
              >
                <RefreshCw className={`w-3 h-3 ${refreshingLive ? 'animate-spin' : ''}`} />
                Live
              </button>
            </div>

            <div className="mt-2 pt-2 border-t border-slate-800/80 grid grid-cols-3 gap-2 text-[11px]">
              <div>
                <div className="text-slate-500 text-[9px] uppercase">Speed</div>
                <div className="font-mono font-semibold text-slate-100 flex items-center gap-1">
                  <Gauge className="w-3 h-3 text-sky-400" />
                  {telemetry.speedKmh}
                </div>
              </div>
              <div>
                <div className="text-slate-500 text-[9px] uppercase">Covered</div>
                <div className="font-mono font-semibold text-slate-100">
                  {telemetry.distanceCoveredKm ?? 0} km
                </div>
              </div>
              <div>
                <div className="text-slate-500 text-[9px] uppercase">Next ETA</div>
                <div className="font-mono font-semibold text-amber-300">
                  {telemetry.etaNextMin ? formatDuration(telemetry.etaNextMin) : '--'}
                </div>
              </div>
            </div>

            <div className="mt-2 pt-1.5 border-t border-slate-800/60 flex items-center justify-between text-[9px] text-slate-500">
              <span className="flex items-center gap-1.5">
                <span
                  className={`px-1.5 py-0.5 rounded font-semibold uppercase tracking-wide border ${
                    telemetry.stale
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : telemetry.fromCache
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : telemetry.source === 'interpolated'
                      ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                      : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                  }`}
                >
                  {telemetry.stale
                    ? 'Stale Cache'
                    : telemetry.fromCache
                    ? 'Cached (3m)'
                    : telemetry.source === 'interpolated'
                    ? 'Playback'
                    : 'Fresh Live'}
                </span>
                {formatTimeShort(telemetry.updatedAt) && (
                  <span>{formatTimeShort(telemetry.updatedAt)}</span>
                )}
              </span>
              {lowQuota && quota && (
                <span className="text-amber-300 font-semibold">
                  {quota.remainingBudget} left
                </span>
              )}
            </div>
          </div>
        )}

        {/* Camera Angle & Orbit Presets Pill */}
        <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-xl bg-[#080d1a]/88 backdrop-blur-xl border border-slate-800/90 shadow-xl">
          <button
            onClick={() => onCameraModeChange('overview')}
            title="3D angled India view"
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors ${
              cameraMode === 'overview'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            3D
          </button>
          <button
            onClick={() => onCameraModeChange('topdown')}
            title="Top-down map view"
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors ${
              cameraMode === 'topdown'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Top
          </button>
          <button
            onClick={() => onCameraModeChange('horizon')}
            title="Low horizon tilt view"
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors ${
              cameraMode === 'horizon'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <Mountain className="w-3.5 h-3.5" />
            Tilt
          </button>
          {selectedTrain && (
            <button
              onClick={() => onCameraModeChange('follow')}
              title="Follow the moving train"
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors ${
                cameraMode === 'follow'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              Follow
            </button>
          )}
          <button
            onClick={onResetView}
            title="Reset camera angle"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Bottom Playback / Scrubber Bar (shown when a train route is loaded) */}
      {selectedTrain && (
        <div
          className={`fixed bottom-4 z-20 transition-all duration-300 ease-out right-4 ${
            sidebarOpen ? 'left-[372px] max-md:left-4' : 'left-4'
          } flex justify-center pointer-events-none`}
        >
          <div className="pointer-events-auto w-full max-w-[780px] rounded-2xl bg-[#080d1a]/90 backdrop-blur-xl border border-slate-800/90 shadow-[0_12px_40px_rgba(0,0,0,0.75)] px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center gap-3">
            <button
              onClick={onTogglePlay}
              title={isPlaying ? 'Pause route playback' : 'Play route playback (0 API cost)'}
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-all border border-sky-400/40 text-white hover:scale-105"
              style={{
                background: `linear-gradient(135deg, ${accent}cc, rgba(14,165,233,0.75))`,
                boxShadow: `0 0 18px ${accent}44`,
              }}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-white" />
              ) : (
                <Play className="w-4 h-4 fill-white ml-0.5" />
              )}
            </button>

            <div className="flex-1 min-w-[180px]">
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="font-mono font-medium text-slate-200 flex items-center gap-1.5">
                  <span className="text-emerald-400">{selectedTrain.from?.code || 'SRC'}</span>
                  <Compass className="w-3 h-3 text-slate-600" />
                  {telemetry?.previousStation && telemetry?.nextStation && (
                    <span className="text-slate-400 font-sans text-[10px]">
                      {telemetry.previousStation.code} →{' '}
                      <span className="text-amber-300 font-semibold">
                        {telemetry.nextStation.code}
                      </span>
                    </span>
                  )}
                </span>
                <span className="font-mono text-[11px] text-slate-300">
                  {telemetry ? `${Math.round(telemetry.progress * 100)}%` : '0%'}
                  <span className="text-rose-400 ml-1.5">
                    → {selectedTrain.to?.code || 'DST'}
                  </span>
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={1}
                step={0.001}
                value={telemetry?.progress ?? 0}
                onChange={(e) => onScrub(Number(e.target.value))}
                className="w-full rail-scrubber cursor-pointer"
              />
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-950/80 border border-slate-800 shrink-0">
              {SPEED_OPTIONS.map((sp) => (
                <button
                  key={sp}
                  onClick={() => onSimSpeedChange(sp)}
                  className={`px-2 py-1 rounded-md font-mono text-[10px] font-semibold transition-colors ${
                    simSpeed === sp
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                      : 'text-slate-500 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {sp}x
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Subtle Free-Orbit Controls Hint */}
      <div
        className={`hidden md:block fixed ${
          selectedTrain ? 'bottom-[74px]' : 'bottom-4'
        } right-5 z-10 text-[10px] text-slate-500 pointer-events-none`}
      >
        Left-drag: Rotate &amp; Tilt · Right-drag: Pan · Scroll: Zoom (reveals stations)
      </div>
    </>
  );
};
