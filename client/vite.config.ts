import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  server: {
    port: 5173,
    // Dev/test only: let Vite load the tests in ../test/client
    fs: { allow: [path.resolve(__dirname, '..')] },
    // In development the Flask API runs on :5000; in production Nginx proxies /api.
    proxy: {
      '/api': { target: process.env.VITE_API_PROXY ?? 'http://127.0.0.1:5000', changeOrigin: true },
    },
  },
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          charts: ['recharts'],
        },
      },
    },
  },
  // Unit and integration tests live in ../test/client (see test/client/README.md)
  test: {
    dir: path.resolve(__dirname, '../test/client'),
    include: ['{unit,integration}/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    globals: true,
    setupFiles: [path.resolve(__dirname, '../test/client/setup.ts')],
    css: false,
    // Heavy lazy-loaded pages (recharts) make parallel cold starts slow; keep the 3 s waits reliable
    maxWorkers: 3,
    // Absolute API URL so MSW can intercept fetch in Node
    env: { VITE_API_BASE: 'http://localhost/api' },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/vite-env.d.ts'],
      reporter: ['text-summary', 'text'],
      thresholds: { statements: 80, lines: 80, functions: 75, branches: 75 },
    },
  },
})
