import process from 'node:process';
import { handler, options } from './handler.js';
import { number_env } from './env.js';

const shutdown_timeout = number_env('SHUTDOWN_TIMEOUT', 30);

const server = Bun.serve({ ...options, fetch: handler });

console.log(options.unix ? `Listening on ${options.unix}` : `Listening on ${server.url}`);

let shutting_down = false;

/** @param {'SIGINT' | 'SIGTERM'} reason */
async function graceful_shutdown(reason) {
	if (shutting_down) return process.exit(1);
	shutting_down = true;

	if (server.pendingRequests !== 0) {
		console.log(
			`Waiting for ${server.pendingRequests} requests to finish before shutting down...\n` +
				'Press Ctrl+C again to force shutdown.'
		);
	}

	// stop() waits for in-flight requests, and an open event stream is one forever,
	// so race the drain against the deadline. The timer must stay referenced: a
	// draining server no longer holds the event loop open on its own
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let deadline;
	const drained = await Promise.race([
		server.stop().then(() => true),
		new Promise((resolve) => {
			deadline = setTimeout(() => resolve(false), shutdown_timeout * 1000);
		})
	]);
	clearTimeout(deadline);

	// force-close aborts the in-flight handlers, so shutdown listeners do not tear
	// down resources those handlers still hold
	if (!drained) await server.stop(true);

	// @ts-expect-error custom events cannot be typed
	process.emit('sveltekit:shutdown', reason);
}

process.on('SIGTERM', () => graceful_shutdown('SIGTERM'));
process.on('SIGINT', () => graceful_shutdown('SIGINT'));
