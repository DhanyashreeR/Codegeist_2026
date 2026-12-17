import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'src/frontend',
  base: './',
  plugins: [react()],
  build: {
    outDir: '../../static/aca-ui',
    emptyOutDir: true,
    sourcemap: true,
  },
});
