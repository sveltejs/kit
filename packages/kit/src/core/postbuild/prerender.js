import process from 'node:process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { walk } from '../../utils/filesystem.js';
import { decode_uri, resolve, SCHEME, strip_base } from '../../utils/url.js';
import { escape_html } from '../../utils/escape.js';
import { logger } from '../utils.js';
import { write } from '../sync/utils.js';
import { extract_svelte_config, load_vite_config } from '../config/index.js';
import { get_route_segments } from '../../utils/routing.js';
import { queue } from './queue.js';
import { crawl, resolve_link } from './crawl.js';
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

/** @typedef {import('types').ValidatedConfig['prerender']} PrerenderConfig */
/** @typedef {Extract<keyof PrerenderConfig, `handle${string}`>} HandlerName */
/**
 * @template {HandlerName} K
 * @typedef {Omit<Parameters<Extract<PrerenderConfig[K], (details: any) => void>>[0], 'message'>} Details
 */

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
			assets: config.files.assets,
			base: config.paths.base,
			type: 'shell'
		});

		write(`${config.outDir}/output/prerendered/pages/index.html`, fallback);
		prerendered.pages.set('/', { file: 'index.html' });

		return { prerendered, prerender_map };
	}

	const emulator = await config.adapter?.emulate?.();

	/** @type {import('types').Logger} */
	const log = logger({ verbose });

	/**
	 * The files we have written, and where
	 * @type {Map<string, string>}
	 */
	const saved = new Map();

	/**
	 * What to throw for each problem that can be handled in the config
	 * @type {{ [K in HandlerName]: (details: Details<K>) => never }}
	 */
	const errors = {
		handleHttpError({ status, path, referrer, referenceType }) {
			const details =
				status === 404 && referrer ? { path, reference_type: referenceType, referrer } : { path };

			if (status === 404 && !strip_base(path, config.paths.base)) {
				e.prerender_path_outside_base(details);
			}

			e.prerender_http_error(details);
		},
		handleMissingId: ({ path, id, referrers }) =>
			e.prerender_missing_id({ path, id, referrers: bullet_list(referrers) }),
		handleEntryGeneratorMismatch: ({ generatedFromId, entry, matchedId }) =>
			e.prerender_entry_generator_mismatch({
				id: generatedFromId,
				entry,
				matched: matchedId === entry ? 'a static route' : matchedId
			}),
		handleUnseenRoutes: ({ routes }) => e.prerender_unseen_routes({ routes: bullet_list(routes) }),
		handleInvalidUrl: ({ href, referrer }) =>
			e.prerender_invalid_url(referrer ? { href, referrer } : { href })
	};

	/**
	 * Reports a problem as the config asks, and fails the build unless it was handled
	 * @template {HandlerName} K
	 * @param {K} name
	 * @param {Details<K>} details
	 */
	function report(name, details) {
		const handler = config.prerender[name];
		if (handler === 'ignore') return;

		const message = capture_message(() => errors[name](details));

		if (typeof handler === 'function') {
			try {
				// @ts-expect-error TS can't tell that the handler and details have the same name
				return void handler({ ...details, message });
			} catch (error) {
				log.prettyError(error, import.meta.dirname);
			}
		} else {
			log.error(`\n${message}\n`);
			if (handler === 'warn') return;

			if (!handler) {
				log.err(
					`To suppress or handle this error, implement \`${name}\` in https://svelte.dev/docs/kit/@sveltejs-kit-vite#prerender\n`
				);
			}
		}

		throw new Error('__handled__');
	}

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

	/** Decoded paths that don't need to be visited, starting with those of files that already exist */
	const seen = new Set([`${config.paths.base}/${config.appDir}/env.js`]);

	for (const file of walk(`${out}/client`)) {
		seen.add(`${config.paths.base}/${file}`);
	}

	const immutable = `${config.appDir}/immutable`;
	if (existsSync(`${out}/server/${immutable}`)) {
		for (const file of walk(`${out}/server/${immutable}`)) {
			seen.add(`${config.paths.base}/${immutable}/${file}`);
		}
	}

	const remote_prefix = `${config.paths.base}/${config.appDir}/remote/`;

	/** @type {Map<string, Promise<any>>} */
	const remote_responses = new Map();

	const progress = is_tty ? show_progress() : null;

	/** @type {Set<string>} */
	const resolved_route_ids = new Set();

	/** @type {Map<string, Set<string>>} */
	const expected_hashlinks = new Map();

	/** @type {Map<string, Set<string>>} */
	const actual_hashlinks = new Map();

	/**
	 * `url` is what we request, and `path` is its decoded pathname, which decides the file we write
	 * @typedef {{ url: URL, path: string }} Page
	 */

	/**
	 * @param {string} pathname an encoded pathname. A query string or hash is ignored
	 * @returns {Page}
	 */
	function get_page(pathname) {
		const url = new URL(prerender_origin + pathname);
		url.search = url.hash = '';

		return { url, path: decode_uri(url.pathname) };
	}

	/**
	 * @param {string | null} referrer
	 * @param {string} pathname an encoded pathname
	 * @param {string} [generated_from_id]
	 */
	function enqueue(referrer, pathname, generated_from_id) {
		const page = get_page(pathname);

		if (!seen.has(page.path)) {
			seen.add(page.path);
			q.add(() => visit(page, referrer, generated_from_id));
		}

		return page;
	}

	/** @param {Response} response */
	function get_route_id(response) {
		return decode_uri(response.headers.get('x-sveltekit-routeid') ?? '');
	}

	/**
	 * @param {Page} page
	 * @param {string?} referrer
	 * @param {string} [generated_from_id]
	 */
	async function visit(page, referrer, generated_from_id) {
		if (!strip_base(page.path, config.paths.base)) {
			report('handleHttpError', {
				status: 404,
				path: page.path,
				referrer,
				referenceType: 'linked'
			});
			return;
		}

		/** @type {Map<string, import('types').PrerenderDependency>} */
		const dependencies = new Map();

		await progress?.update(page.path);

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
				if (file.startsWith(config.appDir + '/')) {
					return readFileSync(`${out}/server/${file}`);
				}

				// stuff in `static`
				return readFileSync(join(config.files.assets, file));
			},
			emulator
		});

		const route_id = get_route_id(response);
		if (route_id && generated_from_id && route_id !== generated_from_id) {
			report('handleEntryGeneratorMismatch', {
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
			const prerender = result.response.headers.get('x-sveltekit-prerender');
			const route_id = get_route_id(result.response);

			if (prerender && route_id && prerender_map.get(route_id) !== 'auto') {
				prerender_map.set(route_id, prerender === 'true' ? true : 'auto');
			}

			const body = result.body ?? new Uint8Array(await result.response.arrayBuffer());

			save(result.response, body, get_page(dependency_path), page.path, 'fetched');
		}

		// if it's a 200 HTML response, crawl it. Skip error responses, as we don't save those
		if (
			response.ok &&
			config.prerender.crawl &&
			matches_content_type(response.headers.get('content-type'), 'text/html')
		) {
			const { ids, links, invalid } = crawl(body.toString(), page.url);

			for (const href of invalid) {
				report('handleInvalidUrl', { href, referrer: page.path });
			}

			actual_hashlinks.set(page.path, new Set(ids));

			for (const { pathname, hash } of links) {
				// TODO warn that query strings have no effect on statically-exported pages

				const linked = enqueue(page.path, pathname);

				if (hash) {
					const key = linked.path + decode_uri(hash);

					expected_hashlinks.set(key, (expected_hashlinks.get(key) ?? new Set()).add(page.path));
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
		const is_redirect = response.status >= 300 && response.status < 400;
		const headers = Object.fromEntries(response.headers);

		const type = headers['content-type'];
		const is_html = is_redirect || matches_content_type(type, 'text/html');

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

		if (saved.has(file)) return;

		prerendered_routes.add(get_route_id(response));

		if (is_redirect) {
			const location = headers['location'];

			if (location) {
				// an absolute URL was marked as external, even if it has our origin
				const target = SCHEME.test(location) ? undefined : resolve_link(location, url);

				if (target) {
					enqueue(path, target.pathname);
				} else if (target === null) {
					report('handleInvalidUrl', { href: location, referrer: path });
				}

				if (!headers['x-sveltekit-normalize']) {
					const content = escape_html(`0;url=${location}`, true);

					write(
						dest,
						`<script>location.href=${devalue.uneval(location)};</script><meta http-equiv="refresh" content="${content}">`
					);

					saved.set(file, dest);
					prerendered.redirects.set(path, {
						status: response.status,
						location: target
							? target.pathname + target.search + target.hash
							: resolve(url.pathname, location)
					});
					prerendered.paths.push(path);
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

			write(dest, body);
			saved.set(file, dest);
			manifest.assets.add(file);

			if (is_html) {
				prerendered.pages.set(path, { file });
			} else {
				prerendered.assets.set(path, { type });
			}

			prerendered.paths.push(path);
		} else if (!response.ok) {
			report('handleHttpError', { status: response.status, path, referrer, referenceType });
		}
	}

	/** @type {Array<import('types').RemotePrerenderInternals>} */
	const prerender_functions = [];

	for (const loader of Object.values(manifest.remotes)) {
		const module = await loader();

		for (const fn of Object.values(module.default)) {
			if (fn?.__?.type === 'prerender') {
				prerender_functions.push(fn.__);
			}
		}
	}

	if (!prerender_functions.length && !prerender_map.values().some(Boolean)) {
		return { prerendered, prerender_map };
	}

	// only run the server after this check so that we
	// don't run the user's init hook unnecessarily
	await init();

	log.info('Prerendering');

	for (const entry of config.prerender.entries) {
		if (entry === '*') {
			for (const [id, prerender] of prerender_map) {
				if (prerender) {
					// remove optional parameters from the route
					const segments = get_route_segments(id).filter((segment) => !segment.startsWith('[['));
					const path = '/' + segments.join('/');

					if (!path.includes('[')) enqueue(null, config.paths.base + encodeURI(path));
				}
			}
		} else {
			enqueue(null, config.paths.base + encode_entry(entry));
		}
	}

	for (const [id, { entries = [] }] of metadata.routes) {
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

		const args = internals.has_arg ? inputs.map((arg) => '/' + stringify_remote_arg(arg)) : [''];

		for (const arg of args) {
			enqueue(null, remote_prefix + internals.id + arg);
		}
	}

	await q.done();
	progress?.clear();

	// handle invalid fragment links
	for (const [key, referrers] of expected_hashlinks) {
		const index = key.indexOf('#');
		const path = key.slice(0, index);
		const id = key.slice(index + 1);

		const ids = actual_hashlinks.get(path);

		// ignore fragment links to pages that were not prerendered
		if (ids && !ids.has(id) && !SPECIAL_HASHLINKS.has(id)) {
			report('handleMissingId', { id, path, referrers: Array.from(referrers) });
		}
	}

	const routes = [...prerender_map.keys()].filter(
		(id) => prerender_map.get(id) === true && !prerendered_routes.has(id)
	);

	if (routes.length > 0) report('handleUnseenRoutes', { routes });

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

/**
 * Shows the path being crawled, replacing the previous one. This avoids a wall of text
 * when there are many pages
 */
function show_progress() {
	const { stdout, stderr } = process;
	const { write } = stdout;

	let updated = 0;

	// whether the last line of output is ours, so that we never clear output from the app
	let ours = false;
	let needs_newline = true;

	for (const stream of [stdout, stderr]) {
		stream.write = new Proxy(stream.write, {
			apply(target, this_arg, args) {
				const chunk = args[0];

				if (chunk.length > 0) {
					ours = false;
					needs_newline = chunk.at(-1) !== (typeof chunk === 'string' ? '\n' : 10);
				}

				return Reflect.apply(target, this_arg, args);
			}
		});
	}

	function clear() {
		// move the cursor up a line, and clear it
		if (ours) write.call(stdout, '\x1B[1A\x1B[2K');
	}

	return {
		clear,

		/** @param {string} path */
		async update(path) {
			clear();
			write.call(stdout, `${needs_newline ? '\n' : ''}crawling ${path}\n`);
			ours = true;
			needs_newline = false;

			if (Date.now() - updated > 50) {
				updated = Date.now();

				// without this, the update will rarely be visible, and progress will appear stuck
				await new Promise((f) => setTimeout(f, 0));
			}
		}
	};
}
