import { base, assets, relative, app_dir } from './internal/server.js';
import { resolve_route, find_route } from '../../../utils/routing.js';
import { decode_pathname, has_scheme_or_authority } from '../../../utils/url.js';
import { try_get_request_store } from '@sveltejs/kit/internal/server';
import { manifest } from '../../server/internal.js';
import { get_hooks } from '<sveltekit:generated>/server.js';
import { DEV } from 'esm-env';
import * as e from '../../../messages/shared-errors.js';
import * as w from '../../../messages/shared-warnings.js';

export { base, assets, app_dir } from './internal/server.js';

/**
 * @param {string} file
 * @returns {string}
 */
export function asset(file) {
	// the URL of an imported asset that is already absolute: inlined as a `data:` URL, or prefixed
	// with an external `paths.assets`
	if (has_scheme_or_authority(file)) return file;

	// the URL of an imported asset, which Vite already prefixed with the base path. It's root-relative
	// (`/_app/immutable/assets/...` once built, `/src/...` or `/@fs/...` in dev), so make it relative
	// to the page being rendered like the rest of the paths
	if (is_imported_url(file)) {
		return assets !== base ? file : prefix_path(file.slice(base.length));
	}

	// TODO 4.0 remove this
	if (file[0] === '/') {
		if (DEV) {
			w.asset_leading_slash({ path: file, fixed: file.slice(1) });
		}

		file = file.slice(1);
	}

	return assets !== base ? `${assets}/${file}` : prefix_path('/' + file);
}

/**
 * Whether `file` is the root-relative URL of an imported asset rather than a static asset path
 * written with a leading slash
 * @param {string} file
 */
function is_imported_url(file) {
	if (file[0] !== '/') return false;

	// static asset paths are written without the base path
	if (base) return file.startsWith(base + '/');

	if (file.startsWith(`/${app_dir}/`)) return true;

	// in dev, Vite serves imported assets from their location in the project, e.g. `/src/lib/logo.png`
	return DEV && !manifest.assets.has(file.slice(1));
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

/** @param {string} resolved */
function prefix_path(resolved) {
	if (relative) {
		const store = try_get_request_store();

		if (store && !store.state.prerendering?.fallback) {
			const after_base = store.event.url.pathname.slice(base.length);
			const segments = after_base.split('/').slice(2);
			const prefix = segments.map(() => '..').join('/') || '.';

			return prefix + resolved;
		}
	}

	return base + resolved;
}

/** @type {typeof import('./client.js').match} */
export async function match(url) {
	const store = try_get_request_store();

	if (typeof url === 'string') {
		const origin = store?.event.url.origin ?? 'a://a';
		url = new URL(url, origin);
	}

	const { reroute } = await get_hooks();

	let resolved_path;

	try {
		resolved_path = decode_pathname(
			(await reroute?.({ url: new URL(url), fetch: store?.event.fetch ?? fetch })) ?? url.pathname
		);
	} catch {
		return null;
	}

	if (base && resolved_path.startsWith(base)) {
		resolved_path = resolved_path.slice(base.length) || '/';
	}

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
