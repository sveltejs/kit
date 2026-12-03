import * as fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import adapter from '@sveltejs/adapter-static';
import { location } from '../../../../../../test-utils/deploy.js';

// the app is built and served from a deploy copy, see test-utils/serve.js
const build = path.join(location(process.cwd()), 'build');

test('generates HTML files', () => {
	expect(fs.existsSync(path.join(build, 'index.html'))).toBeTruthy();
});

test('prerenders a page', async ({ page }) => {
	await page.goto('/');
	expect(await page.textContent('h1')).toEqual('This page was prerendered');
	expect(await page.textContent('p')).toEqual('answer: 42');
});

test('prerenders an unreferenced endpoint with explicit `prerender` setting', async () => {
	expect(fs.existsSync(path.join(build, 'endpoint/explicit.json'))).toBeTruthy();
});

test('prerenders a referenced endpoint with implicit `prerender` setting', async () => {
	expect(fs.existsSync(path.join(build, 'endpoint/implicit.json'))).toBeTruthy();
});

test('exposes public env vars to the client', async ({ page }) => {
	await page.goto('/public-env');
	expect(await page.textContent('h1')).toEqual('The answer is 42');
	expect(await page.textContent('h2')).toEqual('The dynamic answer is 42');
});

test.describe('vite preview', () => {
	test('serves 404.html for unknown URLs', async ({ page }) => {
		const response = await page.goto('/nosuchpage');
		expect(response?.status()).toBe(404);
		expect(await page.textContent('h1')).toEqual('custom 404 page');
	});

	test('redirects a directory to add the trailing slash', async ({ request }) => {
		const response = await request.get('/directory?a=1', { maxRedirects: 0 });
		expect(response.status()).toBe(308);
		expect(response.headers().location).toBe('./directory/?a=1');
	});

	test('fails to start when the build output is missing', () => {
		const { vite } = adapter({ pages: 'does-not-exist' });
		const config = { appDir: '_app', outDir: '.svelte-kit', paths: { base: '', assets: '' } };
		const [plugin] = /** @type {any} */ (vite)({ config }).plugins;

		expect(() => plugin.configurePreviewServer({})).toThrow(/`does-not-exist` does not exist/);
	});

	test('answers a CORS preflight request', async ({ request }) => {
		const response = await request.fetch('/endpoint/explicit.json', {
			method: 'OPTIONS',
			headers: { origin: 'http://localhost:3000', 'access-control-request-method': 'GET' }
		});
		expect(response.status()).toBe(204);
		expect(response.headers()['access-control-allow-origin']).toBe('http://localhost:3000');
	});

	test('responds with 405 to methods other than GET, HEAD and OPTIONS', async ({ request }) => {
		const response = await request.post('/');
		expect(response.status()).toBe(405);
	});
});
