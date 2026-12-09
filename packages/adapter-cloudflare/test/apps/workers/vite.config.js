import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-cloudflare';

/** @type {import('vite').UserConfig} */
const config = {
	// This build-only fixture uses a builtin not yet recognized by Cloudflare's dev config.
	// Dev emulation is tracked in https://github.com/sveltejs/kit/issues/17528.
	optimizeDeps: { exclude: ['cloudflare:pipelines'] },
	build: {
		minify: false,
		sourcemap: true
	},
	plugins: [
		sveltekit({
			adapter: adapter()
		})
	]
};

export default config;
