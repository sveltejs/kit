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
 * The origins SvelteKit treats as "self" when validating the `Origin` header on
 * cross-site requests.
 *
 * By default (`paths.origin` is `undefined`), SvelteKit derives the origin
 * from `request.url` (which is set by the adapter, and ultimately by the
 * platform). When `paths.origin` is configured — for example so that a preview
 * deployment whose URL isn't known at build time, or an app behind a reverse
 * proxy, can declare a canonical origin — that value takes precedence.
 *
 * `paths.additionalOrigins` adds to that origin rather than replacing it, for an
 * app that is also served from other origins (such as a third-party proxy).
 *
 * @param {string | undefined} paths_origin the configured `kit.paths.origin`
 * @param {string} url_origin the origin derived from `request.url`
 * @param {string[]} additional_origins the configured `kit.paths.additionalOrigins`
 * @returns {string[]}
 */
export function get_self_origins(paths_origin, url_origin, additional_origins) {
	return [paths_origin || url_origin, ...additional_origins];
}

/**
 * @param {string | null} request_origin
 * @param {string[]} self_origins
 */
function is_self_origin(request_origin, self_origins) {
	return request_origin !== null && self_origins.includes(request_origin);
}

/**
 * Determines whether a non-remote request should be rejected as a cross-site
 * request forgery (CSRF). Used by `respond.js` to gate form `POST`/`PUT`/
 * `PATCH`/`DELETE` requests whose `Origin` header doesn't match one of the app's
 * self-origins (and isn't in `trusted_origins`).
 *
 * @param {{
 *   request: Request;
 *   request_origin: string | null;
 *   self_origins: string[];
 *   trusted_origins: string[];
 * }} input
 * @returns {boolean}
 */
export function is_csrf_forbidden({ request, request_origin, self_origins, trusted_origins }) {
	return (
		can_skip_preflight(request) &&
		mutating_form_methods.has(request.method) &&
		!is_self_origin(request_origin, self_origins) &&
		(!request_origin || !trusted_origins.includes(request_origin))
	);
}

/**
 * Determines whether a remote-function request should be rejected as cross-site.
 *
 * Unlike form submissions, remote functions accept any content type (e.g.
 * `application/json`), so the check is solely on the request method and origin:
 * a non-`GET` request is forbidden when its `Origin` header doesn't match one of
 * the app's self-origins. Unlike `is_csrf_forbidden`, entries in `trusted_origins`
 * are *not* honoured — remote function endpoints are an implementation detail,
 * not a public API, so cross-origin calls are forbidden regardless.
 *
 * @param {{
 *   request: Request;
 *   request_origin: string | null;
 *   self_origins: string[];
 * }} input
 * @returns {boolean}
 */
export function is_remote_forbidden({ request, request_origin, self_origins }) {
	return request.method !== 'GET' && !is_self_origin(request_origin, self_origins);
}
