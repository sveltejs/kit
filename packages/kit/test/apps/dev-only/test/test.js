import { expect } from '../../../playwright-matchers.js';
import { test } from '../../../utils.js';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

/** @typedef {import('@playwright/test').Response} Response */

test.describe.serial('Illegal imports', () => {
	test.skip(({ javaScriptEnabled }) => !process.env.DEV || !javaScriptEnabled);

	for (const [location, module] of [
		['directory', '#lib/server/location.remote.js'],
		['filename', '#lib/location.server.remote.js']
	]) {
		test(`remote modules in a server-only ${location} report how to fix their location`, async ({
			page
		}) => {
			await page.goto(`/illegal-imports/remote-${location}`, { wait_for_started: false });
			const message = page.locator('vite-error-overlay .message-body');
			await expect(message).toBeVisible();
			expect(await message.innerText()).toContainKitDiagnostic('remote_module_server_only', {
				contains: [module]
			});
		});
	}

	test('$app/env/private is not importable from the client', async ({ page }) => {
		await page.goto('/illegal-imports/env/private', {
			wait_for_started: false
		});
		expect(await page.textContent('.message-body')).toBe(`server_only_import
Cannot import \`$app/env/private\` into code that runs in the browser, as this could leak sensitive information.

 src/routes/illegal-imports/env/private/+page.svelte imports
  $app/env/private

If you're only using the import as a type, change it to \`import type\`.
https://svelte.dev/e/kit/server_only_import`);
	});

	test('$app/server module is not importable from the client', async ({ page }) => {
		await page.goto('/illegal-imports/app-server', {
			wait_for_started: false
		});
		expect(await page.textContent('.message-body')).toBe(`server_only_import
Cannot import \`$app/server\` into code that runs in the browser, as this could leak sensitive information.

 src/routes/illegal-imports/app-server/+page.svelte imports
  $app/server

If you're only using the import as a type, change it to \`import type\`.
https://svelte.dev/e/kit/server_only_import`);
	});

	test('server-only module is not importable from the client', async ({ page }) => {
		await page.goto('/illegal-imports/server-only-modules/static-import', {
			wait_for_started: false
		});
		expect(await page.textContent('.message-body')).toBe(`server_only_import
Cannot import \`src/routes/illegal-imports/server-only-modules/illegal.server.js\` into code that runs in the browser, as this could leak sensitive information.

 src/routes/illegal-imports/server-only-modules/static-import/+page.svelte imports
  src/routes/illegal-imports/server-only-modules/static-import/foo.js imports
   src/routes/illegal-imports/server-only-modules/illegal.server.js

If you're only using the import as a type, change it to \`import type\`.
https://svelte.dev/e/kit/server_only_import`);
	});

	test('server-only import errors only mention current imports', async ({ page }) => {
		const dir = 'src/routes/illegal-imports/server-only-modules';
		const file = `${dir}/static-import/+page.svelte`;
		const contents = fs.readFileSync(file, 'utf-8');

		/** @param {string} chain */
		const expect_chain = (chain) =>
			expect(async () => {
				await page.goto(`/${dir.slice('src/routes/'.length)}/static-import`, {
					wait_for_started: false
				});
				expect(await page.textContent('.message-body', { timeout: 2000 })).toContain(chain);
			}).toPass();

		try {
			fs.writeFileSync(file, contents.replace('./foo', '../illegal.server.js'));
			await expect_chain(` ${file} imports\n  ${dir}/illegal.server.js`);
		} finally {
			fs.writeFileSync(file, contents);
		}

		await expect_chain(` ${file} imports\n  ${dir}/static-import/foo.js imports\n`);
	});

	test('server-only import errors ignore the old imports of an edited module', async ({ page }) => {
		const dir = 'src/routes/illegal-imports/edited-importer';
		const file = `${dir}/a/+page.js`;
		const contents = fs.readFileSync(file, 'utf-8');

		await page.goto('/illegal-imports/edited-importer/a', { wait_for_started: false });
		await expect(page.locator('.message-body')).toContainText(`${dir}/shared.server.js`);

		// leave the page, because Vite updates the imports of a module when it's requested again
		await page.goto('about:blank', { wait_for_started: false });

		try {
			fs.writeFileSync(file, '');

			await expect(async () => {
				await page.goto('/illegal-imports/edited-importer/b', { wait_for_started: false });
				expect(await page.textContent('.message-body', { timeout: 2000 })).toContain(
					` ${dir}/b/+page.js imports\n  ${dir}/shared.server.js`
				);
			}).toPass();
		} finally {
			fs.writeFileSync(file, contents);
		}
	});

	test('server-only import errors ignore a web worker that is no longer used', async ({ page }) => {
		const dir = 'src/routes/illegal-imports/edited-importer/worker';
		const file = `${dir}/+page.svelte`;
		const contents = fs.readFileSync(file, 'utf-8');

		await page.goto('/illegal-imports/edited-importer/worker', { wait_for_started: false });
		await expect(page.locator('.message-body')).toContainText(`${dir}/old-worker.js`);

		try {
			fs.writeFileSync(
				file,
				"<script>import Worker from './worker.js?worker'; $effect(() => { new Worker(); });</script>"
			);

			await expect(async () => {
				await page.goto('/illegal-imports/edited-importer/worker', { wait_for_started: false });
				expect(await page.textContent('.message-body', { timeout: 2000 })).toContain(
					` ${dir}/+page.svelte imports\n  ${dir}/worker.js imports\n   ${dir}/secret.server.js`
				);
			}).toPass();
		} finally {
			fs.writeFileSync(file, contents);
		}
	});

	test('server-only folder is not importable from the client (relative import, nested server dir)', async ({
		page
	}) => {
		await page.goto('/illegal-imports/server-only-folder/relative-nested', {
			wait_for_started: false
		});
		expect(await page.textContent('.message-body')).toBe(`server_only_import
Cannot import \`#lib/nested/server/private.js\` into code that runs in the browser, as this could leak sensitive information.

 src/routes/illegal-imports/server-only-folder/relative-nested/+page.svelte imports
  #lib/nested/server/private.js

If you're only using the import as a type, change it to \`import type\`.
https://svelte.dev/e/kit/server_only_import`);
	});

	test('server-only folder is not importable from the client (path import, lib top level)', async ({
		page
	}) => {
		await page.goto('/illegal-imports/server-only-folder/path-top-level', {
			wait_for_started: false
		});
		expect(await page.textContent('.message-body')).toBe(`server_only_import
Cannot import \`#lib/server/blah/private.js\` into code that runs in the browser, as this could leak sensitive information.

 src/routes/illegal-imports/server-only-folder/path-top-level/+page.svelte imports
  #lib/server/blah/private.js

If you're only using the import as a type, change it to \`import type\`.
https://svelte.dev/e/kit/server_only_import`);
	});
});

test.describe('Vite', () => {
	test.skip(({ javaScriptEnabled }) => !process.env.DEV || !javaScriptEnabled);

	test('optimizes +page.svelte dependencies', async ({ page }) => {
		await page.goto('/');
		await page.getByText('hello world!').waitFor();

		const manifest_path = path.join(
			import.meta.dirname,
			'../node_modules/.vite/deps/_metadata.json'
		);
		const manifest = JSON.parse(fs.readFileSync(manifest_path, 'utf-8'));

		expect(manifest).toHaveProperty('optimized.e2e-test-dep-page-svelte');
	});

	test('optimizes +page.js dependencies', async ({ page }) => {
		await page.goto('/');
		await page.getByText('hello world!').waitFor();

		const manifest_path = path.join(
			import.meta.dirname,
			'../node_modules/.vite/deps/_metadata.json'
		);
		const manifest = JSON.parse(fs.readFileSync(manifest_path, 'utf-8'));

		expect(manifest).toHaveProperty('optimized.e2e-test-dep-page-universal');
	});

	test('skips optimizing +page.server.js dependencies', async ({ page }) => {
		await page.goto('/');
		await page.getByText('hello world!').waitFor();

		const manifest_path = path.join(
			import.meta.dirname,
			'../node_modules/.vite/deps/_metadata.json'
		);
		const manifest = JSON.parse(fs.readFileSync(manifest_path, 'utf-8'));

		expect(manifest).not.toHaveProperty('optimized.e2e-test-dep-page-server');
	});

	test('optimizes +layout.svelte dependencies', async ({ page }) => {
		await page.goto('/');
		await page.getByText('hello world!').waitFor();

		const manifest_path = path.join(
			import.meta.dirname,
			'../node_modules/.vite/deps/_metadata.json'
		);
		const manifest = JSON.parse(fs.readFileSync(manifest_path, 'utf-8'));

		expect(manifest).toHaveProperty('optimized.e2e-test-dep-layout-svelte');
	});

	test('optimizes +layout.js dependencies', async ({ page }) => {
		await page.goto('/');
		await page.getByText('hello world!').waitFor();

		const manifest_path = path.join(
			import.meta.dirname,
			'../node_modules/.vite/deps/_metadata.json'
		);
		const manifest = JSON.parse(fs.readFileSync(manifest_path, 'utf-8'));

		expect(manifest).toHaveProperty('optimized.e2e-test-dep-layout-universal');
	});

	test('skips optimizing +layout.server.js dependencies', async ({ page }) => {
		await page.goto('/');
		await page.getByText('hello world!').waitFor();

		const manifest_path = path.join(
			import.meta.dirname,
			'../node_modules/.vite/deps/_metadata.json'
		);
		const manifest = JSON.parse(fs.readFileSync(manifest_path, 'utf-8'));

		expect(manifest).not.toHaveProperty('optimized.e2e-test-dep-layout-server');
	});

	test('optimizes +error.svelte dependencies', async ({ page }) => {
		await page.goto('/');
		await page.getByText('hello world!').waitFor();

		const manifest_path = path.join(
			import.meta.dirname,
			'../node_modules/.vite/deps/_metadata.json'
		);
		const manifest = JSON.parse(fs.readFileSync(manifest_path, 'utf-8'));

		expect(manifest).toHaveProperty('optimized.e2e-test-dep-error');
	});

	test('optimizes hooks.client.js dependencies', async ({ page }) => {
		await page.goto('/');
		await page.getByText('hello world!').waitFor();

		const manifest_path = path.join(
			import.meta.dirname,
			'../node_modules/.vite/deps/_metadata.json'
		);
		const manifest = JSON.parse(fs.readFileSync(manifest_path, 'utf-8'));

		expect(manifest).toHaveProperty('optimized.e2e-test-dep-hooks-client');
	});

	test('optimizes hooks.js dependencies', async ({ page }) => {
		await page.goto('/');
		await page.getByText('hello world!').waitFor();

		const manifest_path = path.join(
			import.meta.dirname,
			'../node_modules/.vite/deps/_metadata.json'
		);
		const manifest = JSON.parse(fs.readFileSync(manifest_path, 'utf-8'));

		expect(manifest).toHaveProperty('optimized.e2e-test-dep-hooks');
	});

	test('does not serve generated modules with private env vars', async ({ request }) => {
		await request.get('/');

		const response = await request.get('/.svelte-kit/generated/dev/env/config.js?raw');
		expect(response.status()).toBe(403);
	});

	test('does not serve files that Vite denies by default', async ({ request }) => {
		const response = await request.get('/src/lib/test.pem');
		expect(response.status()).toBe(403);
	});
});

test.describe('request abort', () => {
	test.skip(({ javaScriptEnabled }) => !process.env.DEV || !javaScriptEnabled);

	test('request.signal fires abort event', async ({ page }) => {
		await page.goto('/request-abort');
		// the abort + subsequent fetch can take longer than a fixed timeout on slow CI,
		// so use an auto-retrying assertion instead of `waitForTimeout`
		await expect(page.locator('pre')).toHaveText('{"aborted":true}');
	});
});

test.describe('Remote functions', () => {
	test.skip(({ javaScriptEnabled }) => !process.env.DEV || !javaScriptEnabled);

	test('exports that are not remote functions report a helpful error', async ({ request }) => {
		const response = await request.get('/remote/invalid-export');
		expect(response.status()).toBe(500);
		expect(await response.text()).toContain('remote_module_invalid_export');
	});
});

test.describe('Vite DevTools', () => {
	test.skip(({ javaScriptEnabled }) => !process.env.DEV || !javaScriptEnabled);

	test('adds the in-page dock', async ({ page }) => {
		await page.goto('/');
		await expect(page.locator('devframes-dock-embedded')).toBeAttached();
	});
});
