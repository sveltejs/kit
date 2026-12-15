import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';

/** @type {import('vite').UserConfig} */
const config = {
	build: {
		minify: false
	},
	plugins: [
		sveltekit({
			adapter: adapter({
				// vite's default `build.outDir`, which its preview server serves files from itself
				pages: 'dist',
				fallback: '200.html',
				precompress: true
			}),
			paths: {
				base: '/path-base'
			}
		})
	]
};

export default config;
