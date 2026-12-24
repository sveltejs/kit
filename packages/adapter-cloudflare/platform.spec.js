/** @import { Plugin } from 'vite' */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { createServer } from 'vite';
import { getPlatformProxy } from 'wrangler';
import adapter from './index.js';
import { create_stubs, replace_stubs } from './platform.js';

// loading `cloudflare.config.ts` takes several seconds on ci
vi.setConfig({ testTimeout: 30_000 });

const dispose = vi.fn(() => Promise.resolve());

vi.mock('wrangler', () => ({
	getPlatformProxy: vi.fn(() => Promise.resolve({ env: {}, caches: {}, dispose }))
}));

// the adapter writes the wrangler config for the platform proxy under the root
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-cloudflare-'));

beforeEach(() => {
	vi.clearAllMocks();
});

afterAll(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

/**
 * @param {import('@sveltejs/kit').Adapter} [instance]
 * @param {string} [assets]
 */
function get_vite_config(instance = adapter(), assets = '') {
	if (typeof instance.vite !== 'function') throw new Error('Expected an adapter config function');
	return /** @type {{ plugins: Plugin[] }} */ (
		instance.vite({
			config: /** @type {Parameters<typeof instance.vite>[0]['config']} */ ({
				paths: { assets },
				outDir: '.svelte-kit',
				files: {
					src: 'src',
					routes: 'src/routes',
					params: 'src/params',
					hooks: { server: 'src/hooks.server', universal: 'src/hooks' }
				}
			})
		})
	);
}

/** @param {import('@sveltejs/kit').Adapter} [instance] */
function create_server(instance) {
	const { plugins } = get_vite_config(instance);
	return createServer({
		root,
		configFile: false,
		logLevel: 'silent',
		plugins,
		server: { middlewareMode: true }
	});
}

test('disposes the platform proxy when the dev server closes, not when it restarts', async () => {
	const server = await create_server();
	expect(globalThis.__sveltekit_cloudflare_platform).toBeDefined();

	await server.restart();
	expect(dispose).not.toHaveBeenCalled();
	expect(globalThis.__sveltekit_cloudflare_platform).toBeDefined();

	await server.close();
	expect(dispose).toHaveBeenCalledOnce();
	expect(globalThis.__sveltekit_cloudflare_platform).toBeUndefined();
});

test('exposes the platform caches when the runtime defines `caches` as a getter', async () => {
	const global = /** @type {Record<string, any>} */ (globalThis);
	const original = Object.getOwnPropertyDescriptor(global, 'caches');
	// Deno defines `caches` on its global with a getter and no setter
	Object.defineProperty(global, 'caches', {
		get: () => 'runtime caches',
		enumerable: true,
		configurable: true
	});

	try {
		const { plugins } = get_vite_config();
		const server = await createServer({
			root,
			configFile: false,
			logLevel: 'silent',
			plugins,
			server: { middlewareMode: true }
		});

		expect(global.caches).toBe(globalThis.__sveltekit_cloudflare_platform?.caches);

		await server.close();
	} finally {
		if (original) {
			Object.defineProperty(global, 'caches', original);
		} else {
			delete global.caches;
		}
	}
});

test('keeps the platform proxy alive while another dev server is still open', async () => {
	const server = await create_server();
	const proxy = globalThis.__sveltekit_cloudflare_platform;

	const nested = await create_server();
	await nested.close();
	expect(dispose).not.toHaveBeenCalled();
	expect(globalThis.__sveltekit_cloudflare_platform).toBe(proxy);

	await server.close();
	expect(dispose).toHaveBeenCalledOnce();
	expect(globalThis.__sveltekit_cloudflare_platform).toBeUndefined();
});

test('starts one platform proxy for dev servers created concurrently', async () => {
	const servers = await Promise.all([create_server(), create_server()]);
	expect(getPlatformProxy).toHaveBeenCalledOnce();

	await servers[0].close();
	expect(dispose).not.toHaveBeenCalled();
	expect(globalThis.__sveltekit_cloudflare_platform).toBeDefined();

	await servers[1].close();
	expect(dispose).toHaveBeenCalledOnce();
	expect(globalThis.__sveltekit_cloudflare_platform).toBeUndefined();
});

test('does not start the platform proxy if the worker is disabled', async () => {
	const server = await create_server(adapter({ worker: false }));
	expect(getPlatformProxy).not.toHaveBeenCalled();
	expect(globalThis.__sveltekit_cloudflare_platform).toBeUndefined();

	await server.close();
});

test('retries the platform proxy after it fails to start', async () => {
	vi.mocked(getPlatformProxy).mockRejectedValueOnce(new Error('failed to start'));
	await expect(create_server()).rejects.toThrow('failed to start');
	expect(globalThis.__sveltekit_cloudflare_platform_setup).toBeUndefined();

	const server = await create_server();
	expect(getPlatformProxy).toHaveBeenCalledTimes(2);
	expect(globalThis.__sveltekit_cloudflare_platform).toBeDefined();

	await server.close();
	expect(dispose).toHaveBeenCalledOnce();
	expect(globalThis.__sveltekit_cloudflare_platform_setup).toBeUndefined();
});

test('rejects concurrent servers sharing a failed platform proxy and allows a retry', async () => {
	const { promise, reject } = Promise.withResolvers();
	vi.mocked(getPlatformProxy).mockReturnValueOnce(promise);
	const pending = Promise.allSettled([create_server(), create_server()]);

	// Both servers must be awaiting the same proxy before it fails.
	try {
		await vi.waitFor(() => {
			expect(globalThis.__sveltekit_cloudflare_platform_setup?.servers).toBe(2);
		});
	} finally {
		reject(new Error('failed to start'));
	}

	const failed = await pending;
	expect(failed.map((result) => result.status)).toEqual(['rejected', 'rejected']);
	for (const result of failed) {
		expect(result).toMatchObject({ reason: new Error('failed to start') });
	}
	expect(getPlatformProxy).toHaveBeenCalledOnce();
	expect(globalThis.__sveltekit_cloudflare_platform_setup).toBeUndefined();
	expect(globalThis.__sveltekit_cloudflare_platform).toBeUndefined();
	expect(dispose).not.toHaveBeenCalled();

	const server = await create_server();
	expect(getPlatformProxy).toHaveBeenCalledTimes(2);
	expect(globalThis.__sveltekit_cloudflare_platform).toBeDefined();

	await server.close();
	expect(dispose).toHaveBeenCalledOnce();
	expect(globalThis.__sveltekit_cloudflare_platform_setup).toBeUndefined();
});

test('starts the platform proxy with the bindings from cloudflare.config.ts', async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-cloudflare-'));
	fs.writeFileSync(
		path.join(root, 'cloudflare.config.ts'),
		`export default ({ mode }) => ({
			worker: {
				name: 'app',
				compatibilityDate: '2026-08-01',
				env: {
					MODE: { type: 'text', value: mode },
					KV: { type: 'kv', id: 'abc' }
				}
			}
		});`
	);

	try {
		const { plugins } = get_vite_config(adapter({ persistState: { path: 'state' } }));
		const server = await createServer({
			root,
			mode: 'staging',
			configFile: false,
			logLevel: 'silent',
			plugins,
			server: { middlewareMode: true }
		});

		const [options] = vi.mocked(getPlatformProxy).mock.lastCall ?? [];
		expect(options?.persist).toEqual({ path: path.join(server.config.root, 'state/v3') });
		expect(
			JSON.parse(fs.readFileSync(/** @type {string} */ (options?.configPath), 'utf8'))
		).toEqual(
			expect.objectContaining({
				vars: { MODE: 'staging' },
				kv_namespaces: [{ binding: 'KV', id: 'abc' }]
			})
		);

		await server.close();
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('starts a new platform proxy on restart when the config or a secret changed', async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-cloudflare-'));
	const write_config = (/** @type {string} */ value) =>
		fs.writeFileSync(
			path.join(root, 'cloudflare.config.ts'),
			`export default {
				worker: {
					name: 'app',
					compatibilityDate: '2026-08-01',
					env: {
						PUBLIC: { type: 'text', value: '${value}' },
						SECRET: { type: 'secret' }
					}
				}
			};`
		);
	write_config('one');
	process.env.SECRET = 'first';

	try {
		const { plugins } = get_vite_config();
		const server = await createServer({
			root,
			configFile: false,
			logLevel: 'silent',
			plugins,
			server: { middlewareMode: true }
		});
		expect(getPlatformProxy).toHaveBeenCalledOnce();

		// a secret's value comes from the environment, not the config
		process.env.SECRET = 'second';
		await server.restart();
		expect(getPlatformProxy).toHaveBeenCalledTimes(2);
		expect(dispose).toHaveBeenCalledOnce();
		expect(globalThis.__sveltekit_cloudflare_platform).toBe(
			await vi.mocked(getPlatformProxy).mock.results[1].value
		);

		write_config('two');
		await server.restart();
		expect(getPlatformProxy).toHaveBeenCalledTimes(3);
		expect(dispose).toHaveBeenCalledTimes(2);
		const [options] = vi.mocked(getPlatformProxy).mock.lastCall ?? [];
		expect(
			JSON.parse(fs.readFileSync(/** @type {string} */ (options?.configPath), 'utf8'))
		).toEqual(expect.objectContaining({ vars: { PUBLIC: 'two' } }));

		await server.close();
		expect(dispose).toHaveBeenCalledTimes(3);
	} finally {
		delete process.env.SECRET;
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('covers every Cloudflare builtin', () => {
	const types = fs.readFileSync(
		new URL(import.meta.resolve('@cloudflare/workers-types/experimental/index.d.ts')),
		'utf8'
	);
	const modules = [...types.matchAll(/^declare module ['"](cloudflare:[^'"]+)/gm)].map((m) => m[1]);
	expect([...create_stubs().keys()].sort()).toEqual([...new Set(modules)].sort());
});

test('restores quoted builtin specifiers without shifting source-map columns', () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-cloudflare-stubs-'));
	const file = path.join(directory, 'nested/chunk.js');
	const stubs = create_stubs();
	// minified dynamic imports use backticks
	const source = [...stubs.values()].map((stub) => `import '${stub}';"${stub}";\`${stub}\`;end`);
	try {
		fs.mkdirSync(path.dirname(file));
		fs.writeFileSync(file, source.join('\n'));
		replace_stubs(directory, stubs);
		const restored = fs.readFileSync(file, 'utf8').split('\n');
		expect(restored.map((line) => line.replace(/ +;/g, ';'))).toEqual(
			[...stubs.keys()].map((module) => `import '${module}';"${module}";\`${module}\`;end`)
		);
		expect(restored.map((line) => line.length)).toEqual(source.map((line) => line.length));
	} finally {
		fs.rmSync(directory, { recursive: true, force: true });
	}
});
