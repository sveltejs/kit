import { expect, test } from '@playwright/test';

test('SSR', async ({ page }) => {
	await page.goto('/');
	await expect(page.locator('h1')).toContainText('Hello world!');
});

test('CSR', async ({ page }) => {
	await page.goto('/');
	await expect(page.locator('button')).toContainText('Toggle: false');
	await page.locator('button').click();
	await expect(page.locator('button')).toContainText('Toggle: true');
});

test('loads external dependencies', async ({ request }) => {
	const response = await request.get('/external-dependency');
	expect(await response.text()).toBe('server-side-dep implementation');
});

test('loads bundled Svelte dependencies', async ({ request }) => {
	const response = await request.get('/svelte-dependency');
	expect(await response.text()).toBe('server-side Svelte dependency');
});

test('renders components from bundled Svelte dependencies', async ({ page }) => {
	await page.goto('/svelte-dependency/component');
	await expect(page.locator('p')).toHaveText('Hello from a Svelte dependency');
});

test('sets X-Accel-Buffering header on text/event-stream responses', async ({ request }) => {
	const response = await request.get('/event-stream');
	expect(response.headers()['content-type']).toContain('text/event-stream');
	expect(response.headers()['x-accel-buffering']).toBe('no');
});

test('sets X-Accel-Buffering header on text/event-stream responses with parameters', async ({
	request
}) => {
	const response = await request.get('/event-stream/charset');
	expect(response.headers()['content-type']).toBe('text/event-stream; charset=utf-8');
	expect(response.headers()['x-accel-buffering']).toBe('no');
});

test('sets X-Accel-Buffering header on text/event-stream responses with immutable headers', async ({
	request
}) => {
	const response = await request.get('/event-stream/proxied');
	expect(response.status()).toBe(200);
	expect(response.headers()['x-accel-buffering']).toBe('no');
	expect(await response.text()).toBe('data: hello\n\n');

	// the server is still alive
	expect((await request.get('/event-stream')).status()).toBe(200);
});

test('does not set X-Accel-Buffering header on other responses', async ({ request }) => {
	const response = await request.get('/');
	expect(response.headers()['x-accel-buffering']).toBeUndefined();
});

test('initializes dynamic env before instrumentation', async ({ request }) => {
	const response = await request.get('/instrumentation-env');
	expect(await response.json()).toEqual({ value: 'available' });
});

test('records the size, content hash and compressed variants of each file', async ({ request }) => {
	expect(await (await request.get('/a+b.txt')).text()).toBe('plus');

	const identity = await request.get('/range.txt', { headers: { 'accept-encoding': 'identity' } });
	expect(identity.headers()['content-length']).toBe('10');
	const etag = identity.headers()['etag'];
	expect(etag).toBeTruthy();
	const cached = await request.get('/range.txt', {
		headers: { 'accept-encoding': 'identity', 'if-none-match': etag }
	});
	expect(cached.status()).toBe(304);

	const gzip = await request.get('/range.txt', { headers: { 'accept-encoding': 'gzip' } });
	expect(gzip.headers()['content-encoding']).toBe('gzip');
	expect(await gzip.text()).toBe('0123456789');
	expect(gzip.headers()['etag']).not.toBe(etag);
});

test('records aliases for html files', async ({ request }) => {
	for (const path of ['/page', '/sub/']) {
		const response = await request.get(path);
		expect(response.status(), path).toBe(200);
		expect(response.headers()['content-type']).toBe('text/html;charset=utf-8');
	}
});

test('serves static files with percent signs in their names', async ({ request }) => {
	for (const [path, body] of [
		['/100%25.txt', 'percent'],
		['/percent%25/', '<h1>percent directory</h1>\n']
	]) {
		const response = await request.get(path);
		expect(response.status(), path).toBe(200);
		expect(await response.text(), path).toBe(body);
	}
});

test('serves prerendered paths with percent signs', async ({ request }) => {
	for (const [path, body] of [
		['/prerendered-%25.txt', 'prerendered percent'],
		['/prerendered-reserved/a%2Fb.txt', 'a/b']
	]) {
		const response = await request.get(path);
		expect(response.status(), path).toBe(200);
		expect(await response.text(), path).toBe(body);
	}
});

test('serves prerendered directories with percent signs and their redirects', async ({
	request
}) => {
	const page = await request.get('/prerendered-%25/');
	expect(page.status()).toBe(200);
	expect(await page.text()).toContain('<h1>prerendered percent directory</h1>');

	const redirect = await request.get('/prerendered-%25', { maxRedirects: 0 });
	expect(redirect.status()).toBe(308);
	expect(redirect.headers()['location']).toBe('./prerendered-%25/');
});

test('uses the content types from the manifest', async ({ request }) => {
	// https://github.com/sveltejs/kit/issues/13753
	expect((await request.get('/test.ico')).headers()['content-type']).toBe('image/x-icon');
	expect((await request.get('/prerendered.ico')).headers()['content-type']).toBe('image/x-icon');
});

test('does not record dotfiles, except .well-known', async ({ request }) => {
	expect((await request.get('/.hidden')).status()).toBe(404);
	expect(await (await request.get('/.well-known/thing.txt')).text()).toBe('wk');
});

test('serves prerendered pages and redirects to their canonical path', async ({ request }) => {
	const page = await request.get('/prerendered-page');
	expect(page.headers()['content-type']).toBe('text/html;charset=utf-8');
	expect(await page.text()).toContain('prerendered');

	const redirect = await request.get('/prerendered-page/', { maxRedirects: 0 });
	expect(redirect.status()).toBe(308);
	expect(redirect.headers()['location']).toBe('../prerendered-page');
});

test('serves immutable assets with an immutable cache header', async ({ request }) => {
	const html = await (await request.get('/')).text();
	const [asset] = /** @type {RegExpMatchArray} */ (html.match(/\/_app\/immutable\/[^"']+\.js/));

	const response = await request.get(asset);
	expect(response.status()).toBe(200);
	expect(response.headers()['cache-control']).toBe('public,max-age=31536000,immutable');
});

test('reads plugin-emitted server-only assets via read() without serving them publicly', async ({
	request
}) => {
	const response = await request.get('/server-only-asset');
	expect(response.status()).toBe(200);
	expect(await response.text()).toBe('secret server data');

	const direct = await request.get('/server-only/data.txt');
	expect(direct.status()).toBe(404);
});
