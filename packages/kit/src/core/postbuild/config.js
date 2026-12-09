/** @import { ValidatedConfig } from 'types' */
/** @import { Adapter } from '@sveltejs/kit' */
import { extract_svelte_config } from '../config/index.js';
import { import_peer } from '../../utils/import.js';

/**
 * @typedef {Pick<ValidatedConfig, 'appDir' | 'outDir' | 'paths' | 'prerender'> & {
 *   files: Pick<ValidatedConfig['files'], 'assets'>;
 *   adapter?: Pick<Adapter, 'emulate'>;
 * }} PrerenderConfig
 */

/**
 * Only send the options the prerenderer needs. The rest of the config contains
 * functions (preprocessors, compiler options, adapter methods) that cannot be cloned.
 * @param {ValidatedConfig} config
 * @returns {PrerenderConfig | null}
 */
export function serialise_config(config) {
	if (
		config.adapter?.emulate ||
		Object.values(config.prerender).some((value) => typeof value === 'function')
	) {
		return null;
	}

	return {
		appDir: config.appDir,
		outDir: config.outDir,
		paths: config.paths,
		prerender: config.prerender,
		files: { assets: config.files.assets }
	};
}

/**
 * Callbacks must be loaded in the worker to preserve their closures. These can
 * depend on state initialized by Vite config hooks (for example in an adapter's
 * `emulate` method), so this fallback must fully resolve the config. Builds with
 * serializable prerender options do not need to load the config again at all.
 * @param {string | undefined} file
 * @param {string} root
 * @param {string} mode
 * @returns {Promise<PrerenderConfig>}
 */
export async function load_config(file, root, mode) {
	const vite = /** @type {typeof import('vite')} */ (await import_peer('vite', root));
	const config = await vite.resolveConfig({ configFile: file, root }, 'build', mode);
	return extract_svelte_config(config);
}
