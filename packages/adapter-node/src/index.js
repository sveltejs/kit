/** @import { AddressInfo } from 'node:net' */
import http from 'node:http';
import fs from 'node:fs';
import process from 'node:process';
import { format } from 'node:url';
import { handler } from './handler.js';
import { env } from './env.js';
import { rm } from 'node:fs/promises';

export const path = env('SOCKET_PATH') ?? false;
export const host = env('HOST') ?? '0.0.0.0';
export const port = env('PORT') ?? (!path && '3000');

const shutdown_timeout = env('SHUTDOWN_TIMEOUT') ?? 30;
const idle_timeout = env('IDLE_TIMEOUT') ?? 0;
// set by systemd, so they never have the prefix
const listen_pid = parseInt(process.env.LISTEN_PID ?? '0');
const listen_fds = parseInt(process.env.LISTEN_FDS ?? '0');
// https://www.freedesktop.org/software/systemd/man/latest/sd_listen_fds.html
const SD_LISTEN_FDS_START = 3;

if (listen_pid !== 0 && listen_pid !== process.pid) {
	throw new Error(`received LISTEN_PID ${listen_pid} but current process id is ${process.pid}`);
}
if (listen_fds > 1) {
	throw new Error(
		`only one socket is allowed for socket activation, but LISTEN_FDS was set to ${listen_fds}`
	);
}

const socket_activation = listen_pid === process.pid && listen_fds === 1;

let requests = 0;
/** @type {NodeJS.Timeout | void} */
let shutdown_timeout_id;
/** @type {NodeJS.Timeout | void} */
let idle_timeout_id;

const httpServer = http.createServer();

const keep_alive_timeout = env('KEEP_ALIVE_TIMEOUT');
if (keep_alive_timeout !== undefined) {
	// Convert the keep-alive timeout from seconds to milliseconds (the unit Node.js expects).
	httpServer.keepAliveTimeout = keep_alive_timeout * 1000;
}

const headers_timeout = env('HEADERS_TIMEOUT');
if (headers_timeout !== undefined) {
	// Convert the headers timeout from seconds to milliseconds (the unit Node.js expects).
	httpServer.headersTimeout = headers_timeout * 1000;
}

httpServer.on('request', (req, res) => {
	requests++;

	if (socket_activation && idle_timeout_id) {
		idle_timeout_id = clearTimeout(idle_timeout_id);
	}

	req.on('close', () => {
		requests--;

		if (shutdown_timeout_id) {
			// close connections as soon as they become idle, so they don't accept new requests
			httpServer.closeIdleConnections();
		}
		if (requests === 0 && socket_activation && idle_timeout) {
			idle_timeout_id = setTimeout(() => graceful_shutdown('IDLE'), idle_timeout * 1000);
		}
	});

	return handler(req, res, () => {
		res.statusCode = 404;
		res.end();
	});
});

if (socket_activation) {
	httpServer.listen({ fd: SD_LISTEN_FDS_START }, () => {
		console.log(`Listening on file descriptor ${SD_LISTEN_FDS_START}`);
	});
} else {
	if (path) {
		try {
			if (fs.statSync(path).size === 0) {
				await rm(path);
			}
		} catch {
			// ignore
		}
	}

	// given both, Node.js listens on the port and ignores the path
	httpServer.listen(path ? { path } : { host, port }, () => {
		const { address, port } = /** @type {AddressInfo} */ (httpServer.address());
		console.log(`Listening on ${path || format({ protocol: 'http', hostname: address, port })}`);
	});
}

/** @param {'SIGINT' | 'SIGTERM' | 'IDLE'} reason */
function graceful_shutdown(reason) {
	if (shutdown_timeout_id) return;

	// If a connection was opened with a keep-alive header close() will wait for the connection to
	// time out rather than close it even if it is not handling any requests, so call this first
	httpServer.closeIdleConnections();

	httpServer.close((error) => {
		// occurs if the server is already closed
		if (error) return;

		if (shutdown_timeout_id) {
			clearTimeout(shutdown_timeout_id);
		}
		if (idle_timeout_id) {
			clearTimeout(idle_timeout_id);
		}

		// @ts-expect-error custom events cannot be typed
		process.emit('sveltekit:shutdown', reason);
	});

	shutdown_timeout_id = setTimeout(() => httpServer.closeAllConnections(), shutdown_timeout * 1000);
}

process.on('SIGTERM', graceful_shutdown);
process.on('SIGINT', graceful_shutdown);

export { httpServer as server };
