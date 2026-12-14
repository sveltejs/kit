import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '../../../index.js';

/** @returns {import('vite').Plugin} */
function server_only_asset() {
	let ssr = false;
	return {
		name: 'server-only-asset',
		apply: 'build',
		configResolved(config) {
			ssr = !!config.build?.ssr;
		},
		resolveId(id) {
			if (ssr && id === 'virtual:server-only-data') return '\0virtual:server-only-data';
		},
		load(id) {
			if (!ssr || id !== '\0virtual:server-only-data') return;
			const ref = this.emitFile({
				type: 'asset',
				fileName: 'server-only/data.txt',
				source: 'secret server data'
			});
			return `export default "__VITE_ASSET__${ref}__";`;
		}
	};
}

/** @type {import('vite').UserConfig} */
const config = {
	build: {
		minify: false
	},
	plugins: [
		server_only_asset(),
		sveltekit({
			adapter: adapter({
				envPrefix: 'MY_CUSTOM_'
			}),
			typescript: {
				config(config) {
					config.include.push('../playwright.config.js');
				}
			}
		})
	]
};

export default config;
