<script setup lang="ts">
import { computed } from 'vue'
import type { SolidId } from '../geometry/solids'
import type { SymmetryId } from '../geometry/symmetry'
import { type CameraType, type ColorMode, doc, setSolid, setSymmetry, sides, view, viewResets } from '../useDesign'

const SOLIDS: [SolidId, string][] = [
  ['tetra', 'Tetrahedron'], ['cube', 'Cube'], ['octa', 'Octahedron'],
  ['dodeca', 'Dodecahedron'], ['icosa', 'Icosahedron'],
]
const COLORS: [ColorMode, string][] = [
  ['mathematica', 'Mathematica'], ['focus', 'Focus'], ['opaque', 'Focus, opaque'], ['lamp', 'Lamp'], ['faces', 'Faces'], ['custom', 'Custom'],
]
const otherCamera = computed<CameraType>(() => (view.camera === 'perspective' ? 'orthographic' : 'perspective'))
const symmetries = computed<[SymmetryId, string][]>(() => [
  ['rotation', `${sides.value}-fold`], ['mirror', `${sides.value}-fold + mirror`],
])
const solid = computed({ get: () => doc.solid, set: setSolid })
const symmetry = computed({ get: () => doc.symmetry, set: setSymmetry })
</script>

<template>
  <div class="bar">
    <label>Solid
      <select v-model="solid">
        <option v-for="[id, name] in SOLIDS" :key="id" :value="id">{{ name }}</option>
      </select>
    </label>
    <label>Symmetry
      <select v-model="symmetry">
        <option v-for="[id, name] in symmetries" :key="id" :value="id">{{ name }}</option>
      </select>
    </label>
    <label>Color
      <select v-model="view.color">
        <option v-for="[id, name] in COLORS" :key="id" :value="id">{{ name }}</option>
      </select>
      <input v-if="view.color === 'custom'" v-model="view.customColor" type="color" aria-label="Custom color" />
    </label>
    <label title="Switch to the Focus colors while editing"><input v-model="view.autoFocus" type="checkbox" :disabled="view.color === 'focus' || view.color === 'opaque'" /> Auto focus</label>
    <button :title="`Switch the camera to ${otherCamera}`" @click="view.camera = otherCamera">{{ view.camera }}</button>
    <button class="plain" title="Put rotation, position and zoom of both panes back" @click="viewResets++">Reset view</button>
    <label><input v-model="view.shadow" type="checkbox" /> Shadow</label>
    <label><input v-model="view.outline" type="checkbox" /> Outline</label>
    <label><input v-model="view.base" type="checkbox" /> Base</label>
    <label title="Points in the preview that raise and lower the piece"><input v-model="view.points" type="checkbox" /> Points</label>
  </div>
</template>

<style scoped>
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; }
label { display: flex; align-items: center; gap: 6px; color: var(--muted); }
select {
  font: inherit; color: var(--fg); background: var(--bg);
  border: 1px solid var(--line); border-radius: 3px; padding: 3px 4px;
}
button {
  font: inherit; color: var(--fg); background: none; cursor: pointer; text-transform: capitalize;
  min-width: 96px; border: 1px solid var(--line); border-radius: 3px; padding: 3px 6px;
}
.plain { min-width: 0; text-transform: none; }
button:hover { border-color: var(--muted); }
input { accent-color: var(--fg); }
input[type='color'] { width: 28px; height: 24px; padding: 0; border: 1px solid var(--line); background: none; }
</style>
