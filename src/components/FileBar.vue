<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { getSolid } from '../geometry/solids'
import { isRaised } from '../geometry/surface'
import { faceTemplate, templateSvg } from '../geometry/template'
import { buildPrint, toStl } from '../geometry/thick'
import { parse, toFile } from '../share'
import { RANGES, doc, exporting, inRange, openShared, sharedState, sides, sizesValid, view } from '../useDesign'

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
  else alert('Not a design file')
}

const dialog = ref<HTMLDialogElement>()
function open() {
  exporting.value = true // the preview shows what will be printed
  dialog.value!.showModal()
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
  <div class="files">
    <button title="STL, SVG or JSON" @click="open">Export</button>
    <button title="Open an exported JSON file" @click="picker!.click()">Import</button>
    <input ref="picker" type="file" accept=".json,application/json" hidden @change="importFile" />
  </div>
  <dialog ref="dialog" class="side" aria-label="Export" @close="exporting = false" @click.self="dialog!.close()">
    <div class="sheet">
      <section>
        <h2>STL</h2>
        <p>The whole object with its thickness, for 3D printing</p>
        <label>Edge
          <span><input v-model.number="view.edge" type="number" :class="{ bad: !inRange('edge', view.edge) }" :min="RANGES.edge[0]" :max="RANGES.edge[1]" /> mm</span>
        </label>
        <label>Thickness
          <span><input v-model.number="view.thickness" type="number" step="0.2" :class="{ bad: !inRange('thickness', view.thickness) }" :min="RANGES.thickness[0]" :max="RANGES.thickness[1]" /> mm</span>
        </label>
        <label title="Diameter of the balls that hold pieces together where they only meet at a point, 0 for none">Joint
          <span><input v-model.number="view.joint" type="number" :class="{ bad: !inRange('joint', view.joint) }" :min="RANGES.joint[0]" :max="RANGES.joint[1]" /> mm</span>
        </label>
        <nav><button :disabled="!drawn || !sizesValid || busy" @click="exportStl">Export STL</button> <output>{{ result }}</output></nav>
      </section>
      <section>
        <h2>SVG</h2>
        <p>{{ raised ? 'Cutting template, only for flat designs' : `Cutting template of one face in real size: ${cutting}` }}</p>
        <nav><button :disabled="!drawn || raised || !sizesValid" @click="exportSvg">Export SVG</button></nav>
      </section>
      <section>
        <h2>JSON</h2>
        <p>The design with its looks, to import it again</p>
        <nav><button @click="exportFile">Export JSON</button><button class="close" @click="dialog!.close()">Close</button></nav>
      </section>
    </div>
  </dialog>
</template>

<style scoped>
.files { display: flex; gap: 6px; margin-left: auto; }
/* Over the editor, so that the preview stays in sight */
.side { margin: auto 24px auto auto; }
.side::backdrop { background: none; }
section { display: grid; gap: 8px; }
section + section { border-top: 1px solid var(--line); padding-top: 12px; }
h2 { font-size: inherit; }
p, label, output { color: var(--muted); }
label { display: flex; justify-content: space-between; align-items: center; }
nav { display: flex; align-items: center; gap: 8px; }
.close { margin-left: auto; }
input { width: 70px; }
.bad { outline: 1px solid var(--fg); }
@media (max-width: 700px) { .side { margin: auto auto 12px; } }
</style>
