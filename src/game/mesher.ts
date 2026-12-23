import * as THREE from 'three'

export type V3 = [number, number, number]
/** A point, its texture coordinates and (if known) its normal */
export interface Pt {
  p: V3
  uv?: [number, number]
  n?: V3
}

export const smooth = (t: number) => {
  t = Math.max(0, Math.min(1, t))
  return t * t * (3 - 2 * t)
}
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Collects surfaces for one material into one geometry */
export class Mesher {
  private P: number[] = []
  private N: number[] = []
  private U: number[] = []
  private I: number[] = []
  private C: number[] = []
  private rgb: V3 = [1, 1, 1]

  /** The colour of whatever is added next, for materials that take their colours from the vertices */
  tint(color: string) {
    this.rgb = new THREE.Color(color).toArray() as V3
    return this
  }

  /**
   * A grid of (nu + 1) × (nv + 1) points. It is wound to face `out` (a direction, judged at the grid's
   * own points), so callers needn't think about which way round they run.
   */
  grid(nu: number, nv: number, at: (i: number, j: number) => Pt, out: (p: V3) => V3) {
    const base = this.P.length / 3
    const p: V3[] = []
    const given: (V3 | undefined)[] = []
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const v = at(i, j)
        p.push(v.p)
        given.push(v.n)
        this.U.push(...(v.uv ?? [v.p[0], v.p[1]]))
      }
    const n = p.map(() => new THREE.Vector3())
    const tris: number[] = []
    const e1 = new THREE.Vector3()
    const e2 = new THREE.Vector3()
    let facing = 0
    const tri = (a: number, b: number, c: number) => {
      e1.set(p[b][0] - p[a][0], p[b][1] - p[a][1], p[b][2] - p[a][2])
      e2.set(p[c][0] - p[a][0], p[c][1] - p[a][1], p[c][2] - p[a][2])
      e1.cross(e2)
      if (e1.lengthSq() < 1e-16) return
      const o = out(p[a])
      facing += e1.x * o[0] + e1.y * o[1] + e1.z * o[2]
      for (const k of [a, b, c]) n[k].add(e1)
      tris.push(a, b, c)
    }
    const w = nu + 1
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = j * w + i
        tri(a, a + 1, a + w + 1)
        tri(a, a + w + 1, a + w)
      }
    const flip = facing < 0
    n.forEach((v, k) => {
      v.normalize()
      if (flip) v.negate()
      const g = given[k]
      this.P.push(...p[k])
      this.C.push(...this.rgb)
      this.N.push(...(g ?? [v.x, v.y, v.z]))
    })
    for (let t = 0; t < tris.length; t += 3) this.I.push(base + tris[t], base + tris[t + (flip ? 2 : 1)], base + tris[t + (flip ? 1 : 2)])
    return this
  }

  /** Any three.js geometry, moved to (x, y, z) */
  add(g: THREE.BufferGeometry, x = 0, y = 0, z = 0) {
    const base = this.P.length / 3
    const pos = g.getAttribute('position')
    const nor = g.getAttribute('normal')
    const uv = g.getAttribute('uv')
    for (let i = 0; i < pos.count; i++) {
      this.P.push(pos.getX(i) + x, pos.getY(i) + y, pos.getZ(i) + z)
      this.C.push(...this.rgb)
      this.N.push(nor.getX(i), nor.getY(i), nor.getZ(i))
      this.U.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0)
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.I.push(base + g.index.getX(i))
    else for (let i = 0; i < pos.count; i++) this.I.push(base + i)
    g.dispose()
    return this
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number) {
    return this.add(new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w / 2)), 1, 1), x, y, z)
  }

  /** A round bar through some points */
  tube(pts: V3[], r: number, sides = 8) {
    const c = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)), false, 'catmullrom', 0.1)
    return this.add(new THREE.TubeGeometry(c, Math.max(2, (pts.length - 1) * 5), r, sides))
  }

  get empty() {
    return this.I.length === 0
  }

  geometry(colors = false) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2))
    if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3))
    g.setIndex(this.I)
    return g
  }
}
