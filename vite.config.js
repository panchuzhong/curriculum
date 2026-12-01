import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

/// <reference types="vitest/config" />
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const port = process.env.PORT || env.PORT || 8443;
  return {
    base: process.env.BASE || env.BASE || '/',
    plugins: [react()],
    test: {
      // Some service imports open the DB; tests needing files choose a temporary path.
      env: { DB_PATH: ':memory:' },
      exclude: ['tests/**', 'node_modules/**'],
    },
    server: {
      host: true,
      port: 5174,
      strictPort: true,
      proxy: {
        '/api': `http://localhost:${port}`
      }
    },
    build: {
      outDir: 'dist'
    }
  };
})
