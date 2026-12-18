import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-node';

/** @returns {import('vite').Plugin} */
function server_only_asset() {
	return {
		name: 'server-only-asset',
		apply: 'build',
		applyToEnvironment: (environment) => environment.config.consumer === 'server',
		resolveId(id) {
			if (id === 'virtual:server-only-data') return '\0virtual:server-only-data';
		},
		load(id) {
			if (id !== '\0virtual:server-only-data') return;
			const ref = this.emitFile({
				type: 'asset',
				fileName: 'server-only/data.txt',
				source: 'secret server data'
			});
			return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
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
			compilerOptions: { experimental: { async: true } },
			experimental: { remoteFunctions: true },
			adapter: adapter({
				envPrefix: 'MY_CUSTOM_'
			})
		})
	]
};

export default config;
