import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type Plugin } from 'vite';
import adapter from '@sveltejs/adapter-vercel';

function server_only_asset(): Plugin {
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

export default defineConfig({
	plugins: [
		server_only_asset(),
		sveltekit({
			adapter: adapter()
		})
	]
});
