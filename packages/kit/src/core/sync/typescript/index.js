import process from 'node:process';
import { pathToFileURL } from 'node:url';
import * as w from '../../../messages/build-warnings.js';
import { resolve_peer } from '../../../utils/import.js';
import { create_ts7_facade } from './ts7.js';

/**
 * The part of the TypeScript API that is used to validate the user's `tsconfig.json`. The signatures
 * are the ones of TypeScript 6, `ts7.js` adapts the TypeScript 7 API to them.
 *
 * The errors of `readConfigFile` only have `messageText`, `start` and `file.text`, and `sys`
 * only has to work as the host of the other two.
 *
 * @typedef {Pick<typeof import('typescript'), 'parseJsonConfigFileContent' | 'readConfigFile'> & { sys: import('typescript').ParseConfigHost }} TsFacade
 */

/**
 * The TypeScript-compatible API that `sync` uses, or `undefined` if neither compiler is available.
 * It's typed as defined so that code that checked this once doesn't need to repeat it
 * @type {TsFacade}
 */
export let ts = /** @type {TsFacade} */ (/** @type {unknown} */ (undefined));

/** @type {string | undefined} */
let loaded_root;

/**
 * Loads the TypeScript API that `sync` uses, unless it was already loaded for this root
 * @param {string} root The Vite root
 */
export async function init_typescript(root) {
	if (root === loaded_root) return;
	ts = /** @type {TsFacade} */ (await load_typescript(undefined, root));
	loaded_root = root;
}

/**
 * Sets the TypeScript API that `sync` uses. Only exported for tests
 * @param {TsFacade | undefined} facade
 */
export function set_typescript(facade) {
	ts = /** @type {TsFacade} */ (facade);
}

/**
 * Loads TypeScript and creates the facade implementation for its version, falling back to tsrs.
 * @param {string} [name] Load only this package instead of discovering TypeScript or tsrs
 * @param {string} [root] Prefer the packages installed in this directory over the ones next to Kit
 * @returns {Promise<TsFacade | undefined>} `undefined` if no supported package is installed
 */
export async function load_typescript(name, root) {
	for (const package_name of name ? [name] : ['typescript', 'tsrs']) {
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
 * @param {string} [root] Prefer the package installed in this directory over the one next to Kit
 * @returns {(specifier: string) => Promise<any>}
 */
function get_importer(name, root) {
	if (root) {
		try {
			const entry = resolve_peer(name, root);
			return async (specifier) => {
				const file = specifier === name ? entry : resolve_peer(specifier, root);
				return import(/* @vite-ignore */ pathToFileURL(file).href);
			};
		} catch {
			// not installed in the project, use the one next to kit
		}
	}

	// eslint-disable-next-line kit-node-custom/require-path-to-file-url -- bare package specifier, not a path
	return (specifier) => import(/* @vite-ignore */ specifier);
}
