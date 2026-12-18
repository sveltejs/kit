import fs from 'node:fs';
import path from 'node:path';
import { check_diagnostics } from './typescript-diagnostics.js';

/**
 * Cache parsed options by config, including concurrent native requests.
 * @template T
 * @param {(filename: string) => T} read
 */
export function create_config_loader(read) {
	/** @type {Map<string, T>} */
	const cache = new Map();
	/**
	 * @param {string | undefined} tsconfig
	 * @param {string} filename
	 * @returns {T}
	 */
	function load(tsconfig, filename) {
		const key = tsconfig ?? path.dirname(filename);
		const cached = cache.get(key);
		if (cached !== undefined) return cached;
		const config = find_config(tsconfig, key);
		const options = cache.get(config) ?? read(config);
		cache.set(config, options);
		cache.set(key, options);
		return options;
	}
	load.clear = () => cache.clear();
	return load;
}

/**
 * @param {string | undefined} tsconfig
 * @param {string} directory
 * @returns {string}
 */
export function find_config(tsconfig, directory) {
	if (tsconfig) {
		const filename = path.resolve(tsconfig);
		if (!fs.existsSync(filename)) throw new Error('Failed to locate provided tsconfig or jsconfig');
		return filename;
	}

	// Search both names at each level so a distant tsconfig cannot shadow a nearer jsconfig.
	while (true) {
		for (const name of ['tsconfig.json', 'jsconfig.json']) {
			const filename = path.join(directory, name);
			if (fs.existsSync(filename)) return filename;
		}
		const parent = path.dirname(directory);
		if (parent === directory) throw new Error('Failed to locate tsconfig or jsconfig');
		directory = parent;
	}
}

/**
 * Read options without traversing an application's source files.
 * @param {import('typescript/async').API} api
 * @param {typeof import('typescript/async')} ts
 * @param {string} filename
 * @returns {Promise<{ config: any, options: import('typescript/async').CompilerOptions }>}
 */
export async function read_config(api, ts, filename) {
	const { config, error } = await api.readConfigFile(filename);
	if (error) check_diagnostics(api, ts, [error]);
	const parsed = await api.parseJsonConfigFileContent(
		{ .../** @type {any} */ (config), include: [], files: [] },
		{ configFileName: filename }
	);
	// Empty inputs are intentional here. The config-only API also reports the external-code
	// gate even for a trusted API session. The actual configured project is checked below.
	check_diagnostics(
		api,
		ts,
		parsed.errors.filter((d) => d.code !== 18002 && d.code !== 18003 && d.code !== 18068)
	);
	return {
		config: {
			.../** @type {any} */ (config),
			contentMappers: /** @type {any} */ (parsed.raw)?.contentMappers
		},
		options: parsed.options
	};
}
