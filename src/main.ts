import { createApp } from 'vue'
import App from './App.vue'
import { openLink } from './useDesign'

openLink()
window.addEventListener('hashchange', openLink)
createApp(App).mount('#app')
