import * as fs from 'node:fs';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { posixify, walk } from './filesystem.js';
import { is_declaration_file, predates_svelte_4, resolve_aliases, write } from './utils.js';

/** @typedef {{ libRoot: string, declarationDir: string, svelteShimsPath: string, tsconfig?: string, files: import('./types.js').File[], handwritten: Set<string> }} EmitOptions */
/** @typedef {Awaited<ReturnType<typeof initialize>>} Session */

/** @param {string} cwd */
async function initialize(cwd) {
	const ts = await try_load_ts();
	const [major, minor] = ts.version.split('.').map(Number);
	if (major < 7) {
		const { create_session } = await import('./typescript6.js');
		return create_session(ts);
	}
	if (major === 7 && minor < 1) {
		throw new Error(
			`TypeScript 7.1 or newer is required for native declaration emission (found ${ts.version})`
		);
	}
	const { create_session } = await import('./typescript7.js');
	return create_session(cwd);
}

/**
 * Own compiler resources for one build, or for the entire lifetime of a watcher.
 * Initialization is lazy, so copying assets with types disabled doesn't load TypeScript.
 * @param {string} cwd
 */
export function create_compiler(cwd) {
	cwd = path.resolve(cwd);
	/** @type {Promise<Session> | undefined} */
	let session;
	/** @type {Promise<void> | undefined} */
	let closing;
	const get_session = () => {
		if (closing) throw new Error('The TypeScript compiler session is closed');
		return (session ??= initialize(cwd));
	};

	return {
		/**
		 * @param {string} input
		 * @param {string} output
		 * @param {string} final_output
		 * @param {Record<string, string>} alias
		 * @param {import('./types.js').File[]} files
		 * @param {string | undefined} tsconfig
		 */
		async emit_dts(input, output, final_output, alias, files, tsconfig) {
			return emit_dts(input, output, final_output, alias, files, tsconfig, await get_session());
		},
		/**
		 * @param {string | undefined} tsconfig
		 * @param {string} filename
		 * @param {string} source
		 */
		async transpile_ts(tsconfig, filename, source) {
			return (await get_session()).transpile_ts(tsconfig, filename, source);
		},
		/**
		 * @param {string | undefined} tsconfig
		 * @param {string} filename
		 */
		async load_tsconfig(tsconfig, filename) {
			return (await get_session()).load_tsconfig(tsconfig, filename);
		},
		async clear_cache() {
			(await session)?.load_tsconfig.clear();
		},
		close() {
			// Initialization errors already reach the caller; there is no bridge to close then.
			return (closing ??=
				session?.then(
					(compiler) => compiler.close(),
					() => {}
				) ?? Promise.resolve());
		}
	};
}

/**
 * Generates d.ts files by invoking TypeScript's "emit d.ts files from input files".
 * The files are written to a temporary location and those which should be kept
 * are sanitized ($lib alias resolved) and copied over to the destination folder.
 *
 * @param {string} input
 * @param {string} output
 * @param {string} final_output
 * @param {Record<string, string>} alias
 * @param {import('./types.js').File[]} files
 * @param {string | undefined} tsconfig
 * @param {Session} compiler
 */
async function emit_dts(input, output, final_output, alias, files, tsconfig, compiler) {
	const tmp = `${output}/__package_types_tmp__`;
	fs.rmSync(tmp, { force: true, recursive: true });
	fs.mkdirSync(tmp, { recursive: true });

	try {
		const names = new Set(files.map((file) => file.name));
		// Both naming conventions can describe a component. But Widget.svelte.d.ts
		// belongs to Widget.svelte.js if there's also a module with that name.
		const handwritten = new Set([...names].filter(is_declaration_file));
		for (const name of names) {
			const extension = path.posix.extname(name);
			if (!extension || names.has(`${name}.ts`) || names.has(`${name}.js`)) continue;
			const legacy = `${name}.d.ts`;
			const declaration = `${name.slice(0, -extension.length)}.d${extension}.ts`;
			if (names.has(legacy)) {
				console.warn(
					`The declaration for ${name} should be named ${declaration} instead of ${legacy}.`
				);
				handwritten.add(declaration);
			} else if (names.has(declaration)) {
				handwritten.add(legacy);
			}
		}

		const require = createRequire(import.meta.url);
		await compiler.emit_dts({
			libRoot: input,
			svelteShimsPath: require.resolve(
				predates_svelte_4 ? 'svelte2tsx/svelte-shims.d.ts' : 'svelte2tsx/svelte-shims-v4.d.ts'
			),
			declarationDir: tmp,
			files,
			handwritten,
			tsconfig
		});

		// A handwritten declaration may replace an earlier watch emit, even if the
		// compiler no longer emits the overridden declaration or its map.
		if (output === final_output) {
			for (const declaration of handwritten) {
				for (const file of [declaration, `${declaration}.map`]) {
					if (!names.has(file)) fs.rmSync(path.join(output, file), { force: true });
				}
			}
		}

		for (const file of walk(tmp)) {
			if (handwritten.has(file.replace(/\.map$/, ''))) {
				if (names.has(file) && !file.endsWith('.map')) {
					console.warn(`Using $lib/${file} instead of generated .d.ts file`);
				}
				continue;
			}

			let source = fs.readFileSync(path.join(tmp, file), 'utf8');
			if (file.endsWith('.map')) {
				// Because we put the .d.ts files in a temporary directory, the relative path needs to be adjusted
				const parsed = JSON.parse(source);
				if (parsed.sources) {
					parsed.sources = /** @type {string[]} */ (parsed.sources).map((source) =>
						posixify(
							path.join(
								path.relative(
									path.dirname(path.join(final_output, file)),
									path.dirname(path.join(input, file))
								),
								path.basename(source)
							)
						)
					);
					source = JSON.stringify(parsed);
				}
			} else {
				source = resolve_aliases(input, file, source, alias);
			}
			write(path.join(output, file), source);
		}
	} finally {
		fs.rmSync(tmp, { force: true, recursive: true });
	}
}

async function try_load_ts() {
	try {
		return (await import('typescript')).default;
	} catch {
		throw new Error(
			'You need to install TypeScript if you want to transpile TypeScript files and/or generate type definitions'
		);
	}
}
