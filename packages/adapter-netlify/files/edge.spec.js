import { AsyncLocalStorage } from 'node:async_hooks';
import { afterEach, expect, test, vi } from 'vitest';
import { init } from './edge.js';

/** @import { Context } from '@netlify/edge-functions' */

afterEach(() => {
	vi.unstubAllGlobals();
});

test('reads assets from the base path of the requested domain', async () => {
	/** @type {AsyncLocalStorage<Context>} */
	const contexts = new AsyncLocalStorage();
	vi.stubGlobal('BASE_PATH', '/base');
	vi.stubGlobal('Deno', { env: { toObject: () => ({}) } });
	vi.stubGlobal('Netlify', {
		get context() {
			return contexts.getStore() ?? null;
		}
	});
	vi.stubGlobal('fetch', (/** @type {string} */ url) => Promise.resolve(new Response(url)));

	/** @type {NonNullable<import('@sveltejs/kit').ServerInitOptions['read']>} */
	let read = () => null;

	const handler = init({
		init: (options) => {
			read = /** @type {typeof read} */ (options.read);
			return Promise.resolve();
		},
		respond: async () => new Response(await read('file.txt'))
	});

	const origins = ['https://deploy--example.netlify.app', 'https://example.netlify.app'];

	const overlapping = await Promise.all(
		origins.map(async (origin) => {
			const context = /** @type {Context} */ ({ url: new URL(`${origin}/base/read`) });
			const response = await contexts.run(context, () =>
				handler(new Request(context.url), context)
			);
			return /** @type {Response} */ (response).text();
		})
	);

	expect(overlapping).toEqual(origins.map((origin) => `${origin}/base/file.txt`));

	// a response that is still streaming reads after the handler has returned
	const streaming = await new Response(await read('file.txt')).text();
	expect(streaming).toBe(`${origins[0]}/base/file.txt`);
});
