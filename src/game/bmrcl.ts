import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CITY, CAR_LEN, DOOR_OFFSETS } from './data'
import { lerp, Mesher, smooth, type Pt, type V3 } from './mesher'

/**
 * Bengaluru's train, modelled (rather than painted on a box) after photographs of Namma Metro's cars:
 * a brushed-steel body with curved sides and roof, glass set back in black bands, doors that slide
 * along the outside, and a cab end with the line's colour ringing a black mask and windscreen.
 *
 * Car axes: x along the car (0 … CAR_LEN, the front cab's tip at CAR_LEN), y up from the rail, z across.
 * The platform side is z < 0. Every surface faces outwards only, so from a seat inside the body vanishes.
 */

export const BOTTOM = 0.95
export const TOP = 3.9
export const WIDTH = 2.8

export type Nose = 'front' | 'rear' | 'none'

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

const outward = (p: V3): V3 => [0, p[1] - 2.4, p[2]]
const SIDES = [-1, 1] as const

// heights along the side
const STRIPE_LO = 1.46
const STRIPE_HI = 1.65
const WIN_LO = 2.04
const WIN_HI = 3.34
const DOOR_LO = 1.08
const DOOR_HI = 3.36
const DOOR_HALF = 0.72
/** Where the cab end stops being a plain extrusion and starts to round in (metres from the tip) */
const NOSE_LEN = 1.25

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
function faceDepth(z: number, y: number) {
  const t = Math.max(0, (y - 1.3) / 2.6)
  const q = Math.abs(z) / 1.4
  return 0.1 * t + 0.44 * Math.pow(t, 2.3) + 0.25 * q * q + 0.1 * q ** 4
}

type Outline = Float64Array

/** Distance from the face's centre to a closed polygon, for each of FACE_N directions */
function polar(poly: [number, number][]): Outline {
  const r = new Float64Array(FACE_N)
  for (let k = 0; k < FACE_N; k++) {
    const a = (k / FACE_N) * Math.PI * 2
    const dz = Math.cos(a)
    const dy = Math.sin(a)
    let best = Infinity
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay0] = poly[i]
      const [bx, by0] = poly[(i + 1) % poly.length]
      const ay = ay0 - FACE_Y
      const by = by0 - FACE_Y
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
function symmetric(half: [number, number][], tension = 0.5): Outline {
  const all = [...half, ...[...half].reverse().filter(([z]) => z > 1e-6).map(([z, y]) => [-z, y] as [number, number])]
  const c = new THREE.CatmullRomCurve3(all.map(([z, y]) => new THREE.Vector3(z, y, 0)), true, 'catmullrom', tension)
  return polar(c.getPoints(500).map((v) => [v.x, v.y]))
}

const RIM_OUT: Outline = (() => {
  const half = PROFILE.filter((p) => p.y > FACE_LO).map((p) => [p.x, p.y] as [number, number])
  half.unshift([halfWidth(FACE_LO), FACE_LO])
  return polar([[0, FACE_LO], ...half, ...[...half].reverse().map(([z, y]) => [-z, y] as [number, number])])
})()
/** Taper of the cab in plan, from the side to the face */
const TAPER = 0.965
const FACE_OUT = RIM_OUT.map((r) => r * TAPER - RIM) as Outline
// the coloured ring: right out to the edge over the roof, rounded in at the bottom corners
const RING_OUT = symmetric([[0, 1.335], [0.4, 1.337], [0.76, 1.37], [1.03, 1.5], [1.2, 1.76], [1.262, 2.15], [1.27, 2.7], [1.3, 3.3], [1.3, 3.9], [0.7, 4.1], [0, 4.1]]).map((r, k) => Math.min(r, FACE_OUT[k])) as Outline
// the black mask, its bottom corners cut in where the lamps sit
const MASK = symmetric([[0, 1.5], [0.36, 1.503], [0.6, 1.54], [0.82, 1.75], [0.99, 2.02], [1.075, 2.35], [1.085, 2.8], [1.05, 3.2], [0.95, 3.47], [0.72, 3.62], [0.38, 3.675], [0, 3.69]])
const SCREEN = symmetric([[0, 2.235], [0.6, 2.24], [0.93, 2.25], [1.0, 2.3], [1.012, 2.42], [1.0, 2.8], [0.97, 3.08], [0.93, 3.155], [0.84, 3.18], [0.45, 3.195], [0, 3.2]], 0.35)

/** The materials a train is made of; the livery, lamps and displays belong to one train, the rest are shared */
interface Parts {
  steel: Mesher
  livery: Mesher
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
}
const PART_NAMES = ['steel', 'livery', 'black', 'rubber', 'glass', 'dark', 'metal', 'chrome', 'roof', 'lamp', 'lens', 'led', 'plate', 'number', 'inside', 'seats', 'people', 'glow'] as const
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
const finish = (p: Parts): Geos => Object.fromEntries(PART_NAMES.filter((n) => !p[n].empty).map((n) => [n, p[n].geometry()]))

function buildNose(p: Parts, inside: Parts, front: boolean) {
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

  // displays, laid on the mask. Seen from in front, "right" is -z on the front cab and +z on the rear one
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
  patch(p.led, 0.98, 3.3, 3.53, 0.004)
  patch(p.plate, 0.9, 1.86, 2.085, 0.004)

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
    lamps.forEach(([z, y, r], i) => {
      const n = new THREE.Vector3(...faceN(s * z, y))
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
      const o = new THREE.Vector3(X(faceDepth(z, y)), y, s * z)
      const put = (m: Mesher, g: THREE.BufferGeometry, up: number) => m.add(g.applyQuaternion(q), ...(o.clone().addScaledVector(n, up).toArray() as V3))
      put(p.chrome, new THREE.TorusGeometry(r, 0.011, 8, 28), 0.012)
      put(i === 1 ? p.lamp : p.lens, new THREE.SphereGeometry(r * 1.7, 20, 6, 0, Math.PI * 2, 0, 0.62).rotateX(Math.PI / 2), 0.016 - r * 1.7 * Math.cos(0.62))
    })
  }

  // wiper: one long arm, parked across the bottom of the glass
  const w0 = onFace(0.2 * dir, 2.03, 0.02).p
  const w1 = onFace(-0.1 * dir, 2.2, 0.05).p
  const w2 = onFace(-0.62 * dir, 2.52, 0.03).p
  p.rubber.tube([w0, w1, w2], 0.012, 6)
  p.rubber.tube([onFace(-0.22 * dir, 2.27, 0.022).p, onFace(-0.55 * dir, 2.48, 0.022).p, onFace(-0.88 * dir, 2.72, 0.022).p], 0.009, 6)
  p.rubber.add(new THREE.SphereGeometry(0.036, 12, 8), ...w0)

  // ---- the bumper: a deeper steel apron round the front, below a ledge, with the coupler in a recess ----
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
    p.steel.grid(i1 - i0, j1 - j0, (i, j) => bump(i0 + i, sec[j0 + j][0], sec[j0 + j][1]), (q) => [dir * 0.6, 0.02, q[2] * 0.4])
  strip(0, N, 0, MOUTH_TOP)
  strip(0, first, MOUTH_TOP, MOUTH_BOT)
  strip(last, N, MOUTH_TOP, MOUTH_BOT)
  strip(0, N, MOUTH_BOT, sec.length - 1)
  // a dark groove along the bumper below the ledge
  p.rubber.grid(N, 1, (i, j) => bump(i, 0, 1.112 - j * 0.014, 0.0015), (q) => [dir * 0.6, 0, q[2] * 0.4])
  // the recess: a black surround with rounded corners over the cut, and a dark box behind
  {
    const y0 = sec[MOUTH_BOT][1]
    const y1 = sec[MOUTH_TOP][1]
    const zw = Math.abs(plan[first][1])
    const insetAt = (y: number) => {
      for (let j = 1; j < sec.length; j++) if (y >= sec[j][1]) return lerp(sec[j][0], sec[j - 1][0], (y - sec[j][1]) / (sec[j - 1][1] - sec[j][1]))
      return sec[sec.length - 1][0]
    }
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

  // ---- behind the windscreen: desk, driver's seat, sun blind, back wall ----
  const back = 2.2
  inside.inside.grid(1, 1, (i, j) => ({ p: [X(back), lerp(1.1, 3.6, j), lerp(-1.3, 1.3, i)] }), ahead)
  inside.dark.box(0.7, 0.75, 2.4, X(0.92), 1.75, 0)
  inside.dark.box(0.35, 0.22, 1.5, X(0.86), 2.2, 0)
  inside.seats.box(0.12, 0.75, 0.5, X(1.85), 2.35, dir * -0.35)
  inside.inside.grid(2, 1, (i, j) => { const z = lerp(-0.86, 0.86, i / 2); const y = lerp(2.95, 3.12, j); return { p: [X(faceDepth(z, y) + 0.09), y, z] } }, ahead)
}

// ---------------------------------------------------------------- one car

function rng(seed: number) {
  let s = seed * 7919 + 13
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
}

function buildCar(nose: Nose, variant: number): CarGeos {
  const p = parts()
  const inside = parts()
  const L = CAR_LEN
  const x0 = nose === 'rear' ? NOSE_LEN : 0
  const x1 = nose === 'front' ? L - NOSE_LEN : L
  const doors = DOOR_OFFSETS

  // glazed bands between the doors, and what panes stand in each
  interface Band { a: number; b: number; panes: [number, number][] }
  const bands: Band[] = []
  let from = 0.32
  const ends = [...doors.map((d) => [d - DOOR_HALF - 0.05, d + DOOR_HALF + 0.05]), [L - 0.32, 0]]
  ends.forEach(([to, next], i) => {
    const cabEnd = (i === 0 && nose === 'rear') || (i === ends.length - 1 && nose === 'front')
    let a = from
    let b = to
    if (i === 0 && nose === 'rear') a = NOSE_LEN + 0.03
    if (i === ends.length - 1 && nose === 'front') b = L - NOSE_LEN - 0.03
    const panes: [number, number][] = []
    if (cabEnd) {
      // the cab's own door, with a tall narrow pane either side of its shut line
      const m = (a + b) / 2
      panes.push([a + 0.09, m - 0.05], [m + 0.05, b - 0.09])
    } else if (b - a > 2.6) {
      const m = [5.9, 11.1, 16.1].find((q) => q > a && q < b) ?? (a + b) / 2
      panes.push([a + 0.1, m - 0.07], [m + 0.07, b - 0.1])
    } else panes.push([a + 0.1, b - 0.1])
    bands.push({ a, b, panes })
    from = next
  })

  for (const s of SIDES) {
    // ---- steel skin, leaving out the doors and the glazing ----
    const xs = [...new Set([x0, x1, ...doors.flatMap((d) => [d - DOOR_HALF, d + DOOR_HALF]), ...bands.flatMap((q) => [q.a, q.b])])].filter((x) => x >= x0 && x <= x1).sort((a, b) => a - b)
    const ys = [BOTTOM, DOOR_LO, STRIPE_LO, STRIPE_HI, WIN_LO, WIN_HI, DOOR_HI, CANT]
    for (let i = 0; i + 1 < xs.length; i++) {
      const mx = (xs[i] + xs[i + 1]) / 2
      const door = doors.some((d) => Math.abs(mx - d) < DOOR_HALF)
      const glazed = bands.some((q) => mx > q.a && mx < q.b)
      for (let j = 0; j + 1 < ys.length; j++) {
        const my = (ys[j] + ys[j + 1]) / 2
        if (door && my > DOOR_LO && my < DOOR_HI) continue
        if (glazed && my > WIN_LO && my < WIN_HI) continue
        sidePatch(ys[j] === STRIPE_LO ? p.livery : p.steel, s, xs[i], xs[i + 1], ys[j], ys[j + 1])
      }
    }
    // ---- glazing: a black band set just inside the skin, the glass a little deeper ----
    for (const { a, b, panes } of bands) {
      reveal(p.rubber, s, a, b, WIN_LO, WIN_HI, 0.014)
      const shape = new THREE.Shape([new THREE.Vector2(a, WIN_LO), new THREE.Vector2(b, WIN_LO), new THREE.Vector2(b, WIN_HI), new THREE.Vector2(a, WIN_HI)])
      const [y0, y1] = [WIN_LO + 0.1, WIN_HI - 0.1]
      panes.forEach(([u0, u1], k) => {
        shape.holes.push(roundRect(new THREE.Path(), u0, y0, u1, y1, 0.07))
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
        if (u1 - u0 > 0.9) sidePatch(p.black, s, u0, u1, y1 - 0.37, y1 - 0.33, -0.022)
      })
      onSide(p.black, shape, s, -0.012)
    }
    // ---- doorways: black reveals ----
    for (const d of doors) reveal(p.rubber, s, d - DOOR_HALF, d + DOOR_HALF, DOOR_LO, DOOR_HI, 0.1)
    // ---- the cover over the door gear, standing proud along the side, and the bottom guide rail ----
    const c0 = nose === 'rear' ? NOSE_LEN + 0.02 : 0.12
    const c1 = nose === 'front' ? L - NOSE_LEN - 0.02 : L - 0.12
    const cover: [number, number][] = [[-0.01, 3.345], [0.072, 3.35], [0.088, 3.365], [0.088, 3.5], [0.07, 3.545], [0.02, 3.57], [-0.03, 3.59]]
    const nx = 18
    p.steel.grid(nx, cover.length - 1, (i, j) => {
      const x = lerp(c0, c1, i / nx)
      return { p: [x, cover[j][1], s * (halfWidth(Math.min(CANT, cover[j][1])) + cover[j][0])], uv: [x, cover[j][1]] }
    }, () => [0, 0.2, s])
    for (const [x, f] of [[c0, -1], [c1, 1]] as const)
      p.steel.grid(1, cover.length - 1, (i, j) => ({ p: [x, cover[j][1], s * (halfWidth(Math.min(CANT, cover[j][1])) + (i ? cover[j][0] : -0.03))] }), () => [f, 0, 0])
    for (const d of doors) p.dark.box(2.86, 0.035, 0.05, d, DOOR_LO - 0.035, s * (halfWidth(DOOR_LO) + 0.02))
    // ---- panel joints and rivet-fine seams ----
    for (const d of doors) for (const e of [-1, 1]) sidePatch(p.rubber, s, d + e * 1.56 - 0.004, d + e * 1.56 + 0.004, BOTTOM + 0.04, WIN_LO, 0.0012)
    // ---- the cab door's shut lines, handles and grab rails ----
    if (nose !== 'none') {
      const X = (e: number) => (nose === 'front' ? L - e : e)
      const lo = Math.min(X(1.42), X(2.18))
      const hi = Math.max(X(1.42), X(2.18))
      for (const x of [lo, hi]) sidePatch(p.rubber, s, x - 0.006, x + 0.006, DOOR_LO, WIN_LO, 0.0015)
      sidePatch(p.rubber, s, lo, hi, DOOR_LO - 0.006, DOOR_LO + 0.006, 0.0015)
      for (const e of [1.34, 2.27]) {
        const z = s * (halfWidth(2) + 0.055)
        p.chrome.tube([[X(e), 1.3, s * halfWidth(1.3)], [X(e), 1.34, z], [X(e), 1.9, z], [X(e), 2.5, z], [X(e), 2.54, s * halfWidth(2.54)]], 0.014)
      }
      p.chrome.box(0.12, 0.025, 0.03, X(2.05), 1.92, s * (halfWidth(1.92) + 0.02))
    }
    // ---- the train's number, twice along each side ----
    for (const u of [5.9, 16.1]) {
      const [w, h] = [0.72, 0.18]
      p.number.grid(2, 1, (i, j) => {
        const x = u + s * (i / 2 - 0.5) * w
        const y = 1.76 + j * h
        return { p: [x, y, s * (halfWidth(y) + 0.002)], uv: [i / 2, j], n: sideNormal(y, s) }
      }, () => [0, 0, s])
    }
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
  p.steel.grid(16, arc.length - 1, (i, j) => {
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
  for (const c of [6.1, L - 6.1]) {
    cowl(c - 2.5, c + 2.5, 1.0, 0.26, p.roof)
    for (const e of [-1.25, 1.25]) {
      p.rubber.add(new THREE.CylinderGeometry(0.36, 0.38, 0.03, 26), c + e, TOP + 0.262, 0)
      p.dark.add(new THREE.TorusGeometry(0.36, 0.022, 6, 26).rotateX(Math.PI / 2), c + e, TOP + 0.28, 0)
      p.dark.box(0.7, 0.012, 0.04, c + e, TOP + 0.285, 0).box(0.04, 0.012, 0.7, c + e, TOP + 0.285, 0)
    }
    for (const s of SIDES) for (let i = 0; i < 11; i++) p.rubber.box(0.32, 0.075, 0.02, c - 2.0 + i * 0.4, TOP + 0.075, s * 1.0)
  }
  cowl(8.4, L - 8.4, 0.62, 0.13, p.roof)
  for (const s of SIDES) p.roof.box(x1 - x0 - 0.8, 0.025, 0.05, (x0 + x1) / 2, 3.79, s * 1.03) // gutters

  // ---- the ends that face the next car, and the floor ----
  const endCap = (x: number, f: 1 | -1) => {
    p.steel.grid(PROFILE.length > 0 ? 24 : 1, 1, (i, j) => {
      const q = PROFILE[Math.round((i / 24) * (PROFILE.length - 1))]
      return { p: [x, q.y, q.x * (j ? 1 : -1)] }
    }, () => [f, 0, 0])
  }
  if (nose !== 'rear') endCap(0, -1)
  if (nose !== 'front') endCap(L, 1)
  p.dark.grid(10, 1, (i, j) => ({ p: [lerp(x0, x1, i / 10), BOTTOM, (j ? 1 : -1) * halfWidth(BOTTOM)] }), () => [0, -1, 0])

  // ---- underframe ----
  p.dark.box(L - 3.2, 0.2, 2.2, L / 2, 0.86, 0)
  for (const b of [3.8, L - 3.8]) {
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
      p.dark.box(0.5, 0.06, 0.16, b, 0.42, s * 1.18) // the arm of the third-rail shoe
      p.metal.box(0.26, 0.03, 0.1, b, 0.45, s * 1.31)
    }
    for (const w of [-1.05, 1.05]) p.metal.add(new THREE.CylinderGeometry(0.08, 0.08, 1.5, 10).rotateX(Math.PI / 2), b + w, 0.43, 0)
    p.dark.box(0.5, 0.3, 1.9, b, 0.62, 0)
  }
  // equipment cases slung between the bogies, no two cars quite alike
  const rnd = rng(variant + 3)
  for (const s of SIDES) {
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
  const i0 = nose === 'rear' ? 2.25 : 0.12
  const i1 = nose === 'front' ? L - 2.25 : L - 0.12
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
      // a bench along the wall, with people on it
      const [ba, bb] = [Math.max(i0 + 0.1, a + 0.15), Math.min(i1 - 0.1, b - 0.15)]
      if (bb - ba < 0.9) continue
      inside.seats.box(bb - ba, 0.07, 0.44, (ba + bb) / 2, FLOOR + 0.45, s * 1.02)
      inside.seats.box(bb - ba, 0.45, 0.05, (ba + bb) / 2, FLOOR + 0.72, s * 1.22)
      for (let x = ba + 0.3; x < bb - 0.2; x += 0.52) {
        if (rnd() < 0.5) continue
        inside.people.add(new THREE.CapsuleGeometry(0.16, 0.34, 3, 8), x, FLOOR + 0.82, s * 1.0)
        inside.dark.add(new THREE.SphereGeometry(0.11, 10, 8), x, FLOOR + 1.27, s * 0.98)
      }
    }
    inside.metal.tube([[i0 + 0.2, 3.2, s * 0.7], [(i0 + i1) / 2, 3.2, s * 0.7], [i1 - 0.2, 3.2, s * 0.7]], 0.018, 6)
    for (const d of doors) for (const e of [-0.85, 0.85]) inside.metal.add(new THREE.CylinderGeometry(0.019, 0.019, CEIL - FLOOR, 6), d + e, (FLOOR + CEIL) / 2, s * 0.72)
  }
  for (let i = 0; i < 5; i++) {
    const x = lerp(i0 + 1, i1 - 1, rnd())
    const z = (rnd() - 0.5) * 1.1
    inside.people.add(new THREE.CapsuleGeometry(0.18, 0.62, 3, 8), x, FLOOR + 1.1, z)
    inside.dark.add(new THREE.CapsuleGeometry(0.13, 0.5, 3, 8), x, FLOOR + 0.42, z).add(new THREE.SphereGeometry(0.11, 10, 8), x, FLOOR + 1.68, z)
  }

  if (nose !== 'none') buildNose(p, inside, nose === 'front')

  // ---- door leaves: slabs hung just outside the skin. The far side's never open, so they join the body ----
  const leaves: [Parts, Parts] = [parts(), parts()]
  const leaf = (q: Parts, s: number, a: number, b: number, seal: number) => {
    const OUT = 0.05
    const [y0, y1] = [DOOR_LO - 0.01, DOOR_HI - 0.005]
    const [w0, w1, h0, h1] = [a + 0.13, b - 0.13, WIN_LO - 0.1, WIN_HI - 0.13]
    const face = (m: Mesher, ya: number, yb: number, facing: number) => {
      const shape = new THREE.Shape([new THREE.Vector2(a, ya), new THREE.Vector2(b, ya), new THREE.Vector2(b, yb), new THREE.Vector2(a, yb)])
      if (yb > h0 && ya < h0) shape.holes.push(roundRect(new THREE.Path(), w0, h0, w1, h1, 0.09))
      onSide(m, shape, s, facing === s ? OUT : 0.012, facing)
    }
    // outside: steel, the stripe, steel with the window in it. Inside: one plain panel
    sidePatch(q.steel, s, a, b, y0, STRIPE_LO, OUT)
    sidePatch(q.livery, s, a, b, STRIPE_LO, STRIPE_HI, OUT)
    face(q.steel, STRIPE_HI, y1, s)
    face(q.inside, y0, y1, -s)
    // its edges
    const cy = (y0 + y1) / 2
    for (const [xa, ya, xb, yb] of [[a, y0, a, y1], [b, y0, b, y1], [a, y0, b, y0], [a, y1, b, y1]] as const)
      (Math.abs(xa - seal) < 1e-6 && xa === xb ? q.rubber : q.steel).grid(6, 1, (i, j) => {
        const y = lerp(ya, yb, i / 6)
        return { p: [lerp(xa, xb, i / 6), y, s * (halfWidth(y) + (j ? OUT : 0.01))] }
      }, (v) => [v[0] - (a + b) / 2, (v[1] - cy) * 0.3, 0])
    // the window: a black rim, then the glass
    const rim = roundRect(new THREE.Shape(), w0 - 0.022, h0 - 0.022, w1 + 0.022, h1 + 0.022, 0.105)
    rim.holes.push(roundRect(new THREE.Path(), w0 + 0.012, h0 + 0.012, w1 - 0.012, h1 - 0.012, 0.08))
    onSide(q.black, rim, s, OUT + 0.002)
    const pane = roundRect(new THREE.Shape(), w0, h0, w1, h1, 0.09)
    onSide(q.glass, pane, s, OUT - 0.014)
    // rubber where the leaves meet
    const e = seal === a ? 1 : -1
    sidePatch(q.rubber, s, Math.min(seal, seal + e * 0.022), Math.max(seal, seal + e * 0.022), y0, y1, OUT + 0.0015)
  }
  for (const d of doors) {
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

export interface BmrclCar {
  car: THREE.Group
  /** What to hide while the camera is inside this car: the simple interior, and trim that would show from behind */
  hide: THREE.Object3D[]
  /** Small parts and the inside, not worth drawing from far away */
  fine: THREE.Object3D[]
  /** The platform side's sliding door leaves: towards the rear, towards the front */
  leaves: [THREE.Group, THREE.Group]
}

/** Builds Bengaluru trains; the shapes and shared materials are made once and used by all of them */
export class BmrclFactory {
  /** Every car built, for the view to pick which to draw */
  readonly cars: BmrclCar[] = []
  private shapes = new Map<string, CarGeos>()
  private liveries = new Map<string, THREE.MeshPhysicalMaterial>()
  private bellows: THREE.BufferGeometry | null = null
  private M: Record<Exclude<PartName, 'livery' | 'lamp' | 'led' | 'plate' | 'number'>, THREE.MeshStandardMaterial>

  /** `env` is what the glass mirrors, and (faintly) what lights the insides */
  constructor(env: THREE.Texture) {
    const brushed = brushedTex()
    const wavy = wavyTex()
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o)
    this.M = {
      steel: std({ color: '#c6c9cd', metalness: 0.88, roughness: 0.4, envMap: env, roughnessMap: brushed, normalMap: wavy, normalScale: new THREE.Vector2(0.09, 0.09) }),
      black: std({ color: '#08090b', roughness: 0.1, metalness: 0, envMap: env }),
      rubber: std({ color: '#0c0d0f', roughness: 0.75 }),
      // coated tinted glass: dark to look into, bright with whatever it faces
      glass: new THREE.MeshPhysicalMaterial({ color: '#070b0d', roughness: 0.02, ior: 2.33, transparent: true, opacity: 0.86, depthWrite: false, envMap: env, envMapIntensity: 1 }),
      dark: std({ color: '#25272a', roughness: 0.72, metalness: 0.25 }),
      metal: std({ color: '#85878a', metalness: 0.85, roughness: 0.42 }),
      chrome: std({ color: '#dfe2e6', metalness: 1, roughness: 0.16, envMap: env }),
      roof: std({ color: '#a9acb0', metalness: 0.55, roughness: 0.5, envMap: env }),
      lens: std({ color: '#aeb4b8', metalness: 0.75, roughness: 0.1 }),
      inside: std({ color: '#cfcec8', roughness: 0.6, emissive: '#d8dcd6', emissiveIntensity: 0.13, envMap: env }),
      seats: std({ color: '#a3a9ae', metalness: 0.5, roughness: 0.4, emissive: '#6a7076', emissiveIntensity: 0.12, envMap: env }),
      people: std({ color: '#3d3340', roughness: 0.9, envMap: env }),
      glow: std({ color: '#ffffff', emissive: '#fff4e0', emissiveIntensity: 1.5 }),
    }
    // the skin is one-sided: without this the sun would shine in through it
    for (const m of [this.M.steel, this.M.black]) m.shadowSide = THREE.DoubleSide
  }

  /** Daylight outside, 0 … 1: how bright the reflections in the glass and the insides are */
  setDaylight(k: number) {
    this.M.glass.envMapIntensity = 1.15 * k * k // underground there is no sky to mirror
    for (const m of [this.M.steel, this.M.black, this.M.chrome, this.M.roof]) m.envMapIntensity = 0.82 * k
    for (const m of [this.M.inside, this.M.seats, this.M.people]) m.envMapIntensity = 0.12 * k
  }

  private livery(color: string) {
    let m = this.liveries.get(color)
    if (!m) {
      // paint is deeper than the line's colour on screen; yellow would turn to orange if darkened
      const c = new THREE.Color(color)
      const { h } = c.getHSL({ h: 0, s: 0, l: 0 })
      if (h > 0.09 && h < 0.2) c.offsetHSL(0.028, 0.1, 0.08)
      else c.offsetHSL(-0.012, 0.06, -0.13)
      m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.06, shadowSide: THREE.DoubleSide })
      this.liveries.set(color, m)
    }
    return m
  }

  /** The LED destination display: amber dots on black */
  private ledDisplay(dest: string) {
    let text = dest
    const [W, H] = [768, 180]
    const draw = (c: CanvasRenderingContext2D) => {
      c.fillStyle = '#000'
      c.fillRect(0, 0, W, H)
      c.fillStyle = '#ff9420'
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
  private numberPlates(num: string, color: string) {
    const mat = (light: boolean) =>
      new THREE.MeshStandardMaterial({
        map: canvasTexture(512, 128, (c) => {
          c.clearRect(0, 0, 512, 128)
          c.fillStyle = light ? '#e9ecef' : '#23262b'
          c.font = `800 ${light ? 62 : 104}px system-ui, sans-serif`
          c.textAlign = 'center'
          c.textBaseline = 'middle'
          c.fillText(num, light ? 190 : 256, 68)
          if (!light) return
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
        roughness: 0.5,
      })
    return { cab: mat(true), side: mat(false) }
  }

  /** The shapes of a car, made on first use */
  private carGeos(nose: Nose, variant: number) {
    const key = nose + variant
    let g = this.shapes.get(key)
    if (!g) this.shapes.set(key, (g = buildCar(nose, variant)))
    return g
  }

  /**
   * One train: its cars front to rear, coupled `gap` apart, running towards -z with its front at z = 0.
   * The lamps are passed in, as the caller switches them.
   */
  build(count: number, gap: number, color: string, dest: string, num: string, frontLamp: THREE.Material, rearLamp: THREE.Material) {
    const group = new THREE.Group()
    const led = this.ledDisplay(dest)
    const plates = this.numberPlates(num, color)
    const cars: BmrclCar[] = []
    const pitch = CAR_LEN + gap
    for (let k = 0; k < count; k++) {
      const nose: Nose = k === 0 ? 'front' : k === count - 1 ? 'rear' : 'none'
      const geos = this.carGeos(nose, k % 3)
      const mats: Record<PartName, THREE.Material> = { ...this.M, livery: this.livery(color), lamp: nose === 'rear' ? rearLamp : frontLamp, led: led.mat, plate: plates.cab, number: plates.side }
      const make = (g: Geos, shadow: boolean) => {
        const o = new THREE.Group()
        for (const [name, geo] of Object.entries(g) as [PartName, THREE.BufferGeometry][]) {
          const m = new THREE.Mesh(geo, mats[name])
          m.castShadow = shadow && ['steel', 'black', 'livery', 'dark', 'metal', 'roof'].includes(name)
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
      const trim = Object.entries(this.M).filter(([n]) => ['rubber', 'chrome', 'glass', 'inside'].includes(n)).map(([, m]) => m as THREE.Material)
      const hide: THREE.Object3D[] = [inside]
      car.traverse((o) => {
        if (o instanceof THREE.Mesh && trim.includes(o.material as THREE.Material)) hide.push(o)
      })
      const small = [...trim.filter((m) => m !== this.M.glass), this.M.metal, plates.side]
      const fine: THREE.Object3D[] = [...hide]
      car.traverse((o) => {
        if (o instanceof THREE.Mesh && small.includes(o.material as THREE.Material) && !fine.includes(o)) fine.push(o)
      })
      // with the trim gone the glass still has to be there: it hides the hollow body
      const c: BmrclCar = { car, hide, fine: fine.filter((o) => (o as THREE.Mesh).material !== this.M.glass), leaves }
      cars.push(c)
      this.cars.push(c)
      if (k < count - 1) {
        const g = new THREE.Mesh((this.bellows ??= bellowsGeometry(gap)), this.M.rubber)
        g.position.z = k * pitch + CAR_LEN
        g.castShadow = g.receiveShadow = true
        group.add(g)
      }
    }
    return { group, cars, setDest: led.set }
  }
}

/** The pleated gangway between two cars */
function bellowsGeometry(gap: number) {
  const pleats = 9
  const gs: THREE.BufferGeometry[] = []
  for (let i = 0; i < pleats; i++) {
    const big = i % 2 === 0 ? 0.05 : 0
    const g = new THREE.BoxGeometry(2.36 + big * 2, 2.62 + big, gap / pleats + 0.004)
    g.translate(0, 2.36, ((i + 0.5) / pleats) * gap)
    gs.push(g)
  }
  const out = mergeGeometries(gs)
  gs.forEach((g) => g.dispose())
  return out
}
