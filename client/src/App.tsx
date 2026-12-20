import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, TrainFront, X } from 'lucide-react';
import type {
  ActiveTrainsSnapshot,
  ApiStatus,
  GeoJsonCollection,
  HoverPayload,
  LiveTelemetry,
  NetworkStationTuple,
  QuotaStatus,
  RailEdgeTuple,
  TrainDetail,
  TrainSearchResult,
  TrainStop,
} from './types';
import { findStateAt } from './utils/geo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Scene3D, type CameraMode } from './components/scene/Scene3D';
import { Sidebar } from './components/Sidebar';
import { LiveHUD } from './components/LiveHUD';
import { HoverTooltip } from './components/HoverTooltip';
import { AdminMetricsOverlay } from './components/AdminMetricsOverlay';

function deriveTelemetryFromProgress(
  train: TrainDetail,
  progress: number,
  geojson: GeoJsonCollection | null,
  baseLive?: Partial<LiveTelemetry> | null
): LiveTelemetry {
  const p = Math.max(0, Math.min(1, progress));
  const coords = train.trackCoordinates;

  let lon: number | null = baseLive?.lon ?? null;
  let lat: number | null = baseLive?.lat ?? null;

  if (coords && coords.length >= 2) {
    const fIdx = p * (coords.length - 1);
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(coords.length - 1, i0 + 1);
    const frac = fIdx - i0;
    lon = coords[i0][0] + (coords[i1][0] - coords[i0][0]) * frac;
    lat = coords[i0][1] + (coords[i1][1] - coords[i0][1]) * frac;
  }

  const totalDist =
    train.totalDistanceKm || train.stops[train.stops.length - 1]?.distanceKm || 1;
  const distCovered = Math.round(p * totalDist);

  let prevStop: TrainStop | null = train.stops[0] ?? null;
  let nextStop: TrainStop | null = train.stops[train.stops.length - 1] ?? null;
  for (let i = 0; i < train.stops.length - 1; i++) {
    const a = train.stops[i];
    const b = train.stops[i + 1];
    if (distCovered >= a.distanceKm && distCovered <= b.distanceKm) {
      prevStop = a;
      nextStop = b;
      break;
    }
  }

  const detectedState =
    lon !== null && lat !== null ? findStateAt(lon, lat, geojson) : null;

  return {
    trainNumber: train.number,
    lat,
    lon,
    progress: p,
    currentState: detectedState || baseLive?.currentState || prevStop?.state || 'India',
    previousStation: prevStop,
    nextStation: nextStop,
    currentStationCode: baseLive?.currentStationCode ?? prevStop?.code ?? null,
    nextStationCode: baseLive?.nextStationCode ?? nextStop?.code ?? null,
    distanceCoveredKm: baseLive?.distanceCoveredKm ?? distCovered,
    speedKmh: baseLive?.speedKmh ?? 0,
    bearing: baseLive?.bearing,
    delayMin: baseLive?.delayMin ?? 0,
    etaNextMin: baseLive?.etaNextMin ?? null,
    status: baseLive?.status ?? 'Live',
    source: baseLive?.source ?? 'interpolated',
    fromCache: baseLive?.fromCache,
    stale: baseLive?.stale,
    cacheExpiresAt: baseLive?.cacheExpiresAt,
    updatedAt: baseLive?.updatedAt ?? new Date().toISOString(),
  };
}

export const App: React.FC = () => {
  const [geojson, setGeojson] = useState<GeoJsonCollection | null>(null);
  const [networkStations, setNetworkStations] = useState<NetworkStationTuple[]>([]);
  const [railEdges, setRailEdges] = useState<RailEdgeTuple[]>([]);
  const [activeSnapshot, setActiveSnapshot] = useState<ActiveTrainsSnapshot | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverPayload | null>(null);
  const [apiStatus, setApiStatus] = useState<ApiStatus | null>(null);
  const [quota, setQuota] = useState<QuotaStatus | null>(null);
  const [savedTrains, setSavedTrains] = useState<TrainSearchResult[]>([]);
  const [selectedTrain, setSelectedTrain] = useState<TrainDetail | null>(null);
  const [loadingTrain, setLoadingTrain] = useState(false);
  const [refreshingLive, setRefreshingLive] = useState(false);
  const [selectedStation, setSelectedStation] = useState<TrainStop | null>(null);
  const [telemetry, setTelemetry] = useState<LiveTelemetry | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [cameraMode, setCameraMode] = useState<CameraMode>('overview');
  const [resetTrigger, setResetTrigger] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [simSpeed, setSimSpeed] = useState(5);

  const progressRef = useRef(0);
  const isPlayingRef = useRef(false);
  const liveSnapshotRef = useRef<Partial<LiveTelemetry> | null>(null);
  const lastTelemetrySync = useRef(0);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const loadSavedTrains = useCallback(async () => {
    try {
      const res = await fetch('/api/trains/saved');
      if (res.ok) {
        const data = await res.json();
        setSavedTrains(data.trains || []);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const checkApiStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/config/status');
      if (res.ok) {
        const data: ApiStatus = await res.json();
        setApiStatus(data);
        if (data.quota) setQuota(data.quota);
        setToastError(null);
      } else {
        setApiStatus({
          provider: 'railradar',
          configured: false,
          docsUrl: 'https://railradar.in/docs',
        });
      }
    } catch {
      setToastError('Backend API server is not reachable on port 5000.');
      setApiStatus({
        provider: 'railradar',
        configured: false,
        docsUrl: 'https://railradar.in/docs',
      });
    }
    await loadSavedTrains();
  }, [loadSavedTrains]);

  const loadActiveTrains = useCallback(async (force = false) => {
    try {
      const url = force ? '/api/active-trains?refresh=true' : '/api/active-trains';
      const res = await fetch(url);
      if (res.ok) {
        const data: ActiveTrainsSnapshot = await res.json();
        setActiveSnapshot(data);
      }
    } catch {
      // Keep existing snapshot if transient network issue
    }
  }, []);

  // Load 3D India map, 8,697 exact-coordinate stations, 9,537 rail edges, and active trains
  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        const [mapRes, stRes, netRes] = await Promise.all([
          fetch('/india-states.geojson'),
          fetch('/india-stations.json'),
          fetch('/india-rail-network.json'),
        ]);
        const [mapData, stData, netData] = await Promise.all([
          mapRes.json() as Promise<GeoJsonCollection>,
          stRes.json() as Promise<NetworkStationTuple[]>,
          netRes.json() as Promise<RailEdgeTuple[]>,
        ]);
        if (active) {
          setGeojson(mapData);
          setNetworkStations(stData);
          setRailEdges(netData);
        }
      } catch {
        if (active) setToastError('Failed to load India 3D map & rail network.');
      }
      if (active) {
        await Promise.all([checkApiStatus(), loadActiveTrains(false)]);
      }
    }
    boot();

    // Auto-refresh active trains overview strictly every 30 minutes (conserves quota!)
    const id = setInterval(() => {
      loadActiveTrains(false);
    }, 30 * 60 * 1000);

    return () => {
      active = false;
      clearInterval(id);
    };
  }, [checkApiStatus, loadActiveTrains]);

  const routeStates = useMemo(() => {
    return new Set(selectedTrain?.statesTraversed ?? []);
  }, [selectedTrain]);

  // Fetch live GPS position ONCE per train selection (uses 3-min backend cache)
  // Auto-polling removed to protect the 500 req/month free quota!
  const fetchLivePosition = useCallback(
    async (train: TrainDetail, forceFresh = false) => {
      setRefreshingLive(true);
      try {
        const query = forceFresh ? '?fresh=true' : '';
        const res = await fetch(
          `/api/trains/${encodeURIComponent(train.number)}/live${query}`
        );
        const live = await res.json();
        if (live?.quota) setQuota(live.quota);
        if (!res.ok) {
          if (forceFresh) {
            setToastError(live?.error || 'Could not refresh live train status.');
          }
          return;
        }
        const p =
          typeof live.progress === 'number' ? live.progress : progressRef.current;
        liveSnapshotRef.current = {
          lat: live.lat,
          lon: live.lon,
          currentState: live.currentState,
          speedKmh: live.speedKmh ?? 0,
          delayMin: live.delayMin ?? 0,
          status: live.status || 'Live',
          currentStationCode: live.currentStationCode,
          nextStationCode: live.nextStationCode,
          etaNextMin: live.etaNextMin,
          distanceCoveredKm: live.distanceCoveredKm,
          bearing: live.bearing,
          source: 'railradar',
          fromCache: live.fromCache,
          stale: live.stale,
          cacheExpiresAt: live.cacheExpiresAt,
          updatedAt: live.updatedAt,
        };
        if (!isPlayingRef.current || forceFresh) {
          progressRef.current = p;
        }
        setTelemetry(
          deriveTelemetryFromProgress(
            train,
            progressRef.current,
            geojson,
            liveSnapshotRef.current
          )
        );
      } catch {
        if (forceFresh) {
          setToastError('Network error while refreshing live position.');
        }
      } finally {
        setRefreshingLive(false);
      }
    },
    [geojson]
  );

  // Trigger a single cached live lookup whenever a new train is selected
  useEffect(() => {
    if (!selectedTrain) return;
    fetchLivePosition(selectedTrain, false);
  }, [selectedTrain, fetchLivePosition]);

  const handleRefreshLive = useCallback(() => {
    if (!selectedTrain || refreshingLive) return;
    setIsPlaying(false);
    fetchLivePosition(selectedTrain, true);
  }, [selectedTrain, refreshingLive, fetchLivePosition]);

  // Load full route geometry & stops (served instantly from 30-day disk cache if saved!)
  const handleSelectTrainNumber = useCallback(
    async (trainNumber: string) => {
      setLoadingTrain(true);
      setToastError(null);
      setSelectedStation(null);
      try {
        const res = await fetch(`/api/trains/${encodeURIComponent(trainNumber)}`);
        const data = await res.json();
        if (data?.quota) setQuota(data.quota);
        if (!res.ok) {
          throw new Error(data?.error || `Failed to load train ${trainNumber}`);
        }
        const detail: TrainDetail = data;
        setSelectedTrain(detail);
        progressRef.current = 0;
        liveSnapshotRef.current = null;
        setIsPlaying(false);
        setTelemetry(deriveTelemetryFromProgress(detail, 0, geojson, null));
        setCameraMode('overview');
        loadSavedTrains();
      } catch (err) {
        setToastError(
          err instanceof Error ? err.message : 'Unable to load train route'
        );
      } finally {
        setLoadingTrain(false);
      }
    },
    [geojson, loadSavedTrains]
  );

  // Smooth optional playback loop along the REAL RailRadar track geometry (0 API calls!)
  const handleAdvanceProgress = useCallback(
    (dt: number) => {
      if (!isPlaying || !selectedTrain || !geojson) return;
      const baseRate = 0.0045;
      let next = progressRef.current + dt * baseRate * simSpeed;
      if (next >= 1) next = 0;
      progressRef.current = next;

      const now = performance.now();
      if (now - lastTelemetrySync.current > 140) {
        lastTelemetrySync.current = now;
        setTelemetry(
          deriveTelemetryFromProgress(selectedTrain, next, geojson, {
            ...liveSnapshotRef.current,
            source: 'interpolated',
          })
        );
      }
    },
    [isPlaying, selectedTrain, simSpeed, geojson]
  );

  const handleSelectStation = useCallback((stop: TrainStop) => {
    setSelectedStation(stop);
    setCameraMode('station');
  }, []);

  const handleScrub = useCallback(
    (p: number) => {
      progressRef.current = p;
      if (selectedTrain) {
        setTelemetry(
          deriveTelemetryFromProgress(selectedTrain, p, geojson, {
            ...liveSnapshotRef.current,
            source: 'interpolated',
          })
        );
      }
    },
    [selectedTrain, geojson]
  );

  const handleResetView = useCallback(() => {
    setSelectedStation(null);
    setCameraMode('overview');
    setResetTrigger((v) => v + 1);
  }, []);

  const handleCloseTrain = useCallback(() => {
    setSelectedTrain(null);
    setSelectedStation(null);
    setTelemetry(null);
    setHoverInfo(null);
    setIsPlaying(false);
    liveSnapshotRef.current = null;
    progressRef.current = 0;
    setCameraMode('overview');
    setResetTrigger((v) => v + 1);
    loadActiveTrains(false);
  }, [loadActiveTrains]);

  if (!geojson) {
    return (
      <div className="w-screen h-screen bg-[#050811] flex flex-col items-center justify-center gap-3 text-slate-300">
        <Loader2 className="w-7 h-7 text-sky-400 animate-spin" />
        <span className="text-xs tracking-wide uppercase font-medium text-slate-400">
          Loading 3D India Map…
        </span>
      </div>
    );
  }

  return (
    <div className="relative w-screen h-screen bg-[#050811] overflow-hidden">
      {/* Full-Screen Always-Dark 3D India World (Always interactive & tiltable!) */}
      <div className="absolute inset-0">
        <ErrorBoundary>
          <Scene3D
            geojson={geojson}
            networkStations={networkStations}
            railEdges={railEdges}
            activeTrains={activeSnapshot?.trains ?? []}
            selectedTrain={selectedTrain}
            progressRef={progressRef}
            telemetry={telemetry}
            routeStates={routeStates}
            selectedStation={selectedStation}
            onSelectStation={handleSelectStation}
            onSelectActiveTrain={(num) => {
              setHoverInfo(null);
              handleSelectTrainNumber(num);
            }}
            onHover={setHoverInfo}
            cameraMode={cameraMode}
            onCameraModeChange={setCameraMode}
            resetTrigger={resetTrigger}
            onAdvanceProgress={handleAdvanceProgress}
          />
        </ErrorBoundary>
      </div>

      {/* Floating Cursor Hover Card (above cursor when hovering moving train or station) */}
      <HoverTooltip hover={hoverInfo} />

      {/* Admin / Debug Cache & Progressive Enrichment Metrics Overlay */}
      <AdminMetricsOverlay sidebarOpen={sidebarOpen} />

      {/* Collapsible Dark Sidebar (Fold / Unfold) */}
      <Sidebar
        open={sidebarOpen}
        onToggle={() => setSidebarOpen((v) => !v)}
        apiStatus={apiStatus}
        quota={quota}
        onQuotaUpdate={setQuota}
        savedTrains={savedTrains}
        onRetryApiStatus={checkApiStatus}
        selectedTrain={selectedTrain}
        loadingTrain={loadingTrain}
        onSelectTrainNumber={handleSelectTrainNumber}
        onCloseTrain={handleCloseTrain}
        telemetry={telemetry}
        selectedStation={selectedStation}
        onSelectStation={handleSelectStation}
      />

      {/* Station Detail Card */}
      {selectedStation && (
        <div
          className={`fixed top-4 z-20 transition-all duration-300 ${
            sidebarOpen ? 'left-[372px] max-md:left-4' : 'left-[170px] max-md:left-4'
          }`}
        >
          <div className="rounded-2xl bg-[#080d1a]/92 backdrop-blur-xl border border-sky-400/40 shadow-[0_8px_32px_rgba(0,0,0,0.65)] px-4 py-3 min-w-[230px]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5">
                  {selectedStation.tier === 'origin' && (
                    <span className="text-[8px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                      START
                    </span>
                  )}
                  {selectedStation.tier === 'destination' && (
                    <span className="text-[8px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                      END
                    </span>
                  )}
                  <span className="font-mono text-xs font-bold text-sky-400">
                    {selectedStation.code}
                  </span>
                  {selectedStation.platform && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      PF {selectedStation.platform}
                    </span>
                  )}
                </div>
                <div className="text-sm font-semibold text-white mt-0.5">
                  {selectedStation.name}
                </div>
                <div className="text-[11px] text-slate-400">
                  {selectedStation.state}
                </div>
              </div>
              <button
                onClick={() => {
                  setSelectedStation(null);
                  setCameraMode('overview');
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-mono">
              <span className="text-slate-400">
                Arr:{' '}
                <span className="text-slate-100">
                  {selectedStation.arrivalTime || '--:--'}
                </span>
              </span>
              <span className="text-slate-400">
                Dep:{' '}
                <span className="text-slate-100">
                  {selectedStation.departureTime || '--:--'}
                </span>
              </span>
              <span className="text-sky-300">{selectedStation.distanceKm} km</span>
            </div>
          </div>
        </div>
      )}

      {/* Error Toast */}
      {toastError && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-40 rounded-xl bg-rose-950/90 border border-rose-500/50 text-rose-100 px-4 py-2 text-xs shadow-2xl flex items-center gap-2">
          <TrainFront className="w-3.5 h-3.5 text-rose-400" />
          <span>{toastError}</span>
          <button
            onClick={() => setToastError(null)}
            className="ml-1 text-rose-300 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Floating "Back to All Trains" Pill (Top-Center when viewing a specific train) */}
      {selectedTrain && (
        <button
          onClick={handleCloseTrain}
          className="fixed top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#080d1a]/92 hover:bg-slate-800/95 backdrop-blur-xl border border-slate-700/90 hover:border-sky-400/60 text-xs font-medium text-slate-100 shadow-[0_8px_30px_rgba(0,0,0,0.7)] transition-all"
        >
          <span className="font-mono text-sky-300 font-semibold">{selectedTrain.number}</span>
          <span className="text-slate-500">•</span>
          <span>All Trains</span>
          <X className="w-3.5 h-3.5 text-slate-400 hover:text-white" />
        </button>
      )}

      {/* Live Telemetry, Active Fleet Card, Camera Angle Controls & Playback HUD */}
      <LiveHUD
        sidebarOpen={sidebarOpen}
        selectedTrain={selectedTrain}
        activeSnapshot={activeSnapshot}
        telemetry={telemetry}
        quota={quota}
        refreshingLive={refreshingLive}
        onRefreshLive={handleRefreshLive}
        onCloseTrain={handleCloseTrain}
        onRefreshActiveFleet={() => loadActiveTrains(true)}
        cameraMode={cameraMode}
        onCameraModeChange={setCameraMode}
        onResetView={handleResetView}
        isPlaying={isPlaying}
        onTogglePlay={() => setIsPlaying((v) => !v)}
        simSpeed={simSpeed}
        onSimSpeedChange={setSimSpeed}
        onScrub={handleScrub}
      />
    </div>
  );
};

export default App;
