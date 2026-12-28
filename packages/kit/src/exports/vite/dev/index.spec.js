import fs from 'node:fs';
import path from 'node:path';
import * as vite from 'vite';
import { expect, test } from 'vitest';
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
