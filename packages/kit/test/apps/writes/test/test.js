import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { test } from '../../../utils.js';

/** @typedef {import('@playwright/test').Response} Response */

test.describe.configure({ mode: 'serial' });

test.describe('Filesystem updates', () => {
	if (process.env.DEV) {
		test('New route is immediately available in dev', async ({ page }) => {
			await page.goto('/new-route');

			// hash the filename so that it won't conflict with
			// future test file that has the same name
			const route = 'zzzz' + Date.now();
			const content = 'Hello new route';
			const filepath = path.join(
				import.meta.dirname,
				`../src/routes/new-route/${route}/+page.svelte`
			);
			const dir = path.dirname(filepath);

			try {
				fs.mkdirSync(dir);
				fs.writeFileSync(filepath, `<h1>${content}</h1>`);
				await page.waitForTimeout(500); // this is the rare time we actually need waitForTimeout; we have no visibility into whether the module graph has been invalidated
				await page.goto(`/new-route/${route}`);

				expect(await page.textContent('h1')).toBe(content);
			} finally {
				fs.rmSync(dir, { recursive: true });
			}
		});
	}

	test('Components are not double-mounted', async ({ page, javaScriptEnabled }) => {
		// js-only: the file on disk is shared with the parallel no-js project, whose
		// writes would trigger HMR updates that remount the component mid-assertion
		test.skip(!javaScriptEnabled);

		const file = fileURLToPath(new URL('../src/routes/double-mount/+page.svelte', import.meta.url));
		const contents = fs.readFileSync(file, 'utf-8');

		const mounted = 1;

		try {
			// we write to the file, to trigger HMR invalidation
			fs.writeFileSync(file, contents.replace(/PLACEHOLDER:\d+/, `PLACEHOLDER:${Date.now()}`));
			await page.goto('/double-mount');
			expect(await page.textContent('h1')).toBe(`mounted: ${mounted}`);
			await page.click('button');
			await page.waitForTimeout(100);
			expect(await page.textContent('h1')).toBe(`mounted: ${mounted}`);
		} finally {
			fs.writeFileSync(file, contents.replace(/PLACEHOLDER:\d+/, 'PLACEHOLDER:0'));
		}
	});

	test('Universal node is updated when page options change', async ({
		page,
		javaScriptEnabled,
		get_computed_style
	}) => {
		test.skip(!process.env.DEV || !javaScriptEnabled);

		const file = fileURLToPath(new URL('../src/routes/universal/+page.js', import.meta.url));
		const contents = fs.readFileSync(file, 'utf-8');

		try {
			fs.writeFileSync(file, contents.replace(/export const ssr = false;\n/, ''));
			// the file write invalidates the module graph asynchronously, so retry the
			// navigation until the dev server picks up the change and SSR fails (rather
			// than racing a fixed `waitForTimeout` against Vite's invalidation)
			await expect(async () => {
				await page.goto('/universal', { wait_for_started: false });
				await expect(page.locator('h1')).toHaveText('Internal Error', { timeout: 1000 });
			}).toPass();
			expect(await get_computed_style('body', 'background-color')).not.toBe('rgb(255, 0, 0)');
		} finally {
			fs.writeFileSync(file, contents);
		}

		await page.waitForTimeout(500); // this is the rare time we actually need waitForTimeout; we have no visibility into whether the module graph has been invalidated
		// a reload is required because Vite HMR doesn't trigger if the page has never loaded successfully
		await page.reload();
		expect(await get_computed_style('body', 'background-color')).toBe('rgb(255, 0, 0)');

		try {
			fs.writeFileSync(file, contents.replace(/export const ssr = .*;/, 'export const ssr = !1;'));
			await page.waitForTimeout(500); // this is the rare time we actually need waitForTimeout; we have no visibility into whether the module graph has been invalidated
			expect(await get_computed_style('body', 'background-color')).not.toBe('rgb(255, 0, 0)');
			await expect(page.locator('h1')).toHaveText('Internal Error');
		} finally {
			fs.writeFileSync(file, contents.replace(/\\nexport const ssr = false;\\n/, ''));
		}
	});

	test('Universal node is updated when parent page options change', async ({
		page,
		javaScriptEnabled,
		get_computed_style
	}) => {
		test.skip(!process.env.DEV || !javaScriptEnabled);

		const file = fileURLToPath(
			new URL('../src/routes/universal/parent-changed/+layout.js', import.meta.url)
		);
		const contents = fs.readFileSync(file, 'utf-8');

		try {
			await page.goto('/universal/parent-changed');
			expect(await get_computed_style('body', 'background-color')).toBe('rgb(255, 0, 0)');

			fs.writeFileSync(file, contents.replace(/export const ssr = false;/, ''));
			await page.waitForTimeout(500); // this is the rare time we actually need waitForTimeout; we have no visibility into whether the module graph has been invalidated
			expect(await get_computed_style('body', 'background-color')).not.toBe('rgb(255, 0, 0)');
			await expect(page.locator('h1')).toHaveText('Internal Error');
		} finally {
			fs.writeFileSync(file, contents);
		}
	});

	test('Editing a server module does not reload unrelated modules', async ({
		request,
		javaScriptEnabled
	}) => {
		test.skip(!process.env.DEV || !javaScriptEnabled);

		const file = fileURLToPath(new URL('../src/routes/ssr-reload/value.js', import.meta.url));
		const contents = fs.readFileSync(file, 'utf-8');
		const get_state = async () => (await request.get('/ssr-reload/control')).json();

		const { id } = await get_state();

		// the page's `load` waits until we resume it, so this request straddles the edit
		const pending = request.get('/ssr-reload');
		await expect.poll(async () => (await get_state()).waiting).toBe(true);

		try {
			fs.writeFileSync(file, contents.replace('original', 'updated'));
			await expect.poll(async () => (await get_state()).value).toBe('updated');
			await request.post('/ssr-reload/control');

			expect((await pending).status()).toBe(200);
			expect((await get_state()).id).toBe(id);
		} finally {
			await request.post('/ssr-reload/control');
			fs.writeFileSync(file, contents);
		}
	});

	test('Adding a missing param matcher clears the route error', async ({
		request,
		javaScriptEnabled
	}) => {
		test.skip(!process.env.DEV || !javaScriptEnabled);

		const dir = path.join(import.meta.dirname, '../src/routes/[id=integer]');
		const file = path.join(import.meta.dirname, '../src/params.js');
		const helper = path.join(import.meta.dirname, '../src/definitions.js');
		const read = async () => (await request.get('/123')).text();

		try {
			fs.mkdirSync(dir);
			fs.writeFileSync(
				path.join(dir, '+server.js'),
				'export const GET = () => new Response("matched");'
			);
			await expect.poll(read).toContain('param_matcher_missing');

			fs.writeFileSync(file, 'export const params = {};');
			await expect.poll(read).toContain('params.js');

			fs.writeFileSync(
				file,
				`import { defineParams } from '@sveltejs/kit/params';
export const params = defineParams({ integer: Number });`
			);
			await expect.poll(read).toBe('matched');

			fs.writeFileSync(helper, 'export const definitions = {};');
			fs.writeFileSync(
				file,
				`import { defineParams } from '@sveltejs/kit/params';
import { definitions } from './definitions.js';
export const params = defineParams(definitions);`
			);
			await expect.poll(read).toContain('param_matcher_missing');

			fs.writeFileSync(helper, 'export const definitions = { integer: Number };');
			await expect.poll(read).toBe('matched');
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
			fs.rmSync(file, { force: true });
			fs.rmSync(helper, { force: true });
		}
	});

	test('An older matcher validation cannot undo a newer edit', async ({
		request,
		javaScriptEnabled
	}) => {
		test.skip(!process.env.DEV || !javaScriptEnabled);

		const dir = path.join(import.meta.dirname, '../src/routes/[id=integer]');
		const file = path.join(import.meta.dirname, '../src/params.js');
		const waiting = path.join(import.meta.dirname, 'waiting');
		const read = async () => (await request.get('/123')).text();

		try {
			fs.mkdirSync(dir);
			fs.writeFileSync(
				path.join(dir, '+server.js'),
				`export function GET() {
	globalThis.resume_params?.();
	delete globalThis.resume_params;
	return new Response('matched');
}`
			);
			await expect.poll(read).toContain('param_matcher_missing');

			// Hold the invalid module open until the first request with the valid matcher.
			fs.writeFileSync(
				file,
				`import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(waiting)}, '');
await new Promise(resolve => globalThis.resume_params = resolve);
export const params = {};`
			);
			await expect.poll(() => fs.existsSync(waiting)).toBe(true);

			fs.writeFileSync(
				file,
				`import { defineParams } from '@sveltejs/kit/params';
export const params = defineParams({ integer: Number });`
			);
			await expect.poll(read).toBe('matched');
			expect(await read()).toBe('matched');
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
			fs.rmSync(file, { force: true });
			fs.rmSync(waiting, { force: true });
		}
	});

	test('Server hooks can be added and removed', async ({ request, javaScriptEnabled }) => {
		test.skip(!process.env.DEV || !javaScriptEnabled);

		const file = fileURLToPath(new URL('../src/hooks.server.js', import.meta.url));
		const get_header = async () => (await request.get('/ssr-reload/control')).headers()['x-hooks'];

		try {
			fs.writeFileSync(
				file,
				`export async function handle({ event, resolve }) {
	const response = await resolve(event);
	response.headers.set('x-hooks', 'true');
	return response;
}
`
			);
			await expect.poll(get_header).toBe('true');
		} finally {
			fs.rmSync(file);
		}

		await expect.poll(get_header).toBeUndefined();
	});
});
