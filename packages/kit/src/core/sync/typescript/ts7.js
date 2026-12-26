/** @import ts from 'typescript' */
/** @import { TsFacade } from './index.js' */
import fs from 'node:fs';
import process from 'node:process';

/**
 * Creates the TypeScript 7 implementation of the facade.
 *
 * TypeScript 7 has no JavaScript implementation of the compiler. Its API talks to a `tsc --api`
 * child process, which is spawned on first use, and ends with this process.
 *
 * @param {{ API: new (options: object) => any }} sync The `typescript/sync` module. It is passed in
 * so that this module doesn't depend on where TypeScript 7 is installed
 * @returns {TsFacade}
 */
export function create_ts7_facade(sync) {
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

		sys
	};
}
