// Heights: how the flat piece is raised off its face.
//
// A height h moves a point along the ray from the solid's centre, to 1 + h
// times its distance. Points shared with neighbouring faces therefore stay
// together when they have the same height.
//
// Between the given points, 1 / (1 + h) is interpolated by a thin plate
// spline. That quantity is linear exactly on planes, so three points always
// give a flat piece, and more of them bend it smoothly.
import { type Lift, type Part, type Path } from './path'
import { type Ref, hasRef } from './edit'
import { type Solid } from './solids'
import { type SymmetryId, place, placements } from './symmetry'
import { type Vec2, len, sub } from './vec'

export const MIN_HEIGHT = -0.9, MAX_HEIGHT = 2
export const clampHeight = (h: number) => Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, h))

/** Everything that holds the piece at a height: outline points and lifts. */
export const controls = (part: Part): Lift[] => [
  ...part.paths.filter(p => p.closed).flatMap(p => p.nodes.map(n => ({ p: n.p, h: n.h ?? 0 }))),
  ...(part.lifts ?? []),
]
export const isRaised = (part: Part) => controls(part).some(c => c.h !== 0)

/** At a point of the face: 1 + h, and the gradient of its reciprocal. */
export interface Sample { scale: number; grad: Vec2 }
export type Field = (p: Vec2) => Sample

// Charge a little for slope, so that one, two or collinear points work too
const LINEAR = 1e4
const kernel = (a: Vec2, b: Vec2) => {
  const r2 = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
  return (r2 ? 0.5 * r2 * Math.log(r2) : 0) + LINEAR * (a[0] * b[0] + a[1] * b[1])
}

export function heightField(points: Lift[]): Field {
  if (points.every(c => c.h === 0)) return () => ({ scale: 1, grad: [0, 0] })
  // Points in the same place share their average
  const own: { p: Vec2; w: number; n: number }[] = []
  for (const { p, h } of points) {
    const w = 1 / (1 + h), same = own.find(o => Math.hypot(o.p[0] - p[0], o.p[1] - p[1]) < 1e-5)
    if (same) same.w += (w - same.w) / ++same.n
    else own.push({ p, w, n: 1 })
  }
  const n = own.length
  const c = solve([
    ...own.map((a, i) => [...own.map(b => kernel(a.p, b.p)), 1, own[i].w]),
    [...own.map(() => 1), 0, 0],
  ])
  // Well above the highest point, level off gently instead of running off to infinity
  const top = Math.min(...own.map(o => o.w))
  const least = 0.5 * top, knee = 0.8 * top
  return p => {
    let w = c[n], gx = 0, gy = 0
    own.forEach((o, i) => {
      w += c[i] * kernel(p, o.p)
      const dx = p[0] - o.p[0], dy = p[1] - o.p[1], r2 = dx * dx + dy * dy
      const k = r2 ? Math.log(r2) + 1 : 0
      gx += c[i] * (k * dx + LINEAR * o.p[0])
      gy += c[i] * (k * dy + LINEAR * o.p[1])
    })
    if (w >= knee) return { scale: 1 / w, grad: [gx, gy] }
    const k = Math.exp((w - knee) / (knee - least))
    return { scale: 1 / (least + (knee - least) * k), grad: [gx * k, gy * k] }
  }
}

export const partField = (part: Part) => heightField(controls(part))

/** Height of the piece at any point of the face. */
export const heightAt = (part: Part) => {
  const field = partField(part)
  return (p: Vec2) => {
    const h = clampHeight(field(p).scale - 1)
    return Math.abs(h) < 1e-9 ? 0 : h
  }
}

/** Gaussian elimination on rows [coefficients..., right-hand side]. */
function solve(m: number[][]): number[] {
  const n = m.length
  for (let i = 0; i < n; i++) {
    let k = i
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[k][i])) k = r
    ;[m[i], m[k]] = [m[k], m[i]]
    for (let r = i + 1; r < n; r++) {
      const f = m[r][i] / m[i][i]
      if (f) for (let j = i; j <= n; j++) m[r][j] -= f * m[i][j]
    }
  }
  const x = Array<number>(n).fill(0)
  for (let i = n - 1; i >= 0; i--) {
    let s = m[i][n]
    for (let j = i + 1; j < n; j++) s -= m[i][j] * x[j]
    x[i] = s / m[i][i]
  }
  return x
}

/** Adds the points that touch the given ones, on any copy, and are at the same height. */
export function withContacts(solid: Solid, symmetry: SymmetryId, paths: Path[], refs: Ref[]): Ref[] {
  const copies = placements(solid, symmetry)
  const out = [...refs]
  for (const r of refs) {
    const a = paths[r.path].nodes[r.node], at = place(copies[0], a.p)
    paths.forEach((path, pi) => path.nodes.forEach((b, node) => {
      if (hasRef(out, pi, node) || Math.abs((a.h ?? 0) - (b.h ?? 0)) > 1e-6) return
      if (copies.some(c => len(sub(place(c, b.p), at)) < 1e-6)) out.push({ path: pi, node })
    }))
  }
  return out
}

/** Raise or lower points by the same amount. */
export const raiseNodes = (paths: Path[], refs: Ref[], by: number): Path[] =>
  paths.map((path, pi) => ({
    ...path,
    nodes: path.nodes.map((n, i) => {
      if (!hasRef(refs, pi, i)) return n
      const { h = 0, ...rest } = n
      const to = clampHeight(h + by)
      return Math.abs(to) < 1e-9 ? rest : { ...rest, h: to }
    }),
  }))

export const flattened = (part: Part): Part => ({
  faceType: part.faceType,
  paths: part.paths.map(p => ({ ...p, nodes: p.nodes.map(({ h: _, ...n }) => n) })),
})
