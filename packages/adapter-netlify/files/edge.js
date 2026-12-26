/** @import { EdgeFunction } from '@netlify/edge-functions' */
/** @import { Server } from '@sveltejs/kit' */

/**
 * @param {Server} server
 * @param {string[]} prerendered prerendered paths that Netlify can't exclude from this function
 * @returns {EdgeFunction}
 */
export function init(server, prerendered) {
	const prerendered_paths = new Set(prerendered);

	/**
	 * We don't know the origin until we receive a request, but
	 * that's guaranteed to happen before we call `read`
	 * @type {string}
	 */
	let origin;

	const initialized = server.init({
		env: Deno.env.toObject(),
		read: async (file) => {
			// the main domain serves the latest deploy, which may not be the one that is running
			const url = `${Netlify.context?.url.origin ?? origin}${BASE_PATH}/${file}`;
			const response = await fetch(url);

			if (!response.ok) {
				throw new Error(
					`read(...) failed: could not fetch ${url} (${response.status} ${response.statusText})`
				);
			}

			return response.body;
		}
	});

	return async function handler(request, context) {
		if (!origin) {
			origin = new URL(request.url).origin;
		}

		if (prerendered_paths.size > 0) {
			let { pathname } = new URL(request.url);

			try {
				// the way kit's router decodes a pathname
				pathname = pathname.split('%25').map(decodeURI).join('%25');
			} catch {
				// ignore invalid URI
			}

			// let Netlify serve the prerendered file
			if (prerendered_paths.has(pathname.replace(/(.)\/$/, '$1'))) return context.next();
		}

		// always await initialization to prevent race condition with concurrent requests
		await initialized;

		return server.respond(request, {
			platform: { context },
			getClientAddress() {
				return context.ip;
			}
		});
	};
}
