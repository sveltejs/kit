import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { expect } from '@playwright/test';
import { test } from '../../../utils.js';

/** @typedef {import('@playwright/test').Response} Response */

test.describe.configure({ mode: 'parallel' });

test.describe("bundleStrategy: 'inline'", () => {
	test.skip(({ javaScriptEnabled }) => !javaScriptEnabled || !!process.env.DEV);

	const client = fileURLToPath(new URL('../.svelte-kit/output/client', import.meta.url));

	test('serialization works with streaming', async ({ page }) => {
		await page.goto('/serialization-stream');
		await expect(page.locator('h1', { hasText: 'It works!' })).toBeVisible();
	});

	test('does not emit the inlined bundle and stylesheet files', () => {
		const files = fs.readdirSync(`${client}/_app/immutable`, { recursive: true });
		expect(files.some((file) => file.includes('bundle.'))).toBe(false);
		expect(files.some((file) => file.includes('style.'))).toBe(false);
	});

	test('inlines the stylesheet in a watched build', () => {
		const cwd = fileURLToPath(new URL('..', import.meta.url));
		const { status } = spawnSync(
			'pnpm',
			['vite', 'build', '--watch', '--config', 'vite.watch.config.js'],
			{ cwd, timeout: 30_000 }
		);
		expect(status).toBe(0);

		const html = fs.readFileSync(`${cwd}/.svelte-kit/watch/index.html`, 'utf-8');
		expect(/<style>\s*h1\s*\{/.test(html)).toBe(true);
		expect(html.includes('rel="stylesheet"')).toBe(false);
	});

	test('omits inlined files from the service worker build list', () => {
		const content = fs.readFileSync(`${client}/service-worker.js`, 'utf-8');
		expect(content).not.toMatch(/immutable\/(?:bundle|assets\/style)/);
	});

	test('emits a sourcemap that includes the user service worker', () => {
		/** @type {{ sources: string[] }} */
		const map = JSON.parse(fs.readFileSync(`${client}/service-worker.js.map`, 'utf-8'));
		expect(map.sources.some((source) => source.endsWith('src/service-worker.js'))).toBe(true);
	});

	test('omits inlined files from the page manifest', async ({ page }) => {
		await page.goto('/app-manifest');
		expect(await page.textContent('pre')).not.toMatch(/immutable\/(?:bundle|assets\/style)/);
	});

	test('still emits version.json', () => {
		expect(fs.existsSync(`${client}/_app/version.json`)).toBe(true);
	});

	test('does not send x-sveltekit-version header when checks are disabled', async ({ request }) => {
		const response = await request.get('/serialization-stream/__data.json');
		expect(response.headers()['x-sveltekit-version']).toBeUndefined();
	});
});
