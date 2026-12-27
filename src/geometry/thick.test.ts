import Module from 'manifold-3d'
import { beforeAll, describe, expect, it } from 'vitest'
import { contactPoints } from './connect'
import { buildPiece, faceDepth } from './mesh'
import { type Doc, type Part, defaultPart } from './path'
import { randomPart, samplePart } from './random'
import { type SolidId, facePolygon, getSolid } from './solids'
import { buildPrint, thickPiece, thicken, toStl } from './thick'
import type { SymmetryId } from './symmetry'
import { type Vec2, type Vec3, cross, dot } from './vec'

let wasm: Awaited<ReturnType<typeof Module>>
beforeAll(async () => {
  wasm = await Module()
  wasm.setup()
})
const doc = (solid: SolidId, symmetry: SymmetryId, part: Part): Doc => ({ version: 1, solid, symmetry, parts: [part] })
const volume = (position: ArrayLike<number>, index: ArrayLike<number>) => {
  const at = (i: number): Vec3 => [position[i * 3], position[i * 3 + 1], position[i * 3 + 2]]
  let v = 0
  for (let i = 0; i < index.length; i += 3) v += dot(at(index[i]), cross(at(index[i + 1]), at(index[i + 2]))) / 6
  return v
}
/** Every edge must be used equally often in both directions. */
const isClosed = (index: ArrayLike<number>) => {
  const count = new Map<string, number>()
  for (let i = 0; i < index.length; i++) {
    const a = index[i], b = index[i % 3 === 2 ? i - 2 : i + 1], key = [Math.min(a, b), Math.max(a, b)].join()
    count.set(key, (count.get(key) ?? 0) + (a < b ? 1 : -1))
  }
  return [...count.values()].every(n => n === 0)
}
const size = { edge: 50, thickness: 2, joint: 5 }
const square = (r: number, m = 0): Part => ({
  faceType: 0,
  paths: [{ closed: true, nodes: ([[-r, -r], [r, -r], [r, r], [-r, r]] as Vec2[]).map(p => ({ p: [p[0] + m, p[1] + m] })) }],
})

it('a flat square becomes a closed plate of the right volume', () => {
  const s = thicken(buildPiece(square(0.5), 1), 0.1)
  expect(isClosed(s.index)).toBe(true)
  expect(volume(s.position, s.index)).toBeCloseTo(0.1)
})

it('the preview has the same volume, joints included', () => {
  const p = thickPiece(buildPiece(square(0.5), 1), 0.1, [[3, 0, 0]], 0.5)
  const ball = (4 / 3) * Math.PI * 0.125
  expect(volume(p.position, p.index)).toBeGreaterThan(0.1 + ball * 0.8)
  expect(volume(p.position, p.index)).toBeLessThan(0.1 + ball)
})

describe('print', () => {
  it('a full cube shell is one hollow part of the expected size', () => {
    // Whole faces, a little larger so that neighbours overlap
    const face: Part = { faceType: 0, paths: [{ closed: true, nodes: facePolygon(4).map(([x, y]) => ({ p: [x * 1.04, y * 1.04] })) }] }
    const p = buildPrint(wasm, doc('cube', 'rotation', face), { ...size, joint: 0 })
    expect(p.parts).toBe(1)
    expect(isClosed(p.index)).toBe(true)
    expect(p.size).toBeCloseTo(52)
  })
  it.each([
    ['dodeca', 'rotation'], ['cube', 'rotation'], ['tetra', 'mirror'], ['octa', 'rotation'], ['icosa', 'mirror'],
  ] as [SolidId, SymmetryId][])('the sample on %s (%s): joints make it one closed solid', (id, symmetry) => {
    const part = samplePart(getSolid(id).faces[0].length)
    const p = buildPrint(wasm, doc(id, symmetry, part), size)
    expect(p.parts).toBe(1)
    expect(isClosed(p.index)).toBe(true)
    expect(volume(p.position, p.index)).toBeGreaterThan(0)
  }, 30000)
  it('counts separate parts', () => {
    expect(buildPrint(wasm, doc('cube', 'rotation', square(0.1, 0.15)), size).parts).toBe(24)
  })
  it('random designs give closed solids', () => {
    let s = 5
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32
    for (const id of ['dodeca', 'cube', 'icosa', 'tetra'] as const) for (let i = 0; i < 3; i++) {
      const p = buildPrint(wasm, doc(id, 'rotation', randomPart(getSolid(id), 'rotation', rnd)), size)
      expect(isClosed(p.index)).toBe(true)
      expect(p.parts).toBe(1)
    }
  }, 30000)
})

it('finds joints where copies meet at points', () => {
  const solid = getSolid('dodeca')
  expect(contactPoints(solid, 'rotation', defaultPart(5))).toHaveLength(2)
  expect(contactPoints(solid, 'rotation', square(0.1, 0.2))).toHaveLength(0)
  expect(faceDepth(solid)).toBeGreaterThan(1)
})

it('writes binary STL', () => {
  const v = new DataView(toStl({ position: [0, 0, 0, 1, 0, 0, 0, 1, 0], index: [0, 1, 2] }))
  expect(v.byteLength).toBe(134)
  expect(v.getUint32(80, true)).toBe(1)
  expect([v.getFloat32(84, true), v.getFloat32(88, true), v.getFloat32(92, true)]).toEqual([0, 0, 1])
  expect(v.getFloat32(84 + 24, true)).toBe(1)
})
