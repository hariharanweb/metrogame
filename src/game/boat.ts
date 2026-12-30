import * as THREE from 'three'
import { CAR_LEN, CITY, DOOR_OFFSETS } from './data'
import { lerp, Mesher, smooth, type Pt, type V3 } from './mesher'
import type { MetroCar } from './metro'
import { BOAT_X, canvasTex, WATER_Y } from './water'
import { weather } from './weather'

/**
 * The Water Metros' 100-seat electric catamarans, modelled after Kochi's: two slim aluminium hulls with a
 * flared bow, a wide cabin with a raked, rounded front, one band of dark glass running right round it, and
 * the batteries' air conditioning, liferafts and a radar mast on the roof.
 *
 * Boat axes: x across (its middle at BOAT_X, the jetty on the -x side), y up (the deck at 1.1), z back from
 * the stem of the cabin. Built around x = 0 and moved over at the end. Surfaces face outwards only.
 */

const DECK = 1.1
/** Half the cabin's width at the deck */
const HALF = 3
/** The glass band, and where the wall turns into the roof */
const GLASS_LO = 1.98
const GLASS_HI = 3.28
const EAVE = 3.52
const ROOF = 3.98
/** How far back the rounded front reaches before the sides run straight */
const ROUND = 1.75
const STERN = 21.3
/** The hulls: how far out each one's middle is, half its width, and its two ends */
const HULL_X = 2.35
const HULL_W = 0.86
const STEM = -2.75
const TRANSOM = 21.9
const KEEL = -1
const SHEER = 1.02
const DOOR_HALF = 0.72
const DOOR_TOP = 3.36
const SIDES = [-1, 1] as const

const PART_NAMES = ['white', 'livery', 'antifoul', 'black', 'glass', 'deck', 'dark', 'steel', 'rubber', 'ring', 'solar', 'front', 'rear', 'port', 'starboard', 'inside', 'seats', 'people', 'glow', 'decal'] as const
type PartName = (typeof PART_NAMES)[number]
type Parts = Record<PartName, Mesher>
type Geos = [PartName, THREE.BufferGeometry][]
const parts = () => Object.fromEntries(PART_NAMES.map((n) => [n, new Mesher()])) as Parts
const finish = (p: Parts): Geos => PART_NAMES.filter((n) => !p[n].empty).map((n) => [n, p[n].geometry(n === 'decal').translate(BOAT_X, 0, 0)])

// ---------------------------------------------------------------- the cabin's shape

/** Half its width at height y: leaning in a little as it rises */
const halfAt = (y: number) => HALF - 0.1 * Math.max(0, (y - DECK) / (EAVE - DECK)) ** 1.6
/** The middle of its front at height y: upright below the glass, raked back above */
const frontAt = (y: number) => 0.42 + 0.12 * Math.max(0, 1.75 - y) + 0.76 * Math.max(0, y - 1.75) ** 1.08
const sternAt = (y: number) => STERN - 0.22 * (y - DECK)

/** A point on the front, `a` going from 0 at the left side through 0.5 amidships to 1 at the right */
function front(a: number, y: number, lift = 0): V3 {
  const c = -Math.cos(a * Math.PI)
  const s = Math.sin(a * Math.PI)
  const x = Math.sign(c) * Math.abs(c) ** 0.7 * (halfAt(y) + lift)
  return [x, y, frontAt(y) - lift + (ROUND + lift) * (1 - Math.max(0, s) ** 0.7)]
}
const away = (p: V3): V3 => (p[2] < 3 ? [p[0] * 0.5, 0.05, p[2] - 4.5] : [p[0], 0.02, 0])
/** A smooth normal for the front, so that panes and panels side by side shade as one surface */
function frontPt(a: number, y: number, lift = 0): Pt {
  const e = 0.004
  const u = new THREE.Vector3(...front(Math.min(1, a + e), y)).sub(new THREE.Vector3(...front(Math.max(0, a - e), y)))
  const v = new THREE.Vector3(...front(a, y + 0.02)).sub(new THREE.Vector3(...front(a, y - 0.02)))
  const n = v.cross(u).normalize()
  if (n.z > 0.02 || n.lengthSq() < 0.5) n.negate()
  const p = front(a, y, lift)
  return { p, n: [n.x, n.y, n.z], uv: [a * 7, y] }
}
/** A patch of the front between two angles and heights */
const frontPatch = (m: Mesher, a0: number, a1: number, y0: number, y1: number, lift = 0) => {
  const n = Math.max(2, Math.ceil((a1 - a0) * 48))
  m.grid(n, 4, (i, j) => frontPt(lerp(a0, a1, i / n), lerp(y0, y1, j / 4), lift), away)
}
type Along = number | ((k: number) => number)
/** A patch of a side; an edge may slope or curve: heights as functions of z, ends as functions of y */
function sidePatch(m: Mesher, s: number, z0: Along, z1: Along, y0: Along, y1: Along, lift = 0, facing = s) {
  const at = (v: Along, k: number) => (typeof v === 'number' ? v : v(k))
  const NX = 10
  const NY = 4
  m.grid(NX, NY, (i, j) => {
    const mid = lerp(at(z0, 2), at(z1, 2), i / NX)
    const y = lerp(at(y0, mid), at(y1, mid), j / NY)
    const z = lerp(at(z0, y), at(z1, y), i / NX)
    return { p: [s * (halfAt(y) + lift), y, z], n: [facing * 0.998, 0.05, 0], uv: [z, y] }
  }, () => [facing, 0, 0])
}

// ---------------------------------------------------------------- the hulls

/** Half a hull's width against its height, keel to sheer: rounded below, a chine at the waterline, flared above */
const SECTION: [number, number][] = [[0, 0], [0.12, 0.42], [0.3, 0.74], [0.38, 0.84], [0.42, 0.9], [0.7, 0.96], [1, 1]]
const sectionAt = (h: number) => {
  for (let i = 1; i < SECTION.length; i++) if (h <= SECTION[i][0]) return lerp(SECTION[i - 1][1], SECTION[i][1], (h - SECTION[i - 1][0]) / (SECTION[i][0] - SECTION[i - 1][0]))
  return 1
}
/** The bow rises ahead of the cabin */
const sheerAt = (z: number) => SHEER + 0.26 * smooth((0.2 - z) / 3)
/** A point on a hull: t from stem to transom, h from keel to sheer */
function hull(cx: number, side: number, t: number, h: number, lift = 0): V3 {
  const stem = STEM + 1.7 * (1 - h) ** 1.6 // raked: the keel starts further back
  const z = lerp(stem, TRANSOM, t ** 1.5) // (closer together where it curves)
  const fine = Math.min(1, (z - stem) / lerp(8, 5, h))
  const w = HULL_W * sectionAt(h) * Math.sin((fine * Math.PI) / 2) ** 0.8 * (1 - 0.06 * smooth((z - 17) / 5))
  const y = lerp(KEEL + 0.35 * smooth((z - 14) / 8) * (1 - h), sheerAt(z), h)
  return [cx + side * (w + (w > 0.001 ? lift : 0)), y, z]
}
function hullBand(m: Mesher, h0: number, h1: number, lift = 0) {
  for (const c of SIDES) for (const side of SIDES) {
    const rows = Math.max(2, Math.ceil((h1 - h0) * 12))
    m.grid(44, rows, (i, j) => ({ p: hull(c * HULL_X, side, i / 44, lerp(h0, h1, j / rows), lift) }), () => [side, 0, -0.05])
  }
}

function buildHulls(p: Parts) {
  // bands of paint: antifouling below the water, a boot top, white, the livery and a white gunwale
  hullBand(p.antifoul, 0, 0.4)
  hullBand(p.dark, 0.4, 0.43)
  hullBand(p.white, 0.43, 0.62)
  hullBand(p.livery, 0.62, 0.88)
  hullBand(p.white, 0.88, 1)
  for (const c of SIDES) {
    const cx = c * HULL_X
    p.white.grid(6, 8, (i, j) => { const h = j / 8; const [x, y, z] = hull(cx, 1, 1, h); return { p: [cx + (x - cx) * lerp(-1, 1, i / 6), y, z] } }, () => [0, 0, 1])
    // the foredeck on top, and the rubbing strake round it
    p.deck.grid(4, 30, (i, j) => { const t = (j / 30) * 0.42; const [x, y, z] = hull(cx, 1, t, 1); return { p: [cx + (x - cx) * lerp(-1, 1, i / 4) * 0.97, y - 0.015, z] } }, () => [0, 1, 0])
    for (const side of SIDES) p.rubber.tube(Array.from({ length: 16 }, (_, i) => { const [x, y, z] = hull(cx, side, i / 15, 1, 0.025); return [x, y - 0.05, z] as V3 }), 0.055, 7)
    // a draught scale at the stem, and the thruster pod under the stern
    p.dark.add(new THREE.SphereGeometry(0.24, 14, 10).scale(1, 1, 2.6), cx, KEEL + 0.1, 20.6)
    p.dark.box(0.12, 0.5, 0.5, cx, KEEL + 0.4, 20.6)
    p.steel.add(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 20).rotateX(Math.PI / 2), cx, KEEL + 0.1, 21.35)
  }
  // the deck between and round them, with its non-slip top
  // (narrower ahead, where the hulls draw in)
  p.white.box(6.1, 0.34, 18.7, 0, 0.86, 12.35).box(4.9, 0.34, 2.6, 0, 0.86, 1.7)
  p.deck.box(6.12, 0.05, 18.85, 0, 1.065, 12.425).box(5.5, 0.05, 2.65, 0, 1.065, 1.675)
  p.white.box(4.4, 0.28, 1.9, 0, 0.88, -0.45)
  p.deck.box(4.4, 0.05, 1.9, 0, 1.045, -0.45)
  p.dark.box(3.1, 0.4, 0.05, 0, 0.55, 0.3) // the wave breaker under the bridge deck
  p.deck.box(5.6, 0.06, 0.55, 0, 0.98, 22.05) // stern platform
  p.rubber.box(5.7, 0.14, 0.08, 0, 0.92, 22.35)
}

// ---------------------------------------------------------------- the cabin and what is on it

/** Where the livery sweeps up along the side, towards the stern */
const wave = (z: number) => 1.28 + 0.6 * smooth((z - 4) / 13) + 0.05 * Math.sin(z * 0.6)

function buildCabinShell(p: Parts, doors: number[]) {
  const Z0 = frontAt(2) + ROUND + 0.75 // where the side windows begin
  const Z1 = 19.35
  for (const s of SIDES) {
    // stretches of wall between the doorways (there are doors on the jetty side only)
    const open = s < 0 ? [...doors].sort((a, b) => a - b) : []
    const from = (y: number) => frontAt(y) + ROUND
    const cuts: [Along, Along][] = []
    let a: Along = from
    for (const d of open) {
      cuts.push([a, d - DOOR_HALF])
      a = d + DOOR_HALF
    }
    cuts.push([a, sternAt])
    for (const [z0, z1] of cuts) {
      sidePatch(p.livery, s, z0, z1, DECK, wave)
      sidePatch(p.white, s, z0, z1, wave, GLASS_LO)
      sidePatch(p.white, s, z0, z1, GLASS_HI, EAVE)
      // the band of glass: black, with the panes let into it
      const g0 = typeof z0 === 'number' ? z0 : null
      const g1 = typeof z1 === 'number' ? z1 : null
      const b1 = g1 ?? Z1
      if (g1 === null) sidePatch(p.livery, s, (y) => Z1 + (y - GLASS_LO) * -0.5 + 0.35, sternAt, GLASS_LO, GLASS_HI)
      const start = g0 ?? Z0
      if (g0 === null) sidePatch(p.black, s, from, start, GLASS_LO, GLASS_HI)
      const n = Math.max(1, Math.round((b1 - start) / 1.75))
      const w = (b1 - start) / n
      sidePatch(p.black, s, start, b1, GLASS_LO, GLASS_LO + 0.09)
      sidePatch(p.black, s, start, b1, GLASS_HI - 0.09, GLASS_HI)
      if (g1 === null) sidePatch(p.black, s, b1, (y) => Z1 + (y - GLASS_LO) * -0.5 + 0.35, GLASS_LO, GLASS_HI)
      for (let i = 0; i < n; i++) {
        const [u, v] = [start + i * w, start + (i + 1) * w]
        sidePatch(p.black, s, u, u + 0.05, GLASS_LO + 0.09, GLASS_HI - 0.09)
        sidePatch(p.black, s, v - 0.05, v, GLASS_LO + 0.09, GLASS_HI - 0.09)
        sidePatch(p.glass, s, u + 0.05, v - 0.05, GLASS_LO + 0.09, GLASS_HI - 0.09, -0.012)
        if (i % 2) sidePatch(p.rubber, s, u + 0.05, v - 0.05, 2.86, 2.89, 0.002) // the lights that open
      }
    }
    for (const d of open) {
      sidePatch(p.white, s, d - DOOR_HALF, d + DOOR_HALF, DOOR_TOP, EAVE)
      for (const e of SIDES) p.rubber.box(0.1, DOOR_TOP - DECK, 0.03, s * (HALF - 0.07), (DECK + DOOR_TOP) / 2, d + e * DOOR_HALF)
      p.steel.box(0.12, 0.04, 1.6, s * (HALF + 0.03), DECK + 0.02, d)
      p.steel.box(0.07, 0.06, 2.9, s * (HALF - 0.01), DOOR_TOP + 0.05, d) // the rail the leaves run on
      p.decal.tint('#d9791c').box(0.05, 0.05, 0.16, s * (HALF - 0.05), DOOR_TOP + 0.13, d)
      p.decal.tint('#e3b322').box(0.02, 0.05, 1.4, s * (HALF + 0.1), DECK + 0.02, d)
    }
  }
  // ---- the front: below the glass, the glass in five panes, and the brow above ----
  frontPatch(p.livery, 0, 1, DECK, 1.32)
  frontPatch(p.white, 0, 1, 1.32, GLASS_LO)
  frontPatch(p.white, 0, 1, GLASS_HI, EAVE)
  const edges = [0.1, 0.27, 0.415, 0.585, 0.73, 0.9]
  frontPatch(p.black, 0, edges[0], GLASS_LO, GLASS_HI)
  frontPatch(p.black, edges[5], 1, GLASS_LO, GLASS_HI)
  frontPatch(p.black, edges[0], edges[5], GLASS_LO, GLASS_LO + 0.08)
  frontPatch(p.black, edges[0], edges[5], GLASS_HI - 0.08, GLASS_HI)
  for (let i = 0; i < 5; i++) {
    const [a, b] = [edges[i], edges[i + 1]]
    frontPatch(p.black, a, a + 0.008, GLASS_LO + 0.08, GLASS_HI - 0.08)
    frontPatch(p.black, b - 0.008, b, GLASS_LO + 0.08, GLASS_HI - 0.08)
    frontPatch(p.glass, a + 0.008, b - 0.008, GLASS_LO + 0.08, GLASS_HI - 0.08, -0.012)
    if (i === 0 || i === 4) continue
    const m = (a + b) / 2 // a wiper to each of the middle three
    p.rubber.tube([front(m, GLASS_LO - 0.02, 0.05), front(m + 0.012, 2.4, 0.06), front(m + 0.03, 2.78, 0.045)], 0.012, 5)
    p.rubber.add(new THREE.SphereGeometry(0.04, 8, 6), ...front(m, GLASS_LO - 0.02, 0.03))
  }
  // headlamps low in the corners, in black pods
  for (const a of [0.24, 0.76]) {
    frontPatch(p.black, a - 0.06, a + 0.06, 1.46, 1.74, 0.006)
    for (const [d, m] of [[-0.026, p.front], [0.026, p.front]] as const) {
      const at = frontPt(a + d, 1.6, 0.012)
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...at.n!))
      m.add(new THREE.CircleGeometry(0.075, 18).applyQuaternion(q), ...at.p)
      p.steel.add(new THREE.TorusGeometry(0.085, 0.012, 6, 20).applyQuaternion(q), ...at.p)
    }
  }
  // ---- the roof: a rounded eave all the way round, then a slight camber across ----
  const R = ROOF - EAVE - 0.06
  const ring = (k: number, row: number): V3 => {
    // k runs from the stern up the left side, round the front and back down the right
    const t = Math.min(1, row / 5)
    const inset = 0.55 * (1 - Math.cos((t * Math.PI) / 2))
    const y = EAVE + R * Math.sin((t * Math.PI) / 2)
    const q: V3 = k < 1 ? [-halfAt(EAVE), 0, lerp(sternAt(EAVE), frontAt(EAVE) + ROUND, k)] : k > 2 ? [halfAt(EAVE), 0, lerp(frontAt(EAVE) + ROUND, sternAt(EAVE), k - 2)] : front(k - 1, EAVE)
    const in_ = Math.max(0, row - 5) / 4
    const x = q[0] * (1 - inset / HALF) * (1 - in_)
    return [x, y + 0.06 * (1 - (1 - in_) ** 2), q[2] + inset * (k > 0.98 && k < 2.02 ? 1 - ((q[2] - frontAt(EAVE)) / ROUND) * 0.7 : k < 1 ? 0.3 * k : 0.3 * (3 - k))]
  }
  const ks = [...Array.from({ length: 11 }, (_, i) => i / 10), ...Array.from({ length: 31 }, (_, i) => 1 + (i + 1) / 32), ...Array.from({ length: 11 }, (_, i) => 2 + i / 10)]
  p.white.grid(ks.length - 1, 9, (i, j) => ({ p: ring(ks[i], j) }), (v) => [v[0] * 0.2, 1, (v[2] - 11) * 0.02])
  // ---- the stern: white, with a door out to the platform and a window either side ----
  p.white.grid(1, 6, (i, j) => { const y = lerp(DECK, EAVE, j / 6); return { p: [(i ? 1 : -1) * halfAt(y), y, sternAt(y)] } }, () => [0, 0, 1])
  p.white.grid(24, 1, (i, j) => { const x = lerp(-1, 1, i / 24); const c = Math.sqrt(Math.max(0, 1 - Math.max(0, (Math.abs(x) - 0.81) / 0.19) ** 2)); return { p: [x * halfAt(EAVE), j ? EAVE + (R + 0.05 * (1 - x * x)) * c : EAVE, sternAt(EAVE)] } }, () => [0, 0, 1])
  const aft = (m: Mesher, x0: number, x1: number, y0: number, y1: number, lift: number) => m.grid(1, 1, (i, j) => { const y = lerp(y0, y1, j); return { p: [lerp(x0, x1, i), y, sternAt(y) + lift] } }, () => [0, 0, 1])
  aft(p.livery, -2.98, 2.98, DECK, 1.7, 0.004)
  for (const x of SIDES) {
    aft(p.black, x * 1.75 - 0.75, x * 1.75 + 0.75, 2.1, 3.2, 0.006)
    aft(p.glass, x * 1.75 - 0.69, x * 1.75 + 0.69, 2.16, 3.14, 0.012)
    aft(p.black, x * 2.5 - 0.24, x * 2.5 + 0.24, 1.78, 1.98, 0.008)
    aft(p.rear, x * 2.5 - 0.2, x * 2.5 + 0.2, 1.82, 1.94, 0.014)
  }
  aft(p.rubber, -0.5, 0.5, DECK + 0.02, 3.2, 0.008)
  aft(p.white, -0.47, 0.47, DECK + 0.05, 3.17, 0.014)
  aft(p.black, -0.3, 0.3, 2.1, 3.0, 0.018)
  aft(p.glass, -0.26, 0.26, 2.14, 2.96, 0.024)
  p.steel.tube([[0.38, 1.9, 21.18], [0.38, 1.95, 21.24], [0.38, 2.3, 21.16], [0.38, 2.35, 21.06]], 0.014, 6)
}

function buildRoof(p: Parts) {
  const top = ROOF - 0.01
  // air conditioning and battery ventilation, under louvred housings
  for (const z of [7.6, 13.2]) {
    p.white.box(2.3, 0.34, 2.2, 0, top + 0.17, z)
    p.dark.box(2.36, 0.04, 2.26, 0, top + 0.02, z)
    for (const e of [-0.55, 0.55]) {
      p.rubber.add(new THREE.CylinderGeometry(0.4, 0.4, 0.03, 24), 0, top + 0.35, z + e)
      p.steel.add(new THREE.TorusGeometry(0.4, 0.02, 5, 24).rotateX(Math.PI / 2), 0, top + 0.37, z + e)
      for (const r of [0.13, 0.26]) p.steel.add(new THREE.TorusGeometry(r, 0.008, 4, 20).rotateX(Math.PI / 2), 0, top + 0.37, z + e)
    }
    for (const s of SIDES) for (let i = 0; i < 5; i++) p.rubber.box(0.02, 0.025, 1.9, s * 1.155, top + 0.07 + i * 0.05, z)
  }
  // solar panels between and behind them
  for (const z of [10.4, 16, 17.9]) for (const x of SIDES) {
    p.solar.box(1.5, 0.03, 1.65, x * 0.82, top + 0.09, z)
    p.steel.box(1.56, 0.03, 1.71, x * 0.82, top + 0.07, z)
    for (let i = -1; i <= 1; i++) p.steel.box(0.012, 0.004, 1.65, x * 0.82 + i * 0.38, top + 0.107, z)
    for (let i = -1; i <= 1; i++) p.steel.box(1.5, 0.004, 0.012, x * 0.82, top + 0.107, z + i * 0.42)
  }
  // liferafts in their canisters, on cradles
  for (const s of SIDES) for (const z of [9.6, 11.3]) {
    p.white.add(new THREE.CapsuleGeometry(0.24, 0.75, 5, 16).rotateX(Math.PI / 2), s * 2.05, top + 0.26, z)
    for (const e of [-0.28, 0, 0.28]) p.dark.add(new THREE.TorusGeometry(0.243, 0.014, 5, 20), s * 2.05, top + 0.26, z + e)
    for (const e of [-0.35, 0.35]) p.steel.box(0.5, 0.06, 0.06, s * 2.05, top + 0.02, z + e)
  }
  // grab rails along the roof
  for (const s of SIDES) {
    p.steel.tube([[s * 2.42, top - 0.1, 5], [s * 2.42, top + 0.14, 5.1], [s * 2.42, top + 0.14, 12], [s * 2.42, top + 0.14, 19.3], [s * 2.42, top - 0.1, 19.4]], 0.018, 6)
    for (let z = 7; z < 19; z += 2) p.steel.add(new THREE.CylinderGeometry(0.014, 0.014, 0.24, 5), s * 2.42, top + 0.02, z)
  }
  // the mast: a raked tripod with the radar's bar, the masthead light, aerials and a horn
  const z = 4.7
  p.white.tube([[-0.5, top - 0.05, z + 0.9], [-0.12, top + 1.2, z + 0.25]], 0.04)
  p.white.tube([[0.5, top - 0.05, z + 0.9], [0.12, top + 1.2, z + 0.25]], 0.04)
  p.white.tube([[0, top - 0.05, z - 0.2], [0, top + 1.2, z + 0.2], [0, top + 1.75, z + 0.3]], 0.045)
  p.white.box(0.7, 0.05, 0.5, 0, top + 0.72, z - 0.05)
  p.white.add(new THREE.CylinderGeometry(0.13, 0.16, 0.2, 16), 0, top + 0.85, z - 0.1)
  p.white.box(1.25, 0.09, 0.13, 0, top + 1.0, z - 0.1)
  p.white.box(1.5, 0.04, 0.06, 0, top + 1.3, z + 0.25)
  for (const x of [-0.7, 0.7]) p.dark.add(new THREE.CylinderGeometry(0.006, 0.014, 1.5, 6), x, top + 2.05, z + 0.25)
  p.white.add(new THREE.SphereGeometry(0.11, 12, 8), 0.42, top + 1.4, z + 0.25)
  p.front.add(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 12), 0, top + 1.8, z + 0.3)
  p.dark.add(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12), 0, top + 1.87, z + 0.3)
  p.steel.add(new THREE.CylinderGeometry(0.09, 0.03, 0.4, 14).rotateX(-Math.PI / 2), -0.55, top + 0.12, z - 0.2)
  // a searchlight over the windscreen
  p.dark.add(new THREE.CylinderGeometry(0.15, 0.12, 0.2, 18).rotateX(-Math.PI / 2), 1.95, top + 0.16, 3.4)
  p.front.add(new THREE.CircleGeometry(0.13, 18).rotateY(Math.PI), 1.95, top + 0.16, 3.29)
  p.dark.box(0.06, 0.16, 0.06, 1.95, top + 0.02, 3.42)
  // side lights: red to port (the left), green to starboard
  for (const s of SIDES) {
    p.dark.box(0.12, 0.17, 0.34, s * 2.72, 3.79, 4.35)
    ;(s < 0 ? p.port : p.starboard).add(new THREE.CapsuleGeometry(0.045, 0.06, 4, 10), s * 2.78, 3.8, 4.15)
  }
}

/** Rails, cleats, fenders and life rings: what is still there to see from on board */
function buildDeckGear(p: Parts, side: Parts) {
  const rail = (pts: V3[], posts: V3[]) => {
    for (const [h, r] of [[0.95, 0.024], [0.62, 0.014], [0.32, 0.014]]) p.steel.tube(pts.map(([x, y, z]) => [x, y + h, z] as V3), r, 7)
    for (const [x, y, z] of posts) p.steel.add(new THREE.CylinderGeometry(0.02, 0.024, 0.95, 7), x, y + 0.475, z).add(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 10), x, y + 0.01, z)
  }
  const bow: V3[] = [[-2.92, 1.08, 1.2], [-2.86, 1.1, -0.3], [-2.55, 1.2, -1.75], [-2.0, 1.1, -1.55], [-1.2, 1.07, -1.36], [0, 1.07, -1.36], [1.2, 1.07, -1.36], [2.0, 1.1, -1.55], [2.55, 1.2, -1.75], [2.86, 1.1, -0.3], [2.92, 1.08, 1.2]]
  rail(bow, bow)
  for (const s of SIDES) {
    rail([[s * 2.85, 1.0, 21.6], [s * 2.75, 1.0, 22.2], [s * 1.0, 1.0, 22.25]], [[s * 2.85, 1.0, 21.6], [s * 2.75, 1.0, 22.2], [s * 1.9, 1.0, 22.22], [s * 1.0, 1.0, 22.25]])
    // twin bollards fore and aft, with a coil of rope
    for (const [x, y, z] of [[s * 2.35, 1.22, -0.9], [s * 2.3, 1.0, 21.75]]) {
      for (const e of [-0.13, 0.13]) p.steel.add(new THREE.CylinderGeometry(0.05, 0.05, 0.24, 12), x, y + 0.1, z + e).add(new THREE.CylinderGeometry(0.07, 0.07, 0.03, 12), x, y + 0.22, z + e)
      p.steel.box(0.16, 0.03, 0.46, x, y, z)
    }
    for (let i = 0; i < 4; i++) p.decal.tint('#c9b88a').add(new THREE.TorusGeometry(0.2 - i * 0.012, 0.024, 6, 20).rotateX(Math.PI / 2), s * 1.6, 1.1 + i * 0.04, -0.75)
    // fenders hung along the hulls
    for (const z of [2.6, 7.5, 19.9]) {
      p.rubber.add(new THREE.CapsuleGeometry(0.1, 0.42, 4, 12), s * (HULL_X + HULL_W + 0.1), 0.55, z)
      p.steel.add(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 4), s * (HULL_X + HULL_W + 0.06), 0.92, z)
    }
    // life rings with their white bands, on the cabin's side
    for (const z of [11.6, 18.8]) {
      const x = s * (halfAt(1.62) + 0.06)
      side.ring.add(new THREE.TorusGeometry(0.27, 0.07, 10, 28).rotateY(Math.PI / 2), x, 1.6, z)
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + Math.PI / 4
        side.white.add(new THREE.CylinderGeometry(0.074, 0.074, 0.1, 10).rotateX(Math.PI / 2 - a), x, 1.6 + Math.sin(a) * 0.27, z + Math.cos(a) * 0.27)
      }
    }
  }
  // the anchor in its chock, and the windlass
  p.dark.add(new THREE.CylinderGeometry(0.1, 0.1, 0.34, 14).rotateZ(Math.PI / 2), 0, 1.2, -0.6)
  p.steel.box(0.5, 0.1, 0.35, 0, 1.1, -0.6).box(0.05, 0.05, 0.7, 0, 1.12, -1.05).box(0.42, 0.06, 0.1, 0, 1.1, -1.4)
}

/** The passengers' cabin as it shows through the glass */
function buildInside(p: Parts, doors: number[]) {
  const [F, C, W] = [1.13, 3.45, 2.84]
  const [Z0, Z1] = [3.5, 20.8]
  p.dark.grid(1, 8, (i, j) => ({ p: [lerp(-W, W, i), F, lerp(1.6, Z1, j / 8)] }), () => [0, 1, 0])
  p.inside.grid(1, 8, (i, j) => ({ p: [lerp(-W, W, i), C, lerp(2.7, Z1, j / 8)] }), () => [0, -1, 0])
  for (const x of [-1.4, 1.4]) p.glow.grid(1, 8, (i, j) => ({ p: [x + (i - 0.5) * 0.24, C - 0.015, lerp(Z0, Z1 - 0.5, j / 8)] }), () => [0, -1, 0])
  for (const s of SIDES) {
    let z = 2.4
    const wall = (a: number, b: number) => p.inside.grid(6, 1, (i, j) => ({ p: [s * W, lerp(F, 2.02, j), lerp(a, b, i / 6)] }), () => [-s, 0, 0])
    for (const d of s < 0 ? [...doors].sort((a, b) => a - b) : []) {
      wall(z, d - DOOR_HALF)
      z = d + DOOR_HALF
    }
    wall(z, Z1)
  }
  p.inside.grid(1, 1, (i, j) => ({ p: [lerp(-W, W, i), lerp(F, 2.1, j), Z1] }), () => [0, 0, -1])
  // the wheelhouse: its desk, chair, skipper and the half-height wall behind
  p.dark.box(4.2, 0.85, 0.6, 0, 1.55, 1.95).box(1.6, 0.3, 0.3, 0, 2.05, 1.95)
  p.seats.box(0.55, 0.12, 0.5, 0, 1.75, 2.95).box(0.55, 0.75, 0.1, 0, 2.15, 3.2)
  p.decal.tint('#e9ecee').add(new THREE.CapsuleGeometry(0.2, 0.36, 4, 10), 0, 2.12, 2.95)
  p.decal.tint('#6d452e').add(new THREE.SphereGeometry(0.12, 12, 10), 0, 2.62, 2.92)
  for (const s of SIDES) p.inside.box(2.2, 1, 0.06, s * 1.7, 1.62, 3.6)
  // seats in threes, about half of them taken
  let seed = 41
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const SHIRTS = ['#c9d3da', '#8c3b3b', '#2f5b8a', '#d9b24a', '#4f7a58', '#6d5a86', '#e6e1d6', '#30353c']
  for (let z = 4.9; z < 20; z += 1.05)
    for (const s of SIDES) {
      if (s < 0 && doors.some((d) => Math.abs(d - z) < 1.15)) continue
      for (let i = 0; i < 3; i++) {
        const x = s * (0.95 + i * 0.6)
        p.seats.box(0.52, 0.08, 0.46, x, F + 0.46, z).box(0.52, 0.66, 0.07, x, F + 0.82, z + 0.25)
        if (rnd() < 0.5) continue
        p.decal.tint(SHIRTS[Math.floor(rnd() * SHIRTS.length)]).add(new THREE.CapsuleGeometry(0.16, 0.34, 3, 8), x, F + 0.82, z)
        p.decal.tint(['#6d452e', '#8a5a3c', '#54341f'][Math.floor(rnd() * 3)]).add(new THREE.SphereGeometry(0.105, 10, 8), x, F + 1.24, z - 0.02)
        p.decal.tint('#15110f').add(new THREE.SphereGeometry(0.115, 10, 8), x, F + 1.28, z + 0.025)
      }
    }
}

// ---------------------------------------------------------------- materials and assembly

/** Foam on the water round the boat and behind it: along the hulls, the V of the bow waves, and the churned wash */
function foamTex() {
  const [W, H] = [512, 1536]
  // the sheet is 30 m wide and 90 m long; its top edge lies 4 m ahead of the cabin
  const X = (m: number) => ((m + 15) / 30) * W
  const Y = (m: number) => ((m + 4) / 90) * H
  let seed = 9
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  return canvasTex(W, H, (c) => {
    const dab = (x: number, z: number, r: number, a: number) => {
      c.fillStyle = `rgba(255,255,255,${a})`
      c.beginPath()
      c.ellipse(X(x), Y(z), r * (0.6 + rnd()), r * (0.9 + rnd() * 1.4), 0, 0, 7)
      c.fill()
    }
    for (const s of SIDES) {
      // a thin line of foam where each hull parts the water
      for (let i = 0; i < 1500; i++) {
        const z = -2.4 + rnd() * 24
        const w = HULL_W * Math.min(1, ((z + 2.6) / 5) ** 0.7)
        const spread = 0.05 + 0.028 * (z + 2.6)
        for (const e of SIDES) dab(s * HULL_X + e * (w + rnd() * rnd() * spread * 2.4), z, 1 + rnd() * 1.8, 0.4 * rnd() * (1 - z / 40))
      }
      // the bow wave, spreading out astern and breaking up
      for (let i = 0; i < 2600; i++) {
        const d = rnd() ** 1.4 * 62
        const crest = 0.5 + 0.5 * Math.sin(d * 1.1)
        const x = HULL_X + HULL_W * 0.6 + d * 0.165 + (rnd() - 0.5) * (0.3 + d * 0.05)
        dab(s * x, d - 1.5, 0.8 + rnd() * 2.6, (0.32 * rnd() * (0.35 + 0.65 * crest)) * (1 - d / 62) ** 1.3)
      }
      // the wash of each propeller
      for (let i = 0; i < 5200; i++) {
        const d = rnd() ** 1.7 * 62
        const g = (rnd() + rnd() + rnd()) / 1.5 - 1
        dab(s * HULL_X * (1 - 0.25 * Math.min(1, d / 25)) + g * (0.75 + d * 0.055), 21.6 + d, 1 + rnd() * 4, 0.42 * rnd() * (1 - d / 64) ** 1.5)
      }
    }
  })
}

/** Builds the boats; a stand-in for MetroFactory */
export class BoatFactory {
  readonly cars: MetroCar[] = []
  private geo: { hull: Geos; cabin: Geos; inside: Geos; leaf: Geos } | null = null
  private M: Record<Exclude<PartName, 'livery' | 'front' | 'rear'>, THREE.MeshStandardMaterial>
  private liveries = new Map<string, THREE.MeshPhysicalMaterial>()
  private foam: THREE.Texture

  constructor(env: THREE.Texture) {
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ envMap: env, envMapIntensity: 0.7, ...o })
    const lit = (color: string) => std({ color: '#111111', emissive: color, emissiveIntensity: 1.6 })
    this.M = {
      white: weather(new THREE.MeshPhysicalMaterial({ color: '#eef1f2', roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.15, envMap: env, envMapIntensity: 0.7 }), 'hull', 'z'),
      antifoul: weather(std({ color: '#5b2420', roughness: 0.85 }), 'hull', 'z'),
      black: std({ color: '#08090b', roughness: 0.12 }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#0a1114', roughness: 0.03, ior: 2, transparent: true, opacity: 0.72, depthWrite: false, envMap: env, envMapIntensity: 1 }),
      deck: weather(std({ color: '#68777d', roughness: 0.92 }), 'hull', 'z'),
      dark: std({ color: '#25282b', roughness: 0.7 }),
      steel: std({ color: '#cfd3d6', roughness: 0.25, metalness: 0.95, envMapIntensity: 1 }),
      rubber: std({ color: '#101113', roughness: 0.85 }),
      ring: std({ color: '#ee5a18', roughness: 0.6 }),
      solar: std({ color: '#0c1a33', roughness: 0.12, metalness: 0.3, envMapIntensity: 1 }),
      port: lit('#ff2418'),
      starboard: lit('#19e070'),
      inside: std({ color: '#d5d8d8', roughness: 0.6, emissive: '#d8dcd6', emissiveIntensity: 0.14, envMapIntensity: 0.15 }),
      seats: std({ color: '#1b7f98', roughness: 0.6, emissive: '#1b7f98', emissiveIntensity: 0.1, envMapIntensity: 0.15 }),
      people: std({ color: '#3d3340', roughness: 0.9, envMapIntensity: 0.15 }),
      glow: std({ color: '#ffffff', emissive: '#fff4e0', emissiveIntensity: 1.4 }),
      decal: std({ color: '#ffffff', vertexColors: true, roughness: 0.75, envMapIntensity: 0.3 }),
    }
    for (const k of ['white', 'black'] as const) this.M[k].shadowSide = THREE.DoubleSide
    this.foam = foamTex()
  }

  private livery(color: string) {
    let m = this.liveries.get(color)
    if (!m) {
      const c = new THREE.Color(color).offsetHSL(0, 0.05, -0.05)
      m = weather(new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.08, shadowSide: THREE.DoubleSide, envMap: this.M.white.envMap, envMapIntensity: 0.7 }), 'hull', 'z')
      this.liveries.set(color, m)
    }
    return m
  }

  private shapes() {
    const doors = DOOR_OFFSETS.map((d) => CAR_LEN - d)
    const [hull, cabin, inside, leaf] = [parts(), parts(), parts(), parts()]
    buildHulls(hull)
    buildDeckGear(hull, cabin)
    buildCabinShell(cabin, doors)
    buildRoof(cabin)
    buildInside(inside, doors)
    // one door leaf to each doorway, drawn about the doorway's middle and slid either way
    for (const d of doors) {
      const x = -(HALF + 0.035)
      const [w, y0, y1] = [DOOR_HALF / 2 - 0.004, DECK + 0.04, DOOR_TOP]
      leaf.white.box(0.04, 0.95, w * 2, x, y0 + 0.475, d)
      leaf.white.box(0.04, 0.16, w * 2, x, y1 - 0.08, d)
      for (const e of SIDES) leaf.white.box(0.04, y1 - y0, 0.1, x, (y0 + y1) / 2, d + e * (w - 0.05))
      leaf.glass.box(0.02, y1 - y0 - 1.1, w * 2 - 0.18, x, (y0 + 0.95 + y1 - 0.16) / 2, d)
      for (const e of SIDES) leaf.rubber.box(0.045, y1 - y0, 0.014, x, (y0 + y1) / 2, d + e * w)
      leaf.livery.box(0.044, 0.3, w * 2 - 0.03, x, y0 + 0.17, d)
      leaf.steel.box(0.03, 0.3, 0.03, x - 0.03, 2.05, d)
    }
    this.geo = { hull: finish(hull), cabin: finish(cabin), inside: finish(inside), leaf: finish(leaf) }
  }

  build(color: string, dest: string, num: string, frontLamp: THREE.Material, rearLamp: THREE.Material) {
    if (!this.geo) this.shapes()
    const G = this.geo!
    const mats: Record<PartName, THREE.Material> = { ...this.M, livery: this.livery(color), front: frontLamp, rear: rearLamp }
    const group = new THREE.Group()
    const car = new THREE.Group() // axes as a train's car: x along it from the stern, z across
    car.rotation.y = Math.PI / 2
    car.position.z = CAR_LEN
    const hold = new THREE.Group() // back to the boat's own: x across, z from the stem
    hold.rotation.y = -Math.PI / 2
    hold.position.x = CAR_LEN
    car.add(hold)
    const fine: THREE.Object3D[] = []
    const SMALL: PartName[] = ['steel', 'rubber', 'ring', 'decal', 'solar']
    const put = (geos: Geos, into: THREE.Object3D, shadow: boolean) =>
      geos.map(([name, geo]) => {
        const o = new THREE.Mesh(geo, mats[name])
        o.castShadow = shadow && ['white', 'livery', 'black', 'deck', 'dark'].includes(name)
        o.receiveShadow = true
        if (SMALL.includes(name)) fine.push(o)
        into.add(o)
        return o
      })
    put(G.hull, hold, true)
    const hide: THREE.Object3D[] = put(G.cabin, hold, true)
    const inside = new THREE.Group()
    put(G.inside, inside, false)
    hold.add(inside)
    hide.push(inside)
    fine.push(inside)
    const leaves = [-1, 1].map((e) => {
      const slide = new THREE.Group()
      const at = new THREE.Group()
      at.rotation.y = -Math.PI / 2
      at.position.x = CAR_LEN + (e * DOOR_HALF) / 2
      put(G.leaf, at, true)
      slide.add(at)
      car.add(slide)
      hide.push(slide)
      return slide
    }) as [THREE.Group, THREE.Group]

    // ---- lettering: the name along each side of the eaves, the number on the bows ----
    const letters = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) =>
      new THREE.MeshStandardMaterial({ map: canvasTex(w, h, draw), transparent: true, depthWrite: false, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })
    const name = letters(1024, 64, (c) => {
      c.fillStyle = '#17323b'
      c.font = '700 48px system-ui, sans-serif'
      c.textBaseline = 'middle'
      c.fillText(CITY.brand.toUpperCase(), 8, 34)
      c.textAlign = 'right'
      c.fillText(num, 1016, 34)
    })
    const reg = letters(256, 64, (c) => {
      c.fillStyle = '#f4f7f8'
      c.font = '800 50px system-ui, sans-serif'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(num, 128, 34, 250)
    })
    const big = letters(1024, 64, (c) => {
      c.fillStyle = '#f4f7f8'
      c.font = '800 54px system-ui, sans-serif'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(CITY.brand.toUpperCase().split('').join('\u200a'), 512, 34, 1000)
    })
    const label = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const o = new THREE.Mesh(geo.translate(BOAT_X, 0, 0), mat)
      o.receiveShadow = true
      hold.add(o)
      fine.push(o)
      return o
    }
    for (const s of SIDES) {
      const m = new Mesher()
      m.grid(1, 1, (i, j) => { const y = 3.3 + j * 0.2; return { p: [s * (halfAt(y) + 0.004), y, 10.9 - s * (i - 0.5) * 3.2], uv: [i, j], n: [s, 0, 0] } }, () => [s, 0, 0])
      hide.push(label(m.geometry(), name))
      const b = new Mesher()
      b.grid(6, 1, (i, j) => {
        const [x, y, z] = hull(s * HULL_X, s, lerp(0.17, 0.265, s > 0 ? 1 - i / 6 : i / 6), lerp(0.67, 0.83, j), 0.008)
        return { p: [x, y, z], uv: [i / 6, j] }
      }, () => [s, 0, 0])
      label(b.geometry(), reg)
      const n = new Mesher()
      n.grid(8, 1, (i, j) => {
        const [x, y, z] = hull(s * HULL_X, s, lerp(0.58, 0.85, s > 0 ? 1 - i / 8 : i / 8), lerp(0.66, 0.84, j), 0.008)
        return { p: [x, y, z], uv: [i / 8, j] }
      }, () => [s, 0, 0])
      label(n.geometry(), big)
    }

    // ---- where it's going, on a board in the brow over the windscreen ----
    const board = document.createElement('canvas')
    board.width = 768
    board.height = 96
    const led = new THREE.CanvasTexture(board)
    led.colorSpace = THREE.SRGBColorSpace
    led.anisotropy = 8
    const setDest = (t: string) => {
      const c = board.getContext('2d')!
      c.fillStyle = '#060708'
      c.fillRect(0, 0, 768, 96)
      c.fillStyle = '#ffb52e'
      c.font = `700 62px ${CITY.font}`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(t, 384, 52, 740)
      c.fillStyle = 'rgba(0,0,0,.45)'
      for (let x = 0; x < 768; x += 4) c.fillRect(x, 0, 1, 96)
      for (let y = 0; y < 96; y += 4) c.fillRect(0, y, 768, 1)
      led.needsUpdate = true
    }
    setDest(dest)
    const housing = new Mesher()
    housing.box(2.7, 0.42, 0.3, 0, 4.2, 2.95)
    const sign = new Mesher()
    sign.grid(1, 1, (i, j) => ({ p: [(0.5 - i) * 2.56, 4.04 + j * 0.32, 2.795], uv: [i, j] }), () => [0, 0, -1])
    hide.push(label(housing.geometry(), this.M.dark), label(sign.geometry(), new THREE.MeshBasicMaterial({ map: led })))

    // ---- the wake, on the water round the boat and behind ----
    const wake = new THREE.Mesh(new THREE.PlaneGeometry(30, 90, 1, 9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.foam, transparent: true, opacity: 0, depthWrite: false }))
    wake.position.set(BOAT_X, WATER_Y + 0.06, 41)
    group.add(car, wake)
    const model: MetroCar = { car, hide, fine, leaves }
    this.cars.push(model)
    return { group, cars: [model], setDest, wake: wake.material }
  }
}
