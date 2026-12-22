import { CITIES, type City, type CityInfo } from './cities'

export interface Station {
  name: string
  /** Name in the city's own language (Kannada, Tamil), as on the in-train and platform boards */
  local: string
  /** Where the front of the train should stop, in metres along the line */
  x: number
  note?: string
  /** The note in the city's language, for the announcements */
  localNote?: string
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

// Train: 6 coaches (137 m) in Bengaluru, 4 (91 m) in Chennai; set with the line (setLine)
export let CARS = 6
export const CAR_LEN = 22
export const CAR_GAP = 1
export let TRAIN_LEN = CARS * CAR_LEN + (CARS - 1) * CAR_GAP
export const DOOR_OFFSETS = [3.2, 8.6, 13.6, 18.6] // door centres, metres from a car's rear end

/** Platform extent relative to a station's stop mark */
export const PLATFORM_FROM = -140 // 150 m platforms, built for 6 coaches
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

export type BlrLineId = 'purple' | 'green' | 'yellow' | 'pink' | 'blue' | 'orange' | 'red' | 'grey' | 'black'
export type ChnLineId = 'chn-blue' | 'chn-green' | 'chn-purple' | 'chn-orange' | 'chn-red'
export type ChsLineId = 'chs-north' | 'chs-west' | 'chs-south' | 'chs-northwest' | 'chs-mrts'
export type LineId = BlrLineId | ChnLineId | ChsLineId

/** CMRL's royal blue: the cab ends and the stripes along every train */
export const CMRL_BLUE = '#1e4fc8'

/** A train depot beside the line: stabling sidings and a maintenance shed, joined to the line by a ramp */
export interface Depot {
  name: string
  local: string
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
  local: string
  city: City
  /** Line colour (route maps, boards, the cab-end emblem) */
  accent: string
  /** Colour of the bands along the trains (Chennai: CMRL blue on every line) */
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
  /** Runs at ground level on a ballasted bed, not on a viaduct (the suburban lines) */
  atGrade?: boolean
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

/** [English name, local-language name, 1 if underground] */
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
  return list.map(([name, local, u], i) => {
    if (i) x += Math.round(((w[i - 1] / sum) * total) / 10) * 10
    return { name, local, x, ...(u ? { underground: true } : {}) }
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
/** A line as written down here; its city is filled in when the two cities' lines are put together */
type LineDef = Omit<Line, 'city'>

function line(id: LineId, name: string, local: string, colours: Pick<Line, 'accent' | 'livery' | 'soft' | 'ink'>, list: Stop[], total: number, seed: number): LineDef {
  const stations = stops(list, total, seed)
  return { id, name, local, ...colours, stations, ...autoRoute(stations, seed + 1), depots: [] }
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
).map(([name, local, x]) => ({ name, local, x, underground: true }))

const PINK_STATIONS: Station[] = [
  { name: 'Kalena Agrahara', local: 'ಕಾಳೇನ ಅಗ್ರಹಾರ', x: 0, platforms: 3 }, // terminus: side platform + island
  { name: 'Hulimaavu', local: 'ಹುಳಿಮಾವು', x: 1000 },
  { name: 'Bilekahalli - I.I.M.B', local: 'ಬಿಳೇಕಹಳ್ಳಿ - ಐಐಎಂಬಿ', x: 2600 },
  { name: 'N.S.Palya - J.P.Nagar 4th Phase', local: 'ಎನ್.ಎಸ್.ಪಾಳ್ಯ - ಜೆ.ಪಿ.ನಗರ 4ನೇ ಹಂತ', x: 4050 },
  { name: 'Jayadeva Hospital', local: 'ಜಯದೇವ ಆಸ್ಪತ್ರೆ', x: 4770 },
  { name: 'S.G.Palya (Suddagunte Palya)', local: 'ಸುದ್ದಗುಂಟೆ ಪಾಳ್ಯ', x: 6070 },
  ...PINK_NORTH,
]
const PINK_NORTH_ROUTE = autoRoute(PINK_STATIONS, 404, 6100)

const BLR_LINES: Record<BlrLineId, LineDef> = {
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
    local: 'ಹಳದಿ ಮಾರ್ಗ',
    accent: '#e0a800',
    livery: '#f2c40c',
    soft: '#ffe27a',
    ink: '#2a2000',
    stations: [
      { name: 'R.V. Road', local: 'ಆರ್.ವಿ. ರಸ್ತೆ', x: 0 },
      { name: 'Ragigudda', local: 'ರಾಗಿಗುಡ್ಡ', x: 1160 },
      { name: 'Jayadeva Hospital', local: 'ಜಯದೇವ ಆಸ್ಪತ್ರೆ', x: 2500 },
      { name: 'BTM Layout', local: 'ಬಿಟಿಎಂ ಲೇಔಟ್', x: 3580 },
      { name: 'Central Silk Board', local: 'ಕೇಂದ್ರ ರೇಷ್ಮೆ ಮಂಡಳಿ', x: 4920 },
      { name: 'Bommanahalli', local: 'ಬೊಮ್ಮನಹಳ್ಳಿ', x: 5890 },
      { name: 'Hongasandra', local: 'ಹೊಂಗಸಂದ್ರ', x: 7160 },
      { name: 'Kudlu Gate', local: 'ಕೂಡ್ಲು ಗೇಟ್', x: 8820 },
      { name: 'Singasandra', local: 'ಸಿಂಗಸಂದ್ರ', x: 10100 },
      { name: 'Hosa Road', local: 'ಹೊಸ ರಸ್ತೆ', x: 11560 },
      { name: 'Beratena Agrahara', local: 'ಬೆರಟೇನ ಅಗ್ರಹಾರ', x: 12670 },
      { name: 'Electronic City', local: 'ಎಲೆಕ್ಟ್ರಾನಿಕ್ ಸಿಟಿ', x: 13260 },
      { name: 'Konappana Agrahara', local: 'ಕೋನಪ್ಪನ ಅಗ್ರಹಾರ', x: 13860 },
      { name: 'Huskur Road', local: 'ಹುಸ್ಕೂರು ರಸ್ತೆ', x: 16440 },
      { name: 'Hebbagodi', local: 'ಹೆಬ್ಬಗೋಡಿ', x: 17760 },
      { name: 'Bommasandra', local: 'ಬೊಮ್ಮಸಂದ್ರ', x: 19150 },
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
    local: 'ಗುಲಾಬಿ ಮಾರ್ಗ',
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
const BLR_DEPOTS: Record<BlrLineId, Depot[]> = {
  purple: [
    { name: 'Kadugodi Depot', local: 'ಕಾಡುಗೋಡಿ ಡಿಪೋ', near: 'Whitefield (Kadugodi)' },
    { name: 'Challaghatta Depot', local: 'ಚಲ್ಲಘಟ್ಟ ಡಿಪೋ', near: 'Challaghatta' },
  ],
  green: [
    { name: 'Peenya Depot', local: 'ಪೀಣ್ಯ ಡಿಪೋ', near: 'Peenya' },
    { name: 'Anjanapura Depot', local: 'ಅಂಜನಾಪುರ ಡಿಪೋ', near: 'Silk Institute' },
  ],
  yellow: [{ name: 'Hebbagodi Depot', local: 'ಹೆಬ್ಬಗೋಡಿ ಡಿಪೋ', near: 'Hebbagodi' }],
  pink: [{ name: 'Kothanur Depot', local: 'ಕೊತ್ತನೂರು ಡಿಪೋ', near: 'Kalena Agrahara' }],
  blue: [
    { name: 'Baiyappanahalli Depot', local: 'ಬೈಯಪ್ಪನಹಳ್ಳಿ ಡಿಪೋ', near: 'KR Pura' },
    { name: 'Shettigere Depot', local: 'ಶೆಟ್ಟಿಗೆರೆ ಡಿಪೋ', near: 'Doddajala' },
  ],
  red: [{ name: 'Sarjapur Depot', local: 'ಸರ್ಜಾಪುರ ಡಿಪೋ', near: 'Sarjapura Terminal' }],
  orange: [{ name: 'Sumanahalli Depot', local: 'ಸುಮನಹಳ್ಳಿ ಡಿಪೋ', near: 'Sumanahalli Cross' }],
  grey: [{ name: 'Sumanahalli Depot', local: 'ಸುಮನಹಳ್ಳಿ ಡಿಪೋ', near: 'Sumanahalli Cross' }],
  black: [],
}

// Station lists follow the Chennai Metro map (CMRL Phase 1 and the Phase 2 lines due in 2026),
// with the Tamil names as on the station boards. Blue and Green run underground through the old
// city and elevated beyond it; Purple runs underground from Madhavaram to Thiruvanmiyur, then up
// Old Mahabalipuram Road on a viaduct; Orange is underground from Light House to Kodambakkam;
// Red is elevated throughout. Interchange stations share the other line's name so the boards
// pick them up.

const CHN_LINES: Record<ChnLineId, LineDef> = {
  // Blue Line (Line 1), Wimco Nagar Depot → Chennai Airport: 26 stations, 32.6 km
  'chn-blue': line(
    'chn-blue',
    'Blue Line',
    'நீல வழித்தடம்',
    { accent: '#1f45c8', livery: CMRL_BLUE, soft: '#a9bcf0', ink: '#ffffff' },
    [
      ['Wimco Nagar Depot', 'விம்கோ நகர் பணிமனை'],
      ['Wimco Nagar', 'விம்கோ நகர்'],
      ['Tiruvottiyur', 'திருவொற்றியூர்'],
      ['Tiruvottiyur Theradi', 'திருவொற்றியூர் தேரடி'],
      ['Kaladipet', 'காலடிப்பேட்டை'],
      ['Tollgate', 'சுங்கச்சாவடி'],
      ['New Washermenpet', 'புது வண்ணாரப்பேட்டை'],
      ['Tondiarpet', 'தண்டையார்பேட்டை'],
      ['Sir Theagaraya College', 'சர் தியாகராயா கல்லூரி', U],
      ['Washermenpet', 'வண்ணாரப்பேட்டை', U],
      ['Mannadi', 'மண்ணடி', U],
      ['High Court', 'உயர் நீதிமன்றம்', U],
      ['Puratchi Thalaivar Dr. M.G.R. Central', 'புரட்சித் தலைவர் டாக்டர் எம்.ஜி.ஆர். சென்ட்ரல்', U],
      ['Government Estate', 'அரசினர் தோட்டம்', U],
      ['LIC', 'எல்.ஐ.சி', U],
      ['Thousand Lights', 'ஆயிரம் விளக்கு', U],
      ['AG-DMS', 'ஏ.ஜி - டி.எம்.எஸ்', U],
      ['Teynampet', 'தேனாம்பேட்டை', U],
      ['Nandanam', 'நந்தனம்', U],
      ['Saidapet', 'சைதாப்பேட்டை', U],
      ['Little Mount', 'சின்னமலை'],
      ['Guindy', 'கிண்டி'],
      ['Arignar Anna Alandur', 'அறிஞர் அண்ணா ஆலந்தூர்'],
      ['Nanganallur Road', 'நங்கநல்லூர் சாலை'],
      ['Meenambakkam', 'மீனம்பாக்கம்'],
      ['Chennai Airport', 'சென்னை விமான நிலையம்'],
    ],
    32650,
    101,
  ),

  // Green Line (Line 2), Dr. M.G.R. Central → St. Thomas Mount: 17 stations, 22 km; underground
  // from Central to Thirumangalam, then on the viaduct round Koyambedu and down to the Mount
  'chn-green': line(
    'chn-green',
    'Green Line',
    'பச்சை வழித்தடம்',
    { accent: '#2f9a3c', livery: CMRL_BLUE, soft: '#a9dfb2', ink: '#ffffff' },
    [
      ['Puratchi Thalaivar Dr. M.G.R. Central', 'புரட்சித் தலைவர் டாக்டர் எம்.ஜி.ஆர். சென்ட்ரல்', U],
      ['Egmore', 'எழும்பூர்', U],
      ['Nehru Park', 'நேரு பூங்கா', U],
      ['Kilpauk Medical College', 'கீழ்ப்பாக்கம் மருத்துவக் கல்லூரி', U],
      ["Pachaiyappa's College", 'பச்சையப்பன் கல்லூரி', U],
      ['Shenoy Nagar', 'செனாய் நகர்', U],
      ['Anna Nagar East', 'அண்ணா நகர் கிழக்கு', U],
      ['Anna Nagar Tower', 'அண்ணா நகர் கோபுரம்', U],
      ['Thirumangalam', 'திருமங்கலம்', U],
      ['Koyambedu', 'கோயம்பேடு'],
      ['CMBT', 'புறநகர் பேருந்து நிலையம்'],
      ['Arumbakkam', 'அரும்பாக்கம்'],
      ['Vadapalani', 'வடபழனி'],
      ['Ashok Nagar', 'அசோக் நகர்'],
      ['Ekkattuthangal', 'ஈக்காட்டுத்தாங்கல்'],
      ['Arignar Anna Alandur', 'அறிஞர் அண்ணா ஆலந்தூர்'],
      ['St. Thomas Mount', 'பரங்கிமலை'],
    ],
    22000,
    202,
  ),

  // Purple Line (Line 3, Phase 2), Madhavaram Milk Colony → SIPCOT 2: 47 stations, 45.8 km
  'chn-purple': line(
    'chn-purple',
    'Purple Line',
    'ஊதா வழித்தடம்',
    { accent: '#8a3cc4', livery: CMRL_BLUE, soft: '#d7b8ee', ink: '#ffffff' },
    [
      ['Madhavaram Milk Colony', 'மாதவரம் பால் பண்ணை'],
      ['Thapalpetti', 'தபால்பெட்டி'],
      ['Madhavaram High Road', 'மாதவரம் நெடுஞ்சாலை', U],
      ['Moolakadai', 'மூலக்கடை', U],
      ['Sembiyam', 'செம்பியம்', U],
      ['Perambur Market', 'பெரம்பூர் சந்தை', U],
      ['Perambur Metro', 'பெரம்பூர் மெட்ரோ', U],
      ['Ayanavaram', 'அயனாவரம்', U],
      ['Otteri', 'ஓட்டேரி', U],
      ['Pattalam', 'பட்டாளம்', U],
      ['Perambur Barracks Road', 'பெரம்பூர் பேரக்ஸ் சாலை', U],
      ['Purasaiwakkam', 'புரசைவாக்கம்', U],
      ['Kellys', 'கெல்லீஸ்', U],
      ['KMC', 'கே.எம்.சி', U],
      ['Chetpet Metro', 'சேத்துப்பட்டு மெட்ரோ', U],
      ['Sterling Road Junction', 'ஸ்டெர்லிங் சாலை சந்திப்பு', U],
      ['Anna Flyover', 'அண்ணா மேம்பாலம்', U],
      ['Thousand Lights', 'ஆயிரம் விளக்கு', U],
      ['Royapettah Government Hospital', 'ராயப்பேட்டை அரசு மருத்துவமனை', U],
      ['Radhakrishnan Salai', 'ராதாகிருஷ்ணன் சாலை', U],
      ['Thirumayilai', 'திருமயிலை', U],
      ['Mandaveli', 'மந்தைவெளி', U],
      ['Greenways Road', 'கிரீன்வேஸ் சாலை', U],
      ['Adyar Junction', 'அடையாறு சந்திப்பு', U],
      ['Adyar Depot', 'அடையாறு பணிமனை', U],
      ['Indira Nagar', 'இந்திரா நகர்', U],
      ['Thiruvanmiyur', 'திருவான்மியூர்', U],
      ['Taramani Junction', 'தரமணி சந்திப்பு'],
      ['Nehru Nagar', 'நேரு நகர்'],
      ['Kandanchavadi', 'கந்தன்சாவடி'],
      ['Perungudi', 'பெருங்குடி'],
      ['Thoraipakkam', 'துரைப்பாக்கம்'],
      ['Mettukuppam', 'மேட்டுக்குப்பம்'],
      ['PTC Colony', 'பி.டி.சி காலனி'],
      ['Okkiyampet', 'ஒக்கியம்பேட்டை'],
      ['Karapakkam', 'காரப்பாக்கம்'],
      ['Okkiyam Thoraipakkam', 'ஒக்கியம் துரைப்பாக்கம்'],
      ['Sholinganallur', 'சோழிங்கநல்லூர்'],
      ['Sholinganallur Lake', 'சோழிங்கநல்லூர் ஏரி'],
      ['Ponniamman Koil', 'பொன்னியம்மன் கோயில்'],
      ['Sathyabama University', 'சத்யபாமா பல்கலைக்கழகம்'],
      ['Semmancheri', 'செம்மஞ்சேரி'],
      ['Gandhi Nagar', 'காந்தி நகர்'],
      ['Navalur', 'நாவலூர்'],
      ['Siruseri', 'சிறுசேரி'],
      ['SIPCOT 1', 'சிப்காட் 1'],
      ['SIPCOT 2', 'சிப்காட் 2'],
    ],
    45800,
    303,
  ),

  // Orange Line (Line 4, Phase 2), Light House → Poonamallee Bypass: 29 stations, 26.1 km;
  // underground from the Marina to Kodambakkam, then elevated out along Arcot Road and Mount-
  // Poonamallee Road
  'chn-orange': line(
    'chn-orange',
    'Orange Line',
    'ஆரஞ்சு வழித்தடம்',
    { accent: '#f0952a', livery: CMRL_BLUE, soft: '#fbd09e', ink: '#2a1600' },
    [
      ['Light House', 'கலங்கரை விளக்கம்', U],
      ['Kutchery Road', 'கச்சேரி சாலை', U],
      ['Thirumayilai', 'திருமயிலை', U],
      ['Alwarpet', 'ஆழ்வார்பேட்டை', U],
      ['Bharathidasan Road', 'பாரதிதாசன் சாலை', U],
      ['Adyar Gate', 'அடையாறு கேட்', U],
      ['Boat Club', 'போட் கிளப்', U],
      ['Nandanam', 'நந்தனம்', U],
      ['Panagal Park', 'பனகல் பூங்கா', U],
      ['Kodambakkam', 'கோடம்பாக்கம்', U],
      ['Kodambakkam Flyover', 'கோடம்பாக்கம் மேம்பாலம்'],
      ['Power House', 'பவர் ஹவுஸ்'],
      ['Vadapalani', 'வடபழனி'],
      ['Saligramam', 'சாலிகிராமம்'],
      ['Avichi School', 'ஆவிச்சி பள்ளி'],
      ['Alwarthirunagar', 'ஆழ்வார்திருநகர்'],
      ['Valasaravakkam', 'வளசரவாக்கம்'],
      ['Karambakkam', 'காரம்பாக்கம்'],
      ['Alapakkam', 'ஆலப்பாக்கம்'],
      ['Porur Junction', 'போரூர் சந்திப்பு'],
      ['Porur Bypass', 'போரூர் புறவழிச்சாலை'],
      ['Thelliyaragaram', 'தெள்ளியரகரம்'],
      ['Iyyappanthangal', 'ஐயப்பன்தாங்கல்'],
      ['Kattupakkam', 'காட்டுப்பாக்கம்'],
      ['Kumananchavadi', 'குமணன்சாவடி'],
      ['Karayanchavadi', 'கரையான்சாவடி'],
      ['Mullaithottam', 'முல்லைத்தோட்டம்'],
      ['Poonamallee', 'பூந்தமல்லி'],
      ['Poonamallee Bypass', 'பூந்தமல்லி புறவழிச்சாலை'],
    ],
    26100,
    404,
  ),

  // Red Line (Line 5, Phase 2, elevated), Madhavaram Milk Colony → Sholinganallur: 41 stations,
  // 44.6 km, swinging west round the city through Koyambedu and Porur, then south-east past the
  // Mount and Medavakkam to OMR
  'chn-red': line(
    'chn-red',
    'Red Line',
    'சிவப்பு வழித்தடம்',
    { accent: '#d8342b', livery: CMRL_BLUE, soft: '#f3aca7', ink: '#ffffff' },
    [
      ['Madhavaram Milk Colony', 'மாதவரம் பால் பண்ணை'],
      ['Venugopal Nagar', 'வேணுகோபால் நகர்'],
      ['Assisi Nagar', 'அசிசி நகர்'],
      ['Manjambakkam', 'மஞ்சம்பாக்கம்'],
      ['Velmurugan Nagar', 'வேல்முருகன் நகர்'],
      ['Madhavaram Bus Terminus', 'மாதவரம் பேருந்து முனையம்'],
      ['Shastri Nagar', 'சாஸ்திரி நகர்'],
      ['Retteri Junction', 'ரெட்டேரி சந்திப்பு'],
      ['Kolathur Junction', 'கொளத்தூர் சந்திப்பு'],
      ['Srinivasa Nagar', 'சீனிவாச நகர்'],
      ['Villivakkam Metro', 'வில்லிவாக்கம் மெட்ரோ'],
      ['Villivakkam Bus Terminus', 'வில்லிவாக்கம் பேருந்து முனையம்'],
      ['Nadhamuni', 'நாதமுனி'],
      ['Anna Nagar Depot', 'அண்ணா நகர் பணிமனை'],
      ['Thirumangalam', 'திருமங்கலம்'],
      ['Koyambedu Market', 'கோயம்பேடு சந்தை'],
      ['Natesan Nagar', 'நடேசன் நகர்'],
      ['Virugambakkam', 'விருகம்பாக்கம்'],
      ['Porur Junction', 'போரூர் சந்திப்பு'],
      ['Mugalivakkam', 'முகலிவாக்கம்'],
      ['Ramapuram', 'ராமாபுரம்'],
      ['Manapakkam', 'மணப்பாக்கம்'],
      ['Chennai Trade Centre', 'சென்னை வர்த்தக மையம்'],
      ['Butt Road', 'பட் சாலை'],
      ['Arignar Anna Alandur', 'அறிஞர் அண்ணா ஆலந்தூர்'],
      ['St. Thomas Mount', 'பரங்கிமலை'],
      ['Adambakkam', 'ஆதம்பாக்கம்'],
      ['Vanuvampet', 'வாணுவம்பேட்டை'],
      ['Puzhuthivakkam', 'புழுதிவாக்கம்'],
      ['Madipakkam', 'மடிப்பாக்கம்'],
      ['Kilkattalai', 'கீழ்க்கட்டளை'],
      ['Echangadu', 'ஈச்சங்காடு'],
      ['Kovilambakkam', 'கோவிலம்பாக்கம்'],
      ['Vellakkal', 'வெள்ளக்கல்'],
      ['Medavakkam Koot Road', 'மேடவாக்கம் கூட் ரோடு'],
      ['Kamaraj Garden Street', 'காமராஜ் கார்டன் தெரு'],
      ['Medavakkam Junction', 'மேடவாக்கம் சந்திப்பு'],
      ['Perumbakkam', 'பெரும்பாக்கம்'],
      ['Global Hospital', 'குளோபல் மருத்துவமனை'],
      ['Elcot', 'எல்காட்'],
      ['Sholinganallur', 'சோழிங்கநல்லூர்'],
    ],
    44600,
    505,
  ),
}

// Depots, after CMRL's: Wimco Nagar and Koyambedu for Phase 1, Madhavaram (shared by the Purple
// and Red Lines), SIPCOT and Poonamallee for Phase 2
const CHN_DEPOTS: Record<ChnLineId, Depot[]> = {
  'chn-blue': [{ name: 'Wimco Nagar Depot', local: 'விம்கோ நகர் பணிமனை', near: 'Wimco Nagar Depot' }],
  'chn-green': [{ name: 'Koyambedu Depot', local: 'கோயம்பேடு பணிமனை', near: 'Koyambedu' }],
  'chn-purple': [
    { name: 'Madhavaram Depot', local: 'மாதவரம் பணிமனை', near: 'Madhavaram Milk Colony' },
    { name: 'SIPCOT Depot', local: 'சிப்காட் பணிமனை', near: 'SIPCOT 2' },
  ],
  'chn-orange': [{ name: 'Poonamallee Depot', local: 'பூந்தமல்லி பணிமனை', near: 'Poonamallee Bypass' }],
  'chn-red': [{ name: 'Madhavaram Depot', local: 'மாதவரம் பணிமனை', near: 'Madhavaram Milk Colony' }],
}

// Chennai Suburban Railway, after the Chennai Suburban Rail Network map: four Southern Railway
// lines at ground level out of Moore Market Complex (beside Central) and Chennai Beach, and the
// elevated MRTS down the Buckingham Canal to Velachery. All 25 kV AC, worked by EMUs.

/** Southern Railway's EMU violet: the bands along every suburban train */
export const EMU_VIOLET = '#5b2c8f'

const NORTH_SHARED: Stop[] = [
  ['Tondiarpet', 'தண்டையார்பேட்டை'],
  ['V.O.C. Nagar', 'வ.உ.சி. நகர்'],
  ['Tiruvottiyur', 'திருவொற்றியூர்'],
  ['Wimco Nagar', 'விம்கோ நகர்'],
  ['Kathivakkam', 'கத்திவாக்கம்'],
  ['Ennore', 'எண்ணூர்'],
  ['Attipattu Pudunagar', 'அத்திப்பட்டு புதுநகர்'],
  ['Attipattu', 'அத்திப்பட்டு'],
  ['Nandiambakkam', 'நந்தியம்பாக்கம்'],
  ['Minjur', 'மீஞ்சூர்'],
  ['Anuppambattu', 'அனுப்பம்பட்டு'],
  ['Ponneri', 'பொன்னேரி'],
]
const WEST_SHARED: Stop[] = [
  ['Perambur', 'பெரம்பூர்'],
  ['Perambur Carriage Works', 'பெரம்பூர் கேரேஜ் வொர்க்ஸ்'],
  ['Perambur Loco Works', 'பெரம்பூர் லோகோ வொர்க்ஸ்'],
  ['Villivakkam', 'வில்லிவாக்கம்'],
  ['Korattur', 'கொரட்டூர்'],
  ['Pattaravakkam', 'பட்டரவாக்கம்'],
  ['Ambattur', 'அம்பத்தூர்'],
  ['Thirumullaivoyal', 'திருமுல்லைவாயல்'],
  ['Annanur', 'அண்ணனூர்'],
  ['Avadi', 'ஆவடி'],
  ['Hindu College', 'இந்துக் கல்லூரி'],
  ['Pattabiram', 'பட்டாபிராம்'],
  ['Tiruninravur', 'திருநின்றவூர்'],
  ['Veppampattu', 'வேப்பம்பட்டு'],
  ['Sevvapet Road', 'செவ்வாப்பேட்டை சாலை'],
  ['Putlur', 'புட்லூர்'],
  ['Thiruvallur', 'திருவள்ளூர்'],
]
const MOORE_MARKET: Stop = ['Moore Market Complex', 'மூர் மார்க்கெட் வளாகம்']
const BASIN_BRIDGE: Stop = ['Basin Bridge', 'பேசின் பாலம்']

const CHS_LINES: Record<ChsLineId, LineDef> = {
  // North Line, Moore Market Complex → Gummidipoondi: 48 km up the coast past Ennore
  'chs-north': {
    ...line(
      'chs-north',
      'North Line',
      'வடக்கு வழித்தடம்',
      { accent: '#1f3fd6', livery: EMU_VIOLET, soft: '#a9b6f2', ink: '#ffffff' },
      [MOORE_MARKET, BASIN_BRIDGE, ['Washermanpet', 'வண்ணாரப்பேட்டை'], ['Korukkupet', 'கொருக்குப்பேட்டை'], ...NORTH_SHARED, ['Kavaraipettai', 'கவரைப்பேட்டை'], ['Gummidipoondi', 'கும்மிடிப்பூண்டி']],
      48000,
      601,
    ),
    atGrade: true,
  },

  // West Line, Moore Market Complex → Thiruvallur: 42 km out through Perambur, Ambattur and Avadi
  'chs-west': {
    ...line(
      'chs-west',
      'West Line',
      'மேற்கு வழித்தடம்',
      { accent: '#e8512a', livery: EMU_VIOLET, soft: '#f6b9a5', ink: '#ffffff' },
      [MOORE_MARKET, BASIN_BRIDGE, ['Vyasarpadi Jeeva', 'வியாசர்பாடி ஜீவா'], ...WEST_SHARED],
      42000,
      602,
    ),
    atGrade: true,
  },

  // South Line, Chennai Beach → Chengalpattu: 60 km through Egmore, Guindy and Tambaram
  'chs-south': {
    ...line(
      'chs-south',
      'South Line',
      'தெற்கு வழித்தடம்',
      { accent: '#3fae3a', livery: EMU_VIOLET, soft: '#b4e2b1', ink: '#ffffff' },
      [
        ['Chennai Beach', 'சென்னை கடற்கரை'],
        ['Chennai Fort', 'சென்னை கோட்டை'],
        ['Chennai Park', 'சென்னை பூங்கா'],
        ['Chennai Egmore', 'சென்னை எழும்பூர்'],
        ['Chetpet', 'சேத்துப்பட்டு'],
        ['Nungambakkam', 'நுங்கம்பாக்கம்'],
        ['Kodambakkam', 'கோடம்பாக்கம்'],
        ['Mambalam', 'மாம்பலம்'],
        ['Saidapet', 'சைதாப்பேட்டை'],
        ['Guindy', 'கிண்டி'],
        ['St. Thomas Mount', 'பரங்கிமலை'],
        ['Pazhavanthangal', 'பழவந்தாங்கல்'],
        ['Meenambakkam', 'மீனம்பாக்கம்'],
        ['Tirusulam', 'திரிசூலம்'],
        ['Pallavaram', 'பல்லாவரம்'],
        ['Chromepet', 'குரோம்பேட்டை'],
        ['Tambaram Sanatorium', 'தாம்பரம் சானடோரியம்'],
        ['Tambaram', 'தாம்பரம்'],
        ['Perungalathur', 'பெருங்களத்தூர்'],
        ['Vandalur', 'வண்டலூர்'],
        ['Urapakkam', 'ஊரப்பாக்கம்'],
        ['Guduvancheri', 'கூடுவாஞ்சேரி'],
        ['Potheri', 'பொத்தேரி'],
        ['Kattankulathur', 'காட்டாங்குளத்தூர்'],
        ['Maraimalai Nagar', 'மறைமலை நகர்'],
        ['Singaperumal Koil', 'சிங்கப்பெருமாள் கோயில்'],
        ['Paranur', 'பரனூர்'],
        ['Chengalpattu', 'செங்கல்பட்டு'],
      ],
      60000,
      603,
    ),
    atGrade: true,
  },

  // North-West Line, Ponneri → Thiruvallur: down the North Line to Korukkupet, across the chord
  // past Vyasarpadi to Perambur, then out along the West Line, never touching Central
  'chs-northwest': {
    ...line(
      'chs-northwest',
      'North-West Line',
      'வடமேற்கு வழித்தடம்',
      { accent: '#8a4fc2', livery: EMU_VIOLET, soft: '#d4bcec', ink: '#ffffff' },
      [...[...NORTH_SHARED].reverse(), ['Korukkupet', 'கொருக்குப்பேட்டை'], ['Vyasarpadi Jeeva', 'வியாசர்பாடி ஜீவா'], ...WEST_SHARED],
      68000,
      604,
    ),
    atGrade: true,
  },

  // MRTS, Chennai Beach → Velachery: 19 km, elevated beside the Buckingham Canal
  'chs-mrts': line(
    'chs-mrts',
    'MRTS',
    'பறக்கும் ரயில் வழித்தடம்',
    { accent: '#f2a72b', livery: EMU_VIOLET, soft: '#fbd8a0', ink: '#2a1600' },
    [
      ['Chennai Beach', 'சென்னை கடற்கரை'],
      ['Chennai Fort', 'சென்னை கோட்டை'],
      ['Park Town', 'பூங்கா நகர்'],
      ['Chintadripet', 'சிந்தாதிரிப்பேட்டை'],
      ['Chepauk', 'சேப்பாக்கம்'],
      ['Thiruvallikeni', 'திருவல்லிக்கேணி'],
      ['Light House', 'கலங்கரை விளக்கம்'],
      ['Mundakakanni Amman Koil', 'முண்டகக்கண்ணி அம்மன் கோயில்'],
      ['Thirumayilai', 'திருமயிலை'],
      ['Mandaveli', 'மந்தைவெளி'],
      ['Greenways Road', 'கிரீன்வேஸ் சாலை'],
      ['Kotturpuram', 'கோட்டூர்புரம்'],
      ['Kasturba Nagar', 'கஸ்தூரிபா நகர்'],
      ['Indira Nagar', 'இந்திரா நகர்'],
      ['Thiruvanmiyur', 'திருவான்மியூர்'],
      ['Taramani', 'தரமணி'],
      ['Perungudi', 'பெருங்குடி'],
      ['Velachery', 'வேளச்சேரி'],
    ],
    19300,
    605,
  ),
}

// EMU car sheds at Avadi (the western lines), Tambaram (the South Line) and Velachery (MRTS)
const CHS_DEPOTS: Record<ChsLineId, Depot[]> = {
  'chs-north': [],
  'chs-west': [{ name: 'Avadi EMU Car Shed', local: 'ஆவடி மின்தொடர் பணிமனை', near: 'Avadi' }],
  'chs-south': [{ name: 'Tambaram EMU Car Shed', local: 'தாம்பரம் மின்தொடர் பணிமனை', near: 'Tambaram' }],
  'chs-northwest': [{ name: 'Avadi EMU Car Shed', local: 'ஆவடி மின்தொடர் பணிமனை', near: 'Avadi' }],
  'chs-mrts': [{ name: 'Velachery Car Shed', local: 'வேளச்சேரி பணிமனை', near: 'Velachery' }],
}

const ALL_LINES: Line[] = [
  ...Object.values(BLR_LINES).map((l): Line => ({ ...l, city: 'blr', depots: BLR_DEPOTS[l.id as BlrLineId] })),
  ...Object.values(CHN_LINES).map((l): Line => ({ ...l, city: 'chn', depots: CHN_DEPOTS[l.id as ChnLineId] })),
  ...Object.values(CHS_LINES).map((l): Line => ({ ...l, city: 'chs', depots: CHS_DEPOTS[l.id as ChsLineId] })),
]

/**
 * The same interchange under two networks' names: the suburban station on the left, the metro
 * station it connects with on the right
 */
const SAME_STATION: [string, string][] = [
  ['Moore Market Complex', 'Puratchi Thalaivar Dr. M.G.R. Central'],
  ['Chennai Egmore', 'Egmore'],
  ['Washermanpet', 'Washermenpet'],
  ['Perambur', 'Perambur Metro'],
  ['Chetpet', 'Chetpet Metro'],
  ['Tirusulam', 'Chennai Airport'],
  ['Park Town', 'Puratchi Thalaivar Dr. M.G.R. Central'],
]
/** Are these the same station (one name, or an interchange between networks)? */
export function sameStation(a: string, b: string) {
  return a === b || SAME_STATION.some(([p, q]) => (a === p && b === q) || (a === q && b === p))
}
/** Can you change between these two lines' trains: same city, even on different networks */
const sameArea = (a: Line, b: Line) => CITIES[a.city].area === CITIES[b.city].area
export const LINES = Object.fromEntries(ALL_LINES.map((l) => [l.id, l])) as Record<LineId, Line>
/** The lines of one city, in map order */
export const linesOf = (city: City) => Object.values(LINES).filter((l) => l.city === city)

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
// and in the announcements ("Change here for GREEN LINE")
for (const l of Object.values(LINES)) {
  for (const s of l.stations) {
    const others = Object.values(LINES).filter((o) => o !== l && sameArea(o, l) && o.stations.some((t) => sameStation(t.name, s.name)))
    if (!others.length) continue
    const city = CITIES[l.city]
    s.note = `Change here for ${others.map((o) => o.name.toUpperCase()).join(' and ')}`
    s.localNote = city.text.changeFor(others.map((o) => o.local.replace(city.text.lineWord, '')))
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
/** The city of the line being played */
export let CITY: CityInfo = CITIES[LINE.city]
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
    .filter((l) => l.id !== LINE.id && sameArea(l, LINE))
    .flatMap((l) => {
      const j = l.stations.findIndex((s) => sameStation(s.name, name))
      return j >= 0 ? [{ line: l, station: j }] : []
    })
}

export function setLine(id: LineId) {
  LINE = LINES[id] ?? LINES.pink
  CITY = CITIES[LINE.city]
  CARS = CITY.cars
  TRAIN_LEN = CARS * CAR_LEN + (CARS - 1) * CAR_GAP
  STATIONS = LINE.stations
  LAST = STATIONS.length - 1
  LIMIT_ZONES = LINE.limits
  SIGNAL_POSITIONS = LINE.signalsUp
  SIGNAL_POSITIONS_DOWN = LINE.signalsDown
  CURVES = LINE.curves
}
