/** @import { Server as BunServer } from 'bun' */
import { forwardedAddress } from '@sveltejs/adapter-server/runtime';
import { env_prefix, origin, server } from '#@sveltejs/adapter-bun';
import { serve_static, server_assets } from './assets.js';
import { env, number_env, origin_env } from './env.js';
import { get_options } from './options.js';

if (origin && env('ORIGIN') !== undefined) {
	console.warn(
		`${env_prefix}ORIGIN is ignored because the SvelteKit configuration \`paths.origin\` setting was set to ${origin}`
	);
}

const public_origin = origin || origin_env('ORIGIN');

const address_header = env('ADDRESS_HEADER', '').toLowerCase();
const protocol_header = env('PROTOCOL_HEADER', '').toLowerCase();
const host_header = env('HOST_HEADER', '').toLowerCase();
const port_header = env('PORT_HEADER', '').toLowerCase();
const xff_depth = number_env('XFF_DEPTH', 1, { min: 1 });

await server.init({
	env: Bun.env,
	read: (file) => server_assets.get(file)?.stream() ?? null
});

// `build/handler.js` re-exports this module, so custom servers can pass these to `Bun.serve`.
// Created after `init`, because it removes the socket file that a running server may still use
export const options = get_options();

/**
 * The Bun-native SvelteKit request handler used by the generated server and by custom servers.
 * @param {Request} request
 * @param {BunServer<undefined>} bun_server
 * @returns {Promise<Response>}
 */
export async function handler(request, bun_server) {
	// null when an empty Host header makes request.url relative
	const url = URL.parse(request.url);

	const asset = url && serve_static(request, url);
	if (asset) return asset;

	const normalized_request = normalize_request(request, url);
	if (normalized_request instanceof Response) return normalized_request;

	const response = await server.respond(normalized_request, {
		platform: { server: bun_server },
		getClientAddress: () => get_client_address(request, bun_server)
	});

	if (response.headers.get('content-type')?.startsWith('text/event-stream')) {
		bun_server.timeout(request, 0);
		response.headers.set('x-accel-buffering', 'no');
	}

	return response;
}

/**
 * Rewrites the request onto the public origin the user actually requested.
 * @param {Request} request
 * @param {URL | null} url
 * @returns {Request | Response}
 */
function normalize_request(request, url) {
	try {
		if (url === null) throw new TypeError(`Invalid URL: ${request.url}`);
		const request_origin = public_origin || get_origin(request, url);
		return request_origin === url.origin
			? request
			: new Request(request_origin + url.pathname + url.search, request);
	} catch (error) {
		console.error(
			`Could not determine request origin: ${error instanceof Error ? error.message : String(error)}`
		);
		return new Response('Bad Request', { status: 400 });
	}
}

/**
 * @param {Request} request
 * @param {URL} url
 * @returns {string}
 */
function get_origin(request, url) {
	// assume TLS terminates upstream, like adapter-node; an http origin would fail CSRF checks
	const protocol = decodeURIComponent(
		(protocol_header && request.headers.get(protocol_header)) || 'https'
	);
	if (!/^https?$/i.test(protocol)) {
		throw new Error(
			`The ${protocol_header} header specified ${protocol} which is an invalid protocol scheme. It should only contain the protocol scheme (e.g. \`https\`)`
		);
	}

	const host =
		(host_header && request.headers.get(host_header)) || (request.headers.get('host') ?? url.host);
	if (!host) {
		throw new Error(
			`Could not determine host from the ${host_header ? `${host_header} or ` : ''}host header`
		);
	}

	const port = port_header ? request.headers.get(port_header) : null;
	if (port && isNaN(+port)) {
		throw new Error(
			`The ${port_header} header specified ${port} which is an invalid port because it is not a number. The value should only contain the port number (e.g. 443)`
		);
	}

	// the host keeps the port the browser sent; PORT_HEADER only fills in a missing one
	const authority = port && !/:\d*$/.test(host) ? `${host}:${port}` : host;

	// canonicalized so the caller's comparison with url.origin matches (case, default ports)
	return new URL(`${protocol}://${authority}`).origin;
}

/**
 * @param {Request} request
 * @param {BunServer<undefined>} bun_server
 * @returns {string}
 */
function get_client_address(request, bun_server) {
	if (!address_header) {
		// requestIP() is null over unix sockets; undefined matches adapter-node
		return /** @type {string} */ (bun_server.requestIP(request)?.address);
	}

	return forwardedAddress({
		header: address_header,
		value: request.headers.get(address_header),
		depth: xff_depth,
		envPrefix: env_prefix
	});
}
