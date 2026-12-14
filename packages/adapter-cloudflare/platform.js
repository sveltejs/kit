/** @import { CloudflareConfig } from '@cloudflare/vite-plugin' */
/** @import { Plugin } from 'vite' */
/** @import { GetPlatformProxyOptions, PlatformProxy } from 'wrangler' */
/** @import { AdapterOptions } from './index.js' */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { convertToWranglerConfig } from '@cloudflare/config';
import { exactRegex } from '@rolldown/pluginutils';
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
	/** @type {(config: CloudflareConfig, wrangler_config: ReturnType<typeof to_wrangler_config>, secrets: Record<string, string>) => Promise<PlatformProxy>} */
	let start;

	/** @type {(config: CloudflareConfig) => Record<string, string>} */
	let get_secrets;

	/**
	 * The shared setups this plugin instance's servers are using, oldest first
	 * @type {NonNullable<typeof globalThis.__sveltekit_cloudflare_platform_setup>[]}
	 */
	const in_use = [];

	// shared so that concurrent servers start one proxy and only the last close disposes it.
	// A server whose config differs (for example after `cloudflare.config.ts` or an env file
	// changed and the server restarted) starts a new proxy, so the platform reflects it
	const setup = async () => {
		const config = get_config();
		const wrangler_config = to_wrangler_config(config);
		const secrets = get_secrets(config);
		const key = platform_key(wrangler_config, secrets);

		let shared = globalThis.__sveltekit_cloudflare_platform_setup;
		if (!shared || shared.key !== key) {
			shared = { servers: 0, key, proxy: start(config, wrangler_config, secrets) };
			globalThis.__sveltekit_cloudflare_platform_setup = shared;
		}
		shared.servers += 1;
		in_use.push(shared);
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
			in_use.splice(in_use.indexOf(shared), 1);
			if (globalThis.__sveltekit_cloudflare_platform_setup === shared) {
				globalThis.__sveltekit_cloudflare_platform_setup = undefined;
			}
			throw error;
		}
	};

	const dispose = async () => {
		const shared = in_use.shift();
		if (!shared) return;
		shared.servers -= 1;
		if (shared.servers > 0) return;
		if (globalThis.__sveltekit_cloudflare_platform_setup === shared) {
			globalThis.__sveltekit_cloudflare_platform_setup = undefined;
			globalThis.__sveltekit_cloudflare_platform = undefined;
		}
		await (await shared.proxy).dispose();
	};
	return {
		name: 'vite-plugin-sveltekit-adapter-cloudflare-virtual-workers-module',
		apply: is_dev_or_build,
		configResolved(config) {
			const { persistState = true } = adapter_options;

			get_secrets = (cloudflare_config) =>
				get_local_secrets(cloudflare_config.worker, config.envDir, config.mode);

			start = (cloudflare_config, wrangler_config, secrets) =>
				start_platform_proxy(
					cloudflare_config.worker,
					wrangler_config,
					secrets,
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
					config.command === 'serve' ? (message) => config.logger.warn(message) : undefined
				);
		},
		configureServer: adapter_options.worker ? setup : undefined,
		// a restarting server is set up before the old one closes, so each close releases the
		// oldest setup and an unchanged proxy survives
		closeServer: adapter_options.worker ? dispose : undefined,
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
 */
function to_wrangler_config(config) {
	const wrangler_config = convertToWranglerConfig(config);
	// the worker entry and the assets only exist after a build
	delete wrangler_config.main;
	delete wrangler_config.assets;
	return wrangler_config;
}

/**
 * Identifies what the platform proxy is started from: the config, and the values of the
 * secrets it declares, which are read from the environment rather than the config. Hashed so
 * the secret values aren't kept around in memory
 * @param {ReturnType<typeof to_wrangler_config>} wrangler_config
 * @param {Record<string, string>} secrets
 */
function platform_key(wrangler_config, secrets) {
	return createHash('sha256')
		.update(JSON.stringify([wrangler_config, Object.entries(secrets)]))
		.digest('hex');
}

/**
 * @param {CloudflareConfig['worker']} worker_config
 * @param {ReturnType<typeof to_wrangler_config>} wrangler_config
 * @param {Record<string, string>} secrets the local values of the secret bindings
 * @param {string} config_path where to write the Wrangler configuration file
 * @param {GetPlatformProxyOptions} options
 * @param {(message: string) => void} [warn] called when secret bindings have no local value
 * @returns {Promise<PlatformProxy>}
 */
async function start_platform_proxy(
	worker_config,
	wrangler_config,
	secrets,
	config_path,
	options,
	warn
) {
	const { getPlatformProxy } = await import('wrangler');

	fs.mkdirSync(path.dirname(config_path), { recursive: true });
	fs.writeFileSync(
		config_path,
		// we use secrets from cloudflare.config.ts instead
		JSON.stringify({ ...wrangler_config, secrets: undefined }, null, '\t')
	);

	const proxy = await getPlatformProxy({ ...options, configPath: config_path });

	const missing = Object.entries(worker_config.env ?? {})
		.filter(([key, binding]) => binding.type === 'secret' && !(key in secrets))
		.map(([key]) => key);

	if (missing.length > 0) {
		warn?.(
			`Missing required secrets: ${missing.join(', ')}. Add them to a \`.dev.vars\` file, or to a \`.env\` file or the environment if there is no \`.dev.vars\` file`
		);
	}

	// ensure `getPlatformProxy` doesn't add additional environment variables when
	// `CLOUDFLARE_INCLUDE_PROCESS_ENV` is enabled
	const env = Object.fromEntries(
		Object.entries({ ...proxy.env, ...secrets }).filter(([key]) => key in (worker_config.env ?? {}))
	);

	return { ...proxy, env };
}
