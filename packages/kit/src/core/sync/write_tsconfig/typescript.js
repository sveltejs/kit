/** @import ts from 'typescript' */
import fs from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import * as w from '../../../messages/build-warnings.js';
import { resolve_peer } from '../../../utils/import.js';

/**
 * The part of the TypeScript API that is needed to validate a `tsconfig.json`, with the signatures
 * of TypeScript 6. The errors of `readConfigFile` only have `messageText`, `start` and `file.text`,
 * and `sys` only has to work as the host of the other two.
 *
 * @typedef {Pick<typeof ts, 'parseJsonConfigFileContent' | 'readConfigFile'> & {
 *   sys: ts.ParseConfigHost;
 *   close?: () => void;
 * }} TsFacade
 */

/**
 * Loads TypeScript and creates the facade implementation for its version, falling back to tsrs.
 * @param {string} root Prefer the packages installed in this directory over the ones next to Kit
 * @returns {Promise<TsFacade | undefined>} `undefined` if no supported package is installed
 */
export async function load_typescript(root) {
	for (const package_name of ['typescript', 'tsrs']) {
		const import_package = get_importer(package_name, root);
		/** @type {{ version?: string } | undefined} */
		let typescript;

		try {
			typescript = (await import_package(package_name)).default;
		} catch {
			// This optional compiler is not installed. Try the next package.
			continue;
		}

		const ts_version = typescript?.version ?? 'unknown';
		const [major, minor] = ts_version.split('.').map(Number);
		const version = ts_version + (package_name === 'tsrs' ? ' (tsrs)' : '');

		if (major < 7) {
			// The facade has the signatures of TypeScript 6, so this is simply its `ts` namespace.
			return /** @type {typeof import('typescript')} */ (typescript);
		}

		if (major === 7 && minor < 1) {
			w.typescript_unsupported({ version, details: 'SvelteKit needs TypeScript 7.1 or later' });
			continue;
		}

		// Starting the API in Bun fails, and leaves a process behind that prevents Bun from exiting.
		// TODO remove once https://github.com/oven-sh/bun/issues/39747 is fixed
		if (process.versions.bun) {
			w.typescript_unsupported({ version, details: 'its API does not work in Bun' });
			continue;
		}

		try {
			// TypeScript 7 and tsrs expose their API through this subpath
			return create_ts7_facade(await import_package(`${package_name}/sync`));
		} catch (error) {
			w.typescript_unsupported({ version, details: /** @type {Error} */ (error).message });
		}
	}
}

/**
 * Creates an import function for a package and its subpaths that only uses one installation of it,
 * so that a TypeScript version is never paired with the API of another
 * @param {string} name
 * @param {string} root Prefer the package installed in this directory over the one next to Kit
 * @returns {(specifier: string) => Promise<any>}
 */
function get_importer(name, root) {
	try {
		const entry = resolve_peer(name, root);
		return async (specifier) => {
			const file = specifier === name ? entry : resolve_peer(specifier, root);
			return import(/* @vite-ignore */ pathToFileURL(file).href);
		};
	} catch {
		// not installed in the project, use the one next to kit
		// eslint-disable-next-line kit-node-custom/require-path-to-file-url -- bare package specifier, not a path
		return (specifier) => import(/* @vite-ignore */ specifier);
	}
}

/**
 * Creates the TypeScript 7 implementation of the facade.
 *
 * TypeScript 7 has no JavaScript implementation of the compiler. Its API talks to a `tsc --api`
 * child process, which is spawned on first use and has to be closed.
 *
 * @param {{ API: new (options: object) => any }} sync The `typescript/sync` module
 * @returns {TsFacade}
 */
function create_ts7_facade(sync) {
	/** @type {any} */
	let api;
	const get_api = () => (api ??= new sync.API({}));

	/** @type {ts.ParseConfigHost} */
	const sys = {
		useCaseSensitiveFileNames: process.platform !== 'win32' && process.platform !== 'darwin',
		fileExists: (file) => fs.existsSync(file),
		readFile: (file) => {
			try {
				// strip the BOM, like TypeScript 6's `sys.readFile`
				return fs.readFileSync(file, 'utf-8').replace(/^\uFEFF/, '');
			} catch {
				return undefined;
			}
		},
		readDirectory: () => {
			// `parseJsonConfigFileContent` below reads directories itself, through TypeScript 7
			throw new Error('sys.readDirectory is not implemented for TypeScript 7');
		}
	};

	return {
		// TypeScript 7 reads the file itself, `read_file` is only used for the text of the error
		readConfigFile: (file_name, read_file) => {
			/** @type {{ config: any, error?: { pos: number, text: string } }} */
			const { config, error } = get_api().readConfigFile(file_name);
			if (!error) return { config };

			const text = error.pos >= 0 ? read_file(file_name) : undefined;

			return {
				config,
				error: /** @type {ts.Diagnostic} */ ({
					messageText: error.text,
					start: text === undefined ? undefined : error.pos,
					file: text === undefined ? undefined : { text }
				})
			};
		},

		// TypeScript 7 reads the file system itself, so the host is ignored
		parseJsonConfigFileContent: (json, _host, base_path) =>
			get_api().parseJsonConfigFileContent(json, { configDirectory: base_path }),

		sys,

		close: () => api?.close()
	};
}
