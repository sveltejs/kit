import fs from 'node:fs';
import path from 'node:path';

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
