import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { mergeStatic, meshesUnder } from './merge'
import { distToStop, effectiveNotch, leverOf, type Game, type Person } from './engine'
import { bend, installTrackBend, trackAngle } from './track'
import { bakeEnvironment, FrameRenderer, HAZE, SUN_COLOR, SUN_DIR, SUN_INTENSITY, SKY_LIGHT, type Quality } from './light'
import { MetroFactory, BOTTOM, TOP, WIDTH, type MetroCar, type Nose } from './metro'
import { Traffic } from './traffic'
import { BOAT_EYE, BOAT_X, BoatFactory, buildCabin, buildShores, gatewayOfIndia, shoreX, Water, WATER_OTHER_X, WATER_Y } from './water'
import { buildFigure, dress, HIP_Y, NOMINAL_HEIGHT, poseHoldRail, poseSit, poseUpright, randomLook, setOpacity, type Figure, type Look } from './people'
import { CITY, CARS, CAR_GAP, CAR_LEN, DOOR_OFFSETS, depotSites, doorPositions, LIMIT_ZONES, LINE_MAX, PLATFORM_FROM, PLATFORM_TO, STATIONS, LINE, LINES, words, terminusOf, tunnels, type DepotSite, type Dir, type Line } from './data'

// World axes: x = sideways (platforms on the left, x < 0), y = up (rail top = 0), z = -distance along the line.
// Everything is modelled straight; ./track bends it onto the curving line when drawn.

const BEVEL = 0.12
const EDGE_X = -1.65 // our platform edge
let OTHER_X = 4.2 // second track centre (a boat's channel is further off)
/** Third rail: this far from a track's centre, on the side towards the other track */
const THIRD_RAIL = 1.45
/** Overhead line (CMRL's 25 kV AC): the contact wire's height over the rail, and the catenary's messenger wire above it */
const WIRE_Y = 4.95
const MESSENGER_Y = 6.05
/** Chennai's, Mumbai's and Delhi's trains take power from an overhead wire through a pantograph; Bengaluru's, Kochi's, Gurugram's and Kolkata's from a third rail */
const overhead = () => CITY.train !== 'boat' && CITY.train !== 'bmrcl' && CITY.train !== 'kmrl' && CITY.train !== 'rmg' && CITY.train !== 'kolkata' && CITY.train !== 'mono'
/** Third track at the terminus, on the far side of the island platform */
const THIRD_X = 4.2 + 1.65 + 6.3 + 1.65
/** Where the third track leaves the terminus and where it has merged into the other track (m) */
const TURNOUT_FROM = 20
const TURNOUT_TO = 200
const DECK_L = -2.6
const DECK_R = 6.8
const DECK_CX = (DECK_L + DECK_R) / 2
/** The street, below the rail: deep enough for the Yellow Line to pass under the Pink at Jayadeva, with buses beneath */
const VIADUCT_GROUND = -14
/** The suburban lines run at ground level: rail top this far above the fields and streets beside the bed */
const AT_GRADE_GROUND = -0.9
let GROUND_Y = VIADUCT_GROUND
/** Is the line being built at ground level (set with GROUND_Y when a world is made)? */
let AT_GRADE = false
/** Is the line a straddle-beam monorail (no deck, no rails)? */
let MONO = false
/** Is it a ferry route: boats, water and shores in place of trains, track and streets? */
let WATER = false
/** The monorail's guide beam: concrete, its top just under the coach floor, the trains' skirts hanging either side */
const BEAM_W = 0.9
const BEAM_H = 1.6
const BEAM_TOP = 0.85
const BEAM_Y = BEAM_TOP - BEAM_H / 2
const BEAM_BOTTOM = BEAM_TOP - BEAM_H
/**
 * The monorails' liveries; each train is in one of them, by its seed. Mumbai's are royal pink, apple green
 * and ice blue. Chennai's was never built, so its teal, orange and violet are made up.
 */
const MONO_LIVERIES = { mumbai: ['#d9468f', '#7dbb3c', '#62b8dc'], chennai: ['#12968c', '#e2672b', '#7a4bc0'] }
const monoLivery = (seed: number) => ({ livery: MONO_LIVERIES[CITY.id === 'cmo' ? 'chennai' : 'mumbai'][Math.abs(seed) % 3], accent: LINE.accent, ink: '#ffffff' })
/** At ground level, the railway's other pair of tracks (the main line), beyond our platform */
const MAIN_X = [-13, -17.2]
/** At ground level, the railway's boundary walls, either side */
const WALL_L = -20.5
const WALL_R = 15

/** Ballast with concrete sleepers every 0.6 m and their rail clips: one 2.4 m length of track bed */
function sleeperTex() {
  const t = canvasTex(128, 256, (c) => {
    const rnd = mulberry(7)
    c.fillStyle = '#6f6a62'
    c.fillRect(0, 0, 128, 256)
    for (let i = 0; i < 1800; i++) {
      const v = 70 + rnd() * 70
      c.fillStyle = `rgb(${v + 8},${v + 4},${v})`
      c.fillRect(rnd() * 128, rnd() * 256, 2 + rnd() * 3, 2 + rnd() * 3)
    }
    for (let k = 0; k < 4; k++) {
      const y = k * 64 + 18
      c.fillStyle = '#a7a39b'
      c.fillRect(10, y, 108, 26)
      c.fillStyle = 'rgba(0,0,0,0.18)'
      c.fillRect(10, y + 22, 108, 4)
      c.fillStyle = '#2a2b2d'
      for (const u of [(1.4 - 0.75) / 2.8, (1.4 + 0.75) / 2.8]) {
        c.fillRect(u * 128 - 9, y + 6, 5, 14)
        c.fillRect(u * 128 + 4, y + 6, 5, 14)
      }
    }
  })
  t.wrapT = THREE.RepeatWrapping
  return t
}

/** A house front for an n-storey building: whitewash (tinted per house) with shuttered windows on each floor */
function houseTex(floors: number) {
  return canvasTex(128, 64 * floors, (c) => {
    c.fillStyle = '#ffffff'
    c.fillRect(0, 0, 128, 64 * floors)
    for (let f = 0; f < floors; f++) {
      const y = f * 64
      c.fillStyle = 'rgba(0,0,0,0.12)'
      c.fillRect(0, y + 58, 128, 6) // floor slab line
      for (const x of [16, 72]) {
        c.fillStyle = '#3d5f74'
        c.fillRect(x, y + 16, 34, 30)
        c.fillStyle = '#2b2f33'
        c.fillRect(x + 4, y + 20, 26, 22)
        c.fillStyle = 'rgba(0,0,0,0.25)'
        c.fillRect(x - 3, y + 12, 40, 4) // sunshade over the window
      }
    }
  })
}
/** Colours a train is painted in: the line's own, swapped briefly to build the other line's trains */
let paint: { livery: string; accent: string; ink: string } = LINE

// extent of the line being built (set from the chosen line when a world is made)
let LINE_START = 0
let LINE_END = 0
let LINE_LEN = 0
let LINE_MIDZ = 0
/** Underground: the street surface over the tunnels, the tunnel ceiling, and the cut the line runs in */
const SURF = 13
const TUN_TOP = 7.2
/** Underground stations: the concourse floor over the platforms, and its ceiling under the street slab */
const CONC_FLOOR = TUN_TOP + 0.6
const CONC_TOP = SURF - 0.8
/** Underground platforms: height of the ceiling over the platform */
const PLAT_CEIL = 5.0
/**
 * The stairs and escalator up to the concourse, along the back of each underground platform
 * (line metres from the station's stop mark, running up): the foot, and the top where it reaches the concourse
 */
const STAIR_FOOT = -49
const STAIR_RUN = (CONC_FLOOR - 1.1) / Math.tan(Math.PI / 6)
const STAIR_TOP = STAIR_FOOT - STAIR_RUN
const CUT_L = -11
const CUT_R = 15.5
/** Length of the slope where the ground rises over the line towards a tunnel mouth (m) */
const RAMP = 240
/** How far the raised ground over a tunnel reaches out either side of the cut, flat then sloping (m) */
const EARTH_FLAT = 130
const EARTH_OUT = 250
const TUNNEL_FOG = new THREE.Color('#16181b')

// side texture mapping (car-local metres → canvas pixels)
const TU0 = -0.5
const TU1 = CAR_LEN + 0.5
const TY0 = 0.5
const TY1 = 4.5
const TS = 72

export type CamMode = 'chase' | 'cab' | 'side' | 'saloon'
export const CAM_LABELS: Record<CamMode, string> = { chase: 'Chase camera', cab: 'First person (driver)', side: 'Side camera', saloon: 'Inside the coach' }

/** Driver's eye position, relative to the train front (train-local: -z is forward) */
const EYE = new THREE.Vector3(-0.3, 2.78, 2.55)
const UP = new THREE.Vector3(0, 1, 0)
/** Length of the other line's platforms at the interchange: as long as ours, plus a little */
const CROSS_PLAT = PLATFORM_TO - PLATFORM_FROM + 10
/** Passenger's eye: standing in the aisle of a middle car, a little off-centre (trains differ in length by city) */
const saloonCar = () => Math.floor((CARS - 1) / 2)
const saloonEye = () => WATER ? BOAT_EYE : new THREE.Vector3(0.35, 2.75, saloonCar() * (CAR_LEN + CAR_GAP) + 8)

/** The shadow map covers this far either side of the train (m) */
const SHADOW_R = 70
const HEMI = 0.22

/** Look left/right up to just past 160°, so you can glance back along the train */
const clampYaw = (y: number) => Math.max(-2.8, Math.min(2.8, y))

function mulberry(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Train numbers already given out, so no two trains share one */
const usedTrainNumbers = new Set<string>()
/** Which number each train (line + seed) was given, so rebuilding the world gives it the same one */
const trainNumbers = new Map<string, string>()
/**
 * A unique train number like "AB2204": two letters and four digits. The same seed on the same line
 * gives the same number every time, so a train keeps its number between visits.
 */
function trainNumber(seed: number, lineId: string) {
  const key = `${lineId}:${seed}`
  const known = trainNumbers.get(key)
  if (known) return known
  let h = seed * 7919
  for (const ch of lineId) h = (h * 31 + ch.charCodeAt(0)) | 0
  const rnd = mulberry(h)
  const A = 'ABCDEFGHJKLMNPRSTUVWXYZ' // no I, O or Q: they read like digits on a car side
  for (;;) {
    const n = A[Math.floor(rnd() * A.length)] + A[Math.floor(rnd() * A.length)] + String(1000 + Math.floor(rnd() * 9000))
    if (!usedTrainNumbers.has(n)) {
      usedTrainNumbers.add(n)
      trainNumbers.set(key, n)
      return n
    }
  }
}

/** A hex colour lightened (amt > 0) or darkened (amt < 0) by the given fraction */
function shade(hex: string, amt: number) {
  const c = new THREE.Color(hex)
  return amt >= 0 ? c.lerp(new THREE.Color('#ffffff'), amt).getStyle() : c.lerp(new THREE.Color('#000000'), -amt).getStyle()
}

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  draw(cv.getContext('2d')!)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function boardTex(text: string, opts: { bg?: string; fg?: string; border?: string; font?: string; w?: number; h?: number } = {}) {
  const w = opts.w ?? 512
  const h = opts.h ?? 96
  return canvasTex(w, h, (c) => {
    c.fillStyle = opts.border ?? '#f4a6c8'
    c.fillRect(0, 0, w, h)
    c.fillStyle = opts.bg ?? '#ffffff'
    c.fillRect(h * 0.16, h * 0.16, w - h * 0.32, h - h * 0.32)
    c.fillStyle = opts.fg ?? '#1b1b1f'
    c.font = opts.font ?? `600 ${h * 0.42}px Georgia, serif`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(text, w / 2, h / 2 + 2)
  })
}

/** Station board in the line's colour, with the local-language name above the English, as on the real boards. */
function bilingualTex(local: string, en: string, bg = LINE.soft) {
  const w = Math.max(512, Math.max(local.length * 26, en.length * 24) + 80)
  const h = 200
  return canvasTex(w, h, (c) => {
    c.fillStyle = bg
    c.fillRect(0, 0, w, h)
    const box = (y: number, text: string, font: string) => {
      c.fillStyle = '#ffffff'
      c.beginPath()
      c.roundRect(18, y, w - 36, 76, 12)
      c.fill()
      c.fillStyle = '#111'
      c.font = font
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(text, w / 2, y + 40)
    }
    box(16, local, `700 40px ${CITY.font}`)
    box(108, en, '600 40px Georgia, serif')
  })
}

/** A unit-high column of radius r with vertical flutes all round, standing on y = 0 (scale y for height). */
function fluted(r: number, flutes: number) {
  const g = new THREE.CylinderGeometry(r, r, 1, flutes * 4, 1, true).translate(0, 0.5, 0)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const z = p.getZ(i)
    const k = 1 - 0.07 * (0.5 - 0.5 * Math.cos(Math.atan2(z, x) * flutes))
    p.setXYZ(i, x * k, p.getY(i), z * k)
  }
  g.computeVertexNormals()
  return g
}

/** Concourse glazing seen from the road: bays of glass lit warm from the ceiling, dark mullions. */
function glazingTex() {
  const t = canvasTex(128, 128, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 128)
    g.addColorStop(0, '#f4d690')
    g.addColorStop(0.4, '#a88f5e')
    g.addColorStop(1, '#4a4234')
    c.fillStyle = g
    c.fillRect(0, 0, 128, 128)
    c.fillStyle = '#fff3cf'
    c.fillRect(0, 10, 128, 5)
    c.fillStyle = '#2a2925'
    c.fillRect(0, 0, 6, 128)
    c.fillRect(64, 0, 3, 128)
    c.fillRect(0, 34, 128, 3)
  })
  t.wrapS = THREE.RepeatWrapping
  return t
}

/**
 * The big blue board on a station's street front: a white tile with a simple line mark, then the
 * Local-language name over the English in white.
 */
function streetSignTex(local: string, en: string) {
  const knFont = `700 56px ${CITY.font}`
  const enFont = '600 46px system-ui, sans-serif'
  const measure = document.createElement('canvas').getContext('2d')!
  measure.font = knFont
  const wk = measure.measureText(local).width
  measure.font = enFont
  const we = measure.measureText(en).width
  const h = 170
  const w = Math.ceil(Math.max(wk, we) + 230)
  return canvasTex(w, h, (c) => {
    c.fillStyle = '#2a62a4'
    c.fillRect(0, 0, w, h)
    c.strokeStyle = '#cfdbe9'
    c.lineWidth = 5
    c.strokeRect(5, 5, w - 10, h - 10)
    c.fillStyle = '#ffffff'
    c.fillRect(24, 25, 120, 120)
    c.strokeStyle = '#2a62a4'
    c.lineWidth = 9
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(50, 122)
    c.bezierCurveTo(62, 70, 100, 100, 118, 48)
    c.moveTo(56, 56)
    c.bezierCurveTo(82, 62, 88, 104, 120, 116)
    c.stroke()
    c.fillStyle = '#ffffff'
    c.textAlign = 'left'
    c.textBaseline = 'middle'
    c.font = knFont
    c.fillText(local, 172, 58)
    c.font = enFont
    c.fillText(en, 172, 124)
  })
}

/** Blue platform-number board: local word for Platform / Platform with a big number. */
const platformTexCache = new Map<string, THREE.CanvasTexture>()
function platformTex(n: number) {
  let t = platformTexCache.get(`${CITY.id}:${n}`)
  if (t) return t
  t = canvasTex(256, 128, (c) => {
    c.fillStyle = '#1f4f9c'
    c.fillRect(0, 0, 256, 128)
    c.strokeStyle = '#ffffff'
    c.lineWidth = 4
    c.strokeRect(6, 6, 244, 116)
    c.fillStyle = '#ffffff'
    c.textBaseline = 'middle'
    c.font = `700 22px ${CITY.font}`
    c.fillText(CITY.text.platform, 18, 44)
    c.font = '600 22px system-ui, sans-serif'
    c.fillText('Platform', 18, 86)
    c.font = '800 84px system-ui, sans-serif'
    c.textAlign = 'right'
    c.fillText(String(n), 238, 68)
  })
  platformTexCache.set(`${CITY.id}:${n}`, t)
  return t
}

/** Polished grey granite for the platform floors. */
function graniteTex() {
  const t = canvasTex(256, 256, (c) => {
    c.fillStyle = '#9fa3a8'
    c.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 3500; i++) {
      const v = 120 + Math.random() * 110
      c.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + Math.random() * 0.5})`
      c.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2)
    }
    c.strokeStyle = 'rgba(70,74,80,0.35)'
    c.lineWidth = 1
    c.strokeRect(0.5, 0.5, 255, 255) // tile joints
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(4, 70)
  return t
}

// ---------------------------------------------------------------- underground station textures
// (after the Purple Line's underground stations: Cubbon Park, Vidhana Soudha, Majestic, City Railway Station)


/** Speckled granite in the given base colour (the warm beige of the underground floors, the pinkish skirting) */
function speckleTex(base: string, rx = 1, ry = 1) {
  const t = canvasTex(256, 256, (c) => {
    c.fillStyle = base
    c.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 4200; i++) {
      const r = Math.random()
      const a = 0.25 + Math.random() * 0.5
      c.fillStyle = r < 0.4 ? `rgba(122,88,72,${a})` : r < 0.75 ? `rgba(248,240,228,${a})` : `rgba(55,48,46,${a})`
      c.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2)
    }
    c.strokeStyle = 'rgba(110,92,80,0.35)'
    c.strokeRect(0.5, 0.5, 255, 255)
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(rx, ry)
  return t
}

/** Bare grey concrete with water streaks: the trackside walls and the running tunnels */
function concreteTex() {
  const t = canvasTex(256, 256, (c) => {
    c.fillStyle = '#8f9195'
    c.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 2500; i++) {
      const v = 110 + Math.random() * 60
      c.fillStyle = `rgba(${v},${v},${v + 3},${0.2 + Math.random() * 0.3})`
      c.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 3, 2 + Math.random() * 3)
    }
    for (let i = 0; i < 14; i++) {
      const x = Math.random() * 256
      const g = c.createLinearGradient(0, 0, 0, 256)
      g.addColorStop(0, 'rgba(60,62,66,0.25)')
      g.addColorStop(1, 'rgba(60,62,66,0)')
      c.fillStyle = g
      c.fillRect(x, 0, 3 + Math.random() * 10, 120 + Math.random() * 136)
    }
    c.fillStyle = 'rgba(70,72,76,0.4)'
    c.fillRect(0, 0, 256, 2) // shutter joints
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** Off-white ceiling tiles over the platforms (0.6 m squares) */
function ceilingTileTex() {
  const t = canvasTex(64, 64, (c) => {
    c.fillStyle = '#e9e9e4'
    c.fillRect(0, 0, 64, 64)
    c.fillStyle = 'rgba(0,0,0,0.05)'
    for (let i = 0; i < 120; i++) c.fillRect(Math.random() * 64, Math.random() * 64, 1, 1)
    c.strokeStyle = '#a9abad'
    c.lineWidth = 2
    c.strokeRect(0, 0, 64, 64)
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** The concourse's slatted metal ceiling: pale slats across the hall with dark gaps */
function slatTex() {
  const t = canvasTex(64, 64, (c) => {
    c.fillStyle = '#d6d8da'
    c.fillRect(0, 0, 64, 64)
    c.fillStyle = '#5c6066'
    c.fillRect(0, 0, 64, 7)
    c.fillStyle = 'rgba(255,255,255,0.5)'
    c.fillRect(0, 8, 64, 3)
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** A kolam drawn in white on navy: dots in a grid with loops round them, as on the station panels */
function kolamTex(w = 512, h = 160) {
  return canvasTex(w, h, (c) => {
    c.fillStyle = '#2c2f72'
    c.fillRect(0, 0, w, h)
    const S = 32
    c.strokeStyle = 'rgba(235,236,250,0.9)'
    c.fillStyle = 'rgba(235,236,250,0.9)'
    c.lineWidth = 2
    for (let y = S / 2, j = 0; y < h; y += S, j++)
      for (let x = S / 2, i = 0; x < w; x += S, i++) {
        c.beginPath()
        c.arc(x, y, 2.4, 0, Math.PI * 2)
        c.fill()
        c.beginPath()
        c.ellipse(x, y, S * 0.62, S * 0.24, (i + j) % 2 ? Math.PI / 4 : -Math.PI / 4, 0, Math.PI * 2)
        c.stroke()
        if ((i * 3 + j) % 4 === 0) {
          c.beginPath()
          c.arc(x + S / 2, y + S / 2, S * 0.28, 0, Math.PI * 2)
          c.stroke()
        }
      }
  })
}

/** Painted on the yellow platform edge, in red: "please mind the gap" */
function gapTex() {
  const t = canvasTex(1024, 64, (c) => {
    c.fillStyle = '#f2b81b'
    c.fillRect(0, 0, 1024, 64)
    c.fillStyle = '#d2373c'
    c.font = `700 40px ${CITY.font}`
    c.textBaseline = 'middle'
    c.fillText(CITY.text.mindGap, 60, 34)
  })
  t.wrapS = THREE.RepeatWrapping
  return t
}

/** Orange sticker on the third rail's cover */
function dangerTex() {
  return canvasTex(512, 48, (c) => {
    c.fillStyle = '#f39a1e'
    c.fillRect(0, 0, 512, 48)
    c.strokeStyle = '#222'
    c.lineWidth = 3
    c.beginPath()
    c.moveTo(14, 40)
    c.lineTo(30, 8)
    c.lineTo(46, 40)
    c.closePath()
    c.stroke()
    c.fillStyle = '#111'
    c.font = '700 22px system-ui, sans-serif'
    c.textBaseline = 'middle'
    c.fillText('DANGER, HIGH VOLTAGE, KEEP OFF THE TRACKS', 58, 25)
  })
}

/** "← (1) Towards Chennai Airport": the navy direction boards over the stairs, platform number on the line's colour */
function directionTex(num: number, local: string, en: string, arrowLeft: boolean) {
  const localT = CITY.text.towards(local)
  const enT = `Towards ${en}`
  const m = document.createElement('canvas').getContext('2d')!
  m.font = `700 44px ${CITY.font}`
  const wk = m.measureText(localT).width
  m.font = '600 40px system-ui, sans-serif'
  const we = m.measureText(enT).width
  const w = Math.ceil(Math.max(wk, we) + 360)
  const h = 170
  return canvasTex(w, h, (c) => {
    c.fillStyle = '#23255a'
    c.fillRect(0, 0, w, h)
    c.strokeStyle = '#11122e'
    c.lineWidth = 6
    c.strokeRect(3, 3, w - 6, h - 6)
    // number panel
    const nx = arrowLeft ? 120 : w - 250
    c.fillStyle = LINE.accent
    c.fillRect(nx, 10, 130, h - 20)
    c.strokeStyle = '#fff'
    c.lineWidth = 5
    c.beginPath()
    c.arc(nx + 65, 66, 40, 0, Math.PI * 2)
    c.stroke()
    c.fillStyle = '#fff'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = '700 52px system-ui, sans-serif'
    c.fillText(String(num), nx + 65, 69)
    c.font = `600 18px ${CITY.font}`
    c.fillText(CITY.text.platform, nx + 65, 124)
    c.font = '600 18px system-ui, sans-serif'
    c.fillText('Platform', nx + 65, 146)
    // arrow
    const ax = arrowLeft ? 60 : w - 60
    const d = arrowLeft ? -1 : 1
    c.lineWidth = 12
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(ax - d * 36, 85)
    c.lineTo(ax + d * 30, 85)
    c.moveTo(ax + d * 4, 58)
    c.lineTo(ax + d * 32, 85)
    c.lineTo(ax + d * 4, 112)
    c.stroke()
    // names
    const tx = arrowLeft ? 280 : 40
    c.textAlign = 'left'
    c.font = `700 44px ${CITY.font}`
    c.fillText(localT, tx, 58)
    c.font = '600 40px system-ui, sans-serif'
    c.fillText(enT, tx, 122)
  })
}

/** Small hanging platform-number sign: the number in a ring on the line's colour, navy below */
function hangingNumberTex(num: number) {
  return canvasTex(160, 240, (c) => {
    c.fillStyle = '#c9c4cc'
    c.fillRect(0, 0, 160, 240)
    c.fillStyle = LINE.accent
    c.fillRect(8, 8, 144, 140)
    c.fillStyle = '#23255a'
    c.fillRect(8, 148, 144, 84)
    c.strokeStyle = '#fff'
    c.lineWidth = 6
    c.beginPath()
    c.arc(80, 78, 46, 0, Math.PI * 2)
    c.stroke()
    c.fillStyle = '#fff'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = '700 60px system-ui, sans-serif'
    c.fillText(String(num), 80, 82)
    c.font = `600 20px ${CITY.font}`
    c.fillText(CITY.text.platform, 80, 176)
    c.font = '600 20px system-ui, sans-serif'
    c.fillText('Platform', 80, 208)
  })
}

/** Train indicator on the platform: grey case, black face, destination and minutes in green */
function indicatorTex(local: string, mins: number) {
  return canvasTex(512, 220, (c) => {
    c.fillStyle = '#dadcdd'
    c.fillRect(0, 0, 512, 220)
    c.fillStyle = '#333'
    c.font = `600 16px ${CITY.font}`
    c.fillText(CITY.text.towardsWord, 30, 24)
    c.fillText(CITY.text.time, 430, 24)
    c.fillStyle = '#101211'
    c.fillRect(22, 34, 468, 150)
    c.fillStyle = '#b8f25c'
    c.font = `700 30px ${CITY.font}`
    c.textBaseline = 'middle'
    c.fillText(local, 38, 76)
    c.font = '700 34px ui-monospace, Menlo, monospace'
    c.textAlign = 'right'
    c.fillText(`:${String(mins).padStart(2, '0')}`, 474, 76)
    c.textAlign = 'left'
    c.font = `600 22px ${CITY.font}`
    c.fillText(CITY.text.welcome, 38, 140)
    c.fillStyle = '#333'
    c.font = '600 16px Georgia, serif'
    c.textBaseline = 'alphabetic'
    c.fillText('Towards', 30, 208)
    c.fillText('Time', 430, 208)
  })
}

/** Red "Emergency train stop" board, with an arrow towards the stop plunger */
function emergencyTex(arrowLeft: boolean) {
  return canvasTex(512, 140, (c) => {
    c.fillStyle = '#e2342c'
    c.fillRect(0, 0, 512, 140)
    c.strokeStyle = '#fff'
    c.lineWidth = 4
    c.strokeRect(6, 6, 500, 128)
    c.fillStyle = '#fff'
    c.textBaseline = 'middle'
    const x = arrowLeft ? 120 : 26
    c.font = `700 34px ${CITY.font}`
    c.fillText(CITY.text.emergencyStop, x, 48)
    c.font = '600 30px system-ui, sans-serif'
    c.fillText('Emergency train stop', x, 100)
    const ax = arrowLeft ? 56 : 456
    const d = arrowLeft ? -1 : 1
    c.lineWidth = 10
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(ax - d * 30, 72)
    c.lineTo(ax + d * 26, 72)
    c.moveTo(ax + d * 2, 48)
    c.lineTo(ax + d * 28, 72)
    c.lineTo(ax + d * 2, 96)
    c.stroke()
  })
}

/** Chainage plate on the trackside wall: kilometres over metres */
function chainageTex(km: number, m: number) {
  return canvasTex(64, 96, (c) => {
    c.fillStyle = '#f4f4f0'
    c.fillRect(0, 0, 64, 96)
    c.strokeStyle = '#222'
    c.lineWidth = 3
    c.strokeRect(2, 2, 60, 92)
    c.fillStyle = '#111'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = '700 30px system-ui, sans-serif'
    c.fillText(String(km), 32, 28)
    c.fillText(String(m).padStart(3, '0'), 32, 68)
  })
}

/** Sign with an arrow, local language over English, on navy (Way out, Customer Care) */
function navySignTex(local: string, en: string, arrow: '' | '↑' = '') {
  return canvasTex(512, 150, (c) => {
    c.fillStyle = '#23255a'
    c.fillRect(0, 0, 512, 150)
    c.fillStyle = '#fff'
    c.textBaseline = 'middle'
    const x = arrow ? 120 : 30
    if (arrow) {
      c.font = '800 96px system-ui, sans-serif'
      c.textAlign = 'center'
      c.fillText(arrow, 60, 80)
      c.textAlign = 'left'
    }
    c.font = `700 40px ${CITY.font}`
    c.fillText(local, x, 48)
    c.font = '600 38px system-ui, sans-serif'
    c.fillText(en, x, 108)
  })
}

/** Scale a geometry's texture coordinates, so a tiling texture keeps its size on big surfaces */
function uvScale<T extends THREE.BufferGeometry>(g: T, su: number, sv: number): T {
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv)
  return g
}

function carShape(nose: Nose) {
  const s = new THREE.Shape()
  const L = CAR_LEN
  const t = TOP
  const b = BOTTOM
  const r = 0.3
  s.moveTo(nose === 'rear' ? 1.7 : r, t)
  if (nose === 'front') {
    s.lineTo(L - 1.7, t)
    s.quadraticCurveTo(L - 0.5, t - 0.15, L - 0.15, t - 1.9)
    s.quadraticCurveTo(L + 0.05, b + 0.9, L - 0.05, b + 0.3)
    s.quadraticCurveTo(L - 0.2, b, L - 0.6, b)
  } else {
    s.lineTo(L - r, t)
    s.quadraticCurveTo(L, t, L, t - r)
    s.lineTo(L, b + r)
    s.quadraticCurveTo(L, b, L - r, b)
  }
  if (nose === 'rear') {
    s.lineTo(0.6, b)
    s.quadraticCurveTo(0.2, b, 0.05, b + 0.3)
    s.quadraticCurveTo(-0.05, b + 0.9, 0.15, t - 1.9)
    s.quadraticCurveTo(0.5, t - 0.15, 1.7, t)
  } else {
    s.lineTo(r, b)
    s.quadraticCurveTo(0, b, 0, b + r)
    s.lineTo(0, t - r)
    s.quadraticCurveTo(0, t, r, t)
  }
  return s
}

const NOSE_LEN = 2.6 // how far back from the tip the cab end starts to round in

/**
 * Rounds a cab end in plan view (the body pinches in towards the tip, more at roof and skirt
 * than at the waist) and splits the forward-facing nose surface into its own material group
 * with front-on UVs, so the painted nose (mask, windscreen, LED, lamps) lands where it should.
 * Groups out: 0 = car sides, 1 = roof/floor/ends, 2 = nose face.
 */
function shapeCabEnd(src: THREE.BufferGeometry, nose: Nose): THREE.BufferGeometry {
  if (nose === 'none') return src
  const front = nose === 'front'
  const pos = src.getAttribute('position') as THREE.BufferAttribute
  const z0 = new Float32Array(pos.count)
  const yMid = (BOTTOM + TOP) / 2
  const yHalf = (TOP - BOTTOM) / 2
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    z0[i] = z
    const f = Math.max(0, Math.min(1, front ? (u - (CAR_LEN - NOSE_LEN)) / NOSE_LEN : (NOSE_LEN - u) / NOSE_LEN))
    const h = Math.max(-1, Math.min(1, (y - yMid) / yHalf))
    pos.setZ(i, z * (1 - (0.2 * f * f + 0.14 * f * f * h * h)))
  }

  // classify the triangles of the "sides" group (everything but the two car-side faces)
  const groups = src.groups
  const caps = groups[0]
  const walls = groups[1]
  const shell: number[] = []
  const face: number[] = []
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  for (let t = walls.start; t < walls.start + walls.count; t += 3) {
    a.fromBufferAttribute(pos, t)
    b.fromBufferAttribute(pos, t + 1)
    c.fromBufferAttribute(pos, t + 2)
    const n = new THREE.Vector3().subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)).normalize()
    const cu = (a.x + b.x + c.x) / 3
    const isNose = front ? cu > CAR_LEN - 2.0 && n.x > 0.2 : cu < 2.0 && n.x < -0.2
    ;(isNose ? face : shell).push(t)
  }

  // rebuild as a non-indexed geometry in group order: sides, shell, nose
  const order: number[] = []
  for (let t = caps.start; t < caps.start + caps.count; t += 3) order.push(t)
  const nShell = shell.length
  order.push(...shell, ...face)
  const uvSrc = src.getAttribute('uv') as THREE.BufferAttribute
  const P = new Float32Array(order.length * 9)
  const UV = new Float32Array(order.length * 6)
  order.forEach((t, k) => {
    const isFace = k >= caps.count / 3 + nShell
    for (let j = 0; j < 3; j++) {
      const v = t + j
      P.set([pos.getX(v), pos.getY(v), pos.getZ(v)], k * 9 + j * 3)
      if (isFace) {
        // front-on projection: across the width, and up the height of the body
        const across = 0.5 + ((front ? -1 : 1) * z0[v]) / WIDTH
        UV.set([across, (pos.getY(v) - BOTTOM) / (TOP - BOTTOM)], k * 6 + j * 2)
      } else UV.set([uvSrc.getX(v), uvSrc.getY(v)], k * 6 + j * 2)
    }
  })
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(P, 3))
  out.setAttribute('uv', new THREE.BufferAttribute(UV, 2))
  const capTris = caps.count / 3
  out.addGroup(0, capTris * 3, 0)
  out.addGroup(capTris * 3, nShell * 3, 1)
  out.addGroup((capTris + nShell) * 3, face.length * 3, 2)
  out.computeVertexNormals()
  src.dispose()
  return out
}

/**
 * The painted cab end of Mumbai Metro's trains, seen head-on: a glossy nose in the line's colour, one
 * big black windscreen with the orange LED destination display behind its top edge, a round "M"
 * between two black lamp clusters, and a dark grey skirt and anticlimber.
 * Returns the colour map and an emissive map (LED glow).
 */
function noseTextures(dest: string, num: string) {
  let text = dest
  const pal = paint
  const S = 512
  const X = (f: number) => f * S
  const Y = (y: number) => ((TOP - y) / (TOP - BOTTOM)) * S
  const ledRect = [X(0.25), Y(3.7), X(0.5), Y(3.48) - Y(3.7)] as const
  const base = (c: CanvasRenderingContext2D) => {
    // glossy blue all over, lighter down the middle where the nose bulges towards you
    const body = c.createLinearGradient(0, 0, S, 0)
    body.addColorStop(0, shade(pal.livery, -0.28))
    body.addColorStop(0.5, shade(pal.livery, 0.18))
    body.addColorStop(1, shade(pal.livery, -0.28))
    c.fillStyle = body
    c.fillRect(0, 0, S, S)
    const sheen = c.createLinearGradient(0, Y(TOP), 0, Y(1.2))
    sheen.addColorStop(0, 'rgba(255,255,255,0.18)')
    sheen.addColorStop(0.5, 'rgba(255,255,255,0)')
    sheen.addColorStop(1, 'rgba(0,0,0,0.15)')
    c.fillStyle = sheen
    c.fillRect(0, 0, S, S)

    // the big windscreen: a black frame that wraps right across, glass inside it
    c.fillStyle = '#0c0e12'
    c.beginPath()
    c.moveTo(X(0.07), Y(3.86))
    c.quadraticCurveTo(X(0.5), Y(3.96), X(0.93), Y(3.86))
    c.bezierCurveTo(X(0.95), Y(3.1), X(0.92), Y(2.55), X(0.86), Y(2.3))
    c.quadraticCurveTo(X(0.5), Y(2.22), X(0.14), Y(2.3))
    c.bezierCurveTo(X(0.08), Y(2.55), X(0.05), Y(3.1), X(0.07), Y(3.86))
    c.fill()
    const g = c.createLinearGradient(0, Y(3.8), 0, Y(2.35))
    g.addColorStop(0, '#3e4f63')
    g.addColorStop(0.3, '#222c38')
    g.addColorStop(1, '#12171e')
    c.fillStyle = g
    c.beginPath()
    c.moveTo(X(0.1), Y(3.4))
    c.lineTo(X(0.9), Y(3.4))
    c.bezierCurveTo(X(0.91), Y(2.9), X(0.88), Y(2.55), X(0.84), Y(2.38))
    c.quadraticCurveTo(X(0.5), Y(2.31), X(0.16), Y(2.38))
    c.bezierCurveTo(X(0.12), Y(2.55), X(0.09), Y(2.9), X(0.1), Y(3.4))
    c.fill()
    c.fillStyle = 'rgba(255,255,255,0.1)'
    c.beginPath()
    c.moveTo(X(0.16), Y(3.38))
    c.lineTo(X(0.32), Y(3.38))
    c.lineTo(X(0.2), Y(2.42))
    c.lineTo(X(0.13), Y(2.8))
    c.fill()
    // wipers parked along the bottom of the glass
    c.strokeStyle = '#050608'
    c.lineWidth = 5
    for (const [x0, x1] of [
      [0.3, 0.5],
      [0.55, 0.75],
    ]) {
      c.beginPath()
      c.moveTo(X(x0), Y(2.4))
      c.lineTo(X(x1), Y(2.46))
      c.stroke()
    }

    // LED destination display behind the top of the glass
    c.fillStyle = '#050505'
    c.fillRect(...ledRect)

    // lamp clusters: black, swept up and in from the lower corners
    c.fillStyle = '#121418'
    for (const side of [-1, 1]) {
      const x = (f: number) => X(0.5 + side * (f - 0.5))
      c.beginPath()
      c.moveTo(x(0.06), Y(1.3))
      c.lineTo(x(0.06), Y(1.62))
      c.quadraticCurveTo(x(0.2), Y(1.95), x(0.38), Y(1.88))
      c.lineTo(x(0.38), Y(1.58))
      c.quadraticCurveTo(x(0.3), Y(1.3), x(0.06), Y(1.3))
      c.fill()
      // the round lamps in a row
      for (const f of [0.14, 0.22, 0.3]) {
        c.fillStyle = '#d9dde2'
        c.beginPath()
        c.arc(x(f), Y(1.6), 10, 0, Math.PI * 2)
        c.fill()
        c.fillStyle = '#121418'
      }
    }

    // the emblem in the middle: a white disc with an M, ringed in silver
    const ex = X(0.5)
    const ey = Y(1.72)
    c.strokeStyle = '#dfe4ea'
    c.lineWidth = 4
    c.beginPath()
    c.arc(ex, ey, 22, 0, Math.PI * 2)
    c.stroke()
    c.fillStyle = '#ffffff'
    c.fill()
    c.strokeStyle = '#1f7a45'
    c.lineWidth = 5
    c.lineJoin = 'round'
    c.beginPath()
    c.moveTo(ex - 11, ey + 10)
    c.lineTo(ex - 11, ey - 9)
    c.lineTo(ex, ey + 4)
    c.lineTo(ex + 11, ey - 9)
    c.lineTo(ex + 11, ey + 10)
    c.stroke()

    // the train's number, small, in white beside the emblem
    c.fillStyle = pal.ink
    c.font = '800 18px system-ui, sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(num, X(0.5), Y(2.08))
    c.textAlign = 'left'
    c.textBaseline = 'alphabetic'

    // skirt / anticlimber: dark grey, with a darker grille
    c.fillStyle = '#3a3e45'
    c.fillRect(0, Y(1.18), S, S)
    c.fillStyle = '#25282d'
    for (let x = 40; x < S - 30; x += 36) c.fillRect(x, Y(1.12), 22, 12)
    c.fillRect(X(0.4), Y(1.05), X(0.2), 18)
  }
  const map = canvasTex(S, S, base)
  const ledText = (c: CanvasRenderingContext2D) => {
    c.save()
    c.beginPath()
    c.rect(...ledRect)
    c.clip()
    c.fillStyle = '#ff9a1f'
    c.font = `700 20px ${CITY.font}`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(text, ledRect[0] + ledRect[2] / 2, ledRect[1] + ledRect[3] / 2 + 1, ledRect[2] - 8)
    // dot-matrix look
    c.fillStyle = 'rgba(0,0,0,0.45)'
    for (let x = ledRect[0]; x < ledRect[0] + ledRect[2]; x += 3) c.fillRect(x, ledRect[1], 1, ledRect[3])
    c.restore()
  }
  ledText((map.image as HTMLCanvasElement).getContext('2d')!)
  map.needsUpdate = true
  const glow = canvasTex(S, S, (c) => {
    c.fillStyle = '#000'
    c.fillRect(0, 0, S, S)
    ledText(c)
  })
  /** Change what the LED destination display shows */
  const setDest = (t: string) => {
    text = t
    const mc = (map.image as HTMLCanvasElement).getContext('2d')!
    base(mc)
    ledText(mc)
    map.needsUpdate = true
    const gc = (glow.image as HTMLCanvasElement).getContext('2d')!
    gc.fillStyle = '#000'
    gc.fillRect(0, 0, S, S)
    ledText(gc)
    glow.needsUpdate = true
  }
  return { map, glow, setDest }
}

/**
 * Splits the two car-side faces (group 0) into the left side (local z < 0, the platform side)
 * and the right side, so only the platform-side doors open. Groups out: 0 = left side,
 * 1 = right side, then the original groups 1.. shifted up by one.
 */
function splitSides(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = src.getAttribute('position') as THREE.BufferAttribute
  const buckets: number[][] = src.groups.map(() => [])
  const right: number[] = []
  src.groups.forEach((gr, gi) => {
    for (let t = gr.start; t < gr.start + gr.count; t += 3) {
      const cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3
      if (gi === 0 && cz > 0) right.push(t)
      else buckets[gi].push(t)
    }
  })
  const lists = [buckets[0], right, ...buckets.slice(1)]
  const out = new THREE.BufferGeometry()
  for (const [name, attr] of Object.entries(src.attributes) as [string, THREE.BufferAttribute][]) {
    const n = attr.itemSize
    const arr = new Float32Array(pos.count * n)
    let k = 0
    for (const list of lists) for (const t of list) for (let j = 0; j < 3; j++, k++) for (let c = 0; c < n; c++) arr[k * n + c] = attr.array[(t + j) * n + c]
    out.setAttribute(name, new THREE.BufferAttribute(arr, n))
  }
  let start = 0
  lists.forEach((list, mi) => {
    out.addGroup(start, list.length * 3, mi)
    start += list.length * 3
  })
  src.dispose()
  return out
}

/** One side of a car, painted for the city's trains */
/**
 * Paints one side of a car: livery, windows, doors, cab glass and the train number.
 * The left side's texture is seen from behind, so its number is painted mirrored to read right.
 */
function drawCarSide(c: CanvasRenderingContext2D, nose: Nose, doorT: number, seed: number, num: string, mirror: boolean) {
  const P = (u: number) => (u - TU0) * TS
  const Q = (y: number) => (TY1 - y) * TS
  const W = c.canvas.width
  const L = CAR_LEN
  const rnd = mulberry(seed)

  // a plain silver body
  const stripe = paint.livery
  const body = c.createLinearGradient(0, Q(TOP), 0, Q(BOTTOM))
  body.addColorStop(0, '#dfe2e6')
  body.addColorStop(0.5, '#c8ccd1')
  body.addColorStop(1, '#a9aeb4')
  c.fillStyle = body
  c.fillRect(0, 0, W, c.canvas.height)
  c.fillStyle = 'rgba(255,255,255,0.05)'
  for (let y = 0; y < c.canvas.height; y += 3) c.fillRect(0, y, W, 1)

  // windows: tinted glass in black frames between the doors, with passengers inside
  const glass = c.createLinearGradient(0, Q(3.4), 0, Q(2.15))
  glass.addColorStop(0, '#26303a')
  glass.addColorStop(1, '#3a4652')
  const panes: [number, number][] = []
  let from = 0.4
  for (const d of DOOR_OFFSETS) {
    panes.push([from, d - 0.95])
    from = d + 0.95
  }
  panes.push([from, L - 0.4])
  for (const [a, b] of panes) {
    if (b - a < 0.6) continue
    c.fillStyle = '#121418'
    c.beginPath()
    c.roundRect(P(a), Q(3.48), (b - a) * TS, 1.4 * TS, 0.12 * TS)
    c.fill()
    c.fillStyle = glass
    c.beginPath()
    c.roundRect(P(a + 0.08), Q(3.4), (b - a - 0.16) * TS, 1.25 * TS, 0.08 * TS)
    c.fill()
  }
  c.fillStyle = 'rgba(14,12,18,0.6)'
  for (let j = 0; j < 12; j++) {
    const hx = P(1.5 + rnd() * (L - 3))
    if (DOOR_OFFSETS.some((d) => Math.abs(P(d) - hx) < 0.95 * TS)) continue
    const hy = Q(2.15 + 0.35 + rnd() * 0.3)
    c.beginPath()
    c.arc(hx, hy - 0.3 * TS, 0.17 * TS, 0, Math.PI * 2)
    c.fill()
    c.fillRect(hx - 0.26 * TS, hy - 0.12 * TS, 0.52 * TS, Q(2.15) - hy + 0.12 * TS)
  }
  // livery: the blue cant rail along the roof edge, and a slim stripe at the waist
  const band = 0.13
  c.fillStyle = stripe
  c.fillRect(0, Q(TOP), W, (TOP - 3.66) * TS)
  c.fillRect(0, Q(2.0), W, band * TS)
  // sliding doors: champagne leaves, tall dark windows, black edge seals, the stripe running across
  const o = 0.68 * doorT
  for (const d of DOOR_OFFSETS) {
    c.fillStyle = '#121216'
    c.fillRect(P(d - 0.72), Q(3.55), 1.44 * TS, 2.55 * TS) // the opening (dark when open)
    for (const l of [d - 0.7 - o, d + o]) {
      const leaf = c.createLinearGradient(0, Q(3.55), 0, Q(1.0))
      leaf.addColorStop(0, '#d6d9dd')
      leaf.addColorStop(1, '#b0b4ba')
      c.fillStyle = leaf
      c.fillRect(P(l), Q(3.55), 0.7 * TS, 2.55 * TS)
      c.fillStyle = stripe
      c.fillRect(P(l), Q(2.0), 0.7 * TS, band * TS)
      // tall narrow window with rounded corners
      const wx = P(l + 0.16)
      const wy = Q(3.35)
      const ww = 0.38 * TS
      const wh = 1.2 * TS
      c.fillStyle = '#2a333d'
      c.beginPath()
      c.roundRect(wx, wy, ww, wh, 0.1 * TS)
      c.fill()
      c.strokeStyle = '#0d0d10'
      c.lineWidth = 2
      c.stroke()
      c.fillStyle = '#0d0d10'
      c.fillRect(l < d ? P(l + 0.64) : P(l), Q(3.55), 0.06 * TS, 2.55 * TS) // rubber seal on the meeting edge
    }
    c.strokeStyle = '#3a3c40'
    c.lineWidth = 3
    c.strokeRect(P(d - 0.72), Q(3.55), 1.44 * TS, 2.55 * TS)
  }

  // cab end: the blue of the nose wraps back along the side, raked forward at the top, with the
  // driver's side window in black
  const cab = (end: number, s: 1 | -1) => {
    c.fillStyle = paint.livery
    c.beginPath()
    c.moveTo(P(end - s * 2.45), Q(TOP))
    c.lineTo(P(end + s * 0.6), Q(TOP))
    c.lineTo(P(end + s * 0.6), Q(BOTTOM))
    c.lineTo(P(end - s * 1.75), Q(BOTTOM))
    c.quadraticCurveTo(P(end - s * 2.3), Q(2.2), P(end - s * 2.45), Q(TOP))
    c.fill()
    c.fillStyle = '#0f1216'
    c.beginPath()
    c.moveTo(P(end - s * 2.05), Q(TOP - 0.42))
    c.lineTo(P(end - s * 1.2), Q(TOP - 0.36))
    c.quadraticCurveTo(P(end - s * 0.5), Q(TOP - 0.7), P(end - s * 0.25), Q(TOP - 1.75))
    c.lineTo(P(end - s * 1.95), Q(TOP - 1.75))
    c.closePath()
    c.fill()
    // dark skirt under the cab
    c.fillStyle = '#3a3e45'
    c.fillRect(Math.min(P(end - s * 1.7), P(end + s * 0.6)), Q(1.18), 2.3 * TS, (1.18 - BOTTOM + 0.3) * TS)
  }
  if (nose === 'front') cab(L, 1)
  if (nose === 'rear') cab(0, -1)

  // train number on the body under the windows, in the two gaps between doors
  c.fillStyle = '#3a3a3e'
  c.font = `800 ${Math.round(0.22 * TS)}px system-ui, sans-serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  for (const u of [5.9, 16.1]) {
    c.save()
    c.translate(P(u), Q(1.72))
    if (mirror) c.scale(-1, 1)
    c.fillText(num, 0, 0)
    c.restore()
  }
  c.textAlign = 'left'
  c.textBaseline = 'alphabetic'
}

/** How shiny each part of a painted car side is, read off the paintwork: dark glass is smooth, the body brushed steel or paint */
function glossCanvas(src: HTMLCanvasElement) {
  const cv = document.createElement('canvas')
  cv.width = src.width
  cv.height = src.height
  const c = cv.getContext('2d')!
  const img = src.getContext('2d')!.getImageData(0, 0, src.width, src.height)
  const d = img.data
    for (let i = 0; i < d.length; i += 4) {
    const glass = Math.max(d[i], d[i + 1], d[i + 2]) < 96
    d[i + 1] = glass ? 14 : 105 // roughness
    d[i + 2] = glass ? 90 : 175 // metalness
  }
  c.putImageData(img, 0, 0)
  return cv
}

interface Car {
  canvas: HTMLCanvasElement
  tex: THREE.CanvasTexture
  nose: Nose
  seed: number
  num: string
}

interface TrainModel {
  /** The train's unique number, e.g. AB2204 */
  num: string
  group: THREE.Group
  cars: Car[]
  /** All but Mumbai Metro's trains are modelled instead of painted: their cars, for the doors and the inside view */
  modelled: MetroCar[]
  frontLamp: THREE.MeshStandardMaterial
  rearLamp: THREE.MeshStandardMaterial
  doorT: number
  /** What the LED destination displays on both cab ends show */
  setDest: (t: string) => void
}

/** The jointed co-driver figure and where it is looking */
interface CoDriver {
  root: THREE.Group
  spine: THREE.Group
  chest: THREE.Group
  neck: THREE.Group
  head: THREE.Group
  lids: THREE.Mesh[]
  L: { sh: THREE.Group; el: THREE.Group; wr: THREE.Group }
  R: { sh: THREE.Group; el: THREE.Group; wr: THREE.Group }
  yaw: number
  pitch: number
  tYaw: number
  tPitch: number
  /** seconds until a new place to look */
  next: number
  /** seconds until the next blink (negative while the eyes are shut) */
  blink: number
  /** seconds left of checking the watch */
  watch: number
}

interface SignalModel {
  red: THREE.MeshStandardMaterial
  green: THREE.MeshStandardMaterial
}

export class World3D {
  readonly renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(55, 1, 0.1, 2500)
  private sun!: THREE.DirectionalLight
  private hemi!: THREE.HemisphereLight
  private env!: THREE.WebGLRenderTarget
  private frame!: FrameRenderer
  private quality: Quality
  private metro: MetroFactory | null = null
  private boats: BoatFactory | null = null
  /** The boats' wakes, ours first: they show with speed */
  private wakes: THREE.MeshBasicMaterial[] = []
  private water: Water | null = null
  private indoorMats = new Set<THREE.MeshStandardMaterial>()
  private glossMaps = new Map<Nose, THREE.Texture>()
  /** The line's underground stretches (line metres), clipped to the built world */
  private tun: { from: number; to: number; open0: boolean; open1: boolean }[] = []
  /** 0 out in the open, 1 deep in a tunnel (eased): dims the daylight and closes the fog in */
  private dark = 0
  private roadTex: THREE.Texture | null = null
  private train!: TrainModel
  private other!: TrainModel
  private otherZ = -1800
  private traffic: Traffic | null = null
  private signals: SignalModel[] = []
  /** platform passengers: one figure per person in view, recycled when they leave */
  private figs = new Map<Person, Figure>()
  private freeFigs: Figure[] = []
  private looks = new WeakMap<Person, Look>()
  private camOffset = new THREE.Vector3(-3.5, 12, 88)
  private lookOffset = new THREE.Vector3(0, 1.0, -45)
  private t = 0
  private rand = mulberry(7)
  camMode: CamMode = 'cab'
  private cab!: THREE.Group
  private lever!: THREE.Group
  private wiper!: THREE.Object3D
  private gaugeNeedles: THREE.Mesh[] = []
  private dmiCanvas!: HTMLCanvasElement
  private dmiTex!: THREE.CanvasTexture
  private dmiTimer = 0
  /** Driver's switches: wipers running, and headlights + cab lights on */
  wipersOn = false
  /** Our train's unique number */
  get trainNo() {
    return this.train.num
  }
  lightsOn = true
  private wipePhase = 0
  private coDriver: CoDriver | null = null
  private cabLights: { mat: THREE.MeshStandardMaterial; lamp: THREE.PointLight } | null = null
  private headBeam: THREE.SpotLight | null = null
  private yaw = 0
  private pitch = -0.07
  private turnDir = 0
  /** Orbit of the outside cameras around the middle of the train (drag) and zoom (wheel) */
  private orbitYaw = 0
  private orbitPitch = 0
  private orbitZoom = 1
  private recentering = false
  private limitFn: (g: Game) => number
  /**
   * Everything on the line (viaduct, stations, city, other trains, people, signals) lives in
   * `root`; our train stays in the scene running towards -z. Running back down the line, root is
   * turned round so the down track and its platforms come out where ours are.
   */
  private root = new THREE.Group()
  private rootDir: Dir = 1
  private signalGroup = new THREE.Group()
  private signalsFor: unknown = null
  private destKey = ''
  /** Static scenery with its extent along the line, hidden when far from the train */
  private cullables: { obj: THREE.Object3D; z0: number; z1: number; mid: THREE.Vector3; r: number; shade: { list: THREE.Object3D[]; on: boolean } }[] = []
  private carShade = new Map<MetroCar, { list: THREE.Object3D[]; on: boolean }>()
  private frustum = new THREE.Frustum()
  private viewProj = new THREE.Matrix4()
  private sphere = new THREE.Sphere()
  /** Interchange with the other line: where its viaduct crosses ours, and its train on it */
  private cross: { at: number; line: Line; deckY: number; stationU: number } | null = null
  /** Depot yards beside the line (right-hand side, beyond the road), each with its ramp */
  private depots: DepotSite[] = []
  private crossTrain: { model: TrainModel; u: number; v: number; d: 1 | -1; wait: number; dwell: number } | null = null
  private W = 1
  private H = 1

  // shared materials/geometries
  private M = {
    shell: new THREE.MeshStandardMaterial({ color: '#c8cbd0', metalness: 0.45, roughness: 0.35 }),
    dark: new THREE.MeshStandardMaterial({ color: '#2f3237', roughness: 0.8 }),
    wheel: new THREE.MeshStandardMaterial({ color: '#1b1d20', metalness: 0.6, roughness: 0.5 }),
    glass: new THREE.MeshStandardMaterial({ color: '#0f151c', metalness: 0.7, roughness: 0.08 }),
    pink: new THREE.MeshStandardMaterial({ color: LINE.accent, roughness: 0.5 }),
    concrete: new THREE.MeshStandardMaterial({ color: '#d9d4ca', roughness: 0.9 }),
    concreteDark: new THREE.MeshStandardMaterial({ color: '#bdb6aa', roughness: 0.95 }),
    rail: new THREE.MeshStandardMaterial({ color: '#8d9095', metalness: 0.8, roughness: 0.35 }),
    plinth: new THREE.MeshStandardMaterial({ color: '#8a857c', roughness: 1 }),
    platform: new THREE.MeshStandardMaterial({ map: graniteTex(), roughness: 0.18, metalness: 0.15 }),
    // a suburban platform: plain worn concrete
    platformG: new THREE.MeshStandardMaterial({ color: '#a8a296', roughness: 0.95 }),
    yellow: new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.6 }),
    // brown-painted steel trusses and a solid sheet roof, as at the Pink Line stations
    steel: new THREE.MeshStandardMaterial({ color: '#7d5e45', metalness: 0.35, roughness: 0.6 }),
    roof: new THREE.MeshStandardMaterial({ color: '#8e877e', emissive: '#3a352f', emissiveIntensity: 0.4, metalness: 0.3, roughness: 0.7, side: THREE.DoubleSide }),
    glassWall: new THREE.MeshStandardMaterial({ color: '#bcd8e6', transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.2 }),
    // street level of the elevated stations: fluted navy columns, red crossheads, cream concourse
    navy: new THREE.MeshStandardMaterial({ color: '#2b3163', roughness: 0.55, metalness: 0.1 }),
    crosshead: new THREE.MeshStandardMaterial({ color: '#b9453b', roughness: 0.85 }),
    cream: new THREE.MeshStandardMaterial({ color: '#ddca98', roughness: 0.9 }),
    creamDark: new THREE.MeshStandardMaterial({ color: '#c9b583', roughness: 0.95 }),
    green: new THREE.MeshStandardMaterial({ color: '#3f7a55', roughness: 0.8 }),
    railing: new THREE.MeshStandardMaterial({ color: '#3a3d40', metalness: 0.5, roughness: 0.5 }),
    lamp: new THREE.MeshStandardMaterial({ color: '#ffd98a', emissive: '#ffc864', emissiveIntensity: 1.6 }),
    post: new THREE.MeshStandardMaterial({ color: '#6b7076', metalness: 0.4, roughness: 0.6 }),
    skin: new THREE.MeshStandardMaterial({ color: '#8d5a3b', roughness: 0.8 }),
    // the third rail's cover, along the inside of each track
    thirdRail: new THREE.MeshStandardMaterial({ color: '#e4df3e', roughness: 0.55 }),
    // CMRL's overhead line: copper wires, blue-painted steel masts, the pantograph's grey frame
    wire: new THREE.MeshStandardMaterial({ color: '#5a4a3c', metalness: 0.7, roughness: 0.4 }),
    mast: new THREE.MeshStandardMaterial({ color: '#2f63c2', metalness: 0.3, roughness: 0.55 }),
    panto: new THREE.MeshStandardMaterial({ color: '#7b8088', metalness: 0.6, roughness: 0.4 }),
    insulator: new THREE.MeshStandardMaterial({ color: '#8a4a3a', roughness: 0.5 }),
    lime: new THREE.MeshStandardMaterial({ color: '#d4ee3c', roughness: 0.7 }),
    // underground stations
    concreteWall: new THREE.MeshStandardMaterial({ map: concreteTex(), roughness: 0.95 }),
    platformU: new THREE.MeshStandardMaterial({ map: speckleTex('#d6c0a6', 4, 70), roughness: 0.22, metalness: 0.1 }),
    terracotta: new THREE.MeshStandardMaterial({ color: '#a4553c', roughness: 0.8 }),
    wallCream: new THREE.MeshStandardMaterial({ color: '#ebe3cf', roughness: 0.85 }),
    skirting: new THREE.MeshStandardMaterial({ map: speckleTex('#b48f7f'), roughness: 0.3 }),
    ceilTile: new THREE.MeshStandardMaterial({ map: ceilingTileTex(), roughness: 0.8, side: THREE.DoubleSide }),
    slats: new THREE.MeshStandardMaterial({ map: slatTex(), roughness: 0.6, side: THREE.DoubleSide }),
    slab: new THREE.MeshStandardMaterial({ color: '#4a4c50', roughness: 0.95 }),
    stainless: new THREE.MeshStandardMaterial({ color: '#c3c7cc', metalness: 0.55, roughness: 0.28 }),
    glassRail: new THREE.MeshStandardMaterial({ color: '#cfe3e8', transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide }),
    stepDark: new THREE.MeshStandardMaterial({ color: '#3b3d41', metalness: 0.4, roughness: 0.5 }),
    handrail: new THREE.MeshStandardMaterial({ color: '#141516', roughness: 0.4 }),
    fireRed: new THREE.MeshStandardMaterial({ color: '#c62c24', roughness: 0.5 }),
    strip: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#f4f8ff', emissiveIntensity: 1.8 }),
    gateTop: new THREE.MeshStandardMaterial({ color: '#8a2f5a', roughness: 0.45 }),
    flap: new THREE.MeshStandardMaterial({ color: '#43a83f', roughness: 0.5, side: THREE.DoubleSide }),
  }

  private passenger: boolean
  private gapMat: THREE.MeshStandardMaterial | null = null
  private dangerMat: THREE.MeshStandardMaterial | null = null
  /** Platform clocks below the street, redrawn as the minute turns */
  private clocks: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; shown: string }[] = []
  private saloon: THREE.Group | null = null
  private saloonDoors: { mesh: THREE.Mesh; d: number; dir: 1 | -1 }[] = []
  private saloonPis: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; label: string } | null = null

  constructor(canvas: HTMLCanvasElement, limitAt: (g: Game) => number, opts: { passenger?: boolean; seed?: number; quality?: Quality } = {}) {
    this.quality = opts.quality ?? 'high'
    this.passenger = !!opts.passenger
    if (this.passenger) this.camMode = 'saloon'
    this.limitFn = limitAt
    installTrackBend()
    paint = LINE
    WATER = !!LINE.water
    OTHER_X = WATER ? WATER_OTHER_X : 4.2
    AT_GRADE = !!LINE.atGrade || WATER
    MONO = !!LINE.mono
    GROUND_Y = WATER ? WATER_Y : AT_GRADE ? AT_GRADE_GROUND : VIADUCT_GROUND
    // the Pink and Yellow Lines meet at Jayadeva Hospital: the other line crosses just past our platform
    const meet = STATIONS.find((s) => s.name === 'Jayadeva Hospital')
    const otherLine = Object.values(LINES).find((l) => l.id !== LINE.id && l.stations.some((s) => s.name === 'Jayadeva Hospital'))
    if (meet && otherLine)
      // the Pink Line is the upper level: Yellow passes under it, Pink passes over Yellow
      // the two stations criss-cross: the other line runs straight through the middle of our platforms
      this.cross = { at: meet.x + (PLATFORM_FROM + PLATFORM_TO) / 2, line: otherLine, deckY: LINE.id === 'pink' ? -7.6 : 13, stationU: 2 }
    LINE_START = STATIONS[0].x - 400
    LINE_END = STATIONS[STATIONS.length - 1].x + 400
    LINE_LEN = LINE_END - LINE_START
    LINE_MIDZ = -(LINE_START + LINE_END) / 2
    this.tun = tunnels().map((t) => ({
      from: Math.max(t.from, LINE_START - 100),
      to: Math.min(t.to, LINE_END + 100),
      open0: Number.isFinite(t.from),
      open1: Number.isFinite(t.to),
    }))
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.frame = new FrameRenderer(this.renderer, this.scene, this.camera, this.quality)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.98
    this.renderer.outputColorSpace = THREE.SRGBColorSpace

    this.scene.add(this.root)
    this.root.add(this.signalGroup)
    this.buildSky()
    this.buildGround()
    this.buildTunnels()
    // depots only where the line runs above ground: the yard sits on the plain beside it
    this.depots = depotSites().filter((d) => !this.inTunnel(Math.min(d.ramp, d.from), 300) && !this.inTunnel(Math.max(d.ramp, d.to), 300))
    this.buildViaduct()
    this.buildCity()
    this.depots.forEach((d) => this.buildDepot(d))
    STATIONS.forEach((st) => this.buildStation(st.x, st.name, st.local, st.note, st.platforms ?? 2, !!st.underground))
    this.buildSigns()
    this.buildCrossing()
    this.joinScenery()
    this.splitLong()
    this.collectCullables()
    this.train = this.buildTrain(opts.seed ?? 1, STATIONS[STATIONS.length - 1].local) // the seed picks the train number
    this.scene.add(this.train.group) // ours is outside root: it never turns round
    this.cab = this.buildCab(this.train.group)
    if (WATER) this.cab.position.x = BOAT_X // the wheelhouse is amidships
    // headlight beam lighting the track ahead (only on our train)
    const beam = new THREE.SpotLight('#fff6dc', 60, 140, 0.32, 0.5, 1.2)
    beam.position.set(0, 1.6, -0.4)
    beam.target.position.set(0, 0, -60)
    beam.castShadow = false
    this.train.group.add(beam, beam.target)
    this.headBeam = beam
    if (this.passenger) this.saloon = this.buildSaloon(this.train.group)
    // inside our train only a little of the sky gets in
    const shared = new Set<THREE.Material>(Object.values(this.M))
    for (const o of [this.cab, this.saloon])
      o?.traverse((c) => {
        const mat = (c as THREE.Mesh).material
        for (const m of Array.isArray(mat) ? mat : [mat])
          if (m instanceof THREE.MeshStandardMaterial && !shared.has(m)) {
            m.envMap = this.env.texture
            this.indoorMats.add(m)
          }
      })
    // the cab's fittings are hundreds of small pieces: join all but those that move
    const moving = new Set<THREE.Object3D>([this.lever, this.wiper, ...this.gaugeNeedles])
    if (this.coDriver) moving.add(this.coDriver.root)
    mergeStatic(this.cab, meshesUnder(this.cab, moving))
    this.other = this.buildTrain(99, STATIONS[0].local)
    this.other.group.rotation.y = Math.PI
    this.other.group.position.x = OTHER_X
    this.setLamps(this.other, true)
    this.buildCrossTrain()
    if (!AT_GRADE) {
      this.traffic = new Traffic(this.env.texture, this.rand, CITY.area)
      this.root.add(this.traffic.group)
    }
  }

  resize(W: number, H: number, dpr: number) {
    this.W = W
    this.H = H
    this.renderer.setPixelRatio(dpr)
    this.renderer.setSize(W, H, false)
    this.frame.setSize(W * dpr, H * dpr)
    this.camera.aspect = W / H
    this.camera.updateProjectionMatrix()
  }

  cycleCamera(): CamMode {
    const order: CamMode[] = this.passenger ? ['saloon', 'chase', 'side'] : ['cab', 'chase', 'side']
    this.camMode = order[(order.indexOf(this.camMode) + 1) % order.length]
    this.orbitYaw = this.orbitPitch = 0
    this.orbitZoom = 1
    return this.camMode
  }

  dispose() {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh
      m.geometry?.dispose()
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose()
        mat.dispose()
      }
    })
    this.env.dispose()
    this.frame.dispose()
    this.renderer.dispose()
  }

  // ------------------------------------------------------------------ build

  private add<T extends THREE.Object3D>(o: T, cast = false, receive = false): T {
    o.castShadow = cast
    o.receiveShadow = receive
    this.root.add(o)
    return o
  }

  /** A box whose texture keeps a fixed scale (one repeat every `tile` metres) however big it is */
  private tbox(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, cast = false, receive = true, tile = 6) {
    const m = new THREE.Mesh(uvScale(new THREE.BoxGeometry(w, h, d, 1, 1, Math.max(1, Math.round(d / 5))), d / tile, h / tile), mat)
    m.position.set(x, y, z)
    return this.add(m, cast, receive)
  }

  private box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, cast = false, receive = true) {
    // long pieces are split into ~5 m segments so they follow the curves smoothly
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d, 1, 1, Math.max(1, Math.round(d / 5))), mat)
    m.position.set(x, y, z)
    return this.add(m, cast, receive)
  }

  private buildSky() {
    this.scene.fog = new THREE.Fog(HAZE, 180, 1100)
    // the sky lights everything through the environment map, which is also what metal and glass reflect
    this.env = bakeEnvironment(this.renderer)
    this.scene.environment = this.env.texture

    // a little extra light bounced up off the streets
    this.hemi = new THREE.HemisphereLight('#cfe0f2', '#c9a878', HEMI)
    this.scene.add(this.hemi)
    const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY)
    sun.castShadow = true
    const sc = sun.shadow.camera
    sc.left = -SHADOW_R
    sc.right = SHADOW_R
    sc.top = SHADOW_R
    sc.bottom = -SHADOW_R
    sc.near = 1
    sc.far = 420
    sun.shadow.bias = -0.0002
    sun.shadow.normalBias = 0.035
    this.sun = sun
    this.scene.add(sun, sun.target)
    this.setShadowSize()
  }

  private setShadowSize() {
    const n = this.quality === 'high' ? 4096 : 2048
    this.sun.shadow.mapSize.set(n, n)
    this.sun.shadow.map?.dispose()
    this.sun.shadow.map = null
    this.shadowTurn = false // the new map is filled on the next frame
  }

  /** 'high': contact shading and sharper shadows. 'low': for phones and slow graphics */
  setQuality(q: Quality) {
    if (q === this.quality) return
    this.quality = q
    this.frame.setQuality(q)
    this.setShadowSize()
  }

  /** Points the sun's shadows at a place, in whole shadow-map pixels so their edges don't crawl as the train moves */
  private aimSun(at: THREE.Vector3) {
    const px = (2 * SHADOW_R) / this.sun.shadow.mapSize.x
    const right = new THREE.Vector3().crossVectors(UP, SUN_DIR).normalize()
    const up = new THREE.Vector3().crossVectors(SUN_DIR, right)
    const t = this.sun.target.position.set(0, 0, 0)
    for (const axis of [right, up]) t.addScaledVector(axis, Math.round(at.dot(axis) / px) * px)
    t.addScaledVector(SUN_DIR, at.dot(SUN_DIR))
    this.sun.position.copy(t).addScaledVector(SUN_DIR, 200)
  }

  private buildGround() {
    if (WATER) {
      this.water = new Water(LINE_LEN, LINE_MIDZ)
      this.add(this.water.mesh, false, true)
      return
    }
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, LINE_LEN + 3000, 8, Math.round((LINE_LEN + 3000) / 60)), new THREE.MeshStandardMaterial({ color: '#bda782', roughness: 1 }))
    ground.rotation.x = -Math.PI / 2
    ground.position.set(0, GROUND_Y, LINE_MIDZ)
    this.add(ground, false, true)
    if (AT_GRADE) return // no road along a railway at ground level: it runs through the fields and backyards

    // road under the viaduct: 34 m wide, median under the pillars
    const roadTex = canvasTex(512, 512, (c) => {
      const S = 512 / 34
      const X = (x: number) => (x + 15) * S
      c.fillStyle = '#d3ccbd'
      c.fillRect(0, 0, 512, 512)
      c.fillStyle = '#55595f'
      c.fillRect(X(-13.5), 0, (13.5 + 0.6) * S, 512)
      c.fillRect(X(3.6), 0, (17.5 - 3.6) * S, 512)
      c.fillStyle = '#c9c2b2'
      c.fillRect(X(0.6), 0, 3 * S, 512)
      c.fillStyle = '#f1ede2'
      for (const lx of [-9.8, -6.3, 7.2, 10.7, 14.2]) for (let y = 0; y < 512; y += 64) c.fillRect(X(lx) - 2, y, 4, 34)
      c.fillStyle = '#e8c547'
      c.fillRect(X(0.6) - 3, 0, 3, 512)
      c.fillRect(X(3.6), 0, 3, 512)
    })
    roadTex.wrapT = THREE.RepeatWrapping
    roadTex.repeat.set(1, LINE_LEN / 34)
    this.roadTex = roadTex
    const road = new THREE.Mesh(new THREE.PlaneGeometry(34, LINE_LEN, 1, Math.round(LINE_LEN / 8)), new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.95 }))
    road.rotation.x = -Math.PI / 2
    road.position.set(2, GROUND_Y + 0.03, LINE_MIDZ)
    this.add(road, false, true)
  }

  private nearStation(x: number, pad = 8) {
    return STATIONS.some((s) => x > s.x + PLATFORM_FROM - pad && x < s.x + PLATFORM_TO + pad)
  }

  /** Is line position x within pad metres of an underground stretch? */
  private inTunnel(x: number, pad: number) {
    return this.tun.some((t) => x > t.from - pad && x < t.to + pad)
  }

  /** Height of the street over the line at line position s: raised over the tunnels, sloping up to each mouth */
  private surfAt(s: number) {
    let y = GROUND_Y
    for (const t of this.tun) {
      const up = t.open0 ? (s - (t.from - RAMP)) / RAMP : 1
      const down = t.open1 ? (t.to + RAMP - s) / RAMP : 1
      const k = Math.max(0, Math.min(1, up, down))
      y = Math.max(y, GROUND_Y + (SURF - GROUND_Y) * k)
    }
    return y
  }

  /** Ground height at lateral x, line position s: the raised ground flattens out, then falls away to the plain */
  private groundAt(x: number, s: number) {
    const top = this.surfAt(s)
    if (top === GROUND_Y) return GROUND_Y
    const off = x < CUT_L ? CUT_L - x : x > CUT_R ? x - CUT_R : 0
    const k = Math.max(0, Math.min(1, (EARTH_OUT - off) / (EARTH_OUT - EARTH_FLAT)))
    return GROUND_Y + (top - GROUND_Y) * k
  }

  /**
   * The underground stretches. Rather than dipping the track, the ground rises over it: the line
   * runs into a cutting that deepens to a portal, then on under the street in a lit concrete box,
   * the street, its traffic and the city carried over the top.
   */
  private buildTunnels() {
    const M = this.M
    const earth = new THREE.MeshStandardMaterial({ color: '#b39e78', roughness: 1 })
    const wall = new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: 0.95 })
    const lampMat = new THREE.MeshStandardMaterial({ color: '#fff4d8', emissive: '#ffe6b0', emissiveIntensity: 1.4 })
    const riverMat = new THREE.MeshStandardMaterial({ color: '#2a62ff', emissive: '#1f5cff', emissiveIntensity: 2.2 })
    // walls stop where an underground station box takes over
    const halls = STATIONS.filter((st) => st.underground).map((st) => [st.x + PLATFORM_FROM - 4, st.x + PLATFORM_TO + 4] as const)
    const m = new THREE.Matrix4()

    for (const t of this.tun) {
      const s0 = t.from - (t.open0 ? RAMP : 0)
      const s1 = t.to + (t.open1 ? RAMP : 0)
      const L = s1 - s0
      // the raised ground either side of the cut: flat near it, falling away to the plain further out
      for (const side of [-1, 1]) {
        const inner = side < 0 ? CUT_L : CUT_R
        const w = EARTH_OUT
        const geo = new THREE.BoxGeometry(w, 1, L, 2, 1, Math.max(1, Math.round(L / 5)))
        const p = geo.attributes.position
        for (let i = 0; i < p.count; i++) {
          const lx = p.getX(i) // -w/2 .. w/2
          const off = side < 0 ? w / 2 - lx : lx + w / 2 // distance out from the cut
          const x = inner + side * off
          const z = -(s0 + L / 2) + p.getZ(i)
          const top = p.getY(i) > 0
          p.setXYZ(i, x, top ? this.groundAt(x, -z) : GROUND_Y - 0.5, z)
        }
        geo.computeVertexNormals()
        this.add(new THREE.Mesh(geo, earth), true, true)
      }
      // the street carried over the tunnel
      if (this.roadTex) {
        const tex = this.roadTex.clone()
        tex.repeat.set(1, (t.to - t.from) / 34)
        tex.needsUpdate = true
        const road = new THREE.Mesh(new THREE.PlaneGeometry(34, t.to - t.from, 1, Math.round((t.to - t.from) / 8)), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }))
        road.rotation.x = -Math.PI / 2
        road.position.set(2, SURF + 0.03, -(t.from + t.to) / 2)
        this.add(road, false, true)
      }

      const len = t.to - t.from
      const zc = -(t.from + t.to) / 2
      // the street slab, and the fill below the deck
      this.box(CUT_R - CUT_L, SURF - CONC_TOP, len, wall, (CUT_L + CUT_R) / 2, (CONC_TOP + SURF) / 2, zc, true, true)
      this.box(CUT_R - CUT_L, -2.6 - GROUND_Y, len, earth, (CUT_L + CUT_R) / 2, (GROUND_Y - 2.6) / 2, zc, false, true)
      // side walls, in runs between the station boxes
      const runs: [number, number][] = []
      let a = t.from
      for (const [h0, h1] of halls) {
        if (h1 < t.from || h0 > t.to) continue
        if (h0 > a) runs.push([a, h0])
        a = Math.max(a, h1)
      }
      if (a < t.to) runs.push([a, t.to])
      const lamps: number[][] = []
      for (const [r0, r1] of runs) {
        const rz = -(r0 + r1) / 2
        // between the stations the ground comes right down onto the tunnel roof (the concourses take its place at a station)
        this.box(CUT_R - CUT_L, CONC_TOP - TUN_TOP, r1 - r0, wall, (CUT_L + CUT_R) / 2, (TUN_TOP + CONC_TOP) / 2, rz, false, true)
        for (const wx of [DECK_L - 0.35, DECK_R + 0.35]) this.tbox(0.5, TUN_TOP + 2.2, r1 - r0, M.concreteWall, wx, (TUN_TOP - 2.2) / 2, rz, true, true)
        // a wall between the two tracks, as in the stations: each track in its own box, the cables along the walls
        this.tbox(0.5, TUN_TOP + 0.3, r1 - r0, M.concreteWall, DECK_CX, (TUN_TOP - 0.3) / 2, rz, true, true)
        for (const y of [2.3, 2.55, 2.8])
          for (const cx of [DECK_L - 0.07, DECK_CX - 0.28, DECK_CX + 0.28, DECK_R + 0.07]) this.box(0.05, 0.05, r1 - r0, M.dark, cx, y, rz, false, false)
        // the gap between the tunnel and the edge of the cut, closed off
        for (const [x0, x1] of [
          [CUT_L, DECK_L - 0.6],
          [DECK_R + 0.6, CUT_R],
        ])
          this.box(x1 - x0, TUN_TOP + 2.6, r1 - r0, wall, (x0 + x1) / 2, (TUN_TOP - 2.6) / 2, -(r0 + r1) / 2, false, false)
        for (let s = r0 + 6; s < r1; s += 14) for (const wx of [DECK_L - 0.05, DECK_R + 0.05]) lamps.push([wx, s])
      }
      // under a river the lamps are blue
      const R = LINE.river
      const wet = R ? lamps.filter(([, s]) => s > R.from && s < R.to) : []
      for (const [set, mat] of [[lamps.filter((l) => !wet.includes(l)), lampMat], [wet, riverMat]] as const) {
        if (!set.length) continue
        const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, mat === riverMat ? 0.5 : 0.18, mat === riverMat ? 9 : 1.4), mat, set.length)
        set.forEach(([x, s], i) => im.setMatrixAt(i, m.makeTranslation(x, 4.6, -s)))
        this.add(im)
      }
      // portal: a concrete headwall round the mouth, the line's colour along its top
      const mouth = (s: number, face: number) => {
        const z = -s
        this.box(CUT_R - CUT_L + 1, SURF - TUN_TOP + 0.6, 1, M.concrete, (CUT_L + CUT_R) / 2, (TUN_TOP + SURF + 0.6) / 2, z + face * 0.5, true, true)
        for (const [x0, x1] of [
          [CUT_L - 0.5, DECK_L - 0.6],
          [DECK_R + 0.6, CUT_R + 0.5],
        ])
          this.box(x1 - x0, SURF + 2.6, 1, M.concrete, (x0 + x1) / 2, (SURF - 2.6) / 2, z + face * 0.5, true, true)
        this.box(CUT_R - CUT_L + 1.2, 0.5, 1.1, M.pink, (CUT_L + CUT_R) / 2, SURF + 0.35, z + face * 0.5, false, false)
      }
      if (t.open0) mouth(t.from, 1)
      if (t.open1) mouth(t.to, -1)
      // a line that ends underground: the tunnel is closed off past the last station
      if (!t.open1) this.box(DECK_R - DECK_L + 1.2, TUN_TOP + 2.2, 1, wall, DECK_CX, (TUN_TOP - 2.2) / 2, -t.to, true, true)
      if (!t.open0) this.box(DECK_R - DECK_L + 1.2, TUN_TOP + 2.2, 1, wall, DECK_CX, (TUN_TOP - 2.2) / 2, -t.from, true, true)
    }
  }

  /** How shut in the train is at line position s: 1 in a running tunnel, less in a lit station, 0 outside */
  private tunnelDark(s: number) {
    for (const t of this.tun) {
      if (s < t.from - 40 || s > t.to + 40) continue
      const edge = Math.min(1, (s - (t.from - 40)) / 80, (t.to + 40 - s) / 80)
      const inHall = STATIONS.some((st) => st.underground && s > st.x + PLATFORM_FROM - 10 && s < st.x + PLATFORM_TO + 30)
      return Math.max(0, edge) * (inHall ? 0.42 : 1)
    }
    return 0
  }

  /**
   * The monorail's way: a slim concrete beam for each direction with nothing between them, the
   * power rails (750 V DC) along their flanks, on single T-headed columns.
   */
  private buildBeams() {
    const M = this.M
    for (const tx of [0, OTHER_X]) {
      this.box(BEAM_W, BEAM_H, LINE_LEN, M.concrete, tx, BEAM_Y, LINE_MIDZ, true, true)
      for (const s of [-1, 1]) this.box(0.05, 0.1, LINE_LEN, M.rail, tx + s * (BEAM_W / 2 + 0.02), 0.2, LINE_MIDZ, false, false)
    }
    const xs: number[] = []
    for (let x = LINE_START; x < LINE_END; x += 25) if (!this.nearStation(x)) xs.push(x)
    const mid = OTHER_X / 2
    const HEAD = 1.1
    const colH = BEAM_BOTTOM - HEAD - GROUND_Y
    const cols = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.75, 0.75, colH, 16), M.concrete, xs.length)
    const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(OTHER_X + 1.7, HEAD, 1.5), M.concreteDark, xs.length)
    const m = new THREE.Matrix4()
    xs.forEach((x, i) => {
      cols.setMatrixAt(i, m.makeTranslation(mid, GROUND_Y + colH / 2, -x))
      heads.setMatrixAt(i, m.makeTranslation(mid, BEAM_BOTTOM - HEAD / 2, -x))
    })
    this.add(cols, true, true)
    this.add(heads, true, true)
  }

  /** On the monorail there is no deck to stand a post on: carry it on an arm out from under the beam */
  private postArm(sx: number, s: number): THREE.Mesh[] {
    if (!MONO) return []
    const beam = sx < 0 ? 0 : OTHER_X
    return [
      this.box(Math.abs(sx - beam), 0.14, 0.14, this.M.post, (sx + beam) / 2, BEAM_BOTTOM + 0.12, -s, false, false),
      this.box(0.12, 1.8, 0.12, this.M.post, sx, BEAM_BOTTOM + 0.95, -s, false, false),
    ]
  }

  private buildViaduct() {
    if (WATER) return
    if (MONO) return this.buildBeams()
    const M = this.M
    if (AT_GRADE) {
      // a ballasted bed on a low bank, the shoulders sloping off into the ground
      const ballast = new THREE.MeshStandardMaterial({ color: '#7d776e', roughness: 1 })
      const h = -GROUND_Y + 0.4
      this.box(DECK_R - DECK_L, h, LINE_LEN, ballast, DECK_CX, GROUND_Y - 0.4 + h / 2 - 0.08, LINE_MIDZ, false, true)
      for (const side of [-1, 1]) {
        const sh = this.box(2.2, 0.25, LINE_LEN, ballast, side < 0 ? DECK_L - 0.9 : DECK_R + 0.9, GROUND_Y + 0.25, LINE_MIDZ, false, true)
        sh.rotation.z = side * -0.3
      }
    } else {
      this.box(DECK_R - DECK_L, 2.2, LINE_LEN, M.concrete, DECK_CX, -1.1, LINE_MIDZ, true, true)
      this.box(DECK_R - DECK_L - 1, 0.4, LINE_LEN, M.concreteDark, DECK_CX, -2.4, LINE_MIDZ, false, true)
    }
    const sleepers = AT_GRADE ? new THREE.MeshStandardMaterial({ map: sleeperTex(), roughness: 1 }) : null
    if (sleepers) (sleepers.map as THREE.Texture).repeat.set(1, LINE_LEN / 2.4)
    const sleeperBed = (tx: number) => {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.8, LINE_LEN, 1, Math.round(LINE_LEN / 5)), sleepers!)
      pl.rotation.x = -Math.PI / 2
      pl.position.set(tx, 0.1, LINE_MIDZ)
      this.add(pl, false, true)
    }
    if (AT_GRADE) {
      // the main line alongside: its own bank, two more tracks and their wires
      const ballast = new THREE.MeshStandardMaterial({ color: '#7d776e', roughness: 1 })
      const h = -GROUND_Y + 0.4
      const x0 = MAIN_X[1] - 2.4
      const x1 = MAIN_X[0] + 2.4
      this.box(x1 - x0, h, LINE_LEN, ballast, (x0 + x1) / 2, GROUND_Y - 0.4 + h / 2 - 0.08, LINE_MIDZ, false, true)
      for (const tx of MAIN_X) {
        sleeperBed(tx)
        for (const s of [-0.75, 0.75]) this.box(0.08, 0.16, LINE_LEN, M.rail, tx + s, 0.18, LINE_MIDZ, false, false)
      }
      this.buildCatenary(MAIN_X, (MAIN_X[0] + MAIN_X[1]) / 2)
    }
    for (const tx of [0, OTHER_X]) {
      if (AT_GRADE) sleeperBed(tx)
      else this.box(2.6, 0.2, LINE_LEN, M.plinth, tx, 0.0, LINE_MIDZ, false, true)
      for (const s of [-0.75, 0.75]) this.box(0.08, 0.16, LINE_LEN, M.rail, tx + s, 0.18, LINE_MIDZ, false, false)
      if (overhead()) continue
      // third rail (750 V DC) on the inside of each track, away from the platforms, under its yellow cover
      const rx = tx === 0 ? THIRD_RAIL : OTHER_X - THIRD_RAIL
      this.box(0.09, 0.1, LINE_LEN, M.rail, rx, 0.3, LINE_MIDZ, false, false)
      this.box(0.17, 0.07, LINE_LEN, M.thirdRail, rx, 0.4, LINE_MIDZ, false, false)
      this.box(0.03, 0.12, LINE_LEN, M.thirdRail, rx + (tx === 0 ? -0.07 : 0.07), 0.33, LINE_MIDZ, false, false)
    }
    if (overhead()) this.buildCatenary([0, OTHER_X], OTHER_X / 2)
    if (AT_GRADE) return // no parapets or pillars on the ground
    this.box(0.25, 1.0, LINE_LEN, M.concrete, DECK_L + 0.12, 0.5, LINE_MIDZ, true, true)
    if (STATIONS.some((s) => (s.platforms ?? 2) >= 3)) {
      // right parapet stops where the terminus widens and the turnout crosses it
      const gapFrom = STATIONS[0].x + PLATFORM_FROM - 20
      const gapTo = STATIONS[0].x + TURNOUT_TO
      const a = gapFrom - LINE_START
      const b = LINE_END - gapTo
      this.box(0.25, 1.0, a, M.concrete, DECK_R - 0.12, 0.5, -(LINE_START + a / 2), true, true)
      this.box(0.25, 1.0, b, M.concrete, DECK_R - 0.12, 0.5, -(gapTo + b / 2), true, true)
    } else this.box(0.25, 1.0, LINE_LEN, M.concrete, DECK_R - 0.12, 0.5, LINE_MIDZ, true, true)

    // pillars + pier caps (instanced)
    const xs: number[] = []
    for (let x = LINE_START; x < LINE_END; x += 30) if (!this.nearStation(x) && !this.inCrossing(x, 14) && !this.inTunnel(x, 0)) xs.push(x)
    const colH = -2.2 - 1.2 - GROUND_Y
    const cols = new THREE.InstancedMesh(new THREE.BoxGeometry(2, colH, 2), M.concrete, xs.length)
    const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(7.5, 1.3, 2.6), M.concreteDark, xs.length)
    const m = new THREE.Matrix4()
    xs.forEach((x, i) => {
      cols.setMatrixAt(i, m.makeTranslation(DECK_CX, GROUND_Y + colH / 2, -x))
      caps.setMatrixAt(i, m.makeTranslation(DECK_CX, -2.2 - 0.65, -x))
    })
    this.add(cols, true, true)
    this.add(caps, true, true)
  }

  /**
   * CMRL's overhead line over both tracks. In the open: a contact wire hung on droppers from a
   * messenger wire, carried every 45 m by a blue mast between the tracks with a cross-arm over both.
   * Underground: a rigid conductor bar hung from the tunnel roof.
   */
  private buildCatenary(tracks: number[], mastX: number) {
    const M = this.M
    for (const tx of tracks) this.box(0.04, 0.04, LINE_LEN, M.wire, tx, WIRE_Y, LINE_MIDZ, false, false)
    const m = new THREE.Matrix4()
    const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, at: [number, number, number][], cast = false) => {
      if (!at.length) return
      const im = new THREE.InstancedMesh(geo, mat, at.length)
      at.forEach(([x, y, z], i) => im.setMatrixAt(i, m.makeTranslation(x, y, z)))
      this.add(im, cast, false)
    }

    // underground: the conductor bar and its hangers
    const hangers: [number, number, number][] = []
    for (const t of this.tun) {
      const a = Math.max(t.from, LINE_START)
      const b = Math.min(t.to, LINE_END)
      if (b <= a) continue
      for (const tx of tracks) {
        this.box(0.14, 0.1, b - a, M.dark, tx, WIRE_Y + 0.07, -(a + b) / 2, false, false)
        for (let s = a + 5; s < b; s += 10) hangers.push([tx, (WIRE_Y + TUN_TOP) / 2, -s])
      }
    }
    instanced(new THREE.BoxGeometry(0.06, TUN_TOP - WIRE_Y, 0.06), M.dark, hangers)

    // in the open: the stretches between the tunnels
    const open: [number, number][] = []
    let from = LINE_START
    for (const t of [...this.tun].sort((p, q) => p.from - q.from)) {
      if (t.from > from) open.push([from, Math.min(t.from, LINE_END)])
      from = Math.max(from, t.to)
    }
    if (from < LINE_END) open.push([from, LINE_END])
    const droppers: [number, number, number][] = []
    const masts: [number, number, number][] = []
    const arms: [number, number, number][] = []
    const steady: [number, number, number][] = []
    const insulators: [number, number, number][] = []
    const MAST_H = 6.8
    for (const [a, b] of open) {
      if (b - a < 1) continue
      for (const tx of tracks) {
        this.box(0.03, 0.03, b - a, M.wire, tx, MESSENGER_Y, -(a + b) / 2, false, false)
        for (let s = a + 4.5; s < b; s += 9) droppers.push([tx, (WIRE_Y + MESSENGER_Y) / 2, -s])
      }
      for (let s = Math.ceil(a / 45) * 45; s < b - 5; s += 45) {
        if (s < a + 5 || this.inCrossing(s, 14)) continue
        masts.push([mastX, MAST_H / 2, -s])
        arms.push([(tracks[0] + tracks[1]) / 2, MAST_H - 0.3, -s])
        for (const tx of tracks) {
          steady.push([(tx + mastX) / 2, WIRE_Y + 0.2, -s])
          insulators.push([tx, (MESSENGER_Y + MAST_H - 0.3) / 2, -s])
        }
      }
    }
    instanced(new THREE.BoxGeometry(0.015, MESSENGER_Y - WIRE_Y, 0.015), M.wire, droppers)
    instanced(new THREE.BoxGeometry(0.4, MAST_H, 0.4), M.mast, masts, true)
    instanced(new THREE.BoxGeometry(Math.abs(tracks[1] - tracks[0]) + 1.2, 0.22, 0.22), M.mast, arms, true)
    instanced(new THREE.BoxGeometry(Math.abs(tracks[1] - tracks[0]) / 2 - 0.1, 0.05, 0.05), M.mast, steady)
    instanced(new THREE.CylinderGeometry(0.07, 0.07, MAST_H - 0.3 - MESSENGER_Y, 8), M.insulator, insulators)
  }

  private buildCity() {
    if (WATER) {
      const nets = STATIONS.filter((s) => s.name === 'Vypin' || s.name === 'Fort Kochi').map((s) => s.x + 60)
      for (const m of buildShores(LINE.water!, LINE_START - 500, LINE_END + 500, nets, mulberry(77), (s, pad) => !this.nearStation(s, pad))) this.root.add(m)
      for (const st of STATIONS) if (st.name === 'Gateway of India') {
        const s = st.x + 62
        const arch = gatewayOfIndia()
        arch.position.set(shoreX(-1, s, LINE.water!.width) - 22, 0.9, -s)
        this.add(arch, true, true)
      }
      return
    }
    if (AT_GRADE) return this.buildTown()
    const rnd = mulberry(42)
    const winTex = canvasTex(128, 256, (c) => {
      c.fillStyle = '#ffffff'
      c.fillRect(0, 0, 128, 256)
      for (let y = 6; y < 250; y += 12) {
        for (let x = 5; x < 124; x += 11) {
          c.fillStyle = Math.random() < 0.12 ? '#f4e3b5' : '#8ea6ba'
          c.fillRect(x, y, 6, 6)
        }
      }
    })
    const palette = ['#e6d6c3', '#cfd8df', '#ead9cf', '#d8d2bd', '#c9d6cf', '#efe3d0', '#d9c2b0', '#c4ccd6', '#f0e9dc']
    const items: { x: number; z: number; w: number; h: number; d: number }[] = []
    for (const side of [-1, 1]) {
      for (const row of [0, 1]) {
        let x = LINE_START - 300
        while (x < LINE_END + 300) {
          const w = 8 + rnd() * 14
          if (!(row === 0 && rnd() < 0.3) && !this.inCrossing(x + w / 2, 18 + w / 2) && !(side > 0 && this.inDepot(x + w / 2, 30 + w / 2))) {
            const d = 10 + rnd() * 10
            const h = row === 0 ? 6 + rnd() * 12 : 12 + rnd() * 34
            const off = (side < 0 ? 30 : 34) + row * 30 + d / 2 + rnd() * 10
            items.push({ x: side * off + (side > 0 ? 2 : 0), z: -(x + w / 2), w: d, h, d: w * 0.9 })
          }
          x += w + 2 + rnd() * 4
        }
      }
    }
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ map: winTex, roughness: 0.85 }), items.length)
    const m = new THREE.Matrix4()
    const col = new THREE.Color()
    items.forEach((b, i) => {
      m.makeScale(b.w, b.h, b.d).setPosition(b.x, this.groundAt(b.x, -b.z), b.z)
      mesh.setMatrixAt(i, m)
      mesh.setColorAt(i, col.set(palette[Math.floor(rnd() * palette.length)]))
    })
    this.add(mesh, false, true)

    // street trees
    const trees: { x: number; z: number; s: number; h: number }[] = []
    for (const tx of [-15.5, 19.5]) {
      let x = LINE_START
      while (x < LINE_END) {
        if (!this.inCrossing(x, 14) && !this.nearStation(x, 20)) trees.push({ x: tx + (rnd() - 0.5) * 2, z: -x, s: 2 + rnd() * 1.6, h: 2.8 + rnd() * 1.6 })
        x += 7 + rnd() * 9
      }
    }
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.26, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#6b4f3a' }), trees.length)
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true }), trees.length)
    const greens = ['#5f9a4c', '#4f8a43', '#6fae55', '#3f7a3a', '#78a957']
    trees.forEach((t, i) => {
      const gy = this.groundAt(t.x, -t.z)
      trunks.setMatrixAt(i, m.makeScale(1, t.h, 1).setPosition(t.x, gy, t.z))
      crowns.setMatrixAt(i, m.makeScale(t.s, t.s * 0.85, t.s).setPosition(t.x, gy + t.h + t.s * 0.5, t.z))
      crowns.setColorAt(i, col.set(greens[Math.floor(rnd() * greens.length)]))
    })
    this.add(trunks, true, false)
    this.add(crowns, true, false)
  }

  /**
   * Beside a suburban railway: the boundary walls, then low houses painted every colour, flat roofs
   * with black water tanks, coconut palms in the gaps and scrub along the bank.
   */
  private buildTown() {
    const rnd = mulberry(77)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const col = new THREE.Color()
    const v = new THREE.Vector3()
    const one = new THREE.Vector3(1, 1, 1)
    const S0 = LINE_START - 300
    const S1 = LINE_END + 300

    // scrub and weeds between the banks and the walls
    const scrub = new THREE.MeshStandardMaterial({ color: '#7d8a4a', roughness: 1 })
    this.box(WALL_R - (DECK_R + 2), 0.05, LINE_LEN + 600, scrub, (WALL_R + DECK_R + 2) / 2, GROUND_Y + 0.03, LINE_MIDZ)
    this.box(MAIN_X[1] - 3.6 - WALL_L, 0.05, LINE_LEN + 600, scrub, (MAIN_X[1] - 3.6 + WALL_L) / 2, GROUND_Y + 0.03, LINE_MIDZ)
    this.box(DECK_L - 2 - (MAIN_X[0] + 2.4), 0.05, LINE_LEN + 600, scrub, (DECK_L - 2 + MAIN_X[0] + 2.4) / 2, GROUND_Y + 0.03, LINE_MIDZ)
    // boundary walls: whitewashed, stained, with a coping (broken where a depot or station is)
    const wallMat = new THREE.MeshStandardMaterial({ color: '#cfc7b6', roughness: 1 })
    const coping = new THREE.MeshStandardMaterial({ color: '#8f8a80', roughness: 1 })
    for (const wx of [WALL_L, WALL_R]) {
      let a = S0
      const gaps = STATIONS.map((st) => [st.x + PLATFORM_FROM - 30, st.x + PLATFORM_TO + 30])
      if (wx > 0) for (const d of this.depots) gaps.push([Math.min(d.ramp, d.from) - 160, Math.max(d.ramp, d.to) + 20])
      gaps.sort((g1, g2) => g1[0] - g2[0])
      for (const [p, q2] of [...gaps, [S1, S1]]) {
        const b = Math.min(p, S1)
        if (b - a > 5) {
          this.box(0.3, 2.2, b - a, wallMat, wx, GROUND_Y + 1.1, -(a + b) / 2, false, true)
          this.box(0.42, 0.12, b - a, coping, wx, GROUND_Y + 2.26, -(a + b) / 2, false, false)
        }
        a = Math.max(a, q2)
      }
    }

    // houses, in rows behind the walls: n storeys of 3.1 m, in one instanced mesh per height
    const colours = ['#e9a3a0', '#f2d27a', '#9fc7e0', '#b6d99c', '#f3f1e8', '#eab98a', '#c7a6d9', '#8fd0c4', '#f0c3d8', '#dcd6c4']
    const byFloors: THREE.Matrix4[][] = [[], [], [], [], []]
    const tints: string[][] = [[], [], [], [], []]
    const tanks: THREE.Matrix4[] = []
    for (const side of [-1, 1]) {
      for (const row of [0, 1, 2]) {
        let x = S0
        while (x < S1) {
          const w = 6 + rnd() * 8
          const d = 7 + rnd() * 8
          const mid = x + w / 2
          if (!(side > 0 && this.inDepot(mid, 20 + w / 2))) {
            const floors = Math.min(5, 1 + Math.floor(rnd() * (row === 0 ? 2.5 : 3.6) + row * 0.6))
            const h = floors * 3.1
            const near = side < 0 ? -WALL_L + 3 : WALL_R + 3
            const off = near + row * 17 + d / 2 + rnd() * 3
            const hx = side * off
            byFloors[floors - 1].push(new THREE.Matrix4().compose(v.set(hx, GROUND_Y, -mid), q.identity(), new THREE.Vector3(d, h, w * 0.94)))
            tints[floors - 1].push(colours[Math.floor(rnd() * colours.length)])
            if (rnd() < 0.65)
              tanks.push(new THREE.Matrix4().compose(v.set(hx + (rnd() - 0.5) * d * 0.5, GROUND_Y + h, -mid + (rnd() - 0.5) * w * 0.5), q.identity(), one.clone().multiplyScalar(0.8 + rnd() * 0.5)))
          }
          x += w + 0.4 + rnd() * 3
        }
      }
    }
    const boxGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    const roofMat = new THREE.MeshStandardMaterial({ color: '#c9c3b8', roughness: 1 }) // terrace: plain, tinted like the walls
    byFloors.forEach((list, i) => {
      if (!list.length) return
      const walls = new THREE.MeshStandardMaterial({ map: houseTex(i + 1), roughness: 0.95 })
      const mesh = new THREE.InstancedMesh(boxGeo, [walls, walls, roofMat, roofMat, walls, walls], list.length)
      list.forEach((mx, k) => {
        mesh.setMatrixAt(k, mx)
        mesh.setColorAt(k, col.set(tints[i][k]))
      })
      this.add(mesh, false, true)
    })
    const tankMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.6, 0.6, 1.3, 12).translate(0, 0.65, 0), new THREE.MeshStandardMaterial({ color: '#1d1e20', roughness: 0.6 }), tanks.length)
    tanks.forEach((mx, k) => tankMesh.setMatrixAt(k, mx))
    this.add(tankMesh, false, false)

    // coconut palms: a slender leaning trunk and a crown of drooping fronds
    const frondGeo = mergeGeometries(
      Array.from({ length: 9 }, (_, i) => {
        const g = new THREE.BoxGeometry(0.5, 0.04, 2.6).translate(0, 0, 1.3)
        g.rotateX(0.35 + (i % 2) * 0.25) // droop
        g.rotateY((i / 9) * Math.PI * 2)
        return g
      }),
    )
    const palms: { x: number; s: number; h: number; lean: number; dir: number }[] = []
    for (const [lo, hi] of [
      [WALL_L - 4, WALL_L - 0.8],
      [WALL_R + 0.8, WALL_R + 4],
      [WALL_L + 0.8, MAIN_X[1] - 3.8],
      [DECK_R + 2.5, WALL_R - 1],
    ]) {
      let x = S0
      while (x < S1) {
        x += 12 + rnd() * 40
        if (this.nearStation(x, 15) || this.inDepot(x, 20)) continue
        const n = 1 + Math.floor(rnd() * 3)
        for (let k = 0; k < n; k++) palms.push({ x: lo + rnd() * (hi - lo), s: x + k * (2 + rnd() * 3), h: 7 + rnd() * 6, lean: 0.04 + rnd() * 0.14, dir: rnd() * Math.PI * 2 })
      }
    }
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.2, 1, 7).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#7a6a55', roughness: 1 }), palms.length)
    const crowns = new THREE.InstancedMesh(frondGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, side: THREE.DoubleSide }), palms.length)
    const greens = ['#4f7f2f', '#5b8a35', '#6a9440', '#456f2a']
    const e = new THREE.Euler()
    palms.forEach((p, i) => {
      e.set(Math.cos(p.dir) * p.lean, 0, Math.sin(p.dir) * p.lean)
      q.setFromEuler(e)
      trunks.setMatrixAt(i, m.compose(v.set(p.x, GROUND_Y, -p.s), q, new THREE.Vector3(1, p.h, 1)))
      const top = new THREE.Vector3(0, p.h, 0).applyQuaternion(q)
      crowns.setMatrixAt(i, m.compose(v.set(p.x + top.x, GROUND_Y + top.y, -p.s + top.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.dir, 0)), one))
      crowns.setColorAt(i, col.set(greens[i % greens.length]))
    })
    this.add(trunks, true, false)
    this.add(crowns, true, false)
  }

  /**
   * A suburban station's platform furniture: a long sheet roof on painted columns over the middle
   * of each platform, tube lights under it, yellow Indian Railways name boards at both ends and a
   * steel footbridge over all the tracks
   */
  private buildCanopy(sx: number, name: string, local: string, oedge: number) {
    const M = this.M
    const colMat = new THREE.MeshStandardMaterial({ color: '#2f5d4a', roughness: 0.7 })
    const sheet = new THREE.MeshStandardMaterial({ color: '#8b9095', metalness: 0.4, roughness: 0.6, side: THREE.DoubleSide })
    const fascia = new THREE.MeshStandardMaterial({ color: '#e7dcc0', roughness: 0.9 })
    const a = sx - 115
    const b = sx - 15
    const len = b - a
    const zc = -(a + b) / 2
    for (const [xc, out] of [
      [EDGE_X - 3.15, -1],
      [oedge + 3.15, 1],
    ] as const) {
      for (let u = a + 3; u < b; u += 9) {
        this.box(0.28, 4.0, 0.28, colMat, xc, 1.1 + 2.0, -u, true, false)
        this.box(5.8, 0.22, 0.2, colMat, xc, 5.05, -u, true, false)
      }
      const roof = this.box(7.2, 0.06, len, sheet, xc, 5.35, zc, true, false)
      roof.rotation.z = out * 0.1 // sloping down towards the back of the platform
      this.box(0.08, 0.35, len, fascia, xc - out * 3.55, 5.55 - 0.1 * 3.55 * -1, zc, false, false)
      for (let u = a + 7; u < b; u += 9) this.box(0.12, 0.06, 1.2, M.lamp, xc - out * 1.6, 5.0, -u, false, false)
    }
    // name boards: yellow, black lettering, the local language over English, on two legs at each end of each platform
    const tex = canvasTex(512, 160, (c) => {
      c.fillStyle = '#1b1b1b'
      c.fillRect(0, 0, 512, 160)
      c.fillStyle = '#f5c518'
      c.fillRect(6, 6, 500, 148)
      c.fillStyle = '#141414'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.font = `700 46px ${CITY.font}`
      c.fillText(local, 256, 50, 480)
      c.font = '800 48px Arial, sans-serif'
      c.fillText(name.toUpperCase(), 256, 114, 480)
    })
    const boardMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, side: THREE.DoubleSide })
    for (const [x, back] of [
      [EDGE_X - 5.2, -1],
      [oedge + 5.2, 1],
    ] as const)
      for (const u of [sx - 132, sx + 2]) {
        const bd = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.3), boardMat)
        bd.rotation.y = back < 0 ? Math.PI / 2 : -Math.PI / 2
        bd.position.set(x, 3.4, -u)
        this.root.add(bd)
        for (const dz of [-1.7, 1.7]) this.box(0.08, 2.9, 0.08, M.dark, x, 1.1 + 1.45, -u + dz, false, false)
      }

    // footbridge over all the tracks, with stairs down onto each platform
    const steel = new THREE.MeshStandardMaterial({ color: '#4d6f8a', roughness: 0.6, metalness: 0.3 })
    const fz = -(sx - 122)
    const fx0 = MAIN_X[1] - 3
    const fx1 = oedge + 6
    const deckY = 7.6
    this.box(fx1 - fx0, 0.3, 3, M.concreteDark, (fx0 + fx1) / 2, deckY, fz, true, false)
    for (const dz of [-1.45, 1.45]) {
      this.box(fx1 - fx0, 1.3, 0.08, steel, (fx0 + fx1) / 2, deckY + 0.8, fz + dz, false, false)
      this.box(fx1 - fx0, 0.15, 0.15, steel, (fx0 + fx1) / 2, deckY + 2.6, fz + dz, false, false)
    }
    this.box(fx1 - fx0, 0.08, 3.2, sheet, (fx0 + fx1) / 2, deckY + 2.75, fz, false, false)
    for (const x of [fx0 + 0.3, EDGE_X - 6.5, oedge + 5.7, fx1 - 0.3]) this.box(0.4, deckY + 2.6 - 1.1, 0.4, steel, x, 1.1 + (deckY + 1.5) / 2 - 0.4, fz, true, false)
    // stairs: a sloping flight from the bridge down along each platform's back edge
    const run = 11
    for (const x of [EDGE_X - 5.5, oedge + 4.7]) {
      const g = new THREE.Group()
      const rise = deckY - 1.1
      const L = Math.hypot(run, rise)
      const flight = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.25, L), M.concreteDark)
      g.add(flight)
      for (const dx of [-0.9, 0.9]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, L), steel)
        rail.position.set(dx, 0.55, 0)
        g.add(rail)
      }
      g.rotation.x = Math.atan2(rise, run)
      g.position.set(x, 1.1 + rise / 2, fz - run / 2 - 1.5)
      g.traverse((o) => (o.castShadow = true))
      this.root.add(g)
    }
  }

  /** Is line position x within pad metres of a depot (its yard or its ramp)? */
  private inDepot(x: number, pad: number) {
    return this.depots.some((d) => x > Math.min(d.ramp, d.from) - pad && x < Math.max(d.ramp, d.to) + pad)
  }

  /**
   * A depot on the plain to the right of the line: a turnout off the far track, a ramp down over the
   * road to the yard, a fan of stabling sidings with trains parked on them, a maintenance shed with
   * the depot's name on it, an office block, floodlights and a boundary wall.
   */
  private buildDepot(d: DepotSite) {
    const M = this.M
    const rnd = mulberry(Math.round(d.ramp))
    const group = new THREE.Group()
    this.root.add(group)
    this.yards.push(group)
    const dir = d.ramp < d.from ? 1 : -1 // which way along the line the yard lies from the ramp
    const sIn = dir > 0 ? d.from : d.to // the end the ramp comes down to
    const sFar = dir > 0 ? d.to : d.from
    const Y = GROUND_Y + 0.5 // top of the yard's slab
    const YT = Y + (MONO ? 0.5 : 0) // level of the yard's tracks: a monorail's beams stand higher, clear of the trains' skirts
    const sLo = Math.min(d.from, d.to)
    const sHi = Math.max(d.from, d.to)
    const len = sHi - sLo
    const mid = (sLo + sHi) / 2
    const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...extra })
    const put = <T extends THREE.Object3D>(m: T, cast = true): T => {
      m.castShadow = cast
      m.receiveShadow = true
      group.add(m)
      return m
    }
    const blk = (w: number, h: number, l: number, m: THREE.Material, x: number, y: number, s: number, cast = true) => {
      const o = put(new THREE.Mesh(new THREE.BoxGeometry(w, h, l, 1, 1, Math.max(1, Math.round(l / 10))), m), cast)
      o.position.set(x, y, -s)
      return o
    }
    /** A straight run of something from (x0, s0, y0) to (x1, s1, y1): parts are [width, height, material, x offset, y offset] */
    const run = (x0: number, s0: number, y0: number, x1: number, s1: number, y1: number, parts: [number, number, THREE.Material, number, number][]) => {
      const dx = x1 - x0
      const ds = s1 - s0
      const dy = y1 - y0
      const H = Math.hypot(dx, ds)
      const L = Math.hypot(H, dy)
      const g = new THREE.Group()
      g.position.set((x0 + x1) / 2, (y0 + y1) / 2, -(s0 + s1) / 2)
      g.rotation.order = 'YXZ'
      g.rotation.y = Math.atan2(-dx, ds)
      g.rotation.x = Math.atan2(dy, H)
      for (const [w, h, m, ox, oy] of parts) {
        const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, L, 1, 1, Math.max(1, Math.round(L / 5))), m)
        o.position.set(ox, oy, 0)
        o.receiveShadow = true
        o.castShadow = h > 1
        g.add(o)
      }
      group.add(g)
      return { L, yaw: g.rotation.y }
    }
    const ballast = mat('#7d776e', { roughness: 1 })
    const asphalt = mat('#4a4d52', { roughness: 0.95 })
    const lawn = mat('#7fa65a', { roughness: 1 })
    const BEAM: [number, number, THREE.Material, number, number][] = [[BEAM_W, BEAM_H, M.concrete, 0, BEAM_Y]]
    const TRACK: [number, number, THREE.Material, number, number][] = MONO ? BEAM : [
      [3.2, 0.3, ballast, 0, -0.05],
      [0.08, 0.16, M.rail, -0.75, 0.25],
      [0.08, 0.16, M.rail, 0.75, 0.25],
    ]
    const DECK: [number, number, THREE.Material, number, number][] = MONO ? BEAM : [
      [5.2, 2.2, M.concrete, 0, -1.1],
      [2.6, 0.2, M.plinth, 0, 0],
      [0.08, 0.16, M.rail, -0.75, 0.18],
      [0.08, 0.16, M.rail, 0.75, 0.18],
    ]
    // CMRL: a plain contact wire over the yard tracks and the ramp, on blue poles beside them
    const ohl = overhead()
    if (ohl) {
      TRACK.push([0.04, 0.04, M.wire, 0, WIRE_Y + 0.2])
      DECK.push([0.04, 0.04, M.wire, 0, WIRE_Y])
    }
    const pole = (x: number, y: number, s: number, wireX: number) => {
      const h = WIRE_Y + 0.7
      blk(0.25, h, 0.25, M.mast, x, y + h / 2, s)
      blk(Math.abs(wireX - x) + 0.2, 0.1, 0.1, M.mast, (x + wireX) / 2, y + WIRE_Y + 0.45, s, false)
    }
    /** Sleepers under every stretch of yard track, gathered into one instanced mesh at the end */
    const sleepers: { x: number; s: number; yaw: number }[] = []
    const sleepAlong = (x0: number, s0: number, x1: number, s1: number) => {
      if (MONO) return
      const L = Math.hypot(x1 - x0, s1 - s0)
      const yaw = Math.atan2(-(x1 - x0), s1 - s0)
      for (let u = 0.4; u < L; u += 0.75) sleepers.push({ x: x0 + ((x1 - x0) * u) / L, s: s0 + ((s1 - s0) * u) / L, yaw })
    }

    // ---- turnout off the far track, then the ramp down over the road into the yard ----
    const rampX = 12
    const LEAD_X = 46 // the ramp lands on the first siding; the ladder of points fans out from there
    run(OTHER_X, d.ramp - dir * 140, 0, rampX, d.ramp, 0, DECK)
    run(rampX, d.ramp, 0, LEAD_X, sIn, YT, MONO ? DECK : [...DECK, [0.25, 1, M.concrete, -2.48, 0.5], [0.25, 1, M.concrete, 2.48, 0.5]])
    const span = Math.abs(sIn - d.ramp)
    for (let u = 20; u < span; u += 28) {
      const t = u / span
      const x = rampX + (LEAD_X - rampX) * t
      const h = MONO ? YT * t + BEAM_BOTTOM - 1 - GROUND_Y : Y * t - 2.2 - GROUND_Y
      if (h > 1.2) {
        blk(MONO ? 1.2 : 1.8, h, MONO ? 1.2 : 1.8, M.concrete, x, GROUND_Y + h / 2, d.ramp + dir * u)
        blk(MONO ? 1.8 : 6, 1, MONO ? 1.4 : 2.2, M.concreteDark, x, GROUND_Y + h + 0.5, d.ramp + dir * u, false)
      }
      if (ohl) pole(x + 2.3, Y * t, d.ramp + dir * u, x)
    }
    if (ohl)
      for (let u = 20; u < 140; u += 40) {
        const x = OTHER_X + ((rampX - OTHER_X) * (140 - u)) / 140
        pole(x + 2.3, 0, d.ramp - dir * u, x)
      }

    // ---- the yard: slab, boundary wall with a coping, an internal road and lawns ----
    const X0 = 36
    const X1 = 172
    blk(X1 - X0, 1, len, mat('#a8a092', { roughness: 1 }), (X0 + X1) / 2, Y - 0.5, mid, false)
    const wall = mat('#e6dfcf', { roughness: 0.95 })
    const coping = mat('#b9453b')
    const wallRun = (x: number, s: number, w: number, l: number) => {
      blk(w, 2.6, l, wall, x, Y + 1.3, s)
      blk(w + 0.2, 0.25, l + 0.2, coping, x, Y + 2.7, s, false)
    }
    wallRun(X0, mid, 0.4, len)
    wallRun(X1, mid, 0.4, len)
    wallRun((X0 + X1) / 2, sFar, X1 - X0, 0.4)
    wallRun((60 + X1) / 2, sIn, X1 - 60, 0.4) // left open where the ramp comes in
    blk(8, 0.06, len - 20, asphalt, 82, Y + 0.03, mid, false) // road between the sidings and the shed
    blk(X1 - 136, 0.06, len - 10, lawn, (136 + X1) / 2, Y + 0.03, mid, false)

    // ---- sidings: a ladder of points, each track branching off the diagonal lead ----
    const stabling = [46, 53, 60, 67, 74]
    const shedTracks = [97, 106, 115, 124]
    const all = [...stabling, ...shedTracks]
    const lastX = all[all.length - 1]
    const LEAD = 170 // along the line, from the ramp's foot to the last branch
    const branchS = (x: number) => sIn + (dir * LEAD * (x - LEAD_X)) / (lastX - LEAD_X)
    const tFar = sFar - dir * 14
    run(LEAD_X, sIn, YT, lastX, branchS(lastX), YT, TRACK)
    sleepAlong(LEAD_X, sIn, lastX, branchS(lastX))
    // shed: from where the inner tracks run into it, to the back wall
    const SX0 = 90
    const SX1 = 131
    const shedA = sFar - dir * 190
    const shedB = sFar - dir * 6
    const shedLen = Math.abs(shedB - shedA)
    const shedMid = (shedA + shedB) / 2
    const pit = mat('#26282b', { roughness: 1 })
    const safety = mat('#f2c230', { roughness: 0.6 })
    for (const x of all) {
      const shed = shedTracks.includes(x)
      // outside the shed: rails on ballast and sleepers; inside: rails on posts over an inspection pit
      const lo = Math.min(branchS(x), shed ? shedA : tFar)
      const hi = Math.max(branchS(x), shed ? shedA : tFar)
      if (hi > lo) {
        for (const [w, h, m, ox, oy] of TRACK) blk(w, h, hi - lo, m, x + ox, YT + oy, (lo + hi) / 2, false)
        if (!ohl && !MONO) blk(0.17, 0.07, hi - lo, M.thirdRail, x + 1.45, Y + 0.4, (lo + hi) / 2, false)
        else if (ohl) {
          for (let s = lo + 12; s < hi - 4; s += 40) pole(x + 3.5, Y, s, x)
        }
        sleepAlong(x, lo, x, hi)
      }
      if (shed) {
        const pl = shedLen - 6
        blk(1.3, 0.04, pl, pit, x, Y + 0.02, shedMid, false)
        for (const sx of [-1.2, 1.2]) blk(0.18, 0.03, pl, safety, x + sx, Y + 0.03, shedMid, false)
        if (MONO) blk(BEAM_W, BEAM_H, pl, M.concrete, x, YT + BEAM_Y, shedMid, false)
        else for (const rx of [-0.75, 0.75]) {
          blk(0.3, 0.9, pl, M.concreteDark, x + rx, Y + 0.45, shedMid, false)
          blk(0.08, 0.16, pl, M.rail, x + rx, Y + 0.98, shedMid, false)
        }
      }
      blk(2.4, 1.1, 0.6, M.yellow, x, Y + (shed ? 1.4 : 0.75), tFar + dir * 1.5) // buffer stop
      blk(0.7, 0.35, 0.1, M.fireRed, x, Y + (shed ? 2.1 : 1.45), tFar + dir * 1.15, false)
    }

    // ---- maintenance shed: clad walls with a strip of glazing, pitched roof with roof lights ----
    const clad = mat('#d3d8dd', { metalness: 0.2, roughness: 0.6 })
    const EAVE = 11
    for (const x of [SX0, SX1]) {
      blk(0.4, EAVE - 2.2, shedLen, clad, x, Y + (EAVE - 2.2) / 2, shedMid)
      blk(0.3, 1.6, shedLen, M.glassWall, x, Y + EAVE - 1.6, shedMid, false)
      blk(0.6, 0.6, shedLen, M.pink, x, Y + EAVE - 0.3, shedMid, false) // band in the line's colour
    }
    blk(SX1 - SX0, EAVE, 0.4, clad, (SX0 + SX1) / 2, Y + EAVE / 2, shedB)
    // open front: a deep fascia over the bays, posts between them, shutters down on the outer bays
    blk(SX1 - SX0, 3, 0.6, clad, (SX0 + SX1) / 2, Y + EAVE - 1.5, shedA)
    const bayEdges = [SX0, 101.5, 110.5, 119.5, SX1]
    for (const x of bayEdges.slice(1, -1)) blk(0.8, EAVE - 3, 0.8, M.steel, x, Y + (EAVE - 3) / 2, shedA)
    const shutter = mat('#9aa1a8', { metalness: 0.5, roughness: 0.45 })
    blk(bayEdges[1] - SX0 - 0.8, EAVE - 3, 0.25, shutter, (SX0 + bayEdges[1]) / 2, Y + (EAVE - 3) / 2, shedA)
    blk(SX1 - bayEdges[3] - 0.8, (EAVE - 3) / 2, 0.25, shutter, (bayEdges[3] + SX1) / 2, Y + EAVE - 3 - (EAVE - 3) / 4, shedA)
    const half = (SX1 - SX0) / 2
    const rise = 3.4
    const slope = Math.atan2(rise, half)
    const pitch = Math.hypot(half, rise) + 0.8
    for (const k of [-1, 1]) {
      const r = blk(pitch, 0.35, shedLen + 1.5, M.roof, (SX0 + SX1) / 2 + (k * half) / 2, Y + EAVE + rise / 2, shedMid)
      r.rotation.z = -k * slope
      const sky = blk(3, 0.4, shedLen - 6, M.glassWall, (SX0 + SX1) / 2 + (k * half) / 2, Y + EAVE + rise / 2 + 0.12, shedMid, false)
      sky.rotation.z = -k * slope
    }
    // inside: rows of lights under the roof, and an overhead crane across the bays
    for (const x of [101.5, 110.5, 119.5]) blk(0.4, 0.15, shedLen - 10, M.strip, x, Y + EAVE - 0.4, shedMid, false)
    for (const x of [SX0 + 0.8, SX1 - 0.8]) blk(0.5, 0.6, shedLen - 4, M.steel, x, Y + EAVE - 2.6, shedMid, false)
    const craneS = shedMid + dir * 30
    blk(SX1 - SX0 - 1.6, 1.1, 1.2, M.yellow, (SX0 + SX1) / 2, Y + EAVE - 2.1, craneS)
    blk(2.4, 1.4, 2.4, M.yellow, 108, Y + EAVE - 3.2, craneS)
    blk(0.06, 4, 0.06, M.railing, 108, Y + EAVE - 5.9, craneS, false)
    // the name on the side facing the line, and over the bays
    const signTex = bilingualTex(d.local, d.name)
    const img = signTex.image as HTMLCanvasElement
    const sw = 34
    const sh = (sw * img.height) / img.width
    const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.6, emissive: '#ffffff', emissiveMap: signTex, emissiveIntensity: 0.25 })
    const side = put(new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), signMat), false)
    side.rotation.y = -Math.PI / 2
    side.position.set(SX0 - 0.35, Y + EAVE - 2.4 - sh / 2, -shedMid)
    const front = put(new THREE.Mesh(new THREE.PlaneGeometry(sw * 0.6, sh * 0.6), signMat), false)
    if (dir < 0) front.rotation.y = Math.PI
    front.position.set((SX0 + SX1) / 2, Y + EAVE + 2.2, -(shedA - dir * 0.45))

    // ---- name arch over the track where the ramp lands ----
    const archS = sIn + dir * 12
    for (const x of [LEAD_X - 3.2, LEAD_X + 3.2]) blk(0.6, 7, 0.6, M.steel, x, Y + 3.5, archS)
    blk(7.6, 0.6, 0.6, M.steel, LEAD_X, Y + 7.2, archS)
    const arch = put(new THREE.Mesh(new THREE.PlaneGeometry(7, (7 * img.height) / img.width), signMat), false)
    if (dir < 0) arch.rotation.y = Math.PI
    arch.position.set(LEAD_X, Y + 7.5 + (3.5 * img.height) / img.width, -(archS - dir * 0.35))

    // ---- automatic train wash on the first siding, just past the arch ----
    const washS = sIn + dir * 60
    const brush = mat('#2f7fd1', { roughness: 0.8 })
    for (const ds of [-9, 9]) {
      for (const sx of [-3.2, 3.2]) blk(0.5, 6, 0.5, M.post, LEAD_X + sx, Y + 3, washS + ds)
      blk(7, 0.5, 0.6, M.post, LEAD_X, Y + 6, washS + ds)
    }
    blk(7.6, 0.3, 20, M.roof, LEAD_X, Y + 6.4, washS)
    for (const ds of [-4, 4]) {
      for (const sx of [-2.1, 2.1]) {
        const b = put(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 4, 12), brush), false)
        b.position.set(LEAD_X + sx, Y + 2.6, -(washS + ds))
      }
    }

    // ---- office block, floodlight masts ----
    const office = mat('#efe6d6', { roughness: 0.85 })
    const officeS = sIn + dir * 160
    blk(16, 12, 46, office, 154, Y + 6, officeS)
    blk(16.4, 0.8, 46.4, M.pink, 154, Y + 12.4, officeS, false)
    for (let f = 0; f < 3; f++) blk(0.2, 1.4, 42, M.glass, 145.9, Y + 2.4 + f * 3.6, officeS, false)
    for (let k = 0; k < 4; k++) {
      const s = sLo + 40 + (k * (len - 80)) / 3
      const x = k % 2 ? 87 : 40
      blk(0.5, 26, 0.5, M.post, x, Y + 13, s)
      blk(3.4, 1, 1.4, M.lamp, x, Y + 26.4, s, false)
    }

    // ---- trees along the walls, and the town beyond the far wall ----
    const trees: { x: number; s: number; k: number }[] = []
    for (let s = sLo + 6; s < sHi - 6; s += 9 + rnd() * 6) trees.push({ x: X1 - 4 - rnd() * 2, s, k: 0.8 + rnd() * 0.6 })
    for (let s = sLo + 10; s < sHi - 10; s += 14 + rnd() * 8) trees.push({ x: X0 - 4, s, k: 0.7 + rnd() * 0.5 })
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.28, 1, 6).translate(0, 0.5, 0), mat('#6b4f3a'), trees.length)
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), mat('#ffffff', { flatShading: true }), trees.length)
    const m4 = new THREE.Matrix4()
    const col = new THREE.Color()
    const greens = ['#5f9a4c', '#4f8a43', '#6fae55', '#3f7a3a', '#78a957']
    trees.forEach((t, i) => {
      const h = 3.2 * t.k
      const c = 2.6 * t.k
      trunks.setMatrixAt(i, m4.makeScale(1, h, 1).setPosition(t.x, Y, -t.s))
      crowns.setMatrixAt(i, m4.makeScale(c, c * 0.85, c).setPosition(t.x, Y + h + c * 0.5, -t.s))
      crowns.setColorAt(i, col.set(greens[Math.floor(rnd() * greens.length)]))
    })
    put(trunks)
    put(crowns, true)
    const houses: { x: number; s: number; w: number; h: number; d: number }[] = []
    for (const row of [0, 1]) {
      for (let s = sLo - 60; s < sHi + 60; ) {
        const w = 8 + rnd() * 12
        const dd = 9 + rnd() * 9
        houses.push({ x: X1 + 8 + row * 24 + dd / 2 + rnd() * 3, s: s + w / 2, w, h: 5 + rnd() * (row ? 22 : 10), d: dd })
        s += w + 2 + rnd() * 4
      }
    }
    const town = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), mat('#ffffff', { roughness: 0.85 }), houses.length)
    const palette = ['#e6d6c3', '#cfd8df', '#ead9cf', '#d8d2bd', '#c9d6cf', '#efe3d0', '#d9c2b0', '#f0e9dc']
    houses.forEach((h, i) => {
      town.setMatrixAt(i, m4.makeScale(h.d, h.h, h.w * 0.92).setPosition(h.x, GROUND_Y, -h.s))
      town.setColorAt(i, col.set(palette[Math.floor(rnd() * palette.length)]))
    })
    put(town, false)

    // sleepers, all in one go
    const sl = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.14, 0.26), mat('#9a968e'), sleepers.length)
    const q = new THREE.Quaternion()
    const v = new THREE.Vector3()
    const one = new THREE.Vector3(1, 1, 1)
    sleepers.forEach((p, i) => sl.setMatrixAt(i, m4.compose(v.set(p.x, Y + 0.14, -p.s), q.setFromAxisAngle(UP, p.yaw), one)))
    put(sl, false)

    // ---- trains: two out on the sidings, one over the pit in the shed ----
    const park = (x: number, frontS: number, y = YT + 0.25) => {
      const t = this.buildTrain(500 + Math.round(frontS) + x, d.local)
      this.root.remove(t.group)
      group.add(t.group)
      // a train's cars trail back (to lower distance) from its front
      t.group.position.set(x, y - 0.25, -frontS)
      this.setLamps(t, true, false)
    }
    const end = Math.max(branchS(stabling[4]), tFar) - 8
    park(stabling[0], end)
    park(stabling[3], end - 160)
    park(shedTracks[1], Math.max(shedA, shedB) - 12, MONO ? YT + 0.25 : Y + 0.98)

    // ---- the depot staff, in orange vests and white helmets ----
    const crew: [number, number, number][] = [
      [shedTracks[0] + 2.2, Math.max(shedA, shedB) - 30, -Math.PI / 2],
      [shedTracks[2] - 2, shedA - dir * 6, dir > 0 ? Math.PI : 0],
      [shedTracks[2] + 1.8, shedA - dir * 8, dir > 0 ? Math.PI * 0.8 : 0.2],
      [stabling[0] + 2.4, end - 40, Math.PI / 2],
      [82, washS + dir * 30, dir > 0 ? 0 : Math.PI],
    ]
    for (const [x, s, yaw] of crew) {
      const f = buildFigure()
      const look = randomLook(rnd, '#f26a1b')
      Object.assign(look, { outfit: 'shirt', hairStyle: 'cap', accent: '#f4f4f2', bag: 'none', phone: false, bottom: '#2c3440' })
      dress(f, look)
      poseUpright(f, rnd() * 10)
      f.root.position.set(x, Y, -s)
      f.root.rotation.y = yaw
      put(f.root)
    }
  }

  /** Is line position x within pad metres of the other line's viaduct? */
  private inCrossing(x: number, pad: number) {
    return !!this.cross && Math.abs(x - this.cross.at) < pad
  }

  /**
   * The other line at Jayadeva Hospital: its viaduct crosses ours at right angles (below us on the
   * Pink Line, overhead on the Yellow Line), with its own two-track station just to the right and
   * a cross street underneath. Built along x at a fixed z, so the bend keeps it square to our line.
   */
  private buildCrossing() {
    if (!this.cross) return
    const M = this.M
    const { at, line, deckY, stationU } = this.cross
    const z = -at
    const SPAN = 1400
    const add = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, dz: number, cast = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
      m.position.set(x, y, z + dz)
      return this.add(m, cast, true)
    }
    // deck, track plinths and rails, parapets
    add(SPAN, 2.2, 9.4, M.concrete, 0, deckY - 1.1, 0)
    add(SPAN, 0.4, 8.4, M.concreteDark, 0, deckY - 2.4, 0, false)
    for (const w of [-2.1, 2.1]) {
      add(SPAN, 0.2, 2.6, M.plinth, 0, deckY, w, false)
      for (const r of [-0.75, 0.75]) add(SPAN, 0.16, 0.08, M.rail, 0, deckY + 0.18, w + r, false)
    }
    for (const w of [-4.58, 4.58]) add(SPAN, 1.0, 0.25, M.concrete, 0, deckY + 0.5, w)
    // a stripe of the line's colour along the deck edge, so it reads as the other line from afar
    const stripe = new THREE.MeshStandardMaterial({ color: line.accent, roughness: 0.6 })
    for (const w of [-4.72, 4.72]) add(SPAN, 0.35, 0.05, stripe, 0, deckY - 0.6, w, false)

    // piers, clear of our viaduct and the road beneath it
    const colH = deckY - 2.6 - 1.3 - GROUND_Y
    for (let u = -SPAN / 2 + 10; u < SPAN / 2; u += 30) {
      if (Math.abs(u - 2) < 24 || Math.abs(u - stationU) < CROSS_PLAT / 2 + 6) continue
      add(2.2, colH, 2.2, M.concrete, u, GROUND_Y + colH / 2, 0)
      add(2.6, 1.3, 7.5, M.concreteDark, u, deckY - 2.6 - 0.65, 0)
    }
    // the cross street (Outer Ring Road / Bannerghatta Road) under the other line
    const road = new THREE.Mesh(new THREE.PlaneGeometry(SPAN + 400, 24), new THREE.MeshStandardMaterial({ color: '#55585c', roughness: 0.95 }))
    road.rotation.x = -Math.PI / 2
    road.position.set(0, GROUND_Y + 0.025, z)
    this.add(road, false, true)

    // its station, square across ours: side platforms on a widened deck, glass walls, a roof and
    // boards in its own colour. Passing under us (Pink Line) our platforms are its ceiling, so its
    // roof and walls are only built either side of our station; passing over us (Yellow Line) the
    // whole station stands above our roof.
    const L = CROSS_PLAT
    const u0 = stationU
    const above = deckY > 0
    const ours: [number, number] = [EDGE_X - 8.3 - 1.5, OTHER_X + 1.65 + 8.3 + 1.5] // our station's width, roof included
    const parts: [number, number][] = above ? [[u0 - L / 2, u0 + L / 2]] : [[u0 - L / 2, ours[0]], [ours[1], u0 + L / 2]]
    add(L, 2.2, 21, M.concrete, u0, deckY - 1.1, 0)
    const local = line.stations.find((s) => s.name === 'Jayadeva Hospital')!.local
    const tex = bilingualTex(local, 'Jayadeva Hospital', line.soft)
    const img = tex.image as HTMLCanvasElement
    for (const sgn of [-1, 1]) {
      const w = sgn * (2.1 + 1.65 + 3.15)
      add(L, 3.3, 6.3, M.platform, u0, deckY - 0.55, w)
      add(L, 0.03, 0.35, M.yellow, u0, deckY + 1.115, sgn * (2.1 + 1.65 + 0.3), false)
      for (const [a, b] of parts) {
        add(b - a, 6.4, 0.08, M.glassWall, (a + b) / 2, deckY + 4.3, sgn * 10.1, false)
        for (let c = a + 3; c <= b - 3; c += 12) add(0.35, 6.5, 0.35, M.steel, c, deckY + 4.3, sgn * 9.6)
      }
      // name boards hanging over each platform, out in the open parts
      for (const bu of [u0 - 32, u0 + 34]) {
        const bh = 1.6
        const board = new THREE.Mesh(new THREE.PlaneGeometry((img.width / img.height) * bh, bh), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, side: THREE.DoubleSide }))
        board.position.set(bu, deckY + 5.2, z + sgn * 6.2)
        this.add(board)
      }
    }
    for (const [a, b] of parts) {
      add(b - a, 0.35, 22, M.roof, (a + b) / 2, deckY + 7.7, 0)
      for (const w of [-11, 11]) add(b - a, 0.7, 0.25, stripe, (a + b) / 2, deckY + 7.6, w)
    }
    // station piers: outside both our station and the road under our line
    for (const pu of [-40, -19, 23, 44]) {
      add(3, colH, 3, M.concrete, pu, GROUND_Y + colH / 2, 0)
      add(3.4, 1.3, 16, M.concreteDark, pu, deckY - 2.6 - 0.65, 0)
    }
  }

  /** One of the other line's trains, shuttling across the interchange and calling at its station */
  private buildCrossTrain() {
    if (!this.cross) return
    const line = this.cross.line
    paint = line
    const model = this.buildTrain(55, line.stations[line.stations.length - 1].local)
    paint = LINE
    this.setLamps(model, true)
    model.group.traverse((o) => (o.frustumCulled = false))
    this.crossTrain = { model, u: -650, v: 14, d: 1, wait: 0, dwell: 0 }
  }

  private updateCrossTrain(dt: number) {
    const t = this.crossTrain
    const c = this.cross
    if (!t || !c) return
    const VMAX = 14
    const A = 0.9
    if (t.wait > 0) {
      t.wait -= dt
      t.model.group.visible = false
      return
    }
    t.model.group.visible = true
    // stop with the front at the far end of the platform, wait, then carry on
    const stopU = c.stationU + t.d * (CROSS_PLAT / 2 - 2)
    const toStop = (stopU - t.u) * t.d
    if (t.dwell > 0) {
      t.dwell -= dt
      t.v = 0
    } else if (toStop > 0 && toStop < (t.v * t.v) / (2 * A) + 0.5) {
      t.v = Math.max(0, t.v - A * dt)
      if (t.v === 0 || toStop < 0.3) {
        t.v = 0
        t.dwell = 20
        t.u = stopU - t.d * 0.2
      }
    } else t.v = Math.min(VMAX, t.v + A * dt)
    t.u += t.v * t.d * dt
    if (t.u * t.d > 700) {
      // off the end: come back the other way on the other track after a while
      t.d = -t.d as 1 | -1
      t.u = -t.d * 650
      t.v = VMAX
      t.wait = 15 + this.rand() * 25
      t.model.setDest(c.line.stations[t.d > 0 ? c.line.stations.length - 1 : 0].local)
    }
    // left-hand running: facing +x the left-hand track is the -z one
    t.model.group.rotation.y = -t.d * (Math.PI / 2)
    t.model.group.position.set(t.u, c.deckY, -c.at - t.d * 2.1)
  }

  private buildStation(sx: number, name: string, local: string, note: string | undefined, platforms: number, underground = false) {
    if (WATER) return this.buildTerminal(sx, name, local, note)
    const M = this.M
    const z0 = -(sx + PLATFORM_TO)
    const z1 = -(sx + PLATFORM_FROM)
    const len = z1 - z0
    const zc = (z0 + z1) / 2
    const OEDGE = OTHER_X + 1.65
    const island = platforms >= 3 // the right platform is an island, with a third track beyond it

    // platforms (ours on the left, the other track's on the right); beige granite below the street
    const floor = underground ? M.platformU : AT_GRADE ? M.platformG : M.platform
    this.box(6.3, 3.3, len, floor, EDGE_X - 3.15, -0.55, zc, true, true)
    this.box(6.3, 3.3, len, floor, OEDGE + 3.15, -0.55, zc, true, true)
    this.buildEdge(sx, EDGE_X, 1, underground)
    this.buildEdge(sx, OEDGE, -1, underground)
    this.box(0.2, 0.3, len, M.pink, EDGE_X - 6.3, -1.8, zc)
    if (island) {
      this.box(0.35, 0.03, len, M.yellow, OEDGE + 6.3 - 0.3, 1.115, zc)
      this.buildThirdTrack(sx)
    }

    // roof, columns, glass walls (or, below the street, a lit hall)
    const rx0 = EDGE_X - 8.3
    const rx1 = island ? THIRD_X + 4.5 : OEDGE + 8.3
    const rw = rx1 - rx0
    const rcx = (rx0 + rx1) / 2
    if (underground) this.buildHall(sx, name, local)
    else if (AT_GRADE) this.buildCanopy(sx, name, local, OEDGE)
    else {
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(rw * 1.6, rw * 1.6, len + 8, 48, 1, true, -0.31, 0.62), M.roof)
      roof.rotation.x = -Math.PI / 2
      roof.position.set(rcx, 8.2 - rw * 1.6 + rw * 0.06, zc)
      this.add(roof, true, true)
      for (const fx of [rx0, rx1]) this.box(0.25, 0.7, len + 8, M.pink, fx, 7.95, zc, true)
      for (let z = z0 + 4; z < z1 - 2; z += 12) {
        for (const cx of [EDGE_X - 5.7, island ? OEDGE + 3.15 : OEDGE + 5.7]) this.box(0.45, 7.2, 0.45, M.steel, cx, 4.6, z, true)
        this.box(rw, 0.25, 0.3, M.steel, rcx, 7.75, z, true, false)
      }
      this.box(0.1, 6.6, len, M.glassWall, EDGE_X - 6.3, 4.4, zc)
      this.box(0.1, 6.6, len, M.glassWall, island ? THIRD_X + 2.6 : OEDGE + 6.3, 4.4, zc)
    }

    // platform numbers (bilingual, hanging across each platform face)
    const faces = island
      ? [
          [1, EDGE_X - 1.6],
          [2, OEDGE + 1.6],
          [3, OEDGE + 6.3 - 1.6],
        ]
      : [
          [1, EDGE_X - 1.6],
          [2, OEDGE + 1.6],
        ]
    if (!underground) for (const [num, px] of faces) {
      const pn = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.95), new THREE.MeshStandardMaterial({ map: platformTex(num), emissive: '#ffffff', emissiveMap: platformTex(num), emissiveIntensity: 0.2 }))
      pn.position.set(px, 4.9, -(sx - 8))
      this.root.add(pn)
      this.addBack(pn)
      if (!AT_GRADE) this.box(0.05, 2.6, 0.05, M.post, px, 6.6, -(sx - 8), false, false)
    }

    if (!underground && !AT_GRADE) this.buildStreetLevel(name, local, z0, z1, rw, rcx)

    // name boards hanging over our platform (two-sided); underground the names are on the walls
    const tex = bilingualTex(local, name)
    if (!underground && !AT_GRADE) {
    const bw = Math.max(5, Math.min(11, name.length * 0.3 + 2))
    for (const off of [-25, -65]) {
      const g = new THREE.Group()
      for (const r of [Math.PI / 2, -Math.PI / 2]) {
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(bw, 1.7), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.25 }))
        pl.rotation.y = r
        pl.position.x = r > 0 ? 0.02 : -0.02
        g.add(pl)
      }
      g.position.set(EDGE_X - 1.4, 5.4, -(sx + off))
      this.root.add(g)
      for (const dz of [-bw * 0.35, bw * 0.35]) this.box(0.05, 1.9, 0.05, M.post, EDGE_X - 1.4, 6.95, -(sx + off) + dz, false, false)
    }
    // board for the other platform too
    const ob = new THREE.Mesh(new THREE.PlaneGeometry(bw, 1.7), new THREE.MeshStandardMaterial({ map: tex }))
    ob.rotation.y = -Math.PI / 2
    ob.position.set(OEDGE + 1.4, 5.4, -(sx - 45))
    this.root.add(ob)
    }

    if (note) {
      const nw = Math.max(512, Math.round(note.length * 19 + 60))
      const nt = boardTex(note, { bg: '#f2c230', border: '#1b1b1f', font: '700 34px system-ui, sans-serif', w: nw })
      const n = new THREE.Mesh(new THREE.PlaneGeometry((5 * nw) / 512, 0.95), new THREE.MeshStandardMaterial({ map: nt }))
      n.rotation.y = Math.PI / 2
      n.position.set(EDGE_X - 1.4, 4.4, -(sx - 45))
      this.root.add(n)
      this.addBack(n)
    }

    // stop mark board (faces the approaching driver)
    const stopTex = boardTex('STOP', { bg: LINE.accent, border: '#ffffff', fg: '#ffffff', font: '800 52px system-ui, sans-serif', w: 256, h: 128 })
    this.box(0.08, 2.8, 0.08, M.post, EDGE_X - 0.5, 2.5, -sx, false, false)
    const sb = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.65), new THREE.MeshStandardMaterial({ map: stopTex, emissive: '#ffffff', emissiveMap: stopTex, emissiveIntensity: 0.35 }))
    sb.position.set(EDGE_X - 0.5, 4.1, -sx + 0.05)
    this.root.add(sb)
    this.box(1.6, 0.03, 0.15, new THREE.MeshStandardMaterial({ color: '#ffffff' }), EDGE_X - 0.9, 1.12, -sx, false, false)
  }

  /** How far our boat is lifted by the swell just now (m) */
  private heave() {
    return 0.05 * Math.sin(this.t * 0.9) + 0.025 * Math.sin(this.t * 1.7)
  }

  /**
   * A Water Metro terminal: a floating pontoon under a white awning either side of the channel (one for
   * each direction), a gangway from it to a glazed terminal on piles, and a footbridge on to the shore.
   */
  private buildTerminal(sx: number, name: string, local: string, note: string | undefined) {
    const M = this.M
    const len = PLATFORM_TO - PLATFORM_FROM
    const zc = -(sx + (PLATFORM_FROM + PLATFORM_TO) / 2)
    const teal = (this.kwmTeal ??= new THREE.MeshStandardMaterial({ color: LINE.livery, roughness: 0.5 }))
    const white = (this.kwmWhite ??= new THREE.MeshStandardMaterial({ color: '#f1f4f4', roughness: 0.6, side: THREE.DoubleSide }))
    const steel = (this.kwmSteel ??= new THREE.MeshStandardMaterial({ color: '#aab2b7', metalness: 0.5, roughness: 0.4 }))
    const sign = new THREE.MeshStandardMaterial({ map: bilingualTex(local, name), roughness: 0.6, emissive: '#ffffff', emissiveMap: bilingualTex(local, name), emissiveIntensity: 0.25 })
    const signW = Math.max(6, Math.min(11, name.length * 0.35 + 3))
    this.buildEdge(sx, EDGE_X, 1, false)
    this.buildEdge(sx, OTHER_X + 1.65, -1, false)
    for (const side of [-1, 1] as const) {
      // u: metres back from the jetty's edge
      const X = (u: number) => (side < 0 ? EDGE_X - u : OTHER_X + 1.65 + u)
      const b = (w: number, h: number, d: number, m: THREE.Material, u: number, y: number, z: number, cast = false) => this.box(w, h, d, m, X(u), y, z, cast, true)
      // pontoon: a concrete float with a teal rubbing strip, posts and awning
      b(6.4, 1.9, len + 2, M.platform, 3.2, 0.15, zc, true)
      b(0.12, 0.35, len + 2, teal, 0, 0.75, zc)
      for (let z = zc - len / 2 + 2; z <= zc + len / 2 - 1; z += 9) {
        b(0.18, 3.2, 0.18, steel, 5.4, 2.7, z, true)
        b(5.2, 0.12, 0.12, steel, 3, 4.24, z)
      }
      const awning = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, len, 14, 1, true, -0.36, 0.72), white)
      awning.rotation.x = -Math.PI / 2
      awning.position.set(X(3), -4.2, zc)
      this.add(awning, true, false)
      for (const z of [zc - len / 2 - 0.9, zc + len / 2 + 0.9]) b(6.2, 0.06, 0.06, steel, 3.2, 2.05, z)
      for (const [z0, z1] of [[zc - len / 2 - 0.9, zc - 2], [zc + 2, zc + len / 2 + 0.9]]) for (const y of [1.6, 2.05]) b(0.06, 0.06, z1 - z0, steel, 6.3, y, (z0 + z1) / 2)
      // gangway, terminal and footbridge
      b(8.6, 0.2, 3.4, steel, 10.4, 1.02, zc)
      for (const dz of [-1.6, 1.6]) b(8.6, 0.06, 0.06, steel, 10.4, 2.05, zc + dz)
      for (const u of [16, 27]) for (const dz of [-10, -3.4, 3.4, 10]) b(0.7, 3, 0.7, M.concrete, u, -0.7, zc + dz)
      b(14, 0.4, 24, M.concrete, 21.5, 0.9, zc, true)
      b(11, 3.4, 21, M.glassWall, 21.5, 2.8, zc)
      for (const u of [16.1, 26.9]) for (const dz of [-10.4, -5.2, 5.2, 10.4]) b(0.3, 3.5, 0.3, white, u, 2.8, zc + dz, true)
      b(14.5, 0.9, 25, white, 21.5, 4.95, zc, true)
      b(14.7, 0.22, 25.2, teal, 21.5, 4.62, zc)
      b(8, 0.8, 14, white, 22.5, 5.8, zc, true)
      const shore = Math.abs(shoreX(side, -zc, LINE.water!.width) - X(0))
      b(shore - 26, 0.3, 4, M.concrete, (shore + 30) / 2, 0.95, zc)
      for (let u = 36; u < shore; u += 12) b(0.6, 2.6, 3, M.concrete, u, -0.4, zc)
      for (const dz of [-1.9, 1.9]) b(shore - 28, 0.06, 0.06, steel, (shore + 28) / 2, 2.05, zc + dz)
      // names: on the terminal, facing the water, and hanging over the pontoon
      const board = new THREE.Mesh(new THREE.PlaneGeometry(signW * 1.3, 2.1), sign)
      board.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2
      board.position.set(X(14.1), 5.9, zc)
      this.root.add(board)
      for (const dz of [-6, 9]) {
        const hang = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.75), sign)
        hang.position.set(X(3.4), 3.8, zc + dz)
        this.root.add(hang)
        this.addBack(hang)
      }
      if (note) {
        const nw = Math.max(512, Math.round(note.length * 19 + 60))
        const n = new THREE.Mesh(new THREE.PlaneGeometry((3.4 * nw) / 512, 0.65), new THREE.MeshStandardMaterial({ map: boardTex(note, { bg: '#f2c230', border: '#1b1b1f', font: '700 34px system-ui, sans-serif', w: nw }) }))
        n.rotation.y = board.rotation.y
        n.position.set(X(6), 3.3, zc - 9)
        this.root.add(n)
        this.addBack(n)
      }
    }
    // where to stop
    const stop = boardTex('STOP', { bg: LINE.accent, border: '#ffffff', fg: '#ffffff', font: '800 52px system-ui, sans-serif', w: 256, h: 128 })
    this.box(0.08, 2.4, 0.08, M.post, EDGE_X - 0.5, 2.3, -sx, false, false)
    const sb = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshStandardMaterial({ map: stop, emissive: '#ffffff', emissiveMap: stop, emissiveIntensity: 0.35 }))
    sb.position.set(EDGE_X - 0.5, 3.4, -sx + 0.05)
    this.root.add(sb)
  }
  private kwmSteel: THREE.MeshStandardMaterial | null = null
  private kwmTeal: THREE.MeshStandardMaterial | null = null
  private kwmWhite: THREE.MeshStandardMaterial | null = null

  /**
   * A platform's edge, as painted on the real ones: the yellow edge band with "mind the gap" in red
   * in the local language, a lime boarding mark at each door of a stopped train, a yellow line to stand behind and,
   * below the street, a terracotta tactile strip. `side` is 1 for our platform (edge on its right,
   * trains running up) and -1 for the other (edge on its left, trains running down). Orange danger
   * stickers go on the third rail's cover alongside.
   */
  private buildEdge(sx: number, edge: number, side: 1 | -1, underground: boolean) {
    const M = this.M
    const len = PLATFORM_TO - PLATFORM_FROM
    const zc = -(sx + (PLATFORM_FROM + PLATFORM_TO) / 2)
    const back = -side // from the edge into the platform
    const flat = (w: number, mat: THREE.Material, d: number, y = 1.112) => {
      const g = new THREE.PlaneGeometry(len, w, Math.round(len / 5), 1)
      const p = new THREE.Mesh(g, mat)
      // text runs along the edge, its top towards the track, for someone on the platform facing the train
      p.rotation.set(-Math.PI / 2, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0, 'YXZ')
      p.position.set(edge + back * d, y, zc)
      p.receiveShadow = true
      this.root.add(p)
    }
    if (!this.gapMat) {
      const t = gapTex()
      t.repeat.set(len / ((1024 / 64) * 0.38), 1)
      this.gapMat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 })
    }
    flat(0.38, this.gapMat, 0.19, 1.114)
    flat(0.12, M.yellow, 1.55)
    if (underground) flat(0.3, M.terracotta, 2.2)
    // boarding marks where the doors stop
    const doors = side > 0 ? doorPositions(sx, 1) : doorPositions(sx + PLATFORM_FROM + PLATFORM_TO, -1)
    const marks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.01, 1.3), M.lime, doors.length)
    const m = new THREE.Matrix4()
    doors.forEach((d, i) => marks.setMatrixAt(i, m.makeTranslation(edge + back * 0.95, 1.112, -d)))
    this.add(marks, false, true)
    // stickers on the third rail cover, facing the platform
    if (overhead() || MONO || WATER) return
    if (!this.dangerMat) this.dangerMat = new THREE.MeshStandardMaterial({ map: dangerTex(), roughness: 0.6 })
    const rx = side > 0 ? THIRD_RAIL - 0.087 : OTHER_X - THIRD_RAIL + 0.087
    const n = Math.floor(len / 8)
    const st = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.2, 0.11), this.dangerMat, n)
    const r = new THREE.Matrix4().makeRotationY(side > 0 ? -Math.PI / 2 : Math.PI / 2)
    for (let i = 0; i < n; i++) st.setMatrixAt(i, m.makeTranslation(rx, 0.34, -(sx + PLATFORM_FROM + 4 + i * 8)).multiply(r))
    this.add(st)
  }

  /**
   * What you see of an elevated station from the road, after the real ones (e.g. Srirampura): a row
   * of fluted navy columns down the median carrying red-painted crossheads under the platforms, and
   * a cream concourse slung across the whole road under the middle of the station, with an open
   * railed gallery, warm-lit glazing, blue name boards on its fascia and stairs down to each footpath.
   */
  private buildStreetLevel(name: string, local: string, z0: number, z1: number, rw: number, rcx: number) {
    const M = this.M
    const len = z1 - z0
    const zc = (z0 + z1) / 2
    // where the other line passes underneath, nothing of ours may stand in its way
    const crossZ = this.cross && this.cross.deckY < 0 ? -this.cross.at : null
    const clear = (z: number, pad: number) => crossZ === null || Math.abs(z - crossZ) > pad

    const CT = -3.7 // underside of the crossheads (the deck is at -2.2)
    const CF = -7.4 // concourse floor
    const CY0 = -8.2 // underside of the concourse slab: buses pass beneath
    const cx0 = -15.4 // concourse spans the road, footpath to footpath
    const cx1 = 19.6
    const cw = cx1 - cx0
    const ccx = (cx0 + cx1) / 2
    const cl = Math.min(72, len * 0.5)
    const cz0 = zc - cl / 2
    const cz1 = zc + cl / 2
    const inConcourse = (z: number) => z > cz0 + 1 && z < cz1 - 1

    // ---- median columns and their crossheads, every 15 m along the station ----
    const bents: number[] = []
    for (let z = z0 + 7; z < z1 - 4; z += 15) if (clear(z, 14)) bents.push(z)
    const colTop = CT - 0.7
    const m = new THREE.Matrix4()
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, place: ((m: THREE.Matrix4) => void)[], cast = true) => {
      if (!place.length) return
      const im = new THREE.InstancedMesh(geo, mat, place.length)
      place.forEach((p, i) => {
        p(m.identity())
        im.setMatrixAt(i, m)
      })
      this.add(im, cast, true)
    }
    inst(fluted(1.3, 28), M.navy, bents.map((z) => (m: THREE.Matrix4) => m.makeScale(1, colTop - GROUND_Y, 1).setPosition(DECK_CX, GROUND_Y, z)))
    // crosshead: a long red beam under the platforms, deeper over the column
    inst(new THREE.BoxGeometry(rw - 3, 1.5, 2.8), M.crosshead, bents.map((z) => (m: THREE.Matrix4) => m.setPosition(rcx, CT + 0.75, z)))
    inst(new THREE.BoxGeometry(5.2, 0.7, 2.6), M.crosshead, bents.map((z) => (m: THREE.Matrix4) => m.setPosition(DECK_CX, CT - 0.35, z)))

    // ---- concourse: split round the other line where it passes through underneath ----
    const pieces: [number, number][] = crossZ !== null && crossZ > cz0 && crossZ < cz1 ? [[cz0, crossZ - 12], [crossZ + 12, cz1]] : [[cz0, cz1]]
    const glaze = glazingTex()
    const railPosts: ((m: THREE.Matrix4) => void)[] = []
    const sign = streetSignTex(local, name)
    const sImg = sign.image as HTMLCanvasElement
    const sh = 1.7
    const sw = (sImg.width / sImg.height) * sh
    const signMat = new THREE.MeshStandardMaterial({ map: sign, roughness: 0.5, emissive: '#ffffff', emissiveMap: sign, emissiveIntensity: 0.3 })
    const signAt = (x: number, z: number, ry: number) => {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), signMat)
      s.position.set(x, CT - 1.0, z)
      s.rotation.y = ry
      this.add(s)
    }
    for (const [a, b] of pieces) {
      const l = b - a
      const c = (a + b) / 2
      // floor slab, with a darker soffit band
      this.box(cw, CF - CY0, l, M.cream, ccx, (CY0 + CF) / 2, c, true, true)
      this.box(cw - 0.6, 0.25, l - 0.6, M.creamDark, ccx, CY0 - 0.12, c, false, true)
      // glazed hall set back behind the gallery, lit warm from inside
      const t = glaze.clone()
      t.repeat.set(l / 4, 1)
      t.needsUpdate = true
      const hall = new THREE.MeshStandardMaterial({ map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.35, roughness: 0.3 })
      this.box(cw - 2.6, CT - CF, l - 2.6, hall, ccx, (CF + CT) / 2, c, false, true)
      // gallery parapet and the fascia band above it, all round
      const ring = (h: number, y: number, t: number, out: number) => {
        this.box(t, h, l + 2 * out, M.cream, cx0 - out + t / 2, y, c, true, true)
        this.box(t, h, l + 2 * out, M.cream, cx1 + out - t / 2, y, c, true, true)
        this.box(cw + 2 * out, h, t, M.cream, ccx, y, a - out + t / 2, true, true)
        this.box(cw + 2 * out, h, t, M.cream, ccx, y, b + out - t / 2, true, true)
      }
      ring(1.0, CF + 0.5, 0.3, 0)
      ring(1.4, CT - 0.7, 0.45, 0.15)
      // railing on the parapet: two rails and posts
      const RY = CF + 1.0
      for (const y of [RY + 0.5, RY + 1.0]) {
        this.box(0.06, 0.06, l, M.railing, cx0 + 0.15, y, c, false, false)
        this.box(0.06, 0.06, l, M.railing, cx1 - 0.15, y, c, false, false)
        this.box(cw, 0.06, 0.06, M.railing, ccx, y, a + 0.15, false, false)
        this.box(cw, 0.06, 0.06, M.railing, ccx, y, b - 0.15, false, false)
      }
      for (let z = a + 1; z < b; z += 2) for (const x of [cx0 + 0.15, cx1 - 0.15]) railPosts.push((m) => m.setPosition(x, RY + 0.5, z))
      for (let x = cx0 + 1; x < cx1; x += 2) for (const z of [a + 0.15, b - 0.15]) railPosts.push((m) => m.setPosition(x, RY + 0.5, z))
      // blue name boards on the fascia: both ends, facing up and down the road, and both sides
      signAt(ccx, a - 0.3, Math.PI)
      signAt(ccx, b + 0.3, 0)
      signAt(cx0 - 0.4, c, -Math.PI / 2)
      signAt(cx1 + 0.4, c, Math.PI / 2)
    }
    inst(new THREE.BoxGeometry(0.05, 1.0, 0.05), M.railing, railPosts, false)

    // cream fluted columns at the footpaths carry the concourse's outer edges, green band at the foot
    const feet: [number, number][] = []
    for (const z of bents) if (inConcourse(z)) for (const x of [cx0 + 1, cx1 - 1]) feet.push([x, z])
    inst(fluted(0.8, 20), M.cream, feet.map(([x, z]) => (m: THREE.Matrix4) => m.makeScale(1, CY0 - GROUND_Y, 1).setPosition(x, GROUND_Y, z)))
    inst(new THREE.CylinderGeometry(0.84, 0.84, 1.1, 20).translate(0, 0.55, 0), M.green, feet.map(([x, z]) => (m: THREE.Matrix4) => m.setPosition(x, GROUND_Y, z)), false)

    // ---- stairs down to each footpath, alongside the concourse ----
    const rise = CF - GROUND_Y
    const run = 13
    const ang = Math.atan2(rise, run)
    const SL = Math.hypot(rise, run)
    for (const [x, ztop, dz] of [
      [cx0 - 1.7, cz0 + 4, -1],
      [cx1 + 1.7, cz1 - 4, 1],
    ] as const) {
      if (!clear(ztop + (dz * run) / 2, 20)) continue
      const g = new THREE.Group()
      const part = (w: number, h: number, px: number, py: number, mat: THREE.Material) => {
        const p = new THREE.Mesh(new THREE.BoxGeometry(w, h, SL, 1, 1, 3), mat)
        p.position.set(px, py, 0)
        p.castShadow = p.receiveShadow = true
        g.add(p)
      }
      part(2.6, 0.5, 0, 0, M.creamDark)
      for (const s of [-1.4, 1.4]) part(0.25, 1.4, s, 0.45, M.cream)
      g.position.set(x, (CF + GROUND_Y) / 2, ztop + (dz * run) / 2)
      g.rotation.x = dz * ang
      this.add(g)
      // landing joining the stair head to the gallery
      this.box(3.2, CF - CY0, 4, M.cream, x + (x < ccx ? 0.2 : -0.2), (CY0 + CF) / 2, ztop - dz * 2, true, true)
    }

    // ---- street lights down the median between the columns, outside the concourse ----
    const poles: ((m: THREE.Matrix4) => void)[] = []
    for (let i = 0; i + 1 < bents.length; i++) {
      const z = (bents[i] + bents[i + 1]) / 2
      if (z < cz0 - 6 || z > cz1 + 6) poles.push((m) => m.setPosition(DECK_CX, GROUND_Y, z))
    }
    const PH = 8.5
    inst(new THREE.CylinderGeometry(0.09, 0.14, PH, 8).translate(0, PH / 2, 0), M.post, poles, false)
    inst(new THREE.BoxGeometry(5.6, 0.1, 0.1).translate(0, PH - 0.2, 0), M.post, poles, false)
    for (const s of [-1, 1]) inst(new THREE.BoxGeometry(0.7, 0.16, 0.35).translate(s * 2.75, PH - 0.32, 0), M.lamp, poles, false)
  }

  /**
   * An underground station, after the Purple Line's (Cubbon Park, Vidhana Soudha, City Railway
   * Station): a box under the street with a platform each side of the tracks and a bare concrete
   * wall between them, a purple band and cable runs along it. Each platform has a low tiled ceiling
   * with light strips along the edge, round stainless columns, beige granite with a terracotta
   * tactile strip, and at its middle a stair and escalator up through an opening to the concourse
   * above, a stainless bulkhead over their foot carrying the "Towards …" board. The concourse has a
   * slatted ceiling, glass balustrades round the openings, the ticket gates and a customer-care booth.
   * Both platforms are built the same way, the second turned round about the middle of the station.
   */
  private buildHall(sx: number, name: string, local: string) {
    for (const m of [1, -1] as const) {
      const g = this.hallSide(sx, name, local, m)
      g.position.set(m > 0 ? 0 : 2 * DECK_CX, 0, -(sx + (PLATFORM_FROM + PLATFORM_TO) / 2))
      g.rotation.y = m > 0 ? 0 : Math.PI
      this.root.add(g)
    }
  }

  private floorTile: THREE.MeshStandardMaterial | null = null

  /** One platform of an underground station and the half of the concourse above it, in the station's own coordinates */
  private hallSide(sx: number, name: string, local: string, m: 1 | -1) {
    const M = this.M
    if (!this.floorTile) this.floorTile = new THREE.MeshStandardMaterial({ map: speckleTex('#d6c0a6'), roughness: 0.25, metalness: 0.08 })
    const floorTile = this.floorTile
    const g = new THREE.Group()
    const OC = (PLATFORM_FROM + PLATFORM_TO) / 2
    /** z of a point `off` line metres from the stop mark (this platform's trains running towards +off) */
    const Z = (off: number) => -(off - OC)
    const H0 = PLATFORM_FROM - 4
    const H1 = PLATFORM_TO + 4
    const XB = EDGE_X - 6.3 // back of the platform
    const XE = EDGE_X
    const XC = DECK_CX // middle of the wall between the tracks
    const VA = STAIR_TOP
    const VB = STAIR_FOOT
    const VX1 = XB + 3.55 // the opening over the stairs reaches this far out from the back wall
    const R = CONC_FLOOR - 1.1
    const num = m > 0 ? 1 : 2
    const dest = STATIONS[m > 0 ? STATIONS.length - 1 : 0]
    const at = (off: number) => (m > 0 ? sx + off : sx + PLATFORM_FROM + PLATFORM_TO - off) // line position

    const put = <T extends THREE.Object3D>(o: T, cast = false) => {
      o.castShadow = cast
      o.receiveShadow = true
      g.add(o)
      return o
    }
    /** a box from x0 to x1, y0 to y1, over line metres a to b; `tile` keeps a texture at that many metres */
    const B = (x0: number, x1: number, y0: number, y1: number, a: number, b: number, mat: THREE.Material, cast = false, tile = 0) => {
      const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, b - a, 1, 1, Math.max(1, Math.round((b - a) / 5)))
      if (tile) uvScale(geo, (b - a) / tile, (y1 - y0) / tile)
      const o = new THREE.Mesh(geo, mat)
      o.position.set((x0 + x1) / 2, (y0 + y1) / 2, Z((a + b) / 2))
      return put(o, cast)
    }
    /** a horizontal surface, facing up or down */
    const F = (x0: number, x1: number, a: number, b: number, y: number, mat: THREE.Material, up: boolean, tile: number) => {
      const geo = uvScale(new THREE.PlaneGeometry(x1 - x0, b - a, 1, Math.max(1, Math.round((b - a) / 5))), (x1 - x0) / tile, (b - a) / tile)
      const o = new THREE.Mesh(geo, mat)
      o.rotation.x = up ? -Math.PI / 2 : Math.PI / 2
      o.position.set((x0 + x1) / 2, y, Z((a + b) / 2))
      return put(o)
    }
    /** a flat sign; ry 0 faces the rear of the platform, π its front end, π/2 the track, -π/2 the back wall */
    const S = (w: number, h: number, mat: THREE.Material, x: number, y: number, off: number, ry: number) => {
      const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat)
      o.position.set(x, y, Z(off))
      o.rotation.y = ry
      return put(o)
    }
    const lit = (tex: THREE.Texture, k = 0.35) => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: k })
    const aspect = (t: THREE.Texture) => (t.image as HTMLCanvasElement).width / (t.image as HTMLCanvasElement).height
    /** a sign hanging under the platform ceiling on two rods, readable from both ends of the platform */
    const hang = (w: number, h: number, mat: THREE.Material, x: number, y: number, off: number) => {
      S(w, h, mat, x, y, off - 0.02, 0)
      S(w, h, mat, x, y, off + 0.02, Math.PI)
      B(x - w / 2, x + w / 2, y - h / 2, y + h / 2, off - 0.02, off + 0.02, M.dark)
      for (const dx of [-w * 0.35, w * 0.35]) B(x + dx - 0.02, x + dx + 0.02, y + h / 2, PLAT_CEIL, off - 0.02, off + 0.02, M.post)
    }
    /** line-metre ranges of this side, less the stair opening */
    const besideStairs: [number, number][] = [
      [H0, VA],
      [VB, H1],
    ]

    // ---- walls ----
    B(XB - 0.5, XB, -2.2, CONC_TOP, H0, H1, M.wallCream, true)
    B(XB, XB + 0.03, 1.1, 2.3, H0, H1, M.skirting, false, 1.4)
    for (const e of [H0, H1]) {
      B(XB - 0.5, DECK_L - 0.6, -2.2, TUN_TOP, e - 0.25, e + 0.25, M.wallCream, true)
      B(XB - 0.5, XC, TUN_TOP, CONC_TOP, e - 0.25, e + 0.25, M.wallCream, true)
    }
    // the wall between the tracks: bare concrete, a band of the line's colour, cables, downpipes
    B(XC - 0.25, XC, -0.3, TUN_TOP, H0, H1, M.concreteWall, true, 6)
    B(XC - 0.27, XC - 0.25, 2.55, 2.67, H0, H1, M.pink)
    for (const y of [3.3, 3.52, 3.74, 5.6]) B(XC - 0.31, XC - 0.26, y, y + 0.05, H0, H1, M.dark)
    for (let off = H0 + 9; off < H1 - 4; off += 24) B(XC - 0.36, XC - 0.28, 0.1, TUN_TOP, off, off + 0.09, M.post)
    const cp = Math.max(0, at(-36))
    S(0.32, 0.48, lit(chainageTex(Math.floor(cp / 1000), Math.floor((cp % 1000) / 100) * 100), 0.15), XC - 0.26, 2.05, -36, -Math.PI / 2)
    for (const [off, left] of [
      [H1 - 14, true],
      [H0 + 14, false],
    ] as const) {
      const t = emergencyTex(left)
      S(1.6, 1.6 / aspect(t), lit(t, 0.6), XC - 0.27, 4.4, off, -Math.PI / 2)
    }

    // ---- platform ceiling, tiled, with light strips along the edge; an opening over the stairs ----
    for (const [a, b] of besideStairs) {
      B(XB, XE + 0.25, PLAT_CEIL, TUN_TOP, a, b, M.wallCream)
      F(XB, XE + 0.25, a, b, PLAT_CEIL - 0.005, M.ceilTile, false, 0.6)
      B(XB + 1.2, XB + 1.45, PLAT_CEIL - 0.06, PLAT_CEIL - 0.005, a + 1, b - 1, M.strip)
    }
    B(VX1, XE + 0.25, PLAT_CEIL, TUN_TOP, VA, VB, M.wallCream)
    F(VX1, XE + 0.25, VA, VB, PLAT_CEIL - 0.005, M.ceilTile, false, 0.6)
    B(XE - 0.75, XE - 0.5, PLAT_CEIL - 0.06, PLAT_CEIL - 0.005, H0 + 2, H1 - 2, M.strip)
    B(XE - 3.4, XE - 3.15, PLAT_CEIL - 0.06, PLAT_CEIL - 0.005, H0 + 2, H1 - 2, M.strip)

    // ---- round stainless columns down the platform ----
    const cols: number[] = []
    for (let off = PLATFORM_FROM + 8; off < PLATFORM_TO - 4; off += 12) if (off < VA - 2 || off > VB + 3) cols.push(off)
    const colIm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.42, PLAT_CEIL - 1.1, 24), M.stainless, cols.length)
    const mx = new THREE.Matrix4()
    cols.forEach((off, i) => colIm.setMatrixAt(i, mx.makeTranslation(XE - 3.3, (1.1 + PLAT_CEIL) / 2, Z(off))))
    put(colIm, true)

    // ---- stairs and escalator up to the concourse ----
    const n = 40
    const rr = R / n
    const tread = STAIR_RUN / n
    const steps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), floorTile, n)
    const sc = new THREE.Vector3()
    const q = new THREE.Quaternion()
    const pos = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      const h = (i + 1) * rr
      steps.setMatrixAt(i, mx.compose(pos.set(XB + 1.05, 1.1 + h / 2, Z(VB - (i + 0.5) * tread)), q, sc.set(1.9, h, tread)))
    }
    put(steps, true)
    const slope = new THREE.Group()
    const L = Math.hypot(R, STAIR_RUN)
    slope.position.set(0, 1.1 + R / 2, Z((VA + VB) / 2))
    slope.rotation.x = -Math.atan2(R, STAIR_RUN)
    g.add(slope)
    const along = (w: number, h: number, x: number, y: number, mat: THREE.Material, cast = false) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, L, 1, 1, 3), mat)
      o.position.set(x, y, 0)
      o.castShadow = cast
      o.receiveShadow = true
      slope.add(o)
    }
    // escalator: dark treads, stainless skirts, black handrails
    along(1.05, 0.9, XB + 2.825, -0.45, M.stepDark, true)
    for (const x of [XB + 2.25, XB + 3.4]) {
      along(0.1, 1.0, x, 0.45, M.stainless, true)
      along(0.12, 0.1, x, 1.0, M.handrail)
    }
    along(0.04, 1.0, XB + 2.12, 0.55, M.glassRail) // glass between stair and escalator
    along(0.06, 0.06, XB + 2.12, 1.08, M.stainless)
    along(0.06, 0.06, XB + 0.12, 0.95, M.stainless) // handrail on the wall
    B(XB + 2.3, XB + 3.35, 1.1, 1.13, VB, VB + 1.6, M.stainless) // landing plate at the foot
    // the opening over them: stainless bulkhead over the foot, glass balustrade round it upstairs
    B(XB, VX1 + 0.05, 4.3, CONC_FLOOR, VB - 0.04, VB + 0.04, M.stainless, true)
    const dir = directionTex(num, dest.local, dest.name, false)
    const dw = Math.min(3.4, 0.62 * aspect(dir))
    S(dw, dw / aspect(dir), lit(dir, 0.45), (XB + VX1) / 2, 4.95, VB - 0.05, 0)
    const out = navySignTex(CITY.text.wayOut, 'Way out', '↑')
    S(1.9, 1.9 / aspect(out), lit(out, 0.45), (XB + VX1) / 2, 5.1, VB + 0.05, Math.PI)
    B(VX1, VX1 + 0.03, CONC_FLOOR, CONC_FLOOR + 1.1, VA, VB, M.glassRail)
    B(VX1 - 0.03, VX1 + 0.06, CONC_FLOOR + 1.1, CONC_FLOOR + 1.16, VA, VB, M.stainless)
    B(XB, VX1, CONC_FLOOR, CONC_FLOOR + 1.1, VB - 0.03, VB, M.glassRail)
    B(XB, VX1, CONC_FLOOR + 1.1, CONC_FLOOR + 1.16, VB - 0.06, VB + 0.03, M.stainless)
    // terracotta guide line from the stair foot to the edge
    B(XB + 1.0, XE - 2.2, 1.1, 1.113, VB + 3.0, VB + 3.3, M.terracotta)

    // ---- signs and fittings on the platform ----
    const pn = lit(hangingNumberTex(num), 0.3)
    for (const off of [-18, -112]) hang(0.5, 0.75, pn, XE - 1.3, 4.35, off)
    const kol = lit(kolamTex(), 0.25)
    for (const off of [-40, -128]) hang(2.4, 0.75, kol, XE - 1.6, 4.35, off)
    const pid = lit(indicatorTex(dest.local, 2 + ((sx / 10) % 6 | 0)), 0.55)
    for (const off of [-8, -88]) hang(1.5, 0.64, pid, XB + 3.4, 4.15, off)
    // the station's name along the back wall
    const nameTex = bilingualTex(local, name)
    const ph = 1.2
    const pw = ph * aspect(nameTex)
    const nameMat = lit(nameTex, 0.3)
    for (let off = PLATFORM_FROM + 12; off < PLATFORM_TO - pw / 2; off += 30)
      if (off + pw / 2 < VA - 1 || off - pw / 2 > VB + 1) S(pw, ph, nameMat, XB + 0.04, 3.5, off, Math.PI / 2)
    // fire hose cabinets and a pair of fire doors in the back wall
    for (const off of [-100, -22]) {
      B(XB, XB + 0.26, 1.3, 3.3, off - 0.6, off + 0.6, M.fireRed, true)
      S(0.9, 1.6, M.glass, XB + 0.27, 2.35, off, Math.PI / 2)
    }
    B(XB, XB + 0.08, 1.1, 3.6, -82 - 1, -82 + 1, M.fireRed)
    for (const d of [-0.45, 0.45]) S(0.5, 1.1, M.glass, XB + 0.09, 2.6, -82 + d, Math.PI / 2)
    // the front end: a clock, and the gate down to the walkway in the tunnel
    const clockCv = document.createElement('canvas')
    clockCv.width = 256
    clockCv.height = 80
    const clockTex = new THREE.CanvasTexture(clockCv)
    clockTex.colorSpace = THREE.SRGBColorSpace
    this.clocks.push({ canvas: clockCv, tex: clockTex, shown: '' })
    S(1.0, 0.32, lit(clockTex, 1), XB + 3.2, 3.9, H1 - 0.26, 0)
    const gate = canvasTex(128, 192, (c) => {
      c.fillStyle = '#121416'
      c.fillRect(0, 0, 128, 192)
      c.strokeStyle = '#b9bdc2'
      c.lineWidth = 5
      c.strokeRect(4, 4, 120, 188)
      c.lineWidth = 3
      for (let x = 16; x < 124; x += 12) {
        c.beginPath()
        c.moveTo(x, 8)
        c.lineTo(x, 188)
        c.stroke()
      }
      c.fillStyle = '#ffffff'
      c.fillRect(28, 40, 72, 34)
      c.fillStyle = '#d22'
      c.beginPath()
      c.arc(64, 57, 13, 0, Math.PI * 2)
      c.fill()
    })
    S(1.2, 1.9, new THREE.MeshStandardMaterial({ map: gate, roughness: 0.6 }), DECK_L - 1.4, 2.05, H1 - 0.26, 0)

    // ---- concourse: floor with the openings, slatted ceiling ----
    for (const [a, b] of besideStairs) {
      B(XB, XC, TUN_TOP, CONC_FLOOR - 0.01, a, b, M.slab)
      F(XB, XC, a, b, CONC_FLOOR, floorTile, true, 1.2)
    }
    B(VX1, XC, TUN_TOP, CONC_FLOOR - 0.01, VA, VB, M.slab)
    F(VX1, XC, VA, VB, CONC_FLOOR, floorTile, true, 1.2)
    B(XB, XB + 0.03, CONC_FLOOR, CONC_FLOOR + 1.2, H0, H1, M.skirting, false, 1.4)
    F(XB, XC, H0, H1, CONC_TOP - 0.01, M.slats, false, 2)
    for (const x of [XB + 2.2, XB + 6.2, XC - 0.6]) B(x - 0.07, x + 0.07, CONC_TOP - 0.07, CONC_TOP - 0.01, H0 + 3, H1 - 3, M.strip)
    // ticket gates across the concourse: stainless cabinets, maroon tops, green flaps
    const GZ = VB + 9
    const gx: number[] = []
    for (let x = XB + 0.7; x < XC - 0.3; x += 1.15) gx.push(x)
    const cab = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 1.0, 1.5), M.stainless, gx.length)
    const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.2, 0.55), M.gateTop, gx.length)
    const flap = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.45, 0.03), M.flap, gx.length)
    gx.forEach((x, i) => {
      cab.setMatrixAt(i, mx.makeTranslation(x, CONC_FLOOR + 0.5, Z(GZ)))
      cap.setMatrixAt(i, mx.makeTranslation(x, CONC_FLOOR + 1.05, Z(GZ) - 0.45))
      flap.setMatrixAt(i, mx.makeTranslation(x + 0.36, CONC_FLOOR + 0.62, Z(GZ)))
    })
    put(cab, true)
    put(cap)
    put(flap)
    // customer care booth beside the gates: a navy kolam fascia over the counter window
    B(XB, XB + 2.8, CONC_FLOOR, CONC_FLOOR + 2.7, GZ + 2, GZ + 6, M.wallCream, true)
    S(3.4, 1.9, lit(glazingTex(), 0.4), XB + 2.81, CONC_FLOOR + 1.6, GZ + 4, Math.PI / 2)
    B(XB, XB + 2.95, CONC_FLOOR + 2.7, CONC_FLOOR + 3.5, GZ + 1.9, GZ + 6.1, M.navy)
    const care = navySignTex(CITY.text.customerCare, 'Customer Care')
    S(2.6, 2.6 / aspect(care), lit(care, 0.4), XB + 2.96, CONC_FLOOR + 3.1, GZ + 3.2, Math.PI / 2)
    S(1.4, 0.75, lit(kolamTex(256, 128), 0.25), XB + 2.96, CONC_FLOOR + 3.1, GZ + 5.3, Math.PI / 2)
    // baggage scanner on the unpaid side
    B(XC - 2.6, XC - 1.5, CONC_FLOOR, CONC_FLOOR + 1.5, GZ + 3, GZ + 5.5, M.post, true)
    B(XC - 2.5, XC - 1.6, CONC_FLOOR + 0.7, CONC_FLOOR + 1.3, GZ + 2.95, GZ + 5.55, M.dark)
    S(pw, ph, nameMat, XB + 0.04, CONC_FLOOR + 2.6, -110, Math.PI / 2)
    return g
  }

  /** Redraw the platform clocks when the minute turns */
  private tickClocks() {
    if (!this.clocks.length) return
    const now = new Date()
    const txt = `${String(now.getHours()).padStart(2, '0')}${now.getSeconds() % 2 ? ':' : ' '}${String(now.getMinutes()).padStart(2, '0')}`
    for (const c of this.clocks) {
      if (c.shown === txt) continue
      c.shown = txt
      const x = c.canvas.getContext('2d')!
      x.fillStyle = '#0c0606'
      x.fillRect(0, 0, 256, 80)
      x.fillStyle = '#ff2a1a'
      x.font = '700 62px ui-monospace, Menlo, monospace'
      x.textAlign = 'center'
      x.textBaseline = 'middle'
      x.fillText(txt, 128, 44)
      c.tex.needsUpdate = true
    }
  }

  /** Terminus third track: its own viaduct behind the station, a turnout into the other track, and a stabled train. */
  private buildThirdTrack(sx: number) {
    const M = this.M
    const back = LINE_START
    const end = sx + TURNOUT_FROM
    const len = end - back
    const zc = -(back + len / 2)
    this.box(5.2, 2.2, len, M.concrete, THIRD_X, -1.1, zc, true, true)
    this.box(2.6, 0.2, len, M.plinth, THIRD_X, 0.0, zc, false, true)
    for (const r of [-0.75, 0.75]) this.box(0.08, 0.16, len, M.rail, THIRD_X + r, 0.18, zc, false, false)
    if (overhead()) {
      this.box(0.04, 0.04, len, M.wire, THIRD_X, WIRE_Y, zc, false, false)
      // masts on the outside of the third track, arms reaching in over it
      for (let s = back + 20; s < end - 5; s += 45) {
        this.box(0.35, 6.8, 0.35, M.mast, THIRD_X + 2.3, 3.4, -s, true, false)
        this.box(2.5, 0.2, 0.2, M.mast, THIRD_X + 1.15, WIRE_Y + 0.45, -s, true, false)
      }
    }
    // parapets only beyond the station; buffer stop at the far end
    const outLen = sx + PLATFORM_FROM - 20 - back
    for (const px of [THIRD_X - 2.48, THIRD_X + 2.48]) this.box(0.25, 1.0, outLen, M.concrete, px, 0.5, -(back + outLen / 2), true, true)
    this.box(2.4, 1.1, 0.6, M.yellow, THIRD_X, 0.75, -(back + 2), true, false)
    // carried on portal frames (the road's traffic lanes run underneath): a cross-beam from the
    // main line's median pillars out to a column beyond the outer lane, at the same 30 m spacing
    const colH = -2.2 - 1.3 - GROUND_Y
    const OUT_X = 18.4
    const portal = (s: number) => {
      this.box(OUT_X - DECK_CX, 1.3, 1.8, M.concreteDark, (OUT_X + DECK_CX) / 2, -2.85, -s, true, true)
      this.box(1.6, colH, 1.6, M.concrete, OUT_X, GROUND_Y + colH / 2, -s, true, true)
    }
    for (let x = LINE_START; x < LINE_END; x += 30) {
      if (x < sx + PLATFORM_FROM - 8 || (x > sx + PLATFORM_TO + 8 && x < sx + TURNOUT_TO - 40)) portal(x)
    }

    // the turnout: a diagonal run of deck, plinth and rails merging into the other track
    const dx = OTHER_X - THIRD_X
    const ds = TURNOUT_TO - TURNOUT_FROM
    const L = Math.hypot(dx, ds)
    const diag = new THREE.Group()
    const piece = (w: number, h: number, mat: THREE.Material, x: number, y: number, cast: boolean) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, L, 1, 1, Math.round(L / 5)), mat)
      m.position.set(x, y, 0)
      m.castShadow = cast
      m.receiveShadow = true
      diag.add(m)
    }
    piece(5.2, 2.2, M.concrete, 0, -1.1, true)
    piece(2.6, 0.2, M.plinth, 0, 0.0, false)
    for (const r of [-0.75, 0.75]) piece(0.08, 0.16, M.rail, r, 0.18, false)
    if (overhead()) piece(0.04, 0.04, M.wire, 0, WIRE_Y, false)
    diag.position.set((THIRD_X + OTHER_X) / 2, 0, -(sx + (TURNOUT_FROM + TURNOUT_TO) / 2))
    diag.rotation.y = Math.atan2(-dx, ds)
    this.root.add(diag)

    // a train stabled at platform 3, doors shut
    const stabled = this.buildTrain(77, STATIONS[STATIONS.length - 1].local)
    stabled.group.position.set(THIRD_X, 0, -sx)
    this.setLamps(stabled, true)
  }

  private buildSigns() {
    const M = this.M
    const sign = (x: number, kmh: number, restrict: boolean) => {
      const tex = canvasTex(128, 128, (c) => {
        c.fillStyle = '#fff'
        c.beginPath()
        c.arc(64, 64, 60, 0, Math.PI * 2)
        c.fill()
        c.lineWidth = 14
        c.strokeStyle = restrict ? '#d32f2f' : '#6b7076'
        c.beginPath()
        c.arc(64, 64, 52, 0, Math.PI * 2)
        c.stroke()
        c.fillStyle = '#111'
        c.font = '800 54px system-ui, sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(String(kmh), 64, 68)
      })
      this.box(0.08, 2.4, 0.08, M.post, DECK_L + 0.1, 2.2, -x, false, false)
      this.postArm(DECK_L + 0.1, x)
      const s = new THREE.Mesh(new THREE.CircleGeometry(0.5, 32), new THREE.MeshStandardMaterial({ map: tex, transparent: true }))
      s.position.set(DECK_L + 0.1, 3.5, -x + 0.06)
      this.root.add(s)
    }
    for (const z of LIMIT_ZONES) {
      sign(z.from, z.kmh, true)
      sign(z.to, LINE_MAX, false)
    }
  }

  /** Signal heads are built lazily from the game's signal list (positions are fixed) */
  private ensureSignals(g: Game) {
    if (this.signalsFor === g.signals) return
    this.signalsFor = g.signals
    this.signals = []
    for (const o of [...this.signalGroup.children]) {
      this.signalGroup.remove(o)
      ;(o as THREE.Mesh).geometry?.dispose()
    }
    // on the driver's left, facing the trains coming: the down line's are mirrored across the viaduct
    const sx = g.dir > 0 ? DECK_L + 0.1 : OTHER_X - DECK_L - 0.1
    const face = g.dir > 0 ? 0.18 : -0.18
    for (const s of g.signals) {
      for (const a of this.postArm(sx, s.x)) this.signalGroup.add(a)
      this.signalGroup.add(this.box(0.14, 3.6, 0.14, this.M.post, sx, 2.0, -s.x, false, false))
      this.signalGroup.add(this.box(0.6, 1.4, 0.35, new THREE.MeshStandardMaterial({ color: '#15181b' }), sx, 4.3, -s.x, true, false))
      const red = new THREE.MeshStandardMaterial({ color: '#3a1a1a', emissive: '#ff2a20', emissiveIntensity: 0 })
      const green = new THREE.MeshStandardMaterial({ color: '#163a22', emissive: '#2bff74', emissiveIntensity: 0 })
      const lamp = (mat: THREE.Material, y: number) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), mat)
        m.position.set(sx, y, -s.x + face)
        m.frustumCulled = false
        this.signalGroup.add(m)
      }
      lamp(red, 4.65)
      lamp(green, 4.0)
      this.signals.push({ red, green })
    }
  }

  private buildTrain(seed: number, dest: string): TrainModel {
    const M = this.M
    const group = new THREE.Group()
    const cars: Car[] = []
    const lampMat = () => new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1.5 })
    const frontLamp = lampMat()
    const rearLamp = lampMat()
    const num = trainNumber(seed, LINE.id)
    if (CITY.train === 'boat') {
      this.boats ??= new BoatFactory(this.env.texture)
      const t = this.boats.build(paint.livery, dest, num, frontLamp, rearLamp)
      this.wakes.push(t.wake)
      this.root.add(t.group)
      return { num, group: t.group, cars, modelled: t.cars, frontLamp, rearLamp, doorT: 0, setDest: t.setDest }
    }
    if (CITY.train !== 'mumbai') {
      this.metro ??= new MetroFactory(this.env.texture, CITY.train === 'emu' ? (CITY.id === 'mbs' ? 'emu-mumbai' : 'emu-chennai') : CITY.train === 'rmg' ? 'dmrc' : CITY.train === 'kolkata' ? (LINE.id === 'kk-green' ? 'dmrc' : 'medha') : CITY.train)
      const color = MONO ? monoLivery(seed).livery : CITY.train === 'bmrcl' || CITY.train === 'dmrc' ? paint.accent : paint.livery
      const t = this.metro.build(CARS, CAR_GAP, color, dest, num, frontLamp, rearLamp)
      this.addPantographs(t.cars.map((c) => c.car))
      this.root.add(t.group)
      return { num, group: t.group, cars, modelled: t.cars, frontLamp, rearLamp, doorT: 0, setDest: t.setDest }
    }
    const noseTex = noseTextures(dest, num)
    const noseMat = new THREE.MeshStandardMaterial({ map: noseTex.map, emissive: '#ffffff', emissiveMap: noseTex.glow, emissiveIntensity: 1.3, metalness: 0.35, roughness: 0.25 })

    for (let k = 0; k < CARS; k++) {
      const nose: Nose = k === 0 ? 'front' : k === CARS - 1 ? 'rear' : 'none'
      const car = new THREE.Group()
      car.rotation.y = Math.PI / 2
      car.position.z = k * (CAR_LEN + CAR_GAP) + CAR_LEN

      const canvas = document.createElement('canvas')
      canvas.width = (TU1 - TU0) * TS
      canvas.height = (TY1 - TY0) * TS
      drawCarSide(canvas.getContext('2d')!, nose, 0, seed * 10 + k, num, true)
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 8
      tex.repeat.set(1 / (TU1 - TU0), 1 / (TY1 - TY0))
      tex.offset.set(-TU0 / (TU1 - TU0), -TY0 / (TY1 - TY0))
            // the off side never opens: same livery, doors painted shut once
      const shutCanvas = document.createElement('canvas')
      shutCanvas.width = canvas.width
      shutCanvas.height = canvas.height
      drawCarSide(shutCanvas.getContext('2d')!, nose, 0, seed * 10 + k, num, false)
      const shutTex = tex.clone()
      shutTex.source = new THREE.TextureSource(shutCanvas) // a clone shares its image: setting .image would change both
      shutTex.needsUpdate = true
      let gloss = this.glossMaps.get(nose)
      if (!gloss) {
        gloss = tex.clone()
        gloss.source = new THREE.TextureSource(glossCanvas(shutCanvas))
        gloss.colorSpace = THREE.NoColorSpace
        gloss.needsUpdate = true
        this.glossMaps.set(nose, gloss)
      }
      const [sideMat, shutMat] = [tex, shutTex].map((map) => new THREE.MeshStandardMaterial({ map, metalness: 1, roughness: 1, metalnessMap: gloss, roughnessMap: gloss }))

      const depth = WIDTH - 2 * BEVEL
      const geo = new THREE.ExtrudeGeometry(carShape(nose), { depth, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 3, curveSegments: 14 })
      geo.translate(0, 0, -depth / 2)
      // platform (left) side doors animate; the right side stays shut
      const body = new THREE.Mesh(splitSides(shapeCabEnd(geo, nose)), [sideMat, shutMat, M.shell, noseMat])
      body.castShadow = true
      car.add(body)

      // underframe, bogies, roof unit
      const under = new THREE.Mesh(new THREE.BoxGeometry(CAR_LEN - 3, 0.25, 2.3), M.dark)
      under.position.set(CAR_LEN / 2, 0.85, 0)
      car.add(under)
      for (const b of [3.8, CAR_LEN - 3.8]) {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.45, 2.1), M.dark)
        frame.position.set(b, 0.62, 0)
        frame.castShadow = true
        car.add(frame)
        for (const w of [-0.95, 0.95]) {
          for (const side of [-0.78, 0.78]) {
            const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 18), M.wheel)
            wheel.rotation.x = Math.PI / 2
            wheel.position.set(b + w, 0.42, side)
            car.add(wheel)
          }
        }
      }
      const ac = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.38, 1.9), M.shell)
      ac.position.set(CAR_LEN / 2, TOP + 0.3, 0)
      ac.castShadow = true
      car.add(ac)

      // cab ends: coupler and lamps (mask, windscreen and LED are painted on the nose)
      if (nose !== 'none') {
        const front = nose === 'front'
        const coupler = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.36, 0.5), M.dark)
        coupler.position.set(front ? CAR_LEN + 0.15 : -0.15, 0.72, 0)
        car.add(coupler)
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.36), M.dark)
        head.position.set(front ? CAR_LEN + 0.5 : -0.5, 0.72, 0)
        car.add(head)

        const lampMatHere = front ? frontLamp : rearLamp
        // lamps at the lower corners: one in each black cluster
        for (const side of [-0.78, 0.78]) {
          const l = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.1), lampMatHere)
          l.rotation.y = front ? Math.PI / 2 : -Math.PI / 2
          l.position.set(front ? CAR_LEN + 0.09 : -0.09, 1.6, side)
          car.add(l)
        }
      }

      group.add(car)
      cars.push({ canvas, tex, nose, seed: seed * 10 + k, num })

      if (k < CARS - 1) {
        const gw = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.6, CAR_GAP + 0.4), M.dark)
        gw.position.set(0, 2.35, k * (CAR_LEN + CAR_GAP) + CAR_LEN + CAR_GAP / 2)
        group.add(gw)
      }
    }
    this.addPantographs(group.children.filter((o) => o instanceof THREE.Group))
    this.root.add(group)
    return { num, group, cars, modelled: [], frontLamp, rearLamp, doorT: 0, setDest: noseTex.setDest }
  }

  /** The other face of a hanging sign, so that it reads the right way round from behind too */
  private addBack(sign: THREE.Mesh) {
    const back = new THREE.Mesh(sign.geometry, sign.material)
    back.rotation.y = Math.PI
    back.position.z = -0.02
    sign.add(back)
  }

  /** Where the power is overhead: a pantograph on each of the two middle cars, at their outer ends, up against the wire */
  private addPantographs(cars: THREE.Object3D[]) {
    if (!overhead() || cars.length < 3) return
    cars[1].add(this.buildPantograph(CAR_LEN * 0.78, -1))
    cars[cars.length - 2].add(this.buildPantograph(CAR_LEN * 0.22, 1))
  }

  /** A single-arm pantograph on a car's roof at x (car's own axes: x along, z across), its knee pointing way f */
  private buildPantograph(x: number, f: 1 | -1) {
    const M = this.M
    const g = new THREE.Group()
    const part = (w: number, h: number, d: number, mat: THREE.Material, px: number, py: number, pz = 0) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
      o.position.set(px, py, pz)
      o.castShadow = true
      g.add(o)
      return o
    }
    /** A rod in the x-y plane from (ax, ay) to (bx, by) */
    const rod = (ax: number, ay: number, bx: number, by: number, t: number, pz = 0) => {
      const o = part(Math.hypot(bx - ax, by - ay), t, t, M.panto, (ax + bx) / 2, (ay + by) / 2, pz)
      o.rotation.z = Math.atan2(by - ay, bx - ax)
    }
    // base frame on four insulators
    for (const ix of [-0.75, 0.75])
      for (const iz of [-0.5, 0.5]) {
        const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.22, 10), M.insulator)
        ins.position.set(x + ix, TOP + 0.11, iz)
        g.add(ins)
      }
    part(1.8, 0.08, 1.2, M.panto, x, TOP + 0.26)
    // lower arm out to the knee, upper arm back over the base to the head
    const hingeX = x - f * 0.7
    const hingeY = TOP + 0.32
    const kneeX = x + f * 0.85
    const kneeY = (hingeY + WIRE_Y) / 2 + 0.02
    const headY = WIRE_Y - 0.12
    rod(hingeX, hingeY, kneeX, kneeY, 0.1)
    rod(hingeX + f * 0.1, hingeY, kneeX, kneeY - 0.05, 0.04, 0.12) // the drive rod alongside
    for (const z of [-0.18, 0.18]) rod(kneeX, kneeY, x, headY, 0.05, z)
    part(0.2, 0.2, 0.25, M.dark, hingeX, hingeY) // the raising cylinder's housing
    // head: a frame across the car, two carbon strips on top touching the wire, and down-turned horns
    part(0.36, 0.05, 1.5, M.panto, x, WIRE_Y - 0.09)
    for (const sx of [-0.12, 0.12]) part(0.05, 0.04, 1.35, M.dark, x + sx, WIRE_Y - 0.04)
    for (const sz of [-1, 1]) {
      const horn = part(0.05, 0.05, 0.32, M.panto, x, WIRE_Y - 0.15, sz * 0.86)
      horn.rotation.x = sz * 0.6
    }
    return g
  }

  private setLamps(t: TrainModel, forward: boolean, headOn = true) {
    const head = new THREE.Color(headOn ? '#fffbe6' : '#3a3c40')
    const tail = new THREE.Color('#ff2a20')
    t.frontLamp.emissive.copy(forward ? head : tail)
    t.rearLamp.emissive.copy(forward ? tail : head)
    t.frontLamp.color.copy(t.frontLamp.emissive)
    t.rearLamp.color.copy(t.rearLamp.emissive)
  }

  // ------------------------------------------------------------------ frame

  /**
   * The LED destination display: the far terminus, or OUT OF SERVICE, alternating the local language and
   * English every few seconds like the real boards.
   */
  private updateDestination(g: Game) {
    const english = Math.floor(this.t / 4) % 2 === 1
    const end = STATIONS[terminusOf(g.dir)]
    const t = g.oos ? (english ? 'OUT OF SERVICE' : CITY.text.outOfService) : english ? end.name.split(' (')[0].toUpperCase() : end.local
    if (t === this.destKey) return
    this.destKey = t
    this.train.setDest(t)
  }

  /**
   * three's own frustum culling is off (it can't see the bend), so instead hide whatever static
   * scenery is well beyond the fog. Pieces that run the whole line (deck, road, ground) stay on.
   */
  /**
   * Cuts pieces that run the length of the line (rails, walls, rows of trees) into stretches, so only
   * those in view are drawn. The stretches share the original's vertices.
   */
  private splitLong() {
    const CHUNK = 400
    this.root.updateMatrixWorld(true)
    const v = new THREE.Vector3()
    const m4 = new THREE.Matrix4()
    const col = new THREE.Color()
    for (const o of [...this.root.children]) {
      if (!(o instanceof THREE.Mesh) || o.children.length || Array.isArray(o.material)) continue
      const box = new THREE.Box3().setFromObject(o)
      if (!(box.max.z - box.min.z > CHUNK * 2)) continue
      const bins = new Map<number, number[]>()
      const put = (z: number, ...k: number[]) => {
        const b = Math.floor(z / CHUNK)
        const list = bins.get(b)
        if (list) list.push(...k)
        else bins.set(b, k)
      }
      const parts: THREE.Mesh[] = []
      const geo = o.geometry as THREE.BufferGeometry
      if (o instanceof THREE.InstancedMesh) {
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m4)
          put(v.setFromMatrixPosition(m4).applyMatrix4(o.matrixWorld).z, i)
        }
        for (const list of bins.values()) {
          const p = new THREE.InstancedMesh(geo, o.material, list.length)
          list.forEach((i, k) => {
            o.getMatrixAt(i, m4)
            p.setMatrixAt(k, m4)
            if (o.instanceColor) {
              o.getColorAt(i, col)
              p.setColorAt(k, col)
            }
          })
          parts.push(p)
        }
        o.dispose()
      } else {
        const pos = geo.getAttribute('position')
        const at = (i: number) => (geo.index ? geo.index.getX(i) : i)
        const n = geo.index ? geo.index.count : pos.count
        for (let t = 0; t < n; t += 3) {
          const [a, b, c] = [at(t), at(t + 1), at(t + 2)]
          v.set((pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3, (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3)
          put(v.applyMatrix4(o.matrixWorld).z, a, b, c)
        }
        for (const list of bins.values()) {
          const g = new THREE.BufferGeometry()
          for (const [name, attr] of Object.entries(geo.attributes)) g.setAttribute(name, attr)
          g.setIndex(list)
          // its extent is that of its own triangles, not of all the shared vertices
          g.boundingBox = new THREE.Box3()
          for (const i of list) g.boundingBox.expandByPoint(v.fromBufferAttribute(pos, i))
          parts.push(new THREE.Mesh(g, o.material))
        }
      }
      for (const p of parts) {
        p.name = o.name
        p.position.copy(o.position)
        p.quaternion.copy(o.quaternion)
        p.scale.copy(o.scale)
        p.castShadow = o.castShadow
        p.receiveShadow = o.receiveShadow
        p.renderOrder = o.renderOrder
        this.root.add(p)
      }
      this.root.remove(o)
    }
  }

  /** Joins the small still pieces along the line, stretch by stretch, and those of each depot's yard */
  private joinScenery() {
    const box = new THREE.Box3()
    const size = new THREE.Vector3()
    const short = this.root.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && box.setFromObject(o).getSize(size).z < 60)
    mergeStatic(this.root, short, 120)
    // parked trains are hidden and simplified car by car, so they stay as they are
    const cars = new Set<THREE.Object3D>(this.metro?.cars.map((c) => c.car))
    for (const yard of this.yards) mergeStatic(yard, meshesUnder(yard, cars), 120)
  }

  /**
   * Scenery never moves, except all together when the line is turned round, so its matrices are
   * worked out only then instead of on every frame.
   */
  private freeze(obj: THREE.Object3D) {
    const update = obj.updateMatrixWorld.bind(obj)
    let done = -1
    obj.updateMatrixWorld = () => {
      if (done === this.turns) return
      done = this.turns
      update(true)
    }
  }
  private turns = 0
  private yards: THREE.Group[] = []

  /** The meshes under an object that cast shadows, to switch off while it is outside the shadow map */
  private castersOf(o: THREE.Object3D) {
    const list: THREE.Object3D[] = []
    o.traverse((c) => c.castShadow && list.push(c))
    return { list, on: true }
  }

  private collectCullables() {
    const box = new THREE.Box3()
    for (const obj of this.root.children) {
      if (obj === this.signalGroup) continue
      box.setFromObject(obj)
      if (box.isEmpty() || !Number.isFinite(box.min.z) || box.max.z - box.min.z > 3000) continue
      const size = box.getSize(new THREE.Vector3())
      this.cullables.push({ obj, z0: box.min.z, z1: box.max.z, mid: box.getCenter(new THREE.Vector3()), r: (size.length() / 2) * 1.1 + 2, shade: this.castersOf(obj) })
      this.freeze(obj)
    }
  }
  /**
   * Hides scenery too far along the line, and whatever the camera isn't looking at. three's own culling
   * can't be used: it tests where things stand on the straight line, before the track is bent. Things
   * near the camera always stay, as their shadows may fall into view.
   */
  private cullFar(frontZ: number) {
    // low graphics: a nearer haze, and nothing drawn beyond it
    const low = this.quality === 'low'
    const R = low ? 850 : 1500
    const cam = this.camera
    cam.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
    this.root.updateMatrixWorld()
    const near = (r: number) => this.sphere.center.distanceTo(cam.position) - r < 90
    // nothing further out than this can throw a shadow into the shadow map
    const shadeIf = (s: { list: THREE.Object3D[]; on: boolean }, r: number) => {
      const on = this.sphere.center.distanceTo(this.sun.target.position) - r < SHADOW_R * 2.2
      if (on === s.on) return
      s.on = on
      for (const o of s.list) o.castShadow = on
    }
    for (const c of this.cullables) {
      let on = c.z1 > frontZ - R && c.z0 < frontZ + R
      if (on) {
        this.sphere.radius = c.r
        bend(this.sphere.center.copy(c.mid).applyMatrix4(this.root.matrixWorld), this.sphere.center)
        on = near(c.r) || this.frustum.intersectsSphere(this.sphere)
        if (on) shadeIf(c.shade, c.r)
      }
      c.obj.visible = on
    }
    // modelled trains, car by car: out of view, or too far off for the small parts to show
    ;(this.boats ?? this.metro)?.cars.forEach((c) => {
      c.car.updateWorldMatrix(true, false)
      this.sphere.radius = 14
      bend(this.sphere.center.set(CAR_LEN / 2, 2, 0).applyMatrix4(c.car.matrixWorld), this.sphere.center)
      const on = near(14) || (this.frustum.intersectsSphere(this.sphere) && this.sphere.center.distanceTo(cam.position) < (low ? 500 : 1000))
      const fine = this.sphere.center.distanceTo(cam.position) < (low ? 45 : 85)
      if (c.car.visible !== on) c.car.visible = on
      for (const o of c.fine) o.visible = fine
      if (!on) return
      let shade = this.carShade.get(c)
      if (!shade) this.carShade.set(c, (shade = this.castersOf(c.car)))
      shadeIf(shade, 14)
    })
  }

  /** Distance along the rendered track: from the first station running up, from the last running down */
  private dispS(g: Game) {
    return g.dir > 0 ? g.x : STATIONS[STATIONS.length - 1].x - g.x
  }

  render(g: Game, dt: number, topH: number, botH: number) {
    this.t += dt
    const frontZ = -g.x // in the line's own (root) coordinates
    // running down, turn the line round: the down track comes to x = 0 and the far end comes first
    if (this.rootDir !== g.dir) {
      this.rootDir = g.dir
      this.turns++
      this.root.rotation.y = g.dir > 0 ? 0 : Math.PI
      this.root.position.set(g.dir > 0 ? 0 : OTHER_X, 0, g.dir > 0 ? 0 : -STATIONS[STATIONS.length - 1].x)
    }
    this.ensureSignals(g)
    this.updateDestination(g)
    // bounding volumes are in straight space, so three's culling would hide things on the curves
    const count = this.scene.children.length + this.root.children.length
    if (count !== this.culledCount) {
      this.culledCount = count
      this.scene.traverse((o) => (o.frustumCulled = false))
    }

    // our train
    this.train.group.position.z = -this.dispS(g)
    if (WATER) {
      this.water!.update(this.t)
      this.train.group.position.y = this.heave()
      this.other.group.position.y = 0.05 * Math.sin(this.t * 0.8 + 2)
      this.wakes[0].opacity = Math.min(0.8, Math.abs(g.v) / (LINE_MAX / 4))
      if (this.wakes[1]) this.wakes[1].opacity = 0.75
    }
    if (Math.abs(this.train.doorT - g.doorT) > 0.001) {
      this.train.doorT = g.doorT
      for (const c of this.train.cars) {
        drawCarSide(c.canvas.getContext('2d')!, c.nose, g.doorT, c.seed, c.num, true)
        c.tex.needsUpdate = true
      }
      // the leaves slide apart along the outside of the body
      for (const c of this.train.modelled) {
        c.leaves[0].position.x = -0.68 * g.doorT
        c.leaves[1].position.x = 0.68 * g.doorT
      }
    }
    this.setLamps(this.train, !g.reverse, this.lightsOn)
    if (this.headBeam) this.headBeam.visible = this.lightsOn && !g.reverse
    if (this.cabLights) {
      this.cabLights.lamp.visible = this.lightsOn
      this.cabLights.mat.emissiveIntensity = this.lightsOn ? 1.2 : 0
      this.cabLights.mat.color.set(this.lightsOn ? '#ffffff' : '#9a9ea4')
    }

    // train on the other track
    // (it always runs the opposite way to us, so on the up track while we run down)
    const d = g.dir
    if (this.other.group.position.x !== (d > 0 ? OTHER_X : 0)) {
      this.other.group.position.x = d > 0 ? OTHER_X : 0
      this.other.group.rotation.y = d > 0 ? Math.PI : 0
      this.other.setDest(STATIONS[terminusOf(-d as Dir)].local)
      this.otherZ = frontZ - d * (WATER ? 450 + this.rand() * 500 : 1400 + this.rand() * 900)
    }
    this.otherZ += (WATER ? LINE_MAX / 4.4 : 16) * d * dt
    if ((this.otherZ - frontZ) * d > 400) this.otherZ = frontZ - d * (WATER ? 450 + this.rand() * 500 : 1400 + this.rand() * 900)
    this.other.group.position.z = this.otherZ

    // traffic. Over a tunnel the street is raised; on the slopes down to a tunnel mouth the lanes are cut away
    this.traffic?.update(
      dt,
      frontZ,
      d,
      (z) => {
        const y = this.surfAt(-z)
        return y === GROUND_Y || y === SURF ? y : null
      },
      (x, y, z, r) => {
        this.sphere.radius = r + 3
        bend(this.sphere.center.set(x, y, z).applyMatrix4(this.root.matrixWorld), this.sphere.center)
        return this.sphere.center.distanceTo(this.camera.position) < 60 || this.frustum.intersectsSphere(this.sphere)
      },
    )

    // in a tunnel the daylight fades and the fog closes in, dark beyond the lamps
    this.dark += (this.tunnelDark(g.x) - this.dark) * Math.min(1, dt * 2)
    const k = this.dark
    this.hemi.intensity = HEMI + 0.05 * k
    const day = 1 - 0.85 * k
    this.scene.environmentIntensity = SKY_LIGHT * day
    this.metro?.setDaylight(day)
    this.traffic?.setDaylight(day)
    for (const m of this.indoorMats) m.envMapIntensity = 0.42 * day
    this.sun.intensity = SUN_INTENSITY * (1 - 0.92 * k)
    const fog = this.scene.fog as THREE.Fog
    fog.color.set(HAZE).lerp(TUNNEL_FOG, k)
    fog.near = 180 - 150 * k
    const far = this.quality === 'low' ? 800 : 1100
    fog.far = far + (300 - far) * k

    // signals
    g.signals.forEach((s, i) => {
      const m = this.signals[i]
      m.red.emissiveIntensity = s.red ? 3 : 0
      m.green.emissiveIntensity = s.red ? 0 : 3
    })

    this.updatePeople(g, dt)
    this.tickClocks()
    this.updateCrossTrain(dt)
    this.updateCab(g, dt)
    this.updateSaloon(g)

    // sun + shadows follow the train
    const at = bend(new THREE.Vector3(0, 0, -this.dispS(g) + (this.camMode === 'cab' ? -30 : 20)))
    this.aimSun(at)

    this.updateCamera(g, dt, topH, botH)
    this.cullFar(frontZ)
    // the car the camera rides in has its own detailed interior
    const riding = this.camMode === 'cab' ? 0 : this.camMode === 'saloon' ? saloonCar() : -1
    this.train.modelled.forEach((c, i) => c.hide.forEach((o) => {
      if (i === riding) o.visible = false
      else if (!c.fine.includes(o)) o.visible = true
    }))
    // low graphics: from inside the train a shadow one frame old can't be told apart, so draw them every other frame
    const shadows = this.renderer.shadowMap
    shadows.autoUpdate = this.quality === 'high' || riding < 0
    if (!shadows.autoUpdate) shadows.needsUpdate = this.shadowTurn = !this.shadowTurn
    this.frame.render()
  }

  private shadowTurn = false

  private culledCount = -1

  private updatePeople(g: Game, dt: number) {
    const seen = new Set<Person>()
    STATIONS.forEach((st, i) => {
      if (Math.abs(st.x - g.x) > 300) return
      for (const p of g.people[i]) {
        if (p.state === 'gone' || p.alpha <= 0) continue
        seen.add(p)
        let f = this.figs.get(p)
        if (!f) {
          f = this.freeFigs.pop()
          if (!f) {
            f = buildFigure()
            this.root.add(f.root)
          }
          let look = this.looks.get(p)
          if (!look) {
            look = randomLook(Math.random, p.color)
            this.looks.set(p, look)
          }
          dress(f, look)
          f.fresh = true
          f.fadeOff = 0
          f.walk = 0
          f.phase = Math.random() * Math.PI * 2
          this.figs.set(p, f)
        }
        this.placePerson(f, p, g.dir, dt)
      }
    })
    for (const [p, f] of this.figs) {
      if (seen.has(p)) continue
      f.root.visible = false
      setOpacity(f, 1)
      this.figs.delete(p)
      this.freeFigs.push(f)
    }
  }

  private placePerson(f: Figure, p: Person, dir: Dir, dt: number) {
    f.root.visible = true
    // running down, people use the other track's platform
    // below the street the stairs take up the back of the platform: people waiting there stand nearer the edge
    let d = p.d
    for (const st of STATIONS) {
      if (!st.underground) continue
      const rel = dir > 0 ? p.x - st.x : PLATFORM_FROM + PLATFORM_TO - (p.x - st.x)
      if (rel > STAIR_TOP - 1 && rel < STAIR_FOOT + 1) d = Math.min(d, 2.4)
    }
    let x = dir > 0 ? EDGE_X - 0.3 - d : OTHER_X + 1.65 + 0.3 + d
    let z = -p.x
    const moving = p.state === 'walk' || p.state === 'fade'
    if (p.state === 'fade') {
      // alighting passengers stroll on towards the exits as they fade out
      f.fadeOff += 1.3 * dt
      x -= Math.sin(f.yaw) * f.fadeOff
      z -= Math.cos(f.yaw) * f.fadeOff
    }
    // waiting passengers face the track, each at their own angle
    const look = f.look!
    let want = (dir > 0 ? -Math.PI / 2 : Math.PI / 2) + (look.seed - 0.5) * 1.6
    if (f.fresh) {
      f.fresh = false
      if (moving) {
        const dz = -(p.targetX - p.x)
        const dx = dir > 0 ? -(p.targetD - p.d) : p.targetD - p.d
        want = Math.atan2(-dx, -dz)
      }
      f.yaw = want
    } else {
      const vx = x - f.px
      const vz = z - f.pz
      const dist = Math.hypot(vx, vz)
      if (moving && dist > 1e-5) {
        want = Math.atan2(-vx, -vz)
        f.phase += (dist / 1.45) * Math.PI * 2
      }
      let diff = want - f.yaw
      diff = Math.atan2(Math.sin(diff), Math.cos(diff))
      f.yaw += diff * Math.min(1, dt * (moving ? 9 : 2.5))
    }
    f.px = x
    f.pz = z
    f.walk += ((moving ? 1 : 0) - f.walk) * Math.min(1, dt * 6)
    poseUpright(f, this.t)
    f.root.position.set(x, 1.1, z)
    f.root.rotation.y = f.yaw
    setOpacity(f, Math.max(0, Math.min(1, p.alpha)))
  }

  private updateCamera(g: Game, dt: number, topH: number, botH: number) {
    const frontZ = -this.dispS(g)
    const anchor = new THREE.Vector3(0, 0, frontZ)
    this.cab.visible = this.camMode === 'cab'
    if (this.saloon) this.saloon.visible = this.camMode === 'saloon'

    if (this.camMode === 'cab' || this.camMode === 'saloon') {
      const base = this.camMode === 'cab' ? EYE.clone().setX(EYE.x + this.cab.position.x) : saloonEye()
      // first person: driver's eye in the cab, with gentle sway that grows with speed
      const sp = Math.min(1, Math.abs(g.v) / 22)
      const swayX = Math.sin(this.t * 1.7) * 0.012 * sp + Math.sin(this.t * 7.3) * 0.004 * sp
      const swayY = Math.sin(this.t * 11.1) * 0.006 * sp + Math.sin(this.t * 2.3) * 0.004 * sp
      const eye = new THREE.Vector3(base.x + swayX, base.y + swayY + (WATER ? this.heave() : 0), frontZ + base.z)
      // turning with keys / buttons, or easing back to straight ahead after "Center"
      if (this.turnDir) this.yaw = clampYaw(this.yaw + this.turnDir * 1.4 * dt)
      if (this.recentering) {
        const k = 1 - Math.exp(-dt * 6)
        this.yaw -= this.yaw * k
        this.pitch += (-0.07 - this.pitch) * k
        if (Math.abs(this.yaw) < 0.002 && Math.abs(this.pitch + 0.07) < 0.002) this.recentering = false
      }
      this.camera.rotation.set(0, 0, 0)
      this.camera.rotation.order = 'YXZ'
      this.camera.rotation.y = this.yaw + trackAngle(-eye.z)
      this.camera.rotation.x = this.pitch
      this.camera.rotation.z = swayX * 0.6
      this.camera.fov = Math.max(35, Math.min(90, 72 * this.orbitZoom)) // wheel zooms the driver's view too
      bend(eye, this.camera.position)
      this.camOffset.copy(eye).sub(anchor)
      this.lookOffset.set(0, 2.3, -60)
    } else {
      let off: THREE.Vector3
      let look: THREE.Vector3
      let fov = 55
      if (this.camMode === 'side') {
        off = WATER ? new THREE.Vector3(27, 11.5, 27) : new THREE.Vector3(-17, 3.2, 26)
        look = WATER ? new THREE.Vector3(BOAT_X, 1.4, 9) : new THREE.Vector3(0, 2.4, 22)
        fov = 50
      } else {
        off = WATER ? new THREE.Vector3(BOAT_X, 9, 52) : new THREE.Vector3(-3.5, 12, 88)
        look = WATER ? new THREE.Vector3(BOAT_X, 1, -25) : new THREE.Vector3(0, 1.0, -45)
      }
      const k = 1 - Math.exp(-dt * 4)
      this.camOffset.lerp(off, k)
      this.lookOffset.lerp(look, k)
      // orbit the whole camera rig around the middle of the train
      const pivot = new THREE.Vector3(0, 2.2, (CARS * (CAR_LEN + CAR_GAP)) / 2)
      const relC = this.camOffset.clone().sub(pivot)
      const relL = this.lookOffset.clone().sub(pivot)
      relC.applyAxisAngle(UP, this.orbitYaw)
      relL.applyAxisAngle(UP, this.orbitYaw)
      const sph = new THREE.Spherical().setFromVector3(relC)
      sph.phi = Math.max(0.12, Math.min(1.52, sph.phi - this.orbitPitch))
      sph.radius = Math.max(8, sph.radius * this.orbitZoom)
      relC.setFromSpherical(sph)
      bend(anchor.clone().add(pivot).add(relC), this.camera.position)
      this.camera.lookAt(bend(anchor.clone().add(pivot).add(relL)))
      this.camera.fov += (fov - this.camera.fov) * k
    }
    // keep the scene centred in the area between the top display and the console
    this.camera.setViewOffset(this.W, this.H, 0, (botH - topH) / 2, this.W, this.H)
    this.camera.updateProjectionMatrix()
  }

  // ------------------------------------------------------------------ cab (first person)

  /** Drag to look around: turns your head in the cab, orbits the train from outside */
  look(dx: number, dy: number) {
    this.recentering = false
    if (this.camMode !== 'cab') {
      this.orbitYaw -= dx * 0.005
      this.orbitPitch += dy * 0.004
      return
    }
    this.yaw = clampYaw(this.yaw - dx * 0.004)
    this.pitch = Math.max(-0.7, Math.min(0.35, this.pitch - dy * 0.004))
  }
  /** -1 = turn left, 1 = turn right, 0 = stop */
  turn(dir: number) {
    this.recentering = false
    this.turnDir = -dir
  }
  /** Scroll to zoom the outside cameras in and out */
  zoom(deltaY: number) {
    this.orbitZoom = Math.max(0.15, Math.min(2.5, this.orbitZoom * Math.exp(deltaY * 0.001)))
  }

  /** Face straight down the track again (and put the outside cameras back where they were) */
  recenter() {
    this.recentering = true
    this.orbitYaw = this.orbitPitch = 0
    this.orbitZoom = 1
  }

  private buildCab(train: THREE.Group) {
    const cab = new THREE.Group()
    const white = new THREE.MeshStandardMaterial({ color: '#eef0f2', roughness: 0.55 })
    const grey = new THREE.MeshStandardMaterial({ color: '#c9cdd2', roughness: 0.7 })
    const black = new THREE.MeshStandardMaterial({ color: '#16191d', roughness: 0.5 })
    const frame = new THREE.MeshStandardMaterial({ color: '#2a2e33', roughness: 0.6 })
    const floorM = new THREE.MeshStandardMaterial({ color: '#7d746a', roughness: 0.9 })
    const B = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = cab) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
      b.position.set(x, y, z)
      parent.add(b)
      return b
    }

    // ---- shell of the cab (we're inside the car body, which is invisible from within) ----
    // The windscreen follows the nose profile of carShape('front'): a quadratic from the roof
    // (z 1.7, y TOP) down to the tip of the nose (z 0.15, y 2.0), in train-group space.
    const noseAt = (t: number) => {
      const a = (1 - t) * (1 - t)
      const b = 2 * t * (1 - t)
      const c = t * t
      return { z: a * 1.7 + b * 0.5 + c * 0.15, y: a * TOP + b * 3.75 + c * 2.0 }
    }
    /** z of the windscreen at height y (only valid between the nose tip and the roof) */
    const noseZ = (y: number) => {
      let lo = 0
      let hi = 1
      for (let i = 0; i < 30; i++) {
        const m = (lo + hi) / 2
        if (noseAt(m).y > y) lo = m
        else hi = m
      }
      return noseAt((lo + hi) / 2).z
    }
    const FLOOR = 1.12
    const CEIL = 3.8
    const HW = 1.3 // half-width of the cab inside
    const REAR = 3.75
    const T0 = 0.3 // glass top (just under the ceiling)
    const T1 = 0.95 // glass bottom (on the desk hood)

    const panelM = new THREE.MeshStandardMaterial({ color: '#e9ebee', roughness: 0.6, side: THREE.DoubleSide })
    const glassM = new THREE.MeshStandardMaterial({ color: '#a9cfe0', transparent: true, opacity: 0.07, roughness: 0.05, metalness: 0.4, depthWrite: false, side: THREE.DoubleSide })
    const metal = new THREE.MeshStandardMaterial({ color: '#b0b5bb', metalness: 0.75, roughness: 0.3 })
    const seal = new THREE.MeshStandardMaterial({ color: '#202327', roughness: 0.8 })

    // floor: grey chequer plate with a dark kick strip along the walls
    const floorTex = canvasTex(128, 128, (c) => {
      c.fillStyle = '#6f6a64'
      c.fillRect(0, 0, 128, 128)
      c.fillStyle = '#857f78'
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          c.save()
          c.translate(16 + i * 32, 16 + j * 32)
          c.rotate((i + j) % 2 ? Math.PI / 4 : -Math.PI / 4)
          c.fillRect(-11, -2.5, 22, 5)
          c.restore()
        }
    })
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping
    floorTex.repeat.set(5, 7)
    floorM.map = floorTex
    floorM.color.set('#ffffff')
    B(2 * HW, 0.05, REAR - 0.18, floorM, 0, FLOOR, (REAR + 0.18) / 2)
    for (const sx of [-1, 1]) B(0.02, 0.12, REAR - 0.2, seal, sx * (HW - 0.01), FLOOR + 0.08, (REAR + 0.2) / 2)

    // side walls: one panel each, cut around the nose, with a fixed window and the cab door's drop light
    const WIN_LO = 2.1
    const WIN_HI = 3.4
    const B_POST = 2.45 // post between the fixed window and the door
    const DOOR0 = 2.52
    const DOOR1 = 3.58
    const frontWin: [number, number][] = [[B_POST - 0.06, WIN_LO], [B_POST - 0.06, WIN_HI]]
    for (let k = 0; k <= 8; k++) {
      const y = WIN_HI - (k / 8) * (WIN_HI - WIN_LO)
      frontWin.push([noseZ(y) + 0.2, y])
    }
    const doorWin: [number, number][] = [[DOOR0 + 0.12, 2.2], [DOOR1 - 0.12, 2.2], [DOOR1 - 0.12, 3.3], [DOOR0 + 0.12, 3.3]]
    const toPath = <P extends THREE.Path>(p: P, pts: [number, number][]) => {
      p.moveTo(pts[0][0], pts[0][1])
      for (const [z, y] of pts.slice(1)) p.lineTo(z, y)
      p.closePath()
      return p
    }
    const outline: [number, number][] = [[REAR, FLOOR], [noseZ(2.17), FLOOR]]
    for (let k = 0; k <= 16; k++) {
      const n = noseAt(T1 - (k / 16) * (T1 - T0 + 0.05))
      outline.push([n.z, n.y])
    }
    outline.push([noseAt(T0 - 0.05).z, CEIL], [REAR, CEIL])
    const wallShape = toPath(new THREE.Shape(), outline)
    wallShape.holes.push(toPath(new THREE.Path(), frontWin), toPath(new THREE.Path(), doorWin))
    const wallGeo = new THREE.ShapeGeometry(wallShape, 8)
    const sideGlassGeo = new THREE.ShapeGeometry([toPath(new THREE.Shape(), frontWin), toPath(new THREE.Shape(), doorWin)])
    for (const sx of [-1, 1]) {
      // shapes are drawn in (z, y): turning them a quarter round about y lays them along the train
      const wall = new THREE.Mesh(wallGeo, panelM)
      wall.rotation.y = -Math.PI / 2
      wall.position.x = sx * HW
      cab.add(wall)
      const sg = new THREE.Mesh(sideGlassGeo, glassM)
      sg.rotation.y = -Math.PI / 2
      sg.position.x = sx * (HW + 0.02)
      cab.add(sg)
      // rubber seals round the windows
      for (const pts of [frontWin, doorWin]) {
        const ring = pts.map(([z, y]) => new THREE.Vector3(sx * (HW - 0.015), y, z))
        const curve = new THREE.CatmullRomCurve3(ring, true, 'catmullrom', 0.02)
        cab.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.018, 6, true), seal))
      }
      // window ledge, B-post and the outline of the hinged cab door
      B(0.1, 0.03, B_POST - noseZ(WIN_LO) - 0.15, white, sx * (HW - 0.05), WIN_LO - 0.02, (B_POST + noseZ(WIN_LO) + 0.15) / 2)
      B(0.05, CEIL - FLOOR, 0.1, frame, sx * (HW - 0.025), (CEIL + FLOOR) / 2, B_POST)
      B(0.03, 2.4, 0.02, seal, sx * (HW - 0.02), FLOOR + 1.2, DOOR0)
      B(0.03, 2.4, 0.02, seal, sx * (HW - 0.02), FLOOR + 1.2, DOOR1)
      B(0.03, 0.02, DOOR1 - DOOR0, seal, sx * (HW - 0.02), FLOOR + 2.4, (DOOR0 + DOOR1) / 2)
      // door handle and a vertical grab rail on the B-post
      B(0.05, 0.05, 0.2, metal, sx * (HW - 0.06), 2.0, DOOR1 - 0.16)
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.0, 10), metal)
      rail.position.set(sx * (HW - 0.09), 2.7, B_POST + 0.1)
      cab.add(rail)
      for (const ry of [2.2, 3.2]) B(0.08, 0.025, 0.025, metal, sx * (HW - 0.05), ry, B_POST + 0.1)
    }

    // windscreen: one curved sheet following the nose, between two A-pillars
    {
      const N = 14
      const P: number[] = []
      const idx: number[] = []
      for (let k = 0; k <= N; k++) {
        const n = noseAt(T0 + (k / N) * (T1 - T0))
        P.push(-HW, n.y, n.z + 0.03, HW, n.y, n.z + 0.03)
        if (k < N) idx.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2)
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
      g.setIndex(idx)
      g.computeVertexNormals()
      cab.add(new THREE.Mesh(g, glassM))
      for (const sx of [-1, 1]) {
        const pts: THREE.Vector3[] = []
        for (let k = 0; k <= 10; k++) {
          const n = noseAt(T0 - 0.04 + (k / 10) * (T1 - T0 + 0.06))
          pts.push(new THREE.Vector3(sx * (HW - 0.06), n.y, n.z + 0.06))
        }
        cab.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.065, 8), frame))
      }
    }
    // header over the glass, with the roller sun-blind half pulled down
    const top0 = noseAt(T0)
    B(2 * HW, 0.14, 0.32, frame, 0, CEIL - 0.07, top0.z + 0.12)
    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2 * HW - 0.3, 14), grey)
    roller.rotation.z = Math.PI / 2
    roller.position.set(0, top0.y - 0.06, top0.z + 0.14)
    cab.add(roller)
    {
      const blindM = new THREE.MeshStandardMaterial({ color: '#2b2418', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })
      const P: number[] = []
      const idx: number[] = []
      const N = 4
      for (let k = 0; k <= N; k++) {
        const n = noseAt(T0 + (k / N) * 0.1)
        P.push(-HW + 0.2, n.y - 0.05, n.z + 0.08, -0.15, n.y - 0.05, n.z + 0.08)
        if (k < N) idx.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2)
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
      g.setIndex(idx)
      cab.add(new THREE.Mesh(g, blindM))
      const pull = noseAt(T0 + 0.1)
      B(1.05, 0.025, 0.03, metal, -0.7, pull.y - 0.06, pull.z + 0.1)
    }
    // sill between the bottom of the glass and the instrument hood, and the nose wall under it
    const sill = noseAt(T1)
    B(2 * HW, 0.04, 0.6 - sill.z, black, 0, sill.y + 0.02, (0.6 + sill.z) / 2)
    B(2 * HW, sill.y - FLOOR, 0.05, panelM, 0, (sill.y + FLOOR) / 2, sill.z + 0.02)

    // wiper, parked along the bottom of the glass (outside), sweeping up now and then
    const wBase = new THREE.Group()
    wBase.position.set(-1.05, sill.y + 0.1, sill.z - 0.02)
    wBase.rotation.x = 0.3 // lie in the glass
    cab.add(wBase)
    const wiper = new THREE.Group()
    wiper.rotation.z = 0.06
    wBase.add(wiper)
    B(0.95, 0.022, 0.025, black, 0.475, 0, 0, wiper)
    B(0.85, 0.01, 0.04, seal, 0.52, 0.02, 0, wiper)
    this.wiper = wiper

    // ceiling: panels, two light strips and an air grille
    B(2 * HW, 0.04, REAR - top0.z - 0.2, grey, 0, CEIL, (REAR + top0.z + 0.2) / 2)
    const lightM = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff6e6', emissiveIntensity: 1.2 })
    for (const sx of [-0.6, 0.6]) B(0.22, 0.02, 1.5, lightM, sx, CEIL - 0.03, 2.6)
    const grille = canvasTex(64, 128, (c) => {
      c.fillStyle = '#c4c8cd'
      c.fillRect(0, 0, 64, 128)
      c.fillStyle = '#5b6168'
      for (let y = 6; y < 128; y += 10) c.fillRect(6, y, 52, 4)
    })
    B(0.4, 0.02, 0.9, new THREE.MeshStandardMaterial({ map: grille, roughness: 0.6 }), 0, CEIL - 0.03, 2.6)
    // overhead switch panel above the driver: headlights, wipers, cab light, demister
    const ovh = new THREE.Group()
    ovh.position.set(-0.35, CEIL - 0.08, top0.z + 0.45)
    ovh.rotation.x = -0.35
    cab.add(ovh)
    B(1.0, 0.08, 0.3, frame, 0, 0, 0, ovh)
    const ovhTex = canvasTex(256, 64, (c) => {
      c.fillStyle = '#2a2e33'
      c.fillRect(0, 0, 256, 64)
      c.fillStyle = '#cfd3d8'
      c.font = '600 11px system-ui, sans-serif'
      c.textAlign = 'center'
      ;['HEAD', 'TAIL', 'WIPER', 'WASH', 'CAB LT', 'DEMIST'].forEach((s, i) => c.fillText(s, 22 + i * 42, 56))
    })
    const ovhFace = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.25), new THREE.MeshBasicMaterial({ map: ovhTex }))
    ovhFace.rotation.x = Math.PI / 2
    ovhFace.position.y = -0.041
    ovh.add(ovhFace)
    for (let i = 0; i < 6; i++) {
      const sw = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.06, 8), metal)
      sw.position.set(-0.4 + i * 0.16, -0.07, -0.02)
      sw.rotation.x = i % 3 === 2 ? -0.4 : 0.4
      ovh.add(sw)
    }

    // ---- rear bulkhead: door through to the saloon, electrical cabinet, extinguisher, route map ----
    const DOOR_W = 0.8
    const sideW = HW - DOOR_W / 2
    for (const sx of [-1, 1]) B(sideW, CEIL - FLOOR, 0.08, white, sx * (DOOR_W / 2 + sideW / 2), (CEIL + FLOOR) / 2, REAR)
    B(DOOR_W, CEIL - FLOOR - 2.1, 0.08, white, 0, (CEIL + FLOOR + 2.1) / 2, REAR)
    B(DOOR_W - 0.04, 2.06, 0.05, new THREE.MeshStandardMaterial({ color: '#d7dadd', roughness: 0.5 }), 0, FLOOR + 1.04, REAR - 0.01)
    for (const sx of [-1, 1]) B(0.04, 2.1, 0.1, frame, sx * (DOOR_W / 2), FLOOR + 1.05, REAR - 0.02)
    B(DOOR_W + 0.04, 0.04, 0.1, frame, 0, FLOOR + 2.1, REAR - 0.02)
    // door window looking into the lit saloon
    B(0.36, 0.5, 0.01, new THREE.MeshBasicMaterial({ color: '#dfe6ea' }), 0, 2.85, REAR - 0.04)
    B(0.4, 0.54, 0.008, seal, 0, 2.85, REAR - 0.035)
    B(0.03, 0.18, 0.05, metal, 0.3, 2.1, REAR - 0.07)
    // electrical cabinet in the rear right corner
    const cabW = 0.62
    const cx0 = HW - cabW / 2 - 0.02
    B(cabW, 2.0, 0.24, grey, cx0, FLOOR + 1.0, REAR - 0.16) // shallow, to clear the co-driver's seat
    const panelTex = canvasTex(128, 256, (c) => {
      c.fillStyle = '#c9cdd2'
      c.fillRect(0, 0, 128, 256)
      c.strokeStyle = '#8d939a'
      c.lineWidth = 2
      c.strokeRect(6, 6, 116, 244)
      c.fillStyle = '#6b7178'
      for (let y = 190; y < 240; y += 8) c.fillRect(20, y, 88, 3)
      c.fillStyle = '#ffd54f'
      c.fillRect(30, 26, 68, 26)
      c.fillStyle = '#111'
      c.font = '800 13px system-ui, sans-serif'
      c.textAlign = 'center'
      c.fillText('⚡ 750 V DC', 64, 44)
      c.fillStyle = '#fff'
      c.fillRect(30, 70, 68, 20)
      c.fillStyle = '#333'
      c.font = '600 10px system-ui, sans-serif'
      c.fillText('MCB PANEL', 64, 84)
      c.fillStyle = '#444'
      c.beginPath()
      c.arc(108, 128, 5, 0, Math.PI * 2)
      c.fill()
    })
    const pf = new THREE.Mesh(new THREE.PlaneGeometry(cabW - 0.02, 1.96), new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.6 }))
    pf.rotation.y = Math.PI
    pf.position.set(cx0, FLOOR + 1.0, REAR - 0.285)
    cab.add(pf)
    // fire extinguisher on its bracket, rear left
    const ext = new THREE.Group()
    ext.position.set(-HW + 0.22, FLOOR + 0.3, REAR - 0.15)
    cab.add(ext)
    const red = new THREE.MeshStandardMaterial({ color: '#c62828', roughness: 0.35 })
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.5, 16), red)
    bottle.position.y = 0.25
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), red)
    dome.position.y = 0.5
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.08, 8), black)
    valve.position.y = 0.6
    ext.add(bottle, dome, valve)
    B(0.18, 0.04, 0.04, black, 0, 0.62, 0.02, ext)
    B(0.2, 0.05, 0.03, frame, 0, 0.3, 0.09, ext)
    // route map of this line on the bulkhead, left of the door
    const mapTex = canvasTex(512, 160, (c) => {
      c.fillStyle = '#ffffff'
      c.fillRect(0, 0, 512, 160)
      c.fillStyle = LINE.accent
      c.fillRect(0, 0, 512, 24)
      c.fillStyle = LINE.ink
      c.font = '700 15px system-ui, sans-serif'
      c.fillText(`${LINE.name} · route`, 10, 17)
      const n = STATIONS.length
      const xs = (i: number) => 24 + (i / Math.max(1, n - 1)) * 464
      c.strokeStyle = LINE.accent
      c.lineWidth = 6
      c.beginPath()
      c.moveTo(xs(0), 110)
      c.lineTo(xs(n - 1), 110)
      c.stroke()
      c.font = '600 11px system-ui, sans-serif'
      STATIONS.forEach((s, i) => {
        c.fillStyle = '#ffffff'
        c.strokeStyle = LINE.accent
        c.lineWidth = 3
        c.beginPath()
        c.arc(xs(i), 110, 6, 0, Math.PI * 2)
        c.fill()
        c.stroke()
        c.save()
        c.translate(xs(i) + 3, 98)
        c.rotate(-Math.PI / 3.2)
        c.fillStyle = '#222'
        c.fillText(s.name.length > 16 ? s.name.slice(0, 15) + '…' : s.name, 0, 0)
        c.restore()
      })
    })
    const map = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.26), new THREE.MeshBasicMaterial({ map: mapTex, toneMapped: false }))
    map.rotation.y = Math.PI
    map.position.set(-(DOOR_W / 2 + sideW / 2), 2.95, REAR - 0.045)
    cab.add(map)
    B(0.86, 0.3, 0.01, frame, -(DOOR_W / 2 + sideW / 2), 2.95, REAR - 0.04)

    // ---- the desk, after the real cab: a full-width white console in two tiers ----
    // upper tier: near-upright instrument panel of screens and gauges under a thick white hood;
    // lower tier: sloping black control panels (master controller on the left, button grids);
    // underneath: white cupboards with a knee recess for the driver.
    const panelBlack = new THREE.MeshStandardMaterial({ color: '#15181c', roughness: 0.55 })
    const DESK_W = 2 * HW - 0.04
    const DESK_FRONT = 1.42 // the edge nearest the driver
    /** The two seats: the driver on the left, the co-driver's seat on the right */
    const SEATS = [
      { x: EYE.x, knee: 0.86 },
      { x: 0.75, knee: 0.66 },
    ]
    const KNEE_H = 0.66
    const KNEE_D = 0.46
    const BODY_TOP = 1.865
    // body with a knee recess cut out under each seat
    const bodyD = DESK_FRONT - 0.2
    const bodyZ = (DESK_FRONT + 0.2) / 2
    const bodyY = (BODY_TOP + FLOOR) / 2
    const blue = new THREE.MeshStandardMaterial({ color: '#2f6fb3', roughness: 0.6 })
    const seamZ = DESK_FRONT + 0.003
    let from = -HW + 0.02
    const solid = (x0: number, x1: number) => {
      if (x1 - x0 < 0.01) return
      B(x1 - x0, BODY_TOP - FLOOR, bodyD, white, (x0 + x1) / 2, bodyY, bodyZ)
      if (x1 - x0 < 0.3) return
      // cupboard door: a seam across the face and a small handle
      B(x1 - x0 - 0.08, 0.008, 0.004, seal, (x0 + x1) / 2, FLOOR + 0.5, seamZ)
      B(0.1, 0.018, 0.02, grey, (x0 + x1) / 2, FLOOR + 0.42, DESK_FRONT + 0.01)
    }
    for (const { x, knee } of SEATS) {
      const kL = x - knee / 2
      const kR = x + knee / 2
      solid(from, kL)
      from = kR
      B(knee, BODY_TOP - FLOOR - KNEE_H, bodyD, white, x, (BODY_TOP + FLOOR + KNEE_H) / 2, bodyZ)
      B(knee, KNEE_H, bodyD - KNEE_D, white, x, FLOOR + KNEE_H / 2, (0.2 + DESK_FRONT - KNEE_D) / 2)
      // blue panel at the back of the recess, as in the photo
      B(knee - 0.06, KNEE_H - 0.08, 0.01, blue, x, FLOOR + KNEE_H / 2, DESK_FRONT - KNEE_D + 0.01)
      B(knee - 0.1, 0.008, 0.004, seal, x, FLOOR + KNEE_H + 0.06, seamZ)
    }
    solid(from, HW - 0.02)
    // rounded front edge where the panels meet the cupboards
    const edge = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, DESK_W, 16), white)
    edge.rotation.z = Math.PI / 2
    edge.position.set(0, BODY_TOP - 0.01, DESK_FRONT - 0.01)
    cab.add(edge)

    // a button with a coloured lit cap, standing out of a panel (panels are drawn with +y as their face)
    const lit = new Map<string, THREE.MeshStandardMaterial>()
    const btn = (parent: THREE.Object3D, x: number, z: number, color: string, r = 0.017, square = false) => {
      let m = lit.get(color)
      if (!m) lit.set(color, (m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.3, roughness: 0.4 })))
      const g = square ? new THREE.BoxGeometry(r * 2, 0.02, r * 2) : new THREE.CylinderGeometry(r, r, 0.02, 14)
      const b = new THREE.Mesh(g, m)
      b.position.set(x, 0.022, z)
      parent.add(b)
      return b
    }
    /** a black inset panel on a tier, raised a little above the white */
    const inset = (parent: THREE.Object3D, x: number, z: number, w: number, d: number) => B(w, 0.012, d, panelBlack, x, 0.012, z, parent)
    /** a screen in a black bezel lying in a tier's face */
    const screen = (parent: THREE.Object3D, w: number, h: number, x: number, z: number, map: THREE.Texture) => {
      B(w + 0.04, 0.02, h + 0.04, black, x, 0.012, z, parent)
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, toneMapped: false }))
      pl.rotation.x = -Math.PI / 2
      pl.position.set(x, 0.024, z)
      parent.add(pl)
    }
    /** simple screen pages for the auxiliary displays */
    const pageTex = (title: string, accent: string, rows: string[]) =>
      canvasTex(256, 180, (c) => {
        c.fillStyle = '#0e1a26'
        c.fillRect(0, 0, 256, 180)
        c.fillStyle = accent
        c.fillRect(0, 0, 256, 28)
        c.fillStyle = '#0b0e12'
        c.font = '800 15px system-ui, sans-serif'
        c.fillText(title, 10, 19)
        c.font = '600 13px ui-monospace, Menlo, monospace'
        rows.forEach((r, i) => {
          c.fillStyle = i % 2 ? '#13283a' : '#102231'
          c.fillRect(6, 36 + i * 24, 244, 20)
          c.fillStyle = r.includes('FAULT') ? '#ffb74d' : '#cfe8ff'
          c.fillText(r, 12, 51 + i * 24)
        })
      })

    // lower tier: sloping up towards the windscreen
    const lo = new THREE.Group()
    lo.position.set(0, 1.93, 1.2)
    lo.rotation.x = 0.3
    cab.add(lo)
    B(DESK_W, 0.04, 0.46, white, 0, -0.01, 0, lo)
    // panel A (left): master controller, door buttons
    inset(lo, -0.82, 0, 0.66, 0.38)
    // panel B: grid of square push buttons, yellow / white / red / green
    inset(lo, -0.2, 0, 0.42, 0.34)
    const grid = ['#fbc02d', '#f5f5f5', '#fbc02d', '#e53935', '#43a047', '#f5f5f5', '#fbc02d', '#43a047', '#f5f5f5', '#e53935', '#fbc02d', '#f5f5f5']
    grid.forEach((c, i) => btn(lo, -0.33 + (i % 4) * 0.085, -0.1 + Math.floor(i / 4) * 0.1, c, 0.02, true))
    // panel C: narrow column of round buttons
    inset(lo, 0.17, 0, 0.18, 0.34)
    ;['#f5f5f5', '#fbc02d', '#e53935'].forEach((c, i) => btn(lo, 0.17, -0.1 + i * 0.1, c))
    // panel D: wide panel with toggles, a key switch and the emergency brake mushroom
    inset(lo, 0.62, 0, 0.6, 0.38)
    for (let i = 0; i < 4; i++) {
      const tg = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.009, 0.05, 8), metal)
      tg.position.set(0.42 + i * 0.08, 0.04, -0.11)
      tg.rotation.x = -0.4
      lo.add(tg)
    }
    btn(lo, 0.42, 0.06, '#43a047')
    btn(lo, 0.5, 0.06, '#f5f5f5')
    const keySw = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 16), metal)
    keySw.position.set(0.62, 0.025, 0.06)
    lo.add(keySw)
    B(0.008, 0.012, 0.035, black, 0.62, 0.04, 0.06, lo)
    const eb = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.05, 20), new THREE.MeshStandardMaterial({ color: '#d32f2f', emissive: '#7a0000', emissiveIntensity: 0.4 }))
    eb.position.set(0.82, 0.04, 0.04)
    lo.add(eb)
    B(0.12, 0.02, 0.12, new THREE.MeshStandardMaterial({ color: '#fbc02d' }), 0.82, 0.018, 0.04, lo)
    // panel E (right): yellow and green buttons
    inset(lo, 1.1, 0, 0.26, 0.34)
    ;['#fbc02d', '#43a047', '#fbc02d', '#f5f5f5'].forEach((c, i) => btn(lo, 1.05 + (i % 2) * 0.1, -0.06 + Math.floor(i / 2) * 0.12, c, 0.022))
    // door buttons on panel A, either side of the controller
    btn(lo, -1.06, 0.1, '#43a047', 0.022)
    btn(lo, -1.06, -0.02, '#fbc02d', 0.022)
    btn(lo, -0.58, 0.1, '#43a047', 0.022)
    btn(lo, -0.58, -0.02, '#fbc02d', 0.022)
    // master controller: grey lever with a T-handle in a slotted gate
    B(0.1, 0.01, 0.3, new THREE.MeshStandardMaterial({ color: '#2b2f35' }), -0.82, 0.02, 0, lo)
    B(0.016, 0.012, 0.26, black, -0.82, 0.026, 0, lo)
    const pivot = new THREE.Group()
    pivot.position.set(-0.82, 0.03, 0)
    lo.add(pivot)
    B(0.03, 0.2, 0.03, metal, 0, 0.1, 0, pivot)
    const tBar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 12), new THREE.MeshStandardMaterial({ color: '#8a9097', roughness: 0.4 }))
    tBar.rotation.z = Math.PI / 2
    tBar.position.y = 0.21
    pivot.add(tBar)
    this.lever = pivot
    // the PA mic sits on panel A too (see the gooseneck by the left console)

    // upper tier: the instrument panel, leaning back under the hood
    const up = new THREE.Group()
    up.position.set(0, 2.09, 0.89)
    up.rotation.x = 0.886
    cab.add(up)
    B(DESK_W, 0.04, 0.3, white, 0, -0.01, 0, up)
    // in-cab driver display (speed, next stop, lever, doors), in the middle
    this.dmiCanvas = document.createElement('canvas')
    this.dmiCanvas.width = 512
    this.dmiCanvas.height = 256
    this.dmiTex = new THREE.CanvasTexture(this.dmiCanvas)
    this.dmiTex.colorSpace = THREE.SRGBColorSpace
    inset(up, -0.02, 0, 1.14, 0.26)
    screen(up, 0.17, 0.12, -0.48, 0, pageTex('TRAIN', '#4fc3f7', ['DOORS   OK', 'BRAKES  OK', 'HVAC    OK', 'PIS     OK', 'LIGHTS  OK']))
    screen(up, 0.2, 0.14, -0.24, 0, pageTex('ATC', '#81c784', ['MODE   ATO/CM', 'TRACK  CBTC', 'RADIO  OK', 'TWC    OK', 'NO FAULT']))
    screen(up, 0.32, 0.16, 0.1, 0, this.dmiTex)
    // pair of round air-pressure gauges (main reservoir / brake cylinder), one above the other
    const gaugeTex = canvasTex(128, 128, (c) => {
      c.fillStyle = '#f4f4f2'
      c.beginPath()
      c.arc(64, 64, 60, 0, Math.PI * 2)
      c.fill()
      c.lineWidth = 6
      c.strokeStyle = '#2a2e33'
      c.stroke()
      c.strokeStyle = '#d32f2f'
      c.lineWidth = 8
      c.beginPath()
      c.arc(64, 64, 46, Math.PI * 1.75, Math.PI * 2.1)
      c.stroke()
      c.strokeStyle = '#222'
      c.lineWidth = 2
      for (let k = 0; k <= 10; k++) {
        const a = Math.PI * 0.75 + (k / 10) * Math.PI * 1.5
        c.beginPath()
        c.moveTo(64 + Math.cos(a) * 40, 64 + Math.sin(a) * 40)
        c.lineTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50)
        c.stroke()
      }
    })
    this.gaugeNeedles = []
    for (const z of [-0.06, 0.06]) {
      const x = 0.4
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 28), metal)
      ring.position.set(x, 0.02, z)
      up.add(ring)
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.048, 32), new THREE.MeshBasicMaterial({ map: gaugeTex }))
      face.rotation.x = -Math.PI / 2
      face.position.set(x, 0.031, z)
      up.add(face)
      const needle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.003, 0.04).translate(0, 0, -0.017), new THREE.MeshBasicMaterial({ color: '#111' }))
      needle.position.set(x, 0.034, z)
      up.add(needle)
      this.gaugeNeedles.push(needle)
    }
    // button grid right of the gauges
    inset(up, 0.66, 0, 0.3, 0.24)
    ;['#f5f5f5', '#f5f5f5', '#fbc02d', '#f5f5f5', '#43a047', '#f5f5f5', '#e53935', '#f5f5f5', '#f5f5f5'].forEach((c, i) =>
      btn(up, 0.57 + (i % 3) * 0.09, -0.07 + Math.floor(i / 3) * 0.07, c, 0.016),
    )
    // big black panel on the far right with the CCTV / passenger-info screen
    inset(up, 1.06, 0, 0.42, 0.26)
    screen(up, 0.24, 0.15, 1.08, -0.01, pageTex('PIS / PA', '#ff80ab', ['NEXT  AUTO', 'ANNOUNCE  ON', 'LANG  KN/EN', 'DISPLAY  OK', 'CCTV  4 CAM']))
    btn(up, 0.9, 0.08, '#e53935', 0.014)
    btn(up, 0.9, -0.08, '#fbc02d', 0.014)

    // thick white hood along the base of the windscreen, with a rounded lip over the panel
    B(DESK_W, 0.1, 0.62, white, 0, 2.27, 0.5)
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, DESK_W, 18), white)
    lip.rotation.z = Math.PI / 2
    lip.position.set(0, 2.26, 0.81)
    cab.add(lip)
    // the white side cheeks that close the desk against the walls
    for (const sx of [-1, 1]) B(0.04, 0.45, 0.62, white, sx * (HW - 0.04), 2.05, 1.1)

    // ---- two seats: swivel pedestal, cushion, raked back, headrest and armrests ----
    const seatM = new THREE.MeshStandardMaterial({ color: '#2f3640', roughness: 0.85 })
    const seatZ = EYE.z + 0.42
    for (const { x, knee } of SEATS) {
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.6, 14), metal)
      ped.position.set(x, FLOOR + 0.3, seatZ)
      cab.add(ped)
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.04, 20), frame)
      foot.position.set(x, FLOOR + 0.04, seatZ)
      cab.add(foot)
      B(0.56, 0.13, 0.52, seatM, x, FLOOR + 0.66, seatZ - 0.02)
      B(0.58, 0.04, 0.54, frame, x, FLOOR + 0.58, seatZ - 0.02)
      const back = new THREE.Group()
      back.position.set(x, FLOOR + 0.72, seatZ + 0.25)
      back.rotation.x = 0.16 // raked back
      cab.add(back)
      B(0.54, 0.72, 0.12, seatM, 0, 0.38, 0, back)
      B(0.34, 0.2, 0.1, seatM, 0, 0.88, 0.02, back) // headrest
      for (const hx of [-0.1, 0.1]) B(0.02, 0.1, 0.02, metal, hx, 0.76, 0.02, back)
      for (const sx of [-1, 1]) {
        B(0.06, 0.05, 0.42, seatM, x + sx * 0.31, FLOOR + 0.92, seatZ - 0.05)
        B(0.03, 0.2, 0.03, frame, x + sx * 0.31, FLOOR + 0.8, seatZ + 0.12)
      }
      // footrest on the pedestal, for the feet of whoever sits up on this high seat
      const arm = B(0.04, 0.03, 0.36, frame, x, FLOOR + 0.3, seatZ - 0.19)
      arm.castShadow = false
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.4, 10), metal)
      bar.rotation.z = Math.PI / 2
      bar.position.set(x, FLOOR + 0.31, seatZ - 0.38)
      cab.add(bar)
      // footrest bar in each knee recess
      const fr = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, knee - 0.06, 8), metal)
      fr.rotation.z = Math.PI / 2
      fr.position.set(x, FLOOR + 0.2, 1.06)
      cab.add(fr)
    }
    // dead-man foot pedal: only at the driver's seat
    const pedal = B(0.32, 0.04, 0.26, black, EYE.x, FLOOR + 0.1, 1.2)
    pedal.rotation.x = -0.35

    // ---- side consoles under the windows ----
    // left: train radio with handset, and the PA microphone on a gooseneck
    B(0.3, 0.86, 0.95, white, -HW + 0.16, FLOOR + 0.43, 1.85)
    B(0.32, 0.03, 0.97, black, -HW + 0.16, FLOOR + 0.875, 1.85)
    const radio = new THREE.Group()
    radio.position.set(-HW + 0.17, FLOOR + 0.95, 1.7)
    radio.rotation.y = Math.PI / 2 - 0.5 // angled towards the driver
    cab.add(radio)
    B(0.3, 0.12, 0.16, black, 0, 0, 0, radio)
    const radioTex = canvasTex(128, 48, (c) => {
      c.fillStyle = '#0c2a1a'
      c.fillRect(0, 0, 128, 48)
      c.fillStyle = '#7dfc9c'
      c.font = '700 14px ui-monospace, Menlo, monospace'
      c.fillText('CH 1  OCC', 8, 20)
      c.font = '600 11px ui-monospace, Menlo, monospace'
      c.fillText('TRAIN RADIO  ▮▮▮▯', 8, 38)
    })
    const rs = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.06), new THREE.MeshBasicMaterial({ map: radioTex, toneMapped: false }))
    rs.position.set(-0.05, 0.01, 0.081)
    radio.add(rs)
    for (let i = 0; i < 3; i++) B(0.025, 0.025, 0.01, frame, 0.07 + (i % 2) * 0.04, 0.03 - Math.floor(i / 2) * 0.04, 0.083, radio)
    const handset = B(0.06, 0.05, 0.24, black, -HW + 0.12, FLOOR + 0.92, 2.12)
    handset.rotation.y = 0.15
    {
      // coiled cord from the handset back to the radio
      const pts: THREE.Vector3[] = []
      for (let k = 0; k <= 120; k++) {
        const s = k / 120
        const a = s * Math.PI * 2 * 14
        pts.push(new THREE.Vector3(-HW + 0.07 + Math.cos(a) * 0.012, FLOOR + 0.9 + Math.sin(a) * 0.012 + Math.sin(s * Math.PI) * -0.04, 2.0 - s * 0.22))
      }
      cab.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 240, 0.004, 4), black))
    }
    {
      const neck = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.0, 2.02, 1.32),
        new THREE.Vector3(-0.98, 2.2, 1.38),
        new THREE.Vector3(-0.9, 2.32, 1.55),
      ])
      cab.add(new THREE.Mesh(new THREE.TubeGeometry(neck, 20, 0.008, 6), black))
      const mic = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.012, 0.06, 10), black)
      mic.position.set(-0.89, 2.33, 1.58)
      mic.rotation.x = Math.PI / 2 - 0.4
      cab.add(mic)
    }
    // right: the assistant's console with the working timetable on a clipboard
    B(0.3, 0.86, 0.95, white, HW - 0.16, FLOOR + 0.43, 1.85)
    B(0.32, 0.03, 0.97, black, HW - 0.16, FLOOR + 0.875, 1.85)
    const ttTex = canvasTex(128, 176, (c) => {
      c.fillStyle = '#fbfaf5'
      c.fillRect(0, 0, 128, 176)
      c.fillStyle = '#222'
      c.font = '800 10px system-ui, sans-serif'
      c.fillText('WORKING TIMETABLE', 8, 16)
      c.font = '500 8px ui-monospace, Menlo, monospace'
      STATIONS.slice(0, 14).forEach((s, i) => {
        const mm = String((i * 2 + 3) % 60).padStart(2, '0')
        c.fillText(`${s.name.slice(0, 15).padEnd(15)} 07:${mm}`, 8, 32 + i * 10)
      })
    })
    const clip = new THREE.Group()
    clip.position.set(HW - 0.17, FLOOR + 0.9, 1.85)
    clip.rotation.set(-Math.PI / 2, 0, Math.PI / 2 + 0.3)
    cab.add(clip)
    B(0.24, 0.32, 0.008, new THREE.MeshStandardMaterial({ color: '#8d6e4f' }), 0, 0, 0, clip)
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.29), new THREE.MeshStandardMaterial({ map: ttTex }))
    paper.position.z = 0.006
    clip.add(paper)
    B(0.08, 0.025, 0.02, metal, 0, 0.15, 0.012, clip)

    // CCTV monitor for the platform cameras, up in the left corner over the windscreen
    const cctvTex = canvasTex(192, 128, (c) => {
      c.fillStyle = '#0b0d10'
      c.fillRect(0, 0, 192, 128)
      for (let q = 0; q < 4; q++) {
        const x = (q % 2) * 96 + 3
        const y = Math.floor(q / 2) * 64 + 3
        const g = c.createLinearGradient(x, y, x, y + 58)
        g.addColorStop(0, '#5b6670')
        g.addColorStop(1, '#2c3238')
        c.fillStyle = g
        c.fillRect(x, y, 90, 58)
        c.fillStyle = '#a9b3bc'
        c.fillRect(x + 6, y + 40, 78, 4) // platform edge
        c.fillStyle = '#fff'
        c.font = '600 9px ui-monospace, Menlo, monospace'
        c.fillText(`CAM ${q + 1}`, x + 4, y + 11)
      }
    })
    const cctv = new THREE.Group()
    cctv.position.set(-HW + 0.32, CEIL - 0.22, top0.z + 0.5)
    cctv.rotation.set(-0.25, 0.35, 0)
    cab.add(cctv)
    B(0.36, 0.25, 0.05, black, 0, 0, 0, cctv)
    const cs = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.21), new THREE.MeshBasicMaterial({ map: cctvTex, toneMapped: false }))
    cs.position.z = 0.026
    cctv.add(cs)
    B(0.04, 0.12, 0.04, frame, 0, 0.17, -0.02, cctv)

    // a little pink heart decoration, like the one on the real cab dashboard
    const heart = new THREE.Shape()
    heart.moveTo(0, -0.06)
    heart.bezierCurveTo(-0.11, 0.02, -0.06, 0.1, 0, 0.05)
    heart.bezierCurveTo(0.06, 0.1, 0.11, 0.02, 0, -0.06)
    const hm = new THREE.Mesh(new THREE.ExtrudeGeometry(heart, { depth: 0.04, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 3 }), new THREE.MeshStandardMaterial({ color: '#ff6fae', roughness: 0.4 }))
    hm.position.set(-1.0, 2.4, 0.66)
    hm.scale.setScalar(1.3)
    cab.add(hm)

    // cab light
    const lamp = new THREE.PointLight('#fff4e0', 1.2, 4, 2)
    lamp.position.set(0, 3.5, 2.2)
    cab.add(lamp)
    this.cabLights = { mat: lightM, lamp }

    // the co-driver, sitting in the second seat
    this.coDriver = this.buildCoDriver(cab, SEATS[1].x, seatZ, FLOOR + 0.725)

    cab.traverse((o) => {
      o.castShadow = false
      o.receiveShadow = false
    })
    train.add(cab)
    return cab
  }

  // ------------------------------------------------------------------ saloon (passenger view)

  /**
   * The inside of the middle coach, after the reference photos: white panelling, stainless longitudinal
   * seats, steel poles, overhead bars with blue grab handles, light strips, and pink next-station
   * displays over the doors. Built in train-group space (front of the train at z = 0, x = sideways).
   */

  /**
   * The co-driver sitting in the second seat: a jointed figure in uniform (light-blue shirt with
   * epaulettes, ID card on a line-coloured lanyard, navy trousers, black shoes), feet on the seat's
   * footrest and hands on the thighs. Every limb hangs off a joint so updateCoDriver can move it.
   * root sits on the middle of the cushion; -z is forward, as everywhere in the cab.
   */
  private buildCoDriver(cab: THREE.Group, x: number, z: number, seatTop: number): CoDriver {
    const skin = new THREE.MeshStandardMaterial({ color: '#9c6644', roughness: 0.6 })
    const lipM = new THREE.MeshStandardMaterial({ color: '#6e3b30', roughness: 0.5 })
    const shirt = new THREE.MeshStandardMaterial({ color: '#a9c8e6', roughness: 0.9 })
    const shirtDark = new THREE.MeshStandardMaterial({ color: '#94b5d6', roughness: 0.9 })
    const navy = new THREE.MeshStandardMaterial({ color: '#1d2740', roughness: 0.85 })
    const hairM = new THREE.MeshStandardMaterial({ color: '#16110e', roughness: 0.7 })
    const shoeM = new THREE.MeshStandardMaterial({ color: '#0c0c0e', roughness: 0.25, metalness: 0.15 })
    const beltM = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.4 })
    const brass = new THREE.MeshStandardMaterial({ color: '#c9a64b', roughness: 0.3, metalness: 0.8 })
    const sclera = new THREE.MeshStandardMaterial({ color: '#f3efe6', roughness: 0.25 })
    const iris = new THREE.MeshStandardMaterial({ color: '#2a1a10', roughness: 0.15 })
    const lanyardM = new THREE.MeshStandardMaterial({ color: LINE.accent, roughness: 0.7 })

    const G = (parent: THREE.Object3D, px = 0, py = 0, pz = 0) => {
      const g = new THREE.Group()
      g.position.set(px, py, pz)
      parent.add(g)
      return g
    }
    const M = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, px = 0, py = 0, pz = 0) => {
      const m = new THREE.Mesh(geo, mat)
      m.position.set(px, py, pz)
      parent.add(m)
      return m
    }
    const ball = (parent: THREE.Object3D, r: number, mat: THREE.Material, px: number, py: number, pz: number, sx = 1, sy = 1, sz = 1) => {
      const m = M(parent, new THREE.SphereGeometry(r, 24, 16), mat, px, py, pz)
      m.scale.set(sx, sy, sz)
      return m
    }
    /** a tapered segment hanging down (-y) from its joint */
    const seg = (parent: THREE.Object3D, len: number, r0: number, r1: number, mat: THREE.Material, from = 0) =>
      M(parent, new THREE.CylinderGeometry(r0, r1, len, 18), mat, 0, -from - len / 2, 0)

    const root = G(cab, x, seatTop, z)

    // ---- pelvis, belt ----
    const pelvis = G(root, 0, 0.1, 0.04)
    ball(pelvis, 0.17, navy, 0, 0, 0, 1, 0.6, 0.85)
    const belt = M(pelvis, new THREE.CylinderGeometry(0.158, 0.158, 0.04, 28, 1, true), beltM, 0, 0.08, 0)
    belt.scale.z = 0.82
    M(pelvis, new THREE.BoxGeometry(0.05, 0.035, 0.012), brass, 0, 0.08, -0.132)

    // ---- torso: abdomen, chest, shoulders ----
    const spine = G(pelvis, 0, 0.06, 0)
    spine.rotation.x = 0.12 // leaning back into the seat
    ball(spine, 0.155, shirt, 0, 0.14, 0, 1, 1.25, 0.78)
    const chest = G(spine, 0, 0.26, 0)
    ball(chest, 0.18, shirt, 0, 0.05, 0, 1.12, 1.05, 0.72)
    for (const s of [-1, 1]) {
      ball(chest, 0.068, shirt, s * 0.19, 0.11, 0.005)
      // epaulettes, following the slope of the shoulder
      const ep = M(chest, new THREE.BoxGeometry(0.075, 0.012, 0.11), navy, s * 0.15, 0.185, 0.0)
      ep.rotation.z = -s * 0.35
      M(chest, new THREE.SphereGeometry(0.008, 8, 6), brass, s * 0.115, 0.2, -0.03)
      // collar points
      const col = M(chest, new THREE.BoxGeometry(0.075, 0.04, 0.012), shirt, s * 0.04, 0.155, -0.11)
      col.rotation.set(-0.35, 0, s * 0.55)
    }
    // placket and buttons down the front
    M(chest, new THREE.BoxGeometry(0.028, 0.34, 0.006), shirtDark, 0, -0.03, -0.128)
    for (let i = 0; i < 5; i++) M(chest, new THREE.SphereGeometry(0.006, 8, 6), sclera, 0, 0.11 - i * 0.075, -0.132)
    // pocket over the right breast, a pen clipped in it
    M(chest, new THREE.BoxGeometry(0.09, 0.1, 0.006), shirtDark, 0.09, 0.03, -0.124)
    M(chest, new THREE.CylinderGeometry(0.004, 0.004, 0.06, 6), navy, 0.115, 0.075, -0.128)
    // ID card on a lanyard in the line colour
    const cardTex = canvasTex(64, 96, (c) => {
      c.fillStyle = '#ffffff'
      c.fillRect(0, 0, 64, 96)
      c.fillStyle = LINE.accent
      c.fillRect(0, 0, 64, 16)
      c.fillStyle = '#8a6a55'
      c.fillRect(16, 22, 32, 36)
      c.fillStyle = '#16110e'
      c.fillRect(16, 22, 32, 10)
      c.fillStyle = '#222'
      c.font = '700 8px system-ui, sans-serif'
      c.textAlign = 'center'
      c.fillText('TRAIN', 32, 72)
      c.fillText('OPERATOR', 32, 84)
    })
    const card = M(chest, new THREE.PlaneGeometry(0.05, 0.075), new THREE.MeshStandardMaterial({ map: cardTex, roughness: 0.4 }), -0.08, -0.02, -0.131)
    card.rotation.set(-0.12, Math.PI, 0) // face forward, hanging slightly away from the shirt
    for (const s of [-1, 1]) {
      const strap = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.055, 0.19, -0.04),
        new THREE.Vector3(s * 0.05 - 0.02, 0.12, -0.12),
        new THREE.Vector3(-0.08 + s * 0.012, 0.02, -0.133),
      ])
      M(chest, new THREE.TubeGeometry(strap, 12, 0.004, 5), lanyardM)
    }

    // ---- neck and head ----
    const neck = G(chest, 0, 0.17, -0.01)
    M(neck, new THREE.CylinderGeometry(0.048, 0.056, 0.11, 18), skin, 0, 0.04, 0)
    const head = G(neck, 0, 0.1, 0)
    ball(head, 0.1, skin, 0, 0.1, 0, 0.9, 1.08, 1.0) // cranium
    ball(head, 0.075, skin, 0, 0.035, -0.035, 1.0, 0.85, 1.0) // jaw
    ball(head, 0.03, skin, 0, 0.005, -0.085, 1.2, 0.8, 0.9) // chin
    for (const s of [-1, 1]) {
      ball(head, 0.03, skin, s * 0.05, 0.075, -0.075, 1, 0.9, 0.8) // cheeks
      ball(head, 0.026, skin, s * 0.092, 0.1, 0.012, 0.42, 1, 0.75) // ears
    }
    // hair: a cap over the top and back, tilted back to show the forehead
    const hair = M(head, new THREE.SphereGeometry(0.104, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM, 0, 0.11, 0.01)
    hair.scale.set(0.93, 1.06, 1.04)
    hair.rotation.x = 0.4
    // nose
    ball(head, 0.019, skin, 0, 0.09, -0.1, 0.75, 1.5, 1.0)
    ball(head, 0.017, skin, 0, 0.068, -0.11)
    for (const s of [-1, 1]) ball(head, 0.009, skin, s * 0.014, 0.064, -0.104)
    // mouth and moustache
    ball(head, 0.02, lipM, 0, 0.038, -0.1, 1.35, 0.32, 0.55)
    const tache = M(head, new THREE.CapsuleGeometry(0.008, 0.045, 4, 8), hairM, 0, 0.053, -0.106)
    tache.rotation.z = Math.PI / 2
    // eyes, with upper lids that blink
    const lids: THREE.Mesh[] = []
    for (const s of [-1, 1]) {
      const ex = s * 0.035
      M(head, new THREE.SphereGeometry(0.014, 16, 12), sclera, ex, 0.112, -0.086)
      M(head, new THREE.SphereGeometry(0.0075, 12, 8), iris, ex, 0.112, -0.0985)
      const lid = M(head, new THREE.SphereGeometry(0.0158, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), skin, ex, 0.112, -0.086)
      lid.rotation.x = -0.5
      lids.push(lid)
      const brow = M(head, new THREE.BoxGeometry(0.034, 0.007, 0.01), hairM, ex, 0.136, -0.094)
      brow.rotation.z = -s * 0.12
    }

    // ---- arms: short sleeves, bare forearms, hands resting on the thighs ----
    const arm = (s: 1 | -1) => {
      const sh = G(chest, s * 0.2, 0.1, 0)
      seg(sh, 0.16, 0.062, 0.056, shirt)
      seg(sh, 0.13, 0.046, 0.042, skin, 0.15)
      const el = G(sh, 0, -0.28, 0)
      ball(el, 0.042, skin, 0, 0, 0)
      seg(el, 0.25, 0.041, 0.031, skin)
      const wr = G(el, 0, -0.25, 0)
      ball(wr, 0.03, skin, 0, 0, 0, 1.2, 1, 0.8)
      if (s < 0) {
        // wristwatch on the left wrist
        M(wr, new THREE.CylinderGeometry(0.035, 0.035, 0.018, 20, 1, true), beltM, 0, 0.025, 0)
        const face = M(wr, new THREE.CylinderGeometry(0.017, 0.017, 0.008, 18), brass, 0, 0.025, 0.035)
        face.rotation.x = Math.PI / 2
      }
      // hand: palm, four fingers curled a little, thumb
      ball(wr, 0.045, skin, 0, -0.05, 0, 0.85, 1.1, 0.42)
      for (let f = 0; f < 4; f++) {
        const fg = G(wr, (f - 1.5) * 0.017 * -s, -0.095, 0)
        fg.rotation.x = 0.3
        seg(fg, 0.06 - Math.abs(f - 1.5) * 0.008, 0.0085, 0.0075, skin)
      }
      const th = G(wr, -s * 0.035, -0.035, -0.012) // thumb on the inside, towards the body
      th.rotation.set(0.4, 0, -s * 0.6)
      seg(th, 0.045, 0.01, 0.009, skin)
      return { sh, el, wr }
    }
    const L = arm(-1)
    const R = arm(1)

    // ---- legs: thighs forward on the cushion, shins down to the footrest ----
    for (const s of [-1, 1]) {
      const hip = G(pelvis, s * 0.095, -0.01, -0.02)
      hip.rotation.set(1.5, 0, s * 0.12)
      ball(hip, 0.088, navy, 0, 0, 0)
      seg(hip, 0.44, 0.086, 0.064, navy)
      const knee = G(hip, 0, -0.44, 0)
      knee.rotation.x = -1.6
      ball(knee, 0.064, navy, 0, 0, 0)
      seg(knee, 0.42, 0.06, 0.046, navy)
      const ankle = G(knee, 0, -0.42, 0)
      ankle.rotation.x = 0.1
      seg(ankle, 0.05, 0.042, 0.04, beltM) // sock
      ball(ankle, 0.052, shoeM, 0, -0.055, -0.06, 0.95, 0.75, 2.4) // shoe
      M(ankle, new THREE.BoxGeometry(0.09, 0.014, 0.27), beltM, 0, -0.09, -0.06) // sole
    }

    // rest pose, kept for the animation to return to
    L.sh.rotation.set(0.35, 0, -0.1)
    R.sh.rotation.set(0.35, 0, 0.1)
    L.el.rotation.set(0.8, 0, 0.25)
    R.el.rotation.set(0.8, 0, -0.25)
    L.wr.rotation.set(0.15, 0, 0)
    R.wr.rotation.set(0.15, 0, 0)

    return { root, spine, chest, neck, head, lids, L, R, yaw: 0, pitch: -0.05, tYaw: 0, tPitch: -0.05, next: 2, blink: 3, watch: 0 }
  }

  /** Breathing, blinking, looking around, checking the platform and the odd glance at the watch */
  private updateCoDriver(g: Game, dt: number) {
    const cd = this.coDriver
    if (!cd) return
    const t = this.t
    // pick somewhere new to look every few seconds
    cd.next -= dt
    if (cd.next <= 0) {
      cd.next = 2 + Math.random() * 4.5
      const r = Math.random()
      if (g.dwell && r < 0.55) {
        // at a platform: look across, past the driver, at the platform side
        cd.tYaw = 0.95
        cd.tPitch = -0.08
      } else if (r < 0.4) {
        cd.tYaw = (Math.random() - 0.5) * 0.15 // down the track
        cd.tPitch = -0.06
      } else if (r < 0.55) {
        cd.tYaw = 0.2 // the screens on the desk
        cd.tPitch = -0.45
      } else if (r < 0.7) {
        cd.tYaw = -0.85 // out of the right-hand window
        cd.tPitch = -0.05
      } else if (r < 0.85) {
        cd.tYaw = 0.7 // over at the driver
        cd.tPitch = -0.08
      } else if (r < 0.93 && cd.watch <= 0) {
        cd.watch = 2.6 // check the time
        cd.next = 3
      } else {
        cd.tYaw = 0.35 // up at the CCTV monitor
        cd.tPitch = 0.22
      }
    }
    if (cd.watch > 0) {
      cd.watch -= dt
      cd.tYaw = 0.3
      cd.tPitch = -0.55
    }
    const k = 1 - Math.exp(-dt * 3.5)
    cd.yaw += (cd.tYaw - cd.yaw) * k
    cd.pitch += (cd.tPitch - cd.pitch) * k
    // turn mostly with the head, a little with the neck and shoulders
    cd.head.rotation.set(cd.pitch * 0.7, cd.yaw * 0.6, 0)
    cd.neck.rotation.set(cd.pitch * 0.3, cd.yaw * 0.3, 0)
    // breathing, and a gentle sway with the train
    const sp = Math.min(1, Math.abs(g.v) / 22)
    cd.spine.rotation.set(0.12 + Math.sin(t * 1.5) * 0.012, cd.yaw * 0.1, Math.sin(t * 1.7 + 0.6) * 0.015 * sp)
    cd.chest.scale.set(1, 1, 1 + Math.sin(t * 1.5) * 0.02)
    cd.root.rotation.z = Math.sin(t * 7.3) * 0.004 * sp

    // left arm: lifts the wrist to read the watch, otherwise rests on the thigh
    const lift = cd.watch > 0 ? 1 : 0
    const a = 1 - Math.exp(-dt * 5)
    const lerp = (o: THREE.Object3D, x: number, y: number, zz: number) => {
      o.rotation.x += (x - o.rotation.x) * a
      o.rotation.y += (y - o.rotation.y) * a
      o.rotation.z += (zz - o.rotation.z) * a
    }
    lerp(cd.L.sh, 0.35 + lift * 0.45, 0, -0.1 + lift * 0.1)
    lerp(cd.L.el, 0.8 + lift * 1.0, lift * -0.4, 0.25 + lift * 0.5)
    lerp(cd.L.wr, 0.15 - lift * 0.2, lift * 0.9, 0)

    // blink every few seconds
    cd.blink -= dt
    const closed = cd.blink < 0
    if (cd.blink < -0.13) cd.blink = 2 + Math.random() * 4
    for (const lid of cd.lids) lid.rotation.x = closed ? -1.75 : -0.5
  }

  private buildSaloon(train: THREE.Group) {
    if (WATER) {
      const { screen } = this.nextStopScreen()
      const cabin = buildCabin(screen, mulberry(5))
      this.saloonDoors = cabin.doors
      cabin.group.visible = false
      train.add(cabin.group)
      return cabin.group
    }
    const S = new THREE.Group()
    const z0 = saloonCar() * (CAR_LEN + CAR_GAP) // front end of the coach
    const Z = (u: number) => z0 + CAR_LEN - u // car-local distance from its rear end → group z
    const FLOOR = 1.12
    const ROOF = 3.68
    const HALF = 1.32
    const wall = new THREE.MeshStandardMaterial({ color: '#eef0f2', roughness: 0.5, emissive: '#5d6167', emissiveIntensity: 0.45 })
    const steel = new THREE.MeshStandardMaterial({ color: '#d7dce1', metalness: 0.85, roughness: 0.2, emissive: '#3b3f44', emissiveIntensity: 0.4 })
    const floorM = new THREE.MeshStandardMaterial({ color: '#5e636a', roughness: 0.8, emissive: '#1d1f22', emissiveIntensity: 0.5 })
    const glow = new THREE.MeshBasicMaterial({ color: '#ffffff' })
    const dark = new THREE.MeshStandardMaterial({ color: '#2a2d32', roughness: 0.6 })
    const blue = new THREE.MeshStandardMaterial({ color: '#1f2f6e', roughness: 0.45, emissive: '#0b1230', emissiveIntensity: 0.6 })
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
      b.position.set(x, y, z)
      S.add(b)
      return b
    }
    const cyl = (r: number, len: number, m: THREE.Material, x: number, y: number, z: number, along: 'y' | 'z' = 'y') => {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), m)
      if (along === 'z') c.rotation.x = Math.PI / 2
      c.position.set(x, y, z)
      S.add(c)
    }
    const zc = Z(CAR_LEN / 2)

    // floor, ceiling, light strips and the air-conditioning grille
    box(2 * HALF, 0.04, CAR_LEN, floorM, 0, FLOOR, zc)
    box(2 * HALF, 0.05, CAR_LEN, wall, 0, ROOF, zc)
    for (const x of [-0.78, 0.78]) box(0.24, 0.03, CAR_LEN - 1, glow, x, ROOF - 0.04, zc)
    box(0.42, 0.02, CAR_LEN - 1, dark, 0, ROOF - 0.03, zc)

    // door openings along the coach (car-local u), and the wall/seat runs between them
    const doors = DOOR_OFFSETS
    const gaps: [number, number][] = []
    let from = 0.1
    for (const d of doors) {
      gaps.push([from, d - 0.78])
      from = d + 0.78
    }
    gaps.push([from, CAR_LEN - 0.1])

    const leafMat = new THREE.MeshStandardMaterial({ color: '#c9cdd2', metalness: 0.6, roughness: 0.3, emissive: '#3b3f44', emissiveIntensity: 0.4 })
    const winMat = new THREE.MeshStandardMaterial({ color: '#232a33', metalness: 0.5, roughness: 0.1, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
    for (const side of [-1, 1] as const) {
      const x = side * HALF
      // wall below the windows and frieze above them
      for (const [a, b] of gaps) box(0.06, 0.9, b - a, wall, x, FLOOR + 0.45, Z((a + b) / 2))
      box(0.06, 0.28, CAR_LEN, wall, x, ROOF - 0.15, zc)
      // window pillars (match the outside livery)
      for (const u of [5.9, 11.1, 16.1]) box(0.08, 1.5, 0.22, wall, x, 2.72, Z(u))
      // stainless longitudinal benches with a low back, between the doors
      for (const [a, b] of gaps) {
        const len = b - a - 0.3
        if (len < 0.8) continue
        box(0.46, 0.06, len, steel, side * (HALF - 0.26), FLOOR + 0.46, Z((a + b) / 2))
        box(0.05, 0.42, len, steel, side * (HALF - 0.05), FLOOR + 0.74, Z((a + b) / 2))
        // end screens and a vertical pole at each end of the bench
        for (const e of [a + 0.15, b - 0.15]) {
          box(0.5, 0.9, 0.04, steel, side * (HALF - 0.27), FLOOR + 0.75, Z(e))
          cyl(0.02, ROOF - FLOOR, steel, side * (HALF - 0.55), (FLOOR + ROOF) / 2, Z(e))
        }
      }
      // doors: frames, sliding leaves (only the platform side, x < 0, ever opens), window in each leaf
      for (const d of doors) {
        for (const e of [d - 0.75, d + 0.75]) box(0.1, 2.3, 0.08, dark, x, FLOOR + 1.15, Z(e))
        box(0.1, 0.12, 1.6, dark, x, FLOOR + 2.32, Z(d))
        for (const dir of [-1, 1] as const) {
          const leaf = box(0.04, 2.2, 0.7, leafMat, x - side * 0.02, FLOOR + 1.12, Z(d + dir * 0.35))
          const w = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 1.15), winMat)
          w.rotation.y = Math.PI / 2
          w.position.set(-side * 0.025, 0.3, 0)
          leaf.add(w)
          if (side < 0) this.saloonDoors.push({ mesh: leaf, d, dir })
        }
      }
      // overhead grab rail with the blue triangular handles on spring stems
      cyl(0.018, CAR_LEN - 0.4, steel, side * 0.74, 3.28, zc, 'z')
    }
    // the handles, instanced
    const handlesZ: number[] = []
    for (let u = 0.6; u < CAR_LEN - 0.4; u += 0.62) handlesZ.push(Z(u))
    const handleGeo = new THREE.TorusGeometry(0.07, 0.016, 6, 3).rotateZ(Math.PI / 2).rotateY(Math.PI / 2)
    const stemGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.2, 8)
    const handles = new THREE.InstancedMesh(handleGeo, blue, handlesZ.length * 2)
    const stems = new THREE.InstancedMesh(stemGeo, steel, handlesZ.length * 2)
    const m = new THREE.Matrix4()
    let k = 0
    for (const side of [-1, 1]) {
      for (const z of handlesZ) {
        stems.setMatrixAt(k, m.makeTranslation(side * 0.74, 3.17, z))
        handles.setMatrixAt(k, m.makeTranslation(side * 0.74, 2.99, z))
        k++
      }
    }
    S.add(handles, stems)
    // vertical poles in the aisle by each door
    for (const d of doors) for (const side of [-1, 1]) cyl(0.022, ROOF - FLOOR, steel, side * 0.62, (FLOOR + ROOF) / 2, Z(d))

    // end walls with the open gangway through to the next coach
    for (const u of [0.05, CAR_LEN - 0.05]) {
      for (const side of [-1, 1]) box(HALF - 0.62, ROOF - FLOOR, 0.06, wall, side * (HALF + 0.62) / 2, (FLOOR + ROOF) / 2, Z(u))
      box(1.24, 0.5, 0.06, wall, 0, ROOF - 0.25, Z(u))
    }

    // pink next-station displays above each door (shared, redrawn when the station changes)
    const { screen: pisMat } = this.nextStopScreen()
    for (const d of doors) {
      for (const side of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.24), pisMat)
        p.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2
        p.position.set(side * (HALF - 0.05), ROOF - 0.15, Z(d))
        S.add(p)
      }
    }

    // fellow passengers: some seated, a few standing holding the rail
    const rnd = mulberry(5)
    const person = (x: number, z: number, facing: number, sit: boolean) => {
      const f = buildFigure({ color: '#222', intensity: 0.4 })
      dress(f, randomLook(rnd))
      const k = f.look!.height / NOMINAL_HEIGHT
      if (sit) {
        poseSit(f)
        f.root.position.set(x, FLOOR + 0.55 - HIP_Y * k, z)
      } else {
        poseHoldRail(f)
        f.root.position.set(x, FLOOR + 0.02, z)
      }
      f.root.rotation.y = facing
      S.add(f.root)
    }
    // seated along the side benches, facing across the coach
    for (const [a, b] of gaps) {
      for (let u = a + 0.5; u < b - 0.4; u += 0.6) {
        if (rnd() >= 0.45) continue
        const side = rnd() < 0.5 ? -1 : 1
        person(side * (HALF - 0.32), Z(u), side < 0 ? -Math.PI / 2 : Math.PI / 2, true)
      }
    }
    for (let i = 0; i < 4; i++) {
      const side = rnd() < 0.5 ? -1 : 1
      person(side * 0.55, Z(2 + rnd() * (CAR_LEN - 4)), (rnd() < 0.5 ? 0 : Math.PI) + (rnd() - 0.5) * 0.8, false)
    }

    S.traverse((o) => {
      o.castShadow = false
      o.receiveShadow = false
    })
    S.visible = false
    train.add(S)
    return S
  }

  /** The next-station display shown inside the coach (shared by all its screens, redrawn when the station changes) */
  private nextStopScreen() {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 96
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    this.saloonPis = { canvas, tex, label: '' }
    return { screen: new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }) }
  }

  private updateSaloon(g: Game) {
    if (!this.saloon?.visible) return
    // doors slide with the real door state (platform side only)
    const o = 0.68 * g.doorT
    const z0 = saloonCar() * (CAR_LEN + CAR_GAP)
    for (const dl of this.saloonDoors) dl.mesh.position.z = z0 + CAR_LEN - (dl.d + dl.dir * (0.35 + o))
    // next-station display
    const pis = this.saloonPis!
    const st = g.dwell ? STATIONS[g.dwell.station] : STATIONS[g.target]
    const label = `${g.dwell ? 'here' : 'next'}|${st.name}`
    if (label === pis.label) return
    pis.label = label
    const c = pis.canvas.getContext('2d')!
    c.fillStyle = '#f2a1c4'
    c.fillRect(0, 0, 512, 96)
    c.fillStyle = '#ffffff'
    c.beginPath()
    c.roundRect(150, 10, 352, 76, 10)
    c.fill()
    c.fillStyle = '#7a1d4c'
    c.font = '700 20px system-ui, sans-serif'
    c.textBaseline = 'middle'
    c.fillText(words(g.dwell ? 'This station' : 'Next station'), 14, 34)
    c.font = `700 20px ${CITY.font}`
    c.fillText(g.dwell ? CITY.text.thisStation : CITY.text.nextStation, 14, 64)
    c.fillStyle = '#111'
    c.textAlign = 'center'
    c.font = `700 24px ${CITY.font}`
    c.fillText(st.local, 326, 33, 336)
    c.font = '600 24px Georgia, serif'
    c.fillText(st.name, 326, 64, 336)
    c.textAlign = 'left'
    pis.tex.needsUpdate = true
  }

  private updateCab(g: Game, dt: number) {
    if (!this.cab.visible) return
    const target = -effectiveNotch(g) * 0.16
    this.lever.rotation.x += (target - this.lever.rotation.x) * Math.min(1, dt * 12)

    // gauges: main reservoir steady around 8.5 bar, brake cylinder follows the applied brake
    const [mr, bc] = this.gaugeNeedles
    const needle = (frac: number) => -(Math.PI * 0.75 + frac * Math.PI * 1.5) - Math.PI / 2
    if (mr) mr.rotation.y = needle(0.85 + Math.sin(this.t * 0.3) * 0.01)
    if (bc) bc.rotation.y = needle(Math.min(1, 0.05 + g.brk / 1.4))

    // wipers: sweep up and back every 1.6 s while switched on; when switched off, finish the stroke and park
    const PARK = 0.06
    const SWEEP = 1.15
    if (this.wipersOn || this.wipePhase > 0) {
      this.wipePhase += dt / 1.6
      if (!this.wipersOn && this.wipePhase >= 1) this.wipePhase = 0
      else this.wipePhase %= 1
    }
    this.wiper.rotation.z = PARK + ((1 - Math.cos(this.wipePhase * Math.PI * 2)) / 2) * SWEEP

    this.updateCoDriver(g, dt)

    // in-cab screen (redrawn ~15 times a second)
    this.dmiTimer -= dt
    if (this.dmiTimer > 0) return
    this.dmiTimer = 1 / 15
    const c = this.dmiCanvas.getContext('2d')!
    const W = 512
    const H = 256
    c.fillStyle = '#0b0e12'
    c.fillRect(0, 0, W, H)
    const kmh = Math.abs(g.v) * 3.6
    const lim = this.limitFn(g)
    // speed arc
    const cx = 120
    const cy = 135
    const a0 = Math.PI * 0.75
    const a1 = Math.PI * 2.25
    const ang = (v: number) => a0 + (Math.min(v, WATER ? LINE_MAX + 6 : 90) / (WATER ? LINE_MAX + 6 : 90)) * (a1 - a0)
    c.lineWidth = 16
    c.strokeStyle = '#2a3038'
    c.beginPath()
    c.arc(cx, cy, 95, a0, a1)
    c.stroke()
    c.strokeStyle = kmh > lim ? '#ff5252' : '#4cd97b'
    c.beginPath()
    c.arc(cx, cy, 95, a0, ang(kmh))
    c.stroke()
    c.strokeStyle = '#ff3b30'
    c.lineWidth = 6
    c.beginPath()
    c.arc(cx, cy, 112, ang(lim), ang(lim) + 0.05)
    c.stroke()
    c.fillStyle = '#ffffff'
    c.font = '700 64px ui-monospace, Menlo, monospace'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(String(Math.round(kmh)), cx, cy)
    c.font = '600 20px system-ui, sans-serif'
    c.fillStyle = '#8a939d'
    c.fillText('km/h', cx, cy + 45)

    c.textAlign = 'left'
    const st = STATIONS[g.target]
    const dist = distToStop(g)
    c.fillStyle = '#8a939d'
    c.font = '600 18px system-ui, sans-serif'
    c.fillText('NEXT STOP', 260, 40)
    c.textAlign = 'right'
    c.fillStyle = '#4fc3f7'
    c.fillText(this.train.num, 500, 40)
    c.textAlign = 'left'
    c.fillStyle = '#ffffff'
    c.font = '700 26px system-ui, sans-serif'
    c.fillText(st.name.length > 18 ? st.name.slice(0, 17) + '…' : st.name, 260, 72)
    c.fillStyle = g.dwell ? '#ffd54f' : dist < 0 ? '#ff8a80' : '#7dfc9c'
    c.font = '700 44px ui-monospace, Menlo, monospace'
    c.fillText(g.dwell ? (WATER ? 'AT JETTY' : 'AT PLATFORM') : `${dist < 30 ? dist.toFixed(1) : Math.round(dist)} m`, 260, 122)
    c.fillStyle = '#8a939d'
    c.font = '600 18px system-ui, sans-serif'
    c.fillText(`LIMIT ${lim}`, 260, 170)
    const lever = leverOf(g)
    const label = g.brake && lever !== 'EB' ? 'BRK' : lever
    c.fillStyle = label === 'BRK' ? '#ff9f1c' : { EB: '#ff3b30', R: '#4aa3ff', N: '#e8eaed', D: '#34c759', S: '#00c7be' }[lever]
    c.fillRect(400, 152, 90, 36)
    c.fillStyle = '#111'
    c.font = '800 22px ui-monospace, Menlo, monospace'
    c.textAlign = 'center'
    c.fillText(label, 445, 171)
    c.textAlign = 'left'
    c.fillStyle = g.doors === 'closed' ? '#34c759' : '#ffb300'
    c.fillText(g.doors === 'closed' ? '● DOORS CLOSED' : '● DOORS OPEN', 260, 220)
    this.dmiTex.needsUpdate = true
  }
}
