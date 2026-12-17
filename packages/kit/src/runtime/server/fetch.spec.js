/** @import { RequestEvent } from '@sveltejs/kit' */
/** @import { InternalRequestOptions, SSRManifest } from 'types' */
import { once } from 'node:events';
import { createServer } from 'node:http';
import { afterAll, describe, expect, onTestFinished, test, vi } from 'vitest';
import { create_request_state } from './state.js';

// These fallbacks don't render pages or use the generated environment module.
vi.mock(import('./page/render.js'), () => ({ render_response: vi.fn() }));
vi.mock('<sveltekit:generated>/env/config.js', () => ({}));
vi.mock('<sveltekit:generated>/server.js', () => ({
	options: { csrf_trusted_origins: [] }
}));

vi.stubGlobal('__SVELTEKIT_DEV__', false);
vi.stubGlobal('__SVELTEKIT_PATHS_ORIGIN__', undefined);
vi.stubGlobal('__SVELTEKIT_CSRF_CHECK_ORIGIN__', true);
vi.stubGlobal('__SVELTEKIT_HASH_ROUTING__', false);
afterAll(() => vi.unstubAllGlobals());

const { create_fetch } = await import('./fetch.js');
const { set_hooks, set_manifest, set_read_implementation } = await import('./internal.js');

set_hooks({
	handle: ({ event, resolve }) => resolve(event),
	handleFetch: ({ request, fetch }) => fetch(request),
	handleError: () => {},
	reroute: ({ url }) => (url.pathname === '/rerouted' ? '/prerendered' : undefined)
});
set_manifest(
	/** @type {SSRManifest} */ (
		/** @type {unknown} */ ({
			assets: new Set(['asset.txt']),
			server_assets: { 'server-only.txt': 6 },
			prerendered_routes: new Set(['/prerendered']),
			routes: [],
			matchers: () => Promise.resolve({})
		})
	)
);

describe('redirect handling', () => {
	test.each([
		{ name: 'static asset fallback', path: '/asset.txt' },
		{ name: 'prerendered path fallback', path: '/prerendered' },
		{ name: 'rerouted prerendered path fallback', path: '/rerouted' },
		{ name: 'unresolved subrequest fallback', path: '/missing' },
		{ name: 'error-page subrequest fallback', path: '/missing', error: true },
		{ name: 'external fetch follows redirects', path: '/external', external: true }
	])('$name', async ({ path, error = false, external = false }) => {
		/** @type {Array<string | undefined>} */
		const requests = [];
		const server = createServer((request, response) => {
			requests.push(request.url);

			if (request.url === '/internal') {
				response.end('private data');
			} else {
				response.writeHead(302, { location: '/internal' });
				response.end('redirect');
			}
		});
		onTestFinished(() => server[Symbol.asyncDispose]());

		server.listen(0, '127.0.0.1');
		await once(server, 'listening');
		const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
		const origin = `http://127.0.0.1:${port}`;

		// For self-fetches, model an attacker-controlled request origin.
		const url = new URL(external ? 'http://app.invalid/' : origin);
		const state = create_request_state(/** @type {InternalRequestOptions} */ ({}));
		state.error = error;
		const fetch = create_fetch({
			event: /** @type {RequestEvent} */ ({ url, request: new Request(url) }),
			state,
			get_cookie_header: () => '',
			set_internal: () => {}
		});

		const response = await fetch(`${origin}${path}`);
		const body = await response.text();
		const requested_path = path === '/rerouted' ? '/prerendered' : path;

		expect(requests).toEqual(external ? [requested_path, '/internal'] : [requested_path]);
		expect(response.status).toBe(external ? 200 : 302);
		expect(response.headers.get('location')).toBe(external ? null : '/internal');
		expect(body).toBe(external ? 'private data' : 'redirect');
	});
});

test('does not return server-only assets', async ({ onTestFinished }) => {
	const read = vi.fn(() => new Response('secret').body);
	set_read_implementation(read);
	const network = vi
		.spyOn(globalThis, 'fetch')
		.mockResolvedValue(new Response('not found', { status: 404 }));
	onTestFinished(() => network.mockRestore());

	const url = new URL('http://localhost/');
	const fetch = create_fetch({
		event: /** @type {RequestEvent} */ ({ url, request: new Request(url) }),
		state: create_request_state(/** @type {InternalRequestOptions} */ ({})),
		get_cookie_header: () => '',
		set_internal: () => {}
	});

	expect((await fetch('/server-only.txt')).status).toBe(404);
	expect(read).not.toHaveBeenCalled();
});
