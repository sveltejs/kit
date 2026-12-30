import * as fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { expect, test } from '@playwright/test';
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

test.describe('error page', () => {
	test.beforeEach(async ({ page }) => {
		// static hosts respond with the file at whichever URL was requested
		await page.route(/\/missing$/, (route) =>
			route.fulfill({ path: path.join(build, '404.html'), status: 404 })
		);
	});

	test('hydrates at any depth', async ({ page }) => {
		/** @type {Error[]} */
		const errors = [];
		page.on('pageerror', (error) => errors.push(error));

		await page.goto('/a/b/missing');
		await expect(page.locator('code')).toHaveText('/a/b/missing');
		await page.click('button');
		await expect(page.locator('button')).toHaveText('1');
		await expect(page.locator('nav')).toHaveText('server data, server data, 42, 404');
		expect(errors).toEqual([]);
	});

	test('ignores a route that matches the URL', async ({ page }) => {
		await page.goto('/posts/missing');
		await page.click('button');
		await expect(page.locator('button')).toHaveText('1');
		await expect(page.locator('output')).toHaveText('{"route":null,"params":{}}');

		// the root layout's data depends on the route, so it has to be loaded again
		await page.click('a');
		await expect(page.locator('h1')).toHaveText('hello');
		await expect(page.locator('footer')).toHaveText('/posts/[slug]');
	});

	test.describe(() => {
		test.use({ javaScriptEnabled: false });

		test('is rendered at build time', async ({ page }) => {
			await page.goto('/a/b/missing');
			await expect(page.locator('h1')).toHaveText('404: Not Found');
			await expect(page.locator('nav')).toHaveText('server data, server data, 42, 404');
		});
	});
});
