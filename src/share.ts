// A design with its looks, as a file or in a link: everything is in the part after #, so no server is involved.
import { cleanParts, isDoc } from './storage'
import { isSmooth } from './geometry/edit'
import type { Doc, PathNode } from './geometry/path'
import type { Vec2 } from './geometry/vec'

const sub2 = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]]

export interface Viewpoint { turn: [number, number, number, number]; zoom: number }
export interface Shared { doc: Doc; settings: Record<string, unknown>; viewpoint?: Viewpoint }

const MAX_LINK = 20000, MAX_NODES = 1000, MAX_COORD = 100

// ---- Links: packed by hand, as posts have little room. Whole numbers in as few bytes as they need ----

// The places in these lists are part of the format: only add at the end
const SOLIDS = ['tetra', 'cube', 'octa', 'dodeca', 'icosa']
const COLORS = ['mathematica', 'focus', 'lamp', 'faces', 'custom', 'opaque']
const FORMAT = 1
// Steps per unit. Points are fine enough for pieces that touch to keep touching
const POINT = 1e6, HANDLE = 1e4, HEIGHT = 1e4, ANGLE = 1e4, SIZE = 100, TURN = 8000, ZOOM = 100
// Left out of the link when all are at these, which are part of the format as well
const SIZES = [['edge', 50], ['thickness', 2], ['joint', 5]] as const

class Writer {
  bytes: number[] = []
  uint(v: number) {
    for (; v > 127; v = Math.floor(v / 128)) this.bytes.push((v % 128) + 128)
    this.bytes.push(v)
  }
  num(v: number, steps: number) {
    const n = Math.round(v * steps)
    this.uint(n < 0 ? -2 * n - 1 : 2 * n)
  }
  vec(v: Vec2, steps: number) { v.forEach(c => this.num(c, steps)) }
  flags(...on: unknown[]) { this.uint(on.reduce((a: number, f, i) => a + (f ? 2 ** i : 0), 0)) }
}

class Reader {
  at = 0
  constructor(private bytes: Uint8Array) {}
  uint(): number {
    for (let v = 0, k = 1; ; k *= 128) {
      if (this.at >= this.bytes.length || k > 2 ** 42) throw new Error('damaged')
      const b = this.bytes[this.at++]
      v += (b % 128) * k
      if (b < 128) return v
    }
  }
  num(steps: number) {
    const n = this.uint()
    return (n % 2 ? -(n + 1) / 2 : n / 2) / steps
  }
  vec(steps: number): Vec2 { return [this.num(steps), this.num(steps)] }
  flags(n: number) {
    const v = this.uint()
    return Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** i) % 2 === 1)
  }
  count() {
    const n = this.uint()
    if (n > MAX_NODES) throw new Error('too many')
    return n
  }
}

export function encode({ doc, settings: s, viewpoint }: Shared): string {
  const w = new Writer(), { paths, lifts = [] } = doc.parts[0]
  const size = ([k, usual]: (typeof SIZES)[number]) => (Number.isFinite(s[k]) ? (s[k] as number) : usual)
  const sized = SIZES.some(d => size(d) !== d[1])
  w.uint(FORMAT)
  w.uint(SOLIDS.indexOf(doc.solid))
  w.uint(Math.max(0, COLORS.indexOf(s.color as string)))
  w.flags(doc.symmetry === 'mirror', s.camera === 'perspective', s.shadow, s.outline, s.base, s.thick, sized, s.autoRotate)
  if (s.color === 'custom') w.uint(parseInt(String(s.customColor).slice(1), 16) || 0)
  if (sized) SIZES.forEach(d => w.num(size(d), SIZE))
  w.uint(viewpoint ? Math.round(viewpoint.zoom * ZOOM) : 0)
  // The opposite quaternion is the same rotation, so the last number follows from the others
  if (viewpoint) viewpoint.turn.slice(0, 3).forEach(c => w.num(viewpoint.turn[3] < 0 ? -c : c, TURN))
  w.uint(paths.length)
  for (const { closed, nodes } of paths) {
    w.uint(nodes.length * 2 + (closed ? 1 : 0))
    for (const n of nodes) {
      const smooth = isSmooth(n) && n.in && n.out
      w.flags(smooth, n.in, n.out, n.h)
      w.vec(n.p, POINT)
      if (smooth) {
        // One direction for both, so that they stay in line
        const o = sub2(n.out!, n.p)
        w.num(Math.atan2(o[1], o[0]), ANGLE)
        w.uint(Math.round(Math.hypot(...o) * HANDLE))
        w.uint(Math.round(Math.hypot(...sub2(n.in!, n.p)) * HANDLE))
      } else for (const v of [n.in, n.out]) if (v) w.vec(sub2(v, n.p), HANDLE)
      if (n.h) w.num(n.h, HEIGHT)
    }
  }
  w.uint(lifts.length)
  for (const { p, h } of lifts) { w.vec(p, POINT); w.num(h, HEIGHT) }
  return btoa(String.fromCharCode(...w.bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decode(text: string): Shared | undefined {
  try {
    if (text.length > MAX_LINK) return
    const r = new Reader(Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))
    if (r.uint() !== FORMAT) return
    const solid = SOLIDS[r.uint()], color = COLORS[r.uint()]
    const [mirror, perspective, shadow, outline, base, thick, sized, autoRotate] = r.flags(8)
    const settings: Record<string, unknown> = { color, camera: perspective ? 'perspective' : 'orthographic', shadow, outline, base, thick, autoRotate }
    if (color === 'custom') settings.customColor = `#${r.uint().toString(16).padStart(6, '0')}`
    for (const [k, usual] of SIZES) settings[k] = sized ? r.num(SIZE) : usual
    const zoom = r.uint() / ZOOM
    const t = zoom ? [r.num(TURN), r.num(TURN), r.num(TURN)] : []
    const viewpoint = zoom ? { zoom, turn: [...t, Math.sqrt(Math.max(0, 1 - Math.hypot(...t) ** 2))] } : undefined
    const paths = Array.from({ length: r.count() }, () => {
      const head = r.uint(), count = Math.floor(head / 2)
      if (count > MAX_NODES) throw new Error('too many')
      const nodes = Array.from({ length: count }, () => {
        const [smooth, hasIn, hasOut, raised] = r.flags(4), p = r.vec(POINT), node: PathNode = { p }
        if (smooth) {
          const a = r.num(ANGLE), o = r.uint() / HANDLE, i = r.uint() / HANDLE
          node.in = [p[0] - Math.cos(a) * i, p[1] - Math.sin(a) * i]
          node.out = [p[0] + Math.cos(a) * o, p[1] + Math.sin(a) * o]
        } else {
          const near = (): Vec2 => { const v = r.vec(HANDLE); return [p[0] + v[0], p[1] + v[1]] }
          if (hasIn) node.in = near()
          if (hasOut) node.out = near()
        }
        if (raised) node.h = r.num(HEIGHT)
        return node
      })
      return { closed: head % 2 === 1, nodes }
    })
    const lifts = Array.from({ length: r.count() }, () => ({ p: r.vec(POINT), h: r.num(HEIGHT) }))
    return check({ doc: { version: 1, solid, symmetry: mirror ? 'mirror' : 'rotation', parts: [{ faceType: 0, paths, lifts }] }, settings, viewpoint })
  } catch { return }
}

// ---- Files ----

/** Undefined for anything that is not a sound design: links and files come from anywhere. */
export function check(v: any): Shared | undefined {
  if (!isDoc(v?.doc)) return
  const { version, solid, symmetry } = v.doc, parts = cleanParts(v.doc.parts)
  const nodes = parts[0].paths.flatMap(p => p.nodes), lifts = parts[0].lifts ?? []
  const points = [...nodes.flatMap(n => [n.p, n.in ?? [0, 0], n.out ?? [0, 0]]), ...lifts.map(l => l.p)]
  if (nodes.length + lifts.length > MAX_NODES || points.flat().some(c => Math.abs(c) > MAX_COORD)) return
  const { turn, zoom } = v.viewpoint ?? {}
  const sound = Array.isArray(turn) && turn.length === 4 && turn.every(Number.isFinite) &&
    Math.abs(Math.hypot(...turn) - 1) < 0.01 && zoom >= 0.3 && zoom <= 12
  return {
    doc: { version, solid, symmetry, parts },
    settings: v.settings && typeof v.settings === 'object' ? v.settings : {},
    ...(sound && { viewpoint: { turn, zoom } as Viewpoint }),
  }
}

/** The contents of a design file. */
export const toFile = (shared: Shared) => JSON.stringify(shared, null, 2)

export function parse(text: string): Shared | undefined {
  try { return check(JSON.parse(text)) } catch { return }
}
