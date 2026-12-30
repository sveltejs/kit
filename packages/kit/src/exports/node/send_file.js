/** @import { IncomingMessage, ServerResponse } from 'node:http' */
import { createReadStream, readFile } from 'node:fs';
import { pipeline } from 'node:stream';

// how much of a file a stream reads at a time
const CHUNK_SIZE = 64 * 1024;

/**
 * @typedef {{
 *   file: string;
 *   size: number;
 *   etag: string;
 *   type?: string;
 *   headers?: Record<string, string>;
 * }} FileResponse `headers` are also sent with a 304, so they suit `cache-control` and `vary`
 */

/**
 * Whether an `If-None-Match` value matches `etag`, using weak comparison
 * @param {string | undefined} header
 * @param {string} etag
 */
function etag_matches(header, etag) {
	if (!header) return false;
	if (header.trim() === '*') return true;

	etag = etag.replace(/^W\//, '');
	return header.split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag);
}

/**
 * Answers a request with a file the caller has already looked up
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {FileResponse} response
 */
export function send_file(req, res, { file, size, etag, type, headers }) {
	if (req.method !== 'GET' && req.method !== 'HEAD') {
		res.writeHead(405, { allow: 'GET, HEAD' }).end();
		return;
	}

	/** @type {Record<string, string | number>} */
	const head = { etag };

	// a header that earlier middleware has set wins
	for (const name in headers) {
		if (!res.hasHeader(name)) head[name] = headers[name];
	}

	if (etag_matches(req.headers['if-none-match'], etag)) {
		res.writeHead(304, head).end();
		return;
	}

	head['accept-ranges'] = 'bytes';
	if (type && !res.hasHeader('content-type')) head['content-type'] = type;

	// the bytes to send: all of them, unless a range asks for fewer
	let start = 0;
	let end = size - 1;
	let status = 200;

	// a stale `If-Range` means the client's partial copy is outdated, so it gets the whole file
	const if_range = req.headers['if-range'];
	if (req.method === 'GET' && req.headers.range && (!if_range || if_range === etag)) {
		const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);

		if (match && (match[1] || match[2])) {
			start = match[1] ? parseInt(match[1], 10) : NaN;
			if (match[2]) end = parseInt(match[2], 10);

			if (isNaN(start)) {
				// suffix range: the last `match[2]` bytes
				start = Math.max(size - end, 0);
				end = size - 1;
			} else {
				end = Math.min(end, size - 1);
			}

			if (start >= size || start > end) {
				res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
				return;
			}

			status = 206;
			head['content-range'] = `bytes ${start}-${end}/${size}`;
		}
	}

	head['content-length'] = end - start + 1;
	res.writeHead(status, head);

	if (req.method === 'HEAD') {
		res.end();
		return;
	}

	// the headers are already sent, so a read that fails or comes up short can only drop the connection
	if (size <= CHUNK_SIZE) {
		// a stream would hand over a file this small in one piece too, and costs more to set up than the read
		readFile(file, (error, data) =>
			error || data.length <= end ? res.destroy() : res.end(data.subarray(start, end + 1))
		);
		return;
	}

	// the client can leave before this runs, in which case `close` has already fired
	// (`res.destroyed` does not exist in HTTP/2)
	if (res.destroyed || req.aborted) return;

	// told where to stop, the stream allocates no more than it sends and does not read again to find the end
	const stream = createReadStream(file, { start, end });
	stream.once('end', () => {
		if (stream.bytesRead <= end - start) res.destroy();
	});
	// `@polka/compression` redirects `res.on` and `res.once` to its own stream, which hides `close` from `pipeline`
	res.prependOnceListener('close', () => stream.destroy());
	pipeline(stream, res, () => {});
}
