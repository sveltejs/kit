import process from 'node:process';
import { sveltekit } from '@sveltejs/kit/vite';

/** @type {import('vite').UserConfig} */
const config = {
	plugins: [
		sveltekit({
			adapter: {
				name: 'watch-test',
				async adapt(builder) {
					await builder.generateFallback('.svelte-kit/watch/index.html');
					process.exit();
				}
			},
			outDir: '.svelte-kit/watch',
			output: {
				bundleStrategy: 'inline'
			}
		})
	]
};

export default config;
