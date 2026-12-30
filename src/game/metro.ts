import * as THREE from 'three'
import { CITY, CAR_LEN, CARS, carDoors } from './data'
import { lerp, Mesher, smooth, type Pt, type V3 } from './mesher'
import { weather } from './weather'

/**
 * Bengaluru's and Chennai's trains, modelled (rather than painted on a box) after photographs.
 * Both have a brushed-steel body with curved sides and roof, and doors that slide along the outside.
 * Namma Metro's has its glass set back in black bands, and a cab end with the line's colour ringing a
 * black mask and windscreen. Chennai's has separate round-cornered windows, a blue band along the edge
 * of the roof, and a glossy blue nose with a black crown and black lamp pods in its lower corners.
 *
 * That is Bengaluru's older train, still on the Purple and Green Lines. The Yellow Line's (Titagarh) is silver
 * with a black crown running down into a deep U edged in yellow, and slanting lamps out in the corners. The
 * Pink and Blue Lines' driverless ones (BEML) are white, with a black oval face, black window bands, and the
 * line's colour round the face and along the roof's edge.
 *
 * The suburban locals (Chennai's cream and green, Mumbai's white and violet with a yellow face) are
 * painted steel with barred windows, doors that slide inside the wall, and buffers and a cattle guard
 * at the flat cab end. The monorails have a long raked nose, a black band of windows and skirts that
 * hang down either side of the beam; each 22 m body stands for two short coaches.
 *
 * Delhi's trains share Namma Metro's steel body, with a deeper band in the line's colour, no emblem, and
 * the air conditioners moved in to make room for the pantographs. Kochi's are Alstom sets like Chennai's,
 * in teal and without its emblem. Mumbai Metro's have the same steel body as Delhi's, with the line's colour
 * along the edge of the roof too; its Aqua Line runs Alstom sets like Kochi's.
 *
 * The Vande Bharat Express is painted smooth all over, with a door near each end, a black band of windows between
 * them, and a long nose raked back over a rounded chin. The first are white and blue, later ones grey and orange,
 * as is the sleeper, whose coupler is uncovered.
 *
 * Car axes: x along the car (0 … CAR_LEN, the front cab's tip at CAR_LEN), y up from the rail, z across.
 * The platform side is z < 0. Every surface faces outwards only, so from a seat inside the body vanishes.
 */

export const BOTTOM = 0.95
export const TOP = 3.9
export const WIDTH = 2.8

export type Nose = 'front' | 'rear' | 'none'
export type Style = 'bmrcl' | 'bmrcl-titagarh' | 'bmrcl-beml' | 'dmrc' | 'cmrl' | 'kmrl' | 'emu-chennai' | 'emu-mumbai' | 'mono' | 'medha' | 'mumbai' | 'pune' | 'pune-alstom' | 'vande' | 'vande-saffron' | 'vande-sleeper'

// ---------------------------------------------------------------- the body's cross-section

const CANT = 3.42
/** Half the section, from the bottom of the side up over the cant rail to the middle of the roof: [half-width, height] */
const PROFILE = new THREE.CatmullRomCurve3(
  (
    [
      [1.33, 0.95], [1.372, 1.12], [1.392, 1.4], [1.4, 1.8], [1.4, 2.4], [1.394, 3.0], [1.372, CANT],
      [1.315, 3.6], [1.17, 3.733], [0.94, 3.81], [0.62, 3.864], [0.3, 3.892], [0, TOP],
    ] as [number, number][]
  ).map(([z, y]) => new THREE.Vector3(z, y, 0)),
  false,
  'centripetal',
).getPoints(240)

/** Half-width of the body's side at height y (up to the cant rail) */
function halfWidth(y: number) {
  let lo = 0
  let hi = PROFILE.length - 1
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (PROFILE[m].y <= y) lo = m
    else hi = m
  }
  const a = PROFILE[lo]
  const b = PROFILE[hi]
  return lerp(a.x, b.x, b.y > a.y ? Math.max(0, Math.min(1, (y - a.y) / (b.y - a.y))) : 0)
}
/** The side's outward normal at height y, on side s */
function sideNormal(y: number, s: number): V3 {
  const e = 0.03
  const y0 = Math.max(BOTTOM, y - e)
  const y1 = Math.min(CANT, y + e)
  const d = (halfWidth(y1) - halfWidth(y0)) / (y1 - y0)
  const l = Math.hypot(1, d)
  return [0, -d / l, s / l]
}

/** Height of the roof, `z` out from its middle */
function roofAt(z: number) {
  for (let i = PROFILE.length - 1; i > 0; i--) if (PROFILE[i - 1].x >= z) return PROFILE[i].y
  return CANT
}

const outward = (p: V3): V3 => [0, p[1] - 2.4, p[2]]
const SIDES = [-1, 1] as const

// heights along the side
const WIN_LO = 2.04
/** The coloured band along the side (the monorail's has none: it is painted all over) */
const STRIPE: Record<Style, [number, number]> = { bmrcl: [1.46, 1.65], 'bmrcl-titagarh': [1.46, 1.65], 'bmrcl-beml': [1.42, 1.57], dmrc: [1.38, 1.72], cmrl: [1.7, 1.85], kmrl: [1.7, 1.85], 'emu-chennai': [0.95, 1.95], 'emu-mumbai': [1.2, 1.92], mono: [1.5, 1.5], medha: [1.52, 1.68], mumbai: [1.5, 1.66], pune: [1.84, WIN_LO], 'pune-alstom': [1.5, 1.5], vande: [1.72, 1.8], 'vande-saffron': [1.6, 1.84], 'vande-sleeper': [1.6, 1.84] }
const DOOR_LO = 1.08
const DOOR_HI = 3.36
/** Where the cab end stops being a plain extrusion and starts to round in (metres from the tip) */
const NOSE_LEN = 1.25
/** Height at which the driverless trains' stripe passes from the side to the bumper */
const SWEEP_Y = 1.1
const MONO_NOSE = 2.4
const VANDE_NOSE = 3.0
/** Vande Bharat's cab door, small window behind it, and the quarter light ahead of it: metres back from the tip */
const VANDE_CAB = { door: [4.2, 4.86], window: [5.85, 6.35] } as const

/** A patch of the body's side between two lengths and heights, lifted off (or sunk into) the skin */
function sidePatch(m: Mesher, s: number, x0: number, x1: number, y0: number, y1: number, lift = 0) {
  const nx = Math.max(1, Math.ceil(Math.abs(x1 - x0) / 1.4))
  const ny = Math.max(1, Math.ceil((y1 - y0) / 0.16))
  m.grid(
    nx,
    ny,
    (i, j) => {
      const x = lerp(x0, x1, i / nx)
      const y = lerp(y0, y1, j / ny)
      return { p: [x, y, s * (halfWidth(y) + lift)], uv: [x, y], n: sideNormal(y, s) }
    },
    () => [0, 0, s],
  )
}

/** The four edges of a rectangular opening in the side, running in to a depth */
function reveal(m: Mesher, s: number, x0: number, x1: number, y0: number, y1: number, depth: number, lift = 0) {
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const edge = (xa: number, ya: number, xb: number, yb: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(xb - xa, yb - ya) / 0.5))
    m.grid(
      n,
      1,
      (i, j) => {
        const x = lerp(xa, xb, i / n)
        const y = lerp(ya, yb, i / n)
        return { p: [x, y, s * (halfWidth(y) + lift - j * depth)] }
      },
      (p) => [cx - p[0], cy - p[1], 0],
    )
  }
  edge(x0, y0, x1, y0)
  edge(x0, y1, x1, y1)
  edge(x0, y0, x0, y1)
  edge(x1, y0, x1, y1)
}

/** Rounded rectangle, as a path for a shape or a hole in one */
function roundRect<T extends THREE.Path>(p: T, x0: number, y0: number, x1: number, y1: number, r: number): T {
  p.moveTo(x0 + r, y0)
  p.lineTo(x1 - r, y0)
  p.quadraticCurveTo(x1, y0, x1, y0 + r)
  p.lineTo(x1, y1 - r)
  p.quadraticCurveTo(x1, y1, x1 - r, y1)
  p.lineTo(x0 + r, y1)
  p.quadraticCurveTo(x0, y1, x0, y1 - r)
  p.lineTo(x0, y0 + r)
  p.quadraticCurveTo(x0, y0, x0 + r, y0)
  return p
}

/** Lays a flat (x, y) shape on the body's side, following its curve */
function onSide(m: Mesher, shape: THREE.Shape, s: number, lift: number, facing = s) {
  const g = new THREE.ShapeGeometry(shape, 5)
  const pos = g.getAttribute('position') as THREE.BufferAttribute
  const nor = g.getAttribute('normal') as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    pos.setZ(i, s * (halfWidth(y) + lift))
    const n = sideNormal(y, s)
    nor.setXYZ(i, 0, n[1] * s * facing, facing)
  }
  if (facing < 0) flipWinding(g)
  m.add(g)
}

function flipWinding(g: THREE.BufferGeometry) {
  const idx = g.index!
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i + 1)
    idx.setX(i + 1, idx.getX(i + 2))
    idx.setX(i + 2, a)
  }
}

// ---------------------------------------------------------------- the cab end's face

/** Centre the face's outlines are drawn around */
const FACE_Y = 2.5
const FACE_LO = 1.2
const RIM = 0.13
const FACE_N = 144

/** How far back from the tip the face lies at (z, y): raked back towards the roof and bowed round to the sides */
function metroDepth(z: number, y: number) {
  const t = Math.max(0, (y - 1.3) / 2.6)
  const q = Math.abs(z) / 1.4
  return 0.1 * t + 0.44 * Math.pow(t, 2.3) + 0.25 * q * q + 0.1 * q ** 4
}

type Outline = Float64Array

/** Distance from the face's centre to a closed polygon, for each of FACE_N directions */
function polar(poly: [number, number][], cy = FACE_Y): Outline {
  const r = new Float64Array(FACE_N)
  for (let k = 0; k < FACE_N; k++) {
    const a = (k / FACE_N) * Math.PI * 2
    const dz = Math.cos(a)
    const dy = Math.sin(a)
    let best = Infinity
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay0] = poly[i]
      const [bx, by0] = poly[(i + 1) % poly.length]
      const ay = ay0 - cy
      const by = by0 - cy
      const ex = bx - ax
      const ey = by - ay
      const den = dz * ey - dy * ex
      if (Math.abs(den) < 1e-12) continue
      const t = (ax * ey - ay * ex) / den
      const u = (ax * dy - ay * dz) / den
      if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9) best = Math.min(best, t)
    }
    r[k] = best
  }
  return r
}
/** A left-right symmetric outline from its right half, bottom to top, smoothed */
function symmetric(half: [number, number][], tension = 0.5, cy = FACE_Y): Outline {
  const all = [...half, ...[...half].reverse().filter(([z]) => z > 1e-6).map(([z, y]) => [-z, y] as [number, number])]
  const c = new THREE.CatmullRomCurve3(all.map(([z, y]) => new THREE.Vector3(z, y, 0)), true, 'catmullrom', tension)
  return polar(c.getPoints(500).map((v) => [v.x, v.y]), cy)
}

/** The body's outline above a height, for the cab end to draw in from */
const rimFrom = (lo: number, cy = FACE_Y): Outline => {
  const half = PROFILE.filter((p) => p.y > lo).map((p) => [p.x, p.y] as [number, number])
  half.unshift([halfWidth(lo), lo])
  return polar([[0, lo], ...half, ...[...half].reverse().map(([z, y]) => [-z, y] as [number, number])], cy)
}
const RIM_OUT = rimFrom(FACE_LO)
/** Taper of the cab in plan, from the side to the face */
const TAPER = 0.965
const faceOf = (rim: Outline) => rim.map((r) => r * TAPER - RIM) as Outline
const FACE_OUT = faceOf(RIM_OUT)
// the coloured ring: right out to the edge over the roof, rounded in at the bottom corners
const RING_OUT = symmetric([[0, 1.335], [0.4, 1.337], [0.76, 1.37], [1.03, 1.5], [1.2, 1.76], [1.262, 2.15], [1.27, 2.7], [1.3, 3.3], [1.3, 3.9], [0.7, 4.1], [0, 4.1]]).map((r, k) => Math.min(r, FACE_OUT[k])) as Outline
// the black mask, its bottom corners cut in where the lamps sit
const MASK = symmetric([[0, 1.5], [0.36, 1.503], [0.6, 1.54], [0.82, 1.75], [0.99, 2.02], [1.075, 2.35], [1.085, 2.8], [1.05, 3.2], [0.95, 3.47], [0.72, 3.62], [0.38, 3.675], [0, 3.69]])
const SCREEN = symmetric([[0, 2.235], [0.6, 2.24], [0.93, 2.25], [1.0, 2.3], [1.012, 2.42], [1.0, 2.8], [0.97, 3.08], [0.93, 3.155], [0.84, 3.18], [0.45, 3.195], [0, 3.2]], 0.35)

/** The materials a train is made of; the livery, lamps and displays belong to one train, the rest are shared */
interface Parts {
  steel: Mesher
  livery: Mesher
  stripe: Mesher
  emblem: Mesher
  bumper: Mesher
  skirt: Mesher
  black: Mesher
  rubber: Mesher
  glass: Mesher
  dark: Mesher
  metal: Mesher
  chrome: Mesher
  roof: Mesher
  lamp: Mesher
  lens: Mesher
  led: Mesher
  plate: Mesher
  number: Mesher
  inside: Mesher
  seats: Mesher
  people: Mesher
  glow: Mesher
  /** Small lamps, plates and labels, coloured by vertex */
  decal: Mesher
}
const PART_NAMES = ['steel', 'livery', 'stripe', 'emblem', 'bumper', 'skirt', 'black', 'rubber', 'glass', 'dark', 'metal', 'chrome', 'roof', 'lamp', 'lens', 'led', 'plate', 'number', 'inside', 'seats', 'people', 'glow', 'decal'] as const
type PartName = keyof Parts
type Geos = Partial<Record<PartName, THREE.BufferGeometry>>
interface CarGeos {
  /** The outside */
  body: Geos
  /** The saloon or cab seen through the glass: taken away when the camera is in this car */
  inside: Geos
  /** Door leaves of the platform side, that slide towards the car's rear / towards its front */
  leaves: [Geos, Geos]
}
const parts = () => Object.fromEntries(PART_NAMES.map((n) => [n, new Mesher()])) as unknown as Parts
const finish = (p: Parts): Geos => Object.fromEntries(PART_NAMES.filter((n) => !p[n].empty).map((n) => [n, p[n].geometry(n === 'decal')]))

/** Ways to lay things on the face of a cab end */
function faceTools(front: boolean, faceDepth: (z: number, y: number) => number = metroDepth) {
  const dir = front ? 1 : -1
  /** Metres back from the tip → x along the car */
  const X = (e: number) => (front ? CAR_LEN - e : e)
  const ahead = (): V3 => [dir, 0, 0]
  const A = (k: number) => ((k % FACE_N) / FACE_N) * Math.PI * 2
  const at = (k: number, r: number): [number, number] => [Math.cos(A(k)) * r, FACE_Y + Math.sin(A(k)) * r]
  const faceN = (z: number, y: number): V3 => {
    const h = 0.01
    const ez = (faceDepth(z + h, y) - faceDepth(z - h, y)) / (2 * h)
    const ey = (faceDepth(z, y + h) - faceDepth(z, y - h)) / (2 * h)
    const l = Math.hypot(1, ez, ey)
    return [dir / l, ey / l, ez / l]
  }
  /** A point on the face, lifted off it by `up` */
  const onFace = (z: number, y: number, up = 0): Pt => ({ p: [X(faceDepth(z, y) - up), y, z], n: faceN(z, y), uv: [z, y] })
  /** A display laid on the face. Seen from in front, "right" is -z on the front cab and +z on the rear one */
  const patch = (m: Mesher, w: number, y0: number, y1: number, lift: number, z0 = 0) =>
    m.grid(
      8,
      2,
      (i, j) => {
        const z = z0 - dir * (i / 8 - 0.5) * w
        const y = lerp(y0, y1, j / 2)
        return { ...onFace(z, y, lift), uv: [i / 8, j / 2] }
      },
      ahead,
    )
  /** A round lamp in a bright bezel */
  const lamp = (p: Parts, m: Mesher, z: number, y: number, r: number, lift = 0) => {
    const n = new THREE.Vector3(...faceN(z, y))
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
    const o = new THREE.Vector3(X(faceDepth(z, y)), y, z)
    const put = (to: Mesher, g: THREE.BufferGeometry, up: number) => to.add(g.applyQuaternion(q), ...(o.clone().addScaledVector(n, up + lift).toArray() as V3))
    put(p.chrome, new THREE.TorusGeometry(r, 0.011, 8, 28), 0.012)
    put(m, new THREE.SphereGeometry(r * 1.7, 20, 6, 0, Math.PI * 2, 0, 0.62).rotateX(Math.PI / 2), 0.016 - r * 1.7 * Math.cos(0.62))
  }
  /** A patch with any outline, laid on the face */
  const blob = (m: Mesher, pts: [number, number][], lift: number, rows = 3) => {
    const c = [0, 1].map((k) => pts.reduce((t, q) => t + q[k], 0) / pts.length)
    m.grid(pts.length, rows, (i, j) => {
      const q = pts[i % pts.length]
      return onFace(lerp(q[0], c[0], j / rows), lerp(q[1], c[1], j / rows), lift)
    }, ahead)
  }
  /** A frame between two outlines with as many points */
  const hoop = (m: Mesher, a: [number, number][], b: [number, number][], l0: number, l1: number) =>
    m.grid(a.length, 1, (i, j) => onFace(...(j ? b : a)[i % a.length], j ? l1 : l0), ahead)
  return { dir, X, ahead, A, at, faceN, onFace, patch, lamp, blob, hoop, faceDepth }
}

function buildNose(p: Parts, inside: Parts, front: boolean) {
  const { dir, X, ahead, at, onFace, patch, lamp, faceDepth } = faceTools(front)
  // the side and roof drawing in to the face, and the rounded edge between them
  const SIDE_ROWS = 6
  const EDGE_ROWS = 7
  p.steel.grid(
    FACE_N,
    SIDE_ROWS + EDGE_ROWS,
    (k, j) => {
      k %= FACE_N
      const r0 = RIM_OUT[k]
      const r1 = r0 * TAPER
      const [fz, fy] = at(k, r1 - RIM)
      const eEdge = faceDepth(fz, fy) + RIM
      if (j <= SIDE_ROWS) {
        const t = j / SIDE_ROWS
        const [z, y] = at(k, lerp(r0, r1, smooth(t)))
        return { p: [X(lerp(NOSE_LEN, eEdge, t)), y, z] }
      }
      const a = ((j - SIDE_ROWS) / EDGE_ROWS) * (Math.PI / 2)
      const [z, y] = at(k, r1 - RIM * (1 - Math.cos(a)))
      return { p: [X(eEdge - RIM * Math.sin(a)), y, z] }
    },
    outward,
  )
  // rings of the face, outside in
  const ring = (m: Mesher, a: Outline, b: Outline, rows: number, liftA = 0, liftB = 0) =>
    m.grid(
      FACE_N,
      rows,
      (k, j) => {
        k %= FACE_N
        const [z, y] = at(k, lerp(a[k], b[k], j / rows))
        return onFace(z, y, lerp(liftA, liftB, j / rows))
      },
      ahead,
    )
  ring(p.steel, FACE_OUT, RING_OUT, 2)
  ring(p.livery, RING_OUT, MASK, 5)
  const groove = MASK.map((r) => r - 0.012) as Outline
  ring(p.rubber, MASK, groove, 1, 0, -0.008) // the shut line round the mask
  ring(p.black, groove, SCREEN, 6, -0.004, -0.004)
  const pane = SCREEN.map((r) => r - 0.022) as Outline
  ring(p.rubber, SCREEN, pane, 1, 0.002, -0.006) // the windscreen's seal
  p.glass.grid(
    FACE_N,
    8,
    (k, j) => {
      const [z, y] = at(k % FACE_N, pane[k % FACE_N] * (1 - j / 8))
      return onFace(z, y, -0.006)
    },
    ahead,
  )

  // displays, laid on the mask
  patch(p.led, 0.98, 3.3, 3.53, 0.02)
  patch(p.plate, 0.9, 1.75, 1.975, 0.004)

  // three round lamps in a black pod at each lower corner of the ring
  for (const s of SIDES) {
    const lamps: [number, number, number][] = [
      [1.075, 1.83, 0.066],
      [0.965, 1.685, 0.09],
      [0.815, 1.565, 0.066],
    ]
    const pod: [number, number][] = [[1.155, 1.9], [1.17, 1.79], [1.1, 1.6], [0.95, 1.47], [0.78, 1.445], [0.695, 1.5], [0.72, 1.63], [0.86, 1.77], [0.99, 1.92], [1.08, 1.955]]
    const c = new THREE.CatmullRomCurve3(pod.map(([z, y]) => new THREE.Vector3(z, y, 0)), true).getPoints(40)
    p.black.grid(40, 4, (i, j) => onFace(s * lerp(c[i].x, 0.94, j / 4), lerp(c[i].y, 1.7, j / 4), 0.006), ahead)
    lamps.forEach(([z, y, r], i) => lamp(p, i === 1 ? p.lamp : p.lens, s * z, y, r))
  }

  // wiper: one long arm, parked across the bottom of the glass
  const w0 = onFace(0.2 * dir, 2.03, 0.02).p
  const w1 = onFace(-0.1 * dir, 2.2, 0.05).p
  const w2 = onFace(-0.62 * dir, 2.52, 0.03).p
  p.rubber.tube([w0, w1, w2], 0.012, 6)
  p.rubber.tube([onFace(-0.22 * dir, 2.27, 0.022).p, onFace(-0.55 * dir, 2.48, 0.022).p, onFace(-0.88 * dir, 2.72, 0.022).p], 0.009, 6)
  p.rubber.add(new THREE.SphereGeometry(0.036, 12, 8), ...w0)

  buildBumper(p, front, p.steel)
  buildCab(inside, front)
}

/** The first angle (degrees, up from +z) at which an outline has run out to the edge of the face */
function reachesEdge(o: Outline) {
  for (let k = 0; k < FACE_N / 4; k++) if (o[k] >= FACE_OUT[k] - 1e-6) return (k / FACE_N) * 360
  return 90
}
const toEdge = (half: [number, number][]) => symmetric(half).map((r, k) => Math.min(r, FACE_OUT[k])) as Outline
/** A four-sided patch of the face from its corners [z, y], bottom inner, bottom outer, top outer, top inner */
type Quad = [[number, number], [number, number], [number, number], [number, number]]
const quadAt = (q: Quad, u: number, v: number): [number, number] => [0, 1].map((k) => lerp(lerp(q[0][k], q[1][k], u), lerp(q[3][k], q[2][k], u), v)) as [number, number]
const shrink = (q: Quad, k: number): Quad => {
  const c = quadAt(q, 0.5, 0.5)
  return q.map(([z, y]) => [c[0] + (z - c[0]) * k, c[1] + (y - c[1]) * k]) as Quad
}

// ---- the Yellow Line's: the black comes down from the crown to a U, in a band of yellow ----
const TITA_U: [number, number][] = [[0, 1.5], [0.3, 1.512], [0.58, 1.6], [0.78, 1.8], [0.92, 2.1], [1.02, 2.5], [1.1, 2.95], [1.17, 3.35], [1.3, 3.9], [1.3, 4.4], [0, 4.4]]
const TITA_MASK = toEdge(TITA_U)
const TITA_BAND = toEdge(TITA_U.map(([z, y]) => [z ? z + 0.075 : 0, y < 2 ? y - 0.085 * (1 - Math.max(0, y - 1.5) * 1.6) : y]))
const TITA_SCREEN = symmetric([[0, 2.28], [0.5, 2.285], [0.72, 2.31], [0.79, 2.42], [0.85, 2.8], [0.89, 3.1], [0.87, 3.19], [0.76, 3.215], [0.4, 3.22], [0, 3.22]], 0.35)

function buildTitagarhNose(p: Parts, inside: Parts, front: boolean) {
  const { dir, X, onFace, patch, lamp, blob, hoop, edge, wrap, lip, ring, ahead } = noseShell(front, metroDepth, NOSE_LEN, RIM_OUT)
  const [BLACK, BAND] = [reachesEdge(TITA_MASK), reachesEdge(TITA_BAND)]
  // where the band runs off the face it thins away round the edge, and the black widens back over the crown
  const up = (a: number) => (a > 90 ? 180 - a : a < -90 ? -180 - a : a) // the same either side
  const over = (from: number) => (a: number) => 1 - smooth((up(a) - from) / 13)
  const rimEnd = (a: number) => Math.min(NOSE_LEN, edge(a) + 0.2 * smooth((up(a) - BLACK - 9) / 14))
  wrap(p.steel, -180, 180, () => NOSE_LEN, rimEnd)
  wrap(p.black, BLACK, 180 - BLACK, rimEnd, edge)
  const [yellow, black, face] = [over(BAND), over(BLACK), () => 1]
  lip(p.steel, -180, 180, () => 0, yellow)
  lip(p.livery, BAND, 180 - BAND, yellow, black)
  lip(p.black, BLACK, 180 - BLACK, black, face)
  ring(p.steel, 0, 360, FACE_OUT, TITA_BAND, 4)
  ring(p.livery, 0, 360, TITA_BAND, TITA_MASK, 2, 0.002, 0.002)
  const pane = TITA_SCREEN.map((q) => q - 0.024) as Outline
  ring(p.black, 0, 360, TITA_MASK, TITA_SCREEN, 7)
  ring(p.rubber, 0, 360, TITA_SCREEN, pane, 1, 0.004, -0.006)
  ring(p.glass, 0, 360, pane, POINT, 8, -0.006, -0.006)
  // the destination window in the crown, in its own frame
  const win = (d: number): [number, number][] => new THREE.CatmullRomCurve3([[-0.72 + d, 3.36 + d], [0, 3.35 + d], [0.72 - d, 3.36 + d], [0.64 - d, 3.6 - d], [0, 3.625 - d], [-0.64 + d, 3.6 - d]].map(([z, y]) => new THREE.Vector3(z, y, 0)), true, 'catmullrom', 0.12).getPoints(60).slice(0, -1).map((v) => [v.x, v.y])
  hoop(p.roof, win(0), win(0.014), 0.004, 0.01)
  patch(p.led, 0.92, 3.4, 3.575, 0.008)
  patch(p.plate, 0.6, 1.72, 1.87, 0.004)
  p.decal.tint('#dfe3e6').box(0.05, 0.035, 0.1, ...onFace(0, 3.17, 0.03).p) // the camera over the glass
  // twin wipers, parked upright in the middle
  for (const o of [0, 0.07]) p.rubber.tube([onFace((0.02 + o) * dir, 2.2, 0.02).p, onFace((-0.12 + o) * dir, 2.5, 0.045).p, onFace((-0.36 + o) * dir, 2.78, 0.03).p], 0.01, 6)
  p.rubber.tube([onFace(-0.4 * dir, 2.6, 0.022).p, onFace(-0.36 * dir, 3.08, 0.022).p], 0.012, 6)
  // a slanting lamp in each corner: black frame, bright bowl, one round lamp and a row of small ones
  for (const s of SIDES) {
    const pod: Quad = [[s * 0.83, 1.4], [s * 1.2, 1.5], [s * 1.215, 1.86], [s * 1.0, 1.74]]
    const fill = (m: Mesher, q: Quad, lift: number) => m.grid(8, 5, (i, j) => onFace(...quadAt(q, i / 8, j / 5), lift), ahead)
    fill(p.black, pod, 0.006)
    fill(p.lens, shrink(pod, 0.76), 0.012)
    lamp(p, p.lamp, s * 1.075, 1.6, 0.07, 0.008)
    blob(p.lamp, oblong(Math.min(s * 1.06, s * 1.15), 1.715, Math.max(s * 1.06, s * 1.15), 1.745, 0.012), 0.018, 1)
    // the camera that looks back along the side
    p.roof.add(new THREE.CapsuleGeometry(0.05, 0.12, 4, 10).rotateX(Math.PI / 2), X(1.12), 3.28, s * 1.44)
  }
  buildBumper(p, front, p.steel, { grilles: true })
  buildCab(inside, front)
}

// ---- the driverless trains': a black oval to the edges of a leaning face, on a silver chin ----
const beml = (z: number, y: number) => {
  const t = Math.max(0, (y - 1.3) / 2.6)
  const q = Math.abs(z) / 1.4
  return 0.06 * t + 0.56 * t * t + 0.25 * q * q + 0.1 * q ** 4
}
const BEML_U: [number, number][] = [[0, 1.6], [0.4, 1.625], [0.74, 1.76], [0.99, 2.03], [1.13, 2.36], [1.24, 2.75], [1.45, 3.2], [1.5, 4.4], [0, 4.4]]
const BEML_OVAL = toEdge(BEML_U)
const BEML_JAW = toEdge([[0, 1.42], [0.45, 1.45], [0.84, 1.62], [1.09, 1.95], [1.18, 2.34], [1.25, 2.75], [1.45, 3.2], [1.5, 4.4], [0, 4.4]])
const BEML_SCREEN = symmetric([[0, 2.13], [0.6, 2.135], [0.84, 2.18], [0.93, 2.36], [1.0, 2.8], [1.04, 3.08], [0.99, 3.23], [0.8, 3.28], [0.4, 3.3], [0, 3.3]], 0.4)

// Pune's Pink Line has a face much like it, its black mask coming down to a point over a magenta chin
const ALSTOM_U: [number, number][] = [[0, 1.52], [0.3, 1.66], [0.7, 1.86], [0.99, 2.08], [1.13, 2.38], [1.24, 2.75], [1.45, 3.2], [1.5, 4.4], [0, 4.4]]
const ALSTOM_MASK = toEdge(ALSTOM_U)
const ALSTOM_CHIN = toEdge(ALSTOM_U.map(([z, y]) => [y < 2.8 && z ? z + 0.025 : z, y < 2.8 ? y - 0.05 : y]))

function buildBemlNose(p: Parts, inside: Parts, front: boolean, pink = false) {
  const [BEML_MASK, BEML_CHIN] = pink ? [ALSTOM_MASK, ALSTOM_CHIN] : [BEML_OVAL, BEML_JAW]
  const { onFace, patch, lamp, edge, wrap, lip, ring, ahead } = noseShell(front, beml, NOSE_LEN, RIM_OUT)
  // round from +z: the window band lies between LO and HI, and the coloured roof edge from HI to CANT_A
  const [LO, HI, CANT_A] = [-18, 31, 40]
  const BLACK = Math.min(HI, reachesEdge(BEML_MASK))
  const full = () => NOSE_LEN + 0.045 // lapping over the side, so no light shows through the joint
  // the black widens smoothly from where it reaches the edge of the face to a hood over the top
  const up = (a: number) => (a > 90 ? 180 - a : a)
  const hoodEnd = (a: number) => Math.min(NOSE_LEN - 0.02, edge(a) + 0.09 * smooth((up(a) - BLACK - 10) / 16))
  const hood = (a: number) => 1 - smooth((up(a) - BLACK) / 16)
  const bandEnd = (a: number) => Math.min(NOSE_LEN - 0.01, edge(a) + 0.09 + 0.2 * smooth((up(a) - LO) / 14))
  for (const [a0, a1, b0, b1] of [[LO, HI, HI, CANT_A], [180 - HI, 180 - LO, 180 - CANT_A, 180 - HI]]) {
    wrap(p.black, a0, a1, full, bandEnd) // the side windows' band, running on towards the face
    wrap(p.livery, a0, a1, bandEnd, hoodEnd)
    wrap(p.livery, b0, b1, () => NOSE_LEN, hoodEnd)
  }
  wrap(p.steel, CANT_A, 180 - CANT_A, full, hoodEnd)
  wrap(p.black, BLACK, 180 - BLACK, hoodEnd, edge)
  lip(p.livery, LO, CANT_A, () => 0, hood)
  lip(p.livery, 180 - CANT_A, 180 - LO, () => 0, hood)
  lip(p.steel, CANT_A, 180 - CANT_A, () => 0, hood)
  lip(p.black, BLACK, 180 - BLACK, hood, () => 1)
  wrap(p.steel, 180 - LO, 360 + LO)
  // the face
  ring(p.steel, 0, 360, FACE_OUT, BEML_CHIN, 4)
  ring(pink ? p.stripe : p.roof, 0, 360, BEML_CHIN, BEML_MASK, 3, 0, 0.004)
  const pane = BEML_SCREEN.map((q) => q - 0.02) as Outline
  ring(p.black, 0, 360, BEML_MASK, BEML_SCREEN, 7, 0.004, 0)
  ring(p.rubber, 0, 360, BEML_SCREEN, pane, 1, 0.002, -0.005)
  ring(p.glass, 0, 360, pane, POINT, 8, -0.005, -0.005)
  patch(p.led, 1.15, 3.34, 3.54, 0.012)
  if (pink) patch(p.plate, 0.52, 1.93, 2.06, 0.008)
  else patch(p.plate, 0.34, 1.68, 2.08, 0.008)
  lamp(p, p.lamp, 0, 3.615, 0.045, 0.004)
  // a sliver of light up each side of the chin, violet above and white below
  for (const s of SIDES) {
    const sliver: Quad = [[s * 0.98, 1.74], [s * 1.06, 1.7], [s * 1.205, 2.2], [s * 1.17, 2.24]]
    const fill = (m: Mesher, v0: number, v1: number, u0: number, u1: number, lift: number) => m.grid(3, 8, (i, j) => onFace(...quadAt(sliver, lerp(u0, u1, i / 3), lerp(v0, v1, j / 8)), lift), ahead)
    fill(p.black, 0, 1, 0, 1, 0.01)
    fill(p.lamp, 0.05, 0.55, 0.15, 0.85, 0.016)
    fill(p.decal.tint('#c4279a'), 0.58, 0.96, 0.15, 0.85, 0.016)
  }
  buildBumper(p, front, pink ? p.bumper : p.steel, pink ? { grilles: true } : { sweep: p.livery })
  buildCab(inside, front)
}
const buildAlstomNose = (p: Parts, inside: Parts, front: boolean) => buildBemlNose(p, inside, front, true)

// ---- Pune's Titagarh trains: a black face to the edges, rimmed in the line's colour, with two windscreens ----
const PUNE_MASK = toEdge([[0, 1.4], [0.9, 1.41], [1.14, 1.47], [1.24, 1.62], [1.5, 2.1], [1.5, 4.4], [0, 4.4]])
const PUNE_SCREEN = symmetric([[0, 2.12], [0.7, 2.12], [0.93, 2.13], [0.97, 2.2], [0.96, 2.7], [0.93, 3.14], [0.88, 3.2], [0.6, 3.21], [0, 3.21]], 0.25)

function buildPuneNose(p: Parts, inside: Parts, front: boolean) {
  const { dir, onFace, patch, lamp, edge, wrap, lip, ring, ahead } = noseShell(front, metroDepth, NOSE_LEN, RIM_OUT)
  const rimEnd = (a: number) => edge(a) + 0.12
  wrap(p.steel, -180, 180, () => NOSE_LEN, rimEnd)
  wrap(p.livery, -180, 180, rimEnd, edge)
  lip(p.livery, -180, 180, () => 0, () => 0.62)
  lip(p.black, -180, 180, () => 0.62, () => 1)
  ring(p.livery, 0, 360, FACE_OUT, PUNE_MASK, 3)
  const pane = PUNE_SCREEN.map((q) => q - 0.022) as Outline
  ring(p.black, 0, 360, PUNE_MASK, PUNE_SCREEN, 7)
  ring(p.rubber, 0, 360, PUNE_SCREEN, pane, 1, 0.003, -0.006)
  ring(p.glass, 0, 360, pane, POINT, 8, -0.006, -0.006)
  /** A flat patch of the face from its corners */
  const fill = (m: Mesher, q: Quad, lift: number) => m.grid(8, 8, (i, j) => onFace(...quadAt(q, i / 8, j / 8), lift), ahead)
  const rect = (z0: number, z1: number, y0: number, y1: number): Quad => [[z0, y0], [z1, y0], [z1, y1], [z0, y1]]
  // the post between the two windscreens, and the shut lines of the emergency door they stand in
  fill(p.black, rect(-0.1, 0.1, 2.06, 3.24), 0.004)
  for (const z of [0, -1.03, 1.03]) p.rubber.tube([onFace(z, 1.46, 0.004).p, onFace(z, 2.3, 0.005).p, onFace(z, 3.28, 0.005).p], 0.006, 12)
  p.metal.tube([onFace(0.94 * dir, 3.27, 0.02).p, onFace(0.5 * dir, 3.275, 0.025).p, onFace(0.12 * dir, 3.27, 0.02).p], 0.011, 6)
  patch(p.led, 0.78, 3.4, 3.56, 0.008)
  lamp(p, p.lens, -0.62 * dir, 3.47, 0.06, 0.006)
  // the metro's ring on one leaf and the train's number on the other
  patch(p.emblem, 0.32, 1.6, 1.92, 0.006, 0.56 * dir)
  patch(p.plate, 0.56, 1.68, 1.82, 0.006, -0.56 * dir)
  // twin wipers, parked upright by the post
  for (const o of [0, 0.09]) p.rubber.tube([onFace((-0.16 - o) * dir, 2.05, 0.02).p, onFace((-0.24 - o) * dir, 2.4, 0.045).p, onFace((-0.34 - o) * dir, 2.95, 0.025).p], 0.011, 6)
  for (const s of SIDES) {
    // a tall lamp in each corner
    const pod = rect(s * 1.075, s * 1.235, 1.62, 2.2)
    fill(p.rubber, pod, 0.006)
    fill(p.lens, shrink(pod, 0.84), 0.01)
    fill(p.lamp, shrink(pod, 0.66), 0.014)
    // the camera that looks back along the side
    p.chrome.add(new THREE.SphereGeometry(0.055, 14, 10), ...onFace(s * 1.33, 3.05, 0.02).p)
  }
  buildBumper(p, front, p.black, { grilles: true, hem: p.livery })
  buildCab(inside, front)
}

/** `grilles`: louvres either side of the coupler. `hem`: a painted lower edge. `sweep`: a stripe that comes down off the side and round to the coupler */
function buildBumper(p: Parts, front: boolean, skin: Mesher, extra: { grilles?: boolean; sweep?: Mesher; hem?: Mesher } = {}) {
  const { dir, X, ahead } = faceTools(front)
  // ---- the bumper: a deeper apron round the front, below a ledge, with the coupler in a recess ----
  /** Its outline in plan: [e, z, distance along it], from one side round the front to the other */
  const plan: [number, number, number][] = []
  {
    const R = 0.42
    const half: [number, number][] = []
    const HW = 1.385
    for (let i = 0; i <= 5; i++) half.push([lerp(NOSE_LEN + 0.12, 0.78, i / 5), HW])
    const cz = HW - R
    const fe = (z: number) => 0.2 * (z / 1.4) ** 2 - 0.05
    const e0 = fe(cz) // the front, where the corner meets it
    for (let i = 1; i <= 9; i++) {
      const a = (i / 9) * (Math.PI / 2)
      half.push([lerp(0.78, e0, Math.sin(a)), cz + R * Math.cos(a)])
    }
    for (let i = 1; i <= 8; i++) half.push([fe(cz * (1 - i / 8)), cz * (1 - i / 8)])
    let d = 0
    const all: [number, number][] = [...half, ...[...half].reverse().slice(1).map(([e, z]) => [e, -z] as [number, number])]
    all.forEach(([e, z], i) => {
      if (i) d += Math.hypot(e - all[i - 1][0], z - all[i - 1][1])
      plan.push([e, z, d])
    })
  }
  const N = plan.length - 1
  /** Its section, from the ledge under the face down: [how far in from the outline, height] */
  const sec: [number, number][] = [[0.16, 1.245], [0.05, 1.24], [0.015, 1.228], [0, 1.2], [0, 1.1], [0.004, 1.02], [0.02, 0.82], [0.05, 0.64], [0.1, 0.5], [0.17, 0.41], [0.28, 0.365]]
  const bump = (i: number, inset: number, y: number, lift = 0): Pt => {
    const [e, z] = plan[i]
    const a = plan[Math.max(0, i - 1)]
    const b = plan[Math.min(N, i + 1)]
    // inwards, square to the outline
    let ne = -(b[1] - a[1])
    let nz = b[0] - a[0]
    const l = Math.hypot(ne, nz) || 1
    ne /= l
    nz /= l
    if (nz * z > 0 || (Math.abs(nz) < 0.5 && ne < 0)) {
      ne = -ne
      nz = -nz
    }
    return { p: [X(e + ne * (inset - lift)), y, z + nz * (inset - lift)] }
  }
  const mouth = (i: number) => Math.abs(plan[i][1]) < 0.62
  const first = plan.findIndex((_, i) => mouth(i))
  const last = N - first
  const MOUTH_TOP = 3 + 1 // section rows between which the recess is cut
  const MOUTH_BOT = 8
  const strip = (i0: number, i1: number, j0: number, j1: number) =>
    skin.grid(i1 - i0, j1 - j0, (i, j) => bump(i0 + i, sec[j0 + j][0], sec[j0 + j][1]), (q) => [dir * 0.6, 0.02, q[2] * 0.4])
  strip(0, N, 0, MOUTH_TOP)
  strip(0, first, MOUTH_TOP, MOUTH_BOT)
  strip(last, N, MOUTH_TOP, MOUTH_BOT)
  strip(0, N, MOUTH_BOT, sec.length - 1)
  // a dark groove along the bumper below the ledge
  p.rubber.grid(N, 1, (i, j) => bump(i, 0, 1.112 - j * 0.014, 0.0015), (q) => [dir * 0.6, 0, q[2] * 0.4])
  const insetAt = (y: number) => {
    for (let j = 1; j < sec.length; j++) if (y >= sec[j][1]) return lerp(sec[j][0], sec[j - 1][0], (y - sec[j][1]) / (sec[j - 1][1] - sec[j][1]))
    return sec[sec.length - 1][0]
  }
  if (extra.grilles)
    for (const s of SIDES) {
      const plate = (m: Mesher, z0: number, z1: number, y0: number, y1: number, lift: number) =>
        m.grid(4, 4, (i, j) => {
          const [z, y] = [lerp(z0, z1, i / 4), lerp(y0, y1, j / 4)]
          return { p: [X(0.2 * (z / 1.4) ** 2 - 0.05 + insetAt(y) - lift), y, s * z] }
        }, ahead)
      plate(p.rubber, 0.71, 0.97, 0.76, 1.02, 0.008)
      for (let i = 0; i < 6; i++) plate(p.bumper, 0.73, 0.95, 0.78 + i * 0.038, 0.8 + i * 0.038, 0.022)
    }
  if (extra.hem)
    extra.hem.grid(N, 3, (i, j) => { const y = lerp(0.385, 0.485, j / 3); return bump(i, insetAt(y), y, 0.005) }, (q) => [dir * 0.6, 0.02, q[2] * 0.4])
  if (extra.sweep)
    for (const back of [false, true]) {
      const far = plan[first][2]
      extra.sweep.grid(first, 4, (i, j) => {
        const k = back ? N - i : i
        const y = lerp(SWEEP_Y, 0.56, smooth(plan[i][2] / far)) + (j / 4 - 0.5) * 0.17
        return bump(k, insetAt(y), y, 0.006)
      }, (q) => [dir * 0.6, 0.02, q[2] * 0.4])
    }
  // the recess: a black surround with rounded corners over the cut, and a dark box behind
  {
    const y0 = sec[MOUTH_BOT][1]
    const y1 = sec[MOUTH_TOP][1]
    const zw = Math.abs(plan[first][1])
    const shape = roundRect(new THREE.Shape(), -zw - 0.04, y0 - 0.03, zw + 0.04, y1 + 0.03, 0.14)
    shape.holes.push(roundRect(new THREE.Path(), -zw + 0.03, y0 + 0.035, zw - 0.03, y1 - 0.035, 0.11))
    const g = new THREE.ShapeGeometry(shape, 6)
    const pos = g.getAttribute('position') as THREE.BufferAttribute
    const nor = g.getAttribute('normal') as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getX(i)
      const y = pos.getY(i)
      pos.setXYZ(i, X(0.2 * (z / 1.4) ** 2 - 0.05 + insetAt(y) - 0.012), y, dir * -z)
      nor.setXYZ(i, dir, 0, 0)
    }
    // (x, y) seen from +z becomes (∓z, y) seen from ±x: already the right way round
    p.rubber.add(g)
    const depth = 0.55
    for (const s of SIDES) p.dark.grid(1, 1, (i, j) => ({ p: [X(-0.02 + i * depth), lerp(y0, y1, j), s * zw] }), () => [0, 0, -s])
    for (const y of [y0, y1]) p.dark.grid(1, 1, (i, j) => ({ p: [X(0.02 + i * depth), y, lerp(-zw, zw, j)] }), () => [0, y === y0 ? 1 : -1, 0])
    p.dark.grid(1, 1, (i, j) => ({ p: [X(depth), lerp(y0, y1, j), lerp(-zw, zw, i)] }), ahead)
    // coupler: a shank, the square steel head with its cone and cup, and hoses beside it
    const cy = 0.76
    const cyl = (r0: number, r1: number, len: number) => new THREE.CylinderGeometry(r0, r1, len, 20).rotateZ(Math.PI / 2)
    p.metal.add(cyl(0.085, 0.085, 0.5), X(0.32), cy, 0)
    p.metal.box(0.16, 0.34, 0.46, X(0.03), cy, 0)
    p.metal.box(0.05, 0.4, 0.52, X(-0.06), cy, 0)
    p.metal.add(front ? cyl(0.09, 0.03, 0.16) : cyl(0.03, 0.09, 0.16), X(-0.14), cy, 0.12)
    p.rubber.add(new THREE.CircleGeometry(0.085, 20).rotateY((dir * Math.PI) / 2), X(-0.087), cy, -0.12)
    p.chrome.add(new THREE.TorusGeometry(0.09, 0.014, 8, 20).rotateY(Math.PI / 2), X(-0.087), cy, -0.12)
    for (const s of SIDES) {
      p.rubber.tube([[X(0.4), 0.95, s * 0.42], [X(0.1), 0.8, s * 0.42], [X(0.06), 0.62, s * 0.36], [X(0.25), 0.58, s * 0.3]], 0.022, 7)
      p.metal.box(0.12, 0.1, 0.1, X(0.12), 0.9, s * 0.44)
    }
  }
  // the ends of the apron, behind the corner
  for (const i of [0, N]) p.dark.grid(1, 6, (a, j) => ({ p: [X(plan[i][0]), lerp(0.42, 1.2, j / 6), plan[i][1] * (a ? 0.2 : 0.99)] }), () => [-dir, 0, 0])

}

/** `shift`: how much further back everything stands, behind a longer nose */
function buildCab(inside: Parts, front: boolean, shift = 0) {
  const { dir, X: at, ahead, faceDepth } = faceTools(front)
  const X = (e: number) => at(e + shift)
  // ---- behind the windscreen: desk, driver's seat, sun blind, back wall ----
  const back = 2.2 - shift * 0.8
  inside.inside.grid(1, 1, (i, j) => ({ p: [X(back), lerp(1.1, 3.6, j), lerp(-1.3, 1.3, i)] }), ahead)
  inside.dark.box(0.7, 0.75, 2.4, X(0.92), 1.75, 0)
  inside.dark.box(0.35, 0.22, 1.5, X(0.86), 2.2, 0)
  inside.seats.box(0.12, 0.75, 0.5, X(1.85), 2.35, dir * -0.35)
  if (!shift) inside.inside.grid(2, 1, (i, j) => { const z = lerp(-0.86, 0.86, i / 2); const y = lerp(2.95, 3.12, j); return { p: [X(faceDepth(z, y) + 0.09), y, z] } }, ahead)
}

// ---------------------------------------------------------------- Chennai's cab end

// the black panel: the windscreen, and below it a shallower panel with rounded corners
const CMRL_MASK = symmetric([[0, 1.9], [0.44, 1.905], [0.68, 1.97], [0.83, 2.16], [0.93, 2.5], [1.02, 2.95], [1.065, 3.25], [1.03, 3.47], [0.86, 3.59], [0.5, 3.64], [0, 3.655]])
const CMRL_SCREEN = symmetric([[0, 2.36], [0.6, 2.365], [0.8, 2.4], [0.88, 2.55], [0.95, 2.95], [0.995, 3.23], [0.965, 3.41], [0.82, 3.5], [0.5, 3.545], [0, 3.56]], 0.4)
/** Below this line, either side of the blue chin, the corners are black lamp pods */
const CMRL_BLUE_OUT = polar([[-0.42, 1], [0.42, 1], [0.5, 1.335], [0.78, 1.47], [1.02, 1.66], [1.16, 1.86], [1.5, 1.96], [1.5, 5], [-1.5, 5], [-1.5, 1.96], [-1.16, 1.86], [-1.02, 1.66], [-0.78, 1.47], [-0.5, 1.335]]).map((r, k) => Math.min(r, FACE_OUT[k])) as Outline

/**
 * A cab end's skin in general: the body drawing in over `len` metres to a face, with a rounded edge
 * between. Angles (degrees) go round the face from +z, so that parts of it can be painted differently.
 */
function noseShell(front: boolean, depth: (z: number, y: number) => number, len: number, rim: Outline, cy = FACE_Y) {
  const tools = faceTools(front, depth)
  const { X, ahead, onFace } = tools
  const RAD = Math.PI / 180
  const reach = (o: Outline, a: number) => {
    const f = (((a / 360) * FACE_N) % FACE_N + FACE_N) % FACE_N
    const k = Math.floor(f)
    return lerp(o[k], o[(k + 1) % FACE_N], f - k)
  }
  const at = (a: number, r: number): [number, number] => [Math.cos(a * RAD) * r, cy + Math.sin(a * RAD) * r]
  const N = (from: number, to: number) => Math.max(2, Math.round((to - from) / 2.5))
  /** Where the side meets the rounded edge, in metres back from the tip */
  const edge = (a: number) => depth(...at(a, reach(rim, a) * TAPER - RIM)) + RIM
  const side = (a: number, e: number): V3 => {
    const r = reach(rim, a)
    const [z, y] = at(a, lerp(r, r * TAPER, smooth((len - e) / (len - edge(a)))))
    return [X(e), y, z]
  }
  const round = (a: number, t: number): V3 => {
    const [z, y] = at(a, reach(rim, a) * TAPER - RIM * (1 - Math.cos((t * Math.PI) / 2)))
    return [X(edge(a) - RIM * Math.sin((t * Math.PI) / 2)), y, z]
  }
  /** The side between two angles, from `back` metres behind the tip: to the face, or as far as `to` */
  const wrap = (m: Mesher, a0: number, a1: number, back: (a: number) => number = () => len, to?: (a: number) => number) => {
    const n = N(a0, a1)
    const [SIDE, ROUND] = [8, to ? 0 : 7]
    m.grid(n, SIDE + ROUND, (i, j) => {
      const a = lerp(a0, a1, i / n)
      return { p: j <= SIDE ? side(a, lerp(back(a), to ? to(a) : edge(a), j / SIDE)) : round(a, (j - SIDE) / ROUND) }
    }, outward)
  }
  /** Part of the rounded edge alone, between two ways round it (0 at the side, 1 at the face) */
  const lip = (m: Mesher, a0: number, a1: number, from: (a: number) => number, to: (a: number) => number) => {
    const n = N(a0, a1) * 2
    m.grid(n, 5, (i, j) => { const a = lerp(a0, a1, i / n); return { p: round(a, lerp(from(a), to(a), j / 5)) } }, outward)
  }
  /** The face between two angles and two outlines */
  const ring = (m: Mesher, a0: number, a1: number, from: Outline, to: Outline, rows: number, l0 = 0, l1 = 0) =>
    m.grid(N(a0, a1), rows, (i, j) => {
      const a = lerp(a0, a1, i / N(a0, a1))
      return onFace(...at(a, lerp(reach(from, a), reach(to, a), j / rows)), lerp(l0, l1, j / rows))
    }, ahead)
  return { ...tools, edge, wrap, lip, ring }
}

/**
 * Angles are measured round the face from +z: the crown is the arc over the top, the pods are the lower
 * corners, and the livery is what is left: the shoulders, the cheeks and the chin.
 */
function buildCmrlNose(p: Parts, inside: Parts, front: boolean) {
  const { dir, X, onFace, patch, lamp, edge, wrap, ring } = noseShell(front, metroDepth, NOSE_LEN, RIM_OUT)
  /** How far back the paint reaches: right to the band along the roof, sweeping forward lower down */
  const paintEnd = (a: number) => {
    const up = a > 90 ? 180 - a : a < -90 ? -180 - a : a // the same either side
    return edge(a) + lerp(0.26, NOSE_LEN - edge(a) + 0.001, smooth((up + 24) / 52))
  }
  const POD = -28
  const CHIN = -67
  const CROWN = 49
  // [from, to, what it's painted with]
  const arcs: [number, number, Mesher][] = [
    [CROWN, 180 - CROWN, p.black],
    [POD, CROWN, p.livery],
    [180 - CROWN, 180 - POD, p.livery],
    [CHIN, POD, p.black],
    [180 - POD, 180 - CHIN, p.black],
    [180 - CHIN, 360 + CHIN, p.livery],
  ]
  for (const [a0, a1, m] of arcs) wrap(m, a0, a1, paintEnd)
  wrap(p.steel, -180, 180, () => NOSE_LEN, paintEnd)

  // the face, outside in
  ring(p.black, CROWN, 180 - CROWN, FACE_OUT, CMRL_MASK, 2)
  ring(p.livery, 180 - CROWN, 360 + CROWN, CMRL_BLUE_OUT, CMRL_MASK, 8)
  ring(p.black, CHIN, POD, FACE_OUT, CMRL_BLUE_OUT, 4)
  ring(p.black, 180 - POD, 180 - CHIN, FACE_OUT, CMRL_BLUE_OUT, 4)
  const groove = CMRL_MASK.map((r) => r - 0.012) as Outline
  const pane = CMRL_SCREEN.map((r) => r - 0.024) as Outline
  ring(p.rubber, 0, 360, CMRL_MASK, groove, 1, 0, -0.008)
  ring(p.black, 0, 360, groove, CMRL_SCREEN, 6, -0.004, -0.004)
  ring(p.rubber, 0, 360, CMRL_SCREEN, pane, 1, 0.002, -0.006)
  ring(p.glass, 0, 360, pane, pane.map(() => 0) as Outline, 8, -0.006, -0.006)

  patch(p.led, 0.86, 3.24, 3.44, 0.02)
  patch(p.plate, 0.72, 2.03, 2.21, 0.004)
  patch(p.emblem, 0.27, 1.52, 1.79, 0.004)
  // the shut lines of the black panel's three covers
  for (const z of [-0.47, 0.47]) p.rubber.tube([onFace(z, 1.98, 0.001).p, onFace(z, 2.3, 0.001).p], 0.005, 5)

  // lamps stepping down along each pod
  for (const s of SIDES) {
    lamp(p, p.lamp, s * 1.1, 1.63, 0.082)
    lamp(p, p.lens, s * 0.9, 1.465, 0.066)
    lamp(p, p.lens, s * 0.725, 1.365, 0.05)
  }
  // and one in a hood on the crown
  const q = new THREE.CylinderGeometry(0.085, 0.1, 0.3, 20).rotateZ((-dir * Math.PI) / 2)
  p.black.add(q, X(0.68), 3.8, 0)
  p.chrome.add(new THREE.TorusGeometry(0.076, 0.012, 8, 24).rotateY(Math.PI / 2), X(0.53), 3.8, 0)
  p.lamp.add(new THREE.CircleGeometry(0.07, 20).rotateY((dir * Math.PI) / 2), X(0.527), 3.8, 0)

  // wiper, parked along the bottom of the glass
  p.rubber.tube([onFace(0.05 * dir, 2.3, 0.02).p, onFace(-0.1 * dir, 2.4, 0.045).p, onFace(-0.45 * dir, 2.47, 0.03).p], 0.011, 6)
  p.rubber.tube([onFace(0.1 * dir, 2.45, 0.02).p, onFace(-0.35 * dir, 2.46, 0.02).p, onFace(-0.76 * dir, 2.5, 0.02).p], 0.009, 6)
  p.rubber.add(new THREE.SphereGeometry(0.034, 12, 8), ...onFace(0.05 * dir, 2.3, 0.02).p)

  buildBumper(p, front, p.bumper)
  buildCab(inside, front)
}

// ---------------------------------------------------------------- the locals' cab ends

const LOW_RIM = rimFrom(0.97)
const LOW_FACE = faceOf(LOW_RIM)
const POINT = LOW_RIM.map(() => 0) as Outline
const within = (poly: [number, number][], limit: Outline, cy = FACE_Y) => polar(poly, cy).map((r, k) => Math.min(r, limit[k])) as Outline
const mirrored = (half: [number, number][]) => [...half, ...[...half].reverse().filter(([z]) => z > 1e-6).map(([z, y]) => [-z, y] as [number, number])]
/** A rounded rectangle on the face, as evenly spaced points */
const oblong = (z0: number, y0: number, z1: number, y1: number, r: number) =>
  roundRect(new THREE.Shape(), z0, y0, z1, y1, r).getSpacedPoints(56).slice(0, -1).map((v) => [v.x, v.y] as [number, number])

const emuDepth = (z: number, y: number) => {
  const t = Math.max(0, (y - 1.2) / 2.7)
  const q = Math.abs(z) / 1.4
  return 0.02 + 0.05 * t + 0.16 * t ** 4 + 0.13 * q * q + 0.06 * q ** 4
}
/** Its outlines are drawn round the middle of its high windscreen */
const EMU_Y = 2.9
const EMU_RIM = rimFrom(0.97, EMU_Y)
const EMU_FACE = faceOf(EMU_RIM)
const EMU_SCREEN = symmetric([[0, 2.52], [0.6, 2.52], [0.98, 2.525], [1.07, 2.56], [1.1, 2.66], [1.1, 3.14], [1.07, 3.25], [0.98, 3.285], [0.6, 3.29], [0, 3.29]], 0.4, EMU_Y)
/** Chennai's green rises from a point in the middle to the band along the sides */
const CHEVRON = within(mirrored([[0, 1.46], [0.2, 1.56], [0.45, 1.75], [0.75, 1.9], [1.05, 1.96], [1.6, 1.96], [1.6, 5]]), EMU_FACE, EMU_Y)

function buildEmuNose(p: Parts, inside: Parts, front: boolean, mumbai: boolean) {
  const { dir, X, onFace, patch, lamp, blob, hoop, wrap, ring } = noseShell(front, emuDepth, NOSE_LEN, EMU_RIM, EMU_Y)
  if (mumbai) {
    wrap(p.steel, -180, 180)
    ring(p.steel, 0, 360, EMU_FACE, POINT, 12)
    // the yellow face. (Layers are a centimetre or more apart: far down the long lines positions are only good to millimetres)
    blob(p.stripe, oblong(-1.13, 1.62, 1.13, 3.69, 0.24), 0.014, 10)
    patch(p.livery, 2.2, 1.4, 1.48, 0.014)
    for (const s of SIDES) {
      const [a, b] = [0.13, 1.03]
      const pane = (d: number) => oblong(Math.min(s * a, s * b) + d, 2.4 + d, Math.max(s * a, s * b) - d, 3.4 - d, 0.13 - d * 0.6)
      hoop(p.rubber, pane(0), pane(0.012), 0.01, 0.055)
      hoop(p.rubber, pane(0.012), pane(0.06), 0.055, 0.05)
      hoop(p.rubber, pane(0.06), pane(0.066), 0.05, 0.02)
      blob(p.dark, pane(0.06), 0.026)
      blob(p.glass, pane(0.06), 0.038)
      patch(p.led, 0.68, 3.16, 3.31, 0.05, s * 0.58)
      // a wiper to each, and a rail below
      p.rubber.tube([onFace(s * 0.35, 2.36, 0.07).p, onFace(s * 0.5, 2.5, 0.07).p, onFace(s * 0.74, 2.74, 0.055).p], 0.011, 5)
      p.chrome.tube([onFace(s * 0.32, 2.2, 0).p, onFace(s * 0.33, 2.2, 0.05).p, onFace(s * 1.0, 2.2, 0.05).p, onFace(s * 1.01, 2.2, 0).p], 0.012, 6)
      blob(p.rubber, oblong(s * 0.8 - 0.2, 1.84, s * 0.8 + 0.2, 2.06, 0.1), 0.026)
      for (const o of [-0.085, 0.085]) lamp(p, p.lamp, s * 0.8 + o, 1.95, 0.066, 0.018)
    }
    patch(p.plate, 0.72, 1.98, 2.16, 0.026)
  } else {
    const SPLIT = -34.3 // where the band along the side meets the cab
    wrap(p.steel, SPLIT, 180 - SPLIT)
    wrap(p.livery, 180 - SPLIT, 360 + SPLIT)
    ring(p.livery, 180 - SPLIT - 4, 360 + SPLIT + 4, EMU_FACE, CHEVRON, 5)
    ring(p.steel, 0, 360, CHEVRON, EMU_SCREEN, 6)
    const [a, b] = [0.03, 0.045].map((d) => EMU_SCREEN.map((r) => r - d) as Outline)
    ring(p.rubber, 0, 360, EMU_SCREEN, a, 1, 0.012, 0.016)
    ring(p.rubber, 0, 360, a, b, 1, 0.016, -0.006)
    ring(p.glass, 0, 360, b, POINT, 6, -0.006, -0.006)
    patch(p.led, 0.98, 3.02, 3.235, 0.02)
    patch(p.plate, 0.62, 2.2, 2.355, 0.008)
    // the round horn in the point of the chevron
    lamp(p, p.lens, 0, 1.83, 0.085)
    for (const s of SIDES) {
      p.rubber.tube([onFace(s * 0.72, 3.36, 0.03).p, onFace(s * 0.7, 3.2, 0.04).p, onFace(s * 0.62, 2.85, 0.02).p], 0.011, 5)
      lamp(p, p.lamp, s * 1.0, 1.62, 0.055)
    }
  }
  // the twin headlight in its housing on the roof's edge, and a flasher beside it
  p.dark.add(new THREE.CapsuleGeometry(0.135, 0.2, 5, 14).rotateX(Math.PI / 2), X(0.36), 3.83, 0)
  const flat = (r: number) => new THREE.CircleGeometry(r, 18).rotateY((dir * Math.PI) / 2)
  for (const o of [-0.09, 0.09]) {
    p.chrome.add(new THREE.TorusGeometry(0.078, 0.012, 6, 20).rotateY(Math.PI / 2), X(0.223), 3.83, o)
    p.lamp.add(flat(0.072), X(0.22), 3.83, o)
  }
  p.dark.box(0.2, 0.16, 0.18, X(0.36), 3.77, dir * 0.72)
  p.lens.add(flat(0.055), X(0.255), 3.77, dir * 0.72)

  // ---- buffers, coupler, hoses and the cattle guard ----
  const barrel = (r0: number, r1: number, len: number) => new THREE.CylinderGeometry(r0, r1, len, 24).rotateZ((-dir * Math.PI) / 2)
  for (const s of SIDES) {
    p.dark.box(0.08, 0.4, 0.42, X(0.08), 1.2, s * 0.88)
    p.dark.add(barrel(0.1, 0.13, 0.36), X(-0.12), 1.2, s * 0.88)
    p.dark.add(barrel(0.215, 0.215, 0.04), X(-0.3), 1.2, s * 0.88)
    ;(mumbai ? p.metal : p.skirt).add(barrel(0.19, 0.212, 0.022), X(-0.331), 1.2, s * 0.88)
    p.rubber.tube([[X(0.05), 1.12, s * 0.46], [X(-0.12), 1.0, s * 0.46], [X(-0.14), 0.75, s * 0.42], [X(0), 0.62, s * 0.36]], 0.024, 6)
  }
  p.rubber.box(0.05, 0.36, 0.6, X(0.02), 1.2, 0)
  p.metal.box(0.42, 0.13, 0.13, X(-0.12), 1.2, 0)
  p.metal.box(0.16, 0.27, 0.24, X(-0.32), 1.2, 0)
  p.dark.box(0.1, 0.17, 0.07, X(-0.4), 1.2, 0.07)
  for (const y of [0.88, 0.6, 0.32]) p.dark.box(0.07, 0.06, 2.5, X(0.12), y, 0)
  for (let i = 0; i <= 16; i++) p.dark.box(0.045, 0.56, 0.035, X(0.12), 0.6, lerp(-1.23, 1.23, i / 16))
  for (const s of SIDES) for (const y of [0.34, 0.86]) p.dark.box(1.0, 0.05, 0.05, X(0.6), y, s * 1.2)
  buildCab(inside, front)
}

// ---------------------------------------------------------------- the monorails' nose

/** Leaning back from a rounded chin, almost to the cab door at the top */
const monoDepth = (z: number, y: number) => {
  const up = Math.max(0, (y - 1.5) / 2.2)
  const down = Math.max(0, (1.5 - y) / 0.55)
  const q = Math.abs(z) / 1.4
  return 1.78 * up ** 1.35 + 0.3 * down ** 2 + 0.38 * q * q + 0.18 * q ** 4
}
const MONO_MASK = within(mirrored([[0, 2.0], [0.5, 2.01], [0.9, 2.04], [1.2, 2.09], [1.7, 2.1], [1.7, 3.32], [1.2, 3.32], [0.95, 3.43], [0.55, 3.53], [0, 3.57]]), LOW_FACE)
const MONO_SCREEN = symmetric([[0, 2.15], [0.55, 2.16], [0.85, 2.23], [0.94, 2.45], [0.92, 2.85], [0.84, 3.16], [0.6, 3.29], [0, 3.34]])

function buildMonoNose(p: Parts, inside: Parts, front: boolean) {
  const { dir, X, onFace, patch, lamp, blob, wrap, ring } = noseShell(front, monoDepth, MONO_NOSE, LOW_RIM)
  // the black band of the windows runs on round the windscreen, between these angles
  const [LO, HI] = [-18, 31]
  for (const [a, b, m] of [[LO, HI, p.black], [180 - HI, 180 - LO, p.black], [HI, 180 - HI, p.steel], [180 - LO, 360 + LO, p.steel]] as const) {
    wrap(m, a, b)
    ring(m, a, b, LOW_FACE, MONO_MASK, 4)
  }
  const pane = MONO_SCREEN.map((r) => r - 0.02) as Outline
  ring(p.black, 0, 360, MONO_MASK, MONO_SCREEN, 5, 0.002, 0)
  ring(p.rubber, 0, 360, MONO_SCREEN, pane, 1, 0.003, -0.004)
  ring(p.glass, 0, 360, pane, POINT, 10, -0.004, -0.004)
  patch(p.led, 0.8, 3.1, 3.22, 0.02)
  patch(p.plate, 1.25, 3.385, 3.49, 0.006)
  // slanting lamp clusters under the band
  for (const s of SIDES) {
    const pod: [number, number][] = [[0.56, 1.7], [0.8, 1.73], [1.06, 1.83], [1.16, 1.95], [1.0, 1.95], [0.76, 1.88], [0.58, 1.79]]
    blob(p.black, new THREE.CatmullRomCurve3(pod.map(([z, y]) => new THREE.Vector3(s * z, y, 0)), true).getPoints(36).slice(0, -1).map((v) => [v.x, v.y]), 0.005)
    lamp(p, p.lens, s * 0.7, 1.775, 0.04)
    lamp(p, p.lamp, s * 0.84, 1.82, 0.058)
    lamp(p, p.lens, s * 0.99, 1.885, 0.045)
  }
  p.rubber.tube([onFace(0.12 * dir, 2.07, 0.02).p, onFace(-0.05 * dir, 2.25, 0.04).p, onFace(-0.55 * dir, 2.72, 0.025).p], 0.012, 6)
  // the coupler's cover in the chin, and the dark works behind it over the beam
  blob(p.rubber, oblong(-0.3, 1.16, 0.3, 1.2, 0.015), 0.002)
  p.dark.box(1.6, 0.3, 1.7, X(1.75), 0.85, 0)
  buildCab(inside, front, 0.75)
}

// ---------------------------------------------------------------- Vande Bharat's nose

/** Bluff at the chin, then the bonnet leaning back a little and the windscreen a lot, to the roof */
const vandeDepth = (z: number, y: number) => {
  const up = Math.max(0, (y - 1.45) / 2.4)
  const down = Math.max(0, (1.45 - y) / 0.5)
  const q = Math.abs(z) / 1.4
  return 0.42 * up + 1.7 * up ** 1.9 + 0.16 * down ** 2 + 0.42 * q * q + 0.34 * q ** 4
}
// the black visor, from under the windscreen up to the roof; the windscreen in it; and the ribbon's inner edge
const VANDE_VISOR = within(mirrored([[0, 2.2], [0.45, 2.205], [0.8, 2.23], [0.9, 2.3], [0.99, 2.6], [1.04, 2.95], [0.99, 3.3], [0.85, 3.52], [0.55, 3.66], [0, 3.72]]), LOW_FACE)
const VANDE_SCREEN = symmetric([[0, 2.27], [0.5, 2.275], [0.76, 2.3], [0.84, 2.42], [0.9, 2.75], [0.93, 3.0], [0.88, 3.12], [0.5, 3.17], [0, 3.18]], 0.4)
const VANDE_RIBBON = within(mirrored([[0, 1.0], [0.72, 1.0], [0.76, 1.3], [0.86, 1.7], [1.02, 2.1], [1.13, 2.5], [1.16, 2.95], [1.1, 3.35], [0.95, 3.62], [0.6, 3.76], [0, 3.8]]), LOW_FACE)
/** The chin's upper edge, below which the later trains are orange */
const VANDE_CHIN = within(mirrored([[0, 1.72], [0.5, 1.71], [1.6, 1.66], [1.6, 5]]), VANDE_RIBBON)

/** `chin`: whether it's closed in (the day trains) or open, with the coupler showing (the sleepers) */
function buildVandeNose(p: Parts, inside: Parts, front: boolean, chin: boolean) {
  const { dir, X, onFace, patch, lamp, blob, wrap, ring, edge } = noseShell(front, vandeDepth, VANDE_NOSE, LOW_RIM)
  const [LO, HI] = [-57, 48] // the ribbon of colour runs up each side of the face between these angles
  const paint = (a: number) => edge(a) + 0.2
  for (const [a, b] of [[LO, HI], [180 - HI, 180 - LO]]) {
    // at the top it runs on back into the band along the edge of the roof
    const [lo, hi] = a === LO ? [a, 34] : [180 - 34, b]
    wrap(p.steel, lo, hi, () => VANDE_NOSE, paint)
    wrap(p.livery, lo, hi, paint)
    wrap(p.livery, a === LO ? hi : a, a === LO ? b : lo)
    ring(p.livery, a, b, LOW_FACE, VANDE_RIBBON, 4)
  }
  wrap(p.skirt, HI, 180 - HI)
  ring(p.skirt, HI, 180 - HI, LOW_FACE, VANDE_RIBBON, 3)
  const under = chin ? p.skirt : p.black
  wrap(under, 180 - LO, 360 + LO)
  ring(under, 180 - LO, 360 + LO, LOW_FACE, VANDE_RIBBON, 3)
  ring(under, 180, 360, VANDE_RIBBON, VANDE_CHIN, 6)
  ring(p.stripe, 180, 360, VANDE_CHIN, VANDE_VISOR, 5)
  ring(p.stripe, 0, 180, VANDE_RIBBON, VANDE_VISOR, 3)
  // the visor and the glass
  const pane = VANDE_SCREEN.map((r) => r - 0.022) as Outline
  ring(p.black, 0, 360, VANDE_VISOR, VANDE_SCREEN, 6, 0.002, 0)
  ring(p.rubber, 0, 360, VANDE_SCREEN, pane, 1, 0.004, -0.004)
  ring(p.glass, 0, 360, pane, POINT, 10, -0.004, -0.004)
  // the shut lines of the coupler's doors in the chin, and of the bonnet
  if (chin) p.rubber.tube(Array.from({ length: 8 }, (_, i) => onFace(0, lerp(1.0, 1.68, i / 7), 0.001).p), 0.005, 5)
  p.rubber.tube(Array.from({ length: 17 }, (_, i) => onFace(lerp(-0.8, 0.8, i / 16), 1.7, 0.001).p), 0.005, 5)
  // over the windscreen: where it's going, the headlight at the very top and a lamp either side
  patch(p.led, 0.86, 3.22, 3.36, 0.02)
  lamp(p, p.lamp, 0, 3.53, 0.1)
  for (const s of SIDES) lamp(p, p.lens, s * 0.64, 3.36, 0.075)
  // the railway's round emblem on the bonnet
  p.emblem.grid(8, 2, (i, j) => {
    const [z, y] = [-dir * (i / 8 - 0.5) * 0.27, lerp(1.86, 2.12, j / 2)]
    return { ...onFace(z, y, 0.008), uv: [0.75 + i / 32, j / 2] }
  }, () => [dir, 0, 0])
  // slanting lamp clusters where the bonnet meets the ribbon
  for (const s of SIDES) {
    const pod: [number, number][] = [[0.78, 1.52], [0.9, 1.62], [1.04, 1.86], [1.13, 2.14], [1.1, 2.24], [0.98, 2.08], [0.86, 1.84], [0.77, 1.62]]
    const outline = new THREE.CatmullRomCurve3(pod.map(([z, y]) => new THREE.Vector3(s * z, y, 0)), true).getPoints(40).slice(0, -1).map((v) => [v.x, v.y] as [number, number])
    blob(p.black, outline, 0.008)
    lamp(p, p.lamp, s * 0.88, 1.71, 0.062)
    lamp(p, p.lamp, s * 0.98, 1.88, 0.055)
    lamp(p, p.lens, s * 1.06, 2.05, 0.036)
  }
  // a pair of long wipers
  for (const s of SIDES) {
    p.rubber.tube([onFace(s * 0.2, 2.24, 0.02).p, onFace(s * 0.26, 2.45, 0.04).p, onFace(s * 0.42, 2.8, 0.03).p], 0.011, 6)
    p.rubber.tube([onFace(s * 0.3, 2.5, 0.022).p, onFace(s * 0.42, 2.78, 0.024).p, onFace(s * 0.52, 3.04, 0.02).p], 0.009, 6)
  }
  // the apron under the chin, down to just over the rails, and the works behind it
  const apron = (m: Mesher, z0: number, z1: number, y0: number, y1: number, lift = 0) =>
    m.grid(20, 5, (i, j) => {
      const z = lerp(z0, z1, i / 20)
      const y = lerp(y0, y1, j / 5)
      return { p: [X(vandeDepth(z, 1.0) + 0.16 + (0.95 - y) * 0.25 - lift), y, z] }
    }, () => [dir, 0.1, 0])
  apron(chin ? p.stripe : p.dark, -1.24, 1.24, 0.34, 0.93)
  if (chin) for (const s of SIDES) apron(p.livery, s * 0.8, s * 1.24, 0.34, 0.93, 0.008)
  apron(p.rubber, -1.24, 1.24, 0.9, 1.0, 0.004)
  p.dark.box(1.5, 0.3, 1.9, X(2.0), 0.85, 0)
  if (!chin) { // the coupler, its hoses and a pair of side buffers' plates
    const rod = (rad: number, len: number) => new THREE.CylinderGeometry(rad, rad, len, 18).rotateZ(Math.PI / 2)
    p.metal.add(rod(0.085, 0.5), X(0.1), 1.1, 0)
    p.metal.box(0.22, 0.34, 0.3, X(-0.16), 1.1, 0).box(0.14, 0.2, 0.1, X(-0.3), 1.1, dir * 0.1)
    for (const s of SIDES) {
      p.rubber.tube([onFace(s * 0.45, 1.3, 0).p, onFace(s * 0.45, 1.15, 0.14).p, onFace(s * 0.38, 0.98, 0.1).p], 0.024, 6)
      p.dark.box(0.1, 0.22, 0.34, X(0.16), 1.32, s * 0.6)
    }
    for (const y of [1.18, 1.42, 1.56]) p.dark.tube(Array.from({ length: 9 }, (_, i) => onFace(lerp(-0.78, 0.78, i / 8), y, 0.03).p), 0.02, 6)
  }
  buildCab(inside, front, 1.3)
}

// ---------------------------------------------------------------- one car

function rng(seed: number) {
  let s = seed * 7919 + 13
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
}

function buildCar(style: Style, nose: Nose, variant: number): CarGeos {
  const cmrl = style === 'cmrl' || style === 'kmrl' // the same Alstom body
  const mono = style === 'mono'
  const blr = style.startsWith('bmrcl')
  const pink = style === 'pune-alstom'
  const driverless = style === 'bmrcl-beml' || pink // (or, like them, with an unbroken black band)
  const bandedRoof = cmrl || style.startsWith('vande') || style === 'mumbai' || style === 'pune' || driverless // the cover over the doors is in the livery too
  const medha = style === 'medha' // Kolkata's: silver below a red band, blue above
  const mumbai = style === 'emu-mumbai'
  const emu = style === 'emu-chennai' || mumbai
  const vande = style.startsWith('vande')
  const saffron = vande && style !== 'vande'
  const NOSE_LEN = mono ? MONO_NOSE : vande ? VANDE_NOSE : 1.25
  const [WIN_LO, WIN_HI] = vande ? [2.16, 3.18] : [2.04, 3.34]
  const DOOR_HALF = vande ? 0.46 : 0.72
  const [STRIPE_LO, STRIPE_HI] = STRIPE[style]
  const p = parts()
  const inside = parts()
  const L = CAR_LEN
  const x0 = nose === 'rear' ? NOSE_LEN : 0
  const x1 = nose === 'front' ? L - NOSE_LEN : L
  const doors = carDoors(nose === 'front' ? 0 : nose === 'rear' ? CARS - 1 : 1)

  // glazed bands between the doors, and what panes stand in each
  interface Band { a: number; b: number; panes: [number, number][] }
  const bands: Band[] = []
  let from = 0.32
  const ends = [...doors.map((d) => [d - DOOR_HALF - 0.05, d + DOOR_HALF + 0.05]), [L - 0.32, 0]]
  ends.forEach(([to, next], i) => {
    const cabEnd = (i === 0 && nose === 'rear') || (i === ends.length - 1 && nose === 'front')
    let a = from
    let b = to
    if (vande) { // a long band between the doors, and a small window by the cab
      if (cabEnd) [a, b] = nose === 'rear' ? [...VANDE_CAB.window] : [L - VANDE_CAB.window[1], L - VANDE_CAB.window[0]]
      else if (b - a < 2) return void (from = next)
      else [a, b] = [a + 0.55, b - 0.55]
    } else {
      if (i === 0 && nose === 'rear') a = NOSE_LEN + 0.03
      if (i === ends.length - 1 && nose === 'front') b = L - NOSE_LEN - 0.03
    }
    const panes: [number, number][] = []
    if (vande) {
      const n = Math.max(1, Math.round((b - a) / 1.75))
      for (let k = 0; k < n; k++) panes.push([lerp(a, b, k / n) + 0.045, lerp(a, b, (k + 1) / n) - 0.045])
    } else if (cabEnd) {
      // the cab's own door, with a tall narrow pane either side of its shut line
      const m = (a + b) / 2
      if (mono) panes.length = 0 // the nose reaches back to the door
      else if (emu) panes.push([m - 0.27, m + 0.27])
      else if (cmrl || driverless) panes.push([m - 0.15, m + 0.15])
      else panes.push([a + 0.09, m - 0.05], [m + 0.05, b - 0.09])
    } else if (mono && a < L / 2 && b > L / 2) {
      panes.push([a + 0.1, L / 2 - 0.42], [L / 2 + 0.42, b - 0.1]) // either side of the joint
    } else if (emu && b - a > 2.6) {
      const m = (a + b) / 2
      panes.push([m - 1.22, m - 0.14], [m + 0.14, m + 1.22])
    } else if (cmrl || emu) {
      const [m, w] = [(a + b) / 2, Math.min(1.06, (b - a) / 2 - 0.42)]
      panes.push([m - w, m + w])
    } else if (b - a > 2.6) {
      const m = [5.9, 11.1, 16.1].find((q) => q > a && q < b) ?? (a + b) / 2
      panes.push([a + 0.1, m - 0.07], [m + 0.07, b - 0.1])
    } else panes.push([a + 0.1, b - 0.1])
    if (b - a > 0.02) bands.push({ a, b, panes })
    from = next
  })

  for (const s of SIDES) {
    // ---- steel skin, leaving out the doors and the glazing ----
    const xs = [...new Set([x0, x1, ...doors.flatMap((d) => [d - DOOR_HALF, d + DOOR_HALF]), ...bands.flatMap((q) => [q.a, q.b])])].filter((x) => x >= x0 && x <= x1).sort((a, b) => a - b)
    const ys = [...new Set([BOTTOM, DOOR_LO, STRIPE_LO, STRIPE_HI, WIN_LO, WIN_HI, DOOR_HI, CANT])].sort((a, b) => a - b)
    for (let i = 0; i + 1 < xs.length; i++) {
      const mx = (xs[i] + xs[i + 1]) / 2
      const door = doors.some((d) => Math.abs(mx - d) < DOOR_HALF)
      const glazed = bands.some((q) => mx > q.a && mx < q.b)
      for (let j = 0; j + 1 < ys.length; j++) {
        const my = (ys[j] + ys[j + 1]) / 2
        if (door && my > DOOR_LO && my < DOOR_HI) continue
        if (glazed && my > WIN_LO && my < WIN_HI) continue
        if (driverless && my > WIN_LO) { // the black band is unbroken, and the coloured one over it
          sidePatch(my < DOOR_HI ? p.black : p.livery, s, xs[i], xs[i + 1], ys[j], ys[j + 1])
          continue
        }
        // (some stripes stop short of the cab)
        const cab = (cmrl || mumbai || driverless) && ((nose === 'rear' && mx < 2.4) || (nose === 'front' && mx > L - 2.4))
        sidePatch(my < STRIPE_LO || my > STRIPE_HI || cab ? (medha && my > STRIPE_HI ? p.livery : p.steel) : cmrl || medha ? p.stripe : p.livery, s, xs[i], xs[i + 1], ys[j], ys[j + 1])
      }
    }
    // ---- glazing: a black band set just inside the skin, the glass a little deeper ----
    for (const { a, b, panes } of bands) {
      const framed = cmrl || emu // separate windows set in the skin, rather than a black band
      if (!framed) reveal(p.rubber, s, a, b, WIN_LO, WIN_HI, 0.014)
      const shape = new THREE.Shape([new THREE.Vector2(a, WIN_LO), new THREE.Vector2(b, WIN_LO), new THREE.Vector2(b, WIN_HI), new THREE.Vector2(a, WIN_HI)])
      const [y0, y1] = vande ? [WIN_LO + 0.07, WIN_HI - 0.07] : [WIN_LO + 0.1, WIN_HI - 0.1]
      panes.forEach(([u0, u1], k) => {
        const r = framed ? 0.1 : 0.07
        shape.holes.push(roundRect(new THREE.Path(), u0, y0, u1, y1, r))
        if (framed) { // a rim round each window, just proud of the skin: rubber, or Chennai's locals' blue
          const rim = roundRect(new THREE.Shape(), u0 - 0.03, y0 - 0.03, u1 + 0.03, y1 + 0.03, r + 0.03)
          rim.holes.push(roundRect(new THREE.Path(), u0 + 0.012, y0 + 0.012, u1 - 0.012, y1 - 0.012, r - 0.012))
          onSide(style === 'emu-chennai' ? p.stripe : p.rubber, rim, s, 0.003)
        }
        if (emu) { // bars across the open windows
          for (let i = 1; i < 8; i++) {
            const y = lerp(y0, y1, i / 8)
            p.metal.box(u1 - u0, 0.016, 0.012, (u0 + u1) / 2, y, s * (halfWidth(y) - 0.012))
          }
          if (u1 - u0 > 0.8) p.metal.box(0.03, y1 - y0, 0.014, (u0 + u1) / 2, (y0 + y1) / 2, s * (halfWidth(2.7) - 0.01))
        }
        reveal(p.rubber, s, u0, u1, y0, y1, 0.02, -0.012)
        // each pane sits a hair off true, so their reflections don't line up
        const tilt = (((k * 7 + Math.round(a * 13) + variant * 5) % 5) - 2) * 0.006
        const lean = (((k * 3 + Math.round(b * 11) + variant) % 5) - 2) * 0.005
        p.glass.grid(
          2,
          3,
          (i, j) => {
            const x = lerp(u0, u1, i / 2)
            const y = lerp(y0, y1, j / 3)
            const n = new THREE.Vector3(...sideNormal(y, s))
            n.x += tilt + (i - 1) * 0.004
            n.y += lean
            n.normalize()
            return { p: [x, y, s * (halfWidth(y) - 0.03)], n: [n.x, n.y, n.z] }
          },
          () => [0, 0, s],
        )
        // the opening light along the top of a saloon window
        if ((blr || style === 'dmrc' || style === 'mumbai' || medha) && u1 - u0 > 0.9) sidePatch(p.black, s, u0, u1, y1 - 0.37, y1 - 0.33, -0.022)
      })
      onSide(framed ? p.steel : p.black, shape, s, framed ? 0 : -0.012)
    }
    // ---- doorways: black reveals ----
    for (const d of doors) reveal(p.rubber, s, d - DOOR_HALF, d + DOOR_HALF, DOOR_LO, DOOR_HI, 0.1)
    // ---- the cover over the door gear, standing proud along the side, and the bottom guide rail ----
    const c0 = nose === 'rear' ? NOSE_LEN + (driverless ? -0.02 : 0.02) : 0.12
    const c1 = nose === 'front' ? L - NOSE_LEN - (driverless ? -0.02 : 0.02) : L - 0.12
    const cover: [number, number][] = cmrl || mono ? [[-0.01, 3.345], [0.066, 3.35], [0.08, 3.365], [0.078, 3.5], [0.085, 3.62], [0.075, 3.7], [0.03, 3.73], [-0.02, 3.735]] : [[-0.01, 3.345], [0.072, 3.35], [0.088, 3.365], [0.088, 3.5], [0.07, 3.545], [0.02, 3.57], [-0.03, 3.59]]
    const nx = 18
    // Bengaluru's stands straight up; Chennai's is the blue band, and follows the roof's edge in
    const coverAt = (y: number) => halfWidth(Math.min(CANT, y)) - (cmrl || mono ? 0.62 * Math.max(0, y - CANT) ** 1.25 : 0)
    const coverSkin = bandedRoof ? p.livery : p.steel
    if (!emu) coverSkin.grid(nx, cover.length - 1, (i, j) => {
      const x = lerp(c0, c1, i / nx)
      return { p: [x, cover[j][1], s * (coverAt(cover[j][1]) + cover[j][0])], uv: [x, cover[j][1]] }
    }, () => [0, 0.2, s])
    if (!emu) for (const [x, f] of [[c0, -1], [c1, 1]] as const)
      coverSkin.grid(1, cover.length - 1, (i, j) => ({ p: [x, cover[j][1], s * (coverAt(cover[j][1]) + (i ? cover[j][0] : -0.03))] }), () => [f, 0, 0])
    if (!emu) for (const d of doors) p.dark.box(vande ? 1.0 : 2.86, 0.035, 0.05, d, DOOR_LO - 0.035, s * (halfWidth(DOOR_LO) + 0.02))
    // ---- panel joints and rivet-fine seams ----
    if (!vande) for (const d of doors) for (const e of [-1, 1]) sidePatch(p.rubber, s, d + e * 1.56 - 0.004, d + e * 1.56 + 0.004, BOTTOM + 0.04, WIN_LO, 0.0012)
    // ---- the cab door's shut lines, handles and grab rails ----
    if (nose !== 'none' && driverless && !pink) {
      // no cab door: the stripe slants down to the bumper
      const X = (e: number) => (nose === 'front' ? L - e : e)
      const far = nose === 'front' ? L - doors[doors.length - 1] - DOOR_HALF : doors[0] - DOOR_HALF
      p.livery.grid(12, 3, (i, j) => {
        const y = lerp((STRIPE_LO + STRIPE_HI) / 2, SWEEP_Y, smooth(i / 12) * 0.5 + (i / 12) * 0.5) + (j / 3 - 0.5) * lerp(STRIPE_HI - STRIPE_LO, 0.17, i / 12)
        return { p: [X(lerp(far, NOSE_LEN + 0.11, i / 12)), y, s * (halfWidth(y) + 0.004)], n: sideNormal(y, s) }
      }, () => [0, 0, s])
    }
    if (nose !== 'none' && !mono && !driverless) {
      const back = vande ? VANDE_CAB.door[0] - 1.42 : 0 // behind the longer nose
      const X = (e: number) => (nose === 'front' ? L - e - back : e + back)
      const lo = Math.min(X(1.42), X(2.18))
      const hi = Math.max(X(1.42), X(2.18))
      if (vande) { // the pane in it
        const box = (d: number) => roundRect(new THREE.Shape(), lo + 0.17 - d, 2.2 - d, hi - 0.17 + d, 3.12 + d, 0.05 + d)
        onSide(p.black, box(0.03), s, 0.006)
        onSide(p.glass, box(0), s, 0.014)
      }
      for (const x of [lo, hi]) sidePatch(p.rubber, s, x - 0.006, x + 0.006, DOOR_LO, cmrl || emu || vande ? DOOR_HI - 0.02 : WIN_LO, 0.0015)
      sidePatch(p.rubber, s, lo, hi, DOOR_LO - 0.006, DOOR_LO + 0.006, 0.0015)
      for (const e of [1.34, 2.27]) {
        const z = s * (halfWidth(2) + 0.055)
        p.chrome.tube([[X(e), 1.3, s * halfWidth(1.3)], [X(e), 1.34, z], [X(e), 1.9, z], [X(e), 2.5, z], [X(e), 2.54, s * halfWidth(2.54)]], 0.014)
      }
      p.chrome.box(0.12, 0.025, 0.03, X(2.05), 1.92, s * (halfWidth(1.92) + 0.02))
    }
    if (nose !== 'none' && style === 'pune') {
      // the slanting bars of colour behind the cab door
      const X = (e: number) => (nose === 'front' ? L - e : e)
      for (const [color, e, w] of [['#e8622a', 2.36, 0.1], ['#d9247e', 2.47, 0.13], ['#f2f2f0', 2.61, 0.03], ['#6b3fa0', 2.65, 0.07]] as const)
        p.decal.tint(color).grid(1, 8, (i, j) => {
          const y = lerp(DOOR_LO, WIN_HI, j / 8)
          return { p: [X(e + i * w - 0.1 * (j / 8)), y, s * (halfWidth(y) + 0.004)], n: sideNormal(y, s) }
        }, () => [0, 0, s])
    }
    if (vande) {
      const X = (e: number) => (nose === 'front' ? L - e : e)
      const ink = (m: Mesher, pts: [number, number][], lift = 0.004, facing?: number) => {
        const v = pts.map(([e, y]) => new THREE.Vector2(X(e), y))
        onSide(m, new THREE.Shape(v), s, lift, facing)
      }
      if (nose !== 'none') {
        // the quarter light, its front edge leaning with the windscreen
        ink(p.black, [[3.06, 2.2], [3.95, 2.2], [3.95, 3.04], [3.86, 3.14], [3.72, 3.14]], 0.006)
        ink(p.glass, [[3.17, 2.26], [3.89, 2.26], [3.89, 3.02], [3.82, 3.08], [3.75, 3.08]], 0.014)
        // the name by the cab, and the lion between the cab's door and the window
        const sign = (e: number, y: number, w: number, h: number, u0: number, u1: number) =>
          p.emblem.grid(6, 6, (i, j) => {
            const yy = y + (j / 6 - 0.5) * h
            return { p: [X(e) + s * (i / 6 - 0.5) * w, yy, s * (halfWidth(yy) + 0.012)], uv: [lerp(u0, u1, i / 6), j / 6], n: sideNormal(yy, s) }
          }, () => [0, 0, s])
        sign(3.55, saffron ? 1.42 : 1.95, 0.92, 0.46, 0, 0.5)
        sign(5.36, 2.55, 0.74, 0.74, 0.5, 0.75)
      }
      if (saffron) {
        /** A slanting band of brown between two edges, bent to the side's curve */
        const wedge = (y0: number, y1: number, a: (y: number) => number, b: (y: number) => number) =>
          p.stripe.grid(2, 8, (i, j) => {
            const y = lerp(y0, y1, j / 8)
            return { p: [lerp(a(y), b(y), i / 2), y, s * (halfWidth(y) + 0.004)], n: sideNormal(y, s) }
          }, () => [0, 0, s])
        // the orange line sweeps up over the name to the lamps, and wedges of brown run across the grey
        if (nose !== 'none') {
          p.stripe.grid(8, 3, (i, j) => {
            const e = lerp(VANDE_NOSE, VANDE_CAB.door[0] - 0.02, i / 8)
            const y = lerp(BOTTOM, 1.93, j / 3)
            return { p: [X(e), y, s * (halfWidth(y) + 0.004)], n: sideNormal(y, s) }
          }, () => [0, 0, s])
          p.livery.grid(12, 3, (i, j) => {
            const t = i / 12
            const y = lerp(1.98, (STRIPE_LO + STRIPE_HI) / 2, smooth(t)) + (j / 3 - 0.5) * lerp(0.2, STRIPE_HI - STRIPE_LO, t)
            return { p: [X(lerp(VANDE_NOSE, VANDE_CAB.door[0], t)), y, s * (halfWidth(y) + 0.008)], n: sideNormal(y, s) }
          }, () => [0, 0, s])
          for (const [y0, y1] of [[BOTTOM, STRIPE_LO], [STRIPE_HI, DOOR_HI]])
            wedge(y0, y1, (y) => X(4.95 + (y - BOTTOM) * 0.12), (y) => X(Math.min(5.78, 5.25 + (y - BOTTOM) * 0.5)))
        }
        for (const [u, f] of [[doors[0] + 0.62, 1], [doors[doors.length - 1] - 0.62, -1]] as const) if (u > 1 && u < L - 1)
          for (const [y0, y1] of [[BOTTOM, STRIPE_LO], [STRIPE_HI, WIN_LO], [WIN_HI, DOOR_HI]])
            wedge(y0, y1, () => u, (y) => u + f * (0.3 + (3.4 - y) * 0.55))
      }
    }
    // ---- small fittings: a lamp over each door, its release and labels, and the jacking points ----
    const mark = (color: string, x: number, y: number, w: number, h: number, lift = 0.004) => sidePatch(p.decal.tint(color), s, x - w / 2, x + w / 2, y - h / 2, y + h / 2, lift)
    for (const d of doors) {
      if (!emu) {
        const z = s * (halfWidth(3.45) + 0.09)
        p.decal.tint('#d9791c').box(0.17, 0.05, 0.03, d, 3.45, z)
        p.dark.box(0.21, 0.085, 0.02, d, 3.45, z - s * 0.004)
      }
      mark('#e3b322', d + 0.95, 1.18, 0.2, 0.035)
      mark('#b9281f', d - 0.93, 1.86, 0.075, 0.11)
      mark('#f0f0ec', d - 0.93, 1.79, 0.075, 0.03)
    }
    if (doors.length > 2) mark('#2459a8', doors[1] - 1.0, 1.86, 0.13, 0.13) // the wheelchair space
    for (const x of [2.6, L - 2.6]) {
      mark('#d8b43a', x, 1.03, 0.09, 0.09)
      if (!mono) mark('#e8e8e2', x + 0.32, 1.05, 0.3, 0.11)
    }
    if (!mono) for (const x of [6.9, L - 6.9]) sidePatch(p.rubber, s, x - 0.4, x + 0.4, 1.0, 1.006, 0.0015), sidePatch(p.rubber, s, x - 0.4, x + 0.4, 1.3, 1.306, 0.0015), sidePatch(p.rubber, s, x - 0.403, x - 0.397, 1.0, 1.306, 0.0015), sidePatch(p.rubber, s, x + 0.397, x + 0.403, 1.0, 1.306, 0.0015) // equipment hatches
    // where it's going, on a display behind the top of a window amidships
    if (!emu) {
      const band = bands.find((q) => q.a > 4 && q.panes.length && q.panes[0][1] - q.panes[0][0] > 0.9)
      if (band) {
        const u = (band.panes[0][0] + band.panes[0][1]) / 2
        p.led.grid(2, 1, (i, j) => {
          const x = u + s * (i / 2 - 0.5) * 0.8
          const y = 3.03 + j * 0.19
          return { p: [x, y, s * (halfWidth(y) - 0.024)], uv: [i / 2, j], n: sideNormal(y, s) }
        }, () => [0, 0, s])
      }
    }
    // ---- the train's number, twice along each side ----
    if (cmrl) {
      // in white on the band at each end, and the metro's emblem on the stripe amidships
      for (const u of [nose === 'rear' ? 2.6 : 1.1, nose === 'front' ? L - 2.6 : L - 1.1])
        p.number.grid(4, 5, (i, j) => {
          const y = 3.4 + j * 0.04
          return { p: [u + s * (i / 4 - 0.5) * 0.8, y, s * (coverAt(y) + 0.09)], uv: [i / 4, j / 5], n: [0, 0.1, s * 0.995] }
        }, () => [0, 0, s])
      if (style === 'cmrl') p.emblem.grid(2, 3, (i, j) => {
        const x = 11.1 + s * (i / 2 - 0.5) * 0.46
        const y = 1.545 + (j / 3) * 0.46
        return { p: [x, y, s * (halfWidth(y) + 0.003)], uv: [i / 2, j / 3], n: sideNormal(y, s) }
      }, () => [0, 0, s])
    } else for (const u of driverless ? [6.9, 15.1] : vande ? [nose === 'front' ? 8.5 : nose === 'rear' ? L - 8.5 : L / 2] : [5.9, 16.1]) {
      const [w, h] = [0.72, 0.18]
      p.number.grid(2, 1, (i, j) => {
        const x = u + s * (i / 2 - 0.5) * w
        const y = (style === 'pune' ? 1.56 : vande ? 1.9 : 1.76) + j * h
        return { p: [x, y, s * (halfWidth(y) + 0.002)], uv: [i / 2, j], n: sideNormal(y, s) }
      }, () => [0, 0, s])
    }
    // the driverless trains have the metro's emblem beside the doors
    if (driverless && !pink) for (const u of [5.9, 11.1, 16.1])
      p.emblem.grid(2, 4, (i, j) => {
        const x = u + s * (i / 2 - 0.5) * 0.34
        const y = 1.6 + j * 0.095
        return { p: [x, y, s * (halfWidth(y) + 0.003)], uv: [i / 2, j / 4], n: sideNormal(y, s) }
      }, () => [0, 0, s])
  }

  if (mono) {
    // ---- skirts either side of the beam, one to each short coach, and the joint between the two ----
    const inset = (y: number) => 1.31 - 0.14 * Math.max(0, (0.35 - y) / 0.75) ** 2
    const TOP_Y = 0.8
    const LOW_Y = -0.38
    // towards the cab they end in a point
    const lead = (y: number) => 1.75 + 0.95 * Math.abs((y - 0.4) / 0.8)
    for (const s of SIDES) {
      for (const [a, b, capA, capB] of [[0.12, L / 2 - 0.36, nose === 'rear', false], [L / 2 + 0.36, L - 0.12, false, nose === 'front']] as const) {
        p.skirt.grid(8, 8, (i, j) => {
          const y = lerp(LOW_Y, TOP_Y, j / 8)
          return { p: [lerp(capA ? lead(y) : a, capB ? L - lead(y) : b, i / 8), y, s * inset(y)] }
        }, () => [0, 0, s])
        const [u, v] = [capA ? 2.75 : a, capB ? L - 2.75 : b]
        p.dark.box(v - u, 1.1, 0.5, (u + v) / 2, 0.2, s * 0.89)
        for (const x of [lerp(u, v, 0.3), lerp(u, v, 0.72)]) p.rubber.grid(1, 4, (i, j) => { const y = lerp(LOW_Y, TOP_Y, j / 4); return { p: [x + i * 0.012, y, s * (inset(y) + 0.002)] } }, () => [0, 0, s])
      }
      for (const u of [5.9, 16.1])
        p.emblem.grid(2, 1, (i, j) => ({ p: [u + s * (i / 2 - 0.5) * 1.3, 0.02 + j * 0.65, s * (inset(0.35) + 0.003)], uv: [i / 2, j] }), () => [0, 0, s])
      p.rubber.box(0.72, 1.3, 0.62, L / 2, 0.3, s * 0.92)
    }
    const [u0, u1] = [nose === 'rear' ? 1.7 : 0.4, nose === 'front' ? L - 1.7 : L - 0.4]
    p.dark.box(u1 - u0, 0.2, 2.44, (u0 + u1) / 2, 0.87, 0)
    // pleats, following the section right round
    const loop = [...PROFILE, ...[...PROFILE].reverse().map((q) => new THREE.Vector3(-q.x, q.y, 0))]
    p.rubber.grid(60, 16, (i, j) => {
      const q = loop[Math.round((i / 60) * (loop.length - 1))]
      const k = 1 + (j % 2 ? 0.028 : 0.008)
      return { p: [L / 2 - 0.36 + j * 0.045, 2.4 + (q.y - 2.4) * k, q.x * k] }
    }, outward)
  }

  // ---- roof ----
  const arc: { p: THREE.Vector3; n: V3 }[] = []
  {
    const half = PROFILE.filter((q) => q.y >= CANT)
    const pick = Array.from({ length: 13 }, (_, i) => half[Math.round((i / 12) * (half.length - 1))])
    pick[0] = new THREE.Vector3(halfWidth(CANT), CANT, 0)
    const all = [...pick, ...pick.slice(0, -1).reverse().map((q) => new THREE.Vector3(-q.x, q.y, 0))]
    all.forEach((q, i) => {
      const a = all[Math.max(0, i - 1)]
      const b = all[Math.min(all.length - 1, i + 1)]
      const n = new THREE.Vector3(b.y - a.y, -(b.x - a.x), 0).normalize()
      arc.push({ p: q, n: i === 0 ? sideNormal(CANT, 1) : i === all.length - 1 ? sideNormal(CANT, -1) : [0, n.y, n.x] })
    })
  }
  const roof = emu ? p.roof : vande ? p.skirt : p.steel
  roof.grid(16, arc.length - 1, (i, j) => {
    const x = lerp(x0, x1, i / 16)
    return { p: [x, arc[j].p.y, arc[j].p.x], n: arc[j].n, uv: [x, 4 + j * 0.13] }
  }, outward)
  // two air-conditioning units under low rounded cowls, joined by a duct, with grilles and fans
  const cowl = (xa: number, xb: number, hw: number, h: number, m: Mesher) => {
    const n = 14
    const k = 16
    m.grid(n, k, (i, j) => {
      const t = i / n
      const x = lerp(xa, xb, t)
      const end = Math.min(1, Math.min(x - xa, xb - x) / 0.5)
      const lift = Math.sqrt(Math.max(0, 1 - (1 - end) ** 2))
      const a = (j / k) * Math.PI
      const c = Math.cos(a)
      const s = Math.sin(a)
      const z = hw * Math.sign(c) * Math.pow(Math.abs(c), 0.55)
      const roofY = TOP - 0.03 - 0.075 * (z / 0.95) ** 2
      return { p: [x, roofY + (h + 0.03) * Math.pow(s, 0.6) * lift, z], uv: [x, z] }
    }, outward)
  }
  // (Chennai's and Delhi's stand closer together, clear of the pantographs)
  const [acs, half] = cmrl || medha || style === 'dmrc' || style === 'mumbai' || vande ? [[8.75, L - 8.75], 2.12] : [[6.1, L - 6.1], 2.5]
  if (mono) for (const c of [5.6, L - 5.6]) cowl(c - 2.1, c + 2.1, 0.8, 0.13, p.roof)
  if (emu) // ventilators all along, but for where the pantographs stand
    for (let c = 2.3; c < L - 2; c += 1.45) if (Math.abs(c - 4.84) > 1.5 && Math.abs(c - (L - 4.84)) > 1.5) cowl(c - 0.36, c + 0.36, 0.3, 0.12, p.roof)
  if (!mono && !emu) for (const c of acs) {
    cowl(c - half, c + half, 1.0, 0.26, p.roof)
    for (const e of [-half / 2, half / 2]) {
      p.rubber.add(new THREE.CylinderGeometry(0.36, 0.38, 0.03, 26), c + e, TOP + 0.262, 0)
      p.dark.add(new THREE.TorusGeometry(0.36, 0.022, 6, 26).rotateX(Math.PI / 2), c + e, TOP + 0.28, 0)
      p.dark.box(0.7, 0.012, 0.04, c + e, TOP + 0.285, 0).box(0.04, 0.012, 0.7, c + e, TOP + 0.285, 0)
    }
    for (const s of SIDES) for (let i = 0; i < 11; i++) p.rubber.box(half * 0.128, 0.075, 0.02, c + (i - 5) * half * 0.16, TOP + 0.075, s * 1.0)
  }
  if (blr) cowl(8.4, L - 8.4, 0.62, 0.13, p.roof)
  if (cmrl) // the fine ribs along the steel roof
    for (let i = -6; i <= 6; i++) {
      const z = i * 0.15
      p.steel.box(x1 - x0 - 0.7, 0.02, 0.03, (x0 + x1) / 2, roofAt(Math.abs(z)) + 0.004, z)
    }
  if (!cmrl && !mono) for (const s of SIDES) p.roof.box(x1 - x0 - 0.8, 0.025, 0.05, (x0 + x1) / 2, 3.79, s * 1.03) // gutters

  // ---- on the roof: radio aerials and a horn behind the cab, and cable ducts along the edges ----
  if (nose !== 'none') {
    const X = (e: number) => (nose === 'front' ? L - e : e)
    const at = mono ? 3.1 : vande ? 3.5 : 2.1
    for (const [e, z] of [[at, 0.42], [at + 0.7, -0.42]]) {
      const y = roofAt(Math.abs(z))
      p.dark.box(0.26, 0.03, 0.12, X(e), y + 0.01, z)
      const fin = new THREE.Shape([[-0.1, 0], [0.1, 0], [0.03, 0.2], [-0.05, 0.2]].map(([a, b]) => new THREE.Vector2(nose === 'front' ? -a : a, b)))
      p.dark.add(new THREE.ExtrudeGeometry(fin, { depth: 0.025, bevelEnabled: false }), X(e), y + 0.02, z - 0.012)
    }
    for (const z of [-0.1, 0.06]) p.metal.add(new THREE.CylinderGeometry(0.055, 0.02, 0.3, 12).rotateZ(nose === 'front' ? -Math.PI / 2 : Math.PI / 2), X(at + 0.15 + z), roofAt(0) + 0.07, z)
  }
  if (!cmrl && !mono && !emu) for (const s of SIDES) p.dark.tube([[x0 + 0.5, roofAt(0.86) + 0.03, s * 0.86], [L / 2, roofAt(0.86) + 0.03, s * 0.86], [x1 - 0.5, roofAt(0.86) + 0.03, s * 0.86]], 0.022, 5)

  // ---- the ends that face the next car, and the floor ----
  const endCap = (x: number, f: 1 | -1) => {
    ;(emu ? p.dark : p.steel).grid(PROFILE.length > 0 ? 24 : 1, 1, (i, j) => {
      const q = PROFILE[Math.round((i / 24) * (PROFILE.length - 1))]
      return { p: [x, q.y, q.x * (j ? 1 : -1)] }
    }, () => [f, 0, 0])
  }
  if (nose !== 'rear') endCap(0, -1)
  if (nose !== 'front') endCap(L, 1)
  p.dark.grid(10, 1, (i, j) => ({ p: [lerp(x0, x1, i / 10), BOTTOM, (j ? 1 : -1) * halfWidth(BOTTOM)] }), () => [0, -1, 0])

  // ---- underframe ----
  if (!mono) p.dark.box(L - 3.2, 0.2, 2.2, L / 2, 0.86, 0)
  if (!mono) for (const b of [3.8, L - 3.8]) {
    for (const s of SIDES) {
      // bogie side frame: dropped in the middle, raised over the axle boxes
      const f = new THREE.Shape()
      f.moveTo(-1.45, 0.62)
      f.lineTo(-1.45, 0.76)
      f.lineTo(-0.55, 0.78)
      f.quadraticCurveTo(-0.35, 0.6, 0, 0.6)
      f.quadraticCurveTo(0.35, 0.6, 0.55, 0.78)
      f.lineTo(1.45, 0.76)
      f.lineTo(1.45, 0.62)
      f.lineTo(0.62, 0.58)
      f.quadraticCurveTo(0.4, 0.36, 0, 0.36)
      f.quadraticCurveTo(-0.4, 0.36, -0.62, 0.58)
      f.closePath()
      p.dark.add(new THREE.ExtrudeGeometry(f, { depth: 0.14, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1, curveSegments: 5 }), b, 0, s * 1.02 - 0.07)
      p.rubber.add(new THREE.CylinderGeometry(0.21, 0.23, 0.26, 16), b, 0.74, s * 0.98) // air spring
      p.metal.add(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 8).rotateZ(0.5), b + 0.5, 0.72, s * 1.12) // damper
      for (const w of [-1.05, 1.05]) {
        p.dark.box(0.3, 0.26, 0.2, b + w, 0.45, s * 1.02) // axle box
        p.metal.add(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 14).rotateX(Math.PI / 2), b + w, 0.45, s * 1.135)
        p.rubber.add(new THREE.CylinderGeometry(0.07, 0.07, 0.14, 10), b + w, 0.64, s * 1.02)
        // wheel: tyre, flange and a dished web
        p.metal.add(new THREE.CylinderGeometry(0.43, 0.43, 0.13, 32).rotateX(Math.PI / 2), b + w, 0.43, s * 0.78)
        p.metal.add(new THREE.CylinderGeometry(0.46, 0.46, 0.03, 32).rotateX(Math.PI / 2), b + w, 0.46, s * 0.7)
        p.dark.add(new THREE.CylinderGeometry(0.34, 0.34, 0.012, 24).rotateX(Math.PI / 2), b + w, 0.43, s * 0.85)
      }
      if (!blr && !pink) continue // the others' power comes from overhead
      p.dark.box(0.5, 0.06, 0.16, b, 0.42, s * 1.18) // the arm of the third-rail shoe
      p.metal.box(0.26, 0.03, 0.1, b, 0.45, s * 1.31)
    }
    for (const w of [-1.05, 1.05]) p.metal.add(new THREE.CylinderGeometry(0.08, 0.08, 1.5, 10).rotateX(Math.PI / 2), b + w, 0.43, 0)
    p.dark.box(0.5, 0.3, 1.9, b, 0.62, 0)
  }
  // equipment cases slung between the bogies, no two cars quite alike
  const rnd = rng(variant + 3)
  if (!mono) for (const s of SIDES) {
    let x = 6.1
    while (x < L - 6.6) {
      const w = Math.min(0.7 + rnd() * 1.5, L - 5.9 - x)
      const h = 0.34 + rnd() * 0.24
      p.dark.box(w, h, 0.95, x + w / 2, 0.8 - h / 2 + 0.06, s * 0.76)
      for (let i = 1; i < w / 0.35; i++) p.rubber.box(0.02, h - 0.1, 0.01, x + i * 0.35, 0.8 - h / 2 + 0.06, s * 1.24)
      x += w + 0.1 + rnd() * 0.25
    }
    p.rubber.tube([[5.6, 0.72, s * 1.2], [L / 2, 0.75, s * 1.2], [L - 5.6, 0.72, s * 1.2]], 0.025, 6)
  }

  // ---- the saloon, as seen through the windows ----
  const cabLen = mono ? 2.42 : vande ? 5.0 : 2.25
  const i0 = nose === 'rear' ? cabLen : 0.12
  const i1 = nose === 'front' ? L - cabLen : L - 0.12
  const [FLOOR, CEIL, HW] = [1.12, 3.62, 1.27]
  const up = (y: number, f: number, m: Mesher, z0 = -HW, z1 = HW) => m.grid(10, 1, (i, j) => ({ p: [lerp(i0, i1, i / 10), y, lerp(z0, z1, j)] }), () => [0, f, 0])
  up(FLOOR, 1, inside.dark)
  up(CEIL, -1, inside.inside)
  for (const z of [-0.75, 0.75]) up(CEIL - 0.02, -1, inside.glow, z - 0.11, z + 0.11)
  for (const x of nose === 'front' ? [i0] : nose === 'rear' ? [i1] : [i0, i1]) inside.inside.grid(1, 1, (i, j) => ({ p: [x, lerp(FLOOR, CEIL, j), lerp(-HW, HW, i)] }), () => [L / 2 - x, 0, 0])
  if (nose !== 'none') { // the cab's back wall
    const x = nose === 'front' ? i1 : i0
    inside.inside.grid(1, 1, (i, j) => ({ p: [x, lerp(FLOOR, CEIL, j), lerp(-HW, HW, i)] }), () => [nose === 'front' ? -1 : 1, 0, 0])
  }
  /** Someone's chest, arms, neck, head and hair, in colours of their own; `y` is the middle of the chest */
  const rider = (x: number, z: number, y: number, h: number) => {
    const pick = (a: string[]) => a[Math.floor(rnd() * a.length)]
    const tall = 0.94 + rnd() * 0.12
    const c = inside.decal.tint(pick(['#c9d3da', '#8c3b3b', '#2f5b8a', '#d0a63f', '#4f7a58', '#6d5a86', '#e6e1d6', '#30353c', '#b35a7a', '#3b7f86']))
    c.add(new THREE.CapsuleGeometry(0.15, h, 2, 7).scale(1.15, tall, 0.82), x, y, z)
    for (const e of [-0.2, 0.2]) c.add(new THREE.CylinderGeometry(0.05, 0.045, 0.44, 5), x + e, y - 0.02, z)
    const top = y + (h / 2 + 0.15) * tall
    c.tint(pick(['#6d452e', '#8a5a3c', '#54341f', '#a06f4c'])).add(new THREE.CylinderGeometry(0.05, 0.055, 0.12, 5, 1, true), x, top + 0.02, z).add(new THREE.SphereGeometry(0.1, 8, 6).scale(0.92, 1.18, 1), x, top + 0.16, z)
    c.tint(pick(['#15110f', '#15110f', '#1d1613', '#5d5a57'])).add(new THREE.SphereGeometry(0.108, 8, 4, 0, Math.PI * 2, 0, 1.7).scale(0.98, 1.15, 1.04), x, top + 0.18, z)
  }
  for (const s of SIDES) {
    const wall = (xa: number, xb: number, ya: number, yb: number) => {
      const [a, b] = [Math.max(i0, xa), Math.min(i1, xb)]
      if (b - a > 0.02) inside.inside.grid(Math.ceil((b - a) / 1.5), 1, (i, j) => ({ p: [lerp(a, b, i / Math.ceil((b - a) / 1.5)), lerp(ya, yb, j), s * HW] }), () => [0, 0, -s])
    }
    wall(i0, i1, WIN_HI - 0.06, CEIL)
    for (const { a, b, panes } of bands) {
      wall(a, b, FLOOR, WIN_LO + 0.08)
      let e = a
      for (const [u0, u1] of panes) {
        wall(e, u0, WIN_LO, WIN_HI)
        e = u1
      }
      wall(e, b, WIN_LO, WIN_HI)
      if (vande) { // rows of reclining seats, two either side of the aisle (or the lower berths of the sleeper)
        for (let x = Math.max(a, i0) + 0.5; x < Math.min(b, i1) - 0.4; x += 0.96) {
          for (const z of [0.5, 1.0]) {
            inside.seats.box(0.46, 0.12, 0.45, x, FLOOR + 0.42, s * z)
            inside.seats.box(0.12, 0.78, 0.44, x - 0.26, FLOOR + 0.84, s * z)
            if (rnd() < 0.55) rider(x - 0.04, s * z, FLOOR + 0.84, 0.34)
          }
        }
        continue
      }
      // a bench along the wall, with people on it
      const [ba, bb] = [Math.max(i0 + 0.1, a + 0.15), Math.min(i1 - 0.1, b - 0.15)]
      if (bb - ba < 0.9) continue
      inside.seats.box(bb - ba, 0.07, 0.44, (ba + bb) / 2, FLOOR + 0.45, s * 1.02)
      inside.seats.box(bb - ba, 0.45, 0.05, (ba + bb) / 2, FLOOR + 0.72, s * 1.22)
      for (let x = ba + 0.3; x < bb - 0.2; x += 0.52) {
        if (rnd() < 0.5) continue
        rider(x, s * 1.0, FLOOR + 0.82, 0.34)
        inside.people.box(0.32, 0.14, 0.42, x, FLOOR + 0.55, s * 0.82)
      }
    }
    inside.metal.tube([[i0 + 0.2, 3.2, s * 0.7], [(i0 + i1) / 2, 3.2, s * 0.7], [i1 - 0.2, 3.2, s * 0.7]], 0.018, 6)
    if (!vande) for (const d of doors) for (const e of [-0.85, 0.85]) inside.metal.add(new THREE.CylinderGeometry(0.019, 0.019, CEIL - FLOOR, 6), d + e, (FLOOR + CEIL) / 2, s * 0.72)
  }
  for (let i = 0; i < (vande ? 1 : 5); i++) {
    const x = lerp(i0 + 1, i1 - 1, rnd())
    const z = (rnd() - 0.5) * 1.1
    rider(x, z, FLOOR + 1.14, 0.38)
    for (const e of [-0.085, 0.085]) inside.people.add(new THREE.CylinderGeometry(0.085, 0.06, 0.84, 6), x + e, FLOOR + 0.42, z)
  }

  if (nose !== 'none') {
    if (vande) buildVandeNose(p, inside, nose === 'front', style !== 'vande-sleeper')
    else if (emu) buildEmuNose(p, inside, nose === 'front', mumbai)
    else (mono ? buildMonoNose : cmrl ? buildCmrlNose : pink ? buildAlstomNose : driverless ? buildBemlNose : style === 'bmrcl-titagarh' ? buildTitagarhNose : style === 'pune' ? buildPuneNose : buildNose)(style === 'kmrl' ? { ...p, emblem: new Mesher() } : p, inside, nose === 'front')
  }

  // ---- door leaves: slabs hung just outside the skin. The far side's never open, so they join the body ----
  const leaves: [Parts, Parts] = [parts(), parts()]
  const leaf = (q: Parts, s: number, a: number, b: number, seal: number) => {
    const OUT = emu ? -0.04 : 0.05 // (the locals' slide inside the wall)
    const IN = emu ? -0.08 : 0.01
    const [y0, y1] = [DOOR_LO - 0.01, DOOR_HI - 0.005]
    const [w0, w1, h0, h1] = [a + (vande ? 0.27 : 0.13), b - (vande ? 0.27 : 0.13), WIN_LO + (cmrl || emu || mono || driverless ? 0.06 : -0.1), WIN_HI - 0.13]
    const face = (m: Mesher, ya: number, yb: number, facing: number) => {
      const shape = new THREE.Shape([new THREE.Vector2(a, ya), new THREE.Vector2(b, ya), new THREE.Vector2(b, yb), new THREE.Vector2(a, yb)])
      if (yb > h0 && ya < h0) shape.holes.push(roundRect(new THREE.Path(), w0, h0, w1, h1, 0.09))
      onSide(m, shape, s, facing === s ? OUT : IN + 0.002, facing)
    }
    // outside: steel, the stripe, steel with the window in it. Inside: one plain panel
    if (vande) face(q.livery, y0, y1, s)
    else if (mono) {
      sidePatch(q.steel, s, a, b, y0, WIN_LO, OUT)
      face(q.black, WIN_LO, WIN_HI, s)
      sidePatch(q.steel, s, a, b, WIN_HI, y1, OUT)
    } else if (driverless) { // the black band runs across the doors
      sidePatch(q.steel, s, a, b, y0, STRIPE_LO, OUT)
      if (!pink) sidePatch(q.livery, s, a, b, STRIPE_LO, STRIPE_HI, OUT)
      sidePatch(q.steel, s, a, b, STRIPE_HI, WIN_LO, OUT)
      face(q.black, WIN_LO, y1, s)
    } else {
      if (STRIPE_LO > y0) sidePatch(q.steel, s, a, b, y0, STRIPE_LO, OUT)
      sidePatch(cmrl || medha ? q.stripe : q.livery, s, a, b, Math.max(y0, STRIPE_LO), STRIPE_HI, OUT)
      face(q.steel, STRIPE_HI, y1, s)
    }
    face(q.inside, y0, y1, -s)
    // its edges
    const cy = (y0 + y1) / 2
    for (const [xa, ya, xb, yb] of [[a, y0, a, y1], [b, y0, b, y1], [a, y0, b, y0], [a, y1, b, y1]] as const)
      (driverless || (Math.abs(xa - seal) < 1e-6 && xa === xb) ? q.rubber : q.steel).grid(6, 1, (i, j) => {
        const y = lerp(ya, yb, i / 6)
        return { p: [lerp(xa, xb, i / 6), y, s * (halfWidth(y) + (j ? OUT : IN))] }
      }, (v) => [v[0] - (a + b) / 2, (v[1] - cy) * 0.3, 0])
    // the window: a black rim, then the glass
    const rim = roundRect(new THREE.Shape(), w0 - 0.022, h0 - 0.022, w1 + 0.022, h1 + 0.022, 0.105)
    rim.holes.push(roundRect(new THREE.Path(), w0 + 0.012, h0 + 0.012, w1 - 0.012, h1 - 0.012, 0.08))
    onSide(pink ? q.stripe : q.black, rim, s, OUT + 0.002) // (the Pink Line's in Pune have bright blue ones)
    const pane = roundRect(new THREE.Shape(), w0, h0, w1, h1, 0.09)
    onSide(q.glass, pane, s, OUT - 0.014)
    // rubber where the leaves meet
    const e = seal === a ? 1 : -1
    sidePatch(q.rubber, s, Math.min(seal, seal + e * 0.022), Math.max(seal, seal + e * 0.022), y0, y1, OUT + 0.0015)
  }
  for (const d of doors) {
    if (vande) { // one broad leaf
      leaf(leaves[0], -1, d - DOOR_HALF, d + DOOR_HALF, d + DOOR_HALF)
      leaf(p, 1, d - DOOR_HALF, d + DOOR_HALF, d + DOOR_HALF)
      continue
    }
    leaf(leaves[0], -1, d - DOOR_HALF, d, d)
    leaf(leaves[1], -1, d, d + DOOR_HALF, d)
    leaf(p, 1, d - DOOR_HALF, d, d)
    leaf(p, 1, d, d + DOOR_HALF, d)
  }
  return { body: finish(p), inside: finish(inside), leaves: [finish(leaves[0]), finish(leaves[1])] }
}

// ---------------------------------------------------------------- materials

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb: boolean) {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  draw(cv.getContext('2d')!)
  const t = new THREE.CanvasTexture(cv)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Brushed steel: fine streaks along the car that vary how sharply it reflects */
function brushedTex() {
  const rnd = rng(11)
  const t = canvasTexture(512, 512, (c) => {
    c.fillStyle = 'rgb(255,190,255)'
    c.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 2600; i++) {
      const g = Math.round(150 + rnd() * 90)
      c.fillStyle = `rgba(255,${g},255,${0.1 + rnd() * 0.25})`
      const [x, y, w] = [rnd() * 512, rnd() * 512, 60 + rnd() * 300]
      c.fillRect(x, y, w, 1)
      c.fillRect(x - 512, y, w, 1)
    }
  }, false)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(0.5, 1)
  return t
}

/** The slight waviness of thin welded steel sheet, that makes reflections in it swim */
function wavyTex() {
  const N = 128
  const rnd = rng(5)
  const waves = Array.from({ length: 14 }, () => ({ u: Math.round((rnd() - 0.5) * 6), v: Math.round((rnd() - 0.5) * 10), p: rnd() * 6.28, a: 0.4 + rnd() }))
  const h = (x: number, y: number) => waves.reduce((s, w) => s + (w.a * Math.sin(((w.u * x + w.v * y) / N) * Math.PI * 2 + w.p)) / (1 + Math.hypot(w.u, w.v)), 0)
  const data = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = h(x + 1, y) - h(x - 1, y)
      const dy = h(x, y + 1) - h(x, y - 1)
      const v = new THREE.Vector3(-dx * 1.2, -dy * 1.2, 1).normalize()
      data.set([v.x * 127 + 128, v.y * 127 + 128, v.z * 127 + 128, 255], (y * N + x) * 4)
    }
  const t = new THREE.DataTexture(data, N, N)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.repeat.set(0.42, 0.55)
  t.needsUpdate = true
  return t
}

// ---------------------------------------------------------------- trains

export interface MetroCar {
  car: THREE.Group
  /** What to hide while the camera is inside this car: the simple interior, and trim that would show from behind */
  hide: THREE.Object3D[]
  /** Small parts and the inside, not worth drawing from far away */
  fine: THREE.Object3D[]
  /** The platform side's sliding door leaves: towards the rear, towards the front */
  leaves: [THREE.Group, THREE.Group]
}

/** Builds the trains of one city; the shapes and shared materials are made once and used by all of them */
export class MetroFactory {
  /** Every car built, for the view to pick which to draw */
  readonly cars: MetroCar[] = []
  private shapes = new Map<string, CarGeos>()
  private liveries = new Map<string, THREE.MeshPhysicalMaterial>()
  private style: Style
  private emblem: THREE.MeshStandardMaterial | null = null
  private bellows: THREE.BufferGeometry | null = null
  private M: Record<Exclude<PartName, 'livery' | 'stripe' | 'skirt' | 'emblem' | 'lamp' | 'led' | 'plate' | 'number'>, THREE.MeshStandardMaterial>

  /** `env` is what the glass mirrors, and (faintly) what lights the insides */
  constructor(env: THREE.Texture, style: Style) {
    this.style = style
    const brushed = brushedTex()
    const wavy = wavyTex()
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o)
    this.M = {
      steel: std({ color: '#c6c9cd', metalness: 0.88, roughness: 0.4, envMap: env, roughnessMap: brushed, normalMap: wavy, normalScale: new THREE.Vector2(0.13, 0.13) }),
      black: std({ color: '#08090b', roughness: 0.1, metalness: 0, envMap: env }),
      // seams and seals lie almost flush, so they are drawn as if a little nearer
      rubber: std({ color: '#0c0d0f', roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
      // coated tinted glass: dark to look into, bright with whatever it faces
      glass: new THREE.MeshPhysicalMaterial({ color: '#070b0d', roughness: 0.02, ior: 2.33, transparent: true, opacity: 0.86, depthWrite: false, envMap: env, envMapIntensity: 1 }),
      dark: std({ color: '#25272a', roughness: 0.72, metalness: 0.25 }),
      bumper: std({ color: '#42474e', roughness: 0.5, metalness: 0.2, envMap: env }),
      metal: std({ color: '#85878a', metalness: 0.85, roughness: 0.42 }),
      chrome: std({ color: '#dfe2e6', metalness: 1, roughness: 0.16, envMap: env }),
      roof: std({ color: '#a9acb0', metalness: 0.55, roughness: 0.5, envMap: env }),
      lens: std({ color: '#aeb4b8', metalness: 0.75, roughness: 0.1 }),
      inside: std({ color: '#cfcec8', roughness: 0.6, emissive: '#d8dcd6', emissiveIntensity: 0.13, envMap: env }),
      seats: std({ color: '#a3a9ae', metalness: 0.5, roughness: 0.4, emissive: '#6a7076', emissiveIntensity: 0.12, envMap: env }),
      people: std({ color: '#3d3340', roughness: 0.9, envMap: env }),
      glow: std({ color: '#ffffff', emissive: '#fff4e0', emissiveIntensity: 1.5 }),
      decal: std({ color: '#ffffff', vertexColors: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }),
    }
    for (const m of [this.M.steel, this.M.bumper, this.M.roof]) weather(m, 'body')
    for (const m of [this.M.dark, this.M.metal]) weather(m, 'under')
    // the skin is one-sided: without this the sun would shine in through it
    for (const m of [this.M.steel, this.M.black, this.M.bumper]) m.shadowSide = THREE.DoubleSide
  }

  /** Daylight outside, 0 … 1: how bright the reflections in the glass and the insides are */
  setDaylight(k: number) {
    this.M.glass.envMapIntensity = 1.15 * k * k // underground there is no sky to mirror
    for (const m of [this.M.steel, this.M.black, this.M.chrome, this.M.roof, this.M.bumper]) m.envMapIntensity = 0.82 * k
    for (const m of [this.M.inside, this.M.seats, this.M.people]) m.envMapIntensity = 0.12 * k
  }

  /** Plain, slightly weathered paint, as on the locals */
  private paint(color: string) {
    const key = 'paint' + color
    let m = this.liveries.get(key)
    if (!m) this.liveries.set(key, (m = weather(new THREE.MeshPhysicalMaterial({ color, roughness: 0.52, clearcoat: 0.25, clearcoatRoughness: 0.4, shadowSide: THREE.DoubleSide }), 'body')))
    return m
  }

  /** What each part that differs from train to train is painted, and the ink of its lettering */
  private look(color: string) {
    const steel = this.M.steel
    switch (this.style) {
      case 'emu-chennai':
        return { steel: this.paint('#ead9a6'), livery: this.paint(color), stripe: this.paint('#2f6fc4'), skirt: this.paint('#f1f0ea'), led: '#ff3020', cab: '#b3261e', side: '#efe6c8' }
      case 'emu-mumbai':
        return { steel: this.paint('#dcdbe0'), livery: this.paint(color), stripe: this.paint('#f2b705'), skirt: steel, led: '#ffb52a', cab: '#1d1d20', side: '#efeef4' }
      case 'mono': {
        const l = this.livery(color)
        const pale = color === '#62b8dc' // Mumbai's blue trains have white skirts
        return { steel: l, livery: l, stripe: l, skirt: pale ? this.paint('#eceff1') : l, led: '#ff9420', cab: '#e9ecef', side: '#f4f6f8' }
      }
      case 'kmrl':
        return { steel, livery: this.livery(color), stripe: this.livery('#3cc4b4'), skirt: steel, led: '#ff9420', cab: '#e9ecef', side: '#e9ecef' }
      case 'cmrl':
        return { steel, livery: this.livery(color), stripe: this.livery('#2a8df0'), skirt: steel, led: '#ff9420', cab: '#e9ecef', side: '#e9ecef' }
      case 'medha':
        return { steel, livery: this.livery(color), stripe: this.paint('#c8202a'), skirt: steel, led: '#ff9420', cab: '#e9ecef', side: '#23262b' }
      case 'bmrcl-beml':
        return { steel: this.livery('#e9e8e6'), livery: this.livery(color), stripe: steel, skirt: steel, led: '#ff9420', cab: '#e23bb0', side: '#5a5d62' }
      case 'pune-alstom':
        return { steel: this.livery(color), livery: this.livery(color), stripe: this.livery('#2aa9e0'), skirt: steel, led: '#ff9420', cab: '#e9ecef', side: '#f6e6ef' }
      case 'vande': {
        const white = this.gloss('#eef0f3')
        return { steel: white, livery: this.gloss(color), stripe: white, skirt: white, led: '#ff9420', cab: '#e9ecef', side: '#1d2a52' }
      }
      case 'vande-saffron':
      case 'vande-sleeper': {
        const orange = this.gloss(color)
        return { steel: this.gloss('#34353a'), livery: orange, stripe: this.gloss('#857a6c'), skirt: orange, led: '#ff9420', cab: '#e9ecef', side: '#e9e6e0' }
      }
      default: // Bengaluru's, Delhi's, Mumbai's and Pune's
        return { steel, livery: this.livery(color), stripe: steel, skirt: steel, led: '#ff9420', cab: '#e9ecef', side: '#23262b' }
    }
  }

  /** Smooth glossy paint, exactly this colour */
  private gloss(color: string) {
    const key = 'gloss' + color
    let m = this.liveries.get(key)
    if (!m) this.liveries.set(key, (m = weather(new THREE.MeshPhysicalMaterial({ color, roughness: 0.36, clearcoat: 0.8, clearcoatRoughness: 0.08, shadowSide: THREE.DoubleSide }), 'body')))
    return m
  }

  private livery(color: string) {
    let m = this.liveries.get(color)
    if (!m) {
      // paint is deeper than the line's colour on screen; yellow would turn to orange if darkened
      const c = new THREE.Color(color)
      const { h } = c.getHSL({ h: 0, s: 0, l: 0 })
      if (color === '#e9e8e6') c.set(color) // white
      else if (this.style === 'bmrcl-titagarh') c.set('#f3cf0a') // a clean lemon yellow
      else if (this.style === 'bmrcl-beml') c.offsetHSL(0, 0.04, -0.04)
      else if (this.style.startsWith('pune')) c.offsetHSL(0, 0.05, -0.05)
      else if (this.style === 'mono') c.offsetHSL(0, 0.08, -0.07)
      else if (this.style === 'cmrl' || this.style === 'kmrl') c.offsetHSL(0, 0.1, -0.05)
      else if (h > 0.09 && h < 0.2) c.offsetHSL(0.028, 0.1, 0.08)
      else c.offsetHSL(-0.012, 0.06, -0.13)
      m = weather(new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.06, shadowSide: THREE.DoubleSide }), 'body')
      this.liveries.set(color, m)
    }
    return m
  }

  /** The LED destination display: glowing dots on black */
  private ledDisplay(dest: string, ink: string) {
    let text = dest
    const [W, H] = [768, 180]
    const draw = (c: CanvasRenderingContext2D) => {
      c.fillStyle = '#000'
      c.fillRect(0, 0, W, H)
      c.fillStyle = ink
      c.font = `700 104px ${CITY.font}`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(text, W / 2, H / 2 + 6, W - 40)
      c.fillStyle = 'rgba(0,0,0,.55)'
      for (let x = 0; x < W; x += 6) c.fillRect(x, 0, 2, H)
      for (let y = 0; y < H; y += 6) c.fillRect(0, y, W, 2)
    }
    const tex = canvasTexture(W, H, draw, true)
    const mat = new THREE.MeshStandardMaterial({ color: '#040404', roughness: 0.2, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 1.7 })
    const set = (t: string) => {
      if (t === text) return
      text = t
      draw((tex.image as HTMLCanvasElement).getContext('2d')!)
      tex.needsUpdate = true
    }
    return { mat, set }
  }

  /** The train's number: light on the cab's black mask beside the metro's emblem, dark on the steel sides */
  private numberPlates(num: string, color: string, cab: string, ink: string) {
    const bmrcl = this.style === 'bmrcl'
    if (this.style === 'bmrcl-beml') {
      const side = this.lettering(512, 128, (c) => {
        c.fillStyle = ink
        c.font = '800 104px system-ui, sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(num, 256, 68, 500)
      })
      return { cab: this.nammaSign(cab), side }
    }
    const front = this.style === 'mono' ? CITY.brand.toUpperCase() : num
    const mat = (light: boolean) =>
      new THREE.MeshStandardMaterial({
        map: canvasTexture(512, 128, (c) => {
          c.clearRect(0, 0, 512, 128)
          c.fillStyle = light ? cab : ink
          c.font = `800 ${light && bmrcl ? 62 : light && this.style === 'mono' ? 58 : light && this.style !== 'cmrl' && this.style !== 'kmrl' ? 100 : light ? 62 : 104}px system-ui, sans-serif`
          c.textAlign = 'center'
          c.textBaseline = 'middle'
          c.fillText(light ? front : num, light && bmrcl ? 190 : 256, 68, 500)
          if (!light || !bmrcl) return
          c.strokeStyle = color
          c.lineWidth = 7
          for (const a of [0.7, -0.7]) {
            c.beginPath()
            c.ellipse(390, 64, 44, 17, a, 0, Math.PI * 2)
            c.stroke()
          }
        }, true),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -8,
        roughness: 0.5,
      })
    return { cab: mat(true), side: mat(false) }
  }

  private lettering(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
    return new THREE.MeshStandardMaterial({ map: canvasTexture(w, h, draw, true), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, roughness: 0.5 })
  }

  /** Vande Bharat's marks, side by side: the name in its swoosh, the lion of cogs, and the Indian Railways' roundel */
  private vandeSign() {
    const key = this.style === 'vande' ? 'vande' : 'vande-light'
    let m = this.signs.get(key)
    if (!m) {
      const ink = key === 'vande' ? '#1b2c6b' : '#f4f1ea'
      m = this.lettering(2048, 512, (c) => {
        // [0, 1024]: the name
        c.fillStyle = c.strokeStyle = ink
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.font = `italic 800 178px ${CITY.font}`
        c.fillText('वंदे भारत', 540, 236, 700)
        c.font = 'italic 700 74px system-ui, sans-serif'
        c.letterSpacing = '14px'
        c.fillText('EXPRESS', 470, 392)
        c.letterSpacing = '0px'
        for (const [i, h] of ['#ff8a1f', '#ffffff', '#1f8a3b'].entries()) c.fillStyle = h, c.fillRect(690, 372 + i * 14, 190, 13)
        c.lineWidth = 17
        c.beginPath()
        c.ellipse(520, 256, 470, 212, 0, Math.PI * 0.86, Math.PI * 1.62)
        c.stroke()
        // [1024, 1536]: the lion, striding, on a white disc
        const cx = 1280
        c.fillStyle = '#f5f5f2'
        c.beginPath()
        for (let i = 0; i < 12; i++) c.arc(cx + Math.cos((i / 12) * 6.283) * 186, 256 + Math.sin((i / 12) * 6.283) * 186, 62, 0, 7)
        c.fill()
        c.beginPath()
        c.arc(cx, 256, 214, 0, 7)
        c.fill()
        c.fillStyle = c.strokeStyle = '#15161a'
        const blob = (x: number, y: number, rx: number, ry: number, a = 0) => (c.beginPath(), c.ellipse(cx + x, y, rx, ry, a, 0, 7), c.fill())
        blob(20, 236, 128, 50, -0.06)
        for (let i = 0; i < 11; i++) blob(-88 + Math.cos(i * 0.571) * 52, 206 + Math.sin(i * 0.571) * 58, 24, 24) // mane
        blob(-88, 206, 60, 64)
        blob(-152, 200, 30, 22, 0.25) // muzzle
        blob(-150, 218, 20, 11, 0.1)
        blob(-104, 134, 12, 14)
        c.lineCap = 'round'
        c.lineJoin = 'round'
        const leg = (w: number, ...q: number[]) => {
          c.lineWidth = w
          c.beginPath()
          for (let i = 0; i < q.length; i += 2) c.lineTo(cx + q[i], q[i + 1])
          c.stroke()
        }
        leg(34, -70, 260, -108, 318, -120, 366, -138, 368)
        leg(34, -44, 266, -34, 320, -44, 366, -62, 368)
        leg(36, 112, 250, 88, 312, 66, 362, 46, 366)
        leg(36, 124, 246, 146, 310, 134, 364, 114, 368)
        leg(13, 140, 216, 184, 190, 178, 146, 196, 134)
        c.fillStyle = '#f5f5f2' // cog wheels showing through
        for (const [x, y, q] of [[-78, 226, 21], [6, 240, 19], [92, 238, 20]]) {
          c.beginPath()
          c.arc(cx + x, y, q, 0, 7)
          c.fill()
          c.fillStyle = '#15161a'
          c.beginPath()
          c.arc(cx + x, y, q * 0.55, 0, 7)
          c.fill()
          c.fillStyle = '#f5f5f2'
        }
        // [1536, 2048]: the roundel
        for (const [q, h] of [[244, '#f2c21a'], [228, '#b3161c'], [150, '#f2c21a'], [136, '#f7f3e4']] as const) {
          c.fillStyle = h
          c.beginPath()
          c.arc(1792, 256, q, 0, 7)
          c.fill()
        }
        c.fillStyle = '#f7e9b0'
        for (let i = 0; i < 17; i++) c.beginPath(), c.arc(1792 + Math.cos((i / 17) * 6.283) * 189, 256 + Math.sin((i / 17) * 6.283) * 189, 14, 0, 7), c.fill()
        c.fillStyle = '#b3161c'
        c.beginPath()
        c.roundRect(1722, 216, 140, 84, 16)
        c.fill()
        c.fillRect(1826, 176, 24, 50)
        for (const x of [1750, 1792, 1834]) c.beginPath(), c.arc(x, 312, 21, 0, 7), c.fill()
      })
      this.signs.set(key, m)
    }
    return m
  }

  /** Pune Metro's emblem: a train in a ring that runs through the colours */
  private puneSign() {
    let m = this.signs.get('pune')
    if (!m) {
      m = this.lettering(256, 256, (c) => {
        c.lineWidth = 24
        const hues = ['#f0a51e', '#e8622a', '#d9247e', '#7b3fa8', '#2a8fd0', '#2fae6a']
        hues.forEach((h, i) => {
          c.strokeStyle = h
          c.beginPath()
          c.arc(128, 128, 106, ((i - 0.02) / 6) * Math.PI * 2, ((i + 1.02) / 6) * Math.PI * 2)
          c.stroke()
        })
        c.fillStyle = '#e8622a'
        c.beginPath()
        c.roundRect(78, 62, 100, 112, 24)
        c.fill()
        c.fillStyle = '#101114'
        c.beginPath()
        c.roundRect(92, 84, 72, 44, 8)
        c.fill()
        c.fillStyle = '#ffffff'
        for (const x of [100, 156]) c.beginPath(), c.arc(x, 150, 8, 0, Math.PI * 2), c.fill()
        c.strokeStyle = '#e8622a'
        c.lineWidth = 11
        for (const s of [-1, 1]) c.beginPath(), c.moveTo(128 + s * 26, 178), c.lineTo(128 + s * 44, 206), c.stroke()
      })
      this.signs.set('pune', m)
    }
    return m
  }

  /** Namma Metro's emblem: four slender leaves, crossing at a diamond */
  private nammaSign(ink: string) {
    let m = this.signs.get(ink)
    if (!m) {
      m = this.lettering(256, 288, (c) => {
        c.strokeStyle = c.fillStyle = ink
        c.lineWidth = 11
        for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
          c.save()
          c.translate(128 + sx * 52, 144 + sy * 78)
          c.rotate(sx * sy * 1.0)
          c.beginPath()
          c.ellipse(0, 0, 50, 24, 0, 0, Math.PI * 2)
          c.stroke()
          c.beginPath()
          c.arc(0, 0, 9, 0, Math.PI * 2)
          c.fill()
          c.restore()
        }
        c.translate(128, 144)
        c.rotate(Math.PI / 4)
        c.strokeRect(-22, -22, 44, 44)
      })
      this.signs.set(ink, m)
    }
    return m
  }

  private signs = new Map<string, THREE.MeshStandardMaterial>()
  /** The monorail's name on the skirts, under a row of interlaced arches */
  private monoSign(ink: string) {
    let m = this.signs.get(ink)
    if (!m) {
      const map = canvasTexture(512, 256, (c) => {
        c.clearRect(0, 0, 512, 256)
        c.lineWidth = 24
        const arch = (x: number, style: string) => {
          c.strokeStyle = style
          c.beginPath()
          c.arc(x, 112, 46, Math.PI, 0)
          c.lineTo(x + 46, 150)
          c.moveTo(x - 46, 112)
          c.lineTo(x - 46, 150)
          c.stroke()
        }
        const dark = ink !== '#ffffff'
        arch(180, dark ? '#243f9b' : ink)
        arch(332, dark ? '#c2264b' : ink)
        arch(256, dark ? '#6a3fa8' : ink)
        c.fillStyle = ink
        c.font = '800 46px system-ui, sans-serif'
        c.textAlign = 'center'
        c.fillText(CITY.brand.toUpperCase(), 256, 214, 490)
      }, true)
      this.signs.set(ink, (m = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })))
    }
    return m
  }

  /** Chennai Metro's emblem, much simplified: a broken ring round a wave, on a white disc */
  private roundel(ink: string) {
    if (this.style === 'mono') return this.monoSign(ink)
    return (this.emblem ??= new THREE.MeshStandardMaterial({
      map: canvasTexture(256, 256, (c) => {
        c.clearRect(0, 0, 256, 256)
        c.fillStyle = '#f1f3f5'
        c.beginPath()
        c.arc(128, 128, 126, 0, Math.PI * 2)
        c.fill()
        c.strokeStyle = c.fillStyle = '#1c55c4'
        c.lineWidth = 17
        c.beginPath()
        c.arc(128, 128, 104, 0.5, Math.PI * 2 - 0.35)
        c.stroke()
        c.lineWidth = 11
        c.beginPath()
        c.arc(128, 128, 80, 0.75, Math.PI * 2 - 0.8)
        c.stroke()
        c.beginPath()
        c.moveTo(72, 156)
        c.quadraticCurveTo(112, 142, 124, 82)
        c.quadraticCurveTo(140, 138, 214, 138)
        c.quadraticCurveTo(150, 176, 72, 156)
        c.fill()
      }, true),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -8,
      roughness: 0.4,
    }))
  }

  /** The shapes of a car, made on first use */
  private carGeos(nose: Nose, variant: number) {
    const key = nose + variant
    let g = this.shapes.get(key)
    if (!g) this.shapes.set(key, (g = buildCar(this.style, nose, variant)))
    return g
  }

  /**
   * One train: its cars front to rear, coupled `gap` apart, running towards -z with its front at z = 0.
   * The lamps are passed in, as the caller switches them.
   */
  build(count: number, gap: number, color: string, dest: string, num: string, frontLamp: THREE.Material, rearLamp: THREE.Material) {
    const group = new THREE.Group()
    const look = this.look(color)
    const led = this.ledDisplay(dest, look.led)
    const plates = this.numberPlates(num, color, look.cab, look.side)
    const sign = this.style === 'bmrcl-beml' ? this.nammaSign(color) : this.style === 'pune' ? this.puneSign() : this.style.startsWith('vande') ? this.vandeSign() : this.roundel(look.skirt === look.steel ? '#ffffff' : '#2b4a63')
    const cars: MetroCar[] = []
    const pitch = CAR_LEN + gap
    for (let k = 0; k < count; k++) {
      const nose: Nose = k === 0 ? 'front' : k === count - 1 ? 'rear' : 'none'
      const geos = this.carGeos(nose, k % 3)
      const mats: Record<PartName, THREE.Material> = { ...this.M, steel: look.steel, livery: look.livery, stripe: look.stripe, skirt: look.skirt, emblem: sign, lamp: nose === 'rear' ? rearLamp : frontLamp, led: led.mat, plate: plates.cab, number: plates.side }
      const make = (g: Geos, shadow: boolean) => {
        const o = new THREE.Group()
        for (const [name, geo] of Object.entries(g) as [PartName, THREE.BufferGeometry][]) {
          const m = new THREE.Mesh(geo, mats[name])
          m.castShadow = shadow && ['steel', 'black', 'livery', 'stripe', 'bumper', 'skirt', 'dark', 'metal', 'roof'].includes(name)
          m.receiveShadow = true
          o.add(m)
        }
        return o
      }
      const car = new THREE.Group()
      car.rotation.y = Math.PI / 2
      car.position.z = k * pitch + CAR_LEN
      const inside = make(geos.inside, false)
      const leaves: [THREE.Group, THREE.Group] = [make(geos.leaves[0], true), make(geos.leaves[1], true)]
      car.add(make(geos.body, true), inside, ...leaves)
      group.add(car)
      const trim = Object.entries(this.M).filter(([n]) => ['rubber', 'chrome', 'glass', 'inside', 'metal', 'decal'].includes(n)).map(([, m]) => m as THREE.Material)
      const hide: THREE.Object3D[] = [inside]
      car.traverse((o) => {
        if (o instanceof THREE.Mesh && trim.includes(o.material as THREE.Material)) hide.push(o)
      })
      const small = [...trim.filter((m) => m !== this.M.glass), plates.side]
      const fine: THREE.Object3D[] = [...hide]
      car.traverse((o) => {
        if (o instanceof THREE.Mesh && small.includes(o.material as THREE.Material) && !fine.includes(o)) fine.push(o)
      })
      // with the trim gone the glass still has to be there: it hides the hollow body
      const c: MetroCar = { car, hide, fine: fine.filter((o) => (o as THREE.Mesh).material !== this.M.glass), leaves }
      cars.push(c)
      this.cars.push(c)
      if (k < count - 1) {
        const local = this.style.startsWith('emu')
        const g = new THREE.Mesh((this.bellows ??= local ? couplingGeometry(gap) : bellowsGeometry(gap)), this.M.rubber)
        g.position.z = k * pitch + CAR_LEN
        g.castShadow = g.receiveShadow = true
        group.add(g)
      }
    }
    return { group, cars, setDest: led.set }
  }
}

/** Between two of the locals' coaches there is no way through: a coupling, buffers and slack cables */
function couplingGeometry(gap: number) {
  const m = new Mesher()
  m.box(0.16, 0.18, gap, 0, 0.98, gap / 2)
  for (const s of SIDES) {
    m.add(new THREE.CylinderGeometry(0.09, 0.09, gap, 12).rotateX(Math.PI / 2), s * 0.88, 1.12, gap / 2)
    m.add(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 18).rotateX(Math.PI / 2), s * 0.88, 1.12, gap / 2)
    for (const [x, y] of [[0.45, 1.1], [0.6, 3.5]]) m.tube([[s * x, y, 0], [s * x, y - 0.2, gap / 2], [s * x, y, gap]], 0.03, 6)
  }
  m.box(1.5, 2.1, 0.06, 0, 2.2, 0.03).box(1.5, 2.1, 0.06, 0, 2.2, gap - 0.03)
  return m.geometry()
}

/** The gangway between two cars: pleated rubber round the body's own section, and the cables slung beneath it */
function bellowsGeometry(gap: number) {
  const m = new Mesher()
  const half = PROFILE.filter((q) => q.y > 1.05)
  const loop = [...half, ...[...half].reverse().map((q) => new THREE.Vector3(-q.x, q.y, 0))]
  const ROUND = 44
  const FOLDS = 9
  m.grid(ROUND, FOLDS * 2, (i, j) => {
    const q = i === ROUND ? loop[0] : loop[Math.round((i / ROUND) * (loop.length - 1))]
    const k = j % 2 ? 0.93 : 0.865
    return { p: [q.x * k, 2.45 + (q.y - 2.45) * k, (j / (FOLDS * 2)) * gap] }
  }, (v) => [v[0], v[1] - 2.45, 0])
  m.box(0.3, 0.26, gap, 0, 0.76, gap / 2) // the bar that couples them
  for (const x of [-0.95, -0.8, 0.8, 0.95]) m.tube([[x, 0.95, -0.05], [x, 0.66, gap * 0.3], [x, 0.66, gap * 0.7], [x, 0.95, gap + 0.05]], 0.026, 6)
  return m.geometry()
}
