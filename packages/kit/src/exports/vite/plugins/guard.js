/** @import { ValidatedConfig } from 'types' */
/** @import { Plugin, Rolldown } from 'vite' */
import fs from 'node:fs';
import path from 'node:path';
import { exactRegex } from '@rolldown/pluginutils';
import { app_env_private, app_server } from '../module_ids.js';
import {
	error_for_missing_config,
	is_server_only_path,
	normalize_id,
	remote_module_pattern,
	server_only_directory_pattern,
	server_only_module_pattern
} from '../utils.js';
import { posixify } from '../../../utils/os.js';
import * as e from '../../../messages/build-errors.js';

const server_only_module_with_suffix_pattern = /[/.]server\.[^/?#]+[?#]/;

// matches how vite strips queries and fragments from module ids
const suffix_pattern = /[?#].*$/s;

// Vite requests web workers with this query in dev
const worker_file_pattern = /[?&]worker_file\b/;

/** @typedef {() => { vite: typeof import('vite'); root: string; normalized_aliases: Array<{ alias: string, path: string }>; service_worker_entry_file: string | null }} GetConfig */

/**
 * Ensures that client-side code can't accidentally import server-side code,
 * whether in `*.server.js` files, `$app/server`, any `/server/` directory, or `$app/env/private`
 * @param {ValidatedConfig} kit
 * @param {GetConfig} get_config
 * @returns {Plugin}
 */
export function plugin_guard(kit, get_config) {
	return {
		...create_guard(kit, get_config),

		config(config) {
			const { vite } = get_config();

			// vite bundles worker imports in a separate build that only runs worker.plugins.
			// put the guard in front of all user plugins, if any
			config.worker = vite.mergeConfig(
				{ worker: { plugins: () => [create_guard(kit, get_config)] } },
				{ worker: config.worker ?? {} }
			).worker;
		}
	};
}

/**
 * @param {ValidatedConfig} kit
 * @param {GetConfig} get_config
 * @returns {Plugin}
 */
function create_guard(kit, get_config) {
	/** @type {string} */
	let normalized_cwd;
	/** @type {Array<{ alias: string, path: string }>} */
	let normalized_aliases;
	/** @type {string} */
	let normalized_node_modules;
	/** @type {string} */
	let normalized_routes;
	/** @type {string} */
	let normalized_assets;
	/** @type {string} */
	let generated;
	/** @type {boolean} */
	let preserve_symlinks;

	return {
		name: 'vite-plugin-sveltekit-guard',

		// run this plugin before any other plugin can load a server-only module
		enforce: 'pre',

		configResolved({ resolve }) {
			const { vite, root, ...config } = get_config();

			normalized_aliases = config.normalized_aliases;
			normalized_cwd = vite.normalizePath(root);
			normalized_node_modules = vite.normalizePath(path.resolve(root, 'node_modules'));
			normalized_routes = vite.normalizePath(path.resolve(root, kit.files.routes));
			normalized_assets = vite.normalizePath(path.resolve(root, kit.files.assets));
			generated = path.resolve(root, kit.outDir, 'generated');
			preserve_symlinks = resolve.preserveSymlinks;
		},

		applyToEnvironment(environment) {
			return environment.config.consumer === 'client';
		},

		load: {
			order: 'pre',
			filter: {
				id: [
					exactRegex(app_server),
					exactRegex(app_env_private),
					server_only_module_pattern,
					// server_only_module_pattern does not match a query or fragment containing a slash
					server_only_module_with_suffix_pattern,
					server_only_directory_pattern
				]
			},
			handler(id) {
				const normalized = normalize_id(id, normalized_aliases, normalized_cwd);

				const is_server_only =
					normalized === '$app/env/private' ||
					normalized === '$app/server' ||
					is_server_only_path(id.replace(suffix_pattern, ''), {
						root: normalized_cwd,
						node_modules: normalized_node_modules,
						routes: normalized_routes,
						assets: normalized_assets
					});

				if (!is_server_only) return;

				// the directory may not exist yet when the config is resolved
				const generated_prefix = `${posixify(preserve_symlinks ? generated : fs.realpathSync(generated))}/`;

				const chain = find_chain(
					id,
					get_module_graph(this, get_config().service_worker_entry_file),
					(id) => id.startsWith(generated_prefix)
				)
					.map((id) => normalize_id(id, normalized_aliases, normalized_cwd))
					// `import './worker.js?worker'` adds a wrapper with the same name as the worker
					.filter((id, i, ids) => id !== ids[i - 1]);

				if (
					!kit.experimental.remoteFunctions &&
					chain.some((id) => remote_module_pattern.test(id))
				) {
					error_for_missing_config('remote functions', 'experimental.remoteFunctions', 'true');
				}

				const pyramid = chain
					.reverse()
					.map((id, i) => {
						return `${' '.repeat(i + 1)}${id}`;
					})
					.join(' imports\n');

				if (remote_module_pattern.test(id)) {
					e.remote_module_server_only({ module: normalized, chain: pyramid }, { stackless: true });
				}

				e.server_only_import({ module: normalized, chain: pyramid }, { stackless: true });
			}
		}
	};
}

/**
 * @typedef {{
 * 	get_importers: (id: string) => string[];
 * 	is_entry: (id: string) => boolean;
 * }} ModuleGraph
 */

/**
 * Finds out which modules import each module. This is only called once there is an error to report
 * @param {Rolldown.PluginContext} context
 * @param {string | null} service_worker_entry_file
 * @returns {ModuleGraph}
 */
function get_module_graph(context, service_worker_entry_file) {
	const { environment } = context;

	if (environment.mode === 'dev') {
		const modules = environment.moduleGraph.idToModuleMap;

		return {
			get_importers: (id) => {
				const node = modules.get(id);
				if (!node) return [];

				const importers = worker_file_pattern.test(id)
					? // workers aren't imported, so look for the modules that contain their URL
						Array.from(modules.values()).filter((module) =>
							get_current_result(module)?.code.includes(node.url)
						)
					: Array.from(node.importers).filter(get_current_result);

				return importers.map((importer) => importer.id ?? importer.url);
			},
			is_entry: (id) => id === service_worker_entry_file
		};
	}

	/** @type {Map<string, string[]>} */
	const importers = new Map();

	// `importers` is empty until the build ends, so invert the imports instead
	for (const importer of context.getModuleIds()) {
		const info = context.getModuleInfo(importer);
		for (const id of [...(info?.importedIds ?? []), ...(info?.dynamicallyImportedIds ?? [])]) {
			const list = importers.get(id);
			if (list) list.push(importer);
			else importers.set(id, [importer]);
		}
	}

	return {
		get_importers: (id) => importers.get(id) ?? [],
		is_entry: (id) => !!context.getModuleInfo(id)?.isEntry
	};
}

/**
 * Vite keeps the old imports of an edited module until it's requested again, so those can't be
 * trusted. If only a dependency was edited, `invalidationState` is the result, which is still correct
 * @param {import('vite').EnvironmentModuleNode & { invalidationState?: unknown }} node
 * @returns {import('vite').TransformResult | null}
 */
function get_current_result({ transformResult, invalidationState }) {
	if (transformResult || typeof invalidationState !== 'object') return transformResult;
	return /** @type {import('vite').TransformResult | null} */ (invalidationState);
}

/**
 * Returns the shortest import chain from `id` up to the user's client entrypoint, or only `id`
 * if there is none. In dev, this can happen because Vite doesn't know all the importers yet
 * @param {string} id
 * @param {ModuleGraph} graph
 * @param {(id: string) => boolean} is_generated
 */
function find_chain(id, { get_importers, is_entry }, is_generated) {
	const chains = [[id]];
	const visited = new Set([id]);

	// this visits the chains that are added along the way
	for (const chain of chains) {
		const last = chain[chain.length - 1];
		const importers = get_importers(last);
		if (is_entry(last) || importers.some(is_generated)) return chain;

		for (const importer of importers) {
			if (visited.has(importer)) continue;
			visited.add(importer);
			chains.push([...chain, importer]);
		}
	}

	return chains[0];
}
