import { sveltekit } from '@sveltejs/kit/vite';

/** @type {import('vite').UserConfig} */
export default {
	plugins: [sveltekit()],
	worker: {
		plugins: () => [
			{
				name: 'worker-resolver',
				enforce: 'pre',
				resolveId(id) {
					if (id === './server/secret.js') console.log('resolving secret');
				}
			}
		]
	}
};
