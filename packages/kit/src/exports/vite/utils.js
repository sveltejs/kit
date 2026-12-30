/** @import { UserConfig } from 'vite' */
/** @import { EnforcedConfig } from './types.js' */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { posixify } from '../../utils/os.js';
import { negotiate } from '../../utils/http.js';
import { escape_html } from '../../utils/escape.js';
import { escape_for_regexp } from '../../utils/regex.js';
import * as e from '../../messages/build-errors.js';
import * as w from '../../messages/build-warnings.js';
import { app_server, app_env_private } from './module_ids.js';
import { bullet_list } from '../../utils/format.js';
import { lookup } from '../../utils/mime.js';

/**
 * A file as dev and preview serve it, validated by its size and modification time.
 * Returns `undefined` if there is no such file
 * @param {string} file
 * @returns {import('../node/send_file.js').FileResponse | undefined}
 */
export function file_response(file) {
	// `statSync` would throw for a path the file system can't represent, such as a very long one
	const stats = fs.existsSync(file) ? fs.statSync(file) : undefined;
	if (!stats?.isFile()) return;

	let type = lookup(file);
	if (type === 'text/html') type += ';charset=utf-8';

	return { file, size: stats.size, etag: `W/"${stats.size}-${stats.mtime.getTime()}"`, type };
}

/**
 * Transforms alias to a valid vite.resolve.alias array.
 *
 * Related to tsconfig path alias creation.
 *
 * @param {import('types').ValidatedConfig} config
 * @param {string} root
 */
export function get_config_aliases(config, root) {
	/** @type {import('vite').Alias[]} */
	const alias = [];

	for (let [key, value] of Object.entries(config.alias)) {
		value = posixify(value);
		if (value.endsWith('/*')) {
			value = value.slice(0, -2);
		}
		if (key.endsWith('/*')) {
			// Doing just `{ find: key.slice(0, -2) ,..}` would mean `import .. from "key"` would also be matched, which we don't want
			alias.push({
				find: new RegExp(`^${escape_for_regexp(key.slice(0, -2))}\\/(.+)$`),
				replacement: `${posixify(path.resolve(root, value))}/$1`
			});
		} else if (key + '/*' in config.alias) {
			// key and key/* both exist -> the replacement for key needs to happen _only_ on import .. from "key"
			alias.push({
				find: new RegExp(`^${escape_for_regexp(key)}$`),
				replacement: posixify(path.resolve(root, value))
			});
		} else {
			alias.push({ find: key, replacement: posixify(path.resolve(root, value)) });
		}
	}

	return alias;
}

/**
 * Silently respond with 404 for Chrome DevTools workspaces request.
 * Chrome always requests this at the root, regardless of base path.
 * Users who want workspaces can install `vite-plugin-devtools-json`,
 * which takes precedence as Vite plugin middleware runs first.
 * @param {string} pathname
 * @param {import('http').ServerResponse} res
 * @returns {boolean} `true` if the request was handled
 */
export function is_chrome_devtools_request(pathname, res) {
	if (pathname === '/.well-known/appspecific/com.chrome.devtools.json') {
		res.writeHead(404);
		res.end('not found');
		return true;
	}
	return false;
}

/**
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 * @param {string} base
 */
export function not_found(req, res, base) {
	const type = negotiate(req.headers.accept ?? '*', ['text/plain', 'text/html']);

	// special case — handle `/` request automatically
	if (req.url === '/' && type === 'text/html') {
		res.statusCode = 307;
		res.setHeader('location', base);
		res.end();
		return;
	}

	res.statusCode = 404;

	const prefixed = base + req.url;

	if (type === 'text/html') {
		res.setHeader('Content-Type', 'text/html');
		res.end(
			`The server is configured with a public base URL of ${escape_html(
				base
			)} - did you mean to visit <a href="${escape_html(prefixed, true)}">${escape_html(
				prefixed
			)}</a> instead?`
		);
	} else {
		res.end(
			`The server is configured with a public base URL of ${escape_html(
				base
			)} - did you mean to visit ${escape_html(prefixed)} instead?`
		);
	}
}

export const query_pattern = /\?.*$/s;

/**
 * Removes cwd path from the start of the id and replaces any `#`-prefixed
 * import alias target paths with their alias names.
 * @param {string} id
 * @param {Array<{ alias: string, path: string }>} aliases — sorted by path length descending
 * @param {string} cwd
 */
export function normalize_id(id, aliases, cwd) {
	id = id.replace(query_pattern, '');

	// check before the cwd is removed — in a user's app these modules live
	// inside `node_modules`, i.e. within the cwd
	if (id === app_server) {
		return '$app/server';
	}

	if (id === app_env_private) {
		return '$app/env/private';
	}

	for (const { alias, path } of aliases) {
		if (id === path || id.startsWith(path + '/')) {
			id = id.replace(path, alias);
			break;
		}
	}

	if (id.startsWith(cwd + '/')) {
		id = path.relative(cwd, id);
	}

	return posixify(id);
}

export const remote_module_pattern = /[/.]remote\.[^/]+$/;

/**
 * A cache of which directories can export remote modules
 * @type {Map<string, boolean>}
 */
const remote_module_cache = new Map();

/**
 * Whether `id` is a remote module. Files in node_modules only count if the
 * package they belong to has a peer dependency on `@sveltejs/kit`
 * @param {string} id
 * @returns {boolean}
 */
export function is_remote_module(id) {
	id = posixify(id);
	if (!remote_module_pattern.test(id)) return false;
	if (!id.includes('node_modules')) return true;

	return can_export_remote_module(path.dirname(id));
}

/**
 * @param {string} directory
 * @returns {boolean}
 */
function can_export_remote_module(directory) {
	let cached = remote_module_cache.get(directory);
	if (cached !== undefined) return cached;

	let pkg;

	try {
		pkg = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
	} catch {}

	if (pkg?.peerDependencies?.['@sveltejs/kit']) {
		cached = true;
	} else {
		const parent = path.dirname(directory);

		cached =
			path.basename(directory) === 'node_modules' || parent === directory
				? false // base case
				: can_export_remote_module(parent); // recurse
	}

	remote_module_cache.set(directory, cached);
	return cached;
}

export const server_only_module_pattern = /[/.]server\.[^/]+$/;
export const server_only_directory_pattern = /\/server\//;

/**
 * Whether a module inside the project is server-only because of its filename (e.g. `foo.server.js`)
 * or because it is inside a `server` directory. Only the part of the path inside the project root
 * is considered, so that a project located in a `server` directory isn't treated as server-only.
 * Modules outside the root or in `node_modules` are never considered server-only by path.
 * @param {string} id posixified absolute path of the module
 * @param {{ root: string; node_modules: string; routes: string; assets: string }} dirs posixified absolute paths
 * @returns {boolean}
 */
export function is_server_only_path(id, dirs) {
	// vite can resolve modules to `C:/app` while the root is `c:/app`
	id = uppercase_drive(id);
	const root = uppercase_drive(dirs.root);
	const node_modules = uppercase_drive(dirs.node_modules);
	const routes = uppercase_drive(dirs.routes);
	const assets = uppercase_drive(dirs.assets);

	if (!id.startsWith(root + '/') || id.startsWith(node_modules + '/')) return false;

	const relative = id.slice(root.length);

	return (
		server_only_module_pattern.test(relative) ||
		(server_only_directory_pattern.test(relative) &&
			!id.startsWith(routes + '/') &&
			!id.startsWith(assets + '/'))
	);
}

/** @param {string} file */
function uppercase_drive(file) {
	return file.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
}

/**
 * For `error_for_missing_config('remote functions', 'experimental.remoteFunctions', 'true')`,
 * returns:
 *
 * ```
 * To enable remote functions, add the following to the SvelteKit plugin in your `vite.config.js`:
 *
 *\`\`\`js
 *	experimental: {
 *		remoteFunctions: true
 *	}
 *\`\`\`
 *```
 * @param {string} feature_name
 * @param {string} path
 * @param {string} value
 * @returns {never}
 */
export function error_for_missing_config(feature_name, path, value) {
	e.config_feature_disabled(
		{ feature: feature_name, config: config_snippet(path, value) },
		{ stackless: true }
	);
}

/**
 * Formats the config needed to set the option at `path` to `value`, nesting objects as needed
 * @param {string} path a keypath such as `experimental.remoteFunctions`
 * @param {string} value
 */
export function config_snippet(path, value) {
	const hole = '__HOLE__';

	return path.split('.').reduce((acc, part, i, parts) => {
		const indent = '  '.repeat(i);
		const rhs = i === parts.length - 1 ? value : `{\n${hole}\n${indent}}`;

		return acc.replace(hole, `${indent}${part}: ${rhs}`);
	}, hole);
}

/** @type {EnforcedConfig} */
export const enforced_config = {
	appType: true,
	base: true,
	build: {
		cssCodeSplit: true,
		emptyOutDir: true,
		lib: {
			entry: true,
			name: true,
			formats: true
		},
		manifest: true,
		outDir: true,
		rolldownOptions: {
			input: true,
			output: {
				format: true,
				entryFileNames: true,
				chunkFileNames: true,
				assetFileNames: true
			},
			preserveEntrySignatures: true
		},
		ssr: true
	},
	environments: {
		client: { build: { cssCodeSplit: true } },
		ssr: { build: { cssCodeSplit: true } }
	},
	publicDir: true,
	resolve: {
		alias: {
			$app: true,
			$env: true,
			'<sveltekit:generated>': true
		}
	}
};

/**
 * @param {UserConfig} config
 * @param {UserConfig} resolved_config
 */
export function warn_overridden_config(config, resolved_config) {
	const overridden = find_overridden_config(config, resolved_config, enforced_config, '', []);

	if (overridden.length > 0) {
		w.vite_config_overridden({ options: bullet_list(overridden) });
	}
}

/**
 * @param {Record<string, any>} config
 * @param {Record<string, any>} resolved_config
 * @param {EnforcedConfig} enforced_config
 * @param {string} path
 * @param {string[]} out used locally to compute the return value
 */
export function find_overridden_config(config, resolved_config, enforced_config, path, out) {
	if (config == null || resolved_config == null) {
		return out;
	}

	for (const key in enforced_config) {
		if (typeof config === 'object' && key in config && key in resolved_config) {
			const enforced = enforced_config[key];
			const resolved = resolved_config[key];

			if (enforced === true) {
				if (comparable(config[key]) !== comparable(resolved)) {
					out.push(path + key);
				}
			} else {
				find_overridden_config(config[key], resolved, enforced, path + key + '.', out);
			}
		}
	}
	return out;
}

/**
 * Normalizes a config value for comparison, since Windows paths may use backslashes
 * and differ in casing (e.g. the drive letter) depending on where they came from.
 * @param {any} value
 */
export function comparable(value) {
	if (typeof value !== 'string') return value;
	const normalized = posixify(value);
	return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/**
 * Whether SvelteKit adds the Vite DevTools dock, which Vite only adds to HTML it serves itself
 * @see https://devtools.vite.dev/guide/#projects-without-an-html-entry
 * @param {import('vite').ResolvedConfig} config
 * @returns {boolean}
 */
export function adds_vite_devtools_dock(config) {
	return (
		config.command === 'serve' &&
		config.plugins.some((plugin) => plugin.name === 'vite:devtools:injection')
	);
}

/**
 * Whether a plugin uses the `transformIndexHtml` hook, which SvelteKit apps don't support
 * @param {import('vite').Plugin} plugin
 * @param {boolean} [adds_dock] whether SvelteKit adds the Vite DevTools dock itself
 * @returns {boolean}
 */
export function uses_unsupported_html_hook(plugin, adds_dock = false) {
	// Vitest and Storybook invoke this hook for their own HTML, not the SvelteKit app
	return (
		!!plugin.transformIndexHtml &&
		plugin.name !== 'vitest:browser:loader' &&
		!plugin.name?.includes('storybook') &&
		!(adds_dock && plugin.name === 'vite:devtools:injection')
	);
}
