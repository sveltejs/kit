/** @import { IncomingMessage, ServerResponse } from 'node:http' */
import path from 'node:path';
import { sendFile } from '@sveltejs/kit/node';
import { negotiateEncoding, trailingSlashLocation } from '@sveltejs/adapter-server/runtime';

/**
 * @typedef {(req: IncomingMessage, res: ServerResponse, next: () => void | Promise<void>) => void | Promise<void>} Middleware
 * @typedef {AssetEntry & { type?: string, cache_control?: string }} Asset
 * @typedef {Asset | { location: string }} Entry
 */

/**
 * Splits `req.url` into a decoded pathname and the search string.
 * Decoding follows kit's router: reserved characters such as `%2F` stay
 * encoded. An undecodable pathname is returned as-is, so it misses the
 * asset table and falls through to SvelteKit's 400
 * @param {import('node:http').IncomingMessage} req
 */
function split_url(req) {
	let pathname = /** @type {string} */ (req.url);
	let search = '';

	const query_index = pathname.indexOf('?');
	if (query_index !== -1) {
		search = pathname.slice(query_index);
		pathname = pathname.slice(0, query_index);
	}

	if (pathname.includes('%')) {
		try {
			pathname = pathname.split('%25').map(decodeURI).join('%25');
		} catch {
			// invalid URI
		}
	}

	return { pathname, search };
}

/**
 * Absolute file paths and content types for one table
 * @param {string} dir
 * @param {AssetTable} table
 * @param {Record<string, string>} mime_types
 * @returns {Map<string, Asset>}
 */
function resolve(dir, table, mime_types) {
	/** @type {Map<string, Asset>} */
	const files = new Map();

	for (const [key, entry] of table.entries) {
		let type = mime_types[entry.file.slice(entry.file.lastIndexOf('.'))];
		if (type === 'text/html') type += ';charset=utf-8';
		files.set(key, { ...entry, file: path.join(dir, entry.file), type });
	}

	for (const [alias, key] of table.aliases) {
		files.set(alias, /** @type {Asset} */ (files.get(key)));
	}

	return files;
}

/**
 * One lookup for every request, decided at boot: client assets (immutable below
 * `app_path`), prerendered pages, and a 308 from the non-canonical trailing-slash
 * form of a prerendered path to the canonical one. Client assets win a collision
 * @param {{
 *   dir: string,
 *   base: string,
 *   app_path: string,
 *   mime_types: Record<string, string>,
 *   assets: AssetTable,
 *   prerendered_assets: AssetTable
 * }} opts
 * @returns {Map<string, Entry>}
 */
export function create_file_map({ dir, base, app_path, mime_types, assets, prerendered_assets }) {
	/** @type {Map<string, Entry>} */
	const files = resolve(`${dir}/client${base}`, assets, mime_types);

	const immutable = `/${app_path}/immutable/`;
	for (const [key, asset] of files) {
		if (key.startsWith(immutable)) {
			/** @type {Asset} */ (asset).cache_control = 'public,max-age=31536000,immutable';
		}
	}

	const prerendered = resolve(`${dir}/prerendered${base}`, prerendered_assets, mime_types);
	for (const [key, asset] of prerendered) {
		if (!files.has(key)) files.set(key, asset);
	}

	for (const key of prerendered.keys()) {
		const inverted = key.at(-1) === '/' ? key.slice(0, -1) : key + '/';
		if (inverted && !files.has(inverted)) {
			files.set(inverted, { location: trailingSlashLocation(inverted) });
		}
	}

	return files;
}

/**
 * Serves the closed set of files recorded at adapt time. Everything about a
 * response is decided before the first request, so a request is one map
 * lookup, header negotiation and a stream
 * @param {Map<string, Entry>} files
 * @returns {Middleware}
 */
export function serve_static(files) {
	return (req, res, next) => {
		const { pathname, search } = split_url(req);

		const asset = files.get(pathname);
		if (!asset) return next();

		if (req.method !== 'GET' && req.method !== 'HEAD') {
			res.writeHead(405, { allow: 'GET, HEAD' }).end();
			return;
		}

		if ('location' in asset) {
			res.writeHead(308, { location: asset.location + search }).end();
			return;
		}

		let file = asset.file;
		let size = asset.size;
		let etag = `"${asset.etag}"`;

		/** @type {Record<string, string>} */
		const headers = {};

		if (asset.br || asset.gz) headers.vary = 'Accept-Encoding';
		if (asset.cache_control) headers['cache-control'] = asset.cache_control;

		const variant = negotiateEncoding(req.headers['accept-encoding'], asset);
		if (variant) {
			size = /** @type {number} */ (asset[variant]);
			file += `.${variant}`;
			etag = `"${asset.etag}.${variant}"`;
		}

		sendFile(req, res, {
			file,
			size,
			etag,
			type: asset.type,
			encoding: variant && (variant === 'gz' ? 'gzip' : 'br'),
			headers
		});
	};
}
