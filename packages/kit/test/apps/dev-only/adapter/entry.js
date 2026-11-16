import { server } from '@sveltejs/kit/adapter/server';

/**
 * What an adapter puts around SvelteKit, in whichever Vite environment imports it
 * @param {Request} request
 * @param {Record<string, string>} env
 * @param {() => string} getClientAddress
 */
export async function respond(request, env, getClientAddress) {
	await server.init({ env });

	const response = await server.respond(request, { getClientAddress });

	const headers = new Headers(response.headers);
	headers.set('x-adapter-entry', 'true');

	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}
