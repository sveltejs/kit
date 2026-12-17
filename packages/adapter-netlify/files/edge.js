/** @import { Context, EdgeFunction } from '@netlify/edge-functions' */
/** @import { Server } from '@sveltejs/kit' */

/**
 * @param {Server} server
 * @returns {EdgeFunction}
 */
export function init(server) {
	const initialized = server.init({
		env: Deno.env.toObject(),
		read: async (file) => {
			const { origin } = /** @type {Context} */ (Netlify.context).url;
			const url = `${origin}${BASE_PATH}/${file}`;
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
