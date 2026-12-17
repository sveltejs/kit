/** @import { Server, ServerInitOptions } from '@sveltejs/kit' */
/** @import { SSRManifest } from 'types' */
import {
	DEV_INLINE_STYLES_ID,
	DEV_REMOTES_ID,
	DEV_REPORT_ERROR_EVENT,
	DEV_RESPONSE_EVENT
} from '../../constants.js';
import {
	create_dev_manifest,
	DEV_REMOTE_EXPORTS,
	get_remote_exports,
	load_styles
} from '../../utils/dev_manifest.js';
import { server_assets } from './dev_assets.js';

// the adapter provides read in this runtime
globalThis.__SVELTEKIT_TRACK__ ??= () => {};

/** @type {ServerInitOptions | undefined} */
let options;

/** @type {{ generated: typeof import('<sveltekit:generated>/manifest-data.js').default, manifest: SSRManifest } | undefined} */
let current;

/**
 * @param {string} root
 * @param {string} file a path relative to the project root
 */
function resolve(root, file) {
	const parts = root.split('/');

	for (const part of file.split('/')) {
		if (part === '..') parts.pop();
		else if (part !== '.') parts.push(part);
	}

	return parts.join('/');
}

/**
 * @param {any} error
 */
function report(error) {
	// message and stack are not enumerable
	import.meta.hot?.send(DEV_REPORT_ERROR_EVENT, {
		...error,
		message: error?.message,
		stack: error?.stack
	});
}

async function get_manifest() {
	// reimport on each request so route changes take effect
	const { default: generated } = await import('<sveltekit:generated>/manifest-data.js');

	if (current?.generated !== generated) {
		const { root } = generated;

		const manifest = create_dev_manifest(generated.data, {
			load: async (file) => {
				try {
					return await import(/* @vite-ignore */ resolve(root, file));
				} catch (error) {
					report(error);
					throw error;
				}
			},
			inline_styles: async (files) => {
				if (files.length === 0) return {};

				const query = files.map((file) => `module=${encodeURIComponent(resolve(root, file))}`);

				/** @type {{ default: Array<[string, string]> }} */
				const { default: stylesheets } = await import(
					/* @vite-ignore */ `${DEV_INLINE_STYLES_ID}?${query.join('&')}`
				);

				return load_styles(stylesheets, (url) => import(/* @vite-ignore */ url));
			},
			server_assets,
			load_remote
		});
		manifest.vite_devtools = generated.vite_devtools;

		current = { generated, manifest };
	}

	const { set_env } = await import('<sveltekit:generated>/env/config.js');
	set_env(options?.env ?? {});
	if (generated.instrumentation) {
		await import(/* @vite-ignore */ resolve(generated.root, generated.instrumentation));
	}
	return current;
}

/** @param {string} hash */
function load_remote(hash) {
	return import(/* @vite-ignore */ `${DEV_REMOTES_ID}${encodeURIComponent(hash)}`);
}

import.meta.hot?.on(DEV_REMOTE_EXPORTS, async ({ hash, reply }) => {
	try {
		// the module may read environment variables before the first request
		await get_manifest();
		const module = await load_remote(hash);
		if (!module.default) throw new Error(`Unknown remote ${hash}`);
		import.meta.hot?.send(reply, { data: [...get_remote_exports(module.default)] });
	} catch (/** @type {any} */ error) {
		import.meta.hot?.send(reply, { error: error?.stack ?? String(error) });
	}
});

/** @type {Server} */
export const server = {
	init(opts) {
		options = opts;
		return Promise.resolve();
	},

	async respond(request, request_options) {
		const env = options?.env ?? {};
		const { generated, manifest } = await get_manifest();

		const { configure, format_response } = await import('./index.js');

		const server = await configure({
			manifest,
			env,
			assets: generated.assets,
			read: options?.read
		});
		await server.init();

		const response = await server.respond(
			request,
			/** @type {import('types').InternalRequestOptions} */ (request_options)
		);
		import.meta.hot?.send(DEV_RESPONSE_EVENT, {
			status: response.status,
			log: await format_response(response.status, request, manifest)
		});
		return response;
	}
};
