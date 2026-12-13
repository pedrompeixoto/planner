import { defineConfig } from 'vitest/config'
import solid from 'vite-plugin-solid'

export default defineConfig({
  plugins: [solid()],
  build: { target: 'es2022' },
  test: {
    environment: 'node',
    setupFiles: ['./test/setup.ts'],
  },
})
