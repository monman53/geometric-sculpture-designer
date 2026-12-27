import { describe, expect, it } from 'vitest'
import { defaultPart } from './path'
import { holdsTogether } from './connect'
import { randomPart, randomPaths, samplePart, strap } from './random'
import { type SolidId, facePolygon, getSolid } from './solids'
import { isRaised, raiseNodes } from './surface'
import type { Vec2 } from './vec'
import { isDoc } from '../storage'
import { faceTemplate } from './template'

const seeded = (s: number) => () => {
  s = (s * 1664525 + 1013904223) >>> 0
  return s / 2 ** 32
}

describe.each([3, 4, 5])('random design on a %i-gon', sides => {
  it.each(['rotation', 'mirror'] as const)('%s: one connected piece, and varied', sym => {
    const sample = JSON.stringify(defaultPart(sides).paths)
    const seen = new Set<string>()
    for (let seed = 1; seed <= 25; seed++) {
      const paths = randomPaths(sides, sym, seeded(seed * 7919))
      expect(faceTemplate(paths, sides, sym).pieces).toBe(1)
      seen.add(JSON.stringify(paths))
    }
    expect(seen.has(sample)).toBe(false)
    expect(seen.size).toBe(25)
  })
})

const SOLIDS: SolidId[] = ['tetra', 'cube', 'octa', 'dodeca', 'icosa']
describe.each(SOLIDS)('raised designs on %s', id => {
  const solid = getSolid(id)
  it.each(['rotation', 'mirror'] as const)('%s: random ones are raised, valid, varied and in one piece', symmetry => {
    const seen = new Set<string>()
    const reach = Math.hypot(...facePolygon(solid.faces[0].length)[0]) * 1.1
    let outward = 0
    for (let seed = 1; seed <= 10; seed++) {
      const part = randomPart(solid, symmetry, seeded(seed * 7919))
      expect(isRaised(part)).toBe(true)
      expect(holdsTogether(solid, symmetry, part)).toBe(true)
      expect(isDoc({ version: 1, solid: id, symmetry, parts: [part] })).toBe(true)
      seen.add(JSON.stringify(part))
      if (part.paths[0].nodes.some(n => Math.hypot(...n.p) > reach)) outward++
    }
    expect(seen.has(JSON.stringify(samplePart(solid.faces[0].length)))).toBe(false)
    expect(seen.size).toBe(10)
    // Both kinds turn up: within the face, and reaching beyond it
    expect(outward).toBeGreaterThan(0)
    expect(outward).toBeLessThan(10)
    expect(holdsTogether(solid, symmetry, samplePart(solid.faces[0].length))).toBe(true)
  })
})

describe('holding together', () => {
  const cube = getSolid('cube')
  const poly = (...ps: Vec2[]) => ({ faceType: 0, paths: [{ closed: true, nodes: ps.map(p => ({ p })) }] })
  const r = Math.SQRT1_2
  it('needs contact between faces and within a face', () => {
    expect(holdsTogether(cube, 'rotation', poly([0.1, 0.1], [0.2, 0.1], [0.1, 0.2]))).toBe(false)
    // Only around the centre of each face
    expect(holdsTogether(cube, 'rotation', poly([-0.1, -0.1], [0.2, 0], [0, 0.2]))).toBe(false)
    // From a corner to beyond the centre
    expect(holdsTogether(cube, 'rotation', poly([0, r], [-0.1, -0.1], [0.1, -0.1]))).toBe(true)
    // From a corner, but short of the centre: groups of three
    expect(holdsTogether(cube, 'rotation', poly([0, r], [-0.05, 0.4], [0.05, 0.4]))).toBe(false)
  })
  it('notices copies that pass over each other without touching', () => {
    // Each arm crosses the next one near its own tip, and that one's root
    const arm = poly([0, r], [0.35, -0.4], [0.45, -0.4])
    expect(holdsTogether(cube, 'rotation', arm)).toBe(true)
    const lifted = raiseNodes(arm.paths, [1, 2].map(node => ({ path: 0, node })), 0.5)
    expect(holdsTogether(cube, 'rotation', { faceType: 0, paths: lifted })).toBe(false)
  })
})

it.each(SOLIDS)('straps reach the next face and interlock on %s', id => {
  const solid = getSolid(id)
  let ok = 0
  for (let seed = 1; seed <= 50; seed++) {
    if (holdsTogether(solid, 'rotation', { faceType: 0, paths: [strap(solid, seeded(seed * 7919))] }, true)) ok++
  }
  expect(ok).toBeGreaterThan(3)
})

it('knows interlocking from staying within the face', () => {
  const cube = getSolid('cube')
  const part = { faceType: 0, paths: [{ closed: true, nodes: ([[0, Math.SQRT1_2], [-0.1, -0.1], [0.1, -0.1]] as Vec2[]).map(p => ({ p })) }] }
  expect(holdsTogether(cube, 'rotation', part)).toBe(true)
  expect(holdsTogether(cube, 'rotation', part, true)).toBe(false)
})
