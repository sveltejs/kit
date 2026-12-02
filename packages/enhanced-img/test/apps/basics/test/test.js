import { expect, test } from '@playwright/test';

test('images are properly rendered', async ({ page }) => {
	await page.goto('/');

	const birdsImg = page.locator('#birds');
	await expect(birdsImg).toBeVisible();
	await expect(birdsImg).toHaveAttribute('alt', 'birds');

	const logoImg = page.locator('#logo');
	await expect(logoImg).toBeVisible();
	await expect(logoImg).toHaveAttribute('alt', 'Svelte logo');

	const playwrightImg = page.locator('#playwright');
	await expect(playwrightImg).toBeVisible();
	await expect(playwrightImg).toHaveAttribute('alt', 'Playwright logo');
});

test.describe('served from an unknown path', () => {
	const proxy_path = '/proxy';

	/** @param {import('@playwright/test').Page} page */
	async function proxy(page) {
		// simulate a reverse proxy that mounts the app at `/proxy`: images that escape it fail to load
		await page.route('**/*', async (route) => {
			const url = new URL(route.request().url());
			if (!url.pathname.startsWith(`${proxy_path}/`)) return route.abort();
			url.pathname = url.pathname.slice(proxy_path.length);
			await route.fulfill({ response: await route.fetch({ url: url.href }) });
		});
	}

	/** @param {import('@playwright/test').Page} page */
	async function expect_loaded(page) {
		for (const id of ['#birds', '#playwright', '#logo']) {
			await expect
				.poll(() =>
					page.locator(id).evaluate((img) => /** @type {HTMLImageElement} */ (img).naturalWidth > 0)
				)
				.toBe(true);
		}
	}

	test('images are relative to the page', async ({ page }) => {
		await proxy(page);
		await page.goto(`${proxy_path}/nested/deep`);
		await expect_loaded(page);
	});

	test('images load after client-side navigation', async ({ page }) => {
		await proxy(page);
		await page.goto(`${proxy_path}/`);
		await page.locator('a', { hasText: 'nested' }).click();
		await page.waitForURL(`**${proxy_path}/nested/deep`);
		await expect_loaded(page);
	});

	test.describe('without JavaScript', () => {
		test.use({ javaScriptEnabled: false });

		test('images are relative to the page', async ({ page }) => {
			await proxy(page);
			await page.goto(`${proxy_path}/nested/deep`);
			expect(await page.locator('#birds').getAttribute('src')).toMatch(/^\.\.\//);
			await expect_loaded(page);
		});
	});
});
