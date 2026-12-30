import { createReadableStream } from '@sveltejs/kit/node';
import { server } from 'SERVER';
import process from 'node:process';

await server.init({
	env: process.env,
	read: createReadableStream
});

/**
 * Whether a single `__pathname` value is safe to honor.
 *
 * Vercel sets `__pathname` server-side from the matched route, but the
 * function can also be invoked directly, so treat the value as untrusted.
 *
 * @param {string} pathname
 * @param {string} selfPath the request path the function is mounted at
 * @returns {boolean}
 */
function isSafePathname(pathname, selfPath) {
	if (typeof pathname !== 'string' || pathname === '') return false;
	if (!pathname.startsWith('/')) return false;
	if (pathname.startsWith('//')) return false;
	if (pathname.includes('\\')) return false;
	if (pathname.includes('?') || pathname.includes('#')) return false;
	// reject traversal segments
	if (/(^|\/)\.\.($|\/)/.test(pathname)) return false;
	if (pathname.includes('\0')) return false;

	// Data requests mount the function at `<route>/__data.json`.
	const isDataRequest = selfPath.endsWith('/__data.json');
	if (isDataRequest && !pathname.endsWith('/__data.json')) return false;

	// Cross-route guard: the pathname must belong to the route this function
	// serves. Derive a base prefix from the function's own mount path by
	// dropping any dynamic (`[...]`) segments.
	let base = selfPath.split('?')[0];
	if (isDataRequest) base = base.slice(0, -'/__data.json'.length);
	if (base.includes('__root__')) base = '';
	base = base.replace(/\[[^\]]*\]/g, '').replace(/\/+$/, '');
	if (base === '' || base === '/') base = '';

	if (base === '') {
		// root function: only the root path is legitimate
		return isDataRequest ? pathname === '/__data.json' : pathname === '/';
	}
	return pathname === base || pathname.startsWith(base + '/');
}

export default {
	/**
	 * @param {Request} request
	 * @returns {Promise<Response>}
	 */
	fetch(request) {
		// If this is an ISR request, the requested pathname is encoded
		// as a search parameter, so we need to extract it
		const url = new URL(request.url);
		const selfPath = url.pathname;
		const pathnames = url.searchParams.getAll('__pathname');

		// Drop the parameter from the outgoing request in all cases
		url.searchParams.delete('__pathname');

		let targetUrl = url;
		// Only honor a single, validated value. Duplicates and unsafe or
		// cross-route values are ignored to prevent forcing another route.
		if (pathnames.length === 1) {
			const pathname = pathnames[0];
			if (isSafePathname(pathname, selfPath)) {
				targetUrl = new URL(url);
				targetUrl.pathname = pathname;
			}
		}

		request = new Request(targetUrl, request);

		return server.respond(request, {
			getClientAddress() {
				return /** @type {string} */ (request.headers.get('x-forwarded-for'));
			}
		});
	}
};
