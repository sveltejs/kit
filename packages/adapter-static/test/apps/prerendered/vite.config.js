import path from 'node:path';
import process from 'node:process';
import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';

/** @returns {import('@sveltejs/kit').Adapter} */
function get_adapter() {
	switch (process.env.SEPARATE_DIRECTORIES) {
		case 'options':
			// deprecated
			return adapter({ pages: 'templates', assets: 'assets' });

		case 'wrapper': {
			// this is what the docs recommend
			const base = adapter({ out: 'templates' });

			return {
				...base,
				adapt: (builder) =>
					base.adapt({
						...builder,
						writeClient: () => builder.writeClient(path.resolve(import.meta.dirname, 'assets'))
					})
			};
		}

		default:
			return adapter();
	}
}

/** @type {import('vite').UserConfig} */
const config = {
	build: {
		minify: false
	},
	plugins: [
		sveltekit({
			adapter: get_adapter()
		})
	]
};

export default config;
