<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { getSolid } from '../geometry/solids'
import { isRaised } from '../geometry/surface'
import { faceTemplate, templateSvg } from '../geometry/template'
import { buildPrint, toStl } from '../geometry/thick'
import ShareDialog from './ShareDialog.vue'
import { parse, toFile } from '../share'
import { RANGES, doc, inRange, openShared, sharedState, sides, sizesValid, view } from '../useDesign'

const raised = computed(() => isRaised(doc.parts[0]))
const template = computed(() => faceTemplate(doc.parts[0].paths, sides.value, doc.symmetry))
const count = computed(() => getSolid(doc.solid).faces.length)
const drawn = computed(() => template.value.pieces > 0)
const cutting = computed(() => {
  const n = template.value.pieces
  return n > 1 ? `cut ${count.value}, ${n} loose pieces each` : `cut ${count.value}`
})
const name = computed(() => `${doc.solid}-${view.edge}mm`)

function save(data: BlobPart, type: string, file: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  Object.assign(document.createElement('a'), { href: url, download: file }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const exportSvg = () => save(
  templateSvg(template.value, view.edge, `${name.value}, ${cutting.value}`), 'image/svg+xml', `${name.value}.svg`)

const exportFile = () => save(toFile(sharedState()), 'application/json', `${doc.solid}.json`)

const picker = ref<HTMLInputElement>()
async function importFile() {
  const file = picker.value!.files?.[0]
  if (!file) return
  const shared = file.size < 1e6 ? parse(await file.text()) : undefined
  picker.value!.value = '' // so that the same file can be chosen again
  if (shared) openShared(shared)
  await nextTick() // changing the design clears the message
  result.value = shared ? '' : 'not a design file'
}

const busy = ref(false)
const result = ref('') // of the last STL, until something changes
watch([doc, () => [view.edge, view.thickness, view.joint]], () => { result.value = '' }, { deep: true })

// Large, so loaded only when needed
let library: ReturnType<typeof load> | undefined
async function load() {
  const [{ default: init }, { default: url }] = await Promise.all([
    import('manifold-3d'), import('manifold-3d/manifold.wasm?url'),
  ])
  const wasm = await init({ locateFile: () => url })
  wasm.setup()
  return wasm
}

async function exportStl() {
  busy.value = true
  result.value = 'working…'
  try {
    library ??= load()
    const wasm = await library.catch(e => { library = undefined; throw e })
    await new Promise(r => setTimeout(r, 30)) // let the message appear
    const print = buildPrint(wasm, doc, view)
    save(toStl(print), 'model/stl', `${name.value}.stl`)
    result.value = `${print.parts === 1 ? 'one part' : `${print.parts} loose parts`}, ${Math.round(print.size)} mm`
  } catch (e) {
    console.error(e)
    result.value = 'export failed'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="export">
    <label>Edge
      <input v-model.number="view.edge" type="number" :class="{ bad: !inRange('edge', view.edge) }" :min="RANGES.edge[0]" :max="RANGES.edge[1]" /> mm
    </label>
    <label title="Show the thickness and joints of the printed object">
      <input v-model="view.thick" type="checkbox" /> Thick
    </label>
    <label>
      <input v-model.number="view.thickness" type="range" aria-label="Thickness in mm" :min="RANGES.thickness[0]" :max="RANGES.thickness[1]" step="0.2" @input="view.thick = true" />
      <output>{{ view.thickness.toFixed(1) }} mm</output>
    </label>
    <label title="Diameter of the balls that hold pieces together where they only meet at a point, 0 for none">Joint
      <input v-model.number="view.joint" type="number" :class="{ bad: !inRange('joint', view.joint) }" :min="RANGES.joint[0]" :max="RANGES.joint[1]" /> mm
    </label>
    <button :disabled="!drawn || !sizesValid || busy" title="The whole object with its thickness, merged for 3D printing" @click="exportStl">Export STL</button>
    <button :disabled="!drawn || raised || !sizesValid" :title="raised ? 'Only for flat designs' : `Cutting template of one face in real size: ${cutting}`" @click="exportSvg">Export SVG</button>
    <button title="Save the design with its looks as a file, to import it again" @click="exportFile">Export JSON</button>
    <button title="Open an exported JSON file" @click="picker!.click()">Import</button>
    <input ref="picker" type="file" accept=".json,application/json" hidden @change="importFile" />
    <ShareDialog />
    <span>{{ result || (drawn && !raised ? cutting : '') }}</span>
  </div>
</template>

<style scoped>
.export { flex-wrap: wrap; }
.bad { outline: 1px solid var(--fg); }
.export, label { display: flex; align-items: center; gap: 6px; color: var(--muted); }
input, button {
  font: inherit; color: var(--fg); background: var(--bg);
  border: 1px solid var(--line); border-radius: 3px; padding: 3px 6px;
}
input { accent-color: var(--fg); }
input[type='number'] { width: 60px; }
input[type='range'] { width: 110px; padding: 0; }
output { width: 52px; }
/* A fixed width: the header must not wrap differently, and move the panes, while editing */
span { width: 170px; white-space: nowrap; }
button { cursor: pointer; }
button:hover:enabled { border-color: var(--muted); }
button:disabled { opacity: 0.5; cursor: default; }
</style>
