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
				fileName: '_app/immutable/server-only/data.txt',
				source: 'secret server data'
			});
			return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
		}
	};
}

/** @returns {import('vite').Plugin} */
function late_asset() {
	return {
		name: 'late-asset',
		apply: 'build',
		applyToEnvironment: (environment) => environment.config.consumer === 'server',
		generateBundle: {
			order: 'post',
			handler() {
				this.emitFile({
					type: 'asset',
					name: 'late.txt',
					source: 'emitted after the other assets'
				});
			}
		}
	};
}

/** @returns {import('vite').Plugin} */
function linked_asset() {
	return {
		name: 'linked-asset',
		apply: 'build',
		applyToEnvironment: (environment) => environment.config.consumer === 'server',
		generateBundle(_options, bundle) {
			const ref = this.emitFile({
				type: 'asset',
				name: 'linked.txt',
				originalFileName: 'src/routes/linked-asset/+server.js',
				source: 'linked by a plugin'
			});
			const url = `/${this.getFileName(ref)}`;
			for (const chunk of Object.values(bundle)) {
				if (chunk.type === 'chunk') chunk.code = chunk.code.replace('__LINKED_ASSET__', url);
			}
		}
	};
}

/** @type {import('vite').UserConfig} */
const config = {
	build: {
		assetsInlineLimit: 0,
		minify: false
	},
	environments: {
		ssr: {
			build: {
				rolldownOptions: {
					moduleTypes: { '.json': 'copy' }
				}
			}
		}
	},
	plugins: [
		server_only_asset(),
		sveltekit({
			compilerOptions: { experimental: { async: true } },
			experimental: { remoteFunctions: true },
			adapter: adapter({
				envPrefix: 'MY_CUSTOM_'
			})
		}),
		late_asset(),
		linked_asset()
	]
};

export default config;
