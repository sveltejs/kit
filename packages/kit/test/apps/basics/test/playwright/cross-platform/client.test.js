import process from 'node:process';
import { test, variant } from '../../../../../utils.js';
import { expect } from '../../../../../playwright-matchers.js';

/** @typedef {{ fromScroll: { x: number, y: number }, toScroll: { x: number, y: number }, type: string }} ScrollState */

test.skip(({ javaScriptEnabled }) => !javaScriptEnabled);

test.describe.configure({ mode: 'parallel' });

test.describe('a11y', () => {
	test('resets focus', async ({ page, clicknav, browserName }) => {
		const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';

		await page.goto('/accessibility/a');

		await clicknav('[href="/accessibility/b"]', { waitForURL: '/accessibility/b' });
		expect(await page.evaluate(() => (document.activeElement || {}).nodeName)).toBe('BODY');
		await page.keyboard.press(tab);

		expect(await page.evaluate(() => (document.activeElement || {}).nodeName)).toBe('BUTTON');
		expect(await page.evaluate(() => (document.activeElement || {}).textContent)).toBe('focus me');

		await clicknav('[href="/accessibility/a"]', { waitForURL: '/accessibility/a' });
		expect(await page.innerHTML('h1')).toBe('a');
		expect(await page.evaluate(() => (document.activeElement || {}).nodeName)).toBe('BODY');

		await page.keyboard.press(tab);
		expect(await page.evaluate(() => (document.activeElement || {}).nodeName)).toBe('BUTTON');
		expect(await page.evaluate(() => (document.activeElement || {}).textContent)).toBe('focus me');

		expect(await page.evaluate(() => document.documentElement.getAttribute('tabindex'))).toBe(null);
	});

	test('applies autofocus after a navigation', async ({ page, clicknav }) => {
		await page.goto('/accessibility/autofocus/a');

		await clicknav('[href="/accessibility/autofocus/b"]', {
			waitForURL: '/accessibility/autofocus/b'
		});
		expect(await page.innerHTML('h1')).toBe('b');
		expect(await page.evaluate(() => (document.activeElement || {}).nodeName)).toBe('INPUT');
	});

	test('sets focus for valid hash but invalid selector', async ({ page }) => {
		await page.goto('/reset-focus#an:invalid+selector');
		await expect(page.locator('button')).toBeFocused();
	});

	test('announces client-side navigation', async ({ page, clicknav, javaScriptEnabled }) => {
		await page.goto('/accessibility/a');

		const has_live_region = (await page.innerHTML('body')).includes('aria-live');

		if (javaScriptEnabled) {
			expect(has_live_region).toBeTruthy();

			// live region should exist, but be empty
			expect(await page.innerText('[aria-live]')).toBe('');

			await clicknav('[href="/accessibility/b"]');
			expect(await page.innerText('[aria-live]')).toBe('b'); // TODO i18n
		} else {
			expect(has_live_region).toBeFalsy();
		}
	});

	test('reset selection', async ({ page, clicknav }) => {
		await page.goto('/selection/a');

		expect(
			await page.evaluate(() => {
				const range = document.createRange();
				range.selectNodeContents(document.body);
				const selection = getSelection();
				if (selection) {
					selection.removeAllRanges();
					selection.addRange(range);
					return selection.rangeCount;
				}
				return -1;
			})
		).toBe(1);

		await clicknav('[href="/selection/b"]');

		// the selection is reset in a `setTimeout` that runs after navigation completes,
		// so we poll until the ranges have been cleared rather than checking immediately
		await expect
			.poll(() =>
				page.evaluate(() => {
					const selection = getSelection();
					if (selection) {
						return selection.rangeCount;
					}
					return -1;
				})
			)
			.toBe(0);
	});

	test('reset: false preserves focus', async ({ page }) => {
		await page.goto('/keepfocus');

		await Promise.all([
			page.locator('#input').pressSequentially('bar', { delay: 100 }),
			page.waitForFunction(() => window.location.search === '?foo=bar')
		]);
		await expect(page.locator('#input')).toBeFocused();
	});

	test('autofocus from previous page is ignored', async ({ page, clicknav }) => {
		await page.addInitScript(`
			window.active = null;
			window.addEventListener('focusin', () => window.active = document.activeElement);
		`);

		await page.goto('/accessibility/autofocus/a');
		await clicknav('[href="/"]');

		expect(
			await page.evaluate(
				// @ts-expect-error
				() => window.active?.nodeName
			)
		).toBe('BODY');
		expect(await page.evaluate(() => document.activeElement?.nodeName)).toBe('BODY');
	});

	test('an app starting in an iframe leaves focus in the parent page', async ({ page }) => {
		await page.goto('/accessibility/a');
		const button = page.locator('button', { hasText: 'focus me' });
		await button.focus();

		await page.evaluate(() => {
			document.body.append(Object.assign(document.createElement('iframe'), { src: '/no-ssr' }));
		});
		await page.frameLocator('iframe').locator('body.started').waitFor();

		await expect(button).toBeFocused();
	});

	test('navigating inside an iframe leaves focus in the parent page', async ({ page }) => {
		await page.goto('/accessibility/a');
		await page.evaluate(() => {
			document.body.append(
				Object.assign(document.createElement('iframe'), { src: '/accessibility/autofocus/a' })
			);
		});
		await page.frameLocator('iframe').locator('body.started').waitFor();

		const button = page.locator('button', { hasText: 'focus me' });
		await button.focus();

		await page.evaluate(() =>
			// @ts-expect-error
			document.querySelector('iframe')?.contentWindow?.goto('/accessibility/autofocus/b')
		);

		await expect(button).toBeFocused();
	});

	test('blur handler can access data during navigation', async ({ page, app }) => {
		const errors = /** @type {string[]} */ ([]);
		page.on('pageerror', (err) => errors.push(err.message));

		await page.goto('/accessibility/blur-during-navigation/page-with-input');

		// Focus the input
		await page.locator('#blur-input').focus();

		// Navigate away — this triggers blur on the focused input.
		// Without the fix, data would be nulled before blur fired, causing a TypeError.
		await app.goto('/accessibility/blur-during-navigation/other');

		expect(errors).toEqual([]);

		// The blur handler should have been able to read data.message
		expect(await page.evaluate(() => /** @type {any} */ (window).__blur_test_result)).toBe('hello');
	});
});

test('starts in a lazy-loaded iframe', async ({ page }) => {
	// in WebKit `history.state` stays `null` after `replaceState` inside these iframes
	await page.goto('/');
	await page.setContent('<iframe loading="lazy" src="/accessibility/a"></iframe>');
	await expect(page.frameLocator('iframe').locator('body.started')).toBeAttached();
});

test.describe('Navigation lifecycle functions', () => {
	test('beforeNavigate prevents navigation triggered by link click', async ({ page, baseURL }) => {
		await page.goto('/navigation-lifecycle/before-navigate/prevent-navigation');

		await page.click('[href="/navigation-lifecycle/before-navigate/a"]');

		await expect(page.locator('pre')).toHaveText('1 false link');
		expect(page.url()).toBe(baseURL + '/navigation-lifecycle/before-navigate/prevent-navigation');
	});

	test('beforeNavigate prevents navigation to external', async ({ page, baseURL }) => {
		await page.goto('/navigation-lifecycle/before-navigate/prevent-navigation');
		await page.click('h1'); // The browsers block attempts to prevent navigation on a frame that's never had a user gesture.

		page.on('dialog', (dialog) => dialog.dismiss());

		page.click('a[href="https://google.de"]'); // do NOT await this, promise only resolves after successful navigation, which never happens
		await page.waitForTimeout(500);
		await expect(page.locator('pre')).toHaveText('1 true link');
		expect(page.url()).toBe(baseURL + '/navigation-lifecycle/before-navigate/prevent-navigation');
	});

	test('beforeNavigate prevents navigation triggered by goto', async ({ page, app, baseURL }) => {
		await page.goto('/navigation-lifecycle/before-navigate/prevent-navigation');
		await app.goto('/navigation-lifecycle/before-navigate/a');
		expect(page.url()).toBe(baseURL + '/navigation-lifecycle/before-navigate/prevent-navigation');
		expect(await page.innerHTML('pre')).toBe('1 false goto');
	});

	test('beforeNavigate prevents navigation triggered by back button', async ({
		page,
		app,
		baseURL
	}) => {
		await page.goto('/navigation-lifecycle/before-navigate/a');
		await app.goto('/navigation-lifecycle/before-navigate/prevent-navigation');
		await page.click('h1'); // The browsers block attempts to prevent navigation on a frame that's never had a user gesture.

		await page.goBack();
		await expect(page.locator('pre')).toHaveText('1 false popstate');
		await expect(page).toHaveURL(
			baseURL + '/navigation-lifecycle/before-navigate/prevent-navigation'
		);
	});

	test('beforeNavigate prevents a link click while another navigation is pending', async ({
		page,
		baseURL
	}) => {
		await page.goto('/navigation-lifecycle/before-navigate/during-navigation');

		await page.click('[href="/navigation-lifecycle/before-navigate/during-navigation/b"]');
		await expect(page.locator('pre')).toHaveText('1 link');

		await page.click('[href="/navigation-lifecycle/before-navigate/a"]');
		await expect(page.locator('pre')).toHaveText('2 link');

		await page.click('#release-b');
		await expect(page.locator('h1')).toHaveText('b');
		expect(page.url()).toBe(baseURL + '/navigation-lifecycle/before-navigate/during-navigation/b');
	});

	test('beforeNavigate prevents goto while another navigation is pending', async ({
		page,
		app,
		baseURL
	}) => {
		await page.goto('/navigation-lifecycle/before-navigate/during-navigation');

		await page.click('[href="/navigation-lifecycle/before-navigate/during-navigation/b"]');
		await expect(page.locator('pre')).toHaveText('1 link');

		await app.goto('/navigation-lifecycle/before-navigate/a');
		await expect(page.locator('pre')).toHaveText('2 goto');

		await page.click('#release-b');
		await expect(page.locator('h1')).toHaveText('b');
		expect(page.url()).toBe(baseURL + '/navigation-lifecycle/before-navigate/during-navigation/b');
	});

	test('beforeNavigate prevents a shallow goto while another navigation is pending', async ({
		page,
		app,
		baseURL
	}) => {
		await page.goto('/navigation-lifecycle/before-navigate/during-navigation');

		await page.click('[href="/navigation-lifecycle/before-navigate/during-navigation/b"]');
		await expect(page.locator('pre')).toHaveText('1 link');

		await app.goto('/navigation-lifecycle/before-navigate/during-navigation?x=1', {
			shallow: true
		});
		await expect(page.locator('pre')).toHaveText('2 goto');

		await page.click('#release-b');
		await expect(page.locator('h1')).toHaveText('b');
		expect(page.url()).toBe(baseURL + '/navigation-lifecycle/before-navigate/during-navigation/b');
	});

	/**
	 * Holds route resolution for a `slow-route` link, so that its `beforeNavigate` runs only
	 * after the navigation it interrupted has given up. Client-side resolution fetches from the
	 * `reroute` hook, server-side resolution requests `__route.js`.
	 * @param {import('@playwright/test').Page} page
	 * @param {'slow-route' | 'slow-route-2'} name
	 */
	async function hold_slow_route(page, name = 'slow-route') {
		/** @type {() => void} */
		let requested = () => {};
		/** @type {() => void} */
		let resolve = () => {};
		const route_requested = new Promise((fulfil) => (requested = () => fulfil(undefined)));
		const route_resolved = new Promise((fulfil) => (resolve = () => fulfil(undefined)));
		await page.route(
			(url) =>
				(url.pathname.endsWith('/during-navigation/route') &&
					url.searchParams.get('for') === name) ||
				url.pathname.includes(`/during-navigation/${name}/__route`),
			async (route) => {
				requested();
				await route_resolved;
				await route.continue();
			}
		);
		return { route_requested, resolve };
	}

	test('cancelling a navigation that outlasted a loading one leaves the router idle', async ({
		page
	}) => {
		const slow_route = await hold_slow_route(page);
		await page.goto('/navigation-lifecycle/before-navigate/during-navigation');

		await page.click('[href="/navigation-lifecycle/before-navigate/during-navigation/b"]');
		await expect(page.locator('pre')).toHaveText('1 link');

		await page.click('[href="/navigation-lifecycle/before-navigate/during-navigation/slow-route"]');
		await slow_route.route_requested;
		await page.click('#release-b');
		await expect(page.locator('#b')).toHaveText('aborted');

		slow_route.resolve();
		await expect(page.locator('pre')).toHaveText('2 link');
		await expect(page.locator('#navigating')).toHaveText('idle');
		await expect(page.locator('h1')).toHaveText('during navigation');
	});

	test('cancelling two navigations that outlasted a loading one leaves the router idle', async ({
		page
	}) => {
		const first = await hold_slow_route(page, 'slow-route');
		const second = await hold_slow_route(page, 'slow-route-2');
		await page.goto('/navigation-lifecycle/before-navigate/during-navigation');

		await page.click('[href="/navigation-lifecycle/before-navigate/during-navigation/b"]');
		await expect(page.locator('pre')).toHaveText('1 link');

		await page.click('[href="/navigation-lifecycle/before-navigate/during-navigation/slow-route"]');
		await first.route_requested;
		await page.click(
			'[href="/navigation-lifecycle/before-navigate/during-navigation/slow-route-2"]'
		);
		await second.route_requested;

		first.resolve();
		await expect(page.locator('pre')).toHaveText('2 link');
		await page.click('#release-b');
		await expect(page.locator('#b')).toHaveText('aborted');

		second.resolve();
		await expect(page.locator('pre')).toHaveText('3 link');
		await expect(page.locator('#navigating')).toHaveText('idle');
		await expect(page.locator('h1')).toHaveText('during navigation');
	});

	test('cancelling a navigation that outlasted an onNavigate-held one ends the update', async ({
		page
	}) => {
		const slow_route = await hold_slow_route(page);
		await page.goto('/navigation-lifecycle/before-navigate/during-navigation');

		await page.click('[href="/navigation-lifecycle/before-navigate/during-navigation/c"]');
		await expect(page.locator('pre')).toHaveText('1 link');

		await page.click('[href="/navigation-lifecycle/before-navigate/during-navigation/slow-route"]');
		await slow_route.route_requested;
		await page.click('#release-c');
		await expect(page.locator('#c')).toHaveText('aborted');

		slow_route.resolve();
		await expect(page.locator('pre')).toHaveText('2 link');
		await expect(page.locator('#navigating')).toHaveText('idle');

		// outside a navigation, dev mode rejects `disableScrollHandling()`
		if (process.env.DEV) {
			await page.click('#disable-scroll-handling');
			await expect(page.locator('#scroll-handling')).toHaveText('threw');
		}
	});

	test('beforeNavigate prevents a redirect from refreshAll', async ({ page, baseURL }) => {
		await page.goto('/navigation-lifecycle/before-navigate/refresh-redirect');

		await page.click('button');
		await expect(page.locator('pre')).toHaveText('1 goto');
		expect(page.url()).toBe(baseURL + '/navigation-lifecycle/before-navigate/refresh-redirect');
	});

	test('beforeNavigate prevents unload', async ({ page }) => {
		await page.goto('/navigation-lifecycle/before-navigate/prevent-navigation');
		await page.click('h1'); // The browsers block attempts to prevent navigation on a frame that's never had a user gesture.
		const type = new Promise((fulfil) => {
			page.on('dialog', async (dialog) => {
				fulfil(dialog.type());
				await dialog.dismiss();
			});
		});

		await page.close({ runBeforeUnload: true });
		expect(await type).toBe('beforeunload');
		expect(await page.innerHTML('pre')).toBe('1 true leave');
	});

	test('beforeNavigate is not triggered on redirect', async ({ page, baseURL }) => {
		await page.goto('/navigation-lifecycle/before-navigate/prevent-navigation');

		await page.click('[href="/navigation-lifecycle/before-navigate/redirect"]');
		await expect(page.locator('pre')).toHaveText('1 false link');

		expect(page.url()).toBe(baseURL + '/navigation-lifecycle/before-navigate/prevent-navigation');
	});

	test('beforeNavigate is not triggered on target=_blank', async ({ page, baseURL }) => {
		await page.goto('/navigation-lifecycle/before-navigate/prevent-navigation');

		await page.click('a[href="https://google.com"]');
		await page.waitForTimeout(500);

		expect(page.url()).toBe(baseURL + '/navigation-lifecycle/before-navigate/prevent-navigation');
		expect(await page.innerHTML('pre')).toBe('0 false undefined');
	});

	test('beforeNavigate is not triggered on click or popstate for hash links', async ({ page }) => {
		await page.goto('/navigation-lifecycle/before-navigate/hash-links');

		await page.click('a[href="#x"]');
		await page.goBack();
		expect(await page.textContent('h1')).toBe('before_navigate_ran: false');
	});

	test('beforeNavigate cancel() on an unloading navigation does not prevent subsequent beforeNavigate callbacks', async ({
		page,
		app
	}) => {
		await page.goto('/navigation-lifecycle/before-navigate/prevent-navigation');
		await page.click('h1'); // The browsers block attempts to prevent navigation on a frame that's never had a user gesture.
		page.on('dialog', async (dialog) => {
			await dialog.dismiss();
		});
		await page.close({ runBeforeUnload: true });
		await page.waitForTimeout(100);
		await app.goto('/navigation-lifecycle/before-navigate/prevent-navigation?x=1');

		expect(await page.innerHTML('pre')).toBe('2 false goto');
	});

	test('beforeNavigate is triggered after clicking a download link', async ({ page }) => {
		await page.goto('/navigation-lifecycle/before-navigate/prevent-navigation');

		const download = page.waitForEvent('download');
		await page.locator('a[download]').click();
		await (await download).cancel();

		await expect(page.locator('pre')).toHaveText('0 false undefined');

		await page.locator('a[href="/navigation-lifecycle/before-navigate/a"]').click();

		await expect(page.locator('pre')).toHaveText('1 false link');
	});

	test('beforeNavigate runs once for a navigation that redirects', async ({ page }) => {
		/** @type {string[]} */
		const calls = [];
		page.on('console', (msg) => {
			if (msg.text().startsWith('beforeNavigate')) calls.push(msg.text());
		});

		await page.goto('/navigation-lifecycle/before-navigate/complete');
		const complete = page.waitForEvent('console', (msg) => msg.text() === 'complete');
		await page.click('a[href="/navigation-lifecycle/before-navigate/redirect"]');
		await complete;

		expect(calls).toEqual(['beforeNavigate /navigation-lifecycle/before-navigate/redirect']);
	});

	test("beforeNavigate's complete fulfills after redirect", async ({ page, clicknav }) => {
		await page.goto('/navigation-lifecycle/before-navigate/complete');
		clicknav('a[href="/navigation-lifecycle/before-navigate/redirect"]');
		expect(await page.waitForEvent('console', (msg) => msg.text() === 'complete')).toBeTruthy();
	});

	test('afterNavigate calls callback', async ({ page, clicknav }) => {
		await page.goto('/navigation-lifecycle/after-navigate/a');
		expect(await page.textContent('h1')).toBe(
			'undefined -> /navigation-lifecycle/after-navigate/a'
		);

		await clicknav('[href="/navigation-lifecycle/after-navigate/b"]');
		expect(await page.textContent('h1')).toBe(
			'/navigation-lifecycle/after-navigate/a -> /navigation-lifecycle/after-navigate/b'
		);
	});

	test('afterNavigate enter navigation includes the hydrated route and params', async ({
		page
	}) => {
		await page.goto('/navigation-lifecycle/after-navigate-enter/x');
		expect(await page.textContent('h1')).toBe(
			'route: /navigation-lifecycle/after-navigate-enter/[slug]'
		);
		expect(await page.textContent('p')).toBe('params: {"slug":"x"}');
	});

	test('onNavigate calls callback', async ({ page, clicknav }) => {
		await page.goto('/navigation-lifecycle/on-navigate/a');
		expect(await page.textContent('h1')).toBe('undefined -> undefined (...) false false');

		await clicknav('[href="/navigation-lifecycle/on-navigate/b"]');
		expect(await page.textContent('h1')).toBe(
			'/navigation-lifecycle/on-navigate/a -> /navigation-lifecycle/on-navigate/b (link) false true'
		);
	});

	test('onNavigate returned function is only called once', async ({ page, clicknav }) => {
		await page.goto('/navigation-lifecycle/after-navigate-properly-removed/b');
		await clicknav('[href="/navigation-lifecycle/after-navigate-properly-removed/a"]');
		await clicknav('[href="/navigation-lifecycle/after-navigate-properly-removed/b"]');

		expect(await page.textContent('.nav-lifecycle-after-nav-removed-test-target')).toBe('false');
	});

	test('navigation.event is populated', async ({ page, clicknav }) => {
		/** @type {string[]} */
		const logs = [];

		await page.goto('/navigation-lifecycle/before-navigate/event/a');

		page.on('console', (message) => {
			logs.push(message.text());
		});

		await clicknav('[href="/navigation-lifecycle/before-navigate/event/b"]');

		await expect
			.poll(() => logs)
			.toEqual([
				'click /navigation-lifecycle/before-navigate/event/a -> /navigation-lifecycle/before-navigate/event/b'
			]);

		await page.goBack();

		await expect
			.poll(() => logs)
			.toEqual([
				'click /navigation-lifecycle/before-navigate/event/a -> /navigation-lifecycle/before-navigate/event/b',
				'popstate /navigation-lifecycle/before-navigate/event/b -> /navigation-lifecycle/before-navigate/event/a'
			]);
	});

	test('scroll state is provided on initial page load', async ({ page }) => {
		/** @type {any} */
		let afterNav;
		const afterNavPromise = new Promise((resolve) => {
			page.on('console', (msg) => {
				const text = msg.text();
				if (text.startsWith('afterNavigate:')) {
					afterNav = JSON.parse(text.slice('afterNavigate:'.length));
					resolve(afterNav);
				}
			});
		});

		await page.goto('/navigation-lifecycle/scroll-state/a');
		await afterNavPromise;

		expect(afterNav.fromScroll).toBe(undefined);
		expect(afterNav.toScroll).toEqual({ x: 0, y: 0 });
		expect(afterNav.type).toBe('enter');
	});

	test('scroll state is provided on link navigation', async ({ page, clicknav, scroll_to }) => {
		await page.goto('/navigation-lifecycle/scroll-state/a');
		await scroll_to(0, 500);

		const navPromise = new Promise((resolve) => {
			/** @type {ScrollState} */
			let beforeNav;
			/** @type {ScrollState} */
			let onNav;
			/** @type {ScrollState} */
			let afterNav;
			page.on('console', (msg) => {
				const text = msg.text();
				if (text.startsWith('beforeNavigate:')) {
					beforeNav = JSON.parse(text.slice('beforeNavigate:'.length));
				} else if (text.startsWith('onNavigate:')) {
					onNav = JSON.parse(text.slice('onNavigate:'.length));
				} else if (text.startsWith('afterNavigate:')) {
					afterNav = JSON.parse(text.slice('afterNavigate:'.length));
				}

				if (beforeNav && onNav && afterNav) resolve({ beforeNav, onNav, afterNav });
			});
		});

		await clicknav('#to-b');
		const { beforeNav, onNav, afterNav } = await navPromise;

		expect(beforeNav.fromScroll).toEqual({ x: 0, y: 500 });
		expect(beforeNav.toScroll).toBe(null);
		expect(beforeNav.type).toBe('link');

		expect(onNav.fromScroll).toEqual({ x: 0, y: 500 });
		expect(onNav.toScroll).toBe(null);
		expect(onNav.type).toBe('link');

		expect(afterNav.fromScroll).toEqual({ x: 0, y: 500 });
		expect(afterNav.toScroll).toEqual({ x: 0, y: 0 });
		expect(afterNav.type).toBe('link');
	});

	test('scroll state is provided on popstate navigation', async ({ page, clicknav, scroll_to }) => {
		await page.goto('/navigation-lifecycle/scroll-state/a');
		await scroll_to(0, 500);

		/** @type {any} */
		let afterNav;
		let navPromise = new Promise((resolve) => {
			page.on('console', (msg) => {
				const text = msg.text();
				if (text.startsWith('afterNavigate:')) {
					afterNav = JSON.parse(text.slice('afterNavigate:'.length));
					resolve(undefined);
				}
			});
		});

		await clicknav('#to-b');
		await navPromise;

		const savedScrollY = afterNav.fromScroll.y;

		navPromise = new Promise((resolve) => {
			/** @type {ScrollState} */
			let beforeNav;
			/** @type {ScrollState} */
			let onNav;
			/** @type {ScrollState} */
			let afterNav;
			page.on('console', (msg) => {
				const text = msg.text();
				if (text.startsWith('beforeNavigate:')) {
					beforeNav = JSON.parse(text.slice('beforeNavigate:'.length));
				} else if (text.startsWith('onNavigate:')) {
					onNav = JSON.parse(text.slice('onNavigate:'.length));
				} else if (text.startsWith('afterNavigate:')) {
					afterNav = JSON.parse(text.slice('afterNavigate:'.length));
				}

				if (beforeNav && onNav && afterNav) resolve({ beforeNav, onNav, afterNav });
			});
		});

		await page.goBack();
		await page.waitForURL('/navigation-lifecycle/scroll-state/a');
		/** @type {any} */
		let beforeNav, onNav;
		({ beforeNav, onNav, afterNav } = await navPromise);

		expect(beforeNav.fromScroll).toEqual({ x: 0, y: 0 });
		expect(beforeNav.toScroll).toEqual({ x: 0, y: savedScrollY });
		expect(beforeNav.type).toBe('popstate');

		expect(onNav.fromScroll).toEqual({ x: 0, y: 0 });
		expect(onNav.toScroll).toEqual({ x: 0, y: savedScrollY });
		expect(onNav.type).toBe('popstate');

		expect(afterNav.toScroll).toEqual({ x: 0, y: savedScrollY });
		expect(afterNav.type).toBe('popstate');
	});
});

test.describe('Scrolling', () => {
	test('url-supplied anchor works on direct page load', async ({ page, in_view }) => {
		await page.goto('/anchor/anchor#go-to-element');
		expect(await in_view('#go-to-element')).toBe(true);
	});

	test('url-supplied anchor works on navigation to page', async ({ page, in_view, clicknav }) => {
		await page.goto('/anchor');
		await clicknav('#first-anchor');
		expect(await in_view('#go-to-element')).toBe(true);
	});

	test('url-supplied non-ascii anchor works on navigation to page', async ({
		page,
		in_view,
		clicknav
	}) => {
		await page.goto('/anchor');
		await clicknav('#non-ascii-anchor');
		expect(await in_view('#go-to-encöded')).toBe(true);
	});

	test('url-supplied non-ascii anchor works on navigation to page after manual scroll', async ({
		page,
		in_view,
		clicknav,
		scroll_to
	}) => {
		await page.goto('/anchor');
		await clicknav('#non-ascii-anchor');
		await scroll_to(0, 50);
		await page.locator('#non-ascii-anchor').click();
		expect(await in_view('#go-to-encöded')).toBe(true);
	});

	test('url-supplied anchor with special characters works on navigation to page', async ({
		page,
		in_view,
		clicknav
	}) => {
		await page.goto('/anchor');
		await clicknav('#special-char-anchor');
		expect(await in_view('.special-char-id')).toBe(true);
	});

	test('url-supplied anchor works when navigated from scrolled page', async ({
		page,
		clicknav,
		in_view
	}) => {
		await page.goto('/anchor');
		await clicknav('#second-anchor');
		expect(await in_view('#go-to-element')).toBe(true);
	});

	test('no-anchor url will scroll to top when navigated from scrolled page', async ({
		page,
		clicknav
	}) => {
		await page.goto('/anchor');
		await clicknav('#third-anchor');
		expect(await page.evaluate(() => scrollY)).toBe(0);
	});

	test('url-supplied anchor works when navigated from bottom of page', async ({
		page,
		clicknav,
		in_view
	}) => {
		await page.goto('/anchor');
		await clicknav('#last-anchor');
		expect(await in_view('#go-to-element')).toBe(true);
	});

	test('scrolling to url-supplied anchor respects scroll-margin', async ({ page, clicknav }) => {
		await page.goto('/anchor');
		await clicknav('#to-scroll-margin');
		const top = await page.evaluate(
			() => document.getElementById('scroll-margin')?.getBoundingClientRect().top
		);
		// `scroll-margin-top` is 40px; allow sub-pixel rounding (e.g. on
		// fractional/high-DPR displays `getBoundingClientRect` returns 40.0667)
		expect(top).toBeCloseTo(40, 0);
	});

	test('no-anchor url will scroll to top when navigated from bottom of page', async ({
		clicknav,
		page
	}) => {
		await page.goto('/anchor');
		await clicknav('#last-anchor-2');
		expect(await page.evaluate(() => scrollY)).toBe(0);
	});

	test('scroll is restored after hitting the back button', async ({ clicknav, page }) => {
		await page.goto('/anchor');
		await page.locator('#scroll-anchor').click();
		const originalScrollY = /** @type {number} */ (await page.evaluate(() => scrollY));
		await clicknav('#routing-page', { waitForURL: '/routing/hashes/target' });

		await page.goBack();
		await page.waitForURL('/anchor#last-anchor-2');
		await expect.poll(() => page.evaluate(() => scrollY)).toBe(originalScrollY);

		await page.goBack();
		await page.waitForURL('/anchor');
		await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
	});

	test('scroll is restored after hitting the back button for an in-app cross-document navigation', async ({
		page,
		clicknav,
		scroll_to
	}) => {
		await page.goto('/scroll/cross-document/a');

		const rect = await page.locator('[href="/scroll/cross-document/b"]').boundingBox();
		const height = await page.evaluate(() => innerHeight);
		if (!rect) throw new Error('Could not determine bounding box');

		const target_scroll_y = rect.y + rect.height - height;
		await scroll_to(0, target_scroll_y);

		await page.locator('[href="/scroll/cross-document/b"]').click();
		expect(await page.textContent('h1')).toBe('b');
		await page.waitForSelector('body.started');

		await clicknav('[href="/scroll/cross-document/c"]');
		expect(await page.textContent('h1')).toBe('c');

		await page.goBack(); // client-side back
		await page.goBack(); // native back
		expect(await page.textContent('h1')).toBe('a');
		await page.waitForSelector('body.started');

		await page.waitForTimeout(250); // needed for the test to fail reliably without the fix

		const scroll_y = await page.evaluate(() => scrollY);

		expect(Math.abs(scroll_y - target_scroll_y)).toBeLessThan(50); // we need a few pixels wiggle room, because browsers
	});

	test('url-supplied anchor is ignored with onMount() scrolling on direct page load', async ({
		page,
		in_view
	}) => {
		await page.goto('/anchor-with-manual-scroll/anchor-onmount#go-to-element');
		expect(await in_view('#abcde')).toBe(true);
	});

	test('url-supplied anchor is ignored with afterNavigate() scrolling on direct page load', async ({
		page,
		in_view,
		clicknav
	}) => {
		await page.goto('/anchor-with-manual-scroll/anchor-afternavigate#go-to-element');
		expect(await in_view('#abcde')).toBe(true);

		await clicknav('[href="/anchor-with-manual-scroll/anchor-afternavigate?x=y#go-to-element"]');
		expect(await in_view('#abcde')).toBe(true);
	});

	test('url-supplied anchor is ignored with onMount() scrolling on navigation to page', async ({
		page,
		clicknav,
		javaScriptEnabled,
		in_view
	}) => {
		await page.goto('/anchor-with-manual-scroll');
		await clicknav('[href="/anchor-with-manual-scroll/anchor-onmount#go-to-element"]');
		if (javaScriptEnabled) expect(await in_view('#abcde')).toBe(true);
		else expect(await in_view('#go-to-element')).toBe(true);
	});

	test('app-supplied scroll and focus work on direct page load', async ({ page, in_view }) => {
		await page.goto('/use-action/focus-and-scroll');
		expect(await in_view('#input')).toBe(true);
		await expect(page.locator('#input')).toBeFocused();
	});

	test('app-supplied scroll and focus work on navigation to page', async ({
		page,
		clicknav,
		in_view
	}) => {
		await page.goto('/use-action');
		await clicknav('[href="/use-action/focus-and-scroll"]');
		expect(await in_view('#input')).toBe(true);
		await expect(page.locator('input')).toBeFocused();
	});

	test('scroll positions are recovered on reloading the page', async ({
		page,
		app,
		browserName,
		scroll_to
	}) => {
		// No idea why the workaround below works only in dev mode
		// A better solution would probably be to set fission.webContentIsolationStrategy: 1
		// in the Firefox preferences but the Playwright API to do so is incomprehensible
		if (!process.env.DEV && browserName === 'firefox') {
			return;
		}

		await page.goto('/anchor');
		await scroll_to(0, 1000);
		await app.goto('/anchor/anchor');
		await scroll_to(0, 1000);

		await page.reload();
		if (browserName === 'firefox') {
			// Firefox with Playwright pushed new history entry history after reload
			// See https://github.com/microsoft/playwright/issues/22640
			await page.goBack();
		}
		await page.waitForFunction(() => window.scrollY === 1000);

		const waiter = page.waitForFunction(() => window.scrollY === 1000);
		await page.goBack();
		await waiter;
	});

	test('scroll position is top of page on ssr:false reload', async ({ page }) => {
		await page.goto('/no-ssr/margin');
		expect(await page.evaluate(() => window.scrollY)).toBe(0);
		await page.reload();
		expect(await page.evaluate(() => window.scrollY)).toBe(0);
	});

	test('clicking # or #top takes you to the top of the current page', async ({
		page,
		scroll_to
	}) => {
		await page.goto('/scroll/top');

		for (const href of ['#', '#top']) {
			await scroll_to(0, 1000);
			await page.click(`a[href="${href}"]`);
			expect(await page.evaluate(() => window.scrollY)).toBe(0);

			await scroll_to(0, 1000);
			await page.click(`a[href="${href}"]`);
			expect(await page.evaluate(() => window.scrollY)).toBe(0);
		}
	});

	test('Scroll position is correct after going back from a shallow route', async ({
		page,
		scroll_to
	}) => {
		await page.goto('/scroll/push-state');
		await page.locator('#subpage-link').click();
		await page.locator('#back-button').click();

		await scroll_to(0, 9999);

		const scroll = await page.evaluate(() => window.scrollY);
		expect(scroll).toBeGreaterThan(0);

		await page.locator('#shallow-button').click();
		await page.locator('#back-button').click();

		expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
	});
});

test.describe('CSS', () => {
	test('applies generated component styles (hides announcer)', async ({
		page,
		clicknav,
		get_computed_style
	}) => {
		await page.goto('/css');
		await clicknav('[href="/css/other"]');

		expect(await get_computed_style('#svelte-announcer', 'position')).toBe('absolute');
	});

	test('dynamically imported components lazily load CSS', async ({ page, get_computed_style }) => {
		const requests = [];
		page.on('request', (request) => {
			const url = request.url();
			if (url.includes('Dynamic') && url.endsWith('.css')) {
				requests.push(url);
			}
		});

		await page.goto('/css/dynamic');
		expect(requests.length).toBe(0);

		await page.locator('button').click();
		await expect(page.locator('p')).toHaveText("I'm dynamically imported");
		expect(await get_computed_style('p', 'color')).toBe('rgb(0, 0, 255)');
		expect(requests.length).toBe(1);
	});
});

test.describe.serial('Errors', () => {
	test('client-side load errors', async ({ page }) => {
		await page.goto('/errors/load-client');

		expect(await page.textContent('footer')).toBe('Custom layout');
		expect(await page.textContent('#message')).toBe(
			'This is your custom error page saying: "Crashing now (500 Internal Error)"'
		);
	});

	test('client-side module context errors', async ({ page }) => {
		await page.goto('/errors/module-scope-client');

		expect(await page.textContent('footer')).toBe('Custom layout');
		expect(await page.textContent('#message')).toBe(
			'This is your custom error page saying: "Crashing now (500 Internal Error)"'
		);
	});

	test('client-side error from load()', async ({ page }) => {
		await page.goto('/errors/load-error-client');

		expect(await page.textContent('footer')).toBe('Custom layout');
		expect(await page.textContent('#message')).toBe(
			'This is your custom error page saying: "Not found"'
		);
		expect(await page.innerHTML('h1')).toBe('555');
	});

	test('client-side 4xx status without error from load()', async ({ page }) => {
		await page.goto('/errors/load-status-without-error-client');

		expect(await page.textContent('footer')).toBe('Custom layout');
		expect(await page.textContent('#message')).toBe(
			'This is your custom error page saying: "Error: 401"'
		);
		expect(await page.innerHTML('h1')).toBe('401');
	});

	test('Root error falls back to error.html (unexpected error)', async ({ page, clicknav }) => {
		await page.goto('/errors/error-html');
		await clicknav('button:text-is("Unexpected")');

		expect(await page.textContent('h1')).toBe('Error - 500');
		expect(await page.textContent('p')).toBe(
			'This is the static error page with the following message: Failed to load (500 Internal Error)'
		);
	});

	test('Root error falls back to error.html (expected error)', async ({ page, clicknav }) => {
		await page.goto('/errors/error-html');
		await clicknav('button:text-is("Expected")');

		expect(await page.textContent('h1')).toBe('Error - 401');
		expect(await page.textContent('p')).toBe(
			'This is the static error page with the following message: Not allowed'
		);
	});

	test('Root 404 redirects somewhere due to root layout', async ({ page, baseURL, clicknav }) => {
		await page.goto('/errors/error-html');
		await clicknav('button:text-is("Redirect")');
		expect(page.url()).toBe(baseURL + '/load');
	});

	test('expected errors reach the client handleError hook', async ({ page, clicknav }) => {
		await page.goto('/errors/kind');
		await clicknav('[href="/errors/kind/expected"]');

		expect(await page.textContent('#message')).toBe(
			'This is your custom error page saying: "client app"'
		);
		expect(await page.textContent('h1')).toBe('403');
	});

	test('unexpected errors reach the client handleError hook', async ({ page, clicknav }) => {
		await page.goto('/errors/kind');
		await clicknav('[href="/errors/kind/unexpected"]');

		expect(await page.textContent('#message')).toBe(
			'This is your custom error page saying: "client unknown"'
		);
		expect(await page.textContent('h1')).toBe('500');
	});
});

test.describe('Prefetching', () => {
	test('prefetches code programmatically', async ({ page, app }) => {
		await page.goto('/routing/a');

		/** @type {string[]} */
		const requests = [];
		page.on('request', (r) => {
			requests.push(r.url());
		});

		await app.preloadCode('/routing/b');

		// svelte request made is environment dependent
		if (process.env.DEV) {
			expect(requests.filter((req) => req.endsWith('routing/b/+page.js')).length).toBe(1);
			expect(requests.filter((req) => req.endsWith('routing/b/+page.svelte')).length).toBe(1);
		} else {
			expect(requests.filter((req) => /\/_app\/immutable\/nodes\/.*?.js$/.test(req)).length).toBe(
				1
			);
		}

		if (process.env.DEV) {
			try {
				await app.preloadCode('https://example.com');
				throw new Error('Error was not thrown');
			} catch (/** @type {any} */ e) {
				expect(String(e.message)).toContainKitDiagnostic('preload_invalid_route_id', {
					contains: ['`https://example.com`']
				});
			}
		}
	});

	test('prefetches code programmatically with a dynamic route id', async ({ page, app }) => {
		await page.goto('/routing/a');

		await app.preloadCode('/routing/[slug]');

		/** @type {string[]} */
		const requests = [];
		page.on('request', (r) => {
			requests.push(r.url());
		});

		// the reliable, mode-independent assertion: navigating to a matching page
		// afterwards must not fetch any additional JS modules for the route
		await app.goto('/routing/preloaded-by-id');
		expect(await page.textContent('h1')).toBe('preloaded-by-id');

		expect(requests.filter((r) => r.endsWith('.js') && !r.includes('__route.js'))).toEqual([]);
	});

	test('preloadCode after match does not re-request route resolution', async ({ page, app }) => {
		await page.goto('/routing/a');

		const matched = await app.match('/routing/matched-by-id');
		expect(matched?.id).toBe('/routing/[slug]');

		/** @type {string[]} */
		const requests = [];
		page.on('request', (r) => {
			requests.push(r.url());
		});

		await app.preloadCode(/** @type {string} */ (matched?.id));

		// with server-side route resolution the loaders were cached during `match`,
		// so no additional `__route.js` request may occur. In client-resolution mode
		// this is trivially true (no `__route.js` requests exist at all) — the test is
		// meaningful under the `resolution` variant, so don't
		// remove it from the matrix
		expect(requests.filter((r) => r.includes('__route.js'))).toEqual([]);
	});

	test('preloadCode caches endpoint-only route ids', async ({ page, app }) => {
		await page.goto('/routing/a');

		// first call discovers that `/set-cookie` exists but has no `+page`
		await app.preloadCode('/set-cookie');

		/** @type {string[]} */
		const requests = [];
		page.on('request', (r) => {
			requests.push(r.url());
		});

		// the second call must be answered from the cache, without asking the server again
		await app.preloadCode('/set-cookie');

		expect(requests.filter((r) => r.includes('__route.js'))).toEqual([]);
	});

	if (process.env.DEV) {
		test('warns when preloadCode is called with an unknown route id', async ({ page, app }) => {
			await page.goto('/routing/a');

			/** @type {string[]} */
			const warnings = [];
			page.on('console', (msg) => {
				if (msg.type() === 'warning') warnings.push(msg.text());
			});

			await app.preloadCode('/does-not-exist-[at]-all');

			expect(warnings.join('\n')).toContainKitDiagnostic('preload_route_missing', {
				contains: ['/does-not-exist-[at]-all']
			});
		});

		test('warns when preloadCode is called with an endpoint-only route id', async ({
			page,
			app
		}) => {
			await page.goto('/routing/a');

			/** @type {string[]} */
			const warnings = [];
			page.on('console', (msg) => {
				if (msg.type() === 'warning') warnings.push(msg.text());
			});

			// `/set-cookie` is a `+server.js` with no `+page`, so there is no code to preload
			await app.preloadCode('/set-cookie');

			if (variant === 'resolution') {
				// under server resolution the endpoint tells us the route exists but has no page
				expect(warnings.join('\n')).toContainKitDiagnostic('preload_code_endpoint_only', {
					contains: ['/set-cookie']
				});
			} else {
				// under client routing, endpoint-only routes aren't in the client manifest at all,
				// so they're indistinguishable from an unknown id
				expect(warnings.join('\n')).toContainKitDiagnostic('preload_route_missing', {
					contains: ['/set-cookie']
				});
			}
		});

		if (variant !== 'resolution') {
			test('hints at `match` when preloadCode is called with a pathname', async ({ page, app }) => {
				await page.goto('/routing/a');

				/** @type {string[]} */
				const warnings = [];
				page.on('console', (msg) => {
					if (msg.type() === 'warning') warnings.push(msg.text());
				});

				await app.preloadCode('/routing/some-slug');

				expect(warnings.join('\n')).toContainKitDiagnostic('preload_route_is_pathname', {
					contains: ['/routing/some-slug']
				});
				expect(warnings.join('\n')).not.toContain('preload_route_missing');
			});
		}
	}

	test('prefetches data programmatically', async ({ baseURL, page, app }) => {
		await page.goto('/routing/a');

		/** @type {string[]} */
		let requests = [];
		page.on('request', (r) => {
			const url = r.url();
			// Headless Chrome re-requests the favicon.png on every URL change
			if (url.endsWith('/favicon.png')) return;
			requests.push(url);
		});

		// also wait for network processing to complete, see
		// https://playwright.dev/docs/network#network-events
		await Promise.all([
			page.waitForResponse(`${baseURL}/routing/preloading/preloaded.json`),
			app.preloadData('/routing/preloading/preloaded')
		]);

		// svelte request made is environment dependent
		if (process.env.DEV) {
			expect(requests.filter((req) => req.endsWith('+page.svelte')).length).toBe(1);
		} else {
			// the preload helper causes an additional request to be made in Firefox,
			// so we use toBeGreaterThan rather than toBe
			expect(requests.filter((req) => req.endsWith('.js')).length).toBeGreaterThan(0);
		}

		expect(requests).toContain(`${baseURL}/routing/preloading/preloaded.json`);

		requests = [];
		await app.goto('/routing/preloading/preloaded');
		expect(requests).toEqual([]);

		const error = await app.preloadData('https://example.com').then(
			() => null,
			(/** @type {Error} */ error) => error
		);
		expect(error?.message).toContainKitDiagnostic(
			'preload_url_outside_app',
			process.env.DEV ? { contains: ['https://example.com/'] } : { url_only: true }
		);
	});

	test('does not replay a preloaded redirect when a later hop returns to the route', async ({
		page,
		app
	}) => {
		await page.goto('/routing/a');

		// the cookie is unset, so the preload resolves to a redirect to /resolve
		const target = '/routing/preloading/redirect/target';
		expect(await app.preloadData(target)).toMatchObject({
			type: 'redirect',
			location: '/routing/preloading/redirect/resolve'
		});

		// /resolve sets the cookie and redirects back to /target, which must now load afresh
		await app.goto(target);
		await expect(page.locator('h1')).toHaveText('Redirect resolved');
	});

	test('chooses correct route when hash route is preloaded but regular route is clicked', async ({
		app,
		page
	}) => {
		await page.goto('/routing/a');
		await app.preloadData('/routing/preloading/hash-route#please-dont-show-me');
		await app.goto('/routing/preloading/hash-route');
		await expect(page.locator('h1')).not.toHaveText('Oopsie');
	});

	test('same route hash links work more than once', async ({ page, clicknav, baseURL }) => {
		await page.goto('/routing/hashes/a');

		await clicknav('[href="#preload"]', { waitForURL: `${baseURL}/routing/hashes/a#preload` });

		await clicknav('[href="/routing/hashes/a"]', { waitForURL: `${baseURL}/routing/hashes/a` });
		await clicknav('[href="#preload"]', { waitForURL: `${baseURL}/routing/hashes/a#preload` });
	});

	test('does not rerun load on calls to duplicate preload hash route', async ({ app, page }) => {
		await page.goto('/routing/a');

		await app.preloadData('/routing/preloading/hash-route#please-dont-show-me');
		await app.preloadData('/routing/preloading/hash-route#please-dont-show-me');
		await app.goto('/routing/preloading/hash-route#please-dont-show-me');
		await expect(page.locator('p')).toHaveText('Loaded 1 times.');
	});

	test('does not rerun load on calls to different preload hash route', async ({ app, page }) => {
		await page.goto('/routing/a');

		await app.preloadData('/routing/preloading/hash-route#please-dont-show-me');
		await app.preloadData('/routing/preloading/hash-route#please-dont-show-me-jr');
		await app.goto('/routing/preloading/hash-route#please-dont-show-me');
		await expect(page.locator('p')).toHaveText('Loaded 1 times.');
	});

	test('does rerun load when preload errored', async ({ app, page }) => {
		await page.goto('/routing/a');

		await app.preloadData('/routing/preloading/preload-error');
		await app.goto('/routing/preloading/preload-error');
		await expect(page.locator('p')).toHaveText('hello');
	});

	test('preloads errors', async ({ page }) => {
		await page.goto('/routing/preloading/error');

		await expect(page.locator('p')).toHaveText('undefined undefined undefined');

		page.locator('button', { hasText: '404' }).click();
		await expect(page.locator('p')).toHaveText('error 404 Not found');

		page.locator('button', { hasText: '500' }).click();
		await expect(page.locator('p')).toHaveText('error 500 Oopsie (500 Internal Error)');
	});
});

test.describe('Routing', () => {
	test('navigates after reloading and going back when sessionStorage is unavailable', async ({
		page,
		clicknav
	}) => {
		// e.g. Firefox with cookies disabled
		await page.addInitScript(() => {
			Object.defineProperty(window, 'sessionStorage', {
				get() {
					throw new DOMException('The operation is insecure.', 'SecurityError');
				}
			});
		});

		await page.goto('/routing');
		await clicknav('a[href="/routing/a"]');
		await page.reload();

		await page.goBack();
		await expect(page.locator('h1')).toHaveText('Great success!');

		await page.click('a[href="/routing/a"]');
		await expect(page.locator('h1')).toHaveText('a');
	});

	test('navigates to a new page without reloading', async ({ app, page, clicknav }) => {
		await page.goto('/routing');

		await app.preloadData('/routing/a').catch((e) => {
			// from error handler tests; ignore
			if (!e.message.includes('Crashing now')) throw e;
		});

		/** @type {string[]} */
		const requests = [];
		page.on('request', (r) => requests.push(r.url()));

		await clicknav('a[href="/routing/a"]');
		expect(await page.textContent('h1')).toBe('a');

		expect(requests.filter((url) => !url.endsWith('/favicon.png'))).toEqual([]);
	});

	test('navigates programmatically', async ({ page, app }) => {
		await page.goto('/routing/a');
		await app.goto('/routing/b');
		expect(await page.textContent('h1')).toBe('b');
	});

	test('page.url.hash is correctly set on page load', async ({ page }) => {
		await page.goto('/routing/hashes/pagestate#target');
		expect(await page.textContent('#window-hash')).toBe('#target');
		expect(await page.textContent('#page-url-hash')).toBe('#target');
	});

	test('page.url.hash is correctly set on navigation', async ({ page, clicknav }) => {
		await page.goto('/routing/hashes/pagestate');
		await expect(page.locator('#window-hash')).toHaveText('');
		await expect(page.locator('#page-url-hash')).toHaveText('');
		await clicknav('[href="#target"]');
		await expect(page.locator('#window-hash')).toHaveText('#target');
		await expect(page.locator('#page-url-hash')).toHaveText('#target');
		await clicknav('[href="/routing/hashes/pagestate"]');
		await expect(page.locator('#window-hash')).toHaveText('#target'); // hashchange doesn't fire for these
		await expect(page.locator('#page-url-hash')).toHaveText('');
		await page.goBack();
		await expect(page.locator('#window-hash')).toHaveText('#target');
		await expect(page.locator('#page-url-hash')).toHaveText('#target');
	});

	test('clicking on a hash link focuses the associated element', async ({ page }) => {
		await page.goto('/routing/hashes/focus');
		await page.locator('a[href="#example"]').click();
		await expect(page.getByRole('textbox')).toBeFocused();
		// check it still works when the hash is already present in the URL
		await page.locator('a[href="#example"]').click();
		await expect(page.getByRole('textbox')).toBeFocused();
	});

	test('backwards navigation works after clicking a hash link with data-sveltekit-reload', async ({
		page,
		clicknav,
		baseURL
	}) => {
		await page.goto('/data-sveltekit/reload/hash');
		await clicknav('a[href="#example"]', {
			waitForURL: `${baseURL}/data-sveltekit/reload/hash#example`
		});
		await clicknav('a[href="/data-sveltekit/reload/hash/new"]', {
			waitForURL: `${baseURL}/data-sveltekit/reload/hash/new`
		});
		await page.goBack();
		await page.waitForURL(`${baseURL}/data-sveltekit/reload/hash#example`);
		await expect(page.getByRole('textbox')).toBeVisible();
	});

	test('sequential focus navigation starting point is set correctly on navigation', async ({
		page,
		browserName
	}) => {
		const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
		await page.goto('/routing/focus');
		await page.locator('[href="/routing/focus/a#p"]').click();
		await page.waitForURL('**/routing/focus/a#p');
		await expect(page.locator('body')).toBeFocused();
		await page.keyboard.press(tab);
		await expect(page.locator('#button3')).toBeFocused();
	});

	test('back button returns to previous route when previous route was navigated to via hash anchor', async ({
		page,
		clicknav,
		baseURL
	}) => {
		await page.goto('/routing/hashes/a');

		await page.locator('[href="#hash-target"]').click();
		await page.waitForURL(`${baseURL}/routing/hashes/a#hash-target`);

		await clicknav('[href="/routing/hashes/b"]');
		await expect(page.locator('h1')).toHaveText('b');
		await page.goBack();
		await expect(page.locator('h1')).toHaveText('a');
	});

	test('replaces state if the data-sveltekit-replacestate router option is specified for the hash link', async ({
		page,
		clicknav,
		baseURL
	}) => {
		await page.goto('/routing/hashes/a');

		await clicknav('[href="#hash-target"]', {
			waitForURL: `${baseURL}/routing/hashes/a#hash-target`
		});

		await clicknav('[href="#replace-state"]', {
			waitForURL: `${baseURL}/routing/hashes/a#replace-state`
		});

		await page.goBack();
		await page.waitForURL(`${baseURL}/routing/hashes/a`);
	});

	test('navigating to a hash link works when base element is present', async ({
		page,
		clicknav,
		baseURL
	}) => {
		await page.goto('/routing/hashes/base');

		await clicknav('#navigate');

		await expect(page.locator('p')).toHaveText('X');
		expect(page.url()).toBe(`${baseURL}/routing/hashes/base/a#x`);
	});

	test('does not normalize external path', async ({ page, start_server }) => {
		const html_ok = '<html><head></head><body>ok</body></html>';
		const { port } = await start_server((_req, res) => {
			res.end(html_ok);
		});

		await page.goto(`/routing/slashes?port=${port}`);
		await page.locator(`a[href="http://localhost:${port}/with-slash/"]`).click();
		expect(await page.content()).toBe(html_ok);
		expect(page.url()).toBe(`http://localhost:${port}/with-slash/`);
	});

	test('ignores popstate events from outside the router', async ({ page }) => {
		await page.goto('/routing/external-popstate');
		expect(await page.textContent('h1')).toBe('hello');

		await page.locator('button').click();
		expect(await page.textContent('h1')).toBe('hello');

		await page.goBack();
		expect(await page.textContent('h1')).toBe('hello');

		await page.goForward();
		expect(await page.textContent('h1')).toBe('hello');
	});

	test('recognizes clicks outside the app target', async ({ page }) => {
		await page.goto('/routing/link-outside-app-target/source');

		await page.locator('[href="/routing/link-outside-app-target/target"]').click();
		await expect(page.locator('h1')).toHaveText('target: 1');
	});

	test('responds to <form method="GET"> submission without reload', async ({ page }) => {
		// wait until load to ensure that all in-flight requests are completed before
		// we start watching requests
		await page.goto('/routing/form-get', { waitUntil: 'load' });

		await expect(page.locator('h1')).toHaveText('...');
		await expect(page.locator('h2')).toHaveText('enter');
		await expect(page.locator('h3')).toHaveText('...');

		/** @type {string[]} */
		const requests = [];
		page.on('request', (request) => {
			const url = request.url();
			// Headless Chrome re-requests the favicon.png on every URL change
			if (url.endsWith('/favicon.png')) return;
			requests.push(url);
		});

		await page.locator('input').fill('updated');
		await page.locator('button').click();

		// Filter out server-side route resolution request
		await expect(page.locator('h1')).toHaveText('updated');
		await expect(page.locator('h2')).toHaveText('form');
		await expect(page.locator('h3')).toHaveText('bar');
		expect(requests.filter((r) => !r.includes('__route.js'))).toEqual([]);
	});

	test('responds to <form target="_blank"> submission with new tab', async ({ page }) => {
		await page.goto('/routing/form-target-blank');

		let tabs = page.context().pages();
		expect(tabs.length === 1);

		await page.locator('button', { hasText: 'Inside form' }).click();

		tabs = page.context().pages();
		expect(tabs.length > 1);
	});

	test('responds to <button formtarget="_blank" submission with new tab', async ({ page }) => {
		await page.goto('/routing/form-target-blank');

		let tabs = page.context().pages();
		expect(tabs.length === 1);

		await page.locator('button', { hasText: 'Outside form' }).click();

		tabs = page.context().pages();
		expect(tabs.length > 1);
	});

	test('ignores links with no href', async ({ page }) => {
		await page.goto('/routing/missing-href');
		const selector = '[data-testid="count"]';

		expect(await page.textContent(selector)).toBe('count: 1');

		await page.locator(selector).click();
		expect(await page.textContent(selector)).toBe('count: 1');
	});

	test('trailing slash redirect', async ({ page, clicknav }) => {
		await page.goto('/routing/trailing-slash');

		await clicknav('a[href="/routing/trailing-slash/always"]');
		expect(new URL(page.url()).pathname).toBe('/routing/trailing-slash/always/');
		await expect(page.locator('p')).toHaveText('/routing/trailing-slash/always/');

		await clicknav('a[href="/routing/trailing-slash/never/"]');
		expect(new URL(page.url()).pathname).toBe('/routing/trailing-slash/never');
		await expect(page.locator('p')).toHaveText('/routing/trailing-slash/never');

		await clicknav('a[href="/routing/trailing-slash/ignore/"]');
		expect(new URL(page.url()).pathname).toBe('/routing/trailing-slash/ignore/');
		await expect(page.locator('p')).toHaveText('/routing/trailing-slash/ignore/');
	});

	test('trailing slash redirect works when navigating from root page', async ({
		page,
		clicknav
	}) => {
		await page.goto('/');
		await clicknav('a[href="/routing/trailing-slash/never/"]');
		expect(new URL(page.url()).pathname).toBe('/routing/trailing-slash/never');
		await expect(page.locator('p')).toHaveText('/routing/trailing-slash/never');
	});
});

test.describe('Shadow DOM', () => {
	test('client router captures anchors in shadow dom', async ({ app, page, clicknav }) => {
		await page.goto('/routing/shadow-dom');

		await app.preloadData('/routing/a').catch((e) => {
			// from error handler tests; ignore
			if (!e.message.includes('Crashing now')) throw e;
		});

		/** @type {string[]} */
		const requests = [];
		page.on('request', (r) => requests.push(r.url()));

		await clicknav('div[id="clickme"]');
		expect(await page.textContent('h1')).toBe('a');

		expect(requests.filter((url) => !url.endsWith('/favicon.png'))).toEqual([]);
	});
});

test.describe('cookies', () => {
	test('etag forwards cookies', async ({ page }) => {
		await page.goto('/cookies/forwarded-in-etag');
		await expect(page.locator('p')).toHaveText('foo=bar');
		await page.locator('button').click();
		await expect(page.locator('p')).toHaveText('foo=bar');
	});

	test('etag forwards multiple cookies', async ({ page }) => {
		await page.goto('/cookies/forwarded-in-etag-multiple');
		await expect(page.locator('p')).toHaveText('one=1; three=3; two=2');
		await page.locator('button').click();
		await expect(page.locator('p')).toHaveText('one=1; three=3; two=2');
	});

	test("fetch during SSR doesn't un- and re-escape cookies", async ({ page }) => {
		await page.goto('/cookies/collect-without-re-escaping');
		await expect(page.locator('p')).toHaveText('cookie-special-characters="foo"');
	});
});

test.describe('Interactivity', () => {
	test('click events on removed elements are ignored', async ({ page }) => {
		let errored = false;

		page.on('pageerror', (err) => {
			console.error(err);
			errored = true;
		});

		await page.goto('/interactivity/toggle-element');
		expect(await page.textContent('button')).toBe('remove');

		await page.locator('button').click();
		expect(await page.textContent('button')).toBe('add');
		expect(await page.textContent('a')).toBe('add');

		await page.locator('a').filter({ hasText: 'add' }).click();
		expect(await page.textContent('a')).toBe('remove');

		expect(errored).toBe(false);
	});
});

test.describe('Load', () => {
	if (process.env.DEV) {
		test('using window.fetch does not cause false-positive warning', async ({ page }) => {
			/** @type {string[]} */
			const warnings = [];
			page.on('console', (msg) => {
				if (msg.type() === 'warning') {
					warnings.push(msg.text());
				}
			});

			await page.goto('/load/window-fetch/outside-load');
			expect(await page.textContent('h1')).toBe('42');

			expect(warnings.join('\n')).not.toContainKitDiagnostic('window_fetch_in_load');
		});

		test('awaiting a remote query in load does not cause a warning', async ({ page, app }) => {
			/** @type {string[]} */
			const warnings = [];
			page.on('console', (msg) => {
				if (msg.type() === 'warning') {
					warnings.push(msg.text());
				}
			});

			await page.goto('/load/window-fetch/correct');
			await app.goto('/load/window-fetch/remote-query');
			expect(await page.textContent('h1')).toBe('42');

			expect(warnings.join('\n')).not.toContainKitDiagnostic('window_fetch_in_load');
		});
	}
});

test.describe('preloadCode', () => {
	test('can be called during initial load (#13297)', async ({ page }) => {
		// the thrown error is caught by the load machinery and surfaces as a console
		// error (not an uncaught pageerror), so capture console output to detect it
		/** @type {string[]} */
		const errors = [];
		page.on('console', (msg) => {
			if (msg.type() === 'error') errors.push(msg.text());
		});

		await page.goto('/preload-code-on-load');

		await expect(page.locator('h1')).toHaveText('preload code on load');
		expect(errors.filter((e) => e.includes('Invalid base URL'))).toEqual([]);
	});
});
