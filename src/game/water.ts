import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CAR_LEN, DOOR_OFFSETS } from './data'
import { mergeStatic, meshesUnder } from './merge'
import { buildFigure, dress, HIP_Y, NOMINAL_HEIGHT, poseSit, randomLook } from './people'

// The Water Metros, Kochi's and Mumbai's: the water, the shores either side, and the cabin seen from inside. (./boat builds the boats.)
// A boat stands in for a one-coach train: its stem at z = 0, its stern at z = CAR_LEN, the jetty on its left.

/** The water's surface; decks and pontoons are level with a train's floor and platform, at 1.1 */
export const WATER_Y = -0.3
/** The middle of a boat's beam: its left side lies along the jetty's edge */
export const BOAT_X = 1.7
/** The other boats' channel */
export const WATER_OTHER_X = 14
/** The passenger's eye: standing in the aisle towards the stern */
export const BOAT_EYE = new THREE.Vector3(BOAT_X, 2.72, 15.2)
const FLOOR = 1.12

type Rnd = () => number

export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  draw(cv.getContext('2d')!)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)
/** Joins shapes of any kind into one, for one material */
const join = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)))

// ---------------------------------------------------------------- the water

/** Small waves in a tile that repeats without a seam */
function rippleTex() {
  const N = 256
  const waves = [[2, 1, 1], [-1, 3, 0.8], [4, -3, 0.45], [5, 4, 0.35], [-7, 5, 0.22], [9, 2, 0.18], [3, 11, 0.16], [-13, 6, 0.13], [17, 9, 0.1], [-11, 19, 0.09], [23, -14, 0.07], [6, 27, 0.06], [-31, 12, 0.05]]
  const t = canvasTex(N, N, (c) => {
    const img = c.createImageData(N, N)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        let dx = 0
        let dy = 0
        waves.forEach(([p, q, a], i) => {
          const s = Math.cos(((p * x + q * y) / N) * Math.PI * 2 + i * 1.9) * a
          dx += (s * p) / 6
          dy += (s * q) / 6
        })
        const n = 1 / Math.hypot(dx, dy, 1)
        const i = (y * N + x) * 4
        img.data[i] = (0.5 - dx * n * 0.5) * 255
        img.data[i + 1] = (0.5 - dy * n * 0.5) * 255
        img.data[i + 2] = (0.5 + n * 0.5) * 255
        img.data[i + 3] = 255
      }
    c.putImageData(img, 0, 0)
  })
  t.colorSpace = THREE.NoColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** The backwater: one sheet, its ripples drifting */
export class Water {
  readonly mesh: THREE.Mesh
  private ripples = rippleTex()

  constructor(length: number, midZ: number) {
    const L = length + 3000
    this.ripples.repeat.set(2400 / 10, L / 10)
    const mat = new THREE.MeshStandardMaterial({ color: '#47675c', roughness: 0.2, metalness: 0, normalMap: this.ripples, normalScale: new THREE.Vector2(0.3, 0.3) })
    // a ripple tilted away from you mirrors more ripples, and so in the end the sky: never the ground below the horizon
    mat.onBeforeCompile = (s) => {
      const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment
      const turn = 'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );'
      if (!chunk.includes(turn)) throw new Error('water: envmap_physical_pars_fragment has changed')
      s.fragmentShader = s.fragmentShader.replace('#include <envmap_physical_pars_fragment>', chunk.replace(turn, `${turn}\nreflectVec = normalize( vec3( reflectVec.x, abs( reflectVec.y ) + 0.12, reflectVec.z ) );`))
    }
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2400, L, 8, Math.round(L / 40)), mat)
    this.mesh.rotation.x = -Math.PI / 2
    this.mesh.position.set(0, WATER_Y, midZ)
  }

  update(t: number) {
    this.ripples.offset.set((t * 0.012) % 1, (t * 0.02) % 1)
  }
}

// ---------------------------------------------------------------- the shores

export interface Shores {
  /** Half the width of the channel (m) */
  width: number
  /** How built-up the shores are, 0 … 1 */
  city: number
  /** The harbour: ships at anchor */
  harbour?: boolean
  /** Mangroves along the water's edge, in place of most of the palms */
  mangroves?: boolean
  /** The boats' top speed here, km/h (19 unless given) */
  kmh?: number
}

/** x of the shoreline at line position s, on the left (-1) or right (1) */
export function shoreX(side: number, s: number, width: number) {
  const wave = 0.16 * Math.sin(s / 310 + side * 2) + 0.09 * Math.sin(s / 127 + side) + 0.03 * Math.sin(s / 41)
  return WATER_OTHER_X / 2 + side * (WATER_OTHER_X / 2 + width * (1 + wave))
}

/** Banks, coconut palms, tiled houses and towers, water hyacinth, channel buoys, canoes, ships and Chinese fishing nets */
export function buildShores(o: Shores, s0: number, s1: number, nets: number[], rnd: Rnd, clear: (s: number, pad: number) => boolean): THREE.Mesh[] {
  const out: THREE.Mesh[] = []
  const std = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 1, ...extra })
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const v = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const col = new THREE.Color()
  type At = { x: number; y: number; s: number; w: number; h: number; d: number; yaw?: number; tilt?: number; tint?: string }
  const scatter = (geo: THREE.BufferGeometry, mat: THREE.Material, list: At[]) => {
    if (!list.length) return
    const mesh = new THREE.InstancedMesh(geo, mat, list.length)
    list.forEach((p, i) => {
      mesh.setMatrixAt(i, m.compose(v.set(p.x, p.y, -p.s), q.setFromEuler(e.set(p.tilt ?? 0, p.yaw ?? 0, 0, 'YXZ')), scale.set(p.w, p.h, p.d)))
      if (p.tint) mesh.setColorAt(i, col.set(p.tint))
    })
    out.push(mesh)
  }
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]

  // the banks: a stone edge, then grass running back into the haze
  const bankMat = std('#ffffff', { vertexColors: true, side: THREE.DoubleSide })
  for (const side of [-1, 1]) {
    const pos: number[] = []
    const cols: number[] = []
    const idx: number[] = []
    const rows = Math.ceil((s1 - s0) / 20)
    const prof: [number, number, string][] = [[0, WATER_Y - 0.6, '#5d564a'], [0.4, 0.75, '#8b8272'], [1.6, 0.9, '#8b8272'], [3, 0.95, '#6d8a45'], [90, 1.3, '#7b9450'], [800, 1.6, '#8a9a62']]
    for (let i = 0; i <= rows; i++) {
      const s = s0 + (i / rows) * (s1 - s0)
      for (const [d, y, c] of prof) {
        pos.push(shoreX(side, s, o.width) + side * d, y, -s)
        col.set(c)
        cols.push(col.r, col.g, col.b)
      }
      if (!i) continue
      const n = prof.length
      for (let k = 0; k + 1 < n; k++) {
        const a = (i - 1) * n + k
        const b = i * n + k
        if (side < 0) idx.push(a, a + 1, b, a + 1, b + 1, b)
        else idx.push(a, b, a + 1, a + 1, b, b + 1)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    const bank = new THREE.Mesh(g, bankMat)
    bank.receiveShadow = true
    out.push(bank)
  }

  const trunks: At[] = []
  const crowns: At[] = []
  const walls: At[] = []
  const roofs: At[] = []
  const towers: At[] = []
  const weeds: At[] = []
  const bushes: At[] = []
  const TINTS = ['#f3f1e8', '#f2d9a0', '#cfe0d2', '#e9b9a6', '#bcd6e2', '#e7e0cf']
  for (const side of [-1, 1]) {
    const shore = (s: number, d: number) => shoreX(side, s, o.width) + side * d
    for (let s = s0; s < s1; s += (o.mangroves ? 26 : 7) + rnd() * 12) {
      const d = 4 + rnd() * rnd() * 60
      const h = 8 + rnd() * 7
      const yaw = rnd() * Math.PI * 2
      const tilt = 0.05 + rnd() * 0.16
      const x = shore(s, d)
      trunks.push({ x, y: 0.9, s, w: 1, h, d: 1, yaw, tilt })
      crowns.push({ x: x + Math.sin(yaw) * Math.sin(tilt) * h, y: 0.9 + Math.cos(tilt) * h, s: s - Math.cos(yaw) * Math.sin(tilt) * h, w: 1, h: 1, d: 1, yaw, tint: pick(['#4f7f2f', '#5b8a35', '#6a9440', '#456f2a']) })
    }
    for (let s = s0; s < s1; s += 16 + rnd() * 34) {
      const w = 8 + rnd() * 6
      const h = 3.1 * (1 + Math.floor(rnd() * 2))
      const x = shore(s, 14 + rnd() * 45)
      walls.push({ x, y: 0.9, s, w, h, d: w * (0.8 + rnd() * 0.5), tint: pick(TINTS) })
      roofs.push({ x, y: 0.9 + h, s, w: w * 1.2, h: 2.4, d: w * 1.3, tint: pick(['#a8492f', '#b45a3a', '#8f3f2b']) })
    }
    for (let s = s0; s < s1; s += 38 + rnd() * 60) {
      if (rnd() > o.city) continue
      const w = 16 + rnd() * 12
      towers.push({ x: shore(s, 75 + rnd() * 120), y: 0.9, s, w, h: 28 + rnd() * 45, d: 16 + rnd() * 12, tint: pick(TINTS) })
    }
    if (o.mangroves)
      for (let s = s0; s < s1; s += 3 + rnd() * 5) {
        const w = 3 + rnd() * 3.5
        bushes.push({ x: shore(s, -1.5 + rnd() * 9), y: WATER_Y + 0.4, s, w, h: 2.5 + rnd() * 2.5, d: w * (0.8 + rnd() * 0.5), yaw: rnd() * 3, tint: pick(['#3c5a2a', '#48692f', '#547538', '#35522a']) })
      }
    else for (let s = s0; s < s1; s += 9 + rnd() * 40) weeds.push({ x: shore(s, -1 - rnd() * 7), y: WATER_Y + 0.03, s, w: 1 + rnd() * 3, h: 1, d: 1 + rnd() * 4, yaw: rnd() * 3, tint: pick(['#4e8a34', '#639b3c', '#3f7530']) })
  }
  scatter(new THREE.CylinderGeometry(0.14, 0.2, 1, 6).translate(0, 0.5, 0), std('#7a6a55'), trunks)
  scatter(
    join(Array.from({ length: 9 }, (_, i) => new THREE.PlaneGeometry(0.55, 2.8).rotateX(-Math.PI / 2).translate(0, 0, 1.4).rotateX(0.3 + (i % 3) * 0.22).rotateY((i / 9) * Math.PI * 2))),
    std('#ffffff', { side: THREE.DoubleSide }),
    crowns,
  )
  // windows on the walls; the top takes a plain corner of the same picture
  const block = () => {
    const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    const uv = g.getAttribute('uv')
    for (let i = 8; i < 16; i++) uv.setXY(i, 0.01, 0.99)
    return g
  }
  const front = (floors: number, bays: number) =>
    canvasTex(bays * 32, floors * 32, (c) => {
      c.fillStyle = '#ffffff'
      c.fillRect(0, 0, bays * 32, floors * 32)
      for (let f = 0; f < floors; f++)
        for (let b = 0; b < bays; b++) {
          c.fillStyle = '#4a6676'
          c.fillRect(b * 32 + 8, f * 32 + 8, 16, 15)
          c.fillStyle = 'rgba(0,0,0,.14)'
          c.fillRect(b * 32, f * 32 + 29, 32, 3)
        }
    })
  scatter(block(), std('#ffffff', { map: front(2, 4) }), walls)
  scatter(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), std('#ffffff', { flatShading: true }), roofs)
  scatter(block(), std('#ffffff', { map: front(14, 6) }), towers)
  scatter(new THREE.IcosahedronGeometry(1, 1).translate(0, 0.35, 0), std('#ffffff', { flatShading: true }), bushes)
  scatter(new THREE.CircleGeometry(1, 9).rotateX(-Math.PI / 2), std('#ffffff'), weeds)

  // the channel is marked with buoys, red to port and green to starboard as you go out
  const buoys: At[] = []
  const canoes: At[] = []
  const ships: At[] = []
  for (let s = s0 + 150; s < s1; s += 220) {
    if (clear(s, 40)) buoys.push({ x: -9, y: WATER_Y, s, w: 1, h: 1, d: 1, tint: '#c8322b' }, { x: WATER_OTHER_X + 9, y: WATER_Y, s, w: 1, h: 1, d: 1, tint: '#1f8a4c' })
    const side = rnd() < 0.5 ? -1 : 1
    const cs = s + 60 + rnd() * 80
    if (clear(cs, 40)) canoes.push({ x: shoreX(side, cs, o.width) - side * (7 + rnd() * o.width * 0.35), y: WATER_Y, s: cs, w: 1, h: 1, d: 1, yaw: rnd() * 6, tint: pick(['#3a2f27', '#5b4632', '#27506a']) })
  }
  if (o.harbour) for (let s = s0 + 700; s < s1; s += 1100 + rnd() * 700) ships.push({ x: WATER_OTHER_X + o.width * 0.5, y: WATER_Y, s, w: 1, h: 1, d: 1, yaw: (rnd() - 0.5) * 0.3 })
  scatter(join([new THREE.CylinderGeometry(0.7, 0.8, 0.7, 10).translate(0, 0.2, 0), new THREE.ConeGeometry(0.45, 1.9, 8).translate(0, 1.4, 0)]), std('#ffffff', { roughness: 0.6 }), buoys)
  scatter(join([new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(0.55, 0.5, 4).translate(0, 0.42, 0), box(0.8, 0.06, 0.3, 0, 0.36, 1.2), box(0.8, 0.06, 0.3, 0, 0.36, -1.2)]), std('#ffffff', { side: THREE.DoubleSide }), canoes)
  if (ships.length) {
    scatter(box(20, 8, 120, 0, 3, 0), std('#7c2a26'), ships)
    scatter(join([box(17, 14, 12, 0, 14, 46), box(3, 5, 4, 0, 23, 47)]), std('#e9e6dc'), ships)
    scatter(join([0, 1, 2, 3, 4].map((i) => box(18, 5 + (i % 3) * 2.5, 13, 0, 9.5 + (i % 3) * 1.25, -48 + i * 16))), std('#3f6d8c'), ships)
  }

  // the cantilevered Chinese nets at the harbour mouth: four curved arms from one point, the net slung between
  const arm = (a: number) => new THREE.CylinderGeometry(0.07, 0.1, 11, 5).translate(0, 5.5, 0).rotateX(1.05).rotateY(a)
  const web = new THREE.ConeGeometry(9.4, 4, 4, 1, true).rotateX(Math.PI).translate(0, 7.3, 0)
  const at = nets.flatMap((n) => Array.from({ length: 5 }, (_, i): At => ({ x: shoreX(-1, n + i * 30, o.width) + 5, y: 0.5, s: n + i * 30, w: 1, h: 1, d: 1 })))
  scatter(join([...[0, 1, 2, 3].map((k) => arm((k * Math.PI) / 2)), new THREE.CylinderGeometry(0.12, 0.14, 13, 5).rotateZ(0.9).translate(-4, 3.6, 0), box(9, 0.2, 2, -5, 0.6, 0)]), std('#5e4a35'), at)
  scatter(web, std('#cfd8cf', { transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }), at)
  return out
}

/** The arch on Mumbai's waterfront, 26 m of honey-coloured basalt, its front to the water (towards +x) */
export function gatewayOfIndia() {
  const wall = (w: number, h: number, depth: number, arches: [number, number, number][]) => {
    const s = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]].map(([x, y]) => new THREE.Vector2(x, y)))
    for (const [x, half, spring] of arches) {
      const p = new THREE.Path()
      p.moveTo(x - half, 0.01)
      p.lineTo(x - half, spring)
      p.quadraticCurveTo(x - half, spring + half * 0.9, x, spring + half * 1.35)
      p.quadraticCurveTo(x + half, spring + half * 0.9, x + half, spring)
      p.lineTo(x + half, 0.01)
      s.holes.push(p)
    }
    return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -depth / 2)
  }
  const parts: THREE.BufferGeometry[] = [wall(38, 15, 10, [[-13.5, 2.6, 6], [13.5, 2.6, 6]].map((a) => a as [number, number, number]).concat([[0, 5, 8.5]])), wall(18, 5, 12, []).translate(0, 15, 0), box(40, 0.8, 11.5, 0, 15.2, 0), box(20, 0.7, 13.5, 0, 20.2, 0), box(46, 1, 20, 0, 0, 0)]
  for (const x of [-8.4, 8.4]) for (const z of [-5.4, 5.4]) parts.push(new THREE.CylinderGeometry(1.1, 1.3, 22, 8).translate(x, 11, z), new THREE.CylinderGeometry(0.9, 0.9, 2.4, 8).translate(x, 23, z), new THREE.SphereGeometry(1.25, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, 24.2, z))
  return new THREE.Mesh(join(parts).rotateY(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#c79f63', roughness: 0.95 }))
}

// ---------------------------------------------------------------- on board

/** The cabin as a passenger sees it: rows of seats either side of an aisle, and big windows */
export function buildCabin(screen: THREE.Material, rnd: Rnd) {
  const S = new THREE.Group()
  const X = BOAT_X
  const HALF = 2.85
  const Z0 = 3.9
  const Z1 = 21
  const TOP = 3.62
  const lit = (color: string, glow: string, k = 0.45) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, emissive: glow, emissiveIntensity: k })
  const put = (list: THREE.BufferGeometry[], mat: THREE.Material) => {
    const o = new THREE.Mesh(join(list), mat)
    S.add(o)
    return o
  }
  const mid = (Z0 + Z1) / 2
  const len = Z1 - Z0
  const doorZ = DOOR_OFFSETS.map((d) => CAR_LEN - d)
  const wall: THREE.BufferGeometry[] = [box(2 * HALF, 0.05, len, X, TOP, mid)]
  for (const side of [-1, 1]) {
    const x = X + side * HALF
    let z = Z0
    for (const d of side < 0 ? [...doorZ].sort((a, b) => a - b) : []) {
      wall.push(box(0.08, 0.85, d - 0.75 - z, x, FLOOR + 0.42, (z + d - 0.75) / 2))
      z = d + 0.75
    }
    wall.push(box(0.08, 0.85, Z1 - z, x, FLOOR + 0.42, (z + Z1) / 2), box(0.08, 0.35, len, x, TOP - 0.17, mid))
    for (let p = Z0; p <= Z1; p += 2.9) if (side > 0 || !doorZ.some((d) => Math.abs(d - p) < 0.8)) wall.push(box(0.1, 1.6, 0.14, x, 2.7, p))
  }
  wall.push(box(2 * HALF, TOP - FLOOR, 0.08, X, (TOP + FLOOR) / 2, Z1)) // the stern bulkhead
  for (const side of [-1, 1]) wall.push(box(HALF - 0.5, 0.9, 0.08, X + (side * (HALF + 0.5)) / 2, FLOOR + 0.45, Z0), box(0.12, 1.6, 0.1, X + side * 0.5, 2.7, Z0)) // and the wheelhouse's, glazed
  wall.push(box(2 * HALF, 0.45, 0.08, X, TOP - 0.22, Z0))
  put(wall, lit('#eef1f2', '#62686c'))
  put([box(2 * HALF, 0.04, len, X, FLOOR, mid)], lit('#5b6a70', '#1b2023'))
  put([-1.5, 1.5].map((x) => box(0.22, 0.03, len - 1, X + x, TOP - 0.05, mid)), new THREE.MeshBasicMaterial({ color: '#ffffff' }))

  // seats in threes, facing forward, leaving the doorways clear
  const seats: THREE.BufferGeometry[] = []
  const legs: THREE.BufferGeometry[] = []
  for (let z = Z0 + 1.5; z < Z1 - 0.6; z += 1.05)
    for (const side of [-1, 1]) {
      if (side < 0 && doorZ.some((d) => Math.abs(d - z) < 1.15)) continue
      for (let i = 0; i < 3; i++) {
        const x = X + side * (0.95 + i * 0.6)
        seats.push(box(0.52, 0.08, 0.46, x, FLOOR + 0.46, z), box(0.52, 0.62, 0.07, x, FLOOR + 0.82, z + 0.25))
        if (rnd() > 0.32) continue
        const f = buildFigure({ color: '#222', intensity: 0.4 })
        dress(f, randomLook(rnd))
        poseSit(f)
        f.root.position.set(x, FLOOR + 0.55 - (HIP_Y * f.look!.height) / NOMINAL_HEIGHT, z)
        S.add(f.root)
      }
      legs.push(box(1.5, 0.06, 0.08, X + side * 1.55, FLOOR + 0.38, z), box(0.08, 0.4, 0.3, X + side * 1.1, FLOOR + 0.2, z), box(0.08, 0.4, 0.3, X + side * 2, FLOOR + 0.2, z))
    }
  put(seats, lit('#1b7f98', '#0a3a47'))
  put(legs, lit('#aeb5ba', '#3b3f44'))

  const doors: { mesh: THREE.Mesh; d: number; dir: 1 | -1 }[] = []
  const leafMat = lit('#c9cfd3', '#3b3f44')
  leafMat.transparent = true
  leafMat.opacity = 0.55
  for (const d of DOOR_OFFSETS)
    for (const dir of [-1, 1] as const) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.3, 0.7), leafMat)
      mesh.position.set(X - HALF, FLOOR + 1.15, CAR_LEN - d - dir * 0.35)
      S.add(mesh)
      doors.push({ mesh, d, dir })
    }
  // the next-terminal screen, over the way through to the wheelhouse
  const pis = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.41), screen)
  pis.position.set(X, TOP - 0.24, Z0 + 0.06)
  S.add(pis)
  S.traverse((o) => (o.castShadow = o.receiveShadow = false))
  // the seated passengers are many small pieces, and never move
  const keep = new Set<THREE.Object3D>([pis, ...doors.map((d) => d.mesh)])
  S.traverse((o) => !o.visible && keep.add(o)) // hats and hair they aren't wearing
  mergeStatic(S, meshesUnder(S, keep))
  return { group: S, doors }
}
