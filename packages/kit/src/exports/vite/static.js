/** @import { NextHandleFunction } from 'connect' */
/** @import { Stats } from 'node:fs' */
/** @import { IncomingMessage, ServerResponse } from 'node:http' */
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { walk } from '../../utils/filesystem.js';
import { lookup } from '../../utils/mime.js';

/**
 * Serve a snapshot of a preview output directory. Dev chooses the file on each request instead.
 * @param {string} dir
 * @param {{ etag?: boolean, cache_control?: string, immutable_prefix?: string }} options
 * @returns {NextHandleFunction}
 */
export function serve_static(dir, options) {
	/** @type {Map<string, { file: string, stats: Stats }>} */
	const files = new Map();
	if (fs.existsSync(dir)) {
		for (const name of walk(dir)) {
			// Keep the same dotfile exclusions and .well-known exception as sirv.
			if (!/\.well-known[\\+/]/.test(name) && /(^\.|[\\+|/+]\.)/.test(name)) continue;
			const file = path.join(dir, name);
			files.set('/' + name.normalize().replace(/\\+/g, '/'), { file, stats: fs.statSync(file) });
		}
	}

	return (req, res, next) => {
		let pathname = req.url ?? '';
		const suffix = pathname.slice(1).search(/[?#]/);
		if (suffix !== -1) pathname = pathname.slice(0, suffix + 1);
		try {
			pathname = decodeURI(pathname);
		} catch {
			// Leave malformed escapes as-is, as in the original lookup.
		}

		const name = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
		// Match sirv's order: exact file and index first, then the same pair for each extension.
		for (const extension of ['', '.html', '.htm']) {
			const entry = files.get(name + extension) ?? files.get(`${name}/index${extension}`);
			if (!entry) continue;

			if (options.immutable_prefix && pathname.startsWith(options.immutable_prefix)) {
				res.setHeader('cache-control', 'public,max-age=31536000,immutable');
			}
			return serve_file(req, res, entry.file, entry.stats, options);
		}

		next();
	};
}

/**
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {string} file
 * @param {Stats} stats
 * @param {{ etag?: boolean, cache_control?: string }} options
 */
export function serve_file(req, res, file, stats, { etag, cache_control }) {
	const { size, mtime } = stats;
	if (cache_control && !res.getHeader('cache-control'))
		res.setHeader('cache-control', cache_control);

	if (etag) {
		const tag = `"${size}-${mtime.getTime()}"`;
		if (!res.getHeader('etag')) res.setHeader('etag', `W/${tag}`);
		if (etag_matches(req.headers['if-none-match'], tag)) {
			res.statusCode = req.method === 'GET' || req.method === 'HEAD' ? 304 : 412;
			res.end();
			return;
		}
	}

	// Like adapter-node, only process ranges on GET and after evaluating If-None-Match.
	// Preview and dev do not provide a strong validator that could satisfy If-Range.
	const range =
		req.method === 'GET' && req.headers.range && !req.headers['if-range']
			? parse_range(req.headers.range, size)
			: undefined;
	if (range === null) {
		res.setHeader('content-range', `bytes */${size}`);
		res.statusCode = 416;
		res.end();
		return;
	}

	const encoding = file.endsWith('.br') ? 'br' : file.endsWith('.gz') ? 'gzip' : undefined;
	const type = lookup(encoding ? file.slice(0, -3) : file);
	if (typeof type === 'string' && !res.getHeader('content-type')) {
		res.setHeader('content-type', type === 'text/html' ? 'text/html;charset=utf-8' : type);
	}
	if (encoding && !res.getHeader('content-encoding')) res.setHeader('content-encoding', encoding);
	if (!res.getHeader('last-modified')) res.setHeader('last-modified', mtime.toUTCString());

	if (range) {
		const { start, end } = range;
		res.statusCode = 206;
		res.setHeader('content-range', `bytes ${start}-${end}/${size}`);
		res.setHeader('content-length', end - start + 1);
		res.setHeader('accept-ranges', 'bytes');
	} else {
		res.statusCode = 200;
		if (!res.getHeader('content-length')) res.setHeader('content-length', size);
	}

	if (req.method === 'HEAD') {
		res.end();
		return;
	}

	// A response that fails mid-stream cannot be recovered. Also close the file on disconnect.
	pipeline(fs.createReadStream(file, range), res, () => {});
}

/**
 * @param {string | undefined} header
 * @param {string} tag Unprefixed ETag, for weak comparison
 */
function etag_matches(header, tag) {
	return (
		header?.trim() === '*' ||
		header?.split(',').some((value) => value.trim().replace(/^W\//, '') === tag)
	);
}

/**
 * @param {string} header
 * @param {number} size
 * @returns {{ start: number, end: number } | null | undefined} Null for an unsatisfiable range;
 * undefined if the header is ignored (malformed or unsupported, e.g. multiple ranges).
 */
function parse_range(header, size) {
	const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
	if (!match || (!match[1] && !match[2])) return;

	const start = match[1] ? Number(match[1]) : Math.max(size - Number(match[2]), 0);
	const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
	return start <= end ? { start, end } : null;
}
