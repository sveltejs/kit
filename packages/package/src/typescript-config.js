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
 * Skip traversing the application's sources unless this is the library's own project.
 * @param {import('typescript/async').API} api
 * @param {typeof import('typescript/async')} ts
 * @param {string} filename
 * @param {boolean} [preserve_inputs]
 * @returns {Promise<{ config: any, raw: any, options: import('typescript/async').CompilerOptions }>}
 */
export async function read_config(api, ts, filename, preserve_inputs = false) {
	const { config, error } = await api.readConfigFile(filename);
	if (error) check_diagnostics(api, ts, [error]);
	const parsed = await api.parseJsonConfigFileContent(
		preserve_inputs ? config : { .../** @type {any} */ (config), include: [], files: [] },
		{ configFileName: filename }
	);
	// Empty inputs are intentional here. The config-only API also reports the external-code
	// gate even for a trusted API session. The actual configured project is checked below.
	check_diagnostics(
		api,
		ts,
		parsed.errors.filter((d) => d.code !== 18002 && d.code !== 18003 && d.code !== 18068)
	);
	return { config, raw: parsed.raw ?? {}, options: parsed.options };
}

/**
 * TS rebases inherited include patterns but not relative mapper package paths.
 * In that case overlay the declaring configs in place and let TS apply extends
 * precedence. getConfigFileNames() doesn't report configs in precedence order.
 * @param {import('typescript/async').API} api
 * @param {string} filename
 * @param {any} config
 * @param {Array<Record<string, any>>} mappers
 */
export async function get_mapper_configs(api, filename, config, mappers) {
	if (config.contentMappers || !mappers.some((mapper) => mapper.package.startsWith('.'))) {
		config.contentMappers = mappers;
		return new Map([[filename, config]]);
	}

	const { createFileSystemLayer } = await import('typescript/fs');
	const empty = { extends: config.extends, files: [], include: [], contentMappers: [] };
	const snapshot = await api.createSnapshot({
		openProjects: [filename],
		fileSystem: createFileSystemLayer([[filename, JSON.stringify(empty)]])
	});
	try {
		const program = snapshot.getConfiguredProject(filename)?.program;
		if (!program) throw new Error(`Failed to load ${filename}`);
		/** @type {Map<string, any>} */
		const configs = new Map();
		for (const base of await program.getConfigFileNames()) {
			const { config } = await api.readConfigFile(base);
			if (/** @type {any} */ (config)?.contentMappers) configs.set(base, config);
		}
		return configs;
	} finally {
		await snapshot.dispose();
	}
}
