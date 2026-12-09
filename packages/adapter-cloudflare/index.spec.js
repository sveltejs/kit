/** @import { PluginOption } from 'vite' */
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { expect, test } from 'vitest';
import adapter from './index.js';

/**
 * @param {import('@sveltejs/kit').Adapter} [instance]
 * @param {string} [assets]
 */
function get_vite_config(instance = adapter(), assets = '') {
	if (typeof instance.vite !== 'function') throw new Error('Expected an adapter config function');
	return /** @type {{ plugins: PluginOption[] }} */ (
		instance.vite({
			config: /** @type {Parameters<typeof instance.vite>[0]['config']} */ ({
				paths: { assets },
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

test('does not load Wrangler when importing and instantiating the adapter', () => {
	// Use a fresh Node process so neither Vitest's mocks nor its module cache can hide eager imports.
	const loaded = execFileSync(
		process.execPath,
		[
			'--input-type=module',
			'--eval',
			`
				import { createRequire } from 'node:module';
				import adapter from ${JSON.stringify(new URL('./index.js', import.meta.url).href)};
				adapter();
				const cache = createRequire(import.meta.url).cache;
				process.stdout.write(JSON.stringify(Object.keys(cache).filter((file) => file.replaceAll('\\\\', '/').endsWith('/wrangler-dist/cli.js'))));
			`
		],
		{ encoding: 'utf8' }
	);
	expect(JSON.parse(loaded)).toEqual([]);
});

test.each(['https://cdn.example.com', '/assets'])(
	'rejects paths.assets=%s when configuring the adapter',
	(assets) => {
		expect(() => get_vite_config(adapter(), assets)).toThrow(
			'@sveltejs/adapter-cloudflare does not support `paths.assets`'
		);
	}
);
