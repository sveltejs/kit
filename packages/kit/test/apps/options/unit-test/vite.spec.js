import { test, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
	createFilter,
	createServer,
	createServerHotChannel,
	createServerModuleRunner,
	DevEnvironment,
	loadEnv,
	resolveConfig
} from 'vite';
import { bullet_list } from '../../../../src/utils/format.js';

const timeout = 60_000;

const cwd = path.resolve(import.meta.dirname, '..');

test('the SSR environment can render pages with its own module runner', { timeout }, async () => {
	const env = loadEnv('development', path.join(cwd, 'env-dir'), '');
	const vite = await createServer({
		root: cwd,
		configFile: path.join(cwd, 'vite.custom.config.js'),
		logLevel: 'silent',
		environments: {
			ssr: {
				dev: {
					createEnvironment: (name, config) =>
						new DevEnvironment(name, config, { hot: true, transport: createServerHotChannel() })
				}
			}
		},
		plugins: [
			{
				name: 'test-ssr-middleware',
				configureServer: {
					order: 'post',
					handler(server) {
						return () => {
							server.middlewares.use(async (req, res, next) => {
								try {
									const { server: kit } = await runner.import('@sveltejs/kit/adapter/server');
									await kit.init({ env });
									const request = new Request(`http://${req.headers.host}${req.url}`);
									const response = await kit.respond(request, {
										getClientAddress: () => '127.0.0.1'
									});
									res.writeHead(response.status, { 'x-rendered-by': 'adapter' });
									res.end(await response.text());
								} catch (error) {
									next(error);
								}
							});
						};
					}
				}
			}
		]
	});
	const runner = createServerModuleRunner(vite.environments.ssr);
	try {
		await vite.listen();
		const base = vite.resolvedUrls?.local[0];
		const response = await fetch(`${base}/base/`);
		const html = await response.text();
		expect(response.status).toBe(200);
		expect(response.headers.get('x-rendered-by')).toBe('adapter');
		expect(html).toContain('data-source="base"');
		expect(html).toMatch(/<style data-sveltekit>[^<]*color:\s*red/);

		const client = await fetch(`${base}/source/components/greeting.remote.js`);
		const code = await client.text();
		expect(client.status).toBe(200);
		const id = code.match(/query\(['"](\w+\/greeting)['"]\)/)?.[1];
		expect(id).toBeDefined();
		const result = await fetch(`${base}/_wheee/nested/remote/${id}`);
		expect(await result.json()).toMatchObject({
			type: 'result',
			data: expect.stringContaining('hello from the SSR environment')
		});
	} finally {
		await runner.close();
		await vite.close();
	}
});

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
