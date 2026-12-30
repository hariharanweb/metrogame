import type * as THREE from 'three'

/**
 * Weathering: what use and the open air do to paint and steel. Worked out in the shader from where on the
 * vehicle a point is (its own axes: y up from the rail or the water), so it costs no textures and no two
 * panels look the same.
 *
 * 'body': road dust thrown up from below, faint runs down the sides from the gutters, soot on the roof.
 * 'under': the brown brake dust that covers everything below the floor.
 * 'hull': the scum and salt left along a boat's waterline, and runs down from the deck.
 */
export type Wear = 'body' | 'under' | 'hull'

const NOISE = /* glsl */ `
varying vec3 vWear;
float wearHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float wearNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(wearHash(i), wearHash(i + vec2(1, 0)), f.x), mix(wearHash(i + vec2(0, 1)), wearHash(i + vec2(1, 1)), f.x), f.y);
}
`

/** Each sets `wear` (0 … 1, how covered) and `soil` (with what); `along` runs the length of the vehicle, `y` is the height */
const KINDS: Record<Wear, string> = {
  body: /* glsl */ `
    float runs = smoothstep(.62, .95, wearNoise(vec2(along * 7., y * .5))) * smoothstep(1.1, 3.2, y);
    float low = smoothstep(2.05, .95, y) * (.35 + .65 * blotch);
    float roof = smoothstep(3.66, 3.86, y) * (.45 + .55 * blotch);
    wear = clamp(low * .42 + runs * .13 + roof * .4 + blotch * .06, 0., .7);
    soil = mix(vec3(.21, .16, .11), vec3(.12, .115, .11), roof);`,
  under: /* glsl */ `
    wear = .16 + .34 * blotch;
    soil = vec3(.115, .1, .085);`,
  hull: /* glsl */ `
    float runs = smoothstep(.66, .95, wearNoise(vec2(along * 5., y * .6))) * smoothstep(-.3, .9, y);
    float line = smoothstep(.22 + .16 * blotch, -.12, y);
    wear = clamp(line * .62 + runs * .16 + blotch * .05, 0., .75);
    soil = mix(vec3(.24, .2, .15), vec3(.13, .14, .07), line);`,
}

/** Weathers a material. (A clone of it doesn't inherit this: weather the clone too) */
export function weather<T extends THREE.MeshStandardMaterial>(m: T, kind: Wear, along: 'x' | 'z' = 'x'): T {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWear;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWear = position;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${NOISE}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
  float wear; vec3 soil;
  {
    float along = vWear.${along}, y = vWear.y;
    vec2 at = vec2(along, y + vWear.${along === 'x' ? 'z' : 'x'} * .7);
    float blotch = .6 * wearNoise(at * 1.3) + .4 * wearNoise(at * 5.1);
    ${KINDS[kind]}
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, soil, wear);`,
      )
      // dirt is dull, and hides the shine of the metal under it
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .95, wear);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1. - wear;')
  }
  m.customProgramCacheKey = () => `wear-${kind}-${along}`
  return m
}
