import process from 'node:process';
import { expect } from '@playwright/test';
import { test } from '../../../utils.js';

/** @typedef {import('@playwright/test').Response} Response */

test.describe.configure({ mode: 'parallel' });

test.describe('embed', () => {
	test('serves embedded components in page', async ({ page, javaScriptEnabled }) => {
		await page.goto('/embed');

		if (javaScriptEnabled) {
			await expect(page.getByTestId('a')).toHaveText('a (browser)');
			await expect(page.getByTestId('b')).toHaveText('b (browser)');
		} else {
			expect(await page.textContent('[data-testid="a"]')).toBe('a (server)');
			expect(await page.textContent('[data-testid="b"]')).toBe('b (server)');
		}
	});

	test('keeps the streamed data of each component separate', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled);

		await page.goto('/embed');
		await expect(page.getByTestId('streamed-a')).toHaveText('streamed a');
		await expect(page.getByTestId('streamed-b')).toHaveText('streamed b');
	});
});

test('checks whether the adapter supports `read` during dev but not the build', async ({
	request
}) => {
	const text = async (/** @type {string} */ path) => (await request.get(path)).text();
	const content = 'hello from a file\n';

	expect(await text('/read')).toContain(
		process.env.DEV ? 'in `/read` when using `test-adapter`' : content
	);
	expect(await text('/read/supported')).toBe(content);
	expect(await text('/read/prerendered')).toBe(content);
});

test.describe('build', () => {
	test.skip(() => !!process.env.DEV);

	test('loads a single stylesheet when build.cssCodeSplit is false', async ({ page }) => {
		await page.goto('/css-code-split');

		await expect(page.locator('link[rel="stylesheet"]')).toHaveCount(1);
		await expect(page.locator('h1')).toHaveCSS('color', 'rgb(0, 0, 255)');
		await expect(page.locator('p')).toHaveCSS('color', 'rgb(255, 0, 0)');
	});
});
