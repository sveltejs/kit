import process from 'node:process';
import { test } from '../../../../utils.js';
import { expect } from '../../../../playwright-matchers.js';

/** @typedef {import('@playwright/test').Response} Response */

test.skip(() => process.env.KIT_E2E_BROWSER === 'webkit');

test.describe.configure({ mode: 'parallel' });

test.describe('adapter', () => {
	test('populates event.platform for dynamic SSR', async ({ page }) => {
		await page.goto('/adapter/dynamic');
		const json = JSON.parse((await page.textContent('pre')) ?? '');

		expect(json).toEqual({
			config: {
				message: 'hello from dynamic page'
			},
			prerender: false
		});
	});

	test('populates event.platform for prerendered page', async ({ page }) => {
		await page.goto('/adapter/prerendered');
		const json = JSON.parse((await page.textContent('pre')) ?? '');

		expect(json).toEqual({
			config: {
				message: 'hello from prerendered page'
			},
			prerender: true
		});
	});
});

test.describe('Imports', () => {
	// https://github.com/sveltejs/kit/issues/461
	test('handles static asset imports', async ({ baseURL, page }) => {
		await page.goto('/asset-import');

		const sources = await page.evaluate(() =>
			Array.from(document.querySelectorAll('img'), (img) => img.src)
		);

		if (process.env.DEV) {
			expect(sources).toEqual([
				`${baseURL}/src/routes/asset-import/small.png`,
				`${baseURL}/src/routes/asset-import/large.jpg`
			]);
		} else {
			expect(sources[0].startsWith('data:image/png;base64,')).toBeTruthy();
			expect(sources[1]).toMatch(/\/_app\/immutable\/assets\/large\.[\w-]+\.jpg/);
		}
	});
});

test.describe('Encoded paths', () => {
	test('visits a route with non-ASCII character', async ({ page, clicknav }) => {
		await page.goto('/encoded');
		await clicknav('[href="/encoded/苗条"]');
		expect(await page.innerHTML('h1')).toBe('static');
		expect(decodeURI(await page.innerHTML('h2'))).toBe('/encoded/苗条');
		expect(decodeURI(await page.innerHTML('h3'))).toBe('/encoded/苗条');
	});

	test('visits a route with a doubly encoded space', async ({ page, clicknav }) => {
		await page.goto('/encoded');
		await clicknav('[href="/encoded/test%2520me"]');
		expect(await page.innerHTML('h1')).toBe('dynamic');
		expect(await page.innerHTML('h2')).toBe('/encoded/test%2520me: test%20me');
		expect(await page.innerHTML('h3')).toBe('/encoded/test%2520me: test%20me');
	});

	test('visits a route with a doubly encoded slash', async ({ page, clicknav }) => {
		await page.goto('/encoded');
		await clicknav('[href="/encoded/test%252fme"]');
		expect(await page.innerHTML('h1')).toBe('dynamic');
		expect(await page.innerHTML('h2')).toBe('/encoded/test%252fme: test%2fme');
		expect(await page.innerHTML('h3')).toBe('/encoded/test%252fme: test%2fme');
	});

	test('visits a route with an encoded slash', async ({ page, clicknav }) => {
		await page.goto('/encoded');
		await clicknav('[href="/encoded/AC%2fDC"]');
		expect(await page.innerHTML('h1')).toBe('dynamic');
		expect(await page.innerHTML('h2')).toBe('/encoded/AC%2fDC: AC/DC');
		expect(await page.innerHTML('h3')).toBe('/encoded/AC%2fDC: AC/DC');
	});

	test('visits a route with an encoded bracket', async ({ page, clicknav }) => {
		await page.goto('/encoded');
		await clicknav('[href="/encoded/%5b"]');
		expect(await page.innerHTML('h1')).toBe('dynamic');
		expect(await page.innerHTML('h2')).toBe('/encoded/%5b: [');
		expect(await page.innerHTML('h3')).toBe('/encoded/%5b: [');
	});

	test('visits a dynamic route with non-ASCII character', async ({ page, clicknav }) => {
		await page.goto('/encoded');
		await clicknav('[href="/encoded/土豆"]');
		expect(await page.innerHTML('h1')).toBe('dynamic');
		expect(decodeURI(await page.innerHTML('h2'))).toBe('/encoded/土豆: 土豆');
		expect(decodeURI(await page.innerHTML('h3'))).toBe('/encoded/土豆: 土豆');
	});

	test('redirects correctly with non-ASCII location', async ({ page, clicknav }) => {
		await page.goto('/encoded');

		await clicknav('[href="/encoded/反应"]');

		expect(await page.innerHTML('h1')).toBe('static');
		expect(decodeURI(await page.innerHTML('h2'))).toBe('/encoded/苗条');
		expect(decodeURI(await page.innerHTML('h3'))).toBe('/encoded/苗条');
	});

	test('redirects do not re-encode the redirect string', async ({ page, clicknav }) => {
		await page.goto('/encoded');

		await clicknav('[href="/encoded/redirect"]');

		// check innerText instead of innerHTML because innerHTML would return the '&amp;' character reference instead of '&' character.
		expect(await page.innerText('pre')).toBe('/苗条?foo=bar&fizz=buzz');
	});

	test('redirects do not re-encode the redirect string during ssr', async ({ page }) => {
		await page.goto('/encoded/redirect');

		// check innerText instead of innerHTML because innerHTML would return the '&amp;' character reference instead of '&' character.
		expect(await page.innerText('pre')).toBe('/苗条?foo=bar&fizz=buzz');
	});

	test('serializes JSON correctly', async ({ request }) => {
		const response = await request.get('/encoded/endpoint');
		expect(await response.json()).toEqual({
			fruit: '🍎🍇🍌'
		});
	});

	test('allows non-ASCII character in parameterized route segment', async ({ page, clicknav }) => {
		await page.goto('/encoded');
		await clicknav('[href="/encoded/@svelte"]');
		expect(await page.textContent('h1')).toBe('@svelte');
	});

	test('allows characters to be represented as escape sequences', async ({ page, clicknav }) => {
		await page.goto('/encoded/escape-sequences');

		await clicknav('[href="/encoded/escape-sequences/:-)"]');
		expect(await page.textContent('h1')).toBe(':-)');

		await clicknav('[href="/encoded/escape-sequences/%23"]');
		expect(await page.textContent('h1')).toBe('#');

		await clicknav('[href="/encoded/escape-sequences/%2F"]');
		expect(await page.textContent('h1')).toBe('/');

		await clicknav('[href="/encoded/escape-sequences/%3f"]');
		expect(await page.textContent('h1')).toBe('?');

		await clicknav('[href="/encoded/escape-sequences/%25"]');
		expect(await page.textContent('h1')).toBe('%');

		await clicknav('[href="/encoded/escape-sequences/<"]');
		expect(await page.textContent('h1')).toBe('<');

		await clicknav('[href="/encoded/escape-sequences/1<2"]');
		expect(await page.textContent('h1')).toBe('1<2');

		await clicknav('[href="/encoded/escape-sequences/苗"]');
		expect(await page.textContent('h1')).toBe('苗');

		await clicknav('[href="/encoded/escape-sequences/🤪"]');
		expect(await page.textContent('h1')).toBe('🤪');
	});
});

test.describe('$app/env', () => {
	test('includes environment variables', async ({ page, clicknav }) => {
		await page.goto('/env/includes');

		expect(await page.textContent('#static-private')).toBe(
			'PRIVATE_STATIC: accessible to server-side code/replaced at build time'
		);
		expect(await page.textContent('#dynamic-private')).toBe(
			'PRIVATE_DYNAMIC: accessible to server-side code/evaluated at run time'
		);

		expect(await page.textContent('#static-public')).toBe(
			'PUBLIC_STATIC: accessible anywhere/replaced at build time'
		);
		expect(await page.textContent('#dynamic-public')).toBe(
			'PUBLIC_DYNAMIC: accessible anywhere/evaluated at run time'
		);

		await page.goto('/env');
		await clicknav('[href="/env/includes"]');

		expect(await page.textContent('#static-private')).toBe(
			'PRIVATE_STATIC: accessible to server-side code/replaced at build time'
		);
		expect(await page.textContent('#dynamic-private')).toBe(
			'PRIVATE_DYNAMIC: accessible to server-side code/evaluated at run time'
		);

		expect(await page.textContent('#static-public')).toBe(
			'PUBLIC_STATIC: accessible anywhere/replaced at build time'
		);
		expect(await page.textContent('#dynamic-public')).toBe(
			'PUBLIC_DYNAMIC: accessible anywhere/evaluated at run time'
		);
	});

	test('legacy $env/* imports still work', async ({ page }) => {
		await page.goto('/env/legacy');

		await expect(page.locator('#static-private')).toHaveText(
			'PRIVATE_STATIC: accessible to server-side code/replaced at build time'
		);
		await expect(page.locator('#dynamic-private')).toHaveText(
			'PRIVATE_DYNAMIC: accessible to server-side code/evaluated at run time'
		);

		await expect(page.locator('#static-public')).toHaveText(
			'PUBLIC_STATIC: accessible anywhere/replaced at build time'
		);
		await expect(page.locator('#dynamic-public')).toHaveText(
			'PUBLIC_DYNAMIC: accessible anywhere/evaluated at run time'
		);
	});
});

test.describe('Load', () => {
	test('fetch in root index.svelte works', async ({ page }) => {
		await page.goto('/');
		expect(await page.textContent('h1')).toBe('the answer is 42');
	});

	test('loads', async ({ page }) => {
		await page.goto('/load');
		expect(await page.textContent('h1')).toBe('bar == bar?');
	});

	test('GET fetches are serialized', async ({ page, javaScriptEnabled }) => {
		/** @type {string[]} */
		const requests = [];
		page.on('request', (r) => requests.push(r.url()));

		await page.goto('/load/serialization');

		if (!javaScriptEnabled) {
			// by the time JS has run, hydration will have nuked these scripts
			const script_contents = await page.innerHTML(
				'script[data-sveltekit-fetched][data-url="/load/serialization/fetched-from-shared.json"]'
			);

			const payload = '{"status":200,"statusText":"","headers":{},"body":"{\\"b\\":2}"}';

			expect(script_contents).toBe(payload);
		}

		expect(requests.some((r) => r.endsWith('/load/serialization/fetched-from-shared.json'))).toBe(
			false
		);
	});

	test('Server data serialization removes empty nodes', async ({ page }) => {
		await page.goto('/load/serialization-empty-node');
		expect(await page.textContent('h1')).toBe('42');
	});

	test('POST fetches are serialized', async ({ page, javaScriptEnabled }) => {
		/** @type {string[]} */
		const requests = [];
		page.on('request', (r) => requests.push(r.url()));

		await page.goto('/load/serialization-post');

		expect(await page.textContent('h1')).toBe('a: X');
		expect(await page.textContent('h2')).toBe('b: Y');

		if (!javaScriptEnabled) {
			const payload_a = '{"status":200,"statusText":"","headers":{},"body":"X"}';
			const payload_b = '{"status":200,"statusText":"","headers":{},"body":"Y"}';
			// by the time JS has run, hydration will have nuked these scripts
			const script_contents_a = await page.innerHTML(
				'script[data-sveltekit-fetched][data-url="/load/serialization-post.json"][data-hash="1vn6nlx"]'
			);
			const script_contents_b = await page.innerHTML(
				'script[data-sveltekit-fetched][data-url="/load/serialization-post.json"][data-hash="1vn6nlw"]'
			);

			expect(script_contents_a).toBe(payload_a);
			expect(script_contents_b).toBe(payload_b);
		}

		expect(requests.some((r) => r.endsWith('/load/serialization.json'))).toBe(false);
	});

	test('POST fetches with Request init are serialized', async ({ page, javaScriptEnabled }) => {
		await page.goto('/load/serialization-post-request');

		expect(await page.textContent('h1')).toBe('a: X');
		expect(await page.textContent('h2')).toBe('b: Y');

		if (!javaScriptEnabled) {
			const payload_a = '{"status":200,"statusText":"","headers":{},"body":"X"}';
			const payload_b = '{"status":200,"statusText":"","headers":{},"body":"Y"}';
			// by the time JS has run, hydration will have nuked these scripts
			const script_contents_a = await page.innerHTML(
				'script[data-sveltekit-fetched][data-url="/load/serialization-post.json"][data-hash="1vn6nlx"]'
			);
			const script_contents_b = await page.innerHTML(
				'script[data-sveltekit-fetched][data-url="/load/serialization-post.json"][data-hash="1vn6nlw"]'
			);

			expect(script_contents_a).toBe(payload_a);
			expect(script_contents_b).toBe(payload_b);
		}
	});

	test('POST fetches with non-string bodies are not serialized', async ({
		page,
		javaScriptEnabled
	}) => {
		await page.goto('/load/serialization-post-body-object');

		expect(await page.textContent('h1')).toBe('A=1');

		if (!javaScriptEnabled) {
			expect(await page.locator('script[data-sveltekit-fetched]').count()).toBe(0);
		}
	});

	test('POST fetches with non-string bodies do not reuse responses serialized for other requests', async ({
		page,
		javaScriptEnabled
	}) => {
		await page.goto('/load/serialization-post-body-collision');

		expect(await page.textContent('h1')).toBe('POST:a=1');
		expect(await page.textContent('p')).toBe('GET');

		if (!javaScriptEnabled) {
			expect(await page.locator('script[data-sveltekit-fetched]').count()).toBe(1);
		}
	});

	test('fetches using an arraybuffer serialized with b64', async ({ page, javaScriptEnabled }) => {
		await page.goto('/load/fetch-arraybuffer-b64');

		expect(await page.textContent('.test-content')).toBe('[1,2,3,4]');

		if (!javaScriptEnabled) {
			const payload = '{"status":200,"statusText":"","headers":{},"body":"AQIDBA=="}';
			const post_payload =
				'{"status":200,"statusText":"","headers":{},"body":"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0+P0BBQkNERUZHSElKS0xNTk9QUVJTVFVWV1hZWltcXV5fYGFiY2RlZmdoaWprbG1ub3BxcnN0dXZ3eHl6e3x9fn+AgYKDhIWGh4iJiouMjY6PkJGSk5SVlpeYmZqbnJ2en6ChoqOkpaanqKmqq6ytrq+wsbKztLW2t7i5uru8vb6/wMHCw8TFxsfIycrLzM3Oz9DR0tPU1dbX2Nna29zd3t/g4eLj5OXm5+jp6uvs7e7v8PHy8/T19vf4+fr7/P3+/w=="}';

			const script_content = await page.innerHTML(
				'script[data-sveltekit-fetched][data-b64][data-url="/load/fetch-arraybuffer-b64/data"]'
			);
			const post_script_content = await page.innerHTML(
				'script[data-sveltekit-fetched][data-b64][data-url="/load/fetch-arraybuffer-b64/data"][data-hash="16h3sp1"]'
			);

			expect(script_content).toBe(payload);
			expect(post_script_content).toBe(post_payload);
		}
	});

	test('fetches using a body stream serialized with b64', async ({ page, javaScriptEnabled }) => {
		await page.goto('/load/fetch-body-stream-b64');

		expect(await page.textContent('.test-content')).toBe('[1,2,3,4]');

		if (!javaScriptEnabled) {
			const payload = '{"status":200,"statusText":"","headers":{},"body":"AQIDBA=="}';
			const post_payload =
				'{"status":200,"statusText":"","headers":{},"body":"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0+P0BBQkNERUZHSElKS0xNTk9QUVJTVFVWV1hZWltcXV5fYGFiY2RlZmdoaWprbG1ub3BxcnN0dXZ3eHl6e3x9fn+AgYKDhIWGh4iJiouMjY6PkJGSk5SVlpeYmZqbnJ2en6ChoqOkpaanqKmqq6ytrq+wsbKztLW2t7i5uru8vb6/wMHCw8TFxsfIycrLzM3Oz9DR0tPU1dbX2Nna29zd3t/g4eLj5OXm5+jp6uvs7e7v8PHy8/T19vf4+fr7/P3+/w=="}';

			const script_content = await page.innerHTML(
				'script[data-sveltekit-fetched][data-b64][data-url="/load/fetch-body-stream-b64/data"]'
			);
			const post_script_content = await page.innerHTML(
				'script[data-sveltekit-fetched][data-b64][data-url="/load/fetch-body-stream-b64/data"][data-hash="16h3sp1"]'
			);

			expect(script_content).toBe(payload);
			expect(post_script_content).toBe(post_payload);
		}
	});

	test('json string is returned', async ({ page }) => {
		await page.goto('/load/relay');
		expect(await page.textContent('h1')).toBe('42');
	});

	test('prefers static data over endpoint', async ({ page }) => {
		await page.goto('/load/foo');
		expect(await page.textContent('h1')).toBe('static file');
	});

	test('data is inherited', async ({ page, javaScriptEnabled, app }) => {
		for (const kind of ['shared', 'server']) {
			await page.goto(`/load/parent/${kind}/a/b/c`);
			expect(await page.textContent('h1')).toBe('message: original + new');
			expect(await page.textContent('pre')).toBe(
				JSON.stringify({
					foo: { bar: 'Custom layout' },
					message: 'original + new',
					x: 'a',
					y: 'b edited',
					z: 'c'
				})
			);

			if (javaScriptEnabled) {
				await app.goto(`/load/parent/${kind}/d/e/f`);

				expect(await page.textContent('h1')).toBe('message: original + new');
				expect(await page.textContent('pre')).toBe(
					JSON.stringify({
						foo: { bar: 'Custom layout' },
						message: 'original + new',
						x: 'd',
						y: 'e edited',
						z: 'f'
					})
				);
			}
		}
	});

	test('fetch accepts a Request object', async ({ page, clicknav }) => {
		await page.goto('/load');
		await clicknav('[href="/load/fetch-request"]');
		expect(await page.textContent('h1')).toBe('the answer is 42');
	});

	test('fetch resolves urls relatively to the target page', async ({ page, clicknav }) => {
		await page.goto('/load');
		await clicknav('[href="/load/fetch-relative"]');
		expect(await page.textContent('h1')).toBe('the answer is 42');
		expect(await page.textContent('h2')).toBe('the question was ?');
	});

	test('handles large responses', async ({ page }) => {
		await page.goto('/load');

		await page.goto('/load/large-response');
		expect(await page.textContent('h1')).toBe('text.length is 5000000');
	});

	test('handles external api', async ({ page, start_server }) => {
		/** @type {string[]} */
		const requested_urls = [];

		const { port } = await start_server(async (req, res) => {
			requested_urls.push(/** @type {string} */ (req.url));

			if (req.url === '/server-fetch-request-modified.json') {
				res.writeHead(200, {
					'Access-Control-Allow-Origin': '*',
					'content-type': 'application/json'
				});

				res.end(JSON.stringify({ answer: 42 }));
			} else {
				res.statusCode = 404;
				res.end('not found');
			}
		});

		await page.goto(`/load/server-fetch-request?port=${port}`);

		expect(requested_urls).toEqual(['/server-fetch-request-modified.json']);
		expect(await page.textContent('h1')).toBe('the answer is 42');
	});

	test('makes credentialed fetches to endpoints by default', async ({
		page,
		clicknav,
		javaScriptEnabled
	}) => {
		if (javaScriptEnabled) return;
		await page.goto('/load');
		await clicknav('[href="/load/fetch-credentialed"]');
		expect(await page.textContent('h1')).toBe('Hello SvelteKit!');
	});

	test('includes correct page request headers', async ({
		baseURL,
		page,
		clicknav,
		javaScriptEnabled
	}) => {
		await page.goto('/load');
		await clicknav('[href="/load/fetch-request-headers"]');

		const json = /** @type {string} */ (await page.textContent('pre'));
		const headers = JSON.parse(json);

		if (javaScriptEnabled) {
			expect(headers).toEqual({
				accept: '*/*',
				'accept-language': 'en-US',
				// the referer will be the previous page in the client-side
				// navigation case
				referer: `${baseURL}/load`,
				// these headers aren't particularly useful, but they allow us to verify
				// that page headers are being forwarded
				'sec-fetch-dest': 'empty',
				'sec-fetch-mode': 'cors',
				connection: 'keep-alive'
			});
		} else {
			expect(headers).toEqual({
				accept: '*/*',
				'accept-language': 'en-US'
			});
		}
	});

	test('exposes rawBody as a DataView to endpoints', async ({ page, clicknav }) => {
		await page.goto('/load/raw-body');
		await clicknav('[href="/load/raw-body/dataview"]');

		expect(await page.innerHTML('.parsed')).toBe('{"oddly":{"formatted":"json"}}');
		expect(await page.innerHTML('.raw')).toBe('{ "oddly" : { "formatted" : "json" } }');
	});

	test('exposes rawBody as a string to endpoints', async ({ page, clicknav }) => {
		await page.goto('/load/raw-body');
		await clicknav('[href="/load/raw-body/string"]');

		expect(await page.innerHTML('.parsed')).toBe('{"oddly":{"formatted":"json"}}');
		expect(await page.innerHTML('.raw')).toBe('{ "oddly" : { "formatted" : "json" } }');
	});

	test('exposes rawBody as a Uint8Array to endpoints', async ({ page, clicknav }) => {
		await page.goto('/load/raw-body');
		await clicknav('[href="/load/raw-body/uint8array"]');

		expect(await page.innerHTML('.parsed')).toBe('{"oddly":{"formatted":"json"}}');
		expect(await page.innerHTML('.raw')).toBe('{ "oddly" : { "formatted" : "json" } }');
	});

	test('server-side fetch respects set-cookie header', async ({ page, context }) => {
		await context.clearCookies();

		await page.goto('/load/set-cookie-fetch');
		expect(await page.textContent('h1')).toBe('the answer is 42');

		/** @type {Record<string,string>} */
		const cookies = {};
		for (const cookie of await context.cookies()) {
			cookies[cookie.name] = cookie.value;
		}

		expect(cookies.answer).toBe('42');
		expect(cookies.doubled).toBe('84');
	});

	test('CSS for dynamically imported components is reflected in server render', async ({
		page,
		get_computed_style
	}) => {
		await page.goto('/load/dynamic-import-styles');

		expect(await get_computed_style('#thing', 'color')).toBe('rgb(255, 0, 0)');
	});

	test('page without load has access to layout data', async ({ page, clicknav }) => {
		await page.goto('/load/accumulated');

		await clicknav('[href="/load/accumulated/without-page-data"]');
		expect(await page.textContent('h1')).toBe('foo.bar: Custom layout');
	});

	test('page with load has access to layout data', async ({ page, clicknav }) => {
		await page.goto('/load/accumulated');

		await clicknav('[href="/load/accumulated/with-page-data"]');
		expect(await page.textContent('h1')).toBe('foo.bar: Custom layout');
		expect(await page.textContent('h2')).toBe('pagedata: pagedata');
	});

	test('Serializes non-JSON data', async ({ page, clicknav }) => {
		await page.goto('/load/devalue');
		await clicknav('[href="/load/devalue/regex"]');

		expect(await page.textContent('h1')).toBe('true');
	});

	test('Prerendered +server.js called from a non-prerendered +page.server.js works', async ({
		page,
		app,
		javaScriptEnabled
	}) => {
		if (javaScriptEnabled) {
			await page.goto('/');
			await app.goto('/prerendering/prerendered-endpoint/page');
		} else {
			await page.goto('/prerendering/prerendered-endpoint/page');
		}

		expect(await page.textContent('h1')).toBe(
			'Im prerendered and called from a non-prerendered +page.server.js'
		);
	});

	test('Prerendered +server.js called from a non-prerendered handle hook works', async ({
		clicknav,
		page,
		javaScriptEnabled
	}) => {
		if (javaScriptEnabled) {
			await page.goto('/prerendering/prerendered-endpoint');
			await clicknav('a[href="/prerendering/prerendered-endpoint/from-handle-hook"]');
		} else {
			await page.goto('/prerendering/prerendered-endpoint/from-handle-hook');
		}

		expect(await page.textContent('html')).toBe(
			'{"message":"Im prerendered and called from a non-prerendered +page.server.js"}'
		);
	});

	test('Logging page.url during prerendering works', async ({ page }) => {
		await page.goto('/prerendering/log-url');

		expect(await page.textContent('p')).toBe('error: false');
	});

	test('404 and root layout load fetch to prerendered endpoint works', async ({ page }) => {
		await page.goto('/non-existent-route');

		expect(await page.textContent('h1')).toBe('404');

		await page.goto('/non-existent-route-loop');

		expect(await page.textContent('h1')).toBe('404');
	});

	test('AbortSignal works with internal fetch optimization', async ({ page }) => {
		await page.goto('/load/fetch-abort-signal');

		expect(await page.textContent('.aborted-immediately')).toBe('Aborted immediately: true');
		expect(await page.textContent('.aborted-during-request')).toBe('Aborted during request: true');
		expect(await page.textContent('.successful-data')).toContain('"message":"success"');
	});

	test('event.fetch handles response without body', async ({ page }) => {
		await page.goto('/load/fetch-no-body');
		expect(await page.textContent('h1')).toBe('ok: true');
	});
});

test.describe('Nested layouts', () => {
	test('renders a nested layout', async ({ page }) => {
		await page.goto('/nested-layout');

		expect(await page.textContent('footer')).toBe('Custom layout');
		expect(await page.textContent('p')).toBe('This is a nested layout component');
		expect(await page.textContent('h1')).toBe('Hello from inside the nested layout component');
	});

	test('renders errors in the right layout', async ({ page }) => {
		await page.goto('/nested-layout/error');

		expect(await page.textContent('footer')).toBe('Custom layout');
		expect(await page.$('p#nested')).toBeNull();
		expect(await page.textContent('#message')).toBe(
			'This is your custom error page saying: "Error"'
		);
		expect(await page.textContent('h1')).toBe('500');
	});

	test('renders errors in the right layout after client navigation', async ({ page, clicknav }) => {
		await page.goto('/nested-layout/');
		await clicknav('[href="/nested-layout/error"]');
		expect(await page.textContent('footer')).toBe('Custom layout');
		expect(await page.$('p#nested')).toBe(null);
		expect(await page.textContent('#message')).toBe(
			'This is your custom error page saying: "Error"'
		);
		expect(await page.textContent('h1')).toBe('500');
	});

	test('renders deeply-nested errors in the right layout', async ({ page }) => {
		await page.goto('/nested-layout/foo/bar/nope');
		expect(await page.textContent('footer')).toBe('Custom layout');
		expect(await page.$('p#nested')).not.toBeNull();
		expect(await page.$('p#nested-foo')).not.toBeNull();
		expect(await page.$('p#nested-bar')).not.toBeNull();
		expect(await page.textContent('#nested-error-message')).toBe(
			'error.message: nope (500 Internal Error)'
		);
	});

	test('resets layout', async ({ page }) => {
		await page.goto('/nested-layout/reset');

		expect(await page.textContent('h1')).toBe('Layout reset');
		expect(await page.textContent('h2')).toBe('Hello');
		expect(await page.$('#nested')).toBeNull();
	});

	test('renders the closest error page', async ({ page, clicknav }) => {
		await page.goto('/errors/nested-error-page');

		await clicknav('[href="/errors/nested-error-page/nope"]');

		expect(await page.textContent('h1')).toBe('Nested error page');
		expect(await page.textContent('#nested-error-status')).toBe('status: 500');
		expect(await page.textContent('#nested-error-message')).toBe(
			'error.message: nope (500 Internal Error)'
		);
	});
});

test.describe('Page options', () => {
	test('does not include <script> or <link rel="modulepreload"> with csr=false', async ({
		page,
		javaScriptEnabled
	}) => {
		if (!javaScriptEnabled) {
			await page.goto('/no-csr');
			expect(await page.textContent('h1')).toBe('look ma no javascript');
			expect(await page.$$('link[rel="modulepreload"]')).toHaveLength(0);

			// ensure data wasn't inlined
			expect(await page.$$('script[sveltekit\\:data-type="data"]')).toHaveLength(0);
		}
	});

	test('does not SSR page with ssr=false', async ({ page, javaScriptEnabled }) => {
		await page.goto('/no-ssr');

		if (javaScriptEnabled) {
			expect(await page.textContent('h1')).toBe('content was rendered');
		} else {
			expect(await page.$('h1')).toBeNull();
			expect(await page.$('style[data-sveltekit]')).toBeNull();
		}
	});

	test('does not SSR error page for 404s with ssr=false', async ({ request }) => {
		const html = await request.get('/no-ssr/missing');
		expect(await html.text()).not.toContain('load function was called erroneously');
	});

	// TODO move this test somewhere more suitable
	test('transformPageChunk can change the html output', async ({ page }) => {
		await page.goto('/transform-page-chunk');
		expect(await page.getAttribute('meta[name="transform-page"]', 'content')).toBe('Worked!');
	});

	test('prerenders page that uses browser globals with ssr=false', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!!process.env.DEV, 'skip when in dev mode');
		test.skip(!javaScriptEnabled, 'skip when JavaScript is disabled');
		await page.goto('/prerendering/no-ssr');
		await expect(page.getByText('Hello world!')).toBeVisible();
	});
});

test.describe('$app/env', () => {
	test('includes version', async ({ page }) => {
		await page.goto('/app-environment');
		expect(await page.textContent('h1')).toBe('TEST_VERSION');
	});
});

test.describe('$app/manifest', () => {
	test('exposes routes', async ({ page }) => {
		await page.goto('/app-manifest');
		const routes = JSON.parse((await page.textContent('[data-name="routes"] pre')) ?? '');
		const ids = routes.map((/** @type {any} */ r) => r.id);
		expect(ids).toContain('/');
		expect(ids).toContain('/app-manifest');
		expect(ids).toContain('/routing');
		expect(ids).not.toContain('/app-manifest/not-a-page');
	});

	test('exposes route capabilities', async ({ page }) => {
		await page.goto('/app-manifest');
		const routes = JSON.parse((await page.textContent('[data-name="routes"] pre')) ?? '');

		// only a `+page.svelte`
		expect(routes).toContainEqual({ id: '/app-manifest', page: true, endpoint: false });
		// only a `+server.js`
		expect(routes).toContainEqual({ id: '/answer.json', page: false, endpoint: true });
		// both a `+page.svelte` and a `+server.js`
		expect(routes).toContainEqual({
			id: '/endpoint-output/fallback-with-page',
			page: true,
			endpoint: true
		});

		// every route has at least one capability
		for (const route of routes) {
			expect(route.page || route.endpoint).toBe(true);
		}
	});

	test('exposes static assets', async ({ page }) => {
		await page.goto('/app-manifest');
		const assets = JSON.parse((await page.textContent('[data-name="assets"] pre')) ?? '');
		const paths = assets.map((/** @type {any} */ a) => a.path);
		expect(paths).toContain('favicon.png');
		expect(paths).toContain('static.json');
	});

	test('exposes immutable assets', async ({ page }) => {
		test.skip(!!process.env.DEV, 'only known after build');
		await page.goto('/app-manifest');
		const immutable = JSON.parse((await page.textContent('[data-name="immutable"] pre')) ?? '');
		const paths = immutable.map((/** @type {any} */ a) => a.path);
		expect(paths.length).toBeGreaterThan(0);
		// should only include immutable chunks
		expect(paths.every((/** @type {string} */ f) => f.includes('_app/immutable/'))).toBe(true);
	});

	test('only exposes immutable chunks to the service worker', async ({ request }) => {
		test.skip(!!process.env.DEV, 'only known after build');
		const body = await (await request.get('/service-worker.js')).text();
		expect(body).toContain('_app/immutable/');
		// the manifest chunk has a fixed filename and must not be cached as if it were immutable
		expect(body).not.toContain('_app/manifest.js');
	});

	test('exposes prerendered paths', async ({ page }) => {
		test.skip(!!process.env.DEV, 'prerendered paths are only known after build');
		await page.goto('/app-manifest');
		const prerendered = JSON.parse((await page.textContent('[data-name="prerendered"] pre')) ?? '');
		const paths = prerendered.map((/** @type {any} */ a) => a.path);
		// the test app prerenders '*' — some known prerendered routes
		expect(paths.length).toBeGreaterThan(0);
		expect(paths).toContain('prerendering/no-ssr');
	});
});

test.describe('$app/paths', () => {
	// some browsers will re-request assets after a `pushState`
	// https://github.com/sveltejs/kit/issues/3748#issuecomment-1125980897
	test('replaces %sveltekit.assets% in template with relative path, and makes it absolute in the client', async ({
		baseURL,
		page,
		javaScriptEnabled
	}) => {
		const absolute = `${baseURL}/favicon.png`;

		await page.goto('/');
		expect(await page.getAttribute('link[rel=icon]', 'href')).toBe(
			javaScriptEnabled ? absolute : './favicon.png'
		);

		await page.goto('/routing');
		expect(await page.getAttribute('link[rel=icon]', 'href')).toBe(
			javaScriptEnabled ? absolute : './favicon.png'
		);

		await page.goto('/routing/rest/foo/bar/baz');
		expect(await page.getAttribute('link[rel=icon]', 'href')).toBe(
			javaScriptEnabled ? absolute : '../../../../favicon.png'
		);
	});

	test('resolves relative img and source URLs in layout before client-side navigation', async ({
		baseURL,
		page,
		clicknav,
		javaScriptEnabled
	}) => {
		if (!javaScriptEnabled) return;

		await page.setViewportSize({ width: 600, height: 600 });
		await page.goto('/paths/relative-assets');

		const picture_img = page.getByTestId('layout-picture-img');
		await expect(picture_img).toHaveJSProperty('currentSrc', `${baseURL}/test.ico`);

		const eager_img = page.getByTestId('layout-eager-img');
		await expect(eager_img).toHaveJSProperty('currentSrc', `${baseURL}/favicon.png?eager`);
		await expect(eager_img).toHaveJSProperty('complete', true);

		/** @type {string[]} */
		const failed_urls = [];
		/** @type {string[]} */
		const eager_requests = [];
		page.on('request', (req) => {
			if (req.url() === `${baseURL}/favicon.png?eager`) {
				eager_requests.push(req.url());
			}
		});
		page.on('response', (res) => {
			if (res.status() === 404) failed_urls.push(res.url());
		});

		await clicknav('a[href="/paths/relative-assets/nested/deep"]');
		await page.setViewportSize({ width: 900, height: 600 });

		await expect(picture_img).toHaveJSProperty('currentSrc', `${baseURL}/favicon.png`);
		await expect(picture_img).toHaveJSProperty('complete', true);
		expect(
			await picture_img.evaluate((el) => /** @type {HTMLImageElement} */ (el).naturalWidth)
		).toBeGreaterThan(0);

		const lazy_img = page.getByTestId('layout-lazy-img');
		await lazy_img.scrollIntoViewIfNeeded();
		await expect(lazy_img).toHaveJSProperty('currentSrc', `${baseURL}/favicon.png?lazy`);
		await expect(lazy_img).toHaveJSProperty('complete', true);
		expect(
			await lazy_img.evaluate((el) => /** @type {HTMLImageElement} */ (el).naturalWidth)
		).toBeGreaterThan(0);

		expect(failed_urls).toEqual([]);
		expect(eager_requests).toEqual([]);
	});

	test('resolves relative img and source URLs in layout before shallow routing pushState', async ({
		baseURL,
		page,
		javaScriptEnabled
	}) => {
		if (!javaScriptEnabled) return;

		await page.setViewportSize({ width: 600, height: 600 });
		await page.goto('/paths/relative-assets');

		const picture_img = page.getByTestId('layout-picture-img');
		await expect(picture_img).toHaveJSProperty('currentSrc', `${baseURL}/test.ico`);

		await page.click('button');
		await expect(page).toHaveURL(`${baseURL}/paths/relative-assets/nested/deep`);
		await page.setViewportSize({ width: 900, height: 600 });

		await expect(picture_img).toHaveJSProperty('currentSrc', `${baseURL}/favicon.png`);
		expect(
			await picture_img.evaluate((el) => /** @type {HTMLImageElement} */ (el).naturalWidth)
		).toBeGreaterThan(0);
	});

	test('resolves relative img and source URLs across popstate after reload', async ({
		baseURL,
		page,
		clicknav,
		javaScriptEnabled
	}) => {
		if (!javaScriptEnabled) return;

		await page.setViewportSize({ width: 600, height: 600 });
		await page.goto('/paths/relative-assets');
		await clicknav('a[href="/paths/relative-assets/nested/deep"]');
		await page.goBack();
		await expect(page).toHaveURL(`${baseURL}/paths/relative-assets`);

		// Reload on the shallower route so the DOM keeps ../favicon.png while forward history remains
		await page.reload();

		const picture_img = page.getByTestId('layout-picture-img');
		const picture_source = page.locator('picture source');
		const lazy_img = page.getByTestId('layout-lazy-img');

		/** @type {string[]} */
		const failed_urls = [];
		page.on('response', (res) => {
			if (res.status() === 404) failed_urls.push(res.url());
		});

		await page.goForward();
		await expect(page).toHaveURL(`${baseURL}/paths/relative-assets/nested/deep`);
		await page.setViewportSize({ width: 900, height: 600 });

		await expect(picture_img).toHaveJSProperty('currentSrc', `${baseURL}/favicon.png`);
		expect(
			await picture_img.evaluate((el) => /** @type {HTMLImageElement} */ (el).naturalWidth)
		).toBeGreaterThan(0);

		await lazy_img.scrollIntoViewIfNeeded();
		await expect(lazy_img).toHaveJSProperty('currentSrc', `${baseURL}/favicon.png?lazy`);
		expect(
			await lazy_img.evaluate((el) => /** @type {HTMLImageElement} */ (el).naturalWidth)
		).toBeGreaterThan(0);

		// Also verify Back navigation after reload stabilizes retained attributes from the deeper route
		await page.evaluate(() => window.scrollTo(0, 0));
		await page.setViewportSize({ width: 600, height: 600 });
		await page.reload();
		await page.goBack();
		await expect(page).toHaveURL(`${baseURL}/paths/relative-assets`);
		await expect(picture_source).toHaveAttribute('srcset', `${baseURL}/favicon.png`);
		await expect(lazy_img).toHaveAttribute('src', `${baseURL}/favicon.png?lazy`);

		expect(failed_urls).toEqual([]);
	});

	test('match() returns route id and params for matching routes', async ({
		page,
		javaScriptEnabled
	}) => {
		await page.goto('/match');

		const samples = [
			{ path: '/match/load/foo', expected: { id: '/match/load/foo', params: {} } },
			{
				path: '/match/slug/test-slug',
				expected: { id: '/match/slug/[slug]', params: { slug: 'test-slug' } }
			},
			{
				path: '/match/slug/test-slug?from=query',
				expected: { id: '/match/slug/[slug]', params: { slug: 'test-slug' } }
			},
			{ path: '/match/not-a-real-route-that-exists', expected: null },
			{ path: '/reroute/basic/a', expected: { id: '/reroute/basic/b', params: {} } }
		];

		for (const { path, expected } of samples) {
			const results = javaScriptEnabled
				? page.locator('#client-results')
				: page.locator('#server-results');
			await expect(results.locator(`[data-path="${path}"]`)).toHaveText(JSON.stringify(expected));
		}
	});
});

test.describe('$app/state', () => {
	test('can access page.url', async ({ baseURL, page }) => {
		await page.goto('/origin');
		expect(await page.textContent('h1')).toBe(baseURL);
	});

	test('page state contains data', async ({ page, clicknav }) => {
		await page.goto('/state/data/www');

		const foo = { bar: 'Custom layout' };

		expect(await page.textContent('#state-data')).toBe(
			JSON.stringify({ foo, name: 'SvelteKit', value: 456, page: 'www' })
		);

		await clicknav('a[href="/state/data/zzz"]');
		expect(await page.textContent('#state-data')).toBe(
			JSON.stringify({ foo, name: 'SvelteKit', value: 456, page: 'zzz' })
		);

		await clicknav('a[href="/state/data/xxx"]');
		expect(await page.textContent('#state-data')).toBe(
			JSON.stringify({ foo, name: 'SvelteKit', value: 123 })
		);
		expect(await page.textContent('#state-error')).toBe('Params = xxx');

		await clicknav('a[href="/state/data/yyy"]');
		expect(await page.textContent('#state-data')).toBe(
			JSON.stringify({ foo, name: 'SvelteKit', value: 123 })
		);
		expect(await page.textContent('#state-error')).toBe('Params = yyy');
	});

	test('should load data after reloading by goto', async ({
		page,
		clicknav,
		javaScriptEnabled
	}) => {
		if (!javaScriptEnabled) {
			// only the no-js run consumes the server-side `is_first` state (with js the clicknavs
			// use the client copy); resetting it would corrupt the parallel no-js twin
			await page.goto('/state/data/foo?reset=true');
		}
		const stuff1 = { foo: { bar: 'Custom layout' }, name: 'SvelteKit', value: 123 };
		const stuff2 = { ...stuff1, foo: true, number: 2 };
		const stuff3 = { ...stuff2 };
		await page.goto('/state/data/www');

		await clicknav('a[href="/state/data/foo"]');
		expect(JSON.parse((await page.textContent('#state-data')) ?? '')).toEqual(stuff1);

		await clicknav('#reload-button');
		expect(JSON.parse((await page.textContent('#state-data')) ?? '')).toEqual(
			javaScriptEnabled ? stuff2 : stuff1
		);

		await clicknav('a[href="/state/data/zzz"]');
		await clicknav('a[href="/state/data/foo"]');
		expect(JSON.parse((await page.textContent('#state-data')) ?? '')).toEqual(stuff3);
	});

	test('navigating state contains from, to and type', async ({ app, page, javaScriptEnabled }) => {
		await page.goto('/state/navigating/a');

		expect(await page.textContent('#nav-status')).toBe('not currently navigating');

		if (javaScriptEnabled) {
			await app.preloadCode('/state/navigating/b');

			const res = await Promise.all([
				page.click('a[href="/state/navigating/b"]'),
				page.textContent('#navigating')
			]);

			expect(res[1]).toBe('navigating from /state/navigating/a to /state/navigating/b (link)');

			await page.waitForSelector('#not-navigating');
			expect(await page.textContent('#nav-status')).toBe('not currently navigating');

			await Promise.all([
				expect(page.locator('#navigating')).toHaveText(
					'navigating from /state/navigating/b to /state/navigating/a (popstate)'
				),
				page.goBack()
			]);
		}
	});

	test('navigating state clears after aborted navigation', async ({ page, javaScriptEnabled }) => {
		await page.goto('/state/navigating/a');

		expect(await page.textContent('#nav-status')).toBe('not currently navigating');

		if (javaScriptEnabled) {
			await page.click('a[href="/state/navigating/c"]');
			await page.waitForTimeout(100); // gross, but necessary since no navigation occurs
			await page.click('a[href="/state/navigating/a"]');

			await page.waitForSelector('#not-navigating', { timeout: 5000 });
			expect(await page.textContent('#nav-status')).toBe('not currently navigating');
		}
	});

	test('navigating state clears when a shallow popstate aborts a navigation', async ({
		page,
		javaScriptEnabled
	}) => {
		await page.goto('/state/navigating/a');

		expect(await page.textContent('#nav-status')).toBe('not currently navigating');

		if (javaScriptEnabled) {
			await page.click('a[href="#hash"]');
			await page.click('a[href="/state/navigating/c"]');
			await expect(page.locator('#navigating')).toBeVisible();

			// going back over the hash entry is handled shallowly, so no navigation replaces the aborted one
			await page.goBack();
			await expect(page.locator('#not-navigating')).toBeVisible();
		}
	});

	test('should update page state when URL hash is changed through the address bar', async ({
		baseURL,
		page,
		javaScriptEnabled
	}) => {
		const href = `${baseURL}/state/data/zzz`;
		await page.goto(href);

		expect(await page.textContent('#url-hash')).toBe('');

		if (javaScriptEnabled) {
			for (const urlHash of ['#1', '#2', '#5', '#8']) {
				await page.evaluate(
					({ href, urlHash }) => {
						location.href = `${href}${urlHash}`;
					},
					{ href, urlHash }
				);

				expect(await page.textContent('#url-hash')).toBe(urlHash);
			}
		}
	});
});

test.describe('searchParams', () => {
	const tests = [
		{
			description: 'exposes query string parameters',
			search: '?foo=1',
			expected: { foo: ['1'] }
		},
		{
			description: 'value-less query parameter',
			search: '?foo',
			expected: { foo: [''] }
		},
		{
			description: 'duplicated query parameter',
			search: '?key=one&key=two',
			expected: { key: ['one', 'two'] }
		},
		{
			description: 'encoded query parameter',
			search: '?key=%26a=b',
			expected: { key: ['&a=b'] }
		}
	];

	tests.forEach(({ description, search, expected }) => {
		test(description, async ({ page }) => {
			await page.goto(`/query/echo${search}`);

			const json = JSON.stringify(expected);

			expect(await page.textContent('#one')).toBe(json);
			expect(await page.textContent('#two')).toBe(json);
		});
	});

	test('updates page on client-side nav', async ({ page, clicknav }) => {
		await page.goto('/query/echo?foo=1');

		await clicknav('[href="/query/echo?bar=2"]');

		const json = JSON.stringify({ bar: ['2'] });

		expect(await page.textContent('#one')).toBe(json);
		expect(await page.textContent('#two')).toBe(json);
	});
});

test.describe('Matchers', () => {
	test('Matches with a TypeScript params file that imports a TypeScript module', async ({
		page
	}) => {
		await page.goto('/routing/matched/fruits/apple');
		await expect(page.locator('h1')).toHaveText('fruit: apple');
	});

	test('Matches parameters', async ({ page, clicknav }) => {
		await page.goto('/routing/matched');

		await clicknav('[href="/routing/matched/a"]');
		expect(await page.textContent('h1')).toBe('lowercase: a');

		await clicknav('[href="/routing/matched/B"]');
		expect(await page.textContent('h1')).toBe('uppercase: B');

		await clicknav('[href="/routing/matched/1"]');
		expect(await page.textContent('h1')).toBe('number: 1');

		await clicknav('[href="/routing/matched/bigint/9007199254740993"]');
		expect(await page.textContent('h1')).toBe('bigint: 9007199254740993 (bigint)');

		await clicknav('[href="/routing/matched/everything-else"]');
		expect(await page.textContent('h1')).toBe('fallback: everything-else');
	});
});

test.describe('Actions', () => {
	test("invalidateAll = false doesn't invalidate all", async ({ page, javaScriptEnabled }) => {
		await page.goto('/actions/invalidate-all?invalidate_all=false');
		const preSubmitContent = await page.locator('pre').textContent();
		await page.click('button');
		// The value that should not change is time-based and might not have the granularity to change
		// if we don't give it time to
		await page.waitForTimeout(1000);
		const postSubmitContent = await page.locator('pre').textContent();
		if (!javaScriptEnabled) {
			expect(preSubmitContent).not.toBe(postSubmitContent);
		} else {
			expect(preSubmitContent).toBe(postSubmitContent);
		}
	});

	test('invalidateAll = true does invalidate all', async ({ page }) => {
		await page.goto('/actions/invalidate-all?invalidate_all=true');
		const preSubmitContent = await page.locator('pre').textContent();
		await page.click('button');
		// The value that should not change is time-based and might not have the granularity to change
		// if we don't give it time to
		await page.waitForTimeout(1000);
		const postSubmitContent = await page.locator('pre').textContent();
		expect(preSubmitContent).not.toBe(postSubmitContent);
	});

	test('Submitting a form with a file input but no enctype="multipart/form-data" throws an error', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled, 'Skip when JavaScript is disabled');
		test.skip(!process.env.DEV, 'Skip when not in dev mode');
		await page.goto('/actions/file-without-enctype');
		const error_promise = page.waitForEvent('pageerror');
		await page.click('button');
		const error = await error_promise;
		expect(error.message).toContainKitDiagnostic('enhance_file_without_enctype');
	});

	test('Error props are returned', async ({ page, javaScriptEnabled }) => {
		await page.goto('/actions/form-errors');
		await page.click('button');
		expect(await page.textContent('p.server-prop')).toBe('an error occurred');
		if (javaScriptEnabled) {
			expect(await page.textContent('p.client-prop')).toBe('hydrated: an error occurred');
		}
	});

	test('Form fields are persisted', async ({ page, javaScriptEnabled }) => {
		await page.goto('/actions/form-errors-persist-fields');
		await page.locator('input[name="username"]').fill('foo');
		await page.locator('input[name="password"]').fill('bar');
		await Promise.all([
			page.waitForRequest((request) =>
				request.url().includes('/actions/form-errors-persist-fields')
			),
			page.click('button')
		]);
		expect(await page.inputValue('input[name="username"]')).toBe('foo');
		if (javaScriptEnabled) {
			expect(await page.inputValue('input[name="password"]')).toBe('bar');
			expect(await page.textContent('pre')).toBe(JSON.stringify({ username: 'foo' }));
		} else {
			expect(await page.inputValue('input[name="password"]')).toBe('');
		}
	});

	test('Success data as form-data is returned', async ({ page }) => {
		await page.goto('/actions/success-data');

		expect(await page.textContent('pre')).toBe(JSON.stringify(null));

		await page.locator('input[name="username"]').fill('foo');
		await page.locator('button[formenctype="multipart/form-data"]').click();

		await expect(page.locator('pre')).toHaveText(JSON.stringify({ result: 'foo' }));
	});

	test('Success data as form-urlencoded is returned', async ({ page }) => {
		await page.goto('/actions/success-data');

		expect(await page.textContent('pre')).toBe(JSON.stringify(null));

		await page.locator('input[name="username"]').fill('bar');
		await page.locator('button[formenctype="application/x-www-form-urlencoded"]').click();

		await expect(page.locator('pre')).toHaveText(JSON.stringify({ result: 'bar' }));
	});

	test('applyAction updates form prop', async ({ page, javaScriptEnabled }) => {
		await page.goto('/actions/update-form');
		expect(await page.textContent('pre')).toBe(JSON.stringify(null));

		if (javaScriptEnabled) {
			await page.locator('button.increment-success').click();
			await expect(page.locator('pre')).toHaveText(JSON.stringify({ count: 0 }));

			await page.locator('button.increment-invalid').click();
			await expect(page.locator('pre')).toHaveText(JSON.stringify({ count: 1 }));
		}
	});

	test('form prop stays after refresh and is reset on navigation', async ({
		page,
		app,
		javaScriptEnabled
	}) => {
		await page.goto('/actions/update-form');
		expect(await page.textContent('pre')).toBe(JSON.stringify(null));

		if (javaScriptEnabled) {
			await page.locator('button.increment-success').click();
			await expect(page.locator('pre')).toHaveText(JSON.stringify({ count: 0 }));

			await page.locator('button.refreshAll').click();
			await page.waitForTimeout(500);
			await expect(page.locator('pre')).toHaveText(JSON.stringify({ count: 0 }));
			await app.goto('/actions/enhance');
		} else {
			await page.goto('/actions/enhance');
		}

		expect(await page.textContent('pre.formdata1')).toBe(JSON.stringify(null));
	});

	test('applyAction redirects', async ({ page, javaScriptEnabled }) => {
		await page.goto('/actions/update-form');
		expect(await page.textContent('pre')).toBe(JSON.stringify(null));

		if (javaScriptEnabled) {
			await page.locator('button.redirect').click();
			await expect(page.locator('footer')).toHaveText('Custom layout');
		}
	});

	test('applyAction errors', async ({ page, javaScriptEnabled }) => {
		await page.goto('/actions/update-form');
		expect(await page.textContent('pre')).toBe(JSON.stringify(null));

		if (javaScriptEnabled) {
			await page.locator('button.error').click();
			await expect(page.locator('p')).toHaveText(
				'This is your custom error page saying: "Unexpected Form Error"'
			);
		}
	});

	test('use:enhance', async ({ page }) => {
		await page.goto('/actions/enhance');

		expect(await page.textContent('pre.formdata1')).toBe(JSON.stringify(null));
		expect(await page.textContent('pre.formdata2')).toBe(JSON.stringify(null));

		await page.locator('input[name="username"]').fill('foo');
		await page.locator('button.form1').click();

		await expect(page.locator('pre.formdata1')).toHaveText(JSON.stringify({ result: 'foo' }));
		await expect(page.locator('pre.formdata2')).toHaveText(JSON.stringify({ result: 'foo' }));
		await expect(page.locator('input[name=username]')).toHaveValue('');
	});

	test('use:enhance renders an error page for a non-ActionResult error response', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled, 'Skip when JavaScript is disabled');
		await page.goto('/actions/enhance-non-action-response');
		await page.locator('button.json').click();

		await expect(page.locator('h1')).toHaveText('403');
		await expect(page.locator('p')).toHaveText('Cross-site POST form submissions are forbidden');

		await page.goto('/actions/enhance-non-action-response');
		await page.locator('button.html').click();

		await expect(page.locator('h1')).toHaveText('502');
		// the suffix comes from the `handleError` hook in hooks.client.js
		await expect(page.locator('p')).toHaveText('Bad Gateway (502 Bad Gateway)');

		await page.goto('/actions/enhance-non-action-response');
		await page.locator('button.empty').click();

		await expect(page.locator('h1')).toHaveText('403');
		await expect(page.locator('p')).toHaveText('Forbidden (403 Forbidden)');
	});

	test('use:enhance follows an HTTP redirect to a non-ActionResult page', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled, 'Skip when JavaScript is disabled');
		await page.goto('/actions/enhance-non-action-response');
		await page.locator('button.redirect').click();

		await expect(page.locator('h1')).toHaveText('login');
		expect(new URL(page.url()).pathname).toBe('/actions/enhance-non-action-response/login');
	});

	test('use:enhance abort controller', async ({ page, javaScriptEnabled }) => {
		await page.goto('/actions/enhance');

		expect(await page.textContent('span.count')).toBe('0');

		if (javaScriptEnabled) {
			await Promise.all([
				page.waitForRequest((request) => request.url().includes('/actions/enhance')),
				page.click('button.form2'),
				page.click('button.form2')
			]);
			await page.waitForTimeout(500); // to make sure locator doesn't run exactly between submission 1 and 2

			await expect(page.locator('span.count')).toHaveText('1');
		}
	});

	test('use:enhance button with formAction', async ({ page }) => {
		await page.goto('/actions/enhance');

		expect(await page.textContent('pre.formdata1')).toBe(JSON.stringify(null));

		await page.locator('input[name="username"]').fill('foo');
		await page.locator('button.form1-register').click();

		await expect(page.locator('pre.formdata1')).toHaveText(
			JSON.stringify({ result: 'register: foo' })
		);
	});

	test('use:enhance button with formAction dialog', async ({ page }) => {
		await page.goto('/actions/enhance');

		await page.locator('button[formmethod="dialog"]').click();

		await expect(page.locator('button[formmethod="dialog"]')).not.toBeVisible();
	});

	test('use:enhance button with name', async ({ page }) => {
		await page.goto('/actions/enhance');

		expect(await page.textContent('pre.formdata1')).toBe(JSON.stringify(null));

		await Promise.all([
			page.waitForRequest((request) => request.url().includes('/actions/enhance')),
			page.click('button.form1-submitter')
		]);

		await expect(page.locator('pre.formdata1')).toHaveText(
			JSON.stringify({ result: 'submitter: foo' })
		);
	});

	test('use:enhance button with formenctype', async ({ page }) => {
		await page.goto('/actions/enhance');

		expect(await page.textContent('pre.formdata1')).toBe(JSON.stringify(null));
		expect(await page.textContent('pre.formdata2')).toBe(JSON.stringify(null));

		const fileInput = page.locator('input[type="file"].form-file-input');

		await fileInput.setInputFiles({
			name: 'test-file.txt',
			mimeType: 'text/plain',
			buffer: Buffer.from('this is test')
		});

		await page.locator('button.form-file-submit').click();

		await expect(page.locator('pre.formdata1')).toHaveText(
			JSON.stringify({ result: 'file name:test-file.txt' })
		);
		await expect(page.locator('pre.formdata2')).toHaveText(
			JSON.stringify({ result: 'file name:test-file.txt' })
		);
	});

	test('use:enhance has `application/x-www-form-urlencoded` as default value for `ContentType` request header', async ({
		page,
		javaScriptEnabled
	}) => {
		test.skip(!javaScriptEnabled, 'skip when JavaScript is disabled');

		await page.goto('/actions/enhance');

		expect(await page.textContent('pre.formdata1')).toBe(JSON.stringify(null));
		expect(await page.textContent('pre.formdata2')).toBe(JSON.stringify(null));

		await page.locator('input[name="username"]').fill('foo');

		const [request] = await Promise.all([
			page.waitForRequest('/actions/enhance?/login'),
			page.locator('button.form1').click()
		]);

		const requestHeaders = await request.allHeaders();

		expect(requestHeaders['content-type']).toBe('application/x-www-form-urlencoded');

		await expect(page.locator('pre.formdata1')).toHaveText(JSON.stringify({ result: 'foo' }));
		await expect(page.locator('pre.formdata2')).toHaveText(JSON.stringify({ result: 'foo' }));
		await expect(page.locator('input[name="username"]')).toHaveValue('');
	});

	test('use:enhance does not clear form on second submit', async ({ page }) => {
		await page.goto('/actions/enhance');

		await page.locator('input[name="message"]').fill('hello');

		await page.locator('.form3').click();
		await expect(page.locator('pre.formdata1')).toHaveText(JSON.stringify({ message: 'hello' }));
		await expect(page.locator('pre.formdata2')).toHaveText(JSON.stringify({ message: 'hello' }));

		await page.locator('.form3').click();
		await page.waitForTimeout(0); // wait for next tick
		await expect(page.locator('pre.formdata1')).toHaveText(JSON.stringify({ message: 'hello' }));
		await expect(page.locator('pre.formdata2')).toHaveText(JSON.stringify({ message: 'hello' }));
	});

	test('redirect', async ({ page, javaScriptEnabled }) => {
		await page.goto('/actions/redirect');

		page.click('button');

		const [redirect] = await Promise.all([
			page.waitForResponse('/actions/redirect'),
			page.waitForNavigation()
		]);
		if (javaScriptEnabled) {
			expect(await redirect.json()).toEqual({
				type: 'redirect',
				location: '/actions/enhance',
				status: 303
			});
		} else {
			expect(redirect.status()).toBe(303);
			expect(redirect.headers()['location']).toBe('/actions/enhance');
		}

		expect(page.url()).toContain('/actions/enhance');
	});

	test('redirect in handle', async ({ page, javaScriptEnabled }) => {
		await page.goto('/actions/redirect-in-handle');

		page.click('button');

		const [redirect] = await Promise.all([
			page.waitForResponse('/actions/redirect-in-handle'),
			page.waitForNavigation()
		]);
		if (javaScriptEnabled) {
			expect(await redirect.json()).toEqual({
				type: 'redirect',
				location: '/actions/enhance',
				status: 303
			});
		} else {
			expect(redirect.status()).toBe(303);
			expect(redirect.headers()['location']).toBe('/actions/enhance');
		}

		expect(page.url()).toContain('/actions/enhance');
	});

	test('page.status reflects error status', async ({ page }) => {
		await page.goto('/actions/enhance');

		await Promise.all([
			page.waitForRequest((request) => request.url().includes('/actions/enhance')),
			page.click('button.form1-error')
		]);

		await expect(page.locator('h1')).toHaveText('400');
	});

	test('errors are rendered at the correct level', async ({ page }) => {
		await page.goto('/actions/form-errors/adjacent-error-boundary');
		await page.locator('button').click();

		await expect(page.locator('pre')).toHaveText('something went wrong');
	});

	test('submitting application/json should return http status code 415', async ({
		baseURL,
		page
	}) => {
		const response = await page.request.fetch(`${baseURL}/actions/form-errors`, {
			method: 'POST',
			data: { foo: 'bar' },
			headers: {
				Origin: `${baseURL}`
			}
		});
		const { type, error } = await response.json();
		expect(type).toBe('error');
		expect(error.message).toBe('Unsupported Media Type (415 Unsupported Media Type)');
		expect(response.status()).toBe(415);
	});

	test('submitting to a form action that does not exists, should return http status code 404', async ({
		baseURL,
		page
	}) => {
		const response = await page.request.fetch(`${baseURL}/actions/enhance?/doesnt-exist`, {
			method: 'POST',
			data: 'irrelevant',
			headers: {
				Origin: `${baseURL}`
			}
		});
		const { type, error } = await response.json();
		expect(type).toBe('error');
		expect(error.message).toBe('Not Found (404 Not Found)');
		expect(response.status()).toBe(404);
	});

	test('cross-page action success navigates to action page', async ({
		page,
		javaScriptEnabled
	}) => {
		await page.goto('/actions/cross-page/source');

		await page
			.locator(javaScriptEnabled ? 'button.submit-success' : 'button.native-success')
			.click();

		await expect(page.locator('pre.destination-form')).toHaveText(
			JSON.stringify({ source: 'destination', username: 'paolo' })
		);
		await expect(page.locator('span.status')).toHaveText('200');

		const url = new URL(page.url());
		expect(url.pathname).toBe('/actions/cross-page/destination');
		// enhanced submissions strip the `?/name` param; native ones can't
		expect(url.search).toBe(javaScriptEnabled ? '' : '?/success');
	});

	test('cross-page action failure navigates with failure data and status', async ({
		page,
		javaScriptEnabled
	}) => {
		await page.goto('/actions/cross-page/source');

		await page
			.locator(javaScriptEnabled ? 'button.submit-failure' : 'button.native-failure')
			.click();

		await expect(page.locator('pre.destination-form')).toHaveText(
			JSON.stringify({ problem: 'invalid', username: 'paolo' })
		);
		await expect(page.locator('span.status')).toHaveText('400');

		const url = new URL(page.url());
		expect(url.pathname).toBe('/actions/cross-page/destination');
		expect(url.search).toBe(javaScriptEnabled ? '' : '?/failure');
	});

	test('cross-page action redirect is followed', async ({ page, javaScriptEnabled }) => {
		await page.goto('/actions/cross-page/source');

		await page
			.locator(javaScriptEnabled ? 'button.submit-redirect' : 'button.native-redirect')
			.click();

		await expect(page.locator('h1.redirected')).toHaveText('redirected');
		expect(new URL(page.url()).pathname).toBe('/actions/cross-page/redirected');
	});

	test('cross-page action error renders the destination error boundary', async ({
		page,
		javaScriptEnabled
	}) => {
		await page.goto('/actions/cross-page/source');

		await page.locator(javaScriptEnabled ? 'button.submit-error' : 'button.native-error').click();

		await expect(page.locator('h1.destination-error')).toHaveText(
			'destination error: cross-page action error'
		);

		const url = new URL(page.url());
		expect(url.pathname).toBe('/actions/cross-page/destination');
		expect(url.search).toBe(javaScriptEnabled ? '?throw-in-load=' : '?throw-in-load&/error');
	});

	for (const name of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
		test(`submitting to a form action named '${name}' (an Object.prototype member) returns http status code 404`, async ({
			baseURL,
			page
		}) => {
			const response = await page.request.fetch(
				`${baseURL}/actions/enhance?/${encodeURIComponent(name)}`,
				{
					method: 'POST',
					data: 'irrelevant',
					headers: {
						Origin: `${baseURL}`
					}
				}
			);
			const { type, error } = await response.json();
			expect(type).toBe('error');
			expect(error.message).toBe('Not Found (404 Not Found)');
			expect(response.status()).toBe(404);
		});
	}
});

// Run in serial to not pollute the log with (correct) cookie warnings
test.describe.serial('Cookies API', () => {
	// there's a problem running these tests in the CI with webkit,
	// since AFAICT the browser is using http://localhost and webkit won't
	// set a `Secure` cookie on that. So we don't run these cross-platform

	test('sanity check for cookies', async ({ page }) => {
		await page.goto('/cookies');
		const span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('undefined');
	});

	test('set a cookie', async ({ page }) => {
		await page.goto('/cookies/set');
		const span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('teapot');
	});

	test('delete a cookie', async ({ page }) => {
		await page.goto('/cookies/set');
		let span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('teapot');
		await page.goto('/cookies/delete');
		span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('undefined');
	});

	test('more than one cookie can be set in one request', async ({ page }) => {
		await page.goto('/cookies/set-more-than-one');
		const span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('teapot');
		expect(await span.innerText()).toContain('jane austen');
	});

	test('default encoding and decoding', async ({ page }) => {
		await page.goto('/cookies/encoding/set');
		const span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('teapot, jane austen');
	});

	test('not decoded twice', async ({ page }) => {
		await page.goto('/cookies/encoding/not-decoded-twice');
		const span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('teapot%2C%20jane%20austen');
	});

	test('can be set in +layout.server.js', async ({ page }) => {
		await page.goto('/cookies/set-in-layout');
		const span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('i was set in the layout load');
	});

	test('works with basic enhance', async ({ page }) => {
		await page.goto('/cookies/enhanced/basic');
		const span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('undefined');

		await page.locator('button#teapot').click();
		await expect(page.locator('#cookie-value')).toHaveText('teapot');

		// setting a different value...
		await page.locator('button#janeAusten').click();
		await expect(page.locator('#cookie-value')).toHaveText('Jane Austen');
	});

	test('cookies can be set with a path', async ({ page }) => {
		await page.goto('/cookies/nested/a');
		let span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('teapot');
		await page.goto('/cookies/nested/b');
		span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('undefined');
		await page.goto('/cookies');
		span = page.locator('#cookie-value');
		expect(await span.innerText()).toContain('undefined');
	});
});

test.describe('Serialization', () => {
	test('A custom data type can be serialized/deserialized', async ({ page, clicknav }) => {
		await page.goto('/serialization-basic');
		await expect(page.locator('h1')).toHaveText('It works!');

		await clicknav('[href="/serialization-basic/child"]');
		await expect(page.locator('h1')).toHaveText('Client-side navigation also works!');
	});

	test('A custom data type can be serialized/deserialized on POST', async ({ page }) => {
		await page.goto('/serialization-form-non-enhanced');
		await page.click('button');
		await expect(page.locator('h1')).toHaveText('It works!');

		// Test navigating to the basic page works as intended
		await page.locator('a').first().click();
		await expect(page.locator('h1')).toHaveText('It works!');
	});

	test('A custom data type can be serialized/deserialized on POST with use:enhance', async ({
		page
	}) => {
		await page.goto('/serialization-form-enhanced');
		await page.click('button');
		await expect(page.locator('h1')).toHaveText('It works!');

		// Test navigating to the basic page works as intended
		await page.locator('a').first().click();
		await expect(page.locator('h1')).toHaveText('It works!');
	});

	test('works with streaming', async ({ page, javaScriptEnabled }) => {
		test.skip(!javaScriptEnabled, 'skip when JavaScript is disabled');

		await page.goto('/serialization-stream');
		await expect(page.locator('h1', { hasText: 'It works!' })).toBeVisible();
	});
});

test.describe('getRequestEvent', () => {
	test('getRequestEvent works in hooks, load functions and actions', async ({ page, clicknav }) => {
		await page.goto('/get-request-event');
		await clicknav('[href="/get-request-event/with-message"]');

		expect(await page.textContent('h1')).toBe('hello from hooks.server.js');

		await page.locator('input[name="message"]').fill('hello');
		await page.click('button');

		expect(await page.textContent('h1')).toBe('from form: hello');

		await page.goto('/get-request-event/with-error');
		expect(await page.textContent('h1')).toBe('Crashing now (500 hello from hooks.server.js)');
	});
});

test.describe('params prop', () => {
	test('params prop is passed to the page', async ({ page, clicknav }) => {
		await page.goto('/params-prop');

		await clicknav('[href="/params-prop/123"]');
		await expect(page.locator('p')).toHaveText('x: 123');

		await clicknav('[href="/params-prop/456"]');
		await expect(page.locator('p')).toHaveText('x: 456');
	});
});

test.describe('service worker option', () => {
	test('pass the options to the service worker', async ({ page }) => {
		await page.goto('/');
		const content = await page.content();
		const matching = content.match(/navigator\.serviceWorker\.register\(.+?, (?<options>{.+?})\)/);
		let options = {};
		if (matching && matching.groups) {
			options = JSON.parse(matching.groups.options);
		}
		if (process.env.DEV) {
			expect(options).toMatchObject({
				type: 'module',
				updateViaCache: 'imports'
			});
		} else {
			expect(options).toMatchObject({
				updateViaCache: 'imports'
			});
		}
	});
});
