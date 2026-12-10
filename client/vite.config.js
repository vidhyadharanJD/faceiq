import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
/* plain tags: no cross-origin mode needed, all files come from this server */
const plainTags = { name: 'plain-tags', enforce: 'post', transformIndexHtml: (html) => html.replace(/ crossorigin(?=[ >])/g, '') };
export default defineConfig({
  plugins: [react(), plainTags],
  server: { proxy: { '/api': 'http://127.0.0.1:7020' } },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900, target: ['es2019', 'safari13'], cssTarget: 'safari13' },
});
