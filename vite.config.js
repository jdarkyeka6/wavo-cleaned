import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Root-relative assets must resolve from nested chat URLs.
  base: '/',
  plugins: [react()],
})
