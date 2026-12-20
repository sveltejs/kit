import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { SvelteKitError } from '../internal/shared.js';
import { noop } from '../../utils/functions.js';

/** @type {WeakMap<import('http').IncomingMessage, (chunk: Buffer) => void>} */
const body_data_listeners = new WeakMap();

/** @type {WeakSet<import('http').IncomingMessage>} */
const draining = new WeakSet();

/**
 * @param {import('http').IncomingMessage} req
 * @param {number} [body_size_limit]
 */
function get_raw_body(req, body_size_limit) {
	const h = req.headers;

	const content_length = Number(h['content-length']);
	const has_content_length = Number.isFinite(content_length);

	// check if no request body
	if (
		(req.httpVersionMajor === 1 && !has_content_length && h['transfer-encoding'] == null) ||
		content_length === 0
	) {
		return null;
	}

	if (req.destroyed) {
		const readable = new ReadableStream();
		void readable.cancel();
		return readable;
	}

	let size = 0;
	let cancelled = false;
	let ended = false;

	return new ReadableStream({
		start(controller) {
			if (body_size_limit !== undefined && has_content_length && content_length > body_size_limit) {
				const error = new SvelteKitError(
					413,
					'Payload Too Large',
					`Content-length of ${content_length} exceeds limit of ${body_size_limit} bytes.`
				);

				controller.error(error);
				return;
			}

			/** @param {Error} error */
			const on_error = (error) => {
				cancelled = true;
				controller.error(error);
			};

			const on_end = () => {
				ended = true;
				if (cancelled) return;
				controller.close();
			};

			// a request destroyed before its body ended doesn't always emit `error`
			const on_close = () => {
				if (ended || cancelled) return;
				cancelled = true;
				controller.error(new Error('Request closed before the body was fully received'));
			};

			/** @param {Buffer} chunk */
			const on_data = (chunk) => {
				if (cancelled) return;

				size += chunk.length;

				if (body_size_limit !== undefined && size > body_size_limit) {
					cancelled = true;

					const message = `request body size exceeded BODY_SIZE_LIMIT of ${body_size_limit}`;

					const error = new SvelteKitError(413, 'Payload Too Large', message);
					controller.error(error);

					return;
				}

				if (has_content_length && size > content_length) {
					cancelled = true;

					const message = `request body size exceeded content-length of ${content_length}`;

					const error = new SvelteKitError(413, 'Payload Too Large', message);
					controller.error(error);

					return;
				}

				controller.enqueue(chunk);

				if (controller.desiredSize === null || controller.desiredSize <= 0) {
					req.pause();
				}
			};

			req.on('error', on_error);
			req.on('end', on_end);
			req.on('close', on_close);
			req.on('data', on_data);
			body_data_listeners.set(req, on_data);
		},

		pull() {
			req.resume();
		},

		cancel(reason) {
			cancelled = true;
			req.destroy(reason);
		}
	});
}

/**
 * @param {{
 *   request: import('http').IncomingMessage;
 *   response?: import('http').ServerResponse;
 *   base: string;
 *   bodySizeLimit?: number;
 * }} options
 * @returns {Request}
 */
export function getRequest({ request, response, base, bodySizeLimit }) {
	// Copy the own enumerable string keys (what `Object.entries` would read) into a plain object:
	// `Request` converts a record of headers far more cheaply than a list of pairs, and the copy
	// leaves out symbol keys like HTTP/2's `sensitiveHeaders`, which the record conversion rejects.
	// A `__proto__` key sets the copy's prototype instead of adding a header. Node only gives it a
	// string, which is ignored, so it's dropped as the record conversion would; only an array put
	// there by app code would make `Request` read the copy as a list of pairs
	/** @type {Record<string, string>} */
	const headers = {};
	for (const key of Object.keys(request.headers)) {
		headers[key] = /** @type {string} */ (request.headers[key]);
	}

	if (request.httpVersionMajor >= 2) {
		// the Request constructor rejects headers with ':' in the name
		// https://www.rfc-editor.org/rfc/rfc9113.html#section-8.3.1-2.3.5
		if (headers[':authority']) {
			headers.host = headers[':authority'];
		}
		delete headers[':authority'];
		delete headers[':method'];
		delete headers[':path'];
		delete headers[':scheme'];
	}

	const controller = new AbortController();

	request.once('close', () => {
		if (request.readableAborted) {
			controller.abort();
		}
	});

	// `readableAborted` stays false once the request has been fully read (or drained),
	// so a client disconnect must also be detected on the response side. `writableEnded`
	// rather than `writableFinished` because HTTP/2 marks cancelled streams as finished
	response?.once('close', () => {
		if (!response.writableEnded) {
			controller.abort();
		}
	});

	return new Request(base + request.url, {
		// @ts-expect-error
		duplex: 'half',
		method: request.method,
		headers,
		signal: controller.signal,
		body:
			request.method === 'GET' || request.method === 'HEAD'
				? undefined
				: get_raw_body(request, bodySizeLimit)
	});
}

/**
 * Drains any unconsumed request body once the response has been sent. When a
 * route doesn't read the request body (for example a page route receiving a
 * POST), the unread bytes remain buffered in the socket. On keep-alive
 * connections Node's HTTP parser then reads those leftover bytes as the next
 * request, fails to parse them, and resets the connection — losing any
 * pipelined request. Resuming the request discards the bytes so the connection
 * stays usable.
 *
 * Because `get_raw_body` attaches a `data` listener, Node marks the request as
 * being consumed (`req._consuming`) and skips its own automatic drain, so we
 * have to do it ourselves. The whole remaining body is read and discarded; this
 * is the intended trade-off (keeping the connection reusable) over destroying it.
 * @see https://github.com/sveltejs/kit/issues/14916
 * @see https://github.com/sveltejs/kit/issues/15526
 * @param {import('http').ServerResponse} res
 */
function drain_request(res) {
	const req = res.req;
	if (!req || req.readableEnded || req.destroyed) return;

	// When the body went unread, get_raw_body's `data` listener is still attached
	// and enqueues into a ReadableStream nobody consumes; it pauses the request at
	// the high water mark, so one chunk sits in memory and the rest stays buffered
	// in the socket. Remove only that `data` listener so the resumed stream drops
	// the remaining bytes instead of re-buffering them. The `end` and `error`
	// listeners stay attached so the body's ReadableStream is still closed (or
	// errored) once draining completes, and a consumer that stopped reading
	// mid-body sees a clean end instead of hanging.
	const on_data = body_data_listeners.get(req);
	if (on_data) {
		req.removeListener('data', on_data);
		body_data_listeners.delete(req);
	}

	// Once the response has finished, Node stops tracking the request, so if the
	// connection closes before the body is complete the request is never ended or
	// destroyed. Destroy it ourselves so the body stream is closed and released.
	const socket = req.socket;
	if (req.httpVersionMajor === 1 && socket && !draining.has(req)) {
		draining.add(req);

		if (socket.destroyed) {
			req.destroy();
		} else {
			const on_close = () => {
				if (!req.readableEnded) req.destroy();
			};
			socket.once('close', on_close);
			req.once('end', () => socket.off('close', on_close));
		}
	}

	req.resume();
}

/**
 * @param {import('http').ServerResponse} res
 * @param {Response} response
 * @returns {void}
 */
export function setResponse(res, response) {
	res.once('finish', () => drain_request(res));
	res.once('close', () => drain_request(res));

	for (const [key, value] of response.headers) {
		try {
			res.setHeader(key, key === 'set-cookie' ? response.headers.getSetCookie() : value);
		} catch (error) {
			res.getHeaderNames().forEach((name) => res.removeHeader(name));
			res.writeHead(500).end(String(error));
			return;
		}
	}

	if (!response.body) {
		res.writeHead(response.status);
		res.end();
		return;
	}

	if (response.body.locked) {
		res.writeHead(response.status);
		res.end(
			'Fatal error: Response body is locked. ' +
				"This can happen when the response was already read (for example through 'response.json()' or 'response.text()')."
		);
		return;
	}

	const reader = response.body.getReader();

	if (res.destroyed) {
		void reader.cancel();
		return;
	}

	const cancel = (/** @type {Error|undefined} */ error) => {
		res.off('close', cancel);
		res.off('error', cancel);

		// If the reader has already been interrupted with an error earlier,
		// then it will appear here, it is useless, but it needs to be catch.
		reader.cancel(error).catch(noop);
		if (error) res.destroy(error);
	};

	res.on('close', cancel);
	res.on('error', cancel);

	/** @type {Uint8Array<ArrayBuffer>[]} */
	const buffered = [];

	/** @type {ReturnType<typeof reader.read> | null} */
	let pending = null;

	void probe();

	// a fixed body (a string, buffer or blob, however constructed) settles all its
	// reads before the next macrotask, so it can be measured and sent with a
	// `content-length`; a genuine stream leaves a read pending and only has its
	// headers delayed by a single tick
	async function probe() {
		try {
			/** @type {Promise<undefined>} */
			const deadline = new Promise((fulfil) => setImmediate(() => fulfil(undefined)));

			while (buffered.length < 2) {
				pending = reader.read();
				const result = await Promise.race([pending, deadline]);

				if (!result) break; // deadline hit — treat the body as a stream

				pending = null;

				if (result.done) {
					// a `content-length` next to a `transfer-encoding` would be invalid
					if (!res.hasHeader('content-length') && !res.hasHeader('transfer-encoding')) {
						res.setHeader(
							'content-length',
							buffered.reduce((total, chunk) => total + chunk.byteLength, 0)
						);
					}
					break;
				}

				buffered.push(result.value);
			}

			if (res.destroyed) return;

			res.writeHead(response.status);
			await next();
		} catch (error) {
			if (!res.headersSent) res.writeHead(response.status);
			cancel(error instanceof Error ? error : new Error(String(error)));
		}
	}

	async function next() {
		try {
			for (;;) {
				/** @type {Awaited<ReturnType<typeof reader.read>>} */
				let result;
				if (buffered.length > 0) {
					result = {
						done: false,
						value: /** @type {Uint8Array<ArrayBuffer>} */ (buffered.shift())
					};
				} else if (pending) {
					result = await pending;
					pending = null;
				} else {
					result = await reader.read();
				}

				const { done, value } = result;

				if (done) break;

				if (!res.write(value)) {
					res.once('drain', next);
					return;
				}
			}
			res.end();
		} catch (error) {
			cancel(error instanceof Error ? error : new Error(String(error)));
		}
	}
}

/**
 * Converts a file on disk to a readable stream
 * @param {string} file
 * @returns {ReadableStream}
 * @since 2.4.0
 */
export function createReadableStream(file) {
	return /** @type {ReadableStream} */ (Readable.toWeb(createReadStream(file)));
}
