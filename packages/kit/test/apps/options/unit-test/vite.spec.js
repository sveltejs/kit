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

test('does not stack global fetch wrappers when Vite restarts', { timeout }, async () => {
	const server = await createServer({
		root: cwd,
		configFile: path.join(cwd, 'vite.custom.config.js'),
		logLevel: 'silent'
	});

	try {
		await server.listen();
		const initial = globalThis.fetch;
		await server.restart();
		expect(globalThis.fetch).toBe(initial);

		// Instrumentation can wrap fetch before the SSR runtime loads. Keep it
		// across module invalidations, but not across server restarts.
		const url = `${server.resolvedUrls?.local[0]}`;
		let calls = 0;
		for (let i = 0; i < 2; i++) {
			if (i) server.environments.ssr.moduleGraph.invalidateAll();
			globalThis.fetch = new Proxy(globalThis.fetch, {
				apply(target, self, args) {
					if (args[0] === 'data:,test') calls++;
					return Reflect.apply(target, self, args);
				}
			});
			const response = await fetch(url);
			expect(response.status).toBe(200);
			await fetch('data:,test');
			expect(calls).toBe(i + 1);
		}

		await server.restart();
		expect(globalThis.fetch).toBe(initial);
		expect(() => fetch('/relative')).toThrow('event.fetch');
	} finally {
		await server.close();
	}
});

test('does not stack fetch patches from hooks when Vite restarts', { timeout }, async () => {
	const original = globalThis.fetch;
	const globals = /** @type {{ hook_fetch_calls?: number }} */ (globalThis);

	const server = await createServer({
		root: cwd,
		configFile: path.join(cwd, 'vite.custom.config.js'),
		logLevel: 'silent',
		plugins: [
			{
				name: 'patch-fetch-in-hooks',
				transform(code, id) {
					if (!id.endsWith('/source/hooks.server.js')) return;

					return `${code}
						const original_fetch = globalThis.fetch;
						globalThis.fetch = (...args) => {
							globalThis.hook_fetch_calls++;
							return original_fetch(...args);
						};`;
				}
			}
		]
	});

	try {
		await server.listen();

		const calls = [];
		for (let i = 0; i < 4; i++) {
			if (i) await server.restart();

			// load the hooks, which happens on the first request
			const response = await fetch(`${server.resolvedUrls?.local[0]}`);
			expect(response.status).toBe(200);

			globals.hook_fetch_calls = 0;
			await fetch('data:,test');
			calls.push(globals.hook_fetch_calls);
		}

		expect(calls).toEqual([1, 1, 1, 1]);
	} finally {
		await server.close();
		globalThis.fetch = original;
		delete globals.hook_fetch_calls;
	}
});

test(
	'keeps instrumentation that only patches fetch once when Vite restarts',
	{ timeout },
	async () => {
		const original = globalThis.fetch;

		const server = await createServer({
			root: cwd,
			configFile: path.join(cwd, 'vite.custom.config.js'),
			logLevel: 'silent'
		});

		try {
			await server.listen();

			let calls = 0;
			const dev_fetch = globalThis.fetch;
			globalThis.fetch = (...args) => {
				if (args[0] === 'data:,test') calls++;
				return dev_fetch(...args);
			};

			for (let i = 0; i < 3; i++) {
				if (i) await server.restart();

				// load the runtime, which happens on the first request
				const response = await fetch(`${server.resolvedUrls?.local[0]}`);
				expect(response.status).toBe(200);

				await fetch('data:,test');
				expect(calls).toBe(i + 1);
			}
		} finally {
			await server.close();
			globalThis.fetch = original;
		}
	}
);
