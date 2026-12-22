import fs from 'node:fs';
import path from 'node:path';
import { is_declaration_file } from './utils.js';

/**
 * @param {Record<string, any>} pkg
 * @param {Map<string, ReturnType<typeof import('./utils.js').analyse_module>>} modules
 * @param {import('./types.js').Options} [options] Check export targets on disk when provided
 * @returns {string[]}
 */
export function validate(pkg, modules, options) {
	/** @type {string[]} */
	const warnings = [];
	const app_imports = new Set();
	let uses_import_meta = false;
	let has_svelte_files = false;
	let uses_svelte = false;
	let uses_kit = false;
	for (const [name, info] of modules) {
		has_svelte_files ||= name.endsWith('.svelte');
		uses_import_meta ||= info.uses_import_meta;
		for (const specifier of info.imports) {
			if (specifier.startsWith('$app/')) app_imports.add(specifier);
			uses_svelte ||= specifier === 'svelte' || specifier.startsWith('svelte/');
			uses_kit ||= specifier === '@sveltejs/kit' || specifier.startsWith('@sveltejs/kit/');
		}
	}

	if (app_imports.has('$app/env') && app_imports.size === 1) {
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
		(app_imports.size || uses_kit)
	) {
		warnings.push(
			'You are using SvelteKit-specific imports in your code, but you have not declared a dependency on `@sveltejs/kit` in your `package.json`. ' +
				'Add it to your `dependencies` or `peerDependencies`.'
		);
	}

	if (
		!(pkg.dependencies?.svelte || pkg.peerDependencies?.svelte) &&
		(has_svelte_files || uses_svelte)
	) {
		warnings.push(
			'You are using Svelte components or Svelte-specific imports in your code, but you have not declared a dependency on `svelte` in your `package.json`. ' +
				'Add it to your `dependencies` or `peerDependencies`.'
		);
	}

	let has_svelte_condition = false;
	/** @param {any} target @param {string} condition */
	function check_export(target, condition) {
		if (Array.isArray(target)) {
			for (const entry of target) check_export(entry, condition);
		} else if (typeof target === 'string') {
			if (!options || target.includes('*')) return;
			if (!fs.statSync(path.resolve(options.cwd, target), { throwIfNoEntry: false })?.isFile()) {
				warnings.push(
					`The package.json export ${target} does not exist. Check your paths: runtime files are in ${options.output}/src and declarations in ${options.output}/types.`
				);
			} else if (condition === 'types' && !is_declaration_file(target)) {
				warnings.push(`The types export ${target} should point to a declaration file.`);
			} else if (condition === 'svelte' && !/\.(?:svelte|m?js)$/.test(target)) {
				warnings.push(
					`The svelte export ${target} should point to a Svelte component or JavaScript module.`
				);
			}
		} else {
			for (const [key, entry] of Object.entries(target ?? {})) {
				has_svelte_condition ||= key === 'svelte';
				check_export(entry, key);
			}
		}
	}

	if (pkg.exports) {
		check_export(pkg.exports, '');
		if (has_svelte_files && !has_svelte_condition) {
			warnings.push(
				'You are using Svelte files, but did not declare a `svelte` condition in one of your `exports` in your `package.json`. ' +
					'Add a `svelte` condition to your `exports` to ensure that your package is recognized as Svelte package by tooling. ' +
					'See https://svelte.dev/docs/kit/packaging#anatomy-of-a-package-json-exports for more info'
			);
		}
	} else {
		warnings.push(
			'No `exports` field found in `package.json`, please provide one. See https://svelte.dev/docs/kit/packaging#anatomy-of-a-package-json-exports for more info'
		);
	}

	if (options && Object.keys(pkg).length === 0) {
		warnings.push(
			'No package.json found in the current directory. Please create one or run this command in a directory containing one.'
		);
	}

	/** @param {string} name @param {Set<string>} [visited] @returns {boolean} */
	function reaches_guard_import(name, visited = new Set()) {
		if (visited.has(name)) return false;
		visited.add(name);
		const file = modules.get(name);
		if (!file) return false;
		return file.imports.some((specifier) => {
			if (specifier === '$app/server' || specifier === '$app/env/private') return true;
			return (
				/^\.{1,2}\//.test(specifier) &&
				reaches_guard_import(path.posix.join(path.posix.dirname(name), specifier), visited)
			);
		});
	}

	const unprotected = [...modules.keys()].filter((name) => {
		const is_server_only = path.basename(name).includes('.server.') || /(^|\/)server\//.test(name);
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
