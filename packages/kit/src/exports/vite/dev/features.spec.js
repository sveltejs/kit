import fs from 'node:fs';
import path from 'node:path';
import * as vite from 'vite';
import { expect, test } from 'vitest';
import { sveltekit } from '../index.js';

test('checks if the adapter supports `read` for the current route', async ({ onTestFinished }) => {
	// inside the package, so that the app can import `svelte`
	const root = fs.mkdtempSync(path.join(import.meta.dirname, 'app-'));
	onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));

	/**
	 * @param {string} file
	 * @param {string} contents
	 */
	const write = (file, contents) => {
		const filename = path.join(root, 'src', file);
		fs.mkdirSync(path.dirname(filename), { recursive: true });
		fs.writeFileSync(filename, contents);
	};

	/** @param {string} options */
	const endpoint = (options) => `
		import { read } from '$app/server';
		${options}
		export async function GET({ url, fetch }) {
			// the current route has to be known after an await
			await new Promise((fulfil) => setTimeout(fulfil));
			const nested = url.searchParams.get('fetch');
			if (nested) return new Response(await (await fetch(nested)).text());
			try {
				return new Response(await read('data:text/plain,contents').text());
			} catch (e) {
				return new Response(e.message);
			}
		}`;

	write('app.html', '%sveltekit.head%%sveltekit.body%');
	write('routes/unsupported/+server.js', endpoint(''));
	write('routes/supported/+server.js', endpoint('export const config = { read: true };'));
	write('routes/prerendered/+server.js', endpoint('export const prerender = true;'));

	const server = await vite.createServer({
		configFile: false,
		root,
		// the default is shared with every other Vite process in this package
		cacheDir: path.join(root, '.vite'),
		logLevel: 'silent',
		plugins: [
			sveltekit({
				adapter: {
					name: 'test-adapter',
					adapt() {},
					supports: { read: ({ config }) => config.read === true }
				}
			})
		],
		server: { port: 0 }
	});
	onTestFinished(() => server.close());
	await server.listen();

	/** @param {string} pathname */
	const get = async (pathname) =>
		(await fetch(new URL(pathname, server.resolvedUrls?.local[0]))).text();

	const [unsupported, supported, prerendered] = await Promise.all([
		get('/unsupported'),
		get('/supported'),
		get('/prerendered')
	]);
	expect(unsupported).toContain('adapter_read_unsupported');
	expect(unsupported).toContain('/unsupported');
	expect(supported).toBe('contents');
	expect(prerendered).toBe('contents');

	// a request made during another one uses its own route
	expect(await get('/unsupported?fetch=/supported')).toBe('contents');
	expect(await get('/unsupported?fetch=/prerendered')).toBe('contents');
	expect(await get('/supported?fetch=/unsupported')).toContain('adapter_read_unsupported');
});
