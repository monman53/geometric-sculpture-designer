// The editable document and its conversion to polygons and triangles.
import libtess from 'libtess'
import { type SolidId, facePolygon } from './solids'
import { type SymmetryId } from './symmetry'
import { type Vec2 } from './vec'

/** Handles are absolute positions. No handles on either side means a straight segment. */
export interface PathNode { p: Vec2; in?: Vec2; out?: Vec2; h?: number } // h: see surface.ts
export interface Path { closed: boolean; nodes: PathNode[] }
/** A point inside the piece that holds it at a height. */
export interface Lift { p: Vec2; h: number }
export interface Part {
  faceType: number
  paths: Path[]
  lifts?: Lift[]
}
export interface Doc {
  version: 1
  solid: SolidId
  symmetry: SymmetryId
  parts: Part[] // one per kind of face; Platonic solids have exactly one
}

/** Consecutive node pairs, including the closing one. */
export function segments(path: Path): [PathNode, PathNode][] {
  const { nodes, closed } = path
  const count = closed ? nodes.length : nodes.length - 1
  return Array.from({ length: Math.max(count, 0) }, (_, i) => [nodes[i], nodes[(i + 1) % nodes.length]])
}

/** Position on the segment from a to b. Straight segments are linear in t. */
export function bezierAt(a: PathNode, b: PathNode, t: number): Vec2 {
  const u = 1 - t
  if (!a.out && !b.in) return [u * a.p[0] + t * b.p[0], u * a.p[1] + t * b.p[1]]
  const c1 = a.out ?? a.p, c2 = b.in ?? b.p
  const k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t
  return [
    k0 * a.p[0] + k1 * c1[0] + k2 * c2[0] + k3 * b.p[0],
    k0 * a.p[1] + k1 * c1[1] + k2 * c2[1] + k3 * b.p[1],
  ]
}

const BEZIER_STEPS = 24

export function flatten(path: Path, steps = BEZIER_STEPS): Vec2[] {
  if (!path.nodes.length) return []
  const out: Vec2[] = [path.nodes[0].p]
  for (const [a, b] of segments(path)) {
    if (a.out || b.in) {
      for (let i = 1; i < steps; i++) out.push(bezierAt(a, b, i / steps))
    }
    out.push(b.p)
  }
  if (path.closed) out.pop()
  return out
}

export function toSvgPath(path: Path): string {
  if (!path.nodes.length) return ''
  let d = `M${path.nodes[0].p}`
  for (const [a, b] of segments(path)) {
    d += a.out || b.in ? `C${a.out ?? a.p} ${b.in ?? b.p} ${b.p}` : `L${b.p}`
  }
  return path.closed ? d + 'Z' : d
}

export interface Triangles { points: Vec2[]; index: number[] } // counter-clockwise
export interface Filled extends Triangles { outlines: Vec2[][] } // counter-clockwise, holes clockwise

/** Fill closed outlines, which may be nested or cross themselves and each other. */
export function fill(rings: Vec2[][], rule: 'odd' | 'positive', outlines = true): Filled {
  const out: Filled = { points: [], index: [], outlines: [] }
  const ids = new Map<Vec2, number>()
  const { gluEnum, windingRule } = libtess
  const run = (boundary: boolean) => {
    const tess = new libtess.GluTesselator()
    tess.gluTessProperty(gluEnum.GLU_TESS_WINDING_RULE,
      rule === 'odd' ? windingRule.GLU_TESS_WINDING_ODD : windingRule.GLU_TESS_WINDING_POSITIVE)
    tess.gluTessCallback(gluEnum.GLU_TESS_COMBINE, (c: number[]): Vec2 => [c[0], c[1]])
    if (boundary) {
      tess.gluTessProperty(gluEnum.GLU_TESS_BOUNDARY_ONLY, true)
      tess.gluTessCallback(gluEnum.GLU_TESS_BEGIN, () => { out.outlines.push([]) })
      tess.gluTessCallback(gluEnum.GLU_TESS_VERTEX, (p: Vec2) => { out.outlines.at(-1)!.push(p) })
    } else {
      tess.gluTessCallback(gluEnum.GLU_TESS_VERTEX, (p: Vec2) => {
        let id = ids.get(p)
        if (id === undefined) ids.set(p, (id = out.points.push(p) - 1))
        out.index.push(id)
      })
      // Having this callback makes libtess emit plain triangles only, no fans or strips
      tess.gluTessCallback(gluEnum.GLU_TESS_EDGE_FLAG, () => {})
    }
    tess.gluTessNormal(0, 0, 1)
    tess.gluTessBeginPolygon(null)
    for (const ring of rings) {
      tess.gluTessBeginContour()
      for (const p of ring) tess.gluTessVertex([p[0], p[1], 0], p)
      tess.gluTessEndContour()
    }
    tess.gluTessEndPolygon()
  }
  run(false)
  if (outlines) run(true)
  return out
}

/** Triangles for the closed paths, by the even-odd rule. */
export const triangulate = (paths: Path[]): Triangles =>
  fill(paths.filter(p => p.closed).map(p => flatten(p)), 'odd', false)

/** Starting shape: a curved blade between two neighbouring corners of an n-gon. */
export function defaultPart(sides: number): Part {
  const [a, b] = facePolygon(sides)
  const e: Vec2 = [b[0] - a[0], b[1] - a[1]] // along the edge
  const d: Vec2 = [-e[1], e[0]] // into the face
  const at = (o: Vec2, along: number, inward: number): Vec2 =>
    [o[0] + e[0] * along + d[0] * inward, o[1] + e[1] * along + d[1] * inward]
  return {
    faceType: 0,
    paths: [{
      closed: true,
      nodes: [
        { p: a, in: at(a, 0.35, 0.5), out: at(a, 0.3, 0.12) },
        { p: b, in: at(b, -0.3, 0.12), out: at(b, -0.15, 0.2) },
      ],
    }],
  }
}
