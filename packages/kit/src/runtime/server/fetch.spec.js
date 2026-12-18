/** @import { RequestEvent } from '@sveltejs/kit' */
/** @import { InternalRequestOptions, SSRManifest } from 'types' */
import { once } from 'node:events';
import { createServer } from 'node:http';
import { afterAll, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { create_request_state } from './state.js';

// These fallbacks don't render pages or use the generated environment module.
vi.mock(import('./page/render.js'), () => ({ render_response: vi.fn() }));
vi.mock('<sveltekit:generated>/env/config.js', () => ({}));
vi.mock('<sveltekit:generated>/server.js', () => ({
	options: { csrf_trusted_origins: [] }
}));

vi.stubGlobal('__SVELTEKIT_DEV__', false);
vi.stubGlobal('__SVELTEKIT_ADAPTER_READS_LOCALLY__', true);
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
			assets: new Set(['asset.txt', 'index.js']),
			server_assets: {},
			mime_types: { '.txt': 'text/plain' },
			prerendered_routes: new Set(['/prerendered', '/prerendered/nested/', '/prerendered.txt']),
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

describe('reading files through the adapter', () => {
	/** @type {Record<string, string>} */
	const files = {
		'asset.txt': 'static file',
		'index.js': 'server code',
		'prerendered.txt': 'endpoint',
		'prerendered.html': 'page',
		'prerendered/nested/index.html': 'nested page'
	};

	/**
	 * @param {string} path
	 * @param {RequestInit} [init]
	 */
	function server_fetch(path, init) {
		const url = new URL('http://localhost/');
		return create_fetch({
			event: /** @type {RequestEvent} */ ({ url, request: new Request(url) }),
			state: create_request_state(/** @type {InternalRequestOptions} */ ({})),
			get_cookie_header: () => '',
			set_internal: () => {}
		})(path, init);
	}

	const network = vi.fn(() => Promise.resolve(new Response('network')));

	beforeEach(() => {
		network.mockClear();
		vi.stubGlobal('fetch', network);
		// like `createReadableStream`, a missing file errors when its stream is read
		set_read_implementation(
			(file) =>
				new ReadableStream({
					pull(controller) {
						if (!(file in files)) throw new Error('ENOENT');
						controller.enqueue(new TextEncoder().encode(files[file]));
						controller.close();
					}
				})
		);
	});

	test.each([
		['/asset.txt', 'static file', 'text/plain'],
		['/prerendered.txt', 'endpoint', 'text/plain'],
		['/prerendered', 'page', 'text/html'],
		['/prerendered/nested/', 'nested page', 'text/html']
	])('reads %s without a request', async (path, body, type) => {
		const response = await server_fetch(path);

		expect(await response.text()).toBe(body);
		expect(response.headers.get('content-type')).toBe(type);
		expect(network).not.toHaveBeenCalled();
	});

	test('makes a request if the adapter cannot read the file', async () => {
		set_read_implementation(
			() => new ReadableStream({ pull: () => Promise.reject(new Error('ENOENT')) })
		);

		for (const path of ['/asset.txt', '/prerendered']) {
			expect(await (await server_fetch(path)).text()).toBe('network');
		}
	});

	test('makes a request if the adapter does not read locally', async ({ onTestFinished }) => {
		onTestFinished(() => {
			vi.stubGlobal('__SVELTEKIT_ADAPTER_READS_LOCALLY__', true);
		});
		vi.stubGlobal('__SVELTEKIT_ADAPTER_READS_LOCALLY__', false);

		const read = vi.fn(() => new ReadableStream());
		set_read_implementation(read);

		for (const path of ['/asset.txt', '/prerendered']) {
			expect(await (await server_fetch(path)).text()).toBe('network');
		}
		expect(read).not.toHaveBeenCalled();
	});

	test('makes a request for a range', async () => {
		const response = await server_fetch('/asset.txt', { headers: { range: 'bytes=0-1' } });
		expect(await response.text()).toBe('network');
	});
});
