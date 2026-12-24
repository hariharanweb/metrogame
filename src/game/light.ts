import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

/**
 * Daylight: one low golden sun that the sky, the shadows and the reflections all agree on.
 * The sky is painted by a shader; the same shader (plus a skyline and the ground below it) is baked
 * into the environment map that every metal and glass surface reflects.
 */

/** Towards the sun: ahead and to the left of a train running up the line, about 24° high */
export const SUN_DIR = new THREE.Vector3(-0.66, 0.45, -0.75).normalize()
export const SUN_COLOR = '#ffcf96'
export const SUN_INTENSITY = 3.6
export const HAZE = '#d8bf9f'
/** How strongly the sky lights the open air */
export const SKY_LIGHT = 0.62

export type Quality = 'high' | 'low'

const SKY_FRAG = /* glsl */ `
uniform vec3 sunDir;
uniform float forEnv;
varying vec3 vDir;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.; a *= .5; }
  return s;
}
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.);
  float toSun = max(dot(d, sunDir), 0.);
  float side = .5 + .5 * dot(normalize(d.xz + 1e-5), normalize(sunDir.xz));
  vec3 zenith = vec3(.10, .23, .48);
  vec3 mid = mix(vec3(.27, .43, .64), vec3(.52, .50, .47), side * side);
  vec3 horizon = mix(vec3(.66, .56, .50), vec3(1.10, .62, .27), side * side);
  vec3 col = mix(horizon, mid, smoothstep(0., .26, h));
  col = mix(col, zenith, smoothstep(.16, .85, h));
  // the glow around the sun, and the sun itself
  col += vec3(1., .62, .28) * (.55 * pow(toSun, 9.) + .9 * pow(toSun, 90.));
  col += vec3(1., .86, .62) * mix(30., 14., forEnv) * smoothstep(mix(.99965, .9975, forEnv), mix(.9998, .9995, forEnv), dot(d, sunDir));
  // thin high cloud, lit warm on the sun's side
  if (d.y > .015) {
    vec2 p = d.xz / (d.y + .12);
    float c = fbm(vec2(p.x * .9 + p.y * .35, p.y * 2.1 - p.x * .5) + 4.);
    c = smoothstep(.5, .86, c) * smoothstep(.015, .16, d.y);
    col = mix(col, mix(vec3(.72, .68, .70), vec3(1.25, .88, .58), side), c * .6);
  }
  if (forEnv > .5) {
    // what stands around the line: a broken skyline of buildings and trees, then the ground
    float a = atan(d.z, d.x) * 9.;
    float roof = .02 + .07 * hash(vec2(floor(a), 1.)) * step(.35, hash(vec2(floor(a), 7.)));
    vec3 town = mix(vec3(.20, .19, .18), vec3(.34, .29, .23), hash(vec2(floor(a), 3.)));
    col = mix(col, town, 1. - smoothstep(roof - .012, roof + .012, d.y));
    vec3 ground = mix(vec3(.30, .27, .23), vec3(.19, .175, .16), smoothstep(0., -.6, d.y));
    col = mix(ground, col, smoothstep(-.03, .0, d.y));
  } else col = mix(col, vec3(.68, .52, .35), 1. - smoothstep(-.02, .03, d.y)); // dissolves into the haze
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

function skyMaterial(forEnv: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: { sunDir: { value: SUN_DIR }, forEnv: { value: forEnv ? 1 : 0 }, invProj: { value: new THREE.Matrix4() }, camWorld: { value: new THREE.Matrix4() } },
    vertexShader: forEnv
      ? 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }'
      : // a full-screen triangle: each corner's direction out of the camera
        `uniform mat4 invProj, camWorld; varying vec3 vDir;
         void main() { vec4 v = invProj * vec4(position.xy, 1., 1.); vDir = mat3(camWorld) * (v.xyz / v.w); gl_Position = vec4(position.xy, 1., 1.); }`,
    fragmentShader: SKY_FRAG,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  })
}

/** The environment map the scene reflects */
export function bakeEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene()
  const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), skyMaterial(true))
  scene.add(dome)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const rt = pmrem.fromScene(scene, 0, 0.1, 100)
  pmrem.dispose()
  dome.geometry.dispose()
  dome.material.dispose()
  return rt
}

/**
 * Draws a frame. 'low' goes straight to the screen. 'high' goes through an HDR buffer with ambient
 * occlusion, the soft darkening where surfaces meet (under the train, in door grooves, round pillars).
 */
export class FrameRenderer {
  private sky = new FullScreenQuad(skyMaterial(false))
  private target: THREE.WebGLRenderTarget | null = null
  private ao: GTAOPass | null = null
  private composed: THREE.WebGLRenderTarget | null = null
  private output: OutputPass | null = null
  private w = 1
  private h = 1

  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private quality: Quality

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, quality: Quality) {
    this.renderer = renderer
    this.scene = scene
    this.camera = camera
    this.quality = quality
    renderer.autoClear = false
  }

  setQuality(q: Quality) {
    if (q === this.quality) return
    this.quality = q
    this.release()
  }

  /** Size in device pixels */
  setSize(w: number, h: number) {
    this.w = Math.max(1, Math.floor(w))
    this.h = Math.max(1, Math.floor(h))
    this.target?.setSize(this.w, this.h)
    this.composed?.setSize(this.w, this.h)
    this.ao?.setSize(this.w >> 1, this.h >> 1)
  }

  private build() {
    const depth = new THREE.DepthTexture(this.w, this.h, THREE.UnsignedIntType)
    // smoothing edges is the dearest part of a frame; on dense screens half as many samples look the same
    const samples = window.devicePixelRatio > 1 ? 2 : 4
    this.target = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, samples, depthTexture: depth })
    this.composed = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, depthBuffer: false })
    // at half size, as the shading is soft anyway;
    // given only the depth, the pass works the normals out itself: no second draw of the scene
    this.ao = new GTAOPass(this.scene, this.camera, this.w >> 1, this.h >> 1, { depthTexture: depth })
    this.ao.updateGtaoMaterial({ radius: 0.7, distanceExponent: 1.2, thickness: 0.8, scale: 1.2, samples: 10, distanceFallOff: 1 })
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 10 })
    this.ao.blendIntensity = 0.95
    this.output = new OutputPass()
    this.output.renderToScreen = true
  }

  private drawScene() {
    const m = this.sky.material as THREE.ShaderMaterial
    m.uniforms.invProj.value.copy(this.camera.projectionMatrixInverse)
    m.uniforms.camWorld.value.copy(this.camera.matrixWorld)
    this.renderer.clear()
    this.sky.render(this.renderer)
    this.renderer.render(this.scene, this.camera)
  }

  render() {
    this.camera.updateMatrixWorld()
    if (this.quality === 'low') {
      this.renderer.setRenderTarget(null)
      this.drawScene()
      return
    }
    if (!this.target) this.build()
    this.renderer.setRenderTarget(this.target)
    this.drawScene()
    this.ao!.render(this.renderer, this.composed!, this.target!, 0, false)
    this.output!.render(this.renderer, this.target!, this.composed!, 0, false)
    this.renderer.setRenderTarget(null)
  }

  private release() {
    this.target?.depthTexture?.dispose()
    this.target?.dispose()
    this.composed?.dispose()
    this.ao?.dispose()
    this.output?.dispose()
    this.target = this.composed = this.ao = this.output = null
  }

  dispose() {
    this.release()
    ;(this.sky.material as THREE.Material).dispose()
    this.sky.dispose()
  }
}
