import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwind from '@tailwindcss/vite';

// The viewer (R10.1). `npm run check:viewer` builds into another folder and compares it with `viewer/`.
export default defineConfig({
	base: './',
	plugins: [vue(), tailwind()],
	build: {
		outDir: process.env.TEST_KIT_VIEWER_OUT ?? '../viewer',
		emptyOutDir: true,
		sourcemap: false,
		chunkSizeWarningLimit: 700,
		rolldownOptions: {
			output: {
				// One script: the server and the exports know a fixed list of viewer files (R10.13).
				codeSplitting: false,
				entryFileNames: 'app.js',
				assetFileNames: 'style[extname]',
			},
		},
	},
	test: { environment: 'jsdom', include: ['src/**/*.spec.js'] },
});
