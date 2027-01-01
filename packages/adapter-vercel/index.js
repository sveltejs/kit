import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { VERSION } from '@sveltejs/kit';
import { nodeFileTrace } from '@vercel/nft';
import {
	create_optional_peer_dependency_checker,
	escape_src,
	parse_isr_expiration,
	pattern_to_src,
	resolve_runtime
} from './utils.js';

const INTERNAL = '![-]'; // this name is guaranteed not to conflict with user routes

/** @type {typeof import('./index.js').default} **/
const plugin = function ({ static: is_static = false, ...defaults } = {}) {
	// @ts-ignore TODO remove this in a future version
	if ('edge' in defaults || defaults.runtime === 'edge') {
		throw new Error('The `edge` runtime is no longer supported');
	}

	return {
		name: '@sveltejs/adapter-vercel',
		/** @param {import('@sveltejs/kit').Builder} builder */
		async adapt(builder) {
			if (is_static) validate_static_app(builder);

			const dir = '.vercel/output';
			const tmp = builder.getBuildDirectory('vercel-tmp');

			fs.rmSync(dir, { force: true, recursive: true });
			fs.rmSync(tmp, { force: true, recursive: true });

			if (fs.existsSync('vercel.json')) {
				const vercel_file = fs.readFileSync('vercel.json', 'utf-8');
				const vercel_config = JSON.parse(vercel_file);
				validate_vercel_json(builder, vercel_config);
			}

			const files = fileURLToPath(new URL('./files', import.meta.url).href);

			const dirs = {
				static: `${dir}/static${builder.config.paths.base}`,
				functions: `${dir}/functions`
			};

			builder.log.minor('Copying assets...');

			// without a function, nothing can serve `env.js` on demand
			if (is_static) builder.generateEnvModule();

			builder.writeClient(dirs.static);
			builder.writePrerendered(dirs.static);

			const static_config = static_vercel_config(builder, defaults);

			if (is_static) {
				const { appDir, paths, router } = builder.config;
				const { base } = paths;

				if (router.resolution === 'server') {
					// an empty module tells the client that no page matches, so that it leaves
					// the navigation to the browser (e.g. for redirects, or links to files)
					write(`${dirs.static}/${appDir}/route.js`, '');

					// must come before the 404 for missing immutable assets, which can be linked to as well
					const filesystem = static_config.routes.findIndex(
						({ handle }) => handle === 'filesystem'
					);
					static_config.routes.splice(filesystem + 1, 0, {
						src: `${escape_src(base)}/(?:.+/|.+\\.html)?__route\\.js`,
						dest: `${base}/${appDir}/route.js`
					});
				}

				if (has_404_page(builder)) {
					static_config.routes.push({
						src: base ? `${escape_src(base)}(?:/.*)?` : '/.*',
						dest: `${base}/404`,
						status: 404
					});
				}

				write(`${dir}/config.json`, JSON.stringify(static_config, null, '\t'));
				return;
			}

			builder.log.minor('Generating serverless function...');

			/**
			 * @param {string} name
			 * @param {import('./index.js').ServerlessConfig} config
			 * @param {import('@sveltejs/kit').RouteDefinition<import('./index.js').Config>[]} routes
			 * @param {string} [proxy]
			 */
			async function generate_serverless_function(name, config, routes, proxy) {
				const dir = `${dirs.functions}/${name}.func`;
				const entrypoint = `${tmp}/index.js`;

				if (proxy) {
					builder.copy(proxy, entrypoint);
				}

				builder.copy(`${files}/serverless.js`, proxy ? `${tmp}/serverless.js` : entrypoint, {
					replace: {
						SERVER: `./server.js`
					}
				});
				if (builder.hasServerInstrumentationFile()) {
					const initializer = builder.createInstrumentationInitializer({ outputDirectory: tmp });
					builder.instrument({
						entrypoint,
						instrumentation: `${builder.getServerDirectory()}/instrumentation.server.js`,
						initializer
					});
				}
				builder.generateServerInstance(`${tmp}/server.js`, { routes });

				await create_function_bundle(builder, entrypoint, dir, config);

				for (const asset of builder.findServerAssets(routes)) {
					// TODO use symlinks, once Build Output API supports doing so
					builder.copy(`${builder.getServerDirectory()}/${asset}`, `${dir}/${asset}`);
				}
			}

			/** @type {Map<string, { i: number, config: import('./index.js').Config, routes: import('@sveltejs/kit').RouteDefinition<import('./index.js').Config>[] }>} */
			const groups = new Map();

			/** @type {Map<string, { hash: string, route_id: string }>} */
			const conflicts = new Map();

			/** @type {Map<string, string>} */
			const functions = new Map();

			/** @type {Map<import('@sveltejs/kit').RouteDefinition<import('./index.js').Config>, { expiration: number | false, bypassToken: string | undefined, allowQuery: string[], group: number, passQuery: true }>} */
			const isr_config = new Map();

			/** @type {Set<string>} */
			const ignored_isr = new Set();

			// group routes by config
			for (const route of builder.routes) {
				if (route.config.runtime === 'edge') {
					throw new Error('The `edge` runtime is no longer supported');
				}

				const runtime = resolve_runtime(defaults.runtime, route.config.runtime);

				const config = { ...defaults, ...route.config, runtime };

				if (is_prerendered(route)) {
					if (config.isr) {
						ignored_isr.add(route.id);
					}
					continue;
				}

				if (config.isr) {
					const directory = path.relative('.', builder.config.files.routes + route.id);

					if (config.isr.allowQuery?.includes('__pathname')) {
						throw new Error(
							`${directory}: \`__pathname\` is a reserved query parameter for \`isr.allowQuery\``
						);
					}

					isr_config.set(route, {
						expiration: config.isr.expiration,
						bypassToken: config.isr.bypassToken,
						allowQuery: ['__pathname', ...(config.isr.allowQuery ?? [])],
						group: isr_config.size + 1,
						passQuery: true
					});
				}

				const hash = hash_config(config);

				// first, check there are no routes with incompatible configs that will be merged
				const pattern = route.pattern.toString();
				const existing = conflicts.get(pattern);
				if (existing) {
					if (existing.hash !== hash) {
						throw new Error(
							`The ${route.id} and ${existing.route_id} routes must be merged into a single function that matches the ${route.pattern} regex, but they have incompatible configs. You must either rename one of the routes, or make their configs match.`
						);
					}
				} else {
					conflicts.set(pattern, { hash, route_id: route.id });
				}

				// then, create a group for each config
				const id = config.split ? `${hash}-${groups.size}` : hash;
				let group = groups.get(id);
				if (!group) {
					group = { i: groups.size, config, routes: [] };
					groups.set(id, group);
				}

				group.routes.push(route);
			}

			if (ignored_isr.size) {
				builder.log.warn(
					'\nWarning: The following routes have an ISR config which is ignored because the route is prerendered:'
				);

				for (const ignored of ignored_isr) {
					console.log(`    - ${ignored}`);
				}

				console.log(
					'Either remove the "prerender" option from these routes to use ISR, or remove the ISR config.\n'
				);
			}

			const singular = groups.size === 1;

			for (const group of groups.values()) {
				// generate one function for the group
				const name = singular ? `${INTERNAL}/catchall` : `${INTERNAL}/${group.i}`;

				await generate_serverless_function(name, group.config, group.routes);

				for (const route of group.routes) {
					functions.set(route.pattern.toString(), name);
				}
			}

			if (!singular) {
				// we need to create a catch-all route so that 404s are handled
				// by SvelteKit rather than Vercel

				const runtime = resolve_runtime(defaults.runtime);

				await generate_serverless_function(
					`${INTERNAL}/catchall`,
					{ ...defaults, runtime },
					[],
					`${files}/catch-all.js`
				);
			}

			if (builder.config.experimental.remoteFunctions) {
				// Ensure remote functions are always handled by the catchall route, which will be symlinked to /_app/remote.
				// This stops them from being affected by ISR config from other routes that match /[...rest] (ref: #15085)
				// and also makes them show as handled by `/_app/remote` in Vercel's observability.

				const app_path = builder.getAppPath();
				const remote_dir = path.join(dirs.functions, app_path, 'remote'); // Usually .vercel/output/functions/_app/remote
				const remote_symlink_path = `${remote_dir}.func`;

				// Handle remote functions with the catchall route as it won't have any ISR settings
				const target = path.join(dirs.functions, INTERNAL, 'catchall.func');

				// Ensure the parent directory exists before symlinking
				fs.mkdirSync(path.join(dirs.functions, app_path), { recursive: true });

				const relative = path.relative(path.dirname(remote_symlink_path), target);

				fs.symlinkSync(relative, remote_symlink_path);

				static_config.routes.push({
					src: `/${app_path}/remote/.+`,
					dest: `/${app_path}/remote` // Maps to /![-]/catchall via the symlink
				});
			}

			// Vercel's filesystem phase serves a function at its own path, with or without a
			// trailing slash, before the routes below are consulted. Static ISR routes live at
			// their own path, so they must be routed before it to arrive with `__pathname`
			/** @type {any[]} */
			const static_isr_routes = [];

			for (const route of builder.routes) {
				if (is_prerendered(route)) continue;

				const pattern = route.pattern.toString();
				const src = pattern_to_src(pattern);
				const name = functions.get(pattern);

				const isr = isr_config.get(route);
				if (isr) {
					const isr_name = route.id.slice(1) || '__root__'; // should we check that __root__ isn't a route?
					const base = `${dirs.functions}/${isr_name}`;
					const has_page = route.page.methods.length > 0;
					fs.mkdirSync(base, { recursive: true });

					const target = `${dirs.functions}/${name}.func`;
					const relative = path.relative(path.dirname(base), target);

					// create a symlink to the actual function, but use the
					// route name so that we can derive the correct URL
					fs.symlinkSync(relative, `${base}.func`);
					if (has_page) {
						fs.symlinkSync(`../${relative}`, `${base}/__data.json.func`);
					}

					const json = JSON.stringify(
						{ ...isr, expiration: parse_isr_expiration(isr.expiration, route.id) },
						null,
						'\t'
					);

					write(`${base}.prerender-config.json`, json);
					if (has_page) {
						write(`${base}/__data.json.prerender-config.json`, json);
					}

					const routes = route.segments.some((segment) => segment.dynamic)
						? static_config.routes
						: static_isr_routes;

					// capture the requested pathname (minus the `^` anchor) as `__pathname`,
					// since the function otherwise only sees its own path
					const pathname = src.slice(1);

					routes.push({
						src: `^(${pathname})$`,
						dest: `/${isr_name}?__pathname=$1`
					});

					if (has_page) {
						routes.push({
							src: `^(${pathname}/__data.json)$`,
							dest: `/${isr_name}/__data.json?__pathname=$1`
						});
					}
				} else {
					// Create a symlink for each route to the main function for better observability
					// (without this, every request appears to go through `/![-]`)

					// Use 'index' for the root route's filesystem representation
					// Use an empty string ('') for the root route's destination name part in Vercel config
					const is_root = route.id === '/';
					const route_fs_name = is_root ? 'index' : route.id.slice(1);
					const route_dest_name = is_root ? '' : route.id.slice(1);

					// Define paths using path.join for safety
					const base_dir = path.join(dirs.functions, route_fs_name); // e.g., .vercel/output/functions/index
					// The main symlink should be named based on the route, adjacent to its potential directory
					const main_symlink_path = `${base_dir}.func`; // e.g., .vercel/output/functions/index.func
					// The data symlink goes inside the directory
					const data_symlink_path = path.join(base_dir, '__data.json.func'); // e.g., .vercel/output/functions/index/__data.json.func

					const target = path.join(dirs.functions, `${name}.func`); // The actual function directory e.g., .vercel/output/functions/![-].func

					// Ensure the directory for the data endpoint symlink exists (e.g., functions/index/)
					fs.mkdirSync(base_dir, { recursive: true });

					// Calculate relative paths FROM the directory containing the symlink TO the target
					const relative_for_main = path.relative(path.dirname(main_symlink_path), target);
					const relative_for_data = path.relative(path.dirname(data_symlink_path), target); // This is path.relative(base_dir, target)

					// Create symlinks
					fs.symlinkSync(relative_for_main, main_symlink_path); // Creates functions/index.func -> ![-].func
					fs.symlinkSync(relative_for_data, data_symlink_path); // Creates functions/index/__data.json.func -> ../![-].func

					// Add route to the config
					static_config.routes.push({
						src: src + '(?:/__data.json)?$', // Matches the incoming request path
						dest: `/${route_dest_name}` // Maps to the function: '/' for root, '/about' for about, etc.
						// Vercel uses this dest to find the corresponding .func dir/symlink
					});
				}
			}

			const filesystem = static_config.routes.findIndex((route) => route.handle === 'filesystem');
			static_config.routes.splice(filesystem, 0, ...static_isr_routes);

			if (builder.config.router.resolution === 'server') {
				// Create a separate serverless function just for server-side route resolution.
				// By omitting all routes we're ensuring it's small (the routes will still be available
				// to the route resolution, because it does not rely on the server routing manifest)
				const runtime = resolve_runtime(defaults.runtime);

				await generate_serverless_function(
					`${builder.config.appDir}/route`,
					/** @type {any} */ ({ ...defaults, runtime }),
					[]
				);

				static_config.routes.push({
					src: `${builder.config.paths.base}/(?:.+/|.+\\.html)?__route\\.js`,
					dest: `${builder.config.paths.base}/${builder.config.appDir}/route`
				});
			}

			// Catch-all route must come at the end, otherwise it will swallow all other routes,
			// including ISR aliases if there is only one function
			static_config.routes.push({ src: '/.*', dest: `/${INTERNAL}/catchall` });

			builder.log.minor('Writing routes...');

			write(`${dir}/config.json`, JSON.stringify(static_config, null, '\t'));
		},

		supports: {
			read: () => true,
			instrumentation: () => !is_static
		}
	};
};

/** @param {import('./index.js').ServerlessConfig} config */
function hash_config(config) {
	return [
		config.runtime ?? '',
		config.regions ?? '',
		config.memory ?? '',
		config.maxDuration ?? '',
		!!config.isr // need to distinguish ISR from non-ISR functions, because ISR functions can't use streaming mode
	].join('/');
}

/**
 * @param {string} file
 * @param {string} data
 */
function write(file, data) {
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true });
	} catch {
		// do nothing
	}

	fs.writeFileSync(file, data);
}

// This function is duplicated in adapter-static
/**
 * @param {import('@sveltejs/kit').Builder} builder
 * @param {import('./index.js').Config} config
 */
function static_vercel_config(builder, config) {
	/** @type {any[]} */
	const prerendered_redirects = [];

	/** @type {Record<string, { path: string }>} */
	const overrides = {};

	// prerendered files are written to `static${base}`, but their paths are relative to `base`,
	// whereas the keys of `overrides` must be relative to `static`
	const static_prefix = builder.config.paths.base ? `${builder.config.paths.base.slice(1)}/` : '';

	/** @type {import('./index.js').ImagesConfig | undefined} */
	const images = config.images;

	for (const [path, redirect] of builder.prerendered.redirects) {
		let src = escape_src(path);

		if (path.replace(/\/$/, '') === redirect.location.replace(/\/$/, '')) {
			// ignore the extreme edge case of a `/foo` -> `/foo/` redirect,
			// which would only arise if the response was generated by a
			// `handle` hook or outside the app altogether (since you
			// can't declaratively create both routes)
		} else {
			// redirect both `/foo` and `/foo/` to `redirect.location`
			src = src.replace(/\/?$/, '/?');
		}

		prerendered_redirects.push({
			src,
			headers: {
				Location: redirect.location
			},
			status: redirect.status
		});
	}

	for (const [path, page] of builder.prerendered.pages) {
		const slash = path.endsWith('/');
		const pathname = slash ? path.slice(0, -1) : path;
		const overrides_path = pathname.slice(1);

		if (path !== '/') {
			// Vercel interpolates variables like `$host` in destinations and headers.
			// Use the matched pathname instead so that the dollar sign stays literal.
			const capture = pathname.includes('$');
			const src = capture ? `(${escape_src(pathname)})` : escape_src(pathname);
			const dest = capture ? '$1' : pathname;

			prerendered_redirects.push(
				{ src: slash ? `${src}/` : src, dest: slash ? dest : `${dest}/` },
				{
					src: slash ? src : `${src}/`,
					status: 308,
					headers: { Location: slash ? `${dest}/` : dest }
				}
			);
		}

		overrides[static_prefix + page.file] = { path: overrides_path };
	}

	const routes = [
		// Strip any user-supplied __pathname query parameter; SvelteKit reserves
		// this for ISR handlers
		{
			src: '.*',
			continue: true,
			transforms: [
				{
					type: 'request.query',
					op: 'delete',
					target: { key: '__pathname' }
				}
			]
		},
		...prerendered_redirects,
		{
			src: `/${builder.getAppPath()}/immutable/.+`,
			headers: {
				'cache-control': 'public, immutable, max-age=31536000'
			}
		}
	];

	// https://vercel.com/docs/deployments/skew-protection
	if (process.env.VERCEL_SKEW_PROTECTION_ENABLED) {
		routes.push({
			src: '/.*',
			has: [
				{
					type: 'header',
					key: 'Sec-Fetch-Dest',
					value: 'document'
				}
			],
			// Append both cookies to the document response, including the more specific
			// empty cookie that lets version checks bypass skew protection.
			transforms: [
				{
					type: 'response.headers',
					op: 'append',
					target: { key: 'Set-Cookie' },
					args: [
						`__vdpl=${process.env.VERCEL_DEPLOYMENT_ID}; Path=${builder.config.paths.base}/; SameSite=Strict; Secure; HttpOnly`,
						`__vdpl=; Path=/${builder.getAppPath()}/version.json; SameSite=Strict; Secure; HttpOnly`
					]
				}
			],
			continue: true
		});
	}

	routes.push({
		handle: 'filesystem'
	});

	// Prevent incorrect caching: if a request to /_app/immutable/* doesn't match
	// a static file, return 404 instead of falling through to dynamic routes.
	// Otherwise, we could accidentally immutably cache dynamic content served
	// by the fallback function. `no-store` stops the earlier immutable header
	// from sticking to this 404, so a missing asset isn't cached for a year.
	routes.push({
		src: `/${builder.getAppPath()}/immutable/.+`,
		status: 404,
		headers: {
			'cache-control': 'no-store'
		},
		continue: false
	});

	return {
		version: 3,
		routes,
		overrides,
		images
	};
}

/**
 * @param {import('@sveltejs/kit').Builder} builder
 * @param {string} entry
 * @param {string} dir
 * @param {import('./index.js').ServerlessConfig} config
 */
async function create_function_bundle(builder, entry, dir, config) {
	fs.rmSync(dir, { force: true, recursive: true });

	let base = entry;
	while (base !== (base = path.dirname(base)));

	const traced = await nodeFileTrace([entry], {
		base,
		processCwd: process.cwd(),
		// a wildcard directly under `base` would glob the entire filesystem
		ignore: (file) => file.startsWith('**')
	});

	/** @type {Map<string, string[]>} */
	const resolution_failures = new Map();
	const is_optional_peer_dependency = create_optional_peer_dependency_checker();

	traced.warnings.forEach((error) => {
		// pending https://github.com/vercel/nft/issues/284
		if (error.message.startsWith('Failed to resolve dependency node:')) return;

		// parse errors are likely not js and can safely be ignored,
		// such as this html file in "main" meant for nw instead of node:
		// https://github.com/vercel/nft/issues/311
		if (error.message.startsWith('Failed to parse')) return;

		if (error.message.startsWith('Failed to resolve dependency')) {
			const match = /Cannot find module '(.+?)' loaded from (.+)/;
			const [, module, importer] = match.exec(error.message) ?? [, error.message, '(unknown)'];

			if (is_optional_peer_dependency(module, importer)) return;

			if (!resolution_failures.has(importer)) {
				resolution_failures.set(importer, []);
			}

			/** @type {string[]} */ (resolution_failures.get(importer)).push(module);
		} else {
			throw error;
		}
	});

	if (resolution_failures.size > 0) {
		const cwd = process.cwd();
		builder.log.warn(
			'Warning: The following modules failed to locate dependencies that may (or may not) be required for your app to work:'
		);

		for (const [importer, modules] of resolution_failures) {
			console.error(`  ${path.relative(cwd, importer)}`);
			for (const module of modules) {
				console.error(`    - \u001B[1m\u001B[36m${module}\u001B[39m\u001B[22m`);
			}
		}
	}

	const files = Array.from(traced.fileList);

	// find common ancestor directory
	/** @type {string[]} */
	let common_parts = files[0]?.split(path.sep) ?? [];

	for (let i = 1; i < files.length; i += 1) {
		const file = files[i];
		const parts = file.split(path.sep);

		for (let j = 0; j < common_parts.length; j += 1) {
			if (parts[j] !== common_parts[j]) {
				common_parts = common_parts.slice(0, j);
				break;
			}
		}
	}

	const ancestor = base + common_parts.join(path.sep);

	for (const file of traced.fileList) {
		const source = base + file;
		const dest = path.join(dir, path.relative(ancestor, source));

		const stats = fs.statSync(source);
		const is_dir = stats.isDirectory();

		const realpath = fs.realpathSync(source);

		try {
			fs.mkdirSync(path.dirname(dest), { recursive: true });
		} catch {
			// do nothing
		}

		if (source !== realpath) {
			const realdest = path.join(dir, path.relative(ancestor, realpath));
			try {
				fs.symlinkSync(path.relative(path.dirname(dest), realdest), dest, is_dir ? 'dir' : 'file');
			} catch (error) {
				// different traced paths can resolve to the same destination
				// (e.g. multiple pnpm symlink chains pointing at the same real file)
				if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
			}
		} else if (!is_dir) {
			fs.copyFileSync(source, dest);
		}
	}

	write(
		`${dir}/.vc-config.json`,
		JSON.stringify(
			{
				runtime: config.runtime,
				regions: config.regions,
				memory: config.memory,
				maxDuration: config.maxDuration,
				handler: path.relative(base + ancestor, entry),
				launcherType: 'Nodejs',
				experimentalResponseStreaming: !config.isr,
				framework: {
					slug: 'sveltekit',
					version: VERSION
				}
			},
			null,
			'\t'
		)
	);

	write(`${dir}/package.json`, JSON.stringify({ type: 'module' }));
}

/**
 * @param {import('@sveltejs/kit').Builder} builder
 * @param {any} vercel_config see https://vercel.com/docs/project-configuration/vercel-json
 */
function validate_vercel_json(builder, vercel_config) {
	const crons = /** @type {Array<unknown>} */ (
		Array.isArray(vercel_config?.crons) ? vercel_config.crons : []
	);

	/** For a route to be considered 'valid', it must be an API route with a GET handler */
	const valid_routes = builder.routes.filter((route) => route.api.methods.includes('GET'));

	/** @type {Array<string>} */
	const unmatched_paths = [];

	for (const cron of crons) {
		if (typeof cron !== 'object' || cron === null || !('path' in cron)) {
			continue;
		}

		const { path } = cron;
		if (typeof path !== 'string') {
			continue;
		}

		if (!valid_routes.some((route) => route.pattern.test(path))) {
			unmatched_paths.push(path);
		}
	}

	if (unmatched_paths.length) {
		builder.log.warn(
			'\nWarning: vercel.json defines cron tasks that use paths that do not correspond to an API route with a GET handler (ignore this if the request is handled in your `handle` hook):'
		);

		for (const path of unmatched_paths) {
			console.log(`    - ${path}`);
		}

		console.log('');
	}
}

/** @param {import('@sveltejs/kit').RouteDefinition} route */
function is_prerendered(route) {
	return (
		route.prerender === true ||
		(route.prerender === 'auto' && route.segments.every((segment) => !segment.dynamic))
	);
}

/** @param {import('@sveltejs/kit').Builder} builder */
function has_404_page(builder) {
	const page = `${builder.config.paths.base}/404`;
	return builder.prerendered.pages.has(page) || builder.prerendered.pages.has(`${page}/`);
}

/** @param {import('@sveltejs/kit').Builder} builder */
function validate_static_app(builder) {
	const { files, paths, router } = builder.config;

	// with hash-based routing, the whole app is a single static page
	const dynamic_routes =
		router.type === 'hash' ? [] : builder.routes.filter((route) => route.prerender !== true);

	if (dynamic_routes.length > 0) {
		const directory = path.relative('.', files.routes);
		const list = dynamic_routes.map((route) => `  - ${path.posix.join(directory, route.id)}`);

		throw new Error(
			`The \`static\` option of adapter-vercel requires all routes to be prerendered, but the following routes are not:\n${list.join('\n')}\nEither prerender them (https://svelte.dev/docs/kit/page-options#prerender) or remove the \`static\` option.`
		);
	}

	if (router.type === 'hash') return;

	if (!has_404_page(builder)) {
		builder.log.warn(
			'Your app has no page at `/404`, so Vercel will show its own page for missing URLs. See https://svelte.dev/docs/kit/adapter-static#404-pages'
		);
	} else if (paths.relative) {
		builder.log.warn(
			'Set `paths.relative` to `false`, otherwise your page at `/404` cannot load its assets at nested URLs. See https://svelte.dev/docs/kit/adapter-static#404-pages'
		);
	}
}

export default plugin;
