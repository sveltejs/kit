/** @import { CloudflareConfig } from '@cloudflare/vite-plugin' */
/** @import { ResolvedConfig } from 'vite' */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
	cleanBuildOutputDir,
	getWorkerAssetsDir,
	getWorkerBundleDir,
	writeRootConfig,
	writeWorkerConfig
} from '@cloudflare/build-output-utils';
import { exactRegex } from '@rolldown/pluginutils';
import { plugin_config } from './config.js';
import { plugin_workers_stub } from './platform.js';
import { plugin_wasm, restore_wasm_imports } from './wasm.js';
import {
	get_assets_binding,
	resolve_not_found_handling,
	validate_worker_settings,
	generate_redirects,
	append_headers,
	is_dev_or_build,
	sync_bindings,
	sync_process_env
} from './utils.js';

const files = fileURLToPath(new URL('./files', import.meta.url));

/** @type {{ name: string, version: string }} */
const { name, version } = JSON.parse(
	fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')
);

/** @type {typeof import('./index.js').default} */
export default function (options = {}) {
	const worker = options.worker ?? true;
	// Add a random query so we can reliably string-replace the stub
	const stub_import =
		import.meta.resolve('./src/virtual-cloudflare-workers.js') + '?' + crypto.randomUUID();

	/** @type {ResolvedConfig} */
	let vite_config;
	/** @type {CloudflareConfig} */
	let cloudflare_config;
	/** @type {string | undefined} */
	let custom_entrypoint;
	/** @type {import('./config.js').Forward | undefined} */
	let forward;
	// the bare import that the custom worker import of the adapter becomes in the build, which adapt
	// points at the generated worker
	const worker_placeholder = `__sveltekit_cloudflare_worker_${crypto.randomUUID()}__`;

	if (/** @type {Record<string, unknown>} */ (options).config !== undefined) {
		throw new Error(
			'The adapter `config` option has been removed. Please remove it from your adapter configuration'
		);
	}

	if (/** @type {Record<string, unknown>} */ (options).platformProxy !== undefined) {
		throw new Error(
			'The adapter `platformProxy` option has been removed. Use the `persistState` and `remoteBindings` options instead'
		);
	}

	/** @type {import('./index.js').PluginOptions} */
	const plugin_options = {
		persistState: options.persistState,
		remoteBindings: options.remoteBindings
	};

	return {
		name: '@sveltejs/adapter-cloudflare',
		async adapt(builder) {
			if (fs.existsSync(`${builder.config.files.assets}/_headers`)) {
				throw new Error(
					`The _headers file should be placed in the project root rather than the ${builder.config.files.assets} directory`
				);
			}

			if (fs.existsSync(`${builder.config.files.assets}/_redirects`)) {
				throw new Error(
					`The _redirects file should be placed in the project root rather than the ${builder.config.files.assets} directory`
				);
			}

			validate_worker_settings();

			const worker_config = cloudflare_config.worker;
			const not_found_handling = resolve_not_found_handling(worker_config, worker);
			const root = vite_config.root;

			await cleanBuildOutputDir(root);

			const assets = getWorkerAssetsDir(root);
			fs.mkdirSync(assets, { recursive: true });

			// client assets and prerendered pages
			const assets_dest = `${assets}${builder.config.paths.base}`;
			fs.mkdirSync(assets_dest, { recursive: true });

			// If no Worker script is present or the Worker fetches an asset,
			// this file is served when a request fails to match an asset.
			if (not_found_handling === '404-page') {
				// generate 404.html first which can then be overridden by prerendering, if the user defined such a page.
				await builder.generateFallback(path.join(assets, '404.html'));
			}
			builder.writeClient(assets_dest);
			restore_wasm_imports(`${assets}/${builder.getAppPath()}/immutable/assets`);
			builder.writePrerendered(assets_dest);
			if (not_found_handling === 'single-page-application') {
				// this is served with a 200 OK
				await builder.generateFallback(path.join(assets, 'index.html'));
			}

			if (worker) {
				const worker_dir = getWorkerBundleDir(root);
				const worker_dest = `${worker_dir}/index.js`;
				const server_dir = `${worker_dir}/server`;
				builder.writeServer(server_dir);
				replace_stub(server_dir, stub_import);
				restore_wasm_imports(server_dir);

				// with a custom worker, the generated one becomes a module that it imports
				const generated_dest = custom_entrypoint ? `${worker_dir}/sveltekit.js` : worker_dest;
				builder.generateServerInstance(`${worker_dir}/server.js`, { serverDirectory: server_dir });
				builder.copy(`${files}/worker.js`, generated_dest, {
					replace: {
						'@sveltejs/kit/adapter/server': './server.js',
						BASE_PATH: JSON.stringify(builder.config.paths.base),
						APP_PATH: JSON.stringify(builder.getAppPath()),
						MANIFEST_ASSETS: JSON.stringify(builder.manifest.assets.map((a) => a.path)),
						PRERENDERED: JSON.stringify(builder.prerendered.paths),
						ASSETS_BINDING: JSON.stringify(get_assets_binding(worker_config))
					}
				});
				if (custom_entrypoint) {
					// the custom worker is an entry of the sveltekit server build, so they share modules
					replace_import(server_dir, worker_placeholder, generated_dest);
					const entry = `./${posixify(path.relative(worker_dir, server_dir))}/${CUSTOM_WORKER_ENTRY}.js`;
					fs.writeFileSync(
						worker_dest,
						`export * from '${entry}';\nexport { default } from '${entry}';\n`
					);
				}
				if (builder.hasServerInstrumentationFile()) {
					const initializer = builder.createInstrumentationInitializer({
						outputDirectory: worker_dir,
						serverDirectory: server_dir,
						environment: `import { env } from 'cloudflare:workers';\nexport default env;\n`
					});
					builder.instrument({
						entrypoint: worker_dest,
						instrumentation: `${server_dir}/instrumentation.server.js`,
						initializer,
						module: {
							// a custom worker can have named exports, such as durable objects
							generateText: ({ instrumentation, start, initializer }) =>
								`import './${initializer}';\nimport './${instrumentation}';\nexport * from './${start}';\nexport { default } from './${start}';\n`
						}
					});
				}
			}

			// _headers
			const headers_src = '_headers';
			const headers_dest = `${assets}/_headers`;
			/** @type {string | undefined} */
			let headers;
			if (fs.existsSync(headers_src)) {
				headers = fs.readFileSync(headers_src, 'utf-8');
			}
			fs.writeFileSync(headers_dest, generate_headers(builder.getAppPath(), headers));

			// _redirects
			const redirects_src = '_redirects';
			const redirects_dest = `${assets}/_redirects`;
			if (fs.existsSync(redirects_src)) {
				fs.copyFileSync(redirects_src, redirects_dest);
			}
			const prerendered_redirects = generate_redirects(builder.prerendered.redirects, builder.log);
			if (prerendered_redirects) {
				fs.writeFileSync(redirects_dest, prerendered_redirects, { flag: 'a' });
			}

			/** @type {typeof worker_config} */
			const output_config = {
				...worker_config,
				assets: { ...worker_config.assets, notFoundHandling: not_found_handling }
			};
			if (!worker) {
				// an assets binding is rejected when there is no Worker to use it
				output_config.env = Object.fromEntries(
					Object.entries(worker_config.env ?? {}).filter(([, binding]) => binding.type !== 'assets')
				);
			}

			await writeWorkerConfig({
				root,
				config: output_config,
				// without a manifest, only the assets are deployed
				manifest: worker
					? {
							type: 'partial',
							mainModule: 'index.js',
							modules: get_wasm_modules(getWorkerBundleDir(root))
						}
					: undefined
			});
			await writeRootConfig({
				root,
				settings: {
					accountId: cloudflare_config.accountId,
					complianceRegion: cloudflare_config.complianceRegion
				},
				buildContext: {
					isPreview: process.env.CLOUDFLARE_PREVIEW_BUILD === 'true',
					mode: vite_config.mode
				},
				producer: { name, version }
			});
		},
		supports: {
			read: () => true,
			instrumentation: () => true
		},
		dev: {
			// sveltekit renders requests in the worker in workerd
			respond: (request, { getClientAddress, resolve }) =>
				forward ? forward(request, getClientAddress) : resolve(request)
		},
		vite: ({ config }) => {
			if (config.paths.assets) {
				throw new Error(
					'@sveltejs/adapter-cloudflare does not support `paths.assets`. Remove it from your SvelteKit configuration.'
				);
			}

			return {
				customPreview: true,
				plugins: [
					{
						name: 'vite-plugin-sveltekit-adapter-cloudflare-resolved-config',
						configResolved(config) {
							vite_config = config;
						}
					},
					...plugin_config({
						set_config: (config) => (cloudflare_config = config),
						set_custom_entrypoint: (entrypoint) => (custom_entrypoint = entrypoint),
						set_forward: (value) => (forward = value),
						server_entries: [
							config.files.hooks.server,
							config.files.hooks.universal,
							`${config.files.src}/instrumentation.server`
						].map(posixify),
						worker,
						paths: {
							base: config.paths.base,
							app: `${config.paths.base.slice(1)}${config.paths.base ? '/' : ''}${config.appDir}`
						},
						plugin_options
					}),
					...plugin_wasm(),
					{
						name: 'vite-plugin-sveltekit-adapter-cloudflare-env',
						apply: is_dev_or_build,
						config: {
							// runs after the Cloudflare Vite plugin resolved `cloudflare.config.ts`
							// but before SvelteKit reads `process.env`
							order: 'post',
							handler(user_config, env) {
								const root = path.resolve(user_config.root ?? process.cwd());
								// like the Cloudflare Vite plugin, only read `.dev.vars` files when the Worker runs
								// locally, so that a build doesn't use local secrets
								const env_dir =
									env.command === 'build' || user_config.envDir === false
										? false
										: path.resolve(root, user_config.envDir ?? '.');
								sync_process_env(cloudflare_config.worker, env_dir, env.mode);
								sync_bindings(cloudflare_config.worker);
							}
						}
					},
					plugin_workers_stub(stub_import),
					plugin_custom_worker_build(() => custom_entrypoint, worker_placeholder)
				]
			};
		}
	};
}

/**
 * @param {string} app_dir
 * @param {string | undefined} content existing `_headers` file content
 * @returns {string}
 */
function generate_headers(app_dir, content = '') {
	content = append_headers(
		`/${app_dir}/*`,
		['X-Robots-Tag: noindex', 'Cache-Control: no-cache'],
		content
	);

	content = append_headers(
		`/${app_dir}/immutable/*`,
		['! Cache-Control', 'Cache-Control: public, immutable, max-age=31536000'],
		content
	);

	return content;
}

/**
 * Finds the `.wasm` files in the Worker's bundle, which the build output has to list
 * because only JavaScript modules and source maps are found automatically
 * @param {string} directory
 * @returns {Record<string, { type: 'wasm' }>}
 */
function get_wasm_modules(directory) {
	/** @type {Record<string, { type: 'wasm' }>} */
	const modules = {};

	for (const file of fs.readdirSync(directory, { recursive: true, encoding: 'utf8' })) {
		if (file.endsWith('.wasm')) modules[posixify(file)] = { type: 'wasm' };
	}

	return modules;
}

/** @param {string} str */
function posixify(str) {
	return str.replace(/\\/g, '/');
}

/**
 * @param {string} directory
 * @param {string} stub_import
 */
function replace_stub(directory, stub_import) {
	// Pad outside the string literal so that existing source-map columns stay valid.
	const padding = ' '.repeat(stub_import.length - 'cloudflare:workers'.length);
	// recurse, find stub_import, replace with "cloudflare:workers"
	const files = fs.readdirSync(directory);
	for (const file of files) {
		const file_path = path.join(directory, file);
		if (fs.statSync(file_path).isDirectory()) {
			replace_stub(file_path, stub_import);
		} else if (file.endsWith('.js')) {
			let contents = fs.readFileSync(file_path, 'utf8');
			if (contents.includes(stub_import)) {
				for (const quote of ['"', "'"]) {
					contents = contents.replaceAll(
						`${quote}${stub_import}${quote}`,
						`${quote}cloudflare:workers${quote}${padding}`
					);
				}
				fs.writeFileSync(file_path, contents);
			}
		}
	}
}

/** the name of the custom worker entry in the sveltekit server build */
const CUSTOM_WORKER_ENTRY = 'custom-worker';

const WORKER_VIRTUAL_ID = '\0virtual:@sveltejs/adapter-cloudflare/worker';

/**
 * builds the custom worker as an entry of the sveltekit server build, so modules both import are
 * bundled once, and points its import of the adapter at a placeholder that adapt replaces
 * @param {() => string | undefined} get_custom_entrypoint
 * @param {string} placeholder
 * @returns {import('vite').Plugin}
 */
function plugin_custom_worker_build(get_custom_entrypoint, placeholder) {
	let root = process.cwd();

	return {
		name: 'vite-plugin-sveltekit-adapter-cloudflare-custom-worker-build',
		apply: 'build',
		// runs before vite resolves the import to the module the worker uses in dev
		enforce: 'pre',
		config(user_config) {
			root = path.resolve(user_config.root ?? process.cwd());
		},
		configEnvironment: {
			order: 'post',
			handler(name, config) {
				const entrypoint = get_custom_entrypoint();
				if (name !== 'ssr' || !entrypoint) return;

				const input = config.build?.rolldownOptions?.input;
				if (!input || typeof input !== 'object' || Array.isArray(input)) {
					throw new Error(
						"Failed to find SvelteKit's server build inputs. This should not happen."
					);
				}
				input[CUSTOM_WORKER_ENTRY] = path.resolve(root, entrypoint);
			}
		},
		resolveId: {
			filter: { id: [exactRegex('@sveltejs/adapter-cloudflare/worker'), exactRegex(placeholder)] },
			handler(id) {
				if (!get_custom_entrypoint() || this.environment.name !== 'ssr') return;
				if (id === placeholder) return { id, external: true };
				return WORKER_VIRTUAL_ID;
			}
		},
		load: {
			filter: { id: exactRegex(WORKER_VIRTUAL_ID) },
			handler: () =>
				`import worker from '${placeholder}';\n` +
				'export const fetch = (request, env, ctx) => worker.fetch(request, env, ctx);\n'
		}
	};
}

/**
 * replaces a bare import with a relative import of target in the javascript files in directory
 * @param {string} directory
 * @param {string} specifier
 * @param {string} target
 */
function replace_import(directory, specifier, target) {
	for (const file of fs.readdirSync(directory)) {
		const file_path = path.join(directory, file);
		if (fs.statSync(file_path).isDirectory()) {
			replace_import(file_path, specifier, target);
		} else if (file.endsWith('.js')) {
			const contents = fs.readFileSync(file_path, 'utf8');
			if (!contents.includes(specifier)) continue;

			let relative = posixify(path.relative(path.dirname(file_path), target));
			if (!relative.startsWith('.')) relative = `./${relative}`;
			fs.writeFileSync(file_path, contents.replaceAll(specifier, relative));
		}
	}
}
