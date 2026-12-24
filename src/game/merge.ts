import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const PLAIN = 'normal,position,uv'

/**
 * Joins still meshes that share a material into one mesh each, so they cost one draw call between them.
 * They are joined within stretches of `cell` metres along z, so that what is out of view can still be
 * hidden. Anything that moves, or whose parents move, must be left out of `meshes`.
 */
export function mergeStatic(owner: THREE.Object3D, meshes: THREE.Mesh[], cell = Infinity) {
  owner.updateWorldMatrix(true, true)
  const toOwner = owner.matrixWorld.clone().invert()
  const m4 = new THREE.Matrix4()
  const at = new THREE.Vector3()
  const sets = new Map<string, { o: THREE.Mesh; m: THREE.Matrix4 }[]>()
  for (const o of meshes) {
    if (o instanceof THREE.InstancedMesh || Array.isArray(o.material) || o.children.length || !o.visible) continue
    // see-through things are drawn from back to front, each in its own turn
    if (o.material.transparent || Object.keys(o.geometry.attributes).sort().join() !== PLAIN || o.geometry.groups.length > 6) continue
    m4.multiplyMatrices(toOwner, o.matrixWorld)
    if (m4.determinant() <= 0) continue // mirrored: its triangles would turn inside out
    const stretch = Number.isFinite(cell) ? Math.floor(at.setFromMatrixPosition(m4).z / cell) : 0
    const key = [o.material.uuid, stretch, o.castShadow, o.receiveShadow, o.renderOrder, !!o.geometry.index].join()
    const list = sets.get(key)
    if (list) list.push({ o, m: m4.clone() })
    else sets.set(key, [{ o, m: m4.clone() }])
  }
  for (const set of sets.values()) {
    if (set.length < 2) continue
    const parts = set.map(({ o, m }) => o.geometry.clone().applyMatrix4(m))
    const geo = mergeGeometries(parts)
    if (!geo) continue
    const first = set[0].o
    const joined = new THREE.Mesh(geo, first.material)
    joined.castShadow = first.castShadow
    joined.receiveShadow = first.receiveShadow
    joined.renderOrder = first.renderOrder
    owner.add(joined)
    for (const { o } of set) o.removeFromParent()
  }
}

/** The meshes under an object, leaving out whole branches in `skip` */
export function meshesUnder(o: THREE.Object3D, skip: Set<THREE.Object3D>, out: THREE.Mesh[] = []) {
  if (skip.has(o)) return out
  if (o instanceof THREE.Mesh) out.push(o)
  for (const c of o.children) meshesUnder(c, skip, out)
  return out
}
