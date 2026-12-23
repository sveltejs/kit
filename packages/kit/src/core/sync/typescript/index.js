/** @import { TsFacade } from './facade.js' */
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { resolve_peer } from '../../../utils/import.js';
import * as w from '../../../messages/build-warnings.js';
import { create_ts7_facade } from './ts7.js';

/**
 * The TypeScript-compatible API that `sync` uses, or `undefined` if neither compiler is available.
 * It's typed as defined so that code that checked this once doesn't need to repeat it
 * @type {TsFacade}
 */
export let ts = /** @type {TsFacade} */ (await load_typescript());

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
 * @returns {Promise<TsFacade | undefined>} `undefined` if no supported package is installed
 */
export async function load_typescript(name) {
	for (const package_name of name ? [name] : ['typescript', 'tsrs']) {
		const import_package = get_importer(package_name);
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
 * Prefer the project's compiler when Kit is hoisted. Choose the resolver once so that
 * the version, sync API and AST decoder all come from the same installation.
 * @param {string} name
 * @returns {(specifier: string) => Promise<any>}
 */
function get_importer(name) {
	const root = process.cwd();
	try {
		const entry = resolve_peer(name, root);
		return async (specifier) => {
			const file = specifier === name ? entry : resolve_peer(specifier, root);
			return import(/* @vite-ignore */ pathToFileURL(file).href);
		};
	} catch {
		// eslint-disable-next-line kit-node-custom/require-path-to-file-url -- bare package specifier, not a path
		return (specifier) => import(/* @vite-ignore */ specifier);
	}
}
