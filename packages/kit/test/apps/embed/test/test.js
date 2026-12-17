import process from 'node:process';
import { expect } from '@playwright/test';
import { test, variant } from '../../../utils.js';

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
});

test.describe('build', () => {
	test.skip(() => !!process.env.DEV);

	test('loads layout and page CSS with build.cssCodeSplit overrides', async ({ page }) => {
		await page.goto('/css-code-split');

		const stylesheets = page.locator('link[rel="stylesheet"]');
		await expect(stylesheets).toHaveCount(variant === 'split-client' ? 2 : 1);
		if (variant === 'inline-styles') {
			await expect(stylesheets).toHaveAttribute('disabled', '');
			expect(await page.locator('style').textContent()).toContain('_app/immutable/assets/');
		}
		await expect(page.locator('h1')).toHaveCSS('color', 'rgb(0, 0, 255)');
		await expect(page.locator('p')).toHaveCSS('color', 'rgb(255, 0, 0)');

		// Rolldown can deduplicate the server's ?url asset with the layout's CSS.
		const url = await page.getByRole('link').getAttribute('href');
		if (!url) throw new Error('Stylesheet URL not found');
		await expect(await page.request.get(url)).toBeOK();
	});
});
