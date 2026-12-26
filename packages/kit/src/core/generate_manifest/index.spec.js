import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import { generate_manifest } from './index.js';

test('records the type of static assets, server assets and prerendered paths', () => {
	const out_dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-manifest-'));
	fs.mkdirSync(`${out_dir}/server`);
	fs.writeFileSync(`${out_dir}/server/data.csv`, '');

	try {
		const manifest = generate_manifest({
			build_data: /** @type {import('types').BuildData} */ (
				/** @type {unknown} */ ({
					out_dir,
					manifest_data: {
						assets: [{ file: 'robots.txt', type: 'text/plain' }],
						hooks: { client: null, server: null, universal: 'src/hooks.js' },
						nodes: [],
						routes: [],
						params: null
					},
					server_manifest: {
						'src/hooks.js': { file: 'entries/hooks.js', isEntry: true, assets: ['data.csv'] }
					}
				})
			),
			prerendered: ['/favicon.ico', '/about'],
			relative_path: '.',
			routes: [],
			remotes: [],
			root: '.'
		});

		expect(manifest).toContain(
			'mime_types: {".txt":"text/plain",".csv":"text/csv",".ico":"image/x-icon"}'
		);
	} finally {
		fs.rmSync(out_dir, { recursive: true });
	}
});

test('imports the param matchers once', async () => {
	const out_dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-manifest-'));
	fs.mkdirSync(`${out_dir}/server/entries`, { recursive: true });
	fs.writeFileSync(`${out_dir}/server/entries/params.js`, 'export const params = { numeric: {} };');

	try {
		const manifest = generate_manifest({
			build_data: /** @type {import('types').BuildData} */ (
				/** @type {unknown} */ ({
					out_dir,
					manifest_data: {
						assets: [],
						hooks: { client: null, server: null, universal: null },
						nodes: [],
						routes: [{ params: [{ name: 'id', matcher: 'numeric' }] }],
						params: 'src/params.js'
					},
					server_manifest: {}
				})
			),
			prerendered: [],
			relative_path: '.',
			routes: [],
			remotes: [],
			root: '.'
		});

		const file = `${out_dir}/server/manifest.js`;
		fs.writeFileSync(file, `export const manifest = ${manifest};`);

		/** @type {import('types').SSRManifest} */
		const ssr_manifest = (await import(pathToFileURL(file).href)).manifest;

		const { params } = await import(pathToFileURL(`${out_dir}/server/entries/params.js`).href);

		const matchers = ssr_manifest.matchers();
		expect(ssr_manifest.matchers()).toBe(matchers);
		expect(await matchers).toBe(params);
	} finally {
		fs.rmSync(out_dir, { recursive: true });
	}
});
