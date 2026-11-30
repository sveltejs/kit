/** @import { CloudflareConfig } from '@cloudflare/vite-plugin' */
/** @import { Plugin } from 'vite' */
/** @import { PluginOptions } from './index.js' */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cloudflare } from '@cloudflare/vite-plugin';
import MagicString from 'magic-string';
import { is_dev_or_build, needs_nodejs_als, validate_entrypoint } from './utils.js';

const worker_entry = fileURLToPath(new URL('./files/worker.js', import.meta.url));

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
 * Applies the Worker environment config that `@cloudflare/vite-plugin` generates
 * so that dev emulates workerd and the server output suits it.
 * It also runs the built Worker in workerd during preview
 * @param {(config: CloudflareConfig) => void} set_config
 * @param {string[]} server_entries paths, without the file extension, to the hooks and
 * instrumentation files. Vite scans them for dependencies along with the route files
 * @param {boolean} worker whether a Worker is deployed
 * @param {PluginOptions} plugin_options preferences for the local bindings during preview
 * @returns {Plugin[]}
 */
export function plugin_config(set_config, server_entries, worker, plugin_options = {}) {
	const cloudflare_plugins = cloudflare({
		...plugin_options,
		viteEnvironment: { name: 'ssr' },
		config(config) {
			validate_entrypoint(config.worker.entrypoint, worker);

			if (config.worker.assets?.basePath !== undefined) {
				// the adapter already writes assets under `paths.base`, so Cloudflare stripping
				// `basePath` before looking them up would make every asset request miss
				throw new Error(
					'Remove `assets.basePath` from cloudflare.config.ts and set `paths.base` in your SvelteKit config instead'
				);
			}

			const env = { ...config.worker.env };
			if (!Object.values(env).some((binding) => binding.type === 'assets')) {
				env.ASSETS = { type: 'assets' };
			}

			const compatibility_flags = [...(config.worker.compatibilityFlags ?? [])];
			// Svelte and SvelteKit use `node:async_hooks`
			if (needs_nodejs_als(config.worker.compatibilityDate, compatibility_flags)) {
				compatibility_flags.push('nodejs_als');
			}

			/** @type {CloudflareConfig} */
			const customized = {
				...config,
				worker: {
					...config.worker,
					// the plugin needs an entrypoint for the Worker environment. Ours stands in
					// for the build-generated entry that the adapter writes after the build
					entrypoint: worker_entry,
					compatibilityFlags: compatibility_flags,
					env
				}
			};

			set_config(customized);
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

				// leaves `.wasm` imports in the server output for workerd to import
				if (plugin.name === 'vite-plugin-cloudflare:additional-modules') {
					const resolve_id = /** @type {Extract<Plugin['resolveId'], { handler: unknown }>} */ (
						plugin.resolveId
					);

					const wasm = /\.wasm(\?module)?$/;
					/** @type {Map<string, string>} the module references we created and the files they point to */
					const references = new Map();

					return [
						{
							...plugin,
							apply: 'build',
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
										const relative = path.posix.relative(
											path.posix.dirname(chunk.fileName),
											file_name
										);
										const import_path = relative.startsWith('.') ? relative : `./${relative}`;

										s ??= new MagicString(code);
										for (; index !== -1; index = code.indexOf(id, index + id.length)) {
											s.update(index, index + id.length, import_path);
										}
									}

									if (!s) return;

									return {
										code: s.toString(),
										map: this.environment.config.build.sourcemap
											? s.generateMap({ hires: 'boundary' })
											: null
									};
								}
							}
						}
					];
				}

				// the rest are only needed to run the built Worker in workerd during preview
				return [{ ...plugin, apply: is_preview }];
			}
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

					return {
						environments: {
							ssr: {
								optimizeDeps: {
									// Prebundle dependencies before the first request, otherwise
									// a dependency found while handling a request reloads the
									// module graph and can fail that request
									entries: [
										// Follow the route entries SvelteKit already specifies but
										// drop the `!` pattern that excludes `+server` and `+page.server`
										...[entries].flat().filter((entry) => !entry.startsWith('!')),
										...server_entries.map((file) => `${file}.{js,ts}`)
									],
									include: ['@sveltejs/kit > devalue', '@sveltejs/kit > esm-env'],
									exclude,
									rolldownOptions: {
										plugins: [
											// avoid optimising modules which don't exist yet
											{
												name: 'rolldown-plugin-sveltekit-adapter-cloudflare-env',
												resolveId: {
													filter: { id: /^\$(app|env)\// },
													handler: (id) => ({ id, external: true })
												}
											}
										]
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

				// the other Cloudflare plugins read the resolved Vite config from this hook, but it also
				// points the environments' `build.outDir` at the build output, which the adapter writes
				// itself, so we give it copies of the environments to leave SvelteKit's output alone
				return cloudflare_config_resolved_hook.call(this, {
					...config,
					environments: Object.fromEntries(
						Object.entries(config.environments).map(([name, environment]) => [
							name,
							{ ...environment, build: { ...environment.build } }
						])
					)
				});
			}
		}
	];
}
