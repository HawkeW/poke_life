import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
export default defineConfig({
  plugins: [vue()],
  server: { host: '127.0.0.1', port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: {
    rollupOptions: {
      input: {
        room: resolve(import.meta.dirname, 'index.html'),
        pet: resolve(import.meta.dirname, 'pet.html'),
      },
    },
  },
})
