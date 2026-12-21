import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    // Only Electron's Chromium runs this. Lowering to older syntax breaks xterm's mode reports ("i is not defined"),
    // which freezes a pane as soon as Codex or Antigravity asks for a terminal mode.
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
  },
})
