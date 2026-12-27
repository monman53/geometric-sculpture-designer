// The sample, and random designs that hold together: every shape starts from a
// corner or an edge midpoint, which are the points shared with the neighbouring
// faces. Those stay on the face, and the others are raised or lowered.
import { holdsTogether } from './connect'
import { makeSmooth, splitSelected } from './edit'
import { type Part, type Path, type PathNode, defaultPart } from './path'
import { type Solid, facePolygon } from './solids'
import { heightAt } from './surface'
import { type SymmetryId, place, placements } from './symmetry'
import { faceTemplate, signedArea } from './template'
import { type Vec2, add, dot, len, norm, scale, sub } from './vec'

const halved = (path: Path): Path =>
  splitSelected([path], path.nodes.map((_, node) => ({ path: 0, node }))).paths[0]
const withHeights = (path: Path, height: (n: PathNode, i: number) => number): Path => ({
  ...path,
  nodes: path.nodes.map(({ h: _, ...n }, i) => {
    const h = height(n, i)
    return h ? { ...n, h } : n
  }),
})

// One looped petal. Points and handles as [out, along]: out from the centre of the face, 1 at the
// middle of the edge, and along the edge. Then the height
type Petal = [p: Vec2, h: number, into?: Vec2, out?: Vec2][]
const LOOP: Petal[] = [
  [
    [[1, 0], 0],
    [[0.507, 0.351], 0.356, [0.743, 0.358], [0.271, 0.344]],
    [[0.054, -0.028], 0.117, [0.085, 0.134], [0.03, -0.153]],
    [[0.374, -0.333], 0.342, [0.192, -0.339], [0.638, -0.324]],
  ],
  [
    [[0.749, 0], 0.094],
    [[0.496, 0.179], 0.227, [0.617, 0.183], [0.375, 0.175]],
    [[0.262, -0.016], 0.154, [0.279, 0.068], [0.25, -0.075]],
    [[0.427, -0.173], 0.22, [0.334, -0.176], [0.563, -0.168]],
  ],
]

/** Starting design: flowers of looped petals, which meet those of the next face at the edge. */
export function samplePart(sides: number): Part {
  const [a, b] = facePolygon(sides)
  const m: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] // the centre is at the origin
  // Fewer petals have to be slimmer, to leave the openings between them
  const width = { 3: 0.7, 4: 0.8 }[sides] ?? 1
  const at = ([out, along]: Vec2): Vec2 => [
    m[0] * out + (b[0] - a[0]) * along * width, m[1] * out + (b[1] - a[1]) * along * width,
  ]
  return {
    faceType: 0,
    paths: LOOP.map(petal => ({
      closed: true,
      nodes: petal.map(([p, h, into, out]) => ({
        p: at(p), ...(into && { in: at(into) }), ...(out && { out: at(out) }), ...(h && { h }),
      })),
    })),
  }
}

export function randomPart(solid: Solid, symmetry: SymmetryId, rnd: () => number = Math.random): Part {
  const sides = solid.faces[0].length
  const u = (a: number, b: number) => a + (b - a) * rnd()
  const corners = facePolygon(sides)
  const shared = (p: Vec2) => corners.some((a, i) => {
    const b = corners[(i + 1) % sides]
    return Math.hypot(p[0] - a[0], p[1] - a[1]) < 1e-6 ||
      Math.hypot(p[0] - (a[0] + b[0]) / 2, p[1] - (a[1] + b[1]) / 2) < 1e-6
  })
  // In proportion to the face. Heights are relative to the distance from the solid's centre
  const size = Math.hypot(...corners[0]) / len(solid.verts[0])
  const [frame] = placements(solid, symmetry)
  const fits = (part: Part, interlock: boolean) => {
    const reach = Math.max(...part.paths[0].nodes.map(n => len(place(frame, n.p)) * (1 + (n.h ?? 0))))
    return reach < 1.5 * len(solid.verts[0]) && holdsTogether(solid, symmetry, part, interlock)
  }
  const kind = rnd()
  for (let shape = 0; shape < 80; shape++) {
    // About one strap in seven works out; after many failures make something else
    if (kind < 0.5 && shape < 40) {
      const part: Part = { faceType: 0, paths: [strap(solid, rnd)] }
      if (fits(part, true)) return part
      continue
    }
    const petal = kind >= 0.5 && kind < 0.6
    const [outer, ...holes] = petal ? [outwardPath(sides, rnd)] : randomPaths(sides, symmetry, rnd)
    const path = outer.nodes.length < 3 ? halved(outer) : outer
    const heights = path.nodes.map(n => (shared(n.p) ? 0 : u(0.2, 1) * (rnd() < 0.25 ? -0.6 : 1)))
    const most = Math.max(...heights.map(Math.abs))
    for (let amount = (u(0.25, 0.65) * size) / most, i = 0; i < 3; i++, amount *= 0.6) {
      const raised: Part = { faceType: 0, paths: [withHeights(path, (_, k) => heights[k] * amount)] }
      // Holes follow the surface instead of shaping it
      const at = heightAt(raised)
      raised.paths.push(...holes.map(h => withHeights(h, n => at(n.p))))
      if (fits(raised, petal)) return raised
    }
  }
  return samplePart(sides)
}

/**
 * A strap that bends over an edge onto the neighbouring face, as in modular
 * origami. One end lies above and the other below the level of the faces, so
 * that straps pass over and under each other.
 */
export function strap(solid: Solid, rnd: () => number = Math.random): Path {
  const u = (a: number, b: number) => a + (b - a) * rnd()
  const frames = placements(solid, 'rotation').filter(f => f.corner === 0), f = frames[0]
  const depth = len(f.origin), R = len(solid.verts[0])
  const [a, b] = facePolygon(solid.faces[0].length).map(p => place(f, p))
  const middle = scale(add(a, b), 0.5), along = sub(b, a)
  const next = frames.slice(1).reduce((p, q) => (dot(q.n, middle) > dot(p.n, middle) ? q : p))
  const inradius = len(sub(f.origin, middle))
  /** A point s along the edge and d inwards from it, on this face or (d < 0) the next, lifted a little. */
  const node = (s: number, d: number, lift: number): PathNode => {
    const into = scale(norm(sub((d < 0 ? next : f).origin, middle)), Math.abs(d) * inradius)
    const q = add(add(middle, scale(along, s)), into)
    const t = dot(q, f.n) / depth // seen from the centre, on the plane of this face
    return { p: [dot(q, f.x) / t, dot(q, f.y) / t], h: t * (1 + lift) - 1 }
  }
  // How far onto the next face, before it turns too far away from this one
  let far = 1.3
  while (dot(add(middle, scale(sub(next.origin, middle), far)), f.n) < 0.3 * depth) far -= 0.05
  const size = Math.hypot(...facePolygon(solid.faces[0].length)[0]) / R
  const lift = u(0.1, 0.3) * size * (rnd() < 0.5 ? -1 : 1)
  // Bent sideways like a boomerang: both ends lie to one side of the middle
  const bow = u(0.25, 0.65) * (rnd() < 0.5 ? -1 : 1)
  const width = u(0.08, 0.24), slant = u(-0.2, 0.2), shift = u(-0.1, 0.1), twist = u(-0.3, 0.3)
  const root = u(0.3, 1.2), tip = -far * u(0.55, 1)
  const end = (side: number, d: number, level: number): PathNode[] => {
    const s = shift + bow / 2 + side * slant
    if (rnd() < 0.7) return [node(s, d, level)] // pointed
    const w = width * u(0.5, 1.4) * side
    return [node(s - w, d, level * (1 + twist)), node(s + w, d, level * (1 - twist))]
  }
  const over = Math.abs(lift) * u(0.1, 0.7)
  const nodes = [
    ...end(1, root, lift), node(shift - bow / 2 + width, 0, over),
    ...end(-1, tip, -lift), node(shift - bow / 2 - width, 0, over),
  ]
  // Mostly curved, else with a sharp bend; pointed ends stay pointed
  const curved = rnd() < 0.8
  const path: Path = { closed: true, nodes }
  return makeSmooth([path], nodes.flatMap((n, i) => {
    const bend = n.h === nodes.at(-1)!.h || i === nodes.length - 1
    return curved && bend || rnd() < 0.25 ? [{ path: 0, node: i }] : []
  }))[0]
}

/** A petal held by two shared points, with its tip beyond the edge of the face. */
export function outwardPath(sides: number, rnd: () => number = Math.random): Path {
  const u = (a: number, b: number) => a + (b - a) * rnd()
  const corners = facePolygon(sides), R = Math.hypot(...corners[0])
  // Even: corners, odd: edge midpoints
  const anchor = (i: number): Vec2 => {
    const p = corners[(i >> 1) % sides], q = corners[((i + 1) >> 1) % sides]
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
  }
  const first = Math.floor(u(0, 2)), step = 1 + Math.floor(u(0, 3))
  const middle = Math.PI / 2 + ((first + step / 2) * Math.PI) / sides
  const polar = (r: number, turn: number): Vec2 =>
    [r * Math.cos(middle + turn), r * Math.sin(middle + turn)]
  const width = Math.PI / sides
  const tips = rnd() < 0.7
    ? [polar(R * u(1.25, 1.9), width * u(-0.8, 0.8))]
    : [polar(R * u(1.15, 1.6), width * u(-1, -0.3)), polar(R * u(1.15, 1.6), width * u(0.3, 1))]
  const nodes: PathNode[] = [
    anchor(first), ...tips, anchor(first + step), polar(R * u(0, 0.5), width * u(-0.8, 0.8)),
  ].map(p => ({ p }))
  // Pointed or round tips, on curved or straight sides
  const curved = rnd() < 0.7, pointed = rnd() < 0.5
  const smooth = nodes.flatMap((_, node) =>
    curved && !(pointed && node >= 1 && node <= tips.length) ? [{ path: 0, node }] : [])
  return makeSmooth([{ closed: true, nodes }], smooth)[0]
}

/** Flat shapes that join up into one piece per face. */
export function randomPaths(sides: number, symmetry: SymmetryId, rnd: () => number = Math.random): Path[] {
  const u = (a: number, b: number) => a + (b - a) * rnd()
  const corners = facePolygon(sides)
  const anchors = corners.flatMap((p, i): Vec2[] => {
    const q = corners[(i + 1) % sides]
    return [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]]
  })
  const R = Math.hypot(...corners[0]), inner = Math.hypot(...anchors[1])
  const faceArea = signedArea(corners)

  /** A crescent from a to b, or a chevron. */
  const blade = (a: Vec2, b: Vec2): Path => {
    const e = [b[0] - a[0], b[1] - a[1]]
    const at = (along: number, side: number): Vec2 =>
      [a[0] + e[0] * along - e[1] * side, a[1] + e[1] * along + e[0] * side]
    const flip = rnd() < 0.5 ? -1 : 1, t = u(0.35, 0.75) * flip, s = t - u(0.2, 0.4) * flip
    if (rnd() < 0.25) return { closed: true, nodes: [a, at(0.5, s * 0.8), b, at(0.5, t * 0.8)].map(p => ({ p })) }
    return {
      closed: true,
      nodes: [
        { p: a, in: at(u(0.1, 0.5), t * u(0.5, 1.3)), out: at(u(0.1, 0.5), s * u(0.5, 1.3)) },
        { p: b, in: at(u(0.5, 0.9), s * u(0.5, 1.3)), out: at(u(0.5, 0.9), t * u(0.5, 1.3)) },
      ],
    }
  }
  /** An anchor and a few points around a centre, with corners or curves. */
  const blob = (a: Vec2): Path => {
    const k = u(0.2, 0.6), c: Vec2 = [a[0] * k, a[1] * k]
    const start = Math.atan2(a[1] - c[1], a[0] - c[0]), reach = Math.hypot(a[0] - c[0], a[1] - c[1])
    const n = 3 + Math.floor(u(0, 3))
    const nodes: PathNode[] = [{ p: a }]
    for (let i = 1; i < n; i++) {
      const angle = start + (2 * Math.PI * (i + u(-0.25, 0.25))) / n, r = reach * u(0.3, 1.1)
      nodes.push({ p: [c[0] + r * Math.cos(angle), c[1] + r * Math.sin(angle)] })
    }
    const curved = rnd() < 0.6
    const path: Path = { closed: true, nodes }
    return makeSmooth([path], nodes.flatMap((_, node) =>
      node && (curved || rnd() < 0.2) ? [{ path: 0, node }] : []))[0]
  }
  const shrink = (path: Path, k: number): Path => {
    const n = path.nodes.length
    const c = [0, 1].map(i => path.nodes.reduce((s, v) => s + v.p[i], 0) / n)
    const f = (v: Vec2): Vec2 => [c[0] + (v[0] - c[0]) * k, c[1] + (v[1] - c[1]) * k]
    return { ...path, nodes: path.nodes.map(v => ({ p: f(v.p), ...(v.in && { in: f(v.in) }), ...(v.out && { out: f(v.out) }) })) }
  }

  for (let attempt = 0; attempt < 80; attempt++) {
    const first = Math.floor(u(0, 2)), a = anchors[first]
    const kind = rnd()
    const paths: Path[] = []
    if (kind < 0.45) paths.push(blade(a, anchors[(first + 1 + Math.floor(u(0, sides))) % anchors.length]))
    else if (kind < 0.8) {
      const r = inner * u(0.1, 0.6), angle = u(0, 2 * Math.PI)
      paths.push(blade(a, [r * Math.cos(angle), r * Math.sin(angle)]))
    } else {
      paths.push(blob(a))
      if (rnd() < 0.4) paths.push(shrink(paths[0], u(0.35, 0.6)))
    }
    const { outlines, pieces } = faceTemplate(paths, sides, symmetry)
    const share = outlines.reduce((s, r) => s + signedArea(r), 0) / faceArea
    const far = outlines.some(o => o.some(p => Math.hypot(...p) > R * 1.3))
    if (pieces === 1 && share > 0.12 && share < 0.7 && !far) return paths
  }
  return defaultPart(sides).paths
}
