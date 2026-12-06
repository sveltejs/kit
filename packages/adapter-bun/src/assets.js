/** @import { Serve as BunServe } from 'bun' */
import {
	app_dir,
	assets,
	base,
	dir,
	embed,
	redirects,
	server_assets as server_files
} from '#@sveltejs/adapter-bun';
import fs from 'node:fs';
import path from 'node:path';
import { negotiateEncoding, trailingSlashLocation } from '@sveltejs/adapter-server/runtime';

/**
 * @typedef {(request: Request) => Response} Serve
 * @typedef {{ hash: string, size: number, mtime: number, br?: boolean, gz?: boolean }} AssetMeta
 */

const CONTENT_ENCODING = { br: 'br', gz: 'gzip' };

// on Linux, Bun sends a file of 1 MiB or more with sendfile, which costs less than answering from memory
const MAX_FILE_SIZE = 1024 * 1024;

// how much more the server reads into memory. An executable already holds its embedded files there
let memory = embed ? 0 : 64 * MAX_FILE_SIZE;

/**
 * Embedded assets are imported by identity path; on-disk assets live under the
 * output directory next to the hand-off module.
 * @param {string} subdir
 * @param {string} filename
 */
function resolve_file(subdir, filename) {
	return embed ? filename : path.resolve(dir, subdir, filename);
}

/**
 * An encoded slash is not a path separator, and an undecodable pathname is looked up as sent
 * @param {string} pathname
 */
function decode(pathname) {
	if (!pathname.includes('%')) return pathname;
	try {
		return decodeURIComponent(pathname.replace(/%2f/gi, '%252F'));
	} catch {
		return pathname;
	}
}

/**
 * If-None-Match takes precedence over If-Modified-Since (RFC 9110 §13.1.3);
 * dates compare at whole-second precision because HTTP dates have none finer.
 * @param {Request} request
 * @param {string} etag
 * @param {number} mtime
 * @returns {boolean}
 */
function is_fresh(request, etag, mtime) {
	const header = request.headers.get('if-none-match');
	if (header !== null) {
		if (header === etag) return true;
		for (const value of header.split(',')) {
			const tag = value.trim();
			if (tag === etag || tag === '*' || tag === `W/${etag}`) return true;
		}
		return false;
	}

	const since = request.headers.get('if-modified-since');
	if (since === null) return false;
	const time = Date.parse(since);
	return Number.isFinite(time) && Math.trunc(mtime / 1000) <= Math.trunc(time / 1000);
}

/**
 * Serves one file with its build-time validator and precompressed variants. Everything
 * that does not depend on the request is created once, here, including the `Headers`
 * (Bun copies them into each response).
 * @param {string} file
 * @param {AssetMeta} meta
 * @param {boolean} [immutable]
 * @returns {{ serve: Serve, native?: Response }}
 */
function file_entry(file, meta, immutable = false) {
	const source = Bun.file(file);
	const compressed = Boolean(meta.br || meta.gz);
	const held = meta.size < MAX_FILE_SIZE && memory > 0;

	/** @type {Record<string, string>} */
	const base_headers = {
		'content-type': source.type,
		'last-modified': new Date(meta.mtime).toUTCString()
	};
	if (immutable) base_headers['cache-control'] = 'public,max-age=31536000,immutable';
	if (compressed) base_headers['vary'] = 'accept-encoding';

	/** @param {'br' | 'gz'} [encoding] */
	const variant = (encoding) => {
		const etag = encoding ? `"${meta.hash}-${encoding}"` : `"${meta.hash}"`;
		const headers = { ...base_headers, etag };

		const path = encoding ? `${file}.${encoding}` : file;
		/** @type {Blob} */
		let body = encoding ? Bun.file(path) : source;

		if (held) {
			try {
				body = new Blob([fs.readFileSync(path)]);
				memory -= body.size;
			} catch {
				// a file that cannot be read stays on disk, where only a request for it fails
			}
		}

		return {
			etag,
			not_modified: { status: 304, headers: new Headers(headers) },
			body,
			ok: {
				headers: new Headers(
					encoding ? { ...headers, 'content-encoding': CONTENT_ENCODING[encoding] } : headers
				)
			}
		};
	};

	const identity = variant();
	const encoded = {
		br: meta.br ? variant('br') : undefined,
		gz: meta.gz ? variant('gz') : undefined
	};

	/** @type {Serve} */
	const serve = (request) => {
		// ranges apply to the identity representation
		const encoding =
			compressed && request.headers.get('range') === null
				? negotiateEncoding(request.headers.get('accept-encoding'), meta)
				: undefined;
		const { etag, not_modified, body, ok } = (encoding && encoded[encoding]) || identity;

		if (is_fresh(request, etag, meta.mtime)) return new Response(null, not_modified);

		// Bun takes a range out of a file, not out of memory
		const ranged = held && !encoding && request.headers.get('range') !== null;
		return new Response(ranged ? source : body, ok);
	};

	// Given the validators as headers, a Bun file route answers conditional requests, HEAD and
	// Range without calling into JavaScript. It opens the file before checking them though, which
	// makes its 304 slower than `serve`'s, so only files that are never revalidated use it.
	// A route that answers from memory ignores Range, so a held file keeps `serve`
	const native = immutable && !compressed && !held ? new Response(source, identity.ok) : undefined;

	return { serve, native };
}

/** @type {Map<string, Serve>} */
const lookup = new Map();

/** @type {BunServe.Routes<undefined, string>} */
export const routes = {};

// Bun matches route keys against the raw request path, and these are the paths user agents never re-encode
const UNRESERVED_PATH = /^[\w\-./~]+$/;

/**
 * The first entry for a pathname wins: files arrive sorted, so an exact file precedes the
 * aliases derived from it, in sirv's lookup order.
 * @param {string} pathname
 * @param {{ serve: Serve, native?: Response }} entry
 */
function add(pathname, { serve, native }) {
	if (lookup.has(pathname)) return;
	lookup.set(pathname, serve);
	if (UNRESERVED_PATH.test(pathname)) routes[pathname] = { GET: native ?? serve };
}

/**
 * Redirects the non-canonical trailing-slash form of a prerendered page to the canonical one,
 * spelled the way the client sent it.
 * @param {Request} request
 */
function redirect_to_canonical(request) {
	const { pathname, search } = new URL(request.url);
	return new Response(null, {
		status: 308,
		headers: { location: trailingSlashLocation(pathname) + search }
	});
}

for (const [kind, url, filename, meta] of assets) {
	if (kind === 'prerendered_page') {
		// url already contains base, with reserved characters kept percent-encoded
		const pathname = decode(url);
		add(pathname, file_entry(resolve_file('prerendered', filename), meta));

		const inverted = pathname.endsWith('/') ? pathname.slice(0, -1) : `${pathname}/`;
		if (inverted) add(inverted, { serve: redirect_to_canonical });
		continue;
	}

	const pathname = path.posix.join(base, url);

	if (kind === 'prerendered_asset') {
		add(decode(pathname), file_entry(resolve_file('prerendered', filename), meta));
		continue;
	}

	const entry = file_entry(
		resolve_file('client', filename),
		meta,
		url.startsWith(`${app_dir}/immutable/`)
	);
	add(pathname, entry);

	// sirv also serves `dir/index.html` at `dir/` and `dir`, and `page.html` at `page`
	if (pathname.endsWith('/index.html')) {
		const directory = pathname.slice(0, -'index.html'.length);
		add(directory, entry);
		if (directory !== '/') add(directory.slice(0, -1), entry);
	} else if (pathname.endsWith('.html')) {
		add(pathname.slice(0, -'.html'.length), entry);
	}
}

for (const [url, status, location] of redirects) {
	// url already contains base
	const init = { status, headers: { location } };
	add(decode(url), { serve: () => new Response(null, init), native: new Response(null, init) });
}

/**
 * Catches the requests `routes` cannot: looked up by decoded pathname, so every
 * percent-encoding of a path finds its file. Other methods continue to SvelteKit.
 * @param {Request} request
 * @param {URL} url
 * @returns {Response | undefined}
 */
export function serve_static(request, url) {
	if (request.method !== 'GET' && request.method !== 'HEAD') return;
	return lookup.get(decode(url.pathname))?.(request);
}

export const server_assets = new Map(
	server_files.map(([file, embedded = file]) => [file, Bun.file(resolve_file('client', embedded))])
);
