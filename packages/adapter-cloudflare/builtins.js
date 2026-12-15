/** @import { Plugin } from 'vite' */
import fs from 'node:fs';
import path from 'node:path';
import { exactRegex } from '@rolldown/pluginutils';
import { is_dev_or_build } from './utils.js';

const modules = [
	'durable-objects',
	'email',
	'node',
	'pipelines',
	'sockets',
	'workers',
	'workflows'
];

/**
 * Node must be able to import the server during dev, analysis and prerendering. Apart from
 * `cloudflare:workers`, these are not emulations: importing them works but using them throws.
 * @returns {Map<string, string>} builtin specifiers and their Node-compatible stand-ins
 */
export function create_stubs() {
	return new Map(
		modules.map((name) => [
			`cloudflare:${name}`,
			// Add a random query so that restoration only replaces our own imports
			`${import.meta.resolve(`./src/virtual-cloudflare-${name}.js`)}?${crypto.randomUUID()}`
		])
	);
}

/**
 * @param {Map<string, string>} stubs
 * @returns {Plugin}
 */
export function plugin_builtins(stubs) {
	return {
		name: 'vite-plugin-sveltekit-adapter-cloudflare-builtins',
		apply: is_dev_or_build,
		resolveId: {
			filter: { id: [...stubs.keys()].map((id) => exactRegex(id)) },
			handler(id) {
				return { id: /** @type {string} */ (stubs.get(id)), external: true };
			}
		}
	};
}

/**
 * Restore native imports in the final Worker, leaving the Node-compatible server output intact.
 * @param {string} directory
 * @param {Map<string, string>} stubs
 */
export function replace_stubs(directory, stubs) {
	for (const file of fs.readdirSync(directory, { recursive: true, encoding: 'utf8' })) {
		if (!file.endsWith('.js')) continue;
		const file_path = path.join(directory, file);
		const original = fs.readFileSync(file_path, 'utf8');
		let contents = original;
		for (const [module, stub] of stubs) {
			// Pad outside the string literal so that existing source-map columns stay valid.
			const padding = ' '.repeat(stub.length - module.length);
			// Minified dynamic imports can use template literals instead of quoted strings.
			for (const quote of ['"', "'", '`']) {
				contents = contents.replaceAll(
					`${quote}${stub}${quote}`,
					`${quote}${module}${quote}${padding}`
				);
			}
		}
		if (contents !== original) fs.writeFileSync(file_path, contents);
	}
}
