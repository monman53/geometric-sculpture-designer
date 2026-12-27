<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  type Edit, type Ref, cut, dist, hasRef, isSmooth, join, joinable, makeCorner, makeSmooth,
  moveHandle, moveNodes, nearestSegment, remove, snap, splitSegment, splitSelected,
} from '../geometry/edit'
import { type Lift, type Path, toSvgPath } from '../geometry/path'
import { facePolygon } from '../geometry/solids'
import { heightAt, isRaised } from '../geometry/surface'
import { faceCopies } from '../geometry/symmetry'
import type { Vec2 } from '../geometry/vec'
import {
  beginEdit, canRedo, canUndo, commit, doc, editing, endEdit, flattenDesign, randomDesign, redo, resetDesign, sel, setLifts, setPaths,
  sides, undo, view, viewResets,
} from '../useDesign'

type Side = 'in' | 'out'
type Drag =
  | { kind: 'nodes'; start: Vec2; anchor?: Vec2; paths: Path[]; sel: Ref[]; picked?: Ref[]; lifts: Lift[]; carried: Set<Lift> }
  | { kind: 'handle'; ref: Ref; side: Side; smooth: boolean; paths: Path[] }
  | { kind: 'pen'; ref: Ref; closing: boolean; paths: Path[] }
  | { kind: 'marquee'; start: Vec2; sel: Ref[] }
  | { kind: 'pan'; last: Vec2 }

const svg = ref<SVGSVGElement>()
const tool = ref<'select' | 'pen'>('select')
const cursor = ref<Vec2>() // while drawing
const marquee = ref<[Vec2, Vec2]>()
const drawing = ref(false) // the last path is still being drawn
let drag: Drag | undefined
let downAt: Vec2 = [0, 0] // screen
let moved = false

const paths = computed(() => doc.parts[0].paths)
const lifts = computed(() => doc.parts[0].lifts ?? [])
const last = computed(() => paths.value.length - 1)

// ---- View: face units, y up <-> screen pixels, y down ----

const size = ref<Vec2>([1, 1])
const zoom = ref(1)
const pan = ref<Vec2>([0, 0])
const outline = computed(() => facePolygon(sides.value))
const unit = computed(() =>
  (Math.min(...size.value) / (2.5 * Math.hypot(...outline.value[0]))) * zoom.value)
const angle = ref(0) // of the view, in degrees clockwise
const turn = computed(() => {
  const a = (angle.value * Math.PI) / 180
  return { c: Math.cos(a), s: Math.sin(a) }
})
const toScreen = ([x, y]: Vec2): Vec2 => {
  const { c, s } = turn.value
  return [
    size.value[0] / 2 + pan.value[0] + (x * c + y * s) * unit.value,
    size.value[1] / 2 + pan.value[1] + (x * s - y * c) * unit.value,
  ]
}
const toFace = ([x, y]: Vec2): Vec2 => {
  const { c, s } = turn.value
  const u = (x - size.value[0] / 2 - pan.value[0]) / unit.value
  const v = (y - size.value[1] / 2 - pan.value[1]) / unit.value
  return [u * c + v * s, u * s - v * c]
}
const matrix = computed(() => {
  const { c, s } = turn.value, k = unit.value, [x, y] = toScreen([0, 0])
  return `matrix(${k * c} ${k * s} ${k * s} ${-k * c} ${x} ${y})`
})
/** Turn the view about its middle, also when it was moved. */
function rotateTo(to: number) {
  const a = ((to - angle.value) * Math.PI) / 180, [x, y] = pan.value
  pan.value = [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]
  angle.value = to
}
const resetView = () => { zoom.value = 1; pan.value = [0, 0]; angle.value = 0 }
const at = (e: MouseEvent): Vec2 => {
  const r = svg.value!.getBoundingClientRect()
  return [e.clientX - r.left, e.clientY - r.top]
}
function onWheel(e: WheelEvent) {
  const s = at(e), p = toFace(s)
  zoom.value = Math.min(20, Math.max(0.2, zoom.value * Math.exp(-e.deltaY * 0.001)))
  const q = toScreen(p)
  pan.value = [pan.value[0] + s[0] - q[0], pan.value[1] + s[1] - q[1]]
}

// ---- What is drawn ----

const closedPath = computed(() => paths.value.filter(p => p.closed).map(toSvgPath).join(''))
const openPath = computed(() => paths.value.filter(p => !p.closed).map(toSvgPath).join(''))
const copies = computed(() => faceCopies(sides.value, doc.symmetry).slice(1))
const middles = computed(() => outline.value.map((p, i): Vec2 => {
  const q = outline.value[(i + 1) % sides.value]
  return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
}))
/** The part of the face that the copies repeat: from corner to corner, half of that with mirroring. */
const sector = computed((): Vec2[] =>
  [[0, 0], outline.value[0], doc.symmetry === 'mirror' ? middles.value[0] : outline.value[1]])
const axes = computed(() =>
  doc.symmetry === 'mirror' ? [...outline.value, ...middles.value] : outline.value)
const nodes = computed(() => paths.value.flatMap((p, path) => p.nodes.map((n, node) => ({
  key: `${path}-${node}`, at: toScreen(n.p), smooth: isSmooth(n), selected: hasRef(sel.value, path, node),
}))))
const handles = computed(() => sel.value.flatMap(r => {
  const n = paths.value[r.path]?.nodes[r.node]
  if (!n) return []
  return (['in', 'out'] as Side[]).flatMap(side =>
    n[side] ? [{ ref: r, side, from: toScreen(n.p), at: toScreen(n[side]!) }] : [])
}))
const rubber = computed(() => {
  if (!drawing.value || !cursor.value || drag) return
  const n = paths.value[last.value]?.nodes.at(-1)
  return n && toSvgPath({ closed: false, nodes: [n, { p: cursor.value }] })
})
const box = computed(() => {
  if (!marquee.value) return
  const [a, b] = marquee.value
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]) }
})
const hint = computed(() => {
  if (tool.value === 'pen') {
    return drawing.value
      ? 'Click the first point to close, Enter to leave open'
      : 'Click for corners, drag for curves'
  }
  return sel.value.length
    ? 'Double-click a point to switch corner / smooth, Alt-drag a handle to bend it alone'
    : 'Double-click a line to add a point, scroll to zoom, Shift-drag to move the view'
})

// ---- Snapping ----

const SNAP = 8 // px
function snapped(q: Vec2, moving: Ref[]): Vec2 {
  if (!view.snap) return q
  const own = paths.value.flatMap((p, pi) =>
    p.nodes.filter((_, i) => !hasRef(moving, pi, i)).map(n => n.p))
  // Also the symmetric copies, so that neighbouring pieces can be made to meet
  const images = faceCopies(sides.value, doc.symmetry).flatMap(([a, b, c, d]) =>
    own.map(([x, y]): Vec2 => [a * x + c * y, b * x + d * y]))
  const o = outline.value, m = middles.value
  return snap(q,
    [...own, ...images, ...o, ...m, [0, 0]],
    [
      ...[...o, ...m].map((p): [Vec2, Vec2] => [[0, 0], p]),
      ...o.map((p, i): [Vec2, Vec2] => [p, o[(i + 1) % o.length]]),
    ],
    SNAP / unit.value)
}

// ---- Picking (screen distances) ----

const reach = (e: PointerEvent | MouseEvent) =>
  'pointerType' in e && e.pointerType === 'touch' ? 18 : 8
function pickHandle(s: Vec2, r: number) {
  return handles.value.filter(h => dist(h.at, s) < r).sort((a, b) => dist(a.at, s) - dist(b.at, s))[0]
}
function pickNode(s: Vec2, r: number): Ref | undefined {
  let best: Ref | undefined, d = r
  paths.value.forEach((p, path) => p.nodes.forEach((n, node) => {
    const k = dist(toScreen(n.p), s)
    // Among coinciding nodes a selected one wins, so it can be pulled off the others
    if (k < d - 1e-6 || (best && k < d + 1e-6 && hasRef(sel.value, path, node))) { best = { path, node }; d = k }
  }))
  return best
}
function pickSegment(s: Vec2, r: number) {
  const hit = nearestSegment(paths.value, toFace(s))
  return hit && hit.d * unit.value < r ? hit : undefined
}
const canvas = document.createElement('canvas').getContext('2d')!
const inside = (path: Path, [x, y]: Vec2) =>
  path.closed && canvas.isPointInPath(new Path2D(toSvgPath(path)), x, y)
const pickFill = (s: Vec2) => paths.value.findLastIndex(p => inside(p, toFace(s)))
/** Height points inside shapes that are selected as a whole. */
const liftsOf = (refs: Ref[]) => new Set(lifts.value.filter(l =>
  paths.value.some((p, i) => p.nodes.every((_, n) => hasRef(refs, i, n)) && inside(p, l.p))))
const allOf = (path: number): Ref[] => paths.value[path].nodes.map((_, node) => ({ path, node }))

// ---- Pointer ----

function onDown(e: PointerEvent) {
  if (drag) return
  press(e)
  if (drag && ['nodes', 'handle', 'pen'].includes((drag as Drag).kind)) beginEdit()
}
function press(e: PointerEvent) {
  const s = at(e), q = toFace(s), r = reach(e)
  downAt = s
  moved = false
  svg.value!.setPointerCapture(e.pointerId)
  if (e.button) { drag = { kind: 'pan', last: s }; return }
  if (tool.value === 'pen') { penDown(s, r); return }

  const h = pickHandle(s, r)
  const n = pickNode(s, r)
  // The node itself wins where both are within reach
  if (h && !(n && dist(toScreen(paths.value[n.path].nodes[n.node].p), s) <= dist(h.at, s))) {
    const node = paths.value[h.ref.path].nodes[h.ref.node]
    drag = { kind: 'handle', ref: h.ref, side: h.side, smooth: isSmooth(node), paths: paths.value }
    return
  }
  const hit = n ? undefined : pickSegment(s, r)
  const fill = n || hit ? -1 : pickFill(s)
  const picked: Ref[] = n ? [n]
    : hit ? [hit.seg, (hit.seg + 1) % paths.value[hit.path].nodes.length].map(node => ({ path: hit.path, node }))
    : fill >= 0 ? allOf(fill) : []
  if (!picked.length) {
    if (e.shiftKey) { drag = { kind: 'pan', last: s }; return }
    // Ctrl keeps what is selected
    if (!e.ctrlKey && !e.metaKey) sel.value = []
    drag = { kind: 'marquee', start: s, sel: sel.value }
    return
  }
  const had = picked.every(p => hasRef(sel.value, p.path, p.node))
  if (e.shiftKey) {
    const rest = sel.value.filter(a => !hasRef(picked, a.path, a.node))
    sel.value = had ? rest : [...rest, ...picked]
    if (had) return
  } else if (!had) sel.value = picked
  drag = {
    kind: 'nodes', start: q, paths: paths.value, sel: sel.value,
    anchor: n && paths.value[n.path].nodes[n.node].p,
    picked: e.shiftKey ? undefined : picked,
    lifts: lifts.value, carried: liftsOf(sel.value),
  }
}

function penDown(s: Vec2, r: number) {
  const current = drawing.value ? paths.value[last.value] : undefined
  if (current) {
    const near = (i: number) => dist(toScreen(current.nodes.at(i)!.p), s) < r
    if (current.nodes.length > 1 && near(0)) {
      const closed = paths.value.map((p, i) => (i === last.value ? { ...p, closed: true } : p))
      setPaths(closed)
      sel.value = [{ path: last.value, node: 0 }]
      drag = { kind: 'pen', ref: sel.value[0], closing: true, paths: closed }
      return
    }
    if (near(-1)) { finish(); return } // also the second half of a double-click
  }
  const p = snapped(toFace(s), [])
  const next = current
    ? paths.value.map((q, i) => (i === last.value ? { ...q, nodes: [...q.nodes, { p }] } : q))
    : [...paths.value, { closed: false, nodes: [{ p }] }]
  setPaths(next)
  drawing.value = true
  sel.value = [{ path: next.length - 1, node: next[next.length - 1].nodes.length - 1 }]
  drag = { kind: 'pen', ref: sel.value[0], closing: false, paths: next }
}

function onMove(e: PointerEvent) {
  const s = at(e), q = toFace(s)
  if (!drag) {
    cursor.value = tool.value === 'pen' ? snapped(q, []) : undefined
    return
  }
  // Ignore the small movement of an ordinary click
  if (!moved && dist(s, downAt) < 3) return
  moved = true
  if (drag.kind === 'pan') {
    pan.value = [pan.value[0] + s[0] - drag.last[0], pan.value[1] + s[1] - drag.last[1]]
    drag.last = s
  } else if (drag.kind === 'nodes') {
    let d: Vec2 = [q[0] - drag.start[0], q[1] - drag.start[1]]
    if (drag.anchor) {
      const t = snapped([drag.anchor[0] + d[0], drag.anchor[1] + d[1]], drag.sel)
      d = [t[0] - drag.anchor[0], t[1] - drag.anchor[1]]
    }
    setPaths(moveNodes(drag.paths, drag.sel, d))
    const { carried } = drag
    if (carried.size) setLifts(drag.lifts.map(l => (carried.has(l) ? { ...l, p: [l.p[0] + d[0], l.p[1] + d[1]] } : l)))
  } else if (drag.kind === 'handle') {
    setPaths(moveHandle(drag.paths, drag.ref, drag.side, q, drag.smooth && !e.altKey))
  } else if (drag.kind === 'pen') {
    const { p } = drag.paths[drag.ref.path].nodes[drag.ref.node]
    const back: Vec2 = [2 * p[0] - q[0], 2 * p[1] - q[1]]
    const pulled = moveHandle(drag.paths, drag.ref, 'in', back, false)
    setPaths(drag.closing ? pulled : moveHandle(pulled, drag.ref, 'out', q, false))
  } else {
    marquee.value = [drag.start, s]
    const { x, y, width, height } = box.value!
    const boxed = paths.value.flatMap((p, path) => p.nodes.flatMap((n, node) => {
      const [u, v] = toScreen(n.p)
      return u >= x && u <= x + width && v >= y && v <= y + height ? [{ path, node }] : []
    }))
    const kept = drag.sel
    sel.value = [...kept, ...boxed.filter(r => !hasRef(kept, r.path, r.node))]
  }
}

function onUp() {
  if (!drag) return
  const closed = drag.kind === 'pen' && drag.closing
  // A plain click narrows a larger selection down to what was clicked
  if (drag.kind === 'nodes' && drag.picked && !moved) sel.value = drag.picked
  drag = undefined
  if (editing.value) endEdit()
  marquee.value = undefined
  cursor.value = undefined
  commit()
  if (closed) { drawing.value = false; tool.value = 'select' }
}

function onDouble(e: MouseEvent) {
  if (tool.value === 'pen') return
  const s = at(e), n = pickNode(s, 8)
  if (n) {
    const { in: i, out: o } = paths.value[n.path].nodes[n.node]
    setPaths((i || o ? makeCorner : makeSmooth)(paths.value, [n]))
    commit()
    return
  }
  const hit = pickSegment(s, 8)
  if (hit) {
    const height = heightAt(doc.parts[0])
    apply({
      paths: paths.value.map((p, i) => (i === hit.path ? splitSegment(p, hit.seg, hit.t, height) : p)),
      sel: [{ path: hit.path, node: hit.seg + 1 }],
    })
  } else if (pickFill(s) < 0) resetView()
}

// ---- Commands ----

/** An edit without dragging. */
const pulse = () => { beginEdit(); endEdit() }
function apply(e: Edit) {
  pulse()
  setPaths(e.paths)
  sel.value = e.sel
  commit()
}
const split = () => run((p, s) => splitSelected(p, s, heightAt(doc.parts[0])))
function erase() {
  pulse()
  const gone = liftsOf(sel.value)
  setPaths(remove(paths.value, sel.value).paths)
  setLifts(paths.value.length ? lifts.value.filter(l => !gone.has(l)) : [])
  sel.value = []
  commit()
}
/** Stop drawing, dropping a path that never got a second point. */
function finish() {
  if (drawing.value && (paths.value[last.value]?.nodes.length ?? 0) < 2) setPaths(paths.value.slice(0, -1))
  drawing.value = false
  sel.value = []
  commit()
}
function setTool(t: 'select' | 'pen') {
  if (drawing.value) finish()
  tool.value = t
  sel.value = []
}
function travel(step: () => void) {
  if (drag) return
  const count = paths.value.length
  step()
  // Undoing past the first point of the path being drawn ends the drawing
  if (paths.value.length !== count || paths.value[last.value]?.closed !== false) drawing.value = false
}
const run = (f: (p: Path[], s: Ref[]) => Edit) => apply(f(paths.value, sel.value))
const reshape = (f: (p: Path[], s: Ref[]) => Path[]) => { pulse(); setPaths(f(paths.value, sel.value)); commit() }
const same = (e: Edit) => JSON.stringify(e.paths) === JSON.stringify(paths.value)

function randomize() {
  setTool('select')
  randomDesign()
}

const busy = computed(() => drawing.value || !sel.value.length)
const canSplit = computed(() => !busy.value && !same(splitSelected(paths.value, sel.value)))
const canCut = computed(() => !busy.value && !same(cut(paths.value, sel.value)))
const canJoin = computed(() => !busy.value && !!joinable(paths.value, sel.value))

function onKey(e: KeyboardEvent) {
  const el = e.target as HTMLElement
  if (el.matches('select, input[type=number]') || drag || document.querySelector('dialog[open]')) return
  const key = e.key.toLowerCase()
  if (e.ctrlKey || e.metaKey) {
    if (key === 'z') travel(e.shiftKey ? redo : undo)
    else if (key === 'y') travel(redo)
    else if (key === 'a') { if (!drawing.value) sel.value = paths.value.flatMap((_, i) => allOf(i)) }
    else return
  } else if (e.altKey) return
  else if (key === 'delete' || key === 'backspace') { if (!busy.value) erase() }
  else if (key === 'escape') { if (drawing.value) finish(); else setTool('select') }
  else if (key === 'enter' && drawing.value) finish()
  else if (key === 'v') setTool('select')
  else if (key === 'p') setTool('pen')
  else if (key === 'r') randomize()
  else return
  e.preventDefault()
}

watch(viewResets, resetView)
watch(() => doc.solid, () => {
  drawing.value = false
  sel.value = []
  resetView()
})

let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(() => {
    const { width, height } = svg.value!.getBoundingClientRect()
    if (width && height) size.value = [width, height]
  })
  observer.observe(svg.value!)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <section class="editor">
    <div class="tools">
      <button :class="{ on: tool === 'select' }" title="Select and move (V)" @click="setTool('select')">Select</button>
      <button :class="{ on: tool === 'pen' }" title="Draw a new path (P)" @click="setTool('pen')">Pen</button>
      <i />
      <button :disabled="!canSplit" title="Add a point in the middle of the selected line" @click="split">Split</button>
      <button :disabled="!canCut" title="Cut the path open at the selected points" @click="run(cut)">Cut</button>
      <button :disabled="!canJoin" title="Connect two selected ends" @click="run(join)">Join</button>
      <button :disabled="busy" title="Make the selected points smooth" @click="reshape(makeSmooth)">Smooth</button>
      <button :disabled="busy" title="Make the selected points corners" @click="reshape(makeCorner)">Corner</button>
      <button :disabled="busy" title="Delete the selected points (Del)" @click="erase">Delete</button>
      <i />
      <button :disabled="!canUndo" title="Undo (Ctrl+Z)" @click="travel(undo)">Undo</button>
      <button :disabled="!canRedo" title="Redo (Ctrl+Shift+Z)" @click="travel(redo)">Redo</button>
      <button :disabled="!isRaised(doc.parts[0]) && !lifts.length" title="Put the whole piece back on the face" @click="flattenDesign">Flatten</button>
      <button title="Random shape for this face and symmetry (R)" @click="randomize">Random</button>
      <button title="Back to the sample shape" @click="setTool('select'); resetDesign()">Reset</button>
      <label><input v-model="view.snap" type="checkbox" /> Snap</label>
      <label title="Turn this view, double-click to reset">Rotate
        <input type="range" min="-180" max="180" :value="angle" @input="rotateTo(Number(($event.target as HTMLInputElement).value))" @dblclick="rotateTo(0)" />
        <output>{{ angle }}°</output>
      </label>
    </div>
    <svg
      ref="svg" :class="tool" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp"
      @pointercancel="onUp" @pointerleave="cursor = undefined" @dblclick="onDouble"
      @wheel.prevent="onWheel" @contextmenu.prevent
    >
      <g class="shapes" :transform="matrix">
        <path class="rest" :d="`M${outline.join('L')}ZM${sector.join('L')}Z`" />
        <polygon class="outline" :points="outline.join(' ')" />
        <line v-for="(p, i) in axes" :key="i" class="axis" x1="0" y1="0" :x2="p[0]" :y2="p[1]" />
        <path v-for="(m, i) in copies" :key="i" class="copy" :d="closedPath" :transform="`matrix(${m})`" />
        <polygon class="sector" :points="sector.join(' ')" />
        <path class="design" :d="closedPath" />
        <path class="open" :d="openPath" />
        <path v-if="rubber" class="rubber" :d="rubber" />
      </g>
      <circle v-for="(l, i) in lifts" :key="i" class="lift" :cx="toScreen(l.p)[0]" :cy="toScreen(l.p)[1]" r="3" />
      <g v-for="h in handles" :key="`${h.ref.path}-${h.ref.node}-${h.side}`" class="handle">
        <line :x1="h.from[0]" :y1="h.from[1]" :x2="h.at[0]" :y2="h.at[1]" />
        <circle :cx="h.at[0]" :cy="h.at[1]" r="3.5" />
      </g>
      <rect
        v-for="n in nodes" :key="n.key" class="node" :class="{ selected: n.selected }"
        :x="n.at[0] - 4" :y="n.at[1] - 4" width="8" height="8" :rx="n.smooth ? 4 : 0"
      />
      <circle v-if="rubber && cursor" class="handle" :cx="toScreen(cursor)[0]" :cy="toScreen(cursor)[1]" r="2.5" />
      <rect v-if="box" class="marquee" v-bind="box" />
    </svg>
    <p class="hint">{{ hint }}</p>
  </section>
</template>

<style scoped>
.editor { position: relative; display: flex; flex-direction: column; }
.tools { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 8px 12px; }
.tools i { width: 8px; }
.tools label { display: flex; align-items: center; gap: 6px; margin-left: 8px; color: var(--muted); }
.tools input { accent-color: var(--fg); }
.tools input[type='range'] { width: 110px; }
.tools output { width: 38px; }
button {
  font: inherit; color: var(--fg); background: none; cursor: pointer;
  border: 1px solid var(--line); border-radius: 3px; padding: 2px 8px;
}
button:hover:enabled { border-color: var(--muted); }
button:disabled { color: var(--muted); opacity: 0.5; cursor: default; }
button.on { color: var(--bg); background: var(--fg); border-color: var(--fg); }
svg { flex: 1; min-height: 0; width: 100%; display: block; touch-action: none; user-select: none; }
svg.pen { cursor: crosshair; }
.shapes * { vector-effect: non-scaling-stroke; }
.outline { fill: none; stroke: var(--muted); }
.axis { stroke: var(--line); }
.copy { fill: var(--fg); fill-opacity: 0.12; fill-rule: evenodd; }
/* The part of the face that is being designed stays clear, the rest of it is shaded */
.rest { fill: var(--fg); fill-opacity: 0.07; fill-rule: evenodd; }
.sector { fill: none; stroke: var(--fg); stroke-width: 2.5; stroke-linejoin: round; }
.design { fill: var(--fg); fill-opacity: 0.45; fill-rule: evenodd; stroke: var(--fg); stroke-width: 1.5; }
.open, .rubber { fill: none; stroke: var(--fg); stroke-width: 1.5; }
.rubber { stroke-width: 1; stroke-dasharray: 4 3; }
.handle { stroke: var(--muted); fill: var(--bg); }
.lift { fill: none; stroke: var(--fg); }
.node { fill: var(--bg); stroke: var(--fg); }
.node.selected { fill: var(--fg); }
.marquee { fill: var(--fg); fill-opacity: 0.06; stroke: var(--muted); }
.hint { position: absolute; bottom: 8px; left: 12px; right: 12px; color: var(--muted); pointer-events: none; }
</style>
