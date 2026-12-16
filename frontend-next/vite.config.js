import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwind from '@tailwindcss/vite';

// The 2.0 viewer (R10.20). Its build is not committed and does not ship until wave 2.0-R (R10.50).
export default defineConfig({
	base: './',
	plugins: [vue(), tailwind()],
	build: {
		outDir: process.env.TEST_KIT_VIEWER_NEXT_OUT ?? 'dist',
		emptyOutDir: true,
		sourcemap: false,
		rolldownOptions: {
			output: {
				entryFileNames: 'app.js',
				chunkFileNames: 'chunks/[name]-[hash].js',
				assetFileNames: 'style[extname]',
			},
		},
	},
	test: { environment: 'jsdom', include: ['src/**/*.spec.js'] },
});
