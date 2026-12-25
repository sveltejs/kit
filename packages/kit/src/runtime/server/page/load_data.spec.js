import { assert, expect, test, vi } from 'vitest';

vi.stubGlobal('__SVELTEKIT_DEV__', undefined);

const { create_universal_fetch } = await import('./load_data.js');

/**
 * @param {Partial<Pick<import('@sveltejs/kit').RequestEvent, 'fetch' | 'url' | 'request' | 'route'>>} event
 * @param {import('./types.js').Fetched[]} [fetched]
 */
function create_fetch(event, fetched = []) {
	// @ts-expect-error
	// eslint-disable-next-line @typescript-eslint/require-await
	event.fetch ||= async () => new Response('foo');
	// @ts-expect-error
	event.request ||= new Request('doesnt:matter');
	// @ts-expect-error
	event.route ||= { id: 'foo' };
	// @ts-expect-error
	event.url ||= new URL('https://domain-a.com');
	return create_universal_fetch(
		/** @type {Pick<import('@sveltejs/kit').RequestEvent, 'fetch' | 'url' | 'request' | 'route'>} */ (
			event
		),
		undefined,
		fetched,
		true,
		{
			filterSerializedResponseHeaders: () => false
		}
	);
}

test('sets body to empty when mode is no-cors', async () => {
	const fetch = create_fetch({});
	const response = await fetch('https://domain-b.com', { mode: 'no-cors' });
	const text = await response.text();
	assert.equal(text, '');
});

test("keeps body when mode isn't no-cors on same domain", async () => {
	const fetch = create_fetch({});
	const response = await fetch('https://domain-a.com');
	const text = await response.text();
	assert.equal(text, 'foo');
});

test('succeeds when acao header present on cors', async () => {
	const fetch = create_fetch({
		// eslint-disable-next-line @typescript-eslint/require-await
		fetch: async () => new Response('foo', { headers: { 'access-control-allow-origin': '*' } })
	});
	const response = await fetch('https://domain-a.com');
	const text = await response.text();
	assert.equal(text, 'foo');
});

test('errors when no acao header present on cors', async () => {
	const fetch = create_fetch({});

	await expect(async () => {
		const response = await fetch('https://domain-b.com');
		await response.text();
	}).rejects.toThrowKitError('load_fetch_cors', { contains: ['No'] });
});

test('succeeds when fetching from local scheme', async () => {
	const fetch = create_fetch({});
	const response = await fetch('data:text/plain;foo');
	const text = await response.text();
	assert.equal(text, 'foo');
});

test('errors when trying to access non-serialized request headers on the server', async () => {
	const fetch = create_fetch({});
	const response = await fetch('https://domain-a.com');
	expect(() => response.headers.get('content-type')).toThrowKitError(
		'load_response_header_not_serialized',
		{ contains: ['`content-type`'] }
	);
});

test('errors when trying to access non-serialized set-cookie headers on the server', async () => {
	const fetch = create_fetch({
		// eslint-disable-next-line @typescript-eslint/require-await
		fetch: async () => new Response('foo', { headers: { 'set-cookie': 'a=1' } })
	});
	const response = await fetch('https://domain-a.com');
	expect(() => response.headers.getSetCookie()).toThrowKitError(
		'load_response_header_not_serialized',
		{ contains: ['`set-cookie`'] }
	);
});

test('returns an empty string from text() for a null body status', async () => {
	const fetch = create_fetch({
		// eslint-disable-next-line @typescript-eslint/require-await
		fetch: async () => new Response(null, { status: 204 })
	});
	const response = await fetch('https://domain-a.com');
	const text = await response.text();
	assert.equal(text, '');
});

test('serializes a null body status without a body when read with arrayBuffer()', async () => {
	/** @type {import('./types.js').Fetched[]} */
	const fetched = [];
	const fetch = create_fetch(
		{
			// eslint-disable-next-line @typescript-eslint/require-await
			fetch: async () => new Response(null, { status: 204 })
		},
		fetched
	);
	const response = await fetch('https://domain-a.com');
	const buffer = await response.arrayBuffer();
	assert.equal(buffer.byteLength, 0);
	expect(fetched).toMatchObject([{ response_body: undefined, is_b64: false }]);
});
