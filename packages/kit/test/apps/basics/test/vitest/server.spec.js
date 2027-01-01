/** @import { Server } from '@sveltejs/kit' */
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createReadableStream, getRequest, setResponse } from '@sveltejs/kit/node';
import { createServer, loadEnv } from 'vite';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { hash_bytes } from '../../../../../src/runtime/server/page/hash_bytes.js';
import * as records from '../../../../records.js';

// the server half of the old no-js Playwright project, against the built server directly or,
// with KIT_TEST_DEV set, Vite's dev server in middleware mode

const root = path.resolve(import.meta.dirname, '../..');
const out = path.join(root, '.svelte-kit/output/server');
const dev = !!process.env.KIT_TEST_DEV;

/** @type {string} */
let origin;

/** @type {Server} */
let server;

/** @type {import('vite').ViteDevServer} */
let vite;

/** @type {http.Server} */
let listener;

beforeAll(async () => {
	// the app writes test/errors.jsonl and test/spans.jsonl relative to cwd
	process.chdir(root);

	if (dev) {
		vite = await createServer({ root, server: { middlewareMode: true }, logLevel: 'warn' });
		listener = http.createServer(vite.middlewares);
	} else {
		// the preview server gets these from Vite's .env loading
		Object.assign(process.env, loadEnv('production', root, ''));

		const { manifest } = await import(pathToFileURL(path.join(out, 'manifest.js')).href);
		const { Server } = await import(pathToFileURL(path.join(out, 'index.js')).href);

		server = new Server(manifest);
		await server.init({
			env: process.env,
			read: (file) =>
				createReadableStream(
					path.join(fs.existsSync(path.join(out, file)) ? out : `${root}/static`, file)
				)
		});

		// the app's own fetches of unmatched paths leave the server, so give the origin a listener
		listener = http.createServer(async (req, res) => {
			const request = getRequest({ request: req, response: res, base: origin });
			setResponse(res, await server.respond(request, { getClientAddress: () => '' }));
		});
	}

	await once(listener.listen(0, 'localhost'), 'listening');
	origin = `http://localhost:${/** @type {import('net').AddressInfo} */ (listener.address()).port}`;
}, 30_000);

afterAll(async () => {
	await vite?.close();
	await new Promise((resolve) => listener.close(resolve));
});

/**
 * One request, redirects not followed; `load` follows them
 * @param {string} pathname
 * @param {RequestInit} [init]
 */
const get = async (pathname, init) => {
	if (dev) return fetch(origin + pathname, { redirect: 'manual', ...init });

	const request = new Request(origin + pathname, init);

	// `fetch` implies this
	if (!request.headers.has('accept')) {
		request.headers.set('accept', '*/*');
	}

	return server.respond(request, { getClientAddress: () => '' });
};

/**
 * Request a page, following redirects, and parse it
 * @param {string} pathname
 * @param {RequestInit} [init]
 */
async function load(pathname, init) {
	let response = await get(pathname, init);

	while (response.status >= 300 && response.status < 400) {
		const location = /** @type {string} */ (response.headers.get('location'));
		const redirected = new URL(location, origin + pathname);

		response = await get(redirected.pathname + redirected.search, init);
	}

	const document = new DOMParser().parseFromString(await response.text(), 'text/html');
	return { response, document };
}

const read_errors = (/** @type {string} */ pathname) =>
	records.read_errors(path.join(root, 'test/errors.jsonl'), pathname);

const read_traces = (/** @type {string} */ test_id) =>
	records.read_traces(path.join(root, 'test/spans.jsonl'), test_id);

/** @type {http.Server[]} */
const servers = [];

/**
 * An external server for the tests that fetch across origins
 * @param {(req: http.IncomingMessage, res: http.ServerResponse) => void} handler
 */
async function start_server(handler) {
	const server = http.createServer(handler);
	servers.push(server);
	await once(server.listen(0, 'localhost'), 'listening');
	return { port: /** @type {import('net').AddressInfo} */ (server.address()).port };
}

afterEach(async () => {
	await Promise.all(servers.splice(0).map((server) => new Promise((r) => server.close(r))));
});

describe('Caching', () => {
	test('caches pages', async () => {
		const response = await get('/caching');
		expect(response.headers.get('cache-control')).toBe('public, max-age=30');
	});

	test('pages get an etag of their HTML and answer 304 when it matches', async () => {
		// this page has non-ASCII text, so its byte length differs from its string length
		const response = await get('/encoded');
		const bytes = new Uint8Array(await response.arrayBuffer());
		expect(bytes.length).toBeGreaterThan(new TextDecoder().decode(bytes).length);
		expect(response.headers.get('content-length')).toBe(String(bytes.length));

		const etag = /** @type {string} */ (response.headers.get('etag'));
		expect(etag).toBe(`"${hash_bytes(bytes)}"`);

		const revalidated = await get('/encoded', { headers: { 'if-none-match': etag } });
		expect(revalidated.status).toBe(304);
		expect(revalidated.headers.get('etag')).toBe(etag);
	});

	test('keeps an etag set with setHeaders and answers 304 when it matches', async () => {
		const response = await get('/caching/etag');
		expect(response.status).toBe(200);
		expect(response.headers.get('etag')).toBe('"custom"');

		const revalidated = await get('/caching/etag', { headers: { 'if-none-match': '"custom"' } });
		expect(revalidated.status).toBe(304);
		expect(revalidated.headers.get('etag')).toBe('"custom"');
	});

	test('does not add an etag to no-store pages', async () => {
		const response = await get('/caching/no-store');
		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('private, no-store');
		expect(response.headers.get('etag')).toBeNull();
	});
});

describe('Content-Type', () => {
	test('sets Content-Type on page', async () => {
		const response = await get('/content-type-header');
		expect(response.headers.get('content-type')).toBe('text/html');
	});

	test.each([
		['csv', 'text/csv'],
		['unknown', null]
	])('read and fetch give a server asset its type: %s', async (file, type) => {
		const read = await get(`/read-file/type?file=${file}`);
		const fetched = await get(`/read-file/type?file=${file}&fetch`);

		expect(read.headers.get('content-type')).toBe(type);
		expect(fetched.headers.get('content-type')).toBe(type);
	});
});

describe('Content-Length', () => {
	test('sets Content-Length on page', async () => {
		const response = await get('/content-length-header');

		expect(Number(response.headers.get('content-length'))).toBeGreaterThan(1000);
	});
});

describe('Cookies', () => {
	test('does not forward cookies from external domains', async () => {
		const { port } = await start_server(async (req, res) => {
			if (req.url === '/') {
				res.writeHead(200, {
					'set-cookie': 'external=true',
					'access-control-allow-origin': '*'
				});

				res.end('ok');
			} else {
				res.writeHead(404);
				res.end('not found');
			}
		});

		const response = await get(`/load/fetch-external-no-cookies?port=${port}`);
		expect(response.headers.getSetCookie().join('\n')).not.toContain('external=true');
	});
});

describe.skipIf(dev)('CSRF', () => {
	test('Blocks requests with incorrect origin', async () => {
		const content_types = [
			'application/x-www-form-urlencoded',
			'multipart/form-data',
			'text/plain',
			'text/plaiN',
			'text/ping'
		];
		const methods = ['POST', 'PUT', 'PATCH', 'DELETE'];
		for (const method of methods) {
			for (const content_type of content_types) {
				const res = await get('/csrf', { method, headers: { 'content-type': content_type } });
				const message = `request method: ${method}, content-type: ${content_type}`;
				expect(res.status, message).toBe(403);
				expect(await res.text(), message).toBe(
					`Cross-site ${method} form submissions are forbidden`
				);
			}
		}
	});

	test('Allows requests from allowed origins', async () => {
		const res = await get('/csrf', {
			method: 'POST',
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				origin: 'https://trusted.example.com'
			}
		});
		expect(res.status).toBe(200);
		expect(await res.text()).toBe('ok');
	});
});

describe('Endpoints', () => {
	// the client goes away mid-stream, which nothing does to a direct call
	test.skipIf(!dev)('stream can be canceled with TypeError', async () => {
		const responseBefore = await get('/endpoint-output/stream-typeerror?what');
		expect(await responseBefore.text()).toEqual('null');

		await expect(get('/endpoint-output/stream-typeerror')).rejects.toThrow('fetch failed');

		const responseAfter = await get('/endpoint-output/stream-typeerror?what');
		expect(await responseAfter.text()).toEqual('TypeError');
	});

	test('HEAD with matching headers but without body', async () => {
		const url = '/endpoint-output/body';

		const responses = {
			head: await get(url, { method: 'HEAD' }),
			get: await get(url)
		};

		const headers = {
			head: Object.fromEntries(responses.head.headers),
			get: Object.fromEntries(responses.get.headers)
		};

		expect(responses.head.status).toBe(200);
		expect(responses.get.status).toBe(200);
		expect(await responses.head.text()).toBe('');
		expect(await responses.get.text()).toBe('{}');

		// the dev server's http layer adds these per connection
		for (const name of ['connection', 'date', 'keep-alive']) {
			delete headers.head[name];
			delete headers.get[name];
		}

		expect(headers.head).toEqual(headers.get);
	});

	test('invalid request method returns allow header', async () => {
		const response = await get('/endpoint-output/body', {
			method: 'POST',
			headers: { origin: 'https://trusted.example.com' }
		});

		expect(response.status).toBe(405);

		const allow_header = response.headers.get('allow');
		expect(allow_header).toMatch(/\bGET\b/);
		expect(allow_header).toMatch(/\bHEAD\b/);
	});

	test('405 allow header has no duplicate methods listed', async () => {
		const response = await get('/endpoint-output/head-handler', {
			method: 'POST',
			headers: { origin: 'https://trusted.example.com' }
		});

		expect(response.status).toBe(405);

		const allow_header = /** @type {string} */ (response.headers.get('allow'));
		const methods = allow_header.split(',').map((m) => m.trim());
		const unique_methods = [...new Set(methods)];

		expect(methods).toEqual(unique_methods);
	});

	test('serves page for GET request when endpoint has no GET handler', async () => {
		const response = await get('/endpoint-output/post-only-with-page');

		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toContain('text/html');
		expect(await response.text()).toContain('POST-only endpoint page');
	});

	test('serves page for HEAD request when endpoint has no HEAD or GET handler', async () => {
		const response = await get('/endpoint-output/post-only-with-page', { method: 'HEAD' });

		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toContain('text/html');
		expect(response.headers.get('x-sveltekit-page')).toBe('true');
		expect(await response.text()).toBe('');
	});

	test('POST to post-only endpoint with sibling page still hits endpoint', async () => {
		const response = await get('/endpoint-output/post-only-with-page', {
			method: 'POST',
			headers: { origin: 'https://trusted.example.com' }
		});

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('ok');
	});

	test('uses fallback handler instead of page when endpoint has no GET but has fallback', async () => {
		const response = await get('/endpoint-output/fallback-with-page');

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('catch-all');
	});

	test('content negotiation: API requests hit endpoint, browser requests hit page', async () => {
		// application/json → endpoint
		const api_response = await get('/routing/content-negotiation', {
			headers: {
				accept: 'application/json'
			}
		});

		expect(api_response.status).toBe(200);
		expect(await api_response.text()).toBe('GET');

		// text/html → page
		const html_response = await get('/routing/content-negotiation', {
			headers: {
				accept: 'text/html'
			}
		});

		expect(html_response.status).toBe(200);
		expect(html_response.headers.get('content-type')).toContain('text/html');
		expect(html_response.headers.get('vary')).toBe('Accept');
		expect(await html_response.text()).toContain('Hi');
	});

	test('content negotiation: Vary includes Accept alongside headers set by the app', async () => {
		for (const path of [
			'/routing/content-negotiation-headers',
			'/routing/content-negotiation-headers?error'
		]) {
			for (const accept of ['application/json', 'text/html']) {
				const response = await get(path, { headers: { accept } });

				const vary = response.headers
					.get('vary')
					?.split(',')
					.map((v) => v.trim().toLowerCase());

				expect(vary).toContain('accept');
				expect(vary).toContain('accept-language');
			}
		}
	});

	test('multiple set-cookie on endpoints using GET', async () => {
		const response = await get('/set-cookie');

		const cookies = response.headers.getSetCookie();

		expect(cookies).toEqual([
			'answer=42; HttpOnly',
			'problem=comma, separated, values; HttpOnly',
			'name=SvelteKit; path=/; HttpOnly'
		]);
	});

	test('body can be a binary ReadableStream', async () => {
		await expect(
			get('/endpoint-output/stream-throw-error').then((r) => r.arrayBuffer())
		).rejects.toThrow(dev ? 'fetch failed' : 'simulate error');

		const response = await get('/endpoint-output/stream');
		const body = Buffer.from(await response.arrayBuffer());
		const digest = createHash('sha256').update(body).digest('base64url');
		expect(response.headers.get('digest')).toEqual(`sha-256=${digest}`);
	});

	test('OPTIONS handler', async () => {
		const url = '/endpoint-output';

		const response = await get(url, {
			method: 'OPTIONS'
		});

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('ok');
	});

	test('HEAD handler', async () => {
		const url = '/endpoint-output/head-handler';

		const page_response = await get(url, {
			method: 'HEAD',
			headers: {
				accept: 'text/html'
			}
		});

		expect(page_response.status).toBe(200);
		expect(await page_response.text()).toBe('');
		expect(page_response.headers.get('x-sveltekit-page')).toBe('true');

		const endpoint_response = await get(url, {
			method: 'HEAD',
			headers: {
				accept: 'application/json'
			}
		});

		expect(endpoint_response.status).toBe(200);
		expect(await endpoint_response.text()).toBe('');
		expect(endpoint_response.headers.get('x-sveltekit-head-endpoint')).toBe('true');
	});

	test('catch-all handler', async () => {
		const url = '/endpoint-output/fallback';

		let response = await get(url, {
			method: 'GET'
		});

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('ok');

		response = await get(url, {
			method: 'MOVE' // also works with arcane methods
		});

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('catch-all');

		response = await get(url, {
			method: 'OPTIONS'
		});

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('catch-all');
	});

	test('QUERY handler', async () => {
		const url = '/endpoint-output/query';

		let response = await get(url, {
			method: 'QUERY',
			body: 'name=world'
		});

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('query: name=world');

		response = await get(url, {
			method: 'MOVE'
		});

		expect(response.status).toBe(405);
		expect(response.headers.get('allow')).toBe('GET, QUERY, HEAD');
	});

	test('can get assets using relative path', async () => {
		const response = await get('/endpoint-output/fetch-asset/relative');
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('text/plain');
		expect(await response.text()).toBe('Cos sie konczy, cos zaczyna');
	});
});

describe('Errors', () => {
	test('uses the handleError status for the fallback page served to error-page sub-requests', async () => {
		const response = await get('/errors/handle-error-status-fallback', {
			headers: { 'x-sveltekit-error': 'true' }
		});
		expect(response.status).toBe(503);
	});

	test('invalid route response is handled', async () => {
		const response = await get('/errors/invalid-route-response');

		expect(response.status).toBe(500);
		const { message } = await response.json();
		// server errors keep their full text in production
		expect(message).toContainKitDiagnostic('endpoint_invalid_response', {
			contains: ['/errors/invalid-route-response']
		});
	});

	test('unhandled http method', async () => {
		const response = await get('/errors/invalid-route-response', {
			method: 'PUT',
			headers: { origin: 'https://trusted.example.com' }
		});

		expect(response.status).toBe(405);
		expect(await response.text()).toMatch('PUT method not allowed');
	});

	test('error evaluating module', async () => {
		const response = await get('/errors/init-error-endpoint');

		expect(response.status).toBe(500);
		expect(await response.text()).toMatch('thisvariableisnotdefined is not defined');
	});

	test('returns a lightweight 404 for subresource requests', async () => {
		// distinct from the path used by the test below, which _does_ invoke the hook
		const response = await get('/errors/does-not-exist-lightweight-subresource', {
			headers: { 'sec-fetch-dest': 'image' }
		});

		expect(response.status).toBe(404);
		expect(await response.text()).toBe('Not Found');
		expect(response.headers.get('vary')).toContain('Sec-Fetch-Dest');

		// lightweight 404s bypass the handleError hook
		expect(read_errors('/errors/does-not-exist-lightweight-subresource')).toBe(undefined);
	});

	test('renders the error page for document and fetch requests', async () => {
		for (const destination of ['document', null, 'empty']) {
			const response = await get(
				'/errors/does-not-exist-subresource',
				destination ? { headers: { 'sec-fetch-dest': destination } } : {}
			);

			expect(response.status).toBe(404);
			expect(await response.text()).toContain('This is your custom error page saying:');
		}
	});

	test('stack traces are not fixed twice', async () => {
		let { document } = await load('/errors/stack-trace');
		expect(document.querySelector('#message')?.textContent).toBe(
			'This is your custom error page saying: "Cannot read properties of undefined (reading \'toUpperCase\') (500 Internal Error)"'
		);

		// check the stack wasn't mutated
		({ document } = await load('/errors/stack-trace'));
		expect(document.querySelector('#message')?.textContent).toBe(
			'This is your custom error page saying: "Cannot read properties of undefined (reading \'toUpperCase\') (500 Internal Error)"'
		);
	});

	test('error(...) in endpoint', async () => {
		// HTML
		{
			const res = await get('/errors/endpoint-throw-error', {
				headers: {
					accept: 'text/html'
				}
			});

			expect(read_errors('/errors/endpoint-throw-error')).toEqual({
				kind: 'app',
				error: { status: 401, message: 'You shall not pass' }
			});

			expect(res.status).toBe(401);
			expect(await res.text()).toContain(
				'This is the static error page with the following message: You shall not pass'
			);
		}

		// JSON (default)
		{
			const res = await get('/errors/endpoint-throw-error');

			expect(read_errors('/errors/endpoint-throw-error')).toEqual({
				kind: 'app',
				error: { status: 401, message: 'You shall not pass' }
			});

			expect(res.status).toBe(401);
			expect(await res.json()).toEqual({
				message: 'You shall not pass',
				status: 401
			});
		}
	});

	test('redirect(...) in endpoint', async () => {
		const redirect = await get('/errors/endpoint-throw-redirect');
		expect(redirect.status).toBe(302);
		expect(redirect.headers.get('location')).toBe('/');

		const { response, document } = await load('/errors/endpoint-throw-redirect');
		expect(response.status).toBe(200);

		const error = read_errors('/errors/endpoint-throw-redirect');
		expect(error).toBe(undefined);

		expect(document.querySelector('h1')?.textContent).toBe('the answer is 42');
	});

	test('POST to missing page endpoint', async () => {
		const res = await get('/errors/missing-actions', {
			method: 'POST',
			headers: {
				accept: 'text/html',
				origin: 'https://trusted.example.com'
			}
		});
		expect(res.status).toBe(405);

		const res_json = await get('/errors/missing-actions', {
			method: 'POST',
			headers: {
				accept: 'application/json',
				origin: 'https://trusted.example.com'
			}
		});
		expect(res_json.status).toBe(405);
		expect(await res_json.json()).toEqual({
			type: 'error',
			location: '/errors/missing-actions',
			error: {
				message: 'Method Not Allowed (405 Method Not Allowed)',
				status: 405
			}
		});
	});

	test('error thrown in handle results in a rendered error page or JSON response', async () => {
		// HTML
		{
			const res = await get('/errors/error-in-handle', {
				headers: {
					accept: 'text/html'
				}
			});

			expect(res.status).toBe(500);
			expect(await res.text()).toContain(
				'This is the static error page with the following message: Error in handle'
			);
		}

		// JSON (default)
		{
			const res = await get('/errors/error-in-handle');

			const error = await res.json();

			expect(error.stack).toBe(undefined);
			expect(res.status).toBe(500);
			expect(error).toEqual({
				message: 'Error in handle (500 Internal Error)',
				status: 500
			});
		}
	});

	test('expected error thrown in handle results in a rendered error page or JSON response', async () => {
		// HTML
		{
			const res = await get('/errors/expected-error-in-handle', {
				headers: {
					accept: 'text/html'
				}
			});

			expect(res.status).toBe(500);
			expect(await res.text()).toContain(
				'This is the static error page with the following message: Expected error in handle'
			);
		}

		// JSON (default)
		{
			const res = await get('/errors/expected-error-in-handle');

			const error = await res.json();

			expect(error.stack).toBe(undefined);
			expect(res.status).toBe(500);
			expect(error).toEqual({
				message: 'Expected error in handle',
				status: 500
			});
		}
	});

	test('error thrown from load on the server respects page options when rendering the error page', async () => {
		const res = await get('/errors/load-error-page-options/csr');
		expect(res.status).toBe(500);
		const content = await res.text();
		expect(content).toContain('Crashing now');
		// the hydration script should not be present if the csr page option is respected
		expect(content).not.toContain('kit.start(app');
	});

	test('returns root layout data for a missing route error page data request', async () => {
		const data_response = await get(
			'/this-route-does-not-exist/__data.json?x-sveltekit-invalidated=1'
		);
		expect(data_response.status).toBe(200);
		expect(data_response.headers.get('content-type')).toContain('application/json');

		const data = await data_response.json();
		expect(data.type).toBe('data');
		expect(data.nodes[0].type).toBe('data');
		expect(data.nodes[0].data).toContain('rootlayout');

		// a data request without the invalidation parameter still gets a data response
		const page_response = await get('/this-route-does-not-exist/__data.json');
		expect(page_response.status).toBe(404);
		expect(page_response.headers.get('content-type')).toContain('application/json');

		// a single-node request that invalidates nothing is not an error-page data request
		const crafted_response = await get(
			'/this-route-does-not-exist/__data.json?x-sveltekit-invalidated=0'
		);
		expect(crafted_response.status).toBe(404);
	});

	test('preserves metadata for a streamed missing route error page', async () => {
		const response = await get('/non-existent-streamed-route', {
			headers: { cookie: 'defer=true' }
		});

		expect(response.status).toBe(404);
		expect(response.headers.get('etag')).toBeNull();

		const body = await response.text();
		expect(body).toMatch(/<h1[^>]*>404<\/h1>/);
		expect(body).toContain('This is your custom error page');
	});
});

describe('Load', () => {
	test('fetch does not load a file with a # character', async () => {
		const response = await get('/load/static-file-with-hash');
		expect(await response.text()).toContain('status: 404');
	});

	test('fetching a non-existent resource in root layout fails without hanging', async () => {
		const response = await get('/errors/error-in-layout');
		expect(await response.text()).toContain('Error: 404');
	});

	test('fetch reads universal load assets on the server', async () => {
		const { document } = await load('/load/fetch-asset');
		expect(document.querySelector('p')?.textContent).toBe('1');
	});

	describe.each(['event.fetch', 'handleFetch'])('%s RequestInit', (fetch_type) => {
		/**
		 * @param {RequestInit} request_init
		 * @param {RequestInit} init
		 * @param {{ target?: string; abort?: boolean; repeat?: boolean }} [options]
		 */
		async function fetch_with_init(
			request_init,
			init,
			{ target = '/load/fetch-request-init/data', abort = false, repeat = false } = {}
		) {
			const search = new URLSearchParams({ target });
			if (fetch_type === 'handleFetch') search.set('hook', '');
			if (repeat) search.set('repeat', '');
			const response = await get(`/load/fetch-request-init?${search}`, {
				headers: {
					authorization: 'parent-authorization',
					cookie: 'fetch-init=secret',
					'x-request-init': JSON.stringify(request_init),
					'x-fetch-init': JSON.stringify(init),
					'x-fetch-abort': String(abort)
				}
			});
			expect(response.status).toBe(200);
			return response.json();
		}

		test('replaces Request headers', async () => {
			const { headers } = await fetch_with_init(
				{ headers: { authorization: 'original', 'x-original': 'removed' } },
				{ headers: { authorization: 'replacement', 'x-added': 'added' } }
			);
			expect(headers.authorization).toBe('replacement');
			expect(headers['x-added']).toBe('added');
			expect(headers['x-original']).toBeUndefined();

			const cleared = await fetch_with_init(
				{ headers: { authorization: 'original', 'x-original': 'removed' } },
				{ headers: {} }
			);
			expect(cleared.headers.authorization).toBe('parent-authorization');
			expect(cleared.headers['x-original']).toBeUndefined();
		});

		test('overrides the Request method and body', async () => {
			const { method, body } = await fetch_with_init(
				{ method: 'POST', body: 'original body' },
				{ method: 'PUT', body: 'replacement body' }
			);
			expect(method).toBe('PUT');
			expect(body).toBe('replacement body');
		});

		for (const credentials of /** @type {RequestCredentials[]} */ (['omit', 'include'])) {
			test(`overrides Request credentials with ${credentials}`, async () => {
				const { headers } = await fetch_with_init(
					{ credentials: credentials === 'omit' ? 'include' : 'omit' },
					{ credentials }
				);
				expect(headers.cookie).toBe(credentials === 'omit' ? undefined : 'fetch-init=secret');
				expect(headers.authorization).toBe(
					credentials === 'omit' ? undefined : 'parent-authorization'
				);
			});
		}

		for (const mode of /** @type {RequestMode[]} */ (['cors', 'no-cors'])) {
			test(`overrides Request mode with ${mode}`, async () => {
				const { port } = await start_server((req, res) => {
					res.setHeader('content-type', 'application/json');
					res.end(JSON.stringify({ origin: req.headers.origin ?? null }));
				});
				const result = await fetch_with_init(
					{ mode: mode === 'cors' ? 'no-cors' : 'cors' },
					{ mode },
					{ target: `http://localhost:${port}/` }
				);
				expect(result.origin).toBe(mode === 'cors' ? origin : null);
			});
		}

		test('uses the AbortSignal supplied in init', async () => {
			const result = await fetch_with_init({}, {}, { abort: true });
			expect(result).toEqual({ error: 'AbortError' });
		});

		if (fetch_type === 'handleFetch') {
			test('keeps repeated fetch calls and the input Request independent', async () => {
				const { first, omitted, last, input_headers } = await fetch_with_init(
					{ headers: { 'x-original': 'retained' } },
					{},
					{ repeat: true }
				);
				for (const result of [first, last]) {
					expect(result.headers.cookie).toContain('fetch-init=secret');
					expect(result.headers.authorization).toBe('parent-authorization');
				}
				expect(omitted.headers.cookie).toBeUndefined();
				expect(omitted.headers.authorization).toBeUndefined();
				expect(input_headers).toEqual({ 'x-original': 'retained' });
			});
		}
	});

	test('does not forward accept-language to internal fetch when the request has none', async () => {
		// unlike browsers and fetch, a bare http client sends no accept-language header
		const html = await new Promise((fulfil) => {
			http.get(
				`${origin}/load/fetch-request-headers`,
				{ headers: { accept: '*/*', 'user-agent': 'node' } },
				(res) => {
					let body = '';
					res.on('data', (chunk) => (body += chunk));
					res.on('end', () => fulfil(body));
				}
			);
		});
		const headers = JSON.parse(
			/** @type {RegExpMatchArray} */ (/<pre>(.+?)<\/pre>/s.exec(html))[1]
		);
		expect(headers.accept).toBe('*/*');
		expect(headers['accept-language']).toBeUndefined();
	});

	test('includes origin header on non-GET internal request', async () => {
		const { document } = await load('/load/fetch-origin-internal');
		expect(document.querySelector('h1')?.textContent).toBe(`origin: ${origin}`);
	});

	test('includes origin header on external request', async () => {
		const { port } = await start_server((req, res) => {
			if (req.url === '/') {
				res.writeHead(200, {
					'content-type': 'application/json',
					'access-control-allow-origin': '*'
				});

				res.end(JSON.stringify({ origin: req.headers.origin }));
			} else {
				res.writeHead(404);
				res.end('not found');
			}
		});

		const { document } = await load(`/load/fetch-origin-external?port=${port}`);
		expect(document.querySelector('h1')?.textContent).toBe(`origin: ${origin}`);
	});

	test('does not run when using invalid request methods', async () => {
		const load_url = '/load';

		let response = await get(load_url, {
			method: 'OPTIONS'
		});

		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(response.headers.get('allow')).toBe('GET, HEAD, OPTIONS');

		const actions_url = '/actions/enhance';
		response = await get(actions_url, {
			method: 'OPTIONS'
		});

		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(response.headers.get('allow')).toBe('GET, HEAD, OPTIONS, POST');
	});

	test('allows logging URL search params', async () => {
		const { document } = await load('/load/server-log-search-param');

		expect(document.querySelector('p')?.textContent).toBe('hello world');
	});
});

describe('Routing', () => {
	test('event.params are available in handle', async () => {
		const response = await get('/routing/params-in-handle/banana');
		expect(await response.json()).toStrictEqual({
			key: '/routing/params-in-handle/[x]',
			params: { x: 'banana' }
		});
	});

	test('/favicon.ico is a valid route', async () => {
		const response = await get('/favicon.ico');
		expect(response.status).toBe(200);

		const data = await response.json();
		expect(data).toEqual({ surprise: 'lol' });
	});

	test('falls back to page actions if sibling endpoint has no POST handler', async () => {
		const response = await get('/endpoint-output/actions-with-endpoint', {
			method: 'POST',
			body: new URLSearchParams(),
			headers: {
				accept: 'application/json',
				origin
			}
		});

		expect(response.status).toBe(200);
		expect((await response.json()).type).toBe('success');
	});
});

describe('Shadowed pages', () => {
	test('Action can return undefined', async () => {
		const response = await get('/shadowed/simple/post', {
			method: 'POST',
			body: new URLSearchParams(),
			headers: {
				accept: 'application/json',
				origin
			}
		});

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			type: 'success',
			status: 204,
			location: '/shadowed/simple/post'
		});
	});

	test('action response includes the stripped landing location', async () => {
		const response = await get('/actions/cross-page/destination?redirectTo=%2Fdashboard&/failure', {
			method: 'POST',
			body: new URLSearchParams({ username: 'paolo' }),
			headers: {
				accept: 'application/json',
				origin
			}
		});

		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({
			type: 'failure',
			status: 400,
			location: '/actions/cross-page/destination?redirectTo=%2Fdashboard',
			data: '[{"problem":1,"username":2},"invalid","paolo"]'
		});
	});

	test('Action fail() returns matching HTTP status code', async () => {
		const response = await get('/actions/form-errors', {
			method: 'POST',
			body: new URLSearchParams(),
			headers: {
				accept: 'application/json',
				origin
			}
		});

		expect(response.status).toBe(400);
		const body = await response.json();
		expect(body.type).toBe('failure');
		expect(body.status).toBe(400);
	});
});

describe('setHeaders', () => {
	test('allows multiple set-cookie headers with different values', async () => {
		const response = await get('/headers/set-cookie/sub');
		const cookies = response.headers.getSetCookie().join('\n');

		expect(cookies).toMatch('cookie1=value1');
		expect(cookies).toMatch('cookie2=value2');
	});
});

describe('cookies', () => {
	test('cookie.stringifySetCookie created correct cookie header string', async () => {
		const response = await get('/cookies/serialize');
		const cookies = response.headers.getSetCookie().join('\n');

		expect(cookies).toMatch('before=before');
		expect(cookies).toMatch('after=after');
		expect(cookies).toMatch('endpoint=endpoint');
	});
});

describe('Miscellaneous', () => {
	test('handles responses with immutable headers', async () => {
		const response = await get('/immutable-headers');
		expect(response.status).toBe(200);
		expect(await response.text()).toBe('foo');
	});

	test('does not send x-sveltekit-version header on document responses', async () => {
		const response = await get('/');
		expect(response.headers.get('x-sveltekit-version')).toBeNull();
	});

	test('sends x-sveltekit-version header on data responses', async () => {
		const response = await get('/__data.json');
		expect(response.headers.get('x-sveltekit-version')).toBeTruthy();
	});
});

describe('reroute', () => {
	test('Apply reroute when directly accessing a page', async () => {
		const { document } = await load('/reroute/basic/a');
		expect(document.querySelector('h1')?.textContent).toContain(
			'Successfully rewritten, URL should still show a: /reroute/basic/a'
		);
	});

	test('Apply async reroute when directly accessing a page', async () => {
		const { document } = await load('/reroute/async/a', {
			headers: { cookie: 'reroute-cookie=yes' }
		});
		expect(document.querySelector('h1')?.textContent).toContain(
			'Successfully rewritten, URL should still show a: /reroute/async/a'
		);
	});

	test('Returns a 500 response if reroute throws an error on the server', async () => {
		const response = await get('/reroute/error-handling/server-error');
		expect(response.status).toBe(500);
	});

	test('Returns a 400 response if reroute rewrites a malformed pathname', async () => {
		const response = await get('/%c0%ae/reroute/malformed');
		expect(response.status).toBe(400);
	});
});

describe('init', () => {
	test('init server hook is called once before the load function', async () => {
		let { document } = await load('/init-hooks');
		expect(document.querySelector('p')?.textContent).toBe('1');
		({ document } = await load('/init-hooks'));
		expect(document.querySelector('p')?.textContent).toBe('1');
	});
});

describe('getRequestEvent', () => {
	test('getRequestEvent works in server endpoints', async () => {
		const response = await get('/get-request-event/endpoint');
		expect(await response.text()).toBe('hello from hooks.server.js');
	});
});

describe('$app/forms', () => {
	test('deserialize works on the server', async () => {
		const response = await get('/serialization-form-non-enhanced/server-deserialize');
		expect(await response.json()).toEqual({ data: 'It works!' });
	});
});

describe('$app/env', () => {
	test.skipIf(dev)('treeshakes dev check', async () => {
		const code = fs.readFileSync(
			path.join(root, '.svelte-kit/output/server/entries/pages/treeshaking/dev/_page.svelte.js'),
			'utf-8'
		);
		expect(code).not.toContain('not prod');
	});

	test.skipIf(dev)('treeshakes browser check', async () => {
		const code = fs.readFileSync(
			path.join(
				root,
				'.svelte-kit/output/server/entries/pages/treeshaking/browser/_page.svelte.js'
			),
			'utf-8'
		);
		expect(code).not.toMatch('client');
	});
});

describe('web workers', () => {
	test.skipIf(dev)(
		'worker files emitted by the server build are copied to the client output',
		() => {
			const workers = path.join(root, '.svelte-kit/output/client/_app/immutable/workers');
			expect(fs.readdirSync(workers).some((file) => file.startsWith('worker-'))).toBe(true);
		}
	);
});

describe('tracing', () => {
	/**
	 * @param {import('../../../../types.js').SpanTree} span
	 * @param {string} name
	 * @returns {import('../../../../types.js').SpanTree | null}
	 */
	function find_span(span, name) {
		if (span.name === name) {
			return span;
		}
		for (const child of span.children || []) {
			const found = find_span(child, name);
			if (found) return found;
		}
		return null;
	}

	test('correct spans are created for a regular navigation', async () => {
		const test_id = randomBytes(8).toString('hex');
		await get(`/tracing/one/two/three/four/five?test_id=${test_id}`);
		const traces = read_traces(test_id);
		expect(traces.length).toBeGreaterThan(0);

		const trace = traces[0];
		const trace_id = trace.trace_id;

		// Verify root span structure
		expect(trace).toEqual({
			name: 'sveltekit.handle.root',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/one/two/three/[...four]',
				'http.method': 'GET',
				'http.url': expect.stringContaining(`/tracing/one/two/three/four/five?test_id=${test_id}`),
				'sveltekit.is_data_request': false,
				'sveltekit.is_sub_request': false,
				test_id
			},
			links: [],
			trace_id,
			span_id: expect.any(String),
			children: expect.arrayContaining([
				expect.objectContaining({
					name: 'sveltekit.handle.sequenced.set_tracing_test_id',
					attributes: {}
				})
			])
		});

		// Find and verify the resolve.root span
		const resolve_root_span = find_span(trace, 'sveltekit.resolve');
		expect(resolve_root_span).not.toBeNull();
		expect(resolve_root_span).toEqual({
			name: 'sveltekit.resolve',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/one/two/three/[...four]',
				'http.response.status_code': 200,
				'http.response.body.size': expect.stringMatching(/^\d+$/)
			},
			links: [],
			trace_id,
			span_id: expect.any(String),
			parent_span_id: expect.any(String),
			children: [
				{
					name: 'sveltekit.load',
					status: { code: 0 },
					start_time: [expect.any(Number), expect.any(Number)],
					end_time: [expect.any(Number), expect.any(Number)],
					attributes: {
						'sveltekit.load.node_id': 'src/routes/+layout.server.js',
						'sveltekit.load.node_type': '+layout.server',
						'sveltekit.load.environment': 'server',
						'http.route': '/tracing/one/two/three/[...four]'
					},
					links: [],
					trace_id,
					span_id: expect.any(String),
					parent_span_id: expect.any(String),
					children: []
				},
				{
					name: 'sveltekit.load',
					status: { code: 0 },
					start_time: [expect.any(Number), expect.any(Number)],
					end_time: [expect.any(Number), expect.any(Number)],
					attributes: {
						'sveltekit.load.node_id': 'src/routes/+layout.js',
						'sveltekit.load.node_type': '+layout',
						'sveltekit.load.environment': 'server',
						'http.route': '/tracing/one/two/three/[...four]'
					},
					links: [],
					trace_id,
					span_id: expect.any(String),
					parent_span_id: expect.any(String),
					children: []
				}
			]
		});
	});

	test('correct spans are created for HttpError', async () => {
		const test_id = randomBytes(8).toString('hex');
		const response = await get(`/tracing/http-error?test_id=${test_id}`);
		expect(response.status).toBe(500);

		const traces = read_traces(test_id);
		const trace_id = traces[0].trace_id;
		const trace = traces[0];

		// Verify root span structure
		expect(trace).toEqual({
			name: 'sveltekit.handle.root',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/http-error',
				'http.method': 'GET',
				'http.url': expect.stringContaining(`/tracing/http-error?test_id=${test_id}`),
				'sveltekit.is_data_request': false,
				'sveltekit.is_sub_request': false,
				test_id
			},
			links: [],
			trace_id,
			span_id: expect.any(String),
			children: expect.arrayContaining([
				expect.objectContaining({
					name: 'sveltekit.handle.sequenced.set_tracing_test_id',
					attributes: {}
				})
			])
		});

		// Find and verify the resolve.root span
		const resolve_root_span = find_span(trace, 'sveltekit.resolve');
		expect(resolve_root_span).not.toBeNull();
		expect(resolve_root_span).toEqual({
			name: 'sveltekit.resolve',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/http-error',
				'http.response.status_code': 500,
				'http.response.body.size': expect.stringMatching(/^\d+$/)
			},
			links: [],
			trace_id,
			span_id: expect.any(String),
			parent_span_id: expect.any(String),
			children: expect.arrayContaining([
				expect.objectContaining({
					name: 'sveltekit.load',
					status: { code: 2, message: 'Internal server error from tracing test' },
					attributes: expect.objectContaining({
						'sveltekit.load.node_id': 'src/routes/tracing/http-error/+page.server.js',
						'sveltekit.load.result.type': 'known_error',
						'sveltekit.load.result.status': 500,
						'sveltekit.load.result.message': 'Internal server error from tracing test'
					})
				})
			])
		});
	});

	test('correct spans are created for Redirect', async () => {
		const test_id = randomBytes(8).toString('hex');
		const r1 = await get(`/tracing/redirect?test_id=${test_id}`);
		expect(r1.status).toBe(307);

		const r2 = await get(/** @type {string} */ (r1.headers.get('location')));
		expect(r2.status).toBe(200);

		const traces = read_traces(test_id);
		expect(traces).toHaveLength(2);
		const redirect_trace_id = traces[0].trace_id;
		const destination_trace_id = traces[1].trace_id;

		const redirect_trace = traces[0];
		const destination_trace = traces[1];

		// Verify redirect trace root span structure
		expect(redirect_trace).toEqual({
			name: 'sveltekit.handle.root',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/redirect',
				'http.method': 'GET',
				'http.url': expect.stringContaining(`/tracing/redirect?test_id=${test_id}`),
				'sveltekit.is_data_request': false,
				'sveltekit.is_sub_request': false,
				test_id
			},
			links: [],
			trace_id: redirect_trace_id,
			span_id: expect.any(String),
			children: expect.arrayContaining([
				expect.objectContaining({
					name: 'sveltekit.handle.sequenced.set_tracing_test_id',
					attributes: {}
				})
			])
		});

		// Find and verify the redirect resolve.root span
		const redirect_resolve_root_span = find_span(redirect_trace, 'sveltekit.resolve');
		expect(redirect_resolve_root_span).not.toBeNull();
		expect(redirect_resolve_root_span).toEqual({
			name: 'sveltekit.resolve',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/redirect',
				'http.response.status_code': 307,
				'http.response.body.size': expect.stringMatching(/^\d+$|^unknown$/)
			},
			links: [],
			trace_id: redirect_trace_id,
			span_id: expect.any(String),
			parent_span_id: expect.any(String),
			children: expect.arrayContaining([
				expect.objectContaining({
					name: 'sveltekit.load',
					status: { code: 0 },
					attributes: expect.objectContaining({
						'sveltekit.load.node_id': 'src/routes/tracing/redirect/+page.server.js',
						'sveltekit.load.result.type': 'redirect',
						'sveltekit.load.result.status': 307,
						'sveltekit.load.result.location': `/tracing/one/two/three/four/five?test_id=${test_id}`
					})
				})
			])
		});

		// Verify destination trace root span structure
		expect(destination_trace).toEqual({
			name: 'sveltekit.handle.root',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/one/two/three/[...four]',
				'http.method': 'GET',
				'http.url': expect.stringContaining(`/tracing/one/two/three/four/five?test_id=${test_id}`),
				'sveltekit.is_data_request': false,
				'sveltekit.is_sub_request': false,
				test_id
			},
			links: [],
			trace_id: destination_trace_id,
			span_id: expect.any(String),
			children: expect.arrayContaining([
				expect.objectContaining({
					name: 'sveltekit.handle.sequenced.set_tracing_test_id',
					attributes: {}
				})
			])
		});

		// Find and verify the destination resolve.root span
		const destination_resolve_root_span = find_span(destination_trace, 'sveltekit.resolve');
		expect(destination_resolve_root_span).not.toBeNull();
		expect(destination_resolve_root_span).toEqual({
			name: 'sveltekit.resolve',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/one/two/three/[...four]',
				'http.response.status_code': 200,
				'http.response.body.size': expect.stringMatching(/^\d+$/)
			},
			links: [],
			trace_id: destination_trace_id,
			span_id: expect.any(String),
			parent_span_id: expect.any(String),
			children: [
				{
					name: 'sveltekit.load',
					status: { code: 0 },
					start_time: [expect.any(Number), expect.any(Number)],
					end_time: [expect.any(Number), expect.any(Number)],
					attributes: {
						'sveltekit.load.node_id': 'src/routes/+layout.server.js',
						'sveltekit.load.node_type': '+layout.server',
						'sveltekit.load.environment': 'server',
						'http.route': '/tracing/one/two/three/[...four]'
					},
					links: [],
					trace_id: destination_trace_id,
					span_id: expect.any(String),
					parent_span_id: expect.any(String),
					children: []
				},
				{
					name: 'sveltekit.load',
					status: { code: 0 },
					start_time: [expect.any(Number), expect.any(Number)],
					end_time: [expect.any(Number), expect.any(Number)],
					attributes: {
						'sveltekit.load.node_id': 'src/routes/+layout.js',
						'sveltekit.load.node_type': '+layout',
						'sveltekit.load.environment': 'server',
						'http.route': '/tracing/one/two/three/[...four]'
					},
					links: [],
					trace_id: destination_trace_id,
					span_id: expect.any(String),
					parent_span_id: expect.any(String),
					children: []
				}
			]
		});
	});

	test('correct spans are created for regular Error', async () => {
		const test_id = randomBytes(8).toString('hex');
		const response = await get(`/tracing/regular-error?test_id=${test_id}`);
		expect(response.status).toBe(500);

		const traces = read_traces(test_id);
		const trace_id = traces[0].trace_id;
		const trace = traces[0];

		// Verify root span structure
		expect(trace).toEqual({
			name: 'sveltekit.handle.root',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/regular-error',
				'http.method': 'GET',
				'http.url': expect.stringContaining(`/tracing/regular-error?test_id=${test_id}`),
				'sveltekit.is_data_request': false,
				'sveltekit.is_sub_request': false,
				test_id
			},
			links: [],
			trace_id,
			span_id: expect.any(String),
			children: expect.arrayContaining([
				expect.objectContaining({
					name: 'sveltekit.handle.sequenced.set_tracing_test_id',
					attributes: {}
				})
			])
		});

		// Find and verify the resolve.root span
		const resolve_root_span = find_span(trace, 'sveltekit.resolve');
		expect(resolve_root_span).not.toBeNull();
		expect(resolve_root_span).toEqual({
			name: 'sveltekit.resolve',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/regular-error',
				'http.response.status_code': 500,
				'http.response.body.size': expect.stringMatching(/^\d+$/)
			},
			links: [],
			trace_id,
			span_id: expect.any(String),
			parent_span_id: expect.any(String),
			children: expect.arrayContaining([
				expect.objectContaining({
					name: 'sveltekit.load',
					status: { code: 2, message: 'Regular error from tracing test' },
					attributes: expect.objectContaining({
						'sveltekit.load.node_id': 'src/routes/tracing/regular-error/+page.server.js',
						'sveltekit.load.result.type': 'unknown_error'
					})
				})
			])
		});
	});

	test('correct spans are created for non-error object', async () => {
		const test_id = randomBytes(8).toString('hex');
		const response = await get(`/tracing/non-error-object?test_id=${test_id}`);
		expect(response.status).toBe(500);

		const traces = read_traces(test_id);
		const trace_id = traces[0].trace_id;
		const trace = traces[0];

		// Verify root span structure
		expect(trace).toEqual({
			name: 'sveltekit.handle.root',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/non-error-object',
				'http.method': 'GET',
				'http.url': expect.stringContaining(`/tracing/non-error-object?test_id=${test_id}`),
				'sveltekit.is_data_request': false,
				'sveltekit.is_sub_request': false,
				test_id
			},
			links: [],
			trace_id,
			span_id: expect.any(String),
			children: expect.arrayContaining([
				expect.objectContaining({
					name: 'sveltekit.handle.sequenced.set_tracing_test_id',
					attributes: {}
				})
			])
		});

		// Find and verify the resolve.root span
		const resolve_root_span = find_span(trace, 'sveltekit.resolve');
		expect(resolve_root_span).not.toBeNull();
		expect(resolve_root_span).toEqual({
			name: 'sveltekit.resolve',
			status: { code: 0 },
			start_time: [expect.any(Number), expect.any(Number)],
			end_time: [expect.any(Number), expect.any(Number)],
			attributes: {
				'http.route': '/tracing/non-error-object',
				'http.response.status_code': 500,
				'http.response.body.size': expect.stringMatching(/^\d+$/)
			},
			links: [],
			trace_id,
			span_id: expect.any(String),
			parent_span_id: expect.any(String),
			children: expect.arrayContaining([
				expect.objectContaining({
					name: 'sveltekit.load',
					status: { code: 2 },
					attributes: expect.objectContaining({
						'sveltekit.load.node_id': 'src/routes/tracing/non-error-object/+page.server.js',
						'sveltekit.load.result.type': 'unknown_error'
					})
				})
			])
		});
	});

	test('correct spans are created for a +server handler', async () => {
		const test_id = randomBytes(8).toString('hex');
		const response = await get(`/tracing/endpoint?test_id=${test_id}`);
		expect(response.status).toBe(200);

		const traces = read_traces(test_id);
		const resolve_root_span = find_span(traces[0], 'sveltekit.resolve');
		expect(resolve_root_span).not.toBeNull();
		expect(resolve_root_span?.children).toEqual([
			expect.objectContaining({
				name: 'sveltekit.endpoint',
				status: { code: 0 },
				attributes: {
					'http.route': '/tracing/endpoint',
					'http.method': 'GET',
					'custom.attribute': 'endpoint'
				}
			})
		]);
	});

	test('correct spans are created for an Error thrown by a +server handler', async () => {
		const test_id = randomBytes(8).toString('hex');
		const response = await get(`/tracing/endpoint-error?test_id=${test_id}`);
		expect(response.status).toBe(500);

		const traces = read_traces(test_id);
		const resolve_root_span = find_span(traces[0], 'sveltekit.resolve');
		expect(resolve_root_span).not.toBeNull();
		expect(resolve_root_span?.children).toEqual([
			expect.objectContaining({
				name: 'sveltekit.endpoint',
				status: { code: 2, message: 'Regular error from tracing endpoint test' },
				attributes: expect.objectContaining({
					'http.route': '/tracing/endpoint-error',
					'sveltekit.endpoint.result.type': 'unknown_error'
				})
			})
		]);
	});

	test('correct spans are created for a remote function call', async () => {
		/**
		 * same as `hash` in `src/utils/hash.js`, which can't be imported here
		 * @param {string} value
		 */
		function hash(value) {
			let h = 5381;
			let i = value.length;
			while (i) h = (h * 33) ^ value.charCodeAt(--i);
			return (h >>> 0).toString(36);
		}

		// in dev, remote modules are only registered once something on the server imports them
		expect((await get('/tracing/remote')).status).toBe(200);

		const file = 'src/routes/tracing/remote/data.remote.js';
		const test_id = randomBytes(8).toString('hex');
		const response = await get(`/_app/remote/${hash(file)}/get_message?test_id=${test_id}`);
		expect(response.status).toBe(200);

		const traces = read_traces(test_id);
		const remote_span = find_span(traces[0], 'sveltekit.remote.call');
		expect(remote_span).toEqual(
			expect.objectContaining({
				status: { code: 0 },
				attributes: {
					'sveltekit.remote.call.id': `${hash(file)}/get_message`,
					'sveltekit.remote.call.type': 'query',
					'sveltekit.remote.call.name': 'get_message',
					'sveltekit.remote.call.file': file
				}
			})
		);
	});
});

describe.skipIf(dev)('asset preload', () => {
	test('does not inject Link headers', async () => {
		const response = await get('/asset-preload');

		const header = response.headers.get('link');
		expect(header).toBeNull();
	});

	test('injects <link> tags', async () => {
		const response = await get('/asset-preload');

		const body = await response.text();

		expect(body).toContain('rel="modulepreload"');
		expect(body).toContain('as="font"');
		expect(body).toMatch(/href="[^"]+\/shlop\.[^".]+\.woff2"/);
		expect(body).toMatch(/href="[^"]+\/shlop\.var\.[^".]+\.woff2"/);
		// the emitted file name is sanitized, but the filter matched on the original `shlop+bold.woff2`
		expect(body).toMatch(/href="[^"]+\/shlop_bold\.[^".]+\.woff2"/);
	});
});

describe('Streaming', () => {
	test("Discarded promises from server load functions don't hang SSR request", async () => {
		let error;
		try {
			await (await get('/streaming/discarded-promise')).text();
		} catch (e) {
			error = e;
		}

		expect(error).toBeUndefined();
	});
});
