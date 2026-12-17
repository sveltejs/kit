import { afterEach, expect, test, vi } from 'vitest';
import { init } from './edge.js';

afterEach(() => {
	vi.unstubAllGlobals();
});

test('reads assets from the base path of the requested domain', async () => {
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

	for (const origin of ['https://example.com', 'https://deploy--example.com']) {
		vi.stubGlobal('Netlify', { context: { url: new URL(`${origin}/base/read`) } });

		const response = /** @type {Response} */ (
			await handler(
				new Request(`${origin}/base/read`),
				/** @type {import('@netlify/edge-functions').Context} */ ({})
			)
		);

		expect(await response.text()).toBe('content');
		expect(fetch).toHaveBeenLastCalledWith(`${origin}/base/_app/immutable/assets/file.txt`);
	}
});
