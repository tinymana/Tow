import { defineConfig } from 'vite';
// base "./" keeps the built client portable: any static host or sub-folder works.
export default defineConfig({ root: import.meta.dirname, base: './', build: { outDir: '../dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1500 }, server: { port: 5173 } });
