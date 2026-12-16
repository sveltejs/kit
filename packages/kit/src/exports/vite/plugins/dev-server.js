/** @import { EnvironmentModuleNode, Plugin, ResolvedConfig } from 'vite' */
/** @import { RemoteChunk } from 'types' */
import fs from 'node:fs';
import path from 'node:path';
import { exactRegex, prefixRegex } from '@rolldown/pluginutils';
import { DEV_INLINE_STYLES_ID, DEV_REMOTES_ID } from '../../../constants.js';
import { runtime_directory } from '../../../core/utils.js';
import { s } from '../../../utils/misc.js';
import { posixify } from '../../../utils/os.js';
import { find_deps, get_inline_css_urls } from '../dev/generate_manifest.js';

const resolved_remotes_id = '\0' + DEV_REMOTES_ID;

const server_id = '@sveltejs/kit/adapter/server';

const ids = [DEV_INLINE_STYLES_ID, DEV_REMOTES_ID];

/**
 * @param {() => { vite: typeof import('vite'); root: string; remotes: Map<string, RemoteChunk> }} get_config
 * @returns {Plugin}
 */
export function plugin_dev_server(get_config) {
	/** @type {ResolvedConfig} */
	let vite_config;

	return {
		name: 'vite-plugin-sveltekit-dev-server',
		apply: 'serve',

		applyToEnvironment(environment) {
			return (
				environment.name === 'ssr' &&
				!get_config().vite.isRunnableDevEnvironment(
					/** @type {import('vite').DevEnvironment} */ (environment)
				)
			);
		},

		configResolved(config) {
			vite_config = config;
		},

		resolveId: {
			order: 'pre',
			filter: { id: [exactRegex(server_id), ...ids.map((id) => prefixRegex(id))] },
			handler(id) {
				if (id === server_id) return `${runtime_directory}/server/dev_instance.js`;

				return '\0' + id;
			}
		},

		load: {
			filter: { id: ids.map((id) => prefixRegex('\0' + id)) },
			async handler(id) {
				const { vite } = get_config();
				const environment = /** @type {import('vite').DevEnvironment} */ (this.environment);
				const { moduleGraph } = environment;

				if (id.startsWith(resolved_remotes_id)) {
					const { remotes, root } = get_config();
					const remote = remotes.get(id.slice(resolved_remotes_id.length));
					if (!remote) return 'export default null';
					return `import * as m from ${s(posixify(path.resolve(root, remote.file)))}; export default m;`;
				}

				/** @type {Set<EnvironmentModuleNode>} */
				const deps = new Set();

				for (const file of new URLSearchParams(id.slice(id.indexOf('?'))).getAll('module')) {
					const node = moduleGraph.getModuleById(file);
					if (node) await find_deps(environment, node, deps);
				}

				// a later request can load new styles through dynamic imports
				const self = moduleGraph.getModuleById(id);
				if (self) moduleGraph.invalidateModule(self);

				return `export default ${JSON.stringify(get_inline_css_urls(vite, deps))};`;
			}
		},

		// read needs the size synchronously and only vite can stat the file
		transform(code, id) {
			const { root } = get_config();
			const [file, query = ''] = id.split('?', 2);
			const params = new URLSearchParams(query);

			if (params.has('inline') || params.has('raw')) return;
			if (!params.has('url') && !vite_config.assetsInclude(file)) return;

			/** @type {fs.Stats} */
			let stats;
			try {
				stats = fs.statSync(file);
			} catch {
				return;
			}
			if (!stats.isFile()) return;

			const relative = posixify(path.relative(root, file));
			const key =
				relative.startsWith('../') || path.isAbsolute(relative)
					? `/@fs${posixify(file)}`
					: relative;

			return {
				code:
					`import { server_assets as __sveltekit_server_assets } from ${s(`${runtime_directory}/server/dev_assets.js`)};\n` +
					`${code}\n__sveltekit_server_assets[${s(key)}] = ${stats.size};\n`,
				map: null
			};
		}
	};
}
