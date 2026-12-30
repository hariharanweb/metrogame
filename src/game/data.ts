import type { Shores } from './water'
import { CITIES, type City, type CityInfo } from './cities'
import { VANDE, VANDE_STATIONS, type VandeLook } from './vande'

export interface Station {
  name: string
  /** Name in the city's own language (Kannada, Tamil, Marathi), as on the in-train and platform boards */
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

/** Line speed, km/h (the boats: 10 knots in Kochi, 20 in Mumbai) */
export let LINE_MAX = 80

export interface LimitZone {
  from: number
  to: number
  kmh: number
}

/** Out of service: no stops, no points, and the line speed is lifted to this (km/h) */
export let OOS_MAX = 150

/** Running direction: 1 = up, towards the line's last station; -1 = down, back to the first */
export type Dir = 1 | -1
/** The station a trip in this direction ends at, and the one it starts from */
export const terminusOf = (dir: Dir) => (dir > 0 ? LAST : 0)
export const originOf = (dir: Dir) => (dir > 0 ? 0 : LAST)

// Train: 6 coaches (137 m) in Bengaluru, 4 (91 m) in Chennai, 6 or 4 in Mumbai and Delhi, 3 (68 m) in Kochi and Gurugram, 2 (45 m) on the monorails; set with the line (setLine)
export let CARS = 6
export const CAR_LEN = 22
export const CAR_GAP = 1
export let TRAIN_LEN = CARS * CAR_LEN + (CARS - 1) * CAR_GAP
const TRAIN_DOORS = [3.2, 8.6, 13.6, 18.6]
const BOAT_DOORS = [5, 15.5]
/** Vande Bharat's coaches have a door near each end; in the two with cabs, one of them is behind the cab */
const VANDE_DOORS = [1.6, CAR_LEN - 1.6]
const VANDE_CAB_DOOR = 7.5 // metres from the tip of the nose
export let DOOR_OFFSETS = TRAIN_DOORS // door centres, metres from a car's rear end

/** The door centres of car k (0 leads), metres from its rear end */
export function carDoors(k: number): number[] {
  if (!LINE.vande) return DOOR_OFFSETS
  return k === 0 ? [VANDE_DOORS[0], CAR_LEN - VANDE_CAB_DOOR] : k === CARS - 1 ? [VANDE_CAB_DOOR, VANDE_DOORS[1]] : VANDE_DOORS
}

/** Platform extent relative to a station's stop mark */
export let PLATFORM_FROM = -140 // 150 m platforms, built for 6 coaches; a boat's jetty is 40 m
export let PLATFORM_TO = 10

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
    for (const o of carDoors(k)) out.push(rear + dir * o)
  }
  return out
}

/** Scheduled running time (s) between two stations */
export function runTime(from: number, to: number): number {
  const d = Math.abs(STATIONS[to].x - STATIONS[from].x)
  // (an express spends most of a minute, more the faster it runs, getting up to speed, slowing for bends and stopping)
  if (LINE.vande) return Math.round(d / ((LINE_MAX - 3) / 3.6) + 0.55 * LINE_MAX - 13.5)
  if (LINE.water) return Math.round(d / ((LINE_MAX - 1.7) / 3.6) + 0.65 * LINE_MAX)
  // short hops never reach the line speed; over longer gaps the train cruises near it for most of the way
  return Math.round(Math.min(d / 13 + 10, d / 20.9 + 34))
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
export type MumLineId = 'mum-blue' | 'mum-yellow' | 'mum-aqua' | 'mum-green' | 'mum-green11' | 'mum-orange' | 'mum-pink' | 'mum-red' | 'mum-gold'
export type CmoLineId = 'cmo-velachery' | 'cmo-kathipara' | 'cmo-vadapalani'
export type MbsLineId =
  | 'mbs-western' | 'mbs-dahanu' | 'mbs-central' | 'mbs-kasara' | 'mbs-khopoli' | 'mbs-harbour' | 'mbs-goregaon'
  | 'mbs-trans' | 'mbs-vashi' | 'mbs-port' | 'mbs-vasai' | 'mbs-roha'
export type DelLineId =
  | 'dm-red'
  | 'dm-yellow'
  | 'dm-blue'
  | 'dm-blue-vaishali'
  | 'dm-green'
  | 'dm-green-kirti'
  | 'dm-violet'
  | 'dm-airport'
  | 'dm-pink'
  | 'dm-magenta'
  | 'dm-magenta-north'
  | 'dm-grey'
export type KocLineId = 'koc-blue' | 'koc-pink'
export type KolLineId = 'kk-blue' | 'kk-green' | 'kk-purple' | 'kk-orange' | 'kk-yellow' | 'kk-pink'
export type PunLineId = 'pune-purple' | 'pune-aqua' | 'pune-pink'
export type GgnLineId = 'gg-rapid' | 'gg-line2' | 'gg-spur'
export type MwmLineId =
  | 'mwm-airport'
  | 'mwm-vashi'
  | 'mwm-vashi-airport'
  | 'mwm-belapur-airport'
  | 'mwm-kalher'
  | 'mwm-vasai'
  | 'mwm-elephanta'
  | 'mwm-mandwa'
  | 'mwm-wharf-mandwa'
  | 'mwm-belapur-elephanta'
  | 'mwm-nerul'
  | 'mwm-esselworld'
  | 'mwm-manori'
  | 'mwm-madh'
export type KwmLineId = 'kwm-vypin' | 'kwm-fort' | 'kwm-mattancherry' | 'kwm-chittoor' | 'kwm-eloor' | 'kwm-kakkanad'
/** The Vande Bharat Express services, by train number */
export type VbLineId = `vb-${string}`
export type LineId = VbLineId | BlrLineId | ChnLineId | ChsLineId | CmoLineId | MumLineId | 'mono' | MbsLineId | DelLineId | KocLineId | KwmLineId | MwmLineId | GgnLineId | KolLineId | PunLineId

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
  /** Colour of the bands along the trains (Chennai: CMRL blue on every line; Kochi: KMRL teal) */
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
  /** The line this is a section or branch of: what boards at other lines' stations call it */
  group?: { name: string; local: string }
  /** Runs astride a concrete beam instead of on rails (the monorails) */
  mono?: boolean
  /** A ferry route: boats on open water, between these shores (the Water Metro) */
  water?: Shores
  /** Where the tunnel passes under a river (metres along the line), lit in blue */
  river?: { from: number; to: number; name: string; local: string }
  /** Shown on the start screen of a line that isn't (all) running yet */
  status?: string
  /** A Vande Bharat Express service: how the real one runs (km, km/h, coaches), and how its train is painted */
  vande?: { number: string; numbers: string; km: number; kmh: number; coaches: number; look: VandeLook }
  /** Coaches per train, where it differs from the rest of the city's */
  cars?: number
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
function autoRoute(st: Station[], seed: number, from = -Infinity, fast = false) {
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
      const L = Math.round(Math.min(fast ? 1200 : 550, room * 0.6))
      const c0 = Math.round(a + (room - L) * rnd())
      const deg = Math.round((4 + rnd() * 22) * (rnd() < 0.5 ? -1 : 1))
      curves.push({ from: c0, to: c0 + L, deg })
      if (Math.abs(deg) >= 18) limits.push({ from: c0, to: c0 + L, kmh: (Math.abs(deg) >= 22 ? 50 : 65) + (fast ? 40 : 0) })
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

/** Southern Railway's EMU green, under cream: the lower half of every suburban train */
export const EMU_GREEN = '#1f5a45'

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
      { accent: '#1f3fd6', livery: EMU_GREEN, soft: '#a9b6f2', ink: '#ffffff' },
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
      { accent: '#e8512a', livery: EMU_GREEN, soft: '#f6b9a5', ink: '#ffffff' },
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
      { accent: '#3fae3a', livery: EMU_GREEN, soft: '#b4e2b1', ink: '#ffffff' },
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
      { accent: '#8a4fc2', livery: EMU_GREEN, soft: '#d4bcec', ink: '#ffffff' },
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
    { accent: '#f2a72b', livery: EMU_GREEN, soft: '#fbd8a0', ink: '#2a1600' },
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

// Mumbai Metro, after the Maha Mumbai Metro network diagram and the line articles on Wikipedia,
// with the Marathi names. Lines that share a colour and run end to end are one line here, as on
// the diagram: Yellow is 2A + 2B, Green 10 + 4A + 4, Orange 5 + 12, Red 9 + 7 + 7A. They include
// the parts still being built or only proposed. Lines 13 and 14 are left out: their stations
// haven't been published in full. Station positions are the real chainages where the articles give
// them (Blue, Pink, Red, most of Yellow, Line 10); the rest are spread over the line's length.

/** [English name, Marathi name, metres along the line, 1 if underground] */
type StopAt = [string, string, number, 1?]
const at = (list: StopAt[]): Station[] => list.map(([name, local, x, u]) => ({ name, local, x, ...(u ? { underground: true } : {}) }))

function route(id: LineId, name: string, local: string, colours: Pick<Line, 'accent' | 'livery' | 'soft' | 'ink'>, stations: Station[], seed: number): LineDef {
  return { id, name, local, ...colours, stations, ...autoRoute(stations, seed), depots: [] }
}

const MUM_LINES: Record<MumLineId, LineDef> = {
  // Blue Line (Line 1), Versova → Ghatkopar: 12 stations, 10.8 km, elevated; the only one with 4-coach trains
  'mum-blue': {
    ...route(
    'mum-blue',
    'Blue Line',
    'निळी मार्गिका',
    { accent: '#1d7fd0', livery: '#1d7fd0', soft: '#a8d0f0', ink: '#ffffff' },
    at([
      ['Versova', 'वर्सोवा', 0],
      ['D N Nagar', 'डी.एन. नगर', 955],
      ['Azad Nagar', 'आझाद नगर', 1751],
      ['Andheri', 'अंधेरी', 3111],
      ['Western Express Highway', 'पश्चिम द्रुतगती महामार्ग', 4118],
      ['Chakala (J. B. Nagar)', 'चकाला (जे.बी. नगर)', 5382],
      ['Airport Road', 'विमानतळ रस्ता', 6107],
      ['Marol Naka', 'मरोळ नाका', 6705],
      ['Saki Naka', 'साकी नाका', 7780],
      ['Asalpha', 'असल्फा', 8903],
      ['Jagruti Nagar', 'जागृती नगर', 9765],
      ['Ghatkopar', 'घाटकोपर', 10821],
    ]),
    701,
    ),
    cars: 4,
  },

  // Yellow Line (Lines 2A and 2B), Dahisar (East) → Mandale: 37 stations, 41.2 km, elevated
  'mum-yellow': route(
    'mum-yellow',
    'Yellow Line',
    'पिवळी मार्गिका',
    { accent: '#f5c518', livery: '#f5c518', soft: '#fbe597', ink: '#2a2000' },
    at([
      ['Dahisar (East)', 'दहिसर (पूर्व)', 0],
      ['Anand Nagar', 'आनंद नगर', 711],
      ['Kandarpada', 'कांदरपाडा', 2423],
      ['Mandapeshwar', 'मंडपेश्वर', 3383],
      ['Eksar', 'एकसर', 4468],
      ['Borivali (West)', 'बोरीवली (पश्चिम)', 5538],
      ['Shimpoli', 'शिंपोली', 6466],
      ['Kandivli (West)', 'कांदिवली (पश्चिम)', 7572],
      ['Dahanukarwadi', 'डहाणूकरवाडी', 8200],
      ['Valnai-Meeth Chowky', 'वळनई-मीठ चौकी', 9536],
      ['Malad (West)', 'मालाड (पश्चिम)', 10846],
      ['Lower Malad', 'लोअर मालाड', 12243],
      ['Bangur Nagar', 'बांगूर नगर', 13183],
      ['Goregaon (West)', 'गोरेगाव (पश्चिम)', 14456],
      ['Oshiwara', 'ओशिवरा', 15469],
      ['Lower Oshiwara', 'लोअर ओशिवरा', 16433],
      ['Andheri (West)', 'अंधेरी (पश्चिम)', 17579],
      ['Hare Ram Hare Krishna Mandir - Juhu', 'हरे राम हरे कृष्ण मंदिर - जुहू', 18638],
      ['Prem Nagar', 'प्रेम नगर', 20303],
      ['Indira Nagar (Vile Parle)', 'इंदिरा नगर (विलेपार्ले)', 20940],
      ['Nanavati Hospital', 'नानावटी रुग्णालय', 21903],
      ['Khira Nagar', 'खिरा नगर', 23509],
      ['Saraswat Nagar', 'सारस्वत नगर', 24466],
      ['National College (Bandra)', 'नॅशनल कॉलेज (वांद्रे)', 25559],
      ['Bandra', 'वांद्रे', 26700],
      ['Income Tax Office', 'आयकर कार्यालय', 28914],
      ['ILFS', 'आयएलएफएस', 30188],
      ['MTNL', 'एमटीएनएल', 30893],
      ['SG Barve Marg', 'एसजी बर्वे मार्ग', 32720],
      ['Kurla (East)', 'कुर्ला (पूर्व)', 33750],
      ['Eastern Express Highway', 'पूर्व द्रुतगती महामार्ग', 34850],
      ['Chembur', 'चेंबूर', 35850],
      ['Diamond Garden', 'डायमंड गार्डन', 36650],
      ['Chhatrapati Shivaji Maharaj Chowk', 'छत्रपती शिवाजी महाराज चौक', 37550],
      ['Deonar', 'देवनार', 38650],
      ['Mankhurd', 'मानखुर्द', 40000],
      ['Maharashtranagar Mandale', 'महाराष्ट्रनगर मंडाळे', 41220],
    ]),
    702,
  ),

  // Aqua Line (Line 3), Aarey JVLR → Cuffe Parade: 27 stations, 33.5 km, underground but for Aarey.
  // The real trains have 8 coaches; the platforms here are built for 6
  'mum-aqua': route(
    'mum-aqua',
    'Aqua Line',
    'ॲक्वा मार्गिका',
    { accent: '#12a5b5', livery: '#12a5b5', soft: '#9fdfe6', ink: '#ffffff' },
    stops([
      ['Aarey JVLR', 'आरे जे.व्ही.एल.आर.'],
      ['SEEPZ', 'सीप्झ', U],
      ['MIDC - Andheri', 'एम.आय.डी.सी. - अंधेरी', U],
      ['Marol Naka', 'मरोळ नाका', U],
      ['CSMI Airport - T2', 'छत्रपती शिवाजी महाराज आं. विमानतळ - T2', U],
      ['Sahar Road', 'सहार रोड', U],
      ['CSMI Airport - T1', 'छत्रपती शिवाजी महाराज आं. विमानतळ - T1', U],
      ['Santacruz Metro', 'सांताक्रुझ मेट्रो', U],
      ['Bandra Colony', 'वांद्रे कॉलनी', U],
      ['Bandra Kurla Complex', 'वांद्रे कुर्ला कॉम्प्लेक्स', U],
      ['Dharavi', 'धारावी', U],
      ['Shitaladevi Mandir', 'शितलादेवी मंदिर', U],
      ['Dadar Metro', 'दादर मेट्रो', U],
      ['Siddhivinayak', 'सिद्धिविनायक', U],
      ['Worli', 'वरळी', U],
      ['Acharya Atre Chowk', 'आचार्य अत्रे चौक', U],
      ['Science Centre', 'विज्ञान केंद्र', U],
      ['Mahalaxmi Metro', 'महालक्ष्मी मेट्रो', U],
      ['Jagannath Shankar Sheth Metro', 'जगन्नाथ शंकरशेठ मेट्रो', U],
      ['Grant Road', 'ग्रँट रोड', U],
      ['Girgaon', 'गिरगाव', U],
      ['Kalbadevi', 'काळबादेवी', U],
      ['CSMT Metro', 'छत्रपती शिवाजी महाराज टर्मिनस मेट्रो', U],
      ['Hutatma Chowk', 'हुतात्मा चौक', U],
      ['Churchgate', 'चर्चगेट', U],
      ['Vidhan Bhavan', 'विधान भवन', U],
      ['Cuffe Parade', 'कफ परेड', U],
    ], 33450, 703),
    753,
  ),

  // Green Line (Lines 10, 4A and 4), Mira Road → Thane → Wadala: 38 stations, 44.6 km
  'mum-green': route(
    'mum-green',
    'Green Line',
    'हिरवी मार्गिका',
    { accent: '#2fa84f', livery: '#2fa84f', soft: '#a9e0b7', ink: '#ffffff' },
    [
    ...at([
      ['Shivaji Chowk (Mira Road)', 'शिवाजी चौक (मिरा रोड)', 0],
      ['Kashimira', 'काशिमिरा', 873],
      ['Varsova Char Phata', 'वर्सोवा चार फाटा', 3558],
      ['Gaimukh Reti Bandar', 'गायमुख रेती बंदर', 7900],
      ['Gaimukh', 'गायमुख', 9371],
      ['Gowniwada', 'गोवनीवाडा', 10811],
    ]),
    ...stops([
      ['Kasarvadavali', 'कासारवडवली'],
      ['Vijay Garden', 'विजय गार्डन'],
      ['Dongripada', 'डोंगरीपाडा'],
      ['Tikuji-ni-wadi', 'टिकूजी-नी-वाडी'],
      ['Manpada (Thane)', 'मानपाडा (ठाणे)'],
      ['Kapurbawdi', 'कापूरबावडी'],
      ['Majiwada', 'माजिवडा'],
      ['Cadbury Junction', 'कॅडबरी जंक्शन'],
      ['Mahapalika Marg', 'महापालिका मार्ग'],
      ['RTO Thane', 'आरटीओ ठाणे'],
      ['Teen Haath Naka (Thane)', 'तीन हात नाका (ठाणे)'],
      ['Mulund Naka', 'मुलुंड नाका'],
      ['Mulund Fire Station', 'मुलुंड अग्निशमन केंद्र'],
      ['Sonapur', 'सोनापूर'],
      ['Shangrila', 'शांग्रीला'],
      ['Bhandup', 'भांडुप'],
      ['Bhandup Mahapalika', 'भांडुप महापालिका'],
      ['Naval Housing', 'नौदल गृहनिर्माण'],
      ['Gandhi Nagar (Kanjurmarg)', 'गांधी नगर (कांजुर मार्ग)'],
      ['Surya Nagar', 'सूर्य नगर'],
      ['Vikhroli', 'विक्रोळी'],
      ['Godrej Company', 'गोदरेज कंपनी'],
      ['Shreyas Cinema', 'श्रेयस सिनेमा'],
      ['Laxmi Nagar (Ghatkopar)', 'लक्ष्मी नगर (घाटकोपर)'],
      ['Pant Nagar', 'पंत नगर'],
      ['Garodia Nagar', 'गरोडिया नगर'],
      ['Amar Mahal Junction', 'अमर महल जंक्शन'],
      ['Siddharth Colony', 'सिद्धार्थ कॉलनी'],
      ['Suman Nagar', 'सुमन नगर'],
      ['Anik Nagar Bus Depot', 'आणिक नगर बस आगार'],
      ['Wadala Truck Terminal', 'वडाळा ट्रक टर्मिनल'],
      ['Bhakti Park (Wadala)', 'भक्ती पार्क (वडाळा)'],
    ], 32320, 704).map((s) => ({ ...s, x: s.x + 12250 })),
    ],
    754,
  ),

  // Line 11, the Green Line's southern extension, Anik Nagar → SPM Circle: 15 stations, 18 km, underground
  'mum-green11': route(
    'mum-green11',
    'Green Line 11',
    'हिरवी ११ मार्गिका',
    { accent: '#1f7f45', livery: '#1f7f45', soft: '#a3d3b5', ink: '#ffffff' },
    stops([
      ['Anik Nagar Bus Depot', 'आणिक नगर बस आगार'],
      ['CGS Colony', 'सीजीएस कॉलनी', U],
      ['Ganesh Nagar', 'गणेश नगर', U],
      ['BPT Hospital', 'बीपीटी हॉस्पिटल', U],
      ['Sewri', 'शिवडी', U],
      ['Hay Bunder', 'गवत बंदर', U],
      ['Coal Bunder', 'कोळसा बंदर', U],
      ['Reay Road', 'रे रोड', U],
      ['Byculla', 'भायखळा', U],
      ['Nagpada Junction', 'नागपाडा जंक्शन', U],
      ['Bhendi Bazaar', 'भेंडी बाजार', U],
      ['Crawford Market', 'क्रॉफर्ड मार्केट', U],
      ['CSMT Metro', 'छत्रपती शिवाजी महाराज टर्मिनस मेट्रो', U],
      ['Horniman Circle', 'हॉर्निमन सर्कल', U],
      ['SPM Circle', 'एस.पी.एम. सर्कल', U],
    ], 18000, 705),
    755,
  ),

  // Orange Line (Lines 5 and 12), Kapurbawdi → Bhiwandi → Kalyan → Amandoot: 34 stations, 45.3 km
  'mum-orange': route(
    'mum-orange',
    'Orange Line',
    'नारिंगी मार्गिका',
    { accent: '#ee7d1e', livery: '#ee7d1e', soft: '#f9c79c', ink: '#2a1300' },
    stops([
      ['Kapurbawdi', 'कापूरबावडी'],
      ['Balkum Naka', 'बाळकुम नाका'],
      ['Kasheli', 'कशेळी'],
      ['Kalher', 'काल्हेर'],
      ['Purna', 'पूर्णा'],
      ['Anjur Phata', 'अंजूर फाटा'],
      ['Dhamankar Naka', 'धामणकर नाका'],
      ['Bhiwandi', 'भिवंडी', U],
      ['Gopal Nagar', 'गोपाळ नगर'],
      ['Temghar', 'टेमघर'],
      ['Rajnouli Village', 'रांजणोली गाव'],
      ['Govegaon MIDC', 'गोवेगाव एमआयडीसी'],
      ['Kongaon', 'कोनगाव'],
      ['Durgadi Fort', 'दुर्गाडी किल्ला'],
      ['Sahajanand Chowk', 'सहजानंद चौक'],
      ['Kalyan Railway Station', 'कल्याण रेल्वे स्थानक'],
      ['Kalyan APMC', 'कल्याण एपीएमसी'],
      ['Ganesh Nagar (Kalyan)', 'गणेश नगर (कल्याण)'],
      ['Pisavali Gaon', 'पिसवली गाव'],
      ['Golavali', 'गोळवली'],
      ['Dombivali MIDC', 'डोंबिवली एमआयडीसी'],
      ['Sagaon', 'सागाव'],
      ['Sonarpada', 'सोनारपाडा'],
      ['Manpada (Dombivali East)', 'मानपाडा (डोंबिवली पूर्व)'],
      ['Hedutane', 'हेदुटणे'],
      ['Kolegaon', 'कोळेगाव'],
      ['Nilaje Gaon', 'निळजे गाव'],
      ['Vadavali', 'वडवली'],
      ['Bale', 'बाळे'],
      ['Waklan', 'वाकळण'],
      ['Turbhe (Taloja)', 'तुर्भे (तळोजा)'], // not the Trans-Harbour Line's Turbhe
      ['Pisarve Depot', 'पिसार्वे आगार'],
      ['Pisarve', 'पिसार्वे'],
      ['Amandoot', 'अमनदूत'],
    ], 45300, 706),
    756,
  ),

  // Pink Line (Line 6), Swami Samarth Nagar → Vikhroli EEH: 13 stations, 13.2 km, elevated
  'mum-pink': route(
    'mum-pink',
    'Pink Line',
    'गुलाबी मार्गिका',
    { accent: '#e86a9c', livery: '#e86a9c', soft: '#f7c0d5', ink: '#2a0a18' },
    at([
      ['Swami Samarth Nagar (Lokhandwala)', 'स्वामी समर्थ नगर (लोखंडवाला)', 0],
      ['Adarsh Nagar', 'आदर्श नगर', 729],
      ['Jogeshwari (West)', 'जोगेश्वरी (पश्चिम)', 1718],
      ['JVLR Junction', 'जेवीएलआर जंक्शन', 2877],
      ['Shyam Nagar', 'श्याम नगर', 3839],
      ['Mahakali Caves', 'महाकाली लेणी', 5387],
      ['SEEPZ Village', 'सीप्झ गाव', 6510],
      ['Saki Vihar Road', 'साकी विहार रोड', 7646],
      ['Rambaug (Powai)', 'रामबाग (पवई)', 8659],
      ['Powai Lake', 'पवई तलाव', 9508],
      ['IIT Powai', 'आयआयटी पवई', 10572],
      ['Kanjurmarg (West)', 'कांजूरमार्ग (पश्चिम)', 12230],
      ['Vikhroli EEH', 'विक्रोळी इइएच', 13204],
    ]),
    707,
  ),

  // Red Line (Lines 9, 7 and 7A), Subhash Chandra Bose Stadium → Airport T2: 23 stations, 27 km
  'mum-red': route(
    'mum-red',
    'Red Line',
    'लाल मार्गिका',
    { accent: '#d8322f', livery: '#d8322f', soft: '#f3aaa8', ink: '#ffffff' },
    at([
      ['Subhash Chandra Bose Stadium', 'सुभाषचंद्र बोस स्टेडियम', 0],
      ['Shahid Bhagat Singh Garden', 'शहीद भगतसिंग गार्डन', 639],
      ['Deepak Hospital (Medtiya Nagar)', 'दीपक हॉस्पिटल (मेडतिया नगर)', 2071],
      ['Sai Baba Nagar', 'साई बाबा नगर', 3318],
      ['Kashigaon', 'काशिगाव', 4618],
      ['Miragaon', 'मिरागाव', 5538],
      ['Pandurang Wadi', 'पांडुरंगवाडी', 6339],
      ['Dahisar (East)', 'दहिसर (पूर्व)', 8335],
      ['Ovaripada', 'ओवरीपाडा', 9475],
      ['Rashtriya Udyan', 'राष्ट्रीय उद्यान', 10483],
      ['Devipada', 'देवीपाडा', 11610],
      ['Magathane', 'मागाठाणे', 12432],
      ['Poisar', 'पोईसर', 14160],
      ['Akurli', 'आकुर्ली', 14784],
      ['Kurar', 'कुरार', 15792],
      ['Dindoshi', 'दिंडोशी', 16680],
      ['Aarey', 'आरे', 17760],
      ['Goregaon (East)', 'गोरेगाव (पूर्व)', 20078],
      ['Jogeshwari (East)', 'जोगेश्वरी (पूर्व)', 21446],
      ['Mogra', 'मोगरा', 22630],
      ['Gundavali', 'गुंदवली', 23860],
      ['Airport Colony', 'विमानतळ वसाहत', 24900],
      ['CSMI Airport - T2', 'छत्रपती शिवाजी महाराज आं. विमानतळ - T2', 27030, U],
    ]),
    708,
  ),

  // Gold Line (Line 8), Airport T2 → Navi Mumbai Airport: 20 stations, 35 km
  'mum-gold': route(
    'mum-gold',
    'Gold Line',
    'सोनेरी मार्गिका',
    { accent: '#b8860b', livery: '#b8860b', soft: '#e6cf95', ink: '#ffffff' },
    stops([
      ['CSMI Airport - T2', 'छत्रपती शिवाजी महाराज आं. विमानतळ - T2', U],
      ['Phoenix Mall', 'फिनिक्स मॉल', U],
      ['SG Barve Marg', 'एसजी बर्वे मार्ग', U],
      ['Kurla', 'कुर्ला', U],
      ['Lokmanya Tilak Terminus', 'लोकमान्य टिळक टर्मिनस', U],
      ['Garodia Nagar', 'गरोडिया नगर', U],
      ['Baiganwadi', 'बैगनवाडी'],
      ['Mankhurd', 'मानखुर्द'],
      ['ISBT', 'आयएसबीटी'],
      ['Vashi', 'वाशी'],
      ['Sanpada', 'सानपाडा'],
      ['Juinagar', 'जुईनगर'],
      ['LP', 'एल.पी.'],
      ['Nerul', 'नेरुळ'],
      ['Seawoods', 'सीवूड्स'],
      ['Apollo', 'अपोलो'],
      ['Sagar Sangam', 'सागर संगम'],
      ['Targhar', 'तरघर'],
      ['Navi Mumbai International Airport West', 'नवी मुंबई आंतरराष्ट्रीय विमानतळ पश्चिम'],
      ['Navi Mumbai International Airport T2', 'नवी मुंबई आंतरराष्ट्रीय विमानतळ टर्मिनल २'],
    ], 35000, 709),
    759,
  ),
}

// Depots. A depot on another line (near: '') sends its trains here but isn't beside this one
const MUM_DEPOTS: Record<MumLineId, Depot[]> = {
  'mum-blue': [{ name: 'Four Bungalows Depot', local: 'चार बंगला आगार', near: 'Azad Nagar' }],
  'mum-yellow': [
    { name: 'Charkop Depot', local: 'चारकोप आगार', near: 'Valnai-Meeth Chowky' },
    { name: 'Mandale Depot', local: 'मंडाळे आगार', near: 'Maharashtranagar Mandale' },
  ],
  'mum-aqua': [{ name: 'Aarey Depot', local: 'आरे आगार', near: 'Aarey JVLR' }],
  'mum-green': [{ name: 'Mogharpada Depot', local: 'मोघरपाडा आगार', near: 'Gowniwada' }],
  'mum-green11': [{ name: 'Mogharpada Depot', local: 'मोघरपाडा आगार', near: '' }],
  'mum-orange': [{ name: 'Kasheli Depot', local: 'कशेळी आगार', near: 'Kasheli' }],
  'mum-pink': [{ name: 'Kanjurmarg Depot', local: 'कांजूरमार्ग आगार', near: 'IIT Powai' }],
  'mum-red': [
    { name: 'Bhayandar Depot', local: 'भाईंदर आगार', near: 'Shahid Bhagat Singh Garden' },
    { name: 'Charkop Depot', local: 'चारकोप आगार', near: '' },
  ],
  'mum-gold': [],
}

// Mumbai Monorail, Chembur → Sant Gadge Maharaj Chowk (Jacob Circle): 17 stations, 19.5 km, elevated
// throughout, after its Wikipedia article (services have been suspended since September 2025).
// Only the total length is published, so the stations are spread over it. Coloured as on the
// Maha Mumbai Metro network diagram.
const MONO_LINE: LineDef = {
  ...line(
    'mono',
    'Monorail',
    'मोनोरेल',
    { accent: '#ee8f4e', livery: '#ee8f4e', soft: '#f9d2b6', ink: '#2a1200' },
    [
      ['Chembur', 'चेंबूर'],
      ['VNP and RC Marg Junction', 'व्ही.एन.पी. आणि आर.सी. मार्ग जंक्शन'],
      ['Fertiliser Township', 'फर्टिलायझर टाउनशिप'],
      ['Bharat Petroleum', 'भारत पेट्रोलियम'],
      ['Mysore Colony', 'म्हैसूर कॉलनी'],
      ['Bhakti Park', 'भक्ती पार्क'],
      ['Wadala Depot', 'वडाळा डेपो'],
      ['Guru Tegh Bahadur Nagar', 'गुरु तेग बहादूर नगर'],
      ['Antop Hill', 'अँटॉप हिल'],
      ['Acharya Atre Nagar', 'आचार्य अत्रे नगर'],
      ['Wadala Bridge', 'वडाळा ब्रिज'],
      ['Dadar (East)', 'दादर (पूर्व)'],
      ['Naigaon (Dadar)', 'नायगाव (दादर)'], // not the Western Line's Naigaon, by Vasai
      ['Ambedkar Nagar', 'आंबेडकर नगर'],
      ['Mint Colony', 'मिंट कॉलनी'],
      ['Lower Parel', 'लोअर परळ'],
      ['Sant Gadge Maharaj Chowk', 'संत गाडगे महाराज चौक'],
    ],
    19540,
    809,
  ),
  mono: true,
}

// Mumbai Suburban Railway, after its Wikipedia articles: Western and Central Railway's locals, all
// 25 kV AC and at ground level here. The longest corridors are split where the services themselves
// divide (Virar, Kalyan, Wadala Road, Turbhe, Panvel). The Central Line's stations are at their published
// distances (to the kilometre); the others are spread over each line's length, which for the Harbour,
// Trans-Harbour and Vasai Road - Roha sections is an estimate. The Panvel - Karjat corridor (being
// built) and the Matheran hill railway are left out.

/** The purple of Mumbai's purple-and-white EMUs */
export const MUMBAI_EMU = '#6b2c91'

// stretches that more than one service runs over
const HARBOUR_SOUTH: Stop[] = [
  ['Chhatrapati Shivaji Maharaj Terminus', 'छत्रपती शिवाजी महाराज टर्मिनस'],
  ['Masjid', 'मशीद'],
  ['Sandhurst Road', 'सँडहर्स्ट रोड'],
  ['Dockyard Road', 'डॉकयार्ड रोड'],
  ['Reay Road', 'रे रोड'],
  ['Cotton Green', 'कॉटन ग्रीन'],
  ['Sewri', 'शिवडी'],
  ['Wadala Road', 'वडाळा रोड'],
]
const NAVI_MUMBAI: Stop[] = [
  ['Nerul', 'नेरूळ'],
  ['Seawoods-Darave-Karave', 'सीवूड्स-दारावे-करावे'],
  ['CBD Belapur', 'सीबीडी बेलापूर'],
  ['Kharghar', 'खारघर'],
  ['Mansarovar', 'मानसरोवर'],
  ['Khandeshwar', 'खांदेश्वर'],
  ['Panvel', 'पनवेल'],
]
const TRANS_HARBOUR: Stop[] = [
  ['Thane', 'ठाणे'],
  ['Digha Gaon', 'दिघा गाव'],
  ['Airoli', 'ऐरोली'],
  ['Rabale', 'रबाळे'],
  ['Ghansoli', 'घणसोली'],
  ['Koparkhairane', 'कोपरखैरणे'],
  ['Turbhe', 'तुर्भे'],
]

const WESTERN = { name: 'Western Line', local: 'पश्चिम मार्गिका' }
const CENTRAL = { name: 'Central Line', local: 'मध्य मार्गिका' }
const HARBOUR = { name: 'Harbour Line', local: 'हार्बर मार्गिका' }
const TRANS_HARBOUR_LINE = { name: 'Trans-Harbour Line', local: 'ट्रान्स-हार्बर मार्गिका' }
const VASAI_ROHA = { name: 'Vasai Road-Roha Line', local: 'वसई रोड-रोहा मार्गिका' }

const MBS_LINES: Record<MbsLineId, LineDef> = {
  // Western Line, Churchgate → Virar: 29 stations, 60 km
  'mbs-western': {
    ...route(
      'mbs-western',
      'Western Line',
      'पश्चिम मार्गिका',
      { accent: '#c8372d', livery: MUMBAI_EMU, soft: '#f0aca6', ink: '#ffffff' },
      stops([
        ['Churchgate', 'चर्चगेट'],
        ['Marine Lines', 'मरीन लाइन्स'],
        ['Charni Road', 'चर्नी रोड'],
        ['Grant Road', 'ग्रँट रोड'],
        ['Mumbai Central', 'मुंबई सेंट्रल'],
        ['Mahalaxmi', 'महालक्ष्मी'],
        ['Lower Parel', 'लोअर परळ'],
        ['Prabhadevi', 'प्रभादेवी'],
        ['Dadar', 'दादर'],
        ['Matunga Road', 'माटुंगा रोड'],
        ['Mahim Junction', 'माहिम जंक्शन'],
        ['Bandra', 'वांद्रे'],
        ['Khar Road', 'खार रोड'],
        ['Santacruz', 'सांताक्रुझ'],
        ['Vile Parle', 'विलेपार्ले'],
        ['Andheri', 'अंधेरी'],
        ['Jogeshwari', 'जोगेश्वरी'],
        ['Ram Mandir', 'राम मंदिर'],
        ['Goregaon', 'गोरेगाव'],
        ['Malad', 'मालाड'],
        ['Kandivli', 'कांदिवली'],
        ['Borivali', 'बोरीवली'],
        ['Dahisar', 'दहिसर'],
        ['Mira Road', 'मीरा रोड'],
        ['Bhayandar', 'भाईंदर'],
        ['Naigaon', 'नायगाव'],
        ['Vasai Road', 'वसई रोड'],
        ['Nallasopara', 'नालासोपारा'],
        ['Virar', 'विरार'],
      ], 60000, 901),
      951,
    ),
    group: WESTERN,
    atGrade: true,
  },
  // The Western Line beyond Virar, to Dahanu Road: 9 stations, 63.8 km
  'mbs-dahanu': {
    ...route(
      'mbs-dahanu',
      'Western (Dahanu)',
      'पश्चिम (डहाणू) मार्गिका',
      { accent: '#e0705f', livery: MUMBAI_EMU, soft: '#f7c6bd', ink: '#2a0a05' },
      stops([
        ['Virar', 'विरार'],
        ['Vaitarna', 'वैतरणा'],
        ['Saphale', 'सफाळे'],
        ['Kelve Road', 'केळवे रोड'],
        ['Palghar', 'पालघर'],
        ['Umroli', 'उमरोळी'],
        ['Boisar', 'बोईसर'],
        ['Vangaon', 'वाणगाव'],
        ['Dahanu Road', 'डहाणू रोड'],
      ], 63800, 902),
      952,
    ),
    group: WESTERN,
    atGrade: true,
  },
  // Central Line, CSMT → Kalyan: 26 stations, 54 km
  'mbs-central': {
    ...route(
      'mbs-central',
      'Central Line',
      'मध्य मार्गिका',
      { accent: '#1f5fbf', livery: MUMBAI_EMU, soft: '#a9c6ee', ink: '#ffffff' },
      at([
        ['Chhatrapati Shivaji Maharaj Terminus', 'छत्रपती शिवाजी महाराज टर्मिनस', 0],
        ['Masjid', 'मशीद', 1000],
        ['Sandhurst Road', 'सँडहर्स्ट रोड', 2000],
        ['Byculla', 'भायखळा', 4000],
        ['Chinchpokli', 'चिंचपोकळी', 5000],
        ['Currey Road', 'करी रोड', 6000],
        ['Parel', 'परळ', 8000],
        ['Dadar', 'दादर', 9000],
        ['Matunga', 'माटुंगा', 11000],
        ['Sion', 'शीव', 13000],
        ['Kurla', 'कुर्ला', 15000],
        ['Vidyavihar', 'विद्याविहार', 18000],
        ['Ghatkopar', 'घाटकोपर', 21000],
        ['Vikhroli', 'विक्रोळी', 23000],
        ['Kanjur Marg', 'कांजुर मार्ग', 25000],
        ['Bhandup', 'भांडुप', 26000],
        ['Nahur', 'नाहूर', 28000],
        ['Mulund', 'मुलुंड', 32000],
        ['Thane', 'ठाणे', 34000],
        ['Kalwa', 'कळवा', 36000],
        ['Mumbra', 'मुंब्रा', 40000],
        ['Diva Junction', 'दिवा जंक्शन', 43000],
        ['Kopar', 'कोपर', 47000],
        ['Dombivli', 'डोंबिवली', 48000],
        ['Thakurli', 'ठाकुर्ली', 50000],
        ['Kalyan Junction', 'कल्याण जंक्शन', 54000],
      ]),
      953,
    ),
    group: CENTRAL,
    atGrade: true,
  },
  // Central Line, Kalyan → Kasara, up to the foot of the Thal Ghat: 12 stations, 67 km
  'mbs-kasara': {
    ...route(
      'mbs-kasara',
      'Central (Kasara)',
      'मध्य (कसारा) मार्गिका',
      { accent: '#4a8be0', livery: MUMBAI_EMU, soft: '#bfd8f7', ink: '#ffffff' },
      stops([
        ['Kalyan Junction', 'कल्याण जंक्शन'],
        ['Shahad', 'शहाड'],
        ['Ambivli', 'आंबिवली'],
        ['Titwala', 'टिटवाळा'],
        ['Khadavli', 'खडावली'],
        ['Vasind', 'वाशिंद'],
        ['Asangaon', 'आसनगाव'],
        ['Atgaon', 'आटगाव'],
        ['Thansit', 'तानशेत'],
        ['Khardi', 'खर्डी'],
        ['Umbermali', 'उंबरमाळी'],
        ['Kasara', 'कसारा'],
      ], 67000, 904),
      954,
    ),
    group: CENTRAL,
    atGrade: true,
  },
  // Central Line, Kalyan → Karjat → Khopoli: 16 stations, 61 km
  'mbs-khopoli': {
    ...route(
      'mbs-khopoli',
      'Central (Khopoli)',
      'मध्य (खोपोली) मार्गिका',
      { accent: '#2b9bb8', livery: MUMBAI_EMU, soft: '#aadcea', ink: '#ffffff' },
      stops([
        ['Kalyan Junction', 'कल्याण जंक्शन'],
        ['Vithalwadi', 'विठ्ठलवाडी'],
        ['Ulhasnagar', 'उल्हासनगर'],
        ['Ambarnath', 'अंबरनाथ'],
        ['Chikhloli', 'चिखलोली'],
        ['Badlapur', 'बदलापूर'],
        ['Vangani', 'वांगणी'],
        ['Shelu', 'शेलू'],
        ['Neral Junction', 'नेरळ जंक्शन'],
        ['Bhivpuri Road', 'भिवपुरी रोड'],
        ['Karjat', 'कर्जत'],
        ['Palasdhari', 'पळसधरी'],
        ['Kelavli', 'केळवली'],
        ['Dolavli', 'डोळवली'],
        ['Lowjee', 'लौजी'],
        ['Khopoli', 'खोपोली'],
      ], 61000, 905),
      955,
    ),
    group: CENTRAL,
    atGrade: true,
  },
  // Harbour Line, CSMT → Panvel: 25 stations, about 49 km
  'mbs-harbour': {
    ...route(
      'mbs-harbour',
      'Harbour Line',
      'हार्बर मार्गिका',
      { accent: '#2e9150', livery: MUMBAI_EMU, soft: '#a8dcb9', ink: '#ffffff' },
      stops([
        ...HARBOUR_SOUTH,
        ['Guru Tegh Bahadur Nagar', 'गुरु तेग बहादूर नगर'],
        ['Chunabhatti', 'चुनाभट्टी'],
        ['Kurla', 'कुर्ला'],
        ['Tilak Nagar', 'टिळक नगर'],
        ['Chembur', 'चेंबूर'],
        ['Govandi', 'गोवंडी'],
        ['Mankhurd', 'मानखुर्द'],
        ['Vashi', 'वाशी'],
        ['Sanpada', 'सानपाडा'],
        ['Juinagar', 'जुईनगर'],
        ...NAVI_MUMBAI,
      ], 49000, 906),
      956,
    ),
    group: HARBOUR,
    atGrade: true,
  },
  // Harbour Line, CSMT → Goregaon: 18 stations, about 27 km
  'mbs-goregaon': {
    ...route(
      'mbs-goregaon',
      'Harbour (Goregaon)',
      'हार्बर (गोरेगाव) मार्गिका',
      { accent: '#6bb06a', livery: MUMBAI_EMU, soft: '#c6e6c5', ink: '#0b260b' },
      stops([
        ...HARBOUR_SOUTH,
        ["King's Circle", 'किंग्ज सर्कल'],
        ['Mahim Junction', 'माहिम जंक्शन'],
        ['Bandra', 'वांद्रे'],
        ['Khar Road', 'खार रोड'],
        ['Santacruz', 'सांताक्रुझ'],
        ['Vile Parle', 'विलेपार्ले'],
        ['Andheri', 'अंधेरी'],
        ['Jogeshwari', 'जोगेश्वरी'],
        ['Ram Mandir', 'राम मंदिर'],
        ['Goregaon', 'गोरेगाव'],
      ], 27000, 907),
      957,
    ),
    group: HARBOUR,
    atGrade: true,
  },
  // Trans-Harbour Line, Thane → Panvel: 15 stations, about 35 km
  'mbs-trans': {
    ...route(
      'mbs-trans',
      'Trans-Harbour Line',
      'ट्रान्स-हार्बर मार्गिका',
      { accent: '#8a5a2b', livery: MUMBAI_EMU, soft: '#e0c4a5', ink: '#ffffff' },
      stops([...TRANS_HARBOUR, ['Juinagar', 'जुईनगर'], ...NAVI_MUMBAI], 35000, 908),
      958,
    ),
    group: TRANS_HARBOUR_LINE,
    atGrade: true,
  },
  // Trans-Harbour Line, Thane → Vashi: 9 stations, about 18 km
  'mbs-vashi': {
    ...route(
      'mbs-vashi',
      'Trans-Harbour (Vashi)',
      'ट्रान्स-हार्बर (वाशी) मार्गिका',
      { accent: '#b98545', livery: MUMBAI_EMU, soft: '#edd6b8', ink: '#2a1800' },
      stops([...TRANS_HARBOUR, ['Sanpada', 'सानपाडा'], ['Vashi', 'वाशी']], 18000, 909),
      959,
    ),
    group: TRANS_HARBOUR_LINE,
    atGrade: true,
  },
  // Port Line, Nerul → Uran: 10 stations, 26.7 km (its other arm starts at CBD Belapur)
  'mbs-port': {
    ...route(
      'mbs-port',
      'Port Line',
      'पोर्ट मार्गिका',
      { accent: '#5b4bb5', livery: MUMBAI_EMU, soft: '#c5bdee', ink: '#ffffff' },
      stops([
        ...NAVI_MUMBAI.slice(0, 2),
        ['Targhar', 'तरघर'],
        ['Bamandongri', 'बामणडोंगरी'],
        ['Kharkopar', 'खारकोपर'],
        ['Gavan', 'गव्हाण'],
        ['Shematikhar', 'शेमटीखार'],
        ['Nhava Sheva', 'न्हावा शेवा'],
        ['Dronagiri', 'द्रोणागिरी'],
        ['Uran', 'उरण'],
      ], 26700, 910),
      960,
    ),
    atGrade: true,
  },
  // Vasai Road - Roha line as far as Panvel: 13 stations, about 68 km
  'mbs-vasai': {
    ...route(
      'mbs-vasai',
      'Vasai Road-Panvel',
      'वसई रोड-पनवेल मार्गिका',
      { accent: '#a63d7c', livery: MUMBAI_EMU, soft: '#e8b6d2', ink: '#ffffff' },
      stops([
        ['Vasai Road', 'वसई रोड'],
        ['Juchandra', 'जुचंद्र'],
        ['Kaman Road', 'कामण रोड'],
        ['Kharbao', 'खारबाव'],
        ['Bhiwandi Road', 'भिवंडी रोड'],
        ['Kopar', 'कोपर'],
        ['Diva Junction', 'दिवा जंक्शन'],
        ['Dativali', 'दातिवली'],
        ['Nilaje', 'निळजे'],
        ['Taloje Panchnand', 'तळोजे पांचनंद'],
        ['Navde Road', 'नावडे रोड'],
        ['Kalamboli', 'कळंबोली'],
        ['Panvel', 'पनवेल'],
      ], 68000, 911),
      961,
    ),
    group: VASAI_ROHA,
    atGrade: true,
  },
  // Vasai Road - Roha line, Panvel → Roha: 11 stations, about 75 km
  'mbs-roha': {
    ...route(
      'mbs-roha',
      'Panvel-Roha',
      'पनवेल-रोहा मार्गिका',
      { accent: '#d0699f', livery: MUMBAI_EMU, soft: '#f2c8dd', ink: '#2a0818' },
      stops([
        ['Panvel', 'पनवेल'],
        ['Somatne', 'सोमाटणे'],
        ['Rasayani', 'रसायनी'],
        ['Apta', 'आपटा'],
        ['Jite', 'जिते'],
        ['Hamrapur', 'हमरापूर'],
        ['Pen', 'पेण'],
        ['Kasu', 'कासू'],
        ['Nagothane', 'नागोठणे'],
        ['Nidi', 'निडी'],
        ['Roha', 'रोहा'],
      ], 75000, 912),
      962,
    ),
    group: VASAI_ROHA,
    atGrade: true,
  },
}

// EMU car sheds
const MBS_DEPOTS: Record<MbsLineId, Depot[]> = {
  'mbs-western': [
    { name: 'Mumbai Central Car Shed', local: 'मुंबई सेंट्रल कारशेड', near: 'Mumbai Central' },
    { name: 'Kandivli Car Shed', local: 'कांदिवली कारशेड', near: 'Kandivli' },
    { name: 'Virar Car Shed', local: 'विरार कारशेड', near: 'Nallasopara' },
  ],
  'mbs-dahanu': [{ name: 'Virar Car Shed', local: 'विरार कारशेड', near: '' }],
  'mbs-central': [
    { name: 'Kurla Car Shed', local: 'कुर्ला कारशेड', near: 'Kurla' },
    { name: 'Kalwa Car Shed', local: 'कळवा कारशेड', near: 'Kalwa' },
  ],
  'mbs-kasara': [{ name: 'Kalwa Car Shed', local: 'कळवा कारशेड', near: '' }],
  'mbs-khopoli': [{ name: 'Kalwa Car Shed', local: 'कळवा कारशेड', near: '' }],
  'mbs-harbour': [{ name: 'Sanpada Car Shed', local: 'सानपाडा कारशेड', near: 'Sanpada' }],
  'mbs-goregaon': [{ name: 'Kurla Car Shed', local: 'कुर्ला कारशेड', near: '' }],
  'mbs-trans': [{ name: 'Sanpada Car Shed', local: 'सानपाडा कारशेड', near: '' }],
  'mbs-vashi': [{ name: 'Sanpada Car Shed', local: 'सानपाडा कारशेड', near: 'Sanpada' }],
  'mbs-port': [],
  'mbs-vasai': [],
  'mbs-roha': [],
}

// Chennai Monorail, after its Wikipedia article: never built. These are the three corridors (57 km) of
// the plan as revised in 2012, before the metro took their place; the stops are the ones the article names for each
// (11 of the 14 planned on the Vandalur line, 11 of 12 on the Vadapalani line), spread over its length.
const CHENNAI_MONORAIL = { name: 'Monorail', local: 'மோனோரெயில் வழித்தடம்' }
const POONAMALLEE_SHARED: Stop[] = [
  ['Poonamallee', 'பூந்தமல்லி'],
  ['Karayanchavadi', 'கரையான்சாவடி'],
  ['Kumananchavadi', 'குமணன்சாவடி'],
]

const CMO_LINES: Record<CmoLineId, LineDef> = {
  // Vandalur → Velachery: 23 km
  'cmo-velachery': {
    ...line(
      'cmo-velachery',
      'Velachery Line',
      'வேளச்சேரி வழித்தடம்',
      { accent: '#0f9a8f', livery: '#0f9a8f', soft: '#a3ddd8', ink: '#ffffff' },
      [
        ['Vandalur', 'வண்டலூர்'],
        ['Perungalathur', 'பெருங்களத்தூர்'],
        ['Irumbuliyur', 'இரும்புலியூர்'],
        ['Tambaram East', 'தாம்பரம் கிழக்கு'],
        ['Selaiyur Camp Road', 'சேலையூர் கேம்ப் ரோடு'],
        ['Sembakkam', 'செம்பாக்கம்'],
        ['Gowriwakkam', 'கௌரிவாக்கம்'],
        ['Medavakkam', 'மேடவாக்கம்'],
        ['Pallikaranai', 'பள்ளிக்கரணை'],
        ['Narayanapuram', 'நாராயணபுரம்'],
        ['Velachery', 'வேளச்சேரி'],
      ],
      23000,
      1001,
    ),
    group: CHENNAI_MONORAIL,
    mono: true,
  },
  // Poonamallee → Kathipara Junction: 16 km
  'cmo-kathipara': {
    ...line(
      'cmo-kathipara',
      'Kathipara Line',
      'கத்திப்பாரா வழித்தடம்',
      { accent: '#e2672b', livery: '#e2672b', soft: '#f7c3a8', ink: '#ffffff' },
      [
        ...POONAMALLEE_SHARED,
        ['Kattupakkam', 'காட்டுப்பாக்கம்'],
        ['Iyyappanthangal', 'ஐயப்பன்தாங்கல்'],
        ['SRMC Hospital', 'எஸ்.ஆர்.எம்.சி மருத்துவமனை'],
        ['Porur', 'போரூர்'],
        ['Ramapuram', 'ராமாபுரம்'],
        ['Nandambakkam', 'நந்தம்பாக்கம்'],
        ['Butt Road', 'பட் சாலை'],
        ['Kathipara Junction', 'கத்திப்பாரா சந்திப்பு'],
      ],
      16000,
      1002,
    ),
    group: CHENNAI_MONORAIL,
    mono: true,
  },
  // Poonamallee → Vadapalani Junction: 18 km
  'cmo-vadapalani': {
    ...line(
      'cmo-vadapalani',
      'Vadapalani Line',
      'வடபழனி வழித்தடம்',
      { accent: '#7a4bc0', livery: '#7a4bc0', soft: '#d2c0ee', ink: '#ffffff' },
      [
        ...POONAMALLEE_SHARED,
        ['Velappanchavadi', 'வேலப்பன்சாவடி'],
        ['Vanagaram', 'வானகரம்'],
        ['Maduravoyal', 'மதுரவாயல்'],
        ['Alapakkam', 'ஆலப்பாக்கம்'],
        ['Porur', 'போரூர்'],
        ['Valasaravakkam', 'வளசரவாக்கம்'],
        ['Virugambakkam', 'விருகம்பாக்கம்'],
        ['Vadapalani Junction', 'வடபழனி சந்திப்பு'],
      ],
      18000,
      1003,
    ),
    group: CHENNAI_MONORAIL,
    mono: true,
  },
}

// Depots were planned at Poonamallee and Vadapalani; none was named for the Velachery line
const POONAMALLEE_MONO: Depot = { name: 'Poonamallee Depot', local: 'பூந்தமல்லி பணிமனை', near: 'Poonamallee' }
const CMO_DEPOTS: Record<CmoLineId, Depot[]> = {
  'cmo-velachery': [],
  'cmo-kathipara': [POONAMALLEE_MONO],
  'cmo-vadapalani': [POONAMALLEE_MONO, { name: 'Vadapalani Depot', local: 'வடபழனி பணிமனை', near: 'Vadapalani Junction' }],
}

// Delhi Metro, after the station tables of its lines' Wikipedia articles (December 2026): the stations
// that are open, their Hindi names and which are underground. The spacing is worked out from the
// stations' coordinates, scaled to each line's published length; stations whose articles give no
// coordinates are spread evenly between their neighbours. Real Red, Yellow and Blue Line trains have
// up to 8 coaches; the platforms here are built for 6. The few stations at ground level are built
// raised like their neighbours. The branches (Vaishali, Kirti Nagar) and the Magenta Line's separate
// northern section run as lines of their own; the Pink Line goes all the way round its ring, calling
// at Maujpur - Babarpur twice, and on to Shiv Vihar.
const DM_BLUE = { name: 'Blue Line', local: 'ब्लू लाइन' }
const DM_GREEN = { name: 'Green Line', local: 'ग्रीन लाइन' }
const DM_MAGENTA = { name: 'Magenta Line', local: 'मैजेंटा लाइन' }

const DEL_LINES: Record<DelLineId, LineDef> = {
  // Red Line, Shaheed Sthal (New Bus Adda) → Rithala: 29 stations, 34.5 km
  'dm-red': {
    ...route(
      'dm-red',
      'Red Line',
      'रेड लाइन',
      { accent: '#e0252b', livery: '#e0252b', soft: '#f3a5a8', ink: '#ffffff' },
      at([
        ['Shaheed Sthal (New Bus Adda)', 'शहीद स्थल (न्यू बस अड्डा)', 0],
        ['Hindon River', 'हिंडन रिवर', 993],
        ['Arthala', 'अर्थला', 2555],
        ['Mohan Nagar', 'मोहन नगर', 3384],
        ['Shyam Park', 'श्याम पार्क', 4728],
        ['Major Mohit Sharma Rajendra Nagar', 'मेजर मोहित शर्मा राजेन्द्र नगर', 6034],
        ['Raj Bagh', 'राज बाग़', 7242],
        ['Shaheed Nagar', 'शहीद नगर', 8565],
        ['Dilshad Garden', 'दिलशाद गार्डन', 9834],
        ['Jhilmil', 'झिलमिल', 10762],
        ['Mansarovar Park', 'मानसरोवर पार्क', 11887],
        ['Shahdara', 'शाहदरा', 13114],
        ['Welcome', 'वेलकम', 14363],
        ['Seelampur', 'सीलमपुर', 15550],
        ['Shastri Park', 'शास्त्री पार्क', 17273],
        ['Kashmere Gate', 'कश्मीरी गेट', 19555],
        ['Tis Hazari', 'तीस हज़ारी', 20742],
        ['Pulbangash', 'पुलबंगश', 21728],
        ['Pratap Nagar', 'प्रताप नगर', 22575],
        ['Shastri Nagar', 'शास्त्री नगर', 24374],
        ['Inderlok', 'इंद्रलोक', 25622],
        ['Kanhaiya Nagar', 'कन्हैया नगर', 26823],
        ['Keshav Puram', 'केशव पुरम', 27648],
        ['Netaji Subhash Place', 'नेताजी सुभाष प्लेस', 28912],
        ['Kohat Enclave', 'कोहाट एन्क्लेव', 30144],
        ['Madhuban Chowk', 'मधुबन चौक', 31204],
        ['Rohini', 'रोहिणी', 32058],
        ['Dr. Baba Saheb Ambedkar Hospital', 'डॉ. बाबा साहेब अम्बेडकर अस्पताल', 33440],
        ['Rithala', 'रिठाला', 34550],
      ]),
      901,
    ),
  },

  // Yellow Line, Samaypur Badli → Millennium City Centre Gurugram: 37 stations, 49.0 km
  'dm-yellow': {
    ...route(
      'dm-yellow',
      'Yellow Line',
      'येलो लाइन',
      { accent: '#f7c600', livery: '#f7c600', soft: '#fbe48a', ink: '#2a2000' },
      at([
        ['Samaypur Badli', 'समयपुर बादली', 0],
        ['Rohini Sector 18, 19', 'रोहिणी सेक्टर 18, 19', 838],
        ['Haiderpur Badli Mor', 'हैदरपुर बादली मोड़', 2235],
        ['Jahangirpuri', 'जहांगीरपुरी', 3753],
        ['Adarsh Nagar', 'आदर्श नगर', 5122],
        ['Azadpur', 'आज़ादपुर', 6614],
        ['Model Town', 'मॉडल टाउन', 8170],
        ['Guru Tegh Bahadur Nagar', 'गुरु तेग बहादुर नगर', 9651, U],
        ['Vishwavidyalaya', 'विश्वविद्यालय', 10643, U],
        ['Vidhan Sabha', 'विधान सभा', 11635, U],
        ['Civil Lines', 'सिविल लाइन्स', 12898, U],
        ['Kashmere Gate', 'कश्मीरी गेट', 14162, U],
        ['Chandni Chowk', 'चाँदनी चौक', 15238, U],
        ['Chawri Bazar', 'चावड़ी बाज़ार', 16313, U],
        ['New Delhi', 'नई दिल्ली', 17327, U],
        ['Rajiv Chowk', 'राजीव चौक', 18470, U],
        ['Patel Chowk', 'पटेल चौक', 19881, U],
        ['Central Secretariat', 'केन्द्रीय सचिवालय', 20863, U],
        ['Seva Teerth', 'सेवा तीर्थ', 21901, U],
        ['Lok Kalyan Marg', 'लोक कल्याण मार्ग', 22940, U],
        ['Jor Bagh', 'जोर बाग़', 24326, U],
        ['Dilli Haat - INA', 'दिल्ली हाट - आईएनए', 25721, U],
        ['AIIMS', 'एम्स', 26718, U],
        ['Green Park', 'ग्रीन पार्क', 27784, U],
        ['Hauz Khas', 'हौज़ ख़ास', 29532, U],
        ['Malviya Nagar', 'मालवीय नगर', 31326, U],
        ['Saket', 'साकेत', 32326, U],
        ['Qutab Minar', 'क़ुतुब मीनार', 34163],
        ['Chhatarpur', 'छत्तरपुर', 35584],
        ['Sultanpur', 'सुल्तानपुर', 37260],
        ['Ghitorni', 'घिटोरनी', 38701],
        ['Arjan Garh', 'अरजन गढ़', 41608],
        ['Guru Dronacharya', 'गुरु द्रोणाचार्य', 44063],
        ['Sikanderpur', 'सिकन्दरपुर', 45053],
        ['MG Road', 'एम जी रोड', 46269],
        ['IFFCO Chowk', 'इफको चौक', 47485],
        ['Millennium City Centre Gurugram', 'मिलेनियम सिटी सेंटर गुरुग्राम', 49020],
      ]),
      902,
    ),
  },

  // Blue Line, Dwarka Sector 21 → Noida Electronic City: 50 stations, 56.1 km
  'dm-blue': {
    ...route(
      'dm-blue',
      'Blue Line',
      'ब्लू लाइन',
      { accent: '#1a63b5', livery: '#1a63b5', soft: '#a5c6ea', ink: '#ffffff' },
      at([
        ['Dwarka Sector 21', 'द्वारका सेक्टर 21', 0, U],
        ['Dwarka Sector 8', 'द्वारका सेक्टर 8', 1786],
        ['Dwarka Sector 9', 'द्वारका सेक्टर 9', 2807],
        ['Dwarka Sector 10', 'द्वारका सेक्टर 10', 3923],
        ['Dwarka Sector 11', 'द्वारका सेक्टर 11', 4950],
        ['Dwarka Sector 12', 'द्वारका सेक्टर 12', 6061],
        ['Dwarka Sector 13', 'द्वारका सेक्टर 13', 6990],
        ['Dwarka Sector 14', 'द्वारका सेक्टर 14', 7950],
        ['Dwarka-Kakrola', 'द्वारका-ककरोला', 9455],
        ['Dwarka Mor', 'द्वारका मोड़', 10641],
        ['Nawada', 'नवादा', 11834],
        ['Uttam Nagar West', 'उत्तम नगर पश्चिम', 12925],
        ['Uttam Nagar East', 'उत्तम नगर पूर्व', 13954],
        ['Janakpuri West', 'जनकपुरी पश्चिम', 15382],
        ['Janakpuri East', 'जनकपुरी पूर्व', 16326],
        ['Tilak Nagar', 'तिलक नगर', 17406],
        ['Subhash Nagar', 'सुभाष नगर', 18339],
        ['Tagore Garden', 'टैगोर गार्डन', 19272],
        ['Rajouri Garden', 'राजौरी गार्डन', 20432],
        ['Ramesh Nagar', 'रमेश नगर', 21448],
        ['Moti Nagar', 'मोती नगर', 22720],
        ['Kirti Nagar', 'कीर्ति नगर', 23688],
        ['Shadipur', 'शादीपुर', 24481],
        ['Patel Nagar', 'पटेल नगर', 25842],
        ['Rajendra Place', 'राजेंद्र प्लेस', 26812],
        ['Karol Bagh', 'क़रोल बाग़', 27867],
        ['Jhandewalan', 'झंडेवालान', 29016],
        ['Ramakrishna Ashram Marg', 'रामकृष्ण आश्रम मार्ग', 30078],
        ['Rajiv Chowk', 'राजीव चौक', 31434, U],
        ['Barakhamba Road', 'बाराखम्बा रोड़', 32031, U],
        ['Mandi House', 'मण्डी हाउस', 33172, U],
        ['Supreme Court', 'सुप्रीम कोर्ट', 34008],
        ['Indraprastha', 'इंद्रप्रस्थ', 34845],
        ['Yamuna Bank', 'यमुना बैंक', 36695],
        ['Akshardham', 'अक्षरधाम', 38017],
        ['Mayur Vihar-I', 'मयूर विहार-I', 39913],
        ['Mayur Vihar Extension', 'मयूर विहार एक्सटेंशन', 41175],
        ['New Ashok Nagar', 'न्यू अशोक नगर', 42127],
        ['Noida Sector 15', 'नोएडा सेक्टर 15', 43199],
        ['Noida Sector 16', 'नोएडा सेक्टर 16', 44195],
        ['Noida Sector 18', 'नोएडा सेक्टर 18', 45425],
        ['Botanical Garden', 'बॉटेनिकल गार्डन', 46593],
        ['Golf Course', 'गोल्फ़ कोर्स', 47785],
        ['Noida City Centre', 'नोएडा सिटी सेंटर', 49129],
        ['Noida Sector 34', 'नोएडा सेक्टर 34', 50109],
        ['Noida Sector 52', 'नोएडा सेक्टर 52', 51325],
        ['Noida Sector 61', 'नोएडा सेक्टर 61', 52591],
        ['Noida Sector 59', 'नोएडा सेक्टर 59', 53618],
        ['Noida Sector 62', 'नोएडा सेक्टर 62', 54836],
        ['Noida Electronic City', 'नोएडा इलेक्ट्रॉनिक सिटी', 56110],
      ]),
      903,
    ),
    group: DM_BLUE,
  },

  // Blue Line (Vaishali), Yamuna Bank → Vaishali: 8 stations, 8.5 km
  'dm-blue-vaishali': {
    ...route(
      'dm-blue-vaishali',
      'Blue Line (Vaishali)',
      'ब्लू लाइन (वैशाली)',
      { accent: '#1a63b5', livery: '#1a63b5', soft: '#a5c6ea', ink: '#ffffff' },
      at([
        ['Yamuna Bank', 'यमुना बैंक', 0],
        ['Laxmi Nagar', 'लक्ष्मी नगर', 1309],
        ['Nirman Vihar', 'निर्माण विहार', 2479],
        ['Preet Vihar', 'प्रीत विहार', 3508],
        ['Karkarduma', 'कड़कड़डूमा', 4858],
        ['Anand Vihar', 'आनंद विहार', 5933],
        ['Kaushambi', 'कौशाम्बी', 6810],
        ['Vaishali', 'वैशाली', 8472],
      ]),
      904,
    ),
    group: DM_BLUE,
  },

  // Green Line, Inderlok → Brigadier Hoshiyar Singh: 22 stations, 26.1 km
  'dm-green': {
    ...route(
      'dm-green',
      'Green Line',
      'ग्रीन लाइन',
      { accent: '#2a9a4a', livery: '#2a9a4a', soft: '#a9dcb7', ink: '#ffffff' },
      at([
        ['Inderlok', 'इंद्रलोक', 0],
        ['Ashok Park Main', 'अशोक पार्क मेन', 1581],
        ['Punjabi Bagh East', 'पंजाबी बाग़ पूर्व', 2510],
        ['Punjabi Bagh West', 'पंजाबी बाग़ पश्चिम', 3207],
        ['Shivaji Park', 'शिवाजी पार्क', 4156],
        ['Madipur', 'मादीपुर', 5266],
        ['Paschim Vihar East', 'पश्चिम विहार पूर्व', 6008],
        ['Paschim Vihar West', 'पश्चिम विहार पश्चिम', 7077],
        ['Peeragarhi', 'पीरागढ़ी', 8058],
        ['Udyog Nagar', 'उद्योग नगर', 9277],
        ['Maharaja Surajmal Stadium', 'महाराजा सूरजमल स्टेडियम', 9979],
        ['Nangloi', 'नांगलोई', 10935],
        ['Nangloi Railway Station', 'नांगलोई रेलवे स्टेशन', 11816],
        ['Rajdhani Park', 'राजधानी पार्क', 13076],
        ['Mundka', 'मुण्डका', 14428],
        ['Mundka Industrial Area', 'मुण्डका इंडस्ट्रियल एरिया', 15789],
        ['Ghevra', 'घेवरा', 18012],
        ['Tikri Kalan', 'टीकरी कलाँ', 19909],
        ['Tikri Border', 'टीकरी बॉर्डर', 21276],
        ['Pandit Shree Ram Sharma', 'पंडित श्री राम शर्मा', 22574],
        ['Bahadurgarh City', 'बहादुरगढ़ सिटी', 24258],
        ['Brigadier Hoshiyar Singh', 'ब्रिगेडियर होशियार सिंह', 26056],
      ]),
      905,
    ),
    group: DM_GREEN,
    cars: 4,
  },

  // Green Line (Kirti Nagar), Ashok Park Main → Kirti Nagar: 3 stations, 2.2 km
  'dm-green-kirti': {
    ...route(
      'dm-green-kirti',
      'Green Line (Kirti Nagar)',
      'ग्रीन लाइन (कीर्ति नगर)',
      { accent: '#2a9a4a', livery: '#2a9a4a', soft: '#a9dcb7', ink: '#ffffff' },
      at([
        ['Ashok Park Main', 'अशोक पार्क मेन', 0],
        ['Satguru Ram Singh Marg', 'सतगुरु राम सिंह मार्ग', 1148],
        ['Kirti Nagar', 'कीर्ति नगर', 2174],
      ]),
      906,
    ),
    group: DM_GREEN,
    cars: 4,
  },

  // Violet Line, Kashmere Gate → Raja Nahar Singh: 34 stations, 46.3 km
  'dm-violet': {
    ...route(
      'dm-violet',
      'Violet Line',
      'वॉयलेट लाइन',
      { accent: '#7b3fa0', livery: '#7b3fa0', soft: '#d2b4e4', ink: '#ffffff' },
      at([
        ['Kashmere Gate', 'कश्मीरी गेट', 0, U],
        ['Lal Qila', 'लाल क़िला', 1578, U],
        ['Jama Masjid', 'जामा मस्जिद', 2583, U],
        ['Delhi Gate', 'दिल्ली गेट', 3588, U],
        ['ITO', 'आईटीओ', 4865, U],
        ['Mandi House', 'मण्डी हाउस', 5677, U],
        ['Janpath', 'जनपथ', 7300, U],
        ['Central Secretariat', 'केन्द्रीय सचिवालय', 8724, U],
        ['Khan Market', 'ख़ान मार्किट', 10971, U],
        ['Jawaharlal Nehru Stadium', 'जवाहर लाल नेहरू स्टेडियम', 12506, U],
        ['Jangpura', 'जंगपुरा', 13595, U],
        ['Lajpat Nagar', 'लाजपत नगर', 15148],
        ['Moolchand', 'मूलचन्द', 15964],
        ['Kailash Colony', 'कैलाश कॉलोनी', 17267],
        ['Nehru Place', 'नेहरू प्लेस', 18396],
        ['Kalkaji Mandir', 'कालकाजी मंदिर', 19193],
        ['Govindpuri', 'गोविन्दपुरी', 19997],
        ['Harkesh Nagar Okhla', 'हरकेश नगर ओखला', 21149],
        ['Jasola Apollo', 'जसोला अपोलो', 22171],
        ['Sarita Vihar', 'सरिता विहार', 23427],
        ['Mohan Estate', 'मोहन एस्टेट', 24677],
        ['Tughlakabad Station', 'तुग़लकाबाद स्टेशन', 26767],
        ['Badarpur Border', 'बदरपुर बॉर्डर', 27903],
        ['Sarai', 'सराय', 29806],
        ['NHPC Chowk', 'एनएचपीसी चौक', 32202],
        ['Mewla Maharajpur', 'मेवला महाराजपुर', 33295],
        ['Sector 28', 'सेक्टर 28', 34509],
        ['Badkal Mor', 'बड़कल मोड़', 36363],
        ['Old Faridabad', 'ओल्ड फ़रीदाबाद', 37794],
        ['Neelam Chowk Ajronda', 'नीलम चौक अजरौन्दा', 39344],
        ['Bata Chowk', 'बाटा चौक', 40306],
        ['Escorts Mujesar', 'एस्कॉर्ट्स मुजेसर', 42732],
        ['Sant Surdas - Sihi', 'संत सूरदास - सिहि', 44570],
        ['Raja Nahar Singh', 'राजा नाहर सिंह', 46340],
      ]),
      907,
    ),
  },

  // Airport Express, New Delhi → Yashobhoomi Dwarka Sector 25: 7 stations, 22.9 km
  'dm-airport': {
    ...route(
      'dm-airport',
      'Airport Express',
      'एयरपोर्ट एक्सप्रेस लाइन',
      { accent: '#ee6b1f', livery: '#ee6b1f', soft: '#f9c5a3', ink: '#ffffff' },
      at([
        ['New Delhi', 'नई दिल्ली', 0, U],
        ['Shivaji Stadium', 'शिवाजी स्टेडियम', 1856, U],
        ['Dhaula Kuan', 'धौला कुआँ', 8452],
        ['Delhi Aerocity', 'दिल्ली एरोसिटी', 14900, U],
        ['IGI Airport', 'आईजीआई एअरपोर्ट', 18477, U],
        ['Dwarka Sector 21', 'द्वारका सेक्टर 21', 21431, U],
        ['Yashobhoomi Dwarka Sector 25', 'यशोभूमि द्वारका सेक्टर 25', 22910, U],
      ]),
      908,
    ),
  },

  // Pink Line, Maujpur - Babarpur → Shiv Vihar: 46 stations, 73.5 km
  'dm-pink': {
    ...route(
      'dm-pink',
      'Pink Line',
      'पिंक लाइन',
      { accent: '#ee6fa8', livery: '#ee6fa8', soft: '#fac8de', ink: '#3a0a20' },
      at([
        ['Maujpur - Babarpur', 'मौजपुर - बाबरपुर', 0],
        ['Yamuna Vihar', 'यमुना विहार', 1499],
        ['Bhajanpura', 'भजनपुरा', 2998],
        ['Khajuri Khas', 'खजूरी ख़ास', 4497],
        ['Nanaksar - Sonia Vihar', 'नानकसर - सोनिया विहार', 5996],
        ['Jagatpur - Wazirabad', 'जगतपुर - वज़ीराबाद', 7495],
        ['Jharoda Majra', 'झड़ौदा माजरा', 8994],
        ['Burari', 'बुराड़ी', 10493],
        ['Majlis Park', 'मजलिस पार्क', 11992],
        ['Azadpur', 'आज़ादपुर', 14221, U],
        ['Shalimar Bagh', 'शालीमार बाग़', 16071, U],
        ['Netaji Subhash Place', 'नेताजी सुभाष प्लेस', 17724, U],
        ['Shakurpur', 'शकूरपुर', 19093],
        ['Punjabi Bagh West', 'पंजाबी बाग़ पश्चिम', 21169],
        ['ESI - Basaidarapur', 'ईएसआई - बसईदारापुर', 23516],
        ['Rajouri Garden', 'राजौरी गार्डन', 24852],
        ['Mayapuri', 'मायापुरी', 26616],
        ['Naraina Vihar', 'नारायणा विहार', 28487, U],
        ['Delhi Cantt.', 'दिल्ली कैन्ट.', 30559],
        ['Durgabai Deshmukh South Campus', 'दुर्गाबाई देशमुख साउथ कैम्पस', 34758],
        ['Sir M. Vishweshwaraiah Moti Bagh', 'सर एम. विश्वेश्वरय्या मोती बाग', 36403],
        ['Bhikaji Cama Place', 'भीकाजी कामा प्लेस', 38048, U],
        ['Sarojini Nagar', 'सरोजिनी नगर', 39481, U],
        ['Dilli Haat - INA', 'दिल्ली हाट - आईएनए', 40490, U],
        ['South Extension', 'साउथ एक्सटेंशन', 42215, U],
        ['Lajpat Nagar', 'लाजपत नगर', 44099, U],
        ['Vinobapuri', 'विनोबापुरी', 45826, U],
        ['Ashram', 'आश्रम', 47059, U],
        ['Sarai Kale Khan - Nizamuddin', 'सराय काले ख़ान - निज़ामुद्दीन', 49313, U],
        ['Mayur Vihar-I', 'मयूर विहार-I', 53518],
        ['Shree Ram Mandir Mayur Vihar', 'श्री राम मंदिर मयूर विहार', 54795],
        ['Trilokpuri - Sanjay Lake', 'त्रिलोकपुरी - संजय लेक', 56072],
        ['East Vinod Nagar - Mayur Vihar II', 'ईस्ट विनोद नगर - मयूर विहार-II', 57003],
        ['Mandawali - West Vinod Nagar', 'मण्डावली - वेस्ट विनोद नगर', 57655],
        ['IP Extension', 'इन्द्रप्रस्थ एक्सटेंशन', 58818],
        ['Anand Vihar', 'आनंद विहार', 60866],
        ['Karkarduma', 'कड़कड़डूमा', 62074],
        ['Karkarduma Court', 'कड़कड़डूमा कोर्ट', 63386],
        ['Krishna Nagar', 'कृष्णा नगर', 64338],
        ['East Azad Nagar', 'ईस्ट आज़ाद नगर', 65291],
        ['Welcome', 'वेलकम', 66560],
        ['Jaffrabad', 'जाफ़राबाद', 68004],
        ['Maujpur - Babarpur', 'मौजपुर - बाबरपुर', 69347],
        ['Gokulpuri', 'गोकुलपुरी', 70907],
        ['Johri Enclave', 'जोहरी एन्क्लेव', 72380],
        ['Shiv Vihar', 'शिव विहार', 73490],
      ]),
      909,
    ),
  },

  // Magenta Line, Krishna Park Extension → Botanical Garden: 26 stations, 40.3 km
  'dm-magenta': {
    ...route(
      'dm-magenta',
      'Magenta Line',
      'मैजेंटा लाइन',
      { accent: '#c0177a', livery: '#c0177a', soft: '#edabd2', ink: '#ffffff' },
      at([
        ['Krishna Park Extension', 'कृष्णा पार्क एक्सटेंशन', 0, U],
        ['Janakpuri West', 'जनकपुरी पश्चिम', 1538, U],
        ['Dabri Mor - Janakpuri South', 'डाबरी मोड़ - जनकपुरी साउथ', 3430, U],
        ['Dashrathpuri', 'दशरथपुरी', 5232, U],
        ['Palam', 'पालम', 6763, U],
        ['Sadar Bazar Cantonment', 'सदर बाज़ार छावनी', 10608],
        ['Terminal 1-IGI Airport', 'टर्मिनल 1 - आईजीआई एयरपोर्ट', 12617, U],
        ['Shankar Vihar', 'शंकर विहार', 14660],
        ['Vasant Vihar', 'वसन्त विहार', 16971, U],
        ['Munirka', 'मुनिरका', 18417, U],
        ['R. K. Puram', 'आर के पुरम', 19955, U],
        ['IIT', 'आईआईटी', 21025, U],
        ['Hauz Khas', 'हौज़ ख़ास', 22499, U],
        ['Panchsheel Park', 'पंचशील पार्क', 24081, U],
        ['Chirag Delhi', 'चिराग दिल्ली', 25178, U],
        ['Greater Kailash', 'ग्रेटर कैलाश', 26125, U],
        ['Nehru Enclave', 'नेहरू एन्क्लेव', 27650, U],
        ['Kalkaji Mandir', 'कालकाजी मंदिर', 28652, U],
        ['Okhla NSIC', 'ओखला एनएसआईसी', 29540],
        ['Sukhdev Vihar', 'सुखदेव विहार', 30873],
        ['Jamia Millia Islamia', 'जामिया मिल्लिया इस्लामिया', 32169],
        ['Okhla Vihar', 'ओखला विहार', 32832],
        ['Jasola Vihar Shaheen Bagh', 'जसोला विहार शाहीन बाग़', 34853],
        ['Kalindi Kunj', 'कालिन्दी कुंज', 36407],
        ['Okhla Bird Sanctuary', 'ओखला बर्ड सैंक्चुअरी', 38210],
        ['Botanical Garden', 'बॉटेनिकल गार्डन', 40260],
      ]),
      910,
    ),
    group: DM_MAGENTA,
  },

  // Magenta Line (Majlis Park), Majlis Park → Deepali Chowk: 7 stations, 9.9 km
  'dm-magenta-north': {
    ...route(
      'dm-magenta-north',
      'Magenta Line (Majlis Park)',
      'मैजेंटा लाइन (मजलिस पार्क)',
      { accent: '#c0177a', livery: '#c0177a', soft: '#edabd2', ink: '#ffffff' },
      at([
        ['Majlis Park', 'मजलिस पार्क', 0],
        ['Bhalaswa', 'भलस्वा', 2081],
        ['Haiderpur Badli Mor', 'हैदरपुर बादली मोड़', 4162],
        ['Haiderpur Village', 'हैदरपुर गांव', 5602],
        ['Uttari Pitampura-Prashant Vihar', 'उत्तरी पीतमपुरा - प्रशांत विहार', 7041],
        ['Madhuban Chowk', 'मधुबन चौक', 8481],
        ['Deepali Chowk', 'दीपाली चौक', 9920],
      ]),
      911,
    ),
    group: DM_MAGENTA,
  },

  // Grey Line, Dwarka-Kakrola → Dhansa Bus Stand: 4 stations, 5.2 km
  'dm-grey': {
    ...route(
      'dm-grey',
      'Grey Line',
      'ग्रे लाइन',
      { accent: '#8a939b', livery: '#8a939b', soft: '#d3d8dc', ink: '#ffffff' },
      at([
        ['Dwarka-Kakrola', 'द्वारका-ककरोला', 0],
        ['Nangli', 'नंगली', 1454],
        ['Najafgarh', 'नजफ़गढ़', 4264, U],
        ['Dhansa Bus Stand', 'ढांसा बस स्टैंड', 5190, U],
      ]),
      912,
    ),
  },
}

const DEL_DEPOTS: Record<DelLineId, Depot[]> = {
  'dm-red': [{ name: 'Shastri Park Depot', local: 'शास्त्री पार्क डिपो', near: 'Shastri Park' }],
  'dm-yellow': [{ name: 'Siraspur Depot', local: 'सिरसपुर डिपो', near: 'Samaypur Badli' }, { name: 'Khyber Pass Depot', local: 'ख़ैबर पास डिपो', near: 'Vidhan Sabha' }, { name: 'Sultanpur Depot', local: 'सुल्तानपुर डिपो', near: 'Sultanpur' }],
  'dm-blue': [{ name: 'Najafgarh Depot', local: 'नजफ़गढ़ डिपो', near: 'Dwarka-Kakrola' }, { name: 'Yamuna Bank Depot', local: 'यमुना बैंक डिपो', near: 'Yamuna Bank' }],
  'dm-blue-vaishali': [{ name: 'Yamuna Bank Depot', local: 'यमुना बैंक डिपो', near: '' }],
  'dm-green': [{ name: 'Mundka Depot', local: 'मुण्डका डिपो', near: 'Mundka' }, { name: 'Bahadurgarh Depot', local: 'बहादुरगढ़ डिपो', near: 'Bahadurgarh City' }],
  'dm-green-kirti': [{ name: 'Mundka Depot', local: 'मुण्डका डिपो', near: '' }],
  'dm-violet': [{ name: 'Sarita Vihar Depot', local: 'सरिता विहार डिपो', near: 'Mohan Estate' }, { name: 'Ajronda Depot', local: 'अजरौन्दा डिपो', near: 'Neelam Chowk Ajronda' }],
  'dm-airport': [{ name: 'Dwarka Depot', local: 'द्वारका डिपो', near: 'Dwarka Sector 21' }],
  'dm-pink': [{ name: 'Mukundpur Depot', local: 'मुकुंदपुर डिपो', near: 'Majlis Park' }, { name: 'Vinod Nagar Depot', local: 'विनोद नगर डिपो', near: 'East Vinod Nagar - Mayur Vihar II' }],
  'dm-magenta': [{ name: 'Kalindi Kunj Depot', local: 'कालिन्दी कुंज डिपो', near: 'Jasola Vihar Shaheen Bagh' }],
  'dm-magenta-north': [{ name: 'Mukundpur Depot', local: 'मुकुंदपुर डिपो', near: 'Majlis Park' }],
  'dm-grey': [{ name: 'Najafgarh Depot', local: 'नजफ़गढ़ डिपो', near: 'Nangli' }],
}

// Kochi Metro, after its Wikipedia articles: elevated throughout. The Blue Line's stations are at their
// published distances (the last three from the lengths of their sections). The Pink Line is still being
// built (due in 2027) and only its length is published, so its stations are spread over it; it is to
// borrow the Blue Line's trains. The platforms here are longer than Kochi's own (70 m).

/** KMRL's teal: the cab ends and the bands along every train */
export const KMRL_TEAL = '#0b8f92'

const KOC_LINES: Record<KocLineId, LineDef> = {
  // Blue Line, Aluva → Tripunithura Terminal: 25 stations, 28.1 km of track, 27.5 km between the end stations
  'koc-blue': route(
    'koc-blue',
    'Blue Line',
    'ബ്ലൂ ലൈൻ',
    { accent: '#08848b', livery: KMRL_TEAL, soft: '#9fd8da', ink: '#ffffff' },
    at([
      ['Aluva', 'ആലുവ', 0],
      ['Pulinchodu', 'പുളിഞ്ചോട്', 1729],
      ['Companypady', 'കമ്പനിപ്പടി', 2698],
      ['Ambattukavu', 'അമ്പാട്ടുകാവ്', 3681],
      ['Muttom', 'മുട്ടം', 4618],
      ['Kalamassery', 'കളമശ്ശേരി', 6670],
      ['Cochin University', 'കൊച്ചിൻ യൂണിവേഴ്‌സിറ്റി', 8049],
      ['Pathadipalam', 'പത്തടിപ്പാലം', 9296],
      ['Edapally', 'ഇടപ്പള്ളി', 10689],
      ['Changampuzha Park', 'ചങ്ങമ്പുഴ പാർക്ക്', 11990],
      ['Palarivattom', 'പാലാരിവട്ടം', 12998],
      ['J. L. N. Stadium', 'ജെ. എൽ. എൻ സ്റ്റേഡിയം', 14119],
      ['Kaloor', 'കലൂർ', 15152],
      ['Town Hall', 'ടൗണ്‍ ഹാൾ', 15625],
      ['M. G. Road', 'എം. ജി. റോഡ്', 16828],
      ["Maharaja's College", 'മഹാരാജാസ് കോളേജ്', 18002],
      ['Ernakulam South', 'എറണാകുളം സൗത്ത്', 18858],
      ['Kadavanthra', 'കടവന്ത്ര', 20043],
      ['Elamkulam', 'എളംകുളം', 21197],
      ['Vyttila', 'വൈറ്റില', 22636],
      ['Thaikoodam', 'തൈക്കൂടം', 23660],
      ['Pettah', 'പേട്ട', 24843],
      ['Vadakkekotta', 'വടക്കേക്കോട്ട', 25518],
      ['SN Junction', 'എസ്.എൻ ജംഗ്ഷൻ', 26193],
      ['Tripunithura Terminal', 'തൃപ്പൂണിത്തുറ ടെർമിനൽ', 27543],
    ]),
    921,
  ),

  // Pink Line, J. L. N. Stadium → Smart City: 12 stations, 11.2 km, under construction
  'koc-pink': line(
    'koc-pink',
    'Pink Line',
    'പിങ്ക് ലൈൻ',
    { accent: '#f0288f', livery: KMRL_TEAL, soft: '#fbb5d8', ink: '#ffffff' },
    [
      ['J. L. N. Stadium', 'ജെ. എൽ. എൻ സ്റ്റേഡിയം'],
      ['Palarivattom Junction', 'പാലാരിവട്ടം ജംഗ്ഷൻ'],
      ['Palarivattom Bypass', 'പാലാരിവട്ടം ബൈപാസ്'],
      ['Chembumukku', 'ചെമ്പുമുക്ക്'],
      ['Vazhakkala', 'വാഴക്കാല'],
      ['Padamugal', 'പദമുഗൾ'],
      ['Kakkanad Junction', 'കാക്കനാട് ജംഗ്ഷൻ'],
      ['Cochin SEZ', 'കൊച്ചി എസ്.ഇ.സെഡ്'],
      ['Chittethukara', 'ചിറ്റേത്തുകര'],
      ['KINFRA Park', 'കിൻഫ്ര പാർക്ക്'],
      ['Infopark', 'ഇൻഫോപാർക്ക്'],
      ['Smart City', 'സ്മാർട്ട് സിറ്റി'],
    ],
    11200,
    923,
  ),
}

const KOC_DEPOTS: Record<KocLineId, Depot[]> = {
  'koc-blue': [{ name: 'Muttom Depot', local: 'മുട്ടം ഡിപ്പോ', near: 'Muttom' }],
  'koc-pink': [{ name: 'Muttom Depot', local: 'മുട്ടം ഡിപ്പോ', near: '' }],
}

// Kochi Water Metro, after its Wikipedia article: the six routes running, at their published lengths. Where a
// route calls on the way (Willingdon Island, Bolgatty, Mulavukad North, Cheranallur) the distances between
// are estimates; so are the widths of the water and what stands along it. Boats turn round at each end.

/** The boats' own blue-green */
const KWM_TEAL = '#0c8aa6'

/** Easy bends all the way along, well apart from the jetties: a boat needs no limits or signals for them */
function ferry(id: KwmLineId | MwmLineId, name: string, local: string, accent: string, soft: string, stations: Station[], water: Shores, seed: number, livery = KWM_TEAL): LineDef {
  const rnd = rng(seed)
  const curves: Curve[] = []
  let turn = rnd() < 0.5 ? 1 : -1
  for (let i = 0; i + 1 < stations.length; i++) {
    const a = stations[i].x + 150
    const room = stations[i + 1].x - 150 - a
    const n = Math.floor(room / 520)
    for (let k = 0; k < n; k++) {
      const from = Math.round(a + (room / n) * k)
      curves.push({ from, to: from + 420, deg: turn * Math.round(6 + rnd() * 13) })
      if (rnd() < 0.75) turn = -turn
    }
  }
  return { id, name, local, accent, livery, soft, ink: '#ffffff', stations, curves, limits: [], signalsUp: [], signalsDown: [], depots: [], water }
}

const HIGH_COURT = 'ഹൈക്കോടതി'
const OPEN_HARBOUR: Shores = { width: 170, city: 0.55, harbour: true }
const KWM_LINES: Record<KwmLineId, LineDef> = {
  'kwm-vypin': ferry('kwm-vypin', 'Vypin Route', 'വൈപ്പിൻ റൂട്ട്', '#0b7fa3', '#a9dcec', at([['High Court', HIGH_COURT, 0], ['Vypin', 'വൈപ്പിൻ', 3400]]), OPEN_HARBOUR, 931),
  'kwm-fort': ferry('kwm-fort', 'Fort Kochi Route', 'ഫോർട്ട് കൊച്ചി റൂട്ട്', '#c2571b', '#f6cfb4', at([['High Court', HIGH_COURT, 0], ['Fort Kochi', 'ഫോർട്ട് കൊച്ചി', 3500]]), OPEN_HARBOUR, 932),
  'kwm-mattancherry': ferry(
    'kwm-mattancherry',
    'Mattancherry Route',
    'മട്ടാഞ്ചേരി റൂട്ട്',
    '#8a3d8f',
    '#e6c3e8',
    at([['High Court', HIGH_COURT, 0], ['Willingdon Island', 'വെല്ലിംഗ്ഡണ്‍ അയലന്‍ഡ്‌', 2600], ['Mattancherry', 'മട്ടാഞ്ചേരി', 4000]]),
    OPEN_HARBOUR,
    933,
  ),
  'kwm-chittoor': ferry(
    'kwm-chittoor',
    'South Chittoor Route',
    'സൗത്ത് ചിറ്റൂർ റൂട്ട്',
    '#2f7d3a',
    '#bfe3c0',
    at([['High Court', HIGH_COURT, 0], ['Bolgatty', 'ബോൾഗാട്ടി', 1100], ['Mulavukad North', 'മുളവുകാട് നോർത്ത്', 4600], ['South Chittoor', 'സൗത്ത് ചിറ്റൂർ', 7000]]),
    { width: 120, city: 0.25 },
    934,
  ),
  'kwm-eloor': ferry(
    'kwm-eloor',
    'Eloor Route',
    'ഏലൂർ റൂട്ട്',
    '#a8324a',
    '#f2bfc9',
    at([['South Chittoor', 'സൗത്ത് ചിറ്റൂർ', 0], ['Cheranallur', 'ചേരാനല്ലൂർ', 3100], ['Eloor', 'ഏലൂർ', 5200]]),
    { width: 90, city: 0.12 },
    935,
  ),
  'kwm-kakkanad': ferry('kwm-kakkanad', 'Kakkanad Route', 'കാക്കനാട് റൂട്ട്', '#4a55b8', '#c9cef3', at([['Vyttila', 'വൈറ്റില', 0], ['Kakkanad', 'കാക്കനാട്', 5100]]), { width: 65, city: 0.2 }, 936),
}

// Mumbai Water Metro: planned, not built. Its Wikipedia article names no routes, so these are the first phase's as
// the Maharashtra Maritime Board's 2026 tender was reported (Free Press Journal, Mumbai Live): six new ones, then
// eight ferries running today that it would take over. No lengths or terminal sites are published: the distances
// are estimates along the water between the places named. The jetties stand apart from the railway and metro
// stations of the same names, so there are no changes between them.

/** Navy, to tell Mumbai's boats from Kochi's */
const MWM_NAVY = '#1f4f9e'
const MWM_LINES: Record<MwmLineId, LineDef> = (() => {
  /** The open harbour, the creeks lined with mangroves, and the quieter far shores */
  const harbour: Shores = { width: 260, city: 0.7, harbour: true, kmh: 37 }
  const creek: Shores = { width: 150, city: 0.55, mangroves: true, kmh: 37 }
  const quiet: Shores = { width: 240, city: 0.08, harbour: true, mangroves: true, kmh: 37 }
  const inlet: Shores = { width: 80, city: 0.25, mangroves: true, kmh: 37 }
  const GATE: [string, string] = ['Gateway of India', 'गेटवे ऑफ इंडिया']
  const NMIA: [string, string] = ['NMIA Terminal', 'नवी मुंबई विमानतळ']
  const VASHI: [string, string] = ['Vashi Jetty', 'वाशी जेट्टी']
  const BELAPUR: [string, string] = ['Belapur Jetty', 'बेलापूर जेट्टी']
  const ELEPHANTA: [string, string] = ['Elephanta', 'घारापुरी']
  const MANDWA: [string, string] = ['Mandwa', 'मांडवा']
  let seed = 950
  const go = (id: MwmLineId, name: string, local: string, accent: string, soft: string, water: Shores, ...list: [[string, string], number][]) =>
    ferry(id, name, `${local} मार्ग`, accent, soft, at(list.map(([[n, l], x]) => [n, l, x])), water, seed++, MWM_NAVY)
  return {
    'mwm-airport': go('mwm-airport', 'Gateway–Airport Route', 'गेटवे–विमानतळ', '#1f4f9e', '#bcd0f0', harbour, [GATE, 0], [NMIA, 24500]),
    'mwm-vashi': go('mwm-vashi', 'Gateway–Vashi Route', 'गेटवे–वाशी', '#b4402c', '#f3c6bd', harbour, [GATE, 0], [VASHI, 23000]),
    'mwm-vashi-airport': go('mwm-vashi-airport', 'Vashi–Airport Route', 'वाशी–विमानतळ', '#7a3f98', '#dfc6ea', creek, [VASHI, 0], [NMIA, 13000]),
    'mwm-belapur-airport': go('mwm-belapur-airport', 'Belapur–Airport Route', 'बेलापूर–विमानतळ', '#a06a00', '#f1dba8', creek, [BELAPUR, 0], [NMIA, 3000]),
    'mwm-kalher': go('mwm-kalher', 'Kalher Route', 'काल्हेर', '#1c7c54', '#b9e2cf', inlet, [['Jessel Park', 'जेसल पार्क'], 0], [['Fountain', 'फाउंटन'], 4600], [['Gaimukh Jetty', 'गायमुख जेट्टी'], 8800], [['Nagla Bunder', 'नागला बंदर'], 10400], [['Nagale', 'नागले'], 12600], [['Kalher Jetty', 'काल्हेर जेट्टी'], 18500]),
    'mwm-vasai': go('mwm-vasai', 'Vasai Route', 'वसई', '#c0395e', '#f4c3d1', creek, [['Vasai Jetty', 'वसई जेट्टी'], 0], [['Mira-Bhayandar', 'मीरा-भाईंदर'], 3600]),
    'mwm-elephanta': go('mwm-elephanta', 'Elephanta Route', 'घारापुरी', '#5f6b1f', '#dde2b0', harbour, [GATE, 0], [ELEPHANTA, 11000]),
    'mwm-mandwa': go('mwm-mandwa', 'Mandwa Route', 'मांडवा', '#0f7f8c', '#b5e0e5', quiet, [GATE, 0], [MANDWA, 15000]),
    'mwm-wharf-mandwa': go('mwm-wharf-mandwa', 'Ferry Wharf–Mandwa Route', 'भाऊचा धक्का–मांडवा', '#8a4b2a', '#e8cdbd', quiet, [['New Ferry Wharf', 'भाऊचा धक्का'], 0], [MANDWA, 19000]),
    'mwm-belapur-elephanta': go('mwm-belapur-elephanta', 'Belapur–Elephanta Route', 'बेलापूर–घारापुरी', '#50579c', '#cdd0ee', creek, [BELAPUR, 0], [ELEPHANTA, 13000]),
    'mwm-nerul': go('mwm-nerul', 'Belapur–Nerul Route', 'बेलापूर–नेरुळ', '#2b8a3e', '#c0e6c7', creek, [BELAPUR, 0], [['Nerul Jetty', 'नेरुळ जेट्टी'], 3200]),
    'mwm-esselworld': go('mwm-esselworld', 'Esselworld Route', 'एस्सेलवर्ल्ड', '#c2571b', '#f6cfb4', inlet, [['Borivali Jetty', 'बोरीवली जेट्टी'], 0], [['Esselworld', 'एस्सेलवर्ल्ड'], 1900]),
    'mwm-manori': go('mwm-manori', 'Manori Route', 'मनोरी', '#99306f', '#efc3dd', inlet, [['Marve', 'मार्वे'], 0], [['Manori', 'मनोरी'], 1300]),
    'mwm-madh': go('mwm-madh', 'Madh Route', 'मढ', '#46606e', '#cbd8de', inlet, [['Versova Jetty', 'वर्सोवा जेट्टी'], 0], [['Madh', 'मढ'], 800]),
  }
})()

// Gurugram Metro, after its Wikipedia articles: elevated throughout. The Rapid Metro's stations are placed by their
// coordinates (north of Sikanderpur stretched to allow for the bends). The real trains go round a one-way
// single-track loop from Phase 2 by Phase 3 and back; here the line ends at Phase 3 and they return the same way.
// Line 2 is being built, and only its length is published, so its stations are spread over it.

/** The blue of the Rapid Metro's silver and blue trains */
const RMG_BLUE = '#1f63b5'
const GGN_LINE2 = { name: 'Gurugram Line 2', local: 'गुरुग्राम लाइन 2' }
const GGN_BUILDING = 'Under construction: not open yet. Station spacing is estimated.'
const GGN_LINES: Record<GgnLineId, LineDef> = {
  // Rapid Metro, Sector 55-56 → Phase 3: 11 stations, 12.85 km of track with the loop
  'gg-rapid': route(
    'gg-rapid',
    'Rapid Metro',
    'रैपिड मेट्रो',
    { accent: RMG_BLUE, livery: RMG_BLUE, soft: '#b3d0f0', ink: '#ffffff' },
    at([
      ['Sector 55-56', 'सैक्टर ५५-५६', 0],
      ['Sector 54 Chowk', 'सैक्टर ५४ चौक', 1070],
      ['Sector 53-54', 'सैक्टर ५३-५४', 2620],
      ['Sector 42-43', 'सैक्टर ४२-४३', 3890],
      ['Phase 1', 'फ़ेस १', 5470],
      ['Sikanderpur', 'सिकंदरपुर', 6560],
      ['Phase 2', 'फ़ेस २', 7370],
      ['Belvedere Towers', 'बेल्वेडियर टावर्स', 8120],
      ['Cyber City', 'साइबर सिटी', 8930],
      ['Moulsari Avenue', 'मौलसरी एवेन्यू', 9640],
      ['Phase 3', 'फ़ेस ३', 10560],
    ]),
    971,
  ),

  // Line 2, Millennium City Centre → Cyber City: 26 stations, 26.65 km
  'gg-line2': {
    ...line(
      'gg-line2',
      GGN_LINE2.name,
      GGN_LINE2.local,
      { accent: '#0c8a6d', livery: RMG_BLUE, soft: '#aee0d2', ink: '#ffffff' },
      [
        ['Millennium City Centre Gurugram', 'मिलेनियम सिटी सेंटर गुरुग्राम'],
        ['Sector 45', 'सेक्टर 45'],
        ['Sector 46', 'सेक्टर 46'],
        ['Sector 47', 'सेक्टर 47'],
        ['Subhash Chowk', 'सुभाष चौक'],
        ['Sector 48', 'सेक्टर 48'],
        ['Sector 33', 'सेक्टर 33'],
        ['Hero Honda Chowk', 'हीरो होंडा चौक'],
        ['Udyog Vihar Phase 6', 'उद्योग विहार फेज़ 6'],
        ['Sector 10', 'सेक्टर 10'],
        ['Sector 37', 'सेक्टर 37'],
        ['Basai', 'बसई'],
        ['Sector 9', 'सेक्टर 9'],
        ['Sector 7', 'सेक्टर 7'],
        ['Sector 4', 'सेक्टर 4'],
        ['Sector 5', 'सेक्टर 5'],
        ['Ashok Vihar', 'अशोक विहार'],
        ['Sector 3', 'सेक्टर 3'],
        ['Bajghera Road', 'बजघेड़ा रोड'],
        ['Palam Vihar Extension', 'पालम विहार एक्सटेंशन'],
        ['Palam Vihar', 'पालम विहार'],
        ['Sector 23A', 'सेक्टर 23ए'],
        ['Sector 22', 'सेक्टर 22'],
        ['Udyog Vihar Phase 4', 'उद्योग विहार फेज़ 4'],
        ['Udyog Vihar Phase 5', 'उद्योग विहार फेज़ 5'],
        ['Cyber City', 'साइबर सिटी'],
      ],
      26650,
      973,
    ),
    group: GGN_LINE2,
    status: GGN_BUILDING,
  },

  // its spur to the Dwarka Expressway, Basai → Sector 101: 1.85 km
  'gg-spur': {
    ...route(
      'gg-spur',
      'Line 2 (Sector 101 spur)',
      'लाइन 2 (सेक्टर 101)',
      { accent: '#0c8a6d', livery: RMG_BLUE, soft: '#aee0d2', ink: '#ffffff' },
      at([['Basai', 'बसई', 0], ['Sector 101', 'सेक्टर 101', 1850]]),
      975,
    ),
    group: GGN_LINE2,
    status: 'Under construction: not open yet.',
  },
}
const GGN_DEPOTS: Record<GgnLineId, Depot[]> = {
  'gg-rapid': [{ name: 'Rapid Metro Depot', local: 'रैपिड मेट्रो डिपो', near: 'Sector 55-56' }],
  'gg-line2': [{ name: 'Sector 33 Depot', local: 'सेक्टर 33 डिपो', near: 'Sector 33' }],
  'gg-spur': [{ name: 'Sector 33 Depot', local: 'सेक्टर 33 डिपो', near: '' }],
}

// Kolkata Metro, after its Wikipedia articles: distances from the station tables (the Yellow Line's by coordinates,
// scaled to its 6.77 km). Third rail throughout. Stations at ground level are built raised here.

/** The blue of the ICF Medha trains; the band below it is red on every broad-gauge line */
const KOL_BLUE = '#2458b8'
const KOL_LINES: Record<KolLineId, LineDef> = {
  // Blue Line, India's first metro: Dakshineswar → Kavi Subhash, 26 stations
  'kk-blue': {
    ...route('kk-blue', 'Blue Line', 'ব্লু লাইন', { accent: '#1c63b7', livery: KOL_BLUE, soft: '#b5d0ef', ink: '#ffffff' }, at([
      ['Dakshineswar', 'দক্ষিণেশ্বর', 0],
      ['Baranagar', 'বরানগর', 1759],
      ['Noapara', 'নোয়াপাড়া', 4139],
      ['Dum Dum', 'দমদম', 6230],
      ['Belgachia', 'বেলগাছিয়া', 8381, 1],
      ['Shyambazar', 'শ্যামবাজার', 10006, 1],
      ['Shobhabazar Sutanuti', 'শোভাবাজার সুতানুটি', 10935, 1],
      ['Girish Park', 'গিরিশ পার্ক', 11936, 1],
      ['Mahatma Gandhi Road', 'মহাত্মা গান্ধী রোড', 12702, 1],
      ['Central', 'সেন্ট্রাল', 13739, 1],
      ['Chandni Chowk', 'চাঁদনি চক', 14337, 1],
      ['Esplanade', 'এসপ্ল্যানেড', 15042, 1],
      ['Park Street', 'পার্ক স্ট্রিট', 15850, 1],
      ['Maidan', 'ময়দান', 17386, 1],
      ['Rabindra Sadan', 'রবীন্দ্র সদন', 18401, 1],
      ['Netaji Bhavan', 'নেতাজি ভবন', 19249, 1],
      ['Jatin Das Park', 'যতীন দাস পার্ক', 20282, 1],
      ['Kalighat', 'কালীঘাট', 20903, 1],
      ['Rabindra Sarobar', 'রবীন্দ্র সরোবর', 22767, 1],
      ['Mahanayak Uttam Kumar', 'মহানায়ক উত্তম কুমার', 24111],
      ['Netaji', 'নেতাজি', 25925],
      ['Masterda Surya Sen', 'মাস্টারদা সূর্য সেন', 27647],
      ['Gitanjali', 'গীতাঞ্জলি', 28700],
      ['Kavi Nazrul', 'কবি নজরুল', 29945],
      ['Shahid Khudiram', 'শহিদ ক্ষুদিরাম', 31220],
      ['Kavi Subhash', 'কবি সুভাষ', 32130],
    ]), 981),
    status: 'Kavi Subhash is closed for rebuilding: for now the real trains turn back at Shahid Khudiram.',
  },
  // Green Line, Howrah Maidan → Salt Lake Sector-V: 12 stations, under the Hooghly between Howrah and Mahakaran
  'kk-green': {
    ...route('kk-green', 'Green Line', 'গ্রিন লাইন', { accent: '#1f9a4c', livery: '#1f9a4c', soft: '#b4e2c3', ink: '#ffffff' }, at([
      ['Howrah Maidan', 'হাওড়া ময়দান', 0, 1],
      ['Howrah', 'হাওড়া', 1057, 1],
      ['Mahakaran', 'মহাকরণ', 3263, 1],
      ['Esplanade', 'এসপ্ল্যানেড', 4141, 1],
      ['Sealdah', 'শিয়ালদহ', 6772, 1],
      ['Phoolbagan', 'ফুলবাগান', 9077, 1],
      ['Salt Lake Stadium', 'সল্টলেক স্টেডিয়াম', 10772],
      ['Bengal Chemical', 'বেঙ্গল কেমিক্যাল', 11567],
      ['City Center', 'সিটি সেন্টার', 12694],
      ['Central Park', 'সেন্ট্রাল পার্ক', 13627],
      ['Karunamoyee', 'করুণাময়ী', 14430],
      ['Salt Lake Sector-V', 'সল্টলেক সেক্টর-৫', 15657],
    ]), 983),
    river: { from: 1900, to: 2420, name: 'the Hooghly River', local: 'হুগলি নদী' },
  },
  // Purple Line, Joka → Esplanade: open to Majerhat, the rest being built
  'kk-purple': {
    ...route('kk-purple', 'Purple Line', 'পার্পল লাইন', { accent: '#7b3fa0', livery: KOL_BLUE, soft: '#dcc4ea', ink: '#ffffff' }, at([
      ['Joka', 'জোকা', 0],
      ['Thakurpukur', 'ঠাকুরপুকুর', 1450],
      ['Sakher Bazar', 'সখেরবাজার', 2670],
      ['Behala Chowrasta', 'বেহালা চৌরাস্তা', 4120],
      ['Behala Bazar', 'বেহালা বাজার', 5460],
      ['Taratala', 'তারাতলা', 6490],
      ['Majerhat', 'মাঝেরহাট', 7740],
      ['Mominpur', 'মোমিনপুর', 8755],
      ['Khidirpur', 'খিদিরপুর', 9870, 1],
      ['Victoria', 'ভিক্টোরিয়া', 12025, 1],
      ['Park Street', 'পার্ক স্ট্রিট', 13290, 1],
      ['Esplanade', 'এসপ্ল্যানেড', 14215, 1],
    ]), 985),
    status: 'Open from Joka to Majerhat. The rest is under construction.',
  },
  // Orange Line, Kavi Subhash → Jai Hind (the airport): open to Beleghata, the rest being built or on trial
  'kk-orange': {
    ...route('kk-orange', 'Orange Line', 'অরেঞ্জ লাইন', { accent: '#e8701a', livery: KOL_BLUE, soft: '#f9d3b4', ink: '#ffffff' }, at([
      ['Kavi Subhash', 'কবি সুভাষ', 0],
      ['Satyajit Ray', 'সত্যজিৎ রায়', 1890],
      ['Jyotirindra Nandi', 'জ্যোতিরিন্দ্র নন্দী', 3280],
      ['Kavi Sukanta', 'কবি সুকান্ত', 4350],
      ['Hemanta Mukhopadhyay', 'হেমন্ত মুখোপাধ্যায়', 5400],
      ['VIP Bazar', 'ভি আই পি বাজার', 6680],
      ['Ritwik Ghatak', 'ঋত্বিক ঘটক', 7600],
      ['Barun Sengupta', 'বরুণ সেনগুপ্ত', 8850],
      ['Beleghata', 'বেলেঘাটা', 9790],
      ['Gour Kishore Ghosh', 'গৌর কিশোর ঘোষ', 11460],
      ['Nalban', 'নলবন', 12960],
      ['IT Centre', 'আই টি সেন্টার', 14250],
      ['Nabadiganta', 'নবদিগন্ত', 15380],
      ['Nazrul Tirtha', 'নজরুল তীর্থ', 16780],
      ['Swapnabhor', 'স্বপ্ন ভোর', 17770],
      ['Biswa Bangla Convention Centre', 'বিশ্ব বাংলা কনভেনশন সেন্টার', 19070],
      ['Shiksha Tirtha', 'শিক্ষা তীর্থ', 19990],
      ["Mother's Wax Museum", 'মাদার্স ওয়াক্স মিউজিয়াম', 21370],
      ['Eco Park', 'ইকো পার্ক', 22390],
      ['Mangaldeep', 'মঙ্গলদীপ', 23700],
      ['City Centre-2', 'সিটি সেন্টার-২', 24460],
      ['Chinar Park', 'চিনার পার্ক', 25370],
      ['VIP Road', 'ভি আই পি রোড', 27030],
      ['Jai Hind', 'জয় হিন্দ', 28900, 1],
    ]), 987),
    status: 'Open from Kavi Subhash to Beleghata. The rest is under construction or on trial.',
  },
  // Yellow Line, Noapara → Jai Hind (the airport): 4 stations
  'kk-yellow': {
    ...route('kk-yellow', 'Yellow Line', 'ইয়েলো লাইন', { accent: '#f2c318', livery: KOL_BLUE, soft: '#fbeaa6', ink: '#1b1b1b' }, at([
      ['Noapara', 'নোয়াপাড়া', 0],
      ['Dum Dum Cantonment', 'দমদম ক্যান্টনমেন্ট', 2800],
      ['Jessore Road', 'যশোহর রোড', 5365],
      ['Jai Hind', 'জয় হিন্দ', 6770, 1],
    ]), 989),
  },
  // Pink Line, Baranagar → Mangal Pandey (Barrackpore): approved, not begun
  'kk-pink': {
    ...route('kk-pink', 'Pink Line', 'পিঙ্ক লাইন', { accent: '#e0569a', livery: KOL_BLUE, soft: '#f7cade', ink: '#ffffff' }, at([
      ['Baranagar', 'বরানগর', 0],
      ['Krishna Kali', 'কৃষ্ণকলি', 1200],
      ['Acharya Prafulla Chandra', 'আচার্য প্রফুল্ল চন্দ্র', 2800],
      ['Gandhi Ashram', 'গান্ধী আশ্রম', 4200],
      ['Sarat Chandra', 'শরৎ চন্দ্র', 5400],
      ['Subhas Nagar', 'সুভাষ নগর', 6500],
      ['Rishi Bankim', 'ঋষি বঙ্কিম', 7900],
      ['Dr. Rajendra Prasad', 'ড. রাজেন্দ্র প্রসাদ', 8800],
      ['Shah Nawaz Khan', 'শাহ নওয়াজ খান', 10100],
      ['Anukul Thakur', 'অনুকূল ঠাকুর', 11400],
      ['Mangal Pandey', 'মঙ্গল পাণ্ডে', 12400],
    ]), 991),
    status: 'Approved, but not built.',
  },
}
const NEW_GARIA = { name: 'New Garia Depot', local: 'নিউ গড়িয়া ডিপো' }
const NOAPARA = { name: 'Noapara Depot', local: 'নোয়াপাড়া ডিপো' }
const KOL_DEPOTS: Record<KolLineId, Depot[]> = {
  'kk-blue': [
    { ...NOAPARA, near: 'Noapara' },
    { name: 'Tollygunge Depot', local: 'টালিগঞ্জ ডিপো', near: 'Mahanayak Uttam Kumar' },
    { ...NEW_GARIA, near: 'Kavi Subhash' },
  ],
  'kk-green': [{ name: 'Central Park Depot', local: 'সেন্ট্রাল পার্ক ডিপো', near: 'Central Park' }],
  'kk-purple': [{ name: 'Joka Depot', local: 'জোকা ডিপো', near: 'Joka' }],
  'kk-orange': [{ ...NEW_GARIA, near: 'Kavi Subhash' }],
  'kk-yellow': [{ ...NOAPARA, near: '' }],
  'kk-pink': [],
}

// Pune Metro, after its Wikipedia articles: station names, what is underground and what is open. The distances
// follow the stations' positions on OpenStreetMap, scaled to the length of the track mapped between the ends
// of the open sections; the extensions, not built yet, are scaled alike.
const PUN_LINES: Record<PunLineId, LineDef> = {
  // Purple Line (Line 1), Bhakti Shakti → Katraj: 23 stations, underground from Shivaji Nagar
  'pune-purple': {
    ...route(
    'pune-purple',
    'Purple Line',
    'जांभळी मार्गिका',
    { accent: '#93389f', livery: '#a23fb4', soft: '#e0b6e6', ink: '#ffffff' },
    at([
      ['Bhakti Shakti', 'भक्ती शक्ती', 0],
      ['Nigdi', 'निगडी', 630],
      ['Akurdi', 'आकुर्डी', 1710],
      ['Chinchwad', 'चिंचवड', 3460],
      ['PCMC', 'पिंपरी-चिंचवड महानगरपालिका', 4910],
      ['Sant Tukaram Nagar', 'संत तुकाराम नगर', 7070],
      ['Nashik Phata', 'नाशिक फाटा', 7830],
      ['Kasarwadi', 'कासारवाडी', 9180],
      ['Phugewadi', 'फुगेवाडी', 10240],
      ['Dapodi', 'दापोडी', 11130],
      ['Bopodi', 'बोपोडी', 12810],
      ['Khadki', 'खडकी', 13760],
      ['Range Hills', 'रेंज हिल्स', 15180],
      ['Shivaji Nagar', 'शिवाजी नगर', 17300, U],
      ['District Court', 'जिल्हा न्यायालय', 18290, U],
      ['Kasba Peth', 'कसबा पेठ', 18980, U],
      ['Mahatma Phule Mandai', 'महात्मा फुले मंडई', 19990, U],
      ['Swargate', 'स्वारगेट', 21490, U],
      ['Market Yard', 'मार्केट यार्ड', 22860, U],
      ['Bibwewadi', 'बिबवेवाडी', 24300, U],
      ['Padmavati', 'पद्मावती', 25930, U],
      ['Balaji Nagar', 'बालाजी नगर', 26820, U],
      ['Katraj', 'कात्रज', 27590, U],
    ]),
    1021,
    ),
    status: 'Open from PCMC to Swargate, but for Range Hills. The rest is under construction.',
  },

  // Aqua Line (Line 2), Chandni Chowk → Vitthalawadi: 29 stations, elevated. Its trains' trim is a deeper blue
  'pune-aqua': {
    ...route(
    'pune-aqua',
    'Aqua Line',
    'ॲक्वा मार्गिका',
    { accent: '#1597bd', livery: '#2f86c9', soft: '#a5dbea', ink: '#ffffff' },
    at([
      ['Chandni Chowk', 'चांदणी चौक', 0],
      ['Kothrud Bus Depot', 'कोथरूड बस डेपो', 700],
      ['Vanaz', 'वनाझ', 2070],
      ['Anand Nagar', 'आनंद नगर', 3090],
      ['Paud Phata', 'पौड फाटा', 3990],
      ['SNDT College', 'एसएनडीटी महाविद्यालय', 4750],
      ['Garware College', 'गरवारे महाविद्यालय', 5920],
      ['Deccan Gymkhana', 'डेक्कन जिमखाना', 6800],
      ['Chhatrapati Sambhaji Udyan', 'छत्रपती संभाजी उद्यान', 7340],
      ['PMC', 'पुणे महानगरपालिका', 8080],
      ['District Court', 'जिल्हा न्यायालय', 8750],
      ['RTO Pune', 'आर.टी.ओ. पुणे', 9660],
      ['Pune Railway Station', 'पुणे रेल्वे स्थानक', 10500],
      ['Ruby Hall Clinic', 'रुबी हॉल क्लिनिक', 11170],
      ['Bund Garden', 'बंड गार्डन', 12290],
      ['Yerwada', 'येरवडा', 12940],
      ['Kalyani Nagar', 'कल्याणी नगर', 15070],
      ['Ramwadi', 'रामवाडी', 16580],
      ['Viman Nagar', 'विमान नगर', 17990],
      ['Somnath Nagar', 'सोमनाथ नगर', 18900],
      ['Kharadi Bypass', 'खराडी बायपास', 19950],
      ['Tulaja Bhavani Nagar', 'तुळजा भवानी नगर', 21100],
      ['Ubale Nagar', 'उबाळे नगर', 22300],
      ['Upper Kharadi Road', 'अप्पर खराडी रस्ता', 23120],
      ['Wagheshwar Temple', 'वाघेश्वर मंदिर', 25040],
      ['Wagholi', 'वाघोली', 25560],
      ['Siddharth Nagar', 'सिद्धार्थ नगर', 26170],
      ['Bakori Phata', 'बकोरी फाटा', 27510],
      ['Vitthalawadi', 'विठ्ठलवाडी', 28700],
    ]),
    1022,
    ),
    status: 'Open from Vanaz to Ramwadi. Chandni Chowk and Kothrud Bus Depot are under construction; the line beyond Ramwadi is approved.',
  },

  // Pink Line (Line 3), Maan → District Court: 23 stations, elevated, on a third rail
  'pune-pink': {
    ...route(
    'pune-pink',
    'Pink Line',
    'गुलाबी मार्गिका',
    { accent: '#e0218a', livery: '#c4198c', soft: '#f8b4d6', ink: '#ffffff' },
    at([
      ['Maan', 'माण', 0],
      ['Maan - MIDC Circle Phase-II', 'माण - एमआयडीसी सर्कल फेज-II', 940],
      ['Maan Bus Depot', 'माण बस डेपो', 1950],
      ['Hinjawadi Phase-II Circle-II', 'हिंजवडी फेज-II सर्कल-II', 2950],
      ['Hinjawadi Phase-II Circle-I', 'हिंजवडी फेज-II सर्कल-I', 3870],
      ['Padmabhushan Chowk', 'पद्मभूषण चौक', 5070],
      ['Shree Shiv Chhatrapati Shivaji Maharaj Chowk Hinjawadi', 'श्री शिवछत्रपती शिवाजी महाराज चौक हिंजवडी', 6150],
      ['Hinjawadi Phase-I', 'हिंजवडी फेज-I', 7150],
      ['Wakad Chowk', 'वाकड चौक', 8400],
      ['Shree Shiv Chhatrapati Sports Complex Mahalunge', 'श्री शिवछत्रपती क्रीडा संकुल महाळुंगे', 9710],
      ['Mitcon Balewadi', 'मिटकॉन बालेवाडी', 10450],
      ['R K Laxman Museum Balewadi', 'आर.के. लक्ष्मण संग्रहालय बालेवाडी', 11090],
      ['Balewadi High Street', 'बालेवाडी हाय स्ट्रीट', 11650],
      ['Balewadi Phata', 'बालेवाडी फाटा', 12560],
      ['Baner Gaon', 'बाणेर गाव', 13890],
      ['Baner Pashan Link Road', 'बाणेर पाषाण जोडरस्ता', 14820],
      ['Aundh', 'औंध', 16110],
      ['Sakal Nagar', 'सकाळ नगर', 17450],
      ['Savitribai Phule Pune University', 'सावित्रीबाई फुले पुणे विद्यापीठ', 18400],
      ['Bhosale Nagar - RBI', 'भोसले नगर - आरबीआय', 19660],
      ['Agriculture College', 'कृषी महाविद्यालय', 20320],
      ['Shivaji Nagar', 'शिवाजी नगर', 21420],
      ['District Court', 'जिल्हा न्यायालय', 22110],
    ]),
    1023,
    ),
    status: 'Open since November 2026. A few of its stations are still to open.',
  },
}

const PUN_DEPOTS: Record<PunLineId, Depot[]> = {
  'pune-purple': [{ name: 'Range Hills Depot', local: 'रेंज हिल्स आगार', near: 'Range Hills' }],
  'pune-aqua': [{ name: 'Vanaz Depot', local: 'वनाझ आगार', near: 'Vanaz' }],
  'pune-pink': [{ name: 'Maan Depot', local: 'माण आगार', near: 'Maan' }],
}

/**
 * The Vande Bharat Express, all over the country on Indian Railways' main lines. The real runs are hundreds of
 * kilometres long, so the gaps between stops are shortened to a few kilometres each, the longer ones still longer.
 */
const VB_COLOURS: Record<VandeLook, Pick<Line, 'accent' | 'livery' | 'soft' | 'ink'>> = {
  blue: { accent: '#1f45a8', livery: '#1b3a94', soft: '#b9c8f0', ink: '#ffffff' },
  saffron: { accent: '#d9560f', livery: '#ee6a1c', soft: '#ffd2b3', ink: '#ffffff' },
  sleeper: { accent: '#b8430c', livery: '#ee6a1c', soft: '#ffd2b3', ink: '#ffffff' },
}
const VB_LINES: LineDef[] = VANDE.map(([number, numbers, name, km, kmh, coaches, look, calls]) => {
  let x = 0
  const stations = calls.map(([s, at], i): Station => {
    if (i) x += Math.round((2600 + 25 * Math.min(400, at - calls[i - 1][1])) / 10) * 10
    return { name: VANDE_STATIONS[s][0], local: VANDE_STATIONS[s][1], x }
  })
  const ends = [stations[0], stations[stations.length - 1]]
  return {
    id: `vb-${number}`,
    name: `${name} Vande Bharat${look === 'sleeper' ? ' Sleeper' : ''}`,
    local: `${ends[0].local} – ${ends[1].local} वंदे भारत`,
    ...VB_COLOURS[look],
    stations,
    ...autoRoute(stations, Number(number), -Infinity, true),
    depots: [],
    atGrade: true,
    vande: { number, numbers, km, kmh, coaches, look },
  }
})

const ALL_LINES: Line[] = [
  ...VB_LINES.map((l): Line => ({ ...l, city: 'vnd' })),
  ...Object.values(BLR_LINES).map((l): Line => ({ ...l, city: 'blr', depots: BLR_DEPOTS[l.id as BlrLineId] })),
  ...Object.values(CHN_LINES).map((l): Line => ({ ...l, city: 'chn', depots: CHN_DEPOTS[l.id as ChnLineId] })),
  ...Object.values(CHS_LINES).map((l): Line => ({ ...l, city: 'chs', depots: CHS_DEPOTS[l.id as ChsLineId] })),
  ...Object.values(CMO_LINES).map((l): Line => ({ ...l, city: 'cmo', depots: CMO_DEPOTS[l.id as CmoLineId] })),
  ...Object.values(MUM_LINES).map((l): Line => ({ ...l, city: 'mum', depots: MUM_DEPOTS[l.id as MumLineId] })),
  { ...MONO_LINE, city: 'mno', depots: [{ name: 'Wadala Depot', local: 'वडाळा डेपो', near: 'Wadala Depot' }] },
  ...Object.values(MBS_LINES).map((l): Line => ({ ...l, city: 'mbs', depots: MBS_DEPOTS[l.id as MbsLineId] })),
  ...Object.values(PUN_LINES).map((l): Line => ({ ...l, city: 'pun', depots: PUN_DEPOTS[l.id as PunLineId] })),
  ...Object.values(DEL_LINES).map((l): Line => ({ ...l, city: 'del', depots: DEL_DEPOTS[l.id as DelLineId] })),
  ...Object.values(KOL_LINES).map((l): Line => ({ ...l, city: 'kol', depots: KOL_DEPOTS[l.id as KolLineId] })),
  ...Object.values(KOC_LINES).map((l): Line => ({ ...l, city: 'koc', depots: KOC_DEPOTS[l.id as KocLineId] })),
  ...Object.values(KWM_LINES).map((l): Line => ({ ...l, city: 'kwm' })),
  ...Object.values(MWM_LINES).map((l): Line => ({ ...l, city: 'mwm' })),
  ...Object.values(GGN_LINES).map((l): Line => ({ ...l, city: 'ggn', depots: GGN_DEPOTS[l.id as GgnLineId] })),
]

/**
 * The same interchange under two names: Chennai's suburban stations (left) and the metro stations
 * they connect with, and the Mumbai Metro stations that are joined but named differently on each line
 */
const SAME_STATION: [string, string][] = [
  ['Salt Lake Sector-V', 'IT Centre'],
  ['Moore Market Complex', 'Puratchi Thalaivar Dr. M.G.R. Central'],
  ['Chennai Egmore', 'Egmore'],
  ['Washermanpet', 'Washermenpet'],
  ['Perambur', 'Perambur Metro'],
  ['Chetpet', 'Chetpet Metro'],
  ['Tirusulam', 'Chennai Airport'],
  ['Park Town', 'Puratchi Thalaivar Dr. M.G.R. Central'],
  ['Tambaram East', 'Tambaram'],
  ['Medavakkam', 'Medavakkam Junction'],
  ['Porur', 'Porur Junction'],
  ['Kathipara Junction', 'Arignar Anna Alandur'],
  ['Vadapalani Junction', 'Vadapalani'],
  ['D N Nagar', 'Andheri (West)'],
  ['Western Express Highway', 'Gundavali'],
  ['Adarsh Nagar', 'Lower Oshiwara'],
  ['JVLR Junction', 'Jogeshwari (East)'],
  ['SEEPZ Village', 'Aarey JVLR'],
  ['Kanjurmarg (West)', 'Gandhi Nagar (Kanjurmarg)'],
  ['Income Tax Office', 'Bandra Kurla Complex'],
  ['Eastern Express Highway', 'Siddharth Colony'],
  ['Miragaon', 'Shivaji Chowk (Mira Road)'],
  ['Bhakti Park', 'Bhakti Park (Wadala)'],
  ['Sant Gadge Maharaj Chowk', 'Mahalaxmi Metro'],
  // Mumbai's suburban stations and the metro and monorail stations, or each other, that they adjoin
  ['Chhatrapati Shivaji Maharaj Terminus', 'CSMT Metro'],
  ['Mumbai Central', 'Jagannath Shankar Sheth Metro'],
  ['Mahalaxmi', 'Mahalaxmi Metro'],
  ['Mahalaxmi', 'Sant Gadge Maharaj Chowk'],
  ['Dadar', 'Dadar Metro'],
  ['Parel', 'Prabhadevi'],
  ['Matunga', 'Matunga Road'],
  ['Santacruz', 'Santacruz Metro'],
  ['Santacruz', 'Khira Nagar'],
  ['Jogeshwari', 'Jogeshwari (West)'],
  ['Kanjur Marg', 'Kanjurmarg (West)'],
  ['Kanjur Marg', 'Gandhi Nagar (Kanjurmarg)'],
  ['Wadala Road', 'Wadala Bridge'],
  ['Tilak Nagar', 'Lokmanya Tilak Terminus'],
  ['Kalyan Junction', 'Kalyan Railway Station'],
  ['Bhiwandi Road', 'Anjur Phata'],
  // Delhi: joined by a skywalk
  ['Dhaula Kuan', 'Durgabai Deshmukh South Campus'],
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
    if (l.vande) { // too many to name at the big stations
      s.note = `Change here for ${others.length} other Vande Bharat ${others.length > 1 ? 'trains' : 'train'}`
      s.localNote = `यहाँ से ${others.length} और वंदे भारत ${others.length > 1 ? 'ट्रेनें मिलती हैं' : 'ट्रेन मिलती है'}`
      continue
    }
    const city = CITIES[l.city]
    // sections of one line go by its name, except from another section of the same line
    const labels = others.map((o) => (o.group && o.group !== l.group ? o.group : o))
    const names = [...new Set(labels.map((o) => o.name.toUpperCase()))]
    s.note = `Change here for ${names.length > 2 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names.join(' and ')}`
    s.localNote = city.text.changeFor([...new Set(labels.map((o) => o.local.replace(city.text.lineWord, '')))])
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
  CARS = LINE.cars ?? CITY.cars
  TRAIN_LEN = CARS * CAR_LEN + (CARS - 1) * CAR_GAP
  const water = !!LINE.water
  LINE_MAX = LINE.vande ? LINE.vande.kmh : LINE.water ? (LINE.water.kmh ?? 19) : 80
  OOS_MAX = LINE.vande ? 180 : LINE.water ? LINE_MAX + 21 : 150 // (Vande Bharat's design speed)
  DOOR_OFFSETS = LINE.vande ? VANDE_DOORS : water ? BOAT_DOORS : TRAIN_DOORS
  PLATFORM_FROM = water ? -34 : -140
  PLATFORM_TO = water ? 6 : 10
  STATIONS = LINE.stations
  LAST = STATIONS.length - 1
  LIMIT_ZONES = LINE.limits
  SIGNAL_POSITIONS = LINE.signalsUp
  SIGNAL_POSITIONS_DOWN = LINE.signalsDown
  CURVES = LINE.curves
}

const BOAT_WORDS: [RegExp, string][] = [
  [/\btrain(s?)\b/g, 'boat$1'],
  [/\bTrain(s?)\b/g, 'Boat$1'],
  [/\bstation(s?)\b/g, 'terminal$1'],
  [/\bStation(s?)\b/g, 'Terminal$1'],
  [/\bplatform\b/g, 'jetty'],
  [/\bcoach\b/g, 'cabin'],
  [/\bchanges ends\b/g, 'turns round'],
  [/\bchange ends\b/g, 'turn round'],
  [/\bChange ends\b/g, 'Turn round'],
  [/\bChanged ends\b/g, 'Turned round'],
  [/\bChanging ends\b/g, 'Turning round'],
  [/\bend of the line\b/g, 'end of the route'],
]
/** Text for the player, or HTML (its tags are left alone): on the Water Metros, about boats and terminals instead of trains and stations */
export function words(s: string): string {
  if (!LINE.water) return s
  return s
    .split(/(<[^>]*>)/)
    .map((part, i) => (i % 2 ? part : BOAT_WORDS.reduce((t, [a, b]) => t.replace(a, b), part)))
    .join('')
}
