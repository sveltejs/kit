import process from 'node:process';
import { expect } from '@playwright/test';
import { test, variant } from '../../../utils.js';

test.skip(() => variant === 'service-worker');

test.describe.configure({ mode: 'parallel' });

test.describe('paths', () => {
	test('serves /basepath', async ({ page }) => {
		await page.goto('/basepath');
		expect(await page.textContent('h1')).toBe('Hello');
	});

	test('does not serve a prerendered page outside the base path', async ({ request }) => {
		const response = await request.get('/basepathhello');
		expect(response.status()).toBe(404);
	});

	test('goto treats a sibling of the base path as external', async ({
		page,
		app,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled);

		await page.goto('/basepath/');
		await expect(app.goto('/basepath-sibling')).rejects.toThrow('navigation_external_url');
	});

	test('does not open a page when reroute leaves the base path', async ({
		page,
		app,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled);

		await page.goto('/basepath/');
		await expect(app.goto('/basepath/reroute-outside-base')).rejects.toThrow(
			'navigation_route_missing'
		);
	});

	test('serves a route that starts like the app directory', async ({ request }) => {
		const response = await request.get('/basepath/_application');
		expect(await response.text()).toBe('application');
	});

	test('serves assets from /basepath', async ({ request }) => {
		const response = await request.get('/basepath/answer.txt');
		expect(await response.text()).toBe('42');
	});

	test('uses relative paths during SSR', async ({ page, javaScriptEnabled }) => {
		await page.goto('/basepath');

		let base = javaScriptEnabled ? '/basepath/' : './';
		expect(await page.textContent('[data-testid="base"]')).toBe(`base: ${base}`);
		expect(await page.textContent('[data-testid="assets"]')).toBe(`assets: ${base}`);

		await page.goto('/basepath/deeply/nested/page');

		base = javaScriptEnabled ? '/basepath/' : '../../';
		expect(await page.textContent('[data-testid="base"]')).toBe(`base: ${base}`);
		expect(await page.textContent('[data-testid="assets"]')).toBe(`assets: ${base}`);
	});

	test('responds with JSON for a __data.json request to a missing route', async ({ request }) => {
		// even when visited directly, a `__data.json` URL never gets an HTML page, so relative
		// paths can always be resolved against the page URL
		const response = await request.get('/basepath/this/does/not/exist/__data.json', {
			headers: { accept: 'text/html' }
		});

		expect(response.status()).toBe(404);
		expect(response.headers()['content-type']).toContain('application/json');
		expect(await response.json()).toEqual({ message: 'Not Found', status: 404 });
	});

	test('uses relative paths of the page URL in a __data.json response', async ({ request }) => {
		const response = await request.get('/basepath/redirect-relative/__data.json');
		expect(await response.json()).toEqual({ type: 'redirect', status: 303, location: './hello' });

		const data = await (await request.get('/basepath/relative-data/a/b/__data.json')).json();
		expect(data.nodes.at(-1).data).toEqual([{ hello: 1 }, '../../hello']);
	});

	test('serves /basepath with trailing slash always', async ({ page }) => {
		await page.goto('/basepath');
		expect(new URL(page.url()).pathname).toBe('/basepath/');
	});

	test('respects trailing slash option when navigating from /basepath', async ({
		page,
		clicknav
	}) => {
		await page.goto('/basepath');
		expect(new URL(page.url()).pathname).toBe('/basepath/');
		await clicknav('[data-testid="link"]');
		expect(new URL(page.url()).pathname).toBe('/basepath/hello');
	});

	test('serves a prerendered page for a server-side fetch of its path', async ({ page }) => {
		await page.goto('/basepath/fetch-prerendered');
		expect(await page.textContent('h1')).toBe('200 true');
	});

	test('query remote function from client accounts for base path', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled);

		await page.goto('/basepath/remote');
		await expect(page.locator('#count')).toHaveText('');
		await page.locator('button', { hasText: 'get count' }).click();
		await expect(page.locator('#count')).toHaveText('0');
	});

	test('prerender remote function from client accounts for base path', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled);

		await page.goto('/basepath/remote');
		await expect(page.locator('#prerendered')).toHaveText('');
		await page.locator('button', { hasText: 'get prerendered' }).click();
		await expect(page.locator('#prerendered')).toHaveText('yes');
	});

	test('command remote function from client accounts for base path', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled);

		await page.goto('/basepath/remote');
		await expect(page.locator('#count')).toHaveText('');
		await page.locator('button', { hasText: 'reset' }).click();
		await expect(page.locator('#count')).toHaveText('0');
	});

	test('form remote function from client accounts for base path', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled);

		await page.goto('/basepath/remote');
		await expect(page.locator('#count')).toHaveText('');
		await page.locator('input').fill('1');
		await page.locator('button', { hasText: 'submit' }).click();
		await expect(page.locator('#count')).toHaveText('1');
	});
});

test.describe('trailing slash', () => {
	test('trailing slash server prerendered without server load', async ({
		page,
		clicknav,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled || !!process.env.DEV);

		await page.goto('/basepath/trailing-slash-server');

		await clicknav('a[href="/basepath/trailing-slash-server/prerender"]');
		await expect(page.locator('h2')).toHaveText('/basepath/trailing-slash-server/prerender/');
	});

	test('normalizes the trailing slash of a prerendered page without dropping the base', async ({
		request
	}) => {
		const response = await request.get('/basepath/trailing-slash-server/prerender');
		expect(new URL(response.url()).pathname).toBe('/basepath/trailing-slash-server/prerender/');
		expect(response.status()).toBe(200);

		const redirect = await request.get('/basepath/trailing-slash-server/prerender', {
			maxRedirects: 0
		});
		expect(redirect.status()).toBe(308);
	});
});

test.describe('Service worker', () => {
	test.skip(({ javaScriptEnabled }) => !javaScriptEnabled);

	test('does not register /basepath/service-worker.js', async ({ page }) => {
		await page.goto('/basepath');
		expect(await page.content()).not.toMatch(/navigator\.serviceWorker/);
	});
});

test.describe("bundleStrategy: 'single'", () => {
	test.skip(({ javaScriptEnabled }) => !javaScriptEnabled || !!process.env.DEV);

	test('loads a single js file and a single css file', async ({ page }) => {
		/** @type {string[]} */
		const requests = [];
		page.on('request', (r) => requests.push(new URL(r.url()).pathname));

		await page.goto('/basepath');

		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);

		expect(requests.filter((req) => req.endsWith('.js')).length).toBe(1);
		expect(requests.filter((req) => req.endsWith('.css')).length).toBe(1);
	});

	test('app.decoders is accessed only after app has been initialised', async ({ page }) => {
		await page.goto('/basepath/deserialize');
		await expect(page.locator('p')).toHaveText('Hello world!');
	});

	test('hydrates custom types from load functions, queries and form actions', async ({ page }) => {
		await page.goto('/basepath/serialization');
		await expect(page.locator('body.started h1')).toHaveText('Loaded!');
		await expect(page.locator('body.started p')).toHaveText('Queried!');

		await page.locator('button').click();
		await expect(page.locator('body.started h2')).toHaveText('Submitted!');
	});

	test('serialization works with streaming', async ({ page }) => {
		await page.goto('/basepath/serialization-stream');
		await expect(page.locator('h1', { hasText: 'It works!' })).toBeVisible();
	});
});

test.describe('Link header preload', () => {
	test.skip(({ javaScriptEnabled }) => javaScriptEnabled || !!process.env.DEV);

	test('injects Link headers', async ({ request }) => {
		const response = await request.get('/basepath/asset-preload');

		const header = response.headers()['link'];

		expect(header).toContain('rel="modulepreload"');
		expect(header).toContain('as="font"');
		expect(header).toContain('as="style"');
		// CDNs can replay this header as Early Hints, where Chromium rejects nopush.
		expect(header).not.toContain('nopush');
	});

	test('does not inject Link headers on prerendered pages', async ({ request }) => {
		const response = await request.get('/basepath/asset-preload/prerendered');

		const header = response.headers()['link'];
		expect(header).toBeUndefined();
	});

	test('injects <link> tags on prerendered pages', async ({ request }) => {
		const response = await request.get('/basepath/asset-preload/prerendered');

		const body = await response.text();

		expect(body).toContain('rel="modulepreload"');
		expect(body).toContain('as="font"');
	});

	test('does not inject <link> tags on non-prerendered pages', async ({ request }) => {
		const response = await request.get('/basepath/asset-preload');

		const body = await response.text();

		expect(body).not.toContain('rel="modulepreload"');
		expect(body).not.toContain('as="font"');
	});
});

test.describe('$app/env', () => {
	// regression test for https://github.com/sveltejs/kit/issues/15971:
	// importing `$app/env` before the router is initialized (e.g. in
	// hooks.client.js) must not throw `__SVELTEKIT_APP_VERSION__ is not defined`
	test('version is defined when imported during client init', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled || !process.env.DEV);

		await page.goto('/basepath', { wait_for_started: false });
		await expect(page.locator('body.started')).toBeVisible();
		expect(await page.pageErrors()).toHaveLength(0);
	});
});

test.describe('CSRF', () => {
	test('blocks cross-origin form submissions when custom NODE_ENV is set', async ({ baseURL }) => {
		test.skip(!!process.env.DEV);

		const res = await fetch(`${baseURL}/basepath`, {
			method: 'POST',
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				origin: 'https://evil.example'
			},
			body: 'foo=bar'
		});

		expect(res.status).toBe(403);
		expect(await res.text()).toBe('Cross-site POST form submissions are forbidden');
	});
});

test.describe('Vite', () => {
	// regression test for https://github.com/sveltejs/kit/issues/13249:
	// user `define`s referenced at the top level of hooks.client.js must be
	// available during client init
	test('global constant replacements are available during client init', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled);

		await page.goto('/basepath', { wait_for_started: false });
		await expect(page.locator('body.started')).toBeVisible();
		expect(await page.evaluate(() => window.__test_user_define__)).toBe('works');
		expect(await page.pageErrors()).toHaveLength(0);
	});
});
