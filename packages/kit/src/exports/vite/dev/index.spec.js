import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import * as vite from 'vite';
import { sveltekit } from '../index.js';

test('reuses the dev fetch wrapper across server restarts', async () => {
	const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'kit-dev-fetch-'));
	onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
	fs.mkdirSync(path.join(root, 'src/routes'), { recursive: true });
	fs.writeFileSync(
		path.join(root, 'src/app.html'),
		'<!doctype html><html><head>%sveltekit.head%</head><body>%sveltekit.body%</body></html>'
	);
	fs.writeFileSync(path.join(root, 'src/routes/+page.svelte'), '<p>test</p>');
	fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');

	const key = Symbol.for('sveltekit.vite_dev_fetch');
	const original_fetch = vi.fn(() => Promise.resolve(new Response('ok')));
	vi.stubGlobal('fetch', original_fetch);
	vi.stubGlobal('__SVELTEKIT_TRACK__', globalThis.__SVELTEKIT_TRACK__);
	vi.stubGlobal(key, undefined);
	onTestFinished(() => {
		vi.unstubAllGlobals();
	});

	const wrappers = [];
	for (let i = 0; i < 3; i++) {
		const server = await vite.createServer({
			configFile: false,
			root,
			logLevel: 'silent',
			plugins: [sveltekit()],
			server: { port: 0, watch: null },
			optimizeDeps: { noDiscovery: true, include: [] }
		});
		try {
			wrappers.push(globalThis.fetch);
			const response = await globalThis.fetch('https://example.test/');
			expect(await response.text()).toBe('ok');
			expect(() => globalThis.fetch('/relative')).toThrow('Cannot use relative URL');
		} finally {
			await server.close();
		}
	}
	expect(wrappers[0]).not.toBe(original_fetch);
	expect(wrappers[1]).toBe(wrappers[0]);
	expect(wrappers[2]).toBe(wrappers[0]);
	expect(original_fetch).toHaveBeenCalledTimes(3);
});
