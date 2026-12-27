<script setup lang="ts">
import { computed, ref } from 'vue'
import ShareDialog from './ShareDialog.vue'
import { type CameraType, view, viewResets } from '../useDesign'

const otherCamera = computed<CameraType>(() => (view.camera === 'perspective' ? 'orthographic' : 'perspective'))
const ownFocus = computed(() => view.color === 'focus' || view.color === 'opaque')

const button = ref<HTMLButtonElement>()
const menu = ref<HTMLDivElement>()
function placeMenu() {
  const { left, bottom } = button.value!.getBoundingClientRect()
  Object.assign(menu.value!.style, { left: `${left}px`, top: `${bottom + 4}px` })
}
</script>

<template>
  <div class="tools">
    <button class="camera" :title="`Switch the camera to ${otherCamera}`" @click="view.camera = otherCamera">{{ view.camera }}</button>
    <button title="Put rotation, position and zoom of both panes back" @click="viewResets++">Reset view</button>
    <button ref="button" popovertarget="view-menu" title="What the preview shows">View ▾</button>
    <div id="view-menu" ref="menu" popover @beforetoggle="placeMenu">
      <label title="Pauses while you drag or edit"><input v-model="view.autoRotate" type="checkbox" /> Auto rotate</label>
      <label><input v-model="view.shadow" type="checkbox" /> Shadow</label>
      <label><input v-model="view.outline" type="checkbox" /> Outline</label>
      <label title="Edges of the solid"><input v-model="view.base" type="checkbox" /> Base</label>
      <label title="Points that raise and lower the piece"><input v-model="view.points" type="checkbox" /> Points</label>
      <label title="Switch to the Focus colors while editing"><input v-model="view.autoFocus" type="checkbox" :disabled="ownFocus" /> Auto focus</label>
    </div>
    <ShareDialog />
  </div>
</template>

<style scoped>
.camera { min-width: 96px; text-transform: capitalize; }
#view-menu {
  position: fixed; inset: auto; margin: 0; padding: 8px 12px; color: var(--fg); background: var(--bg);
  border: 1px solid var(--line); border-radius: 3px;
}
label { display: flex; align-items: center; gap: 6px; padding: 3px 0; }
</style>
