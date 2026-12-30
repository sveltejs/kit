import fs from 'node:fs';
import path from 'node:path';
import * as vite from 'vite';
import { expect, test, vi } from 'vitest';
import { sveltekit } from '../index.js';

/**
 * @param {(fn: () => any) => void} onTestFinished
 * @param {Record<string, string>} files the contents of `src/routes`
 * @param {Parameters<typeof sveltekit>[0]} [config]
 */
async function create_server(onTestFinished, files, config) {
	// inside the package, so that the app can import `svelte`
	const root = fs.mkdtempSync(path.join(import.meta.dirname, 'app-'));
	onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));

	fs.mkdirSync(path.join(root, 'src/routes'), { recursive: true });
	fs.writeFileSync(path.join(root, 'src/app.html'), '%sveltekit.head%%sveltekit.body%');

	for (const file in files) {
		const filename = path.join(root, 'src/routes', file);
		fs.mkdirSync(path.dirname(filename), { recursive: true });
		fs.writeFileSync(filename, files[file]);
	}

	const server = await vite.createServer({
		configFile: false,
		root,
		// the default is shared with every other Vite process in this package
		cacheDir: path.join(root, '.vite'),
		logLevel: 'silent',
		plugins: [sveltekit(config)],
		server: { port: 0 }
	});
	onTestFinished(() => server.close());
	await server.listen();

	return server;
}

test('uses the built-in layout and error page if `root` is not the current directory', async ({
	onTestFinished
}) => {
	const server = await create_server(onTestFinished, { '+page.svelte': '<h1>home</h1>' });
	const url = server.resolvedUrls?.local[0];

	const page = await fetch(`${url}`);
	expect(await page.text()).toContain('<h1>home</h1>');

	const missing = await fetch(`${url}missing`);
	expect(missing.status).toBe(404);
	expect(await missing.text()).toContain('<h1>404</h1>');
});

test('does not wrap `fetch` again when the server restarts', async ({ onTestFinished }) => {
	const original = globalThis.fetch;
	const server = await create_server(onTestFinished, { '+page.svelte': '<h1>home</h1>' });
	expect(globalThis.fetch).toBe(original);

	await fetch(`${server.resolvedUrls?.local[0]}`);
	const wrapped = globalThis.fetch;

	await server.restart();
	expect(globalThis.fetch).toBe(wrapped);
});

test('only applies the render `fetch` diagnostics to code that is rendering', async ({
	onTestFinished
}) => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	const error = vi.spyOn(console, 'error').mockImplementation(() => {});

	/** @type {Record<string, { started: PromiseWithResolvers<void>, finish: PromiseWithResolvers<void> }>} */
	const renders = {};
	for (const id of ['a', 'b']) {
		renders[id] = { started: Promise.withResolvers(), finish: Promise.withResolvers() };
	}
	/** @type {PromiseWithResolvers<string>} */
	const timer = Promise.withResolvers();
	vi.stubGlobal('renders', { ...renders, timer });

	onTestFinished(() => {
		warn.mockRestore();
		error.mockRestore();
		vi.unstubAllGlobals();
	});

	const attempt = `
		async function attempt(url) {
			let promise;
			try {
				promise = fetch(url);
			} catch (e) {
				return 'threw ' + e.message;
			}
			return promise.then((r) => r.text(), (e) => 'rejected ' + e.message);
		}`;

	const server = await create_server(
		onTestFinished,
		{
			'ok/+server.js': `export const GET = () => new Response('ok');`,
			'slow/[id]/+page.svelte': `
				<script>
					let { params } = $props();
					const render = globalThis.renders[params.id];
					render.started.resolve();
					await render.finish.promise;
				</script>`,
			'load/+server.js': `${attempt}
				export const GET = async ({ url }) =>
					new Response([await attempt('/ok'), await attempt(url.origin + '/ok')].join('\\n'));`,
			'await-block/+page.svelte': `{#await fetch('/ok')}pending{/await}`,
			'eager/+page.svelte': `
				<script>
					import { page } from '$app/state';
					fetch(page.url.origin + '/ok').catch(() => {});
					fetch(page.url.origin + '/ok').catch(() => {});
				</script>`,
			'timer/+page.svelte': `
				<script>
					setTimeout(() => {
						fetch('/ok').catch((e) => globalThis.renders.timer.resolve(e.message));
					}, 10);
				</script>`,
			'remote/data.remote.js': `
				import { query } from '$app/server';
				${attempt}
				export const get = query(() => attempt('/ok'));`,
			'remote/+page.svelte': `
				<script>
					import { get } from './data.remote.js';
				</script>
				{await get()}`
		},
		{
			compilerOptions: { experimental: { async: true } },
			experimental: { remoteFunctions: true }
		}
	);

	const url = `${server.resolvedUrls?.local[0]}`;
	/** @param {string} pathname */
	const get = async (pathname) => {
		const response = await fetch(url + pathname);
		return { status: response.status, text: await response.text() };
	};

	await get('ok');
	const wrapped = globalThis.fetch;

	// another request is not affected by a page that is still rendering
	const a = get('slow/a');
	await renders.a.started.promise;
	const { text } = await get('load');
	expect(text).toMatch(/^rejected fetch_relative_url\n/);
	expect(text).toMatch(/\nok$/);
	expect(warn).not.toHaveBeenCalled();

	// renders that overlap leave the global alone
	const b = get('slow/b');
	await renders.b.started.promise;
	renders.a.finish.resolve();
	await a;
	renders.b.finish.resolve();
	await b;
	expect(globalThis.fetch).toBe(wrapped);

	// components can't call `fetch` with a relative URL, even if the promise is ignored
	expect((await get('await-block')).status).toBe(500);

	// code that a component runs after its render must be able to catch the error
	await get('timer');
	expect(await timer.promise).toMatch(/^fetch_relative_url/);
	expect(warn).not.toHaveBeenCalled();

	// remote functions can, via `event.fetch`
	expect((await get('remote')).text).toContain('rejected fetch_relative_url');
	expect(warn).not.toHaveBeenCalled();

	// components are warned once per render
	await get('eager');
	expect(warn).toHaveBeenCalledTimes(1);
	expect(warn.mock.calls[0][0]).toContain('ssr_fetch_eager');
	await get('eager');
	expect(warn).toHaveBeenCalledTimes(2);
});
