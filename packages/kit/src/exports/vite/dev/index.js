/** @import { RequestEvent } from '@sveltejs/kit' */
/** @import { ViteDevServer } from 'vite' */
/** @import { ManifestData, PrerenderOption, RemoteChunk, ServerModule, ValidatedConfig, SSRManifest } from 'types' */
import process from 'node:process';
import fs from 'node:fs';
import path from 'node:path';
import { URL } from 'node:url';
import { AsyncLocalStorage } from 'node:async_hooks';
import { styleText } from 'node:util';
import sirv from 'sirv';
import { generate_manifest, loud_ssr_load_module } from './generate_manifest.js';
import { createReadableStream, getRequest, setResponse } from '../../../exports/node/index.js';
import { coalesce_to_error, set_error_stack } from '../../../utils/error.js';
import { resolve_entry } from '../../../utils/filesystem.js';
import { load_and_validate_params } from '../../../core/params.js';
import { from_fs, to_fs } from '../../../utils/vite.js';
import { posixify } from '../../../utils/os.js';
import { load_error_page } from '../../../core/config/index.js';
import { SRC_ROOT, SVELTE_KIT_ASSETS } from '../../../constants.js';
import * as sync from '../../../core/sync/sync.js';
import { get_runtime_base } from '../../../core/utils.js';
import '../../../utils/mime.js'; // extend mrmime with additional types (affects sirv too)
import {
	adds_vite_devtools_dock,
	is_chrome_devtools_request,
	is_remote_module,
	not_found
} from '../utils.js';
import { SCHEME } from '../../../utils/url.js';
import { check_feature } from '../../../core/features.js';
import * as e from '../../../messages/build-errors.js';
import { escape_html } from '../../../utils/escape.js';
import { get_runner } from '../../../runner.js';
import { write_server } from '../../../core/sync/write_server.js';
import { write_tsconfig } from '../../../core/sync/write_tsconfig/index.js';
import create_manifest_data from '../../../core/sync/create_manifest_data/index.js';

/**
 * @param {typeof import('vite')} vite the peer resolved vite module
 * @param {ViteDevServer} vite_dev_server
 * @param {ValidatedConfig} svelte_config
 * @param {() => Map<string, RemoteChunk>} get_remotes
 * @param {string} root The project root directory
 * @param {(manifest_data: ManifestData) => void} set_manifest_data
 * @return {Promise<Promise<() => void>>}
 */
export async function dev(
	vite,
	vite_dev_server,
	svelte_config,
	get_remotes,
	root,
	set_manifest_data
) {
	/** @type {AsyncLocalStorage<{ event: RequestEvent, config: any, prerender: PrerenderOption }>} */
	const async_local_storage = new AsyncLocalStorage();

	globalThis.__SVELTEKIT_TRACK__ = (label) => {
		const context = async_local_storage.getStore();
		if (!context || context.prerender === true) return;

		check_feature(
			/** @type {string} */ (context.event.route.id),
			context.config,
			label,
			svelte_config.adapter
		);
	};

	const fetch = globalThis.fetch;
	globalThis.fetch = (info, init) => {
		if (typeof info === 'string' && !SCHEME.test(info)) {
			e.fetch_relative_url({ url: info });
		}

		return fetch(info, init);
	};

	write_tsconfig(svelte_config, root);

	/** @type {ManifestData} */
	let manifest_data;
	/** @type {string | null} */
	let params_file = null;
	/** @type {SSRManifest} */
	let manifest;

	/** @type {Error | null} */
	let manifest_error = null;

	const runner = get_runner(vite, vite_dev_server);
	const { hot } = vite_dev_server.environments.client;

	/**
	 * Log a response to the console, routed through Vite's logger so that it
	 * respects the configured `logLevel` and any `customLogger`
	 * @param {number} status
	 * @param {string} log
	 */
	function log_dev_response(status, log) {
		if (status < 400) {
			vite_dev_server.config.logger.info(log);
		} else {
			vite_dev_server.config.logger.error(log);
		}
	}

	const vite_devtools = adds_vite_devtools_dock(vite_dev_server.config);

	/** @type {PromiseWithResolvers<void> | undefined} */
	let init_manifest;
	let manifest_version = 0;

	/** @param {boolean} [validate_params] */
	async function update_manifest(validate_params = true) {
		// A later edit may start another update while the params module loads.
		const version = ++manifest_version;
		const is_current = () => version === manifest_version;

		try {
			manifest_data = create_manifest_data(svelte_config, root);
			params_file = manifest_data.params && path.resolve(root, manifest_data.params);
			sync.create(svelte_config, root, manifest_data, false);
			set_manifest_data(manifest_data);

			if (!validate_params) return;

			await load_and_validate_params({
				routes: manifest_data.routes,
				params_path: manifest_data.params,
				load: (file) =>
					loud_ssr_load_module(vite, vite_dev_server, runner, path.resolve(root, file), is_current)
			});

			if (!is_current()) return;

			manifest = generate_manifest(
				vite,
				vite_dev_server,
				runner,
				svelte_config,
				manifest_data,
				root,
				get_remotes
			);
			manifest.vite_devtools = vite_devtools;

			if (manifest_error) {
				manifest_error = null;
				hot.send({ type: 'full-reload' });
			}
		} catch (error) {
			if (!is_current()) return;
			manifest_error = /** @type {Error} */ (error);

			console.error(styleText(['bold', 'red'], manifest_error.message));
			hot.send({
				type: 'error',
				err: {
					message: manifest_error.message ?? 'Invalid routes',
					stack: ''
				}
			});
		}

		// If an edit supersedes the first request's validation, only the latest update
		// can unblock requests with a usable manifest or a current error.
		init_manifest?.resolve();
	}

	// Initializing the Vite SSR runner before the server starts is unsafe, but generated types
	// don't depend on it and should be available as soon as the dev server is ready.
	await update_manifest(false);

	/** @param {Error} error */
	function fix_stack_trace(error) {
		if (!error.stack) {
			return;
		}

		let prelude = '';
		let start = -1;
		let end = 0;

		const lines = error.stack
			.replaceAll('\0', '') // remove null bytes from e.g. virtual module IDs, or the response will fail
			.split('\n')
			.map((line, i) => {
				const match = /^ {4}at (?:[^(]+ \((.+)\)|(.+))$/.exec(line);
				if (!match) {
					prelude += line + '\n';
					end = i + 1;
					return line;
				}

				const loc = match[1] ?? match[2];
				const file = loc.replace(/:\d+:\d+$/, '');

				if (fs.existsSync(file)) {
					if (!file.includes('node_modules') && !file.includes(SRC_ROOT)) {
						if (start === -1) start = i;
						end = i + 1;
					}

					return line.replace(file, path.relative(process.cwd(), file));
				}

				return line;
			})
			// if no user-code frame was found, keep only the prelude (message/header)
			// lines and drop everything else so the message isn't duplicated
			.slice(start === -1 ? end : start, end);

		return set_error_stack(error, prelude + lines.join('\n'));
	}

	/** @param {string} file */
	function affects_params(file) {
		if (!params_file) return false;
		if (file === params_file) return true;

		// Matchers can be defined in another module. Follow SSR importers back to the entry.
		const graph = vite_dev_server.environments.ssr.moduleGraph;
		const changed = graph.getModulesByFile(posixify(file));
		if (!changed) return false;

		const entry = posixify(params_file);
		const modules = new Set(changed);
		for (const mod of modules) {
			if (mod.file === entry) return true;
			for (const importer of mod.importers) modules.add(importer);
		}
		return false;
	}

	/**
	 * @param {string} event
	 * @param {(file: string) => void} cb
	 */
	const watch = (event, cb) => {
		vite_dev_server.watcher.on(event, (file) => {
			if (affects_params(file)) return debounce(update_manifest);
			if (
				file.startsWith(svelte_config.files.routes + path.sep) ||
				file.startsWith(svelte_config.files.assets + path.sep) ||
				(event === 'add' &&
					file.startsWith(svelte_config.files.params) &&
					file === resolve_entry(svelte_config.files.params, svelte_config.moduleExtensions)) ||
				is_remote_module(file) ||
				// in contrast to server hooks, client hooks are written to the client manifest
				// and therefore need rebuilding when they are added/removed
				file.startsWith(svelte_config.files.hooks.client)
			) {
				cb(file);
			}
		});
	};
	/** @type {NodeJS.Timeout | null } */
	let timeout = null;
	/** @param {() => void} to_run */
	const debounce = (to_run) => {
		timeout && clearTimeout(timeout);
		timeout = setTimeout(() => {
			timeout = null;
			to_run();
		}, 100);
	};

	// Debounce add/unlink events because in case of folder deletion or moves
	// they fire in rapid succession, causing needless invocations.
	// These watchers only run for routes, param matchers, and client hooks.
	watch('add', () => debounce(update_manifest));
	watch('unlink', () => debounce(update_manifest));
	watch('change', (file) => {
		// `manifest_data` may be undefined if initial manifest creation failed. In that case
		// there's nothing to update — the manifest will be created from scratch on the first request.
		if (!manifest_data) return;
		// Don't run for a single file if the whole manifest is about to get updated
		// Unless it's a file where the trailing slash page option might have changed
		if (timeout || !/\+(page|layout|server).*$/.test(file)) return;
		if (!sync.update(svelte_config, manifest_data, file, root)) debounce(update_manifest);
	});

	const { appTemplate, errorTemplate, serviceWorker, hooks } = svelte_config.files;

	// vite client only executes a full reload if the triggering html file path is index.html
	// kit defaults to src/app.html, so unless user changed that to index.html
	// send the vite client a full-reload event without path being set
	if (appTemplate !== 'index.html') {
		vite_dev_server.watcher.on('change', (file) => {
			if (file === appTemplate) {
				hot.send({ type: 'full-reload' });
			}
		});
	}

	vite_dev_server.watcher.on('all', (_, file) => {
		if (
			file === appTemplate ||
			file === errorTemplate ||
			file.startsWith(serviceWorker) ||
			file.startsWith(hooks.server)
		) {
			write_server(svelte_config, path.join(svelte_config.outDir, 'generated', 'dev'), root);
		}
	});

	const assets = svelte_config.paths.assets ? SVELTE_KIT_ASSETS : svelte_config.paths.base;
	const asset_server = sirv(svelte_config.files.assets, {
		dev: true,
		etag: true,
		maxAge: 0,
		extensions: []
	});

	vite_dev_server.middlewares.use((req, res, next) => {
		const base = `${vite_dev_server.config.server.https ? 'https' : 'http'}://${
			req.headers[':authority'] || req.headers.host
		}`;

		let decoded = new URL(base + req.url).pathname;
		try {
			decoded = decodeURI(decoded);
		} catch {
			// malformed URI — let the runtime respond with a 400 error page
			return next();
		}

		if (decoded.startsWith(assets)) {
			const pathname = decoded.slice(assets.length);
			const file = svelte_config.files.assets + pathname;

			if (fs.existsSync(file) && !fs.statSync(file).isDirectory()) {
				if (has_correct_case(file, svelte_config.files.assets)) {
					req.url = encodeURI(pathname); // don't need query/hash
					asset_server(req, res);
					return;
				}
			}
		}

		next();
	});

	const env = vite.loadEnv(vite_dev_server.config.mode, svelte_config.env.dir, '');
	const emulator = await svelte_config.adapter?.emulate?.();

	return () => {
		const serve_static_middleware = vite_dev_server.middlewares.stack.find(
			(middleware) =>
				/** @type {Function} */ (middleware.handle).name === 'viteServeStaticMiddleware'
		);

		// Vite's static middleware would serve project files at URLs like /test, /static and
		// /package.json before our routes get a chance. See https://github.com/vitejs/vite/issues/7363
		remove_static_middlewares(vite_dev_server.middlewares);

		vite_dev_server.middlewares.use(async (req, res) => {
			// Vite throws a Cannot read properties of undefined (reading 'wrapDynamicImport')
			// if you try to run ssr.runner.import before the server has started so
			// we do it inside here to avoid that
			if (!init_manifest) {
				init_manifest = Promise.withResolvers();
				void update_manifest();
			}
			await init_manifest.promise;

			// Vite's base middleware strips out the base path. Restore it
			const original_url = req.url;
			req.url = req.originalUrl;
			try {
				const base = `${vite_dev_server.config.server.https ? 'https' : 'http'}://${
					req.headers[':authority'] || req.headers.host
				}`;

				let decoded = new URL(base + req.url).pathname;
				try {
					decoded = decodeURI(decoded);
				} catch {
					// malformed URI — the runtime will respond with a 400
				}
				const file = posixify(
					path.resolve(root, decoded.slice(svelte_config.paths.base.length + 1))
				);
				const is_file = fs.existsSync(file) && !fs.statSync(file).isDirectory();
				const allowed =
					!vite_dev_server.config.server.fs.strict ||
					vite_dev_server.config.server.fs.allow.some((dir) => file.startsWith(dir));

				if (is_file && allowed) {
					req.url = original_url;
					// @ts-expect-error
					serve_static_middleware.handle(req, res);
					return;
				}

				if (is_chrome_devtools_request(decoded, res)) {
					return;
				}

				if (!decoded.startsWith(svelte_config.paths.base)) {
					return not_found(req, res, svelte_config.paths.base);
				}

				if (decoded === svelte_config.paths.base + '/service-worker.js') {
					const resolved = resolve_entry(
						svelte_config.files.serviceWorker,
						svelte_config.moduleExtensions
					);

					if (resolved) {
						res.writeHead(200, {
							'content-type': 'application/javascript'
						});
						res.end(`import '${svelte_config.paths.base}${to_fs(resolved)}';`);
					} else {
						res.writeHead(404);
						res.end('not found');
					}

					return;
				}

				// resolve the instrumentation file per request so that changes to it
				// are picked up on new requests
				const resolved_instrumentation = resolve_entry(
					path.join(svelte_config.files.src, 'instrumentation.server'),
					svelte_config.moduleExtensions
				);

				if (resolved_instrumentation) {
					if (svelte_config.adapter && !svelte_config.adapter.supports?.instrumentation?.()) {
						e.adapter_instrumentation_unsupported({
							file: resolved_instrumentation,
							adapter: svelte_config.adapter.name
						});
					}

					const { set_env } = await runner.import('<sveltekit:generated>/env/config.js');
					set_env(env);
					await runner.import(resolved_instrumentation);
				}

				const { configure, format_response } = /** @type {ServerModule} */ (
					await runner.import(`${get_runtime_base(root)}/server/index.js`)
				);

				const { init, respond } = await configure({
					manifest,
					env,
					read: (file) => createReadableStream(from_fs(file)),
					assets,
					fix_stack_trace
				});

				await init();

				const request = (svelte_config.adapter?.vite?.getRequest ?? getRequest)({
					base,
					request: req,
					response: res
				});

				if (manifest_error) {
					console.error(styleText(['bold', 'red'], manifest_error.message));

					const error_page = load_error_page(svelte_config);

					/** @param {{ status: number; message: string }} opts */
					const error_template = ({ status, message }) => {
						return error_page
							.replace(/%sveltekit\.status%/g, String(status))
							.replace(/%sveltekit\.error\.message%/g, escape_html(message));
					};

					res.writeHead(500, {
						'Content-Type': 'text/html; charset=utf-8'
					});
					res.end(
						error_template({ status: 500, message: manifest_error.message ?? 'Invalid routes' })
					);

					return;
				}

				const rendered = await respond(request, {
					getClientAddress: () => {
						const { remoteAddress } = req.socket;
						if (remoteAddress) return remoteAddress;
						throw new Error('Could not determine clientAddress');
					},
					read: (file) => {
						if (file in manifest.server_assets) {
							return fs.readFileSync(from_fs(file));
						}

						return fs.readFileSync(path.join(svelte_config.files.assets, file));
					},
					before_handle: async (event, config, prerender, handle) => {
						// we need to use .run because .enterWith() is not supported in Cloudflare Workers
						// see https://blog.cloudflare.com/workers-node-js-asynclocalstorage/
						return await async_local_storage.run({ event, config, prerender }, handle);
					},
					emulator
				});

				if (rendered.status === 404) {
					// @ts-expect-error
					serve_static_middleware.handle(req, res, async () => {
						log_dev_response(
							rendered.status,
							await format_response(rendered.status, request, manifest)
						);
						(svelte_config.adapter?.vite?.setResponse ?? setResponse)(res, rendered);
					});
				} else {
					log_dev_response(
						rendered.status,
						await format_response(rendered.status, request, manifest)
					);
					(svelte_config.adapter?.vite?.setResponse ?? setResponse)(res, rendered);
				}
			} catch (e) {
				const error = coalesce_to_error(e);
				res.statusCode = 500;
				res.setHeader('content-type', 'text/plain; charset=utf-8');
				fix_stack_trace(error);
				console.error(styleText(['bold', 'red'], String(error)));
				res.end(error.stack || error.message); // handle `stackless` errors
			}
		});
	};
}

/**
 * @param {import('connect').Server} server
 */
function remove_static_middlewares(server) {
	const static_middlewares = ['viteServeStaticMiddleware', 'viteServePublicMiddleware'];
	for (let i = server.stack.length - 1; i > 0; i--) {
		// @ts-expect-error using internals
		if (static_middlewares.includes(server.stack[i].handle.name)) {
			server.stack.splice(i, 1);
		}
	}
}

/**
 * Determine if a file is being requested with the correct case,
 * to ensure consistent behaviour between dev and prod and across
 * operating systems. Note that we can't use realpath here,
 * because we don't want to follow symlinks
 * @param {string} file
 * @param {string} assets
 * @returns {boolean}
 */
function has_correct_case(file, assets) {
	if (file === assets) return true;

	const parent = path.dirname(file);

	if (fs.readdirSync(parent).includes(path.basename(file))) {
		return has_correct_case(parent, assets);
	}

	return false;
}
