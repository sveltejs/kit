import { expect } from '@playwright/test';
import { test } from '../../../utils.js';

/** @typedef {import('@playwright/test').Response} Response */

test.skip(({ javaScriptEnabled }) => !javaScriptEnabled);

test.describe.configure({ mode: 'parallel' });

test.describe('hash based navigation', () => {
	test('server rendering is disabled', async ({ request }) => {
		const response = await request.get('/');
		const text = await response.text();

		expect(text).not.toContain('<p');
	});

	test('navigation works', async ({ page }) => {
		await page.goto('/');
		await expect(page.locator('p')).toHaveText('home');

		await page.locator('a[href="/#/a"]').click();
		await expect(page.locator('p')).toHaveText('a');
		let url = new URL(page.url());
		expect(url.pathname).toBe('/');
		expect(url.hash).toBe('#/a');

		await page.locator('button[data-goto]').click();
		await expect(page.locator('p')).toHaveText('b');
		url = new URL(page.url());
		expect(url.pathname).toBe('/');
		expect(url.hash).toBe('#/b');

		await page.locator('a[href="/#/a#b"]').click();
		await expect(page.locator('p')).toHaveText('a');
		url = new URL(page.url());
		expect(url.pathname).toBe('/');
		expect(url.hash).toBe('#/a#b');

		await page.locator('button[data-shallow]').click();
		await expect(page.locator('p')).toHaveText('a');
		url = new URL(page.url());
		expect(url.pathname).toBe('/');
		expect(url.hash).toBe('#/b');

		await page.locator('button[data-shallow-replace]').click();
		await expect(page.locator('p')).toHaveText('a');
		url = new URL(page.url());
		expect(url.pathname).toBe('/');
		expect(url.hash).toBe('#/a#b');
	});

	test('navigates to correct page on load', async ({ page }) => {
		await page.goto('/#/a');
		await expect(page.locator('p')).toHaveText('a');
	});

	test('navigation works with URL encoded characters', async ({ page }) => {
		await page.goto('/?query=%23abc#/%23test');
		await expect(page.locator('p')).toHaveText('home');
		// hashchange event
		await page.goto('/?query=%23abc#/a%23test');
		await expect(page.locator('p')).toHaveText('a');
	});

	test('route id and params are correct', async ({ page }) => {
		await page.goto('/#/b/123');
		await expect(page.locator('p[data-data]')).toHaveText('{"slug":"123"} /b/[slug] /#/b/123');
		await expect(page.locator('p[data-page]')).toHaveText('{"slug":"123"} /b/[slug] /#/b/123');

		await page.goto('/');
		await page.locator('a[href="/#/b/456"]').click();
		await expect(page.locator('p[data-data]')).toHaveText('{"slug":"456"} /b/[slug] /#/b/456');
		await expect(page.locator('p[data-page]')).toHaveText('{"slug":"456"} /b/[slug] /#/b/456');
	});

	test('reroute works', async ({ page }) => {
		await page.goto('/');

		await page.locator('a[href="/#/reroute-a"]').click();
		await expect(page.locator('p')).toHaveText('rerouted');
		let url = new URL(page.url());
		expect(url.hash).toBe('#/reroute-a');

		await page.goto('/');

		await page.locator('a[href="/#/reroute-b"]').click();
		await expect(page.locator('p')).toHaveText('rerouted');
		url = new URL(page.url());
		expect(url.hash).toBe('#/reroute-b');
	});

	test('relative anchor works', async ({ page }) => {
		await page.goto('/#/anchor');

		await page.locator('a[href="#test"]').click();
		await page.waitForURL('#/anchor#test');
		await expect(page.locator('#test')).toHaveText('#test');
		const url = new URL(page.url());
		expect(url.hash).toBe('#/anchor#test');
	});

	test('navigation history works', async ({ page }) => {
		await page.goto('/');

		await page.locator('a[href="/#/a"]').click();
		await page.waitForURL('/#/a');

		await page.locator('a[href="/#/b"]').click();
		await page.waitForURL('/#/b');

		await page.goBack();
		expect(page.locator('p')).toHaveText('a');

		await page.goForward();
		expect(page.locator('p')).toHaveText('b');
	});

	test('sequential focus navigation point is set correctly', async ({ page, browserName }) => {
		const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
		await page.goto('/#/focus');
		await page.evaluate("addEventListener('hashchange', () => (window.hashchanged = true))");
		await page.locator('a[href="#/focus/a#p"]').click();
		await page.waitForURL('#/focus/a#p');
		await expect(page.locator('body')).toBeFocused();
		await page.keyboard.press(tab);
		await expect(page.locator('#button3')).toBeFocused();
		await expect(page.locator('button[id="button3"]')).toBeFocused();
		expect(await page.evaluate('window.hashchanged')).toBe(undefined);
	});

	test('does not look up an empty anchor id on navigation', async ({ page }) => {
		await page.addInitScript(`
			window.empty_id_lookups = [];
			const get_element_by_id = Document.prototype.getElementById;
			Document.prototype.getElementById = function (id) {
				if (id === '') window.empty_id_lookups.push(new Error().stack);
				return get_element_by_id.call(this, id);
			};
		`);

		await page.goto('/');
		await page.locator('a[href="/#/a"]').click();
		await expect(page.locator('p')).toHaveText('a');

		// on failure, the captured stack traces reveal which call site made the empty lookup
		expect(await page.evaluate('window.empty_id_lookups')).toEqual([]);
	});

	test('does not look up an empty anchor id when resetting focus to a real anchor', async ({
		page
	}) => {
		await page.addInitScript(`
			window.empty_id_lookups = [];
			const get_element_by_id = Document.prototype.getElementById;
			Document.prototype.getElementById = function (id) {
				if (id === '') window.empty_id_lookups.push(new Error().stack);
				return get_element_by_id.call(this, id);
			};
		`);

		await page.goto('/#/focus');
		await page.locator('a[href="#/focus/a#p"]').click();
		await page.waitForURL('#/focus/a#p');

		// `reset_focus` sets the sequential focus navigation starting point to the
		// anchor. This exercises the branch that looks up a real anchor and restores
		// the hash from `element.id`, so the hash must be preserved exactly.
		expect(new URL(page.url()).hash).toBe('#/focus/a#p');
		expect(await page.evaluate('window.empty_id_lookups')).toEqual([]);
	});

	test('resolve works', async ({ page }) => {
		await page.goto('/#/resolve');
		await page.locator('a', { hasText: 'go to home' }).click();
		await expect(page.locator('p')).toHaveText('home');
		const url = new URL(page.url());
		expect(url.pathname).toBe('/');
		expect(url.hash).toBe('#/');
	});

	test('does not report an error when redirecting to another origin', async ({ page }) => {
		/** @type {string[]} */
		const errors = [];
		page.on('console', (message) => {
			if (message.text().startsWith('handleError')) errors.push(message.text());
		});

		await page.route('https://example.com/sign-in', (route) =>
			route.fulfill({ contentType: 'text/html', body: '<h1>sign in</h1>' })
		);

		await page.goto('/');
		await page.evaluate(() => (location.hash = '#/redirect-external'));
		await expect(page.locator('h1')).toHaveText('sign in');
		expect(errors).toEqual([]);
	});
});
