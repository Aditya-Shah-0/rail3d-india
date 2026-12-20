import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Database, RefreshCw, ShieldCheck, X } from 'lucide-react';

interface AdminMetrics {
  mongo: { connected: boolean; dbName: string | null };
  provider: {
    mode: string;
    railRadarConfigured: boolean;
    rateLimit: { allowed: boolean; usedLastMinute: number; maxPerMinute: number };
    budgetAvailable: boolean;
  };
  quota: { usedThisMonth: number; monthlyLimit: number; cacheHits: number };
  dbCounts: {
    stations: number;
    tiers: { 1: number; 2: number; 3: number };
    trains: number;
    trainStops: number;
    trackSegments: number;
  };
  todayMetrics: {
    dateKey: string;
    cacheHits: number;
    apiCallsMade: number;
    apiCallsSaved: number;
    newlyDiscoveredStations: number;
    mockCalls: number;
    hitRatioPct: number;
  };
  liveTtlSec: number;
}

interface AdminMetricsOverlayProps {
  sidebarOpen?: boolean;
}

export const AdminMetricsOverlay: React.FC<AdminMetricsOverlayProps> = ({ sidebarOpen = false }) => {
  const [open, setOpen] = useState(false);
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [loading, setLoading] = useState(false);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/metrics');
      if (res.ok) setMetrics(await res.json());
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) loadMetrics();
  }, [open, loadMetrics]);

  return (
    <div
      className={`fixed bottom-4 z-30 transition-all duration-300 ${
        sidebarOpen ? 'left-[372px] max-md:left-4' : 'left-4'
      }`}
    >
      {!open ? (
        <button
          onClick={() => setOpen(true)}
          title="Open DB & Cache Enrichment Metrics"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#080d1a]/88 hover:bg-slate-800/95 backdrop-blur-xl border border-slate-700/80 hover:border-emerald-400/50 text-[10px] font-mono text-slate-300 shadow-lg transition-all"
        >
          <Database className="w-3 h-3 text-emerald-400" />
          <span>Metrics</span>
        </button>
      ) : (
        <div className="w-[276px] rounded-2xl bg-[#070c18]/95 backdrop-blur-xl border border-slate-700/85 shadow-[0_12px_40px_rgba(0,0,0,0.8)] p-3.5 text-slate-100">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>RailRadar Cache &amp; DB Debug</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={loadMetrics}
                disabled={loading}
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                onClick={() => setOpen(false)}
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {!metrics ? (
            <div className="text-[11px] text-slate-400 py-4 text-center">Loading metrics…</div>
          ) : (
            <div className="space-y-2.5 text-[10.5px]">
              {/* Provider + DB status */}
              <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-slate-900/75 border border-slate-800">
                <span className="flex items-center gap-1.5 text-slate-300">
                  <ShieldCheck
                    className={`w-3.5 h-3.5 ${
                      metrics.mongo.connected ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  />
                  {metrics.mongo.connected ? metrics.mongo.dbName : 'DB Offline'}
                </span>
                <span className="font-mono uppercase text-[9.5px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-400/30">
                  {metrics.provider.mode}
                </span>
              </div>

              {/* Station Tier Breakdown */}
              <div className="p-2 rounded-lg bg-slate-900/55 border border-slate-800/80">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-slate-400 font-medium">Stations in DB</span>
                  <span className="font-mono font-bold text-white">
                    {metrics.dbCounts.stations.toLocaleString()}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center font-mono">
                  <div className="rounded bg-slate-950/80 py-1 border border-slate-800">
                    <div className="text-[8.5px] text-sky-300">T1 Hubs</div>
                    <div className="font-bold text-white">{metrics.dbCounts.tiers[1]}</div>
                  </div>
                  <div className="rounded bg-slate-950/80 py-1 border border-slate-800">
                    <div className="text-[8.5px] text-indigo-300">T2 City</div>
                    <div className="font-bold text-white">{metrics.dbCounts.tiers[2]}</div>
                  </div>
                  <div className="rounded bg-slate-950/80 py-1 border border-slate-800">
                    <div className="text-[8.5px] text-slate-400">T3 Local</div>
                    <div className="font-bold text-white">{metrics.dbCounts.tiers[3]}</div>
                  </div>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[9px] text-slate-500 font-mono">
                  <span>{metrics.dbCounts.trains} trains</span>
                  <span>{metrics.dbCounts.trainStops} stops</span>
                  <span>{metrics.dbCounts.trackSegments} tracks</span>
                </div>
              </div>

              {/* Cache Efficiency & Cost Savings */}
              <div className="p-2 rounded-lg bg-slate-900/55 border border-slate-800/80 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Cache Hit Ratio</span>
                  <span className="font-mono font-bold text-emerald-300">
                    {metrics.todayMetrics.hitRatioPct}%
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Paid Calls Avoided</span>
                  <span className="font-mono text-emerald-300">
                    {metrics.todayMetrics.apiCallsSaved + metrics.quota.cacheHits}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">API Quota (Month)</span>
                  <span className="font-mono text-slate-200">
                    {metrics.quota.usedThisMonth} / {metrics.quota.monthlyLimit}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">New Stations Today</span>
                  <span className="font-mono text-amber-300">
                    +{metrics.todayMetrics.newlyDiscoveredStations}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Live Status TTL</span>
                  <span className="font-mono text-slate-300">{metrics.liveTtlSec}s</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Rate Limit (1m)</span>
                  <span className="font-mono text-slate-300">
                    {metrics.provider.rateLimit.usedLastMinute} / {metrics.provider.rateLimit.maxPerMinute}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
