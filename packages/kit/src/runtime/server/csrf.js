import { is_form_content_type, matches_content_type } from '../../utils/http.js';

const mutating_form_methods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Returns `true` if a browser could send a cross-site request with this content type
 * without a CORS preflight, meaning its origin must be checked
 * @param {Request} request
 */
function can_skip_preflight(request) {
	const content_type = request.headers.get('content-type');

	return (
		!content_type ||
		is_form_content_type(request) ||
		// sent by hyperlink auditing (`<a ping>`)
		matches_content_type(content_type, 'text/ping')
	);
}

/**
 * The origin SvelteKit treats as "self" when validating the `Origin` header on
 * cross-site requests.
 *
 * By default (`paths.origin` is `undefined`), SvelteKit derives the origin
 * from `request.url` (which is set by the adapter, and ultimately by the
 * platform). When `paths.origin` is configured — for example so that a preview
 * deployment whose URL isn't known at build time, or an app behind a reverse
 * proxy, can declare a canonical origin — that value takes precedence.
 *
 * @param {string | undefined} paths_origin the configured `kit.paths.origin`
 * @param {string} url_origin the origin derived from `request.url`
 * @returns {string}
 */
export function get_self_origin(paths_origin, url_origin) {
	return paths_origin || url_origin;
}

/**
 * Returns `true` when Fetch Metadata headers indicate a cross-site (`Sec-Fetch-Site`
 * present and not `'same-origin'`) `navigate` or `no-cors` request, which browsers can
 * send without a CORS preflight regardless of `Content-Type`.
 * @param {Request} request
 */
function is_cross_site_fetch_metadata(request) {
	const site = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
	const mode = request.headers.get('sec-fetch-mode')?.trim().toLowerCase();

	return !!site && site !== 'same-origin' && (mode === 'navigate' || mode === 'no-cors');
}

/**
 * Determines whether a non-remote request should be rejected as a cross-site
 * request forgery (CSRF). Used by `respond.js` to gate `POST`/`PUT`/`PATCH`/
 * `DELETE` requests that could skip a CORS preflight (by `Content-Type` or
 * Fetch Metadata headers) when their `Origin` header doesn't match the app's
 * self-origin (and isn't in `trusted_origins`).
 *
 * @param {{
 *   request: Request;
 *   request_origin: string | null;
 *   self_origin: string;
 *   trusted_origins: string[];
 * }} input
 * @returns {boolean}
 */
export function is_csrf_forbidden({ request, request_origin, self_origin, trusted_origins }) {
	return (
		(can_skip_preflight(request) || is_cross_site_fetch_metadata(request)) &&
		mutating_form_methods.has(request.method) &&
		request_origin !== self_origin &&
		(!request_origin || !trusted_origins.includes(request_origin))
	);
}

/**
 * Determines whether a remote-function request should be rejected as cross-site.
 *
 * Unlike form submissions, remote functions accept any content type (e.g.
 * `application/json`), so the check is solely on the request method and origin:
 * a non-`GET` request is forbidden when its `Origin` header doesn't match the
 * app's self-origin. Unlike `is_csrf_forbidden`, entries in `trusted_origins`
 * are *not* honoured — remote function endpoints are an implementation detail,
 * not a public API, so cross-origin calls are forbidden regardless.
 *
 * @param {{
 *   request: Request;
 *   request_origin: string | null;
 *   self_origin: string;
 * }} input
 * @returns {boolean}
 */
export function is_remote_forbidden({ request, request_origin, self_origin }) {
	return request.method !== 'GET' && request_origin !== self_origin;
}
