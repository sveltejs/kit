import fs from 'node:fs';
import process from 'node:process';
import { expect } from '@playwright/test';
import { test } from '../../../utils.js';

test.skip(({ javaScriptEnabled }) => javaScriptEnabled);

test.describe.configure({ mode: 'parallel' });

test.describe('Skipped client build', () => {
	test.skip(!!process.env.DEV);

	test('omits client build output', async () => {
		const files = fs.existsSync('.svelte-kit/output/client/_app/immutable/nodes');
		expect(files).toBe(false);
	});

	test('copies Vite imported assets', async ({ page, request }) => {
		await page.goto('/assets');
		const src = await page.locator('img').getAttribute('src');
		if (!src) throw new Error('Image src not found on /assets page');

		const img_response = await request.get(src);
		expect(img_response.status()).toBe(200);
	});

	test('only keeps the assets that the server reads in the server output', () => {
		const files = fs.readdirSync('.svelte-kit/output/server/_app/immutable/assets');
		expect(files).toEqual([expect.stringMatching(/^server-only\..+\.txt$/)]);
	});

	test('inlines styles', async ({ page }) => {
		await page.goto('/assets');
		expect(await page.locator('style').textContent()).toContain('color: purple');
	});

	test('copies static assets', async ({ request }) => {
		const public_asset_response = await request.get('/asset.json');
		expect(public_asset_response.status()).toBe(200);
	});

	test('copies web workers', async ({ page, request }) => {
		await page.goto('/assets');

		const worker_url = await page.getByTestId('worker').getAttribute('href');
		if (!worker_url) throw new Error('Worker href not found on /assets page');

		const worker_response = await request.get(worker_url);
		expect(worker_response.status()).toBe(200);
	});

	test('lists immutable files in `$app/manifest`', async ({ page }) => {
		await page.goto('/assets');

		const paths = await page.locator('li').allTextContents();
		const files = fs
			.readdirSync('.svelte-kit/output/client/_app/immutable', {
				recursive: true,
				withFileTypes: true
			})
			.filter((file) => file.isFile() && !file.name.startsWith('server-only'));

		expect(await page.locator('p').textContent()).toContain('server only');
		expect(paths.join()).not.toContain('server-only');
		expect(paths).toHaveLength(files.length);
	});
});
