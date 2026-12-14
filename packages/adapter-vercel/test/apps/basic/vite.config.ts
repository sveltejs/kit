import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type Plugin } from 'vite';

function server_only_asset(): Plugin {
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

export default defineConfig({
	plugins: [server_only_asset(), sveltekit()]
});
