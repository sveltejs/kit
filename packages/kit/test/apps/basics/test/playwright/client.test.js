import process from 'node:process';
import { test, variant } from '../../../../utils.js';
import { expect } from '../../../../playwright-matchers.js';

/** @typedef {import('@playwright/test').Response} Response */

test.skip(({ javaScriptEnabled }) => !javaScriptEnabled);

test.describe.configure({ mode: 'parallel' });

test.describe('a11y', () => {
	test('applies autofocus after an enhanced form submit', async ({ page }) => {
		await page.goto('/accessibility/autofocus/b');

		await page.click('#submit');
		await page.waitForFunction(() => document.activeElement?.nodeName === 'INPUT', null, {
			timeout: 1000
		});
	});
});

test.describe('Caching', () => {
	test('caches __data.json requests with invalidated search param', async ({ page, app }) => {
		await page.goto('/');
		const [, response] = await Promise.all([
			app.goto('/caching/server-data'),
			page.waitForResponse((request) =>
				request.url().endsWith('server-data/__data.json?x-sveltekit-invalidated=01')
			)
		]);
		expect(response.headers()['cache-control']).toBe('public, max-age=30');
	});
});

test.describe('searchParams', () => {
	test('rejects reserved query parameters', async ({ page, app, request }) => {
		await page.goto('/');

		for (const key of [
			'x-sveltekit-invalidated',
			'x-sveltekit-trailing-slash',
			'x-sveltekit-custom',
			'%78-sveltekit-custom'
		]) {
			const url = `/load/url-query-param?${key}=0`;
			const message = `Cannot use reserved query parameter "${decodeURIComponent(key)}"`;
			const response = await request.get(url);

			expect(response.status()).toBe(400);
			expect(await response.text()).toBe(message);

			/** @type {{ type: string; status: number; error: App.Error }} */
			const result = /** @type {any} */ (await app.preloadData(url));
			expect(result).toMatchObject({ type: 'error', status: 500 });
			expect(result.error.message).toMatch(/ \(500 Internal Error\)$/);
			expect(result.error.message).toContainKitDiagnostic(
				'reserved_query_parameter',
				process.env.DEV ? { contains: [`\`${decodeURIComponent(key)}\``] } : { url_only: true }
			);
		}

		expect(await app.preloadData('/load/url-query-param/')).toMatchObject({
			type: 'loaded',
			status: 200
		});
	});
});

test.describe('Endpoints', () => {
	test('calls a delete handler', async ({ page }) => {
		await page.goto('/delete-route');
		await page.locator('.del').click();
		expect(await page.innerHTML('h1')).toBe('deleted 42');
	});
});

test.describe('Errors', () => {
	test('renders the fallback error page when the root layout fails to import', async ({ page }) => {
		await page.route(
			process.env.DEV ? /\/generated\/dev\/client\/nodes\/0\.js/ : /\/_app\/immutable\/nodes\/0\./,
			(route) => route.abort()
		);

		await page.goto('/', { wait_for_started: false });
		await expect(page.locator('h1')).toHaveText('Error - 500');
		// the message comes from hooks.client.handleError
		await expect(page.locator('p')).toContainText('(500 Internal Error)');
	});

	test('hydrates when the root error page fails to import', async ({ page, app }) => {
		/** @type {Error[]} */
		const errors = [];
		page.on('pageerror', (error) => errors.push(error));
		await page.route(
			process.env.DEV ? /\/generated\/dev\/client\/nodes\/1\.js/ : /\/_app\/immutable\/nodes\/1\./,
			(route) => route.abort()
		);

		await page.goto('/');
		await expect(page.locator('h1')).toHaveText('the answer is 42');
		await app.goto('/no-ssr/other');
		await expect(page.locator('h1')).toHaveText('other');
		expect(errors).toEqual([]);
	});

	test('hydrates without waiting for +error.svelte', async ({ page }) => {
		/** @type {() => void} */
		let release = () => {};
		const released = new Promise((fulfil) => (release = () => fulfil(undefined)));

		await page.route(
			process.env.DEV ? /\/generated\/dev\/client\/nodes\/1\.js/ : /\/_app\/immutable\/nodes\/1\./,
			async (route) => {
				await released;
				await route.continue();
			}
		);

		await page.goto('/errors/render-error');
		await page.click('button');

		release();
		await expect(page.locator('h1')).toHaveText('500');
	});
});

test.describe('Load', () => {
	test('does not refetch cross-origin urls in non-canonical form during hydration', async ({
		page,
		start_server
	}) => {
		let requests = 0;

		const { port } = await start_server((req, res) => {
			requests += 1;
			res.writeHead(200, {
				'Access-Control-Allow-Origin': '*',
				'content-type': 'application/json'
			});
			res.end(JSON.stringify({ count: requests }));
		});

		await page.goto(`/load/fetch-external-non-canonical?port=${port}`);

		await expect(page.locator('h1')).toHaveText('count: 1');
		expect(requests).toBe(1);
	});

	test('busts cache if non-GET request to a non-canonical cross-origin url is made', async ({
		page,
		start_server
	}) => {
		let gets = 0;

		const { port } = await start_server((req, res) => {
			if (req.method === 'GET') gets += 1;
			res.writeHead(200, {
				'Access-Control-Allow-Origin': '*',
				'cache-control': 'public, max-age=60',
				'content-type': 'application/json'
			});
			res.end(JSON.stringify({ count: gets }));
		});

		await page.goto(`/load/fetch-external-non-canonical?port=${port}`);
		await expect(page.locator('h1')).toHaveText('count: 1');

		await page.locator('button').click();
		await expect(page.locator('h1')).toHaveText('count: 2');
	});

	test('load function is only called when necessary', async ({ app, page }) => {
		test.slow();
		await page.goto('/load/change-detection/one/a');
		expect(await page.textContent('h1')).toBe('layout loads: 1');
		expect(await page.textContent('h2')).toBe('x: a: 1');

		await app.goto('/load/change-detection/one/a?unused=whatever');
		expect(await page.textContent('h2')).toBe('x: a: 1');

		await app.goto('/load/change-detection/two/b');
		expect(await page.textContent('h2')).toBe('y: b: 1');

		await app.goto('/load/change-detection/one/a');
		expect(await page.textContent('h2')).toBe('x: a: 2');

		await app.goto('/load/change-detection/one/b');
		expect(await page.textContent('h2')).toBe('x: b: 3');

		await app.invalidate('/load/change-detection/data.json');
		expect(await page.textContent('h1')).toBe('layout loads: 2');
		expect(await page.textContent('h2')).toBe('x: b: 3');

		await app.invalidate('/load/change-detection/data.json');
		expect(await page.textContent('h1')).toBe('layout loads: 3');
		expect(await page.textContent('h2')).toBe('x: b: 3');

		await app.invalidate('custom:change-detection-layout');
		expect(await page.textContent('h1')).toBe('layout loads: 4');
		expect(await page.textContent('h2')).toBe('x: b: 3');

		await page.click('button:has-text("invalidate change-detection/data.json")');
		await page.waitForFunction('window.invalidated');
		expect(await page.textContent('h1')).toBe('layout loads: 5');
		expect(await page.textContent('h2')).toBe('x: b: 3');

		await page.click('button:has-text("refresh all")');
		await page.waitForFunction('window.invalidated');
		expect(await page.textContent('h1')).toBe('layout loads: 6');
		expect(await page.textContent('h2')).toBe('x: b: 4');
	});

	if (process.env.DEV) {
		test('accessing url.hash from load errors and suggests using page state', async ({ page }) => {
			await page.goto('/load/url-hash#please-dont-send-me-to-load');
			expect(await page.textContent('#message')).toContainKitDiagnostic('url_hash_unavailable');
		});
	}

	test('url instance methods work in load', async ({ page }) => {
		await page.goto('/load/url-to-string');
		expect(await page.textContent('h1')).toBe("I didn't break!");
	});

	test('server data from previous is not reused if next page has no load function', async ({
		page,
		app
	}) => {
		await page.goto('/load/server-data-reuse/with-server-load');
		expect(await page.textContent('pre')).toBe(
			JSON.stringify({ foo: { bar: 'Custom layout' }, server: true })
		);
		await app.goto('/load/server-data-reuse/no-load');
		expect(await page.textContent('pre')).toBe(JSON.stringify({ foo: { bar: 'Custom layout' } }));

		await page.goto('/load/server-data-reuse/with-changing-parent/with-server-load');
		expect(await page.textContent('pre')).toBe(
			JSON.stringify({
				foo: { bar: 'Custom layout' },
				title: '/load/server-data-reuse/with-changing-parent/with-server-load',
				server: true
			})
		);
		await app.goto('/load/server-data-reuse/with-changing-parent/no-load');
		expect(await page.textContent('pre')).toBe(
			JSON.stringify({
				foo: { bar: 'Custom layout' },
				title: '/load/server-data-reuse/with-changing-parent/no-load'
			})
		);
	});

	test('keeps server data when valid while not reusing client load data', async ({
		page,
		clicknav
	}) => {
		await page.goto('/load/url-query-param');

		expect(await page.textContent('h1')).toBe('Hello ');
		expect(await page.textContent('p')).toBe('This text comes from the server load function');

		await clicknav('a[href="/load/url-query-param?currentClientState=ABC"]');
		expect(await page.textContent('h1')).toBe('Hello ABC');
		expect(await page.textContent('p')).toBe('This text comes from the server load function');

		await clicknav('a[href="/load/url-query-param?currentClientState=DEF"]');
		expect(await page.textContent('h1')).toBe('Hello DEF');
		expect(await page.textContent('p')).toBe('This text comes from the server load function');

		await clicknav('a[href="/load/url-query-param"]');
		expect(await page.textContent('h1')).toBe('Hello ');
		expect(await page.textContent('p')).toBe('This text comes from the server load function');
	});

	test('load does not call fetch if max-age allows it', async ({ page }) => {
		await page.addInitScript(`
			window.now = 0;
			window.performance.now = () => now;
		`);

		await page.goto('/load/cache-control/default');

		const button = page.locator('button');
		const p = page.locator('p.counter');

		await button.click();
		await expect(button).toHaveAttribute('data-ticker', '2');
		await expect(p).toHaveText('Count is 0');

		await page.evaluate('window.now = 2500');

		await button.click();
		await expect(button).toHaveAttribute('data-ticker', '4');
		await expect(p).toHaveText('Count is 2');
	});

	test('load does ignore ttl if fetch cache options says so', async ({ page }) => {
		await page.goto('/load/cache-control/force');
		const p = page.locator('p.counter');
		await expect(p).toHaveText('Count is 0');
		await page.locator('button').click();
		await expect(p).toHaveText('Count is 1');
	});

	test('load busts cache if non-GET request to resource is made', async ({ page }) => {
		await page.goto('/load/cache-control/bust');
		const p = page.locator('p.counter');
		await expect(p).toHaveText('Count is 0');
		await page.locator('button').click();
		await expect(p).toHaveText('Count is 1');
	});

	test('__data.json has cache-control: private, no-store', async ({ page, clicknav }) => {
		await page.goto('/load/server-data-nostore?x=1');

		const [response] = await Promise.all([
			page.waitForResponse((response) => /__data\.js/.test(response.url())),
			clicknav('[href="/load/server-data-nostore?x=2"]')
		]);

		expect(response.headers()['cache-control']).toBe('private, no-store');
	});

	test('cache with body hash', async ({ page, clicknav }) => {
		// 1. go to the page (first load, we expect the right data)
		await page.goto('/load/fetch-cache-control/load-data');
		expect(await page.textContent('div#fr')).toBe(JSON.stringify({ hi: 'bonjour' }));
		expect(await page.textContent('div#hu')).toBe(JSON.stringify({ hi: 'szia' }));

		// 2. change to another route (client side)
		await clicknav('[href="/load/fetch-cache-control"]');

		// 3. come back to the original page (client side)
		let did_request_data = false;
		page.on('request', (request) => {
			if (request.url().endsWith('fetch-cache-control/load-data')) {
				did_request_data = true;
			}
		});
		await clicknav('[href="/load/fetch-cache-control/load-data"]');

		// 4. data should still be the same (and cached)
		expect(await page.textContent('div#fr')).toBe(JSON.stringify({ hi: 'bonjour' }));
		expect(await page.textContent('div#hu')).toBe(JSON.stringify({ hi: 'szia' }));
		expect(did_request_data).toBe(false);
	});

	test('cached base64-serialized response is decoded when replayed', async ({ page, clicknav }) => {
		// 1. go to the page (first load, we expect the right data)
		await page.goto('/load/fetch-cache-control/b64');
		expect(await page.textContent('.test-content')).toBe('[1,2,3,4]');

		// 2. change to another route (client side)
		await clicknav('[href="/load/fetch-cache-control"]');

		// 3. come back to the original page (client side)
		let did_request_data = false;
		page.on('request', (request) => {
			if (request.url().endsWith('fetch-cache-control/b64/data')) {
				did_request_data = true;
			}
		});
		await clicknav('[href="/load/fetch-cache-control/b64"]');

		// 4. data should still be the same (and cached)
		expect(await page.textContent('.test-content')).toBe('[1,2,3,4]');
		expect(did_request_data).toBe(false);
	});

	test('do not use cache if headers are different', async ({ page, clicknav }) => {
		await page.goto('/load/fetch-cache-control/headers-diff');

		// 1. We expect the right data
		await expect(page.locator('h2')).toHaveText('a / b');

		// 2. Change to another route (client side)
		await clicknav('[href="/load/fetch-cache-control"]');

		// 3. Come back to the original page (client side)
		/** @type {string[]} */
		const requests = [];
		page.on('request', (request) => {
			const url = request.url();
			// Headless Chrome re-requests the favicon.png on every URL change
			if (url.endsWith('/favicon.png')) return;
			requests.push(url);
		});
		await clicknav('[href="/load/fetch-cache-control/headers-diff"]');

		// 4. We expect the same data and no new request (except a navigation request in case of server-side route resolution) because it was cached.
		await expect(page.locator('h2')).toHaveText('a / b');
		expect(requests.filter((r) => !r.includes('/__route.js'))).toEqual([]);
	});

	test('non-GET requests evict cached responses with hashed keys', async ({ page }) => {
		await page.goto('/load/fetch-cache-control/headers-diff');
		await expect(page.locator('p')).toHaveText('0 / 0');

		await page.locator('button').click();
		await expect(page.locator('p')).toHaveText('1 / 1');
	});

	test('use correct cache result when fetching same url multiple times', async ({
		page,
		request
	}) => {
		// reset so the assertion also holds when the test is retried
		await request.get('/load/fetch-same-url/data.json?reset');
		await page.goto('/load/fetch-same-url');
		expect(await page.textContent('h1')).toBe('the result is 1,2,3');
	});

	test('permits 3rd party patching of fetch in universal load functions', async ({ page }) => {
		/** @type {string[]} */
		const logs = [];
		page.on('console', (msg) => {
			if (msg.type() === 'log') {
				logs.push(msg.text());
			}
		});

		await page.goto('/load/window-fetch/patching');
		expect(await page.textContent('h1')).toBe('42');

		expect(logs).toContain('Called a patched window.fetch');
	});

	test('permits 3rd party patching of server load fetch requests', async ({ page }) => {
		/** @type {string[]} */
		const logs = [];
		page.on('console', (msg) => {
			if (msg.type() === 'log') {
				logs.push(msg.text());
			}
		});

		await page.goto('/load/window-fetch/patching-server-load');

		await page.getByText('Go To Page with Server Load').click();

		expect(await page.textContent('h1')).toBe('server load data');

		expect(logs).toContain('Called a patched window.fetch for server load request');
	});

	test('does not repeat fetch on hydration when using Request object', async ({ page }) => {
		/** @type {import('@playwright/test').Request[]} */
		const requests = [];
		page.on('request', (request) => {
			if (request.url().includes('/load/fetch-request.json')) {
				requests.push(request);
			}
		});

		await page.goto('/load/fetch-request-empty-headers');

		console.log({ requests });

		expect(requests).toEqual([]);
	});

	if (process.env.DEV) {
		test('using window.fetch causes a warning', async ({ page, baseURL }) => {
			await Promise.all([
				page.goto('/load/window-fetch/incorrect'),
				page.waitForEvent('console', {
					predicate: (message) =>
						message.text().includes('window_fetch_in_load') &&
						message.text().includes(`${baseURL}/load/window-fetch/data.json`),
					timeout: 3_000
				})
			]);
			expect(await page.textContent('h1')).toBe('42');

			/** @type {string[]} */
			const warnings = [];
			page.on('console', (msg) => {
				if (msg.type() === 'warning') {
					warnings.push(msg.text());
				}
			});

			await page.goto('/load/window-fetch/correct');
			expect(await page.textContent('h1')).toBe('42');

			expect(warnings.join('\n')).not.toContainKitDiagnostic('window_fetch_in_load');
		});
	}

	if (!process.env.DEV) {
		test('does not fetch __data.json if no server load function exists', async ({
			page,
			clicknav
		}) => {
			await page.goto('/load/no-server-load/a');

			/** @type {string[]} */
			const pathnames = [];
			page.on('request', (r) => pathnames.push(new URL(r.url()).pathname));
			await clicknav('[href="/load/no-server-load/b"]');

			expect(pathnames).not.toContain('/load/no-server-load/b/__data.json');
		});
	}
});

test.describe('SPA mode / no SSR', () => {
	test('applies generated component styles (hides announcer)', async ({
		page,
		clicknav,
		get_computed_style
	}) => {
		await page.goto('/no-ssr');
		await clicknav('[href="/no-ssr/other"]');

		expect(await get_computed_style('#svelte-announcer', 'position')).toBe('absolute');
	});

	test('Can use browser-only global on client-only page through ssr config in handle', async ({
		page,
		read_errors
	}) => {
		await page.goto('/no-ssr/browser-only-global');
		await expect(page.locator('p')).toHaveText('Works');
		expect(read_errors('/no-ssr/browser-only-global')).toBe(undefined);
	});

	test('can use browser-only global on client-only page through ssr config in +layout.js', async ({
		page,
		read_errors
	}) => {
		await page.goto('/no-ssr/ssr-page-config');
		await expect(page.locator('p')).toHaveText('Works');
		expect(read_errors('/no-ssr/ssr-page-config')).toBe(undefined);
	});

	test('can use browser-only global on client-only page through ssr config in +page.js', async ({
		page,
		read_errors
	}) => {
		await page.goto('/no-ssr/ssr-page-config/layout/inherit');
		await expect(page.locator('p')).toHaveText('Works');
		expect(read_errors('/no-ssr/ssr-page-config/layout/inherit')).toBe(undefined);
	});

	test('cannot use browser-only global on page because of ssr config in +page.js', async ({
		page
	}) => {
		// the Vite error overlay that appears prevents body.started from being added
		await page.goto('/no-ssr/ssr-page-config/layout/overwrite', { wait_for_started: false });
		await expect(page.locator('p')).toHaveText(
			'This is your custom error page saying: "document is not defined (500 Internal Error)"'
		);
	});

	test('afterNavigate is only called once during start', async ({ page }) => {
		await page.goto('/no-ssr/after-navigate');
		await expect(page.locator('p')).toHaveText('enter 1');
	});

	test('afterNavigate has no origin on start', async ({ page }) => {
		await page.goto('/no-ssr/after-navigate');
		await expect(page.locator('h2')).toHaveText('from: null');
	});
});

test.describe('$app/state', () => {
	test('can use $app/state from anywhere on client', async ({ page }) => {
		await page.goto('/state/client-access');
		await expect(page.locator('h1')).toHaveText('undefined');
		await page.locator('button').click();
		await expect(page.locator('h1')).toHaveText('/state/client-access');
	});

	test('page.data does not update if data is unchanged', async ({ page, app }) => {
		await page.goto('/state/data/state-update/a');
		await app.goto('/state/data/state-update/b');
		await expect(page.locator('p')).toHaveText('page.data was updated 0 time(s)');
	});

	test('page.data does update if keys did not change but data did', async ({ page, app }) => {
		await page.goto('/state/data/state-update/same-keys/same');
		await app.goto('/state/data/state-update/same-keys');
		await expect(page.locator('p')).toHaveText('page.data was updated 1 time(s)');
	});

	test('page.data does update if keys did not change but data did (2)', async ({ page, app }) => {
		await page.goto('/state/data/state-update/same-keys/same-deep/nested');
		await app.goto('/state/data/state-update/same-keys');
		await expect(page.locator('p')).toHaveText('page.data was updated 1 time(s)');
	});

	test('page.url does update when used with goto', async ({ page }) => {
		await page.goto('/state/url');
		await expect(page.locator('p')).toHaveText('undefined');
		await page.locator('button').click();
		await expect(page.locator('p')).toHaveText('test');
	});
});

test.describe('Invalidation', () => {
	test('+layout.server.js does not re-run when downstream load functions are invalidated', async ({
		page,
		clicknav
	}) => {
		await page.goto('/load/unchanged/isolated/a');
		expect(await page.textContent('h1')).toBe('slug: a');
		const count = await page.textContent('h2');
		expect(count).toMatch(/^count: \d+$/);

		await clicknav('[href="/load/unchanged/isolated/b"]');
		expect(await page.textContent('h1')).toBe('slug: b');
		expect(await page.textContent('h2')).toBe(count);
	});

	test('+layout.server.js re-runs when await parent() is called from downstream load function', async ({
		page,
		clicknav
	}) => {
		await page.goto('/load/unchanged-parent/uses-parent/a');
		expect(await page.textContent('h1')).toBe('slug: a');
		const count = Number((await page.textContent('h2'))?.replace('count: ', ''));
		expect(await page.textContent('h3')).toBe(`doubled: ${count * 2}`);

		await clicknav('[href="/load/unchanged-parent/uses-parent/b"]');
		expect(await page.textContent('h1')).toBe('slug: b');
		expect(await page.textContent('h2')).toBe(`count: ${count}`);

		// this looks wrong, but is actually the intended behaviour (the increment side-effect in a GET would be a bug in a real app)
		expect(await page.textContent('h3')).toBe(`doubled: ${(count + 1) * 2}`);
	});

	test('load function re-runs when searchParams change', async ({ page, clicknav }) => {
		await page.goto('/load/invalidation/url?a=1');
		expect(await page.textContent('h1')).toBe('1');

		await clicknav('[href="?a=2"]');
		expect(await page.textContent('h1')).toBe('2');

		await clicknav('[href="?a=3"]');
		expect(await page.textContent('h1')).toBe('3');
	});

	test('load function only re-runs when tracked searchParams change (universal)', async ({
		page,
		clicknav
	}) => {
		await page.goto('/load/invalidation/search-params/universal?tracked=0');
		expect(await page.textContent('span')).toBe('count: 0');
		await clicknav('[data-id="tracked"]');
		expect(await page.textContent('span')).toBe('count: 1');
		await clicknav('[data-id="untracked"]');
		expect(await page.textContent('span')).toBe('count: 1');
	});

	test('load function only re-runs when tracked searchParams change (server)', async ({
		page,
		clicknav
	}) => {
		await page.goto('/load/invalidation/search-params/server?tracked=0&reset');
		expect(await page.textContent('span')).toBe('count: 0');
		await clicknav('[data-id="tracked"]');
		expect(await page.textContent('span')).toBe('count: 1');
		await clicknav('[data-id="untracked"]');
		expect(await page.textContent('span')).toBe('count: 1');
	});

	test('load function re-runs when the number of values of a tracked searchParam changes', async ({
		page,
		clicknav
	}) => {
		await page.goto('/load/invalidation/search-params/universal?a=0');
		expect(await page.textContent('span')).toBe('count: 0');
		await clicknav('[data-id="duplicate"]');
		expect(await page.textContent('span')).toBe('count: 1');
	});

	test('server-only load functions are re-run following forced invalidation', async ({
		page,
		request,
		baseURL
	}) => {
		const res = await request.post(baseURL + '/load/invalidation/forced/reset-states', {
			headers: { origin: 'https://trusted.example.com' }
		});
		expect(res.ok()).toBe(true);

		await page.goto('/load/invalidation/forced');
		expect(await page.textContent('h1')).toBe('a: 0, b: 0');

		await page.click('button.refreshall');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		expect(await page.textContent('h1')).toBe('a: 1, b: 1');

		await page.click('button.refreshall');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		expect(await page.textContent('h1')).toBe('a: 2, b: 2');
	});

	test('server-only load functions are re-run following goto with forced invalidation', async ({
		page,
		request,
		baseURL
	}) => {
		const res = await request.post(baseURL + '/load/invalidation/forced-goto/reset-states', {
			headers: { origin: 'https://trusted.example.com' }
		});
		expect(res.ok()).toBe(true);
		await page.goto('/load/invalidation/forced-goto');
		expect(await page.textContent('h1')).toBe('a: 0, b: 0');

		await page.click('button.goto');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		expect(await page.textContent('h1')).toBe('a: 1, b: 1');
	});

	test('multiple invalidations run concurrently', async ({ page }) => {
		await page.goto('/load/invalidation/multiple');
		await expect(page.getByText('layout: 0, page: 0')).toBeVisible();

		await page.click('button.layout');
		await page.click('button.layout');
		await page.click('button.page');
		await page.click('button.page');
		await page.click('button.layout');
		await page.click('button.page');
		await page.click('button.all');
		await expect(page.getByText('layout: 4, page: 4')).toBeVisible();
	});

	test('multiple synchronous invalidations are batched', async ({ page }) => {
		await page.goto('/load/invalidation/multiple-batched');
		const btn = page.locator('#multiple-batched');
		await expect(btn).toHaveText('0');

		await btn.click();
		await expect(btn).toHaveAttribute('data-done', 'true');
		await expect(btn).toHaveText('2');
	});

	test('refreshAll persists through redirects', async ({ page }) => {
		await page.goto('/load/invalidation/multiple/redirect');
		await page.locator('button.redirect').click();
		await expect(page.locator('p.redirect-state')).toHaveText('Redirect state: done');
	});

	test('+layout(.server).js is re-run when server dep is invalidated', async ({ page }) => {
		await page.goto('/load/invalidation/depends');
		const server = await page.textContent('p.server');
		const shared = await page.textContent('p.shared');
		expect(server).toBeDefined();
		expect(shared).toBeDefined();

		await page.click('button.server');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		const next_server = await page.textContent('p.server');
		const next_shared = await page.textContent('p.shared');
		expect(server).not.toBe(next_server);
		expect(shared).not.toBe(next_shared);

		await page.click('button.neither');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		expect(await page.textContent('p.server')).toBe(next_server);
		expect(await page.textContent('p.shared')).toBe(next_shared);
	});

	test('fetch in server load cannot be invalidated', async ({ page, app, request }) => {
		// legacy behavior was to track server dependencies -- this could leak secrets to the client (see github.com/sveltejs/kit/pull/9945)
		// we keep this test just to make sure the behavior stays the same.
		await request.get('/load/invalidation/server-fetch/count.json?reset');
		await page.goto('/load/invalidation/server-fetch');
		const selector = '[data-testid="count"]';

		expect(await page.textContent(selector)).toBe('1');
		await app.invalidate('/load/invalidation/server-fetch/count.json');
		expect(await page.textContent(selector)).toBe('1');
	});

	test('+layout.js is re-run when shared dep is invalidated', async ({ page }) => {
		await page.goto('/load/invalidation/depends');
		const server = await page.textContent('p.server');
		const shared = await page.textContent('p.shared');
		expect(server).toBeDefined();
		expect(shared).toBeDefined();

		await page.click('button.shared');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		const next_server = await page.textContent('p.server');
		const next_shared = await page.textContent('p.shared');
		expect(server).toBe(next_server);
		expect(shared).not.toBe(next_shared);

		await page.click('button.neither');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		expect(await page.textContent('p.server')).toBe(next_server);
		expect(await page.textContent('p.shared')).toBe(next_shared);
	});

	test('+page(.server).js is re-run when server dep is invalidated following goto', async ({
		page
	}) => {
		await page.goto('/load/invalidation/depends-goto');
		const layout = await page.textContent('p.layout');
		const server = await page.textContent('p.server');
		const shared = await page.textContent('p.shared');
		expect(layout).toBeDefined();
		expect(server).toBeDefined();
		expect(shared).toBeDefined();

		await page.click('button.server');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		const next_layout = await page.textContent('p.layout');
		const next_server = await page.textContent('p.server');
		const next_shared = await page.textContent('p.shared');
		expect(layout).toBe(next_layout);
		expect(server).not.toBe(next_server);
		expect(shared).not.toBe(next_shared);

		await page.click('button.neither');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		expect(await page.textContent('p.layout')).toBe(next_layout);
		expect(await page.textContent('p.server')).toBe(next_server);
		expect(await page.textContent('p.shared')).toBe(next_shared);
	});

	test('+page.js is re-run when shared dep is invalidated following goto', async ({ page }) => {
		await page.goto('/load/invalidation/depends-goto');
		const layout = await page.textContent('p.layout');
		const server = await page.textContent('p.server');
		const shared = await page.textContent('p.shared');
		expect(layout).toBeDefined();
		expect(server).toBeDefined();
		expect(shared).toBeDefined();

		await page.click('button.shared');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		const next_layout = await page.textContent('p.layout');
		const next_server = await page.textContent('p.server');
		const next_shared = await page.textContent('p.shared');
		expect(layout).toBe(next_layout);
		expect(server).toBe(next_server);
		expect(shared).not.toBe(next_shared);

		await page.click('button.neither');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		expect(await page.textContent('p.layout')).toBe(next_layout);
		expect(await page.textContent('p.server')).toBe(next_server);
		expect(await page.textContent('p.shared')).toBe(next_shared);
	});

	test('Specified dependencies are re-run following goto', async ({ page }) => {
		await page.goto('/load/invalidation/depends-goto');
		const layout = await page.textContent('p.layout');
		const server = await page.textContent('p.server');
		const shared = await page.textContent('p.shared');
		expect(layout).toBeDefined();
		expect(server).toBeDefined();
		expect(shared).toBeDefined();

		await page.click('button.specified');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		const next_layout = await page.textContent('p.layout');
		const next_server = await page.textContent('p.server');
		const next_shared = await page.textContent('p.shared');
		expect(layout).not.toBe(next_layout);
		expect(server).toBe(next_server);
		expect(shared).not.toBe(next_shared);

		await page.click('button.neither');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		expect(await page.textContent('p.layout')).toBe(next_layout);
		expect(await page.textContent('p.server')).toBe(next_server);
		expect(await page.textContent('p.shared')).toBe(next_shared);
	});

	test('Parameter use is tracked even for routes that do not use the parameters', async ({
		page,
		clicknav
	}) => {
		await page.goto('/load/invalidation/params');

		await clicknav('[href="/load/invalidation/params/1"]');
		expect(await page.textContent('pre')).toBe('{"a":"1"}');

		await clicknav('[href="/load/invalidation/params/1/x"]');
		expect(await page.textContent('pre')).toBe('{"a":"1","b":"x"}');

		await page.goBack();
		expect(await page.textContent('pre')).toBe('{"a":"1"}');
	});

	test('route.id use is tracked for server-only load functions', async ({ page, clicknav }) => {
		await page.goto('/load/invalidation/route/server/a');
		expect(await page.textContent('h1')).toBe('route.id: /load/invalidation/route/server/a');

		await clicknav('[href="/load/invalidation/route/server/b"]');
		expect(await page.textContent('h1')).toBe('route.id: /load/invalidation/route/server/b');
	});

	test('route.id use is tracked for shared load functions', async ({ page, clicknav }) => {
		await page.goto('/load/invalidation/route/shared/a');
		expect(await page.textContent('h1')).toBe('route.id: /load/invalidation/route/shared/a');

		await clicknav('[href="/load/invalidation/route/shared/b"]');
		expect(await page.textContent('h1')).toBe('route.id: /load/invalidation/route/shared/b');
	});

	test('route.id does not rerun layout if unchanged', async ({ page, clicknav }) => {
		await page.goto('/load/invalidation/route/shared/unchanged-x');
		expect(await page.textContent('h1')).toBe('route.id: /load/invalidation/route/shared/[x]');
		const id = await page.textContent('h2');

		await clicknav('[href="/load/invalidation/route/shared/unchanged-y"]');
		expect(await page.textContent('h1')).toBe('route.id: /load/invalidation/route/shared/[x]');
		expect(await page.textContent('h2')).toBe(id);
	});

	test('page.url can safely be mutated', async ({ page }) => {
		await page.goto('/load/mutated-url?q=initial');
		await expect(page.getByText('initial')).toBeVisible();

		await page.locator('button').click();
		await expect(page.getByText('updated')).toBeVisible();
	});

	test('goto after invalidate does not reset state', async ({ page }) => {
		await page.goto('/load/invalidation/invalidate-then-goto');
		const layout = await page.textContent('p.layout');
		const _page = await page.textContent('p.page');
		expect(layout).toBeDefined();
		expect(_page).toBeDefined();

		await page.click('button.invalidate');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		const next_layout_1 = await page.textContent('p.layout');
		const next_page_1 = await page.textContent('p.page');
		expect(next_layout_1).not.toBe(layout);
		expect(next_page_1).toBe(_page);

		await page.click('button.goto');
		await page.evaluate(
			() => /** @type {Window & typeof globalThis & { promise: Promise<void> }} */ (window).promise
		);
		const next_layout_2 = await page.textContent('p.layout');
		const next_page_2 = await page.textContent('p.page');
		expect(next_layout_2).toBe(next_layout_1);
		expect(next_page_2).not.toBe(next_page_1);
	});

	test('refreshAll finishing after navigation does not apply stale data', async ({
		page,
		clicknav
	}) => {
		// with server-side route resolution, delay resolution so that refreshAll
		// reliably starts while the navigation is still resolving its route
		await page.route('**/__route.js', async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 150));
			await route.continue();
		});

		await page.goto('/load/invalidation/during-navigation/a');
		await expect(page.locator('[data-testid="scores"]')).toHaveText('1 - 1');

		await clicknav('[data-testid="nav-b-refresh"]');
		await expect(page.locator('[data-testid="scores"]')).toHaveText('2 - 2');

		await page.waitForTimeout(400);
		await expect(page.locator('[data-testid="scores"]')).toHaveText('2 - 2');
	});

	test('refreshAll finishing before navigation ends does not prevent navigation', async ({
		page,
		clicknav
	}) => {
		await page.goto('/load/invalidation/during-navigation/b');
		await expect(page.locator('[data-testid="scores"]')).toHaveText('2 - 2');

		await clicknav('[data-testid="nav-a-refresh"]');
		await expect(page.locator('[data-testid="scores"]')).toHaveText('1 - 1');
	});
});

test.describe('data-sveltekit attributes', () => {
	test('data-sveltekit-preload-code', async ({ page }) => {
		/** @type {string[]} */
		const responses = [];

		const nodes_location = process.env.DEV
			? '.svelte-kit/generated/dev/client/nodes/'
			: '/_app/immutable/nodes/';

		page.on('response', async (response) => {
			const url = response.url();
			if (url.includes(nodes_location)) {
				responses.push(url);
			}
		});

		// eager
		await page.goto('/data-sveltekit/preload-code');
		await page.locator('#eager').hover();
		await page.locator('#eager').dispatchEvent('touchstart');
		// expect 4 nodes on initial load: root layout, root error, current page, and eager preload
		expect(responses.length).toEqual(4);

		// viewport
		responses.length = 0;
		page.locator('#viewport').scrollIntoViewIfNeeded();
		await page.locator('#viewport').hover();
		await page.locator('#viewport').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(responses.length).toEqual(1);

		// hover
		responses.length = 0;
		await page.locator('#hover').hover();
		await page.locator('#hover').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(responses.length).toEqual(1);

		// tap
		responses.length = 0;
		await page.locator('#tap').hover();
		await page.locator('#tap').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(responses.length).toEqual(1);
	});

	test('data-sveltekit-preload-data', async ({ page }) => {
		/** @type {string[]} */
		const requests = [];
		page.on('request', (req) => {
			if (req.resourceType() === 'script') {
				req
					.response()
					.then(
						(res) => res?.text(),
						() => ''
					)
					.then((text) => {
						if (text?.includes('this string should only appear in this preloaded file')) {
							requests.push(req.url());
						}
					});
			}

			if (req.url().includes('__data.json')) {
				requests.push(req.url());
			}
		});

		await page.goto('/data-sveltekit/preload-data');
		await page.locator('#one').hover();
		await page.locator('#one').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(requests.length).toBe(2);

		requests.length = 0;
		// park the mouse so the previous phase's cursor position can't trigger a preload after hydration
		await page.mouse.move(0, 0);
		await page.goto('/data-sveltekit/preload-data');
		await page.locator('#two').hover();
		await page.locator('#two').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(requests.length).toBe(2);

		requests.length = 0;
		await page.mouse.move(0, 0);
		await page.goto('/data-sveltekit/preload-data');
		await page.locator('#three').hover();
		await page.locator('#three').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(requests.length).toBe(0);

		requests.length = 0;
		await page.mouse.move(0, 0);
		await page.goto('/data-sveltekit/preload-data');
		await page.locator('#tap').hover();
		await page.locator('#tap').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(requests.length).toBe(2);

		requests.length = 0;
		await page.mouse.move(0, 0);
		await page.goto('/data-sveltekit/preload-data');
		await page.locator('#dynamic').hover();
		await page.locator('#dynamic').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(requests.length).toBe(2);
		await page.waitForTimeout(100);
		await page.locator('#dynamic').hover();
		await page.locator('#dynamic').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(requests.length).toBe(2);
		await page.locator('#change_dynamic').click();
		await page.waitForTimeout(100);
		await page.locator('#dynamic').hover();
		await page.locator('#dynamic').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(requests.length).toBe(3);
	});

	test('data-sveltekit-preload-data failure does not trigger an unhandled rejection', async ({
		page
	}) => {
		/** @type {Error[]} */
		const errors = [];
		page.on('pageerror', (error) => errors.push(error));

		await page.route('**/data-sveltekit/preload-data/target/__data.json*', (route) =>
			route.abort('failed')
		);
		await page.goto('/data-sveltekit/preload-data');
		await page.locator('#one').hover();
		await page.waitForTimeout(100);

		expect(errors).toEqual([]);
	});

	test('data-sveltekit-preload-data network failure does not trigger navigation', async ({
		page,
		context,
		browserName
	}) => {
		await page.goto('/data-sveltekit/preload-data/offline');

		await context.setOffline(true);

		await page.locator('#one').dispatchEvent('mousemove');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);

		let offline_url = /\/data-sveltekit\/preload-data\/offline/;
		if (browserName === 'chromium') {
			// it's chrome-error://chromewebdata/ on ubuntu but not on windows
			offline_url = /chrome-error:\/\/chromewebdata\/|\/data-sveltekit\/preload-data\/offline/;
		}
		await expect(page).toHaveURL(offline_url);
	});

	test('data-sveltekit-preload-data error does not block user navigation', async ({
		page,
		context,
		browserName
	}) => {
		await page.goto('/data-sveltekit/preload-data/offline');

		await context.setOffline(true);

		await page.locator('#one').dispatchEvent('mousemove');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);

		await expect(page).toHaveURL('/data-sveltekit/preload-data/offline');

		await page.locator('#one').dispatchEvent('click');
		await page.waitForTimeout(100); // wait for navigation to start
		await page.waitForLoadState('networkidle');

		let offline_url = /\/data-sveltekit\/preload-data\/offline/;
		if (browserName === 'chromium') {
			// it's chrome-error://chromewebdata/ on ubuntu but not on windows
			offline_url = /chrome-error:\/\/chromewebdata\/|\/data-sveltekit\/preload-data\/offline/;
		}
		await expect(page).toHaveURL(offline_url);
	});

	test('data-sveltekit-preload does not abort ongoing navigation', async ({ page }) => {
		await page.goto('/data-sveltekit/preload-data/offline');

		await page.locator('#slow-navigation').dispatchEvent('click');
		await page.waitForTimeout(100); // wait for navigation to start
		await page.locator('#slow-navigation').dispatchEvent('mousemove');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);

		await expect(page).toHaveURL('/data-sveltekit/preload-data/offline/slow-navigation');
	});

	test('data-sveltekit-preload does not abort ongoing navigation #2', async ({ page }) => {
		await page.goto('/data-sveltekit/preload-data/offline');

		await page.locator('#slow-navigation').dispatchEvent('click');
		await page.waitForTimeout(100); // wait for navigation to start
		await page.locator('#one').dispatchEvent('mousemove');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);

		await expect(page).toHaveURL('/data-sveltekit/preload-data/offline/slow-navigation');
		await expect(page.getByText('slow navigation', { exact: true })).toBeVisible();
	});

	test('data-sveltekit-preload repeatedly works on the same anchor element', async ({
		page,
		clicknav
	}) => {
		/** @type {string[]} */
		const requests = [];
		page.on('request', (req) => {
			if (req.resourceType() === 'script') {
				req
					.response()
					.then(
						(res) => res?.text(),
						() => ''
					)
					.then((text) => {
						if (text?.includes('this string should only appear in this preloaded file')) {
							requests.push(req.url());
						}
					});
			}

			if (req.url().includes('__data.json')) {
				requests.push(req.url());
			}
		});

		await page.goto('/data-sveltekit/preload-data/repeat');
		await page.locator('#target').hover();
		await page.locator('#target').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(requests.length).toBe(2);

		requests.length = 0;
		await clicknav('#target', { waitForURL: '/data-sveltekit/preload-data/repeat/target' });
		expect(requests.length).toBe(0);

		await clicknav('#home', { waitForURL: '/data-sveltekit/preload-data/repeat' });
		expect(requests.length).toBe(0);

		await page.locator('#target').hover();
		await page.locator('#target').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(requests.length).toBe(1);

		requests.length = 0;
		await clicknav('#target', { waitForURL: '/data-sveltekit/preload-data/repeat/target' });
		expect(requests.length).toBe(0);
	});

	test('data-sveltekit-preload-data tap works after data-sveltekit-preload-code hover', async ({
		page
	}) => {
		/** @type {string[]} */
		const requests = [];
		page.on('request', (req) => {
			if (req.resourceType() === 'script') {
				req
					.response()
					.then(
						(res) => res?.text(),
						() => ''
					)
					.then((text) => {
						if (text?.includes('this string should only appear in this preloaded file')) {
							requests.push(req.url());
						}
					});
			}

			if (req.url().includes('__data.json')) {
				requests.push(req.url());
			}
		});

		await page.goto('/data-sveltekit/preload-data');
		await page.locator('#hover-then-tap').hover();
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(requests.length).toBe(1);

		await page.locator('#hover-then-tap').dispatchEvent('touchstart');
		await Promise.all([
			page.waitForTimeout(100), // wait for preloading to start
			page.waitForLoadState('networkidle') // wait for preloading to finish
		]);
		expect(requests.length).toBe(2);
	});

	test('data-sveltekit-reload', async ({ baseURL, page, clicknav }) => {
		await page.goto('/data-sveltekit/reload');
		let request_promise = page.waitForRequest(`${baseURL}/data-sveltekit/reload/target`);
		await clicknav('#one');
		await request_promise;

		await page.goto('/data-sveltekit/reload');
		request_promise = page.waitForRequest(`${baseURL}/data-sveltekit/reload/target`);
		await clicknav('#two');
		await request_promise;

		await page.goto('/data-sveltekit/reload');
		request_promise = page.waitForRequest(`${baseURL}/data-sveltekit/reload/target`, {
			timeout: 1000
		});
		request_promise.catch(() => {});
		await clicknav('#three');
		await expect(request_promise).rejects.toThrow();
	});

	test('data-sveltekit-reset', async ({ page, clicknav }) => {
		await page.goto('/data-sveltekit/reset');
		// await page.evaluate(() => window.scrollTo(0, 1000));
		await clicknav('#one');
		expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);

		await page.goto('/data-sveltekit/reset');
		await clicknav('#two');
		expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);

		await page.goto('/data-sveltekit/reset');
		// await page.evaluate(() => window.scrollTo(0, 1000));
		await clicknav('#three');
		expect(await page.evaluate(() => window.scrollY)).toBe(0);
	});

	test('data-sveltekit-replacestate', async ({ page, clicknav }) => {
		await page.goto('/');
		await page.goto('/data-sveltekit/replacestate');
		await clicknav('#one');
		await page.goBack();
		await expect(page).not.toHaveURL(/replacestate/);

		await page.goto('/');
		await page.goto('/data-sveltekit/replacestate');
		await clicknav('#two');
		await page.goBack();
		await expect(page).not.toHaveURL(/replacestate/);

		await page.goto('/');
		await page.goto('/data-sveltekit/replacestate');
		await clicknav('#three');
		await page.goBack();
		await expect(page).toHaveURL(/replacestate$/);
	});
});

test.describe('Content negotiation', () => {
	test('+server.js next to +page.svelte works', async ({ page }) => {
		const response = await page.goto('/routing/content-negotiation');

		expect(response?.headers()['vary']).toBe('Accept');
		expect(await page.textContent('p')).toBe('Hi');

		const pre = page.locator('pre');
		for (const method of ['GET', 'PUT', 'PATCH', 'POST', 'DELETE']) {
			await page.click(`button:has-text("${method}")`);
			await expect(pre).toHaveText(method);
		}
	});

	test('use:enhance uses action, not POST handler', async ({ page }) => {
		await page.goto('/routing/content-negotiation');

		await Promise.all([
			page.waitForResponse('/routing/content-negotiation'),
			page.click('button:has-text("Submit")')
		]);

		await expect(page.locator('[data-testid="form-result"]')).toHaveText('form.submitted: true');
	});
});

test.describe('env', () => {
	test('can access public env in app.html', async ({ page }) => {
		await page.goto('/');
		expect(await page.locator('body').getAttribute('class')).toContain('groovy');
	});

	test('can access public env in hooks.client.js', async ({ page }) => {
		await page.goto('/');
		expect(
			await page.evaluate(
				() =>
					/** @type {Window & typeof globalThis & { PUBLIC_DYNAMIC: string }} */ (window)
						.PUBLIC_DYNAMIC
			)
		).toBe('accessible anywhere/evaluated at run time');
	});

	test('uses correct dynamic env when navigating from prerendered page', async ({
		page,
		clicknav
	}) => {
		await page.goto('/prerendering/env/prerendered');
		await clicknav('[href="/prerendering/env/dynamic"]');
		await expect(page.locator('h2')).toHaveText('prerendering: false');
	});

	test('waits for dynamic env before loading the client to decode streamed data', async ({
		page
	}) => {
		await page.route('**/env.js', async (route) => {
			await new Promise((fulfil) => setTimeout(fulfil, 200));
			await route.continue();
		});

		await page.goto('/prerendering/env/streamed');
		await expect(page.locator('h2')).toHaveText('It works!');
	});
});

test.describe('Snapshots', () => {
	test('restores function snapshots when hydration falls back to mounting an error page', async ({
		page
	}) => {
		await page.goto('/errors/load-client?snapshot');
		await expect(page.locator('h1')).toHaveText('500');
		await page.locator('[data-testid="stale-input"]').fill('error value');

		await page.reload();
		await expect(page.locator('h1')).toHaveText('500');
		await expect(page.locator('[data-testid="stale-input"]')).toHaveValue('error value');
	});

	test('restores function snapshots on reload once after afterNavigate when ssr is disabled', async ({
		page
	}) => {
		await page.goto('/no-ssr/snapshot/helper');
		await expect(page.locator('[data-testid="order"]')).toHaveText('afterNavigate');
		await page.locator('input').fill('reload value');

		await page.reload();
		await expect(page.locator('input')).toHaveValue('reload value');
		await expect(page.locator('[data-testid="order"]')).toHaveText('afterNavigate,restore');
	});

	test('recovers snapshotted data', async ({ page, clicknav }) => {
		await page.goto('/snapshot/a');

		let input = page.locator('input');
		await input.type('hello');

		await clicknav('[href="/snapshot/b"]');
		await page.goBack();

		input = page.locator('input');
		expect(await input.inputValue()).toBe('hello');

		await input.clear();
		await input.type('works for cross-document navigations');

		await clicknav('[href="/snapshot/c"]');
		await page.goBack();
		expect(await page.locator('input').inputValue()).toBe('works for cross-document navigations');

		input = page.locator('input');
		await input.clear();
		await input.type('works for reloads');

		await page.reload();
		expect(await page.locator('input').inputValue()).toBe('works for reloads');
	});

	test('restores snapshot after afterNavigate on popstate', async ({ page, clicknav }) => {
		await page.goto('/snapshot/order');
		await clicknav('[href="/snapshot/b"]');
		await page.goBack();

		await expect(page.locator('[data-testid="order"]')).toHaveText('afterNavigate,restore');
	});

	test('restores snapshot after afterNavigate on reload', async ({ page }) => {
		await page.goto('/snapshot/order');
		await page.reload();

		await expect(page.locator('[data-testid="order"]')).toHaveText('afterNavigate,restore');
	});

	test('captures and restores function snapshots', async ({ page, clicknav }) => {
		await page.goto('/snapshot/helper');
		await page.locator('[data-testid="default"]').fill('default value');
		await page.locator('[data-testid="manual"]').fill('manual value');
		await page.locator('[data-testid="layout"]').fill('layout value');

		await clicknav('[href="/snapshot/helper/b"]');
		await expect(page.locator('[data-testid="layout"]')).toHaveValue('');

		await page.goBack();

		await expect(page.locator('[data-testid="default"]')).toHaveValue('default value');
		await expect(page.locator('[data-testid="manual"]')).toHaveValue('manual value');
		await expect(page.locator('[data-testid="layout"]')).toHaveValue('layout value');
		await expect(page.locator('[data-testid="order"]')).toHaveText('afterNavigate,restore');
	});

	test('persists function snapshots with transport support', async ({ page }) => {
		await page.goto('/snapshot/helper');
		await page.locator('[data-testid="default"]').fill('reload value');
		await page.getByRole('button', { name: 'change transport value' }).click();

		await page.reload();

		await expect(page.locator('[data-testid="default"]')).toHaveValue('reload value');
		await expect(page.locator('[data-testid="transport"]')).toHaveText('restored!');
		await expect(page.locator('[data-testid="order"]')).toHaveText('afterNavigate,restore');
	});

	test('starts fresh when a pushed entry reuses an abandoned history index', async ({
		page,
		clicknav
	}) => {
		await page.goto('/snapshot/stale/a');
		await clicknav('[href="/snapshot/stale/b"]');

		await page.locator('[data-testid="toggle"]').click();
		await page.locator('[data-testid="stale-input"]').fill('abandoned value');

		await clicknav('[href="/snapshot/stale/a"]');

		// jump straight back two entries so the abandoned entry is never revisited
		const index = await page.evaluate(() => history.state['sveltekit:metadata'].historyIndex);
		await page.evaluate(() => history.go(-2));
		await page.waitForFunction(
			(previous) => history.state['sveltekit:metadata'].historyIndex === previous - 2,
			index
		);
		await page.waitForTimeout(200);

		// pushing reuses the abandoned entry's index, whose snapshot must not leak
		await clicknav('[href="/snapshot/stale/b"]');
		await page.locator('[data-testid="toggle"]').click();
		await expect(page.locator('[data-testid="stale-input"]')).toHaveValue('');
	});

	test('captures and restores function snapshots on shallow navigations', async ({ page }) => {
		await page.goto('/snapshot/helper');
		const input = page.locator('[data-testid="default"]');

		await input.fill('one');
		await page.getByRole('button', { name: 'shallow', exact: true }).click();
		await input.fill('two');

		await page.goBack();
		await expect(input).toHaveValue('one');

		await page.goForward();
		await expect(input).toHaveValue('two');
	});
});

test.describe('Streaming', () => {
	test('Works for universal load functions (client nav)', async ({ page }) => {
		await page.goto('/streaming');
		page.click('[href="/streaming/universal"]');

		await expect(page.locator('p.eager')).toHaveText('eager');
		expect(page.locator('p.loadingsuccess')).toBeVisible();
		expect(page.locator('p.loadingfail')).toBeVisible();

		await expect(page.locator('p.success')).toHaveText('success');
		await expect(page.locator('p.fail')).toHaveText('fail');
		expect(page.locator('p.loadingsuccess')).toBeHidden();
		expect(page.locator('p.loadingfail')).toBeHidden();
	});

	test('Works for server load functions (client nav)', async ({ page }) => {
		await page.goto('/streaming');
		page.click('[href="/streaming/server"]');

		await expect(page.locator('p.eager')).toHaveText('eager');
		expect(page.locator('p.loadingsuccess')).toBeVisible();
		expect(page.locator('p.loadingfail')).toBeVisible();

		await expect(page.locator('p.success')).toHaveText('success', { timeout: 15000 });
		await expect(page.locator('p.fail')).toHaveText('fail (500 Internal Error)', {
			timeout: 15000
		});
		expect(page.locator('p.loadingsuccess')).toBeHidden();
		expect(page.locator('p.loadingfail')).toBeHidden();
	});

	test('Catches fetch errors from server load functions (client nav)', async ({ page }) => {
		await page.goto('/streaming');
		page.click('[href="/streaming/server-error"]');

		await expect(page.locator('p.eager')).toHaveText('eager');
		expect(page.locator('p.fail')).toBeVisible();
	});

	test('Catches rejected streamed server data after another load delays data serialization', async ({
		page
	}) => {
		await page.goto('/streaming');
		await page.click('[href="/streaming/server/delayed-rejection"]');

		await expect(page.locator('p.eager')).toHaveText('eager');
		await expect(page.locator('p.fail')).toHaveText('delayed rejection (500 Internal Error)');
	});

	test('Handles preloaded streamed rejections before navigation', async ({ page, app }) => {
		const path = '/streaming/server/delayed-rejection';
		/** @type {Error[]} */
		const errors = [];
		let data_requests = 0;

		page.on('pageerror', (error) => errors.push(error));
		page.on('request', (request) => {
			if (new URL(request.url()).pathname === `${path}/__data.json`) data_requests += 1;
		});

		await page.goto('/streaming');
		await app.preloadData(path);

		// Let rejection events be dispatched while the destination's await block is not mounted.
		await page.evaluate(
			() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
		);
		await expect(page).toHaveURL(/\/streaming$/);
		expect(errors).toEqual([]);

		await app.goto(path);
		await expect(page.locator('p.fail')).toHaveText('delayed rejection (500 Internal Error)');
		expect(data_requests).toBe(1);
		expect(errors).toEqual([]);
	});

	test('Handles streamed rejections before hydration', async ({ page }) => {
		/** @type {Error[]} */
		const errors = [];
		page.on('pageerror', (error) => errors.push(error));

		await page.goto('/streaming/server/delayed-rejection');
		await expect(page.locator('p.fail')).toHaveText('delayed rejection (500 Internal Error)');
		expect(errors).toEqual([]);
	});

	test('Keeps streaming after a value that cannot be serialized', async ({ page }) => {
		await page.goto('/streaming');
		await page.click('[href="/streaming/unserializable"]');
		await expect(page.locator('p.invalid')).toHaveText('fail');
		await expect(page.locator('p.later')).toHaveText('later');

		await page.reload();
		await expect(page.locator('p.invalid')).toHaveText('fail');
		await expect(page.locator('p.later')).toHaveText('later');
	});

	test('Reports a client that fails to load once', async ({ page }) => {
		test.skip(!!process.env.DEV);

		/** @type {Error[]} */
		const errors = [];
		page.on('pageerror', (error) => errors.push(error));

		await page.route('**/entry/start.*.js', (route) => route.abort());
		await page.goto('/streaming/server', { wait_for_started: false });
		await expect.poll(() => errors.length).toBeGreaterThan(0);
		await page.evaluate(() => new Promise((fulfil) => setTimeout(fulfil, 100)));
		expect(errors).toHaveLength(1);
	});

	// TODO `vite preview` buffers responses, causing these tests to fail
	if (process.env.DEV) {
		test('Works for universal load functions (direct hit)', async ({ page }) => {
			// `waitUntil: 'commit'` resolves as soon as the streamed response starts (so we can
			// observe the still-loading state), and `wait_for_started: false` avoids the page
			// fixture leaving a floating `waitForSelector('body.started')` that rejects with
			// "Target page... has been closed" when the test ends before hydration completes.
			await page.goto('/streaming/universal', { waitUntil: 'commit', wait_for_started: false });

			// Write first assertion like this to control the retry interval. Else it might happen that
			// the test fails because the next retry is too late (probably uses a back-off strategy)
			await expect(async () => {
				expect(await page.locator('p.eager').textContent()).toBe('eager');
			}).toPass({
				intervals: [100]
			});

			expect(page.locator('p.loadingsuccess')).toBeVisible();
			expect(page.locator('p.loadingfail')).toBeVisible();

			await expect(page.locator('p.success')).toHaveText('success');
			await expect(page.locator('p.fail')).toHaveText('fail');
			expect(page.locator('p.loadingsuccess')).toBeHidden();
			expect(page.locator('p.loadingfail')).toBeHidden();
		});

		test('Works for server load functions (direct hit)', async ({ page }) => {
			await page.goto('/streaming/server', { waitUntil: 'commit', wait_for_started: false });

			// Write first assertion like this to control the retry interval. Else it might happen that
			// the test fails because the next retry is too late (probably uses a back-off strategy)
			await expect(async () => {
				expect(await page.locator('p.eager').textContent()).toBe('eager');
			}).toPass({
				intervals: [100]
			});

			expect(page.locator('p.loadingsuccess')).toBeVisible();
			expect(page.locator('p.loadingfail')).toBeVisible();

			await expect(page.locator('p.success')).toHaveText('success');
			await expect(page.locator('p.fail')).toHaveText('fail (500 Internal Error)');
			expect(page.locator('p.loadingsuccess')).toBeHidden();
			expect(page.locator('p.loadingfail')).toBeHidden();
		});

		test('Works with a fast and a slow server load functions which (direct hit)', async ({
			page
		}) => {
			await page.goto('/streaming/server/fast-n-slow');

			expect(await page.locator('p.ssrd').textContent()).toBe('ssrd');
			await expect(page.locator('p.fast')).toHaveText('fast');
			await expect(page.locator('p.streamed')).toHaveText('streamed');
		});

		test('Catches fetch errors from server load functions (direct hit)', async ({ page }) => {
			await page.goto('/streaming/server-error', { waitUntil: 'commit', wait_for_started: false });
			await expect(page.locator('p.eager')).toHaveText('eager');
			await expect(page.locator('p.fail')).toHaveText('fail');
		});
	}
});

test.describe('Actions', () => {
	test('page state has correct data', async ({ page }) => {
		await page.goto('/actions/enhance');
		const pre = page.locator('pre.data1');

		await expect(pre).toHaveText('prop: 0, state: 0');
		await page.locator('.form4').click();
		await expect(pre).toHaveText('prop: 1, state: 1');
		await page.evaluate('window.svelte_tick()');
		await expect(pre).toHaveText('prop: 1, state: 1');
	});

	test('cross-page action navigation is client-side', async ({ page }) => {
		await page.goto('/actions/cross-page/source');
		await page.evaluate(() => (window.nav_marker = true));

		await page.locator('button.submit-success').click();

		await expect(page.locator('pre.destination-form')).toHaveText(
			JSON.stringify({ source: 'destination', username: 'paolo' })
		);
		expect(await page.evaluate(() => window.nav_marker)).toBe(true);
	});

	test('non-redirect action results cannot navigate to another origin', async ({ page }) => {
		await page.goto('/actions/cross-page/source');
		const url = page.url();
		await page.route('**://attacker.example/**', (route) => route.fulfill({ body: 'external' }));
		await page.route('**/actions/cross-page/destination?**', async (route) => {
			const response = await route.fetch();
			await route.fulfill({
				response,
				json: { ...(await response.json()), location: '//attacker.example/path' }
			});
		});

		await page.locator('button.submit-success').click();
		await expect(page.locator('pre.source-form')).toHaveText(
			JSON.stringify({ source: 'destination', username: 'paolo' })
		);
		expect(page.url()).toBe(url);
	});

	test('same-page action drops query params omitted from the action', async ({ page }) => {
		await page.goto('/actions/cross-page/same-page?page=2');
		await page.locator('button.submit-relative').click();

		await expect(page.locator('pre.form-json')).toHaveText(
			JSON.stringify({ where: '/actions/cross-page/same-page' })
		);

		const url = new URL(page.url());
		expect(url.pathname).toBe('/actions/cross-page/same-page');
		expect(url.search).toBe('');
	});

	test('semantically identical action query refreshes without navigating', async ({ page }) => {
		await page.goto('/actions/cross-page/same-page?a=1&b=2');
		const loaded_at = await page.locator('pre.loaded-at').innerText();
		await page.evaluate(() => (window.nav_marker = true));

		await page.locator('button.submit-reordered').click();

		await expect(page.locator('pre.form-json')).toHaveText(
			JSON.stringify({ where: '/actions/cross-page/same-page' })
		);
		await expect(page.locator('pre.loaded-at')).not.toHaveText(loaded_at);
		expect(await page.evaluate(() => window.nav_marker)).toBe(true);
		expect(new URL(page.url()).search).toBe('?a=1&b=2');
	});

	test('failures do not refresh by default but can opt in', async ({ page }) => {
		await page.goto('/actions/cross-page/same-page');
		let loaded_at = await page.locator('pre.loaded-at').innerText();

		await page.locator('button.submit-failure').click();
		await expect(page.locator('pre.form-json')).toHaveText(JSON.stringify({ failed: true }));
		await expect(page.locator('pre.loaded-at')).toHaveText(loaded_at);

		loaded_at = await page.locator('pre.loaded-at').innerText();
		await page.locator('button.submit-failure-refresh').click();
		await expect(page.locator('pre.form-json')).toHaveText(JSON.stringify({ failed: true }));
		await expect(page.locator('pre.loaded-at')).not.toHaveText(loaded_at);
	});

	test('cross-page refresh defaults depend on the result type', async ({ page }) => {
		await page.goto('/actions/cross-page/source');
		let layout_loaded_at = await page.locator('pre.layout-loaded-at').innerText();

		await page.locator('button.submit-failure').click();
		await expect(page.locator('pre.destination-form')).toHaveText(
			JSON.stringify({ problem: 'invalid', username: 'paolo' })
		);
		await expect(page.locator('pre.layout-loaded-at')).toHaveText(layout_loaded_at);

		await page.goto('/actions/cross-page/source');
		layout_loaded_at = await page.locator('pre.layout-loaded-at').innerText();
		await page.locator('button.submit-success').click();
		await expect(page.locator('pre.layout-loaded-at')).not.toHaveText(layout_loaded_at);
	});

	test('cross-page action navigation strips only the named-action param', async ({ page }) => {
		await page.goto('/actions/cross-page/source');
		await page.locator('button.submit-extra-params').click();

		await expect(page.locator('pre.destination-form')).toHaveText(
			JSON.stringify({ source: 'destination', username: 'paolo' })
		);

		const url = new URL(page.url());
		expect(url.pathname).toBe('/actions/cross-page/destination');
		expect(url.searchParams.get('redirectTo')).toBe('/dashboard');
		expect([...url.searchParams.keys()].some((key) => key.startsWith('/'))).toBe(false);

		// the destination's `load` sees the stripped URL
		await expect(page.locator('pre.load-search')).toHaveText('?redirectTo=%2Fdashboard');
	});

	test('cross-page action navigation pushes a history entry', async ({ page }) => {
		await page.goto('/actions/cross-page/source');
		await page.locator('button.submit-success').click();

		await expect(page.locator('pre.destination-form')).toHaveText(
			JSON.stringify({ source: 'destination', username: 'paolo' })
		);

		await page.goBack();
		await expect(page.locator('h1.source')).toHaveText('source');
		expect(new URL(page.url()).pathname).toBe('/actions/cross-page/source');

		// form data is ephemeral — going forward again renders the destination without it
		await page.goForward();
		await expect(page.locator('pre.destination-form')).toHaveText(JSON.stringify(null));
	});

	test('update navigate option applies the result to the current page', async ({ page }) => {
		await page.goto('/actions/cross-page/source');
		await page.locator('button.submit-stay').click();

		await expect(page.locator('pre.source-form')).toHaveText(
			JSON.stringify({ problem: 'invalid', username: 'paolo' })
		);
		expect(new URL(page.url()).pathname).toBe('/actions/cross-page/source');
	});

	test('update navigate option does not suppress redirects', async ({ page }) => {
		await page.goto('/actions/cross-page/source');
		await page.locator('button.submit-redirect-stay').click();

		await expect(page.locator('h1.redirected')).toHaveText('redirected');
		expect(new URL(page.url()).pathname).toBe('/actions/cross-page/redirected');
	});

	test('update({ refreshAll: false }) still navigates to the cross-page action', async ({
		page
	}) => {
		await page.goto('/actions/cross-page/refreshall-false');
		await page.locator('button.submit-success').click();

		await expect(page.locator('pre.destination-form')).toHaveText(
			JSON.stringify({ source: 'destination', username: 'paolo' })
		);
		expect(new URL(page.url()).pathname).toBe('/actions/cross-page/destination');
	});
});

test.describe('Assets', () => {
	test('only one link per stylesheet', async ({ page }) => {
		if (process.env.DEV) return;

		await page.goto('/');

		expect(
			await page.evaluate(() => {
				/** @type {HTMLLinkElement[]} */
				const links = Array.from(document.head.querySelectorAll('link[rel=stylesheet]'));

				for (let i = 0; i < links.length;) {
					const link = links.shift();
					const asset_name = link?.href.split('/').at(-1);
					if (asset_name && links.some((link) => link.href.includes(asset_name))) {
						return false;
					}
				}

				return true;
			})
		).toBe(true);
	});
});

test.describe('goto', () => {
	test('goto fails with external URL', async ({ page }) => {
		await page.goto('/goto');
		await page.click('button');

		await expect(page.locator('p')).not.toHaveText('...');
		expect(await page.locator('p').textContent()).toContainKitDiagnostic(
			'navigation_external_url',
			process.env.DEV ? { contains: ['`goto`', '"https://example.com"'] } : { url_only: true }
		);
	});

	test('goto fails with a URL that does not resolve to a route', async ({ page }) => {
		await page.goto('/goto/no-such-route');
		await page.click('button');

		await expect(page.locator('p')).not.toHaveText('...');
		expect(await page.locator('p').textContent()).toContainKitDiagnostic(
			'navigation_route_missing',
			process.env.DEV ? { contains: ['`goto`'] } : { url_only: true }
		);
	});

	test('supports the deprecated replaceState option', async ({ app, page }) => {
		/** @type {string[]} */
		const warnings = [];
		page.on('console', (message) => {
			if (message.type() === 'warning') warnings.push(message.text());
		});

		await page.goto('/goto/testentry');
		await app.goto('/goto/teststart');
		await app.goto('/goto/testfinish', { replaceState: true });
		await page.goBack();
		await expect(page).toHaveURL('/goto/testentry');

		// warned once, and only in development
		const deprecations = warnings.filter((warning) =>
			warning.includes('goto_replace_state_deprecated')
		);
		expect(deprecations).toHaveLength(process.env.DEV ? 1 : 0);
		if (process.env.DEV) {
			expect(deprecations[0]).toContainKitDiagnostic('goto_replace_state_deprecated', {
				contains: ['replaceState: true']
			});
		}
	});

	test('persists state through redirects when persistState is true', async ({ app, page }) => {
		await page.goto('/goto/teststart');
		await app.goto('/goto/loadreplace1', { state: { active: true }, persistState: true });
		await expect(page).toHaveURL('/goto/testfinish');
		await expect(page.locator('p')).toHaveText('active: true');

		await page.reload();
		await expect(page.locator('p')).toHaveText('active: true');
	});

	test.describe('navigation and redirects should be consistent between web native and sveltekit based', () => {
		const testEntryPage = '/goto/testentry';
		const testStartPage = '/goto/teststart';
		const testFinishPage = '/goto/testfinish';
		const nonexistentPage = '/goto/nonexistent';
		const loadReplacePage = '/goto/loadreplace1';

		test.beforeEach(async ({ page }) => {
			await page.goto(testEntryPage);
			await page.goto(testStartPage);

			await expect(page).toHaveURL(testStartPage);
		});

		/**
		 * @param {string} from
		 * @param {string} to
		 * @returns {(page: import('@playwright/test').Page) => Promise<void>}
		 */
		function makeExpectGoback(from, to) {
			return async (page) => {
				await expect(page).toHaveURL(from);
				await page.goBack();
				await expect(page).toHaveURL(to);
			};
		}

		test.describe('navigating outside the app on sameorigin', () => {
			test.describe('without replace', () => {
				const expectGoback = makeExpectGoback(nonexistentPage, testStartPage);

				test('app.goto rejects and does not navigate', async ({ app, page }) => {
					// `goto` is only for routes within the app; navigating to a
					// non-existent route rejects and leaves the URL unchanged
					await expect(app.goto(nonexistentPage, { replace: false })).rejects.toBeTruthy();
					await expect(page).toHaveURL(testStartPage);
				});

				test('location.assign', async ({ page }) => {
					await page.evaluate((url) => {
						location.assign(url);
					}, nonexistentPage);
					await expectGoback(page);
				});
			});

			test.describe('with replace', () => {
				const expectGoback = makeExpectGoback(nonexistentPage, testEntryPage);

				test('app.goto rejects and does not navigate', async ({ app, page }) => {
					// `goto` is only for routes within the app; navigating to a
					// non-existent route rejects and leaves the URL unchanged
					await expect(app.goto(nonexistentPage, { replace: true })).rejects.toBeTruthy();
					await expect(page).toHaveURL(testStartPage);
				});

				test('location.replace', async ({ page }) => {
					await page.evaluate((url) => {
						location.replace(url);
					}, nonexistentPage);
					await expectGoback(page);
				});
			});
		});

		test.describe('redirect after invalidation', () => {
			test.beforeEach(async ({ app }) => {
				await app.goto(`${testStartPage}?redirect`, { replace: true });
			});

			const expectGoback = makeExpectGoback(testFinishPage, testEntryPage);

			test('app.invalidate', async ({ app, page }) => {
				await app.invalidate('app:goto');
				await expectGoback(page);
			});

			test('location.reload', async ({ page }) => {
				await page.evaluate(() => {
					location.reload();
				});
				await expectGoback(page);
			});
		});

		test.describe('navigating through redirect chain', () => {
			test.describe('without replace', () => {
				const expectGoback = makeExpectGoback(testFinishPage, testStartPage);

				test('app.goto', async ({ app, page }) => {
					await app.goto(loadReplacePage, { replace: false });

					await expectGoback(page);
				});

				test('location.assign', async ({ page }) => {
					await page.evaluate((url) => {
						location.assign(url);
					}, loadReplacePage);

					await expectGoback(page);
				});
			});

			test.describe('with replace', () => {
				const expectGoback = makeExpectGoback(testFinishPage, testEntryPage);

				test('app.goto', async ({ app, page }) => {
					await app.goto(loadReplacePage, { replace: true });

					await expectGoback(page);
				});

				test('location.replace', async ({ page }) => {
					await page.evaluate((url) => {
						location.replace(url);
					}, loadReplacePage);

					await expectGoback(page);
				});
			});
		});
	});
});

test.describe('untrack', () => {
	test('untracks server load function', async ({ page, clicknav }) => {
		await page.goto('/untrack/server/1');
		expect(await page.textContent('p.url')).toBe('/untrack/server/1');
		const id = await page.textContent('p.id');
		await clicknav('a[href="/untrack/server/2"]');
		expect(await page.textContent('p.url')).toBe('/untrack/server/2');
		expect(await page.textContent('p.id')).toBe(id);
	});

	test('untracks universal load function', async ({ page, clicknav }) => {
		await page.goto('/untrack/universal/1');
		expect(await page.textContent('p.url')).toBe('/untrack/universal/1');
		const id = await page.textContent('p.id');
		await clicknav('a[href="/untrack/universal/2"]');
		expect(await page.textContent('p.url')).toBe('/untrack/universal/2');
		expect(await page.textContent('p.id')).toBe(id);
	});
});

test.describe('Shallow routing', () => {
	test('Adds state without changing the current URL', async ({ page }) => {
		await page.goto('/shallow-routing/push-state');
		await expect(page.locator('p')).toHaveText('active: false');

		await page.locator('[data-id="one"]').click();
		await expect(page.locator('p')).toHaveText('active: true');
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/push-state /shallow-routing/push-state {}'
		);
		await expect.poll(() => page.evaluate(() => window.shallow_navigation_log.length)).toBe(4);
		expect(await page.evaluate(() => window.shallow_navigation_log)).toEqual([
			{
				hook: 'before',
				params: {},
				path: '/shallow-routing/push-state',
				route: '/shallow-routing/push-state',
				shallow: true,
				type: 'goto'
			},
			{
				hook: 'on',
				shallow: true,
				type: 'goto'
			},
			{
				hook: 'after',
				shallow: true,
				state: 'active: true',
				type: 'goto'
			},
			{
				hook: 'complete'
			}
		]);

		await page.goBack();
		await expect(page.locator('p')).toHaveText('active: false');
		await expect(page.locator('[data-id="shallow"]')).toHaveText('null');
	});

	for (const button of ['one', 'params']) {
		test(`Runs shallow history navigation hooks (${button})`, async ({ page }) => {
			await page.goto('/shallow-routing/push-state');
			const now = await page.locator('[data-id="now"]').textContent();
			await page.locator(`[data-id="${button}"]`).click();
			await expect.poll(() => page.evaluate(() => window.shallow_navigation_log.length)).toBe(4);
			await page.evaluate(() => (window.shallow_navigation_log = []));

			await page.goBack();
			await expect(page.locator('p')).toHaveText('active: false');
			await expect
				.poll(() => page.evaluate(() => window.shallow_navigation_log))
				.toEqual([
					{
						hook: 'before',
						params: {},
						path: '/shallow-routing/push-state',
						route: '/shallow-routing/push-state',
						shallow: true,
						type: 'popstate'
					},
					{ hook: 'on', shallow: true, type: 'popstate' },
					{ hook: 'after', shallow: true, state: 'active: false', type: 'popstate' },
					{ hook: 'complete' }
				]);
			await expect(page.locator('[data-id="now"]')).toHaveText(now ?? '');
			await page.evaluate(() => (window.shallow_navigation_log = []));

			await page.goForward();
			await expect(page.locator('p')).toHaveText('active: true');
			await expect.poll(() => page.evaluate(() => window.shallow_navigation_log.length)).toBe(4);
			expect(await page.evaluate(() => window.shallow_navigation_log)).toEqual([
				{
					hook: 'before',
					params: button === 'params' ? { param: 'hello' } : {},
					path: '/shallow-routing/push-state' + (button === 'params' ? '/hello' : ''),
					route: '/shallow-routing/push-state' + (button === 'params' ? '/[param]' : ''),
					shallow: true,
					type: 'popstate'
				},
				{ hook: 'on', shallow: true, type: 'popstate' },
				{ hook: 'after', shallow: true, state: 'active: true', type: 'popstate' },
				{ hook: 'complete' }
			]);
			await expect(page.locator('[data-id="now"]')).toHaveText(now ?? '');
		});
	}

	test('Keeps hash-only history traversal hook-free in a shallow context', async ({
		page,
		app
	}) => {
		await page.goto('/shallow-routing/push-state');
		await app.goto('', { shallow: true, state: { active: true } });
		await page.evaluate(() => (window.shallow_navigation_log = []));

		// Native hash links inherit the shallow entry's state and rendered URL.
		for (const hash of ['#one', '#two']) {
			await page.evaluate((hash) => {
				const a = document.createElement('a');
				a.href = hash;
				document.body.append(a);
				a.click();
				a.remove();
			}, hash);
			await expect(page).toHaveURL(new RegExp(`${hash}$`));
		}

		await page.goBack();
		await expect(page).toHaveURL(/#one$/);
		await page.goBack();
		await expect(page).toHaveURL('/shallow-routing/push-state');
		await page.goForward();
		await expect(page).toHaveURL(/#one$/);
		await page.goForward();
		await expect(page).toHaveURL(/#two$/);
		await expect(page.locator('p')).toHaveText('active: true');
		expect(await page.evaluate(() => window.shallow_navigation_log)).toEqual([]);

		// A shallow goto that changes only the hash must still run hooks, including
		// on traversal. URL/state equality alone cannot distinguish these entries.
		await app.goto('#three', { shallow: true, state: { active: true } });
		await page.evaluate(() => (window.shallow_navigation_log = []));
		await page.goBack();
		await expect(page).toHaveURL(/#two$/);
		await expect
			.poll(() => page.evaluate(() => window.shallow_navigation_log.map((n) => n.hook)))
			.toEqual(['before', 'on', 'after', 'complete']);
		await page.evaluate(() => (window.shallow_navigation_log = []));
		await page.goForward();
		await expect(page).toHaveURL(/#three$/);
		await expect
			.poll(() => page.evaluate(() => window.shallow_navigation_log.map((n) => n.hook)))
			.toEqual(['before', 'on', 'after', 'complete']);
	});

	test('Waits for onNavigate when restoring shallow history', async ({ page }) => {
		await page.goto('/shallow-routing/push-state?defer');
		await page.locator('[data-id="one"]').click();
		await expect.poll(() => page.evaluate(() => window.shallow_navigation_log.length)).toBe(4);
		await page.evaluate(() => (window.shallow_navigation_log = []));

		await page.goBack();
		await expect
			.poll(() => page.evaluate(() => window.shallow_navigation_log.map((n) => n.hook)))
			.toEqual(['before', 'on']);
		await expect(page.locator('p')).toHaveText('active: true');

		await page.evaluate(() => document.dispatchEvent(new Event('continue-navigation')));
		await expect(page.locator('p')).toHaveText('active: false');
		await expect
			.poll(() => page.evaluate(() => window.shallow_navigation_log.map((n) => n.hook)))
			.toEqual(['before', 'on', 'after', 'cleanup', 'complete']);

		await page.evaluate(() => (window.shallow_navigation_log = []));
		await page.locator('[data-id="one"]').click();
		await expect
			.poll(() => page.evaluate(() => window.shallow_navigation_log.map((n) => n.hook)))
			.toEqual(['before', 'on', 'after', 'complete']);
	});

	test('Does not commit a superseded shallow history restoration', async ({ page, app }) => {
		await page.goto('/shallow-routing/push-state?defer');
		await page.locator('[data-id="one"]').click();
		await expect.poll(() => page.evaluate(() => window.shallow_navigation_log.length)).toBe(4);
		await page.evaluate(() => (window.shallow_navigation_log = []));

		await page.goBack();
		await expect
			.poll(() => page.evaluate(() => window.shallow_navigation_log.map((n) => n.hook)))
			.toEqual(['before', 'on']);
		await app.goto('/shallow-routing/push-state', { shallow: true, state: { active: true } });
		await page.evaluate(() => document.dispatchEvent(new Event('continue-navigation')));
		await expect
			.poll(() => page.evaluate(() => window.shallow_navigation_log.map((n) => n.hook)))
			.toEqual(['before', 'on', 'on', 'after', 'aborted']);
		await expect(page.locator('p')).toHaveText('active: true');

		await page.evaluate(() => (window.shallow_navigation_log = []));
		await app.goto('/shallow-routing/push-state', { shallow: true });
		expect(await page.evaluate(() => window.shallow_navigation_log.map((n) => n.hook))).toEqual([
			'before',
			'on',
			'after',
			'complete'
		]);
	});

	test('Can cancel shallow history restoration', async ({ page, baseURL }) => {
		await page.goto('/shallow-routing/push-state?cancel-popstate');
		await page.locator('[data-id="params"]').click();
		await expect.poll(() => page.evaluate(() => window.shallow_navigation_log.length)).toBe(4);
		const entry = await page.evaluate(() => history.state);
		await page.evaluate(() => (window.shallow_navigation_log = []));

		await page.goBack();
		await expect.poll(() => page.evaluate(() => history.state)).toEqual(entry);
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state/hello`);
		await expect(page.locator('p')).toHaveText('active: true');
		expect(await page.evaluate(() => window.shallow_navigation_log)).toEqual([
			{
				hook: 'before',
				params: {},
				path: '/shallow-routing/push-state',
				route: '/shallow-routing/push-state',
				shallow: true,
				type: 'popstate'
			}
		]);
	});

	test('serializes custom objects in state', async ({ page }) => {
		await page.goto('/shallow-routing/push-state/foo');
		await expect(page.locator('[data-testid=foo]')).toHaveText('foo: nope');
		await expect(page.locator('[data-testid=count]')).toHaveText('count: nope');

		await page.locator('[data-id=shallow]').click();
		await expect(page.locator('[data-testid=foo]')).toHaveText('foo: it works?!');
		await expect(page.locator('[data-testid=count]')).toHaveText('count: 0');

		// State is round-tripped before it becomes page.state, so it cannot retain $state reactivity.
		await page.getByText('bump count').click();
		await expect(page.locator('[data-testid=count]')).toHaveText('count: 0');

		await page.goBack();
		await expect(page.locator('[data-testid=foo]')).toHaveText('foo: nope');

		await page.goForward();
		await expect(page.locator('[data-testid=foo]')).toHaveText('foo: it works?!');

		await page.locator('[data-id=full]').click();
		await expect(page.locator('[data-testid=foo]')).toHaveText('foo: it works?!');
	});

	test('Shallow navigates to a new URL', async ({ baseURL, page }) => {
		await page.goto('/shallow-routing/push-state');
		await expect(page.locator('p')).toHaveText('active: false');

		await page.locator('[data-id="two"]').click();
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state/a`);
		await expect(page.locator('h1')).toHaveText('parent');
		await expect(page.locator('p')).toHaveText('active: true');
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/push-state/a /shallow-routing/push-state/a {}'
		);

		// Reload should mean we don't do shallow routing and instead show the real page
		await page.reload();
		await expect(page.locator('h1')).toHaveText('a');
		await expect(page.locator('p')).toHaveText('active: false');
		await expect(page.locator('[data-id="shallow"]')).toHaveText('null');

		await page.goBack();
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state`);
		await expect(page.locator('h1')).toHaveText('parent');
		await expect(page.locator('p')).toHaveText('active: false');

		// Going forward again should reactivate shallow routing
		await page.goForward();
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state/a`);
		await expect(page.locator('h1')).toHaveText('parent');
		await expect(page.locator('p')).toHaveText('active: true');
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/push-state/a /shallow-routing/push-state/a {}'
		);

		await page.reload();
		await expect(page.locator('h1')).toHaveText('a');
		await expect(page.locator('p')).toHaveText('active: false');
		await expect(page.locator('[data-id="shallow"]')).toHaveText('null');

		await page.locator('[data-id="shallow-b"]').click();
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state/b`);
		await expect(page.locator('h1')).toHaveText('a');
		await expect(page.locator('p')).toHaveText('active: true');

		// After reload + pushState + back, we should reactivate shallow routing
		await page.goBack();
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state/a`);
		await expect(page.locator('h1')).toHaveText('parent');
		await expect(page.locator('p')).toHaveText('active: true');
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/push-state/a /shallow-routing/push-state/a {}'
		);
	});

	test('Exposes the shallow target and runs navigation lifecycle hooks', async ({
		baseURL,
		page
	}) => {
		await page.goto('/shallow-routing/push-state');
		await page.locator('[data-id="params"]').click();

		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state/hello`);
		await expect(page.locator('h1')).toHaveText('parent');
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/push-state/hello /shallow-routing/push-state/[param] {"param":"hello"}'
		);
		await expect(page.locator('[data-id="resolved"]')).toHaveText('active: true');
		await expect.poll(() => page.evaluate(() => window.shallow_navigation_log.length)).toBe(4);

		expect(await page.evaluate(() => window.shallow_navigation_log)).toEqual([
			{
				hook: 'before',
				params: { param: 'hello' },
				path: '/shallow-routing/push-state/hello',
				route: '/shallow-routing/push-state/[param]',
				shallow: true,
				type: 'goto'
			},
			{ hook: 'on', shallow: true, type: 'goto' },
			{ hook: 'after', shallow: true, state: 'active: true', type: 'goto' },
			{ hook: 'complete' }
		]);
	});

	test('Can cancel a shallow navigation', async ({ baseURL, page }) => {
		await page.goto('/shallow-routing/push-state');
		await page.locator('[data-id="cancel"]').click();

		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state`);
		await expect(page.locator('p')).toHaveText('active: false');
		await expect(page.locator('[data-id="shallow"]')).toHaveText('null');
		await expect.poll(() => page.evaluate(() => window.shallow_navigation_log.length)).toBe(1);
		expect(await page.evaluate(() => window.shallow_navigation_log)).toEqual([
			{
				hook: 'before',
				params: {},
				path: '/shallow-routing/push-state',
				route: '/shallow-routing/push-state',
				shallow: true,
				type: 'goto'
			}
		]);
	});

	test('Adds state and does not restore it by default', async ({ baseURL, page }) => {
		await page.goto('/shallow-routing/push-state');
		await page.locator('[data-id="state-only"]').click();

		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state`);
		await expect(page.locator('p')).toHaveText('active: true');
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/push-state /shallow-routing/push-state {}'
		);

		await page.reload();
		await expect(page.locator('p')).toHaveText('active: false');
		await expect(page.locator('[data-id="shallow"]')).toHaveText('null');
	});

	test('Restores state-only updates when persistState is true', async ({ page }) => {
		await page.goto('/shallow-routing/push-state');
		await page.locator('[data-id="state-only-persist"]').click();
		await expect(page.locator('p')).toHaveText('active: true');

		await page.reload();
		await expect(page.locator('p')).toHaveText('active: true');
	});

	test('Restores shallow state when persistState is true', async ({ page }) => {
		await page.goto('/shallow-routing/push-state');
		await page.locator('[data-id="shallow-persist"]').click();
		await expect(page.locator('p')).toHaveText('active: true');

		await page.reload();
		await expect(page.locator('h1')).toHaveText('a');
		await expect(page.locator('p')).toHaveText('active: true');
	});

	test('Does not restore regular goto state by default', async ({ page }) => {
		await page.goto('/shallow-routing/push-state');
		await page.locator('[data-id="goto-state"]').click();
		await expect(page.locator('p')).toHaveText('active: true');

		await page.reload();
		await expect(page.locator('p')).toHaveText('active: false');
	});

	test('Restores regular goto state when persistState is true', async ({ page }) => {
		await page.goto('/shallow-routing/push-state');
		await page.locator('[data-id="goto-persist"]').click();
		await expect(page.locator('p')).toHaveText('active: true');

		await page.reload();
		await expect(page.locator('p')).toHaveText('active: true');
	});

	test('Keeps the current shallow routing context when adding state', async ({ page }) => {
		await page.goto('/shallow-routing/push-state');
		await page.locator('[data-id="two"]').click();
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/push-state/a /shallow-routing/push-state/a {}'
		);

		await page.evaluate(() => (window.shallow_navigation_log = []));
		await page.locator('[data-id="one"]').click();
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/push-state/a /shallow-routing/push-state/a {}'
		);
		await expect
			.poll(() => page.evaluate(() => window.shallow_navigation_log.length))
			.toBeGreaterThan(0);

		await page.goBack();
		await page.goForward();
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/push-state/a /shallow-routing/push-state/a {}'
		);
	});

	test('Ends the current shallow routing context with a regular goto', async ({ page }) => {
		await page.goto('/shallow-routing/push-state');
		await page.locator('[data-id="two"]').click();
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/push-state/a /shallow-routing/push-state/a {}'
		);

		await page.evaluate(() => (window.shallow_navigation_log = []));
		await page.locator('[data-id="end-shallow"]').click();
		await expect(page.locator('[data-id="shallow"]')).toHaveText('null');
		expect(await page.evaluate(() => window.shallow_navigation_log)).toEqual([]);
		expect(new URL(page.url()).pathname).toBe('/shallow-routing/push-state');

		await page.goBack();
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/push-state/a /shallow-routing/push-state/a {}'
		);
		await expect.poll(() => page.evaluate(() => window.shallow_navigation_log.length)).toBe(4);
		expect(await page.evaluate(() => window.shallow_navigation_log)).toEqual([
			{
				hook: 'before',
				params: {},
				path: '/shallow-routing/push-state/a',
				route: '/shallow-routing/push-state/a',
				shallow: true,
				type: 'popstate'
			},
			{ hook: 'on', shallow: true, type: 'popstate' },
			{ hook: 'after', shallow: true, state: 'active: true', type: 'popstate' },
			{ hook: 'complete' }
		]);
		await page.goForward();
		await expect(page.locator('[data-id="shallow"]')).toHaveText('null');
	});

	test('Invalidates the rendered route after a shallow navigation', async ({ baseURL, page }) => {
		await page.goto('/shallow-routing/push-state');
		await expect(page.locator('p')).toHaveText('active: false');

		const now = /** @type {string} */ (await page.locator('[data-id="now"]').textContent());

		await page.locator('[data-id="two"]').click();
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state/a`);

		await page.locator('[data-id="refresh"]').click();
		await expect(page.locator('h1')).toHaveText('parent');
		await expect(page.locator('[data-id="now"]')).not.toHaveText(now);
	});

	test('Does not navigate when going back to shallow route', async ({ baseURL, page }) => {
		await page.goto('/shallow-routing/push-state');
		await page.locator('[data-id="two"]').click();
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state/a`);
		await page.goBack();
		await page.goForward();

		await expect(page).toHaveURL(`${baseURL}/shallow-routing/push-state/a`);
		await expect(page.locator('h1')).toHaveText('parent');
		await expect(page.locator('p')).toHaveText('active: true');
	});

	test('Preserves shallow navigation options across history entries', async ({ page }) => {
		await page.goto('/shallow-routing/push-state');
		const input = page.locator('[data-id="options-focus"]');
		const defaults = page.locator('[data-id="options-default"]');
		const disabled = page.locator('[data-id="options-false"]');

		await input.focus();
		await page.evaluate(() => window.scrollTo(0, 500));
		await defaults.click();

		await expect(page).toHaveURL(/\?options=default$/);
		await expect
			.poll(() =>
				page.evaluate(() => ({
					focus: document.activeElement?.getAttribute('data-id'),
					y: scrollY
				}))
			)
			.toEqual({ focus: 'options-default', y: 500 });

		await disabled.click();

		await expect(page).toHaveURL(/\?options=false$/);
		await expect
			.poll(() => page.evaluate(() => ({ focus: document.activeElement?.tagName, y: scrollY })))
			.toEqual({ focus: 'BODY', y: 0 });

		await input.focus();
		await page.evaluate(() => window.scrollTo(0, 700));
		await page.goBack();
		await expect(page).toHaveURL(/\?options=default$/);
		await expect
			.poll(() => page.evaluate(() => ({ focus: document.activeElement?.tagName, y: scrollY })))
			.toEqual({ focus: 'BODY', y: 500 });

		await input.focus();
		await page.evaluate(() => window.scrollTo(0, 300));

		await page.goForward();
		await expect(page).toHaveURL(/\?options=false$/);
		await expect
			.poll(() => page.evaluate(() => ({ focus: document.activeElement?.tagName, y: scrollY })))
			.toEqual({ focus: 'BODY', y: 700 });
	});

	test('Preserves scroll and focus across popstate unless an intervening navigation resets them', async ({
		app,
		page
	}) => {
		for (const shallow of [true, false]) {
			await test.step(shallow ? 'shallow' : 'non-shallow', async () => {
				const prefix = shallow ? 'shallow' : 'regular';
				const input = page.locator('[data-id="options-focus"]');
				const state = () =>
					page.evaluate(() => ({
						focus:
							document.activeElement?.getAttribute('data-id') ?? document.activeElement?.tagName,
						y: scrollY
					}));

				await page.goto('/shallow-routing/push-state');
				await input.focus();
				await page.evaluate(() => scrollTo(0, 500));

				await app.goto(`?${prefix}=a`, { shallow, reset: false });
				await expect.poll(state).toEqual({ focus: 'options-focus', y: 500 });

				await page.evaluate(() => scrollTo(0, 700));
				await page.goBack();
				await expect(page).not.toHaveURL(new RegExp(`${prefix}=a`));
				await expect.poll(state).toEqual({ focus: 'options-focus', y: 700 });

				await page.evaluate(() => scrollTo(0, 300));
				await page.goForward();
				await expect(page).toHaveURL(new RegExp(`${prefix}=a`));
				await expect.poll(state).toEqual({ focus: 'options-focus', y: 300 });

				await page.reload();
				await input.focus();
				await page.evaluate(() => scrollTo(0, 350));
				await page.goBack();
				await expect(page).not.toHaveURL(new RegExp(`${prefix}=a`));
				await expect.poll(state).toEqual({ focus: 'options-focus', y: 350 });

				await page.evaluate(() => scrollTo(0, 400));
				await page.goForward();
				await expect(page).toHaveURL(new RegExp(`${prefix}=a`));
				await expect.poll(state).toEqual({ focus: 'options-focus', y: 400 });

				await app.goto(`?${prefix}=b`, { shallow, reset: true });
				await input.focus();
				await page.evaluate(() => scrollTo(0, 700));
				await app.goto(`?${prefix}=c`, { shallow, reset: false });
				await expect.poll(state).toEqual({ focus: 'options-focus', y: 700 });

				await page.evaluate(() => scrollTo(0, 900));
				await page.evaluate(() => history.go(-2));
				await expect(page).toHaveURL(new RegExp(`${prefix}=a`));
				await expect.poll(state).toEqual({ focus: 'BODY', y: 400 });

				await input.focus();
				await page.evaluate(() => scrollTo(0, 400));
				await page.evaluate(() => history.go(2));
				await expect(page).toHaveURL(new RegExp(`${prefix}=c`));
				await expect.poll(state).toEqual({ focus: 'BODY', y: 900 });
			});
		}
	});

	test('Replaces state on the current URL', async ({ baseURL, page, clicknav }) => {
		await page.goto('/shallow-routing/replace-state/b');
		await clicknav('[href="/shallow-routing/replace-state"]');

		await page.locator('[data-id="one"]').click();
		await expect(page.locator('p')).toHaveText('active: true');
		await expect(page.locator('[data-id="shallow"]')).toHaveText('/shallow-routing/replace-state');
		await expect.poll(() => page.evaluate(() => window.shallow_navigation_log.length)).toBe(3);
		expect(await page.evaluate(() => window.shallow_navigation_log)).toEqual([
			{
				hook: 'before',
				shallow: true,
				type: 'goto'
			},
			{
				hook: 'on',
				shallow: true,
				type: 'goto'
			},
			{
				hook: 'after',
				shallow: true,
				type: 'goto'
			}
		]);

		await page.goBack();
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/replace-state/b`);
		await expect(page.locator('h1')).toHaveText('b');

		await page.goForward();
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/replace-state`);
		await expect(page.locator('h1')).toHaveText('parent');
		await expect(page.locator('p')).toHaveText('active: true');
	});

	test('Shallow navigates and replaces the current history entry', async ({
		baseURL,
		page,
		clicknav
	}) => {
		await page.goto('/shallow-routing/replace-state/b');
		await clicknav('[href="/shallow-routing/replace-state"]');

		await page.locator('[data-id="two"]').click();
		await expect(page.locator('p')).toHaveText('active: true');
		await expect.poll(() => page.evaluate(() => window.shallow_navigation_log.length)).toBe(3);
		expect(await page.evaluate(() => window.shallow_navigation_log)).toEqual([
			{ hook: 'before', shallow: true, type: 'goto' },
			{ hook: 'on', shallow: true, type: 'goto' },
			{ hook: 'after', shallow: true, type: 'goto' }
		]);

		await page.evaluate(() => (window.shallow_navigation_log = []));
		await page.locator('[data-id="one"]').click();
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/replace-state/a'
		);
		await expect
			.poll(() => page.evaluate(() => window.shallow_navigation_log.length))
			.toBeGreaterThan(0);

		await page.goBack();
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/replace-state/b`);
		await expect(page.locator('h1')).toHaveText('b');

		await page.goForward();
		await expect(page).toHaveURL(`${baseURL}/shallow-routing/replace-state/a`);
		await expect(page.locator('h1')).toHaveText('parent');
		await expect(page.locator('p')).toHaveText('active: true');
	});

	test('Restores replaced state on reload', async ({ baseURL, page }) => {
		await page.goto('/shallow-routing/replace-state');
		await page.locator('[data-id="state-only"]').click();

		await expect(page).toHaveURL(`${baseURL}/shallow-routing/replace-state`);
		await expect(page.locator('p')).toHaveText('active: true');
		await expect(page.locator('[data-id="shallow"]')).toHaveText('/shallow-routing/replace-state');

		await page.reload();
		await expect(page.locator('p')).toHaveText('active: true');
	});

	test('Ends a replaced shallow routing context with a regular goto', async ({ page }) => {
		await page.goto('/shallow-routing/replace-state');
		await page.locator('[data-id="two"]').click();
		await expect(page.locator('[data-id="shallow"]')).toHaveText(
			'/shallow-routing/replace-state/a'
		);

		await page.evaluate(() => (window.shallow_navigation_log = []));
		await page.locator('[data-id="end-shallow"]').click();
		await expect(page.locator('[data-id="shallow"]')).toHaveText('null');
		expect(await page.evaluate(() => window.shallow_navigation_log)).toEqual([]);
		expect(new URL(page.url()).pathname).toBe('/shallow-routing/replace-state');
	});

	test('pushState remains functional and does not loop infinitely in $effect', async ({ page }) => {
		/** @type {string[]} */
		const warnings = [];
		page.on('console', (message) => {
			if (message.type() === 'warning') warnings.push(message.text());
		});

		await page.goto('/shallow-routing/push-state/effect');
		await expect(page.locator('p')).toHaveText('count: 0');
		await page.locator('button').click();
		await expect(page.locator('p')).toHaveText('count: 1');
		// warned once, and only in development
		const deprecations = warnings.filter((warning) => warning.includes('push_state_deprecated'));
		expect(deprecations).toHaveLength(process.env.DEV ? 1 : 0);
		if (process.env.DEV) {
			expect(deprecations[0]).toContainKitDiagnostic('push_state_deprecated');
		}
	});

	test('replaceState remains functional and does not loop infinitely in $effect', async ({
		page
	}) => {
		/** @type {string[]} */
		const warnings = [];
		page.on('console', (message) => {
			if (message.type() === 'warning') warnings.push(message.text());
		});

		await page.goto('/shallow-routing/replace-state/effect');
		await expect(page.locator('p')).toHaveText('count: 0');
		await page.locator('button').click();
		await expect(page.locator('p')).toHaveText('count: 1');
		// warned once, and only in development
		const deprecations = warnings.filter((warning) => warning.includes('replace_state_deprecated'));
		expect(deprecations).toHaveLength(process.env.DEV ? 1 : 0);
		if (process.env.DEV) {
			expect(deprecations[0]).toContainKitDiagnostic('replace_state_deprecated');
		}
	});

	test('refreshAll reruns load functions without resetting page.state', async ({ page }) => {
		await page.goto('/shallow-routing/refresh');
		await expect(page.locator('p')).toHaveText('active: false');

		const now = /** @type {string} */ (await page.locator('span').textContent());

		await page.locator('[data-id="activate"]').click();
		await expect(page.locator('p')).toHaveText('active: true');

		await page.locator('[data-id="refreshAll"]').click();
		await page.evaluate(() => window.promise);
		await expect(page.locator('p')).toHaveText('active: true');
		await expect(page.locator('span')).not.toHaveText(now);
	});

	for (const refresh of ['refreshAll', 'invalidateKeepState']) {
		for (const method of ['pushState', 'replaceState']) {
			test(`${refresh} preserves ${method} updates made while loading`, async ({ page }) => {
				await page.goto('/shallow-routing/refresh');
				await page.locator('[data-id="activate"]').click();
				await expect(page.locator('p')).toHaveText('active: true');

				const now = /** @type {string} */ (await page.locator('span').textContent());

				await page.route('**/shallow-routing/refresh/__data.json*', async (route) => {
					const response = await route.fetch();
					// Change state while the refresh is waiting for the load result.
					await page.locator(`[data-id="${method}"]`).click();
					await expect(page.locator('p')).toHaveText('active: false');
					await route.fulfill({ response });
				});

				await page.locator(`[data-id="${refresh}"]`).click();
				await page.evaluate(() => window.promise);
				await expect(page.locator('span')).not.toHaveText(now);
				await expect(page.locator('p')).toHaveText('active: false');
				await expect(page.locator('output')).toHaveText(page.url());
			});
		}
	}

	test('invalidate resets page.state', async ({ page }) => {
		await page.goto('/shallow-routing/refresh');
		await expect(page.locator('p')).toHaveText('active: false');

		const now = /** @type {string} */ (await page.locator('span').textContent());

		await page.locator('[data-id="activate"]').click();
		await expect(page.locator('p')).toHaveText('active: true');

		await page.locator('[data-id="invalidate"]').click();
		await page.evaluate(() => window.promise);
		await expect(page.locator('p')).toHaveText('active: false');
		await expect(page.locator('span')).not.toHaveText(now);
	});

	test('invalidateAll resets page.state', async ({ page }) => {
		await page.goto('/shallow-routing/refresh');
		await expect(page.locator('p')).toHaveText('active: false');

		const now = /** @type {string} */ (await page.locator('span').textContent());

		await page.locator('[data-id="activate"]').click();
		await expect(page.locator('p')).toHaveText('active: true');

		await page.locator('[data-id="invalidateAll"]').click();
		await page.evaluate(() => window.promise);
		await expect(page.locator('p')).toHaveText('active: false');
		await expect(page.locator('span')).not.toHaveText(now);
	});
});

test.describe('reroute', () => {
	test('Apply reroute during client side navigation', async ({ page, clicknav }) => {
		await page.goto('/reroute/basic');
		await clicknav('a[href="/reroute/basic/a"]', { waitForURL: '/reroute/basic/a' });
		expect(await page.textContent('h1')).toContain(
			'Successfully rewritten, URL should still show a: /reroute/basic/a'
		);
	});

	test('Apply async reroute during client side navigation', async ({ page }) => {
		page
			.context()
			.addCookies([{ name: 'reroute-cookie', value: 'yes', path: '/', domain: 'localhost' }]);
		await page.goto('/reroute/async');
		await page.click("a[href='/reroute/async/a']");
		expect(await page.textContent('h1')).toContain(
			'Successfully rewritten, URL should still show a: /reroute/async/a'
		);
	});

	test('Apply async prerendered reroute during client side navigation', async ({ page }) => {
		await page.goto('/reroute/async');
		await page.click("a[href='/reroute/async/c']");
		expect(await page.textContent('h1')).toContain(
			'Successfully rewritten, URL should still show a: /reroute/async/c'
		);
	});

	test('Apply reroute to prerendered page during client side navigation', async ({ page }) => {
		await page.goto('/reroute/prerendered');
		await page.click("a[href='/reroute/prerendered/to-destination']");
		expect(await page.textContent('h1')).toContain('reroute that points to prerendered page works');
	});

	test('Apply reroute after client-only redirects', async ({ page }) => {
		await page.goto('/reroute/client-only-redirect');
		expect(await page.textContent('h1')).toContain('Successfully rewritten');
	});

	test('Apply reroute to preload data', async ({ page }) => {
		if (variant === 'async') return; // TODO investigate
		await page.goto('/reroute/preload-data');
		await page.click('button');
		await page.waitForSelector('pre');
		expect(await page.textContent('pre')).toContain('"success": true');
	});

	test('reroute does not get applied to external URLs', async ({ page }) => {
		await page.goto('/reroute/external');
		const current_url = new URL(page.url());

		// click the link with the text External URL
		await page.click("a[data-test='external-url']");

		// The URL should not have the same origin as the current URL
		await expect(page).not.toHaveURL((url) => url.origin === current_url.origin);
	});

	test('Falls back to native navigation if reroute throws on the client', async ({ page }) => {
		await page.goto('/reroute/error-handling');

		//click the link with the text External URL
		await page.click('a#client-error');

		expect(await page.textContent('h1')).toContain('Full Navigation');
	});

	test('reroute works with invalidate', async ({ page }) => {
		await page.goto('/reroute/invalidate/a');
		await page.click('button');
		await expect(page.locator('p')).toHaveText('data request: true');
	});
});

test.describe('init', () => {
	test('init client hook is called once when the application start on the client', async ({
		page
	}) => {
		/**
		 * @type string[]
		 */
		const logs = [];
		page.addListener('console', (message) => {
			if (message.type() === 'log') {
				logs.push(message.text());
			}
		});
		const log_event = page.waitForEvent('console');
		await page.goto('/init-hooks');
		await log_event;
		expect(logs).toStrictEqual(['init hooks.client.js']);
		await page.getByRole('link').first().click();
		await page.waitForLoadState('load');
		expect(logs).toStrictEqual(['init hooks.client.js']);
	});
});

test.describe('INP', () => {
	test('does not block next paint', async ({ page }) => {
		// Thanks to https://publishing-project.rivendellweb.net/measuring-performance-tasks-with-playwright/#interaction-to-next-paint-inp
		/** @param {string} selector */
		async function measureInteractionToPaint(selector) {
			return page.evaluate(async (selector) => {
				return new Promise((resolve) => {
					const startTime = performance.now();
					const element = document.querySelector(selector);
					if (element instanceof HTMLAnchorElement) {
						element.click();
					}
					requestAnimationFrame(() => {
						const endTime = performance.now();
						resolve(endTime - startTime);
					});
				});
			}, selector);
		}

		const client = await page.context().newCDPSession(page);

		let time = Infinity;

		// a single sample is noisy on a loaded runner, so take the best of three
		for (let attempt = 0; attempt < 3 && time >= 400; attempt++) {
			await page.goto('/routing');
			await client.send('Emulation.setCPUThrottlingRate', { rate: 100 });
			time = Math.min(time, await measureInteractionToPaint('a[href="/routing/next-paint"]'));
			await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
		}

		// we may need to tweak this number, and the `rate` above,
		// depending on if this proves flaky
		expect(time).toBeLessThan(400);
	});
});

test.describe('binding_property_non_reactive warn', () => {
	test('warning is not thrown from the root of svelte', async ({ page }) => {
		let is_warning_thrown = false;
		page.on('console', (m) => {
			if (
				m.type() === 'warning' &&
				m.text().includes('binding_property_non_reactive `bind:this={components[0]}`')
			) {
				is_warning_thrown = true;
			}
		});
		await page.goto('/');
		expect(is_warning_thrown).toBeFalsy();
	});
});

test.describe('routing', () => {
	test('ignores form controls that shadow DOM properties of their form', async ({ page }) => {
		/** @type {Error[]} */
		const errors = [];
		page.on('pageerror', (error) => errors.push(error));

		await page.goto('/routing/clobbered-node-name');
		await page.locator('#nodeName').hover();
		await page.locator('#nodeName').dispatchEvent('touchstart');
		await page.waitForTimeout(100);

		expect(errors).toEqual([]);
	});

	test('navigating while navigation is in progress sets the correct URL', async ({ page }) => {
		await page.goto('/routing/long-navigation');
		await page.click('a[href="/routing"]');
		await page.click('a[href="/routing"]');
		await expect(page.locator('h1')).toHaveText('Great success!');
		await expect(page).toHaveURL((url) => url.pathname === '/routing');
	});

	test('does not load code from another origin for a pathname starting with //', async ({
		page,
		app
	}) => {
		/** @type {string[]} */
		const requests = [];
		await page.route('**://attacker.example/**', (route) => {
			requests.push(route.request().url());
			return route.fulfill({
				contentType: 'text/javascript',
				headers: { 'access-control-allow-origin': '*' },
				body: 'window.pwned = true; export const route = undefined; export const params = {};'
			});
		});

		await page.goto('/routing/a');
		await app.goto('/routing/..//attacker.example/x').catch(() => {});

		expect(requests).toEqual([]);
		expect(await page.evaluate(() => /** @type {any} */ (window).pwned)).toBeUndefined();
	});
});
