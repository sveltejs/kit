/** @import { Plugin } from 'vite' */
import fs from 'node:fs';
import path from 'node:path';
import { exactRegex } from '@rolldown/pluginutils';
import { is_dev_or_build } from './utils.js';

/**
 * Node must be able to import the server during analysis and prerendering. These are not
 * emulations: using a platform API during the build should fail, but merely importing it should not.
 * @returns {Map<string, string>} builtin specifiers and their Node-compatible stand-ins
 */
export function create_stubs() {
	const stubs = new Map([
		[
			'cloudflare:workers',
			import.meta.resolve('./src/virtual-cloudflare-workers.js') + '?' + crypto.randomUUID()
		]
	]);

	for (const [module, exports] of Object.entries({
		'cloudflare:durable-objects': ['onHibernate', 'retryable'],
		'cloudflare:email': ['EmailMessage'],
		'cloudflare:node': [
			'httpServerHandler',
			'handleAsNodeRequest',
			'connectHandler',
			'handleAsNodeConnection'
		],
		'cloudflare:pipelines': ['PipelineTransformationEntrypoint'],
		'cloudflare:sockets': ['connect'],
		'cloudflare:workflows': ['NonRetryableError']
	})) {
		// Give each stand-in a unique specifier so restoration only replaces our own imports.
		const source =
			`// ${crypto.randomUUID()}\n` +
			exports
				.map(
					(name) =>
						`export function ${name}() { throw new Error('Cannot use ${module} during build'); }`
				)
				.join('\n');
		stubs.set(module, `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
	}

	return stubs;
}

/**
 * @param {Map<string, string>} stubs
 * @returns {Plugin}
 */
export function plugin_builtins(stubs) {
	let building = false;

	return {
		name: 'vite-plugin-sveltekit-adapter-cloudflare-builtins',
		apply: is_dev_or_build,
		configResolved(config) {
			building = config.command === 'build';
		},
		resolveId: {
			filter: { id: [...stubs.keys()].map((id) => exactRegex(id)) },
			handler(id) {
				// Only cloudflare:workers is emulated in dev. The other stand-ins are build-only.
				if (!building && id !== 'cloudflare:workers') return;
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
