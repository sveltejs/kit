import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createReadableStream } from '@sveltejs/kit/node';
import { forked } from '../../utils/fork.js';
import * as e from '../../messages/build-errors.js';

export default forked(import.meta.url, generate_fallback);

/**
 * @param {{
 *   manifest_path: string;
 *   env: Record<string, string>
 *   out_dir: string;
 *   origin: string;
 *   assets: string;
 *   base: string;
 *   type: 'shell' | 'error';
 * }} opts
 */
async function generate_fallback({ manifest_path, env, out_dir, origin, assets, base, type }) {
	const server_root = join(out_dir, 'output');

	/** @type {import('types').ServerModule} */
	const { configure } = await import(pathToFileURL(`${server_root}/server/index.js`).href);

	/** @type {import('types').SSRManifest} */
	const manifest = (await import(pathToFileURL(manifest_path).href)).manifest;

	const is_error = type === 'error';

	const { init, respond } = await configure({
		building: true,
		// unlike the shell, the error page runs the root layout's `load`
		prerendering: is_error,
		manifest,
		env,
		read: (file) => createReadableStream(`${server_root}/server/${file}`)
	});
	await init();

	// the real URL isn't known until the page is served
	const url = origin + (is_error ? `${base}/404` : '/[fallback]');

	const response = await respond(new Request(url), {
		getClientAddress: () => {
			e.prerender_client_address();
		},
		prerendering: {
			fallback: type,
			dependencies: new Map(),
			remote_responses: new Map(),
			resolved_route_ids: new Set()
		},
		read: (file) => {
			const dir = file in manifest.server_assets ? `${server_root}/server` : assets;
			return readFileSync(join(dir, file));
		}
	});

	// `error.html` and plain text responses can also have a 404 status, but they don't have this header
	if (is_error ? response.headers.has('x-sveltekit-page') : response.ok) {
		return await response.text();
	}

	e.prerender_fallback_failed(undefined, { stackless: true });
}
