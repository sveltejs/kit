/** @import { AssetPath, RouteId, PathnameWithSearchOrHash, ResolvedPathname, RouteParams, ResolvableRouteIdWithSearchOrHash } from '$app/types' */
/** @import { ResolveArgs } from './types.js' */
import { base, assets, hash_routing, match_implementation } from './internal/client.js';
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
 * @param {AssetPath} file
 * @returns {string}
 */
export function asset(file) {
	let path = /** @type {string} */ (file);

	// TODO 4.0 remove this
	if (path[0] === '/') {
		if (DEV) {
			w.asset_leading_slash({ path, fixed: path.slice(1) });
		}

		path = path.slice(1);
	}

	return (assets || base) + '/' + path;
}

const pathname_prefix = hash_routing ? '#' : base;

/**
 * Resolve a pathname by prefixing it with the base path, if any, or resolve a route ID by populating dynamic segments with parameters.
 * An argument that starts with `/` is resolved as a route ID, and any other argument is resolved as a pathname.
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
 * @template {ResolvableRouteIdWithSearchOrHash | PathnameWithSearchOrHash} T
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
 * Match a path or URL to a route ID and extract any parameters. Returns `null` if the URL is
 * outside the app or no route matches.
 *
 * Relative paths are resolved against the current location. During a client-side navigation,
 * this is the page being navigated from until the navigation completes, so inside a `load`
 * function you should use `new URL(path, url)` instead.
 *
 * @example
 * ```js
 * import { match } from '$app/paths';
 *
 * const route = await match('/blog/hello-world');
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
