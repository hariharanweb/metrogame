import {
  ALIGN_TOLERANCE,
  LIMIT_ZONES,
  LINE_MAX,
  OOS_MAX,
  PLATFORM_FROM,
  PLATFORM_TO,
  SIGNAL_POSITIONS,
  SIGNAL_POSITIONS_DOWN,
  STATIONS,
  TRAIN_LEN,
  doorPositions,
  LINE,
  words,
  originOf,
  runTime,
  stopMark,
  terminusOf,
  type Dir,
} from './data'

export type Doors = 'closed' | 'opening' | 'open' | 'closing'
export type MsgKind = 'info' | 'good' | 'warn' | 'bad'
export type GameEvent =
  | 'chime'
  | 'atp'
  | 'signal'
  | 'stop'
  /** doors opening at a platform (announce "This is …") */
  | 'arrive'
  /** doors closing (warning beeps + "Please stand clear of the doors") */
  | 'closing'
  /** left a station (announce "Next station is …") */
  | 'depart'
  /** about 400 m out from the next stop (announce "Arriving at …") */
  | 'approach'
  /** changed ends at a terminus: now running the other way */
  | 'uturn'
  /** went out of service, or back into service */
  | 'service'

export interface Msg {
  id: number
  text: string
  kind: MsgKind
  age: number
}

export interface Person {
  x: number
  /** distance back from the platform edge in metres (negative = inside the train) */
  d: number
  targetX: number
  targetD: number
  delay: number
  state: 'wait' | 'walk' | 'fade' | 'gone'
  alpha: number
  color: string
  skin: string
  height: number
  boarding: boolean
}

export interface Signal {
  x: number
  red: boolean
  timer: number | null
}

export interface StopResult {
  station: string
  missed: boolean
  error: number
  grade: string
  accPts: number
  timeDelta: number
  timePts: number
  penalties: number
  boarded: number
}

export interface Dwell {
  station: number
  t: number
  done: boolean
  boarded: number
}

export interface Game {
  /** Position of the train front along the line (m) */
  x: number
  /** Speed in the cab's frame: + = the way the cab faces, - = backing up in R */
  v: number
  /** Which way the train is running: up towards the last station or down towards the first */
  dir: Dir
  /** Out of service: no stops, no points, up to OOS_MAX */
  oos: boolean
  /** Trips driven: a new one starts every time the train changes ends */
  trip: number
  /** Where this trip began, and the clock and score then */
  tripFrom: { station: number; time: number; score: number }
  /** Seconds stopped at a terminus while out of service (changes ends after a moment) */
  turnT: number
  /** Knob as a power level: -4 = EB, 0 = N, 1 = R creep, 2 = D, 3 = S (braking is `brake`) */
  notch: number
  /** BRAKE button held: service brake, power cut, knob stays where it is */
  brake: boolean
  reverse: boolean
  doors: Doors
  doorT: number
  target: number
  dwell: Dwell | null
  time: number
  due: number
  score: number
  passengers: number
  segPenalty: number
  reversedThisSeg: boolean
  atp: string | null
  overspeed: boolean
  /** Fined for the current overspeed already (cleared once back under the limit) */
  overspeedFined: boolean
  signals: Signal[]
  people: Person[][]
  results: StopResult[]
  msgs: Msg[]
  events: GameEvent[]
  finished: boolean
  tractionWarned: boolean
  /** Tractive / braking effort actually being applied (m/s²): it builds up at a limited jerk rate */
  tract: number
  brk: number
  approachAnnounced: boolean
}


// Rates in the range of a modern standard-gauge metro (about 1 m/s² either way)
const ACCEL = [0.45, 0.8, 1.0] // R creep, D, S — m/s² up to the base speed
const BASE_SPEED = 10 // m/s (36 km/h): constant-power region above this, so pull fades with speed
const BASE_SPEED_VANDE = 24 // Vande Bharat: 0 to 100 km/h in under a minute
const BASE_SPEED_OOS = 32 // out of service the limits are lifted, with enough power to reach 150 km/h
const DECEL = [0.6, 1.0, 1.15, 1.3] // effective notch -1..-4 (service brake is -2, EB is -4)
const JERK = 0.8 // m/s³: how fast traction and service braking build up or ease off
const JERK_EB = 2.5 // emergency brake bites much harder
const REVERSE_MAX = 10 // km/h

const SHIRTS = ['#3b5ba5', '#d9534f', '#f0ad4e', '#5cb85c', '#8e44ad', '#16a085', '#e67e22', '#34495e', '#e84393', '#00897b', '#6d4c41', '#fdd835']
const SKINS = ['#8d5a3b', '#a8714f', '#6b4429', '#c68b62', '#7a4b2f']

const rand = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)]
let msgId = 0

function makePerson(x: number, boarding: boolean): Person {
  return {
    x,
    d: boarding ? rand(0.6, 4.5) : -0.8,
    targetX: x,
    targetD: boarding ? -0.8 : rand(1.5, 4.5),
    delay: 0,
    state: 'wait',
    alpha: boarding ? 1 : 0,
    color: pick(SHIRTS),
    skin: pick(SKINS),
    height: rand(1.5, 1.85),
    boarding,
  }
}

/** Passengers waiting on the platforms for a trip in this direction (none where it ends) */
function waitingPeople(dir: Dir): Person[][] {
  return STATIONS.map((st, i) => {
    if (i === terminusOf(dir)) return []
    const n = Math.floor(rand(6, 15))
    return Array.from({ length: n }, () => makePerson(st.x + rand(PLATFORM_FROM + 6, PLATFORM_TO - 10), true))
  })
}

function makeSignals(dir: Dir): Signal[] {
  return (dir > 0 ? SIGNAL_POSITIONS : SIGNAL_POSITIONS_DOWN).map((x) => ({ x, red: Math.random() < 0.8, timer: null }))
}

/**
 * A new game, boarding at the first station; or, after changing lines, at `from.station`
 * running in `from.dir`.
 */
export function newGame(from: { station: number; dir: Dir } = { station: 0, dir: 1 }): Game {
  const { station: i, dir } = from
  const g: Game = {
    x: stopMark(i, dir),
    v: 0,
    dir,
    oos: false,
    trip: 1,
    tripFrom: { station: i, time: 0, score: 0 },
    turnT: 0,
    notch: 0,
    brake: false,
    reverse: false,
    doors: 'open',
    doorT: 1,
    target: i === originOf(dir) ? i + dir : i, // a fresh start shows the next stop, as before
    dwell: { station: i, t: 0, done: false, boarded: 0 },
    time: 0,
    due: 0,
    score: 0,
    passengers: 0,
    segPenalty: 0,
    reversedThisSeg: false,
    atp: null,
    overspeed: false,
    overspeedFined: false,
    signals: makeSignals(dir),
    people: waitingPeople(dir),
    results: [],
    msgs: [],
    events: [],
    finished: false,
    tractionWarned: false,
    tract: 0,
    brk: 0,
    approachAnnounced: false,
  }
  beginBoarding(g, i, false)
  say(g, `Boarding at ${STATIONS[i].name}`, 'info')
  return g
}

export function say(g: Game, text: string, kind: MsgKind = 'info') {
  text = words(text)
  g.msgs.push({ id: ++msgId, text, kind, age: 0 })
  if (g.msgs.length > 4) g.msgs.shift()
}

function penalty(g: Game, pts: number) {
  if (g.oos) return // out of service: no points either way
  g.score -= pts
  g.segPenalty += pts
}

/** Speed limit (km/h) for the whole train: a zone applies while any part of the train is inside it */
export function limitAt(x: number, dir: Dir = 1): number {
  const lo = dir > 0 ? x - TRAIN_LEN : x
  const hi = dir > 0 ? x : x + TRAIN_LEN
  let lim = LINE_MAX
  for (const z of LIMIT_ZONES) if (hi > z.from && lo < z.to) lim = Math.min(lim, z.kmh)
  return lim
}

/** The line speed where the train is: the limits are lifted when it's out of service */
export function lineLimit(g: Game): number {
  if (!g.oos) return limitAt(g.x, g.dir)
  // ATP still protects the buffer stop: a braking curve (0.9 m/s²) down to the end of the line
  const toEnd = (stopMark(terminusOf(g.dir), g.dir) - g.x) * g.dir + 40
  const curve = Math.sqrt(2 * 0.9 * Math.max(0, toEnd)) * 3.6
  return Math.max(0, Math.min(OOS_MAX, Math.floor(curve)))
}

/** What ATP enforces right now (reversing is always capped) */
export function speedLimit(g: Game): number {
  return g.reverse ? REVERSE_MAX : lineLimit(g)
}

export function nextLimit(g: Game): { kmh: number; dist: number } | null {
  if (g.oos) return null
  for (const z of g.dir > 0 ? LIMIT_ZONES : [...LIMIT_ZONES].reverse()) {
    const dist = g.dir > 0 ? z.from - g.x : g.x - z.to
    if (dist > 0 && dist < (LINE.vande ? 1400 : 600)) return { kmh: z.kmh, dist }
  }
  return null
}

export function nextSignal(g: Game): { red: boolean; dist: number } | null {
  for (const s of g.signals) {
    const dist = (s.x - g.x) * g.dir
    if (dist > 0 && dist < (g.oos || LINE.vande ? 1600 : 800)) return { red: s.red, dist }
  }
  return null
}

export function kmh(g: Game) {
  return Math.abs(g.v) * 3.6
}

/** Signed distance from the train front to the next stop mark (positive = still ahead) */
export function distToStop(g: Game) {
  return (stopMark(g.target, g.dir) - g.x) * g.dir
}

/** The station this trip ends at */
export const terminus = (g: Game) => terminusOf(g.dir)

function beginBoarding(g: Game, i: number, alight: boolean) {
  const st = STATIONS[i]
  const doors = doorPositions(g.x, g.dir)
  const nearest = (x: number) => doors.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a))
  for (const p of g.people[i]) {
    if (p.boarding && p.state === 'wait') {
      p.targetX = nearest(p.x)
      p.delay = rand(0.3, 2.8)
    }
  }
  if (alight) {
    const n = Math.floor(i === terminusOf(g.dir) ? rand(16, 24) : rand(3, 9))
    for (let k = 0; k < n; k++) {
      const d = pick(doors)
      const p = makePerson(d, false)
      p.targetX = Math.min(st.x + PLATFORM_TO - 3, Math.max(st.x + PLATFORM_FROM + 3, d + rand(-14, 14)))
      p.delay = rand(0, 1.5)
      g.people[i].push(p)
    }
  }
}

function updatePeople(g: Game, dt: number) {
  const dwell = g.dwell!
  dwell.t += dt
  let active = 0
  for (const p of g.people[dwell.station]) {
    if (p.state === 'gone') continue
    active++
    if (p.state === 'wait' && dwell.t >= p.delay) {
      p.state = 'walk'
      p.alpha = 1
    }
    if (p.state === 'walk') {
      const dx = p.targetX - p.x
      const dd = p.targetD - p.d
      const len = Math.hypot(dx, dd)
      const step = 1.5 * dt
      if (len <= step) {
        p.x = p.targetX
        p.d = p.targetD
        if (p.boarding) {
          p.state = 'gone'
          dwell.boarded++
          g.passengers++
        } else p.state = 'fade'
      } else {
        p.x += (dx / len) * step
        p.d += (dd / len) * step
      }
    } else if (p.state === 'fade') {
      p.alpha -= dt * 1.5
      if (p.alpha <= 0) p.state = 'gone'
    }
  }

  if (active === 0) {
    dwell.done = true
    const r = g.results[g.results.length - 1]
    if (r && dwell.station !== originOf(g.dir)) r.boarded = dwell.boarded
    if (dwell.station === terminusOf(g.dir)) {
      g.finished = true
      say(g, 'Everyone is off — close the doors to change ends', 'good')
    } else {
      say(g, 'Boarding complete — close the doors', 'info')
    }
  }
}

function arrive(g: Game) {
  const st = STATIONS[g.target]
  const err = -distToStop(g)
  const abs = Math.abs(err)
  const [grade, accPts] =
    abs <= 0.5 ? ['Perfect stop', 300] : abs <= 1.5 ? ['Great stop', 200] : abs <= 3 ? ['Good stop', 120] : ['Doors aligned', 50]

  const delta = g.time - g.due
  let timePts = 100
  if (delta > 5) timePts = Math.max(-100, -Math.round((delta - 5) * 2))
  else if (delta < -5) timePts = Math.max(-50, -Math.round(-delta - 5))

  if (g.reversedThisSeg) {
    penalty(g, 50)
    say(g, 'Reversing at the platform: −50', 'warn')
  }

  g.score += accPts + timePts
  g.results.push({
    station: st.name,
    missed: false,
    error: err,
    grade,
    accPts,
    timeDelta: delta,
    timePts,
    penalties: g.segPenalty,
    boarded: 0,
  })

  say(g, `${grade}! ${abs.toFixed(1)} m off  +${accPts}`, accPts >= 120 ? 'good' : 'info')
  if (Math.abs(delta) <= 5) say(g, 'Right on time  +100', 'good')
  else say(g, `${Math.abs(Math.round(delta))} s ${delta > 0 ? 'late' : 'early'}  ${timePts}`, 'warn')

  g.dwell = { station: g.target, t: 0, done: false, boarded: 0 }
  g.doors = 'opening'
  g.events.push('arrive')
  beginBoarding(g, g.target, true)
}

function depart(g: Game) {
  const from = g.dwell!.station
  g.dwell = null
  g.target = from + g.dir
  g.due = g.time + runTime(from, g.target)
  g.segPenalty = 0
  g.reversedThisSeg = false
  g.tractionWarned = false
  g.approachAnnounced = false
  g.events.push('depart')
  say(g, `Next station: ${STATIONS[g.target].name}`, 'info')
}

export function update(g: Game, dt: number) {
  g.time += dt
  for (const m of g.msgs) m.age += dt
  g.msgs = g.msgs.filter((m) => m.age < 4)

  // Doors
  if (g.doors === 'opening') {
    g.doorT = Math.min(1, g.doorT + dt / 1.2)
    if (g.doorT >= 1) g.doors = 'open'
  } else if (g.doors === 'closing') {
    g.doorT = Math.max(0, g.doorT - dt / 1.6)
    if (g.doorT <= 0) {
      g.doors = 'closed'
      if (g.dwell?.done) {
        if (g.dwell.station === terminusOf(g.dir)) uTurn(g)
        else depart(g)
      }
    }
  }
  if (g.dwell && g.doors === 'open' && !g.dwell.done) updatePeople(g, dt)

  // Traction and braking
  let notch = effectiveNotch(g)
  if (notch > 0 && g.doors !== 'closed') {
    notch = 0
    if (!g.tractionWarned) {
      say(g, 'Doors open — traction locked', 'warn')
      g.tractionWarned = true
    }
  }
  const speed = Math.abs(g.v)
  const dir = g.reverse ? -1 : 1
  // demanded effort, then let the applied effort follow it at a limited rate (no instant kicks)
  let wantT = 0
  const base = g.oos ? BASE_SPEED_OOS : LINE.vande ? BASE_SPEED_VANDE : BASE_SPEED
  // speed governors: reversing creeps, and out of service the power cuts out at OOS_MAX
  const capped = (g.reverse && speed * 3.6 >= REVERSE_MAX) || (g.oos && speed * 3.6 >= OOS_MAX)
  if (notch > 0 && !capped) wantT = ACCEL[notch - 1] * (LINE.water ? 0.4 : 1) * Math.min(1, base / Math.max(speed, 1))
  const wantB = notch < 0 ? DECEL[-notch - 1] : 0
  const ramp = (cur: number, want: number, rate: number) => cur + Math.max(-rate * dt, Math.min(rate * dt, want - cur))
  g.tract = ramp(g.tract, wantT, notch === -4 ? JERK_EB * 2 : JERK)
  g.brk = ramp(g.brk, wantB, notch === -4 ? JERK_EB : JERK)
  const a = g.tract * dir
  // rolling resistance + aerodynamic drag (Davis-style)
  let decel = 0.012 + 0.00035 * speed * speed + g.brk

  let v = g.v + a * dt
  const sp = Math.abs(v)
  const nsp = Math.max(0, sp - decel * dt)
  v = sp > 0 ? (v / sp) * nsp : 0
  const prevX = g.x
  const wasMoving = speed > 0
  g.v = v
  g.x += v * g.dir * dt
  if (wasMoving && v === 0) g.events.push('stop')
  if (!g.oos && !g.approachAnnounced && !g.dwell && distToStop(g) < (LINE.water ? 7 * LINE_MAX : LINE.vande ? 1100 : 400)) {
    g.approachAnnounced = true
    g.events.push('approach')
  }

  // Overspeed: warned and fined (once per offence), but never braked for you
  const k = kmh(g)
  const limit = speedLimit(g)
  g.overspeed = k > limit + 0.5
  if (!g.overspeedFined && k > limit + 3) {
    g.overspeedFined = true
    penalty(g, 100)
    say(g, g.oos ? 'Overspeed!' : 'Overspeed!  −100', 'bad')
    g.events.push('atp')
  }
  if (g.overspeedFined && k <= limit) g.overspeedFined = false

  // The only automatic brake left: stop the train before it runs off the end of the viaduct
  const pv = g.v * g.dir // speed along the line
  const room = pv > 0 ? STATIONS[STATIONS.length - 1].x + 290 - g.x : g.x - (stopMark(0, -1) - 290)
  if (!g.atp && pv !== 0 && (pv * pv) / (2 * 1.2) >= room) {
    g.atp = 'End of line'
    say(g, 'Emergency stop — end of the line', 'bad')
    g.events.push('atp')
  }
  if (g.atp && g.v === 0) {
    g.atp = null
    say(g, 'ATP released', 'info')
  }

  // Signals
  for (const s of g.signals) {
    const ahead = (s.x - g.x) * g.dir
    // at out-of-service speeds the signal is seen (and starts to clear) from further away
    if (s.red && s.timer === null && ahead > 0 && ahead < (g.oos || LINE.vande ? 1500 : 650)) s.timer = rand(6, 14)
    if (s.red && s.timer !== null) {
      s.timer -= dt
      if (s.timer <= 0) {
        s.red = false
        say(g, 'Signal cleared — proceed', 'good')
        g.events.push('signal')
      }
    }
    if (s.red && (s.x - prevX) * g.dir > 0 && ahead <= 0) {
      s.red = false
      penalty(g, 300)
      say(g, g.oos ? 'Passed a red signal!' : 'Passed a red signal!  −300', 'bad')
      g.events.push('atp')
    }
  }

  // Out of service: run straight through the stations, then change ends at the terminus
  if (g.oos && !g.dwell && g.target !== terminusOf(g.dir) && distToStop(g) < -ALIGN_TOLERANCE) g.target += g.dir
  if (g.oos && !g.dwell && g.target === terminusOf(g.dir) && g.v === 0 && Math.abs(distToStop(g)) <= 40 && effectiveNotch(g) <= 0) {
    g.turnT += dt
    if (g.turnT > 2) uTurn(g)
  } else g.turnT = 0

  // Ran past the platform
  if (!g.oos && !g.dwell && g.target !== terminusOf(g.dir) && -distToStop(g) > 150) {
    const st = STATIONS[g.target]
    g.score -= 250
    g.results.push({ station: st.name, missed: true, error: 0, grade: 'Missed', accPts: -250, timeDelta: 0, timePts: 0, penalties: g.segPenalty, boarded: 0 })
    say(g, `Missed ${st.name}!  −250`, 'bad')
    g.target += g.dir
    g.due += runTime(g.target - g.dir, g.target) + 15
    g.segPenalty = 0
    g.reversedThisSeg = false
    g.approachAnnounced = false // the next stop still has to be announced
  }
}

/**
 * Change ends at a terminus: the driver walks to the other cab, the train crosses to the
 * departure platform and the destination flips to the other end of the line.
 */
function uTurn(g: Game) {
  const i = g.dwell?.station ?? g.target
  g.dir = -g.dir as Dir
  g.x = stopMark(i, g.dir)
  g.v = 0
  g.reverse = false
  g.notch = 0
  g.tract = g.brk = 0
  g.atp = null
  g.overspeed = false
  g.turnT = 0
  g.trip++
  g.tripFrom = { station: i, time: g.time, score: g.score }
  g.finished = false
  g.results = []
  g.signals = makeSignals(g.dir)
  g.people = waitingPeople(g.dir)
  g.segPenalty = 0
  g.reversedThisSeg = false
  g.tractionWarned = false
  g.approachAnnounced = false
  g.events.push('uturn')
  const dest = STATIONS[terminusOf(g.dir)].name
  if (g.oos) {
    g.dwell = null
    g.target = i + g.dir
    say(g, `Changed ends — running back to ${dest}`, 'info')
    return
  }
  // back in service: open up on the departure platform for the people waiting there
  g.target = i
  g.due = g.time
  g.dwell = { station: i, t: 0, done: false, boarded: 0 }
  g.doors = 'opening'
  beginBoarding(g, i, false)
  say(g, `Changed ends — this train now goes to ${dest}`, 'info')
}

/** The OUT OF SERVICE switch: no stops, no points, and the limits are lifted to OOS_MAX */
export function setOutOfService(g: Game, on: boolean) {
  if (on === g.oos) return
  if (on) {
    if (g.doors !== 'closed') return say(g, 'Close the doors before going out of service', 'warn')
    g.oos = true
    say(g, `OUT OF SERVICE — no stops, no points, up to ${OOS_MAX} km/h`, 'warn')
  } else {
    const lim = limitAt(g.x, g.dir)
    if (kmh(g) > lim) return say(g, `Slow to ${lim} km/h before going back into service`, 'warn')
    g.oos = false
    // pick up at the next station ahead
    let t = g.target
    while (t !== terminusOf(g.dir) && (stopMark(t, g.dir) - g.x) * g.dir < -ALIGN_TOLERANCE) t += g.dir
    g.target = t
    const d = distToStop(g)
    g.due = g.time + Math.max(0, d) / 13 + 10
    g.segPenalty = 0
    g.reversedThisSeg = false
    g.approachAnnounced = d < 400
    say(g, `Back in service — next stop ${STATIONS[t].name}`, 'good')
  }
  g.events.push('service')
}

// ---- Driver controls ----

/** Master-controller knob positions, in clockwise order. Braking is the separate BRAKE button. */
export const LEVER = ['EB', 'R', 'N', 'D', 'S'] as const
export type Lever = (typeof LEVER)[number]

/** Service brake applied while the BRAKE button is held (B2). */
const SERVICE_BRAKE = -2

/** What the train is actually doing: ATP and EB win, then a held BRAKE, then the knob. */
export function effectiveNotch(g: Game) {
  if (g.atp || g.notch === -4) return -4
  return g.brake ? SERVICE_BRAKE : g.notch
}

/** Current knob position, derived from the notch and the reverser. */
export function leverOf(g: Game): Lever {
  if (g.atp || g.notch === -4) return 'EB'
  if (g.notch <= 0) return 'N'
  if (g.reverse) return 'R'
  return g.notch >= 3 ? 'S' : 'D'
}

/** Turn the knob. D/S and R run opposite ways, so swapping between them needs the train stopped. */
export function setLever(g: Game, l: Lever) {
  if (l === leverOf(g)) return
  if (l === 'EB') return emergency(g)
  if (l === 'N') {
    g.notch = 0
    return
  }
  const rev = l === 'R'
  if (g.reverse !== rev) {
    if (g.v !== 0) return say(g, 'Stop the train before changing direction', 'warn')
    toggleReverse(g)
  }
  g.notch = l === 'S' ? 3 : l === 'D' ? 2 : 1 // speed = full power, drive = normal, reverse creeps
}

/** Keyboard stepping along N ↔ D ↔ S. From EB or R any step returns to N; EB and R need their own keys. */
export function stepLever(g: Game, d: 1 | -1) {
  const cur = leverOf(g)
  if (cur === 'EB' || cur === 'R') return d > 0 || cur === 'R' ? setLever(g, 'N') : undefined
  const order: Lever[] = ['N', 'D', 'S']
  const i = order.indexOf(cur) + d
  if (i >= 0 && i < order.length) setLever(g, order[i])
}

export function setBrake(g: Game, on: boolean) {
  g.brake = on
}

export function emergency(g: Game) {
  if (g.notch === -4) return
  g.notch = -4
  emergencyPenalty(g)
}

function emergencyPenalty(g: Game) {
  if (Math.abs(g.v) > 0.5) {
    penalty(g, 20)
    say(g, 'Emergency brake  −20', 'warn')
  }
}

export function toggleReverse(g: Game) {
  if (g.v !== 0) return say(g, 'Stop the train before changing direction', 'warn')
  g.reverse = !g.reverse
  if (g.reverse) g.reversedThisSeg = true
  say(g, g.reverse ? `Reverser: REVERSE (max ${REVERSE_MAX} km/h)` : 'Reverser: FORWARD', 'info')
}

export function toggleDoors(g: Game) {
  if (g.doors === 'open' || g.doors === 'opening') {
    if (g.dwell && !g.dwell.done) return say(g, 'Passengers are still boarding…', 'warn')
    g.doors = 'closing'
    g.events.push('closing')
    return
  }
  if (g.doors === 'closing') return
  if (g.v !== 0) return say(g, 'Stop the train first', 'warn')
  if (g.oos) return say(g, 'Out of service — the doors stay locked', 'warn')

  const err = -distToStop(g)
  if (Math.abs(err) <= ALIGN_TOLERANCE) return arrive(g)
  if (err > PLATFORM_FROM - 30 && err < 60) {
    say(g, err < 0 ? `Not aligned — move forward ${(-err).toFixed(1)} m` : `Overshot by ${err.toFixed(1)} m — reverse (R)`, 'warn')
  } else say(g, 'There is no platform here', 'warn')
}

export function isAligned(g: Game) {
  return Math.abs(distToStop(g)) <= ALIGN_TOLERANCE
}
