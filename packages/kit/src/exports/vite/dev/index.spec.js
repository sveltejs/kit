import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as vite from 'vite';
import { expect, test, vi } from 'vitest';
import { sveltekit } from '../index.js';

test('uses the built-in layout and error page if `root` is not the current directory', async ({
	onTestFinished
}) => {
	// inside the package, so that the app can import `svelte`
	const root = fs.mkdtempSync(path.join(import.meta.dirname, 'app-'));
	onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));

	fs.mkdirSync(path.join(root, 'src/routes'), { recursive: true });
	fs.writeFileSync(path.join(root, 'src/app.html'), '%sveltekit.head%%sveltekit.body%');
	fs.writeFileSync(path.join(root, 'src/routes/+page.svelte'), '<h1>home</h1>');

	const server = await vite.createServer({
		configFile: false,
		root,
		// the default is shared with every other Vite process in this package
		cacheDir: path.join(root, '.vite'),
		logLevel: 'silent',
		plugins: [sveltekit()],
		server: { port: 0 }
	});
	onTestFinished(() => server.close());
	await server.listen();

	const url = server.resolvedUrls?.local[0];

	const page = await fetch(`${url}`);
	expect(await page.text()).toContain('<h1>home</h1>');

	const missing = await fetch(`${url}missing`);
	expect(missing.status).toBe(404);
	expect(await missing.text()).toContain('<h1>404</h1>');
});

test('reuses the dev fetch wrapper across server restarts', async ({ onTestFinished }) => {
	const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'kit-dev-fetch-'));
	onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
	fs.mkdirSync(path.join(root, 'src/routes'), { recursive: true });
	fs.writeFileSync(
		path.join(root, 'src/app.html'),
		'<!doctype html><html><head>%sveltekit.head%</head><body>%sveltekit.body%</body></html>'
	);
	fs.writeFileSync(path.join(root, 'src/routes/+page.svelte'), '<p>test</p>');
	fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');

	const original_fetch = vi.fn(() => Promise.resolve(new Response('ok')));
	const replacement_fetch = vi.fn(() => Promise.resolve(new Response('replacement')));
	vi.stubGlobal('fetch', original_fetch);
	vi.stubGlobal('__SVELTEKIT_TRACK__', globalThis.__SVELTEKIT_TRACK__);
	onTestFinished(() => {
		vi.unstubAllGlobals();
	});

	const wrappers = [];
	for (let i = 0; i < 5; i++) {
		if (i === 3) globalThis.fetch = replacement_fetch;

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
			expect(await response.text()).toBe(i < 3 ? 'ok' : 'replacement');
			expect(() => globalThis.fetch('/relative')).toThrow('Cannot use relative URL');
		} finally {
			await server.close();
		}
	}
	expect(wrappers[0]).not.toBe(original_fetch);
	expect(wrappers[1]).toBe(wrappers[0]);
	expect(wrappers[2]).toBe(wrappers[0]);
	expect(wrappers[3]).not.toBe(wrappers[0]);
	expect(wrappers[3]).not.toBe(replacement_fetch);
	expect(wrappers[4]).toBe(wrappers[3]);
	expect(original_fetch).toHaveBeenCalledTimes(3);
	expect(replacement_fetch).toHaveBeenCalledTimes(2);
});
