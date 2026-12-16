/** @import { ServerHooks, SSRManifest } from 'types'; */
import { restore, save } from './dev.js';
import { stream_from_iterable } from '../utils.js';
import { noop } from '../../utils/functions.js';
import {
	has_data_suffix,
	has_resolution_suffix,
	strip_data_suffix,
	strip_resolution_suffix
} from '../../pathname.js';
import {
	get_remote_function,
	has_remote_prefix,
	strip_remote_prefix
} from '../../runtime/server/remote-functions.js';

// using `getBuiltinModule` rather than `import` makes this safe to run in non-Node-compatible environments
const styleText =
	// eslint-disable-next-line n/prefer-global/process
	globalThis.process?.getBuiltinModule?.('node:util')?.styleText ??
	/** @type {(format: unknown, text: string) => string} */ ((_format, text) => text);

const read_implementation_key = Symbol.for('sveltekit.read_implementation');
const manifest_key = Symbol.for('sveltekit.manifest');
const hooks_key = Symbol.for('sveltekit.hooks');

export let read_implementation = /** @type {((path: string) => ReadableStream<any>) | null} */ (
	(__SVELTEKIT_DEV__ && restore(read_implementation_key)) ?? null
);

export let manifest = /** @type {SSRManifest} */ (
	(__SVELTEKIT_DEV__ && restore(manifest_key)) ?? null
);

export let hooks = /** @type {ServerHooks} */ ((__SVELTEKIT_DEV__ && restore(hooks_key)) ?? null);

/**
 * The public `read` may return a promise, the runtime expects a stream
 * @param {NonNullable<import('@sveltejs/kit').ServerInitOptions['read']>} read
 */
export function set_read_implementation(read) {
	read_implementation = (file) => {
		const result = read(file);
		if (result instanceof ReadableStream) return result;

		return stream_from_iterable(
			(async function* () {
				const stream = await result;
				if (stream) yield* stream;
			})()
		);
	};
	if (__SVELTEKIT_DEV__) save(read_implementation_key, read_implementation);
}

/**
 * Reads a file through the adapter, or returns `null` if the adapter cannot read it
 * @param {string} file
 * @returns {Promise<ReadableStream | null>}
 */
export async function try_read(file) {
	if (!read_implementation) return null;
	const reader = read_implementation(file).getReader();

	// a file that does not exist only errors once its stream is read
	const first = await reader.read().catch(noop);
	if (!first || first.done) return null;

	return new ReadableStream({
		start: (controller) => controller.enqueue(first.value),
		async pull(controller) {
			const { done, value } = await reader.read();
			if (done) controller.close();
			else controller.enqueue(value);
		},
		cancel: (reason) => reader.cancel(reason)
	});
}

/**
 *
 * @param {SSRManifest} value
 */
export function set_manifest(value) {
	manifest = value;
	if (__SVELTEKIT_DEV__) save(manifest_key, value);
}

/**
 * The headers of a response for a server asset. Its type is left out when unknown
 * @param {string} file
 */
export function server_asset_headers(file) {
	/** @type {Record<string, string>} */
	const headers = { 'Content-Length': '' + manifest.server_assets[file] };

	const type = manifest.mime_types[file.slice(file.lastIndexOf('.'))];
	if (type) headers['Content-Type'] = type;

	return headers;
}

/**
 * @param {ServerHooks} value
 */
export function set_hooks(value) {
	hooks = value;
	if (__SVELTEKIT_DEV__) save(hooks_key, value);
}

/**
 * @param {number} status
 * @param {Request} request
 * @param {SSRManifest} manifest
 * @returns {Promise<string>}
 */
export async function format_response(status, request, manifest) {
	const url = new URL(request.url);
	const requested = url.href.replace(url.origin, '');

	let log = `${styleText(status < 400 ? ['cyan'] : ['bold', 'red'], `${status}`)} `;

	if (has_data_suffix(url.pathname)) {
		log += `${request.method} `;
		const pathname = strip_data_suffix(url.pathname) || '/';
		log += pathname + styleText('dim', requested.slice(pathname.length));
	} else if (has_resolution_suffix(url.pathname)) {
		log += `${request.method} `;
		const pathname = strip_resolution_suffix(url.pathname) || '/';
		log += pathname + styleText('dim', requested.slice(pathname.length));
	} else if (has_remote_prefix(url)) {
		const id = /** @type {string} */ (strip_remote_prefix(url));
		/** @type {Awaited<ReturnType<typeof get_remote_function>>} */
		let remote;
		try {
			remote = await get_remote_function(id, manifest);
		} catch {
			// fallback to basic logging
		}
		if (remote) {
			const internals = remote.fn.__;
			log += styleText(['bold', 'magenta'], 'ƒ ');
			log += styleText('magenta', `${internals.type.replace('_', '.')} `);
			if (internals.dev_loc) {
				let file_link = internals.dev_loc.file;
				if (internals.dev_loc.line != null) {
					file_link += `#${internals.dev_loc.line}`;
				}
				log += `\u001B]8;;${file_link}\u0007`;
			}
			// internals.name is overwritten when another remote module reexports this function
			log += styleText(['bold'], `${remote.name}()`);
			if (internals.dev_loc) {
				log += '\u001B]8;;\u0007';
			}
			if (url.search) log += ' ' + styleText('dim', url.search);
		} else {
			log += `${request.method} `;
			const [file_hash, name, arg_hash] = id.split('/');
			log += styleText('dim', `${url.pathname.slice(0, -id.length)}${file_hash}/`) + name;
			if (arg_hash) log += styleText('dim', `/${arg_hash}`);
			if (url.search) log += styleText('dim', url.search);
		}
	} else {
		log += `${request.method} ${requested}`;
	}

	return log;
}

export { fix_stack_trace, set_fix_stack_trace } from './sourcemaps.js';
