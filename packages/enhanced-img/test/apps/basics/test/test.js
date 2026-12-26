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

for (const [id, method] of [
	['birds', 'static markup'],
	['globbed-birds', 'a glob import']
]) {
	test(`optimizes a mixed-case image used via ${method}`, async ({ page }) => {
		await page.goto('/');

		const picture = page.locator(`picture:has(> #${id})`);
		await expect(picture.locator('img')).toBeVisible();
		await expect(picture.locator('source[type="image/webp"]')).toHaveAttribute('srcset', /\S/);
	});
}
