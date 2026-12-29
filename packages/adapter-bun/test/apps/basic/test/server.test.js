import { expect, test } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { location } from '../../../../../../test-utils/deploy.js';

const compiled = process.env.COMPILE === 'true';

// the copy of the app that `webServer` builds and runs
const app = location(path.resolve(import.meta.dirname, '..'), true);

test('provides the Bun server on platform', async ({ request }) => {
	const response = await request.get('/platform');
	const platform = await response.json();

	expect(platform.address).toBeTruthy();
	expect(platform.server).toBe(true);
	expect(platform.id).toEqual(expect.any(String));
	expect(platform.protocol).toBe('http');
	expect(platform.pendingRequests).toBeGreaterThanOrEqual(1);
	expect(platform.pendingWebSockets).toBe(0);
	expect(platform.subscribers).toBe(0);
});

test('keeps production dependencies external', async ({ request }) => {
	// TODO drop the skip once Bun bundles css-tree's createRequire (oven-sh/bun#36564)
	test.skip(compiled, 'executables bundle dependencies, which breaks jsdom');
	const response = await request.get('/dependency');
	expect(response.status()).toBe(200);
	expect(await response.text()).toBe('hello from a dependency');
});

test('runs server instrumentation before accepting requests', async ({ request }) => {
	const response = await request.get('/instrumented');
	expect(response.status()).toBe(200);
	expect(await response.text()).toBe('true');
});

test('serves static files and answers HEAD without a body', async ({ request }) => {
	const response = await request.get('/data.json');
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toContain('application/json');
	expect(await response.json()).toEqual({ message: 'hello from a static file' });

	const head = await request.head('/data.json');
	expect(head.status()).toBe(200);
	expect(head.headers()['content-length']).toBe(response.headers()['content-length']);
	expect(await head.text()).toBe('');
});

for (const [url, content_type, body] of [
	['/sub/', 'text/html;charset=utf-8', 'directory index'],
	['/encoded%20name.txt', 'text/plain;charset=utf-8', 'encoded filename'],
	['/encoded%20name.tx%74', 'text/plain;charset=utf-8', 'encoded filename'],
	['/.well-known/adapter-bun.txt', 'text/plain;charset=utf-8', 'adapter bun']
]) {
	test(`serves ${url} with its MIME type`, async ({ request }) => {
		const response = await request.get(url);
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toBe(content_type);
		expect(await response.text()).toContain(body);
	});
}

test('revalidates static files and serves byte ranges', async ({ request }) => {
	const initial = await request.get('/data.json');
	const body = await initial.text();

	if (compiled) {
		const etag = initial.headers()['etag'];
		expect(etag).toBeTruthy();
		const cached = await request.get('/data.json', { headers: { 'if-none-match': etag } });
		expect(cached.status()).toBe(304);
	} else {
		const last_modified = initial.headers()['last-modified'];
		expect(last_modified).toBeTruthy();
		const cached = await request.get('/data.json', {
			headers: { 'if-modified-since': last_modified }
		});
		expect(cached.status()).toBe(304);

		const range = await request.get('/data.json', { headers: { range: 'bytes=0-3' } });
		expect(range.status()).toBe(206);
		expect(range.headers()['accept-ranges']).toBe('bytes');
		expect(range.headers()['content-range']).toBe(`bytes 0-3/${body.length}`);
		expect(await range.text()).toBe(body.slice(0, 4));
	}
});

test('serves prerendered pages, endpoints, and canonical redirects', async ({ request }) => {
	const page = await request.get('/prerendered/');
	expect(page.status()).toBe(200);
	expect(await page.text()).toContain('Prerendered');

	const icon = await request.get('/prerendered.ico');
	expect(icon.status()).toBe(200);
	expect(icon.headers()['content-type']).toBe('image/x-icon');
	expect(await icon.body()).toEqual(Buffer.from([0, 0, 1, 0]));

	const redirect = await request.get('/prerendered?via=test', { maxRedirects: 0 });
	expect(redirect.status()).toBe(308);
	expect(redirect.headers()['location']).toBe('./prerendered/?via=test');
});

test('uses SvelteKit for non-GET requests that share a static pathname', async ({ request }) => {
	// the adapter assumes TLS terminates upstream, so the origin it computes is https
	const response = await request.post('/data.json', {
		headers: { origin: 'https://localhost:4174' }
	});
	expect(response.status()).toBe(200);
	expect(await response.json()).toEqual({ message: 'hello from a server endpoint' });
});

test('makes imported assets available to $app/server read', async ({ request }) => {
	const response = await request.get('/read');
	expect(response.status()).toBe(200);
	expect(await response.text()).toBe('Hello from $app/server read\n');
});

test('sets immutable caching only on generated immutable assets', async ({ request }) => {
	const document = await request.get('/');
	const asset = /["']([^"']*_app\/immutable\/[^"']+)["']/.exec(await document.text())?.[1];
	expect(asset).toBeTruthy();

	const immutable = await request.get(/** @type {string} */ (asset));
	expect(immutable.headers()['cache-control']).toBe('public,max-age=31536000,immutable');

	// Bun serves the file natively, checking the build-time validator itself
	const revalidated = await request.get(/** @type {string} */ (asset), {
		headers: { 'if-none-match': immutable.headers()['etag'] }
	});
	expect(revalidated.status()).toBe(304);
	const head = await request.head(/** @type {string} */ (asset));
	expect(head.status()).toBe(200);
	expect(head.headers()['content-length']).toBe(immutable.headers()['content-length']);

	const regular = await request.get('/data.json');
	expect(regular.headers()['cache-control']).toBeUndefined();
});

test('embeds precompressed assets in executables', async ({ request }) => {
	test.skip(!compiled, 'only executables are built with precompress');

	const identity = await request.get('/data.json', { headers: { 'accept-encoding': 'identity' } });
	expect(identity.headers()['content-encoding']).toBeUndefined();

	const compressed = await request.get('/data.json', { headers: { 'accept-encoding': 'br' } });
	expect(compressed.headers()['content-encoding']).toBe('br');
	expect(await compressed.json()).toEqual(await identity.json());
});

test('disables timeouts and proxy buffering for server-sent events', async ({ request }) => {
	const events = await request.get('/event-stream');
	expect(events.headers()['content-type']).toContain('text/event-stream');
	expect(events.headers()['x-accel-buffering']).toBe('no');

	const regular = await request.get('/platform');
	expect(regular.headers()['x-accel-buffering']).toBeUndefined();
});

test.describe('custom server', () => {
	test.skip(compiled, 'the build is an executable, without a `handler.js`');

	test('runs in front of SvelteKit', async () => {
		await check_custom_server('bun', ['custom-server.js']);
	});

	test('can be compiled into an executable', async () => {
		execFileSync('bun', ['compile-custom-server.js'], { cwd: app, stdio: 'inherit' });
		await check_custom_server(path.join(app, 'custom-server'));
	});
});

/**
 * @param {string} command
 * @param {string[]} [args]
 */
async function check_custom_server(command, args = []) {
	const child = spawn(command, args, {
		cwd: app,
		// read through `options`, so the custom server does not collide with the generated one
		env: { ...process.env, MY_CUSTOM_PORT: '0' },
		stdio: ['ignore', 'pipe', 'inherit']
	});

	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let timeout;

	try {
		const url = await new Promise((fulfil, reject) => {
			let output = '';
			child.stdout.on('data', (chunk) => {
				output += chunk;
				const line = output.split('\n', 2);
				if (line.length === 2) fulfil(line[0]);
			});
			child.on('error', reject);
			child.on('exit', (code) => reject(new Error(`custom server exited with ${code}`)));
			timeout = setTimeout(() => reject(new Error('custom server did not start')), 10000);
		});

		const custom = await fetch(new URL('/custom', url));
		expect(await custom.text()).toBe('handled before SvelteKit');

		const platform = await fetch(new URL('/platform', url));
		expect(platform.headers.get('x-custom-server')).toBe('true');
		expect((await platform.json()).server).toBe(true);

		const instrumented = await fetch(new URL('/instrumented', url));
		expect(await instrumented.text()).toBe('true');

		// the static routes bypass `fetch`
		const file = await fetch(new URL('/data.json', url));
		expect(await file.json()).toEqual({ message: 'hello from a static file' });
		expect(file.headers.get('x-custom-server')).toBeNull();
	} finally {
		clearTimeout(timeout);
		child.kill();
	}
}
