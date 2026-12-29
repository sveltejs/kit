import { beforeEach, expect, test, vi } from 'vitest';
import { match, resolve } from './server.js';

const mocks = vi.hoisted(() => ({
	/** @type {any} */
	store: undefined,
	reroute: vi.fn()
}));

vi.mock('./internal/server.js', () => ({
	base: '/café',
	relative: true,
	get_relative_base: () => '..'
}));
vi.mock('@sveltejs/kit/internal/server', () => ({ try_get_request_store: () => mocks.store }));
vi.mock('<sveltekit:generated>/server.js', () => ({
	get_hooks: () => Promise.resolve({ reroute: mocks.reroute })
}));
vi.mock('../../server/internal.js', () => ({
	manifest: {
		routes: [
			{ id: '/', pattern: /^\/$/, params: [] },
			{ id: '/a', pattern: /^\/a\/?$/, params: [] }
		],
		matchers: () => Promise.resolve({})
	}
}));

beforeEach(() => {
	vi.unstubAllGlobals();
	vi.stubGlobal('__SVELTEKIT_PATHS_ORIGIN__', undefined);
	mocks.reroute.mockReset();
	mocks.store = {
		event: { url: new URL('http://localhost/caf%C3%A9/b'), fetch },
		state: { is_in_remote_query: false, is_in_remote_prerender: false }
	};
});

const a = { id: '/a', params: {} };

test('match ignores how the base path is encoded', async () => {
	for (const base of ['/café', '/caf%C3%A9', '/caf%c3%a9']) {
		expect(await match(`${base}/a`)).toEqual(a);
		expect(await match(`${base}2/a`)).toBeNull();
	}

	expect(await match('/a')).toBeNull();
});

test('match resolves relative paths against the current URL', async () => {
	expect(await match('a')).toEqual(a);
	expect(await match('./')).toEqual({ id: '/', params: {} });
});

test.each(['is_in_remote_query', 'is_in_remote_prerender'])(
	'match and resolve ignore the current path if %s',
	async (flag) => {
		mocks.store.event.url = new URL('http://localhost/caf%C3%A9/_app/remote/id/name');
		mocks.store.event.request = new Request(mocks.store.event.url);
		mocks.store.state[flag] = true;

		expect(await match('a')).toEqual(a);
		expect(resolve('/a', {})).toBe('/café/a');
		expect(await match(resolve('/a', {}))).toEqual(a);
	}
);

test('match only accepts the origin of the app', async () => {
	expect(await match('http://localhost/café/a')).toEqual(a);
	expect(await match('https://example.com/café/a')).toBeNull();

	// e.g. behind a proxy that terminates TLS
	vi.stubGlobal('__SVELTEKIT_PATHS_ORIGIN__', 'https://example.com');
	expect(await match('https://example.com/café/a')).toEqual(a);
});

test('match checks the base path before and after rerouting', async () => {
	mocks.reroute.mockReturnValue('/café/a');
	expect(await match('/elsewhere')).toBeNull();
	expect(mocks.reroute).not.toHaveBeenCalled();
	expect(await match('/café/b')).toEqual(a);

	mocks.reroute.mockReturnValue('/a');
	expect(await match('/café/b')).toBeNull();
});

test('match works without a request', async () => {
	mocks.store = undefined;
	expect(await match('/café/a')).toEqual(a);
	expect(await match('https://example.com/café/a')).toEqual(a);
});
