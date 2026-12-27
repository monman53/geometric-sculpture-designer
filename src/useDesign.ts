// Shared state: the document (what is designed) and the view (how it is shown).
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import type { Ref } from './geometry/edit'
import { type Doc, type Lift, type Part, type Path } from './geometry/path'
import { randomPart, samplePart } from './geometry/random'
import { type SolidId, getSolid } from './geometry/solids'
import { flattened } from './geometry/surface'
import type { SymmetryId } from './geometry/symmetry'
import { type Shared, type Viewpoint, decode } from './share'
import { cleanParts, isDoc, isParts } from './storage'

export const COLOR_MODES = ['mathematica', 'focus', 'opaque', 'lamp', 'faces', 'custom'] as const
export type ColorMode = (typeof COLOR_MODES)[number]
export type CameraType = 'perspective' | 'orthographic'

const sidesOf = (id: SolidId) => getSolid(id).faces[0].length

export const doc = reactive<Doc>({
  version: 1,
  solid: 'dodeca',
  symmetry: 'rotation',
  parts: [samplePart(sidesOf('dodeca'))],
})

export const view = reactive({
  color: 'mathematica' as ColorMode,
  customColor: '#d8d8d8',
  autoFocus: true, // focus colors while editing
  camera: 'orthographic' as CameraType,
  autoRotate: false,
  shadow: false,
  outline: false,
  base: true,
  points: true, // height points in the preview
  snap: true,
  thick: true, // show the thickness in the preview
  edge: 50, // mm, like the next two
  thickness: 3,
  joint: 5, // diameter of the balls where pieces meet at a point
})

/** The export dialog is open. */
export const exporting = ref(false)

/** Counts up to put the viewpoints of both panes back. */
export const viewResets = ref(0)

/** The selected outline points, shared by both panes. */
export const sel = ref<Ref[]>([])

/** Limits for the sizes, in mm. */
export const RANGES = { edge: [1, 1000], thickness: [0.4, 10], joint: [0, 100] } as const
export const inRange = (k: keyof typeof RANGES, v: unknown) =>
  typeof v === 'number' && v >= RANGES[k][0] && v <= RANGES[k][1]
export const sizesValid = computed(() =>
  (['edge', 'thickness', 'joint'] as const).every(k => inRange(k, view[k])))

export const sides = computed(() => sidesOf(doc.solid))

// Designs for the face shapes not in use, by number of sides
let shelf: Record<number, Part[]> = {}

// ---- Autosave ----

const KEY = 'polyhedra-designer' // the first name of the project; renaming it would lose saved designs
const DEFAULTS = 3
// Settings are saved also when nobody chose them: these values are from before the defaults changed
const FORMER: Record<string, unknown> = { outline: true, thick: false, thickness: 2 }

// While looking at a design from a link, until it is changed: the own one stays saved
let visiting = false

function applySettings(v: any) {
  if (COLOR_MODES.includes(v.color)) view.color = v.color
  if (['perspective', 'orthographic'].includes(v.camera)) view.camera = v.camera
  if (/^#[0-9a-f]{6}$/i.test(v.customColor)) view.customColor = v.customColor
  for (const k of ['autoFocus', 'autoRotate', 'thick', 'shadow', 'outline', 'base', 'points', 'snap'] as const) if (typeof v[k] === 'boolean') view[k] = v[k]
  for (const k of ['edge', 'thickness', 'joint'] as const) if (inRange(k, v[k])) view[k] = v[k]
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (!saved) return
    if (isDoc(saved.doc)) Object.assign(doc, { ...saved.doc, parts: cleanParts(saved.doc.parts) })
    for (const n of [3, 4, 5]) if (isParts(saved.shelf?.[n])) shelf[n] = cleanParts(saved.shelf[n])
    const settings = { ...saved.settings }
    if (!saved.defaults) delete settings.color // from when it was Focus
    if (saved.defaults !== DEFAULTS) for (const k in FORMER) if (settings[k] === FORMER[k]) delete settings[k]
    applySettings(settings)
  } catch { /* storage unavailable or damaged: start with the defaults */ }
}

function save() {
  if (visiting) return
  try {
    localStorage.setItem(KEY, JSON.stringify({ doc: JSON.parse(present), shelf, settings: view, defaults: DEFAULTS }))
  } catch { /* storage unavailable or full */ }
}

load()

// ---- History: snapshots of the document ----

let present = JSON.stringify(doc)
const past = ref<string[]>([])
const future = ref<string[]>([])
export const canUndo = computed(() => past.value.length > 0)
export const canRedo = computed(() => future.value.length > 0)

function record() {
  const now = JSON.stringify(doc)
  if (now === present) return false
  past.value.push(present)
  if (past.value.length > 200) past.value.shift()
  future.value = []
  present = now
  return true
}

/** Record the current document as one undo step, if it changed. */
export function commit() {
  if (!record()) return
  visiting = false
  save()
}

function travel(from: string[], to: string[]) {
  const next = from.pop()
  if (next === undefined) return
  to.push(present)
  present = next
  sel.value = [] // it may refer to points that no longer exist
  Object.assign(doc, JSON.parse(next))
  visiting = false
  save()
}
export const undo = () => travel(past.value, future.value)
export const redo = () => travel(future.value, past.value)

watch(view, save)

// ---- Sharing ----

/** What the preview offers for sharing, once it is there. */
export const preview = shallowRef<{ image(): Promise<Blob>; viewpoint(): Viewpoint }>()
/** Set to turn the preview the way a shared design was seen. */
export const viewpoint = shallowRef<Viewpoint>()

export function sharedState(): Shared {
  const { color, customColor, camera, autoRotate, shadow, outline, base, thick, edge, thickness, joint } = view
  return {
    doc, viewpoint: preview.value?.viewpoint(),
    settings: { color, customColor, camera, autoRotate, shadow, outline, base, thick, edge, thickness, joint },
  }
}

/** Replace the design by that of a file, as one undo step. */
export function openShared(shared: Shared) {
  const before = sides.value
  sel.value = []
  if (sidesOf(shared.doc.solid) !== before) shelf[before] = doc.parts
  Object.assign(doc, shared.doc)
  commit()
  applySettings(shared.settings)
  viewpoint.value = shared.viewpoint
}

/** Show the design of the link the page was opened with. Undo leads back to the own one. */
export function openLink() {
  const code = location.hash.match(/^#d=([\w-]+)$/)?.[1]
  if (!code) return
  const shared = decode(code)
  history.replaceState(null, '', location.pathname + location.search)
  if (!shared) return
  sel.value = []
  Object.assign(doc, shared.doc)
  visiting = true
  record()
  applySettings(shared.settings)
  viewpoint.value = shared.viewpoint
}

// ---- Editing in progress: the preview points out the edited piece ----

export const editing = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
export function beginEdit() {
  clearTimeout(timer)
  editing.value = true
}
export function endEdit() {
  clearTimeout(timer)
  timer = setTimeout(() => { editing.value = false }, 450)
}

// ---- Changes ----

export const setPaths = (paths: Path[]) => { doc.parts[0].paths = paths }
export const setLifts = (lifts: Lift[]) => {
  if (lifts.length) doc.parts[0].lifts = lifts
  else delete doc.parts[0].lifts
}

/** A design belongs to a face shape: put the current one away and take out the matching one. */
export function setSolid(id: SolidId) {
  const before = sides.value
  sel.value = []
  doc.solid = id
  if (sides.value !== before) {
    shelf[before] = doc.parts
    doc.parts = shelf[sides.value] ?? [samplePart(sides.value)]
  }
  commit()
}

export function setSymmetry(id: SymmetryId) {
  doc.symmetry = id
  commit()
}

export function flattenDesign() {
  doc.parts = doc.parts.map(flattened)
  commit()
}

export function randomDesign() {
  sel.value = []
  doc.parts = [randomPart(getSolid(doc.solid), doc.symmetry)]
  commit()
}

export function resetDesign() {
  sel.value = []
  doc.parts = [samplePart(sides.value)]
  commit()
}
