import { test, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createFilter, createServer, resolveConfig } from 'vite';
import { bullet_list } from '../../../../src/utils/format.js';

const timeout = 60_000;

const cwd = path.resolve(import.meta.dirname, '..');

test('ignores all outDir files except generated files', async () => {
	const config = await resolveConfig(
		{ configFile: path.join(cwd, 'vite.custom.config.js') },
		'serve'
	);
	const is_ignored = createFilter(config.server.watch.ignored);
	const out_dir = path.resolve(cwd, '.custom-out-dir').replaceAll('\\', '/');

	expect(is_ignored(`${out_dir}/tsconfig.json`)).toBe(true);
	expect(is_ignored(`${out_dir}/.svelte-check/tsconfig.json`)).toBe(true);
	expect(is_ignored(`${out_dir}/types/a/$types.d.ts`)).toBe(true);
	expect(is_ignored(`${out_dir}/generated`)).toBe(false);
	expect(is_ignored(`${out_dir}/generated/root.js`)).toBe(false);
	expect(is_ignored(`${out_dir}/generated/client/app.js`)).toBe(false);
});

test('generates the files a dependency scan reads before other plugins configure the dev server', async () => {
	const generated = path.join(cwd, '.custom-out-dir/generated/dev');
	const files = [
		path.join(cwd, 'node_modules/$app/tsconfig.json'),
		`${generated}/app-manifest.js`,
		`${generated}/server.js`,
		`${generated}/env/private/server.js`
	];

	fs.rmSync(generated, { recursive: true, force: true });
	fs.rmSync(files[0], { force: true });

	let missing = files;

	const server = await createServer({
		root: cwd,
		configFile: path.join(cwd, 'vite.custom.config.js'),
		logLevel: 'silent',
		plugins: [
			{
				name: 'scan-dependencies',
				enforce: 'pre',
				configureServer() {
					missing = files.filter((file) => !fs.existsSync(file));
				}
			}
		]
	});
	await server.close();

	expect(missing).toEqual([]);
});

test('no overridden options warning', { timeout }, () => {
	const result = spawnSync(
		'pnpm',
		['vitest', 'run', '--config', './vite.custom.config.js', '-t', 'noop'],
		{
			cwd,
			stdio: 'pipe',
			encoding: 'utf-8',
			timeout
		}
	);

	expect(result.error).toBeUndefined();
	expect(result.stderr).not.toContain('overridden by SvelteKit');
	expect(result.stderr).toBe('');
});

test('no transformIndexHtml warning for the Vitest browser loader', { timeout }, () => {
	const result = spawnSync(
		'pnpm',
		['vitest', 'run', '--config', './vite.custom.config.js', '-t', 'noop'],
		{
			cwd,
			env: { ...process.env, TEST_HTML_TRANSFORM_PLUGIN: 'vitest:browser:loader' },
			stdio: 'pipe',
			encoding: 'utf-8',
			timeout
		}
	);

	expect(result.error).toBeUndefined();
	expect(result.status).toBe(0);
	expect(result.stderr).not.toContain('transform_index_html_unsupported');
});

test('transformIndexHtml warning for app plugins', { timeout }, () => {
	const result = spawnSync(
		'pnpm',
		['vitest', 'run', '--config', './vite.custom.config.js', '-t', 'noop'],
		{
			cwd,
			env: { ...process.env, TEST_HTML_TRANSFORM_PLUGIN: 'app-html-transform' },
			stdio: 'pipe',
			encoding: 'utf-8',
			timeout
		}
	);

	expect(result.error).toBeUndefined();
	expect(result.status).toBe(0);
	expect(result.stderr).toContainKitDiagnostic('transform_index_html_unsupported', {
		contains: [bullet_list(['app-html-transform'])]
	});
});

test('serves a route created while the dev server starts', { timeout }, async () => {
	const dir = path.join(cwd, 'source/pages/created-during-startup');

	const server = await createServer({
		root: cwd,
		configFile: path.join(cwd, 'vite.custom.config.js'),
		logLevel: 'silent',
		plugins: [
			{
				name: 'create-route',
				configureServer() {
					fs.mkdirSync(dir, { recursive: true });
					fs.writeFileSync(`${dir}/+server.js`, "export const GET = () => new Response('ok');");
				}
			}
		]
	});

	try {
		await server.listen();

		// the file watcher does not report files created before it is ready
		const response = await fetch(`${server.resolvedUrls?.local[0]}/created-during-startup`);

		expect(response.status).toBe(200);
	} finally {
		await server.close();
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
