import * as THREE from 'three'

/**
 * Jointed passenger figures: a dressed human (legs, arms, torso, neck, head with a face and hair)
 * whose every limb hangs off a joint, so it can walk, stand about, sit or hold a rail.
 * The figure stands with its feet on y = 0 and faces -z, like the co-driver in the cab.
 */

export type Outfit = 'shirt' | 'tee' | 'kurta' | 'salwar'
export type HairStyle = 'short' | 'long' | 'bun' | 'cap'
export type Bag = 'none' | 'backpack' | 'shoulder'

export interface Look {
  skin: string
  top: string
  bottom: string
  shoes: string
  hair: string
  /** cap, bag or dupatta colour */
  accent: string
  bagColor: string
  outfit: Outfit
  longSleeves: boolean
  hairStyle: HairStyle
  bag: Bag
  phone: boolean
  /** metres */
  height: number
  /** shoulder breadth factor */
  build: number
  /** 0..1, for idle fidgeting and where they look */
  seed: number
}

interface Leg {
  hip: THREE.Group
  knee: THREE.Group
  ankle: THREE.Group
  thigh: THREE.Mesh
  shin: THREE.Mesh
}
interface Arm {
  sh: THREE.Group
  el: THREE.Group
  wr: THREE.Group
  forearm: THREE.Mesh
}

export interface Figure {
  root: THREE.Group
  body: THREE.Group
  hips: THREE.Group
  spine: THREE.Group
  head: THREE.Group
  legs: [Leg, Leg]
  arms: [Arm, Arm]
  mats: Record<'skin' | 'top' | 'bottom' | 'shoes' | 'hair' | 'accent' | 'bag' | 'belt', THREE.MeshStandardMaterial>
  parts: Record<'hairCap' | 'hairLong' | 'bun' | 'cap' | 'tunic' | 'dupatta' | 'belt' | 'backpack' | 'shoulderBag' | 'phone', THREE.Object3D>
  look: Look | null
  /** walk cycle phase (radians) and how much of a walk is blended in */
  phase: number
  walk: number
  yaw: number
  px: number
  pz: number
  fresh: boolean
  fadeOff: number
  opacity: number
}

export const NOMINAL_HEIGHT = 1.7
export const HIP_Y = 0.91

// ---------- looks ----------

const SKINS = ['#e6b98f', '#d9a27a', '#c68b62', '#b07650', '#9c6644', '#8d5a3b', '#7a4b2f', '#6b4429']
const SHIRTS = ['#f4f4f0', '#dfe8f2', '#a9c8e6', '#8fa4bf', '#2f3e5c', '#5d6d7e', '#c9c1ad', '#7b2d34', '#3f5e46', '#e8dccb', '#b5835a', '#444a52']
const TEES = ['#1e1f22', '#f2f2f2', '#9a1f2a', '#2a4d7a', '#5a6b3c', '#c9a24b', '#7d7f84', '#d66a5e', '#3e7f86']
const KURTAS = ['#f3efe2', '#e6d7b8', '#9cc0d9', '#c0504d', '#3a5f8f', '#d9a441', '#6a8f5c', '#8b5a7c']
const SALWARS = ['#c2185b', '#e3a33c', '#2a7f7a', '#7b3f8c', '#d8574a', '#3b6fb5', '#f0c6cf', '#5e8c3a', '#b0413e']
const TROUSERS = ['#1f2533', '#2b2b2e', '#4a4f57', '#6b5d4c', '#3c4a5e', '#8a7f6a']
const JEANS = ['#2f4f7a', '#3d5f8f', '#24344d', '#53698a', '#1c1f26']
const LIGHT = ['#f3efe2', '#e9e1cf', '#d9d4c8', '#f0e6d6']
const SHOES = ['#121214', '#2a1d15', '#4a3424', '#e8e8e8', '#33363b', '#6b4a32']
const HAIR = ['#121010', '#1a1412', '#24180f', '#3a2a1e']
const GREY_HAIR = ['#8a8580', '#b8b3ad', '#5f5a55']
const BAGS = ['#1b1d22', '#2d3a52', '#4a3424', '#6b1f2a', '#3f4a3a', '#7a6a55']

/** A plausible commuter, the same every time for the same random stream */
export function randomLook(rnd: () => number, top?: string, skin?: string, height?: number): Look {
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length) % a.length]
  const woman = rnd() < 0.45
  const older = rnd() < 0.15
  let outfit: Outfit
  if (woman) outfit = rnd() < 0.6 ? 'salwar' : rnd() < 0.5 ? 'kurta' : 'tee'
  else outfit = rnd() < 0.5 ? 'shirt' : rnd() < 0.75 ? 'tee' : 'kurta'
  const tops: Record<Outfit, string[]> = { shirt: SHIRTS, tee: TEES, kurta: KURTAS, salwar: SALWARS }
  const bottom =
    outfit === 'salwar' ? (rnd() < 0.6 ? pick(LIGHT) : pick(SALWARS)) : outfit === 'tee' ? pick(JEANS) : outfit === 'kurta' && !woman ? pick(LIGHT) : pick(rnd() < 0.5 ? TROUSERS : JEANS)
  const hairStyle: HairStyle = woman ? (rnd() < 0.65 ? 'long' : 'bun') : rnd() < 0.12 ? 'cap' : 'short'
  const r = rnd()
  const bag: Bag = r < 0.3 ? 'backpack' : r < (woman ? 0.75 : 0.45) ? 'shoulder' : 'none'
  return {
    skin: skin ?? pick(SKINS),
    // the engine's shirt colour is a hint: keep it for shirts, otherwise dress to the outfit
    top: top && outfit === 'shirt' && SHIRTS.includes(top) ? top : pick(tops[outfit]),
    bottom,
    shoes: pick(SHOES),
    hair: older ? pick(GREY_HAIR) : pick(HAIR),
    accent: pick(woman ? SALWARS : ['#b23a3a', '#1f2533', '#e0e0e0', '#2a4d7a', '#3f5e46']),
    bagColor: pick(BAGS),
    outfit,
    longSleeves: outfit === 'shirt' ? rnd() < 0.6 : outfit === 'tee' ? false : rnd() < 0.7,
    hairStyle,
    bag,
    phone: rnd() < 0.4,
    height: height ?? (woman ? 1.5 + rnd() * 0.17 : 1.6 + rnd() * 0.2),
    build: woman ? 0.88 + rnd() * 0.1 : 0.95 + rnd() * 0.15,
    seed: rnd(),
  }
}

// ---------- geometry, shared by every figure ----------

let GEO: ReturnType<typeof makeGeo> | null = null
function makeGeo() {
  const cyl = (r0: number, r1: number, h: number, n = 12) => new THREE.CylinderGeometry(r0, r1, h, n)
  return {
    thigh: cyl(0.078, 0.056, 0.43),
    shin: cyl(0.054, 0.038, 0.41),
    shoe: new THREE.BoxGeometry(0.095, 0.07, 0.25),
    toe: new THREE.SphereGeometry(0.048, 10, 6),
    pelvis: new THREE.SphereGeometry(0.155, 16, 10),
    torso: cyl(0.17, 0.14, 0.44, 16),
    chest: new THREE.SphereGeometry(0.17, 16, 10),
    shoulder: new THREE.SphereGeometry(0.062, 10, 8),
    upperArm: cyl(0.05, 0.041, 0.29, 10),
    forearm: cyl(0.04, 0.031, 0.25, 10),
    hand: new THREE.SphereGeometry(0.042, 10, 8),
    neck: cyl(0.046, 0.05, 0.12, 10),
    head: new THREE.SphereGeometry(0.105, 20, 14),
    nose: new THREE.ConeGeometry(0.016, 0.04, 6),
    eye: new THREE.SphereGeometry(0.011, 6, 4),
    ear: new THREE.SphereGeometry(0.022, 8, 6),
    hairCap: new THREE.SphereGeometry(0.113, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairLong: new THREE.SphereGeometry(0.11, 14, 10),
    bun: new THREE.SphereGeometry(0.048, 10, 8),
    capDome: new THREE.SphereGeometry(0.117, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
    brim: new THREE.CylinderGeometry(0.075, 0.075, 0.012, 14, 1, false, -Math.PI / 2, Math.PI),
    tunic: new THREE.CylinderGeometry(0.155, 0.215, 0.56, 16, 1, true),
    belt: new THREE.CylinderGeometry(0.147, 0.147, 0.035, 16, 1, true),
    strip: new THREE.BoxGeometry(0.085, 0.42, 0.012),
    trail: new THREE.BoxGeometry(0.16, 0.5, 0.012),
    pack: new THREE.BoxGeometry(0.28, 0.36, 0.13),
    strap: new THREE.BoxGeometry(0.035, 0.3, 0.012),
    sling: new THREE.BoxGeometry(0.03, 0.62, 0.012),
    sideBag: new THREE.BoxGeometry(0.07, 0.22, 0.28),
    phone: new THREE.BoxGeometry(0.042, 0.082, 0.009),
  }
}

const EYE_MAT = new THREE.MeshStandardMaterial({ color: '#141010', roughness: 0.3 })
const SCREEN_MAT = new THREE.MeshStandardMaterial({ color: '#0d0f14', emissive: '#4f7fb8', emissiveIntensity: 0.6, roughness: 0.2 })

/** Build an undressed figure; dress() gives it a look. */
export function buildFigure(emissive?: { color: string; intensity: number }): Figure {
  const G = (GEO ??= makeGeo())
  const mat = (roughness: number) => {
    const m = new THREE.MeshStandardMaterial({ color: '#888', roughness })
    if (emissive) {
      m.emissive.set(emissive.color)
      m.emissiveIntensity = emissive.intensity
    }
    return m
  }
  const mats = {
    skin: mat(0.6),
    top: mat(0.9),
    bottom: mat(0.9),
    shoes: mat(0.45),
    hair: mat(0.7),
    accent: mat(0.85),
    bag: mat(0.7),
    belt: mat(0.4),
  }
  mats.belt.color.set('#17130f')
  const group = (parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
    const g = new THREE.Group()
    g.position.set(x, y, z)
    parent.add(g)
    return g
  }
  const mesh = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, shadow = false) => {
    const o = new THREE.Mesh(geo, m)
    o.position.set(x, y, z)
    o.castShadow = shadow
    parent.add(o)
    return o
  }

  const root = new THREE.Group()
  const body = group(root)
  const hips = group(body, 0, HIP_Y, 0)
  const pelvis = mesh(hips, G.pelvis, mats.bottom, 0, 0.01, 0, true)
  pelvis.scale.set(1, 0.62, 0.74)

  // ---- legs ----
  const legs = [-1, 1].map((s) => {
    const hip = group(hips, s * 0.088, 0, 0)
    const thigh = mesh(hip, G.thigh, mats.bottom, 0, -0.215, 0, true)
    const knee = group(hip, 0, -0.43, 0)
    const shin = mesh(knee, G.shin, mats.bottom, 0, -0.205, 0, true)
    const ankle = group(knee, 0, -0.41, 0)
    mesh(ankle, G.shoe, mats.shoes, 0, -0.035, -0.045, true)
    const toe = mesh(ankle, G.toe, mats.shoes, 0, -0.04, -0.16)
    toe.scale.set(1, 0.65, 0.9)
    return { hip, knee, ankle, thigh, shin }
  }) as [Leg, Leg]

  // ---- torso ----
  const spine = group(hips, 0, 0.04, 0)
  const torso = mesh(spine, G.torso, mats.top, 0, 0.22, 0, true)
  torso.scale.z = 0.62
  const chest = mesh(spine, G.chest, mats.top, 0, 0.33, -0.005)
  chest.scale.set(0.98, 0.6, 0.66)
  const belt = mesh(spine, G.belt, mats.belt, 0, 0.0, 0)
  belt.scale.z = 0.64
  for (const s of [-1, 1]) mesh(spine, G.shoulder, mats.top, s * 0.175, 0.405, 0)

  // a long tunic (kurta / kameez) hanging from the waist to the knee
  const tunic = mesh(hips, G.tunic, mats.top, 0, -0.2, 0.0, true)
  tunic.scale.z = 0.8
  ;(tunic.material as THREE.Material).side = THREE.DoubleSide

  // dupatta: over both shoulders down the front, the ends trailing behind
  const dupatta = group(spine)
  for (const s of [-1, 1]) {
    const f = mesh(dupatta, G.strip, mats.accent, s * 0.1, 0.25, -0.115)
    f.rotation.z = s * 0.18
    f.rotation.x = 0.08
  }
  const back = mesh(dupatta, G.trail, mats.accent, 0, 0.18, 0.112)
  back.rotation.x = -0.06

  // backpack, and a shoulder bag on a strap across the chest
  const backpack = group(spine)
  mesh(backpack, G.pack, mats.bag, 0, 0.24, 0.165, true)
  for (const s of [-1, 1]) mesh(backpack, G.strap, mats.bag, s * 0.095, 0.27, -0.112)
  const shoulderBag = group(spine)
  mesh(shoulderBag, G.sideBag, mats.bag, 0.215, -0.04, 0.02, true)
  const sl = mesh(shoulderBag, G.sling, mats.bag, 0, 0.2, -0.112)
  sl.rotation.z = 0.62
  const sl2 = mesh(shoulderBag, G.sling, mats.bag, 0, 0.2, 0.112)
  sl2.rotation.z = -0.62

  // ---- arms ----
  let phone!: THREE.Object3D
  const arms = [-1, 1].map((s) => {
    const sh = group(spine, s * 0.19, 0.405, 0)
    mesh(sh, G.upperArm, mats.top, 0, -0.145, 0, true)
    const el = group(sh, 0, -0.29, 0)
    const forearm = mesh(el, G.forearm, mats.skin, 0, -0.125, 0)
    const wr = group(el, 0, -0.25, 0)
    const hand = mesh(wr, G.hand, mats.skin, 0, -0.045, 0)
    hand.scale.set(0.72, 1.2, 0.95)
    if (s > 0) {
      phone = mesh(wr, G.phone, SCREEN_MAT, 0, -0.06, -0.035)
    }
    return { sh, el, wr, forearm }
  }) as [Arm, Arm]

  // ---- neck and head ----
  mesh(spine, G.neck, mats.skin, 0, 0.47, 0)
  const head = group(spine, 0, 0.52, 0)
  const skull = mesh(head, G.head, mats.skin, 0, 0.1, 0, true)
  skull.scale.set(0.9, 1.1, 1)
  const nose = mesh(head, G.nose, mats.skin, 0, 0.085, -0.103)
  nose.rotation.x = -Math.PI / 2 + 0.35
  for (const s of [-1, 1]) {
    mesh(head, G.eye, EYE_MAT, s * 0.034, 0.115, -0.088)
    const ear = mesh(head, G.ear, mats.skin, s * 0.093, 0.1, 0.005)
    ear.scale.set(0.45, 1, 0.8)
  }
  const hairCap = mesh(head, G.hairCap, mats.hair, 0, 0.11, 0.008)
  hairCap.scale.set(0.92, 1.08, 1.03)
  hairCap.rotation.x = 0.38
  const hairLong = mesh(head, G.hairLong, mats.hair, 0, 0.02, 0.055)
  hairLong.scale.set(0.95, 1.55, 0.6)
  const bun = mesh(head, G.bun, mats.hair, 0, 0.14, 0.105)
  const cap = group(head)
  const dome = mesh(cap, G.capDome, mats.accent, 0, 0.13, 0.005)
  dome.scale.set(0.93, 0.85, 1.02)
  mesh(cap, G.brim, mats.accent, 0, 0.14, -0.1)

  for (const o of [root]) o.traverse((c) => (c.frustumCulled = false))

  return {
    root,
    body,
    hips,
    spine,
    head,
    legs,
    arms,
    mats,
    parts: { hairCap, hairLong, bun, cap, tunic, dupatta, belt, backpack, shoulderBag, phone },
    look: null,
    phase: 0,
    walk: 0,
    yaw: 0,
    px: 0,
    pz: 0,
    fresh: true,
    fadeOff: 0,
    opacity: 1,
  }
}

/** Put a look on a figure: colours, garments, hair, bag, height and build */
export function dress(f: Figure, L: Look) {
  f.look = L
  const m = f.mats
  m.skin.color.set(L.skin)
  m.top.color.set(L.top)
  m.bottom.color.set(L.bottom)
  m.shoes.color.set(L.shoes)
  m.hair.color.set(L.hair)
  m.accent.color.set(L.accent)
  m.bag.color.set(L.bagColor)
  const P = f.parts
  const tunic = L.outfit === 'kurta' || L.outfit === 'salwar'
  P.tunic.visible = tunic
  P.dupatta.visible = L.outfit === 'salwar'
  P.belt.visible = L.outfit === 'shirt'
  P.hairCap.visible = L.hairStyle !== 'cap'
  P.hairLong.visible = L.hairStyle === 'long'
  P.bun.visible = L.hairStyle === 'bun'
  P.cap.visible = L.hairStyle === 'cap'
  P.backpack.visible = L.bag === 'backpack'
  P.shoulderBag.visible = L.bag === 'shoulder'
  P.phone.visible = L.phone
  for (const a of f.arms) a.forearm.material = L.longSleeves ? m.top : m.skin
  // loose salwar trousers
  const loose = L.outfit === 'salwar' ? 1.25 : 1
  for (const l of f.legs) {
    l.thigh.scale.set(loose, 1, loose)
    l.shin.scale.set(loose * (L.outfit === 'salwar' ? 1.1 : 1), 1, loose)
  }
  f.spine.scale.set(L.build, 1, 1)
  // keep arms the same thickness across builds
  for (const a of f.arms) a.sh.scale.set(1 / L.build, 1, 1)
  f.root.scale.setScalar(L.height / NOMINAL_HEIGHT)
}

/** Fade the whole figure (alighting passengers leaving the platform) */
export function setOpacity(f: Figure, o: number) {
  if (Math.abs(o - f.opacity) < 1e-3) return
  const was = f.opacity < 1
  f.opacity = o
  const now = o < 1
  for (const m of Object.values(f.mats)) {
    m.opacity = o
    if (was !== now) {
      m.transparent = now
      m.needsUpdate = true
    }
  }
}

// ---------- poses ----------

function zero(f: Figure) {
  f.body.position.set(0, 0, 0)
  f.body.rotation.set(0, 0, 0)
  f.hips.position.set(0, HIP_Y, 0)
  f.hips.rotation.set(0, 0, 0)
  f.spine.rotation.set(0, 0, 0)
  f.head.rotation.set(0, 0, 0)
  for (const l of f.legs) {
    l.hip.rotation.set(0, 0, 0)
    l.knee.rotation.set(0, 0, 0)
    l.ankle.rotation.set(0, 0, 0)
  }
  for (const a of f.arms) {
    a.sh.rotation.set(0, 0, 0)
    a.el.rotation.set(0, 0, 0)
    a.wr.rotation.set(0, 0, 0)
  }
}

/**
 * Standing or walking, blended by f.walk (0 standing idle, 1 striding). t is world time in
 * seconds, used for breathing, weight shifts and glancing about.
 */
export function poseUpright(f: Figure, t: number) {
  const L = f.look!
  const w = f.walk
  const idle = 1 - w
  const sd = L.seed * 100
  zero(f)

  // ---- walk cycle ----
  const s = Math.sin(f.phase)
  const c = Math.cos(f.phase)
  const stride = L.outfit === 'salwar' || L.outfit === 'kurta' ? 0.34 : 0.42
  const legSwing = [stride * s, -stride * s]
  const legVel = [c, -c]
  f.legs.forEach((l, i) => {
    l.hip.rotation.x = legSwing[i] * w
    // knee folds as the leg swings through, and a little on the planted leg
    l.knee.rotation.x = -(0.08 + 0.85 * Math.max(0, legVel[i]) * Math.max(0, 0.6 - legSwing[i])) * w
    // keep the foot near flat: heel strike in front, toe-off behind
    l.ankle.rotation.x = -(l.hip.rotation.x + l.knee.rotation.x) * 0.75 + (legSwing[i] > 0 ? -0.12 : 0.1) * w
  })
  f.body.position.y = -(1 - Math.abs(c)) * 0.025 * w
  f.hips.rotation.y = 0.07 * s * w
  f.spine.rotation.y = -0.12 * s * w
  f.spine.rotation.x = -0.05 * w
  f.head.rotation.y = 0.05 * s * w

  // ---- idle: breathing, weight on one leg, looking about ----
  const shift = Math.sin(t * 0.35 + sd) * 0.6
  f.hips.position.x += shift * 0.018 * idle
  f.hips.rotation.z = -shift * 0.035 * idle
  f.spine.rotation.z = shift * 0.03 * idle
  f.legs[0].hip.rotation.z = (-0.04 + shift * 0.02) * idle
  f.legs[1].hip.rotation.z = (0.04 + shift * 0.02) * idle
  f.legs[0].knee.rotation.x += -Math.max(0, shift) * 0.12 * idle
  f.legs[1].knee.rotation.x += -Math.max(0, -shift) * 0.12 * idle
  const breath = Math.sin(t * 1.6 + sd) * 0.012
  f.spine.rotation.x += breath * idle

  const onPhone = L.phone
  if (onPhone) {
    f.head.rotation.x = -0.42 * idle + (-0.05 * w)
    f.head.rotation.y += Math.sin(t * 0.3 + sd) * 0.05 * idle
  } else {
    // glance up and down the platform now and then
    const look = Math.sin(t * 0.21 + sd) + 0.5 * Math.sin(t * 0.53 + sd * 2)
    f.head.rotation.y += Math.max(-1, Math.min(1, look * 0.9)) * 0.55 * idle
    f.head.rotation.x = (-0.04 + Math.sin(t * 0.17 + sd) * 0.05) * idle
  }

  // ---- arms ----
  f.arms.forEach((a, i) => {
    const side = i === 0 ? -1 : 1
    const swing = (i === 0 ? -s : s) * 0.38
    a.sh.rotation.z = side * (0.07 + breath * 0.5)
    let shX = swing * w
    let elX = (0.12 + 0.3 * Math.max(0, i === 0 ? -s : s)) * w + 0.1 * idle
    if (i === 1 && onPhone) {
      // phone held in front of the chest, looked down at
      shX = shX * 0.2 + 0.32
      elX = 1.45
      a.sh.rotation.z = side * 0.18
      a.wr.rotation.x = -0.15
    } else if (i === 0 && L.bag === 'shoulder') {
      // hand resting on the bag strap
      shX = shX * 0.6 + 0.12 * idle
      elX = elX * 0.6 + 1.0 * idle
      a.sh.rotation.z = side * 0.12
      a.sh.rotation.y = 0.5 * idle
    } else if (L.bag === 'backpack' && idle > 0.5 && L.seed > 0.5) {
      // thumbs under the backpack straps
      shX = 0.05
      elX = 1.35 * idle
      a.sh.rotation.z = side * 0.2
      a.sh.rotation.y = -side * 0.45 * idle
    }
    a.sh.rotation.x = shX
    a.el.rotation.x = elX
  })
}

/** Sitting on a bench (seat under the hips), hands on the thighs or on a phone */
export function poseSit(f: Figure) {
  const L = f.look!
  zero(f)
  f.hips.position.y = HIP_Y
  for (const [i, l] of f.legs.entries()) {
    l.hip.rotation.x = 1.5
    l.hip.rotation.z = (i === 0 ? -1 : 1) * 0.06
    l.knee.rotation.x = -1.45 + (L.seed - 0.5) * 0.3
    l.ankle.rotation.x = 0
  }
  f.spine.rotation.x = 0.1
  f.arms.forEach((a, i) => {
    const side = i === 0 ? -1 : 1
    if (i === 1 && L.phone) {
      a.sh.rotation.x = 0.3
      a.el.rotation.x = 1.4
      a.sh.rotation.z = side * 0.15
      f.head.rotation.x = -0.45
    } else {
      a.sh.rotation.x = 0.25
      a.el.rotation.x = 0.95
      a.sh.rotation.z = side * 0.05
    }
  })
  if (!L.phone) f.head.rotation.y = (L.seed - 0.5) * 0.8
}

/** Standing in a moving train, one hand up on the overhead rail */
export function poseHoldRail(f: Figure) {
  const L = f.look!
  f.walk = 0
  poseUpright(f, L.seed * 50)
  const a = f.arms[0]
  a.sh.rotation.set(2.75, 0, -0.18)
  a.el.rotation.x = 0.25
  a.wr.rotation.x = 0
}
