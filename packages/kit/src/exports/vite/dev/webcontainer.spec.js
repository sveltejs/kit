import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import * as vite from 'vite';
import { expect, test, vi } from 'vitest';

test(
	'only applies the render `fetch` diagnostics to components in webcontainers',
	{ timeout: 20_000 },
	async ({ onTestFinished }) => {
		// has to be set before anything imports `constants.js`
		Object.defineProperty(process.versions, 'webcontainer', { value: '1.0.0', configurable: true });
		onTestFinished(() => void Reflect.deleteProperty(process.versions, 'webcontainer'));
		const { sveltekit } = await import('../index.js');

		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		onTestFinished(() => {
			warn.mockRestore();
			error.mockRestore();
		});

		// inside the package, so that the app can import `svelte`
		const root = fs.mkdtempSync(path.join(import.meta.dirname, 'app-'));
		onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));

		fs.mkdirSync(path.join(root, 'src/routes/remote'), { recursive: true });
		fs.writeFileSync(path.join(root, 'src/app.html'), '%sveltekit.head%%sveltekit.body%');
		fs.writeFileSync(path.join(root, 'src/routes/+page.svelte'), '<h1>home</h1>');
		fs.writeFileSync(
			path.join(root, 'src/routes/remote/data.remote.js'),
			`import { query } from '$app/server';
		export const get = query(() => 'data');`
		);
		fs.writeFileSync(
			path.join(root, 'src/routes/remote/+page.svelte'),
			`<script>
			import { get } from './data.remote.js';
			const data = await get();
		</script>
		{#await fetch('/' + data)}pending{/await}`
		);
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
			plugins: [
				sveltekit({
					compilerOptions: { experimental: { async: true } },
					experimental: { remoteFunctions: true }
				})
			],
			server: { port: 0 }
		});
		onTestFinished(() => server.close());
		await server.listen();

		const url = `${server.resolvedUrls?.local[0]}`;

		// code that runs after a render is not a component
		const home = await fetch(url);
		expect({ body: await home.text(), errors: error.mock.calls }).toEqual({
			body: expect.stringContaining('<h1>home</h1>'),
			errors: []
		});
		expect(home.headers.get('x-fetch-error')).toBe('fetch_relative_url');
		expect(warn).not.toHaveBeenCalled();

		// a component is still a component after it called a remote function
		const remote = await fetch(url + 'remote');
		expect(remote.status).toBe(500);
		expect(String(error.mock.calls[0][0])).toContain('ssr_fetch_relative_url');
	}
);
