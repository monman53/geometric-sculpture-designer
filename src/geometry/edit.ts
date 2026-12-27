// Editing operations on paths. All of them return new arrays and leave the input alone.
import { type Path, type PathNode, bezierAt, segments } from './path'
import { type Vec2 } from './vec'

export interface Ref { path: number; node: number }
export interface Edit { paths: Path[]; sel: Ref[] }

const EPS = 1e-6
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1])
const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
/** A node with only the handles that exist. */
const node = (p: Vec2, hIn?: Vec2, hOut?: Vec2, h?: number): PathNode =>
  ({ p, ...(hIn && { in: hIn }), ...(hOut && { out: hOut }), ...(h && { h }) })

export const hasRef = (sel: Ref[], path: number, n: number) =>
  sel.some(r => r.path === path && r.node === n)
export const isEndpoint = (path: Path, n: number) =>
  !path.closed && (n === 0 || n === path.nodes.length - 1)

/** Both handles exist and point in opposite directions. */
export function isSmooth({ p, in: i, out: o }: PathNode): boolean {
  if (!i || !o) return false
  const a = [i[0] - p[0], i[1] - p[1]], b = [o[0] - p[0], o[1] - p[1]]
  const l = Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1])
  return l > 0 && (a[0] * b[0] + a[1] * b[1]) / l < -0.9999
}

type HeightAt = (p: Vec2) => number

/** Add a node on a segment without changing the shape, given the height of the piece there. */
export function splitSegment(path: Path, seg: number, t: number, height?: HeightAt): Path {
  const nodes = path.nodes.slice()
  const j = (seg + 1) % nodes.length
  const a = nodes[seg], b = nodes[j]
  if (!a.out && !b.in) {
    const p = lerp(a.p, b.p, t)
    nodes.splice(seg + 1, 0, node(p, undefined, undefined, height?.(p)))
    return { ...path, nodes }
  }
  const c1 = a.out ?? a.p, c2 = b.in ?? b.p
  const q0 = lerp(a.p, c1, t), q1 = lerp(c1, c2, t), q2 = lerp(c2, b.p, t)
  const r0 = lerp(q0, q1, t), r1 = lerp(q1, q2, t)
  nodes[seg] = node(a.p, a.in, a.out && q0, a.h)
  // Read again: with a single node, a and b are the same one
  nodes[j] = node(b.p, b.in && q2, nodes[j].out, b.h)
  const p = lerp(r0, r1, t)
  nodes.splice(seg + 1, 0, node(p, r0, r1, height?.(p)))
  return { ...path, nodes }
}

/** Halve every segment whose two ends are both selected. */
export function splitSelected(paths: Path[], sel: Ref[], height?: HeightAt): Edit {
  const out: Edit = { paths: [], sel: [] }
  paths.forEach((path, pi) => {
    let q = path, added = 0
    segments(path).forEach((_, s) => {
      if (!hasRef(sel, pi, s) || !hasRef(sel, pi, (s + 1) % path.nodes.length)) return
      q = splitSegment(q, s + added, 0.5, height)
      added++
      out.sel.push({ path: pi, node: s + added })
    })
    out.paths.push(q)
  })
  return out
}

/** Cut paths open at the selected nodes. One of each pair of new ends is selected. */
export function cut(paths: Path[], sel: Ref[]): Edit {
  const out: Edit = { paths: [], sel: [] }
  paths.forEach((path, pi) => {
    let nodes = path.nodes
    let at = nodes.map((_, i) => i).filter(i => hasRef(sel, pi, i) && !isEndpoint(path, i))
    if (!at.length) { out.paths.push(path); return }
    if (path.closed) {
      const k = at[0]
      nodes = [...nodes.slice(k), ...nodes.slice(0, k + 1)]
      at = at.slice(1).map(i => i - k)
    }
    const stops = [0, ...at, nodes.length - 1]
    for (let i = 0; i + 1 < stops.length; i++) {
      const piece = nodes.slice(stops[i], stops[i + 1] + 1)
      const n = piece.length - 1
      piece[0] = node(piece[0].p, undefined, piece[0].out, piece[0].h)
      piece[n] = node(piece[n].p, piece[n].in, undefined, piece[n].h)
      if (path.closed || i > 0) out.sel.push({ path: out.paths.length, node: 0 })
      out.paths.push({ closed: false, nodes: piece })
    }
  })
  return out
}

export const reverse = (path: Path): Path =>
  ({ ...path, nodes: path.nodes.map(n => node(n.p, n.out, n.in, n.h)).reverse() })

/** The two ends that Join would connect, if the selection identifies them. */
export function joinable(paths: Path[], sel: Ref[]): [Ref, Ref] | undefined {
  if (!sel.length || sel.length > 2) return
  if (sel.some(r => !isEndpoint(paths[r.path], r.node) || paths[r.path].nodes.length < 2)) return
  if (sel.length === 2) return [sel[0], sel[1]]
  // A single end can be joined to another one at the same place
  const [a] = sel
  const p = paths[a.path].nodes[a.node].p
  for (let path = 0; path < paths.length; path++) {
    const last = paths[path].nodes.length - 1
    if (paths[path].closed || last < 1) continue
    for (const n of [0, last]) {
      if (path === a.path && (n === a.node || last < 2)) continue
      if (dist(paths[path].nodes[n].p, p) < EPS) return [a, { path, node: n }]
    }
  }
}

/** Connect two ends: coinciding ones become one node, others get a straight segment. */
export function join(paths: Path[], sel: Ref[]): Edit {
  const pair = joinable(paths, sel)
  if (!pair) return { paths, sel }
  const [r, s] = pair
  const merge = (end: PathNode, start: PathNode): PathNode[] =>
    dist(end.p, start.p) < EPS ? [node(start.p, end.in, start.out, start.h)] : [end, start]

  if (r.path === s.path) {
    const { nodes } = paths[r.path]
    const first = nodes[0], last = nodes[nodes.length - 1]
    const same = nodes.length > 2 && dist(first.p, last.p) < EPS
    const closed: Path = {
      closed: true,
      nodes: same ? [...merge(last, first), ...nodes.slice(1, -1)] : nodes,
    }
    return {
      paths: paths.map((p, i) => (i === r.path ? closed : p)),
      sel: same ? [{ path: r.path, node: 0 }] : [r, s],
    }
  }
  const a = r.node === 0 ? reverse(paths[r.path]) : paths[r.path]
  const b = s.node === 0 ? paths[s.path] : reverse(paths[s.path])
  const middle = merge(a.nodes[a.nodes.length - 1], b.nodes[0])
  const joined: Path = {
    closed: false,
    nodes: [...a.nodes.slice(0, -1), ...middle, ...b.nodes.slice(1)],
  }
  const at = r.path - (s.path < r.path ? 1 : 0)
  return {
    paths: paths.map((p, i) => (i === r.path ? joined : p)).filter((_, i) => i !== s.path),
    sel: middle.map((_, i) => ({ path: at, node: a.nodes.length - 1 + i })),
  }
}

export function remove(paths: Path[], sel: Ref[]): Edit {
  return {
    paths: paths
      .map((p, pi) => ({ ...p, nodes: p.nodes.filter((_, i) => !hasRef(sel, pi, i)) }))
      .filter(p => p.nodes.length >= 2),
    sel: [],
  }
}

const mapSelected = (paths: Path[], sel: Ref[], f: (n: PathNode, path: Path, i: number) => PathNode) =>
  paths.map((p, pi) => ({ ...p, nodes: p.nodes.map((n, i) => (hasRef(sel, pi, i) ? f(n, p, i) : n)) }))

export const makeCorner = (paths: Path[], sel: Ref[]): Path[] => mapSelected(paths, sel, n => node(n.p, undefined, undefined, n.h))

/** Give nodes handles parallel to the line between their neighbours. */
export const makeSmooth = (paths: Path[], sel: Ref[]): Path[] =>
  mapSelected(paths, sel, (n, path, i) => {
    const len = path.nodes.length
    if (len < 2) return n
    const at = (k: number) => (path.closed ? path.nodes[(k + len) % len] : path.nodes[k])?.p
    const prev = at(i - 1), next = at(i + 1)
    const from = prev ?? n.p, to = next ?? n.p
    let d: Vec2 = [to[0] - from[0], to[1] - from[1]]
    let l = Math.hypot(d[0], d[1])
    if (l < EPS) {
      // Both neighbours in the same place: go across instead
      d = [n.p[1] - from[1], from[0] - n.p[0]]
      l = Math.hypot(d[0], d[1])
      if (l < EPS) return n
    }
    const along = (s: number): Vec2 => [n.p[0] + (d[0] / l) * s, n.p[1] + (d[1] / l) * s]
    return node(n.p, prev && along(-dist(n.p, prev) / 3), next && along(dist(n.p, next) / 3), n.h)
  })

export const moveNodes = (paths: Path[], sel: Ref[], [dx, dy]: Vec2): Path[] => {
  const m = (v?: Vec2): Vec2 | undefined => v && [v[0] + dx, v[1] + dy]
  return mapSelected(paths, sel, n => node(m(n.p)!, m(n.in), m(n.out), n.h))
}

/** Move one handle. With `keepSmooth` the opposite handle turns along with it. */
export const moveHandle = (paths: Path[], ref: Ref, side: 'in' | 'out', to: Vec2, keepSmooth: boolean): Path[] =>
  mapSelected(paths, [ref], n => {
    const other = side === 'in' ? n.out : n.in
    let turned = other
    const l = dist(to, n.p)
    if (other && keepSmooth && l > EPS) {
      const k = -dist(other, n.p) / l
      turned = [n.p[0] + (to[0] - n.p[0]) * k, n.p[1] + (to[1] - n.p[1]) * k]
    }
    return side === 'in' ? node(n.p, to, turned, n.h) : node(n.p, turned, to, n.h)
  })

export interface SegmentHit { path: number; seg: number; t: number; d: number }

/** The closest place on any outline. */
export function nearestSegment(paths: Path[], q: Vec2): SegmentHit | undefined {
  const STEPS = 32
  let best: SegmentHit | undefined
  paths.forEach((path, pi) => segments(path).forEach(([a, b], seg) => {
    let u = a.p
    for (let i = 1; i <= STEPS; i++) {
      const v = bezierAt(a, b, i / STEPS)
      const dx = v[0] - u[0], dy = v[1] - u[1]
      const k = Math.min(1, Math.max(0,
        ((q[0] - u[0]) * dx + (q[1] - u[1]) * dy) / (dx * dx + dy * dy || 1)))
      const d = dist(q, [u[0] + dx * k, u[1] + dy * k])
      if (!best || d < best.d) best = { path: pi, seg, t: (i - 1 + k) / STEPS, d }
      u = v
    }
  }))
  return best
}

/** Closest snap point within reach, else closest foot on a snap line. */
export function snap(q: Vec2, points: Vec2[], lines: [Vec2, Vec2][], reach: number): Vec2 {
  const closest = (list: Vec2[]) => {
    let best: Vec2 | undefined, d = reach
    for (const p of list) if (dist(p, q) < d) { best = p; d = dist(p, q) }
    return best
  }
  return closest(points) ?? closest(lines.map(([a, b]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1]
    return lerp(a, b, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy))
  })) ?? q
}
