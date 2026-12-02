/** @import { AssetPath, RouteId, RouteIdWithSearchOrHash, PathnameWithSearchOrHash, ResolvedPathname, RouteParams } from '$app/types' */
/** @import { ResolveArgs } from './types.js' */
import { base, assets, app_dir, hash_routing, match_implementation } from './internal/client.js';
import { resolve_route } from '../../../utils/routing.js';
import { has_scheme_or_authority } from '../../../utils/url.js';
import { DEV } from 'esm-env';
import * as e from '../../../messages/shared-errors.js';
import * as w from '../../../messages/shared-warnings.js';

export { base, assets, app_dir } from './internal/client.js';

/**
 * Resolve the URL of an asset in your `static` directory, by prefixing it with [`config.paths.assets`](https://svelte.dev/docs/kit/@sveltejs-kit-vite#paths) if configured, or otherwise by prefixing it with the base path.
 *
 * During server rendering, the base path is relative and depends on the page currently being rendered.
 *
 * @example
 * ```svelte
 * <script>
 * 	import { asset } from '$app/paths';
 * </script>
 *
 * <img alt="a potato" src={asset('potato.jpg')} />
 * ```
 * @since 2.26
 *
 * @overload
 * @param {AssetPath} file
 * @returns {string}
 */
/**
 * Resolve the URL of an [imported asset](https://svelte.dev/docs/kit/images#Vite's-built-in-handling), such as `import logo from './logo.png'`.
 *
 * Imported assets are evaluated once on the server, so their URL can't depend on the page being rendered. With [`paths.relative`](https://svelte.dev/docs/kit/@sveltejs-kit-vite#paths), wrap them in `asset(...)` to make their URL relative to the page during server rendering, like the rest of the paths, so that the app works when served from a path that isn't known at build time. URLs that are already absolute, such as inlined `data:` URLs, are returned as is.
 *
 * @example
 * ```svelte
 * <script>
 * 	import { asset } from '$app/paths';
 * 	import logo from '$lib/logo.png';
 * </script>
 *
 * <img alt="logo" src={asset(logo)} />
 * ```
 * @since 3.5
 *
 * @template {string} T
 * @overload
 * @param {string extends T ? T : never} url
 * @returns {string}
 */
/**
 * @param {string} file
 * @returns {string}
 */
export function asset(file) {
	let path = file;

	// the URL of an imported asset: inlined as a `data:` URL, prefixed with an external
	// `paths.assets`, or resolved against the module that imported it with `paths.relative`
	if (has_scheme_or_authority(path)) return path;

	// the URL of an imported asset, which Vite already prefixed with the base path
	// (in dev, or with `paths.relative: false`)
	if (path[0] === '/' && (base ? path.startsWith(base + '/') : is_vite_url(path))) return path;

	// TODO 4.0 remove this
	if (path[0] === '/') {
		if (DEV) {
			w.asset_leading_slash({ path, fixed: path.slice(1) });
		}

		path = path.slice(1);
	}

	return (assets || base) + '/' + path;
}

/**
 * Without a base path, the root-relative URL of an imported asset looks like a static asset path
 * written with a leading slash. Both resolve to the same URL, so this only decides whether to warn.
 * The server can tell them apart with the list of static assets, which the client doesn't have
 * @param {string} path
 */
function is_vite_url(path) {
	return (
		path.startsWith(`/${app_dir}/`) ||
		(DEV &&
			(path.startsWith('/@') || path.startsWith('/node_modules/') || path.startsWith('/src/')))
	);
}

const pathname_prefix = hash_routing ? '#' : base;

/**
 * Resolve a pathname by prefixing it with the base path, if any, or resolve a route ID by populating dynamic segments with parameters.
 * In hash routing mode, the returned URL starts with `#`.
 *
 * During server rendering, the base path is relative and depends on the page currently being rendered.
 *
 * @example
 * ```js
 * import { resolve } from '$app/paths';
 *
 * // using a pathname
 * const resolved = resolve(`blog/hello-world`);
 *
 * // using a route ID plus parameters
 * const resolved = resolve('/blog/[slug]', {
 * 	slug: 'hello-world'
 * });
 * ```
 * @since 2.26
 *
 * @template {RouteIdWithSearchOrHash | PathnameWithSearchOrHash} T
 * @param {ResolveArgs<T>} args
 * @returns {ResolvedPathname}
 */
export function resolve(...args) {
	const [id, params] = /** @type {[string, Record<string, string>?]} */ (args);

	if (has_scheme_or_authority(id)) {
		e.resolve_url_input({ id });
	}

	if (id[0] === '/') {
		return /** @type {ResolvedPathname} */ (pathname_prefix + resolve_route(id, params));
	}

	return /** @type {ResolvedPathname} */ (pathname_prefix + '/' + id);
}

/**
 * Match a path or URL to a route ID and extracts any parameters.
 *
 * @example
 * ```js
 * import { match } from '$app/paths';
 *
 * const route = await match('blog/hello-world');
 *
 * if (route?.id === '/blog/[slug]') {
 * 	const slug = route.params.slug;
 * 	const response = await fetch(`/api/posts/${slug}`);
 * 	const post = await response.json();
 * }
 * ```
 * @since 2.52.0
 *
 * @param {URL | string} url
 * @returns {Promise<{ [K in RouteId]: { id: K; params: RouteParams<K>; } }[RouteId] | null>}
 */
export function match(url) {
	return match_implementation(url);
}
