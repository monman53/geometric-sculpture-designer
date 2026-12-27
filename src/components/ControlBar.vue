<script setup lang="ts">
import { computed } from 'vue'
import type { SolidId } from '../geometry/solids'
import type { SymmetryId } from '../geometry/symmetry'
import { type ColorMode, RANGES, doc, setSolid, setSymmetry, sides, view } from '../useDesign'

const SOLIDS: [SolidId, string][] = [
  ['tetra', 'Tetrahedron'], ['cube', 'Cube'], ['octa', 'Octahedron'],
  ['dodeca', 'Dodecahedron'], ['icosa', 'Icosahedron'],
]
const COLORS: [ColorMode, string][] = [
  ['mathematica', 'Mathematica'], ['focus', 'Focus'], ['opaque', 'Focus, opaque'], ['lamp', 'Lamp'], ['faces', 'Faces'], ['custom', 'Custom'],
]
const symmetries = computed<[SymmetryId, string][]>(() => [
  ['rotation', `${sides.value}-fold`], ['mirror', `${sides.value}-fold + mirror`],
])
const solid = computed({ get: () => doc.solid, set: setSolid })
const symmetry = computed({ get: () => doc.symmetry, set: setSymmetry })
</script>

<template>
  <div class="bar">
    <label title="Solid"><span>Solid</span>
      <select v-model="solid">
        <option v-for="[id, name] in SOLIDS" :key="id" :value="id">{{ name }}</option>
      </select>
    </label>
    <label title="Symmetry"><span>Symmetry</span>
      <select v-model="symmetry">
        <option v-for="[id, name] in symmetries" :key="id" :value="id">{{ name }}</option>
      </select>
    </label>
    <label title="Color"><span>Color</span>
      <select v-model="view.color">
        <option v-for="[id, name] in COLORS" :key="id" :value="id">{{ name }}</option>
      </select>
      <input v-if="view.color === 'custom'" v-model="view.customColor" type="color" aria-label="Custom color" />
    </label>
    <span class="thick" title="Show the pieces with a thickness">
      <label><input v-model="view.thick" type="checkbox" /> Thick</label>
      <input v-model.number="view.thickness" type="range" aria-label="Thickness in mm" :min="RANGES.thickness[0]" :max="RANGES.thickness[1]" step="0.2" @input="view.thick = true" />
      <output>{{ Number(view.thickness).toFixed(1) }} mm</output>
    </span>
  </div>
</template>

<style scoped>
.bar, label, .thick { display: flex; align-items: center; gap: 6px; }
.bar { gap: 16px; }
label, output { color: var(--muted); }
input[type='range'] { width: 110px; }
output { width: 52px; }
input[type='color'] { width: 28px; height: 24px; padding: 0; border: 1px solid var(--line); background: none; }
/* The choices speak for themselves */
@media (max-width: 1200px) { label span { display: none; } .bar { gap: 8px; } }
</style>
