// Ways to distribute the design of face 0 over the whole solid.
//
// Platonic solids are flag-transitive: every symmetry is determined by where
// it sends (face 0, corner 0) and whether it mirrors. So the copies can be
// listed directly as local frames, one per (face, corner[, mirrored]).
import { type Solid } from './solids'
import { type Vec2, type Vec3, add, centroid, cross, norm, scale, sub } from './vec'

export type SymmetryId = 'rotation' | 'mirror'

export interface Placement {
  face: number
  corner: number
  mirrored: boolean
  origin: Vec3 // face centre
  x: Vec3
  y: Vec3 // towards the corner
  n: Vec3 // outward normal
}

export function placements(solid: Solid, symmetry: SymmetryId): Placement[] {
  const out: Placement[] = []
  solid.faces.forEach((ring, face) => {
    const pts = ring.map(i => solid.verts[i])
    const origin = centroid(pts)
    const n = norm(origin)
    pts.forEach((p, corner) => {
      const y = norm(sub(p, origin))
      const x = cross(y, n)
      out.push({ face, corner, mirrored: false, origin, x, y, n })
      if (symmetry === 'mirror') {
        out.push({ face, corner, mirrored: true, origin, x: scale(x, -1), y, n })
      }
    })
  })
  return out
}

/** Face-local (x, y, height above the face) to 3D. */
export const place = (p: Placement, [x, y]: Vec2, z = 0): Vec3 =>
  add(add(p.origin, scale(p.x, x)), add(scale(p.y, y), scale(p.n, z)))

/** The same copies within the 2D face, as SVG-style matrices [a b c d e f]. */
export function faceCopies(sides: number, symmetry: SymmetryId): number[][] {
  const out: number[][] = []
  for (let i = 0; i < sides; i++) {
    const a = (2 * Math.PI * i) / sides
    const c = Math.cos(a), s = Math.sin(a)
    out.push([c, s, -s, c, 0, 0])
    if (symmetry === 'mirror') out.push([-c, -s, -s, c, 0, 0])
  }
  return out
}
