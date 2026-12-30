/** @import { PreviewServer } from 'vite' */
/** @import { ValidatedConfig, ServerModule } from 'types' */
import fs from 'node:fs';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnv } from 'vite';
import { createReadableStream, getRequest, setResponse } from '../../../exports/node/index.js';
import { send_file } from '../../../exports/node/send_file.js';
import { SVELTE_KIT_ASSETS } from '../../../constants.js';
import { walk } from '../../../utils/filesystem.js';
import { relative_pathname, strip_base } from '../../../utils/url.js';
import { file_response, is_chrome_devtools_request, not_found } from '../utils.js';
import { set_error_stack } from '../../../utils/error.js';
import * as e from '../../../messages/build-errors.js';

/**
 * @param {PreviewServer} vite
 * @param {ValidatedConfig} svelte_config
 */
export async function preview(vite, svelte_config) {
	const { paths } = svelte_config;
	const base = paths.base;
	const assets = paths.assets ? SVELTE_KIT_ASSETS : paths.base;

	const protocol = vite.config.preview.https ? 'https' : 'http';

	const dir = join(svelte_config.outDir, 'output/server');

	if (!fs.existsSync(`${dir}/manifest.js`)) {
		e.preview_build_missing({ dir }, { stackless: true });
	}

	const instrumentation = join(dir, 'instrumentation.server.js');
	if (fs.existsSync(instrumentation)) {
		await import(pathToFileURL(instrumentation).href);
	}

	/** @type {ServerModule} */
	const { configure } = await import(pathToFileURL(join(dir, 'index.js')).href);

	/** @type {{ manifest: import('types').SSRManifest }} */
	const { manifest } = await import(pathToFileURL(join(dir, 'manifest.js')).href);

	/** @type {import('types').ServerInstance} */
	let server;

	try {
		server = await configure({
			manifest,
			env: loadEnv(vite.config.mode, svelte_config.env.dir, ''),
			read: (file) => createReadableStream(`${dir}/${file}`),
			assets
		});

		await server.init();
	} catch (error) {
		// Vite erases the error message when starting the preview server so we store
		// it in the stack instead. This ensures errors thrown using `stackless`
		// are still readable
		if (error instanceof Error) set_error_stack(error, error.message);
		throw error;
	}

	const emulator = await svelte_config.adapter?.emulate?.();

	const files = create_file_map(svelte_config, assets, manifest.prerendered_routes);

	return () => {
		// Remove the base middleware. It screws with the URL.
		// It also only lets through requests beginning with the base path, so that requests beginning
		// with the assets URL never reach us. We could serve assets separately before the base
		// middleware, but we'd need that to occur after the compression and cors middlewares, so would
		// need to insert it manually into the stack, which would be at least as bad as doing this.
		for (let i = vite.middlewares.stack.length - 1; i > 0; i--) {
			// @ts-expect-error using internals
			if (vite.middlewares.stack[i].handle.name === 'viteBaseMiddleware') {
				vite.middlewares.stack.splice(i, 1);
			}
		}

		vite.middlewares.use((req, res, next) => {
			const { pathname, search } = new URL(/** @type {string} */ (req.url), 'http://dummy');

			// if `paths.base === '/a/b/c`, then the root route is `/a/b/c/`,
			// regardless of the `trailingSlash` route option
			if (base.length > 1 && pathname === base) {
				let location = base + '/';
				if (search) location += search;
				res.writeHead(307, {
					location
				});
				res.end();
				return;
			}

			let file;

			try {
				file = files.get(decodeURI(pathname));
			} catch {
				// malformed URI
			}

			if (file === 'redirect') {
				const canonical = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname + '/';
				res.writeHead(308, {
					// relative so (possibly invisible) path prefixes are preserved
					location: relative_pathname(pathname, canonical) + search
				});
				res.end();
				return;
			}

			if (file) {
				send_file(req, res, file);
				return;
			}

			if (is_chrome_devtools_request(pathname, res)) {
				return;
			}

			if (strip_base(pathname, base)) {
				next();
			} else {
				res.statusCode = 404;
				not_found(req, res, base);
			}
		});

		// SSR
		vite.middlewares.use(async (req, res) => {
			const host = req.headers[':authority'] || req.headers.host;

			const request = (svelte_config.adapter?.vite?.getRequest ?? getRequest)({
				base: `${protocol}://${host}`,
				request: req,
				response: res
			});

			(svelte_config.adapter?.vite?.setResponse ?? setResponse)(
				res,
				await server.respond(request, {
					getClientAddress: () => {
						const { remoteAddress } = req.socket;
						if (remoteAddress) return remoteAddress;
						throw new Error('Could not determine clientAddress');
					},
					read: (file) => {
						if (file in manifest.server_assets) {
							return fs.readFileSync(join(dir, file));
						}

						return fs.readFileSync(join(svelte_config.files.assets, file));
					},
					emulator
				})
			);
		});
	};
}

/**
 * Every pathname preview answers from the build output: client assets, prerendered files,
 * and `'redirect'` for the non-canonical trailing-slash form of a prerendered path
 * @param {ValidatedConfig} svelte_config
 * @param {string} assets
 * @param {Set<string>} prerendered
 */
export function create_file_map(svelte_config, assets, prerendered) {
	/** @type {Map<string, import('../../node/send_file.js').FileResponse | 'redirect'>} */
	const files = new Map();

	/**
	 * @param {string} pathname
	 * @param {string} file
	 * @param {Record<string, string>} [headers]
	 */
	function add(pathname, file, headers) {
		if (files.has(pathname)) return;

		const stats = fs.statSync(file, { throwIfNoEntry: false });
		if (stats?.isFile()) files.set(pathname, { ...file_response(file, stats), headers });
	}

	const client = join(svelte_config.outDir, 'output/client');
	const immutable = { 'cache-control': 'public,max-age=31536000,immutable' };

	// dotfiles are not served, apart from `.well-known`
	const client_files = [...walk(client)]
		.filter((file) => file.startsWith('.well-known/') || !/(^|\/)\./.test(file))
		.sort();

	for (const file of client_files) {
		const hashed = file.startsWith(`${svelte_config.appDir}/immutable/`);
		add(`${assets}/${file}`, join(client, file), hashed ? immutable : undefined);
	}

	// `/foo` and `/foo/` also resolve to `foo.html`, or to `foo/index.html` when only that exists
	for (const file of client_files) {
		if (!file.endsWith('.html')) continue;

		const is_index = file === 'index.html' || file.endsWith('/index.html');
		const with_slash = `${assets}/${is_index ? file.slice(0, -10) : file.slice(0, -5) + '/'}`;

		add(with_slash, join(client, file));
		add(with_slash.slice(0, -1), join(client, file));
	}

	const base = svelte_config.paths.base;

	for (const pathname of prerendered) {
		// invert `output_filename` in the prerenderer
		const file = pathname.slice(base.length + 1) || 'index.html';

		for (const category of ['pages', 'dependencies', 'data']) {
			const dir = join(svelte_config.outDir, 'output/prerendered', category);
			const candidate = join(dir, file);

			// a decoded `\` is a path separator on Windows, which can take the path out of the directory
			if (!candidate.startsWith(dir + sep)) continue;

			add(pathname, candidate);
			add(pathname, candidate + (file.endsWith('/') ? 'index.html' : '.html'));
		}
	}

	for (const pathname of prerendered) {
		const inverted = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname + '/';
		if (!files.has(inverted)) files.set(inverted, 'redirect');
	}

	return files;
}
