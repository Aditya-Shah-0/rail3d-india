// Zero-cost Mock Adapter (₹0 / $0 local development mode)
// Provides realistic routes & live telemetry including Doon Express, 1590x Assam trains,
// Kolkata metro stations, and rural village halts (Chabua, Margherita) for offline testing.

const MOCK_TRAINS = [
  {
    number: '13009',
    name: 'Doon Express',
    type: 'Express',
    runDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
    distanceKm: 1564,
    durationMin: 2040,
    stops: [
      { code: 'HWH', name: 'Howrah Jn', arr: null, dep: '20:25', dist: 0, day: 1, pf: '9', halt: 0 },
      { code: 'BWN', name: 'Barddhaman Jn', arr: '21:58', dep: '22:03', dist: 107, day: 1, pf: '2', halt: 5 },
      { code: 'ASN', name: 'Asansol Jn', arr: '23:32', dep: '23:37', dist: 200, day: 1, pf: '5', halt: 5 },
      { code: 'DHN', name: 'Dhanbad Jn', arr: '00:50', dep: '00:55', dist: 259, day: 2, pf: '3', halt: 5 },
      { code: 'GAYA', name: 'Gaya Jn', arr: '04:05', dep: '04:10', dist: 458, day: 2, pf: '2', halt: 5 },
      { code: 'DDU', name: 'Pt DD Upadhyaya Jn', arr: '07:20', dep: '07:30', dist: 664, day: 2, pf: '6', halt: 10 },
      { code: 'BSB', name: 'Varanasi Jn', arr: '08:25', dep: '08:35', dist: 681, day: 2, pf: '4', halt: 10 },
      { code: 'AYC', name: 'Ayodhya Cantt', arr: '12:55', dep: '13:00', dist: 878, day: 2, pf: '1', halt: 5 },
      { code: 'LKO', name: 'Lucknow NR', arr: '16:15', dep: '16:30', dist: 1012, day: 2, pf: '4', halt: 15 },
      { code: 'BE', name: 'Bareilly Jn', arr: '20:45', dep: '20:50', dist: 1247, day: 2, pf: '2', halt: 5 },
      { code: 'MB', name: 'Moradabad Jn', arr: '22:30', dep: '22:40', dist: 1338, day: 2, pf: '1', halt: 10 },
      { code: 'HW', name: 'Haridwar Jn', arr: '03:20', dep: '03:35', dist: 1510, day: 3, pf: '3', halt: 15 },
      { code: 'DDN', name: 'Dehradun', arr: '05:15', dep: null, dist: 1564, day: 3, pf: '2', halt: 0 },
    ],
  },
  {
    number: '15909',
    name: 'Avadh Assam Express',
    type: 'Express',
    runDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
    distanceKm: 3118,
    durationMin: 3960,
    stops: [
      { code: 'DBRG', name: 'Dibrugarh', arr: null, dep: '10:20', dist: 0, day: 1, pf: '1', halt: 0 },
      { code: 'CHB', name: 'Chabua', arr: '10:52', dep: '10:54', dist: 24, day: 1, pf: '1', halt: 2 },
      { code: 'NTSK', name: 'New Tinsukia Jn', arr: '11:25', dep: '11:35', dist: 48, day: 1, pf: '2', halt: 10 },
      { code: 'MXN', name: 'Mariani Jn', arr: '14:20', dep: '14:30', dist: 215, day: 1, pf: '1', halt: 10 },
      { code: 'DMV', name: 'Dimapur', arr: '16:40', dep: '16:45', dist: 312, day: 1, pf: '1', halt: 5 },
      { code: 'GHY', name: 'Guwahati', arr: '21:55', dep: '22:15', dist: 558, day: 1, pf: '4', halt: 20 },
      { code: 'NJP', name: 'New Jalpaiguri', arr: '05:35', dep: '05:45', dist: 965, day: 2, pf: '1', halt: 10 },
      { code: 'KIR', name: 'Katihar Jn', arr: '09:40', dep: '09:50', dist: 1168, day: 2, pf: '2', halt: 10 },
      { code: 'BJU', name: 'Barauni Jn', arr: '13:30', dep: '13:40', dist: 1347, day: 2, pf: '5', halt: 10 },
      { code: 'GKP', name: 'Gorakhpur Jn', arr: '22:50', dep: '23:05', dist: 1732, day: 2, pf: '2', halt: 15 },
      { code: 'LKO', name: 'Lucknow NR', arr: '04:45', dep: '05:00', dist: 2002, day: 3, pf: '1', halt: 15 },
      { code: 'NDLS', name: 'New Delhi', arr: '16:10', dep: '16:25', dist: 2498, day: 3, pf: '4', halt: 15 },
    ],
  },
  {
    number: '15903',
    name: 'Dibrugarh–Chandigarh Express',
    type: 'Express',
    runDays: ['mon', 'fri'],
    distanceKm: 2746,
    durationMin: 3180,
    stops: [
      { code: 'DBRG', name: 'Dibrugarh', arr: null, dep: '08:50', dist: 0, day: 1, pf: '2', halt: 0 },
      { code: 'NTSK', name: 'New Tinsukia Jn', arr: '09:45', dep: '09:55', dist: 48, day: 1, pf: '1', halt: 10 },
      { code: 'GHY', name: 'Guwahati', arr: '19:40', dep: '20:00', dist: 558, day: 1, pf: '2', halt: 20 },
      { code: 'NJP', name: 'New Jalpaiguri', arr: '03:50', dep: '04:00', dist: 965, day: 2, pf: '3', halt: 10 },
      { code: 'PNBE', name: 'Patna Jn', arr: '13:45', dep: '13:55', dist: 1445, day: 2, pf: '4', halt: 10 },
      { code: 'LKO', name: 'Lucknow NR', arr: '00:15', dep: '00:25', dist: 1945, day: 3, pf: '3', halt: 10 },
      { code: 'UMB', name: 'Ambala Cantt Jn', arr: '11:40', dep: '11:45', dist: 2701, day: 3, pf: '2', halt: 5 },
      { code: 'CDG', name: 'Chandigarh Jn', arr: '12:50', dep: null, dist: 2746, day: 3, pf: '1', halt: 0 },
    ],
  },
  {
    number: '15905',
    name: 'Kanyakumari Vivek Express',
    type: 'Superfast Express',
    runDays: ['tue', 'thu', 'sat'],
    distanceKm: 4189,
    durationMin: 4480,
    stops: [
      { code: 'DBRG', name: 'Dibrugarh', arr: null, dep: '19:25', dist: 0, day: 1, pf: '1', halt: 0 },
      { code: 'CHB', name: 'Chabua', arr: '19:50', dep: '19:52', dist: 24, day: 1, pf: '1', halt: 2 },
      { code: 'MRG', name: 'Margherita', arr: '20:48', dep: '20:50', dist: 72, day: 1, pf: '1', halt: 2 },
      { code: 'GHY', name: 'Guwahati', arr: '05:10', dep: '05:25', dist: 558, day: 2, pf: '1', halt: 15 },
      { code: 'NJP', name: 'New Jalpaiguri', arr: '12:55', dep: '13:05', dist: 965, day: 2, pf: '1', halt: 10 },
      { code: 'BBS', name: 'Bhubaneswar', arr: '04:15', dep: '04:20', dist: 1995, day: 3, pf: '4', halt: 5 },
      { code: 'VSKP', name: 'Visakhapatnam', arr: '10:50', dep: '11:10', dist: 2440, day: 3, pf: '1', halt: 20 },
      { code: 'BZA', name: 'Vijayawada Jn', arr: '16:40', dep: '16:50', dist: 2790, day: 3, pf: '6', halt: 10 },
      { code: 'CAPE', name: 'Kanyakumari', arr: '22:00', dep: null, dist: 4189, day: 4, pf: '1', halt: 0 },
    ],
  },
];

// Fallback coordinates for key stations if DB lookup ever misses
const FALLBACK_COORDS = {
  HWH: [88.341, 22.5841],
  SDAH: [88.3747, 22.5668],
  KOAA: [88.3852, 22.6012],
  BWN: [87.8686, 23.2496],
  ASN: [86.9749, 23.6914],
  DHN: [86.4304, 23.7908],
  GAYA: [84.9994, 24.8037],
  DDU: [83.1165, 25.2804],
  BSB: [82.9872, 25.3268],
  AYC: [82.138, 26.774],
  LKO: [80.9191, 26.8318],
  BE: [79.415, 28.348],
  MB: [78.774, 28.829],
  HW: [78.1552, 29.9478],
  DDN: [78.0332, 30.3142],
  DBRG: [94.9353, 27.4636],
  CHB: [95.1721, 27.4814],
  MRG: [95.6726, 27.2893],
  NTSK: [95.344, 27.498],
  MXN: [94.316, 26.652],
  DMV: [93.7266, 25.9102],
  GHY: [91.7519, 26.1826],
  NJP: [88.4426, 26.6852],
  KIR: [87.572, 25.542],
  BJU: [85.978, 25.471],
  GKP: [83.381, 26.759],
  PNBE: [85.1376, 25.6033],
  NDLS: [77.22, 28.6423],
  UMB: [76.8286, 30.3367],
  CDG: [76.8219, 30.7016],
  BBS: [85.8436, 20.2666],
  VSKP: [83.2896, 17.7215],
  BZA: [80.6199, 16.5186],
  CAPE: [77.5471, 8.0883],
};

export function mockSearchTrains(q) {
  const ql = String(q || '').toLowerCase();
  return MOCK_TRAINS.filter(
    (t) =>
      t.number.includes(ql) ||
      t.name.toLowerCase().includes(ql) ||
      t.stops.some((s) => s.code.toLowerCase().includes(ql) || s.name.toLowerCase().includes(ql))
  ).map((t) => ({
    number: t.number,
    name: t.name,
    type: t.type,
    fromCode: t.stops[0].code,
    fromName: t.stops[0].name,
    toCode: t.stops[t.stops.length - 1].code,
    toName: t.stops[t.stops.length - 1].name,
    runsOn: t.runDays.join(', '),
    totalDistanceKm: t.distanceKm,
    totalDurationMin: t.durationMin,
    source: 'mock',
  }));
}

export function mockGetTrain(number) {
  const t = MOCK_TRAINS.find((m) => m.number === String(number));
  if (!t) return null;
  const stops = t.stops.map((s, idx) => {
    const [lon, lat] = FALLBACK_COORDS[s.code] || [78.96, 20.59];
    return {
      code: s.code,
      name: s.name,
      city: s.name,
      state: '',
      lat,
      lon,
      arrivalTime: s.arr,
      departureTime: s.dep,
      haltMin: s.halt,
      day: s.day,
      distanceKm: s.dist,
      platform: s.pf,
      sequence: idx + 1,
      isHalt: true,
      tier: idx === 0 ? 'origin' : idx === t.stops.length - 1 ? 'destination' : s.halt >= 5 ? 'major' : 'minor',
    };
  });
  return {
    number: t.number,
    name: t.name,
    type: t.type,
    runDays: t.runDays,
    totalDistanceKm: t.distanceKm,
    totalDurationMin: t.durationMin,
    stops,
    trackCoordinates: stops.map((s) => [s.lon, s.lat]),
    source: 'mock',
  };
}

export function mockGetLive(number) {
  const t = MOCK_TRAINS.find((m) => m.number === String(number));
  if (!t) return null;
  // Deterministic realistic position moving softly based on current UTC clock
  const minuteOfDay = Math.floor(Date.now() / 60000) % 1440;
  const progress = Math.max(0.08, Math.min(0.92, ((minuteOfDay * 3 + Number(number)) % 100) / 100));
  const fIdx = progress * (t.stops.length - 1);
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(t.stops.length - 1, i0 + 1);
  const frac = fIdx - i0;
  const a = FALLBACK_COORDS[t.stops[i0].code] || [78.96, 20.59];
  const b = FALLBACK_COORDS[t.stops[i1].code] || a;
  const lon = a[0] + (b[0] - a[0]) * frac;
  const lat = a[1] + (b[1] - a[1]) * frac;
  return {
    trainNumber: t.number,
    trainName: t.name,
    lat,
    lon,
    progress,
    speedKmh: 78,
    delayMin: (Number(number) % 12),
    status: 'On Time',
    isLive: true,
    currentStationCode: t.stops[i0].code,
    currentStationName: t.stops[i0].name,
    previousHaltCode: t.stops[i0].code,
    nextStationCode: t.stops[i1].code,
    nextStationName: t.stops[i1].name,
    distanceCoveredKm: Math.round(progress * t.distanceKm),
    totalDistanceKm: t.distanceKm,
    source: 'mock',
    updatedAt: new Date().toISOString(),
  };
}
