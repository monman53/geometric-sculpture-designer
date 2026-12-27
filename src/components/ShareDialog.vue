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
  <button title="Picture and link of what the left pane shows" @click="open">Share</button>
  <dialog ref="dialog" aria-label="Share" @close="closed" @click.self="dialog!.close()">
    <div>
      <img v-if="src" :src="src" alt="The picture to share" />
      <nav>
        <button v-if="canShare" @click="share">Share…</button>
        <button v-if="canCopyImage" @click="copyImage">Copy image</button>
        <a :href="src" :download="`${NAME}.png`">Save image</a>
        <button @click="copyLink">Copy link</button>
        <a :href="post" target="_blank" rel="noopener">Post on X</a>
        <button class="close" @click="dialog!.close()">Close</button>
      </nav>
      <p>{{ note || 'The link opens this design. To show the picture in a post, attach it yourself.' }}</p>
    </div>
  </dialog>
</template>

<style scoped>
button, a {
  font: inherit; color: var(--fg); background: var(--bg); text-decoration: none; cursor: pointer;
  border: 1px solid var(--line); border-radius: 3px; padding: 3px 6px;
}
button:hover, a:hover { border-color: var(--muted); }
dialog {
  margin: auto; padding: 0; color: var(--fg); background: var(--bg);
  border: 1px solid var(--line); border-radius: 3px;
}
dialog::backdrop { background: rgb(0 0 0 / 0.4); }
div { display: grid; gap: 10px; padding: 12px; width: min(480px, 90vw); }
img { width: 100%; max-height: 60vh; object-fit: contain; border: 1px solid var(--line); }
nav { display: flex; flex-wrap: wrap; gap: 6px; }
nav a { margin: 0; }
.close { margin-left: auto; }
p { color: var(--muted); }
</style>
