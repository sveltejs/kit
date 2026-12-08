import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { createServer } from 'vite';
import { Miniflare } from 'miniflare';
import { plugin_platform } from './platform.js';

for (const explicit of [false, true]) {
	test(`dev and preview share local bindings with ${explicit ? 'explicit' : 'implicit'} IDs`, async () => {
		const state = explicit ? '.cloudflare/state' : 'state';
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-cloudflare-bindings-'));
		const config = /** @type {const} */ ({
			worker: {
				name: 'd1app',
				compatibilityDate: '2026-12-01',
				env: {
					DB: { type: 'd1', ...(explicit && { id: 'database-id' }) },
					KV: { type: 'kv', ...(explicit && { id: 'namespace-id' }) },
					BUCKET: { type: 'r2', ...(explicit && { name: 'bucket-name' }) }
				}
			}
		});
		/** @type {import('vite').ViteDevServer | undefined} */
		let server;
		/** @type {Miniflare | undefined} */
		let preview;
		try {
			const start_dev = () =>
				createServer({
					root,
					configFile: false,
					logLevel: 'silent',
					plugins: [
						plugin_platform({
							get_config: () => config,
							adapter_options: {
								remoteBindings: false,
								...(explicit ? {} : { persistState: { path: state } })
							},
							out_dir: '.svelte-kit',
							stub_import: 'unused'
						})
					],
					server: { middlewareMode: true }
				});
			server = await start_dev();
			const dev = /** @type {Record<string, any>} */ (
				globalThis.__sveltekit_cloudflare_platform?.env
			);
			await dev.DB.exec("CREATE TABLE entries (value TEXT); INSERT INTO entries VALUES ('dev')");
			await dev.KV.put('key', 'dev');
			await dev.BUCKET.put('key', 'dev');
			await server.close();
			server = undefined;

			// The Cloudflare Vite plugin passes the Worker config directly to Miniflare in preview.
			preview = new Miniflare({
				resourcePersistencePath: path.join(root, state, 'v3'),
				workers: [
					{
						config: {
							...config.worker,
							manifest: {
								mainModule: 'index.js',
								modules: { 'index.js': { type: 'esm', contents: 'export default {}' } }
							}
						}
					}
				]
			});
			const env = /** @type {Record<string, any>} */ (await preview.getBindings());
			expect(await env.DB.prepare('SELECT value FROM entries').raw()).toEqual([['dev']]);
			expect(await env.KV.get('key')).toBe('dev');
			expect(await (await env.BUCKET.get('key')).text()).toBe('dev');
			await env.DB.exec("INSERT INTO entries VALUES ('preview')");
			await env.KV.put('key', 'preview');
			await env.BUCKET.put('key', 'preview');
			await preview.dispose();
			preview = undefined;

			server = await start_dev();
			const restarted = /** @type {Record<string, any>} */ (
				globalThis.__sveltekit_cloudflare_platform?.env
			);
			expect(await restarted.DB.prepare('SELECT value FROM entries').raw()).toEqual([
				['dev'],
				['preview']
			]);
			expect(await restarted.KV.get('key')).toBe('preview');
			expect(await (await restarted.BUCKET.get('key')).text()).toBe('preview');
		} finally {
			await server?.close();
			await preview?.dispose();
			fs.rmSync(root, { recursive: true, force: true });
		}
	}, 30_000);
}
