/** @import { ESTree } from 'vite' */
import fs from 'node:fs';
import path from 'node:path';
import MagicString from 'magic-string';
import { parseSync } from 'vite';
import { walk, resolve_entry } from '../../../utils/filesystem.js';
import { compact } from '../../../utils/array.js';
import { posixify } from '../../../utils/os.js';
import { write_if_changed, property_key } from '../utils.js';
import { is_page_route } from '../create_manifest_data/index.js';
const remove_relative_parent_traversals = (/** @type {string} */ path) =>
	path.replace(/\.\.\//g, '');

/**
 *  @typedef {{
 *   file_name: string;
 *   modified: boolean;
 *   code: string;
 *   exports: any[];
 *  } | null} Proxy
 *
 *  @typedef {{
 *   server: Proxy,
 *   universal: Proxy
 *  }} Proxies
 *
 *  @typedef {Map<import('types').PageNode, {route: import('types').RouteData, proxies: Proxies}>} RoutesMap
 */

/**
 * Recursively remove empty directories under `root`, leaving `root` itself.
 * @param {string} dir
 * @param {string} root
 */
function remove_empty_directories(dir, root = dir) {
	if (!fs.existsSync(dir)) return;

	for (const name of fs.readdirSync(dir)) {
		const child = path.join(dir, name);
		if (fs.statSync(child).isDirectory()) {
			remove_empty_directories(child, root);
		}
	}

	if (path.resolve(dir) === path.resolve(root)) return;

	if (fs.readdirSync(dir).length === 0) {
		fs.rmdirSync(dir);
	}
}

/**
 * Creates types for the whole manifest
 * @param {import('types').ValidatedConfig} config
 * @param {import('types').ManifestData} manifest_data
 * @param {string} root The project root directory
 */
export function write_all_types(config, manifest_data, root) {
	const types_dir = `${config.outDir}/types`;

	// empty out files that no longer need to exist
	const routes_dir = remove_relative_parent_traversals(
		posixify(path.relative(root, config.files.routes))
	);
	const expected_directories = new Set(
		manifest_data.routes.map((route) => path.posix.join(routes_dir, route.id).replace(/\/$/, ''))
	);

	if (fs.existsSync(types_dir)) {
		for (const file of walk(types_dir)) {
			const dir = path.posix.dirname(file);
			if (!expected_directories.has(dir)) {
				fs.rmSync(path.join(types_dir, file), { force: true, recursive: true });
			}
		}
		// Stale files are removed above; empty route directories are left behind.
		remove_empty_directories(types_dir);
	}

	// Read/write meta data on each invocation, not once per node process,
	// it could be invoked by another process in the meantime.
	const meta_data_file = `${types_dir}/route_meta_data.json`;
	const has_meta_data = fs.existsSync(meta_data_file);
	const meta_data = has_meta_data
		? /** @type {Record<string, string[]>} */ (JSON.parse(fs.readFileSync(meta_data_file, 'utf-8')))
		: {};
	const routes_map = create_routes_map(manifest_data);
	// For each directory, write $types.d.ts
	for (const route of manifest_data.routes) {
		if (!route.leaf && !route.layout && !route.endpoint) continue; // nothing to do

		const outdir = path.join(config.outDir, 'types', routes_dir, route.id);

		// check if the types are out of date
		/** @type {string[]} */
		const input_files = [];

		/** @type {import('types').PageNode | null} */
		let node = route.leaf;
		while (node) {
			if (node.universal) input_files.push(node.universal);
			if (node.server) input_files.push(node.server);
			node = node.parent ?? null;
		}

		/** @type {import('types').PageNode | null} */
		node = route.layout;
		while (node) {
			if (node.universal) input_files.push(node.universal);
			if (node.server) input_files.push(node.server);
			node = node.parent ?? null;
		}

		if (route.endpoint) {
			input_files.push(route.endpoint.file);
		}

		try {
			fs.mkdirSync(outdir, { recursive: true });
		} catch {}

		const output_files = compact(
			fs.readdirSync(outdir).map((name) => {
				const stats = fs.statSync(path.join(outdir, name));
				if (stats.isDirectory()) return;
				return {
					name,
					updated: stats.mtimeMs
				};
			})
		);

		const source_last_updated = Math.max(
			// ctimeMs includes move operations whereas mtimeMs does not
			...input_files.map((file) => fs.statSync(path.resolve(root, file)).ctimeMs)
		);
		const types_last_updated = Math.max(...output_files.map((file) => file.updated));

		const should_generate =
			// source files were generated more recently than the types
			source_last_updated > types_last_updated ||
			// no meta data file exists yet
			!has_meta_data ||
			// some file was deleted
			!meta_data[route.id]?.every((file) => input_files.includes(file));

		if (should_generate) {
			// track which old files end up being surplus to requirements
			const to_delete = new Set(output_files.map((file) => file.name));
			update_types(config, routes_map, route, root, to_delete);
			meta_data[route.id] = input_files;
		}
	}

	// Remove entries for routes that no longer exist so the file does not
	// accumulate stale keys after routes are deleted.
	const current_route_ids = new Set(manifest_data.routes.map((route) => route.id));
	for (const id of Object.keys(meta_data)) {
		if (!current_route_ids.has(id)) delete meta_data[id];
	}

	fs.writeFileSync(meta_data_file, JSON.stringify(meta_data, null, '\t'));
}

/**
 * Creates types related to the given file. This should only be called
 * if the file in question was edited, not if it was created/deleted/moved.
 * @param {import('types').ValidatedConfig} config
 * @param {import('types').ManifestData} manifest_data
 * @param {string} file
 * @param {string} root The project root directory
 */
export function write_types(config, manifest_data, file, root) {
	if (!path.basename(file).startsWith('+')) {
		// Not a route file
		return;
	}

	const id = '/' + posixify(path.relative(config.files.routes, path.dirname(file)));

	const route = manifest_data.routes.find((route) => route.id === id);
	if (!route) return;
	if (!route.leaf && !route.layout && !route.endpoint) return; // nothing to do

	update_types(config, create_routes_map(manifest_data), route, root);
}

/**
 * Collect all leafs into a leaf -> route map
 * @param {import('types').ManifestData} manifest_data
 */
function create_routes_map(manifest_data) {
	/** @type {RoutesMap} */
	const map = new Map();
	for (const route of manifest_data.routes) {
		if (route.leaf) {
			map.set(route.leaf, { route, proxies: { server: null, universal: null } });
		}
	}
	return map;
}

/**
 * Update types for a specific route
 * @param {import('types').ValidatedConfig} config
 * @param {RoutesMap} routes
 * @param {import('types').RouteData} route
 * @param {string} root The project root directory
 * @param {Set<string>} [to_delete]
 */
function update_types(config, routes, route, root, to_delete = new Set()) {
	const routes_dir = remove_relative_parent_traversals(
		posixify(path.relative(root, config.files.routes))
	);
	const outdir = path.join(config.outDir, 'types', routes_dir, route.id);

	// now generate new types
	const imports = [
		"import type * as Kit from '@sveltejs/kit';",
		"import { MatcherParam } from '@sveltejs/kit/params';"
	];

	/** @type {string[]} */
	const declarations = [];

	/** @type {string[]} */
	const exports = [];

	// add 'Expand' helper
	// Makes sure a type is "repackaged" and therefore more readable
	declarations.push('type Expand<T> = T extends infer O ? { [K in keyof O]: O[K] } : never;');

	declarations.push(
		'type RouteParams = ' + generate_params_type(route.params, outdir, config) + ';'
	);

	if (route.params.length > 0) {
		exports.push(
			'export type EntryGenerator = () => Promise<Array<RouteParams>> | Array<RouteParams>;'
		);
	}

	declarations.push(`type RouteId = '${route.id}';`);

	// These could also be placed in our public types, but it would bloat them unnecessarily and we may want to change these in the future
	if (route.layout || route.leaf) {
		declarations.push(
			// If T extends the empty object, void is also allowed as a return type
			'type MaybeWithVoid<T> = {} extends T ? T | void : T;',

			// Returns the key of the object whose values are required.
			'export type RequiredKeys<T> = { [K in keyof T]-?: {} extends { [P in K]: T[K] } ? never : K; }[keyof T];',

			// a promise matches Record<string, any>, so without this async load output goes unchecked
			'type NotThenable = { then?: string | number | boolean | bigint | symbol | null | undefined | { bind?: never; [key: string]: any } };',

			// Helper type to get the correct output type for load functions. It should be passed the parent type to check what types from App.PageData are still required.
			// If none, void is also allowed as a return type.
			'type OutputDataShape<T> = MaybeWithVoid<Omit<App.PageData, RequiredKeys<T>> & Partial<Pick<App.PageData, keyof T & keyof App.PageData>> & Record<string, any> & NotThenable>',

			// null & {} == null, we need to prevent that in some situations
			'type EnsureDefined<T> = T extends null | undefined ? {} : T;',

			// Takes a union type and returns a union type where each type also has all properties
			// of all possible types (typed as undefined), making accessing them more ergonomic
			'type OptionalUnion<U extends Record<string, any>, A extends keyof U = U extends U ? keyof U : never> = U extends unknown ? { [P in Exclude<A, keyof U>]?: never } & U : never;',

			// Re-export `Snapshot` from @sveltejs/kit — in future we could use this to infer <T> from the return type of `snapshot.capture`
			'/** @deprecated Use the `snapshot` helper from `$app/navigation` instead. */',
			'export type Snapshot<T = any> = Kit.Snapshot<T>;',

			'export type ErrorProps = { error: App.Error };'
		);
	}

	if (route.leaf) {
		let route_info = routes.get(route.leaf);
		if (!route_info) {
			// This should be defined, but belts and braces
			route_info = { route, proxies: { server: null, universal: null } };
			routes.set(route.leaf, route_info);
		}

		const {
			declarations: d,
			exports: e,
			proxies
		} = process_node(route.leaf, outdir, true, route_info.proxies, root);

		exports.push(...e);
		declarations.push(...d);

		if (proxies.server) {
			route_info.proxies.server = proxies.server;
			if (proxies.server?.modified) to_delete.delete(proxies.server.file_name);
		}
		if (proxies.universal) {
			route_info.proxies.universal = proxies.universal;
			if (proxies.universal?.modified) to_delete.delete(proxies.universal.file_name);
		}

		if (route.leaf.server) {
			exports.push(
				'export type Action<OutputData extends Record<string, any> | void = Record<string, any> | void> = Kit.Action<RouteParams, OutputData, RouteId>',
				'export type Actions<OutputData extends Record<string, any> | void = Record<string, any> | void> = Kit.Actions<RouteParams, OutputData, RouteId>',
				'export type PageProps = { params: RouteParams; data: PageData; form: ActionData }'
			);
		} else {
			exports.push('export type PageProps = { params: RouteParams; data: PageData }');
		}
	}

	if (route.layout) {
		let all_pages_have_load = true;
		/** @type {import('types').RouteParam[]} */
		const layout_params = [];
		// a layout can live in a directory that has no `+page` of its own, in which case its own id
		// is never the matched route — a request to a colocated `+server` doesn't execute layouts
		const ids = is_page_route(route) ? ['RouteId'] : [];

		route.layout.child_pages?.forEach((page) => {
			const leaf = routes.get(page);
			if (leaf) {
				if (leaf.route.page) ids.push(`"${leaf.route.id}"`);

				for (const param of leaf.route.params) {
					// skip if already added
					if (layout_params.some((p) => p.name === param.name)) continue;
					layout_params.push({ ...param, optional: true });
				}

				ensureProxies(page, leaf.proxies, root);

				if (
					// Be defensive - if a proxy doesn't exist (because it couldn't be created), assume a load function exists.
					// If we didn't and it's a false negative, the user could wrongfully get a type error on layouts.
					(leaf.proxies.server && !leaf.proxies.server.exports.includes('load')) ||
					(leaf.proxies.universal && !leaf.proxies.universal.exports.includes('load'))
				) {
					all_pages_have_load = false;
				}
			}
			if (!page.server && !page.universal) {
				all_pages_have_load = false;
			}
		});

		if (route.id === '/') {
			// root layout is used for fallback error page, where ID can be null
			ids.push('null');
		}

		declarations.push(`type LayoutRouteId = ${ids.join(' | ') || 'never'}`);

		declarations.push(
			'type LayoutParams = RouteParams & ' + generate_params_type(layout_params, outdir, config)
		);

		const {
			exports: e,
			declarations: d,
			proxies
		} = process_node(
			route.layout,
			outdir,
			false,
			{ server: null, universal: null },
			root,
			all_pages_have_load
		);

		exports.push(...e);
		declarations.push(...d);

		if (proxies.server?.modified) to_delete.delete(proxies.server.file_name);
		if (proxies.universal?.modified) to_delete.delete(proxies.universal.file_name);

		exports.push(
			'export type LayoutProps = { params: LayoutParams; data: LayoutData; children: import("svelte").Snippet }'
		);
	}

	if (route.endpoint) {
		exports.push('export type RequestHandler = Kit.RequestHandler<RouteParams, RouteId>;');
	}

	if (route.leaf?.server || route.layout?.server || route.endpoint) {
		exports.push('export type RequestEvent = Kit.RequestEvent<RouteParams, RouteId>;');
	}

	const output = [imports.join('\n'), declarations.join('\n'), exports.join('\n')]
		.filter(Boolean)
		.join('\n\n');

	write_if_changed(`${outdir}/$types.d.ts`, output);
	to_delete.delete('$types.d.ts');

	for (const file of to_delete) {
		fs.unlinkSync(path.join(outdir, file));
	}
}

/**
 * @param {import('types').PageNode} node
 * @param {string} outdir
 * @param {boolean} is_page
 * @param {Proxies} proxies
 * @param {string} root The project root directory
 * @param {boolean} [all_pages_have_load]
 */
function process_node(node, outdir, is_page, proxies, root, all_pages_have_load = true) {
	const params = `${is_page ? 'Route' : 'Layout'}Params`;
	const prefix = is_page ? 'Page' : 'Layout';

	const route_id = is_page ? 'RouteId' : 'LayoutRouteId';

	/** @type {string[]} */
	const declarations = [];
	/** @type {string[]} */
	const exports = [];

	/** @type {string} */
	let server_data;
	/** @type {string} */
	let data;

	ensureProxies(node, proxies, root);

	if (node.server) {
		const basename = path.basename(node.server);
		const proxy = proxies.server;
		if (proxy?.modified) {
			write_if_changed(`${outdir}/proxy${basename}`, proxy.code);
		}

		server_data = get_data_type(node.server, 'null', proxy, true);

		const parent_type = `${prefix}ServerParentData`;

		declarations.push(`type ${parent_type} = ${get_parent_type(node, 'LayoutServerData')};`);

		// +page.js load present -> server can return all-optional data
		const output_data_shape =
			node.universal || (!is_page && all_pages_have_load)
				? 'Partial<App.PageData> & Record<string, any> & NotThenable | void'
				: `OutputDataShape<${parent_type}>`;
		exports.push(
			`export type ${prefix}ServerLoad<OutputData extends ${output_data_shape} = ${output_data_shape}> = Kit.ServerLoad<${params}, ${parent_type}, OutputData, ${route_id}>;`
		);

		exports.push(`export type ${prefix}ServerLoadEvent = Parameters<${prefix}ServerLoad>[0];`);

		if (is_page) {
			let type = 'unknown';
			if (proxy && proxy.exports.includes('actions')) {
				// If the file wasn't tweaked, we can use the return type of the original file.
				// The advantage is that type updates are reflected without saving.
				const from = proxy.modified
					? `./proxy${replace_ext_with_js(basename)}`
					: path_to_original(outdir, node.server, root);

				exports.push(
					'type ExcludeActionFailure<T> = T extends Kit.ActionFailure<any> ? never : T extends void ? never : T;',
					'type ActionsSuccess<T extends Record<string, (...args: any) => any>> = { [Key in keyof T]: ExcludeActionFailure<Awaited<ReturnType<T[Key]>>>; }[keyof T];',
					'type ExtractActionFailure<T> = T extends Kit.ActionFailure<infer X>	? X extends void ? never : X : never;',
					'type ActionsFailure<T extends Record<string, (...args: any) => any>> = { [Key in keyof T]: Exclude<ExtractActionFailure<Awaited<ReturnType<T[Key]>>>, void>; }[keyof T];',
					`type ActionsExport = typeof import('${from}').actions`,
					"export type SubmitFunction = import('$app/forms').SubmitFunction<Expand<ActionsSuccess<ActionsExport>>, Expand<ActionsFailure<ActionsExport>>>"
				);

				type = 'Expand<Kit.AwaitedActions<ActionsExport>> | null';
			}
			exports.push(`export type ActionData = ${type};`);
		}
	} else {
		server_data = 'null';
	}
	exports.push(`export type ${prefix}ServerData = ${server_data};`);

	const parent_type = `${prefix}ParentData`;
	declarations.push(`type ${parent_type} = ${get_parent_type(node, 'LayoutData')};`);

	if (node.universal) {
		const proxy = proxies.universal;
		if (proxy?.modified) {
			write_if_changed(`${outdir}/proxy${path.basename(node.universal)}`, proxy.code);
		}

		const type = get_data_type(
			node.universal,
			`${parent_type} & EnsureDefined<${prefix}ServerData>`,
			proxy
		);

		data = `Expand<Omit<${parent_type}, keyof ${type}> & OptionalUnion<EnsureDefined<${type}>>>`;

		const output_data_shape =
			!is_page && all_pages_have_load
				? 'Partial<App.PageData> & Record<string, any> & NotThenable | void'
				: `OutputDataShape<${parent_type}>`;
		exports.push(
			`export type ${prefix}Load<OutputData extends ${output_data_shape} = ${output_data_shape}> = Kit.Load<${params}, ${prefix}ServerData, ${parent_type}, OutputData, ${route_id}>;`
		);

		exports.push(`export type ${prefix}LoadEvent = Parameters<${prefix}Load>[0];`);
	} else if (server_data === 'null') {
		data = `Expand<${parent_type}>`;
	} else {
		data = `Expand<Omit<${parent_type}, keyof ${prefix}ServerData> & EnsureDefined<${prefix}ServerData>>`;
	}

	exports.push(`export type ${prefix}Data = ${data};`);

	return { declarations, exports, proxies };

	/**
	 * @param {string} file_path
	 * @param {string} fallback
	 * @param {Proxy} proxy
	 * @param {boolean} expand
	 */
	function get_data_type(file_path, fallback, proxy, expand = false) {
		if (proxy) {
			if (proxy.exports.includes('load')) {
				// If the file wasn't tweaked, we can use the return type of the original file.
				// The advantage is that type updates are reflected without saving.
				const from = proxy.modified
					? `./proxy${replace_ext_with_js(path.basename(file_path))}`
					: path_to_original(outdir, file_path, root);
				const type = `Kit.LoadProperties<Awaited<ReturnType<typeof import('${from}').load>>>`;
				return expand ? `Expand<OptionalUnion<EnsureDefined<${type}>>>` : type;
			} else {
				return fallback;
			}
		} else {
			return 'unknown';
		}
	}
}

/**
 * This function populates the proxies object, if necessary and not already done.
 * Proxies are used to tweak the code of a file before it's typechecked.
 * They are needed in two places - when generating the types for a page or layout.
 * To not do the same work twice, we generate the proxies once and pass them around.
 *
 * @param {import('types').PageNode} node
 * @param {Proxies} proxies
 * @param {string} root The project root directory
 */
function ensureProxies(node, proxies, root) {
	if (node.server && !proxies.server) {
		proxies.server = createProxy(node.server, true, root);
	}

	if (node.universal && !proxies.universal) {
		proxies.universal = createProxy(node.universal, false, root);
	}
}

/**
 * @param {string} file_path
 * @param {boolean} is_server
 * @param {string} root The project root directory
 * @returns {Proxy}
 */
function createProxy(file_path, is_server, root) {
	const proxy = tweak_types(fs.readFileSync(path.resolve(root, file_path), 'utf8'), is_server);
	if (proxy) {
		return {
			...proxy,
			file_name: `proxy${path.basename(file_path)}`
		};
	} else {
		return null;
	}
}

/**
 * Get the parent type string by recursively looking up the parent layout and accumulate them to one type.
 * @param {import('types').PageNode} node
 * @param {string} type
 */
function get_parent_type(node, type) {
	const parent_imports = [];

	let parent = node.parent;

	while (parent) {
		const d = node.depth - parent.depth;
		// unshift because we need it the other way round for the import string
		parent_imports.unshift(
			`${d === 0 ? '' : `import('${'../'.repeat(d)}${'$types.js'}').`}${type}`
		);
		parent = parent.parent;
	}

	let parent_str = `EnsureDefined<${parent_imports[0] || '{}'}>`;
	for (let i = 1; i < parent_imports.length; i++) {
		// Omit is necessary because a parent could have a property with the same key which would
		// cause a type conflict. At runtime the child overwrites the parent property in this case,
		// so reflect that in the type definition.
		// EnsureDefined is necessary because {something: string} & null becomes null.
		// Output types of server loads can be null but when passed in through the `parent` parameter they are the empty object instead.
		parent_str = `Omit<${parent_str}, keyof ${parent_imports[i]}> & EnsureDefined<${parent_imports[i]}>`;
	}
	return parent_str;
}

/**
 * @param {string} outdir
 * @param {string} file_path
 * @param {string} root The project root directory
 */
function path_to_original(outdir, file_path, root) {
	return posixify(path.relative(outdir, path.join(root, replace_ext_with_js(file_path))));
}

/**
 * @param {string} file_path
 */
function replace_ext_with_js(file_path) {
	// Another extension than `.js` (or nothing, but that fails with node16 moduleResolution)
	// will result in TS failing to lookup the file
	const ext = path.extname(file_path);
	return file_path.slice(0, -ext.length) + '.js';
}

/**
 * @param {import('types').RouteParam[]} params
 * @param {string} outdir
 * @param {import('types').ValidatedConfig} config
 */
function generate_params_type(params, outdir, config) {
	const path_to_params = () => {
		const params_file =
			resolve_entry(config.files.params, config.moduleExtensions) ??
			config.files.params.replace(/\.(js|ts)$/, '') + '.js';

		return posixify(path.relative(outdir, params_file));
	};

	const params_import = path_to_params();

	return `{ ${params
		.map(
			(param) =>
				`${property_key(param.name)}${param.optional ? '?' : ''}: ${
					param.matcher
						? `MatcherParam<(typeof import('${params_import}').params)[${JSON.stringify(param.matcher)}]>`
						: 'string'
				}${param.optional ? ' | undefined' : ''}`
		)
		.join('; ')} }`;
}

/**
 * @param {ESTree.Node | null | undefined} node
 * @returns {node is ESTree.Function | ESTree.ArrowFunctionExpression}
 */
function is_function(node) {
	return (
		node?.type === 'FunctionDeclaration' ||
		node?.type === 'FunctionExpression' ||
		node?.type === 'ArrowFunctionExpression'
	);
}

/**
 * Returns the binding of a function's first parameter, without its default value
 * @param {ESTree.Function | ESTree.ArrowFunctionExpression} fn
 * @returns {ESTree.BindingPattern}
 */
function get_first_binding(fn) {
	const param = fn.params[0];
	if (param.type === 'AssignmentPattern') return param.left;
	if (param.type === 'RestElement') return param.argument;
	return /** @type {ESTree.BindingPattern} */ (param);
}

/**
 * @param {ESTree.Function | ESTree.ArrowFunctionExpression} fn
 */
function get_first_param_name(fn) {
	const binding = get_first_binding(fn);
	return binding.type === 'Identifier' ? binding.name : 'event';
}

/**
 * Returns the names that a pattern declares
 * @param {ESTree.Node | null} pattern
 * @returns {string[]}
 */
function get_declared_names(pattern) {
	switch (pattern?.type) {
		case 'Identifier':
			return [pattern.name];
		case 'AssignmentPattern':
			return get_declared_names(pattern.left);
		case 'RestElement':
			return get_declared_names(pattern.argument);
		case 'Property':
			return get_declared_names(pattern.value);
		case 'ArrayPattern':
			return pattern.elements.flatMap(get_declared_names);
		case 'ObjectPattern':
			return pattern.properties.flatMap(get_declared_names);
		default:
			return [];
	}
}

/**
 * Finds the `@type {...}` tags in a JSDoc comment
 * @param {string} content
 * @param {{ start: number, end: number }} comment
 */
function find_type_tags(content, comment) {
	/** @type {Array<{ start: number, type_start: number, type_end: number }>} */
	const tags = [];

	for (const match of content.slice(comment.start, comment.end).matchAll(/@type\s*\{/g)) {
		const start = comment.start + match.index;
		const type_start = start + match[0].length;

		let type_end = type_start;
		for (let depth = 1; type_end < comment.end; type_end += 1) {
			if (content[type_end] === '{') depth += 1;
			if (content[type_end] === '}' && --depth === 0) {
				tags.push({ start, type_start, type_end });
				break;
			}
		}
	}

	return tags;
}

/**
 * Moves the types of `load` and `actions` to their parameters, so that
 * their return types are inferred when the file is typechecked
 * @param {string} content
 * @param {boolean} is_server
 * @returns {Omit<NonNullable<Proxy>, 'file_name'> | null} `null` if the file has syntax errors
 */
export function tweak_types(content, is_server) {
	const names = new Set(is_server ? ['load', 'actions'] : ['load']);

	const { program, comments, errors } = parseSync('filename.ts', content, { sourceType: 'module' });
	if (errors.length > 0) return null;

	const code = new MagicString(content);
	let modified = false;

	/** @type {Set<string>} */
	const exports = new Set();

	for (const node of program.body) {
		if (node.type !== 'ExportNamedDeclaration') continue;

		const exported = node.specifiers.map(({ exported }) =>
			exported.type === 'Literal' ? exported.value : exported.name
		);

		if (node.declaration?.type === 'VariableDeclaration') {
			exported.push(...node.declaration.declarations.flatMap(({ id }) => get_declared_names(id)));
		} else if (node.declaration?.type === 'FunctionDeclaration') {
			exported.push(...get_declared_names(node.declaration.id));
		}

		for (const name of exported) {
			if (names.has(name)) exports.add(name);
		}
	}

	/**
	 * Replaces the `@type` tags in the JSDoc comments right before `node`
	 * @param {ESTree.Node} node
	 * @param {ESTree.Node} value
	 */
	function replace_jsdoc_type_tags(node, value) {
		let replaced = false;
		let end = node.start;

		for (const comment of comments.toReversed()) {
			if (comment.end > end) continue;
			if (content.slice(comment.end, end).trim()) break;
			end = comment.start;

			if (!content.startsWith('/**', comment.start)) continue;

			for (const { start, type_start, type_end } of find_type_tags(content, comment)) {
				if (is_function(value) && value.params.length > 0) {
					code.overwrite(start, start + '@type'.length, '@param');
					code.appendLeft(type_start, 'Parameters<');
					code.appendLeft(type_end, '>[0]');
					code.appendLeft(type_end + 1, ` ${get_first_param_name(value)}`);
				} else {
					code.remove(start, content[type_end + 1] === ' ' ? type_end + 2 : type_end + 1);
				}
				replaced = modified = true;
			}
		}

		return replaced;
	}

	/**
	 * @param {ESTree.TSTypeAnnotation} annotation
	 * @returns {string} the removed type
	 */
	function strip_type_annotation({ start, end, typeAnnotation }) {
		code.remove(start, end);
		modified = true;
		return content.slice(typeAnnotation.start, typeAnnotation.end);
	}

	/**
	 * Types the first parameter of an untyped function
	 * @param {ESTree.Node} fn
	 * @param {string} type
	 * @returns {boolean} `false` if there was nothing to annotate
	 */
	function annotate_first_param(fn, type) {
		if (!is_function(fn) || fn.params.length === 0) return false;

		const binding = get_first_binding(fn);
		if (binding.typeAnnotation) return false;

		const { start } = fn.params[0];
		const add_parens = !content.slice(fn.start, start).includes('(');

		if (add_parens) code.prependRight(start, '(');
		code.appendLeft(binding.end, `: ${type}` + (add_parens ? ')' : ''));
		return true;
	}

	for (const node of program.body) {
		const statement = node.type === 'ExportNamedDeclaration' ? node.declaration : node;

		if (statement?.type === 'FunctionDeclaration' && statement.id?.name === 'load') {
			replace_jsdoc_type_tags(node, statement);
		}

		if (statement?.type !== 'VariableDeclaration') continue;

		for (const declaration of statement.declarations) {
			const { id, init } = declaration;
			if (id.type !== 'Identifier' || !names.has(id.name) || !init) continue;

			let replaced = replace_jsdoc_type_tags(declaration, init);
			if (declaration === statement.declarations[0]) {
				replaced = replace_jsdoc_type_tags(node, init) || replaced;
			}

			const type = id.typeAnnotation && strip_type_annotation(id.typeAnnotation);

			if (id.name === 'load') {
				if (type && !annotate_first_param(init, `Parameters<${type}>[0]`)) {
					// prevent "type X is imported but not used" (isn't silenced by @ts-nocheck) when svelte-check runs
					code.append(`;null as any as ${type};`);
				}
				continue;
			}

			if (type) code.append(`;null as any as ${type};`);
			if (init.type !== 'ObjectExpression') continue;

			// move the type of `actions` to each individual action
			for (const action of init.properties) {
				if (action.type !== 'Property' || action.method || action.key.type !== 'Identifier')
					continue;

				const { value } = action;

				if (type) {
					annotate_first_param(value, "import('./$types').RequestEvent");
				} else if (
					replaced &&
					!replace_jsdoc_type_tags(action, value) &&
					is_function(value) &&
					value.params.length > 0
				) {
					code.prependRight(
						value.start,
						`/** @param {import('./$types').RequestEvent} ${get_first_param_name(value)} */ `
					);
				}
			}
		}
	}

	if (modified) {
		// Ignore all type errors so they don't show up twice when svelte-check runs
		// Account for possible @ts-check which would overwrite @ts-nocheck
		if (content.startsWith('// @ts-check')) {
			code.prependLeft('// @ts-check'.length, '\n// @ts-nocheck\n');
		} else {
			code.prepend('// @ts-nocheck\n');
		}
	}

	return { modified, code: code.toString(), exports: [...exports] };
}
