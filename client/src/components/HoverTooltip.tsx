import React from 'react';
import { Gauge, MapPin, Radio, TrainFront } from 'lucide-react';
import type { HoverPayload } from '../types';

interface HoverTooltipProps {
  hover: HoverPayload | null;
}

export const HoverTooltip: React.FC<HoverTooltipProps> = ({ hover }) => {
  if (!hover) return null;

  // Position cleanly above the cursor, clamped inside viewport edges
  const width = hover.kind === 'train' ? 248 : 200;
  const rawLeft = hover.x - width / 2;
  const clampedLeft = Math.max(12, Math.min(window.innerWidth - width - 12, rawLeft));
  const clampedTop = Math.max(14, hover.y - 14);

  return (
    <div
      className="fixed z-50 pointer-events-none transition-opacity duration-75"
      style={{
        left: clampedLeft,
        top: clampedTop,
        width,
        transform: 'translateY(-100%)',
      }}
    >
      {hover.kind === 'train' ? (
        <div className="rounded-xl bg-[#070c18]/95 backdrop-blur-xl border border-slate-700/90 shadow-[0_12px_36px_rgba(0,0,0,0.8)] p-3 text-slate-100">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <TrainFront
                className="w-3.5 h-3.5 shrink-0"
                style={{
                  color: hover.train.source === 'railradar' ? '#22d3ee' : '#f97316',
                }}
              />
              <span className="font-mono text-xs font-bold text-white">
                {hover.train.number}
              </span>
            </div>
            <span
              className={`text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full border flex items-center gap-1 ${
                hover.train.source === 'railradar'
                  ? 'bg-cyan-500/15 text-cyan-300 border-cyan-400/40'
                  : 'bg-orange-500/15 text-orange-300 border-orange-400/40'
              }`}
            >
              {hover.train.source === 'railradar' && <Radio className="w-2.5 h-2.5 animate-pulse" />}
              {hover.train.source === 'railradar' ? 'Live' : 'Active'}
            </span>
          </div>

          <div className="text-[11px] font-medium text-slate-200 mt-1 truncate">
            {hover.train.name}
          </div>

          <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-slate-300">
            <span className="text-emerald-300 font-semibold">{hover.train.fromCode}</span>
            <div className="flex-1 mx-2 border-t border-dashed border-slate-700" />
            <span className="text-rose-300 font-semibold">{hover.train.toCode}</span>
          </div>

          <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400">
            <span className="flex items-center gap-1 truncate max-w-[130px]">
              <MapPin className="w-3 h-3 text-sky-400 shrink-0" />
              <span className="truncate text-slate-200">{hover.train.currentState}</span>
            </span>
            <span className="flex items-center gap-1 font-mono text-slate-200 shrink-0">
              <Gauge className="w-3 h-3 text-orange-400" />
              {hover.train.speedKmh} km/h
            </span>
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[9px] text-slate-500">
            <span>
              {hover.train.departure} → {hover.train.arrival}
            </span>
            <span className="text-sky-400 font-medium">Click to track →</span>
          </div>
        </div>
      ) : (
        <div className="rounded-lg bg-[#070c18]/94 backdrop-blur-xl border border-slate-700/80 shadow-[0_8px_24px_rgba(0,0,0,0.75)] px-2.5 py-2 text-slate-100">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-bold text-sky-300">{hover.code}</span>
            <span className="text-[8.5px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
              {hover.tier === 1
                ? 'Mega Hub'
                : hover.tier === 2
                ? 'Major Jn'
                : hover.tier === 3
                ? 'Medium Stn'
                : 'Small Halt'}
            </span>
          </div>
          <div className="text-[11px] font-medium text-white mt-0.5 truncate">{hover.name}</div>
          {hover.state && <div className="text-[10px] text-slate-400">{hover.state}</div>}
        </div>
      )}
    </div>
  );
};
