import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { resolveConfig } from 'vite';
import { create_stubs } from './builtins.js';
import { plugin_config } from './config.js';

// loading `cloudflare.config.ts` takes several seconds on ci
vi.setConfig({ testTimeout: 30_000 });

/**
 * Resolves the Vite config of a project with the given `cloudflare.config.ts` contents
 * @param {string} cloudflare_config
 * @param {(config: import('@cloudflare/vite-plugin').CloudflareConfig) => void} set_config
 * @param {string} [mode]
 * @param {boolean} [worker]
 */
async function resolve(cloudflare_config, set_config, mode, worker = true) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-cloudflare-config-'));
	try {
		fs.writeFileSync(path.join(root, 'cloudflare.config.ts'), cloudflare_config);
		return await resolveConfig(
			{
				root,
				mode,
				configFile: false,
				logLevel: 'silent',
				plugins: plugin_config(set_config, [], { worker }, create_stubs())
			},
			'build'
		);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
}

test('evaluates cloudflare.config.ts with the Vite mode and adds the `ASSETS` binding and the `nodejs_als` flag', async () => {
	const set_config = vi.fn();
	await resolve(
		`export default ({ mode }) => ({
			worker: {
				name: 'app',
				compatibilityDate: '2026-08-01',
				env: { FOO: { type: 'text', value: mode } }
			}
		});`,
		set_config,
		'staging'
	);

	expect(set_config).toHaveBeenCalledWith(
		expect.objectContaining({
			worker: expect.objectContaining({
				compatibilityFlags: ['nodejs_als'],
				env: { FOO: { type: 'text', value: 'staging' }, ASSETS: { type: 'assets' } }
			})
		})
	);
});

test('keeps an assets binding with a custom name', async () => {
	const set_config = vi.fn();
	await resolve(
		`export default {
			worker: {
				name: 'app',
				compatibilityDate: '2026-09-01',
				env: { STATIC: { type: 'assets' } }
			}
		};`,
		set_config
	);

	expect(set_config).toHaveBeenCalledWith(
		expect.objectContaining({
			worker: expect.objectContaining({ env: { STATIC: { type: 'assets' } } })
		})
	);
});

test.each([
	['.svelte-kit/cloudflare/_worker.js', 'throws', true],
	['src/worker.js', 'warns', true],
	['src/worker.js', 'throws', false]
])('validates the Worker entrypoint %s (%s, worker: %s)', async (entrypoint, outcome, worker) => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	try {
		const resolving = resolve(
			`export default {
				worker: {
					name: 'app',
					compatibilityDate: '2026-09-01',
					entrypoint: ${JSON.stringify(entrypoint)}
				}
			};`,
			() => {},
			undefined,
			worker
		);

		if (outcome === 'throws') {
			await expect(resolving).rejects.toThrow('Remove the Worker `entrypoint`');
		} else {
			await resolving;
			expect(warn).toHaveBeenCalledWith(
				expect.stringContaining('Ignoring the Worker `entrypoint`')
			);
		}
	} finally {
		warn.mockRestore();
	}
});

test('rejects `assets.basePath`, which conflicts with `paths.base`', async () => {
	await expect(
		resolve(
			`export default {
				worker: {
					name: 'app',
					compatibilityDate: '2026-09-01',
					assets: { basePath: '/base' }
				}
			};`,
			() => {}
		)
	).rejects.toThrow('Remove `assets.basePath` from cloudflare.config.ts');
});
