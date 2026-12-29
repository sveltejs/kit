/** @import { Plugin } from 'vite' */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { uneval } from 'devalue';
import { read, walk } from '../../../utils/filesystem.js';

// the modules that `write_app_manifest` creates for data that isn't known until the app is built
const late_module = /[\\/]generated[\\/]build[\\/]app-manifest-\w+\.js$/;

/**
 * `immutable` and `prerendered` from `$app/manifest` are read from globals that don't exist, and
 * are empty until `replace_manifest_globals` replaces the globals in the output. Workers need
 * their own instance of this plugin, because Vite bundles them separately
 * @returns {Plugin}
 */
export function plugin_app_manifest() {
	return {
		name: 'vite-plugin-sveltekit-app-manifest',

		apply: 'build',

		transform: {
			filter: { id: [late_module, /[?&]inline\b/] },
			handler(code, id) {
				// leave out unused data, even though reading a global can have side effects
				if (late_module.test(id)) return { code, map: null, moduleSideEffects: false };

				// Inline workers are strings, where the data would be invalid syntax and the name of the
				// surrounding chunk doesn't account for it
				if (!code.includes('globalThis.__sveltekit_manifest_')) return;
				return {
					code: code.replace(/globalThis\.__sveltekit_manifest_\w+__/g, 'void 0'),
					map: null
				};
			}
		},

		// The data is added after the chunks are named and there is nothing to derive a name from:
		// `immutable` includes the names, and `prerendered` depends on the finished build
		augmentChunkHash(chunk) {
			if (this.environment.config.consumer !== 'client') return;
			if (Object.keys(chunk.modules).some((id) => late_module.test(id))) return randomUUID();
		}
	};
}

/**
 * Replaces the globals in some code with the real values. The values can contain user input, and the
 * code can end up in an inline script, so `uneval` escapes `<`. The name of the globals is escaped
 * because the code can be passed to this function again
 * @param {string} code
 * @param {{ immutable?: Array<{ path: string }>, prerendered?: Array<{ path: string }> }} values
 */
export function replace_manifest_globals(code, values) {
	for (const [name, value] of Object.entries(values)) {
		const global = `globalThis.__sveltekit_manifest_${name}__`;
		if (!code.includes(global)) continue;

		const data = uneval(value).replaceAll('__sveltekit_manifest_', '\\u005f_sveltekit_manifest_');
		code = code.replaceAll(global, () => data);
	}
	return code;
}

/**
 * Replaces the globals in all JavaScript files in a directory
 * @param {string} dir
 * @param {Parameters<typeof replace_manifest_globals>[1]} values
 */
export function replace_manifest_globals_in_dir(dir, values) {
	for (const file of walk(dir)) {
		if (!file.endsWith('.js')) continue;

		const code = read(`${dir}/${file}`);
		const replaced = replace_manifest_globals(code, values);
		if (replaced !== code) fs.writeFileSync(`${dir}/${file}`, replaced);
	}
}
