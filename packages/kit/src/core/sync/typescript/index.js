/** @import { TsFacade } from './facade.js' */
import { pathToFileURL } from 'node:url';
import * as w from '../../../messages/build-warnings.js';
import { resolve_peer } from '../../../utils/import.js';
import { create_ts7_facade } from './ts7.js';

/** @type {Map<string, TsFacade | undefined>} */
const facades = new Map();

/** @type {TsFacade | undefined} */
let override;

/**
 * Loads the TypeScript API that `sync` uses for an app, unless it was already loaded
 * @param {string} root The Vite root
 */
export async function init_typescript(root) {
	if (!facades.has(root)) {
		facades.set(root, await load_typescript(undefined, root));
	}
}

/**
 * The TypeScript-compatible API that `sync` uses for an app, or `undefined` if neither compiler is available.
 * It's typed as defined so that code that checked this once doesn't need to repeat it
 * @param {string} root The Vite root that was passed to `init_typescript`
 * @returns {TsFacade}
 */
export function get_typescript(root) {
	return /** @type {TsFacade} */ (override ?? facades.get(root));
}

/**
 * Sets the TypeScript API that `sync` uses for every app. Only exported for tests
 * @param {TsFacade | undefined} facade
 */
export function set_typescript(facade) {
	override = facade;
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

		try {
			// TypeScript 7 and tsrs expose their APIs through these subpaths
			const [sync, ast] = await Promise.all([
				import_package(`${package_name}/sync`),
				import_package(`${package_name}/ast`)
			]);

			return create_ts7_facade({ sync, ast });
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
