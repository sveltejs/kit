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
import { is_dev_or_build } from './utils.js';

const modules = [
	'durable-objects',
	'email',
	'node',
	'pipelines',
	'sockets',
	'workers',
	'workflows'
];

/**
 * Node must be able to import the server during dev, analysis and prerendering. Apart from
 * `cloudflare:workers`, these are not emulations: importing them works but using them throws.
 * @returns {Map<string, string>} builtin specifiers and their Node-compatible stand-ins
 */
export function create_stubs() {
	return new Map(
		modules.map((name) => [
			`cloudflare:${name}`,
			// Add a random query so that restoration only replaces our own imports
			`${import.meta.resolve(`./src/virtual-cloudflare-${name}.js`)}?${crypto.randomUUID()}`
		])
	);
}

/**
 * @param {object} options
 * @param {() => CloudflareConfig} options.get_config the config the Cloudflare Vite plugin resolved
 * @param {AdapterOptions} options.adapter_options
 * @param {string} options.out_dir SvelteKit's `outDir`
 * @param {Map<string, string>} options.stubs
 * @returns {Plugin}
 */
export function plugin_platform({ get_config, adapter_options, out_dir, stubs }) {
	/** @type {(wrangler_config: ReturnType<typeof to_wrangler_config>) => Promise<PlatformProxy>} */
	let start;

	/**
	 * The shared setups this plugin instance's servers are using, oldest first
	 * @type {NonNullable<typeof globalThis.__sveltekit_cloudflare_platform_setup>[]}
	 */
	const in_use = [];

	// shared so that concurrent servers start one proxy and only the last close disposes it.
	// A server whose config differs (for example after `cloudflare.config.ts` or an env file
	// changed and the server restarted) starts a new proxy, so the platform reflects it
	const setup = async () => {
		const wrangler_config = to_wrangler_config(get_config());
		const key = platform_key(wrangler_config);

		let shared = globalThis.__sveltekit_cloudflare_platform_setup;
		if (!shared || shared.key !== key) {
			shared = { servers: 0, key, proxy: start(wrangler_config) };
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

			start = (wrangler_config) =>
				start_platform_proxy(
					wrangler_config,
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
					}
				);
		},
		configureServer: adapter_options.worker ? setup : undefined,
		// a restarting server is set up before the old one closes, so each close releases the
		// oldest setup and an unchanged proxy survives
		closeServer: adapter_options.worker ? dispose : undefined,
		resolveId: {
			filter: { id: [...stubs.keys()].map((id) => exactRegex(id)) },
			handler(id) {
				return {
					id: /** @type {string} */ (stubs.get(id)),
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
 */
function platform_key(wrangler_config) {
	const required = /** @type {{ secrets?: { required?: string[] } }} */ (wrangler_config).secrets
		?.required;
	const secrets = (required ?? []).map((name) => [name, process.env[name] ?? null]);
	return createHash('sha256')
		.update(JSON.stringify([wrangler_config, secrets]))
		.digest('hex');
}

/**
 * @param {ReturnType<typeof to_wrangler_config>} wrangler_config
 * @param {string} config_path where to write the Wrangler configuration file
 * @param {GetPlatformProxyOptions} options
 * @returns {Promise<PlatformProxy>}
 */
async function start_platform_proxy(wrangler_config, config_path, options) {
	const { getPlatformProxy } = await import('wrangler');

	fs.mkdirSync(path.dirname(config_path), { recursive: true });
	fs.writeFileSync(config_path, JSON.stringify(wrangler_config, null, '\t'));

	return getPlatformProxy({ ...options, configPath: config_path });
}

/**
 * Restore native imports in the final Worker, leaving the Node-compatible server output intact.
 * @param {string} directory
 * @param {Map<string, string>} stubs
 */
export function replace_stubs(directory, stubs) {
	for (const file of fs.readdirSync(directory, { recursive: true, encoding: 'utf8' })) {
		if (!file.endsWith('.js')) continue;
		const file_path = path.join(directory, file);
		const original = fs.readFileSync(file_path, 'utf8');
		let contents = original;
		for (const [module, stub] of stubs) {
			// Pad outside the string literal so that existing source-map columns stay valid.
			const padding = ' '.repeat(stub.length - module.length);
			// Minified dynamic imports can use template literals instead of quoted strings.
			for (const quote of ['"', "'", '`']) {
				contents = contents.replaceAll(
					`${quote}${stub}${quote}`,
					`${quote}${module}${quote}${padding}`
				);
			}
		}
		if (contents !== original) fs.writeFileSync(file_path, contents);
	}
}
