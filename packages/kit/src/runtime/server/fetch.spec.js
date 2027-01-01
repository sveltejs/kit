/** @import { RequestEvent } from '@sveltejs/kit' */
/** @import { InternalRequestOptions, SSRManifest, SSRNode } from 'types' */
import { once } from 'node:events';
import { createServer } from 'node:http';
import { afterAll, describe, expect, onTestFinished, test, vi } from 'vitest';
import { create_request_state } from './state.js';
import { render_response } from './page/render.js';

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
const { respond } = await import('./respond.js');
const { set_hooks, set_manifest } = await import('./internal.js');

set_hooks({
	handle: ({ event, resolve }) => resolve(event),
	handleFetch: ({ request, fetch }) => fetch(request),
	handleError: () => {},
	reroute: ({ url }) => (url.pathname === '/rerouted' ? '/prerendered' : undefined)
});
const test_manifest = /** @type {SSRManifest} */ (
	/** @type {unknown} */ ({
		assets: new Set(['asset.txt']),
		server_assets: {},
		prerendered_routes: new Set(['/prerendered']),
		routes: [],
		matchers: () => Promise.resolve({})
	})
);
set_manifest(test_manifest);

describe('redirect handling', () => {
	test.each([
		{ name: 'static asset fallback', path: '/asset.txt' },
		{ name: 'prerendered path fallback', path: '/prerendered' },
		{ name: 'rerouted prerendered path fallback', path: '/rerouted' },
		{ name: 'unresolved subrequest fallback', path: '/missing' },
		{ name: 'error-page subrequest fallback', path: '/missing', error: true },
		{ name: 'malformed subrequest fallback', path: '/caf%E9' },
		{ name: 'malformed error-page subrequest fallback', path: '/caf%E9', error: true },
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

describe.each(['/100%', '/caf%E9'])('malformed path %j', (path) => {
	/** Starts a server that records every request, standing in for whatever is behind the origin */
	async function listen() {
		/** @type {Array<{ url: string | undefined, error: string | string[] | undefined }>} */
		const requests = [];
		const server = createServer((request, response) => {
			requests.push({ url: request.url, error: request.headers['x-sveltekit-error'] });
			response.end('ok');
		});
		onTestFinished(() => server[Symbol.asyncDispose]());

		server.listen(0, '127.0.0.1');
		await once(server, 'listening');
		const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());

		return { origin: `http://127.0.0.1:${port}`, requests };
	}

	/**
	 * Uses a root layout that fetches `path`, and gives up if it is rendered over and over
	 * @returns the paths that the root layout was rendered for
	 */
	function mock_root_layout() {
		/** @type {string[]} */
		const renders = [];

		/** @param {RequestEvent} event */
		async function load({ fetch, url }) {
			renders.push(url.pathname);
			if (renders.length < 5) await fetch(path);
		}

		const nodes = [{ server: { load } }, {}].map(
			(node) => () => Promise.resolve(/** @type {SSRNode} */ (/** @type {unknown} */ (node)))
		);

		set_manifest({ ...test_manifest, nodes });
		onTestFinished(() => set_manifest(test_manifest));

		vi.mocked(render_response).mockImplementation(({ status, error }) =>
			Promise.resolve(new Response(error?.message, { status }))
		);
		onTestFinished(() => void vi.mocked(render_response).mockReset());

		return renders;
	}

	test('fetches external URLs', async () => {
		const { origin, requests } = await listen();

		const url = new URL('http://app.invalid/');
		const fetch = create_fetch({
			event: /** @type {RequestEvent} */ ({ url, request: new Request(url) }),
			state: create_request_state(/** @type {InternalRequestOptions} */ ({})),
			get_cookie_header: () => '',
			set_internal: () => {}
		});

		const response = await fetch(origin + path);

		expect(await response.text()).toBe('ok');
		expect(requests).toEqual([{ url: path, error: undefined }]);
	});

	test('renders the root layout once when it fetches the path for an error page', async () => {
		const { origin, requests } = await listen();
		const renders = mock_root_layout();

		const state = create_request_state(/** @type {InternalRequestOptions} */ ({}));
		const response = await respond(new Request(origin + path), state);

		expect(response.status).toBe(400);
		expect(await response.text()).toBe('Malformed URI');
		expect(renders).toEqual([path]);
		// the header stops the server from rendering another error page with the root layout
		expect(requests).toEqual([{ url: path, error: 'true' }]);
	});

	test('returns a 500 if an error page is already being rendered', async () => {
		const renders = mock_root_layout();

		const state = create_request_state(/** @type {InternalRequestOptions} */ ({}));
		state.error = true;
		const response = await respond(new Request('http://app.invalid' + path), state);

		expect(response.status).toBe(500);
		expect(await response.text()).toBe('Internal Server Error');
		expect(renders).toEqual([]);
	});

	test('returns a plain 400 to subrequests while prerendering', async () => {
		const renders = mock_root_layout();

		const url = new URL('http://app.invalid/');
		const fetch = create_fetch({
			event: /** @type {RequestEvent} */ ({ url, request: new Request(url) }),
			state: create_request_state(
				/** @type {InternalRequestOptions} */ ({
					prerendering: { dependencies: new Map(), remote_responses: new Map() }
				})
			),
			get_cookie_header: () => '',
			set_internal: () => {}
		});

		const response = await fetch(path);

		expect(response.status).toBe(400);
		expect(await response.text()).toBe('Malformed URI');
		expect(renders).toEqual([]);
	});
});
