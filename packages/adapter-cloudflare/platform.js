/** @import { Plugin } from 'vite' */
/** @import { GetPlatformProxyOptions } from 'wrangler' */
import path from 'node:path';
import { exactRegex } from '@rolldown/pluginutils';
import { getPlatformProxy } from 'wrangler';
import { is_dev_or_build } from './utils.js';

/**
 * @param {GetPlatformProxyOptions} options
 * @param {string} stub_import
 * @param {() => string | undefined} get_environment the Wrangler environment the Cloudflare Vite plugin resolved
 * @returns {Plugin}
 */
export function plugin_platform(options, stub_import, get_environment) {
	// shared so that concurrent servers start one proxy and only the last close disposes it
	const setup = async () => {
		const shared = (globalThis.__sveltekit_cloudflare_platform_setup ??= {
			servers: 0,
			proxy: getPlatformProxy(options)
		});
		shared.servers += 1;
		try {
			const proxy = await shared.proxy;
			// We store the platform proxy on globalThis so that our virtual workers module
			// can access the same instance that we use here to populate `caches` and `cf` (above).
			globalThis.__sveltekit_cloudflare_platform = proxy;
			// Deno defines `caches` with a getter and no setter, so assigning to it throws
			Object.defineProperty(globalThis, 'caches', {
				value: proxy.caches,
				writable: true,
				enumerable: true,
				configurable: true
			});
		} catch (error) {
			// let the next server retry
			if (globalThis.__sveltekit_cloudflare_platform_setup === shared) {
				globalThis.__sveltekit_cloudflare_platform_setup = undefined;
			}
			throw error;
		}
	};

	const dispose = async () => {
		const shared = globalThis.__sveltekit_cloudflare_platform_setup;
		if (!shared) return;
		shared.servers -= 1;
		if (shared.servers > 0) return;
		globalThis.__sveltekit_cloudflare_platform_setup = undefined;
		globalThis.__sveltekit_cloudflare_platform = undefined;
		await (await shared.proxy).dispose();
	};

	const user_environment = options.environment;
	const user_persist = options.persist
		? options.persist === true
			? '.wrangler/state'
			: options.persist.path
		: undefined;

	return {
		name: 'vite-plugin-sveltekit-adapter-cloudflare-virtual-workers-module',
		apply: is_dev_or_build,
		configResolved(config) {
			// resolve the config path relative to the Vite `root` setting rather than
			// the current working directory
			if (options.configPath) {
				options.configPath = path.resolve(config.root, options.configPath);
			}

			// the Cloudflare Vite plugin also reads `CLOUDFLARE_ENV` from `.env` files,
			// so use the same environment instead of only the shell's `CLOUDFLARE_ENV`
			options.environment = user_environment ?? get_environment();

			if (user_persist) {
				options.persist = {
					// suffix 'v3' so that the platform proxy API during dev uses the same
					// path as the Cloudflare Vite plugin during preview
					path: path.resolve(config.root, user_persist, 'v3')
				};
			}
		},
		configureServer: setup,
		// a restarting server is set up before the old one closes, so the proxy survives
		closeServer: dispose,
		resolveId: {
			filter: { id: exactRegex('cloudflare:workers') },
			handler() {
				return {
					id: stub_import,
					external: true
				};
			}
		}
	};
}
