import process from 'node:process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { walk } from '../../utils/filesystem.js';
import { noop } from '../../utils/functions.js';
import { decode_uri, has_scheme_or_authority, resolve } from '../../utils/url.js';
import { escape_html } from '../../utils/escape.js';
import { logger } from '../utils.js';
import { write } from '../sync/utils.js';
import { extract_svelte_config, load_vite_config } from '../config/index.js';
import { get_route_segments } from '../../utils/routing.js';
import { queue } from './queue.js';
import { crawl, is_internal } from './crawl.js';
import { forked } from '../../utils/fork.js';
import * as devalue from 'devalue';
import { createReadableStream } from '@sveltejs/kit/node';
import generate_fallback from './fallback.js';
import { stringify_remote_arg } from '../../runtime/shared.js';
import { matches_content_type } from '../../utils/http.js';
import { fix_stack_trace } from '../../runtime/server/sourcemaps.js';
import * as e from '../../messages/build-errors.js';
import * as w from '../../messages/build-warnings.js';
import { capture_message } from '../../messages/internal/build.js';
import { bullet_list } from '../../utils/format.js';

export default forked(import.meta.url, prerender);

// https://html.spec.whatwg.org/multipage/browsing-the-web.html#scrolling-to-a-fragment
// "If fragment is the empty string, then return the special value top of the document."
// ...and
// "If decodedFragment is an ASCII case-insensitive match for the string 'top', then return the top of the document."
const SPECIAL_HASHLINKS = new Set(['', 'top']);

/**
 * @param {{
 *   hash: boolean;
 *   out: string;
 *   manifest_path: string;
 *   metadata: import('types').ServerMetadata;
 *   verbose: boolean;
 *   env: Record<string, string>;
 *   vite_config_file: string | undefined;
 *   vite_mode: string | undefined;
 *   vite_root: string | undefined;
 *   is_tty: boolean | undefined;
 * }} opts
 */
async function prerender({
	hash,
	out,
	manifest_path,
	metadata,
	verbose,
	env,
	vite_config_file,
	vite_mode,
	vite_root,
	is_tty
}) {
	/** @type {import('types').SSRManifest} */
	const manifest = (await import(pathToFileURL(manifest_path).href)).manifest;

	/** @type {import('types').ServerModule} */
	const { configure, format_response } = await import(pathToFileURL(`${out}/server/index.js`).href);

	const { init, respond } = await configure({
		building: true,
		prerendering: true,
		env,
		manifest,
		read: (file) => createReadableStream(`${out}/server/${file}`)
	});

	const throw_handled = () => {
		throw new Error('__handled__');
	};

	/**
	 * @template {{message: string}} T
	 * @template {Omit<T, 'message'>} K
	 * @param {string} name
	 * @param {'fail' | 'warn' | 'ignore' | undefined | ((details: T) => void)} input
	 * @param {(details: K) => string} format
	 * @returns {(details: K & { error?: unknown }) => void}
	 */
	function normalise_error_handler(name, input, format) {
		/**
		 * @param {any} details
		 */
		function log_failure(details) {
			const message = format(details);
			log.error(`\n${message}\n`);
		}

		switch (input) {
			case 'fail':
				return (details) => {
					log_failure(details);
					throw_handled();
				};
			case 'warn':
				return log_failure;
			case 'ignore':
				return noop;
			case undefined: {
				return (details) => {
					log_failure(details);

					log.err(
						`To suppress or handle this error, implement \`${name}\` in https://svelte.dev/docs/kit/@sveltejs-kit-vite#prerender\n`
					);

					throw_handled();
				};
			}
			default:
				return (details) => {
					const message = format(details);

					try {
						// @ts-expect-error TS thinks T might be of a different kind, but it's not
						input({ ...details, message });
					} catch (error) {
						log.prettyError(error, import.meta.dirname);
						throw_handled();
					}
				};
		}
	}

	const OK = 2;
	const REDIRECT = 3;

	/** @type {import('types').Prerendered} */
	const prerendered = {
		pages: new Map(),
		assets: new Map(),
		redirects: new Map(),
		paths: []
	};

	/** @type {import('types').PrerenderMap} */
	const prerender_map = new Map();

	for (const [id, { prerender }] of metadata.routes) {
		if (prerender !== undefined) {
			prerender_map.set(id, prerender);
		}
	}

	/** @type {Set<string>} */
	const prerendered_routes = new Set();

	const vite_config = await load_vite_config(vite_config_file, vite_mode, vite_root);

	const config = extract_svelte_config(vite_config);

	const prerender_origin = config.paths.origin || 'http://sveltekit-prerender';

	if (hash) {
		const fallback = await generate_fallback({
			manifest_path,
			env,
			out_dir: config.outDir,
			origin: prerender_origin,
			assets: config.files.assets
		});

		const file = output_filename('/', true);
		const dest = `${config.outDir}/output/prerendered/pages/${file}`;

		write(dest, fallback);

		prerendered.pages.set('/', { file });

		return { prerendered, prerender_map };
	}

	const emulator = await config.adapter?.emulate?.();

	/** @type {import('types').Logger} */
	const log = logger({ verbose });

	/** @type {Map<string, string>} */
	const saved = new Map();

	const handle_http_error = normalise_error_handler(
		'handleHttpError',
		config.prerender.handleHttpError,
		({ status, path, referrer, referenceType }) => {
			if (status === 404) {
				if (!path.startsWith(config.paths.base)) {
					return capture_message(() =>
						e.prerender_path_outside_base(
							referrer ? { path, reference_type: referenceType, referrer } : { path }
						)
					);
				}

				if (referrer) {
					return capture_message(() =>
						e.prerender_http_error({ path, reference_type: referenceType, referrer })
					);
				}
			}

			return capture_message(() => e.prerender_http_error({ path }));
		}
	);

	const handle_missing_id = normalise_error_handler(
		'handleMissingId',
		config.prerender.handleMissingId,
		({ path, id, referrers }) => {
			return capture_message(() =>
				e.prerender_missing_id({
					path,
					id,
					referrers: bullet_list(referrers)
				})
			);
		}
	);

	const handle_entry_generator_mismatch = normalise_error_handler(
		'handleEntryGeneratorMismatch',
		config.prerender.handleEntryGeneratorMismatch,
		({ generatedFromId, entry, matchedId }) => {
			return capture_message(() =>
				e.prerender_entry_generator_mismatch({
					id: generatedFromId,
					entry,
					matched: matchedId === entry ? 'a static route' : matchedId
				})
			);
		}
	);

	const handle_not_prerendered_route = normalise_error_handler(
		'handleUnseenRoutes',
		config.prerender.handleUnseenRoutes,
		({ routes }) => {
			return capture_message(() => e.prerender_unseen_routes({ routes: bullet_list(routes) }));
		}
	);

	const handle_invalid_url = normalise_error_handler(
		'handleInvalidUrl',
		config.prerender.handleInvalidUrl,
		({ href, referrer }) => {
			return capture_message(() =>
				e.prerender_invalid_url(referrer ? { href, referrer } : { href })
			);
		}
	);

	const q = queue(config.prerender.concurrency);

	/**
	 * @param {string} path
	 * @param {boolean} is_html
	 */
	function output_filename(path, is_html) {
		const file = path.slice(config.paths.base.length + 1) || 'index.html';

		if (is_html && !file.endsWith('.html')) {
			return file + (file.endsWith('/') ? 'index.html' : '.html');
		}

		return file;
	}

	const files = new Set(walk(`${out}/client`));
	files.add(`${config.appDir}/env.js`);

	const immutable = `${config.appDir}/immutable`;
	if (existsSync(`${out}/server/${immutable}`)) {
		for (const file of walk(`${out}/server/${immutable}`)) {
			files.add(`${config.appDir}/immutable/${file}`);
		}
	}

	const remote_prefix = `${config.paths.base}/${config.appDir}/remote/`;

	const seen = new Set();
	const written = new Set();

	/** @type {Map<string, Promise<any>>} */
	const remote_responses = new Map();

	/** @type {null | { clear: () => void; update: (path: string) => void; updated: number }} */
	let progress = null;

	if (is_tty) {
		// Where possible, provide progress feedback by showing the path we're
		// currently requesting, then clearing the line once the response comes in.
		// This avoids the wall of text that happens when you prerender
		// many pages and log each response
		const { stdout, stderr } = process;

		let current = false;
		let needs_newline = true;

		const write = stdout.write;

		/** @param {string} value */
		const print = (value) => write.call(stdout, value);

		/** @type {ProxyHandler<typeof stdout.write>} */
		const intercept = {
			apply(target, this_arg, args) {
				const chunk = args[0];
				if (chunk.length > 0) {
					current = false;
					needs_newline =
						typeof chunk === 'string' ? !chunk.endsWith('\n') : chunk[chunk.length - 1] !== 10;
				}
				return Reflect.apply(target, this_arg, args);
			}
		};

		stdout.write = new Proxy(stdout.write, intercept);
		stderr.write = new Proxy(stderr.write, intercept);

		progress = {
			clear: () => {
				// If app code writes to stdout or stderr, don't move the cursor to clear
				// the previous progress log, because that will corrupt things
				if (!current) return;

				print('\x1B[1A'); // move cursor to start of progress update
				print('\x1B[2K'); // clear current line
			},

			update: (path) => {
				// if we're in the middle of a line, start a new one
				if (needs_newline) print('\n');

				print(`crawling ${path}\n`);
				current = true;
				needs_newline = false;
			},

			updated: 0
		};
	}

	/** @type {Set<string>} */
	const resolved_route_ids = new Set();

	/** @type {Map<string, Set<string>>} */
	const expected_hashlinks = new Map();

	/** @type {Map<string, Set<string>>} */
	const actual_hashlinks = new Map();

	/**
	 * Something to prerender. `url` is what we request, and `path` is the decoded pathname that
	 * decides which file is written
	 * @typedef {{ url: URL, path: string }} Page
	 */

	/**
	 * @param {string} pathname an encoded pathname. A query string or hash has no effect on which file is written
	 * @param {string | null} referrer
	 * @returns {Page | undefined}
	 */
	function get_page(pathname, referrer) {
		const url = new URL(prerender_origin + pathname);
		url.search = url.hash = '';

		try {
			return { url, path: decodeURI(url.pathname) };
		} catch {
			handle_invalid_url({ href: url.pathname, referrer });
		}
	}

	/**
	 * @param {string | null} referrer
	 * @param {string} pathname an encoded pathname
	 * @param {string} [generated_from_id]
	 */
	function enqueue(referrer, pathname, generated_from_id) {
		const page = get_page(pathname, referrer);

		if (page && !seen.has(page.path)) {
			seen.add(page.path);

			const file = page.path.slice(config.paths.base.length + 1);
			if (!files.has(file)) void q.add(() => visit(page, referrer, generated_from_id));
		}

		return page;
	}

	/** @param {Headers} headers */
	function get_route_id(headers) {
		const id = headers.get('x-sveltekit-routeid');
		return id === null ? null : decode_uri(id);
	}

	/**
	 * @param {Page} page
	 * @param {string?} referrer
	 * @param {string} [generated_from_id]
	 */
	async function visit(page, referrer, generated_from_id) {
		if (!page.path.startsWith(config.paths.base)) {
			handle_http_error({ status: 404, path: page.path, referrer, referenceType: 'linked' });
			return;
		}

		/** @type {Map<string, import('types').PrerenderDependency>} */
		const dependencies = new Map();

		if (progress) {
			progress.clear();
			progress.update(page.path);

			if (Date.now() - progress.updated > 50) {
				progress.updated = Date.now();

				// without this, the update will rarely be visible, and progress will appear stuck
				await new Promise((f) => setTimeout(f, 0));
			}
		}

		const request = new Request(page.url);

		const response = await respond(request, {
			getClientAddress() {
				e.prerender_client_address();
			},
			prerendering: {
				dependencies,
				remote_responses,
				resolved_route_ids
			},
			read: (file) => {
				// stuff we just wrote
				const filepath = saved.get(file);
				if (filepath) return readFileSync(filepath);

				// Static assets emitted during build
				if (file.startsWith(config.appDir)) {
					return readFileSync(`${out}/server/${file}`);
				}

				// stuff in `static`
				return readFileSync(join(config.files.assets, file));
			},
			emulator
		});

		const route_id = get_route_id(response.headers);
		if (route_id !== null && generated_from_id !== undefined && route_id !== generated_from_id) {
			handle_entry_generator_mismatch({
				generatedFromId: generated_from_id,
				entry: page.path,
				matchedId: route_id
			});
		}

		if (response.status >= 400) {
			console.log(await format_response(response.status, request, manifest));
		}

		const body = Buffer.from(await response.arrayBuffer());

		save(response, body, page, referrer, 'linked');

		for (const [dependency_path, result] of dependencies) {
			const { headers } = result.response;

			const prerender = headers.get('x-sveltekit-prerender');
			if (prerender) {
				const route_id = get_route_id(headers);
				if (route_id !== null) {
					const existing_value = prerender_map.get(route_id);
					if (existing_value !== 'auto') {
						prerender_map.set(route_id, prerender === 'true' ? true : 'auto');
					}
				}
			}

			const body = result.body ?? new Uint8Array(await result.response.arrayBuffer());

			const dependency = get_page(dependency_path, page.path);
			if (dependency) save(result.response, body, dependency, page.path, 'fetched');
		}

		// avoid triggering `filterSerializeResponseHeaders` guard
		const headers = Object.fromEntries(response.headers);

		// if it's a 200 HTML response, crawl it. Skip error responses, as we don't save those
		if (
			response.ok &&
			config.prerender.crawl &&
			matches_content_type(headers['content-type'], 'text/html')
		) {
			const { ids, links, invalid } = crawl(body.toString(), page.url);

			for (const href of invalid) {
				handle_invalid_url({ href, referrer: page.path });
			}

			actual_hashlinks.set(page.path, new Set(ids));

			for (const { pathname, hash } of links) {
				// TODO warn that query strings have no effect on statically-exported pages

				const linked = enqueue(page.path, pathname);

				if (linked && hash) {
					const key = linked.path + decode_uri(hash);

					if (!expected_hashlinks.has(key)) {
						expected_hashlinks.set(key, new Set());
					}

					/** @type {Set<string>} */ (expected_hashlinks.get(key)).add(page.path);
				}
			}
		}
	}

	/**
	 * @param {Response} response
	 * @param {string | Uint8Array} body
	 * @param {Page} page
	 * @param {string | null} referrer
	 * @param {'linked' | 'fetched'} referenceType
	 */
	function save(response, body, { url, path }, referrer, referenceType) {
		const response_type = Math.floor(response.status / 100);
		const headers = Object.fromEntries(response.headers);

		const type = headers['content-type'];
		const is_html = response_type === REDIRECT || matches_content_type(type, 'text/html');

		if (!is_html && response.status === 200 && path.slice(config.paths.base.length + 1) === '') {
			e.prerender_root_non_html({ base: config.paths.base || '/' });
		}

		const category = path.startsWith(remote_prefix)
			? 'data'
			: referenceType === 'linked'
				? 'pages'
				: 'dependencies';

		const file = output_filename(path, is_html);
		const dest = `${config.outDir}/output/prerendered/${category}/${file}`;

		if (written.has(file)) return;

		const route_id = get_route_id(response.headers);
		if (route_id !== null) prerendered_routes.add(route_id);

		if (response_type === REDIRECT) {
			const location = headers['location'];

			if (location) {
				const target = new URL(location, url);

				// anything absolute was marked as external, even if it has the same origin
				if (!has_scheme_or_authority(location) && is_internal(target, url.origin)) {
					enqueue(path, target.pathname);
				}

				if (!headers['x-sveltekit-normalize']) {
					write(
						dest,
						`<script>location.href=${devalue.uneval(
							location
						)};</script><meta http-equiv="refresh" content="${escape_html(
							`0;url=${location}`,
							true
						)}">`
					);

					written.add(file);

					if (!prerendered.redirects.has(path)) {
						prerendered.redirects.set(path, {
							status: response.status,
							location: resolve(url.pathname, location)
						});

						prerendered.paths.push(path);
					}
				}
			} else {
				w.prerender_redirect_location_missing({ path });
			}

			return;
		}

		if (response.status === 200) {
			if (existsSync(dest) && statSync(dest).isDirectory()) {
				e.prerender_directory_conflict({ path });
			}

			const dir = dirname(dest);

			if (existsSync(dir) && !statSync(dir).isDirectory()) {
				const parent = path.split('/').slice(0, -1).join('/');
				e.prerender_directory_conflict({ path, parent });
			}

			mkdirSync(dir, { recursive: true });

			writeFileSync(dest, body);
			written.add(file);

			if (is_html) {
				prerendered.pages.set(path, {
					file
				});
			} else {
				prerendered.assets.set(path, {
					type
				});
			}

			prerendered.paths.push(path);
		} else if (response_type !== OK) {
			handle_http_error({
				status: response.status,
				path,
				referrer,
				referenceType
			});
		}

		manifest.assets.add(file);
		saved.set(file, dest);
	}

	/** @type {Array<{ id: string, entries: Array<string>}>} */
	const route_level_entries = [];
	for (const [id, { entries }] of metadata.routes.entries()) {
		if (entries) {
			route_level_entries.push({ id, entries });
		}
	}

	let should_prerender = false;

	for (const value of prerender_map.values()) {
		if (value) {
			should_prerender = true;
			break;
		}
	}

	/** @type {Array<import('types').RemotePrerenderInternals>} */
	const prerender_functions = [];

	for (const loader of Object.values(manifest.remotes)) {
		const module = await loader();

		for (const fn of Object.values(module.default)) {
			if (fn?.__?.type === 'prerender') {
				prerender_functions.push(fn.__);
				should_prerender = true;
			}
		}
	}

	if (!should_prerender) {
		return { prerendered, prerender_map };
	}

	// only run the server after the `should_prerender` check so that we
	// don't run the user's init hook unnecessarily
	await init();

	log.info('Prerendering');

	for (const entry of config.prerender.entries) {
		if (entry === '*') {
			for (const [id, prerender] of prerender_map) {
				if (prerender) {
					// remove optional parameters from the route
					const segments = get_route_segments(id).filter((segment) => !segment.startsWith('[['));
					const processed_id = '/' + segments.join('/');

					if (processed_id.includes('[')) continue;
					const path = `/${get_route_segments(processed_id).join('/')}`;
					enqueue(null, config.paths.base + encodeURI(path));
				}
			}
		} else {
			enqueue(null, config.paths.base + encode_entry(entry));
		}
	}

	for (const { id, entries } of route_level_entries) {
		for (const entry of entries) {
			enqueue(null, config.paths.base + entry, id);
		}
	}

	for (const internals of prerender_functions) {
		/** @type {any[]} */
		let inputs;

		try {
			inputs = (await internals.inputs?.()) ?? [];
		} catch (e) {
			if (e instanceof Error) fix_stack_trace(e);
			throw e;
		}

		if (internals.has_arg) {
			for (const arg of inputs) {
				enqueue(null, remote_prefix + internals.id + '/' + stringify_remote_arg(arg));
			}
		} else {
			enqueue(null, remote_prefix + internals.id);
		}
	}

	await q.done();
	progress?.clear();

	// handle invalid fragment links
	for (const [key, referrers] of expected_hashlinks) {
		const index = key.indexOf('#');
		const path = key.slice(0, index);
		const id = key.slice(index + 1);

		const hashlinks = actual_hashlinks.get(path);
		// ignore fragment links to pages that were not prerendered
		if (!hashlinks) continue;

		if (!hashlinks.has(id) && !SPECIAL_HASHLINKS.has(id)) {
			handle_missing_id({ id, path, referrers: Array.from(referrers) });
		}
	}

	/** @type {string[]} */
	const not_prerendered = [];

	for (const [route_id, prerender] of prerender_map) {
		if (prerender === true && !prerendered_routes.has(route_id)) {
			not_prerendered.push(route_id);
		}
	}

	if (not_prerendered.length > 0) {
		handle_not_prerendered_route({ routes: not_prerendered });
	}

	return { prerendered, prerender_map };
}

/**
 * An entry can be encoded already, unless its path contains a `%` that is not part of an escape sequence
 * @param {string} entry
 */
function encode_entry(entry) {
	const [path] = entry.split(/[?#]/, 1);

	try {
		decodeURI(path);
		return path;
	} catch {
		return encodeURI(path);
	}
}
