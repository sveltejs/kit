/** @import { EdgeFunction } from '@netlify/edge-functions' */
/** @import { Server } from '@sveltejs/kit' */

/**
 * @param {Server} server
 * @returns {EdgeFunction}
 */
export function init(server) {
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
			// this is a network request, so a redirect could return a response from elsewhere,
			// but netlify redirects html files to their extensionless url
			const response = await fetch(url, {
				redirect: file.endsWith('.html') ? 'follow' : 'manual'
			});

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
