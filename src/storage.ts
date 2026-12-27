// Reading saved data back. Anything unexpected is rejected rather than repaired.
import type { Doc, Part } from './geometry/path'
import type { SolidId } from './geometry/solids'
import { MAX_HEIGHT, MIN_HEIGHT } from './geometry/surface'
import type { SymmetryId } from './geometry/symmetry'

export const SOLID_IDS: SolidId[] = ['tetra', 'cube', 'octa', 'dodeca', 'icosa']
const SYMMETRY_IDS: SymmetryId[] = ['rotation', 'mirror']

const isVec = (v: any) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)
const isHandle = (v: any) => v === undefined || isVec(v)
const isHeight = (v: any) => Number.isFinite(v) && v >= MIN_HEIGHT && v <= MAX_HEIGHT

export const isParts = (v: any): v is Part[] =>
  Array.isArray(v) && v.length === 1 &&
  (v[0]?.lifts === undefined ||
    (Array.isArray(v[0].lifts) && v[0].lifts.every((l: any) => isVec(l?.p) && isHeight(l.h)))) &&
  Array.isArray(v[0]?.paths) && v[0].paths.every((p: any) =>
    typeof p?.closed === 'boolean' && Array.isArray(p.nodes) && p.nodes.length > 0 &&
    p.nodes.every((n: any) => isVec(n?.p) && isHandle(n.in) && isHandle(n.out) && (n.h === undefined || isHeight(n.h))))

/** Only the known fields: older versions also saved a tilt. */
export const cleanParts = (parts: Part[]): Part[] => parts.map(({ faceType, paths, lifts }) => ({
  faceType,
  paths: paths.map(p => ({ closed: p.closed, nodes: p.nodes })),
  ...(lifts?.length && { lifts }),
}))

export const isDoc = (v: any): v is Doc =>
  v?.version === 1 && SOLID_IDS.includes(v.solid) && SYMMETRY_IDS.includes(v.symmetry) && isParts(v.parts)
