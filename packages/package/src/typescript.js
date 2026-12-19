import { createRequire } from 'node:module';
import path from 'node:path';
import { create_config_loader, read_config } from './typescript-config.js';
import { emit_dts } from './typescript-declarations.js';
import { transpile_ts } from './typescript-transpile.js';

/** @typedef {Awaited<ReturnType<typeof initialize>>} Session */

/** @param {string} cwd */
async function initialize(cwd) {
	const require = createRequire(import.meta.url);
	/** @type {string} */
	let version;
	try {
		version = require('typescript/package.json').version;
	} catch {
		throw new Error(
			'Install TypeScript 7.1 or newer to transpile TypeScript or generate declarations'
		);
	}
	const [major, minor] = version.split('.').map(Number);
	if (major < 7 || (major === 7 && minor < 1)) {
		throw new Error(`TypeScript 7.1 or newer is required (found ${version})`);
	}

	const ts = await import('typescript/async');
	return { ts, api: new ts.API({ cwd, runExternalCode: true }) };
}

/**
 * Own compiler resources for one build, or for the entire lifetime of a watcher.
 * Initialization is lazy, so copying assets with types disabled doesn't load TypeScript.
 * @param {string} cwd
 */
export function create_compiler(cwd) {
	cwd = path.resolve(cwd);
	/** @type {Promise<Session> | undefined} */
	let session;
	/** @type {Promise<void> | undefined} */
	let closing;
	const get_session = () => {
		if (closing) throw new Error('The TypeScript compiler session is closed');
		return (session ??= initialize(cwd));
	};

	const load_tsconfig = create_config_loader(async (filename) => {
		const { api, ts } = await get_session();
		const { options } = await read_config(api, ts, filename);
		return { ...options, sourceMap: false };
	});

	return {
		load_tsconfig,
		clear_cache: load_tsconfig.clear,
		/**
		 * @param {string} input
		 * @param {string} output
		 * @param {string} final_output
		 * @param {Record<string, string>} alias
		 * @param {import('./types.js').Scan} scanned
		 * @param {string | undefined} tsconfig
		 */
		emit_dts(input, output, final_output, alias, scanned, tsconfig) {
			return emit_dts({ input, output, final_output, alias, scanned, tsconfig }, get_session);
		},
		/**
		 * @param {string | undefined} tsconfig
		 * @param {string} filename
		 * @param {string} source
		 */
		async transpile_ts(tsconfig, filename, source) {
			const { api, ts } = await get_session();
			return transpile_ts(api, ts, await load_tsconfig(tsconfig, filename), filename, source);
		},
		close() {
			// Initialization errors already reach the caller; there is no bridge to close then.
			return (closing ??=
				session?.then(
					({ api }) => api.close(),
					() => {}
				) ?? Promise.resolve());
		}
	};
}
