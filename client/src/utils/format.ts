export function formatDuration(totalMin: number): string {
  const mins = Math.max(0, Math.round(totalMin));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${m.toString().padStart(2, '0')}m`;
}

// Convert trip minute offset into a realistic clock time (assuming base departure e.g. 16:55)
export function formatClockFromOffset(offsetMin: number | null, baseHour = 16, baseMin = 55): string {
  if (offsetMin === null) return '--:--';
  const total = baseHour * 60 + baseMin + Math.round(offsetMin);
  const day = Math.floor(total / 1440);
  const mod = ((total % 1440) + 1440) % 1440;
  const hh = Math.floor(mod / 60)
    .toString()
    .padStart(2, '0');
  const mm = (mod % 60).toString().padStart(2, '0');
  return day > 0 ? `${hh}:${mm} +${day}` : `${hh}:${mm}`;
}

export function getTrainTypeBadgeClass(type: string): string {
  switch (type) {
    case 'Vande Bharat':
      return 'bg-amber-500/15 text-amber-300 border-amber-400/30';
    case 'Rajdhani':
      return 'bg-rose-500/15 text-rose-300 border-rose-400/30';
    case 'Shatabdi':
      return 'bg-yellow-500/15 text-yellow-300 border-yellow-400/30';
    case 'Superfast':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30';
    default:
      return 'bg-sky-500/15 text-sky-300 border-sky-400/30';
  }
}
