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
 *   out: string;
 *   origin: string;
 *   assets: string;
 * }} opts
 */
async function generate_fallback({ manifest_path, env, out, origin, assets }) {
	/** @type {import('types').ServerModule} */
	const { configure } = await import(pathToFileURL(`${out}/server/index.js`).href);

	/** @type {import('types').SSRManifest} */
	const manifest = (await import(pathToFileURL(manifest_path).href)).manifest;

	const { init, respond } = await configure({
		building: true,
		manifest,
		env,
		read: (file) => createReadableStream(`${out}/server/${file}`)
	});
	await init();

	const response = await respond(new Request(origin + '/[fallback]'), {
		getClientAddress: () => {
			e.prerender_client_address();
		},
		prerendering: {
			fallback: true,
			dependencies: new Map(),
			remote_responses: new Map(),
			resolved_route_ids: new Set()
		},
		read: (file) => readFileSync(join(assets, file))
	});

	if (response.ok) {
		return await response.text();
	}

	e.prerender_fallback_failed(undefined, { stackless: true });
}
