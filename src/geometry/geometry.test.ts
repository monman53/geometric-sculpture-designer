import { describe, expect, it } from 'vitest'
import { buildDesignMesh } from './mesh'
import { type Path, defaultPart, triangulate } from './path'
import { type SolidId, facePolygon, getSolid } from './solids'
import { type SymmetryId, faceCopies, place, placements } from './symmetry'
import { type Vec2, type Vec3, cross, dot, len, sub } from './vec'

const SOLIDS: [SolidId, number, number, number][] = [
  ['tetra', 4, 4, 3], ['cube', 8, 6, 4], ['octa', 6, 8, 3], ['dodeca', 20, 12, 5], ['icosa', 12, 20, 3],
]
const SYMMETRIES: SymmetryId[] = ['rotation', 'mirror']
const square = (r: number): Path =>
  ({ closed: true, nodes: ([[-r, -r], [r, -r], [r, r], [-r, r]] as Vec2[]).map(p => ({ p })) })
const area = (paths: Path[]) => {
  const { points, index } = triangulate(paths)
  let s = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => points[index[i + k]])
    s += ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2
  }
  return s
}

describe.each(SOLIDS)('%s', (id, nv, nf, sides) => {
  const solid = getSolid(id)

  it('has the right counts, unit edges and outward faces', () => {
    expect(solid.verts).toHaveLength(nv)
    expect(solid.faces).toHaveLength(nf)
    for (const f of solid.faces) {
      expect(f).toHaveLength(sides)
      f.forEach((v, i) =>
        expect(len(sub(solid.verts[v], solid.verts[f[(i + 1) % sides]]))).toBeCloseTo(1))
      const [a, b, c] = f.map(i => solid.verts[i])
      expect(dot(cross(sub(b, a), sub(c, a)), a)).toBeGreaterThan(0)
    }
  })

  it.each(SYMMETRIES)('%s: placements are distinct symmetries of the solid', sym => {
    const ps = placements(solid, sym)
    expect(ps).toHaveLength(nf * sides * (sym === 'mirror' ? 2 : 1))
    const near = (a: Vec3, b: Vec3) => len(sub(a, b)) < 1e-9
    const poly = facePolygon(sides)
    const seen = new Set<string>()
    for (const p of ps) {
      // The face-local polygon must land exactly on the corners of its face
      for (const q of poly) {
        expect(solid.faces[p.face].some(i => near(solid.verts[i], place(p, q)))).toBe(true)
      }
      seen.add(place(p, [0.123, 0.234]).map(v => v.toFixed(6)).join())
    }
    expect(seen.size).toBe(ps.length)
  })

  it.each(SYMMETRIES)('%s: 2D copies agree with the 3D copies on face 0', sym => {
    const ps = placements(solid, sym).filter(p => p.face === 0)
    const [x, y]: Vec2 = [0.1, 0.2]
    const in2d = faceCopies(sides, sym).map(([a, b, c, d]) => place(ps[0], [a * x + c * y, b * x + d * y]))
    for (const p of ps) {
      const q = place(p, [x, y])
      expect(in2d.some(r => len(sub(q, r)) < 1e-9)).toBe(true)
    }
  })

  it.each(SYMMETRIES)('%s: a piece raised at one point is flat, and matches its normals', sym => {
    const part = { ...defaultPart(sides), lifts: [{ p: [0.1, 0.05] as Vec2, h: 0.3 }] }
    const m = buildDesignMesh({ version: 1, solid: id, symmetry: sym, parts: [part] })
    const at = (v: Float32Array, i: number) => [...v.subarray(i * 3, i * 3 + 3)] as Vec3
    let bad = 0
    for (let i = 0; i < m.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => at(m.position, m.index[i + k]))
      const x = cross(sub(b, a), sub(c, a))
      if (dot(x, at(m.normal, m.index[i])) < 0.999 * len(x) - 1e-7) bad++
    }
    expect(bad).toBe(0)
  })

  it.each(SYMMETRIES)('%s: every triangle faces outward', sym => {
    const m = buildDesignMesh({ version: 1, solid: id, symmetry: sym, parts: [defaultPart(sides)] })
    expect(m.index.length).toBeGreaterThan(0)
    const at = (i: number) => [...m.position.subarray(i * 3, i * 3 + 3)] as Vec3
    let bad = 0
    for (let i = 0; i < m.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => at(m.index[i + k]))
      const n = [...m.normal.subarray(m.index[i] * 3, m.index[i] * 3 + 3)] as Vec3
      if (dot(cross(sub(b, a), sub(c, a)), n) < -1e-9) bad++
    }
    expect(bad).toBe(0)
    // The first copy lies on face 0 exactly as drawn
    const drawn = triangulate([defaultPart(sides).paths[0]]).points
    const frame = placements(solid, sym)[0]
    drawn.forEach((p, i) => expect(len(sub(at(i), place(frame, p)))).toBeLessThan(1e-6))
    expect(frame).toMatchObject({ face: 0, corner: 0, mirrored: false })
  })
})

describe('triangulate', () => {
  it('treats nested paths as holes and islands', () => {
    expect(area([square(2)])).toBeCloseTo(16)
    expect(area([square(2), square(1)])).toBeCloseTo(12)
    expect(area([square(0.5), square(2), square(1)])).toBeCloseTo(13)
  })
  it('fills crossing paths by the even-odd rule', () => {
    const bow: Path = { closed: true, nodes: ([[0, 0], [2, 2], [2, 0], [0, 2]] as Vec2[]).map(p => ({ p })) }
    expect(area([bow])).toBeCloseTo(2)
    const moved: Path = { closed: true, nodes: square(1).nodes.map(({ p }) => ({ p: [p[0] + 1, p[1]] })) }
    expect(area([square(1), moved])).toBeCloseTo(4)
  })
  it('ignores open paths and winding direction', () => {
    expect(area([{ ...square(1), closed: false }])).toBe(0)
    const s = square(1)
    expect(area([{ ...s, nodes: [...s.nodes].reverse() }])).toBeCloseTo(4)
  })
})
