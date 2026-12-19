export interface Station {
  name: string
  /** Kannada name, as on the in-train and platform boards */
  kn: string
  /** Where the front of the train should stop, in metres along the line */
  x: number
  note?: string
  /** The note in Kannada, for the announcements */
  knNote?: string
  /** Platforms at the station (default 2: one each way). Ours is always platform 1. */
  platforms?: number
  /** Station box below the street, reached through a tunnel */
  underground?: boolean
}

/** Line speed, km/h */
export const LINE_MAX = 80

export interface LimitZone {
  from: number
  to: number
  kmh: number
}

/** Out of service: no stops, no points, and the line speed is lifted to this (km/h) */
export const OOS_MAX = 150

/** Running direction: 1 = up, towards the line's last station; -1 = down, back to the first */
export type Dir = 1 | -1
/** The station a trip in this direction ends at, and the one it starts from */
export const terminusOf = (dir: Dir) => (dir > 0 ? LAST : 0)
export const originOf = (dir: Dir) => (dir > 0 ? 0 : LAST)

// Train: 6 coaches (137 m)
export const CARS = 6
export const CAR_LEN = 22
export const CAR_GAP = 1
export const TRAIN_LEN = CARS * CAR_LEN + (CARS - 1) * CAR_GAP
export const DOOR_OFFSETS = [3.2, 8.6, 13.6, 18.6] // door centres, metres from a car's rear end

/** Platform extent relative to a station's stop mark */
export const PLATFORM_FROM = -140 // 150 m platforms: room for all 6 coaches
export const PLATFORM_TO = 10

/** How far (m) the train front may be from the stop mark and still open doors */
export const ALIGN_TOLERANCE = 8

/**
 * Where the front of the train stops at station i. Trains running down use the other track and
 * stop at the far end of its platform, so the whole train is still alongside it.
 */
export function stopMark(i: number, dir: Dir): number {
  return dir > 0 ? STATIONS[i].x : STATIONS[i].x + PLATFORM_FROM + PLATFORM_TO
}

/** Door centres along the line for a train whose front is at frontX, running in dir */
export function doorPositions(frontX: number, dir: Dir = 1): number[] {
  const out: number[] = []
  for (let k = 0; k < CARS; k++) {
    const rear = frontX - dir * (k * (CAR_LEN + CAR_GAP) + CAR_LEN)
    for (const o of DOOR_OFFSETS) out.push(rear + dir * o)
  }
  return out
}

/** Scheduled running time (s) between two stations */
export function runTime(from: number, to: number): number {
  return Math.round(Math.abs(STATIONS[to].x - STATIONS[from].x) / 13 + 10)
}

export interface Curve {
  from: number
  to: number
  /** Total change of heading over the curve; positive turns left, negative right */
  deg: number
}

// ---------------------------------------------------------------- the lines

export type LineId = 'purple' | 'green' | 'yellow' | 'pink' | 'blue' | 'orange' | 'red' | 'grey' | 'black'

/** A train depot beside the line: stabling sidings and a maintenance shed, joined to the line by a ramp */
export interface Depot {
  name: string
  kn: string
  /** The station it lies next to */
  near: string
}

/** Where a depot sits along the line (m): ramp off the main line, then the yard */
export interface DepotSite extends Depot {
  /** The ramp leaves the main line here, beside the viaduct */
  ramp: number
  /** The yard runs from `from` to `to`; the ramp comes down to whichever end is nearer it */
  from: number
  to: number
}

/** Yard length and ramp length along the line (m) */
export const DEPOT_LEN = 420
export const DEPOT_RAMP = 320

export interface Line {
  id: LineId
  name: string
  kn: string
  /** Line colour (route maps, boards, the cab-end emblem) */
  accent: string
  /** Colour of the bands along the trains */
  livery: string
  /** Light tint for the passenger display's station board */
  soft: string
  /** Text colour that reads on the accent */
  ink: string
  stations: Station[]
  limits: LimitZone[]
  /** Signals that may hold the train at red for a while, running up and running down */
  signalsUp: number[]
  signalsDown: number[]
  /** Bends in the line, kept clear of the platforms */
  curves: Curve[]
  /** Train depots along the line (see DEPOTS) */
  depots: Depot[]
}

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** [English name, Kannada name, 1 if underground] */
type Stop = [string, string, 1?]

/**
 * Stations spread over a line of the given length (m), the gaps varied a little so it doesn't run
 * like clockwork. Used where only the line's total length is known, not each station's position.
 */
function stops(list: Stop[], total: number, seed: number): Station[] {
  const rnd = rng(seed)
  const w = list.slice(1).map(() => 0.7 + rnd() * 0.6)
  const sum = w.reduce((a, b) => a + b, 0)
  let x = 0
  return list.map(([name, kn, u], i) => {
    if (i) x += Math.round(((w[i - 1] / sum) * total) / 10) * 10
    return { name, kn, x, ...(u ? { underground: true } : {}) }
  })
}

/**
 * Bends, speed restrictions and signals for a line that hasn't been traced by hand: a bend in most
 * gaps between stations (never along a platform), the sharper ones with a speed limit.
 * Gaps that start before `from` are left alone (already traced).
 */
function autoRoute(st: Station[], seed: number, from = -Infinity) {
  const rnd = rng(seed)
  const curves: Curve[] = []
  const limits: LimitZone[] = []
  const up: number[] = []
  const down: number[] = []
  for (let i = 0; i + 1 < st.length; i++) {
    const a = st[i].x + PLATFORM_TO + 60
    const b = st[i + 1].x + PLATFORM_FROM - 60
    if (a < from) continue
    const room = b - a
    if (room > 300 && rnd() < 0.7) {
      const L = Math.round(Math.min(550, room * 0.6))
      const c0 = Math.round(a + (room - L) * rnd())
      const deg = Math.round((4 + rnd() * 22) * (rnd() < 0.5 ? -1 : 1))
      curves.push({ from: c0, to: c0 + L, deg })
      if (Math.abs(deg) >= 18) limits.push({ from: c0, to: c0 + L, kmh: Math.abs(deg) >= 22 ? 50 : 65 })
    }
    if (room > 200) {
      const mid = Math.round((a + b) / 2)
      if (i % 3 === 1) up.push(mid)
      if (i % 3 === 2) down.push(mid)
    }
  }
  return { curves, limits, signalsUp: up, signalsDown: down.reverse() }
}

/** A line traced automatically: stations spread over its length, bends and signals generated */
function line(id: LineId, name: string, kn: string, colours: Pick<Line, 'accent' | 'livery' | 'soft' | 'ink'>, list: Stop[], total: number, seed: number): Line {
  const stations = stops(list, total, seed)
  return { id, name, kn, ...colours, stations, ...autoRoute(stations, seed + 1), depots: [] }
}

// Station lists follow the Bengaluru Urban Rail map; which stations are underground follows the
// line articles on Wikipedia (Purple: Cubbon Park to City Railway Station; Green: Majestic to
// K.R. Market; Pink: Dairy Circle to Nagawara; Red: Mekhri Circle to Koramangala 2nd Block; Blue:
// the airport terminals). Yellow, Orange and Grey are elevated throughout.
const U = 1 as const

// Pink Line north of S.G. Palya: underground from Dairy Circle to Nagawara (21.25 km in all)
const PINK_NORTH: Station[] = (
  [
    ['Dairy Circle', 'ಡೈರಿ ವೃತ್ತ', 7500],
    ['Lakkasandra', 'ಲಕ್ಕಸಂದ್ರ', 8700],
    ['Langford Town', 'ಲ್ಯಾಂಗ್‌ಫೋರ್ಡ್ ಟೌನ್', 11150],
    ['National Military School', 'ರಾಷ್ಟ್ರೀಯ ಮಿಲಿಟರಿ ಶಾಲೆ', 12050],
    ['MG Road', 'ಮಹಾತ್ಮ ಗಾಂಧಿ ರಸ್ತೆ', 12950],
    ['Shivajinagar', 'ಶಿವಾಜಿನಗರ', 13910],
    ['Cantonment', 'ಕಂಟೋನ್ಮೆಂಟ್', 14960],
    ['Pottery Town', 'ಪಾಟರಿ ಟೌನ್', 15860],
    ['Tannery Road', 'ಟ್ಯಾನರಿ ರಸ್ತೆ', 16790],
    ['Venkateshpura', 'ವೆಂಕಟೇಶಪುರ', 18290],
    ['Kadugundanahalli', 'ಕಾಡುಗುಂಡನಹಳ್ಳಿ', 19890],
    ['Nagawara', 'ನಾಗವಾರ', 21380],
  ] as const
).map(([name, kn, x]) => ({ name, kn, x, underground: true }))

const PINK_STATIONS: Station[] = [
  { name: 'Kalena Agrahara', kn: 'ಕಾಳೇನ ಅಗ್ರಹಾರ', x: 0, platforms: 3 }, // terminus: side platform + island
  { name: 'Hulimaavu', kn: 'ಹುಳಿಮಾವು', x: 1000 },
  { name: 'Bilekahalli - I.I.M.B', kn: 'ಬಿಳೇಕಹಳ್ಳಿ - ಐಐಎಂಬಿ', x: 2600 },
  { name: 'N.S.Palya - J.P.Nagar 4th Phase', kn: 'ಎನ್.ಎಸ್.ಪಾಳ್ಯ - ಜೆ.ಪಿ.ನಗರ 4ನೇ ಹಂತ', x: 4050 },
  { name: 'Jayadeva Hospital', kn: 'ಜಯದೇವ ಆಸ್ಪತ್ರೆ', x: 4770 },
  { name: 'S.G.Palya (Suddagunte Palya)', kn: 'ಸುದ್ದಗುಂಟೆ ಪಾಳ್ಯ', x: 6070 },
  ...PINK_NORTH,
]
const PINK_NORTH_ROUTE = autoRoute(PINK_STATIONS, 404, 6100)

export const LINES: Record<LineId, Line> = {
  // Purple Line, Whitefield (Kadugodi) → Challaghatta: 37 stations, 43.5 km
  purple: line(
    'purple',
    'Purple Line',
    'ನೇರಳೆ ಮಾರ್ಗ',
    { accent: '#8b3fa3', livery: '#8b3fa3', soft: '#d9b6e6', ink: '#ffffff' },
    [
      ['Whitefield (Kadugodi)', 'ವೈಟ್‌ಫೀಲ್ಡ್ (ಕಾಡುಗೋಡಿ)'],
      ['Hope Farm Channasandra', 'ಹೋಪ್ ಫಾರ್ಮ್ ಚನ್ನಸಂದ್ರ'],
      ['Kadugodi Tree Park', 'ಕಾಡುಗೋಡಿ ಟ್ರೀ ಪಾರ್ಕ್'],
      ['Pattandur Agrahara', 'ಪಟ್ಟಂದೂರು ಅಗ್ರಹಾರ'],
      ['Sri Sathya Sai Hospital', 'ಶ್ರೀ ಸತ್ಯ ಸಾಯಿ ಆಸ್ಪತ್ರೆ'],
      ['Nallurhalli', 'ನಲ್ಲೂರಹಳ್ಳಿ'],
      ['Kundalahalli', 'ಕುಂದಲಹಳ್ಳಿ'],
      ['Seetharampalya', 'ಸೀತಾರಾಮಪಾಳ್ಯ'],
      ['Hoodi', 'ಹೂಡಿ'],
      ['Garudacharpalya', 'ಗರುಡಾಚಾರಪಾಳ್ಯ'],
      ['Singayyanapalya', 'ಸಿಂಗಯ್ಯನಪಾಳ್ಯ'],
      ['KR Pura', 'ಕೆ.ಆರ್.ಪುರ'],
      ['Benniganahalli', 'ಬೆನ್ನಿಗಾನಹಳ್ಳಿ'],
      ['Baiyappanahalli', 'ಬೈಯಪ್ಪನಹಳ್ಳಿ'],
      ['Swami Vivekananda Road', 'ಸ್ವಾಮಿ ವಿವೇಕಾನಂದ ರಸ್ತೆ'],
      ['Indiranagar', 'ಇಂದಿರಾನಗರ'],
      ['Halasuru', 'ಹಲಸೂರು'],
      ['Trinity', 'ಟ್ರಿನಿಟಿ'],
      ['MG Road', 'ಮಹಾತ್ಮ ಗಾಂಧಿ ರಸ್ತೆ'],
      ['Cubbon Park', 'ಕಬ್ಬನ್ ಉದ್ಯಾನವನ', U],
      ['Vidhana Soudha', 'ವಿಧಾನ ಸೌಧ', U],
      ['Central College', 'ಸೆಂಟ್ರಲ್ ಕಾಲೇಜು', U],
      ['Majestic', 'ಮೆಜೆಸ್ಟಿಕ್', U],
      ['City Railway Station', 'ನಗರ ರೈಲು ನಿಲ್ದಾಣ', U],
      ['Magadi Road', 'ಮಾಗಡಿ ರಸ್ತೆ'],
      ['Hosahalli', 'ಹೊಸಹಳ್ಳಿ'],
      ['Vijayanagar', 'ವಿಜಯನಗರ'],
      ['Attiguppe', 'ಅತ್ತಿಗುಪ್ಪೆ'],
      ['Deepanjali Nagar', 'ದೀಪಾಂಜಲಿ ನಗರ'],
      ['Mysuru Road', 'ಮೈಸೂರು ರಸ್ತೆ'],
      ['Pantharapalya - Nayandahalli', 'ಪಂತರಪಾಳ್ಯ - ನಾಯಂಡಹಳ್ಳಿ'],
      ['Rajarajeshwari Nagar', 'ರಾಜರಾಜೇಶ್ವರಿ ನಗರ'],
      ['Jnanabharathi', 'ಜ್ಞಾನಭಾರತಿ'],
      ['Pattanagere', 'ಪಟ್ಟಣಗೆರೆ'],
      ['Kengeri Bus Terminal', 'ಕೆಂಗೇರಿ ಬಸ್ ನಿಲ್ದಾಣ'],
      ['Kengeri', 'ಕೆಂಗೇರಿ'],
      ['Challaghatta', 'ಚಲ್ಲಘಟ್ಟ'],
    ],
    43500,
    101,
  ),

  // Green Line, Madavara → Silk Institute: 32 stations, 33.5 km
  green: line(
    'green',
    'Green Line',
    'ಹಸಿರು ಮಾರ್ಗ',
    { accent: '#2f9e4b', livery: '#3aae55', soft: '#a9dfb5', ink: '#ffffff' },
    [
      ['Madavara', 'ಮಾದಾವರ'],
      ['Chikkabidarakallu', 'ಚಿಕ್ಕಬಿದರಕಲ್ಲು'],
      ['Manjunath Nagar', 'ಮಂಜುನಾಥನಗರ'],
      ['Nagasandra', 'ನಾಗಸಂದ್ರ'],
      ['Dasarahalli', 'ದಾಸರಹಳ್ಳಿ'],
      ['Jalahalli', 'ಜಾಲಹಳ್ಳಿ'],
      ['Peenya Industry', 'ಪೀಣ್ಯ ಇಂಡಸ್ಟ್ರಿ'],
      ['Peenya', 'ಪೀಣ್ಯ'],
      ['Goraguntepalya', 'ಗೊರಗುಂಟೆಪಾಳ್ಯ'],
      ['Yeshwanthpur', 'ಯಶವಂತಪುರ'],
      ['Sandal Soap Factory', 'ಸ್ಯಾಂಡಲ್ ಸೋಪ್ ಫ್ಯಾಕ್ಟರಿ'],
      ['Mahalakshmi', 'ಮಹಾಲಕ್ಷ್ಮಿ'],
      ['Rajajinagar', 'ರಾಜಾಜಿನಗರ'],
      ['Kuvempu Road', 'ಕುವೆಂಪು ರಸ್ತೆ'],
      ['Srirampura', 'ಶ್ರೀರಾಮಪುರ'],
      ['Sampige Road', 'ಸಂಪಿಗೆ ರಸ್ತೆ'],
      ['Majestic', 'ಮೆಜೆಸ್ಟಿಕ್', U],
      ['Chickpete', 'ಚಿಕ್ಕಪೇಟೆ', U],
      ['KR Market', 'ಕೃಷ್ಣರಾಜೇಂದ್ರ ಮಾರುಕಟ್ಟೆ', U],
      ['National College', 'ನ್ಯಾಷನಲ್ ಕಾಲೇಜು'],
      ['Lalbagh', 'ಲಾಲ್‌ಬಾಗ್'],
      ['South End Circle', 'ಸೌತ್ ಎಂಡ್ ವೃತ್ತ'],
      ['Jayanagar', 'ಜಯನಗರ'],
      ['R.V. Road', 'ಆರ್.ವಿ. ರಸ್ತೆ'],
      ['Banashankari', 'ಬನಶಂಕರಿ'],
      ['JP Nagar', 'ಜೆ.ಪಿ.ನಗರ'],
      ['Yelachenahalli', 'ಯಲಚೇನಹಳ್ಳಿ'],
      ['Konanakunte Cross', 'ಕೋಣನಕುಂಟೆ ಕ್ರಾಸ್'],
      ['Doddakallasandra', 'ದೊಡ್ಡಕಲ್ಲಸಂದ್ರ'],
      ['Vajarahalli', 'ವಜ್ರಹಳ್ಳಿ'],
      ['Thalaghattapura', 'ತಲಘಟ್ಟಪುರ'],
      ['Silk Institute', 'ರೇಷ್ಮೆ ಸಂಸ್ಥೆ'],
    ],
    33500,
    202,
  ),

  // Yellow Line (elevated), R.V. Road → Bommasandra: 16 stations, about 19 km. Spacing and bends
  // follow the line map: west to east past Jayadeva to Silk Board, then south-east down
  // Hosur Road through Electronic City.
  yellow: {
    id: 'yellow',
    name: 'Yellow Line',
    kn: 'ಹಳದಿ ಮಾರ್ಗ',
    accent: '#e0a800',
    livery: '#f2c40c',
    soft: '#ffe27a',
    ink: '#2a2000',
    stations: [
      { name: 'R.V. Road', kn: 'ಆರ್.ವಿ. ರಸ್ತೆ', x: 0 },
      { name: 'Ragigudda', kn: 'ರಾಗಿಗುಡ್ಡ', x: 1160 },
      { name: 'Jayadeva Hospital', kn: 'ಜಯದೇವ ಆಸ್ಪತ್ರೆ', x: 2500 },
      { name: 'BTM Layout', kn: 'ಬಿಟಿಎಂ ಲೇಔಟ್', x: 3580 },
      { name: 'Central Silk Board', kn: 'ಕೇಂದ್ರ ರೇಷ್ಮೆ ಮಂಡಳಿ', x: 4920 },
      { name: 'Bommanahalli', kn: 'ಬೊಮ್ಮನಹಳ್ಳಿ', x: 5890 },
      { name: 'Hongasandra', kn: 'ಹೊಂಗಸಂದ್ರ', x: 7160 },
      { name: 'Kudlu Gate', kn: 'ಕೂಡ್ಲು ಗೇಟ್', x: 8820 },
      { name: 'Singasandra', kn: 'ಸಿಂಗಸಂದ್ರ', x: 10100 },
      { name: 'Hosa Road', kn: 'ಹೊಸ ರಸ್ತೆ', x: 11560 },
      { name: 'Beratena Agrahara', kn: 'ಬೆರಟೇನ ಅಗ್ರಹಾರ', x: 12670 },
      { name: 'Electronic City', kn: 'ಎಲೆಕ್ಟ್ರಾನಿಕ್ ಸಿಟಿ', x: 13260 },
      { name: 'Konappana Agrahara', kn: 'ಕೋನಪ್ಪನ ಅಗ್ರಹಾರ', x: 13860 },
      { name: 'Huskur Road', kn: 'ಹುಸ್ಕೂರು ರಸ್ತೆ', x: 16440 },
      { name: 'Hebbagodi', kn: 'ಹೆಬ್ಬಗೋಡಿ', x: 17760 },
      { name: 'Bommasandra', kn: 'ಬೊಮ್ಮಸಂದ್ರ', x: 19150 },
    ],
    limits: [
      { from: 300, to: 900, kmh: 50 }, // swinging east towards Ragigudda
      { from: 5050, to: 5600, kmh: 45 }, // the sharp turn south at Silk Board
      { from: 16600, to: 17300, kmh: 65 }, // bend past Huskur Road
    ],
    signalsUp: [2000, 8000, 12000, 15000, 18300],
    signalsDown: [17000, 14800, 10800, 6500, 3000],
    depots: [],
    curves: [
      { from: 300, to: 900, deg: 28 },
      { from: 5050, to: 5600, deg: -45 },
      { from: 6100, to: 6900, deg: -13 },
      { from: 16600, to: 17300, deg: -15 },
      { from: 18000, to: 18600, deg: 10 },
    ],
  },

  // Pink Line, Kalena Agrahara → Nagawara: elevated up Bannerghatta Road to S.G. Palya (traced
  // from the map of the stretch), then underground from Dairy Circle to Nagawara.
  pink: {
    id: 'pink',
    name: 'Pink Line',
    kn: 'ಗುಲಾಬಿ ಮಾರ್ಗ',
    accent: '#e5428c',
    livery: '#e2728f',
    soft: '#f2a7c8',
    ink: '#ffffff',
    stations: PINK_STATIONS,
    limits: [
      { from: 1500, to: 1900, kmh: 65 }, // curve past Hulimaavu
      { from: 4300, to: 4600, kmh: 50 }, // over the Jayadeva interchange structure
      { from: 5750, to: 5960, kmh: 40 }, // crossover approaching S.G. Palya
      ...PINK_NORTH_ROUTE.limits,
    ],
    signalsUp: [2150, 4500, 5600, ...PINK_NORTH_ROUTE.signalsUp],
    signalsDown: [...PINK_NORTH_ROUTE.signalsDown, 5000, 3300, 1600],
    // traced from the map (Bannerghatta Road)
    curves: [
      { from: 250, to: 650, deg: 9 },
      { from: 1500, to: 1900, deg: -14 },
      { from: 2900, to: 3400, deg: 8 },
      { from: 4300, to: 4600, deg: 12 },
      { from: 5150, to: 5650, deg: -10 },
      ...PINK_NORTH_ROUTE.curves,
    ],
    depots: [],
  },

  // Blue Line (elevated), Central Silk Board → KIAL Terminals: 29 stations, 58 km; the airport
  // terminal station is underground.
  blue: line(
    'blue',
    'Blue Line',
    'ನೀಲಿ ಮಾರ್ಗ',
    { accent: '#1f9ad6', livery: '#2aa6e0', soft: '#a8daf2', ink: '#ffffff' },
    [
      ['Central Silk Board', 'ಕೇಂದ್ರ ರೇಷ್ಮೆ ಮಂಡಳಿ'],
      ['HSR Layout', 'ಎಚ್‌ಎಸ್‌ಆರ್ ಲೇಔಟ್'],
      ['Agara', 'ಅಗರ'],
      ['Ibblur', 'ಇಬ್ಬಲೂರು'],
      ['Bellandur', 'ಬೆಳ್ಳಂದೂರು'],
      ['Kadubeesanahalli', 'ಕಾಡುಬೀಸನಹಳ್ಳಿ'],
      ['Kodibeesanahalli', 'ಕೋಡಿಬೀಸನಹಳ್ಳಿ'],
      ['Marathahalli', 'ಮಾರತಹಳ್ಳಿ'],
      ['ISRO', 'ಇಸ್ರೋ'],
      ['Doddanekundi', 'ದೊಡ್ಡನೆಕ್ಕುಂದಿ'],
      ['DRDO Sports Complex', 'ಡಿಆರ್‌ಡಿಒ ಕ್ರೀಡಾ ಸಂಕೀರ್ಣ'],
      ['Saraswathi Nagar', 'ಸರಸ್ವತಿ ನಗರ'],
      ['KR Pura', 'ಕೆ.ಆರ್.ಪುರ'],
      ['Kasturi Nagar', 'ಕಸ್ತೂರಿ ನಗರ'],
      ['Horamavu', 'ಹೊರಮಾವು'],
      ['HRBR Layout', 'ಎಚ್‌ಆರ್‌ಬಿಆರ್ ಲೇಔಟ್'],
      ['Kalyan Nagar', 'ಕಲ್ಯಾಣ ನಗರ'],
      ['HBR Layout', 'ಎಚ್‌ಬಿಆರ್ ಲೇಔಟ್'],
      ['Nagawara', 'ನಾಗವಾರ'],
      ['Veerannapalya', 'ವೀರಣ್ಣಪಾಳ್ಯ'],
      ['Kempapura', 'ಕೆಂಪಾಪುರ'],
      ['Hebbal', 'ಹೆಬ್ಬಾಳ'],
      ['Kodigehalli', 'ಕೊಡಿಗೇಹಳ್ಳಿ'],
      ['Jakkur Cross', 'ಜಕ್ಕೂರು ಕ್ರಾಸ್'],
      ['Yelahanka', 'ಯಲಹಂಕ'],
      ['Bagalur Cross', 'ಬಾಗಲೂರು ಕ್ರಾಸ್'],
      ['Doddajala', 'ದೊಡ್ಡಜಾಲ'],
      ['Airport City', 'ಏರ್‌ಪೋರ್ಟ್ ಸಿಟಿ'],
      ['KIAL Terminals', 'ಕೆಐಎಎಲ್ ಟರ್ಮಿನಲ್‌ಗಳು', U],
    ],
    58000,
    505,
  ),

  // Orange Line (elevated, Phase 3), Kempapura → J.P. Nagar 4th Phase round the Outer Ring
  // Road: 22 stations, 32 km
  orange: line(
    'orange',
    'Orange Line',
    'ಕಿತ್ತಳೆ ಮಾರ್ಗ',
    { accent: '#f08a1c', livery: '#f39a35', soft: '#fbcf9c', ink: '#2a1600' },
    [
      ['Kempapura', 'ಕೆಂಪಾಪುರ'],
      ['Hebbal', 'ಹೆಬ್ಬಾಳ'],
      ['Nagashettyhalli', 'ನಾಗಶೆಟ್ಟಿಹಳ್ಳಿ'],
      ['BEL Circle', 'ಬಿಇಎಲ್ ವೃತ್ತ'],
      ['Muthyala Nagar', 'ಮುತ್ಯಾಲ ನಗರ'],
      ['Peenya', 'ಪೀಣ್ಯ'],
      ['Kanteerava Nagar', 'ಕಂಠೀರವ ನಗರ'],
      ['Freedom Fighters Colony', 'ಸ್ವಾತಂತ್ರ್ಯ ಹೋರಾಟಗಾರರ ಕಾಲೋನಿ'],
      ['Prem Nagar', 'ಪ್ರೇಮ್ ನಗರ'],
      ['Sumanahalli Cross', 'ಸುಮನಹಳ್ಳಿ ಕ್ರಾಸ್'],
      ['Nagarbhavi BDA Complex', 'ನಾಗರಭಾವಿ ಬಿಡಿಎ ಸಂಕೀರ್ಣ'],
      ['Papireddy Palya', 'ಪಾಪಿರೆಡ್ಡಿಪಾಳ್ಯ'],
      ['Vinayaka Layout', 'ವಿನಾಯಕ ಲೇಔಟ್'],
      ['Nagarbhavi Circle', 'ನಾಗರಭಾವಿ ವೃತ್ತ'],
      ['Mysuru Road', 'ಮೈಸೂರು ರಸ್ತೆ'],
      ['Dwaraka Nagar', 'ದ್ವಾರಕಾ ನಗರ'],
      ['Hosakerehalli', 'ಹೊಸಕೆರೆಹಳ್ಳಿ'],
      ['Kamakya Bus Depot', 'ಕಾಮಾಕ್ಯ ಬಸ್ ಡಿಪೋ'],
      ['Kadirenahalli', 'ಕದಿರೇನಹಳ್ಳಿ'],
      ['JP Nagar', 'ಜೆ.ಪಿ.ನಗರ'],
      ['JP Nagar 5th Phase', 'ಜೆ.ಪಿ.ನಗರ 5ನೇ ಹಂತ'],
      ['N.S.Palya - J.P.Nagar 4th Phase', 'ಎನ್.ಎಸ್.ಪಾಳ್ಯ - ಜೆ.ಪಿ.ನಗರ 4ನೇ ಹಂತ'],
    ],
    32150,
    606,
  ),

  // Red Line (Phase 3A), Hebbal → Sarjapura: 27 stations, 37 km; underground through the middle
  // of the city from Mekhri Circle to Koramangala 2nd Block
  red: line(
    'red',
    'Red Line',
    'ಕೆಂಪು ಮಾರ್ಗ',
    { accent: '#d8312c', livery: '#e04440', soft: '#f3aaa6', ink: '#ffffff' },
    [
      ['Hebbal', 'ಹೆಬ್ಬಾಳ'],
      ['Ganganagar', 'ಗಂಗಾನಗರ'],
      ['Mekhri Circle', 'ಮೇಖ್ರಿ ವೃತ್ತ', U],
      ['Palace Guttahalli', 'ಅರಮನೆ ಗುಟ್ಟಹಳ್ಳಿ', U],
      ['Golf Course', 'ಗಾಲ್ಫ್ ಕೋರ್ಸ್', U],
      ['Basaveshwara Circle', 'ಬಸವೇಶ್ವರ ವೃತ್ತ', U],
      ['KR Circle', 'ಕೆ.ಆರ್. ವೃತ್ತ', U],
      ['Town Hall', 'ಪುರಭವನ', U],
      ['Shanthinagar', 'ಶಾಂತಿನಗರ', U],
      ['NIMHANS', 'ನಿಮ್ಹಾನ್ಸ್', U],
      ['Dairy Circle', 'ಡೈರಿ ವೃತ್ತ', U],
      ['Koramangala 2nd Block', 'ಕೋರಮಂಗಲ 2ನೇ ಬ್ಲಾಕ್', U],
      ['Koramangala 3rd Block', 'ಕೋರಮಂಗಲ 3ನೇ ಬ್ಲಾಕ್'],
      ['Jakkasandra', 'ಜಕ್ಕಸಂದ್ರ'],
      ['Agara', 'ಅಗರ'],
      ['Ibblur', 'ಇಬ್ಬಲೂರು'],
      ['Bellandur Gate', 'ಬೆಳ್ಳಂದೂರು ಗೇಟ್'],
      ['Kaikondrahalli', 'ಕೈಕೊಂಡ್ರಹಳ್ಳಿ'],
      ['Doddakannelli', 'ದೊಡ್ಡಕನ್ನೆಲ್ಲಿ'],
      ['Carmelaram', 'ಕಾರ್ಮೆಲರಾಮ್'],
      ['Ambedkar Nagar', 'ಅಂಬೇಡ್ಕರ್ ನಗರ'],
      ['Muthanallur Cross', 'ಮುತ್ತನಲ್ಲೂರು ಕ್ರಾಸ್'],
      ['Dommasandra', 'ದೊಮ್ಮಸಂದ್ರ'],
      ['Sompura', 'ಸೋಂಪುರ'],
      ['Kada Agrahara Road', 'ಕಾಡ ಅಗ್ರಹಾರ ರಸ್ತೆ'],
      ['Sarjapura', 'ಸರ್ಜಾಪುರ'],
      ['Sarjapura Terminal', 'ಸರ್ಜಾಪುರ ಟರ್ಮಿನಲ್'],
    ],
    37000,
    707,
  ),

  // Grey Line (elevated, Phase 3), Kadabagere → Hosahalli along Magadi Road: 9 stations, 12.5 km
  grey: line(
    'grey',
    'Grey Line',
    'ಬೂದು ಮಾರ್ಗ',
    { accent: '#7d8288', livery: '#8d9298', soft: '#cfd2d6', ink: '#ffffff' },
    [
      ['Kadabagere', 'ಕಡಬಗೆರೆ'],
      ['Kamath Layout', 'ಕಾಮತ್ ಲೇಔಟ್'],
      ['Byadarahalli', 'ಬ್ಯಾಡರಹಳ್ಳಿ'],
      ['Herohalli', 'ಹೇರೋಹಳ್ಳಿ'],
      ['Anjana Nagar', 'ಅಂಜನಾ ನಗರ'],
      ['Sumanahalli Cross', 'ಸುಮನಹಳ್ಳಿ ಕ್ರಾಸ್'],
      ['Kamakshi Palya', 'ಕಾಮಾಕ್ಷಿಪಾಳ್ಯ'],
      ['KHB Layout', 'ಕೆಎಚ್‌ಬಿ ಲೇಔಟ್'],
      ['Hosahalli', 'ಹೊಸಹಳ್ಳಿ'],
    ],
    12500,
    808,
  ),

  // Black Line: the proposed Inner Ring Line (Line 9), a 34 km loop round the city centre, all of
  // it underground. Stations follow the Wikipedia article (23 listed; the loop closes back at
  // Yeshwanthpur). Interchange stations use the other lines' names so the boards pick them up.
  black: line(
    'black',
    'Black Line',
    'ಕಪ್ಪು ಮಾರ್ಗ',
    { accent: '#26272b', livery: '#34363b', soft: '#c4c6cb', ink: '#ffffff' },
    [
      ['Yeshwanthpur', 'ಯಶವಂತಪುರ', U],
      ['Indian Institute of Science', 'ಭಾರತೀಯ ವಿಜ್ಞಾನ ಸಂಸ್ಥೆ', U],
      ['Mekhri Circle', 'ಮೇಖ್ರಿ ವೃತ್ತ', U],
      ['Jaya Chamarajendra Nagar', 'ಜಯ ಚಾಮರಾಜೇಂದ್ರ ನಗರ', U],
      ['Jayamahal', 'ಜಯಮಹಲ್', U],
      ['Cantonment', 'ಕಂಟೋನ್ಮೆಂಟ್', U],
      ['Halasuru Lake', 'ಹಲಸೂರು ಕೆರೆ', U],
      ['Trinity', 'ಟ್ರಿನಿಟಿ', U],
      ['Command Hospital', 'ಕಮಾಂಡ್ ಆಸ್ಪತ್ರೆ', U],
      ['Domlur', 'ದೊಮ್ಮಲೂರು', U],
      ['Embassy Golf Links', 'ಎಂಬೆಸಿ ಗಾಲ್ಫ್ ಲಿಂಕ್ಸ್', U],
      ['Srinivagilu', 'ಶ್ರೀನಿವಾಗಿಲು', U],
      ["St John's Hospital", 'ಸೇಂಟ್ ಜಾನ್ಸ್ ಆಸ್ಪತ್ರೆ', U],
      ['Sudduguntepalya', 'ಸುದ್ದಗುಂಟೆಪಾಳ್ಯ', U],
      ['Dairy Circle', 'ಡೈರಿ ವೃತ್ತ', U],
      ['Wilson Garden', 'ವಿಲ್ಸನ್ ಗಾರ್ಡನ್', U],
      ['Lalbagh', 'ಲಾಲ್‌ಬಾಗ್', U],
      ['Basavanagudi', 'ಬಸವನಗುಡಿ', U],
      ['Gavipura', 'ಗವಿಪುರ', U],
      ['Azad Nagar (Sirsi Circle)', 'ಆಜಾದ್ ನಗರ (ಸಿರ್ಸಿ ವೃತ್ತ)', U],
      ['Hosahalli', 'ಹೊಸಹಳ್ಳಿ', U],
      ['Dhobi Ghat', 'ದೋಬಿ ಘಾಟ್', U],
      ['Mahalakshmi', 'ಮಹಾಲಕ್ಷ್ಮಿ', U],
    ],
    34000,
    909,
  ),
}

// Depots, after BMRCL's list (operational, under construction and proposed). The Black Line's
// depot is still to be decided, so it has none yet.
const DEPOTS: Record<LineId, Depot[]> = {
  purple: [
    { name: 'Kadugodi Depot', kn: 'ಕಾಡುಗೋಡಿ ಡಿಪೋ', near: 'Whitefield (Kadugodi)' },
    { name: 'Challaghatta Depot', kn: 'ಚಲ್ಲಘಟ್ಟ ಡಿಪೋ', near: 'Challaghatta' },
  ],
  green: [
    { name: 'Peenya Depot', kn: 'ಪೀಣ್ಯ ಡಿಪೋ', near: 'Peenya' },
    { name: 'Anjanapura Depot', kn: 'ಅಂಜನಾಪುರ ಡಿಪೋ', near: 'Silk Institute' },
  ],
  yellow: [{ name: 'Hebbagodi Depot', kn: 'ಹೆಬ್ಬಗೋಡಿ ಡಿಪೋ', near: 'Hebbagodi' }],
  pink: [{ name: 'Kothanur Depot', kn: 'ಕೊತ್ತನೂರು ಡಿಪೋ', near: 'Kalena Agrahara' }],
  blue: [
    { name: 'Baiyappanahalli Depot', kn: 'ಬೈಯಪ್ಪನಹಳ್ಳಿ ಡಿಪೋ', near: 'KR Pura' },
    { name: 'Shettigere Depot', kn: 'ಶೆಟ್ಟಿಗೆರೆ ಡಿಪೋ', near: 'Doddajala' },
  ],
  red: [{ name: 'Sarjapur Depot', kn: 'ಸರ್ಜಾಪುರ ಡಿಪೋ', near: 'Sarjapura Terminal' }],
  orange: [{ name: 'Sumanahalli Depot', kn: 'ಸುಮನಹಳ್ಳಿ ಡಿಪೋ', near: 'Sumanahalli Cross' }],
  grey: [{ name: 'Sumanahalli Depot', kn: 'ಸುಮನಹಳ್ಳಿ ಡಿಪೋ', near: 'Sumanahalli Cross' }],
  black: [],
}
for (const l of Object.values(LINES)) l.depots = DEPOTS[l.id]

/**
 * Where each of the line's depots lies. The ramp leaves the line just past the station (just
 * before it, at the last station) and comes down to the yard alongside the line.
 */
export function depotSites(l: Line = LINE): DepotSite[] {
  const st = l.stations
  return l.depots.flatMap((d) => {
    const i = st.findIndex((s) => s.name === d.near)
    if (i < 0) return []
    if (i < st.length - 1) {
      const ramp = st[i].x + PLATFORM_TO + 240
      return [{ ...d, ramp, from: ramp + DEPOT_RAMP, to: ramp + DEPOT_RAMP + DEPOT_LEN }]
    }
    const ramp = st[i].x + PLATFORM_FROM - 240
    return [{ ...d, ramp, from: ramp - DEPOT_RAMP - DEPOT_LEN, to: ramp - DEPOT_RAMP }]
  })
}

// Interchanges: wherever another line calls at a station of the same name, say so on the boards
// and in the announcements ("Change here for BLUE LINE")
for (const l of Object.values(LINES)) {
  for (const s of l.stations) {
    const others = Object.values(LINES).filter((o) => o !== l && o.stations.some((t) => t.name === s.name))
    if (!others.length) continue
    const kn = others.map((o) => o.kn.replace(' ಮಾರ್ಗ', ''))
    s.note = `Change here for ${others.map((o) => o.name.toUpperCase()).join(' and ')}`
    s.knNote = others.length === 1 ? `${kn[0]} ಮಾರ್ಗಕ್ಕೆ ಇಲ್ಲಿ ಬದಲಾಯಿಸಿ` : `${kn.join(' ಮತ್ತು ')} ಮಾರ್ಗಗಳಿಗೆ ಇಲ್ಲಿ ಬದಲಾಯಿಸಿ`
  }
}

/**
 * The underground stretches of a line (in metres along it): from part-way between the last
 * elevated station and the first underground one, to part-way past the last underground one,
 * or right to the end of the line where it ends underground.
 */
export function tunnels(st: Station[] = STATIONS): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  for (let i = 0; i < st.length; i++) {
    if (!st[i].underground) continue
    let j = i
    while (st[j + 1]?.underground) j++
    const prev = st[i - 1]
    const next = st[j + 1]
    const from = prev ? Math.min(st[i].x + PLATFORM_FROM - 120, Math.max(prev.x + PLATFORM_TO + 300, (prev.x + st[i].x) / 2)) : -Infinity
    const to = next ? Math.max(st[j].x + PLATFORM_TO + 120, Math.min(next.x + PLATFORM_FROM - 300, (st[j].x + next.x) / 2)) : Infinity
    out.push({ from, to })
    i = j
  }
  return out
}

// The line being played. These are live bindings: setLine() swaps them before a game is built.
export let LINE: Line = LINES.pink
export let STATIONS: Station[] = LINE.stations
export let LAST = STATIONS.length - 1
export let LIMIT_ZONES: LimitZone[] = LINE.limits
export let SIGNAL_POSITIONS: number[] = LINE.signalsUp
export let SIGNAL_POSITIONS_DOWN: number[] = LINE.signalsDown
export let CURVES: Curve[] = LINE.curves

/** Other lines you can change to at station i of the current line (same station name) */
export function interchanges(i: number): { line: Line; station: number }[] {
  const name = STATIONS[i]?.name
  return Object.values(LINES)
    .filter((l) => l.id !== LINE.id)
    .flatMap((l) => {
      const j = l.stations.findIndex((s) => s.name === name)
      return j >= 0 ? [{ line: l, station: j }] : []
    })
}

export function setLine(id: LineId) {
  LINE = LINES[id] ?? LINES.pink
  STATIONS = LINE.stations
  LAST = STATIONS.length - 1
  LIMIT_ZONES = LINE.limits
  SIGNAL_POSITIONS = LINE.signalsUp
  SIGNAL_POSITIONS_DOWN = LINE.signalsDown
  CURVES = LINE.curves
}
