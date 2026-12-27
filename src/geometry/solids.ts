// The five Platonic solids, centred at the origin with edge length 1.
import { type Vec2, type Vec3, centroid, cross, dot, len, norm, scale, sub } from './vec'

export type SolidId = 'tetra' | 'cube' | 'octa' | 'dodeca' | 'icosa'

export interface Solid {
  verts: Vec3[]
  faces: number[][] // counter-clockwise seen from outside
}

const PHI = (1 + Math.sqrt(5)) / 2

const signed = (v: Vec3): Vec3[] => {
  const out = new Map<string, Vec3>()
  for (const a of [1, -1]) for (const b of [1, -1]) for (const c of [1, -1]) {
    const p: Vec3 = [v[0] * a || 0, v[1] * b || 0, v[2] * c || 0]
    out.set(p.join(), p)
  }
  return [...out.values()]
}
const cyclic = ([x, y, z]: Vec3): Vec3[] =>
  [[x, y, z], [y, z, x], [z, x, y]].flatMap(v => signed(v as Vec3))

const TETRA: Vec3[] = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]]
const CUBE = signed([1, 1, 1])
const OCTA = cyclic([1, 0, 0])
const DODECA = [...CUBE, ...cyclic([0, 1 / PHI, PHI])]
const ICOSA = cyclic([0, PHI, 1]) // oriented as the dual of DODECA

// Each solid's face normals are the vertices of its dual.
const SOURCES: Record<SolidId, { verts: Vec3[]; normals: Vec3[] }> = {
  tetra: { verts: TETRA, normals: TETRA.map(v => scale(v, -1)) },
  cube: { verts: CUBE, normals: OCTA },
  octa: { verts: OCTA, normals: CUBE },
  dodeca: { verts: DODECA, normals: ICOSA },
  icosa: { verts: ICOSA, normals: DODECA },
}

function build({ verts, normals }: { verts: Vec3[]; normals: Vec3[] }): Solid {
  const faces = normals.map(n => {
    const max = Math.max(...verts.map(v => dot(v, n)))
    const ring = verts.map((_, i) => i).filter(i => dot(verts[i], n) > max - 1e-6)
    const c = centroid(ring.map(i => verts[i]))
    const x = norm(sub(verts[ring[0]], c))
    const y = cross(norm(n), x)
    const angle = (i: number) => {
      const d = sub(verts[i], c)
      return Math.atan2(dot(d, y), dot(d, x))
    }
    return ring.sort((a, b) => angle(a) - angle(b))
  })
  const edge = len(sub(verts[faces[0][0]], verts[faces[0][1]]))
  return { verts: verts.map(v => scale(v, 1 / edge)), faces }
}

const cache = new Map<SolidId, Solid>()
export function getSolid(id: SolidId): Solid {
  let s = cache.get(id)
  if (!s) cache.set(id, (s = build(SOURCES[id])))
  return s
}

/** Corners of a regular n-gon with edge length 1, counter-clockwise, corner 0 at the top. */
export function facePolygon(n: number): Vec2[] {
  const r = 0.5 / Math.sin(Math.PI / n)
  return Array.from({ length: n }, (_, i) => {
    const a = Math.PI / 2 + (2 * Math.PI * i) / n
    return [r * Math.cos(a), r * Math.sin(a)]
  })
}
