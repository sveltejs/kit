import process from 'node:process';
import { expect } from '@playwright/test';
import { test, variant } from '../../../utils.js';
import { readdirSync, readFileSync } from 'node:fs';

test.describe.configure({ mode: 'parallel' });

test.describe('base path', () => {
	test.skip(variant !== 'paths-assets');

	test('serves a useful 404 when visiting unprefixed path', async ({ request }) => {
		const html = await request.get('/slash/', { headers: { Accept: 'text/html' } });
		expect(html.status()).toBe(404);
		expect(await html.text()).toBe(
			'The server is configured with a public base URL of /path-base - did you mean to visit <a href="/path-base/slash/">/path-base/slash/</a> instead?'
		);

		const plain = await request.get('/slash/');
		expect(plain.status()).toBe(404);
		expect(await plain.text()).toBe(
			'The server is configured with a public base URL of /path-base - did you mean to visit /path-base/slash/ instead?'
		);
	});

	test('serves /', async ({ page, javaScriptEnabled }) => {
		await page.goto('/path-base/');

		expect(await page.textContent('h1')).toBe('I am in the template');
		expect(await page.textContent('h2')).toBe("We're on index.svelte");

		const mode = process.env.DEV ? 'dev' : 'prod';
		expect(await page.textContent('p')).toBe(
			`Hello from the ${javaScriptEnabled ? 'client' : 'server'} in ${mode} mode!`
		);
	});

	test('serves files in source directory', async ({ request, javaScriptEnabled }) => {
		test.skip(!process.env.DEV || !javaScriptEnabled);

		const response = await request.get('/path-base/source/pages/test.txt');
		expect(response.ok()).toBe(true);
		expect(await response.text()).toBe('hello there world\n');
	});

	test('paths available on server side', async ({ page, javaScriptEnabled }) => {
		await page.goto('/path-base/base/');
		expect(await page.textContent('[data-source="base"]')).toBe(
			javaScriptEnabled ? '/path-base/' : '../'
		);
		expect(await page.textContent('[data-source="assets"]')).toBe('/_svelte_kit_assets/');
	});

	test('loads javascript', async ({ page, javaScriptEnabled }) => {
		await page.goto('/path-base/base/');
		expect(await page.textContent('button')).toBe('clicks: 0');

		if (javaScriptEnabled) {
			await page.click('button');
			expect(await page.innerHTML('h2')).toBe('button has been clicked 1 time');
		}
	});

	test('loads CSS', async ({ page, get_computed_style }) => {
		await page.goto('/path-base/base/');
		expect(await get_computed_style('p', 'color')).toBe('rgb(255, 0, 0)');
	});

	test('sets params correctly', async ({ page, clicknav }) => {
		await page.goto('/path-base/base/one');

		expect(await page.textContent('h2')).toBe('one');

		await clicknav('[href="/path-base/base/two"]');
		expect(await page.textContent('h2')).toBe('two');
	});

	test('server load fetch without base path does not invoke the server', async ({
		page,
		baseURL
	}) => {
		await page.goto('/path-base/fetch/link-outside-base/');
		await expect(page.locator('[data-testid="fetch-url"]')).toHaveText(`${baseURL}/not-base-path/`);
		await expect(page.locator('[data-testid="fetch-response"]')).toContainText(
			'did you mean to visit'
		);
	});

	test('server load fetch to root does not invoke the server', async ({ page, baseURL }) => {
		await page.goto('/path-base/fetch/link-root/');
		// fetch to root with trailing slash
		await expect(page.locator('[data-testid="fetch1-url"]')).toHaveText(`${baseURL}/`);
		if (process.env.DEV) {
			await expect(page.locator('[data-testid="fetch1-redirect"]')).toHaveText('/path-base');
		} else {
			await expect(page.locator('[data-testid="fetch1-response"]')).toContainText(
				'did you mean to visit'
			);
		}

		// fetch to root without trailing slash should be relative
		await expect(page.locator('[data-testid="fetch2-url"]')).toBeEmpty();
		await expect(page.locator('[data-testid="fetch2-response"]')).toHaveText('relative');
	});
});

test.describe('relative paths', () => {
	test.skip(
		({ javaScriptEnabled }) =>
			!javaScriptEnabled || variant === 'paths-assets' || variant === 'paths-absolute'
	);

	test('works when proxied', async ({ page }) => {
		const proxy_path = '/proxy';

		// simulate a reverse proxy that mounts the app at `/proxy`: strip the prefix and
		// forward to the server, and abort requests that escape the prefix. In dev, only the
		// initial client module requests; imported module URLs are rewritten by Vite and
		// are outside this regression.
		await page.route('**/*', async (route) => {
			const url = new URL(route.request().url());

			if (url.pathname.startsWith(`${proxy_path}/`)) {
				url.pathname = url.pathname.slice(proxy_path.length);
				await route.fulfill({ response: await route.fetch({ url: url.href }) });
			} else if (
				!process.env.DEV ||
				((url.pathname.includes('/node_modules/') || url.pathname.includes('/@fs/')) &&
					route.request().headers().referer?.endsWith(`${proxy_path}/path-base/base/`))
			) {
				await route.abort();
			} else {
				await route.continue();
			}
		});

		await page.goto(`${proxy_path}/path-base/base/`);

		await page.locator('button').click();
		await expect(page.locator('h2')).toHaveText('button has been clicked 1 time');
	});
});

test.describe('assets path', () => {
	test.skip(variant !== 'paths-assets');

	test('serves static assets with correct prefix', async ({ page, request }) => {
		await page.goto('/path-base/');
		const href = await page.locator('link[rel="icon"]').getAttribute('href');

		const response = await request.get(href ?? '');
		expect(response.status()).toBe(200);
	});

	test('client avoids generating relative URLs if paths.assets or paths.relative are truthy', async () => {
		test.skip(!!process.env.DEV, 'only applicable to the build output');
		const nodes = readdirSync('.custom-out-dir/output/client/_wheee/nested/immutable/nodes');
		for (const node of nodes) {
			const code = readFileSync(
				`.custom-out-dir/output/client/_wheee/nested/immutable/nodes/${node}`,
				'utf-8'
			);
			if (
				code.includes(
					'this app has paths.assets set so it should not use relative paths for imported assets in the client code'
				)
			) {
				expect(code).not.toMatch(/new URL\(.*, import\.meta\.url\)\.href/);
				break;
			}
		}
	});
});

test.describe('inlineStyleThreshold', () => {
	test('inlines CSS', async ({ page, javaScriptEnabled }) => {
		await page.goto('/path-base/base/');
		if (process.env.DEV) {
			const ssr_style = await page.$('style[data-sveltekit]');

			if (javaScriptEnabled) {
				// <style data-sveltekit> is removed upon hydration
				expect(ssr_style).toBeNull();
			} else {
				expect(ssr_style).not.toBeNull();
			}

			expect(await page.$('link[rel="stylesheet"]')).toBeNull();
		} else {
			expect(await page.$('style')).not.toBeNull();
			expect(await page.$('link[rel="stylesheet"][disabled]')).not.toBeNull();
			expect(await page.$('link[rel="stylesheet"]:not([disabled])')).not.toBeNull();
		}
	});

	test('loads assets', async ({ page, javaScriptEnabled }) => {
		test.skip(!!process.env.DEV || javaScriptEnabled);

		let font_loaded = false;
		page.on('response', (response) => {
			if (response.url().endsWith('.woff2') || response.url().endsWith('.woff')) {
				font_loaded = response.ok();
			}
		});
		await page.goto('/path-base/inline-style');
		expect(font_loaded).toBeTruthy();
		await expect(page.locator('link[rel="preload"][as="font"]')).toHaveCount(2);
	});

	test('loads assets located in static directory', async ({ page, javaScriptEnabled }) => {
		test.skip(!!process.env.DEV || javaScriptEnabled);

		let image_loaded = false;
		page.on('response', (response) => {
			if (response.url().endsWith('favicon.png?v=1')) {
				image_loaded = response.ok();
			}
		});
		await page.goto('/path-base/inline-style/static-dir');
		expect(image_loaded).toBeTruthy();
	});

	test('loads assets with URL encoded characters', async ({ page, javaScriptEnabled }) => {
		test.skip(!!process.env.DEV || javaScriptEnabled);

		let image_loaded = false;
		page.on('response', (response) => {
			if (response.url().match(/%E6%84%9B\.\w+\.png$/)) {
				image_loaded = response.ok();
			}
		});
		await page.goto('/path-base/inline-style/url-encoded');
		expect(image_loaded).toBeTruthy();
	});

	test('includes components dynamically imported in universal load', async ({
		page,
		get_computed_style
	}) => {
		test.skip(!!process.env.DEV);

		let loaded_css = false;
		page.on('response', (response) => {
			if (response.url().endsWith('.css')) {
				loaded_css = true;
			}
		});
		await page.goto('/path-base/inline-style/dynamic-import');
		await expect(page.locator('p')).toHaveText("I'm dynamically imported");
		expect(loaded_css).toBe(false);
		expect(await get_computed_style('p', 'color')).toEqual('rgb(0, 0, 255)');
	});

	test('includes conditionally rendered component styles', async ({
		page,
		get_computed_style,
		javaScriptEnabled
	}) => {
		test.skip(!!process.env.DEV || !javaScriptEnabled);

		await page.goto('/path-base/inline-style/conditional-rendering');
		await expect(page.locator('#always')).toBeVisible();
		expect(await get_computed_style('#always', 'color')).toBe('rgb(255, 0, 0)');

		await page.locator('button', { hasText: 'show component' }).click();
		await expect(page.locator('#conditionally')).toBeVisible();
		expect(await get_computed_style('#conditionally', 'color')).toBe('rgb(0, 0, 255)');
	});
});

test.describe('imported assets', () => {
	/**
	 * @param {import('@playwright/test').Page} page
	 * @param {string} selector
	 */
	const loaded = (page, selector) =>
		expect
			.poll(() =>
				page
					.locator(selector)
					.evaluate((img) => /** @type {HTMLImageElement} */ (img).naturalWidth > 0)
			)
			.toBe(true);

	test('asset() makes them relative to the page when served from an unknown path', async ({
		page,
		clicknav,
		javaScriptEnabled
	}) => {
		test.skip(variant === 'paths-assets' || variant === 'paths-absolute');

		const proxy_path = '/proxy';

		// simulate a reverse proxy that mounts the app at `/proxy`. Images that escape it fail to
		// load. In dev, the client modules are requested from outside the prefix, see above
		await page.route('**/*', async (route) => {
			const url = new URL(route.request().url());

			if (url.pathname.startsWith(`${proxy_path}/`)) {
				url.pathname = url.pathname.slice(proxy_path.length);
				await route.fulfill({ response: await route.fetch({ url: url.href }) });
			} else if (process.env.DEV && route.request().resourceType() !== 'image') {
				await route.continue();
			} else {
				await route.abort();
			}
		});

		await page.goto(`${proxy_path}/path-base/imported-asset/nested/`);
		if (!javaScriptEnabled) {
			expect(await page.locator('#imported').getAttribute('src')).toMatch(/^\.\.\//);
		}
		await loaded(page, '#imported');
		await loaded(page, '#inlined');

		// in dev, Vite serves imported assets from root-relative URLs on the client
		if (javaScriptEnabled && !process.env.DEV) {
			await page.goto(`${proxy_path}/path-base/imported-asset/`);
			await clicknav('#nested');
			await loaded(page, '#imported');
			await loaded(page, '#inlined');
		}
	});

	test('asset() leaves them root-relative with paths.relative: false', async ({
		page,
		clicknav,
		javaScriptEnabled
	}) => {
		test.skip(variant !== 'paths-absolute');

		await page.goto('/path-base/imported-asset/nested/');
		const url = await page.locator('#url').textContent();
		expect(url).toMatch(/^\/path-base\//);
		expect(await page.locator('#imported').getAttribute('src')).toBe(url);
		await loaded(page, '#imported');

		if (javaScriptEnabled) {
			await page.goto('/path-base/imported-asset/');
			await clicknav('#nested');
			expect(await page.locator('#imported').getAttribute('src')).toBe(url);
			await loaded(page, '#imported');
		}
	});

	test('asset() leaves them on the paths.assets origin', async ({ page }) => {
		test.skip(variant !== 'paths-assets' || !!process.env.DEV);

		await page.goto('/path-base/imported-asset/nested/');
		expect(await page.locator('#imported').getAttribute('src')).toMatch(
			/^https:\/\/cdn\.example\.com\/stuff\/_wheee\/nested\/immutable\/assets\/icon\.[\w-]+\.svg$/
		);
	});

	test('asset() leaves inlined data: URLs untouched', async ({ page }) => {
		await page.goto('/path-base/imported-asset/nested/');
		expect(await page.locator('#inlined').getAttribute('src')).toMatch(/^data:image\/svg\+xml,/);
		await loaded(page, '#inlined');
	});
});
