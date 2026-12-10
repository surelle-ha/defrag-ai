import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-10',
  ssr: false,
  telemetry: false,
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  vite: {
    plugins: [tailwindcss()],
    clearScreen: false,
    server: { strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  },
  app: {
    head: {
      title: 'Defrag AI',
      link: [{ rel: 'icon', type: 'image/png', href: '/icon.png' }],
      meta: [
        { name: 'description', content: 'A little space to think. Your local desktop assistant.' },
      ],
    },
  },
})
