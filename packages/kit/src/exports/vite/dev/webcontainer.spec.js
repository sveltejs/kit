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

		/** @type {Record<string, string>} */
		const files = {
			'app.html': '%sveltekit.head%%sveltekit.body%',
			'hooks.server.js': `
			export async function handle({ event, resolve }) {
				const response = await resolve(event);
				if (event.isSubRequest) return response;
				// give a batch that was scheduled during the render time to run
				await new Promise((fulfil) => setTimeout(fulfil, 10));
				await fetch('data:,');
				const message = await fetch('/relative').catch((e) => e.message);
				response.headers.set('x-fetch-error', message.split('\\n')[0]);
				return response;
			}`,
			'routes/data.remote.js': `
			import { getRequestEvent, query } from '$app/server';
			export const get = query(() => 'data');
			export const get_nested = query(async () =>
				(await getRequestEvent().fetch('/endpoint')).text()
			);
			export const get_batch = query.batch('unchecked', () => (id) => id);`,
			'routes/endpoint/+server.js': `export const GET = () => new Response('data');`,
			'routes/+page.svelte': '<h1>home</h1>',
			'routes/batch/+page.svelte': `
			<script>
				import { get_batch } from '../data.remote.js';
			</script>
			<h1>loading: {get_batch(1).loading}</h1>`
		};

		for (const name of ['get', 'get_nested']) {
			files[`routes/${name}/+page.svelte`] = `
			<script>
				import { ${name} } from '../data.remote.js';
				const data = await ${name}();
			</script>
			{#await fetch('/' + data)}pending{/await}`;
		}

		for (const file in files) {
			const filename = path.join(root, 'src', file);
			fs.mkdirSync(path.dirname(filename), { recursive: true });
			fs.writeFileSync(filename, files[file]);
		}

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
		for (const pathname of ['', 'batch']) {
			const response = await fetch(url + pathname);
			expect({ body: await response.text(), errors: error.mock.calls }).toEqual({
				body: expect.stringContaining('<h1>'),
				errors: []
			});
			expect(response.headers.get('x-fetch-error')).toBe('fetch_relative_url');
			expect(warn).not.toHaveBeenCalled();
		}

		// a component is still a component after it called a remote function
		for (const pathname of ['get', 'get_nested']) {
			error.mockClear();
			const response = await fetch(url + pathname);
			expect(response.status).toBe(500);
			expect(error.mock.calls).toHaveLength(1);
			expect(String(error.mock.calls[0][0])).toContain('ssr_fetch_relative_url');
			expect(String(error.mock.calls[0][0])).toContain('`/data`');
		}
	}
);
