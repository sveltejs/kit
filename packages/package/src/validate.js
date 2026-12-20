import { styleText } from 'node:util';
import * as path from 'node:path';
import { posixify, walk } from './filesystem.js';
import { load_pkg_json } from './config.js';
import { is_declaration_file } from './utils.js';

/**
 * @param {import("./types.js").Options} options
 */
export function create_validator(options) {
	const { analyse_code, validate } = _create_validator(options);

	return {
		/**
		 * Checks a file content for problematic imports and things like `import.meta`
		 * @param {string} name
		 * @param {string} content
		 */
		analyse_code(name, content) {
			analyse_code(name, content);
		},
		validate() {
			/** @type {Record<string, any>} */
			const pkg = load_pkg_json(options.cwd);
			const warnings = validate(pkg);
			if (Object.keys(pkg).length === 0) {
				warnings.push(
					'No package.json found in the current directory. Please create one or run this command in a directory containing one.'
				);
			}

			// Most issues can be fixed by a custom post-build script.
			if (warnings.length) {
				console.log(
					styleText(
						['bold', 'yellow'],
						'@sveltejs/package found the following issues while packaging your library:'
					)
				);
				for (const warning of warnings) {
					console.log(styleText('yellow', `${warning}\n`));
				}
			}

			if (pkg.exports) {
				validate_exports(options, pkg.exports);
			}
		}
	};
}

/**
 * Check the finished output, including handwritten declarations and preserved files.
 * Only flag a mismatched target when we can point to its replacement.
 * @param {import('./types.js').Options} options
 * @param {Record<string, any> | string} exports_map
 * @returns {void}
 */
function validate_exports({ cwd, output, types }, exports_map) {
	const entries = Object.entries(
		Object.keys(exports_map).some((key) => key.startsWith('.')) ? exports_map : { '.': exports_map }
	);
	const directory = path.resolve(cwd, output);
	const prefix = './' + posixify(path.relative(cwd, directory)) + '/';
	const src = prefix + 'src/';
	const errors = new Set();
	const legacy = '.svelte.d.ts';
	const native = '.d.svelte.ts';
	/** @type {Set<string> | undefined} */
	let output_files;

	for (const [key, entry] of entries) {
		// Exact subpaths win, then patterns with longer prefixes, then longer suffixes.
		// A null target also shadows less specific patterns.
		const star = key.indexOf('*');
		const overrides =
			star === -1
				? []
				: entries
						.filter(([other]) => {
							const index = other.indexOf('*');
							return index === -1 || index > star || (index === star && other.length > key.length);
						})
						.map(([other]) => export_to_regex(other));
		const { exports } = traverse_exports({ '.': entry });
		const targets = [...exports].filter((target) => target.startsWith(prefix));
		const runtimes = targets.filter((target) => !is_declaration_file(target));
		const declarations = types ? targets.filter(is_declaration_file) : [];
		const components = !runtimes.length || runtimes.some((runtime) => runtime.endsWith('.svelte'));

		/** @param {string} target */
		function replacements(target) {
			const folder = is_declaration_file(target) ? prefix + 'types/' : src;
			const value = target.startsWith(folder) ? target : folder + target.slice(prefix.length);
			if (components && (value.endsWith(legacy) || value.endsWith(native))) {
				const suffix = value.endsWith(legacy) ? legacy : native;
				const base = value.slice(folder.length, -suffix.length);
				return {
					candidates: [folder + base + native, folder + base + legacy],
					runtime: src + base + '.svelte'
				};
			}
			return { candidates: [value] };
		}

		for (const target of [...runtimes, ...declarations]) {
			const { candidates, runtime } = replacements(target);
			if (!runtime && candidates[0] === target) continue;
			const files = (output_files ??= new Set(walk(directory).map((file) => prefix + file)));
			const siblings = is_declaration_file(target) ? runtimes : declarations;
			// Also consider the original paths, e.g. with --preserve-output.
			const counterparts = siblings.flatMap((other) => [other, ...replacements(other).candidates]);

			if (runtime) {
				// If both runtimes exist, .svelte.d.ts belongs to the module, not the component.
				if (
					target.endsWith(legacy) &&
					counterparts.includes(runtime) &&
					matches_export(files, key, overrides, target, runtime, runtime + '.js', candidates[0])
				) {
					errors.add(`- ${target} -> ${candidates[0]}`);
					continue;
				}
				if (!runtimes.length) counterparts.push(runtime);
			}

			// Check paired wildcards with the same substitution. Otherwise ./dist/*.js
			// can match src/foo while ./dist/*.d.ts matches types/foo.
			/** @param {string} value */
			const matches = (value) =>
				value.includes('*') && counterparts.length
					? counterparts.some((other) => matches_export(files, key, overrides, value, other))
					: matches_export(files, key, overrides, value);
			if (matches(target)) continue;
			const replacement = candidates.find(matches);
			if (replacement) errors.add(`- ${target} -> ${replacement}`);
		}
	}
	if (errors.size) {
		throw new Error(
			`The following package.json exports do not match the packaged files. Update the paths in package.json:\n${[...errors].join('\n')}`
		);
	}
}

/**
 * @param {Set<string>} files
 * @param {string} key
 * @param {RegExp[]} overrides
 * @param {string} target
 * @param {...string} siblings Additional files that must exist for the same wildcard match.
 * @returns {boolean}
 */
function matches_export(files, key, overrides, target, ...siblings) {
	if (!target.includes('*')) return files.has(target) && siblings.every((file) => files.has(file));
	const matches = export_to_regex(target);
	for (const file of files) {
		const match = matches.exec(file);
		if (!match) continue;
		const subpath = key.replace('*', () => match[1]);
		if (overrides.some((pattern) => pattern.test(subpath))) continue;
		if (siblings.every((sibling) => files.has(sibling.replaceAll('*', () => match[1])))) {
			return true;
		}
	}
	return false;
}

/**
 * @param {import("./types.js").Options} options
 */
export function _create_validator(options) {
	/** @type {Set<string>} */
	const imports = new Set();
	let uses_import_meta = false;
	let has_svelte_files = false;
	/** @type {Map<string, { has_guard_import: boolean, relative_imports: string[] }>} */
	const analysed_files = new Map();

	/**
	 * Checks a file content for problematic imports and things like `import.meta`
	 * @param {string} name
	 * @param {string} content
	 */
	function analyse_code(name, content) {
		has_svelte_files =
			has_svelte_files ||
			(options.config.extensions ?? ['.svelte']).some((ext) => name.endsWith(ext));
		uses_import_meta = uses_import_meta || content.includes('import.meta.env');

		const file_imports = [
			...content.matchAll(/from\s+('|")([^"';,]+?)\1/g),
			...content.matchAll(/import\s*\(\s*('|")([^"';,]+?)\1\s*\)/g),
			...content.matchAll(/import\s+('|")([^"';,]+?)\1/g)
		];
		let has_guard_import = false;
		/** @type {string[]} */
		const relative_imports = [];
		for (const [, , import_path] of file_imports) {
			if (import_path.startsWith('$app/')) {
				imports.add(import_path);
			}
			if (import_path === '$app/server' || import_path === '$app/env/private') {
				has_guard_import = true;
			}
			if (import_path.startsWith('./') || import_path.startsWith('../')) {
				relative_imports.push(import_path);
			}
		}
		analysed_files.set(name, { has_guard_import, relative_imports });
	}

	/**
	 * Resolves a relative import path to a file name that was seen by `analyse_code`,
	 * trying common extension swaps (e.g. `.js` -> `.ts`) since transpiled content
	 * references output paths while files are keyed by their source name.
	 * @param {string} importer The file name of the importing file
	 * @param {string} import_path The relative import path
	 * @returns {string | undefined}
	 */
	function resolve_relative_import(importer, import_path) {
		const resolved = path.posix.join(path.posix.dirname(importer), import_path);
		if (analysed_files.has(resolved)) return resolved;
		const ext = path.posix.extname(resolved);
		if (ext !== '.js' && ext !== '.ts' && ext !== '.svelte') return;
		const extensions = ext === '.svelte' ? options.config.extensions : ['.js', '.ts'];
		const base = resolved.slice(0, -ext.length);
		for (const candidate of extensions ?? []) {
			const candidate_path = base + candidate;
			if (analysed_files.has(candidate_path)) return candidate_path;
		}
	}

	/**
	 * Walks the chain of relative imports starting from `name` to check whether any
	 * transitively reachable file imports `$app/server` or `$app/env/private`.
	 * @param {string} name
	 * @returns {boolean}
	 */
	function reaches_guard_import(name) {
		/** @type {Set<string>} */
		const visited = new Set();
		/**
		 * @param {string} current
		 * @returns {boolean}
		 */
		function visit(current) {
			if (visited.has(current)) return false;
			visited.add(current);
			const file = analysed_files.get(current);
			if (!file) return false;
			if (file.has_guard_import) return true;
			for (const import_path of file.relative_imports) {
				const resolved = resolve_relative_import(current, import_path);
				if (resolved && visit(resolved)) return true;
			}
			return false;
		}
		return visit(name);
	}

	/**
	 * @param {Record<string, any>} pkg
	 */
	function validate(pkg) {
		/** @type {string[]} */
		const warnings = [];

		if (imports.has('$app/env') && [...imports].filter((i) => i.startsWith('$app/')).length === 1) {
			warnings.push(
				'Avoid usage of `$app/env` in your code, if you want the library to work for people not using SvelteKit (only regular Svelte, for example). ' +
					'Consider using packages like `esm-env` instead which provide cross-bundler-compatible environment variables.'
			);
		}

		if (uses_import_meta) {
			warnings.push(
				'Avoid usage of `import.meta.env` in your code. It only works in apps bundled with Vite. ' +
					'Consider using packages like `esm-env` instead which works with all bundlers or without bundling.'
			);
		}

		if (
			!(pkg.dependencies?.['@sveltejs/kit'] || pkg.peerDependencies?.['@sveltejs/kit']) &&
			([...imports].some((i) => i.startsWith('$app/')) || imports.has('@sveltejs/kit'))
		) {
			warnings.push(
				'You are using SvelteKit-specific imports in your code, but you have not declared a dependency on `@sveltejs/kit` in your `package.json`. ' +
					'Add it to your `dependencies` or `peerDependencies`.'
			);
		}

		if (
			!(pkg.dependencies?.svelte || pkg.peerDependencies?.svelte) &&
			(has_svelte_files ||
				[...imports].some((i) => i.startsWith('svelte/') || imports.has('svelte')))
		) {
			warnings.push(
				'You are using Svelte components or Svelte-specific imports in your code, but you have not declared a dependency on `svelte` in your `package.json`. ' +
					'Add it to your `dependencies` or `peerDependencies`.'
			);
		}

		if (pkg.exports) {
			const { conditions } = traverse_exports(pkg.exports);
			if (has_svelte_files && !pkg.svelte && !conditions.has('svelte')) {
				warnings.push(
					'You are using Svelte files, but did not declare a `svelte` condition in one of your `exports` in your `package.json`. ' +
						'Add a `svelte` condition to your `exports` to ensure that your package is recognized as Svelte package by tooling. ' +
						'See https://svelte.dev/docs/kit/packaging#anatomy-of-a-package-json-exports for more info'
				);
			}

			if (pkg.svelte) {
				const root_export = pkg.exports['.'];
				if (!root_export) {
					warnings.push(
						'You have a `svelte` field in your `package.json`, but no root export in your `exports`. Please align them so that bundlers will resolve consistently to the same file.'
					);
				} else {
					const { exports } = traverse_exports({ '.': root_export });
					if (![...exports].map(export_to_regex).some((_export) => _export.test(pkg.svelte))) {
						warnings.push(
							'The `svelte` field in your `package.json` does not match any export in your root `exports`. Please align them so that bundlers will resolve consistently to the same file.'
						);
						Object.keys(pkg.exports).map(export_to_regex);
					}
				}
			}
		} else {
			warnings.push(
				'No `exports` field found in `package.json`, please provide one. ' +
					'See https://svelte.dev/docs/kit/packaging#anatomy-of-a-package-json-exports for more info'
			);
		}

		const unprotected = [...analysed_files.keys()].filter((name) => {
			const is_server_only =
				path.basename(name).includes('.server.') || /(^|\/)server\//.test(name);
			return is_server_only && !reaches_guard_import(name);
		});
		if (unprotected.length > 0) {
			const list = unprotected.map((name) => `- ${name}`).join('\n');
			warnings.push(
				`The following server-only files do not import \`$app/server\` or \`$app/env/private\`:\n${list}\n` +
					'These files will not be blocked from being imported on the client. ' +
					"If you intend to use this package within a SvelteKit application and want to prevent this, add `import '$app/server'` which will throw when imported on the client.\n" +
					'These files were deemed server-only because they either contain `.server.` in their filename or are located in a `server` directory, which have special meaning within SvelteKit apps.'
			);
		}

		return warnings;
	}

	return {
		analyse_code,
		validate
	};
}

/**
 * @param {Record<string, any>} exports_map
 * @returns {{ exports: Set<string>; conditions: Set<string> }}
 */
function traverse_exports(exports_map) {
	/** @type {Set<string>} */
	const exports = new Set();
	/** @type {Set<string>} */
	const conditions = new Set();

	/**
	 * @param {Record<string, any>} exports_map
	 * @param {boolean} is_first_level
	 */
	function traverse(exports_map, is_first_level) {
		for (const key of Object.keys(exports_map ?? {})) {
			if (!is_first_level) {
				conditions.add(key);
			}

			const _export = exports_map[key];

			if (typeof _export === 'string') {
				exports.add(_export);
			} else {
				traverse(_export, false);
			}
		}
	}

	traverse(exports_map, true);

	return { exports, conditions };
}

/** @param {string} _export */
function export_to_regex(_export) {
	// $& means the whole matched string
	const regex_str = _export.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '(.+)');
	return new RegExp(`^${regex_str}$`);
}
