<script setup lang="ts">
import {
  BufferAttribute, BufferGeometry, Color, DirectionalLight, Group, InstancedBufferAttribute, InstancedMesh,
  LineBasicMaterial, LineSegments, Matrix4, Mesh,
  OrthographicCamera, PerspectiveCamera, PlaneGeometry, Quaternion, Raycaster, Scene, Sphere, SphereGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { type Ref as NodeRef, hasRef, isSmooth } from '../geometry/edit'
import { contactPoints } from '../geometry/connect'
import { boundary, buildPiece, faceDepth } from '../geometry/mesh'
import { getSolid } from '../geometry/solids'
import type { Lift, Path } from '../geometry/path'
import { clampHeight, controls, heightAt, raiseNodes, withContacts } from '../geometry/surface'
import { place, placements } from '../geometry/symmetry'
import { thickPiece } from '../geometry/thick'
import { type Vec2, type Vec3, dot, len, norm, scale } from '../geometry/vec'
import { FOCUS, LIT_LIGHTS, bulbMaterial, ghostOf, glowMaterial, MATHEMATICA_LIGHTS, lampMaterial, litMaterial, mathematicaMaterial, outlineMaterial } from '../render/materials'
import ViewBar from './ViewBar.vue'
import { beginEdit, commit, doc, editing, endEdit, exporting, preview, sel, setLifts, setPaths, sizesValid, view, viewpoint, viewResets } from '../useDesign'

const host = ref<HTMLDivElement>()

const scene = new Scene()
const model = new Group()
scene.add(model)
const perspective = new PerspectiveCamera(30, 1, 0.1, 100)
const orthographic = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100)
orthographic.position.z = 50
let aspect = 1

const mathematica = mathematicaMaterial()
const lit = litMaterial()
const lamp = lampMaterial()
// One instance per copy, the edited piece first
const design = new InstancedMesh(new BufferGeometry(), mathematica, 120)
design.frustumCulled = false
// The pieces on other faces while they are translucent: the same mesh again
const ghosts = new Map([mathematica, lit, lamp].map(m => [m, ghostOf(m)]))
const ghost = new InstancedMesh(design.geometry, ghosts.get(mathematica)!, 120)
ghost.frustumCulled = false
ghost.instanceMatrix = design.instanceMatrix
ghost.renderOrder = 1
model.add(ghost)
const outline = new InstancedMesh(new BufferGeometry(), outlineMaterial(), 120)
outline.frustumCulled = false
outline.renderOrder = 2
outline.instanceMatrix = design.instanceMatrix
model.add(outline)

// The light of the lamp, at the centre and so unaffected by turning the model
const bulb = new Group()
const ball = new Mesh(new SphereGeometry(1, 32, 16), bulbMaterial())
const glow = new Mesh(new PlaneGeometry(8, 8), glowMaterial())
bulb.add(ball, glow)
scene.add(bulb)
design.castShadow = true
model.add(design)

// Only used to cast shadows; the materials do the shading themselves
const lights = MATHEMATICA_LIGHTS.map(() => {
  const light = new DirectionalLight()
  light.shadow.mapSize.set(1024, 1024)
  light.shadow.intensity = 0.75
  light.shadow.bias = -0.004
  scene.add(light)
  return light
})

const edges = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0x808080 }))
model.add(edges)

let radius = 1 // of the whole design
let zoom = 1
let pan: Vec2 = [0, 0] // px
let renderer: WebGLRenderer | undefined
let frame = 0

const camera = () => (view.camera === 'perspective' ? perspective : orthographic)

// Fade to the focus colors while editing, and back a little later
let focus = 0, fadedAt = 0
function fade() {
  const now = performance.now(), target = editing.value && view.autoFocus && view.color !== 'opaque' ? 1 : 0
  if (focus !== target) {
    const step = Math.min(now - fadedAt, 50) / (target ? 80 : 200)
    focus = target ? Math.min(1, focus + step) : Math.max(0, focus - step)
    updateFocus()
    if (focus !== target) draw()
  }
  fadedAt = now
}

function updateFocus() {
  const faded = view.color === 'focus' ? 1 : focus
  for (const m of [...ghosts].flat()) {
    m.uniforms.focus.value = focus
    m.uniforms.ghost.value = faded
  }
  outline.material.uniforms.ghost.value = faded
  ghost.visible = faded > 0
  ghost.material = ghosts.get(design.material)!
  // Nearly opaque ones still have to hide each other
  ghost.material.depthWrite = faded < 0.5
}

// Turning by itself. Still while a point is about to be used, or anything is edited
const spinning = computed(() => view.autoRotate && !hovered.value && !editing.value)
let spunAt = 0
function spin() {
  const now = performance.now(), wait = now - spunAt
  spunAt = now
  if (!spinning.value || pointers.size || raise) return
  // A long wait is a pause that has just ended. Once around in 30 seconds
  turn(wait > 200 ? 1e-6 : (wait / 30000) * 2 * Math.PI / TURN, 0)
}

function draw() {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    fade()
    spin()
    renderer?.render(scene, camera())
    locateHandles()
  })
}

function updateCopies() {
  const copies = placements(getSolid(doc.solid), doc.symmetry)
  design.count = ghost.count = outline.count = copies.length
  // Seen through the openings, and clear of the faces also in a tetrahedron
  bulb.scale.setScalar(Math.min(0.17 * len(getSolid(doc.solid).verts[0]), 0.6 * len(copies[0].origin)))
  copies.forEach((c, i) => design.setMatrixAt(i,
    new Matrix4().makeBasis(new Vector3(...c.x), new Vector3(...c.y), new Vector3(...c.n)).setPosition(...c.origin)))
  design.instanceMatrix.needsUpdate = true
  updateColor()
}

function updateDesign() {
  const solid = getSolid(doc.solid), part = doc.parts[0], depth = faceDepth(solid)
  const flat = buildPiece(part, depth)
  const { position, normal, index, outline: lines } = (view.thick || exporting.value) && sizesValid.value
    // Joints are a need of printing, not part of the design: shown only while exporting
    ? thickPiece(flat, view.thickness / view.edge, exporting.value ? contactPoints(solid, doc.symmetry, part) : [], view.joint / view.edge / 2)
    : { ...flat, outline: boundary(flat.index) }
  const g = design.geometry
  g.dispose()
  g.setAttribute('position', new BufferAttribute(position, 3))
  g.setAttribute('normal', new BufferAttribute(normal, 3))
  g.setIndex(index)
  g.computeBoundingSphere()
  updateOutline(position, lines)
  radius = 0
  for (let i = 0; i < position.length; i += 3) {
    radius = Math.max(radius, Math.hypot(position[i], position[i + 1], position[i + 2] + depth))
  }
  design.boundingSphere = new Sphere(new Vector3(), radius)
  updateLights()
}

function updateOutline(position: Float32Array, ends: number[]) {
  const n = ends.length / 2
  const a = new Float32Array(n * 12), b = new Float32Array(n * 12), side = new Float32Array(n * 4)
  const quads: number[] = []
  for (let i = 0; i < n; i++) {
    const p = position.subarray(ends[2 * i] * 3, ends[2 * i] * 3 + 3)
    const q = position.subarray(ends[2 * i + 1] * 3, ends[2 * i + 1] * 3 + 3)
    // Two corners at each end. Seen from the far end, the sides are swapped
    ;[p, p, q, q].forEach((v, k) => a.set(v, i * 12 + k * 3))
    ;[q, q, p, p].forEach((v, k) => b.set(v, i * 12 + k * 3))
    side.set([1, -1, 1, -1], i * 4)
    const k = i * 4
    quads.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  const g = outline.geometry
  g.dispose()
  g.setAttribute('position', new BufferAttribute(a, 3))
  g.setAttribute('other', new BufferAttribute(b, 3))
  g.setAttribute('side', new BufferAttribute(side, 1))
  g.setIndex(quads)
}

function updateLights() {
  // The lamp has its light inside, where nothing is in the way
  const dirs = view.color === 'mathematica' ? MATHEMATICA_LIGHTS : view.color === 'lamp' ? [] : LIT_LIGHTS
  const r = Math.max(radius, 0.1) * 1.05
  lights.forEach((light, i) => {
    light.visible = light.castShadow = view.shadow && i < dirs.length
    if (!light.visible) return
    light.position.set(...scale(norm(dirs[i]), 2 * r))
    const c = light.shadow.camera
    c.left = c.bottom = -r
    c.right = c.top = r
    c.near = r
    c.far = 3 * r
    c.updateProjectionMatrix()
  })
  draw()
}

const hexToRgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)

/** Muted hues, shared by opposite faces so that neighbours always differ. */
function faceColors(): number[][] {
  const axes: Vec3[] = []
  const ids = placements(getSolid(doc.solid), 'rotation').filter(p => p.corner === 0).map(({ n }) => {
    const i = axes.findIndex(a => Math.abs(dot(a, n)) > 0.999)
    return i < 0 ? axes.push(n) - 1 : i
  })
  // Setting HSL and reading back in the same color space leaves the values as they are
  return ids.map(i => new Color().setHSL((0.02 + i / axes.length) % 1, 0.5, 0.68, 'srgb-linear')
    .toArray() as number[])
}

function updateColor() {
  const copies = placements(getSolid(doc.solid), doc.symmetry)
  design.material = view.color === 'mathematica' ? mathematica : view.color === 'lamp' ? lamp : lit
  bulb.visible = view.color === 'lamp'
  updateFocus()
  const custom = hexToRgb(view.customColor)
  // Focus, translucent or opaque: the edited piece, its copies on the same face, everything else
  const mark = copies.map((c, i) => (i === 0 ? 2 : c.face === 0 ? 1 : 0))
  const hues = view.color === 'faces' ? faceColors() : []
  const color = (i: number) =>
    view.color === 'custom' ? custom : view.color === 'faces' ? hues[copies[i].face] : FOCUS[mark[i]]
  const tint = new Float32Array(copies.length * 3)
  for (let i = 0; i < copies.length; i++) tint.set(color(i), i * 3)
  design.geometry.setAttribute('tint', new InstancedBufferAttribute(tint, 3))
  const marks = new InstancedBufferAttribute(new Float32Array(mark), 1)
  design.geometry.setAttribute('mark', marks)
  outline.geometry.setAttribute('mark', marks)
  draw()
}

function updateBase() {
  const { verts, faces } = getSolid(doc.solid), line: number[] = []
  for (const f of faces) f.forEach((v, i) => {
    const w = f[(i + 1) % f.length]
    if (v < w) line.push(...verts[v], ...verts[w])
  })
  edges.geometry.dispose()
  edges.geometry.setAttribute('position', new BufferAttribute(new Float32Array(line), 3))
  edges.geometry.computeBoundingSphere()
  placeCamera()
}

function placeCamera() {
  const radius = len(getSolid(doc.solid).verts[0])
  // Half the height of the view, the same for both cameras
  const half = (radius * 1.3) / Math.min(1, aspect) / zoom
  perspective.aspect = aspect
  perspective.position.z = half / Math.sin((perspective.fov * Math.PI) / 360)
  orthographic.top = half
  orthographic.bottom = -half
  orthographic.right = half * aspect
  orthographic.left = -half * aspect
  // Shifting the picture rather than the camera keeps the viewing direction
  const w = host.value?.clientWidth || 1, h = host.value?.clientHeight || 1
  outline.material.uniforms.size.value.set(w, h)
  for (const c of [perspective, orthographic]) c.setViewOffset(w, h, -pan[0], -pan[1], w, h) // also updates
  draw()
}

/** Face 0 towards the viewer in the same orientation as the editor, slightly turned. */
function resetView() {
  const f = placements(getSolid(doc.solid), 'rotation')[0]
  const local = new Matrix4().makeBasis(new Vector3(...f.x), new Vector3(...f.y), new Vector3(...f.n))
  model.quaternion.setFromRotationMatrix(local).invert()
  turn(-50, 40)
  zoom = 1
  pan = [0, 0]
  placeCamera()
}

/** What the pane shows, without the points, at least 1200 px on the shorter side. */
function image(): Promise<Blob> {
  const el = host.value!, w = el.clientWidth, h = el.clientHeight, r = renderer!, ratio = r.getPixelRatio()
  const before = focus, canvas = document.createElement('canvas')
  focus = 0 // also right after an edit
  updateFocus()
  r.setPixelRatio(Math.min(Math.max(ratio, 1200 / Math.min(w, h)), 4096 / Math.max(w, h)))
  r.render(scene, camera())
  canvas.width = r.domElement.width
  canvas.height = r.domElement.height
  const c = canvas.getContext('2d')!
  c.fillStyle = getComputedStyle(document.body).backgroundColor
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.drawImage(r.domElement, 0, 0)
  r.setPixelRatio(ratio)
  focus = before
  updateFocus()
  r.render(scene, camera())
  return new Promise((done, fail) => canvas.toBlob(b => (b ? done(b) : fail(new Error('no picture'))), 'image/png'))
}

const TURN = 0.008 // radians per pixel

/** Rotate about the screen axes, so there are no poles to get stuck at. */
function turn(dx: number, dy: number) {
  const angle = Math.hypot(dx, dy) * TURN
  if (!angle) return
  const axis = new Vector3(dy, dx, 0).normalize()
  model.quaternion.premultiply(new Quaternion().setFromAxisAngle(axis, angle)).normalize()
  draw()
}

/** Zoom, keeping the place at `s` on screen where it is. */
function setZoom(z: number, s: Vec2) {
  const before = zoom, el = host.value!
  zoom = Math.min(12, Math.max(0.3, z))
  const k = zoom / before, x = s[0] - el.clientWidth / 2, y = s[1] - el.clientHeight / 2
  pan = [x + (pan[0] - x) * k, y + (pan[1] - y) * k]
  placeCamera()
}

// ---- Height points, drawn over the canvas ----

type Target = { node: NodeRef } | { lift: number }
type Handle = Target & {
  key: string
  h: number
  foot: Vec2 // on the face, on screen
  at: Vec2 // on the piece, on screen
  up: Vec2 // how it moves on screen per unit of height
  behind: boolean
  smooth: boolean
}
const handles = shallowRef<Handle[]>([])
const hovered = ref<string>() // or being dragged

const project = (v: Vec3): Vec2 => {
  const p = new Vector3(...v).applyQuaternion(model.quaternion).project(camera())
  return [((p.x + 1) / 2) * host.value!.clientWidth, ((1 - p.y) / 2) * host.value!.clientHeight]
}

function locateHandles() {
  if (!view.points) { handles.value = []; return }
  const part = doc.parts[0]
  const frame = placements(getSolid(doc.solid), doc.symmetry)[0]
  const targets: { target: Target; key: string; smooth: boolean }[] = [
    ...part.paths.flatMap((path, pi) => (path.closed ? path.nodes.map((n, node) =>
      ({ target: { node: { path: pi, node } }, key: `${pi}-${node}`, smooth: isSmooth(n) })) : [])),
    ...(part.lifts ?? []).map((_, lift) => ({ target: { lift }, key: `lift-${lift}`, smooth: true })),
  ]
  // Same order: outline points of closed paths, then lifts
  handles.value = controls(part).map(({ p, h }, i) => {
    const { target, ...rest } = targets[i]
    const foot = place(frame, p)
    const at = project(scale(foot, 1 + h)), a = project(scale(foot, 1 + h - 0.01)), b = project(scale(foot, 1 + h + 0.01))
    return {
      ...target, ...rest, h, at, foot: project(foot),
      up: [(b[0] - a[0]) / 0.02, (b[1] - a[1]) / 0.02] as Vec2,
      behind: new Vector3(...norm(foot)).applyQuaternion(model.quaternion).z < -0.2,
    }
  })
}
const isSelected = (h: Handle) => 'node' in h && hasRef(sel.value, h.node.path, h.node.node)

const screen = (e: MouseEvent): Vec2 => {
  const r = host.value!.getBoundingClientRect()
  return [e.clientX - r.left, e.clientY - r.top]
}
function pick(e: MouseEvent): Handle | undefined {
  const s = screen(e), reach = 'pointerType' in e && e.pointerType === 'touch' ? 20 : 10
  const d = (h: Handle) => Math.hypot(h.at[0] - s[0], h.at[1] - s[1])
  return handles.value.filter(h => !h.behind && d(h) < reach).sort((a, b) => d(a) - d(b))[0]
}

interface Raise {
  id: number
  handle: Handle
  start: Vec2
  up: Vec2
  moved: boolean
  narrow: boolean // a plain click selects only this point
  paths: Path[]
  lifts: Lift[]
  alone: NodeRef[]
  joined: NodeRef[] // with the points of other copies that touch them
}
let raise: Raise | undefined

function startRaise(e: PointerEvent, handle: Handle) {
  const { paths, lifts = [] } = doc.parts[0]
  const had = isSelected(handle)
  if ('node' in handle) {
    if (e.shiftKey) {
      const { path, node } = handle.node
      sel.value = had ? sel.value.filter(r => r.path !== path || r.node !== node) : [...sel.value, handle.node]
      if (had) return
    } else if (!had) sel.value = [handle.node]
  } else sel.value = []
  // Seen end-on, a point hardly moves on screen: keep the drag from becoming too sensitive
  const l = Math.hypot(...handle.up), least = 0.15 * host.value!.clientHeight
  const up: Vec2 = l >= least ? handle.up
    : l < 0.1 * least ? [0, -least] : [(handle.up[0] / l) * least, (handle.up[1] / l) * least]
  const alone = 'node' in handle ? sel.value.filter(r => paths[r.path]?.closed) : []
  beginEdit()
  raise = {
    id: e.pointerId, handle, start: screen(e), up, moved: false, narrow: had && !e.shiftKey,
    paths, lifts, alone, joined: withContacts(getSolid(doc.solid), doc.symmetry, paths, alone),
  }
}

function moveRaise(e: PointerEvent) {
  const { handle, start, up, paths, lifts, alone, joined } = raise!
  const s = screen(e), d = [s[0] - start[0], s[1] - start[1]]
  if (!raise!.moved && Math.hypot(d[0], d[1]) < 3) return
  raise!.moved = true
  const l = Math.hypot(up[0], up[1])
  let h = clampHeight(handle.h + (d[0] * up[0] + d[1] * up[1]) / (l * l))
  const refs = e.altKey ? alone : joined
  if (view.snap) {
    // To the face, or level with another point
    const others = handles.value.filter(o => ('node' in o ? !hasRef(refs, o.node.path, o.node.node) : o.key !== handle.key))
    h = [0, ...others.map(o => o.h)].filter(o => Math.abs(o - h) * l < 5)
      .sort((a, b) => Math.abs(a - h) - Math.abs(b - h))[0] ?? h
  }
  if ('lift' in handle) setLifts(lifts.map((o, i) => (i === handle.lift ? { ...o, h } : o)))
  else setPaths(raiseNodes(paths, refs, h - handle.h))
}

function endRaise() {
  if (raise!.narrow && !raise!.moved && 'node' in raise!.handle) sel.value = [raise!.handle.node]
  raise = undefined
  endEdit()
  commit()
}

/** On a point: back to the face, or remove it if it is inside. On the piece: add one. */
function onDouble(e: MouseEvent) {
  const h = pick(e), part = doc.parts[0]
  if (h) { beginEdit(); endEdit() }
  if (h && 'lift' in h) setLifts(part.lifts!.filter((_, i) => i !== h.lift))
  else if (h) {
    setPaths(raiseNodes(part.paths, withContacts(getSolid(doc.solid), doc.symmetry, part.paths, [h.node]), -h.h))
  } else {
    const p = view.points && pickPiece(e)
    if (!p) { resetView(); return }
    beginEdit()
    endEdit()
    setLifts([...(part.lifts ?? []), { p, h: heightAt(part)(p) }])
  }
  commit()
}

/** Where the edited piece was hit, as a point of the face. */
function pickPiece(e: MouseEvent): Vec2 | undefined {
  const [x, y] = screen(e), el = host.value!
  const ray = new Raycaster()
  ray.setFromCamera(new Vector2((x / el.clientWidth) * 2 - 1, 1 - (y / el.clientHeight) * 2), camera())
  const hits = ray.intersectObject(design)
  // Copies may lie in the same place: the edited piece is drawn in front of them
  const hit = hits.find(t => t.distance < hits[0].distance + 1e-3 && t.instanceId === 0)
  if (!hit) return
  const v = design.worldToLocal(hit.point.clone()).toArray() as Vec3
  const f = placements(getSolid(doc.solid), doc.symmetry)[0]
  const k = len(f.origin) / dot(v, f.n)
  return [dot(v, f.x) * k, dot(v, f.y) * k]
}

/** The way a point can be dragged. */
const guide = computed(() => {
  const h = handles.value.find(o => o.key === hovered.value)
  if (!h) return
  const l = Math.hypot(...h.up)
  if (l < 1) return
  const [x, y] = [(h.up[0] / l) * 36, (h.up[1] / l) * 36]
  return { x1: h.at[0] - x, y1: h.at[1] - y, x2: h.at[0] + x, y2: h.at[1] + y }
})

const hint = computed(() => (view.points
  ? 'Drag a point to raise it (Alt: apart from its copies), double-click the piece to add one, Shift-drag to move the view'
  : 'Drag to rotate, Shift-drag to move, scroll to zoom, double-click to reset'))

// ---- Pointer ----

const pointers = new Map<number, [number, number]>()
let panning = false
const spread = () => {
  const [a, b] = [...pointers.values()]
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}
function onDown(e: PointerEvent) {
  if (raise) return
  host.value!.setPointerCapture(e.pointerId)
  const h = pointers.size || e.button ? undefined : pick(e)
  if (h) { hovered.value = h.key; startRaise(e, h); return }
  panning = e.button > 0 || e.shiftKey
  pointers.set(e.pointerId, [e.clientX, e.clientY])
}
function onMove(e: PointerEvent) {
  if (raise) { if (e.pointerId === raise.id) moveRaise(e); return }
  if (!pointers.size) hovered.value = pick(e)?.key
  const last = pointers.get(e.pointerId)
  if (!last) return
  const before = pointers.size === 2 ? spread() : 0
  const d: Vec2 = [e.clientX - last[0], e.clientY - last[1]]
  pointers.set(e.pointerId, [e.clientX, e.clientY])
  if (pointers.size === 1 && !panning) { turn(...d); return }
  // Two fingers: each moves the middle by half
  const share = 1 / pointers.size
  pan = [pan[0] + d[0] * share, pan[1] + d[1] * share]
  if (before) {
    const r = host.value!.getBoundingClientRect(), [a, b] = [...pointers.values()]
    setZoom((zoom * spread()) / before, [(a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top])
  } else placeCamera()
}
function onUp(e: PointerEvent) {
  if (raise?.id === e.pointerId) endRaise()
  pointers.delete(e.pointerId)
  draw() // goes on turning by itself
}
const onWheel = (e: WheelEvent) => setZoom(zoom * Math.exp(-e.deltaY * 0.001), screen(e))

let observer: ResizeObserver | undefined
onMounted(() => {
  const el = host.value!
  renderer = new WebGLRenderer({ antialias: true, alpha: true })
  renderer.shadowMap.enabled = true
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  el.append(renderer.domElement)
  observer = new ResizeObserver(() => {
    if (!el.clientWidth || !el.clientHeight) return
    renderer!.setSize(el.clientWidth, el.clientHeight)
    aspect = el.clientWidth / el.clientHeight
    placeCamera()
  })
  observer.observe(el)

  watch(() => [doc.solid, doc.symmetry], updateCopies, { immediate: true })
  watch([
    () => doc.solid, () => doc.symmetry, () => doc.parts,
    () => (view.thick || exporting.value) && [view.edge, view.thickness, view.joint, exporting.value],
  ], updateDesign, { immediate: true, deep: true })
  watch(() => doc.solid, () => { updateBase(); resetView() }, { immediate: true })
  watch(() => [view.color, view.customColor], updateColor)
  watch(() => [view.color, view.shadow], updateLights)
  watch(viewResets, resetView)
  watch(viewpoint, v => {
    if (!v) return
    model.quaternion.set(...v.turn).normalize()
    zoom = v.zoom
    pan = [0, 0]
    placeCamera()
  }, { immediate: true })
  preview.value = { image, viewpoint: () => ({ turn: model.quaternion.toArray() as [number, number, number, number], zoom }) }
  watch(() => [view.camera, view.points], draw)
  watch([editing, spinning], draw)
  watch(() => view.outline, on => { outline.visible = on; draw() }, { immediate: true })
  watch(() => view.base, on => { edges.visible = on; draw() }, { immediate: true })
})
onBeforeUnmount(() => {
  preview.value = undefined
  observer?.disconnect()
  cancelAnimationFrame(frame)
  design.dispose()
  ghost.dispose()
  outline.dispose()
  for (const o of [design, outline, edges, ball, glow]) o.geometry.dispose()
  for (const m of [...[...ghosts].flat(), outline.material, edges.material, ball.material, glow.material]) m.dispose()
  lights.forEach(l => l.dispose())
  renderer?.dispose()
})
</script>

<template>
  <section>
  <ViewBar />
  <div
    ref="host" class="preview" :class="{ hovered }"
    @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp"
    @wheel.prevent="onWheel" @dblclick="onDouble" @contextmenu.prevent @pointerleave="hovered = undefined"
  >
    <svg>
      <line v-if="guide" class="guide" v-bind="guide" />
      <g v-for="h in handles" :key="h.key" :class="{ behind: h.behind, selected: isSelected(h) }">
        <line v-if="h.h" :x1="h.foot[0]" :y1="h.foot[1]" :x2="h.at[0]" :y2="h.at[1]" />
        <rect :x="h.at[0] - 4" :y="h.at[1] - 4" width="8" height="8" :rx="h.smooth ? 4 : 0" />
      </g>
    </svg>
    <p class="hint">{{ hint }}</p>
  </div>
  </section>
</template>

<style scoped>
section { display: flex; flex-direction: column; }
.preview { flex: 1; min-height: 0; position: relative; overflow: hidden; cursor: grab; touch-action: none; }
.preview:active { cursor: grabbing; }
.preview.hovered { cursor: move; }
svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
rect { fill: var(--bg); stroke: var(--fg); }
line { stroke: var(--fg); stroke-dasharray: 2 3; }
.guide { stroke: var(--muted); stroke-dasharray: none; }
.selected rect { fill: var(--fg); }
.behind { opacity: 0.25; }
.preview :deep(canvas) { display: block; }
</style>
