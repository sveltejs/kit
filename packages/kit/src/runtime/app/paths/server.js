import { base, assets, get_relative_base, relative } from './internal/server.js';
import { resolve_route, find_route } from '../../../utils/routing.js';
import { decode_pathname, has_scheme_or_authority, strip_base } from '../../../utils/url.js';
import { try_get_request_store } from '@sveltejs/kit/internal/server';
import { manifest } from '../../server/internal.js';
import { get_hooks } from '<sveltekit:generated>/server.js';
import { DEV } from 'esm-env';
import * as e from '../../../messages/shared-errors.js';
import * as w from '../../../messages/shared-warnings.js';

export { base, assets, app_dir } from './internal/server.js';

/** @type {typeof import('./client.js').asset} */
export function asset(file) {
	// TODO 4.0 remove this
	if (file[0] === '/') {
		if (DEV) {
			w.asset_leading_slash({ path: file, fixed: file.slice(1) });
		}

		file = file.slice(1);
	}

	return assets !== base ? `${assets}/${file}` : prefix_path('/' + file);
}

/** @type {typeof import('./client.js').resolve} */
export function resolve(id, params) {
	if (has_scheme_or_authority(id)) {
		e.resolve_url_input({ id });
	}

	let resolved;

	if (id[0] === '/') {
		resolved = resolve_route(id, params);
	} else {
		resolved = '/' + id;
	}

	return prefix_path(resolved);
}

/**
 * Whether we're in a remote function whose result is shared between pages,
 * meaning it can't depend on the URL of the current page
 * @param {import('types').RequestState} state
 */
function is_shared(state) {
	return state.is_in_remote_query || state.is_in_remote_prerender;
}

/** @param {string} resolved */
function prefix_path(resolved) {
	if (relative) {
		const store = try_get_request_store();

		if (store && !store.state.prerendering?.fallback && !is_shared(store.state)) {
			return get_relative_base(store.event.url.pathname) + resolved;
		}
	}

	return base + resolved;
}

/** @type {typeof import('./client.js').match} */
export async function match(url) {
	const store = try_get_request_store();

	const current =
		store && is_shared(store.state)
			? new URL(base + '/', store.event.request.url)
			: store?.event.url;

	url = new URL(url, current ?? 'a://a');

	if (
		current &&
		url.origin !== current.origin &&
		// `current.origin` can be wrong behind a proxy
		url.origin !== __SVELTEKIT_PATHS_ORIGIN__
	) {
		return null;
	}

	const { reroute } = await get_hooks();

	let resolved_path;

	try {
		// like in the browser, `reroute` is only called for URLs inside the app
		if (base && !strip_base(decode_pathname(url.pathname), base)) return null;

		const rerouted = await reroute?.({ url: new URL(url), fetch: store?.event.fetch ?? fetch });
		resolved_path = strip_base(decode_pathname(rerouted ?? url.pathname), base);
	} catch {
		return null;
	}

	if (!resolved_path) return null;

	const matchers = await manifest.matchers();
	const result = find_route(resolved_path, manifest.routes, matchers);

	if (result) {
		return {
			id: /** @type {import('$app/types').RouteId} */ (result.route.id),
			params: result.params
		};
	}

	return null;
}
