/** @import { IncomingMessage, ServerResponse } from 'node:http' */
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream';

/**
 * @typedef {{
 *   file: string;
 *   size: number;
 *   etag: string;
 *   type?: string;
 *   encoding?: string;
 *   headers?: Record<string, string>;
 * }} FileResponse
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
 * Responds to a `GET` or `HEAD` request with a file, honouring `If-None-Match`, `Range` and `If-Range`.
 * Any other method gets a 405.
 *
 * `headers` are also sent with a 304, which makes them the place for `cache-control` and `vary`.
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {FileResponse} response
 * @returns {void}
 * @since 3.6.0
 */
export function send_file(req, res, { file, size, etag, type, encoding, headers }) {
	if (req.method !== 'GET' && req.method !== 'HEAD') {
		res.writeHead(405, { allow: 'GET, HEAD' }).end();
		return;
	}

	/** @type {Record<string, string | number>} */
	const head = { ...headers, etag };

	if (etag_matches(req.headers['if-none-match'], etag)) {
		res.writeHead(304, head).end();
		return;
	}

	head['content-length'] = size;
	head['accept-ranges'] = 'bytes';
	if (type) head['content-type'] = type;
	if (encoding) head['content-encoding'] = encoding;

	// told where the file ends, the read allocates no more than that and does not read again to find the end
	const range = { start: 0, end: Math.max(size - 1, 0) };
	let status = 200;

	// a stale `If-Range` means the client's partial copy is outdated, so it gets the whole file
	const if_range = req.headers['if-range'];
	if (req.method === 'GET' && req.headers.range && (!if_range || if_range === etag)) {
		const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);

		if (match && (match[1] || match[2])) {
			let start = match[1] ? parseInt(match[1], 10) : NaN;
			let end = match[2] ? parseInt(match[2], 10) : size - 1;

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
			head['content-length'] = end - start + 1;
			range.start = start;
			range.end = end;
		}
	}

	res.writeHead(status, head);

	if (req.method === 'HEAD') {
		res.end();
		return;
	}

	// the headers are already sent, so a failed read can only drop the connection
	pipeline(createReadStream(file, range), res, () => {});
}
