/** @import { DevManifestData, DevManifestLoaders, RemoteInternals, SSREndpoint, SSRManifest, SSRNode, UniversalNode } from 'types' */
import { lookup } from './mime.js';
import * as e from '../messages/server-errors.js';
import { collect_matcher_names, validate_param_matchers } from './params.js';

export const DEV_REMOTE_EXPORTS = 'sveltekit:remote-exports';

/** @param {Record<string, any>} module */
export function get_remote_exports(module) {
	/** @type {Map<string, RemoteInternals['type']>} */
	const exports = new Map();
	for (const [name, value] of Object.entries(module)) {
		const type = value?.__?.type;
		if (type) exports.set(name, type);
	}
	return exports;
}

/**
 * the server may run in a different runtime from vite
 * @param {DevManifestData} data
 * @param {DevManifestLoaders} loaders
 * @returns {SSRManifest}
 */
export function create_dev_manifest(data, loaders) {
	/** @type {Record<string, unknown> | undefined} */
	let validated;
	const routes = [];
	for (const route of data.routes) {
		const endpoint = route.endpoint;
		if (!route.page && !endpoint) continue;
		routes.push({
			id: route.id,
			pattern: route.pattern,
			params: route.params,
			page: route.page,
			endpoint: endpoint
				? () => /** @type {Promise<SSREndpoint>} */ (loaders.load(endpoint.file))
				: null,
			endpoint_id: endpoint?.file
		});
	}
	return {
		app_dir: data.app_dir,
		app_path: data.app_path,
		assets: new Set(data.assets),
		mime_types: new Proxy(data.mime_types, {
			get: (types, /** @type {string} */ ext) => types[ext] ?? (ext[0] === '.' ? lookup(ext) : '')
		}),
		client: data.client,
		server_assets: loaders.server_assets,
		nodes: data.nodes.map((node, index) => {
			return async () => {
				/** @type {SSRNode} */
				const result = {
					index,
					universal_id: node.universal,
					server_id: node.server,
					// these are unused in dev, but it's easier to include them
					imports: [],
					stylesheets: [],
					fonts: []
				};

				/** @type {string[]} */
				const loaded = [];

				if (node.component) {
					const component = node.component;

					result.component = async () => {
						const module = await loaders.load(component);
						loaded.push(component);
						return module.default;
					};
				}

				if (node.universal) {
					if (node.page_options?.ssr === false) {
						result.universal = /** @type {UniversalNode} */ (node.page_options);
					} else {
						// TODO: explain why the file was loaded on the server if we fail to load it
						result.universal = await loaders.load(node.universal);
						loaded.push(node.universal);
					}
				}

				if (node.server) {
					result.server = await loaders.load(node.server);
				}

				// defer this until after load so styles from dynamic imports are included
				result.inline_styles = () => loaders.inline_styles(loaded);

				return result;
			};
		}),
		prerendered_routes: new Set(),
		load_remote: loaders.load_remote,
		remotes: {},
		routes,
		matchers: async () => {
			if (!data.params) return {};
			const { params } = await loaders.load(data.params);
			if (!params || typeof params !== 'object') e.params_export_missing({ file: data.params });

			// a hot update can replace matchers without changing any routes
			if (validated !== params) {
				validate_param_matchers(params, collect_matcher_names(data.routes), data.params);
				validated = params;
			}
			return params;
		}
	};
}

/**
 * @param {Array<[string, string]>} urls
 * @param {(url: string) => Promise<Record<string, any>>} load
 */
export async function load_styles(urls, load) {
	/** @type {Record<string, string>} */
	const styles = {};
	for (const [url, inline] of urls) {
		try {
			styles[url] = (await load(inline)).default;
		} catch {
			// the module graph may include dynamic imports that were never evaluated
		}
	}
	return styles;
}
