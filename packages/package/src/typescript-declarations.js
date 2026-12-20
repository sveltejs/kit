import path from 'node:path';
import { createRequire } from 'node:module';
import { load_pkg_json } from './config.js';
import { posixify } from './filesystem.js';
import { is_declaration_file, resolve_imports, write } from './utils.js';
import { find_config, get_mapper_configs, read_config } from './typescript-config.js';
import { check_diagnostics, get_syntactic_diagnostics } from './typescript-diagnostics.js';

const require = createRequire(import.meta.url);
const mapper_package = '@sveltejs/ts-content-mapper';

/**
 * @param {{ input: string, output: string, final_output: string, alias: Record<string, string>, scanned: import('./types.js').Scan, tsconfig?: string }} options
 * @param {() => Promise<import('./typescript.js').Session>} get_session
 * @returns {Promise<void>}
 */
export async function emit_dts(
	{ input, output, final_output, alias, scanned, tsconfig },
	get_session
) {
	output = path.join(output, 'types');
	final_output = path.join(final_output, 'types');

	const { names } = scanned;
	const files = scanned.files.filter((file) => !file.name.split('/').includes('node_modules'));

	// Only suggest renaming declarations for assets, never to a generated filename.
	for (const { name, declaration } of files) {
		if (declaration || !names.has(`${name}.d.ts`)) continue;
		const extension = path.posix.extname(name);
		if (!extension || names.has(`${name}.ts`) || names.has(`${name}.js`)) continue;
		const suggested = `${name.slice(0, -extension.length)}.d${extension}.ts`;
		console.warn(
			`The declaration for ${name} should be named ${suggested} instead of ${name}.d.ts.`
		);
	}

	if (!files.some((file) => file.declaration)) return;

	// TypeScript emits to memory. Use the final output path so declaration maps already
	// point to the original sources even when the build is staged in a temporary directory.
	const declarations = await generate_declarations(
		input,
		final_output,
		files,
		tsconfig,
		await get_session()
	);
	for (const [filename, declaration] of declarations) {
		const relative = path.relative(final_output, filename);
		if (relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) continue;
		const file = posixify(relative);
		const name = file.replace(/\.map$/, '');
		if (!is_declaration_file(name)) continue;
		if (names.has(file)) {
			console.warn(
				`Generated ${file} overwrites the handwritten file of the same name. Use a different filename or pass --no-types.`
			);
		}
		const source = file.endsWith('.map')
			? declaration.text
			: resolve_imports(input, file, declaration.text, alias, scanned);
		write(path.join(output, file), source);
	}
}

/**
 * Emit through a configured project: synthetic createProgram does not load content mappers.
 * The original config is overlaid in memory so relative paths and extends retain their meaning.
 * @param {string} input
 * @param {string} output
 * @param {import('./types.js').File[]} files
 * @param {string | undefined} tsconfig
 * @param {import('./typescript.js').Session} session
 */
async function generate_declarations(input, output, files, tsconfig, { api, ts }) {
	const config_filename = find_config(tsconfig, input);
	const directory = path.dirname(config_filename);
	const { createFileSystemLayer } = await import('typescript/fs');
	const shims = require.resolve('svelte2tsx/svelte-shims-v4.d.ts');
	/** @type {import('typescript/async').Snapshot | undefined} */
	let snapshot;

	try {
		const { config, options, mappers } = await read_config(api, ts, config_filename);
		// TypeScript rejects allowJs with isolatedDeclarations and would silently omit JS files.
		if (options.isolatedDeclarations) {
			const js = files.find((file) => /\.[cm]?jsx?$/.test(file.name));
			if (js) {
				throw new Error(
					`Cannot generate declarations for ${js.name} with isolatedDeclarations enabled. Disable isolatedDeclarations or pass --no-types.`
				);
			}
		}

		const relative_input = posixify(path.relative(directory, input));
		const mapper_directory = path.dirname(require.resolve(`${mapper_package}/package.json`));
		const configs = await get_mapper_configs(api, config_filename, config, mappers);
		const mapper_names = [mapper_package, mapper_directory];
		for (const [filename, { contentMappers }] of configs) {
			const dir = path.dirname(filename);
			let configured = false;
			for (const mapper of contentMappers) {
				const name = mapper.package;
				if (
					name === mapper_package ||
					((name.startsWith('.') || path.isAbsolute(name)) &&
						load_pkg_json(path.resolve(dir, name)).name === mapper_package)
				) {
					// Keep the project's mapper resolution, file selection and other options.
					mapper.options = { ...mapper.options, mode: 'dts' };
					mapper_names.push(name);
					configured = true;
				}
			}
			if (configured) continue;

			// The mapper sees sources before preprocessing. Don't opt custom extensions
			// into mapping by default, since they may not contain valid Svelte.
			const components = files.filter((file) => file.is_svelte && file.name === file.dest);
			if (components.length) {
				contentMappers.unshift({
					package: mapper_directory,
					include: components.map((file) =>
						posixify(path.relative(dir, path.join(input, file.name)))
					),
					options: { mode: 'dts' }
				});
			}
		}
		const emit_config = {
			...config,
			files: [shims],
			include: [`${relative_input ? relative_input + '/' : ''}**/*`],
			references: [],
			compilerOptions: {
				...config.compilerOptions,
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

		configs.set(config_filename, emit_config);
		snapshot = await api.createSnapshot({
			openProjects: [config_filename],
			fileSystem: createFileSystemLayer(
				Array.from(configs, ([file, value]) => [file, JSON.stringify(value)])
			)
		});
		const project = snapshot.getConfiguredProject(config_filename);
		if (!project) throw new Error(`Failed to load ${config_filename}`);
		const program = project.program;
		check_diagnostics(api, ts, [
			...(await program.getConfigFileParsingDiagnostics()),
			...(await program.getProgramDiagnostics())
		]);

		check_diagnostics(api, ts, await get_syntactic_diagnostics(api, ts, program, mapper_names));

		const result = await program.emitToString(ts.EmitOnly.OnlyDts);
		check_diagnostics(api, ts, result.diagnostics);
		if (result.emitSkipped) throw new Error('TypeScript skipped declaration emission');
		return result.outputFiles;
	} finally {
		await snapshot?.dispose();
	}
}
