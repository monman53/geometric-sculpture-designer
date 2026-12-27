import { describe, expect, it } from 'vitest'
import { cut, join, makeCorner, makeSmooth, moveNodes, splitSegment } from './edit'
import { boundary, buildDesignMesh, buildPiece, faceDepth, gridMesh } from './mesh'
import { type Lift, type Part, type Triangles, defaultPart, fill, flatten } from './path'
import { randomPart } from './random'
import { facePolygon, getSolid } from './solids'
import { flattened, heightAt, heightField, isRaised, raiseNodes, withContacts } from './surface'
import { type Vec2, type Vec3, cross, dot, len, norm, sub } from './vec'
import { cleanParts, isDoc } from '../storage'

const field = (...c: [number, number, number][]) => heightField(c.map(([x, y, h]): Lift => ({ p: [x, y], h })))
const both = [{ path: 0, node: 0 }, { path: 0, node: 1 }]

describe('height field', () => {
  it('passes through every point', () => {
    const pts: [number, number, number][] = [[0, 0, 0.5], [1, 0, 0], [0, 1, -0.3], [0.4, 0.3, 0.2], [0.8, 0.9, 0]]
    const f = field(...pts)
    for (const [x, y, h] of pts) expect(f([x, y]).scale).toBeCloseTo(1 + h, 5)
  })
  it.each([
    [[[0.2, 0.3, 0.4]]],
    [[[0, 0, 0], [1, 0, 0.5]]],
    [[[0, 0, 0], [0.5, 0, 0.5], [1, 0, 0]]], // collinear
    [[[0, 0, 0.5], [0, 0, 0.5], [1, 1, 0]]], // in the same place
  ] as [[number, number, number][]][])('copes with few or special points: %j', pts => {
    const f = field(...pts)
    for (const [x, y, h] of pts) expect(f([x, y]).scale).toBeCloseTo(1 + h, 3)
    expect(Number.isFinite(f([0.3, -0.4]).scale)).toBe(true)
  })
  it('gives the right gradient', () => {
    const f = field([0, 0, 0.5], [1, 0, 0], [0, 1, -0.3], [0.4, 0.3, 0.2])
    const e = 1e-5, w = (x: number, y: number) => 1 / f([x, y]).scale
    const { grad } = f([0.3, 0.5])
    expect(grad[0]).toBeCloseTo((w(0.3 + e, 0.5) - w(0.3 - e, 0.5)) / (2 * e), 3)
    expect(grad[1]).toBeCloseTo((w(0.3, 0.5 + e) - w(0.3, 0.5 - e)) / (2 * e), 3)
  })
  it('stays bounded between steep points', () => {
    const f = field([0, 0, 2], [0.1, 0, -0.9], [0.2, 0, 2], [0.1, 0.1, 2], [0, 1, 0])
    for (let x = -1; x <= 1; x += 0.05) for (let y = -1; y <= 1; y += 0.05) {
      const { scale } = f([x, y])
      expect(scale).toBeGreaterThan(0)
      expect(scale).toBeLessThanOrEqual(6 + 1e-9)
    }
  })
})

it('bent pieces: triangles follow the normals on both kinds of copy', () => {
  const part: Part = { ...defaultPart(5), lifts: [{ p: [0.1, 0.4], h: 0.3 }, { p: [-0.2, 0.3], h: -0.1 }] }
  const m = buildDesignMesh({ version: 1, solid: 'dodeca', symmetry: 'mirror', parts: [part] })
  const at = (v: Float32Array, i: number) => [...v.subarray(i * 3, i * 3 + 3)] as Vec3
  let bad = 0, n = 0
  for (let i = 0; i < m.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => at(m.position, m.index[i + k]))
    const x = cross(sub(b, a), sub(c, a))
    if (len(x) < 1e-5) continue
    n++
    if (dot(norm(x), at(m.normal, m.index[i])) < 0.95) bad++
  }
  expect(n).toBeGreaterThan(120 * 20)
  expect(bad).toBe(0)
})

describe('grid mesh', () => {
  const square = (r: number): Vec2[] => [[-r, -r], [r, -r], [r, r], [-r, r]]
  const lines = (r: number, n: number) => Array.from({ length: n + 1 }, (_, i) => -r + (2 * r * i) / n)
  const measure = ({ points, index }: Triangles) => {
    const area = Array.from({ length: index.length / 3 }, (_, t) => {
      const [a, b, c] = [0, 1, 2].map(k => points[index[t * 3 + k]])
      return ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2
    })
    const ends = boundary(index)
    let outline = 0
    for (let i = 0; i < ends.length; i += 2) {
      const [a, b] = [points[ends[i]], points[ends[i + 1]]]
      outline += Math.hypot(a[0] - b[0], a[1] - b[1])
    }
    return { area: area.reduce((a, b) => a + b, 0), least: Math.min(...area), outline }
  }
  // The outline being right also means that no gaps open inside
  it.each([1, 3, 4, 7])('keeps area, direction and outline with a hole (%i cells)', n => {
    const m = measure(gridMesh([square(1), square(0.5)], lines(1, n), lines(1, n)))
    expect(m.area).toBeCloseTo(3)
    expect(m.least).toBeGreaterThan(-1e-9)
    expect(m.outline).toBeCloseTo(12)
  })
  it('does so for curves, too', () => {
    const ring = flatten(defaultPart(5).paths[0])
    const flat = measure(fill([ring], 'odd', false)), m = measure(gridMesh([ring], lines(1, 13), lines(1, 11)))
    expect(m.area).toBeCloseTo(flat.area)
    expect(m.outline).toBeCloseTo(flat.outline)
  })
})

it('random pieces need a moderate number of triangles, without gaps', () => {
  let s = 11
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32
  for (const id of ['tetra', 'cube', 'dodeca', 'icosa'] as const) {
    const solid = getSolid(id)
    for (let i = 0; i < 8; i++) {
      const { index, position } = buildPiece(randomPart(solid, 'rotation', rnd), faceDepth(solid))
      expect(index.length / 3).toBeLessThan(5000)
      expect(position.every(Number.isFinite)).toBe(true)
      // The outline is made of closed loops: every point has an even number of ends
      const ends = new Map<number, number>()
      for (const e of boundary(index)) ends.set(e, (ends.get(e) ?? 0) + 1)
      expect([...ends.values()].every(n => n % 2 === 0)).toBe(true)
    }
  }
}, 30000)

describe('contacts', () => {
  const solid = getSolid('dodeca')
  it('links points that meet on the solid while they are level', () => {
    const { paths } = defaultPart(5) // from corner to corner
    expect(withContacts(solid, 'rotation', paths, [both[0]])).toHaveLength(2)
    expect(withContacts(solid, 'rotation', raiseNodes(paths, [both[1]], 0.2), [both[0]])).toHaveLength(1)
  })
  it('does not link unrelated points', () => {
    const [a] = facePolygon(5)
    const paths = [{ closed: true, nodes: [{ p: a }, { p: [0.1, 0.1] as Vec2 }, { p: [0.2, 0.1] as Vec2 }] }]
    expect(withContacts(solid, 'mirror', paths, [{ path: 0, node: 0 }])).toHaveLength(1)
  })
})

describe('editing keeps heights', () => {
  const raised: Part = { ...defaultPart(5), lifts: [{ p: [0, 0.4], h: 0.2 }] }
  raised.paths = raiseNodes(raised.paths, [both[0]], 0.3)
  it('through the point operations', () => {
    const [p] = raised.paths
    const hs = (q: typeof p) => q.nodes.map(n => n.h ?? 0)
    expect(hs(p)).toEqual([0.3, 0])
    for (const f of [makeCorner, makeSmooth]) expect(hs(f([p], both)[0])).toEqual([0.3, 0])
    expect(hs(moveNodes([p], both, [1, 0])[0])).toEqual([0.3, 0])
    const c = cut([p], [both[0]])
    expect(hs(c.paths[0])).toEqual([0.3, 0, 0.3])
    expect(hs(join(c.paths, c.sel).paths[0])).toEqual([0.3, 0])
  })
  it('splitting leaves the surface where it was', () => {
    const f = heightAt(raised)
    const split = { ...raised, paths: [splitSegment(raised.paths[0], 0, 0.4, f)] }
    const g = heightAt(split)
    for (const p of [[0, 0.5], [0.2, 0.3], [-0.3, 0.6]] as Vec2[]) expect(g(p)).toBeCloseTo(f(p), 5)
  })
  it('flattening removes them all', () => {
    expect(isRaised(raised)).toBe(true)
    expect(flattened(raised)).toEqual(defaultPart(5))
  })
  it('saving: heights survive, an old tilt is dropped, nonsense is rejected', () => {
    const doc = (part: object) => ({ version: 1, solid: 'dodeca', symmetry: 'rotation', parts: [part] })
    expect(isDoc(doc(raised))).toBe(true)
    expect(cleanParts([raised])).toEqual([raised])
    const old: any = { ...defaultPart(5), surface: { kind: 'flat' }, tilt: { a: [0, 0], b: [1, 0], angle: 40 } }
    expect(isDoc(doc(old))).toBe(true)
    expect(cleanParts([old])).toEqual([defaultPart(5)])
    expect(isDoc(doc({ ...raised, lifts: [{ p: [0, 0], h: -1 }] }))).toBe(false)
    expect(isDoc(doc({ ...raised, lifts: [{ p: [0], h: 0 }] }))).toBe(false)
  })
})
