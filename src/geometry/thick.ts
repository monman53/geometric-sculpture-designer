// Giving pieces a thickness, and joining all copies into one printable solid.
import type { ManifoldToplevel } from 'manifold-3d'
import { contactPoints } from './connect'
import { type Piece, boundary, buildPiece, faceDepth } from './mesh'
import type { Doc } from './path'
import { getSolid } from './solids'
import { place, placements } from './symmetry'
import { type Vec3, cross, norm, scale, sub } from './vec'

export interface Slab {
  position: Float32Array // the outer side, then the inner side
  index: number[]
  rim: number[] // pairs of points along the outline of the outer side
}

/** A closed solid around a piece, reaching half the thickness to both sides. */
export function thicken({ position, normal, index }: Piece, thickness: number): Slab {
  const n = position.length / 3, rim = boundary(index)
  const out = new Float32Array(position.length * 2)
  position.forEach((v, i) => {
    out[i] = v + (normal[i] * thickness) / 2
    out[i + position.length] = v - (normal[i] * thickness) / 2
  })
  const all = index.slice()
  for (let i = 0; i < index.length; i += 3) all.push(index[i] + n, index[i + 2] + n, index[i + 1] + n)
  for (let i = 0; i < rim.length; i += 2) {
    const [a, b] = [rim[i], rim[i + 1]]
    all.push(b, a, a + n, b, a + n, b + n)
  }
  return { position: out, index: all, rim }
}

/** A thick piece with its joints for display: the same shape, with separate normals for the rim. */
export function thickPiece(piece: Piece, thickness: number, joints: Vec3[], radius: number): Piece & { outline: number[] } {
  const slab = thicken(piece, thickness), n = piece.position.length / 3, sides = piece.index.length * 2
  const position = [...slab.position]
  // The inner side keeps the outward normals, which is how the inside is recognised
  const normal = [...piece.normal, ...piece.normal]
  const index = slab.index.slice(0, sides)
  const at = (i: number) => slab.position.slice(i * 3, i * 3 + 3) as unknown as Vec3
  const add = (p: ArrayLike<number>, m: Vec3) => {
    position.push(p[0], p[1], p[2])
    normal.push(...m)
    return position.length / 3 - 1
  }
  for (let i = 0; i < slab.rim.length; i += 2) {
    const [a, b] = [slab.rim[i], slab.rim[i + 1]]
    const m = cross(sub(at(b), at(a)), sub(at(a), at(a + n)))
    if (!m.some(Boolean)) continue
    const [p, q, r, s] = [b, a, a + n, b + n].map(v => add(at(v), norm(m)))
    index.push(p, q, r, p, r, s)
  }
  const ROWS = 8, COLUMNS = 12
  for (const c of radius > 0 ? joints : []) {
    const first = position.length / 3
    for (let i = 0; i <= ROWS; i++) for (let j = 0; j <= COLUMNS; j++) {
      const u = (Math.PI * i) / ROWS, v = (2 * Math.PI * j) / COLUMNS
      const m: Vec3 = [Math.sin(u) * Math.cos(v), Math.sin(u) * Math.sin(v), Math.cos(u)]
      add(c.map((x, k) => x + m[k] * radius), m)
      if (!i || !j) continue
      const k = first + i * (COLUMNS + 1) + j
      index.push(k, k - COLUMNS - 1, k - COLUMNS - 2, k, k - COLUMNS - 2, k - 1)
    }
  }
  return {
    position: new Float32Array(position), normal: new Float32Array(normal), index,
    outline: [...slab.rim, ...slab.rim.map(i => i + n)],
  }
}

export interface PrintSize { edge: number; thickness: number; joint: number } // mm; joint: diameter

export interface Print {
  position: ArrayLike<number> // mm
  index: ArrayLike<number>
  parts: number // that are not connected
  size: number // the longest side of the bounding box
}

/** All copies, thickened and merged into solids that do not overlap. */
export function buildPrint(wasm: ManifoldToplevel, doc: Doc, { edge, thickness, joint }: PrintSize): Print {
  const { Manifold, Mesh } = wasm
  const solid = getSolid(doc.solid), part = doc.parts[0], depth = faceDepth(solid)
  const piece = buildPiece(part, depth)
  const slab = thicken({ ...piece, position: piece.position.map(v => v * edge) }, thickness)
  const made: { delete(): void }[] = []
  const keep = <T extends { delete(): void }>(m: T): T => { made.push(m); return m }
  try {
    const body = keep(new Manifold(new Mesh({
      numProp: 3, vertProperties: slab.position, triVerts: new Uint32Array(slab.index),
    })))
    const copies = placements(solid, doc.symmetry)
    // One ball for each place, however many copies meet there
    const centres = new Map<string, Vec3>()
    for (const [x, y, z] of joint > 0 ? contactPoints(solid, doc.symmetry, part) : []) for (const c of copies) {
      const v = scale(place(c, [x, y], z), edge)
      centres.set(v.map(x => Math.round(x * 1e3) + 0).join(), v)
    }
    const ball = keep(Manifold.sphere(Math.max(joint, 0.01) / 2, 24))
    const all = keep(Manifold.union([
      ...copies.map(c => keep(body.transform([
        ...c.x, 0, ...c.y, 0, ...c.n, 0, ...c.origin.map(v => v * edge), 1,
      ] as Parameters<typeof body.transform>[0]))),
      ...[...centres.values()].map(v => keep(ball.translate(v))),
    ]))
    if (all.status() !== 'NoError' || all.isEmpty()) throw new Error(`Could not build the solid (${all.status()})`)
    // Slivers left over where surfaces nearly coincide are not parts
    const parts = all.decompose().map(keep).filter(p => p.volume() > thickness ** 3 / 100)
    const box = all.boundingBox(), mesh = all.getMesh()
    return {
      position: mesh.vertProperties, index: mesh.triVerts, parts: parts.length,
      size: Math.max(...[0, 1, 2].map(k => box.max[k] - box.min[k])),
    }
  } finally {
    made.forEach(m => m.delete())
  }
}

/** Binary STL. */
export function toStl({ position, index }: Pick<Print, 'position' | 'index'>): ArrayBuffer {
  const count = index.length / 3, out = new ArrayBuffer(84 + count * 50), view = new DataView(out)
  view.setUint32(80, count, true)
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [0, 1, 2].map((k): Vec3 => {
      const i = index[t * 3 + k] * 3
      return [position[i], position[i + 1], position[i + 2]]
    })
    const m = cross(sub(b, a), sub(c, a)), l = Math.hypot(...m) || 1
    ;[m.map(v => v / l), a, b, c].flat().forEach((v, i) => view.setFloat32(84 + t * 50 + i * 4, v, true))
  }
  return out
}
