import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import * as vite from 'vite';
import { expect, test, vi } from 'vitest';

test('stops the render `fetch` diagnostics after a render in webcontainers', async ({
	onTestFinished
}) => {
	// has to be set before anything imports `constants.js`
	Object.defineProperty(process.versions, 'webcontainer', { value: '1.0.0', configurable: true });
	onTestFinished(() => void Reflect.deleteProperty(process.versions, 'webcontainer'));
	const { sveltekit } = await import('../index.js');

	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	onTestFinished(() => warn.mockRestore());

	// inside the package, so that the app can import `svelte`
	const root = fs.mkdtempSync(path.join(import.meta.dirname, 'app-'));
	onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));

	fs.mkdirSync(path.join(root, 'src/routes'), { recursive: true });
	fs.writeFileSync(path.join(root, 'src/app.html'), '%sveltekit.head%%sveltekit.body%');
	fs.writeFileSync(path.join(root, 'src/routes/+page.svelte'), '<h1>home</h1>');
	fs.writeFileSync(
		path.join(root, 'src/hooks.server.js'),
		`export async function handle({ event, resolve }) {
			const response = await resolve(event);
			await fetch('data:,');
			const message = await fetch('/relative').catch((e) => e.message);
			response.headers.set('x-fetch-error', message.split('\\n')[0]);
			return response;
		}`
	);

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

	const response = await fetch(`${server.resolvedUrls?.local[0]}`);
	expect(await response.text()).toContain('<h1>home</h1>');
	expect(response.headers.get('x-fetch-error')).toBe('fetch_relative_url');
	expect(warn).not.toHaveBeenCalled();
});
