/** @import { Plugin } from 'vite' */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { createServer } from 'vite';
import { Miniflare } from 'miniflare';
import { maybeStartOrUpdateRemoteProxySession } from 'wrangler';
import adapter from './index.js';

// loading `cloudflare.config.ts` takes several seconds on ci
vi.setConfig({ testTimeout: 30_000 });

const { dispose, get_bindings } = vi.hoisted(() => ({
	dispose: vi.fn(() => Promise.resolve()),
	get_bindings: vi.fn(() => Promise.resolve({}))
}));

vi.mock('miniflare', async (importOriginal) => ({
	...(await importOriginal()),
	Miniflare: vi.fn(
		class {
			getBindings = get_bindings;
			getCf = () => Promise.resolve({});
			getCaches = () => Promise.resolve({});
			dispose = dispose;
		}
	)
}));

vi.mock('wrangler', async (importOriginal) => ({
	...(await importOriginal()),
	maybeStartOrUpdateRemoteProxySession: vi.fn(() => Promise.resolve(null))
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

function create_server(instance = adapter()) {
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
	expect(get_bindings).toHaveBeenCalledOnce();

	await servers[0].close();
	expect(dispose).not.toHaveBeenCalled();
	expect(globalThis.__sveltekit_cloudflare_platform).toBeDefined();

	await servers[1].close();
	expect(dispose).toHaveBeenCalledOnce();
	expect(globalThis.__sveltekit_cloudflare_platform).toBeUndefined();
});

test('retries the platform proxy after it fails to start', async () => {
	vi.mocked(get_bindings).mockRejectedValueOnce(new Error('failed to start'));
	await expect(create_server()).rejects.toThrow('failed to start');
	expect(globalThis.__sveltekit_cloudflare_platform_setup).toBeUndefined();
	expect(dispose).toHaveBeenCalledOnce();

	const server = await create_server();
	expect(get_bindings).toHaveBeenCalledTimes(2);
	expect(globalThis.__sveltekit_cloudflare_platform).toBeDefined();

	await server.close();
	expect(dispose).toHaveBeenCalledTimes(2);
	expect(globalThis.__sveltekit_cloudflare_platform_setup).toBeUndefined();
});

test('rejects concurrent servers sharing a failed platform proxy and allows a retry', async () => {
	const { promise, reject } = Promise.withResolvers();
	vi.mocked(get_bindings).mockReturnValueOnce(promise);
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
	expect(get_bindings).toHaveBeenCalledOnce();
	expect(globalThis.__sveltekit_cloudflare_platform_setup).toBeUndefined();
	expect(globalThis.__sveltekit_cloudflare_platform).toBeUndefined();
	expect(dispose).toHaveBeenCalledOnce();

	const server = await create_server();
	expect(get_bindings).toHaveBeenCalledTimes(2);
	expect(globalThis.__sveltekit_cloudflare_platform).toBeDefined();

	await server.close();
	expect(dispose).toHaveBeenCalledTimes(2);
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
					JSON: { type: 'json', value: { hello: 'world' } },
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

		const [options] = vi.mocked(Miniflare).mock.lastCall ?? [];
		expect(options?.resourcePersistencePath).toBe(path.join(server.config.root, 'state/v3'));
		expect(options?.workers[0].config.env).toEqual({
			MODE: { type: 'text', value: 'staging' },
			JSON: { type: 'json', value: { hello: 'world' } },
			KV: { type: 'kv', id: 'abc' }
		});

		await server.close();
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('disables persistence and remote sessions when requested', async () => {
	const server = await create_server(adapter({ persistState: false, remoteBindings: false }));
	try {
		expect(vi.mocked(Miniflare).mock.lastCall?.[0].resourcePersistencePath).toBeUndefined();
		expect(maybeStartOrUpdateRemoteProxySession).not.toHaveBeenCalled();
	} finally {
		await server.close();
	}
});

test('cf-vite --local disables remote sessions', async () => {
	vi.stubEnv('CLOUDFLARE_VITE_FORCE_LOCAL', 'true');
	try {
		const server = await create_server(adapter({ remoteBindings: true }));
		await server.close();
		expect(maybeStartOrUpdateRemoteProxySession).not.toHaveBeenCalled();
	} finally {
		vi.unstubAllEnvs();
	}
});

for (const fails of [false, true]) {
	test(`disposes the remote session when ${fails ? 'startup fails' : 'the server closes'}`, async () => {
		const remote_dispose = vi.fn(() => Promise.resolve());
		const connection =
			/** @type {NonNullable<Awaited<ReturnType<typeof maybeStartOrUpdateRemoteProxySession>>>['session']['remoteProxyConnectionString']} */ (
				new URL('https://proxy.example')
			);
		vi.mocked(maybeStartOrUpdateRemoteProxySession).mockResolvedValueOnce({
			session: {
				remoteProxyConnectionString: connection,
				ready: Promise.resolve(),
				updateBindings: async () => {},
				dispose: remote_dispose
			},
			remoteBindings: {}
		});
		if (fails) {
			get_bindings.mockRejectedValueOnce(new Error('failed to start'));
			await expect(create_server()).rejects.toThrow('failed to start');
		} else {
			const server = await create_server();
			expect(remote_dispose).not.toHaveBeenCalled();
			await server.close();
		}
		expect(
			vi.mocked(Miniflare).mock.lastCall?.[0].workers[0].dev?.remoteProxyConnectionString
		).toBe(connection);
		expect(remote_dispose).toHaveBeenCalledOnce();
		expect(dispose).toHaveBeenCalledOnce();
	});
}
