/** @import { CloudflareConfig } from '@cloudflare/vite-plugin' */
/** @import { AddressInfo } from 'node:net' */
/** @import { Connect, Plugin, ResolvedConfig } from 'vite' */
/** @import { PluginOptions } from './index.js' */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { cloudflare } from '@cloudflare/vite-plugin';
import MagicString from 'magic-string';
import {
	get_assets_binding,
	is_dev,
	is_dev_or_build,
	needs_nodejs_als,
	validate_entrypoint
} from './utils.js';

const worker_entry = fileURLToPath(new URL('./files/worker.js', import.meta.url));

/** the vite environment that runs the worker in workerd during dev */
export const worker_environment = 'cloudflare';

/**
 * stops the dependency scan following imports into generated modules, which only exist in the dev
 * server module graph
 * @type {import('vite').Rolldown.Plugin}
 */
const scan_kit_modules = {
	name: 'vite-plugin-sveltekit-adapter-cloudflare-scan-kit-modules',
	resolveId: {
		filter: { id: /^(\$(app|env)\/|<sveltekit:generated>)/ },
		handler: (id) => ({ id, external: true })
	}
};

const useful_cloudflare_plugins = new Set([
	// resolves the plugin config that the other plugins read
	'vite-plugin-cloudflare',
	// alias Node.js builtins to the polyfills workerd uses and leave the rest as imports
	'vite-plugin-cloudflare:nodejs-als',
	'vite-plugin-cloudflare:nodejs-compat',
	'vite-plugin-cloudflare:nodejs-compat-warnings',
	// turns `.wasm?init` imports into `.wasm` imports
	'vite-plugin-cloudflare:wasm-helper'
]);

/** @type {NonNullable<Plugin['apply']>} */
const is_preview = (_config, env) => env.isPreview === true;

/**
 * @typedef {{
 *   set_config: (config: CloudflareConfig) => void;
 *   set_custom_entrypoint: (entrypoint: string | undefined) => void;
 *   set_forward: (forward: Forward | undefined) => void;
 *   server_entries?: string[];
 *   worker?: boolean;
 *   plugin_options?: PluginOptions;
 *   paths: { base: string; app: string };
 * }} ConfigHooks
 */

/**
 * Applies the Worker environment config that `@cloudflare/vite-plugin` generates so that the
 * server output suits workerd, runs SvelteKit in workerd during dev and runs the built
 * Worker in workerd during preview
 * @param {ConfigHooks} hooks `server_entries` are the paths, without the file extension, to the
 * hooks and instrumentation files, which Vite scans for dependencies along with the route files.
 * `worker` is whether a Worker is deployed
 * @returns {Plugin[]}
 */
export function plugin_config(hooks) {
	/** @type {string | undefined} */
	let custom_entrypoint;
	const { server_entries = [], worker = true } = hooks;

	/** @type {string[]} the files Vite scans for the app's dependencies, known once the config hooks have run */
	const scan_entries = [];

	const cloudflare_plugins = cloudflare({
		...hooks.plugin_options,
		viteEnvironment: { name: 'ssr' },
		config(config) {
			custom_entrypoint = validate_entrypoint(config.worker.entrypoint, worker);
			hooks.set_custom_entrypoint(custom_entrypoint);

			if (config.worker.assets?.basePath !== undefined) {
				// the adapter already writes assets under `paths.base`, so Cloudflare stripping
				// `basePath` before looking them up would make every asset request miss
				throw new Error(
					'Remove `assets.basePath` from cloudflare.config.ts and set `paths.base` in your SvelteKit config instead'
				);
			}

			// the plugin needs an entrypoint for the Worker environment. Ours stands in
			// for the build-generated entry that the adapter writes after the build
			const customized = customize(config, worker_entry);
			hooks.set_config(customized);
			return customized;
		}
	});

	const cloudflare_config_plugin = cloudflare_plugins.find(
		(plugin) => plugin.name === 'vite-plugin-cloudflare:config'
	);
	const cloudflare_config_hook = cloudflare_config_plugin?.config;
	const cloudflare_config_resolved_hook = cloudflare_config_plugin?.configResolved;

	if (typeof cloudflare_config_hook !== 'function') {
		throw new Error(
			"Failed to find the vite-plugin-cloudflare:config plugin's config hook. This should not happen."
		);
	}

	return [
		...cloudflare_plugins.flatMap(
			/** @returns {Plugin[]} */ (plugin) => {
				if (useful_cloudflare_plugins.has(plugin.name)) {
					return [{ ...plugin, apply: undefined }];
				}

				if (plugin.name === 'vite-plugin-cloudflare:additional-modules') {
					return [{ ...only_wasm_modules(plugin), apply: 'build' }];
				}

				// the rest are only needed to run the built Worker in workerd during preview
				return [{ ...plugin, apply: is_preview }];
			}
		),
		...plugin_worker_dev(
			() => custom_entrypoint,
			hooks.set_forward,
			hooks.paths,
			hooks.plugin_options,
			scan_entries
		),
		{
			name: 'vite-plugin-sveltekit-adapter-cloudflare-environment',
			apply: is_dev_or_build,
			async config(user_config, env) {
				const cloudflare_ssr = (await cloudflare_config_hook.call(this, user_config, env))
					?.environments?.ssr;

				if (cloudflare_ssr === undefined) {
					throw new Error(
						'Failed to get the SSR environment config from @cloudflare/vite-plugin. This should not happen.'
					);
				}

				return {
					environments: {
						ssr: {
							keepProcessEnv: cloudflare_ssr.keepProcessEnv,
							define: cloudflare_ssr.define,
							resolve: {
								noExternal: cloudflare_ssr.resolve?.noExternal,
								// `browser` is a legacy condition Cloudflare can't remove yet
								// but has recommended us to remove it ourselves
								conditions: cloudflare_ssr.resolve?.conditions?.filter(
									(condition) => condition !== 'browser'
								),
								// we resolve `cloudflare:workers` to a stub that runs in Node
								builtins: cloudflare_ssr.resolve?.builtins?.filter(
									(id) => id !== 'cloudflare:workers'
								)
							},
							optimizeDeps: {
								...cloudflare_ssr.optimizeDeps,
								// avoid optimising the plugin's entry, which is our stand-in entrypoint
								entries: undefined
							},
							build: {
								target: cloudflare_ssr.build?.target,
								rolldownOptions: {
									platform: cloudflare_ssr.build?.rolldownOptions?.platform,
									resolve: cloudflare_ssr.build?.rolldownOptions?.resolve
								}
							}
						}
					}
				};
			}
		},
		{
			name: 'vite-plugin-sveltekit-adapter-cloudflare-config',
			apply: is_dev_or_build,
			config: {
				// runs after SvelteKit has configured the client's dependency optimisation
				order: 'post',
				handler(config) {
					const { entries = [], exclude = [] } = config.optimizeDeps ?? {};

					// Prebundle dependencies before the first request, otherwise
					// a dependency found while handling a request reloads the
					// module graph and can fail that request
					scan_entries.length = 0;
					scan_entries.push(
						// Follow the route entries SvelteKit already specifies but
						// drop the `!` pattern that excludes `+server` and `+page.server`
						...[entries].flat().filter((entry) => !entry.startsWith('!')),
						...server_entries.map((file) => `${file}.{js,ts}`)
					);

					return {
						environments: {
							ssr: {
								optimizeDeps: {
									entries: scan_entries,
									include: ['@sveltejs/kit > devalue', '@sveltejs/kit > esm-env'],
									exclude,
									rolldownOptions: {
										plugins: [scan_kit_modules]
									}
								}
							}
						}
					};
				}
			},
			configEnvironment: {
				order: 'post',
				handler(name, config) {
					if (name !== 'ssr') return;

					// Cloudflare's Vite plugin doesn't allow external SSR deps
					config.resolve ??= {};
					config.resolve.external = [];
				}
			},
			configResolved(config) {
				if (typeof cloudflare_config_resolved_hook !== 'function') return;

				// the other Cloudflare plugins read the resolved Vite config from this hook
				return cloudflare_config_resolved_hook.call(this, with_copied_environments(config));
			}
		}
	];
}

/**
 * Leaves `.wasm` imports for workerd to import. The plugin also handles `.txt`, `.html`,
 * `.sql` and `.bin` imports, which we leave to Vite
 * @param {Plugin} plugin the `vite-plugin-cloudflare:additional-modules` plugin
 * @returns {Plugin}
 */
function only_wasm_modules(plugin) {
	const resolve_id = /** @type {Extract<Plugin['resolveId'], { handler: unknown }>} */ (
		plugin.resolveId
	);

	const wasm = /\.wasm(\?module)?$/;
	/** @type {Map<string, string>} the module references we created and the files they point to */
	const references = new Map();

	return {
		...plugin,
		resolveId: {
			filter: { id: [wasm, /^#/] },
			async handler(source, importer, options) {
				const resolved = await this.resolve(source, importer, options);
				// it also handles `.txt`, `.html`, `.sql` and `.bin` imports, which we leave to vite
				if (!resolved || !wasm.test(resolved.id)) return resolved;

				const result = await resolve_id.handler.call(this, source, importer, options);
				if (result && typeof result === 'object') {
					references.set(result.id, resolved.id.replace(wasm, '.wasm'));
				}
				return result;
			}
		},
		// the plugin's own hook reads and emits any file named by text shaped like a
		// reference, so we only rewrite the exact references we created
		renderChunk: {
			filter: { code: { include: '__CLOUDFLARE_MODULE__' } },
			async handler(code, chunk) {
				/** @type {MagicString | undefined} */
				let s;

				for (const [id, file] of references) {
					let index = code.indexOf(id);
					if (index === -1) continue;

					const file_name = this.getFileName(
						this.emitFile({
							type: 'asset',
							name: path.basename(file),
							originalFileName: file,
							source: await fs.promises.readFile(file)
						})
					);
					const relative = path.posix.relative(path.posix.dirname(chunk.fileName), file_name);
					const import_path = relative.startsWith('.') ? relative : `./${relative}`;

					s ??= new MagicString(code);
					for (; index !== -1; index = code.indexOf(id, index + id.length)) {
						s.update(index, index + id.length, import_path);
					}
				}

				if (!s) return;

				return {
					code: s.toString(),
					map: this.environment.config.build.sourcemap ? s.generateMap({ hires: 'boundary' }) : null
				};
			}
		}
	};
}

/**
 * adds the assets binding and compatibility flag the worker needs, and points it at entrypoint
 * @param {CloudflareConfig} config
 * @param {string | undefined} entrypoint
 * @returns {CloudflareConfig}
 */
function customize(config, entrypoint) {
	const env = { ...config.worker.env };
	if (!Object.values(env).some((binding) => binding.type === 'assets')) {
		env.ASSETS = { type: 'assets' };
	}

	const compatibility_flags = [...(config.worker.compatibilityFlags ?? [])];
	// Svelte and SvelteKit use `node:async_hooks`
	if (needs_nodejs_als(config.worker.compatibilityDate, compatibility_flags)) {
		compatibility_flags.push('nodejs_als');
	}

	return {
		...config,
		worker: {
			...config.worker,
			entrypoint,
			compatibilityFlags: compatibility_flags,
			env
		}
	};
}

/**
 * @typedef {(request: Request, getClientAddress: () => string) => Promise<Response>} Forward
 */

/**
 * runs the custom worker or our own in workerd during dev, where it renders the requests
 * sveltekit hands it
 * @param {() => string | undefined} get_custom_entrypoint
 * @param {(forward: Forward | undefined) => void} set_forward
 * @param {{ base: string; app: string }} paths the base path and the app path without a leading slash
 * @param {PluginOptions} [plugin_options]
 * @param {string[]} [scan_entries] the files Vite scans for the app's dependencies, known once the config hooks have run
 * @returns {Plugin[]}
 */
function plugin_worker_dev(
	get_custom_entrypoint,
	set_forward,
	paths,
	plugin_options = {},
	scan_entries = []
) {
	let assets_binding = 'ASSETS';

	const plugins = cloudflare({
		...plugin_options,
		viteEnvironment: { name: worker_environment },
		config: (config) => {
			const customized = customize(config, config.worker.entrypoint ?? worker_entry);
			assets_binding = get_assets_binding(customized.worker);
			return customized;
		}
	});

	/** @type {Connect.NextHandleFunction | undefined} */
	let worker_handler;

	const dev_plugins = plugins.map((plugin) => {
		const gated = only_in_dev(plugin);

		if (plugin.name === 'vite-plugin-cloudflare:config') {
			const config_resolved = gated.configResolved;
			if (typeof config_resolved !== 'function') return gated;

			return /** @satisfies {Plugin} */ ({
				...gated,
				configResolved(config) {
					return config_resolved.call(this, with_copied_environments(config));
				}
			});
		}

		if (plugin.name === 'vite-plugin-cloudflare:additional-modules') {
			return only_in_dev(only_wasm_modules(plugin));
		}

		if (plugin.name !== 'vite-plugin-cloudflare:dev') return gated;

		const configure_server = gated.configureServer;
		if (typeof configure_server !== 'function') {
			throw new Error(
				"Failed to find the vite-plugin-cloudflare:dev plugin's configureServer hook. This should not happen."
			);
		}

		return /** @satisfies {Plugin} */ ({
			...gated,
			configureServer: {
				// runs after sveltekit writes the generated modules that the worker imports
				order: 'post',
				async handler(server) {
					const post = await configure_server.call(this, server);

					return () => {
						// capture the handler that sends requests to the worker, so sveltekit can serve files first
						const use = server.middlewares.use;
						server.middlewares.use = /** @type {typeof use} */ (
							/** @param {Connect.NextHandleFunction} fn */
							(fn) => {
								worker_handler = fn;
								return server.middlewares;
							}
						);
						try {
							if (typeof post === 'function') post();
						} finally {
							server.middlewares.use = use;
						}
					};
				}
			}
		});
	});

	return [
		...dev_plugins,
		{
			name: 'vite-plugin-sveltekit-adapter-cloudflare-worker-dev',
			apply: is_dev,
			configEnvironment: {
				order: 'post',
				handler(name, config) {
					if (name !== worker_environment) return;

					// what the build writes into the worker, with nothing built or prerendered yet
					config.define = {
						...config.define,
						BASE_PATH: JSON.stringify(paths.base),
						APP_PATH: JSON.stringify(paths.app),
						MANIFEST_ASSETS: '[]',
						PRERENDERED: '[]',
						ASSETS_BINDING: JSON.stringify(assets_binding)
					};

					// like the ssr environment, scan the app rather than only the worker and leave sveltekit as is
					const custom_entrypoint = get_custom_entrypoint();
					config.optimizeDeps ??= {};
					config.optimizeDeps.entries = custom_entrypoint
						? [custom_entrypoint, ...scan_entries]
						: scan_entries;
					config.optimizeDeps.exclude = [
						...(config.optimizeDeps.exclude ?? []),
						'@sveltejs/kit',
						'@sveltejs/adapter-cloudflare',
						// an optional esm dependency of sveltekit, loaded as is so it is not prebundled on the first request
						'@opentelemetry/api'
					];
					config.optimizeDeps.include = [
						...(config.optimizeDeps.include ?? []),
						'@sveltejs/kit > devalue',
						'@sveltejs/kit > esm-env'
					];
					config.optimizeDeps.rolldownOptions ??= {};
					config.optimizeDeps.rolldownOptions.plugins = [
						config.optimizeDeps.rolldownOptions.plugins,
						scan_kit_modules
					];
				}
			},
			configureServer(server) {
				/** @type {ReturnType<typeof create_forwarder> | undefined} */
				let forwarder;

				// the handler is captured after this hook runs, so it is looked up on the first request
				set_forward((request, getClientAddress) => {
					if (!worker_handler) {
						throw new Error(
							"Failed to capture the vite-plugin-cloudflare:dev plugin's request handler. This should not happen."
						);
					}

					forwarder ??= create_forwarder(worker_handler);
					return forwarder.forward(request, getClientAddress);
				});

				server.httpServer?.once('close', () => {
					set_forward(undefined);
					forwarder?.close();
				});
			}
		}
	];
}

/**
 * gives the cloudflare plugin copies of the environments, since it changes their build.outDir
 * @param {ResolvedConfig} config
 * @returns {ResolvedConfig}
 */
function with_copied_environments(config) {
	return {
		...config,
		environments: Object.fromEntries(
			Object.entries(config.environments).map(([name, environment]) => [
				name,
				{ ...environment, build: { ...environment.build } }
			])
		)
	};
}

/**
 * applies the plugin only in dev
 * @param {Plugin} plugin
 * @returns {Plugin}
 */
function only_in_dev(plugin) {
	return { ...plugin, apply: is_dev };
}

/**
 * sends requests to the request handler of the cloudflare plugin, which only takes node requests,
 * through a local http server
 * TODO use dispatchFetch if the plugin implements FetchableDevEnvironment
 * @param {Connect.NextHandleFunction} handler
 * @returns {{ forward: Forward; close: () => void }}
 */
function create_forwarder(handler) {
	// other local clients can reach the listener, including pages that use dns rebinding, so it only
	// takes requests that carry this
	const token = crypto.randomBytes(32).toString('hex');

	const server = http.createServer((req, res) => {
		if (!has_token(req, token)) {
			res.statusCode = 403;
			res.end();
			return;
		}

		handler(req, res, (/** @type {unknown} */ error) => {
			res.statusCode = error ? 500 : 404;
			res.end(error instanceof Error ? (error.stack ?? error.message) : 'Not Found');
		});
	});

	/** @type {Promise<number> | undefined} */
	let port;

	const listen = () =>
		(port ??= new Promise((fulfil, reject) => {
			server.once('error', reject);
			server.listen(0, '127.0.0.1', () =>
				fulfil(/** @type {AddressInfo} */ (server.address()).port)
			);
		}));

	return {
		async forward(request, getClientAddress) {
			const url = new URL(request.url);

			/** @type {Record<string, string>} */
			const headers = Object.fromEntries(request.headers);
			// the plugin builds the request url of the worker from these
			headers.host = url.host;
			headers['x-forwarded-proto'] = url.protocol.slice(0, -1);
			headers['cf-connecting-ip'] = getClientAddress();
			headers[TOKEN_HEADER] = token;

			const options = {
				host: '127.0.0.1',
				port: await listen(),
				method: request.method,
				path: url.pathname + url.search,
				headers,
				setHost: false
			};

			return new Promise((fulfil, reject) => {
				const outgoing = http.request(options, (incoming) => {
					const response_headers = new Headers();
					for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
						response_headers.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
					}

					// these only apply to the connection to the local server
					for (const name of ['connection', 'keep-alive', 'transfer-encoding']) {
						response_headers.delete(name);
					}

					const status = incoming.statusCode ?? 500;
					const has_body = request.method !== 'HEAD' && ![101, 204, 205, 304].includes(status);

					fulfil(
						new Response(
							has_body ? /** @type {ReadableStream} */ (Readable.toWeb(incoming)) : null,
							{ status, statusText: incoming.statusMessage, headers: response_headers }
						)
					);
				});

				outgoing.once('error', reject);

				if (request.body) {
					Readable.fromWeb(/** @type {any} */ (request.body)).pipe(outgoing);
				} else {
					outgoing.end();
				}
			});
		},
		close: () => server.close()
	};
}

const TOKEN_HEADER = 'x-sveltekit-forward-token';

/**
 * checks the token in constant time and removes it, so the worker does not see it
 * @param {import('node:http').IncomingMessage} req
 * @param {string} token
 * @returns {boolean}
 */
function has_token(req, token) {
	const value = req.headers[TOKEN_HEADER];
	delete req.headers[TOKEN_HEADER];

	for (let i = req.rawHeaders.length - 2; i >= 0; i -= 2) {
		if (req.rawHeaders[i].toLowerCase() === TOKEN_HEADER) req.rawHeaders.splice(i, 2);
	}

	if (typeof value !== 'string' || value.length !== token.length) return false;
	return crypto.timingSafeEqual(Buffer.from(value), Buffer.from(token));
}
