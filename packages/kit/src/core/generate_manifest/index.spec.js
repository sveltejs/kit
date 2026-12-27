import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

test('generates the same manifest regardless of the order in which remotes were discovered', () => {
	const remotes = [
		{ hash: 'c', file: 'src/a.remote.js' },
		{ hash: 'a', file: 'src/b.remote.js' },
		{ hash: 'b', file: 'src/c.remote.js' }
	];

	/** @param {import('types').RemoteChunk[]} remotes */
	const generate = (remotes) =>
		generate_manifest({
			build_data: /** @type {import('types').BuildData} */ (
				/** @type {unknown} */ ({
					manifest_data: {
						assets: [],
						hooks: { client: null, server: null, universal: null },
						nodes: [],
						routes: [],
						params: null
					},
					server_manifest: {}
				})
			),
			prerendered: [],
			relative_path: '.',
			routes: [],
			remotes,
			root: '.'
		});

	expect(generate(remotes.toReversed())).toBe(generate(remotes));
});
