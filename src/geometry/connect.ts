// Does the finished object hold together in one piece?
import { type Part, flatten } from './path'
import { type Solid } from './solids'
import { partField } from './surface'
import { type Placement, type SymmetryId, place, placements } from './symmetry'
import { type Vec2, type Vec3, add, dot, len, scale, sub } from './vec'

const GRID = 40

/** Inside rings, by the even-odd rule. */
export function insideRings(rings: Vec2[][]): (p: Vec2) => boolean {
  const edges = rings
    .flatMap(r => r.map((a, i): [Vec2, Vec2] => [a, r[(i + 1) % r.length]]))
  return ([x, y]) => edges.reduce((odd, [a, b]) =>
    (a[1] > y) !== (b[1] > y) && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) ? !odd : odd, false)
}

const key = (v: Vec3) => v.map(x => Math.round(x * 1e5) + 0).join()
/** The outline points of one copy. */
const nodesOf = (part: Part, copy: Placement) => part.paths.filter(p => p.closed)
  .flatMap(p => p.nodes.map(n => scale(place(copy, n.p), 1 + (n.h ?? 0))))

/** Where outline points of the first copy meet those of others, in the frame of its face. */
export function contactPoints(solid: Solid, symmetry: SymmetryId, part: Part): Vec3[] {
  const [first, ...others] = placements(solid, symmetry)
  // By distance: points out of a link are rounded, and may do so to either side
  const near = (v: Vec3) => (w: Vec3) => Math.abs(v[0] - w[0]) < 1e-5 && len(sub(v, w)) < 1e-5
  const taken = others.flatMap(c => nodesOf(part, c))
  const own = nodesOf(part, first).filter((v, i, all) => all.findIndex(near(v)) === i)
  return own.filter(v => taken.some(near(v))).map(v => {
    const d = sub(v, first.origin)
    return [dot(d, first.x), dot(d, first.y), dot(d, first.n)]
  })
}

/**
 * Copies count as connected where outline points of both meet, or where they
 * pass through each other. With `interlock`, some of the latter must belong to
 * different faces. The drawn piece itself must be connected.
 */
export function holdsTogether(solid: Solid, symmetry: SymmetryId, part: Part, interlock = false): boolean {
  const copies = placements(solid, symmetry)
  const paths = part.paths.filter(p => p.closed)
  if (!paths.length) return false
  const touching = new Set<number>() // copies connected to the first one

  // Outline points in the same place
  const at = (k: number) => nodesOf(part, copies[k])
  const own = new Set(at(0).map(key))
  copies.forEach((_, k) => { if (k && at(k).some(v => own.has(key(v)))) touching.add(k) })

  // Crossing: along rays from the centre, one is farther out here and nearer next to here
  const inside = insideRings(paths.map(p => flatten(p))), field = partField(part)
  const all = paths.flatMap(p => flatten(p))
  const lo = [0, 1].map(i => Math.min(...all.map(p => p[i]))), hi = [0, 1].map(i => Math.max(...all.map(p => p[i])))
  const cells = Array.from({ length: GRID * GRID }, (_, i) => {
    const p: Vec2 = [
      lo[0] + ((hi[0] - lo[0]) * ((i % GRID) + 0.5)) / GRID,
      lo[1] + ((hi[1] - lo[1]) * (Math.floor(i / GRID) + 0.5)) / GRID,
    ]
    return inside(p) ? { at: place(copies[0], p), scale: field(p).scale } : undefined
  })
  const depth = len(copies[0].origin)
  let interlocked = false
  copies.forEach((c, k) => {
    if (!k) return
    const above = cells.map(cell => {
      if (!cell) return
      const t = dot(cell.at, c.n) / depth
      if (t < 1e-6) return
      const q: Vec2 = [dot(cell.at, c.x) / t, dot(cell.at, c.y) / t]
      if (q[0] < lo[0] || q[0] > hi[0] || q[1] < lo[1] || q[1] > hi[1] || !inside(q)) return
      return cell.scale - field(q).scale / t
    })
    const meet = above.some((v, i) => v !== undefined && (Math.abs(v) < 1e-9 ||
      [i % GRID ? i - 1 : -1, i - GRID].some(j => j >= 0 && above[j] !== undefined && above[j]! * v < 0)))
    if (!meet) return
    touching.add(k)
    if (c.face !== 0) interlocked = true
  })
  if (interlock && !interlocked) return false

  // Every copy has the same neighbours, seen from its own frame. Follow them.
  const probe: Vec2 = [0.123, 0.234]
  const index = new Map(copies.map((c, i) => [key(place(c, probe)), i]))
  const frame = copies[0]
  const local = [...touching].map((k): Vec3 => {
    const v = sub(place(copies[k], probe), frame.origin)
    return [dot(v, frame.x), dot(v, frame.y), dot(v, frame.n)]
  })
  const seen = new Set([0]), queue = [0]
  while (queue.length) {
    const c = copies[queue.pop()!]
    for (const [x, y, z] of local) {
      const next = index.get(key(add(place(c, [x, y]), scale(c.n, z))))
      if (next !== undefined && !seen.has(next)) { seen.add(next); queue.push(next) }
    }
  }
  return seen.size === copies.length
}
