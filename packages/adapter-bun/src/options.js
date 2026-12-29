/** @import { Serve } from 'bun' */
import fs from 'node:fs';
import { server_options } from '#@sveltejs/adapter-bun';
import { routes } from './assets.js';
import { boolean_env, bytes_env, env, number_env } from './env.js';

/**
 * The `Bun.serve` options, without `fetch`, for the generated server and custom servers.
 * @returns {Serve.Options<undefined>}
 */
export function get_options() {
	// nothing enforces `engines.bun` at install time, and the build may have run on a newer Bun.
	// order() rather than satisfies(): a range would reject canary builds such as 1.5.0-canary.1
	if (Bun.semver.order(Bun.version, '1.4.0') < 0) {
		throw new Error(
			`@sveltejs/adapter-bun requires Bun 1.4 or newer, but this is Bun ${Bun.version}`
		);
	}

	const options = /** @type {Serve.Options<undefined>} */ ({ ...server_options });

	const unix = env('SOCKET_PATH', options.unix);

	if (unix) {
		options.unix = unix;
		delete options.hostname;
		delete options.port;
		delete options.reusePort;
		delete options.ipv6Only;

		// an unclean shutdown leaves the socket file behind and the next listen would
		// fail with EADDRINUSE; the zero-size check (same heuristic as adapter-node)
		// avoids deleting a regular file that happens to sit at this path
		try {
			if (fs.statSync(unix).size === 0) fs.rmSync(unix);
		} catch {
			// ignore
		}
	} else {
		delete options.unix;
		options.hostname = env('HOST', options.hostname);
		// always set an explicit port: left undefined, Bun.serve reads the unprefixed
		// BUN_PORT/PORT/NODE_PORT itself, bypassing envPrefix isolation
		options.port = number_env('PORT', undefined, { max: 65535 }) ?? options.port ?? 3000;
		// Bun.serve does the same with an empty string, and listens on a random port with a blank one
		if (String(options.port).trim() === '') {
			throw new Error(
				`Invalid value for serverOptions.port: ${JSON.stringify(options.port)} (expected a port number)`
			);
		}
		options.reusePort = boolean_env('REUSE_PORT', options.reusePort);
		options.ipv6Only = boolean_env('IPV6_ONLY', options.ipv6Only);
	}

	// not IDLE_TIMEOUT: that name means idle-shutdown seconds on adapter-node, and a
	// carried-over value would crash on the 255 cap or silently kill slow requests
	options.idleTimeout = number_env('CONNECTION_IDLE_TIMEOUT', options.idleTimeout, { max: 255 });
	options.development = boolean_env('DEVELOPMENT') ?? options.development ?? false;

	options.maxRequestBodySize = bytes_env(
		'BODY_SIZE_LIMIT',
		options.maxRequestBodySize ?? 512 * 1024
	);

	options.routes = routes;

	return options;
}
