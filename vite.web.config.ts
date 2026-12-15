import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Web build of the same front used by Electron (`npm run dev:web` / `npm run build:web`).
 * In dev, /api is proxied to the Development server (server/main.ts, port 4320; never the Stable 4318).
 */
const SERVER = process.env.RICKOS_SERVER_URL || `http://127.0.0.1:${process.env.RICKOS_PORT || 4320}`

export default defineConfig({
  root: '.',
  publicDir: 'public',
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src')
    }
  },
  plugins: [react()],
  server: {
    host: process.env.RICKOS_WEB_HOST || '127.0.0.1',
    port: Number(process.env.RICKOS_WEB_PORT || 5320),
    strictPort: true,
    proxy: {
      '/api': { target: SERVER, changeOrigin: true }
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      // páginas sob demanda (src/components/PaginaPreguicosa.tsx): stores e helpers pequenos compartilhados entre
      // páginas viravam chunks de centenas de bytes; abaixo de 10 kB o Rollup os junta a um vizinho quando isso não
      // muda a ordem de execução (menos requisições). manualChunks por módulo foi descartado: puxava código comum
      // para os chunks de página e o principal passava a importá-los já no início.
      output: { experimentalMinChunkSize: 10_000 }
    }
  }
})
