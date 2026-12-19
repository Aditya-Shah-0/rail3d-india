import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Database,
  ExternalLink,
  HardDrive,
  KeyRound,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  Route,
  Search,
  TrainFront,
  X,
} from 'lucide-react';
import type {
  ApiStatus,
  LiveTelemetry,
  QuotaStatus,
  StationSearchResult,
  TrainDetail,
  TrainSearchResult,
  TrainStop,
} from '../types';
import { formatDuration, getTrainTypeBadgeClass } from '../utils/format';

interface SidebarProps {
  open: boolean;
  onToggle: () => void;
  apiStatus: ApiStatus | null;
  quota: QuotaStatus | null;
  onQuotaUpdate: (quota: QuotaStatus) => void;
  savedTrains: TrainSearchResult[];
  onRetryApiStatus: () => void;
  selectedTrain: TrainDetail | null;
  loadingTrain: boolean;
  onSelectTrainNumber: (trainNumber: string) => void;
  onCloseTrain: () => void;
  telemetry: LiveTelemetry | null;
  selectedStation: TrainStop | null;
  onSelectStation: (stop: TrainStop) => void;
}

type SearchMode = 'train' | 'route';
type SidebarTab = 'search' | 'timeline';

export const Sidebar: React.FC<SidebarProps> = ({
  open,
  onToggle,
  apiStatus,
  quota,
  onQuotaUpdate,
  savedTrains,
  onRetryApiStatus,
  selectedTrain,
  loadingTrain,
  onSelectTrainNumber,
  onCloseTrain,
  telemetry,
  selectedStation,
  onSelectStation,
}) => {
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('search');
  const [searchMode, setSearchMode] = useState<SearchMode>('train');

  // Train search state (local zero-cost filter while typing; API call ONLY on submit/Enter!)
  const [trainQuery, setTrainQuery] = useState('');
  const [localTrainMatches, setLocalTrainMatches] = useState<TrainSearchResult[]>([]);
  const [trainResults, setTrainResults] = useState<TrainSearchResult[]>([]);
  const [trainResultsFromApi, setTrainResultsFromApi] = useState(false);
  const [trainResultsCached, setTrainResultsCached] = useState(false);
  const [searchingTrains, setSearchingTrains] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // From → To station search state (local zero-cost autocomplete while typing; API lookup on button/Enter!)
  const [fromQuery, setFromQuery] = useState('');
  const [toQuery, setToQuery] = useState('');
  const [fromCode, setFromCode] = useState('');
  const [toCode, setToCode] = useState('');
  const [fromSuggestions, setFromSuggestions] = useState<StationSearchResult[]>([]);
  const [toSuggestions, setToSuggestions] = useState<StationSearchResult[]>([]);
  const [activeField, setActiveField] = useState<'from' | 'to' | null>(null);
  const [lookingUpStation, setLookingUpStation] = useState<'from' | 'to' | null>(null);
  const [betweenResults, setBetweenResults] = useState<TrainSearchResult[]>([]);
  const [betweenCached, setBetweenCached] = useState(false);
  const [searchingBetween, setSearchingBetween] = useState(false);

  const isConfigured = apiStatus?.configured ?? false;

  // Instant ZERO-API-COST local train search while typing
  useEffect(() => {
    if (searchMode !== 'train') return;
    const q = trainQuery.trim();
    if (!q) {
      setLocalTrainMatches([]);
      setTrainResultsFromApi(false);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/local/trains?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (res.ok) setLocalTrainMatches(data.trains || []);
      } catch {
        setLocalTrainMatches([]);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [trainQuery, searchMode]);

  // Instant ZERO-API-COST local station suggestions while typing (FROM)
  useEffect(() => {
    if (activeField !== 'from') return;
    const q = fromQuery.trim();
    if (!q) {
      setFromSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/local/stations?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (res.ok) setFromSuggestions(data.stations || []);
      } catch {
        setFromSuggestions([]);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [fromQuery, activeField]);

  // Instant ZERO-API-COST local station suggestions while typing (TO)
  useEffect(() => {
    if (activeField !== 'to') return;
    const q = toQuery.trim();
    if (!q) {
      setToSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/local/stations?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (res.ok) setToSuggestions(data.stations || []);
      } catch {
        setToSuggestions([]);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [toQuery, activeField]);

  // Explicit live train search (triggered ONLY on button click / Enter)
  const handleTrainApiSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = trainQuery.trim();
    if (q.length < 2) {
      setSearchError('Enter at least 2 characters (e.g. 12952 or Rajdhani).');
      return;
    }
    // Quick shortcut: if user typed an exact 5-digit train number, open it directly (saves 1 search API call!)
    if (/^\d{5}$/.test(q)) {
      onSelectTrainNumber(q);
      setSidebarTab('timeline');
      return;
    }
    setSearchingTrains(true);
    setSearchError(null);
    try {
      const res = await fetch(`/api/trains/search?q=${encodeURIComponent(q)}&limit=15`);
      const data = await res.json();
      if (data?.quota) onQuotaUpdate(data.quota);
      if (!res.ok) throw new Error(data?.error || 'Search failed');
      setTrainResults(data.trains || []);
      setTrainResultsFromApi(true);
      setTrainResultsCached(Boolean(data.fromCache));
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Unable to search trains');
      setTrainResults([]);
    } finally {
      setSearchingTrains(false);
    }
  };

  // Explicit live station lookup (only when local cache doesn't have the station yet)
  const handleStationApiLookup = async (field: 'from' | 'to') => {
    const q = (field === 'from' ? fromQuery : toQuery).trim();
    if (q.length < 2) return;
    setLookingUpStation(field);
    setSearchError(null);
    try {
      const res = await fetch(`/api/stations?q=${encodeURIComponent(q)}&limit=8`);
      const data = await res.json();
      if (data?.quota) onQuotaUpdate(data.quota);
      if (!res.ok) throw new Error(data?.error || 'Station lookup failed');
      if (field === 'from') {
        setFromSuggestions(data.stations || []);
        setActiveField('from');
      } else {
        setToSuggestions(data.stations || []);
        setActiveField('to');
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Station lookup failed');
    } finally {
      setLookingUpStation(null);
    }
  };

  const handleFindBetween = async () => {
    const f = (fromCode || fromQuery.split('—')[0]).trim().toUpperCase();
    const t = (toCode || toQuery.split('—')[0]).trim().toUpperCase();
    if (!f || !t) return;
    setSearchingBetween(true);
    setSearchError(null);
    setActiveField(null);
    try {
      const res = await fetch(
        `/api/trains/between?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`
      );
      const data = await res.json();
      if (data?.quota) onQuotaUpdate(data.quota);
      if (!res.ok) throw new Error(data?.error || 'Could not fetch trains between stations');
      setBetweenResults(data.trains || []);
      setBetweenCached(Boolean(data.fromCache));
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Route lookup failed');
      setBetweenResults([]);
    } finally {
      setSearchingBetween(false);
    }
  };

  const handleSwap = () => {
    setFromQuery(toQuery);
    setToQuery(fromQuery);
    setFromCode(toCode);
    setToCode(fromCode);
  };

  const showSavedList =
    searchMode === 'train' && !trainQuery.trim() && !trainResultsFromApi && savedTrains.length > 0;

  const activeList =
    searchMode === 'train'
      ? trainResultsFromApi
        ? trainResults
        : trainQuery.trim()
        ? localTrainMatches
        : savedTrains
      : betweenResults;

  const isBusy = searchMode === 'train' ? searchingTrains : searchingBetween;

  const quotaPct = quota
    ? Math.min(100, Math.round((quota.usedThisMonth / Math.max(1, quota.monthlyLimit)) * 100))
    : 0;
  const quotaBarColor =
    quotaPct >= 85 ? 'bg-rose-500' : quotaPct >= 60 ? 'bg-amber-400' : 'bg-emerald-400';

  return (
    <>
      <aside
        className={`fixed top-0 left-0 h-full z-30 flex flex-col bg-[#080d1a]/92 backdrop-blur-xl border-r border-slate-800/80 shadow-[8px_0_40px_rgba(0,0,0,0.65)] transition-transform duration-300 ease-out w-[356px] max-w-[90vw] ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="px-4 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center border border-sky-400/30 shadow-inner"
              style={{
                background:
                  'linear-gradient(135deg, rgba(14,165,233,0.22), rgba(15,23,42,0.9))',
              }}
            >
              <TrainFront className="w-4 h-4 text-sky-400" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-white leading-none">
                Rail3D <span className="text-sky-400">India</span>
              </h1>
              <p className="text-[10px] text-slate-400 mt-1 flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isConfigured ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                {isConfigured ? 'Quota-Safe Cache Active' : 'API Key Required'}
              </p>
            </div>
          </div>

          <button
            onClick={onToggle}
            title="Fold sidebar"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        {/* Active Train Summary Strip */}
        {selectedTrain && (
          <div className="px-4 py-2.5 bg-slate-900/60 border-b border-slate-800/70">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: selectedTrain.color,
                    boxShadow: `0 0 10px ${selectedTrain.color}`,
                  }}
                />
                <span className="font-mono text-xs font-semibold text-sky-300">
                  {selectedTrain.number}
                </span>
                <span className="text-xs font-medium text-slate-100 truncate">
                  {selectedTrain.name}
                </span>
              </div>
              {loadingTrain && (
                <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin shrink-0" />
              )}
              <button
                onClick={() => {
                  onCloseTrain();
                  setSidebarTab('search');
                }}
                title="Close & return to all active trains"
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {telemetry && (
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1 truncate">
                  <MapPin className="w-3 h-3 text-sky-400 shrink-0" />
                  In{' '}
                  <span className="text-white font-medium truncate">
                    {telemetry.currentState}
                  </span>
                </span>
                <span className="font-mono text-slate-300 shrink-0 flex items-center gap-1.5">
                  {selectedTrain.fromCache && (
                    <span className="text-[9px] px-1 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      CACHED
                    </span>
                  )}
                  {telemetry.speedKmh} km/h
                </span>
              </div>
            )}
          </div>
        )}

        {/* RailRadar API Configuration Notice (when key missing) */}
        {!isConfigured && (
          <div className="m-3 p-3.5 rounded-xl bg-amber-950/35 border border-amber-500/40 text-amber-100 space-y-2.5">
            <div className="flex items-start gap-2">
              <KeyRound className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-amber-200">
                  Connect RailRadar Live API
                </div>
                <p className="text-[11px] text-amber-100/80 mt-1 leading-relaxed">
                  Add your API key to{' '}
                  <code className="px-1 py-0.5 rounded bg-slate-950/80 text-sky-300 font-mono text-[10px]">
                    server/.env
                  </code>{' '}
                  and restart the backend:
                </p>
              </div>
            </div>

            <pre className="p-2 rounded-lg bg-slate-950/90 border border-slate-800 font-mono text-[10px] text-emerald-300 overflow-x-auto">
              RAILRADAR_API_KEY=rg_your_api_key_here
            </pre>

            <div className="flex items-center gap-2">
              <a
                href="https://railradar.in/docs"
                target="_blank"
                rel="noreferrer"
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-[11px] font-medium text-amber-200 flex items-center justify-center gap-1.5 transition-colors"
              >
                Get Free Key
                <ExternalLink className="w-3 h-3" />
              </a>
              <button
                onClick={onRetryApiStatus}
                className="py-1.5 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-slate-200 flex items-center gap-1 transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Primary Tabs */}
        <div className="px-3 pt-2 pb-2 flex gap-1.5">
          <button
            onClick={() => setSidebarTab('search')}
            className={`flex-1 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-all border ${
              sidebarTab === 'search'
                ? 'bg-sky-500/15 text-sky-300 border-sky-400/40'
                : 'bg-slate-900/40 text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-800/50'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            Find Trains
          </button>
          <button
            onClick={() => setSidebarTab('timeline')}
            disabled={!selectedTrain}
            className={`flex-1 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-all border disabled:opacity-40 disabled:cursor-not-allowed ${
              sidebarTab === 'timeline'
                ? 'bg-sky-500/15 text-sky-300 border-sky-400/40'
                : 'bg-slate-900/40 text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-800/50'
            }`}
          >
            <Route className="w-3.5 h-3.5" />
            Stops {selectedTrain ? `(${selectedTrain.stopsCount})` : ''}
          </button>
        </div>

        {/* Tab Body */}
        {sidebarTab === 'search' ? (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Search Mode Switcher */}
            <div className="px-3 pb-2.5">
              <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-950/70 border border-slate-800/70">
                <button
                  onClick={() => {
                    setSearchMode('train');
                    setSearchError(null);
                  }}
                  className={`py-1 rounded-md text-[11px] font-medium transition-colors ${
                    searchMode === 'train'
                      ? 'bg-slate-800 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  By Train Name / No.
                </button>
                <button
                  onClick={() => {
                    setSearchMode('route');
                    setSearchError(null);
                  }}
                  className={`py-1 rounded-md text-[11px] font-medium transition-colors ${
                    searchMode === 'route'
                      ? 'bg-slate-800 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  From → To Route
                </button>
              </div>

              {searchMode === 'train' ? (
                <form onSubmit={handleTrainApiSearch} className="mt-2.5 space-y-1.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={trainQuery}
                      onChange={(e) => {
                        setTrainQuery(e.target.value);
                        setTrainResultsFromApi(false);
                        setSearchError(null);
                      }}
                      placeholder="12919, 12952, or Rajdhani..."
                      className="w-full pl-8 pr-8 py-2 rounded-lg bg-slate-950/80 border border-slate-800 focus:border-sky-500/70 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
                    />
                    {trainQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setTrainQuery('');
                          setTrainResults([]);
                          setLocalTrainMatches([]);
                          setTrainResultsFromApi(false);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-500">
                      {/^\d{5}$/.test(trainQuery.trim())
                        ? 'Enter opens train directly'
                        : 'Typing filters cache (0 calls)'}
                    </span>
                    <button
                      type="submit"
                      disabled={searchingTrains || trainQuery.trim().length < 2 || (!isConfigured && !/^\d{5}$/.test(trainQuery.trim()))}
                      className="px-2.5 py-1 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-[10px] font-semibold text-sky-200 flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      {searchingTrains ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Search className="w-3 h-3" />
                      )}
                      {/^\d{5}$/.test(trainQuery.trim()) ? 'Load Train' : 'Search API'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="mt-2.5 space-y-2 relative">
                  {/* FROM STATION */}
                  <div className="relative">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] uppercase tracking-wider text-slate-500 font-medium pl-1">
                        From Station Code / Name
                      </label>
                      <button
                        type="button"
                        disabled={!isConfigured || fromQuery.trim().length < 2 || lookingUpStation === 'from'}
                        onClick={() => handleStationApiLookup('from')}
                        className="text-[9px] text-sky-400 hover:text-sky-300 disabled:opacity-40 flex items-center gap-0.5"
                      >
                        {lookingUpStation === 'from' ? (
                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        ) : (
                          <Search className="w-2.5 h-2.5" />
                        )}
                        Lookup API
                      </button>
                    </div>
                    <input
                      value={fromQuery}
                      onFocus={() => setActiveField('from')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleStationApiLookup('from');
                        }
                      }}
                      onChange={(e) => {
                        setFromQuery(e.target.value);
                        setFromCode('');
                        setActiveField('from');
                      }}
                      placeholder="NDLS (or type + Lookup API)"
                      className="w-full mt-0.5 px-3 py-1.5 rounded-lg bg-slate-950/80 border border-slate-800 focus:border-emerald-500/70 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
                    />
                    {activeField === 'from' && fromSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-50 rounded-xl bg-slate-950/95 border border-slate-700/80 shadow-2xl max-h-48 overflow-y-auto dark-scroll">
                        {fromSuggestions.map((st) => (
                          <button
                            key={st.code}
                            onClick={() => {
                              setFromCode(st.code);
                              setFromQuery(`${st.code} — ${st.name}`);
                              setFromSuggestions([]);
                              setActiveField(null);
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-slate-800/80 transition-colors flex items-center justify-between gap-2 border-b border-slate-800/50 last:border-0"
                          >
                            <div className="min-w-0">
                              <span className="font-mono text-[11px] font-bold text-emerald-400 mr-1.5">
                                {st.code}
                              </span>
                              <span className="text-xs text-slate-200 truncate">{st.name}</span>
                            </div>
                            {st.cached && (
                              <span className="text-[8px] px-1 rounded bg-emerald-500/15 text-emerald-300 shrink-0">
                                cached
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    onClick={handleSwap}
                    title="Swap stations"
                    className="absolute right-2.5 top-[42px] z-10 p-1 rounded-full bg-slate-800 border border-slate-700 text-sky-400 hover:bg-slate-700 transition-colors"
                  >
                    <ArrowLeftRight className="w-3 h-3 rotate-90" />
                  </button>

                  {/* TO STATION */}
                  <div className="relative">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] uppercase tracking-wider text-slate-500 font-medium pl-1">
                        To Station Code / Name
                      </label>
                      <button
                        type="button"
                        disabled={!isConfigured || toQuery.trim().length < 2 || lookingUpStation === 'to'}
                        onClick={() => handleStationApiLookup('to')}
                        className="text-[9px] text-sky-400 hover:text-sky-300 disabled:opacity-40 flex items-center gap-0.5"
                      >
                        {lookingUpStation === 'to' ? (
                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        ) : (
                          <Search className="w-2.5 h-2.5" />
                        )}
                        Lookup API
                      </button>
                    </div>
                    <input
                      value={toQuery}
                      onFocus={() => setActiveField('to')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleStationApiLookup('to');
                        }
                      }}
                      onChange={(e) => {
                        setToQuery(e.target.value);
                        setToCode('');
                        setActiveField('to');
                      }}
                      placeholder="MMCT (or type + Lookup API)"
                      className="w-full mt-0.5 px-3 py-1.5 rounded-lg bg-slate-950/80 border border-slate-800 focus:border-rose-500/70 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
                    />
                    {activeField === 'to' && toSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-50 rounded-xl bg-slate-950/95 border border-slate-700/80 shadow-2xl max-h-48 overflow-y-auto dark-scroll">
                        {toSuggestions.map((st) => (
                          <button
                            key={st.code}
                            onClick={() => {
                              setToCode(st.code);
                              setToQuery(`${st.code} — ${st.name}`);
                              setToSuggestions([]);
                              setActiveField(null);
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-slate-800/80 transition-colors flex items-center justify-between gap-2 border-b border-slate-800/50 last:border-0"
                          >
                            <div className="min-w-0">
                              <span className="font-mono text-[11px] font-bold text-rose-400 mr-1.5">
                                {st.code}
                              </span>
                              <span className="text-xs text-slate-200 truncate">{st.name}</span>
                            </div>
                            {st.cached && (
                              <span className="text-[8px] px-1 rounded bg-emerald-500/15 text-emerald-300 shrink-0">
                                cached
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    disabled={!fromQuery.trim() || !toQuery.trim() || searchingBetween}
                    onClick={handleFindBetween}
                    className="w-full py-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {searchingBetween ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    Find Trains (Cached 7d)
                  </button>
                </div>
              )}
            </div>

            {searchError && (
              <div className="mx-3 mb-2 p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 text-[11px] flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" />
                <span>{searchError}</span>
              </div>
            )}

            {/* Section Header */}
            {(showSavedList || activeList.length > 0) && (
              <div className="px-4 py-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                <span className="flex items-center gap-1">
                  {showSavedList ? (
                    <>
                      <HardDrive className="w-3 h-3 text-emerald-400" />
                      Saved Routes ({savedTrains.length})
                    </>
                  ) : searchMode === 'route' ? (
                    <>
                      {betweenResults.length} Trains Found
                      {betweenCached && (
                        <span className="text-emerald-400 ml-1">• Cached</span>
                      )}
                    </>
                  ) : trainResultsFromApi ? (
                    <>
                      {trainResults.length} Results
                      {trainResultsCached && (
                        <span className="text-emerald-400 ml-1">• Cached</span>
                      )}
                    </>
                  ) : (
                    <>
                      <Database className="w-3 h-3 text-emerald-400" />
                      Local Matches ({localTrainMatches.length})
                    </>
                  )}
                </span>
                {(showSavedList || !trainResultsFromApi) && (
                  <span className="text-emerald-400 font-mono">0 API cost</span>
                )}
              </div>
            )}

            {/* Results / Saved Routes List */}
            <div className="flex-1 overflow-y-auto dark-scroll px-3 pb-3 space-y-2">
              {isBusy ? (
                <div className="mt-8 flex flex-col items-center gap-2 text-slate-400">
                  <Loader2 className="w-5 h-5 text-sky-400 animate-spin" />
                  <span className="text-xs">Querying RailRadar (cached after fetch)…</span>
                </div>
              ) : activeList.length === 0 ? (
                <div className="mt-6 text-center px-4">
                  <TrainFront className="w-8 h-8 text-slate-700 mx-auto mb-2" />
                  <p className="text-xs text-slate-400">
                    {searchMode === 'train'
                      ? trainQuery.trim()
                        ? 'No cached match yet — press Enter or click "Search API".'
                        : 'Type a 5-digit train number (e.g. 12919) or name. Opened routes save to disk for 30 days!'
                      : 'Enter station codes like NDLS & MMCT directly (skips autocomplete API calls!).'}
                  </p>
                </div>
              ) : (
                activeList.map((train) => {
                  const isActive = selectedTrain?.number === train.number;
                  return (
                    <button
                      key={train.number}
                      onClick={() => {
                        onSelectTrainNumber(train.number);
                        setSidebarTab('timeline');
                      }}
                      className={`w-full text-left p-3 rounded-xl border transition-all duration-150 ${
                        isActive
                          ? 'bg-slate-800/80 border-sky-400/50 shadow-[0_0_20px_rgba(56,189,248,0.12)]'
                          : 'bg-slate-900/50 border-slate-800/70 hover:bg-slate-800/55 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{
                              backgroundColor: train.color,
                              boxShadow: `0 0 8px ${train.color}`,
                            }}
                          />
                          <span className="font-mono text-xs font-semibold text-white">
                            {train.number}
                          </span>
                          {train.cached && (
                            <span className="text-[8px] font-semibold uppercase px-1 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              Saved
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded border font-medium shrink-0 ${getTrainTypeBadgeClass(
                            train.type
                          )}`}
                        >
                          {train.type}
                        </span>
                      </div>

                      <div className="text-xs font-medium text-slate-200 mt-1 truncate">
                        {train.name}
                      </div>

                      {(train.fromCode || train.toCode) && (
                        <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-slate-300">
                          <span className="text-emerald-300">{train.fromCode || '---'}</span>
                          <div className="flex-1 mx-2 border-t border-dashed border-slate-700" />
                          <span className="text-rose-300">{train.toCode || '---'}</span>
                        </div>
                      )}

                      {(train.totalDurationMin || train.totalDistanceKm || train.departureTime) && (
                        <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                          {train.departureTime && (
                            <span className="font-mono">
                              {train.departureTime} → {train.arrivalTime || '--:--'}
                            </span>
                          )}
                          {train.totalDurationMin ? (
                            <span>{formatDuration(train.totalDurationMin)}</span>
                          ) : null}
                          {train.totalDistanceKm ? (
                            <span>{train.totalDistanceKm.toLocaleString()} km</span>
                          ) : null}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          /* Live Route Timeline View */
          selectedTrain && (
            <div className="flex-1 overflow-y-auto dark-scroll px-3 pb-4">
              {selectedTrain.statesTraversed.length > 0 && (
                <div className="mb-3 px-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1.5">
                    States Along Route ({selectedTrain.statesTraversed.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {selectedTrain.statesTraversed.map((st) => {
                      const isCurr = telemetry?.currentState === st;
                      return (
                        <span
                          key={st}
                          className={`text-[10px] px-2 py-0.5 rounded-full border transition-all ${
                            isCurr
                              ? 'text-white font-semibold border-transparent shadow-sm'
                              : 'bg-slate-900/70 text-slate-400 border-slate-800'
                          }`}
                          style={
                            isCurr
                              ? {
                                  backgroundColor: `${selectedTrain.color}33`,
                                  borderColor: selectedTrain.color,
                                  boxShadow: `0 0 12px ${selectedTrain.color}44`,
                                }
                              : undefined
                          }
                        >
                          {st}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="relative pl-6 space-y-1">
                <div className="absolute left-[13px] top-3 bottom-3 w-[2px] bg-slate-800" />
                {selectedTrain.stops.map((stop, idx) => {
                  const isOrigin = idx === 0;
                  const isDest = idx === selectedTrain.stops.length - 1;
                  const isNext =
                    telemetry?.nextStation?.code === stop.code ||
                    telemetry?.nextStationCode === stop.code;
                  const isPrev =
                    telemetry?.previousStation?.code === stop.code ||
                    telemetry?.currentStationCode === stop.code;
                  const isPassed =
                    telemetry?.distanceCoveredKm !== null &&
                    telemetry?.distanceCoveredKm !== undefined &&
                    stop.distanceKm <= telemetry.distanceCoveredKm;
                  const isSelected = selectedStation?.code === stop.code;

                  return (
                    <button
                      key={`${stop.code}-${idx}`}
                      onClick={() => onSelectStation(stop)}
                      className={`w-full text-left relative p-2.5 rounded-xl border transition-all ${
                        isSelected
                          ? 'bg-sky-500/12 border-sky-400/50'
                          : isNext
                          ? 'bg-amber-500/10 border-amber-400/35'
                          : isOrigin
                          ? 'bg-emerald-500/8 border-emerald-500/25'
                          : isDest
                          ? 'bg-rose-500/8 border-rose-500/25'
                          : 'bg-transparent border-transparent hover:bg-slate-900/70 hover:border-slate-800'
                      }`}
                    >
                      <span
                        className={`absolute -left-[18px] top-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 ${
                          isOrigin
                            ? 'bg-emerald-400 border-emerald-200'
                            : isDest
                            ? 'bg-rose-400 border-rose-200'
                            : isNext
                            ? 'bg-amber-400 border-amber-100 animate-pulse'
                            : isPassed
                            ? 'border-white'
                            : 'bg-slate-950 border-slate-600'
                        }`}
                        style={
                          isPassed && !isOrigin && !isDest
                            ? { backgroundColor: selectedTrain.color }
                            : undefined
                        }
                      />

                      {isPrev && telemetry && telemetry.progress < 0.99 && (
                        <div
                          className="absolute -left-[22px] -bottom-2.5 z-10 w-5 h-5 rounded-full flex items-center justify-center border border-white/80 shadow-lg"
                          style={{
                            backgroundColor: selectedTrain.color,
                            boxShadow: `0 0 12px ${selectedTrain.color}`,
                          }}
                        >
                          <Navigation className="w-2.5 h-2.5 text-slate-950 rotate-180 fill-slate-950" />
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {isOrigin && (
                              <span className="text-[8px] font-bold uppercase px-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                START
                              </span>
                            )}
                            {isDest && (
                              <span className="text-[8px] font-bold uppercase px-1 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                END
                              </span>
                            )}
                            <span className="font-mono text-xs font-semibold text-white">
                              {stop.code}
                            </span>
                            <span className="text-xs text-slate-200 truncate">{stop.name}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-2">
                            <span>{stop.state}</span>
                            {stop.platform && (
                              <>
                                <span>•</span>
                                <span>PF {stop.platform}</span>
                              </>
                            )}
                            <span>•</span>
                            <span>{stop.distanceKm} km</span>
                          </div>
                        </div>

                        <div className="text-right font-mono text-[11px] shrink-0">
                          <div className="text-slate-200">
                            {stop.arrivalTime || stop.departureTime || '--:--'}
                          </div>
                          {isNext && telemetry?.etaNextMin ? (
                            <div className="text-[9px] text-amber-300 font-semibold">
                              in {telemetry.etaNextMin}m
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )
        )}

        {/* Compact Monthly API Quota Meter Footer */}
        {quota && (
          <div className="px-4 py-2.5 border-t border-slate-800/80 bg-slate-950/70">
            <div className="flex items-center justify-between text-[10px] mb-1">
              <span className="text-slate-400 font-medium">
                API Quota ({quota.monthKey})
              </span>
              <span className="font-mono text-slate-200 font-semibold">
                {quota.usedThisMonth} / {quota.monthlyLimit}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${quotaBarColor}`}
                style={{ width: `${quotaPct}%` }}
              />
            </div>
            <div className="mt-1 flex items-center justify-between text-[9px] text-slate-500">
              <span>{quota.cacheHits} cache hits saved</span>
              <span>
                {quota.cachedRoutesCount} routes • {quota.cachedStationsCount} stns
              </span>
            </div>
          </div>
        )}
      </aside>

      {/* Floating Unfold Pill when Sidebar is Folded */}
      {!open && (
        <button
          onClick={onToggle}
          title="Unfold sidebar"
          className="fixed top-4 left-4 z-30 flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#080d1a]/90 backdrop-blur-xl border border-slate-700/80 text-slate-100 hover:border-sky-400/70 hover:text-white shadow-[0_8px_32px_rgba(0,0,0,0.65)] transition-all"
        >
          <TrainFront className="w-4 h-4 text-sky-400" />
          <span className="text-xs font-semibold tracking-tight">Rail3D India</span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      )}
    </>
  );
};
