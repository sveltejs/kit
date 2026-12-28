import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolve_entry } from '../../utils/filesystem.js';
import * as w from '../../messages/build-warnings.js';

/**
 * @param {string} file
 * @param {string} code
 */
export function write_if_changed(file, code) {
	// compare against the file itself rather than what this process wrote earlier: another
	// process syncing the same project (such as `vitest run` beside `vite dev`) would
	// otherwise rewrite every generated file with identical bytes, and the dev server
	// reloads on each of them
	if (code !== read(file)) {
		write(file, code);
	}
}

/**
 * Like `write_if_changed`, but writes to a temporary file and renames it over `file`, so that
 * processes writing the same file at once can't mix their contents. Only use this for files
 * outside `outDir/generated`, which Vite watches.
 * @param {string} file
 * @param {string} code
 */
export function replace_if_changed(file, code) {
	if (code === read(file)) return;

	const tmp = `${file}.${crypto.randomUUID()}.tmp`;
	write(tmp, code);

	try {
		fs.renameSync(tmp, file);
	} catch {
		// replacing a file that is open elsewhere can fail on Windows
		write(file, code);

		try {
			fs.rmSync(tmp, { force: true });
		} catch {}
	}
}

/**
 * @param {string} file
 * @param {string | Uint8Array} code
 */
export function write(file, code) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, code);
}

/**
 * @param {string} file
 * @returns {string | undefined} the contents of the file, or `undefined` if it cannot be read
 */
function read(file) {
	try {
		return fs.readFileSync(file, 'utf-8');
	} catch {
		return undefined;
	}
}

/** @type {WeakMap<TemplateStringsArray, { strings: string[], indents: string[] }>} */
const dedent_map = new WeakMap();

/**
 * Allows indenting template strings without the extra indentation ending up in the result.
 * Still allows indentation of lines relative to one another in the template string.
 * @param {TemplateStringsArray} strings
 * @param {any[]} values
 */
export function dedent(strings, ...values) {
	let dedented = dedent_map.get(strings);

	if (!dedented) {
		const indentation = /** @type {RegExpExecArray} */ (/\n?([ \t]*)/.exec(strings[0]))[1];
		const pattern = new RegExp(`^${indentation}`, 'gm');

		dedented = {
			strings: strings.map((str) => str.replace(pattern, '')),
			indents: []
		};

		let current = '\n';

		for (let i = 0; i < values.length; i += 1) {
			const string = dedented.strings[i];
			const match = /\n([ \t]*)$/.exec(string);

			if (match) current = match[0];
			dedented.indents[i] = current;
		}

		dedent_map.set(strings, dedented);
	}

	let str = dedented.strings[0];
	for (let i = 0; i < values.length; i += 1) {
		str += String(values[i]).replace(/\n/g, dedented.indents[i]) + dedented.strings[i + 1];
	}

	str = str.trim();

	return str;
}

/**
 * @param {string} original
 * @param {string} typo The common misspelling to check for
 * @param {string} description What was wrong with the filename
 * @param {string[]} extensions the extensions a module may have
 */
export function check_spelling(original, typo, description, extensions) {
	const misspelled = resolve_entry(typo, extensions);
	if (!misspelled) return;

	const corrected = path.basename(misspelled).replace(path.basename(typo), path.basename(original));

	w.file_name_misspelled({ description, corrected, file: path.resolve(misspelled) });
}

/**
 * Returns `key` as it should be written in an object type — unquoted
 * if it is a valid identifier, quoted otherwise (e.g. `my-param` or `2nd`)
 * @param {string} key
 */
export function property_key(key) {
	return /^[a-zA-Z_$][\w$]*$/.test(key) ? key : `'${key}'`;
}
