import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { create_stubs } from '../../../../platform.js';
import { location } from '../../../../../../test-utils/deploy.js';

test('worker', async ({ page }) => {
	await page.goto('/');
	await expect(page.locator('h1')).toContainText('Sum: 3');
});

test('cloudflare:workers', async ({ request }) => {
	const res = await request.get('/env');
	expect(await res.text()).toBe('from cloudflare.config.ts');
	if (!process.env.DEV) {
		expect(res.headers()['x-instrumented']).toBe('from cloudflare.config.ts');
	}
});

test('$app/env/private reads text bindings from cloudflare.config.ts', async ({ request }) => {
	const res = await request.get('/env/private');
	expect(await res.text()).toBe('from cloudflare.config.ts');
});

test('Request.cf', async ({ request }) => {
	const res = await request.get('cf');
	const cf = await res.json();
	expect(cf.colo).toBeDefined();
});

test('read from $app/server works', async ({ request }) => {
	const content = fs.readFileSync(
		path.resolve(import.meta.dirname, '../src/routes/read/file.txt'),
		'utf-8'
	);
	const response = await request.get('/read');
	expect(await response.text()).toBe(content);
	const subpath = await request.get('/read/subpath');
	expect(await subpath.text()).toBe(content);
});

test('static and prerendered assets', async ({ request }) => {
	const asset = await request.get('/asset.txt');
	expect(await asset.text()).toBe('static asset\n');
	if (!process.env.DEV) {
		expect(asset.headers()['x-static-asset']).toBe('true');
		const redirect = await request.get('/redirect.txt', { maxRedirects: 0 });
		expect(redirect.status()).toBe(302);
		expect(redirect.headers().location).toBe('/asset.txt');
	}
	const prerendered = await request.get('/static');
	expect(await prerendered.text()).toBe('prerendered response');
});

test('prerendering throws', async ({ request }) => {
	test.skip(!!process.env.DEV);
	const res = await request.get('/prerender');
	const body = await res.text();
	expect(body).toContain('Cannot access `get` on the `KV` binding outside the Workers runtime');
	expect(body).toContain('Cannot use cloudflare:sockets outside the Workers runtime');
});

test('env can be read at the top level of a module', async ({ request }) => {
	const res = await request.get('/top-level');
	expect(await res.json()).toEqual({ greeting: 'from cloudflare.config.ts', kv: 'object' });
});

test('prerendering reads text, JSON and secret bindings', async ({ page }) => {
	test.skip(!!process.env.DEV);
	await page.goto('/prerendered');
	await expect(page.locator('h1')).toHaveText('from cloudflare.config.ts');
	await expect(page.locator('#json')).toHaveText('cloudflare.config.ts');
	await expect(page.locator('#secret')).toHaveText('a secret');
});

test('remote modules can import cloudflare:workers', async ({ page }) => {
	await page.goto('/remote/platform');

	// a click before the page hydrates does nothing
	await expect(async () => {
		await page.locator('button').click();
		await expect(page.locator('button')).toHaveText('from cloudflare.config.ts', { timeout: 500 });
	}).toPass();
});

test('CommonJS dependencies can require Node builtins', async ({ request }) => {
	const res = await request.get('/cjs-node-builtin');
	expect(await res.text()).toMatch(/^[0-9a-f]{16}$/);
});

test('dependencies resolve the workerd export condition', async ({ request }) => {
	const res = await request.get('/conditions');
	expect(await res.text()).toBe('workerd');
});

test('Cloudflare builtin stubs have the same exports as the real modules', async ({ request }) => {
	test.skip(!!process.env.DEV, 'the stubs are used during dev');
	// not public API
	const internal = ['internalNewHttpClient'];
	const real = await (await request.get('/exports')).json();
	for (const [module, stub] of create_stubs()) {
		const expected = real[module].filter((name) => !internal.includes(name));
		expect(Object.keys(await import(stub)).sort(), module).toEqual(expected.sort());
	}
});

test('imports WebAssembly modules', async ({ request }) => {
	const res = await request.get('/wasm');
	expect(await res.text()).toBe('3');
});

test('leaves text that looks like a WebAssembly import alone', async ({ request }) => {
	const res = await request.get('/wasm-text');
	expect(await res.text()).toBe("import module from './add.wasm';");
});

test('imported content cannot publish other files', () => {
	test.skip(!!process.env.DEV);
	// the post that /content imports names the cloudflare config
	const app = location(path.resolve(import.meta.dirname, '..'));
	const assets = path.join(
		app,
		'.cloudflare/output/v1/workers/default/assets/_app/immutable/assets'
	);
	const published = fs.readdirSync(assets).filter((file) => file.startsWith('cloudflare'));
	expect(published).toEqual([]);
});
