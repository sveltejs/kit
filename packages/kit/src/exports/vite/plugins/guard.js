/** @import { TopLevelFilterExpression } from '@rolldown/pluginutils' */
/** @import { ManifestData, ValidatedConfig } from 'types' */
/** @import { Plugin } from 'vite' */
import path from 'node:path';
import { and, exactRegex, importerId, include, not } from '@rolldown/pluginutils';
import { app_env_private, app_server } from '../module_ids.js';
import {
	error_for_missing_config,
	is_server_only_path,
	normalize_id,
	query_pattern,
	remote_module_pattern,
	server_only_directory_pattern,
	server_only_module_pattern
} from '../utils.js';
import * as e from '../../../messages/build-errors.js';
import { posixify } from '../../../utils/os.js';

const server_only_module_with_query_pattern = /[/.]server\.[^/?]+\?/;

/**
 * @typedef {() => { vite: typeof import('vite'); root: string; normalized_aliases: Array<{ alias: string, path: string }>; service_worker_entry_file: string | null; }} GetConfig
 */

/**
 * Ensures that client-side code can't accidentally import server-side code,
 * whether in `*.server.js` files, `$app/server`, any `/server/` directory, or `$app/env/private`
 * @param {ValidatedConfig} kit
 * @param {GetConfig} get_config
 * @param {() => ManifestData} get_manifest_data
 * @returns {Plugin}
 */
export function plugin_guard(kit, get_config, get_manifest_data) {
	return {
		...create_guard(kit, get_config, get_manifest_data),

		config(config) {
			const { vite } = get_config();
			const user_plugins = config.worker?.plugins;

			// vite bundles worker imports in a separate build that only runs worker.plugins.
			// Returning this instead would put the guard last, so a user's loader could bypass it
			const worker = {
				...config.worker,
				plugins: () => [
					create_guard(kit, get_config, get_manifest_data),
					// vite still accepts the legacy array form
					typeof user_plugins === 'function' ? user_plugins() : user_plugins
				]
			};

			// without `mergeConfig`, other plugins' changes to `worker.rollupOptions` are ignored
			config.worker = vite.mergeConfig({ worker: {} }, { worker }).worker;
		}
	};
}

/**
 * @param {ValidatedConfig} kit
 * @param {GetConfig} get_config
 * @param {() => ManifestData} get_manifest_data
 * @returns {Plugin}
 */
function create_guard(kit, get_config, get_manifest_data) {
	/** @type {string} */
	let root;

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

	/** @type {string | null} */
	let service_worker_entry_file;

	/** @type {Map<string, Set<string>>} */
	const import_map = new Map();

	return {
		name: 'vite-plugin-sveltekit-guard',

		// Run this plugin before built-in resolution, so that relative imports
		// are added to the module graph
		enforce: 'pre',

		configResolved() {
			/** @type {typeof import('vite')} */
			let vite;
			({ vite, root, normalized_aliases, service_worker_entry_file } = get_config());

			normalized_cwd = vite.normalizePath(root);
			normalized_node_modules = vite.normalizePath(path.resolve(root, 'node_modules'));
			normalized_routes = vite.normalizePath(path.resolve(root, kit.files.routes));
			normalized_assets = vite.normalizePath(path.resolve(root, kit.files.assets));
		},

		applyToEnvironment(environment) {
			// the import map is only read for client-side violations in `load`, so skip other environments
			return environment.config.consumer === 'client';
		},

		resolveId: {
			// otherwise `enforce: 'pre'` resolvers that run before this one are called twice
			order: 'pre',
			// composable filters are not accepted type-wise but still work during build
			// see https://github.com/vitejs/rolldown-vite/issues/605
			filter: /** @type {any} */ (
				/** @satisfies {TopLevelFilterExpression[]} */ ([
					include(and(importerId(/.+/), not(importerId(/index\.html$/))))
				])
			),
			async handler(id, importer, options) {
				// composable filters only work during build so we still need this guard for dev
				// see https://github.com/vitejs/rolldown-vite/issues/605
				if (importer && !importer.endsWith('index.html')) {
					const resolved = await this.resolve(id, importer, options);

					if (resolved) {
						const normalized = normalize_id(resolved.id, normalized_aliases, normalized_cwd);

						let importers = import_map.get(normalized);

						if (!importers) {
							importers = new Set();
							import_map.set(normalized, importers);
						}

						importers.add(normalize_id(importer, normalized_aliases, normalized_cwd));

						// Rolldown loses `external: 'relative'`, so returning these would output absolute paths
						if (resolved.external === true && path.isAbsolute(resolved.id)) return;

						// `this.resolve` already asked the other plugins. Returning nothing would make Vite
						// ask the later ones again, repeating their work and any warnings they log
						return resolved;
					}
				}
			}
		},

		load: {
			order: 'pre',
			filter: {
				id: [
					exactRegex(app_server),
					exactRegex(app_env_private),
					server_only_module_pattern,
					// `server_only_module_pattern` won't match if the query contains a `/`
					server_only_module_with_query_pattern,
					server_only_directory_pattern
				]
			},
			handler(id) {
				const normalized = normalize_id(id, normalized_aliases, normalized_cwd);

				const is_server_only =
					normalized === '$app/env/private' ||
					normalized === '$app/server' ||
					is_server_only_path(id.replace(query_pattern, ''), {
						root: normalized_cwd,
						node_modules: normalized_node_modules,
						routes: normalized_routes,
						assets: normalized_assets
					});

				if (!is_server_only) return;

				const manifest_data = get_manifest_data();

				/** @type {Set<string>} */
				const entrypoints = new Set();

				/**
				 * Entrypoints must be normalized like the import map keys, or files
				 * outside the project root (e.g. hooks) would never match an importer
				 * @param {string} file - absolute, or relative to the project root
				 */
				const add_entrypoint = (file) => {
					entrypoints.add(
						normalize_id(posixify(path.resolve(root, file)), normalized_aliases, normalized_cwd)
					);
				};

				for (const node of manifest_data.nodes) {
					if (node.component) add_entrypoint(node.component);
					if (node.universal) add_entrypoint(node.universal);
				}

				if (manifest_data.hooks.client) add_entrypoint(manifest_data.hooks.client);
				if (manifest_data.hooks.universal) add_entrypoint(manifest_data.hooks.universal);

				// param matchers run in the browser when `router.resolution` is `'client'`
				if (manifest_data.params && kit.router.resolution === 'client') {
					add_entrypoint(manifest_data.params);
				}

				if (service_worker_entry_file) {
					add_entrypoint(service_worker_entry_file);
				}

				// Walk up the import graph from the server-only module, looking for a chain
				// that leads back to a client entrypoint. We search all candidates (not just
				// the first) because a module can be imported by both server and client code,
				// and a greedy first-match could follow a server-only branch that never
				// reaches an entrypoint — see https://github.com/sveltejs/kit/issues/16232
				/** @type {Set<string>} */
				let visited = new Set([normalized]);

				/**
				 * @param {string} current
				 * @param {string[]} chain
				 * @param {(id: string) => boolean} is_target
				 * @returns {string[] | null}
				 */
				function find_chain(current, chain, is_target) {
					const importers = import_map.get(current);
					if (!importers) return null;

					for (const importer of importers) {
						if (visited.has(importer)) continue;
						visited.add(importer);

						const next_chain = [...chain, importer];
						if (is_target(importer)) {
							return next_chain;
						}
						const result = find_chain(importer, next_chain, is_target);
						if (result) return result;
					}
					return null;
				}

				let chain = find_chain(normalized, [normalized], (id) => entrypoints.has(id));

				if (!chain) {
					// This module is being loaded into the client bundle, so it must be reachable from
					// client code even if none of the known entrypoints import it. Fail closed rather
					// than letting it through, and report the chain back to whatever module pulled it in
					visited = new Set([normalized]);
					chain = find_chain(normalized, [normalized], (id) => !import_map.has(id)) ?? [normalized];
				}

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
		},

		// avoid watch mode rebuilds using stale import map data
		buildEnd() {
			import_map.clear();
		}
	};
}
