import * as fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import { location } from '../../../../../../test-utils/deploy.js';

// the app is built and served from a deploy copy, see test-utils/serve.js
const build = path.join(location(process.cwd()), 'build');

test('generates a fallback page', async ({ page }) => {
	expect(fs.existsSync(path.join(build, '200.html'))).toBeTruthy();

	await page.goto('/path-base/fallback/a/b/c');
	expect(await page.textContent('h1')).toEqual('the fallback page was rendered');
});

test('does not prerender pages without prerender=true', () => {
	expect(fs.existsSync(path.join(build, 'index.html'))).toBeFalsy();
});

test('prerenders page with prerender=true', () => {
	expect(fs.existsSync(path.join(build, 'about.html'))).toBeTruthy();
});

test('renders content in fallback page when JS runs', async ({ page }) => {
	await page.goto('/path-base/');
	expect(await page.textContent('h1')).toEqual('This page was not prerendered');
});

test('loads assets from the build output instead of `paths.assets`', async ({ page }) => {
	/** @type {string[]} */
	const requests = [];
	page.on('request', (request) => requests.push(request.url()));

	await page.goto('/path-base/about');
	expect(await page.textContent('h1')).toEqual('This page was prerendered');
	expect(requests.filter((url) => url.startsWith('https://cdn.example.com'))).toEqual([]);
});

test('serves precompressed files', async ({ request }) => {
	const response = await request.get('/path-base/_app/version.json', {
		headers: { 'accept-encoding': 'br' }
	});
	expect(response.headers()['content-encoding']).toBe('br');
});

test('serves hashed files with an immutable cache-control header', async ({ request }) => {
	const [file] = fs.globSync('_app/immutable/entry/start.*.js', { cwd: build });
	const response = await request.get(`/path-base/${file}`);
	expect(response.headers()['cache-control']).toBe('public,max-age=31536000,immutable');
});

test('renders error page for missing page', async ({ page }) => {
	const response = await page.goto('/path-base/nosuchpage');
	expect(response?.status()).toBe(200);
	expect(await page.textContent('h1')).toEqual('404');
});

test('uses correct environment variables for fallback page (mode = staging)', async ({ page }) => {
	await page.goto('/path-base/fallback/x/y/z');
	expect(await page.textContent('b')).toEqual('42');
});

test.describe(() => {
	// this has to be inside a test.describe block or at the top-level of the module
	test.use({ javaScriptEnabled: false });

	test('fallback page includes root layout styles before CSR starts', async ({ page }) => {
		/** @type {string[]} */
		const requests = [];
		page.on('request', (request) => {
			const url = request.url();
			if (url.endsWith('.css')) requests.push(url);
		});
		await page.goto('/path-base/');
		expect(requests.length).toBe(1);
	});
});
