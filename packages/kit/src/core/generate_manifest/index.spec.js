import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { generate_manifest } from './index.js';

test('records the type of files and which server assets are public', () => {
	const out_dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-manifest-'));
	fs.mkdirSync(`${out_dir}/server`);
	fs.mkdirSync(`${out_dir}/client`);
	fs.writeFileSync(`${out_dir}/server/data.csv`, '');
	fs.writeFileSync(`${out_dir}/server/private.csv`, '');
	fs.writeFileSync(`${out_dir}/client/data.csv`, '');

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
						'src/hooks.js': {
							file: 'entries/hooks.js',
							isEntry: true,
							assets: ['data.csv', 'private.csv']
						}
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
		expect(manifest).toContain('assets: new Set(["robots.txt","data.csv"])');
	} finally {
		fs.rmSync(out_dir, { recursive: true });
	}
});
