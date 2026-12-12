import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: { target: 'es2020', cssMinify: true, rollupOptions: { input: { portal: 'index.html', lab: 'lab.html' } } },
  // the original simulation (repo root index.html) is read by its build test
  server: { fs: { allow: ['..'] } },
  test: { environment: 'jsdom', globals: true, css: { include: [/sim-bridge\/theme\.css/] } },
});
