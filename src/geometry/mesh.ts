import { insideRings } from './connect'
import { type Doc, type Part, type Triangles, fill, flatten } from './path'
import { type Solid, getSolid } from './solids'
import { isRaised, partField } from './surface'
import { place, placements } from './symmetry'
import { type Vec2, type Vec3, add, cross, dot, len, norm, scale, sub } from './vec'

export interface Mesh {
  position: Float32Array
  normal: Float32Array
  index: Uint32Array
}

/** The part of a ring on one side of a line, by the usual clipping of polygons. */
function clip(ring: Vec2[], axis: 0 | 1, at: number, keepAbove: boolean): Vec2[] {
  const out: Vec2[] = []
  const inside = (p: Vec2) => (keepAbove ? p[axis] >= at : p[axis] <= at)
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]
    if (inside(p)) out.push(p)
    if (inside(p) === inside(q)) return
    // Always from the same end, so that both sides of the line get the same point
    const [u, v] = p[axis] < q[axis] ? [p, q] : [q, p]
    const t = (at - u[axis]) / (v[axis] - u[axis]), other = u[1 - axis] + (v[1 - axis] - u[1 - axis]) * t
    out.push(axis ? [other, at] : [at, other])
  })
  return out
}

/** Fill rings by the even-odd rule, with extra points where the given lines cross. */
export function gridMesh(rings: Vec2[][], xs: number[], ys: number[]): Triangles {
  const out: Triangles = { points: [], index: [] }
  const ids = new Map<string, number>()
  const id = (p: Vec2) => {
    const key = `${Math.round(p[0] * 1e8)},${Math.round(p[1] * 1e8)}`
    let i = ids.get(key)
    if (i === undefined) ids.set(key, (i = out.points.push(p) - 1))
    return i
  }
  const slab = (from: Vec2[][], axis: 0 | 1, a: number, b: number) =>
    from.map(r => clip(clip(r, axis, a, true), axis, b, false)).filter(r => r.length > 2)
  for (let i = 0; i + 1 < xs.length; i++) {
    const column = slab(rings, 0, xs[i], xs[i + 1])
    for (let j = 0; column.length && j + 1 < ys.length; j++) {
      const cell = slab(column, 1, ys[j], ys[j + 1])
      if (!cell.length) continue
      const { points, index } = fill(cell, 'odd', false)
      const local = points.map(id)
      for (let k = 0; k < index.length; k += 3) {
        const [a, b, c] = [local[index[k]], local[index[k + 1]], local[index[k + 2]]]
        if (a !== b && b !== c && c !== a) out.index.push(a, b, c)
      }
    }
  }
  return out
}

// How closely triangles follow a raised piece. Few triangles matter: there are
// up to 120 copies, drawn once more for every light that casts shadows.
const STEPS = 24 // per curve of the outline
const LONGEST = 0.2, SHORTEST = 0.02 // between grid lines
const DEVIATION = 0.001 // from the surface, well below a pixel
const TURN = Math.cos((7 * Math.PI) / 180) // between the normals at both ends

/** Grid lines across the rings, closer together where the surface bends. */
function gridLines(rings: Vec2[][], axis: 0 | 1, bent: (a: Vec2, b: Vec2) => boolean): number[] {
  const all = rings.flat(), inside = insideRings(rings)
  const range = (k: number) => [Math.min(...all.map(p => p[k])), Math.max(...all.map(p => p[k]))]
  const [lo, hi] = range(axis), [from, to] = range(1 - axis)
  const across = Array.from({ length: 12 }, (_, i) => from + ((to - from) * (i + 0.5)) / 12)
  const at = (u: number, v: number): Vec2 => (axis ? [v, u] : [u, v])
  const divide = (a: number, b: number): number[] => {
    const m = (a + b) / 2
    const split = b - a > LONGEST || (b - a > 2 * SHORTEST && (
      across.some(v => inside(at(m, v)) && bent(at(a, v), at(b, v))) ||
      all.some(p => p[axis] >= a && p[axis] <= b && bent(at(a, p[1 - axis]), at(b, p[1 - axis])))))
    return split ? [...divide(a, m), ...divide(m, b)] : [b]
  }
  return [lo, ...divide(lo, hi)]
}

/** Edges that belong to one triangle only: the outline, as pairs of points. */
export function boundary(index: number[]): number[] {
  const open = new Map<number, [number, number]>()
  for (let i = 0; i < index.length; i++) {
    const a = index[i], b = index[i % 3 === 2 ? i - 2 : i + 1]
    const key = Math.min(a, b) * 2 ** 26 + Math.max(a, b)
    if (!open.delete(key)) open.set(key, [a, b])
  }
  return [...open.values()].flat()
}

export interface Piece { position: Float32Array; normal: Float32Array; index: number[] }

/** One piece in the frame of its face: x, y, and the height above the face. */
export function buildPiece(part: Part, depth: number): Piece {
  const field = partField(part)
  const surface = (p: Vec2): { at: Vec3; n: Vec3 } => {
    const { scale: s, grad: [gx, gy] } = field(p)
    return {
      at: [p[0] * s, p[1] * s, depth * (s - 1)],
      n: norm([s * gx * depth, s * gy * depth, 1 - s * (gx * p[0] + gy * p[1])]),
    }
  }
  const bent = (a: Vec2, b: Vec2) => {
    const u = surface(a), v = surface(b)
    if (dot(u.n, v.n) < TURN) return true
    const m = surface([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]).at
    // Distance from the straight edge: sliding along it does no harm
    const e = sub(v.at, u.at)
    return len(cross(sub(m, u.at), e)) > DEVIATION * len(e)
  }
  const rings = part.paths.filter(p => p.closed).map(p => flatten(p, isRaised(part) ? STEPS : undefined))
  const { points, index } = isRaised(part)
    ? gridMesh(rings, gridLines(rings, 0, bent), gridLines(rings, 1, bent))
    : fill(rings, 'odd', false)
  const position = new Float32Array(points.length * 3), normal = new Float32Array(points.length * 3)
  points.forEach((p, i) => {
    const { at, n } = surface(p)
    position.set(at, i * 3)
    normal.set(n, i * 3)
  })
  return { position, normal, index }
}

/** Distance from the centre of a solid to its faces. */
export const faceDepth = (solid: Solid) => len(placements(solid, 'rotation')[0].origin)

/** Every copy of the design on every face, as one mesh. The preview lets the GPU do this. */
export function buildDesignMesh(doc: Doc): Mesh {
  const solid = getSolid(doc.solid), copies = placements(solid, doc.symmetry)
  const piece = buildPiece(doc.parts[0], faceDepth(solid))
  const nv = piece.position.length / 3, ni = piece.index.length
  const mesh: Mesh = {
    position: new Float32Array(copies.length * nv * 3),
    normal: new Float32Array(copies.length * nv * 3),
    index: new Uint32Array(copies.length * ni),
  }
  copies.forEach((c, k) => {
    const v0 = k * nv
    for (let i = 0; i < nv; i++) {
      const [x, y, z] = piece.position.subarray(i * 3), n = piece.normal.subarray(i * 3)
      mesh.position.set(place(c, [x, y], z), (v0 + i) * 3)
      mesh.normal.set(add(add(scale(c.x, n[0]), scale(c.y, n[1])), scale(c.n, n[2])), (v0 + i) * 3)
    }
    for (let i = 0; i < ni; i += 3) {
      const [a, b, d] = piece.index.slice(i, i + 3)
      // Mirroring flips the winding; swap back so front faces stay outward
      mesh.index.set(c.mirrored ? [v0 + a, v0 + d, v0 + b] : [v0 + a, v0 + b, v0 + d], k * ni + i)
    }
  })
  return mesh
}
