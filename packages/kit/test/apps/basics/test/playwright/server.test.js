import process from 'node:process';
import { expect } from '@playwright/test';
import { test } from '../../../../utils.js';

/** @typedef {import('@playwright/test').Response} Response */

test.skip(({ javaScriptEnabled }) => javaScriptEnabled);

test.describe.configure({ mode: 'parallel' });

test.describe('Endpoints', () => {
	test('Prerendered +server.js called from a non-prerendered +server.js works', async ({
		baseURL
	}) => {
		const res = await fetch(`${baseURL}/prerendering/prerendered-endpoint/proxy`);

		expect(res.status).toBe(200);
		expect(await res.json()).toStrictEqual({
			message: 'Im prerendered and called from a non-prerendered +page.server.js'
		});
	});

	test('Partially Prerendered +server.js called from a non-prerendered +server.js works', async ({
		baseURL
	}) => {
		for (const [description, url] of [
			['direct', `${baseURL}/prerendering/prerendered-endpoint/api-with-param/prerendered`],
			[
				'proxied',
				`${baseURL}/prerendering/prerendered-endpoint/proxy?api-with-param-option=prerendered`
			]
		]) {
			await test.step(description, async () => {
				const res = await fetch(url);

				expect(res.status).toBe(200);
				expect(await res.json()).toStrictEqual({
					message: 'Im prerendered and called from a non-prerendered +page.server.js'
				});
			});
		}
	});

	// TODO all the remaining tests in this section are really only testing
	// setResponse, since we're not otherwise changing anything on the response.
	// might be worth making these unit tests instead
	// TODO see above
});

test.describe('Errors', () => {
	test('returns 400 when accessing a malformed URI', async ({ page }) => {
		const response = await page.goto('/%c0%ae%c0%ae/etc/passwd');
		expect(/** @type {Response} */ (response).status()).toBe(400);
		await expect(page.locator('#message')).toContainText('Malformed URI');
	});
});

test.describe('Routing', () => {
	test('Vite trailing slash redirect for prerendered pages retains URL query string', async ({
		request
	}) => {
		if (process.env.DEV) return;

		let response = await request.get('/routing/prerendered/trailing-slash/always?a=1');
		expect(new URL(response.url()).search).toBe('?a=1');

		response = await request.get('/routing/prerendered/trailing-slash/never/?a=1');
		expect(new URL(response.url()).search).toBe('?a=1');

		response = await request.get('/routing/prerendered/trailing-slash/ignore/?a=1');
		expect(new URL(response.url()).search).toBe('?a=1');
	});
});

test.describe('Static files', () => {
	test('static files', async ({ request }) => {
		let response = await request.get('/static.json');
		expect(await response.json()).toBe('static file');

		response = await request.get('/subdirectory/static.json');
		expect(await response.json()).toBe('subdirectory file');

		expect(response.headers()['access-control-allow-origin']).toBe('*');

		response = await request.get('/favicon.ico');
		expect(response.status()).toBe(200);

		// .ico files should be served with the correct Content-Type
		// https://github.com/sveltejs/kit/issues/13753
		response = await request.get('/test.ico');
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toBe('image/x-icon');
	});

	for (const [range, content_range, body] of [
		['bytes=0-0', 'bytes 0-0/10', 'a'],
		['bytes=-3', 'bytes 7-9/10', 'hij'],
		['bytes=7-', 'bytes 7-9/10', 'hij'],
		['bytes=7-99', 'bytes 7-9/10', 'hij']
	]) {
		test(`static response for Range: ${range}`, async ({ request }) => {
			const response = await request.get('/range.txt?query', { headers: { range } });
			expect(response.status()).toBe(206);
			expect.soft(response.headers()).toMatchObject({
				'accept-ranges': 'bytes',
				'content-type': 'text/plain',
				'content-range': content_range,
				'content-length': String(body.length)
			});
			expect(await response.text()).toBe(body);
		});
	}

	for (const [path, body] of [
		['/unknown-mime.unknownext', 'unknown MIME type'],
		['/no-extension', 'no file extension']
	]) {
		test(`static response omits Content-Type for ${path}`, async ({ request }) => {
			const response = await request.get(path);
			expect(response.status()).toBe(200);
			expect(await response.text()).toBe(body + '\n');
			expect(response.headers()).not.toHaveProperty('content-type');
		});
	}

	test('static response for an unsatisfiable range', async ({ request }) => {
		const response = await request.get('/range.txt', { headers: { range: 'bytes=10-' } });
		expect(response.status()).toBe(416);
		expect(response.headers()['content-range']).toBe('bytes */10');
		expect(await response.text()).toBe('');
	});

	test('static responses ignore unsupported ranges and non-GET ranges', async ({ request }) => {
		const url = '/range.txt';
		const range = { range: 'bytes=0-1' };
		const head = await request.head(url, { headers: range });
		expect.soft(head.status()).toBe(200);
		expect.soft(head.headers()['content-length']).toBe('10');
		expect.soft(head.headers()).not.toHaveProperty('content-range');
		expect.soft(await head.text()).toBe('');

		for (const response of [
			await request.put(url, { headers: range }),
			await request.get(url, { headers: { range: 'bytes=0-1,4-5' } }),
			await request.get(url, { headers: { ...range, 'if-range': '"stale"' } })
		]) {
			expect.soft(response.status()).toBe(200);
			expect.soft(response.headers()).not.toHaveProperty('content-range');
			expect.soft(await response.text()).toBe('abcdefghij');
		}
	});

	test('static responses preserve dev and preview cache headers', async ({ request }) => {
		const url = '/range.txt';
		const response = await request.get(url);
		const headers = response.headers();
		expect(headers['last-modified']).toBe(new Date(headers['last-modified']).toUTCString());

		if (process.env.DEV) {
			expect(headers['cache-control']).toBe('no-cache');
			const etag = headers.etag;
			expect(etag).toMatch(/^W\/"10-\d+"$/);
			const conditional = await request.get(url, {
				headers: { 'if-none-match': `"other", ${etag.slice(2)}`, range: 'bytes=0-1' }
			});
			expect(conditional.status()).toBe(304);
			expect(conditional.headers().etag).toBe(etag);
			expect(conditional.headers()['cache-control']).toBe('no-cache');
			expect(await conditional.text()).toBe('');

			const weak = await request.get(url, { headers: { range: 'bytes=0-1', 'if-range': etag } });
			expect(weak.status()).toBe(200);
			expect(await weak.text()).toBe('abcdefghij');
		} else {
			expect(headers).not.toHaveProperty('etag');
			expect(headers).not.toHaveProperty('cache-control');
		}
	});

	test('static response preserves dev and preview HTML lookup', async ({ request }) => {
		const file = await request.get('/subdirectory/index.html');
		expect(file.status()).toBe(200);
		expect(file.headers()['content-type']).toBe('text/html;charset=utf-8');
		expect(await file.text()).toContain('<title>Directory index</title>');

		for (const [path, title] of [
			['/subdirectory/', 'File alias'],
			['/subdirectory/index', 'Directory index']
		]) {
			const response = await request.get(path);
			expect(response.status()).toBe(process.env.DEV ? 404 : 200);
			if (!process.env.DEV) expect(await response.text()).toContain(`<title>${title}</title>`);
		}
	});

	test('preview serves prerendered dependencies with ranges and validators', async ({
		request
	}) => {
		test.skip(!!process.env.DEV);
		const url = '/reroute/api/prerendered';
		const full = await request.get(url);
		expect(full.status()).toBe(200);
		expect((await full.text()).trim()).toBe('/reroute/async/b');
		const { etag } = full.headers();
		expect(etag).toMatch(/^W\/"\d+-\d+"$/);
		expect(full.headers()['cache-control']).toBe('public,max-age=0,must-revalidate');

		const partial = await request.get(url, { headers: { range: 'bytes=0-0' } });
		expect(partial.status()).toBe(206);
		expect(partial.headers()['content-range']).toBe(
			`bytes 0-0/${full.headers()['content-length']}`
		);
		expect(partial.headers()['content-length']).toBe('1');
		expect(partial.headers()).not.toHaveProperty('content-type');
		expect(await partial.text()).toBe('/');

		const conditional = await request.get(url, { headers: { 'if-none-match': etag } });
		expect(conditional.status()).toBe(304);
		expect(conditional.headers().etag).toBe(etag);
		expect(await conditional.text()).toBe('');
	});

	test('does not use Vite to serve contents of static directory', async ({ request }) => {
		const response = await request.get('/static/static.json');
		expect(response.status()).toBe(process.env.DEV ? 403 : 404);
	});

	test('Vite serves assets in allowed directories', async ({ page, request }) => {
		await page.goto('/asset-import');
		const path = await page.getAttribute('img[alt=potatoes]', 'src');
		if (!path) throw new Error('Could not determine path');

		const r1 = await request.get(path);
		expect(r1.status()).toBe(200);
		expect(await r1.text()).toBeTruthy();

		// check that we can fetch a route which overlaps with the name of a file
		const r2 = await request.get('/package.json');
		expect(r2.status()).toBe(200);
		expect(await r2.json()).toEqual({ works: true });
	});

	if (process.platform !== 'win32') {
		test('Serves symlinked asset', async ({ request }) => {
			const response = await request.get('/symlink-from/hello.txt');
			expect(response.status()).toBe(200);
			expect(await response.text()).toBe('hello');
		});
	}

	test('returns 404 for Chrome DevTools workspaces request', async ({ request }) => {
		const response = await request.get('/.well-known/appspecific/com.chrome.devtools.json');
		expect(response.status()).toBe(404);
		expect(await response.text()).toBe('not found');
	});
});

test.describe('Miscellaneous', () => {
	test('does not serve version.json with an immutable cache header', async ({ request }) => {
		// this isn't actually a great test, because caching behaviour is down to adapters.
		// but it's better than nothing
		const response = await request.get('/_app/version.json');
		const headers = response.headers();
		expect(headers['cache-control'] || '').not.toContain('immutable');
	});

	test('serves prerendered non-latin pages', async ({ request }) => {
		const response = await request.get('/prerendering/中文');
		expect(response.status()).toBe(200);
	});
});

test.describe('reroute', () => {
	test('Apply async prerendered reroute when directly accessing a page', async ({ page }) => {
		await page.goto('/reroute/async/c');
		expect(await page.textContent('h1')).toContain(
			'Successfully rewritten, URL should still show a: /reroute/async/c'
		);
	});

	test('Apply reroute to prerendered page when directly accessing a page', async ({ page }) => {
		await page.goto('/reroute/prerendered/to-destination');
		expect(await page.textContent('h1')).toContain('reroute that points to prerendered page works');
	});
});
