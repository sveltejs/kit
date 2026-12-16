import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { posixify } from './filesystem.js';
import { is_declaration_file, write } from './utils.js';
import { create_config_loader, find_config } from './typescript-config.js';
import { transpile_ts } from './typescript7-transpile.js';
import { get_syntactic_diagnostics } from './typescript7-diagnostics.js';

const require = createRequire(import.meta.url);
const mapper_package = '@sveltejs/ts-content-mapper';

/**
 * Own one lazy native bridge for a build or watch session, not one bridge per file.
 * @param {string} cwd
 */
export async function create_session(cwd) {
	const ts = /** @type {typeof import('@typescript/native/async')} */ (
		await import(pathToFileURL(require.resolve('typescript/async')).href)
	);
	/** @type {import('@typescript/native/async').API | undefined} */
	let api;
	const get_api = () => (api ??= new ts.API({ cwd, runExternalCode: true }));
	const load_tsconfig = create_config_loader(async (filename) => {
		const { options } = await read_config(get_api(), ts, filename);
		return { ...options, sourceMap: false };
	});
	return {
		load_tsconfig,
		/** @param {import('./typescript.js').EmitOptions} options */
		emit_dts(options) {
			const files = options.files.filter((file) => !file.name.split('/').includes('node_modules'));
			if (
				!files.some(
					(file) =>
						file.is_svelte || (/\.[cm]?[jt]sx?$/.test(file.name) && !is_declaration_file(file.name))
				)
			) {
				return;
			}
			return emit_dts({ ...options, files }, get_api(), ts);
		},
		/**
		 * @param {string | undefined} tsconfig
		 * @param {string} filename
		 * @param {string} source
		 */
		async transpile_ts(tsconfig, filename, source) {
			return transpile_ts(get_api(), ts, await load_tsconfig(tsconfig, filename), filename, source);
		},
		async close() {
			await api?.close();
		}
	};
}

/**
 * Read options without traversing an application's source files.
 * @param {import('@typescript/native/async').API} api
 * @param {typeof import('@typescript/native/async')} ts
 * @param {string} filename
 * @returns {Promise<{ config: any, options: import('@typescript/native/async').CompilerOptions }>}
 */
async function read_config(api, ts, filename) {
	const { config, error } = await api.readConfigFile(filename);
	if (error) check_diagnostics(api, ts, [error]);
	const parsed = await api.parseJsonConfigFileContent(
		{ .../** @type {any} */ (config), include: [], files: [] },
		{ configFileName: filename }
	);
	// Empty inputs are intentional here. The config-only API also reports the external-code
	// gate even for a trusted API session. The actual configured project is checked below.
	check_diagnostics(
		api,
		ts,
		parsed.errors.filter((d) => d.code !== 18002 && d.code !== 18003 && d.code !== 18068)
	);
	return {
		config: {
			.../** @type {any} */ (config),
			contentMappers: /** @type {any} */ (parsed.raw)?.contentMappers
		},
		options: parsed.options
	};
}

/**
 * Emit through a configured project: synthetic createProgram does not load content mappers.
 * The original config is overlaid in memory so relative paths and extends retain their meaning.
 * @param {import('./typescript.js').EmitOptions} options
 * @param {import('@typescript/native/async').API} api
 * @param {typeof import('@typescript/native/async')} ts
 * @returns {Promise<void>}
 */
async function emit_dts(
	{ libRoot, declarationDir, svelteShimsPath, tsconfig, files, handwritten },
	api,
	ts
) {
	const config_filename = find_config(tsconfig, libRoot);
	const directory = path.dirname(config_filename);
	const { createFileSystemLayer } = /** @type {typeof import('@typescript/native/fs')} */ (
		await import(pathToFileURL(require.resolve('typescript/fs')).href)
	);
	/** @type {import('@typescript/native/async').Snapshot | undefined} */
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
		const relative_input = posixify(path.relative(directory, libRoot));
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
			files: [svelteShimsPath],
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
				rootDir: libRoot,
				outDir: declarationDir,
				declarationDir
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
						inputs.has(posixify(path.relative(libRoot, name)))
					)
				)
			: await program.emitToString(ts.EmitOnly.OnlyDts);
		check_diagnostics(api, ts, result.diagnostics);
		if (result.emitSkipped) throw new Error('TypeScript skipped declaration emission');
		for (const [filename, output] of result.outputFiles) {
			const relative = path.relative(declarationDir, filename);
			if (relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) continue;
			if (!/\.d\.[^/\\]+\.ts(?:\.map)?$|\.d\.[cm]?ts(?:\.map)?$/.test(filename)) continue;
			write(filename, output.text);
		}
	} finally {
		await snapshot?.dispose();
	}
}

/**
 * @param {import('@typescript/native/async').API} api
 * @param {typeof import('@typescript/native/async')} ts
 * @param {readonly import('@typescript/native/async').Diagnostic[]} diagnostics
 * @returns {void}
 */
function check_diagnostics(api, ts, diagnostics) {
	const errors = ts.sortAndDeduplicateDiagnostics(
		diagnostics.filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
	);
	if (errors.length) {
		throw new Error(`Failed to generate declarations:\n${ts.formatDiagnostics(errors, api)}`);
	}
}
