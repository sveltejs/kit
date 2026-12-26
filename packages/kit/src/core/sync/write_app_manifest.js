/** @import { Asset, ManifestData, RouteData } from 'types' */
/** @import { ManifestRoute } from '$app/manifest' */

import { s } from '../../utils/misc.js';
import { is_app_route, is_endpoint_route, is_page_route } from './create_manifest_data/index.js';
import { dedent, write_if_changed } from './utils.js';

/**
 * Creates the `$app/manifest` data module. `immutable` and `prerendered` are empty during
 * development. During build they aren't known yet, so they are globals that `plugin_app_manifest`
 * takes care of.
 *
 * @param {string} out
 * @param {ManifestData | undefined} manifest_data undefined before dependency scanning starts in dev.
 *   `configureServer` writes the full manifest before modules are served
 * @param {boolean} is_build
 */
export function write_app_manifest(out, manifest_data, is_build) {
	const code = dedent`
		export const immutable = ${is_build ? '__SVELTEKIT_MANIFEST_IMMUTABLE__' : '[]'};
		export const prerendered = ${is_build ? '__SVELTEKIT_MANIFEST_PRERENDERED__' : '[]'};

		export const assets = [
			${stringify_assets(manifest_data?.assets)}
		];

		export const routes = [
			${stringify_routes(manifest_data?.routes)}
		];
	`;

	write_if_changed(`${out}/app-manifest.js`, code);
}

/**
 * @param {Asset[] | undefined} assets
 * @returns {string}
 */
function stringify_assets(assets) {
	return assets?.map((asset) => s({ path: asset.file })).join(',\n') ?? '';
}

/**
 * @param {RouteData[] | undefined} routes
 * @returns {ManifestRoute[]}
 */
export function get_manifest_routes(routes) {
	return (
		routes?.filter(is_app_route).map(
			(route) =>
				/** @type {ManifestRoute} */ ({
					id: route.id,
					page: is_page_route(route),
					endpoint: is_endpoint_route(route)
				})
		) ?? []
	);
}

/**
 * @param {RouteData[] | undefined} routes
 * @returns {string}
 */
function stringify_routes(routes) {
	return get_manifest_routes(routes)
		.map((route) => s(route))
		.join(',\n');
}
