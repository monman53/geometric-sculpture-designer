<script setup lang="ts">
import ControlBar from './components/ControlBar.vue'
import EditorPane from './components/EditorPane.vue'
import FileBar from './components/FileBar.vue'
import PreviewPane from './components/PreviewPane.vue'
</script>

<template>
  <header>
    <ControlBar />
    <FileBar />
    <a class="github" href="https://github.com/monman53/geometric-sculpture-designer" target="_blank" rel="noopener" title="GitHub" aria-label="GitHub">
      <svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor">
        <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
      </svg>
    </a>
  </header>
  <main>
    <PreviewPane />
    <EditorPane />
  </main>
</template>

<style>
/* Neutral greys only (R = G = B) */
:root {
  color-scheme: light dark;
  --bg: #fff;
  --fg: #111;
  --muted: #666;
  --line: #ddd;
  font: 13px/1.4 system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #1a1a1a; --fg: #eee; --muted: #999; --line: #3a3a3a; }
}
* { box-sizing: border-box; margin: 0; }
html, body, #app { height: 100%; }
body { color: var(--fg); background: var(--bg); }
#app { display: flex; flex-direction: column; }
button, .button, select, input[type='number'] {
  font: inherit; color: var(--fg); background: var(--bg); text-decoration: none;
  border: 1px solid var(--line); border-radius: 3px; padding: 2px 8px;
}
select, input[type='number'] { padding: 2px 4px; }
button, .button { cursor: pointer; white-space: nowrap; }
button:hover:enabled, .button:hover { border-color: var(--muted); }
button:disabled { color: var(--muted); opacity: 0.5; cursor: default; }
input { accent-color: var(--fg); }

/* Always one row: where it does not fit, it scrolls sideways */
header {
  display: flex; align-items: center; gap: 12px;
  padding: 8px 12px; border-bottom: 1px solid var(--line);
}
header, header * { flex-shrink: 0; }
header, .tools { overflow-x: auto; scrollbar-width: none; }
.github { display: flex; color: var(--muted); }
.github:hover { color: var(--fg); }
.tools { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 4px; padding: 8px 12px; }
.hint { position: absolute; bottom: 8px; left: 12px; right: 12px; color: var(--muted); pointer-events: none; user-select: none; }

dialog { margin: auto; padding: 0; color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 3px; }
dialog::backdrop { background: rgb(0 0 0 / 0.4); }
.sheet { display: grid; gap: 12px; padding: 12px; width: min(320px, 90vw); }

main { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; }
main > * { min-width: 0; min-height: 0; }
main > * + * { border-left: 1px solid var(--line); }
@media (max-width: 700px) {
  main { grid-template-columns: none; grid-template-rows: 1fr 1fr; }
  main > * + * { border-left: 0; border-top: 1px solid var(--line); }
  .tools { flex-wrap: nowrap; padding: 6px 12px; }
  .tools > * { flex-shrink: 0; }
  .hint { display: none; }
}
</style>
