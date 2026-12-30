import * as THREE from 'three'
import { lerp, Mesher, smooth, type V3 } from './mesher'

/**
 * The traffic on the road under the viaduct: hatchbacks, saloons, SUVs, autos, buses, lorries and
 * motorbikes. Each kind is modelled once and drawn for all its vehicles together (instanced), with
 * the paint coloured per vehicle and the wheels turning.
 *
 * Vehicle axes: z forwards, y up from the road, x across, the origin on the road under its middle.
 */

/** What a vehicle is made of. All but the paint and glass take their colours from the vertices */
interface Parts {
  paint: Mesher
  glass: Mesher
  /** Matt: plastic, rubber, cloth */
  trim: Mesher
  /** Shiny: lamps, chrome, helmets */
  gloss: Mesher
}
const newParts = (): Parts => ({ paint: new Mesher(), glass: new Mesher(), trim: new Mesher(), gloss: new Mesher() })

/** Wheels: [across, along, radius, width] */
type Wheel = [number, number, number, number]
interface Kind {
  parts: Parts
  wheels: Wheel[]
  len: number
  /** Cruising speed, slowest and fastest (m/s) */
  speed: [number, number]
  colors: string[]
}

const BLACK = '#101113'
const GREY = '#3a3d41'
const SILVER = '#b9bdc2'
const LAMP = '#f3f1e6'
const RED = '#a80f12'
const AMBER = '#e07a12'

// ---------------------------------------------------------------- shapes

/** One level of an upright shell: a rounded rectangle in plan */
interface Level {
  y: number
  /** rear and front */
  z0: number
  z1: number
  /** half-width at the rear and at the front */
  w: number
  wf?: number
  /** corner radius */
  r?: number
  /** how far the front and rear bow out in the middle */
  bow?: number
}
type Where = 'front' | 'side' | 'rear' | 'cornerF' | 'cornerR'
const EDGE = 4
const CORNER = 3
const SIDE = 12
/** What each step round a shell is part of, starting from the middle of nowhere: front, corner, side, … */
const ROUND: { at: Where; f: number }[] = (() => {
  const out: { at: Where; f: number }[] = []
  const run = (at: Where, n: number, back = false) => {
    for (let i = 0; i < n; i++) out.push({ at, f: back ? 1 - (i + 0.5) / n : (i + 0.5) / n })
  }
  run('front', EDGE)
  run('cornerF', CORNER)
  run('side', SIDE, true) // f runs from the rear (0) to the front (1)
  run('cornerR', CORNER)
  run('rear', EDGE)
  run('cornerR', CORNER)
  run('side', SIDE)
  run('cornerF', CORNER)
  return out
})()

function levelPoints(l: Level): V3[] {
  const wf = l.wf ?? l.w
  const r = Math.min(l.r ?? 0.12, wf * 0.95, l.w * 0.95, (l.z1 - l.z0) * 0.45)
  const bow = l.bow ?? 0
  const pts: V3[] = []
  const bowed = (x: number, w: number) => bow * (1 - (x / w) ** 2)
  const line = (x0: number, z0: number, x1: number, z1: number, n: number, b: number, w: number) => {
    for (let i = 0; i < n; i++) {
      const x = lerp(x0, x1, i / n)
      pts.push([x, l.y, lerp(z0, z1, i / n) + b * bowed(x, w)])
    }
  }
  const arc = (cx: number, cz: number, a0: number, b: number, w: number) => {
    for (let i = 0; i < CORNER; i++) {
      const a = a0 + (i / CORNER) * (Math.PI / 2)
      const x = cx + r * Math.cos(a)
      // the bow fades out round the corner
      pts.push([x, l.y, cz + r * Math.sin(a) + b * bowed(x, w)])
    }
  }
  line(-(wf - r), l.z1, wf - r, l.z1, EDGE, 1, wf)
  // corners run from the front (+z) round to the side (+x)
  const at = pts.length
  arc(wf - r, l.z1 - r, 0, 1, wf)
  pts.push(...pts.splice(at).map((_, i): V3 => {
    const a = Math.PI / 2 - (i / CORNER) * (Math.PI / 2)
    const x = wf - r + r * Math.cos(a)
    return [x, l.y, l.z1 - r + r * Math.sin(a) + bowed(x, wf)]
  }))
  line(wf, l.z1 - r, l.w, l.z0 + r, SIDE, 0, 1)
  for (let i = 0; i < CORNER; i++) {
    const a = -(i / CORNER) * (Math.PI / 2)
    const x = l.w - r + r * Math.cos(a)
    pts.push([x, l.y, l.z0 + r + r * Math.sin(a) - bowed(x, l.w) * 0.5])
  }
  line(l.w - r, l.z0, -(l.w - r), l.z0, EDGE, -0.5, l.w)
  for (let i = 0; i < CORNER; i++) {
    const a = -Math.PI / 2 - (i / CORNER) * (Math.PI / 2)
    const x = -(l.w - r) + r * Math.cos(a)
    pts.push([x, l.y, l.z0 + r + r * Math.sin(a) - bowed(x, l.w) * 0.5])
  }
  line(-l.w, l.z0 + r, -wf, l.z1 - r, SIDE, 0, 1)
  for (let i = 0; i < CORNER; i++) {
    const a = Math.PI - (i / CORNER) * (Math.PI / 2)
    const x = -(wf - r) + r * Math.cos(a)
    pts.push([x, l.y, l.z1 - r + r * Math.sin(a) + bowed(x, wf)])
  }
  return pts
}

/**
 * A closed shell through some levels, bottom to top. `pick` says what each piece between two levels is
 * made of (null leaves it open).
 */
function shell(levels: Level[], pick: (row: number, at: Where, f: number) => Mesher | null) {
  const rows = levels.map(levelPoints)
  const n = ROUND.length
  const P = (j: number, i: number) => rows[Math.max(0, Math.min(rows.length - 1, j))][((i % n) + n) % n]
  const mid = (levels[0].z0 + levels[0].z1) / 2
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const normal = (j: number, i: number): V3 => {
    e1.fromArray(P(j, i + 1)).sub(e2.fromArray(P(j, i - 1)))
    const up = new THREE.Vector3(...P(j + 1, i)).sub(e2.fromArray(P(j - 1, i)))
    e1.cross(up).normalize()
    const p = P(j, i)
    if (e1.x * p[0] + e1.z * (p[2] - mid) + e1.y * 0.5 < 0) e1.negate()
    return [e1.x, e1.y, e1.z]
  }
  for (let j = 0; j + 1 < rows.length; j++) {
    let i = 0
    while (i < n) {
      const m = pick(j, ROUND[i].at, ROUND[i].f)
      let k = i + 1
      while (k < n && pick(j, ROUND[k].at, ROUND[k].f) === m) k++
      const a = i
      m?.grid(k - a, 1, (u, v) => ({ p: P(j + v, a + u), n: normal(j + v, a + u) }), (p) => [p[0], 0.3, p[2] - mid])
      i = k
    }
  }
}

/** The levels that close a shell over with a softly crowned roof */
const roof = (l: Level, rise = 0.05): Level[] => {
  const inset = (d: number, y: number): Level => ({ ...l, y, z0: l.z0 + d, z1: l.z1 - d, w: Math.max(0.02, l.w - d), wf: Math.max(0.02, (l.wf ?? l.w) - d), r: Math.max(0.05, (l.r ?? 0.12) - d * 0.3) })
  return [l, inset(0.025, l.y + rise * 0.5), inset(0.08, l.y + rise * 0.85), inset(0.3, l.y + rise * 1.1), inset(l.w - 0.03, l.y + rise * 1.25)]
}

interface CarSpec {
  len: number
  width: number
  /** front and rear axles, and the wheels' radius */
  axles: [number, number]
  r: number
  /** ground clearance */
  floor: number
  /** the line of the bonnet, waist and boot: [z, y] from rear to front */
  top: [number, number][]
  /** cabin: bottom and top of the rear window, then top and bottom of the windscreen (z) */
  cabin: [number, number, number, number]
  waist: number
  height: number
  /** lamps: height at the front and back */
  lamps: [number, number]
  rails?: boolean
}

/** A car's lower body: swept from tail to nose, its bottom edge arching over the wheels */
function carBody(p: Parts, s: CarSpec) {
  const H = s.len / 2
  const W = s.width / 2
  const arch = s.r + 0.06
  const topAt = (z: number) => {
    const t = s.top
    for (let i = 1; i < t.length; i++) if (z <= t[i][0]) return lerp(t[i - 1][1], t[i][1], smooth((z - t[i - 1][0]) / (t[i][0] - t[i - 1][0])))
    return t[t.length - 1][1]
  }
  // stations along the car: closer together round the ends and over the wheels
  const zs: number[] = []
  for (const q of [0, 0.02, 0.06, 0.13, 0.22]) zs.push(-H + q, H - q)
  for (const a of s.axles) for (let i = 0; i <= 8; i++) zs.push(a - arch * Math.cos((i / 8) * Math.PI))
  for (let z = -H + 0.35; z < H - 0.3; z += 0.27) if (s.axles.every((a) => Math.abs(z - a) > arch + 0.06)) zs.push(z)
  zs.sort((a, b) => a - b)
  // half the section, sill to centreline: [share of the half-width, share of the height]
  const sec: [number, number][] = [[0.93, 0], [0.985, 0.16], [1, 0.42], [0.985, 0.66], [0.968, 0.8], [0.93, 0.93], [0.82, 0.99], [0.45, 1.02], [0, 1.03]]
  const all = [...sec, ...sec.slice(0, -1).reverse().map(([a, b]): [number, number] => [-a, b])]
  const at = (z: number, k: number): V3 => {
    const q = Math.min(H - Math.abs(z), 0.22) / 0.22
    const round = Math.sqrt(1 - (1 - q) ** 2) // 0 at the very ends … 1
    const e = Math.abs(z) / H
    const w = W * (1 - 0.1 * e ** 5) * (0.86 + 0.14 * round)
    let y0 = s.floor + (1 - round) * 0.12
    for (const a of s.axles) if (Math.abs(z - a) < arch) y0 = Math.max(y0, s.r + Math.sqrt(arch * arch - (z - a) ** 2))
    const y1 = topAt(z) - (1 - round) * 0.14
    return [all[k][0] * w, lerp(y0, y1, all[k][1]), z]
  }
  p.paint.grid(zs.length - 1, all.length - 1, (i, k) => ({ p: at(zs[i], k) }), (q) => [q[0], 0.25, 0])
  // tail and nose: closed off flat inside the rounded edge
  for (const e of [-1, 1]) {
    const c = s.floor + 0.12 // fanned from the bottom edge, so it closes right down to the bumper
    p.paint.grid(all.length - 1, 1, (k, j) => {
      const q = at(e * H, k)
      return { p: j ? [q[0] * 0.02, c, e * (H + 0.008)] : q }
    }, () => [0, 0, e])
  }
  // underneath, and inside the wheel arches
  p.trim.tint('#0b0b0c').box(s.width * 0.8, s.waist - s.floor - 0.2, s.len - 0.5, 0, (s.floor + s.waist - 0.2) / 2, 0)
  // sills, bumpers, grille, plates
  p.trim.tint(BLACK).box(s.width * 0.93, 0.07, s.axles[1] - s.axles[0] - 2 * arch, 0, s.floor + 0.02, (s.axles[0] + s.axles[1]) / 2)
  p.trim.box(s.width * 0.72, 0.13, 0.1, 0, s.floor + 0.18, H - 0.005).box(s.width * 0.72, 0.12, 0.1, 0, s.floor + 0.18, -H + 0.005)
  p.trim.box(s.width * 0.42, 0.1, 0.05, 0, s.lamps[0] - 0.02, H + 0.012)
  p.gloss.tint(SILVER).box(0.12, 0.07, 0.03, 0, s.lamps[0], H + 0.035)
  p.trim.tint('#e9e9e4').box(0.44, 0.1, 0.02, 0, s.floor + 0.24, H + 0.045).box(0.44, 0.1, 0.02, 0, s.lamps[1] - 0.2, -H - 0.028)
  for (const x of [-1, 1]) {
    // lamps wrap round the corners
    const lamp = (color: string, y: number, z: number, w: number, h: number) =>
      p.gloss.tint(color).add(new THREE.SphereGeometry(1, 10, 6).scale(w, h, 0.1), x * (W * 0.84 - w * 0.95), y, z)
    lamp(LAMP, s.lamps[0], H - 0.062, 0.2, 0.07)
    lamp(RED, s.lamps[1], -H + 0.062, 0.16, 0.085)
    p.gloss.tint(AMBER).add(new THREE.SphereGeometry(0.035, 6, 5), x * W * 0.72, s.floor + 0.2, H + 0.01)
    // mirrors and handles
    p.paint.add(new THREE.SphereGeometry(1, 8, 6).scale(0.1, 0.07, 0.05), x * (W + 0.07), s.waist + 0.08, s.cabin[3] - 0.32)
    for (const z of [0.12, -0.78]) p.gloss.tint(SILVER).box(0.02, 0.025, 0.16, x * W * 0.985, s.waist - 0.13, (s.cabin[2] + s.cabin[1]) / 2 + z)
    // door joints
    for (const z of [s.cabin[3] - 0.42, (s.cabin[1] + s.cabin[2]) / 2 - 0.02]) p.trim.tint(BLACK).box(0.012, s.waist - s.floor - 0.22, 0.012, x * (W - 0.004), (s.waist + s.floor) / 2, z)
  }
  // ---- the cabin ----
  const [r0, r1, f1, f0] = s.cabin
  const lv = (t: number): Level => ({ y: lerp(s.waist - 0.05, s.height - 0.06, t), z0: lerp(r0, r1, t), z1: lerp(f0, f1, t), w: lerp(W * 0.93, W * 0.74, t), r: lerp(0.2, 0.16, t), bow: lerp(0.12, 0.07, t) })
  const levels = [lv(0), lv(0.12), lv(0.5), lv(0.9), ...roof(lv(1), 0.06)]
  shell(levels, (row, where, f) => {
    if (row < 1 || row > 2) return p.paint
    if (where === 'cornerF' || where === 'cornerR') return p.paint
    if (where === 'side') return Math.abs(f - 0.47) < 0.05 ? p.trim.tint(BLACK) : f < 0.09 ? p.paint : p.glass
    return p.glass
  })
  for (const x of [-1, 1]) p.trim.tint(BLACK).box(0.42, 0.012, 0.014, x * 0.3 - 0.05, s.waist + 0.06, f0 + 0.07)
  if (s.rails) for (const x of [-1, 1]) p.gloss.tint(SILVER).box(0.04, 0.04, r1 * -1 + f1 - 0.3, x * W * 0.66, s.height + 0.035, (r1 + f1) / 2)
  p.trim.tint(BLACK).add(new THREE.ConeGeometry(0.02, 0.2, 5).rotateX(-0.6), 0, s.height + 0.08, r1 + 0.25)
}

const wheels4 = (s: CarSpec): Wheel[] => s.axles.flatMap((z) => [-1, 1].map((x): Wheel => [x * (s.width / 2 - 0.11), z, s.r, 0.2]))
const CAR_COLORS = ['#f0f0ee', '#f0f0ee', '#e6e7e8', '#b4b8bc', '#b4b8bc', '#6d7278', '#3b3f45', '#17181b', '#8e1b1f', '#b3262a', '#1f3f73', '#2b6a9c', '#6a4a35', '#c56a1e']

function car(s: CarSpec, speed: [number, number]): Kind {
  const parts = newParts()
  carBody(parts, s)
  return { parts, wheels: wheels4(s), len: s.len, speed, colors: CAR_COLORS }
}

const hatchback = () =>
  car({
    len: 3.75, width: 1.68, axles: [-1.17, 1.2], r: 0.29, floor: 0.2, waist: 0.93, height: 1.52, lamps: [0.72, 0.9],
    top: [[-1.9, 0.92], [-1.5, 0.97], [0.6, 0.93], [1.15, 0.9], [1.6, 0.82], [1.88, 0.7]],
    cabin: [-1.76, -1.42, 0.28, 1.0],
  }, [10, 16])
const saloon = () =>
  car({
    len: 4.4, width: 1.72, axles: [-1.3, 1.36], r: 0.3, floor: 0.2, waist: 0.93, height: 1.47, lamps: [0.7, 0.84],
    top: [[-2.2, 0.88], [-1.95, 0.99], [-1.2, 0.99], [0.8, 0.93], [1.3, 0.89], [1.85, 0.81], [2.2, 0.68]],
    cabin: [-1.52, -0.84, 0.32, 1.06],
  }, [11, 17])
const suv = () =>
  car({
    len: 4.4, width: 1.82, axles: [-1.34, 1.36], r: 0.36, floor: 0.27, waist: 1.12, height: 1.76, lamps: [0.94, 1.05], rails: true,
    top: [[-2.2, 1.1], [-1.9, 1.15], [0.8, 1.12], [1.2, 1.1], [1.8, 1.05], [2.2, 0.9]],
    cabin: [-2.08, -1.86, 0.42, 1.08],
  }, [11, 17])

/** A seated person: used for auto and lorry drivers, passengers and bike riders */
function sitter(p: Parts, shirt: string | null, y: number, z: number, x: number, lean = 0) {
  const top = shirt ? p.trim.tint(shirt) : p.paint
  top.add(new THREE.CapsuleGeometry(0.17, 0.3, 3, 8).rotateX(lean), x, y + 0.3, z + lean * 0.28)
  p.trim.tint('#8a5a3c').add(new THREE.SphereGeometry(0.11, 8, 6), x, y + 0.7, z + lean * 0.62)
  return top
}

function auto(area: string): Kind {
  const p = newParts()
  // Bengaluru's, Delhi's and Kolkata's autos are green under a yellow hood, Chennai's yellow all over, Mumbai's, Pune's and Kochi's black under yellow
  const hood = area === 'Chennai' ? '#e3aa12' : '#e8b51c'
  const body = area === 'Bengaluru' || area === 'Delhi' || area === 'Kolkata' ? '#1f6b3a' : area === 'Mumbai' || area === 'Pune' || area === 'Kochi' ? '#17181a' : '#e3aa12'
  // tub: narrow at the front wheel, wide at the back seat
  const tub: Level[] = [
    { y: 0.3, z0: -1.18, z1: 0.98, w: 0.62, wf: 0.22, r: 0.14, bow: 0.06 },
    { y: 0.42, z0: -1.24, z1: 1.08, w: 0.67, wf: 0.3, r: 0.2, bow: 0.1 },
    { y: 0.72, z0: -1.26, z1: 1.1, w: 0.68, wf: 0.4, r: 0.22, bow: 0.12 },
    { y: 0.98, z0: -1.25, z1: 0.98, w: 0.67, wf: 0.46, r: 0.2, bow: 0.12 },
  ]
  // the sides are cut away where people climb in
  const doorway = (where: Where, f: number) => where === 'side' && f > 0.36 && f < 0.8
  shell(tub, (row, where, f) => (row === 2 && doorway(where, f) ? null : p.paint))
  const upper: Level[] = [
    tub[3],
    { y: 1.05, z0: -1.25, z1: 0.95, w: 0.67, wf: 0.47, r: 0.2, bow: 0.12 },
    { y: 1.5, z0: -1.2, z1: 0.68, w: 0.64, wf: 0.5, r: 0.18, bow: 0.1 },
    ...roof({ y: 1.6, z0: -1.17, z1: 0.66, w: 0.63, wf: 0.52, r: 0.2, bow: 0.1 }, 0.12),
  ]
  shell(upper, (row, where, f) => {
    if (row >= 2) return p.trim.tint(hood)
    if (where === 'front') return row === 1 ? p.glass : p.paint
    if (where === 'cornerF') return p.trim.tint(BLACK)
    if (where === 'side' && f > 0.36) return null
    if (where === 'rear' && row === 1) return p.glass
    return p.trim.tint(hood)
  })
  const t = p.trim
  t.tint('#1b1c1e').box(1.1, 0.05, 1.9, 0, 0.36, -0.15)
  t.tint('#4a2a22').box(1.12, 0.16, 0.45, 0, 0.62, -0.75).box(1.12, 0.5, 0.1, 0, 0.92, -1.02)
  t.tint(BLACK).box(0.5, 0.14, 0.35, 0, 0.66, 0.05).box(0.6, 0.04, 0.05, 0, 1.0, 0.62)
  sitter(p, '#9a8a5c', 0.72, 0.05, 0) // khaki
  sitter(p, '#7d3b52', 0.68, -0.78, 0.26)
  for (const x of [-1, 1]) {
    t.tint(BLACK).add(new THREE.CapsuleGeometry(0.05, 0.4, 2, 6).rotateX(1.1), x * 0.2, 0.98, 0.3)
    t.box(0.035, 0.62, 0.035, x * 0.6, 1.3, 0.02)
    t.box(0.09, 0.09, 0.03, x * 0.56, 1.14, 0.8).box(0.12, 0.015, 0.015, x * 0.49, 1.14, 0.78)
    p.gloss.tint(RED).box(0.13, 0.08, 0.03, x * 0.5, 0.74, -1.27)
    p.gloss.tint(AMBER).add(new THREE.SphereGeometry(0.035, 6, 5), x * 0.36, 0.82, 1.02)
  }
  p.gloss.tint(LAMP).add(new THREE.SphereGeometry(0.1, 12, 8).scale(1, 1, 0.5), 0, 0.86, 1.13)
  t.tint('#e9c52a').box(0.32, 0.1, 0.02, 0, 0.5, -1.26)
  // mudguard over the front wheel
  t.tint(BLACK).add(new THREE.CylinderGeometry(0.27, 0.27, 0.16, 12, 1, false, -Math.PI / 2, Math.PI).rotateZ(Math.PI / 2), 0, 0.23, 0.92)
  return { parts: p, wheels: [[0, 0.95, 0.22, 0.1], [-0.58, -0.78, 0.22, 0.11], [0.58, -0.78, 0.22, 0.11]], len: 2.65, speed: [8, 12], colors: [body] }
}

function bus(area: string): Kind {
  const p = newParts()
  const B: Omit<Level, 'y'> = { z0: -5.5, z1: 5.5, w: 1.25, r: 0.22, bow: 0.12 }
  const levels: Level[] = [
    { ...B, y: 0.34 },
    { ...B, y: 0.95 },
    { ...B, y: 1.18 },
    { ...B, y: 1.5 },
    { ...B, y: 2.5, w: 1.23, z1: 5.42 },
    { ...B, y: 2.82, w: 1.22, z1: 5.38 },
    ...roof({ ...B, y: 2.95, w: 1.2, z1: 5.34 }, 0.16),
  ]
  shell(levels, (row, where) => {
    if (row === 1) return where === 'front' ? p.paint : p.trim.tint('#e8e6de') // a pale band along the side
    if (where === 'front' && (row === 2 || row === 3)) return p.glass
    if (where === 'cornerF' && row === 3) return p.trim.tint(BLACK)
    if (row === 3 && where === 'side') return p.glass
    if (row === 3 && where === 'rear') return p.glass
    if (row === 4 && where === 'front') return p.trim.tint(BLACK)
    return p.paint
  })
  p.trim.tint('#0c0c0d').box(2.1, 0.5, 10.4, 0, 0.55, 0)
  for (const x of [-1, 1]) {
    for (let z = -4.7; z < 4.9; z += 1.2) p.trim.tint(BLACK).box(0.03, 1.02, 0.09, x * 1.238, 2, z)
    p.trim.box(0.025, 0.035, 9.8, x * 1.245, 2.2, 0) // sliding lights
    for (const z of [-3.1, 3.35]) p.trim.tint('#0b0b0c').add(new THREE.CylinderGeometry(0.58, 0.58, 0.02, 20, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateY(Math.PI / 2).rotateX(x > 0 ? Math.PI / 2 : Math.PI / 2), x * 1.25, 0.5, z)
    p.gloss.tint(LAMP).add(new THREE.SphereGeometry(1, 10, 6).scale(0.17, 0.11, 0.08), x * 0.86, 0.78, 5.56)
    p.gloss.tint(RED).box(0.14, 0.34, 0.03, x * 1.0, 1.12, -5.53)
    p.trim.tint(BLACK).box(0.09, 0.32, 0.12, x * 1.42, 2.05, 5.55).box(0.2, 0.03, 0.03, x * 1.32, 2.25, 5.5)
  }
  // doors on the kerb side (the left, +x as it faces +z)
  for (const z of [-4.25, 1.6]) {
    p.glass.box(0.02, 1.85, 1.0, 1.252, 1.42, z)
    p.trim.tint(BLACK).box(0.03, 1.9, 0.05, 1.256, 1.42, z)
  }
  p.trim.tint('#ff9a2a').box(1.3, 0.16, 0.02, 0, 2.66, 5.535) // destination board
  p.trim.tint(BLACK).box(2.2, 0.18, 0.12, 0, 0.45, 5.6).box(2.2, 0.18, 0.12, 0, 0.45, -5.52)
  p.trim.tint('#e9c52a').box(0.5, 0.12, 0.02, 0, 0.62, 5.63)
  p.trim.tint(SILVER).box(1.5, 0.16, 2.4, 0, 3.17, -2)
  const colors = area === 'Mumbai' ? ['#a8161b'] : area === 'Chennai' ? ['#a3201f', '#1d5a94', '#a3201f'] : area === 'Pune' ? ['#b3261e', '#2466a8'] : area === 'Kochi' ? ['#a3201f', '#2466a8'] : area === 'Kolkata' ? ['#1f5fa8', '#e3b021', '#1f5fa8'] : area === 'Delhi' ? ['#2c7a4a', '#a3201f', '#2466a8'] : ['#1d5a9c', '#1d5a9c', '#2c7a4a']
  return {
    parts: p,
    wheels: [-1, 1].flatMap((x): Wheel[] => [[x * 1.1, 3.35, 0.5, 0.28], [x * 1.05, -3.1, 0.5, 0.42]]),
    len: 11.2, speed: [7, 10.5], colors,
  }
}

function lorry(): Kind {
  const p = newParts()
  const C: Omit<Level, 'y'> = { z0: 1.35, z1: 3.05, w: 1.0, r: 0.16, bow: 0.08 }
  shell(
    [{ ...C, y: 0.5 }, { ...C, y: 1.35 }, { ...C, y: 2.05, z1: 2.9, w: 0.96 }, ...roof({ ...C, y: 2.2, z1: 2.85, w: 0.95 }, 0.1)],
    (row, where, f) => (row === 1 && (where === 'front' || (where === 'side' && f > 0.35)) ? p.glass : p.paint),
  )
  // the load body: ribbed sides under a tarpaulin
  const L: Omit<Level, 'y'> = { z0: -3.1, z1: 1.2, w: 1.08, r: 0.05 }
  p.trim.tint('#8a4b22')
  shell([{ ...L, y: 0.85 }, { ...L, y: 1.75 }], () => p.trim)
  p.trim.tint('#3f5a4c')
  shell([{ ...L, y: 1.75, w: 1.1 }, { ...L, y: 2.35, w: 1.06 }, ...roof({ ...L, y: 2.5, w: 1.0, r: 0.15 }, 0.2)], () => p.trim)
  for (const x of [-1, 1]) {
    p.trim.tint('#d9a520')
    for (let z = -2.9; z < 1.2; z += 0.58) p.trim.box(0.05, 0.9, 0.07, x * 1.09, 1.3, z)
    p.gloss.tint(LAMP).add(new THREE.SphereGeometry(0.11, 10, 6).scale(1, 1, 0.5), x * 0.72, 0.82, 3.11)
    p.gloss.tint(RED).box(0.16, 0.1, 0.03, x * 0.85, 0.75, -3.12)
    p.trim.tint(BLACK).box(0.07, 0.26, 0.12, x * 1.12, 1.6, 2.85)
  }
  p.trim.tint(BLACK).box(0.8, 0.22, 6, 0, 0.72, -0.05).box(1.95, 0.2, 0.14, 0, 0.52, 3.12).box(1.2, 0.26, 0.04, 0, 1.0, 3.12).box(1.9, 0.12, 0.1, 0, 0.5, -3.1)
  p.trim.tint('#e9c52a').box(0.5, 0.12, 0.02, 0, 0.54, 3.2)
  return {
    parts: p,
    wheels: [-1, 1].flatMap((x): Wheel[] => [[x * 0.86, 2.2, 0.42, 0.24], [x * 0.82, -1.9, 0.42, 0.4]]),
    len: 6.4, speed: [8, 11], colors: ['#d8d6cc', '#c8641c', '#20539a', '#e2b21c'],
  }
}

/** A motorbike and rider; the rider's shirt is what the vehicle's colour paints */
function bike(pillion: boolean): Kind {
  const p = newParts()
  const t = p.trim
  t.tint(GREY).add(new THREE.CapsuleGeometry(0.13, 0.22, 3, 8), 0, 0.42, 0.02) // engine
  t.tint(BLACK).tube([[0, 0.62, -0.62], [0, 0.5, -0.1], [0, 0.45, 0.2], [0, 0.88, 0.42]], 0.035, 6)
  t.box(0.24, 0.08, 0.72, 0, 0.8, -0.33)
  p.gloss.tint(pillion ? '#7a1519' : '#16181c').add(new THREE.SphereGeometry(1, 10, 8).scale(0.14, 0.13, 0.25), 0, 0.83, 0.17)
  for (const x of [-1, 1]) {
    p.gloss.tint(SILVER).tube([[x * 0.07, 0.29, 0.66], [x * 0.07, 0.92, 0.4]], 0.02, 5)
    p.gloss.tube([[x * 0.13, 0.36, 0.1], [x * 0.14, 0.32, -0.75]], 0.035, 6)
    t.tint(BLACK).tube([[x * 0.02, 0.98, 0.4], [x * 0.3, 1.02, 0.28]], 0.016, 5)
    // legs and arms
    t.tint('#2c3340').add(new THREE.CapsuleGeometry(0.075, 0.36, 2, 6).rotateX(1.25), x * 0.15, 0.82, -0.02)
    t.add(new THREE.CapsuleGeometry(0.06, 0.36, 2, 6).rotateX(-0.25), x * 0.19, 0.55, 0.12)
    p.paint.add(new THREE.CapsuleGeometry(0.05, 0.42, 2, 6).rotateX(1.0), x * 0.24, 1.14, 0.06)
    if (pillion) t.tint('#5a3d57').add(new THREE.CapsuleGeometry(0.07, 0.34, 2, 6).rotateX(1.25), x * 0.21, 0.84, -0.42)
  }
  sitter(p, null, 0.82, -0.24, 0, 0.18)
  p.gloss.tint(pillion ? '#22252a' : '#c9ccd0').add(new THREE.SphereGeometry(0.145, 10, 8), 0, 1.55, -0.13)
  if (pillion) {
    sitter(p, '#7a4a78', 0.86, -0.58, 0, 0.1)
    p.gloss.tint('#8e1b1f').add(new THREE.SphereGeometry(0.14, 10, 8), 0, 1.58, -0.52)
  }
  p.gloss.tint(LAMP).add(new THREE.SphereGeometry(0.085, 10, 6).scale(1, 1, 0.6), 0, 0.88, 0.52)
  p.gloss.tint(RED).box(0.12, 0.06, 0.04, 0, 0.78, -0.74)
  t.tint('#e9e9e4').box(0.2, 0.12, 0.015, 0, 0.62, -0.78)
  return {
    parts: p, wheels: [[0, 0.68, 0.3, 0.09], [0, -0.6, 0.3, 0.1]], len: 2, speed: [10, 15],
    colors: ['#e4e1d6', '#9fb8d0', '#2f3e5c', '#a03a34', '#4d6b50', '#c9a45a', '#2a2c30'],
  }
}

/** A wheel of radius 1 and width 1 on the x axis: tyre, rim and five spokes */
function wheelGeometry() {
  const m = new Mesher()
  m.tint('#121212').add(new THREE.LatheGeometry([[0.62, -0.42], [0.9, -0.5], [1, -0.36], [1, 0.36], [0.9, 0.5], [0.62, 0.42]].map(([r, h]) => new THREE.Vector2(r, h)), 20).rotateZ(-Math.PI / 2))
  for (const x of [-1, 1]) {
    m.tint('#1c1d1f').add(new THREE.CircleGeometry(0.64, 16).rotateY((x * Math.PI) / 2), x * 0.3, 0, 0)
    m.tint('#a4a8ad').add(new THREE.TorusGeometry(0.6, 0.05, 4, 18).rotateY(Math.PI / 2), x * 0.4, 0, 0)
    for (let i = 0; i < 5; i++) m.add(new THREE.BoxGeometry(0.1, 0.58, 0.16).translate(0, 0.31, 0).rotateX((i / 5) * Math.PI * 2), x * 0.38, 0, 0)
  }
  return m.geometry(true)
}

// ---------------------------------------------------------------- traffic

/** Lane centres and which way each runs (+1 towards +z). India drives on the left */
const LANES: [number, 1 | -1][] = [[-11.5, -1], [-8, -1], [-4.5, -1], [8.9, 1], [12.4, 1], [15.9, 1]]
/** Motorbikes thread between the lanes */
const GAPS: [number, 1 | -1][] = [[-9.75, -1], [-6.25, -1], [10.65, 1], [14.15, 1]]
const PER_LANE = 8
const PER_GAP = 5
/** The window of road kept busy, behind and ahead of the train's front (m) */
const BEHIND = 220
const AHEAD = 650

interface Vehicle {
  kind: number
  z: number
  x: number
  dir: 1 | -1
  v: number
  cruise: number
  color: THREE.Color
  roll: number
  phase: number
}

export class Traffic {
  readonly group = new THREE.Group()
  private kinds: Kind[]
  private meshes: THREE.InstancedMesh[][] = []
  private wheels: THREE.InstancedMesh
  private lanes: Vehicle[][] = []
  private glass: THREE.MeshStandardMaterial
  private rand: () => number
  private t = 0

  constructor(env: THREE.Texture, rand: () => number, area: string) {
    this.rand = rand
    this.kinds = [hatchback(), saloon(), suv(), auto(area), bus(area), lorry(), bike(false), bike(true)]
    // Kolkata's yellow taxis: every other saloon
    if (area === 'Kolkata') this.kinds[1].colors = CAR_COLORS.flatMap((c) => [c, '#f0b400'])
    const paint = new THREE.MeshPhysicalMaterial({ roughness: 0.42, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.08 })
    this.glass = new THREE.MeshStandardMaterial({ color: '#0b0f12', roughness: 0.04, metalness: 0.35, envMap: env })
    const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })
    const gloss = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.25 })

    // who drives where: one lane at a time, spread along the window
    const share = [0.24, 0.2, 0.16, 0.24, 0.09, 0.07]
    const add = (lane: Vehicle[], kind: number, x: number, dir: 1 | -1, z: number) => {
      const k = this.kinds[kind]
      const cruise = lerp(k.speed[0], k.speed[1], rand())
      lane.push({ kind, x: x + (rand() - 0.5) * 0.5, z, dir, cruise, v: cruise, color: new THREE.Color(k.colors[Math.floor(rand() * k.colors.length)]), roll: 0, phase: rand() * 6.28 })
    }
    const span = BEHIND + AHEAD
    for (const [x, dir] of LANES) {
      const lane: Vehicle[] = []
      for (let i = 0; i < PER_LANE; i++) {
        let r = rand()
        let kind = 0
        while (kind < share.length - 1 && r > share[kind]) r -= share[kind++]
        add(lane, kind, x, dir, BEHIND - ((i + rand() * 0.6) / PER_LANE) * span)
      }
      this.lanes.push(lane)
    }
    for (const [x, dir] of GAPS) {
      const lane: Vehicle[] = []
      for (let i = 0; i < PER_GAP; i++) add(lane, rand() < 0.7 ? 6 : 7, x, dir, BEHIND - ((i + rand() * 0.8) / PER_GAP) * span)
      this.lanes.push(lane)
    }

    const count = (kind: number) => this.lanes.flat().filter((v) => v.kind === kind).length
    this.kinds.forEach((k, i) => {
      const n = Math.max(1, count(i))
      this.meshes.push(
        ([['paint', paint], ['glass', this.glass], ['trim', trim], ['gloss', gloss]] as const).filter(([part]) => !k.parts[part].empty).map(([part, mat]) => {
          const m = new THREE.InstancedMesh(k.parts[part].geometry(part === 'trim' || part === 'gloss'), mat, n)
          m.castShadow = part !== 'gloss'
          m.receiveShadow = true
          if (part === 'paint') m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)
          m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          this.group.add(m)
          return m
        }),
      )
    })
    this.wheels = new THREE.InstancedMesh(wheelGeometry(), trim, this.lanes.flat().reduce((s, v) => s + this.kinds[v.kind].wheels.length, 0))
    this.wheels.castShadow = this.wheels.receiveShadow = true
    this.group.add(this.wheels)
  }

  /** Daylight outside, 0 … 1 */
  setDaylight(k: number) {
    this.glass.envMapIntensity = 1.3 * k
  }

  /**
   * Moves everyone along and hands the ones in view to the graphics card.
   * @param front the train's front (z), `d` the way it runs (+1 towards -z)
   * @param roadAt the road's height at z, or null where there is no road
   * @param seen is a ball of this radius at (x, y, z) worth drawing?
   */
  update(dt: number, front: number, d: number, roadAt: (z: number) => number | null, seen: (x: number, y: number, z: number, r: number) => boolean) {
    this.t += dt
    for (const lane of this.lanes) {
      const dir = lane[0].dir
      // the one in front first; each keeps its distance from the one before it
      lane.sort((a, b) => (b.z - a.z) * dir)
      lane.forEach((v, i) => {
        const lead = lane[i - 1]
        let want = v.cruise
        if (lead) {
          const gap = (lead.z - v.z) * dir - (this.kinds[lead.kind].len + this.kinds[v.kind].len) / 2
          want = Math.min(want, Math.max(0, lead.v + (gap - 5 - v.v * 0.7) * 0.5))
        }
        v.v += Math.max(-6 * dt, Math.min(1.8 * dt, want - v.v))
        v.z += v.v * dir * dt
        v.roll += v.v * dir * dt
        const ahead = (front - v.z) * d
        if (ahead < -BEHIND) this.place(lane, v, front - d * AHEAD, d * 1)
        else if (ahead > AHEAD + 60) this.place(lane, v, front + d * (BEHIND - 40), -d)
      })
    }

    const n = this.kinds.map(() => 0)
    let w = 0
    const m = new THREE.Matrix4()
    const wm = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const at = new THREE.Vector3()
    const one = new THREE.Vector3(1, 1, 1)
    const size = new THREE.Vector3()
    const spin = new THREE.Quaternion()
    const X = new THREE.Vector3(1, 0, 0)
    for (const lane of this.lanes)
      for (const v of lane) {
        const k = this.kinds[v.kind]
        const y = roadAt(v.z)
        if (y === null || !seen(v.x, y + 1, v.z, k.len / 2 + 1)) continue
        // nobody drives dead straight: a slow drift across the lane, and bikes lean with it
        const two = v.kind >= 6
        const a = this.t * (two ? 0.5 : 0.22) + v.phase
        const drift = two ? 0.22 : 0.12
        const head = v.dir > 0 ? 0 : Math.PI
        const lean = two ? Math.sin(a) * 0.06 : 0
        e.set(0, head + Math.cos(a) * (two ? 0.012 : 0.004) * v.dir, lean * v.dir)
        q.setFromEuler(e)
        m.compose(at.set(v.x + Math.sin(a) * drift, y + 0.02, v.z), q, one)
        const i = n[v.kind]++
        for (const mesh of this.meshes[v.kind]) {
          mesh.setMatrixAt(i, m)
          if (mesh.instanceColor) mesh.setColorAt(i, v.color)
        }
        for (const [x, z, r, width] of k.wheels) {
          spin.setFromAxisAngle(X, (v.roll * v.dir) / r)
          wm.compose(at.set(x, r, z), spin, size.set(width, r, r)).premultiply(m)
          this.wheels.setMatrixAt(w++, wm)
        }
      }
    this.meshes.forEach((list, k) =>
      list.forEach((mesh) => {
        mesh.count = n[k]
        mesh.visible = n[k] > 0
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      }),
    )
    this.wheels.count = w
    this.wheels.instanceMatrix.needsUpdate = true
  }

  /** Puts a vehicle back into the window near `z`, moving on (by `step`'s sign, towards the train) until there is room */
  private place(lane: Vehicle[], v: Vehicle, z: number, step: number) {
    z += Math.sign(step) * this.rand() * 60
    for (let i = 0; i < 12 && lane.some((o) => o !== v && Math.abs(o.z - z) < 18); i++) z += Math.sign(step) * 12
    v.z = z
    v.v = v.cruise
  }
}
