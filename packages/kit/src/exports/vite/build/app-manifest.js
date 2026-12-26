/** @import { Plugin } from 'vite' */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { read, walk } from '../../../utils/filesystem.js';

/**
 * The `$app/manifest` exports that aren't known until (part of) the build has finished. The
 * generated module contains globals, which the bundler leaves alone. After bundling, they become
 * empty arrays that `replace_manifest_placeholders` can find on disk. The code already runs before
 * they are replaced, for example during prerendering.
 *
 * The quotes prevent matches in code that is stringified inside other code, where the quotes are
 * escaped and the real values would result in invalid syntax.
 */
const placeholders = {
	immutable: '[/*"__sveltekit_manifest_immutable__"*/]',
	prerendered: '[/*"__sveltekit_manifest_prerendered__"*/]'
};

/**
 * Handles the `$app/manifest` placeholders in the output. Workers need their own instance,
 * because Vite bundles them separately
 * @returns {Plugin}
 */
export function plugin_app_manifest() {
	return {
		name: 'vite-plugin-sveltekit-app-manifest',

		apply: 'build',

		// The data is added after the chunks are named and there is nothing to derive a name from:
		// `immutable` includes the names, and `prerendered` depends on the finished build
		augmentChunkHash(chunk) {
			if (this.environment.config.consumer !== 'client') return;
			if (get_used_placeholders(chunk).length > 0) return randomUUID();
		},

		// Inline workers are strings inside other chunks. These are the only placeholders at this point.
		// The arrays stay empty, because the name of the outer chunk doesn't account for the data
		renderChunk(code) {
			if (!code.includes('__sveltekit_manifest_')) return;

			return {
				code: code.replace(/\[\/\*\\*"__sveltekit_manifest_\w+__\\*"\*\/\]/g, '[]'),
				map: null
			};
		},

		generateBundle(_options, bundle) {
			for (const chunk of Object.values(bundle)) {
				if (chunk.type !== 'chunk' || !chunk.code.includes('__SVELTEKIT_MANIFEST_')) continue;

				const used = get_used_placeholders(chunk);

				for (const [name, placeholder] of Object.entries(placeholders)) {
					// the bundler keeps the globals of unused exports, since reading them can have side effects
					chunk.code = chunk.code.replaceAll(
						`__SVELTEKIT_MANIFEST_${name.toUpperCase()}__`,
						used.includes(name) ? placeholder : '0'
					);
				}
			}
		}
	};
}

/**
 * Returns the names of the exports with a placeholder that the chunk uses
 * @param {{ modules: Record<string, { renderedExports: string[] }> }} chunk
 */
function get_used_placeholders(chunk) {
	const id = Object.keys(chunk.modules).find((id) =>
		/[\\/]generated[\\/]build[\\/]app-manifest\.js$/.test(id)
	);
	return id ? chunk.modules[id].renderedExports.filter((name) => name in placeholders) : [];
}

/**
 * Replaces the placeholders in some code with the real values
 * @param {string} code
 * @param {{ [K in keyof typeof placeholders]?: Array<{ path: string }> }} values
 */
export function replace_manifest_placeholders(code, values) {
	for (const [name, value] of Object.entries(values)) {
		const placeholder = placeholders[/** @type {keyof typeof placeholders} */ (name)];
		code = code.replaceAll(placeholder, () => JSON.stringify(value));
	}
	return code;
}

/**
 * Replaces the placeholders in all JavaScript files in a directory
 * @param {string} dir
 * @param {Parameters<typeof replace_manifest_placeholders>[1]} values
 */
export function replace_manifest_placeholders_in_dir(dir, values) {
	for (const file of walk(dir)) {
		if (!file.endsWith('.js')) continue;

		const code = read(`${dir}/${file}`);
		const replaced = replace_manifest_placeholders(code, values);
		if (replaced !== code) fs.writeFileSync(`${dir}/${file}`, replaced);
	}
}
