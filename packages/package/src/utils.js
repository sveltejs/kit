import * as fs from 'node:fs';
import * as path from 'node:path';
import { posixify, walk } from './filesystem.js';

/**
 * Resolve aliases and rewrite paths to match the packaged files.
 *
 * @param {string} input
 * @param {string} file Relative to the input
 * @param {string} content
 * @param {Record<string, string>} aliases
 * @param {import('./types.js').Scan} [scanned]
 * @returns {string}
 */
export function resolve_imports(input, file, content, aliases, scanned) {
	const dir = path.posix.dirname(file);
	const declaration = is_declaration_file(file);
	return adjust_imports(content, (import_path) => {
		for (const [alias, value] of Object.entries(aliases)) {
			if (
				import_path !== alias &&
				!import_path.startsWith(alias + (alias.endsWith('/') ? '' : '/'))
			) {
				continue;
			}

			const full_path = path.join(input, file);
			const full_import_path = path.join(value, import_path.slice(alias.length));
			const resolved = posixify(path.relative(path.dirname(full_path), full_import_path));
			import_path = resolved.startsWith('.') ? resolved : './' + resolved;
			break;
		}

		if (!scanned || !/^\.{1,2}\//.test(import_path)) return import_path;

		// TypeScript leaves JSON imports in declarations but doesn't emit types for the JSON.
		if (declaration && import_path.endsWith('.json')) {
			const json = path.posix.join(dir, import_path);
			const { names } = scanned;
			if (
				names.has(json) &&
				!names.has(`${json}.d.ts`) &&
				!names.has(json.replace(/\.json$/, '.d.json.ts'))
			) {
				return path.posix.relative(`types/${dir}`, `src/${json}`);
			}
		}

		// transpileModule doesn't know about custom component extensions.
		const component = component_dest(import_path, scanned.extensions);
		if (
			component &&
			component !== import_path &&
			!path.posix.join(dir, import_path).startsWith('../')
		) {
			return component;
		}
		return import_path;
	});
}

/**
 * Replace .ts extensions with .js in relative import/export statements
 *
 * @param {string} content
 * @returns {string}
 */
export function resolve_ts_endings(content) {
	return adjust_imports(content, (import_path) => {
		if (
			import_path[0] === '.' &&
			((import_path[1] === '.' && import_path[2] === '/') || import_path[1] === '/') &&
			import_path.endsWith('.ts')
		) {
			return import_path.slice(0, -3) + '.js';
		}
		return import_path;
	});
}

const identifier = /[$_\p{ID_Start}][$\p{ID_Continue}\u200c\u200d]*/u.source;
// Default imports, optionally followed by named or namespace bindings, and re-exports.
const static_import = new RegExp(
	String.raw`\b(?:import|export)(?:\s+type)?(?:\s+${identifier}\s+|(?:\s+${identifier}\s*,)?\s*(?:\{[^}]*\}\s*|\*\s*as\s+${identifier}\s+))from\s*(['"])([^'";]+)\1`,
	'gu'
);

/**
 * Adjust import paths
 *
 * @param {string} content
 * @param {(import_path: string) => string} adjust
 * @returns {string}
 */
export function adjust_imports(content, adjust) {
	/**
	 * @param {string} match
	 * @param {string} quote
	 * @param {string} import_path
	 */
	const replace_import_path = (match, quote, import_path) => {
		const adjusted = adjust(import_path);
		if (adjusted !== import_path) {
			return match.replace(quote + import_path + quote, quote + adjusted + quote);
		}
		return match;
	};

	content = content.replace(static_import, replace_import_path);

	// export (type) * from ...
	content = content.replace(
		/\b(?:export)(?:\s+type)?\s*\*\s*from\s*(['"])([^'";]+)\1/gmu,
		replace_import_path
	);

	// import(...)
	content = content.replace(/\bimport\s*\(\s*(['"])([^'";]+)\1(?=\s*[,)])/g, replace_import_path);

	// import '...'
	content = content.replace(/\bimport\s+(['"])([^'";]+)\1/g, replace_import_path);

	return content;
}

/**
 * @param {string} filename
 * @returns {boolean}
 */
export function is_declaration_file(filename) {
	return /\.d(?:\.[^./\\]+)?\.[cm]?ts$/.test(filename);
}

/**
 * Strip out lang="X" or type="text/X" tags. Doing it here is only a temporary solution.
 * See https://github.com/sveltejs/kit/issues/2450 for ideas for places where it's handled better.
 *
 * @param {string} content
 */
export function strip_lang_tags(content) {
	return content
		.replace(
			/(<!--[^]*?-->)|(<script[^>]*?)\s(?:type|lang)=(["'])(.*?)\3/g,
			// Things like application/ld+json should be kept as-is. Preprocessed languages are "ts" etc.
			// Keep lang="ts" so Svelte also parses TypeScript in the template.
			(match, comment, tag_open, _, type) =>
				type?.startsWith('application/') || type === 'ts'
					? match
					: (comment ?? '') + (tag_open ?? '')
		)
		.replace(/(<!--[^]*?-->)|(<style[^>]*?)\s(?:type|lang)=(["']).*?\3/g, '$1$2');
}

/**
 * @param {string} file
 * @param {Parameters<typeof fs.writeFileSync>[1]} contents
 */
export function write(file, contents) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, contents);
}

/**
 * @param {string} input
 * @param {string[]} extensions
 * @returns {import('./types.js').Scan}
 */
export function scan(input, extensions) {
	const names = walk(input);
	return {
		extensions,
		names: new Set(names),
		files: names.map((file) => analyze(file, extensions))
	};
}

/**
 * @param {string} name
 * @param {string[]} extensions
 */
function component_dest(name, extensions) {
	const extension = extensions.find((ext) => name.endsWith(ext));
	if (extension) return name.slice(0, -extension.length) + '.svelte';
}

/**
 * @param {string} file
 * @param {string[]} extensions
 * @returns {import('./types.js').File}
 */
export function analyze(file, extensions) {
	const name = posixify(file);

	const component = component_dest(name, extensions);
	const dest =
		component ??
		(name.endsWith('.ts') && !is_declaration_file(name) ? name.slice(0, -3) + '.js' : name);

	// Track the declaration and its map for watch cleanup.
	let declaration;
	if (component) {
		declaration = dest.replace(/\.svelte$/, '.d.svelte.ts');
	} else if (/\.[cm]?[jt]sx?$/.test(name) && !is_declaration_file(name)) {
		declaration = name.replace(/\.([cm]?)[jt]sx?$/, '.d.$1ts');
	}

	return { name, dest, declaration, is_svelte: !!component };
}
