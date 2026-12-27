<script setup lang="ts">
import { computed, ref } from 'vue'
import { encode } from '../share'
import { preview, sharedState } from '../useDesign'

const NAME = 'geometric-sculpture'
const dialog = ref<HTMLDialogElement>()
const image = ref<Blob>()
const src = ref('')
const link = ref('')
const note = ref('')

async function open() {
  if (!preview.value) return
  note.value = ''
  try {
    const code = encode(sharedState()), blob = await preview.value.image()
    image.value = blob
    src.value = URL.createObjectURL(blob)
    link.value = `${location.origin}${location.pathname}#d=${code}`
    dialog.value!.showModal()
  } catch (e) { console.error(e) }
}
function closed() {
  URL.revokeObjectURL(src.value)
  src.value = ''
}

const file = computed(() => image.value && new File([image.value], `${NAME}.png`, { type: 'image/png' }))
const canShare = computed(() => !!file.value && !!navigator.canShare?.({ files: [file.value] }))
const canCopyImage = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
const post = computed(() => `https://x.com/intent/post?${new URLSearchParams({ text: 'My geometric sculpture', url: link.value })}`)

async function attempt(what: () => Promise<unknown>, done: string) {
  try {
    await what()
    note.value = done
  } catch (e) {
    if ((e as Error).name !== 'AbortError') note.value = 'That did not work in this browser'
  }
}
const share = () => attempt(() => navigator.share({ files: [file.value!], text: link.value }), '')
const copyImage = () => attempt(() => navigator.clipboard.write([new ClipboardItem({ 'image/png': image.value! })]), 'Image copied')
const copyLink = () => attempt(() => navigator.clipboard.writeText(link.value), 'Link copied')
</script>

<template>
  <button class="share" title="Share a picture or a link" aria-label="Share" @click="open">
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M8 10V1.5M5 4.2 8 1.5l3 2.7M4.5 7H3v7.5h10V7h-1.5" />
    </svg>
  </button>
  <dialog ref="dialog" aria-label="Share" @close="closed" @click.self="dialog!.close()">
    <div class="sheet">
      <img v-if="src" :src="src" alt="The picture to share" />
      <nav>
        <button v-if="canShare" @click="share">Share…</button>
        <button v-if="canCopyImage" @click="copyImage">Copy image</button>
        <a class="button" :href="src" :download="`${NAME}.png`">Save image</a>
        <button @click="copyLink">Copy link</button>
        <a class="button" :href="post" target="_blank" rel="noopener">Post on X</a>
        <button class="close" @click="dialog!.close()">Close</button>
      </nav>
      <p>{{ note || 'The link opens this design. To show the picture in a post, attach it yourself.' }}</p>
    </div>
  </dialog>
</template>

<style scoped>
.share { display: flex; margin-left: auto; padding: 3px 6px; }
.sheet { width: min(480px, 90vw); }
img { width: 100%; max-height: 60vh; object-fit: contain; border: 1px solid var(--line); }
nav { display: flex; flex-wrap: wrap; gap: 6px; }
.close { margin-left: auto; }
p { color: var(--muted); }
</style>
