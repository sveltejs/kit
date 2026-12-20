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

test('computed image sources are evaluated once per update', async ({ page }) => {
	await page.goto('/');
	const image = page.locator('#computed');
	await expect(image).toHaveAttribute('width', '100');
	await expect(image).toHaveAttribute('height', '1');
	await page.getByRole('button', { name: 'Resize' }).click();
	await expect(image).toHaveAttribute('width', '200');
	await expect(image).toHaveAttribute('height', '2');
});
