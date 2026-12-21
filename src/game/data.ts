export interface Station {
  name: string
  /** Tamil name, as on the in-train and platform boards */
  ta: string
  /** Where the front of the train should stop, in metres along the line */
  x: number
  note?: string
  /** The note in Tamil, for the announcements */
  taNote?: string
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

// Train: 4 coaches (91 m), as CMRL runs them
export const CARS = 4
export const CAR_LEN = 22
export const CAR_GAP = 1
export const TRAIN_LEN = CARS * CAR_LEN + (CARS - 1) * CAR_GAP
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

export type LineId = 'blue' | 'green' | 'purple' | 'orange' | 'red'

/** CMRL's royal blue: the cab ends and the stripes along every train */
export const CMRL_BLUE = '#1e4fc8'

/** A train depot beside the line: stabling sidings and a maintenance shed, joined to the line by a ramp */
export interface Depot {
  name: string
  ta: string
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
  ta: string
  /** Line colour (route maps, boards, the cab-end emblem) */
  accent: string
  /** Colour of the cab ends and stripes along the trains */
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

/** [English name, Tamil name, 1 if underground] */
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
  return list.map(([name, ta, u], i) => {
    if (i) x += Math.round(((w[i - 1] / sum) * total) / 10) * 10
    return { name, ta, x, ...(u ? { underground: true } : {}) }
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
function line(id: LineId, name: string, ta: string, colours: Pick<Line, 'accent' | 'livery' | 'soft' | 'ink'>, list: Stop[], total: number, seed: number): Line {
  const stations = stops(list, total, seed)
  return { id, name, ta, ...colours, stations, ...autoRoute(stations, seed + 1), depots: [] }
}

// Station lists follow the Chennai Metro map (CMRL Phase 1 and the Phase 2 lines due in 2026),
// with the Tamil names as on the station boards. Blue and Green run underground through the old
// city and elevated beyond it; Purple runs underground from Madhavaram to Thiruvanmiyur, then up
// Old Mahabalipuram Road on a viaduct; Orange is underground from Light House to Kodambakkam;
// Red is elevated throughout. Interchange stations share the other line's name so the boards
// pick them up.
const U = 1 as const

export const LINES: Record<LineId, Line> = {
  // Blue Line (Line 1), Wimco Nagar Depot → Chennai Airport: 26 stations, 32.6 km
  blue: line(
    'blue',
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
  green: line(
    'green',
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
  purple: line(
    'purple',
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
  orange: line(
    'orange',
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
  red: line(
    'red',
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
const DEPOTS: Record<LineId, Depot[]> = {
  blue: [{ name: 'Wimco Nagar Depot', ta: 'விம்கோ நகர் பணிமனை', near: 'Wimco Nagar Depot' }],
  green: [{ name: 'Koyambedu Depot', ta: 'கோயம்பேடு பணிமனை', near: 'Koyambedu' }],
  purple: [
    { name: 'Madhavaram Depot', ta: 'மாதவரம் பணிமனை', near: 'Madhavaram Milk Colony' },
    { name: 'SIPCOT Depot', ta: 'சிப்காட் பணிமனை', near: 'SIPCOT 2' },
  ],
  orange: [{ name: 'Poonamallee Depot', ta: 'பூந்தமல்லி பணிமனை', near: 'Poonamallee Bypass' }],
  red: [{ name: 'Madhavaram Depot', ta: 'மாதவரம் பணிமனை', near: 'Madhavaram Milk Colony' }],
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
// and in the announcements ("Change here for GREEN LINE")
for (const l of Object.values(LINES)) {
  for (const s of l.stations) {
    const others = Object.values(LINES).filter((o) => o !== l && o.stations.some((t) => t.name === s.name))
    if (!others.length) continue
    const ta = others.map((o) => o.ta.replace(' வழித்தடம்', ''))
    s.note = `Change here for ${others.map((o) => o.name.toUpperCase()).join(' and ')}`
    s.taNote = others.length === 1 ? `${ta[0]} வழித்தடத்திற்கு இங்கே மாறவும்` : `${ta.join(' மற்றும் ')} வழித்தடங்களுக்கு இங்கே மாறவும்`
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
export let LINE: Line = LINES.blue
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
  LINE = LINES[id] ?? LINES.blue
  STATIONS = LINE.stations
  LAST = STATIONS.length - 1
  LIMIT_ZONES = LINE.limits
  SIGNAL_POSITIONS = LINE.signalsUp
  SIGNAL_POSITIONS_DOWN = LINE.signalsDown
  CURVES = LINE.curves
}
