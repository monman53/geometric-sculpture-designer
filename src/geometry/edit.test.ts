import { describe, expect, it } from 'vitest'
import {
  cut, dist, isSmooth, join, joinable, makeCorner, makeSmooth, moveHandle, moveNodes,
  nearestSegment, remove, snap, splitSegment, splitSelected,
} from './edit'
import { type Path, bezierAt, defaultPart, flatten } from './path'
import { type Vec2 } from './vec'

const poly = (closed: boolean, ...ps: Vec2[]): Path => ({ closed, nodes: ps.map(p => ({ p })) })
const tri = poly(true, [0, 0], [1, 0], [0, 1])
const blade = defaultPart(5).paths[0]
const all = (p: Path) => p.nodes.map((_, node) => ({ path: 0, node }))

describe('split', () => {
  it.each([0, 1])('keeps the curve unchanged (segment %i)', seg => {
    const t = 0.3
    const q = splitSegment(blade, seg, t)
    expect(q.nodes).toHaveLength(3)
    const [a, b] = [blade.nodes[seg], blade.nodes[(seg + 1) % 2]]
    const [c, d, e] = [0, 1, 2].map(i => q.nodes[(seg + i) % 3])
    for (const k of [0, 0.25, 0.5, 1]) {
      expect(dist(bezierAt(c, d, k), bezierAt(a, b, t * k))).toBeLessThan(1e-9)
      expect(dist(bezierAt(d, e, k), bezierAt(a, b, t + (1 - t) * k))).toBeLessThan(1e-9)
    }
  })
  it('halves the segments between selected nodes, including the closing one', () => {
    expect(splitSelected([tri], all(tri)).paths[0].nodes.map(n => n.p))
      .toEqual([[0, 0], [0.5, 0], [1, 0], [0.5, 0.5], [0, 1], [0, 0.5]])
    expect(splitSelected([tri], [{ path: 0, node: 0 }]).paths[0]).toEqual(tri)
  })
})

describe('cut and join', () => {
  it('opens a closed path and joining restores its shape', () => {
    const c = cut([blade], [{ path: 0, node: 1 }])
    expect(c.paths).toHaveLength(1)
    expect(c.paths[0].closed).toBe(false)
    expect(c.paths[0].nodes).toHaveLength(3)
    const j = join(c.paths, c.sel)
    expect(j.paths[0].closed).toBe(true)
    const sorted = (p: Path) => flatten(p).map(v => v.map(x => x.toFixed(6)).join()).sort()
    expect(sorted(j.paths[0])).toEqual(sorted(blade))
  })
  it('cuts into pieces at several nodes', () => {
    const c = cut([tri], [{ path: 0, node: 1 }, { path: 0, node: 2 }])
    expect(c.paths.map(p => p.nodes.map(n => n.p)))
      .toEqual([[[1, 0], [0, 1]], [[0, 1], [0, 0], [1, 0]]])
    const line = poly(false, [0, 0], [1, 0], [2, 0])
    expect(cut([line], all(line)).paths).toHaveLength(2)
  })
  it.each([[0, 0], [0, 1], [1, 0], [1, 1]])('joins separate paths at ends %i and %i', (i, j) => {
    const a = poly(false, [0, 0], [1, 0]), b = poly(false, [5, 0], [6, 0])
    for (const flip of [false, true]) {
      const refs = [{ path: 0, node: i }, { path: 1, node: j }]
      const r = join([a, b], flip ? refs.reverse() : refs)
      expect(r.paths).toHaveLength(1)
      const ps = r.paths[0].nodes.map(n => n.p)
      expect(ps).toHaveLength(4)
      const link = [ps[1], ps[2]]
      expect(link).toContainEqual(a.nodes[i].p)
      expect(link).toContainEqual(b.nodes[j].p)
      expect(r.sel.map(s => r.paths[s.path].nodes[s.node].p)).toEqual(link)
    }
  })
  it('refuses nodes that are not ends', () => {
    expect(joinable([tri], [{ path: 0, node: 0 }, { path: 0, node: 1 }])).toBeUndefined()
    expect(joinable([poly(false, [0, 0], [1, 0])], [{ path: 0, node: 0 }])).toBeUndefined()
  })
})

describe('nodes', () => {
  it('switches between corner and smooth', () => {
    const [s] = makeSmooth([tri], all(tri))
    expect(s.nodes.every(isSmooth)).toBe(true)
    expect(makeCorner([s], all(s))[0]).toEqual(tri)
    const two = makeSmooth([poly(true, [0, 0], [1, 0])], all(blade))[0]
    expect(two.nodes.every(isSmooth)).toBe(true)
    const open = makeSmooth([poly(false, [0, 0], [1, 0])], [{ path: 0, node: 0 }])[0]
    expect(open.nodes[0].in).toBeUndefined()
    expect(open.nodes[0].out).toBeDefined()
  })
  it('turns the opposite handle only when asked', () => {
    const [s] = makeSmooth([tri], all(tri))
    const ref = { path: 0, node: 0 }
    expect(isSmooth(moveHandle([s], ref, 'out', [0.3, 0.4], true)[0].nodes[0])).toBe(true)
    expect(isSmooth(moveHandle([s], ref, 'out', [0.3, 0.4], false)[0].nodes[0])).toBe(false)
  })
  it('moves handles with their node and leaves the input alone', () => {
    const before = JSON.stringify(blade)
    const [m] = moveNodes([blade], [{ path: 0, node: 0 }], [1, 2])
    expect(m.nodes[0].out![0]).toBeCloseTo(blade.nodes[0].out![0] + 1)
    expect(m.nodes[1]).toEqual(blade.nodes[1])
    expect(JSON.stringify(blade)).toBe(before)
  })
  it('drops paths that become too short', () => {
    expect(remove([tri], [{ path: 0, node: 0 }]).paths[0].nodes).toHaveLength(2)
    expect(remove([tri], all(tri).slice(1)).paths).toHaveLength(0)
  })
})

describe('picking', () => {
  it('finds the nearest segment', () => {
    const h = nearestSegment([tri], [0.25, -0.1])!
    expect([h.path, h.seg]).toEqual([0, 0])
    expect(h.t).toBeCloseTo(0.25)
    expect(h.d).toBeCloseTo(0.1)
    expect(nearestSegment([], [0, 0])).toBeUndefined()
  })
  it('prefers points over lines and respects the reach', () => {
    const lines: [Vec2, Vec2][] = [[[0, 0], [1, 0]]]
    expect(snap([0.5, 0.05], [[0.55, 0.08]], lines, 0.1)).toEqual([0.55, 0.08])
    expect(snap([0.5, 0.05], [], lines, 0.1)).toEqual([0.5, 0])
    expect(snap([0.5, 0.5], [[0, 0]], lines, 0.1)).toEqual([0.5, 0.5])
  })
})
