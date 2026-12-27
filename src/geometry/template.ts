// The flat cutting template of one face: the design merged with its copies.
import { type Path, fill, flatten } from './path'
import { type SymmetryId, faceCopies } from './symmetry'
import { type Vec2 } from './vec'

export interface Template {
  outlines: Vec2[][] // edge length 1, y up; holes run clockwise
  pieces: number // parts that are not connected, or touch only at a point
}

export const signedArea = (r: Vec2[]) =>
  r.reduce((s, [x, y], i) => {
    const [u, v] = r[(i + 1) % r.length]
    return s + (x * v - u * y) / 2
  }, 0)

// Copies meet at points that differ only by rounding: make those identical
const round = (v: number) => Math.round(v * 1e7) / 1e7
const MIN_AREA = 1e-6

export function faceTemplate(paths: Path[], sides: number, symmetry: SymmetryId): Template {
  const own = fill(paths.filter(p => p.closed).map(p => flatten(p)), 'odd').outlines
  const all = faceCopies(sides, symmetry).flatMap(([a, b, c, d]) => own.map(ring => {
    const out = ring.map(([x, y]): Vec2 => [round(a * x + c * y), round(b * x + d * y)])
    return a * d - b * c < 0 ? out.reverse() : out // mirroring turned it around
  }))
  const merged = fill(all, 'positive')
  return {
    outlines: merged.outlines.filter(r => Math.abs(signedArea(r)) > MIN_AREA),
    pieces: countPieces(merged.points, merged.index),
  }
}

/** Groups of triangles connected through shared edges. */
function countPieces(points: Vec2[], index: number[]): number {
  const parent = Array.from({ length: index.length / 3 }, (_, i) => i)
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])))
  const edges = new Map<string, number>()
  const area = parent.map(t => Math.abs(signedArea([0, 1, 2].map(k => points[index[t * 3 + k]]))))
  parent.forEach((_, t) => {
    for (let k = 0; k < 3; k++) {
      const a = index[t * 3 + k], b = index[t * 3 + ((k + 1) % 3)]
      const key = a < b ? `${a},${b}` : `${b},${a}`
      const other = edges.get(key)
      if (other === undefined) edges.set(key, t)
      else parent[root(t)] = root(other)
    }
  })
  const total = new Map<number, number>()
  area.forEach((s, t) => total.set(root(t), (total.get(root(t)) ?? 0) + s))
  return [...total.values()].filter(s => s > MIN_AREA).length
}

/** Outlines only, in real size, so that it suits both printers and cutters. */
export function templateSvg({ outlines }: Template, edge: number, title: string): string {
  const margin = 5 // mm
  const xs = outlines.flat().map(p => p[0] * edge), ys = outlines.flat().map(p => -p[1] * edge)
  const min = (v: number[]) => v.reduce((a, b) => Math.min(a, b))
  const max = (v: number[]) => v.reduce((a, b) => Math.max(a, b))
  const f = (v: number) => +v.toFixed(3)
  const x = f(min(xs) - margin), y = f(min(ys) - margin)
  const w = f(max(xs) + margin - x), h = f(max(ys) + margin - y)
  const d = outlines
    .map(r => `M${r.map(p => `${f(p[0] * edge)},${f(-p[1] * edge)}`).join('L')}Z`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="${x} ${y} ${w} ${h}">
<title>${title}</title>
<path d="${d}" fill="none" stroke="#000" stroke-width="0.1"/>
</svg>
`
}
