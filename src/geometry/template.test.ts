import { describe, expect, it } from 'vitest'
import { type Path, defaultPart } from './path'
import { faceTemplate, signedArea, templateSvg } from './template'
import { type Vec2 } from './vec'

const rect = (x0: number, y0: number, x1: number, y1: number): Path => ({
  closed: true, nodes: ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as Vec2[]).map(p => ({ p })),
})
const area = (o: Vec2[][]) => o.reduce((s, r) => s + signedArea(r), 0)

describe('faceTemplate', () => {
  it('merges overlapping copies into one piece', () => {
    // An arm from the centre to the right becomes a plus sign
    for (const sym of ['rotation', 'mirror'] as const) {
      const t = faceTemplate([rect(-0.1, -0.1, 0.5, 0.1)], 4, sym)
      expect(t.pieces).toBe(1)
      expect(t.outlines).toHaveLength(1)
      expect(area(t.outlines)).toBeCloseTo(0.04 + 4 * 0.4 * 0.2)
    }
  })
  it('keeps holes, also under mirroring', () => {
    const paths = [rect(-0.4, -0.4, 0.4, 0.4), rect(-0.2, -0.2, 0.2, 0.2)]
    for (const sym of ['rotation', 'mirror'] as const) {
      const t = faceTemplate(paths, 4, sym)
      expect(t.outlines).toHaveLength(2)
      expect(area(t.outlines)).toBeCloseTo(0.64 - 0.16)
    }
  })
  it('counts separate parts, and parts touching only at a corner', () => {
    expect(faceTemplate([rect(0.2, 0.2, 0.3, 0.3)], 4, 'rotation').pieces).toBe(4)
    // Four squares: neighbours share an edge / only the centre point
    expect(faceTemplate([rect(0, 0, 0.3, 0.3)], 4, 'rotation').pieces).toBe(1)
    const thin: Path = { closed: true, nodes: ([[0, 0], [0.3, 0], [0.3, 0.1]] as Vec2[]).map(p => ({ p })) }
    expect(faceTemplate([thin], 4, 'rotation').pieces).toBe(4)
  })
  it('handles the sample on every face shape, and nothing at all', () => {
    for (const n of [3, 4, 5]) {
      expect(area(faceTemplate(defaultPart(n).paths, n, 'mirror').outlines)).toBeGreaterThan(0)
    }
    expect(faceTemplate([], 5, 'rotation')).toEqual({ outlines: [], pieces: 0 })
  })
})

it('writes the template in millimetres', () => {
  const svg = templateSvg(faceTemplate([rect(-0.5, -0.5, 0.5, 0.5)], 4, 'rotation'), 50, 't')
  expect(svg).toContain('width="60mm" height="60mm" viewBox="-30 -30 60 60"')
})
