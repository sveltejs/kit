import { sveltekit } from '@sveltejs/kit/vite';

/** @type {import('vite').UserConfig} */
export default {
	plugins: [sveltekit()],
	worker: {
		plugins: () => [
			{
				name: 'worker-resolver',
				resolveId(id, importer) {
					if (id === 'virtual:secret') {
						console.log('resolving virtual:secret');
						return this.resolve('./server/secret.js', importer);
					}
				}
			}
		]
	}
};
