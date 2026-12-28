/** @import { ValidatedConfig } from 'types' */
/** @import { TsFacade } from './typescript.js' */
import process from 'node:process';
import fs from 'node:fs';
import path from 'node:path';
import { replace_if_changed } from '../utils.js';
import { load_typescript } from './typescript.js';
import {
	ESSENTIAL_OPTIONS,
	normalize_config,
	RECOMMENDED_OPTIONS,
	remove_trailing_slashstar
} from './utils.js';
import { extends_id, validate_resolved_config } from './validate.js';
import * as e from '../../../messages/build-errors.js';
import * as w from '../../../messages/build-warnings.js';
import { posixify } from '../../../utils/os.js';
import { bullet_list } from '../../../utils/format.js';

const required_types = ['$app/types'];

/**
 * The modification times of the user's tsconfigs when they were last validated, or skipped
 * because there is no supported TypeScript installation
 * @type {Map<string, number>}
 */
const mtimes = new Map();

/**
 * Generates the tsconfigs that the user's tsconfigs inherit from.
 * @param {ValidatedConfig} kit
 * @param {string} root
 */
export function write_tsconfig(kit, root) {
	const paths = get_paths(kit, root);
	// `typescript.config` can modify the generated config in place
	const types = [...required_types];

	write_parent_tsconfig(
		root,
		'$app/tsconfig',
		{
			compilerOptions: {
				paths,
				rootDirs: [root, `${kit.outDir}/types`],
				types,

				// This is required for svelte-package to work as expected
				// Can be overwritten
				lib: ['ESNext', 'DOM', 'DOM.Iterable'],

				...ESSENTIAL_OPTIONS,
				...RECOMMENDED_OPTIONS
			}
		},
		kit.typescript.config
	);

	write_parent_tsconfig(root, '$app/tsconfig/service-worker', {
		compilerOptions: {
			paths,
			types,
			lib: ['ESNext', 'WebWorker'],
			...ESSENTIAL_OPTIONS,
			...RECOMMENDED_OPTIONS
		}
	});
}

/**
 * Warns if the user's tsconfigs overwrite something important. Has to run after `write_tsconfig`,
 * because they inherit from the generated ones. Does nothing if TypeScript is not installed.
 * @param {ValidatedConfig} kit
 * @param {string} root
 */
export async function validate_tsconfig(kit, root) {
	// the main process already did this before starting the postbuild workers
	if (process.env.SVELTEKIT_FORK) return;

	const configs = [
		{
			dir: root,
			exclusions: [kit.files.serviceWorker],
			example: {
				extends: '$app/tsconfig',
				include: ['src', 'test', '*'],
				exclude: ['src/service-worker']
			}
		},
		{
			dir: kit.files.serviceWorker,
			example: {
				extends: '$app/tsconfig/service-worker'
			}
		}
	].flatMap((config) => {
		const file = maybe_file(config.dir, 'tsconfig.json') || maybe_file(config.dir, 'jsconfig.json');
		if (!file) return [];

		const { mtimeMs } = fs.statSync(file);
		return mtimeMs !== mtimes.get(file) ? { ...config, file, mtimeMs } : [];
	});

	if (configs.length === 0) return;

	const ts = await load_typescript(root);

	try {
		const paths = get_paths(kit, root);
		for (const config of configs) {
			if (ts) validate_config(ts, config, paths);
			// without TypeScript too, so that `load_typescript` doesn't repeat its warnings on every sync
			mtimes.set(config.file, config.mtimeMs);
		}
	} finally {
		ts?.close?.();
	}
}

/**
 * Write a generated `tsconfig.json` inside `node_modules`, for the
 * user config to extend
 * @param {string} root The project root
 * @param {string} id The id of the generated config
 * @param {any} config The contents of the generated tsconfig, with paths relative to `root`
 * @param {ValidatedConfig['typescript']['config']} [transform] TODO get rid of this
 */
function write_parent_tsconfig(root, id, config, transform) {
	// simplified tsconfig resolvers (e.g. Playwright's) only find `${id}.json`, not `${id}/tsconfig.json`
	const out_file = path.join(root, `node_modules/${id}.json`);

	const normalized = normalize_config(out_file, config, transform);

	// processes with a different `outDir` write different contents here
	replace_if_changed(out_file, JSON.stringify(normalized, null, '\t'));
}

/**
 * @param {TsFacade} ts
 * @param {Object} config
 * @param {string} config.dir The directory of the user config
 * @param {string} config.file The user config
 * @param {string[]} [config.exclusions] Files that should be excluded
 * @param {any} config.example What to print if the user config does _not_ extend the generated config
 * @param {Record<string, string[]>} paths The expected paths
 */
function validate_config(ts, { dir, file, exclusions, example }, paths) {
	const options = read_tsconfig(ts, file);

	if (!extends_id(options, example.extends)) {
		w.tsconfig_extends_missing({
			file: path.relative(process.cwd(), file),
			example: JSON.stringify(example, null, '  ')
		});

		return;
	}

	const resolved = ts.parseJsonConfigFileContent(options, ts.sys, dir);
	const warnings = validate_resolved_config(dir, resolved, paths, required_types, exclusions);

	if (warnings.length > 0) {
		w.tsconfig_invalid({
			file: path.relative(process.cwd(), file),
			issues: bullet_list(warnings)
		});
	}
}

/**
 * @param {string} cwd
 * @param {string} file
 */
function maybe_file(cwd, file) {
	const resolved = path.resolve(cwd, file);
	if (fs.existsSync(resolved)) {
		return resolved;
	}
}

/**
 * @param {TsFacade} ts
 * @param {string} file
 */
function read_tsconfig(ts, file) {
	const options = ts.readConfigFile(posixify(file), ts.sys.readFile);

	if (options.error) {
		/** @type {string | undefined} */
		let location;

		if (options.error.file && options.error.start !== undefined) {
			const line_start = options.error.file.text.lastIndexOf('\n', options.error.start);

			const line =
				line_start === -1
					? 0
					: options.error.file.text.slice(0, options.error.start).split('\n').length;
			const column = options.error.start - line_start;

			location = `${path.relative(process.cwd(), file)}:${line}:${column}`;
		}

		e.tsconfig_parse_failed(
			typeof options.error.messageText === 'string'
				? { details: options.error.messageText }
				: undefined,
			{ stackless: true, location }
		);
	}

	return options.config;
}

/** Matches anything (except the empty string/string with newline), and separates any trailing `/*` */
const alias_key = /^(.+?)(\/\*)?$/;

/** Matches anything (except the empty string/string with newline), and separates any trailing `/*` or file extension */
const alias_value = /^(.+?)((\/\*)|(\.\w+))?$/;

/**
 * Generates tsconfig path aliases from kit's aliases and the package.json `imports` field.
 * Related to vite alias creation.
 *
 * @param {import('types').ValidatedConfig} config
 * @param {string} root
 * @returns {Record<string, string[]>}
 */
function get_paths(config, root) {
	const alias = {
		...config.alias
	};

	/** @type {Record<string, string[]>} */
	const paths = {};

	for (const [key, value] of Object.entries(alias)) {
		const key_match = alias_key.exec(key);
		if (!key_match) e.config_alias_key_invalid({ key });

		const value_match = alias_value.exec(value);
		if (!value_match) e.config_alias_value_invalid({ value });

		const resolved = path.resolve(root, remove_trailing_slashstar(value));
		const slashstar = key_match[2];

		if (slashstar) {
			paths[key] = [resolved + '/*'];
		} else {
			paths[key] = [resolved];
			const fileending = value_match[4];

			if (!fileending && !(key + '/*' in alias)) {
				paths[key + '/*'] = [resolved + '/*'];
			}
		}
	}

	return paths;
}
