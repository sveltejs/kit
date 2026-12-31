import process from 'node:process';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import adapter from '@sveltejs/adapter-vercel';

export default defineConfig({
	plugins: [
		sveltekit({
			paths: { base: '/v1.0', relative: false },
			adapter: adapter({ static: !process.env.USE_FUNCTION })
		})
	]
});
