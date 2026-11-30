/** @import { CloudflareConfig } from '@cloudflare/vite-plugin' */
/** @import { Plugin } from 'vite' */
/** @import { GetPlatformProxyOptions, PlatformProxy } from 'wrangler' */
/** @import { PluginOptions } from './index.js' */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { convertToWranglerConfig } from '@cloudflare/config';
import { exactRegex } from '@rolldown/pluginutils';
import { getPlatformProxy } from 'wrangler';
import { get_local_secrets, is_dev_or_build } from './utils.js';

/**
 * @param {object} options
 * @param {() => CloudflareConfig} options.get_config the config the Cloudflare Vite plugin resolved
 * @param {PluginOptions} options.plugin_options the options also passed to the Cloudflare Vite plugin
 * @param {string} options.out_dir SvelteKit's `outDir`
 * @param {string} options.stub_import
 * @returns {Plugin}
 */
export function plugin_platform({ get_config, plugin_options, out_dir, stub_import }) {
	/** @type {() => Promise<PlatformProxy>} */
	let start;

	// shared so that concurrent servers start one proxy and only the last close disposes it
	const setup = async () => {
		const shared = (globalThis.__sveltekit_cloudflare_platform_setup ??= {
			servers: 0,
			proxy: start()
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
	return {
		name: 'vite-plugin-sveltekit-adapter-cloudflare-virtual-workers-module',
		apply: is_dev_or_build,
		configResolved(config) {
			const { persistState = true } = plugin_options;

			start = () =>
				start_platform_proxy(
					get_config(),
					path.resolve(config.root, out_dir, 'cloudflare/wrangler.json'),
					{
						// the Cloudflare Vite plugin stores the bindings' data here during preview
						persist: persistState && {
							path: path.resolve(
								config.root,
								typeof persistState === 'object' ? persistState.path : '.cloudflare/state',
								'v3'
							)
						},
						// The Cloudflare Vite plugin turns remote bindings off when `CLOUDFLARE_VITE_FORCE_LOCAL`
						// is `true`, which `cf-vite dev --local` sets (like `wrangler dev --local`). We do the same
						// so that the platform proxy matches it. The plugin has already copied `CLOUDFLARE_`
						// variables from `.env` files into `process.env` by this point. See
						// https://github.com/cloudflare/workers-sdk/blob/d437be397b9e36d76f1a0cd44fe56e77c70a077d/packages/vite-plugin-cloudflare/src/plugin-config.ts#L338-L344
						remoteBindings:
							process.env.CLOUDFLARE_VITE_FORCE_LOCAL === 'true'
								? false
								: plugin_options.remoteBindings
					},
					config.envDir,
					config.mode
				);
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

/**
 * Wrangler's `getPlatformProxy` only reads Wrangler configuration files, so we give it one
 * converted from `cloudflare.config.ts`
 * @param {CloudflareConfig} config
 * @param {string} config_path where to write the Wrangler configuration file
 * @param {GetPlatformProxyOptions} options
 * @param {string | false} env_dir
 * @param {string} mode
 * @returns {Promise<PlatformProxy>}
 */
async function start_platform_proxy(config, config_path, options, env_dir, mode) {
	const wrangler_config = convertToWranglerConfig(config);
	// the Worker entry and the assets only exist after a build
	delete wrangler_config.main;
	delete wrangler_config.assets;
	// Wrangler looks for secrets next to its configuration file, so we find them ourselves
	delete wrangler_config.secrets;

	fs.mkdirSync(path.dirname(config_path), { recursive: true });
	fs.writeFileSync(config_path, JSON.stringify(wrangler_config, null, '\t'));

	const proxy = await getPlatformProxy({ ...options, configPath: config_path });

	return {
		...proxy,
		env: { ...proxy.env, ...get_local_secrets(config.worker, env_dir, mode) }
	};
}
