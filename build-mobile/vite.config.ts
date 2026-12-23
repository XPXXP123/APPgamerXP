import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// base './' mantém o build do PWA/APK (WebView Capacitor) funcionando em file://
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5174
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx']
  }
})
