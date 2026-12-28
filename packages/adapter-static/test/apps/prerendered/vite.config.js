import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';

/** @type {import('vite').UserConfig} */
const config = {
	build: {
		minify: false
	},
	plugins: [
		sveltekit({
			adapter: {
				name: 'test-static',
				async adapt(builder) {
					await adapter().adapt(builder);
					await adapter({ pages: 'pages', assets: 'assets' }).adapt(builder);
				}
			}
		})
	]
};

export default config;
