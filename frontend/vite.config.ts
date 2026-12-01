import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // In development the browser only talks to Vite (port 5173); Vite forwards /api to the
    // backend. Same origin for the browser, so the session cookie works without CORS.
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
})
