import * as THREE from 'three'
import { CURVES, STATIONS, type Curve, type Dir } from './data'

// The world is modelled along a straight line (x = sideways, z = -distance). At draw time every
// vertex is bent onto the real, curving centreline: a point at distance s and sideways offset x
// lands at C(s) + x·R(s), where C is the centreline and R its rightward normal. The same mapping
// runs in JS for the camera and the sun, and in GLSL (patched into three's shader chunks) for meshes.
//
// Distances are measured from the end the train set out from. Running back down the line the world is
// turned round, so the bends come in the opposite order and turn the opposite way: both runs' bends are
// worked out, and setTrackDir() picks the one in use.

interface Seg {
  s: number // start distance
  k: number // curvature (1/m), positive = turning left
  a: number // heading at the start (radians, 0 = -z, positive = left)
  x: number // centreline position at the start
  z: number
}

function buildSegs(curves: Curve[]): Seg[] {
  const segs: Seg[] = [{ s: 0, k: 0, a: 0, x: 0, z: 0 }]
  const sorted = [...curves].sort((p, q) => p.from - q.from)
  for (const c of sorted) {
    segs.push({ s: c.from, k: (c.deg * Math.PI) / 180 / (c.to - c.from), a: 0, x: 0, z: 0 })
    segs.push({ s: c.to, k: 0, a: 0, x: 0, z: 0 })
  }
  for (let i = 1; i < segs.length; i++) {
    const p = segs[i - 1]
    const end = centre(p, segs[i].s)
    Object.assign(segs[i], end)
  }
  return segs
}

function centre(p: Seg, s: number) {
  const ds = s - p.s
  const a = p.a + p.k * ds
  if (Math.abs(p.k) < 1e-9) return { a, x: p.x - Math.sin(p.a) * ds, z: p.z - Math.cos(p.a) * ds }
  return { a, x: p.x + (Math.cos(a) - Math.cos(p.a)) / p.k, z: p.z - (Math.sin(a) - Math.sin(p.a)) / p.k }
}

/** The same bends as met running down: measured from the last station, and turning the other way */
function reversed(curves: Curve[]): Curve[] {
  const end = STATIONS[STATIONS.length - 1].x
  return curves.map((c) => ({ from: end - c.to, to: end - c.from, deg: -c.deg }))
}

/** The bends of the line being played, running up and running down: rebuilt by installTrackBend() when the line changes */
let UP = buildSegs(CURVES)
let DOWN = buildSegs(reversed(CURVES))
let SEGS = UP

/** 1 running up, -1 running down. Every material shares this one array: three copies a uniform's typed array by reference */
const trackDir = new Float32Array([1])

/** Bend the world for a train running this way */
export function setTrackDir(dir: Dir) {
  trackDir[0] = dir
  SEGS = dir > 0 ? UP : DOWN
}

function segAt(s: number) {
  let i = 0
  for (let j = 1; j < SEGS.length; j++) if (s >= SEGS[j].s) i = j
  return SEGS[i]
}

/** Heading of the line at distance s (radians about +y; 0 = facing -z). */
export function trackAngle(s: number) {
  const p = segAt(s)
  return p.a + p.k * (s - p.s)
}

/** Map a point from straight (modelling) space to the curved world. */
export function bend(v: THREE.Vector3, out = new THREE.Vector3()) {
  const s = -v.z
  const c = centre(segAt(s), s)
  return out.set(c.x + v.x * Math.cos(c.a), v.y, c.z - v.x * Math.sin(c.a))
}

// ---------------------------------------------------------------- GLSL

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n))
const arr = (name: string, vals: number[]) => `const float ${name}[${vals.length}] = float[${vals.length}](${vals.map(f).join(', ')});`

// the bends running up, then those running down
const glsl = (both = [...UP, ...DOWN]) => /* glsl */ `
uniform float trackDir[1];
#define TRACK_N ${UP.length}
${arr('TRACK_S', both.map((p) => p.s))}
${arr('TRACK_K', both.map((p) => p.k))}
${arr('TRACK_A', both.map((p) => p.a))}
${arr('TRACK_X', both.map((p) => p.x))}
${arr('TRACK_Z', both.map((p) => p.z))}
int trackSeg(float s) {
  int first = trackDir[0] < 0.0 ? TRACK_N : 0;
  int i = first;
  for (int j = 1; j < TRACK_N; j++) if (s >= TRACK_S[first + j]) i = first + j;
  return i;
}
float trackAngle(float s) {
  int i = trackSeg(s);
  return TRACK_A[i] + TRACK_K[i] * (s - TRACK_S[i]);
}
vec3 trackBend(vec3 w) {
  float s = -w.z;
  int i = trackSeg(s);
  float ds = s - TRACK_S[i];
  float k = TRACK_K[i];
  float a0 = TRACK_A[i];
  float a = a0 + k * ds;
  vec2 c = abs(k) < 1e-9
    ? vec2(TRACK_X[i] - sin(a0) * ds, TRACK_Z[i] - cos(a0) * ds)
    : vec2(TRACK_X[i] + (cos(a) - cos(a0)) / k, TRACK_Z[i] - (sin(a) - sin(a0)) / k);
  return vec3(c.x + w.x * cos(a), w.y, c.y - w.x * sin(a));
}
`

let original: Record<string, string> | null = null

/**
 * Patch three's shader chunks so every material (and the shadow pass) draws the bent world.
 * Call it before building a world: it picks up the current line's curves (a new renderer then
 * compiles its shaders with them).
 */
export function installTrackBend() {
  UP = buildSegs(CURVES)
  DOWN = buildSegs(reversed(CURVES))
  setTrackDir(1)
  for (const s of Object.values(THREE.ShaderLib)) s.uniforms.trackDir = { value: trackDir }
  const C = THREE.ShaderChunk as Record<string, string>
  const names = ['common', 'project_vertex', 'worldpos_vertex', 'defaultnormal_vertex']
  if (!original) original = Object.fromEntries(names.map((n) => [n, C[n]]))
  for (const n of names) C[n] = original[n]
  const swap = (chunk: string, from: string, to: string) => {
    if (!C[chunk].includes(from)) throw new Error(`track bend: ${chunk} has changed`)
    C[chunk] = C[chunk].replace(from, to)
  }
  C.common += glsl()
  swap('project_vertex', 'mvPosition = modelViewMatrix * mvPosition;', 'mvPosition = viewMatrix * vec4( trackBend( ( modelMatrix * mvPosition ).xyz ), 1.0 );')
  swap('worldpos_vertex', 'worldPosition = modelMatrix * worldPosition;', 'worldPosition = vec4( trackBend( ( modelMatrix * worldPosition ).xyz ), 1.0 );')
  // turn normals with the line so lighting follows the curve
  swap(
    'defaultnormal_vertex',
    'transformedNormal = normalMatrix * transformedNormal;',
    `transformedNormal = normalMatrix * transformedNormal;
{
  vec4 tbP = vec4( position, 1.0 );
  #ifdef USE_INSTANCING
    tbP = instanceMatrix * tbP;
  #endif
  float tbA = trackAngle( -( modelMatrix * tbP ).z );
  vec3 tbN = ( vec4( transformedNormal, 0.0 ) * viewMatrix ).xyz;
  tbN = vec3( tbN.x * cos( tbA ) + tbN.z * sin( tbA ), tbN.y, -tbN.x * sin( tbA ) + tbN.z * cos( tbA ) );
  transformedNormal = ( viewMatrix * vec4( tbN, 0.0 ) ).xyz;
}`,
  )
}
