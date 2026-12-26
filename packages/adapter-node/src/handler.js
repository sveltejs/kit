/** @import { IncomingHttpHeaders } from 'node:http' */
import process from 'node:process';
import { getRequest, setResponse, createReadableStream } from '@sveltejs/kit/node';
import { forwardedAddress } from '@sveltejs/adapter-server/runtime';
import {
	server,
	dir,
	env_prefix,
	base,
	app_path,
	origin,
	mime_types,
	assets,
	prerendered_assets,
	server_assets
} from '#@sveltejs/adapter-node';
import { env } from './env.js';
import { parse_as_bytes, parse_origin } from './utils.js';
import { create_file_map, serve_static } from './static.js';

/** @import { Middleware } from './static.js' */

const env_origin = env('ORIGIN', undefined);

if (origin && env_origin !== undefined) {
	console.warn(
		`${env_prefix}ORIGIN is ignored because the SvelteKit configuration \`paths.origin\` setting was set to ${origin}`
	);
}

const public_origin = origin || parse_origin(env_origin);

const xff_depth = parseInt(env('XFF_DEPTH', '1'));
const address_header = env('ADDRESS_HEADER', '').toLowerCase();
const protocol_header = env('PROTOCOL_HEADER', '').toLowerCase();
const host_header = env('HOST_HEADER', '').toLowerCase();
const port_header = env('PORT_HEADER', '').toLowerCase();

const body_size_limit = parse_as_bytes(env('BODY_SIZE_LIMIT', '512K'));

if (isNaN(body_size_limit)) {
	throw new Error(
		`Invalid BODY_SIZE_LIMIT: '${env('BODY_SIZE_LIMIT')}'. Please provide a numeric value.`
	);
}

/** @type {Map<string, string>} */
const readable = new Map();
for (const [, { file }] of prerendered_assets.entries) {
	readable.set(file, `${dir}/prerendered${base}/${file}`);
}
for (const [, { file }] of assets.entries) readable.set(file, `${dir}/client${base}/${file}`);
// a static file can share its path with an imported asset, so imported
// assets are added last or read would return the static file instead
for (const file of server_assets) readable.set(file, `${dir}/server/${file}`);

await server.init({
	env: process.env,
	read: (file) => {
		const filename = readable.get(file);
		return filename ? createReadableStream(filename) : null;
	}
});

/** @type {Middleware} */
const ssr = async (req, res) => {
	/** @type {Request} */
	let request;
	let request_origin = public_origin;

	if (!request_origin) {
		try {
			request_origin = get_origin(req.headers);
		} catch (error) {
			console.error(
				`Could not determine request origin: ${error instanceof Error ? error.message : String(error)}`
			);
			res.statusCode = 400;
			res.end('Bad Request');
			return;
		}
	}

	try {
		request = getRequest({
			base: request_origin,
			request: req,
			response: res,
			bodySizeLimit: body_size_limit
		});
	} catch {
		res.statusCode = 400;
		res.end('Bad Request');
		return;
	}

	const response = await server.respond(request, {
		platform: { req },
		getClientAddress: () => {
			if (address_header) {
				return forwardedAddress({
					header: address_header,
					value: /** @type {string | undefined} */ (req.headers[address_header]),
					depth: xff_depth,
					envPrefix: env_prefix
				});
			}

			return (
				req.connection?.remoteAddress ||
				// @ts-expect-error
				req.connection?.socket?.remoteAddress ||
				req.socket?.remoteAddress ||
				// @ts-expect-error
				req.info?.remoteAddress
			);
		}
	});

	// Reverse proxies such as nginx buffer responses by default (ignoring
	// `cache-control`), which breaks streaming responses like server-sent events.
	// `X-Accel-Buffering: no` opts out of that buffering and is a no-op on proxies
	// that don't recognise it. See https://github.com/sveltejs/kit/issues/15790
	// The header is set on the Node response rather than the `Response` object,
	// whose headers may be immutable (e.g. when returned from `fetch`)
	if (response.headers.get('content-type')?.startsWith('text/event-stream')) {
		res.setHeader('x-accel-buffering', 'no');
	}

	setResponse(res, response);
};

/**
 * @param {string} name
 * @param {string | string[] | undefined} value
 * @returns {string | undefined}
 */
function normalise_header(name, value) {
	if (!name) return undefined;
	if (Array.isArray(value)) {
		if (value.length === 0) return undefined;
		if (value.length === 1) return value[0];
		throw new Error(
			`Multiple values provided for ${name} header where only one expected: ${value}`
		);
	}
	return value;
}

/**
 * @param {IncomingHttpHeaders} headers
 * @returns {string}
 */
function get_origin(headers) {
	const protocol = decodeURIComponent(
		normalise_header(protocol_header, headers[protocol_header]) || 'https'
	);

	// this helps us avoid host injections through the protocol header
	if (protocol.includes(':')) {
		throw new Error(
			`The ${protocol_header} header specified ${protocol} which is an invalid because it includes \`:\`. It should only contain the protocol scheme (e.g. \`https\`)`
		);
	}

	const host =
		normalise_header(host_header, headers[host_header]) ||
		// HTTP/2 requests carry the host in the `:authority` pseudo-header
		normalise_header(':authority', headers[':authority']) ||
		normalise_header('host', headers['host']);
	if (!host) {
		const header_names = host_header ? `${host_header} or host headers` : 'host header';
		throw new Error(
			`Could not determine host. The request must have a value provided by the ${header_names}`
		);
	}

	const port = normalise_header(port_header, headers[port_header]);
	if (port && isNaN(+port)) {
		throw new Error(
			`The ${port_header} header specified ${port} which is an invalid port because it is not a number. The value should only contain the port number (e.g. 443)`
		);
	}

	// the host keeps the port the browser sent; PORT_HEADER only fills in a missing one
	return port && !/:\d*$/.test(host) ? `${protocol}://${host}:${port}` : `${protocol}://${host}`;
}

const serve = serve_static(
	create_file_map({ dir, base, app_path, mime_types, assets, prerendered_assets })
);

/**
 * If anything throws or rejects while handling a request (serving a static or
 * prerendered file, or rendering), log the error and respond with a 500 instead
 * of letting it become an uncaught exception that takes down the whole process
 * @type {Middleware}
 */
export const handler = async (req, res, next) => {
	try {
		await serve(req, res, () => ssr(req, res, next));
	} catch (error) {
		console.error(error);

		if (res.headersSent) {
			res.destroy();
			return;
		}

		res.getHeaderNames().forEach((name) => res.removeHeader(name));

		// set `content-length` explicitly: if the error came from a failed `writeHead`,
		// Node.js may still hold on to the `content-length` it was given
		const body = 'Internal Server Error';
		res.writeHead(500, { 'content-type': 'text/plain', 'content-length': body.length }).end(body);
	}
};
