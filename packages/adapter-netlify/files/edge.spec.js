import { afterEach, expect, test, vi } from 'vitest';
import { init } from './edge.js';

afterEach(() => {
	vi.unstubAllGlobals();
});

test('reads assets published under the base path', async () => {
	const fetch = vi.fn(() => Promise.resolve(new Response('content')));
	vi.stubGlobal('BASE_PATH', '/base');
	vi.stubGlobal('Deno', { env: { toObject: () => ({}) } });
	vi.stubGlobal('fetch', fetch);

	/** @type {NonNullable<import('@sveltejs/kit').ServerInitOptions['read']>} */
	let read;

	const handler = init({
		init: (options) => {
			read = /** @type {typeof read} */ (options.read);
			return Promise.resolve();
		},
		respond: async () => new Response(await read('_app/immutable/assets/file.txt'))
	});

	const response = /** @type {Response} */ (
		await handler(
			new Request('https://example.com/base/read'),
			/** @type {import('@netlify/edge-functions').Context} */ ({})
		)
	);

	expect(await response.text()).toBe('content');
	expect(fetch).toHaveBeenCalledWith('https://example.com/base/_app/immutable/assets/file.txt');
});
