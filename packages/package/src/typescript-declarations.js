import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { posixify } from './filesystem.js';
import { is_declaration_file, predates_svelte_4, resolve_aliases, write } from './utils.js';
import { find_config, read_config } from './typescript-config.js';
import { check_diagnostics, get_syntactic_diagnostics } from './typescript-diagnostics.js';

const require = createRequire(import.meta.url);
const mapper_package = '@sveltejs/ts-content-mapper';

/**
 * @param {{ input: string, output: string, final_output: string, alias: Record<string, string>, files: import('./types.js').File[], tsconfig?: string }} options
 * @param {() => Promise<import('./typescript.js').Session>} get_session
 * @returns {Promise<void>}
 */
export async function emit_dts(
	{ input, output, final_output, alias, files, tsconfig },
	get_session
) {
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

	files = files.filter((file) => !file.name.split('/').includes('node_modules'));
	const has_sources = files.some(
		(file) =>
			file.is_svelte || (/\.[cm]?[jt]sx?$/.test(file.name) && !is_declaration_file(file.name))
	);
	// TypeScript emits to memory. Use the final output path so declaration maps already
	// point to the original sources even when the build is staged in a temporary directory.
	const declarations = has_sources
		? await generate_declarations(
				input,
				final_output,
				files,
				handwritten,
				tsconfig,
				await get_session()
			)
		: [];

	// A handwritten declaration may replace an earlier watch emit, even if the
	// compiler no longer emits the overridden declaration or its map.
	if (output === final_output) {
		for (const declaration of handwritten) {
			for (const file of [declaration, `${declaration}.map`]) {
				if (!names.has(file)) fs.rmSync(path.join(output, file), { force: true });
			}
		}
	}

	for (const [filename, declaration] of declarations) {
		const relative = path.relative(final_output, filename);
		if (relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) continue;
		const file = posixify(relative);
		const name = file.replace(/\.map$/, '');
		if (!is_declaration_file(name) || handwritten.has(name)) continue;
		const source = file.endsWith('.map')
			? declaration.text
			: resolve_aliases(input, file, declaration.text, alias);
		write(path.join(output, file), source);
	}
}

/**
 * Emit through a configured project: synthetic createProgram does not load content mappers.
 * The original config is overlaid in memory so relative paths and extends retain their meaning.
 * @param {string} input
 * @param {string} output
 * @param {import('./types.js').File[]} files
 * @param {Set<string>} handwritten
 * @param {string | undefined} tsconfig
 * @param {import('./typescript.js').Session} session
 */
async function generate_declarations(input, output, files, handwritten, tsconfig, { api, ts }) {
	const config_filename = find_config(tsconfig, input);
	const directory = path.dirname(config_filename);
	const { createFileSystemLayer } = await import('typescript/fs');
	const shims = require.resolve(
		predates_svelte_4 ? 'svelte2tsx/svelte-shims.d.ts' : 'svelte2tsx/svelte-shims-v4.d.ts'
	);
	/** @type {import('typescript/async').Snapshot | undefined} */
	let snapshot;

	try {
		const { config, options } = await read_config(api, ts, config_filename);
		const inputs = new Set();
		let has_overrides = false;
		for (const file of files) {
			// Unlike project emit, getDeclarationEmit will even generate types for imported JSON.
			if (is_declaration_file(file.name) || file.name.endsWith('.json')) continue;
			const declaration = file.is_svelte
				? file.dest.replace(/\.svelte$/, '.d.svelte.ts')
				: file.name.replace(/\.([cm]?)[jt]sx?$/, '.d.$1ts');
			if (handwritten.has(declaration)) {
				has_overrides = true;
				continue;
			}
			// With isolatedDeclarations, allowJs: false silently excludes ordinary JS.
			if (options.isolatedDeclarations && /\.[cm]?jsx?$/.test(file.name)) {
				throw new Error(
					`Cannot generate declarations for ${file.name} with isolatedDeclarations enabled. Provide a handwritten declaration or disable isolatedDeclarations.`
				);
			}
			inputs.add(file.name);
		}
		const relative_input = posixify(path.relative(directory, input));
		const mapper_directory = path.dirname(require.resolve(`${mapper_package}/package.json`));
		const mappers = /** @type {Array<Record<string, any>>} */ (config.contentMappers ?? []);
		const configured = mappers.filter((mapper) => mapper.package === mapper_package);
		if (configured.length) {
			// Keep the project's mapper resolution, file selection and other options.
			for (const mapper of configured) {
				mapper.options = { ...mapper.options, mode: 'dts' };
			}
		} else {
			// The mapper sees sources before preprocessing. Don't opt custom extensions
			// into mapping by default, since they may not contain valid Svelte.
			const components = files.filter((file) => file.is_svelte && file.name === file.dest);
			if (components.length) {
				mappers.unshift({
					package: mapper_directory,
					include: components.map((file) => posixify(path.join(relative_input, file.name))),
					options: { mode: 'dts' }
				});
			}
		}
		const emit_config = {
			...config,
			files: [shims],
			include: [`${relative_input ? relative_input + '/' : ''}**/*`],
			references: [],
			contentMappers: mappers,
			compilerOptions: {
				...config.compilerOptions,
				// TypeScript rejects allowJs together with isolatedDeclarations.
				allowJs: !options.isolatedDeclarations,
				noEmit: false,
				noEmitOnError: false,
				noCheck: true,
				composite: false,
				incremental: false,
				tsBuildInfoFile: null,
				declaration: true,
				// Declaration-only emit skips runtime maps, so keep sourceMap for options that require it.
				emitDeclarationOnly: true,
				rootDir: input,
				outDir: output,
				declarationDir: output
			}
		};

		snapshot = await api.createSnapshot({
			openProjects: [config_filename],
			fileSystem: createFileSystemLayer([[config_filename, JSON.stringify(emit_config)]])
		});
		const project = snapshot.getConfiguredProject(config_filename);
		if (!project) throw new Error(`Failed to load ${config_filename}`);
		const program = project.program;
		check_diagnostics(api, ts, [
			...(await program.getConfigFileParsingDiagnostics()),
			...(await program.getProgramDiagnostics())
		]);

		check_diagnostics(api, ts, await get_syntactic_diagnostics(api, ts, program, mapper_directory));

		// Keep overridden sources in the program for syntax checks and inference, but
		// don't ask TypeScript to serialize declarations that will never be used.
		const result = has_overrides
			? await program.getDeclarationEmit(
					(await program.getSourceFileNames()).filter((name) =>
						inputs.has(posixify(path.relative(input, name)))
					)
				)
			: await program.emitToString(ts.EmitOnly.OnlyDts);
		check_diagnostics(api, ts, result.diagnostics);
		if (result.emitSkipped) throw new Error('TypeScript skipped declaration emission');
		return result.outputFiles;
	} finally {
		await snapshot?.dispose();
	}
}
