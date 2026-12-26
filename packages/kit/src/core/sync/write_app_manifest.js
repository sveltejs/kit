/** @import { Asset, ManifestData, RouteData } from 'types' */
/** @import { ManifestRoute } from '$app/manifest' */

import { s } from '../../utils/misc.js';
import { is_app_route, is_endpoint_route, is_page_route } from './create_manifest_data/index.js';
import { dedent, write_if_changed } from './utils.js';

/**
 * Creates the `$app/manifest` data module. During development, real values
 * are emitted for `assets` and `routes` (the only data known at that point).
 *
 * During build, bare identifier placeholders (fake globals) are emitted.
 * The bundler leaves these as unresolved global references in the output,
 * which are then replaced with real values by scanning the output chunks
 * after each build completes. This happens after the chunks are named, so
 * `augmentChunkHash` makes sure that their names change along with the data.
 *
 * @param {string} out
 * @param {ManifestData | undefined} manifest_data
 * @param {boolean} is_build
 */
export function write_app_manifest(out, manifest_data, is_build) {
	const code = is_build
		? // Bare identifiers (fake globals) — the bundler leaves these as
			// unresolved global references in the output. They are replaced
			// with real values by `replace_manifest_placeholder_variables`
			// after each build completes. Accessing a global can have side effects, so
			// without the pure calls, unused exports would stay in the output.
			dedent`
			export const immutable = /* @__PURE__ */ (() => __SVELTEKIT_MANIFEST_IMMUTABLE__)();
			export const assets = /* @__PURE__ */ (() => __SVELTEKIT_MANIFEST_ASSETS__)();
			export const prerendered = /* @__PURE__ */ (() => __SVELTEKIT_MANIFEST_PRERENDERED__)();
			export const routes = /* @__PURE__ */ (() => __SVELTEKIT_MANIFEST_ROUTES__)();
		`
		: // In dev, an empty manifest is written before dependency scanning starts.
			// `configureServer` replaces it with the full manifest before modules are served.
			dedent`
		// empty during dev
		export const immutable = [];
		export const prerendered = [];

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
