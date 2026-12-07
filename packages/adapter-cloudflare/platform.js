/** @import { CloudflareConfig } from '@cloudflare/vite-plugin' */
/** @import { Plugin } from 'vite' */
/** @import { GetPlatformProxyOptions, PlatformProxy } from 'wrangler' */
/** @import { AdapterOptions } from './index.js' */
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
 * @param {AdapterOptions} options.adapter_options
 * @param {string} options.out_dir SvelteKit's `outDir`
 * @param {string} options.stub_import
 * @returns {Plugin}
 */
export function plugin_platform({ get_config, adapter_options, out_dir, stub_import }) {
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
			const { persistState = true } = adapter_options;

			start = () =>
				start_platform_proxy(
					get_config(),
					path.resolve(config.root, out_dir, 'cloudflare/wrangler.json'),
					{
						persist: persistState && {
							// suffix 'v3' so that the platform proxy API during dev uses the same
							// path as the Cloudflare Vite plugin during preview
							path: path.resolve(
								config.root,
								typeof persistState === 'object' ? persistState.path : '.cloudflare/state',
								'v3'
							)
						},
						// `cf-vite dev --local` sets this to turn remote bindings off in the cloudflare vite plugin
						remoteBindings:
							process.env.CLOUDFLARE_VITE_FORCE_LOCAL === 'true'
								? false
								: adapter_options.remoteBindings
					},
					config.envDir,
					config.mode,
					// a build doesn't need local secrets
					config.command === 'serve' ? (message) => config.logger.warn(message) : undefined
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
 * @param {(message: string) => void} [warn] called when secret bindings have no local value
 * @returns {Promise<PlatformProxy>}
 */
async function start_platform_proxy(config, config_path, options, env_dir, mode, warn) {
	const wrangler_config = convertToWranglerConfig(config);
	// the worker entry and the assets only exist after a build
	delete wrangler_config.main;
	delete wrangler_config.assets;
	// wrangler looks for secrets next to its config file, so we find them ourselves
	delete wrangler_config.secrets;

	fs.mkdirSync(path.dirname(config_path), { recursive: true });
	fs.writeFileSync(config_path, JSON.stringify(wrangler_config, null, '\t'));

	const proxy = await getPlatformProxy({ ...options, configPath: config_path });

	const secrets = get_local_secrets(config.worker, env_dir, mode);

	const missing = Object.entries(config.worker.env ?? {})
		.filter(([key, binding]) => binding.type === 'secret' && !(key in secrets))
		.map(([key]) => key);

	if (missing.length > 0) {
		warn?.(
			`Missing required secrets: ${missing.join(', ')}. Add them to a \`.dev.vars\` file, or to a \`.env\` file or the environment if there is no \`.dev.vars\` file`
		);
	}

	// like workerd, only the declared bindings are available. `getPlatformProxy` can add
	// others, such as with `CLOUDFLARE_INCLUDE_PROCESS_ENV`
	const env = Object.fromEntries(
		Object.entries({ ...proxy.env, ...secrets }).filter(([key]) => key in (config.worker.env ?? {}))
	);

	return { ...proxy, env };
}
