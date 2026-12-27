import { describe, expect, it } from 'vitest'
import { contactPoints } from './geometry/connect'
import { isSmooth } from './geometry/edit'
import { randomPart, samplePart } from './geometry/random'
import { type SolidId, getSolid } from './geometry/solids'
import { type Shared, decode, encode, parse, toFile } from './share'
import { COLOR_MODES } from './useDesign'

const settings = { color: 'custom', customColor: '#00a0ff', camera: 'perspective', autoRotate: true, shadow: true, outline: false, base: false, thick: true, edge: 80, thickness: 6.6, joint: 0 }
const sample = (): Shared => ({
  doc: { version: 1, solid: 'dodeca', symmetry: 'rotation', parts: [samplePart(5)] },
  settings: { ...settings }, viewpoint: { turn: [0.1, -0.7, 0.1, -0.7], zoom: 1.5 },
})

it('a short link brings the design, settings and viewpoint back', () => {
  const s = sample(), text = encode(s), back = decode(text)!
  expect(text).toMatch(/^[\w-]+$/)
  expect(text.length).toBeLessThan(140)
  expect(back.settings).toEqual(settings)
  expect(back.viewpoint!.zoom).toBe(1.5)
  // The opposite quaternion is the same rotation
  s.viewpoint!.turn.forEach((c, i) => expect(-back.viewpoint!.turn[i]).toBeCloseTo(c, 3))
})

describe.each(['tetra', 'cube', 'octa', 'dodeca', 'icosa'] as SolidId[])('links on %s', id => {
  it.each(['rotation', 'mirror'] as const)('keep the shape and the contacts between pieces, %s', symmetry => {
    const solid = getSolid(id), sizes: number[] = []
    for (let i = 0; i < 6; i++) {
      const part = i ? randomPart(solid, symmetry) : samplePart(solid.faces[0].length)
      if (i === 1) part.lifts = [{ p: [0.1, 0.2], h: 0.3 }]
      const text = encode({ doc: { version: 1, solid: id, symmetry, parts: [part] }, settings: {} })
      const doc = decode(text)!.doc, back = doc.parts[0]
      sizes.push(text.length)
      expect([doc.solid, doc.symmetry, back.paths.length, back.lifts?.length]).toEqual([id, symmetry, part.paths.length, part.lifts?.length])
      part.paths.forEach((path, pi) => {
        expect(back.paths[pi].closed).toBe(path.closed)
        path.nodes.forEach((n, ni) => {
          const m = back.paths[pi].nodes[ni]
          expect(isSmooth(m)).toBe(isSmooth(n))
          expect(m.h ?? 0).toBeCloseTo(n.h ?? 0, 3)
          for (const k of ['p', 'in', 'out'] as const) {
            expect(!!m[k]).toBe(!!n[k])
            n[k]?.forEach((c, x) => expect(m[k]![x]).toBeCloseTo(c, 3))
          }
        })
      })
      expect(contactPoints(solid, symmetry, back).length).toBe(contactPoints(solid, symmetry, part).length)
    }
    expect(Math.max(...sizes)).toBeLessThan(400)
  }, 30000)
})

it('rejects damaged links', () => {
  const good = encode(sample())
  expect(decode('')).toBeUndefined()
  expect(decode('nonsense!')).toBeUndefined()
  expect(decode('A'.repeat(30000))).toBeUndefined()
  for (let n = 1; n < good.length - 2; n++) expect(decode(good.slice(0, n))).toBeUndefined()
  const s = sample()
  s.doc.parts[0].paths[0].nodes[0].p = [1e5, 0]
  expect(decode(encode(s))).toBeUndefined()
})

it('a file brings everything back exactly, others are rejected', () => {
  const s = sample()
  s.viewpoint = { turn: [0, 0, 0, 1], zoom: 1 }
  expect(parse(toFile(s))).toEqual(JSON.parse(JSON.stringify(s)))
  expect(parse(toFile({ ...s, viewpoint: { turn: [9, 0, 0, 0], zoom: 1 } }))!.viewpoint).toBeUndefined()
  for (const t of ['', 'solid x', '{}', 'null', '{"doc":{"version":1}}']) expect(parse(t)).toBeUndefined()
})

it('every color survives a link', () => {
  for (const color of COLOR_MODES) expect(decode(encode({ ...sample(), settings: { color } }))!.settings.color).toBe(color)
})

it('links made before there was auto rotate still open', () => {
  const back = decode('AQMEZv_BAoB9qAoAAAEJAAC262cP7dEc0LUn2YgDhQ-FD8AMAPHgYqSLIA-L8Anwyw2WYq8TrxPgKwA')!
  expect(back.settings).toEqual({ ...settings, autoRotate: false })
  expect(back.doc.parts[0].paths[0].nodes.length).toBe(sample().doc.parts[0].paths[0].nodes.length)
})
